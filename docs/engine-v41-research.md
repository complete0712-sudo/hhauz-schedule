# 차세대 초실사 렌더링 엔진 (v41.0) — 조사 보고

작성: 2026-12-11 · 기준: **상업적 이용 가능한 것만 적용** (사용자 결정 2026-12-11 01:13)
범위: ComfyUI 로컬 전용. 외부 이미지 생성 API 사용 안 함. 기존 Qwen/SDXL 워크플로 유지·고도화.
주의: **이 환경에는 GPU가 없어 실제 렌더 수준 검증은 불가능하다. 렌더 수준 검증은 PC 실물 확인이 필요하다.**
아래 라이선스 판정은 각 모델의 공식 모델 카드·저장소 LICENSE 를 웹으로 확인한 결과이며 법률 자문이 아니다.

## 판정 요약

| # | 항목 | 판정 | 핵심 근거 |
|---|---|---|---|
| 1 | 샘플링/스텝 최적화 | **적용** | 현행값이 모델 카드 권장 범위 안 — 근거를 코드 주석에 명문화 |
| 2 | Qwen 편집 정밀도 | **적용(유지)** | Qwen-Image-Edit-2511 = Apache-2.0. 후계 2.1은 Research License라 제외 |
| 3 | SDXL 구조·참조 강화 | **적용(교체 포함)** | Depth Anything V2 **Large(vitl)는 CC BY-NC** → Small(vits, Apache-2.0)로 교체 |
| 4 | Flux 계열 | **제외·보류** | dev/Kontext/Fill/Redux/Control 전부 비상업. schnell만 Apache이나 편집 경로 없음 |
| 5 | 업스케일/복원 | **적용(교체 포함)** | **4x-UltraSharp는 CC BY-NC-SA** → RealESRGAN_x4plus(BSD-3)로 교체. SUPIR 제외 |
| 6 | 재질 참조/영역 처리 | **적용(유지)** | IP-Adapter Apache-2.0 · ControlNet Union Apache-2.0 확인 |
| 7 | 자연광/간접조명 | **적용(유지)** | 신규 모델 없이 기존 조명 추정·보정 구조 유지 |
| 8 | 자동 품질검사 | **부분 적용** | 단계 메타데이터로 검사 지점 확보. 신규 지표는 서버 디코딩 한계로 보류 |

## v41.0 에서 실제로 바꾼 것 (라이선스 교체 2건)

1. **Depth Anything V2: vitl(Large) → vits(Small)**
   - Large/Base 가중치는 CC BY-NC 4.0(비상업), Small만 Apache-2.0 — 공식 저장소 LICENSE 문구로 확인.
   - 깊이는 구조 고정용 조건 이미지로만 쓰며 해상도 1024에서 Small로도 경계 품질이 충분한 영역이다.
     다만 **실제 깊이 품질 차이는 PC 실물 확인 필요**.
   - 파일 용량 1.3GB → 약 100MB 로 설치도 가벼워진다.
2. **업스케일러: 4x-UltraSharp → RealESRGAN_x4plus**
   - 4x-UltraSharp(Kim2091)는 CC BY-NC-SA 4.0(비상업+동일조건공유) — 모델 카드로 확인.
   - Real-ESRGAN(xinntao)은 코드·가중치 모두 BSD-3-Clause — 상업 이용 가능.
   - 둘 다 ESRGAN 계열이라 ComfyUI `ImageUpscaleWithModel` 노드 교체 없이 파일만 바뀐다.
     질감 특성 차이(RealESRGAN이 다소 부드럽다)는 **PC 실물 확인 필요**.

## 항목별 상세

### 1. 샘플링/스텝 최적화 — 적용
- Juggernaut XL v9 모델 카드 권장: DPM++ 계열 샘플러, CFG 3~7, 스텝 30+.
  현행 SDXL 1차(dpmpp_2m_sde + karras, CFG 4.5, high/ultra 30스텝)는 권장 범위 안이라 유지하고,
  근거를 코드 주석에 명문화했다. basic 26스텝은 속도용 타협으로 명시.
- 2차·3차 타일 패스는 결정적 샘플러(dpmpp_2m)를 유지한다 — 구조 보존이 우선인 패스에서
  SDE의 확률적 노이즈 주입은 같은 입력에 다른 결과를 만들어 검수·재현을 어렵게 한다.
- Qwen: Lightning LoRA 공식 사용법(4스텝·CFG 1)과 정밀 설정(20스텝·CFG 4, 2511 공식 권장
  true CFG 4.0)이 현행 QWEN_QUALITY와 일치함을 확인 — 유지.

### 2. Qwen 편집 정밀도 — 적용(유지)
- Qwen-Image-Edit-2511: **Apache-2.0** (모델 카드 확인). ComfyUI 공식 지원 노드로 동작 중.
  VRAM: GGUF Q4_K_M 약 12.8GB / FP8 약 20GB — 현행 키트와 동일.
- 후계 Qwen-Image 2.1은 Qwen Research License Agreement(연구용)라 **제외**.
- 편집 정밀도 개선 여지(마스크 기반 국소 편집)는 현행 지시문+다중 패스 구조로 유지하고,
  검증 안 된 신규 노드 팩은 도입하지 않는다.

### 3. SDXL 구조·참조 강화 — 적용(교체 포함)
- ControlNet Union ProMax(xinsir): **Apache-2.0** (모델 카드 확인). 유지.
- IP-Adapter(Tencent): 코드·가중치 **Apache-2.0**, 이미지 인코더 OpenCLIP ViT-H는 MIT. 유지.
- Depth Anything V2: 위 교체 참조. ComfyUI 호환성: comfyui_controlnet_aux의
  DepthAnythingV2Preprocessor가 vits 파일명을 그대로 지원한다.
- OneFormer(SHI-Labs): 코드 공개 라이선스로 배포되나, ADE20K 학습 가중치는 데이터셋
  (ADE20K) 자체의 이용 조건이 별도로 얽혀 있어 모델 카드만으로 상업 조건을 단정할 수 없다.
  → **현행 유지하되 추후 확인 항목**으로 남긴다. 대체 시에는 SAM(v40.88에서 선택 경로 구현됨,
  Meta SAM은 Apache-2.0)을 우선 검토한다.

### 4. Flux 계열 — 제외·보류
- FLUX.1 [dev], Kontext [dev], Fill [dev], Redux [dev], Canny/Depth [dev]:
  전부 **FLUX.1-dev Non-Commercial License** — BFL 공식 저장소 표로 확인. **전부 제외.**
  (생성 결과물의 상업 이용은 허용되나, 모델 자체를 상업 서비스·업무 파이프라인에서
  실행하는 것은 별도 유료 라이선스가 필요하다는 것이 BFL의 안내다.)
- FLUX.1 [schnell]: **Apache-2.0**으로 상업 가능. 그러나 txt2img 전용(1~4스텝 증류)이라
  구조 보존 편집·참조 경로가 없고, 12B 모델이라 VRAM 부담(fp8 약 12GB+)이 크다.
  → 엔진 편입 **보류**. 향후 schnell 기반 구조 제어 수단이 상업 라이선스로 나오면 재검토.

### 5. 업스케일/복원 모델 — 적용(교체 포함)
- RealESRGAN_x4plus: **BSD-3-Clause** (공식 저장소 확인). 위 교체 참조. VRAM 수백 MB 수준.
- SwinIR: Apache-2.0 — 상업 가능하나 압축 노이즈 제거 특화라 실사 질감 용도로는
  RealESRGAN 대비 이점이 불확실 → **보류(선택 후보)**.
- SUPIR: 자체 라이선스가 "비상업 전용" + SDXL 파생 → **제외**.
- CodeFormer: NTU S-Lab License(연구 전용) → **제외** (얼굴 복원이라 인테리어에도 불필요).
- DiffBIR: Apache-2.0이나 확산 기반 복원은 구조 변형 위험이 있어 구조 보존 조건과 충돌 → **보류**.

### 6. 재질 참조/영역 처리 — 적용(유지)
- 현행(IP-Adapter 영역별 attn_mask + OHURegionMask + 영역별 인페인팅) 유지.
  라이선스는 3번 항목 참조. 신규 재질 전이 모델(MatSwap 등)은 SD1.5 기반·연구 단계라 보류.

### 7. 자연광/간접조명 — 적용(유지)
- 신규 모델 도입 없이 기존 구조(창문·자연광 방향 인식 → 조명 지시, OHULightAdjust 색온도·밝기,
  다운라이트 빛 웅덩이)를 유지한다. 물리 기반 조명 시뮬레이션 모델은 ComfyUI에서
  검증된 상업 가능 경로가 없어 보류.

### 8. 자동 품질검사 — 부분 적용
- 적용: 워크플로 A~E 단계 메타데이터(info.stages)를 결과 기록에 남겨, 어느 단계까지
  구성됐는지를 검수·로그에서 확인할 수 있게 했다. 기존 구조 일치율 검수(윤곽 비교)는 유지.
- 보류: 선명도(라플라시안 분산)·노출 히스토그램 같은 신규 지표는 서버(Vercel)에 이미지
  디코딩 수단이 없어 별도 작업이 필요하다. 브라우저 측 구조 검수가 이미 있어 우선순위를 낮춘다.

## 워크플로 A~E 분리 (v41.0 구현)

ComfyUI 제출은 단일 그래프 1회 제출 구조라, 분리는 "기능별 코드 구획 + 단계 메타데이터"로 반영했다.
그래프 실행 순서는 노드 의존성을 따르며, 단계는 기능 분류다.

| 단계 | 이름 | SDXL | Qwen |
|---|---|---|---|
| A | 분석·구조 추출 | 로드·조건 이미지(다운라이트)·깊이/선 추출·ControlNet 조건·영역 인식/마스크·프롬프트 | 로드·조건 이미지·각도/조명 지시문 |
| B | 실사 생성 | IP-Adapter 자재 체인·1차 샘플링 | 편집 패스(1~3패스) |
| C | 재질·디테일 | 영역별 다시 그리기·2차(tile)·3차 미세 디테일 | — (샘플링 패스 없음) |
| D | 조명·색감 | OHULightAdjust·OHUCameraFinish | OHULightAdjust·OHUCameraFinish |
| E | 업스케일·복원 | 4x 업스케일·배율/최종 크기 맞춤 | 업스케일·최종 크기 맞춤 |

주: SDXL에서 E 소속 업스케일은 C(2차 디테일)의 입력 준비를 겸한다 — 현행 파이프라인 순서를
유지한 채 기능 분류만 나눈 것으로, 실행 결과를 바꾸지 않는다.

## 울트라 실사 단계 (v41.2 이식)

갈라진 v40.84 개발본의 울트라 단계를 v41.0 위에 이식했다. PC에 깔려 있는 단계만
자동으로 켜지고(감지: `ultraStages`), 그래프 순서는 Qwen 편집 → ② → ③ → 조명 보정 → ④다.

| 단계 | 구성 | 단계 분류 |
|---|---|---|
| ① 실사 LoRA | Anything2Real 2601 A (Lightning 뒤, strength 0.8) + 공식 지시문 `change the picture 1 to realistic photograph.` | B |
| ② Z-Image 사진 질감 | Z-Image-Turbo + Fun Union ControlNet, Canny(0.1/0.32)로 구조 고정, denoise 0.32 | C |
| ③ SeedVR2 확대 | SeedVR2 3B int8 원스텝 복원 확대(타일 인코드·디코드). 없으면 RealESRGAN 유지 | E |
| ④ 카메라 마감 | 전용 노드 OHUCameraFinish(v40.89) — 개발본의 OHUPhotoFinish와 같은 역할이라 이름 통일 | D |

라이선스 검증 (2026-12-11, Hugging Face 메타데이터 기준 — 4종 전부 **Apache-2.0**):

- Anything2Real — `lrzjason/Anything2Real`
- Z-Image-Turbo — `Tongyi-MAI/Z-Image-Turbo`, Comfy-Org 재배포본
- Z-Image-Turbo-Fun-Controlnet-Union — `alibaba-pai/Z-Image-Turbo-Fun-Controlnet-Union`
- SeedVR2 — Comfy-Org 재배포본(`seedvr2_3b_int8_convrot`, `seedvr2_ema_vae_fp16`)

주의: SDXL 경로의 4x-UltraSharp(CC BY-NC-SA)는 v41.0에서 RealESRGAN으로 교체한 상태이며,
개발본이 참조하던 것을 되살리지 않았다.

## 조건부 유지 항목 (보고)

- **Juggernaut XL v9**: CreativeML Open RAIL-M. 모델 카드에 "유료 API 서비스 뒤에 배포하려면
  별도 라이선스 필요"라는 조건이 있다. O:HU는 대표님 본인 PC에서 본인 업무(고객 제안서 제작)에
  쓰는 내부 도구라 해당 형태가 아니지만, **향후 생성 기능 자체를 고객에게 유료 서비스로
  제공하게 되면 RunDiffusion 라이선스 취득이 먼저**다. 대체 후보는 SDXL base 1.0(같은 OpenRAIL 계열)
  또는 상업 조건이 명확한 신규 체크포인트가 나올 때 재검토.
- **OneFormer ADE20K 가중치**: 위 3번 참조 — 추후 확인.

## 출처 (2026-12-11 웹 확인)

- Depth Anything V2 공식 저장소 LICENSE (Small=Apache-2.0 / Base·Large·Giant=CC BY-NC 4.0)
- Black Forest Labs 공식 flux 저장소 모델·라이선스 표 (schnell=apache-2.0 / dev 계열=Non-Commercial)
- Kim2091/UltraSharp 모델 카드 (CC BY-NC-SA 4.0)
- xinntao/Real-ESRGAN 저장소 (BSD-3-Clause)
- Qwen/Qwen-Image-Edit 모델 카드 (Apache 2.0) · Qwen-Image-Edit-2511 도 Apache 2.0
- RunDiffusion/Juggernaut-XL-v9 모델 카드 (CreativeML Open RAIL-M + 유료 API 배포 조건)
- xinsir/controlnet-union-sdxl-1.0 모델 카드 (Apache-2.0)
- tencent-ailab/IP-Adapter 저장소 (Apache-2.0)
- SUPIR 라이선스 (비상업 전용)
- lrzjason/Anything2Real 모델 카드 (Apache-2.0)
- Tongyi-MAI/Z-Image-Turbo · Comfy-Org 재배포본 (Apache-2.0)
- alibaba-pai/Z-Image-Turbo-Fun-Controlnet-Union 모델 카드 (Apache-2.0)
- SeedVR2 Comfy-Org 재배포본 (Apache-2.0)
