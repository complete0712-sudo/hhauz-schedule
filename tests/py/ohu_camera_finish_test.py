#!/usr/bin/env python3
"""v40.89 — 카메라 후처리(OHUCameraFinish) numpy 순수 함수 검사.

torch 가 없는 환경에서도 도는 부분만으로 파일 전체가 통과하게 만들었다
(torch 가 있으면 노드 실행까지 검사하고, 없으면 그 검사만 건너뛴다).

검사 — ① 중립 파라미터면 원본 그대로 ② 비네트는 모서리가 어두워지고 중심은 유지
③ 그레인은 평균을 바꾸지 않고 노이즈를 더하며 seed 가 같으면 재현된다
④ 색수차는 평탄한 영역을 바꾸지 않고 경계에서 R/B를 어긋나게 한다
⑤ 코너 소프트니스는 중심을 건드리지 않는다 ⑥ 톤(대비·채도) 방향
⑦ 노드 등록·입력 기본값(약하게 프리셋과 일치) ⑧ (torch 있을 때) 노드 실행.
"""
import importlib.util
import pathlib
import sys

import numpy as np

KIT = pathlib.Path(__file__).resolve().parents[2] / "tools" / "comfyui-kit" / "ohu_nodes" / "__init__.py"
spec = importlib.util.spec_from_file_location("ohu_nodes", KIT)
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)

checks = {}

# ① 중립이면 원본 그대로
img = np.random.default_rng(7).random((90, 120, 3), dtype=np.float32)
neutral = m.camera_finish_np(img, grain=0, vignette=0, chroma=0, corner=0, contrast=1, saturation=1)
checks["① 중립 파라미터 = 원본"] = np.allclose(neutral, img)

flat = np.full((90, 120, 3), 0.5, np.float32)

# ② 비네트 — 모서리 < 중심, 중심은 거의 그대로
v = m.camera_finish_np(flat, grain=0, vignette=0.3, chroma=0, corner=0, contrast=1, saturation=1)
checks["② 비네트 모서리 어두움"] = float(v[0, 0, 0]) < float(v[45, 60, 0]) - 0.1
checks["② 비네트 중심 유지"] = abs(float(v[45, 60, 0]) - 0.5) < 0.01

# ③ 그레인 — 평균 유지 · 노이즈 존재 · seed 재현
g1 = m.camera_finish_np(flat, grain=0.02, vignette=0, chroma=0, corner=0, contrast=1, saturation=1, seed=42)
g2 = m.camera_finish_np(flat, grain=0.02, vignette=0, chroma=0, corner=0, contrast=1, saturation=1, seed=42)
g3 = m.camera_finish_np(flat, grain=0.02, vignette=0, chroma=0, corner=0, contrast=1, saturation=1, seed=43)
checks["③ 그레인 평균 유지"] = abs(float(g1.mean()) - 0.5) < 0.005
checks["③ 그레인 표준편차 범위"] = 0.01 < float(g1.std()) < 0.035
checks["③ seed 재현"] = np.array_equal(g1, g2)
checks["③ seed 다르면 다름"] = not np.array_equal(g1, g3)
# 색상 노이즈 — 채널끼리 완전히 같지 않다
checks["③ 색 노이즈(채널 독립)"] = not np.allclose(g1[..., 0], g1[..., 1])

# ④ 색수차 — 평탄 영역 무변화 · 수직 경계에서 R/B 어긋남
ca_flat = m.camera_finish_np(flat, grain=0, vignette=0, chroma=3.0, corner=0, contrast=1, saturation=1)
checks["④ 평탄 영역 무변화"] = np.allclose(ca_flat, flat, atol=1e-6)
edge = np.zeros((60, 80, 3), np.float32)
edge[:, 40:] = 1.0
ca = m.camera_finish_np(edge, grain=0, vignette=0, chroma=3.0, corner=0, contrast=1, saturation=1)
checks["④ 경계에서 R≠B"] = not np.allclose(ca[:, 38:43, 0], ca[:, 38:43, 2])
checks["④ 중심부는 무변화"] = np.allclose(ca[30, 10], edge[30, 10], atol=1e-5)

# ⑤ 코너 소프트니스 — 노이즈 있는 이미지의 모서리만 부드러워진다
noisy = np.clip(flat + np.random.default_rng(3).normal(0, 0.1, flat.shape).astype(np.float32), 0, 1)
cs = m.camera_finish_np(noisy, grain=0, vignette=0, chroma=0, corner=1.0, contrast=1, saturation=1)
checks["⑤ 중심 무변화"] = np.allclose(cs[40:50, 55:65], noisy[40:50, 55:65], atol=1e-6)
checks["⑤ 모서리 분산 감소"] = float(cs[:12, :12].std()) < float(noisy[:12, :12].std())

# ⑥ 톤 — 대비는 편차를 키우고, 채도는 회색을 바꾸지 않는다
tone = m.camera_finish_np(img, grain=0, vignette=0, chroma=0, corner=0, contrast=1.1, saturation=1)
checks["⑥ 대비 편차 확대"] = float(tone.std()) > float(img.std())
gray = np.full((30, 30, 3), 0.4, np.float32)
sat = m.camera_finish_np(gray, grain=0, vignette=0, chroma=0, corner=0, contrast=1, saturation=1.3)
checks["⑥ 채도는 회색 무변화"] = np.allclose(sat, gray, atol=1e-6)

# ⑦ 등록·기본값(약하게 프리셋: 그레인 0.012 · 비네트 0.15 · 색수차 1.0 · 코너 0.3 · 대비 1.02 · 채도 1.03)
checks["⑦ 노드 등록"] = m.NODE_CLASS_MAPPINGS.get("OHUCameraFinish") is m.OHUCameraFinish
req = m.OHUCameraFinish.INPUT_TYPES()["required"]
defaults = {k: v[1].get("default") for k, v in req.items() if isinstance(v, tuple) and len(v) > 1 and isinstance(v[1], dict)}
checks["⑦ 기본값 = 약하게 프리셋"] = (
    defaults.get("grain") == 0.012 and defaults.get("vignette") == 0.15 and defaults.get("chroma") == 1.0
    and defaults.get("corner") == 0.3 and defaults.get("contrast") == 1.02 and defaults.get("saturation") == 1.03
)

# ⑧ torch 가 있으면 노드 실행까지
try:
    import torch

    t = torch.rand(2, 40, 50, 3)
    out = m.OHUCameraFinish().run(t, 0.012, 0.15, 1.0, 0.3, 1.02, 1.03, 0)[0]
    checks["⑧ 노드 실행(모양·범위)"] = tuple(out.shape) == (2, 40, 50, 3) and float(out.min()) >= 0.0 and float(out.max()) <= 1.0
except ImportError:
    print("torch 없음 — ⑧ 노드 실행 검사는 건너뜀")

failed = [k for k, v in checks.items() if not v]
for k, v in checks.items():
    print(("PASS " if v else "FAIL ") + k)
if failed:
    print("실패:", failed)
    sys.exit(1)
print(f"ohu_camera_finish_test: {len(checks)}/{len(checks)} 통과")
