// 오하우 현장공정표 — 전체 백업 · 복구 API (관리자 전용)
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

import { timingSafeEqual, createHash } from 'node:crypto';
import { readStateSnapshot, writeState, restoreFile, valueExists, existingKeys, fileKey } from '../lib/store.js';
import { stateFileRefs } from '../lib/filerefs.js';
import { prepareAuth, verifyAdminToken } from '../lib/auth.js';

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

/* v37 — 토큰 서명·검증은 lib/auth.js 하나로 모았다(서명키는 PIN 과 무관한 무작위 값). */
function safeEqual(a, b) {
  const ba = Buffer.from(String(a), 'utf8');
  const bb = Buffer.from(String(b), 'utf8');
  if (ba.length !== bb.length) { timingSafeEqual(ba, ba); return false; }
  return timingSafeEqual(ba, bb);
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

/* 백업에 담을 파일 목록 — api/schedule.js 의 파일 정리(pruneFiles)와 같은 함수를 쓴다.
   (공정 사진·계약서·작업지시서·서명 + AS 사진·영수증·제안서 사진·홈 대표 이미지) */
function fileList(state) {
  return stateFileRefs(state);
}

/* 백업 요약 — 받는 사람이 파일 수를 바로 확인할 수 있게 종류별로 센다. */
function fileSummary(files) {
  const out = { total: files.length, photo: 0, contract: 0, workorder: 0, signature: 0 };
  for (const f of files) {
    if (Object.prototype.hasOwnProperty.call(out, f.kind)) out[f.kind] += 1;
  }
  return out;
}

/* 복구할 데이터의 뼈대만 검사한다(모르는 필드는 그대로 보존). */
/* 복구할 때 옮겨 담는 최상위 값 — 판·리비전·시각은 서버가 새로 매긴다. */
function restorableTop(doc) {
  const out = {};
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return out;
  for (const k of Object.keys(doc)) {
    if (k === 'version' || k === 'rev' || k === 'updatedAt') continue;
    if (doc[k] === undefined) continue;
    out[k] = doc[k];
  }
  return out;
}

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
  await prepareAuth();
  const token = bearer(req);
  if (!verifyAdminToken(token)) {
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
        /* v39.88 — 복구할 때 이 ZIP 이 어느 저장 상태에서 뜨였는지(CAS 토큰)를 되돌려 준다. */
        head: snap.head || '',
        fileCount: fileSummary(files),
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
      /* 파일이 수백 개여도 한 번에 확인한다(하나씩 GET 하면 10초 제한을 넘긴다). */
      const keys = files.map((f) => fileKey(f.kind, f.id));
      const have = await existingKeys(keys);
      const missing = files.filter((f, i) => !have.has(keys[i]));
      return send(res, 200, {
        ok: missing.length === 0,
        rev: state.rev || 0,
        sites: state.sites.length,
        files: files.length,
        byKind: fileSummary(files),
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
      /* 올린 바이트의 SHA-256 을 받는 쪽에 돌려준다 — 복구 후 원본과 같은지 비교할 수 있게. */
      const sha256 = createHash('sha256').update(buf).digest('hex');
      return send(res, 200, { ok: true, kind, id, size: buf.length, type, sha256 });
    } catch (e) {
      return send(res, 500, { ok: false, error: '파일을 저장하지 못했습니다: ' + (e && e.message ? e.message : 'unknown') });
    }
  }

  /*
   * 전체 현장 데이터를 한 번에 교체(복구)하고, 다시 읽어 일치하는지 확인한다.
   *
   * v39.88 — 복구 도중 중단되더라도 기존 데이터가 훼손되지 않도록 두 가지를 지킨다.
   *   ① 파일(restore-file)은 항상 "데이터 교체 전"에 끝나 있어야 한다. 데이터 교체는 마지막 한 번이라
   *      그전에 끊기면 저장된 공정표는 예전 그대로다(올라간 파일은 같은 id 의 같은 파일이라 해가 없다).
   *   ② 데이터 교체는 body.expectedHead 가 있으면 그 상태일 때만, 없으면 "지금 읽은 상태"일 때만 한다.
   *      그 사이 관리자가 저장했으면 덮어쓰지 않고 409 로 돌려보낸다(조용한 덮어쓰기 금지).
   */
  if (action === 'restore-state') {
    const input = body.state;
    const bad = validState(input);
    if (bad) return send(res, 400, { ok: false, error: bad });
    const snap = await readStateSnapshot();
    let currentRev = 0;
    let current = null;
    if (snap.text) {
      try { current = JSON.parse(snap.text); currentRev = Number(current.rev) || 0; } catch (e) { currentRev = 0; current = null; }
    }
    /* v39.92 — 예전에는 sites 만 옮겨 담아, 복구하면 회사 전체 데이터(팀 캘린더·신청서·팀원·라벨·
       회사 계좌·홈 대표 이미지)가 사라졌다. 이제 백업에 든 최상위 값을 모두 되돌리고,
       백업에 없는 값(그 기능이 생기기 전에 만든 ZIP)은 지금 값을 그대로 둔다. */
    const next = Object.assign({}, restorableTop(current), restorableTop(input), {
      version: 1,
      rev: Math.max(currentRev, Number(input.rev) || 0) + 1,
      updatedAt: new Date().toISOString(),
      sites: input.sites
    });
    /* 이 ZIP 을 받았을 때의 상태(head)와 지금 상태가 다르면 — 그 사이 저장이 있었다는 뜻이다.
       expectedHead 를 보내지 않은 복구는 "읽은 지금 상태"로 CAS 해서 그 틈의 덮어쓰기를 막는다. */
    const expectedHead = typeof body.expectedHead === 'string' && body.expectedHead
      ? body.expectedHead
      : (snap.head || null);
    try {
      const result = await writeState(JSON.stringify(next), {
        expectedHead: expectedHead === null ? undefined : expectedHead,
        rev: next.rev
      });
      if (!result.ok) {
        return send(res, 409, { ok: false, code: 'conflict', error: '그 사이 다른 저장이 있었습니다. 새로고침 후 다시 복구해 주세요.' });
      }
      const check = await readStateSnapshot();
      let saved = null;
      try { saved = check.text ? JSON.parse(check.text) : null; } catch (e) { saved = null; }
      const same = !!(saved && Array.isArray(saved.sites)
        && JSON.stringify(restorableTop(saved)) === JSON.stringify(restorableTop(next)));
      const files = fileList(next);
      const keys = files.map((f) => fileKey(f.kind, f.id));
      const have = await existingKeys(keys);
      const missing = files.filter((f, i) => !have.has(keys[i]));
      return send(res, 200, {
        ok: same,
        verified: same,
        rev: next.rev,
        sites: next.sites.length,
        files: files.length,
        missing,
        /* 복구 후에도 데이터·파일이 모두 맞을 때만 ok — 화면·테스트가 같은 판단을 쓰게. */
        complete: same && missing.length === 0,
        error: same ? '' : '복구한 데이터가 저장된 내용과 다릅니다.'
      });
    } catch (e) {
      return send(res, 500, { ok: false, error: '복구하지 못했습니다: ' + (e && e.message ? e.message : 'unknown') });
    }
  }

  return send(res, 400, { ok: false, error: '알 수 없는 요청입니다.' });
}
