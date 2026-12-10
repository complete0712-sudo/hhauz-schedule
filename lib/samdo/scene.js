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
  ' "notes_ko":"<one short Korean sentence about anything that may confuse rendering>"}',
  'view: eye_level = camera at standing height inside the room; high_angle = looking down at about 30-60 degrees;',
  'top_down_cutaway = ceiling removed, looking down into the room from above; plan = flat floor plan.',
  'light_markers = yellow/colored circle symbols that mark light positions. List up to 14 objects, most important first.'
].join('\n');

const VIEWS = ['eye_level', 'high_angle', 'top_down_cutaway', 'plan'];
const VIEW_KO = { eye_level: '눈높이 시점', high_angle: '위에서 비스듬히 본 시점', top_down_cutaway: '천장을 걷어 낸 위쪽 단면 시점', plan: '평면도' };

const s = (v, n) => String(v == null ? '' : v).replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);

/** 모델이 준 JSON 을 안전한 모양으로. 이상한 값은 버린다. */
export function normalizeScene(j) {
  var x = j && typeof j === 'object' ? j : {};
  var a = x.annotations && typeof x.annotations === 'object' ? x.annotations : {};
  var objects = (Array.isArray(x.objects) ? x.objects : []).map(function (o) { return s(o, 70); })
    .filter(function (o) { return o && /^[\w\s,.'()\-/&+]+$/.test(o); }).slice(0, 14);
  var sf = x.surfaces && typeof x.surfaces === 'object' ? x.surfaces : {};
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
    notesKo: s(x.notes_ko, 120)
  };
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
  return bits.join(' · ');
}

/** SDXL 프롬프트에 얹을 문장 — 남길 물체는 긍정, 도면 표시는 부정. */
export function sceneForSdxl(scene) {
  if (!scene) return { extra: '', remove: '' };
  var extra = [];
  if (scene.objects && scene.objects.length) extra.push('keep exactly: ' + scene.objects.slice(0, 10).join(', '));
  if (scene.annotations && scene.annotations.light_markers) extra.push('real recessed ceiling lights and wall lights');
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
