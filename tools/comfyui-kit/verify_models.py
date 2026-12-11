# -*- coding: utf-8 -*-
"""O:HU 모델 파일 무결성 검사 (v41.1)

다운로드가 중간에 끊기면 파일은 남아 있어도 잘린 채로 남는다 — ComfyUI 가
로딩하다 죽거나 엉뚱한 오류를 내는 흔한 원인이다. 이 스크립트는 키트 설치
스크립트(1_install_models.bat / 3_install_qwen_engine.bat) 끝에서 모델 폴더를
돌며 ① 파일 존재 ② 파일 크기(기대 바이트 ± 허용오차)를 검사한다.

기대 크기는 2026-12-11 공식 배포처(Hugging Face / GitHub 릴리스)의 실제 파일
크기를 HEAD 로 확인한 값이다. 판정 허용오차는 max(1MB, 기대값의 0.1%) —
메타데이터 차이 정도는 통과시키고, 잘린 다운로드(수십 MB~GB 차이)는 잡는다.

사용법: python verify_models.py <ComfyUI 폴더> [sdxl|qwen1|qwen2]
종료 코드: 전부 정상 0, 하나라도 이상 1.
"""
import os
import sys

# (ComfyUI 기준 상대경로, 기대 바이트, 표시 이름) — 경로는 설치 스크립트가 실제로 두는 자리와 같다.
SDXL_MODELS = [
    ("models/checkpoints/juggernautXL_v9.safetensors", 7105348188, "Juggernaut XL v9 (SDXL 체크포인트)"),
    ("models/controlnet/controlnet-union-sdxl-1.0-promax.safetensors", 2513342408, "ControlNet Union SDXL Promax"),
    ("custom_nodes/comfyui_controlnet_aux/ckpts/depth-anything/Depth-Anything-V2-Small/depth_anything_v2_vits.pth", 99218434, "Depth Anything V2 Small (깊이)"),
    ("models/ipadapter/ip-adapter-plus_sdxl_vit-h.safetensors", 847517512, "IP-Adapter Plus SDXL"),
    ("models/clip_vision/CLIP-ViT-H-14-laion2B-s32B-b79K.safetensors", 2528373448, "CLIP Vision ViT-H"),
    ("custom_nodes/comfyui_controlnet_aux/ckpts/lllyasviel/Annotators/250_16_swin_l_oneformer_ade20k_160k.pth", 949729587, "OneFormer ADE20K (영역 인식)"),
    ("models/upscale_models/RealESRGAN_x4plus.pth", 67040989, "RealESRGAN x4plus (업스케일)"),
]

QWEN_COMMON = [
    ("models/text_encoders/qwen_2.5_vl_7b_fp8_scaled.safetensors", 9384670680, "Qwen2.5-VL 7B FP8 (텍스트 인코더)"),
    ("models/vae/qwen_image_vae.safetensors", 253806246, "Qwen Image VAE"),
    ("models/loras/Qwen-Image-Edit-2511-Lightning-4steps-V1.0-bf16.safetensors", 849608296, "Qwen Lightning 4-step LoRA"),
]

QWEN_VARIANTS = {
    # 1번(GGUF Q4_K_M) — VRAM 11~16GB
    "qwen1": [("models/unet/qwen-image-edit-2511-Q4_K_M.gguf", 12842830432, "Qwen-Image-Edit 2511 GGUF Q4_K_M (본체)")],
    # 2번(FP8) — VRAM 22GB+
    "qwen2": [("models/diffusion_models/qwen_image_edit_2511_fp8mixed.safetensors", 20533762817, "Qwen-Image-Edit 2511 FP8 (본체)")],
}


def verdict(actual, expected):
    """크기 판정 — |실측-기대| <= max(1MB, 기대의 0.1%) 면 정상."""
    if actual is None:
        return False
    return abs(int(actual) - int(expected)) <= max(1_000_000, int(expected) // 1000)


# v41.12 — 프로 단계(5번 스크립트). 노드팩은 존재만, LoRA 는 크기까지 본다.
# LoRA 기대 크기는 2026-12-11 Hugging Face API 로 확인한 실제 바이트다.
# DA3·검출·SAM2 모델은 노드가 첫 실행 때 자동 다운로드하므로 여기서 보지 않는다.
PRO_MODELS = [
    ("custom_nodes/ComfyUI-Grounding/__init__.py", None, "ComfyUI-Grounding 팩 (텍스트 검출+SAM2)"),
    ("custom_nodes/ComfyUI-DepthAnythingV3/__init__.py", None, "ComfyUI-DepthAnythingV3 팩 (깊이 DA3)"),
    ("custom_nodes/ComfyUI-KJNodes/__init__.py", None, "ComfyUI-KJNodes 팩 (원본 톤 맞춤)"),
    ("models/loras/dx8152_qwen_relight.safetensors", 236117032, "조명 다시 입히기 LoRA (dx8152 Relight)"),
    ("models/loras/dx8152_qwen_light_migration.safetensors", 236117032, "빛·톤 이전 LoRA (dx8152 Light-Migration)"),
]


def models_for(variant):
    # sdxl 은 1번 스크립트, qwen1/qwen2 는 3번 스크립트, pro 는 5번 스크립트 담당분만 검사한다.
    if variant in QWEN_VARIANTS:
        return list(QWEN_COMMON) + list(QWEN_VARIANTS[variant])
    if variant == "pro":
        return list(PRO_MODELS)
    return list(SDXL_MODELS)


def main(argv):
    if len(argv) < 2:
        print("[X] 사용법: verify_models.py <ComfyUI 폴더> [sdxl|qwen1|qwen2|pro]")
        return 1
    root = argv[1]
    variant = argv[2] if len(argv) > 2 else "sdxl"
    bad = 0
    for rel, expected, label in models_for(variant):
        path = os.path.join(root, *rel.split("/"))
        if not os.path.isfile(path):
            print(f"[X] 없음: {label} — {rel}")
            bad += 1
            continue
        actual = os.path.getsize(path)
        if expected is None:
            print(f"[O] {label} — 있음")
        elif verdict(actual, expected):
            print(f"[O] {label} — {actual:,} bytes")
        else:
            print(f"[X] 크기 불일치: {label} — 실제 {actual:,} / 기대 {expected:,} bytes (다운로드가 끊겼을 수 있습니다 — 지우고 다시 받으세요)")
            bad += 1
    if bad:
        print(f"모델 검사: {bad}개 이상 — 설치 스크립트를 다시 실행해 주세요.")
        return 1
    print("모델 검사: 전부 정상입니다.")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
