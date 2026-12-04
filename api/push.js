// 하우즈 현장공정표 — Web Push 알림 API (v36)
//
// GET  /api/push?action=vapid-public-key   : VAPID 공개키 (구독 화면이 쓴다)
// POST /api/push  { action:'subscribe' }   : 이 기기를 알림 구독자로 등록 (endpoint 기준 upsert)
// POST /api/push  { action:'unsubscribe' } : 이 기기 구독 해지
// POST /api/push  { action:'test' }        : (관리자 전용) 관리자 기기로 테스트 알림
//
// 권한
//   admin   : 관리자 토큰(Authorization: Bearer … 또는 body.token) 필수 · 현장과 무관(전체)
//   client  : 그 현장의 고객 링크 키(?c= 의 clientKey) 또는 동·호수 열람 토큰(X-Site-Tokens)
//   partner : 그 현장의 시공자 키(X-Partner-Site·X-Partner-Key 또는 body.partnerKey)
//
// VAPID 키는 lib/push.js 가 환경변수 → Redis → 1회 생성 순서로 마련한다(수동 설정 불필요).

import { createHmac, timingSafeEqual } from 'node:crypto';
import { readStateSnapshot } from '../lib/store.js';
import {
  getVapidKeys, cleanSubscription, upsertSubscription, removeSubscription,
  findSubscriptionByEndpoint, sendAdminTest
} from '../lib/push.js';

const TOKEN_TTL_MS = 1000 * 60 * 60 * 24 * 90;
const BODY_LIMIT = 64 * 1024;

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
  return Buffer.from(buf).toString('base64')
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function safeEqual(a, b) {
  const ba = Buffer.from(String(a), 'utf8');
  const bb = Buffer.from(String(b), 'utf8');
  if (ba.length !== bb.length) {
    try { timingSafeEqual(ba, ba); } catch (e) {}
    return false;
  }
  return timingSafeEqual(ba, bb);
}

function signPayload(payload) {
  return b64url(createHmac('sha256', tokenSecret()).update(payload).digest());
}

/* api/schedule.js 의 verifyToken·verifySiteToken 과 같은 규칙이어야 한다. */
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
  return exp <= Date.now() + TOKEN_TTL_MS + 60 * 1000;
}

function verifySiteToken(token, siteId) {
  if (typeof token !== 'string' || token.length < 10 || token.length > 240) return false;
  const parts = token.split('.');
  if (parts.length !== 4 || parts[0] !== 's1' || parts[1] !== siteId) return false;
  const payload = parts[0] + '.' + parts[1] + '.' + parts[2];
  if (!safeEqual(signPayload(payload), parts[3])) return false;
  const exp = Number(parts[2]);
  return Number.isFinite(exp) && exp > Date.now();
}

function cleanId(value) {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{1,60}$/.test(value.trim()) ? value.trim() : '';
}

function cleanKey(value) {
  return typeof value === 'string' ? value.trim().toLowerCase().slice(0, 120) : '';
}

function readQuery(req) {
  if (req.query && typeof req.query === 'object') return req.query;
  const out = {};
  try {
    const u = new URL('http://x' + (req.url || '/'));
    u.searchParams.forEach((v, k) => { out[k] = v; });
  } catch (e) {}
  return out;
}

async function readJsonBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') return JSON.parse(req.body);
  const chunks = [];
  let total = 0;
  for await (const ch of req) {
    total += ch.length;
    if (total > BODY_LIMIT) throw new Error('BODY_TOO_LARGE');
    chunks.push(ch);
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  return raw ? JSON.parse(raw) : {};
}

function headerOf(req, name) {
  const h = (req && req.headers) || {};
  const v = h[name] || h[name.toLowerCase()];
  return typeof v === 'string' ? v : '';
}

function bearerToken(req) {
  const auth = headerOf(req, 'authorization');
  return auth.slice(0, 7).toLowerCase() === 'bearer ' ? auth.slice(7).trim() : '';
}

function siteTokens(req) {
  const raw = headerOf(req, 'x-site-tokens');
  if (!raw || raw.length < 2 || raw.length > 4096) return {};
  try {
    const parsed = JSON.parse(raw);
    return (parsed && typeof parsed === 'object') ? parsed : {};
  } catch (e) { return {}; }
}

async function readSites() {
  const snap = await readStateSnapshot();
  if (!snap || snap.text == null || snap.text === '') return [];
  try {
    const doc = JSON.parse(snap.text);
    return Array.isArray(doc && doc.sites) ? doc.sites : [];
  } catch (e) { return []; }
}

function findSite(sites, id) {
  return (sites || []).find((s) => s && s.id === id) || null;
}

/*
 * 요청자가 어느 역할로, 어느 현장에 구독할 수 있는지 확인한다.
 * 돌려주는 값: { role, siteId, site } 또는 { error: { status, message } }
 */
async function resolveIdentity(req, body) {
  const sites = await readSites();
  const adminToken = bearerToken(req) || (typeof body.token === 'string' ? body.token : '');
  if (verifyToken(adminToken)) return { role: 'admin', siteId: null, site: null };

  /* 시공자 — 현장 하나에만 묶인다. */
  const pSite = cleanId(headerOf(req, 'x-partner-site') || body.siteId);
  const pKey = cleanKey(headerOf(req, 'x-partner-key') || body.partnerKey);
  if (pKey) {
    const site = pSite ? findSite(sites, pSite) : null;
    if (!site || !site.partnerKey || !safeEqual(cleanKey(site.partnerKey), pKey)) {
      return { error: { status: 403, message: '시공자 링크가 올바르지 않습니다.' } };
    }
    return { role: 'partner', siteId: site.id, site };
  }

  /* 고객 — 그 현장의 고객 링크 키 또는 동·호수 열람 토큰. */
  const siteId = cleanId(body.siteId);
  if (siteId) {
    const site = findSite(sites, siteId);
    if (!site) return { error: { status: 404, message: '현장을 찾지 못했습니다.' } };
    const clientKey = cleanKey(body.clientKey);
    if (clientKey && site.clientKey && safeEqual(cleanKey(site.clientKey), clientKey)) {
      return { role: 'client', siteId: site.id, site };
    }
    const tokens = siteTokens(req);
    const token = (typeof tokens[site.id] === 'string' && tokens[site.id]) || (typeof body.siteToken === 'string' ? body.siteToken : '');
    if (verifySiteToken(token, site.id)) return { role: 'client', siteId: site.id, site };
    return { error: { status: 403, message: '현장 열람 권한이 없습니다. 아파트명과 동·호수를 다시 확인해 주세요.' } };
  }

  return { error: { status: 401, message: '알림을 켤 권한을 확인하지 못했습니다.' } };
}

export default async function handler(req, res) {
  try {
    if (req.method === 'GET') {
      const q = readQuery(req);
      const action = typeof q.action === 'string' ? q.action : '';
      if (action === 'vapid-public-key' || action === 'push-key' || action === '') {
        const keys = await getVapidKeys();
        if (!keys.publicKey) return send(res, 503, { ok: false, error: '푸시 키를 준비하지 못했습니다.' });
        return send(res, 200, {
          ok: true,
          publicKey: keys.publicKey,
          subject: 'mailto:admin@hhauz.kr',
          source: keys.source
        });
      }
      return send(res, 400, { ok: false, error: '알 수 없는 요청입니다.' });
    }

    if (req.method !== 'POST') return send(res, 405, { ok: false, error: 'Method Not Allowed' });

    let body;
    try {
      body = await readJsonBody(req);
    } catch (e) {
      if (e && e.message === 'BODY_TOO_LARGE') return send(res, 413, { ok: false, error: '요청 데이터가 너무 큽니다.' });
      return send(res, 400, { ok: false, error: '잘못된 요청 형식입니다.' });
    }
    if (!body || typeof body !== 'object') return send(res, 400, { ok: false, error: '잘못된 요청 형식입니다.' });

    const action = typeof body.action === 'string' ? body.action : '';

    /* ---- 테스트 알림 (관리자 전용) ---- */
    if (action === 'test') {
      const adminToken = bearerToken(req) || (typeof body.token === 'string' ? body.token : '');
      if (!verifyToken(adminToken)) {
        return send(res, 401, { ok: false, error: '편집 권한이 없습니다. 관리자 로그인 후 다시 시도해 주세요.' });
      }
      const result = await sendAdminTest();
      return send(res, 200, { ok: true, sent: result.sent, failed: result.failed, removed: result.removed, total: result.total });
    }

    /* ---- 구독 ---- */
    if (action === 'subscribe') {
      const sub = cleanSubscription(body.subscription);
      if (!sub) return send(res, 400, { ok: false, error: '구독 정보가 올바르지 않습니다.' });
      const wantRole = typeof body.role === 'string' ? body.role : '';
      const who = await resolveIdentity(req, body);
      if (who.error) return send(res, who.error.status, { ok: false, error: who.error.message });
      if (wantRole === 'admin' && who.role !== 'admin') {
        return send(res, 401, { ok: false, error: '관리자 알림은 관리자 로그인 후 켤 수 있습니다.' });
      }
      if (wantRole && wantRole !== 'admin' && wantRole !== who.role) {
        return send(res, 403, { ok: false, error: '이 화면에서 켤 수 있는 알림이 아닙니다.' });
      }
      const saved = await upsertSubscription({
        role: who.role,
        siteId: who.siteId,
        subscription: sub,
        userAgent: headerOf(req, 'user-agent')
      });
      return send(res, 200, {
        ok: true,
        role: saved.entry.role,
        siteId: saved.entry.siteId,
        created: saved.created,
        total: saved.total
      });
    }

    /* ---- 해지 ---- */
    if (action === 'unsubscribe') {
      const endpoint = typeof body.endpoint === 'string' ? body.endpoint.trim() : '';
      if (!/^https:\/\/[^\s]{8,900}$/i.test(endpoint)) {
        return send(res, 400, { ok: false, error: '구독 정보가 올바르지 않습니다.' });
      }
      const adminToken = bearerToken(req) || (typeof body.token === 'string' ? body.token : '');
      const isAdmin = verifyToken(adminToken);
      const existing = await findSubscriptionByEndpoint(endpoint);
      if (!isAdmin && existing) {
        /* 남의 구독을 지우지 못하게 — 그 구독의 역할·현장 권한이 있어야 한다. */
        const who = await resolveIdentity(req, body);
        if (who.error) return send(res, who.error.status, { ok: false, error: who.error.message });
        if (who.role !== existing.role || (who.role !== 'admin' && who.siteId !== existing.siteId)) {
          return send(res, 403, { ok: false, error: '이 기기의 알림을 해지할 권한이 없습니다.' });
        }
      }
      const result = await removeSubscription(endpoint);
      return send(res, 200, { ok: true, removed: result.removed, total: result.total });
    }

    return send(res, 400, { ok: false, error: '알 수 없는 요청입니다.' });
  } catch (e) {
    if (res.headersSent) {
      try { res.end(); } catch (err) {}
      return;
    }
    return send(res, 500, { ok: false, error: '알림 요청을 처리하지 못했습니다: ' + (e && e.message ? e.message : 'unknown') });
  }
}
