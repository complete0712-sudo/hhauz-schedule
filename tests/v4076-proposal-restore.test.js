// v40.76 — 대표님 지시(#42183 · #42192 · #42207):
//   "팝업으로 나오게 하라니까 제안서에 뭔짓거리해논거냐" · "이게 팝업창이라고. 제안서 건들지말고
//   제안서 이미지 클릭하면 나오게"
//   → 고객 제안서 **본 화면**은 v40.71(835ae4c) 그대로 되돌리고, 그 화면의 **공간 사진 칸**을 누르면
//     v40.75 의 `< 이미지 렌더링 설정` 창(ppr*)이 뜨게 잇는다. 이 시험이 그 두 가지를 지킨다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const CORE = read('public/js/app-core.js');
const EVENTS = read('public/js/app-events.js');
const CSS = read('public/css/app.css');

const VIEW_START = CORE.indexOf('function renderProposalView(view){');
const VIEW_END = CORE.indexOf('function propPageNoHTML(pg){');
assert.ok(VIEW_START > 0 && VIEW_END > VIEW_START, '제안서 화면 블록을 찾지 못했습니다');
const VIEW = CORE.slice(VIEW_START, VIEW_END);
const VISUAL = CORE.slice(CORE.indexOf('function propVisualHTML('), CORE.indexOf('function propManualBoxHTML('));

/* ============================================================ ① 본 화면 원복 */

test('제안서 본 화면: v40.71 의 상호명 · 도구 줄 · A4 판이 그대로다', () => {
  assert.match(VIEW, /class="pp-firm"/);
  assert.match(VIEW, /id="ppFirmName" class="pp-firm-in" data-prop="firm"/);
  assert.match(VIEW, /<div class="pp-tools">/);
  assert.match(VIEW, /data-act="prop-print"/);            // PDF · 인쇄
  assert.match(VIEW, /data-act="finish-open"/);           // 마감재 고치기
  assert.match(VIEW, /data-act="prop-zoom"/);             // − 맞춤 +
  assert.match(VIEW, /<p class="pp-note">/);
  assert.match(VIEW, /<div class="pp-wrap" id="ppWrap"><div class="pp-stack" id="ppStack">/);
  assert.match(VIEW, /pages\.map\(function\(pg\)\{ return propPageHTML\(pg, site\); \}\)\.join\(''\)/);
  /* A4 를 화면에서 실제 크기로 재는 v40.71 동작 그대로 */
  assert.match(VIEW, /paintView\(view, html\);\s*\n\s*fitProposalPages\(\);/);
});

test('제안서 본 화면: v40.72 의 스텝 바·공간 카드·02·03·04 섹션이 없다', () => {
  for (const dead of ['ppp-steps', 'pppStep', 'ppp-spaces', 'ppp-sec', 'ppp-detail', 'ppp-render', 'ppp-prev', 'ppp-a4', 'PPP_STEPS']) {
    assert.equal(VIEW.includes(dead), false, dead + ' 가 제안서 본 화면에 다시 들어왔습니다');
  }
  /* 화면 전체(다른 함수 포함)에서도 v40.72 화면 조립 코드는 남아 있지 않다 */
  for (const dead of ['pppStepsHTML', 'pppSpaceCardsHTML', 'pppDetailHTML', 'pppRenderHTML', 'pppPreviewHTML', 'pppCompareOpen']) {
    assert.equal(CORE.includes(dead), false, dead + ' 코드가 남아 있습니다');
  }
});

test('제안서 본 화면: 옛 `공간별 메테리얼 적용` 중복 스트립(#42069)은 다시 넣지 않는다', () => {
  assert.equal(VIEW.includes('sdmStripHTML'), false);
  assert.equal(CORE.includes('function sdmStripHTML'), false);
  assert.equal(CSS.includes('.sdm-strip'), false);
  /* A4 안의 자재 칸·사진 칸은 예전 버튼 그대로 — 미리보기·PDF·인쇄가 그대로 돈다 */
  assert.match(CORE, /class="pp-box"[^;]*data-act="mat-open"/);
});

/* ============================================================ ② 사진 칸 → 설정 창 */

test('사진 칸: 제안서 공간 페이지의 렌더링·시안 이미지 칸은 예전 그대로 `prop-img`', () => {
  assert.match(VISUAL, /class="pp-visual" data-act="prop-img" data-space="/);
  assert.match(VISUAL, /'<span class="pp-vph"><span>렌더링 · 시안 이미지<\/span><b>' \+ esc\(size\) \+ '<\/b><span>눌러서 넣기<\/span><\/span>'/);
  assert.match(VISUAL, /class="pp-vimg"/);
});

test('사진 칸을 누르면 `< 이미지 렌더링 설정` 창이 뜬다(옛 사진 고르기 창이 아니라)', () => {
  const c = EVENTS.slice(EVENTS.indexOf("case 'prop-img':"));
  const body = c.slice(0, c.indexOf('break;'));
  assert.match(body, /pprOpen\(el\.getAttribute\('data-space'\) \|\| ''\)/);
  assert.equal(body.includes('openProposalImageSheet'), false, 'prop-img 가 옛 사진 창을 열고 있습니다');
});

test('설정 창 안에서 사진 등록·교체 → 저장되면 설정 창으로 돌아온다', () => {
  assert.match(EVENTS, /case 'ppr-photo':[\s\S]{0,320}openProposalImageSheet\(pk\)/);
  assert.match(EVENTS, /case 'prop-img-pick':[\s\S]{0,420}pprAfterPhoto\(imgSpace, ok\)/);
  assert.match(CORE, /function pprAfterPhoto\(spaceKey, saved\)\{[\s\S]{0,260}pprOpen\(spaceKey\)/);
  assert.match(CORE, /if \(saved\) pprAfterPhoto\(spaceKey, true\);/);
});

test('설정 창: 작업 지시 세 줄 · 결과 화질 · 3D 렌더링 실행이 그대로 살아 있다', () => {
  for (const s of ['조명 · 분위기', '특정 객체 제거 · 교체', '추가 요청']) {
    assert.ok(CORE.includes("'" + s + "'"), s + ' 줄이 없습니다');
  }
  /* v40.77(#42247) — 색상·자재 변경(메테리얼 자동 인식) · 조명·분위기 수정(최상단 중복)은 뺐다 */
  assert.equal(CORE.includes("'색상 · 자재 변경'"), false);
  assert.equal(CORE.includes("'조명 · 분위기 수정'"), false);
  assert.match(CORE, /PPR_QUALITY = \[\['medium', '기본'\], \['high', '고화질'\], \['xhigh', '초고화질'\]\]/);
  assert.match(CORE, /class="ppr-run" data-act="ppr-run"/);
  assert.match(EVENTS, /case 'ppr-run':[\s\S]{0,1400}sdmExecute\(rk, rOpts\);/);
});

test('설정 창은 제안서 화면 전체를 덮는 팝업(시트)이다 — 창 열림·닫힘 처리', () => {
  assert.match(CORE, /function pprOpen\(spaceKey\)\{/);
  assert.match(CORE, /ov\.id = 'pprOverlay';/);
  assert.match(CORE, /function pprClose\(\)\{/);
  for (const act of ['ppr-open', 'ppr-close', 'ppr-photo', 'ppr-run', 'ppr-result']) {
    assert.ok(EVENTS.includes("case '" + act + "'"), act + ' 처리가 없습니다');
  }
});

/* ============================================================ ③ 스타일 */

test('스타일: 설정 창(.ppr-*)은 남고, v40.72 화면 스타일(.ppp-*)은 걷혔다', () => {
  assert.match(CSS, /\.ppr-ov\{position:fixed;inset:0;z-index:123/);
  assert.match(CSS, /\.ppr-photo\{display:flex/);
  assert.match(CSS, /\.ppr-run\{display:flex/);
  assert.equal(/\.ppp\{|\.ppp-steps\{|\.ppp-sec\{|\.ppp-spaces\{/.test(CSS), false, '.ppp 화면 스타일이 남아 있습니다');
  /* A4 판 스타일은 v40.71 그대로 */
  assert.match(CSS, /\.pp-wrap\{width:100%;overflow:auto/);
  assert.match(CSS, /\.pp-stack\{transform-origin:top left/);
});

/* ============================================================ ④ 설정 창이 쓰는 도구 */

function sandbox() {
  const sb = {
    esc: (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])),
    matImageSrc: (v) => (v ? '/api/photo?id=' + v : ''),
    spacesOf: (p) => (p && p.__spaces) || [],
    proposalOf: (s) => (s && s.proposal) || {},
    state: { pprSpace: '', pprAfterPhoto: '', pprDraft: null }
  };
  vm.createContext(sb);
  vm.runInContext(CORE.slice(CORE.indexOf('var PPP_ICO'), CORE.indexOf('function propPageNoHTML(')) +
    '\nthis.__x = { pppSpaces, pppPhotoSrc, pppResultSrc, pppSelKey };', sb);
  return sb.__x;
}

test('설정 창이 쓰는 공간 도구: 공통 구역은 빼고, 사진이 있는 첫 공간을 기본으로', () => {
  const x = sandbox();
  const site = {
    proposal: {
      __spaces: [{ key: 'common', ko: '공통' }, { key: 'entry', ko: '현관' }, { key: 'living', ko: '거실' }],
      images: { living: 'ph2' },
      render: { living: { photoId: 'rs2' } }
    }
  };
  assert.deepEqual(x.pppSpaces(site).map((s) => s.key), ['entry', 'living']);
  assert.equal(x.pppSelKey(site), 'living');
  assert.equal(x.pppPhotoSrc(site.proposal, 'living'), '/api/photo?id=ph2');
  assert.equal(x.pppResultSrc(site.proposal, 'living'), '/api/photo?id=rs2');
  assert.equal(x.pppPhotoSrc(site.proposal, 'entry'), '');
});
