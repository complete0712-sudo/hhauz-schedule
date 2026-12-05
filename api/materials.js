// 하우즈 현장공정표 — 자재 라이브러리(직접 추가분) API (v38.7)
//
// GET  /api/materials                       : 앱에서 직접 추가·수정한 자재 목록 (관리자 토큰)
// POST /api/materials {action:'save',   material:{id?, category, subType, brand, name, model, spec, color, image, note, sourceUrl}}
//                                            : 추가(id 없음) · 수정(id 있음)
// POST /api/materials {action:'delete', id}  : 삭제
//
// 기본 내장 카탈로그(1,000종+)는 `public/data/materials-catalog.json` 정적 파일로 서빙한다 —
// Redis 용량을 쓰지 않고, 1,000종으로 늘어나도 파일만 갈아 끼우면 된다.
// 이 API 는 그 위에 얹는 **직접 추가분만** 작은 Redis 키 `hhauz:materials-custom` 에 저장한다
// (hhauz:contacts · hhauz:workers:* 와 같은 방식). 현장·공정·정산 데이터는 건드리지 않는다.
// 고객·시공자에게는 이 목록도, 이 API 도 열리지 않는다(401).

import { prepareAuth, verifyAdminToken } from '../lib/auth.js';
import { readKey, writeKey, deleteKey, incrCounter } from '../lib/store.js';

const KEY = 'hhauz:materials-custom';
const MAX_ITEMS = 400;
const MAX_ID = 48;
const MAX_BRAND = 40;
const MAX_NAME = 60;
const MAX_MODEL = 40;
const MAX_SPEC = 80;
const MAX_SUBTYPE = 40;
const MAX_COLOR = 16;
const MAX_IMAGE = 320;
const MAX_NOTE = 160;
const MAX_SOURCE = 300;
const RATE_MAX = 120;
const RATE_WINDOW_S = 600;

/* 10개 공정 분류 — 앱의 필터와 같은 키·이름을 쓴다. */
const CATEGORIES = {
  wallpaper: '벽지·도배',
  flooring: '바닥재·마루',
  film: '인테리어필름',
  tile: '타일',
  grout: '줄눈·케라폭시',
  bath: '욕실 도기·수전',
  kitchen: '주방 싱크·후드·상판',
  hardware: '도어·하드웨어',
  lighting: '전기·스위치·조명',
  appliance: '빌트인 가전·시스템에어컨'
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

function cleanText(v, max) {
  return String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max);
}

/* 이미지 — 앱이 올린 사진 id 또는 http(s) 주소 하나만. */
function cleanImage(v) {
  const s = String(v == null ? '' : v).trim();
  if (!s) return '';
  if (/^[0-9a-f-]{20,64}$/i.test(s)) return s;
  if (/^https?:\/\/[^\s]{4,300}$/i.test(s)) return s.slice(0, MAX_IMAGE);
  return '';
}

function cleanMaterial(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const category = CATEGORIES[raw.category] ? raw.category : '';
  const m = {
    id: cleanText(raw.id, MAX_ID),
    category,
    category_label: category ? CATEGORIES[category] : '',
    sub_type: cleanText(raw.subType || raw.sub_type, MAX_SUBTYPE),
    brand: cleanText(raw.brand, MAX_BRAND),
    name: cleanText(raw.name, MAX_NAME),
    model: cleanText(raw.model, MAX_MODEL),
    spec: cleanText(raw.spec, MAX_SPEC),
    color: cleanText(raw.color || raw.color_hex, MAX_COLOR),
    image: cleanImage(raw.image || raw.image_url),
    note: cleanText(raw.note, MAX_NOTE),
    source_url: cleanText(raw.sourceUrl || raw.source_url, MAX_SOURCE),
    custom: true,
    at: typeof raw.at === 'string' ? raw.at.slice(0, 40) : new Date().toISOString()
  };
  /* 브랜드·제품명·모델 중 하나는 있어야 한다. */
  if (!m.brand && !m.name && !m.model) return null;
  return m;
}

async function readMaterials() {
  try {
    const raw = await readKey(KEY);
    if (!raw) return [];
    const list = JSON.parse(raw);
    if (!Array.isArray(list)) return [];
    const out = [];
    const seen = new Set();
    for (const it of list) {
      const m = cleanMaterial(it);
      if (!m) continue;
      const key = m.id || (m.brand + '|' + m.name + '|' + m.model).toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(m);
      if (out.length >= MAX_ITEMS) break;
    }
    return out;
  } catch (e) {}
  return [];
}

async function writeMaterials(list) {
  const out = [];
  const seen = new Set();
  for (const raw of Array.isArray(list) ? list : []) {
    const m = cleanMaterial(raw);
    if (!m || !m.id) continue;
    if (seen.has(m.id)) continue;
    seen.add(m.id);
    out.push(m);
    if (out.length >= MAX_ITEMS) break;
  }
  if (out.length) await writeKey(KEY, JSON.stringify(out));
  else await deleteKey(KEY);
  return out;
}

function newId() {
  return 'mt_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

export default async function handler(req, res) {
  try {
    await prepareAuth();
    const token = bearer(req);
    if (!token || !verifyAdminToken(token)) {
      return send(res, 401, { ok: false, error: '관리자만 자재 라이브러리를 볼 수 있어요. 다시 로그인해 주세요.' });
    }

    if (req.method === 'GET') {
      return send(res, 200, { ok: true, materials: await readMaterials(), categories: CATEGORIES });
    }
    if (req.method !== 'POST') return send(res, 405, { ok: false, error: '지원하지 않는 요청입니다.' });

    try {
      const n = await incrCounter('hhauz:rl:materials', RATE_WINDOW_S);
      if (n > RATE_MAX) return send(res, 429, { ok: false, error: '잠시 후 다시 시도해 주세요.' });
    } catch (e) {}

    let body = {};
    try { body = await readJson(req); } catch (e) {
      return send(res, 400, { ok: false, error: '요청을 읽지 못했어요.' });
    }
    const action = String(body.action || '');

    if (action === 'save') {
      const incoming = cleanMaterial(body.material);
      if (!incoming) return send(res, 400, { ok: false, error: '브랜드·제품명·모델 중 하나는 넣어 주세요.' });
      const list = await readMaterials();
      let id = incoming.id;
      if (!id) id = newId();
      const idx = list.findIndex((m) => m.id === id);
      const saved = Object.assign({}, incoming, { id });
      if (idx >= 0) list[idx] = saved; else list.unshift(saved);
      const materials = await writeMaterials(list);
      return send(res, 200, { ok: true, materials, material: saved });
    }

    if (action === 'delete') {
      const id = cleanText(body.id, MAX_ID);
      if (!id) return send(res, 400, { ok: false, error: '지울 자재를 찾지 못했어요.' });
      const materials = await writeMaterials((await readMaterials()).filter((m) => m.id !== id));
      return send(res, 200, { ok: true, materials, id });
    }

    return send(res, 400, { ok: false, error: '알 수 없는 요청이에요.' });
  } catch (e) {
    return send(res, 500, { ok: false, error: '자재 라이브러리를 저장하지 못했어요: ' + String((e && e.message) || e).slice(0, 160) });
  }
}
