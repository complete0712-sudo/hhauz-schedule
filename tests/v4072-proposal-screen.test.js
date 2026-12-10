// v40.72 — 고객 제안서 화면 전면 개편(대표님 시안 2026-12-10).
//   ① 화면 코드가 시안의 순서(상호명 · 5단계 스텝 · 01.공간 · 02.공간 상세 · 03.렌더링 결과 · 04.미리보기)를 그리는지
//   ② 스텝 바 상태 · 공간 선택 · 카드 표시가 자료대로 계산되는지(가짜 전역 위에서 app-core 함수를 그대로 부른다)
//   ③ 자재 변경하기 4칸이 공간의 실제 항목(연결 분류)으로 이어지는지
//   ④ 누르는 동작(공간 전환 · 자재 변경 · 렌더링 실행 · 다시 인식 · 비교 보기 · PDF 미리보기)이 이어져 있는지
//   ⑤ A4 제안서 13장은 화면 밖(.ppp-a4 안 .pp-stack)에 그대로 남아 미리보기·PDF·인쇄가 예전처럼 도는지
//   ⑥ 판 번호가 v40.72 로 맞는지
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const CORE = read('public/js/app-core.js');
const EVENTS = read('public/js/app-events.js');
const CSS = read('public/css/app.css');

/* ---------- 가짜 전역 위에서 app-core 의 제안서 화면 계산 함수만 그대로 부른다 ---------- */
const START = CORE.indexOf('var PPP_STEPS');
const END = CORE.indexOf('function pppPreviewHTML(');
assert.ok(START > 0 && END > START, 'v40.72 제안서 화면 블록을 찾지 못했습니다');
const BLOCK = CORE.slice(START, END);

const FIN = {
  'entry.tile': [{ cat: 'tile' }],
  'entry.wall': [{ cat: 'wallpaper' }],
  'entry.shoe': [{ cat: 'furniture_door' }],
  'living.flooring': [{ cat: 'flooring' }],
  'living.wallfilm': [{ cat: 'film' }],
  'living.indirect': [{ cat: 'lighting' }],
  'living.doorleaf': [{ cat: 'door', sub: '문짝·도어' }]
};

function sandbox() {
  const sb = {
    esc: (s) => String(s == null ? '' : s),
    matImageSrc: (v) => (v ? '/api/photo?id=' + v : ''),
    matSwatchHTML: (m, cls) => '<span class="' + (cls || 'mat-sw') + '"></span>',
    spacesOf: (p) => (p && p.__spaces) || [],
    slotsOf: (p, sp) => (p && p.layout && p.layout[sp.key]) || [],
    propSlotOf: (p, key, item) => (p && p.slots ? p.slots[key + '.' + item] || null : null),
    manualOf: (p, key) => ((p && p.manual && p.manual[key]) || []),
    proposalOf: (s) => (s && s.proposal) || {},
    finFiltersOf: (sp, key) => ({ f: FIN[sp.key + '.' + key] || [] }),
    state: { ppSpace: '', ppMatMore: false }
  };
  vm.createContext(sb);
  vm.runInContext(BLOCK + '\nthis.__x = { pppStepsOf, pppSelKey, pppSelSpace, pppMatCount, pppSpaceCardsHTML, pppGroupTarget, pppItemGroup, pppSpaceRows };', sb);
  return { sb, x: sb.__x };
}

const SPACES = [
  { key: 'entry', ko: '현관', en: 'ENTRY' },
  { key: 'living', ko: '거실', en: 'LIVING' },
  { key: 'bath', ko: '욕실', en: 'BATH' }
];
function proposal(over) {
  return Object.assign({
    __spaces: SPACES,
    layout: {
      entry: [['tile', '바닥타일'], ['wall', '도배'], ['shoe', '키큰신발장']],
      living: [['flooring', '마루'], ['wallfilm', '벽필름'], ['indirect', '간접조명'], ['doorleaf', '문짝']],
      bath: [['tile', '바닥타일']]
    },
    slots: {},
    images: {},
    render: {},
    manual: {}
  }, over);
}
const MAT = { brand: '예림', name: '포세린', spec: '600×600', status: 'fixed' };

/* ============================================================ ① 스텝 바 */

test('스텝 바: 사진·자재·렌더링 상태로 지금 단계를 정한다', () => {
  const { x } = sandbox();
  const empty = proposal();
  assert.equal(x.pppStepsOf({ proposal: empty }).active, 1, '아무것도 없으면 1 사진 등록');

  const photoOnly = proposal({ images: { entry: 'p1' } });
  assert.equal(x.pppStepsOf({ proposal: photoOnly }).active, 2, '사진만 있으면 2 자재 인식');

  /* 사진 있는 공간(현관)만 자재가 차면 4 렌더링 — 사진 없는 공간의 자재는 상관없다 */
  const matsOk = proposal({ images: { entry: 'p1' }, slots: { 'entry.tile': MAT, 'entry.wall': MAT } });
  assert.equal(x.pppStepsOf({ proposal: matsOk }).active, 4, '사진 있는 공간에 자재가 다 있으면 4 렌더링');

  const rendered = proposal({
    images: { entry: 'p1' },
    slots: { 'entry.tile': MAT },
    render: { entry: { photoId: 'r1' } }
  });
  assert.equal(x.pppStepsOf({ proposal: rendered }).active, 5, '렌더링 결과까지 있으면 5 제안서 완성');

  /* 자재는 있지만 사진이 없는 공간이 섞여도 3 단계가 막히지 않는다 */
  const mixed = proposal({ images: { entry: 'p1' }, slots: { 'entry.tile': MAT, 'bath.tile': MAT } });
  assert.equal(x.pppStepsOf({ proposal: mixed }).active, 4, '사진 없는 공간의 자재는 3 단계를 막지 않는다');
});

test('스텝 바: 완료 표시는 단계별로 따로 계산한다', () => {
  const { x } = sandbox();
  const st = x.pppStepsOf({ proposal: proposal({ images: { entry: 'p1' }, slots: { 'entry.tile': MAT } }) });
  assert.deepEqual([...st.done], [true, true, true, false], '사진 · 자재 · 자재 수정 완료 · 렌더링 전');
});

/* ============================================================ ② 공간 선택 · 카드 */

test('공간 선택: 저장된 공간이 있으면 그대로, 없으면 자재가 있는 첫 공간', () => {
  const { sb, x } = sandbox();
  const site = { proposal: proposal({ slots: { 'bath.tile': MAT } }) };
  assert.equal(x.pppSelKey(site), 'bath', '자재가 있는 첫 공간(현관은 자재 없음)');
  sb.state.ppSpace = 'living';
  assert.equal(x.pppSelKey(site), 'living', '고른 공간을 그대로 쓴다');
  sb.state.ppSpace = 'nope';
  assert.equal(x.pppSelKey(site), 'bath', '없는 공간이면 다시 계산한다');
});

test('공간 카드: 자재 수를 적고, 자재가 없으면 `자재 없음`, 고른 공간에만 선택 표시', () => {
  const { x } = sandbox();
  const site = { proposal: proposal({ slots: { 'entry.tile': MAT, 'entry.wall': MAT }, manual: { entry: [{ id: 'm1', label: '걸레받이' }] } }) };
  const html = x.pppSpaceCardsHTML(site, 'entry');
  assert.match(html, /<b>현관<\/b>/);
  assert.match(html, /<em>3종<\/em>/, '자재 2 + 수기 1 = 3종');
  assert.match(html, /<em>자재 없음<\/em>/, '자재 없는 공간');
  assert.equal((html.match(/ppp-spck/g) || []).length, 1, '선택 표시(✓)는 한 곳만');
  assert.equal((html.match(/is-on/g) || []).length, 1);
  assert.match(html, /data-act="ppp-space" data-space="living"/);
});

/* ============================================================ ③ 자재 변경하기 4칸 */

test('자재 변경하기: 항목의 연결 분류로 타일/바닥 · 벽 마감 · 천장/조명 · 기타로 가른다', () => {
  const { x } = sandbox();
  const p = proposal();
  const entry = SPACES[0], living = SPACES[1];
  assert.equal(x.pppItemGroup(entry, 'tile'), 'tile');
  assert.equal(x.pppItemGroup(entry, 'wall'), 'wall');
  assert.equal(x.pppItemGroup(entry, 'shoe'), 'etc', '가구·문 같은 나머지는 기타 마감');
  assert.equal(x.pppItemGroup(living, 'flooring'), 'tile', '마루는 타일/바닥 묶음');
  assert.equal(x.pppItemGroup(living, 'wallfilm'), 'wall');
  assert.equal(x.pppItemGroup(living, 'indirect'), 'light');
  /* 4칸을 누르면 그 묶음의 실제 항목으로 자재 고르기 창이 열린다 */
  assert.equal(x.pppGroupTarget(p, living, 'tile'), 'flooring');
  assert.equal(x.pppGroupTarget(p, living, 'wall'), 'wallfilm');
  assert.equal(x.pppGroupTarget(p, living, 'light'), 'indirect');
  assert.equal(x.pppGroupTarget(p, living, 'etc'), 'doorleaf');
  assert.equal(x.pppGroupTarget(p, entry, 'light'), '', '없는 묶음은 빈 값(화면이 안내를 띄운다)');
});

test('인식된 자재: 고른 자재와 수기 항목만, 칸마다 [변경] 이 붙는다', () => {
  const { x } = sandbox();
  const p = proposal({
    slots: { 'entry.tile': MAT, 'entry.wall': { brand: 'LX', name: '도장', status: 'todo' } },
    manual: { entry: [{ id: 'm1', label: '걸레받이', brand: '한솔', name: '화이트' }] }
  });
  const rows = x.pppSpaceRows(p, SPACES[0]);
  assert.deepEqual([...rows].map((r) => r.key), ['tile', 'wall', ''], '자재 2 + 수기 1');
  assert.equal(rows[1].v.status, 'todo');
  assert.equal(x.pppMatCount(p, SPACES[0]), 3);
});

/* ============================================================ ④ 화면 코드 */

test('화면: 시안의 네 구역과 5단계를 그린다', () => {
  const view = CORE.slice(CORE.indexOf('function renderProposalView('), CORE.indexOf('function pppCmpEnsure('));
  for (const s of ['01. 공간', '02. 선택 공간 상세', '03. 렌더링 결과', '04. 제안서 미리보기']) {
    assert.ok(CORE.includes(s) || view.includes(s), s + ' 제목이 없습니다');
  }
  assert.match(CORE, /var PPP_STEPS = \['사진 등록', '자재 인식', '자재 수정', '렌더링', '제안서 완성'\]/);
  assert.match(CORE, /전체 ' \+ list\.length \+ '개 공간/);
  assert.match(CORE, /공간을 선택하여 자재를 확인하고 변경하세요/);
  assert.match(CORE, /원본과 동일한 구조로 선택한 마감재를 적용한 이미지입니다/);
  assert.match(CORE, /선택한 공간의 렌더링 결과와 자재 정보를 A4 가로형 제안서로 확인하세요/);
  /* 상호명 칸은 예전 그대로(저장·즉시 반영) — 입력 id · data-prop 유지.
     v40.73 — 공통 입력칸 상자를 벗는 `no-box` 만 더 붙어 한 줄 32px 로 앉는다 */
  assert.match(view, /id="ppFirmName" class="pp-firm-in no-box" data-prop="firm"/);
});

test('화면: 자재 변경하기 4칸과 렌더링 버튼 3개가 시안의 문구 그대로다', () => {
  assert.match(CORE, /label: '타일\/바닥'/);
  assert.match(CORE, /label: '벽 마감'/);
  assert.match(CORE, /label: '천장\/조명'/);
  assert.match(CORE, /label: '기타 마감'/);
  for (const s of ['렌더링 실행', '다시 인식', '비교 보기', 'PDF · 인쇄 미리보기', 'PDF · 인쇄', '제안서 미리보기']) {
    assert.ok(CORE.includes(s), s + ' 버튼이 없습니다');
  }
});

test('화면: A4 제안서 13장은 화면 밖에 그대로 남겨 미리보기가 복사해 간다', () => {
  assert.match(CORE, /<div class="ppp-a4" aria-hidden="true"><div class="pp-stack" id="ppStack">/);
  assert.match(CORE, /propDocPages\(site\)\.map\(function\(pg\)\{ return propPageHTML\(pg, site\); \}\)/);
  /* 미리보기 창은 이 .pp-stack 을 복사한다(예전 코드 그대로) */
  const render = read('public/js/app-render.js');
  assert.match(render, /document\.querySelector\('#view \.pp-stack'\)/);
  /* 화면 밖 배치는 fixed — 본문 스크롤·가로 넘침이 생기지 않는다 */
  assert.match(CSS, /\.ppp-a4\{position:fixed;left:-12000px;top:0;width:297mm;height:0;overflow:hidden/);
});

test('누르는 동작: 공간 전환 · 더 보기 · 자재 변경 · 렌더링 · 다시 인식 · 비교 · 닫기', () => {
  for (const act of ["case 'ppp-space'", "case 'ppp-more'", "case 'ppp-cat'", "case 'ppp-run'", "case 'ppp-relearn'", "case 'ppp-compare'", "case 'ppp-cmp-close'"]) {
    assert.ok(EVENTS.includes(act), act + ' 가 없습니다');
  }
  /* 렌더링 실행은 기존 SAMDO 엔진을 그대로 부른다(새 엔진을 만들지 않는다) */
  assert.match(EVENTS, /sdmExecute\(prk, \{\}\);/);
  assert.match(EVENTS, /if \(typeof sdmAllow === 'function' && !sdmAllow\(\)\)/);
  /* PDF · 인쇄와 제안서 미리보기는 같은 A4 미리보기 창을 연다 */
  assert.match(EVENTS, /case 'prop-print':\s*\n\s*openPrintPreview\(\{ mode: 'proposal' \}\);/);
  /* 자재 변경 4칸은 기존 자재 고르기(openMatPicker slot)로 이어진다 */
  assert.match(EVENTS, /openMatPicker\(\{ mode: 'slot', space: pcSp\.key, item: pcTarget \}\)/);
});

test('비교 창: 원본과 렌더링 결과를 나란히, 결과가 없으면 안내와 [렌더링 실행]', () => {
  assert.match(CORE, /function pppCompareOpen\(key\)/);
  assert.match(CORE, /<figcaption>원본 사진<\/figcaption>/);
  assert.match(CORE, /<figcaption>렌더링 결과<\/figcaption>/);
  assert.match(CORE, /아직 렌더링 결과가 없습니다/);
  assert.match(CORE, /ppp-cmp-ov/);
});

/* ============================================================ ⑤ 판 · 스타일 */

test('스타일: 공간 카드는 휴대폰도 5열(v40.73 한 화면), 스텝 바는 5칸', () => {
  assert.match(CSS, /\.ppp-spaces\{display:grid;grid-template-columns:repeat\(5,minmax\(0,1fr\)\)/);
  assert.match(CSS, /@media \(min-width:760px\)\{[\s\S]{0,6000}?\.ppp-spaces\{grid-template-columns:repeat\(5,minmax\(0,1fr\)\)/);
  assert.match(CSS, /\.ppp-steps\{list-style:none;display:grid;grid-template-columns:repeat\(5,minmax\(0,1fr\)\)/);
  /* 이모지 대신 1.5px 라인 아이콘만 */
  assert.doesNotMatch(CORE.slice(START, END), /[\u{1F300}-\u{1FAFF}\u{2700}-\u{27BF}]/u, '제안서 화면에 이모지가 들어갔습니다');
});

test('판: v40.73 — index · admin · partner · manifest · sw 가 모두 같다', () => {
  const html = read('public/index.html');
  assert.match(html, /\/js\/app-core\.js\?v=40\.73/);
  assert.match(html, /\/css\/app\.css\?v=40\.73/);
  assert.match(read('public/admin.html'), /\/js\/app-core\.js\?v=40\.73/);
  assert.match(read('public/partner.html'), /\/css\/app\.css\?v=40\.73/);
  assert.match(read('public/manifest.json'), /icon-192\.png\?v=40\.73/);
  assert.match(read('public/sw.js'), /const CACHE = 'ohu-schedule-v40\.73'/);
});
