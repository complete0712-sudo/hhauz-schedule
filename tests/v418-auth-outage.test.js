// v41.8 — 저장소(Redis) 장애 중 새로 켜진 서버의 인증 처리.
//   예전: 서명키를 못 읽으면 이 서버만의 임의 키를 만들어 계속 써서 모든 기기가 로그아웃된 것처럼 됐고,
//         토큰 세대를 못 읽으면 0 으로 보아 '전체 기기 로그아웃'된 옛 토큰을 받아 줬다.
//   지금: 못 읽은 동안은 로그인·토큰을 받지 않고(안전 쪽), 복구되면 원래 키·세대로 돌아온다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createFakeRedis } from './helpers/fake-redis.mjs';

const redis = await createFakeRedis();
process.env.KV_REST_API_URL = redis.url;
process.env.KV_REST_API_TOKEN = 't';
delete process.env.UPSTASH_REDIS_REST_URL;
test.after(() => redis.close());

test('저장소 장애 중 새로 켜진 서버 — 임의 서명키를 만들지 않고, 복구되면 원래 키로 돌아온다', async () => {
  delete process.env.EDIT_SECRET;
  try {
    const warm = await import('../lib/auth.js?warm-secret');
    await warm.prepareAuth();
    const token = warm.issueAdminToken();
    assert.ok(warm.verifyAdminToken(token));
    Object.assign(redis.fault, { down: true });
    const cold = await import('../lib/auth.js?cold-secret');
    await cold.prepareAuth();
    assert.equal(cold.authReady(), false, '장애 중에는 로그인 준비가 안 된 것으로 본다');
    assert.equal(cold.issueAdminToken(), '', '장애 중 임의 키로 토큰을 만들지 않는다');
    delete redis.fault.down;
    await cold.prepareAuth();
    assert.equal(cold.authReady(), true);
    assert.ok(cold.verifyAdminToken(token), '복구 뒤에는 기존 기기 토큰이 그대로 통한다(로그아웃되지 않음)');
  } finally { delete redis.fault.down; }
});

test('저장소 장애 중 새로 켜진 서버 — 전체 기기 로그아웃된 옛 토큰을 받지 않는다', async () => {
  process.env.EDIT_SECRET = 'stability-secret';
  try {
    const warm = await import('../lib/auth.js?warm-epoch');
    await warm.prepareAuth();
    const oldToken = warm.issueAdminToken();
    await warm.rotateTokenEpoch();
    assert.equal(warm.verifyAdminToken(oldToken), false, '로그아웃된 토큰');
    Object.assign(redis.fault, { down: true });
    const cold = await import('../lib/auth.js?cold-epoch');
    await cold.prepareAuth();
    assert.equal(cold.verifyAdminToken(oldToken), false, '세대를 못 읽은 서버가 옛 토큰을 받아 주면 안 됩니다');
    delete redis.fault.down;
    await cold.prepareAuth();
    assert.equal(cold.verifyAdminToken(oldToken), false);
    assert.ok(cold.verifyAdminToken(warm.issueAdminToken()), '새 세대 토큰은 통과');
  } finally { delete process.env.EDIT_SECRET; delete redis.fault.down; }
});
