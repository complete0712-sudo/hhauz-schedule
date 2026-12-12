// 원본 이미지에서 타일·벽 색을 자동으로 읽어 지시문용 색 이름으로 바꾼다 (v41.20).
//
// 대표님 지시 "지시문없이 자동인식되게해" — 벽타일 색을 손으로 적지 않아도 되게,
// 원본 사진 픽셀에서 직접 색을 재서 지시문 조각을 만든다. 외부 비전 API 없이
// 로컬 픽셀만으로 동작한다 (ComfyUI 로컬 전용 원칙과 같음).
//
// 이미지 디코딩은 호출 쪽에서 한다 (브라우저 canvas / 로컬 분석 스크립트).
// 이 모듈은 RGB 샘플 배열(0~1)만 받아 색 이름을 돌려주는 순수 함수다.

/* ── 픽셀 분류 ─────────────────────────────────────────────── */

/** 도기·세면대·욕조 같은 흰색 (타일 색이 아님) */
function isWhite(p) { return p[0] > 0.92 && p[1] > 0.92 && p[2] > 0.92; }
/** 욕조 물 — 파란 물색 (타일 색이 아님) */
function isBlueWater(p) { return p[2] > 0.45 && (p[2] - p[0]) > 0.25; }
/** 노란 다운라이트 마커 (타일 색이 아님) */
function isYellowMarker(p) {
  return p[0] > 0.6 && p[1] > 0.45 && p[2] < 0.5 && (p[0] - p[2]) > 0.3 && (p[1] - p[2]) > 0.2;
}
/** 줄눈·그림자·윤곽선 — 너무 어두워 색을 재기 어려움 */
function isVeryDark(p) { return p[0] < 0.15 && p[1] < 0.15 && p[2] < 0.15; }

/** 타일·벽·바닥 색으로 쓸 만한 픽셀인가 */
export function isTilePixel(p) {
  if (!Array.isArray(p) || p.length < 3) return false;
  var r = Number(p[0]), g = Number(p[1]), b = Number(p[2]);
  if (![r, g, b].every(function (v) { return Number.isFinite(v) && v >= 0 && v <= 1; })) return false;
  var q = [r, g, b];
  return !isWhite(q) && !isBlueWater(q) && !isYellowMarker(q) && !isVeryDark(q);
}

/* ── 색 이름 ───────────────────────────────────────────────── */

function clamp01(v) { return Math.min(1, Math.max(0, v)); }

/**
 * RGB(0~1) → 영어 색 이름. 타일 색 위주로, 밝기·채도·따뜻함으로 나눈다.
 * - 밝기: >=0.8 흰색 계열, >=0.6 밝은, >=0.4 중간, 그 아래 어두운
 * - 채도(max-min): <0.08 무채색(회색), <0.2 살짝, 그 위 유채색
 * - 따뜻함(R-B): >0.05 따뜻(베이지), <-0.05 차가움(푸른 회색), 그 사이 중성
 */
export function nameColor(p) {
  if (!Array.isArray(p) || p.length < 3) return '';
  var r = clamp01(Number(p[0]) || 0), g = clamp01(Number(p[1]) || 0), b = clamp01(Number(p[2]) || 0);
  var lum = (r + g + b) / 3;
  var sat = Math.max(r, g, b) - Math.min(r, g, b);
  var warm = r - b;
  if (lum >= 0.88 && sat < 0.08) return 'white';
  var tone = lum >= 0.6 ? 'light' : lum >= 0.4 ? 'medium' : 'dark';
  if (sat < 0.08) return tone + ' gray';
  if (sat < 0.2) {
    if (warm > 0.05) return tone + ' beige';
    if (warm < -0.05) return tone + ' blue-gray';
    return tone + ' gray';
  }
  if (warm > 0.1) return 'warm ' + (lum >= 0.6 ? 'tan' : 'brown');
  if (b - r > 0.1) return 'blue';
  if (g - r > 0.05 && g - b > 0.05) return 'green';
  return tone + ' gray';
}

/* ── 요약 ──────────────────────────────────────────────────── */

/**
 * RGB 샘플 배열 → 타일 색 요약.
 * 타일 픽셀만 골라 평균을 내고, 가장 많은 색 이름 두 개까지 돌려준다.
 * 샘플이 너무 적으면 null (지시문을 만들지 않는다).
 */
export function summarizeTileColors(samples) {
  var list = (Array.isArray(samples) ? samples : []).filter(isTilePixel);
  if (list.length < 50) return null;
  var n = list.length;
  var mean = [0, 0, 0];
  list.forEach(function (p) { mean[0] += p[0]; mean[1] += p[1]; mean[2] += p[2]; });
  mean = mean.map(function (v) { return v / n; });
  /* 색 이름별 개수 — 가장 많은 것부터 두 개.
     두 번째 색은 첫 번째와 색상 계열이 다를 때만 (밝기만 다른 같은 회색은 제외).
     그래야 "light gray and medium gray"처럼 모델이 벽을 어둡게 칠하는 일이 없다. */
  var counts = {};
  list.forEach(function (p) {
    var name = nameColor(p);
    counts[name] = (counts[name] || 0) + 1;
  });
  var ranked = Object.keys(counts).sort(function (a, b) { return counts[b] - counts[a]; });
  var main = ranked[0] || nameColor(mean);
  var hueOf = function (name) { return String(name).replace(/^(light|medium|dark|warm)\s+/, ''); };
  var second = '';
  for (var i = 1; i < ranked.length; i++) {
    if (counts[ranked[i]] >= n * 0.15 && hueOf(ranked[i]) !== hueOf(main)) { second = ranked[i]; break; }
  }
  /* 파랑·초록이 원본 타일에 전혀 없으면, 모델이 물색을 모자이크에 옮기는 일을 막기 위해
     제외 문구를 자동 생성한다 (손으로 "no blue"를 적지 않아도 된다).
     유리·물 반사 픽셀 몇 개(전체의 0.2%)는 무시하고, 5% 이상일 때만 "있다"고 본다. */
  var blueCount = 0, greenCount = 0;
  list.forEach(function (p) {
    if ((p[2] - p[0]) > 0.1) blueCount++;
    if ((p[1] - p[0]) > 0.05 && (p[1] - p[2]) > 0.05) greenCount++;
  });
  var hasBlue = blueCount / n > 0.05;
  var hasGreen = greenCount / n > 0.05;
  return {
    main: main,
    second: second,
    mean: mean.map(function (v) { return Math.round(v * 1000) / 1000; }),
    brightness: Math.round(((mean[0] + mean[1] + mean[2]) / 3) * 1000) / 1000,
    kept: n,
    total: samples.length,
    noBlue: !hasBlue,
    noGreen: !hasGreen
  };
}

/* ── 공간별 표면 이름 ────────────────────────────────────────
   공간마다 색을 붙일 면이 다르다 (욕실=모자이크·타일, 침실=벽·목재 가구·침구,
   주방=수납장·상판·백스플래시, 거실=벽·소파·가구). 공간을 모르면 벽·바닥으로 쓴다. */
var SPACE_SURFACES = {
  bathroom: 'mosaic walls and large wall and floor tiles',
  bedroom: 'walls, wood furniture and bedding',
  kitchen: 'cabinets, countertop and backsplash',
  living: 'walls, sofa and furniture',
  livingroom: 'walls, sofa and furniture',
};
var SPACE_WORD = { bathroom: 'tiles' };

function surfacesFor(space) {
  var s = String(space || '').toLowerCase().replace(/[\s_-]+/g, '');
  if (!s) return SPACE_SURFACES.bathroom; // 기본값: 욕실 (기존 동작 유지)
  if (SPACE_SURFACES[s]) return SPACE_SURFACES[s];
  return 'walls and floor';
}
function surfaceWordFor(space) {
  var s = String(space || '').toLowerCase().replace(/[\s_-]+/g, '');
  if (!s) return 'tiles'; // 기본값: 욕실
  return SPACE_WORD[s] || 'surfaces';
}

/**
 * RGB 샘플 배열 → 지시문에 그대로 붙일 색 문장. 샘플이 부족하면 ''.
 * space(욕실·침실·주방·거실)를 주면 그 공간의 면 이름으로 색을 붙인다.
 * 색을 문장이 아니라 형용사구로 면에 직접 붙여 쓴다 ("Light gray mosaic walls").
 * "The mosaic walls are light gray" 같은 서술문은 모델이 자기 선입견(파란 유리 모자이크)으로
 * 덮어버리고, "Gray mosaic" 같은 형용사구는 그대로 먹힌다 (v21 실증 vs v25 실패).
 * 예: "Light gray mosaic walls and large wall and floor tiles, as in the original
 * photo — match them exactly and do not invent new colors; the tiles have no blue or green."
 */
export function autoColorPhrase(samples, space) {
  var s = summarizeTileColors(samples);
  if (!s) return '';
  var colors = s.second && s.second !== s.main ? s.main + ' and ' + s.second : s.main;
  var out = colors.charAt(0).toUpperCase() + colors.slice(1) +
    ' ' + surfacesFor(space) + ', as in the original photo' +
    ' — match them exactly and do not invent new colors';
  var excluded = [];
  if (s.noBlue) excluded.push('blue');
  if (s.noGreen) excluded.push('green');
  if (excluded.length) out += '; the ' + surfaceWordFor(space) + ' have no ' + excluded.join(' or ');
  return out;
}
