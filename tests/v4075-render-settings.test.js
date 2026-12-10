// v40.75 — `이미지 렌더링 설정`(대표님 시안 2026-12-10 · #42109). 직전 `현장 사진 등록 안내` 팝업(#42058)을 걷어내고
//   사진 · 작업 지시 · 결과 화질 · `3D 렌더링 실행` 한 화면으로 바꾼 것을 지킨다.
//   실제 픽셀·누름 검증은 tools/v4075-local.mjs(로컬) · tools/v4075-live.mjs(배포본)이 맡는다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const CORE = read('public/js/app-core.js');
const EVENTS = read('public/js/app-events.js');
const SAMDO = read('public/js/app-samdo.js');
const API = read('api/samdo.js');
const CSS = read('public/css/app.css');

const START = CORE.indexOf('var PPP_ICO');
const END = CORE.indexOf('function propPageNoHTML(');
assert.ok(START > 0 && END > START, '제안서 화면 블록을 찾지 못했습니다');
const BLOCK = CORE.slice(START, END);

function sandbox(photo) {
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
    state: { ppSpace: '', ppMatMore: false, pprSpace: '', pprAfterPhoto: '', pprDraft: null },
    window: { matchMedia: () => ({ matches: false }) }
  };
  sb.__ppp = {};
  vm.createContext(sb);
  vm.runInContext(BLOCK + '\nthis.__x = { pprHTML, pprFieldsOf, pprDraft, PPR_LIGHT, PPR_QUALITY };', sb);
  return { x: sb.__x, sb };
}

const SP = { key: 'entry', ko: '현관' };
function site(photo) {
  return { proposal: { __spaces: [SP], __slots: { entry: [['shoe', '가구']] }, images: photo ? { entry: 'ph1' } : {}, render: {} } };
}

test('설정 화면: 시안의 머리글 · 사진 등록 · 작업 지시 · 결과 화질 · 실행 단추', () => {
  const { x } = sandbox(false);
  const html = x.pprHTML(site(false), SP);
  /* 머리글 — `< 이미지 렌더링 설정` + × */
  assert.match(html, /<b id="pprT">이미지 렌더링 설정<\/b>/);
  assert.match(html, /class="ppr-back" data-act="ppr-close"/);
  assert.match(html, /class="ppr-x" data-act="ppr-close"/);
  /* 사진 — 점선 상자 + 카메라 아이콘 + 사진 등록하기 */
  assert.match(html, /class="ppr-photo" data-act="ppr-photo"/);
  assert.match(html, /<em>사진 등록하기<\/em>/);
  /* 작업 지시 — v40.77 대로 세 줄만(#42247), 시안 문구 그대로 */
  for (const s of ['조명 · 분위기', '특정 객체 제거 · 교체', '추가 요청']) {
    assert.ok(html.includes('>' + s + '</b>'), s + ' 줄이 없습니다');
  }
  /* 뺀 두 줄 — 색상·자재 변경(메테리얼 자동 인식) · 조명·분위기 수정(최상단과 중복) */
  for (const gone of ['색상 · 자재 변경', '조명 · 분위기 수정', 'colorTx', 'lightModTx', 'pprColorList']) {
    assert.equal(html.includes(gone), false, gone + ' 가 설정 화면에 남아 있습니다');
  }
  assert.equal((html.match(/class="ppr-row/g) || []).length, 3, '작업 지시는 세 줄이어야 합니다');
  assert.match(html, /밝고 따뜻한 분위기 \(자연광\)/);
  assert.match(html, /예: 가전 교체, 가구 삭제, 문 교체/);
  assert.match(html, /maxlength="200"/);
  assert.match(html, /data-cnt="extraTx">0\/200</);
  /* 결과 화질 — 기본 · 고화질 · 초고화질 */
  assert.match(html, />기본<\/button>/);
  assert.match(html, />고화질<\/button>/);
  assert.match(html, />초고화질<\/button>/);
  assert.match(html, /class="ppr-qb on" data-ppr-q="medium"/);
  /* 실행 — 풀와이드 3D 렌더링 실행 */
  assert.match(html, /class="ppr-run" data-act="ppr-run"/);
  assert.match(html, /<span>3D 렌더링 실행<\/span>/);
});

test('설정 화면: 사진이 이미 있으면 미리보기 + 눌러서 교체', () => {
  const { x } = sandbox(true);
  const html = x.pprHTML(site(true), SP);
  assert.match(html, /class="ppr-photo has" data-act="ppr-photo"/);
  assert.match(html, /<img src="\/api\/photo\?id=ph1"/);
  assert.match(html, /사진 바꾸기/);
  assert.doesNotMatch(html, /<em>사진 등록하기<\/em>/);
});

test('작업 지시 → SAMDO 필드: 체크한 줄만, 조명 · 제거·교체 · 추가 요청', () => {
  const { x, sb } = sandbox(false);
  const d = x.pprDraft('entry');
  d.light = true; d.lightSel = 'soft';
  d.remove = false; d.removeTx = '가구 삭제';        // 체크 안 했으면 빠진다
  d.extra = true; d.extraTx = '상부장은 아이보리';
  /* 자재 정보는 sdmFields 가 extra·color 로 만들어 두고, 설정 화면이 그 뒤에 덧붙인다 */
  const f = x.pprFieldsOf(d, { materials: '벽지: 예림', color: '화이트', extra: '벽지: 예림 화이트' });
  assert.equal(f.lighting, '부드럽고 차분한 간접조명');
  assert.equal(f.color, '화이트', '색상은 공간 메테리얼(sdmFields) 값 그대로 둔다');
  assert.match(f.extra, /벽지: 예림 화이트/);
  assert.match(f.extra, /추가 요청: 상부장은 아이보리/);
  assert.doesNotMatch(String(f.extra), /가구 삭제/, '체크하지 않은 줄은 넘기지 않는다');
  assert.equal(sb.state.pprDraft, d);
  /* 제거·교체를 체크하면 추가 요청에 실린다 */
  d.remove = true;
  const f2 = x.pprFieldsOf(d, {});
  assert.match(f2.extra, /제거·교체: 가구 삭제/);
});

test('작업 지시: 아무것도 안 적으면 기존 자재 정보만 그대로', () => {
  const { x } = sandbox(false);
  const d = x.pprDraft('entry');
  d.light = false; d.remove = false; d.extra = false;
  const base = { materials: '벽지: 예림', color: '화이트', extra: '원본 구조 유지' };
  const f = x.pprFieldsOf(d, base);
  assert.deepEqual(Object.keys(f).sort(), ['color', 'extra', 'materials']);
  assert.equal(f.color, '화이트');
  assert.equal(f.extra, '원본 구조 유지');
});

test('화질은 기본(medium) · 고화질(high) · 초고화질(xhigh) — 엔진 허용값과 같다', () => {
  const { x } = sandbox(false);
  assert.deepEqual([...x.PPR_QUALITY].map((q) => q[0]), ['medium', 'high', 'xhigh']);
  assert.match(read('lib/samdo/engine.js'), /allowedQualities: \['low', 'medium', 'high', 'xhigh'\]/);
  /* 고른 화질이 작업에만 얹힌다 */
  assert.match(SAMDO, /quality: opts\.quality \|\| '',/);
  assert.match(API, /var jobQuality = String\(body\.quality \|\| ''\);/);
  assert.match(API, /if \(jobEngine\.allowedQualities\.indexOf\(jobQuality\) < 0\) jobQuality = cfg\.quality;/);
  assert.match(API, /estimatedCostUsd: estimateCost\(jobQuality, jobSize\),/);
});

test('작업 지시가 엔진 프롬프트 필드로 넘어간다(lighting · color · extra)', () => {
  assert.match(SAMDO, /if \(ex\.lighting\) fields\.lighting = String\(ex\.lighting\);/);
  assert.match(SAMDO, /if \(ex\.color\) fields\.color = \[fields\.color, String\(ex\.color\)\]/);
  assert.match(SAMDO, /if \(ex\.extra\) fields\.extra = \[fields\.extra, String\(ex\.extra\)\]/);
  assert.match(read('api/samdo.js'), /lighting: 200, extra: 600/);
});

test('여는 곳: 제안서의 공간 사진 칸 · 마감재의 메테리얼 적용 모두 설정 화면으로', () => {
  for (const act of ["case 'ppr-open'", "case 'ppr-close'", "case 'ppr-photo'", "case 'ppr-run'", "case 'ppr-result'"]) {
    assert.ok(EVENTS.includes(act), act + ' 가 없습니다');
  }
  /* v40.76 — 제안서의 공간 사진 칸(propVisualHTML)은 그대로 `prop-img`, 누르면 설정 창 */
  assert.match(CORE, /class="pp-visual" data-act="prop-img" data-space="/);
  assert.match(EVENTS, /case 'prop-img':[\s\S]{0,320}pprOpen\(el\.getAttribute\('data-space'\) \|\| ''\);/);
  /* 마감재의 메테리얼 적용도 같은 설정 화면 */
  assert.match(SAMDO, /if \(typeof pprOpen === 'function'\) pprOpen\(key\);/);
  /* 사진이 저장되면 설정 화면으로 돌아온다 */
  assert.match(CORE, /if \(saved\) pprAfterPhoto\(spaceKey, true\);/);
  assert.match(EVENTS, /if \(pickP && pickP\.then\) pickP\.then\(function\(ok\)\{ pprAfterPhoto\(imgSpace, ok\); \}\);/);
});

test('실행: 3D 렌더링 실행이 작업 지시 + 화질을 sdmExecute 로 넘긴다', () => {
  assert.match(EVENTS, /var rOpts = \{\s*\n\s*extra: pprFieldsOf\(rD, \{\}\), quality: rD\.quality, mode: rD\.mode \|\| 'structure',/);
  /* v40.85 — 각도·조명도 함께 넘긴다 */
  assert.match(EVENTS, /viewAngle: rD\.viewAngle \|\| 'top'/);
  assert.match(EVENTS, /lightTempK: Number\(rD\.lightTempK\) \|\| 3500/);
  assert.match(EVENTS, /downlight: rD\.downlight !== false/);
  assert.match(EVENTS, /sdmExecute\(rk, rOpts\);/);
  /* 사진이 없으면 실행 대신 사진 등록으로 */
  assert.match(EVENTS, /if \(!pppPhotoSrc\(proposalOf\(rSite\), rk\)\)\{\s*\n\s*toast\('사진을 먼저 등록해 주세요'/);
});

test('직전 안내 팝업(#42058)은 남아 있지 않다', () => {
  assert.doesNotMatch(CORE, /pppGuide|ppp-guide/);
  assert.doesNotMatch(CSS, /\.ppp-guide/);
  assert.doesNotMatch(EVENTS, /ppp-guide/);
});

test('스타일: 전체 화면 시트 · 점선 사진 상자 · 화질 알약 · 브라운 실행 단추', () => {
  assert.match(CSS, /\.ppr-ov\{position:fixed;inset:0;z-index:123/);
  assert.match(CSS, /\.ppr-photo\{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;\s*\n\s*width:100%;min-height:150px;padding:18px 12px;border:1\.5px dashed/);
  assert.match(CSS, /\.ppr-qb\.on\{background:var\(--bronze\)/);
  assert.match(CSS, /\.ppr-run\{display:flex;align-items:center;justify-content:center;gap:8px;width:100%;height:54px;/);
  assert.ok(read('tools/readable-css.mjs').includes('|\\.ppp|\\.ppr/;'), '가독성 자동 블록에서 제안서·설정 화면(.ppp · .ppr)을 빼야 한 화면이 유지됩니다');
});
