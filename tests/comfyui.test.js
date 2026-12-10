// v40.80 — ComfyUI 엔진(대표님 #42561 · #42405 · #42479 · #42494 · #42694 · #42708).
//
// ① 워크플로우·프롬프트·연결 테스트는 순수 함수라 그대로 시험한다.
// ② 실행 흐름은 **실제 가짜 ComfyUI 서버**(tests/helpers/mock-comfyui.mjs)를 띄워 놓고
//    /upload/image → /prompt → /comfy_status 폴링 → /history → /view 까지 실제로 지나간다.
//    (무거운 그림은 그리지 않는다 — 흐름·저장·화면이 받는 값만 검증한다. 실제 화질은 대표님 PC 에서 확인해야 한다.)
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  COMFY_MODELS, QUALITY_PRESETS, normalizeUrl, fitSize, presetOf,
  buildWorkflow, buildComfyPrompt, testConnection, describeRun
} from '../lib/samdo/comfyui.js';
import { startApp } from './helpers/app-server.mjs';
import { startMockComfy, makePng } from './helpers/mock-comfyui.mjs';

const realFetch = globalThis.fetch;
const PNG = makePng(768, 512);
const PNG_B64 = PNG.toString('base64');

function pngDataUrl() { return 'data:image/png;base64,' + PNG_B64; }

/* ============================================================ ① 순수 함수 */

test('주소 정리 — http(s) 만 통과하고 끝 슬래시·경로를 정리한다', () => {
  assert.equal(normalizeUrl('https://abc.trycloudflare.com/'), 'https://abc.trycloudflare.com');
  assert.equal(normalizeUrl('  abc.trycloudflare.com  '), 'https://abc.trycloudflare.com');
  assert.equal(normalizeUrl('http://192.168.0.10:8188'), 'http://192.168.0.10:8188');
  assert.equal(normalizeUrl(''), '');
  assert.equal(normalizeUrl('javascript:alert(1)'), '');
  assert.equal(normalizeUrl('ftp://x.y'), '', 'http(s) 가 아니면 저장하지 않는다');
});

test('크기 — 원본 비율을 지키고 64의 배수로 맞춘다', () => {
  assert.deepEqual(fitSize(4000, 3000, 1024), { width: 1024, height: 768 });
  const portrait = fitSize(3000, 4000, 1280);
  assert.equal(portrait.height, 1280);
  assert.equal(portrait.width % 64, 0);
  assert.ok(portrait.width < portrait.height);
  const none = fitSize(0, 0, 1024);
  assert.equal(none.width % 64, 0);
});

test('화질 프리셋 — 기본 1배 · 고화질 1.5배(0.375) · 초고화질 1.75배 + 최종 3072', () => {
  assert.equal(QUALITY_PRESETS.medium.steps, 30);
  assert.equal(QUALITY_PRESETS.medium.hires.scaleBy, 0.25);
  assert.equal(QUALITY_PRESETS.medium.final, null);
  assert.equal(QUALITY_PRESETS.high.hires.scaleBy, 0.375, 'v2 기본 배율');
  assert.equal(QUALITY_PRESETS.high.final, null);
  assert.equal(QUALITY_PRESETS.xhigh.hires.scaleBy, 0.4375);
  assert.ok(QUALITY_PRESETS.xhigh.final.scaleBy > 0);
  assert.equal(QUALITY_PRESETS.medium.sampler, 'dpmpp_2m_sde');
  assert.equal(QUALITY_PRESETS.medium.hires.sampler, 'dpmpp_2m');
  assert.equal(presetOf('xhigh').key, 'xhigh');
  assert.equal(presetOf('없는값').key, 'medium');
});

test('워크플로우(기본) — v2 img2img 1MP + Union Depth/Canny, IP-Adapter·최종 업스케일 없음', () => {
  const b = buildWorkflow({ quality: 'medium', srcWidth: 4000, srcHeight: 3000, positive: 'a', negative: 'b', sourceName: 'src.png', seed: 7 });
  const wf = b.workflow;
  assert.equal(wf['4'].class_type, 'CheckpointLoaderSimple');
  assert.equal(wf['4'].inputs.ckpt_name, COMFY_MODELS.checkpoint);
  assert.equal(wf['10'].inputs.image, 'src.png');
  assert.equal(wf['11'].class_type, 'ImageScaleToTotalPixels');
  assert.equal(wf['11'].inputs.megapixels, 1);
  assert.equal(wf['11'].inputs.upscale_method, 'lanczos');
  assert.equal(wf['12'].class_type, 'DepthAnythingV2Preprocessor');
  assert.equal(wf['12'].inputs.ckpt_name, COMFY_MODELS.depthAnything);
  assert.equal(wf['13'].class_type, 'CannyEdgePreprocessor');
  assert.equal(wf['20'].class_type, 'ControlNetLoader');
  assert.equal(wf['20'].inputs.control_net_name, COMFY_MODELS.controlnetUnion);
  assert.equal(wf['21'].class_type, 'SetUnionControlNetType');
  assert.equal(wf['21'].inputs.type, 'depth');
  assert.equal(wf['22'].class_type, 'SetUnionControlNetType');
  assert.equal(wf['22'].inputs.type, 'canny/lineart/anime_lineart/mlsd');
  assert.equal(wf['40'].class_type, 'ControlNetApplyAdvanced');
  assert.equal(wf['40'].inputs.control_net[0], '21');
  assert.equal(wf['40'].inputs.strength, 0.75);
  assert.equal(wf['40'].inputs.end_percent, 0.8);
  assert.equal(wf['40'].inputs.vae[0], '4');
  assert.equal(wf['41'].inputs.control_net[0], '22');
  assert.equal(wf['41'].inputs.strength, 0.55);
  assert.equal(wf['41'].inputs.end_percent, 0.65);
  /* 원본을 그대로 VAEEncode 하는 img2img (EmptyLatentImage 없음) */
  assert.equal(wf['70'].class_type, 'VAEEncode');
  assert.equal(wf['70'].inputs.pixels[0], '11');
  assert.equal(wf['60'].inputs.steps, 30);
  assert.equal(wf['60'].inputs.cfg, 4.5);
  assert.equal(wf['60'].inputs.denoise, 0.9);
  assert.equal(wf['60'].inputs.seed, 7);
  assert.equal(wf['60'].inputs.model[0], '4');
  assert.equal(wf['60'].inputs.latent_image[0], '70');
  assert.equal(wf['60'].inputs.positive[0], '41');
  assert.equal(wf['81'].class_type, 'ImageUpscaleWithModel');
  assert.equal(wf['84'].class_type, 'ImageScaleBy');
  assert.equal(wf['84'].inputs.scale_by, 0.25);
  assert.equal(wf['82'].inputs.denoise, 0.3);
  assert.equal(wf['82'].inputs.sampler_name, 'dpmpp_2m');
  assert.equal(wf['99'].inputs.images[0], '83');
  assert.equal(wf['86'], undefined, '기본은 최종 업스케일이 없다');
  assert.equal(wf['50'], undefined, '자재 사진이 없으면 IP-Adapter 를 넣지 않는다(바이패스)');
  assert.equal(wf['99'].class_type, 'SaveImage');
  /* 4000×3000 → 1MP ≈ 1152×864 */
  assert.ok(Math.abs(b.size.width * b.size.height - 1e6) < 1e5);
});

test('워크플로우(고화질) — v2 기본값(0.375) 그대로 4x → 1.5배 → 2차 디테일', () => {
  const b = buildWorkflow({ quality: 'high', srcWidth: 3000, srcHeight: 2000, sourceName: 'src.png', seed: 3 });
  const wf = b.workflow;
  assert.equal(wf['60'].inputs.sampler_name, 'dpmpp_2m_sde');
  assert.equal(wf['80'].inputs.model_name, '4x-UltraSharp.pth');
  assert.equal(wf['81'].class_type, 'ImageUpscaleWithModel');
  assert.equal(wf['84'].inputs.scale_by, 0.375);
  assert.equal(wf['82'].class_type, 'KSampler');
  assert.equal(wf['82'].inputs.steps, 20);
  assert.equal(wf['82'].inputs.denoise, 0.35);
  assert.equal(wf['83'].class_type, 'VAEDecode');
  assert.equal(wf['99'].inputs.images[0], '83');
  assert.equal(wf['86'], undefined);
  assert.ok(Math.max(b.output.width, b.output.height) > Math.max(b.size.width, b.size.height));
});

test('워크플로우(초고화질) — 2차 디테일 뒤 4x-UltraSharp 로 긴 변 3072', () => {
  const b = buildWorkflow({ quality: 'xhigh', srcWidth: 4000, srcHeight: 3000, sourceName: 'src.png', seed: 3 });
  const wf = b.workflow;
  assert.equal(wf['84'].inputs.scale_by, 0.4375);
  assert.equal(wf['86'].class_type, 'ImageUpscaleWithModel');
  assert.equal(wf['86'].inputs.image[0], '83');
  assert.equal(wf['87'].class_type, 'ImageScaleBy');
  assert.equal(wf['99'].inputs.images[0], '87');
  assert.equal(Math.max(b.output.width, b.output.height), 3072);
  assert.ok(Math.max(b.size.width, b.size.height) <= 2048, '샘플링 기준 크기는 2048 이하');
});

test('워크플로우 — 자재 사진이 있으면 IP-Adapter Advanced(style transfer) 가 모델 앞에 붙는다', () => {
  const wf = buildWorkflow({ quality: 'medium', srcWidth: 1024, srcHeight: 1024, sourceName: 'src.png', materialName: 'mat1.png', seed: 1 }).workflow;
  assert.equal(wf['50'].class_type, 'LoadImage');
  assert.equal(wf['50'].inputs.image, 'mat1.png');
  assert.equal(wf['51'].class_type, 'IPAdapterUnifiedLoader');
  assert.equal(wf['51'].inputs.preset, 'PLUS (high strength)');
  assert.equal(wf['52'].class_type, 'IPAdapterAdvanced');
  assert.equal(wf['52'].inputs.image[0], '50');
  assert.equal(wf['52'].inputs.weight, 0.6);
  assert.equal(wf['52'].inputs.weight_type, 'style transfer');
  assert.equal(wf['52'].inputs.embeds_scaling, 'V only');
  assert.equal(wf['60'].inputs.model[0], '52');
  assert.equal(wf['82'].inputs.model[0], '52', '2차 패스에도 자재가 걸린 모델을 쓴다');
});

test('프롬프트 — 자재·조명·추가 요청이 영어 문장으로 들어가고 질감·금지어가 함께 실린다', () => {
  const cp = buildComfyPrompt({
    fields: { space: '주방', materials: '상부장 무광 화이트 필름', lighting: '밝고 따뜻한 분위기 (자연광)', extra: '바닥은 그대로' }
  }, [{ surface: '상판', brand: '예림', name: '인조대리석', color: '화이트' }]);
  assert.match(cp.positive, /material/i);
  assert.match(cp.positive, /상판: 예림 인조대리석, 화이트/);
  assert.match(cp.positive, /warm natural daylight/);
  assert.match(cp.positive, /바닥은 그대로/);
  assert.match(cp.positive, /Canon EOS R5/, 'v2 기본 프롬프트(카메라·렌즈)가 바탕에 있다');
  assert.match(cp.positive, /wood grain/);
  assert.match(cp.negative, /watermark/);
  assert.match(cp.negative, /3d render/);
  assert.match(cp.negative, /sketchup/);
  assert.equal(cp.materialCount, 1);
});

test('describeRun — 어떤 조합으로 돌렸는지 한 줄로 남긴다', () => {
  const s = describeRun({ quality: 'high', size: { width: 1152, height: 864 }, output: { width: 1728, height: 1296 }, materialName: 'm.png' });
  assert.match(s, /ComfyUI SDXL/);
  assert.match(s, /고화질/);
  assert.match(s, /Union Depth\+Canny/);
  assert.match(s, /IP-Adapter Plus/);
  assert.match(s, /4x-UltraSharp/);
  assert.match(s, /1152×864/);
  assert.match(s, /1728×1296/);
});

/* ============================================================ ② 연결 테스트 */

test('연결 테스트 — 온라인 · GPU · 모델/노드가 모두 준비되면 ready', async () => {
  const comfy = await startMockComfy();
  try {
    const t = await testConnection(comfy.url);
    assert.equal(t.ok, true);
    assert.equal(t.online, true);
    assert.equal(t.ready, true);
    assert.equal(t.gpu.name, 'NVIDIA GeForce RTX 4070');
    assert.equal(t.gpu.vramTotalMb, 12288);
    assert.equal(t.system.comfyui, '0.3.40');
    assert.equal(t.missingNodes.length, 0);
    assert.equal(t.missingModels.length, 0);
    assert.equal(t.nodes.length >= 18, true);
    assert.equal(t.models.length, 6);
    assert.equal(t.workflow.ok, true);
    assert.ok(t.nodes.some((n) => n.name === 'IPAdapterAdvanced' && n.ok));
    assert.ok(t.nodes.some((n) => n.name === 'SetUnionControlNetType' && n.ok));
    assert.ok(t.models.some((m) => m.key === 'controlnetUnion' && m.ok));
    assert.ok(t.models.some((m) => m.key === 'depthAnything' && m.ok));
  } finally { await comfy.close(); }
});

test('연결 테스트 — 모델·노드가 빠지면 무엇이 없는지 이름으로 알려 준다', async () => {
  const comfy = await startMockComfy({ omitModels: ['ipadapter'], omitNodes: ['CannyEdgePreprocessor'] });
  try {
    const t = await testConnection(comfy.url);
    assert.equal(t.ok, true);
    assert.equal(t.ready, false);
    assert.deepEqual(t.missingModels.map((m) => m.key), ['ipadapter']);
    assert.equal(t.missingModels[0].file, COMFY_MODELS.ipadapter);
    assert.equal(t.missingModels[0].where, 'models/ipadapter');
    assert.deepEqual(t.missingNodes.map((n) => n.name), ['CannyEdgePreprocessor']);
    assert.equal(t.missingNodes[0].pack, 'comfyui_controlnet_aux');
  } finally { await comfy.close(); }
});

test('연결 테스트 — 노드 판이 달라 우리 워크플로우의 입력이 빠지면 그 이름을 알려 준다', async () => {
  const comfy = await startMockComfy({ requireInputs: { IPAdapterAdvanced: ['unexpected_input'] } });
  try {
    const t = await testConnection(comfy.url);
    assert.equal(t.online, true);
    assert.equal(t.ready, false);
    assert.deepEqual(t.workflow.issues, [{ node: 'IPAdapterAdvanced', id: '52', missing: 'unexpected_input' }]);
  } finally { await comfy.close(); }
});

test('연결 테스트 — 꺼져 있으면 offline 로 돌려주고 예외를 던지지 않는다', async () => {
  const comfy = await startMockComfy();
  const url = comfy.url;
  await comfy.close();
  const t = await testConnection(url, { timeoutMs: 2000 });
  assert.equal(t.ok, false);
  assert.equal(t.online, false);
  assert.match(t.code, /COMFY_(OFFLINE|TIMEOUT)/);
  const bad = await testConnection('javascript:alert(1)');
  assert.equal(bad.code, 'COMFY_BAD_URL');
});
/* ============================================================ ③ 앱 흐름 (가짜 ComfyUI 실제 호출) */

/*
 * 한 파일 안에서 앱을 여러 번 띄우면 저장소(fake Redis) 연결이 엇갈린다 —
 * 서버 흐름은 앱 하나를 띄워 두고 하위 시험으로 나눠 본다(기존 samdo.test.js 와 같은 방식).
 * PC 가 꺼졌을 때의 대체 엔진 시험은 환경변수(OPENAI_API_KEY)가 달라 따로 파일을 쓴다
 * (tests/comfyui-fallback.test.js).
 */
test('ComfyUI 앱 흐름 (설정 · 실행 · 폴링 · 결과 저장)', async (t) => {
  const comfy = await startMockComfy({ delayMs: 400 });
  /* 이 시험은 ComfyUI 만 본다 — 환경에 남아 있는 OpenAI/Gemini 키를 비워 다른 엔진이 끼어들지 않게 한다. */
  const app = await startApp({ env: { EDIT_PIN: '7015', OPENAI_API_KEY: '', GEMINI_API_KEY: '' } });
  const call = async (method, path, opts = {}) => {
    const headers = {};
    if (opts.token) headers.Authorization = 'Bearer ' + opts.token;
    let body;
    if (opts.body !== undefined) { headers['Content-Type'] = 'application/json'; body = JSON.stringify(opts.body); }
    const res = await realFetch(app.url + path, { method, headers, body });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch (e) { json = null; }
    return { status: res.status, body: json, raw: text, headers: res.headers };
  };

  let token = '';
  let siteId = '';
  const upload = async (name) => call('POST', '/api/samdo/upload', { token, body: { data: pngDataUrl(), name: name || '원본.png' } });
  const createJob = async (body) => call('POST', '/api/samdo/jobs', { token, body: Object.assign({ siteId }, body) });
  const pollUntilDone = async (jobId, tries = 60) => {
    for (let i = 0; i < tries; i++) {
      await new Promise((r) => setTimeout(r, 120));
      const s = await call('POST', '/api/samdo/comfy_status', { token, body: { jobId } });
      if (s.body.state === 'done' || s.body.state === 'cancelled' || s.body.state === 'failed') return s.body;
      if (!s.body.ok) return s.body;
    }
    return null;
  };

  try {
    const login = await call('POST', '/api/schedule', { body: { action: 'login', pin: '7015' } });
    token = login.body.token;
    const made = await call('POST', '/api/schedule', { token, body: { action: 'create-site', site: { name: 'ComfyUI검증', start: '2026-12-10', end: '2026-12-20' } } });
    siteId = ((made.body && made.body.sites) || []).filter((s) => s.name === 'ComfyUI검증')[0].id;

    await t.test('주소 저장 · 연결 테스트 · 상태 응답', async () => {
      const before = await call('GET', '/api/samdo/status', { token });
      assert.equal(before.body.comfyui.configured, false);
      assert.equal(before.body.engineReady, false);

      const noUrl = await call('POST', '/api/samdo/comfy_test', { token, body: {} });
      assert.equal(noUrl.body.code, 'COMFY_NO_URL');

      const tested = await call('POST', '/api/samdo/comfy_test', { token, body: { url: comfy.url } });
      assert.equal(tested.body.ok, true);
      assert.equal(tested.body.ready, true);
      assert.equal(tested.body.gpu.vramTotalMb, 12288);
      assert.equal(tested.body.savedNow, false);
      assert.ok(!/test-key|token/i.test(tested.raw), '연결 응답에 비밀값이 없어야 합니다');

      const saved = await call('POST', '/api/samdo/config', { token, body: { comfyuiUrl: comfy.url, imageProvider: 'comfyui' } });
      assert.equal(saved.body.config.comfyuiUrl, comfy.url);
      assert.equal(saved.body.config.imageProvider, 'comfyui');

      const after = await call('GET', '/api/samdo/status', { token });
      assert.equal(after.body.comfyui.configured, true);
      assert.equal(after.body.comfyui.url, comfy.url);
      assert.equal(after.body.imageProvider, 'comfyui');
      assert.equal(after.body.engineReady, true);

      const again = await call('POST', '/api/samdo/comfy_test', { token, body: {} });
      assert.equal(again.body.savedNow, true);
      assert.equal(again.body.checkedUrl, comfy.url);

      /* http(s) 가 아닌 주소는 저장하지 않는다. */
      const badSave = await call('POST', '/api/samdo/config', { token, body: { comfyuiUrl: 'javascript:alert(1)' } });
      assert.equal(badSave.body.config.comfyuiUrl, '');
      await call('POST', '/api/samdo/config', { token, body: { comfyuiUrl: comfy.url } });
    });

    await t.test('원본+자재 업로드 → /prompt → 폴링 → 결과 저장', async () => {
      const up = await upload('주방.png');
      assert.equal(up.body.ok, true);

      /* 자재 사진 — 제안서 사진 저장소(/api/photo)에 올리고 그 주소를 넘긴다(앱이 실제로 쓰는 모양). */
      const matPhoto = await call('POST', '/api/photo', { token, body: { data: pngDataUrl(), kind: 'photo', name: '상판.png' } });
      assert.equal(matPhoto.body.ok, true);
      const matRef = '/api/photo?id=' + matPhoto.body.id;

      const created = await createJob({
        sourceFileId: up.body.fileId, sourceName: '주방.png',
        taskType: 'material',
        fields: { space: '주방', materials: '상판 인조대리석 화이트', targets: '상판', lighting: '밝고 따뜻한 분위기 (자연광)' },
        quality: 'high',
        materialImages: [matRef, 'not-a-url', 'javascript:alert(1)'],
        idempotencyKey: 'comfy-1'
      });
      assert.equal(created.body.ok, true);
      assert.deepEqual(created.body.job.materialImages, [matRef], '쓸 수 있는 자재 사진만 남는다');
      const jobId = created.body.job.id;

      const uploadsBefore = comfy.state.uploads.length;
      const run = await call('POST', '/api/samdo/jobs/' + jobId + '/run', { token, body: {} });
      assert.equal(run.body.ok, true);
      assert.equal(run.body.next, 'comfy_poll');
      assert.ok(run.body.promptId, 'prompt_id 를 돌려준다');
      assert.equal(run.body.job.status, 'generating');
      assert.equal(run.body.job.comfy.promptId, run.body.promptId);
      assert.equal(run.body.job.comfy.preset, 'high');
      /* 원본(768×512, 3:2) 비율을 지키며 1MP — ImageScaleToTotalPixels 와 같은 규칙. */
      const sz = run.body.job.comfy.size;
      assert.ok(Math.abs(sz.width * sz.height - 1e6) < 1.2e5, 'size: ' + JSON.stringify(sz));
      assert.ok(Math.abs(sz.width / sz.height - 768 / 512) < 0.05, '비율 유지');
      assert.ok(run.body.job.comfy.output.width > sz.width, '고화질은 1.5배 큰 그림을 낸다');

      /* 실제로 ComfyUI 에 올라간 것 — 원본 1장 + 자재 1장 */
      const uploaded = comfy.state.uploads.slice(uploadsBefore);
      assert.equal(uploaded.length, 2);
      assert.ok(uploaded.some((u) => /-source\.png$/.test(u.name)));
      assert.ok(uploaded.some((u) => /-mat1\.png$/.test(u.name)));

      /* /prompt 에 실제로 들어간 노드 */
      const lastPrompt = comfy.state.prompts[comfy.state.prompts.length - 1];
      for (const need of ['CheckpointLoaderSimple', 'ImageScaleToTotalPixels', 'DepthAnythingV2Preprocessor', 'CannyEdgePreprocessor', 'SetUnionControlNetType', 'ControlNetApplyAdvanced', 'IPAdapterUnifiedLoader', 'IPAdapterAdvanced', 'VAEEncode', 'KSampler', 'UpscaleModelLoader', 'ImageUpscaleWithModel', 'ImageScaleBy', 'SaveImage']) {
        assert.ok(lastPrompt.nodes.indexOf(need) >= 0, need + ' 노드가 없습니다');
      }
      const wf = lastPrompt.prompt;
      assert.equal(wf['10'].inputs.image, uploaded.find((u) => /-source\.png$/.test(u.name)).name);
      assert.equal(wf['50'].inputs.image, uploaded.find((u) => /-mat1\.png$/.test(u.name)).name);
      assert.match(wf['30'].inputs.text, /architectural interior photography/);
      assert.equal(wf['60'].inputs.steps, 30);
      assert.equal(wf['20'].inputs.control_net_name, COMFY_MODELS.controlnetUnion, 'Union ProMax 모델이 들어가야 합니다');
      assert.equal(wf['21'].inputs.type, 'depth');
      assert.equal(wf['22'].inputs.type, 'canny/lineart/anime_lineart/mlsd');
      assert.equal(wf['52'].class_type, 'IPAdapterAdvanced');
      assert.equal(wf['82'].inputs.model[0], '52', '2차 패스도 자재 IP-Adapter 가 걸린 모델을 쓴다');
      assert.equal(wf['82'].inputs.sampler_name, 'dpmpp_2m');

      /* 아직 그리는 중 — pending 이어야 한다. */
      const early = await call('POST', '/api/samdo/comfy_status', { token, body: { jobId } });
      assert.equal(early.body.ok, true);
      assert.equal(early.body.state, 'pending');

      const done = await pollUntilDone(jobId);
      assert.ok(done, 'ComfyUI 가 끝나면 done 이어야 합니다');
      assert.equal(done.state, 'done');
      assert.equal(done.job.status, 'reviewing');
      assert.ok(done.job.resultFileId);
      assert.equal(done.job.reviewStatus, 'pending');
      assert.equal(done.job.attempts.length, 1);
      assert.equal(done.job.attempts[0].provider, 'comfyui');
      assert.equal(done.job.attempts[0].costUsd, 0);
      assert.equal(comfy.state.viewed.length, 1);

      /* 결과 이미지가 실제로 저장되어 내려온다. */
      const file = await call('GET', '/api/samdo/files?id=' + done.job.resultFileId + '&job=' + jobId, { token });
      assert.equal(file.status, 200);
      assert.match(String(file.headers.get('content-type')), /image\/png/);
      assert.ok(file.raw.length > 100);

      /* 검수 공급자가 없어도 완료로 정리된다. */
      const rev = await call('POST', '/api/samdo/jobs/' + jobId + '/review', { token, body: {} });
      assert.equal(rev.body.ok, true);
      assert.equal(rev.body.job.status, 'completed');
      assert.equal(rev.body.job.reviewStatus, 'unavailable');

      const got = await call('GET', '/api/samdo/jobs/' + jobId, { token });
      assert.equal(got.body.job.status, 'completed');
      assert.match(got.body.job.comfy.describe, /IP-Adapter/);
      assert.match(got.body.job.comfy.describe, /Union Depth\+Canny/);
      assert.match(got.body.job.comfy.describe, /4x-UltraSharp/);
    });

    await t.test('취소한 작업은 결과를 저장하지 않는다', async () => {
      const up = await upload();
      const created = await createJob({ sourceFileId: up.body.fileId, taskType: 'full' });
      const jobId = created.body.job.id;
      await call('POST', '/api/samdo/jobs/' + jobId + '/run', { token, body: {} });
      const cancel = await call('POST', '/api/samdo/jobs/' + jobId + '/cancel', { token, body: {} });
      assert.equal(cancel.body.job.status, 'cancelled');
      const st = await call('POST', '/api/samdo/comfy_status', { token, body: { jobId } });
      assert.equal(st.body.state, 'cancelled');
      assert.equal(st.body.job.resultFileId || '', '');
    });

    await t.test('ComfyUI 실행 오류는 사유와 함께 failed 로 남는다', async () => {
      /* 이 시험만 오류를 내는 가짜 서버를 따로 띄운다 — 주소만 잠깐 바꾼다. */
      const bad = await startMockComfy({ delayMs: 0, failExec: true });
      const saved = await call('POST', '/api/samdo/config', { token, body: { comfyuiUrl: bad.url } });
      assert.equal(saved.body.config.comfyuiUrl, bad.url);
      try {
        const up = await upload();
        const created = await createJob({ sourceFileId: up.body.fileId, taskType: 'full', quality: 'xhigh' });
        const jobId = created.body.job.id;
        const run = await call('POST', '/api/samdo/jobs/' + jobId + '/run', { token, body: {} });
        assert.equal(run.body.job.comfy.preset, 'xhigh');
        const st = await call('POST', '/api/samdo/comfy_status', { token, body: { jobId } });
        assert.equal(st.body.ok, false);
        assert.equal(st.body.code, 'COMFY_EXEC_ERROR');
        assert.match(st.body.error, /CUDA out of memory/);
        assert.equal(st.body.job.status, 'failed');
        assert.equal(st.body.job.failedStage, 'generating');
      } finally {
        await bad.close();
        await call('POST', '/api/samdo/config', { token, body: { comfyuiUrl: comfy.url } });
      }
    });
  } finally {
    await app.close();
    await comfy.close();
  }
});

/* ============================================================ ④ 화면 연결 · PC 키트 */

test('화면 — 렌더링 시작 화면에 ComfyUI 주소 칸 · 저장 · 연결 테스트가 실제로 붙어 있다', async () => {
  const fs = await import('node:fs');
  const src = fs.readFileSync(new URL('../public/js/app-samdo.js', import.meta.url), 'utf8');
  assert.match(src, /data-sdinput="comfy-url"/, '주소 입력칸');
  assert.match(src, /data-sdact="comfy-save"/, '저장 버튼');
  assert.match(src, /data-sdact="comfy-test"/, '연결 테스트 버튼');
  assert.match(src, /data-sdact="comfy-enable"/, '꺼졌을 때 다시 켜기');
  assert.match(src, /sdComfyCardHTML\(\)/, '시작 화면이 ComfyUI 카드를 그린다');
  assert.match(src, /next === 'comfy_poll'/, 'ComfyUI 는 폴링으로 결과를 받는다');
  assert.match(src, /comfy_status/, '폴링 경로');
  assert.match(src, /materialImages: sdmMaterialRefs\(list\)/, '마감재 사진을 작업에 넘긴다');
  const css = fs.readFileSync(new URL('../public/css/samdo.css', import.meta.url), 'utf8');
  for (const cls of ['.sd-comfy-row', '.sd-comfy-models', '.sd-comfy-guide']) assert.ok(css.indexOf(cls) >= 0, cls);
});

test('PC 키트 — 압축 파일이 앱에서 내려받을 수 있게 들어 있고, 워크플로우가 앱과 같은 그래프다', async () => {
  const fs = await import('node:fs');
  const zip = new URL('../public/dl/OHU-comfyui-pc-kit.zip', import.meta.url);
  assert.ok(fs.existsSync(zip), 'public/dl/OHU-comfyui-pc-kit.zip 이 없습니다');
  const kitDir = '/workspace/downloads/OHU-comfyui-pc-kit';
  if (!fs.existsSync(kitDir)) return; /* 다른 곳에서 받은 저장소에서는 파일만 확인 */
  for (const f of ['1_모델_노드_설치.bat', '2_OHU_연결_실행.bat', 'workflow_OHU_interior_sdxl.json', '사용방법_3단계.txt']) {
    assert.ok(fs.existsSync(kitDir + '/' + f), f + ' 가 없습니다');
  }
  const wf = JSON.parse(fs.readFileSync(kitDir + '/workflow_OHU_interior_sdxl.json', 'utf8'));
  assert.equal(wf.prompt['4'].inputs.ckpt_name, COMFY_MODELS.checkpoint);
  assert.equal(wf.prompt['11'].class_type, 'ImageScaleToTotalPixels');
  assert.equal(wf.prompt['20'].inputs.control_net_name, COMFY_MODELS.controlnetUnion, '키트 워크플로우에 Union ProMax 가 있어야 합니다');
  assert.equal(wf.prompt['21'].inputs.type, 'depth');
  assert.equal(wf.prompt['52'].class_type, 'IPAdapterAdvanced');
  assert.equal(wf.prompt['99'].class_type, 'SaveImage');
  const bat1 = fs.readFileSync(kitDir + '/1_모델_노드_설치.bat', 'utf8');
  assert.match(bat1, /juggernautXL_v9\.safetensors/, '체크포인트 파일명이 앱과 같아야 합니다');
  assert.match(bat1, /ip-adapter-plus_sdxl_vit-h\.safetensors/);
  assert.match(bat1, /4x-UltraSharp\.pth/);
  assert.match(bat1, /controlnet-union-sdxl-1\.0-promax\.safetensors/, 'Union ProMax 모델도 설치 스크립트가 내려받아야 합니다');
  assert.match(bat1, /diffusion_pytorch_model_promax\.safetensors/);
  assert.match(bat1, /depth_anything_v2_vitl\.pth/);
  assert.match(bat1, /comfyui_controlnet_aux/);
  assert.match(bat1, /ComfyUI_IPAdapter_plus/);
});
