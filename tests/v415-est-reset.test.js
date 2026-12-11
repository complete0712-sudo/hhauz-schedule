// v41.5 — 견적서 초기화 버튼 + 진입 시 현장선택 팝업
//   ① 화면: 편집 화면 머리에 초기화 버튼(data-act="est-reset")이 실리고, 누르면 estReset으로 이어진다.
//   ② 동작: 초기화하면 items·calc가 비고 qa가 빈 상태로 돌아가며, 현장 정보(siteName·평형·id)는 남는다.
//   ③ 추가견적: 결정이 끝난 줄(승인·완료·반려·확정 시각)은 남고, 요청 중인 줄만 지워진다. 서버 저장 뒤에도 같다.
//   ④ 진입: 견적 화면에 들어오면 현장선택 팝업이 뜨는 구조이고, 현장을 고르면 그 현장 견적서를 열거나
//      (없으면) 현장 정보가 채워진 새 견적서를 만든다. 전체 견적서 목록으로 가는 우회 선택지도 있다.
//   ⑤ v41.6: 팝업은 앱의 기존 현장 선택 창과 같은 spk 틀(가운데 모달·spkCardHTML 행)을 쓰고,
//      전용 .esp- 마크업·스타일은 없다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { startApp } from './helpers/app-server.mjs';

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const est = read('public/js/app-estimate.js');
const core = read('public/js/app-core.js');
const estCss = read('public/css/estimate.css');
const events = read('public/js/app-events.js');
const plain = (o) => JSON.parse(JSON.stringify(o));

const fn = (src, name) => {
  const i = src.indexOf('function ' + name + '(');
  assert.ok(i >= 0, name + ' 함수가 없습니다');
  const j = src.indexOf('\nfunction ', i + 1);
  return src.slice(i, j < 0 ? src.length : j);
};
const vr = (src, name) => {
  const i = src.indexOf('var ' + name + ' =');
  assert.ok(i >= 0, name + ' 변수가 없습니다');
  const j = src.indexOf("';", i);
  assert.ok(j >= 0, name + ' 변수 끝을 찾지 못했습니다');
  return src.slice(i, j + 2);
};
/* app-core.js 는 들여쓰기된 블록 안에 함수가 있어 경계를 들여쓰기 포함으로 찾는다 */
const fnCore = (src, name) => {
  const i = src.indexOf('function ' + name + '(');
  assert.ok(i >= 0, name + ' 함수가 없습니다');
  const rest = src.slice(i + 1);
  const m = rest.search(/\n\s*function [A-Za-z_$]/);
  return m < 0 ? src.slice(i) : src.slice(i, i + 1 + m);
};

/* ---------------- 초기화 ---------------- */

test('화면 — 편집 화면 머리에 초기화 버튼이 실린다', () => {
  const head = fn(est, 'estEditorHTML');
  assert.match(head, /data-act="est-reset"/, '초기화 버튼이 있어야 합니다');
  assert.match(head, /<span>초기화<\/span>/, '글자 라벨이 보여야 합니다');
  assert.match(est, /case 'est-reset': estReset\(\);/, '버튼 동작이 estReset으로 이어져야 합니다');
});

function loadReset() {
  const ctx = {
    EST: {
      draft: null, add: { x: 1 }, menu: 'm', chgAdd: { y: 1 }, chgPick: true, chgMenu: 'c',
      open: { a: true }, selOnly: true, qaOpen: true, q: '검색어', space: '욕실', dirty: true
    },
    EC: { open: { win: true }, undo: { '창호': [{ id: 'old-line' }] } },
    hhConfirm(msg, cb, ok, cancel) { ctx.confirm = { msg, ok, cancel }; cb(); },
    estSave() { ctx.saved = plain(ctx.EST.draft); ctx.EST.dirty = false; return Promise.resolve(); },
    renderView() { ctx.rendered = true; },
    toast(m) { ctx.toastMsg = m; }
  };
  vm.createContext(ctx);
  vm.runInContext(fn(est, 'estReset'), ctx);
  return ctx;
}

test('동작 — 품목·계산기는 비우고 현장 정보는 남긴다', async () => {
  const ctx = loadReset();
  ctx.EST.draft = {
    id: 'est_t1', siteName: '래미안 101동 202호', pyeong: '34평', clientName: '김고객',
    quoteDate: '2026-12-01', createdAt: '2026-12-01T00:00:00.000Z',
    items: [
      { id: 'e147', trade: '창호', qty: 3 },
      { id: 'x1', trade: '목공', qty: 1, calc: 'win', calcWhy: '창호 계산기' }
    ],
    calc: { win: { brand: 'LX', rows: [{ place: '거실 발코니' }] }, f: { demo: { a: 1 } } },
    qa: { area: 89, rooms: 3, baths: 2, off: true },
    changes: []
  };
  ctx.estReset();
  await new Promise((r) => setTimeout(r, 0));
  const e = ctx.EST.draft;
  assert.deepEqual(plain(e.items), [], '품목이 전부 비어야 합니다');
  assert.equal('calc' in e, false, '계산기 입력이 지워져야 합니다');
  assert.deepEqual(plain(e.qa), {}, 'qa는 새 견적서와 같은 빈 상태여야 합니다(사용자 입력·정지 해제)');
  assert.equal(e.siteName, '래미안 101동 202호', '현장명은 유지');
  assert.equal(e.pyeong, '34평', '평형은 유지');
  assert.equal(e.clientName, '김고객', '기본정보는 유지');
  assert.equal(e.id, 'est_t1', '식별자는 유지');
  assert.equal(e.createdAt, '2026-12-01T00:00:00.000Z', '생성 이력은 유지');
  /* 확인 창 문구·버튼 */
  assert.equal(ctx.confirm.ok, '초기화');
  assert.match(ctx.confirm.msg, /현장 정보는 그대로 유지/);
  assert.match(ctx.confirm.msg, /되돌릴 수 없습니다/);
  /* 저장·다시 그리기·토스트 */
  assert.deepEqual(ctx.saved.items, [], '저장되는 값도 비어 있어야 합니다');
  assert.equal('calc' in ctx.saved, false);
  assert.equal(ctx.rendered, true, '편집 화면을 다시 그려야 합니다');
  assert.equal(ctx.toastMsg, '초기화했어요');
  /* 편집 상태와 계산기 되돌리기 스냅샷까지 정리 */
  assert.equal(ctx.EST.add, null);
  assert.equal(ctx.EST.chgPick, false);
  assert.equal(ctx.EST.chgMenu, '');
  assert.deepEqual(plain(ctx.EC.undo), {}, '계산기 되돌리기 스냅샷이 옛 줄을 되살리면 안 됩니다');
});

test('추가견적 — 결정이 끝난 줄은 남고 요청 중인 줄만 지워진다', async () => {
  const ctx = loadReset();
  ctx.EST.draft = {
    id: 'est_t2', siteName: '현장', items: [{ id: 'e1' }], calc: { win: {} }, qa: { off: true },
    changes: [
      { id: 'c1', status: '요청', content: '아직 요청만' },
      { id: 'c2', status: '승인', content: '확정됨' },
      { id: 'c3', status: '완료', content: '끝남' },
      { id: 'c4', status: '반려', content: '안 하기로 결정' },
      { id: 'c5', status: '요청', confirmedAt: '2026-12-05T00:00:00.000Z', content: '확정 시각 있음' },
      { id: 'c6', content: '상태 없음' }
    ]
  };
  ctx.estReset();
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(plain(ctx.EST.draft.changes).map((c) => c.id), ['c2', 'c3', 'c4', 'c5'],
    '승인·완료·반려·확정 시각이 있는 줄만 남아야 합니다');
});

test('서버 — 초기화된 견적서를 저장하면 빈 품목·빈 qa로 남고 확정 추가견적이 유지된다', async () => {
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
        id: 'est_reset1', siteName: '초기화 현장', pyeong: '34평',
        items: [], qa: {},
        changes: [{ id: 'ch1', content: '확정된 추가', status: '승인', kind: '추가' }]
      }
    }, token);
    const e = saved.estimate;
    assert.deepEqual(e.items, []);
    assert.deepEqual(e.qa, {});
    assert.equal(e.calc, undefined, '계산기 입력이 없으면 서버에도 생기지 않는다');
    assert.equal(e.siteName, '초기화 현장');
    assert.equal(e.changes.length, 1);
    assert.equal(e.changes[0].status, '승인', '확정된 추가견적이 저장 뒤에도 남는다');
  } finally { await app.close(); }
});

/* ---------------- 진입 시 현장선택 팝업 ---------------- */

test('진입 구조 — 목록을 그리면 현장선택 팝업이 뜨고, 탭에 새로 들어올 때 다시 준비된다', () => {
  const view = fn(est, 'renderEstimateView');
  assert.match(view, /if \(EST\.siteGate\) estSitePickOpen\(\);/, '목록 렌더 뒤에 팝업을 띄워야 합니다');
  assert.match(events, /nextTab === 'estimate' && typeof estSiteGateReset === 'function'/,
    '견적 탭에 새로 들어올 때 게이트를 되돌려야 합니다');
  const open = fn(est, 'estSitePickOpen');
  assert.match(open, /act: 'est-site-pick'/, '현장 행이 있어야 합니다');
  assert.match(open, /data-act="est-site-all"/, '닫기·우회 동작이 있어야 합니다');
  assert.match(open, /전체 견적서 목록 보기/, '전체 목록 우회 선택지가 있어야 합니다');
  assert.match(est, /case 'est-site-pick':/, '현장 선택 동작이 있어야 합니다');
  assert.match(est, /case 'est-site-all':/, '전체 목록 동작이 있어야 합니다');
});

/* v41.6 — 팝업 디자인·위치는 앱의 기존 현장 선택 창(spk)과 동일해야 한다 */
test('진입 구조 — 팝업은 기존 현장 선택 창과 같은 spk 틀(가운데 모달)을 쓴다', () => {
  const open = fn(est, 'estSitePickOpen');
  assert.match(open, /overlay spk-ov/, '오버레이가 가운데 정렬 spk-ov 여야 합니다');
  assert.match(open, /spk-modal/, '가운데 모달 spk-modal 이어야 합니다');
  assert.match(open, /spk-head/, '머리 spk-head 가 있어야 합니다');
  assert.match(open, /spk-sub2/, '부제 spk-sub2 가 있어야 합니다');
  assert.match(open, /견적서 · 작업할 현장을 선택해 주세요\./, '부제는 기존 창 문구 형식을 따라야 합니다');
  assert.match(open, /spk-grid/, '본문 spk-grid 가 있어야 합니다');
  assert.match(open, /spkCardHTML\(/, '현장 행은 기존 창의 spkCardHTML로 그려야 합니다');
  assert.match(open, /spk-foot/, '하단 spk-foot 이 있어야 합니다');
  assert.match(open, /data-act="est-site-close"/, '닫기 버튼이 있어야 합니다');
  assert.match(est, /case 'est-site-close':/, '닫기 동작이 있어야 합니다');
  assert.doesNotMatch(open, /esp-|class="sheet|sh-head|sh-body/, '전용 시트 마크업이 남아 있으면 안 됩니다');
  assert.doesNotMatch(estCss, /\.esp-/, '전용 .esp- 스타일이 남아 있으면 안 됩니다');
});

function loadPick() {
  const el = { id: '', className: '', hidden: true, innerHTML: '', addEventListener() {} };
  const ctx = {
    state: {
      sites: [
        { id: 's1', name: '래미안 101동 202호', pyeong: '34평', address: '서울' },
        { id: 's2', name: '자이 3단지', unit: '105동 802호' }
      ],
      estimates: [
        { id: 'est_a', siteName: '래미안 101동 202호', updatedAt: '2026-12-01T00:00:00.000Z' },
        { id: 'est_b', siteName: '래미안 101동 202호', updatedAt: '2026-12-09T00:00:00.000Z' },
        { id: 'est_c', siteName: '다른 현장', updatedAt: '2026-12-10T00:00:00.000Z' }
      ]
    },
    esc: (s) => String(s == null ? '' : s),
    document: {
      getElementById: () => null,
      createElement: () => el,
      body: { appendChild() {} }
    }
  };
  ctx.__el = el;
  vm.createContext(ctx);
  /* v41.6 — 현장 행은 app-core 의 spkCardHTML(기존 현장 선택 창과 같은 함수)로 그린다 */
  vm.runInContext(
    vr(core, 'SPK_BLD_ICON') + '\n' + vr(core, 'SPK_CAL_ICON') + '\n'
    + fnCore(core, 'spkDateText') + '\n' + fnCore(core, 'spkPeriodText') + '\n' + fnCore(core, 'spkCardHTML') + '\n'
    + fn(est, 'estForSite') + '\n' + fn(est, 'estSitePickOpen'), ctx);
  return ctx;
}

test('진입 동작 — 팝업에 현장 목록·견적서 있음 표시·전체 목록 우회가 실린다', () => {
  const ctx = loadPick();
  ctx.estSitePickOpen();
  const html = ctx.__el.innerHTML;
  assert.match(html, /래미안 101동 202호/);
  assert.match(html, /자이 3단지/);
  assert.match(html, /견적서 있음/, '이미 견적서가 있는 현장 표시');
  assert.match(html, /새 견적서/, '견적서가 없는 현장 표시');
  assert.match(html, /전체 견적서 목록 보기/);
  assert.equal(ctx.__el.hidden, false, '팝업이 열려야 합니다');
  /* v41.6 — 그려진 팝업도 spk 틀이고 전용 마크업이 없어야 한다 */
  assert.match(html, /spk-modal/, 'spk 모달로 그려져야 합니다');
  assert.match(html, /spk-head/, 'spk 머리가 있어야 합니다');
  assert.match(html, /spk-grid/, 'spk 본문이 있어야 합니다');
  assert.match(html, /spk-row/, '현장 행이 spk 행이어야 합니다');
  assert.match(html, /spk-foot/, 'spk 하단이 있어야 합니다');
  assert.doesNotMatch(html, /esp-|class="sheet/, '전용 마크업이 그려지면 안 됩니다');
  assert.equal(ctx.__el.className, 'overlay spk-ov', '오버레이가 가운데 정렬이어야 합니다');
});

test('진입 동작 — 현장 ↔ 견적서 연결은 현장명 일치, 여럿이면 가장 최근 것', () => {
  const ctx = loadPick();
  const found = ctx.estForSite(ctx.state.sites[0]);
  assert.equal(found.id, 'est_b', '가장 최근에 고친 견적서를 열어야 합니다');
  assert.equal(ctx.estForSite(ctx.state.sites[1]), null, '견적서가 없는 현장은 null');
  assert.equal(ctx.estForSite({ name: '  래미안 101동 202호 ' }).id, 'est_b', '앞뒤 공백은 무시');
});

test('진입 동작 — 새 견적서는 고른 현장 정보로 채워진다', () => {
  const opened = [];
  const ctx = {
    EST: { db: { company: { name: '하우즈(주)', ceo: '김강민', phone: '010-0000-0000' } } },
    state: { estimates: [] },
    currentSite: () => null,
    todayStr: () => '2026-12-11',
    estDayAdd: () => '2026-12-25',
    estOpenEditor: (id) => opened.push(id),
    estSave: () => {}
  };
  vm.createContext(ctx);
  vm.runInContext(fn(est, 'estNew'), ctx);
  ctx.estNew({ name: '자이 3단지', address: '경기', pyeong: '25평', clientName: '박고객', clientPhone: '010-1111-2222' });
  assert.equal(ctx.state.estimates.length, 1);
  const e = ctx.state.estimates[0];
  assert.equal(e.siteName, '자이 3단지');
  assert.equal(e.address, '경기');
  assert.equal(e.pyeong, '25평');
  assert.equal(e.clientName, '박고객');
  assert.deepEqual(plain(e.items), []);
  assert.deepEqual(plain(e.changes), []);
  assert.equal(opened[0], e.id, '만든 견적서 편집 화면으로 들어가야 합니다');
});
