// 오하우 현장공정표 — 계약서 자동 입력 API (v37.8)
//
// v37.8 정확도: 계약금/착수금(선금) 동시 표기 분리 · 앞뒤 페이지 일정 연결 · 부가세 포함 금액 우선
// v37.6 모델: gemini-3.8-flash → gemini-3.6-flash → gemini-3.5-flash-lite
//   → gemini-2.5-flash(구형, 신규 사용자는 404) → GET /models 로 살아 있는 flash 자동 탐색
//   · Gemini 3 계열은 다중 페이지 표·날짜 연결 정확도를 위해 thinkingLevel medium (v37.8).
//   · 한 번 성공한 모델은 인스턴스가 기억해 다음 요청에서 먼저 부른다.
//
// GET  /api/contract-parse                  : AI 키 상태 (관리자 토큰) → { configured, masked, source, model }
// POST /api/contract-parse {action:'parse'} : 계약서 사진·PDF → 정산 금액·날짜 미리보기 (저장 없음)
// POST /api/contract-parse {action:'save-key'|'clear-key'|'check-key'} : Gemini 무료 키 관리 (관리자)
//
// 이 API 는 장부를 쓰지 않는다. 읽어서 돌려주기만 하고, 저장은 대표님이 화면에서 [정산 저장]을 눌렀을 때
// 기존 /api/schedule 의 save-payments 가 한다(그래서 자동 채움만으로는 서버가 바뀌지 않는다).
//
// 인증: 관리자 토큰(Bearer)만. 고객·시공자 링크 키로는 절대 열리지 않는다(401).
// 키 보관: Vercel 환경변수 GEMINI_API_KEY 가 있으면 그것을 먼저 쓰고,
//          없으면 설정 ⚙ 에서 저장한 Redis `hhauz:gemini:key` 를 쓴다. 화면에는 마스킹해서만 보여 준다.

import { createHash } from 'node:crypto';
import { prepareAuth, verifyAdminToken } from '../lib/auth.js';
import { readKey, writeKey, deleteKey, incrCounter } from '../lib/store.js';
import {
  parseContractText, normalizeGeminiResult, extractPdfText, assemble
} from '../lib/contract.js';

const MAX_FILES = 3;
const MAX_FILE_BYTES = 4 * 1024 * 1024;
const MAX_TOTAL_BYTES = 8 * 1024 * 1024;
const MAX_BODY_BYTES = 12 * 1024 * 1024;
const TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
const KEY_NAME = 'hhauz:gemini:key';
const KEY_SET_AT = 'hhauz:gemini:setAt';
const KEY_RE = /^[A-Za-z0-9_\-.]{20,120}$/;
const RATE_MAX = 20;
const RATE_WINDOW_S = 600;
/* 인스턴스가 살아 있는 동안 마지막으로 성공한 모델 — 다음 요청은 그 모델부터 부른다. */
let lastGoodModel = '';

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
    if (total > MAX_BODY_BYTES) throw new Error('BODY_TOO_LARGE');
    chunks.push(ch);
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  return raw ? JSON.parse(raw) : {};
}

function clientIpHash(req) {
  const h = (req && req.headers) || {};
  const ip = String(h['x-forwarded-for'] || h['x-real-ip'] || '').split(',')[0].trim() || 'local';
  return createHash('sha256').update(ip).digest('hex').slice(0, 16);
}

const memHits = new Map();
async function rateLimited(req) {
  const key = 'hhauz:rl:contract:' + clientIpHash(req);
  try {
    const n = await incrCounter(key, RATE_WINDOW_S);
    return n > RATE_MAX;
  } catch (e) {
    /* 저장소가 없거나 잠깐 막혀도 기능이 죽지 않게 — 인스턴스 메모리로 센다. */
    const now = Date.now();
    const row = memHits.get(key);
    if (!row || row.resetAt < now) { memHits.set(key, { count: 1, resetAt: now + RATE_WINDOW_S * 1000 }); return false; }
    row.count += 1;
    return row.count > RATE_MAX;
  }
}

function geminiBase() {
  return String(process.env.GEMINI_API_BASE || 'https://generativelanguage.googleapis.com/v1beta').replace(/\/+$/, '');
}
/* v37.8 — 2026-12-04 밤 실측: gemini-3.8-flash 는 수요 폭주로 503 이거나 18초를 넘겨 답을 주지 않았고,
   gemini-3.6-flash 가 thinkingLevel medium 으로 7쪽 견적서를 13~14초에 정확히 읽었다.
   그래서 기본 모델을 3.6-flash 로 바꾼다(3.8-flash 은 뒷순서, GEMINI_MODEL 로 바꿀 수 있다). */
function geminiModel() {
  const m = String(process.env.GEMINI_MODEL || '').trim();
  return m || 'gemini-3.6-flash';
}
function fallbackModel() {
  const m = String(process.env.GEMINI_MODEL_FALLBACK || '').trim();
  return m || 'gemini-2.5-flash';
}

/* 계약서 인식 함수는 vercel.json 에서 maxDuration 60초 (Vercel Hobby 한도 300초 안).
   예산 45초를 넘기면 남은 시간 안에서 다음 모델로 넘어가고, 마지막엔 글자 인식으로 내려앉는다. */
function timeBudgetMs() {
  const v = Number(process.env.CONTRACT_TIME_BUDGET_MS || 0);
  return v > 3000 ? Math.min(v, 55000) : 45000;
}function budgetFor(deadline, capMs, reserveMs) {
  return Math.min(capMs, Math.max(0, deadline - Date.now() - reserveMs));
}

/* v37.8 — 계약금·착수금이 같이 적힌 표와 앞뒤 페이지 일정 연결은 추론이 필요해
   3 계열을 thinkingLevel medium 으로 올렸다(v37.5~37.7 은 low). 함수 한도 60초·예산 45초 안에서
   모델별 상한을 넉넉히 주고, 실제 응답시간은 attempts[].ms 로 남긴다. 2.5 계열은 thinkingBudget 0. */
function thinkingConfig(model) {
  const m = String(model || '').toLowerCase();
  if (!m) return null;
  if (/gemini-2\.5-/.test(m)) return { thinkingBudget: 0 };
  if (/gemini-\d/.test(m)) return { thinkingLevel: 'medium' };
  return null;
}

/* 모델 목록에서 자동으로 골라낼 때 피해야 하는 이름(이미지·음성·TTS 등) */
const MODEL_SKIP = /(tts|image|live|audio|native|embedding|embed|transcribe|robotics|veo|imagen|gemma|learnlm|computer-use|thinking)/i;

function maskKey(key) {
  const k = String(key || '');
  if (k.length < 8) return '••••';
  return k.slice(0, 4) + '••••••••' + k.slice(-4);
}

async function geminiKey() {
  const env = String(process.env.GEMINI_API_KEY || '').trim();
  if (env) return { key: env, source: 'env' };
  try {
    const stored = String((await readKey(KEY_NAME)) || '').trim();
    if (stored) return { key: stored, source: 'redis' };
  } catch (e) {}
  return { key: '', source: '' };
}

/* 파일 하나를 { type, base64 } 로 정리한다. */
function cleanFile(raw) {
  const o = (raw && typeof raw === 'object') ? raw : {};
  let data = typeof o.data === 'string' ? o.data.trim() : '';
  const m = data.match(/^data:([^;,]+);base64,(.*)$/);
  if (m) data = m[2];
  if (!data || !/^[A-Za-z0-9+/=\s]+$/.test(data)) return null;
  const type = String(o.type || (m ? m[1] : '')).trim().toLowerCase();
  if (TYPES.indexOf(type) < 0) return null;
  const base64 = data.replace(/\s/g, '');
  const bytes = Math.floor(base64.length * 3 / 4);
  if (bytes <= 0 || bytes > MAX_FILE_BYTES) return null;
  return {
    type,
    base64,
    bytes,
    name: String(o.name || '').replace(/[\u0000-\u001f]/g, '').slice(0, 90)
  };
}

/* ============================================================ Gemini 호출 */

const PROMPT = [
  '너는 한국 인테리어 공사 계약서·견적서를 읽는 도우미다.',
  '첨부한 문서(사진 또는 PDF)의 모든 페이지를 처음부터 끝까지 대조해 정산 일정만 정확히 뽑아 JSON 으로만 답한다. 설명 문장은 쓰지 않는다.',
  '',
  '규칙',
  '- 금액은 원 단위 정수(숫자)로 쓴다. 예: "일금 사천만 원정" → 40000000, "58,680,000원" → 58680000.',
  '- 날짜는 YYYY-MM-DD. 연도가 없으면 문서의 계약일(없으면 견적일) 연도를 쓴다. 날짜 칸이 없거나 "-"·"미정"이면 빈 문자열("")로 두고 절대 지어내지 않는다.',
  '- role 매핑은 표에 적힌 이름을 그대로 따른다.',
  '   · 가계약금·예약금·계약보증금 → preDeposit',
  '   · 계약금과 착수금(또는 선금·선수금)이 한 문서에 같이 나오면: 계약금 → preDeposit, 착수금·선금 → deposit. 두 항목을 하나로 합치거나 하나를 버리지 말고 각각 따로 넣는다.',
  '   · 착수금·선금·선수금·다운페이 → deposit',
  '   · 계약금만 있고 착수금·선금이 없으면 → deposit',
  '   · 중도금 → interim (round 에 1, 2, 3… 차수, 표기가 없으면 등장 순서대로)',
  '   · 잔금·잔액·준공금·완공금 → balance',
  '- 표의 "총금액·합계·총 계약금액·도급금액·공사금액" 행은 정산 항목이 아니라 contract_total 로 넣는다. "공급가액"·"부가세" 행도 항목이 아니다.',
  '- 부가세: 같은 표에 "부가세 포함" 금액과 "공급가액(부가세 미포함)" 금액이 나란히 있으면 총액과 각 항목 모두 부가세 포함 금액을 쓴다. 부가세 포함 열이 없으면 적힌 금액 그대로 쓴다.',
  '- 일정 연결: 문서 앞쪽(1쪽 계약 정보 표 등)에 계약일·계약 예정일, 착공일·착공 예정일, 준공일·준공 예정일·잔금일이 적혀 있고 뒤쪽 대금 표에는 "계약일에 계약금, 착공일에 착수금, 준공 후 잔금"처럼 문구만 적힌 경우가 많다. 앞뒤 페이지를 대조해',
  '   · 계약(예정)일 날짜 → 계약금·가계약금 항목의 date',
  '   · 착공(예정)일 날짜 → 착수금·선금 항목의 date',
  '   · 준공(예정)일·잔금일 날짜 → 잔금 항목의 date',
  '  로 넣는다. 날짜 칸이 "-"·공란이면 그 항목 date 는 "" 로 두고 다른 날짜를 대신 넣지 않는다. 찾은 일정 날짜는 milestones 에도 적는다.',
  '- 공사 항목별 내역(철거·설비·목공 등 시공 금액)은 정산 항목이 아니다. 정산·지급 표의 행만 items 에 넣는다.',
  '- 문서에 실제로 적힌 항목만 넣는다. 없는 항목·금액을 계산하거나 지어내지 않는다.',
  '- label 에는 표에 적힌 항목 이름을 그대로 쓴다(예: "계약금", "착수금", "중도금", "잔금").',
  '- confidence: high(표에 명확) / medium(추정) / low(비율·계산).',
  '- evidence: 그 금액·날짜가 적힌 원문을 짧게.',
  '- 부가세 포함/별도, 특약, 지급 조건은 notes 에 적는다.',
  '',
  '출력(JSON 만):',
  '{"contract_title":"","contract_date":"YYYY-MM-DD","contract_total":{"amount":0,"confidence":"high","evidence":""},',
  ' "milestones":{"contract":"YYYY-MM-DD","start":"YYYY-MM-DD","completion":"YYYY-MM-DD"},',
  ' "items":[{"role":"preDeposit|deposit|interim|balance","round":1,"label":"중도금","amount":0,"date":"YYYY-MM-DD","confidence":"high","evidence":"","note":""}],',
  ' "notes":[""]}'
].join('\n');

async function callGeminiOnce(model, key, files, timeoutMs, useThinking) {
  const parts = [{ text: PROMPT }];
  for (const f of files) {
    parts.push({ inline_data: { mime_type: f.type, data: f.base64 } });
  }
  const generationConfig = {
    temperature: 0, topP: 0.9, maxOutputTokens: 8192, responseMimeType: 'application/json'
  };
  /* thinking 토큰도 maxOutputTokens 에 포함되므로 JSON 이 잘리지 않게 넉넉히 둔다. */
  const think = useThinking ? thinkingConfig(model) : null;
  if (think) generationConfig.thinkingConfig = think;
  const body = { contents: [{ role: 'user', parts }], generationConfig };
  const wait = Math.max(800, Math.round(Number(timeoutMs) || 7000));
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), wait);
  try {
    const res = await fetch(geminiBase() + '/models/' + encodeURIComponent(model) + ':generateContent', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify(body),
      signal: ctrl.signal
    });
    const text = await res.text();
    let data = null;
    try { data = JSON.parse(text); } catch (e) {}
    if (!res.ok) {
      const msg = (data && data.error && (data.error.message || data.error.status)) || ('HTTP ' + res.status);
      return { ok: false, status: res.status, error: String(msg).slice(0, 200) };
    }
    const cand = data && Array.isArray(data.candidates) ? data.candidates[0] : null;
    const out = cand && cand.content && Array.isArray(cand.content.parts)
      ? cand.content.parts.map((p) => p.text || '').join('')
      : '';
    const finish = cand && cand.finishReason ? String(cand.finishReason) : '';
    if (!out.trim()) return { ok: false, status: 200, error: '빈 응답' + (finish ? (' (' + finish + ')') : '') };
    return { ok: true, text: out, finish };
  } catch (e) {
    const msg = e && e.name === 'AbortError' ? '시간 초과(' + Math.round(wait / 1000) + '초)' : String((e && e.message) || e);
    return { ok: false, status: 0, error: msg.slice(0, 200) };
  } finally {
    clearTimeout(timer);
  }
}

/* 한 모델 호출. thinking 설정을 모르는 모델이 400 을 내면 설정 없이 남은 시간 안에서 한 번 더. */
async function callGemini(model, key, files, timeoutMs) {
  const t0 = Date.now();
  const got = await callGeminiOnce(model, key, files, timeoutMs, true);
  if (got.ok || got.status !== 400 || !/think/i.test(String(got.error || ''))) return got;
  const left = Number(timeoutMs) - (Date.now() - t0) - 300;
  if (left < 1200) return got;
  return callGeminiOnce(model, key, files, left, false);
}

/* ============================================================ 모델 자동 탐색(v37.6) */

async function listModels(key, timeoutMs) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), Math.max(800, Math.round(timeoutMs || 2000)));
  try {
    const res = await fetch(geminiBase() + '/models?pageSize=200', {
      headers: { 'x-goog-api-key': key },
      signal: ctrl.signal
    });
    if (!res.ok) return [];
    const data = await res.json().catch(() => null);
    const rows = Array.isArray(data && data.models) ? data.models : [];
    return rows.map((m) => ({
      name: String((m && m.name) || '').replace(/^models\//, ''),
      methods: Array.isArray(m && m.supportedGenerationMethods) ? m.supportedGenerationMethods : []
    })).filter((m) => m.name && m.methods.indexOf('generateContent') >= 0);
  } catch (e) {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

/* 실패한 모델은 빼고, 살아 있는 flash 중 최신을 고른다(최대 limit 개). */
function pickFlashModels(models, tried, limit) {
  const seen = Array.isArray(tried) ? tried : [];
  const rows = (Array.isArray(models) ? models : []).filter((m) => m && m.name
    && /flash/i.test(m.name) && !MODEL_SKIP.test(m.name) && seen.indexOf(m.name) < 0);
  const score = (name) => {
    const v = String(name).match(/(\d+)(?:\.(\d+))?/);
    let s = v ? Number(v[1]) * 100 + Number(v[2] || 0) : 0;
    if (/lite/i.test(name)) s -= 5;
    if (/preview|exp/i.test(name)) s -= 8;
    return s;
  };
  rows.sort((a, b) => score(b.name) - score(a.name));
  return rows.slice(0, Math.max(1, Number(limit) || 1)).map((m) => m.name);
}

/* 키가 살아 있는지 가볍게 확인한다(모델 목록 1회). */
async function verifyKey(key) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 12000);
  try {
    const res = await fetch(geminiBase() + '/models', {
      headers: { 'x-goog-api-key': key },
      signal: ctrl.signal
    });
    if (res.ok) return { ok: true };
    let msg = 'HTTP ' + res.status;
    try {
      const d = await res.json();
      if (d && d.error && d.error.message) msg = String(d.error.message).slice(0, 160);
    } catch (e) {}
    return { ok: false, status: res.status, error: msg };
  } catch (e) {
    return { ok: false, status: 0, error: e && e.name === 'AbortError' ? '시간 초과' : String((e && e.message) || e).slice(0, 160) };
  } finally {
    clearTimeout(timer);
  }
}

/* ============================================================ 파싱 */

async function parseFiles(files, body) {
  const keyInfo = await geminiKey();
  const yearGuess = new Date().getFullYear();
  const deadline = Number(body && body.deadline) || (Date.now() + timeBudgetMs());

  /* PDF 글자층 — Gemini 가 없거나 실패했을 때의 폴백, 그리고 Gemini 결과 검증용 */
  let pdfText = '';
  let pdfPages = 0;
  for (const f of files) {
    if (f.type !== 'application/pdf') continue;
    const got = extractPdfText(Buffer.from(f.base64, 'base64'));
    if (got.text) { pdfText += (pdfText ? '\n\n' : '') + got.text; pdfPages += got.pages || 0; }
  }
  const typedText = typeof body.text === 'string' ? body.text.slice(0, 20000) : '';
  const text = (pdfText + (typedText ? (pdfText ? '\n\n' : '') + typedText : '')).trim();

  if (keyInfo.key) {
    /* v37.6 — 2026-12 실측: gemini-3.8-flash 는 수요 폭주로 503·무응답이 잦고,
       gemini-2.5-flash 는 신규 사용자에게 404(종료)다. 그래서 짧게 두드려 보고
       빠르게 다음 모델로 넘어간다. 한 번 성공한 모델은 이 인스턴스가 기억해 먼저 쓴다. */
    /* v37.8 — thinkingLevel medium 은 7쪽 표 문서에서 13~14초 걸린다. 1차 모델에 6초만 주면
       답을 받기 전에 끊겨 정확도 상향이 무효가 되므로 1·2순위에 24초를 주고,
       3.8-flash(오늘 밤 계속 503·무응답)는 짧게 두드려 보고 빨리 지나간다. 예산 45초 안에서 끝낸다. */
    const chain = [
      { model: lastGoodModel, cap: 24000 },
      { model: geminiModel(), cap: 24000 },
      { model: 'gemini-3.8-flash', cap: 12000 },
      { model: 'gemini-3.5-flash-lite', cap: 12000 },
      { model: fallbackModel(), cap: 8000 }
    ];
    const models = [];
    for (const step of chain) {
      if (step.model && models.filter((m) => m.model === step.model).length === 0) {
        models.push({ model: step.model, cap: step.cap });
      }
    }
    const tried = [];
    const attempts = [];
    let lastErr = '';
    let result = null;
    let keyBad = false;
    const readWith = (got, model) => {
      const r = normalizeGeminiResult(got.text, {
        engine: 'gemini',
        model,
        year: yearGuess,
        textChars: text.replace(/\s/g, '').length
      });
      if (got.finish === 'MAX_TOKENS') r.warnings.push('계약서가 길어 일부만 읽었어요. 필요한 금액을 확인해 주세요.');
      r.model = model;
      return r;
    };

    for (const step of models) {
      const model = step.model;
      const left = budgetFor(deadline, step.cap, 900);
      if (left < 1200) { if (!lastErr) lastErr = '시간이 모자라 AI 호출을 건너뛰었어요'; break; }
      tried.push(model);
      const tCall = Date.now();
      const got = await callGemini(model, keyInfo.key, files, left);
      attempts.push({ model, status: got.status || 0, ms: Date.now() - tCall, error: String(got.error || '').slice(0, 120) });
      if (got.ok) { result = readWith(got, model); lastGoodModel = model; break; }
      lastErr = got.error;
      /* 키가 잘못된 경우(400·401·403)는 다른 모델로 재시도해도 같다 */
      if (got.status === 400 || got.status === 401 || got.status === 403) { keyBad = true; break; }
    }

    /* 위 모델이 모두 404·종료·시간 초과면 모델 목록을 1회 받아 살아 있는 flash 로 한 번 더. */
    if (!result && !keyBad && budgetFor(deadline, 99999, 900) > 5000) {
      const list = await listModels(keyInfo.key, Math.min(3000, budgetFor(deadline, 99999, 4000)));
      const picks = pickFlashModels(list, tried, 2);
      for (const model of picks) {
        const left = budgetFor(deadline, 18000, 900);
        if (left < 1200) break;
        tried.push(model);
        const tCall = Date.now();
        const got = await callGemini(model, keyInfo.key, files, left);
        attempts.push({ model, status: got.status || 0, ms: Date.now() - tCall, error: String(got.error || '').slice(0, 120), discovered: true });
        if (got.ok) { result = readWith(got, model); lastGoodModel = model; result.discovered = true; break; }
        lastErr = got.error;
      }
    }

    if (result) {
      result.keyConfigured = true;
      result.keySource = keyInfo.source;
      result.modelsTried = tried;
      result.attempts = attempts;
      return result;
    }

    const local = parseContractText(text, {});
    local.engine = 'local';
    local.keyConfigured = true;
    local.keySource = keyInfo.source;
    local.geminiError = lastErr;
    local.modelsTried = tried;
    local.attempts = attempts;
    local.warnings.unshift('AI 인식이 지금 되지 않아 글자만으로 읽었어요(' + lastErr + '). 미리보기에서 확인해 주세요.');
    return local;
  }

  const local = parseContractText(text, {});
  local.keyConfigured = false;
  local.keySource = '';
  local.engine = 'local';
  return local;
}

/* ============================================================ handler */

export default async function handler(req, res) {
  const deadline = Date.now() + timeBudgetMs();
  try {
    await prepareAuth();
    const token = bearer(req);
    if (!token || !verifyAdminToken(token)) {
      return send(res, 401, { ok: false, error: '관리자만 계약서 자동 입력을 쓸 수 있어요. 다시 로그인해 주세요.' });
    }

    if (req.method === 'GET') {
      const k = await geminiKey();
      return send(res, 200, {
        ok: true,
        configured: !!k.key,
        source: k.source,
        masked: k.key ? maskKey(k.key) : '',
        model: geminiModel(),
        keyGuide: 'aistudio.google.com/apikey 에서 무료 키를 받아 붙여넣으면 표·손글씨 계약서도 읽습니다.'
      });
    }
    if (req.method !== 'POST') return send(res, 405, { ok: false, error: '지원하지 않는 요청입니다.' });

    if (await rateLimited(req)) {
      return send(res, 429, { ok: false, error: '계약서 인식을 너무 많이 시도했어요. 잠시 후 다시 해 주세요.' });
    }

    let body = {};
    try {
      body = await readJson(req);
    } catch (e) {
      const tooBig = String(e && e.message) === 'BODY_TOO_LARGE';
      return send(res, tooBig ? 413 : 400, {
        ok: false,
        error: tooBig ? '계약서 파일이 너무 커요. 사진은 자동으로 줄이고, PDF는 4MB까지 올릴 수 있어요.' : '요청을 읽지 못했어요.'
      });
    }
    const action = String((body && body.action) || 'parse');

    if (action === 'save-key') {
      const key = String(body.key || '').trim();
      if (!KEY_RE.test(key)) {
        return send(res, 400, { ok: false, error: '키 모양이 올바르지 않아요. AI Studio 에서 복사한 키를 그대로 붙여넣어 주세요.' });
      }
      const check = await verifyKey(key);
      if (!check.ok && check.status && check.status >= 400 && check.status < 500) {
        return send(res, 400, { ok: false, error: '이 키로는 AI 를 부를 수 없어요: ' + check.error });
      }
      await writeKey(KEY_NAME, key);
      try { await writeKey(KEY_SET_AT, new Date().toISOString()); } catch (e) {}
      return send(res, 200, {
        ok: true,
        configured: true,
        source: 'redis',
        masked: maskKey(key),
        verified: !!check.ok,
        warning: check.ok ? '' : '키를 저장했지만 지금은 확인하지 못했어요(네트워크). 첫 인식 때 다시 확인합니다.'
      });
    }

    if (action === 'clear-key') {
      await deleteKey(KEY_NAME);
      try { await deleteKey(KEY_SET_AT); } catch (e) {}
      const env = String(process.env.GEMINI_API_KEY || '').trim();
      return send(res, 200, {
        ok: true,
        configured: !!env,
        source: env ? 'env' : '',
        masked: env ? maskKey(env) : '',
        note: env ? '환경변수 GEMINI_API_KEY 가 남아 있어 계속 AI 로 읽습니다.' : ''
      });
    }

    if (action === 'check-key') {      const k = await geminiKey();
      if (!k.key) return send(res, 200, { ok: true, configured: false, alive: false });
      const check = await verifyKey(k.key);
      return send(res, 200, {
        ok: true,
        configured: true,
        source: k.source,
        masked: maskKey(k.key),
        alive: !!check.ok,
        error: check.ok ? '' : check.error
      });
    }

    /* ---- parse ---- */
    const rawList = Array.isArray(body.files) ? body.files.slice(0, MAX_FILES) : [];
    const files = [];
    for (const raw of rawList) {
      const f = cleanFile(raw);
      if (!f) return send(res, 400, {
        ok: false,
        error: '사진(JPG·PNG·WEBP)과 PDF만 읽을 수 있어요. 파일당 4MB까지입니다.'
      });
      files.push(f);
    }
    const typedText = typeof body.text === 'string' ? body.text.trim() : '';
    if (!files.length && !typedText) {
      return send(res, 400, { ok: false, error: '계약서 파일을 먼저 골라 주세요.' });
    }
    const totalBytes = files.reduce((a, b) => a + b.bytes, 0);
    if (totalBytes > MAX_TOTAL_BYTES) {
      return send(res, 413, { ok: false, error: '한 번에 읽는 계약서가 너무 커요. 파일 수를 줄이거나 사진으로 올려 주세요.' });
    }

    const result = await parseFiles(files, { text: typedText, deadline });
    result.engine = result.engine || 'local';
    result.files = files.length;
    if (!result.textChars && files.length && !typedText) result.textChars = 0;
    if (result.needsKey === undefined) result.needsKey = !result.keyConfigured;
    return send(res, 200, result);
  } catch (e) {
    return send(res, 500, { ok: false, error: '계약서를 읽지 못했어요: ' + String((e && e.message) || e).slice(0, 160) });
  }
}

/* 테스트가 결과 모양을 확인할 수 있게 내보낸다(서버 동작에는 영향 없음). */
export { assemble };

/* 테스트용 — 마지막 성공 모델 기억을 지운다. */
export function __resetModelMemory() { lastGoodModel = ''; }
