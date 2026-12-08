// v40.05 — 홈 타일 끌어 옮기기 · 공정 날짜순 자동 정렬 · 글씨 쓰는 칸
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(ROOT, p), 'utf8');
const render = read('public/js/app-render.js');
const actions = read('public/js/app-actions.js');
const core = read('public/js/app-core.js');
const css = read('public/css/app.css');

function fnSource(src, name) {
  const at = src.indexOf('function ' + name + '(');
  assert.ok(at >= 0, name + ' 함수가 없다');
  let i = src.indexOf('{', at), depth = 0;
  for (; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}' && --depth === 0) break;
  }
  return src.slice(at, i + 1);
}

test('손가락으로 끌 때 타일 안쪽(아이콘·글자)을 눌렀어도 손가락 아래 타일을 찾는다', () => {
  const f = fnSource(render, 'orderDragMoveTo');
  assert.match(f, /orderDrag\.el\.contains\(target\)/);
  assert.match(f, /elementFromPoint/);
  assert.match(f, /sameRow/);
});

test('끌기를 끝내면 떠 있던 카드(고스트)를 지운다', () => {
  assert.match(fnSource(render, 'orderGhostDone'), /function orderGhostDone\(drag\)\{\s*var d = drag \|\| orderDrag;/);
  assert.match(fnSource(render, 'orderDragFinish'), /orderGhostDone\(d\)/);
  assert.match(fnSource(render, 'orderDragCancel'), /orderGhostDone\(d\)/);
});

function datesChanged(cur, next) {
  const fn = new Function('loadTasks', fnSource(actions, 'tasksDatesChanged') + '; return tasksDatesChanged;')(() => cur);
  return fn('s1', next);
}

test('날짜가 바뀌거나 새 공정이 생길 때만 날짜순으로 다시 세운다', () => {
  const cur = [{ id: 'a', start: '2026-12-01', end: '2026-12-02' }, { id: 'b', start: '2026-12-03', end: '2026-12-04' }];
  assert.equal(datesChanged(cur, cur.map((t) => ({ ...t, memo: 'x' }))), false); // 메모만
  assert.equal(datesChanged(cur, [cur[1], cur[0]]), false); // 손으로 옮긴 순서
  assert.equal(datesChanged(cur, [{ ...cur[0], start: '2026-12-10' }, cur[1]]), true);
  assert.equal(datesChanged(cur, cur.concat([{ id: 'c', start: '2026-11-30' }])), true);
});

test('공정 저장은 한곳(mutate)에서 날짜순 정렬, ▲▼·끌어 놓기는 keepOrder', () => {
  const m = fnSource(actions, 'mutate');
  assert.match(m, /tasksDatesChanged\(payload\.siteId, payload\.tasks\)/);
  assert.match(m, /sortTasksByDate\(payload\.tasks\)/);
  assert.match(m, /delete payload\.keepOrder/);
  for (const fn of ['moveTask', 'moveTaskQuick', 'dropTaskAt']) assert.match(fnSource(actions, fn), /keepOrder: true/, fn);
  const sort = new Function(fnSource(core, 'sortTasksByDate') + '; return sortTasksByDate;')();
  assert.deepEqual(sort([{ id: 'x' }, { id: 'b', start: '2026-12-05' }, { id: 'a', start: '2026-12-01' }]).map((t) => t.id), ['a', 'b', 'x']);
});

test('글씨 쓰는 칸: 흰 바탕 · 또렷한 테두리 · 46px · 16px(아이폰 확대 방지) · 누르면 진한 테두리', () => {
  const at = css.indexOf('v40.05 — 글씨 쓰는 칸');
  assert.ok(at > 0);
  const block = css.slice(at, css.indexOf('/* ==== v40.03 가독성', at));
  assert.match(block, /background-color:#FFFFFF;border:1\.5px solid #[0-9A-F]{6}/);
  assert.match(block, /font-size:16px/);
  assert.match(block, /min-height:46px/);
  assert.match(block, /:focus\{\s*outline:none;border-color:#[0-9A-F]{6}/);
  assert.match(block, /:not\(\.cx-search \*\)/);
});
