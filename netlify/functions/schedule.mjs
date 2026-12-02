// 하우즈 현장공정표 — Netlify Function + Netlify Blobs
// GET  /api/schedule  : 전체 현장·공정 조회 (누구나, 읽기 전용)
// POST /api/schedule  : action=login | session | create-site | update-site |
//                       delete-site | save-tasks | toggle-task
//                       쓰기 작업은 모두 팀장 PIN으로 발급한 토큰이 필요하다.
//
// 환경변수
//   EDIT_PIN     팀장 편집 PIN (4자리). 없으면 기본값 0000.
//   EDIT_SECRET  (선택) 토큰 서명 비밀값. 없으면 PIN에서 파생.

import { createHmac, timingSafeEqual } from 'node:crypto';
import { getStore, connectLambda } from '@netlify/blobs';

const STORE_NAME = 'hhauz-schedule';
const DOC_KEY = 'state';
const TOKEN_TTL_MS = 1000 * 60 * 60 * 24 * 90; // 90일
const DEFAULT_PIN = '0000';

const LIMITS = {
  name: 80,
  pyeong: 40,
  assignee: 30,
  memo: 500,
  sites: 40,
  tasks: 60,
  photos: 20,
  body: 300 * 1024
};

const STANDARD = [
  ['철거', 2], ['설비·방수', 3], ['창호', 1], ['목공', 5], ['전기·조명', 2],
  ['타일', 4], ['필름', 1], ['도배·도장', 3], ['마루', 1], ['가구·중문', 2], ['입주청소', 1]
];

/* ---------------- helpers ---------------- */

function headers(extra) {
  const base = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store, max-age=0',
    'X-Robots-Tag': 'noindex, nofollow, noarchive'
  };
  if (extra) {
    for (const k in extra) {
      if (Object.prototype.hasOwnProperty.call(extra, k)) base[k] = extra[k];
    }
  }
  return base;
}

function reply(statusCode, body, extraHeaders) {
  return { statusCode, headers: headers(extraHeaders), body: JSON.stringify(body) };
}

function nowIso() { return new Date().toISOString(); }
function pad2(n) { return String(n).padStart(2, '0'); }

function kstToday() {
  const d = new Date(Date.now() + 9 * 60 * 60 * 1000);
  return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate());
}

function addDays(dateStr, n) {
  const p = String(dateStr).split('-').map(Number);
  const d = new Date(Date.UTC(p[0], p[1] - 1, p[2] || 1));
  d.setUTCDate(d.getUTCDate() + n);
  return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate());
}

function daysBetween(a, b) {
  const pa = String(a).split('-').map(Number);
  const pb = String(b).split('-').map(Number);
  const A = Date.UTC(pa[0], pa[1] - 1, pa[2] || 1);
  const B = Date.UTC(pb[0], pb[1] - 1, pb[2] || 1);
  return Math.round((B - A) / 86400000);
}

function cleanText(value, max) {
  if (typeof value !== 'string') return '';
  let s = value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
  s = s.replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  return s.slice(0, max);
}

function cleanDate(value) {
  return (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) ? value : '';
}

function cleanId(value) {
  return (typeof value === 'string' && /^[A-Za-z0-9_-]{1,60}$/.test(value)) ? value : '';
}

function cleanPhotoId(value) {
  return (typeof value === 'string' && /^[0-9a-f-]{20,64}$/i.test(value)) ? value : '';
}

function cleanPhotoList(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (let i = 0; i < raw.length && out.length < LIMITS.photos; i++) {
    const id = cleanPhotoId(raw[i]);
    if (id && out.indexOf(id) < 0) out.push(id);
  }
  return out;
}

function newId(prefix) {
  return prefix + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

/* ---------------- PIN / token ---------------- */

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

function issueToken() {
  const payload = 'v1.' + (Date.now() + TOKEN_TTL_MS);
  return payload + '.' + signPayload(payload);
}

function safeEqual(a, b) {
  const ba = Buffer.from(String(a), 'utf8');
  const bb = Buffer.from(String(b), 'utf8');
  if (ba.length !== bb.length) {
    // 길이가 달라도 비교 시간을 비슷하게 유지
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

/* ---------------- 로그인 시도 제한 (인스턴스 단위) ---------------- */

const attempts = new Map(); // ip -> { count, resetAt }
const ATTEMPT_WINDOW_MS = 10 * 60 * 1000;
const ATTEMPT_MAX = 8;

function attemptKey(event) {
  const h = event.headers || {};
  const ip = h['x-nf-client-connection-ip'] || h['x-forwarded-for'] || 'unknown';
  return String(ip).split(',')[0].trim();
}

function isBlocked(key) {
  const row = attempts.get(key);
  if (!row) return false;
  if (row.resetAt < Date.now()) { attempts.delete(key); return false; }
  return row.count >= ATTEMPT_MAX;
}

function noteFailure(key) {
  const now = Date.now();
  const row = attempts.get(key);
  if (!row || row.resetAt < now) {
    attempts.set(key, { count: 1, resetAt: now + ATTEMPT_WINDOW_MS });
    return;
  }
  row.count += 1;
}

function clearFailures(key) { attempts.delete(key); }

function sleep(ms) {
  return new Promise(function (resolve) { setTimeout(resolve, ms); });
}

/* ---------------- 데이터 정규화 ---------------- */

function buildTasks(start, end) {
  const span = (start && end) ? Math.max(0, daysBetween(start, end)) : 0;
  const days = span + 1;
  const totalW = STANDARD.reduce(function (a, x) { return a + x[1]; }, 0);
  const bounds = [0];
  let acc = 0;
  for (let i = 0; i < STANDARD.length; i++) {
    acc += STANDARD[i][1];
    bounds.push(Math.min(days, Math.max(1, Math.round(acc / totalW * days))));
  }
  for (let j = 1; j < bounds.length; j++) {
    if (bounds[j] < bounds[j - 1]) bounds[j] = bounds[j - 1];
  }
  bounds[bounds.length - 1] = days;

  return STANDARD.map(function (st, i) {
    const so = Math.min(bounds[i], days - 1);
    const eo = Math.min(days - 1, Math.max(so, bounds[i + 1] - 1));
    return {
      id: newId('t'),
      name: st[0],
      start: addDays(start, so),
      end: addDays(start, eo),
      assignee: '',
      memo: '',
      done: false,
      doneAt: null
    };
  });
}

function cleanTask(raw, index) {
  if (!raw || typeof raw !== 'object') return null;
  const name = cleanText(raw.name, LIMITS.name);
  if (!name) return null;
  let start = cleanDate(raw.start);
  let end = cleanDate(raw.end);
  if (start && end && end < start) end = start;
  return {
    id: cleanId(raw.id) || newId('t') + index,
    name: name,
    start: start,
    end: end,
    assignee: cleanText(raw.assignee, LIMITS.assignee),
    memo: cleanText(raw.memo, LIMITS.memo),
    photos: cleanPhotoList(raw.photos),
    done: raw.done === true,
    doneAt: raw.done === true
      ? (typeof raw.doneAt === 'string' ? raw.doneAt.slice(0, 40) : nowIso())
      : null
  };
}

function cleanSite(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const name = cleanText(raw.name, LIMITS.name);
  if (!name) return null;
  let start = cleanDate(raw.start);
  let end = cleanDate(raw.end);
  if (start && end && end < start) end = start;
  const list = Array.isArray(raw.tasks) ? raw.tasks.slice(0, LIMITS.tasks) : [];
  const tasks = [];
  for (let i = 0; i < list.length; i++) {
    const t = cleanTask(list[i], i);
    if (t) tasks.push(t);
  }
  return {
    id: cleanId(raw.id) || newId('site'),
    name: name,
    pyeong: cleanText(raw.pyeong, LIMITS.pyeong),
    start: start,
    end: end,
    sample: raw.sample === true,
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt.slice(0, 40) : nowIso(),
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt.slice(0, 40) : nowIso(),
    tasks: tasks
  };
}

function sampleSite() {
  const start = addDays(kstToday(), -12);
  const end = addDays(kstToday(), 18);
  const tasks = buildTasks(start, end);
  for (let i = 0; i < 3 && i < tasks.length; i++) {
    tasks[i].done = true;
    tasks[i].doneAt = nowIso();
  }
  return {
    id: newId('site'),
    name: '미사강변 센트럴자이 101동',
    pyeong: '34평',
    start: start,
    end: end,
    sample: true,
    createdAt: nowIso(),
    updatedAt: nowIso(),
    tasks: tasks
  };
}

function emptyDoc() {
  return { version: 1, rev: 0, updatedAt: nowIso(), sites: [] };
}

function normalizeDoc(raw) {
  const doc = emptyDoc();
  if (!raw || typeof raw !== 'object') return doc;
  doc.version = 1;
  doc.rev = Number.isFinite(raw.rev) ? Number(raw.rev) : 0;
  doc.updatedAt = typeof raw.updatedAt === 'string' ? raw.updatedAt : nowIso();
  const list = Array.isArray(raw.sites) ? raw.sites.slice(0, LIMITS.sites) : [];
  for (let i = 0; i < list.length; i++) {
    const s = cleanSite(list[i]);
    if (s) doc.sites.push(s);
  }
  return doc;
}

function publicDoc(doc, pin) {
  return {
    ok: true,
    rev: doc.rev,
    updatedAt: doc.updatedAt,
    pinIsDefault: pin.isDefault,
    sites: doc.sites.map(function (s) {
      return {
        id: s.id,
        name: s.name,
        pyeong: s.pyeong,
        start: s.start,
        end: s.end,
        sample: s.sample,
        createdAt: s.createdAt,
        updatedAt: s.updatedAt,
        tasks: s.tasks
      };
    })
  };
}

/* ---------------- 저장소 ---------------- */

function store() {
  return getStore(STORE_NAME);
}

async function readDoc() {
  const kv = store();
  let raw = null;
  try {
    raw = await kv.get(DOC_KEY, { type: 'json' });
  } catch (e) {
    raw = null;
  }
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.sites)) {
    const doc = emptyDoc();
    doc.sites.push(sampleSite());
    doc.rev = 1;
    doc.updatedAt = nowIso();
    await kv.set(DOC_KEY, JSON.stringify(doc));
    return doc;
  }
  return normalizeDoc(raw);
}

async function writeDoc(doc) {
  doc.rev = (Number(doc.rev) || 0) + 1;
  doc.updatedAt = nowIso();
  await store().set(DOC_KEY, JSON.stringify(doc));
  return doc;
}

function findSite(doc, id) {
  for (let i = 0; i < doc.sites.length; i++) {
    if (doc.sites[i].id === id) return doc.sites[i];
  }
  return null;
}

function allPhotoIds(doc) {
  const ids = new Set();
  doc.sites.forEach(function (s) {
    s.tasks.forEach(function (t) {
      (t.photos || []).forEach(function (id) { ids.add(id); });
    });
  });
  return ids;
}

// 공정·현장이 지워지며 더 이상 참조되지 않는 사진은 Blobs에서도 정리한다.
async function prunePhotos(before, doc) {
  const after = allPhotoIds(doc);
  const kv = store();
  const jobs = [];
  before.forEach(function (id) {
    if (!after.has(id)) jobs.push(kv.delete('photo:' + id).catch(function () {}));
  });
  if (jobs.length) await Promise.all(jobs);
}

/* ---------------- actions ---------------- */

function parseBody(event) {
  let raw = event.body;
  if (raw == null) return null;
  if (event.isBase64Encoded) {
    raw = Buffer.from(raw, 'base64').toString('utf8');
  }
  if (typeof raw !== 'string') return null;
  if (raw.length > LIMITS.body) {
    const err = new Error('요청이 너무 큽니다.');
    err.code = 'too_large';
    throw err;
  }
  try {
    return JSON.parse(raw);
  } catch (e) {
    return null;
  }
}

async function handleWrite(body, event, pin) {
  const action = typeof body.action === 'string' ? body.action : '';

  if (action === 'login') {
    const key = attemptKey(event);
    if (isBlocked(key)) {
      return reply(429, { ok: false, error: '시도가 너무 많습니다. 10분 후에 다시 시도해 주세요.' });
    }
    const given = typeof body.pin === 'string' ? body.pin.trim() : '';
    if (!safeEqual(given, pin.value) || !given) {
      noteFailure(key);
      await sleep(400);
      return reply(401, { ok: false, error: 'PIN이 맞지 않습니다.' });
    }
    clearFailures(key);
    return reply(200, {
      ok: true,
      token: issueToken(),
      expiresInMs: TOKEN_TTL_MS,
      pinIsDefault: pin.isDefault
    });
  }

  if (action === 'session') {
    return verifyToken(body.token)
      ? reply(200, { ok: true, pinIsDefault: pin.isDefault })
      : reply(401, { ok: false, error: '편집 권한이 만료되었습니다.' });
  }

  if (!verifyToken(body.token)) {
    return reply(401, { ok: false, error: '편집 권한이 없습니다. 팀장 로그인 후 다시 시도해 주세요.' });
  }

  const doc = await readDoc();
  const beforePhotos = allPhotoIds(doc);

  if (action === 'create-site') {
    if (doc.sites.length >= LIMITS.sites) {
      return reply(400, { ok: false, error: '현장은 최대 ' + LIMITS.sites + '개까지 저장할 수 있습니다.' });
    }
    const site = cleanSite(body.site || {});
    if (!site) {
      return reply(400, { ok: false, error: '단지명을 입력해 주세요.' });
    }
    if (!site.tasks.length) {
      site.tasks = buildTasks(site.start, site.end);
    }
    if (findSite(doc, site.id)) site.id = newId('site');
    doc.sites.push(site);
    await writeDoc(doc);
    await prunePhotos(beforePhotos, doc);
    return reply(200, publicDoc(doc, pin));
  }

  if (action === 'update-site') {
    const incoming = body.site || {};
    const id = cleanId(incoming.id);
    const site = findSite(doc, id);
    if (!site) return reply(404, { ok: false, error: '현장을 찾지 못했습니다.' });
    const name = cleanText(incoming.name, LIMITS.name);
    if (!name) return reply(400, { ok: false, error: '단지명을 입력해 주세요.' });
    let start = cleanDate(incoming.start);
    let end = cleanDate(incoming.end);
    if (start && end && end < start) end = start;
    site.name = name;
    site.pyeong = cleanText(incoming.pyeong, LIMITS.pyeong);
    site.start = start;
    site.end = end;
    site.sample = false;
    site.updatedAt = nowIso();
    await writeDoc(doc);
    await prunePhotos(beforePhotos, doc);
    return reply(200, publicDoc(doc, pin));
  }

  if (action === 'delete-site') {
    const id = cleanId(body.id);
    const before = doc.sites.length;
    doc.sites = doc.sites.filter(function (s) { return s.id !== id; });
    if (doc.sites.length === before) {
      return reply(404, { ok: false, error: '현장을 찾지 못했습니다.' });
    }
    await writeDoc(doc);
    await prunePhotos(beforePhotos, doc);
    return reply(200, publicDoc(doc, pin));
  }

  if (action === 'save-tasks') {
    const site = findSite(doc, cleanId(body.siteId));
    if (!site) return reply(404, { ok: false, error: '현장을 찾지 못했습니다.' });
    const list = Array.isArray(body.tasks) ? body.tasks.slice(0, LIMITS.tasks) : [];
    const tasks = [];
    for (let i = 0; i < list.length; i++) {
      const t = cleanTask(list[i], i);
      if (t) tasks.push(t);
    }
    site.tasks = tasks;
    site.sample = false;
    site.updatedAt = nowIso();
    await writeDoc(doc);
    await prunePhotos(beforePhotos, doc);
    return reply(200, publicDoc(doc, pin));
  }

  if (action === 'toggle-task') {
    const site = findSite(doc, cleanId(body.siteId));
    if (!site) return reply(404, { ok: false, error: '현장을 찾지 못했습니다.' });
    const taskId = cleanId(body.taskId);
    let found = null;
    for (let i = 0; i < site.tasks.length; i++) {
      if (site.tasks[i].id === taskId) { found = site.tasks[i]; break; }
    }
    if (!found) return reply(404, { ok: false, error: '공정을 찾지 못했습니다.' });
    const done = body.done === undefined ? !found.done : body.done === true;
    found.done = done;
    found.doneAt = done ? nowIso() : null;
    site.sample = false;
    site.updatedAt = nowIso();
    await writeDoc(doc);
    return reply(200, publicDoc(doc, pin));
  }

  return reply(400, { ok: false, error: '알 수 없는 요청입니다.' });
}

export const handler = async (event) => {
  if (event && event.blobs) connectLambda(event);
  const method = String(event.httpMethod || 'GET').toUpperCase();
  const pin = pinConfig();

  try {
    if (method === 'OPTIONS') {
      return reply(204, {});
    }
    if (method === 'GET' || method === 'HEAD') {
      const doc = await readDoc();
      return reply(200, publicDoc(doc, pin));
    }
    if (method !== 'POST') {
      return reply(405, { ok: false, error: '허용되지 않은 메서드입니다.' }, { Allow: 'GET, POST, OPTIONS' });
    }
    const body = parseBody(event);
    if (!body || typeof body !== 'object') {
      return reply(400, { ok: false, error: '요청 형식이 올바르지 않습니다.' });
    }
    return await handleWrite(body, event, pin);
  } catch (e) {
    if (e && e.code === 'too_large') {
      return reply(413, { ok: false, error: '요청이 너무 큽니다.' });
    }
    return reply(500, { ok: false, error: '서버에서 처리하지 못했습니다. 잠시 후 다시 시도해 주세요.' });
  }
};
