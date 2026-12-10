"""O:HU 전용 ComfyUI 노드

OHURegionMask
  OneFormer ADE20K 영역 지도에서 '바닥/벽/천장/가구…' 영역 마스크를 만든다.
  기본 ImageColorToMask 는 색이 정확히 같아야만 잡혀서, 경계가 섞인 색이나
  리사이즈된 지도에서 구멍이 난다. 이 노드는
    · 색 허용오차(tolerance)로 비슷한 색까지 잡고
    · 작은 점 노이즈를 지우고(open), 영역을 조금 넓히고(grow)
    · 인페인팅용 부드러운 경계(feather) 마스크를 따로 내보낸다.
  출력: mask(딱 맞는 경계, IP-Adapter 용) / soft_mask(부드러운 경계, 인페인팅·합성 용) / coverage(화면 중 비율 0~1)

OHUDownlight (v40.85)
  스케치업 도면의 노란 천장조명 표시(마커)를 찾아, 그 위치 그대로 천장
  다운라이트 빛 웅덩이를 심는다. 마커 원반은 빛으로 덮어 사라진다.
  출력: image / light_mask / marker_count

OHULightAdjust (v40.85)
  색온도(Kelvin)와 밝기(노출)를 조정한다. 휘도를 보존하는 화이트밸런스 이동이라
  색만 따뜻/차갑게 기울고 전체 밝기는 brightness 로만 바뀐다. 마스크를 주면 그 영역만.

OHUReprojectView (v40.85)
  깊이 지도를 이용해 카메라를 yaw/pitch 만큼 돌린 새 시점으로 다시 투영한다.
  전방 스플랫 + z-버퍼, 구멍은 최근접 채움. 출력: image / hole_mask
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


# ============================================================ v40.85 — 조명 · 각도 노드

def kelvin_rgb(kelvin):
    """색온도(K) → RGB 0~1 (Tanner Helland 근사식). 최대 채널 1로 정규화한 게인으로 돌려준다."""
    t = float(min(40000.0, max(1000.0, kelvin))) / 100.0
    if t <= 66:
        r = 255.0
        g = 99.4708025861 * np.log(t) - 161.1195681661
        b = 0.0 if t <= 19 else 138.5177312231 * np.log(t - 10) - 305.0447927307
    else:
        r = 329.698727446 * ((t - 60) ** -0.1332047592)
        g = 288.1221695283 * ((t - 60) ** -0.0755148492)
        b = 255.0
    rgb = np.clip(np.array([r, g, b], dtype=np.float64), 0.0, 255.0) / 255.0
    m = rgb.max()
    return (rgb / m) if m > 0 else rgb


def kelvin_gains(kelvin, neutral=6500.0):
    """neutral 색온도 대비 채널 게인 — 휘도(Rec.601)를 보존하도록 다시 정규화한다."""
    g = kelvin_rgb(kelvin) / np.maximum(kelvin_rgb(neutral), 1e-6)
    lum = float(np.dot(g, [0.299, 0.587, 0.114]))
    return g / lum if lum > 0 else g


def find_yellow_markers(img, min_area=20, max_area_ratio=0.05):
    """채도 높은 노란 덩어리(천장조명 표시)를 찾아 [(cx, cy, r)] 목록을 돌려준다. img: HxWx3 float 0~1."""
    a = np.asarray(img, dtype=np.float32)
    h, w = a.shape[:2]
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    yellow = (r > 0.62) & (g > 0.48) & (b < 0.48) & ((r - b) > 0.34) & ((g - b) > 0.22)
    ys, xs = np.nonzero(yellow)
    if len(xs) == 0:
        return []
    # 노란 픽셀끼리 이웃(8방향)이면 한 덩어리로 — 픽셀 수가 적어 BFS 로 충분하다
    pts = set(zip(xs.tolist(), ys.tolist()))
    markers = []
    max_area = max_area_ratio * h * w
    while pts:
        seed = pts.pop()
        stack = [seed]
        comp = [seed]
        while stack:
            x, y = stack.pop()
            for dx in (-1, 0, 1):
                for dy in (-1, 0, 1):
                    nb = (x + dx, y + dy)
                    if nb in pts:
                        pts.discard(nb)
                        stack.append(nb)
                        comp.append(nb)
        area = len(comp)
        if area < min_area or area > max_area:
            continue
        arr = np.array(comp, dtype=np.float64)
        bw = arr[:, 0].max() - arr[:, 0].min() + 1
        bh = arr[:, 1].max() - arr[:, 1].min() + 1
        if bw / max(bh, 1) > 3.0 or bh / max(bw, 1) > 3.0:
            continue  # 길쭉한 노란 선·면은 마커가 아니다
        cx, cy = arr.mean(axis=0)
        markers.append((float(cx), float(cy), float(np.sqrt(area / np.pi))))
    markers.sort(key=lambda m: (m[1], m[0]))
    return markers


def downlight_np(img, color_temp=3500, brightness=1.0, radius=0.13):
    """마커 위치에 색온도 빛 웅덩이를 screen 블렌드로 심는다. 반환 (image, light_mask, markers)."""
    a = np.clip(np.asarray(img, dtype=np.float32), 0.0, 1.0).copy()
    h, w = a.shape[:2]
    markers = find_yellow_markers(a)
    field = np.zeros((h, w), dtype=np.float32)
    if not markers:
        return a, field, markers
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    light = kelvin_rgb(color_temp).astype(np.float32)
    pool_r = max(8.0, float(radius) * min(h, w))
    for cx, cy, mr in markers:
        d2 = (xx - cx) ** 2 + (yy - cy) ** 2
        fall = np.exp(-2.4 * d2 / (pool_r ** 2)).astype(np.float32)
        core = np.exp(-2.4 * d2 / (max(mr * 1.6, 4.0) ** 2)).astype(np.float32)
        field = np.maximum(field, fall)
        # 마커 원반은 빛 색으로 덮는다(표시가 남지 않게)
        cover = np.clip(core * 1.15, 0.0, 1.0)[..., None]
        a = a * (1.0 - cover) + (light * 0.98) * cover
    glow = np.clip(field * float(brightness) * 0.9, 0.0, 1.0)[..., None]
    a = 1.0 - (1.0 - a) * (1.0 - light[None, None, :] * glow)  # screen 블렌드
    return np.clip(a, 0.0, 1.0), np.clip(field, 0.0, 1.0), markers


def light_adjust_np(img, color_temp=3500, brightness=1.0, mask=None):
    """휘도 보존 화이트밸런스 이동 + 노출. mask(HxW 0~1)가 있으면 그 영역에만 적용."""
    a = np.clip(np.asarray(img, dtype=np.float32), 0.0, 1.0)
    gains = kelvin_gains(color_temp).astype(np.float32)
    adj = np.clip(a * gains[None, None, :] * float(brightness), 0.0, 1.0)
    if mask is not None:
        m = np.clip(np.asarray(mask, dtype=np.float32), 0.0, 1.0)
        if m.shape != a.shape[:2]:
            m = _resize_mask_np(m, a.shape[1], a.shape[0])
        adj = a * (1.0 - m[..., None]) + adj * m[..., None]
    return np.clip(adj, 0.0, 1.0)


def _resize_mask_np(m, w, h):
    yi = np.clip((np.arange(h) * m.shape[0] / max(h, 1)).astype(int), 0, m.shape[0] - 1)
    xi = np.clip((np.arange(w) * m.shape[1] / max(w, 1)).astype(int), 0, m.shape[1] - 1)
    return m[yi][:, xi]


def reproject_np(img, depth, yaw_deg=0.0, pitch_deg=0.0, focal_scale=1.0):
    """깊이 기반 전방 스플랫 재투영. depth: HxW 0~1(밝을수록 가까움 — DepthAnything 출력 규약).
    반환 (image, hole_mask). yaw 양수 = 카메라가 오른쪽으로 돌아 왼쪽 면이 더 보이는 방향."""
    a = np.clip(np.asarray(img, dtype=np.float32), 0.0, 1.0)
    h, w = a.shape[:2]
    d = np.clip(np.asarray(depth, dtype=np.float32), 0.0, 1.0)
    if d.shape != (h, w):
        d = _resize_mask_np(d, w, h)
    z = 1.0 / (0.12 + 0.88 * d)  # 가까울수록 작은 z
    f = float(focal_scale) * max(w, h)
    cx0, cy0 = w / 2.0, h / 2.0
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float64)
    X = (xx - cx0) / f * z
    Y = (yy - cy0) / f * z
    Z = z.astype(np.float64)
    yaw = np.deg2rad(float(yaw_deg))
    pitch = np.deg2rad(float(pitch_deg))
    # yaw: Y축 회전 (카메라가 도는 반대 방향으로 장면을 돌린다)
    X1 = X * np.cos(yaw) - Z * np.sin(yaw)
    Z1 = X * np.sin(yaw) + Z * np.cos(yaw)
    # pitch: X축 회전 (양수 = 카메라가 위를 봄)
    Y2 = Y * np.cos(pitch) + Z1 * np.sin(pitch)
    Z2 = -Y * np.sin(pitch) + Z1 * np.cos(pitch)
    valid = Z2 > 0.05
    u = np.round(X1 / np.maximum(Z2, 1e-6) * f + cx0).astype(int)
    v = np.round(Y2 / np.maximum(Z2, 1e-6) * f + cy0).astype(int)
    valid &= (u >= 0) & (u < w) & (v >= 0) & (v < h)
    # z-버퍼: 먼 것부터 칠하면 가까운 것이 덮는다
    order = np.argsort(-Z2[valid])
    us, vs = u[valid][order], v[valid][order]
    cols = a[valid][order]
    out = np.zeros_like(a)
    filled = np.zeros((h, w), dtype=bool)
    # 2x2 발자국으로 찍어 확대 구간 구멍을 줄인다(먼 것부터 칠하므로 가까운 것이 이긴다)
    for dv, du in ((0, 0), (0, 1), (1, 0), (1, 1)):
        vv = np.clip(vs + dv, 0, h - 1)
        uu = np.clip(us + du, 0, w - 1)
        out[vv, uu] = cols
        filled[vv, uu] = True
    hole = (~filled).astype(np.float32)
    # 구멍 채움: 이웃 평균을 반복해 번지게 한다(최근접 채움 근사)
    work = out.copy()
    known = filled.copy()
    for _ in range(64):
        if known.all():
            break
        s = _box_sum(_box_sum(np.where(known[..., None], work, 0.0), 1, 0), 1, 1)
        c = _box_sum(_box_sum(known.astype(np.float32), 1, 0), 1, 1)
        grow = (~known) & (c > 0)
        if not grow.any():
            break
        work[grow] = (s[grow] / np.maximum(c[grow], 1e-6)[:, None])
        known |= grow
    return np.clip(work, 0.0, 1.0), hole


class OHUDownlight:
    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "image": ("IMAGE",),
                "color_temp": ("INT", {"default": 3500, "min": 2700, "max": 6500, "step": 50}),
                "brightness": ("FLOAT", {"default": 1.0, "min": 0.2, "max": 2.5, "step": 0.05}),
                "radius": ("FLOAT", {"default": 0.13, "min": 0.05, "max": 0.6, "step": 0.01}),
            }
        }

    RETURN_TYPES = ("IMAGE", "MASK", "INT")
    RETURN_NAMES = ("image", "light_mask", "marker_count")
    FUNCTION = "run"
    CATEGORY = "O:HU"

    def run(self, image, color_temp, brightness, radius):
        import torch

        outs, masks, total = [], [], 0
        for i in range(image.shape[0]):
            a = image[i].clamp(0, 1).cpu().numpy()[..., :3]
            lit, field, markers = downlight_np(a, color_temp, brightness, radius)
            outs.append(torch.from_numpy(lit))
            masks.append(torch.from_numpy(field))
            total += len(markers)
            print(f"[O:HU] 다운라이트: 천장 표시 {len(markers)}개 · {int(color_temp)}K · 밝기 {float(brightness):.2f}")
        return (torch.stack(outs), torch.stack(masks), total)


class OHULightAdjust:
    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "image": ("IMAGE",),
                "color_temp": ("INT", {"default": 3500, "min": 2700, "max": 6500, "step": 50}),
                "brightness": ("FLOAT", {"default": 1.0, "min": 0.4, "max": 2.0, "step": 0.05}),
            },
            "optional": {"mask": ("MASK",)},
        }

    RETURN_TYPES = ("IMAGE",)
    RETURN_NAMES = ("image",)
    FUNCTION = "run"
    CATEGORY = "O:HU"

    def run(self, image, color_temp, brightness, mask=None):
        import torch

        outs = []
        for i in range(image.shape[0]):
            a = image[i].clamp(0, 1).cpu().numpy()[..., :3]
            m = None
            if mask is not None:
                m = mask[min(i, mask.shape[0] - 1)].clamp(0, 1).cpu().numpy()
            outs.append(torch.from_numpy(light_adjust_np(a, color_temp, brightness, m)))
        print(f"[O:HU] 조명 보정: {int(color_temp)}K · 밝기 {float(brightness):.2f}")
        return (torch.stack(outs),)


class OHUReprojectView:
    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "image": ("IMAGE",),
                "depth": ("IMAGE",),
                "yaw_deg": ("FLOAT", {"default": 0.0, "min": -35.0, "max": 35.0, "step": 0.5}),
                "pitch_deg": ("FLOAT", {"default": 0.0, "min": -25.0, "max": 25.0, "step": 0.5}),
                "focal_scale": ("FLOAT", {"default": 1.0, "min": 0.5, "max": 2.0, "step": 0.05}),
            }
        }

    RETURN_TYPES = ("IMAGE", "MASK")
    RETURN_NAMES = ("image", "hole_mask")
    FUNCTION = "run"
    CATEGORY = "O:HU"

    def run(self, image, depth, yaw_deg, pitch_deg, focal_scale):
        import torch

        outs, holes = [], []
        for i in range(image.shape[0]):
            a = image[i].clamp(0, 1).cpu().numpy()[..., :3]
            di = min(i, depth.shape[0] - 1)
            d = depth[di].clamp(0, 1).cpu().numpy().mean(axis=2)
            warped, hole = reproject_np(a, d, yaw_deg, pitch_deg, focal_scale)
            outs.append(torch.from_numpy(warped))
            holes.append(torch.from_numpy(hole))
            print(f"[O:HU] 각도 재투영: yaw {float(yaw_deg):.1f}° · pitch {float(pitch_deg):.1f}° · 구멍 {float(hole.mean()) * 100:.1f}%")
        return (torch.stack(outs), torch.stack(holes))


NODE_CLASS_MAPPINGS = {
    "OHURegionMask": OHURegionMask,
    "OHUDownlight": OHUDownlight,
    "OHULightAdjust": OHULightAdjust,
    "OHUReprojectView": OHUReprojectView,
}
NODE_DISPLAY_NAME_MAPPINGS = {
    "OHURegionMask": "O:HU 영역 마스크",
    "OHUDownlight": "O:HU 다운라이트",
    "OHULightAdjust": "O:HU 조명 보정",
    "OHUReprojectView": "O:HU 각도 재투영",
}
