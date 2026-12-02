// 하우즈 현장공정표 — 공정별 마감사진 API (Vercel Serverless Function + Vercel Blob, v2)
// POST   /api/photo            : 사진 업로드 (팀장 토큰 필요)
// GET    /api/photo?id=...     : 사진 바이너리 반환
// DELETE /api/photo?id=...     : 사진 삭제 (팀장 토큰 필요)

import { randomUUID, createHmac, timingSafeEqual } from 'node:crypto';
import { put, list, del } from '@vercel/blob';

const DEFAULT_PIN = '0000';
const MAX_BYTES = 3 * 1024 * 1024;
const MAX_BODY = 5 * 1024 * 1024;
const TYPES = ['image/jpeg', 'image/png', 'image/webp'];

function sendJson(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
  res.end(JSON.stringify(body));
}

function pinConfig() {
  const raw = typeof process.env.EDIT_PIN === 'string' ? process.env.EDIT_PIN.trim() : '';
  return raw || DEFAULT_PIN;
}

function tokenSecret() {
  const extra = typeof process.env.EDIT_SECRET === 'string' ? process.env.EDIT_SECRET.trim() : '';
  return 'hhauz-schedule|' + pinConfig() + '|' + (extra || 'v1');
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
  if (typeof token !== 'string' || token.length < 8 || token.length > 200) return false;
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== 'v1') return false;
  const payload = parts[0] + '.' + parts[1];
  if (!safeEqual(signPayload(payload), parts[2])) return false;
  const exp = Number(parts[1]);
  return Number.isFinite(exp) && exp > Date.now();
}

function cleanPhotoId(v) {
  return (typeof v === 'string' && /^[0-9a-f-]{20,64}$/i.test(v)) ? v : '';
}

function authToken(req, body) {
  const h = req.headers['authorization'] || '';
  if (typeof h === 'string' && h.slice(0, 7).toLowerCase() === 'bearer ') {
    return h.slice(7).trim();
  }
  return body && typeof body.token === 'string' ? body.token : '';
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
  if (!process.env.BLOB_READ_WRITE_TOKEN) {
    return sendJson(res, 500, { ok: false, error: 'Vercel Storage(Blob) 연결이 필요합니다.' });
  }

  if (req.method === 'GET') {
    const id = cleanPhotoId(req.query && req.query.id);
    if (!id) return sendJson(res, 400, { ok: false, error: '잘못된 사진 ID입니다.' });
    const found = await list({ prefix: 'photos/' + id, limit: 2 });
    const blob = (found.blobs || []).find((b) => b.pathname === 'photos/' + id);
    if (!blob) return sendJson(res, 404, { ok: false, error: '사진을 찾지 못했습니다.' });
    const upstream = await fetch(blob.url);
    if (!upstream.ok) return sendJson(res, 404, { ok: false, error: '사진을 불러오지 못했습니다.' });
    const buf = Buffer.from(await upstream.arrayBuffer());
    res.statusCode = 200;
    res.setHeader('Content-Type', upstream.headers.get('content-type') || 'image/jpeg');
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
    res.end(buf);
    return;
  }

  if (req.method === 'POST') {
    let body;
    try {
      body = await readJsonBody(req);
    } catch (e) {
      if (e && e.message === 'BODY_TOO_LARGE') {
        return sendJson(res, 413, { ok: false, error: '사진 파일이 너무 큽니다.' });
      }
      return sendJson(res, 400, { ok: false, error: '잘못된 요청입니다.' });
    }

    if (!verifyToken(authToken(req, body))) {
      return sendJson(res, 401, { ok: false, error: '편집 권한이 없습니다.' });
    }

    const dataUrl = typeof body.data === 'string' ? body.data : '';
    const m = dataUrl.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/);
    if (!m || !TYPES.includes(m[1])) {
      return sendJson(res, 400, { ok: false, error: '지원하는 이미지 형식(JPEG/PNG/WEBP)이 아닙니다.' });
    }
    const buf = Buffer.from(m[2], 'base64');
    if (!buf.length || buf.length > MAX_BYTES) {
      return sendJson(res, 400, { ok: false, error: '사진 용량은 3MB 이하만 올릴 수 있습니다.' });
    }

    const id = randomUUID();
    await put('photos/' + id, buf, {
      access: 'public',
      contentType: m[1],
      addRandomSuffix: false,
      allowOverwrite: true
    });
    return sendJson(res, 200, { ok: true, id });
  }

  if (req.method === 'DELETE') {
    if (!verifyToken(authToken(req, null))) {
      return sendJson(res, 401, { ok: false, error: '편집 권한이 없습니다.' });
    }
    const id = cleanPhotoId(req.query && req.query.id);
    if (!id) return sendJson(res, 400, { ok: false, error: '잘못된 사진 ID입니다.' });
    const found = await list({ prefix: 'photos/' + id, limit: 2 });
    for (const b of found.blobs || []) {
      await del(b.url);
    }
    return sendJson(res, 200, { ok: true });
  }

  return sendJson(res, 405, { ok: false, error: 'Method Not Allowed' });
}
