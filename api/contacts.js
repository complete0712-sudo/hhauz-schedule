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
import { readKey, writeKey, deleteKey, incrCounter } from '../lib/store.js';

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

async function readContacts() {
  try {
    const raw = await readKey(KEY);
    if (!raw) return [];
    const list = JSON.parse(raw);
    if (!Array.isArray(list)) return [];
    const out = [];
    const seen = new Set();
    for (const it of list) {
      const c = cleanContact(it);
      if (!c) continue;
      const key = c.id || (c.company + '|' + c.name + '|' + c.phone).toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(c);
      if (out.length >= MAX_CONTACTS) break;
    }
    return out;
  } catch (e) {}
  return [];
}

async function writeContacts(list) {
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
  if (out.length) await writeKey(KEY, JSON.stringify(out));
  else await deleteKey(KEY);
  return out;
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
      const list = await readContacts();
      let id = incoming.id;
      if (!id) id = newId();
      /* 같은 id 가 있으면 그 자리를 그대로 바꾸고, 없으면 맨 앞에 넣는다. */
      const idx = list.findIndex((c) => c.id === id);
      const saved = Object.assign({}, incoming, { id });
      if (idx >= 0) list[idx] = saved; else list.unshift(saved);
      const contacts = await writeContacts(list);
      return send(res, 200, { ok: true, contacts, contact: saved });
    }

    if (action === 'delete') {
      const id = cleanText(body.id, MAX_ID);
      if (!id) return send(res, 400, { ok: false, error: '지울 거래처를 찾지 못했어요.' });
      const contacts = await writeContacts((await readContacts()).filter((c) => c.id !== id));
      return send(res, 200, { ok: true, contacts, id });
    }

    return send(res, 400, { ok: false, error: '알 수 없는 요청이에요.' });
  } catch (e) {
    return send(res, 500, { ok: false, error: '거래처 장부를 저장하지 못했어요: ' + String((e && e.message) || e).slice(0, 160) });
  }
}
