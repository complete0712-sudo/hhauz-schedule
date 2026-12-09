// 오하우 현장공정표 — 자재 라이브러리 API (v38.32 · 마감재 DB 3.0)
//
// GET  /api/materials                       : 직접 추가분 + 기본 카탈로그 관리자 오버라이드 (관리자 토큰)
// POST /api/materials {action:'save',   material:{id?, category, subType, brand, name, model, spec, color, image, note, sourceUrl}}
//                                            : 추가(id 없음) · 수정(id 있음)
// POST /api/materials {action:'delete', id}  : 직접 추가분 삭제
// POST /api/materials {action:'override', id, patch:{…}}       : 기본 카탈로그 13,277종 관리자 수정·검수
// POST /api/materials {action:'override-clear', id}           : 오버라이드 지우고 원본으로
//
// 저장 키
//   · 기본 내장 카탈로그(13,277종)는 `public/data/materials-catalog.json` 정적 파일 — Redis 를 쓰지 않는다.
//   · `hhauz:materials-custom`    : 앱에서 직접 추가한 자재(작은 목록).
//   · `hhauz:materials-overrides` : 기본 카탈로그 제품별 관리자 수정분(바뀐 필드만 id → patch).
//     원본 JSON 파일은 건드리지 않으므로 잘못 고쳐도 `원본으로` 한 번이면 되돌아간다.
// hhauz:contacts · hhauz:workers:* 와 같은 방식이며 현장·공정·정산 데이터는 건드리지 않는다.
// 고객·시공자에게는 이 목록도, 이 API 도 열리지 않는다(401).

import { prepareAuth, verifyAdminToken } from '../lib/auth.js';
import { readKey, writeKey, deleteKey, incrCounter } from '../lib/store.js';

const KEY = 'hhauz:materials-custom';
const OVR = 'hhauz:materials-overrides';
const MAX_ITEMS = 400;
const MAX_OVR = 2000;
const MAX_ID = 64;
const MAX_BRAND = 40;
const MAX_NAME = 80;
const MAX_MODEL = 56;
const MAX_SPEC = 130;
const MAX_SUBTYPE = 48;
const MAX_COLOR = 16;
const MAX_IMAGE = 420;
const MAX_NOTE = 160;
const MAX_SOURCE = 320;
const MAX_OVR_NOTE = 200;
const RATE_MAX = 120;
const RATE_WINDOW_S = 600;

/* 대분류 — 앱의 MAT_CATS 와 같은 키·이름·순서를 쓴다(v40.26). */
const CATEGORIES = {
  wallpaper: '벽지·도배',
  flooring: '바닥재·마루',
  tile: '타일',
  film: '인테리어필름',
  furniture_door: '가구',
  furniture_film: '가구 필름',
  door: '문짝·도어',
  molding: '몰딩',
  deco_molding: '데코몰딩',
  baseboard: '걸레받이',
  glass_mirror: '유리·거울',
  handle: '방문하드웨어',
  hardware: '도어락/인터폰',
  window: '창호',
  bath: '욕실 도기·수전',
  countertop: '주방 상판',
  sink: '싱크볼·수전',
  hood: '후드',
  kitchen_acc: '주방 액세서리',
  smallappliance: '빌트인 조리기기',
  switch: '스위치',
  outlet: '콘센트',
  lighting: '조명',
  appliance: '빌트인 가전·시스템에어컨',
  electronics: '일반 전자기기',
  grout: '줄눈·케라폭시'
};

/* 관리자 수정/검수 대상 ID — 기존 DB 3.0에는 한글 ID 106건과 48자가 넘는 ID 2건이 있다.
   (예: `lighting-4인치-12w-방습`, 50자 파나리아 코드) 이 ID들도 저장·조회가 잘리지 않게 한글과 64자를 허용한다. */
const ID_RE = /^[A-Za-z0-9가-힣][A-Za-z0-9._가-힣-]{0,63}$/u;
/* 검수상태 — 엑셀 정비본과 같은 세 값만 받는다. */
const REVIEW_STATUS = ['검수대기', '확인완료', '수정필요'];
/* v39.90 — 검수(제안서 노출 승인)는 별도 축. review_status 는 화면 호환용으로 함께 맞춘다. */
const INSPECTION_STATUS = ['검수완료', '검수대기', '검수보류'];
const inspectionToReview = (s) => (s === '검수완료' ? '확인완료' : (s === '검수보류' ? '수정필요' : '검수대기'));
const reviewToInspection = (s) => (s === '확인완료' ? '검수완료' : (s === '수정필요' ? '검수보류' : '검수대기'));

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
  if (/^https?:\/\/[^\s]{4,400}$/i.test(s)) return s.slice(0, MAX_IMAGE);
  return '';
}

function cleanUrl(v, max) {
  const s = String(v == null ? '' : v).trim();
  if (!s) return '';
  if (!/^https?:\/\/[^\s]{4,400}$/i.test(s)) return '';
  return s.slice(0, max);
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

/* 기본 카탈로그 제품에 덮어쓸 수 있는 필드만 — 원본 JSON 과 같은 키 이름을 쓴다. */
function cleanOverridePatch(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const out = {};
  const text = (k, max) => {
    if (raw[k] == null) return;
    out[k] = cleanText(raw[k], max);
  };
  text('brand', MAX_BRAND);
  text('name', MAX_NAME);
  text('model', MAX_MODEL);
  text('spec', MAX_SPEC);
  text('series', MAX_SUBTYPE);
  text('sub_type', MAX_SUBTYPE);
  text('color_name', MAX_COLOR);
  text('note', MAX_NOTE);
  text('review_note', MAX_OVR_NOTE);
  if (raw.color_hex != null) out.color_hex = cleanText(raw.color_hex, MAX_COLOR);
  if (raw.image_url != null) out.image_url = cleanImage(raw.image_url);
  if (raw.source_url != null) out.source_url = cleanUrl(raw.source_url, MAX_SOURCE);
  if (raw.category != null && CATEGORIES[raw.category]) {
    out.category = raw.category;
    out.category_label = CATEGORIES[raw.category];
  }
  if (raw.review_status != null) {
    out.review_status = REVIEW_STATUS.indexOf(raw.review_status) >= 0 ? raw.review_status : '검수대기';
  }
  if (raw.inspection_status != null) {
    out.inspection_status = INSPECTION_STATUS.indexOf(raw.inspection_status) >= 0 ? raw.inspection_status : '검수대기';
    out.review_status = inspectionToReview(out.inspection_status);
    out.proposal_ok = out.inspection_status === '검수완료';
  } else if (out.review_status != null) {
    out.inspection_status = reviewToInspection(out.review_status);
    out.proposal_ok = out.inspection_status === '검수완료';
  }
  if (raw.disabled != null) out.disabled = !!raw.disabled;
  out.at = new Date().toISOString();
  return out;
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

async function readOverrides() {
  try {
    const raw = await readKey(OVR);
    if (!raw) return {};
    const obj = JSON.parse(raw);
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return {};
    const out = {};
    let n = 0;
    for (const id of Object.keys(obj)) {
      if (!ID_RE.test(id)) continue;
      const p = cleanOverridePatch(obj[id]);
      if (!p) continue;
      delete p.at;
      if (!Object.keys(p).length) continue;
      out[id] = p;
      if (++n >= MAX_OVR) break;
    }
    return out;
  } catch (e) {}
  return {};
}

async function writeOverrides(obj) {
  const clean = {};
  let n = 0;
  for (const id of Object.keys(obj || {})) {
    if (!ID_RE.test(id)) continue;
    const p = cleanOverridePatch(obj[id]);
    if (!p) continue;
    delete p.at;
    if (!Object.keys(p).length) continue;
    clean[id] = p;
    if (++n >= MAX_OVR) break;
  }
  if (n) await writeKey(OVR, JSON.stringify(clean));
  else await deleteKey(OVR);
  return clean;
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
      return send(res, 200, {
        ok: true,
        materials: await readMaterials(),
        overrides: await readOverrides(),
        categories: CATEGORIES,
        reviewStatus: REVIEW_STATUS
      });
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
      return send(res, 200, { ok: true, materials, material: saved, overrides: await readOverrides() });
    }

    if (action === 'delete') {
      const id = cleanText(body.id, MAX_ID);
      if (!id) return send(res, 400, { ok: false, error: '지울 자재를 찾지 못했어요.' });
      const materials = await writeMaterials((await readMaterials()).filter((m) => m.id !== id));
      return send(res, 200, { ok: true, materials, id, overrides: await readOverrides() });
    }

    /* 기본 카탈로그 13,277종 관리자 수정/검수 */
    if (action === 'override') {
      const id = cleanText(body.id, 64);
      if (!id || !ID_RE.test(id)) {
        return send(res, 400, { ok: false, error: '고칠 제품을 찾지 못했어요.' });
      }
      if (body.patch != null && (typeof body.patch !== 'object' || Array.isArray(body.patch))) {
        return send(res, 400, { ok: false, error: '수정 내용을 읽지 못했어요.' });
      }
      const all = await readOverrides();
      const patch = cleanOverridePatch(body.patch || {});
      if (!patch) return send(res, 400, { ok: false, error: '수정 내용을 읽지 못했어요.' });
      delete patch.at;
      const merged = Object.assign({}, all[id] || {}, patch);
      /* 빈 값으로 되돌린 필드는 오버라이드에서 지운다(원본이 다시 보이게). */
      for (const k of Object.keys(merged)) {
        if (merged[k] === '' && (k === 'brand' || k === 'name' || k === 'model' || k === 'spec' ||
          k === 'series' || k === 'note' || k === 'image_url' || k === 'source_url' ||
          k === 'color_hex' || k === 'color_name' || k === 'sub_type' || k === 'review_note')) {
          delete merged[k];
        }
      }
      /* 상태 필드는 원본과 같은 값이면 남길 필요가 없다. */
      if (merged.review_status === '검수대기') delete merged.review_status;
      if (merged.disabled === false) delete merged.disabled;
      if (Object.keys(merged).length) all[id] = merged; else delete all[id];
      const overrides = await writeOverrides(all);
      return send(res, 200, { ok: true, id, overrides });
    }

    if (action === 'override-clear') {
      const id = cleanText(body.id, 64);
      if (!id) return send(res, 400, { ok: false, error: '되돌릴 제품을 찾지 못했어요.' });
      const all = await readOverrides();
      delete all[id];
      const overrides = await writeOverrides(all);
      return send(res, 200, { ok: true, id, overrides });
    }

    return send(res, 400, { ok: false, error: '알 수 없는 요청이에요.' });
  } catch (e) {
    return send(res, 500, { ok: false, error: '자재 라이브러리를 저장하지 못했어요: ' + String((e && e.message) || e).slice(0, 160) });
  }
}
