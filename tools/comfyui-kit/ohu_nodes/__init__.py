"""O:HU 전용 ComfyUI 노드

OHURegionMask
  OneFormer ADE20K 영역 지도에서 '바닥/벽/천장/가구…' 영역 마스크를 만든다.
  기본 ImageColorToMask 는 색이 정확히 같아야만 잡혀서, 경계가 섞인 색이나
  리사이즈된 지도에서 구멍이 난다. 이 노드는
    · 색 허용오차(tolerance)로 비슷한 색까지 잡고
    · 작은 점 노이즈를 지우고(open), 영역을 조금 넓히고(grow)
    · 인페인팅용 부드러운 경계(feather) 마스크를 따로 내보낸다.
  출력: mask(딱 맞는 경계, IP-Adapter 용) / soft_mask(부드러운 경계, 인페인팅·합성 용) / coverage(화면 중 비율 0~1)
"""
import numpy as np

REGION_COLORS = {
    "floor": [(80, 50, 50), (255, 9, 92)],
    "wall": [(120, 120, 120)],
    "ceiling": [(120, 120, 80)],
    "cabinet": [(224, 5, 255), (255, 7, 71), (7, 255, 255), (6, 51, 255)],
    "door": [(8, 255, 51)],
    "counter": [(235, 12, 255), (0, 255, 41)],
    "curtain": [(255, 51, 7), (0, 61, 255)],
}


def _box_sum(a, r, axis):
    """axis 방향으로 반경 r 상자 합 (가장자리는 0 채움)."""
    if r <= 0:
        return a
    pad = [(0, 0)] * a.ndim
    pad[axis] = (r + 1, r)
    c = np.cumsum(np.pad(a, pad), axis=axis)
    n = a.shape[axis]
    hi = np.take(c, np.arange(2 * r + 1, 2 * r + 1 + n), axis=axis)
    lo = np.take(c, np.arange(0, n), axis=axis)
    return hi - lo


def _dilate(m, r):
    if r <= 0:
        return m
    s = _box_sum(_box_sum(m.astype(np.float32), r, 0), r, 1)
    return (s > 0.5).astype(np.float32)


def _erode(m, r):
    if r <= 0:
        return m
    return 1.0 - _dilate(1.0 - m, r)


def _blur(m, r):
    if r <= 0:
        return m
    k = 2 * r + 1
    out = m.astype(np.float32)
    for _ in range(3):  # 상자 블러 3번 ≈ 가우시안
        out = _box_sum(_box_sum(out, r, 0), r, 1) / (k * k)
    return np.clip(out, 0.0, 1.0)


def region_mask_np(seg, colors, tolerance=24, clean=2, grow=6, feather=12):
    """seg: HxWx3 uint8. 반환 (mask, soft, coverage)."""
    seg = seg.astype(np.int16)
    m = np.zeros(seg.shape[:2], dtype=bool)
    for c in colors:
        d = np.abs(seg - np.array(c, dtype=np.int16)).max(axis=2)
        m |= d <= tolerance
    m = m.astype(np.float32)
    if clean > 0:  # 작은 점 지우기(open) 후 작은 구멍 메우기(close)
        m = _dilate(_erode(m, clean), clean)
        m = _erode(_dilate(m, clean), clean)
    hard = _dilate(m, grow)
    soft = _blur(hard, max(1, feather // 2)) if feather > 0 else hard
    soft = np.maximum(soft, m)  # 영역 안쪽은 항상 1
    return hard, soft, float(m.mean())


class OHURegionMask:
    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "segmentation": ("IMAGE",),
                "region": (list(REGION_COLORS.keys()),),
                "tolerance": ("INT", {"default": 24, "min": 0, "max": 120}),
                "grow": ("INT", {"default": 6, "min": 0, "max": 64}),
                "feather": ("INT", {"default": 12, "min": 0, "max": 64}),
            },
            "optional": {"reference": ("IMAGE",)},
        }

    RETURN_TYPES = ("MASK", "MASK", "FLOAT")
    RETURN_NAMES = ("mask", "soft_mask", "coverage")
    FUNCTION = "run"
    CATEGORY = "O:HU"

    def run(self, segmentation, region, tolerance, grow, feather, reference=None):
        import torch
        import torch.nn.functional as F

        seg = (segmentation[0].clamp(0, 1) * 255.0).round().byte().cpu().numpy()[..., :3]
        hard, soft, cov = region_mask_np(seg, REGION_COLORS[region], tolerance, 2, grow, feather)
        hard_t = torch.from_numpy(hard)[None]
        soft_t = torch.from_numpy(soft)[None]
        if reference is not None:
            h, w = reference.shape[1], reference.shape[2]
            if hard_t.shape[1:] != (h, w):
                hard_t = (F.interpolate(hard_t[None], size=(h, w), mode="bilinear", align_corners=False)[0] > 0.5).float()
                soft_t = F.interpolate(soft_t[None], size=(h, w), mode="bilinear", align_corners=False)[0].clamp(0, 1)
        print(f"[O:HU] {region}: 화면의 {cov * 100:.1f}%")
        return (hard_t, soft_t, cov)


NODE_CLASS_MAPPINGS = {"OHURegionMask": OHURegionMask}
NODE_DISPLAY_NAME_MAPPINGS = {"OHURegionMask": "O:HU 영역 마스크"}
