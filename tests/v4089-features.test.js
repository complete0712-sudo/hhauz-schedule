// v40.89 — 카메라 후처리(OHUCameraFinish) + 3차 미세 디테일 + 실사 밸런스(photo 재조정).
// ※ scene.js 를 import 하지 않는다(v4088-server 와 같은 이유 — 저장소 주소가 얼어 버린다).
import test from 'node:test';
import assert from 'node:assert/strict';
import { startApp } from './helpers/app-server.mjs';
import { startMockComfy, makePng } from './helpers/mock-comfyui.mjs';
import { buildOhuWorkflow, MODES, QUALITY, CAMERA_FINISH_LEVELS } from '../lib/samdo/comfy-workflow.js';
import { buildQwenWorkflow } from '../lib/samdo/comfy-qwen.js';
import { buildWorkflow, buildEngineWorkflow, viewLightLine, REQUIRED_NODES, QWEN_REQUIRED_NODES } from '../lib/samdo/comfyui.js';

const MATS = [{ image: 'mat.png', name: '오크 강마루', category: '마루', place: '거실 바닥' }];

function ofType(g, type) { return Object.entries(g).filter(([, n]) => n.class_type === type); }
function checkRefs(g) {
  for (const [id, n] of Object.entries(g)) {
    for (const v of Object.values(n.inputs || {})) {
      if (Array.isArray(v) && typeof v[0] === 'string') assert.ok(g[v[0]], id + ' → ' + v[0] + ' 참조 존재');
    }
  }
}

/* ============================================================ ① 카메라 후처리 — SDXL */

test('SDXL — 카메라 후처리는 조명 보정 뒤·저장 바로 앞, 기본 켬·약하게', () => {
  const b = buildOhuWorkflow({ source: 's.png', quality: 'high', seed: 7 });
  checkRefs(b.prompt);
  const fin = ofType(b.prompt, 'OHUCameraFinish');
  assert.equal(fin.length, 1);
  const adj = ofType(b.prompt, 'OHULightAdjust')[0];
  assert.equal(fin[0][1].inputs.image[0], adj[0], '입력 = 조명 보정 출력');
  assert.equal(ofType(b.prompt, 'SaveImage')[0][1].inputs.images[0], fin[0][0], '출력 → SaveImage');
  const p = CAMERA_FINISH_LEVELS.low;
  for (const k of ['grain', 'vignette', 'chroma', 'corner', 'contrast', 'saturation']) {
    assert.equal(fin[0][1].inputs[k], p[k], '약하게 프리셋 ' + k);
  }
  assert.equal(b.info.cameraFinish, true);
  assert.equal(b.info.cameraFinishLevel, 'low');
});

test('SDXL — 카메라 후처리 끄면 노드가 없고, 강하게면 프리셋 값이 그대로 들어간다', () => {
  const off = buildOhuWorkflow({ source: 's.png', quality: 'high', seed: 7, cameraFinish: false });
  checkRefs(off.prompt);
  assert.equal(ofType(off.prompt, 'OHUCameraFinish').length, 0);
  const adj = ofType(off.prompt, 'OHULightAdjust')[0];
  assert.equal(ofType(off.prompt, 'SaveImage')[0][1].inputs.images[0], adj[0], '끄면 조명 보정 → 저장 직행');
  assert.equal(off.info.cameraFinish, false);

  const hi = buildOhuWorkflow({ source: 's.png', quality: 'high', seed: 7, cameraFinishLevel: 'high' });
  const fin = ofType(hi.prompt, 'OHUCameraFinish')[0][1];
  assert.equal(fin.inputs.grain, CAMERA_FINISH_LEVELS.high.grain);
  assert.equal(fin.inputs.chroma, CAMERA_FINISH_LEVELS.high.chroma);
  assert.equal(hi.info.cameraFinishLevel, 'high');
  const mid = buildOhuWorkflow({ source: 's.png', quality: 'high', seed: 7, cameraFinishLevel: '???' });
  assert.equal(mid.info.cameraFinishLevel, 'low', '모르는 강도는 약하게로');
});

/* ============================================================ ② 3차 미세 디테일 */

test('SDXL — 3차 미세 디테일은 high·ultra 만, 낮은 denoise 로 tile 조건을 재사용한다', () => {
  const basic = buildOhuWorkflow({ source: 's.png', quality: 'basic', seed: 7 });
  assert.equal(basic.info.detailPass, false, 'basic 은 생략(속도)');
  assert.equal(ofType(basic.prompt, 'KSampler').length, 2, 'basic 샘플러는 1차+2차');

  for (const [q, steps, den] of [['high', 12, 0.22], ['ultra', 16, 0.25]]) {
    const b = buildOhuWorkflow({ source: 's.png', quality: q, seed: 7, materials: MATS });
    checkRefs(b.prompt);
    assert.equal(b.info.detailPass, true, q);
    assert.equal(b.info.detailSteps, steps);
    assert.equal(b.info.detailDenoise, den);
    const third = ofType(b.prompt, 'KSampler').find(([, n]) => n._meta && /3차/.test(n._meta.title || ''));
    assert.ok(third, q + ' 3차 샘플러 존재');
    assert.equal(third[1].inputs.denoise, den);
    assert.equal(third[1].inputs.steps, steps);
    /* 3차는 2차 디코드 결과를 인코드한 latent 를 쓰고, 조건은 2차와 같은 tile 출력 */
    const latNode = b.prompt[third[1].inputs.latent_image[0]];
    assert.equal(latNode.class_type, 'VAEEncode');
    const second = ofType(b.prompt, 'KSampler').find(([, n]) => n._meta && /2차/.test(n._meta.title || ''));
    assert.deepEqual(third[1].inputs.positive, second[1].inputs.positive, 'tile 조건 재사용');
  }
});

/* ============================================================ ③ 실사 밸런스(photo 재조정) */

test('photo 모드 — 실사 밸런스 값(구조는 선 위주로 약하게, 질감은 풀기)', () => {
  assert.equal(MODES.photo.denoise, 0.9, '실사 우선 denoise 유지');
  assert.deepEqual(MODES.photo.depth, { strength: 0.65, end: 0.7 });
  assert.deepEqual(MODES.photo.canny, { strength: 0.5, end: 0.55 });
  assert.deepEqual(MODES.photo.tile, { strength: 0.45, end: 0.9 });
  assert.equal(MODES.photo.inpaintDenoise, 0.7);
  /* 구조 우선은 그대로 — 제안서용 배치가 흔들리면 안 된다 */
  assert.deepEqual(MODES.structure.depth, { strength: 0.85, end: 0.9 });
  assert.deepEqual(MODES.structure.canny, { strength: 0.7, end: 0.85 });
  assert.deepEqual(MODES.structure.tile, { strength: 0.7, end: 1.0 });
  /* 그래프에 실제로 반영된다 */
  const b = buildOhuWorkflow({ source: 's.png', quality: 'high', mode: 'photo', seed: 7 });
  const cns = ofType(b.prompt, 'ControlNetApplyAdvanced');
  const depthCn = cns.find(([, n]) => b.prompt[n.inputs.control_net[0]].inputs.type === 'depth');
  assert.equal(depthCn[1].inputs.strength, 0.65);
  assert.equal(depthCn[1].inputs.end_percent, 0.7);
  const cannyCn = cns.find(([, n]) => /canny/.test(b.prompt[n.inputs.control_net[0]].inputs.type || ''));
  assert.equal(cannyCn[1].inputs.strength, 0.5);
  assert.equal(cannyCn[1].inputs.end_percent, 0.55);
  /* 화질 단계의 디테일 패스 정의 */
  assert.equal(QUALITY.basic.detailSteps, 0);
  assert.equal(QUALITY.high.detailDenoise, 0.22);
  assert.equal(QUALITY.ultra.detailSteps, 16);
});

/* ============================================================ ④ Qwen — 후처리만 */

test('Qwen — 카메라 후처리만 붙고 디테일 패스는 없다', () => {
  const b = buildQwenWorkflow({ source: 's.png', quality: 'high', seed: 5 });
  checkRefs(b.prompt);
  const fin = ofType(b.prompt, 'OHUCameraFinish');
  assert.equal(fin.length, 1);
  assert.equal(fin[0][1].inputs.image[0], ofType(b.prompt, 'OHULightAdjust')[0][0]);
  assert.equal(ofType(b.prompt, 'SaveImage')[0][1].inputs.images[0], fin[0][0]);
  assert.equal(b.info.cameraFinish, true);
  assert.equal(b.info.detailPass, false);
  const off = buildQwenWorkflow({ source: 's.png', seed: 5, cameraFinish: false });
  assert.equal(ofType(off.prompt, 'OHUCameraFinish').length, 0);
});

/* ============================================================ ⑤ 어댑터 · 표시 */

test('어댑터 — 카메라 필드 전달 · 체크리스트 · 요약/파이프라인 표시', () => {
  const s = buildWorkflow({ quality: 'high', mode: 'photo', seed: 1, cameraFinishLevel: 'medium' });
  assert.equal(s.cameraFinish, true);
  assert.equal(s.cameraFinishLevel, 'medium');
  assert.equal(s.detailPass, true, '고화질이면 3차 패스');
  assert.ok(s.nodesUsed.indexOf('OHUCameraFinish') >= 0);
  assert.ok(s.pipeline.some((x) => /카메라 후처리 보통/.test(x)), '파이프라인에 후처리');
  assert.ok(s.pipeline.some((x) => /미세 디테일\(3차\)/.test(x)), '파이프라인에 3차 패스');

  const m = buildWorkflow({ quality: 'medium', seed: 1 });
  assert.equal(m.detailPass, false, '기본 화질은 3차 없음');

  const q = buildEngineWorkflow({ engine: 'qwen', variant: 'gguf', quality: 'high', seed: 1 });
  assert.equal(q.cameraFinish, true);
  assert.equal(q.detailPass, false);
  assert.ok(q.nodesUsed.indexOf('OHUCameraFinish') >= 0);

  for (const list of [REQUIRED_NODES, QWEN_REQUIRED_NODES]) {
    assert.ok(list.some((n) => n.name === 'OHUCameraFinish'), '연결 테스트 목록에 카메라 후처리');
  }
  /* 요약: 기본(켬·약하게)은 안 적고, 보통·끔만 적는다 */
  assert.ok(!/카메라 후처리/.test(viewLightLine({})), '기본값은 요약에서 뺀다');
  assert.match(viewLightLine({ cameraFinishLevel: 'medium' }), /카메라 후처리 보통/);
  assert.match(viewLightLine({ cameraFinish: false }), /카메라 후처리 끔/);
});

/* ============================================================ ⑥ 서버 흐름 */

test('서버 — 카메라 후처리 값이 작업·제출 그래프·결과 기록까지 흐른다', async (t) => {
  const comfy = await startMockComfy({});
  const app = await startApp({ env: { EDIT_PIN: '7015', OPENAI_API_KEY: '', GEMINI_API_KEY: '' } });
  const call = async (method, path, opts = {}) => {
    const headers = {};
    if (opts.token) headers.Authorization = 'Bearer ' + opts.token;
    let body;
    if (opts.body !== undefined) { headers['Content-Type'] = 'application/json'; body = JSON.stringify(opts.body); }
    const res = await fetch(app.url + path, { method, headers, body });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch (e) { json = null; }
    return { status: res.status, body: json };
  };
  try {
    const login = await call('POST', '/api/schedule', { body: { action: 'login', pin: '7015' } });
    const token = login.body.token;
    const made = await call('POST', '/api/schedule', { token, body: { action: 'create-site', site: { name: 'v4089검증', start: '2026-12-10', end: '2026-12-20' } } });
    const siteId = ((made.body && made.body.sites) || []).filter((s) => s.name === 'v4089검증')[0].id;
    await call('POST', '/api/samdo/config', { token, body: { comfyuiUrl: comfy.url, imageProvider: 'comfyui' } });
    const png = makePng(768, 512).toString('base64');
    const up = await call('POST', '/api/samdo/upload', { token, body: { data: 'data:image/png;base64,' + png, name: '원본.png' } });
    assert.equal(up.body.ok, true, JSON.stringify(up.body));

    /* 강하게 + 고화질 → 후처리 노드 + 3차 패스가 제출 그래프에 있다 */
    const created = await call('POST', '/api/samdo/jobs', {
      token,
      body: { siteId, sourceFileId: up.body.fileId, taskType: 'full', fields: { space: '욕실' }, quality: 'high', cameraFinish: true, cameraFinishLevel: 'high' }
    });
    assert.equal(created.body.ok, true, JSON.stringify(created.body));
    assert.equal(created.body.job.cameraFinish, true);
    assert.equal(created.body.job.cameraFinishLevel, 'high');
    const run = await call('POST', '/api/samdo/jobs/' + created.body.job.id + '/run', { token, body: {} });
    assert.equal(run.body.ok, true, JSON.stringify(run.body));
    const c = run.body.job.comfy;
    assert.equal(c.cameraFinish, true);
    assert.equal(c.cameraFinishLevel, 'high');
    assert.equal(c.detailPass, true, '고화질이면 3차 미세 디테일 기록');
    const g1 = comfy.state.prompts[comfy.state.prompts.length - 1].prompt;
    const types1 = Object.values(g1).map((n) => n.class_type);
    assert.ok(types1.indexOf('OHUCameraFinish') >= 0, '제출 그래프에 후처리 노드');
    const save1 = Object.values(g1).find((n) => n.class_type === 'SaveImage');
    assert.equal(g1[save1.inputs.images[0]].class_type, 'OHUCameraFinish', '저장 바로 앞이 후처리');
    const finNode = Object.values(g1).find((n) => n.class_type === 'OHUCameraFinish');
    assert.equal(finNode.inputs.grain, CAMERA_FINISH_LEVELS.high.grain, '강하게 프리셋 값');

    /* 끄면 제출 그래프에 노드가 없다 */
    const created2 = await call('POST', '/api/samdo/jobs', {
      token,
      body: { siteId, sourceFileId: up.body.fileId, taskType: 'full', fields: { space: '욕실' }, quality: 'medium', cameraFinish: false }
    });
    assert.equal(created2.body.job.cameraFinish, false);
    const run2 = await call('POST', '/api/samdo/jobs/' + created2.body.job.id + '/run', { token, body: {} });
    assert.equal(run2.body.ok, true, JSON.stringify(run2.body));
    assert.equal(run2.body.job.comfy.cameraFinish, false);
    assert.equal(run2.body.job.comfy.detailPass, false, '기본 화질은 3차 없음');
    const g2 = comfy.state.prompts[comfy.state.prompts.length - 1].prompt;
    assert.ok(!Object.values(g2).some((n) => n.class_type === 'OHUCameraFinish'), '끄면 노드 없음');
  } finally {
    await app.close();
    await comfy.close();
  }
});
