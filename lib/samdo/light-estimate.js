// 기존 조명 추정 · 원본 톤 샘플링 (v40.88)
//
// 순수 함수 모음(외부 의존성 없음). 원본 사진의 픽셀 통계만으로
//   ① 기존 빛의 색온도(밝은 픽셀의 R/B 비율 → Kelvin 근사)와 주광 방향(밝기 기울기)
//   ② 원본 톤(평균 밝기 · 대비)
// 을 재고, 그 값으로 조명 보정(OHULightAdjust)의 시작값을 원본에 맞게 미세 조정한다.
// 픽셀을 못 읽으면 전부 null — 부르는 쪽은 기존 기본값을 그대로 쓴다(fail-soft).
//
// 색온도 근사의 근거(경험 앵커): sRGB 기준 6500K(D65) 백색은 R≈B(비율 ≈1.0),
// 텅스텐 2700K 는 R 이 B 의 약 2배다. 두 앵커 사이를 구간별 직선으로 잇는다 — 정밀 분광이 아니라
// "따뜻한가 차가운가"를 가르는 근사이며, 결과는 앱이 쓰는 2700~6500K 범위로 자른다.

const KELVIN_ANCHORS = [
  [0.80, 6500], [1.00, 6500], [1.15, 5600], [1.30, 4700],
  [1.50, 3900], [1.75, 3200], [2.05, 2700], [2.40, 2700]
];

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const round50 = (v) => Math.round(v / 50) * 50;

/** 밝은 픽셀의 R/B 비율 → 색온도(K). 비율이 말이 안 되면 null. */
export function kelvinFromRatio(ratio) {
  const r = Number(ratio);
  if (!Number.isFinite(r) || r <= 0) return null;
  const A = KELVIN_ANCHORS;
  if (r <= A[0][0]) return A[0][1];
  for (let i = 1; i < A.length; i++) {
    if (r <= A[i][0]) {
      const [r0, k0] = A[i - 1];
      const [r1, k1] = A[i];
      return round50(clamp(k0 + (k1 - k0) * ((r - r0) / (r1 - r0)), 2700, 6500));
    }
  }
  return A[A.length - 1][1];
}

export const DIRECTION_KO = { left: '왼쪽', right: '오른쪽', top: '위쪽', bottom: '아래쪽', even: '고른 편' };
const DIRECTION_EN = { left: 'the left', right: 'the right', top: 'above', bottom: 'below', even: 'all around' };

function strideOf(px, w, h, opts) {
  if (opts && opts.stride) return opts.stride;
  const n = w * h;
  return px && n > 0 && px.length >= n * 4 ? 4 : 3;
}

/**
 * 픽셀 순회 공통부 — 표본 상한을 두어 큰 이미지에서도 가볍게 돈다.
 * fn(r, g, b, x, y) 를 표본 픽셀마다 부른다.
 */
function eachSample(px, w, h, opts, fn) {
  const W = Math.floor(Number(w) || 0);
  const H = Math.floor(Number(h) || 0);
  if (!px || W < 2 || H < 2 || px.length < W * H * 3) return 0;
  const st = strideOf(px, W, H, opts);
  const total = W * H;
  const step = Math.max(1, Math.floor(total / 120000));
  let n = 0;
  for (let i = 0; i < total; i += step) {
    const o = i * st;
    fn(px[o], px[o + 1], px[o + 2], i % W, Math.floor(i / W));
    n++;
  }
  return n;
}

const luma = (r, g, b) => 0.299 * r + 0.587 * g + 0.114 * b;

/**
 * 기존 조명 추정 — 밝은 쪽 25% 픽셀의 색으로 색온도를, 절반씩 나눈 밝기 차이로 방향을 잰다.
 * @returns {{kelvin:number|null, ratio:number, direction:{from:string, strength:number}}|null}
 */
export function estimateLightFromPixels(px, w, h, opts = {}) {
  const W = Math.floor(Number(w) || 0);
  const H = Math.floor(Number(h) || 0);
  /* 1패스: 휘도 히스토그램으로 상위 25% 문턱을 정한다 */
  const hist = new Array(256).fill(0);
  const n = eachSample(px, W, H, opts, (r, g, b) => { hist[Math.min(255, Math.round(luma(r, g, b)))]++; });
  if (!n) return null;
  let acc = 0;
  let threshold = 255;
  for (let v = 255; v >= 0; v--) {
    acc += hist[v];
    if (acc >= n * 0.25) { threshold = v; break; }
  }
  /* 2패스: 밝은 픽셀의 R/B 평균 + 방향 기울기 */
  let sr = 0, sb = 0, bright = 0;
  let left = 0, right = 0, top = 0, bottom = 0, lc = 0, rc = 0, tc = 0, bc = 0, sum = 0;
  eachSample(px, W, H, opts, (r, g, b, x, y) => {
    const L = luma(r, g, b);
    sum += L;
    if (L >= threshold) { sr += r; sb += b; bright++; }
    if (x < W / 2) { left += L; lc++; } else { right += L; rc++; }
    if (y < H / 2) { top += L; tc++; } else { bottom += L; bc++; }
  });
  const avg = sum / Math.max(1, n);
  const ratio = bright && sb > 0 ? (sr / bright) / (sb / bright) : 0;
  const gx = avg > 0 ? ((right / Math.max(1, rc)) - (left / Math.max(1, lc))) / avg : 0;
  const gy = avg > 0 ? ((bottom / Math.max(1, bc)) - (top / Math.max(1, tc))) / avg : 0;
  let from = 'even';
  let strength = 0;
  if (Math.max(Math.abs(gx), Math.abs(gy)) >= 0.04) {
    if (Math.abs(gx) >= Math.abs(gy)) { from = gx > 0 ? 'right' : 'left'; strength = Math.abs(gx); }
    else { from = gy > 0 ? 'bottom' : 'top'; strength = Math.abs(gy); }
  }
  return {
    kelvin: kelvinFromRatio(ratio),
    ratio: Math.round(ratio * 100) / 100,
    direction: { from, strength: Math.round(strength * 100) / 100 }
  };
}

/**
 * 원본 톤 샘플링 — 평균 밝기(0~1) · 대비(p95−p5 구간, 0~1) · 색온도.
 * @returns {{meanLuma:number, contrast:number, kelvin:number|null}|null}
 */
export function sampleTone(px, w, h, opts = {}) {
  const est = estimateLightFromPixels(px, w, h, opts);
  const hist = new Array(256).fill(0);
  let sum = 0;
  const n = eachSample(px, w, h, opts, (r, g, b) => {
    const L = luma(r, g, b);
    sum += L;
    hist[Math.min(255, Math.round(L))]++;
  });
  if (!n) return null;
  const pct = (p) => {
    let a = 0;
    const target = n * p;
    for (let v = 0; v < 256; v++) { a += hist[v]; if (a >= target) return v; }
    return 255;
  };
  return {
    meanLuma: Math.round((sum / n / 255) * 1000) / 1000,
    contrast: Math.round(((pct(0.95) - pct(0.05)) / 255) * 1000) / 1000,
    kelvin: est ? est.kelvin : null
  };
}

/**
 * 원본 톤에 맞춘 조명 미세 조정 — 목표 평균 밝기 0.55(실내 사진의 중간톤 기준).
 * 밝기는 ±18% 안에서만, 색온도는 표본과 800K 넘게 벌어졌을 때만 1/4 만큼 따라간다.
 * 바꿀 게 없으면 null.
 * @returns {{lightTempK:number, lightBrightness:number, note:string}|null}
 */
export function adjustLightForTone(vl, tone) {
  if (!vl || !tone) return null;
  const mean = Number(tone.meanLuma);
  if (!Number.isFinite(mean) || mean <= 0.02) return null;
  const factor = clamp(0.55 / mean, 0.85, 1.18);
  const bright = Math.round(clamp((Number(vl.lightBrightness) || 1) * factor, 0.4, 2.0) * 100) / 100;
  let temp = Math.round(Number(vl.lightTempK) || 3500);
  const tk = Number(tone.kelvin);
  if (Number.isFinite(tk) && Math.abs(tk - temp) > 800) {
    temp = round50(clamp(temp + (tk - temp) * 0.25, 2700, 6500));
  }
  if (bright === (Number(vl.lightBrightness) || 1) && temp === (Number(vl.lightTempK) || 3500)) return null;
  const note = '원본 톤 맞춤(평균 밝기 ' + mean.toFixed(2) + ' · 대비 ' + (Number(tone.contrast) || 0).toFixed(2) + ')';
  return { lightTempK: temp, lightBrightness: bright, note };
}

/** 추정 결과를 SDXL 프롬프트에 얹을 영어 한 줄로. 방향·색온도가 있을 때만. */
export function lightEstimateHint(est) {
  if (!est || !est.kelvin) return '';
  const warm = est.kelvin <= 3400 ? 'warm' : est.kelvin >= 5200 ? 'cool daylight-toned' : 'neutral';
  const from = est.direction && est.direction.from && est.direction.from !== 'even'
    ? ', coming mainly from ' + (DIRECTION_EN[est.direction.from] || 'one side') : '';
  return 'existing ambient light in the room is ' + warm + ', about ' + est.kelvin + 'K' + from + '; preserve its color and direction';
}
