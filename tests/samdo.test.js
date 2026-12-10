// SAMDO BOOTING ENGINE — 엔진 규칙(프롬프트·검수·비용)과 서버 흐름 점검
//
// ① 프롬프트·검수 정리 로직은 순수 함수라 그대로 시험한다.
// ② 서버 흐름은 실제 핸들러(api/samdo.js)를 Vercel 과 같은 모양으로 불러서 확인한다.
//    이미지 생성 API 는 이 저장소에 키가 없으므로, **가짜 응답**으로 우리 쪽 흐름
//    (상태 전이·결과 저장·검수 판정·재시도·비용 집계)만 검증한다.
//    실제 모델의 결과 품질은 이 시험으로 확인되지 않는다(완료 보고에 그대로 적는다).
import test from 'node:test';
import assert from 'node:assert/strict';
import { startApp } from './helpers/app-server.mjs';
import { readFileSync } from 'node:fs';
import {
  buildPrompt, buildReviewPrompt, normalizeReview, costFromUsage, estimateCost,
  sniffImage, imageSize, engineOf, engineVersions, isTaskType, taskLabelOf
} from '../lib/samdo/engine.js';

/* PNG 시그니처 + IHDR 폭·높이 — 이 시험은 이미지를 디코딩하지 않고 헤더만 본다. */
function pngBytes(w, h) {
  const b = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0);
  b.writeUInt32BE(13, 8);
  b.write('IHDR', 12, 'ascii');
  b.writeUInt32BE(w, 16);
  b.writeUInt32BE(h, 20);
  return b;
}
function jpegBytes(w, h) {
  const head = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00]);
  const sof = Buffer.from([0xff, 0xc0, 0x00, 0x11, 0x08, 0x00, 0x00, 0x00, 0x00, 0x03, 0x01, 0x22, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01]);
  sof.writeUInt16BE(h, 5);
  sof.writeUInt16BE(w, 7);
  return Buffer.concat([head, sof, Buffer.from([0xff, 0xd9])]);
}

/* ============================================================ ① 엔진 규칙 */

test('엔진 v1.1.0 — P0 > P1 > P2 > P3 순서가 프롬프트 앞쪽에 온다', () => {
  const built = buildPrompt({ taskType: 'material', engineVersion: '1.1.0', fields: { space: '주방', materials: '무광 화이트 필름' } });
  const p = built.prompt;
  const i0 = p.indexOf('PRIORITY P0');
  const i1 = p.indexOf('PRIORITY P1');
  const i2 = p.indexOf('PRIORITY P2');
  const i3 = p.indexOf('PRIORITY P3');
  assert.ok(i0 > -1 && i1 > i0 && i2 > i1 && i3 > i2, 'P0~P3 순서가 어긋났습니다');
  assert.match(p, /주방/);
  assert.match(p, /무광 화이트 필름/);
  /* 구조 보존을 100% 보장한다는 표현은 프롬프트에도 결과 문구에도 쓰지 않는다. */
  assert.doesNotMatch(p, /100\s*%|완벽/);
  assert.equal(built.version, '1.1.0');
});

test('작업 유형 5종이 모두 있고 엔진 버전 목록에 1.1.0 이 있다', () => {
  for (const k of ['full', 'material', 'recolor', 'object', 'lighting']) assert.ok(isTaskType(k), k);
  assert.equal(taskLabelOf('full'), '전체 공간 실사화');
  assert.ok(engineVersions().some((e) => e.version === '1.1.0'));
});

test('재질 변경을 요청하지 않으면 원본 디자인 유지 지시가 들어간다', () => {
  const p = buildPrompt({ taskType: 'full', fields: { space: '거실' } }).prompt;
  assert.match(p, /keep the original design intent/i);
  const q = buildPrompt({ taskType: 'full', fields: { materials: '원목 마루' } }).prompt;
  assert.doesNotMatch(q, /No material or color change was requested/);
});

test('재작업이면 실패 항목의 보존 지시가 강화된다', () => {
  const p = buildPrompt({ taskType: 'full', fields: {} }, { reinforce: [{ key: 'C', label: '가구 위치와 외곽선', hint: '가구 위치', score: 3 }] }).prompt;
  assert.match(p, /REINFORCEMENT/);
  assert.match(p, /가구 위치와 외곽선/);
  assert.match(p, /previous score 3/);
});

test('검수 — A~I 가 모두 4점 이상이면 통과, 하나라도 낮으면 구조 실패', () => {
  const all5 = { scores: { A: 5, B: 5, C: 5, D: 5, E: 5, F: 5, G: 5, H: 5, I: 5, J: 5, K: 4, L: 4 } };
  const ok = normalizeReview(all5, '1.1.0');
  assert.equal(ok.verdict, 'pass');
  assert.deepEqual(ok.structureFail, []);
  assert.equal(ok.method, 'ai-visual');
  assert.match(ok.disclaimer, /100% 보증하지 않습니다/);

  const lowB = normalizeReview({ scores: Object.assign({}, all5.scores, { B: 3 }) }, '1.1.0');
  assert.equal(lowB.verdict, 'structural_fail');
  assert.deepEqual(lowB.structureFail, ['B']);

  /* J~L 이 낮아도 구조 실패는 아니다(별도 평가). */
  const lowJ = normalizeReview({ scores: Object.assign({}, all5.scores, { J: 1, K: 1, L: 1 }) }, '1.1.0');
  assert.equal(lowJ.verdict, 'pass');
});

test('검수 — 점수가 빠진 항목이 있으면 통과로 덮지 않는다', () => {
  const r = normalizeReview({ scores: { A: 5, B: 5 } }, '1.1.0');
  assert.equal(r.verdict, 'incomplete');
  assert.ok(r.missing.indexOf('C') >= 0);
  /* 평균이 높아도 판정은 바뀌지 않는다. */
  assert.equal(r.average, 5);
});

test('검수 점수는 0~5 로 잘리고, 요청하지 않은 객체 추가·제거를 그대로 남긴다', () => {
  const r = normalizeReview({ scores: { A: 9, B: -2, C: 4 }, added: ['화분'], removed: [] }, '1.1.0');
  assert.equal(r.scores.A, 5);
  assert.equal(r.scores.B, 0);
  assert.deepEqual(r.added, ['화분']);
});

test('비용 — usage 토큰을 단가로 환산하고, usage 가 없으면 null', () => {
  const usd = costFromUsage({ input_tokens: 1000, output_tokens: 4166, input_tokens_details: { text_tokens: 400, image_tokens: 600 } }, '1.1.0');
  const expect = (400 * 5 + 600 * 8 + 4166 * 30) / 1000000;
  assert.ok(Math.abs(usd - expect) < 0.00001, usd + ' vs ' + expect);
  assert.equal(costFromUsage(null, '1.1.0'), null);
  assert.ok(estimateCost('medium', '1536x1024') > 0);
});

test('이미지 시그니처·크기 읽기 — 확장자가 아니라 내용으로 본다', () => {
  const png = pngBytes(1536, 1024);
  assert.equal(sniffImage(png), 'image/png');
  assert.deepEqual(imageSize(png), { width: 1536, height: 1024 });
  const jpg = jpegBytes(800, 600);
  assert.equal(sniffImage(jpg), 'image/jpeg');
  assert.deepEqual(imageSize(jpg), { width: 800, height: 600 });
  assert.equal(sniffImage(Buffer.from('not an image at all')), '');
});

test('검수 프롬프트에 A~L 항목이 모두 들어간다', () => {
  const p = buildReviewPrompt({ taskType: 'full' }, '1.1.0');
  for (const k of ['A.', 'B.', 'C.', 'D.', 'E.', 'F.', 'G.', 'H.', 'I.', 'J.', 'K.', 'L.']) assert.ok(p.indexOf(k) >= 0, k);
});

/* ============================================================ ①-2 화면 코드 정적 점검 */

test('app-samdo.js — SAMDO 객체에 없는 메서드를 부르지 않는다', () => {
  const src = readFileSync(new URL('../public/js/app-samdo.js', import.meta.url), 'utf8');
  /* SAMDO.pollStart() 처럼 객체에 없는 이름을 메서드로 부르면 화면에서 조용히 멈춘다(실제로 한 번 났던 버그). */
  const calls = [...src.matchAll(/SAMDO\.([A-Za-z_][A-Za-z0-9_]*)\s*\(/g)].map((m) => m[1]);
  assert.deepEqual(calls, [], 'SAMDO 의 메서드로 부른 이름: ' + calls.join(', '));
  for (const fn of ['renderSamdoView', 'samdoMenuOn', 'sdPollStart', 'sdPollStop', 'sdRunChain']) {
    assert.match(src, new RegExp('function ' + fn + '\\('), fn + ' 가 없습니다');
  }
});

/* ============================================================ ② 서버 흐름 */

const REVIEW_PASS = { scores: { A: 5, B: 5, C: 5, D: 5, E: 5, F: 5, G: 5, H: 5, I: 5, J: 5, K: 5, L: 5 }, added: [], removed: [], summary: '원본과 같은 구조입니다.' };
const REVIEW_FAIL = { scores: { A: 5, B: 3, C: 4, D: 4, E: 4, F: 4, G: 4, H: 4, I: 4, J: 4, K: 4, L: 4 }, added: ['화분'], removed: [], summary: '창호 위치가 달라졌습니다.' };

const realFetch = globalThis.fetch;
let reviewPayload = REVIEW_PASS;
let failGen = false;
let genCalls = 0;
let reviewCalls = 0;

/* Gemini/OpenAI 자리에만 가짜 응답을 넣는다. 저장소(fake Redis) 요청은 그대로 통과시킨다. */
globalThis.fetch = async function (url, opts) {
  const u = String(url);
  if (u.indexOf('generativelanguage.googleapis.com') >= 0) {
    if (u.indexOf('/models?') >= 0) {
      return new Response(JSON.stringify({ models: [{ name: 'models/gemini-3-test-image', supportedGenerationMethods: ['generateContent'] }] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    const body = JSON.parse(String((opts && opts.body) || '{}'));
    const isReview = !!(body.generationConfig && body.generationConfig.responseMimeType === 'application/json');
    if (isReview) {
      reviewCalls += 1;
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(reviewPayload) }] } }] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    genCalls += 1;
    if (failGen) {
      return new Response(JSON.stringify({ error: { message: 'simulated provider failure', status: 'RESOURCE_EXHAUSTED' } }), { status: 429, headers: { 'Content-Type': 'application/json' } });
    }
    return new Response(JSON.stringify({
      candidates: [{ content: { parts: [{ inlineData: { mimeType: 'image/png', data: pngBytes(1536, 1024).toString('base64') } }] }, finishReason: 'STOP' }],
      usageMetadata: { promptTokenCount: 1000, candidatesTokenCount: 4166 }
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }
  if (u.indexOf('api.openai.com') >= 0) {
    return new Response(JSON.stringify({ error: { message: '이 시험은 OpenAI 를 부르지 않습니다.' } }), { status: 400, headers: { 'Content-Type': 'application/json' } });
  }
  return realFetch(url, opts);
};

test('SAMDO 서버 흐름 (작업 생성 · 실행 · 검수 · 한도 · 권한)', async (t) => {
  const app = await startApp({ env: { EDIT_PIN: '7015', GEMINI_API_KEY: 'test-key', OPENAI_API_KEY: '' } });

  async function call(method, path, opts) {
    const o = opts || {};
    const headers = {};
    if (o.token) headers.Authorization = 'Bearer ' + o.token;
    if (o.body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await realFetch(app.url + path, { method, headers, body: o.body === undefined ? undefined : JSON.stringify(o.body) });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch (e) { json = null; }
    return { status: res.status, body: json, text };
  }

  let token = '';
  let siteId = '';
  try {
    token = (await call('POST', '/api/schedule', { body: { action: 'login', pin: '7015' } })).body.token;
    const made = await call('POST', '/api/schedule', { token, body: { action: 'create-site', site: { name: 'SAMDO검증', start: '2026-12-10', end: '2026-12-20' } } });
    siteId = (made.body.sites || []).filter(function (s) { return s.name === 'SAMDO검증'; })[0].id;

    const upload = async function (w, h) {
      return call('POST', '/api/samdo/upload', { token, body: { data: 'data:image/png;base64,' + pngBytes(w, h).toString('base64'), name: '원본.png' } });
    };

    await t.test('관리자 토큰 없이는 SAMDO API 가 401', async () => {
      for (const [m, p] of [['GET', '/api/samdo/status'], ['GET', '/api/samdo/jobs'], ['POST', '/api/samdo/upload'], ['POST', '/api/samdo/jobs']]) {
        const r = await call(m, p, { body: m === 'GET' ? undefined : {} });
        assert.equal(r.status, 401, m + ' ' + p);
      }
    });

    await t.test('상태 응답에 키 값은 없고 "있는가"만 있다', async () => {
      const r = await call('GET', '/api/samdo/status', { token });
      assert.equal(r.status, 200);
      assert.equal(r.body.ok, true);
      assert.equal(r.body.enabled, true);
      assert.equal(r.body.providers.gemini, true);
      assert.equal(r.body.providers.openai, false);
      assert.ok(!/test-key/.test(r.text), '상태 응답에 키가 들어갔습니다');
      assert.match(r.body.note, /100% 보장하지 않습니다/);
    });

    await t.test('원본 업로드 — 실제 형식이 아니면 거부하고, 맞으면 파일 ID 를 준다', async () => {
      const bad = await call('POST', '/api/samdo/upload', { token, body: { data: 'data:image/png;base64,' + Buffer.from('hello world!!!!').toString('base64') } });
      assert.equal(bad.status, 400);
      assert.equal(bad.body.code, 'SAMDO_BAD_SIGNATURE');
      const ok = await upload(1600, 1200);
      assert.equal(ok.status, 200);
      assert.ok(ok.body.fileId);
      assert.equal(ok.body.width, 1600);
      assert.equal(ok.body.height, 1200);
    });

    await t.test('작업 생성 → 실행 → 검수 → 완료까지 상태가 순서대로 남는다', async () => {
      const up = await upload(1600, 1200);
      const created = await call('POST', '/api/samdo/jobs', {
        token,
        body: { siteId, sourceFileId: up.body.fileId, taskType: 'material', fields: { space: '주방', materials: '무광 화이트' }, idempotencyKey: 'idem-1' }
      });
      assert.equal(created.status, 200);
      assert.equal(created.body.job.status, 'queued');
      assert.equal(created.body.job.taskLabel, '지정 자재·제품 적용');
      const jobId = created.body.job.id;

      const again = await call('POST', '/api/samdo/jobs', { token, body: { siteId, sourceFileId: up.body.fileId, taskType: 'material', idempotencyKey: 'idem-1' } });
      assert.equal(again.body.duplicated, true);
      assert.equal(again.body.job.id, jobId);

      reviewPayload = REVIEW_PASS;
      const run = await call('POST', '/api/samdo/jobs/' + jobId + '/run', { token, body: {} });
      assert.equal(run.status, 200);
      assert.equal(run.body.ok, true);
      assert.equal(run.body.job.status, 'reviewing');
      assert.ok(run.body.job.resultFileId, '결과 파일이 저장되지 않았습니다');
      assert.ok(run.body.job.finalPrompt.indexOf('PRIORITY P0') >= 0, '최종 프롬프트가 저장되지 않았습니다');
      assert.equal(genCalls, 1);

      const rev = await call('POST', '/api/samdo/jobs/' + jobId + '/review', { token, body: {} });
      assert.equal(rev.status, 200);
      assert.equal(rev.body.job.status, 'completed');
      assert.equal(rev.body.review.verdict, 'pass');
      assert.equal(rev.body.review.method, 'ai-visual');

      const got = await call('GET', '/api/samdo/jobs/' + jobId, { token });
      assert.equal(got.body.job.status, 'completed');
      assert.ok(got.body.job.completedAt);

      const fileOk = await call('GET', '/api/samdo/files?id=' + got.body.job.resultFileId + '&job=' + jobId, { token });
      assert.equal(fileOk.status, 200);
      const fileOtherJob = await call('GET', '/api/samdo/files?id=' + got.body.job.resultFileId + '&job=' + jobId + '1', { token });
      assert.equal(fileOtherJob.status, 404);
      const noJob = await call('GET', '/api/samdo/files?id=' + got.body.job.resultFileId, { token });
      assert.equal(noJob.status, 404);

      const list = await call('GET', '/api/samdo/jobs?siteId=' + siteId, { token });
      assert.ok((list.body.items || []).some(function (j) { return j.id === jobId; }));
      const stats = await call('GET', '/api/samdo/stats', { token });
      assert.ok(stats.body.stats.jobs >= 1);
      assert.ok(stats.body.stats.calls >= 1);
    });

    await t.test('구조 검수 실패는 통과로 덮지 않고, 설정대로 1회 자동 재작업을 걸어 둔다', async () => {
      const up = await upload(1200, 900);
      const created = await call('POST', '/api/samdo/jobs', { token, body: { siteId, sourceFileId: up.body.fileId, taskType: 'full' } });
      const jobId = created.body.job.id;
      await call('POST', '/api/samdo/jobs/' + jobId + '/run', { token, body: {} });
      reviewPayload = REVIEW_FAIL;
      const rev = await call('POST', '/api/samdo/jobs/' + jobId + '/review', { token, body: {} });
      assert.equal(rev.body.review.verdict, 'structural_fail');
      assert.deepEqual(rev.body.review.structureFail, ['B']);
      assert.equal(rev.body.autoRetry, true);
      assert.equal(rev.body.job.status, 'queued');
      assert.equal(rev.body.job.retryCount, 1);
      assert.ok(rev.body.job.review, '실패한 검수 결과도 남아 있어야 합니다');
    });

    await t.test('생성 실패는 어느 단계에서 멈췄는지(failedStage) 남긴다', async () => {
      const up = await upload(640, 480);
      const created = await call('POST', '/api/samdo/jobs', { token, body: { siteId, sourceFileId: up.body.fileId, taskType: 'full' } });
      const jobId = created.body.job.id;
      failGen = true;
      const run = await call('POST', '/api/samdo/jobs/' + jobId + '/run', { token, body: {} });
      failGen = false;
      assert.equal(run.body.job.status, 'failed');
      assert.ok(run.body.job.failedStage, '실패 단계가 없습니다');
      assert.equal(run.body.job.resultFileId, '', '실패했는데 결과 파일이 있습니다');
    });

    await t.test('작업 취소는 결과를 완료로 남기지 않는다', async () => {
      const up = await upload(800, 600);
      const created = await call('POST', '/api/samdo/jobs', { token, body: { siteId, sourceFileId: up.body.fileId, taskType: 'lighting' } });
      const jobId = created.body.job.id;
      const cancel = await call('POST', '/api/samdo/jobs/' + jobId + '/cancel', { token, body: {} });
      assert.equal(cancel.body.job.status, 'cancelled');
      const run = await call('POST', '/api/samdo/jobs/' + jobId + '/run', { token, body: {} });
      assert.equal(run.body.ok, false);
      assert.equal(run.body.code, 'SAMDO_ALREADY_DONE');
    });

    await t.test('모듈을 끄면 작업 생성이 403, 설정 조회는 열린다', async () => {
      const off = await call('POST', '/api/samdo/config', { token, body: { enabled: false } });
      assert.equal(off.body.config.enabled, false);
      const blocked = await call('POST', '/api/samdo/jobs', { token, body: { siteId, taskType: 'full' } });
      assert.equal(blocked.status, 403);
      assert.equal(blocked.body.code, 'SAMDO_DISABLED');
      const cfg = await call('GET', '/api/samdo/config', { token });
      assert.equal(cfg.status, 200);
      await call('POST', '/api/samdo/config', { token, body: { enabled: true } });
    });

    await t.test('일반 현장 데이터·파일과 섞이지 않는다 (SAMDO 키는 hhauz:samdo:*)', async () => {
      const keys = Array.from(app.redis.store.keys());
      assert.ok(keys.some(function (k) { return k.indexOf('hhauz:samdo:job:') === 0; }));
      assert.ok(keys.some(function (k) { return k.indexOf('hhauz:f:samdo:') === 0; }));
      assert.ok(!keys.some(function (k) { return k.indexOf('hhauz:f:photo:') === 0 && k.indexOf('samdo') >= 0; }));
    });
  } finally {
    globalThis.fetch = realFetch;
    await app.close();
  }
});
