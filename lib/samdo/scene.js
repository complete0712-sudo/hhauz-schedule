// 공간 사진 자동 인식 (v40.83)
//
// 대표님 지시 `"1번은 이미지 자동인식으로해"` — 스케치업 이미지를 다시 내보내지 않아도,
// 렌더링 전에 비전 모델(Gemini 또는 OpenAI, 키가 있는 쪽)이 사진을 한 번 보고
//   · 무슨 공간인지(욕실·주방…) · 시점(눈높이 / 위에서 내려다본 단면 / 평면도)
//   · 반드시 남겨야 할 물체 목록(욕조 위 기기·팔각 거울처럼 사라지거나 바뀌기 쉬운 것까지)
//   · 지워야 할 도면 표시(화살표·글자·치수선·노란 조명 표시)
// 를 JSON 으로 정리한다. 두 엔진(SDXL·Qwen) 모두 이 결과로 "남길 것·지울 것" 지시문을 만든다.
// 키가 없거나 실패하면 null — 렌더링은 그대로 진행한다(분석은 보탬일 뿐 필수가 아니다).

import { visionJson } from './providers.js';

export const SCENE_VERSION = 1;

export const SCENE_PROMPT = [
  'You are preparing an architectural visualization image (often a SketchUp export) for photorealistic rendering.',
  'Look at the image and answer ONLY with JSON of this exact shape:',
  '{"space":"<room type in English, e.g. bathroom, kitchen, living room>",',
  ' "space_ko":"<same in Korean, e.g. 욕실>",',
  ' "view":"eye_level" | "high_angle" | "top_down_cutaway" | "plan",',
  ' "objects":["<every visible fixture/furniture/object to keep, short English noun phrases with shape/color, e.g. white bathtub, white rectangular bath seat device on the bathtub, octagonal wall mirror, wall-mounted sink, toilet, frameless glass shower partition, upper wall cabinet with glass doors, floor drain>"],',
  ' "surfaces":{"floor":"<short>","walls":"<short>","ceiling":"<short or empty>"},',
  ' "annotations":{"arrows":true|false,"text":true|false,"dimension_lines":true|false,"light_markers":true|false},',
  ' "window_position":"none" | "left" | "right" | "front" | "back",',
  ' "daylight_from":"none" | "left" | "right" | "front" | "back",',
  ' "floor_tiles_across":<number of floor tiles spanning the widest visible floor row, 0 if the floor has no countable tile grid>,',
  ' "mirror_position":"none" | "left" | "right" | "front" | "back" | "center",',
  ' "glass_position":"none" | "left" | "right" | "front" | "back" | "center",',
  ' "camera_height":"low" | "eye_level" | "high" | "top_down",',
  ' "camera_fov":"narrow" | "normal" | "wide",',
  ' "camera_tilt_deg":<camera downward tilt in degrees, 0 = horizontal, 90 = straight down, negative or 0 if unknown>,',
  ' "notes_ko":"<one short Korean sentence about anything that may confuse rendering>"}',
  'view: eye_level = camera at standing height inside the room; high_angle = looking down at about 30-60 degrees;',
  'top_down_cutaway = ceiling removed, looking down into the room from above; plan = flat floor plan.',
  'window_position/daylight_from/mirror_position/glass_position are relative to the camera view (left/right = image left/right, front = far side, back = behind camera, center = middle of the frame). mirror_position = where a mirror is; glass_position = where a large glass panel/partition/window pane is.',
  'camera_height/camera_fov/camera_tilt_deg describe how the photo itself was taken.',
  'light_markers = yellow/colored circle symbols that mark light positions. List up to 14 objects, most important first.'
].join('\n');

const VIEWS = ['eye_level', 'high_angle', 'top_down_cutaway', 'plan'];
const VIEW_KO = { eye_level: '눈높이 시점', high_angle: '위에서 비스듬히 본 시점', top_down_cutaway: '천장을 걷어 낸 위쪽 단면 시점', plan: '평면도' };

/* v40.87 — 창문 위치 · 자연광 방향 (카메라 기준) */
export const WINDOW_POSITIONS = ['none', 'left', 'right', 'front', 'back'];
export const POSITION_KO = { left: '왼쪽', right: '오른쪽', front: '앞쪽', back: '뒤쪽' };

const s = (v, n) => String(v == null ? '' : v).replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);

const posOf = (v) => (WINDOW_POSITIONS.indexOf(String(v || '')) >= 0 ? String(v) : '');

/* v40.88 — 거울·유리 위치(가운데 포함) · 카메라 추정 */
export const SURFACE_POSITIONS = ['none', 'left', 'right', 'front', 'back', 'center'];
export const POSITION_KO_ALL = { left: '왼쪽', right: '오른쪽', front: '앞쪽', back: '뒤쪽', center: '가운데' };
export const CAMERA_HEIGHTS = ['low', 'eye_level', 'high', 'top_down'];
export const CAMERA_HEIGHT_KO = { low: '낮은 높이', eye_level: '눈높이', high: '높은 각도', top_down: '탑뷰' };
export const CAMERA_FOVS = ['narrow', 'normal', 'wide'];
const surfPosOf = (v) => (SURFACE_POSITIONS.indexOf(String(v || '')) >= 0 ? String(v) : '');

/** 모델이 준 JSON 을 안전한 모양으로. 이상한 값은 버린다. */
export function normalizeScene(j) {
  var x = j && typeof j === 'object' ? j : {};
  var a = x.annotations && typeof x.annotations === 'object' ? x.annotations : {};
  var objects = (Array.isArray(x.objects) ? x.objects : []).map(function (o) { return s(o, 70); })
    .filter(function (o) { return o && /^[\w\s,.'()\-/&+]+$/.test(o); }).slice(0, 14);
  var sf = x.surfaces && typeof x.surfaces === 'object' ? x.surfaces : {};
  var tiles = Math.round(Number(x.floor_tiles_across));
  return {
    v: SCENE_VERSION,
    space: s(x.space, 30).toLowerCase().replace(/[^a-z\s-]/g, '').trim(),
    spaceKo: s(x.space_ko, 20),
    view: VIEWS.indexOf(String(x.view)) >= 0 ? String(x.view) : '',
    objects: objects,
    surfaces: { floor: s(sf.floor, 60), walls: s(sf.walls, 60), ceiling: s(sf.ceiling, 60) },
    annotations: {
      arrows: a.arrows === true, text: a.text === true,
      dimension_lines: a.dimension_lines === true, light_markers: a.light_markers === true
    },
    /* v40.87 — 창문·자연광·바닥 타일 장수. 모르면 '' / 0 (기존 동작 그대로). */
    window: { position: posOf(x.window_position), daylightFrom: posOf(x.daylight_from) },
    floorTilesAcross: Number.isFinite(tiles) ? Math.min(40, Math.max(0, tiles)) : 0,
    /* v40.88 — 거울·유리 위치와 카메라 추정. 모르면 '' / null. */
    mirror: { position: surfPosOf(x.mirror_position) },
    glass: { position: surfPosOf(x.glass_position) },
    camera: {
      height: CAMERA_HEIGHTS.indexOf(String(x.camera_height || '')) >= 0 ? String(x.camera_height) : '',
      fov: CAMERA_FOVS.indexOf(String(x.camera_fov || '')) >= 0 ? String(x.camera_fov) : '',
      tiltDeg: (function () {
        var t = Number(x.camera_tilt_deg);
        return Number.isFinite(t) && t > 0 ? Math.min(90, Math.round(t)) : null;
      })()
    },
    notesKo: s(x.notes_ko, 120)
  };
}

/** 창문이 실제로 있을 때만 — 자연광 한 줄 정보(결과 표시용). 없으면 ''. */
export function daylightNoteOf(scene) {
  var w = (scene && scene.window) || {};
  if (!w.position || w.position === 'none') return '';
  var from = w.daylightFrom && w.daylightFrom !== 'none' ? w.daylightFrom : w.position;
  return '자연광 ' + (POSITION_KO[from] || from) + ' 창';
}

/** 화면에 한 줄로: `욕실 · 위쪽 단면 시점 · 물체 8개 유지 · 화살표·글자·조명 표시 지움` */
export function sceneLine(scene) {
  if (!scene) return '';
  var bits = [];
  if (scene.spaceKo || scene.space) bits.push(scene.spaceKo || scene.space);
  if (scene.view) bits.push(VIEW_KO[scene.view]);
  if (scene.objects && scene.objects.length) bits.push('물체 ' + scene.objects.length + '개 그대로');
  var a = scene.annotations || {};
  var marks = [];
  if (a.arrows) marks.push('화살표');
  if (a.text) marks.push('글자');
  if (a.dimension_lines) marks.push('치수선');
  if (a.light_markers) marks.push('조명 표시→실제 조명');
  if (marks.length) bits.push(marks.join('·') + ' 정리');
  /* v40.87 — 창문·자연광·타일 장수 */
  var dl = daylightNoteOf(scene);
  if (dl) bits.push(dl);
  if (scene.floorTilesAcross > 0) bits.push('바닥 타일 가로 약 ' + scene.floorTilesAcross + '장');
  /* v40.88 — 거울·유리·카메라 */
  if (scene.mirror && scene.mirror.position && scene.mirror.position !== 'none') bits.push('거울 ' + (POSITION_KO_ALL[scene.mirror.position] || scene.mirror.position));
  if (scene.glass && scene.glass.position && scene.glass.position !== 'none') bits.push('유리 ' + (POSITION_KO_ALL[scene.glass.position] || scene.glass.position));
  if (scene.camera && scene.camera.height) bits.push('카메라 ' + (CAMERA_HEIGHT_KO[scene.camera.height] || scene.camera.height));
  return bits.join(' · ');
}

/** SDXL 프롬프트에 얹을 문장 — 남길 물체는 긍정, 도면 표시는 부정. */
export function sceneForSdxl(scene) {
  if (!scene) return { extra: '', remove: '' };
  var extra = [];
  if (scene.objects && scene.objects.length) extra.push('keep exactly: ' + scene.objects.slice(0, 10).join(', '));
  if (scene.annotations && scene.annotations.light_markers) extra.push('real recessed ceiling lights and wall lights');
  /* v40.87 — 창문 자연광: 들어오는 방향을 프롬프트에 명시한다 */
  var w = scene.window || {};
  if (w.position && w.position !== 'none') {
    var from = w.daylightFrom && w.daylightFrom !== 'none' ? w.daylightFrom : w.position;
    extra.push('natural daylight streaming in from the window on the ' + from + ' side of the room, bright near the window and softly falling off across the floor');
  }
  /* v40.88 — 거울·유리 반사: 실제로 마주 보는 것만 비치고, 물체를 복제하지 않게 못 박는다 */
  if (scene.mirror && scene.mirror.position && scene.mirror.position !== 'none') {
    extra.push('the mirror reflects only what would really be opposite it from this viewpoint; never duplicate fixtures, furniture or objects inside the mirror');
  }
  if (scene.glass && scene.glass.position && scene.glass.position !== 'none') {
    extra.push('the glass panel stays transparent with only subtle realistic reflections of this same room; do not invent or duplicate objects behind or inside the glass');
  }
  var remove = [];
  var a = scene.annotations || {};
  if (a.arrows) remove.push('arrows');
  if (a.text) remove.push('text labels');
  if (a.dimension_lines) remove.push('dimension lines');
  if (a.light_markers) remove.push('yellow circle symbols');
  return { extra: extra.join(', '), remove: remove.join(', ') };
}

/**
 * 사진을 분석한다. keys = { gemini:bool, openai:bool } — 있는 쪽을 쓴다(Gemini 우선: 싸고 빠르다).
 * 실패하면 { ok:false, ... } — 부르는 쪽은 scene 없이 계속한다.
 */
export async function analyzeScene(img, keys, opts) {
  var k = keys || {};
  var provider = k.gemini ? 'gemini' : (k.openai ? 'openai' : '');
  if (!provider) return { ok: false, code: 'SAMDO_NO_VISION', message: '분석 키 없음' };
  var r = await visionJson({
    provider: provider, prompt: SCENE_PROMPT, base64: img.base64, mime: img.mime,
    timeoutMs: (opts && opts.timeoutMs) || 15000
  });
  if (!r.ok) return r;
  var scene = normalizeScene(r.json);
  scene.by = provider;
  scene.model = r.model;
  scene.ms = r.ms;
  return { ok: true, scene: scene };
}
