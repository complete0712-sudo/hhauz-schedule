// 오하우 현장공정표 — '자주 쓰는 담당' 프리셋 숨김 API (v37.5)
//
// GET  /api/worker-presets            : 숨긴 담당 키 목록 (관리자 토큰)
// POST /api/worker-presets {action:'hide',   key} : 프리셋 하나 숨기기
// POST /api/worker-presets {action:'unhide', key} : 숨김 되돌리기
// POST /api/worker-presets {action:'clear'}       : 숨긴 것 모두 되돌리기
//
// '자주 쓰는 담당'은 모든 현장의 공정에 입력된 담당 이름·연락처에서 자동으로 모은다(학습형).
// 그래서 프리셋 자체는 지울 수 없고, "이 이름은 목록에서 빼 달라"는 목록만 따로 저장한다.
// 저장 위치는 장부(state)가 아니라 작은 Redis 키 `hhauz:workers:hidden` — 현장·정산 데이터는 건드리지 않는다.
// 고객·시공자에게는 이 목록도, 이 API 도 열리지 않는다(401).

import { prepareAuth, verifyAdminToken } from '../lib/auth.js';
import { readKey, writeKey, deleteKey, incrCounter } from '../lib/store.js';

const KEY = 'hhauz:workers:hidden';
const VENDOR_KEY = 'hhauz:workers:vendors';
const MAX_HIDDEN = 300;
const MAX_VENDORS = 60;
const MAX_KEY_LEN = 120;
const MAX_NAME_LEN = 60;
const RATE_MAX = 120;
const RATE_WINDOW_S = 600;

function send(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
  res.end(JSON.stringify(body));
}

function bearer(req) {
  const h = (req && req.headers) || {};
  const v = h['authorization'] || '';
  return (typeof v === 'string' && v.slice(0, 7).toLowerCase() === 'bearer ') ? v.slice(7).trim() : '';
}

async function readJson(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') return JSON.parse(req.body || '{}');
  const chunks = [];
  let total = 0;
  for await (const ch of req) {
    total += ch.length;
    if (total > 64 * 1024) throw new Error('BODY_TOO_LARGE');
    chunks.push(ch);
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  return raw ? JSON.parse(raw) : {};
}

function cleanKey(v) {
  const s = String(v == null ? '' : v).replace(/\s+/g, ' ').trim().toLowerCase();
  if (!s || s.length > MAX_KEY_LEN) return '';
  return s;
}

/* 업체명은 보이는 그대로(대소문자·한글) 보관하고, 비교는 소문자 키로 한다. */
function cleanName(v) {
  return String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, MAX_NAME_LEN);
}

async function readHidden() {
  try {
    const raw = await readKey(KEY);
    if (!raw) return [];
    if (raw.trim().charAt(0) === '[') {
      const list = JSON.parse(raw);
      if (Array.isArray(list)) return list.map(cleanKey).filter(Boolean).slice(0, MAX_HIDDEN);
    }
  } catch (e) {}
  return [];
}

/* '자주 쓰는 업체' — [{"name":"○○목공","at":"ISO"}] (최신 순). */
async function readVendors() {
  try {
    const raw = await readKey(VENDOR_KEY);
    if (!raw) return [];
    const list = JSON.parse(raw);
    if (!Array.isArray(list)) return [];
    const out = [];
    const seen = new Set();
    for (const it of list) {
      const name = cleanName(it && typeof it === 'object' ? it.name : it);
      const key = cleanKey(name);
      if (!name || !key || seen.has(key)) continue;
      seen.add(key);
      out.push({ name, at: (it && it.at) || '', key });
      if (out.length >= MAX_VENDORS) break;
    }
    return out;
  } catch (e) {}
  return [];
}

async function writeVendors(list) {
  const out = [];
  const seen = new Set();
  for (const raw of Array.isArray(list) ? list : []) {
    const name = cleanName(raw && typeof raw === 'object' ? raw.name : raw);
    const key = cleanKey(name);
    if (!name || !key || seen.has(key)) continue;
    seen.add(key);
    out.push({ name, at: (raw && raw.at) || new Date().toISOString() });
    if (out.length >= MAX_VENDORS) break;
  }
  if (out.length) await writeKey(VENDOR_KEY, JSON.stringify(out));
  else await deleteKey(VENDOR_KEY);
  return out.map((v) => ({ name: v.name, at: v.at, key: cleanKey(v.name) }));
}

async function writeHidden(list) {
  const clean = [];
  const seen = new Set();
  for (const raw of Array.isArray(list) ? list : []) {
    const k = cleanKey(raw);
    if (!k || seen.has(k)) continue;
    seen.add(k);
    clean.push(k);
    if (clean.length >= MAX_HIDDEN) break;
  }
  if (clean.length) await writeKey(KEY, JSON.stringify(clean));
  else await deleteKey(KEY);
  return clean;
}

export default async function handler(req, res) {
  try {
    await prepareAuth();
    const token = bearer(req);
    if (!token || !verifyAdminToken(token)) {
      return send(res, 401, { ok: false, error: '관리자만 담당 프리셋을 바꿀 수 있어요. 다시 로그인해 주세요.' });
    }

    if (req.method === 'GET') {
      return send(res, 200, { ok: true, hidden: await readHidden(), vendors: await readVendors() });
    }
    if (req.method !== 'POST') return send(res, 405, { ok: false, error: '지원하지 않는 요청입니다.' });

    /* 같은 일을 반복해서 누르는 것은 막지 않되, 폭주는 막는다(관리자 토큰이 있어도). */
    try {
      const n = await incrCounter('hhauz:rl:worker-presets', RATE_WINDOW_S);
      if (n > RATE_MAX) return send(res, 429, { ok: false, error: '잠시 후 다시 시도해 주세요.' });
    } catch (e) {}

    let body = {};
    try { body = await readJson(req); } catch (e) {
      return send(res, 400, { ok: false, error: '요청을 읽지 못했어요.' });
    }
    const action = String(body.action || '');

    if (action === 'hide') {
      const key = cleanKey(body.key);
      if (!key) return send(res, 400, { ok: false, error: '지울 담당을 찾지 못했어요.' });
      const list = await readHidden();
      if (list.indexOf(key) < 0) list.push(key);
      const hidden = await writeHidden(list);
      return send(res, 200, { ok: true, hidden, key });
    }

    if (action === 'unhide') {
      const key = cleanKey(body.key);
      const hidden = await writeHidden((await readHidden()).filter((k) => k !== key));
      return send(res, 200, { ok: true, hidden, key, vendors: await readVendors() });
    }

    if (action === 'clear') {
      const hidden = await writeHidden([]);
      return send(res, 200, { ok: true, hidden, vendors: await readVendors() });
    }

    /* 업체명을 저장하면 '자주 쓰는 업체' 목록에 맨 앞으로 쌓는다(중복 제외). */
    if (action === 'remember') {
      const name = cleanName(body.name);
      if (!name) return send(res, 400, { ok: false, error: '업체명이 비어 있어요.' });
      const key = cleanKey(name);
      const vendors = (await readVendors()).filter((v) => v.key !== key);
      vendors.unshift({ name, at: new Date().toISOString(), key });
      const saved = await writeVendors(vendors);
      /* 다시 입력한 업체는 숨김도 풀어 준다. */
      const hidden = (await readHidden()).filter((k) => k !== key);
      await writeHidden(hidden);
      return send(res, 200, { ok: true, vendors: saved, hidden, key });
    }

    /* '자주 쓰는 업체'에서 빼기 — 목록에서 지우고 숨김에도 남긴다(학습 목록에서도 빠지게). */
    if (action === 'forget') {
      const key = cleanKey(body.key) || cleanKey(cleanName(body.name));
      if (!key) return send(res, 400, { ok: false, error: '지울 업체를 찾지 못했어요.' });
      const vendors = (await readVendors()).filter((v) => v.key !== key);
      const saved = await writeVendors(vendors);
      const list = await readHidden();
      if (list.indexOf(key) < 0) list.push(key);
      const hidden = await writeHidden(list);
      return send(res, 200, { ok: true, vendors: saved, hidden, key });
    }

    return send(res, 400, { ok: false, error: '알 수 없는 요청이에요.' });
  } catch (e) {
    return send(res, 500, { ok: false, error: '담당 프리셋을 저장하지 못했어요: ' + String((e && e.message) || e).slice(0, 160) });
  }
}
