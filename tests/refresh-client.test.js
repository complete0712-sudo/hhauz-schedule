// 화면의 자동 새로고침 판단(refreshNow)을 app-core.js 에서 그대로 떼어 와 흉내 낸 의존성으로 돌린다.
// 확인: 평소엔 since 로 가볍게 묻고, 3분마다 한 번 전체, 수동은 항상 전체, 토큰 불일치면 전체.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Script, createContext } from 'node:vm';

const SRC = readFileSync(new URL('../public/js/app-core.js', import.meta.url), 'utf8');

function extractFunction(src, name) {
  const start = src.indexOf('function ' + name + '(');
  assert.ok(start >= 0, name + ' 를 찾지 못했습니다');
  let depth = 0;
  for (let i = src.indexOf('{', start); i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}' && --depth === 0) return src.slice(start, i + 1);
  }
  throw new Error('괄호가 맞지 않습니다');
}

const FULL_MS = Number(SRC.match(/var FULL_REFRESH_MS = ([^;]+);/)[1].split('*').reduce((a, b) => a * Number(b.trim()), 1));

function harness(serverRev, opts = {}) {
  const calls = [];
  let now = 1_000_000;
  const ctx = {
    state: { saving: 0, loaded: true, rev: serverRev, fullAt: now, token: opts.token || null, canEdit: !!opts.token },
    FULL_REFRESH_MS: FULL_MS,
    refreshTimer: null,
    isUserEditing: () => false,
    toast: () => {},
    render: () => { ctx.renders++; },
    renders: 0,
    applyServerState(body) { ctx.state.rev = body.rev; ctx.state.fullAt = ctx.Date.now(); return true; },
    async fetchState(since) {
      calls.push(Number(since) || 0);
      const rev = ctx.server.rev;
      if (since && Number(since) === rev) return { ok: true, unchanged: true, rev, editor: ctx.server.editor };
      return { ok: true, rev, sites: [] };
    },
    server: { rev: serverRev, editor: !!opts.token },
    Promise,
    setTimeout: (fn) => { fn(); return 1; },
    clearTimeout: () => {},
    Date: { now: () => now },
    Number
  };
  createContext(ctx);
  new Script(extractFunction(SRC, 'refreshNow') + '; this.refreshNow = refreshNow;').runInContext(ctx);
  return { ctx, calls, advance: (ms) => { now += ms; } };
}

test('자동 새로고침: 바뀐 게 없으면 since 로만 묻고 다시 그리지 않는다', async () => {
  const h = harness(7);
  for (let i = 0; i < 5; i++) { h.advance(20000); await h.ctx.refreshNow(false); }
  assert.deepEqual(h.calls, [7, 7, 7, 7, 7]);
  assert.equal(h.ctx.renders, 0);
});

test('3분이 지나면 한 번 전체를 받고, 그 뒤엔 다시 가볍게 묻는다', async () => {
  const h = harness(7);
  h.advance(FULL_MS + 1);
  await h.ctx.refreshNow(false);
  h.advance(20000);
  await h.ctx.refreshNow(false);
  h.advance(20000);
  await h.ctx.refreshNow(false);
  assert.deepEqual(h.calls, [0, 7, 7]);
});

test('서버 rev 가 오르면 전체를 받아 화면을 다시 그린다', async () => {
  const h = harness(7);
  h.ctx.server.rev = 8;
  h.advance(20000);
  await h.ctx.refreshNow(false);
  assert.deepEqual(h.calls, [7]);           /* since=7 에 서버가 전체(rev 8)로 답했다 */
  assert.equal(h.ctx.state.rev, 8);
  assert.equal(h.ctx.renders, 1);
});

test('수동·강제 새로고침은 항상 전체', async () => {
  const h = harness(7);
  await h.ctx.refreshNow(true);
  await h.ctx.refreshNow(false, true);
  assert.deepEqual(h.calls, [0, 0]);
});

test('관리자 토큰이 서버에서 무효(editor=false)면 전체를 다시 받는다', async () => {
  const h = harness(7, { token: 'tok' });
  h.ctx.server.editor = false;
  h.advance(20000);
  await h.ctx.refreshNow(false);
  assert.deepEqual(h.calls, [7, 0]);
});
