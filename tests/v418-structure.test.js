// v41.8 — 화면 코드 구조 검사(자동).
//   화면 스크립트는 IIFE 없이 top-level 이름을 함께 쓴다. 같은 이름을 두 파일에 두면 뒤 파일이 조용히 덮어써
//   앞 파일의 함수는 죽은 코드가 되거나(실제로 matPopBadge 가 그랬다) 엉뚱한 함수가 불린다.
//   또 index.html 의 스크립트 목록과 public/js 파일이 어긋나지 않는지, 모든 화면 파일이 구문상 맞는지 본다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import vm from 'node:vm';

const root = new URL('../', import.meta.url);
const read = (p) => readFileSync(new URL(p, root), 'utf8');
const order = [...read('public/index.html').matchAll(/src="\/js\/([^"?]+)/g)].map((m) => m[1]);

/* top-level 선언만 — 들여쓰기 0~2칸의 function/var/let/const 중 실제 바깥 범위인 것 */
function topNames(src) {
  const names = [];
  let depth = 0;
  const lines = src.split('\n');
  for (const line of lines) {
    if (depth === 0) {
      const m = /^\s*(?:async\s+)?function\s+([A-Za-z_$][\w$]*)/.exec(line) || /^\s*(?:var|let|const)\s+([A-Za-z_$][\w$]*)/.exec(line);
      if (m) names.push(m[1]);
    }
    /* 문자열·주석 안의 괄호는 대충 걸러 낸다 */
    const code = line.replace(/\/\/.*$/, '').replace(/'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|`(?:\\.|[^`\\])*`/g, '').replace(/\/\*.*?\*\//g, '');
    for (const ch of code) { if (ch === '{') depth++; else if (ch === '}') depth = Math.max(0, depth - 1); }
  }
  return names;
}

test('화면 스크립트 — 모든 파일이 구문상 맞고, index.html 목록에 빠진 파일이 없다', () => {
  for (const f of order) new vm.Script(read('public/js/' + f), { filename: f });
  const onDisk = readdirSync(new URL('public/js/', root)).filter((f) => /^app-.*\.js$/.test(f));
  for (const f of onDisk) assert.ok(order.includes(f), f + ' 가 index.html 스크립트 목록에 없습니다');
});

test('화면 스크립트 — 두 파일에 같은 top-level 함수 이름이 없다(조용한 덮어쓰기 방지)', () => {
  const where = {};
  const dup = [];
  for (const f of order) {
    const seen = new Set();
    for (const n of topNames(read('public/js/' + f))) {
      if (seen.has(n)) continue;
      seen.add(n);
      if (where[n] && where[n] !== f) dup.push(n + ' (' + where[n] + ' · ' + f + ')');
      else where[n] = f;
    }
  }
  assert.deepEqual(dup, [], '같은 이름: ' + dup.join(', '));
});
