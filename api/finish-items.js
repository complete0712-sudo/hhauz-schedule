// 오하우 현장공정표 — 마감재 리스트 항목 카탈로그 API (v38.19)
//
// GET  /api/finish-items
//   : 관리자 항목 구성 — 기본값(앱 코드의 FIN_ITEMS) 위에 얹는 수정분만 돌려준다.
// POST /api/finish-items {action:'patch', key:'room.builtin', patch:{label?, g?, mk?, on?, order?, f?, note?}}
//   : 항목 이름·그룹·종류(자재/제품)·노출·순서·자재 분류 연결 변경
// POST /api/finish-items {action:'add', item:{kind, k?, label, g, mk, f, order}}
//   : 공간(종류)마다 새 항목 추가 — 모든 현장에 함께 보인다.
// POST /api/finish-items {action:'del', key:'room.builtin'}
//   : 기본 항목은 지우지 않고 숨긴다(on:false) · 추가한 항목은 목록에서 뺀다.
// POST /api/finish-items {action:'reset'}
//   : 기본값으로 되돌린다(현장별 저장값은 건드리지 않는다).
//
// 저장 키 `hhauz:finish-items` 하나. 현장·공정·정산·proposal 데이터는 건드리지 않는다.
// 기본 카탈로그(공간별 항목·분류 연결)는 앱 코드에 있고, 여기에는 관리자가 바꾼 것만 담는다.
// 고객·시공자에게는 이 API 가 열리지 않는다(401).

import { prepareAuth, verifyAdminToken } from '../lib/auth.js';
import { readKey, writeKey, deleteKey, incrCounter } from '../lib/store.js';

const KEY = 'hhauz:finish-items';
const MAX_OVER = 160;
const MAX_ADD = 60;
const MAX_FILTERS = 6;
const MAX_SUBS = 8;
const RATE_MAX = 120;
const RATE_WINDOW_S = 600;

/* 공간(종류) — 앱의 FIN_KINDS 와 같다. */
const KINDS = ['common', 'entry', 'living', 'kitchen', 'master', 'room', 'bath', 'balcony', 'blank'];
/* 자재 대분류 — api/materials.js·앱의 MAT_CATS 와 같은 키·이름(v40.33 에서 목록을 맞춤).
   여기 없는 키는 저장할 때 떨어져 나가므로, 카탈로그 분류가 늘면 이 표도 함께 늘린다. */
const CATS = {
  wallpaper: '벽지·도배', flooring: '바닥재·마루', tile: '타일', film: '인테리어필름',
  furniture_door: '가구', furniture_film: '가구 필름', door: '문짝·도어',
  molding: '몰딩', deco_molding: '데코몰딩', baseboard: '걸레받이', glass_mirror: '유리·거울', handle: '방문하드웨어',
  hardware: '도어락/인터폰', window: '창호', bath: '욕실 도기·수전', countertop: '주방 상판',
  sink: '싱크볼·수전', hood: '후드', kitchen_acc: '주방 액세서리', smallappliance: '빌트인 조리기기',
  switch: '스위치', outlet: '콘센트', lighting: '조명',
  appliance: '빌트인 가전·시스템에어컨', electronics: '일반 전자기기', grout: '줄눈·케라폭시',
  /* v40.36 — `all` 은 분류에 걸지 않는다는 표시다(욕실 파티션처럼 카탈로그 대분류가 정해지지 않은 항목). */
  all: '분류 전체'
};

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

function text(v, max) {
  return String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max);
}

/* 자재 분류 연결 하나 — { cat, sub? , subs?, exact?, kw?, nkw? } */
function cleanFilter(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const cat = CATS[raw.cat] ? raw.cat : '';
  if (!cat) return null;
  const out = { cat };
  const subs = [];
  for (const s of Array.isArray(raw.subs) ? raw.subs : []) {
    const v = text(s, 24);
    if (!v || subs.indexOf(v) >= 0) continue;
    subs.push(v);
    if (subs.length >= MAX_SUBS) break;
  }
  if (subs.length) out.subs = subs;
  const sub = text(raw.sub, 24);
  if (sub && !subs.length) out.sub = sub;
  if (raw.exact === true) out.exact = true;
  const kw = text(raw.kw, 80);
  if (kw) out.kw = kw;
  const nkw = text(raw.nkw, 80);
  if (nkw) out.nkw = nkw;
  return out;
}

function cleanFilters(raw) {
  const out = [];
  for (const f of Array.isArray(raw) ? raw : []) {
    const c = cleanFilter(f);
    if (!c) continue;
    if (out.some((x) => JSON.stringify(x) === JSON.stringify(c))) continue;
    out.push(c);
    if (out.length >= MAX_FILTERS) break;
  }
  return out;
}

/* 바뀐 필드만 담는다 — 없던 값은 기본값을 그대로 쓴다. */
function cleanPatch(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const out = {};
  if (raw.label != null) {
    const label = text(raw.label, 24);
    if (!label) return null;
    out.label = label;
  }
  if (raw.g != null) {
    const g = text(raw.g, 16);
    if (g) out.g = g;
  }
  if (raw.mk != null) out.mk = raw.mk === 'product' ? 'product' : 'palette';
  if (raw.on != null) out.on = raw.on !== false;
  if (raw.note != null) out.note = text(raw.note, 60);
  if (raw.order != null) {
    const n = parseInt(raw.order, 10);
    if (isFinite(n)) out.order = Math.max(0, Math.min(999, n));
  }
  if (raw.f != null) out.f = cleanFilters(raw.f);
  return Object.keys(out).length ? out : null;
}

function cleanKey(raw) {
  const key = text(raw, 48);
  const m = /^([a-z]+)\.([A-Za-z0-9_-]{1,24})$/.exec(key);
  if (!m || KINDS.indexOf(m[1]) < 0) return '';
  return key;
}

function cleanAdded(raw, idx) {
  if (!raw || typeof raw !== 'object') return null;
  const kind = KINDS.indexOf(raw.kind) >= 0 ? raw.kind : '';
  if (!kind) return null;
  const label = text(raw.label, 24);
  if (!label) return null;
  let k = text(raw.k, 24);
  if (!/^[A-Za-z0-9_-]{1,24}$/.test(k)) k = 'fi' + Date.now().toString(36) + idx;
  const order = parseInt(raw.order, 10);
  return {
    id: text(raw.id, 32) || ('fa_' + k),
    kind,
    k,
    label,
    g: text(raw.g, 16) || '직접 추가',
    mk: raw.mk === 'product' ? 'product' : 'palette',
    f: cleanFilters(raw.f),
    order: isFinite(order) ? Math.max(0, Math.min(999, order)) : 900
  };
}

function emptyState() {
  return { v: 1, updatedAt: '', over: {}, add: [] };
}

async function readState() {
  try {
    const raw = await readKey(KEY);
    if (!raw) return emptyState();
    const data = JSON.parse(raw);
    if (!data || typeof data !== 'object') return emptyState();
    const over = {};
    let n = 0;
    const src = (data.over && typeof data.over === 'object') ? data.over : {};
    for (const key of Object.keys(src)) {
      const k = cleanKey(key);
      const p = cleanPatch(src[key]);
      if (!k || !p) continue;
      over[k] = p;
      if (++n >= MAX_OVER) break;
    }
    const add = [];
    for (const it of Array.isArray(data.add) ? data.add : []) {
      const a = cleanAdded(it, add.length);
      if (!a || add.some((x) => x.id === a.id || (x.kind === a.kind && x.k === a.k))) continue;
      add.push(a);
      if (add.length >= MAX_ADD) break;
    }
    return {
      v: 1,
      updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt.slice(0, 40) : '',
      over,
      add
    };
  } catch (e) {}
  return emptyState();
}

async function writeState(st) {
  const out = {
    v: 1,
    updatedAt: new Date().toISOString(),
    over: st.over || {},
    add: st.add || []
  };
  if (Object.keys(out.over).length || out.add.length) await writeKey(KEY, JSON.stringify(out));
  else await deleteKey(KEY);
  return out;
}

export default async function handler(req, res) {
  try {
    await prepareAuth();
    const token = bearer(req);
    if (!token || !verifyAdminToken(token)) {
      return send(res, 401, { ok: false, error: '관리자만 항목 구성을 볼 수 있어요. 다시 로그인해 주세요.' });
    }

    if (req.method === 'GET') {
      const st = await readState();
      return send(res, 200, { ok: true, over: st.over, add: st.add, updatedAt: st.updatedAt, kinds: KINDS, categories: CATS });
    }
    if (req.method !== 'POST') return send(res, 405, { ok: false, error: '지원하지 않는 요청입니다.' });

    try {
      const n = await incrCounter('hhauz:rl:finish-items', RATE_WINDOW_S);
      if (n > RATE_MAX) return send(res, 429, { ok: false, error: '잠시 후 다시 시도해 주세요.' });
    } catch (e) {}

    let body = {};
    try { body = await readJson(req); } catch (e) {
      return send(res, 400, { ok: false, error: '요청을 읽지 못했어요.' });
    }
    const action = String(body.action || '');
    const st = await readState();

    if (action === 'patch') {
      const key = cleanKey(body.key);
      if (!key) return send(res, 400, { ok: false, error: '고칠 항목을 찾지 못했어요.' });
      const patch = cleanPatch(body.patch);
      if (!patch) return send(res, 400, { ok: false, error: '바꿀 내용을 읽지 못했어요.' });
      st.over[key] = Object.assign({}, st.over[key] || {}, patch);
      const saved = await writeState(st);
      return send(res, 200, { ok: true, key, over: saved.over, add: saved.add });
    }

    if (action === 'add') {
      const a = cleanAdded(body.item, st.add.length);
      if (!a) return send(res, 400, { ok: false, error: '항목 이름과 공간을 넣어 주세요.' });
      if (st.add.length >= MAX_ADD) return send(res, 400, { ok: false, error: '추가 항목은 60개까지예요.' });
      if (st.add.some((x) => x.kind === a.kind && x.k === a.k)) a.k = 'fi' + Date.now().toString(36) + (st.add.length + 1);
      st.add.push(a);
      const saved = await writeState(st);
      return send(res, 200, { ok: true, item: a, over: saved.over, add: saved.add });
    }

    if (action === 'del') {
      const key = cleanKey(body.key);
      if (!key) return send(res, 400, { ok: false, error: '지울 항목을 찾지 못했어요.' });
      let removed = false;
      st.add = st.add.filter((it) => {
        if (it.kind + '.' + it.k === key) { removed = true; return false; }
        return true;
      });
      if (!removed) st.over[key] = Object.assign({}, st.over[key] || {}, { on: false });
      const saved = await writeState(st);
      return send(res, 200, { ok: true, key, over: saved.over, add: saved.add });
    }

    if (action === 'reset') {
      const saved = await writeState(emptyState());
      return send(res, 200, { ok: true, over: saved.over, add: saved.add });
    }

    return send(res, 400, { ok: false, error: '알 수 없는 요청이에요.' });
  } catch (e) {
    return send(res, 500, { ok: false, error: '항목 구성을 저장하지 못했어요: ' + String((e && e.message) || e).slice(0, 160) });
  }
}
