// 렌더 결과 자동 검수 — 구조 일치율 (v40.87)
//
// 순수 알고리즘(외부 의존성 없음 · node 시험 가능). 두 이미지의 그레이스케일 픽셀을 받아
// Sobel 엣지 강도 맵을 만들고, 두 맵의 겹침(IoU 방식: Σmin / Σmax)을 0~100 점수로 돌려준다.
// 색·밝기가 바뀌어도 선(벽 경계·가구 윤곽)이 그대로면 높은 점수가 나오고,
// 배치가 무너지면 낮아진다. 사진 자체의 유사도가 아니라 **구조(엣지)** 만 본다.
//
//   · 두 입력 모두 엣지가 없으면(단색) 100 — 둘 다 구조가 없는 그림으로 본다.
//   · 입력이 비었거나 크기가 다르면 null — 부르는 쪽은 검수를 조용히 건너뛴다(fail-soft).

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

/**
 * 구조 일치 점수 0~100 (정수). 계산할 수 없으면 null.
 * @param {ArrayLike<number>} a 원본 그레이스케일(0~255)
 * @param {ArrayLike<number>} b 결과 그레이스케일(0~255) — a 와 같은 크기여야 한다
 */
export function structureScore(a, b, w, h) {
  const W = Math.floor(Number(w) || 0);
  const H = Math.floor(Number(h) || 0);
  if (!a || !b || W < 3 || H < 3 || a.length < W * H || b.length < W * H) return null;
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
