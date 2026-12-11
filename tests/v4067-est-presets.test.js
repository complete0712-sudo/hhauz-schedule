// v40.67(#40966·#40969) — 견적서 `34평 기본` + `24 · 34 · 38 · 42평` 원클릭 반영.
// 화면 동작은 tools/v4067-presets.mjs(로컬 목 서버 + 헤드리스 크롬)로 확인하고,
// 여기서는 ① 34평 기본 표가 대표님 견적서(est_mxgtgxkb129, 76개 품목)와 같은지
//          ② 평수 비례·고정 품목 규칙이 34평에서 정확히 기준값이 되는지
//          ③ 버튼·반영 코드가 실제로 그 표를 쓰는지 소스로 지킨다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const est = readFileSync(new URL('../public/js/app-estimate.js', import.meta.url), 'utf8');
const sw = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');
const html = (p) => readFileSync(new URL('../public/' + p, import.meta.url), 'utf8');

const fn = (name) => {
  const i = est.indexOf('function ' + name + '(');
  assert.ok(i >= 0, name + ' 함수가 없습니다');
  const j = est.indexOf('\nfunction ', i + 1);
  return est.slice(i, j < 0 ? est.length : j);
};

/* 34평 기본 표 + 수량 규칙만 떼어 내 실제 코드로 계산한다. */
const ctx = {};
const from = est.indexOf('var QA_EPY_RATIO');
const to = est.indexOf('function qaGuideQty');
assert.ok(from > 0 && to > from, 'QA_T34 표를 찾지 못했습니다');
vm.runInNewContext(est.slice(from, to) + '\nthis.QA_T34 = QA_T34; this.qaTmplQty = qaTmplQty; this.QA_PRESETS = QA_PRESETS;', ctx);
const { QA_T34, qaTmplQty, QA_PRESETS } = ctx;

test('34평 기본 표는 대표님 견적서 그대로(v41.4 항목 정리 후 73줄) · 단가·수량이 채워져 있다', () => {
  /* v41.4 — 욕실 철거 2줄→1 · 전기·액세서리 철거 2줄→1 · 청소건 → 액세서리 세트: 76 → 73줄, 금액 합은 그대로 */
  assert.equal(QA_T34.length, 73, '기본 표는 73줄이어야 합니다');
  const ids = QA_T34.map((r) => r.id);
  assert.equal(new Set(ids).size, 73, '같은 품목이 두 번 들어 있습니다');
  for (const r of QA_T34) {
    assert.ok(r.name && r.unit && r.trade, r.id + ' 품목명·단위·공종이 비었습니다');
    assert.ok(r.q > 0, r.id + ' 수량이 없습니다');
    assert.ok(r.s > 0 && r.c > 0, r.id + ' 단가/원가가 없습니다');
    assert.ok(['lin', 'fix', 'bath', 'door'].includes(r.k), r.id + ' 수량 규칙(k)이 잘못됐습니다');
  }
  /* 대표님 견적서에서 단가를 직접 고친 품목 — 단가DB(19.4만/26.2만/3.2만)가 아니라 견적서 값이어야 한다. */
  const by = Object.fromEntries(QA_T34.map((r) => [r.id, r]));
  assert.equal(by.e141.s, 242000, '발코니 단창은 견적서 단가 242,000');
  assert.equal(by.e144.s, 152000, '실내 이중창은 견적서 단가 152,000');
  assert.equal(by.e507.s, 12000, 'T5 간접조명은 견적서 단가 12,000');
  /* 단가DB 에 없는 직접 입력 품목(신발장)도 표에 남아 있어야 76개가 그대로 담긴다. */
  assert.ok(by.elmxgu3bu97449 && by.elmxgu3bu97449.name === '신발장', '직접 입력 품목이 빠졌습니다');
});

test('34평에서 73줄 수량이 기준값과 정확히 같다', () => {
  const P = QA_PRESETS[34];
  for (const r of QA_T34) {
    assert.equal(qaTmplQty(r, 34, P.rooms, P.baths), r.q, r.id + ' 34평 수량이 기준값과 다릅니다');
  }
});

test('평형을 바꾸면 면적·길이 품목은 비례, 개소 품목은 그대로다', () => {
  const by = Object.fromEntries(QA_T34.map((r) => [r.id, r]));
  const q = (id, py) => qaTmplQty(by[id], py, QA_PRESETS[py].rooms, QA_PRESETS[py].baths);
  for (const [id, want] of [['e001', [24, 34, 38, 42]], ['e022', [24, 34, 38, 42]], ['e368', [24, 34, 38, 42]]]) {
    assert.deepEqual([24, 34, 38, 42].map((p) => q(id, p)), want, id + ' 는 평수 그대로여야 합니다(평 단위)');
  }
  assert.equal(q('e141', 24), 19, '발코니 단창 27㎡ × 24/34');
  assert.equal(q('e141', 42), 33);
  assert.equal(q('e027', 24), 48, '몰딩·걸레받이 철거 68m × 24/34');
  /* 개소·세트 품목은 평수가 바뀌어도 그대로 */
  for (const id of ['e505', 'e123', 'e519', 'e007', 'e471', 'e311']) {
    assert.equal(q(id, 24), by[id].q, id + ' 는 고정 개소 품목');
    assert.equal(q(id, 42), by[id].q, id + ' 는 고정 개소 품목');
  }
  /* 욕실 품목은 욕실 수(네 평형 모두 2곳)에 맞춰 그대로 */
  for (const id of ['e211', 'e268', 'e270', 'e283', 'e530', 'e533']) {
    assert.equal(q(id, 24), by[id].q, id + ' 는 욕실 수 기준');
  }
  /* 방 4개인 38·42평은 문 품목이 6세트 */
  assert.equal(q('e184', 38), 6);
  assert.equal(q('e184', 42), 6);
  assert.equal(q('e184', 24), 5, '24평(방3+욕실2)은 5세트');
  /* 1.2m 신발장 같은 소수 수량은 소수 한 자리로 */
  assert.equal(q('elmxgu3bu97449', 24), 0.8);
  assert.equal(q('elmxgu3bu97449', 34), 1.2);
});

test('34평 73줄 공급가 합계(정리 전 76개와 같음)는 55,938,000원(1,000원 올림)', () => {
  const sum = QA_T34.reduce((a, r) => a + Math.ceil((r.q * r.s) / 1000) * 1000, 0);
  assert.equal(sum, 55938000);
});

test('평형 버튼·반영 코드가 기본 표를 쓴다', () => {
  const act = est.slice(est.indexOf("case 'est-py'"), est.indexOf("case 'est-qa-guide'"));
  assert.match(act, /qaApplyPreset\(pv\)/, '버튼은 qaApplyPreset 을 불러야 합니다');
  const apply = fn('qaApplyPreset');
  assert.match(apply, /QA_T34\.forEach/, '기본 76개 표를 돌아야 합니다');
  assert.match(apply, /l\.id === r\.id/, '이미 담긴 줄은 id 로 찾아 수량만 맞춰야 합니다(중복 방지)');
  assert.match(apply, /line\.sale = r\.s; line\.cost = r\.c/, '단가·원가도 견적서 값으로 맞춰야 합니다');
  assert.match(apply, /qaSyncSmps\(e, true\)/, '라인조명·마그네틱이 있으면 SMPS 도 함께 맞춰야 합니다');
  assert.match(apply, /e\.pyeong = P\.py \+ '평' \+ tail/, '평형 글자를 그 평수로 바꿔야 합니다');
  assert.match(apply, /estQueueSave\(\)/, '누르면 바로 저장해야 합니다');
  const row = fn('qaPresetRowHTML');
  for (const p of [24, 34, 38, 42]) assert.match(row, new RegExp('\\[24, 34, 38, 42\\]'), '네 평형 버튼');
  assert.match(fn('qaBarHTML'), /qaPresetRowHTML\(\)/, '품목 화면 맨 위에 평형 버튼 줄이 있어야 합니다');
});

test('판 번호 v41.15 — 화면·서비스워커·매니페스트가 같다', () => {
  assert.match(sw, /const CACHE = 'ohu-schedule-v41\.15'/);
  for (const p of ['admin.html', 'index.html', 'partner.html']) {
    const vs = [...html(p).matchAll(/\/(?:js|css)\/[\w.-]+\?v=([\w.-]+)/g)].map((m) => m[1]);
    assert.ok(vs.length >= 10);
    assert.equal(new Set(vs).size, 1, p + ' 의 ?v= 판이 서로 다릅니다: ' + [...new Set(vs)].join(', '));
    assert.equal(vs[0], '41.15', p + ' 판 번호가 41.15 가 아닙니다');
  }
  const mf = JSON.parse(html('manifest.json'));
  const icons = mf.icons.map((i) => i.src).join(' ');
  assert.match(icons, /\?v=41\.15/, '매니페스트 아이콘 판');
});
