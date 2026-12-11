// v41.7 — 견적서 진입할 때마다 현장선택 팝업
//   버그: 한 번 현장 견적서를 열면, 나갔다가 다시 들어와도 팝업 없이 처음 연 견적서의
//   편집 화면으로 곧장 복귀했다. 원인은 (1) 재진입해도 EST.view='edit' + EST.draft 가 남아
//   renderEstimateView 의 편집 분기가 목록·팝업 렌더보다 먼저 반환한 것.
//   수정: 신선한 진입(탭 전환)에서만 부르는 estSiteGateReset 이 게이트를 올리는 김에
//   편집 화면을 목록으로 되돌린다(저장 대기는 est-back 과 같이 estSave 로 먼저 흘려보냄).
//   ① 구조: 게이트 리셋이 목록 복귀를 포함하고, 호출처는 탭 전환 한 곳뿐이다(내부 재렌더는 못 건드림).
//   ② 동작: 편집 중 재진입 → 목록 + 게이트, 저장 대기는 먼저 저장, 목록에서는 게이트만.
//   ③ 반복: 골라서 열고 → 나가고 → 다시 들어오는 흐름을 두 번 돌려도 매번 목록+팝업 준비가 된다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import vm from 'node:vm';

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const est = read('public/js/app-estimate.js');
const events = read('public/js/app-events.js');

const fn = (src, name) => {
  const i = src.indexOf('function ' + name + '(');
  assert.ok(i >= 0, name + ' 함수가 없습니다');
  const j = src.indexOf('\nfunction ', i + 1);
  return src.slice(i, j < 0 ? src.length : j);
};

test('구조 — 게이트 리셋이 편집 화면을 목록으로 되돌리고 게이트를 올린다', () => {
  const reset = fn(est, 'estSiteGateReset');
  assert.match(reset, /EST\.siteGate = true/, '게이트를 올려야 합니다');
  assert.match(reset, /EST\.view = 'list'/, '편집 화면을 목록으로 되돌려야 합니다');
  assert.match(reset, /EST\.draft = null/, '열어 둔 초안을 내려놔야 합니다');
  assert.match(reset, /if \(EST\.dirty\) estSave\(\)/, '저장 대기 중인 변경은 먼저 저장해야 합니다');
});

test('구조 — 게이트 리셋의 호출처는 탭 전환(신선한 진입) 한 곳뿐이다', () => {
  assert.match(events, /nextTab === 'estimate' && typeof estSiteGateReset === 'function'\) estSiteGateReset\(\);/,
    '견적 탭에 새로 들어올 때 게이트 리셋이 불려야 합니다');
  /* 정의 파일(app-estimate.js) 밖에서는 탭 전환이 있는 app-events.js 한 파일에서만,
     그것도 typeof 확인 + 호출이 한 줄에 함께 있는 형태로만 나타나야
     섹션 안 재렌더가 게이트를 올릴 수 없다 */
  const dir = new URL('../public/js/', import.meta.url);
  for (const f of readdirSync(dir)) {
    if (!f.endsWith('.js') || f === 'app-estimate.js') continue;
    const src = readFileSync(new URL(f, dir), 'utf8');
    const hits = (src.match(/estSiteGateReset/g) || []).length;
    if (f === 'app-events.js') assert.equal(hits, 2, 'app-events.js에는 typeof 확인 + 호출 2회만 있어야 합니다 (실측 ' + hits + ')');
    else assert.equal(hits, 0, f + '에서는 게이트 리셋을 건드리면 안 됩니다 (실측 ' + hits + ')');
  }
  assert.equal((est.match(/function estSiteGateReset\(/g) || []).length, 1, '정의는 한 곳뿐이어야 합니다');
  /* 내부 재렌더 경로는 편집 분기(입력 보호)를 유지하고, 팝업은 목록 분기에서만 뜬다 */
  const view = fn(est, 'renderEstimateView');
  assert.match(view, /if \(EST\.view === 'edit' && EST\.draft\)\{/, '편집 중 재렌더 보호 분기가 유지돼야 합니다');
  assert.match(view, /if \(EST\.siteGate\) estSitePickOpen\(\);/, '팝업은 목록 렌더 뒤에 떠야 합니다');
});

function loadReset(EST) {
  const ctx = { EST, saved: 0, estSave() { ctx.saved++; } };
  vm.createContext(ctx);
  vm.runInContext(fn(est, 'estSiteGateReset'), ctx);
  return ctx;
}

test('동작 — 편집 중 재진입하면 목록으로 돌아오고 게이트가 올라간다', () => {
  const ctx = loadReset({ view: 'edit', id: 'est_1', draft: { id: 'est_1', items: [] }, dirty: false, siteGate: false });
  ctx.estSiteGateReset();
  assert.equal(ctx.EST.view, 'list');
  assert.equal(ctx.EST.draft, null);
  assert.equal(ctx.EST.id, '');
  assert.equal(ctx.EST.siteGate, true);
  assert.equal(ctx.saved, 0, '저장 대기가 없으면 저장하지 않습니다');
});

test('동작 — 저장 대기 중인 편집은 목록으로 돌아가기 전에 먼저 저장한다', () => {
  const ctx = loadReset({ view: 'edit', id: 'est_1', draft: { id: 'est_1', items: [] }, dirty: true, siteGate: false });
  ctx.estSiteGateReset();
  assert.equal(ctx.saved, 1, 'est-back 과 같이 저장부터 흘려보내야 합니다');
  assert.equal(ctx.EST.view, 'list');
  assert.equal(ctx.EST.siteGate, true);
});

test('동작 — 목록에서 재진입하면 게이트만 올라간다', () => {
  const ctx = loadReset({ view: 'list', id: '', draft: null, dirty: false, siteGate: false });
  ctx.estSiteGateReset();
  assert.equal(ctx.EST.view, 'list');
  assert.equal(ctx.EST.siteGate, true);
  assert.equal(ctx.saved, 0);
});

test('반복 — 현장을 골라 열고 나갔다 들어오기를 반복해도 매번 목록+팝업 준비가 된다', () => {
  const ctx = loadReset({ view: 'list', id: '', draft: null, dirty: false, siteGate: true });
  for (let round = 0; round < 2; round++) {
    /* 팝업에서 현장을 골라 견적서를 연 상태를 흉내낸다 (estOpenEditor + 팝업 닫힘) */
    ctx.EST.view = 'edit';
    ctx.EST.id = 'est_site' + round;
    ctx.EST.draft = { id: 'est_site' + round, items: [] };
    ctx.EST.siteGate = false;
    /* 다른 화면으로 나갔다가 견적 탭으로 다시 들어온다 */
    ctx.estSiteGateReset();
    assert.equal(ctx.EST.view, 'list', round + '번째 재진입도 목록이어야 합니다');
    assert.equal(ctx.EST.draft, null, round + '번째 재진입도 이전 초안이 없어야 합니다');
    assert.equal(ctx.EST.siteGate, true, round + '번째 재진입도 팝업이 떠야 합니다');
  }
});
