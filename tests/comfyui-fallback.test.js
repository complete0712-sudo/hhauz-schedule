// v40.79 — ComfyUI 가 꺼져 있을 때의 대체 엔진(OpenAI) 시험.
//   OPENAI_API_KEY 가 있는 상태를 따로 띄워야 해서 파일을 나눴다
//   (한 파일에서 앱을 여러 번 띄우면 fake Redis 연결이 엇갈린다 — tests/comfyui.test.js 주석 참고).
import test from 'node:test';
import assert from 'node:assert/strict';
import { startApp } from './helpers/app-server.mjs';
import { startMockComfy, makePng } from './helpers/mock-comfyui.mjs';

const realFetch = globalThis.fetch;
const PNG_B64 = makePng(640, 480).toString('base64');

test('ComfyUI 가 꺼져 있고 대체 엔진이 있으면 그쪽으로 이어서 만든다', async () => {
  /* ComfyUI 는 꺼진 주소, OpenAI 자리만 가짜 응답. */
  globalThis.fetch = async function (url, opts) {
    const u = String(url);
    if (u.indexOf('api.openai.com') >= 0) {
      return new Response(JSON.stringify({
        data: [{ b64_json: PNG_B64, mime_type: 'image/png' }],
        usage: { input_tokens: 800, output_tokens: 4000, input_tokens_details: { text_tokens: 800, image_tokens: 0 } }
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    return realFetch(url, opts);
  };

  const dead = await startMockComfy();
  const deadUrl = dead.url;
  await dead.close();

  const app = await startApp({ env: { EDIT_PIN: '7015', OPENAI_API_KEY: 'test-key' } });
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

  try {
    const token = (await call('POST', '/api/schedule', { body: { action: 'login', pin: '7015' } })).body.token;
    const made = await call('POST', '/api/schedule', { token, body: { action: 'create-site', site: { name: '대체엔진검증', start: '2026-12-10', end: '2026-12-20' } } });
    const siteId = ((made.body && made.body.sites) || []).filter((s) => s.name === '대체엔진검증')[0].id;

    const saved = await call('POST', '/api/samdo/config', { token, body: { comfyuiUrl: deadUrl, imageProvider: 'comfyui', enabled: true } });
    assert.equal(saved.body.config.imageProvider, 'comfyui');

    const up = await call('POST', '/api/samdo/upload', { token, body: { data: 'data:image/png;base64,' + PNG_B64, name: '원본.png' } });
    const created = await call('POST', '/api/samdo/jobs', {
      token,
      body: { siteId, sourceFileId: up.body.fileId, taskType: 'full', quality: 'medium' }
    });
    const jobId = created.body.job.id;

    const run = await call('POST', '/api/samdo/jobs/' + jobId + '/run', { token, body: {} });
    assert.equal(run.body.ok, true, '대체 엔진으로 계속 가야 합니다');
    assert.notEqual(run.body.next, 'comfy_poll');
    assert.equal(run.body.job.attempts.length, 2);
    assert.equal(run.body.job.attempts[0].provider, 'comfyui');
    assert.equal(run.body.job.attempts[0].ok, false);
    assert.equal(run.body.job.attempts[1].provider, 'openai');
    assert.equal(run.body.job.attempts[1].fallbackFrom, 'comfyui');
    assert.ok(run.body.job.resultFileId, '대체 엔진 결과가 저장된다');
    assert.equal(run.body.job.status, 'reviewing');

    /* 대체 엔진으로 만들었으면 이후 폴링(/comfy_status)은 이 작업에 쓰이지 않는다. */
    const poll = await call('POST', '/api/samdo/comfy_status', { token, body: { jobId } });
    assert.equal(poll.body.ok, false);
    assert.equal(poll.body.code, 'COMFY_NO_PROMPT');
  } finally {
    globalThis.fetch = realFetch;
    await app.close();
  }
});
