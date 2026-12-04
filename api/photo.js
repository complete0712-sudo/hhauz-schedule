// 하우즈 현장공정표 — 마감사진 · 계약서 · 작업지시서 파일 API (Vercel Serverless Function + Upstash Redis)
// POST   /api/photo            : 사진 업로드 (관리자 토큰 또는 해당 현장의 시공자 링크 키)
// POST   /api/photo?kind=contract : 계약서(PDF·사진) 업로드 (관리자 토큰 필요)
// POST   /api/photo?kind=workorder : 작업지시서(PDF·사진) 업로드 (관리자 토큰 필요)
// GET    /api/photo?id=...     : 사진 바이너리 반환 (공개)
// GET    /api/photo?id=...&kind=contract : 계약서 바이너리 반환 (관리자 토큰 필요)
// GET    /api/photo?id=...&kind=workorder : 작업지시서 바이너리 반환 (공개 · 고객 열람용)
// DELETE /api/photo?id=...     : 사진/계약서/작업지시서 삭제 (관리자 토큰 필요)
//
// 파일 본문은 저장소(Upstash Redis)에 base64로 들어간다. 목록 조회(list) 없이 키를 바로 만든다.
// 예전 Vercel Blob 스토어(무료 한도 초과로 차단됨)에 남아 있는 파일은
// BLOB_ARCHIVE_BASE 로 폴백해서 읽는다 — 차단이 풀리면 같은 주소에서 자동으로 다시 보인다.

import { randomUUID, createHmac, timingSafeEqual } from 'node:crypto';
import { readFile, writeFile, deleteFile, readStateSnapshot } from '../lib/store.js';

const MAX_BYTES = 4 * 1024 * 1024;
const MAX_BODY = 6 * 1024 * 1024;
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const CONTRACT_TYPES = IMAGE_TYPES.concat(['application/pdf']);
const WORK_ORDER_TYPES = IMAGE_TYPES.concat(['application/pdf']);
const KINDS = ['photo', 'contract', 'workorder', 'signature'];
const SIGNATURE_TYPES = ['image/png'];

/*
 * 사진·서명은 브라우저에만 캐시한다(private). 예전에는 public·1년 immutable 로 내려
 * Vercel 엣지에 사본이 남았고, 현장을 '완전 삭제'해 Redis 키를 지워도 원본 URL 로
 * 계속 열렸다. 공유 캐시에 사본을 두지 않으면 삭제가 실제로 삭제가 된다.
 * 계약서는 관리자 전용이므로 아예 저장하지 않는다.
 */
function fileCacheControl(kind) {
  if (kind === 'contract') return 'private, no-store, max-age=0';
  return 'private, max-age=86400';
}

function sendJson(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
  res.end(JSON.stringify(body));
}

/* v17 — 기본 PIN '0000' 을 쓰지 않는다. EDIT_PIN 이 없으면 파일 쓰기·계약서 열람을 모두 잠근다. */
function pinConfig() {
  const raw = typeof process.env.EDIT_PIN === 'string' ? process.env.EDIT_PIN.trim() : '';
  return { value: raw, configured: !!raw };
}

function tokenSecret() {
  const extra = typeof process.env.EDIT_SECRET === 'string' ? process.env.EDIT_SECRET.trim() : '';
  return 'hhauz-schedule|' + pinConfig().value + '|' + (extra || 'v1');
}

function b64url(buf) {
  return Buffer.from(buf).toString('base64')
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function signPayload(payload) {
  return b64url(createHmac('sha256', tokenSecret()).update(payload).digest());
}

function safeEqual(a, b) {
  const ba = Buffer.from(String(a), 'utf8');
  const bb = Buffer.from(String(b), 'utf8');
  if (ba.length !== bb.length) {
    timingSafeEqual(ba, ba);
    return false;
  }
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

function cleanPhotoId(v) {
  return (typeof v === 'string' && /^[0-9a-f-]{20,64}$/i.test(v)) ? v : '';
}

function cleanKind(v) {
  const k = typeof v === 'string' ? v.trim().toLowerCase() : '';
  return KINDS.indexOf(k) >= 0 ? k : '';
}

function cleanFileName(v) {
  if (typeof v !== 'string') return '';
  const base = v.replace(/[\\/]/g, ' ').replace(/[\u0000-\u001F\u007F]/g, '').replace(/\s+/g, ' ').trim();
  return base.slice(0, 90);
}

function prefixOf(kind) {
  if (kind === 'contract') return 'docs/';
  if (kind === 'workorder') return 'workorders/';
  if (kind === 'signature') return 'signatures/';
  return 'photos/';
}

function defaultName(kind) {
  if (kind === 'contract') return '계약서';
  if (kind === 'workorder') return '작업지시서';
  if (kind === 'signature') return '서명';
  return '마감사진';
}

function bearer(req) {
  const h = req.headers['authorization'] || '';
  return (typeof h === 'string' && h.slice(0, 7).toLowerCase() === 'bearer ') ? h.slice(7).trim() : '';
}

/*
 * 시공자(반장님) 사진 업로드 — 시공자용 링크의 site·k 를 헤더로 받아 그 현장 키가 맞을 때만.
 * 사진(kind=photo)만 열고, 계약서·작업지시서·서명은 관리자 전용 그대로다.
 */
const PARTNER_KEY_RE = /^[a-z0-9]{16,64}$/;
const PARTNER_SITE_RE = /^[A-Za-z0-9_-]{1,60}$/;
const partnerHits = new Map();
const PARTNER_WINDOW_MS = 10 * 60 * 1000;
const PARTNER_MAX = 40;

function partnerUploadAllowed(key) {
  const now = Date.now();
  const row = partnerHits.get(key);
  if (!row || row.resetAt < now) {
    partnerHits.set(key, { count: 1, resetAt: now + PARTNER_WINDOW_MS });
    return true;
  }
  if (row.count >= PARTNER_MAX) return false;
  row.count += 1;
  return true;
}

async function partnerSiteFor(req) {
  const h = req.headers || {};
  const siteId = typeof h['x-partner-site'] === 'string' ? h['x-partner-site'].trim() : '';
  const key = typeof h['x-partner-key'] === 'string' ? h['x-partner-key'].trim().toLowerCase() : '';
  if (!siteId || !PARTNER_SITE_RE.test(siteId) || !PARTNER_KEY_RE.test(key)) return null;
  const snap = await readStateSnapshot();
  if (!snap || !snap.text) return null;
  let doc = null;
  try { doc = JSON.parse(snap.text); } catch (e) { return null; }
  const sites = doc && Array.isArray(doc.sites) ? doc.sites : [];
  for (const s of sites) {
    if (s && s.id === siteId && typeof s.partnerKey === 'string' && s.partnerKey && safeEqual(s.partnerKey, key)) return s;
  }
  return null;
}

function authToken(req, body) {
  const fromHeader = bearer(req);
  if (fromHeader) return fromHeader;
  return body && typeof body.token === 'string' ? body.token : '';
}

function queryValue(req, key) {
  const q = req.query || {};
  const v = q[key];
  return Array.isArray(v) ? v[0] : v;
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

export default async function handler(req, res) {
  if (req.method === 'GET') {
    const kind = cleanKind(queryValue(req, 'kind')) || 'photo';
    const id = cleanPhotoId(queryValue(req, 'id'));
    if (!id) return sendJson(res, 400, { ok: false, error: '잘못된 파일 ID입니다.' });

    /* 계약서는 관리자 전용 — 관리자 토큰 없이는 파일 자체를 내려주지 않는다. */
    if (kind === 'contract' && !verifyToken(bearer(req) || authToken(req, null))) {
      return sendJson(res, 401, { ok: false, error: '편집 권한이 없습니다.' });
    }

    const path = prefixOf(kind) + id;
    const stored = await readFile(kind, id);
    if (stored && stored.base64) {
      const buf = Buffer.from(stored.base64, 'base64');
      res.statusCode = 200;
      res.setHeader('Content-Type', stored.type || (kind === 'photo' ? 'image/jpeg' : (kind === 'signature' ? 'image/png' : 'application/pdf')));
      res.setHeader('Cache-Control', fileCacheControl(kind));
      res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
      res.end(buf);
      return;
    }
    /* 옛 Vercel Blob 스토어(현재 무료 한도 초과로 차단)에만 있는 파일 — 차단이 풀리면 그대로 보인다. */
    const archive = String(process.env.BLOB_ARCHIVE_BASE || 'https://za9w7skbdmnal4j3.public.blob.vercel-storage.com').replace(/\/+$/, '');
    try {
      const upstream = await fetch(archive + '/' + path, { cache: 'no-store' });
      if (upstream.ok) {
        const buf = Buffer.from(await upstream.arrayBuffer());
        res.statusCode = 200;
        res.setHeader('Content-Type', upstream.headers.get('content-type') || (kind === 'photo' ? 'image/jpeg' : (kind === 'signature' ? 'image/png' : 'application/pdf')));
        res.setHeader('Cache-Control', fileCacheControl(kind));
        res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
        res.end(buf);
        return;
      }
    } catch (e) {}
    return sendJson(res, 404, { ok: false, error: '파일을 찾지 못했습니다.' });
  }

  if (req.method === 'POST') {
    let body;
    try {
      body = await readJsonBody(req);
    } catch (e) {
      if (e && e.message === 'BODY_TOO_LARGE') {
        return sendJson(res, 413, { ok: false, error: '파일이 너무 큽니다. 4MB 이하로 올려 주세요.' });
      }
      return sendJson(res, 400, { ok: false, error: '잘못된 요청입니다.' });
    }

    if (!verifyToken(authToken(req, body))) {
      /* 관리자 토큰이 없을 때 — 시공자 링크 키가 맞으면 사진(kind=photo)만 허용한다. */
      const kindWanted = cleanKind(body.kind) || 'photo';
      let partner = null;
      if (kindWanted === 'photo') partner = await partnerSiteFor(req);
      if (!partner) return sendJson(res, 401, { ok: false, error: '편집 권한이 없습니다.' });
      const ip = String((req.headers['x-forwarded-for'] || req.headers['x-real-ip'] || 'unknown')).split(',')[0].trim();
      if (!partnerUploadAllowed(partner.id + ':' + ip)) {
        return sendJson(res, 429, { ok: false, error: '사진을 너무 많이 올렸습니다. 잠시 뒤 다시 시도해 주세요.' });
      }
    }

    const kind = cleanKind(body.kind) || 'photo';
    const dataUrl = typeof body.data === 'string' ? body.data : '';
    const m = dataUrl.match(/^data:(image\/(?:jpeg|png|webp)|application\/pdf);base64,([A-Za-z0-9+/=]+)$/);
    const allowed = kind === 'photo' ? IMAGE_TYPES
      : (kind === 'signature' ? SIGNATURE_TYPES
        : (kind === 'contract' ? CONTRACT_TYPES : WORK_ORDER_TYPES));
    if (!m || allowed.indexOf(m[1]) < 0) {
      return sendJson(res, 400, {
        ok: false,
        error: kind === 'photo' || kind === 'signature'
          ? '지원하는 이미지 형식(JPEG/PNG/WEBP)이 아닙니다.'
          : '지원하는 파일 형식(PDF/JPEG/PNG/WEBP)이 아닙니다.'
      });
    }
    const buf = Buffer.from(m[2], 'base64');
    if (!buf.length || buf.length > MAX_BYTES) {
      return sendJson(res, 400, { ok: false, error: '파일 용량은 4MB 이하만 올릴 수 있습니다.' });
    }

    const id = randomUUID();
    const name = cleanFileName(body.name) || defaultName(kind);
    await writeFile(kind, id, buf.toString('base64'), m[1]);
    return sendJson(res, 200, {
      ok: true,
      id,
      kind,
      name,
      type: m[1],
      size: buf.length,
      uploadedAt: new Date().toISOString()
    });
  }

  if (req.method === 'DELETE') {
    if (!verifyToken(authToken(req, null))) {
      return sendJson(res, 401, { ok: false, error: '편집 권한이 없습니다.' });
    }
    const kind = cleanKind(queryValue(req, 'kind')) || 'photo';
    const id = cleanPhotoId(queryValue(req, 'id'));
    if (!id) return sendJson(res, 400, { ok: false, error: '잘못된 파일 ID입니다.' });
    await deleteFile(kind, id);
    return sendJson(res, 200, { ok: true });
  }
  return sendJson(res, 405, { ok: false, error: 'Method Not Allowed' });
}
