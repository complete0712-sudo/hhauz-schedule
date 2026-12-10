// v40.88 — 실사 인식 묶음: 거울·유리 반사 · 기존 조명 추정 · 카메라 인식 ·
//           재질 거칠기 · SAM 정밀 경계(폴백 구조) · 원본 톤 샘플링
//
// 전부 fail-soft: 추정·탐지가 없으면 기존 동작 그대로.
import test from 'node:test';
import assert from 'node:assert/strict';

const comfyui = await import('../lib/samdo/comfyui.js');
const { buildWorkflow, buildEngineWorkflow, testConnection, detectSam, correctViewLight } = comfyui;
const { buildOhuWorkflow, normalizeViewLight } = await import('../lib/samdo/comfy-workflow.js');
const { normalizeScene, sceneLine, sceneForSdxl } = await import('../lib/samdo/scene.js');
const { buildQwenWorkflow } = await import('../lib/samdo/comfy-qwen.js');
const { roughnessOfMaterial, roughnessPhraseEn } = await import('../lib/samdo/texture.js');
const { estimateLightFromPixels, sampleTone, adjustLightForTone, kelvinFromRatio, lightEstimateHint } = await import('../lib/samdo/light-estimate.js');
const { startMockComfy } = await import('./helpers/mock-comfyui.mjs');

const ofType = (g, t) => Object.entries(g).filter(([, n]) => n.class_type === t);

/** 단색·기울기 그림을 RGB 배열로 만든다 */
function makePixels(w, h, fn) {
  const px = new Uint8Array(w * h * 3);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const [r, g, b] = fn(x, y);
    const o = (y * w + x) * 3;
    px[o] = r; px[o + 1] = g; px[o + 2] = b;
  }
  return px;
}

/* ============================================================ 2) 기존 조명 추정 */

test('조명 추정 — 따뜻한 빛은 낮은 K, 중성은 6500K, 방향은 밝은 쪽', () => {
  assert.equal(kelvinFromRatio(1.0), 6500);
  assert.ok(kelvinFromRatio(2.0) <= 2800, 'R/B 2배는 텅스텐급: ' + kelvinFromRatio(2.0));
  assert.equal(kelvinFromRatio(0), null);
  assert.equal(kelvinFromRatio(NaN), null);

  const W = 40, H = 30;
  /* 따뜻한 실내: 밝은 픽셀의 R 이 B 의 2배 */
  const warm = makePixels(W, H, (x, y) => (y < 8 ? [240, 180, 120] : [120, 100, 80]));
  const ew = estimateLightFromPixels(warm, W, H);
  assert.ok(ew.kelvin <= 3000, '따뜻한 사진 → 낮은 색온도: ' + ew.kelvin);
  assert.equal(ew.direction.from, 'top', '위쪽이 밝으면 빛은 위에서');

  /* 중성 주광 */
  const neutral = makePixels(W, H, () => [200, 200, 200]);
  const en = estimateLightFromPixels(neutral, W, H);
  assert.equal(en.kelvin, 6500);
  assert.equal(en.direction.from, 'even');

  /* 왼쪽이 밝은 기울기 */
  const grad = makePixels(W, H, (x) => { const v = Math.round(230 - x * 4); return [v, v, v]; });
  const eg = estimateLightFromPixels(grad, W, H);
  assert.equal(eg.direction.from, 'left');
  assert.ok(eg.direction.strength > 0.1);

  assert.equal(estimateLightFromPixels(null, W, H), null);
  assert.equal(estimateLightFromPixels(new Uint8Array(10), W, H), null);
  assert.match(lightEstimateHint(ew), /about \d+K/);
  assert.equal(lightEstimateHint(null), '');
  assert.equal(lightEstimateHint({ kelvin: null }), '');
});

/* ============================================================ 6) 원본 톤 샘플링 · 미세 조정 */

test('톤 샘플링 — 평균 밝기·대비를 재고, 어두운 원본은 밝기를 올려 맞춘다', () => {
  const W = 40, H = 30;
  const dark = makePixels(W, H, (x, y) => (y < 15 ? [90, 90, 90] : [50, 50, 50]));
  const tone = sampleTone(dark, W, H);
  assert.ok(Math.abs(tone.meanLuma - 70 / 255) < 0.01, 'mean=' + tone.meanLuma);
  assert.ok(tone.contrast > 0.1 && tone.contrast < 0.2, 'contrast=' + tone.contrast);

  const adj = adjustLightForTone({ lightTempK: 3500, lightBrightness: 1.0 }, tone);
  assert.ok(adj, '어두운 원본이면 조정이 생긴다');
  assert.equal(adj.lightBrightness, 1.18, '밝기 보정은 +18% 상한에 걸린다');
  assert.match(adj.note, /원본 톤 맞춤/);

  /* 이미 중간 밝기면 바꿀 게 없다 */
  const mid = { meanLuma: 0.55, contrast: 0.4, kelvin: 3500 };
  assert.equal(adjustLightForTone({ lightTempK: 3500, lightBrightness: 1 }, mid), null);
  /* 색온도가 크게 벌어지면 1/4 만큼만 따라간다 */
  const warmTone = { meanLuma: 0.55, contrast: 0.4, kelvin: 2700 };
  const adj2 = adjustLightForTone({ lightTempK: 6500, lightBrightness: 1 }, warmTone);
  assert.equal(adj2.lightTempK, 5550, '6500 + (2700-6500)/4 = 5550');
  assert.equal(adjustLightForTone({ lightTempK: 3500, lightBrightness: 1 }, null), null);
  assert.equal(sampleTone(null, W, H), null);
});

/* ============================================================ 1) 거울 · 유리 반사 인식 */

test('장면 — 거울·유리 위치를 정리하고 프롬프트·지시문에 반사 규칙이 들어간다', () => {
  const s = normalizeScene({
    space: 'bathroom', space_ko: '욕실', view: 'eye_level',
    mirror_position: 'front', glass_position: 'right',
    camera_height: 'eye_level', camera_fov: 'normal', camera_tilt_deg: 10
  });
  assert.deepEqual(s.mirror, { position: 'front' });
  assert.deepEqual(s.glass, { position: 'right' });
  assert.deepEqual(s.camera, { height: 'eye_level', fov: 'normal', tiltDeg: 10 });
  const line = sceneLine(s);
  assert.match(line, /거울 앞쪽/);
  assert.match(line, /유리 오른쪽/);
  assert.match(line, /카메라 눈높이/);

  const h = sceneForSdxl(s);
  assert.match(h.extra, /mirror reflects only what would really be opposite it/);
  assert.match(h.extra, /never duplicate fixtures/);
  assert.match(h.extra, /glass panel stays transparent/);

  const q = buildQwenWorkflow({ source: 's.png', seed: 1, scene: s });
  const t = q.info.instructions.join(' ');
  assert.match(t, /There is a mirror on the front side/);
  assert.match(t, /never duplicate the sink, toilet, bathtub/);
  assert.match(t, /There is a glass panel on the right side/);

  const none = normalizeScene({ mirror_position: 'none', glass_position: 'none', camera_height: 'space' });
  assert.equal(none.camera.height, '');
  assert.ok(!/거울|유리|카메라/.test(sceneLine(none)));
  const h2 = sceneForSdxl(none);
  assert.ok(!/mirror reflects/.test(h2.extra));
});

/* ============================================================ 3) 카메라 인식 → 각도 보정 */

test('카메라 보정 — 이미 눈높이면 유지, 높은 각도면 pitch 를 줄이고, 추정 없으면 그대로', () => {
  const eyeScene = normalizeScene({ camera_height: 'eye_level' });
  const c1 = correctViewLight({ viewAngle: 'eye', scene: eyeScene });
  assert.equal(c1.viewAngle, 'top', '눈높이 원본 + 눈높이 요청 = 재투영 안 함');
  assert.match(c1.cameraNote, /이미 눈높이/);

  const highScene = normalizeScene({ camera_height: 'high' });
  const c2 = correctViewLight({ viewAngle: 'eye', scene: highScene });
  assert.equal(c2.viewAngle, 'eye');
  assert.equal(c2.pitchDeg, -10.8, 'preset -18 × 0.6');

  const c3 = correctViewLight({ viewAngle: 'eye' });
  assert.deepEqual(c3, { viewAngle: 'eye', pitchDeg: null, cameraNote: '' });
  const c4 = correctViewLight({ viewAngle: 'top', scene: highScene });
  assert.equal(c4.pitchDeg, null, '탑뷰 유지에는 보정이 없다');

  /* 그래프까지 흐른다 */
  const b = buildWorkflow({ quality: 'high', seed: 1, viewAngle: 'eye', scene: highScene });
  assert.equal(ofType(b.workflow, 'OHUReprojectView')[0][1].inputs.pitch_deg, -10.8);
  assert.match(b.cameraNote, /pitch/);
  const b2 = buildWorkflow({ quality: 'high', seed: 1, viewAngle: 'eye', scene: eyeScene });
  assert.equal(ofType(b2.workflow, 'OHUReprojectView').length, 0, '눈높이 유지면 재투영 노드가 없다');
  assert.equal(normalizeViewLight({ viewAngle: 'eye', pitchDeg: -10 }).view.pitch, -10);
  assert.equal(normalizeViewLight({ viewAngle: 'eye' }).view.pitch, -18);
  const e = buildEngineWorkflow({ engine: 'qwen', quality: 'high', seed: 1, viewAngle: 'eye', scene: eyeScene });
  assert.equal(e.viewAngle, 'top');
});

/* ============================================================ 4) 재질 거칠기 · 반사도 */

test('거칠기 — 마감 단서가 광택 등급이 되고 프롬프트에 반사 문구로 들어간다', () => {
  assert.equal(roughnessOfMaterial({ name: '포세린 폴리싱 타일' }), '고광택');
  assert.equal(roughnessOfMaterial({ name: '고광택 하이그로시' }), '고광택');
  assert.equal(roughnessOfMaterial({ name: '반광 새틴 벽지' }), '반광');
  assert.equal(roughnessOfMaterial({ name: '무광 강마루' }), '무광');
  assert.equal(roughnessOfMaterial({ name: '거친 천연석' }), '무광');
  assert.equal(roughnessOfMaterial({ name: '실크벽지 웜그레이' }), '보통');
  assert.match(roughnessPhraseEn({ name: '포세린 폴리싱 타일' }), /mirror-like reflections/);
  assert.match(roughnessPhraseEn({ name: '무광 강마루' }), /no mirror reflections/);
  assert.equal(roughnessPhraseEn({ name: '실크벽지 웜그레이' }), '');

  const b = buildOhuWorkflow({ source: 's.png', seed: 1, materials: [{ image: 'f.png', name: '포세린 폴리싱 타일', category: '바닥재' }] });
  assert.match(b.info.positive, /mirror-like reflections/);
  const b2 = buildOhuWorkflow({ source: 's.png', seed: 1, materials: [{ image: 'w.png', name: '실크벽지 웜그레이', category: '벽지' }] });
  assert.ok(!/mirror-like|roughness/.test(b2.info.positive), '단서 없는 자재는 기존 문구 그대로');
});

/* ============================================================ 5) SAM 정밀 경계 — 탐지 · 우선 · 폴백 */

test('SAM — 탐지하면 마스크 소스가 SAM, 없으면 OneFormer 로 떨어진다', async () => {
  assert.deepEqual(detectSam({}), { available: false, node: null });
  assert.deepEqual(detectSam({ SAMPreprocessor: {} }), { available: true, node: 'SAMPreprocessor' });
  assert.equal(detectSam({ SegmentAnything: {} }).node, 'SegmentAnything');

  const b = buildOhuWorkflow({ source: 's.png', seed: 1, maskSource: 'sam', materials: [{ image: 'f.png', name: '강마루', category: '바닥재' }] });
  assert.equal(ofType(b.prompt, 'SAMPreprocessor').length, 1);
  assert.equal(ofType(b.prompt, 'OneFormer-ADE20K-SemSegPreprocessor').length, 0);
  assert.equal(b.info.maskSource, 'sam');

  const d = buildOhuWorkflow({ source: 's.png', seed: 1, materials: [{ image: 'f.png', name: '강마루', category: '바닥재' }] });
  assert.equal(ofType(d.prompt, 'OneFormer-ADE20K-SemSegPreprocessor').length, 1);
  assert.equal(d.info.maskSource, 'oneformer');

  const withSam = await startMockComfy({ sam: true });
  try {
    const r = await testConnection(withSam.url);
    assert.equal(r.sam.available, true);
    assert.equal(r.sam.node, 'SAMPreprocessor');
    assert.equal(r.ready, true);
    const probe = await comfyui.probeSam(withSam.url);
    assert.equal(probe, 'SAMPreprocessor');
  } finally { await withSam.close(); }

  const noSam = await startMockComfy({});
  try {
    const r = await testConnection(noSam.url);
    assert.equal(r.sam.available, false);
    assert.equal(await comfyui.probeSam(noSam.url), null, '없으면 null → OneFormer 폴백');
  } finally { await noSam.close(); }
});
