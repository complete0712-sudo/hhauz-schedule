// v39.88 — 전체 로그인 잠금 · PIN 강도 표시. 저장소(Redis) 없이 메모리 카운터로 검사한다.
process.env.EDIT_SECRET = 'unit-test-secret';
delete process.env.KV_REST_API_URL;
delete process.env.UPSTASH_REDIS_REST_URL;

import test from 'node:test';
import assert from 'node:assert/strict';
const auth = await import('../lib/auth.js');
await auth.prepareAuth();

test('전체 잠금: IP를 바꿔도 15분에 GLOBAL_SHORT_MAX 번 틀리면 모두 잠긴다', async () => {
  auth._resetMemoryCounters();
  for (let i = 0; i < auth.GLOBAL_SHORT_MAX; i++) {
    /* 매번 다른 IP — IP당 잠금에는 한 번도 걸리지 않는다 */
    await auth.noteLoginFailure('10.0.' + Math.floor(i / 250) + '.' + (i % 250));
  }
  const fresh = await auth.loginLock('192.0.2.99');
  assert.equal(fresh.blocked, true);
  assert.equal(fresh.scope, 'global');
  assert.ok(fresh.retryAfter > 0 && fresh.retryAfter <= auth.GLOBAL_SHORT_S);
});

test('전체 잠금: 성공한 IP 카운터를 지워도 전체 잠금은 남는다', async () => {
  auth._resetMemoryCounters();
  for (let i = 0; i < auth.GLOBAL_SHORT_MAX; i++) await auth.noteLoginFailure('10.1.0.' + i);
  await auth.clearLoginFailures('10.1.0.1');
  assert.equal((await auth.loginLock('10.1.0.1')).blocked, true);
});

test('전체 잠금: 기준 미만이면 다른 IP는 열려 있다', async () => {
  auth._resetMemoryCounters();
  for (let i = 0; i < auth.GLOBAL_SHORT_MAX - 1; i++) await auth.noteLoginFailure('10.2.0.' + i);
  const r = await auth.loginLock('192.0.2.50');
  assert.equal(r.blocked, false);
});

test('PIN 강도: 6자리 미만은 weak, 6자리 이상은 아님', () => {
  const prev = process.env.EDIT_PIN;
  try {
    process.env.EDIT_PIN = '1234';
    assert.equal(auth.pinConfig().weak, true);
    process.env.EDIT_PIN = '482913';
    assert.equal(auth.pinConfig().weak, false);
    delete process.env.EDIT_PIN;
    assert.equal(auth.pinConfig().configured, false);
    assert.equal(auth.pinConfig().weak, false);
  } finally {
    if (prev === undefined) delete process.env.EDIT_PIN; else process.env.EDIT_PIN = prev;
  }
});
