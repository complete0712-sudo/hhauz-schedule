// v41.16 — 탑뷰 다운라이트: 기구·발광 원반 없이 빛 웅덩이만
//   첫 실물 렌더에서 확인: 노드가 마커를 빛 색 원반으로 덮고 풀 중심을 만광으로 그려
//   모델이 그 원반을 광원(기구 디스크·빛나는 구)으로 그림. 탑뷰면 마커를 주변 색으로
//   지우고 풀 중심 밝기만 0.6으로 낮춘다. 눈높이(원근) 뷰는 구 모드 그대로.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildQwenWorkflow, qwenInstruction } from '../lib/samdo/comfy-qwen.js';

const scene = {
  space: 'bathroom',
  view: 'top_down_cutaway',
  objects: ['bathtub with blue water', 'vanity sink'],
  annotations: { arrows: true, text: true, light_markers: true },
};
const base = {
  source: 'sample.png', quality: 'high', variant: 'fp8', stages: {},
  size: { width: 1163, height: 713 }, scene, lightTempK: 4000, downlight: true,
};

test('판 — sw 캐시가 v41.25', () => {
  const sw = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');
  assert.match(sw, /ohu-schedule-v41\.25/);
});

test('탑뷰 지시문 — 기구를 그리지 말고 빛 웅덩이만', () => {
  const t = qwenInstruction({ first: true, scene, viewAngle: 'top', lightTempK: 4000, downlight: true });
  assert.match(t, /do not draw any light fixtures, ceiling lights, or glowing discs/);
  assert.match(t, /only soft pools of 4000K light on the floor and water below those positions/);
  assert.doesNotMatch(t, /render recessed ceiling downlights at exactly those ceiling positions/);
  assert.match(t, /neutral white interior lighting/);
  assert.match(t, /Overall lighting: neutral white 4000K/);
});

test('눈높이 지시문 — 천장 다운라이트 기구는 그대로', () => {
  const t = qwenInstruction({ first: true, scene, viewAngle: 'eye', lightTempK: 3500, downlight: true });
  assert.match(t, /render recessed ceiling downlights at exactly those ceiling positions/);
  assert.doesNotMatch(t, /do not draw any light fixtures/);
  assert.match(t, /warm white interior lighting/);
});

test('워크플로 — 탑뷰면 OHUDownlight top_view true, 눈높이면 false', () => {
  const top = buildQwenWorkflow(base);
  const dlTop = Object.values(top.prompt).find((n) => n.class_type === 'OHUDownlight');
  assert.equal(dlTop.inputs.top_view, true);
  const eye = buildQwenWorkflow({ ...base, viewAngle: 'eye' });
  const dlEye = Object.values(eye.prompt).find((n) => n.class_type === 'OHUDownlight');
  assert.equal(dlEye.inputs.top_view, false);
});

test('노드 — downlight_np top_view·원반 지우기·버전', () => {
  const node = readFileSync(new URL('../tools/comfyui-kit/ohu_nodes/__init__.py', import.meta.url), 'utf8');
  assert.match(node, /def downlight_np\(img, color_temp=3500, brightness=1\.0, radius=0\.13, top_view=False, marker_img=None\)/);
  assert.match(node, /"top_view": \("BOOLEAN", \{"default": False\}\)/);
  /* v41.21 — 후처리용 marker_image 입력. 원본에서 마커 위치를 재서 최종 이미지에 웅덩이를 그린다. */
  assert.match(node, /"marker_image": \("IMAGE",\)/);
  assert.match(node, /marker_img=m/);
  /* v41.25 — 노드 파일 변경 없어 노드 버전은 41.23 유지(앱 버전과 별개, v41.17 선례) */
  assert.match(node, /OHU_NODES_VERSION = "41\.23"/);
  const app = readFileSync(new URL('../lib/samdo/comfyui.js', import.meta.url), 'utf8');
  assert.match(app, /OHU_NODES_VERSION = '41\.23'/);
});

test('구조 보존 denoise — 기본 1, 지정하면 패스 KSampler에 그대로', () => {
  const def = buildQwenWorkflow(base);
  const ksDef = Object.values(def.prompt).find((n) => n.class_type === 'KSampler');
  assert.equal(ksDef.inputs.denoise, 1);
  assert.equal(def.info.denoise, 1);
  const low = buildQwenWorkflow({ ...base, denoise: 0.75 });
  const ksLow = Object.values(low.prompt).find((n) => n.class_type === 'KSampler');
  assert.equal(ksLow.inputs.denoise, 0.75);
  assert.equal(low.info.denoise, 0.75);
  const clamped = buildQwenWorkflow({ ...base, denoise: 0.1 });
  const ksClamped = Object.values(clamped.prompt).find((n) => n.class_type === 'KSampler');
  assert.equal(ksClamped.inputs.denoise, 0.3);
});
