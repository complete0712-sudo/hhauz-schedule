// 하우즈 현장공정표 — 전체 백업 · 복구 API (관리자 전용)
//
//   GET  /api/backup                     → 전체 현장 데이터(JSON) + 저장된 파일 목록(manifest)
//   POST /api/backup  {action:'verify'}   → 데이터·파일이 저장소에 온전히 있는지 검사
//   POST /api/backup  {action:'restore-file', kind, id, type, data}
//                                        → 백업 파일 하나를 원래 id 로 저장소에 다시 쓴다
//   POST /api/backup  {action:'restore-state', state, rev?}
//                                        → 전체 현장 데이터를 원자적으로 교체(복구)하고 검증 결과를 돌려준다
//
// 사진·계약서·작업지시서·서명은 저장소(Redis)에 base64 로 들어 있어, 백업은
// "데이터 JSON + 파일 목록"을 받고 파일은 /api/photo 로 하나씩 받아 브라우저에서 ZIP 으로 묶는다.
// 복구는 그 ZIP 을 풀어 파일을 하나씩 되돌려 쓴 뒤, 마지막에 데이터를 한 번에 교체한다.
// 기존 현장별 ZIP 백업(📦 현장 백업(ZIP))은 그대로 유지된다.

import { createHmac, timingSafeEqual } from 'node:crypto';
import { readStateSnapshot, writeState, restoreFile, valueExists, fileKey } from '../lib/store.js';

const LIMITS = { sites: 40, tasks: 60, photos: 20, contracts: 10, workOrders: 20, asRequests: 60, changes: 40 };
const KINDS = ['photo', 'contract', 'workorder', 'signature'];
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_FILE_BYTES = 4 * 1024 * 1024;
const MAX_SIGNATURE_BYTES = 400 * 1024;
const MAX_BODY = 6 * 1024 * 1024;

function send(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
  res.end(JSON.stringify(body));
}

function pinConfig() {
  const raw = typeof process.env.EDIT_PIN === 'string' ? process.env.EDIT_PIN.trim() : '';
  return { value: raw, configured: !!raw };
}

function tokenSecret() {
  const extra = typeof process.env.EDIT_SECRET === 'string' ? process.env.EDIT_SECRET.trim() : '';
  return 'hhauz-schedule|' + pinConfig().value + '|' + (extra || 'v1');
}

function b64url(buf) {
  return Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function signPayload(payload) {
  return b64url(createHmac('sha256', tokenSecret()).update(payload).digest());
}

function safeEqual(a, b) {
  const ba = Buffer.from(String(a), 'utf8');
  const bb = Buffer.from(String(b), 'utf8');
  if (ba.length !== bb.length) { timingSafeEqual(ba, ba); return false; }
  return timingSafeEqual(ba, bb);
}

function verifyToken(token) {
  if (!pinConfig().configured) return false;
  if (typeof token !== 'string' || token.length < 8 || token.length > 200) return false;
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== 'v1') return false;
  if (!/^\d{10,16}$/.test(parts[1])) return false;
  const payload = parts[0] + '.' + parts[1];
  if (!safeEqual(signPayload(payload), parts[2])) return false;
  const exp = Number(parts[1]);
  if (!Number.isFinite(exp) || exp <= Date.now()) return false;
  return exp <= Date.now() + 1000 * 60 * 60 * 24 * 90 + 60 * 1000;
}

function bearer(req) {
  const h = req.headers['authorization'] || '';
  return (typeof h === 'string' && h.slice(0, 7).toLowerCase() === 'bearer ') ? h.slice(7).trim() : '';
}

async function readJsonBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') return JSON.parse(req.body);
  const chunks = [];
  let total = 0;
  for await (const ch of req) {
    total += ch.length;
    if (total > MAX_BODY) throw new Error('BODY_TOO_LARGE');
    chunks.push(ch);
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  return raw ? JSON.parse(raw) : {};
}

function cleanPhotoId(v) {
  return (typeof v === 'string' && /^[0-9a-f-]{20,64}$/i.test(v)) ? v : '';
}

/* 백업에 담을 파일 목록 — 현장 데이터가 가리키는 모든 파일(사진·계약서·작업지시서·서명). */
function fileList(state) {
  const out = [];
  const seen = new Set();
  function add(kind, id, extra) {
    if (typeof id !== 'string' || !id) return;
    const key = kind + ':' + id;
    if (seen.has(key)) return;
    seen.add(key);
    out.push(Object.assign({ kind, id }, extra || {}));
  }
  for (const s of (state && state.sites) || []) {
    for (const t of s.tasks || []) {
      for (const id of t.photos || []) add('photo', id);
      for (const w of t.workOrders || []) add('workorder', w.id, { name: w.name, type: w.type, size: w.size });
    }
    for (const c of s.contracts || []) add('contract', c.id, { name: c.name, type: c.type, size: c.size });
    for (const a of s.asRequests || []) {
      for (const id of a.photos || []) add('photo', id);
      for (const id of a.donePhotos || []) add('photo', id);
    }
    for (const c of s.changes || []) if (c.sig) add('signature', c.sig, { type: 'image/png' });
    /* 지출 영수증 사진 — 백업 ZIP 에도 함께 담는다. */
    for (const e of (s.finance && s.finance.expenses) || []) {
      for (const id of e.receipts || []) add('photo', id);
    }
  }
  return out;
}

/* 복구할 데이터의 뼈대만 검사한다(모르는 필드는 그대로 보존). */
function validState(state) {
  if (!state || typeof state !== 'object' || Array.isArray(state)) return '백업 데이터 형식이 올바르지 않습니다.';
  if (!Array.isArray(state.sites)) return '현장 목록(sites)이 없습니다.';
  if (state.sites.length > LIMITS.sites) return '현장이 너무 많습니다(최대 ' + LIMITS.sites + '개).';
  for (const s of state.sites) {
    if (!s || typeof s !== 'object' || typeof s.id !== 'string' || !s.id) return '현장 정보가 손상되었습니다.';
    if (!Array.isArray(s.tasks)) return '공정 목록이 손상되었습니다.';
    if (s.tasks.length > LIMITS.tasks) return '공정이 너무 많습니다(현장당 최대 ' + LIMITS.tasks + '개).';
  }
  return '';
}

export default async function handler(req, res) {
  const token = bearer(req);
  if (!verifyToken(token)) {
    return send(res, 401, { ok: false, error: '관리자 로그인이 필요합니다.' });
  }

  if (req.method === 'GET') {
    try {
      const snap = await readStateSnapshot();
      let state = null;
      if (snap.text) {
        state = JSON.parse(snap.text);
      }
      if (!state || !Array.isArray(state.sites)) {
        return send(res, 404, { ok: false, error: '저장된 공정표가 없습니다.' });
      }
      const files = fileList(state);
      return send(res, 200, {
        ok: true,
        format: 'hhauz-full-backup',
        version: 1,
        exportedAt: new Date().toISOString(),
        rev: state.rev || 0,
        updatedAt: state.updatedAt || '',
        state,
        files
      });
    } catch (e) {
      return send(res, 500, { ok: false, error: '백업 데이터를 읽지 못했습니다: ' + (e && e.message ? e.message : 'unknown') });
    }
  }

  if (req.method !== 'POST') return send(res, 405, { ok: false, error: 'Method Not Allowed' });

  let body;
  try {
    body = await readJsonBody(req);
  } catch (e) {
    if (e && e.message === 'BODY_TOO_LARGE') return send(res, 413, { ok: false, error: '요청 데이터가 너무 큽니다.' });
    return send(res, 400, { ok: false, error: '잘못된 요청 형식입니다.' });
  }

  const action = body && typeof body.action === 'string' ? body.action : '';

  /* 데이터와 파일이 저장소에 온전히 있는지 검사한다. */
  if (action === 'verify') {
    try {
      const snap = await readStateSnapshot();
      const state = body.state || (snap.text ? JSON.parse(snap.text) : null);
      const bad = validState(state);
      if (bad) return send(res, 400, { ok: false, error: bad });
      const files = fileList(state);
      const missing = [];
      for (const f of files) {
        if (!(await valueExists(fileKey(f.kind, f.id)))) missing.push(f);
      }
      return send(res, 200, {
        ok: missing.length === 0,
        rev: state.rev || 0,
        sites: state.sites.length,
        files: files.length,
        checked: files.length - missing.length,
        missing
      });
    } catch (e) {
      return send(res, 500, { ok: false, error: '검증하지 못했습니다: ' + (e && e.message ? e.message : 'unknown') });
    }
  }

  /* 백업 파일 한 개를 원래 id 로 되돌려 쓴다. */
  if (action === 'restore-file') {
    const kind = KINDS.indexOf(body.kind) >= 0 ? body.kind : '';
    const id = cleanPhotoId(body.id);
    if (!kind || !id) return send(res, 400, { ok: false, error: '파일 정보가 올바르지 않습니다.' });
    const raw = typeof body.data === 'string' ? body.data : '';
    const m = raw.match(/^data:([a-z0-9.+/-]+);base64,([A-Za-z0-9+/=]+)$/i) || raw.match(/^([A-Za-z0-9+/=]+)$/);
    if (!m) return send(res, 400, { ok: false, error: '파일 데이터가 올바르지 않습니다.' });
    const declaredType = m.length === 3 ? m[1].toLowerCase() : String(body.type || '').toLowerCase();
    const allowed = kind === 'signature' ? ['image/png'] : IMAGE_TYPES.concat(['application/pdf']);
    const type = allowed.indexOf(declaredType) >= 0 ? declaredType : (kind === 'signature' ? 'image/png' : 'image/jpeg');
    const buf = Buffer.from(m[m.length - 1], 'base64');
    const cap = kind === 'signature' ? MAX_SIGNATURE_BYTES : MAX_FILE_BYTES;
    if (!buf.length || buf.length > cap) {
      return send(res, 400, { ok: false, error: '파일 용량이 올바르지 않습니다.' });
    }
    try {
      await restoreFile(kind, id, buf.toString('base64'), type);
      const ok = await valueExists(fileKey(kind, id));
      if (!ok) return send(res, 500, { ok: false, error: '파일을 저장하지 못했습니다.' });
      return send(res, 200, { ok: true, kind, id, size: buf.length, type });
    } catch (e) {
      return send(res, 500, { ok: false, error: '파일을 저장하지 못했습니다: ' + (e && e.message ? e.message : 'unknown') });
    }
  }

  /* 전체 현장 데이터를 한 번에 교체(복구)하고, 다시 읽어 일치하는지 확인한다. */
  if (action === 'restore-state') {
    const input = body.state;
    const bad = validState(input);
    if (bad) return send(res, 400, { ok: false, error: bad });
    const snap = await readStateSnapshot();
    let currentRev = 0;
    if (snap.text) {
      try { currentRev = Number(JSON.parse(snap.text).rev) || 0; } catch (e) { currentRev = 0; }
    }
    const next = {
      version: 1,
      rev: Math.max(currentRev, Number(input.rev) || 0) + 1,
      updatedAt: new Date().toISOString(),
      sites: input.sites
    };
    try {
      const result = await writeState(JSON.stringify(next), {
        expectedHead: typeof body.expectedHead === 'string' ? body.expectedHead : undefined,
        rev: next.rev
      });
      if (!result.ok) {
        return send(res, 409, { ok: false, code: 'conflict', error: '그 사이 다른 저장이 있었습니다. 새로고침 후 다시 복구해 주세요.' });
      }
      const check = await readStateSnapshot();
      let saved = null;
      try { saved = check.text ? JSON.parse(check.text) : null; } catch (e) { saved = null; }
      const same = !!(saved && Array.isArray(saved.sites) && JSON.stringify(saved.sites) === JSON.stringify(next.sites));
      const files = fileList(next);
      const missing = [];
      for (const f of files) {
        if (!(await valueExists(fileKey(f.kind, f.id)))) missing.push(f);
      }
      return send(res, 200, {
        ok: same,
        verified: same,
        rev: next.rev,
        sites: next.sites.length,
        files: files.length,
        missing,
        error: same ? '' : '복구한 데이터가 저장된 내용과 다릅니다.'
      });
    } catch (e) {
      return send(res, 500, { ok: false, error: '복구하지 못했습니다: ' + (e && e.message ? e.message : 'unknown') });
    }
  }

  return send(res, 400, { ok: false, error: '알 수 없는 요청입니다.' });
}
