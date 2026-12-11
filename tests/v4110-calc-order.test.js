// v41.10 — 계산기 줄 자재(발주) 수량 표시
//   ① 견적 줄: 도배·필름·마루·장판 계산기 줄에 「발주」 수량이 붙는다(qaCalcOrder · qaLineNoteHTML).
//   ② 계산기 미리보기: 마루 계산기는 박스 수·장판 m를, 필름 계산기는 필름 총량을 설명에 보여 준다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');

function load() {
  const db = JSON.parse(read('public/data/estimate-db.json'));
  const ctx = {
    console, document: { addEventListener() {}, querySelector() { return null; }, querySelectorAll() { return []; } },
    window: { addEventListener() {} }, localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
    location: { href: '' }, navigator: {}, setTimeout, clearTimeout, setInterval, clearInterval,
    fetch: () => Promise.reject(new Error('no net')),
    esc: (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;'),
    toast() {}, renderView() {}, estRebuildItemsBody() { return true; }, estIcon: () => ''
  };
  ctx.window.window = ctx.window;
  vm.createContext(ctx);
  vm.runInContext(read('public/js/app-estimate.js'), ctx);
  vm.runInContext(read('public/js/app-estcalc.js'), ctx);
  /* EST 는 견적 파일이 직접 선언하므로, 불러온 뒤에 초안·DB를 채운다 */
  vm.runInContext('EST.draft = { pyeong: "34평", items: [], calc: {} }; EST.db = ' + JSON.stringify(db) + ';', ctx);
  return ctx;
}

test('견적 줄 발주 — 도배 롤 · 필름 m · 마루 박스 · 장판 m', () => {
  const c = load();
  const co = (line) => vm.runInContext('qaCalcOrder(' + JSON.stringify(line) + ')', c);
  /* 34평 기본: 벽+천장 289.1㎡ × 1.1 ÷ 16.5 = 19.3 → 20롤 */
  assert.match(co({ id: 'e368', calc: 'paper', qty: 34, unit: '평' }), /실크 약 20롤/);
  /* 문짝 5짝 × 4.4m × 1.15 = 25.3 → 26m */
  assert.match(co({ id: 'e328', calc: 'film', qty: 5, unit: '짝' }), /필름 약 26m/);
  /* 샷시 10㎡ × 1.15 ÷ 1.22 = 9.4 → 10m */
  assert.match(co({ id: 'e326', calc: 'film', qty: 10, unit: '㎡' }), /필름 약 10m/);
  /* 마루 29평 = 95.9㎡ ÷ 3 = 32박스 */
  assert.match(co({ id: 'e351', calc: 'floor', qty: 29, unit: '평', name: '강마루' }), /약 32박스/);
  /* 장판 29평 = 95.9㎡ ÷ 1.8 = 54m */
  assert.match(co({ id: 'e999', calc: 'floor', qty: 29, unit: '평', name: '장판(PVC 시트)' }), /장판 약 54m/);
  /* 완충재·보양 줄에는 붙지 않는다 */
  assert.equal(co({ id: 'e522', calc: 'floor', qty: 27, unit: '평', name: '단열·소음 완충재' }), '');
  /* 계산기 줄이 아니면 대상이 아니다 */
  assert.equal(co({ id: 'e368', qty: 34, unit: '평' }), '');
});

test('견적 줄 표시 — 계산기 태그 옆에 발주가 함께 나온다', () => {
  const c = load();
  const html = vm.runInContext('qaLineNoteHTML({ id: "e368", calc: "paper", calcWhy: "도배 계산기 · 공급 34평", qty: 34, unit: "평" })', c);
  assert.match(html, /도배 계산기/);
  assert.match(html, /발주 · 실크 약 20롤/);
});

test('계산기 미리보기 — 마루 박스 수 · 장판 m · 필름 총량', () => {
  const c = load();
  const db = JSON.parse(read('public/data/estimate-db.json'));
  const maru = db.items.filter((x) => x.trade === '마루' && x.unit === '평' && /마루/.test(x.name) && !/장판|보수|보양|완충|철거/.test(x.name))[0];
  const jang = db.items.filter((x) => x.trade === '마루' && x.unit === '평' && /장판/.test(x.name) && !/보수|보양|완충|철거/.test(x.name))[0];
  assert.ok(maru && jang, '마루·장판 품목이 DB에 있다');
  vm.runInContext('var s = ecState(); s.f.floor = { mat: ' + JSON.stringify(maru.id) + ', area: 27, waste: 7, cush: "0", prot: "0" };', c);
  let rows = vm.runInContext('ecOutputs("마루")', c);
  let main = rows.filter((r) => r.id === maru.id)[0];
  assert.ok(main && /박스/.test(main.why), '마루 설명에 박스 수: ' + (main && main.why));
  vm.runInContext('ecState().f.floor.mat = ' + JSON.stringify(jang.id) + ';', c);
  rows = vm.runInContext('ecOutputs("마루")', c);
  main = rows.filter((r) => r.id === jang.id)[0];
  assert.ok(main && /장판 약 \d+m/.test(main.why), '장판 설명에 길이: ' + (main && main.why));
  vm.runInContext('ecState().f.film = { door: 5, frame: 0, entry: 1, win: 0, furn: 0, mold: "0" };', c);
  rows = vm.runInContext('ecOutputs("필름")', c);
  const door = rows.filter((r) => r.id === 'e328')[0];
  assert.ok(door && /필름 총 약 26m/.test(door.why), '필름 설명에 총량: ' + (door && door.why));
});
