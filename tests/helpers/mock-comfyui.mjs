// 가짜 ComfyUI 서버 (시험·로컬 실동작 검증 전용 · 배포물 아님)
//
// 대표님 PC 의 ComfyUI REST API 를 그대로 흉내 낸다.
//   GET  /system_stats        GPU·VRAM·ComfyUI 판
//   GET  /object_info         노드·모델 목록(설치 확인용)
//   POST /upload/image        multipart → {name, subfolder, type}
//   POST /prompt              {prompt, client_id} → {prompt_id, number}
//   GET  /history/{id}        끝나기 전엔 {}, 끝나면 outputs.images
//   GET  /view                결과 이미지 바이트
//
// 실제 ComfyUI 처럼 **바로 끝나지 않는다** — delayMs 뒤에 완료된다. 그래야 /prompt → 폴링 구조를 실제로 시험할 수 있다.
// 결과 이미지는 기본으로 코드가 그린 그라데이션 PNG 이고, imagePath 를 주면 그 파일을 그대로 돌려준다(화면 확인용).
//
//   const comfy = await startMockComfy({ delayMs: 900 });
//   comfy.url → http://127.0.0.1:PORT
//   comfy.state.uploads · comfy.state.prompts · comfy.state.viewed 로 실제 호출을 확인한다.
import http from 'node:http';
import zlib from 'node:zlib';
import { readFileSync } from 'node:fs';
import { COMFY_MODELS, REQUIRED_NODES, QWEN_MODELS } from '../../lib/samdo/comfyui.js';

/* ---------- PNG 만들기(외부 라이브러리 없이) ---------- */

const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}

/* 방처럼 보이는 그라데이션 + 창문 빛 — 시험용 그림이라는 것을 한눈에 알 수 있게 단순하게 그린다. */
export function makePng(w = 768, h = 512) {
  const W = Math.max(8, Math.round(w));
  const H = Math.max(8, Math.round(h));
  const raw = Buffer.alloc((W * 3 + 1) * H);
  let p = 0;
  for (let y = 0; y < H; y++) {
    raw[p++] = 0;
    for (let x = 0; x < W; x++) {
      const v = y / H;
      const u = x / W;
      let r = 226 - v * 46;
      let g = 214 - v * 40;
      let b = 198 - v * 34;
      /* 창문 빛 */
      if (u > 0.56 && u < 0.9 && v > 0.08 && v < 0.52) {
        r += 22; g += 20; b += 16;
      }
      /* 하부 가구 덩어리 */
      if (v > 0.62 && u > 0.04 && u < 0.52) { r -= 46; g -= 52; b -= 48; }
      /* 상부장 */
      if (v > 0.18 && v < 0.42 && u > 0.06 && u < 0.4) { r -= 18; g -= 16; b -= 12; }
      raw[p++] = Math.max(0, Math.min(255, r));
      raw[p++] = Math.max(0, Math.min(255, g));
      raw[p++] = Math.max(0, Math.min(255, b));
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0);
  ihdr.writeUInt32BE(H, 4);
  ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 6 })),
    chunk('IEND', Buffer.alloc(0))
  ]);
}

/* ---------- /object_info 모양 만들기 ---------- */

function objectInfo(opts) {
  const models = Object.assign({}, COMFY_MODELS, opts.models || {});
  const omit = new Set(opts.omitModels || []);
  const list = (key) => (omit.has(key) ? ['other_' + models[key]] : [models[key], 'other_' + models[key]]);
  const info = {
    CheckpointLoaderSimple: { input: { required: { ckpt_name: [list('checkpoint'), {}] } } },
    LoadImage: { input: { required: { image: [['example.png'], {}] } } },
    ImageScaleToTotalPixels: {
      input: { required: { image: ['IMAGE', {}], upscale_method: [['nearest-exact', 'bilinear', 'area', 'bicubic', 'lanczos'], {}], megapixels: ['FLOAT', {}] } }
    },
    CLIPTextEncode: { input: { required: { text: ['STRING', {}] } } },
    KSampler: { input: { required: { model: ['MODEL', {}] } } },
    VAEEncode: { input: { required: { pixels: ['IMAGE', {}], vae: ['VAE', {}] } } },
    VAEDecode: { input: { required: { samples: ['LATENT', {}], vae: ['VAE', {}] } } },
    SaveImage: { input: { required: { images: ['IMAGE', {}] } } },
    ControlNetLoader: { input: { required: { control_net_name: [list('controlnetUnion'), {}] } } },
    SetUnionControlNetType: {
      input: {
        required: { control_net: ['CONTROL_NET', {}] },
        optional: { type: [['auto', 'openpose', 'depth', 'hed/pidi/scribble/ted', 'canny/lineart/anime_lineart/mlsd', 'normal', 'segment', 'tile', 'repaint'], {}] }
      }
    },
    ControlNetApplyAdvanced: {
      input: {
        required: {
          positive: ['CONDITIONING', {}], negative: ['CONDITIONING', {}], control_net: ['CONTROL_NET', {}],
          image: ['IMAGE', {}], strength: ['FLOAT', {}], start_percent: ['FLOAT', {}], end_percent: ['FLOAT', {}]
        },
        optional: { vae: ['VAE', {}] }
      }
    },
    DepthAnythingV2Preprocessor: {
      input: { required: { image: ['IMAGE', {}] }, optional: { ckpt_name: [list('depthAnything'), {}], resolution: ['INT', {}] } }
    },
    CannyEdgePreprocessor: { input: { required: { image: ['IMAGE', {}] } } },
    /* v40.81 — OneFormer ADE20K 영역 인식(controlnet_aux) */
    'OneFormer-ADE20K-SemSegPreprocessor': {
      input: { required: { image: ['IMAGE', {}] }, optional: { ckpt_name: [list('oneFormer'), {}], resolution: ['INT', {}] } }
    },
    /* v40.82 — O:HU 전용 영역 마스크 + 영역별 다시 그리기 */
    OHURegionMask: {
      input: {
        required: {
          segmentation: ['IMAGE', {}], region: [['floor', 'wall', 'ceiling', 'cabinet', 'door', 'counter', 'curtain'], {}],
          tolerance: ['INT', {}], grow: ['INT', {}], feather: ['INT', {}]
        },
        optional: { reference: ['IMAGE', {}] }
      }
    },
    /* v40.85 — 전용 노드 3종(다운라이트 · 조명 보정 · 각도 재투영)
       v40.87 — 실제 ComfyUI 처럼 radius 기본값을 정의에 넣어 둔다(파라미터 대조 시험용).
       opts.downlightRadiusDefault 로 다른 기본값을 흉내 낼 수 있다. */
    OHUDownlight: {
      input: {
        required: { image: ['IMAGE', {}], color_temp: ['INT', {}], brightness: ['FLOAT', {}], radius: ['FLOAT', { default: opts.downlightRadiusDefault != null ? opts.downlightRadiusDefault : 0.13, min: 0.05, max: 0.6, step: 0.01 }] },
        /* v41.1 — 노드 팩 버전 표시 입력. opts.nodesVersion 으로 옛 키트를 흉내 낼 수 있다. */
        optional: { ohu_nodes_version: ['STRING', { default: opts.nodesVersion != null ? opts.nodesVersion : '41.23' }] }
      }
    },
    /* v41.1 — 합성 검사 노드 */
    OHUCompositeGuard: {
      input: {
        required: { destination: ['IMAGE', {}], source: ['IMAGE', {}], mask: ['MASK', {}] },
        optional: { material: ['IMAGE', {}], outside_limit: ['FLOAT', { default: 0.02 }] }
      }
    },
    OHULightAdjust: {
      input: { required: { image: ['IMAGE', {}], color_temp: ['INT', {}], brightness: ['FLOAT', {}] }, optional: { mask: ['MASK', {}] } }
    },
    OHUReprojectView: {
      input: { required: { image: ['IMAGE', {}], depth: ['IMAGE', {}], yaw_deg: ['FLOAT', {}], pitch_deg: ['FLOAT', {}], focal_scale: ['FLOAT', {}] } }
    },
    /* v40.89 — 카메라 후처리(기본값 = '약하게' 프리셋) */
    OHUCameraFinish: {
      input: { required: { image: ['IMAGE', {}], grain: ['FLOAT', { default: 0.012 }], vignette: ['FLOAT', { default: 0.15 }], chroma: ['FLOAT', { default: 1.0 }], corner: ['FLOAT', { default: 0.3 }], contrast: ['FLOAT', { default: 1.02 }], saturation: ['FLOAT', { default: 1.03 }], seed: ['INT', { default: 0 }] } }
    },
    /* v40.88 — SAM 정밀 경계(선택 사항). opts.sam 일 때만 있는 것처럼 흉내 낸다 */
    ...(opts.sam ? {
      SAMPreprocessor: { input: { required: { image: ['IMAGE', {}], resolution: ['INT', { default: 1024 }] } } }
    } : {}),
    DifferentialDiffusion: { input: { required: { model: ['MODEL', {}] } } },
    InpaintModelConditioning: {
      input: {
        required: { positive: ['CONDITIONING', {}], negative: ['CONDITIONING', {}], vae: ['VAE', {}], pixels: ['IMAGE', {}], mask: ['MASK', {}], noise_mask: ['BOOLEAN', {}] }
      }
    },
    ImageCompositeMasked: {
      input: {
        required: { destination: ['IMAGE', {}], source: ['IMAGE', {}], x: ['INT', {}], y: ['INT', {}], resize_source: ['BOOLEAN', {}] },
        optional: { mask: ['MASK', {}] }
      }
    },
    IPAdapterUnifiedLoader: { input: { required: { model: ['MODEL', {}] } } },
    IPAdapterAdvanced: { input: { required: { model: ['MODEL', {}], ipadapter: ['IPADAPTER', {}], image: ['IMAGE', {}] } } },
    IPAdapterModelLoader: { input: { required: { ipadapter_file: [list('ipadapter'), {}] } } },
    CLIPVisionLoader: { input: { required: { clip_name: [[models.clipVision], {}] } } },
    UpscaleModelLoader: { input: { required: { model_name: [list('upscaler'), {}] } } },
    ImageUpscaleWithModel: { input: { required: { upscale_model: ['UPSCALE_MODEL', {}] } } },
    ImageScaleBy: {
      input: { required: { image: ['IMAGE', {}], upscale_method: [['nearest-exact', 'bilinear', 'area', 'bicubic', 'lanczos'], {}], scale_by: ['FLOAT', {}] } }
    }
  };
  /* v40.83 — 고사양 실사 엔진(Qwen-Image-Edit-2511). opts.qwen: 'gguf' | 'fp8' 이면 노드·모델이 깔린 PC 를 흉내 낸다. */
  if (opts.qwen) {
    const Q = QWEN_MODELS;
    info.CLIPLoader = { input: { required: { clip_name: [[Q.textEncoder, 'clip_l.safetensors'], {}], type: [['stable_diffusion', 'qwen_image'], {}] }, optional: { device: [['default', 'cpu'], {}] } } };
    info.VAELoader = { input: { required: { vae_name: [[Q.vae, 'sdxl_vae.safetensors'], {}] } } };
    info.ModelSamplingAuraFlow = { input: { required: { model: ['MODEL', {}], shift: ['FLOAT', {}] } } };
    info.LoraLoaderModelOnly = { input: { required: { model: ['MODEL', {}], lora_name: [[Q.lightning], {}], strength_model: ['FLOAT', {}] } } };
    info.TextEncodeQwenImageEditPlus = {
      input: { required: { clip: ['CLIP', {}], prompt: ['STRING', {}] }, optional: { vae: ['VAE', {}], image1: ['IMAGE', {}], image2: ['IMAGE', {}], image3: ['IMAGE', {}] } }
    };
    info.FluxKontextImageScale = { input: { required: { image: ['IMAGE', {}] } } };
    info.UNETLoader = { input: { required: { unet_name: [opts.qwen === 'gguf' ? ['flux1-dev.safetensors'] : [Q.unetFp8], {}], weight_dtype: [['default', 'fp8_e4m3fn'], {}] } } };
    /* v41.23 — opts.qwen === 'both' 면 FP8·GGUF 본체가 둘 다 있는 PC 를 흉내 낸다(VRAM 선택 시험용) */
    if (opts.qwen === 'gguf' || opts.qwen === 'both') info.UnetLoaderGGUF = { input: { required: { unet_name: [[Q.unetGguf], {}] } } };
  }
  /* v41.2 — 울트라 실사 단계. opts.ultra: true 면 전부, 배열이면 그 단계만.
     finish 단계의 OHUCameraFinish 는 기본 노드 목록에 이미 들어 있다(전용 노드 5종). */
  if (opts.ultra) {
    const Q = QWEN_MODELS;
    const want = (k) => opts.ultra === true || (Array.isArray(opts.ultra) && opts.ultra.indexOf(k) >= 0);
    const addTo = (node, field, file) => { if (info[node]) info[node].input.required[field][0].push(file); };
    if (want('realLora')) addTo('LoraLoaderModelOnly', 'lora_name', Q.realLora);
    if (want('zimage')) {
      addTo('UNETLoader', 'unet_name', Q.zUnet); addTo('CLIPLoader', 'clip_name', Q.zClip); addTo('VAELoader', 'vae_name', Q.zVae);
      info.ModelPatchLoader = { input: { required: { name: [[Q.zControl], {}] } } };
      info.QwenImageDiffsynthControlnet = { input: { required: { model: ['MODEL', {}], model_patch: ['MODEL_PATCH', {}], vae: ['VAE', {}], image: ['IMAGE', {}], strength: ['FLOAT', {}] }, optional: { mask: ['MASK', {}] } } };
      info.Canny = { input: { required: { image: ['IMAGE', {}], low_threshold: ['FLOAT', {}], high_threshold: ['FLOAT', {}] } } };
      info.ConditioningZeroOut = { input: { required: { conditioning: ['CONDITIONING', {}] } } };
    }
    if (want('seedvr2')) {
      addTo('UNETLoader', 'unet_name', Q.seedUnet); addTo('VAELoader', 'vae_name', Q.seedVae);
      info.SeedVR2Preprocess = { input: { required: { resized_images: ['IMAGE', {}] } } };
      info.SeedVR2Conditioning = { input: { required: { model: ['MODEL', {}], vae_conditioning: ['LATENT', {}] } } };
      info.SeedVR2PostProcessing = { input: { required: { images: ['IMAGE', {}], original_resized_images: ['IMAGE', {}], color_correction_method: [['none', 'lab', 'wavelet'], {}] } } };
      info.VAEEncodeTiled = { input: { required: { pixels: ['IMAGE', {}], vae: ['VAE', {}], tile_size: ['INT', {}], overlap: ['INT', {}], temporal_size: ['INT', {}], temporal_overlap: ['INT', {}] } } };
      info.VAEDecodeTiled = { input: { required: { samples: ['LATENT', {}], vae: ['VAE', {}], tile_size: ['INT', {}], overlap: ['INT', {}], temporal_size: ['INT', {}], temporal_overlap: ['INT', {}] } } };
    }
  }
  for (const name of opts.omitNodes || []) delete info[name];
  /* 노드 팩 판이 달라 required 입력이 늘어난 상황을 흉내 낸다. */
  for (const [node, keys] of Object.entries(opts.requireInputs || {})) {
    if (!info[node]) continue;
    info[node].input = info[node].input || {};
    info[node].input.required = info[node].input.required || {};
    for (const k of keys) info[node].input.required[k] = ['STRING', {}];
  }
  for (const n of REQUIRED_NODES) if (!info[n.name] && !opts.omitNodes?.includes(n.name)) info[n.name] = { input: { required: {} } };
  return info;
}

/* ---------- 서버 ---------- */

function readMultipartName(buf) {
  const text = buf.toString('latin1');
  const m = text.match(/filename="([^"]*)"/);
  return m ? m[1] : '';
}

export async function startMockComfy(opts = {}) {
  const delayMs = Number.isFinite(opts.delayMs) ? opts.delayMs : 900;
  const state = {
    uploads: [],
    prompts: [],
    viewed: [],
    requests: [],
    historyCalls: 0
  };
  const jobs = new Map();
  const info = objectInfo(opts);
  const resultPng = opts.imagePath ? readFileSync(opts.imagePath) : makePng(opts.width || 768, opts.height || 512);
  let counter = 0;

  const server = http.createServer((req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    const path = url.pathname;
    state.requests.push({ at: Date.now(), method: req.method, path });
    const json = (body, status = 200) => {
      res.statusCode = status;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify(body));
    };

    if (path === '/system_stats') {
      return json({
        system: { os: 'nt', ram_total: 34359738368, ram_free: 17179869184, comfyui_version: '0.3.40', python_version: '3.11.9', pytorch_version: '2.5.1' },
        devices: [{
          name: opts.gpu || 'NVIDIA GeForce RTX 4070',
          type: 'cuda', index: 0,
          vram_total: 12884901888, vram_free: 9663676416,
          torch_vram_total: 12884901888, torch_vram_free: 9663676416
        }]
      });
    }

    if (path === '/object_info' || path.startsWith('/object_info/')) {
      const one = path.slice('/object_info/'.length);
      /* 실제 ComfyUI 처럼 { 노드이름: 정의 } 로 돌려준다(없으면 빈 객체). */
      if (one) { const nm = decodeURIComponent(one); return json(info[nm] ? { [nm]: info[nm] } : {}); }
      return json(info);
    }

    if (path === '/upload/image' && req.method === 'POST') {
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        if (opts.failUpload) return json({ error: 'simulated upload failure' }, 500);
        const buf = Buffer.concat(chunks);
        const name = readMultipartName(buf) || 'unnamed.png';
        state.uploads.push({ name, bytes: buf.length, at: Date.now() });
        json({ name, subfolder: '', type: 'input' });
      });
      return;
    }

    if (path === '/prompt' && req.method === 'POST') {
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        let body = null;
        try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch (e) { body = null; }
        const prompt = (body && body.prompt) || {};
        const nodes = Object.keys(prompt).map((k) => prompt[k] && prompt[k].class_type).filter(Boolean);
        if (!nodes.length) return json({ error: 'prompt is empty', node_errors: {} }, 400);
        if (opts.failPrompt) return json({ error: 'simulated prompt rejection', node_errors: { 99: 'SaveImage missing' } }, 400);
        /* v41.1 — 특정 노드 클래스가 없는 PC 흉내: 실제 ComfyUI 처럼 400 + node_errors 로 거절한다(fail-soft 시험용) */
        const reject = (opts.rejectNodes || []).filter((t) => nodes.includes(t));
        if (reject.length) {
          const errs = {};
          for (const [nid, node] of Object.entries(prompt)) {
            if (node && reject.includes(node.class_type)) {
              errs[nid] = { errors: [{ message: 'custom node class not found: ' + node.class_type }], class_type: node.class_type };
            }
          }
          return json({ error: 'prompt_outputs_failed_validation', node_errors: errs }, 400);
        }
        counter += 1;
        const id = 'mock-' + counter.toString().padStart(4, '0') + '-' + Math.random().toString(36).slice(2, 7);
        jobs.set(id, {
          id, at: Date.now(), doneAt: Date.now() + delayMs,
          prompt, nodes,
          filename: 'ohau_' + String(counter).padStart(5, '0') + '_.png'
        });
        state.prompts.push({ id, at: Date.now(), nodes, prompt });
        json({ prompt_id: id, number: counter, node_errors: {} });
      });
      return;
    }

    if (path.startsWith('/history/')) {
      state.historyCalls += 1;
      const id = decodeURIComponent(path.slice('/history/'.length));
      const job = jobs.get(id);
      if (!job) return json({});
      if (opts.failExec) {
        return json({ [id]: { status: { status_str: 'error', completed: false, messages: [['execution_error', { exception_message: 'CUDA out of memory (simulated)' }]] }, outputs: {} } });
      }
      if (Date.now() < job.doneAt) {
        return json({ [id]: { status: { status_str: 'success', completed: false, messages: [] }, outputs: {} } });
      }
      const outputs = { 99: { images: [{ filename: job.filename, subfolder: 'ohau', type: 'output' }] } };
      /* v40.87 — 영역 마스크 노드의 coverage 출력 흉내. opts.regionCoverage = { floor: 0.42 } 로 값을 정하고,
         opts.noRegionCoverage = true 면 출력 자체를 안 남긴다(수집 실패 상황 재현). */
      if (!opts.noRegionCoverage) {
        for (const [nid, node] of Object.entries(job.prompt || {})) {
          if (!node || node.class_type !== 'OHURegionMask') continue;
          const region = String((node.inputs || {}).region || '');
          let cov = opts.regionCoverage && region in opts.regionCoverage ? Number(opts.regionCoverage[region]) : NaN;
          if (!Number.isFinite(cov)) {
            let hsum = 0;
            for (const ch of region) hsum = (hsum * 31 + ch.charCodeAt(0)) >>> 0;
            cov = 0.15 + (hsum % 500) / 1000;
          }
          outputs[nid] = { coverage: [cov] };
        }
      }
      /* v41.1 — 합성 검사 노드의 보고 문자열 흉내. opts.guardReport = { outside, drift, status } 로 값을 정한다. */
      if (!opts.noGuardReport) {
        const gr = opts.guardReport || {};
        for (const [nid, node] of Object.entries(job.prompt || {})) {
          if (!node || node.class_type !== 'OHUCompositeGuard') continue;
          const outside = gr.outside != null ? gr.outside : 0.0041;
          const drift = gr.drift === null ? '-' : (gr.drift != null ? gr.drift : 6.2);
          const status = gr.status || 'ok';
          outputs[nid] = { text: ['outside_change=' + outside + ' color_drift=' + drift + ' status=' + status] };
        }
      }
      return json({ [id]: { status: { status_str: 'success', completed: true, messages: [] }, outputs } });
    }

    if (path === '/view') {
      state.viewed.push({ filename: url.searchParams.get('filename'), subfolder: url.searchParams.get('subfolder'), type: url.searchParams.get('type') });
      res.statusCode = 200;
      res.setHeader('Content-Type', 'image/png');
      res.end(resultPng);
      return;
    }

    return json({ error: 'not found' }, 404);
  });

  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  return {
    url: 'http://127.0.0.1:' + port,
    port,
    state,
    objectInfo: info,
    png: resultPng,
    async close() { await new Promise((r) => server.close(() => r())); }
  };
}
