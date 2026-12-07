// 저장 확정(CAS) — v39.88. 가짜 Upstash REST 로 실제 lib/store.js 를 돌린다.
//
// 지키려는 것
//   ① 저장소가 EVAL(원자 교체)을 거부하면 저장을 멈추고 오류를 올린다 — GET→SET 으로 대신하지 않는다.
//   ② 교체 응답만 유실된 경우(실제로는 반영)는 성공으로 처리하고, 그 데이터를 지우지 않는다.
//   ③ 충돌은 오류가 아니라 { ok:false, conflict:true } 로 돌려준다.
//   ④ 저장이 실패해도 기존 값은 바이트 그대로 남는다.

import test from 'node:test';
import assert from 'node:assert/strict';
import { createFakeRedis } from './helpers/fake-redis.mjs';

process.env.EDIT_SECRET = 'unit-test-secret';
delete process.env.EDIT_PIN;

const redis = await createFakeRedis();
process.env.KV_REST_API_URL = redis.url;
process.env.KV_REST_API_TOKEN = 'fake-token';

const store = await import('../lib/store.js');

const docText = (name) => JSON.stringify({ version: 1, rev: 1, sites: [{ id: 'site_a', name, tasks: [] }] });

test('처음 쓰기 → 읽기 왕복', async () => {
  const r = await store.writeState(docText('처음'));
  assert.equal(r.ok, true);
  const snap = await store.readStateSnapshot();
  assert.equal(JSON.parse(snap.text).sites[0].name, '처음');
  assert.ok(snap.head);
});

test('EVAL 을 거부하는 저장소 — 저장을 멈추고 오류를 올린다(비원자 대체 없음)', async () => {
  const before = redis.get(store.STATE_KEY);
  const beforeText = await store.readState();
  const snap = await store.readStateSnapshot();
  const genBefore = redis.keys().filter((k) => /:g[^:]+:c\d+$/.test(k)).sort();
  redis.fault.eval = 'error';
  let err = null;
  try {
    /* 헤더를 알고 있는 저장(CAS 경로) — 이때만 EVAL 을 쓴다. */
    await store.writeState(docText('EVAL실패'), { expectedHead: snap.head, rev: 9 });
  } catch (e) {
    err = e;
  }
  redis.fault.eval = '';
  assert.ok(err, '저장이 실패해야 합니다');
  assert.equal(err.code, 'STORAGE_WRITE_FAILED');
  /* 기존 값·헤더가 바이트 그대로 */
  assert.equal(redis.get(store.STATE_KEY), before);
  assert.equal(await store.readState(), beforeText);
  /* 방금 쓴 세대 청크가 남지 않는다(실패 전에 있던 세대 청크와 같아야 한다) */
  const genAfter = redis.keys().filter((k) => /:g[^:]+:c\d+$/.test(k)).sort();
  assert.deepEqual(genAfter, genBefore);
});

test('교체 응답만 유실(실제로는 반영) — 성공으로 처리하고 데이터도 온전', async () => {
  const snap = await store.readStateSnapshot();
  redis.fault.eval = 'apply500';
  const r = await store.writeState(docText('응답유실'), { expectedHead: snap.head });
  redis.fault.eval = '';
  assert.equal(r.ok, true);
  const after = await store.readStateSnapshot();
  assert.equal(JSON.parse(after.text).sites[0].name, '응답유실');
});

test('이전 헤더로 저장하면 충돌(오류 아님) — 다른 사람 저장을 덮어쓰지 않는다', async () => {
  const old = await store.readStateSnapshot();
  const first = await store.writeState(docText('먼저 저장'), { expectedHead: old.head });
  assert.equal(first.ok, true);
  const second = await store.writeState(docText('나중 저장'), { expectedHead: old.head });
  assert.equal(second.ok, false);
  assert.equal(second.conflict, true);
  const snap = await store.readStateSnapshot();
  assert.equal(JSON.parse(snap.text).sites[0].name, '먼저 저장');
});

test('같은 헤더로 두 번 쓰면 두 번째는 충돌 — 헤더는 값이 바뀌면 달라진다', async () => {
  const snap = await store.readStateSnapshot();
  const r = await store.writeState(docText('같은 내용'), { expectedHead: snap.head });
  assert.equal(r.ok, true);
  const again = await store.writeState(docText('같은 내용'), { expectedHead: snap.head });
  assert.equal(again.ok, false);
});

test('작은 키 CAS(compareAndSetKey) — 읽은 원문 그대로일 때만 바뀐다', async () => {
  await store.writeKey('hhauz:test:key', 'A');
  const ok = await store.compareAndSetKey('hhauz:test:key', 'A', 'B');
  assert.equal(ok.ok, true);
  assert.equal(await store.readKey('hhauz:test:key'), 'B');
  const stale = await store.compareAndSetKey('hhauz:test:key', 'A', 'C');
  assert.equal(stale.ok, false);
  assert.equal(await store.readKey('hhauz:test:key'), 'B');
  /* 없던 키는 expected null 로 만든다 */
  const created = await store.compareAndSetKey('hhauz:test:new', null, 'X');
  assert.equal(created.ok, true);
  assert.equal(await store.readKey('hhauz:test:new'), 'X');
});

test('여러 키 존재 확인(existingKeys) — 백업 검증용', async () => {
  await store.writeKey('hhauz:test:e1', '1');
  const found = await store.existingKeys(['hhauz:test:e1', 'hhauz:test:none']);
  assert.equal(found.has('hhauz:test:e1'), true);
  assert.equal(found.has('hhauz:test:none'), false);
});

test('저장소 전체 장애 — 읽기·쓰기 모두 오류', async () => {
  redis.fault.down = true;
  await assert.rejects(() => store.writeState(docText('장애')));
  redis.fault.down = false;
  const snap = await store.readStateSnapshot();
  assert.ok(snap.text);
});

test.after(async () => {
  await redis.close();
});
