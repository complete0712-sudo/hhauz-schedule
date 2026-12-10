// SAMDO — ComfyUI 엔진 어댑터 (v40.79)
//
// 대표님 지시 #42561 `"컴피유아이 만들어"` · #42405 `"랜더링 기가막히게"` · #42479 `"메테리얼자동적용도되고?"`
//   · #42494 `"연결로직들도 실제 너가실행해보는 화면 넣어줘"`
//
// 이 파일은 대표님 PC 에서 도는 ComfyUI(REST API)를 부르는 **어댑터 하나**만 맡는다.
//   · 워크플로우를 코드로 만든다(SDXL + ControlNet Depth/Canny + IP-Adapter Plus + 업스케일)
//   · 연결 테스트(/system_stats · /object_info)로 온라인 여부 · GPU · 모델/노드 설치 상태를 본다
//   · 실행은 /upload/image → /prompt → (프론트가 /comfy_status 폴링) → /history → /view
//
// 원칙
//   · 대표님 PC(VRAM 8~12GB)에서 실제로 도는 조합만 쓴다 — SDXL 1024 기준, 타일링 없이 들어가는 크기.
//   · 구조 보존은 ControlNet(Depth + Canny)에 맡기고, 자재 질감은 IP-Adapter 에 맡긴다. 프롬프트는 그 위에 얹는다.
//   · 모델 파일명·노드 이름은 아래 한 곳에 모은다. PC 키트(`downloads/OHU-comfyui-pc-kit.zip`)의
//     설치 스크립트가 **정확히 이 이름**으로 내려받으므로, 화면의 체크리스트와 실제 설치가 어긋나지 않는다.
//   · 이 파일은 네트워크를 부르므로 실패를 전부 { ok:false, code, message } 로 돌려준다. 예외를 위로 던지지 않는다.

/* ============================================================ 모델 · 노드 (한 곳) */

export const COMFY_MODELS = {
  checkpoint: 'juggernautXL_v9.safetensors',
  controlnetDepth: 'controlnet-depth-sdxl-1.0.safetensors',
  controlnetCanny: 'controlnet-canny-sdxl-1.0.safetensors',
  ipadapter: 'ip-adapter-plus_sdxl_vit-h.safetensors',
  clipVision: 'CLIP-ViT-H-14-laion2B-s32B-b79K.safetensors',
  upscaler: '4x-UltraSharp.pth'
};

/* 화질 프리셋 — `< 이미지 렌더링 설정` 의 기본 · 고화질 · 초고화질 버튼과 1:1.
   base 는 SDXL 권장 해상도(1024/1280)의 긴 변이다. 사진 비율은 원본을 따른다(fitSize). */
export const QUALITY_PRESETS = {
  medium: {
    key: 'medium', label: '기본', base: 1024, steps: 25, cfg: 5.5,
    hires: null, upscale: null,
    note: '1024px · 25스텝 — 빠른 확인용'
  },
  high: {
    key: 'high', label: '고화질', base: 1280, steps: 32, cfg: 5.0,
    hires: { scale: 1.5, denoise: 0.45, steps: 16 }, upscale: null,
    note: '1280px · 32스텝 · 1.5배 Hires — 제안서용'
  },
  xhigh: {
    key: 'xhigh', label: '초고화질', base: 1280, steps: 32, cfg: 5.0,
    hires: { scale: 1.5, denoise: 0.45, steps: 18 },
    upscale: { model: '4x-UltraSharp.pth', maxSide: 2560 },
    note: '1280px · Hires · 4x-UltraSharp 업스케일 — 인쇄용'
  }
};

/* 연결 테스트가 확인하는 노드 — 없으면 그 자리에서 어떤 팩을 깔아야 하는지 알려 준다. */
export const REQUIRED_NODES = [
  { name: 'CheckpointLoaderSimple', label: '체크포인트 로더', pack: 'ComfyUI 기본' },
  { name: 'LoadImage', label: '이미지 불러오기', pack: 'ComfyUI 기본' },
  { name: 'CLIPTextEncode', label: '프롬프트 인코더', pack: 'ComfyUI 기본' },
  { name: 'KSampler', label: '샘플러', pack: 'ComfyUI 기본' },
  { name: 'VAEDecode', label: 'VAE 디코드', pack: 'ComfyUI 기본' },
  { name: 'SaveImage', label: '이미지 저장', pack: 'ComfyUI 기본' },
  { name: 'ControlNetLoader', label: 'ControlNet 로더', pack: 'ComfyUI 기본' },
  { name: 'ControlNetApplyAdvanced', label: 'ControlNet 적용', pack: 'ComfyUI 기본' },
  { name: 'DepthAnythingPreprocessor', label: 'Depth 추출', pack: 'comfyui_controlnet_aux' },
  { name: 'CannyEdgePreprocessor', label: 'Canny 추출', pack: 'comfyui_controlnet_aux' },
  { name: 'IPAdapterUnifiedLoader', label: 'IP-Adapter 로더', pack: 'ComfyUI_IPAdapter_plus' },
  { name: 'IPAdapter', label: 'IP-Adapter 적용', pack: 'ComfyUI_IPAdapter_plus' },
  { name: 'UpscaleModelLoader', label: '업스케일 모델 로더', pack: 'ComfyUI 기본' },
  { name: 'ImageUpscaleWithModel', label: '업스케일 적용', pack: 'ComfyUI 기본' }
];

/* 모델 파일이 실제로 깔렸는지 — /object_info 의 드롭다운 목록에서 찾는다. */
const MODEL_CHECKS = [
  { key: 'checkpoint', label: 'SDXL 인테리어 체크포인트', node: 'CheckpointLoaderSimple', input: 'ckpt_name', file: 'checkpoint', where: 'models/checkpoints' },
  { key: 'controlnetDepth', label: 'ControlNet Depth (SDXL)', node: 'ControlNetLoader', input: 'controlnet_name', file: 'controlnetDepth', where: 'models/controlnet' },
  { key: 'controlnetCanny', label: 'ControlNet Canny (SDXL)', node: 'ControlNetLoader', input: 'controlnet_name', file: 'controlnetCanny', where: 'models/controlnet' },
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
export function buildComfyPrompt(job, materials) {
  var f = (job && job.fields) || {};
  var mats = materialPhrase(materials);
  var pos = [
    'photorealistic architectural interior photograph, finished Korean apartment interior after remodeling, natural light, realistic surface texture, soft contact shadows, high detail',
    'shot on 24mm lens, eye level, same camera angle and framing as the reference photo'
  ];
  if (f.space) pos.push('space: ' + String(f.space).slice(0, 40));
  if (mats.length) pos.push('materials — ' + mats.join(' | ').slice(0, 900));
  else if (f.materials) pos.push('materials — ' + String(f.materials).slice(0, 400));
  if (f.color) pos.push('color and finish — ' + String(f.color).slice(0, 160));
  var light = lightPhrase(f.lighting);
  if (light) pos.push('lighting — ' + light);
  if (f.targets) pos.push('change only — ' + String(f.targets).slice(0, 300));
  if (f.extra) pos.push(String(f.extra).slice(0, 600));
  pos.push('keep walls, ceiling, floor, windows, doors, built-in cabinets and furniture layout exactly as in the reference photo');

  var neg = [
    'cartoon, cgi, 3d render, illustration, painting, sketch, lowres, blurry, jpeg artifacts',
    'oversaturated, plastic look, flat lighting, distorted perspective, fisheye, warped walls, slanted verticals',
    'extra furniture, extra objects, moved furniture, changed layout, duplicated objects, people, hands',
    'text, watermark, logo, caption, border, split screen'
  ];
  if (f.keepOut) neg.push(String(f.keepOut).slice(0, 200));
  return {
    positive: pos.join(', ').slice(0, 1800),
    negative: neg.join(', ').slice(0, 900),
    materialCount: mats.length
  };
}

/* ============================================================ 워크플로우 */

/*
 * ComfyUI API 형식(prompt) 워크플로우를 만든다. 순수 함수 — 같은 입력이면 같은 JSON.
 *
 *   체크포인트(SDXL) ─┬─ CLIP ─ 긍정/부정 ─ ControlNet(Depth) ─ ControlNet(Canny) ─┐
 *                     ├─ IP-Adapter Plus(자재 사진) ────────────────── MODEL ──────┤
 *                     └─ VAE ────────────────────────────────────────────────────  KSampler → (Hires) → (업스케일) → SaveImage
 */
export function buildWorkflow(o) {
  var opt = o || {};
  var preset = presetOf(opt.quality);
  var size = (opt.width && opt.height)
    ? { width: snap64(opt.width), height: snap64(opt.height) }
    : fitSize(opt.srcWidth, opt.srcHeight, preset.base);
  var seed = Number.isFinite(Number(opt.seed)) ? Math.abs(Math.floor(Number(opt.seed))) : Math.floor(Math.random() * 2147483000);
  var models = Object.assign({}, COMFY_MODELS, opt.models || {});
  var sampler = String(opt.sampler || 'dpmpp_2m');
  var scheduler = String(opt.scheduler || 'karras');
  var wf = {};

  wf['4'] = { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: models.checkpoint } };
  wf['10'] = { class_type: 'LoadImage', inputs: { image: String(opt.sourceName || 'ohau-source.png') } };

  /* 구조 고정 — Depth(덩어리) + Canny(윤곽). 두 장을 순서대로 건다. */
  var longSide = Math.max(size.width, size.height);
  wf['12'] = { class_type: 'DepthAnythingPreprocessor', inputs: { image: ['10', 0], resolution: longSide } };
  wf['13'] = { class_type: 'CannyEdgePreprocessor', inputs: { image: ['10', 0], low_threshold: 100, high_threshold: 200, resolution: longSide } };
  wf['20'] = { class_type: 'ControlNetLoader', inputs: { controlnet_name: models.controlnetDepth } };
  wf['21'] = { class_type: 'ControlNetLoader', inputs: { controlnet_name: models.controlnetCanny } };

  wf['30'] = { class_type: 'CLIPTextEncode', inputs: { text: String(opt.positive || ''), clip: ['4', 1] } };
  wf['31'] = { class_type: 'CLIPTextEncode', inputs: { text: String(opt.negative || ''), clip: ['4', 1] } };

  wf['40'] = {
    class_type: 'ControlNetApplyAdvanced',
    inputs: { positive: ['30', 0], negative: ['31', 0], control_net: ['20', 0], image: ['12', 0], strength: Number(opt.depthStrength == null ? 0.85 : opt.depthStrength), start_percent: 0, end_percent: 0.9 }
  };
  wf['41'] = {
    class_type: 'ControlNetApplyAdvanced',
    inputs: { positive: ['40', 0], negative: ['40', 1], control_net: ['21', 0], image: ['13', 0], strength: Number(opt.cannyStrength == null ? 0.6 : opt.cannyStrength), start_percent: 0, end_percent: 0.8 }
  };

  /* 자재 질감 — 자재 사진이 있으면 IP-Adapter Plus 로 스타일·텍스처를 참조한다. */
  var modelRef = ['4', 0];
  if (opt.materialName) {
    wf['50'] = { class_type: 'LoadImage', inputs: { image: String(opt.materialName) } };
    wf['51'] = { class_type: 'IPAdapterUnifiedLoader', inputs: { model: ['4', 0], preset: 'PLUS (high strength)' } };
    wf['52'] = {
      class_type: 'IPAdapter',
      inputs: {
        model: ['51', 0], ipadapter: ['51', 1], image: ['50', 0],
        weight: Number(opt.ipWeight == null ? 0.7 : opt.ipWeight),
        start_at: 0, end_at: 0.85, weight_type: 'linear', combine_embeds: 'concat'
      }
    };
    modelRef = ['52', 0];
  }

  wf['70'] = { class_type: 'EmptyLatentImage', inputs: { width: size.width, height: size.height, batch_size: 1 } };
  wf['60'] = {
    class_type: 'KSampler',
    inputs: {
      model: modelRef, seed: seed, steps: preset.steps, cfg: preset.cfg,
      sampler_name: sampler, scheduler: scheduler,
      positive: ['41', 0], negative: ['41', 1], latent_image: ['70', 0], denoise: 1
    }
  };

  var imageRef = null;
  if (preset.hires) {
    wf['81'] = {
      class_type: 'LatentUpscale',
      inputs: {
        samples: ['60', 0], upscale_method: 'nearest-exact',
        width: snap8(size.width * preset.hires.scale), height: snap8(size.height * preset.hires.scale), crop: 'disabled'
      }
    };
    wf['82'] = {
      class_type: 'KSampler',
      inputs: {
        model: modelRef, seed: seed + 1, steps: preset.hires.steps, cfg: preset.cfg,
        sampler_name: sampler, scheduler: scheduler,
        positive: ['41', 0], negative: ['41', 1], latent_image: ['81', 0], denoise: preset.hires.denoise
      }
    };
    wf['83'] = { class_type: 'VAEDecode', inputs: { samples: ['82', 0], vae: ['4', 2] } };
    imageRef = ['83', 0];
  } else {
    wf['80'] = { class_type: 'VAEDecode', inputs: { samples: ['60', 0], vae: ['4', 2] } };
    imageRef = ['80', 0];
  }

  if (preset.upscale) {
    var hiresW = preset.hires ? snap8(size.width * preset.hires.scale) : size.width;
    var hiresH = preset.hires ? snap8(size.height * preset.hires.scale) : size.height;
    var longNow = Math.max(hiresW, hiresH);
    var target = Math.min(Number(preset.upscale.maxSide) || 2560, longNow * 4);
    var outW = snap8(hiresW * target / longNow);
    var outH = snap8(hiresH * target / longNow);
    wf['90'] = { class_type: 'UpscaleModelLoader', inputs: { model_name: models.upscaler } };
    wf['91'] = { class_type: 'ImageUpscaleWithModel', inputs: { upscale_model: ['90', 0], image: imageRef } };
    wf['92'] = {
      class_type: 'ImageScale',
      inputs: { image: ['91', 0], upscale_method: 'lanczos', width: outW, height: outH, crop: 'disabled' }
    };
    imageRef = ['92', 0];
  }

  wf['99'] = { class_type: 'SaveImage', inputs: { images: imageRef, filename_prefix: 'ohau/' + String(opt.tag || 'render') } };

  return {
    workflow: wf,
    size: size,
    seed: seed,
    preset: { key: preset.key, label: preset.label, steps: preset.steps, hires: !!preset.hires, upscale: !!preset.upscale, note: preset.note },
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
    'ControlNet Depth+Canny',
    i.materialName ? 'IP-Adapter Plus' : 'IP-Adapter 없음',
    (i.size ? i.size.width + '×' + i.size.height : '')
  ].filter(Boolean).join(' · ');
}
