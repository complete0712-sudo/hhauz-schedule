// 렌더 결과 자동 검수 — 구조 일치율 (v40.87)
//
// 순수 알고리즘(외부 의존성 없음 · node 시험 가능). 두 이미지의 그레이스케일 픽셀을 받아
// Sobel 엣지 강도 맵을 만들고, 두 맵의 겹침(IoU 방식: Σmin / Σmax)을 0~100 점수로 돌려준다.
// 색·밝기가 바뀌어도 선(벽 경계·가구 윤곽)이 그대로면 높은 점수가 나오고,
// 배치가 무너지면 낮아진다. 사진 자체의 유사도가 아니라 **구조(엣지)** 만 본다.
//
//   · 두 입력 모두 엣지가 없으면(단색) 100 — 둘 다 구조가 없는 그림으로 본다.
//   · 입력이 비었거나 크기가 다르면 null — 부르는 쪽은 검수를 조용히 건너뛴다(fail-soft).
//
// v41.22 — 스케치업 캡처를 원본으로 비교하면, 결과(사진)에는 없는 검은 윤곽선이 원본 엣지를 차지해
// 배치가 그대로여도 점수가 낮게 나와 "구조 변경 의심" 오탐과 불필요한 재렌더를 만들었다.
// opts.cleanSource 를 주면 원본에서 얇은 어두운 선을 먼저 메운 뒤(PC 의 OHULineClean 과 같은 closing)
// 비교한다. 면 경계(밝기가 바뀌는 곳)는 남으므로 구조 검사는 그대로 유효하다.
// 'auto' 는 원본이 스케치로 보일 때(진한 얇은 선 비율 ≥ SKETCH_INK_MIN)만 메운다.

/** 그레이스케일 배열 → Sobel 그래디언트 크기 맵(Float32Array, 가장자리 1px은 0). */
export function edgeMap(gray, w, h) {
  const W = Math.floor(Number(w) || 0);
  const H = Math.floor(Number(h) || 0);
  const out = new Float32Array(Math.max(0, W * H));
  if (!gray || gray.length < W * H || W < 3 || H < 3) return out;
  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      const i = y * W + x;
      const gx = -gray[i - W - 1] - 2 * gray[i - 1] - gray[i + W - 1]
        + gray[i - W + 1] + 2 * gray[i + 1] + gray[i + W + 1];
      const gy = -gray[i - W - 1] - 2 * gray[i - W] - gray[i - W + 1]
        + gray[i + W - 1] + 2 * gray[i + W] + gray[i + W + 1];
      out[i] = Math.sqrt(gx * gx + gy * gy);
    }
  }
  return out;
}

/* 1차원 슬라이딩 최대/최소(창 2r+1) — 가로 다음 세로로 두 번 부르면 정사각 창 팽창·침식이 된다. */
function slide(src, W, H, r, horizontal, isMax) {
  const out = new Float32Array(W * H);
  for (let a = 0; a < (horizontal ? H : W); a++) {
    const n = horizontal ? W : H;
    for (let b = 0; b < n; b++) {
      let v = isMax ? -Infinity : Infinity;
      for (let k = Math.max(0, b - r); k <= Math.min(n - 1, b + r); k++) {
        const x = horizontal ? src[a * W + k] : src[k * W + a];
        if (isMax ? x > v : x < v) v = x;
      }
      out[horizontal ? a * W + b : b * W + a] = v;
    }
  }
  return out;
}

/** 그레이스케일 closing(팽창→침식). 창보다 얇은 어두운 선만 주변 밝기로 메워진다. */
export function grayClosing(gray, w, h, r) {
  const W = Math.floor(Number(w) || 0), H = Math.floor(Number(h) || 0), R = Math.max(1, Math.floor(r || 2));
  const g = Float32Array.from({ length: W * H }, (_, i) => gray[i]);
  const dil = slide(slide(g, W, H, R, true, true), W, H, R, false, true);
  return slide(slide(dil, W, H, R, true, false), W, H, R, false, false);
}

/* 얇은 어두운 선 비율 — PC 노드 OHULineClean 의 sketch_ink_ratio 와 같은 기준(0~255 그레이).
   실측(긴 변 512~1376px): 스케치업 캡처 0.70~2.65% · 실사 렌더 0.16~0.28% → 경계 0.45% */
export const SKETCH_INK_MIN = 0.0045;
export function sketchInkRatio(gray, w, h) {
  const W = Math.floor(Number(w) || 0), H = Math.floor(Number(h) || 0);
  if (!gray || W < 3 || H < 3 || gray.length < W * H) return 0;
  const c = grayClosing(gray, W, H, 2);
  let n = 0;
  for (let i = 0; i < W * H; i++) if (c[i] - gray[i] > 0.15 * 255 && gray[i] < 0.5 * 255) n++;
  return n / (W * H);
}

/** 얇은 어두운 선 메우기 — 메운 그레이스케일(Float32Array)을 돌려준다. strength 는 0~255 차이 기준. */
export function suppressThinLines(gray, w, h, opts) {
  const o = opts || {};
  const W = Math.floor(Number(w) || 0), H = Math.floor(Number(h) || 0);
  const s = Number.isFinite(o.strength) ? o.strength : 0.06 * 255;
  const c = grayClosing(gray, W, H, o.width || 2);
  const out = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) {
    const d = c[i] - gray[i];
    const m = Math.min(1, Math.max(0, (d - s) / s));
    out[i] = gray[i] + d * m;
  }
  return out;
}

/**
 * 구조 일치 점수 0~100 (정수). 계산할 수 없으면 null.
 * @param {ArrayLike<number>} a 원본 그레이스케일(0~255)
 * @param {ArrayLike<number>} b 결과 그레이스케일(0~255) — a 와 같은 크기여야 한다
 * @param {{cleanSource?: boolean|'auto'}} [opts] v41.22 — 원본의 스케치업 선을 빼고 비교
 */
export function structureScore(a, b, w, h, opts) {
  const W = Math.floor(Number(w) || 0);
  const H = Math.floor(Number(h) || 0);
  if (!a || !b || W < 3 || H < 3 || a.length < W * H || b.length < W * H) return null;
  /* v41.22 — 스케치 원본의 그린 선을 빼고 비교(opts.cleanSource: true | 'auto'). 기본은 종전 동작 */
  const cs = opts && opts.cleanSource;
  if (cs === true || (cs === 'auto' && sketchInkRatio(a, W, H) >= SKETCH_INK_MIN)) a = suppressThinLines(a, W, H);
  const ea = edgeMap(a, W, H);
  const eb = edgeMap(b, W, H);
  let sumMin = 0;
  let sumMax = 0;
  for (let i = 0; i < W * H; i++) {
    const x = ea[i];
    const y = eb[i];
    sumMin += x < y ? x : y;
    sumMax += x > y ? x : y;
  }
  if (sumMax <= 0) return 100;
  return Math.round((sumMin / sumMax) * 100);
}
