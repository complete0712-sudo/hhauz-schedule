// 오하우 현장공정표 — Web Push(VAPID) 구독 저장소 · 발송 (v36)
//
//  · VAPID 키: 환경변수(VAPID_PUBLIC_KEY·VAPID_PRIVATE_KEY)가 있으면 그것을 쓰고,
//    없으면 Redis(hhauz:vapid:keys)에 저장된 키를 쓰고, 그것도 없을 때만 한 번 만들어 저장한다.
//    → Vercel 환경변수를 손으로 넣지 않아도 실서비스에서 바로 푸시가 동작한다.
//  · 구독: Redis(hhauz:push:subs)에 JSON 배열 하나로 둔다. endpoint 기준 upsert.
//  · 발송: web-push 로 보내고, 404/410(만료·해지) 구독은 그 자리에서 목록에서 지운다.
//  · 발송 실패는 절대 저장 흐름을 깨지 않는다 — notifySite 는 예외를 밖으로 던지지 않는다.
//
// 실제 푸시 payload 모양: { title, body, url, tag }  (public/sw.js 의 push 리스너가 읽는다)

import { randomUUID } from 'node:crypto';
import { BRAND } from './brand.js';
import { readKey, writeKey } from './store.js';
import { setVapidDetails, sendNotification, generateVAPIDKeys } from 'web-push';

export const VAPID_KEY_KEY = 'hhauz:vapid:keys';
export const SUBS_KEY = 'hhauz:push:subs';
export const VAPID_SUBJECT = 'mailto:admin@hhauz.kr';

const ROLES = ['admin', 'client', 'partner'];
const MAX_SUBS = 500;
const MAX_SEND = 120;
const SEND_CHUNK = 6;
const SEND_TIMEOUT_MS = 4000;

let vapidCache = null;

function cleanText(value, max) {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

function isEmpty(v) { return !v || typeof v !== 'string' || !v.trim(); }

/*
 * VAPID 키를 돌려준다. { publicKey, privateKey, source: 'env' | 'redis' | 'generated' }
 * Redis 가 잠시 안 되더라도 푸시 자체가 멈추지 않도록, 생성한 키는 메모리에도 들고 있는다.
 */
export async function getVapidKeys() {
  const envPub = cleanText(process.env.VAPID_PUBLIC_KEY, 400);
  const envPriv = cleanText(process.env.VAPID_PRIVATE_KEY, 400);
  if (!isEmpty(envPub) && !isEmpty(envPriv)) return { publicKey: envPub, privateKey: envPriv, source: 'env' };

  if (vapidCache && vapidCache.publicKey && vapidCache.privateKey) {
    return { publicKey: vapidCache.publicKey, privateKey: vapidCache.privateKey, source: vapidCache.source };
  }

  let stored = null;
  try {
    const raw = await readKey(VAPID_KEY_KEY);
    if (raw) stored = JSON.parse(raw);
  } catch (e) { stored = null; }
  if (stored && !isEmpty(stored.publicKey) && !isEmpty(stored.privateKey)) {
    vapidCache = { publicKey: stored.publicKey, privateKey: stored.privateKey, source: 'redis' };
    return { publicKey: vapidCache.publicKey, privateKey: vapidCache.privateKey, source: 'redis' };
  }

  /* 처음 한 번만 생성 — 두 인스턴스가 동시에 만들어도 저장된 값을 다시 읽어 하나로 맞춘다. */
  const made = generateVAPIDKeys();
  const record = JSON.stringify({ publicKey: made.publicKey, privateKey: made.privateKey, createdAt: new Date().toISOString() });
  let use = made;
  try {
    await writeKey(VAPID_KEY_KEY, record);
    const back = await readKey(VAPID_KEY_KEY);
    if (back) {
      const parsed = JSON.parse(back);
      if (parsed && !isEmpty(parsed.publicKey) && !isEmpty(parsed.privateKey)) use = parsed;
    }
  } catch (e) { /* Redis 장애 — 이 인스턴스 메모리 키로 계속 보낸다 */ }
  vapidCache = { publicKey: use.publicKey, privateKey: use.privateKey, source: 'generated' };
  return { publicKey: vapidCache.publicKey, privateKey: vapidCache.privateKey, source: 'generated' };
}

/* ---------------- 구독 저장소 ---------------- */

/* 브라우저가 준 PushSubscription.toJSON() 을 저장 가능한 최소 모양으로 다듬는다. */
export function cleanSubscription(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const endpoint = typeof raw.endpoint === 'string' ? raw.endpoint.trim() : '';
  if (!/^https:\/\/[^\s]{8,900}$/i.test(endpoint)) return null;
  const keys = (raw.keys && typeof raw.keys === 'object') ? raw.keys : {};
  const p256dh = typeof keys.p256dh === 'string' ? keys.p256dh.trim() : '';
  const auth = typeof keys.auth === 'string' ? keys.auth.trim() : '';
  if (!p256dh || !auth || p256dh.length > 200 || auth.length > 120) return null;
  const out = { endpoint, keys: { p256dh, auth } };
  if (typeof raw.expirationTime === 'number' && Number.isFinite(raw.expirationTime)) out.expirationTime = raw.expirationTime;
  return out;
}

function cleanEntry(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const sub = cleanSubscription(raw.subscription || { endpoint: raw.endpoint, keys: raw.keys });
  if (!sub) return null;
  const role = ROLES.indexOf(raw.role) >= 0 ? raw.role : '';
  if (!role) return null;
  const siteId = role === 'admin' ? null : cleanText(raw.siteId, 60) || null;
  if (role !== 'admin' && !siteId) return null;
  return {
    id: cleanText(raw.id, 40) || randomUUID(),
    role,
    siteId,
    subscription: sub,
    userAgent: cleanText(raw.userAgent, 200),
    createdAt: cleanText(raw.createdAt, 40) || new Date().toISOString(),
    updatedAt: cleanText(raw.updatedAt, 40) || new Date().toISOString()
  };
}

export async function readSubscriptions() {
  let raw = null;
  try { raw = await readKey(SUBS_KEY); } catch (e) { return []; }
  if (!raw) return [];
  let parsed = null;
  try { parsed = JSON.parse(raw); } catch (e) { return []; }
  const list = Array.isArray(parsed) ? parsed : [];
  const out = [];
  for (const item of list) {
    const entry = cleanEntry(item);
    if (entry) out.push(entry);
    if (out.length >= MAX_SUBS) break;
  }
  return out;
}

async function writeSubscriptions(list) {
  const arr = (Array.isArray(list) ? list : []).slice(-MAX_SUBS);
  await writeKey(SUBS_KEY, JSON.stringify(arr));
  return arr;
}

/*
 * endpoint 기준 upsert — 같은 폰에서 다시 켜면 새 줄을 만들지 않고 갱신한다.
 * Redis 읽기/쓰기가 겹쳐도 목록이 사라지지 않게, 쓴 뒤 다시 읽어 확인하고 한 번 더 시도한다.
 */
export async function upsertSubscription(input) {
  const now = new Date().toISOString();
  const sub = cleanSubscription(input && input.subscription);
  if (!sub) throw new Error('구독 정보가 올바르지 않습니다.');
  const role = ROLES.indexOf(input.role) >= 0 ? input.role : '';
  if (!role) throw new Error('구독 권한이 올바르지 않습니다.');
  const siteId = role === 'admin' ? null : cleanText(input.siteId, 60) || null;
  if (role !== 'admin' && !siteId) throw new Error('구독할 현장을 찾지 못했습니다.');

  for (let attempt = 0; attempt < 3; attempt++) {
    const list = await readSubscriptions();
    const idx = list.findIndex((x) => x.subscription.endpoint === sub.endpoint);
    let entry;
    if (idx >= 0) {
      entry = Object.assign({}, list[idx], {
        role, siteId, subscription: sub,
        userAgent: cleanText(input.userAgent, 200) || list[idx].userAgent,
        updatedAt: now
      });
      list[idx] = entry;
    } else {
      entry = {
        id: randomUUID(), role, siteId, subscription: sub,
        userAgent: cleanText(input.userAgent, 200),
        createdAt: now, updatedAt: now
      };
      list.push(entry);
    }
    await writeSubscriptions(list);
    const back = await readSubscriptions();
    const got = back.find((x) => x.subscription.endpoint === sub.endpoint);
    if (got && got.updatedAt === now && got.role === role && got.siteId === siteId) {
      return { entry: got, created: idx < 0, total: back.length };
    }
  }
  throw new Error('구독을 저장하지 못했습니다. 잠시 뒤 다시 시도해 주세요.');
}

export async function removeSubscription(endpoint) {
  const target = cleanText(endpoint, 900);
  if (!target) return { removed: false, total: (await readSubscriptions()).length };
  for (let attempt = 0; attempt < 3; attempt++) {
    const list = await readSubscriptions();
    const next = list.filter((x) => x.subscription.endpoint !== target);
    if (next.length === list.length) return { removed: false, total: list.length };
    await writeSubscriptions(next);
    const back = await readSubscriptions();
    if (!back.some((x) => x.subscription.endpoint === target)) {
      return { removed: true, total: back.length };
    }
  }
  throw new Error('구독을 해지하지 못했습니다. 잠시 뒤 다시 시도해 주세요.');
}

async function removeEndpoints(endpoints) {
  if (!endpoints.length) return 0;
  const list = await readSubscriptions();
  const gone = new Set(endpoints);
  const next = list.filter((x) => !gone.has(x.subscription.endpoint));
  const removed = list.length - next.length;
  if (removed) await writeSubscriptions(next);
  return removed;
}

/* ---------------- 발송 ---------------- */

function urlForRole(role, site) {
  if (role === 'admin') return '/admin';
  if (!site) return '/';
  if (role === 'partner') {
    return site.partnerKey
      ? '/partner?site=' + encodeURIComponent(site.id) + '&k=' + encodeURIComponent(site.partnerKey)
      : '/partner';
  }
  return site.clientKey ? '/?c=' + encodeURIComponent(site.clientKey) : '/';
}

/*
 * 구독 목록에 payload 를 보낸다.
 *   buildPayload(entry) → { title, body, url, tag }   (역할마다 여는 주소가 달라서 항목별로 만든다)
 * 돌려주는 값: { sent, failed, removed, total }
 * 404·410 은 '이미 없는 구독'이므로 목록에서 지운다.
 */
export async function sendToSubscriptions(entries, buildPayload) {
  const list = (Array.isArray(entries) ? entries : []).slice(0, MAX_SEND);
  const result = { sent: 0, failed: 0, removed: 0, total: list.length };
  if (!list.length) return result;

  const keys = await getVapidKeys();
  try {
    setVapidDetails(VAPID_SUBJECT, keys.publicKey, keys.privateKey);
  } catch (e) {
    result.failed = list.length;
    return result;
  }

  const gone = [];
  for (let i = 0; i < list.length; i += SEND_CHUNK) {
    const part = list.slice(i, i + SEND_CHUNK);
    const settled = await Promise.allSettled(part.map(async (entry) => {
      const payload = buildPayload(entry) || {};
      const body = JSON.stringify({
        title: String(payload.title || BRAND.app).slice(0, 120),
        body: String(payload.body || '').slice(0, 300),
        url: String(payload.url || '/'),
        tag: String(payload.tag || 'hhauz').slice(0, 64)
      });
      await sendNotification(entry.subscription, body, {
        TTL: 600,
        urgency: 'normal',
        timeout: SEND_TIMEOUT_MS
      });
    }));
    for (let j = 0; j < settled.length; j++) {
      const r = settled[j];
      if (r.status === 'fulfilled') { result.sent++; continue; }
      const code = Number(r.reason && (r.reason.statusCode || r.reason.status));
      if (code === 404 || code === 410) gone.push(part[j].subscription.endpoint);
      else result.failed++;
    }
  }

  if (gone.length) {
    try { result.removed = await removeEndpoints(gone); } catch (e) { result.removed = 0; }
  }
  return result;
}

/*
 * 현장 하나에 일어난 일을 정해진 역할에게 알린다.
 *   notifySite({ site, roles: ['admin'], title, body, tag })
 * 실패해도 예외를 던지지 않는다(저장 응답이 푸시 때문에 500 이 되지 않게).
 */
export async function notifySite(opts) {
  const empty = { sent: 0, failed: 0, removed: 0, total: 0 };
  try {
    const o = opts || {};
    const site = o.site || null;
    const roles = (Array.isArray(o.roles) ? o.roles : []).filter((r) => ROLES.indexOf(r) >= 0);
    if (!roles.length) return empty;
    const siteId = site && site.id ? String(site.id) : '';
    if (roles.some((r) => r !== 'admin') && !siteId) return empty;

    const subs = await readSubscriptions();
    const targets = subs.filter((s) => roles.indexOf(s.role) >= 0
      && (s.role === 'admin' || s.siteId === siteId));
    if (!targets.length) return empty;

    const title = String(o.title || '').slice(0, 120);
    const body = String(o.body || '').slice(0, 300);
    const tag = String(o.tag || ('site-' + siteId)).slice(0, 64);
    return await sendToSubscriptions(targets, (entry) => ({
      title, body, tag, url: urlForRole(entry.role, site)
    }));
  } catch (e) {
    return { sent: 0, failed: 0, removed: 0, total: 0 };
  }
}

/* 관리자 화면의 `테스트 알림` — 지금 관리자로 구독한 기기들에만 보낸다. */
export async function sendAdminTest() {
  const subs = await readSubscriptions();
  const targets = subs.filter((s) => s.role === 'admin');
  const res = await sendToSubscriptions(targets, () => ({
    title: BRAND.admin + ' 테스트 알림',
    body: '푸시 알림이 정상 연결되었습니다!',
    url: '/admin',
    tag: 'hhauz-test'
  }));
  return res;
}

/* 구독 해지 요청 권한 확인용 — endpoint 가 그 역할·현장의 것인지. */
export async function findSubscriptionByEndpoint(endpoint) {
  const target = cleanText(endpoint, 900);
  if (!target) return null;
  const list = await readSubscriptions();
  return list.find((x) => x.subscription.endpoint === target) || null;
}
