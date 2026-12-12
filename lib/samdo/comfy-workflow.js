// O:HU 렌더링 워크플로 생성기 v4 (ComfyUI API 형식) — v40.82 대표님 v4 패키지 그대로
// -----------------------------------------------------------------------------
// 고객제안서의 공간 사진(스케치업/현장)과 그 공간에 고른 마감재들을 받아
// ComfyUI /prompt 로 보낼 그래프를 만든다.
//
//  · 구조 고정   : ControlNet Union ProMax — Depth + Canny (모드에 따라 세기 다름)
//  · 자재 자동 인식: OneFormer ADE20K 로 사진을 바닥/벽/천장/가구/문… 영역으로 나누고,
//                  각 마감재를 자기 영역에만 IP-Adapter(style transfer)로 입힌다.
//  · 영역별 재그리기: 1차 결과에서 자재가 들어갈 영역만 다시 그린다(인페인팅).
//                  그 영역 전용 프롬프트("바닥: 오크 헤링본 강마루")와 그 자재 사진만 걸고,
//                  다 그린 뒤 마스크 밖은 1차 결과 그대로 합성 → 구조·다른 영역은 안 바뀜.
//  · 고화질      : RealESRGAN_x4plus 로 키운 뒤 Union "tile" 로 구조를 붙잡은 채 디테일 재생성
//
// PC 키트의 ohu_nodes(O:HU 영역 마스크 노드)가 필요하다.
//
// 서버(api/)와 브라우저 어디서나 쓸 수 있도록 외부 의존성 없음.
// -----------------------------------------------------------------------------

import { texturePhraseEn, texturePhraseKo, roughnessPhraseEn } from './texture.js';

/* v41.0 — 상업 라이선스 기준으로 모델 교체 (조사: docs/engine-v41-research.md)
   · depthAnything: Large(vitl)는 CC BY-NC(비상업)이라 Small(vits, Apache-2.0)로 교체.
     깊이는 구조 고정용 조건 이미지로만 쓰며 1024 해상도에서 Small로 충분한 영역.
   · upscaler: 4x-UltraSharp 는 CC BY-NC-SA(비상업)이라 RealESRGAN_x4plus(BSD-3)로 교체.
     둘 다 ESRGAN 계열이라 ImageUpscaleWithModel 노드는 그대로 쓴다. */
export const MODELS = {
  checkpoint: 'juggernautXL_v9.safetensors',
  controlnetUnion: 'controlnet-union-sdxl-1.0-promax.safetensors',
  depthAnything: 'depth_anything_v2_vits.pth',
  upscaler: 'RealESRGAN_x4plus.pth',
};

/* v41.0 — 워크플로 단계 분리(A~E). ComfyUI 제출은 단일 그래프 1회라, 분리는
   "기능별 코드 구획 + 단계 메타데이터(info.stages)"로 반영한다. 그래프 실행 순서는
   노드 의존성을 따르고, 단계는 기능 분류다 (조사: docs/engine-v41-research.md).
   E(업스케일) 소속 노드가 C(디테일)의 입력 준비를 겸하는 지점이 있다. */
export const WORKFLOW_STAGES = [
  { key: 'A', label: '분석·구조 추출' },
  { key: 'B', label: '실사 생성' },
  { key: 'C', label: '재질·디테일' },
  { key: 'D', label: '조명·색감' },
  { key: 'E', label: '업스케일·복원' },
];

// 화질 단계 — 기존 앱의 기본/고화질/초고화질과 같은 키
// v40.89 — detailSteps/detailDenoise: 2차(tile) 뒤에 얹는 3차 미세 디테일 패스.
//   denoise 는 배치를 바꿀 수 있는 하한(≈0.3)보다 낮아 구조는 latent 가 붙잡고
//   표면 질감(타일 줄눈·원목 결·천 조직)만 다시 그리는 구간이다. basic 은 속도 우선이라 생략.
// v41.1 — detailDenoise 를 high 0.22→0.20 · ultra 0.25→0.22 로 보수적으로 낮췄다.
//   3차 패스의 목적은 질감 "생성"이 아니라 이미 있는 질감의 정리인데, denoise 가 높을수록
//   재생성 비율이 커져 원본에 없던 미세 패턴(과도한 AI 질감·인위적 선명도)이 생긴다.
//   스텝 수는 그대로 두어 정리 효과는 유지하고, 바꾸는 폭만 줄인다. (실측 비교는 GPU 필요 — 별도 과제)
export const QUALITY = {
  basic: { label: '기본', steps: 26, hiresScale: 1.0, hiresSteps: 12, hiresDenoise: 0.3, inpaintSteps: 0, detailSteps: 0, detailDenoise: 0 },
  high: { label: '고화질', steps: 30, hiresScale: 1.5, hiresSteps: 20, hiresDenoise: 0.4, inpaintSteps: 24, detailSteps: 12, detailDenoise: 0.2 },
  ultra: { label: '초고화질', steps: 30, hiresScale: 1.75, hiresSteps: 24, hiresDenoise: 0.4, inpaintSteps: 28, finalLongSide: 3072, detailSteps: 16, detailDenoise: 0.22 },
};

/* v41.1 — 구조 부스트 배율. 구조 일치율이 기준 미달일 때 자동 재시도에서만 쓴다.
   Depth·Canny strength 와 end_percent 에 곱하고 1.0 에서 자른다 — 구조 조건을
   "한 단계" 세게 거는 것이 목적이라, denoise(생성 자유도)는 건드리지 않는다. */
export const CN_BOOST_SCALE = 1.15;

// 모드 — 실사 우선 / 구조 우선(제안서처럼 배치가 틀리면 안 될 때)
// v40.89 — photo 는 '실사 밸런스'로 재조정: 구조 ControlNet 은 선·큰 형태만 잡고 질감은 푼다.
//   · depth 0.75/0.8 → 0.65/0.7: depth 맵은 면이 뭉개져 있어 후반까지 세게 걸면 표면이
//     그 면을 따라가 플라스틱처럼 된다. 큰 형태는 샘플링 초반 70%에서 이미 정해진다.
//   · canny 0.55/0.65 → 0.5/0.55: 선(윤곽·줄눈)은 배치만 잡으면 되고, 후반까지 걸면
//     질감이 선에 갇혀 이중선·스티커 느낌이 난다. 선 위주 = 약하게 + 일찍 끊기.
//   · tile 0.5 → 0.45: 3차 미세 패스가 질감을 맡으므로 2차는 구조 유지에 집중한다.
//     tile 을 세게 걸면 같은 무늬가 반복되는 타일링 티가 난다(end 0.9 는 유지).
//   · denoise 0.9 · inpaintDenoise 0.7 은 실사 우선의 핵심이라 그대로 둔다.
export const MODES = {
  photo: {
    label: '실사 우선',
    denoise: 0.9,
    depth: { strength: 0.65, end: 0.7 },
    canny: { strength: 0.5, end: 0.55 },
    tile: { strength: 0.45, end: 0.9 },
    inpaintDenoise: 0.7,
  },
  structure: {
    label: '구조 우선',
    denoise: 0.75,
    depth: { strength: 0.85, end: 0.9 },
    canny: { strength: 0.7, end: 0.85 },
    tile: { strength: 0.7, end: 1.0 },
    inpaintDenoise: 0.6,
  },
};

// v40.85 — 다른 각도로 보기. 'top' 은 재투영 없음(기존과 동일). yaw 양수 = 왼쪽에서 보는 방향.
export const VIEW_ANGLES = {
  top: { label: '탑뷰', yaw: 0, pitch: 0, prompt: '' },
  eye: { label: '눈높이', yaw: 0, pitch: -18, prompt: 'eye-level view, camera at standing height looking straight into the room' },
  left: { label: '왼쪽에서', yaw: 20, pitch: -8, prompt: 'view from the left side of the room at a slight angle, eye-level' },
  right: { label: '오른쪽에서', yaw: -20, pitch: -8, prompt: 'view from the right side of the room at a slight angle, eye-level' },
  door: { label: '문 앞', yaw: 12, pitch: -14, prompt: 'eye-level view from the doorway looking into the room' },
};

// v40.85 — 조명색 프리셋(앱 UI와 같은 값)
export const LIGHT_PRESETS = [
  { kelvin: 2700, label: '전구색', en: 'warm 2700K tungsten light' },
  { kelvin: 3500, label: '온백색', en: 'warm white 3500K light' },
  { kelvin: 4000, label: '주백색', en: 'neutral white 4000K light' },
  { kelvin: 5000, label: '주광색', en: 'daylight white 5000K light' },
];

const clampNum = (v, lo, hi, dflt) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : dflt;
};

/* v40.86 — 다운라이트 빛 번짐 기본 반경(3인치 규격). v40.87 — 스케일 추정이 있으면 그 값으로 바꾼다. */
export const DOWNLIGHT_RADIUS_DEFAULT = 0.13;
export const DOWNLIGHT_RADIUS_MIN = 0.05;
export const DOWNLIGHT_RADIUS_MAX = 0.6;

/* v40.89 — 카메라 후처리(OHUCameraFinish) 강도 프리셋. 노드 기본값 = low 와 같다.
   수치 근거: 그레인은 실사진 센서 노이즈(휘도 대비 1~3%), 비네트는 f/8 건축사진에서
   티 나지 않는 범위(개방 렌즈의 30~50%보다 낮게), 색수차는 대각 0.05~0.15%(2000px→1~3px),
   톤은 원본을 해치지 않는 소폭(대비 +2~7% · 채도 +3~10%). */
export const CAMERA_FINISH_LEVELS = {
  low: { label: '약하게', grain: 0.012, vignette: 0.15, chroma: 1.0, corner: 0.3, contrast: 1.02, saturation: 1.03 },
  medium: { label: '보통', grain: 0.02, vignette: 0.25, chroma: 1.8, corner: 0.5, contrast: 1.04, saturation: 1.06 },
  high: { label: '강하게', grain: 0.032, vignette: 0.35, chroma: 3.0, corner: 0.7, contrast: 1.07, saturation: 1.1 },
};
export const CAMERA_FINISH_DEFAULT_LEVEL = 'low';

/** v40.85 각도·조명 파라미터 정리 — 앱·서버·시험이 같은 기본값을 쓴다. */
export function normalizeViewLight(o = {}) {
  const viewAngle = VIEW_ANGLES[o.viewAngle] ? String(o.viewAngle) : 'top';
  const base = VIEW_ANGLES[viewAngle];
  /* v40.88 — 카메라 추정이 정한 pitch 미세 보정(재투영 각도만 바꾼다) */
  const pitchDeg = Number(o.pitchDeg);
  const view = Number.isFinite(pitchDeg) && viewAngle !== 'top'
    ? { ...base, pitch: Math.round(clampNum(pitchDeg, -60, 30, base.pitch) * 10) / 10 }
    : base;
  /* v40.89 — 카메라 후처리: 기본 켬 · 약하게. 끄면 그래프에 노드를 붙이지 않는다. */
  const cameraFinishLevel = CAMERA_FINISH_LEVELS[o.cameraFinishLevel] ? String(o.cameraFinishLevel) : CAMERA_FINISH_DEFAULT_LEVEL;
  return {
    viewAngle,
    view,
    lightTempK: Math.round(clampNum(o.lightTempK, 2700, 6500, 3500)),
    lightBrightness: clampNum(o.lightBrightness, 0.4, 2.0, 1.0),
    downlight: o.downlight !== false,
    downlightRadius: clampNum(o.downlightRadius ?? o.radius, DOWNLIGHT_RADIUS_MIN, DOWNLIGHT_RADIUS_MAX, DOWNLIGHT_RADIUS_DEFAULT),
    cameraFinish: o.cameraFinish !== false,
    cameraFinishLevel,
    cameraFinishParams: CAMERA_FINISH_LEVELS[cameraFinishLevel],
  };
}

function lightPromptText(vl) {
  const preset = LIGHT_PRESETS.reduce((best, p) =>
    (Math.abs(p.kelvin - vl.lightTempK) < Math.abs(best.kelvin - vl.lightTempK) ? p : best), LIGHT_PRESETS[1]);
  const bits = [];
  if (vl.downlight) bits.push(vl.viewAngle === 'top' ? 'soft pools of light on the floor below the marked ceiling positions, no light fixtures, no glowing discs, no wall sconces' : 'recessed ceiling downlights exactly at the marked ceiling positions, soft pools of light on the floor and walls below them, no wall sconces');
  bits.push(preset.en);
  if (vl.lightBrightness >= 1.25) bits.push('bright and luminous');
  else if (vl.lightBrightness <= 0.75) bits.push('soft dim evening mood');
  return bits.join(', ');
}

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
  ['cabinet', /싱크대|주방가구|상부장|하부장|욕실장|거울장|붙박이|수납|신발장|드레스룸|가구|장롱|cabinet|wardrobe|furniture/i],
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
  'extra furniture, changed layout, duplicate fixtures, extra sink, missing objects, ' +
  'arrows, dimension lines, annotation text, oversaturated, watermark, text, logo, people';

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
 * @param {boolean} [o.inpaint]   영역별 재그리기. 기본: 기본 화질이면 끔, 그 외 켬
 * @param {'top'|'eye'|'left'|'right'|'door'} [o.viewAngle='top']  다른 각도로 보기
 * @param {number} [o.lightTempK=3500]   조명 색온도 2700~6500
 * @param {number} [o.lightBrightness=1.0] 조명 밝기 0.4~2.0
 * @param {boolean} [o.downlight=true]  천장 표시 위치 그대로 다운라이트
 * @param {number} [o.downlightRadius=0.13]  빛 웅덩이 반경(짧은 변 대비 0.05~0.6) — v40.87 스케일 추정이 정한다
 * @param {boolean} [o.cameraFinish=true]  v40.89 카메라 후처리(그레인·비네트·색수차·톤). 끄면 노드를 붙이지 않는다
 * @param {'low'|'medium'|'high'} [o.cameraFinishLevel='low']  카메라 후처리 강도
 * @param {number} [o.cnScale=1]  v41.1 구조 부스트 배율(Depth·Canny 강도·종료 지점에만 곱한다)
 * @param {boolean} [o.compositeGuard=true]  v41.1 영역 합성 검사(OHUCompositeGuard). 끄면 일반 합성 노드를 쓴다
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
  const vl = normalizeViewLight(o);
  /* v41.1 — 구조 부스트: Depth·Canny 만 한 단계 세게(1.0 상한). tile·denoise 는 그대로 둔다. */
  const cnScale = Number.isFinite(Number(o.cnScale)) && Number(o.cnScale) > 0 ? Number(o.cnScale) : 1;
  const scaleCn = (v) => cnScale === 1 ? v : {
    strength: Math.min(1, Math.round(v.strength * cnScale * 1000) / 1000),
    end: Math.min(1, Math.round(v.end * cnScale * 1000) / 1000),
  };
  const ms = { ...m, depth: scaleCn(m.depth), canny: scaleCn(m.canny) };

  const g = {};
  let n = 100;
  /* v41.0 — 단계 기록: add 되는 노드를 현재 단계에 귀속시킨다 */
  let curStage = 'A';
  const stageNodes = { A: [], B: [], C: [], D: [], E: [] };
  const add = (class_type, inputs, title) => {
    const id = String(n++);
    g[id] = { class_type, inputs, _meta: { title } };
    stageNodes[curStage].push(id);
    return id;
  };
  const out = (id, i = 0) => [id, i];
  const stagesInfo = () => WORKFLOW_STAGES
    .filter((s) => stageNodes[s.key].length)
    .map((s) => ({ key: s.key, label: s.label, nodes: stageNodes[s.key].length }));

  // ── 불러오기
  const ckpt = add('CheckpointLoaderSimple', { ckpt_name: MODELS.checkpoint }, '체크포인트');
  const MODEL = out(ckpt, 0), CLIP = out(ckpt, 1), VAE = out(ckpt, 2);
  const src = add('LoadImage', { image: o.source }, '공간 사진');
  const img = add('ImageScaleToTotalPixels', { image: out(src), upscale_method: 'lanczos', megapixels: 1.0, resolution_steps: 1 }, '1MP 리사이즈');

  // ── v40.85 천장 다운라이트: 노란 천장 표시 위치에 빛 웅덩이를 심어 조건 이미지로 쓴다
  const condImg = vl.downlight
    ? add('OHUDownlight', { image: out(img), color_temp: vl.lightTempK, brightness: 1.0, radius: vl.downlightRadius, top_view: vl.viewAngle === 'top' }, '천장 표시 위치 다운라이트')
    : img;

  // ── 마감재 → 영역
  const mats = (o.materials || []).filter((x) => x && x.image).slice(0, 6).map((x) => ({
    ...x, region: classifyMaterial(x),
  }));

  // ── 프롬프트 (v40.87 — 자재 글자에 질감 단서가 있으면 함께 적는다)
  const matText = mats
    .map((x) => {
      const what = clean(x.prompt || x.name);
      if (!what) return '';
      const tex = [texturePhraseEn(x), roughnessPhraseEn(x)].filter(Boolean).join(', ');
      const withTex = tex ? `${what}, ${tex}` : what;
      return x.region ? `${REGIONS[x.region].en}: ${withTex}` : withTex;
    })
    .filter(Boolean).join(', ');
  const positive = [BASE_POSITIVE, vl.view.prompt, matText, lightPromptText(vl), clean(o.lighting), clean(o.extra)].filter(Boolean).join(', ');
  const negative = [BASE_NEGATIVE, clean(o.remove)].filter(Boolean).join(', ');
  const pos = add('CLIPTextEncode', { clip: CLIP, text: positive }, '긍정 프롬프트');
  const neg = add('CLIPTextEncode', { clip: CLIP, text: negative }, '부정 프롬프트');

  // ── 구조 고정 (Depth + Canny)
  /* v41.12 — Depth Anything 3(Apache-2.0, PozzettiAndrea 노드팩 MIT): PC 에 팩이 있고
     DA3-Small/Base 모델이 감지됐을 때(o.depthV3Model)만 V2 Small 자리를 대신한다.
     출력 계약(depth IMAGE, V2-Style 정규화)이 같아 아래 재투영·ControlNet 배선은 그대로다. */
  const depth = o.depthV3Model
    ? (() => {
        const da3m = add('DownloadAndLoadDepthAnythingV3Model', { model: String(o.depthV3Model) }, '깊이 모델 DA3');
        return add('DepthAnything_V3', { images: out(condImg), da3_model: out(da3m), normalization_mode: 'V2-Style' }, '깊이 추출 (DA3)');
      })()
    : add('DepthAnythingV2Preprocessor', { image: out(condImg), ckpt_name: MODELS.depthAnything, resolution: 1024 }, '깊이 추출');

  // ── v40.85 다른 각도로 보기: 깊이로 이미지를 새 시점으로 재투영하고, 깊이 지도도 같은 각도로 옮긴다
  let baseImg = condImg;
  let depthImg = depth;
  if (vl.viewAngle !== 'top') {
    baseImg = add('OHUReprojectView', {
      image: out(condImg), depth: out(depth),
      yaw_deg: vl.view.yaw, pitch_deg: vl.view.pitch, focal_scale: 1.0,
    }, `각도 재투영 (${vl.view.label})`);
    depthImg = add('OHUReprojectView', {
      image: out(depth), depth: out(depth),
      yaw_deg: vl.view.yaw, pitch_deg: vl.view.pitch, focal_scale: 1.0,
    }, '깊이 지도도 같은 각도로');
  }
  const canny = add('CannyEdgePreprocessor', { image: out(baseImg), low_threshold: 80, high_threshold: 180, resolution: 1024 }, '선 추출');
  const cn = add('ControlNetLoader', { control_net_name: MODELS.controlnetUnion }, 'ControlNet Union');
  const cnDepth = add('SetUnionControlNetType', { control_net: out(cn), type: 'depth' }, 'Union: depth');
  const cnCanny = add('SetUnionControlNetType', { control_net: out(cn), type: 'canny/lineart/anime_lineart/mlsd' }, 'Union: canny');
  const cnTile = add('SetUnionControlNetType', { control_net: out(cn), type: 'tile' }, 'Union: tile');

  const a1 = add('ControlNetApplyAdvanced', {
    positive: out(pos), negative: out(neg), control_net: out(cnDepth), image: out(depthImg),
    strength: ms.depth.strength, start_percent: 0, end_percent: ms.depth.end, vae: VAE,
  }, `Depth ${ms.depth.strength}`);
  const a2 = add('ControlNetApplyAdvanced', {
    positive: out(a1, 0), negative: out(a1, 1), control_net: out(cnCanny), image: out(canny),
    strength: ms.canny.strength, start_percent: 0, end_percent: ms.canny.end, vae: VAE,
  }, `Canny ${ms.canny.strength}`);

  // ── 자재: 영역별 IP-Adapter
  let model = MODEL;
  const applied = [];
  let ipl = null, seg = null;
  const maskOf = {};
  /* v41.12 — 텍스트 검출 마스크(GroundingDINO → SAM 2.1, ComfyUI-Grounding 팩 · MIT/Apache-2.0).
     로더 2개는 한 번만 만들고 영역마다 검출+분할만 반복한다. 돌려주는 것은 SAM 마스크
     노드 id — OHURegionMask 와 같은 자리(출력 0 = MASK)에 그대로 꽂힌다. */
  let gLoader = null, sLoader = null;
  const groundedMask = (region) => {
    if (!gLoader) gLoader = add('GroundingModelLoader', { model: String(o.groundingModel) }, '영역 검출 모델');
    if (!sLoader) sLoader = add('DownLoadSAM2Model', { model: String(o.sam2Model), segmentor: 'single_image', device: 'cuda', precision: 'fp16' }, 'SAM 2.1 모델');
    const det = add('GroundingDetector', {
      model: out(gLoader), image: out(baseImg), prompt: REGIONS[region].en, confidence_threshold: 0.35,
    }, `${REGIONS[region].label} 검출`);
    return add('Sam2Segment', {
      sam2_model: out(sLoader), image: out(baseImg), bboxes: out(det, 0),
    }, `${REGIONS[region].label} 정밀 마스크 (SAM2)`);
  };
  const regionMask = (region) => {
    if (maskOf[region]) return maskOf[region];
    /* v41.0 — 영역 마스크는 어느 단계에서 처음 필요해지든 A(분석·구조) 소속으로 기록한다 */
    const prev = curStage;
    curStage = 'A';
    const id = o.maskSource === 'grounded'
      ? groundedMask(region)
      : add('OHURegionMask', {
          segmentation: out(seg), region, tolerance: 24, grow: 6, feather: 12, reference: out(baseImg),
        }, `${REGIONS[region].label} 영역 마스크`);
    curStage = prev;
    return (maskOf[region] = id);
  };
  if (mats.length) {
    curStage = 'B'; /* v41.0 — 자재 체인은 B(실사 생성) */
    ipl = add('IPAdapterUnifiedLoader', { model: MODEL, preset: 'PLUS (high strength)' }, 'IP-Adapter 로드');
    model = out(ipl, 0);
    const needSeg = mats.some((x) => x.region);
    /* v40.88 — 마스크 소스: SAM 전처리 노드가 있는 PC 에서는 정밀 경계(SAM)를 우선 쓰고,
       없으면 OneFormer 로 떨어진다. 두 노드 다 세그멘테이션 이미지를 돌려준다는 전제로
       OHURegionMask 의 입력 계약(segmentation · region)은 그대로 둔다. */
    /* v41.0 — 영역 인식은 A(분석·구조) 소속. 자재 체인(B)보다 먼저 add 되지만 단계는 A로 기록한다 */
    const prevSeg = curStage;
    curStage = 'A';
    /* v41.12 — grounded 소스면 세그멘테이션 이미지 자체가 필요 없다(영역마다 텍스트로 바로 찾는다) */
    seg = needSeg && o.maskSource !== 'grounded'
      ? (o.maskSource === 'sam'
        ? add('SAMPreprocessor', { image: out(baseImg), resolution: 1024 }, '영역 인식 (SAM 정밀 경계)')
        : add('OneFormer-ADE20K-SemSegPreprocessor', { image: out(baseImg), resolution: 1024 }, '영역 인식 (OneFormer ADE20K)'))
      : null;
    curStage = prevSeg;
    mats.forEach((x, i) => {
      const li = add('LoadImage', { image: x.image }, `자재 ${i + 1}: ${clean(x.name) || x.image}`);
      x.loader = li;
      const weight = typeof x.weight === 'number' ? x.weight : x.region ? 0.7 : 0.4;
      const inputs = {
        model, ipadapter: out(ipl, 1), image: out(li), weight,
        weight_type: 'style transfer', combine_embeds: 'concat',
        start_at: 0, end_at: 0.9, embeds_scaling: 'V only',
      };
      if (x.region) inputs.attn_mask = out(regionMask(x.region), 0);
      const ip = add('IPAdapterAdvanced', inputs, `자재 ${i + 1} → ${x.region ? REGIONS[x.region].label : '전체'}`);
      model = out(ip);
      applied.push({ image: x.image, name: x.name || '', region: x.region, weight, texture: texturePhraseKo(x) });
    });
  }

  // ── 1차 생성 (원본을 latent 로 → 해상도·비율 자동 일치) — v41.0 단계 B
  curStage = 'B';
  const lat = add('VAEEncode', { pixels: out(baseImg), vae: VAE }, '원본 인코드');
  /* v41.0 — 샘플러 근거: Juggernaut XL v9 모델 카드 권장(DPM++ 계열 · CFG 3~7 · 30스텝+) 범위 안.
     1차는 dpmpp_2m_sde(SDE의 확률성이 img2img 질감 재생에 유리) + karras,
     2차·3차(구조 검수 대상)는 재현성을 위해 결정적 dpmpp_2m 을 쓴다. */
  const s1 = add('KSampler', {
    model, positive: out(a2, 0), negative: out(a2, 1), latent_image: out(lat), seed,
    steps: q.steps, cfg: 4.5, sampler_name: 'dpmpp_2m_sde', scheduler: 'karras', denoise: m.denoise,
  }, `1차 실사화 (${m.label})`);
  const d1 = add('VAEDecode', { samples: out(s1), vae: VAE }, '1차 디코드');

  // ── 영역별 재그리기 (인페인팅) — 영역마다 첫 번째 자재로 한 번씩 — v41.0 단계 C
  curStage = 'C';
  let cur = d1;
  const inpainted = [];
  const doInpaint = (o.inpaint ?? q.inpaintSteps > 0) && q.inpaintSteps > 0;
  if (doInpaint) {
    const byRegion = new Map();
    for (const x of mats) if (x.region && !byRegion.has(x.region)) byRegion.set(x.region, x);
    for (const [region, x] of [...byRegion].slice(0, 4)) {
      const mk = regionMask(region);
      const ipOnly = add('IPAdapterAdvanced', {
        model: out(ipl, 0), ipadapter: out(ipl, 1), image: out(x.loader), weight: 0.9,
        weight_type: 'style transfer', combine_embeds: 'concat', start_at: 0, end_at: 1, embeds_scaling: 'V only',
      }, `${REGIONS[region].label} 재그리기용 자재`);
      const dd = add('DifferentialDiffusion', { model: out(ipOnly) }, '경계 자연스럽게');
      const what0 = clean(x.prompt || x.name) || 'new finish material';
      const tex = [texturePhraseEn(x), roughnessPhraseEn(x)].filter(Boolean).join(', ');
      const what = tex ? `${what0}, ${tex}` : what0;
      const rp = add('CLIPTextEncode', {
        clip: CLIP,
        text: `${REGIONS[region].en} made of ${what}, close-up accurate ${REGIONS[region].en} material, ` +
          `correct real-world pattern scale, crisp seams and joints, realistic texture, ${BASE_POSITIVE}`,
      }, `${REGIONS[region].label} 프롬프트`);
      const rd = add('ControlNetApplyAdvanced', {
        positive: out(rp), negative: out(neg), control_net: out(cnDepth), image: out(depthImg),
        strength: ms.depth.strength, start_percent: 0, end_percent: ms.depth.end, vae: VAE,
      }, `${REGIONS[region].label} Depth`);
      const rc = add('ControlNetApplyAdvanced', {
        positive: out(rd, 0), negative: out(rd, 1), control_net: out(cnCanny), image: out(canny),
        strength: ms.canny.strength, start_percent: 0, end_percent: ms.canny.end, vae: VAE,
      }, `${REGIONS[region].label} Canny`);
      const ic = add('InpaintModelConditioning', {
        positive: out(rc, 0), negative: out(rc, 1), vae: VAE, pixels: out(cur), mask: out(mk, 1), noise_mask: true,
      }, `${REGIONS[region].label} 인페인트 준비`);
      const ks = add('KSampler', {
        model: out(dd), positive: out(ic, 0), negative: out(ic, 1), latent_image: out(ic, 2), seed,
        steps: q.inpaintSteps, cfg: 5, sampler_name: 'dpmpp_2m_sde', scheduler: 'karras', denoise: m.inpaintDenoise,
      }, `${REGIONS[region].label} 다시 그리기`);
      const dec = add('VAEDecode', { samples: out(ks), vae: VAE }, `${REGIONS[region].label} 디코드`);
      /* v41.1 — 합성 검사: 다시 그린 결과가 마스크 밖까지 번졌으면 그 영역 결과를 버리고
         합성 전 이미지로 폴백한다(OHUCompositeGuard). 노드가 없는 PC 에서는 제출 단계의
         fail-soft 가 compositeGuard:false 로 다시 만들어 일반 합성으로 진행한다. */
      if (o.compositeGuard !== false) {
        cur = add('OHUCompositeGuard', {
          destination: out(cur), source: out(dec), mask: out(mk, 1), material: out(x.loader),
        }, `${REGIONS[region].label} 합성 검사`);
      } else {
        cur = add('ImageCompositeMasked', {
          destination: out(cur), source: out(dec), x: 0, y: 0, resize_source: false, mask: out(mk, 1),
        }, `${REGIONS[region].label}만 합성`);
      }
      inpainted.push(region);
    }
  }

  // ── 2차: 픽셀 업스케일 → tile ControlNet 으로 구조 붙잡고 디테일
  //    v41.0 — 업스케일 3개 노드는 E(업스케일·복원) 소속으로, tile 디테일의 입력 준비를 겸한다.
  curStage = 'E';
  const upm = add('UpscaleModelLoader', { model_name: MODELS.upscaler }, '업스케일 모델');
  const up4 = add('ImageUpscaleWithModel', { upscale_model: out(upm), image: out(cur) }, '4x 업스케일');
  const upS = add('ImageScaleBy', { image: out(up4), upscale_method: 'lanczos', scale_by: +(q.hiresScale / 4).toFixed(4) }, `${q.hiresScale}배로 맞춤`);
  curStage = 'C';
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

  // ── v40.89 3차 미세 디테일 (high·ultra 만): 같은 tile 조건으로 낮은 denoise 한 번 더.
  //    구조는 latent 가 붙잡고 표면 질감만 다듬는다. basic 은 속도 우선이라 생략한다.
  let detailPass = false;
  if (q.detailSteps > 0) {
    const lat3 = add('VAEEncode', { pixels: out(final), vae: VAE }, '미세 디테일 인코드');
    const s3 = add('KSampler', {
      model, positive: out(t1, 0), negative: out(t1, 1), latent_image: out(lat3), seed,
      steps: q.detailSteps, cfg: 4.5, sampler_name: 'dpmpp_2m', scheduler: 'karras', denoise: q.detailDenoise,
    }, '3차 미세 디테일 (tile)');
    final = add('VAEDecode', { samples: out(s3), vae: VAE }, '미세 디테일 디코드');
    detailPass = true;
  }

  // ── 초고화질: 샘플링 없이 픽셀 업스케일로 최종 긴 변 맞춤 — v41.0 단계 E
  curStage = 'E';
  if (q.finalLongSide && o.size && o.size.width && o.size.height) {
    const long1MP = Math.sqrt(1e6 * Math.max(o.size.width, o.size.height) / Math.min(o.size.width, o.size.height));
    const longNow = long1MP * q.hiresScale;
    const f4 = add('ImageUpscaleWithModel', { upscale_model: out(upm), image: out(final) }, '최종 4x');
    final = add('ImageScaleBy', {
      image: out(f4), upscale_method: 'lanczos', scale_by: +Math.min(1, q.finalLongSide / (longNow * 4)).toFixed(4),
    }, `최종 긴 변 ${q.finalLongSide}px`);
  }
  // ── v40.85 최종 조명 보정: 색온도·밝기를 마지막에 한 번 맞춘다 — v41.0 단계 D (저장 포함)
  curStage = 'D';
  final = add('OHULightAdjust', {
    image: out(final), color_temp: vl.lightTempK, brightness: vl.lightBrightness,
  }, `조명 보정 ${vl.lightTempK}K · 밝기 ${vl.lightBrightness}`);

  // ── v40.89 카메라 후처리: 조명 보정 뒤 · 저장 바로 앞. 끄면 붙이지 않는다.
  if (vl.cameraFinish) {
    const cp = vl.cameraFinishParams;
    final = add('OHUCameraFinish', {
      image: out(final),
      grain: cp.grain, vignette: cp.vignette, chroma: cp.chroma, corner: cp.corner,
      contrast: cp.contrast, saturation: cp.saturation, seed,
    }, `카메라 후처리 (${cp.label})`);
  }

  /* v41.12 — 원본 톤 맞춤(KJNodes ColorMatchV2, color-matcher 통계 전이 · 모델 없음).
     PC 에 노드가 있을 때만(o.colorMatch) 저장 바로 앞에서 원본 사진의 색 분포를 약하게(0.6)
     입힌다. 참조는 원본(condImg) — 렌더가 원본 톤에서 멀어지는 것을 막는 용도. 단계 D. */
  if (o.colorMatch) {
    final = add('ColorMatchV2', {
      image_target: out(final), image_ref: out(condImg), method: 'mkl', strength: 0.6, multithread: true,
    }, '원본 톤 맞춤');
  }

  /* v41.17 — 원본 톤 맞춤(LC Tone Match, MIT · 모델 없음 · 주파수 분리).
     ColorMatchV2 와 같은 자리(저장 바로 앞). 참조는 원본(condImg)을 최종 크기로
     맞춰 쓴다(참조와 결과 크기가 다르면 톤이 번지므로). detail_radius 32(1~2MP 기준)
     기본값. 단계 D. */
  if (o.toneMatch) {
    const tp = (o.toneMatchParams && typeof o.toneMatchParams === 'object') ? o.toneMatchParams : {};
    let tmScale = q.hiresScale;
    if (q.finalLongSide && o.size && o.size.width && o.size.height) {
      const long1MP = Math.sqrt(1e6 * Math.max(o.size.width, o.size.height) / Math.min(o.size.width, o.size.height));
      const longNow = long1MP * q.hiresScale;
      tmScale = q.hiresScale * 4 * Math.min(1, q.finalLongSide / (longNow * 4));
    }
    const tmRef = tmScale > 1.001
      ? add('ImageScaleBy', { image: out(condImg), upscale_method: 'lanczos', scale_by: +tmScale.toFixed(4) }, '톤 맞춤 참조 크기')
      : condImg;
    final = add('LCToneMatch', {
      image: out(final), reference: out(tmRef),
      tone_match: typeof tp.toneMatch === 'number' ? tp.toneMatch : 0.85,
      refinement_strength: typeof tp.refinementStrength === 'number' ? tp.refinementStrength : 0.55,
      detail_radius: typeof tp.detailRadius === 'number' ? tp.detailRadius : 32,
      skin_protect: typeof tp.skinProtect === 'number' ? tp.skinProtect : 0.5,
      split: tp.split || 'guided (no halos)',
    }, '원본 톤 맞춤 (LC)');
  }

  add('SaveImage', { images: out(final), filename_prefix: o.prefix || 'OHU_render' }, '저장');

  return {
    prompt: g,
    info: {
      quality: o.quality || 'high', mode: o.mode || 'photo', seed, materials: applied, inpainted, positive, negative,
      viewAngle: vl.viewAngle, viewLabel: vl.view.label,
      lightTempK: vl.lightTempK, lightBrightness: vl.lightBrightness, downlight: vl.downlight,
      downlightRadius: vl.downlightRadius,
      /* v41.12 — grounded(텍스트 검출+SAM2) 소스 추가 */
      maskSource: o.maskSource === 'sam' ? 'sam' : o.maskSource === 'grounded' ? 'grounded' : 'oneformer',
      /* v41.12 — DA3 깊이 · 원본 톤 맞춤 적용 여부 */
      depthV3: !!o.depthV3Model,
      colorMatch: !!o.colorMatch,
      /* v41.17 — 원본 톤 맞춤(LC Tone Match) 적용 여부 */
      toneMatch: !!o.toneMatch,
      /* v40.89 — 3차 미세 디테일 · 카메라 후처리 */
      detailPass,
      detailSteps: detailPass ? q.detailSteps : 0,
      detailDenoise: detailPass ? q.detailDenoise : 0,
      /* v41.1 — 구조 부스트 배율 · 합성 검사 사용 여부 */
      cnScale,
      compositeGuard: o.compositeGuard !== false,
      cameraFinish: vl.cameraFinish,
      cameraFinishLevel: vl.cameraFinishLevel,
      /* v41.0 — A~E 단계 구성(노드 수) */
      stages: stagesInfo(),
    },
  };
}
