// v41.1 — 상용화 완성도: 구조 자동 감지 · 합성 검사 · 연결 진단 · 성능 기록
// 새 기능이 아니라 기존 기능의 검증·안정화를 증명하는 테스트.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import {
  buildWorkflow, testConnection, submitPrompt,
  structureVerdict, nextStructureStep, STRUCTURE_MIN_SCORE,
  diagnoseConnection, vramGuideFor, ohuNodesVersionCheck, OHU_NODES_VERSION,
  perfRecord, perfLine, collectGuardReports, guardReportsLine, getSystemStats,
  CN_BOOST_SCALE
} from '../lib/samdo/comfyui.js';
import {
  outsideMaskChange, materialColorDrift, rgbToLab, colorDistanceLab,
  OUTSIDE_CHANGE_MAX, COLOR_DRIFT_WARN
} from '../lib/samdo/material-guard.js';
import { startMockComfy, makePng } from './helpers/mock-comfyui.mjs';
import { startApp } from './helpers/app-server.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const kitDir = join(ROOT, 'tools/comfyui-kit');

function cnStrengths(wf) {
  const out = {};
  for (const n of Object.values(wf)) {
    if (n.class_type !== 'ControlNetApplyAdvanced') continue;
    const su = wf[n.inputs.control_net[0]];
    out[su.inputs.type] = n.inputs.strength;
  }
  return out;
}

/* ============================================================ ① 구조 자동 감지 */

test('구조 판정 — 기준 55: 미달이면 fail, 같거나 크면 pass', () => {
  assert.equal(STRUCTURE_MIN_SCORE, 55);
  assert.equal(structureVerdict(54).pass, false);
  assert.equal(structureVerdict(55).pass, true);
  assert.equal(structureVerdict(100).pass, true);
  assert.equal(structureVerdict(null), null, '점수를 못 재면 판정 자체가 없다');
  assert.equal(structureVerdict('x'), null);
});

test('구조 단계 상승 — photo → structure → structure+부스트, 그 위는 없음(무한 재시도 금지)', () => {
  assert.deepEqual(nextStructureStep('photo', false), { mode: 'structure', boosted: false });
  assert.deepEqual(nextStructureStep('structure', false), { mode: 'structure', boosted: true });
  assert.equal(nextStructureStep('structure', true), null);
  assert.equal(nextStructureStep('photo', true), null);
});

test('구조 부스트 — ControlNet 강도가 ×1.15 로 오른다', () => {
  const CANNY = 'canny/lineart/anime_lineart/mlsd';
  const photo = buildWorkflow({ quality: 'high', sourceName: 's.png', seed: 1, mode: 'photo' });
  const base = cnStrengths(photo.workflow);
  assert.equal(base.depth, 0.65);
  assert.equal(base[CANNY], 0.5);
  assert.equal(photo.structureBoost, false);

  const boosted = buildWorkflow({ quality: 'high', sourceName: 's.png', seed: 1, mode: 'structure', structureBoost: true });
  const bs = cnStrengths(boosted.workflow);
  assert.equal(boosted.structureBoost, true);
  assert.ok(Math.abs(bs.depth - 0.85 * CN_BOOST_SCALE) < 0.001, 'structure depth 0.85 × 1.15 = ' + bs.depth);
  assert.ok(Math.abs(bs[CANNY] - 0.7 * CN_BOOST_SCALE) < 0.001, 'canny 0.7 × 1.15 = ' + bs[CANNY]);
});

/* ============================================================ ③ 합성 검사(순수 함수) */

test('마스크 밖 변화량 — 안쪽만 바뀌면 0, 밖이 바뀌면 그만큼 잰다', () => {
  const w = 4, h = 4;
  const px = (v) => { const a = new Float32Array(w * h * 3); for (let i = 0; i < a.length; i++) a[i] = v; return a; };
  const mask = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) mask[y * w + x] = x < 2 ? 1 : 0;

  const before = px(0.5);
  const insideOnly = px(0.5);
  for (let y = 0; y < h; y++) for (let x = 0; x < 2; x++) { const i = (y * w + x) * 3; insideOnly[i] = 0.9; insideOnly[i + 1] = 0.1; insideOnly[i + 2] = 0.1; }
  const clean = outsideMaskChange(before, insideOnly, mask, w, h);
  assert.equal(clean.mean, 0);
  assert.ok(clean.pixels > 0);

  const leaked = px(0.5);
  for (let y = 0; y < h; y++) for (let x = 2; x < 4; x++) { const i = (y * w + x) * 3; leaked[i] = 0; leaked[i + 1] = 0; leaked[i + 2] = 0; }
  const dirty = outsideMaskChange(before, leaked, mask, w, h);
  assert.equal(dirty.mean, 0.5);
  assert.ok(dirty.mean > OUTSIDE_CHANGE_MAX, '임계 초과 → 폴백 판정');
  assert.equal(outsideMaskChange(null, leaked, mask, w, h), null);
});

test('자재 색 드리프트 — 같은 색이면 ΔE≈0, 먼 색이면 경고 임계 초과', () => {
  const w = 4, h = 4;
  const solid = (r, g, b) => { const a = new Uint8ClampedArray(w * h * 4); for (let i = 0; i < w * h; i++) { a[i * 4] = r; a[i * 4 + 1] = g; a[i * 4 + 2] = b; a[i * 4 + 3] = 255; } return a; };
  const maskAll = new Float32Array(w * h).fill(1);
  const same = materialColorDrift(solid(200, 30, 30), solid(200, 30, 30), maskAll, w, h, w, h);
  assert.ok(same.deltaE < 0.01);
  assert.equal(same.warn, false);
  const far = materialColorDrift(solid(200, 30, 30), solid(30, 30, 200), maskAll, w, h, w, h);
  assert.ok(far.deltaE > COLOR_DRIFT_WARN, 'ΔE ' + far.deltaE);
  assert.equal(far.warn, true);
  /* Lab 기본값: 흰색 L=100, 검정↔흰 거리 ≈100 */
  const lw = rgbToLab(255, 255, 255);
  assert.ok(Math.abs(lw.l - 100) < 0.5);
  assert.ok(Math.abs(colorDistanceLab({ r: 255, g: 255, b: 255 }, { r: 0, g: 0, b: 0 }) - 100) < 0.5);
});

test('합성 검사 보고 수집 — 히스토리 문자열을 파싱하고 폴백을 알린다', () => {
  const row = {
    outputs: {
      '12': { text: ['outside_change=0.0310 color_drift=18.4 status=fallback'] },
      '13': { text: ['outside_change=0.0020 color_drift=- status=ok'] },
      '99': { images: [{ filename: 'x.png' }] }
    }
  };
  const reps = collectGuardReports(row, [{ id: '12', region: 'floor' }, { id: '13', region: 'wall' }, { id: '77', region: 'door' }]);
  assert.equal(reps.length, 2, '출력이 없는 노드는 건너뜀');
  assert.equal(reps[0].fallback, true);
  assert.equal(reps[0].colorDrift, 18.4);
  assert.equal(reps[0].label, '바닥');
  assert.equal(reps[1].colorDrift, null);
  const line = guardReportsLine(reps);
  assert.match(line, /폴백/);
  assert.equal(guardReportsLine([]), '');
});

/* ============================================================ ④ 연결 진단 */

test('연결 실패 분류 — 키/경로 오류는 address, 터널은 proxy, 그 외는 offline', () => {
  assert.equal(diagnoseConnection({ status: 403 }, 'https://h.example/k/KEY').kind, 'address');
  assert.equal(diagnoseConnection({ status: 404 }, 'http://192.168.0.5:8188/x').kind, 'address');
  assert.equal(diagnoseConnection({ status: 502 }, 'http://192.168.0.5:8188').kind, 'proxy');
  assert.equal(diagnoseConnection({ code: 'COMFY_OFFLINE' }, 'https://abc.trycloudflare.com').kind, 'proxy');
  assert.equal(diagnoseConnection({ code: 'COMFY_OFFLINE' }, 'https://h.example/k/KEY').kind, 'proxy');
  assert.equal(diagnoseConnection({ code: 'COMFY_TIMEOUT' }, 'http://192.168.0.5:8188').kind, 'offline');
  assert.equal(diagnoseConnection({ code: 'COMFY_OFFLINE' }, 'http://localhost:8188').kind, 'offline');
  assert.match(diagnoseConnection({ code: 'COMFY_OFFLINE' }, 'http://192.168.0.5:8188').message, /ComfyUI/);
});

test('VRAM 가이드 — 총량으로 가능한 최고 단계를 알려 준다', () => {
  const g12 = vramGuideFor(12288);
  assert.equal(g12.maxQuality, 'high');
  assert.equal(g12.rows.find((r) => r.key === 'xhigh').ok, false);
  assert.equal(vramGuideFor(24576).maxQuality, 'xhigh');
  assert.equal(vramGuideFor(8192).maxQuality, 'medium');
  const unknown = vramGuideFor(0);
  assert.equal(unknown.maxQuality, null);
  assert.equal(unknown.rows[0].unknown, true);
});

test('노드 버전 대조 — object_info 의 OHUDownlight 선택 입력 기본값을 읽는다', () => {
  const info = (v) => ({ OHUDownlight: { input: { required: {}, optional: { ohu_nodes_version: ['STRING', { default: v }] } } } });
  const ok = ohuNodesVersionCheck(info(OHU_NODES_VERSION));
  assert.equal(ok.ok, true);
  assert.equal(ok.actual, '41.23'); /* v41.24 — 노드 파일 변경 없어 노드 버전은 41.23 유지(앱 버전과 별개, v41.17 선례) */
  const old = ohuNodesVersionCheck(info('40.85'));
  assert.equal(old.ok, false);
  assert.equal(old.actual, '40.85');
  assert.equal(ohuNodesVersionCheck({}).unknown, true);
  assert.equal(ohuNodesVersionCheck(null).unknown, true);
});

test('연결 테스트 확장 — 노드 버전 행과 VRAM 가이드가 붙는다(mock 12GB → 고화질까지)', async () => {
  const comfy = await startMockComfy({});
  try {
    const r = await testConnection(comfy.url);
    assert.equal(r.ok, true);
    const vrow = (r.paramChecks || []).find((p) => p.key === 'ohuNodesVersion');
    assert.ok(vrow, '버전 대조 행이 있다');
    assert.equal(vrow.ok, true);
    assert.ok(r.vramGuide, 'VRAM 가이드가 있다');
    assert.equal(r.vramGuide.maxQuality, 'high', 'mock 은 12GB');
  } finally { await comfy.close(); }

  const oldKit = await startMockComfy({ nodesVersion: '40.85' });
  try {
    const r = await testConnection(oldKit.url);
    const vrow = (r.paramChecks || []).find((p) => p.key === 'ohuNodesVersion');
    assert.equal(vrow.ok, false);
    assert.equal(r.ready, true, '버전 불일치는 준비 판정을 깨지 않는다(안내만)');
  } finally { await oldKit.close(); }
});

/* ============================================================ 프록시 재시도 */

test('제출 재시도 — 5xx 는 백오프로 다시 시도하고 4xx 는 즉시 실패한다', async () => {
  const realFetch = global.fetch;
  let calls = 0;
  const responder = (status, payload) => ({
    ok: status >= 200 && status < 300,
    status,
    text: async () => (typeof payload === 'string' ? payload : JSON.stringify(payload))
  });
  try {
    global.fetch = async () => { calls += 1; return calls < 3 ? responder(502, 'bad gateway') : responder(200, { prompt_id: 'p-retry', number: 3, node_errors: {} }); };
    const ok = await submitPrompt('http://127.0.0.1:8188', { 1: { class_type: 'SaveImage', inputs: {} } }, 1000, { sleep: async () => {}, delays: [1, 1] });
    assert.equal(ok.ok, true);
    assert.equal(ok.promptId, 'p-retry');
    assert.equal(calls, 3);
    assert.equal(ok.retried, 2);

    calls = 0;
    global.fetch = async () => { calls += 1; return responder(400, { error: 'bad prompt', node_errors: {} }); };
    const bad = await submitPrompt('http://127.0.0.1:8188', { 1: { class_type: 'SaveImage', inputs: {} } }, 1000, { sleep: async () => {}, delays: [1, 1] });
    assert.equal(bad.ok, false);
    assert.equal(calls, 1, '4xx 는 재시도하지 않는다');
  } finally { global.fetch = realFetch; }
});

/* ============================================================ ⑤ 성능 기록 */

test('성능 기록 — 소요 시간과 완료 시점 VRAM 스냅샷', () => {
  const p = perfRecord({
    submittedAt: '2026-12-11T00:00:00.000Z', finishedAt: '2026-12-11T00:01:30.000Z',
    quality: 'high',
    stats: { name: 'NVIDIA GeForce RTX 4070', vramTotalMb: 12288, vramFreeMb: 3072 }
  });
  assert.equal(p.ms, 90000);
  assert.equal(p.vramUsedMb, 9216);
  assert.equal(p.vramTotalMb, 12288);
  assert.match(perfLine(p), /소요 1분 30초/);
  assert.match(perfLine(p), /VRAM/);
  const bare = perfRecord({ quality: 'medium', stats: null });
  assert.equal(bare.vramUsedMb, null);
});

test('system_stats 조회 — mock 에서 GPU·VRAM 을 읽는다', async () => {
  const comfy = await startMockComfy({});
  try {
    const s = await getSystemStats(comfy.url);
    assert.equal(s.name, 'NVIDIA GeForce RTX 4070');
    assert.equal(s.vramTotalMb, 12288);
    assert.ok(s.vramFreeMb > 0);
  } finally { await comfy.close(); }
  assert.equal(await getSystemStats(''), null);
});

/* ============================================================ 서버 흐름 — 구조 재시도 · 성능 · 합성 검사 */

async function bootApp() {
  /* ComfyUI 만 본다 — 환경에 남은 다른 엔진 키가 끼어들지 않게 비운다(comfyui.test.js 와 같은 방식).
     앱은 파일 안에서 한 번만 띄운다 — 여러 번 띄우면 저장소(fake Redis) 연결이 엇갈린다. */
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
  const login = await call('POST', '/api/schedule', { body: { action: 'login', pin: '7015' } });
  const token = login.body.token;
  const made = await call('POST', '/api/schedule', { token, body: { action: 'create-site', site: { name: 'v411검증', start: '2026-12-10', end: '2026-12-20' } } });
  const siteId = ((made.body && made.body.sites) || []).filter((s) => s.name === 'v411검증')[0].id;
  return { app, call, token, siteId };
}

async function useComfy(ctx, comfy) {
  const r = await ctx.call('POST', '/api/samdo/config', { token: ctx.token, body: { comfyuiUrl: comfy.url, imageProvider: 'comfyui' } });
  assert.equal(r.body.ok, true, JSON.stringify(r.body));
}

async function makeRunningJob(ctx) {
  const png = makePng(768, 512).toString('base64');
  const up = await ctx.call('POST', '/api/samdo/upload', { token: ctx.token, body: { data: 'data:image/png;base64,' + png, name: '원본.png' } });
  assert.equal(up.body.ok, true, JSON.stringify(up.body));
  const mat = await ctx.call('POST', '/api/photo', { token: ctx.token, body: { data: 'data:image/png;base64,' + png, kind: 'photo', name: '바닥.png' } });
  const created = await ctx.call('POST', '/api/samdo/jobs', {
    token: ctx.token,
    body: {
      siteId: ctx.siteId, sourceFileId: up.body.fileId, sourceName: '원본.png', taskType: 'material',
      mode: 'photo', quality: 'high',
      fields: { space: '주방', materials: '바닥 오크 강마루', targets: '바닥' },
      materialImages: ['/api/photo?id=' + mat.body.id],
      materialMeta: [{ title: 'LX 오크 강마루', label: '바닥', category: '바닥재' }],
      idempotencyKey: 'v411-' + Math.random().toString(36).slice(2, 8)
    }
  });
  assert.equal(created.body.ok, true, JSON.stringify(created.body));
  const jobId = created.body.job.id;
  const run = await ctx.call('POST', '/api/samdo/jobs/' + jobId + '/run', { token: ctx.token, body: {} });
  assert.equal(run.body.ok, true, JSON.stringify(run.body));
  return jobId;
}

async function pollDone(ctx, jobId) {
  for (let i = 0; i < 60; i++) {
    const r = await ctx.call('POST', '/api/samdo/comfy_status', { token: ctx.token, body: { jobId } });
    if (r.body && r.body.state === 'done') return r.body;
    if (r.body && r.body.ok === false) throw new Error('comfy_status 실패: ' + JSON.stringify(r.body));
    await new Promise((res) => setTimeout(res, 100));
  }
  throw new Error('완료되지 않았습니다');
}

test('서버 흐름 — v41.1 구조 재시도 · 성능 · 합성 검사 (앱 하나를 띄워 나눠 본다)', async (t) => {
  const ctx = await bootApp();
  try {
    await t.test('완료 기록에 성능·합성 검사가 남고, 구조 통과 보고는 재시도를 부르지 않는다', async () => {
      const comfy = await startMockComfy({ delayMs: 60 });
      try {
        await useComfy(ctx, comfy);
        const jobId = await makeRunningJob(ctx);
        const done1 = await pollDone(ctx, jobId);
        const c1 = done1.job.comfy;
        /* 성능 기록 */
        assert.ok(c1.perf, 'perf 기록이 있다');
        assert.equal(c1.perf.vramTotalMb, 12288);
        assert.ok(typeof c1.perf.ms === 'number');
        /* 합성 검사 보고(mock 이 내는 기본 보고) */
        assert.ok(Array.isArray(c1.guardReports) && c1.guardReports.length >= 1, JSON.stringify(c1.guardReports));
        assert.equal(c1.guardReports[0].region, 'floor');
        assert.match(c1.guardLine, /합성 검사/);
        const promptsBefore = comfy.state.prompts.length;

        /* 구조 90 — 통과, 재시도 없음 */
        const pass = await ctx.call('POST', '/api/samdo/jobs/' + jobId + '/structure', { token: ctx.token, body: { score: 90 } });
        assert.equal(pass.body.ok, true, JSON.stringify(pass.body));
        assert.equal(pass.body.retry, false);
        assert.equal(pass.body.job.comfy.structure.score, 90);
        assert.equal(comfy.state.prompts.length, promptsBefore);
      } finally { await comfy.close(); }
    });

    await t.test('구조 40 보고 → structure 모드로 자동 재제출, 재시도 결과는 기록만', async () => {
      const comfy = await startMockComfy({ delayMs: 60 });
      try {
        await useComfy(ctx, comfy);
        const jobId = await makeRunningJob(ctx);
        const done1 = await pollDone(ctx, jobId);
        const firstPromptId = done1.job.comfy.promptId;

        const low = await ctx.call('POST', '/api/samdo/jobs/' + jobId + '/structure', { token: ctx.token, body: { score: 40 } });
        assert.equal(low.body.ok, true, JSON.stringify(low.body));
        assert.equal(low.body.retry, true, 'photo 모드 미달 → structure 로 한 단계 올려 재시도');
        assert.equal(low.body.job.status, 'generating');
        assert.notEqual(low.body.job.comfy.promptId, firstPromptId);
        assert.equal(low.body.job.comfy.mode, 'structure');
        assert.equal(low.body.job.comfy.structure.beforeScore, 40);
        assert.equal(low.body.job.comfy.structureRetry.pendingResult, true);

        const done2 = await pollDone(ctx, jobId);
        assert.ok(done2.job.resultFileId, '새 결과가 저장됐다');
        const after = await ctx.call('POST', '/api/samdo/jobs/' + jobId + '/structure', { token: ctx.token, body: { score: 82 } });
        assert.equal(after.body.retry, false);
        assert.equal(after.body.job.comfy.structure.afterScore, 82);
        assert.equal(after.body.job.comfy.structure.beforeScore, 40);
        assert.equal(after.body.job.comfy.structure.warning, '');

        /* 같은 결과를 또 보고해도 재시도는 없다(멱등) */
        const promptsNow = comfy.state.prompts.length;
        const again = await ctx.call('POST', '/api/samdo/jobs/' + jobId + '/structure', { token: ctx.token, body: { score: 30 } });
        assert.equal(again.body.retry, false);
        assert.equal(comfy.state.prompts.length, promptsNow);
      } finally { await comfy.close(); }
    });

    await t.test('합성 검사 노드가 없는 PC 에서는 일반 합성으로 fail-soft', async () => {
      const comfy = await startMockComfy({ delayMs: 60, rejectNodes: ['OHUCompositeGuard'] });
      try {
        await useComfy(ctx, comfy);
        const jobId = await makeRunningJob(ctx);
        const done = await pollDone(ctx, jobId);
        assert.match(done.job.comfy.guardNote || '', /합성 검사 노드 없음/);
        const lastPrompt = comfy.state.prompts[comfy.state.prompts.length - 1];
        assert.ok(!lastPrompt.nodes.includes('OHUCompositeGuard'), '재제출 그래프에는 검사 노드가 없다');
        assert.ok(lastPrompt.nodes.includes('ImageCompositeMasked'), '일반 합성으로 대체');
      } finally { await comfy.close(); }
    });
  } finally { await ctx.app.close(); }
});


/* ============================================================ 키트 — 모델 크기 검증 연결 */

test('키트 — 설치 스크립트가 모델 크기 검사를 부르고, 검증표에 공식 크기가 있다', () => {
  const bat1 = fs.readFileSync(join(kitDir, '1_install_models.bat'), 'utf8');
  const bat3 = fs.readFileSync(join(kitDir, '3_install_qwen_engine.bat'), 'utf8');
  const verify = fs.readFileSync(join(kitDir, 'verify_models.py'), 'utf8');
  assert.match(bat1, /verify_models\.py/);
  assert.match(bat1, /sdxl/);
  assert.match(bat3, /verify_models\.py/);
  assert.match(bat3, /qwen%VARIANT%/);
  /* 2026-12-11 공식 배포처 HEAD 로 확인한 실제 바이트 */
  for (const size of ['7105348188', '2513342408', '99218434', '949729587', '847517512', '2528373448', '67040989', '20533762817', '12842830432', '9384670680', '253806246', '849608296']) {
    assert.ok(verify.includes(size), '기대 크기가 없다: ' + size);
  }
  const maker = fs.readFileSync(join(ROOT, 'tools/make-comfyui-kit.mjs'), 'utf8');
  assert.match(maker, /'verify_models\.py'/, '키트 묶기에 검증 스크립트가 포함된다');
  const readme = fs.readFileSync(join(kitDir, 'README_3steps.txt'), 'utf8');
  assert.match(readme, /6종/, '전용 노드 6종 안내');
});
