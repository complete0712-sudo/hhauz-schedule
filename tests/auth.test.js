// 토큰 발급·검증·로그인 잠금 — 저장소(Redis) 없이도 동작해야 한다(서명키는 환경변수).
process.env.EDIT_SECRET = 'unit-test-secret';
delete process.env.EDIT_PIN;
delete process.env.KV_REST_API_URL;
delete process.env.UPSTASH_REDIS_REST_URL;

import test from 'node:test';
import assert from 'node:assert/strict';
const auth = await import('../lib/auth.js');

await auth.prepareAuth();

test('서명키가 준비되면 authReady', () => {
  assert.equal(auth.authReady(), true);
});

test('관리자 토큰: 발급 → 검증 통과', () => {
  const t = auth.issueAdminToken();
  assert.match(t, /^v2\.\d+\.\d+\./);
  assert.equal(auth.verifyAdminToken(t), true);
});

test('관리자 토큰: 서명·본문 변조는 거부', () => {
  const t = auth.issueAdminToken();
  const p = t.split('.');
  const badSig = [p[0], p[1], p[2], p[3].slice(0, -2) + (p[3].endsWith('aa') ? 'bb' : 'aa')].join('.');
  assert.equal(auth.verifyAdminToken(badSig), false);
  const badEpoch = [p[0], String(Number(p[1]) + 1), p[2], p[3]].join('.');
  assert.equal(auth.verifyAdminToken(badEpoch), false);
  const farFuture = [p[0], p[1], String(Date.now() + 365 * 86400000), p[3]].join('.');
  assert.equal(auth.verifyAdminToken(farFuture), false);
});

test('관리자 토큰: 형식이 이상하면 거부', () => {
  for (const bad of ['', 'abc', null, undefined, 123, 'v2.0.1.x', 'v1.0.9999999999999.x', 'x'.repeat(300)]) {
    assert.equal(auth.verifyAdminToken(bad), false, String(bad));
  }
});

test('관리자 토큰: 만료되면 거부', () => {
  const realNow = Date.now;
  try {
    const t = auth.issueAdminToken();
    Date.now = () => realNow() + auth.ADMIN_TTL_MS + 60 * 1000;
    assert.equal(auth.verifyAdminToken(t), false);
  } finally {
    Date.now = realNow;
  }
});

test('현장 토큰: 다른 현장에는 쓸 수 없다', () => {
  const t = auth.issueSiteToken('site_a');
  assert.equal(auth.verifySiteToken(t, 'site_a'), true);
  assert.equal(auth.verifySiteToken(t, 'site_b'), false);
});

test('현장 토큰: 관리자 토큰과 서로 대체되지 않는다', () => {
  assert.equal(auth.verifyAdminToken(auth.issueSiteToken('site_a')), false);
  assert.equal(auth.verifySiteToken(auth.issueAdminToken(), 'site_a'), false);
});

test('safeEqual: 길이가 달라도 예외 없이 false', () => {
  assert.equal(auth.safeEqual('abc', 'abc'), true);
  assert.equal(auth.safeEqual('abc', 'abd'), false);
  assert.equal(auth.safeEqual('abc', 'abcd'), false);
});

test('로그인 잠금: LOGIN_MAX 번 틀리면 잠기고, 성공하면 풀린다', async () => {
  const ip = '203.0.113.7';
  assert.equal((await auth.loginLock(ip)).blocked, false);
  for (let i = 0; i < auth.LOGIN_MAX; i++) await auth.noteLoginFailure(ip);
  const locked = await auth.loginLock(ip);
  assert.equal(locked.blocked, true);
  assert.ok(locked.retryAfter > 0 && locked.retryAfter <= auth.LOGIN_WINDOW_S);
  await auth.clearLoginFailures(ip);
  assert.equal((await auth.loginLock(ip)).blocked, false);
});

test('로그인 잠금: IP별로 따로 센다', async () => {
  for (let i = 0; i < auth.LOGIN_MAX; i++) await auth.noteLoginFailure('198.51.100.1');
  assert.equal((await auth.loginLock('198.51.100.1')).blocked, true);
  assert.equal((await auth.loginLock('198.51.100.2')).blocked, false);
});
