// v40.85 — 다른 각도로 보기 · 조명색/밝기 · 천장 다운라이트
//
// ① SDXL 그래프: 기본값(top·3500K·1.0·다운라이트 켬)은 재투영 없이 다운라이트 씨앗 + 최종 조명 보정만 붙는다
// ② 각도 프리셋: eye/left/right/door 는 OHUReprojectView(yaw·pitch) + 각도 프롬프트, 깊이 지도도 같은 각도
// ③ 파라미터 정리: 범위 밖 값은 잘리고, 모르는 각도는 top
// ④ Qwen: 지시문에 각도·천장 다운라이트 위치·색온도가 들어가고, 그래프 끝에 OHULightAdjust
// ⑤ 어댑터: buildWorkflow/buildEngineWorkflow 전달 · 연결 테스트 노드 목록 · 요약 문장
import test from 'node:test';
import assert from 'node:assert/strict';

const { buildOhuWorkflow, normalizeViewLight, VIEW_ANGLES, LIGHT_PRESETS } = await import('../lib/samdo/comfy-workflow.js');
const { buildQwenWorkflow, qwenInstruction } = await import('../lib/samdo/comfy-qwen.js');
const { buildWorkflow, buildEngineWorkflow, REQUIRED_NODES, QWEN_REQUIRED_NODES, describeRun } = await import('../lib/samdo/comfyui.js');

const ofType = (g, t) => Object.entries(g).filter(([, n]) => n.class_type === t);
function checkRefs(g) {
  for (const [id, n] of Object.entries(g)) {
    for (const [k, v] of Object.entries(n.inputs)) {
      if (Array.isArray(v)) assert.ok(g[v[0]], id + '.' + k + ' → 없는 노드 ' + v[0]);
    }
  }
}
const MATS = [{ image: 'floor.png', name: '오크 강마루', category: '바닥재' }];

/* ============================================================ ① 기본값 · 하위호환 */

test('기본값 — 탑뷰는 재투영 없이 다운라이트 씨앗 + 최종 조명 보정만 붙는다', () => {
  const b = buildOhuWorkflow({ source: 'src.png', quality: 'high', mode: 'structure', materials: MATS, seed: 3 });
  const g = b.prompt;
  checkRefs(g);
  assert.equal(ofType(g, 'OHUReprojectView').length, 0, 'top 이면 재투영 없음');
  const dl = ofType(g, 'OHUDownlight');
  assert.equal(dl.length, 1, '다운라이트 기본 켬');
  assert.equal(dl[0][1].inputs.color_temp, 3500);
  assert.equal(dl[0][1].inputs.radius, 0.13);
  /* 깊이·1차 인코드는 다운라이트를 심은 이미지를 쓴다 */
  const depthIn = ofType(g, 'DepthAnythingV2Preprocessor')[0][1].inputs.image;
  assert.equal(g[depthIn[0]].class_type, 'OHUDownlight');
  const latIn = ofType(g, 'VAEEncode')[0][1].inputs.pixels;
  assert.equal(g[latIn[0]].class_type, 'OHUDownlight');
  /* 최종 조명 보정 → (v40.89) 카메라 후처리 → SaveImage */
  const adj = ofType(g, 'OHULightAdjust');
  assert.equal(adj.length, 1);
  assert.equal(adj[0][1].inputs.color_temp, 3500);
  assert.equal(adj[0][1].inputs.brightness, 1.0);
  const fin = ofType(g, 'OHUCameraFinish');
  assert.equal(fin.length, 1, '카메라 후처리 기본 켬');
  assert.equal(fin[0][1].inputs.image[0], adj[0][0], '카메라 후처리 입력 = 조명 보정 출력');
  const save = ofType(g, 'SaveImage')[0][1];
  assert.equal(save.inputs.images[0], fin[0][0], 'SaveImage 입력 = 카메라 후처리 출력');
  /* 기존 핵심 노드는 그대로 */
  for (const t of ['ControlNetApplyAdvanced', 'OHURegionMask', 'IPAdapterAdvanced', 'KSampler', 'ImageUpscaleWithModel']) {
    assert.ok(ofType(g, t).length >= 1, t + ' 유지');
  }
  assert.equal(b.info.viewAngle, 'top');
  assert.equal(b.info.lightTempK, 3500);
  assert.equal(b.info.lightBrightness, 1.0);
  assert.equal(b.info.downlight, true);
  assert.match(b.info.positive, /soft pools of light on the floor below the marked ceiling positions, no light fixtures, no glowing discs/);
  assert.match(b.info.positive, /warm white 3500K/);
});

test('다운라이트 끄면 씨앗 노드 없이 원본 1MP 를 그대로 쓴다', () => {
  const b = buildOhuWorkflow({ source: 'src.png', quality: 'basic', seed: 3, downlight: false });
  checkRefs(b.prompt);
  assert.equal(ofType(b.prompt, 'OHUDownlight').length, 0);
  const depthIn = ofType(b.prompt, 'DepthAnythingV2Preprocessor')[0][1].inputs.image;
  assert.equal(b.prompt[depthIn[0]].class_type, 'ImageScaleToTotalPixels');
  assert.ok(!/downlights exactly at/.test(b.info.positive));
  assert.equal(b.info.downlight, false);
  /* 조명 보정은 끄지 않는다(색온도·밝기는 별도) */
  assert.equal(ofType(b.prompt, 'OHULightAdjust').length, 1);
});

/* ============================================================ ② 각도 프리셋 */

test('각도 프리셋 — 재투영 yaw/pitch 와 각도 프롬프트, 깊이 지도도 같은 각도', () => {
  const cases = { eye: [0, -18, /eye-level view/], left: [20, -8, /left side/], right: [-20, -8, /right side/], door: [12, -14, /doorway/] };
  for (const [angle, [yaw, pitch, re]] of Object.entries(cases)) {
    const b = buildOhuWorkflow({ source: 'src.png', quality: 'high', mode: 'structure', materials: MATS, seed: 3, viewAngle: angle });
    checkRefs(b.prompt);
    const rp = ofType(b.prompt, 'OHUReprojectView');
    assert.equal(rp.length, 2, angle + ': 이미지 + 깊이 지도 재투영');
    for (const [, n] of rp) {
      assert.equal(n.inputs.yaw_deg, yaw, angle + ' yaw');
      assert.equal(n.inputs.pitch_deg, pitch, angle + ' pitch');
      assert.equal(n.inputs.focal_scale, 1.0);
    }
    /* Depth ControlNet 입력은 재투영된 깊이 지도 */
    const cnDepth = ofType(b.prompt, 'ControlNetApplyAdvanced')
      .find(([, n]) => b.prompt[n.inputs.control_net[0]].inputs.type === 'depth');
    assert.equal(b.prompt[cnDepth[1].inputs.image[0]].class_type, 'OHUReprojectView', angle + ': depth 입력 재투영본');
    /* 1차 인코드·영역 인식은 재투영된 이미지 */
    const latIn = ofType(b.prompt, 'VAEEncode')[0][1].inputs.pixels;
    assert.equal(b.prompt[latIn[0]].class_type, 'OHUReprojectView');
    const segIn = ofType(b.prompt, 'OneFormer-ADE20K-SemSegPreprocessor')[0][1].inputs.image;
    assert.equal(b.prompt[segIn[0]].class_type, 'OHUReprojectView');
    assert.match(b.info.positive, re);
    assert.equal(b.info.viewAngle, angle);
    assert.equal(b.info.viewLabel, VIEW_ANGLES[angle].label);
  }
});

/* ============================================================ ③ 파라미터 정리 */

test('파라미터 정리 — 범위 밖은 자르고, 모르는 각도는 top, 프리셋 값은 그대로', () => {
  assert.deepEqual(normalizeViewLight({}), { viewAngle: 'top', view: VIEW_ANGLES.top, lightTempK: 3500, lightBrightness: 1.0, downlight: true, downlightRadius: 0.13, cameraFinish: true, cameraFinishLevel: 'low', cameraFinishParams: { label: '약하게', grain: 0.012, vignette: 0.15, chroma: 1.0, corner: 0.3, contrast: 1.02, saturation: 1.03 } });
  const c = normalizeViewLight({ viewAngle: 'drone', lightTempK: 9000, lightBrightness: 9, downlight: false });
  assert.equal(c.viewAngle, 'top');
  assert.equal(c.lightTempK, 6500);
  assert.equal(c.lightBrightness, 2.0);
  assert.equal(c.downlight, false);
  const c2 = normalizeViewLight({ lightTempK: 1000, lightBrightness: 0.1 });
  assert.equal(c2.lightTempK, 2700);
  assert.equal(c2.lightBrightness, 0.4);
  assert.deepEqual(LIGHT_PRESETS.map((p) => p.kelvin), [2700, 3500, 4000, 5000]);
  const b = buildOhuWorkflow({ source: 's.png', seed: 1, lightTempK: 2700, lightBrightness: 1.5 });
  assert.equal(ofType(b.prompt, 'OHULightAdjust')[0][1].inputs.color_temp, 2700);
  assert.equal(ofType(b.prompt, 'OHULightAdjust')[0][1].inputs.brightness, 1.5);
  assert.equal(ofType(b.prompt, 'OHUDownlight')[0][1].inputs.color_temp, 2700, '다운라이트 색도 같은 색온도');
  assert.match(b.info.positive, /warm 2700K tungsten/);
  assert.match(b.info.positive, /bright and luminous/);
});

/* v41.19 — 조명 보정 색온도 분리: 생성 이미지가 따뜻하면 4000K 틴트가 주황빛을 두 배로 만든다.
   lightAdjustTemp 를 주면 보정만 그 값으로 하고 지시문·다운라이트는 lightTempK 그대로. */
test('Qwen — lightAdjustTemp 가 있으면 조명 보정만 그 값으로, 없으면 lightTempK', () => {
  const b = buildQwenWorkflow({ source: 's.png', quality: 'high', variant: 'fp8', seed: 1, lightTempK: 4000, lightAdjustTemp: 5500 });
  const adj = ofType(b.prompt, 'OHULightAdjust');
  assert.equal(adj.length, 1);
  assert.equal(adj[0][1].inputs.color_temp, 5500, '보정은 5500K');
  assert.equal(ofType(b.prompt, 'OHUDownlight')[0][1].inputs.color_temp, 4000, '다운라이트는 4000K 그대로');
  assert.match(b.info.positive, /4000K/, '지시문도 4000K 그대로');
  assert.equal(b.info.lightAdjustTemp, 5500);
  const dflt = buildQwenWorkflow({ source: 's.png', quality: 'high', variant: 'fp8', seed: 1, lightTempK: 4000 });
  assert.equal(ofType(dflt.prompt, 'OHULightAdjust')[0][1].inputs.color_temp, 4000, '안 주면 lightTempK');
  assert.equal(dflt.info.lightAdjustTemp, 4000);
  const clip = buildQwenWorkflow({ source: 's.png', quality: 'high', variant: 'fp8', seed: 1, lightTempK: 4000, lightAdjustTemp: 9000 });
  assert.equal(ofType(clip.prompt, 'OHULightAdjust')[0][1].inputs.color_temp, 6500, '범위 밖은 6500으로 자름');
});

/* ============================================================ ④ Qwen */

test('Qwen — 각도·천장 다운라이트·색온도 지시와 최종 조명 보정', () => {
  const scene = {
    v: 1, space: 'bathroom', view: 'top_down_cutaway', objects: ['white bathtub', 'toilet'],
    annotations: { arrows: true, text: true, dimension_lines: false, light_markers: true }
  };
  const b = buildQwenWorkflow({ source: 'src.png', quality: 'high', seed: 5, scene, viewAngle: 'eye', lightTempK: 2700, lightBrightness: 1.4, materials: MATS });
  checkRefs(b.prompt);
  const enc = ofType(b.prompt, 'TextEncodeQwenImageEditPlus')[0][1];
  assert.match(enc.inputs.prompt, /Change the viewpoint to eye level/);
  assert.match(enc.inputs.prompt, /Keep the room layout/);
  assert.ok(!/Keep the same camera angle/.test(enc.inputs.prompt), '각도를 바꿀 때는 카메라 고정 문구를 쓰지 않는다');
  assert.match(enc.inputs.prompt, /recessed ceiling downlights at exactly those ceiling positions/);
  assert.match(enc.inputs.prompt, /never move them onto walls/);
  assert.match(enc.inputs.prompt, /2700K/);
  assert.match(enc.inputs.prompt, /bright and luminous/);
  /* 다운라이트 씨앗이 1MP 맞춤 앞 */
  const scaleIn = ofType(b.prompt, 'FluxKontextImageScale')[0][1].inputs.image;
  assert.equal(b.prompt[scaleIn[0]].class_type, 'OHUDownlight');
  /* 최종 조명 보정 → (v40.89) 카메라 후처리 → 저장 */
  const adj = ofType(b.prompt, 'OHULightAdjust');
  assert.equal(adj.length, 1);
  assert.equal(adj[0][1].inputs.color_temp, 2700);
  assert.equal(adj[0][1].inputs.brightness, 1.4);
  const fin = ofType(b.prompt, 'OHUCameraFinish');
  assert.equal(fin.length, 1, 'Qwen 도 카메라 후처리 기본 켬');
  assert.equal(fin[0][1].inputs.image[0], adj[0][0]);
  assert.equal(ofType(b.prompt, 'SaveImage')[0][1].inputs.images[0], fin[0][0]);
  assert.equal(b.info.viewAngle, 'eye');
  assert.equal(b.info.lightTempK, 2700);

  /* top 기본값 — 카메라 고정 문구 유지, 다운라이트 지시 포함 */
  const t = qwenInstruction({ first: true, materials: [], scene });
  assert.match(t, /Keep the same camera angle/);
  assert.match(t, /do not draw any light fixtures, ceiling lights, or glowing discs/);
  assert.match(t, /only soft pools of 3500K light on the floor and water below those positions/);
  assert.match(t, /3500K/);
  /* 다운라이트를 끄면 씨앗도 없고 천장 고정 지시도 약해진다 */
  const off = buildQwenWorkflow({ source: 'src.png', seed: 5, downlight: false });
  assert.equal(ofType(off.prompt, 'OHUDownlight').length, 0);
  assert.equal(ofType(off.prompt, 'OHULightAdjust').length, 1);
});

/* ============================================================ ⑤ 어댑터 */

test('어댑터 — 파라미터 전달 · 노드 체크리스트 · 요약 문장', () => {
  const s = buildWorkflow({ quality: 'high', mode: 'structure', seed: 1, viewAngle: 'door', lightTempK: 5000, lightBrightness: 0.8, downlight: true });
  assert.equal(s.viewAngle, 'door');
  assert.equal(s.viewLabel, '문 앞');
  assert.equal(s.lightTempK, 5000);
  assert.ok(s.nodesUsed.indexOf('OHUReprojectView') >= 0);
  assert.ok(s.nodesUsed.indexOf('OHUDownlight') >= 0);
  assert.ok(s.nodesUsed.indexOf('OHULightAdjust') >= 0);
  const q = buildEngineWorkflow({ engine: 'qwen', variant: 'gguf', quality: 'high', seed: 1, viewAngle: 'left', lightTempK: 4000 });
  assert.equal(q.viewAngle, 'left');
  assert.equal(q.lightTempK, 4000);
  assert.ok(q.nodesUsed.indexOf('OHULightAdjust') >= 0);
  for (const name of ['OHUDownlight', 'OHULightAdjust', 'OHUReprojectView']) {
    assert.ok(REQUIRED_NODES.some((n) => n.name === name), name + ' 연결 테스트 목록에 있음');
  }
  for (const name of ['OHUDownlight', 'OHULightAdjust']) {
    assert.ok(QWEN_REQUIRED_NODES.some((n) => n.name === name), name + ' Qwen 목록에 있음');
  }
  const line = describeRun({ quality: 'high', mode: 'structure', viewAngle: 'eye', lightTempK: 2700, lightBrightness: 1.2, downlight: true });
  assert.match(line, /각도 눈높이/);
  assert.match(line, /조명 2700K · 밝기 1.2 · 천장 다운라이트/);
  const plain = describeRun({ quality: 'high', mode: 'structure' });
  assert.ok(!/각도/.test(plain), '탑뷰면 각도 문구 없음');
});
