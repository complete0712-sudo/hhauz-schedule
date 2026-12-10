// v40.88 — 서버 흐름: 브라우저가 보낸 기존 조명 추정·원본 톤 표본이
// 작업에 저장되고, ComfyUI 제출 때 렌더 값(색온도·밝기)과 결과 메모로 남는지.
// ※ 이 파일은 scene.js 를 import 하지 않는다 — scene → providers → store.js 가
//   모듈 로드 시점에 저장소 주소를 얼려 버려서, startApp 보다 먼저 불리면 저장소가 깨진다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startApp } from './helpers/app-server.mjs';
import { startMockComfy, makePng } from './helpers/mock-comfyui.mjs';

/* ============================================================ 추정값이 작업 끝까지 흐르는지(서버) */

test('서버 — 브라우저가 보낸 조명 추정·톤이 렌더 값과 메모로 남는다', async (t) => {
  const comfy = await startMockComfy({ sam: true });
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
    const made = await call('POST', '/api/schedule', { token, body: { action: 'create-site', site: { name: 'v4088검증', start: '2026-12-10', end: '2026-12-20' } } });
    const siteId = ((made.body && made.body.sites) || []).filter((s) => s.name === 'v4088검증')[0].id;
    await call('POST', '/api/samdo/config', { token, body: { comfyuiUrl: comfy.url, imageProvider: 'comfyui' } });

    const png = makePng(768, 512).toString('base64');
    const up = await call('POST', '/api/samdo/upload', { token, body: { data: 'data:image/png;base64,' + png, name: '원본.png' } });
    assert.equal(up.body.ok, true, JSON.stringify(up.body));
    const created = await call('POST', '/api/samdo/jobs', {
      token,
      body: {
        siteId, sourceFileId: up.body.fileId, taskType: 'full',
        fields: { space: '욕실' }, quality: 'medium',
        lightEstimate: { kelvin: 2900, direction: 'left' },
        toneSample: { meanLuma: 0.3, contrast: 0.2, kelvin: 2900 }
      }
    });
    assert.equal(created.body.ok, true, JSON.stringify(created.body));
    assert.deepEqual(created.body.job.lightEstimate, { kelvin: 2900, direction: 'left' });
    const run = await call('POST', '/api/samdo/jobs/' + created.body.job.id + '/run', { token, body: {} });
    assert.equal(run.body.ok, true, JSON.stringify(run.body));
    const c = run.body.job.comfy;
    assert.ok(c, 'comfy 기록이 있어야 한다');
    /* 색온도: 기본 3500 → 추정 2900 으로. 톤 색온도는 추정과 같아 추가 이동 없음.
       밝기: 어두운 원본(평균 0.3) → 보정 상한 1.18 */
    assert.equal(c.lightTempK, 2900);
    assert.equal(c.lightBrightness, 1.18);
    assert.match(c.lightNote, /기존 조명 추정 2900K/);
    assert.match(c.toneNote, /원본 톤 맞춤/);
    assert.equal(c.maskSource, 'sam', 'SAM 노드가 있는 PC 에서는 SAM 마스크');
  } finally {
    await app.close();
    await comfy.close();
  }
});
