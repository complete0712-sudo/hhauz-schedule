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
import { existsSync } from 'node:fs';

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
  arrayBlock(core, 'PROP_SPACES'),
  block(core, 'SPACE_CATS'),
  block(core, 'BATH_TILE_SUBS'),
  src0(core, 'var BATH_TILE_POINT_MAX_MM = .*;'),
  src0(core, "var INOSOL_KW = .*;"),
  src0(core, "var HANDLE_SUBS = .*;"),
  src0(core, "var HANDLE_SUB_RE = .*;"),
  grab(core, 'matHandleSub'),
  block(core, 'FIN_ITEMS'),
  block(core, 'FIN_SPACE_KIND'),
  block(core, 'FIN_TEMPLATE_KIND'),
  arrayBlock(core, 'FIN_KINDS'),
  arrayBlock(core, 'FIN_AUTO_LIGHT'),
  arrayBlock(core, 'FIN_AUTO_NAMES'),
  block(core, 'FIN_AUTO_GROUPS'),
  block(core, 'MAT_HIDE_BRANDS'),
  grab(core, 'matBrandHidden'),
  grab(core, 'matCatKey'),
  grab(core, 'matGroupCats'),
  grab(core, 'matCatGroupKey'),
  grab(core, 'matCatLabel'),
  grab(core, 'matIsDecoMolding'),
  grab(core, 'matNorm'),
  grab(core, 'normMat'),
  grab(core, 'finNormFilter'),
  grab(core, 'finAutoFilters'),
  grab(core, 'matMaxSideMm'),
  grab(core, 'matMaxSideOk'),
  grab(events, 'matLinkMatch'),
  ';this.MAT_CATS=MAT_CATS;this.SUB_TYPE_ORDER=SUB_TYPE_ORDER;this.SLOT_FILTER=SLOT_FILTER;'
  + 'this.SPACE_CATS=SPACE_CATS;this.FIN_ITEMS=FIN_ITEMS;this.FIN_KINDS=FIN_KINDS;'
  + 'this.FIN_AUTO_GROUPS=FIN_AUTO_GROUPS;this.normMat=normMat;this.finAutoFilters=finAutoFilters;'
  + 'this.matCatKey=matCatKey;this.matBrandHidden=matBrandHidden;'
  + 'this.INOSOL_KW=INOSOL_KW;this.HANDLE_SUBS=HANDLE_SUBS;this.finNormFilter=finNormFilter;'
  + 'this.matHandleSub=matHandleSub;this.matLinkMatch=matLinkMatch;this.PROP_SPACES=PROP_SPACES;'
  + 'this.matMaxSideMm=matMaxSideMm;this.matMaxSideOk=matMaxSideOk;this.BATH_TILE_POINT_MAX_MM=BATH_TILE_POINT_MAX_MM;'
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
        /* v40.36 — `all` 은 분류에 걸지 않는다는 표시다(욕실 파티션: sub_type `파티션` 만 보고 건다). */
        if (f.cat === 'all') continue;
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

/* ================= v40.36 — 대표 지시 #37603 ================= */

test('욕실 종류 맨 앞이 `타일` — 3 자재 선택은 벽타일 · 바닥타일 · 포인트타일', () => {
  const bath = ctx.FIN_ITEMS.bath;
  assert.equal(bath[0].g, '타일', '욕실 종류 첫머리가 타일이 아니다');
  const rows = itemsOf('bath', '타일');
  same(rows.map((it) => it.label), ['벽타일', '바닥타일', '포인트타일']);
  for (const it of rows) {
    assert.equal(it.f.length, 1, it.label + ' 조건은 한 벌');
    assert.equal(it.f[0].cat, 'tile', it.label + ' 은 타일 분류로 건다');
    assert.ok(Array.isArray(it.f[0].subs) && it.f[0].subs.length, it.label + ' 에 타일 세부분류가 없다');
  }
  /* 고른 세부분류는 카탈로그·화면의 타일 세부 이름(SUB_TYPE_ORDER.tile)에 실제로 있어야 한다 */
  const known = new Set(ctx.SUB_TYPE_ORDER.tile);
  for (const it of rows) for (const s of it.f[0].subs) assert.ok(known.has(s), it.label + ' → 모르는 세부분류 ' + s);
  /* 서로 겹치지 않는다 — 같은 타일이 두 항목에 동시에 걸리지 않게 */
  const seen = new Set();
  for (const it of rows) for (const s of it.f[0].subs){ assert.ok(!seen.has(s), s + ' 가 두 항목에 겹친다'); seen.add(s); }
  /* 예전 슬롯 키(tile1·tile2)를 그대로 써서 저장된 타일 값이 살아난다 */
  same(rows.map((it) => it.k), ['tile1', 'tile2', 'pointtile']);
});

test('욕실 `마감재` 에 타일 항목이 중복으로 남지 않는다', () => {
  const rows = itemsOf('bath', '마감재');
  same(rows.map((it) => it.label), ['욕실 천장재', '이너솔', '문·문틀 필름', '방문하드웨어']);
  for (const it of rows){
    for (const f of it.f || []) assert.notEqual(f.cat, 'tile', it.label + ' 에 타일 조건이 남아 있다');
  }
  /* 타일 조건을 거는 욕실 항목은 `타일` 종류의 셋뿐 */
  const tileItems = ctx.FIN_ITEMS.bath.filter((it) => (it.f || []).some((f) => f.cat === 'tile'));
  same(tileItems.map((it) => it.label), ['벽타일', '바닥타일', '포인트타일']);
});

test('욕실 `파티션` 은 자기 종류 · 실제 파티션 자재(sub_type `파티션`)만 건다', () => {
  const p = ctx.FIN_ITEMS.bath.find((it) => it.k === 'partition');
  assert.ok(p, '파티션 항목이 없다');
  assert.equal(p.g, '파티션');
  same(p.f, [{ cat: 'all', sub: '파티션', exact: true }]);
  same(ctx.SLOT_FILTER.partition, { cat: 'all', sub: '파티션', exact: true });
  same(ctx.FIN_AUTO_GROUPS['파티션'], [{ cat: 'all', sub: '파티션', exact: true }]);
  /* 공간 화면에서 파티션 항목을 더해도 욕실이면 파티션 자재로 걸린다 */
  same(ctx.finAutoFilters('파티션', '파티션', 'lbath'), [{ cat: 'all', sub: '파티션', exact: true }]);
  same(ctx.finAutoFilters('유리파티션', '파티션', 'bath'), [{ cat: 'all', sub: '파티션', exact: true }]);
  /* 현관·거실의 파티션은 예전처럼 중문·문짝에서 찾는다 */
  same(ctx.finAutoFilters('파티션', '문짝·문틀', 'entry'),
    [{ cat: 'door', sub: '문짝·도어', exact: true, kw: '중문|아치|파티션' }]);
});

test('후드에서는 LG 브랜드를 세우지 않는다(다른 분류의 LG 는 그대로)', () => {
  const hidden = (category, brand) => ctx.matBrandHidden({ category, brand });
  assert.equal(hidden('hood', 'LG'), true);
  assert.equal(hidden('hood', 'LG전자'), true);
  assert.equal(hidden('hood', '엘지전자'), true);
  assert.equal(hidden('hood', 'LG Electronics'), true);
  assert.equal(hidden('hood', '하츠'), false);
  assert.equal(hidden('hood', '엘리카(Elica)'), false);
  assert.equal(hidden('appliance', 'LG전자'), false);
  assert.equal(hidden('electronics', 'LG'), false);
});

test('고객제안서 탭 버튼 · 초기화 · 자재 선택 취소가 화면 코드에 있다', () => {
  /* app-finish.js 는 마크업을 작은따옴표 문자열로 잇는다 — 속성 따옴표는 `\"` 로 적힌다. */
  const has = (s) => assert.ok(finish.includes(s), s + ' 가 없다');
  has('prop-open-finish');
  has('aria-label="고객 제안서 열기"');
  has('<em>고객제안서</em>');
  has('fxp-reset');
  has('fxp-unpick');
  has('자재 선택 취소');
  has('현재 공간의 종류·자재 선택을 초기화하시겠습니까');
  /* 확인은 브라우저 confirm 이 아니라 가운데 모달(hhConfirm)로 */
  assert.ok(!/\bconfirm\(/.test(finish), '브라우저 confirm 이 남아 있다');
});

/* ================= v40.36b — 방문하드웨어 · 전체적용 · 이너솔 ================= */

test('`손잡이` 분류 이름표가 화면·자재 레일·API 어디서나 `방문하드웨어` 다', () => {
  const labels = Object.fromEntries(ctx.MAT_CATS.map((c) => [c[0], c[1]]));
  assert.equal(labels.handle, '방문하드웨어');
  assert.match(events, /handle: '방문하드웨어'/);
  assert.match(apiFin, /handle: '방문하드웨어'/);
  assert.match(apiMat, /handle: '방문하드웨어'/);
  assert.ok(!/handle: '손잡이'/.test(core), '분류 이름표에 손잡이가 남아 있다');
  assert.ok(!/handle: '손잡이'/.test(events), '자재 레일 이름표에 손잡이가 남아 있다');
  /* 제안서 종류 라벨도 방문하드웨어 */
  assert.match(core, /handle: '방문하드웨어', hardware:/);
});

test('방문하드웨어 세부분류는 일반손잡이 · 스탭도어용 · 히든도어용 셋', () => {
  same(ctx.SUB_TYPE_ORDER.handle, ['일반손잡이', '스탭도어용', '히든도어용']);
  /* 카탈로그는 sub_type `손잡이` 그대로여도 읽을 때 이름으로 갈라진다 */
  const sub = (o) => ctx.normMat(o, false).subType;
  assert.equal(sub({ category: 'handle', sub_type: '손잡이', name: '가와준 QFC 레버핸들' }), '일반손잡이');
  assert.equal(sub({ category: 'handle', sub_type: '손잡이', name: '영림 히든도어용 스프링 손잡이' }), '히든도어용');
  assert.equal(sub({ category: 'handle', sub_type: '손잡이', name: '현대 스탭도어용 일자손잡이' }), '스탭도어용');
  assert.equal(sub({ category: 'handle', sub_type: '일반손잡이', name: '아무개' }), '일반손잡이');
  /* 예전에 저장된 `손잡이` 조건은 셋 모두로 읽힌다 */
  same(ctx.finNormFilter({ cat: 'handle', sub: '손잡이', exact: true }), { cat: 'handle', subs: ['일반손잡이', '스탭도어용', '히든도어용'] });
  same(ctx.SLOT_FILTER.handle, { cat: 'handle' });
});

test('문짝·문틀 이 있는 모든 공간의 3번 자재 선택에 `방문하드웨어` 가 있다', () => {
  for (const kind of ['entry', 'living', 'kitchen', 'room', 'master']) {
    const rows = itemsOf(kind, '문짝·문틀');
    const hw = rows.find((it) => it.label === '방문하드웨어');
    assert.ok(hw, kind + ' 의 문짝·문틀 종류에 방문하드웨어가 없다');
    same(hw.f, [{ cat: 'handle' }], kind + ' 방문하드웨어 조건');
    assert.equal(hw.mk, 'palette');
    /* 문틀·문짝 다음에 온다 */
    const labels = rows.map((it) => it.label);
    assert.ok(labels.indexOf('방문하드웨어') > labels.indexOf('문짝'), kind + ' 순서');
  }
  /* 발코니에는 문짝·문틀 종류가 없으니 방문하드웨어도 없다.
     v40.39 — 욕실은 대표 지시로 `마감재` 안에 방문하드웨어를 둔다(문짝·문틀 종류는 여전히 없다). */
  assert.ok(!(ctx.FIN_ITEMS.balcony || []).some((it) => it.label === '방문하드웨어'), 'balcony 에 방문하드웨어가 붙었다');
  assert.ok(!(ctx.FIN_ITEMS.bath || []).some((it) => it.g === '문짝·문틀'), 'bath 에 문짝·문틀 종류가 생겼다');
});

test('이름으로 만든 방문하드웨어 항목도 handle 분류로 걸린다', () => {
  same(ctx.finAutoFilters('방문하드웨어', '문짝·문틀', 'living'), [{ cat: 'handle' }]);
  same(ctx.finAutoFilters('히든도어용 손잡이', '문짝·문틀', 'living'), [{ cat: 'handle', sub: '히든도어용', exact: true }]);
  same(ctx.finAutoFilters('스탭도어용 손잡이', '문짝·문틀', 'living'), [{ cat: 'handle', sub: '스탭도어용', exact: true }]);
  /* 문 이름(`스탭도어`)만 적으면 문짝 그대로 — 방문하드웨어는 손잡이/핸들/문고리일 때만 */
  same(ctx.FIN_AUTO_GROUPS['방문하드웨어'], [{ cat: 'handle' }]);
  /* 예전 그룹 이름도 그대로 받는다 */
  same(ctx.FIN_AUTO_GROUPS['손잡이·부속'], [{ cat: 'handle' }, { cat: 'hardware' }]);
});

test('욕실 `이너솔` 은 따로 서고 SMC 천장재와 섞이지 않는다', () => {
  const ino = ctx.FIN_ITEMS.bath.find((it) => it.label === '이너솔');
  assert.ok(ino, '이너솔 항목이 없다');
  assert.equal(ino.k, 'inosol');
  assert.equal(ino.g, '마감재');
  /* 분류가 bath·film·wallpaper 어디로 들어와도 이름·브랜드 글자로 걸린다 */
  assert.ok(ino.f.some((f) => f.cat === 'all' && /이노솔/.test(f.kw || '')), '글자 조건이 없다');
  assert.ok(ino.f.some((f) => f.cat === 'all' && Array.isArray(f.subs) && f.subs.includes('이노솔')), 'sub_type 이노솔 조건이 없다');
  /* SMC 천장재는 이너솔 3종을 빼 둔다 — 넓게 거는 조건(세부분류로 좁히지 않은 것)마다 뺀다 */
  const ceil = ctx.FIN_ITEMS.bath.find((it) => it.k === 'ceil');
  for (const f of ceil.f){
    if (f.sub) continue;
    assert.match(f.nkw || '', /이노솔/, ceil.label + ' 의 넓은 조건에 이너솔 제외가 없다');
  }
  /* SMC 천장 수집분(bath · 욕실 천장재)도 이 칸에 걸린다 */
  assert.ok(ceil.f.some((f) => f.cat === 'bath' && f.sub === '욕실 천장재'), 'SMC 천장 수집분 조건이 없다');
  /* 이름으로 더한 항목도 같은 조건 */
  const auto = ctx.finAutoFilters('이너솔', '마감재', 'lbath');
  assert.ok(auto.some((f) => /이노솔/.test(f.kw || '')), '자동 조건');
});

test('편집 바에 `전체적용` 이 있고 가운데 확인 뒤 같은 품목에 넣는다', () => {
  assert.ok(finish.includes('data-act="fxp-applyall"'), '전체적용 버튼이 없다');
  assert.ok(finish.includes('>전체적용</button>'), '전체적용 글자가 없다');
  assert.ok(finish.includes('function fxpApplyAllPicked('), '전체적용 동작이 없다');
  /* 자재가 골라진 항목이 없으면 비활성(v40.40: 수기 항목도 값이 있으면 살아난다) */
  const applyLine = finish.split('\n').find((ln) => ln.includes('fxp-applyall') && ln.includes('canAll'));
  assert.ok(applyLine && applyLine.includes("' disabled'"), '값이 없을 때 비활성이 아니다');
  /* 확인은 가운데 모달 · 저장은 한 번 */
  const fn = grab(finish, 'fxpApplyAllPicked');
  assert.match(fn, /hhConfirm\(/);
  assert.match(fn, /saveProposal\(/);
  /* 같은 품목 판단: 같은 항목 키 · 같은 품목 이름(도배=벽지) */
  assert.match(finish, /FX_NOUN_SYN = \{ '도배': '벽지', '마루': '바닥재' \}/);
  assert.match(finish, /function fxSameItemName\(/);
  /* 390px 두 줄 배치 */
  const css = read('public/css/app.css');
  assert.match(css, /@media \(max-width:520px\)\{\s*\.fxp-ebar\{display:grid/);
});

/* 데이터 수집 작업의 실제 패치(SMC 천장 5종)가 `욕실 천장재` 에 걸리고 `이너솔` 칸에는 안 섞이는지 */
const SMC_PATCH = new URL('../data/v4036-smc-ceiling.json', import.meta.url);
test('SMC 천장 패치 5종이 `욕실 천장재` 에 걸리고 `이너솔` 칸에는 안 섞인다', { skip: !existsSync(SMC_PATCH) }, () => {
  const patch = JSON.parse(readFileSync(SMC_PATCH, 'utf8'));
  const ino = ctx.FIN_ITEMS.bath.find((it) => it.k === 'inosol');
  const ceil = ctx.FIN_ITEMS.bath.find((it) => it.k === 'ceil');
  const hit = (fs, raw) => fs.some((f) => ctx.matLinkMatch(ctx.normMat(raw, false), f));
  for (const it of patch.items){
    assert.ok(hit(ceil.f, it), it.name + ' 가 욕실 천장재에 안 걸린다');
    assert.ok(!hit(ino.f, it), it.name + ' 가 이너솔 칸에 섞인다');
  }
});

/* 데이터 수집 작업의 실제 패치(data/v4036-inosol.json) 3종이 그대로 걸리는지 */
const INOSOL_PATCH = new URL('../data/v4036-inosol.json', import.meta.url);
test('이너솔 데이터 패치 3종(이노솔·바리솔·미러솔)이 `이너솔` 칸에 걸리고 SMC 칸에는 안 섞인다', { skip: !existsSync(INOSOL_PATCH) }, () => {
  const patch = JSON.parse(readFileSync(INOSOL_PATCH, 'utf8'));
  const ino = ctx.FIN_ITEMS.bath.find((it) => it.k === 'inosol');
  const ceil = ctx.FIN_ITEMS.bath.find((it) => it.k === 'ceil');
  const hit = (fs, raw) => fs.some((f) => ctx.matLinkMatch(ctx.normMat(raw, false), f));
  assert.equal(patch.items.length, 3);
  for (const it of patch.items){
    assert.ok(hit(ino.f, it), it.name + ' 가 이너솔 칸에 안 걸린다');
    assert.ok(!hit(ceil.f, it), it.name + ' 가 욕실 천장재(SMC)에 섞인다');
  }
});

/* ================= v40.38 — 조명 종류 아래 `스위치` · `콘센트` =================
   대표 지시: 2번 종류에 `조명` 이 있는 공간은 3번 자재 선택에 스위치 · 콘센트를 각각 따로 두고,
   조명 항목은 조명 자재만 건다. 새 현장 기본 가이드(PROP_SPACES)도 같은 구성을 쓴다. */
test('조명 종류가 있는 모든 공간의 3 자재 선택에 스위치 · 콘센트가 따로 있고 제 분류만 건다', () => {
  const withLight = ['entry', 'living', 'kitchen', 'master', 'room', 'balcony'];
  for (const kind of withLight) {
    const rows = itemsOf(kind, '조명');
    assert.ok(rows.length >= 3, kind + ' 조명 종류에 항목이 3개 미만이다');
    const sw = rows.find((it) => it.label === '스위치');
    const out = rows.find((it) => it.label === '콘센트');
    assert.ok(sw, kind + ' 조명 종류에 `스위치` 항목이 없다');
    assert.ok(out, kind + ' 조명 종류에 `콘센트` 항목이 없다');
    assert.equal(sw.k, 'switch', kind + ' 스위치 슬롯 키');
    assert.equal(out.k, 'outlet', kind + ' 콘센트 슬롯 키');
    same(sw.f, [{ cat: 'switch' }], kind + ' 스위치 조건');
    same(out.f, [{ cat: 'outlet' }], kind + ' 콘센트 조건');
    /* 조명 항목 자체에는 조명 자재만 — 스위치·콘센트가 섞이지 않는다 */
    for (const it of rows) {
      if (it === sw || it === out) continue;
      assert.ok((it.f || []).length >= 1, kind + '.' + it.k + ' 조명 항목에 조건이 비었다');
      assert.ok(it.f.every((f) => f.cat === 'lighting'), kind + '.' + it.k + ' 에 조명 아닌 분류가 섞였다');
    }
  }
});

test('조명 종류가 없는 공간(욕실)에는 스위치 · 콘센트를 만들지 않는다', () => {
  assert.ok(!ctx.FIN_ITEMS.bath.some((it) => it.g === '조명'), '욕실에 조명 종류가 생겼다');
});

test('스위치 · 콘센트 이름은 제 분류로, 조명은 조명만 자동 적용 조건이 걸린다', () => {
  same(ctx.finAutoFilters('스위치', '조명', 'entry'), [{ cat: 'switch' }]);
  same(ctx.finAutoFilters('콘센트', '조명', 'living'), [{ cat: 'outlet' }]);
  same(ctx.finAutoFilters('조명', '조명', 'balcony'), [{ cat: 'lighting' }]);
  same(ctx.finAutoFilters('월패드', '조명', 'master'), [{ cat: 'lighting' }]);
  /* 두 낱말이 겹치면 더 구체적인 스위치·콘센트가 이긴다 */
  same(ctx.finAutoFilters('조명 스위치', '조명', 'kitchen'), [{ cat: 'switch' }]);
  same(ctx.finAutoFilters('조명콘센트', '조명', 'kitchen'), [{ cat: 'outlet' }]);
  same(ctx.SLOT_FILTER.switch, { cat: 'switch' });
  same(ctx.SLOT_FILTER.outlet, { cat: 'outlet' });
  same(ctx.SLOT_FILTER.light, { cat: 'lighting' });
  same(ctx.SLOT_FILTER.wallpad, { cat: 'lighting' });
});

test('새 현장 기본 가이드(PROP_SPACES)에도 조명 종류 아래 스위치 · 콘센트가 있다', () => {
  const sp = (k) => ctx.PROP_SPACES.find((s) => s.key === k);
  for (const k of ['entry', 'living', 'kitchen', 'lbalcony', 'kbalcony']) {
    const rows = (sp(k).palette || []).concat(sp(k).products || []);
    assert.ok(rows.some((x) => x[0] === 'switch'), k + ' 기본 구성에 스위치가 없다');
    assert.ok(rows.some((x) => x[0] === 'outlet'), k + ' 기본 구성에 콘센트가 없다');
  }
  for (const k of ['entrance', 'middle', 'master']) {
    const rows = (sp(k).palette || []).concat(sp(k).products || []);
    assert.ok(rows.some((x) => x[0] === 'switch'), k + ' 기본 구성에 스위치가 없다');
    assert.ok(rows.some((x) => x[0] === 'outlet'), k + ' 기본 구성에 콘센트가 없다');
  }
});

/* ================= v40.39 — 대표 지시 ================= */

test('포인트타일 항목은 모자이크 계열 중 400mm 이하만 건다', () => {
  const rows = itemsOf('bath', '타일');
  const point = rows.find((it) => it.label === '포인트타일');
  assert.ok(point, '포인트타일 항목이 없다');
  same(point.f[0].subs, ['모자이크', '수입·모자이크·특수타일']);
  assert.equal(point.f[0].maxMm, 400, '포인트타일 규격 상한이 없다');
  same(ctx.SLOT_FILTER.pointtile, { cat: 'tile', subs: ['모자이크', '수입·모자이크·특수타일'], maxMm: 400, subLabel: '포인트타일' });
  /* 이름으로 만드는 자동 조건도 같은 상한을 건다 */
  const auto = ctx.finAutoFilters('포인트타일', '타일', 'lbath');
  assert.equal(auto[0].maxMm, 400);
});

test('포인트타일 필터 — 큰 판·규격 미상은 빼고 작은 모자이크·펜타일만 남는다', () => {
  const f = ctx.SLOT_FILTER.pointtile;
  const hit = (m) => ctx.matLinkMatch(Object.assign({ category: 'tile' }, m), f);
  /* 실제 카탈로그에서 온 예 */
  assert.equal(hit({ subType: '모자이크', name: '모자이크님버스', spec: '12T · 760 × 3,680mm' }), false, '스타론 대형 시트가 걸린다');
  assert.equal(hit({ subType: '수입·모자이크·특수타일', name: 'LIMESTONE WHITE', spec: '1600×3200mm' }), false, '1,600×3,200 대형 포세린이 걸린다');
  assert.equal(hit({ subType: '수입·모자이크·특수타일', name: 'POLY STONE', spec: '' }), false, '규격 미상 수입 시리즈가 걸린다');
  assert.equal(hit({ subType: '수입·모자이크·특수타일', name: '카파 민트 KAPPA MINT', spec: '50x200mm' }), true, '펜타일이 빠진다');
  assert.equal(hit({ subType: '수입·모자이크·특수타일', name: '마르게리타 콘 MARGHERITA CONES', spec: '205x205mm' }), true, '패치워크 타일이 빠진다');
  assert.equal(hit({ subType: '모자이크', name: '레트로 에스큐4', spec: '306x306mm' }), true, '306 모자이크 시트가 빠진다');
  /* 벽·바닥타일 슬롯은 그대로 — 이 필터에 걸리지 않는다 */
  assert.equal(hit({ subType: '600×1200 대형 포세린', name: '대형', spec: '600x1200mm' }), false);
  assert.equal(hit({ subType: '300×300 바닥타일', name: '바닥', spec: '300x300mm' }), false);
  /* 규격 계산: 쉼표·소수·mm 표기를 모두 읽는다 */
  assert.equal(ctx.matMaxSideMm({ spec: '12T · 760 × 3,680mm' }), 3680);
  assert.equal(ctx.matMaxSideMm({ spec: '50x200mm' }), 200);
  assert.equal(ctx.matMaxSideMm({ spec: '12.5x37.5mm / (1Sheet = 300x300mm)' }), 300);
  assert.equal(ctx.matMaxSideMm({ spec: '' }), 0);
});

test('욕실 `마감재` 의 자재 선택에 `방문하드웨어` 가 문·문틀 필름 다음에 있다', () => {
  const rows = itemsOf('bath', '마감재');
  const h = rows.find((it) => it.k === 'handle');
  assert.ok(h, '욕실 마감재에 방문하드웨어가 없다');
  assert.equal(h.label, '방문하드웨어');
  same(h.f, [{ cat: 'handle' }]);
  assert.equal(rows[rows.length - 1].k, 'handle', '방문하드웨어가 마감재 맨 뒤가 아니다');
  same(ctx.SLOT_FILTER.handle, { cat: 'handle' });
  /* 새 현장 기본 가이드(거실욕실·예전 욕실)에도 방문하드웨어가 있다 */
  const lb = ctx.PROP_SPACES.find((s) => s.key === 'lbath');
  assert.ok(lb.palette.some((x) => x[0] === 'handle'), '거실욕실 기본 구성에 방문하드웨어가 없다');
  assert.ok(ctx.SPACE_CATS.bath.indexOf('handle') >= 0, 'SPACE_CATS.bath 에 handle 이 없다');
});

test('자재 고르기 브랜드 줄은 브랜드가 하나뿐이어도 보여 준다', () => {
  const fn = grab(events, 'mpBrandStripHTML');
  assert.ok(!/order\.length\s*<\s*2/.test(fn), '브랜드 1개면 숨기는 조건이 남아 있다');
  assert.match(fn, /if \(!order\.length\) return '';/);
  assert.match(fn, /b === '공통'/, '브랜드 없는 공통만 있는 칸은 걸러야 한다');
});


