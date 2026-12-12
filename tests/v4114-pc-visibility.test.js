// v41.16 — PC 팝업 위치 통일 + 가시성 강화
//   팝업 계약: PC의 모든 대화상자는 종류와 무관하게 화면 정중앙.
//   가시성: 보조 글자 대비 상향 + 주요 글자 한 단계 확대 (PC 구간만).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const pc = readFileSync(new URL('../public/css/pc.css', import.meta.url), 'utf8');
const sw = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');

test('판 — sw 캐시가 v41.18', () => {
  assert.match(sw, /ohu-schedule-v41\.18/);
});

test('팝업 통일 — 통합검색도 상단 고정이 아니라 정중앙', () => {
  assert.match(pc, /\.pcso-card\{top:50%; transform:translate\(-50%,-50%\)\}/);
});

test('팝업 통일 — 자재 상세도 작은 PC(900~999px)에서 아래 시트가 아니라 중앙', () => {
  assert.match(pc, /#matDetailOverlay\{align-items:center; padding:32px\}/);
  assert.match(pc, /#matDetailOverlay \.sheet\.mdlg\{max-width:720px; height:auto/);
  assert.match(pc, /#matDetailOverlay \.grab\{display:none\}/);
});

test('팝업 통일 — 토스트는 PC에서 탭바 여유(80px)가 아니라 28px', () => {
  assert.match(pc, /\.toast\{bottom:28px\}/);
});

test('가시성 — 보조 글자 토큰과 연한 회갈색을 진하게', () => {
  assert.match(pc, /--pc-sub:#6E6154/);
  assert.match(pc, /\.pcd-dh em, html:not\(\[data-view="mobile"\]\) \.pcso-grp\{color:#7A6C5E\}/);
});

test('가시성 — 메뉴·목록·표 글자 한 단계 확대', () => {
  assert.match(pc, /\.pcn-item\{font-size:14px\}/);
  assert.match(pc, /\.pcv-site b, html:not\(\[data-view="mobile"\]\) \.pcv-client b\{font-size:13.5px\}/);
  assert.match(pc, /\.pcft-row\{font-size:13.5px\}/);
});

test('가시성 — 시트 입력 글자 15px + 포커스 윤곽 강화', () => {
  assert.match(pc, /\.overlay \.sheet textarea\{font-size:15px\}/);
  assert.match(pc, /:focus-visible\{outline:2px solid var\(--pc-accent\); outline-offset:2px\}/);
});
