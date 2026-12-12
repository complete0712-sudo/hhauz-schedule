// SAMDO BOOTING ENGINE — 서버 API (Vercel Serverless Function 1개)
//
// Vercel Hobby 의 서버 함수 개수 한도(12개)를 넘지 않도록 **함수 하나**로 만들고,
// vercel.json rewrite 가 REST 경로를 이 함수로 모은다.
//   /api/samdo/jobs            → /api/samdo?__p=jobs
//   /api/samdo/jobs/{id}/run   → /api/samdo?__p=jobs/{id}/run
//   `?__p=` 가 없으면 기존처럼 `?action=` 으로도 부를 수 있다.
//
// 경로
//   GET    /api/samdo/status                  모듈 상태(켜짐·키 설정 여부·엔진 버전)
//   GET    /api/samdo/engines                 사용 가능한 엔진 버전
//   POST   /api/samdo/engines/{v}/activate    엔진 버전 활성화(관리자)
//   GET    /api/samdo/config                  설정 읽기
//   POST   /api/samdo/config                  설정 저장(관리자)
//   GET    /api/samdo/stats?ym=YYYY-MM        월별 사용량·비용
//   POST   /api/samdo/upload                  원본 이미지 등록(MIME + 매직바이트 + 크기 검증)
//   GET    /api/samdo/files?id=&job=&download=1   원본·결과 이미지(관리자, 작업 소유 확인)
//   GET    /api/samdo/jobs?siteId=&status=&from=&to=   작업 목록
//   POST   /api/samdo/jobs                    작업 생성(중복 요청 방지 키)
//   GET    /api/samdo/jobs/{id}               작업 상태
//   DELETE /api/samdo/jobs/{id}               작업과 파일 삭제
//   POST   /api/samdo/jobs/{id}/run           이미지 생성 실행(무거운 호출)
//   POST   /api/samdo/jobs/{id}/review        결과 검수 실행(AI 시각 평가)
//   POST   /api/samdo/jobs/{id}/retry         원본 기준 재작업(재시도 횟수 제한)
//   POST   /api/samdo/jobs/{id}/cancel        실행 중 작업 취소
//   POST   /api/samdo/jobs/{id}/save          현장 이력에 저장 표시
//
// 원칙: 실패를 성공으로 표시하지 않는다. 검수하지 못했으면 verdict='unavailable' 로 남긴다.
//       이미지 모델이 구조를 100% 보존한다고 주장하지 않는다(review.disclaimer 를 함께 내려보낸다).

import {
  prepareAuth, verifyAdminToken
} from '../lib/auth.js';
import { readStateSnapshot, readFile as readStoreFile } from '../lib/store.js';
import {
  engineVersions, engineOf, defaultEngineVersion, taskTypes, taskLabelOf, isTaskType,
  buildPrompt, buildReviewPrompt, normalizeReview, costFromUsage, estimateCost,
  sniffImage, imageSize
} from '../lib/samdo/engine.js';
import {
  readConfig, writeConfig, readJob, writeJob, updateJob, deleteJobRecord, newJobId, newFileId, cleanId,
  indexPut, indexRemove, indexQuery, indexAll, findByIdempotency, countToday,
  readStats, bumpStats, ymNow,
  readSamdoFile, writeSamdoFile, deleteSamdoFile, summaryOf, configDefaults
} from '../lib/samdo/store.js';
import {
  providerStatus, resolveProviders, openaiEdit, geminiEdit, openaiReview, geminiReview
} from '../lib/samdo/providers.js';
/* v40.79 — 대표님 PC 의 ComfyUI 엔진(대표님 #42561 · #42405 · #42479 · #42494).
   v40.81 — 대표님 v3 패키지 그대로: OneFormer 영역 인식 + 영역별 IP-Adapter + Tile 2차 · 모드(구조/실사). */
import {
  COMFY_MODELS, normalizeUrl, presetOf, testConnection, buildWorkflow, buildComfyPrompt,
  uploadImage, submitPrompt, getHistory, pickOutputImage, historyState, fetchView, describeRun,
  MODES, MODE_LABELS, DEFAULT_MODE, REGIONS, regionOfMaterial,
  buildEngineWorkflow, pickEngine, ENGINE_LABELS, QWEN_MODELS, findPcStyleRef,
  /* v40.85 — 다른 각도로 보기 · 조명색/밝기 · 천장 다운라이트 */
  normalizeViewLight, VIEW_ANGLES,
  /* v40.87 — 영역 % 수집 · 적용값 요약 · 스케일 추정(반경 환산) */
  collectRegionCoverage, regionCoverageLine, viewLightLine, downlightRadiusForScale,
  /* v40.88 — 기존 조명 추정 적용 · 원본 톤 맞춤 · SAM 탐지 */
  adjustLightForTone, lightEstimateHint, probeSam, probePro, DIRECTION_KO,
  /* v41.1 — 구조 자동 감지(판정·단계 상승) · 성능 기록 · 합성 검사 보고 수집 */
  structureVerdict, nextStructureStep, STRUCTURE_MIN_SCORE,
  getSystemStats, perfRecord, collectGuardReports, guardReportsLine
} from '../lib/samdo/comfyui.js';
/* v40.83 — 공간 사진 자동 인식(시점 · 남길 물체 · 지울 도면 표시) */
import { analyzeScene, sceneForSdxl, sceneLine, daylightNoteOf } from '../lib/samdo/scene.js';

/* Vercel 요청 본문 한도(4.5MB) 안에서 이미지 base64 를 받는다. */
const MAX_BODY = 4 * 1024 * 1024;
const TERMINAL = ['completed', 'failed', 'cancelled'];
const RUNNING = ['analyzing', 'preparing', 'generating', 'saving'];
const STALE_MS = 150 * 1000;      /* 함수가 중간에 끊긴 작업을 실패로 확정하는 시간 */
const REVIEW_STALE_MS = 240 * 1000;
const GEN_TIMEOUT_MS = 44000;
const REVIEW_TIMEOUT_MS = 30000;
/* ComfyUI 는 /prompt 를 받은 뒤 대표님 PC 가 그린다 — 초고화질은 수 분 걸린다.
   함수는 prompt_id 만 돌려주고 프론트가 /comfy_status 로 폴링하므로 Vercel 10초/60초 한도에 걸리지 않는다. */
const COMFY_PENDING_MS = 15 * 60 * 1000;
const COMFY_UPLOAD_TIMEOUT_MS = 20000;

const FIELD_MAX = { space: 60, materials: 400, brand: 80, color: 120, targets: 300, keepOut: 300, lighting: 200, extra: 600 };

function sendJson(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
  res.end(JSON.stringify(body));
}

function bearer(req) {
  var h = req.headers['authorization'] || '';
  return (typeof h === 'string' && h.slice(0, 7).toLowerCase() === 'bearer ') ? h.slice(7).trim() : '';
}

function q(req, key) {
  var v = (req.query || {})[key];
  return Array.isArray(v) ? v[0] : v;
}

async function readJsonBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') return JSON.parse(req.body);
  var chunks = [];
  var total = 0;
  for await (var ch of req) {
    total += ch.length;
    if (total > MAX_BODY) { var e = new Error('BODY_TOO_LARGE'); e.code = 'BODY_TOO_LARGE'; throw e; }
    chunks.push(ch);
  }
  var raw = Buffer.concat(chunks).toString('utf8');
  return raw ? JSON.parse(raw) : {};
}

/* 요청 경로 — rewrite 로 들어온 `?__p=` 우선, 없으면 `?action=`, 그것도 없으면 빈 값. */
function pathOf(req) {
  var p = String(q(req, '__p') || q(req, 'action') || '').trim();
  var url = String(req.url || '');
  var m = url.match(/[?&]__p=([^&]*)/);
  if (!p && m) { try { p = decodeURIComponent(m[1]); } catch (e) { p = m[1]; } }
  /* rewrite 없이 /api/samdo/jobs 로 직접 들어온 경우(로컬 테스트·직접 호출) */
  if (!p) {
    var clean = url.split('?')[0];
    var m2 = clean.match(/\/api\/samdo(?:\/(.*))?$/);
    if (m2 && m2[1]) { try { p = decodeURIComponent(m2[1]); } catch (e) { p = m2[1]; } }
  }
  return p.replace(/^\/+/, '').replace(/\/+$/, '');
}

function sanitizeFields(raw, taskType) {
  var o = (raw && typeof raw === 'object') ? raw : {};
  var out = {};
  Object.keys(FIELD_MAX).forEach(function (k) {
    var v = o[k];
    if (typeof v !== 'string') return;
    var t = v.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
    if (t) out[k] = t.slice(0, FIELD_MAX[k]);
  });
  return { fields: out, taskType: taskType };
}

/* 자재 사진 참조 정리 — 사진 id 주소 · http(s) 주소 · 작은 data URL 만 통과.
   ComfyUI 로 같이 올릴 것이라 개수·크기를 좁게 잡는다(본문 4MB 안). */
function cleanMaterialImages(raw) {
  var list = Array.isArray(raw) ? raw : [];
  var out = [];
  for (var i = 0; i < list.length && out.length < 6; i++) {
    var v = list[i];
    if (v && typeof v === 'object') v = v.url || v.src || v.image || '';
    var s = String(v == null ? '' : v).trim();
    if (!s) continue;
    if (/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(s)) {
      if (s.length <= 600000) out.push(s);
      continue;
    }
    if (/^https?:\/\/[^\s]{6,400}$/i.test(s) || /^\/api\/photo\?id=[0-9a-fA-F-]{8,64}$/.test(s)) out.push(s.slice(0, 400));
  }
  return out;
}

/* v40.81 — 자재 사진과 함께 오는 이름·분류·자리(영역 판별용). 사진 순서와 1:1 로 맞춰 둔다. */
function cleanMaterialMeta(raw) {
  var list = Array.isArray(raw) ? raw : [];
  var out = [];
  var cut = function (v, n) { return String(v == null ? '' : v).replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n); };
  for (var i = 0; i < list.length && out.length < 6; i++) {
    var m = list[i];
    if (!m || typeof m !== 'object') continue;
    var row = {
      title: cut(m.title || [m.brand, m.name || m.model].filter(Boolean).join(' '), 120),
      label: cut(m.label, 60),
      category: cut(m.categoryLabel || m.category, 60),
      region: REGIONS[m.region] ? String(m.region) : ''
    };
    if (!row.title && !row.label && !row.category) continue;
    if (!row.region) row.region = regionOfMaterial(row) || '';
    out.push(row);
  }
  return out;
}

/* 렌더링 모드 — 구조 우선(기본) / 실사 우선. 모르는 값은 기본으로 둔다. */
function cleanMode(v) {
  var s = String(v || '').trim();
  return MODES[s] ? s : DEFAULT_MODE;
}

/* v40.85 — 각도·조명 파라미터. 워크플로우 생성기와 같은 기본값·범위를 쓴다.
   v40.89 — 카메라 후처리(켬/끔 · 강도)도 같이 정리한다. */
function cleanViewLight(body) {
  var b = body || {};
  return normalizeViewLight({
    viewAngle: b.viewAngle, lightTempK: b.lightTempK,
    lightBrightness: b.lightBrightness, downlight: b.downlight,
    cameraFinish: b.cameraFinish, cameraFinishLevel: b.cameraFinishLevel,
    /* v41.12 — 조명 다시 입히기(Qwen 전용 · 기본 끔) */
    relight: b.relight === true
  });
}

/* v40.88 — 앱(브라우저)이 원본 사진에서 재어 보낸 기존 조명 추정 · 원본 톤 표본.
   범위 밖 값은 버리고, 없으면 null — 추정 없이 기존 동작 그대로 간다. */
function cleanLightEstimate(v) {
  var x = v && typeof v === 'object' ? v : null;
  if (!x) return null;
  var kelvin = Math.round(Number(x.kelvin));
  if (!Number.isFinite(kelvin) || kelvin < 2000 || kelvin > 9000) return null;
  var dir = ['left', 'right', 'top', 'bottom', 'even'].indexOf(String(x.direction || '')) >= 0 ? String(x.direction) : '';
  return { kelvin: kelvin, direction: dir };
}
function cleanToneSample(v) {
  var x = v && typeof v === 'object' ? v : null;
  if (!x) return null;
  var mean = Number(x.meanLuma);
  var contrast = Number(x.contrast);
  if (!Number.isFinite(mean) || mean <= 0 || mean > 1) return null;
  var kelvin = Math.round(Number(x.kelvin));
  return {
    meanLuma: mean,
    contrast: Number.isFinite(contrast) ? Math.min(1, Math.max(0, contrast)) : 0,
    kelvin: Number.isFinite(kelvin) && kelvin >= 2000 && kelvin <= 9000 ? kelvin : null
  };
}

/* 현장 존재 확인 — 공정표 상태(읽기 전용)에서 찾는다. 기존 데이터는 건드리지 않는다. */
async function findSite(siteId) {
  var snap = await readStateSnapshot();
  if (!snap || !snap.text) return null;
  var doc = null;
  try { doc = JSON.parse(snap.text); } catch (e) { return null; }
  var sites = doc && Array.isArray(doc.sites) ? doc.sites : [];
  for (var i = 0; i < sites.length; i++) {
    if (sites[i] && sites[i].id === siteId) return sites[i];
  }
  return null;
}

/* 끊긴 작업 정리 — 함수가 시간 한도에 잘려 응답을 못 남긴 경우 다음 조회에서 실패로 확정한다. */
async function settleStale(job) {
  if (!job) return job;
  var now = Date.now();
  var age = now - (Date.parse(job.updatedAt || job.createdAt || '') || now);
  /* ComfyUI 작업은 대표님 PC 가 그리는 시간이라 훨씬 길다 — 프론트 폴링 상태를 함수가 끊지 않는다. */
  var staleMs = (job.comfy && job.comfy.promptId) ? COMFY_PENDING_MS + 60000 : STALE_MS;
  if (RUNNING.indexOf(job.status) >= 0 && age > staleMs) {
    var r = await updateJob(job.id, function (j) {
      if (RUNNING.indexOf(j.status) < 0) return null;
      j.status = 'failed';
      j.errorCode = 'SAMDO_STALE';
      j.errorMessage = '서버 실행 한도 안에 끝나지 않아 중단되었습니다. 다시 시도해 주세요.';
      j.completedAt = new Date().toISOString();
      return j;
    });
    if (r && r.ok && r.job) { await indexPut(summaryOf(r.job)); await bumpStats(ymNow(), { failed: 1 }); return r.job; }
    return (r && r.job) || job;
  }
  if (job.status === 'reviewing' && age > REVIEW_STALE_MS) {
    var r2 = await updateJob(job.id, function (j) {
      if (j.status !== 'reviewing') return null;
      j.status = 'completed';
      j.reviewStatus = 'unavailable';
      j.review = j.review || { method: 'ai-visual', verdict: 'unavailable', scores: {} };
      j.review.verdict = 'unavailable';
      j.review.errorMessage = '검수 단계가 중간에 끊겨 AI 검수를 마치지 못했습니다. 결과 이미지는 저장되어 있습니다.';
      return j;
    });
    if (r2 && r2.ok && r2.job) { await indexPut(summaryOf(r2.job)); return r2.job; }
    return (r2 && r2.job) || job;
  }
  return job;
}

/* ============================================================ 핸들러 */

async function handleStatus(req, res, cfg) {
  var providers = await providerStatus();
  var stats = await readStats(ymNow());
  var today = await countToday();
  var idx = await indexAll();
  var running = idx.filter(function (j) { return j && RUNNING.indexOf(j.status) >= 0; }).length;
  var comfyUrl = normalizeUrl(cfg.comfyuiUrl || '');
  return sendJson(res, 200, {
    ok: true,
    enabled: !!cfg.enabled,
    engineVersion: cfg.engineVersion,
    engines: engineVersions(),
    providers: providers,
    /* v40.79 — ComfyUI 연결 화면에 필요한 값. 주소는 관리자 전용 응답으로만 나간다(비밀번호는 아니다). */
    imageProvider: cfg.imageProvider || 'auto',
    comfyui: {
      url: comfyUrl,
      configured: !!comfyUrl,
      models: Object.assign({}, COMFY_MODELS, (cfg.comfyModels && typeof cfg.comfyModels === 'object') ? cfg.comfyModels : {}),
      pendingMs: COMFY_PENDING_MS,
      /* v40.81 — 렌더링 방식(기본: 구조 우선)과 v3 그래프 안내 */
      mode: DEFAULT_MODE,
      modes: MODE_LABELS,
      workflow: 'v4',
      /* v40.83 */
      engine: cfg.comfyEngine || 'auto',
      engines: ENGINE_LABELS,
      qwenModels: QWEN_MODELS,
      sceneAnalysis: cfg.sceneAnalysis !== false,
      sceneReady: !!(providers.gemini || providers.openai)
    },
    engineReady: !!(providers.openai || providers.gemini || comfyUrl),
    reviewProvider: cfg.reviewProvider,
    settings: {
      size: cfg.size,
      quality: cfg.quality,
      autoRetryOnStructuralFail: !!cfg.autoRetryOnStructuralFail,
      maxRetries: cfg.maxRetries,
      dailyJobsLimit: cfg.dailyJobsLimit,
      monthlyCostLimitUsd: cfg.monthlyCostLimitUsd,
      maxSourceBytes: cfg.maxSourceBytes,
      allowClientShare: !!cfg.allowClientShare
    },
    today: { jobs: today, limit: cfg.dailyJobsLimit },
    month: { ym: stats.ym, jobs: stats.jobs, calls: stats.calls, costUsd: stats.costUsd, limitUsd: cfg.monthlyCostLimitUsd },
    running: running,
    keyReady: !!(providers.openai || providers.gemini),
    note: 'AI 검수는 시각 평가이며 실제 기하 측정이 아닙니다. 구조 보존을 100% 보장하지 않습니다.'
  });
}

async function handleEngines(req, res, cfg, rest, method, body) {
  var parts = rest.split('/').filter(Boolean); /* engines[/{v}/activate] */
  if (parts.length === 1) {
    return sendJson(res, 200, { ok: true, active: cfg.engineVersion, engines: engineVersions(), taskTypes: taskTypes(cfg.engineVersion) });
  }
  if (parts.length === 3 && parts[2] === 'activate') {
    if (method !== 'POST') return sendJson(res, 405, { ok: false, error: 'POST 로 불러 주세요.' });
    var v = parts[1];
    var known = engineVersions().some(function (e) { return e.version === v; });
    if (!known) return sendJson(res, 400, { ok: false, code: 'SAMDO_UNKNOWN_ENGINE', error: '없는 엔진 버전입니다.' });
    var next = await writeConfig(Object.assign({}, cfg, { engineVersion: v }), 'admin');
    return sendJson(res, 200, { ok: true, active: next.engineVersion, engines: engineVersions() });
  }
  return sendJson(res, 404, { ok: false, error: '없는 경로입니다.' });
}

function cleanConfigPatch(body, cfg) {
  var b = (body && typeof body === 'object') ? body : {};
  var engine = engineOf(cfg.engineVersion);
  var next = {};
  if (typeof b.enabled === 'boolean') next.enabled = b.enabled;
  if (typeof b.allowClientShare === 'boolean') next.allowClientShare = b.allowClientShare;
  if (typeof b.autoRetryOnStructuralFail === 'boolean') next.autoRetryOnStructuralFail = b.autoRetryOnStructuralFail;
  if (['auto', 'openai', 'gemini', 'comfyui'].indexOf(String(b.imageProvider)) >= 0) next.imageProvider = String(b.imageProvider);
  if (['auto', 'gemini', 'openai', 'off'].indexOf(String(b.reviewProvider)) >= 0) next.reviewProvider = String(b.reviewProvider);
  if (typeof b.imageModel === 'string') next.imageModel = b.imageModel.trim().slice(0, 80);
  /* v40.79 — ComfyUI 서버 주소(빈 값이면 지우기). http(s) 가 아니면 저장하지 않는다. */
  if (typeof b.comfyuiUrl === 'string') next.comfyuiUrl = normalizeUrl(b.comfyuiUrl);
  /* v40.83 — ComfyUI 엔진 선택(auto: Qwen 이 깔려 있으면 Qwen) · 사진 자동 인식 켜고 끄기 */
  if (['auto', 'sdxl', 'qwen'].indexOf(String(b.comfyEngine)) >= 0) next.comfyEngine = String(b.comfyEngine);
  if (typeof b.sceneAnalysis === 'boolean') next.sceneAnalysis = b.sceneAnalysis;
  if (b.comfyModels && typeof b.comfyModels === 'object') {
    var cm = {};
    Object.keys(COMFY_MODELS).forEach(function (k) {
      var v = b.comfyModels[k];
      if (typeof v !== 'string') return;
      var t = v.trim();
      if (t && /^[\w.가-힣][\w. 가-힣()\-]{0,79}$/.test(t)) cm[k] = t;
    });
    next.comfyModels = cm;
  }
  if (typeof b.reviewModel === 'string') next.reviewModel = b.reviewModel.trim().slice(0, 80);
  if (engine.allowedSizes.indexOf(String(b.size)) >= 0) next.size = String(b.size);
  if (engine.allowedQualities.indexOf(String(b.quality)) >= 0) next.quality = String(b.quality);
  var mr = Number(b.maxRetries);
  if (Number.isFinite(mr)) next.maxRetries = Math.max(0, Math.min(2, Math.round(mr)));
  var dl = Number(b.dailyJobsLimit);
  if (Number.isFinite(dl)) next.dailyJobsLimit = Math.max(1, Math.min(200, Math.round(dl)));
  var mc = Number(b.monthlyCostLimitUsd);
  if (Number.isFinite(mc)) next.monthlyCostLimitUsd = Math.max(0, Math.min(1000, Math.round(mc * 100) / 100));
  var eb = Number(b.maxSourceBytes);
  if (Number.isFinite(eb)) next.maxSourceBytes = Math.max(512 * 1024, Math.min(3 * 1024 * 1024, Math.round(eb)));
  return next;
}

async function handleConfig(req, res, cfg, method, body) {
  if (method === 'GET') {
    var providers = await providerStatus();
    return sendJson(res, 200, { ok: true, config: cfg, defaults: configDefaults(), providers: providers, engines: engineVersions() });
  }
  if (method !== 'POST') return sendJson(res, 405, { ok: false, error: 'Method Not Allowed' });
  var patch = cleanConfigPatch(body, cfg);
  var next = await writeConfig(Object.assign({}, cfg, patch), 'admin');
  return sendJson(res, 200, { ok: true, config: next });
}

/* ============================================================ ComfyUI 연결 · 상태 (v40.79) */

/*
 * `comfy_test` — 화면의 [연결 테스트] 버튼이 부른다.
 *   body.url 이 있으면 그 주소로, 없으면 저장된 주소로 실제 /system_stats · /object_info 를 찔러 본다.
 *   오프라인·모델 미설치도 정상 응답(200)으로 돌려준다 — 화면이 이유를 보여 줄 수 있어야 한다.
 */
async function handleComfyTest(req, res, body, cfg) {
  var b = (body && typeof body === 'object') ? body : {};
  var typed = String(b.url || q(req, 'url') || '').trim();
  var saved = normalizeUrl(cfg.comfyuiUrl || '');
  var url = normalizeUrl(typed || saved);
  if (!url) {
    return sendJson(res, 200, {
      ok: false, code: 'COMFY_NO_URL', online: false, saved: saved,
      message: 'ComfyUI 서버 주소를 먼저 넣어 주세요. 예: https://xxxx.trycloudflare.com'
    });
  }
  var models = Object.assign({}, COMFY_MODELS, (cfg.comfyModels && typeof cfg.comfyModels === 'object') ? cfg.comfyModels : {});
  var out = await testConnection(url, { models: models });
  return sendJson(res, 200, Object.assign({}, out, {
    checkedUrl: url,
    saved: saved,
    savedNow: !!saved && saved === url,
    provider: cfg.imageProvider || 'auto'
  }));
}

/*
 * `comfy_status` — /prompt 로 받은 prompt_id 의 진행을 본다.
 *   대기 → { state:'pending' } / 끝 → 결과 이미지를 받아 작업에 저장하고 state:'done'
 *   프론트가 2초 간격으로 부르므로 이 엔드는 짧게 끝난다(Vercel 시간 한도에 걸리지 않는다).
 */
async function handleComfyStatus(req, res, body, cfg) {
  var b = (body && typeof body === 'object') ? body : {};
  var jobId = cleanId(String(b.jobId || q(req, 'jobId') || ''));
  var job = jobId ? await readJob(jobId) : null;
  if (!job) return sendJson(res, 404, { ok: false, code: 'SAMDO_NOT_FOUND', error: '작업을 찾지 못했습니다.' });
  if (!job.comfy || !job.comfy.promptId) {
    return sendJson(res, 409, { ok: false, code: 'COMFY_NO_PROMPT', error: '이 작업은 ComfyUI 로 실행되지 않았습니다.' });
  }
  if (job.resultFileId) {
    return sendJson(res, 200, { ok: true, state: 'done', job: job, comfy: job.comfy });
  }
  if (job.status === 'cancelled') {
    return sendJson(res, 200, { ok: true, state: 'cancelled', job: job, comfy: job.comfy });
  }
  var promptId = String(b.promptId || q(req, 'promptId') || job.comfy.promptId);
  if (promptId !== job.comfy.promptId) {
    return sendJson(res, 400, { ok: false, code: 'COMFY_PROMPT_MISMATCH', error: '이 작업의 ComfyUI 요청 ID 가 아닙니다.' });
  }

  var h = await getHistory(job.comfy.url, promptId, 12000);
  if (!h.ok) {
    /* PC 가 잠깐 끊긴 경우 — 작업을 실패로 확정하지 않고 다시 보게 한다. */
    var age0 = Date.now() - (Date.parse(job.comfy.submittedAt || job.updatedAt || '') || Date.now());
    if (age0 > COMFY_PENDING_MS) {
      return failJob(job.id, res, 'COMFY_TIMEOUT', 'ComfyUI 가 ' + Math.round(COMFY_PENDING_MS / 60000) + '분 안에 결과를 내지 않았습니다. PC 의 ComfyUI 창과 모델을 확인해 주세요.');
    }
    return sendJson(res, 200, { ok: true, state: 'pending', warning: h.message, job: job, comfy: job.comfy });
  }

  var st = historyState(h.row);
  if (st === 'error') {
    var emsg = 'ComfyUI 실행 중 오류가 났습니다 — 모델 파일·VRAM·노드 설정을 확인해 주세요.';
    try {
      var msgs = ((h.row || {}).status || {}).messages || [];
      for (var i = 0; i < msgs.length; i++) {
        if (Array.isArray(msgs[i]) && msgs[i][0] === 'execution_error' && msgs[i][1] && msgs[i][1].exception_message) { emsg = String(msgs[i][1].exception_message).slice(0, 300); break; }
      }
    } catch (e) {}
    return failJob(job.id, res, 'COMFY_EXEC_ERROR', emsg);
  }
  if (st === 'empty') {
    return failJob(job.id, res, 'COMFY_EMPTY', 'ComfyUI 가 완료했다고 했지만 결과 이미지가 없습니다. SaveImage 노드를 확인해 주세요.');
  }
  if (st !== 'done') {
    var age = Date.now() - (Date.parse(job.comfy.submittedAt || job.updatedAt || '') || Date.now());
    if (age > COMFY_PENDING_MS) {
      return failJob(job.id, res, 'COMFY_TIMEOUT', 'ComfyUI 가 ' + Math.round(COMFY_PENDING_MS / 60000) + '분 안에 결과를 내지 않았습니다. PC 의 ComfyUI 창과 모델을 확인해 주세요.');
    }
    return sendJson(res, 200, { ok: true, state: 'pending', job: job, comfy: job.comfy, queued: (h.row || {}).status || null });
  }

  /* 결과 이미지 내려받기 → SAMDO 파일로 저장 → 검수 단계로. */
  var img = pickOutputImage(h.row);
  var view = await fetchView(job.comfy.url, img, 25000);
  if (!view.ok) {
    return sendJson(res, 200, { ok: true, state: 'pending', warning: view.message, job: job, comfy: job.comfy });
  }
  var outBuf = Buffer.from(view.base64, 'base64');
  var resultId = newFileId();
  try {
    await writeSamdoFile(resultId, view.base64, view.mime || 'image/png');
  } catch (e) {
    return failJob(job.id, res, 'SAMDO_SAVE_FAILED', '결과 이미지를 저장하지 못했습니다. 저장소 상태를 확인해 주세요.');
  }
  /* v40.87 — 영역 %: 히스토리 출력에서 영역 마스크 노드의 coverage 를 모은다. 실패해도 완료는 진행한다. */
  var coverage = [];
  var coverageLine = '';
  try {
    coverage = collectRegionCoverage(h.row, job.comfy.regionMaskNodes);
    coverageLine = regionCoverageLine(coverage);
  } catch (e) { coverage = []; coverageLine = ''; }
  /* v41.1 — 합성 검사 보고: 영역별 마스크 밖 변화량·자재 색 거리·폴백 여부. 실패해도 완료는 진행한다. */
  var guardReports = [];
  var guardLine = '';
  try {
    guardReports = collectGuardReports(h.row, job.comfy.guardNodes);
    guardLine = guardReportsLine(guardReports);
  } catch (e) { guardReports = []; guardLine = ''; }
  /* v41.1 — 성능 기록: 제출→완료 소요 시간 + 완료 시점 VRAM 스냅샷. 조회 실패해도 완료는 진행한다. */
  var perf = null;
  try {
    var statsNow = await getSystemStats(job.comfy.url, 6000);
    perf = perfRecord({ submittedAt: job.comfy.submittedAt, finishedAt: new Date().toISOString(), quality: job.quality, stats: statsNow });
  } catch (e) { perf = null; }
  var saved2 = await updateJob(job.id, function (j) {
    if (j.status === 'cancelled') return null;
    if (j.resultFileId) return null;
    j.attempts = (j.attempts || []).concat([{
      n: (j.attempts || []).length + 1,
      at: new Date().toISOString(),
      provider: 'comfyui',
      model: 'sdxl-v3+' + (j.comfy && j.comfy.preset ? j.comfy.preset + '-' : '') + 'controlnet-union-depth+canny+tile'
        + '+4x-upscale' + (j.comfy && j.comfy.materialImages ? '+ipadapter-areas' : '')
        + (j.comfy && j.comfy.mode ? '-' + j.comfy.mode : ''),
      size: (j.comfy && j.comfy.output) ? (j.comfy.output.width + 'x' + j.comfy.output.height)
        : ((j.comfy && j.comfy.size) ? (j.comfy.size.width + 'x' + j.comfy.size.height) : ''),
      quality: j.quality,
      ms: Date.now() - (Date.parse((j.comfy && j.comfy.submittedAt) || j.updatedAt || '') || Date.now()),
      ok: true, errorCode: '', errorMessage: '', costUsd: 0, costBasis: 'local'
    }]);
    j.resultFileId = resultId;
    j.resultMime = view.mime || 'image/png';
    j.resultBytes = outBuf.length;
    j.resultWidth = null;
    j.resultHeight = null;
    /* v40.87 — 영역 % */
    if (j.comfy) { j.comfy.coverage = coverage; j.comfy.coverageLine = coverageLine; }
    /* v41.1 — 합성 검사 보고 · 성능 기록 */
    if (j.comfy) { j.comfy.guardReports = guardReports; j.comfy.guardLine = guardLine; if (perf) j.comfy.perf = perf; }
    j.comfy.finishedAt = new Date().toISOString();
    j.comfy.output = img;
    j.status = 'reviewing';
    j.reviewStatus = 'pending';
    return j;
  });
  if (!saved2.ok) {
    await deleteSamdoFile(resultId);
    return sendJson(res, 409, { ok: false, code: 'SAMDO_CANCELLED', error: '취소된 작업입니다.' });
  }
  await indexPut(summaryOf(saved2.job));
  await bumpStats(ymNow(), { calls: 1, model: 'comfyui-sdxl', siteId: job.projectId });
  return sendJson(res, 200, { ok: true, state: 'done', job: saved2.job, comfy: saved2.job.comfy });
}

/*
 * `comfy_structure` — v41.1 구조 자동 감지 (POST /api/samdo/jobs/{id}/structure, body { score }).
 * 브라우저가 잰 구조 일치율(원본↔결과 Sobel 엣지 겹침 — 서버는 JPEG 디코딩을 하지 않아
 * 브라우저 측정값을 쓴다)을 기록하고, 기준 미달이면 구조 강도를 한 단계 올려 자동 1회 재제출한다.
 *   · 재시도는 정확히 1회 — 재시도 결과의 보고는 afterScore 로 기록만 한다.
 *   · 재시도 후에도 미달이면 경고를 남기고 결과는 그대로 돌려준다(사용자 판단).
 *   · Qwen 엔진은 구조를 거는 ControlNet 이 없어 경고만 기록한다.
 */
async function handleComfyStructure(req, res, id, body, cfg, providers) {
  var b = (body && typeof body === 'object') ? body : {};
  var jobId = cleanId(String(id || b.jobId || q(req, 'jobId') || ''));
  var job = jobId ? await readJob(jobId) : null;
  if (!job) return sendJson(res, 404, { ok: false, code: 'SAMDO_NOT_FOUND', error: '작업을 찾지 못했습니다.' });
  var score = Number(b.score);
  if (!Number.isFinite(score) || score < 0 || score > 100) {
    return sendJson(res, 400, { ok: false, code: 'COMFY_BAD_SCORE', error: '구조 일치율 값이 올바르지 않습니다.' });
  }
  if (!job.comfy || !job.comfy.promptId || !job.resultFileId) {
    return sendJson(res, 409, { ok: false, code: 'COMFY_NO_RESULT', error: '구조 검수를 할 ComfyUI 결과가 없습니다.' });
  }
  var c = job.comfy;
  var verdict = structureVerdict(score);
  var awaitingAfter = !!(c.structureRetry && c.structureRetry.pendingResult);

  /* 이미 이 결과로 판정이 끝났으면 그대로 — 브라우저가 다시 불러도 재시도는 없다(멱등). */
  if (c.structure && c.structure.resultId === job.resultFileId && !awaitingAfter) {
    return sendJson(res, 200, { ok: true, retry: false, structure: c.structure, job: job });
  }

  async function recordOnly(structure) {
    var r = await updateJob(job.id, function (j) {
      if (!j.comfy) return null;
      j.comfy.structure = structure;
      return j;
    });
    var jj = (r && r.job) || job;
    return sendJson(res, 200, { ok: true, retry: false, warning: !!structure.warning, structure: structure, job: jj });
  }

  /* 재시도 결과에 대한 보고 — 전후 일치율을 나란히 남기고 여기서 끝낸다. */
  if (awaitingAfter) {
    var after = await updateJob(job.id, function (j) {
      if (!j.comfy) return null;
      var s = j.comfy.structure || {};
      s.afterScore = verdict.score;
      s.resultId = j.resultFileId;
      s.checkedAt = new Date().toISOString();
      s.warning = verdict.pass ? '' : '구조 변경 의심 — 구조 강도를 올려 다시 그렸지만 일치율이 기준(' + STRUCTURE_MIN_SCORE + '%)에 못 미쳤습니다';
      j.comfy.structure = s;
      if (j.comfy.structureRetry) j.comfy.structureRetry.pendingResult = false;
      return j;
    });
    var ajob = (after && after.job) || job;
    return sendJson(res, 200, { ok: true, retry: false, warning: !verdict.pass, structure: ajob.comfy ? ajob.comfy.structure : null, job: ajob });
  }

  var first = {
    score: verdict.score, threshold: STRUCTURE_MIN_SCORE,
    resultId: job.resultFileId, checkedAt: new Date().toISOString(), warning: ''
  };
  if (verdict.pass) return recordOnly(first);

  /* 기준 미달 — 올릴 단계가 있고 ComfyUI 로 다시 돌릴 수 있을 때만 재시도한다. */
  var step = c.engine === 'sdxl' ? nextStructureStep(c.mode, c.structureBoost) : null;
  var canRun = !!(providers.image && providers.image.provider === 'comfyui');
  if (!step || !canRun) {
    first.warning = '구조 변경 의심 — 일치율 ' + verdict.score + '% (기준 ' + STRUCTURE_MIN_SCORE + '%)';
    return recordOnly(first);
  }
  var src = await readSamdoFile(job.sourceFileId);
  if (!src || !src.base64) {
    first.warning = '구조 변경 의심 — 일치율 ' + verdict.score + '% · 원본을 다시 읽지 못해 자동 재시도를 하지 못했습니다';
    return recordOnly(first);
  }
  var srcBuf = Buffer.from(src.base64, 'base64');
  var srcType = sniffImage(srcBuf) || src.type || 'image/png';
  var jobForSubmit = Object.assign({}, job, { mode: step.mode, structureBoost: step.boosted });
  var sub = await comfySubmit(jobForSubmit, providers, { base64: src.base64, type: srcType });
  if (!sub.ok) {
    first.warning = '구조 변경 의심 — 일치율 ' + verdict.score + '% · 자동 재시도 제출 실패(' + (sub.code || 'COMFY_FAILED') + ')';
    return recordOnly(first);
  }
  var oldResultId = job.resultFileId;
  var retried = await updateJob(job.id, function (j) {
    if (j.status === 'cancelled') return null;
    j.comfy = comfyRecord(sub, j, providers.image.url);
    j.comfy.structure = {
      score: verdict.score, beforeScore: verdict.score, threshold: STRUCTURE_MIN_SCORE,
      retried: true, checkedAt: new Date().toISOString(),
      warning: '구조 변경 의심 — 구조 강도를 올려 다시 렌더링 중입니다'
    };
    j.comfy.structureRetry = { fromScore: verdict.score, mode: step.mode, boosted: step.boosted, pendingResult: true, at: new Date().toISOString() };
    if (sub.scene) j.scene = sub.scene;
    j.resultFileId = '';
    j.resultMime = '';
    j.resultBytes = 0;
    j.resultWidth = null;
    j.resultHeight = null;
    j.status = 'generating';
    j.reviewStatus = '';
    return j;
  });
  if (!retried.ok || !retried.job) {
    return sendJson(res, 409, { ok: false, code: 'SAMDO_CANCELLED', error: '취소된 작업입니다.' });
  }
  if (oldResultId) { try { await deleteSamdoFile(oldResultId); } catch (e) {} }
  await indexPut(summaryOf(retried.job));
  await bumpStats(ymNow(), { calls: 1, model: 'comfyui-sdxl', siteId: job.projectId });
  return sendJson(res, 200, { ok: true, retry: true, structure: retried.job.comfy.structure, job: retried.job, comfy: retried.job.comfy });
}

/* 자재 사진 참조(사진 id · 공개 주소 · data URL) → 실제 바이트. 못 읽으면 null(그 자재는 건너뜀). */
async function imageRefBytes(ref) {
  var s = String(ref == null ? '' : ref).trim();
  if (!s) return null;
  var m = s.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/);
  if (m) {
    var buf = Buffer.from(m[2], 'base64');
    if (!buf.length || buf.length > 3 * 1024 * 1024) return null;
    return { base64: m[2], mime: m[1] };
  }
  var pid = (s.match(/\/api\/photo\?id=([0-9a-fA-F-]{8,64})/) || [])[1];
  if (pid) {
    var got = await readStoreFile('photo', pid);
    if (got && got.base64) return { base64: got.base64, mime: got.type || 'image/png' };
    return null;
  }
  if (/^https?:\/\//i.test(s)) {
    try {
      var ctl = new AbortController();
      var timer = setTimeout(function () { try { ctl.abort(); } catch (e) {} }, 8000);
      var res = await fetch(s, { signal: ctl.signal });
      clearTimeout(timer);
      if (!res.ok) return null;
      var b2 = Buffer.from(await res.arrayBuffer());
      if (!b2.length || b2.length > 3 * 1024 * 1024) return null;
      var type = String(res.headers.get('content-type') || 'image/png');
      return { base64: b2.toString('base64'), mime: /^image\//.test(type) ? type : 'image/png' };
    } catch (e) { return null; }
  }
  return null;
}

function extOf(mime) {
  var t = String(mime || '');
  if (t.indexOf('jpeg') >= 0) return 'jpg';
  if (t.indexOf('webp') >= 0) return 'webp';
  return 'png';
}

/*
 * 원본 사진 + 자재 사진 업로드 → v3 워크플로우 → /prompt.
 *   v40.81 — 공간에 고른 자재를 **모두**(최대 6장) 올리고, 각 자재의 영역(바닥·벽·가구·상판…)을 정해
 *   IP-Adapter Advanced 의 attn_mask 로 자기 영역에만 입힌다.
 * 돌려주는 것 — prompt_id(성공) · 어느 단계에서 막혔는지(실패) · info.materials(화면 표시용).
 */
async function comfySubmit(job, providers, src) {
  var url = providers.image.url;
  var models = providers.image.models || {};
  var up = await uploadImage(url, 'ohau-' + job.id + '-source.' + extOf(src.type), src.base64, src.type, COMFY_UPLOAD_TIMEOUT_MS);
  if (!up.ok) return { ok: false, stage: 'source', code: up.code || 'COMFY_UPLOAD', message: up.message };

  var meta = Array.isArray(job.materialMeta) ? job.materialMeta : [];
  var refs = Array.isArray(job.materialImages) ? job.materialImages.slice(0, 6) : [];
  var pairs = [];
  for (var i = 0; i < refs.length && pairs.length < 6; i++) {
    var got = await imageRefBytes(refs[i]);
    if (!got) continue;
    var mu = await uploadImage(url, 'ohau-' + job.id + '-mat' + (pairs.length + 1) + '.' + extOf(got.mime), got.base64, got.mime, COMFY_UPLOAD_TIMEOUT_MS);
    if (!mu.ok) continue;
    pairs.push({ name: mu.name, m: meta[i] || {} });
  }

  /* v40.83 — 공간 사진 자동 인식. 같은 작업을 다시 돌리면 앞서 분석한 값을 쓴다. 실패해도 계속한다. */
  var scene = job.scene && job.scene.v ? job.scene : null;
  var sceneNote = '';
  if (!scene && providers.sceneAnalysis !== false) {
    var an = await analyzeScene({ base64: src.base64, mime: src.type }, providers.keys || {}, { timeoutMs: 15000 });
    if (an.ok) scene = an.scene;
    else sceneNote = an.code || '';
  }

  /* v40.83 — 엔진 고르기(auto 는 PC 에 Qwen 이 깔려 있으면 Qwen). */
  var picked = await pickEngine(url, providers.image.engine || 'auto', {}, 8000);
  if (!picked.engine) return { ok: false, stage: 'engine', code: 'COMFY_ENGINE_MISSING', message: picked.why };

  /* 사진과 메타는 순서대로 온다 — 올라간 사진 순서에 메타를 하나씩 맞춰 영역을 정한다. */
  var materials = pairs.map(function (p) {
    var m = p.m || {};
    var region = m.region && REGIONS[m.region] ? m.region : regionOfMaterial(m);
    return { image: p.name, title: m.title || '', label: m.label || '', category: m.category || '', region: region || undefined };
  });

  /* v40.87 — 스케일 추정: 장면 인식이 센 바닥 타일 장수로 방 폭을 추정해 다운라이트 반경을 정한다.
     인식이 없거나 말이 안 되면 null → 기존 기본 반경 0.13 을 쓴다. */
  var scaleEst = scene ? downlightRadiusForScale({
    tilesAcross: scene.floorTilesAcross,
    widthPx: job.source && job.source.width, heightPx: job.source && job.source.height
  }) : null;
  var scaleNote = scaleEst
    ? '방 폭 약 ' + (scaleEst.roomWidthMm / 1000).toFixed(1) + 'm 추정(바닥 타일 ' + scene.floorTilesAcross + '장)'
    : '';
  var daylightNote = daylightNoteOf(scene);

  /* v40.88 — 기존 조명 추정 · 원본 톤 맞춤.
     색온도를 사용자가 직접 고르지 않은(기본 3500K) 작업에서만 추정값을 기본으로 삼고,
     톤 맞춤은 그 위에 얹는 미세 조정이다. 추정이 없으면 기존 값 그대로. */
  var effTempK = job.lightTempK;
  var effBright = job.lightBrightness;
  var lightNote = '';
  var toneNote = '';
  var est = job.lightEstimate || null;
  if (est) {
    if (job.lightTempK === 3500) effTempK = Math.min(6500, Math.max(2700, Math.round(est.kelvin / 50) * 50));
    lightNote = '기존 조명 추정 ' + est.kelvin + 'K'
      + (est.direction && est.direction !== 'even' ? ' · 빛은 ' + (DIRECTION_KO[est.direction] || est.direction) + '에서' : '');
  }
  var toneAdj = adjustLightForTone({ lightTempK: effTempK, lightBrightness: effBright }, job.toneSample || null);
  if (toneAdj) { effTempK = toneAdj.lightTempK; effBright = toneAdj.lightBrightness; toneNote = toneAdj.note; }
  var sceneHints = sceneForSdxl(scene);
  var estHint = lightEstimateHint(est ? { kelvin: est.kelvin, direction: { from: est.direction || 'even' } } : null);
  if (estHint) sceneHints = { extra: [sceneHints.extra, estHint].filter(Boolean).join(', '), remove: sceneHints.remove };
  var sceneForEngine = scene && est
    ? Object.assign({}, scene, { lightEstimate: { kelvin: est.kelvin, direction: est.direction || '' } })
    : scene;
  /* v40.88 — SAM 전처리 노드가 있으면 마스크 소스로 우선(없거나 조회 실패면 OneFormer) */
  var samNode = null;
  try { samNode = await probeSam(url); } catch (e) { samNode = null; }
  var maskSource = samNode ? 'sam' : 'oneformer';
  var maskNote = samNode ? 'SAM 정밀 경계' : '';
  /* v41.12 — 프로 단계 노드팩 감지. 텍스트 검출(Grounding)+SAM2 가 있으면 마스크 소스 최우선,
     DA3 가 있으면 깊이 교체, ColorMatchV2 가 있으면 원본 톤 맞춤을 켠다. 조회 실패는 빈 감지. */
  var pro = { da3Model: null, groundingModel: null, sam2Model: null, colorMatch: false };
  try { pro = await probePro(url); } catch (e) { /* 빈 감지 유지 */ }
  if (pro.groundingModel && pro.sam2Model) { maskSource = 'grounded'; maskNote = '텍스트 검출+SAM2 정밀 마스크'; }
  var proNote = [pro.da3Model ? '깊이 DA3' : '', pro.colorMatch ? '원본 톤 맞춤' : ''].filter(Boolean).join(' · ');

  /* v41.25 — 분위기 참조 사진: PC 의 ComfyUI input 폴더에 넣어 둔 ohau-style-*.jpg 를 공간에 맞춰 자동으로 쓴다.
     고화질(Qwen) 엔진 전용. 못 찾으면 참조 없이 종전대로. */
  var styleRefFound = null;
  if (picked.engine === 'qwen') {
    try { styleRefFound = await findPcStyleRef(url, (scene && scene.space) || (job.fields && job.fields.space) || '', 6000); } catch (e) { styleRefFound = null; }
  }

  var buildArgs = {
    engine: picked.engine,
    styleRef: styleRefFound ? styleRefFound.styleRef : '',
    variant: picked.variant,
    /* v41.2 — PC 에 깔린 울트라 실사 단계만 */
    stages: picked.stages || null,
    scene: sceneForEngine,
    sceneHints: sceneHints,
    quality: job.quality,
    mode: job.mode || DEFAULT_MODE,
    /* v40.85 — 작업에 저장된 각도·조명 값(옛 작업은 기본값). v40.88 — 추정·톤 보정값으로 교체 */
    viewAngle: job.viewAngle, lightTempK: effTempK,
    lightBrightness: effBright, downlight: job.downlight,
    /* v40.89 — 카메라 후처리(작업에 저장된 값 · 옛 작업은 기본 켬·약하게) */
    cameraFinish: job.cameraFinish, cameraFinishLevel: job.cameraFinishLevel,
    /* v41.1 — 구조 부스트(자동 재시도 때만 job 에 실려 온다) · 합성 검사 */
    structureBoost: job.structureBoost === true,
    compositeGuard: job.compositeGuard !== false,
    /* v40.88 — 마스크 소스 */
    maskSource: maskSource,
    /* v41.12 — 프로 단계(DA3 깊이 · Grounding 검출 · SAM2 · 톤 맞춤) · 조명 다시 입히기 */
    depthV3Model: pro.da3Model, groundingModel: pro.groundingModel, sam2Model: pro.sam2Model,
    colorMatch: pro.colorMatch === true,
    relight: job.relight === true,
    /* v40.87 — 스케일 추정이 정한 반경(없으면 undefined → 기본값) */
    downlightRadius: scaleEst ? scaleEst.radius : undefined,
    srcWidth: job.source && job.source.width,
    srcHeight: job.source && job.source.height,
    fields: job.fields || {},
    sourceName: up.name,
    materials: materials,
    models: models,
    tag: job.id
  };
  var curArgs = Object.assign({}, buildArgs);
  var built = buildEngineWorkflow(curArgs);
  var sub = await submitPrompt(url, built.workflow, 20000);
  var finishNote = '';
  var guardNote = '';
  /* fail-soft (v40.89 카메라 후처리 · v41.1 합성 검사): PC 에 전용 노드가 없어(키트 미갱신)
     제출이 막히면 그 기능만 빼고 다시 제출한다 — 노드 하나가 렌더 전체를 막지 않게.
     두 노드가 다 없으면 한 번씩 차례로 빼며 최대 2회까지 다시 만든다. */
  for (var dropTry = 0; dropTry < 5 && !sub.ok; dropTry++) {
    var errText = String(sub.message || '') + ' ' + JSON.stringify(sub.nodeErrors || {});
    if (built.compositeGuard && errText.indexOf('OHUCompositeGuard') >= 0) {
      curArgs = Object.assign({}, curArgs, { compositeGuard: false });
      guardNote = '합성 검사 노드 없음 — 일반 합성으로 진행(PC 키트 갱신 필요)';
    } else if (built.cameraFinish && errText.indexOf('OHUCameraFinish') >= 0) {
      curArgs = Object.assign({}, curArgs, { cameraFinish: false });
      finishNote = '카메라 후처리 노드 없음 — 후처리 없이 진행(PC 키트 갱신 필요)';
    } else if (curArgs.maskSource === 'grounded' && /Sam2Segment|GroundingDetector|GroundingModelLoader|DownLoadSAM2Model/.test(errText)) {
      /* v41.12 — 프로 팩 노드 정의가 예상과 다르면 텍스트 검출 마스크만 빼고 기존 소스로 */
      curArgs = Object.assign({}, curArgs, { maskSource: samNode ? 'sam' : 'oneformer', groundingModel: null, sam2Model: null });
      maskNote = '텍스트 검출 마스크 사용 불가 — 기존 영역 인식으로 진행(PC 키트 5번 확인 필요)';
      proNote = [proNote, '영역 검출 제외'].filter(Boolean).join(' · ');
    } else if (curArgs.depthV3Model && /DepthAnything_V3|DownloadAndLoadDepthAnythingV3Model/.test(errText)) {
      curArgs = Object.assign({}, curArgs, { depthV3Model: null });
      proNote = [proNote, 'DA3 제외'].filter(Boolean).join(' · ');
    } else if (curArgs.colorMatch && errText.indexOf('ColorMatchV2') >= 0) {
      curArgs = Object.assign({}, curArgs, { colorMatch: false });
      proNote = [proNote, '톤 맞춤 제외'].filter(Boolean).join(' · ');
    } else break;
    var rebuilt = buildEngineWorkflow(curArgs);
    var subNext = await submitPrompt(url, rebuilt.workflow, 20000);
    if (subNext.ok) { built = rebuilt; sub = subNext; break; }
    built = rebuilt; sub = subNext;
  }
  if (!sub.ok) return { ok: false, stage: 'prompt', code: sub.code || 'COMFY_PROMPT', message: sub.message, nodeErrors: sub.nodeErrors, built: built };
  /* v40.87 — 완료 후 coverage 를 읽을 영역 마스크 노드 목록(노드 id ↔ 영역) */
  var regionMaskNodes = Object.keys(built.workflow || {}).filter(function (id) {
    return built.workflow[id] && built.workflow[id].class_type === 'OHURegionMask';
  }).map(function (id) {
    return { id: id, region: String((built.workflow[id].inputs || {}).region || '') };
  });
  /* v41.1 — 완료 후 합성 검사 보고를 읽을 노드 목록(노드 id ↔ 영역) */
  var guardNodes = Object.keys(built.workflow || {}).filter(function (id) {
    return built.workflow[id] && built.workflow[id].class_type === 'OHUCompositeGuard';
  }).map(function (id, idx) {
    /* 가드 노드는 인페인팅 순서대로 만들어진다 — inpainted[idx] 가 그 영역이다 */
    return { id: id, region: String((built.inpainted || [])[idx] || '') };
  });
  /* v41.12 — 프로 단계 적용 메모를 마스크 메모에 합쳐 결과 요약에 함께 보여 준다 */
  if (proNote) maskNote = [maskNote, proNote].filter(Boolean).join(' · ');
  var vlBits = viewLightLine({
    viewAngle: built.viewAngle, lightTempK: built.lightTempK, lightBrightness: built.lightBrightness,
    downlight: built.downlight, downlightRadius: built.downlightRadius,
    cameraFinish: built.cameraFinish, cameraFinishLevel: built.cameraFinishLevel,
    daylightNote: daylightNote, scaleNote: scaleNote,
    lightNote: lightNote, toneNote: toneNote, maskNote: maskNote, cameraNote: built.cameraNote || ''
  });
  return {
    ok: true, promptId: sub.promptId, built: built,
    uploadedSource: up.name, materialNames: pairs.map(function (p) { return p.name; }),
    materials: built.info.materials, inpainted: built.inpainted || [], mode: built.mode,
    viewAngle: built.viewAngle, viewLabel: built.viewLabel,
    lightTempK: built.lightTempK, lightBrightness: built.lightBrightness, downlight: built.downlight,
    /* v40.89 — 카메라 후처리 · 3차 미세 디테일 적용 여부 */
    cameraFinish: built.cameraFinish, cameraFinishLevel: built.cameraFinishLevel,
    detailPass: !!built.detailPass, finishNote: finishNote,
    /* v41.1 — 구조 부스트 · 합성 검사 노드/메모 */
    structureBoost: !!built.structureBoost, compositeGuard: built.compositeGuard !== false,
    guardNodes: guardNodes, guardNote: guardNote,
    /* v41.0 — A~E 단계 구성 */
    stages: built.stages || [],
    /* v41.2 — 실제로 들어간 울트라 실사 단계 */
    ultraStages: built.ultraStages || [],
    ultraStageLabels: built.ultraStageLabels || [],
    /* v40.87 — 적용값·추정 정보(결과 표시용) */
    downlightRadius: built.downlightRadius, scaleNote: scaleNote, daylightNote: daylightNote,
    regionMaskNodes: regionMaskNodes,
    /* v40.88 — 추정·톤·마스크·카메라 메모 (v41.12 — 실제 제출된 워크플로 기준값으로 교체) */
    lightNote: lightNote, toneNote: toneNote, maskSource: built.maskSource || maskSource, maskNote: maskNote,
    /* v41.12 — DA3 깊이 · 원본 톤 맞춤 적용 여부 */
    depthV3: !!built.depthV3, colorMatch: !!built.colorMatch,
    cameraNote: built.cameraNote || '',
    engine: built.engine, engineLabel: built.engineLabel, engineWhy: picked.why, variant: picked.variant || '',
    scene: scene, sceneLine: sceneLine(scene), sceneNote: sceneNote,
    size: built.size, output: built.output, preset: built.preset, pipeline: built.pipeline,
    describe: built.engine === 'qwen'
      ? 'ComfyUI Qwen-Image-Edit 2511(' + (picked.variant === 'fp8' ? 'FP8' : 'GGUF') + ') · ' + built.preset.label + '(' + built.preset.steps + '스텝) · '
        + built.info.passes + '패스 · 자재 ' + built.info.materials.length + '장' + (scene ? ' · 사진 자동 인식' : '')
        + (vlBits ? ' · ' + vlBits : '') + ' · '
        + built.size.width + '×' + built.size.height + ' → ' + built.output.width + '×' + built.output.height
      : describeRun({ quality: job.quality, mode: built.mode, size: built.size, output: built.output, materials: built.info.materials, viewAngle: built.viewAngle, lightTempK: built.lightTempK, lightBrightness: built.lightBrightness, downlight: built.downlight, downlightRadius: built.downlightRadius, cameraFinish: built.cameraFinish, cameraFinishLevel: built.cameraFinishLevel, daylightNote: daylightNote, scaleNote: scaleNote, lightNote: lightNote, toneNote: toneNote, maskNote: maskNote, cameraNote: built.cameraNote || '' })
  };
}

/*
 * ComfyUI 제출 결과 → 작업에 남길 comfy 기록 한 덩어리.
 * handleRun(첫 실행)과 구조 자동 재시도(handleComfyStructure)가 같은 모양을 쓴다.
 */
function comfyRecord(sub, j, url) {
  return {
    url: url,
    promptId: sub.promptId,
    submittedAt: new Date().toISOString(),
    size: sub.size,
    output: sub.output || null,
    preset: sub.preset ? sub.preset.key : '',
    /* v40.81 — v3 그래프: Tile 디테일 패스를 쓰고, 어느 자재가 어느 영역에 들어갔는지 남긴다. */
    mode: sub.mode || j.mode || DEFAULT_MODE,
    modeLabel: sub.engine === 'qwen' ? MODE_LABELS.photo : (MODE_LABELS[sub.mode || j.mode || DEFAULT_MODE] || ''),
    materials: sub.materials || [],
    /* v40.82 — 자재대로 다시 그린 영역(인페인팅) */
    inpainted: sub.inpainted || [],
    /* v40.85 — 각도·조명 적용값 */
    viewAngle: sub.viewAngle || 'top',
    viewLabel: sub.viewLabel || (VIEW_ANGLES[sub.viewAngle] ? VIEW_ANGLES[sub.viewAngle].label : '탑뷰'),
    lightTempK: sub.lightTempK || 3500,
    lightBrightness: sub.lightBrightness == null ? 1 : sub.lightBrightness,
    downlight: sub.downlight !== false,
    /* v40.87 — 반경·추정 정보 · 영역 %(완료 때 채운다) */
    downlightRadius: sub.downlightRadius == null ? 0.13 : sub.downlightRadius,
    scaleNote: sub.scaleNote || '',
    daylightNote: sub.daylightNote || '',
    regionMaskNodes: sub.regionMaskNodes || [],
    coverage: [],
    coverageLine: '',
    /* v40.88 — 추정·톤·마스크·카메라 메모 */
    lightNote: sub.lightNote || '',
    toneNote: sub.toneNote || '',
    maskSource: sub.maskSource || 'oneformer',
    /* v41.12 — DA3 깊이 · 원본 톤 맞춤 */
    depthV3: !!sub.depthV3,
    colorMatch: !!sub.colorMatch,
    cameraNote: sub.cameraNote || '',
    /* v40.89 — 카메라 후처리 · 3차 미세 디테일 */
    cameraFinish: sub.cameraFinish !== false,
    cameraFinishLevel: sub.cameraFinishLevel || 'low',
    detailPass: !!sub.detailPass,
    finishNote: sub.finishNote || '',
    /* v41.0 — A~E 단계 구성 */
    stages: sub.stages || [],
    /* v41.2 — 실제로 들어간 울트라 실사 단계 */
    ultraStages: sub.ultraStages || [],
    ultraStageLabels: sub.ultraStageLabels || [],
    /* v41.1 — 구조 부스트 · 합성 검사(노드·메모·보고) · 성능 기록 · 구조 검수 */
    structureBoost: !!sub.structureBoost,
    guardNodes: sub.guardNodes || [],
    guardNote: sub.guardNote || '',
    guardReports: [],
    guardLine: '',
    perf: null,
    structure: null,
    /* v40.83 — 쓴 엔진 · 공간 사진 자동 인식 */
    engine: sub.engine || 'sdxl',
    engineLabel: sub.engineLabel || '',
    engineWhy: sub.engineWhy || '',
    variant: sub.variant || '',
    sceneLine: sub.sceneLine || '',
    tile: sub.engine !== 'qwen',
    upscale: true,
    sampler: (sub.preset && sub.preset.sampler) || '',
    pipeline: sub.pipeline || [],
    materialImages: sub.materialNames.length ? sub.materialNames.length : 0,
    uploadedSource: sub.uploadedSource || '',
    describe: sub.describe || ''
  };
}

async function handleUpload(req, res, body, cfg) {
  var dataUrl = typeof body.data === 'string' ? body.data : '';
  var m = dataUrl.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/);
  if (!m) return sendJson(res, 400, { ok: false, code: 'SAMDO_BAD_TYPE', error: 'JPG · PNG · WEBP 이미지 파일만 올릴 수 있습니다.' });
  var buf = Buffer.from(m[2], 'base64');
  if (!buf.length) return sendJson(res, 400, { ok: false, code: 'SAMDO_BAD_IMAGE', error: '이미지가 비어 있습니다.' });
  /* 확장자·MIME 을 믿지 않고 실제 파일 시그니처를 확인한다. */
  var sniffed = sniffImage(buf);
  if (!sniffed || sniffed !== m[1]) {
    return sendJson(res, 400, { ok: false, code: 'SAMDO_BAD_SIGNATURE', error: '이미지 파일 형식이 내용과 맞지 않습니다.' });
  }
  var limit = Math.min(3 * 1024 * 1024, Number(cfg.maxSourceBytes) || 3 * 1024 * 1024);
  if (buf.length > limit) {
    return sendJson(res, 413, { ok: false, code: 'SAMDO_TOO_LARGE', error: '원본 이미지는 ' + Math.floor(limit / 1024 / 1024 * 10) / 10 + 'MB 이하만 올릴 수 있습니다.' });
  }
  var dim = imageSize(buf);
  var id = newFileId();
  await writeSamdoFile(id, buf.toString('base64'), sniffed);
  return sendJson(res, 200, {
    ok: true,
    fileId: id,
    type: sniffed,
    bytes: buf.length,
    width: dim ? dim.width : null,
    height: dim ? dim.height : null,
    name: String(body.name || '').replace(/[\\/\u0000-\u001f]/g, ' ').trim().slice(0, 80) || '원본'
  });
}

async function handleJobsList(req, res) {
  var r = await indexQuery({
    siteId: String(q(req, 'siteId') || ''),
    status: String(q(req, 'status') || ''),
    from: String(q(req, 'from') || ''),
    to: String(q(req, 'to') || ''),
    limit: Number(q(req, 'limit')) || 60
  });
  return sendJson(res, 200, { ok: true, total: r.total, items: r.items });
}

async function handleCreateJob(req, res, body, cfg, providers) {
  var siteId = String(body.siteId || '').trim();
  if (!siteId) return sendJson(res, 400, { ok: false, code: 'SAMDO_NO_SITE', error: '현장을 먼저 선택해 주세요.' });
  var site = await findSite(siteId);
  if (!site) return sendJson(res, 400, { ok: false, code: 'SAMDO_NO_SITE', error: '현장을 찾지 못했습니다. 새로고침 후 다시 시도해 주세요.' });

  var idem = String(body.idempotencyKey || '').trim().slice(0, 64);
  if (idem) {
    var dup = await findByIdempotency(idem);
    if (dup) {
      var existing = await readJob(dup.id);
      return sendJson(res, 200, { ok: true, duplicated: true, job: existing || dup });
    }
  }

  var sourceFileId = cleanId(body.sourceFileId);
  if (!sourceFileId) return sendJson(res, 400, { ok: false, code: 'SAMDO_NO_IMAGE', error: '원본 이미지를 먼저 등록해 주세요.' });
  var src = await readSamdoFile(sourceFileId);
  if (!src || !src.base64) return sendJson(res, 400, { ok: false, code: 'SAMDO_NO_IMAGE', error: '등록한 원본 이미지를 찾지 못했습니다. 다시 올려 주세요.' });

  var taskType = String(body.taskType || 'full');
  if (!isTaskType(taskType)) taskType = 'full';
  var sf = sanitizeFields(body.fields, taskType);
  var engineVersion = String(body.engineVersion || cfg.engineVersion || defaultEngineVersion());
  var known = engineVersions().some(function (e) { return e.version === engineVersion; });
  if (!known) engineVersion = cfg.engineVersion;

  /* 한도 — 일일 작업 수 · 월 비용 */
  var today = await countToday();
  if (today >= Number(cfg.dailyJobsLimit || 20)) {
    return sendJson(res, 429, { ok: false, code: 'SAMDO_DAILY_LIMIT', error: '오늘 작업 한도(' + cfg.dailyJobsLimit + '건)를 모두 썼습니다. 내일 다시 시도해 주세요.' });
  }
  var stats = await readStats(ymNow());
  if (Number(cfg.monthlyCostLimitUsd) > 0 && stats.costUsd >= Number(cfg.monthlyCostLimitUsd)) {
    return sendJson(res, 429, { ok: false, code: 'SAMDO_COST_LIMIT', error: '이번 달 비용 한도($' + cfg.monthlyCostLimitUsd + ')에 도달했습니다. 설정에서 한도를 올린 뒤 다시 시도해 주세요.' });
  }
  if (!providers.image) {
    /* v40.79 — ComfyUI 주소도, OpenAI/Gemini 키도 없는 경우. */
    return sendJson(res, 503, {
      ok: false,
      code: 'SAMDO_KEY_MISSING',
      error: cfg.imageProvider === 'comfyui'
        ? 'ComfyUI 서버 주소가 아직 저장되지 않았습니다. 이미지 렌더링 화면에서 PC 의 ComfyUI 주소를 넣고 [저장]을 눌러 주세요.'
        : '이미지 생성 API 키가 아직 등록되지 않았습니다. OPENAI_API_KEY(또는 GEMINI_API_KEY)를 서버 환경변수에 넣거나, 이미지 렌더링 화면에서 ComfyUI 주소를 저장하면 바로 동작합니다.'
    });
  }

  /* v40.75 — 이미지 렌더링 설정의 `결과 화질`(기본 · 고화질 · 초고화질)을 이 작업에만 적용한다.
     엔진에 허용된 값일 때만 받고, 아니면 지금 설정값 그대로. */
  var jobEngine = engineOf(engineVersion);
  var jobQuality = String(body.quality || '');
  if (jobEngine.allowedQualities.indexOf(jobQuality) < 0) jobQuality = cfg.quality;
  var jobSize = String(body.size || '');
  if (jobEngine.allowedSizes.indexOf(jobSize) < 0) jobSize = cfg.size;
  var jobViewLight = cleanViewLight(body);

  var bytes = Buffer.from(src.base64, 'base64');
  var dim = imageSize(bytes);
  var job = {
    id: newJobId(),
    userId: 'admin',
    projectId: siteId,
    siteName: String(site.name || ''),
    sourceFileId: sourceFileId,
    source: {
      type: src.type || sniffImage(bytes) || 'image/png',
      bytes: bytes.length,
      width: dim ? dim.width : null,
      height: dim ? dim.height : null,
      name: String(body.sourceName || '').slice(0, 80)
    },
    engineVersion: engineVersion,
    taskType: taskType,
    taskLabel: taskLabelOf(taskType),
    fields: sf.fields,
    finalPrompt: '',
    status: 'queued',
    errorCode: '',
    errorMessage: '',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    startedAt: '',
    completedAt: '',
    cancelledAt: '',
    savedAt: '',
    retryCount: 0,
    maxRetries: Number(cfg.maxRetries) || 0,
    idempotencyKey: idem,
    attempts: [],
    resultFileId: '',
    resultMime: '',
    resultBytes: 0,
    resultWidth: null,
    resultHeight: null,
    review: null,
    reviewStatus: '',
    costUsd: 0,
    estimatedCostUsd: estimateCost(jobQuality, jobSize),
    size: jobSize,
    quality: jobQuality,
    /* v40.79 — 제안서 공간에 고른 자재 사진(사진 id·공개 주소·data URL)을 ComfyUI IP-Adapter 로 넘긴다.
       v40.81 — 사진과 함께 이름·분류·자리(materialMeta)도 넘겨 v3 가 영역(바닥·벽·가구…)을 정하게 한다. */
    materialImages: cleanMaterialImages(body.materialImages),
    materialMeta: cleanMaterialMeta(body.materialMeta),
    /* v40.81 — 구조 우선(기본) / 실사 우선 */
    mode: cleanMode(body.mode),
    /* v40.85 — 다른 각도로 보기 · 조명색/밝기 · 천장 다운라이트 · v40.89 — 카메라 후처리 */
    viewAngle: jobViewLight.viewAngle,
    lightTempK: jobViewLight.lightTempK,
    lightBrightness: jobViewLight.lightBrightness,
    downlight: jobViewLight.downlight,
    cameraFinish: jobViewLight.cameraFinish,
    cameraFinishLevel: jobViewLight.cameraFinishLevel,
    /* v40.88 — 브라우저가 잰 기존 조명 추정 · 원본 톤 표본(없으면 null) */
    lightEstimate: cleanLightEstimate(body.lightEstimate),
    toneSample: cleanToneSample(body.toneSample),
    comfy: null,
    rev: 0
  };
  await writeJob(job);
  await indexPut(summaryOf(job));
  await bumpStats(ymNow(), { jobs: 1, siteId: siteId });
  return sendJson(res, 200, { ok: true, job: job });
}

async function handleGetJob(req, res, id) {
  var job = await readJob(id);
  if (!job) return sendJson(res, 404, { ok: false, code: 'SAMDO_NOT_FOUND', error: '작업을 찾지 못했습니다.' });
  job = await settleStale(job);
  return sendJson(res, 200, { ok: true, job: job });
}

async function handleDeleteJob(req, res, id) {
  var job = await readJob(id);
  if (!job) return sendJson(res, 404, { ok: false, code: 'SAMDO_NOT_FOUND', error: '작업을 찾지 못했습니다.' });
  if (RUNNING.indexOf(job.status) >= 0 || job.status === 'reviewing') {
    return sendJson(res, 409, { ok: false, code: 'SAMDO_RUNNING', error: '실행 중인 작업은 먼저 취소한 뒤 지울 수 있습니다.' });
  }
  if (job.sourceFileId) await deleteSamdoFile(job.sourceFileId);
  if (job.resultFileId) await deleteSamdoFile(job.resultFileId);
  await deleteJobRecord(job.id);
  await indexRemove(job.id);
  return sendJson(res, 200, { ok: true });
}

async function handleFile(req, res, cfg) {
  var id = cleanId(q(req, 'id'));
  var jobId = cleanId(q(req, 'job'));
  if (!id) return sendJson(res, 400, { ok: false, error: '파일 ID가 없습니다.' });
  var job = jobId ? await readJob(jobId) : null;
  if (!job) return sendJson(res, 404, { ok: false, error: '작업을 찾지 못했습니다.' });
  /* 그 작업의 원본·결과만 내려준다 — 파일 ID 만으로 다른 파일을 훑을 수 없게. */
  var isSource = job.sourceFileId === id;
  var isResult = job.resultFileId === id;
  if (!isSource && !isResult) return sendJson(res, 403, { ok: false, error: '이 작업의 파일이 아닙니다.' });
  /* 고객·시공자 공유 링크에는 SAMDO 결과를 내보내지 않는다(설정 allowClientShare 기본 꺼짐). */
  var viaSite = String(q(req, 'site') || '');
  if (viaSite && !cfg.allowClientShare) return sendJson(res, 403, { ok: false, error: '공유 링크에는 렌더링 결과를 제공하지 않습니다.' });

  var got = await readSamdoFile(id);
  if (!got || !got.base64) return sendJson(res, 404, { ok: false, error: '파일을 찾지 못했습니다.' });
  var buf = Buffer.from(got.base64, 'base64');
  var ext = (got.type || 'image/png').indexOf('jpeg') >= 0 ? 'jpg' : (got.type || '').indexOf('webp') >= 0 ? 'webp' : 'png';
  res.statusCode = 200;
  res.setHeader('Content-Type', got.type || 'image/png');
  res.setHeader('Cache-Control', 'private, no-store, max-age=0');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
  if (String(q(req, 'download') || '') === '1') {
    var label = isResult ? 'samdo-render' : 'samdo-source';
    res.setHeader('Content-Disposition', 'attachment; filename="' + label + '-' + job.id + '.' + ext + '"');
  }
  res.end(buf);
}

/* ------------------------------------------------ 생성 실행 */

async function handleRun(req, res, id, cfg, providers) {
  var job = await readJob(id);
  if (!job) return sendJson(res, 404, { ok: false, code: 'SAMDO_NOT_FOUND', error: '작업을 찾지 못했습니다.' });
  job = await settleStale(job);
  if (TERMINAL.indexOf(job.status) >= 0) {
    return sendJson(res, 409, { ok: false, code: 'SAMDO_ALREADY_DONE', error: '이미 끝난 작업입니다(' + job.status + '). 재작업은 재시도로 실행해 주세요.' });
  }
  if (RUNNING.indexOf(job.status) >= 0 || job.status === 'reviewing') {
    return sendJson(res, 409, { ok: false, code: 'SAMDO_BUSY', error: '이미 실행 중인 작업입니다.', job: job });
  }
  if (!providers.image) {
    return sendJson(res, 503, {
      ok: false,
      code: 'SAMDO_KEY_MISSING',
      error: cfg.imageProvider === 'comfyui'
        ? 'ComfyUI 서버 주소가 아직 저장되지 않았습니다. 이미지 렌더링 화면에서 PC 의 ComfyUI 주소를 넣고 [저장]을 눌러 주세요.'
        : '이미지 생성 엔진이 아직 없습니다. OPENAI_API_KEY(또는 GEMINI_API_KEY)를 서버 환경변수에 넣거나, 이미지 렌더링 화면에서 ComfyUI 주소를 저장하면 바로 동작합니다.'
    });
  }

  /* 실행 점유 — 같은 작업이 두 번 돌지 않게 상태를 먼저 바꾼다. */
  var claimed = await updateJob(id, function (j) {
    if (TERMINAL.indexOf(j.status) >= 0 || RUNNING.indexOf(j.status) >= 0 || j.status === 'reviewing') return null;
    j.status = 'analyzing';
    j.startedAt = new Date().toISOString();
    j.errorCode = '';
    j.errorMessage = '';
    return j;
  });
  if (!claimed.ok || claimed.unchanged) {
    return sendJson(res, 409, { ok: false, code: 'SAMDO_BUSY', error: '이미 실행 중인 작업입니다.', job: claimed.job || job });
  }
  job = claimed.job;

  /* ⑥ 원본 이미지 분석 — 파일을 실제로 다시 읽어 형식·크기를 확인한다. */
  var src = await readSamdoFile(job.sourceFileId);
  if (!src || !src.base64) {
    return failJob(id, res, 'SAMDO_NO_IMAGE', '원본 이미지를 찾지 못했습니다. 다시 등록해 주세요.');
  }
  var srcBuf = Buffer.from(src.base64, 'base64');
  var srcType = sniffImage(srcBuf) || src.type || 'image/png';
  var srcDim = imageSize(srcBuf);

  /* ⑦⑧ 보존 대상·수정 대상 정리 → 최종 프롬프트 */
  var reinforce = [];
  if (job.review && Array.isArray(job.review.structureFail) && job.review.structureFail.length) {
    var eng = engineOf(job.engineVersion);
    reinforce = job.review.structureFail.map(function (k) {
      var row = eng.rubric.filter(function (r) { return r.key === k; })[0] || { key: k, label: k, hint: '' };
      return { key: k, label: row.label, hint: row.hint, score: (job.review.scores || {})[k] };
    });
  }
  var built = buildPrompt(job, { reinforce: reinforce });

  var prepared = await updateJob(id, function (j) {
    if (j.status === 'cancelled') return null;
    j.status = 'preparing';
    j.finalPrompt = built.prompt;
    j.engineVersion = built.version;
    if (srcDim) { j.source.width = srcDim.width; j.source.height = srcDim.height; j.source.type = srcType; }
    return j;
  });
  if (!prepared.ok) return sendJson(res, 409, { ok: false, code: 'SAMDO_CANCELLED', error: '취소된 작업입니다.' });
  job = prepared.job;

  /* ⑨ 이미지 생성 — v40.79 부터 ComfyUI(대표님 PC) 우선, 없거나 막히면 OpenAI/Gemini. */
  var gen = providers.image;
  var comfyFallbackFrom = '';
  if (gen.provider === 'comfyui') {
    var sub = await comfySubmit(job, providers, { base64: src.base64, type: srcType });
    if (sub.ok) {
      var claimed2 = await updateJob(id, function (j) {
        if (j.status === 'cancelled') return null;
        j.status = 'generating';
        j.comfy = comfyRecord(sub, j, providers.image.url);
        /* v40.83 — 다시 돌릴 때 같은 분석을 쓴다 */
        if (sub.scene) j.scene = sub.scene;
        return j;
      });
      if (!claimed2.ok) return sendJson(res, 409, { ok: false, code: 'SAMDO_CANCELLED', error: '취소된 작업입니다.' });
      await indexPut(summaryOf(claimed2.job));
      await bumpStats(ymNow(), { calls: 1, model: 'comfyui-sdxl', siteId: job.projectId });
      /* 여기서 끝난다 — 결과는 프론트의 /comfy_status 폴링이 받아온다(Vercel 시간 한도 회피). */
      return sendJson(res, 200, {
        ok: true, next: 'comfy_poll', job: claimed2.job,
        promptId: sub.promptId, comfy: claimed2.job.comfy, ms: 0
      });
    }
    /* v40.83 — Qwen 으로 지정했는데 PC 에 없으면 설치 문제다 — 다른 엔진으로 몰래 넘기지 않고 이유를 그대로 알린다. */
    if (sub.code === 'COMFY_ENGINE_MISSING') {
      await bumpStats(ymNow(), { calls: 1, failed: 1, model: 'comfyui-qwen', siteId: job.projectId });
      return failJob(id, res, sub.code, String(sub.message || '').slice(0, 280) + ' — PC 키트의 3_install_qwen_engine.bat 을 실행하거나, 엔진을 자동으로 바꿔 주세요.');
    }
    if (!providers.fallback) {
      await bumpStats(ymNow(), { calls: 1, failed: 1, model: 'comfyui-sdxl', siteId: job.projectId });
      return failJob(id, res, sub.code || 'COMFY_FAILED', (sub.stage === 'source' ? '원본을 ComfyUI 에 올리지 못했습니다 — ' : 'ComfyUI 에 렌더링을 시작하지 못했습니다 — ') + String(sub.message || '').slice(0, 280));
    }
    /* PC 가 꺼져 있어도 결과를 놓치지 않게 — 키가 있으면 OpenAI/Gemini 로 이어 간다. */
    comfyFallbackFrom = 'comfyui';
    gen = providers.fallback;
  }

  await updateJob(id, function (j) {
    if (j.status === 'cancelled') return null;
    j.status = 'generating';
    if (comfyFallbackFrom) {
      j.attempts = (j.attempts || []).concat([{
        n: (j.attempts || []).length + 1, at: new Date().toISOString(), provider: 'comfyui',
        model: 'comfyui', size: j.size, quality: j.quality, ms: 0, ok: false,
        errorCode: 'COMFY_OFFLINE', errorMessage: 'ComfyUI 에 연결하지 못해 ' + gen.provider + ' 로 이어서 실행했습니다.',
        costUsd: 0, costBasis: ''
      }]);
    }
    return j;
  });

  /* 모델 이름 — 설정에 적힌 값이 없으면 공급자별 기본값. Gemini 는 엔진의 OpenAI 모델명을 쓰면 안 되므로
     빈 값으로 두고 providers 가 모델 목록에서 이미지 모델을 찾게 한다. */
  var engineForRun = engineOf(job.engineVersion);
  var model = gen.model || (gen.provider === 'openai' ? engineForRun.imageModel : '');
  var call;
  if (gen.provider === 'openai') {
    call = await openaiEdit({
      imageBase64: src.base64,
      mime: srcType,
      prompt: built.prompt,
      model: model || engineForRun.imageModel,
      size: job.size,
      quality: job.quality,
      timeoutMs: GEN_TIMEOUT_MS
    });
  } else {
    call = await geminiEdit({
      key: gen.key,
      imageBase64: src.base64,
      mime: srcType,
      prompt: built.prompt,
      model: model,
      size: job.size,
      timeoutMs: GEN_TIMEOUT_MS
    });
  }

  var attempt = {
    n: (job.attempts || []).length + 1,
    at: new Date().toISOString(),
    provider: gen.provider,
    fallbackFrom: comfyFallbackFrom,
    model: call.model || model,
    size: job.size,
    quality: job.quality,
    ms: call.ms || 0,
    ok: !!call.ok,
    errorCode: call.ok ? '' : (call.code || 'SAMDO_API_ERROR'),
    errorMessage: call.ok ? '' : String(call.message || '').slice(0, 300),
    costUsd: call.ok ? (costFromUsage(call.usage, job.engineVersion) || estimateCost(job.quality, job.size)) : 0,
    costBasis: call.ok ? (costFromUsage(call.usage, job.engineVersion) != null ? 'usage' : 'estimate') : ''
  };

  if (!call.ok) {
    await updateJob(id, function (j) {
      j.attempts = (j.attempts || []).concat([attempt]);
      return j;
    });
    await bumpStats(ymNow(), { calls: 1, failed: 1, model: attempt.model, siteId: job.projectId });
    return failJob(id, res, attempt.errorCode, attempt.errorMessage || '이미지 생성에 실패했습니다.');
  }

  /* ⑩ 결과 저장 — 취소되었으면 저장하지 않고 버린다. */
  var fresh = await readJob(id);
  if (!fresh || fresh.status === 'cancelled') {
    return sendJson(res, 409, { ok: false, code: 'SAMDO_CANCELLED', error: '취소된 작업입니다.' });
  }
  await updateJob(id, function (j) {
    if (j.status === 'cancelled') return null;
    j.status = 'saving';
    return j;
  });

  var outBuf = Buffer.from(call.base64, 'base64');
  var outDim = imageSize(outBuf);
  var outMime = call.mime || 'image/png';
  var resultId = newFileId();
  try {
    await writeSamdoFile(resultId, call.base64, outMime);
  } catch (e) {
    await updateJob(id, function (j) {
      j.attempts = (j.attempts || []).concat([attempt]);
      return j;
    });
    await bumpStats(ymNow(), { calls: 1, failed: 1, model: attempt.model, siteId: job.projectId });
    return failJob(id, res, 'SAMDO_SAVE_FAILED', '결과 이미지를 저장하지 못했습니다. 저장소 상태를 확인해 주세요.');
  }

  var saved = await updateJob(id, function (j) {
    if (j.status === 'cancelled') return null;
    /* 이전 결과 파일이 있으면 지운다(재작업). */
    if (j.resultFileId && j.resultFileId !== resultId) { try { deleteSamdoFile(j.resultFileId); } catch (e) {} }
    j.attempts = (j.attempts || []).concat([attempt]);
    j.resultFileId = resultId;
    j.resultMime = outMime;
    j.resultBytes = outBuf.length;
    j.resultWidth = outDim ? outDim.width : null;
    j.resultHeight = outDim ? outDim.height : null;
    j.costUsd = Math.round(((Number(j.costUsd) || 0) + (Number(attempt.costUsd) || 0)) * 100000) / 100000;
    j.status = 'reviewing';
    j.reviewStatus = 'pending';
    return j;
  });
  if (!saved.ok) {
    await deleteSamdoFile(resultId);
    return sendJson(res, 409, { ok: false, code: 'SAMDO_CANCELLED', error: '취소된 작업입니다.' });
  }
  await indexPut(summaryOf(saved.job));
  await bumpStats(ymNow(), { calls: 1, costUsd: attempt.costUsd, model: attempt.model, siteId: job.projectId });

  return sendJson(res, 200, { ok: true, job: saved.job, next: 'review', ms: call.ms });
}

async function failJob(id, res, code, message) {
  var r = await updateJob(id, function (j) {
    if (j.status === 'completed' || j.status === 'cancelled') return null;
    j.failedStage = j.status;   /* 어느 단계에서 멈췄는지 화면에 그대로 보여 준다 */
    j.status = 'failed';
    j.errorCode = String(code || 'SAMDO_FAILED');
    j.errorMessage = String(message || '실패했습니다.').slice(0, 400);
    j.completedAt = new Date().toISOString();
    return j;
  });
  var job = (r && r.job) || null;
  if (job) await indexPut(summaryOf(job));
  return sendJson(res, 200, { ok: false, code: code, error: message, job: job });
}

/* ------------------------------------------------ 검수 */

async function handleReview(req, res, id, cfg, providers) {
  var job = await readJob(id);
  if (!job) return sendJson(res, 404, { ok: false, code: 'SAMDO_NOT_FOUND', error: '작업을 찾지 못했습니다.' });
  if (!job.resultFileId) {
    return sendJson(res, 409, { ok: false, code: 'SAMDO_NO_RESULT', error: '검수할 결과 이미지가 없습니다.' });
  }
  if (job.reviewStatus === 'done') {
    return sendJson(res, 200, { ok: true, job: job, review: job.review, already: true });
  }
  if (job.reviewStatus === 'running' && job.status === 'reviewing') {
    var age = Date.now() - (Date.parse(job.updatedAt || '') || 0);
    if (age < REVIEW_STALE_MS / 2) return sendJson(res, 409, { ok: false, code: 'SAMDO_BUSY', error: '검수가 진행 중입니다.', job: job });
  }
  if (!providers.review || providers.review.provider === 'off') {
    var off = await updateJob(id, function (j) {
      j.reviewStatus = 'unavailable';
      j.status = 'completed';
      j.completedAt = new Date().toISOString();
      j.review = {
        method: 'ai-visual',
        verdict: 'unavailable',
        scores: {},
        notes: {},
        disclaimer: '검수 모델이 설정되지 않아 AI 검수를 하지 않았습니다. 실제 기하 측정도 아닙니다.',
        errorMessage: '검수 공급자가 꺼져 있습니다.'
      };
      return j;
    });
    if (off.ok && off.job) await indexPut(summaryOf(off.job));
    return sendJson(res, 200, { ok: true, job: (off.job || job), review: (off.job || job).review, skipped: true });
  }

  await updateJob(id, function (j) {
    if (j.status !== 'reviewing') return null;
    j.reviewStatus = 'running';
    return j;
  });

  var src = await readSamdoFile(job.sourceFileId);
  var out = await readSamdoFile(job.resultFileId);
  if (!src || !src.base64 || !out || !out.base64) {
    return sendJson(res, 409, { ok: false, code: 'SAMDO_NO_IMAGE', error: '원본 또는 결과 이미지를 읽지 못해 검수할 수 없습니다.' });
  }
  var prompt = buildReviewPrompt(job, job.engineVersion);
  var reviewCall;
  if (providers.review.provider === 'gemini') {
    reviewCall = await geminiReview({
      key: providers.review.key,
      prompt: prompt,
      originalBase64: src.base64,
      originalMime: src.type || 'image/png',
      resultBase64: out.base64,
      resultMime: job.resultMime || 'image/png',
      model: providers.review.model,
      timeoutMs: REVIEW_TIMEOUT_MS
    });
  } else {
    reviewCall = await openaiReview({
      prompt: prompt,
      originalBase64: src.base64,
      originalMime: src.type || 'image/png',
      resultBase64: out.base64,
      resultMime: job.resultMime || 'image/png',
      model: providers.review.model,
      timeoutMs: REVIEW_TIMEOUT_MS
    });
  }

  var review = null;
  if (reviewCall.ok) {
    review = normalizeReview(reviewCall.review, job.engineVersion);
    review.model = reviewCall.model;
    review.ms = reviewCall.ms || 0;
  } else {
    review = {
      method: 'ai-visual',
      verdict: 'unavailable',
      scores: {},
      notes: {},
      disclaimer: 'AI 검수를 마치지 못했습니다. 실제 기하 측정이 아닙니다.',
      errorCode: reviewCall.code || 'SAMDO_REVIEW_ERROR',
      errorMessage: String(reviewCall.message || '').slice(0, 300)
    };
  }

  var done = await updateJob(id, function (j) {
    j.review = review;
    j.reviewStatus = review.verdict === 'unavailable' ? 'unavailable' : 'done';
    j.status = 'completed';
    j.completedAt = new Date().toISOString();
    return j;
  });
  var finalJob = (done && done.job) || job;
  await indexPut(summaryOf(finalJob));
  await bumpStats(ymNow(), { completed: 1, structuralFail: review.verdict === 'structural_fail' ? 1 : 0 });

  /* 구조 검수 실패 → 제한적 자동 재시도(설정이 켜져 있고 횟수가 남았을 때만) */
  var autoRetry = false;
  if (review.verdict === 'structural_fail' && cfg.autoRetryOnStructuralFail
      && (Number(finalJob.retryCount) || 0) < (Number(cfg.maxRetries) || 0)) {
    var fresh = await readJob(id);
    var stats = await readStats(ymNow());
    var withinCost = !(Number(cfg.monthlyCostLimitUsd) > 0 && stats.costUsd + estimateCost(cfg.quality, cfg.size) > Number(cfg.monthlyCostLimitUsd));
    if (fresh && withinCost && TERMINAL.indexOf(fresh.status) >= 0) {
      var re = await updateJob(id, function (j) {
        j.retryCount = (Number(j.retryCount) || 0) + 1;
        j.status = 'queued';
        j.reviewStatus = '';
        j.errorCode = '';
        j.errorMessage = '';
        return j;
      });
      if (re.ok && re.job) { autoRetry = true; await indexPut(summaryOf(re.job)); finalJob = re.job; }
    }
  }

  return sendJson(res, 200, { ok: true, job: finalJob, review: review, autoRetry: autoRetry });
}

/* ------------------------------------------------ 재시도 · 취소 · 현장 저장 */

async function handleRetry(req, res, id, cfg) {
  var job = await readJob(id);
  if (!job) return sendJson(res, 404, { ok: false, code: 'SAMDO_NOT_FOUND', error: '작업을 찾지 못했습니다.' });
  if (RUNNING.indexOf(job.status) >= 0 || job.status === 'reviewing') {
    return sendJson(res, 409, { ok: false, code: 'SAMDO_BUSY', error: '실행 중인 작업은 끝난 뒤 재작업할 수 있습니다.' });
  }
  var max = Number(cfg.maxRetries) || 0;
  if ((Number(job.retryCount) || 0) >= max + 1) {
    return sendJson(res, 429, { ok: false, code: 'SAMDO_RETRY_LIMIT', error: '재작업 횟수를 넘었습니다(설정: ' + max + '회).' });
  }
  var today = await countToday();
  if (today >= Number(cfg.dailyJobsLimit || 20)) {
    return sendJson(res, 429, { ok: false, code: 'SAMDO_DAILY_LIMIT', error: '오늘 작업 한도를 모두 썼습니다.' });
  }
  var r = await updateJob(id, function (j) {
    if (RUNNING.indexOf(j.status) >= 0 || j.status === 'reviewing') return null;
    j.retryCount = (Number(j.retryCount) || 0) + 1;
    j.status = 'queued';
    j.reviewStatus = '';
    j.errorCode = '';
    j.errorMessage = '';
    j.completedAt = '';
    return j;
  });
  if (!r.ok) return sendJson(res, 409, { ok: false, code: 'SAMDO_BUSY', error: '이미 실행 중입니다.' });
  await indexPut(summaryOf(r.job));
  return sendJson(res, 200, { ok: true, job: r.job });
}

async function handleCancel(req, res, id) {
  var job = await readJob(id);
  if (!job) return sendJson(res, 404, { ok: false, code: 'SAMDO_NOT_FOUND', error: '작업을 찾지 못했습니다.' });
  if (TERMINAL.indexOf(job.status) >= 0) {
    return sendJson(res, 409, { ok: false, code: 'SAMDO_ALREADY_DONE', error: '이미 끝난 작업입니다(' + job.status + ').' });
  }
  var r = await updateJob(id, function (j) {
    if (TERMINAL.indexOf(j.status) >= 0) return null;
    j.status = 'cancelled';
    j.cancelledAt = new Date().toISOString();
    j.errorCode = 'SAMDO_CANCELLED';
    j.errorMessage = '사용자가 취소했습니다.';
    return j;
  });
  if (!r.ok) return sendJson(res, 409, { ok: false, code: 'SAMDO_ALREADY_DONE', error: '이미 끝난 작업입니다.' });
  await indexPut(summaryOf(r.job));
  await bumpStats(ymNow(), { cancelled: 1 });
  return sendJson(res, 200, { ok: true, job: r.job });
}

async function handleSave(req, res, id) {
  var job = await readJob(id);
  if (!job) return sendJson(res, 404, { ok: false, code: 'SAMDO_NOT_FOUND', error: '작업을 찾지 못했습니다.' });
  if (job.status !== 'completed' || !job.resultFileId) {
    return sendJson(res, 409, { ok: false, code: 'SAMDO_NOT_READY', error: '완료된 결과만 현장 이력에 저장할 수 있습니다.' });
  }
  var r = await updateJob(id, function (j) {
    j.savedAt = new Date().toISOString();
    return j;
  });
  if (r.ok && r.job) await indexPut(summaryOf(r.job));
  return sendJson(res, 200, { ok: true, job: (r.job || job) });
}

/* ============================================================ 엔트리 */

export default async function handler(req, res) {
  await prepareAuth();

  var method = String(req.method || 'GET').toUpperCase();
  var path = pathOf(req);

  /* 인증 — 모든 경로가 관리자 토큰을 요구한다(고객·시공자 링크에서는 열리지 않는다). */
  var token = bearer(req);
  var body = null;
  if (method !== 'GET' && method !== 'DELETE') {
    try {
      body = await readJsonBody(req);
    } catch (e) {
      if (e && (e.code === 'BODY_TOO_LARGE' || e.message === 'BODY_TOO_LARGE')) {
        return sendJson(res, 413, { ok: false, error: '파일이 너무 큽니다. 원본은 3MB 이하로 줄여 주세요.' });
      }
      return sendJson(res, 400, { ok: false, error: '잘못된 요청입니다.' });
    }
    if (!token && body && typeof body.token === 'string') token = body.token;
  }
  if (!verifyAdminToken(token)) {
    return sendJson(res, 401, { ok: false, error: '편집 권한이 없습니다.' });
  }

  var cfg = await readConfig();
  var seg = path.split('/').filter(Boolean);
  var head = seg[0] || '';

  /* 기능 플래그 — 꺼져 있으면 상태·설정 조회만 열고 나머지는 403. */
  /* 기능 플래그 — 꺼져 있으면 상태·설정·엔진·ComfyUI 연결 테스트만 열고 나머지는 403.
     연결 테스트를 막으면 꺼진 상태에서 다시 켜고 고칠 수가 없다. */
  if (!cfg.enabled && head !== 'status' && head !== 'config' && head !== 'engines' && head !== 'comfy_test' && head !== 'comfy-test') {
    return sendJson(res, 403, { ok: false, code: 'SAMDO_DISABLED', error: 'SAMDO 모듈이 꺼져 있습니다. 엔진 설정에서 켤 수 있습니다.' });
  }

  var providers = await resolveProviders(cfg);

  if (head === '' || head === 'status') {
    if (method !== 'GET') return sendJson(res, 405, { ok: false, error: 'Method Not Allowed' });
    return handleStatus(req, res, cfg);
  }
  if (head === 'engines') return handleEngines(req, res, cfg, path, method, body);
  if (head === 'config') return handleConfig(req, res, cfg, method, body);
  if (head === 'comfy_test' || head === 'comfy-test') return handleComfyTest(req, res, body, cfg);
  if (head === 'comfy_status' || head === 'comfy-status') return handleComfyStatus(req, res, body, cfg);
  if (head === 'stats') {
    if (method !== 'GET') return sendJson(res, 405, { ok: false, error: 'Method Not Allowed' });
    var st = await readStats(String(q(req, 'ym') || ymNow()));
    return sendJson(res, 200, { ok: true, stats: st, limitUsd: cfg.monthlyCostLimitUsd, dailyLimit: cfg.dailyJobsLimit });
  }
  if (head === 'upload') {
    if (method !== 'POST') return sendJson(res, 405, { ok: false, error: 'Method Not Allowed' });
    return handleUpload(req, res, body || {}, cfg);
  }
  if (head === 'files') {
    if (method !== 'GET') return sendJson(res, 405, { ok: false, error: 'Method Not Allowed' });
    return handleFile(req, res, cfg);
  }
  if (head === 'jobs') {
    if (seg.length === 1) {
      if (method === 'GET') return handleJobsList(req, res);
      if (method === 'POST') return handleCreateJob(req, res, body || {}, cfg, providers);
      return sendJson(res, 405, { ok: false, error: 'Method Not Allowed' });
    }
    var id = cleanId(seg[1]);
    if (!id) return sendJson(res, 400, { ok: false, error: '작업 ID가 올바르지 않습니다.' });
    var sub = seg[2] || '';
    if (!sub) {
      if (method === 'GET') return handleGetJob(req, res, id);
      if (method === 'DELETE') return handleDeleteJob(req, res, id);
      return sendJson(res, 405, { ok: false, error: 'Method Not Allowed' });
    }
    if (method !== 'POST') return sendJson(res, 405, { ok: false, error: 'Method Not Allowed' });
    if (sub === 'run') return handleRun(req, res, id, cfg, providers);
    /* v41.1 — 구조 일치율 보고 + 자동 1회 재시도 */
    if (sub === 'structure') return handleComfyStructure(req, res, id, body, cfg, providers);
    if (sub === 'review') return handleReview(req, res, id, cfg, providers);
    if (sub === 'retry') return handleRetry(req, res, id, cfg);
    if (sub === 'cancel') return handleCancel(req, res, id);
    if (sub === 'save') return handleSave(req, res, id);
    return sendJson(res, 404, { ok: false, error: '없는 경로입니다.' });
  }
  return sendJson(res, 404, { ok: false, error: '없는 경로입니다.' });
}
