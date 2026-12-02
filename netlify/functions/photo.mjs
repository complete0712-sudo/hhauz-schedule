// 하우즈 현장공정표 — 공정별 마감사진 API (Netlify Function + Blobs)
// POST   /api/photo            : 사진 업로드 (팀장 토큰 필요)  body { data: "data:image/jpeg;base64,..." } 또는 원본 바이너리
// GET    /api/photo?id=...     : 사진 바이너리 반환 (누구나 — 보기 전용 화면에서 사용)
// DELETE /api/photo?id=...     : 사진 삭제 (팀장 토큰 필요)
//
// 사진은 메인 JSON과 분리해 Blobs 키 `photo:{id}` 에 저장한다.

import { randomUUID, createHmac, timingSafeEqual } from 'node:crypto';
import { getStore, connectLambda } from '@netlify/blobs';

const STORE_NAME = 'hhauz-schedule';
const DEFAULT_PIN = '0000';
const MAX_BYTES = 3 * 1024 * 1024; // 3MB (클라이언트에서 1000px·JPEG 0.78로 압축 후 전송)
const MAX_BODY = 5 * 1024 * 1024;
const TOKEN_TTL_MS = 1000 * 60 * 60 * 24 * 90;

const TYPES = ['image/jpeg', 'image/png', 'image/webp'];

function reply(statusCode, body, extra) {
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store, max-age=0',
    'X-Robots-Tag': 'noindex, nofollow, noarchive'
  };
  if (extra) {
    for (const k in extra) {
      if (Object.prototype.hasOwnProperty.call(extra, k)) headers[k] = extra[k];
    }
  }
  return { statusCode, headers, body: JSON.stringify(body) };
}

function pinConfig() {
  const raw = typeof process.env.EDIT_PIN === 'string' ? process.env.EDIT_PIN.trim() : '';
  if (!raw) return { value: DEFAULT_PIN, isDefault: true };
  return { value: raw, isDefault: false };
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
  if (typeof token !== 'string' || token.length < 8 || token.length > 200) return false;
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== 'v1') return false;
  const payload = parts[0] + '.' + parts[1];
  if (!safeEqual(signPayload(payload), parts[2])) return false;
  const exp = Number(parts[1]);
  return Number.isFinite(exp) && exp > Date.now();
}

function tokenFrom(event) {
  const h = event.headers || {};
  const auth = h.authorization || h.Authorization || '';
  if (typeof auth === 'string' && auth.indexOf('Bearer ') === 0) return auth.slice(7).trim();
  const alt = h['x-edit-token'] || (h['X-Edit-Token'] || '');
  return typeof alt === 'string' ? alt.trim() : '';
}

function photoId(value) {
  return (typeof value === 'string' && /^[0-9a-f-]{20,64}$/i.test(value)) ? value : '';
}

function store() {
  return getStore(STORE_NAME);
}

function decodeDataUrl(value) {
  if (typeof value !== 'string') return null;
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=\s]+)$/.exec(value.trim());
  if (!m) return null;
  const buf = Buffer.from(m[2].replace(/\s+/g, ''), 'base64');
  return { contentType: m[1], buffer: buf };
}

export const handler = async (event) => {
  if (event && event.blobs) connectLambda(event);
  const method = String(event.httpMethod || 'GET').toUpperCase();
  const headers = event.headers || {};

  try {
    if (method === 'OPTIONS') return reply(204, {});

    if (method === 'GET' || method === 'HEAD') {
      const params = event.queryStringParameters || {};
      const id = photoId(params.id);
      if (!id) return reply(400, { ok: false, error: '사진 id가 필요합니다.' });
      const found = await store().getWithMetadata('photo:' + id, { type: 'arrayBuffer' });
      if (!found || !found.data) return reply(404, { ok: false, error: '사진을 찾지 못했습니다.' });
      const type = (found.metadata && found.metadata.contentType) || 'image/jpeg';
      const bytes = Buffer.from(found.data);
      return {
        statusCode: 200,
        headers: {
          'Content-Type': TYPES.indexOf(type) >= 0 ? type : 'image/jpeg',
          'Content-Length': String(bytes.length),
          'Cache-Control': 'public, max-age=31536000, immutable',
          'X-Robots-Tag': 'noindex, nofollow, noarchive',
          'X-Content-Type-Options': 'nosniff'
        },
        body: bytes.toString('base64'),
        isBase64Encoded: true
      };
    }

    if (method === 'POST') {
      const type = String(headers['content-type'] || headers['Content-Type'] || '').toLowerCase();

      if (type.indexOf('application/json') !== 0) {
        if (!verifyToken(tokenFrom(event))) {
          return reply(401, { ok: false, error: '편집 권한이 없습니다.' });
        }
        let raw = event.body;
        if (raw == null) return reply(400, { ok: false, error: '사진 데이터가 없습니다.' });
        const buf = event.isBase64Encoded ? Buffer.from(raw, 'base64') : Buffer.from(raw, 'utf8');
        return savePhoto(buf, TYPES.indexOf(type) >= 0 ? type : 'image/jpeg');
      }

      const raw = event.body == null ? '' : (event.isBase64Encoded ? Buffer.from(event.body, 'base64').toString('utf8') : event.body);
      if (typeof raw !== 'string' || raw.length > MAX_BODY) {
        return reply(413, { ok: false, error: '사진 용량이 너무 큽니다.' });
      }
      let body = null;
      try { body = JSON.parse(raw); } catch (e) { body = null; }
      if (!body || typeof body !== 'object') {
        return reply(400, { ok: false, error: '요청 형식이 올바르지 않습니다.' });
      }
      if (!verifyToken(body.token || tokenFrom(event))) {
        return reply(401, { ok: false, error: '편집 권한이 없습니다. 팀장 로그인 후 다시 시도해 주세요.' });
      }
      if (body.action === 'delete') {
        const id = photoId(body.id);
        if (!id) return reply(400, { ok: false, error: '사진 id가 필요합니다.' });
        await store().delete('photo:' + id);
        return reply(200, { ok: true });
      }
      const decoded = decodeDataUrl(body.data);
      if (!decoded) return reply(400, { ok: false, error: '지원하지 않는 이미지 형식입니다.' });
      return savePhoto(decoded.buffer, decoded.contentType);
    }

    if (method === 'DELETE') {
      if (!verifyToken(tokenFrom(event))) {
        return reply(401, { ok: false, error: '편집 권한이 없습니다.' });
      }
      const params = event.queryStringParameters || {};
      const id = photoId(params.id);
      if (!id) return reply(400, { ok: false, error: '사진 id가 필요합니다.' });
      await store().delete('photo:' + id);
      return reply(200, { ok: true });
    }

    return reply(405, { ok: false, error: '허용되지 않은 메서드입니다.' }, { Allow: 'GET, POST, DELETE, OPTIONS' });
  } catch (e) {
    return reply(500, { ok: false, error: '사진을 처리하지 못했습니다. 잠시 후 다시 시도해 주세요.' });
  }
};

async function savePhoto(buffer, contentType) {
  if (!buffer || !buffer.length) return reply(400, { ok: false, error: '사진 데이터가 비어 있습니다.' });
  if (buffer.length > MAX_BYTES) return reply(413, { ok: false, error: '사진은 3MB 이하만 올릴 수 있습니다.' });
  const id = randomUUID();
  // Blobs에는 ArrayBuffer로 넣는다 (Buffer는 뷰일 수 있음)
  let payload = buffer;
  if (buffer && buffer.buffer && typeof buffer.byteOffset === 'number') {
    payload = (buffer.byteOffset === 0 && buffer.byteLength === buffer.buffer.byteLength)
      ? buffer.buffer
      : buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
  }
  await store().set('photo:' + id, payload, { metadata: { contentType: contentType, bytes: buffer.length } });
  return reply(200, { ok: true, id: id, bytes: buffer.length });
}
