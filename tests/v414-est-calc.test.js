// v41.4 — 견적서 창호·타일 계산기
//   ① 서버: 계산기 입력(calc)·계산기로 채운 줄(calc·calcWhy)·물량 자동 `정지`(qa.off)가 저장 후에도 남는다. 이상한 값은 걸러진다.
//   ② 화면 코드: 계산기 파일이 페이지에 실리고, 견적 모듈과 이어져 있으며, 자동 물량이 계산기 줄을 덮어쓰지 않는다.
//   ③ 계산 규칙: 화면 코드를 그대로 불러 34평 기본값으로 숫자를 확인한다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { startApp } from './helpers/app-server.mjs';

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');

test('서버 — 계산기 값 · 계산기 줄 · 자동 물량 정지가 저장된다', async () => {
  const app = await startApp({ env: { EDIT_PIN: '7015' } });
  const call = async (body, token) => {
    const r = await fetch(app.url + '/api/schedule', { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, token ? { Authorization: 'Bearer ' + token } : {}), body: JSON.stringify(body) });
    return r.json();
  };
  try {
    const token = (await call({ action: 'login', pin: '7015' })).token;
    const est = {
      id: 'est_calc1', siteName: '계산기', pyeong: '34평',
      qa: { area: 89, off: true, junk: 'x' },
      calc: {
        win: { brand: 'LX', demo: 1, mortar: 0, lift: 1, screen: 1, rows: [
          { place: '거실 발코니', type: 'bdbl', w: 3600, h: 2300, n: 1 },
          { place: 'x'.repeat(80), type: 'evil', w: 999999, h: -5, n: 'a' }
        ] },
        tile: { labor: 'sqm', spaces: [
          { name: '거실욕실', kind: 'bath', w: 1.6, d: 2.2, h: 2.3, door: 1, tub: 1, wallT: '600×1200|국산', floorT: '600×600|국산' },
          { name: '현관', kind: 'floor', area: 2.5, floorT: '<script>' }
        ] },
        other: { bad: 1 }
      },
      items: [
        { id: 'e147', trade: '창호', name: '발코니 이중창 (LX하우시스)', unit: '㎡', qty: 8.28, sale: 406000, cost: 325000, calc: 'win', calcWhy: '창호 계산기 · 거실 발코니' },
        { id: 'e244', trade: '타일', name: '타일 기술자', unit: '품', qty: 6, sale: 435000, cost: 348000, calc: 'nope' }
      ]
    };
    const saved = await call({ action: 'save-estimate', estimate: est }, token);
    assert.equal(saved.ok !== false, true, JSON.stringify(saved).slice(0, 200));
    const e = saved.estimate;
    assert.equal(e.qa.off, true, '자동 물량 정지가 남는다');
    assert.equal(e.qa.junk, undefined);
    assert.equal(e.calc.win.brand, 'LX');
    assert.deepEqual(e.calc.win.rows[0], { place: '거실 발코니', type: 'bdbl', w: 3600, h: 2300, n: 1 });
    assert.equal(e.calc.win.rows[1].type, 'bdbl', '모르는 창 종류는 기본값');
    assert.equal(e.calc.win.rows[1].w, 20000, '가로는 20m 까지');
    assert.equal(e.calc.win.rows[1].h, 0);
    assert.equal(e.calc.win.rows[1].n, '');
    assert.equal(e.calc.win.rows[1].place.length, 30);
    assert.equal(e.calc.tile.labor, 'sqm');
    assert.equal(e.calc.tile.spaces[0].tub, 1);
    assert.equal(e.calc.tile.spaces[1].area, 2.5);
    assert.equal(e.calc.tile.spaces[1].floorT, undefined, '목록에 없는 타일 값은 버린다');
    assert.equal(e.calc.other, undefined);
    assert.equal(e.items[0].calc, 'win');
    assert.equal(e.items[0].calcWhy, '창호 계산기 · 거실 발코니');
    assert.equal(e.items[0].qty, 8.28);
    assert.equal(e.items[1].calc, undefined, 'win|tile 이 아니면 계산기 줄 표시 없음');
    /* 계산기를 안 쓴 견적서에는 calc 가 생기지 않는다 */
    const plain = await call({ action: 'save-estimate', estimate: { id: 'est_plain', siteName: 'p', items: [] } }, token);
    assert.equal(plain.estimate.calc, undefined);
  } finally { await app.close(); }
});

test('화면 코드 — 계산기 파일이 세 페이지에 실리고 견적 모듈과 이어져 있다', () => {
  for (const page of ['index.html', 'admin.html']) {
    const html = read('public/' + page);
    const a = html.indexOf('/js/app-estimate.js'), b = html.indexOf('/js/app-estcalc.js');
    assert.ok(a > 0 && b > a, page + ': app-estcalc.js 가 app-estimate.js 다음에 있어야 합니다');
  }
  const est = read('public/js/app-estimate.js');
  assert.match(est, /estCalcHTML\(key\)/, '창호·타일 공종 칸 맨 위에 계산기');
  assert.match(est, /act\.indexOf\('est-calc-'\) === 0/, '계산기 동작 연결');
  assert.match(est, /if \(line\.calc\) return null;/, '자동 물량 규칙이 계산기 줄을 건너뛴다');
  assert.match(est, /if \(l\.calc\) return;/, '「수량 다시 채우기」가 계산기 줄을 건너뛴다');
});

/* 화면 코드를 그대로 불러 계산만 돌린다(DOM 없이). */
function loadCalc() {
  const db = JSON.parse(read('public/data/estimate-db.json'));
  const ctx = {
    console, document: { addEventListener() {}, querySelector() { return null; } },
    EST: { draft: { pyeong: '34평', items: [] }, db, open: {} },
    estDbItem: (id) => db.items.filter((x) => x.id === id)[0],
    estNum: (v) => { const n = parseFloat(String(v == null ? '' : v).replace(/,/g, '')); return isFinite(n) ? n : 0; },
    estWon: (n) => Math.round(n).toLocaleString('ko-KR'),
    esc: (s) => String(s), toast() {}, renderView() {}, estQueueSave() {}, estRebuildItemsBody() { return true; },
    QA_TILE_BOX: { '300×300': [0.99, 11], '300×600': [1.44, 8], '600×600': [1.44, 4], '600×1200': [1.44, 2], '900×900': [1.62, 2], '1200×1200': [1.44, 1] },
    qaWaste: () => 0.08,
    qaBase: () => ({ py: 34, rooms: 3, baths: 2, kitchenWall: 4, entryFloor: 2.5 }),
    /* v41.4 — 공통 반영(미리보기·되돌리기)이 쓰는 견적 함수 */
    estLineSupply: (l) => { const v = Math.round((Number(l.qty) || 0) * (Number(l.sale) || 0)); return v ? Math.ceil(v / 1000) * 1000 : 0; },
    estClone: (o) => JSON.parse(JSON.stringify(o)),
    estIcon: () => '', qaUp: (n, s) => { s = s || 1; return Math.ceil(n / s - 1e-9) * s; }, QA_GUIDE_PY: 34
  };
  vm.createContext(ctx);
  vm.runInContext(read('public/js/app-estcalc.js'), ctx);
  ctx.estLineFromDb = (it) => ({ id: it.id, trade: it.trade, name: it.name, unit: it.unit, qty: 1, sale: it.sale, cost: it.cost });
  return ctx;
}

test('계산 — 34평 기본 창: 6개 · 26.97㎡ · 방충망 6짝', () => {
  const c = loadCalc();
  const st = vm.runInContext('var s=ecState(); s.win.rows=ecPresetWin(); ecWinCalc(s)', c);
  assert.equal(st.count, 6);
  assert.equal(st.area, 26.97);
  assert.equal(st.byId.e142, 18.75, '발코니 이중창 4개');
  assert.equal(st.byId.e141, 1.32);
  assert.equal(st.byId.e144, 6.9);
  assert.equal(st.extras.filter((x) => x.k === 'screen')[0].qty, 6);
  assert.equal(st.body, 8551380);
  /* 반영: 창호 줄이 계산값으로, 기존 가이드 27㎡ 줄은 바뀐다 */
  c.EST.draft.items = [{ id: 'e141', trade: '창호', name: '발코니 단창 (KCC)', unit: '㎡', qty: 27, qa: 1 }];
  vm.runInContext('ecApply("창호")', c);
  const by = Object.fromEntries(c.EST.draft.items.map((l) => [l.id, l]));
  assert.equal(by.e141.qty, 1.32);
  assert.equal(by.e141.qa, 0);
  assert.equal(by.e141.calc, 'win');
  assert.equal(by.e142.qty, 18.75);
  assert.equal(by.e152.qty, 1);
  assert.equal(by.e140.qty, 6);
});

test('계산 — 34평 기본 타일: 43.0㎡ · 35박스 · 기술자 6품 · 준기술자 2품, ㎡ 단가 전환', () => {
  const c = loadCalc();
  const t = vm.runInContext('var s=ecState(); s.tile.spaces=ecPresetTile(); ecTileCalc(s)', c);
  assert.equal(t.total, 43);
  assert.equal(t.nBox, 35);
  assert.deepEqual(JSON.parse(JSON.stringify(t.boxes)), { e235: 12, e233: 5, e239: 14, e232: 4 });
  assert.deepEqual([...t.labor.map((l) => l.id + ':' + l.qty)], ['e244:6', 'e245:2']);
  assert.equal(t.supplyQ, 47);
  /* 욕조가 있으면 벽·바닥 면적이 줄어든다 */
  const tub = vm.runInContext('ecSpaceArea({kind:"bath",w:1.6,d:2.2,h:2.3,door:1,tub:1})', c);
  assert.deepEqual(JSON.parse(JSON.stringify(tub)), { wall: 14.8, floor: 2.5 });
  vm.runInContext('ecState().tile.labor="sqm"', c);
  const s = vm.runInContext('ecTileCalc(ecState())', c);
  assert.deepEqual([...s.labor.map((l) => l.id + ':' + l.qty)], ['e219:30.2', 'e227:6.3', 'e216:4', 'e231:2.5']);
  /* 반영: 겹치는 기본 줄은 빠지고, 품 줄은 ㎡ 줄로 */
  c.EST.draft.items = [{ id: 'e530', trade: '타일', name: '거실욕실 타일', unit: 'box', qty: 20 }, { id: 'e244', trade: '타일', name: '타일 기술자', unit: '품', qty: 6 }, { id: 'e250', trade: '타일', name: '일반 욕조', unit: '개소', qty: 1 }];
  vm.runInContext('ecApply("타일")', c);
  const ids = [...c.EST.draft.items.map((l) => l.id)].sort();
  assert.deepEqual(ids, ['e216', 'e219', 'e227', 'e231', 'e232', 'e233', 'e235', 'e239', 'e243', 'e250'].sort());
});
