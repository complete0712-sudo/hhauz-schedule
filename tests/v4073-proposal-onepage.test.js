// v40.73 — 고객 제안서 한 화면 맞춤(대표님 "한페이지에 못맞추냐" 2026-12-10).
//   ① 폰(390×844)에서 01~04가 한 화면에 들어오도록 만든 규칙이 스타일에 있는지
//      — 01 공간 5열 칩, 02 는 좌우 2단, 03 사진 92px, 04 한 줄 바
//   ② PC(1440×900)에서 02·03 을 좌우 2단(.ppp-b2)으로 나눠 세로 길이를 줄이는지
//   ③ 폰에서는 인식된 자재를 2줄까지만 보이고 나머지는 `N종 더 보기` 로 접히는지(넓은 화면은 5줄)
//   실제 픽셀 검증은 tools/v4073-local.mjs(로컬) · tools/v4073-live.mjs(배포본)이 맡는다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const CORE = read('public/js/app-core.js');
const CSS = read('public/css/app.css');

/* ---------- 제안서 계산 함수 블록만 가짜 전역 위에서 그대로 부른다 ---------- */
const START = CORE.indexOf('var PPP_STEPS');
const END = CORE.indexOf('function pppPreviewHTML(');
assert.ok(START > 0 && END > START, '제안서 화면 블록을 찾지 못했습니다');
const BLOCK = CORE.slice(START, END);

function sandbox(narrow, rows) {
  const sb = {
    esc: (s) => String(s == null ? '' : s),
    matImageSrc: (v) => (v ? '/api/photo?id=' + v : ''),
    matSwatchHTML: (m, cls) => '<span class="' + (cls || 'mat-sw') + '"></span>',
    spacesOf: (p) => (p && p.__spaces) || [],
    slotsOf: (p, sp) => (p && p.__slots) || rows,
    propSlotOf: (p, key, item) => ({ brand: '예림', name: 'H' + item, model: 'M', image: 'img' + item }),
    manualOf: () => [],
    proposalOf: (s) => (s && s.proposal) || { __spaces: [], __slots: rows },
    finFiltersOf: () => ({ f: [{ cat: 'tile' }] }),
    state: { ppSpace: '', ppMatMore: false },
    window: { matchMedia: (q) => ({ matches: narrow && /max-width:\s*600px/.test(q) }) }
  };
  vm.createContext(sb);
  vm.runInContext(BLOCK + '\nthis.__x = { pppMatLimit, pppMatsHTML };', sb);
  return sb.__x;
}

const ROWS6 = [['a', '타일'], ['b', '마루'], ['c', '도배'], ['d', '필름'], ['e', '조명'], ['f', '몰딩']];
const site = { proposal: {} };
const sp = { key: 'entry', ko: '현관' };

test('폰(≤600px): 인식된 자재는 2줄까지만, 나머지는 `N종 더 보기` 로 접는다', () => {
  const x = sandbox(true, ROWS6);
  assert.equal(x.pppMatLimit(), 2, '폰에서는 2줄');
  const html = x.pppMatsHTML(site, sp);
  assert.equal((html.match(/class="ppp-mat"/g) || []).length, 2, '폰에서는 두 줄만 그린다');
  assert.match(html, /4종 더 보기/, '접힌 나머지를 `4종 더 보기` 로 알린다');
  assert.match(html, /data-act="ppp-more"/, '더 보기 단추가 살아 있어야 한다');
});

test('넓은 화면: 예전처럼 5줄까지 보이고 더 보기가 붙는다', () => {
  const x = sandbox(false, ROWS6);
  assert.equal(x.pppMatLimit(), 5, '넓은 화면은 5줄');
  const html = x.pppMatsHTML(site, sp);
  assert.equal((html.match(/class="ppp-mat"/g) || []).length, 5);
  assert.match(html, /1종 더 보기/);
});

test('폰: 2종 이하면 더 보기 단추가 붙지 않는다', () => {
  const x = sandbox(true, ROWS6.slice(0, 2));
  const html = x.pppMatsHTML(site, sp);
  assert.equal((html.match(/class="ppp-mat"/g) || []).length, 2);
  assert.doesNotMatch(html, /더 보기/);
});

/* ---------- 스타일 ---------- */

test('스타일: 01. 공간은 폰에서도 5열 칩(2줄) — 카드 높이를 절반으로', () => {
  assert.match(CSS, /\.ppp-spaces\{display:grid;grid-template-columns:repeat\(5,minmax\(0,1fr\)\);gap:4px\}/);
  assert.match(CSS, /\.ppp-sp\{position:relative;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:0;\s*\n\s*min-height:0;padding:5px 2px;/);
});

test('스타일: 폰 02 는 카드 하나(인식된 자재 + 메테리얼 인식하기), 03 사진은 92px 썸네일', () => {
  /* v40.74 — 2×2 `자재 변경하기` 상자를 걷고 카드 하나로 */
  assert.match(CSS, /\.ppp-rec\{margin-left:auto;display:inline-flex;align-items:center;gap:4px;height:24px/);
  assert.doesNotMatch(CSS, /\.ppp-cats\{/, '2×2 분류 상자 규칙이 남아 있습니다');
  assert.match(CSS, /\.ppp-photo\{position:relative;flex:1 1 0;min-width:0;aspect-ratio:auto;height:92px/);
  assert.match(CSS, /\.ppp-racts\{display:grid;grid-template-columns:repeat\(3,minmax\(0,1fr\)\);gap:3px\}/);
});

test('스타일: 04 는 폰에서 한 줄 바(설명은 넓은 화면에서만)', () => {
  assert.match(CSS, /\.ppp-prev\{display:flex;flex-direction:row;align-items:center;justify-content:space-between;gap:8px;padding:7px 9px\}/);
  assert.match(CSS, /\.ppp-prev-tx span\{display:none;/);
  assert.match(CSS, /\.ppp-prev-tx span\{display:block;/);
});

test('스타일: PC 는 02·03 을 좌우 2단(.ppp-b2)으로 — 세로 길이를 반으로', () => {
  assert.match(CSS, /\.ppp-b2\{display:flex;flex-direction:column;gap:6px;min-width:0\}/);
  assert.match(CSS, /@media \(min-width:760px\)\{[\s\S]*?\.ppp-b2\{display:grid;grid-template-columns:minmax\(0,1fr\) minmax\(0,1fr\);gap:10px;align-items:stretch\}/);
  assert.match(CORE, /'<div class="ppp-b2">'/, '화면이 02·03 을 한 묶음으로 그려야 한다');
});

test('한 화면 규칙은 가독성 자동 블록에 다시 커지지 않는다(제안서 화면은 처음부터 맞춰 만든 화면)', () => {
  const gen = read('tools/readable-css.mjs');
  const m = gen.match(/const SKIP_SEL = (\/.+\/);/);
  assert.ok(m, 'SKIP_SEL 을 찾지 못했습니다');
  assert.match(m[1], /\\\.ppp/, '제안서 화면(.ppp)은 가독성 블록에서 빼야 한 화면이 유지됩니다');
});
