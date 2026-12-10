// SAMDO — 작업 상태·목록·설정·사용량 저장 (Upstash Redis, 기존 lib/store.js 위에서)
//
// 키 네임스페이스(명령서 8장)
//   hhauz:samdo:job:{jobId}     작업 한 건의 JSON
//   hhauz:samdo:index           최근 작업 요약 목록(최대 600건, 최신이 앞) — 목록·중복 확인·통계 계산용
//   hhauz:samdo:stats:{ym}      월별 사용량·비용
//   hhauz:samdo:config          관리자 설정 + 기능 플래그
//   hhauz:f:samdo:{fileId}      원본·결과 이미지(base64, 기존 파일 저장 구조)
//
// 기존 앱의 상태(hhauz:state)와 파일(hhauz:f:photo:*)은 절대 건드리지 않는다.
// 값이 40만 자를 넘으면 lib/store.js 가 알아서 청크로 나눠 저장한다.

import { randomBytes } from 'node:crypto';
import {
  readKey, writeKey, deleteKey, compareAndSetKey,
  readFile, writeFile, deleteFile
} from '../store.js';

const P = 'hhauz:samdo';
const JOB_KEY = (id) => P + ':job:' + id;
const INDEX_KEY = P + ':index';
const STATS_KEY = (ym) => P + ':stats:' + ym;
const CONFIG_KEY = P + ':config';

export const IDEM_WINDOW_MS = 30 * 60 * 1000; /* 같은 요청으로 보는 시간 — 이 안의 중복은 같은 작업을 돌려준다 */
export const INDEX_MAX = 600;

/* ============================================================ 기본 설정 */

export const DEFAULT_CONFIG = {
  enabled: true,
  allowClientShare: false,
  engineVersion: '1.1.0',
  imageProvider: 'auto',        /* auto | openai | gemini | comfyui */
  imageModel: '',               /* 비우면 엔진 기본값 */
  /* v40.79 — 대표님 PC 의 ComfyUI 주소(Cloudflare Tunnel). 비어 있으면 ComfyUI 를 쓰지 않는다. */
  comfyuiUrl: '',
  /* PC 키트가 깔아 두는 모델 파일명. 대표님 PC 파일명이 다르면 관리자 API 로 바꿔 넣을 수 있다. */
  comfyModels: {},
  /* v40.83 — ComfyUI 엔진: auto(Qwen 이 깔려 있으면 Qwen) | sdxl | qwen · 공간 사진 자동 인식 */
  comfyEngine: 'auto',
  sceneAnalysis: true,
  reviewProvider: 'auto',       /* auto | gemini | openai | off */
  reviewModel: '',
  size: '1536x1024',
  quality: 'medium',
  autoRetryOnStructuralFail: true,
  maxRetries: 1,
  dailyJobsLimit: 20,
  monthlyCostLimitUsd: 20,
  maxSourceBytes: 3 * 1024 * 1024,
  updatedAt: '',
  updatedBy: ''
};

export function configDefaults() { return Object.assign({}, DEFAULT_CONFIG); }

export async function readConfig() {
  var raw = null;
  try { raw = await readKey(CONFIG_KEY); } catch (e) { raw = null; }
  var saved = null;
  if (raw) { try { saved = JSON.parse(raw); } catch (e) { saved = null; } }
  var cfg = Object.assign({}, DEFAULT_CONFIG, (saved && typeof saved === 'object') ? saved : {});
  /* 환경변수로 강제로 끌 수 있다 — 배포 사고 때 코드 수정 없이 모듈만 차단(명령서 17장). */
  if (String(process.env.SAMDO_ENABLED || '').toLowerCase() === '0') cfg.enabled = false;
  return cfg;
}

export async function writeConfig(cfg, by) {
  var next = Object.assign({}, DEFAULT_CONFIG, cfg || {});
  next.updatedAt = new Date().toISOString();
  next.updatedBy = String(by || 'admin').slice(0, 40);
  await writeKey(CONFIG_KEY, JSON.stringify(next));
  return next;
}

/* ============================================================ 작업 */

export function newJobId() {
  return 'sd-' + Date.now().toString(36) + '-' + randomBytes(6).toString('hex');
}

export function newFileId() {
  return randomBytes(16).toString('hex');
}

export function cleanId(v) {
  return (typeof v === 'string' && /^[0-9a-z-]{8,64}$/i.test(v)) ? v : '';
}

export async function readJob(id) {
  var clean = cleanId(id);
  if (!clean) return null;
  var raw = null;
  try { raw = await readKey(JOB_KEY(clean)); } catch (e) { raw = null; }
  if (!raw) return null;
  try { return JSON.parse(raw); } catch (e) { return null; }
}

export async function writeJob(job) {
  if (!job || !cleanId(job.id)) throw new Error('작업 ID가 없습니다.');
  job.updatedAt = new Date().toISOString();
  await writeKey(JOB_KEY(job.id), JSON.stringify(job));
  return job;
}

/*
 * 작업 한 건을 읽어 고쳐 쓴다. 여러 요청이 겹칠 때를 대비해 리비전(rev)을 확인한다.
 *   fn(job) 이 null 을 돌려주면 저장하지 않는다(변경 없음).
 * 다른 요청이 먼저 고쳤으면 conflict:true — 부른 쪽이 다시 읽어 판단한다.
 */
export async function updateJob(id, fn) {
  for (var attempt = 0; attempt < 3; attempt++) {
    var job = await readJob(id);
    if (!job) return { ok: false, notfound: true };
    var before = job.rev || 0;
    var out = await fn(job);
    if (out === null) return { ok: true, job: job, unchanged: true };
    job.rev = before + 1;
    var again = await readJob(id);
    if (!again || (again.rev || 0) !== before) {
      if (attempt === 2) return { ok: false, conflict: true, job: again };
      continue;
    }
    await writeJob(job);
    return { ok: true, job: job };
  }
  return { ok: false, conflict: true };
}

export async function deleteJobRecord(id) {
  var clean = cleanId(id);
  if (!clean) return false;
  await deleteKey(JOB_KEY(clean));
  return true;
}

/* ============================================================ 목록(index) */

export function summaryOf(job) {
  return {
    id: job.id,
    siteId: job.projectId || '',
    siteName: job.siteName || '',
    status: job.status,
    taskType: job.taskType,
    taskLabel: job.taskLabel || '',
    engineVersion: job.engineVersion,
    createdAt: job.createdAt,
    completedAt: job.completedAt || '',
    resultFileId: job.resultFileId || '',
    sourceFileId: job.sourceFileId || '',
    verdict: (job.review && job.review.verdict) || '',
    costUsd: Number(job.costUsd) || 0,
    retryCount: Number(job.retryCount) || 0,
    idempotencyKey: job.idempotencyKey || '',
    userId: job.userId || ''
  };
}

async function readIndex() {
  var raw = null;
  try { raw = await readKey(INDEX_KEY); } catch (e) { raw = null; }
  if (!raw) return { list: [], raw: null };
  var list = null;
  try { list = JSON.parse(raw); } catch (e) { list = null; }
  return { list: Array.isArray(list) ? list : [], raw: raw };
}

/* 목록 맨 앞에 넣는다. 다른 요청과 겹치면 다시 읽어 합친다(CAS). */
export async function indexPut(entry) {
  for (var attempt = 0; attempt < 4; attempt++) {
    var got = await readIndex();
    var list = got.list.filter(function (x) { return x && x.id !== entry.id; });
    list.unshift(entry);
    if (list.length > INDEX_MAX) list = list.slice(0, INDEX_MAX);
    var next = JSON.stringify(list);
    var res = await compareAndSetKey(INDEX_KEY, got.raw, next);
    if (res && res.ok) return true;
  }
  return false;
}

export async function indexRemove(id) {
  for (var attempt = 0; attempt < 4; attempt++) {
    var got = await readIndex();
    var list = got.list.filter(function (x) { return x && x.id !== id; });
    var next = JSON.stringify(list);
    var res = await compareAndSetKey(INDEX_KEY, got.raw, next);
    if (res && res.ok) return true;
  }
  return false;
}

export async function indexAll() {
  var got = await readIndex();
  return got.list;
}

/* 필터 — 현장·상태·기간. 최신순. */
export async function indexQuery(opts) {
  var o = opts || {};
  var list = await indexAll();
  var from = String(o.from || '').slice(0, 10);
  var to = String(o.to || '').slice(0, 10);
  var out = list.filter(function (j) {
    if (!j) return false;
    if (o.siteId && j.siteId !== o.siteId) return false;
    if (o.status && j.status !== o.status) return false;
    var d = String(j.createdAt || '').slice(0, 10);
    if (from && d < from) return false;
    if (to && d > to) return false;
    return true;
  });
  var limit = Math.max(1, Math.min(200, Number(o.limit) || 60));
  return { total: out.length, items: out.slice(0, limit) };
}

/* 30분 안의 같은 멱등키 = 같은 작업(중복 요청 방지). */
export async function findByIdempotency(key) {
  if (!key) return null;
  var list = await indexAll();
  var now = Date.now();
  for (var i = 0; i < list.length; i++) {
    var j = list[i];
    if (!j || j.idempotencyKey !== key) continue;
    var t = Date.parse(j.createdAt || '') || 0;
    if (now - t > IDEM_WINDOW_MS) continue;
    return j;
  }
  return null;
}

/* 오늘 만든 작업 수(일일 한도 확인용) — 실패·취소는 세지 않는다. */
export async function countToday() {
  var today = new Date().toISOString().slice(0, 10);
  var list = await indexAll();
  var n = 0;
  for (var i = 0; i < list.length; i++) {
    var j = list[i] || {};
    if (String(j.createdAt || '').slice(0, 10) !== today) continue;
    if (j.status === 'failed' || j.status === 'cancelled') continue;
    n++;
  }
  return n;
}

/* ============================================================ 사용량 · 비용 */

export function ymNow() { return new Date().toISOString().slice(0, 7); }

export async function readStats(ym) {
  var month = String(ym || ymNow()).slice(0, 7);
  var raw = null;
  try { raw = await readKey(STATS_KEY(month)); } catch (e) { raw = null; }
  var got = null;
  if (raw) { try { got = JSON.parse(raw); } catch (e) { got = null; } }
  var base = got && typeof got === 'object' ? got : {};
  return {
    ym: month,
    jobs: Number(base.jobs) || 0,
    completed: Number(base.completed) || 0,
    failed: Number(base.failed) || 0,
    cancelled: Number(base.cancelled) || 0,
    structuralFail: Number(base.structuralFail) || 0,
    calls: Number(base.calls) || 0,
    costUsd: Math.round((Number(base.costUsd) || 0) * 10000) / 10000,
    byModel: (base.byModel && typeof base.byModel === 'object') ? base.byModel : {},
    bySite: (base.bySite && typeof base.bySite === 'object') ? base.bySite : {},
    raw: raw
  };
}

/*
 * 월별 카운터를 더한다. CAS 로 다시 시도하므로 여러 요청이 겹쳐도 잃지 않는다.
 *   patch = { jobs:1, completed:1, calls:1, costUsd:0.06, model:'gpt-image-2.6-sunburst', siteId:'...' }
 */
export async function bumpStats(ym, patch) {
  var month = String(ym || ymNow()).slice(0, 7);
  var p = patch || {};
  for (var attempt = 0; attempt < 5; attempt++) {
    var cur = await readStats(month);
    var next = {
      jobs: cur.jobs + (Number(p.jobs) || 0),
      completed: cur.completed + (Number(p.completed) || 0),
      failed: cur.failed + (Number(p.failed) || 0),
      cancelled: cur.cancelled + (Number(p.cancelled) || 0),
      structuralFail: cur.structuralFail + (Number(p.structuralFail) || 0),
      calls: cur.calls + (Number(p.calls) || 0),
      costUsd: Math.round((cur.costUsd + (Number(p.costUsd) || 0)) * 10000) / 10000,
      byModel: Object.assign({}, cur.byModel),
      bySite: Object.assign({}, cur.bySite)
    };
    if (p.model) next.byModel[p.model] = (Number(next.byModel[p.model]) || 0) + (Number(p.calls) || 1);
    if (p.siteId) {
      var row = next.bySite[p.siteId] || { jobs: 0, costUsd: 0 };
      next.bySite[p.siteId] = {
        jobs: (Number(row.jobs) || 0) + (Number(p.jobs) || 0),
        costUsd: Math.round(((Number(row.costUsd) || 0) + (Number(p.costUsd) || 0)) * 10000) / 10000
      };
    }
    var res = await compareAndSetKey(STATS_KEY(month), cur.raw, JSON.stringify(next));
    if (res && res.ok) return next;
  }
  return null;
}

/* ============================================================ 파일 */

export const FILE_KIND = 'samdo';

export async function readSamdoFile(id) {
  var clean = cleanId(id);
  if (!clean) return null;
  try { return await readFile(FILE_KIND, clean); } catch (e) { return null; }
}

export async function writeSamdoFile(id, base64, contentType) {
  await writeFile(FILE_KIND, id, base64, contentType);
  return id;
}

export async function deleteSamdoFile(id) {
  var clean = cleanId(id);
  if (!clean) return;
  try { await deleteFile(FILE_KIND, clean); } catch (e) {}
}
