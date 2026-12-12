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

OHUCameraFinish (v40.89)
  렌더 결과를 "카메라를 거친 사진"처럼 마무리한다. 너무 깨끗한 렌더가 CG로 읽히는
  이유(렌즈·센서 흔적 없음)를 수치로 보정한다: 색수차 → 코너 소프트니스 → 비네트
  (이상 광학계) → 그레인(센서) → 톤 커브(현상) 순서로 한 번만 적용한다.
  기본값은 앱의 '약하게' 프리셋과 같다. 출력: image

OHUCompositeGuard (v41.1)
  영역 재그리기 결과를 합성하면서 마스크 밖이 얼마나 바뀌었는지 검사한다.
  ImageCompositeMasked 와 같은 합성을 하되, 마스크 밖(≤0.05) 평균 변화량이
  임계(기본 0.02)를 넘으면 자재가 영역 밖으로 샌 것으로 보고 그 영역 결과만
  버리고 합성 전 이미지로 폴백한다. 자재 참조 이미지가 있으면 적용 영역 평균색과
  참조 평균색의 Lab 거리(ΔE)도 보고 문자열에 남긴다(경고 판정은 앱이 한다).
  출력: image / report("outside_change=0.0041 color_drift=6.2 status=ok")

OHULineClean (v41.22)
  스케치업 캡처를 생성 모델에 넣기 전에 정리한다. 편집 모델(Qwen)은 입력을 최대한
  보존하려 해서 검은 Edges/Profiles 선이 결과에 그대로 남는다(실사화가 약해 보이는 주원인).
    · 스크린샷 가장자리의 검은 액자를 잘라내고, 테두리에 붙은 검은 덩어리를 주변 색으로 메움
    · 그레이스케일 closing 으로 width 보다 얇은 어두운 선만 주변 면 색으로 메움(면·재질은 유지)
  출력: image / line_mask / report

OHUAutoLevels (v41.22)
  결과의 흑점·백점을 펴서 우유빛 막을 걷는다. 원본 스케치의 좁은 밝기 범위(흑점 ~75)를 모델이
  물려받는 문제의 후처리. 흑점이 이미 30 미만인 사진은 그대로 둔다. 출력: image / report
"""
import numpy as np

# v41.1 — 앱(lib/samdo/comfyui.js OHU_NODES_VERSION)과 대조하는 노드 팩 버전.
# object_info 에는 임의 상수가 실리지 않으므로 OHUDownlight 의 선택 입력 기본값으로 실어 보낸다.
OHU_NODES_VERSION = "41.23"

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


def _ring_median(a, cx, cy, mr):
    """마커 원반 둘레 고리(원반은 제외)의 채널별 중앙값 — 노란색이 섞이지 않은 주변 색."""
    h, w = a.shape[:2]
    r0 = max(mr * 2.4, mr + 3.0)
    r1 = mr * 3.5 + 4.0
    x0, x1 = max(0, int(cx - r1)), min(w, int(cx + r1) + 1)
    y0, y1 = max(0, int(cy - r1)), min(h, int(cy + r1) + 1)
    if x1 <= x0 or y1 <= y0:
        return np.median(a.reshape(-1, 3), axis=0)
    yy, xx = np.mgrid[y0:y1, x0:x1].astype(np.float32)
    d2 = (xx - cx) ** 2 + (yy - cy) ** 2
    ring = (d2 >= r0 ** 2) & (d2 <= r1 ** 2)
    patch = a[y0:y1, x0:x1]
    if int(ring.sum()) < 8:
        return np.median(patch.reshape(-1, 3), axis=0)
    return np.median(patch[ring], axis=0)


def downlight_np(img, color_temp=3500, brightness=1.0, radius=0.13, top_view=False, marker_img=None):
    """마커 위치에 색온도 빛 웅덩이를 screen 블렌드로 심는다. 반환 (image, light_mask, markers).
    top_view=True면 마커 원반을 주변 색으로 지우고 부드러운 풀만 그린다(탑뷰에서 기구·발광 원반이 그려지지 않게).
    marker_img가 주어지면 후처리 모드 — marker_img(원본)에서 마커 위치를 재서 img(최종 렌더)에
    웅덩이를 그린다. 모델이 웅덩이를 등 기구 원반으로 바꾸거나 위치를 옮겨도, 최종 이미지에
    마커 위치 그대로 원형 웅덩이가 남는다 (v41.21). 이 모드에서는 지우기(erase)를 하지 않는다 —
    최종 이미지에는 노란 마커가 없으므로 지울 것이 없고, 지우면 최종 이미지를 훼손한다."""
    a = np.clip(np.asarray(img, dtype=np.float32), 0.0, 1.0).copy()
    h, w = a.shape[:2]
    if marker_img is not None:
        m = np.clip(np.asarray(marker_img, dtype=np.float32), 0.0, 1.0)
        mh, mw = m.shape[:2]
        sx, sy = w / max(mw, 1), h / max(mh, 1)
        markers = [(cx * sx, cy * sy, mr * (sx + sy) / 2.0)
                   for cx, cy, mr in find_yellow_markers(m)]
        from_marker_img = True
    else:
        markers = find_yellow_markers(a)
        from_marker_img = False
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
        if top_view:
            # 탑뷰: 풀 크기는 그대로, 중심 밝기만 0.6으로 낮춘다(밝은 원반이 남으면 모델이 광원으로 그림)
            fall = fall * 0.6
        field = np.maximum(field, fall)
        if top_view and not from_marker_img:
            # 탑뷰: 마커 원반+광선까지 주변 색으로 지운다(밝은 원반이 남으면 모델이 광원으로 그림).
            # core(가우시안)는 원반 가장자리·광선을 덜 지워 노란 잔상이 남으므로, 원반 반경 2.3배까지
            # 완전히 지우고 0.5배 구간으로 부드럽게 이어지는 원반 마스크를 쓴다.
            dist = np.sqrt(d2)
            erase = np.clip((mr * 2.3 - dist) / max(mr * 0.5, 3.0) + 0.5, 0.0, 1.0)[..., None]
            fill = _ring_median(a, cx, cy, mr)
            a = a * (1.0 - erase) + fill[None, None, :] * erase
        elif not top_view and not from_marker_img:
            # 마커 원반은 빛 색으로 덮는다(표시가 남지 않게). 후처리 모드에서는 최종 이미지에
            # 마커가 없으므로 덮지 않는다 — 덮으면 밝은 원반이 새로 생긴다.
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


# ============================================================ v40.89 — 카메라 후처리

def _sample_bilinear(ch, xs, ys):
    """ch(HxW)에 실수 좌표 (xs, ys) 쌍선형 표본. 가장자리는 clamp."""
    h, w = ch.shape
    x0 = np.floor(xs).astype(np.int64)
    y0 = np.floor(ys).astype(np.int64)
    fx = (xs - x0).astype(np.float32)
    fy = (ys - y0).astype(np.float32)
    x0c = np.clip(x0, 0, w - 1)
    x1c = np.clip(x0 + 1, 0, w - 1)
    y0c = np.clip(y0, 0, h - 1)
    y1c = np.clip(y0 + 1, 0, h - 1)
    top = ch[y0c, x0c] * (1.0 - fx) + ch[y0c, x1c] * fx
    bot = ch[y1c, x0c] * (1.0 - fx) + ch[y1c, x1c] * fx
    return top * (1.0 - fy) + bot * fy


def _radial_grid(h, w):
    """중심 기준 좌표와 정규화 반경(모서리=1)을 돌려준다."""
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    cx, cy = (w - 1) / 2.0, (h - 1) / 2.0
    dx = (xx - cx) / max(cx, 1.0)
    dy = (yy - cy) / max(cy, 1.0)
    rn = np.sqrt(dx * dx + dy * dy) / np.sqrt(2.0)
    return xx, yy, cx, cy, rn


def camera_finish_np(img, grain=0.012, vignette=0.15, chroma=1.0, corner=0.3,
                     contrast=1.02, saturation=1.03, seed=0):
    """카메라 후처리 — 전부 약하게가 기본. 어느 파라미터든 0/중립이면 그 단계는 원본 그대로.

    grain      센서 노이즈 표준편차(0~1 휘도 대비). 실사진 ISO 노이즈는 대략 1~3% 수준.
    vignette   모서리에서 최대 어두워지는 비율(0~0.6). f/8 건축사진 기준 약하게 잡았다.
    chroma     색수차 — 모서리에서 R/B가 어긋나는 최대 이동(px). 실제 렌즈는 대각의
               0.05~0.15% 수준이라 2000px 대각에서 1~3px.
    corner     코너 소프트니스 0~1 — 블러본을 모서리에 섞는 비율.
    contrast   0.5 축 대비 배율, saturation 휘도 기준 채도 배율.
    """
    a = np.clip(np.asarray(img, dtype=np.float32), 0.0, 1.0).copy()
    h, w = a.shape[:2]
    xx, yy, cx, cy, rn = _radial_grid(h, w)

    # ① 색수차 — R은 바깥쪽, B는 안쪽에서 표본(채널마다 표본 배율이 다르다)
    if chroma and float(chroma) > 0.0:
        s = float(chroma) / max(min(h, w), 1)  # 모서리(rn=1)에서 chroma px 만큼 어긋나게
        for ch_i, sign in ((0, 1.0), (2, -1.0)):
            k = 1.0 + sign * s * (rn ** 2)
            a[..., ch_i] = _sample_bilinear(a[..., ch_i], cx + (xx - cx) * k, cy + (yy - cy) * k)

    # ② 코너 소프트니스 — 흐릿한 본을 모서리로 갈수록 섞는다(중심은 그대로)
    if corner and float(corner) > 0.0:
        r = max(1, int(round(min(h, w) * 0.004)))
        soft = np.stack([_blur(a[..., i], r) for i in range(3)], axis=-1)
        t = np.clip((rn - 0.55) / 0.45, 0.0, 1.0) ** 2 * float(corner)
        a = a * (1.0 - t[..., None]) + soft * t[..., None]

    # ③ 비네트 — 광학계 단계라 그레인보다 먼저
    if vignette and float(vignette) > 0.0:
        a = a * (1.0 - float(vignette) * (rn ** 2))[..., None]

    # ④ 그레인 — 휘도 노이즈(공유) + 색 노이즈(채널별). seed 가 같으면 같은 노이즈.
    if grain and float(grain) > 0.0:
        rng = np.random.default_rng(int(seed) & 0x7FFFFFFF)
        g = float(grain)
        shared = rng.normal(0.0, g * 0.75, (h, w, 1)).astype(np.float32)
        color = rng.normal(0.0, g * 0.5, (h, w, 3)).astype(np.float32)
        a = a + shared + color

    # ⑤ 톤 — 대비(0.5 축) · 채도(휘도 기준). 배율 1이면 중립.
    if contrast and float(contrast) != 1.0:
        a = (a - 0.5) * float(contrast) + 0.5
    if saturation and float(saturation) != 1.0:
        lum = (a @ np.array([0.299, 0.587, 0.114], np.float32))[..., None]
        a = lum + (a - lum) * float(saturation)
    return np.clip(a, 0.0, 1.0)


class OHUDownlight:
    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "image": ("IMAGE",),
                "color_temp": ("INT", {"default": 3500, "min": 2700, "max": 6500, "step": 50}),
                "brightness": ("FLOAT", {"default": 1.0, "min": 0.2, "max": 2.5, "step": 0.05}),
                "radius": ("FLOAT", {"default": 0.13, "min": 0.05, "max": 0.6, "step": 0.01}),
                "top_view": ("BOOLEAN", {"default": False}),
            },
            # v41.1 — 노드 팩 버전을 앱이 object_info 로 읽어 대조하기 위한 표시 입력(동작에는 영향 없음)
            # v41.21 — 후처리 모드용 마커 참조 이미지. 주면 원본에서 마커 위치를 재서 최종 이미지에 웅덩이를 그린다.
            "optional": {
                "ohu_nodes_version": ("STRING", {"default": OHU_NODES_VERSION}),
                "marker_image": ("IMAGE",),
            },
        }

    RETURN_TYPES = ("IMAGE", "MASK", "INT")
    RETURN_NAMES = ("image", "light_mask", "marker_count")
    FUNCTION = "run"
    CATEGORY = "O:HU"

    def run(self, image, color_temp, brightness, radius, top_view=False, ohu_nodes_version=None, marker_image=None):
        import torch

        outs, masks, total = [], [], 0
        for i in range(image.shape[0]):
            a = image[i].clamp(0, 1).cpu().numpy()[..., :3]
            m = None
            if marker_image is not None:
                j = min(i, marker_image.shape[0] - 1)
                m = marker_image[j].clamp(0, 1).cpu().numpy()[..., :3]
            lit, field, markers = downlight_np(a, color_temp, brightness, radius, bool(top_view), marker_img=m)
            outs.append(torch.from_numpy(lit))
            masks.append(torch.from_numpy(field))
            total += len(markers)
            print(f"[O:HU] 다운라이트: 천장 표시 {len(markers)}개 · {int(color_temp)}K · 밝기 {float(brightness):.2f}" + (" · 후처리" if m is not None else ""))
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


class OHUCameraFinish:
    """v40.89 — 카메라 후처리. 기본값 = 앱 '약하게' 프리셋(lib/samdo/comfy-workflow.js CAMERA_FINISH_LEVELS.low)."""

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "image": ("IMAGE",),
                "grain": ("FLOAT", {"default": 0.012, "min": 0.0, "max": 0.08, "step": 0.002}),
                "vignette": ("FLOAT", {"default": 0.15, "min": 0.0, "max": 0.6, "step": 0.01}),
                "chroma": ("FLOAT", {"default": 1.0, "min": 0.0, "max": 6.0, "step": 0.2}),
                "corner": ("FLOAT", {"default": 0.3, "min": 0.0, "max": 1.0, "step": 0.05}),
                "contrast": ("FLOAT", {"default": 1.02, "min": 0.8, "max": 1.3, "step": 0.01}),
                "saturation": ("FLOAT", {"default": 1.03, "min": 0.7, "max": 1.4, "step": 0.01}),
                "seed": ("INT", {"default": 0, "min": 0, "max": 2147483647}),
            }
        }

    RETURN_TYPES = ("IMAGE",)
    RETURN_NAMES = ("image",)
    FUNCTION = "run"
    CATEGORY = "O:HU"

    def run(self, image, grain, vignette, chroma, corner, contrast, saturation, seed):
        import torch

        outs = []
        for i in range(image.shape[0]):
            a = image[i].clamp(0, 1).cpu().numpy()[..., :3]
            outs.append(torch.from_numpy(camera_finish_np(
                a, grain, vignette, chroma, corner, contrast, saturation, int(seed) + i)))
        print(f"[O:HU] 카메라 후처리: 그레인 {float(grain):.3f} · 비네트 {float(vignette):.2f} · 색수차 {float(chroma):.1f}px")
        return (torch.stack(outs),)


def _rgb_to_lab_np(rgb):
    """sRGB(0~1) → CIE Lab(D65). lib/samdo/material-guard.js rgbToLab 와 같은 식."""
    rgb = np.asarray(rgb, dtype=np.float64)

    def f(c):
        return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)

    r, g, b = f(rgb[..., 0]), f(rgb[..., 1]), f(rgb[..., 2])
    x = (0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047
    y = 0.2126 * r + 0.7152 * g + 0.0722 * b
    z = (0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883

    def g(t):
        return np.where(t > 0.008856, np.cbrt(np.maximum(t, 0.0)), 7.787 * t + 16.0 / 116.0)

    fx, fy, fz = g(x), g(y), g(z)
    return np.stack([116.0 * fy - 16.0, 500.0 * (fx - fy), 200.0 * (fy - fz)], axis=-1)


def composite_guard_np(dest, src, mask, material=None, outside_limit=0.02, drift_warn=12.0):
    """v41.1 — 합성 검사(순수 numpy). lib/samdo/material-guard.js 와 같은 판정.

    합성: comp = dest*(1-m) + src*m (ImageCompositeMasked 와 동일).
    마스크 밖(m <= 0.05)에서 src 와 dest 의 평균 절대 차이(0~1 정규화)가 outside_limit 를
    넘으면 자재가 영역 밖으로 샌 것으로 보고 합성을 버리고 dest 를 그대로 돌려준다.
    자재 참조가 있으면 적용 영역(m >= 0.5) 평균색과 참조 평균색의 Lab 거리(ΔE)도 잰다.
    반환: (image float32 HxWx3, report dict)
    """
    d = np.clip(np.asarray(dest, dtype=np.float32), 0.0, 1.0)[..., :3]
    s = np.clip(np.asarray(src, dtype=np.float32), 0.0, 1.0)[..., :3]
    m = np.clip(np.asarray(mask, dtype=np.float32), 0.0, 1.0)
    if m.ndim == 3:
        m = m[..., 0]
    m3 = m[..., None]
    comp = d * (1.0 - m3) + s * m3

    outside = m <= 0.05
    if outside.any():
        diff = np.abs(s.astype(np.float64) - d.astype(np.float64)).mean(axis=2)
        outside_change = float(diff[outside].mean())
    else:
        outside_change = 0.0

    drift = None
    if material is not None:
        mat = np.clip(np.asarray(material, dtype=np.float32), 0.0, 1.0)[..., :3]
        inside = m >= 0.5
        if inside.any() and mat.size:
            applied = comp.astype(np.float64)[inside].mean(axis=0)
            ref = mat.astype(np.float64).reshape(-1, mat.shape[-1]).mean(axis=0)
            la = _rgb_to_lab_np(applied.reshape(1, 1, 3))[0, 0]
            lb = _rgb_to_lab_np(ref.reshape(1, 1, 3))[0, 0]
            drift = float(np.sqrt(((la - lb) ** 2).sum()))

    fallback = outside_change > float(outside_limit)
    report = {
        "outside_change": outside_change,
        "color_drift": drift,
        "drift_warn": bool(drift is not None and drift > float(drift_warn)),
        "status": "fallback" if fallback else "ok",
    }
    return (d.copy() if fallback else comp.astype(np.float32)), report


class OHUCompositeGuard:
    """v41.1 — 영역 합성 검사. 기본 임계는 앱(lib/samdo/material-guard.js OUTSIDE_CHANGE_MAX)과 같다."""

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "destination": ("IMAGE",),
                "source": ("IMAGE",),
                "mask": ("MASK",),
            },
            "optional": {
                "material": ("IMAGE",),
                "outside_limit": ("FLOAT", {"default": 0.02, "min": 0.0, "max": 0.5, "step": 0.005}),
            },
        }

    RETURN_TYPES = ("IMAGE", "STRING")
    RETURN_NAMES = ("image", "report")
    FUNCTION = "run"
    CATEGORY = "O:HU"

    def run(self, destination, source, mask, material=None, outside_limit=0.02):
        import torch

        outs, reports = [], []
        for i in range(destination.shape[0]):
            d = destination[i].clamp(0, 1).cpu().numpy()[..., :3]
            si = min(i, source.shape[0] - 1)
            s = source[si].clamp(0, 1).cpu().numpy()[..., :3]
            mi = min(i, mask.shape[0] - 1)
            m = mask[mi].clamp(0, 1).cpu().numpy()
            mat = None
            if material is not None:
                mj = min(i, material.shape[0] - 1)
                mat = material[mj].clamp(0, 1).cpu().numpy()[..., :3]
            img, rep = composite_guard_np(d, s, m, mat, float(outside_limit))
            outs.append(torch.from_numpy(img))
            drift_txt = "-" if rep["color_drift"] is None else f"{rep['color_drift']:.1f}"
            reports.append(f"outside_change={rep['outside_change']:.4f} color_drift={drift_txt} status={rep['status']}")
            print(f"[O:HU] 합성 검사: 마스크 밖 변화 {rep['outside_change']:.4f} · 색 거리 {drift_txt} · {rep['status']}")
        return (torch.stack(outs), reports)



# ---------------------------------------------------------------------------
# OHULineClean (v41.22) — 스케치업 캡처 정리: 검은 윤곽선 · 액자 테두리 제거
# ---------------------------------------------------------------------------

def _lc_gmax(a, r):
    o = a.copy()
    for dy in range(-r, r+1):
        for dx in range(-r, r+1):
            if dx*dx+dy*dy > r*r+r: continue
            o = np.maximum(o, np.roll(np.roll(a, dy, 0), dx, 1))
    return o

def _lc_gmin(a, r):
    o = a.copy()
    for dy in range(-r, r+1):
        for dx in range(-r, r+1):
            if dx*dx+dy*dy > r*r+r: continue
            o = np.minimum(o, np.roll(np.roll(a, dy, 0), dx, 1))
    return o

def crop_frame(img, dark=0.12, min_frac=0.97, max_crop=0.08):
    """가장자리의 검은 액자(스크린샷 테두리)를 잘라낸다."""
    h, w = img.shape[:2]
    lum = img[..., :3].mean(-1)
    darkpx = lum < dark
    def scan(arr_fn, n, limit):
        k = 0
        while k < limit and arr_fn(k).mean() >= min_frac: k += 1
        return k
    t = scan(lambda k: darkpx[k, :], h, int(h*max_crop))
    b = scan(lambda k: darkpx[h-1-k, :], h, int(h*max_crop))
    l = scan(lambda k: darkpx[:, k], w, int(w*max_crop))
    r = scan(lambda k: darkpx[:, w-1-k], w, int(w*max_crop))
    if t+b+l+r == 0: return img, (0,0,0,0)
    pad = 2
    t, b, l, r = [x+pad if x else 0 for x in (t,b,l,r)]
    return img[t:h-b, l:w-r], (t,b,l,r)

# 얇은 어두운 선 비율 — 스케치업 캡처 실측 0.70~2.65% · 실사 렌더 0.16~0.28% (긴 변 512~1376px).
# 앱 structure.js 의 SKETCH_INK_MIN 과 같은 값·같은 기준이다.
SKETCH_INK_MIN = 0.0045


def sketch_ink_ratio(img, width=2):
    """주변보다 0.15 이상 어둡고(closing 차이) 휘도 0.5 미만인 얇은 선 픽셀 비율. 스케치업 Edges/Profiles 판별용."""
    g = img[..., :3].astype(np.float32).mean(-1)
    c = _lc_gmin(_lc_gmax(g, width), width)
    return float((((c - g) > 0.15) & (g < 0.5)).mean())


def line_clean_np(img, width=2, strength=0.06, passes=2):
    """얇고 어두운 윤곽선(스케치업 Edges/Profiles)을 주변 면 색으로 메운다.
    그레이스케일 closing(팽창→침식)은 width 보다 얇은 어두운 선만 채우고 면은 그대로 둔다.
    선과 면의 밝기 차이가 strength 를 넘는 곳만 바꾼다."""
    out = img[..., :3].astype(np.float32).copy()
    changed = np.zeros(out.shape[:2], np.float32)
    for _ in range(passes):
        closed = np.stack([_lc_gmin(_lc_gmax(out[..., c], width), width) for c in range(3)], -1)
        diff = (closed - out).mean(-1)
        m = np.clip((diff - strength) / strength, 0, 1)
        out = out + (closed - out) * m[..., None]
        changed = np.maximum(changed, m)
    return np.clip(out, 0, 1), changed

def keep_small_details(orig, cleaned, m, keep_frac=0.012, max_aspect=3.0):
    """선 정리로 메운 곳 중 작고 둥근 덩어리(손잡이·버튼·콘센트)는 원본으로 되돌린다.
    길쭉한 것(선)만 지워진 채로 남는다. OpenCV 가 없으면 건너뛴다(선 정리 결과 그대로)."""
    try:
        import cv2
    except Exception:
        return cleaned, -1
    h, w = m.shape
    lim = max(4, int(max(h, w) * keep_frac))
    n, lab, st, _ = cv2.connectedComponentsWithStats((m > 0.3).astype(np.uint8), 8)
    keep = np.zeros(n, bool)
    for i in range(1, n):
        bw, bh = int(st[i, 2]), int(st[i, 3])
        if max(bw, bh) <= lim and max(bw, bh) / max(1, min(bw, bh)) <= max_aspect:
            keep[i] = True
    km = cv2.dilate(keep[lab].astype(np.uint8), np.ones((3, 3), np.uint8)) > 0
    out = cleaned.copy()
    out[km] = orig[km]
    return out, int(keep.sum())


def fill_dark_border(img, dark=0.25, band=0.08, rounds=200):
    """테두리 띠 안에 남은 거의 검은 덩어리(액자 잔여·모서리 홈)를 주변 색으로 메운다."""
    h, w = img.shape[:2]
    lum = img[..., :3].mean(-1)
    dk = lum < dark
    # 테두리에 닿아 있는 어두운 덩어리만(가장자리에서 번져 들어가며 찾는다). 방 안 검은 물체는 건드리지 않음
    mask = np.zeros((h, w), bool)
    mask[0] = dk[0]; mask[-1] = dk[-1]; mask[:, 0] |= dk[:, 0]; mask[:, -1] |= dk[:, -1]
    for _ in range(int(max(h, w) * band)):
        g = mask | np.roll(mask, 1, 0) | np.roll(mask, -1, 0) | np.roll(mask, 1, 1) | np.roll(mask, -1, 1)
        g &= dk
        if (g == mask).all(): break
        mask = g
    if mask.mean() > 0.05: return img, 0   # 너무 크면 액자가 아니라 장면 — 손대지 않음
    if mask.any(): mask = _lc_gmax(mask.astype(np.float32), 4) > 0   # 덩어리 가장자리의 어두운 선·JPEG 번짐까지 함께
    if not mask.any(): return img, 0
    out = img.copy(); hole = mask.copy()
    for _ in range(rounds):
        if not hole.any(): break
        acc = np.zeros_like(out); cnt = np.zeros((h, w), np.float32)
        for dy, dx in ((1,0),(-1,0),(0,1),(0,-1)):
            v = ~np.roll(np.roll(hole, dy, 0), dx, 1)
            acc += np.roll(np.roll(out, dy, 0), dx, 1) * v[..., None]; cnt += v
        grow = hole & (cnt > 0)
        out[grow] = acc[grow] / cnt[grow][:, None]
        hole &= ~grow
    return out, int(mask.sum())


class OHULineClean:
    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "image": ("IMAGE",),
                "width": ("INT", {"default": 2, "min": 1, "max": 4, "step": 1}),
                "strength": ("FLOAT", {"default": 0.06, "min": 0.02, "max": 0.3, "step": 0.01}),
                "crop_frame": ("BOOLEAN", {"default": True}),
            },
            # auto: 진한 얇은 선 비율이 SKETCH_INK_MIN 이상일 때만 선을 지운다(실사 사진의 줄눈 보호)
            "optional": {
                "mode": (["auto", "on", "off"], {"default": "auto"}),
                # v41.22 — 손잡이·버튼처럼 작고 둥근 디테일은 지우지 않는다
                "keep_details": ("BOOLEAN", {"default": True}),
            },
        }

    RETURN_TYPES = ("IMAGE", "MASK", "STRING")
    RETURN_NAMES = ("image", "line_mask", "report")
    FUNCTION = "run"
    CATEGORY = "O:HU"

    def run(self, image, width, strength, crop_frame=True, mode="auto", keep_details=True):
        import torch

        outs, masks, reps = [], [], []
        for i in range(image.shape[0]):
            a = image[i].clamp(0, 1).cpu().numpy()[..., :3].astype(np.float32)
            cut = (0, 0, 0, 0)
            if crop_frame:
                a, cut = globals()["crop_frame"](a)
                a, _ = fill_dark_border(a)
            ink = sketch_ink_ratio(a, int(width))
            apply = mode == "on" or (mode == "auto" and ink >= SKETCH_INK_MIN)
            kept = 0
            if apply:
                o, m = line_clean_np(a, int(width), float(strength))
                if keep_details:
                    o, kept = keep_small_details(a, o, m)
            else:
                o, m = a, np.zeros(a.shape[:2], np.float32)
            outs.append(torch.from_numpy(np.ascontiguousarray(o, dtype=np.float32)))
            masks.append(torch.from_numpy(np.ascontiguousarray(m, dtype=np.float32)))
            rep = f"sketch={'yes' if apply else 'no'} ink={100*ink:.2f}% lines={100*(m>0.5).mean():.1f}% kept={kept} crop={cut}"
            reps.append(rep)
            print(f"[O:HU] 선 정리: {'스케치로 판단' if apply else '사진으로 판단 — 선 유지'} (진한 선 {100*ink:.2f}%) · 메움 {100*(m>0.5).mean():.1f}% · 테두리 {cut}")
        hmin = min(t.shape[0] for t in outs); wmin = min(t.shape[1] for t in outs)
        outs = [t[:hmin, :wmin] for t in outs]; masks = [t[:hmin, :wmin] for t in masks]
        return (torch.stack(outs), torch.stack(masks), " | ".join(reps))


# ---------------------------------------------------------------------------
# OHUAutoLevels (v41.22) — 우유빛 막 걷기(흑점·백점 펴기)
#   스케치업 캡처는 가장 어두운 곳이 휘도 74/255 정도라 검정이 없다. 편집 모델은 이 밝기 범위를
#   그대로 물려받아 결과 흑점이 76~78 에 머문다(A~E 실측) — 실제 사진(10~25)과 달리 뿌옇게 보이는 원인.
#   가장자리 5% 를 뺀 휘도의 0.5%/99.7% 지점을 black/white 목표로 늘리고 중간톤을 살짝 눌러
#   사진 밀도를 만든다. 이미 범위가 넓은 사진(흑점 < skip_below)은 건드리지 않는다.
# ---------------------------------------------------------------------------
def auto_levels_np(img, black=14, white=250, gamma=1.08, saturation=1.08, strength=1.0, skip_below=30):
    a = np.clip(img[..., :3], 0, 1).astype(np.float32)
    h, w = a.shape[:2]
    by, bx = max(1, h // 20), max(1, w // 20)
    lum = a[by:h - by, bx:w - bx].mean(-1) * 255.0
    lo, hi = float(np.percentile(lum, 0.5)), float(np.percentile(lum, 99.7))
    info = {"lo": lo, "hi": hi, "applied": False}
    if lo < skip_below or hi - lo < 40 or strength <= 0:
        return a, info
    x = np.clip((a * 255.0 - lo) / (hi - lo), 0, 1) ** gamma
    o = (black + (white - black) * x) / 255.0
    if saturation != 1.0:
        m = o.mean(-1, keepdims=True)
        o = np.clip(m + (o - m) * saturation, 0, 1)
    o = a + (o - a) * float(strength)
    info["applied"] = True
    return np.clip(o, 0, 1).astype(np.float32), info


class OHUAutoLevels:
    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "image": ("IMAGE",),
                "strength": ("FLOAT", {"default": 1.0, "min": 0.0, "max": 1.0, "step": 0.05}),
                "black": ("INT", {"default": 14, "min": 0, "max": 60}),
                "white": ("INT", {"default": 250, "min": 200, "max": 255}),
            },
        }

    RETURN_TYPES = ("IMAGE", "STRING")
    RETURN_NAMES = ("image", "report")
    FUNCTION = "run"
    CATEGORY = "O:HU"

    def run(self, image, strength, black, white):
        import torch

        outs, reps = [], []
        for i in range(image.shape[0]):
            a = image[i].clamp(0, 1).cpu().numpy()
            o, inf = auto_levels_np(a, black=int(black), white=int(white), strength=float(strength))
            outs.append(torch.from_numpy(np.ascontiguousarray(o)))
            reps.append(f"levels={'yes' if inf['applied'] else 'no'} black={inf['lo']:.0f} white={inf['hi']:.0f}")
            print(f"[O:HU] 막 걷기: 원래 흑점 {inf['lo']:.0f} · 백점 {inf['hi']:.0f} → " + (f"{int(black)}~{int(white)}" if inf['applied'] else "이미 범위가 넓어 그대로"))
        return (torch.stack(outs), " | ".join(reps))

NODE_CLASS_MAPPINGS = {
    "OHURegionMask": OHURegionMask,
    "OHUDownlight": OHUDownlight,
    "OHULightAdjust": OHULightAdjust,
    "OHUReprojectView": OHUReprojectView,
    "OHUCameraFinish": OHUCameraFinish,
    "OHUCompositeGuard": OHUCompositeGuard,
    "OHULineClean": OHULineClean,
    "OHUAutoLevels": OHUAutoLevels,
}
NODE_DISPLAY_NAME_MAPPINGS = {
    "OHURegionMask": "O:HU 영역 마스크",
    "OHUDownlight": "O:HU 다운라이트",
    "OHULightAdjust": "O:HU 조명 보정",
    "OHUReprojectView": "O:HU 각도 재투영",
    "OHUCameraFinish": "O:HU 카메라 후처리",
    "OHUCompositeGuard": "O:HU 합성 검사",
    "OHULineClean": "O:HU 선 정리",
    "OHUAutoLevels": "O:HU 막 걷기(흑점·백점)",
}
