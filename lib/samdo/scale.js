// 공간 스케일 추정 → 다운라이트 반경 자동 환산 (v40.87)
//
// 순수 함수 모음(외부 의존성 없음). 장면 인식(scene.js)이 세어 준 바닥 타일 가로 장수와
// 타일 규격으로 방 폭을 추정하고, 3인치 다운라이트의 빛 웅덩이 크기를
// OHUDownlight 노드의 radius(짧은 변 대비 비율)로 바꾼다.
// 정보가 없거나 말이 안 되면 null — 부르는 쪽은 기존 기본값 0.13 을 쓴다(fail-soft).
//
// 근거
//   · 타일 규격 기본 600mm — 국내 욕실·주방 바닥 타일의 표준 규격.
//   · 빛 웅덩이 "밝은 중심" 지름 기본 800mm — 3인치 다운라이트(빔각 약 40°)를
//     천장고 2.3m 에서 쏘면 전체 빔 지름은 2·2.3·tan(20°) ≈ 1.67m 이고,
//     눈에 밝게 읽히는 중심부는 그 절반 안팎이다. v40.86 에서 정한
//     "바닥 타일(600mm) 1~1.5장" 기준(600~900mm)의 중간값으로 잡았다.
//   · 이미지 폭이 방 폭 전체를 담는다고 가정한다(탑뷰·단면 사진 기준의 추정치).

export const TILE_MM_DEFAULT = 600;
export const DOWNLIGHT_CORE_MM = 800;
export const DOWNLIGHT_RADIUS_MIN = 0.05;
export const DOWNLIGHT_RADIUS_MAX = 0.6;

const pos = (v) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : 0;
};
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/**
 * 방 폭 추정 — 타일 장수 × 규격.
 * @returns {{roomWidthMm:number, mmPerPx:number}|null}
 */
export function estimateRoomScale(o = {}) {
  const tiles = pos(o.tilesAcross);
  const tileMm = pos(o.tileMm) || TILE_MM_DEFAULT;
  const widthPx = pos(o.widthPx);
  if (!tiles || !widthPx) return null;
  const roomWidthMm = tiles * tileMm;
  if (roomWidthMm < 800 || roomWidthMm > 30000) return null; /* 방 폭으로 말이 안 되면 버린다 */
  return { roomWidthMm: Math.round(roomWidthMm), mmPerPx: roomWidthMm / widthPx };
}

/**
 * 스케일에 맞는 다운라이트 radius — 노드는 pool_r = radius × min(가로, 세로) 로 웅덩이를 찍는다.
 * @returns {{radius:number, roomWidthMm:number, mmPerPx:number, poolDiameterPx:number}|null}
 */
export function downlightRadiusForScale(o = {}) {
  const scale = estimateRoomScale(o);
  if (!scale) return null;
  const widthPx = pos(o.widthPx);
  const heightPx = pos(o.heightPx) || widthPx;
  const minDim = Math.min(widthPx, heightPx);
  const coreMm = pos(o.coreMm) || DOWNLIGHT_CORE_MM;
  const poolDiameterPx = coreMm / scale.mmPerPx;
  const radius = clamp((poolDiameterPx / 2) / minDim, DOWNLIGHT_RADIUS_MIN, DOWNLIGHT_RADIUS_MAX);
  return {
    radius: Math.round(radius * 1000) / 1000,
    roomWidthMm: scale.roomWidthMm,
    mmPerPx: Math.round(scale.mmPerPx * 1000) / 1000,
    poolDiameterPx: Math.round(poolDiameterPx)
  };
}
