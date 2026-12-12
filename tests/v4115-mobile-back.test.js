// v41.16 — 모바일 마감재 리스트 스크롤 + 뒤로 버튼 통일
//   스크롤: 자재 고르기 시트(.mat4.mp.mp-pick)의 .mp-body-pick·.mp-main 이
//   display:block 이면 .mp-scroll 의 height:100%가 풀려 목록이 시트 밖으로 자라고
//   스크롤이 안 된다. flex 체인으로 묶어야 스크롤 영역 높이가 확정된다.
//   뒤로 버튼: 자리(머리 왼쪽 첫 칸)·크기(34px)·글씨(13.5px/800)·색(ink) 통일.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../public/css/app.css', import.meta.url), 'utf8');
const pc = readFileSync(new URL('../public/css/pc.css', import.meta.url), 'utf8');
const est = readFileSync(new URL('../public/css/estimate.css', import.meta.url), 'utf8');
const sw = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');
const estJs = readFileSync(new URL('../public/js/app-estimate.js', import.meta.url), 'utf8');
const homeJs = readFileSync(new URL('../public/js/app-home.js', import.meta.url), 'utf8');
const photosJs = readFileSync(new URL('../public/js/app-photos.js', import.meta.url), 'utf8');

test('판 — sw 캐시가 v41.18', () => {
  assert.match(sw, /ohu-schedule-v41\.18/);
});

test('모바일 마감재 리스트 — 고르기 시트의 본문·목록이 flex 체인이라 스크롤 영역이 확정된다', () => {
  assert.match(css, /\.mat4\.mp\.mp-pick \.mp-body-pick\{display:flex;flex-direction:column/);
  assert.match(css, /\.mat4\.mp\.mp-pick \.mp-main\{flex:1 1 auto;display:flex;flex-direction:column;min-height:0\}/);
});

test('뒤로 버튼 — 아이콘형 3종이 34px 정사각·같은 테두리·배경·모서리', () => {
  assert.match(css, /\.m4-back,\.mp-back,\.ppr-back\{width:34px;height:34px;flex:0 0 auto;display:grid;place-items:center;padding:0;\s*border:1px solid var\(--line,#EDE6DB\);border-radius:10px;background:var\(--card,#fff\);color:var\(--ink,#211A14\);cursor:pointer\}/);
});

test('뒤로 버튼 — 아이콘형 화살표가 18px로 같다', () => {
  assert.match(css, /\.m4-back svg,\.mp-back \.fxi,\.mp-back svg,\.ppr-back svg\{width:18px;height:18px\}/);
  assert.match(est, /\.est-back svg\{width:18px;height:18px\}/);
});

test('뒤로 버튼 — 견적서 뒤로가 문자 ‹가 아니라 다른 버튼과 같은 셰브론 SVG', () => {
  assert.doesNotMatch(estJs, /class="est-back"[^>]*>‹</);
  assert.match(estJs, /class="est-back"[^>]*><svg viewBox="0 0 24 24"[^>]*><path d="m14\.5 5\.5-7 6\.5 7 6\.5"\/><\/svg>/);
});

test('뒤로 버튼 — 글자형이 13.5px/800·ink 색으로 같다', () => {
  assert.match(css, /\.winbar \.wback\{height:34px;font-size:13\.5px;font-weight:800;letter-spacing:-\.03em;color:var\(--ink\)\}/);
  assert.match(css, /\.fxp-back\{font-size:13\.5px;color:var\(--ink\)\}/);
  assert.match(css, /\.hc-back\{font-size:13\.5px;color:var\(--ink\)\}/);
  assert.match(pc, /\.pc-modal-back\{[^}]*font-size:13\.5px; font-weight:800; letter-spacing:-\.03em;/);
});

test('뒤로 버튼 — 글자형 화살표가 ← 로 같다', () => {
  assert.match(homeJs, /← 카테고리 관리/);
  assert.doesNotMatch(homeJs, /‹ 카테고리 관리/);
  assert.match(photosJs, /← 홈으로 돌아가기/);
});

test('뒤로 버튼 — 관리자 하위 화면의 홈으로 돌아가기가 목록 아래가 아니라 화면 맨 위', () => {
  assert.match(photosJs, /html = '<div class="subback"><button type="button" class="linkbtn" data-act="go-home">← 홈으로 돌아가기<\/button><\/div>' \+ html;/);
  assert.match(css, /\.subback\{display:flex;justify-content:flex-start;margin:2px 0 8px\}/);
  assert.match(css, /\.subback \.linkbtn\{border:0;background:none;padding:2px 0;font-size:13\.5px;font-weight:800;letter-spacing:-\.03em;color:var\(--ink\)\}/);
});

test('뒤로 버튼 — PC 전용 pc-modal-back 은 모바일에서 안 보인다(시트 아래에 뜨던 stray 버튼)', () => {
  assert.match(css, /\.pc-modal-back\{display:none\}/);
  assert.match(pc, /html:not\(\[data-view="mobile"\]\) \.pc-modal-back\{[^}]*display:inline-flex/);
});

test('뒤로 버튼 — 닫기(X) 버튼은 건드리지 않는다', () => {
  assert.match(css, /\.ppr-back,\.ppr-x\{display:grid;place-items:center;width:34px;height:34px;padding:0;border:0;border-radius:999px;/);
});
