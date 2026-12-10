// v40.74 — ① 현장 사진 등록 안내 팝업(대표님 시안 2026-12-10 · #42058)
//           ② 02. 선택 공간 상세 정리 — `메테리얼 인식하기` 하나 + 줄마다 [변경] (#42080)
//           ③ 옛 `공간별 메테리얼 적용`(sdmStripHTML · .sdm-strip) 잔여 코드 정리 (#42069)
//   실제 픽셀·누름 검증은 tools/v4074-local.mjs(로컬) · tools/v4074-live.mjs(배포본)이 맡는다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const CORE = read('public/js/app-core.js');
const EVENTS = read('public/js/app-events.js');
const SAMDO = read('public/js/app-samdo.js');
const CSS = read('public/css/app.css');
const SAMDO_CSS = read('public/css/samdo.css');

/* ---------- 제안서 화면 블록을 가짜 전역 위에서 그대로 부른다 ---------- */
const START = CORE.indexOf('var PPP_STEPS');
const END = CORE.indexOf('function propPageNoHTML(');
assert.ok(START > 0 && END > START, '제안서 화면 블록을 찾지 못했습니다');
const BLOCK = CORE.slice(START, END);

function sandbox() {
  const sb = {
    esc: (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])),
    matImageSrc: (v) => (v ? '/api/photo?id=' + v : ''),
    matSwatchHTML: () => '<span class="mat-sw"></span>',
    spacesOf: (p) => (p && p.__spaces) || [],
    slotsOf: (p, sp) => (p && p.__slots && p.__slots[sp.key]) || [],
    propSlotOf: (p, key, item) => ({ brand: '예림', name: '제품' + item, image: 'img' }),
    manualOf: () => [],
    proposalOf: (s) => (s && s.proposal) || {},
    finFiltersOf: () => ({ f: [] }),
    currentSite: () => null,
    state: { ppSpace: '', ppMatMore: false, pppPhotoAuto: '' },
    document: undefined,
    window: { matchMedia: () => ({ matches: false }) }
  };
  sb.__ppp = {};
  vm.createContext(sb);
  vm.runInContext(BLOCK + '\nthis.__x = { pppGuideHTML, pppGuideSteps, pppMatsHeadHTML, pppMatsHTML };', sb);
  return sb.__x;
}

const SP = { key: 'entry', ko: '현관' };
const site = { proposal: { __spaces: [SP], __slots: { entry: [['shoe', '가구']] } } };

test('안내 팝업: 시안의 제목·부제·네 줄·버튼 문구 그대로', () => {
  const x = sandbox();
  const html = x.pppGuideHTML(SP);
  assert.match(html, /<h2 id="pppGuideT">현장 사진 등록 안내<\/h2>/);
  assert.match(html, /현관 사진을 등록해 주시면<br>자동으로 렌더링이 진행됩니다\./);
  const steps = x.pppGuideSteps(SP);
  /* vm 안에서 만든 배열은 다른 realm 이라, 값만 옮겨 비교한다 */
  assert.deepEqual([...steps], [
    '현관 사진을 등록해 주세요.',
    '사진의 구조와 구도를 유지합니다.',
    '기존 사진에서 마감재를 자동 인식합니다.',
    '선택한 마감재를 적용해 렌더링 이미지를 생성합니다.'
  ]);
  for (let i = 1; i <= 4; i++) assert.match(html, new RegExp('<li><b>' + i + '</b><span>'));
  assert.match(html, />취소<\/button>/);
  assert.match(html, />사진 등록하기<\/span>/);
  assert.match(html, /data-act="ppp-guide-photo" data-space="entry"/);
  assert.match(html, /data-act="ppp-guide-close"/);
});

test('안내 팝업: 공간 이름이 바뀌면 문구도 그 공간으로', () => {
  const x = sandbox();
  assert.equal(x.pppGuideSteps({ key: 'living', ko: '거실' })[0], '거실 사진을 등록해 주세요.');
});

test('안내 팝업: 누르는 동작 — 닫기 · 사진 창 · 사진이 저장된 뒤에만 자동 렌더링', () => {
  for (const act of ["case 'ppp-guide-close'", "case 'ppp-guide-photo'", "case 'ppp-photo-guide'"]) {
    assert.ok(EVENTS.includes(act), act + ' 가 없습니다');
  }
  /* [사진 등록하기] → 그 공간의 사진 등록 창 + 자동 렌더링 예약 */
  assert.match(EVENTS, /state\.pppPhotoAuto = gk;\s*\n\s*if \(typeof openProposalImageSheet === 'function'\) openProposalImageSheet\(gk\);/);
  /* 사진 저장 직후에만 — 사진이 없으면 엔진을 부르지 않고 안내를 먼저 */
  assert.match(CORE, /if \(saved\) pppAutoRenderAfterPhoto\(spaceKey, true\);/);
  assert.match(CORE, /sdmExecute\(spaceKey, \{ auto: true \}\)/);
  assert.match(EVENTS, /if \(!pppPhotoSrc\(proposalOf\(prSite\), prk\)\)\{ pppGuideOpen\(prk\); break; \}/);
  /* 원본 사진이 없으면 그 칸도 안내로 들어간다 */
  assert.match(CORE, /\(orig \? 'prop-img' : 'ppp-photo-guide'\)/);
});

test('02 정리: 카드 하나에 `메테리얼 인식하기` + 줄마다 [변경]', () => {
  const x = sandbox();
  const head = x.pppMatsHeadHTML(SP, 2);
  assert.match(head, /<b>인식된 자재<\/b><em>2종<\/em>/);
  assert.match(head, /data-act="ppp-relearn"[^>]*>.*<span>메테리얼 인식하기<\/span>/);
  const box = x.pppMatsHTML(site, SP);
  assert.match(box, /class="ppp-mat"/);
  assert.match(box, /data-act="mat-open" data-space="entry" data-item="shoe"/);
  /* 2×2 분류 상자(자재 변경하기)는 이제 없다 */
  assert.doesNotMatch(CORE, /ppp-cat|PPP_GROUPS|pppChangeHTML/);
  assert.doesNotMatch(EVENTS, /case 'ppp-cat'/);
});

test('02 정리 뒤에도 03 의 렌더링 실행 · 다시 인식 · 비교 보기는 그대로', () => {
  for (const s of ['data-act="ppp-run"', 'data-act="ppp-relearn"', 'data-act="ppp-compare"']) {
    assert.ok(CORE.includes(s), s + ' 가 없습니다');
  }
  assert.match(EVENTS, /sdmExecute\(prk, \{\}\);/);
});

test('옛 공간별 메테리얼 적용(sdmStripHTML) 잔여 코드가 없다', () => {
  assert.doesNotMatch(SAMDO, /sdmStripHTML|sdm-strip|sdmat-auto/);
  assert.doesNotMatch(SAMDO_CSS, /\.sdm-strip|\.sdm-auto|\.sdm-sp\b/);
  /* 자동 실사화 설정값은 읽는 쪽(sdmAfterSave)이 남아 있다 — 예전에 켜 둔 현장은 그대로 동작 */
  assert.match(SAMDO, /p\.renderAuto/);
});

test('안내 팝업 스타일 — 시안의 동그란 카메라 아이콘 · 숫자 1~4 · 브라운 단추', () => {
  assert.match(CSS, /\.ppp-guide-ov\{position:fixed;inset:0;z-index:122/);
  assert.match(CSS, /\.ppp-guide-ic\{position:relative;display:grid;place-items:center;width:104px;height:104px/);
  assert.match(CSS, /\.ppp-guide-l b\{flex:0 0 auto;display:grid;place-items:center;width:21px;height:21px;border-radius:999px;/);
  assert.match(CSS, /\.ppp-gb\.is-primary\{background:var\(--bronze\)/);
  assert.match(CORE, /camadd: '<svg/);
});
