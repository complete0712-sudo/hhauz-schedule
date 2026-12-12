// v41.20 — 자동 색 인식: 원본에서 잰 타일 색을 지시문에 그대로 쓴다.
//   지시문을 손으로 적지 않아도 원본 색이 렌더에 반영되게 한다.
//   외부 비전 API 없이 로컬 픽셀만으로 동작한다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { nameColor, isTilePixel, summarizeTileColors, autoColorPhrase } from '../lib/samdo/auto-colors.js';
import { buildQwenWorkflow, qwenInstruction } from '../lib/samdo/comfy-qwen.js';

const ofType = (g, t) => Object.entries(g).filter(([, n]) => n.class_type === t);
function firstPrompt(g) {
  return ofType(g, 'TextEncodeQwenImageEditPlus')[0][1].inputs.prompt;
}

/* ── 색 이름 ─────────────────────────────────────────────── */

test('nameColor — 밝기·채도·따뜻함으로 타일 색 이름을 만든다', () => {
  assert.equal(nameColor([0.95, 0.95, 0.95]), 'white');
  assert.equal(nameColor([0.64, 0.64, 0.64]), 'light gray', '원본 타일 평균 ≈0.64 → 밝은 회색');
  assert.equal(nameColor([0.5, 0.5, 0.5]), 'medium gray');
  assert.equal(nameColor([0.3, 0.3, 0.3]), 'dark gray');
  assert.equal(nameColor([0.75, 0.68, 0.58]), 'light beige', '따뜻하고 살짝 채도 있음 → 밝은 베이지');
  assert.equal(nameColor([0.2, 0.5, 0.8]), 'blue');
  assert.equal(nameColor([0.9, 0.9, 0.9]), 'white');
  assert.equal(nameColor([]), '');
});

/* ── 타일 픽셀 판정 ─────────────────────────────────────── */

test('isTilePixel — 도기·물·마커·줄눈은 빼고 타일만 남긴다', () => {
  assert.equal(isTilePixel([0.64, 0.64, 0.64]), true, '회색 타일');
  assert.equal(isTilePixel([0.95, 0.95, 0.95]), false, '흰 도기');
  assert.equal(isTilePixel([0.2, 0.5, 0.85]), false, '파란 물');
  assert.equal(isTilePixel([0.95, 0.8, 0.1]), false, '노란 마커');
  assert.equal(isTilePixel([0.1, 0.1, 0.1]), false, '줄눈·그림자');
  assert.equal(isTilePixel([0.75, 0.68, 0.58]), true, '베이지 타일');
  assert.equal(isTilePixel(null), false);
});

/* ── 요약 ────────────────────────────────────────────────── */

test('summarizeTileColors — 타일 픽셀 평균으로 대표 색을 잡는다', () => {
  var samples = [];
  for (var i = 0; i < 200; i++) samples.push([0.62, 0.62, 0.62]);
  for (var j = 0; j < 60; j++) samples.push([0.72, 0.66, 0.56]);
  for (var k = 0; k < 20; k++) samples.push([0.95, 0.95, 0.95]); // 도기는 제외
  var s = summarizeTileColors(samples);
  assert.equal(s.main, 'light gray');
  assert.equal(s.second, 'light beige');
  assert.ok(s.brightness > 0.6 && s.brightness < 0.7, '평균 밝기 ≈0.64, 실제값 ' + s.brightness);
  assert.equal(s.kept, 260);
  assert.equal(s.total, 280);
  assert.equal(summarizeTileColors([[0.6, 0.6, 0.6]]), null, '샘플 50개 미만이면 null');
  assert.equal(summarizeTileColors([]), null);
});

test('summarizeTileColors — 밝기만 다른 같은 회색은 두 번째 색으로 안 친다', () => {
  var samples = [];
  for (var i = 0; i < 200; i++) samples.push([0.62, 0.62, 0.62]);
  for (var j = 0; j < 60; j++) samples.push([0.5, 0.5, 0.5]); // medium gray — 같은 회색 계열
  var s = summarizeTileColors(samples);
  assert.equal(s.main, 'light gray');
  assert.equal(s.second, '', 'medium gray 는 light gray 와 같은 계열이라 제외');
  assert.equal(s.noBlue, true);
  assert.equal(s.noGreen, true);
});

test('autoColorPhrase — 원본에 파랑·초록이 없으면 타일 제외 문구를 자동 생성한다', () => {
  var samples = [];
  for (var i = 0; i < 200; i++) samples.push([0.62, 0.62, 0.62]);
  var p = autoColorPhrase(samples);
  assert.match(p, /Light gray mosaic walls and large wall and floor tiles/);
  assert.match(p, /the tiles have no blue or green/);
  assert.doesNotMatch(p, /medium gray/);
});

test('autoColorPhrase — 공간별로 면 이름을 바꿔 색을 붙인다', () => {
  var samples = [];
  for (var i = 0; i < 200; i++) samples.push([0.62, 0.62, 0.62]);
  // 기본값(공간 없음)은 욕실 — 기존 동작 유지
  assert.match(autoColorPhrase(samples), /Light gray mosaic walls and large wall and floor tiles/);
  assert.match(autoColorPhrase(samples), /the tiles have no blue or green/);
  assert.match(autoColorPhrase(samples, 'bathroom'), /Light gray mosaic walls/);
  // 침실은 모자이크·타일이 아니라 벽·목재 가구·침구
  var bed = autoColorPhrase(samples, 'bedroom');
  assert.match(bed, /Light gray walls, wood furniture and bedding/);
  assert.match(bed, /the surfaces have no blue or green/);
  assert.doesNotMatch(bed, /mosaic/);
  // 주방·거실
  assert.match(autoColorPhrase(samples, 'kitchen'), /cabinets, countertop and backsplash/);
  assert.match(autoColorPhrase(samples, 'living room'), /walls, sofa and furniture/);
  // 모르는 공간은 벽·바닥
  assert.match(autoColorPhrase(samples, 'garage'), /walls and floor/);
});

/* ── 빌더 배선 ───────────────────────────────────────────── */

test('Qwen — autoColors 가 있으면 지시문에 색 문장이 들어가고, 없으면 안 들어간다', () => {
  var base = { source: 's.png', quality: 'high', variant: 'fp8', seed: 1 };
  var withStr = buildQwenWorkflow(Object.assign({}, base, { autoColors: 'Light gray mosaic walls and large wall and floor tiles, as in the original photo' }));
  assert.match(firstPrompt(withStr.prompt), /Light gray mosaic walls and large wall and floor tiles/);
  assert.equal(withStr.info.autoColors, true);

  var samples = [];
  for (var i = 0; i < 200; i++) samples.push([0.62, 0.62, 0.62]);
  var withArr = buildQwenWorkflow(Object.assign({}, base, { autoColors: samples }));
  assert.match(firstPrompt(withArr.prompt), /Light gray mosaic walls/);
  assert.equal(withArr.info.autoColors, true);

  var plain = buildQwenWorkflow(base);
  assert.doesNotMatch(firstPrompt(plain.prompt), /mosaic walls and large wall and floor tiles/);
  assert.equal(plain.info.autoColors, false);
});

test('qwenInstruction — autoColors 는 첫 패스에만 들어간다', () => {
  var first = qwenInstruction({ first: true, autoColors: 'Tile colors are light gray' });
  assert.match(first, /Tile colors are light gray/);
  var later = qwenInstruction({ first: false, autoColors: 'Tile colors are light gray' });
  assert.doesNotMatch(later, /Tile colors are light gray/);
});
