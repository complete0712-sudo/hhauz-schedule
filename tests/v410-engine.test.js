// v41.0 — 차세대 엔진: 상업 라이선스 모델 교체 + 워크플로 A~E 단계 분리.
// ※ scene.js 를 import 하지 않는다(v4088-server 와 같은 이유).
import test from 'node:test';
import assert from 'node:assert/strict';
import { startApp } from './helpers/app-server.mjs';
import { startMockComfy, makePng } from './helpers/mock-comfyui.mjs';
import { buildOhuWorkflow, MODELS, WORKFLOW_STAGES } from '../lib/samdo/comfy-workflow.js';
import { buildQwenWorkflow, QWEN_MODELS } from '../lib/samdo/comfy-qwen.js';
import { buildWorkflow, buildEngineWorkflow, COMFY_MODELS } from '../lib/samdo/comfyui.js';

const MATS = [{ image: 'mat.png', name: '오크 강마루', category: '마루', place: '거실 바닥' }];

function stageKeys(stages) { return (stages || []).map((s) => s.key); }
function stageSum(stages) { return (stages || []).reduce((a, s) => a + s.nodes, 0); }

/* ============================================================ ① 상업 라이선스 교체 */

test('모델 교체 — 깊이는 Small(Apache-2.0), 업스케일은 RealESRGAN(BSD-3)', () => {
  /* Depth Anything V2 Large(vitl)는 CC BY-NC(비상업) — Small(vits)만 Apache-2.0 */
  assert.equal(MODELS.depthAnything, 'depth_anything_v2_vits.pth');
  assert.equal(COMFY_MODELS.depthAnything, 'depth_anything_v2_vits.pth');
  /* 4x-UltraSharp 는 CC BY-NC-SA(비상업) — RealESRGAN_x4plus(BSD-3)로 교체 */
  assert.equal(MODELS.upscaler, 'RealESRGAN_x4plus.pth');
  assert.equal(COMFY_MODELS.upscaler, 'RealESRGAN_x4plus.pth');
  assert.equal(QWEN_MODELS.upscaler, 'RealESRGAN_x4plus.pth');
  /* 그래프에 실제로 그 파일명이 들어간다 */
  const b = buildOhuWorkflow({ source: 's.png', quality: 'high', seed: 1 });
  const depth = Object.values(b.prompt).find((n) => n.class_type === 'DepthAnythingV2Preprocessor');
  assert.equal(depth.inputs.ckpt_name, 'depth_anything_v2_vits.pth');
  const up = Object.values(b.prompt).find((n) => n.class_type === 'UpscaleModelLoader');
  assert.equal(up.inputs.model_name, 'RealESRGAN_x4plus.pth');
  const q = buildQwenWorkflow({ source: 's.png', quality: 'xhigh', seed: 1, size: { width: 1200, height: 900 } });
  const qup = Object.values(q.prompt).find((n) => n.class_type === 'UpscaleModelLoader');
  assert.equal(qup.inputs.model_name, 'RealESRGAN_x4plus.pth');
});

/* ============================================================ ② A~E 단계 분리 */

test('SDXL — 모든 노드가 정확히 한 단계에 속하고 A~E 가 모두 구성된다', () => {
  assert.deepEqual(WORKFLOW_STAGES.map((s) => s.key), ['A', 'B', 'C', 'D', 'E']);
  const b = buildOhuWorkflow({ source: 's.png', quality: 'high', seed: 1, materials: MATS });
  assert.deepEqual(stageKeys(b.info.stages), ['A', 'B', 'C', 'D', 'E'], '자재+고화질이면 5단계 전부');
  assert.equal(stageSum(b.info.stages), Object.keys(b.prompt).length, '단계 노드 수 합 = 전체 노드 수');

  const basic = buildOhuWorkflow({ source: 's.png', quality: 'basic', seed: 1 });
  assert.equal(stageSum(basic.info.stages), Object.keys(basic.prompt).length);
  assert.ok(stageKeys(basic.info.stages).indexOf('C') >= 0, 'basic 도 2차 디테일(C)이 있다');
  assert.ok(stageKeys(basic.info.stages).indexOf('E') >= 0);

  const ultra = buildOhuWorkflow({ source: 's.png', quality: 'ultra', seed: 1, size: { width: 1600, height: 1200 } });
  assert.equal(stageSum(ultra.info.stages), Object.keys(ultra.prompt).length);
});

test('Qwen — 단계는 A·B·(E)·D, C(재질·디테일)는 없다', () => {
  const hi = buildQwenWorkflow({ source: 's.png', quality: 'high', seed: 1 });
  assert.deepEqual(stageKeys(hi.info.stages), ['A', 'B', 'D', 'E'], '고화질은 업스케일(E) 포함, 표시는 분류 순(A→E)');
  assert.equal(stageSum(hi.info.stages), Object.keys(hi.prompt).length);
  const mid = buildQwenWorkflow({ source: 's.png', quality: 'medium', seed: 1 });
  assert.deepEqual(stageKeys(mid.info.stages), ['A', 'B', 'D'], '기본은 업스케일 없어 E 없음');
  assert.equal(stageSum(mid.info.stages), Object.keys(mid.prompt).length);
});

test('어댑터 — 단계 구성이 반환값까지 흐른다', () => {
  const s = buildWorkflow({ quality: 'high', mode: 'photo', seed: 1, materials: [{ image: 'm.png', title: '오크 강마루', label: '바닥', category: '바닥재' }] });
  assert.deepEqual(stageKeys(s.stages), ['A', 'B', 'C', 'D', 'E']);
  const q = buildEngineWorkflow({ engine: 'qwen', variant: 'gguf', quality: 'high', seed: 1 });
  assert.ok(stageKeys(q.stages).indexOf('C') < 0);
  assert.ok(stageKeys(q.stages).indexOf('D') >= 0);
});

/* ============================================================ ③ 서버 흐름 */

test('서버 — 결과 기록에 단계 구성이 남는다', async (t) => {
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
    const made = await call('POST', '/api/schedule', { token, body: { action: 'create-site', site: { name: 'v410검증', start: '2026-12-10', end: '2026-12-20' } } });
    const siteId = ((made.body && made.body.sites) || []).filter((s) => s.name === 'v410검증')[0].id;
    await call('POST', '/api/samdo/config', { token, body: { comfyuiUrl: comfy.url, imageProvider: 'comfyui' } });
    const png = makePng(768, 512).toString('base64');
    const up = await call('POST', '/api/samdo/upload', { token, body: { data: 'data:image/png;base64,' + png, name: '원본.png' } });
    assert.equal(up.body.ok, true, JSON.stringify(up.body));
    const created = await call('POST', '/api/samdo/jobs', {
      token,
      body: { siteId, sourceFileId: up.body.fileId, taskType: 'full', fields: { space: '욕실' }, quality: 'high' }
    });
    assert.equal(created.body.ok, true, JSON.stringify(created.body));
    const run = await call('POST', '/api/samdo/jobs/' + created.body.job.id + '/run', { token, body: {} });
    assert.equal(run.body.ok, true, JSON.stringify(run.body));
    const stages = run.body.job.comfy.stages;
    assert.ok(Array.isArray(stages) && stages.length >= 4, '단계 기록 존재');
    for (const k of ['A', 'B', 'D']) assert.ok(stageKeys(stages).indexOf(k) >= 0, k + ' 단계 포함');
    /* 제출 그래프도 교체된 모델 파일명을 쓴다 */
    const g = comfy.state.prompts[comfy.state.prompts.length - 1].prompt;
    const depth = Object.values(g).find((n) => n.class_type === 'DepthAnythingV2Preprocessor');
    assert.equal(depth.inputs.ckpt_name, 'depth_anything_v2_vits.pth');
  } finally {
    await app.close();
    await comfy.close();
  }
});
