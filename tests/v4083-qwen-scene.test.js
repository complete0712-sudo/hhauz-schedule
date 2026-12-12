// v40.83 — 고사양 실사 엔진(Qwen-Image-Edit-2511) + 공간 사진 자동 인식
//
// ① Qwen 그래프: 노드 연결 · GGUF/FP8 로더 · Lightning(빠름)/정밀 · 자재 2장씩 패스 · 업스케일 · 지시문
// ② 장면 분석: 비전 응답 정리(normalizeScene) · 화면 한 줄 · SDXL 힌트 · 가짜 Gemini 로 실제 호출
// ③ 연결 테스트 · 엔진 고르기: Qwen 이 깔린 PC 면 auto → Qwen, 아니면 SDXL
// ④ 서버 흐름: 가짜 Gemini + Qwen 이 깔린 가짜 ComfyUI → /prompt 에 Qwen 그래프와 분석 결과가 들어간다
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { startMockComfy, makePng } from './helpers/mock-comfyui.mjs';

/* ---------- 가짜 Gemini (장면 분석) — providers.js 가 읽기 전에 주소를 넣는다 ---------- */
const SCENE_JSON = {
  space: 'bathroom', space_ko: '욕실', view: 'top_down_cutaway',
  objects: ['white bathtub', 'white rectangular bath seat device on the bathtub', 'octagonal wall mirror', 'wall-mounted sink', 'toilet', '세면대 한글은 버린다', 'frameless glass shower partition'],
  surfaces: { floor: 'light grey large tiles', walls: 'grey mosaic and large grey tiles', ceiling: '' },
  annotations: { arrows: true, text: true, dimension_lines: false, light_markers: true },
  notes_ko: '노란 원은 조명 위치 표시'
};
const gemini = { calls: [] };
const gsrv = http.createServer((req, res) => {
  let b = '';
  req.on('data', (c) => { b += c; });
  req.on('end', () => {
    gemini.calls.push({ url: req.url, key: req.headers['x-goog-api-key'], body: b.slice(0, 400) });
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text: '```json\n' + JSON.stringify(SCENE_JSON) + '\n```' }] } }] }));
  });
});
await new Promise((r) => gsrv.listen(0, '127.0.0.1', r));
process.env.GEMINI_API_BASE = 'http://127.0.0.1:' + gsrv.address().port;

/* 앱(가짜 저장소)을 먼저 띄운다 — 저장소 모듈이 주소를 읽기 전에 환경변수가 들어가야 한다. */
const { startApp } = await import('./helpers/app-server.mjs');
const app = await startApp({ env: { EDIT_PIN: '7015', OPENAI_API_KEY: '', GEMINI_API_KEY: 'test-gemini-key' } });

const { buildQwenWorkflow, qwenInstruction, QWEN_MODELS, QWEN_QUALITY } = await import('../lib/samdo/comfy-qwen.js');
const { normalizeScene, sceneLine, sceneForSdxl, analyzeScene } = await import('../lib/samdo/scene.js');
const { testConnection, pickEngine, buildEngineWorkflow, qwenStatus } = await import('../lib/samdo/comfyui.js');

const realFetch = globalThis.fetch;
const PNG_B64 = makePng(640, 480).toString('base64');
const ofType = (g, t) => Object.entries(g).filter(([, n]) => n.class_type === t);
function checkRefs(g) {
  for (const [id, n] of Object.entries(g)) {
    for (const [k, v] of Object.entries(n.inputs)) {
      if (Array.isArray(v)) assert.ok(g[v[0]], id + '.' + k + ' → 없는 노드 ' + v[0]);
    }
  }
}

test.after(async () => { gsrv.close(); await app.close(); });

/* ============================================================ ① Qwen 그래프 */

test('Qwen 그래프 — GGUF 기본 · Lightning 4스텝 · 자재 3장이면 2패스', () => {
  const scene = normalizeScene(SCENE_JSON);
  const b = buildQwenWorkflow({
    source: 'src.png', quality: 'high', seed: 7, scene,
    materials: [
      { image: 'floor.png', name: '포세린 600각 그레이', category: '바닥재' },
      { image: 'light.png', name: '포인트 조명' },
      { image: 'wall.png', name: '그레이 모자이크 벽타일', category: '벽타일' }
    ]
  });
  const g = b.prompt;
  checkRefs(g);
  assert.equal(ofType(g, 'UnetLoaderGGUF').length, 1);
  assert.equal(ofType(g, 'UnetLoaderGGUF')[0][1].inputs.unet_name, QWEN_MODELS.unetGguf);
  assert.equal(ofType(g, 'UNETLoader').length, 0);
  assert.equal(ofType(g, 'CLIPLoader')[0][1].inputs.type, 'qwen_image');
  assert.equal(ofType(g, 'ModelSamplingAuraFlow')[0][1].inputs.shift, 3.1);
  assert.equal(ofType(g, 'LoraLoaderModelOnly')[0][1].inputs.lora_name, QWEN_MODELS.lightning);
  const ks = ofType(g, 'KSampler');
  assert.equal(ks.length, 2, '자재 3장 → 2장씩 2패스');
  for (const [, k] of ks) { assert.equal(k.inputs.steps, 4); assert.equal(k.inputs.cfg, 1); assert.equal(k.inputs.denoise, 1); }
  /* 영역을 아는 자재(바닥·벽)가 첫 패스, 모르는 것(조명)이 다음 패스 */
  assert.deepEqual(b.info.materials.map((m) => m.region), ['floor', 'wall', null]);
  const encs = ofType(g, 'TextEncodeQwenImageEditPlus');
  assert.equal(encs.length, 4, '패스마다 지시문 + 부정문');
  const pass1 = encs[0][1].inputs;
  assert.equal(g[pass1.image1[0]].class_type, 'FluxKontextImageScale', '첫 패스 그림 1 = 1MP 맞춘 공간 사진');
  assert.equal(g[pass1.image2[0]].inputs.image, 'floor.png');
  assert.equal(g[pass1.image3[0]].inputs.image, 'wall.png');
  const pass2 = encs[2][1].inputs;
  assert.equal(g[pass2.image1[0]].class_type, 'VAEDecode', '두 번째 패스 그림 1 = 첫 패스 결과');
  assert.equal(pass2.image3, undefined, '자재 1장 패스는 image3 없음');
  /* 지시문 — 실사화 · 물체 보존(분석 결과) · 도면 표시 제거 · 자재 */
  const t1 = pass1.prompt;
  assert.match(t1, /real professional interior photograph of a bathroom/);
  assert.match(t1, /octagonal wall mirror/);
  assert.match(t1, /white rectangular bath seat device on the bathtub/);
  assert.match(t1, /Do not add, remove or duplicate objects/);
  assert.match(t1, /Remove all drawing annotations \(arrows and leader lines, text labels, yellow light-marker symbols\)/);
  /* v41.16 — 탑뷰: 노란 표시는 기구가 아니라 빛 웅덩이만(천장 그 자리에 다운라이트를 그리면 안 됨) */
  assert.match(t1, /do not draw any light fixtures, ceiling lights, or glowing discs/);
  assert.match(t1, /only soft pools of 3500K light on the floor and water below those positions/);
  assert.match(t1, /high viewpoint/);
  assert.match(t1, /Replace the floor finish with the material shown in picture 2 \(포세린 600각 그레이\)/);
  assert.match(t1, /Replace the walls finish with the material shown in picture 3/);
  assert.match(pass2.prompt, /^In picture 1 keep everything exactly the same/);
  assert.match(pass2.prompt, /picture 2 \(포인트 조명\)/);
  /* 고화질 = 1.5배 업스케일 */
  assert.equal(ofType(g, 'ImageScaleBy')[0][1].inputs.scale_by, 0.375);
  assert.equal(b.info.passes, 2);
});

test('Qwen 그래프 — 초고화질은 FP8·정밀 20스텝·긴 변 3072, 기본은 업스케일 없음', () => {
  const x = buildQwenWorkflow({ source: 's.png', quality: 'xhigh', variant: 'fp8', size: { width: 1600, height: 1200 }, seed: 1 });
  checkRefs(x.prompt);
  assert.equal(ofType(x.prompt, 'UNETLoader')[0][1].inputs.unet_name, QWEN_MODELS.unetFp8);
  assert.equal(ofType(x.prompt, 'LoraLoaderModelOnly').length, 0, '정밀 설정은 Lightning 없이');
  assert.equal(ofType(x.prompt, 'KSampler')[0][1].inputs.steps, QWEN_QUALITY.xhigh.steps);
  assert.equal(ofType(x.prompt, 'KSampler')[0][1].inputs.cfg, 4);
  const sb = ofType(x.prompt, 'ImageScaleBy')[0][1].inputs.scale_by;
  const long1MP = Math.sqrt(1e6 * 1600 / 1200);
  assert.ok(Math.abs(long1MP * 4 * sb - 3072) < 3, '최종 긴 변 3072');
  const m = buildQwenWorkflow({ source: 's.png', quality: 'medium', seed: 1 });
  assert.equal(ofType(m.prompt, 'ImageUpscaleWithModel').length, 0);
  assert.equal(ofType(m.prompt, 'KSampler').length, 1, '자재 없어도 실사화 1패스');
  assert.throws(() => buildQwenWorkflow({}), /source/);
});

test('지시문 — 분석이 없어도 기본 실사화 지시는 들어가고, 줄바꿈·길이는 정리된다', () => {
  const t = qwenInstruction({ first: true, materials: [], scene: null, extra: '창가에\n화분', remove: 'x'.repeat(500) });
  assert.match(t, /real professional interior photograph,/);
  assert.match(t, /창가에 화분/);
  assert.ok(t.length < 1600, 'v41.22 SKETCH_SENTENCE가 붙어 길어짐');
  assert.ok(!/annotations/.test(t), '표시가 없다고 알면 지우라는 말도 없다');
});

/* ============================================================ ② 장면 분석 */

test('장면 분석 — 이상한 값은 버리고 화면 한 줄 · SDXL 힌트를 만든다', () => {
  const s = normalizeScene(Object.assign({}, SCENE_JSON, { view: 'drone', annotations: { arrows: 'yes', text: true } }));
  assert.equal(s.view, '', '목록에 없는 시점은 비운다');
  assert.equal(s.annotations.arrows, false, 'true 가 아니면 false');
  assert.ok(!s.objects.some((o) => /세면대/.test(o)), '영문이 아닌 물체 이름은 버린다(프롬프트 오염 방지)');
  const n = normalizeScene(SCENE_JSON);
  assert.equal(sceneLine(n), '욕실 · 천장을 걷어 낸 위쪽 단면 시점 · 물체 6개 그대로 · 화살표·글자·조명 표시→실제 조명 정리');
  const h = sceneForSdxl(n);
  assert.match(h.extra, /keep exactly: white bathtub/);
  assert.equal(h.remove, 'arrows, text labels, yellow circle symbols');
  assert.equal(sceneLine(null), '');
  assert.deepEqual(sceneForSdxl(null), { extra: '', remove: '' });
});

test('장면 분석 — 가짜 Gemini 로 실제 호출(키는 헤더로, 사진은 inline_data)', async () => {
  const before = gemini.calls.length;
  const r = await analyzeScene({ base64: PNG_B64, mime: 'image/png' }, { gemini: true });
  assert.equal(r.ok, true);
  assert.equal(r.scene.view, 'top_down_cutaway');
  assert.equal(r.scene.by, 'gemini');
  const call = gemini.calls[before];
  assert.match(call.url, /:generateContent$/);
  assert.equal(call.key, 'test-gemini-key');
  const none = await analyzeScene({ base64: PNG_B64, mime: 'image/png' }, {});
  assert.equal(none.ok, false, '키가 없으면 분석하지 않는다');
});

/* ============================================================ ③ 연결 테스트 · 엔진 고르기 */

test('연결 테스트 — Qwen 이 깔린 PC 면 qwen.ready, 아니면 무엇이 없는지', async () => {
  const q = await startMockComfy({ qwen: 'gguf' });
  const plain = await startMockComfy();
  try {
    const t = await testConnection(q.url);
    assert.equal(t.ready, true, 'SDXL 준비 상태는 그대로');
    assert.equal(t.qwen.ready, true);
    assert.equal(t.qwen.variant, 'gguf');
    assert.deepEqual(t.qwen.workflowIssues, []);
    const p = await testConnection(plain.url);
    assert.equal(p.qwen.ready, false);
    assert.ok(p.qwen.missing.some((m) => /TextEncodeQwenImageEditPlus/.test(m)));
    assert.ok(p.qwen.missing.some((m) => m.indexOf(QWEN_MODELS.unetGguf) >= 0));
    assert.equal(qwenStatus(null).unknown, true);
  } finally { await q.close(); await plain.close(); }
});

test('엔진 고르기 — auto 는 설치된 쪽, qwen 지정인데 없으면 이유와 함께 거절', async () => {
  const q8 = await startMockComfy({ qwen: 'fp8' });
  const plain = await startMockComfy();
  try {
    assert.deepEqual((({ engine, variant }) => ({ engine, variant }))(await pickEngine(q8.url, 'auto')), { engine: 'qwen', variant: 'fp8' });
    assert.equal((await pickEngine(plain.url, 'auto')).engine, 'sdxl');
    assert.equal((await pickEngine(q8.url, 'sdxl')).engine, 'sdxl', 'SDXL 지정이면 묻지도 않는다');
    const no = await pickEngine(plain.url, 'qwen');
    assert.equal(no.engine, '');
    assert.match(no.why, /준비되지 않았습니다/);
  } finally { await q8.close(); await plain.close(); }
});

test('buildEngineWorkflow — qwen 이면 Qwen 그래프, 아니면 기존 v4 그래프(장면 힌트 포함)', () => {
  const scene = normalizeScene(SCENE_JSON);
  const q = buildEngineWorkflow({ engine: 'qwen', variant: 'gguf', quality: 'xhigh', srcWidth: 1600, srcHeight: 1200, scene, seed: 1,
    materials: [{ image: 'f.png', title: '강마루', category: '바닥재' }] });
  assert.equal(q.engine, 'qwen');
  assert.equal(q.output.width, 3072);
  assert.ok(q.nodesUsed.indexOf('TextEncodeQwenImageEditPlus') >= 0);
  const s = buildEngineWorkflow({ quality: 'high', seed: 1, sceneHints: sceneForSdxl(scene) });
  assert.equal(s.engine, 'sdxl');
  assert.match(s.info.positive, /keep exactly: white bathtub/);
  assert.match(s.info.negative, /yellow circle symbols/);
});

/* ============================================================ ④ 서버 흐름 */

test('서버 흐름 — 자동 인식 + Qwen 이 깔린 PC 로 렌더링', async () => {
  const comfy = await startMockComfy({ delayMs: 200, qwen: 'gguf' });
  const call = async (method, path, opts = {}) => {
    const headers = {};
    if (opts.token) headers.Authorization = 'Bearer ' + opts.token;
    let body;
    if (opts.body !== undefined) { headers['Content-Type'] = 'application/json'; body = JSON.stringify(opts.body); }
    const res = await realFetch(app.url + path, { method, headers, body });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch (e) { json = null; }
    return { status: res.status, body: json, raw: text };
  };
  try {
    const login = await call('POST', '/api/schedule', { body: { action: 'login', pin: '7015' } });
    const token = login.body.token;
    const made = await call('POST', '/api/schedule', { token, body: { action: 'create-site', site: { name: 'Qwen검증', start: '2026-12-10', end: '2026-12-20' } } });
    assert.ok(made.body && made.body.sites, 'create-site: ' + made.raw.slice(0, 200) + ' login: ' + JSON.stringify(login.body).slice(0, 200));
    const siteId = made.body.sites.filter((s) => s.name === 'Qwen검증')[0].id;

    const saved = await call('POST', '/api/samdo/config', { token, body: { comfyuiUrl: comfy.url, imageProvider: 'comfyui', comfyEngine: 'bogus' } });
    assert.equal(saved.body.config.comfyEngine, 'auto', '모르는 엔진 값은 저장하지 않는다(기본 auto)');
    const st = await call('GET', '/api/samdo/status', { token });
    assert.equal(st.body.comfyui.engine, 'auto');
    assert.equal(st.body.comfyui.sceneAnalysis, true);

    const tested = await call('POST', '/api/samdo/comfy_test', { token, body: {} });
    assert.equal(tested.body.qwen.ready, true);

    const up = await call('POST', '/api/samdo/upload', { token, body: { data: 'data:image/png;base64,' + PNG_B64, name: '욕실.png' } });
    const photo = await call('POST', '/api/photo', { token, body: { data: 'data:image/png;base64,' + PNG_B64, kind: 'photo', name: '타일.png' } });
    const created = await call('POST', '/api/samdo/jobs', { token, body: {
      siteId, sourceFileId: up.body.fileId, sourceName: '욕실.png', taskType: 'material', mode: 'structure', quality: 'high',
      fields: { space: '욕실', materials: '바닥 포세린', targets: '바닥', lighting: '밝고 따뜻한 분위기 (자연광)' },
      materialImages: ['/api/photo?id=' + photo.body.id],
      materialMeta: [{ title: '포세린 600각 그레이', label: '바닥', category: '바닥재' }],
      idempotencyKey: 'qwen-1'
    } });
    assert.equal(created.body.ok, true);
    const jobId = created.body.job.id;
    const callsBefore = gemini.calls.length;
    const run = await call('POST', '/api/samdo/jobs/' + jobId + '/run', { token, body: {} });
    assert.equal(run.body.ok, true, JSON.stringify(run.body).slice(0, 300));
    assert.equal(gemini.calls.length, callsBefore + 1, '렌더링 전에 사진을 한 번 분석한다');
    const c = run.body.job.comfy;
    assert.equal(c.engine, 'qwen');
    assert.equal(c.variant, 'gguf');
    assert.equal(c.modeLabel, '실사 우선', 'v40.84 — 엔진 이름이 고화질(Qwen)로 바뀌어 방식 칸은 실사 우선');
    assert.match(c.sceneLine, /^욕실 · 천장을 걷어 낸 위쪽 단면 시점/);
    assert.equal(run.body.job.scene.view, 'top_down_cutaway', '다음 실행에서 다시 쓰도록 작업에 남긴다');

    const sent = comfy.state.prompts[comfy.state.prompts.length - 1];
    assert.ok(sent.nodes.indexOf('TextEncodeQwenImageEditPlus') >= 0);
    assert.ok(sent.nodes.indexOf('UnetLoaderGGUF') >= 0);
    const enc = Object.values(sent.prompt).find((n) => n.class_type === 'TextEncodeQwenImageEditPlus');
    assert.match(enc.inputs.prompt, /octagonal wall mirror/);
    assert.match(enc.inputs.prompt, /Replace the floor finish with the material shown in picture 2 \(포세린 600각 그레이\)/);
    assert.match(enc.inputs.prompt, /bright, warm|warm|daylight/i);
    const img2 = sent.prompt[enc.inputs.image2[0]].inputs.image;
    assert.ok(comfy.state.uploads.some((u) => u.name === img2), '자재 사진이 실제로 올라가 그림 2 로 들어간다');

    /* 폴링 → 결과 */
    let done = null;
    for (let i = 0; i < 60 && !done; i++) {
      await new Promise((r) => setTimeout(r, 120));
      const s = await call('POST', '/api/samdo/comfy_status', { token, body: { jobId } });
      if (s.body.state === 'done' || s.body.state === 'failed') done = s.body;
    }
    assert.ok(done && done.state === 'done', '결과를 받아 와야 합니다: ' + JSON.stringify(done).slice(0, 200));

    /* 다시 돌리면 분석을 다시 하지 않는다 */
    const again = await call('POST', '/api/samdo/jobs/' + jobId + '/retry', { token, body: {} }).catch(() => null);
    if (again && again.body && again.body.ok && again.body.job && again.body.job.status !== 'done') {
      const before2 = gemini.calls.length;
      await call('POST', '/api/samdo/jobs/' + (again.body.job.id) + '/run', { token, body: {} });
      assert.equal(gemini.calls.length, before2, '같은 작업은 분석을 다시 하지 않는다');
    }

    /* Qwen 으로 지정했는데 PC 에 없으면 이유와 함께 막힌다 */
    const plain = await startMockComfy({ delayMs: 50 });
    try {
      await call('POST', '/api/samdo/config', { token, body: { comfyuiUrl: plain.url, comfyEngine: 'qwen' } });
      const up2 = await call('POST', '/api/samdo/upload', { token, body: { data: 'data:image/png;base64,' + PNG_B64, name: '거실.png' } });
      const j2 = await call('POST', '/api/samdo/jobs', { token, body: { siteId, sourceFileId: up2.body.fileId, sourceName: '거실.png', taskType: 'material', quality: 'high', fields: { space: '거실' }, idempotencyKey: 'qwen-2' } });
      const r2 = await call('POST', '/api/samdo/jobs/' + j2.body.job.id + '/run', { token, body: {} });
      const txt = JSON.stringify(r2.body);
      assert.match(txt, /고화질\(Qwen\) 엔진이 아직 준비되지 않았습니다/, 'v40.84 — 엔진 이름은 고화질 (Qwen)');
    } finally { await plain.close(); }
  } finally {
    await comfy.close();
  }
});
