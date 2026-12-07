// v39.89 — 앱 코드·스타일을 캐시 먼저로 쓰므로, 판 번호가 어긋나면 옛 화면이 남는다.
// index.html 의 ?v= 들이 모두 같고, sw.js 의 CACHE 판과 같아야 한다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const sw = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');

test('index.html 의 /js·/css ?v= 판이 모두 같다', () => {
  const vs = [...html.matchAll(/\/(?:js|css)\/[\w.-]+\?v=([\w.-]+)/g)].map((m) => m[1]);
  assert.ok(vs.length >= 10, '스크립트·스타일 링크를 찾지 못했습니다');
  assert.equal(new Set(vs).size, 1, '?v= 판이 서로 다릅니다: ' + [...new Set(vs)].join(', '));
});

test('sw.js CACHE 판 = index.html ?v= 판', () => {
  const v = (html.match(/\/js\/app-core\.js\?v=([\w.-]+)/) || [])[1];
  const c = (sw.match(/const CACHE = 'hhauz-schedule-v([\w.-]+)'/) || [])[1];
  assert.equal(c, v, 'sw.js 의 CACHE 와 index.html 의 ?v= 를 함께 올려 주세요');
});
