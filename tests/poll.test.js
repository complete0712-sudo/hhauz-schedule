// v39.89 폴링 절감 — `?since=<rev>` 가벼운 확인을 가짜 Redis 위에서 실제 핸들러로 검증한다.
// 서버가 rev 를 그대로 보면 문서 청크를 읽지 않고 헤더 GET 1번만 쓰는지까지 센다.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp } from './helpers/app-server.mjs';

const app = await startApp({ env: { EDIT_PIN: '482913' } });

async function call(method, path, { token, body } = {}) {
  const h = { Accept: 'application/json' };
  if (token) h.Authorization = 'Bearer ' + token;
  if (body !== undefined) h['Content-Type'] = 'application/json';
  const res = await fetch(app.url + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch (e) { json = null; }
  return { status: res.status, body: json, text };
}

let token = '';
let rev = 0;
let site = null;

const login = await call('POST', '/api/schedule', { body: { action: 'login', pin: '482913' } });
assert.equal(login.status, 200, login.text);
token = login.body.token;
const made = await call('POST', '/api/schedule', { token, body: { action: 'create-site', token, site: { name: '폴링 검증 아파트', start: '2026-12-01', end: '2027-01-31' } } });
assert.equal(made.status, 200, made.text);
{
  const full = await call('GET', '/api/schedule', { token });
  assert.equal(full.status, 200);
  rev = full.body.rev;
  site = full.body.sites.find((s) => s.name === '폴링 검증 아파트');
  assert.ok(rev > 0 && site && site.partnerKey && site.clientKey, '준비: rev·현장·시공자 키');
}

/* 요청 하나가 상태 문서(hhauz:state…)를 몇 번 읽었는지 */
function stateReads(fromIdx) {
  return app.redis.log.slice(fromIdx).filter(([op, k]) => op === 'GET' && String(k).startsWith('hhauz:state'));
}

after(() => app.close());

test('since 가 현재 rev 와 같으면 unchanged — 상태 문서는 헤더 1번만 읽는다', async () => {
  const fullStart = app.redis.log.length;
  await call('GET', '/api/schedule');
  const fullReads = stateReads(fullStart).length;

  const liteStart = app.redis.log.length;
  const r = await call('GET', '/api/schedule?since=' + rev);
  assert.equal(r.status, 200);
  assert.deepEqual({ ok: r.body.ok, unchanged: r.body.unchanged, rev: r.body.rev }, { ok: true, unchanged: true, rev });
  assert.equal(r.body.sites, undefined, 'unchanged 응답에는 현장 내용이 없다');
  const liteReads = stateReads(liteStart);
  assert.equal(liteReads.length, 1, '헤더 한 번만');
  assert.equal(liteReads[0][1], 'hhauz:state');
  assert.ok(fullReads > liteReads.length, `전체 읽기(${fullReads}) > 가벼운 확인(${liteReads.length})`);
});

test('since 가 옛 rev·이상한 값이면 평소처럼 전체를 준다', async () => {
  for (const since of [String(rev - 1), String(rev + 5), '0', '-3', 'abc']) {
    const r = await call('GET', '/api/schedule?since=' + encodeURIComponent(since));
    assert.equal(r.status, 200, since);
    assert.notEqual(r.body.unchanged, true, since);
    assert.ok(Array.isArray(r.body.sites), since);
  }
  const plain = await call('GET', '/api/schedule');
  assert.equal(plain.status, 200);
  assert.ok(Array.isArray(plain.body.sites));
});

test('관리자: editor 플래그가 토큰 유효 여부를 알려 준다', async () => {
  const ok = await call('GET', '/api/schedule?since=' + rev, { token });
  assert.equal(ok.body.unchanged, true);
  assert.equal(ok.body.editor, true);
  const bad = await call('GET', '/api/schedule?since=' + rev, { token: 'v2.0.1.forged' });
  assert.equal(bad.body.unchanged, true);
  assert.equal(bad.body.editor, false);
});

test('저장하면 rev 가 올라 가벼운 확인이 바로 "바뀜"으로 바뀐다', async () => {
  const before = await call('GET', '/api/schedule?since=' + rev);
  assert.equal(before.body.unchanged, true);
  const saved = await call('POST', '/api/schedule', {
    token,
    body: { action: 'set-target-margin', token, siteId: site.id, targetMargin: 22 }
  });
  assert.equal(saved.status, 200, saved.text);
  const after = await call('GET', '/api/schedule?since=' + rev);
  assert.notEqual(after.body.unchanged, true);
  assert.ok(after.body.rev > rev);
  rev = after.body.rev;
});

test('시공자 링크: since 지원 · 키가 틀리면 여전히 403', async () => {
  const q = '/api/schedule?partner=1&site=' + encodeURIComponent(site.id) + '&k=' + encodeURIComponent(site.partnerKey);
  const full = await call('GET', q);
  assert.equal(full.status, 200);
  assert.equal(full.body.sites.length, 1);
  const lite = await call('GET', q + '&since=' + full.body.rev);
  assert.equal(lite.body.unchanged, true);
  const wrong = await call('GET', '/api/schedule?partner=1&site=' + encodeURIComponent(site.id) + '&k=' + 'x'.repeat(24));
  assert.equal(wrong.status, 403);
});

test('고객 링크(?c=): since 지원 · 없는 키는 여전히 404', async () => {
  const full = await call('GET', '/api/schedule?c=' + encodeURIComponent(site.clientKey));
  assert.equal(full.status, 200);
  assert.equal(full.body.sites.length, 1);
  const lite = await call('GET', '/api/schedule?c=' + encodeURIComponent(site.clientKey) + '&since=' + full.body.rev);
  assert.equal(lite.body.unchanged, true);
  const missing = await call('GET', '/api/schedule?c=' + 'nope'.repeat(6));
  assert.equal(missing.status, 404);
});
