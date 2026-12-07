// 오하우 현장공정표 — 거래처 · 담당자 장부 API (v38.6)
//
// GET  /api/contacts                       : 저장한 거래처 목록 (관리자 토큰)
// POST /api/contacts {action:'save',   contact:{id?, company, name, role, trade, phone, memo, sites[]}}
//                                          : 추가(id 없음) · 수정(id 있음)
// POST /api/contacts {action:'delete', id}  : 삭제
//
// 저장 위치는 장부(state)가 아니라 작은 Redis 키 `hhauz:contacts` — 현장·공정·정산 데이터는
// 한 글자도 건드리지 않는다(hhauz:workers:* 와 같은 방식).
// 고객·시공자에게는 이 목록도, 이 API 도 열리지 않는다(401).

import { prepareAuth, verifyAdminToken } from '../lib/auth.js';
import { readKey, incrCounter, compareAndSetKey } from '../lib/store.js';

const KEY = 'hhauz:contacts';
const MAX_CONTACTS = 200;
const MAX_ID = 40;
const MAX_COMPANY = 40;
const MAX_NAME = 20;
const MAX_ROLE = 20;
const MAX_TRADE = 20;
const MAX_PHONE = 24;
const MAX_MEMO = 120;
const MAX_SITES = 40;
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

function cleanText(v, max) {
  return String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max);
}

function cleanSites(list) {
  const out = [];
  const seen = new Set();
  for (const raw of Array.isArray(list) ? list : []) {
    const v = cleanText(raw, MAX_ID);
    if (!v || seen.has(v)) continue;
    seen.add(v);
    out.push(v);
    if (out.length >= MAX_SITES) break;
  }
  return out;
}

function cleanBizCert(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const id = cleanText(raw.id, 80);
  if (!id) return null;
  return {
    id,
    name: cleanText(raw.name, 80) || '사업자등록증',
    type: cleanText(raw.type, 40) || 'image/jpeg',
    size: Math.max(0, Number(raw.size) || 0)
  };
}

/* 장부 한 건 — 비어 있는 항목은 지우고, 업체명·담당자·연락처가 모두 비면 버린다. */
function cleanContact(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const cert = cleanBizCert(raw.bizCert);
  const c = {
    id: cleanText(raw.id, MAX_ID),
    /* v39.81 — 분류는 시공협력 · 자재납품 · 기타. 즐겨찾기(fav)는 거래처 화면의 별표를 그대로 저장한다. */
    kind: raw.kind === 'material' ? 'material' : (raw.kind === 'etc' ? 'etc' : 'partner'),
    fav: raw.fav === true,
    company: cleanText(raw.company, MAX_COMPANY),
    name: cleanText(raw.name, MAX_NAME),
    role: cleanText(raw.role, MAX_ROLE),
    trade: cleanText(raw.trade, MAX_TRADE),
    phone: cleanText(raw.phone, MAX_PHONE),
    memo: cleanText(raw.memo, MAX_MEMO),
    bizCert: cert,
    sites: cleanSites(raw.sites),
    at: typeof raw.at === 'string' ? raw.at.slice(0, 40) : new Date().toISOString()
  };
  if (!c.company && !c.name && !c.phone) return null;
  return c;
}

/*
 * 저장 형식 — { v: 버전, at: 저장시각, list: [거래처…] }
 * 예전(배열만) 데이터도 그대로 읽는다(v=0).
 *
 * v39.88 — 예전에는 읽기→수정→쓰기(GET→SET)라, 두 기기가 다른 거래처를 동시에 고치면
 * 나중에 저장한 하나가 앞의 것을 통째로 덮어썼다. 지금은 버전·원문을 CAS 토큰으로 써서
 * "읽었을 때 그대로일 때만" 저장하고, 아니면 최신을 다시 읽어 내 변경만 옹기는 방식으로
 * 최대 4회 재시도한다(변경이 한 건(id) 단위라 다시 옹기는 안전하다).
 */
const CAS_TRIES = 4;

function parseContactsRaw(raw) {
  if (!raw) return { v: 0, list: [], raw: null };
  let parsed = null;
  try { parsed = JSON.parse(raw); } catch (e) { return { v: 0, list: [], raw }; }
  const arr = Array.isArray(parsed) ? parsed : (parsed && Array.isArray(parsed.list) ? parsed.list : []);
  const v = (!Array.isArray(parsed) && parsed && Number.isFinite(Number(parsed.v))) ? Number(parsed.v) : 0;
  return { v, list: arr, raw };
}

function cleanedList(list) {
  const out = [];
  const seen = new Set();
  for (const raw of Array.isArray(list) ? list : []) {
    const c = cleanContact(raw);
    if (!c || !c.id) continue;
    if (seen.has(c.id)) continue;
    seen.add(c.id);
    out.push(c);
    if (out.length >= MAX_CONTACTS) break;
  }
  return out;
}

async function readContactsRaw() {
  let raw = null;
  try { raw = await readKey(KEY); } catch (e) { raw = null; }
  const parsed = parseContactsRaw(raw);
  return { v: parsed.v, list: cleanedList(parsed.list), raw: parsed.raw };
}

async function readContacts() {
  return (await readContactsRaw()).list;
}

/*
 * 거래처 목록에 내 변경 하나를 옹기는 함수(mutate)를 받아, CAS 로 저장할 때까지
 * 최신 목록을 다시 읽어 재시도한다. 성공하면 { ok:true, contacts, v }.
 */
async function commitContacts(mutate) {
  let lastErr = null;
  for (let attempt = 0; attempt < CAS_TRIES; attempt++) {
    const cur = await readContactsRaw();
    const list = cleanedList(cur.list);
    mutate(list);
    const out = cleanedList(list);
    const next = JSON.stringify({ v: cur.v + 1, at: new Date().toISOString(), list: out });
    let saved = null;
    try {
      saved = await compareAndSetKey(KEY, cur.raw, next);
    } catch (e) {
      /* 저장소가 확정하지 못했다 — 동시 수정이었을 수도 있으니 다시 읽어 한 번 더. */
      lastErr = e;
    }
    if (saved && saved.ok) return { ok: true, contacts: out, v: cur.v + 1 };
    await new Promise((r) => setTimeout(r, 40 + attempt * 40));
  }
  const e = new Error('다른 기기에서 먼저 저장했어요. 잠시 뒤 다시 시도해 주세요.');
  e.code = 'CONTACT_CONFLICT';
  e.cause = lastErr;
  throw e;
}

function newId() {
  return 'ct_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

export default async function handler(req, res) {
  try {
    await prepareAuth();
    const token = bearer(req);
    if (!token || !verifyAdminToken(token)) {
      return send(res, 401, { ok: false, error: '관리자만 거래처 장부를 볼 수 있어요. 다시 로그인해 주세요.' });
    }

    if (req.method === 'GET') {
      return send(res, 200, { ok: true, contacts: await readContacts() });
    }
    if (req.method !== 'POST') return send(res, 405, { ok: false, error: '지원하지 않는 요청입니다.' });

    /* 같은 일을 반복해서 누르는 것은 막지 않되, 폭주는 막는다(관리자 토큰이 있어도). */
    try {
      const n = await incrCounter('hhauz:rl:contacts', RATE_WINDOW_S);
      if (n > RATE_MAX) return send(res, 429, { ok: false, error: '잠시 후 다시 시도해 주세요.' });
    } catch (e) {}

    let body = {};
    try { body = await readJson(req); } catch (e) {
      return send(res, 400, { ok: false, error: '요청을 읽지 못했어요.' });
    }
    const action = String(body.action || '');

    if (action === 'save') {
      const incoming = cleanContact(body.contact);
      if (!incoming) return send(res, 400, { ok: false, error: '업체명 · 담당자 · 연락처 중 하나는 넣어 주세요.' });
      const id = incoming.id || newId();
      const saved = Object.assign({}, incoming, { id });
      let result = null;
      try {
        result = await commitContacts((list) => {
          /* 같은 id 가 있으면 그 자리를 그대로 바꾸고, 없으면 맨 앞에 넣는다. */
          const idx = list.findIndex((c) => c.id === id);
          if (idx >= 0) list[idx] = saved; else list.unshift(saved);
        });
      } catch (e) {
        if (e && e.code === 'CONTACT_CONFLICT') return send(res, 409, { ok: false, code: 'conflict', error: e.message });
        throw e;
      }
      return send(res, 200, { ok: true, contacts: result.contacts, contact: saved, version: result.v });
    }

    if (action === 'delete') {
      const id = cleanText(body.id, MAX_ID);
      if (!id) return send(res, 400, { ok: false, error: '지울 거래처를 찾지 못했어요.' });
      let result = null;
      try {
        result = await commitContacts((list) => {
          const idx = list.findIndex((c) => c.id === id);
          if (idx >= 0) list.splice(idx, 1);
        });
      } catch (e) {
        if (e && e.code === 'CONTACT_CONFLICT') return send(res, 409, { ok: false, code: 'conflict', error: e.message });
        throw e;
      }
      return send(res, 200, { ok: true, contacts: result.contacts, id, version: result.v });
    }

    return send(res, 400, { ok: false, error: '알 수 없는 요청이에요.' });
  } catch (e) {
    return send(res, 500, { ok: false, error: '거래처 장부를 저장하지 못했어요: ' + String((e && e.message) || e).slice(0, 160) });
  }
}
