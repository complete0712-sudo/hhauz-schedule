// SAMDO — ComfyUI 엔진 어댑터 (v40.80)
//
// 대표님 지시 #42561 `"컴피유아이 만들어"` · #42405 `"랜더링 기가막히게"` · #42479 `"메테리얼자동적용도되고?"`
//   · #42494 `"연결로직들도 실제 너가실행해보는 화면 넣어줘"` · #42694 `"더 고화질로 나오게 하라니까 너무 초라한데"`
//   · #42708 `"그렇지"` → v40.80 풀스펙(ControlNet Tile 질감 디테일러 + 4x-UltraSharp 4K 업스케일)
//
// 이 파일은 대표님 PC 에서 도는 ComfyUI(REST API)를 부르는 **어댑터 하나**만 맡는다.
//   · 워크플로우를 코드로 만든다(SDXL + ControlNet Union Depth/Canny + IP-Adapter Advanced + 4x 업스케일) — v2 그래프
//   · 연결 테스트(/system_stats · /object_info)로 온라인 여부 · GPU · 모델/노드 설치 상태를 본다
//   · 실행은 /upload/image → /prompt → (프론트가 /comfy_status 폴링) → /history → /view
//
// 원칙
//   · 대표님이 주신 v2 그래프를 그대로 쓴다 — 1MP img2img(denoise 0.9) → 4x 업스케일 → 2차 디테일(denoise 0.35).
//     샘플링은 긴 변 2048px 이하에서만 돌고(8~12GB VRAM), 마지막 확대는 샘플링 없이 4x-UltraSharp 로만 한다.
//   · 구조 보존은 ControlNet Union(Depth 0.75 + Canny 0.55)에, 자재 질감은 IP-Adapter Advanced(style transfer)에 맡긴다.
//   · 모델 파일명·노드 이름은 아래 한 곳에 모은다. PC 키트(`downloads/OHU-comfyui-pc-kit.zip`)의
//     설치 스크립트가 **정확히 이 이름**으로 내려받으므로, 화면의 체크리스트와 실제 설치가 어긋나지 않는다.
//   · 이 파일은 네트워크를 부르므로 실패를 전부 { ok:false, code, message } 로 돌려준다. 예외를 위로 던지지 않는다.

/* ============================================================ 모델 · 노드 (한 곳) */

export const COMFY_MODELS = {
  checkpoint: 'juggernautXL_v9.safetensors',
  /* v40.80 — 대표님 전달 워크플로우(v2): ControlNet Union ProMax 한 개로 Depth+Canny 를 모두 건다. */
  controlnetUnion: 'controlnet-union-sdxl-1.0-promax.safetensors',
  /* comfyui_controlnet_aux 의 Depth Anything V2 Large — custom_nodes/comfyui_controlnet_aux/ckpts 에 둔다. */
  depthAnything: 'depth_anything_v2_vitl.pth',
  ipadapter: 'ip-adapter-plus_sdxl_vit-h.safetensors',
  clipVision: 'CLIP-ViT-H-14-laion2B-s32B-b79K.safetensors',
  upscaler: '4x-UltraSharp.pth'
};

/* 화질 프리셋 — `< 이미지 렌더링 설정` 의 기본 · 고화질 · 초고화질 버튼과 1:1.
   v2 구조: 1차는 원본을 1MP 로 맞춰 img2img(denoise 0.9) 로 실사화하고,
   4x-UltraSharp 로 키운 뒤 ImageScaleBy(scaleBy) 만큼 줄여 2차 디테일 패스를 돌린다.
   실제 배율 = 4 × scaleBy — 기본 1.0배 · 고화질 1.5배(≈1536px) · 초고화질 2배(≈2048px) + 마지막 1.5배(≈3072px). */
export const QUALITY_PRESETS = {
  medium: {
    key: 'medium', label: '기본', base: 1024, megapixels: 1.0, steps: 30, cfg: 4.5,
    sampler: 'dpmpp_2m_sde', scheduler: 'karras', denoise: 0.9,
    hires: { scaleBy: 0.25, steps: 12, denoise: 0.3, sampler: 'dpmpp_2m' },
    final: null,
    note: '1MP · 30스텝 · img2img — 빠른 확인용'
  },
  high: {
    key: 'high', label: '고화질', base: 1280, megapixels: 1.0, steps: 30, cfg: 4.5,
    sampler: 'dpmpp_2m_sde', scheduler: 'karras', denoise: 0.9,
    hires: { scaleBy: 0.375, steps: 20, denoise: 0.35, sampler: 'dpmpp_2m' },
    final: null,
    note: '1MP · 30스텝 · 4x 업스케일 1.5배 · 20스텝 디테일 — 제안서용'
  },
  xhigh: {
    key: 'xhigh', label: '초고화질', base: 1280, megapixels: 1.0, steps: 30, cfg: 4.5,
    sampler: 'dpmpp_2m_sde', scheduler: 'karras', denoise: 0.9,
    hires: { scaleBy: 0.4375, steps: 20, denoise: 0.35, sampler: 'dpmpp_2m' },
    final: { scaleBy: 0.381 },
    note: '1MP · 4x 업스케일 1.75배 디테일 · 최종 3072px — 인쇄용'
  }
};

/* 연결 테스트가 확인하는 노드 — 없으면 그 자리에서 어떤 팩을 깔아야 하는지 알려 준다. */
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
  { key: 'depthAnything', label: 'Depth Anything V2 Large', node: 'DepthAnythingV2Preprocessor', input: 'ckpt_name', file: 'depthAnything', where: 'custom_nodes/comfyui_controlnet_aux/ckpts' },
  { key: 'ipadapter', label: 'IP-Adapter Plus (SDXL)', node: 'IPAdapterModelLoader', input: 'ipadapter_file', file: 'ipadapter', where: 'models/ipadapter' },
  { key: 'clipVision', label: 'CLIP Vision (ViT-H)', node: 'CLIPVisionLoader', input: 'clip_name', file: 'clipVision', where: 'models/clip_vision' },
  { key: 'upscaler', label: '4x-UltraSharp 업스케일러', node: 'UpscaleModelLoader', input: 'model_name', file: 'upscaler', where: 'models/upscale_models' }
];

/* ============================================================ 주소 · 크기 */

/* 저장·호출에 쓰는 주소 모양을 하나로 만든다. http(s) 가 아니면 빈 값 → 화면에서 거부한다. */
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

/* 마감재 목록 → 프롬프트 한 줄. surface(어느 면) + 브랜드·품명·색. */
export function materialPhrase(materials) {
  var rows = [];
  (materials || []).forEach(function (m) {
    if (!m) return;
    var title = String(m.brand || '').trim() + (m.name || m.model ? ' ' + String(m.name || m.model).trim() : '');
    var bits = [title.trim(), String(m.color || '').trim(), String(m.spec || '').trim()].filter(Boolean);
    if (!bits.length) return;
    var surface = String(m.surface || '').trim();
    rows.push((surface ? surface + ': ' : '') + bits.join(', '));
  });
  return rows;
}

/*
 * ComfyUI(SDXL) 용 긍정·부정 프롬프트.
 * OpenAI 쪽 프롬프트(engine.js buildPrompt)는 규칙 문장이 길어 SDXL 이 다 못 읽는다 —
 * 여기서는 짧은 태그형 문장 + ControlNet 이 구조를 잡는다는 전제로 쓴다.
 */
/* v2 기준 프롬프트 — 대표님이 주신 워크플로우(Canon EOS R5 · architectural interior photography · CG 제거)를
   그대로 바탕으로 쓰고, 화면에서 고른 조명·제거·추가 요청·자재만 뒤에 덧붙인다. */
export const BASE_POSITIVE = 'professional architectural interior photography, RAW photo, photorealistic, soft natural daylight through windows, realistic global illumination, soft shadows, physically accurate reflections, real material textures with fine surface detail, wood grain, fabric weave, stone pores, subtle imperfections, high dynamic range, shot on Canon EOS R5, 24mm tilt-shift lens, f/8, sharp focus, ultra detailed, magazine quality';

export const BASE_NEGATIVE = '3d render, cgi, sketchup, cartoon, illustration, painting, drawing, flat shading, flat colors, plastic texture, black outlines, smooth untextured surfaces, blurry, lowres, noise, jpeg artifacts, distorted lines, warped perspective, bent walls, curved straight lines, deformed furniture, oversaturated, watermark, text, logo, people';

/*
 * ComfyUI(SDXL) 용 긍정·부정 프롬프트.
 * v2 기본문을 그대로 쓰고, `< 이미지 렌더링 설정` 의 값과 선택 자재만 덧붙인다.
 */
export function buildComfyPrompt(job, materials) {
  var f = (job && job.fields) || {};
  var mats = materialPhrase(materials);
  var pos = [BASE_POSITIVE];
  if (f.space) pos.push('space: ' + String(f.space).slice(0, 40));
  if (mats.length) pos.push('materials — ' + mats.join(' | ').slice(0, 900));
  else if (f.materials) pos.push('materials — ' + String(f.materials).slice(0, 400));
  if (f.color) pos.push('color and finish — ' + String(f.color).slice(0, 160));
  var light = lightPhrase(f.lighting);
  if (light) pos.push('lighting — ' + light);
  if (f.targets) pos.push('change only — ' + String(f.targets).slice(0, 300));
  if (f.extra) pos.push(String(f.extra).slice(0, 600));
  pos.push('keep walls, ceiling, floor, windows, doors, built-in cabinets and furniture layout exactly as in the reference photo');

  var neg = [BASE_NEGATIVE];
  if (f.keepOut) neg.push(String(f.keepOut).slice(0, 200));
  return {
    positive: pos.join(', ').slice(0, 2000),
    negative: neg.join(', ').slice(0, 1200),
    materialCount: mats.length
  };
}

/* ============================================================ 워크플로우 */

/*
 * ComfyUI API 형식(prompt) 워크플로우를 만든다. 순수 함수 — 같은 입력이면 같은 JSON.
 *
 * v40.80 — 대표님이 직접 주신 `OHU_sketchup_to_photo_v2` 그래프 그대로.
 *
 *   원본 → ImageScaleToTotalPixels(1MP) → DepthAnythingV2 + Canny
 *        → ControlNet Union ProMax(Depth 0.75 · Canny 0.55) → IP-Adapter Advanced(style transfer)
 *        → VAEEncode → 1차 KSampler(dpmpp_2m_sde, denoise 0.9)
 *        → 4x-UltraSharp → ImageScaleBy → VAEEncode → 2차 KSampler(dpmpp_2m, denoise 0.35)
 *        → (초고화질만) 4x-UltraSharp + ImageScaleBy 최종 배율 → SaveImage
 */
export function buildWorkflow(o) {
  var opt = o || {};
  var preset = presetOf(opt.quality);
  var models = Object.assign({}, COMFY_MODELS, opt.models || {});
  var seed = Number.isFinite(Number(opt.seed)) ? Math.abs(Math.floor(Number(opt.seed))) : Math.floor(Math.random() * 2147483000);
  var sampler = String(opt.sampler || preset.sampler);
  var scheduler = String(opt.scheduler || preset.scheduler);
  var hiresSampler = String(opt.hiresSampler || (preset.hires && preset.hires.sampler) || 'dpmpp_2m');
  var wf = {};

  var base = estimatePixels(opt.srcWidth, opt.srcHeight, preset.megapixels);
  var netScale = 4 * preset.hires.scaleBy;
  var stage = { width: snap8(base.width * netScale), height: snap8(base.height * netScale) };
  var out = preset.final
    ? { width: snap8(stage.width * 4 * preset.final.scaleBy), height: snap8(stage.height * 4 * preset.final.scaleBy) }
    : { width: stage.width, height: stage.height };
  var pipeline = ['1MP ' + base.width + '×' + base.height, 'detail ' + stage.width + '×' + stage.height];
  if (preset.final) pipeline.push('final ' + out.width + '×' + out.height);

  wf['4'] = { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: models.checkpoint } };
  wf['10'] = { class_type: 'LoadImage', inputs: { image: String(opt.sourceName || 'ohau-source.png') } };

  /* 원본 비율은 그대로 두고 1MP 로 맞춘다 — EmptyLatentImage 대신 이 그림을 VAEEncode 해 img2img 로 간다. */
  wf['11'] = {
    class_type: 'ImageScaleToTotalPixels',
    inputs: { image: ['10', 0], upscale_method: 'lanczos', megapixels: Number(preset.megapixels) }
  };

  /* 구조 고정 — Depth(덩어리) + Canny(선·가구 위치). Union ProMax 한 모델을 타입만 바꿔 두 번 쓴다. */
  wf['12'] = { class_type: 'DepthAnythingV2Preprocessor', inputs: { image: ['11', 0], ckpt_name: models.depthAnything, resolution: 1024 } };
  wf['13'] = { class_type: 'CannyEdgePreprocessor', inputs: { image: ['11', 0], low_threshold: 80, high_threshold: 180, resolution: 1024 } };
  wf['20'] = { class_type: 'ControlNetLoader', inputs: { control_net_name: models.controlnetUnion } };
  wf['21'] = { class_type: 'SetUnionControlNetType', inputs: { control_net: ['20', 0], type: 'depth' } };
  wf['22'] = { class_type: 'SetUnionControlNetType', inputs: { control_net: ['20', 0], type: 'canny/lineart/anime_lineart/mlsd' } };

  wf['30'] = { class_type: 'CLIPTextEncode', inputs: { clip: ['4', 1], text: String(opt.positive || BASE_POSITIVE) } };
  wf['31'] = { class_type: 'CLIPTextEncode', inputs: { clip: ['4', 1], text: String(opt.negative || BASE_NEGATIVE) } };

  wf['40'] = {
    class_type: 'ControlNetApplyAdvanced',
    inputs: {
      positive: ['30', 0], negative: ['31', 0], control_net: ['21', 0], image: ['12', 0],
      strength: Number(opt.depthStrength == null ? 0.75 : opt.depthStrength), start_percent: 0, end_percent: 0.8, vae: ['4', 2]
    }
  };
  wf['41'] = {
    class_type: 'ControlNetApplyAdvanced',
    inputs: {
      positive: ['40', 0], negative: ['40', 1], control_net: ['22', 0], image: ['13', 0],
      strength: Number(opt.cannyStrength == null ? 0.55 : opt.cannyStrength), start_percent: 0, end_percent: 0.65, vae: ['4', 2]
    }
  };

  /* 자재 질감 — 자재 사진이 있으면 IP-Adapter Advanced(style transfer) 로 색·질감을 입힌다.
     없으면 모델을 체크포인트 그대로 두는 것이 안전하다(바이패스). */
  var modelRef = ['4', 0];
  if (opt.materialName) {
    wf['50'] = { class_type: 'LoadImage', inputs: { image: String(opt.materialName) } };
    wf['51'] = { class_type: 'IPAdapterUnifiedLoader', inputs: { model: ['4', 0], preset: 'PLUS (high strength)' } };
    wf['52'] = {
      class_type: 'IPAdapterAdvanced',
      inputs: {
        model: ['51', 0], ipadapter: ['51', 1], image: ['50', 0],
        weight: Number(opt.ipWeight == null ? 0.6 : opt.ipWeight),
        weight_type: 'style transfer', combine_embeds: 'concat',
        start_at: 0, end_at: 0.9, embeds_scaling: 'V only'
      }
    };
    modelRef = ['52', 0];
  }

  wf['70'] = { class_type: 'VAEEncode', inputs: { pixels: ['11', 0], vae: ['4', 2] } };
  wf['60'] = {
    class_type: 'KSampler',
    inputs: {
      model: modelRef, positive: ['41', 0], negative: ['41', 1], latent_image: ['70', 0],
      seed: seed, steps: preset.steps, cfg: preset.cfg,
      sampler_name: sampler, scheduler: scheduler, denoise: preset.denoise
    }
  };
  wf['61'] = { class_type: 'VAEDecode', inputs: { samples: ['60', 0], vae: ['4', 2] } };

  /* 픽셀 업스케일 ×4 → ImageScaleBy 로 화질별 배율만큼 줄임 → VAEEncode → 2차 디테일(Hires). */
  wf['80'] = { class_type: 'UpscaleModelLoader', inputs: { model_name: models.upscaler } };
  wf['81'] = { class_type: 'ImageUpscaleWithModel', inputs: { upscale_model: ['80', 0], image: ['61', 0] } };
  wf['84'] = { class_type: 'ImageScaleBy', inputs: { image: ['81', 0], upscale_method: 'lanczos', scale_by: Number(preset.hires.scaleBy) } };
  wf['85'] = { class_type: 'VAEEncode', inputs: { pixels: ['84', 0], vae: ['4', 2] } };
  wf['82'] = {
    class_type: 'KSampler',
    inputs: {
      model: modelRef, positive: ['41', 0], negative: ['41', 1], latent_image: ['85', 0],
      seed: seed, steps: preset.hires.steps, cfg: preset.cfg,
      sampler_name: hiresSampler, scheduler: scheduler, denoise: Number(preset.hires.denoise)
    }
  };
  wf['83'] = { class_type: 'VAEDecode', inputs: { samples: ['82', 0], vae: ['4', 2] } };

  var imageRef = ['83', 0];
  /* 초고화질만 — 샘플링이 끝난 그림을 4x-UltraSharp 로 목표 크기(긴 변 3072px)까지 한 번 더 올린다. */
  if (preset.final) {
    wf['86'] = { class_type: 'ImageUpscaleWithModel', inputs: { upscale_model: ['80', 0], image: ['83', 0] } };
    wf['87'] = { class_type: 'ImageScaleBy', inputs: { image: ['86', 0], upscale_method: 'lanczos', scale_by: Number(preset.final.scaleBy) } };
    imageRef = ['87', 0];
  }

  wf['99'] = { class_type: 'SaveImage', inputs: { images: imageRef, filename_prefix: 'OHU_render' + (opt.tag ? '_' + String(opt.tag) : '') } };

  return {
    workflow: wf,
    size: base,
    output: out,
    seed: seed,
    sampler: sampler,
    scheduler: scheduler,
    hiresSampler: hiresSampler,
    pipeline: pipeline,
    preset: {
      key: preset.key, label: preset.label, steps: preset.steps, cfg: preset.cfg,
      hires: true, upscale: true, tile: false, final: !!preset.final,
      sampler: sampler, note: preset.note
    },
    nodesUsed: Object.keys(wf).map(function (k) { return wf[k].class_type; }).filter(function (v, i, a) { return a.indexOf(v) === i; })
  };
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
      : 'ComfyUI 에 닿지 못했습니다 — 주소가 맞는지, PC 에서 2_OHU_연결_실행.bat 창이 켜져 있는지 확인해 주세요.',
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
 * /system_stats · /object_info 를 실제로 찔러 본다.
 * 돌려주는 것 — 온라인 여부, GPU 이름·VRAM, ComfyUI 판, 노드 체크리스트, 모델 파일 체크리스트.
 * 실패해도 화면이 이유를 보여 줄 수 있게 code · message 를 함께 돌려준다.
 */
export async function testConnection(url, opts) {
  var o = opts || {};
  var base = normalizeUrl(url);
  if (!base) return fail('COMFY_BAD_URL', 'ComfyUI 주소가 올바르지 않습니다. 예: https://xxxx.trycloudflare.com');
  var models = Object.assign({}, COMFY_MODELS, o.models || {});

  var sys = await getJson(base + '/system_stats', o.timeoutMs || 10000);
  if (!sys.ok) return Object.assign({}, sys, { online: false, url: base });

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

  /* 실제로 보낼 워크플로우를 이 서버의 노드 정의에 대 본다(자재 사진·초고화질까지 포함한 모양). */
  var workflowIssues = [];
  if (info) {
    var sample = buildWorkflow({
      quality: 'xhigh', srcWidth: 1600, srcHeight: 1200,
      positive: 'photorealistic interior', negative: 'blurry',
      sourceName: 'sample.png', materialName: 'sample-material.png',
      models: models, seed: 1
    }).workflow;
    workflowIssues = checkWorkflowInputs(info, sample);
  }

  var missingNodes = nodes.filter(function (n) { return !n.ok && !n.unknown; });
  var missingModels = modelRows.filter(function (m) { return !m.ok && !m.unknown; });
  var unknownModels = modelRows.filter(function (m) { return m.unknown; });

  return {
    ok: true,
    online: true,
    url: base,
    latencyMs: sys.ms + (obj.ms || 0),
    system: {
      comfyui: String((sys.data && sys.data.system && sys.data.system.comfyui_version) || ''),
      python: String((sys.data && sys.data.system && sys.data.system.python_version) || ''),
      os: String((sys.data && sys.data.system && sys.data.system.os) || '')
    },
    gpu: gpu,
    nodes: nodes,
    models: modelRows,
    missingNodes: missingNodes,
    missingModels: missingModels,
    unknownModels: unknownModels,
    objectInfoOk: !!info,
    workflow: { ok: workflowIssues.length === 0, issues: workflowIssues.slice(0, 12) },
    ready: !!info && missingNodes.length === 0 && missingModels.length === 0 && workflowIssues.length === 0,
    note: info
      ? ''
      : 'ComfyUI 는 켜져 있지만 노드 목록(/object_info)을 받지 못했습니다 — 모델·노드 설치 상태를 확인하지 못했습니다.'
  };
}

/* ============================================================ 실행 */

/* ComfyUI /upload/image — multipart. 결과의 name 을 LoadImage 노드에 그대로 넣는다. */
export async function uploadImage(base, name, base64, mime, timeoutMs) {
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

export async function submitPrompt(base, workflow, timeoutMs) {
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

/* 화면·보고에 쓰는 요약 — 어떤 조합으로 돌렸는지 한 줄로. */
export function describeRun(info) {
  var i = info || {};
  var preset = presetOf(i.quality);
  return [
    'ComfyUI SDXL',
    preset.label + '(' + preset.steps + '스텝)',
    'ControlNet Union Depth+Canny',
    i.materialName ? 'IP-Adapter Plus' : 'IP-Adapter 없음',
    '4x-UltraSharp',
    (i.size ? i.size.width + '×' + i.size.height : '') + (i.output ? ' → ' + i.output.width + '×' + i.output.height : '')
  ].filter(Boolean).join(' · ');
}
