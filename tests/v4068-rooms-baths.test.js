// v40.68(#41240) — 견적서 방 개수·욕실 개수 변동 즉시 반영.
// 화면 동작은 tools/v4068-rooms-baths.mjs(로컬 목 서버 + 헤드리스 크롬)로 확인하고,
// 여기서는 ① 방·욕실 수를 바꾸면 34평 기본 76개 중 door(방+욕실)·bath(욕실) 품목 수량이
//           규칙대로 바로 다시 계산되는지(욕실 타일 박스 포함)
//          ② 평형 반영 줄에 `- N +` 스텝퍼가 있고 누르면 저장·즉시 반영 코드로 이어지는지
//          ③ 판 번호가 v40.68 로 맞는지는 v4066·v4067 시험에서 함께 본다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const est = readFileSync(new URL('../public/js/app-estimate.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../public/css/estimate.css', import.meta.url), 'utf8');

const fn = (name) => {
  const i = est.indexOf('function ' + name + '(');
  assert.ok(i >= 0, name + ' 함수가 없습니다');
  const j = est.indexOf('\nfunction ', i + 1);
  return est.slice(i, j < 0 ? est.length : j);
};

const ctx = {};
const from = est.indexOf('var QA_EPY_RATIO');
const to = est.indexOf('function qaGuideQty');
assert.ok(from > 0 && to > from, 'QA_T34 표를 찾지 못했습니다');
vm.runInNewContext(
  est.slice(from, to) + '\nthis.QA_T34 = QA_T34; this.qaTmplQty = qaTmplQty; this.QA_PRESETS = QA_PRESETS; this.QA_CNT = QA_CNT;',
  ctx
);
const { QA_T34, qaTmplQty, QA_PRESETS, QA_CNT } = ctx;
const by = Object.fromEntries(QA_T34.map((r) => [r.id, r]));
const q = (id, py, rooms, baths) => qaTmplQty(by[id], py, rooms, baths);

test('방을 늘리면 방문·문틀·손잡이 수량이 즉시 그 수에 맞춰진다', () => {
  // 34평 기준 방3+욕실2=5 → 문 품목 5세트. 방4면 6, 방5면 7.
  for (const id of ['e026', 'e184', 'e516']) {
    assert.equal(q(id, 34, 3, 2), 5, id + ' 방3+욕실2 = 5');
    assert.equal(q(id, 34, 4, 2), 6, id + ' 방4+욕실2 = 6');
    assert.equal(q(id, 34, 5, 2), 7, id + ' 방5+욕실2 = 7');
  }
  // 방을 줄여도 1세트 밑으로 내려가지 않는다
  assert.equal(q('e184', 34, 1, 1), 2, '방1+욕실1 = 2');
});

test('욕실을 줄이면 욕실 품목·욕실 타일 박스가 그 수에 맞춰진다', () => {
  // 욕실 1곳
  for (const id of ['e211', 'e253', 'e268', 'e270', 'e272', 'e274', 'e276', 'e292', 'e281', 'e283', 'e267', 'e286', 'e037', 'e021']) {
    assert.equal(q(id, 34, 3, 1), 1, id + ' 욕실 1곳 = 1');
  }
  assert.equal(q('e530', 34, 3, 1), 10, '거실욕실 타일 20박스 ÷ 2 × 1');
  assert.equal(q('e533', 34, 3, 1), 9, '안방욕실 타일 17박스 ÷ 2 × 1 = 8.5 → 9');
  // 욕실 3곳
  for (const id of ['e211', 'e268', 'e270', 'e283', 'e292', 'e281', 'e267', 'e286', 'e253', 'e037']) {
    assert.equal(q(id, 34, 3, 3), 3, id + ' 욕실 3곳 = 3');
  }
  assert.equal(q('e530', 34, 3, 3), 30, '거실욕실 타일 20박스 × 3곳/2');
  assert.equal(q('e533', 34, 3, 3), 26, '안방욕실 타일 17 ÷ 2 × 3 = 25.5 → 26');
  // 5곳까지
  assert.equal(q('e211', 34, 3, 5), 5);
  assert.equal(q('e530', 34, 3, 5), 50);
});

test('방을 늘려도 욕실 품목·평수 품목은 그대로, 욕실을 늘려도 평수 품목은 그대로다', () => {
  assert.equal(q('e530', 34, 6, 2), 20, '방 수는 욕실 타일에 영향 없음');
  assert.equal(q('e211', 34, 6, 2), 2);
  assert.equal(q('e001', 34, 8, 5), 34, '방·욕실을 늘려도 설계·도배는 평수 그대로');
  assert.equal(q('e368', 24, 2, 1), 24);
  assert.equal(q('e141', 42, 5, 3), 33, '창호는 평수 비례 그대로');
});

test('평형 버튼과 방·욕실 기본값은 네 평형 모두 서로 맞는다', () => {
  assert.equal(Object.keys(QA_PRESETS).sort().join(','), '24,34,38,42');
  assert.equal(QA_PRESETS[34].rooms, 3);
  assert.equal(QA_PRESETS[38].rooms, 4);
  assert.equal(QA_PRESETS[42].rooms, 4);
  for (const p of [24, 34, 38, 42]) assert.equal(QA_PRESETS[p].baths, 2);
  // 34평에서 기본값을 쓰면 대표님 견적서 수량 그대로
  for (const r of QA_T34) assert.equal(qaTmplQty(r, 34, 3, 2), r.q, r.id + ' 34평 기본값');
});

test('스텝퍼 범위는 방 1~8개 · 욕실 1~5곳이다', () => {
  assert.equal(JSON.stringify(QA_CNT.rooms), JSON.stringify([1, 8]), '방 1~8개');
  assert.equal(JSON.stringify(QA_CNT.baths), JSON.stringify([1, 5]), '욕실 1~5곳');
  const set = fn('qaSetCount');
  assert.match(set, /Math\.max\(lim\[0\], Math\.min\(lim\[1\]/, '범위를 벗어나지 않게 막아야 합니다');
  assert.match(set, /e\.qa\[key\] = v/, '바꾼 개수는 견적서(e.qa)에 바로 써야 합니다');
  assert.match(set, /qaCountApply\(e\)/, '바꾸면 담긴 품목 수량을 다시 계산해야 합니다');
  assert.match(set, /estQueueSave\(\)/, '바꾸면 저장해야 합니다');
  assert.match(set, /qaCountSync\(\)/, '화면 숫자·합계를 그 자리에서 맞춰야 합니다');
});

test('방·욕실을 바꾸면 34평 기본 76개와 자동 줄 수량을 다시 계산한다', () => {
  const apply = fn('qaCountApply');
  assert.match(apply, /QA34\[l\.id\]/, '기본 표 품목을 id 로 찾아야 합니다');
  assert.match(apply, /qaTmplQty\(r, py, rooms, baths\)/, '방·욕실 수로 수량을 다시 계산해야 합니다');
  assert.match(apply, /!l\.qa\) return/, '기본 표에 없는 줄은 자동(qa) 줄만 건드려야 합니다(직접 고친 줄 보호)');
  const sync = fn('qaCountSync');
  assert.match(sync, /data-qa-cnt/, '스텝퍼 숫자를 다시 써야 합니다');
  assert.match(sync, /\.qa-chips span/, '기준 칩(방·욕실)도 다시 써야 합니다');
  assert.match(sync, /estSyncQaTag/, '줄마다 `자동 · 방 4·욕실 3` 태그도 맞춰야 합니다');
  assert.match(sync, /estRefreshNumbers\(\)/, '줄 금액·소계·합계를 한 번에 맞춰야 합니다');
});

test('평형 반영 줄에 방·욕실 스텝퍼가 바로 보이고 누르면 est-cnt 로 간다', () => {
  const row = fn('qaPresetRowHTML');
  assert.match(row, /qa-cnts/, '방·욕실 스텝퍼 줄이 있어야 합니다');
  assert.match(row, /data-act="est-cnt" data-k="' \+ k \+ '" data-d="' \+ d \+ '"/, '누르면 est-cnt 동작');
  assert.match(row, /data-qa-cnt="' \+ k \+ '"/, '숫자를 다시 쓰려면 표식이 필요합니다');
  assert.match(row, /QA_CNT\[k\]/, '범위는 QA_CNT 를 써야 합니다');
  const act = est.slice(est.indexOf("case 'est-cnt'"), est.indexOf("case 'est-qa-guide'"));
  assert.match(act, /qaSetCount\(el\.getAttribute\('data-k'\)/, '스텝퍼 누름 → qaSetCount');
  // 기준 수정(`est-qa-edit`)을 열지 않아도 보이는 줄이라야 한다
  const bar = fn('qaBarHTML');
  assert.match(bar, /qaPresetRowHTML\(\)/, '세 상태(사용·정지·평형 없음) 모두에서 스텝퍼가 보여야 합니다');
  assert.equal((bar.match(/qaPresetRowHTML\(\)/g) || []).length, 1, 'pys 한 번만 만들어 세 상태에 함께 씁니다');
});

test('스텝퍼 모양 — 웜 아이보리·브라운 톤, 휴대폰에서 한 줄에 들어간다', () => {
  assert.match(css, /\.qa-pys \.qa-cnts\{/);
  assert.match(css, /\.qa-pys \.qa-cnt button\{/);
  assert.match(css, /\.qa-pys \.qa-cnt button\[disabled\]\{/);
  const mob = css.slice(css.indexOf('v40.68'));
  assert.match(mob, /@media \(max-width:900px\)/, '휴대폰 배치 규칙이 있어야 합니다');
});

test('같은 평형 버튼을 다시 눌러도 맞춰 둔 방·욕실 수는 그대로 둔다', () => {
  const apply = fn('qaApplyPreset');
  assert.match(apply, /keepCnt/, '이미 그 평형인지 살펴야 합니다');
  assert.match(apply, /e\.qa\.rooms = keepRooms > 0/, '같은 평형이면 방 수를 지킨다');
  assert.match(apply, /e\.qa\.baths = keepBaths > 0/, '같은 평형이면 욕실 수를 지킨다');
});

test('기본 표에 없는 다른 타일 디자인도 욕실 수에 따라 박스 수가 바뀐다', () => {
  const rule = est.slice(est.indexOf('function qaRule('), est.indexOf('/* 새로 담는 줄에 자동 수량을 넣는다'));
  assert.match(rule, /QA_TILE_GUIDE\[id\] \/ 2 \* \(b\.baths \|\| 2\)/, '욕실 2곳 기준 박스 수를 욕실 수로 비례');
  assert.match(rule, /욕실 수에 맞춰|욕실 ' \+ b\.baths \+ '곳/, '근거에도 욕실 수를 적어야 합니다');
});
