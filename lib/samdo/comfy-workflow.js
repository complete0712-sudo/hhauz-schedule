// O:HU 렌더링 워크플로 생성기 (ComfyUI API 형식)
// -----------------------------------------------------------------------------
// 고객제안서의 공간 사진(스케치업/현장)과 그 공간에 고른 마감재들을 받아
// ComfyUI /prompt 로 보낼 그래프를 만든다.
//
//  · 구조 고정   : ControlNet Union ProMax — Depth + Canny (모드에 따라 세기 다름)
//  · 자재 자동 인식: OneFormer ADE20K 로 사진을 바닥/벽/천장/가구/문… 영역으로 나누고,
//                  각 마감재를 자기 영역에만 IP-Adapter(style transfer)로 입힌다.
//  · 고화질      : 4x-UltraSharp 로 키운 뒤 Union "tile" 로 구조를 붙잡은 채 디테일 재생성
//
// 서버(api/)와 브라우저 어디서나 쓸 수 있도록 외부 의존성 없음.
// -----------------------------------------------------------------------------

export const MODELS = {
  checkpoint: 'juggernautXL_v9.safetensors',
  controlnetUnion: 'controlnet-union-sdxl-1.0-promax.safetensors',
  depthAnything: 'depth_anything_v2_vitl.pth',
  upscaler: '4x-UltraSharp.pth',
};

// 화질 단계 — 기존 앱의 기본/고화질/초고화질과 같은 키
export const QUALITY = {
  basic: { label: '기본', steps: 26, hiresScale: 1.0, hiresSteps: 12, hiresDenoise: 0.3 },
  high: { label: '고화질', steps: 30, hiresScale: 1.5, hiresSteps: 20, hiresDenoise: 0.4 },
  ultra: { label: '초고화질', steps: 30, hiresScale: 1.75, hiresSteps: 24, hiresDenoise: 0.4, finalLongSide: 3072 },
};

// 모드 — 실사 우선 / 구조 우선(제안서처럼 배치가 틀리면 안 될 때)
export const MODES = {
  photo: {
    label: '실사 우선',
    denoise: 0.9,
    depth: { strength: 0.75, end: 0.8 },
    canny: { strength: 0.55, end: 0.65 },
    tile: { strength: 0.5, end: 0.9 },
  },
  structure: {
    label: '구조 우선',
    denoise: 0.75,
    depth: { strength: 0.85, end: 0.9 },
    canny: { strength: 0.7, end: 0.85 },
    tile: { strength: 0.7, end: 1.0 },
  },
};

// ADE20K 팔레트(OneFormer 출력 색) → 앱의 영역
// 색 출처: ADE20K 표준 팔레트 (ControlNet seg 와 같은 색)
export const REGIONS = {
  floor: { label: '바닥', colors: [0x503232 /* floor */, 0xff095c /* rug */], en: 'floor' },
  wall: { label: '벽', colors: [0x787878 /* wall */], en: 'walls' },
  ceiling: { label: '천장', colors: [0x787850 /* ceiling */], en: 'ceiling' },
  cabinet: {
    label: '가구·수납',
    colors: [0xe005ff /* cabinet */, 0xff0747 /* shelf */, 0x07ffff /* wardrobe */, 0x0633ff /* chest of drawers */],
    en: 'cabinets and built-in furniture',
  },
  door: { label: '문', colors: [0x08ff33 /* door */], en: 'doors' },
  counter: { label: '상판·아일랜드', colors: [0xeb0cff /* counter */, 0x00ff29 /* kitchen island */], en: 'countertop' },
  curtain: { label: '커튼·블라인드', colors: [0xff3307 /* curtain */, 0x003dff /* blind */], en: 'curtains' },
};

// 마감재 이름·분류 → 영역. 앞에 있는 규칙이 먼저 이긴다.
const REGION_RULES = [
  ['ceiling', /천장|천정|ceiling/i],
  ['counter', /상판|카운터|아일랜드|counter|worktop/i],
  ['door', /중문|도어|방문|현관문|문틀|door/i],
  ['curtain', /커튼|블라인드|curtain|blind/i],
  ['cabinet', /싱크대|주방가구|상부장|하부장|붙박이|수납|신발장|드레스룸|가구|장롱|cabinet|wardrobe|furniture/i],
  ['floor', /바닥|마루|장판|데코타일|원목|강마루|포세린|카펫|floor|parquet|laminate/i],
  ['wall', /벽|도배|도장|페인트|아트월|wallpaper|wall|paint/i],
];

/** 마감재 하나를 영역으로 분류. 모르면 null (영역 없이 전체에 약하게) */
export function classifyMaterial(material = {}) {
  if (material.region && REGIONS[material.region]) return material.region;
  const text = [material.category, material.name, material.place].filter(Boolean).join(' ');
  for (const [region, re] of REGION_RULES) if (re.test(text)) return region;
  return null;
}

const BASE_POSITIVE =
  'professional architectural interior photography, RAW photo, photorealistic, ' +
  'finished Korean apartment interior after remodeling, soft natural daylight through windows, ' +
  'realistic global illumination, soft shadows, physically accurate reflections, ' +
  'real material textures with fine surface detail, subtle imperfections, high dynamic range, ' +
  'shot on Canon EOS R5, 24mm tilt-shift lens, f/8, sharp focus, ultra detailed, magazine quality';

const BASE_NEGATIVE =
  '3d render, cgi, sketchup, cartoon, illustration, painting, drawing, flat shading, flat colors, ' +
  'plastic texture, black outlines, smooth untextured surfaces, blurry, lowres, noise, jpeg artifacts, ' +
  'distorted lines, warped perspective, bent walls, curved straight lines, deformed furniture, ' +
  'extra furniture, changed layout, oversaturated, watermark, text, logo, people';

const clean = (s) => String(s || '').replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 300);

/**
 * @param {object} o
 * @param {string} o.source             ComfyUI 에 올린 공간 사진 파일명
 * @param {'basic'|'high'|'ultra'} [o.quality='high']
 * @param {'photo'|'structure'} [o.mode='photo']
 * @param {Array<{image:string,name?:string,category?:string,region?:string,weight?:number,prompt?:string}>} [o.materials]
 * @param {{width:number,height:number}} [o.size]  원본 크기 (초고화질 최종 크기 계산용)
 * @param {string} [o.lighting]  조명·분위기 요청
 * @param {string} [o.extra]     추가 요청
 * @param {string} [o.remove]    제거·교체 요청 (부정 프롬프트로)
 * @param {number} [o.seed]
 * @param {string} [o.prefix='OHU_render']
 * @returns {{prompt:object, info:object}}
 */
export function buildOhuWorkflow(o = {}) {
  if (!o.source) throw new Error('source 이미지 파일명이 필요합니다');
  const q = QUALITY[o.quality || 'high'];
  const m = MODES[o.mode || 'photo'];
  if (!q) throw new Error(`알 수 없는 화질: ${o.quality}`);
  if (!m) throw new Error(`알 수 없는 모드: ${o.mode}`);
  const seed = Number.isInteger(o.seed) ? o.seed : Math.floor(Math.random() * 2 ** 31);

  const g = {};
  let n = 100;
  const add = (class_type, inputs, title) => {
    const id = String(n++);
    g[id] = { class_type, inputs, _meta: { title } };
    return id;
  };
  const out = (id, i = 0) => [id, i];

  // ── 불러오기
  const ckpt = add('CheckpointLoaderSimple', { ckpt_name: MODELS.checkpoint }, '체크포인트');
  const MODEL = out(ckpt, 0), CLIP = out(ckpt, 1), VAE = out(ckpt, 2);
  const src = add('LoadImage', { image: o.source }, '공간 사진');
  const img = add('ImageScaleToTotalPixels', { image: out(src), upscale_method: 'lanczos', megapixels: 1.0 }, '1MP 리사이즈');

  // ── 마감재 → 영역
  const mats = (o.materials || []).filter((x) => x && x.image).slice(0, 6).map((x) => ({
    ...x, region: classifyMaterial(x),
  }));

  // ── 프롬프트
  const matText = mats
    .map((x) => {
      const what = clean(x.prompt || x.name);
      if (!what) return '';
      return x.region ? `${REGIONS[x.region].en}: ${what}` : what;
    })
    .filter(Boolean).join(', ');
  const positive = [BASE_POSITIVE, matText, clean(o.lighting), clean(o.extra)].filter(Boolean).join(', ');
  const negative = [BASE_NEGATIVE, clean(o.remove)].filter(Boolean).join(', ');
  const pos = add('CLIPTextEncode', { clip: CLIP, text: positive }, '긍정 프롬프트');
  const neg = add('CLIPTextEncode', { clip: CLIP, text: negative }, '부정 프롬프트');

  // ── 구조 고정 (Depth + Canny)
  const depth = add('DepthAnythingV2Preprocessor', { image: out(img), ckpt_name: MODELS.depthAnything, resolution: 1024 }, '깊이 추출');
  const canny = add('CannyEdgePreprocessor', { image: out(img), low_threshold: 80, high_threshold: 180, resolution: 1024 }, '선 추출');
  const cn = add('ControlNetLoader', { control_net_name: MODELS.controlnetUnion }, 'ControlNet Union');
  const cnDepth = add('SetUnionControlNetType', { control_net: out(cn), type: 'depth' }, 'Union: depth');
  const cnCanny = add('SetUnionControlNetType', { control_net: out(cn), type: 'canny/lineart/anime_lineart/mlsd' }, 'Union: canny');
  const cnTile = add('SetUnionControlNetType', { control_net: out(cn), type: 'tile' }, 'Union: tile');

  const a1 = add('ControlNetApplyAdvanced', {
    positive: out(pos), negative: out(neg), control_net: out(cnDepth), image: out(depth),
    strength: m.depth.strength, start_percent: 0, end_percent: m.depth.end, vae: VAE,
  }, `Depth ${m.depth.strength}`);
  const a2 = add('ControlNetApplyAdvanced', {
    positive: out(a1, 0), negative: out(a1, 1), control_net: out(cnCanny), image: out(canny),
    strength: m.canny.strength, start_percent: 0, end_percent: m.canny.end, vae: VAE,
  }, `Canny ${m.canny.strength}`);

  // ── 자재: 영역별 IP-Adapter
  let model = MODEL;
  const applied = [];
  if (mats.length) {
    const ipl = add('IPAdapterUnifiedLoader', { model: MODEL, preset: 'PLUS (high strength)' }, 'IP-Adapter 로드');
    model = out(ipl, 0);
    const needSeg = mats.some((x) => x.region);
    const seg = needSeg
      ? add('OneFormer-ADE20K-SemSegPreprocessor', { image: out(img), resolution: 1024 }, '영역 인식 (OneFormer ADE20K)')
      : null;
    const maskOf = {};
    const regionMask = (region) => {
      if (maskOf[region]) return maskOf[region];
      let acc = null;
      for (const color of REGIONS[region].colors) {
        const mk = add('ImageColorToMask', { image: out(seg), color }, `${REGIONS[region].label} 색 #${color.toString(16).padStart(6, '0')}`);
        acc = acc
          ? add('MaskComposite', { destination: out(acc), source: out(mk), x: 0, y: 0, operation: 'add' }, `${REGIONS[region].label} 합치기`)
          : mk;
      }
      const grown = add('GrowMask', { mask: out(acc), expand: 6, tapered_corners: true }, `${REGIONS[region].label} 마스크`);
      return (maskOf[region] = grown);
    };
    mats.forEach((x, i) => {
      const li = add('LoadImage', { image: x.image }, `자재 ${i + 1}: ${clean(x.name) || x.image}`);
      const weight = typeof x.weight === 'number' ? x.weight : x.region ? 0.8 : 0.4;
      const inputs = {
        model, ipadapter: out(ipl, 1), image: out(li), weight,
        weight_type: 'style transfer', combine_embeds: 'concat',
        start_at: 0, end_at: 0.9, embeds_scaling: 'V only',
      };
      if (x.region) inputs.attn_mask = out(regionMask(x.region));
      const ip = add('IPAdapterAdvanced', inputs, `자재 ${i + 1} → ${x.region ? REGIONS[x.region].label : '전체'}`);
      model = out(ip);
      applied.push({ image: x.image, name: x.name || '', region: x.region, weight });
    });
  }

  // ── 1차 생성 (원본을 latent 로 → 해상도·비율 자동 일치)
  const lat = add('VAEEncode', { pixels: out(img), vae: VAE }, '원본 인코드');
  const s1 = add('KSampler', {
    model, positive: out(a2, 0), negative: out(a2, 1), latent_image: out(lat), seed,
    steps: q.steps, cfg: 4.5, sampler_name: 'dpmpp_2m_sde', scheduler: 'karras', denoise: m.denoise,
  }, `1차 실사화 (${m.label})`);
  const d1 = add('VAEDecode', { samples: out(s1), vae: VAE }, '1차 디코드');

  // ── 2차: 픽셀 업스케일 → tile ControlNet 으로 구조 붙잡고 디테일
  const upm = add('UpscaleModelLoader', { model_name: MODELS.upscaler }, '업스케일 모델');
  const up4 = add('ImageUpscaleWithModel', { upscale_model: out(upm), image: out(d1) }, '4x 업스케일');
  const upS = add('ImageScaleBy', { image: out(up4), upscale_method: 'lanczos', scale_by: +(q.hiresScale / 4).toFixed(4) }, `${q.hiresScale}배로 맞춤`);
  const t1 = add('ControlNetApplyAdvanced', {
    positive: out(a2, 0), negative: out(a2, 1), control_net: out(cnTile), image: out(upS),
    strength: m.tile.strength, start_percent: 0, end_percent: m.tile.end, vae: VAE,
  }, `Tile ${m.tile.strength}`);
  const lat2 = add('VAEEncode', { pixels: out(upS), vae: VAE }, '고해상도 인코드');
  const s2 = add('KSampler', {
    model, positive: out(t1, 0), negative: out(t1, 1), latent_image: out(lat2), seed,
    steps: q.hiresSteps, cfg: 4.5, sampler_name: 'dpmpp_2m', scheduler: 'karras', denoise: q.hiresDenoise,
  }, '2차 디테일 (tile)');
  let final = add('VAEDecode', { samples: out(s2), vae: VAE }, '최종 디코드');

  // ── 초고화질: 샘플링 없이 픽셀 업스케일로 최종 긴 변 맞춤
  if (q.finalLongSide && o.size && o.size.width && o.size.height) {
    const long1MP = Math.sqrt(1e6 * Math.max(o.size.width, o.size.height) / Math.min(o.size.width, o.size.height));
    const longNow = long1MP * q.hiresScale;
    const f4 = add('ImageUpscaleWithModel', { upscale_model: out(upm), image: out(final) }, '최종 4x');
    final = add('ImageScaleBy', {
      image: out(f4), upscale_method: 'lanczos', scale_by: +Math.min(1, q.finalLongSide / (longNow * 4)).toFixed(4),
    }, `최종 긴 변 ${q.finalLongSide}px`);
  }
  add('SaveImage', { images: out(final), filename_prefix: o.prefix || 'OHU_render' }, '저장');

  return {
    prompt: g,
    info: { quality: o.quality || 'high', mode: o.mode || 'photo', seed, materials: applied, positive, negative },
  };
}
