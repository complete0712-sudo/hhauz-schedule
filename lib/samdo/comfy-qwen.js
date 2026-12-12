// 고화질 엔진 — Qwen-Image-Edit-2511 워크플로 생성기 (ComfyUI API 형식) · v40.83 (이름 v40.84)
// -----------------------------------------------------------------------------
// 대표님 지시 `"2번으로 준비하고"` — SDXL 로는 스케치업 느낌이 남는다. 지시문을 알아듣는 최신 편집 모델로
// "이 그림을 실제 사진으로, 구조는 그대로, 바닥은 그림 2 의 자재로" 를 한 번에 시킨다.
//
// 그래프 뼈대는 ComfyUI 공식 템플릿 `image_qwen_image_edit_2511`(Material Replacement)과 같다:
//   UNETLoader(또는 GGUF) → ModelSamplingAuraFlow(3.1) → [Lightning 4스텝 LoRA]
//   CLIPLoader(qwen_2.5_vl_7b, type qwen_image) · VAELoader(qwen_image_vae)
//   LoadImage → FluxKontextImageScale → TextEncodeQwenImageEditPlus(image1=공간, image2·3=자재) → VAEEncode → KSampler → VAEDecode
// 자재가 3장 이상이면 2장씩 패스를 이어 붙인다(그림 1 = 앞 패스 결과). 최대 3패스(자재 6장).
// 마지막에 RealESRGAN_x4plus 로 키워 화질 단계 크기로 맞춘다.
//
// v41.2 — 울트라 실사 단계 이식(갈라진 v40.84 개발본에서). PC 에 깔려 있는 단계만 자동으로 잇는다:
//   ① 실사 LoRA(Anything2Real 2601 A) — Qwen 이 "사진" 쪽으로 더 기울게(지시문도 공식 형식 `change the picture 1 to realistic photograph,`)
//   ② Z-Image-Turbo 다듬기 — 실사 표현이 강한 모델이 Canny(Fun Union ControlNet)로 구조를 잠근 채 denoise 0.32 로 질감만 다시
//   ③ SeedVR2 3B 확대 — 구조를 지키는 원스텝 복원 확대(없으면 기존 RealESRGAN 확대 유지)
//   ④ 카메라 마감 — 소스의 OHUPhotoFinish 는 현행 OHUCameraFinish(v40.89)와 같은 역할이라 그쪽으로 연결한다.
//   모델 4종은 전부 Apache-2.0 으로 확인했다(2026-12-11, docs/engine-v41-research.md).
//
// v41.22 — 스케치업 캡처가 "필터만 씌운 것"처럼 나오던 문제:
//   · 원본 바로 뒤에 OHULineClean(검은 윤곽선·액자 제거, 자동 판별) — opt.lineClean 이 켤 때만(PC 키트 v41.22)
//   · 1패스 지시문: 원본 복사로 미는 "Keep exactly … every object in the same place and shape" 를 누그러뜨리고,
//     "3D 캡처면 그린 선을 지우고 평면 색을 실제 재질로" 문장을 넣는다.
//     Lightning(cfg 1)에서는 부정문이 계산에서 빠지므로, 피해야 할 것도 긍정 지시문 안에 적어야 한다.
//   · Z-Image 질감 패스 denoise 를 opt.zDenoise 로 조절(기본 0.32 그대로).
//
// v41.22 — 분위기 참조 사진(opt.styleRef): 실제 완공 현장 사진 한 장을 1패스에 함께 넣어
//   "빛·색감·사진 질감은 이 사진처럼, 배치·가구·자재는 가져오지 말 것" 을 시킨다.
//   1패스는 자재 1장 + 참조 1장(그림 칸이 3개뿐), 나머지 자재는 2장씩 이어 붙인다.
//
// 외부 의존성 없음 — 서버(api/)와 시험이 같이 쓴다.
// -----------------------------------------------------------------------------

import { classifyMaterial, REGIONS, normalizeViewLight, WORKFLOW_STAGES } from './comfy-workflow.js';
import { texturePhraseEn, roughnessPhraseEn } from './texture.js';
import { autoColorPhrase } from './auto-colors.js';

export const QWEN_MODELS = {
  unetFp8: 'qwen_image_edit_2511_fp8mixed.safetensors',     /* 24GB 이상 */
  unetGguf: 'qwen-image-edit-2511-Q4_K_M.gguf',               /* 12~16GB — ComfyUI-GGUF 필요 */
  textEncoder: 'qwen_2.5_vl_7b_fp8_scaled.safetensors',
  vae: 'qwen_image_vae.safetensors',
  lightning: 'Qwen-Image-Edit-2511-Lightning-4steps-V1.0-bf16.safetensors',
  upscaler: 'RealESRGAN_x4plus.pth',
  /* v41.2 울트라 실사 단계 (전부 Apache-2.0) */
  realLora: 'anything2real_2601_A_final_patched.safetensors',
  zUnet: 'z_image_turbo_bf16.safetensors',
  zClip: 'qwen_3_4b.safetensors',
  zVae: 'ae.safetensors',
  zControl: 'Z-Image-Turbo-Fun-Controlnet-Union.safetensors',
  seedUnet: 'seedvr2_3b_int8_convrot.safetensors',
  seedVae: 'seedvr2_ema_vae_fp16.safetensors',
  /* v41.12 프로 단계 (전부 Apache-2.0, 2026-12-11 조사에서 HF 원본 카드 확인) —
     dx8152 Qwen-Image-Edit-2509용 LoRA 를 키트 5번 스크립트가 영문 파일명으로 받아 둔다.
     주의: 베이스가 2509 인 LoRA 라 2511 에서의 동작은 PC 실물 검증 전이다 — 그래서
     감지만으로 켜지 않고 사용자가 '조명 다시 입히기' 를 켠 작업에서만 마지막 패스로 붙인다. */
  relight: 'dx8152_qwen_relight.safetensors',
  lightMigration: 'dx8152_qwen_light_migration.safetensors'
};

/* v41.2 — 울트라 실사 단계 이름(화면 표시용). finish 는 OHUCameraFinish 단계다. */
export const ULTRA_STAGES = {
  realLora: '실사 LoRA',
  zimage: 'Z-Image 사진 질감',
  seedvr2: 'SeedVR2 확대',
  finish: '카메라 마감',
  /* v41.12 — 조명 다시 입히기(dx8152 Relight LoRA). 감지돼도 사용자 토글이 있어야 돈다 */
  relight: '조명 다시 입히기',
  /* v41.22 — 흑점·백점 펴기(우유빛 막 걷기) */
  autoLevels: '막 걷기'
};

/* 울트라 단계 플래그 정리 — opt.stages 는 감지(ultraStages) 결과. 없으면 전부 끔. */
function ultraFlags(stages) {
  var s = stages && typeof stages === 'object' ? stages : {};
  return { realLora: !!s.realLora, zimage: !!s.zimage, seedvr2: !!s.seedvr2, finish: !!s.finish, relight: !!s.relight, autoLevels: !!s.autoLevels, refLatent: !!s.refLatent };
}

/* 앱 화질 키(medium·high·xhigh) → Qwen 설정.
   fast = Lightning 4스텝(CFG 1) · 아니면 공식 정밀 설정(20스텝 · CFG 4). scale = 1MP 결과를 몇 배로. */
export const QWEN_QUALITY = {
  medium: { label: '기본', fast: true, steps: 4, cfg: 1, scale: 1.0 },
  high: { label: '고화질', fast: true, steps: 4, cfg: 1, scale: 1.5 },
  xhigh: { label: '초고화질', fast: false, steps: 20, cfg: 4, scale: 2.0, finalLongSide: 3072 }
};

const EN_REGION = {
  floor: 'floor', wall: 'walls', ceiling: 'ceiling', cabinet: 'cabinets and built-in furniture',
  door: 'doors', counter: 'countertop', curtain: 'curtains'
};

const clean = (s, n) => String(s || '').replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n || 200);

export const QWEN_NEGATIVE = '3d render, cgi, sketchup look, cartoon, illustration, flat shading, plastic surfaces, ' +
  'black outlines, blurry, distorted perspective, bent lines, extra objects, missing objects, duplicate fixtures, ' +
  'arrows, dimension lines, text, labels, watermark, people';

/* 장면 분석(scene.js) 결과 → 지시문 조각. 없으면 빈 값. */
function sceneBits(scene) {
  var s = scene && typeof scene === 'object' ? scene : {};
  var objects = (Array.isArray(s.objects) ? s.objects : []).map(function (x) { return clean(x, 60); }).filter(Boolean).slice(0, 14);
  var a = s.annotations && typeof s.annotations === 'object' ? s.annotations : {};
  var marks = [];
  if (a.arrows) marks.push('arrows and leader lines');
  if (a.text) marks.push('text labels');
  if (a.dimension_lines) marks.push('dimension lines');
  if (a.light_markers) marks.push('yellow light-marker symbols');
  var view = String(s.view || '');
  var viewNote = view === 'top_down_cutaway' || view === 'high_angle'
    ? 'Keep the same high viewpoint looking down into the room, but make it look like a real photograph taken from above with a wide-angle lens.'
    : view === 'eye_level' ? 'Keep the same eye-level camera position and lens.' : '';
  /* v40.87 — 창문 위치 · 자연광 방향 */
  var w = s.window && typeof s.window === 'object' ? s.window : {};
  var winPos = ['left', 'right', 'front', 'back'].indexOf(String(w.position || '')) >= 0 ? String(w.position) : '';
  var dayFrom = ['left', 'right', 'front', 'back'].indexOf(String(w.daylightFrom || '')) >= 0 ? String(w.daylightFrom) : winPos;
  /* v40.88 — 거울·유리 위치 · 기존 조명 추정(작업에 실려 온 값) */
  var surfPos = function (o) {
    var p = o && typeof o === 'object' ? String(o.position || '') : '';
    return ['left', 'right', 'front', 'back', 'center'].indexOf(p) >= 0 ? p : '';
  };
  var le = s.lightEstimate && typeof s.lightEstimate === 'object' ? s.lightEstimate : null;
  var leKelvin = le && Number.isFinite(Number(le.kelvin)) ? Math.round(Number(le.kelvin)) : 0;
  var leFrom = le && ['left', 'right', 'top', 'bottom'].indexOf(String(le.direction || '')) >= 0 ? String(le.direction) : '';
  return {
    space: clean(s.space, 40),
    objects: objects,
    marks: marks,
    lightMarkers: !!a.light_markers,
    viewNote: viewNote,
    windowPosition: winPos,
    daylightFrom: dayFrom,
    mirrorPosition: surfPos(s.mirror),
    glassPosition: surfPos(s.glass),
    lightKelvin: leKelvin,
    lightFrom: leFrom
  };
}

/** 자재 정리 — 영역을 정하고, 영역을 아는 것을 앞으로. 최대 6장. */
export function qwenMaterials(list) {
  var mats = (Array.isArray(list) ? list : []).filter(function (x) { return x && x.image; }).slice(0, 6).map(function (x) {
    var region = x.region && REGIONS[x.region] ? x.region : classifyMaterial(x);
    /* v40.87 — 자재 글자의 질감 단서(무광·폴리싱·결 방향)를 지시문에 함께 쓴다 */
    return { image: String(x.image), name: clean(x.prompt || x.name, 100), region: region || null, texture: texturePhraseEn(x), roughness: roughnessPhraseEn(x) };
  });
  return mats.filter(function (x) { return x.region; }).concat(mats.filter(function (x) { return !x.region; }));
}

function materialSentence(m, picNo) {
  var what = m.name ? ' (' + m.name + ')' : '';
  var texBits = [m.texture, m.roughness].filter(Boolean).join(', ');
  var tex = texBits ? ', with ' + texBits : '';
  if (m.region) {
    return 'Replace the ' + EN_REGION[m.region] + ' finish with the material shown in picture ' + picNo + what +
      ', matching its color, pattern and texture at realistic real-world scale' + tex + '.';
  }
  return 'Use the material shown in picture ' + picNo + what + ' where it naturally belongs in this room' + tex + '.';
}

/* v40.85 — 각도 지시문. top 이면 빈 값(원본 시점 유지). */
var VIEW_SENTENCE = {
  eye: 'Change the viewpoint to eye level: the camera stands at human height looking straight into the room, showing the walls upright and the floor in perspective, as in a real interior photograph taken standing in the room.',
  left: 'Change the viewpoint to eye level from the left side of the room, looking diagonally across the space.',
  right: 'Change the viewpoint to eye level from the right side of the room, looking diagonally across the space.',
  door: 'Change the viewpoint to eye level from the doorway, looking into the room as if standing at the entrance.'
};

function tempWord(k) {
  if (k <= 3000) return 'warm tungsten';
  if (k <= 3800) return 'warm white';
  if (k <= 4500) return 'neutral white';
  return 'daylight white';
}

/* v41.22 — 1패스 실사화 문장(3D 캡처 대응). sketch-clean.js 의 접두 문장과 같은 뜻이다. */
export const SKETCH_SENTENCE = 'If picture 1 is a 3D model screenshot (SketchUp), it must not look like one in the result: ' +
  'remove every black outline and drawn edge line so surfaces meet with real physical edges, and replace flat untextured colors with real materials — ' +
  'painted plaster walls with subtle texture, wood veneer with visible grain, matte lacquer cabinet doors, real fabric, glass with reflections. ' +
  'No CGI look, no plastic surfaces.';

/* v41.22 — 분위기 참조 문장. 참조 사진의 물건·배치가 결과로 옮겨 오지 않게 못 박는다. */
export function styleRefSentence(picNo) {
  return 'Picture ' + picNo + ' is a reference photograph of a different, real finished apartment interior. ' +
    'Match only its photographic qualities: natural light falloff, depth of shadows, contrast, white balance, color grading and true camera realism. ' +
    'Objects and materials that already exist in the original picture may be drawn to look like the ones in picture ' + picNo + '. ' +
    'Do not add anything that is not in the original picture — no new layout, walls, windows, furniture, objects or decorations.';
}

/** 패스 하나의 지시문. first=true 면 실사화 지시까지 함께. */
export function qwenInstruction(o) {
  var b = sceneBits(o.scene);
  var vl = normalizeViewLight(o);
  var mats = o.materials || [];
  var parts = [];
  if (o.first) {
    /* v41.2 — 실사 LoRA 공식 지시문 형식(첫머리 고정 문구) */
    if (o.realPrefix) parts.push('change the picture 1 to realistic photograph.');
    parts.push('Turn picture 1 into a real professional interior photograph' + (b.space ? ' of a ' + b.space : '') +
      ', as if shot with a full-frame camera: true-to-life materials with fine surface texture, natural daylight mixed with ' + tempWord(vl.lightTempK) + ' interior lighting, soft realistic shadows, physically accurate reflections and glass.');
    /* v41.22 — 3D 캡처의 그린 선·평면 색을 실제로 바꾸라는 지시. Lightning(cfg 1)은 부정문을 무시하므로
       "선을 그리지 말 것"도 여기(긍정문)에 적는다. 실사 사진이 들어와도 맞는 문장이 되도록 조건형으로 쓴다. */
    parts.push(SKETCH_SENTENCE);
    if (o.stylePic) parts.push(styleRefSentence(o.stylePic));
    if (vl.viewAngle === 'top') {
      /* v41.22 — "exactly … every object in the same place and shape" 는 편집 모델을 원본 복사 쪽으로 밀어
         스케치업 질감까지 남겼다. 배치·비율은 지키되 표면은 새로 그리라고 나눠서 말한다. */
      parts.push('Keep the same camera angle, room layout, wall positions and proportions, and keep every object in the same place' +
        (b.objects.length ? ': ' + b.objects.join(', ') : '') + ' — but redraw all of their surfaces as real materials. Do not add, remove or duplicate objects.');
      if (b.viewNote) parts.push(b.viewNote);
    } else {
      /* v40.85 — 각도를 바꾸는 경우: 배치는 그대로, 카메라만 옮긴다 */
      parts.push('Keep the room layout, wall positions, proportions, and every object in the same place and shape' +
        (b.objects.length ? ': ' + b.objects.join(', ') : '') + '. Do not add, remove or duplicate anything.');
      parts.push(VIEW_SENTENCE[vl.viewAngle]);
      parts.push('Show the same walls, floor and fixtures as they would appear from this new viewpoint, with correct perspective; surfaces hidden in the original view continue with the same materials.');
    }
    if (b.marks.length) {
      parts.push('Remove all drawing annotations (' + b.marks.join(', ') + ') completely' +
        (b.lightMarkers
          ? (vl.downlight
            ? (vl.viewAngle === 'top'
              ? '; the yellow symbols mark ceiling light positions — do not draw any light fixtures, ceiling lights, or glowing discs; show only soft pools of ' + vl.lightTempK + 'K light on the floor and water below those positions'
              : '; the yellow symbols mark ceiling light positions — render recessed ceiling downlights at exactly those ceiling positions (keep them on the ceiling, never move them onto walls), casting soft pools of ' + vl.lightTempK + 'K light below')
            : '; where yellow light-marker symbols are, render real recessed ceiling light fixtures instead')
          : '') + '.');
    } else if (vl.downlight) {
      parts.push('Light the room with recessed ceiling downlights casting soft pools of ' + vl.lightTempK + 'K light; do not add wall sconces.');
    }
    parts.push('Overall lighting: ' + tempWord(vl.lightTempK) + ' ' + vl.lightTempK + 'K' +
      (vl.lightBrightness >= 1.25 ? ', bright and luminous' : vl.lightBrightness <= 0.75 ? ', soft and dim' : ', balanced exposure') + '.');
    /* v40.87 — 창문 자연광: 방향을 지시문에 명시해 빛 방향이 흔들리지 않게 한다 */
    if (b.windowPosition) {
      parts.push('Natural daylight comes in through the window on the ' + b.windowPosition + ' side of the room; keep the light direction consistent — brighter near that window, with soft shadows falling away from it.');
    }
    /* v40.88 — 기존 조명 추정: 원본 빛의 색과 방향을 유지하게 한다 */
    if (b.lightKelvin) {
      parts.push('The light already in the room is about ' + b.lightKelvin + 'K' +
        (b.lightFrom ? ', coming mainly from the ' + b.lightFrom : '') +
        '; keep its color and direction instead of inventing new lighting.');
    }
    /* v40.88 — 거울·유리 반사: 마주 보는 것만 비치고 복제하지 않는다 */
    if (b.mirrorPosition) {
      parts.push('There is a mirror on the ' + b.mirrorPosition + ' side. It must reflect only what would really be opposite it from this camera viewpoint — never duplicate the sink, toilet, bathtub or any other fixture inside the mirror.');
    }
    if (b.glassPosition) {
      parts.push('There is a glass panel on the ' + b.glassPosition + ' side. Keep it transparent with only subtle reflections of this same room; do not place or duplicate objects behind or inside the glass.');
    }
    /* v41.20 — 자동 색 인식: 원본에서 잰 타일 색을 지시문에 그대로 쓴다.
       손으로 색을 적지 않아도 된다. autoColors 가 문자열이면 그대로,
       RGB 샘플 배열이면 autoColorPhrase 로 문장을 만든다. space 를 주면
       그 공간(욕실·침실·주방·거실)의 면 이름으로 색을 붙인다 (v41.21). */
    if (o.autoColors) {
      var ac = typeof o.autoColors === 'string' ? o.autoColors : autoColorPhrase(o.autoColors, o.space);
      if (ac) parts.push(clean(ac, 200) + '.');
    }
  } else {
    parts.push('In picture 1 keep everything exactly the same — camera, layout, objects, lighting and all other surfaces — and change only the following.');
  }
  mats.forEach(function (m, i) { parts.push(materialSentence(m, i + 2)); });
  if (o.lighting) parts.push('Lighting: ' + clean(o.lighting, 160) + '.');
  if (o.extra) parts.push(clean(o.extra, 300) + '.');
  if (o.remove) parts.push('Avoid: ' + clean(o.remove, 160) + '.');
  return parts.join(' ');
}

/**
 * @param {object} o
 * @param {string} o.source                공간 사진 파일명(업로드 결과)
 * @param {'medium'|'high'|'xhigh'} [o.quality='high']
 * @param {'gguf'|'fp8'} [o.variant='gguf']
 * @param {Array} [o.materials]            [{ image, name, category, place, region }]
 * @param {object} [o.scene]               장면 분석 결과(scene.js)
 * @param {{width:number,height:number}} [o.size]
 * @param {string} [o.lighting] [o.extra] [o.remove]
 * @param {number} [o.lightAdjustTemp]     조명 보정(OHULightAdjust)만 따로 둘 색온도 2700~6500 (없으면 lightTempK)
 * @param {string|Array} [o.autoColors]    자동 색 인식 — 원본에서 잰 타일 색 문장(문자열) 또는 RGB 샘플 배열. 지시문에 자동 삽입 (v41.20)
 * @param {string} [o.space]               공간 종류(욕실·침실·주방·거실 등). 자동 색 문장의 면 이름을 공간에 맞게 바꾼다 (v41.21)
 * @param {number} [o.seed] @param {string} [o.prefix]
 * @param {object} [o.models]               파일명 바꿔 끼우기
 */
export function buildQwenWorkflow(o) {
  var opt = o || {};
  if (!opt.source) throw new Error('source 이미지 파일명이 필요합니다');
  var q = QWEN_QUALITY[opt.quality || 'high'];
  if (!q) throw new Error('알 수 없는 화질: ' + opt.quality);
  var variant = opt.variant === 'fp8' ? 'fp8' : 'gguf';
  var M = Object.assign({}, QWEN_MODELS, opt.models || {});
  var seed = Number.isInteger(opt.seed) ? opt.seed : Math.floor(Math.random() * 2147483000);
  /* v41.16 — 구조 보존 denoise: 편집 패스의 생성 자유도. 1이면 원본을 처음부터 다시 그리고,
     낮출수록(하한 0.3) 원본의 벽 각도·비율·타일 규격을 그대로 붙잡는다. 기본 1(종전 동작). */
  var denoise = typeof opt.denoise === 'number' && isFinite(opt.denoise) ? Math.min(1, Math.max(0.3, opt.denoise)) : 1;

  var g = {};
  var n = 200;
  /* v41.0 — 단계 기록(SDXL 과 같은 A~E 분류). 기본 Qwen 은 C(재질·디테일) 단계가 없고,
     v41.2 울트라 Z-Image 질감 패스가 켜지면 그 노드들이 C 로 잡힌다. */
  var curStage = 'A';
  var stageNodes = { A: [], B: [], C: [], D: [], E: [] };
  var add = function (class_type, inputs, title) { var id = String(n++); g[id] = { class_type: class_type, inputs: inputs, _meta: { title: title } }; stageNodes[curStage].push(id); return id; };
  var out = function (id, i) { return [id, i || 0]; };
  var stagesInfo = function () {
    return WORKFLOW_STAGES.filter(function (s) { return stageNodes[s.key].length; })
      .map(function (s) { return { key: s.key, label: s.label, nodes: stageNodes[s.key].length }; });
  };

  var unet = variant === 'fp8'
    ? add('UNETLoader', { unet_name: M.unetFp8, weight_dtype: 'default' }, 'Qwen-Image-Edit 2511 (FP8)')
    : add('UnetLoaderGGUF', { unet_name: M.unetGguf }, 'Qwen-Image-Edit 2511 (GGUF Q4)');
  var clip = add('CLIPLoader', { clip_name: M.textEncoder, type: 'qwen_image', device: 'default' }, 'Qwen2.5-VL 텍스트 인코더');
  var vae = add('VAELoader', { vae_name: M.vae }, 'Qwen VAE');
  var model = add('ModelSamplingAuraFlow', { model: out(unet), shift: 3.1 }, '샘플링 shift 3.1');
  if (q.fast) model = add('LoraLoaderModelOnly', { model: out(model), lora_name: M.lightning, strength_model: 1 }, 'Lightning 4스텝');
  /* v41.2 — ① 실사 LoRA: 깔려 있을 때만 Lightning 뒤에 이어 붙인다 */
  var st = ultraFlags(opt.stages);
  var used = [];
  if (st.realLora) {
    model = add('LoraLoaderModelOnly', { model: out(model), lora_name: M.realLora, strength_model: 0.8 }, '① 실사 LoRA 0.8');
    used.push('realLora');
  }

  var vl = normalizeViewLight(opt);
  var src = add('LoadImage', { image: opt.source }, '공간 사진');
  /* v41.22 — 스케치업 선 정리(검은 윤곽선·액자). PC 에 노드가 있을 때만(opt.lineClean) 넣는다.
     auto 모드는 진한 얇은 선이 많을 때만 지워서 실사 사진의 줄눈은 건드리지 않는다.
     다운라이트(노란 표시)는 밝은 색이라 이 단계에서 지워지지 않는다. */
  var base = src;
  if (opt.lineClean === true) {
    base = add('OHULineClean', { image: out(src), width: 2, strength: 0.06, crop_frame: true, mode: opt.lineCleanMode === 'on' || opt.lineCleanMode === 'off' ? opt.lineCleanMode : 'auto' }, '스케치업 선 정리');
  }
  /* v40.85 — 천장 표시 위치에 다운라이트 빛을 먼저 심어 편집 모델이 그 위치를 이어받게 한다 */
  var seeded = vl.downlight
    ? add('OHUDownlight', { image: out(base), color_temp: vl.lightTempK, brightness: 1.0, radius: vl.downlightRadius, top_view: vl.viewAngle === 'top' }, '천장 표시 위치 다운라이트')
    : base;
  var cur = add('FluxKontextImageScale', { image: out(seeded) }, '1MP 맞춤');

  var mats = qwenMaterials(opt.materials);
  /* v41.22 — 분위기 참조 사진이 있으면 1패스의 그림 칸 하나를 참조에 쓴다(자재는 1장만) */
  var styleRef = typeof opt.styleRef === 'string' && opt.styleRef.trim() ? opt.styleRef.trim() : '';
  var firstSize = styleRef ? 1 : 2;
  var passes = [mats.slice(0, firstSize)];
  for (var i = firstSize; i < mats.length; i += 2) passes.push(mats.slice(i, i + 2));
  passes = passes.slice(0, 3);

  var instructions = [];
  curStage = 'B'; /* v41.0 — 편집 패스는 B(실사 생성). 자재 LoadImage 도 패스 소속으로 본다 */
  passes.forEach(function (group, pi) {
    var loaders = group.map(function (m, k) { return add('LoadImage', { image: m.image }, '자재: ' + (m.name || m.image)); });
    /* v41.22 — 1패스에만 분위기 참조 사진을 자재 뒤 칸에 붙인다 */
    var stylePic = 0;
    if (pi === 0 && styleRef) {
      loaders.push(add('LoadImage', { image: styleRef }, '분위기 참조 사진'));
      stylePic = loaders.length + 1;
    }
    var text = qwenInstruction({
      first: pi === 0, materials: group, scene: opt.scene, realPrefix: st.realLora, stylePic: stylePic,
      viewAngle: vl.viewAngle, lightTempK: vl.lightTempK, lightBrightness: vl.lightBrightness, downlight: vl.downlight,
      autoColors: pi === 0 ? opt.autoColors : '', space: opt.space,
      lighting: pi === 0 ? opt.lighting : '', extra: pi === 0 ? opt.extra : '', remove: opt.remove
    });
    instructions.push(text);
    var lat = add('VAEEncode', { pixels: out(cur), vae: out(vae) }, '패스 ' + (pi + 1) + ' 인코드');
    /* v41.25 — 참조 그림 정렬. TextEncodeQwenImageEditPlus 에 vae 를 주면 그림 1 을 내부에서 정확히
       1024×1024 면적·8의 배수로 다시 맞춰 참조 latent 를 만든다. 그런데 샘플러 캔버스(lat)는 다른 크기다
       (실측: 1342×741 원본 → 참조 1376×760 · 캔버스 1336×736, 약 3% 차이). 모델이 참조를 캔버스에
       겹쳐 그리면서 가장자리로 갈수록 커지는 반투명 잔상이 생겼다.
       → 지시문 노드에는 vae 를 주지 않고(그림은 시각 인식에만 쓰임), 캔버스 latent 그 자체를
         ReferenceLatent 로 붙인다. 자재 그림도 같은 순서(그림 2·3)로 따로 인코드해 붙인다.
       PC 에 ReferenceLatent 노드가 있을 때만(stages.refLatent) — 없으면 종전 방식. */
    var refMode = st.refLatent === true;
    var matLats = refMode ? loaders.map(function (ld, k) {
      var sc = add('ImageScaleToTotalPixels', { image: out(ld), upscale_method: 'lanczos', megapixels: 1.0, resolution_steps: 8 }, '참조 ' + (k + 2) + ' 1MP');
      return add('VAEEncode', { pixels: out(sc), vae: out(vae) }, '참조 ' + (k + 2) + ' 인코드');
    }) : [];
    var enc = function (prompt, title) {
      var inputs = { clip: out(clip), prompt: prompt, image1: out(cur) };
      if (!refMode) inputs.vae = out(vae);
      if (loaders[0]) inputs.image2 = out(loaders[0]);
      if (loaders[1]) inputs.image3 = out(loaders[1]);
      var c = add('TextEncodeQwenImageEditPlus', inputs, title);
      if (refMode) {
        c = add('ReferenceLatent', { conditioning: out(c), latent: out(lat) }, title + ' · 그림 1 참조(캔버스와 같은 크기)');
        matLats.forEach(function (ml, k) { c = add('ReferenceLatent', { conditioning: out(c), latent: out(ml) }, title + ' · 그림 ' + (k + 2) + ' 참조'); });
      }
      return c;
    };
    var pos = enc(text, '지시문 ' + (pi + 1));
    var neg = enc(QWEN_NEGATIVE, '부정문 ' + (pi + 1));
    var ks = add('KSampler', {
      model: out(model), positive: out(pos), negative: out(neg), latent_image: out(lat), seed: seed + pi,
      steps: q.steps, cfg: q.cfg, sampler_name: 'euler', scheduler: 'simple', denoise: denoise
    }, '패스 ' + (pi + 1) + (pi === 0 ? ' · 실사화' : ' · 자재'));
    cur = add('VAEDecode', { samples: out(ks), vae: out(vae) }, '패스 ' + (pi + 1) + ' 결과');
  });

  /* v41.2 — ② Z-Image-Turbo 사진 질감 다듬기 (단계 C). 공식 템플릿 `image_z_image_turbo_fun_union_controlnet` 뼈대.
        Canny 로 Qwen 결과의 선을 잠그고, 낮은 denoise 로 질감·빛만 실제 사진 쪽으로. */
  if (st.zimage) {
    curStage = 'C';
    /* v41.22 — 질감 패스 세기. 0.32(기본·종전) 위로 올릴수록 사진 질감이 세지고 Canny 잠금 밖의 세부가 바뀐다. 0.2~0.5 */
    var zDenoise = typeof opt.zDenoise === 'number' && isFinite(opt.zDenoise) ? +Math.min(0.5, Math.max(0.2, opt.zDenoise)).toFixed(2) : 0.32;
    var zb = sceneBits(opt.scene);
    var zText = 'A real photograph of a finished ' + (zb.space || 'residential') + ' interior in a Korean apartment, shot on a full-frame camera with a wide lens, ' +
      'natural daylight and warm interior lights, true-to-life materials with fine texture and subtle imperfections, realistic soft shadows and reflections, ' +
      'accurate white balance, no CGI look' + (mats.length ? ', finishes: ' + mats.map(function (m) { return m.name; }).filter(Boolean).join(', ') : '') + '.';
    var zu = add('UNETLoader', { unet_name: M.zUnet, weight_dtype: 'default' }, '② Z-Image-Turbo');
    var zc = add('CLIPLoader', { clip_name: M.zClip, type: 'lumina2', device: 'default' }, '② Qwen3 4B 텍스트 인코더');
    var zv = add('VAELoader', { vae_name: M.zVae }, '② Z-Image VAE');
    var zp = add('ModelPatchLoader', { name: M.zControl }, '② Fun Union ControlNet');
    var edges = add('Canny', { image: out(cur), low_threshold: 0.1, high_threshold: 0.32 }, '② 선 잠그기(Canny)');
    var zcn = add('QwenImageDiffsynthControlnet', { model: out(zu), model_patch: out(zp), vae: out(zv), image: out(edges), strength: 0.65 }, '② ControlNet 0.65');
    var zms = add('ModelSamplingAuraFlow', { model: out(zcn), shift: 3 }, '② shift 3');
    var zpos = add('CLIPTextEncode', { clip: out(zc), text: zText }, '② 사진 질감 문구');
    var zneg = add('ConditioningZeroOut', { conditioning: out(zpos) }, '② 부정(빈값)');
    var zlat = add('VAEEncode', { pixels: out(cur), vae: out(zv) }, '② 인코드');
    var zks = add('KSampler', {
      model: out(zms), positive: out(zpos), negative: out(zneg), latent_image: out(zlat), seed: seed + 11,
      steps: 8, cfg: 1, sampler_name: 'res_multistep', scheduler: 'simple', denoise: zDenoise
    }, '② 질감 다듬기 denoise ' + zDenoise);
    cur = add('VAEDecode', { samples: out(zks), vae: out(zv) }, '② 결과');
    used.push('zimage');
  }

  /* 고해상도 — ③ SeedVR2(있으면) 또는 RealESRGAN_x4plus 로 키운 뒤 배율 맞춤(샘플링 없음, 구조 그대로). v41.0 단계 E */
  curStage = 'E';
  var scale = q.scale;
  if (q.finalLongSide && opt.size && opt.size.width && opt.size.height) {
    var r = Math.max(opt.size.width, opt.size.height) / Math.max(1, Math.min(opt.size.width, opt.size.height));
    var long1MP = Math.sqrt(1e6 * r);
    scale = q.finalLongSide / long1MP;
  }
  if (scale > 1.001 && st.seedvr2) {
    /* v41.2 — ③ SeedVR2 3B 확대. 공식 템플릿 `utility_seedvr2_3b_int8_upscale_image` 뼈대(타일 인코드·디코드로 메모리 절약). */
    var rs = add('ImageScaleBy', { image: out(cur), upscale_method: 'lanczos', scale_by: +scale.toFixed(4) }, '③ ' + scale.toFixed(2) + '배 맞춤');
    var pre = add('SeedVR2Preprocess', { resized_images: out(rs) }, '③ SeedVR2 준비');
    var sv = add('VAELoader', { vae_name: M.seedVae }, '③ SeedVR2 VAE');
    var su = add('UNETLoader', { unet_name: M.seedUnet, weight_dtype: 'default' }, '③ SeedVR2 3B');
    var senc = add('VAEEncodeTiled', { pixels: out(pre), vae: out(sv), tile_size: 512, overlap: 128, temporal_size: 4096, temporal_overlap: 8 }, '③ 타일 인코드');
    var scond = add('SeedVR2Conditioning', { model: out(su), vae_conditioning: out(senc) }, '③ 조건');
    var sks = add('KSampler', {
      model: out(su), positive: out(scond, 0), negative: out(scond, 1), latent_image: out(senc), seed: seed + 23,
      steps: 1, cfg: 1, sampler_name: 'euler', scheduler: 'simple', denoise: 1
    }, '③ 원스텝 복원');
    var sdec = add('VAEDecodeTiled', { samples: out(sks), vae: out(sv), tile_size: 512, overlap: 128, temporal_size: 4096, temporal_overlap: 8 }, '③ 타일 디코드');
    cur = add('SeedVR2PostProcessing', { images: out(sdec), original_resized_images: out(rs), color_correction_method: 'none' }, '③ 확대 결과');
    used.push('seedvr2');
  } else if (scale > 1.001) {
    var upm = add('UpscaleModelLoader', { model_name: M.upscaler }, '업스케일 모델');
    var up4 = add('ImageUpscaleWithModel', { upscale_model: out(upm), image: out(cur) }, '4x 업스케일');
    cur = add('ImageScaleBy', { image: out(up4), upscale_method: 'lanczos', scale_by: +Math.min(1, scale / 4).toFixed(4) }, '최종 ' + scale.toFixed(2) + '배');
  }
  /* v41.12 — ⑤ 조명 다시 입히기(dx8152 Relight LoRA, Apache-2.0). 단계 D(조명).
     감지(st.relight) + 사용자 토글(opt.relight)이 둘 다 있을 때만 마지막 편집 패스로 붙인다.
     트리거 문구 '重新照明' 은 LoRA 제작자 지정 형식. 베이스가 2509 용이라 2511 적용은
     PC 실물 검증 전 — 그래서 기본값은 끔이고, 켠 작업에서만 돈다.
     구조·배치·자재는 그대로 두고 빛만 다시 입히라고 못 박는다. */
  if (st.relight && opt.relight === true) {
    curStage = 'D';
    var rb = sceneBits(opt.scene);
    var rText = '重新照明。 Relight this room: keep exactly the same camera, layout, furniture, materials and colors — change only the light. ' +
      'New light: ' + tempWord(vl.lightTempK) + ' ' + vl.lightTempK + 'K interior lighting' +
      (rb.windowPosition ? ', with natural daylight entering from the window on the ' + rb.windowPosition + ' side' : '') +
      (vl.lightBrightness >= 1.25 ? ', bright and luminous' : vl.lightBrightness <= 0.75 ? ', soft and dim, evening mood' : ', balanced and natural') +
      ', soft realistic shadows, physically accurate reflections. No CGI look.';
    var rModel = add('LoraLoaderModelOnly', { model: out(model), lora_name: M.relight, strength_model: 1.0 }, '⑤ 조명 다시 입히기 LoRA');
    var rLat = add('VAEEncode', { pixels: out(cur), vae: out(vae) }, '⑤ 인코드');
    /* v41.25 — 조명 패스도 참조 정렬(위 편집 패스와 같은 규칙) */
    var rEnc = function (prompt, title) {
      var ins = { clip: out(clip), prompt: prompt, image1: out(cur) };
      if (!st.refLatent) ins.vae = out(vae);
      var c = add('TextEncodeQwenImageEditPlus', ins, title);
      return st.refLatent ? add('ReferenceLatent', { conditioning: out(c), latent: out(rLat) }, title + ' · 참조(캔버스와 같은 크기)') : c;
    };
    var rPos = rEnc(rText, '⑤ 다시 입힐 빛');
    var rNeg = rEnc(QWEN_NEGATIVE, '⑤ 부정문');
    var rKs = add('KSampler', {
      model: out(rModel), positive: out(rPos), negative: out(rNeg), latent_image: out(rLat), seed: seed + 31,
      steps: 20, cfg: 4, sampler_name: 'euler', scheduler: 'simple', denoise: 1
    }, '⑤ 조명 다시 입히기 20스텝');
    cur = add('VAEDecode', { samples: out(rKs), vae: out(vae) }, '⑤ 결과');
    used.push('relight');
  }
  /* v40.85 — 마지막에 색온도·밝기를 한 번 맞춘다(지시문과 같은 값) — v41.0 단계 D (저장 포함).
     v41.19 — 조명 보정 색온도 분리: 생성 이미지 자체가 따뜻하면(실사 LoRA) 4000K 틴트를
     그대로 얹으면 주황빛이 두 배가 된다. lightAdjustTemp 를 주면 보정만 그 값으로 하고,
     지시문·다운라이트는 lightTempK 그대로 둔다. 기본값은 종전 동작. */
  curStage = 'D';
  var lightAdjTemp = (typeof opt.lightAdjustTemp === 'number' && isFinite(opt.lightAdjustTemp))
    ? Math.round(Math.min(6500, Math.max(2700, opt.lightAdjustTemp))) : vl.lightTempK;
  cur = add('OHULightAdjust', { image: out(cur), color_temp: lightAdjTemp, brightness: vl.lightBrightness }, '조명 보정 ' + lightAdjTemp + 'K · 밝기 ' + vl.lightBrightness);
  /* v40.89 — 카메라 후처리: 조명 보정 뒤 · 저장 바로 앞(SDXL 과 같은 규칙). 끄면 붙이지 않는다.
     Qwen 은 샘플링 없는 업스케일 구조라 디테일 패스는 넣지 않고 후처리만으로 마무리한다. */
  if (vl.cameraFinish) {
    var cp = vl.cameraFinishParams;
    cur = add('OHUCameraFinish', {
      image: out(cur),
      grain: cp.grain, vignette: cp.vignette, chroma: cp.chroma, corner: cp.corner,
      contrast: cp.contrast, saturation: cp.saturation, seed: seed
    }, '카메라 후처리 (' + cp.label + ')');
    /* v41.2 — ④ 카메라 마감: 감지가 켠 경우에만 울트라 단계로 기록한다(노드 자체는 v40.89 규칙 그대로) */
    if (opt.stages && st.finish) used.push('finish');
  }
  /* v41.17 — 원본 톤 맞춤(LC Tone Match, MIT · 모델 없음 · 주파수 분리).
     카메라 후처리 뒤 · 저장 바로 앞. 참조는 다운라이트 처리된 원본(seeded)을
     최종 크기로 맞춰 쓴다 (크기가 다르면 톤이 번진다). 원본(src)을 그대로 쓰면
     노란 다운라이트 마커가 저주파 색으로 다시 스며들어 빛나는 구가 되살아난다
     (15차 실증). tone_match 0.85·refinement 0.55·
     detail_radius 32(1~2MP 기준) 기본값. 단계 D. */
  if (opt.toneMatch) {
    const tp = (opt.toneMatchParams && typeof opt.toneMatchParams === 'object') ? opt.toneMatchParams : {};
    /* v41.22 — 참조를 모델 입력과 같은 기하로 맞춘다. 종전에는 seeded(원본 비율)를 바로 키워서,
       1MP 맞춤(FluxKontextImageScale)이 고른 다른 비율·가운데 자름과 어긋났다. LCToneMatch 가 결과를
       참조 크기로 다시 늘리면서 원본 윤곽이 반투명 잔상으로 겹쳤다(결과 2013×1112 = 원본 비율 ×1.5 실측).
       같은 1MP 맞춤 노드를 한 번 더 거치면 자름·비율이 결과와 똑같아진다. */
    const tmBase = add('FluxKontextImageScale', { image: out(seeded) }, '톤 맞춤 참조 1MP 맞춤(결과와 같은 자름)');
    const tmRef = scale > 1.001
      ? add('ImageScaleBy', { image: out(tmBase), upscale_method: 'lanczos', scale_by: +scale.toFixed(4) }, '톤 맞춤 참조 크기')
      : tmBase;
    cur = add('LCToneMatch', {
      image: out(cur), reference: out(tmRef),
      /* v41.22 — 선 정리를 켠 작업은 참조가 스케치업 캡처일 수 있다. 그 회색 톤을 0.85 로 다시 입히면
         결과가 뿌옇게 되므로 기본을 0.45 로 낮춘다(막 걷기가 마지막에 흑점을 다시 편다). 직접 준 값은 그대로 */
      tone_match: typeof tp.toneMatch === 'number' ? tp.toneMatch : (opt.lineClean === true ? 0.45 : 0.85),
      refinement_strength: typeof tp.refinementStrength === 'number' ? tp.refinementStrength : 0.55,
      detail_radius: typeof tp.detailRadius === 'number' ? tp.detailRadius : 32,
      skin_protect: typeof tp.skinProtect === 'number' ? tp.skinProtect : 0.5,
      split: tp.split || 'guided (no halos)',
    }, '원본 톤 맞춤 (LC)');
  }
  /* v41.22 — 막 걷기(OHUAutoLevels). 스케치 원본의 좁은 밝기 범위(흑점 ~75/255)를 모델이 물려받아
     결과가 뿌옇게 나왔다(A~E 실측 흑점 76~78). 저장 바로 앞 — 원본 톤 맞춤(LC)이 스케치 톤을
     다시 입힌 뒤에도 걷히도록 맨 끝에 둔다. 흑점이 이미 낮은 사진은 노드가 스스로 건너뛴다.
     PC 에 노드가 있을 때만(stages.autoLevels), opt.autoLevels === false 면 끈다. */
  if (st.autoLevels && opt.autoLevels !== false) {
    cur = add('OHUAutoLevels', { image: out(cur), strength: 1.0, black: 14, white: 250 }, '막 걷기 (흑점·백점)');
    used.push('autoLevels');
  }
  add('SaveImage', { images: out(cur), filename_prefix: opt.prefix || 'OHU_render_qwen' }, '저장');

  return {
    prompt: g,
    info: {
      engine: 'qwen', variant: variant, quality: opt.quality || 'high', seed: seed,
      viewAngle: vl.viewAngle, viewLabel: vl.view.label,
      lightTempK: vl.lightTempK, lightBrightness: vl.lightBrightness, downlight: vl.downlight,
      downlightRadius: vl.downlightRadius, denoise: denoise,
      /* v41.22 — 스케치업 선 정리 노드를 넣었는지 · 분위기 참조 사진 */
      lineClean: opt.lineClean === true,
      /* v41.25 — 참조 그림 정렬(ReferenceLatent) 적용 여부 */
      refLatent: st.refLatent === true,
      styleRef: !!styleRef,
      /* v41.19 — 조명 보정만 따로 둔 색온도(없으면 lightTempK) */
      lightAdjustTemp: lightAdjTemp,
      /* v41.20 — 자동 색 인식 적용 여부 */
      autoColors: !!opt.autoColors,
      /* v40.89 — 카메라 후처리(Qwen 은 디테일 패스 없음) */
      detailPass: false,
      cameraFinish: vl.cameraFinish,
      cameraFinishLevel: vl.cameraFinishLevel,
      /* v41.17 — 원본 톤 맞춤(LC Tone Match) 적용 여부 */
      toneMatch: !!opt.toneMatch,
      /* v41.0 — A~E 단계 구성(노드 수). v41.2 — 울트라 Z-Image 가 켜지면 C 단계가 생긴다 */
      stages: stagesInfo(),
      /* v41.2 — 실제로 들어간 울트라 실사 단계(순서 고정: realLora · zimage · seedvr2 · finish) */
      ultraStages: used,
      passes: passes.length, scale: +scale.toFixed(3), fast: q.fast,
      materials: mats.map(function (m) { return { image: m.image, name: m.name, region: m.region }; }),
      instructions: instructions, positive: instructions.join(' | '), negative: QWEN_NEGATIVE
    }
  };
}
