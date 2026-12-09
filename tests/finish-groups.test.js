// v40.40 — 방·거실·안방·주방의 `마감재` 종류 삭제 + `필름` 옆 `마루` 종류 신설,
//   그리고 편집 바 `전체적용` 이 수기 항목·제품 자리·좁힌 조건에서도 빠짐없이 도는지.
//   (욕실 `마감재` 는 그대로 둔다 — 대표 지시)
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const core = read('public/js/app-core.js');
const finish = read('public/js/app-finish.js');

function grab(src, name) {
  const at = src.indexOf('function ' + name + '(');
  assert.ok(at >= 0, name + ' 함수가 없다');
  let i = src.indexOf('{', at), d = 0;
  for (; i < src.length; i++) {
    if (src[i] === '{') d++;
    else if (src[i] === '}' && !--d) break;
  }
  return src.slice(at, i + 1);
}
function block(src, name) {
  const at = src.indexOf('var ' + name + ' =');
  assert.ok(at >= 0, name + ' 선언이 없다');
  let i = src.indexOf('{', at), d = 0;
  for (; i < src.length; i++) {
    if (src[i] === '{') d++;
    else if (src[i] === '}' && !--d) break;
  }
  return src.slice(at, i + 1) + ';';
}
function arrayBlock(src, name) {
  const at = src.indexOf('var ' + name + ' =');
  assert.ok(at >= 0, name + ' 선언이 없다');
  let i = src.indexOf('[', at), d = 0;
  for (; i < src.length; i++) {
    if (src[i] === '[') d++;
    else if (src[i] === ']' && !--d) break;
  }
  return src.slice(at, i + 1) + ';';
}
function src0(src, re) {
  const m = src.match(new RegExp(re));
  assert.ok(m, re + ' 를 찾지 못했다');
  return m[0];
}

const ctx = {};
vm.createContext(ctx);
vm.runInContext([
  block(core, 'BATH_TILE_SUBS'),
  src0(core, 'var BATH_TILE_POINT_MAX_MM = .*;'),
  src0(core, 'var INOSOL_KW = .*;'),
  src0(core, 'var HANDLE_SUBS = .*;'),
  block(core, 'FIN_ITEMS'),
  block(core, 'FIN_AUTO_GROUPS'),
  arrayBlock(core, 'FIN_AUTO_LIGHT'),
  src0(finish, 'var FX_NOUN_SPACE = .*;'),
  src0(finish, 'var FX_NOUN_SYN = .*;'),
  grab(finish, 'fxItemNoun'),
  grab(finish, 'fxSameItemName'),
  grab(finish, 'fxApplyValue'),
  grab(finish, 'fxFilterAccept'),
  'this.FIN_ITEMS=FIN_ITEMS;this.FIN_AUTO_GROUPS=FIN_AUTO_GROUPS;'
].join('\n'), ctx);

/* 자재 조건 비교는 무거워서 이 파일에서는 최소 스텁으로 둔다(대분류·세부분류만 본다). */
vm.runInContext([
  'function matCatKey(k){ return String(k == null ? \'\' : k); }',
  'function matLinkMatch(m, f){ if (!f) return false; if (f.cat === \'all\') return true;',
  '  if (matCatKey(m.category || \'\') !== matCatKey(f.cat)) return false;',
  '  if (f.sub && m.subType && f.sub !== m.subType) return false; return true; }'
].join('\n'), ctx);

const kindsOf = (arr) => arr.map((it) => it.g);
/* vm 안에서 만든 값은 다른 realm 이라 deepEqual(참조 비교)이 실패한다 — JSON 으로 견준다. */
const same = (a, b, msg) => assert.equal(JSON.stringify(a), JSON.stringify(b), msg);

test('방·거실·안방·주방에는 `마감재` 종류가 없다', () => {
  for (const kind of ['room', 'living', 'master', 'kitchen']) {
    const groups = kindsOf(ctx.FIN_ITEMS[kind]);
    assert.ok(groups.indexOf('마감재') < 0, kind + ' 에 아직 마감재 종류가 있다');
  }
});

test('`필름` 바로 뒤에 `마루` 종류가 서고 그 안에 마루(바닥재)가 있다', () => {
  for (const kind of ['room', 'living', 'master', 'kitchen']) {
    const items = ctx.FIN_ITEMS[kind];
    const firstFilm = items.findIndex((it) => it.g === '필름');
    const firstFloor = items.findIndex((it) => it.g === '마루');
    assert.ok(firstFilm >= 0, kind + ' 에 필름 종류가 없다');
    assert.ok(firstFloor > firstFilm, kind + ' 마루 종류가 필름 뒤에 없다');
    /* 필름 다음에 오는 다른 종류가 없어야 `필름` 바로 옆이다. */
    const between = items.slice(firstFilm, firstFloor).map((it) => it.g).filter((g) => g !== '필름' && g !== '마루');
    same([...new Set(between)], [], kind + ' 필름과 마루 사이에 다른 종류가 있다');
    const floor = items.filter((it) => it.g === '마루');
    assert.equal(floor.length, 1, kind + ' 마루 종류에 항목이 하나가 아니다');
    assert.equal(floor[0].k, 'flooring');
    same(floor[0].f, [{ cat: 'flooring' }]);
    assert.equal(floor[0].mk, 'palette');
  }
});

test('방·거실·안방의 바닥재 이름은 `마루` 로 통일되고 커튼박스는 몰딩/걸레받이로 간다', () => {
  for (const kind of ['room', 'living', 'master']) {
    const items = ctx.FIN_ITEMS[kind];
    const floor = items.find((it) => it.k === 'flooring');
    assert.equal(floor.label, '마루', kind + ' 바닥재 이름');
    const curtain = items.find((it) => it.k === 'curtainbox');
    assert.ok(curtain, kind + ' 에 커튼박스가 없다');
    assert.equal(curtain.g, '몰딩/걸레받이', kind + ' 커튼박스 종류');
  }
  /* 거실 아트월·천장 특화 마감도 빈 종류 없이 필름으로 모인다. */
  const living = ctx.FIN_ITEMS.living;
  assert.equal(living.find((it) => it.k === 'artwall').g, '필름');
  assert.equal(living.find((it) => it.k === 'ceiling').g, '필름');
});

test('욕실 `마감재` 는 그대로 남는다', () => {
  const rows = ctx.FIN_ITEMS.bath.filter((it) => it.g === '마감재').map((it) => it.k);
  same(rows, ['ceil', 'inosol', 'film', 'handle']);
});

test('발코니 `마감재` 는 건드리지 않는다', () => {
  const rows = ctx.FIN_ITEMS.balcony.filter((it) => it.g === '마감재').map((it) => it.k);
  same(rows, ['tile', 'finish']);
});

test('`마루` 종류로 더한 항목은 마루(flooring) 자재를 건다', () => {
  same(ctx.FIN_AUTO_GROUPS['마루'], [{ cat: 'flooring' }]);
  assert.equal(ctx.FIN_AUTO_GROUPS['마감재'] !== undefined, true, '예전 현장의 마감재 종류 조건은 남겨 둔다');
});

test('전체적용 — 같은 항목 자리(제품 1 포함)는 이름이 달라도 같은 품목으로 본다', () => {
  const prod = { label: '제품 1', itemKey: 'p1' };
  assert.equal(ctx.fxSameItemName(prod, { label: '제품 1', itemKey: 'p1' }), true);
  assert.equal(ctx.fxSameItemName({ label: '마루', itemKey: 'flooring' }, { label: '방별 바닥재', itemKey: 'flooring' }), true);
  assert.equal(ctx.fxSameItemName({ label: '거실 바닥재', itemKey: 'a' }, { label: '마루', itemKey: 'b' }), true);
  /* 서로 다른 자리의 빈 이름(제품 3 ↔ 제품 5)은 여전히 남의 품목이다. */
  assert.equal(ctx.fxSameItemName({ label: '제품 3', itemKey: 'p3' }, { label: '제품 5', itemKey: 'p5' }), false);
  assert.equal(ctx.fxSameItemName({ label: '도배', itemKey: 'wallpaper' }, { label: '벽지', itemKey: 'x' }), true);
  assert.equal(ctx.fxSameItemName({ label: '도배', itemKey: 'wallpaper' }, { label: '마루', itemKey: 'y' }), false);
});

test('전체적용 — 수기 항목도 저장 슬롯 모양으로 옮길 수 있다', () => {
  const manual = { id: 'mn_1', label: '수기 마루', brand: '동화', name: '강마루', spec: '190 × 1,200' };
  const v = ctx.fxApplyValue({ manual, v: manual });
  same(v, { materialId: '', category: '', categoryLabel: '수기 마루', brand: '동화', name: '강마루',
    model: '', spec: '190 × 1,200', image: '', color: '', memo: '', status: 'fixed' });
  /* 브랜드·품명·모델·규격이 모두 비면 옮길 것이 없다. */
  assert.equal(ctx.fxApplyValue({ manual: { id: 'mn_2', label: '빈 항목' }, v: { id: 'mn_2', label: '빈 항목' } }), null);
  /* 카탈로그 자재는 그대로(메모만 지우고 확정 상태로). */
  const mat = { materialId: 'abc', brand: 'LX', name: '베스띠', memo: '확인 필요', status: 'todo' };
  same(ctx.fxApplyValue({ manual: null, v: mat }), Object.assign({}, mat, { memo: '', status: 'fixed' }));
});

test('전체적용 — 세부분류로 좁힌 칸도 대분류가 같으면 함께 적용한다', () => {
  const tile = { category: 'tile', subType: '벽타일' };
  /* 좁힌 조건(subs)이 있어도 같은 대분류면 받는다. */
  assert.equal(ctx.fxFilterAccept(tile, [{ cat: 'tile', subs: ['포세린'], exact: true }]), true);
  /* 다른 대분류(타일 ↔ 벽지)는 그대로 막는다. */
  assert.equal(ctx.fxFilterAccept(tile, [{ cat: 'wallpaper' }]), false);
  /* 조건이 없는 칸은 늘 받는다. */
  assert.equal(ctx.fxFilterAccept(tile, []), true);
});

test('편집 바 전체적용 버튼은 값이 있는 항목(수기 포함)이면 살아난다', () => {
  const bar = grab(finish, 'fxpEditBarHTML');
  assert.match(bar, /var canAll = picked\.some\(function\(x\)\{ return !!fxApplyValue\(x\); \}\);/);
  assert.match(bar, /data-act="fxp-applyall"' \+ \(canAll \? '' : ' disabled'\)/);
  const applyAll = grab(finish, 'fxpApplyAllPicked');
  assert.match(applyAll, /fxpPickedRows\(p\)\.filter\(function\(x\)\{ return !!fxApplyValue\(x\); \}\)/);
});
