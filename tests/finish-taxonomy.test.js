// v40.35 — 마감재 리스트 종류·자재 선택 개편 검증
//   · 현관·입구방~안방(방·거실·주방·안방) 종류에 문짝·문틀이 있고 문틀/문짝이 따로 걸리는지
//   · 현관에서 문·보안이 빠지고 도어락/인터폰 종류로 도어락이 옮겨졌는지
//   · 욕실 도기·수전에 수건걸이·휴지걸이가 생겼는지
//   · 하드웨어 표기가 화면 어디에도 남지 않고 도어락/인터폰으로 바뀌였는지
//   · 기둥몰딩·장식류가 데코몰딩으로 갈라지는지
//   · 후드가 세부 분류와 상관없이 후드 분류 전체를 보여 주는지
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const core = read('public/js/app-core.js');
const events = read('public/js/app-events.js');
const finish = read('public/js/app-finish.js');
const apiFin = read('api/finish-items.js');
const apiMat = read('api/materials.js');

/* 이름으로 함수 본문을 떼어 낸다(중괄호 짝 맞추기). */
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

const ctx = {};
vm.createContext(ctx);
vm.runInContext([
  arrayBlock(core, 'MAT_CATS'),
  block(core, 'MAT_GROUPS'),
  block(core, 'MAT_CAT_GROUP'),
  block(core, 'SUB_TYPE_ORDER'),
  src0(core, 'var DECO_MOLDING_RE = .*;'),
  block(core, 'SLOT_FILTER'),
  block(core, 'SPACE_CATS'),
  block(core, 'FIN_ITEMS'),
  block(core, 'FIN_SPACE_KIND'),
  block(core, 'FIN_TEMPLATE_KIND'),
  arrayBlock(core, 'FIN_KINDS'),
  arrayBlock(core, 'FIN_AUTO_LIGHT'),
  arrayBlock(core, 'FIN_AUTO_NAMES'),
  block(core, 'FIN_AUTO_GROUPS'),
  grab(core, 'matCatKey'),
  grab(core, 'matGroupCats'),
  grab(core, 'matCatGroupKey'),
  grab(core, 'matCatLabel'),
  grab(core, 'matIsDecoMolding'),
  grab(core, 'matNorm'),
  grab(core, 'normMat'),
  grab(core, 'finNormFilter'),
  grab(core, 'finAutoFilters'),
  ';this.MAT_CATS=MAT_CATS;this.SUB_TYPE_ORDER=SUB_TYPE_ORDER;this.SLOT_FILTER=SLOT_FILTER;'
  + 'this.SPACE_CATS=SPACE_CATS;this.FIN_ITEMS=FIN_ITEMS;this.FIN_KINDS=FIN_KINDS;'
  + 'this.FIN_AUTO_GROUPS=FIN_AUTO_GROUPS;this.normMat=normMat;this.finAutoFilters=finAutoFilters;'
  + 'this.matCatKey=matCatKey;'
].join('\n'), ctx);

function src0(src, re) {
  const m = src.match(new RegExp(re));
  assert.ok(m, re + ' 를 찾지 못했다');
  return m[0];
}

const KINDS = ['entry', 'living', 'kitchen', 'master', 'room'];
const same = (a, b, msg) => assert.equal(JSON.stringify(a), JSON.stringify(b), msg);
const itemsOf = (kind, g) => (ctx.FIN_ITEMS[kind] || []).filter((it) => it.g === g);
const cats = (it) => (it.f || []).map((f) => f.cat);

test('현관·입구방~안방 종류에 `문짝·문틀` 이 있고 문틀 · 문짝이 따로 걸린다', () => {
  for (const kind of KINDS) {
    const rows = itemsOf(kind, '문짝·문틀');
    assert.ok(rows.length >= 2, kind + ' 에 문짝·문틀 종류가 없다');
    const frame = rows.find((it) => it.label === '문틀');
    const leaf = rows.find((it) => it.label === '문짝');
    assert.ok(frame && leaf, kind + ' 에 문틀/문짝 항목이 없다');
    same(frame.f[0], { cat: 'door', sub: '문틀', exact: true }, kind + ' 문틀 조건');
    same(leaf.f[0], { cat: 'door', sub: '문짝·도어', exact: true }, kind + ' 문짝 조건');
    // 한 항목이 두 분류를 함께 걸지 않는다(문틀 ↔ 문짝 분리)
    assert.ok(!cats(frame).includes('문짝·도어'));
  }
});

test('현관에서 `문·보안` 이 빠지고 도어락은 `도어락/인터폰` 종류로 간다', () => {
  const gs = ctx.FIN_ITEMS.entry.map((it) => it.g);
  assert.ok(!gs.includes('문·보안'), '현관에 문·보안이 남아 있다');
  const lock = itemsOf('entry', '도어락/인터폰');
  assert.equal(lock.length, 1);
  assert.equal(lock[0].label, '도어락');
  same(lock[0].f.map((f) => f.sub), ['도어락', '인터폰']);
});

test('입구방~안방도 현관과 같은 종류 체계(가구·몰딩/걸레받이·도배·필름·조명·타일·유리·거울·문짝·문틀)', () => {
  const base = ['가구', '몰딩/걸레받이', '도배', '필름', '조명', '타일', '유리·거울', '문짝·문틀'];
  for (const kind of ['living', 'kitchen', 'master', 'room']) {
    const gs = new Set(ctx.FIN_ITEMS[kind].map((it) => it.g));
    for (const g of base) assert.ok(gs.has(g), kind + ' 에 ' + g + ' 종류가 없다');
  }
});

test('욕실 도기·수전에 수건걸이 · 휴지걸이가 생기고 bath 분류로 걸린다', () => {
  const rows = itemsOf('bath', '도기·수전');
  const towel = rows.find((it) => it.label === '수건걸이');
  const roll = rows.find((it) => it.label === '휴지걸이');
  assert.ok(towel && roll, '수건걸이/휴지걸이 항목이 없다');
  for (const it of [towel, roll]) {
    assert.ok(it.f.every((f) => f.cat === 'bath'));
  }
  same(towel.f[0], { cat: 'bath', sub: '수건걸이', exact: true });
  same(roll.f[0], { cat: 'bath', sub: '휴지걸이', exact: true });
  // 아직 `욕실 액세서리` 로만 들어온 제품도 이름 글자로 함께 걸린다
  assert.ok(towel.f.some((f) => f.sub === '욕실 액세서리' && /수건|타월/.test(f.kw || '')));
  assert.ok(roll.f.some((f) => f.sub === '욕실 액세서리' && /휴지/.test(f.kw || '')));
  assert.ok(ctx.SUB_TYPE_ORDER.bath.includes('수건걸이'));
  assert.ok(ctx.SUB_TYPE_ORDER.bath.includes('휴지걸이'));
});

test('`하드웨어` 표기가 화면·API 어디에도 남지 않고 `도어락/인터폰` 으로 바뀌였다', () => {
  const labels = Object.fromEntries(ctx.MAT_CATS.map((c) => [c[0], c[1]]));
  assert.equal(labels.hardware, '도어락/인터폰');
  assert.ok(!Object.values(labels).includes('하드웨어'));
  assert.ok(!/hardware:\s*'하드웨어'/.test(events), '자재 고르기 레일 이름표에 하드웨어가 남아 있다');
  assert.match(events, /hardware: '도어락\/인터폰'/);
  assert.match(apiFin, /hardware: '도어락\/인터폰'/);
  assert.match(apiMat, /hardware: '도어락\/인터폰'/);
  // 주방 항목 이름(`주방 하드웨어·액세서리`)은 분류명이 아니라 그대로 둔다
  assert.ok(ctx.FIN_ITEMS.kitchen.some((it) => it.label === '주방 하드웨어·액세서리'));
});

test('몰딩의 기둥몰딩·장식류는 `데코몰딩` 으로 갈라진다', () => {
  const cat = (o) => ctx.normMat(o, false).category;
  const sub = (o) => ctx.normMat(o, false).subType;
  assert.equal(cat({ category: 'molding', sub_type: '몰딩(디자인)', name: '영림 액자몰딩' }), 'deco_molding');
  assert.equal(cat({ category: 'molding', sub_type: '', name: '영림 기둥몰딩 기둥 소' }), 'deco_molding');
  assert.equal(cat({ category: 'molding', sub_type: '', name: '영림 코너장식 UP-02' }), 'deco_molding');
  assert.equal(cat({ category: 'molding', sub_type: '몰딩', name: '영림 문선몰딩 60 x 15 문선' }), 'molding');
  assert.equal(sub({ category: 'molding', sub_type: '몰딩(디자인)', name: '영림 포인트몰딩' }), '데코몰딩');
  const labels = Object.fromEntries(ctx.MAT_CATS.map((c) => [c[0], c[1]]));
  assert.equal(labels.deco_molding, '데코몰딩');
  // 몰딩 항목은 기본 몰딩만, 데코몰딩 항목은 데코몰딩만 건다
  same(itemsOf('entry', '몰딩/걸레받이').find((it) => it.label === '몰딩').f, [{ cat: 'molding' }]);
  same(itemsOf('entry', '몰딩/걸레받이').find((it) => it.label === '데코몰딩').f, [{ cat: 'deco_molding' }]);
  // 이름만 적어도 자동 적용 조건이 데코몰딩으로 걸린다
  const auto = ctx.finAutoFilters('기둥몰딩', '몰딩/걸레받이', 'living');
  same(auto, [{ cat: 'deco_molding' }]);
});

test('후드는 세부 분류와 상관없이 후드 분류 전체(브랜드)를 보여 준다', () => {
  same(itemsOf('kitchen', '설비·가전').find((it) => it.label === '후드').f, [{ cat: 'hood' }]);
  same(ctx.SLOT_FILTER.hood, { cat: 'hood' });
  same(ctx.finAutoFilters('후드', '설비·가전', 'kitchen'), [{ cat: 'hood' }]);
});

test('모든 항목의 자재 분류 키가 화면·API 분류표에 있다', () => {
  const known = new Set(ctx.MAT_CATS.map((c) => c[0]));
  for (const kind of ctx.FIN_KINDS) {
    for (const it of ctx.FIN_ITEMS[kind] || []) {
      for (const f of it.f || []) {
        assert.ok(known.has(f.cat), kind + '.' + it.k + ' → 모르는 분류 ' + f.cat);
      }
    }
  }
  // API 는 여기 없는 키를 저장할 때 떨어뜨린다 — 같은 키가 모두 있어야 한다
  for (const k of known) {
    if (k === 'deco_molding') assert.match(apiFin, /deco_molding: '데코몰딩'/);
    assert.match(apiFin, new RegExp('\\b' + k + ':'));
    assert.match(apiMat, new RegExp('\\b' + k + ':'));
  }
});

test('공간마다 같은 항목 키가 두 번 들어가지 않는다', () => {
  for (const kind of ctx.FIN_KINDS) {
    const seen = new Set();
    for (const it of ctx.FIN_ITEMS[kind] || []) {
      assert.ok(!seen.has(it.k), kind + ' 에 ' + it.k + ' 가 중복');
      seen.add(it.k);
    }
  }
});

test('자재 고르기 레일이 긴 이름(도어락/인터폰)을 두 줄로 보여 준다', () => {
  const css = read('public/css/app.css');
  const m = css.match(/\.mat4\.mp \.mp-rcat em\{[^}]*\}/);
  assert.ok(m, '레일 이름표 CSS 가 없다');
  assert.match(m[0], /white-space:normal/);
});
