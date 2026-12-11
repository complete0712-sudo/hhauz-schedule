// v41.4 — 대표님 지시: "수량산출계산기가 필요한 것들 찾아서 적용 · 수량산출기 기시성·사용성·편의성 개선 ·
//   견적서 공종별 세부 항목이 인터넷 보편적 견적서보다 너무 분리되어 있으면 병합/변경 (기시성이 떨어지면 하지 말 것)"
//   ① 항목 정리: 공종 27 → 22, 같은 일 두 줄 → 한 줄(금액 합 그대로), 중복 단위 품목 숨김, 옛 견적서 호환
//   ② 계산기 8개(철거·전기·목공·욕실·필름·도장·도배·마루): 34평 기본값이 대표님 34평 견적서 수량과 같다
//   ③ 공통 개선: 바뀌는 줄 미리보기 · 하나만 고르는 품목 바꿈 · 반영 · 되돌리기 · 상태
//   ④ 서버: 새 계산기 줄 표시와 입력값이 저장되고 이상한 값은 걸러진다
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { startApp } from './helpers/app-server.mjs';

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const est = read('public/js/app-estimate.js');
const plain = (o) => JSON.parse(JSON.stringify(o));
const estNum = (v) => { const n = Number(v); return isFinite(n) ? n : 0; };

/* app-estimate.js 의 정리 코드 + 34평 기본 표를 그대로 돌린다 */
function loadMerge() {
  const ctx = { estNum };
  const a = est.indexOf('var EST_TRADE_MERGE'), b = est.indexOf('/* ================= 계산 ================= */');
  const c = est.indexOf('var QA_EPY_RATIO'), d = est.indexOf('function qaGuideQty');
  assert.ok(a > 0 && b > a && c > 0 && d > c);
  vm.createContext(ctx);
  vm.runInContext(est.slice(a, b) + '\n' + est.slice(c, d), ctx);
  return ctx;
}
function mergedDb() {
  const m = loadMerge();
  const db = JSON.parse(read('public/data/estimate-db.json'));
  vm.runInContext('estDbMerge', m)(db);
  return { db, m };
}

test('항목 정리 — 공종 22개, 두 줄 → 한 줄(금액 합 그대로), 중복 숨김, 기본 73줄과 맞물림', () => {
  const { db, m } = mergedDb();
  const keys = db.trades.map((t) => t.key);
  assert.equal(keys.length, 22);
  for (const gone of ['실측', '운반', '준공', 'A/S', '실리콘']) assert.ok(!keys.includes(gone), gone + ' 공종이 남아 있습니다');
  assert.equal(db.trades.find((t) => t.key === '감리').name, '감리·준공·A/S');
  /* 모든 품목은 남은 공종 안에 있다 */
  for (const it of db.items) assert.ok(keys.includes(it.trade), it.id + ' 공종 ' + it.trade);
  const by = Object.fromEntries(db.items.map((x) => [x.id, x]));
  assert.equal(by.e540.sale, 514000); assert.equal(by.e540.cost, 257000); assert.equal(by.e540.unit, '개소');
  assert.equal(by.e541.sale, 241000); assert.equal(by.e541.cost, 120500);
  for (const id of ['e021', 'e037', 'e036', 'e051', 'e286', 'e164', 'e180']) assert.equal(by[id].hide, true, id + ' 는 목록에서 숨겨야 합니다');
  assert.equal(by.e281.sale, 90000); assert.match(by.e281.name, /청소건 포함/);
  assert.equal(by.e282.sale, 190000);
  assert.equal(by.e295.trade, '타일'); assert.equal(by.e296.trade, '타일');
  /* 합치지 않은 것(기시성): 인건비 등급 · 도기 등급 · 탄성코트 첫 곳/추가 */
  for (const id of ['e207', 'e208', 'e209', 'e268', 'e269', 'e311', 'e312', 'e530', 'e533']) assert.ok(!by[id].hide, id + ' 는 그대로 둬야 합니다');
  /* 34평 기본 73줄 — 모든 품목·공종이 정리된 목록에 보인다 */
  const T = vm.runInContext('QA_T34', m);
  for (const r of T) {
    if (r.id.startsWith('elmx')) continue;
    assert.ok(by[r.id] && !by[r.id].hide, r.id + ' 가 숨겨졌거나 없습니다');
    assert.equal(by[r.id].trade, r.trade, r.id + ' 공종이 표와 다릅니다');
  }
  /* 두 번 돌려도 같다 */
  const n = db.items.length;
  vm.runInContext('estDbMerge', m)(db);
  assert.equal(db.items.length, n);
});

test('옛 견적서 호환 — 합친 공종의 옛 줄은 새 공종으로 묶이고 금액은 그대로', () => {
  assert.match(est, /l\.trade = estTradeKey\(l\.trade\)/, '열 때 옛 공종 줄을 새 공종으로');
  assert.match(est, /var tk = estTradeKey\(line\.trade\)/, '집계도 새 공종으로');
  assert.match(est, /function estDbTrade\(key\)\{ key = estTradeKey\(key\)/);
  assert.match(est, /return it\.trade === key && !it\.hide;/, '숨긴 품목은 목록에 안 보인다');
  assert.match(est, /estDbMerge\(db\);\n\s+EST\.db = db;/, '단가DB 를 불러오자마자 정리');
});

/* 계산기 코드를 그대로 불러 34평 값으로 돌린다 */
function loadCalc() {
  const { db } = mergedDb();
  const area = 89, perim = area * 1.15, wall = perim * 2.3 * 0.85;
  const ctx = {
    console, document: { addEventListener() {}, querySelector() { return null; } },
    EST: { draft: { pyeong: '34평', items: [] }, db, open: {} },
    estDbItem: (id) => db.items.filter((x) => x.id === id)[0],
    estNum, estWon: (n) => Math.round(n).toLocaleString('ko-KR'),
    esc: (s) => String(s), toast() {}, renderView() {}, estQueueSave() {}, estRebuildItemsBody() { return true; },
    estIcon: () => '', estTradeName: (k) => k,
    estLineSupply: (l) => { const v = Math.round(estNum(l.qty) * estNum(l.sale)); return v ? Math.ceil(v / 1000) * 1000 : 0; },
    estClone: (o) => JSON.parse(JSON.stringify(o)),
    QA_TILE_BOX: { '300×300': [0.99, 11], '300×600': [1.44, 8], '600×600': [1.44, 4], '600×1200': [1.44, 2], '900×900': [1.62, 2], '1200×1200': [1.44, 1] },
    QA_GUIDE_PY: 34, qaWaste: (t, f) => f, qaUp: (n, s) => { s = s || 1; return Math.ceil(n / s - 1e-9) * s; },
    qaSyncSmps() {},
    qaBase: () => ({ py: 34, area, epy: area / 3.3058, rooms: 3, baths: 2, doors: 5, ceil: 2.3, perim, wall, ceilA: area, kitchenWall: 4, entryFloor: 2.5, ok: true })
  };
  vm.createContext(ctx);
  vm.runInContext(read('public/js/app-estcalc.js'), ctx);
  ctx.estLineFromDb = (it) => ({ id: it.id, trade: it.trade, name: it.name, unit: it.unit, qty: 1, sale: it.sale, cost: it.cost });
  return ctx;
}

test('계산기 8개 — 34평 기본값이 대표님 34평 견적서 수량과 같다', () => {
  const c = loadCalc();
  const T = Object.fromEntries(vm.runInContext('QA_T34', loadMerge()).map((r) => [r.id, r.q]));
  const keys = ['철거', '전기', '목공', '욕실', '필름', '도장', '도배', '마루'];
  assert.deepEqual(plain(vm.runInContext('EC_ORDER', c)).filter((k) => keys.includes(k)), keys);
  let checked = 0;
  for (const k of keys) {
    const out = plain(c.ecOutputs(k));
    assert.ok(out.length >= 3, k + ' 계산 결과가 없습니다');
    for (const r of out) {
      if (T[r.id] !== undefined && r.qty > 0) { assert.equal(r.qty, T[r.id], k + ' ' + r.id + ' 수량이 견적서와 다릅니다'); checked++; }
    }
  }
  assert.ok(checked >= 30, '견적서와 맞춰 본 줄이 ' + checked + '개뿐입니다');
  const q = (k, id) => plain(c.ecOutputs(k)).find((r) => r.id === id).qty;
  assert.equal(q('철거', 'e019'), 2, '34평 ÷ 17 = 1톤 2대');
  assert.equal(q('전기', 'e118'), 33, '거실10·주방6·방3×4·복도5');
  assert.equal(q('목공', 'e188'), 27, '64.8m ÷ 2.4 = 27본');
  assert.equal(q('도배', 'e378'), 7, '34평 ÷ 5 = 7품');
  assert.equal(q('마루', 'e351'), 29, '전용 26.9평 + 7% = 29평');
  assert.equal(q('도장', 'e312'), 2, '탄성코트 3곳 = 첫 곳 1 + 추가 2');
});

test('공통 — 미리보기 · 하나만 고르는 품목 바꿈 · 반영 · 되돌리기 · 상태', () => {
  const c = loadCalc();
  const d = c.EST.draft;
  d.items = [
    { id: 'e368', trade: '도배', name: '실크벽지 도배', unit: '평', qty: 34, sale: 80000, qa: 1 },
    { id: 'e378', trade: '도배', name: '도배 기술자', unit: '품', qty: 7, sale: 321000, qa: 1 },
    { id: 'e311', trade: '도장', name: '발코니 탄성코트 (1곳)', unit: '개소', qty: 1, sale: 410000 },
    { id: 'e312', trade: '도장', name: '발코니 탄성코트 (추가 1곳)', unit: '개소', qty: 2, sale: 162000 }
  ];
  /* 기본값이 견적과 같으면 바뀌는 줄 없이 `미반영`(계산기 표시만) */
  let st = c.ecStatus('도배');
  assert.equal(st.cls, 'todo');
  assert.equal(st.df.chg.length, 0);
  /* 합지로 바꾸면 실크 줄은 빠지고 합지 줄이 새로 들어온다 */
  c.ecFState('도배').type = 'e369';
  st = c.ecStatus('도배');
  const ops = Object.fromEntries(st.df.rows.map((r) => [r.id, r.op]));
  assert.equal(ops.e368, 'del'); assert.equal(ops.e369, 'add');
  c.ecApply('도배');
  let ids = d.items.map((l) => l.id);
  assert.ok(!ids.includes('e368') && ids.includes('e369'));
  const l369 = d.items.find((l) => l.id === 'e369');
  assert.equal(l369.qty, 34); assert.equal(l369.calc, 'paper'); assert.match(l369.calcWhy, /롤/);
  assert.equal(c.ecStatus('도배').cls, 'done');
  /* 되돌리기 — 반영 전 그대로 */
  c.ecUndo('도배');
  ids = d.items.map((l) => l.id);
  assert.ok(ids.includes('e368') && !ids.includes('e369'));
  assert.equal(d.items.find((l) => l.id === 'e378').calc, undefined);
  /* 탄성코트 1곳으로 줄이면 추가 줄은 빠진다 */
  c.ecFState('도장').balc = 1;
  c.ecApply('도장');
  assert.equal(d.items.find((l) => l.id === 'e312'), undefined);
  assert.equal(d.items.find((l) => l.id === 'e311').qty, 1);
  /* 계산기가 만든 줄이 아니고 own 도 아닌 줄(0 수량)은 건드리지 않는다 */
  d.items.push({ id: 'e328', trade: '필름', name: '방문 필름', unit: '짝', qty: 4, sale: 100000 });
  c.ecApply('필름');
  assert.equal(d.items.find((l) => l.id === 'e328').qty, 4, '직접 넣은 방문 필름은 그대로');
});

test('화면 · 서버 — 계산기가 모든 공종 칸에, 바로가기 줄, 새 계산기 저장', async () => {
  assert.match(est, /\(typeof estCalcHTML === 'function' \? estCalcHTML\(key\) : ''\)/);
  assert.match(est, /ecNavHTML\(\)/);
  assert.match(est, /if \(l\.calc\) return;\s+\/\* v41\.4/, '방·욕실 수 변경이 계산기 줄을 덮지 않는다');
  const app = await startApp({ env: { EDIT_PIN: '7015' } });
  const call = async (body, token) => {
    const r = await fetch(app.url + '/api/schedule', { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, token ? { Authorization: 'Bearer ' + token } : {}), body: JSON.stringify(body) });
    return r.json();
  };
  try {
    const token = (await call({ action: 'login', pin: '7015' })).token;
    const saved = await call({ action: 'save-estimate', estimate: {
      id: 'est_c86', siteName: 'c86', pyeong: '34평',
      calc: { f: { demo: { scope: 'all', py: 34, baths: 2, bad_key: 1, closet: 1e9 }, paper: { type: 'e369'.repeat(10) }, evil: { a: 1 } } },
      items: [
        { id: 'e540', trade: '철거', name: '욕실 철거', unit: '개소', qty: 2, sale: 514000, cost: 257000, calc: 'demo', calcWhy: '철거 · 욕실 2곳' },
        { id: 'e454', trade: '실리콘', name: '실리콘 마감', unit: '평', qty: 34, sale: 10000, cost: 8000, calc: 'zzz' }
      ]
    } }, token);
    const e = saved.estimate;
    assert.deepEqual(e.calc.f.demo, { scope: 'all', py: 34, baths: 2, closet: 100000 });
    assert.equal(e.calc.f.paper.type.length, 20);
    assert.equal(e.calc.f.evil, undefined);
    assert.equal(e.items[0].calc, 'demo');
    assert.equal(e.items[1].calc, undefined);
    assert.equal(e.items[1].trade, '실리콘', '옛 공종 글자는 서버가 그대로 둔다(화면이 새 공종으로 묶는다)');
  } finally { await app.close(); }
});
