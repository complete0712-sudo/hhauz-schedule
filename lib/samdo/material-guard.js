// 마감재 오적용 방지 — 순수 측정 함수 (v41.1)
//
// 영역별 다시 그리기(인페인팅)가 지정 영역 밖까지 번지거나, 입힌 자재 색이 참조 사진과
// 다르게 나오면 결과는 조용히 틀어진다. 이 파일은 그 두 가지를 재는 순수 함수만 모은다.
// 실제 강제는 PC 의 ComfyUI 안에서 도는 OHUCompositeGuard 노드(ohu_nodes)가 같은 수식으로
// 수행하고, 여기 함수들은 같은 판정을 서버·시험에서 재현·검증하기 위한 기준 구현이다.
//
// 입력 규약: 픽셀은 RGB 순서의 ArrayLike(0~255 또는 0~1 — 값 범위를 자동 판별하지 않으므로
// 부르는 쪽이 before/after/ref 를 같은 스케일로 맞춰야 한다), mask 는 0~1 Float 계열.
// 계산할 수 없으면 null — 부르는 쪽은 검수를 조용히 건너뛴다(fail-soft).

/* 임계값 근거
   · OUTSIDE_CHANGE_MAX = 0.02 (0~1 스케일 평균 절대차 ≈ 5.1/255):
     같은 latent 를 VAE 로 다시 디코딩만 해도 생기는 평균 변화는 대략 0.005~0.015 수준이다.
     0.02 를 넘으면 "디코딩 노이즈"가 아니라 영역 밖까지 다시 그려진 것으로 본다.
   · OUTSIDE_MASK_EPS = 0.05: 부드러운 마스크 값이 이 이하면 합성 가중이 5% 미만이라
     사실상 마스크 밖으로 취급한다(feather 경계 안쪽은 검사에서 제외해 오탐을 줄인다).
   · COLOR_DRIFT_WARN = ΔE(CIE76) 12: ΔE 2.3 이 최소 식별 차이, 5 전후면 눈으로 구분,
     10 을 넘으면 "다른 색"으로 읽힌다. 자재 참조 사진에는 촬영 조명이 섞여 있어
     평균색이 그대로 재현되진 않으므로, 경고선은 12 로 여유를 뒀다. (둘 다 실측 보정 필요) */
export const OUTSIDE_CHANGE_MAX = 0.02;
export const OUTSIDE_MASK_EPS = 0.05;
export const COLOR_DRIFT_WARN = 12;

function dims(w, h, arrays) {
  const W = Math.floor(Number(w) || 0);
  const H = Math.floor(Number(h) || 0);
  if (W < 1 || H < 1) return null;
  for (const a of arrays) if (!a || a.length < W * H) return null;
  return { W, H, n: W * H };
}

/**
 * 마스크 밖 픽셀 변화량 — before(합성 전)와 after(재그리기 결과)를 마스크 밖에서만 비교한다.
 * @param {ArrayLike<number>} before RGB 픽셀 (길이 >= w*h*3)
 * @param {ArrayLike<number>} after  RGB 픽셀 (before 와 같은 크기·스케일)
 * @param {ArrayLike<number>} mask   0~1 (길이 >= w*h)
 * @returns {{mean:number, frac:number, pixels:number}|null}
 *   mean: 마스크 밖 평균 절대차(입력 스케일 기준) · frac: OUTSIDE_CHANGE_MAX 를 넘은 픽셀 비율(0~1 스케일 환산 후)
 */
export function outsideMaskChange(before, after, mask, w, h) {
  const d = dims(w, h, [mask]);
  if (!d || !before || !after || before.length < d.n * 3 || after.length < d.n * 3) return null;
  /* RGBA(ImageData)면 4, RGB면 3 — meanColor 와 같은 판별. */
  const stride = before.length >= d.n * 4 && after.length >= d.n * 4 ? 4 : 3;
  /* 스케일 판별: 1.0 을 넘는 값이 있으면 0~255 로 본다(before 기준). */
  let scale = 1;
  for (let i = 0; i < d.n * stride; i += 997) { if (before[i] > 1.0001) { scale = 255; break; } }
  let sum = 0;
  let over = 0;
  let cnt = 0;
  for (let p = 0; p < d.n; p++) {
    if (mask[p] > OUTSIDE_MASK_EPS) continue;
    const j = p * stride;
    const diff = (Math.abs(after[j] - before[j]) + Math.abs(after[j + 1] - before[j + 1]) + Math.abs(after[j + 2] - before[j + 2])) / 3;
    sum += diff;
    if (diff / scale > OUTSIDE_CHANGE_MAX) over++;
    cnt++;
  }
  if (!cnt) return null;
  return { mean: sum / cnt / scale, frac: over / cnt, pixels: cnt };
}

/** 마스크 안(>= minMask) 픽셀의 평균 RGB. mask 가 없으면 전체 평균. 반환은 입력 스케일 그대로. */
export function meanColor(pixels, mask, w, h, minMask) {
  const d = dims(w, h, mask ? [mask] : []);
  if (!d || !pixels || pixels.length < d.n * 3) return null;
  /* 캔버스 ImageData 는 RGBA(4), 순수 배열은 RGB(3) — 길이로 보폭을 가린다. */
  const stride = pixels.length >= d.n * 4 ? 4 : 3;
  const thr = minMask == null ? 0.5 : Number(minMask);
  let r = 0, g = 0, b = 0, cnt = 0;
  for (let p = 0; p < d.n; p++) {
    if (mask && mask[p] < thr) continue;
    const j = p * stride;
    r += pixels[j]; g += pixels[j + 1]; b += pixels[j + 2];
    cnt++;
  }
  if (!cnt) return null;
  return { r: r / cnt, g: g / cnt, b: b / cnt, pixels: cnt };
}

/* sRGB(0~255) → CIE Lab(D65). 표준 변환 — Python 노드의 rgb_to_lab_np 와 같은 식. */
export function rgbToLab(r, g, b) {
  const lin = (v) => {
    const s = Math.min(255, Math.max(0, Number(v) || 0)) / 255;
    return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  const R = lin(r), G = lin(g), B = lin(b);
  const x = (R * 0.4124 + G * 0.3576 + B * 0.1805) / 0.95047;
  const y = (R * 0.2126 + G * 0.7152 + B * 0.0722) / 1.0;
  const z = (R * 0.0193 + G * 0.1192 + B * 0.9505) / 1.08883;
  const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const fx = f(x), fy = f(y), fz = f(z);
  return { l: 116 * fy - 16, a: 500 * (fx - fy), b: 200 * (fy - fz) };
}

/** 두 평균색의 Lab 거리(ΔE CIE76). 입력은 0~255 스케일 {r,g,b}. */
export function colorDistanceLab(c1, c2) {
  if (!c1 || !c2) return null;
  const p = rgbToLab(c1.r, c1.g, c1.b);
  const q = rgbToLab(c2.r, c2.g, c2.b);
  return Math.sqrt((p.l - q.l) ** 2 + (p.a - q.a) ** 2 + (p.b - q.b) ** 2);
}

/**
 * 자재 색 드리프트 — 적용 영역(결과 이미지의 마스크 안) 평균색과 참조 자재 사진 평균색의 거리.
 * 참조 사진은 전체 평균을 쓴다(자재 사진은 대부분 그 자재가 화면을 채운다).
 * @returns {{deltaE:number, warn:boolean, applied:{r,g,b}, reference:{r,g,b}}|null}
 */
export function materialColorDrift(resultPixels, refPixels, mask, w, h, refW, refH) {
  const applied = meanColor(resultPixels, mask, w, h, 0.5);
  const reference = meanColor(refPixels, null, refW == null ? w : refW, refH == null ? h : refH, 0);
  if (!applied || !reference) return null;
  /* 결과·참조가 0~1 스케일이면 255 로 올려 Lab 변환 규약(0~255)에 맞춘다. */
  const up = (c) => (c.r <= 1.0001 && c.g <= 1.0001 && c.b <= 1.0001
    ? { r: c.r * 255, g: c.g * 255, b: c.b * 255 } : c);
  const deltaE = colorDistanceLab(up(applied), up(reference));
  if (deltaE == null) return null;
  return { deltaE: Math.round(deltaE * 10) / 10, warn: deltaE > COLOR_DRIFT_WARN, applied: applied, reference: reference };
}
