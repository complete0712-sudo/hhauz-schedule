// 오하우 현장공정표 — 인증(v37)
//
// v36 까지 토큰 서명키는 `EDIT_PIN` 에서 그대로 파생됐다(`'hhauz-schedule|' + PIN + '|' + EDIT_SECRET`).
// PIN 이 4자리뿐이라, 저장소(공개 GitHub)만 볼 수 있으면 10,000가지 PIN 으로 서명을 직접 만들어
// 관리자 토큰을 위조할 수 있었다.
//
// v37 부터는 PIN 과 무관한 **무작위 서명키**로 서명한다.
//   ① `process.env.EDIT_SECRET` 이 있으면 그것을 쓴다(대표님이 직접 넣은 경우).
//   ② 없으면 Redis `hhauz:edit:secret` 에 있는 값을 쓴다.
//   ③ 그것도 없을 때만 32바이트 난수를 만들어 SET NX 로 **한 번만** 저장하고, 그 값을 쓴다.
//      (동시에 여러 인스턴스가 처음 열려도 저장소에 먼저 들어간 하나가 이긴다)
// 이렇게 하면 환경변수를 손으로 넣지 않아도 PIN 만으로는 토큰을 만들 수 없다.
//
// 토큰
//   관리자  `v2.<epoch>.<exp>.<sig>`  · 만료 14일 · epoch 가 바뀌면 즉시 무효
//   현장열람 `s1.<siteId>.<exp>.<sig>` · 만료 90일 · epoch 와 무관(고객 링크는 그대로 유효)
//
// 전체 기기 로그아웃: Redis `hhauz:auth:token_epoch` 를 1 올리면 이전 epoch 로 발급한
// 관리자 토큰이 모두 무효가 된다. epoch 는 인스턴스마다 15초 캐시로 읽어 Redis GET 을 아낀다.

import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import {
  readKey, writeKey, writeKeyIfAbsent,
  incrCounter, getCounter, resetCounter, ttlSeconds, storageReady } from './store.js';

export const SECRET_KEY = 'hhauz:edit:secret';
export const EPOCH_KEY = 'hhauz:auth:token_epoch';

/* 관리자 토큰 14일 · 현장 열람 토큰 90일 */
export const ADMIN_TTL_MS = 1000 * 60 * 60 * 24 * 14;
export const SITE_TTL_MS = 1000 * 60 * 60 * 24 * 90;

/* 로그인 실패 잠금 — 5회 틀리면 5분 */
export const LOGIN_MAX = 5;
export const LOGIN_WINDOW_S = 300;

/*
 * v39.88 — 전체(모든 IP 합산) 잠금.
 * IP당 잠금만 있으면 IP를 바꿔 가며 4자리(10,000가지)를 금방 다 시도할 수 있다.
 *   ① 15분 안에 전체 20회 틀리면 15분 동안 모든 로그인 잠금
 *   ② 24시간 안에 전체 100회 틀리면 24시간 잠금(남은 TTL 만큼)
 * 공격자가 일부러 틀려 대표님 로그인을 막을 수는 있지만, 이미 로그인된 기기의 토큰(14일)은 그대로라
 * 일하는 데는 지장이 없다. 뚫리는 것보다 잠깐 막히는 쪽이 낫다.
 */
export const GLOBAL_SHORT_MAX = 20;
export const GLOBAL_SHORT_S = 900;
export const GLOBAL_DAY_MAX = 100;
export const GLOBAL_DAY_S = 86400;
const GLOBAL_SHORT_KEY = 'hhauz:auth:fail:global:15m';
const GLOBAL_DAY_KEY = 'hhauz:auth:fail:global:24h';

/* PIN 이 6자리 미만이면 약한 비밀번호로 본다(관리자 화면 안내용). */
export const PIN_MIN = 4;
export const PIN_MAX = 12;
export const PIN_STRONG = 6;

let secret = '';
let secretPending = null;
let epoch = 0;
let epochAt = 0;
/* v41.8 — 토큰 세대를 한 번이라도 제대로 읽었는가. 못 읽은 채(새 서버 + 저장소 장애)로는
   '전체 기기 로그아웃'으로 무효가 된 옛 토큰을 세대 0 으로 착각해 받아 줄 수 있어, 그때는 토큰을 받지 않는다. */
let epochKnown = false;
const EPOCH_CACHE_MS = 15 * 1000;

export function pinConfig() {
  const raw = typeof process.env.EDIT_PIN === 'string' ? process.env.EDIT_PIN.trim() : '';
  return { value: raw, isDefault: false, configured: !!raw, weak: !!raw && raw.length < PIN_STRONG };
}

export function authReady() {
  return !!secret && epochKnown;
}

function b64url(buf) {
  return Buffer.from(buf).toString('base64')
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function safeEqual(a, b) {
  const ba = Buffer.from(String(a), 'utf8');
  const bb = Buffer.from(String(b), 'utf8');
  if (ba.length !== bb.length) {
    timingSafeEqual(ba, ba);
    return false;
  }
  return timingSafeEqual(ba, bb);
}

/* 서명키를 한 번만 정한다(환경변수 → Redis → 새로 생성). 실패해도 예외를 던지지 않는다. */
async function ensureSecret() {
  if (secret) return secret;
  if (secretPending) return secretPending;
  secretPending = (async () => {
    const fromEnv = typeof process.env.EDIT_SECRET === 'string' ? process.env.EDIT_SECRET.trim() : '';
    if (fromEnv) { secret = fromEnv; return secret; }
    /* v41.8 — 저장소 장애 때 임의 서명키를 만들어 쓰지 않는다.
       예전에는 읽기가 실패하면 이 서버만의 새 키를 만들어 계속 썼다 → 모든 기기 토큰이 이 서버에서
       '위조'로 보여 정상 사용자가 로그아웃되고, 이 서버가 낸 토큰은 다른 서버에서 안 맞았다(복구 뒤에도 계속).
       이제는 키가 '없다'고 확인됐을 때만 새로 만들고, 읽지 못했으면 이번 요청은 키 없이(로그인 거절) 넘기고
       다음 요청에서 다시 읽는다. */
    let stored = null;
    let readFailed = false;
    try { stored = await readKey(SECRET_KEY); } catch (e) { stored = null; readFailed = true; }
    if (!stored && !readFailed) {
      const gen = randomBytes(32).toString('hex');
      let wrote = false;
      let writeFailed = false;
      try { wrote = await writeKeyIfAbsent(SECRET_KEY, gen); } catch (e) { wrote = false; writeFailed = true; }
      if (wrote) stored = gen;
      else {
        /* 다른 인스턴스가 먼저 만들었거나 NX 를 못 쓰는 저장소 — 다시 읽어 본다. */
        try { stored = await readKey(SECRET_KEY); } catch (e) { stored = null; readFailed = true; }
        if (!stored && !readFailed && !writeFailed) stored = gen;
      }
    }
    if (!stored) return '';
    secret = String(stored);
    return secret;
  })();
  try {
    return await secretPending;
  } finally {
    secretPending = null;
  }
}

async function refreshEpoch(force) {
  const now = Date.now();
  if (!force && epochAt && now - epochAt < EPOCH_CACHE_MS) return epoch;
  /* 저장소를 아예 쓰지 않는 환경(로컬·단위 테스트) — 세대를 올릴 곳이 없으니 0 이 곧 정답이다. */
  if (!storageReady()) { epoch = 0; epochKnown = true; epochAt = now; return epoch; }
  try {
    const raw = await readKey(EPOCH_KEY);
    const n = Number(raw);
    epoch = Number.isFinite(n) && n > 0 ? n : 0;
    epochKnown = true;
    epochAt = now;
  } catch (e) {
    /* 저장소 장애 — 한 번이라도 읽었으면 그 값을 그대로 쓰고(15초 뒤 다시 시도), 못 읽었으면 다음 요청에서 다시 읽는다. */
    if (epochKnown) epochAt = now;
  }
  return epoch;
}

/*
 * 요청 하나가 시작될 때 부른다 — 서명키(첫 1회)와 토큰 세대를 준비한다.
 * 저장소가 잠깐 안 되더라도 예외를 던지지 않는다(로그인은 authReady() 로 따로 막는다).
 */
export async function prepareAuth() {
  try { await ensureSecret(); } catch (e) {}
  await refreshEpoch();
}

export function currentEpoch() { return epoch; }

function sign(kind, payload) {
  return b64url(createHmac('sha256', secret).update(kind + '|' + payload).digest());
}

/* ---------- 관리자 토큰 ---------- */

export function issueAdminToken() {
  if (!secret || !epochKnown) return '';
  const exp = Date.now() + ADMIN_TTL_MS;
  const payload = 'v2.' + epoch + '.' + exp;
  return payload + '.' + sign('admin', payload);
}

export function verifyAdminToken(token) {
  if (!secret || !epochKnown) return false;
  if (typeof token !== 'string' || token.length < 12 || token.length > 240) return false;
  const parts = token.split('.');
  if (parts.length !== 4 || parts[0] !== 'v2') return false;
  if (!/^\d{1,10}$/.test(parts[1]) || !/^\d{10,16}$/.test(parts[2])) return false;
  /* 전체 기기 로그아웃 — 세대가 다르면 서명이 맞아도 무효 */
  if (Number(parts[1]) !== epoch) return false;
  const payload = parts[0] + '.' + parts[1] + '.' + parts[2];
  if (!safeEqual(sign('admin', payload), parts[3])) return false;
  const exp = Number(parts[2]);
  if (!Number.isFinite(exp) || exp <= Date.now()) return false;
  /* 발급 후 14일을 넘게 남은 만료 시각은 위조로 본다. */
  return exp <= Date.now() + ADMIN_TTL_MS + 5 * 60 * 1000;
}

/* 모든 기기 로그아웃 — 세대를 1 올린다. 새 토큰을 함께 돌려줄 수 있게 새 세대를 반환. */
export async function rotateTokenEpoch() {
  let next = 1;
  try {
    const raw = await readKey(EPOCH_KEY);
    const cur = Number(raw);
    next = (Number.isFinite(cur) && cur > 0 ? cur : 0) + 1;
    await writeKey(EPOCH_KEY, String(next));
  } catch (e) {
    /* 저장소에 못 쓰면 이 기기만 로그아웃되는 셈이라 의미가 없다 — 그대로 올려 알린다. */
    throw e;
  }
  epoch = next;
  epochKnown = true;
  epochAt = Date.now();
  return next;
}

/* ---------- 현장 열람(동·호수 확인) 토큰 ---------- */

export function issueSiteToken(siteId) {
  if (!secret) return '';
  const payload = 's1.' + siteId + '.' + (Date.now() + SITE_TTL_MS);
  return payload + '.' + sign('site', payload);
}

export function verifySiteToken(token, siteId) {
  if (!secret) return false;
  if (typeof token !== 'string' || token.length < 10 || token.length > 240) return false;
  const parts = token.split('.');
  if (parts.length !== 4 || parts[0] !== 's1' || parts[1] !== siteId) return false;
  const payload = parts[0] + '.' + parts[1] + '.' + parts[2];
  if (!safeEqual(sign('site', payload), parts[3])) return false;
  const exp = Number(parts[2]);
  return Number.isFinite(exp) && exp > Date.now();
}

/* ---------- 로그인 실패 잠금 ---------- */

const memFails = new Map();
/* 저장소 장애 때를 위한 인스턴스 메모리 전체 카운터 */
const memGlobal = { short: { count: 0, resetAt: 0 }, day: { count: 0, resetAt: 0 } };

function memGlobalRow(which) {
  const row = memGlobal[which];
  if (row.resetAt < Date.now()) { row.count = 0; row.resetAt = 0; }
  return row;
}

/* 전체 잠금 상태 — { blocked, retryAfter(초) } */
async function globalLock() {
  let shortN = 0, dayN = 0;
  try { shortN = await getCounter(GLOBAL_SHORT_KEY); } catch (e) { shortN = 0; }
  try { dayN = await getCounter(GLOBAL_DAY_KEY); } catch (e) { dayN = 0; }
  shortN = Math.max(shortN, memGlobalRow('short').count);
  dayN = Math.max(dayN, memGlobalRow('day').count);
  if (dayN >= GLOBAL_DAY_MAX) {
    let ttl = -1;
    try { ttl = await ttlSeconds(GLOBAL_DAY_KEY); } catch (e) { ttl = -1; }
    const mem = memGlobalRow('day');
    const memLeft = mem.resetAt ? Math.ceil((mem.resetAt - Date.now()) / 1000) : 0;
    return { blocked: true, retryAfter: ttl > 0 ? ttl : (memLeft || GLOBAL_DAY_S) };
  }
  if (shortN >= GLOBAL_SHORT_MAX) {
    let ttl = -1;
    try { ttl = await ttlSeconds(GLOBAL_SHORT_KEY); } catch (e) { ttl = -1; }
    const mem = memGlobalRow('short');
    const memLeft = mem.resetAt ? Math.ceil((mem.resetAt - Date.now()) / 1000) : 0;
    return { blocked: true, retryAfter: ttl > 0 ? ttl : (memLeft || GLOBAL_SHORT_S) };
  }
  return { blocked: false, retryAfter: 0 };
}

async function noteGlobalFailure() {
  const now = Date.now();
  for (const [which, win] of [['short', GLOBAL_SHORT_S], ['day', GLOBAL_DAY_S]]) {
    const row = memGlobalRow(which);
    if (!row.resetAt) row.resetAt = now + win * 1000;
    row.count += 1;
  }
  try { await incrCounter(GLOBAL_SHORT_KEY, GLOBAL_SHORT_S); } catch (e) {}
  try { await incrCounter(GLOBAL_DAY_KEY, GLOBAL_DAY_S); } catch (e) {}
}

function failKey(ip) {
  /* IP 를 그대로 키에 넣지 않는다(주소가 Redis 키에 남지 않게 해시). */
  return 'hhauz:auth:fail:' + createHmac('sha256', 'hhauz-fail').update(String(ip || 'unknown')).digest('hex').slice(0, 32);
}

function memRow(ip) {
  const row = memFails.get(ip);
  if (!row) return null;
  if (row.resetAt < Date.now()) { memFails.delete(ip); return null; }
  return row;
}

/* { blocked, retryAfter(초), remaining(남은 시도), scope('ip'|'global') } */
export async function loginLock(ip) {
  const g = await globalLock();
  if (g.blocked) return { blocked: true, retryAfter: g.retryAfter, remaining: 0, scope: 'global' };
  let count = 0;
  let ttl = -1;
  try {
    count = await getCounter(failKey(ip));
    if (count >= LOGIN_MAX) ttl = await ttlSeconds(failKey(ip));
  } catch (e) { count = 0; }
  const row = memRow(ip);
  const memCount = row ? row.count : 0;
  const memLeft = row ? Math.max(1, Math.ceil((row.resetAt - Date.now()) / 1000)) : 0;
  if (count >= LOGIN_MAX || memCount >= LOGIN_MAX) {
    const left = ttl > 0 ? ttl : (memLeft || LOGIN_WINDOW_S);
    return { blocked: true, retryAfter: left, remaining: 0, scope: 'ip' };
  }
  const used = Math.max(count, memCount);
  return { blocked: false, retryAfter: 0, remaining: Math.max(1, LOGIN_MAX - used), scope: '' };
}

export async function noteLoginFailure(ip) {
  const now = Date.now();
  const row = memRow(ip);
  if (!row) memFails.set(ip, { count: 1, resetAt: now + LOGIN_WINDOW_S * 1000 });
  else row.count += 1;
  await noteGlobalFailure();
  let count = 0;
  try { count = await incrCounter(failKey(ip), LOGIN_WINDOW_S); } catch (e) { count = 0; }
  return Math.max(count, (memRow(ip) || {}).count || 0);
}

/* 성공하면 그 IP 카운터만 지운다. 전체 카운터는 지우지 않는다(공격자가 맞는 PIN 을 모르므로
   전체 카운터를 리셋할 수 있는 건 대표님뿐이지만, 리셋 경로 자체를 만들지 않는 게 단순하다). */
export async function clearLoginFailures(ip) {
  memFails.delete(ip);
  try { await resetCounter(failKey(ip)); } catch (e) {}
}

/* 테스트용 — 인스턴스 메모리 카운터 초기화 */
export function _resetMemoryCounters() {
  memFails.clear();
  memGlobal.short = { count: 0, resetAt: 0 };
  memGlobal.day = { count: 0, resetAt: 0 };
}
