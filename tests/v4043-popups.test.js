// v40.43 — ① PC 창 바깥(어두운 바탕) 클릭 닫힘 ② 마감재 팝업 잘림(620px 갇힘) 회귀 방지
//   ③ `필름` 아이콘이 `도배`(롤러)와 다른 아이콘인지.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(ROOT, p), 'utf8');
const html = read('public/admin.html');
const render = read('public/js/app-render.js');
const finish = read('public/js/app-finish.js');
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

const closer = (() => {
  const block = render.match(/var MODAL_CLOSER = \{([\s\S]*?)\n  \};/);
  assert.ok(block, 'MODAL_CLOSER 를 찾지 못했습니다');
  return Object.fromEntries([...block[1].matchAll(/([A-Za-z0-9_]+):\s*'([a-z0-9-]+)'/g)].map((m) => [m[1], m[2]]));
})();

test('바깥 클릭 닫기 — 모든 정적 창에 닫기 단추(동작)가 있다', () => {
  const ids = [...html.matchAll(/<div class="(overlay|pv-overlay|sheetwrap)"[^>]*id="([A-Za-z0-9_]+)"/g)].map((m) => m[2]);
  assert.ok(ids.length >= 20, '창을 찾지 못했습니다: ' + ids.length);
  const missing = ids.filter((id) => !closer[id]);
  assert.deepEqual(missing, [], '닫기 동작이 등록되지 않은 창: ' + missing.join(', '));
});

test('바깥 클릭 닫기 — PC에서만 · 오버레이 자체를 눌렀을 때만 닫는다', () => {
  const fn = fnSource(render, 'pcBackdropClose');
  assert.match(fn, /matchMedia\('\(min-width:900px\)'\)/, 'PC(≥900px)에서만 닫혀야 합니다');
  assert.match(fn, /getAttribute\('data-view'\) === 'mobile'/, '모바일 보기에서는 그대로 두어야 합니다');
  assert.match(fn, /t\.matches\('\.overlay, \.pv-overlay, \.sheetwrap'\)/, '오버레이 자체 클릭만 잡아야 합니다');
  assert.match(fn, /modalIndex\(t\) < 0/, '앱이 관리하는 창만 닫아야 합니다');
  assert.match(fn, /MODAL_CLOSER\[t\.id\]/, '창마다 정해 둔 닫기 단추를 눌러야 합니다');
  assert.match(fn, /btn\.disabled\) return/, '진행 중(백업 등)에는 닫지 않아야 합니다');
  assert.match(render, /document\.addEventListener\('click', pcBackdropClose, true\)/, '캡처 단계에서 한 번만 처리해야 합니다');
});

test('마감재 팝업 — 자재 고르기 창은 620px에 갇히지 않는다', () => {
  const block = css.slice(css.indexOf('v40.43 — 마감재 팝업 잘림 전수 수정'));
  assert.ok(block.length > 0, 'v40.43 CSS 블록이 없습니다');
  assert.match(block, /\.overlay > \.sheet\.mat-sheet\.m4-sheet\{[\s\S]*?min\(1180px,calc\(100vw - 48px\)\)/);
  assert.match(block, /\.overlay > \.sheet\{max-height:calc\(100dvh - 48px\)\}/);
  /* v40.42 의 620px 규칙보다 뒤에 와서 이겨야 한다 */
  assert.ok(css.lastIndexOf('min(1180px,calc(100vw - 48px))') > css.indexOf('.overlay > .sheet{max-width:620px'), 'v40.43 규칙이 v40.42 규칙 뒤에 있어야 합니다');
});

test('필름 아이콘 — 도배(롤러)와 다른 아이콘', () => {
  const rules = finish.slice(finish.indexOf('var FX_CAT_RULES = ['), finish.indexOf('function fxCatIco'));
  assert.ok(rules.indexOf("[/필름/, 'film']") >= 0, '필름 규칙이 없습니다');
  assert.ok(rules.indexOf("[/필름/, 'film']") < rules.indexOf("'roller'"), '필름 규칙이 롤러 규칙보다 먼저 와야 합니다');
  const film = (finish.match(/film: '(<svg[\s\S]*?)',\n/) || [])[1];
  const roller = (finish.match(/roller: '(<svg[\s\S]*?)',\n/) || [])[1];
  assert.ok(film && roller, 'film/roller 아이콘을 찾지 못했습니다');
  assert.notEqual(film, roller, '필름과 도배 아이콘이 같습니다');
  /* 이름으로 고르는 자리(공간 상세 머리 · 공간 선택 타일)에 같은 함수를 쓴다 */
  assert.match(finish, /fxCatIco\(g\.name\)/);
});
