// SAMDO — ComfyUI 엔진 어댑터 (v40.82 · v41.22 스케치업 선 정리)
//
// 대표님 지시 #42561 `"컴피유아이 만들어"` · #42405 `"랜더링 기가막히게"` · #42479 `"메테리얼자동적용도되고?"`
//   · #42494 `"연결로직들도 실제 너가실행해보는 화면 넣어줘"` · #42694 `"더 고화질로 나오게 하라니까 너무 초라한데"`
//   · #42708 `"그렇지"` → v40.80 풀스펙(ControlNet Union ProMax + 4x-UltraSharp)
//   · #42811 `"이 두 개를 그대로 앱에 넣어"` → v40.81 대표님 v3 패키지(`ohu-render-workflow-v3`) 그대로 통합
//   · `"2번으로 준비하고 · 1번은 이미지 자동인식으로해"` → v40.83 고화질 엔진(Qwen-Image-Edit-2511) +
//       공간 사진 자동 인식(scene.js). 엔진은 `comfyEngine`(auto·sdxl·qwen) — auto 는 PC 에 Qwen 이 깔려 있으면 Qwen.
//   · `"최선을 해보라고"` → v40.82 v4: 영역별 다시 그리기(인페인팅) + O:HU 전용 영역 마스크 노드(OHURegionMask)
//       1차 결과에서 자재 영역마다 그 자재 전용 문구·사진으로 다시 그리고, 마스크 밖은 1차 결과 그대로 합성한다.
//       기본 화질은 빠른 확인용이라 건너뛰고, 고화질·초고화질에서만 켠다.
//
// 이 파일은 대표님 PC 에서 도는 ComfyUI(REST API)를 부르는 **어댑터 하나**만 맡는다.
//   · 워크플로우는 `lib/samdo/comfy-workflow.js`(대표님이 주신 v3 파일 그대로)가 만든다.
//       원본 1MP → Depth+Canny(Union ProMax) → OneFormer ADE20K 영역 인식
//       → 영역별 IP-Adapter Advanced(자재) → 1차 샘플링 → 4x-UltraSharp → Tile ControlNet 2차 디테일
//   · 이 어댑터가 더하는 것은 앱 쪽 연결뿐이다 — 화질 키 매핑(기본/고화질/초고화질), 모드(구조/실사),
//     자재 분류(앱의 자재 분류·이름 → v3 영역), 연결 테스트, 업로드·제출·폴링·결과 내려받기.
//   · 연결 테스트(/system_stats · /object_info)로 온라인 여부 · GPU · 모델/노드 설치 상태를 본다
//   · 실행은 /upload/image → /prompt → (프론트가 /comfy_status 폴링) → /history → /view
//
// 원칙
//   · v3 그래프를 그대로 쓴다. 수치(denoise · Depth/Canny · tile 세기)는 `comfy-workflow.js` 의 MODES 가 정한다.
//   · 모델 파일명·노드 이름은 아래 한 곳에 모은다. PC 키트(`downloads/OHU-comfyui-pc-kit.zip`)의
//     설치 스크립트가 **정확히 이 이름**으로 내려받으므로, 화면의 체크리스트와 실제 설치가 어긋나지 않는다.
//   · 이 파일은 네트워크를 부르므로 실패를 전부 { ok:false, code, message } 로 돌려준다. 예외를 위로 던지지 않는다.

import { buildOhuWorkflow, classifyMaterial, REGIONS, MODES, QUALITY as WORKFLOW_QUALITY, MODELS as WORKFLOW_MODELS, normalizeViewLight, VIEW_ANGLES, LIGHT_PRESETS, DOWNLIGHT_RADIUS_DEFAULT, CAMERA_FINISH_LEVELS, CN_BOOST_SCALE } from './comfy-workflow.js';
export { normalizeViewLight, VIEW_ANGLES, LIGHT_PRESETS, DOWNLIGHT_RADIUS_DEFAULT, CAMERA_FINISH_LEVELS, CN_BOOST_SCALE };
/* v41.1 — 마감재 오적용 방지 측정(마스크 밖 변화량 · 색 드리프트) */
import { outsideMaskChange, meanColor, rgbToLab, colorDistanceLab, materialColorDrift, OUTSIDE_CHANGE_MAX, COLOR_DRIFT_WARN } from './material-guard.js';
export { outsideMaskChange, meanColor, rgbToLab, colorDistanceLab, materialColorDrift, OUTSIDE_CHANGE_MAX, COLOR_DRIFT_WARN };
/* v40.87 — 자재 질감 인식 · 스케일 추정(반경 환산) */
import { texturePhraseEn, texturePhraseKo, roughnessPhraseEn, roughnessOfMaterial } from './texture.js';
export { texturePhraseEn, texturePhraseKo, roughnessPhraseEn, roughnessOfMaterial };
import { estimateRoomScale, downlightRadiusForScale } from './scale.js';
export { estimateRoomScale, downlightRadiusForScale };
/* v40.88 — 기존 조명 추정 · 원본 톤 샘플링 */
import { estimateLightFromPixels, sampleTone, adjustLightForTone, lightEstimateHint, kelvinFromRatio, DIRECTION_KO } from './light-estimate.js';
export { estimateLightFromPixels, sampleTone, adjustLightForTone, lightEstimateHint, kelvinFromRatio, DIRECTION_KO };
/* v40.83 — 고화질 엔진(Qwen-Image-Edit-2511) */
import { buildQwenWorkflow, QWEN_MODELS, QWEN_QUALITY, ULTRA_STAGES } from './comfy-qwen.js';
export { buildQwenWorkflow, QWEN_MODELS, QWEN_QUALITY, ULTRA_STAGES };
/* v41.22 — 스케치업 캡처 정리(검은 윤곽선·액자 제거 노드 끼우기 + Qwen 1패스 지시문 보정) */
import { applySketchCleanup, insertLineClean, patchQwenSketchPrompt, LINE_CLEAN_NODE, QWEN_SKETCH_PREFIX } from './sketch-clean.js';
export { applySketchCleanup, insertLineClean, patchQwenSketchPrompt, LINE_CLEAN_NODE, QWEN_SKETCH_PREFIX };

/* v3 생성기 그대로 다시 내보낸다 — 앱·시험이 같은 이름으로 쓴다. */
export { buildOhuWorkflow, classifyMaterial, REGIONS, MODES, WORKFLOW_QUALITY, WORKFLOW_MODELS };
export const QUALITY = WORKFLOW_QUALITY;

/* ============================================================ 모델 · 노드 (한 곳) */

export const COMFY_MODELS = {
  checkpoint: 'juggernautXL_v9.safetensors',
  /* ControlNet Union ProMax 한 개로 Depth + Canny + Tile 을 모두 건다(v3). */
  controlnetUnion: 'controlnet-union-sdxl-1.0-promax.safetensors',
  /* v41.0 — Depth Anything V2 Small(Apache-2.0). Large 는 CC BY-NC(비상업)이라 교체했다.
     comfyui_controlnet_aux 의 ckpts 에 둔다. */
  depthAnything: 'depth_anything_v2_vits.pth',
  /* OneFormer ADE20K — 사진을 바닥/벽/천장/가구/문/상판/커튼 영역으로 나눈다(v3). */
  oneFormer: '250_16_swin_l_oneformer_ade20k_160k.pth',
  ipadapter: 'ip-adapter-plus_sdxl_vit-h.safetensors',
  clipVision: 'CLIP-ViT-H-14-laion2B-s32B-b79K.safetensors',
  /* v41.0 — RealESRGAN_x4plus(BSD-3). 4x-UltraSharp 는 CC BY-NC-SA(비상업)이라 교체했다. */
  upscaler: 'RealESRGAN_x4plus.pth'
};

/* 화질 프리셋 — `< 이미지 렌더링 설정` 의 기본 · 고화질 · 초고화질 버튼과 1:1.
   v3 구조: 1차는 원본을 1MP 로 맞춰 img2img 로 실사화하고(v3 QUALITY.steps/denoise 는 MODES 가 정한다),
   RealESRGAN_x4plus 로 키운 뒤 hiresScale 만큼 줄여 Tile ControlNet 으로 2차 디테일을 돌린다.
   앱의 키(medium · high · xhigh)와 v3 의 키(basic · high · ultra)를 여기서 잇는다. */
export const QUALITY_PRESETS = {
  medium: {
    key: 'medium', label: '기본', v3: 'basic', megapixels: 1.0,
    hiresScale: WORKFLOW_QUALITY.basic.hiresScale, hiresSteps: WORKFLOW_QUALITY.basic.hiresSteps,
    finalLongSide: 0, note: '1MP · 26스텝 · 4x 업스케일 1배 · 12스텝 디테일 — 빠른 확인용'
  },
  high: {
    key: 'high', label: '고화질', v3: 'high', megapixels: 1.0,
    hiresScale: WORKFLOW_QUALITY.high.hiresScale, hiresSteps: WORKFLOW_QUALITY.high.hiresSteps,
    finalLongSide: 0, note: '1MP · 30스텝 · 자재 영역별 다시 그리기 · 4x 업스케일 1.5배 · 20스텝 디테일 — 제안서용'
  },
  xhigh: {
    key: 'xhigh', label: '초고화질', v3: 'ultra', megapixels: 1.0,
    hiresScale: WORKFLOW_QUALITY.ultra.hiresScale, hiresSteps: WORKFLOW_QUALITY.ultra.hiresSteps,
    finalLongSide: WORKFLOW_QUALITY.ultra.finalLongSide, note: '1MP · 자재 영역별 다시 그리기 · 4x 업스케일 1.75배 디테일 · 최종 3072px — 인쇄용'
  }
};

/* 렌더링 방식 — 기본은 구조 우선(제안서는 배치가 틀리면 안 된다). */
export const DEFAULT_MODE = 'structure';
export const MODE_LABELS = { structure: '구조 우선', photo: '실사 우선' };

/* ============================================================ v41.1 — 구조 자동 감지 · 1회 재시도
 *
 * 구조 일치율(lib/samdo/structure.js 의 Sobel 엣지 겹침, 0~100)의 경고 기준.
 * 근거: 같은 그림끼리는 100, 구조가 전혀 없는 단색↔방 그림은 30 미만(기존 시험 기준),
 * 배치가 유지된 정상 렌더는 보통 70 이상으로 나온다. 55 는 "선은 남아 있지만 배치가
 * 흔들렸을 가능성"이 커지는 경계로 잡았다 — 하드 실패가 아니라 **경고 + 1회 재시도**
 * 기준이라, 오탐 비용은 재렌더 1회뿐이고 미탐 비용(틀어진 구조를 고객에게 보이는 것)
 * 보다 훨씬 작다. (실측 표본이 쌓이면 조정할 값 — GPU 실측 필요) */
export const STRUCTURE_MIN_SCORE = 55;

/** 일치율 판정. 점수를 못 재면 null(검수 건너뜀 — 실패로 취급하지 않는다). */
export function structureVerdict(score) {
  var s = (score === null || score === undefined || score === '') ? NaN : Number(score);
  if (!Number.isFinite(s)) return null;
  var v = Math.round(Math.min(100, Math.max(0, s)));
  return { score: v, threshold: STRUCTURE_MIN_SCORE, pass: v >= STRUCTURE_MIN_SCORE, warning: v < STRUCTURE_MIN_SCORE ? '구조 변경 의심' : '' };
}

/*
 * 구조 강도를 "한 단계" 올린 다음 단계. 이미 최고 단계면 null(더 올릴 수 없음).
 *   photo → structure → structure + 부스트(Depth·Canny ×CN_BOOST_SCALE)
 * denoise 는 건드리지 않는다 — 구조 조건만 세게 걸어 배치를 붙잡는 것이 목적이다.
 */
export function nextStructureStep(mode, boosted) {
  var m = MODES[mode] ? String(mode) : DEFAULT_MODE;
  /* 이미 부스트까지 올린 렌더가 또 미달이면 더 올릴 단계가 없다 — 경고만 남긴다. */
  if (boosted === true) return null;
  if (m === 'photo') return { mode: 'structure', boosted: false };
  if (m === 'structure') return { mode: 'structure', boosted: true };
  return null;
}

/* 연결 테스트가 확인하는 노드 — 없으면 그 자리에서 어떤 팩을 깔아야 하는지 알려 준다.
   v3 그래프가 실제로 쓰는 노드를 전부 넣는다(하나라도 빠지면 /prompt 가 조용히 거절한다). */
export const REQUIRED_NODES = [
  { name: 'CheckpointLoaderSimple', label: '체크포인트 로더', pack: 'ComfyUI 기본' },
  { name: 'LoadImage', label: '이미지 불러오기', pack: 'ComfyUI 기본' },
  { name: 'ImageScaleToTotalPixels', label: '1MP 리사이즈', pack: 'ComfyUI 기본' },
  { name: 'CLIPTextEncode', label: '프롬프트 인코더', pack: 'ComfyUI 기본' },
  { name: 'KSampler', label: '샘플러', pack: 'ComfyUI 기본' },
  { name: 'VAEEncode', label: 'VAE 인코드', pack: 'ComfyUI 기본' },
  { name: 'VAEDecode', label: 'VAE 디코드', pack: 'ComfyUI 기본' },
  { name: 'SaveImage', label: '이미지 저장', pack: 'ComfyUI 기본' },
  { name: 'ControlNetLoader', label: 'ControlNet 로더', pack: 'ComfyUI 기본' },
  { name: 'SetUnionControlNetType', label: 'Union 타입 지정', pack: 'ComfyUI 기본(0.3.30 이상)' },
  { name: 'ControlNetApplyAdvanced', label: 'ControlNet 적용', pack: 'ComfyUI 기본' },
  { name: 'DepthAnythingV2Preprocessor', label: 'Depth V2 추출', pack: 'comfyui_controlnet_aux' },
  { name: 'CannyEdgePreprocessor', label: 'Canny 추출', pack: 'comfyui_controlnet_aux' },
  { name: 'OneFormer-ADE20K-SemSegPreprocessor', label: 'OneFormer 영역 인식', pack: 'comfyui_controlnet_aux' },
  /* v40.82 — 영역 마스크는 PC 키트의 O:HU 전용 노드가 만든다(비슷한 색까지 · 점 노이즈 제거 · 부드러운 경계). */
  { name: 'OHURegionMask', label: '전용 영역 마스크', pack: '전용 노드(ohu_nodes) — PC 키트 1번 파일을 다시 실행' },
  /* v40.85 — 각도 재투영 · 천장 다운라이트 · 조명 보정 (같은 ohu_nodes 팩) */
  { name: 'OHUDownlight', label: '천장 다운라이트', pack: '전용 노드(ohu_nodes) — PC 키트 1번 파일을 다시 실행' },
  { name: 'OHULightAdjust', label: '조명 보정', pack: '전용 노드(ohu_nodes) — PC 키트 1번 파일을 다시 실행' },
  { name: 'OHUReprojectView', label: '각도 재투영', pack: '전용 노드(ohu_nodes) — PC 키트 1번 파일을 다시 실행' },
  /* v40.89 — 카메라 후처리(그레인·비네트·색수차·톤) */
  { name: 'OHUCameraFinish', label: '카메라 후처리', pack: '전용 노드(ohu_nodes) — PC 키트 1번 파일을 다시 실행' },
  /* v41.1 — 영역 합성 검사(마스크 밖 번짐이면 그 영역 결과를 버린다) */
  { name: 'OHUCompositeGuard', label: '영역 합성 검사', pack: '전용 노드(ohu_nodes) — PC 키트 1번 파일을 다시 실행' },
  /* v40.82 — 영역별 다시 그리기(인페인팅) */
  { name: 'DifferentialDiffusion', label: '경계 자연스럽게', pack: 'ComfyUI 기본' },
  { name: 'InpaintModelConditioning', label: '인페인트 준비', pack: 'ComfyUI 기본' },
  { name: 'ImageCompositeMasked', label: '영역만 합성', pack: 'ComfyUI 기본' },
  { name: 'IPAdapterUnifiedLoader', label: 'IP-Adapter 로더', pack: 'ComfyUI_IPAdapter_plus' },
  { name: 'IPAdapterAdvanced', label: 'IP-Adapter 적용', pack: 'ComfyUI_IPAdapter_plus' },
  { name: 'UpscaleModelLoader', label: '업스케일 모델 로더', pack: 'ComfyUI 기본' },
  { name: 'ImageUpscaleWithModel', label: '업스케일 적용', pack: 'ComfyUI 기본' },
  { name: 'ImageScaleBy', label: '배율 조정', pack: 'ComfyUI 기본' }
];

/* 모델 파일이 실제로 깔렸는지 — /object_info 의 드롭다운 목록에서 찾는다. */
const MODEL_CHECKS = [
  { key: 'checkpoint', label: 'SDXL 인테리어 체크포인트', node: 'CheckpointLoaderSimple', input: 'ckpt_name', file: 'checkpoint', where: 'models/checkpoints' },
  { key: 'controlnetUnion', label: 'ControlNet Union ProMax (SDXL)', node: 'ControlNetLoader', input: 'control_net_name', file: 'controlnetUnion', where: 'models/controlnet' },
  { key: 'depthAnything', label: 'Depth Anything V2 Small', node: 'DepthAnythingV2Preprocessor', input: 'ckpt_name', file: 'depthAnything', where: 'custom_nodes/comfyui_controlnet_aux/ckpts/depth-anything/Depth-Anything-V2-Small' },
  { key: 'oneFormer', label: 'OneFormer ADE20K (영역 인식)', node: 'OneFormer-ADE20K-SemSegPreprocessor', input: 'ckpt_name', file: 'oneFormer', where: 'custom_nodes/comfyui_controlnet_aux/ckpts/lllyasviel/Annotators' },
  { key: 'ipadapter', label: 'IP-Adapter Plus (SDXL)', node: 'IPAdapterModelLoader', input: 'ipadapter_file', file: 'ipadapter', where: 'models/ipadapter' },
  { key: 'clipVision', label: 'CLIP Vision (ViT-H)', node: 'CLIPVisionLoader', input: 'clip_name', file: 'clipVision', where: 'models/clip_vision' },
  { key: 'upscaler', label: 'RealESRGAN_x4plus 업스케일러', node: 'UpscaleModelLoader', input: 'model_name', file: 'upscaler', where: 'models/upscale_models' }
];

/* ============================================================ 고화질 엔진(Qwen) — v40.83 · 이름 v40.84 */

/* v40.84 — 대표님 #43124 "이름만 바꿔그냥 더 좋은걸 고화질 아닌걸 일반화질".
   화면에 보이는 이름은 이 한 곳에서만 정한다(드롭다운 · 결과 줄 · 안내 문구가 모두 이 값을 쓴다). */
export const ENGINE_LABELS = { auto: '자동(설치된 최고 엔진)', qwen: '고화질 (Qwen)', sdxl: '일반화질 (SDXL)' };

export const QWEN_REQUIRED_NODES = [
  { name: 'CLIPLoader', label: '텍스트 인코더 로더', pack: 'ComfyUI 기본' },
  { name: 'VAELoader', label: 'VAE 로더', pack: 'ComfyUI 기본' },
  { name: 'ModelSamplingAuraFlow', label: '샘플링 shift', pack: 'ComfyUI 기본' },
  { name: 'LoraLoaderModelOnly', label: 'LoRA 로더', pack: 'ComfyUI 기본' },
  { name: 'TextEncodeQwenImageEditPlus', label: 'Qwen 편집 지시문', pack: 'ComfyUI 최신판(업데이트 필요)' },
  { name: 'FluxKontextImageScale', label: '1MP 맞춤', pack: 'ComfyUI 기본' },
  /* v40.85 — Qwen 그래프도 다운라이트 씨앗 + 최종 조명 보정에 전용 노드를 쓴다 */
  { name: 'OHUDownlight', label: '천장 다운라이트', pack: '전용 노드(ohu_nodes) — PC 키트 1번 파일을 다시 실행' },
  { name: 'OHULightAdjust', label: '조명 보정', pack: '전용 노드(ohu_nodes) — PC 키트 1번 파일을 다시 실행' },
  /* v40.89 — Qwen 그래프도 마지막에 카메라 후처리를 건다 */
  { name: 'OHUCameraFinish', label: '카메라 후처리', pack: '전용 노드(ohu_nodes) — PC 키트 1번 파일을 다시 실행' }
];

function listHas(list, want) { return !!list && list.some(function (v) { return v === want || String(v).split(/[\\/]/).pop() === want; }); }

/*
 * Qwen 엔진이 이 PC 에서 돌 수 있는지 — /object_info 하나로 판단한다.
 *   variant: fp8(24GB 이상용 파일이 있으면) · gguf(12~16GB용 GGUF 와 ComfyUI-GGUF 노드가 있으면) · ''(본체 없음)
 */
export function qwenStatus(info, models) {
  var M = Object.assign({}, QWEN_MODELS, models || {});
  if (!info) return { ready: false, unknown: true, variant: '', nodes: [], models: [], missing: [] };
  var nodes = QWEN_REQUIRED_NODES.map(function (n) { return { name: n.name, label: n.label, pack: n.pack, ok: !!info[n.name] }; });
  var fp8 = listHas(optionsOf(info, 'UNETLoader', 'unet_name'), M.unetFp8);
  var gguf = !!info.UnetLoaderGGUF && listHas(optionsOf(info, 'UnetLoaderGGUF', 'unet_name'), M.unetGguf);
  var rows = [
    { key: 'unet', label: 'Qwen-Image-Edit 2511 본체', file: fp8 ? M.unetFp8 : M.unetGguf, where: fp8 ? 'models/diffusion_models' : 'models/unet (ComfyUI-GGUF)', ok: fp8 || gguf },
    { key: 'textEncoder', label: 'Qwen2.5-VL 텍스트 인코더', file: M.textEncoder, where: 'models/text_encoders', ok: listHas(optionsOf(info, 'CLIPLoader', 'clip_name'), M.textEncoder) },
    { key: 'vae', label: 'Qwen VAE', file: M.vae, where: 'models/vae', ok: listHas(optionsOf(info, 'VAELoader', 'vae_name'), M.vae) },
    { key: 'lightning', label: 'Lightning 4스텝 LoRA', file: M.lightning, where: 'models/loras', ok: listHas(optionsOf(info, 'LoraLoaderModelOnly', 'lora_name'), M.lightning) }
  ];
  var missing = nodes.filter(function (n) { return !n.ok; }).map(function (n) { return n.label + '(' + n.name + ')'; })
    .concat(rows.filter(function (r) { return !r.ok; }).map(function (r) { return r.label + ' — ' + r.file; }));
  return {
    ready: missing.length === 0, unknown: false, variant: fp8 ? 'fp8' : (gguf ? 'gguf' : ''), nodes: nodes, models: rows, missing: missing,
    /* v41.22 — 두 본체가 다 있으면 VRAM 으로 고른다(pickEngine) */
    hasFp8: fp8, hasGguf: gguf,
    /* v41.2 — 울트라 실사 단계(깔려 있는 것만 켠다) */
    stages: ultraStages(info, M)
  };
}

/*
 * v41.2 — 울트라 실사 단계 감지. 각 단계는 노드·모델이 다 있어야 켜진다.
 *   finish 는 전용 노드 OHUCameraFinish(v40.89 카메라 후처리 — 소스 개발본의 OHUPhotoFinish 와 같은 역할).
 *   돌려주는 값: { realLora, zimage, seedvr2, finish, missing: { 단계: [없는 것…] } }
 */
export function ultraStages(info, models) {
  var M = Object.assign({}, QWEN_MODELS, models || {});
  var nodeOk = function (n) { return !!(info && info[n]); };
  var need = {
    realLora: [
      [listHas(optionsOf(info, 'LoraLoaderModelOnly', 'lora_name'), M.realLora), M.realLora]
    ],
    zimage: [
      [nodeOk('ModelPatchLoader'), 'ModelPatchLoader 노드'],
      [nodeOk('QwenImageDiffsynthControlnet'), 'QwenImageDiffsynthControlnet 노드'],
      [nodeOk('Canny'), 'Canny 노드'],
      [nodeOk('ConditioningZeroOut'), 'ConditioningZeroOut 노드'],
      [listHas(optionsOf(info, 'UNETLoader', 'unet_name'), M.zUnet), M.zUnet],
      [listHas(optionsOf(info, 'CLIPLoader', 'clip_name'), M.zClip), M.zClip],
      [listHas(optionsOf(info, 'VAELoader', 'vae_name'), M.zVae), M.zVae],
      [listHas(optionsOf(info, 'ModelPatchLoader', 'name'), M.zControl), M.zControl]
    ],
    seedvr2: [
      [nodeOk('SeedVR2Preprocess') && nodeOk('SeedVR2Conditioning') && nodeOk('SeedVR2PostProcessing'), 'SeedVR2 노드(ComfyUI 최신판)'],
      [nodeOk('VAEEncodeTiled') && nodeOk('VAEDecodeTiled'), '타일 인코드·디코드 노드'],
      [listHas(optionsOf(info, 'UNETLoader', 'unet_name'), M.seedUnet), M.seedUnet],
      [listHas(optionsOf(info, 'VAELoader', 'vae_name'), M.seedVae), M.seedVae]
    ],
    finish: [
      [nodeOk('OHUCameraFinish'), '전용 노드 OHUCameraFinish(키트 1번 파일 다시 실행)']
    ],
    /* v41.12 — 조명 다시 입히기(dx8152 Relight LoRA, Apache-2.0). 파일만 있으면 감지되고,
       실행은 사용자 토글(opt.relight)이 켠 작업에서만 — 2509용 LoRA의 2511 적용은 검증 전이라서다 */
    relight: [
      [listHas(optionsOf(info, 'LoraLoaderModelOnly', 'lora_name'), M.relight), M.relight]
    ],
    lightMigration: [
      [listHas(optionsOf(info, 'LoraLoaderModelOnly', 'lora_name'), M.lightMigration), M.lightMigration]
    ],
    /* v41.22 — 스케치업 선 정리. 없으면 그래프에 넣지 않는다(옛 키트도 렌더는 그대로 된다) */
    lineClean: [
      [nodeOk(LINE_CLEAN_NODE), '전용 노드 OHULineClean(키트 v41.22 · 1번 파일 다시 실행)']
    ],
    refLatent: [
      [nodeOk('ReferenceLatent') && nodeOk('ImageScaleToTotalPixels'), 'ReferenceLatent 노드(ComfyUI 본체 업데이트)']
    ],
    autoLevels: [
      [nodeOk('OHUAutoLevels'), '전용 노드 OHUAutoLevels(키트 v41.23 · 1번 파일 다시 실행)']
    ]
  };
  var out = { missing: {} };
  Object.keys(need).forEach(function (k) {
    var miss = need[k].filter(function (x) { return !x[0]; }).map(function (x) { return x[1]; });
    out[k] = miss.length === 0;
    if (miss.length) out.missing[k] = miss;
  });
  return out;
}

function stageFlags(st) {
  return { realLora: !!(st && st.realLora), zimage: !!(st && st.zimage), seedvr2: !!(st && st.seedvr2), finish: !!(st && st.finish), relight: !!(st && st.relight), lightMigration: !!(st && st.lightMigration),
    /* v41.22 — 선 정리 노드(PC 키트 v41.22 이상) */
    lineClean: !!(st && st.lineClean),
    /* v41.22 — 막 걷기(흑점·백점) 노드 */
    autoLevels: !!(st && st.autoLevels),
    /* v41.25 — 참조 그림 정렬(ComfyUI 기본 노드 ReferenceLatent) */
    refLatent: !!(st && st.refLatent) };
}

/*
 * v41.12 — 프로 단계 감지(SDXL 쪽). 키트 5번 스크립트가 까는 외부 노드팩 3종을 본다.
 *   · da3Model: Depth Anything 3 로더의 실제 선택지에서 Small → Base 순으로 찾은 문자열.
 *     문자열이 PC 마다 다를 수 있어 하드코딩하지 않고 object_info 에서 집어 온다.
 *   · groundingModel/sam2Model: Grounding 팩 로더들의 실제 선택지 문자열.
 *   · colorMatch: KJNodes ColorMatchV2 노드 존재.
 *   · toneMatch: LC123 LCToneMatch 노드 존재. (v41.17)
 * 셋 다 없으면 전부 비어 있는 값을 돌려주고, 기존 경로는 한 글자도 달라지지 않는다.
 */
export function proStages(info) {
  var out = { da3Model: null, groundingModel: null, sam2Model: null, colorMatch: false, toneMatch: false };
  if (!info) return out;
  if (info.DownloadAndLoadDepthAnythingV3Model && info.DepthAnything_V3) {
    var da3Opts = optionsOf(info, 'DownloadAndLoadDepthAnythingV3Model', 'model') || [];
    out.da3Model = da3Opts.filter(function (x) { return /da3[-_ ]?small/i.test(String(x)); })[0]
      || da3Opts.filter(function (x) { return /da3[-_ ]?base/i.test(String(x)); })[0] || null;
  }
  if (info.GroundingModelLoader && info.GroundingDetector && info.DownLoadSAM2Model && info.Sam2Segment) {
    var gOpts = optionsOf(info, 'GroundingModelLoader', 'model') || [];
    out.groundingModel = gOpts.filter(function (x) { return /groundingdino.*swint/i.test(String(x)); })[0]
      || gOpts.filter(function (x) { return /florence-2.*base/i.test(String(x)); })[0] || null;
    var sOpts = optionsOf(info, 'DownLoadSAM2Model', 'model') || [];
    out.sam2Model = sOpts.filter(function (x) { return /sam2\.1_hiera_base_plus/i.test(String(x)); })[0]
      || sOpts.filter(function (x) { return /sam2\.1_hiera_large/i.test(String(x)); })[0] || null;
    if (!out.groundingModel || !out.sam2Model) { out.groundingModel = null; out.sam2Model = null; }
  }
  out.colorMatch = !!info.ColorMatchV2;
  out.toneMatch = !!info.LCToneMatch;
  return out;
}

export const PRO_NODE_CANDIDATES = ['DownloadAndLoadDepthAnythingV3Model', 'DepthAnything_V3', 'GroundingModelLoader', 'GroundingDetector', 'DownLoadSAM2Model', 'Sam2Segment', 'ColorMatchV2', 'LCToneMatch'];

/** 제출 전에 프로 단계 노드 정의만 가볍게 찔러 본다. 실패하면 빈 감지(→ 기존 경로). */
export async function probePro(url, timeoutMs) {
  var info = {};
  for (var i = 0; i < PRO_NODE_CANDIDATES.length; i++) {
    var r = await getJson(url + '/object_info/' + encodeURIComponent(PRO_NODE_CANDIDATES[i]), timeoutMs || 6000);
    if (r.ok && r.data && r.data[PRO_NODE_CANDIDATES[i]]) info[PRO_NODE_CANDIDATES[i]] = r.data[PRO_NODE_CANDIDATES[i]];
  }
  return proStages(info);
}

/* ============================================================ 주소 · 크기 */

/* 저장·호출에 쓰는 주소 모양을 하나로 만든다. http(s) 가 아니면 빈 값 → 화면에서 거부한다.
   PC 키트의 문지기(ohu_guard.py) 주소(`https://xxxx.trycloudflare.com/k/<비밀키>`)도 그대로 통과한다 —
   경로를 자르지 않고 끝 슬래시만 지운다. 뒤에 `/system_stats` 처럼 경로가 붙고, 문지기가 `/k/<키>` 를 떼고
   ComfyUI 로 넘긴다. */
export function normalizeUrl(u) {
  var s = String(u == null ? '' : u).trim();
  if (!s) return '';
  if (!/^https?:\/\//i.test(s)) s = 'https://' + s.replace(/^\/+/, '');
  var m = s.match(/^(https?):\/\/([^/\s?#]+)([^\s?#]*)/i);
  if (!m) return '';
  var host = m[2].toLowerCase();
  if (!/^[a-z0-9.-]+(:\d{2,5})?$/.test(host)) return '';
  var path = String(m[3] || '').replace(/\/+$/, '');
  return m[1].toLowerCase() + '://' + host + path;
}

/* 문지기 주소인지 — `/k/<키>` 가 붙어 있으면 화면에서 그 사실을 알려 준다(키는 화면에 다시 쓰지 않는다). */
export function guardKeyOf(u) {
  var base = normalizeUrl(u);
  var m = base.match(/\/k\/([A-Za-z0-9_-]{6,})$/);
  return m ? m[1] : '';
}

export function presetOf(quality) {
  return QUALITY_PRESETS[String(quality || 'medium')] || QUALITY_PRESETS.medium;
}

function snap64(n) {
  var v = Math.round(Number(n) / 64) * 64;
  return Math.max(512, Math.min(2048, v));
}

function snap8(n) {
  var v = Math.round(Number(n) / 8) * 8;
  return Math.max(64, v);
}

/*
 * 원본 비율을 유지한 채 총 픽셀을 megapixels 로 맞춘다 — ComfyUI `ImageScaleToTotalPixels` 와 같은 규칙.
 * 실제 픽셀은 ComfyUI 가 정한다. 여기 값은 화면·기록에 보여 줄 예상 크기다.
 */
export function estimatePixels(w, h, megapixels) {
  var W = Number(w) || 0;
  var H = Number(h) || 0;
  var mp = Number(megapixels) || 1;
  if (!W || !H) { W = 1024; H = 768; }
  var k = Math.sqrt((mp * 1e6) / (W * H));
  return { width: snap8(W * k), height: snap8(H * k) };
}

/*
 * 원본 사진 비율을 지키면서 SDXL 이 다룰 수 있는 크기로 맞춘다.
 *   긴 변 = 프리셋 base, 짧은 변은 비율대로. 64의 배수(VAE 8배 · SDXL 타일 64).
 */
export function fitSize(w, h, base) {
  var b = Number(base) || 1024;
  var W = Number(w) || 0;
  var H = Number(h) || 0;
  if (!W || !H) return { width: snap64(b), height: snap64(b * 2 / 3) };
  if (W >= H) {
    return { width: snap64(b), height: snap64(b * H / W) };
  }
  return { width: snap64(b * W / H), height: snap64(b) };
}

/* ============================================================ 프롬프트 */

const LIGHT_EN = [
  [/자연광|밝고\s*따뜻/, 'warm natural daylight coming through the window, soft shadows'],
  [/간접|차분|부드러/, 'soft diffused indirect lighting, calm and even illumination'],
  [/주광색|깨끗|밝고\s*하얀/, 'bright clean daylight-white lighting'],
  [/해\s*질|저녁|노을/, 'warm golden-hour evening light'],
  [/그대로|유지/, 'keep the original lighting direction and color temperature']
];

function lightPhrase(text) {
  var s = String(text || '');
  for (var i = 0; i < LIGHT_EN.length; i++) if (LIGHT_EN[i][0].test(s)) return LIGHT_EN[i][1];
  return s ? s.slice(0, 120) : '';
}

/* 마감재 목록 → 프롬프트 한 줄. surface(어느 면) + 브랜드·품명·색 + (v40.87) 글자에 있는 질감 단서. */
export function materialPhrase(materials) {
  var rows = [];
  (materials || []).forEach(function (m) {
    if (!m) return;
    var title = String(m.brand || '').trim() + (m.name || m.model ? ' ' + String(m.name || m.model).trim() : '');
    var bits = [title.trim(), String(m.color || '').trim(), String(m.spec || '').trim()].filter(Boolean);
    var tex = [texturePhraseEn(m), roughnessPhraseEn(m)].filter(Boolean).join(', ');
    if (tex) bits.push(tex);
    if (!bits.length) return;
    var surface = String(m.surface || '').trim();
    rows.push((surface ? surface + ': ' : '') + bits.join(', '));
  });
  return rows;
}

/* v3 기본문 — 대표님이 주신 v3 파일(lib/comfy-workflow.js)의 BASE_POSITIVE 와 같은 문장이다.
   (v3 생성기가 프롬프트를 직접 조립하므로, 화면·기록에 보여 줄 때 쓰는 사본이다.) */
export const BASE_POSITIVE = 'professional architectural interior photography, RAW photo, photorealistic, finished Korean apartment interior after remodeling, soft natural daylight through windows, realistic global illumination, soft shadows, physically accurate reflections, real material textures with fine surface detail, subtle imperfections, high dynamic range, shot on Canon EOS R5, 24mm tilt-shift lens, f/8, sharp focus, ultra detailed, magazine quality';

export const BASE_NEGATIVE = '3d render, cgi, sketchup, cartoon, illustration, painting, drawing, flat shading, flat colors, plastic texture, black outlines, smooth untextured surfaces, blurry, lowres, noise, jpeg artifacts, distorted lines, warped perspective, bent walls, curved straight lines, deformed furniture, extra furniture, changed layout, duplicate fixtures, extra sink, missing objects, arrows, dimension lines, annotation text, oversaturated, watermark, text, logo, people';

/* 앱의 자재 분류(영문 키) → v3 영역.
   v3 의 classifyMaterial 은 이름·분류 글자의 한국어 낱말로 판별한다 — 앱은 분류를 영문 키로 들고 있어
   (`countertop` · `flooring` · `furniture_film` …) 그대로는 바닥·벽이 잡히지 않는다.
   앱이 아는 분류만 여기서 정확히 잇고, 애매한 것(타일·몰딩·유리 등)은 비워 두어 v3 가 이름으로 판별하게 한다. */
const APP_REGION = {
  wallpaper: 'wall', paint: 'wall', wall_finish: 'wall', wallpanel: 'wall',
  flooring: 'floor', floor_finish: 'floor', carpet: 'floor',
  furniture: 'cabinet', furniture_film: 'cabinet', furniture_door: 'cabinet', cabinet: 'cabinet', builtin: 'cabinet', sink: 'cabinet',
  countertop: 'counter', counter: 'counter',
  ceiling: 'ceiling', ceiling_finish: 'ceiling',
  door: 'door', door_frame: 'door',
  curtain: 'curtain', blind: 'curtain', blinds: 'curtain'
};

/** 앱 자재 하나의 영역 — 앱 분류 키 → (없으면) v3 판별. 모르면 null(전체에 약하게). */
export function regionOfMaterial(m) {
  var x = m || {};
  if (x.region && REGIONS[x.region]) return x.region;
  var key = String(x.categoryKey || x.category || x.categoryLabel || '').toLowerCase().replace(/[\s_-]/g, '');
  if (APP_REGION[key]) return APP_REGION[key];
  var byName = classifyMaterial({ category: x.categoryLabel || x.category, name: x.name || x.model, place: x.label });
  return byName || null;
}

/* 앱의 자재 목록 → v3 자재 목록. 사진이 있는 것만, 최대 6개.
   `place` 에는 앱이 쓰는 자리 이름(예: `주방 벽 타일`, `가구 필름`)을 넣는다 — v3 가 그것으로 영역을 판별한다. */
export function materialsForWorkflow(list, fallbackName) {
  var src = Array.isArray(list) ? list : [];
  var out = [];
  src.forEach(function (m) {
    if (!m) return;
    var image = String(m.image || m.title || m.name || '').trim();
    if (!image) return;
    var title = String(m.title || [m.brand, m.name || m.model].filter(Boolean).join(' ') || m.label || '').trim();
    out.push({
      image: image,
      name: title.slice(0, 120),
      category: String(m.categoryLabel || m.category || '').trim().slice(0, 60),
      place: String(m.label || '').trim().slice(0, 60),
      /* v40.87 — 글자에서 뽑은 질감(무광·폴리싱·결 방향). 없으면 빈 값 */
      texture: texturePhraseKo(m),
      region: m.region && REGIONS[m.region] ? m.region : undefined
    });
  });
  if (!out.length && fallbackName) out.push({ image: String(fallbackName) });
  return out.slice(0, 6);
}

/*
 * ComfyUI v3 워크플로우를 만든다. 그래프는 `comfy-workflow.js`(대표님 v3 파일)가 그대로 만들고,
 * 이 함수는 앱의 화질 키·모드·자재 목록·작업 지시를 v3 입력으로 옮기고 화면에 보여 줄 값을 덧붙인다.
 *
 *   source      공간 사진 파일명(업로드 결과 name)
 *   quality     medium | high | xhigh   (→ v3 basic | high | ultra)
 *   mode        structure(구조 우선, 기본) | photo(실사 우선)
 *   materials   [{ image, name, category, region, weight }]
 *   size        원본 크기(초고화질 최종 3072px 계산용)
 *   fields      작업 지시(space·materials·targets·keepOut·lighting·extra) — v3 프롬프트에 얹는다
 */
/* v41.22 — 선 정리를 켤지. 호출부가 lineClean 을 직접 주거나, pickEngine 이 돌려준 stages.lineClean 을 넘긴다.
   PC 에 노드가 있는지 모르면 끈다 — 없는 노드를 넣으면 /prompt 가 거절하기 때문이다. */
export function lineCleanWanted(opt) {
  var o = opt || {};
  if (o.lineClean === false) return false;
  if (o.lineClean === true) return true;
  return !!(o.stages && o.stages.lineClean);
}

export function buildWorkflow(o) {
  var opt = o || {};
  var preset = presetOf(opt.quality);
  var models = Object.assign({}, COMFY_MODELS, opt.models || {});
  var seed = Number.isFinite(Number(opt.seed)) ? Math.abs(Math.floor(Number(opt.seed))) : Math.floor(Math.random() * 2147483000);
  var mode = MODES[opt.mode] ? String(opt.mode) : DEFAULT_MODE;
  var f = opt.fields || {};

  /* v3 프롬프트에 얹을 앱 쪽 지시 — 조명은 영어 문장으로, 나머지는 원문 그대로(짧게). */
  var extraBits = [];
  if (f.space) extraBits.push('space: ' + String(f.space).slice(0, 40));
  if (f.targets) extraBits.push('change only — ' + String(f.targets).slice(0, 240));
  if (f.extra) extraBits.push(String(f.extra).slice(0, 400));
  var extra = opt.extra != null ? String(opt.extra) : extraBits.join(', ');
  var lighting = opt.lighting != null ? String(opt.lighting) : lightPhrase(f.lighting);
  var remove = opt.remove != null ? String(opt.remove) : String(f.keepOut || '').slice(0, 200);
  /* v40.83 — 공간 사진 자동 인식 결과(남길 물체 · 지울 도면 표시) */
  var hints = opt.sceneHints || {};
  if (hints.extra) extra = [extra, String(hints.extra).slice(0, 400)].filter(Boolean).join(', ');
  if (hints.remove) remove = [remove, String(hints.remove).slice(0, 200)].filter(Boolean).join(', ');

  var mats = materialsForWorkflow(opt.materials, opt.materialName);
  /* v40.88 — 카메라 추정이 있으면 각도·pitch 를 먼저 보정한다 */
  var corr = correctViewLight(opt);
  var vl = normalizeViewLight(Object.assign({}, opt, { viewAngle: corr.viewAngle, pitchDeg: corr.pitchDeg != null ? corr.pitchDeg : opt.pitchDeg }));
  var built = buildOhuWorkflow({
    source: String(opt.sourceName || 'ohau-source.png'),
    quality: preset.v3,
    mode: mode,
    /* v40.85 — 다른 각도로 보기 · 조명색/밝기 · 천장 다운라이트 (v40.87 — 반경 포함 · v40.89 — 카메라 후처리) */
    viewAngle: vl.viewAngle, lightTempK: vl.lightTempK, lightBrightness: vl.lightBrightness, downlight: vl.downlight,
    downlightRadius: vl.downlightRadius,
    cameraFinish: vl.cameraFinish, cameraFinishLevel: vl.cameraFinishLevel,
    /* v41.1 — 구조 부스트(자동 재시도 전용) · 합성 검사 */
    cnScale: opt.structureBoost ? CN_BOOST_SCALE : 1,
    compositeGuard: opt.compositeGuard !== false,
    /* v40.88 — 영역 마스크 소스(SAM 우선 · OneFormer 폴백) · 카메라 pitch 보정 */
    /* v41.12 — 마스크 소스 grounded(텍스트 검출+SAM2) · DA3 깊이 · 원본 톤 맞춤 */
    maskSource: opt.maskSource === 'sam' ? 'sam' : opt.maskSource === 'grounded' ? 'grounded' : 'oneformer',
    depthV3Model: opt.depthV3Model ? String(opt.depthV3Model) : null,
    groundingModel: opt.groundingModel ? String(opt.groundingModel) : null,
    sam2Model: opt.sam2Model ? String(opt.sam2Model) : null,
    colorMatch: opt.colorMatch === true,
    /* v41.17 — 원본 톤 맞춤(LC Tone Match, MIT) */
    toneMatch: opt.toneMatch === true,
    pitchDeg: corr.pitchDeg != null ? corr.pitchDeg : opt.pitchDeg,
    materials: mats,
    size: { width: Number(opt.srcWidth) || 0, height: Number(opt.srcHeight) || 0 },
    lighting: lighting,
    extra: extra,
    remove: remove,
    seed: seed,
    /* v40.82 — 영역별 다시 그리기. 비워 두면 v4 기본(기본 화질 끔 · 고화질·초고화질 켬). */
    inpaint: typeof opt.inpaint === 'boolean' ? opt.inpaint : undefined,
    prefix: 'OHU_render' + (opt.tag ? '_' + String(opt.tag) : '')
  });
  /* v41.22 — 스케치업 선 정리(원본 LoadImage 바로 뒤) */
  var sketch = applySketchCleanup(built.prompt, String(opt.sourceName || 'ohau-source.png'), { lineClean: lineCleanWanted(opt), engine: 'sdxl' });
  built.prompt = sketch.workflow;
  built.info = Object.assign({}, built.info, { lineClean: sketch.info.lineClean });
  var inpainted = (built.info && built.info.inpainted) || [];

  /* 화면·기록에 보여 줄 예상 크기 — 실제 픽셀은 ComfyUI 가 정한다. */
  var base = estimatePixels(opt.srcWidth, opt.srcHeight, preset.megapixels);
  var longBase = Math.max(base.width, base.height);
  var ratio = longBase / Math.max(1, Math.min(base.width, base.height));
  /* (초고화질 최종 크기는 긴 변 3072px — v3 그래프가 마지막에 맞춘다) */
  var stageLong = snap8(longBase * preset.hiresScale);
  var outLong = preset.finalLongSide ? Math.min(snap8(stageLong * 4), preset.finalLongSide) : stageLong;
  var landscape = base.width >= base.height;
  var output = landscape
    ? { width: outLong, height: snap8(outLong / ratio) }
    : { width: snap8(outLong / ratio), height: outLong };
  var size = base;

  var pipeline = ['1MP ' + base.width + '×' + base.height];
  if (built.info.lineClean) pipeline.unshift('선 정리');
  /* v41.12 — 프로 단계 적용 표시 */
  if (built.info.depthV3) pipeline.push('깊이 DA3');
  if (built.info.maskSource === 'grounded') pipeline.push('영역 검출+SAM2');
  if (built.info.colorMatch) pipeline.push('원본 톤 맞춤');
  if (built.info.toneMatch) pipeline.push('원본 톤 맞춤(LC)');
  if (inpainted.length) pipeline.push('inpaint ' + inpainted.join('·'));
  pipeline.push('detail ' + stageLong + 'px');
  /* v40.89 — 3차 미세 디테일 · 카메라 후처리 */
  if (built.info.detailPass) pipeline.push('미세 디테일(3차) ' + built.info.detailSteps + '스텝');
  if (vl.cameraFinish) pipeline.push('카메라 후처리 ' + ((CAMERA_FINISH_LEVELS[vl.cameraFinishLevel] || {}).label || '약하게'));
  if (preset.finalLongSide) pipeline.push('final ' + outLong + 'px · tile');

  var counts = {};
  Object.keys(built.prompt).forEach(function (k) {
    var t = built.prompt[k].class_type;
    counts[t] = (counts[t] || 0) + 1;
  });

  return {
    engine: 'sdxl',
    engineLabel: ENGINE_LABELS.sdxl,
    workflow: built.prompt,
    info: built.info,
    materials: built.info.materials,
    inpainted: inpainted,
    mode: mode,
    modeLabel: MODE_LABELS[mode],
    viewAngle: vl.viewAngle, viewLabel: vl.view.label,
    lightTempK: vl.lightTempK, lightBrightness: vl.lightBrightness, downlight: vl.downlight,
    downlightRadius: vl.downlightRadius,
    /* v40.89 — 카메라 후처리 · 3차 미세 디테일 적용 여부 */
    cameraFinish: vl.cameraFinish, cameraFinishLevel: vl.cameraFinishLevel,
    detailPass: !!built.info.detailPass,
    /* v41.1 — 구조 부스트 · 합성 검사 적용 여부 */
    structureBoost: !!opt.structureBoost,
    compositeGuard: built.info.compositeGuard !== false,
    /* v41.0 — A~E 단계 구성 */
    stages: built.info.stages || [],
    maskSource: built.info.maskSource || 'oneformer',
    /* v41.12 — DA3 깊이 · 원본 톤 맞춤 적용 여부 */
    depthV3: !!built.info.depthV3,
    colorMatch: !!built.info.colorMatch,
    /* v41.17 — 원본 톤 맞춤(LC Tone Match) 적용 여부 */
    toneMatch: !!built.info.toneMatch,
    /* v41.22 — 스케치업 선 정리 적용 여부 */
    lineClean: !!built.info.lineClean,
    cameraNote: corr.cameraNote || '',
    size: size,
    output: output,
    seed: seed,
    models: models,
    pipeline: pipeline,
    counts: counts,
    preset: {
      key: preset.key, label: preset.label, v3: preset.v3,
      steps: WORKFLOW_QUALITY[preset.v3].steps, cfg: 4.5,
      hires: true, upscale: true, tile: true, final: !!preset.finalLongSide,
      sampler: 'dpmpp_2m_sde', note: preset.note
    },
    nodesUsed: Object.keys(built.prompt).map(function (k) { return built.prompt[k].class_type; })
      .filter(function (v, i, a) { return a.indexOf(v) === i; })
  };
}

/*
 * v40.83 — 엔진에 맞는 워크플로우. engine: 'qwen' | 'sdxl'(기본). 돌려주는 모양은 buildWorkflow 와 같다.
 *   qwen 은 장면 분석(scene)을 지시문에 그대로 쓰고, variant(gguf·fp8)로 본체 로더를 고른다.
 */
export function buildEngineWorkflow(o) {
  var opt = o || {};
  if (opt.engine !== 'qwen') return buildWorkflow(opt);
  var preset = presetOf(opt.quality);
  var q = QWEN_QUALITY[preset.key] || QWEN_QUALITY.high;
  var seed = Number.isFinite(Number(opt.seed)) ? Math.abs(Math.floor(Number(opt.seed))) : Math.floor(Math.random() * 2147483000);
  var f = opt.fields || {};
  var extraBits = [];
  if (f.targets) extraBits.push('Change only: ' + String(f.targets).slice(0, 240));
  if (f.extra) extraBits.push(String(f.extra).slice(0, 400));
  var mats = materialsForWorkflow(opt.materials, opt.materialName);
  /* v40.88 — 카메라 보정(SDXL 과 같은 규칙) */
  var corr = correctViewLight(opt);
  var vl = normalizeViewLight(Object.assign({}, opt, { viewAngle: corr.viewAngle, pitchDeg: corr.pitchDeg != null ? corr.pitchDeg : opt.pitchDeg }));
  var built = buildQwenWorkflow({
    source: String(opt.sourceName || 'ohau-source.png'),
    quality: preset.key, variant: opt.variant, materials: mats, scene: opt.scene || null,
    /* v40.85 — 각도·조명 지시와 최종 보정에 같은 값을 쓴다 (v40.87 — 반경 포함 · v40.89 — 카메라 후처리) */
    viewAngle: vl.viewAngle, lightTempK: vl.lightTempK, lightBrightness: vl.lightBrightness, downlight: vl.downlight,
    downlightRadius: vl.downlightRadius,
    cameraFinish: vl.cameraFinish, cameraFinishLevel: vl.cameraFinishLevel,
    pitchDeg: corr.pitchDeg != null ? corr.pitchDeg : opt.pitchDeg,
    size: { width: Number(opt.srcWidth) || 0, height: Number(opt.srcHeight) || 0 },
    lighting: lightPhrase(f.lighting), extra: extraBits.join('. '), remove: String(f.keepOut || '').slice(0, 200),
    seed: seed, models: opt.qwenModels, stages: opt.stages || null,
    /* v41.12 — 조명 다시 입히기 토글(작업에 저장된 값 · 기본 끔) */
    relight: opt.relight === true,
    /* v41.17 — 원본 톤 맞춤(LC Tone Match) 토글 */
    toneMatch: opt.toneMatch === true,
    /* v41.22 — 스케치업 선 정리(생성기가 원본 바로 뒤에 넣는다) · Z-Image 질감 세기 */
    lineClean: lineCleanWanted(opt),
    lineCleanMode: opt.lineCleanMode,
    zDenoise: opt.zDenoise,
    /* v41.22 — 분위기 참조 사진(ComfyUI 에 올린 파일명). 비우면 종전 동작 */
    styleRef: opt.styleRef ? String(opt.styleRef) : '',
    prefix: 'OHU_render_qwen' + (opt.tag ? '_' + String(opt.tag) : '')
  });
  /* v41.22 — 지시문 보정은 comfy-qwen.js(SKETCH_SENTENCE)가 직접 하므로 여기서는 노드 유무만 맞춘다(중복 삽입 없음) */
  var sketch = applySketchCleanup(built.prompt, String(opt.sourceName || 'ohau-source.png'), { lineClean: lineCleanWanted(opt), engine: 'qwen', qwenPrompt: false });
  built.prompt = sketch.workflow;
  built.info = Object.assign({}, built.info, { lineClean: !!(built.info.lineClean || sketch.info.lineClean), sketchPrompt: true });
  var base = estimatePixels(opt.srcWidth, opt.srcHeight, 1.0);
  var ratio = Math.max(base.width, base.height) / Math.max(1, Math.min(base.width, base.height));
  var outLong = q.finalLongSide ? q.finalLongSide : snap8(Math.max(base.width, base.height) * built.info.scale);
  var output = base.width >= base.height ? { width: outLong, height: snap8(outLong / ratio) } : { width: snap8(outLong / ratio), height: outLong };
  var counts = {};
  Object.keys(built.prompt).forEach(function (k) { var t = built.prompt[k].class_type; counts[t] = (counts[t] || 0) + 1; });
  var pipeline = ['Qwen ' + (built.info.variant === 'fp8' ? 'FP8' : 'GGUF') + ' 1MP', built.info.passes + '패스' + (q.fast ? ' · Lightning 4스텝' : ' · 20스텝')];
  if (built.info.lineClean) pipeline.unshift('선 정리');
  if (built.info.styleRef) pipeline.push('분위기 참조 사진');
  /* v41.2 — 울트라 실사 단계(들어간 것만, 순서대로) */
  var ustg = built.info.ultraStages || [];
  if (ustg.indexOf('realLora') >= 0) pipeline.push('① 실사 LoRA');
  if (ustg.indexOf('zimage') >= 0) pipeline.push('② Z-Image 사진 질감');
  if (ustg.indexOf('relight') >= 0) pipeline.push('⑤ 조명 다시 입히기');
  if (built.info.scale > 1.001) pipeline.push((ustg.indexOf('seedvr2') >= 0 ? '③ SeedVR2 ' : 'upscale ') + outLong + 'px');
  /* v40.89 — 카메라 후처리(Qwen 은 디테일 패스 없음) */
  if (vl.cameraFinish) pipeline.push('카메라 후처리 ' + ((CAMERA_FINISH_LEVELS[vl.cameraFinishLevel] || {}).label || '약하게'));
  /* v41.17 — 원본 톤 맞춤(LC Tone Match) */
  if (built.info.toneMatch) pipeline.push('원본 톤 맞춤(LC)');
  /* v41.22 — 막 걷기는 저장 바로 앞(맨 끝) */
  if (ustg.indexOf('autoLevels') >= 0) pipeline.push('막 걷기');
  return {
    engine: 'qwen',
    engineLabel: ENGINE_LABELS.qwen,
    workflow: built.prompt,
    info: built.info,
    materials: built.info.materials,
    inpainted: [],
    mode: 'photo',
    modeLabel: MODE_LABELS.photo,
    viewAngle: vl.viewAngle, viewLabel: vl.view.label,
    lightTempK: vl.lightTempK, lightBrightness: vl.lightBrightness, downlight: vl.downlight,
    downlightRadius: vl.downlightRadius,
    /* v40.89 — 카메라 후처리(Qwen 은 디테일 패스 없음) */
    cameraFinish: vl.cameraFinish, cameraFinishLevel: vl.cameraFinishLevel,
    detailPass: false,
    /* v41.1 — Qwen 은 ControlNet 이 없어 구조 부스트·합성 검사가 없다(경고만 기록) */
    structureBoost: false,
    compositeGuard: false,
    /* v41.0 — A~E 단계 구성 */
    stages: built.info.stages || [],
    /* v41.2 — 실제로 들어간 울트라 실사 단계와 표시 이름 */
    ultraStages: ustg,
    ultraStageLabels: ustg.map(function (k) { return ULTRA_STAGES[k] || k; }),
    /* v41.17 — 원본 톤 맞춤(LC Tone Match) 적용 여부 */
    toneMatch: !!built.info.toneMatch,
    /* v41.22 — 스케치업 선 정리 · 지시문 보정 적용 여부 */
    lineClean: !!built.info.lineClean,
    sketchPrompt: !!built.info.sketchPrompt,
    styleRef: !!built.info.styleRef,
    maskSource: 'oneformer',
    cameraNote: corr.cameraNote || '',
    size: base,
    output: output,
    seed: seed,
    models: Object.assign({}, QWEN_MODELS, opt.qwenModels || {}),
    pipeline: pipeline,
    counts: counts,
    preset: {
      key: preset.key, label: preset.label, v3: '', steps: q.steps, cfg: q.cfg,
      hires: false, upscale: built.info.scale > 1.001, tile: false, final: !!q.finalLongSide,
      sampler: 'euler', note: 'Qwen-Image-Edit 2511 · ' + built.info.passes + '패스'
    },
    nodesUsed: Object.keys(built.prompt).map(function (k) { return built.prompt[k].class_type; })
      .filter(function (v, i, a) { return a.indexOf(v) === i; })
  };
}

/*
 * ComfyUI(SDXL) 용 긍정·부정 프롬프트 — v3 생성기가 조립한 문장을 그대로 돌려준다.
 * (자재가 `floor: 오크 강마루` 처럼 영역과 함께 한 문장으로 들어간다.)
 */
export function buildComfyPrompt(job, materials) {
  var f = (job && job.fields) || {};
  var b = buildWorkflow({
    sourceName: 'prompt-preview.png', quality: 'high', mode: (job && job.mode) || DEFAULT_MODE,
    fields: f, materials: (materials || []).map(function (m) { return Object.assign({ image: 'm.png' }, m); }),
    seed: 1
  });
  return {
    positive: b.info.positive,
    negative: b.info.negative,
    materialCount: (materials || []).filter(function (m) { return m && (m.brand || m.name || m.model); }).length
  };
}

/* ============================================================ v41.22 — 분위기 참조 사진 */

/*
 * 공간 종류별 참조 사진 고르기. refs 는 설정에 저장된 { bedroom, bathroom, kitchen, living, default } —
 * 각 값은 이미지(base64·URL 등 앱이 가진 형태 그대로). 공간 이름(scene.space · fields.space · 공간 라벨)에서
 * 낱말로 종류를 정하고, 그 칸이 비어 있으면 default 를 쓴다. 아무것도 없으면 null(→ 참조 없이 종전 렌더).
 */
export const STYLE_REF_KINDS = [
  { key: 'bathroom', label: '욕실', re: /욕실|화장실|bath|toilet|파우더/i },
  { key: 'kitchen', label: '주방', re: /주방|부엌|키친|kitchen|다이닝|식당/i },
  { key: 'bedroom', label: '침실', re: /침실|안방|작은방|아이방|자녀방|드레스룸|bed|방\s*$/i },
  { key: 'living', label: '거실', re: /거실|living|현관|복도/i }
];

export function styleRefKind(spaceText) {
  var t = String(spaceText || '');
  for (var i = 0; i < STYLE_REF_KINDS.length; i++) if (STYLE_REF_KINDS[i].re.test(t)) return STYLE_REF_KINDS[i].key;
  return 'default';
}

export function pickStyleRef(spaceText, refs) {
  var r = refs && typeof refs === 'object' ? refs : {};
  var kind = styleRefKind(spaceText);
  var v = r[kind] || r.default || null;
  if (!v) return null;
  return { kind: r[kind] ? kind : 'default', image: v, uploadName: 'ohau-style-' + (r[kind] ? kind : 'default') + '.jpg' };
}

/*
 * v41.22 — 렌더 직전에 한 번 부르면 끝. 사진은 설정에 한 번만 등록해 두면 된다.
 *   · 공간 종류는 자동 인식(scene.space) → 없으면 작업의 공간 이름 → 그래도 없으면 기본 사진.
 *   · 등록 사진이 한 장(default)뿐이어도 모든 공간에 쓴다.
 *   · 같은 사진은 PC(ComfyUI)에 다시 올리지 않는다 — 내용 해시를 파일명에 넣어 한 번 올린 뒤 재사용.
 *   · 실패해도 렌더를 막지 않는다 — null 을 돌려주면 참조 없이 종전대로 그린다.
 * refs 값: base64 문자열 또는 data URL(data:image/jpeg;base64,...)
 */
var styleRefUploaded = {};

function styleHash(b64) {
  var h = 2166136261 >>> 0;
  var s = String(b64 || '');
  var step = Math.max(1, Math.floor(s.length / 4096));
  for (var i = 0; i < s.length; i += step) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return (h >>> 0).toString(16) + s.length.toString(16);
}

export async function prepareStyleRef(o) {
  var x = o || {};
  try {
    var host = normalizeUrl(x.base);
    if (!host) return null;
    var space = (x.scene && x.scene.space) || (x.fields && x.fields.space) || x.spaceLabel || '';
    var pick = pickStyleRef(space, x.refs);
    if (!pick) return null;
    var raw = String(pick.image || '');
    var m = raw.match(/^data:(image\/[a-z+.-]+);base64,(.*)$/i);
    var mime = m ? m[1] : 'image/jpeg';
    var b64 = m ? m[2] : raw;
    if (!b64) return null;
    var name = 'ohau-style-' + pick.kind + '-' + styleHash(b64) + (/png/i.test(mime) ? '.png' : '.jpg');
    var key = host + '|' + name;
    if (styleRefUploaded[key]) return { styleRef: styleRefUploaded[key], kind: pick.kind, cached: true };
    var up = await uploadImage(host, name, b64, mime, x.timeoutMs || 20000);
    if (!up || !up.ok) return null;
    styleRefUploaded[key] = up.name;
    return { styleRef: up.name, kind: pick.kind, cached: false };
  } catch (e) {
    return null;
  }
}

/*
 * v41.25 — PC 에 놓아 둔 참조 사진 찾기. 설정 화면 없이 한 번만 넣어 두면 된다:
 *   ComfyUI\input\ohau-style-default.jpg  (모든 공간 공통 — 이것 하나면 충분)
 *   ohau-style-bedroom.jpg · ohau-style-bathroom.jpg · ohau-style-kitchen.jpg · ohau-style-living.jpg (선택)
 * 공간 자동 인식 결과로 맞는 파일을 먼저 찾고, 없으면 default. .jpg · .jpeg · .png · .webp 모두 받는다.
 * /view 로 실제 있는지 확인만 하고 파일명을 돌려준다(올리기 없음). 못 찾으면 null — 렌더는 종전대로.
 */
export async function findPcStyleRef(base, spaceText, timeoutMs) {
  var host = normalizeUrl(base);
  if (!host) return null;
  var kind = styleRefKind(spaceText);
  var kinds = kind === 'default' ? ['default'] : [kind, 'default'];
  var exts = ['jpg', 'jpeg', 'png', 'webp'];
  for (var i = 0; i < kinds.length; i++) {
    for (var j = 0; j < exts.length; j++) {
      var name = 'ohau-style-' + kinds[i] + '.' + exts[j];
      var ac = abortAfter(timeoutMs || 6000);
      try {
        var res = await fetch(host + '/view?filename=' + encodeURIComponent(name) + '&type=input&subfolder=', { signal: ac.signal });
        var ok = res.ok && /^image\//.test(String(res.headers.get('content-type') || ''));
        try { if (res.body && res.body.cancel) await res.body.cancel(); } catch (e) { /* 무시 */ }
        if (ok) return { styleRef: name, kind: kinds[i] };
      } catch (e) {
        /* 못 닿으면 다음 후보 */
      } finally {
        ac.done();
      }
    }
  }
  return null;
}

/* ============================================================ HTTP */

function abortAfter(ms) {
  var ctl = new AbortController();
  var timer = setTimeout(function () { try { ctl.abort(); } catch (e) {} }, Math.max(1000, Math.round(ms || 12000)));
  return { signal: ctl.signal, done: function () { clearTimeout(timer); } };
}

function fail(code, message, extra) {
  return Object.assign({ ok: false, code: code, message: String(message || '').slice(0, 300) }, extra || {});
}

async function getJson(url, timeoutMs) {
  var ac = abortAfter(timeoutMs);
  var t0 = Date.now();
  try {
    var res = await fetch(url, { signal: ac.signal, headers: { Accept: 'application/json' } });
    var text = await res.text();
    var data = null;
    try { data = JSON.parse(text); } catch (e) { data = null; }
    if (!res.ok) return fail('COMFY_HTTP_' + res.status, 'ComfyUI 응답 오류 (' + res.status + ') — 주소와 포트를 확인해 주세요.', { status: res.status, ms: Date.now() - t0 });
    if (!data) return fail('COMFY_BAD_JSON', 'ComfyUI 가 JSON 이 아닌 응답을 보냈습니다. 주소가 ComfyUI 서버가 맞는지 확인해 주세요.', { status: res.status, ms: Date.now() - t0 });
    return { ok: true, data: data, ms: Date.now() - t0 };
  } catch (e) {
    var aborted = e && e.name === 'AbortError';
    return fail(aborted ? 'COMFY_TIMEOUT' : 'COMFY_OFFLINE', aborted
      ? 'ComfyUI 응답이 없습니다(시간 초과). PC 의 ComfyUI 창이 켜져 있는지 확인해 주세요.'
      : 'ComfyUI 에 닿지 못했습니다 — 주소가 맞는지, PC 에서 2_start_OHU_comfyui.bat 창이 켜져 있는지 확인해 주세요.',
    { ms: Date.now() - t0, detail: String((e && e.message) || e).slice(0, 200) });
  } finally {
    ac.done();
  }
}

/*
 * 워크플로우가 이 ComfyUI 에 그대로 들어갈 수 있는지 — 각 노드의 required 입력 중 우리가 빠뜨린 것이 있는지.
 * 노드 팩 판이 달라 입력 이름이 바뀌면 /prompt 가 조용히 거절하므로, 연결 테스트에서 먼저 알려 준다.
 */
export function checkWorkflowInputs(objectInfo, workflow) {
  var issues = [];
  var wf = workflow || {};
  Object.keys(wf).forEach(function (id) {
    var node = wf[id] || {};
    var info = objectInfo && objectInfo[node.class_type];
    if (!info) return; /* 없는 노드는 nodes 체크리스트가 따로 알린다 */
    var req = (info.input && info.input.required) || {};
    var have = node.inputs || {};
    Object.keys(req).forEach(function (key) {
      if (!(key in have)) issues.push({ node: String(node.class_type), id: id, missing: key });
    });
  });
  return issues;
}

/* ============================================================ 연결 테스트 */

function optionsOf(objectInfo, node, input) {
  var n = objectInfo && objectInfo[node];
  if (!n || !n.input) return null;
  var req = n.input.required || {};
  var opt = n.input.optional || {};
  var row = req[input] || opt[input];
  if (!row) return null;
  var list = row[0];
  return Array.isArray(list) ? list.map(String) : null;
}

/*
 * v40.88 — SAM 정밀 경계 탐지. PC에 SAM 계열 전처리 노드가 있으면 영역 마스크 소스로 우선 쓰고,
 * 없으면 OneFormer 로 떨어진다(폴백 구조). 후보는 controlnet_aux 의 SAM 전처리와
 * segment-anything 계열 팩에서 흔히 쓰는 클래스 이름들이다.
 */
export const SAM_NODE_CANDIDATES = ['SAMPreprocessor', 'SegmentAnythingUltra', 'SegmentAnything'];

export function detectSam(objectInfo) {
  var info = objectInfo || {};
  for (var i = 0; i < SAM_NODE_CANDIDATES.length; i++) {
    if (info[SAM_NODE_CANDIDATES[i]]) return { available: true, node: SAM_NODE_CANDIDATES[i] };
  }
  return { available: false, node: null };
}

/** 제출 전에 노드 정의만 가볍게 찔러 SAM 이 있는지 본다. 실패하면 null(→ OneFormer). */
export async function probeSam(url, timeoutMs) {
  for (var i = 0; i < SAM_NODE_CANDIDATES.length; i++) {
    var r = await getJson(url + '/object_info/' + encodeURIComponent(SAM_NODE_CANDIDATES[i]), timeoutMs || 6000);
    if (r.ok && r.data && r.data[SAM_NODE_CANDIDATES[i]]) return SAM_NODE_CANDIDATES[i];
  }
  return null;
}

/*
 * v40.88 — 카메라 추정으로 각도 보정을 다듬는다.
 *   · 원본이 이미 눈높이인데 '눈높이로 보기'를 고르면 재투영이 오히려 그림을 기울인다 → 각도 유지.
 *   · 원본이 높은 각도(30~60°)면 탑뷰 기준으로 잡힌 preset pitch 를 0.6배로 줄인다 —
 *     눈높이까지 남은 회전이 탑뷰(≈90°)보다 적기 때문이다.
 * 추정이 없으면 입력 그대로 돌려준다.
 * @returns {{viewAngle:string, pitchDeg:number|null, cameraNote:string}}
 */
export function correctViewLight(opt) {
  var o = opt || {};
  var scene = o.scene || null;
  var cam = (scene && scene.camera) || {};
  var viewAngle = VIEW_ANGLES[o.viewAngle] ? String(o.viewAngle) : 'top';
  var out = { viewAngle: viewAngle, pitchDeg: null, cameraNote: '' };
  if (!cam.height || viewAngle === 'top') return out;
  if (cam.height === 'eye_level' && viewAngle === 'eye') {
    out.viewAngle = 'top';
    out.cameraNote = '원본이 이미 눈높이 사진이라 각도를 유지했습니다';
    return out;
  }
  if (cam.height === 'high') {
    out.pitchDeg = Math.round(VIEW_ANGLES[viewAngle].pitch * 0.6 * 10) / 10;
    out.cameraNote = '원본 카메라가 높은 각도라 재투영 pitch를 ' + out.pitchDeg + '°로 줄였습니다';
  }
  return out;
}

/*
 * v40.87 — 파라미터 기본값 대조: PC 노드(OHUDownlight)의 radius 기본값이 앱 기대값과 같은지.
 * 노드 정의(/object_info)의 입력 기본값을 읽는다. 노드가 없거나 기본값 표기가 없으면
 * unknown 으로 두고 기존 체크 흐름(준비 여부 판정)에는 끼어들지 않는다.
 */
export function downlightRadiusCheck(objectInfo) {
  var row = { key: 'downlightRadius', label: '다운라이트 반경 기본값', expected: DOWNLIGHT_RADIUS_DEFAULT, actual: null, ok: null, unknown: true };
  var info = objectInfo && objectInfo.OHUDownlight;
  if (!info || !info.input) return row;
  var req = info.input.required || {};
  var opt = info.input.optional || {};
  var def = req.radius || opt.radius;
  var cfg = Array.isArray(def) ? def[1] : null;
  var v = cfg && typeof cfg === 'object' ? Number(cfg.default) : NaN;
  if (!Number.isFinite(v)) return row;
  row.actual = v;
  row.unknown = false;
  row.ok = Math.abs(v - DOWNLIGHT_RADIUS_DEFAULT) < 1e-9;
  return row;
}

/*
 * v41.1 — 전용 노드 버전 대조. ohu_nodes/__init__.py 의 OHU_NODES_VERSION 상수와 같아야 한다.
 * object_info 에는 임의 상수가 실리지 않으므로, OHUDownlight 의 선택 입력
 * `ohu_nodes_version` 기본값으로 버전을 실어 보낸다(다운라이트 반경 대조와 같은 방식).
 * 노드가 옛 키트 것이면 입력 자체가 없어 unknown — 준비 여부 판정에는 넣지 않고 안내만 한다.
 */
export const OHU_NODES_VERSION = '41.23';

export function ohuNodesVersionCheck(objectInfo) {
  var row = { key: 'ohuNodesVersion', label: '전용 노드 버전', expected: OHU_NODES_VERSION, actual: null, ok: null, unknown: true };
  var info = objectInfo && objectInfo.OHUDownlight;
  if (!info || !info.input) return row;
  var opt = info.input.optional || {};
  var def = opt.ohu_nodes_version;
  var cfg = Array.isArray(def) ? def[1] : null;
  var v = cfg && typeof cfg === 'object' ? String(cfg.default || '') : '';
  if (!v) return row;
  row.actual = v;
  row.unknown = false;
  row.ok = v === OHU_NODES_VERSION;
  return row;
}

/*
 * v41.1 — 화질 단계별 VRAM 요구량(SDXL 기준 추정치).
 * 근거: 구성 요소 합산 — 체크포인트 fp16 약 6.6GB + ControlNet Union 약 2.3GB + CLIP/IP-Adapter
 * 약 3.3GB 가 베이스이고, ComfyUI 는 모델을 순차로 올렸다 내리므로 동시 피크는 합보다 낮다.
 * 기본(1MP·타일 1.0배)은 8GB, 고화질(영역 재그리기 + 타일 1.5배 ≈ 2.25MP latent)은 12GB,
 * 초고화질(타일 1.75배 + 최종 3072px 업스케일)은 16GB 를 보수적으로 잡았다.
 * 실측값이 아니므로 화면에는 "추정"으로 표시한다 — GPU별 실측은 성능 검증 과제(별도).
 */
export const VRAM_GUIDE = [
  { key: 'medium', label: '기본', needMb: 8192 },
  { key: 'high', label: '고화질', needMb: 12288 },
  { key: 'xhigh', label: '초고화질', needMb: 16384 }
];

/** VRAM 총량으로 가능한 화질 단계를 알려 준다. 총량을 모르면 전부 unknown. */
export function vramGuideFor(vramTotalMb) {
  var total = Number(vramTotalMb) || 0;
  var rows = VRAM_GUIDE.map(function (g) {
    return { key: g.key, label: g.label, needMb: g.needMb, ok: total ? total >= g.needMb : null, unknown: !total };
  });
  var max = null;
  rows.forEach(function (r) { if (r.ok) max = r.key; });
  return { rows: rows, maxQuality: max, totalMb: total || null };
}

/*
 * v41.1 — 연결 실패 원인 분류. getJson 의 실패 모양(code/status)과 주소 형태만으로 나눈다.
 * 확정 진단은 아니므로 화면 문구는 "~일 수 있습니다" 수준으로 쓴다.
 */
export function diagnoseConnection(failure, url) {
  var f = failure || {};
  var base = normalizeUrl(url || '');
  var status = Number(f.status) || 0;
  if (status === 401 || status === 403) {
    return { kind: 'address', message: '서버가 요청을 거부했습니다(' + status + ') — 문지기 주소의 비밀 키가 바뀌었거나 주소가 다를 수 있습니다. PC 키트의 주소 안내를 다시 확인해 주세요.' };
  }
  if (status === 404) {
    return { kind: 'address', message: '주소는 닿았지만 ComfyUI 경로가 아닙니다(404) — 주소 뒤 경로가 잘못됐을 수 있습니다.' };
  }
  if (status >= 500) {
    return { kind: 'proxy', message: '터널(프록시) 쪽 오류(' + status + ')입니다 — PC 의 터널 창이 켜져 있는지 확인하고 잠시 후 다시 시도해 주세요.' };
  }
  if (/trycloudflare\.com/.test(base) || /\/k\//.test(base)) {
    return { kind: 'proxy', message: 'PC 에 닿지 못했습니다 — 터널(프록시)이 꺼졌거나 주소가 만료됐을 수 있습니다. PC 에서 2_start_OHU_comfyui.bat 창이 켜져 있는지 확인해 주세요.' };
  }
  if (/^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])/.test(base)) {
    return { kind: 'offline', message: '이 기기의 ComfyUI 에 닿지 못했습니다 — ComfyUI 가 실행 중인지, 포트가 맞는지 확인해 주세요.' };
  }
  if (f.code === 'COMFY_TIMEOUT') {
    return { kind: 'offline', message: '응답 시간 초과 — PC 의 ComfyUI 가 꺼져 있거나, PC 가 무거운 작업 중일 수 있습니다.' };
  }
  return { kind: 'offline', message: 'ComfyUI 에 닿지 못했습니다 — PC 에서 ComfyUI 창이 켜져 있는지, 주소가 맞는지 확인해 주세요.' };
}

/*
 * /system_stats · /object_info 를 실제로 찔러 본다.
 * 돌려주는 것 — 온라인 여부, GPU 이름·VRAM, ComfyUI 판, 노드 체크리스트, 모델 파일 체크리스트.
 * 실패해도 화면이 이유를 보여 줄 수 있게 code · message 를 함께 돌려준다.
 */
export async function testConnection(url, opts) {
  var o = opts || {};
  var base = normalizeUrl(url);
  if (!base) return fail('COMFY_BAD_URL', 'ComfyUI 주소가 올바르지 않습니다. 예: https://xxxx.trycloudflare.com/k/비밀키');
  var models = Object.assign({}, COMFY_MODELS, o.models || {});

  var sys = await getJson(base + '/system_stats', o.timeoutMs || 10000);
  if (!sys.ok) return Object.assign({}, sys, { online: false, url: base, diagnosis: diagnoseConnection(sys, base) });

  var device = null;
  var d = sys.data && sys.data.devices;
  if (Array.isArray(d) && d.length) device = d[0];
  else if (sys.data && sys.data.system && Array.isArray(sys.data.system.devices)) device = sys.data.system.devices[0];
  var vramTotal = device ? Number(device.vram_total) : 0;
  var vramFree = device ? Number(device.vram_free) : 0;
  var gpu = {
    name: device ? String(device.name || '') : '',
    type: device ? String(device.type || '') : '',
    vramTotalMb: vramTotal ? Math.round(vramTotal / 1024 / 1024) : null,
    vramFreeMb: vramFree ? Math.round(vramFree / 1024 / 1024) : null
  };

  var obj = await getJson(base + '/object_info', o.objectInfoTimeoutMs || 20000);
  var info = obj.ok ? (obj.data || {}) : null;

  var nodes = REQUIRED_NODES.map(function (n) {
    var has = info ? !!info[n.name] : null;
    return { name: n.name, label: n.label, pack: n.pack, ok: has === true, unknown: has === null };
  });

  var modelRows = MODEL_CHECKS.map(function (m) {
    var want = String(models[m.file] || '');
    var list = info ? optionsOf(info, m.node, m.input) : null;
    var ok = null;
    if (list) ok = list.some(function (v) { return v === want; });
    return { key: m.key, label: m.label, file: want, where: m.where, ok: ok === true, unknown: ok === null, installed: list ? list.slice(0, 40) : [] };
  });

  /* v40.87 — 노드 파라미터 기본값 대조(반경). 준비 여부 판정에는 넣지 않는다.
     v41.1 — 전용 노드 버전 대조도 같은 줄에 얹는다. */
  var paramChecks = info ? [downlightRadiusCheck(info), ohuNodesVersionCheck(info),
    /* v41.22 — 선 정리 노드. 준비 판정에는 넣지 않는다(없으면 렌더에서 빼고 돈다) */
    { key: 'lineClean', label: '스케치업 선 정리 노드', expected: LINE_CLEAN_NODE, actual: info[LINE_CLEAN_NODE] ? LINE_CLEAN_NODE : null, ok: !!info[LINE_CLEAN_NODE], unknown: false }] : [];

  /* 실제로 보낼 워크플로우(v3 · 자재 2개 · 초고화질)를 이 서버의 노드 정의에 대 본다. */
  var workflowIssues = [];
  var sample = null;
  if (info) {
    sample = buildWorkflow({
      quality: 'xhigh', mode: 'structure', srcWidth: 1600, srcHeight: 1200,
      sourceName: 'sample.png', seed: 1, fields: { lighting: '밝고 따뜻한 분위기 (자연광)' }, lineClean: !!info[LINE_CLEAN_NODE],
      materials: [
        { image: 'sample-floor.png', name: '오크 강마루', category: '바닥재' },
        { image: 'sample-wall.png', name: '실크벽지 웜그레이', category: '벽지' }
      ]
    });
    workflowIssues = checkWorkflowInputs(info, sample.workflow);
  }

  var missingNodes = nodes.filter(function (n) { return !n.ok && !n.unknown; });
  var missingModels = modelRows.filter(function (m) { return !m.ok && !m.unknown; });
  var unknownModels = modelRows.filter(function (m) { return m.unknown; });

  return {
    ok: true,
    online: true,
    url: base,
    guarded: !!guardKeyOf(base),
    latencyMs: sys.ms + (obj.ms || 0),
    system: {
      comfyui: String((sys.data && sys.data.system && sys.data.system.comfyui_version) || ''),
      python: String((sys.data && sys.data.system && sys.data.system.python_version) || ''),
      os: String((sys.data && sys.data.system && sys.data.system.os) || '')
    },
    gpu: gpu,
    /* v41.1 — VRAM 으로 가능한 화질 단계 안내(추정치) */
    vramGuide: vramGuideFor(gpu.vramTotalMb),
    nodes: nodes,
    models: modelRows,
    paramChecks: paramChecks,
    /* v40.88 — SAM 정밀 경계 노드 탐지(있으면 영역 마스크 소스로 우선) */
    sam: info ? detectSam(info) : { available: false, node: null },
    /* v41.12 — 프로 단계 노드팩 감지(DA3 깊이 · Grounding+SAM2 · ColorMatchV2) */
    pro: info ? proStages(info) : { da3Model: null, groundingModel: null, sam2Model: null, colorMatch: false, toneMatch: false },
    missingNodes: missingNodes,
    missingModels: missingModels,
    unknownModels: unknownModels,
    objectInfoOk: !!info,
    workflow: {
      ok: workflowIssues.length === 0,
      issues: workflowIssues.slice(0, 12),
      nodes: sample ? sample.nodesUsed : [],
      materials: sample ? sample.materials : []
    },
    ready: !!info && missingNodes.length === 0 && missingModels.length === 0 && workflowIssues.length === 0,
    /* v40.83 — 고화질 엔진(Qwen) 준비 상태(따로 표시한다. 일반화질 엔진 준비 여부와 별개) */
    qwen: (function () {
      var st = qwenStatus(info, o.qwenModels);
      if (st.ready && info) {
        var qs = buildEngineWorkflow({ engine: 'qwen', variant: st.variant, quality: 'high', sourceName: 'sample.png', seed: 1,
          /* v41.2 — 깔린 울트라 단계까지 넣은 그래프로 입력 대조(단계 노드가 PC 정의와 맞는지) */
          stages: stageFlags(st.stages),
          materials: [{ image: 'sample-floor.png', name: '오크 강마루', category: '바닥재' }] });
        var qi = checkWorkflowInputs(info, qs.workflow);
        st.workflowIssues = qi.slice(0, 8);
        if (qi.length) st.ready = false;
      }
      return st;
    })(),
    note: info
      ? ''
      : 'ComfyUI 는 켜져 있지만 노드 목록(/object_info)을 받지 못했습니다 — 모델·노드 설치 상태를 확인하지 못했습니다.'
  };
}

/* ============================================================ 실행 */

/*
 * v41.1 — /system_stats 만 가볍게 읽어 GPU·VRAM 현재값을 돌려준다(성능 기록용).
 * 실패하면 null — 기록이 렌더를 막지 않는다(fail-soft).
 */
export async function getSystemStats(base, timeoutMs) {
  var host = normalizeUrl(base);
  if (!host) return null;
  var r = await getJson(host + '/system_stats', timeoutMs || 8000);
  if (!r.ok) return null;
  var device = null;
  var d = r.data && r.data.devices;
  if (Array.isArray(d) && d.length) device = d[0];
  else if (r.data && r.data.system && Array.isArray(r.data.system.devices)) device = r.data.system.devices[0];
  if (!device) return null;
  var total = Number(device.vram_total) || 0;
  var free = Number(device.vram_free) || 0;
  return {
    name: String(device.name || ''),
    vramTotalMb: total ? Math.round(total / 1024 / 1024) : null,
    vramFreeMb: free ? Math.round(free / 1024 / 1024) : null
  };
}

/*
 * v41.1 — 렌더 1건의 성능 기록. 소요 시간은 제출→완료 실측, VRAM 은 완료 시점의
 * 사용량(total-free) 스냅샷이다 — 실행 중 피크를 폴링으로 재는 방식은 저장소 쓰기가
 * 폴링마다 일어나 과해서, 완료 시점 값으로 남기고 화면에도 그렇게 표기한다.
 */
export function perfRecord(o) {
  var x = o || {};
  var t0 = Date.parse(x.submittedAt || '') || 0;
  var t1 = Date.parse(x.finishedAt || '') || 0;
  var stats = x.stats || null;
  var total = stats && Number(stats.vramTotalMb) ? Number(stats.vramTotalMb) : null;
  var free = stats && Number(stats.vramFreeMb) != null ? Number(stats.vramFreeMb) : null;
  return {
    ms: t0 && t1 && t1 >= t0 ? t1 - t0 : (Number(x.ms) > 0 ? Math.round(Number(x.ms)) : null),
    quality: String(x.quality || ''),
    gpu: stats ? String(stats.name || '') : '',
    vramTotalMb: total,
    vramUsedMb: total != null && free != null ? Math.max(0, total - free) : null,
    at: String(x.finishedAt || '')
  };
}

/** 성능 기록 한 줄 — 결과 정보 표시용. 없으면 ''. */
export function perfLine(perf) {
  var p = perf || {};
  var bits = [];
  if (p.ms != null) {
    var sec = Math.round(p.ms / 1000);
    bits.push('소요 ' + (sec >= 60 ? Math.floor(sec / 60) + '분 ' + (sec % 60) + '초' : sec + '초'));
  }
  if (p.vramUsedMb != null && p.vramTotalMb) {
    bits.push('VRAM ' + (Math.round(p.vramUsedMb / 102.4) / 10) + '/' + (Math.round(p.vramTotalMb / 102.4) / 10) + 'GB(완료 시점)');
  }
  if (p.gpu) bits.push(String(p.gpu).replace(/^NVIDIA\s+/i, ''));
  return bits.join(' · ');
}

/*
 * v40.83 — 렌더링 직전에 쓸 엔진을 정한다.
 *   want: 'sdxl' → 일반화질(SDXL) · 'qwen' → 고화질(Qwen, 없으면 이유와 함께 실패) · 'auto' → Qwen 이 준비돼 있으면 Qwen, 아니면 SDXL
 *   /object_info/<노드> 몇 개만 묻는다(전체 목록은 무겁다). 막히면 SDXL.
 */
/* v41.22 — FP8 본체를 쓸 최소 VRAM(MB). 24GB 카드의 표기값(약 24564MB)보다 여유 있게 22GB */
export const FP8_MIN_VRAM_MB = 22528;

export async function pickEngine(url, want, qwenModels, timeoutMs) {
  var w = String(want || 'auto');
  var base = normalizeUrl(url);
  if (w === 'sdxl') {
    /* v41.22 — SDXL 도 선 정리 노드 유무만 가볍게 본다(실패하면 끔 → 기존 경로 그대로) */
    var lc = await getJson(base + '/object_info/' + encodeURIComponent(LINE_CLEAN_NODE), timeoutMs || 8000);
    return { engine: 'sdxl', variant: '', stages: { lineClean: !!(lc.ok && lc.data && lc.data[LINE_CLEAN_NODE]) }, why: '설정: ' + ENGINE_LABELS.sdxl };
  }
  var names = ['TextEncodeQwenImageEditPlus', 'FluxKontextImageScale', 'ModelSamplingAuraFlow', 'CLIPLoader', 'VAELoader', 'LoraLoaderModelOnly', 'UNETLoader', 'UnetLoaderGGUF', 'OHUDownlight', 'OHULightAdjust', 'OHUCameraFinish',
    /* v41.2 울트라 실사 단계 */
    'ModelPatchLoader', 'QwenImageDiffsynthControlnet', 'Canny', 'ConditioningZeroOut',
    'SeedVR2Preprocess', 'SeedVR2Conditioning', 'SeedVR2PostProcessing', 'VAEEncodeTiled', 'VAEDecodeTiled',
    /* v41.22 */ LINE_CLEAN_NODE, 'OHUAutoLevels',
    /* v41.25 */ 'ReferenceLatent', 'ImageScaleToTotalPixels'];
  var info = {};
  var got = await Promise.all(names.map(function (n) { return getJson(base + '/object_info/' + encodeURIComponent(n), timeoutMs || 8000); }));
  got.forEach(function (r, i) { if (r.ok && r.data && r.data[names[i]]) info[names[i]] = r.data[names[i]]; });
  var st = qwenStatus(info, qwenModels);
  if (st.ready) {
    /* v41.22 — FP8 본체(약 20GB)는 VRAM 24GB 급에서만. 더 작은 PC 에 FP8 파일이 깔려 있어도
       GGUF 가 함께 있으면 GGUF 로 돌린다(CUDA out of memory 방지). VRAM 을 못 읽으면 종전대로. */
    var variant = st.variant;
    var vramNote = '';
    if (st.hasFp8 && st.hasGguf) {
      var sysNow = await getSystemStats(base, timeoutMs || 8000);
      if (sysNow && sysNow.vramTotalMb && sysNow.vramTotalMb < FP8_MIN_VRAM_MB) { variant = 'gguf'; vramNote = ' · VRAM ' + Math.round(sysNow.vramTotalMb / 1024) + 'GB 라 GGUF'; }
    }
    return { engine: 'qwen', variant: variant, stages: stageFlags(st.stages), why: (w === 'qwen' ? '설정: ' + ENGINE_LABELS.qwen : '자동: Qwen 설치 확인') + (variant === 'fp8' ? ' · FP8 본체' : '') + vramNote };
  }
  if (w === 'qwen') return { engine: '', variant: '', why: '고화질(Qwen) 엔진이 아직 준비되지 않았습니다 — ' + st.missing.slice(0, 3).join(', '), missing: st.missing };
  return { engine: 'sdxl', variant: '', stages: { lineClean: !!info[LINE_CLEAN_NODE] }, why: '자동: Qwen 미설치 → ' + ENGINE_LABELS.sdxl };
}

/*
 * v41.1 — 프록시 경유 제출 재시도. 터널(Cloudflare 등)이 내는 5xx 와 타임아웃은
 * 요청이 ComfyUI 에 닿지 않은 경우가 대부분이라, 지수 백오프(0.7s → 1.8s)로 최대 2회 다시 시도한다.
 * 4xx(주소·요청 오류)는 재시도해도 같으므로 즉시 실패로 돌려준다.
 * 타임아웃이 실제로는 "도착 후 끊김"이면 PC 에서 중복 실행될 수 있지만, 결과 채택은
 * 마지막으로 돌려받은 prompt_id 하나만 보므로 화면이 섞이지는 않는다.
 */
function retryableFailure(r) {
  if (!r || r.ok) return false;
  var st = Number(r.status) || 0;
  if (st >= 400 && st < 500) return false;
  if (st >= 500) return true;
  return r.code === 'COMFY_TIMEOUT' || r.code === 'COMFY_OFFLINE';
}

async function withProxyRetry(run, opts) {
  var o = opts || {};
  var sleep = typeof o.sleep === 'function' ? o.sleep : function (ms) { return new Promise(function (res) { setTimeout(res, ms); }); };
  var delays = Array.isArray(o.delays) ? o.delays : [700, 1800];
  var r = await run();
  for (var i = 0; i < delays.length && retryableFailure(r); i++) {
    await sleep(delays[i]);
    r = await run();
    if (r && typeof r === 'object') r.retried = i + 1;
  }
  return r;
}
export { withProxyRetry, retryableFailure };

/* ComfyUI /upload/image — multipart. 결과의 name 을 LoadImage 노드에 그대로 넣는다. */
export async function uploadImage(base, name, base64, mime, timeoutMs, retryOpts) {
  return withProxyRetry(function () { return uploadImageOnce(base, name, base64, mime, timeoutMs); }, retryOpts);
}

async function uploadImageOnce(base, name, base64, mime, timeoutMs) {
  var host = normalizeUrl(base);
  if (!host) return fail('COMFY_BAD_URL', 'ComfyUI 주소가 없습니다.');
  var bytes = Buffer.from(String(base64 || ''), 'base64');
  if (!bytes.length) return fail('COMFY_BAD_IMAGE', '올릴 이미지가 비어 있습니다.');
  var safe = String(name || 'ohau-input.png').replace(/[^\w.\-가-힣]/g, '_').slice(-80);
  var type = String(mime || 'image/png');
  var form = new FormData();
  form.append('image', new Blob([bytes], { type: type }), safe);
  form.append('overwrite', 'true');
  form.append('type', 'input');
  var ac = abortAfter(timeoutMs || 20000);
  var t0 = Date.now();
  try {
    var res = await fetch(host + '/upload/image', { method: 'POST', body: form, signal: ac.signal });
    var text = await res.text();
    var data = null;
    try { data = JSON.parse(text); } catch (e) { data = null; }
    if (!res.ok || !data) return fail('COMFY_UPLOAD', 'ComfyUI 에 원본을 올리지 못했습니다 (' + res.status + ')', { status: res.status, ms: Date.now() - t0 });
    var out = data.name || data.filename || '';
    if (!out && data.subfolder) out = String(data.subfolder) + '/' + String(data.name || '');
    if (!out) return fail('COMFY_UPLOAD', 'ComfyUI 가 업로드 결과 이름을 돌려주지 않았습니다.');
    return { ok: true, name: out, subfolder: String(data.subfolder || ''), type: String(data.type || 'input'), bytes: bytes.length, ms: Date.now() - t0 };
  } catch (e) {
    var aborted = e && e.name === 'AbortError';
    return fail(aborted ? 'COMFY_TIMEOUT' : 'COMFY_OFFLINE', aborted
      ? 'ComfyUI 업로드가 시간 초과되었습니다 — PC 상태를 확인해 주세요.'
      : 'ComfyUI 에 사진을 올리지 못했습니다 — PC 에서 ComfyUI 창이 켜져 있는지 확인해 주세요.',
    { ms: Date.now() - t0, detail: String((e && e.message) || e).slice(0, 200) });
  } finally {
    ac.done();
  }
}

export async function submitPrompt(base, workflow, timeoutMs, retryOpts) {
  return withProxyRetry(function () { return submitPromptOnce(base, workflow, timeoutMs); }, retryOpts);
}

async function submitPromptOnce(base, workflow, timeoutMs) {
  var host = normalizeUrl(base);
  if (!host) return fail('COMFY_BAD_URL', 'ComfyUI 주소가 없습니다.');
  var ac = abortAfter(timeoutMs || 15000);
  var t0 = Date.now();
  try {
    var res = await fetch(host + '/prompt', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: workflow, client_id: 'ohau-' + Date.now().toString(36) }),
      signal: ac.signal
    });
    var text = await res.text();
    var data = null;
    try { data = JSON.parse(text); } catch (e) { data = null; }
    if (!res.ok || !data) {
      var detail = data && data.error ? (typeof data.error === 'string' ? data.error : JSON.stringify(data.error)).slice(0, 200) : ('HTTP ' + res.status);
      return fail('COMFY_PROMPT', 'ComfyUI 가 작업을 받지 않았습니다 — ' + detail, { status: res.status, nodeErrors: (data && data.node_errors) || null, ms: Date.now() - t0 });
    }
    var id = String(data.prompt_id || '');
    if (!id) return fail('COMFY_PROMPT', 'ComfyUI 가 prompt_id 를 돌려주지 않았습니다.', { ms: Date.now() - t0 });
    return { ok: true, promptId: id, number: data.number, nodeErrors: data.node_errors || null, ms: Date.now() - t0 };
  } catch (e) {
    var aborted = e && e.name === 'AbortError';
    return fail(aborted ? 'COMFY_TIMEOUT' : 'COMFY_OFFLINE', aborted
      ? 'ComfyUI 작업 요청이 시간 초과되었습니다.'
      : 'ComfyUI 에 작업을 보내지 못했습니다 — PC 와 터널이 켜져 있는지 확인해 주세요.',
    { ms: Date.now() - t0, detail: String((e && e.message) || e).slice(0, 200) });
  } finally {
    ac.done();
  }
}

/* /history/{id} — 아직 없으면 null(대기), 끝났으면 항목. */
export async function getHistory(base, promptId, timeoutMs) {
  var host = normalizeUrl(base);
  var id = String(promptId || '').trim();
  if (!host || !id) return fail('COMFY_BAD_REQUEST', 'ComfyUI 주소나 작업 ID 가 없습니다.');
  var r = await getJson(host + '/history/' + encodeURIComponent(id), timeoutMs || 10000);
  if (!r.ok) return r;
  var row = r.data && r.data[id] ? r.data[id] : null;
  return { ok: true, row: row, ms: r.ms };
}

/* history 항목에서 첫 결과 이미지를 고른다 — SaveImage 노드가 남긴 이미지. */
export function pickOutputImage(row) {
  var outputs = (row && row.outputs) || {};
  var keys = Object.keys(outputs);
  for (var i = 0; i < keys.length; i++) {
    var out = outputs[keys[i]] || {};
    var imgs = Array.isArray(out.images) ? out.images : [];
    for (var j = 0; j < imgs.length; j++) {
      var im = imgs[j] || {};
      if (im.filename) return { filename: String(im.filename), subfolder: String(im.subfolder || ''), type: String(im.type || 'output') };
    }
  }
  return null;
}

/*
 * v40.87 — 영역 % 수집: 완료된 히스토리에서 OHURegionMask 노드들의 coverage(0~1)를 모은다.
 * maskNodes 는 제출 때 저장해 둔 [{ id, region }] (없으면 출력 키만으로 추정한다).
 * 히스토리 출력 모양이 제각각이라 여러 형태를 받아들이고, 못 읽으면 그 노드는 건너뛴다 —
 * 수집 실패가 렌더 완료를 막지 않는다(fail-soft).
 */
function coverageValueOf(out) {
  if (out == null) return null;
  if (typeof out === 'number') return out;
  if (Array.isArray(out)) {
    for (var i = 0; i < out.length; i++) { var v = coverageValueOf(out[i]); if (v != null) return v; }
    return null;
  }
  if (typeof out === 'object') {
    var keys = ['coverage', 'value', 'float', 'values'];
    for (var k = 0; k < keys.length; k++) {
      if (keys[k] in out) { var vv = coverageValueOf(out[keys[k]]); if (vv != null) return vv; }
    }
    /* 노드가 남긴 텍스트("[O:HU] floor: 화면의 42.3%")에서도 읽는다 */
    var texts = [].concat(out.text || [], out.values_text || []);
    for (var t = 0; t < texts.length; t++) {
      var m = String(texts[t]).match(/(\d+(?:\.\d+)?)\s*%/);
      if (m) return Math.round(Number(m[1]) * 10) / 1000;
    }
  }
  return null;
}

export function collectRegionCoverage(row, maskNodes) {
  var out = [];
  try {
    var outputs = (row && row.outputs) || {};
    var known = {};
    (Array.isArray(maskNodes) ? maskNodes : []).forEach(function (mn) {
      if (mn && mn.id != null) known[String(mn.id)] = mn.region || '';
    });
    var ids = Object.keys(known).length ? Object.keys(known) : Object.keys(outputs);
    ids.forEach(function (id) {
      var v = coverageValueOf(outputs[id]);
      if (v == null || !Number.isFinite(v) || v < 0 || v > 1) return;
      var region = known[id] || '';
      out.push({ region: region, label: region && REGIONS[region] ? REGIONS[region].label : '', coverage: v });
    });
  } catch (e) { return []; }
  return out;
}

/*
 * v41.1 — 합성 검사 보고 수집: 완료된 히스토리에서 OHUCompositeGuard 노드들의
 * 보고 문자열("outside_change=0.0041 color_drift=6.2 status=ok")을 모은다.
 * guardNodes 는 제출 때 저장해 둔 [{ id, region }]. 못 읽으면 그 노드는 건너뛴다(fail-soft).
 */
function guardReportOf(out) {
  var texts = [];
  (function walk(v) {
    if (v == null) return;
    if (typeof v === 'string') { texts.push(v); return; }
    if (Array.isArray(v)) { v.forEach(walk); return; }
    if (typeof v === 'object') Object.keys(v).forEach(function (k) { walk(v[k]); });
  })(out);
  for (var i = 0; i < texts.length; i++) {
    var m = String(texts[i]).match(/outside_change=([0-9.]+)\s+color_drift=([0-9.]+|-)\s+status=(ok|fallback)/);
    if (m) {
      return {
        outsideChange: Number(m[1]),
        colorDrift: m[2] === '-' ? null : Number(m[2]),
        fallback: m[3] === 'fallback'
      };
    }
  }
  return null;
}

export function collectGuardReports(row, guardNodes) {
  var out = [];
  try {
    var outputs = (row && row.outputs) || {};
    (Array.isArray(guardNodes) ? guardNodes : []).forEach(function (gn) {
      if (!gn || gn.id == null) return;
      var r = guardReportOf(outputs[String(gn.id)]);
      if (!r) return;
      var region = String(gn.region || '');
      out.push({
        region: region,
        label: region && REGIONS[region] ? REGIONS[region].label : '',
        outsideChange: r.outsideChange,
        colorDrift: r.colorDrift,
        fallback: r.fallback
      });
    });
  } catch (e) { return []; }
  return out;
}

/** 합성 검사 한 줄 — 폴백이 있으면 그 사실을 먼저 알린다. 없으면 ''. */
export function guardReportsLine(reports) {
  var list = (Array.isArray(reports) ? reports : []).filter(function (r) { return r && Number.isFinite(r.outsideChange); });
  if (!list.length) return '';
  var parts = list.map(function (r) {
    var name = r.label || r.region || '영역';
    if (r.fallback) return name + ' 오적용 의심 — 원본 합성으로 폴백';
    var s = name + ' 밖 변화 ' + (Math.round(r.outsideChange * 1000) / 10) + '%';
    if (r.colorDrift != null) s += ' · 색 거리 ' + r.colorDrift + (r.colorDrift > COLOR_DRIFT_WARN ? ' (자재 색과 다름)' : '');
    return s;
  });
  return '[O:HU] 합성 검사: ' + parts.join(' · ');
}

function pctText(v) {
  var p = Math.round(v * 1000) / 10;
  return (Number.isInteger(p) ? String(p) : p.toFixed(1)) + '%';
}

/** `[O:HU] 영역: 화면의 42.3%` / 영역이 여럿이면 `[O:HU] 영역: 바닥 42.3% · 벽 28.7%`. 없으면 ''. */
export function regionCoverageLine(coverages) {
  var list = (Array.isArray(coverages) ? coverages : []).filter(function (c) { return c && Number.isFinite(c.coverage); });
  if (!list.length) return '';
  if (list.length === 1 && !list[0].label) return '[O:HU] 영역: 화면의 ' + pctText(list[0].coverage);
  return '[O:HU] 영역: ' + list.map(function (c) {
    return c.label ? c.label + ' ' + pctText(c.coverage) : '화면의 ' + pctText(c.coverage);
  }).join(' · ');
}

export function historyState(row) {
  if (!row) return 'pending';
  var st = row.status || {};
  var statusStr = String(st.status_str || st.status || '');
  if (statusStr === 'error' || st.completed === false) return statusStr === 'error' ? 'error' : 'pending';
  if (st.completed === true || Object.keys(row.outputs || {}).length) {
    return pickOutputImage(row) ? 'done' : 'empty';
  }
  var msgs = Array.isArray(st.messages) ? st.messages : [];
  for (var i = 0; i < msgs.length; i++) {
    var m = msgs[i];
    if (Array.isArray(m) && m[0] === 'execution_error') return 'error';
  }
  return 'pending';
}

export async function fetchView(base, image, timeoutMs) {
  var host = normalizeUrl(base);
  if (!host) return fail('COMFY_BAD_URL', 'ComfyUI 주소가 없습니다.');
  var im = image || {};
  var qs = '/view?filename=' + encodeURIComponent(String(im.filename || ''))
    + '&subfolder=' + encodeURIComponent(String(im.subfolder || ''))
    + '&type=' + encodeURIComponent(String(im.type || 'output'));
  var ac = abortAfter(timeoutMs || 25000);
  try {
    var res = await fetch(host + qs, { signal: ac.signal });
    if (!res.ok) return fail('COMFY_VIEW', 'ComfyUI 결과 이미지를 받지 못했습니다 (' + res.status + ')', { status: res.status });
    var buf = Buffer.from(await res.arrayBuffer());
    if (!buf.length) return fail('COMFY_VIEW', 'ComfyUI 결과 이미지가 비어 있습니다.');
    var type = String(res.headers.get('content-type') || '');
    if (!/^image\//.test(type)) type = /\.jpe?g$/i.test(im.filename || '') ? 'image/jpeg' : 'image/png';
    return { ok: true, base64: buf.toString('base64'), mime: type, bytes: buf.length };
  } catch (e) {
    var aborted = e && e.name === 'AbortError';
    return fail(aborted ? 'COMFY_TIMEOUT' : 'COMFY_OFFLINE', aborted
      ? 'ComfyUI 결과 내려받기가 시간 초과되었습니다.'
      : 'ComfyUI 결과를 내려받지 못했습니다 — PC 상태를 확인해 주세요.',
    { detail: String((e && e.message) || e).slice(0, 200) });
  } finally {
    ac.done();
  }
}

/*
 * v40.87 — 각도·조명 적용값 한 줄. 기본값(탑뷰·3500K·밝기 1·반경 0.13)인 항목은 빼서
 * 기본으로 돌린 요약이 길어지지 않게 하고, 기본에서 벗어난 값과 추정 정보만 적는다.
 * info 에 scaleNote(스케일 추정) · daylightNote(자연광)가 있으면 함께 붙는다.
 */
export function viewLightLine(info) {
  var i = info || {};
  var vl = normalizeViewLight(i);
  var bits = [];
  if (vl.viewAngle !== 'top') bits.push('각도 ' + vl.view.label);
  var light = [];
  if (vl.lightTempK !== 3500) light.push(vl.lightTempK + 'K');
  if (vl.lightBrightness !== 1) light.push('밝기 ' + vl.lightBrightness);
  if (vl.downlight && vl.downlightRadius !== DOWNLIGHT_RADIUS_DEFAULT) light.push('반경 ' + vl.downlightRadius);
  if (light.length) bits.push('조명 ' + light.join(' · '));
  if (vl.downlight && (light.length || vl.viewAngle !== 'top')) bits.push('천장 다운라이트');
  /* v40.89 — 카메라 후처리: 기본(켬·약하게)은 빼고 끔·보통·강하게만 적는다 */
  if (vl.cameraFinish === false) bits.push('카메라 후처리 끔');
  else if (vl.cameraFinishLevel !== 'low') bits.push('카메라 후처리 ' + ((CAMERA_FINISH_LEVELS[vl.cameraFinishLevel] || {}).label || ''));
  if (i.daylightNote) bits.push(String(i.daylightNote));
  if (i.scaleNote) bits.push(String(i.scaleNote));
  /* v40.88 — 기존 조명 추정 · 원본 톤 맞춤 · 마스크 소스 · 카메라 보정 메모 */
  if (i.lightNote) bits.push(String(i.lightNote));
  if (i.toneNote) bits.push(String(i.toneNote));
  if (i.maskNote) bits.push(String(i.maskNote));
  if (i.cameraNote) bits.push(String(i.cameraNote));
  return bits.join(' · ');
}

/* 화면·보고에 쓰는 요약 — 어떤 조합으로 돌렸는지 한 줄로. */
export function describeRun(info) {
  var i = info || {};
  var preset = presetOf(i.quality);
  var mode = MODES[i.mode] ? i.mode : DEFAULT_MODE;
  var vl = normalizeViewLight(i);
  var regions = (i.materials || []).map(function (m) { return m && m.region ? REGIONS[m.region].label : ''; }).filter(Boolean);
  var vlLine = viewLightLine(i);
  return [
    'ComfyUI SDXL v3',
    preset.label + '(' + WORKFLOW_QUALITY[preset.v3].steps + '스텝)',
    MODE_LABELS[mode],
    'ControlNet Union Depth+Canny+tile',
    (i.materials && i.materials.length ? 'IP-Adapter Plus ×' + i.materials.length + (regions.length ? '(' + regions.join('·') + ')' : '') : 'IP-Adapter 없음'),
    'RealESRGAN x4plus',
    vlLine,
    (i.size ? i.size.width + '×' + i.size.height : '') + (i.output ? ' → ' + i.output.width + '×' + i.output.height : '')
  ].filter(Boolean).join(' · ');
}
