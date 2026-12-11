// v41.5 — 견적서 추가·변경 페이지 제거 (사용자 지시)
//   ① 화면: 편집 화면 탭에 추가·변경(changes)이 없고, est-ch-* 편집 UI·확정 버튼이 코드에 남지 않는다.
//   ② 데이터·계산 유지: changes가 있는 견적서를 열어도 오류 없이 품목 탭으로 열리고,
//      승인된 추가견적 금액이 최종 합계(estCalc.finalTotal)와 고객용 문서 표시에 그대로 반영된다.
//   ③ 저장 유지: 서버 저장 라운드트립에서 changes 배열이 지워지지 않는다(화면에서만 사라진다).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { startApp } from './helpers/app-server.mjs';

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const est = read('public/js/app-estimate.js');
const plain = (o) => JSON.parse(JSON.stringify(o));

const fn = (src, name) => {
  const i = src.indexOf('function ' + name + '(');
  assert.ok(i >= 0, name + ' 함수가 없습니다');
  const j = src.indexOf('\nfunction ', i + 1);
  return src.slice(i, j < 0 ? src.length : j);
};

/* ---------------- ① 화면에서 사라진 것 ---------------- */

test('화면 — 편집 화면 탭은 품목·집계·고객용만 남는다', () => {
  const head = fn(est, 'estEditorHTML');
  assert.match(head, /\['items', '품목'/, '품목 탭');
  assert.match(head, /\['sum', '집계'/, '집계 탭');
  assert.match(head, /\['doc', '고객용'/, '고객용 탭');
  assert.ok(!head.includes("'changes'"), '추가·변경 탭 항목이 없어야 합니다');
  assert.ok(!head.includes('변경·추가'), '추가·변경 탭 라벨이 없어야 합니다');
});

test('화면 — 추가·변경 편집 UI와 전용 동작이 코드에 남지 않는다', () => {
  assert.ok(!est.includes('data-act="est-ch-'), 'est-ch-* 버튼이 없어야 합니다');
  assert.ok(!est.includes('est-ch-confirm'), '하단 바 추가견적 확정 버튼이 없어야 합니다');
  assert.ok(!est.includes('function estChangesHTML'), '추가·변경 페이지 렌더 함수가 없어야 합니다');
  assert.ok(!est.includes('function estChgBbarHTML'), '추가·변경 전용 하단 바가 없어야 합니다');
  assert.ok(!est.includes('function estChangeSummaryHTML'), '추가·변경 탭 전용 요약 카드가 없어야 합니다');
  assert.ok(!est.includes("case 'est-ch-"), 'est-ch-* 동작 처리가 없어야 합니다');
});

/* ---------------- ② 데이터·계산 유지 ---------------- */

function loadEditor() {
  const db = JSON.parse(read('public/data/estimate-db.json'));
  const sample = {
    id: 'est_ch1', siteName: '변경 데이터 현장', pyeong: '34평', quoteDate: '2026-12-01',
    items: [{ id: 'e001', trade: '설계', name: '설계·도면', unit: '평', qty: 34, sale: 60000, cost: 12000 }],
    changes: [
      { id: 'c1', kind: '추가', name: '확정 추가', qty: 1, sale: 100000, status: '승인', inc: true },
      { id: 'c2', kind: '변경', name: '대기 변경', qty: 2, sale: 50000, status: '요청', inc: true },
      { id: 'c3', kind: '삭제', name: '반려 삭제', qty: 1, sale: 30000, status: '반려', inc: true },
      { id: 'c4', kind: '추가', name: '합계 제외 승인', qty: 1, sale: 70000, status: '승인', inc: false }
    ]
  };
  const ctx = {
    state: { estimates: [plain(sample)] },
    esc: (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;'),
    document: {
      readyState: 'complete',
      addEventListener() {},
      getElementById: () => null,
      querySelector: () => null,
      querySelectorAll: () => [],
      body: { classList: { add() {}, remove() {} } },
      activeElement: null
    },
    setTimeout, clearTimeout,
    toast() {},
    apiPost: () => Promise.resolve({})
  };
  ctx.window = { scrollTo() {}, addEventListener() {}, document: ctx.document };
  ctx.renderView = () => { ctx.__rendered = true; };
  vm.createContext(ctx);
  vm.runInContext(est, ctx);
  ctx.EST.db = db;
  return ctx;
}

test('열기 — changes가 있는 견적서도 오류 없이 품목 탭으로 열린다', () => {
  const ctx = loadEditor();
  ctx.estOpenEditor('est_ch1');
  assert.equal(ctx.EST.view, 'edit');
  assert.equal(ctx.EST.tab, 'items', '기본은 품목 탭이어야 합니다');
  assert.equal(ctx.EST.draft.changes.length, 4, '저장된 changes 데이터는 열어도 그대로 있어야 합니다');
  const html = ctx.estEditorHTML();
  assert.ok(html.includes('data-tab="items"'));
  assert.ok(!html.includes('data-tab="changes"'), '그려진 화면에도 추가·변경 탭이 없어야 합니다');
  assert.ok(!html.includes('est-ch-'), '그려진 화면에 추가·변경 편집 UI가 없어야 합니다');
});

test('계산 — 승인된 추가견적만 최종 합계에 반영되는 기존 계산이 유지된다', () => {
  const ctx = loadEditor();
  ctx.estOpenEditor('est_ch1');
  const c = ctx.estCalc(ctx.EST.draft);
  assert.equal(c.change.sum, 100000, '승인분(inc 제외·반려 제외)만 승인 합계에 들어갑니다');
  assert.equal(c.change.wait, 100000, '요청 중인 줄은 대기 금액으로만 셉니다');
  assert.equal(c.finalTotal, c.total + 110000, '최종 합계 = 당초 총액 + 승인분(VAT 포함)');
  /* 고객용 문서 표시도 유지 — 승인 변경공사·최종 계약금액 줄 */
  const doc = ctx.estDocHTML(ctx.EST.draft);
  assert.ok(doc.html.includes('승인 변경공사'), '고객용 문서에 승인 변경공사 표시가 남아야 합니다');
  assert.ok(doc.html.includes('최종 계약금액'), '고객용 문서에 최종 계약금액 표시가 남아야 합니다');
});

/* ---------------- ③ 저장 유지 ---------------- */

test('서버 — changes가 있는 견적서를 저장해도 배열이 유지된다', async () => {
  const app = await startApp({ env: { EDIT_PIN: '7015' } });
  const call = async (body, token) => {
    const r = await fetch(app.url + '/api/schedule', { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, token ? { Authorization: 'Bearer ' + token } : {}), body: JSON.stringify(body) });
    return r.json();
  };
  try {
    const token = (await call({ action: 'login', pin: '7015' })).token;
    const saved = await call({
      action: 'save-estimate',
      estimate: {
        id: 'est_chkeep', siteName: '변경 유지 현장', pyeong: '34평',
        items: [],
        changes: [
          { id: 'k1', content: '확정된 추가', kind: '추가', status: '승인', amount: 110000, date: '2026-12-05' },
          { id: 'k2', content: '요청 중인 변경', kind: '변경', status: '요청', amount: 50000, date: '2026-12-06' }
        ]
      }
    }, token);
    const e = saved.estimate;
    assert.equal(e.changes.length, 2, 'changes가 저장 뒤에도 지워지지 않아야 합니다');
    assert.equal(e.changes[0].status, '승인');
    assert.equal(e.changes[0].amount, 110000);
    assert.equal(e.changes[1].status, '요청');
  } finally { await app.close(); }
});
