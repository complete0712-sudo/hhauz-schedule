import importlib.util, numpy as np, sys
spec = importlib.util.spec_from_file_location("ohu", sys.argv[1])
m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)

checks = {}

# ① Kelvin 게인 — 따뜻할수록 R 우세, 차가울수록 B/R 비율 증가 (단조)
g2700, g3500, g5000, g6500 = (m.kelvin_gains(k) for k in (2700, 3500, 5000, 6500))
checks["2700K 는 R>B (따뜻함)"] = g2700[0] > g2700[2]
checks["6500K 는 B>=R (차가움)"] = g6500[2] >= g6500[0] * 0.98
ratios = [g[2] / g[0] for g in (g2700, g3500, g5000, g6500)]
checks["B/R 비율이 색온도와 함께 단조 증가"] = all(a < b for a, b in zip(ratios, ratios[1:]))
checks["게인은 휘도를 보존한다(6500K≈1)"] = np.allclose(g6500, 1.0, atol=0.05)
lum = lambda a: float((a @ np.array([0.299, 0.587, 0.114], np.float32)).mean())
checks["조명 보정(밝기 1.0)은 평균 휘도를 거의 유지"] = abs(lum(m.light_adjust_np(np.full((20, 20, 3), 0.5, np.float32), 2700, 1.0)) - 0.5) < 0.03

# ② 밝기 — brightness 를 올리면 평균 휘도가 오른다
base = np.full((60, 80, 3), 0.45, np.float32)
checks["밝기 1.6 > 1.0 > 0.6 휘도 순서"] = (
    lum(m.light_adjust_np(base, 3500, 1.6)) > lum(m.light_adjust_np(base, 3500, 1.0)) > lum(m.light_adjust_np(base, 3500, 0.6)))
masked = m.light_adjust_np(base, 2700, 1.8, mask=np.pad(np.ones((30, 40), np.float32), ((0, 30), (0, 40))))
checks["마스크 밖은 그대로"] = np.allclose(masked[50, 70], base[50, 70], atol=1e-6)
checks["마스크 안은 밝아짐"] = lum(masked[:30, :40]) > lum(base[:30, :40])

# ③ 다운라이트 — 노란 원 2개 탐지, 마커가 빛으로 덮이고 빛 웅덩이가 생긴다
H, W = 200, 300
img = np.full((H, W, 3), 0.5, np.float32)
yy, xx = np.mgrid[0:H, 0:W]
centers = [(60, 50), (220, 140)]
for cx, cy in centers:
    img[(xx - cx) ** 2 + (yy - cy) ** 2 < 12 ** 2] = [1.0, 0.85, 0.05]
mk = m.find_yellow_markers(img)
checks["마커 2개 탐지"] = len(mk) == 2
checks["마커 중심이 원 중심 근처"] = all(abs(cx - x) <= 2 and abs(cy - y) <= 2 for (cx, cy, _), (x, y) in zip(mk, centers))
lit, field, mk2 = m.downlight_np(img, 2700, 1.0, 0.25)
sat = lambda px: float(px.max() - px.min())
checks["마커 원반의 노란 채도가 사라짐"] = sat(lit[50, 60]) < sat(img[50, 60]) * 0.7
checks["빛 웅덩이: 중심이 가장 밝고 멀어질수록 약해짐"] = field[50, 60] > 0.95 and field[50, 60] > field[50, 110] > field[50, 150]
checks["2700K 빛은 따뜻함(R>B)"] = lit[50, 60][0] > lit[50, 60][2]
checks["마커 없으면 원본 그대로·count 0"] = (
    lambda r: r[2] == [] and np.allclose(r[0], base[:H, :W] if False else np.full((H, W, 3), 0.5, np.float32))
)(m.downlight_np(np.full((H, W, 3), 0.5, np.float32), 3500, 1.0, 0.25))

# ③-b 탑뷰 — 마커 원반을 주변 색으로 지우고 풀만 남긴다(기구·발광 원반 방지)
lit_top, field_top, mk_top = m.downlight_np(img, 4000, 1.0, 0.13, True)
checks["탑뷰: 마커 2개 탐지(동일)"] = len(mk_top) == 2
checks["탑뷰: 노란 채도가 사라짐"] = sat(lit_top[50, 60]) < sat(img[50, 60]) * 0.7
checks["탑뷰: 중심이 밝은 원반이 아님(구 모드보다 어두움)"] = float(lit_top[50, 60].max()) < float(lit[50, 60].max()) - 0.1
checks["탑뷰: 중심이 주변색에 가까움(회색 배경 기준)"] = abs(float(lit_top[50, 60].mean()) - 0.5) < 0.35
checks["탑뷰: 풀 중심 밝기 0.6으로 제한"] = abs(float(field_top.max()) - 0.6) < 0.02 and float(field_top[50, 60]) > 0.5
checks["탑뷰: 풀은 그대로 존재(멀어질수록 약해짐)"] = field_top[50, 60] > field_top[50, 75] > field_top[50, 90]
line = np.full((H, W, 3), 0.5, np.float32); line[100:104, :] = [1.0, 0.85, 0.05]
checks["길쭉한 노란 선은 마커 아님"] = m.find_yellow_markers(line) == []

# ④ 재투영 — yaw 를 주면 내용이 이동하고 구멍 마스크가 생긴다
img2 = np.zeros((H, W, 3), np.float32); img2[:, 140:160] = 1.0
depth = np.linspace(0.2, 0.9, W)[None, :].repeat(H, 0).astype(np.float32)
w0, h0 = m.reproject_np(img2, depth, 0, 0, 1.0)
cs0 = w0.mean(axis=(0, 2)); cen0 = float((cs0 * np.arange(W)).sum() / cs0.sum())
checks["yaw 0 이면 거의 그대로"] = abs(cen0 - 150) < 3 and float(h0.mean()) < 0.05
w1, h1 = m.reproject_np(img2, depth, 20, 0, 1.0)
cs1 = w1.mean(axis=(0, 2)); cen1 = float((cs1 * np.arange(W)).sum() / cs1.sum())
checks["yaw +20 이면 내용이 이동"] = abs(cen1 - cen0) > 10
checks["hole_mask 가 존재하고 구멍이 잡힘"] = h1.shape == (H, W) and float(h1.mean()) > 0.01
checks["구멍은 채워져 검게 남지 않음"] = float(w1.mean()) > 0.0 and np.isfinite(w1).all()
wp, hp = m.reproject_np(img2, depth, 0, -18, 1.0)
checks["pitch 도 동작"] = wp.shape == img2.shape and hp.shape == (H, W)

# ⑤ 노드 등록
checks["노드 6종 등록"] = set(m.NODE_CLASS_MAPPINGS) == {"OHURegionMask", "OHUDownlight", "OHULightAdjust", "OHUReprojectView", "OHUCameraFinish", "OHUCompositeGuard"}
checks["표시명 등록"] = m.NODE_DISPLAY_NAME_MAPPINGS["OHUDownlight"] == "O:HU 다운라이트"

# ⑥ torch 노드 실행 (배치·출력 모양)
import torch
t = torch.from_numpy(img[None])
out_img, out_mask, count = m.OHUDownlight().run(t, 3500, 1.0, 0.25)
checks["OHUDownlight 출력 모양·개수"] = out_img.shape == t.shape and out_mask.shape == (1, H, W) and count == 2
adj = m.OHULightAdjust().run(t, 2700, 1.3)[0]
checks["OHULightAdjust 출력 모양"] = adj.shape == t.shape
warped, hole = m.OHUReprojectView().run(t, torch.from_numpy(depth[None, :, :, None].repeat(3, 3)), 15.0, -10.0, 1.0)
checks["OHUReprojectView 출력 모양"] = warped.shape == t.shape and hole.shape == (1, H, W)

for k, v in checks.items():
    print("OK " if v else "FAIL", k)
assert all(checks.values()), [k for k, v in checks.items() if not v]
print("all %d checks passed" % len(checks))
