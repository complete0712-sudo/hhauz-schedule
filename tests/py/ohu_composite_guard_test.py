# -*- coding: utf-8 -*-
"""v41.1 — OHUCompositeGuard 순수 함수 검사 (numpy 만으로 돈다).

실행: python3 tests/py/ohu_composite_guard_test.py
"""
import importlib.util
import os
import sys

import numpy as np

ROOT = os.path.join(os.path.dirname(__file__), "..", "..")
KIT = os.path.join(ROOT, "tools", "comfyui-kit")


def load(name, rel):
    spec = importlib.util.spec_from_file_location(name, os.path.join(KIT, rel))
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


ohu = load("ohu_nodes", "ohu_nodes/__init__.py")
verify = load("verify_models", "verify_models.py")

fails = []


def check(label, cond):
    print(("  [O] " if cond else "  [X] ") + label)
    if not cond:
        fails.append(label)


print("노드 팩 버전")
check("OHU_NODES_VERSION == '41.3'", ohu.OHU_NODES_VERSION == "41.3")
check("OHUCompositeGuard 가 등록돼 있다", "OHUCompositeGuard" in ohu.NODE_CLASS_MAPPINGS)
check("OHUDownlight 선택 입력에 버전 표시가 있다",
      "ohu_nodes_version" in ohu.OHUDownlight.INPUT_TYPES()["optional"])

print("합성 검사 — 마스크 안만 바뀌면 합성을 유지한다")
dest = np.full((8, 8, 3), 0.5, np.float32)
src = dest.copy()
mask = np.zeros((8, 8), np.float32)
mask[:, :4] = 1.0
src[:, :4] = (0.9, 0.2, 0.2)
img, rep = ohu.composite_guard_np(dest, src, mask, material=np.full((4, 4, 3), (0.9, 0.2, 0.2), np.float32))
check("outside_change == 0", rep["outside_change"] == 0.0)
check("status ok", rep["status"] == "ok")
check("안쪽은 재그리기 색으로 합성됨", np.allclose(img[:, :4], (0.9, 0.2, 0.2), atol=1e-6))
check("바깥쪽은 원본 유지", np.allclose(img[:, 4:], 0.5))
check("같은 색 자재면 drift ≈ 0", rep["color_drift"] is not None and rep["color_drift"] < 0.01)

print("합성 검사 — 마스크 밖이 크게 바뀌면 폴백한다")
leaked = dest.copy()
leaked[:, 4:] = 0.0
img2, rep2 = ohu.composite_guard_np(dest, leaked, mask)
check("outside_change == 0.5", abs(rep2["outside_change"] - 0.5) < 1e-6)
check("status fallback", rep2["status"] == "fallback")
check("폴백 시 합성 전 이미지를 그대로 돌려준다", np.allclose(img2, dest))
check("자재가 없으면 drift 는 None", rep2["color_drift"] is None)

print("합성 검사 — 색 드리프트")
far = np.full((4, 4, 3), (0.1, 0.1, 0.9), np.float32)
_, rep3 = ohu.composite_guard_np(dest, src, mask, material=far)
check("먼 색이면 drift_warn", rep3["drift_warn"] is True and rep3["color_drift"] > 12.0)
lab_w = ohu._rgb_to_lab_np(np.array([[[1.0, 1.0, 1.0]]]))[0, 0]
lab_b = ohu._rgb_to_lab_np(np.array([[[0.0, 0.0, 0.0]]]))[0, 0]
check("흰색 L≈100 · 검정↔흰 ΔE≈100", abs(lab_w[0] - 100) < 0.5 and abs(float(np.sqrt(((lab_w - lab_b) ** 2).sum())) - 100) < 0.5)

print("모델 크기 판정(verify_models.verdict)")
check("정확한 크기 통과", verify.verdict(7105348188, 7105348188))
check("0.1% 이내 통과", verify.verdict(7105348188 - 1000, 7105348188))
check("잘린 파일(1GB 부족) 실패", not verify.verdict(7105348188 - 1_000_000_000, 7105348188))
check("없는 파일 실패", not verify.verdict(None, 1234))
check("검증표에 SDXL 7종 + Qwen 본체가 있다",
      len(verify.models_for("sdxl")) == 7 and len(verify.models_for("qwen1")) == 4 and len(verify.models_for("qwen2")) == 4)

if fails:
    print(f"\n실패 {len(fails)}개")
    sys.exit(1)
print("\n전부 통과")
