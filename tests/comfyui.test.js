// v40.81 — ComfyUI 엔진(대표님 #42561 · #42405 · #42479 · #42494 · #42694 · #42708 · #42811).
//
// ① 워크플로우·프롬프트·연결 테스트는 순수 함수라 그대로 시험한다. 그래프는 대표님이 주신 v3 파일
//    (`lib/samdo/comfy-workflow.js`)이 만들고, 여기서는 앱이 그 그래프를 **그대로** 보내는지 본다.
// ② 실행 흐름은 **실제 가짜 ComfyUI 서버**(tests/helpers/mock-comfyui.mjs)를 띄워 놓고
//    /upload/image → /prompt → /comfy_status 폴링 → /history → /view 까지 실제로 지나간다.
//    (무거운 그림은 그리지 않는다 — 흐름·저장·화면이 받는 값만 검증한다. 실제 화질은 대표님 PC 에서 확인해야 한다.)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  COMFY_MODELS, QUALITY_PRESETS, normalizeUrl, guardKeyOf, fitSize, presetOf,
  buildWorkflow, buildComfyPrompt, testConnection, describeRun,
  classifyMaterial, regionOfMaterial, MODES, REGIONS, REQUIRED_NODES, QWEN_MODELS
} from '../lib/samdo/comfyui.js';
import { startApp } from './helpers/app-server.mjs';
import { startMockComfy, makePng } from './helpers/mock-comfyui.mjs';

const realFetch = globalThis.fetch;
const PNG = makePng(768, 512);
const PNG_B64 = PNG.toString('base64');

function pngDataUrl() { return 'data:image/png;base64,' + PNG_B64; }

const ofType = (wf, t) => Object.entries(wf).filter(([, n]) => n && n.class_type === t);
const one = (wf, t) => (ofType(wf, t)[0] || [])[1];
const inputOf = (wf, t, key) => {
  const n = one(wf, t);
  return n && n.inputs ? n.inputs[key] : undefined;
};

/* ============================================================ ① 순수 함수 */

test('주소 정리 — http(s) 만 통과하고 끝 슬래시만 지운다(문지기 /k/키 는 그대로)', () => {
  assert.equal(normalizeUrl('https://abc.trycloudflare.com/'), 'https://abc.trycloudflare.com');
  assert.equal(normalizeUrl('  abc.trycloudflare.com  '), 'https://abc.trycloudflare.com');
  assert.equal(normalizeUrl('http://192.168.0.10:8188'), 'http://192.168.0.10:8188');
  /* v40.81 — PC 키트가 주는 주소 모양: 끝 슬래시만 지우고 /k/<키> 는 남긴다. */
  const guard = 'https://apple-tree-1234.trycloudflare.com/k/wtLExey08Jtk4kXm';
  assert.equal(normalizeUrl(guard + '/'), guard);
  assert.equal(normalizeUrl(guard), guard);
  assert.equal(guardKeyOf(guard), 'wtLExey08Jtk4kXm');
  assert.equal(guardKeyOf('https://abc.trycloudflare.com'), '');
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

test('화질 프리셋 — v3 QUALITY(basic·high·ultra)와 1:1로 이어진다', () => {
  assert.equal(QUALITY_PRESETS.medium.v3, 'basic');
  assert.equal(QUALITY_PRESETS.medium.hiresScale, 1.0);
  assert.equal(QUALITY_PRESETS.medium.hiresSteps, 12);
  assert.equal(QUALITY_PRESETS.high.v3, 'high');
  assert.equal(QUALITY_PRESETS.high.hiresScale, 1.5);
  assert.equal(QUALITY_PRESETS.high.hiresSteps, 20);
  assert.equal(QUALITY_PRESETS.xhigh.v3, 'ultra');
  assert.equal(QUALITY_PRESETS.xhigh.hiresScale, 1.75);
  assert.equal(QUALITY_PRESETS.xhigh.finalLongSide, 3072);
  assert.equal(presetOf('xhigh').key, 'xhigh');
  assert.equal(presetOf('없는값').key, 'medium');
  const b = buildWorkflow({ quality: 'high', sourceName: 's.png', seed: 1 });
  assert.equal(b.preset.steps, 30);
  assert.equal(b.preset.tile, true, 'v3 2차는 Tile ControlNet 을 쓴다');
});

test('모드 — 기본은 구조 우선, 실사 우선은 denoise·ControlNet 세기가 다르다', () => {
  assert.equal(buildWorkflow({ sourceName: 's.png', seed: 1 }).mode, 'structure');
  assert.equal(buildWorkflow({ sourceName: 's.png', seed: 1, mode: 'photo' }).mode, 'photo');
  assert.equal(buildWorkflow({ sourceName: 's.png', seed: 1, mode: '이상한값' }).mode, 'structure');

  const st = buildWorkflow({ sourceName: 's.png', seed: 1, mode: 'structure' });
  const ph = buildWorkflow({ sourceName: 's.png', seed: 1, mode: 'photo' });
  const ks = (b) => (ofType(b.workflow, 'KSampler')[0] || [])[1];
  assert.equal(ks(st).inputs.denoise, MODES.structure.denoise);
  assert.equal(ks(ph).inputs.denoise, MODES.photo.denoise);
  const depth = (b) => ofType(b.workflow, 'ControlNetApplyAdvanced')[0][1].inputs.strength;
  assert.equal(depth(st), MODES.structure.depth.strength);
  assert.equal(depth(ph), MODES.photo.depth.strength);
  assert.equal(st.modeLabel, '구조 우선');
  assert.equal(ph.modeLabel, '실사 우선');
});

test('워크플로우(기본) — v3: 1MP · Depth+Canny · 자재 없으면 OneFormer/IP-Adapter 없음', () => {
  const b = buildWorkflow({ quality: 'medium', srcWidth: 4000, srcHeight: 3000, sourceName: 'src.png', seed: 7 });
  const wf = b.workflow;
  assert.equal(one(wf, 'CheckpointLoaderSimple').inputs.ckpt_name, COMFY_MODELS.checkpoint);
  assert.equal(one(wf, 'LoadImage').inputs.image, 'src.png');
  assert.equal(inputOf(wf, 'ImageScaleToTotalPixels', 'megapixels'), 1);
  assert.equal(inputOf(wf, 'ImageScaleToTotalPixels', 'upscale_method'), 'lanczos');
  assert.equal(inputOf(wf, 'ImageScaleToTotalPixels', 'resolution_steps'), 1);
  assert.equal(inputOf(wf, 'DepthAnythingV2Preprocessor', 'ckpt_name'), COMFY_MODELS.depthAnything);
  assert.equal(inputOf(wf, 'ControlNetLoader', 'control_net_name'), COMFY_MODELS.controlnetUnion);
  const types = ofType(wf, 'SetUnionControlNetType').map(([, n]) => n.inputs.type);
  assert.deepEqual(types, ['depth', 'canny/lineart/anime_lineart/mlsd', 'tile']);
  const cns = ofType(wf, 'ControlNetApplyAdvanced').map(([, n]) => n.inputs.strength);
  assert.deepEqual(cns, [MODES.structure.depth.strength, MODES.structure.canny.strength, MODES.structure.tile.strength]);
  /* 원본을 그대로 VAEEncode 하는 img2img (EmptyLatentImage 없음) */
  assert.equal(ofType(wf, 'VAEEncode').length, 2);
  const kss = ofType(wf, 'KSampler');
  assert.equal(kss.length, 2);
  assert.equal(kss[0][1].inputs.steps, 26, 'v3 기본 26스텝');
  assert.equal(kss[0][1].inputs.cfg, 4.5);
  assert.equal(kss[0][1].inputs.seed, 7);
  assert.equal(kss[1][1].inputs.sampler_name, 'dpmpp_2m');
  assert.equal(kss[1][1].inputs.denoise, 0.3);
  assert.equal(one(wf, 'UpscaleModelLoader').inputs.model_name, 'RealESRGAN_x4plus.pth');
  assert.equal(ofType(wf, 'IPAdapterAdvanced').length, 0, '자재가 없으면 IP-Adapter 를 넣지 않는다');
  assert.equal(ofType(wf, 'OneFormer-ADE20K-SemSegPreprocessor').length, 0);
  assert.equal(one(wf, 'SaveImage').inputs.filename_prefix.startsWith('OHU_render'), true);
  assert.ok(Math.abs(b.size.width * b.size.height - 1e6) < 1e5);
});

test('워크플로우(고화질) — 4x → 1.5배 → Tile 2차 디테일', () => {
  const b = buildWorkflow({ quality: 'high', srcWidth: 3000, srcHeight: 2000, sourceName: 'src.png', seed: 3 });
  const wf = b.workflow;
  const scales = ofType(wf, 'ImageScaleBy').map(([, n]) => n.inputs.scale_by);
  assert.deepEqual(scales, [0.375]);
  const kss = ofType(wf, 'KSampler');
  assert.equal(kss[1][1].inputs.steps, 20);
  assert.equal(kss[1][1].inputs.denoise, 0.4);
  /* 2차는 Tile ControlNet 을 거친다 */
  const cond = wf[kss[1][1].inputs.positive[0]];
  assert.equal(wf[cond.inputs.control_net[0]].inputs.type, 'tile');
  assert.ok(Math.max(b.output.width, b.output.height) > Math.max(b.size.width, b.size.height));
});

test('워크플로우(초고화질) — 마지막에 긴 변 3072px, 최종 샘플링 없음', () => {
  const b = buildWorkflow({ quality: 'xhigh', srcWidth: 4000, srcHeight: 3000, sourceName: 'src.png', seed: 3 });
  const wf = b.workflow;
  assert.equal(Math.max(b.output.width, b.output.height), 3072);
  const scales = ofType(wf, 'ImageScaleBy');
  assert.equal(scales.length, 2);
  assert.ok(Math.abs(scales[1][1].inputs.scale_by - 3072 / (Math.sqrt(1e6 * 4000 / 3000) * 1.75 * 4)) < 0.001);
  assert.ok(Math.max(b.size.width, b.size.height) <= 2048, '샘플링 기준 크기는 2048 이하');
});

test('자재 여러 개 — 영역마다 IP-Adapter(attn_mask) 가 붙고 같은 영역 마스크는 재사용', () => {
  const b = buildWorkflow({
    quality: 'high', sourceName: 'src.png', seed: 1, mode: 'structure',
    materials: [
      { image: 'm1.png', title: '오크 헤링본 강마루', label: '바닥', category: '바닥재' },
      { image: 'm2.png', title: '실크벽지 웜그레이', label: '벽', category: '벽지' },
      { image: 'm3.png', title: '포세린 바닥타일 600각', label: '바닥', category: '바닥재' },
      { image: 'm4.png', title: '포인트 조명', label: '조명', category: '' }
    ]
  });
  const wf = b.workflow;
  assert.equal(ofType(wf, 'OneFormer-ADE20K-SemSegPreprocessor').length, 1);
  const ips = ofType(wf, 'IPAdapterAdvanced');
  /* v40.82 v4 — 자재 4개 체인 + 영역별 다시 그리기용 2개(바닥·벽) */
  assert.equal(ips.length, 4 + 2);
  assert.equal(ips.filter(([, n]) => n.inputs.attn_mask).length, 3, '영역을 아는 자재만 마스크를 받는다');
  assert.equal(ofType(wf, 'OHURegionMask').length, 2, '바닥·벽 두 영역만, 마스크는 재사용');
  assert.deepEqual(ofType(wf, 'OHURegionMask').map(([, n]) => n.inputs.region), ['floor', 'wall']);
  assert.deepEqual(b.materials.map((m) => m.region), ['floor', 'wall', 'floor', null]);
  assert.deepEqual(b.inpainted, ['floor', 'wall'], '같은 영역은 한 번만 다시 그린다');
  /* 1차·2차 샘플러는 자재 체인의 마지막 모델을 함께 쓴다 */
  const lastIp = ips[3][0];
  const kss = ofType(wf, 'KSampler');
  /* v40.89 — 고화질이면 3차 미세 디테일이 하나 더 붙는다 */
  assert.equal(kss.length, 2 + 2 + 1, '1차 · 바닥 · 벽 · 2차 · 3차(미세 디테일)');
  assert.equal(kss[0][1].inputs.model[0], lastIp);
  assert.equal(kss[kss.length - 1][1].inputs.model[0], lastIp);
  /* 다시 그린 영역은 부드러운 마스크로 그 자리만 합성한다 — v41.1: 기본은 합성 검사 노드 */
  const comps = ofType(wf, 'OHUCompositeGuard');
  assert.equal(comps.length, 2);
  for (const [, c] of comps) {
    assert.equal(wf[c.inputs.mask[0]].class_type, 'OHURegionMask');
    assert.equal(c.inputs.mask[1], 1, 'soft_mask(1번 출력)로 합성');
    assert.ok(c.inputs.material, '자재 참조 이미지가 색 드리프트 검사용으로 붙는다');
  }
  assert.equal(one(wf, 'ImageUpscaleWithModel').inputs.image[0], comps[1][0], '업스케일은 합성 결과에서');
  assert.ok(b.pipeline.some((x) => /^inpaint floor·wall$/.test(x)));
  /* 프롬프트에 영역과 자재가 함께 들어간다 — 화면의 `바닥 ← 오크 강마루` 와 같은 정보 */
  assert.match(b.info.positive, /floor: 오크 헤링본 강마루/);
  assert.match(b.info.positive, /walls: 실크벽지 웜그레이/);
});

test('자재 분류 — 앱 분류(영문 키)와 v3 판별(한국어 이름)을 함께 쓴다', () => {
  assert.equal(classifyMaterial({ category: '바닥재', name: '오크 헤링본 강마루' }), 'floor');
  assert.equal(classifyMaterial({ name: 'LX 실크벽지 화이트' }), 'wall');
  assert.equal(classifyMaterial({ name: '포인트 조명' }), null);
  assert.equal(regionOfMaterial({ category: 'countertop', name: '인조대리석' }), 'counter');
  assert.equal(regionOfMaterial({ category: 'flooring', name: '원목' }), 'floor');
  assert.equal(regionOfMaterial({ category: 'furniture_film', label: '가구 필름' }), 'cabinet');
  assert.equal(regionOfMaterial({ categoryLabel: '상판', title: '예림 인조대리석' }), 'counter');
  assert.equal(regionOfMaterial({ label: '주방 벽 타일', title: '세라믹 타일' }), 'wall');
  assert.equal(regionOfMaterial({ label: '포인트 조명', title: 'LED' }), null);
});

test('프롬프트 — v3 기본문 + 영역 자재 + 조명·요청·금지어', () => {
  const cp = buildComfyPrompt({
    fields: { space: '주방', lighting: '밝고 따뜻한 분위기 (자연광)', extra: '바닥은 그대로', keepOut: '창호 위치' }
  }, [{ title: '예림 인조대리석', name: '인조대리석 화이트', category: '상판', surface: '상판', image: 'x' }]);
  assert.match(cp.positive, /architectural interior photography/);
  assert.match(cp.positive, /Canon EOS R5/);
  assert.match(cp.positive, /warm natural daylight/);
  assert.match(cp.positive, /바닥은 그대로/);
  assert.match(cp.positive, /space: 주방/);
  assert.match(cp.negative, /watermark/);
  assert.match(cp.negative, /3d render/);
  assert.match(cp.negative, /창호 위치/);
  assert.equal(cp.materialCount, 1);
});

test('describeRun — 어떤 조합으로 돌렸는지 한 줄로 남긴다', () => {
  const s = describeRun({
    quality: 'high', mode: 'structure',
    size: { width: 1152, height: 864 }, output: { width: 1728, height: 1296 },
    materials: [{ region: 'floor', name: 'a' }, { region: 'wall', name: 'b' }]
  });
  assert.match(s, /ComfyUI SDXL v3/);
  assert.match(s, /고화질/);
  assert.match(s, /구조 우선/);
  assert.match(s, /Union Depth\+Canny\+tile/);
  assert.match(s, /IP-Adapter Plus ×2\(바닥·벽\)/);
  assert.match(s, /RealESRGAN x4plus/);
  assert.match(s, /1152×864/);
  assert.match(s, /1728×1296/);
});

/* ============================================================ ② 연결 테스트 */

test('연결 테스트 — v3 노드·모델이 모두 준비되면 ready', async () => {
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
    assert.equal(t.nodes.length, REQUIRED_NODES.length);
    assert.equal(t.models.length, 7);
    assert.equal(t.workflow.ok, true);
    for (const n of ['OneFormer-ADE20K-SemSegPreprocessor', 'OHURegionMask', 'DifferentialDiffusion', 'InpaintModelConditioning', 'ImageCompositeMasked', 'IPAdapterAdvanced', 'SetUnionControlNetType']) {
      assert.ok(t.nodes.some((x) => x.name === n && x.ok), n + ' 가 체크리스트에 없습니다');
    }
    assert.ok(t.models.some((m) => m.key === 'oneFormer' && m.ok), 'OneFormer 모델이 체크리스트에 없습니다');
    assert.equal(t.mode, undefined);
  } finally { await comfy.close(); }
});

test('연결 테스트 — 모델·노드가 빠지면 무엇이 없는지 이름으로 알려 준다', async () => {
  const comfy = await startMockComfy({ omitModels: ['ipadapter'], omitNodes: ['OHURegionMask'] });
  try {
    const t = await testConnection(comfy.url);
    assert.equal(t.ok, true);
    assert.equal(t.ready, false);
    assert.deepEqual(t.missingModels.map((m) => m.key), ['ipadapter']);
    assert.equal(t.missingModels[0].file, COMFY_MODELS.ipadapter);
    assert.equal(t.missingModels[0].where, 'models/ipadapter');
    assert.deepEqual(t.missingNodes.map((n) => n.name), ['OHURegionMask']);
    assert.match(t.missingNodes[0].pack, /PC 키트 1번 파일/, 'O:HU 전용 노드는 키트를 다시 실행하라고 알려 준다');
  } finally { await comfy.close(); }
});

test('연결 테스트 — 노드 판이 달라 우리 워크플로우의 입력이 빠지면 그 이름을 알려 준다', async () => {
  const comfy = await startMockComfy({ requireInputs: { OHURegionMask: ['unexpected_input'] } });
  try {
    const t = await testConnection(comfy.url);
    assert.equal(t.online, true);
    assert.equal(t.ready, false);
    assert.equal(t.workflow.issues.length, 2, '바닥·벽 마스크 두 자리 모두 같은 입력이 빠졌다');
    for (const issue of t.workflow.issues) {
      assert.equal(issue.node, 'OHURegionMask');
      assert.equal(issue.missing, 'unexpected_input');
    }
    /* 점검에 쓰는 샘플도 v3 그래프(OneFormer·tile 포함)다 */
    assert.ok(t.workflow.nodes.indexOf('OneFormer-ADE20K-SemSegPreprocessor') >= 0);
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
      assert.equal(before.body.comfyui.mode, 'structure', '기본 렌더링 방식은 구조 우선');
      assert.equal(before.body.engineReady, false);

      const noUrl = await call('POST', '/api/samdo/comfy_test', { token, body: {} });
      assert.equal(noUrl.body.code, 'COMFY_NO_URL');

      const tested = await call('POST', '/api/samdo/comfy_test', { token, body: { url: comfy.url } });
      assert.equal(tested.body.ok, true);
      assert.equal(tested.body.ready, true);
      assert.equal(tested.body.gpu.vramTotalMb, 12288);
      assert.equal(tested.body.savedNow, false);
      assert.equal(tested.body.models.length, 7);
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

      /* 문지기 주소(/k/키)도 같은 값으로 저장되고, 주소를 자르지 않고 그대로 부른다.
         (여기 가짜 서버는 /k/ 경로를 모르므로 404 가 온다 — 경로가 잘리지 않았다는 증거다.) */
      const guardedUrl = comfy.url + '/k/wtLExey08Jtk4kXm';
      const gsave = await call('POST', '/api/samdo/config', { token, body: { comfyuiUrl: guardedUrl } });
      assert.equal(gsave.body.config.comfyuiUrl, guardedUrl, '/k/키 가 잘리지 않아야 합니다');
      const gtest = await call('POST', '/api/samdo/comfy_test', { token, body: {} });
      assert.equal(gtest.body.ok, false);
      assert.match(gtest.body.code, /COMFY_HTTP_4/);

      /* http(s) 가 아닌 주소는 저장하지 않는다. */
      const badSave = await call('POST', '/api/samdo/config', { token, body: { comfyuiUrl: 'javascript:alert(1)' } });
      assert.equal(badSave.body.config.comfyuiUrl, '');
      await call('POST', '/api/samdo/config', { token, body: { comfyuiUrl: comfy.url } });
    });

    await t.test('원본+자재 업로드 → /prompt → 폴링 → 결과 저장 (v3 영역별)', async () => {
      const up = await upload('주방.png');
      assert.equal(up.body.ok, true);

      /* 자재 사진 — 제안서 사진 저장소(/api/photo)에 올리고 그 주소를 넘긴다(앱이 실제로 쓰는 모양). */
      const matPhoto = async (name) => {
        const r = await call('POST', '/api/photo', { token, body: { data: pngDataUrl(), kind: 'photo', name } });
        return '/api/photo?id=' + r.body.id;
      };
      const floorRef = await matPhoto('바닥.png');
      const wallRef = await matPhoto('벽지.png');

      const created = await createJob({
        sourceFileId: up.body.fileId, sourceName: '주방.png',
        taskType: 'material',
        mode: 'structure',
        fields: { space: '주방', materials: '바닥 오크 강마루 · 벽 실크벽지', targets: '바닥과 벽', lighting: '밝고 따뜻한 분위기 (자연광)' },
        quality: 'high',
        materialImages: [floorRef, wallRef, 'not-a-url', 'javascript:alert(1)'],
        materialMeta: [
          { title: 'LX하우시스 오크 강마루', label: '바닥', category: '바닥재' },
          { title: 'LX 실크벽지 웜그레이', label: '벽', category: '벽지' }
        ],
        idempotencyKey: 'comfy-1'
      });
      assert.equal(created.body.ok, true);
      assert.deepEqual(created.body.job.materialImages, [floorRef, wallRef], '쓸 수 있는 자재 사진만 남는다');
      assert.equal(created.body.job.mode, 'structure');
      assert.equal(created.body.job.materialMeta.length, 2);
      assert.equal(created.body.job.materialMeta[0].region, 'floor', '분류에서 영역을 정해 둔다');
      assert.equal(created.body.job.materialMeta[1].region, 'wall');
      const jobId = created.body.job.id;

      const uploadsBefore = comfy.state.uploads.length;
      const run = await call('POST', '/api/samdo/jobs/' + jobId + '/run', { token, body: {} });
      assert.equal(run.body.ok, true);
      assert.equal(run.body.next, 'comfy_poll');
      assert.ok(run.body.promptId, 'prompt_id 를 돌려준다');
      assert.equal(run.body.job.status, 'generating');
      assert.equal(run.body.job.comfy.promptId, run.body.promptId);
      assert.equal(run.body.job.comfy.preset, 'high');
      assert.equal(run.body.job.comfy.mode, 'structure');
      assert.equal(run.body.job.comfy.modeLabel, '구조 우선');
      assert.equal(run.body.job.comfy.tile, true);
      assert.deepEqual(run.body.job.comfy.materials.map((m) => m.region), ['floor', 'wall'], 'info.materials 에 영역이 남는다');
      /* 원본(768×512, 3:2) 비율을 지키며 1MP — ImageScaleToTotalPixels 와 같은 규칙. */
      const sz = run.body.job.comfy.size;
      assert.ok(Math.abs(sz.width * sz.height - 1e6) < 1.2e5, 'size: ' + JSON.stringify(sz));
      assert.ok(Math.abs(sz.width / sz.height - 768 / 512) < 0.05, '비율 유지');
      assert.ok(run.body.job.comfy.output.width > sz.width, '고화질은 1.5배 큰 그림을 낸다');

      /* 실제로 ComfyUI 에 올라간 것 — 원본 1장 + 자재 2장 */
      const uploaded = comfy.state.uploads.slice(uploadsBefore);
      assert.equal(uploaded.length, 3);
      assert.ok(uploaded.some((u) => /-source\.png$/.test(u.name)));
      assert.ok(uploaded.some((u) => /-mat1\.png$/.test(u.name)));
      assert.ok(uploaded.some((u) => /-mat2\.png$/.test(u.name)));

      /* /prompt 에 실제로 들어간 노드 — v3 그래프 전부 */
      const lastPrompt = comfy.state.prompts[comfy.state.prompts.length - 1];
      for (const need of ['CheckpointLoaderSimple', 'ImageScaleToTotalPixels', 'DepthAnythingV2Preprocessor', 'CannyEdgePreprocessor', 'SetUnionControlNetType', 'ControlNetApplyAdvanced', 'OneFormer-ADE20K-SemSegPreprocessor', 'OHURegionMask', 'DifferentialDiffusion', 'InpaintModelConditioning', 'OHUCompositeGuard', 'IPAdapterUnifiedLoader', 'IPAdapterAdvanced', 'VAEEncode', 'KSampler', 'UpscaleModelLoader', 'ImageUpscaleWithModel', 'ImageScaleBy', 'SaveImage']) {
        assert.ok(lastPrompt.nodes.indexOf(need) >= 0, need + ' 노드가 없습니다');
      }
      const wf = lastPrompt.prompt;
      assert.equal(one(wf, 'LoadImage').inputs.image, uploaded.find((u) => /-source\.png$/.test(u.name)).name);
      assert.equal(inputOf(wf, 'ControlNetLoader', 'control_net_name'), COMFY_MODELS.controlnetUnion, 'Union ProMax 모델이 들어가야 합니다');
      assert.deepEqual(ofType(wf, 'SetUnionControlNetType').map(([, n]) => n.inputs.type), ['depth', 'canny/lineart/anime_lineart/mlsd', 'tile']);
      assert.equal(ofType(wf, 'IPAdapterAdvanced').filter(([, n]) => n.inputs.attn_mask).length, 2, '자재 2개가 각각 영역 마스크를 받는다');
      assert.equal(ofType(wf, 'OHURegionMask').length, 2);
      assert.equal(ofType(wf, 'InpaintModelConditioning').length, 2, '고화질은 두 영역을 자재대로 다시 그린다');
      assert.equal(ofType(wf, 'KSampler')[0][1].inputs.steps, 30);
      assert.equal(ofType(wf, 'KSampler')[0][1].inputs.denoise, MODES.structure.denoise);
      assert.match(one(wf, 'CLIPTextEncode').inputs.text, /architectural interior photography/);
      assert.match(one(wf, 'CLIPTextEncode').inputs.text, /floor: LX하우시스 오크 강마루/);

      /* 아직 그리는 중 — pending 이어야 한다. */
      const early = await call('POST', '/api/samdo/comfy_status', { token, body: { jobId } });
      assert.equal(early.body.ok, true);
      assert.equal(early.body.state, 'pending');

      const done = await pollUntilDone(jobId);
      assert.ok(done, 'ComfyUI 가 끝나면 done 이어야 합니다');
      assert.equal(done.state, 'done');
      /* v40.87 — 영역 %: 히스토리에서 coverage 를 모아 작업에 남는다 */
      assert.equal(done.job.comfy.coverage.length, 2, '영역 마스크 2개의 coverage');
      assert.match(done.job.comfy.coverageLine, /^\[O:HU\] 영역: 바닥 \d+(\.\d)?% · 벽 \d+(\.\d)?%$/);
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
      assert.match(got.body.job.comfy.describe, /v3/);
      assert.match(got.body.job.comfy.describe, /구조 우선/);
      assert.match(got.body.job.comfy.describe, /IP-Adapter Plus ×2/);
      assert.match(got.body.job.comfy.describe, /tile/);
    });

    await t.test('실사 우선으로 만들면 denoise 가 v3 photo 값이다', async () => {
      const up = await upload('거실.png');
      const created = await createJob({ sourceFileId: up.body.fileId, taskType: 'full', mode: 'photo', quality: 'medium' });
      const jobId = created.body.job.id;
      const run = await call('POST', '/api/samdo/jobs/' + jobId + '/run', { token, body: {} });
      assert.equal(run.body.ok, true);
      assert.equal(run.body.job.comfy.mode, 'photo');
      assert.equal(run.body.job.comfy.modeLabel, '실사 우선');
      const wf = comfy.state.prompts[comfy.state.prompts.length - 1].prompt;
      assert.equal(ofType(wf, 'KSampler')[0][1].inputs.denoise, MODES.photo.denoise);
      assert.equal(ofType(wf, 'IPAdapterAdvanced').length, 0, '자재 없이 사진만');
      await call('POST', '/api/samdo/jobs/' + jobId + '/cancel', { token, body: {} });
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

test('화면 — ComfyUI 주소 칸 · 연결 테스트 · 렌더링 방식(구조/실사) · 자재 영역 표시가 붙어 있다', async () => {
  const src = fs.readFileSync(new URL('../public/js/app-samdo.js', import.meta.url), 'utf8');
  assert.match(src, /data-sdinput="comfy-url"/, '주소 입력칸');
  assert.match(src, /data-sdact="comfy-save"/, '저장 버튼');
  assert.match(src, /data-sdact="comfy-test"/, '연결 테스트 버튼');
  assert.match(src, /data-sdact="comfy-enable"/, '꺼졌을 때 다시 켜기');
  assert.match(src, /sdComfyCardHTML\(\)/, '시작 화면이 ComfyUI 카드를 그린다');
  assert.match(src, /next === 'comfy_poll'/, 'ComfyUI 는 폴링으로 결과를 받는다');
  assert.match(src, /comfy_status/, '폴링 경로');
  assert.match(src, /materialImages: payload\.images/, '마감재 사진을 작업에 넘긴다');
  assert.match(src, /materialMeta: payload\.meta/, '자재 이름·분류·자리를 함께 넘긴다');
  assert.match(src, /sdmAreaLine\(/, '영역 매핑(바닥 ← 자재)을 화면에 쓴다');
  assert.match(src, /1_install_models\.bat/, '설치 안내가 영문 파일명을 쓴다');
  assert.match(src, /oneFormer/, '설치 안내에 OneFormer 가 있다');

  const core = fs.readFileSync(new URL('../public/js/app-core.js', import.meta.url), 'utf8');
  assert.match(core, /data-ppr-m="' \+ o\[0\]/, '설정 창에 구조 우선/실사 우선 버튼');
  assert.match(core, /PPR_MODE = \[\['structure', '구조 우선'\], \['photo', '실사 우선'\]\]/);
  assert.match(core, /mode: 'structure'/, '기본은 구조 우선');
  const events = fs.readFileSync(new URL('../public/js/app-events.js', import.meta.url), 'utf8');
  assert.match(events, /mode: rD\.mode \|\| 'structure'/);

  const css = fs.readFileSync(new URL('../public/css/samdo.css', import.meta.url), 'utf8');
  for (const cls of ['.sd-comfy-row', '.sd-comfy-models', '.sd-comfy-guide', '.sdm-areas', '.sd-areas']) assert.ok(css.indexOf(cls) >= 0, cls);
  const appcss = fs.readFileSync(new URL('../public/css/app.css', import.meta.url), 'utf8');
  assert.ok(appcss.indexOf('.ppr-mbs') >= 0, '.ppr-mbs');
});

/* 압축 파일의 이름을 그대로 읽는다 — Windows 에서 깨지지 않았는지 확인하려면 실제 바이트를 봐야 한다. */
function zipEntries(buf) {
  const out = [];
  const sig = Buffer.from([0x50, 0x4b, 0x01, 0x02]);
  let i = 0;
  while ((i = buf.indexOf(sig, i)) >= 0) {
    const flag = buf.readUInt16LE(i + 8);
    const nameLen = buf.readUInt16LE(i + 28);
    const extraLen = buf.readUInt16LE(i + 30);
    const commentLen = buf.readUInt16LE(i + 32);
    const name = buf.slice(i + 46, i + 46 + nameLen).toString(flag & 0x800 ? 'utf8' : 'latin1');
    out.push({ name, utf8: !!(flag & 0x800) });
    i += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

test('PC 키트 — 압축 파일이 앱에서 내려받을 수 있고, 파일명이 영문이며, v4 그래프·문지기·전용 노드가 들어 있다', async () => {
  const zip = new URL('../public/dl/OHU-comfyui-pc-kit.zip', import.meta.url);
  assert.ok(fs.existsSync(zip), 'public/dl/OHU-comfyui-pc-kit.zip 이 없습니다');
  const entries = zipEntries(fs.readFileSync(zip)).map((e) => e.name);
  const need = [
    'OHU-comfyui-pc-kit/1_install_models.bat',
    'OHU-comfyui-pc-kit/2_start_OHU_comfyui.bat',
    'OHU-comfyui-pc-kit/3_install_qwen_engine.bat',
    'OHU-comfyui-pc-kit/4_install_ultra_real.bat',
    'OHU-comfyui-pc-kit/README_3steps.txt',
    'OHU-comfyui-pc-kit/ohu_guard.py',
    'OHU-comfyui-pc-kit/ohu_nodes/__init__.py',
    'OHU-comfyui-pc-kit/examples/workflow_photo_high.json',
    'OHU-comfyui-pc-kit/examples/workflow_structure_high.json'
  ];
  for (const n of need) assert.ok(entries.indexOf(n) >= 0, n + ' 가 없습니다 — 압축 안: ' + entries.join(', '));
  for (const n of entries) {
    assert.match(n, /^[\x20-\x7e]+$/, '압축 안에 영문이 아닌 이름이 있습니다: ' + n);
    assert.ok(n.indexOf('_모델') < 0 && n.indexOf('사용방법') < 0, '옛 한글 파일명이 남아 있습니다: ' + n);
  }

  const kitDir = new URL('../tools/comfyui-kit', import.meta.url).pathname;
  if (!fs.existsSync(kitDir)) return; /* 다른 곳에서 받은 저장소에서는 압축 파일만 확인 */
  const bat1 = fs.readFileSync(kitDir + '/1_install_models.bat', 'utf8');
  assert.match(bat1, /juggernautXL_v9\.safetensors/, '체크포인트 파일명이 앱과 같아야 합니다');
  assert.match(bat1, /ip-adapter-plus_sdxl_vit-h\.safetensors/);
  assert.match(bat1, /RealESRGAN_x4plus\.pth/);
  assert.match(bat1, /depth_anything_v2_vits\.pth/, 'v41.0 — 깊이는 상업 가능 Small(Apache-2.0)로 받는다');
  assert.match(bat1, /controlnet-union-sdxl-1\.0-promax\.safetensors/, 'Union ProMax 모델도 설치 스크립트가 내려받아야 합니다');
  assert.match(bat1, /250_16_swin_l_oneformer_ade20k_160k\.pth/, 'OneFormer 모델을 내려받아야 합니다');
  assert.match(bat1, /comfyui_controlnet_aux/);
  assert.match(bat1, /ComfyUI_IPAdapter_plus/);
  assert.match(bat1, /ohu_nodes/, 'O:HU 전용 노드를 복사해야 합니다');
  const bat2 = fs.readFileSync(kitDir + '/2_start_OHU_comfyui.bat', 'utf8');
  assert.match(bat2, /ohu_guard\.py/, '문지기를 함께 켜야 합니다');
  assert.match(bat2, /\/k\//, '비밀 키가 붙은 주소를 알려 줘야 합니다');
  assert.match(bat2, /8000/, 'ComfyUI Desktop 앱(8000)도 찾아야 합니다');
  /* v40.83 — 고사양 실사 엔진 설치 파일: 앱이 찾는 파일명과 같아야 한다 */
  const bat3 = fs.readFileSync(kitDir + '/3_install_qwen_engine.bat', 'utf8');
  for (const k of ['unetFp8', 'unetGguf', 'textEncoder', 'vae', 'lightning', 'upscaler']) assert.ok(bat3.indexOf(QWEN_MODELS[k]) >= 0, '3번 파일이 ' + QWEN_MODELS[k] + ' 를 내려받아야 합니다');
  /* v41.2 — 울트라 실사 단계 파일은 4번 파일이 받는다 */
  const bat4 = fs.readFileSync(kitDir + '/4_install_ultra_real.bat', 'utf8');
  for (const k of ['realLora', 'zUnet', 'zClip', 'zVae', 'zControl', 'seedUnet', 'seedVae']) assert.ok(bat4.indexOf(QWEN_MODELS[k]) >= 0, '4번 파일이 ' + QWEN_MODELS[k] + ' 를 내려받아야 합니다');
  assert.match(bat4, /model_patches/);
  assert.match(bat4, /ohu_nodes/);
  assert.match(bat3, /ComfyUI-GGUF/);
  const guard = fs.readFileSync(kitDir + '/ohu_guard.py', 'utf8');
  assert.match(guard, /prefix = re\.compile\(r"\^\/k\/\(\[A-Za-z0-9\]\+\)/, '문지기가 /k/<키> 를 읽어야 합니다');

  const wf = JSON.parse(fs.readFileSync(kitDir + '/examples/workflow_structure_high.json', 'utf8'));
  const types = Object.values(wf).map((n) => n && n.class_type);
  for (const n of ['OneFormer-ADE20K-SemSegPreprocessor', 'OHURegionMask', 'InpaintModelConditioning', 'OHUCompositeGuard', 'IPAdapterAdvanced', 'SaveImage']) {
    assert.ok(types.indexOf(n) >= 0, '예시 그래프에 ' + n + ' 가 없습니다');
  }
  assert.equal(one(wf, 'ControlNetLoader').inputs.control_net_name, COMFY_MODELS.controlnetUnion);
  assert.ok(ofType(wf, 'SetUnionControlNetType').some(([, n]) => n.inputs.type === 'tile'), 'tile 타입이 있어야 합니다');
});
