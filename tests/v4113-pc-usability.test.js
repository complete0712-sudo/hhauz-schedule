// v41.15 — PC 버전 사용성 최적화 (사용편의성 최우선)
//   감사(2026-12-11)에서 나온 추천 묶음 8종: 본문 폭 캡 · 통합검색 키보드 ·
//   시트 폭/정렬 · 인쇄 헤더 · 대시보드 글자 하한 · 모달 포커스 · 견적 폭 제한.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const pc = readFileSync(new URL('../public/css/pc.css', import.meta.url), 'utf8');
const app = readFileSync(new URL('../public/css/app.css', import.meta.url), 'utf8');
const pcjs = readFileSync(new URL('../public/js/app-pc.js', import.meta.url), 'utf8');
const sw = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');

test('판 — sw 캐시가 v41.15', () => {
  assert.match(sw, /ohu-schedule-v41\.15/);
});

test('본문 폭 — PC .content 는 1560px 캡 + 중앙 정렬, 자재 작업공간만 전폭 유지', () => {
  assert.match(pc, /\.content\{\s*max-width:1560px !important; width:100%; margin:0 auto/);
  assert.match(pc, /body\.mat-ws \.content\{padding:0 !important; max-width:none !important; margin:0\}/);
});

test('견적 화면 — body.est-view 일 때만 본문 폭 1180px', () => {
  assert.match(pc, /body\.est-view \.content\{max-width:1180px\}/);
});

test('시트 폭 — PC에서 .sheet/.all-sheet 720px, 현장 선택 spk 480px', () => {
  assert.match(pc, /\.overlay \.sheet\{max-width:720px\}/);
  assert.match(pc, /\.sheetwrap \.all-sheet\{max-width:720px\}/);
  assert.match(pc, /\.spk-modal\{max-width:480px\}/);
});

test('시트 가운데 정렬 — 하한이 PC 레이어와 같은 900px 로 통일', () => {
  assert.match(app, /@media \(min-width:900px\)\{\s*\.overlay\{align-items:center;padding:32px\}/);
  assert.doesNotMatch(app, /@media \(min-width:1000px\)\{\s*\.overlay\{align-items:center/);
});

test('통합검색 — ↑↓ 이동 · Enter 열기가 실제로 배선됨', () => {
  assert.match(pcjs, /e\.key === 'ArrowDown'.*pcSearchMove\(1\)/);
  assert.match(pcjs, /e\.key === 'ArrowUp'.*pcSearchMove\(-1\)/);
  assert.match(pcjs, /e\.key === 'Enter'.*pcSearchEnter\(\)/);
  assert.match(pcjs, /function pcSearchSel\(/);
  assert.match(pc, /\.pcso-row\.on\{/);
});

test('인쇄 — PC 헤더는 찍지 않고 대시보드 카드는 페이지 경계에서 자르지 않음', () => {
  assert.match(pc, /@media print\{\s*\.pchead\{display:none !important\}\s*\.pcd-card\{break-inside:avoid\}\s*\}/);
});

test('대시보드 글자 — 주간 일정 등 최소 11px 하한', () => {
  assert.match(pc, /\.pcd-ev small\{font-size:11px\}/);
  assert.match(pc, /\.pcd-ev b\{font-size:11px\}/);
  assert.match(pc, /\.pcd-evmore\{font-size:11px\}/);
});

test('모달 포커스 — 열리면 첫 입력으로, 닫히면 원래 자리로 (PC 전용 워치)', () => {
  assert.match(pcjs, /function pcFocusWatch\(\)/);
  assert.match(pcjs, /pcFocusWatch\(\);/);
  assert.match(pcjs, /MutationObserver/);
});
