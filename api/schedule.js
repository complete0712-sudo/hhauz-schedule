// 오하우 현장공정표 — Vercel Serverless Function + Vercel Blob (v5)
// GET  /api/schedule  : 전체 현장·공정 조회 (누구나, 읽기 전용 — 정산 금액/계약서는 관리자에게만)
// POST /api/schedule  : action=login | session | unlock-site | add-photo-tag |
//                       create-site | update-site | delete-site | reorder-sites | client-link | save-tasks | toggle-task |
//                       save-payments | save-contracts | save-workorders | replace-file |
//                       delete-photo-tag | add-expense | update-expense | delete-expense | set-contract-total
// v39.85 팀 캘린더 · 사내 신청서:
//   save-team-event | delete-team-event | save-team-member | delete-team-member |
//   save-team-label | delete-team-label | save-team-request | set-team-request-status | delete-team-request
//   신청서(연차·병가·경조사)를 저장하면 같은 기간의 달력 일정이 서버에서 함께 생성·수정·삭제된다.
// 손익정산(finance: 계약 총액·지출 내역)은 관리자 응답에만 실린다 — 고객·시공자 응답에서는 통째로 빠진다.
// replace-file 은 낙서(주석)를 합성해 새로 올린 파일 id로 기존 항목을 갈아끼우고, 그 이미지의 태그를 옮긴다.
// add-photo-tag 는 관리자 토큰이 없어도 해당 현장의 동·호수 열람 토큰이 있으면 허용한다(고객 태그).
// 시공자(반장님) 쓰기 — X-Partner-Site·X-Partner-Key 헤더로 그 현장만:
//   partner-add-task-photo(마감사진 한 장 붙이기) · partner-set-as-status | update-as-request(상태만 assigned↔done)
//   그 밖의 액션은 403. 현장·공정·정산·계약·삭제·금액·노출 설정은 열지 않는다.

import { createHash, timingSafeEqual, randomBytes, randomUUID } from 'node:crypto';
import {
  readStateSnapshot, writeState,
  deleteFile as deleteStoredFile, deleteFiles as deleteStoredFiles, writeFile as writeStoredFile,
  storageUsage, measureStoredBytes, fileKey, valueExists,
  incrCounter, getCounter, resetCounter, readStateRev
} from '../lib/store.js';
import { notifySite } from '../lib/push.js';
import { stateFileSets } from '../lib/filerefs.js';
import {
  pinConfig, prepareAuth, authReady,
  issueAdminToken, verifyAdminToken, issueSiteToken, verifySiteToken,
  loginLock, noteLoginFailure, clearLoginFailures, LOGIN_MAX, rotateTokenEpoch,
  ADMIN_TTL_MS
} from '../lib/auth.js';

/* 무료 플랜 저장소 한도 — 관리자 화면에 사용량·퍼센트를 보여 준다. */
const STORAGE_LIMIT = 250 * 1024 * 1024;

const LIMITS = {
  name: 80,
  pyeong: 40,
  assignee: 30,
  workerName: 40,
  workerTitle: 20,
  memo: 500,
  payMemo: 120,
  sites: 40,
  tasks: 60,
  photos: 20,
  contracts: 10,
  workOrders: 20,
  workOrderMemo: 1500,
  lobbyPin: 24,
  doorPin: 24,
  managerPhone: 30,
  managerName: 40,
  managerTitle: 20,
  expenses: 300,  expenseCategory: 40,
  expenseVendor: 40,
  expenseMemo: 200,
  expenseReceipts: 5,
  /* v39.69 — 회사 입금 계좌(설정) · AS 보수 비용 */
  bankName: 40,
  accountNo: 40,
  accountHolder: 40,
  asRepairVendor: 40,
  asRepairMemo: 200,
  /* v39.85 — 팀 캘린더 · 사내 신청서 */
  teamEvents: 800,
  teamMembers: 60,
  teamLabels: 40,
  teamRequests: 600,
  teamTitle: 60,
  teamPlace: 80,
  teamMemo: 1000,
  teamTodos: 30,
  /* v40.46 — 견적서(계약·정산). 현장·계약·손익과 섞이지 않는 독립 목록. */
  estimates: 60,
  estItems: 400,
  estChanges: 80,
  teamTodoText: 120,
  teamMemberName: 20,
  teamReason: 300,
  teamHandover: 300,
  tagsPerFile: 30,
  tagText: 40,
  tagBy: 20,
  annotationsPerFile: 60,
  annotationPoints: 400,
  annotationText: 120,
  annotationColor: 7,
  /* 현장 주소 */
  address: 120,
  /* 추가공사·변경 (고객 손가락 서명) */
  changes: 40,
  changeTitle: 60,
  changeDetail: 600,
  changeBy: 20,
  /* AS·하자 접수 */
  asRequests: 60,
  asLocation: 80,
  asProcess: 40,
  asSymptom: 1000,
  asNote: 300,
  asMemo: 600,
  asPhone: 30,
  asPhotos: 5,
  body: 512 * 1024
};

/* 정산 항목 — 가계약금·착수금(예전 이름 선금)·중도금·잔금. 예전 저장값과 호환된다. */
const PAY_KEYS = ['preDeposit', 'deposit', 'interim', 'balance'];
const PAY_LABEL = { preDeposit: '가계약금', deposit: '착수금', interim: '중도금', balance: '잔금' };
const MAX_EXTRA_INTERIMS = 10;
/* AS·하자 접수 진행 상태 — 접수됨 / 시공자 전달 / 처리 완료 (라벨은 AS_STATUS_LABEL) */
const AS_STATUS = ['received', 'assigned', 'done'];
/* 고객 수정 요청(태그) 처리 상태 — 접수 / 확인 / 작업 중 / 완료 */
const TAG_STATUS = ['received', 'checking', 'working', 'done'];
const TAG_HISTORY_MAX = 30;
/* 고객 서명 PNG dataURL — 캔버스 서명 한 장(보통 20~80KB)을 담는다. */
const SIGNATURE_RE = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/;
const MAX_SIGNATURE_CHARS = 400 * 1024;
const MAX_AMOUNT = 999999999999;
/* 증빙구분 — tax: 세금계산서(부가세 10%) · withholding: 원천징수 3.3% · simple: 간이영수증·현금 · card: 카드·기타 */
const PROOF_TYPES = ['tax', 'withholding', 'simple', 'card'];
const WITHHOLDING_RATE = 0.033;
const CONTRACT_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];
const WORK_ORDER_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];

const STANDARD = [
  ['철거', 2], ['설비·방수', 3], ['창호', 1], ['목공', 5], ['전기·조명', 2],
  ['타일', 4], ['필름', 1], ['도배·도장', 3], ['마루', 1], ['가구·중문', 2], ['입주청소', 1]
];

function send(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
  res.end(JSON.stringify(body));
}

function nowIso() { return new Date().toISOString(); }
function pad2(n) { return String(n).padStart(2, '0'); }

/* ================= Web Push 알림 (v36) =================
   저장이 끝난 뒤, 실제로 값이 바뀐 경우에만 부른다.
   lib/push.js 의 notifySite 는 실패해도 예외를 던지지 않으므로 저장 응답을 깨지 않는다. */

function wonText(n) {
  return String(Math.max(0, Math.round(Number(n) || 0))).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

function pushSiteOf(doc, siteId) {
  const site = findSite(doc, siteId);
  if (!site) return null;
  return { id: site.id, name: site.name || '현장', clientKey: site.clientKey || '', partnerKey: site.partnerKey || '' };
}

function pushSiteName(site) {
  return (site && site.name) ? site.name : '현장';
}

const AS_STATUS_LABEL = { received: '접수됨', assigned: '시공자 전달', done: '처리 완료' };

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

/* 실제로 있는 날짜만 — 2026-13-40 같은 값은 빈 값으로 돌린다. */
function cleanDay(value) {
  const s = cleanDate(value);
  if (!s) return '';
  const y = Number(s.slice(0, 4)), m = Number(s.slice(5, 7)), d = Number(s.slice(8, 10));
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d) ? s : '';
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

/*
 * 시공자(협력업체) 전용 링크 키 — 현장마다 하나, 24자(혼동하기 쉬운 0·1·l·o 제외).
 * 링크를 아는 사람만 그 현장 하나를 볼 수 있고, 다른 현장은 서버가 아예 내려주지 않는다.
 */
const PARTNER_KEY_RE = /^[a-z0-9]{16,64}$/;

function newPartnerKey() {
  const alphabet = 'abcdefghijkmnpqrstuvwxyz23456789';
  const bytes = randomBytes(24);
  let s = '';
  for (let i = 0; i < 24; i++) s += alphabet[bytes[i] % alphabet.length];
  return s;
}

/* 고객 전용 링크 키 — 현장 하나만 여는 링크(?c=). 형식은 시공자 키와 같다. */
function newClientKey() {
  return newPartnerKey();
}

/* 키가 없는 현장(이 기능 이전에 만든 현장)에 키를 채운다 — 채웠으면 true. */
function ensurePartnerKeys(doc) {
  let changed = false;
  for (const s of doc.sites || []) {
    if (!s.partnerKey) { s.partnerKey = newPartnerKey(); changed = true; }
    if (!s.clientKey) { s.clientKey = newClientKey(); changed = true; }
  }
  return changed;
}

function findSiteByClientKey(doc, raw) {
  const key = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (!key || !PARTNER_KEY_RE.test(key)) return null;
  for (const s of doc.sites || []) {
    if (s.clientKey && safeEqual(s.clientKey, key)) return s;
  }
  return null;
}

/* 전화번호 — 숫자·+·-·괄호·공백만 남긴다. */
function cleanPhone(value) {
  if (typeof value !== 'string') return '';
  const out = value.replace(/[^0-9+\-() ]/g, '').trim();
  return out.slice(0, 30);
}

function cleanAmount(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.min(Math.round(n), MAX_AMOUNT);
}

function cleanPayItem(raw) {
  const o = (raw && typeof raw === 'object') ? raw : {};
  return {
    amount: cleanAmount(o.amount),
    date: cleanDate(o.date),
    paid: o.paid === true,
    memo: cleanText(o.memo, LIMITS.payMemo)
  };
}

function cleanPayments(raw) {
  const o = (raw && typeof raw === 'object') ? raw : {};
  const out = { showDatesToClient: o.showDatesToClient === true };
  for (const k of PAY_KEYS) out[k] = cleanPayItem(o[k]);
  /* 중도금 2차부터 — 중도금 1차는 기존 interim, 추가 차수는 이 배열에 순서대로 쌓는다. */
  const extras = Array.isArray(o.extraInterims) ? o.extraInterims.slice(0, MAX_EXTRA_INTERIMS) : [];
  out.extraInterims = [];
  const seen = new Set();
  for (const raw of extras) {
    if (!raw || typeof raw !== 'object') continue;
    const item = cleanPayItem(raw);
    item.id = cleanId(raw.id) || newId('pay');
    if (seen.has(item.id)) item.id = newId('pay');
    seen.add(item.id);
    out.extraInterims.push(item);
  }
  return out;
}

/* 고객 응답에는 중도금 차수의 날짜·입금 여부만 — 금액·메모는 절대 내보내지 않는다. */
function extraInterimsForClient(p) {
  const list = Array.isArray(p && p.extraInterims) ? p.extraInterims : [];
  return list.map((it) => ({ date: cleanDate(it.date), paid: it.paid === true }));
}

/*
 * 손익정산 — 현장별 계약 총액(수동 덮어쓰기)과 지출 내역. 관리자 전용 데이터다.
 *
 * 지출 한 건은 입력값(amountInput · proofType · vatIncluded)만 받고, 공급가·세액·실지급액은
 * 서버가 다시 계산해 저장한다(화면 계산과 어긋난 값이 저장되지 않게).
 *   tax          세금계산서·부가세: 공급가 입력 시 부가세 10%, 총액 입력(포함) 시 역산
 *   withholding  원천징수 3.3%: 총 인건비(세전) 입력 → 원천세 · 실지급. v41.11부터 새로 저장되는
 *                  지출은 세법 절사(소득세 3% 10원 미만 절사 + 지방세 그 10%에서 절사, taxMode 'floor'),
 *                  기존 지출은 종전 3.3% 반올림 유지(대표 결정 — 과거 금액 불변)
 *   simple/card  간이영수증·현금 / 카드·기타: 입력 금액 그대로
 * 손익 지출 기준은 supplyAmount(세전·총 인건비)다. 부가세·원천세는 별도로 쌓아
 * 매입세액·신고·납부액을 따로 볼 수 있게 한다.
 */
function cleanExpenseAmount(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.min(Math.round(n), MAX_AMOUNT);
}

function computeExpense(proofType, amountInput, vatIncluded, taxMode) {
  const amount = cleanExpenseAmount(amountInput);
  if (proofType === 'tax') {
    if (vatIncluded === true) {
      const total = amount;
      const supply = Math.round(total / 1.1);
      return { supplyAmount: supply, taxAmount: total - supply, netPaid: total };
    }
    const supply = amount;
    return { supplyAmount: supply, taxAmount: Math.round(supply * 0.1), netPaid: supply + Math.round(supply * 0.1) };
  }
  if (proofType === 'withholding') {
    const total = amount;
    /* v41.11 — 세법 절사 방식(taxMode 'floor', 대표 결정 2026-12-11): 소득세 3%에서 10원 미만 절사,
       지방소득세는 그 소득세의 10%에서 다시 10원 미만 절사(소득세법 제129조 · 지방세법 제103조의13).
       taxMode 가 없는 기존 지출은 종전 방식(3.3% 반올림)을 그대로 유지한다 — 과거 금액 불변. */
    if (taxMode === 'floor') {
      const income = Math.floor(total * 0.03 / 10) * 10;
      const local = Math.floor(income * 0.1 / 10) * 10;
      const tax = income + local;
      return { supplyAmount: total, taxAmount: tax, netPaid: total - tax };
    }
    const tax = Math.round(total * WITHHOLDING_RATE);
    return { supplyAmount: total, taxAmount: tax, netPaid: total - tax };
  }
  return { supplyAmount: amount, taxAmount: 0, netPaid: amount };
}

function cleanExpense(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const amountInput = cleanExpenseAmount(raw.amountInput);
  if (!amountInput) return null;
  const proofType = PROOF_TYPES.indexOf(raw.proofType) >= 0 ? raw.proofType : 'simple';
  const vatIncluded = proofType === 'tax' && raw.vatIncluded === true;
  /* v41.11 — 원천세 계산 방식. 'floor'(세법 절사)는 새로 저장되는 지출만 갖고, 없는 지출은 종전 반올림. */
  const taxMode = proofType === 'withholding' && raw.taxMode === 'floor' ? 'floor' : '';
  const calc = computeExpense(proofType, amountInput, vatIncluded, taxMode);
  const category = cleanText(raw.category, LIMITS.expenseCategory);
  const asRequestId = cleanId(raw.asRequestId);
  /* v39.70 — AS 보수 비용은 일반 공사 지출과 섞지 않고 `AS 항목 지출 비용`으로 따로 모은다.
     표시(isAs) · AS 연결(asRequestId) · 옛 데이터의 `[AS 보수]` 접두사 중 하나라도 있으면 AS 지출이다. */
  const isAs = raw.isAs === true || !!asRequestId || category.indexOf('[AS 보수]') === 0;
  return {
    id: cleanId(raw.id) || newId('exp'),
    date: cleanDate(raw.date) || kstToday(),
    category,
    vendor: cleanText(raw.vendor, LIMITS.expenseVendor),
    proofType,
    amountInput,
    vatIncluded,
    /* v41.11 — 원천세 절사 방식 지출만 표시를 남긴다(없으면 종전 반올림으로 다시 계산돼도 금액 불변). */
    ...(taxMode ? { taxMode } : {}),
    supplyAmount: calc.supplyAmount,
    taxAmount: calc.taxAmount,
    netPaid: calc.netPaid,
    memo: cleanText(raw.memo, LIMITS.expenseMemo),
    /* v39.69 — 세금계산서 수취 확인: received(수취 완료) · pending(미수취) · ''(해당 없음).
       증빙구분이 세금계산서(tax)인 지출만 값이 남는다. */
    taxStatus: proofType === 'tax' ? (raw.taxStatus === 'received' ? 'received' : 'pending') : '',
    /* v39.69 — AS 보수 비용에서 자동으로 만들어진 지출이면 그 AS id 가 붙는다(중복 방지). */
    asRequestId,
    /* v39.70 — AS 항목 지출 여부. 손익정산에서 일반 공사 지출과 나눠 보여 준다. */
    isAs,
    /* 영수증·계산서 사진 — 선택(없어도 저장). */
    receipts: cleanPhotoListLimit(raw.receipts, LIMITS.expenseReceipts || 5),
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt.slice(0, 40) : nowIso(),
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt.slice(0, 40) : nowIso()
  };
}

function cleanFinance(raw) {
  const o = (raw && typeof raw === 'object') ? raw : {};
  const arr = Array.isArray(o.expenses) ? o.expenses.slice(0, LIMITS.expenses) : [];
  const expenses = [];
  const seen = new Set();
  for (const e of arr) {
    const c = cleanExpense(e);
    if (c && !seen.has(c.id)) { seen.add(c.id); expenses.push(c); }
  }
  /* v38.9 — 공정별 예상 원가(실행예산). { 공정명: 금액 } — 없는 현장도 그대로 호환된다. */
  return { contractTotal: cleanExpenseAmount(o.contractTotal), expenses, budgetByTask: cleanBudgetByTask(o.budgetByTask) };
}

/* 회사 입금 계좌 — `설정`에서 관리자만 저장한다. 입금 안내(카톡·문자) 문구에 그대로 쓰인다. */
function cleanCompanyBank(raw) {
  const o = (raw && typeof raw === 'object') ? raw : {};
  return {
    bankName: cleanText(o.bankName, LIMITS.bankName),
    accountNo: cleanText(o.accountNo, LIMITS.accountNo),
    accountHolder: cleanText(o.accountHolder, LIMITS.accountHolder)
  };
}
/* v40.48 — 홈 카테고리 개인화(이름 · 아이콘 · 순서 · 숨김 · 타일 소속).
   업무 데이터와 무관한 화면 설정이라 값만 정리해 그대로 보관한다. */
function cleanHomeLayout(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.cats)) return null;
  const cats = [];
  const seen = {};
  for (const c of raw.cats.slice(0, 24)) {
    if (!c || typeof c !== 'object') continue;
    const id = String(c.id || '').replace(/[^A-Za-z0-9_.-]/g, '').slice(0, 40);
    if (!id || seen[id]) continue;
    seen[id] = 1;
    const title = String(c.title == null ? '' : c.title).replace(/\s+/g, ' ').trim().slice(0, 20);
    const icon = String(c.icon || '').replace(/[^A-Za-z0-9_]/g, '').slice(0, 24);
    const tiles = Array.isArray(c.tiles)
      ? c.tiles.filter((t) => typeof t === 'string' && t.length > 0 && t.length <= 40).slice(0, 40)
      : [];
    cats.push({ id, title: title || '카테고리', icon, hidden: !!c.hidden, tiles });
  }
  if (!cats.length) return null;
  return { v: 1, cats };
}


/* 공정명 → 예상 원가. 이름은 40자, 줄 수는 공정 한도(60)까지만 받는다. 0 은 지운 것으로 본다. */
function cleanBudgetByTask(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  let n = 0;
  for (const k of Object.keys(raw)) {
    if (n >= LIMITS.tasks) break;
    const key = cleanText(k, LIMITS.expenseCategory);
    const val = cleanExpenseAmount(raw[k]);
    if (!key || !val) continue;
    out[key] = val;
    n++;
  }
  return out;
}

/* ================= v39.85 — 팀 캘린더 · 사내 신청서 =================
   회사 사람들의 일정(연차·병가·경조사·회의·실측·외근 …)을 한 달력에 모은다.
   저장은 공정표와 같은 state 문서 안의 teamEvents · teamMembers · teamLabels · teamRequests —
   현장·공정·정산 데이터는 건드리지 않는다.
   연차신청서·병가·경조사는 신청서를 저장할 때 서버가 같은 기간의 달력 일정을 함께 만들고,
   수정·반려·삭제할 때도 그 일정을 같이 고친다(두 화면이 어긋나지 않게). */
const TEAM_LABEL_COLOR = {
  '공사시작일': '#0D9488',
  '공사종료일': '#E11D48',
  '연차/휴무': '#0284C7',
  '회의': '#7C3AED',
  '실측/미팅': '#2563EB',
  '외근/본사': '#65A30D',
  '인증/행사': '#D97706',
  '현장/AS': '#0E9F6E',
  '병가': '#DC2626',
  '경조사': '#DB2777',
  '기타': '#64748B'
};
const TEAM_REQ_KIND = ['leave', 'sick', 'family'];
const TEAM_REQ_STATUS = ['waiting', 'approved', 'rejected'];
const TEAM_LEAVE_TYPE = ['연차', '반차-오전', '반차-오후', '공가'];
const TEAM_FAMILY_TYPE = ['결혼', '조의', '출산', '돌잔치', '기타'];
const TEAM_REQ_LABEL = { leave: '연차/휴무', sick: '병가', family: '경조사' };

function cleanTeamColor(value) {
  return (typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value)) ? value.toUpperCase() : '';
}
function teamLabelColor(label) {
  return TEAM_LABEL_COLOR[label] || TEAM_LABEL_COLOR['기타'];
}
/* 날짜(YYYY-MM-DD) 또는 날짜+시각(YYYY-MM-DDTHH:mm) — 실제로 있는 날짜만 통과시킨다. */
function cleanTeamWhen(value) {
  const s = typeof value === 'string' ? value : '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return cleanDay(s);
  const m = s.match(/^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})/);
  if (!m) return '';
  const day = cleanDay(m[1]);
  if (!day) return '';
  const hh = Math.min(23, Math.max(0, Number(m[2]) || 0));
  const mm = Math.min(59, Math.max(0, Number(m[3]) || 0));
  return day + 'T' + pad2(hh) + ':' + pad2(mm);
}
function cleanTeamTodos(raw) {
  const out = [];
  for (const t of Array.isArray(raw) ? raw : []) {
    if (out.length >= LIMITS.teamTodos) break;
    const text = cleanText(t && t.text, LIMITS.teamTodoText);
    if (!text) continue;
    out.push({ id: cleanId(t && t.id) || newId('todo'), text, done: !!(t && t.done === true) });
  }
  return out;
}
function cleanTeamMemberNames(raw) {
  const out = [];
  for (const v of Array.isArray(raw) ? raw : []) {
    const name = cleanText(typeof v === 'string' ? v : (v && v.name), LIMITS.teamMemberName);
    if (!name || out.indexOf(name) >= 0) continue;
    out.push(name);
    if (out.length >= 20) break;
  }
  return out;
}
function cleanTeamEvent(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const title = cleanText(raw.title, LIMITS.teamTitle);
  if (!title) return null;
  const label = cleanText(raw.label, 20) || '기타';
  const allDay = raw.allDay !== false;
  let start = cleanTeamWhen(raw.start);
  if (!start) return null;
  let end = cleanTeamWhen(raw.end) || start;
  if (end < start) end = start;
  if (allDay) { start = start.slice(0, 10); end = end.slice(0, 10); }
  return {
    id: cleanId(raw.id) || newId('tev'),
    title,
    label,
    color: cleanTeamColor(raw.color) || teamLabelColor(label),
    allDay,
    start,
    end,
    members: cleanTeamMemberNames(raw.members),
    place: cleanText(raw.place, LIMITS.teamPlace),
    memo: cleanText(raw.memo, LIMITS.teamMemo),
    todos: cleanTeamTodos(raw.todos),
    requestId: cleanId(raw.requestId),
    reqStatus: TEAM_REQ_STATUS.indexOf(raw.reqStatus) >= 0 ? raw.reqStatus : '',
    createdAt: isoText(raw.createdAt),
    updatedAt: isoText(raw.updatedAt)
  };
}
function cleanTeamMember(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const name = cleanText(raw.name, LIMITS.teamMemberName);
  if (!name) return null;
  return {
    id: cleanId(raw.id) || newId('tmem'),
    name,
    role: cleanText(raw.role, 20),
    phone: cleanText(raw.phone, LIMITS.managerPhone),
    color: cleanTeamColor(raw.color)
  };
}
/* v40.65 — 직원 이름을 고치면 달력 일정의 참석자 · 사내 신청서의 신청자 이름도 함께 바꾼다.
   참석자·신청자는 이름 문자열로 저장되어 있어, 그냥 두면 달력에는 옛 이름이 남아
   칩에서 사라진 것처럼 보인다. */
function renameTeamMemberRefs(doc, from, to) {
  if (!from || !to || from === to) return;
  for (const ev of Array.isArray(doc.teamEvents) ? doc.teamEvents : []) {
    /* 신청서가 만든 달력 일정 제목은 `이름 신청종류`라, 이름을 바꾸면 제목도 함께 바꾼다. */
    if (ev.requestId && typeof ev.title === 'string' && ev.title.indexOf(from + ' ') === 0) {
      ev.title = to + ev.title.slice(from.length);
    }
    if (!Array.isArray(ev.members) || ev.members.indexOf(from) < 0) continue;
    const next = [];
    for (const nm of ev.members) {
      const v = nm === from ? to : nm;
      if (next.indexOf(v) < 0) next.push(v);
    }
    ev.members = next;
  }
  for (const r of Array.isArray(doc.teamRequests) ? doc.teamRequests : []) {
    if (r.memberName === from) r.memberName = to;
  }
}
function cleanTeamLabel(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const name = cleanText(raw.name, 20);
  if (!name) return null;
  return { id: cleanId(raw.id) || newId('tlb'), name, color: cleanTeamColor(raw.color) || teamLabelColor(name) };
}
function cleanTeamRequest(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const kind = TEAM_REQ_KIND.indexOf(raw.kind) >= 0 ? raw.kind : '';
  const memberName = cleanText(raw.memberName, LIMITS.teamMemberName);
  if (!kind || !memberName) return null;
  const start = cleanDay(raw.start);
  if (!start) return null;
  let end = cleanDay(raw.end) || start;
  if (end < start) end = start;
  let subtype = '';
  if (kind === 'leave') subtype = TEAM_LEAVE_TYPE.indexOf(raw.subtype) >= 0 ? raw.subtype : '연차';
  if (kind === 'family') subtype = TEAM_FAMILY_TYPE.indexOf(raw.subtype) >= 0 ? raw.subtype : '결혼';
  const status = TEAM_REQ_STATUS.indexOf(raw.status) >= 0 ? raw.status : 'waiting';
  return {
    id: cleanId(raw.id) || newId('treq'),
    kind,
    memberName,
    subtype,
    subject: kind === 'family' ? (cleanText(raw.subject, 20) || '본인') : '',
    start,
    end,
    reason: cleanText(raw.reason, LIMITS.teamReason),
    handover: cleanText(raw.handover, LIMITS.teamHandover),
    memo: cleanText(raw.memo, LIMITS.teamMemo),
    status,
    eventId: cleanId(raw.eventId),
    createdAt: isoText(raw.createdAt),
    updatedAt: isoText(raw.updatedAt)
  };
}

/* 신청서 하나 → 달력 일정 하나. 제목·라벨·기간·신청자가 그대로 옮겨진다. */
function teamEventOfRequest(req, eventId) {
  const label = TEAM_REQ_LABEL[req.kind] || '기타';
  const title = req.memberName + ' ' + (req.kind === 'leave' ? req.subtype : (req.kind === 'sick' ? '병가' : '경조사'));
  const memo = [];
  if (req.kind === 'family') memo.push('경조사 · ' + req.subtype + (req.subject ? ' · ' + req.subject : ''));
  if (req.reason) memo.push(req.reason);
  if (req.handover) memo.push('인수인계: ' + req.handover);
  if (req.memo && req.kind !== 'leave') memo.push(req.memo);
  return cleanTeamEvent({
    id: eventId || '',
    title,
    label,
    color: teamLabelColor(label),
    allDay: true,
    start: req.start,
    end: req.end,
    members: [req.memberName],
    place: '',
    memo: memo.join('\n'),
    todos: [],
    requestId: req.id,
    reqStatus: req.status,
    createdAt: req.createdAt,
    updatedAt: req.updatedAt
  });
}

/* 신청서 상태에 맞춰 연결된 달력 일정을 만들거나 고치거나 지운다. */
function syncTeamRequestEvent(doc, req) {
  const list = Array.isArray(doc.teamEvents) ? doc.teamEvents : (doc.teamEvents = []);
  let idx = -1;
  if (req.eventId) idx = list.findIndex((e) => e.id === req.eventId);
  if (req.status === 'rejected') {
    if (idx >= 0) list.splice(idx, 1);
    req.eventId = '';
    return;
  }
  const ev = teamEventOfRequest(req, idx >= 0 ? req.eventId : '');
  if (!ev) return;
  if (idx >= 0) {
    ev.createdAt = list[idx].createdAt || ev.createdAt;
    ev.updatedAt = nowIso();
    list[idx] = ev;
  } else {
    list.push(ev);
  }
  req.eventId = ev.id;
}

function isoText(value, fallback) {
  return typeof value === 'string' && value ? value.slice(0, 40) : (fallback || nowIso());
}

/*
 * v39.88 — 같은 일정·신청이 두 번 쌓인 것을 한 번으로 접는다.
 * 두 기기가 같은 순간에 같은 일정·신청을 보내면, 각자 저장에 성공한 뒤 3-way 병합으로
 * 둘 다 남는 경우가 있다(id 가 달라서 서로 다른 항목으로 보임). 저장 직후 한 번 접고,
 * 바뀌었으면 한 번 더 저장해 모든 기기가 같은 목록을 보게 한다.
 *   · 일정: 제목·기간·라벨·참석자가 같은 것(신청서와 연결된 일정은 신청서 id 로 구분)
 *   · 신청: 반려되지 않은 것 중 신청자·종류·기간이 같은 것
 * 중복 신청을 끄고 그 신청서의 달력 일정도 함께 정리한다.
 */
function collapseTeamDuplicates(doc) {
  let changed = false;
  const droppedReqIds = new Set();
  const seenReq = new Set();
  const reqs = [];
  for (const r of Array.isArray(doc.teamRequests) ? doc.teamRequests : []) {
    if (r.status === 'rejected') { reqs.push(r); continue; }
    const key = [r.kind, r.memberName, r.subtype || '', r.start, r.end].join('\u0001');
    if (seenReq.has(key)) { droppedReqIds.add(r.id); continue; }
    seenReq.add(key);
    reqs.push(r);
  }
  if (reqs.length !== (doc.teamRequests || []).length) changed = true;
  doc.teamRequests = reqs;

  const seenEv = new Set();
  const events = [];
  for (const e of Array.isArray(doc.teamEvents) ? doc.teamEvents : []) {
    if (e.requestId && droppedReqIds.has(e.requestId)) { changed = true; continue; }
    const key = e.requestId
      ? 'req:' + e.requestId
      : [e.title, e.start, e.end, e.label || '', (e.members || []).join('|')].join('\u0001');
    if (seenEv.has(key)) { changed = true; continue; }
    seenEv.add(key);
    events.push(e);
  }
  if (events.length !== (doc.teamEvents || []).length) changed = true;
  doc.teamEvents = events;
  return changed;
}

function cleanPhotoListLimit(raw, max) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (let i = 0; i < raw.length && out.length < max; i++) {
    const id = cleanPhotoId(raw[i]);
    if (id && out.indexOf(id) < 0) out.push(id);
  }
  return out;
}

/*
 * 추가공사·변경 — 항목명·상세·추가 금액(원)·등록일과, 고객 서명(이름·일시·서명 이미지 id).
 * 서명이 들어오면 approved=true 로 잠기고, 이후에는 수정·삭제를 받지 않는다.
 */
function cleanChange(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const title = cleanText(raw.title, LIMITS.changeTitle);
  if (!title) return null;
  const sig = raw.approved === true ? cleanPhotoId(raw.sig) : '';
  const approved = raw.approved === true && !!sig;
  /* v38.27 — 서명까지 끝난 항목의 입금 확인(돈이 들어왔는지)만 따로 표시한다.
     미수금(추가공사 몫) 계산에만 쓰이고, 계약·중도·잔금 입금일정 금액은 건드리지 않는다. */
  const paid = approved && raw.paid === true;
  return {
    id: cleanId(raw.id) || newId('chg'),
    title,
    detail: cleanText(raw.detail, LIMITS.changeDetail),
    amount: cleanAmount(raw.amount),
    /* true: 부가세 포함(총액) · false: 부가세 별도 */
    vatIncluded: raw.vatIncluded !== false,
    date: cleanDate(raw.date) || kstToday(),
    createdAt: isoText(raw.createdAt),
    updatedAt: isoText(raw.updatedAt),
    approved,
    approvedBy: approved ? cleanText(raw.approvedBy, LIMITS.changeBy) : '',
    approvedAt: approved ? isoText(raw.approvedAt, null) : null,
    sig: approved ? sig : '',
    paid,
    paidAt: paid ? isoText(raw.paidAt, null) : null
  };
}

function cleanChangeList(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  const seen = new Set();
  for (let i = 0; i < raw.length && out.length < LIMITS.changes; i++) {
    const c = cleanChange(raw[i]);
    if (c && !seen.has(c.id)) { seen.add(c.id); out.push(c); }
  }
  return out;
}

function approvedChangeTotal(site) {
  let sum = 0;
  for (const c of (site && site.changes) || []) if (c.approved) sum += Number(c.amount) || 0;
  return sum;
}

/*
 * AS·하자 접수 — 위치·증상·사진 몇 장과 진행 상태. 관리자 메모·시공자 노출 여부는
 * 관리자에게만 내려보낸다(고객·시공자 응답에서는 뺀다).
 * status 가 done 이 되면 doneAt 에 완료 일시가 남는다.
 */
function cleanAsRequest(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const symptom = cleanText(raw.symptom, LIMITS.asSymptom);
  const location = cleanText(raw.location, LIMITS.asLocation);
  if (!symptom && !location) return null;
  const status = AS_STATUS.indexOf(raw.status) >= 0 ? raw.status : 'received';
  const moveIn = raw.moveIn === 'before' || raw.moveIn === 'living' ? raw.moveIn : '';
  const wantTime = /^([01]\d|2[0-3]):[0-5]\d$/.test(String(raw.wantTime || '')) ? String(raw.wantTime) : '';
  return {
    id: cleanId(raw.id) || newId('as'),
    location,
    /* 공정 — 현장 공정 이름 또는 기본 분류(철거·목공·타일 등) */
    process: cleanText(raw.process, LIMITS.asProcess),
    symptom,
    photos: cleanPhotoListLimit(raw.photos, LIMITS.asPhotos),
    donePhotos: cleanPhotoListLimit(raw.donePhotos, LIMITS.asPhotos),
    status,
    /* 고객 입주 여부 · 희망 일정·시간 · 연락처(작업자 공개 여부) */
    moveIn,
    wantDate: cleanDay(raw.wantDate),
    wantTime,
    note: cleanText(raw.note, LIMITS.asNote),
    customerPhone: cleanText(raw.customerPhone, LIMITS.asPhone),
    sharePhoneWithWorker: raw.sharePhoneWithWorker === true,
    memo: cleanText(raw.memo, LIMITS.asMemo),
    /* v39.69 — AS 보수 비용 · 처리 업체 · 메모. 0보다 크면 그 현장 손익의 지출로 자동 반영된다
       (관리자 응답에만 실린다 — 고객·시공자 응답에는 이 값이 없다). */
    repairCost: cleanAmount(raw.repairCost),
    repairVendor: cleanText(raw.repairVendor, LIMITS.asRepairVendor),
    repairMemo: cleanText(raw.repairMemo, LIMITS.asRepairMemo),
    hold: raw.hold === true,
    directPhone: cleanText(raw.directPhone, LIMITS.asPhone),
    partnerVisible: raw.partnerVisible === true,
    createdAt: isoText(raw.createdAt),
    updatedAt: isoText(raw.updatedAt),
    doneAt: status === 'done' ? isoText(raw.doneAt, null) : null
  };
}

function cleanAsList(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  const seen = new Set();
  for (let i = 0; i < raw.length && out.length < LIMITS.asRequests; i++) {
    const a = cleanAsRequest(raw[i]);
    if (a && !seen.has(a.id)) { seen.add(a.id); out.push(a); }
  }
  return out;
}

/*
 * v39.69 — AS 보수 비용 → 현장 손익(지출) 자동 연동.
 * repairCost 가 0보다 크면 finance.expenses 에 `[AS 보수] 공정 - 위치` 한 건을 만들거나 갱신하고,
 * 0 이 되면 그 연결 지출을 지운다. 지출에는 asRequestId 가 붙어 중복으로 쌓이지 않는다.
 * (AS 를 지우면 호출하는 쪽에서 asRequestId 로 한 번 더 정리한다.)
 */
function syncAsRepairExpense(site, req) {
  if (!site || !req || !req.id) return;
  const f = (site.finance && typeof site.finance === 'object') ? site.finance : cleanFinance(null);
  const list = Array.isArray(f.expenses) ? f.expenses : [];
  const at = list.findIndex((e) => e && e.asRequestId === req.id);
  const cost = cleanAmount(req.repairCost);
  if (!cost) {
    if (at >= 0) {
      list.splice(at, 1);
      f.expenses = list;
      site.finance = f;
    }
    return;
  }
  const proc = cleanText(req.process, LIMITS.asProcess) || '공정미정';
  const where = cleanText(req.location, LIMITS.asLocation) || cleanText(req.symptom, 60) || 'AS';
  const old = at >= 0 ? list[at] : null;
  const expense = cleanExpense({
    id: old ? old.id : '',
    date: (req.doneAt && /^\d{4}-\d{2}-\d{2}/.test(String(req.doneAt))) ? String(req.doneAt).slice(0, 10) : (old ? old.date : kstToday()),
    category: '[AS 보수] ' + proc,
    vendor: req.repairVendor || (old ? old.vendor : ''),
    proofType: 'simple',
    amountInput: cost,
    memo: ('[AS 보수] ' + proc + ' - ' + where + (req.repairMemo ? ' · ' + req.repairMemo : '')),
    asRequestId: req.id,
    isAs: true,
    receipts: old ? old.receipts : [],
    createdAt: old ? old.createdAt : nowIso(),
    updatedAt: nowIso()
  });
  if (!expense) return;
  if (at >= 0) list[at] = expense;
  else if (list.length >= LIMITS.expenses) return;
  else list.push(expense);
  f.expenses = list;
  site.finance = f;
}

function cleanContract(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const id = cleanPhotoId(raw.id);
  if (!id) return null;
  let name = cleanText(typeof raw.name === 'string' ? raw.name.replace(/[\\/]/g, ' ').split(/\s+/).join(' ') : '', 90);
  if (!name) name = '계약서';
  const type = CONTRACT_TYPES.indexOf(raw.type) >= 0 ? raw.type : '';
  const sizeNum = Number(raw.size);
  return {
    id,
    name,
    type,
    size: Number.isFinite(sizeNum) && sizeNum > 0 ? Math.round(Math.min(sizeNum, 8 * 1024 * 1024)) : 0,
    uploadedAt: typeof raw.uploadedAt === 'string' ? raw.uploadedAt.slice(0, 40) : nowIso()
  };
}

function cleanContractList(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  const seen = new Set();
  for (let i = 0; i < raw.length && out.length < LIMITS.contracts; i++) {
    const c = cleanContract(raw[i]);
    if (c && !seen.has(c.id)) { seen.add(c.id); out.push(c); }
  }
  return out;
}

function cleanWorkOrder(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const id = cleanPhotoId(raw.id);
  if (!id) return null;
  let name = cleanText(typeof raw.name === 'string' ? raw.name.replace(/[\\/]/g, ' ').split(/\s+/).join(' ') : '', 90);
  if (!name) name = '작업지시서';
  const type = WORK_ORDER_TYPES.indexOf(raw.type) >= 0 ? raw.type : '';
  const sizeNum = Number(raw.size);
  return {
    id,
    name,
    type,
    size: Number.isFinite(sizeNum) && sizeNum > 0 ? Math.round(Math.min(sizeNum, 8 * 1024 * 1024)) : 0,
    uploadedAt: typeof raw.uploadedAt === 'string' ? raw.uploadedAt.slice(0, 40) : nowIso()
  };
}

function cleanWorkOrderList(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  const seen = new Set();
  for (let i = 0; i < raw.length && out.length < LIMITS.workOrders; i++) {
    const w = cleanWorkOrder(raw[i]);
    if (w && !seen.has(w.id)) { seen.add(w.id); out.push(w); }
  }
  return out;
}

/*
 * 이미지(마감사진·작업지시서)별 고객 태그 — { <파일 id>: [{id, text, by, at, status, history}] }
 * status 는 고객 수정 요청 처리 상태(접수·확인·작업 중·완료)이고,
 * history 는 상태가 바뀔 때마다 { status, at, by } 를 쌓아 처리 이력을 보존한다.
 * v16 까지 저장된 태그(status 없음)는 접수 상태로 읽고, 처음 저장될 때 함께 기록된다.
 */
function cleanTagHistory(raw, status, at, by) {
  const out = [];
  const src = Array.isArray(raw) ? raw : [];
  for (let i = 0; i < src.length && out.length < TAG_HISTORY_MAX; i++) {
    const h = src[i];
    if (!h || typeof h !== 'object') continue;
    if (TAG_STATUS.indexOf(h.status) < 0) continue;
    out.push({
      status: h.status,
      at: typeof h.at === 'string' ? h.at.slice(0, 40) : at,
      by: cleanText(h.by, LIMITS.tagBy)
    });
  }
  if (!out.length && status) out.push({ status, at, by });
  return out;
}

function cleanTag(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const text = cleanText(raw.text, LIMITS.tagText);
  if (!text) return null;
  const at = typeof raw.at === 'string' ? raw.at.slice(0, 40) : nowIso();
  const by = cleanText(raw.by, LIMITS.tagBy);
  const status = TAG_STATUS.indexOf(raw.status) >= 0 ? raw.status : 'received';
  return {
    id: cleanId(raw.id) || newId('tag'),
    text,
    by,
    at,
    status,
    history: cleanTagHistory(raw.history, status, at, by)
  };
}

function cleanTagMap(raw, allowedIds) {
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const key of Object.keys(raw)) {
    if (!allowedIds.has(key)) continue;
    const arr = Array.isArray(raw[key]) ? raw[key] : [];
    const list = [];
    const seen = new Set();
    for (let i = 0; i < arr.length && list.length < LIMITS.tagsPerFile; i++) {
      const t = cleanTag(arr[i]);
      if (t && !seen.has(t.id)) { seen.add(t.id); list.push(t); }
    }
    if (list.length) out[key] = list;
  }
  return out;
}

function tagKeysFor(task) {
  const ids = new Set();
  for (const id of task.photos || []) ids.add(id);
  for (const w of task.workOrders || []) ids.add(w.id);
  return ids;
}

/*
 * 이미지(마감사진·작업지시서) 위 표시 — 원본 파일은 건드리지 않고 벡터로만 쌓는다.
 * { <파일 id>: [{ id, type:'stroke'|'text', ... , by:'관리자'|'고객', at }] }
 * 획은 정규화(0~1) 좌표를 [x1,y1,x2,y2,...] 로, 글자는 x·y·fs(이미지 너비 대비)로 저장해
 * 어떤 화면 크기에서도 같은 자리에 같은 크기로 그려진다. 지우개는 획·글자 단위 삭제다.
 */
const ANN_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

function annNum(value, min, max) {
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  return Math.min(max, Math.max(min, n));
}

function annRound(value, digits) {
  const p = Math.pow(10, digits);
  return Math.round(value * p) / p;
}

function cleanAnnotation(raw, byLabel) {
  if (!raw || typeof raw !== 'object') return null;
  const type = raw.type === 'text' ? 'text' : (raw.type === 'stroke' ? 'stroke' : '');
  if (!type) return null;
  const color = ANN_COLOR_RE.test(String(raw.color || '')) ? String(raw.color).toUpperCase() : '#FF3B30';
  const out = {
    id: cleanId(raw.id) || newId('ann'),
    type,
    color,
    by: byLabel,
    at: typeof raw.at === 'string' ? raw.at.slice(0, 40) : nowIso()
  };
  if (type === 'text') {
    const text = cleanText(raw.text, LIMITS.annotationText);
    if (!text) return null;
    const x = annNum(raw.x, 0, 1);
    const y = annNum(raw.y, 0, 1);
    if (x === null || y === null) return null;
    const fs = annNum(raw.fs, 0.01, 0.3);
    out.text = text;
    out.x = annRound(x, 4);
    out.y = annRound(y, 4);
    out.fs = annRound(fs === null ? 0.06 : fs, 4);
    return out;
  }
  const src = Array.isArray(raw.pts) ? raw.pts : [];
  const pts = [];
  for (let i = 0; i + 1 < src.length && pts.length < LIMITS.annotationPoints * 2; i += 2) {
    const x = annNum(src[i], 0, 1);
    const y = annNum(src[i + 1], 0, 1);
    if (x === null || y === null) continue;
    pts.push(annRound(x, 3), annRound(y, 3));
  }
  if (pts.length < 2) return null;
  const w = annNum(raw.w, 0.001, 0.2);
  out.pts = pts;
  out.w = annRound(w === null ? 0.009 : w, 4);
  return out;
}

function cleanAnnotationMap(raw, allowedIds) {
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const key of Object.keys(raw)) {
    if (!allowedIds.has(key)) continue;
    const arr = Array.isArray(raw[key]) ? raw[key] : [];
    const list = [];
    const seen = new Set();
    for (let i = 0; i < arr.length && list.length < LIMITS.annotationsPerFile; i++) {
      const a = arr[i];
      if (!a || typeof a !== 'object') continue;
      const ann = cleanAnnotation(a, a.by === '관리자' ? '관리자' : '고객');
      if (ann && !seen.has(ann.id)) { seen.add(ann.id); list.push(ann); }
    }
    if (list.length) out[key] = list;
  }
  return out;
}

/* 고객 응답용 정산 정보 — 금액·메모는 절대 내보내지 않고, 날짜/입금여부만. */
function paymentsForClient(p) {
  if (!p || p.showDatesToClient !== true) return null;
  const out = {};
  let any = false;
  for (const k of PAY_KEYS) {
    const it = p[k] || {};
    const date = cleanDate(it.date);
    out[k] = { date, paid: it.paid === true };
    if (date) any = true;
  }
  const extras = extraInterimsForClient(p);
  if (extras.length) out.extraInterims = extras;
  if (extras.some((e) => e.date)) any = true;
  return any ? out : null;
}

/*
 * 관리자 PIN — v17 부터 기본값 '0000' 을 쓰지 않는다.
 * PIN·토큰 서명키는 lib/auth.js 가 맡는다(v37 — 서명키는 PIN 과 무관한 무작위 값).
 */
function safeEqual(a, b) {
  const ba = Buffer.from(String(a), 'utf8');
  const bb = Buffer.from(String(b), 'utf8');
  if (ba.length !== bb.length) {
    timingSafeEqual(ba, ba);
    return false;
  }
  return timingSafeEqual(ba, bb);
}

/*
 * 로그인·동·호수 시도 제한 — 서버 메모리(인스턴스마다 따로)가 아니라 Redis 카운터로 센다.
 * Vercel 은 함수 인스턴스가 여러 개라 메모리 카운터는 우회되기 쉽다.
 * Redis 장애 시에도 잠금이 사라지지 않게 메모리 카운터를 보조로 같이 센다.
 */
const attempts = new Map();
const ATTEMPT_WINDOW_MS = 10 * 60 * 1000;
const ATTEMPT_MAX = 8;

function attemptKey(req) {
  const ip = req.headers['x-forwarded-for'] || req.headers['x-real-ip'] || 'unknown';
  return String(ip).split(',')[0].trim();
}

function failureKey(key) {
  return 'hhauz:rl:' + createHash('sha256').update(String(key)).digest('hex').slice(0, 32);
}

function memBlocked(key) {
  const row = attempts.get(key);
  if (!row) return false;
  if (row.resetAt < Date.now()) { attempts.delete(key); return false; }
  return row.count >= ATTEMPT_MAX;
}

function memNoteFailure(key) {
  const now = Date.now();
  const row = attempts.get(key);
  if (!row || row.resetAt < now) {
    attempts.set(key, { count: 1, resetAt: now + ATTEMPT_WINDOW_MS });
    return;
  }
  row.count += 1;
}

async function isBlocked(key) {
  if (memBlocked(key)) return true;
  try {
    return (await getCounter(failureKey(key))) >= ATTEMPT_MAX;
  } catch (e) {
    return false;
  }
}

async function noteFailure(key) {
  memNoteFailure(key);
  try { await incrCounter(failureKey(key), ATTEMPT_WINDOW_MS / 1000); } catch (e) {}
}

async function clearFailures(key) {
  attempts.delete(key);
  try { await resetCounter(failureKey(key)); } catch (e) {}
}

/*
 * v39.88 — 현장별 동·호수 잠금.
 * IP당 제한(10분 8회)만 있으면 IP를 바꿔 가며 한 현장의 동·호수를 계속 맞혀 볼 수 있다.
 * 현장 하나에 대해 (모든 IP 합산) 1시간에 20회 틀리면 그 현장 열람 확인을 1시간 잠근다.
 * 이미 열람 토큰을 받은 고객(90일)은 영향이 없다.
 */
const SITE_LOCK_MAX = 20;
const SITE_LOCK_S = 3600;

function siteLockKey(siteId) {
  return 'hhauz:rl:site:' + createHash('sha256').update(String(siteId)).digest('hex').slice(0, 32);
}

async function siteLocked(siteId) {
  const key = 'site:' + siteId;
  const row = attempts.get(key);
  if (row && row.resetAt >= Date.now() && row.count >= SITE_LOCK_MAX) return true;
  try {
    return (await getCounter(siteLockKey(siteId))) >= SITE_LOCK_MAX;
  } catch (e) {
    return false;
  }
}

async function noteSiteFailure(siteId) {
  const key = 'site:' + siteId;
  const now = Date.now();
  const row = attempts.get(key);
  if (!row || row.resetAt < now) attempts.set(key, { count: 1, resetAt: now + SITE_LOCK_S * 1000 });
  else row.count += 1;
  try { await incrCounter(siteLockKey(siteId), SITE_LOCK_S); } catch (e) {}
}

/* 고객 태그는 비밀번호 없이 들어오므로 IP당 시간당 횟수만 느슨하게 제한한다. */
const tagHits = new Map();
const TAG_WINDOW_MS = 10 * 60 * 1000;
const TAG_MAX = 40;

function tagHitAllowed(key) {
  const now = Date.now();
  const row = tagHits.get(key);
  if (!row || row.resetAt < now) {
    tagHits.set(key, { count: 1, resetAt: now + TAG_WINDOW_MS });
    return true;
  }
  if (row.count >= TAG_MAX) return false;
  row.count += 1;
  return true;
}

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

/*
 * 손익정산 쓰기 — 태그·표시와 같은 write-verify-retry.
 * 지출은 여러 기기에서 거의 동시에 추가될 수 있고, 상태를 통째로 다시 쓰는 구조라
 * 쓴 뒤 다시 읽어 반영을 확인하고, 안 보이면 최신 상태에 다시 적용한다.
 * mutateFn(site)는 실패 시 { status, error }를, 성공 시 null을 돌려준다.
 * verifyFn(finance)은 저장본에 반영됐는지 확인한다.
 */
const FIN_WRITE_TRIES = 3;

async function editFinance(siteId, mutateFn, verifyFn) {
  let last = null;
  for (let attempt = 0; attempt < FIN_WRITE_TRIES; attempt++) {
    const doc = await readDoc();
    const site = findSite(doc, siteId);
    if (!site) return { status: 404, error: '현장을 찾지 못했습니다.' };
    const fail = mutateFn(site);
    if (fail) return fail;
    site.finance = cleanFinance(site.finance);
    site.sample = false;
    site.updatedAt = nowIso();
    await writeDoc(doc);
    await sleep(150);
    const check = await readDoc();
    const cs = findSite(check, siteId);
    const finance = (cs && cs.finance) || cleanFinance(null);
    last = { status: 200, doc: check, finance };
    if (verifyFn(finance)) return last;
  }
  return last;
}

/*
 * 여러 사람이 거의 동시에 태그를 남기면 먼저 쓴 태그가 통째로 지워질 수 있다.
 * 그래서 쓴 뒤 다시 읽어 확인하고, 안 보이면 최신 상태에 다시 적용한다(같은 글이면 중복
 * 추가하지 않고 성공으로 본다).
 */
const TAG_WRITE_TRIES = 3;

async function addTagToState(siteId, taskId, fileId, text, by, isEditor) {
  let last = null;
  for (let attempt = 0; attempt < TAG_WRITE_TRIES; attempt++) {
    const doc = await readDoc();
    const site = findSite(doc, siteId);
    if (!site) return { status: 404, error: '현장을 찾지 못했습니다.' };
    const task = (site.tasks || []).find((t) => t.id === taskId) || null;
    if (!task) return { status: 404, error: '공정을 찾지 못했습니다.' };
    const tags = (task.tags && typeof task.tags === 'object' && !Array.isArray(task.tags)) ? task.tags : {};
    const cur = Array.isArray(tags[fileId]) ? tags[fileId] : [];
    const dup = cur.find((t) => t.text === text) || null;
    if (dup) return { status: 200, doc, tags: cur };
    if (cur.length >= LIMITS.tagsPerFile) {
      return { status: 400, error: '이 사진에는 태그를 ' + LIMITS.tagsPerFile + '개까지 남길 수 있습니다.' };
    }
    const at = nowIso();
    const tag = {
      id: newId('tag'), text, by: by || (isEditor ? '관리자' : '고객'), at,
      status: 'received', history: [{ status: 'received', at, by: by || (isEditor ? '관리자' : '고객') }]
    };
    tags[fileId] = cur.concat([tag]);
    task.tags = tags;
    site.updatedAt = nowIso();
    await writeDoc(doc);
    const check = doc;
    const ct = ((findSite(check, siteId) || {}).tasks || []).find((t) => t.id === taskId) || null;
    const now = (ct && ct.tags && Array.isArray(ct.tags[fileId])) ? ct.tags[fileId] : [];
    last = { status: 200, doc: check, tags: now };
    if (now.some((t) => t.id === tag.id || t.text === text)) return last;
  }
  return last;
}

/*
 * 고객 수정 요청(태그) 처리 상태 변경 — 관리자만.
 * 상태가 바뀔 때마다 history 에 { status, at, by } 를 쌓아 이력을 보존한다.
 */
const TAG_STATUS_TRIES = 3;

async function setTagStatusInState(siteId, taskId, fileId, tagId, status) {
  let last = null;
  for (let attempt = 0; attempt < TAG_STATUS_TRIES; attempt++) {
    const doc = await readDoc();
    const site = findSite(doc, siteId);
    if (!site) return { status: 404, error: '현장을 찾지 못했습니다.' };
    const task = (site.tasks || []).find((t) => t.id === taskId) || null;
    if (!task) return { status: 404, error: '공정을 찾지 못했습니다.' };
    const tags = (task.tags && typeof task.tags === 'object' && !Array.isArray(task.tags)) ? task.tags : {};
    const cur = Array.isArray(tags[fileId]) ? tags[fileId] : [];
    const tag = cur.find((t) => t.id === tagId) || null;
    if (!tag) return { status: 404, error: '요청을 찾지 못했습니다.' };
    if (tag.status !== status) {
      const at = nowIso();
      const history = (Array.isArray(tag.history) ? tag.history : []).concat([{ status, at, by: '관리자' }]);
      tag.status = status;
      tag.history = history.slice(-TAG_HISTORY_MAX);
      site.updatedAt = nowIso();
      await writeDoc(doc);
    }
    const ct = ((findSite(doc, siteId) || {}).tasks || []).find((t) => t.id === taskId) || null;
    const now = (ct && ct.tags && Array.isArray(ct.tags[fileId])) ? ct.tags[fileId] : [];
    const got = now.find((t) => t.id === tagId) || null;
    last = { status: 200, doc, tags: now, tag: got };
    if (got && got.status === status) return last;
  }
  return last;
}

/* 고객 표시(주석)도 비밀번호 없이 들어오므로 IP당 시간당 횟수만 느슨하게 제한한다. */
const annHits = new Map();
const ANN_MAX = 120;

/* 고객 AS 접수(사진·접수·서명)도 열람 토큰만으로 들어오므로 IP당 횟수를 느슨하게 제한한다. */
const asHits = new Map();
const AS_MAX = 60;

function asHitAllowed(key) {
  const now = Date.now();
  const row = asHits.get(key);
  if (!row || row.resetAt < now) {
    asHits.set(key, { count: 1, resetAt: now + TAG_WINDOW_MS });
    return true;
  }
  if (row.count >= AS_MAX) return false;
  row.count += 1;
  return true;
}

function annHitAllowed(key) {
  const now = Date.now();
  const row = annHits.get(key);
  if (!row || row.resetAt < now) {
    annHits.set(key, { count: 1, resetAt: now + TAG_WINDOW_MS });
    return true;
  }
  if (row.count >= ANN_MAX) return false;
  row.count += 1;
  return true;
}

/*
 * 표시(그림·글자) 저장도 태그와 같은 write-verify-retry — 여러 사람이 거의 동시에
 * 그려도 먼저 쓴 표시가 통째로 지워지지 않게 쓴 뒤 다시 읽어 확인한다.
 */
const ANN_WRITE_TRIES = 3;

function annotationsForTask(task, fileId) {
  const map = (task && task.annotations && typeof task.annotations === 'object' && !Array.isArray(task.annotations)) ? task.annotations : {};
  return Array.isArray(map[fileId]) ? map[fileId] : [];
}

async function addAnnotationsToState(siteId, taskId, fileId, items) {
  let last = null;
  for (let attempt = 0; attempt < ANN_WRITE_TRIES; attempt++) {
    const doc = await readDoc();
    const site = findSite(doc, siteId);
    if (!site) return { status: 404, error: '현장을 찾지 못했습니다.' };
    const task = (site.tasks || []).find((t) => t.id === taskId) || null;
    if (!task) return { status: 404, error: '공정을 찾지 못했습니다.' };
    const cur = annotationsForTask(task, fileId);
    const seen = new Set(cur.map((a) => a.id));
    const fresh = items.filter((a) => !seen.has(a.id));
    if (!fresh.length) return { status: 200, doc, list: cur, added: 0 };
    if (cur.length + fresh.length > LIMITS.annotationsPerFile) {
      return { status: 400, error: '이 사진에는 표시를 ' + LIMITS.annotationsPerFile + '개까지 남길 수 있습니다.' };
    }
    const map = (task.annotations && typeof task.annotations === 'object' && !Array.isArray(task.annotations)) ? task.annotations : {};
    map[fileId] = cur.concat(fresh);
    task.annotations = map;
    site.updatedAt = nowIso();
    await writeDoc(doc);
    await sleep(150);
    const check = await readDoc();
    const ct = ((findSite(check, siteId) || {}).tasks || []).find((t) => t.id === taskId) || null;
    const now = annotationsForTask(ct, fileId);
    last = { status: 200, doc: check, list: now, added: fresh.length };
    if (fresh.every((a) => now.some((x) => x.id === a.id))) return last;
  }
  return last;
}

/* annotationId 가 있으면 그 하나만, 없고 onlyCustomer 면 고객이 남긴 것만 모두 지운다. */
async function deleteAnnotationsFromState(siteId, taskId, fileId, annotationId, onlyCustomer) {
  let removed = 0;
  let last = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    const doc = await readDoc();
    const site = findSite(doc, siteId);
    if (!site) return { status: 404, error: '현장을 찾지 못했습니다.' };
    const task = (site.tasks || []).find((t) => t.id === taskId) || null;
    if (!task) return { status: 404, error: '공정을 찾지 못했습니다.' };
    const cur = annotationsForTask(task, fileId);
    const next = onlyCustomer
      ? cur.filter((a) => a.by !== '고객')
      : cur.filter((a) => a.id !== annotationId);
    if (next.length !== cur.length) {
      removed += cur.length - next.length;
      const map = (task.annotations && typeof task.annotations === 'object' && !Array.isArray(task.annotations)) ? task.annotations : {};
      if (next.length) map[fileId] = next;
      else delete map[fileId];
      task.annotations = map;
      site.updatedAt = nowIso();
      await writeDoc(doc);
      await sleep(150);
    }
    const check = await readDoc();
    const ct = ((findSite(check, siteId) || {}).tasks || []).find((t) => t.id === taskId) || null;
    const now = annotationsForTask(ct, fileId);
    last = { status: 200, doc: check, list: now, removed };
    const gone = onlyCustomer
      ? !now.some((a) => a.by === '고객')
      : !now.some((a) => a.id === annotationId);
    if (gone) break;
  }
  return last;
}

/*
 * 글자 표시 하나의 위치만 옮긴다 — 관리자가 사진에서 글자를 끌어 재배치한 경우.
 * 획·다른 글자는 그대로 두고 x·y만 갱신하며, 쓴 뒤 다시 읽어 좌표가 남았는지 확인한다.
 */
async function moveAnnotationInState(siteId, taskId, fileId, annotationId, x, y) {
  let last = null;
  for (let attempt = 0; attempt < ANN_WRITE_TRIES; attempt++) {
    const doc = await readDoc();
    const site = findSite(doc, siteId);
    if (!site) return { status: 404, error: '현장을 찾지 못했습니다.' };
    const task = (site.tasks || []).find((t) => t.id === taskId) || null;
    if (!task) return { status: 404, error: '공정을 찾지 못했습니다.' };
    const cur = annotationsForTask(task, fileId);
    const idx = cur.findIndex((a) => a.id === annotationId);
    if (idx < 0) return { status: 404, error: '옮길 글자를 찾지 못했습니다.' };
    if (cur[idx].type !== 'text') return { status: 400, error: '글자만 위치를 옮길 수 있습니다.' };
    const nx = annNum(x, 0, 1);
    const ny = annNum(y, 0, 1);
    if (nx === null || ny === null) return { status: 400, error: '위치 정보가 올바르지 않습니다.' };
    const rx = annRound(nx, 4);
    const ry = annRound(ny, 4);
    const next = cur.slice();
    next[idx] = Object.assign({}, cur[idx], { x: rx, y: ry });
    const map = (task.annotations && typeof task.annotations === 'object' && !Array.isArray(task.annotations)) ? task.annotations : {};
    map[fileId] = next;
    task.annotations = map;
    site.updatedAt = nowIso();
    await writeDoc(doc);
    await sleep(150);
    const check = await readDoc();
    const ct = ((findSite(check, siteId) || {}).tasks || []).find((t) => t.id === taskId) || null;
    const now = annotationsForTask(ct, fileId);
    last = { status: 200, doc: check, list: now, moved: 1 };
    const got = now.find((a) => a.id === annotationId);
    if (got && got.x === rx && got.y === ry) return last;
  }
  return last;
}

/*
 * 글자 표시 하나의 내용·색·크기를 바꾼다 — 사진 위 글자를 탭해 수정한 경우.
 * 위치(x·y)와 다른 표시는 그대로 두고, 쓴 뒤 다시 읽어 반영됐는지 확인한다.
 */
async function updateAnnotationInState(siteId, taskId, fileId, annotationId, fields) {
  let last = null;
  for (let attempt = 0; attempt < ANN_WRITE_TRIES; attempt++) {
    const doc = await readDoc();
    const site = findSite(doc, siteId);
    if (!site) return { status: 404, error: '현장을 찾지 못했습니다.' };
    const task = (site.tasks || []).find((t) => t.id === taskId) || null;
    if (!task) return { status: 404, error: '공정을 찾지 못했습니다.' };
    const cur = annotationsForTask(task, fileId);
    const idx = cur.findIndex((a) => a.id === annotationId);
    if (idx < 0) return { status: 404, error: '수정할 글자를 찾지 못했습니다.' };
    if (cur[idx].type !== 'text') return { status: 400, error: '글자만 수정할 수 있습니다.' };
    const next = cur.slice();
    next[idx] = Object.assign({}, cur[idx], fields);
    const map = (task.annotations && typeof task.annotations === 'object' && !Array.isArray(task.annotations)) ? task.annotations : {};
    map[fileId] = next;
    task.annotations = map;
    site.updatedAt = nowIso();
    await writeDoc(doc);
    await sleep(150);
    const check = await readDoc();
    const ct = ((findSite(check, siteId) || {}).tasks || []).find((t) => t.id === taskId) || null;
    const now = annotationsForTask(ct, fileId);
    const got = now.find((a) => a.id === annotationId) || null;
    last = { status: 200, doc: check, list: now, updated: got };
    if (got && got.text === fields.text && got.color === fields.color && got.fs === fields.fs) break;
  }
  return last;
}

function buildTasks(start, end) {
  const span = (start && end) ? Math.max(0, daysBetween(start, end)) : 0;
  const days = span + 1;
  const totalW = STANDARD.reduce((a, x) => a + x[1], 0);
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

  return STANDARD.map((st, i) => {
    const so = Math.min(bounds[i], days - 1);
    const eo = Math.min(days - 1, Math.max(so, bounds[i + 1] - 1));
    return {
      id: newId('t'),
      name: st[0],
      start: addDays(start, so),
      end: addDays(start, eo),
      assignee: '',
      memo: '',
      photos: [],
      workOrders: [],
      woPublic: true,
      workOrderMemo: '',
      tags: {},
      done: false,
      doneAt: null
    };
  });
}

function cleanTask(raw, index, strictDay) {
  if (!raw || typeof raw !== 'object') return null;
  const name = cleanText(raw.name, LIMITS.name);
  if (!name) return null;
  /* v39.92 — 공정 저장(save-tasks)으로 새로 들어오는 값만, 2026-02-31 · 2026-13-01 처럼 달력에 없는 날짜를
     빈 값(일정 미정)으로 거른다. 이미 저장된 값을 읽을 때는 예전 규칙 그대로 둔다(기존 데이터 불변). */
  const pickDay = strictDay ? cleanDay : cleanDate;
  let start = pickDay(raw.start);
  let end = pickDay(raw.end);
  if (start && end && end < start) end = start;
  const photos = cleanPhotoList(raw.photos);
  const workOrders = cleanWorkOrderList(raw.workOrders);
  return {
    id: cleanId(raw.id) || newId('t') + index,
    name,
    start,
    end,
    assignee: cleanText(raw.assignee, LIMITS.assignee),
    /* 현장 담당 반장·업체 연락처 — 관리자 화면에서만 보인다(고객·시공자 응답에서 뺀다). */
    workerName: cleanText(raw.workerName, LIMITS.workerName),
    /* 직책·공종 역할 — 이름 옆에 붙여 보여 준다(관리자 전용). */
    workerTitle: cleanText(raw.workerTitle, LIMITS.workerTitle),
    workerPhone: cleanPhone(raw.workerPhone),
    supplierName: cleanText(raw.supplierName, LIMITS.workerName),
    supplierTitle: cleanText(raw.supplierTitle, LIMITS.workerTitle),
    supplierPhone: cleanPhone(raw.supplierPhone),
    memo: cleanText(raw.memo, LIMITS.memo),
    photos,
    workOrders,
    /* 작업지시서를 고객 화면에 보여줄지 — 기본은 공개, 관리자가 끌 수 있다. */
    woPublic: raw.woPublic !== false,
    /* 작업지시서 메모 — 작업지시서 섹션에 붙는 여러 줄 글. */
    workOrderMemo: cleanText(raw.workOrderMemo, LIMITS.workOrderMemo),
    tags: cleanTagMap(raw.tags, tagKeysFor({ photos, workOrders })),
    done: raw.done === true,
    doneAt: raw.done === true
      ? (typeof raw.doneAt === 'string' ? raw.doneAt.slice(0, 40) : nowIso())
      : null,
    annotations: cleanAnnotationMap(raw.annotations, tagKeysFor({ photos, workOrders }))
  };
}

/* ================= v38.7 — 제안서 · 마감재 (site.proposal) =================
   현장 하나에 딸린 제안 데이터. 공간별 슬롯에 고른 자재의 스냅샷(브랜드·제품명·모델·규격·이미지)을
   그대로 담는다 — 자재 라이브러리(정적 카탈로그)가 나중에 바뀌어도 이미 낸 제안서는 그대로 남는다.
   고객·시공자 응답에는 싣지 않는다(관리자 전용, sanitize 에서 isEditor 일 때만). */
const PROP_LIMITS = {
  spaces: 16,
  slots: 120,
  slotKey: 40,
  brand: 40,
  name: 80,
  model: 56,
  spec: 130,
  image: 420,
  materialId: 64,
  color: 16,
  category: 24,
  categoryLabel: 24,
  memo: 120,
  grout: 24,
  groutPlace: 40,
  groutCriteria: 120,
  extrasPerList: 40,
  extraUsage: 40,
  extraPlace: 60,
  /* v38.9 — 구역별 수기 항목(공간 8 × 12개) */
  manualPerSpace: 12,
  manualLabel: 30,
  /* v38.11 — 구역 슬롯 구성(공간 12 × 24줄) */
  slotRows: 24,
  check: 2000,
  /* v40.40 — 제안서 최상단 상호명(현장별) */
  firmName: 30
};
const PROP_STATUS = ['fixed', 'todo'];

function cleanPropText(v, max) {
  return String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max);
}
/* 이미지 — 앱이 올린 사진 id(32자 hex) 또는 카탈로그의 http(s) 주소 하나만 받는다. */
function cleanPropImage(v) {
  const s = String(v == null ? '' : v).trim();
  if (!s) return '';
  if (/^[0-9a-f-]{20,64}$/i.test(s)) return s;
  if (/^https?:\/\/[^\s]{4,400}$/i.test(s)) return s.slice(0, PROP_LIMITS.image);
  return '';
}
function cleanProposalSlot(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const brand = cleanPropText(raw.brand, PROP_LIMITS.brand);
  const name = cleanPropText(raw.name, PROP_LIMITS.name);
  const model = cleanPropText(raw.model, PROP_LIMITS.model);
  const spec = cleanPropText(raw.spec, PROP_LIMITS.spec);
  const status = PROP_STATUS.indexOf(raw.status) >= 0 ? raw.status : 'fixed';
  const out = {
    materialId: cleanPropText(raw.materialId, PROP_LIMITS.materialId),
    category: cleanPropText(raw.category, PROP_LIMITS.category),
    categoryLabel: cleanPropText(raw.categoryLabel, PROP_LIMITS.categoryLabel),
    brand, name, model, spec,
    image: cleanPropImage(raw.image),
    color: cleanPropText(raw.color, PROP_LIMITS.color),
    memo: cleanPropText(raw.memo, PROP_LIMITS.memo),
    status
  };
  /* 아무것도 고르지 않은 슬롯은 저장하지 않는다 — 목록이 부풀지 않게. */
  if (!brand && !name && !model && !spec && !out.image && !out.materialId) return null;
  return out;
}

/* v38.18 — 공통 항목 마스터(관리자 전용).
   공간별 자재 값은 지금처럼 proposal.slots 에 그대로 두고, 여기에는 고유 ID(common-*)별
   적용 공간·공통 값·개별 표시·변경 이력만 담는다. 기존 슬롯·제품·현장 데이터는 옮기지 않는다. */
const COMMON_SCOPES = ['space', 'all', 'conflict', 'restore', 'value', 'spaces'];
function cleanCommonItem(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const id = cleanPropText(raw.id, 40);
  if (!/^common-[a-z0-9-]{1,32}$/.test(id)) return null;
  const label = cleanPropText(raw.label, 20);
  if (!label) return null;
  const spaces = [];
  for (const k of Array.isArray(raw.spaces) ? raw.spaces : []) {
    const key = cleanPropText(k, PROP_LIMITS.slotKey);
    if (!key || spaces.indexOf(key) >= 0) continue;
    spaces.push(key);
    if (spaces.length >= 16) break;
  }
  return {
    id,
    label,
    slot: cleanPropText(raw.slot, PROP_LIMITS.slotKey),
    kind: raw.kind === 'product' ? 'product' : 'palette',
    active: raw.active !== false,
    order: Math.max(0, Math.min(99, parseInt(raw.order, 10) || 0)),
    value: cleanProposalSlot(raw.value),
    spaces,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt.slice(0, 40) : ''
  };
}
function cleanCommonRows(raw) {
  const rows = [];
  for (const r of Array.isArray(raw) ? raw : []) {
    if (rows.length >= 24) break;
    if (!r || typeof r !== 'object') continue;
    const slot = cleanPropText(r.slot, 80);
    if (!slot) continue;
    rows.push({
      slot,
      before: r.before ? cleanProposalSlot(r.before) : null,
      after: r.after ? cleanProposalSlot(r.after) : null,
      ov: r.ov === true,
      kept: r.kept === true
    });
  }
  return rows;
}
function cleanCommon(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const items = [];
  for (const it of Array.isArray(raw.items) ? raw.items : []) {
    const c = cleanCommonItem(it);
    if (!c || items.some((x) => x.id === c.id)) continue;
    items.push(c);
    if (items.length >= 24) break;
  }
  if (!items.length) return null;
  const ids = new Set(items.map((x) => x.id));
  const links = {};
  let nLink = 0;
  const srcLinks = (raw.links && typeof raw.links === 'object') ? raw.links : {};
  for (const k of Object.keys(srcLinks)) {
    if (nLink >= 200) break;
    const key = cleanPropText(k, 80);
    const id = cleanPropText(srcLinks[k], 40);
    if (!key || !ids.has(id)) continue;
    links[key] = id;
    nLink++;
  }
  const overrides = {};
  let nOvr = 0;
  const srcOvr = (raw.overrides && typeof raw.overrides === 'object') ? raw.overrides : {};
  for (const k of Object.keys(srcOvr)) {
    if (nOvr >= 200) break;
    const key = cleanPropText(k, 80);
    if (!key) continue;
    const o = (srcOvr[k] && typeof srcOvr[k] === 'object') ? srcOvr[k] : {};
    overrides[key] = {
      at: typeof o.at === 'string' ? o.at.slice(0, 40) : '',
      by: cleanPropText(o.by, 20)
    };
    nOvr++;
  }
  const history = [];
  for (const h of Array.isArray(raw.history) ? raw.history : []) {
    if (history.length >= 30) break;
    if (!h || typeof h !== 'object') continue;
    const itemId = cleanPropText(h.itemId, 40);
    if (!itemId) continue;
    const spaces = [];
    for (const k of Array.isArray(h.spaces) ? h.spaces : []) {
      const key = cleanPropText(k, PROP_LIMITS.slotKey);
      if (key && spaces.indexOf(key) < 0) spaces.push(key);
      if (spaces.length >= 16) break;
    }
    const spacesBefore = [];
    for (const k of Array.isArray(h.spacesBefore) ? h.spacesBefore : []) {
      const key = cleanPropText(k, PROP_LIMITS.slotKey);
      if (key && spacesBefore.indexOf(key) < 0) spacesBefore.push(key);
      if (spacesBefore.length >= 16) break;
    }
    history.push({
      id: cleanPropText(h.id, 40) || ('ch_' + history.length),
      at: typeof h.at === 'string' ? h.at.slice(0, 40) : nowIso(),
      by: cleanPropText(h.by, 20),
      scope: COMMON_SCOPES.indexOf(h.scope) >= 0 ? h.scope : 'space',
      itemId,
      itemLabel: cleanPropText(h.itemLabel, 20),
      spaces,
      rows: cleanCommonRows(h.rows),
      valueBefore: h.valueBefore ? cleanProposalSlot(h.valueBefore) : null,
      valueAfter: h.valueAfter ? cleanProposalSlot(h.valueAfter) : null,
      valueChanged: h.valueChanged === true,
      spacesBefore,
      note: cleanPropText(h.note, 40)
    });
  }
  return {
    v: 1,
    seededAt: typeof raw.seededAt === 'string' ? raw.seededAt.slice(0, 40) : '',
    items, links, overrides, history
  };
}

/* v40.33 — 현장에서 직접 더한 항목에 붙는 `적용 조건`(자재 분류 연결).
   앱의 finNormFilter 와 같은 모양({ cat, sub?, subs?, exact?, kw?, nkw? })만 남긴다.
   api/finish-items.js 의 cleanFilter 와 같은 규격이다. */
function cleanLayoutFilter(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const cat = cleanPropText(raw.cat, PROP_LIMITS.category);
  if (!cat || cat === 'all') return null;
  const out = { cat };
  const subs = [];
  for (const s of Array.isArray(raw.subs) ? raw.subs : []) {
    const v = cleanPropText(s, 24);
    if (!v || subs.indexOf(v) >= 0) continue;
    subs.push(v);
    if (subs.length >= 8) break;
  }
  if (subs.length) out.subs = subs;
  const sub = cleanPropText(raw.sub, 24);
  if (sub && !subs.length) out.sub = sub;
  if (raw.exact === true) out.exact = true;
  const kw = cleanPropText(raw.kw, 80);
  if (kw) out.kw = kw;
  const nkw = cleanPropText(raw.nkw, 80);
  if (nkw) out.nkw = nkw;
  return out;
}
function cleanLayoutFilters(raw) {
  const out = [];
  for (const f of Array.isArray(raw) ? raw : []) {
    const c = cleanLayoutFilter(f);
    if (!c) continue;
    if (out.some((x) => JSON.stringify(x) === JSON.stringify(c))) continue;
    out.push(c);
    if (out.length >= 6) break;
  }
  return out;
}
function cleanProposal(raw) {
  const src = (raw && typeof raw === 'object') ? raw : {};
  /* 공간별 대표 이미지 — { 공간키: 사진 id 또는 주소 } */
  const images = {};
  const rawImages = (src.images && typeof src.images === 'object') ? src.images : {};
  let nImg = 0;
  for (const k of Object.keys(rawImages)) {
    if (nImg >= PROP_LIMITS.spaces) break;
    const key = cleanPropText(k, PROP_LIMITS.slotKey);
    const url = cleanPropImage(rawImages[k]);
    if (!key || !url) continue;
    images[key] = url;
    nImg++;
  }
  /* 슬롯 — 키는 `공간.항목` (예: living.wallpaper) */
  const slots = {};
  const rawSlots = (src.slots && typeof src.slots === 'object') ? src.slots : {};
  let nSlot = 0;
  for (const k of Object.keys(rawSlots)) {
    if (nSlot >= PROP_LIMITS.slots) break;
    const key = cleanPropText(k, PROP_LIMITS.slotKey);
    if (!key) continue;
    const s = cleanProposalSlot(rawSlots[k]);
    if (!s) continue;
    slots[key] = s;
    nSlot++;
  }
  /* 줄눈·케라폭시 — 적용 위치별 한 줄 */
  const grout = [];
  for (const g of Array.isArray(src.grout) ? src.grout : []) {
    if (grout.length >= PROP_LIMITS.grout) break;
    if (!g || typeof g !== 'object') continue;
    const place = cleanPropText(g.place, PROP_LIMITS.groutPlace);
    const mat = cleanProposalSlot(g.material);
    const criteria = cleanPropText(g.criteria, PROP_LIMITS.groutCriteria);
    /* 빈 줄도 남긴다 — 화면에서 `+ 줄눈 항목`으로 방금 연 줄을 저장 전에 지워 버리지 않게. */
    grout.push({
      id: cleanPropText(g.id, 40) || ('gr_' + grout.length),
      place, criteria,
      material: mat,
      status: PROP_STATUS.indexOf(g.status) >= 0 ? g.status : (mat ? 'fixed' : 'todo')
    });
  }
  /* 자재·제품·가전 리스트에 직접 더한 항목 */
  const extras = {};
  for (const listKey of ['materials', 'products', 'appliances']) {
    const out = [];
    const arr = (src.extras && Array.isArray(src.extras[listKey])) ? src.extras[listKey] : [];
    for (const e of arr) {
      if (out.length >= PROP_LIMITS.extrasPerList) break;
      if (!e || typeof e !== 'object') continue;
      const mat = cleanProposalSlot(e);
      if (!mat) continue;
      out.push({
        id: cleanPropText(e.id, 40) || ('ex_' + out.length),
        usage: cleanPropText(e.usage, PROP_LIMITS.extraUsage),
        place: cleanPropText(e.place, PROP_LIMITS.extraPlace),
        materialId: mat.materialId, category: mat.category, categoryLabel: mat.categoryLabel,
        brand: mat.brand, name: mat.name, model: mat.model, spec: mat.spec,
        image: mat.image, color: mat.color,
        status: PROP_STATUS.indexOf(e.status) >= 0 ? e.status : 'fixed'
      });
    }
    extras[listKey] = out;
  }
  /* v38.9 — 구역별 수기 항목 { 공간키: [{ id, label, brand, name, model, spec, memo, color, image, status }] }.
     카탈로그에 없는 자재를 직접 적는 자리라 브랜드·제품명·규격·메모가 모두 비어 있으면 저장하지 않는다. */
  const manual = {};
  const rawManual = (src.manual && typeof src.manual === 'object') ? src.manual : {};
  let nManualSpace = 0;
  for (const k of Object.keys(rawManual)) {
    if (nManualSpace >= PROP_LIMITS.spaces) break;
    const key = cleanPropText(k, PROP_LIMITS.slotKey);
    const arr = Array.isArray(rawManual[k]) ? rawManual[k] : [];
    if (!key || !arr.length) continue;
    const rows = [];
    for (const e of arr) {
      if (rows.length >= PROP_LIMITS.manualPerSpace) break;
      if (!e || typeof e !== 'object') continue;
      const mat = cleanProposalSlot(e);
      const label = cleanPropText(e.label, PROP_LIMITS.manualLabel);
      if (!mat && !label) continue;
      rows.push({
        id: cleanPropText(e.id, 40) || ('mn_' + rows.length),
        label,
        materialId: mat ? mat.materialId : '',
        category: mat ? mat.category : '',
        categoryLabel: mat ? mat.categoryLabel : '',
        brand: mat ? mat.brand : '',
        name: mat ? mat.name : '',
        model: mat ? mat.model : '',
        spec: mat ? mat.spec : '',
        image: mat ? mat.image : '',
        color: mat ? mat.color : '',
        memo: cleanPropText(e.memo, PROP_LIMITS.memo),
        status: PROP_STATUS.indexOf(e.status) >= 0 ? e.status : 'fixed'
      });
    }
    if (rows.length){ manual[key] = rows; nManualSpace++; }
  }
  /* v38.11 — 현장별 구역 목록(추가·이름·삭제). [{ k, ko, en, foot, template }] */
  const spaces = [];
  for (const sp of Array.isArray(src.spaces) ? src.spaces : []) {
    if (spaces.length >= PROP_LIMITS.spaces) break;
    if (!sp || typeof sp !== 'object') continue;
    const k = cleanPropText(sp.k, PROP_LIMITS.slotKey);
    const ko = cleanPropText(sp.ko, 20);
    if (!k || !ko) continue;
    spaces.push({
      k, ko,
      en: cleanPropText(sp.en, 30),
      foot: cleanPropText(sp.foot, 60),
      template: cleanPropText(sp.template, 20)
    });
  }
  /* v38.11 — 구역 슬롯 구성(이름 수정·삭제·추가). { 공간키: [{ k, label, kind, custom }] } */
  const layout = {};
  const rawLayout = (src.layout && typeof src.layout === 'object') ? src.layout : {};
  let nLayoutSpace = 0;
  for (const k of Object.keys(rawLayout)) {
    if (nLayoutSpace >= PROP_LIMITS.spaces) break;
    const key = cleanPropText(k, PROP_LIMITS.slotKey);
    const arr = Array.isArray(rawLayout[k]) ? rawLayout[k] : [];
    if (!key || !arr.length) continue;
    const rows = [];
    for (const e of arr) {
      if (rows.length >= PROP_LIMITS.slotRows) break;
      if (!e || typeof e !== 'object') continue;
      const sk = cleanPropText(e.k, PROP_LIMITS.slotKey);
      if (!sk) continue;
      const row = {
        k: sk,
        label: cleanPropText(e.label, PROP_LIMITS.manualLabel) || sk,
        kind: e.kind === 'product' ? 'product' : 'palette',
        custom: e.custom === true,
        /* v38.19 — 현장에서 직접 이름을 바꾼 항목 표시(관리자 이름 변경이 덮지 않게). */
        renamed: e.renamed === true
      };
      /* v40.33 — 직접 더한 항목의 종류(그룹)와 이름·종류로 자동 만든 `적용 조건`.
         이 값이 있어야 항목 카드를 다시 눌렀을 때도 같은 조건이 그대로 걸린다. */
      if (e.custom === true){
        const g = cleanPropText(e.g, 16);
        if (g) row.g = g;
        const f = cleanLayoutFilters(e.f);
        if (f.length) row.f = f;
      }
      rows.push(row);
    }
    if (rows.length){ layout[key] = rows; nLayoutSpace++; }
  }
  /* v38.19 — 현장에서 숨긴 항목 목록 { 공간키: [항목키…] }.
     삭제 대신 숨김만 남긴다 — 고른 자재(slots)·공통 연결(links)은 그대로 보존된다. */
  const itemOff = {};
  const rawOff = (src.itemOff && typeof src.itemOff === 'object') ? src.itemOff : {};
  let nOffSpace = 0;
  for (const k of Object.keys(rawOff)) {
    if (nOffSpace >= PROP_LIMITS.spaces) break;
    const key = cleanPropText(k, PROP_LIMITS.slotKey);
    const arr = Array.isArray(rawOff[k]) ? rawOff[k] : [];
    const keys = [];
    for (const it of arr) {
      const ik = cleanPropText(it, PROP_LIMITS.slotKey);
      if (!ik || keys.indexOf(ik) >= 0) continue;
      keys.push(ik);
      if (keys.length >= PROP_LIMITS.slotRows) break;
    }
    if (!key || !keys.length) continue;
    itemOff[key] = keys;
    nOffSpace++;
  }
  /* v40.70 — 공간별 `메테리얼 적용` 기록(고객제안서 공간 사진 실사화).
     hash 는 그때 고른 마감재 구성의 해시다 — 지금 구성과 다르면 화면이 `자재 변경됨 · 재적용` 을 띄운다.
     origImage 는 처음(적용 전) 공간 사진이라 되돌리기가 언제나 그 사진으로 돌아간다. */
  const render = {};
  const rawRender = (src.render && typeof src.render === 'object') ? src.render : {};
  let nRender = 0;
  for (const k of Object.keys(rawRender)) {
    if (nRender >= PROP_LIMITS.spaces) break;
    const key = cleanPropText(k, PROP_LIMITS.slotKey);
    const r = rawRender[k];
    if (!key || !r || typeof r !== 'object') continue;
    const hash = cleanPropText(r.hash, 40);
    if (!hash) continue;
    render[key] = {
      hash,
      jobId: cleanPropText(r.jobId, 64),
      resultFileId: cleanPropText(r.resultFileId, 64),
      photoId: cleanPropImage(r.photoId),
      prevImage: cleanPropImage(r.prevImage),
      origImage: cleanPropImage(r.origImage),
      count: Math.max(0, Math.min(64, parseInt(r.count, 10) || 0)),
      at: typeof r.at === 'string' ? r.at.slice(0, 40) : ''
    };
    nRender++;
  }
  /* v38.18 — 공통 항목 마스터는 있을 때만 싣는다(기존 현장 데이터는 그대로). */
  const out = {
    updatedAt: typeof src.updatedAt === 'string' ? src.updatedAt.slice(0, 40) : nowIso(),
    images,
    slots,
    spaces,
    layout,
    grout,
    extras,
    manual,
    itemOff,
    /* v40.40 — 제안서 최상단 상호명. 비어 있으면 화면이 기본 브랜드(오하우)를 쓴다. */
    firmName: cleanPropText(src.firmName, PROP_LIMITS.firmName),
    /* v40.70 — 마감재를 바꾸면 자동으로 다시 실사화할지(현장별 토글, 기본 꺼짐 = 비용 보호). */
    renderAuto: src.renderAuto === true,
    check: String(src.check == null ? '' : src.check).slice(0, PROP_LIMITS.check)
  };
  if (nRender) out.render = render;
  const common = cleanCommon(src.common);
  if (common) out.common = common;
  return out;
}

function cleanSite(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const name = cleanText(raw.name, LIMITS.name);
  if (!name) return null;
  let start = cleanDate(raw.start);
  let end = cleanDate(raw.end);
  if (start && end && end < start) end = start;
  const listArr = Array.isArray(raw.tasks) ? raw.tasks.slice(0, LIMITS.tasks) : [];
  const tasks = [];
  const taskIds = new Set();
  for (let i = 0; i < listArr.length; i++) {
    const t = cleanTask(listArr[i], i);
    if (!t) continue;
    /* v38.12 — 같은 id 가 두 번 들어오면 화면에서는 첫 줄만 고쳐지고 나머지는 유령 줄로 남는다.
       저장할 때 id 를 갈라 두어 중복이 쌓이지 않게 한다. */
    if (taskIds.has(t.id)) t.id = newId('t') + i;
    taskIds.add(t.id);
    tasks.push(t);
  }
  return {
    id: cleanId(raw.id) || newId('site'),
    name,
    pyeong: cleanText(raw.pyeong, LIMITS.pyeong),
    /* 현장 전체 주소 — 관리자·고객·시공자 화면 공통정보에 함께 보인다. */
    address: cleanText(raw.address, LIMITS.address),
    start,
    end,
    viewPin: typeof raw.viewPin === 'string' ? cleanText(raw.viewPin, 20) : '',
    /* 현장 공통정보 — 고객·협력업체 화면에 함께 보인다(모두 선택 입력). */
    lobbyPin: cleanText(raw.lobbyPin, LIMITS.lobbyPin),
    doorPin: cleanText(raw.doorPin, LIMITS.doorPin),
    managerPhone: cleanText(raw.managerPhone, LIMITS.managerPhone),
    /* 담당자 이름·직책 — 전화번호와 함께 `이름 직책 · 010-…` 로 보인다(모두 선택). */
    managerName: cleanText(raw.managerName, LIMITS.managerName),
    managerTitle: cleanText(raw.managerTitle, LIMITS.managerTitle),
    clientName: cleanText(raw.clientName, 40),
    clientPhone: cleanText(raw.clientPhone, 32),
    clientMoveIn: cleanText(raw.clientMoveIn, 20),
    clientFamily: cleanText(raw.clientFamily, 80),
    clientMemo: cleanText(raw.clientMemo, 500),
    /* v39.76 — 현장별 목표 마진율(이윤율 %). 비어 있으면 기본 20%를 쓴다.
       지출·수익 계산은 그대로이고 화면의 목표 이익·지출 한도만 이 값으로 정해진다. */
    targetMargin: (() => {
      const n = Number(raw.targetMargin);
      if (raw.targetMargin === null || raw.targetMargin === undefined || raw.targetMargin === '') return null;
      if (!Number.isFinite(n)) return null;
      return Math.max(0, Math.min(99, Math.round(n * 10) / 10));
    })(),
    /* 시공자 전용 링크 키 — 관리자만 받는다. 없으면 관리자 화면에서 백필한다. */
    partnerKey: (typeof raw.partnerKey === 'string' && PARTNER_KEY_RE.test(raw.partnerKey)) ? raw.partnerKey : '',
    /* 고객 전용 링크 키 — 관리자만 받는다. 없으면 읽을 때 백필한다. */
    clientKey: (typeof raw.clientKey === 'string' && PARTNER_KEY_RE.test(raw.clientKey)) ? raw.clientKey : '',
    sample: raw.sample === true,
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt.slice(0, 40) : nowIso(),
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt.slice(0, 40) : nowIso(),
    payments: cleanPayments(raw.payments),
    contracts: cleanContractList(raw.contracts),
    /* 손익정산 — 관리자 응답에만 실린다(고객·시공자 sanitize 에는 포함하지 않는다). */
    finance: cleanFinance(raw.finance),
    /* 추가공사·변경(고객 서명 포함) · AS·하자 접수 — 현장에 종속된 기록. */
    changes: cleanChangeList(raw.changes),
    asRequests: cleanAsList(raw.asRequests),
    /* v38.7 — 제안서 · 마감재 리스트. 관리자 응답에만 실린다. */
    proposal: cleanProposal(raw.proposal),
    tasks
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
    start,
    end,
    sample: true,
    createdAt: nowIso(),
    updatedAt: nowIso(),
    payments: cleanPayments(null),
    contracts: [],
    tasks
  };
}

function seedDoc() {
  return {
    version: 1, rev: 1, updatedAt: nowIso(), companyBank: cleanCompanyBank(null), sites: [sampleSite()],
    teamEvents: [], teamMembers: [], teamLabels: [], teamRequests: [], estimates: []
  };
}

/* 목록 하나를 정리하면서 id 중복을 막는다(신청서·일정·팀원·라벨 공통). */
function cleanTeamList(raw, max, cleanOne) {
  const out = [];
  const seen = new Set();
  for (const item of Array.isArray(raw) ? raw : []) {
    if (out.length >= max) break;
    const c = cleanOne(item);
    if (!c || seen.has(c.id)) continue;
    seen.add(c.id);
    out.push(c);
  }
  return out;
}


/* ================= v40.46 — 견적서 (순수 견적 장부) =================
   현장(sites)·계약·손익(finance)과 연동하지 않는다. 독립 목록 `estimates` 하나로만 저장한다. */
const EST_UNITS = ['평', '㎡', 'm', '식', '개', '세트', '회', '품', '롤', 'BOX', '짝', '개소', 'H', '회로', '구', '1T', '자'];
const EST_CHANGE_KIND = ['추가', '변경', '삭제'];
const EST_CHANGE_STATUS = ['요청', '승인', '완료', '반려'];
function cleanEstMoney(v) {
  const n = Number(v);
  if (!Number.isFinite(n) || n === 0) return 0;
  return Math.max(-1000000000, Math.min(1000000000, Math.round(n)));
}
function cleanEstQty(v) {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.round(n * 100) / 100;
}
function cleanEstLine(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const name = cleanText(raw.name, 120);
  if (!name) return null;
  const trade = cleanText(raw.trade, 20);
  if (!trade) return null;
  const unit = EST_UNITS.indexOf(raw.unit) >= 0 ? raw.unit : cleanText(raw.unit, 6) || '식';
  return {
    id: cleanId(raw.id) || newId('el'),
    trade,
    mid: cleanText(raw.mid, 40),
    name,
    spec: cleanText(raw.spec, 120),
    brand: cleanText(raw.brand, 80),
    unit,
    qty: cleanEstQty(raw.qty),
    sale: cleanEstMoney(raw.sale),
    cost: cleanEstMoney(raw.cost),
    mat: cleanEstMoney(raw.mat), labor: cleanEstMoney(raw.labor), out: cleanEstMoney(raw.out),
    trans: cleanEstMoney(raw.trans), exp: cleanEstMoney(raw.exp),
    note: cleanText(raw.note, 120),
    /* v40.54 — 물량 자동 산출로 채운 수량이면 1 */
    qa: raw.qa === 1 || raw.qa === true ? 1 : 0,
    /* v41.4 — 창호·타일 계산기로 채운 줄(win|tile)과 그 근거 */
    /* v41.4 — 계산기 8개(철거 demo · 전기 elec · 목공 wood · 욕실 bath · 필름 film · 도장 paint · 도배 paper · 마루 floor) 추가 */
    ...(EC_LINE_KINDS.indexOf(raw.calc) >= 0 ? { calc: raw.calc, calcWhy: cleanText(raw.calcWhy, 100) } : {})
  };
}
/* v41.4 — 창호·타일 계산기 입력값. 숫자는 범위 안으로, 글자는 짧게, 목록은 개수 제한. */
const EC_WIN_TYPES = ['bdbl', 'bsgl', 'idbl', 'isgl'];
const EC_LINE_KINDS = ['win', 'tile', 'demo', 'elec', 'wood', 'bath', 'film', 'paint', 'paper', 'floor'];
/* v41.4 — 일반 계산기 입력값: 공종 코드마다 칸 20개까지, 숫자는 0~100000, 글자(선택값)는 20자 */
function cleanEstCalcF(raw) {
  if (!raw || typeof raw !== 'object') return undefined;
  const out = {};
  for (const code of EC_LINE_KINDS.slice(2)) {
    const v = raw[code];
    if (!v || typeof v !== 'object') continue;
    const o = {};
    for (const k of Object.keys(v).slice(0, 20)) {
      if (!/^[a-zA-Z][a-zA-Z0-9]{0,11}$/.test(k)) continue;
      const x = v[k];
      if (typeof x === 'number') { if (Number.isFinite(x)) o[k] = Math.round(Math.max(0, Math.min(100000, x)) * 100) / 100; }
      else if (typeof x === 'string') o[k] = x.slice(0, 20);
    }
    if (Object.keys(o).length) out[code] = o;
  }
  return Object.keys(out).length ? out : undefined;
}
const EC_TILE_KEYS = ['300×300|국산', '300×600|국산', '300×600|수입', '600×600|국산', '600×600|수입', '600×1200|국산', '600×1200|수입',
  '900×900|국산', '900×900|수입', '1200×1200|중국산', '1200×1200|수입'];
function ecNumIn(v, lo, hi) {
  if (v === '' || v === null || v === undefined) return '';
  const n = Number(v);
  if (!Number.isFinite(n)) return '';
  return Math.round(Math.max(lo, Math.min(hi, n)) * 100) / 100;
}
function cleanEstCalc(raw) {
  if (!raw || typeof raw !== 'object') return undefined;
  const out = {};
  const w = raw.win && typeof raw.win === 'object' ? raw.win : null;
  if (w) {
    out.win = {
      brand: w.brand === 'LX' ? 'LX' : 'KCC',
      demo: w.demo ? 1 : 0, mortar: w.mortar ? 1 : 0, lift: w.lift ? 1 : 0, screen: w.screen ? 1 : 0,
      rows: (Array.isArray(w.rows) ? w.rows : []).slice(0, 40).filter((r) => r && typeof r === 'object').map((r) => ({
        place: cleanText(r.place, 30),
        type: EC_WIN_TYPES.indexOf(r.type) >= 0 ? r.type : 'bdbl',
        w: ecNumIn(r.w, 0, 20000), h: ecNumIn(r.h, 0, 10000), n: ecNumIn(r.n, 0, 50)
      }))
    };
  }
  const t = raw.tile && typeof raw.tile === 'object' ? raw.tile : null;
  if (t) {
    out.tile = {
      labor: t.labor === 'sqm' ? 'sqm' : 'pum',
      spaces: (Array.isArray(t.spaces) ? t.spaces : []).slice(0, 30).filter((s) => s && typeof s === 'object').map((s) => {
        const kind = ['bath', 'wall', 'floor'].indexOf(s.kind) >= 0 ? s.kind : 'bath';
        const o = { name: cleanText(s.name, 30), kind };
        if (kind === 'bath') Object.assign(o, { w: ecNumIn(s.w, 0, 30), d: ecNumIn(s.d, 0, 30), h: ecNumIn(s.h, 0, 6), door: ecNumIn(s.door, 0, 5), tub: s.tub ? 1 : 0 });
        else o.area = ecNumIn(s.area, 0, 500);
        if (EC_TILE_KEYS.indexOf(s.wallT) >= 0) o.wallT = s.wallT;
        if (EC_TILE_KEYS.indexOf(s.floorT) >= 0) o.floorT = s.floorT;
        return o;
      })
    };
  }
  const f = cleanEstCalcF(raw.f);
  if (f) out.f = f;
  return Object.keys(out).length ? out : undefined;
}
/* v40.54 — 물량 산출 기준(전용면적㎡·방·욕실·천장고m). 비운 값은 저장하지 않는다(화면이 평형으로 추정). */
function cleanEstQa(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object') return out;
  const lim = { area: [10, 1000], rooms: [0, 20], baths: [0, 10], ceil: [1.8, 6] };
  for (const k of Object.keys(lim)) {
    const n = Number(raw[k]);
    if (raw[k] === '' || raw[k] === null || raw[k] === undefined || !Number.isFinite(n)) continue;
    out[k] = Math.round(Math.max(lim[k][0], Math.min(lim[k][1], n)) * 10) / 10;
  }
  /* v41.4 — 물량 자동 산출 `정지`가 저장 때 빠져 다시 열면 `사용`으로 돌아가던 것을 고침 */
  if (raw.off === true || raw.off === 1) out.off = true;
  return out;
}
function cleanEstChange(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const content = cleanText(raw.content, 200);
  /* 빈 줄도 남긴다 — 화면에서 방금 추가한 줄이 저장 때 사라지지 않게. */
  if (!content && !cleanId(raw.id)) return null;
  return {
    id: cleanId(raw.id) || newId('ch'),
    date: cleanDate(raw.date),
    kind: EST_CHANGE_KIND.indexOf(raw.kind) >= 0 ? raw.kind : '추가',
    trade: cleanText(raw.trade, 20),
    content,
    spec: cleanText(raw.spec, 80),
    unit: cleanText(raw.unit, 6),
    amount: cleanEstMoney(raw.amount),
    status: EST_CHANGE_STATUS.indexOf(raw.status) >= 0 ? raw.status : '요청'
  };
}
function cleanEstimate(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const id = cleanId(raw.id);
  if (!id) return null;
  const items = [];
  for (const it of Array.isArray(raw.items) ? raw.items : []) {
    if (items.length >= LIMITS.estItems) break;
    const c = cleanEstLine(it);
    if (c) items.push(c);
  }
  const changes = [];
  for (const ch of Array.isArray(raw.changes) ? raw.changes : []) {
    if (changes.length >= LIMITS.estChanges) break;
    const c = cleanEstChange(ch);
    if (c) changes.push(c);
  }
  const co = (raw.company && typeof raw.company === 'object') ? raw.company : {};
  const mg = (raw.manager && typeof raw.manager === 'object') ? raw.manager : {};
  return {
    id,
    siteName: cleanText(raw.siteName, LIMITS.name),
    address: cleanText(raw.address, 200),
    pyeong: cleanText(raw.pyeong, LIMITS.pyeong),
    clientName: cleanText(raw.clientName, 40),
    clientPhone: cleanText(raw.clientPhone, 30),
    quoteDate: cleanDate(raw.quoteDate),
    validUntil: cleanDate(raw.validUntil),
    period: cleanText(raw.period, 40),
    scope: cleanText(raw.scope, 300),
    company: {
      name: cleanText(co.name, 60), ceo: cleanText(co.ceo, 30), phone: cleanText(co.phone, 30),
      bizNo: cleanText(co.bizNo, 30), address: cleanText(co.address, 200)
    },
    manager: { name: cleanText(mg.name, 30), phone: cleanText(mg.phone, 30) },
    items, changes,
    qa: cleanEstQa(raw.qa),
    /* v41.4 — 창호·타일 계산기 */
    ...(cleanEstCalc(raw.calc) ? { calc: cleanEstCalc(raw.calc) } : {}),
    createdAt: isoText(raw.createdAt),
    updatedAt: isoText(raw.updatedAt)
  };
}
function cleanEstimateList(raw) {
  return cleanTeamList(raw, LIMITS.estimates, cleanEstimate);
}

function normalizeDoc(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.sites)) return null;
  const sites = [];
  for (let i = 0; i < raw.sites.length && sites.length < LIMITS.sites; i++) {
    const s = cleanSite(raw.sites[i]);
    if (s) sites.push(s);
  }
  return {
    version: 1,
    rev: Number.isFinite(raw.rev) ? raw.rev : 1,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : nowIso(),
    /* v39.69 — 회사 입금 계좌(설정 화면). 관리자 응답에만 실린다. */
    companyBank: cleanCompanyBank(raw.companyBank),
    /* v39.85 — 팀 캘린더 · 사내 신청서(관리자 응답에만 실린다). */
    teamEvents: cleanTeamList(raw.teamEvents, LIMITS.teamEvents, cleanTeamEvent),
    teamMembers: cleanTeamList(raw.teamMembers, LIMITS.teamMembers, cleanTeamMember),
    teamLabels: cleanTeamList(raw.teamLabels, LIMITS.teamLabels, cleanTeamLabel),
    teamRequests: cleanTeamList(raw.teamRequests, LIMITS.teamRequests, cleanTeamRequest),
    /* v40.46 — 견적서(관리자 응답에만 실린다). */
    estimates: cleanEstimateList(raw.estimates),
    /* v40.48 — 홈 카테고리 개인화 설정(관리자 응답에만 실린다). */
    homeLayout: cleanHomeLayout(raw.homeLayout),
    /* v41.8 — 공용 홈 대표 이미지. 예전에는 읽을 때마다 이 값이 빠져, 한 번 고른 대표 이미지가
       다음 저장에서 사라지고(정리 단계가 '안 쓰는 파일'로 보고) 그 사진 파일까지 지워질 수 있었다. */
    homeHeroImage: cleanHomeHeroId(raw.homeHeroImage),
    sites
  };
}

function cleanHomeHeroId(v) {
  if (typeof v !== 'string' || !v) return '';
  return cleanPhotoId(v) || cleanId(v) || '';
}

/*
 * 상태는 저장소의 고정 키 하나에 통째로 쓴다 — 목록 조회(list)도, 여러 버전 파일도 없다.
 * 읽기는 GET 한 번이라 페이지 조회가 아무리 많아도 저장소 한도에 부담이 없다.
 *
 * v17: 읽을 때의 헤더(=버전 토큰)를 문서에 숨겨 두고, 쓸 때 그 헤더일 때만 교체한다(CAS).
 *      그 사이 다른 사람이 먼저 저장했으면 다시 읽어 내 변경만 다시 얹어 재시도한다(3-way rebase).
 *      재시도 안에서도 계속 부딪히면 409 Conflict 로 알린다.
 */
const BASE_PROP = '__base';
const HEAD_PROP = '__head';
const CONFLICT_CODE = 'WRITE_CONFLICT';
const WRITE_TRIES = 8;

function cloneJson(v) { return v === undefined ? undefined : JSON.parse(JSON.stringify(v)); }
function jsonEq(a, b) { return JSON.stringify(a) === JSON.stringify(b); }

function attachMeta(doc, base, head) {
  Object.defineProperty(doc, BASE_PROP, { value: base, enumerable: false, configurable: true, writable: true });
  Object.defineProperty(doc, HEAD_PROP, { value: head, enumerable: false, configurable: true, writable: true });
}

function conflictError() {
  const e = new Error('다른 곳에서 먼저 저장했습니다. 최신 내용을 불러와 다시 시도해 주세요.');
  e.code = CONFLICT_CODE;
  return e;
}

function isConflict(e) { return !!(e && e.code === CONFLICT_CODE); }

/*
 * 3-way 병합 — 같은 문서를 두 사람이 고쳤을 때 서로 다른 부분은 모두 살린다.
 * base: 내가 읽었을 때의 내용, mine: 내가 바꾼 내용, latest: 그 사이 다른 사람이 저장한 내용.
 * 목록은 id 기준으로 맞추고, 같은 항목의 같은 필드를 둘 다 바꿨으면 내 값을 쓴다.
 */
function mergeList(baseList, mineList, latestList, mergeItem) {
  const base = Array.isArray(baseList) ? baseList : [];
  const mine = Array.isArray(mineList) ? mineList : [];
  const latest = Array.isArray(latestList) ? latestList : [];
  const baseById = new Map(base.map((x) => [x.id, x]));
  const mineById = new Map(mine.map((x) => [x.id, x]));
  const latestById = new Map(latest.map((x) => [x.id, x]));
  const out = [];
  for (const item of latest) {
    if (!baseById.has(item.id)) { out.push(item); continue; }
    if (!mineById.has(item.id)) continue;
    const b = baseById.get(item.id);
    const m = mineById.get(item.id);
    out.push(jsonEq(b, m) ? item : (mergeItem ? mergeItem(b, m, item) : mergePlain(b, m, item)));
  }
  for (const item of mine) {
    if (!baseById.has(item.id) && !latestById.has(item.id)) out.push(item);
  }
  /* v38.12 — 같은 id 가 두 번 쌓이지 않게 한 번 더 막는다(옛 데이터·경합으로 생긴 중복 방지). */
  const seen = new Set();
  return out.filter((item) => {
    if (!item || seen.has(item.id)) return false;
    seen.add(item.id);
    return true;
  });
}

function mergeMapOfLists(baseMap, mineMap, latestMap, mergeItem) {
  const base = (baseMap && typeof baseMap === 'object') ? baseMap : {};
  const mine = (mineMap && typeof mineMap === 'object') ? mineMap : {};
  const latest = (latestMap && typeof latestMap === 'object') ? latestMap : {};
  const out = {};
  const keys = new Set(Object.keys(base).concat(Object.keys(mine)).concat(Object.keys(latest)));
  for (const key of keys) {
    const b = base[key];
    const m = mine[key];
    const l = latest[key];
    if (jsonEq(b, m)) {
      if (l !== undefined) out[key] = l;
      continue;
    }
    const merged = mergeList(b, m, l, mergeItem);
    if (merged.length) out[key] = merged;
  }
  return out;
}

function mergePlain(base, mine, latest, special) {
  const b = base || {};
  const m = mine || {};
  const out = Object.assign({}, latest || {});
  const keys = new Set(Object.keys(b).concat(Object.keys(m)).concat(Object.keys(latest || {})));
  for (const key of keys) {
    if (special && special[key]) {
      out[key] = special[key](b[key], m[key], (latest || {})[key]);
      continue;
    }
    if (jsonEq(b[key], m[key])) {
      if (latest && Object.prototype.hasOwnProperty.call(latest, key)) out[key] = latest[key];
      else delete out[key];
      continue;
    }
    if (Object.prototype.hasOwnProperty.call(m, key)) out[key] = m[key];
    else delete out[key];
  }
  return out;
}

function mergeTask(base, mine, latest) {
  return mergePlain(base, mine, latest, {
    tags: (b, m, l) => mergeMapOfLists(b, m, l),
    annotations: (b, m, l) => mergeMapOfLists(b, m, l)
  });
}

function mergeSite(base, mine, latest) {
  return mergePlain(base, mine, latest, {
    tasks: (b, m, l) => mergeList(b, m, l, mergeTask),
    contracts: (b, m, l) => mergeList(b, m, l),
    changes: (b, m, l) => mergeList(b, m, l),
    asRequests: (b, m, l) => mergeList(b, m, l),
    payments: (b, m, l) => mergePlain(b, m, l),
    /* v38.12 — 제안서는 통째로 갈아 끼우지 않고 칸(공간·슬롯) 단위로 합친다.
       두 기기에서 다른 방의 마감재를 골라도 서로의 선택이 지워지지 않는다. */
    proposal: (b, m, l) => mergePlain(b, m, l, {
      images: (ib, im, il) => mergePlain(ib, im, il),
      slots: (sb, sm, sl) => mergePlain(sb, sm, sl),
      layout: (lb, lm, ll) => mergePlain(lb, lm, ll),
      extras: (xb, xm, xl) => mergePlain(xb, xm, xl),
      grout: (gb, gm, gl) => mergePlain(gb, gm, gl)
    }),
    finance: (b, m, l) => mergePlain(b, m, l, {
      expenses: (eb, em, el) => mergeList(eb, em, el)
    })
  });
}

function mergeTeamEvent(base, mine, latest) {
  return mergePlain(base, mine, latest, {
    todos: (b, m, l) => mergeList(b, m, l)
  });
}

function mergeDoc(base, mine, latest) {
  const sites = mergeList(base.sites, mine.sites, latest.sites, mergeSite);
  return {
    version: 1,
    rev: latest.rev,
    updatedAt: latest.updatedAt,
    /* v39.69 — 회사 입금 계좌는 마지막에 저장한 값을 쓴다. */
    companyBank: (mine && mine.companyBank && jsonEq((base || {}).companyBank, mine.companyBank))
      ? ((latest || {}).companyBank || cleanCompanyBank(null))
      : cleanCompanyBank(mine && mine.companyBank),
    /* v39.85 — 팀 캘린더는 항목(id) 단위로 합친다 — 두 기기에서 다른 일정을 넣어도 서로 지워지지 않는다. */
    teamEvents: mergeList((base || {}).teamEvents, (mine || {}).teamEvents, (latest || {}).teamEvents, mergeTeamEvent),
    teamMembers: mergeList((base || {}).teamMembers, (mine || {}).teamMembers, (latest || {}).teamMembers),
    teamLabels: mergeList((base || {}).teamLabels, (mine || {}).teamLabels, (latest || {}).teamLabels),
    teamRequests: mergeList((base || {}).teamRequests, (mine || {}).teamRequests, (latest || {}).teamRequests),
    estimates: mergeList((base || {}).estimates, (mine || {}).estimates, (latest || {}).estimates),
    /* v41.8 — 동시 저장이 부딪혀 다시 합칠 때 이 두 값이 빠져, 홈 화면 설정·홈 대표 이미지가 조용히 사라졌다.
       내가 바꿨으면 내 값, 아니면 그 사이 저장된 값. */
    homeLayout: pickTop(base, mine, latest, 'homeLayout', null),
    homeHeroImage: pickTop(base, mine, latest, 'homeHeroImage', ''),
    sites
  };
}

function pickTop(base, mine, latest, key, empty) {
  const b = (base || {})[key], m = (mine || {})[key], l = (latest || {})[key];
  const v = jsonEq(b, m) ? l : m;
  return v === undefined ? empty : v;
}

async function readDoc() {
  for (let attempt = 0; attempt < 3; attempt++) {
    const snap = await readStateSnapshot();
    if (snap.text != null && snap.text !== '') {
      let parsed = null;
      try { parsed = normalizeDoc(JSON.parse(snap.text)); } catch (e) { parsed = null; }
      if (!parsed) throw new Error('저장된 공정표를 읽지 못했습니다. 잠시 뒤 다시 시도해 주세요.');
      attachMeta(parsed, cloneJson(parsed), snap.head);
      return parsed;
    }
    const seeded = seedDoc();
    attachMeta(seeded, cloneJson(seeded), null);
    try {
      await writeDoc(seeded, true);
      return seeded;
    } catch (e) {
      if (!isConflict(e)) throw e;
      /* 다른 인스턴스가 먼저 예시 현장을 만들었다 — 다시 읽는다. */
    }
  }
  throw new Error('공정표를 불러오지 못했습니다. 잠시 뒤 다시 시도해 주세요.');
}

async function writeDoc(doc, keepRev) {
  const base = doc[BASE_PROP] || cloneJson(doc);
  const mine = cloneJson(doc);
  let head = doc[HEAD_PROP];
  let latest = null;
  for (let attempt = 0; attempt < WRITE_TRIES; attempt++) {
    const target = attempt === 0 ? mine : mergeDoc(base, mine, latest);
    if (!(keepRev && attempt === 0)) {
      target.rev = Math.max(Number(target.rev) || 0, Number(base.rev) || 0) + 1;
    }
    target.updatedAt = nowIso();
    const res = await writeState(JSON.stringify(target), { expectedHead: head, rev: target.rev });
    if (res.ok) {
      /* 호출자가 들고 있는 doc 참조 그대로 최신 내용으로 바꿔 둔다(이후 응답·추가 저장용). */
      for (const key of Object.keys(doc)) delete doc[key];
      Object.assign(doc, cloneJson(target));
      attachMeta(doc, cloneJson(target), res.head);
      return doc;
    }
    const snap = await readStateSnapshot();
    head = snap.head;
    let parsed = null;
    if (snap.text) {
      try { parsed = normalizeDoc(JSON.parse(snap.text)); } catch (e) { parsed = null; }
    }
    latest = parsed || seedDoc();
  }
  throw conflictError();
}

/* 관리자 화면용 저장소 사용량 — 2분에 한 번만 실제로 잰다. */
let usageCache = { at: 0, bytes: 0, source: '' };
async function storageBytesFor(doc) {
  if (usageCache.at && Date.now() - usageCache.at < 120000) return usageCache;
  let bytes = null;
  let source = '';
  try {
    const u = await storageUsage();
    if (u && Number.isFinite(u.bytes) && u.bytes >= 0) { bytes = u.bytes; source = 'redis'; }
  } catch (e) {}
  if (bytes == null) {
    /* INFO 를 지원하지 않는 저장소 — 저장된 본문과 파일 바이트를 직접 합산한다. */
    try {
      const snap = await readStateSnapshot();
      let sum = Buffer.byteLength(String(snap.text || ''), 'utf8');
      const ids = fileIds(doc);
      const keys = [];
      for (const id of ids.photos) keys.push(fileKey('photo', id));
      for (const id of ids.docs) keys.push(fileKey('contract', id));
      for (const id of ids.workOrders) keys.push(fileKey('workorder', id));
      for (const id of ids.signatures) keys.push(fileKey('signature', id));
      const files = await measureStoredBytes(keys);
      sum += files == null ? 0 : files;
      bytes = sum;
      source = 'local';
    } catch (e) { bytes = null; }
  }
  if (bytes != null) usageCache = { at: Date.now(), bytes, source };
  return usageCache;
}

function storageReport(usage) {
  const n = Math.max(0, Number(usage && usage.bytes) || 0);
  return {
    bytes: n,
    limit: STORAGE_LIMIT,
    percent: Math.round((n / STORAGE_LIMIT) * 1000) / 10,
    source: (usage && usage.source) || ''
  };
}

function fileIds(doc) {
  /* v39.88 — 파일 목록은 lib/filerefs.js 한 곳에서 만든다.
     백업(/api/backup)과 이 파일의 정리(pruneFiles)·용량 계산이 같은 목록을 쓰게 해서,
     "백업에는 빠졌는데 정리에서는 지워지는" 어긋남(제안서 사진·홈 대표 이미지)을 없앴다. */
  return stateFileSets(doc);
}

/*
 * 사진·계약서·작업지시서 파일이 문서에서 빠지면 저장소(Redis)에서도 실제로 지운다.
 * 키를 바로 알므로 목록 조회 없이 지우고, 지운 뒤 다시 확인한 결과를 돌려준다.
 */
async function pruneFiles(before, doc) {
  const after = fileIds(doc);
  const photos = [];
  for (const id of before.photos) if (!after.photos.has(id)) photos.push(id);
  const docs = [];
  for (const id of before.docs) if (!after.docs.has(id)) docs.push(id);
  const workOrders = [];
  for (const id of before.workOrders) if (!after.workOrders.has(id)) workOrders.push(id);
  const signatures = [];
  for (const id of before.signatures) if (!after.signatures.has(id)) signatures.push(id);

  const out = { photos: 0, contracts: 0, workOrders: 0, signatures: 0, remaining: 0 };
  if (photos.length) {
    const r = await deleteStoredFiles('photo', photos);
    out.photos = r.deleted;
    out.remaining += r.remaining;
  }
  if (docs.length) {
    const r = await deleteStoredFiles('contract', docs);
    out.contracts = r.deleted;
    out.remaining += r.remaining;
  }
  if (workOrders.length) {
    const r = await deleteStoredFiles('workorder', workOrders);
    out.workOrders = r.deleted;
    out.remaining += r.remaining;
  }
  if (signatures.length) {
    const r = await deleteStoredFiles('signature', signatures);
    out.signatures = r.deleted;
    out.remaining += r.remaining;
  }
  out.total = out.photos + out.contracts + out.workOrders + out.signatures;
  return out;
}

function findSite(doc, id) {
  return (doc.sites || []).find((s) => s.id === id) || null;
}

/* 고객 화면에 작업지시서를 공개하지 않은 공정은 목록·태그·메모까지 통째로 가린다. */
function tasksForClient(tasks) {
  return (tasks || []).map((raw) => {
    /* 담당 반장·업체 연락처는 관리자 전용 — 고객 응답에는 어떤 형태로도 넣지 않는다. */
    const t = Object.assign({}, raw);
    delete t.workerName;
    delete t.workerTitle;
    delete t.workerPhone;
    delete t.supplierName;
    delete t.supplierTitle;
    delete t.supplierPhone;
    if (t.woPublic !== false) return t;
    const woIds = new Set();
    for (const w of t.workOrders || []) woIds.add(w.id);
    const tags = {};
    for (const k of Object.keys(t.tags || {})) {
      if (!woIds.has(k)) tags[k] = t.tags[k];
    }
    return Object.assign({}, t, { workOrders: [], workOrderMemo: '', tags });
  });
}

/*
 * 시공자(협력업체) 응답 — 그 현장 하나만, 보기 전용.
 * 내려보내지 않는 것: 계약서·정산(선금/중도금/잔금)·동호수 확인값·고객 태그·고객 그림/글자.
 * 내려보내는 것: 공정 일정·현장 공통정보(공동현관/세대현관 비번·담당자 연락처)·
 *   마감사진·작업지시서(파일·메모, 고객 공개 여부와 무관)·관리자 태그·관리자 마킹.
 * 고객이 남긴 태그·마킹은 서버에서 지우고 내보낸다(파트너는 남길 수도 없다 — 쓰기 토큰 없음).
 */
function onlyAdminEntries(map) {
  const out = {};
  if (!map || typeof map !== 'object' || Array.isArray(map)) return out;
  for (const key of Object.keys(map)) {
    const list = Array.isArray(map[key]) ? map[key].filter((x) => x && x.by === '관리자') : [];
    if (list.length) out[key] = list;
  }
  return out;
}

/* 고객 화면용 추가공사 — 금액·내용과 서명 결과만. 관리자 내부 값은 없다. */
function changeForClient(c) {
  return {
    id: c.id,
    title: c.title,
    detail: c.detail,
    amount: c.amount,
    vatIncluded: c.vatIncluded !== false,
    date: c.date,
    approved: c.approved === true,
    approvedBy: c.approvedBy || '',
    approvedAt: c.approvedAt || null,
    sig: c.sig || ''
  };
}

/* AS 접수 — 고객·시공자에게는 위치·공정·내용·사진·진행 상태만(관리자 메모·노출설정은 빠진다).
   고객 연락처는 고객 화면에는 보이고, 시공자 화면에는 공개에 동의한 건만 보인다. */
function asForClient(a) {
  return {
    id: a.id,
    location: a.location,
    process: a.process || '',
    symptom: a.symptom,
    moveIn: a.moveIn || '',
    wantDate: a.wantDate || '',
    wantTime: a.wantTime || '',
    note: a.note || '',
    customerPhone: a.customerPhone || '',
    sharePhoneWithWorker: a.sharePhoneWithWorker === true,
    photos: Array.isArray(a.photos) ? a.photos : [],
    donePhotos: Array.isArray(a.donePhotos) ? a.donePhotos : [],
    status: a.status,
    createdAt: a.createdAt,
    updatedAt: a.updatedAt,
    doneAt: a.doneAt || null
  };
}

/* 시공자 응답 — 고객 연락처는 `작업자에게 공개`에 동의한 건에서만 실린다. */
function asForPartner(a) {
  const out = asForClient(a);
  if (a.sharePhoneWithWorker !== true) delete out.customerPhone;
  delete out.sharePhoneWithWorker;
  return out;
}

function sanitizeSiteForPartner(site) {
  const tasks = (site.tasks || []).map((t) => ({
    id: t.id,
    name: t.name,
    start: t.start,
    end: t.end,
    assignee: t.assignee,
    memo: t.memo,
    photos: Array.isArray(t.photos) ? t.photos : [],
    workOrders: Array.isArray(t.workOrders) ? t.workOrders : [],
    workOrderMemo: typeof t.workOrderMemo === 'string' ? t.workOrderMemo : '',
    tags: onlyAdminEntries(t.tags),
    annotations: onlyAdminEntries(t.annotations),
    done: t.done === true,
    doneAt: t.doneAt || null
  }));
  return {
    id: site.id,
    name: site.name,
    pyeong: site.pyeong,
    address: site.address || '',
    start: site.start,
    end: site.end,
    /* 동·호수 — 시공자도 작업 방문에 필요하다. */
    unit: site.viewPin || '',
    lobbyPin: site.lobbyPin || '',
    doorPin: site.doorPin || '',
    managerPhone: site.managerPhone || '',
    managerName: site.managerName || '',
    managerTitle: site.managerTitle || '',
    /* 관리자가 시공자에게 넘긴(노출 ON) AS 건만 — 고객 이름·금액은 담지 않는다. */
    asRequests: (site.asRequests || []).filter((a) => a.partnerVisible === true).map(asForPartner),
    sample: site.sample,
    createdAt: site.createdAt,
    updatedAt: site.updatedAt,
    tasks
  };
}

function sanitizeSiteForClient(site, isEditor, siteTokens) {
  const hasPin = !!(site.viewPin && site.viewPin.length > 0);
  const unlocked = isEditor || !hasPin || (siteTokens && verifySiteToken(siteTokens[site.id], site.id));
  if (!unlocked) {
    return {
      id: site.id,
      name: site.name,
      pyeong: site.pyeong,
      start: site.start,
      end: site.end,
      hasViewPin: true,
      locked: true,
      sample: site.sample,
      createdAt: site.createdAt,
      updatedAt: site.updatedAt,
      tasks: []
    };
  }
  const clientPay = isEditor ? null : paymentsForClient(site.payments);
  const out = {
    id: site.id,
    name: site.name,
    pyeong: site.pyeong,
    address: site.address || '',
    start: site.start,
    end: site.end,
    hasViewPin: hasPin,
    locked: false,
    /* 현장 공통정보 — 열람이 풀린 화면(고객·관리자·시공자)에서만 보인다. */
    unit: site.viewPin || '',
    lobbyPin: site.lobbyPin || '',
    doorPin: site.doorPin || '',
    managerPhone: site.managerPhone || '',
    managerName: site.managerName || '',
    managerTitle: site.managerTitle || '',
    /* 추가공사·변경 — 고객에게는 서명 결과까지, 관리자에게는 그대로. */
    changes: isEditor ? (site.changes || []) : (site.changes || []).map(changeForClient),
    /* AS·하자 접수 — 고객에게는 메모·노출설정을 뺀 기록만 보인다. */
    asRequests: isEditor ? (site.asRequests || []) : (site.asRequests || []).map(asForClient),
    sample: site.sample,
    createdAt: site.createdAt,
    updatedAt: site.updatedAt,
    tasks: isEditor ? site.tasks : tasksForClient(site.tasks)
  };
  if (isEditor) {
    /* 동·호수, 정산 전체(금액·날짜·입금여부·메모), 계약서 목록, 시공자 링크 키는 관리자에게만. */
    out.viewPin = site.viewPin || '';
    out.partnerKey = site.partnerKey || '';
    out.clientKey = site.clientKey || '';
    out.payments = site.payments || cleanPayments(null);
    out.contracts = site.contracts || [];
    /* 고객정보 입력(v39.65) — 저장한 값이 다시 화면에 실리도록 관리자 응답에만 넣는다. */
    out.clientName = site.clientName || '';
    out.clientPhone = site.clientPhone || '';
    out.clientMoveIn = site.clientMoveIn || '';
    out.clientFamily = site.clientFamily || '';
    out.clientMemo = site.clientMemo || '';
    /* 계약 총액·지출 내역 — 관리자에게만. 고객·시공자 응답에는 이 키가 아예 없다. */
    out.finance = site.finance || cleanFinance(null);
    /* v39.76 — 현장별 목표 마진율(이윤율). 관리자 응답에만 싣는다. */
    out.targetMargin = (typeof site.targetMargin === 'number' && isFinite(site.targetMargin)) ? site.targetMargin : null;
    /* 제안서 · 마감재 — 관리자에게만(고객·시공자 응답에는 이 키가 아예 없다). */
    out.proposal = site.proposal || cleanProposal(null);
  } else if (clientPay) {
    /* 고객에게는 날짜·입금여부만. 금액(amount)·메모(memo)·계약서는 미포함. */
    out.payments = clientPay;
  }
  return out;
}

function publicDoc(doc, pin, isEditor, siteTokens) {
  if (isEditor) {
    return {
      ok: true,
      rev: doc.rev,
      updatedAt: doc.updatedAt,
      pinIsDefault: false,
      pinConfigured: pin.configured,
      homeHeroImage: typeof doc.homeHeroImage === 'string' ? doc.homeHeroImage : '',
      /* v39.69 — 회사 입금 계좌(설정). 고객·시공자 응답에는 넣지 않는다. */
      companyBank: cleanCompanyBank(doc.companyBank),
      /* v39.85 — 팀 캘린더 · 사내 신청서(관리자 응답에만 실린다). */
      teamEvents: doc.teamEvents || [],
      teamMembers: doc.teamMembers || [],
      teamLabels: doc.teamLabels || [],
      teamRequests: doc.teamRequests || [],
      /* v40.46 — 견적서(관리자 전용). 고객·시공자 응답에는 없다. */
      estimates: doc.estimates || [],
      /* v40.48 — 홈 카테고리 개인화 설정(관리자 전용). 고객·시공자 응답에는 없다. */
      homeLayout: cleanHomeLayout(doc.homeLayout),
      sites: (doc.sites || []).map((s) => sanitizeSiteForClient(s, true, null))
    };
  }
  const unlockedSites = [];
  for (const s of doc.sites || []) {
    if (siteTokens && verifySiteToken(siteTokens[s.id], s.id)) {
      unlockedSites.push(sanitizeSiteForClient(s, false, siteTokens));
    }
  }
  return {
    ok: true,
    rev: doc.rev,
    updatedAt: doc.updatedAt,
    pinIsDefault: false,
    pinConfigured: pin.configured,
    sites: unlockedSites
  };
}

async function readJsonBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') return JSON.parse(req.body);
  const chunks = [];
  let total = 0;
  for await (const ch of req) {
    total += ch.length;
    if (total > LIMITS.body) throw new Error('BODY_TOO_LARGE');
    chunks.push(ch);
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  return raw ? JSON.parse(raw) : {};
}

/*
 * 시공자(반장님) 쓰기 인증 — 시공자용 링크에 들어 있는 site·k 를 헤더로 받는다.
 * 그 현장 하나만 열리고, 관리자 토큰과 달리 다른 현장·정산·삭제로는 번지지 않는다.
 * 링크 키를 아는 사람 = 그 현장 반장님이므로 읽기 링크와 같은 비밀을 쓴다.
 */
function readPartnerHeaders(req) {
  const h = (req && req.headers) || {};
  const siteId = typeof h['x-partner-site'] === 'string' ? h['x-partner-site'].trim() : '';
  const key = typeof h['x-partner-key'] === 'string' ? h['x-partner-key'].trim().toLowerCase() : '';
  return { siteId, key };
}

function findPartnerSite(req, doc) {
  const { siteId, key } = readPartnerHeaders(req);
  if (!siteId || !key || !PARTNER_KEY_RE.test(key)) return null;
  const site = findSite(doc, cleanId(siteId));
  if (!site || !site.partnerKey || !safeEqual(site.partnerKey, key)) return null;
  return site;
}

/* 시공자 응답 — GET ?partner= 와 같은 모양(그 현장 하나만). */
function partnerDoc(doc, site) {
  return {
    ok: true,
    partner: true,
    rev: doc.rev,
    updatedAt: doc.updatedAt,
    sites: [sanitizeSiteForPartner(site)]
  };
}

/*
 * v39.89 — 가벼운 변경 확인. 화면이 `?since=<rev>` 를 붙여 물었는데 저장소의 rev 가 그대로면
 * 문서 전체(청크 여러 개 + 파싱 + 응답 조립) 대신 헤더 한 번만 읽고 `{ unchanged: true }` 로 끝낸다.
 * rev 를 모르거나(0) 다르면 null — 부른 쪽이 평소처럼 전체를 내려준다.
 * 열람 권한이 필요한 내용은 이 응답에 들어 있지 않다(rev 숫자와 편집 토큰 유효 여부뿐).
 */
async function unchangedSince(q) {
  const since = Number(q && q.since);
  if (!Number.isFinite(since) || since <= 0) return 0;
  try {
    const rev = await readStateRev();
    return rev > 0 && rev === since ? rev : 0;
  } catch (e) {
    return 0;
  }
}

function readAuthHeaders(req) {
  const auth = req.headers['authorization'] || '';
  const token = (typeof auth === 'string' && auth.slice(0, 7).toLowerCase() === 'bearer ') ? auth.slice(7).trim() : '';
  const isEditor = verifyAdminToken(token);
  let siteTokens = {};
  const rawSt = req.headers['x-site-tokens'] || '';
  if (typeof rawSt === 'string' && rawSt.length > 2 && rawSt.length < 4096) {
    try {
      const parsed = JSON.parse(rawSt);
      if (parsed && typeof parsed === 'object') siteTokens = parsed;
    } catch (e) {}
  }
  return { isEditor, siteTokens };
}

function readQuery(req) {
  if (req.query && typeof req.query === 'object') return req.query;
  const out = {};
  try {
    const u = new URL('http://x' + (req.url || '/'));
    u.searchParams.forEach((v, k) => { out[k] = v; });
  } catch (e) {}
  return out;
}

async function handle(req, res) {
  /* v37 — 토큰 서명키(무작위, 저장소에 1회 생성)·토큰 세대를 요청마다 먼저 준비한다. */
  await prepareAuth();
  const pin = pinConfig();

  if (req.method === 'GET') {
    try {
      /*
       * 시공자 전용 링크 — 로그인도 동·호수 입력도 없이, 키가 맞는 현장 하나만.
       * 다른 현장 목록·계약서·정산·고객 내역은 이 응답에 존재하지 않는다.
       */
      const q = readQuery(req);
      if (q && (q.partner !== undefined || q.s !== undefined)) {
        const sameRev = await unchangedSince(q);
        if (sameRev) return send(res, 200, { ok: true, unchanged: true, rev: sameRev });
        const doc = await readDoc();
        const siteId = cleanId(q.site || q.partner || q.s);
        const key = typeof q.k === 'string' ? q.k.trim().toLowerCase() : '';
        const site = siteId ? findSite(doc, siteId) : null;
        if (!site || !site.partnerKey || !PARTNER_KEY_RE.test(key) || !safeEqual(site.partnerKey, key)) {
          return send(res, 403, { ok: false, error: '링크가 올바르지 않습니다. 담당자에게 새 링크를 받아 주세요.' });
        }
        return send(res, 200, {
          ok: true,
          partner: true,
          rev: doc.rev,
          updatedAt: doc.updatedAt,
          sites: [sanitizeSiteForPartner(site)]
        });
      }

      /*
       * 고객 전용 링크 — ?c=<clientKey>. 그 현장 하나만 내려보내고 다른 현장은 응답에 없다.
       * 동·호수 PIN 이 걸린 현장은 지금처럼 잠긴 상태로 내려가고, unlock-site 로 열린다.
       */
      if (q && typeof q.c === 'string' && q.c.trim()) {
        const sameRev = await unchangedSince(q);
        if (sameRev) return send(res, 200, { ok: true, unchanged: true, rev: sameRev });
        const doc = await readDoc();
        const site = findSiteByClientKey(doc, q.c);
        if (!site) return send(res, 404, { ok: false, error: '링크가 올바르지 않습니다. 담당자에게 새 링크를 받아 주세요.' });
        const { siteTokens } = readAuthHeaders(req);
        return send(res, 200, {
          ok: true,
          clientMode: true,
          rev: doc.rev,
          updatedAt: doc.updatedAt,
          pinIsDefault: false,
          pinConfigured: pin.configured,
          sites: [sanitizeSiteForClient(site, false, siteTokens)]
        });
      }

      const sameRev = await unchangedSince(q);
      if (sameRev) {
        /* editor — 이 요청의 관리자 토큰이 지금도 유효한가. 화면이 자기 상태와 다르면 전체를 다시 받는다. */
        return send(res, 200, { ok: true, unchanged: true, rev: sameRev, editor: readAuthHeaders(req).isEditor });
      }

      const doc = await readDoc();
      const { isEditor, siteTokens } = readAuthHeaders(req);
      /* 관리자 화면용: 시공자·고객 링크 키가 없는 기존 현장에 한 번만 자동 발급해 저장한다. */
      if (isEditor && ensurePartnerKeys(doc)) {
        try { await writeDoc(doc); } catch (e) {}
      }
      const out = publicDoc(doc, pin, isEditor, siteTokens);
      if (isEditor){
        /* 관리자 화면에만 — 무료 저장소(250MB) 대비 사용량 */
        try { out.storage = storageReport(await storageBytesFor(doc)); } catch (e) {}
      }
      return send(res, 200, out);
    } catch (e) {
      return send(res, 500, { ok: false, error: '저장소를 불러오지 못했습니다: ' + (e && e.message ? e.message : 'unknown') });
    }
  }

  if (req.method !== 'POST') {
    return send(res, 405, { ok: false, error: 'Method Not Allowed' });
  }

  let body;
  try {
    body = await readJsonBody(req);
  } catch (e) {
    if (e && e.message === 'BODY_TOO_LARGE') {
      return send(res, 413, { ok: false, error: '요청 데이터가 너무 큽니다.' });
    }
    return send(res, 400, { ok: false, error: '잘못된 요청 형식입니다.' });
  }

  const action = body && typeof body.action === 'string' ? body.action : '';

  if (action === 'login') {
    /* EDIT_PIN 미설정 — 안전하게 편집을 잠근다(기본 PIN 0000 으로 열리지 않게). */
    if (!pin.configured) {
      return send(res, 503, { ok: false, error: '관리자 비밀번호가 서버에 설정되지 않아 편집이 잠겨 있습니다. Vercel 환경변수 EDIT_PIN 을 설정해 주세요.' });
    }
    /* v37 — 서명키를 만들지 못했으면 토큰을 내주지 않는다(저장소 장애). */
    if (!authReady()) {
      return send(res, 503, { ok: false, error: '보안 키를 준비하지 못했습니다. 잠시 뒤 다시 시도해 주세요.' });
    }
    /* v37 — 4자리는 10,000가지뿐이다. IP당 5회 틀리면 5분 잠근다. */
    const ip = attemptKey(req);
    const lock = await loginLock(ip);
    if (lock.blocked) {
      const mins = Math.max(1, Math.ceil(lock.retryAfter / 60));
      const wait = mins >= 120 ? Math.ceil(mins / 60) + '시간' : mins + '분';
      return send(res, 429, {
        ok: false, code: 'locked', scope: lock.scope, retryAfter: lock.retryAfter,
        error: lock.scope === 'global'
          ? '로그인 실패가 너무 많아 보안을 위해 전체 로그인이 ' + wait + ' 동안 잠겼습니다. 이미 로그인된 기기는 그대로 쓸 수 있습니다.'
          : '비밀번호를 ' + LOGIN_MAX + '번 틀려 ' + wait + ' 동안 잠겼습니다. 잠시 뒤 다시 시도해 주세요.'
      });
    }
    const candidate = typeof body.pin === 'string' ? body.pin.trim() : '';
    if (!candidate || !safeEqual(candidate, pin.value)) {
      const fails = await noteLoginFailure(ip);
      if (fails >= LOGIN_MAX) {
        return send(res, 429, {
          ok: false, code: 'locked', retryAfter: 300,
          error: '비밀번호를 ' + LOGIN_MAX + '번 틀려 5분 동안 잠겼습니다. 잠시 뒤 다시 시도해 주세요.'
        });
      }
      return send(res, 401, { ok: false, remaining: Math.max(1, LOGIN_MAX - fails), error: '비밀번호가 맞지 않습니다. (' + Math.max(1, LOGIN_MAX - fails) + '번 더 가능)' });
    }
    await clearLoginFailures(ip);
    const token = issueAdminToken();
    if (!token) return send(res, 503, { ok: false, error: '보안 키를 준비하지 못했습니다. 잠시 뒤 다시 시도해 주세요.' });
    return send(res, 200, {
      ok: true, token, pinIsDefault: false, pinConfigured: true, pinWeak: !!pin.weak,
      expiresAt: new Date(Date.now() + ADMIN_TTL_MS).toISOString(), ttlDays: Math.round(ADMIN_TTL_MS / 86400000)
    });
  }

  if (action === 'session') {
    const valid = verifyAdminToken(body.token);
    return send(res, 200, { ok: true, valid, pinIsDefault: false, pinConfigured: pin.configured, pinWeak: valid ? !!pin.weak : undefined });
  }

  if (action === 'unlock-site') {
    const key = attemptKey(req) + ':site';
    if (await isBlocked(key)) {
      return send(res, 429, { ok: false, error: '시도 횟수가 너무 많습니다. 10분 뒤 다시 시도해 주세요.' });
    }
    const doc = await readDoc();
    let site = null;
    if (body.siteId) {
      site = findSite(doc, cleanId(body.siteId));
    } else if (typeof body.siteName === 'string' && body.siteName.trim()) {
      const target = body.siteName.trim().replace(/\s+/g, ' ').toLowerCase();
      site = (doc.sites || []).find((s) => (s.name || '').trim().replace(/\s+/g, ' ').toLowerCase() === target) || null;
    }
    if (!site) {
      await noteFailure(key);
      return send(res, 401, { ok: false, error: '입력하신 아파트명을 찾지 못했습니다.' });
    }
    if (site.viewPin) {
      if (await siteLocked(site.id)) {
        return send(res, 429, { ok: false, error: '이 현장은 확인 실패가 많아 1시간 동안 잠겼습니다. 담당자에게 고객 전용 링크를 받아 주세요.' });
      }
      const candidate = typeof body.pin === 'string' ? body.pin.trim().replace(/\s+/g, ' ').toLowerCase() : '';
      const stored = String(site.viewPin).trim().replace(/\s+/g, ' ').toLowerCase();
      if (!candidate || !safeEqual(candidate, stored)) {
        await noteFailure(key);
        await noteSiteFailure(site.id);
        return send(res, 401, { ok: false, error: '동·호수가 맞지 않습니다.' });
      }
    }
    await clearFailures(key);
    const st = issueSiteToken(site.id);
    return send(res, 200, { ok: true, siteToken: st, site: sanitizeSiteForClient(site, false, { [site.id]: st }) });
  }

  /*
   * 고객 태그 — 관리자 토큰이 없어도 그 현장의 동·호수 열람 토큰(X-Site-Tokens)이 있으면 허용한다.
   * 태그는 그 현장에 실제로 있는 이미지(마감사진·공개된 작업지시서 이미지)에만, 개수·길이 제한 안에서.
   */
  if (action === 'add-photo-tag') {
    const auth = readAuthHeaders(req);
    /* 관리자 토큰은 헤더(Authorization)뿐 아니라 본문 token 으로도 받는다 — 다른 액션과 같은 규칙. */
    const isEditor = auth.isEditor || verifyAdminToken(body.token);
    const siteTokens = auth.siteTokens;
    const doc0 = await readDoc();
    const siteId = cleanId(body.siteId);
    const site = findSite(doc0, siteId);
    if (!site) return send(res, 404, { ok: false, error: '현장을 찾지 못했습니다.' });
    if (!isEditor && !verifySiteToken(siteTokens[siteId], siteId)) {
      return send(res, 401, { ok: false, error: '현장 열람 권한이 없습니다. 아파트명과 동·호수를 다시 확인해 주세요.' });
    }
    const key = attemptKey(req) + ':tag';
    if (!tagHitAllowed(key)) {
      return send(res, 429, { ok: false, error: '태그를 너무 많이 남겼습니다. 잠시 뒤 다시 시도해 주세요.' });
    }
    const taskId = cleanId(body.taskId);
    const task = (site.tasks || []).find((t) => t.id === taskId) || null;
    if (!task) return send(res, 404, { ok: false, error: '공정을 찾지 못했습니다.' });
    const fileId = cleanPhotoId(body.fileId);
    const isPhoto = (task.photos || []).indexOf(fileId) >= 0;
    const wo = (task.workOrders || []).find((w) => w.id === fileId) || null;
    if (!isPhoto && !wo) return send(res, 400, { ok: false, error: '이 현장의 이미지가 아닙니다.' });
    if (wo && (wo.type === 'application/pdf' || (task.woPublic === false && !isEditor))) {
      return send(res, 400, { ok: false, error: '이 파일에는 태그를 남길 수 없습니다.' });
    }
    const text = cleanText(typeof body.text === 'string' ? body.text : '', LIMITS.tagText);
    if (!text) return send(res, 400, { ok: false, error: '태그 내용을 입력해 주세요.' });
    const by = cleanText(typeof body.by === 'string' ? body.by : '', LIMITS.tagBy);

    const result = await addTagToState(siteId, taskId, fileId, text, by, isEditor);
    if (result.status !== 200) return send(res, result.status, { ok: false, error: result.error });
    const out = publicDoc(result.doc, pin, isEditor, siteTokens);
    out.fileId = fileId;
    out.tags = result.tags || [];
    return send(res, 200, out);
  }

  /*
   * 이미지 위 표시(그림·글자) — 원본 사진 파일은 건드리지 않고 벡터로만 쌓는다.
   * 관리자 토큰이 없어도 그 현장의 동·호수 열람 토큰(X-Site-Tokens)이 있으면 고객으로 남길 수 있다.
   */
  if (action === 'add-photo-annotations') {
    const auth = readAuthHeaders(req);
    const isEditor = auth.isEditor || verifyAdminToken(body.token);
    const siteTokens = auth.siteTokens;
    const doc0 = await readDoc();
    const siteId = cleanId(body.siteId);
    const site = findSite(doc0, siteId);
    if (!site) return send(res, 404, { ok: false, error: '현장을 찾지 못했습니다.' });
    if (!isEditor && !verifySiteToken(siteTokens[siteId], siteId)) {
      return send(res, 401, { ok: false, error: '현장 열람 권한이 없습니다. 아파트명과 동·호수를 다시 확인해 주세요.' });
    }
    const key = attemptKey(req) + ':ann';
    if (!annHitAllowed(key)) {
      return send(res, 429, { ok: false, error: '표시를 너무 많이 남겼습니다. 잠시 뒤 다시 시도해 주세요.' });
    }
    const taskId = cleanId(body.taskId);
    const task = (site.tasks || []).find((t) => t.id === taskId) || null;
    if (!task) return send(res, 404, { ok: false, error: '공정을 찾지 못했습니다.' });
    const fileId = cleanPhotoId(body.fileId);
    const isPhoto = (task.photos || []).indexOf(fileId) >= 0;
    const wo = (task.workOrders || []).find((w) => w.id === fileId) || null;
    if (!isPhoto && !wo) return send(res, 400, { ok: false, error: '이 현장의 이미지가 아닙니다.' });
    if (wo && (wo.type === 'application/pdf' || (task.woPublic === false && !isEditor))) {
      return send(res, 400, { ok: false, error: '이 파일에는 표시를 남길 수 없습니다.' });
    }
    const raw = Array.isArray(body.annotations) ? body.annotations.slice(0, 40) : [];
    if (!raw.length) return send(res, 400, { ok: false, error: '저장할 표시가 없습니다.' });
    const byLabel = isEditor ? '관리자' : '고객';
    const items = [];
    for (const r of raw) {
      const ann = cleanAnnotation(r, byLabel);
      if (ann) items.push(ann);
    }
    if (!items.length) return send(res, 400, { ok: false, error: '표시 형식이 올바르지 않습니다.' });
    const result = await addAnnotationsToState(siteId, taskId, fileId, items);
    if (result.status !== 200) return send(res, result.status, { ok: false, error: result.error });
    const out = publicDoc(result.doc, pin, isEditor, siteTokens);
    out.fileId = fileId;
    out.annotations = result.list || [];
    out.added = result.added || 0;
    return send(res, 200, out);
  }

  /*
   * 고객 AS 접수 사진 한 장 — 관리자 토큰이 없어도 그 현장의 열람 토큰이 있으면 올릴 수 있다.
   * 본문 크기 제한(512KB) 때문에 사진 한 장이 요청 한 번이다. 서버가 사진을 저장하고 id만 돌려준다.
   */
  if (action === 'upload-as-photo') {
    const auth = readAuthHeaders(req);
    const isEditor = auth.isEditor || verifyAdminToken(body.token);
    const siteId = cleanId(body.siteId);
    const doc0 = await readDoc();
    const site = findSite(doc0, siteId);
    if (!site) return send(res, 404, { ok: false, error: '현장을 찾지 못했습니다.' });
    if (!isEditor && !verifySiteToken(auth.siteTokens[siteId], siteId)) {
      return send(res, 401, { ok: false, error: '현장 열람 권한이 없습니다. 아파트명과 동·호수를 다시 확인해 주세요.' });
    }
    if (!asHitAllowed(attemptKey(req) + ':asphoto')) {
      return send(res, 429, { ok: false, error: '사진을 너무 많이 올렸습니다. 잠시 뒤 다시 시도해 주세요.' });
    }
    const m = String(body.data || '').match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/);
    if (!m) return send(res, 400, { ok: false, error: '사진 형식이 올바르지 않습니다.' });
    const buf = Buffer.from(m[2], 'base64');
    if (!buf.length || buf.length > 1500000) {
      return send(res, 400, { ok: false, error: '사진 한 장은 1.5MB 이하로 올려 주세요.' });
    }
    const id = randomUUID();
    await writeStoredFile('photo', id, buf.toString('base64'), m[1]);
    return send(res, 200, { ok: true, id, type: m[1], size: buf.length });
  }

  /*
   * AS·하자 접수 — 고객(열람 토큰) 또는 관리자. 사진은 upload-as-photo 로 먼저 올린 id 들.
   * 같은 id로 다시 오면 성공 처리해 재시도에 안전하다.
   */
  if (action === 'create-as-request') {
    const auth = readAuthHeaders(req);
    const isEditor = auth.isEditor || verifyAdminToken(body.token);
    const siteId = cleanId(body.siteId);
    const doc0 = await readDoc();
    const site = findSite(doc0, siteId);
    if (!site) return send(res, 404, { ok: false, error: '현장을 찾지 못했습니다.' });
    if (!isEditor && !verifySiteToken(auth.siteTokens[siteId], siteId)) {
      return send(res, 401, { ok: false, error: '현장 열람 권한이 없습니다. 아파트명과 동·호수를 다시 확인해 주세요.' });
    }
    if (!asHitAllowed(attemptKey(req) + ':asreq')) {
      return send(res, 429, { ok: false, error: '접수가 너무 많습니다. 잠시 뒤 다시 시도해 주세요.' });
    }
    const symptom = cleanText(body.symptom, LIMITS.asSymptom);
    const location = cleanText(body.location, LIMITS.asLocation);
    if (!location) return send(res, 400, { ok: false, error: '위치를 입력해 주세요.' });
    if (!symptom) return send(res, 400, { ok: false, error: '세부내용을 적어 주세요.' });
    const photos = cleanPhotoListLimit(body.photos, LIMITS.asPhotos);
    const process = cleanText(body.process, LIMITS.asProcess);
    const moveIn = body.moveIn === 'before' || body.moveIn === 'living' ? body.moveIn : '';
    const wantTime = /^([01]\d|2[0-3]):[0-5]\d$/.test(String(body.wantTime || '')) ? String(body.wantTime) : '';
    const request = {
      id: (cleanId(body.requestId) || newId('as')),
      location,
      process,
      symptom,
      moveIn,
      wantDate: cleanDay(body.wantDate),
      wantTime,
      note: cleanText(body.note, LIMITS.asNote),
      customerPhone: cleanText(body.customerPhone, LIMITS.asPhone),
      sharePhoneWithWorker: body.sharePhoneWithWorker === true,
      photos,
      donePhotos: [],
      status: 'received',
      memo: '',
      /* 하자 접수는 관리자 확인 전까지 시공자 화면에 보이지 않는다.
       * 관리자가 `시공자 전달`로 바꾸면 노출된다(명시적으로 true 를 보낸 경우만 예외). */
      partnerVisible: body.partnerVisible === true,
      createdAt: nowIso(),
      updatedAt: nowIso(),
      doneAt: null
    };
    let last = null;
    let created = false;
    for (let attempt = 0; attempt < 3; attempt++) {
      const d = await readDoc();
      const s = findSite(d, siteId);
      if (!s) return send(res, 404, { ok: false, error: '현장을 찾지 못했습니다.' });
      s.asRequests = s.asRequests || [];
      const exists = s.asRequests.find((x) => x.id === request.id);
      if (!exists) {
        if (s.asRequests.length >= LIMITS.asRequests) {
          return send(res, 400, { ok: false, error: 'AS 접수는 현장당 ' + LIMITS.asRequests + '건까지 기록할 수 있습니다.' });
        }
        s.asRequests.push(request);
        s.sample = false;
        s.updatedAt = nowIso();
        await writeDoc(d);
        created = true;
        await sleep(150);
      }
      const check = await readDoc();
      const cs = findSite(check, siteId);
      const got = (cs && (cs.asRequests || []).find((x) => x.id === request.id)) || request;
      last = { doc: check, request: got };
      if (cs && (cs.asRequests || []).some((x) => x.id === request.id)) break;
    }
    /* 새 접수가 실제로 저장됐을 때만 관리자에게 알린다(재시도·멱등 재전송은 조용히). */
    if (created) {
      const asSite = pushSiteOf(last.doc, siteId);
      const where = request.process && request.location && request.process !== request.location
        ? (request.process + ' / ' + request.location)
        : (request.process || request.location);
      await notifySite({
        site: asSite,
        roles: ['admin'],
        title: '[' + pushSiteName(asSite) + '] 새 하자 접수',
        body: where + ' · ' + request.symptom.slice(0, 40),
        tag: 'as-new-' + siteId
      });
    }
    const out = publicDoc(last.doc, pin, isEditor, auth.siteTokens);
    out.asRequest = last.request;
    return send(res, 200, out);
  }

  /*
   * 추가공사·변경 고객 확인 서명 — 이름·손가락 서명(PNG dataURL)을 받아 서명 파일로 저장하고
   * 그 항목을 합의 완료로 잠근다. 이미 서명된 항목이면 그대로 성공(멱등).
   */
  if (action === 'approve-change-order') {
    const auth = readAuthHeaders(req);
    const isEditor = auth.isEditor || verifyAdminToken(body.token);
    const siteId = cleanId(body.siteId);
    const doc0 = await readDoc();
    const site0 = findSite(doc0, siteId);
    if (!site0) return send(res, 404, { ok: false, error: '현장을 찾지 못했습니다.' });
    if (!isEditor && !verifySiteToken(auth.siteTokens[siteId], siteId)) {
      return send(res, 401, { ok: false, error: '현장 열람 권한이 없습니다. 아파트명과 동·호수를 다시 확인해 주세요.' });
    }
    const changeId = cleanId(body.changeId);
    const found = (site0.changes || []).find((c) => c.id === changeId) || null;
    if (!found) return send(res, 404, { ok: false, error: '추가공사 항목을 찾지 못했습니다.' });
    if (found.approved) {
      const out = publicDoc(doc0, pin, isEditor, auth.siteTokens);
      out.change = found;
      out.changeId = changeId;
      return send(res, 200, out);
    }
    if (!asHitAllowed(attemptKey(req) + ':sign')) {
      return send(res, 429, { ok: false, error: '서명 요청이 너무 많습니다. 잠시 뒤 다시 시도해 주세요.' });
    }
    const name = cleanText(body.name, LIMITS.changeBy);
    if (!name) return send(res, 400, { ok: false, error: '고객 이름을 적어 주세요.' });
    const m = String(body.sig || '').match(SIGNATURE_RE);
    if (!m) return send(res, 400, { ok: false, error: '서명을 손가락으로 그려 주세요.' });
    if (m[1].length > MAX_SIGNATURE_CHARS) {
      return send(res, 400, { ok: false, error: '서명 이미지가 너무 큽니다. 지우고 다시 서명해 주세요.' });
    }
    const buf = Buffer.from(m[1], 'base64');
    if (!buf.length || buf.length < 20) {
      return send(res, 400, { ok: false, error: '서명이 비어 있습니다. 손가락으로 다시 서명해 주세요.' });
    }
    const sigId = randomUUID();
    await writeStoredFile('signature', sigId, buf.toString('base64'), 'image/png');

    let last = null;
    let justApproved = false;
    for (let attempt = 0; attempt < 3; attempt++) {
      const d = await readDoc();
      const s = findSite(d, siteId);
      const c = (s && (s.changes || []).find((x) => x.id === changeId)) || null;
      if (!c) break;
      if (!c.approved) {
        c.approved = true;
        c.approvedBy = name;
        c.approvedAt = nowIso();
        c.sig = sigId;
        c.updatedAt = nowIso();
        s.sample = false;
        s.updatedAt = nowIso();
        await writeDoc(d);
        justApproved = true;
        await sleep(150);
      }
      const check = await readDoc();
      const cs = findSite(check, siteId);
      const got = (cs && (cs.changes || []).find((x) => x.id === changeId)) || null;
      last = { doc: check, change: got };
      if (got && got.approved) break;
    }
    if (!last || !last.change || !last.change.approved) {
      try { await deleteStoredFile('signature', sigId); } catch (e) {}
      return send(res, 500, { ok: false, error: '서명을 저장하지 못했습니다. 잠시 뒤 다시 시도해 주세요.' });
    }
    /* 방금 서명이 완료된 경우에만 — 관리자에게 알린다(이미 서명된 항목 재전송은 조용히). */
    if (justApproved) {
      const chgSite = pushSiteOf(last.doc, siteId);
      const amount = last.change.amount > 0 ? wonText(last.change.amount) + '원 ' : '';
      await notifySite({
        site: chgSite,
        roles: ['admin'],
        title: '[' + pushSiteName(chgSite) + '] 추가공사 서명 완료',
        body: (last.change.title || '추가공사') + ' · ' + amount + '고객 서명이 완료되었어요',
        tag: 'chg-signed-' + siteId
      });
    }
    const out = publicDoc(last.doc, pin, isEditor, auth.siteTokens);
    out.change = last.change;
    out.changeId = changeId;
    return send(res, 200, out);
  }

  /* ================= 시공자(반장님) 쓰기 =================
     시공자용 링크(site·k)로 들어온 요청은 그 현장 안에서 두 가지만 할 수 있다.
       ① 공정 마감사진 한 장 붙이기(사진 업로드는 /api/photo 에서 먼저)
       ② 담당자가 전달한(partnerVisible) 하자 건의 진행 상태 assigned ↔ done
     현장·공정·정산·계약·삭제·금액·노출 설정은 어떤 경우에도 열지 않는다. */
  const partnerHeader = readPartnerHeaders(req);
  if (partnerHeader.siteId && partnerHeader.key) {
    const pDoc0 = await readDoc();
    const pSite0 = findPartnerSite(req, pDoc0);
    if (!pSite0) {
      return send(res, 403, { ok: false, error: '시공자 링크가 올바르지 않습니다. 담당자에게 새 링크를 받아 주세요.' });
    }

    if (action === 'partner-add-task-photo') {
      const taskId = cleanId(body.taskId);
      const photoId = cleanPhotoId(body.photoId);
      if (!taskId || !photoId) return send(res, 400, { ok: false, error: '사진 정보가 올바르지 않습니다.' });
      if (!asHitAllowed(attemptKey(req) + ':pphoto')) {
        return send(res, 429, { ok: false, error: '사진을 너무 많이 올렸습니다. 잠시 뒤 다시 시도해 주세요.' });
      }
      if (!(await valueExists(fileKey('photo', photoId)))) {
        return send(res, 400, { ok: false, error: '올린 사진을 찾지 못했습니다. 다시 올려 주세요.' });
      }
      let last = null;
      let addedPhoto = false;
      for (let attempt = 0; attempt < 3; attempt++) {
        const d = await readDoc();
        const s = findPartnerSite(req, d);
        if (!s) return send(res, 403, { ok: false, error: '시공자 링크가 올바르지 않습니다. 담당자에게 새 링크를 받아 주세요.' });
        const t = (s.tasks || []).find((x) => x.id === taskId) || null;
        if (!t) return send(res, 404, { ok: false, error: '공정을 찾지 못했습니다.' });
        const photos = Array.isArray(t.photos) ? t.photos.slice() : [];
        if (photos.indexOf(photoId) < 0) {
          if (photos.length >= LIMITS.photos) {
            return send(res, 400, { ok: false, error: '마감사진은 공정당 ' + LIMITS.photos + '장까지 올릴 수 있습니다.' });
          }
          photos.push(photoId);
          t.photos = photos;
          s.sample = false;
          s.updatedAt = nowIso();
          await writeDoc(d);
          addedPhoto = true;
          await sleep(120);
        }
        const check = await readDoc();
        const cs = findPartnerSite(req, check);
        const ct = cs ? ((cs.tasks || []).find((x) => x.id === taskId) || null) : null;
        last = { doc: check, site: cs, task: ct };
        if (ct && (ct.photos || []).indexOf(photoId) >= 0) break;
        if (!ct) break;
      }
      if (!last || !last.site) {
        return send(res, 409, { ok: false, error: '사진을 붙이지 못했습니다. 잠시 뒤 다시 시도해 주세요.' });
      }
      /* 사진이 새로 붙었을 때만 — 관리자와 그 집 고객에게 알린다. */
      if (addedPhoto) {
        const phSite = pushSiteOf(last.doc, last.site.id) || { id: last.site.id, name: last.site.name, clientKey: last.site.clientKey || '', partnerKey: last.site.partnerKey || '' };
        const phTask = (last.task && last.task.name) ? last.task.name : '공정';
        await notifySite({
          site: phSite,
          roles: ['admin'],
          title: '[' + pushSiteName(phSite) + '] 시공자 마감사진 등록',
          body: phTask + ' 사진이 올라왔어요',
          tag: 'photo-admin-' + phSite.id
        });
        await notifySite({
          site: phSite,
          roles: ['client'],
          title: '[' + pushSiteName(phSite) + '] 마감사진 업데이트',
          body: phTask + ' 사진이 등록되었어요',
          tag: 'photo-client-' + phSite.id
        });
      }
      const out = partnerDoc(last.doc, last.site);
      out.taskId = taskId;
      out.photoId = photoId;
      return send(res, 200, out);
    }

    /* 진행 상태 — 담당자가 전달한 건만, assigned ↔ done 만. 그 밖의 필드는 403. */
    if (action === 'partner-set-as-status' || action === 'update-as-request') {
      if (action === 'update-as-request') {
        const allowed = ['action', 'siteId', 'requestId', 'id', 'status', 'token'];
        for (const k of Object.keys(body)) {
          if (allowed.indexOf(k) < 0) {
            return send(res, 403, { ok: false, error: '시공자 화면에서는 진행 상태만 바꿀 수 있습니다.' });
          }
        }
      }
      const requestId = cleanId(body.requestId || body.id);
      if (!requestId) return send(res, 400, { ok: false, error: 'AS 접수 정보가 올바르지 않습니다.' });
      const nextStatus = body.status === 'done' ? 'done' : (body.status === 'assigned' ? 'assigned' : '');
      if (!nextStatus) {
        return send(res, 403, { ok: false, error: '시공자는 처리 완료·진행중으로 되돌리기만 바꿀 수 있습니다.' });
      }
      if (!asHitAllowed(attemptKey(req) + ':pas')) {
        return send(res, 429, { ok: false, error: '요청이 너무 많습니다. 잠시 뒤 다시 시도해 주세요.' });
      }
      let last = null;
      let statusChanged = false;
      for (let attempt = 0; attempt < 3; attempt++) {
        const d = await readDoc();
        const s = findPartnerSite(req, d);
        if (!s) return send(res, 403, { ok: false, error: '시공자 링크가 올바르지 않습니다. 담당자에게 새 링크를 받아 주세요.' });
        const asReq = (s.asRequests || []).find((x) => x.id === requestId) || null;
        if (!asReq) return send(res, 404, { ok: false, error: 'AS 접수를 찾지 못했습니다.' });
        if (asReq.partnerVisible !== true) {
          return send(res, 403, { ok: false, error: '담당자가 전달한 하자만 처리할 수 있습니다.' });
        }
        if (asReq.status !== 'assigned' && asReq.status !== 'done') {
          return send(res, 403, { ok: false, error: '담당자가 전달한 하자만 처리할 수 있습니다.' });
        }
        if (asReq.status !== nextStatus) {
          asReq.status = nextStatus;
          asReq.doneAt = nextStatus === 'done' ? (asReq.doneAt || nowIso()) : null;
          asReq.updatedAt = nowIso();
          s.sample = false;
          s.updatedAt = nowIso();
          await writeDoc(d);
          statusChanged = true;
          await sleep(120);
        }
        const check = await readDoc();
        const cs = findPartnerSite(req, check);
        const got = cs ? ((cs.asRequests || []).find((x) => x.id === requestId) || null) : null;
        last = { doc: check, site: cs, req: got };
        if (got && got.status === nextStatus) break;
        if (!got) break;
      }
      if (!last || !last.site) {
        return send(res, 409, { ok: false, error: '진행 상태를 바꾸지 못했습니다. 잠시 뒤 다시 시도해 주세요.' });
      }
      /* 상태가 실제로 바뀌었을 때만 — 처리 완료는 관리자에게, 진행 상황은 고객에게. */
      if (statusChanged) {
        const asSite = pushSiteOf(last.doc, last.site.id) || { id: last.site.id, name: last.site.name, clientKey: last.site.clientKey || '', partnerKey: last.site.partnerKey || '' };
        const loc = (last.req && last.req.location) ? last.req.location : '하자';
        if (nextStatus === 'done') {
          await notifySite({
            site: asSite,
            roles: ['admin'],
            title: '[' + pushSiteName(asSite) + '] AS 처리 완료',
            body: loc + ' 보수가 완료되었어요',
            tag: 'as-done-' + asSite.id
          });
        }
        await notifySite({
          site: asSite,
          roles: ['client'],
          title: '[' + pushSiteName(asSite) + '] AS 진행 안내',
          body: loc + ' · ' + (AS_STATUS_LABEL[nextStatus] || nextStatus),
          tag: 'as-status-' + asSite.id
        });
      }
      const out = partnerDoc(last.doc, last.site);
      out.requestId = requestId;
      out.asRequest = last.req ? asForPartner(last.req) : null;
      return send(res, 200, out);
    }

    return send(res, 403, { ok: false, error: '시공자 화면에서는 마감사진 올리기와 하자 처리 상태만 바꿀 수 있습니다.' });
  }

  /* 관리자 확인 — body.token(예전 경로)과 Authorization 헤더(apiPost 기본 경로) 둘 다 인정한다.
     한쪽만 보면 화면에서 헤더로 보낸 관리자 요청이 '권한이 없습니다'로 막힌다. */
  const editorAuth = readAuthHeaders(req);
  if (!(editorAuth.isEditor || verifyAdminToken(body.token))) {
    return send(res, 401, { ok: false, error: '편집 권한이 없습니다. 관리자 로그인 후 다시 시도해 주세요.' });
  }

  /*
   * v37 — 모든 기기 로그아웃(토큰 폐기).
   * Redis 의 토큰 세대를 1 올리면 그 전에 발급한 관리자 토큰은 서명이 맞아도 즉시 무효가 된다.
   * 이 기기는 새 세대의 토큰을 받아 그대로 로그인 상태를 유지한다(다른 기기만 로그아웃).
   */
  if (action === 'revoke-tokens') {
    let nextEpoch = 0;
    try {
      nextEpoch = await rotateTokenEpoch();
    } catch (e) {
      return send(res, 503, { ok: false, error: '토큰을 폐기하지 못했습니다. 잠시 뒤 다시 시도해 주세요.' });
    }
    const token = issueAdminToken();
    return send(res, 200, {
      ok: true, revoke: true, epoch: nextEpoch, token,
      revokedAt: nowIso(), expiresAt: new Date(Date.now() + ADMIN_TTL_MS).toISOString()
    });
  }

  const doc = await readDoc();
  const beforeFiles = fileIds(doc);

  /* 관리자만: 고객·관리자가 남긴 표시를 하나씩 지우거나, 고객 표시만 모아서 지운다. */
  if (action === 'delete-photo-annotation' || action === 'clear-customer-annotations') {
    const siteId = cleanId(body.siteId);
    const site = findSite(doc, siteId);
    if (!site) return send(res, 404, { ok: false, error: '현장을 찾지 못했습니다.' });
    const taskId = cleanId(body.taskId);
    const task = (site.tasks || []).find((t) => t.id === taskId) || null;
    if (!task) return send(res, 404, { ok: false, error: '공정을 찾지 못했습니다.' });
    const fileId = cleanPhotoId(body.fileId);
    const known = (task.photos || []).indexOf(fileId) >= 0 || (task.workOrders || []).some((w) => w.id === fileId);
    if (!known) return send(res, 400, { ok: false, error: '이 현장의 이미지가 아닙니다.' });
    const onlyCustomer = action === 'clear-customer-annotations';
    const annotationId = onlyCustomer ? '' : cleanId(body.annotationId);
    if (!onlyCustomer && !annotationId) return send(res, 400, { ok: false, error: '지울 표시 정보가 올바르지 않습니다.' });
    const result = await deleteAnnotationsFromState(siteId, taskId, fileId, annotationId, onlyCustomer);
    if (result.status !== 200) return send(res, result.status, { ok: false, error: result.error });
    if (!result.removed) {
      return send(res, 404, { ok: false, error: onlyCustomer ? '지울 고객 표시가 없습니다.' : '표시를 찾지 못했습니다.' });
    }
    const out = publicDoc(result.doc, pin, true, null);
    out.fileId = fileId;
    out.annotations = result.list || [];
    out.removed = result.removed;
    return send(res, 200, out);
  }

  /* 관리자만: 저장된 글자 표시의 위치를 옮긴다(사진에서 끌어 재배치). */
  if (action === 'move-photo-annotation') {
    const siteId = cleanId(body.siteId);
    const site = findSite(doc, siteId);
    if (!site) return send(res, 404, { ok: false, error: '현장을 찾지 못했습니다.' });
    const taskId = cleanId(body.taskId);
    const task = (site.tasks || []).find((t) => t.id === taskId) || null;
    if (!task) return send(res, 404, { ok: false, error: '공정을 찾지 못했습니다.' });
    const fileId = cleanPhotoId(body.fileId);
    const known = (task.photos || []).indexOf(fileId) >= 0 || (task.workOrders || []).some((w) => w.id === fileId);
    if (!known) return send(res, 400, { ok: false, error: '이 현장의 이미지가 아닙니다.' });
    const annotationId = cleanId(body.annotationId);
    if (!annotationId) return send(res, 400, { ok: false, error: '옮길 표시 정보가 올바르지 않습니다.' });
    const result = await moveAnnotationInState(siteId, taskId, fileId, annotationId, body.x, body.y);
    if (result.status !== 200) return send(res, result.status, { ok: false, error: result.error });
    const out = publicDoc(result.doc, pin, true, null);
    out.fileId = fileId;
    out.annotations = result.list || [];
    out.moved = result.moved || 0;
    return send(res, 200, out);
  }

  /* 관리자만: 저장된 글자 표시의 글자·색·크기를 바꾼다(사진 위 글자를 탭해 수정). */
  if (action === 'update-photo-annotation') {
    const siteId = cleanId(body.siteId);
    const site = findSite(doc, siteId);
    if (!site) return send(res, 404, { ok: false, error: '현장을 찾지 못했습니다.' });
    const taskId = cleanId(body.taskId);
    const task = (site.tasks || []).find((t) => t.id === taskId) || null;
    if (!task) return send(res, 404, { ok: false, error: '공정을 찾지 못했습니다.' });
    const fileId = cleanPhotoId(body.fileId);
    const known = (task.photos || []).indexOf(fileId) >= 0 || (task.workOrders || []).some((w) => w.id === fileId);
    if (!known) return send(res, 400, { ok: false, error: '이 현장의 이미지가 아닙니다.' });
    const annotationId = cleanId(body.annotationId);
    if (!annotationId) return send(res, 400, { ok: false, error: '수정할 글자 정보가 올바르지 않습니다.' });
    const text = cleanText(typeof body.text === 'string' ? body.text : '', LIMITS.annotationText);
    if (!text) return send(res, 400, { ok: false, error: '글자 내용을 입력해 주세요.' });
    const color = ANN_COLOR_RE.test(String(body.color || '')) ? String(body.color).toUpperCase() : '#FF3B30';
    const fsRaw = annNum(body.fs, 0.01, 0.3);
    const fs = annRound(fsRaw === null ? 0.045 : fsRaw, 4);
    const result = await updateAnnotationInState(siteId, taskId, fileId, annotationId, { text, color, fs });
    if (result.status !== 200) return send(res, result.status, { ok: false, error: result.error });
    const out = publicDoc(result.doc, pin, true, null);
    out.fileId = fileId;
    out.annotations = result.list || [];
    out.updated = result.updated || null;
    return send(res, 200, out);
  }

  if (action === 'create-site') {
    if (doc.sites.length >= LIMITS.sites) {
      return send(res, 400, { ok: false, error: '현장은 최대 ' + LIMITS.sites + '개까지 저장할 수 있습니다.' });
    }
    const site = cleanSite(body.site || {});
    if (!site) return send(res, 400, { ok: false, error: '단지명을 입력해 주세요.' });
    if (!site.tasks.length) site.tasks = buildTasks(site.start, site.end);
    /* v39.92 — 화면이 만든 id 로 같은 현장이 이미 있으면(버튼 두 번 · 연결이 끊긴 뒤 자동 재전송)
       새로 만들지 않고 이미 저장된 상태를 돌려준다. 이름까지 다른 우연한 id 충돌만 새 id 를 쓴다. */
    const sameId = findSite(doc, site.id);
    if (sameId && String(sameId.name || '') === String(site.name || '')) {
      return send(res, 200, publicDoc(doc, pin, true, null));
    }
    if (sameId) site.id = newId('site');
    if (!site.partnerKey) site.partnerKey = newPartnerKey();
    if (!site.clientKey) site.clientKey = newClientKey();
    doc.sites.push(site);
    await writeDoc(doc);
    await pruneFiles(beforeFiles, doc);
    /* 새 현장이 실제로 만들어졌을 때만 — 관리자에게 알린다. */
    await notifySite({
      site: pushSiteOf(doc, site.id) || site,
      roles: ['admin'],
      title: '새 현장 개설',
      body: pushSiteName(site) + ' 현장이 개설되었어요',
      tag: 'site-created'
    });
    return send(res, 200, publicDoc(doc, pin, true, null));
  }

  if (action === 'update-site') {
    const incoming = body.site || {};
    const site = findSite(doc, cleanId(incoming.id));
    if (!site) return send(res, 404, { ok: false, error: '현장을 찾지 못했습니다.' });
    const name = cleanText(incoming.name, LIMITS.name);
    if (!name) return send(res, 400, { ok: false, error: '단지명을 입력해 주세요.' });
    let start = cleanDate(incoming.start);
    let end = cleanDate(incoming.end);
    if (start && end && end < start) end = start;
    site.name = name;
    site.pyeong = cleanText(incoming.pyeong, LIMITS.pyeong);
    /* 현장 주소 — 보낸 경우에만 갱신한다. */
    if (typeof incoming.address === 'string') site.address = cleanText(incoming.address, LIMITS.address);
    site.start = start;
    site.end = end;
    if (incoming.clearViewPin === true) {
      site.viewPin = '';
    } else if (typeof incoming.viewPin === 'string' && incoming.viewPin.trim()) {
      site.viewPin = cleanText(incoming.viewPin, 20);
    }
    site.sample = false;
    site.updatedAt = nowIso();
    /* 공통정보 3종 — 보낸 경우에만 갱신한다(예전 화면의 저장이 값을 지우지 않게). */
    if (typeof incoming.lobbyPin === 'string') site.lobbyPin = cleanText(incoming.lobbyPin, LIMITS.lobbyPin);
    if (typeof incoming.doorPin === 'string') site.doorPin = cleanText(incoming.doorPin, LIMITS.doorPin);
    if (typeof incoming.managerPhone === 'string') site.managerPhone = cleanText(incoming.managerPhone, LIMITS.managerPhone);
    if (typeof incoming.managerName === 'string') site.managerName = cleanText(incoming.managerName, LIMITS.managerName);
    if (typeof incoming.managerTitle === 'string') site.managerTitle = cleanText(incoming.managerTitle, LIMITS.managerTitle);
    if (typeof incoming.clientName === 'string') site.clientName = cleanText(incoming.clientName, 40);
    if (typeof incoming.clientPhone === 'string') site.clientPhone = cleanText(incoming.clientPhone, 32);
    if (typeof incoming.clientMoveIn === 'string') site.clientMoveIn = cleanText(incoming.clientMoveIn, 20);
    if (typeof incoming.clientFamily === 'string') site.clientFamily = cleanText(incoming.clientFamily, 80);
    if (typeof incoming.clientMemo === 'string') site.clientMemo = cleanText(incoming.clientMemo, 500);
    if (!site.partnerKey) site.partnerKey = newPartnerKey();
    if (!site.clientKey) site.clientKey = newClientKey();
    await writeDoc(doc);
    await pruneFiles(beforeFiles, doc);
    return send(res, 200, publicDoc(doc, pin, true, null));
  }

  /* v39.76 — 현장별 목표 마진율(이윤율)만 저장한다. 현장 이름·기간 같은 다른 값은 건드리지 않는다
     (update-site 는 이름이 필수라 숫자 하나 바꾸려고 그 경로를 타면 다른 값을 덮을 위험이 있다). */
  if (action === 'set-target-margin') {
    const site = findSite(doc, cleanId(body.siteId));
    if (!site) return send(res, 404, { ok: false, error: '현장을 찾지 못했습니다.' });
    const raw = body.targetMargin;
    let pct = null;
    if (raw !== null && raw !== undefined && raw !== '') {
      const n = Number(raw);
      if (!Number.isFinite(n)) return send(res, 400, { ok: false, error: '이윤율이 올바르지 않습니다.' });
      pct = Math.max(0, Math.min(99, Math.round(n * 10) / 10));
    }
    site.targetMargin = pct;
    site.updatedAt = nowIso();
    await writeDoc(doc);
    return send(res, 200, publicDoc(doc, pin, true, null));
  }

  /* v40.48 — 홈 카테고리 개인화 설정 저장(이름 · 아이콘 · 순서 · 숨김 · 타일 소속).
     업무 데이터(sites)는 건드리지 않는다. null 이면 기본값으로 되돌린다. */
  if (action === 'save-home-layout') {
    doc.homeLayout = cleanHomeLayout(body.homeLayout);
    doc.updatedAt = nowIso();
    await writeDoc(doc);
    const outLayout = publicDoc(doc, pin, true, null);
    outLayout.homeLayout = cleanHomeLayout(doc.homeLayout);
    return send(res, 200, outLayout);
  }

  /* 현장별 대표 이미지 독립 저장(현장 지정 시 그 현장의 __cover만 변경, 공용 homeHeroImage는 건드리지 않는다). */
  if (action === 'set-home-hero') {
    const imgId = cleanPhotoId(body.imageId || '') || cleanId(body.imageId || '');
    const targetSiteId = cleanId(body.siteId || '');
    const targetSite = targetSiteId ? findSite(doc, targetSiteId) : null;
    if (targetSite) {
      if (!targetSite.proposal || typeof targetSite.proposal !== 'object') targetSite.proposal = cleanProposal({});
      if (!targetSite.proposal.images || typeof targetSite.proposal.images !== 'object') targetSite.proposal.images = {};
      if (imgId) targetSite.proposal.images.__cover = imgId;
      else delete targetSite.proposal.images.__cover;
      targetSite.proposal.updatedAt = nowIso();
      targetSite.updatedAt = nowIso();
    } else if (!targetSiteId) {
      doc.homeHeroImage = imgId;
    }
    doc.updatedAt = nowIso();
    await writeDoc(doc);
    return send(res, 200, publicDoc(doc, pin, true, null));
  }

  /* 관리자 화면의 `고객 공유` — 그 현장만 여는 고객 전용 링크 키를 돌려준다(없으면 발급). */
  if (action === 'client-link') {
    const site = findSite(doc, cleanId(body.siteId));
    if (!site) return send(res, 404, { ok: false, error: '현장을 찾지 못했습니다.' });
    if (!site.clientKey) {
      site.clientKey = newClientKey();
      site.updatedAt = nowIso();
      await writeDoc(doc);
    }
    return send(res, 200, { ok: true, siteId: site.id, clientKey: site.clientKey, siteName: site.name });
  }

  /* 관리자 화면의 `시공자용 링크 복사` — 키가 없으면 이때 발급해 저장하고 돌려준다. */
  if (action === 'partner-link') {
    const site = findSite(doc, cleanId(body.siteId));
    if (!site) return send(res, 404, { ok: false, error: '현장을 찾지 못했습니다.' });
    if (!site.partnerKey) {
      site.partnerKey = newPartnerKey();
      site.updatedAt = nowIso();
      await writeDoc(doc);
    }
    return send(res, 200, { ok: true, siteId: site.id, partnerKey: site.partnerKey, siteName: site.name });
  }

  /*
   * v37 — 시공자 링크 재발급(폐기).
   * 링크가 외부에 돌았을 때 새 키로 갈아 끼운다. 옛 키는 그 즉시 403 이 된다(키를 데이터에서 바꾸면
   * 조회·쓰기 모두 그 키와 대조하므로 따로 폐기 목록을 두지 않아도 된다).
   */
  if (action === 'rotate-partner-key') {
    const site = findSite(doc, cleanId(body.siteId));
    if (!site) return send(res, 404, { ok: false, error: '현장을 찾지 못했습니다.' });
    const prev = site.partnerKey || '';
    site.partnerKey = newPartnerKey();
    site.updatedAt = nowIso();
    site.partnerKeyRotatedAt = nowIso();
    await writeDoc(doc);
    return send(res, 200, {
      ok: true, rotate: 'partner', siteId: site.id, siteName: site.name,
      partnerKey: site.partnerKey, previousKey: prev, rotatedAt: site.partnerKeyRotatedAt
    });
  }

  /* v37 — 고객 링크도 같은 방식으로 재발급(유출 시). 새 링크를 받은 고객만 다시 열린다. */
  if (action === 'rotate-client-key') {
    const site = findSite(doc, cleanId(body.siteId));
    if (!site) return send(res, 404, { ok: false, error: '현장을 찾지 못했습니다.' });
    const prev = site.clientKey || '';
    site.clientKey = newClientKey();
    site.updatedAt = nowIso();
    site.clientKeyRotatedAt = nowIso();
    await writeDoc(doc);
    return send(res, 200, {
      ok: true, rotate: 'client', siteId: site.id, siteName: site.name,
      clientKey: site.clientKey, previousKey: prev, rotatedAt: site.clientKeyRotatedAt
    });
  }

  /* v38.7 — 제안서 · 마감재 리스트 저장.
     현장 한 곳의 proposal 만 통째로 갈아 끼운다(현장·공정·정산 데이터는 건드리지 않는다). */
  if (action === 'save-proposal') {
    const site = findSite(doc, cleanId(body.siteId));
    if (!site) return send(res, 404, { ok: false, error: '현장을 찾지 못했습니다.' });
    const proposal = cleanProposal(body.proposal);
    proposal.updatedAt = nowIso();
    site.proposal = proposal;
    site.updatedAt = nowIso();
    await writeDoc(doc);
    return send(res, 200, publicDoc(doc, pin, true, null));
  }

  if (action === 'save-payments') {
    const site = findSite(doc, cleanId(body.siteId));
    if (!site) return send(res, 404, { ok: false, error: '현장을 찾지 못했습니다.' });
    /* 입금 확인 푸시 판단용 — 저장 전/후 입금 여부를 비교한다. */
    const prevPayments = site.payments ? cloneJson(site.payments) : null;
    const nextPayments = cleanPayments(body.payments);
    site.payments = nextPayments;
    site.sample = false;
    site.updatedAt = nowIso();
    await writeDoc(doc);
    /* 이번 저장에서 새로 '입금 완료'가 된 차수만 — 고객에게 알린다.
       (첫 저장이라 이전 값이 없으면, 이번에 완료로 들어온 차수를 새 확인으로 본다) */
    {
      const prev = prevPayments || {};
      const paidNow = [];
      for (const key of PAY_KEYS) {
        const before = (prev[key] && typeof prev[key] === 'object') ? prev[key] : {};
        const after = nextPayments[key] || {};
        if (before.paid !== true && after.paid === true) {
          paidNow.push({ label: PAY_LABEL[key] || key, amount: after.amount });
        }
      }
      const prevExtra = Array.isArray(prev.extraInterims) ? prev.extraInterims : [];
      const nextExtra = Array.isArray(nextPayments.extraInterims) ? nextPayments.extraInterims : [];
      for (let i = 0; i < nextExtra.length && i < MAX_EXTRA_INTERIMS; i++) {
        const before = prevExtra[i] && typeof prevExtra[i] === 'object' ? prevExtra[i] : {};
        const after = nextExtra[i] || {};
        if (before.paid !== true && after.paid === true) {
          paidNow.push({ label: '중도금 ' + (i + 2) + '차', amount: after.amount });
        }
      }
      if (paidNow.length) {
        const paySite = pushSiteOf(doc, site.id) || { id: site.id, name: site.name, clientKey: site.clientKey || '' };
        for (const item of paidNow.slice(0, 3)) {
          await notifySite({
            site: paySite,
            roles: ['client'],
            title: '[' + pushSiteName(paySite) + '] 입금 확인 안내',
            body: item.label + '(' + wonText(item.amount) + '원) 입금이 확인되었어요',
            tag: 'pay-' + paySite.id
          });
        }
      }
    }
    return send(res, 200, publicDoc(doc, pin, true, null));
  }

  /* ================= 추가공사·변경 (관리자 전용) =================
     등록·수정·삭제는 관리자만. 고객은 `approve-change-order`(손가락 서명)만 할 수 있다.
     위쪽 관리자 게이트에서 이미 401 로 막지만, 두 액션은 여기서도 한 번 더 확인한다. */

  /* 항목 등록·수정 — 고객이 서명한 항목은 잠겨 있어 수정하지 않는다. */
  if (action === 'save-change') {
    if (!(editorAuth.isEditor || verifyAdminToken(body.token))) {
      return send(res, 401, { ok: false, error: '추가공사는 관리자만 등록·수정할 수 있습니다.' });
    }
    const siteId = cleanId(body.siteId);
    const incoming = (body.change && typeof body.change === 'object') ? body.change : {};
    const title = cleanText(incoming.title, LIMITS.changeTitle);
    if (!title) return send(res, 400, { ok: false, error: '항목명을 입력해 주세요.' });
    const targetId = cleanId(incoming.id) || newId('chg');
    const fields = {
      title,
      detail: cleanText(incoming.detail, LIMITS.changeDetail),
      amount: cleanAmount(incoming.amount),
      vatIncluded: incoming.vatIncluded !== false,
      date: cleanDate(incoming.date) || kstToday(),
      updatedAt: nowIso()
    };
    let last = null;
    let createdChange = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      const d = await readDoc();
      const s = findSite(d, siteId);
      if (!s) return send(res, 404, { ok: false, error: '현장을 찾지 못했습니다.' });
      s.changes = s.changes || [];
      const cur = s.changes.find((x) => x.id === targetId) || null;
      if (cur && cur.approved) {
        return send(res, 400, { ok: false, error: '고객이 서명한 항목은 수정할 수 없습니다. 새 항목으로 등록해 주세요.' });
      }
      if (cur) {
        Object.assign(cur, fields);
      } else {
        if (s.changes.length >= LIMITS.changes) {
          return send(res, 400, { ok: false, error: '추가공사 항목은 현장당 ' + LIMITS.changes + '개까지 등록할 수 있습니다.' });
        }
        s.changes.push(Object.assign({
          id: targetId,
          createdAt: nowIso(),
          approved: false,
          approvedBy: '',
          approvedAt: null,
          sig: ''
        }, fields));
        createdChange = { id: targetId, title };
      }
      s.sample = false;
      s.updatedAt = nowIso();
      await writeDoc(d);
      await sleep(150);
      const check = await readDoc();
      last = check;
      const cs = findSite(check, siteId);
      const got = (cs && (cs.changes || []).find((x) => x.id === targetId)) || null;
      if (got && got.title === title && got.amount === fields.amount && got.detail === fields.detail) break;
    }
    /* 새로 등록된 추가공사만 — 그 집 고객에게 서명 요청을 알린다(수정 저장은 조용히). */
    if (createdChange) {
      const chSite = pushSiteOf(last || doc, siteId) || { id: siteId, name: '현장' };
      await notifySite({
        site: chSite,
        roles: ['client'],
        title: '[' + pushSiteName(chSite) + '] 추가공사 확인 요청',
        body: createdChange.title + ' · 내용 확인 후 서명해 주세요',
        tag: 'chg-new-' + siteId
      });
    }
    const out = publicDoc(last || doc, pin, true, null);
    out.changeId = targetId;
    return send(res, 200, out);
  }

  /* 항목 삭제 — 서명된 항목은 지우지 않는다(합의 기록 보존). */
  if (action === 'delete-change') {
    if (!(editorAuth.isEditor || verifyAdminToken(body.token))) {
      return send(res, 401, { ok: false, error: '추가공사는 관리자만 삭제할 수 있습니다.' });
    }
    const siteId = cleanId(body.siteId);
    const changeId = cleanId(body.changeId || body.id);
    const s0 = findSite(doc, siteId);
    if (!s0) return send(res, 404, { ok: false, error: '현장을 찾지 못했습니다.' });
    const target = (s0.changes || []).find((c) => c.id === changeId) || null;
    if (!target) return send(res, 404, { ok: false, error: '추가공사 항목을 찾지 못했습니다.' });
    if (target.approved && !body.force) {
      return send(res, 400, { ok: false, error: '고객이 서명한 항목은 삭제할 수 없습니다.' });
    }
    s0.changes = (s0.changes || []).filter((c) => c.id !== changeId);
    s0.sample = false;
    s0.updatedAt = nowIso();
    await writeDoc(doc);
    await pruneFiles(beforeFiles, doc);
    const out = publicDoc(doc, pin, true, null);
    out.changeId = changeId;
    return send(res, 200, out);
  }

  /* 추가공사 입금 확인 — 서명(합의)된 항목의 돈이 들어왔는지만 표시한다.
     매출은 이미 합의 금액으로 잡혀 있으므로 여기서는 미수금에서 빼는 역할만 한다.
     (계약·중도·잔금 입금일정에는 아무 줄도 만들지 않는다 — 같은 돈이 두 번 잡히지 않게) */
  if (action === 'set-change-paid') {
    if (!(editorAuth.isEditor || verifyAdminToken(body.token))) {
      return send(res, 401, { ok: false, error: '추가공사 입금 확인은 관리자만 바꿀 수 있습니다.' });
    }
    const siteId = cleanId(body.siteId);
    const changeId = cleanId(body.changeId || body.id);
    const s0 = findSite(doc, siteId);
    if (!s0) return send(res, 404, { ok: false, error: '현장을 찾지 못했습니다.' });
    const target = (s0.changes || []).find((c) => c.id === changeId) || null;
    if (!target) return send(res, 404, { ok: false, error: '추가공사 항목을 찾지 못했습니다.' });
    if (!target.approved) return send(res, 400, { ok: false, error: '고객 서명이 끝난 항목만 입금 확인할 수 있습니다.' });
    target.paid = body.paid === true;
    target.paidAt = target.paid ? nowIso() : null;
    target.updatedAt = nowIso();
    s0.sample = false;
    s0.updatedAt = nowIso();
    await writeDoc(doc);
    const out = publicDoc(doc, pin, true, null);
    out.changeId = changeId;
    return send(res, 200, out);
  }

  /* ================= AS·하자 (관리자) ================= */

  /*
   * AS 진행 상태·메모·시공자 노출·처리 완료 사진 변경.
   * 상태 버튼 하나가 시공자 노출까지 함께 제어한다 — `접수됨`은 숨김,
   * `시공자 전달`·`처리 완료`는 노출(완료 기록이 시공자 화면에도 남도록).
   * 예전 클라이언트가 partnerVisible 을 함께 보내면 그 값이 우선한다.
   */
  if (action === 'update-as-request') {
    const siteId = cleanId(body.siteId);
    const requestId = cleanId(body.requestId || body.id);
    if (!requestId) return send(res, 400, { ok: false, error: 'AS 접수 정보가 올바르지 않습니다.' });
    const wantsStatus = body.status === undefined ? null : (AS_STATUS.indexOf(body.status) >= 0 ? body.status : '');
    if (wantsStatus === '') return send(res, 400, { ok: false, error: '진행 상태가 올바르지 않습니다.' });
    const hasVisible = typeof body.partnerVisible === 'boolean';
    const hasMemo = typeof body.memo === 'string';
    const hasProcess = typeof body.process === 'string';
    const hasDone = Array.isArray(body.donePhotos);
    const nextDone = hasDone ? cleanPhotoListLimit(body.donePhotos, LIMITS.asPhotos) : null;
    /* 접수 내용 재수정 — 관리자가 위치·세부내용·입주여부·희망일정·특이사항·연락처·사진을 고칠 수 있다. */
    const hasLocation = typeof body.location === 'string';
    const hasSymptom = typeof body.symptom === 'string';
    const hasMoveIn = typeof body.moveIn === 'string';
    const hasWantDate = typeof body.wantDate === 'string';
    const hasWantTime = typeof body.wantTime === 'string';
    const hasNote = typeof body.note === 'string';
    const hasPhone = typeof body.customerPhone === 'string';
    const hasShare = typeof body.sharePhoneWithWorker === 'boolean';
    const hasHold = typeof body.hold === 'boolean';
    const hasDirectPhone = typeof body.directPhone === 'string';
    const hasPhotos = Array.isArray(body.photos);
    /* v39.69 — AS 보수 비용 · 처리 업체 · 메모. 보낸 경우에만 갱신한다. */
    const hasRepairCost = body.repairCost !== undefined;
    const nextRepairCost = hasRepairCost ? cleanAmount(body.repairCost) : 0;
    const hasRepairVendor = typeof body.repairVendor === 'string';
    const hasRepairMemo = typeof body.repairMemo === 'string';
    const nextLocation = hasLocation ? cleanText(body.location, LIMITS.asLocation) : '';
    if (hasLocation && !nextLocation) return send(res, 400, { ok: false, error: '위치를 입력해 주세요.' });
    const nextSymptom = hasSymptom ? cleanText(body.symptom, LIMITS.asSymptom) : '';
    if (hasSymptom && !nextSymptom) return send(res, 400, { ok: false, error: '세부내용을 적어 주세요.' });
    const nextMoveIn = hasMoveIn ? (body.moveIn === 'before' || body.moveIn === 'living' ? body.moveIn : '') : '';
    const nextWantDate = hasWantDate ? cleanDay(body.wantDate) : '';
    const nextWantTime = hasWantTime ? (/^([01]\d|2[0-3]):[0-5]\d$/.test(String(body.wantTime || '')) ? String(body.wantTime) : '') : '';
    const nextNote = hasNote ? cleanText(body.note, LIMITS.asNote) : '';
    const nextPhone = hasPhone ? cleanText(body.customerPhone, LIMITS.asPhone) : '';
    const nextPhotos = hasPhotos ? cleanPhotoListLimit(body.photos, LIMITS.asPhotos) : null;
    let last = null;
    let oldStatus = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      const d = await readDoc();
      const s = findSite(d, siteId);
      if (!s) return send(res, 404, { ok: false, error: '현장을 찾지 못했습니다.' });
      const req = (s.asRequests || []).find((x) => x.id === requestId) || null;
      if (!req) return send(res, 404, { ok: false, error: 'AS 접수를 찾지 못했습니다.' });
      if (oldStatus === null) oldStatus = req.status || '';
      if (wantsStatus) {
        req.status = wantsStatus;
        req.doneAt = wantsStatus === 'done' ? (req.doneAt || nowIso()) : null;
        req.partnerVisible = wantsStatus !== 'received';
        if (wantsStatus !== 'received') req.hold = false;
      }
      if (hasHold) req.hold = body.hold === true;
      if (hasDirectPhone) req.directPhone = cleanText(body.directPhone, LIMITS.asPhone);
      if (hasVisible) req.partnerVisible = body.partnerVisible === true;
      if (hasMemo) req.memo = cleanText(body.memo, LIMITS.asMemo);
      /* 하자 공정 — 관리자가 나중에라도 어느 공정인지 표시할 수 있다. */
      if (hasProcess) req.process = cleanText(body.process, LIMITS.asProcess);
      if (hasDone) req.donePhotos = nextDone;
      if (hasLocation) req.location = nextLocation;
      if (hasSymptom) req.symptom = nextSymptom;
      if (hasMoveIn) req.moveIn = nextMoveIn;
      if (hasWantDate) req.wantDate = nextWantDate;
      if (hasWantTime) req.wantTime = nextWantTime;
      if (hasNote) req.note = nextNote;
      if (hasPhone) req.customerPhone = nextPhone;
      if (hasShare) req.sharePhoneWithWorker = body.sharePhoneWithWorker === true;
      if (hasPhotos) req.photos = nextPhotos;
      if (hasRepairCost) req.repairCost = nextRepairCost;
      if (hasRepairVendor) req.repairVendor = cleanText(body.repairVendor, LIMITS.asRepairVendor);
      if (hasRepairMemo) req.repairMemo = cleanText(body.repairMemo, LIMITS.asRepairMemo);
      /* v39.69 — 보수 비용이 있으면 그 현장 손익의 지출로 자동 반영(0 이면 연결 지출 삭제). */
      if (hasRepairCost || hasRepairVendor || hasRepairMemo) syncAsRepairExpense(s, req);
      req.updatedAt = nowIso();
      s.sample = false;
      s.updatedAt = nowIso();
      await writeDoc(d);
      await sleep(120);
      const check = await readDoc();
      last = check;
      const cs = findSite(check, siteId);
      const got = (cs && (cs.asRequests || []).find((x) => x.id === requestId)) || null;
      if (!got) break;
      const statusOk = !wantsStatus || got.status === wantsStatus;
      const memoOk = !hasMemo || got.memo === cleanText(body.memo, LIMITS.asMemo);
      const visOk = !hasVisible || got.partnerVisible === (body.partnerVisible === true);
      const doneOk = !hasDone || (got.donePhotos || []).length === nextDone.length;
      const locOk = !hasLocation || got.location === nextLocation;
      const symOk = !hasSymptom || got.symptom === nextSymptom;
      const moveOk = !hasMoveIn || got.moveIn === nextMoveIn;
      const dateOk = !hasWantDate || got.wantDate === nextWantDate;
      const timeOk = !hasWantTime || got.wantTime === nextWantTime;
      const noteOk = !hasNote || got.note === nextNote;
      const phoneOk = !hasPhone || got.customerPhone === nextPhone;
      const shareOk = !hasShare || got.sharePhoneWithWorker === (body.sharePhoneWithWorker === true);
      const photosOk = !hasPhotos || (got.photos || []).length === nextPhotos.length;
      const costOk = !hasRepairCost || (Number(got.repairCost) || 0) === nextRepairCost;
      if (statusOk && memoOk && visOk && doneOk && locOk && symOk && moveOk && dateOk && timeOk && noteOk && phoneOk && shareOk && photosOk && costOk) break;
    }
    /* 상태가 실제로 바뀐 경우에만 — 시공자 전달은 시공자에게, 진행 상황은 고객에게. */
    if (wantsStatus && oldStatus !== null && wantsStatus !== oldStatus) {
      const finalDoc = last || doc;
      const finalSite = findSite(finalDoc, siteId);
      const finalReq = finalSite ? ((finalSite.asRequests || []).find((x) => x.id === requestId) || null) : null;
      if (finalReq) {
        const asSite = pushSiteOf(finalDoc, siteId) || { id: siteId, name: (finalSite && finalSite.name) || '현장' };
        const loc = finalReq.location || '하자';
        if (wantsStatus === 'assigned') {
          await notifySite({
            site: asSite,
            roles: ['partner'],
            title: '[' + pushSiteName(asSite) + '] AS 작업 전달',
            body: (finalReq.process || loc) + ' 확인 부탁드립니다',
            tag: 'as-assigned-' + asSite.id
          });
        }
        if (wantsStatus === 'assigned' || wantsStatus === 'done') {
          await notifySite({
            site: asSite,
            roles: ['client'],
            title: '[' + pushSiteName(asSite) + '] AS 진행 안내',
            body: loc + ' · ' + (AS_STATUS_LABEL[wantsStatus] || wantsStatus),
            tag: 'as-status-' + asSite.id
          });
        }
      }
    }
    const purge = await pruneFiles(beforeFiles, last || doc);
    const out = publicDoc(last || doc, pin, true, null);
    out.purge = purge;
    out.asRequest = ((findSite(last || doc, siteId) || {}).asRequests || []).find((x) => x.id === requestId) || null;
    return send(res, 200, out);
  }

  if (action === 'delete-as-request') {
    const siteId = cleanId(body.siteId);
    const requestId = cleanId(body.requestId || body.id);
    const s0 = findSite(doc, siteId);
    if (!s0) return send(res, 404, { ok: false, error: '현장을 찾지 못했습니다.' });
    const before = (s0.asRequests || []).length;
    s0.asRequests = (s0.asRequests || []).filter((a) => a.id !== requestId);
    if (s0.asRequests.length === before) return send(res, 404, { ok: false, error: 'AS 접수를 찾지 못했습니다.' });
    /* v39.69 — 이 AS 로 만들어진 보수 비용 지출도 함께 정리한다. */
    if (s0.finance && Array.isArray(s0.finance.expenses)) {
      s0.finance.expenses = s0.finance.expenses.filter((e) => e && e.asRequestId !== requestId);
    }
    s0.sample = false;
    s0.updatedAt = nowIso();
    await writeDoc(doc);
    const purge = await pruneFiles(beforeFiles, doc);
    const out = publicDoc(doc, pin, true, null);
    out.purge = purge;
    return send(res, 200, out);
  }

  /* ================= 손익정산 (관리자 전용) ================= */

  /* 지출 한 건 추가 — 금액이 없으면 거절. 같은 id가 이미 있으면 그것으로 성공 처리(재시도 안전). */
  if (action === 'add-expense') {
    const siteId = cleanId(body.siteId);
    const expense = cleanExpense(body.expense || {});
    if (!expense) return send(res, 400, { ok: false, error: '지출 금액을 입력해 주세요.' });
    const expId = expense.id;
    const result = await editFinance(siteId, function(site) {
      const f = site.finance || cleanFinance(null);
      if (f.expenses.some((x) => x.id === expId)) return null;
      if (f.expenses.length >= LIMITS.expenses) {
        return { status: 400, error: '지출 내역은 현장당 ' + LIMITS.expenses + '건까지 기록할 수 있습니다.' };
      }
      f.expenses.push(expense);
      site.finance = f;
      return null;
    }, function(fin) { return fin.expenses.some((x) => x.id === expId); });
    if (result.status !== 200) {
      return send(res, result.status, { ok: false, error: result.error || '지출을 저장하지 못했습니다.' });
    }
    const out = publicDoc(result.doc, pin, true, null);
    out.expense = result.finance.expenses.find((x) => x.id === expId) || null;
    return send(res, 200, out);
  }

  if (action === 'update-expense') {
    const siteId = cleanId(body.siteId);
    const incoming = body.expense || {};
    const expId = cleanId(incoming.id);
    if (!expId) return send(res, 400, { ok: false, error: '수정할 지출 정보가 올바르지 않습니다.' });
    const next = cleanExpense(incoming);
    if (!next) return send(res, 400, { ok: false, error: '지출 금액을 입력해 주세요.' });
    const result = await editFinance(siteId, function(site) {
      const f = site.finance || cleanFinance(null);
      const at = f.expenses.findIndex((x) => x.id === expId);
      if (at < 0) return { status: 404, error: '지출 내역을 찾지 못했습니다.' };
      next.id = expId;
      next.createdAt = f.expenses[at].createdAt;
      /* v41.11 — 원천세 계산 방식은 지출이 처음 생긴 때의 것을 유지한다(수정해도 과거 금액이 바뀌지 않게). */
      const prevMode = f.expenses[at].taxMode === 'floor' ? 'floor' : '';
      if ((next.taxMode || '') !== prevMode) {
        const re = computeExpense(next.proofType, next.amountInput, next.vatIncluded, prevMode);
        next.supplyAmount = re.supplyAmount; next.taxAmount = re.taxAmount; next.netPaid = re.netPaid;
        if (prevMode) next.taxMode = prevMode; else delete next.taxMode;
      }
      /* v39.69 — AS 보수로 자동 만들어진 지출을 고쳐도 연결(asRequestId)은 남긴다. */
      if (!next.asRequestId) next.asRequestId = f.expenses[at].asRequestId || '';
      /* v39.70 — 공종(항목)을 고쳐 `[AS 보수]` 접두사가 빠져도 AS 지출 분류는 남긴다. */
      if (f.expenses[at].isAs === true && next.isAs !== true) next.isAs = true;
      next.updatedAt = nowIso();
      f.expenses[at] = next;
      site.finance = f;
      return null;
    }, function(fin) {
      const cur = fin.expenses.find((x) => x.id === expId);
      return !!cur && cur.amountInput === next.amountInput && cur.proofType === next.proofType
        && cur.supplyAmount === next.supplyAmount && cur.netPaid === next.netPaid;
    });
    if (result.status !== 200) {
      return send(res, result.status, { ok: false, error: result.error || '지출을 수정하지 못했습니다.' });
    }
    const out = publicDoc(result.doc, pin, true, null);
    out.expense = result.finance.expenses.find((x) => x.id === expId) || null;
    return send(res, 200, out);
  }

  if (action === 'delete-expense') {
    const siteId = cleanId(body.siteId);
    const expId = cleanId(body.expenseId);
    if (!expId) return send(res, 400, { ok: false, error: '지울 지출 정보가 올바르지 않습니다.' });
    let found = false;
    const result = await editFinance(siteId, function(site) {
      const f = site.finance || cleanFinance(null);
      const next = f.expenses.filter((x) => x.id !== expId);
      if (next.length === f.expenses.length) return null;
      found = true;
      f.expenses = next;
      site.finance = f;
      return null;
    }, function(fin) { return !fin.expenses.some((x) => x.id === expId); });
    if (result.status !== 200) {
      return send(res, result.status, { ok: false, error: result.error || '지출을 지우지 못했습니다.' });
    }
    if (!found && result.finance.expenses.some((x) => x.id === expId)) {
      return send(res, 404, { ok: false, error: '지출 내역을 찾지 못했습니다.' });
    }
    const out = publicDoc(result.doc, pin, true, null);
    out.expenseId = expId;
    return send(res, 200, out);
  }

  /* 공정별 예상 원가 — 보낸 map 으로 통째로 바꾼다(작은 표라 한 번에 저장). */
  if (action === 'save-budget') {
    const siteId = cleanId(body.siteId);
    if (!siteId) return send(res, 400, { ok: false, error: '현장 정보가 올바르지 않습니다.' });
    const next = cleanBudgetByTask(body.budgetByTask);
    const result = await editFinance(siteId, function(site) {
      const f = site.finance || cleanFinance(null);
      f.budgetByTask = next;
      site.finance = f;
      return null;
    }, function(fin) {
      const a = fin.budgetByTask || {};
      const keys = Object.keys(next);
      if (keys.length !== Object.keys(a).length) return false;
      for (const k of keys) if (a[k] !== next[k]) return false;
      return true;
    });
    if (result.status !== 200) {
      return send(res, result.status, { ok: false, error: result.error || '예상 원가를 저장하지 못했습니다.' });
    }
    const out = publicDoc(result.doc, pin, true, null);
    out.budgetByTask = result.finance.budgetByTask || {};
    return send(res, 200, out);
  }

  /* 계약매출 덮어쓰기 — 0 이면 선금+중도금+잔금 합계를 쓰는 자동 모드로 돌아간다. */
  if (action === 'set-contract-total') {
    const siteId = cleanId(body.siteId);
    if (!siteId) return send(res, 400, { ok: false, error: '현장 정보가 올바르지 않습니다.' });
    const raw = body.contractTotal;
    const total = (raw === '' || raw === null || raw === undefined) ? 0 : cleanExpenseAmount(raw);
    const result = await editFinance(siteId, function(site) {
      const f = site.finance || cleanFinance(null);
      f.contractTotal = total;
      site.finance = f;
      return null;
    }, function(fin) { return fin.contractTotal === total; });
    if (result.status !== 200) {
      return send(res, result.status, { ok: false, error: result.error || '계약 총액을 저장하지 못했습니다.' });
    }
    const out = publicDoc(result.doc, pin, true, null);
    out.contractTotal = result.finance.contractTotal;
    return send(res, 200, out);
  }

  /* 회사 입금 계좌 — `설정` 화면에서 저장한다. 입금 안내(카톡·문자) 문구에 그대로 쓰인다. */
  if (action === 'save-company-bank') {
    const next = cleanCompanyBank(body.companyBank || body);
    doc.companyBank = next;
    await writeDoc(doc);
    const out = publicDoc(doc, pin, true, null);
    out.companyBank = next;
    return send(res, 200, out);
  }

  /* ================= v40.46 — 견적서 (순수 견적 장부) ================= */
  if (action === 'save-estimate') {
    const est = cleanEstimate(body.estimate || {});
    if (!est) return send(res, 400, { ok: false, error: '견적서 형식이 올바르지 않습니다.' });
    const list = Array.isArray(doc.estimates) ? doc.estimates : (doc.estimates = []);
    est.updatedAt = nowIso();
    const idx = list.findIndex((e) => e.id === est.id);
    if (idx >= 0) {
      if (!est.createdAt) est.createdAt = list[idx].createdAt;
      list[idx] = est;
    } else {
      if (list.length >= LIMITS.estimates) {
        return send(res, 400, { ok: false, error: '견적서는 ' + LIMITS.estimates + '개까지 저장할 수 있습니다.' });
      }
      if (!est.createdAt) est.createdAt = est.updatedAt;
      list.push(est);
    }
    await writeDoc(doc);
    const out = publicDoc(doc, pin, true, null);
    out.estimate = est;
    return send(res, 200, out);
  }

  if (action === 'delete-estimate') {
    const id = cleanId(body.id);
    if (!id) return send(res, 400, { ok: false, error: '견적서 id 가 없습니다.' });
    const list = Array.isArray(doc.estimates) ? doc.estimates : (doc.estimates = []);
    const next = list.filter((e) => e.id !== id);
    if (next.length === list.length) return send(res, 404, { ok: false, error: '견적서를 찾지 못했습니다.' });
    doc.estimates = next;
    await writeDoc(doc);
    return send(res, 200, publicDoc(doc, pin, true, null));
  }

  /* ================= v39.85 — 팀 캘린더 · 사내 신청서 ================= */
  if (action === 'save-team-event') {
    const clean = cleanTeamEvent(body.event || {});
    if (!clean) return send(res, 400, { ok: false, error: '일정 제목과 날짜를 넣어 주세요.' });
    const list = doc.teamEvents;
    const idx = list.findIndex((e) => e.id === clean.id);
    if (idx >= 0) {
      if (list[idx].requestId) return send(res, 400, { ok: false, error: '신청서와 연결된 일정은 신청서 화면에서 수정해 주세요.' });
      clean.createdAt = list[idx].createdAt || clean.createdAt;
      clean.updatedAt = nowIso();
      list[idx] = clean;
    } else {
      /*
       * v39.88 — 같은 일정이 두 번 쌓이지 않게 한다. 저장 버튼을 두 번 눌렀거나(네트워크 재전송)
       * 두 기기에서 같은 일정을 넣으면, 제목·날짜·라벨·참석자가 모두 같은 일정이 둘이 되었다.
       * 그럴 때는 새로 만들지 않고 이미 있는 일정을 그대로 돌려준다(duplicate 표시).
       */
      const dup = list.find((e) => e.title === clean.title
        && e.start === clean.start && e.end === clean.end
        && (e.label || '') === (clean.label || '')
        && (e.members || []).join('|') === (clean.members || []).join('|'));
      if (dup) {
        const out = publicDoc(doc, pin, true, null);
        out.eventId = dup.id;
        out.duplicate = true;
        return send(res, 200, out);
      }
      if (list.length >= LIMITS.teamEvents) return send(res, 400, { ok: false, error: '팀 일정은 최대 ' + LIMITS.teamEvents + '개까지 저장할 수 있습니다.' });
      list.push(clean);
    }
    await writeDoc(doc);
    /* 동시 제출로 같은 일정이 둘 생겼으면 하나로 접고, 응답은 살아남은 일정을 가리킨다. */
    if (collapseTeamDuplicates(doc)) await writeDoc(doc);
    const kept = (doc.teamEvents || []).find((e) => e.title === clean.title && e.start === clean.start
      && e.end === clean.end && (e.label || '') === (clean.label || '')) || null;
    const out = publicDoc(doc, pin, true, null);
    out.eventId = kept ? kept.id : clean.id;
    return send(res, 200, out);
  }

  if (action === 'delete-team-event') {
    const id = cleanId(body.id);
    const idx = doc.teamEvents.findIndex((e) => e.id === id);
    if (idx < 0) return send(res, 404, { ok: false, error: '일정을 찾지 못했습니다.' });
    if (doc.teamEvents[idx].requestId) return send(res, 400, { ok: false, error: '신청서와 연결된 일정은 신청서 화면에서 삭제해 주세요.' });
    doc.teamEvents.splice(idx, 1);
    await writeDoc(doc);
    return send(res, 200, publicDoc(doc, pin, true, null));
  }

  if (action === 'save-team-member') {
    const clean = cleanTeamMember(body.member || {});
    if (!clean) return send(res, 400, { ok: false, error: '팀원 이름을 넣어 주세요.' });
    const list = doc.teamMembers;
    /* v40.65 — 수정은 id 로 먼저 찾는다. 이름으로 먼저 찾으면 다른 직원을 그 이름으로 고칠 때
       그 직원이 덮어써질 수 있었다. 같은 이름은 두지 않는다(참석자·신청자가 이름으로 이어진다). */
    let idx = clean.id ? list.findIndex((m) => m.id === clean.id) : -1;
    if (idx < 0) idx = list.findIndex((m) => m.name === clean.name);
    if (idx >= 0 && list.some((m, i) => i !== idx && m.name === clean.name)) {
      return send(res, 400, { ok: false, error: '같은 이름의 직원이 이미 있습니다.' });
    }
    if (idx >= 0) {
      const prev = list[idx];
      list[idx] = Object.assign({}, prev, clean, { id: prev.id });
      renameTeamMemberRefs(doc, prev.name, list[idx].name);
    }
    else {
      if (list.length >= LIMITS.teamMembers) return send(res, 400, { ok: false, error: '팀원은 최대 ' + LIMITS.teamMembers + '명까지 저장할 수 있습니다.' });
      list.push(clean);
    }
    await writeDoc(doc);
    const out = publicDoc(doc, pin, true, null);
    out.memberId = idx >= 0 ? list[idx].id : clean.id;
    return send(res, 200, out);
  }

  if (action === 'delete-team-member') {
    const id = cleanId(body.id);
    const before = doc.teamMembers.length;
    doc.teamMembers = doc.teamMembers.filter((m) => m.id !== id);
    if (doc.teamMembers.length === before) return send(res, 404, { ok: false, error: '팀원을 찾지 못했습니다.' });
    await writeDoc(doc);
    return send(res, 200, publicDoc(doc, pin, true, null));
  }

  if (action === 'save-team-label') {
    const clean = cleanTeamLabel(body.label || {});
    if (!clean) return send(res, 400, { ok: false, error: '라벨 이름을 넣어 주세요.' });
    const list = doc.teamLabels;
    const idx = list.findIndex((l) => l.id === clean.id || l.name === clean.name);
    if (idx >= 0) list[idx] = Object.assign({}, list[idx], clean, { id: list[idx].id });
    else {
      if (list.length >= LIMITS.teamLabels) return send(res, 400, { ok: false, error: '라벨은 최대 ' + LIMITS.teamLabels + '개까지 저장할 수 있습니다.' });
      list.push(clean);
    }
    await writeDoc(doc);
    return send(res, 200, publicDoc(doc, pin, true, null));
  }

  if (action === 'delete-team-label') {
    const id = cleanId(body.id);
    const before = doc.teamLabels.length;
    doc.teamLabels = doc.teamLabels.filter((l) => l.id !== id);
    if (doc.teamLabels.length === before) return send(res, 404, { ok: false, error: '라벨을 찾지 못했습니다.' });
    await writeDoc(doc);
    return send(res, 200, publicDoc(doc, pin, true, null));
  }

  if (action === 'save-team-request') {
    const clean = cleanTeamRequest(body.request || {});
    if (!clean) return send(res, 400, { ok: false, error: '신청자와 기간을 넣어 주세요.' });
    const list = doc.teamRequests;
    const idx = list.findIndex((r) => r.id === clean.id);
    if (idx >= 0) {
      /* 수정 — 상태는 상태 변경 메뉴에서만 바뀐다(수정 저장이 승인을 되돌리지 않게). */
      clean.status = list[idx].status;
      clean.eventId = list[idx].eventId;
      clean.createdAt = list[idx].createdAt || clean.createdAt;
      clean.updatedAt = nowIso();
      list[idx] = clean;
      syncTeamRequestEvent(doc, list[idx]);
    } else {
      /*
       * v39.88 — 같은 신청이 두 번 쌓이지 않게 한다(버튼 두 번·네트워크 재전송·두 기기 동시 제출).
       * 신청자·종류·기간이 모두 같고 반려되지 않은 신청이 있으면 그 신청을 그대로 돌려준다.
       * 같은 사람이 같은 기간에 정말 두 번 낼 일은 없고, 필요하면 반려 뒤 다시 내면 된다.
       */
      const dup = list.find((r) => r.status !== 'rejected'
        && r.kind === clean.kind && r.memberName === clean.memberName
        && (r.subtype || '') === (clean.subtype || '')
        && r.start === clean.start && r.end === clean.end);
      if (dup) {
        const out = publicDoc(doc, pin, true, null);
        out.requestId = dup.id;
        out.eventId = dup.eventId || '';
        out.duplicate = true;
        return send(res, 200, out);
      }
      if (list.length >= LIMITS.teamRequests) return send(res, 400, { ok: false, error: '신청 내역은 최대 ' + LIMITS.teamRequests + '건까지 저장할 수 있습니다.' });
      clean.updatedAt = nowIso();
      list.push(clean);
      syncTeamRequestEvent(doc, clean);
    }
    await writeDoc(doc);
    /* 동시 제출로 같은 신청이 둘 생겼으면 하나로 접고, 응답은 살아남은 신청서를 가리킨다. */
    if (collapseTeamDuplicates(doc)) await writeDoc(doc);
    const keptReq = (doc.teamRequests || []).find((r) => r.status !== 'rejected'
      && r.kind === clean.kind && r.memberName === clean.memberName
      && (r.subtype || '') === (clean.subtype || '')
      && r.start === clean.start && r.end === clean.end) || null;
    const out = publicDoc(doc, pin, true, null);
    out.requestId = keptReq ? keptReq.id : clean.id;
    out.eventId = keptReq ? (keptReq.eventId || '') : clean.eventId;
    return send(res, 200, out);
  }

  if (action === 'set-team-request-status') {
    const id = cleanId(body.id);
    const status = TEAM_REQ_STATUS.indexOf(body.status) >= 0 ? body.status : '';
    if (!status) return send(res, 400, { ok: false, error: '상태 값이 올바르지 않습니다.' });
    const req = doc.teamRequests.find((r) => r.id === id);
    if (!req) return send(res, 404, { ok: false, error: '신청서를 찾지 못했습니다.' });
    req.status = status;
    req.updatedAt = nowIso();
    syncTeamRequestEvent(doc, req);
    await writeDoc(doc);
    const out = publicDoc(doc, pin, true, null);
    out.requestId = req.id;
    out.eventId = req.eventId;
    return send(res, 200, out);
  }

  if (action === 'delete-team-request') {
    const id = cleanId(body.id);
    const req = doc.teamRequests.find((r) => r.id === id);
    if (!req) return send(res, 404, { ok: false, error: '신청서를 찾지 못했습니다.' });
    doc.teamRequests = doc.teamRequests.filter((r) => r.id !== id);
    if (req.eventId) doc.teamEvents = doc.teamEvents.filter((e) => e.id !== req.eventId);
    await writeDoc(doc);
    return send(res, 200, publicDoc(doc, pin, true, null));
  }

  if (action === 'save-contracts') {
    const site = findSite(doc, cleanId(body.siteId));
    if (!site) return send(res, 404, { ok: false, error: '현장을 찾지 못했습니다.' });
    site.contracts = cleanContractList(body.contracts);
    site.sample = false;
    site.updatedAt = nowIso();
    await writeDoc(doc);
    await pruneFiles(beforeFiles, doc);
    return send(res, 200, publicDoc(doc, pin, true, null));
  }

  if (action === 'save-workorders') {
    const site = findSite(doc, cleanId(body.siteId));
    if (!site) return send(res, 404, { ok: false, error: '현장을 찾지 못했습니다.' });
    const task = (site.tasks || []).find((t) => t.id === cleanId(body.taskId)) || null;
    if (!task) return send(res, 404, { ok: false, error: '공정을 찾지 못했습니다.' });
    task.workOrders = cleanWorkOrderList(body.workOrders);
    if (typeof body.woPublic === 'boolean') task.woPublic = body.woPublic;
    /* 작업지시서 메모 — 보내온 경우에만 덮어쓴다(파일 추가·삭제·공개 토글 때는 그대로 유지). */
    if (typeof body.workOrderMemo === 'string') task.workOrderMemo = cleanText(body.workOrderMemo, LIMITS.workOrderMemo);
    /* 사진·작업지시서에서 빠진 파일의 태그는 함께 정리한다. */
    const allowed = tagKeysFor(task);
    const tags = {};
    for (const k of Object.keys(task.tags || {})) {
      if (allowed.has(k)) tags[k] = task.tags[k];
    }
    task.tags = tags;
    /* 빠진 작업지시서에 달린 표시(주석)도 함께 정리한다. */
    const anns = {};
    for (const k of Object.keys(task.annotations || {})) {
      if (allowed.has(k)) anns[k] = task.annotations[k];
    }
    task.annotations = anns;
    site.sample = false;
    site.updatedAt = nowIso();
    await writeDoc(doc);
    await pruneFiles(beforeFiles, doc);
    return send(res, 200, publicDoc(doc, pin, true, null));
  }

  /*
   * 낙서(주석) 저장 — 원본을 덮어쓰지 않고, 합성한 새 파일 id로 그 항목만 갈아끼운다.
   * 사진 id는 photos 배열의 같은 자리에서 바뀌고, 작업지시서는 이름·형식만 새 파일 기준으로 갱신한다.
   * 그 이미지에 달린 태그는 새 id로 옮겨 하나도 잃지 않으며, 빠진 옛 파일은 Blob에서 정리한다.
   */
  if (action === 'replace-file') {
    const site = findSite(doc, cleanId(body.siteId));
    if (!site) return send(res, 404, { ok: false, error: '현장을 찾지 못했습니다.' });
    const task = (site.tasks || []).find((t) => t.id === cleanId(body.taskId)) || null;
    if (!task) return send(res, 404, { ok: false, error: '공정을 찾지 못했습니다.' });
    const kind = body.kind === 'workorder' ? 'workorder' : 'photo';
    const oldId = cleanPhotoId(body.oldId);
    const newId0 = cleanPhotoId(body.newId);
    if (!oldId || !newId0 || oldId === newId0) {
      return send(res, 400, { ok: false, error: '바꿀 파일 정보가 올바르지 않습니다.' });
    }

    if (kind === 'photo') {
      const at = (task.photos || []).indexOf(oldId);
      if (at < 0) return send(res, 404, { ok: false, error: '사진을 찾지 못했습니다.' });
      task.photos[at] = newId0;
    } else {
      const cur = (task.workOrders || []).find((w) => w.id === oldId) || null;
      if (!cur) return send(res, 404, { ok: false, error: '작업지시서를 찾지 못했습니다.' });
      const file = (body.file && typeof body.file === 'object') ? body.file : {};
      const next = cleanWorkOrder({
        id: newId0,
        name: typeof file.name === 'string' && file.name ? file.name : cur.name,
        type: typeof file.type === 'string' && file.type ? file.type : cur.type,
        size: Number(file.size) || cur.size,
        uploadedAt: typeof file.uploadedAt === 'string' ? file.uploadedAt : nowIso()
      });
      if (!next) return send(res, 400, { ok: false, error: '바꿀 파일 정보가 올바르지 않습니다.' });
      task.workOrders = (task.workOrders || []).map((w) => (w.id === oldId ? next : w));
    }

    /* 태그를 새 id로 옮긴다 — 같은 이미지에 달린 태그가 사라지지 않게. */
    const tags = (task.tags && typeof task.tags === 'object' && !Array.isArray(task.tags)) ? task.tags : {};
    const moving = Array.isArray(tags[oldId]) ? tags[oldId] : [];
    if (moving.length) {
      const keep = Array.isArray(tags[newId0]) ? tags[newId0] : [];
      delete tags[oldId];
      tags[newId0] = keep.concat(moving).slice(0, LIMITS.tagsPerFile);
    } else {
      delete tags[oldId];
    }
    task.tags = cleanTagMap(tags, tagKeysFor(task));

    /* 표시(그림·글자)도 새 id로 옮긴다. */
    const anns = (task.annotations && typeof task.annotations === 'object' && !Array.isArray(task.annotations)) ? task.annotations : {};
    const movingAnns = Array.isArray(anns[oldId]) ? anns[oldId] : [];
    if (movingAnns.length) {
      const keepA = Array.isArray(anns[newId0]) ? anns[newId0] : [];
      delete anns[oldId];
      anns[newId0] = keepA.concat(movingAnns).slice(0, LIMITS.annotationsPerFile);
    } else {
      delete anns[oldId];
    }
    task.annotations = cleanAnnotationMap(anns, tagKeysFor(task));

    site.sample = false;
    site.updatedAt = nowIso();
    await writeDoc(doc);
    await pruneFiles(beforeFiles, doc);
    const out = publicDoc(doc, pin, true, null);
    out.fileId = newId0;
    out.oldFileId = oldId;
    return send(res, 200, out);
  }

  if (action === 'delete-photo-tag') {
    const fileId0 = cleanPhotoId(body.fileId);
    const tagId = cleanId(body.tagId);
    let out = null;
    let removedAny = false;
    for (let attempt = 0; attempt < 2; attempt++) {
      const docNow = await readDoc();
      const site = findSite(docNow, cleanId(body.siteId));
      if (!site) return send(res, 404, { ok: false, error: '현장을 찾지 못했습니다.' });
      const task = (site.tasks || []).find((t) => t.id === cleanId(body.taskId)) || null;
      if (!task) return send(res, 404, { ok: false, error: '공정을 찾지 못했습니다.' });
      const cur = (task.tags && Array.isArray(task.tags[fileId0])) ? task.tags[fileId0] : [];
      const next = cur.filter((t) => t.id !== tagId);
      if (next.length !== cur.length) {
        removedAny = true;
        if (next.length) task.tags[fileId0] = next;
        else delete task.tags[fileId0];
        site.updatedAt = nowIso();
        await writeDoc(docNow);
        await sleep(150);
      }
      const check = await readDoc();
      const ct = ((findSite(check, cleanId(body.siteId)) || {}).tasks || []).find((t) => t.id === cleanId(body.taskId)) || null;
      const now = (ct && ct.tags && Array.isArray(ct.tags[fileId0])) ? ct.tags[fileId0] : [];
      out = { doc: check, tags: now, gone: !now.some((t) => t.id === tagId) };
      if (out.gone) break;
    }
    if (!out || !removedAny || !out.gone) return send(res, 404, { ok: false, error: '태그를 찾지 못했습니다.' });
    const body2 = publicDoc(out.doc, pin, true, null);
    body2.fileId = fileId0;
    body2.tags = out.tags;
    return send(res, 200, body2);
  }

  if (action === 'set-tag-status') {
    const siteId = cleanId(body.siteId);
    const taskId = cleanId(body.taskId);
    const fileId0 = cleanPhotoId(body.fileId);
    const tagId = cleanId(body.tagId);
    if (TAG_STATUS.indexOf(body.status) < 0) {
      return send(res, 400, { ok: false, error: '처리 상태가 올바르지 않습니다.' });
    }
    if (!tagId || !fileId0 || !siteId || !taskId) {
      return send(res, 400, { ok: false, error: '요청 정보가 올바르지 않습니다.' });
    }
    const result = await setTagStatusInState(siteId, taskId, fileId0, tagId, body.status);
    if (result.status !== 200) return send(res, result.status, { ok: false, error: result.error });
    const out = publicDoc(result.doc, pin, true, null);
    out.fileId = fileId0;
    out.tags = result.tags || [];
    out.tag = result.tag || null;
    return send(res, 200, out);
  }

  if (action === 'delete-site') {
    const id = cleanId(body.id);
    const before = doc.sites.length;
    doc.sites = doc.sites.filter((s) => s.id !== id);
    if (doc.sites.length === before) return send(res, 404, { ok: false, error: '현장을 찾지 못했습니다.' });
    await writeDoc(doc);
    /* 현장을 지우면 그 현장에 달린 사진·계약서·작업지시서 파일도 저장소에서 전부 지운다(용량 회수). */
    const purge = await pruneFiles(beforeFiles, doc);
    const out = publicDoc(doc, pin, true, null);
    out.purge = purge;
    return send(res, 200, out);
  }

  /* 현장 순서 변경 — siteIds 순서대로 doc.sites 를 다시 세운다.
     목록에 없는 현장은 뒤에 원래 순서대로 남기고, 없는 id 는 무시한다. */
  if (action === 'reorder-sites') {
    const ids = Array.isArray(body.siteIds) ? body.siteIds.slice(0, LIMITS.sites * 2) : [];
    if (!ids.length) return send(res, 400, { ok: false, error: '바꿀 현장 순서를 보내 주세요.' });
    const byId = new Map(doc.sites.map((s) => [s.id, s]));
    const next = [];
    const used = new Set();
    for (const raw of ids) {
      const id = cleanId(raw);
      if (!id || used.has(id)) continue;
      const site = byId.get(id);
      if (!site) continue;
      used.add(id);
      next.push(site);
    }
    if (!next.length) return send(res, 400, { ok: false, error: '현장을 찾지 못했습니다.' });
    for (const site of doc.sites) if (!used.has(site.id)) next.push(site);
    /* 순서가 그대로면 저장하지 않는다(불필요한 rev 증가 방지). */
    const same = next.length === doc.sites.length && next.every((s, i) => s.id === doc.sites[i].id);
    if (!same) {
      doc.sites = next;
      await writeDoc(doc);
      await pruneFiles(beforeFiles, doc);
    }
    const out = publicDoc(doc, pin, true, null);
    out.reordered = !same;
    return send(res, 200, out);
  }

  if (action === 'save-tasks') {
    const site = findSite(doc, cleanId(body.siteId));
    if (!site) return send(res, 404, { ok: false, error: '현장을 찾지 못했습니다.' });
    const listArr = Array.isArray(body.tasks) ? body.tasks.slice(0, LIMITS.tasks) : [];
    const tasks = [];
    for (let i = 0; i < listArr.length; i++) {
      const t = cleanTask(listArr[i], i, true);
      if (t) tasks.push(t);
    }
    /* 표시(주석)는 전용 액션(add/delete-photo-annotation)으로만 바뀐다 —
       공정 편집 저장이 실수로 덮어쓰지 않게 기존 값을 그대로 되살린다. */
    const prevAnn = new Map((site.tasks || []).map((t) => [t.id, t.annotations || {}]));
    for (const t of tasks) t.annotations = prevAnn.get(t.id) || {};
    /* 푸시 판단용 — 저장 전 공정 목록(사진이 늘었는지·상태가 바뀌었는지 비교). */
    const prevTasks = (site.tasks || []).map((t) => ({ id: t.id, name: t.name, photos: Array.isArray(t.photos) ? t.photos.slice() : [], done: t.done === true }));
    site.tasks = tasks;
    site.sample = false;
    site.updatedAt = nowIso();
    await writeDoc(doc);
    await pruneFiles(beforeFiles, doc);

    /* 고객에게 — 마감사진이 새로 붙은 공정, 완료/진행중으로 바뀐 공정만(바뀐 게 없으면 조용히). */
    const prevById = new Map(prevTasks.map((t) => [t.id, t]));
    const photoNames = [];
    const doneBodies = [];
    for (const t of tasks) {
      const old = prevById.get(t.id);
      if (!old) continue;
      const oldPhotos = old.photos || [];
      const newPhotos = Array.isArray(t.photos) ? t.photos : [];
      if (newPhotos.some((p) => oldPhotos.indexOf(p) < 0)) photoNames.push(t.name);
      if (old.done !== (t.done === true)) doneBodies.push(t.name + ' · ' + (t.done === true ? '완료' : '진행중'));
    }
    if (photoNames.length || doneBodies.length) {
      const stSite = pushSiteOf(doc, site.id) || { id: site.id, name: site.name, clientKey: site.clientKey || '' };
      const stName = pushSiteName(stSite);
      if (photoNames.length) {
        const label = photoNames.length > 1
          ? photoNames[0] + ' 외 ' + (photoNames.length - 1) + '개 공정'
          : photoNames[0];
        await notifySite({
          site: stSite,
          roles: ['client'],
          title: '[' + stName + '] 마감사진 업데이트',
          body: label + ' 사진이 등록되었어요',
          tag: 'photo-client-' + stSite.id
        });
      }
      for (const line of doneBodies.slice(0, 3)) {
        await notifySite({
          site: stSite,
          roles: ['client'],
          title: '[' + stName + '] 공정 진행 알림',
          body: line,
          tag: 'task-' + stSite.id
        });
      }
    }
    return send(res, 200, publicDoc(doc, pin, true, null));
  }

  if (action === 'toggle-task') {
    const site = findSite(doc, cleanId(body.siteId));
    if (!site) return send(res, 404, { ok: false, error: '현장을 찾지 못했습니다.' });
    const taskId = cleanId(body.taskId);
    const found = (site.tasks || []).find((t) => t.id === taskId) || null;
    if (!found) return send(res, 404, { ok: false, error: '공정을 찾지 못했습니다.' });
    const wasDone = found.done === true;
    const done = body.done === undefined ? !found.done : body.done === true;
    const taskName = found.name;
    found.done = done;
    found.doneAt = done ? nowIso() : null;
    site.sample = false;
    site.updatedAt = nowIso();
    await writeDoc(doc);
    /* 상태가 실제로 바뀐 경우에만 고객에게 — 같은 값으로 다시 눌러도 조용히. */
    if (wasDone !== done) {
      const tgSite = pushSiteOf(doc, site.id) || { id: site.id, name: site.name, clientKey: site.clientKey || '' };
      await notifySite({
        site: tgSite,
        roles: ['client'],
        title: '[' + pushSiteName(tgSite) + '] 공정 진행 알림',
        body: taskName + ' · ' + (done ? '완료' : '진행중'),
        tag: 'task-' + tgSite.id
      });
    }
    return send(res, 200, publicDoc(doc, pin, true, null));
  }

  return send(res, 400, { ok: false, error: '알 수 없는 요청입니다.' });
}

/*
 * 핸들러 바깥에서 동시 수정 충돌을 409 로 바꿔 준다.
 * (여러 관리자가 같은 순간에 저장해 재시도까지 실패한 경우 — 화면은 새로고침 후 다시 보내면 된다.)
 */
export default async function handler(req, res) {
  try {
    return await handle(req, res);
  } catch (e) {
    if (res.headersSent) {
      try { res.end(); } catch (err) {}
      return;
    }
    if (isConflict(e)) {
      return send(res, 409, { ok: false, code: 'conflict', error: e.message });
    }
    return send(res, 500, { ok: false, error: '저장 중 오류가 발생했습니다: ' + (e && e.message ? e.message : 'unknown') });
  }
}
