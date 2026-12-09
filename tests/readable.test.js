/* v40.03 — 휴대폰 가독성 자동 블록 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { generate, stripBlock, START, END } from '../tools/readable-css.mjs';

const css = fs.readFileSync(new URL('../public/css/app.css', import.meta.url), 'utf8');

test('가독성 블록이 최신이다(node tools/readable-css.mjs)', () => {
  const base = stripBlock(css);
  const next = base.replace(/\n*$/, '\n\n') + generate(base).text;
  assert.equal(next, css);
});

test('가독성 블록은 파일 맨 끝에 한 번만 있다', () => {
  assert.equal(css.split(START).length, 2);
  assert.ok(css.trimEnd().endsWith(END));
});

test('휴대폰 블록에는 12px 미만 글자가 없다(달력 칸 제외)', () => {
  const block = css.slice(css.indexOf(START));
  const mobile = block.slice(block.indexOf('@media (max-width:600px){'));
  const re = /([^{}]+)\{font-size:([\d.]+)px/g; let m; const bad = [];
  while ((m = re.exec(mobile))) {
    const sel = m[1];
    /* v40.60 — 전체일정 달력 칸(c60-*)도 좁은 칸이라 cal-* 와 같이 본다. */
    if (/\.cal-|\.c60-|\.dn\b|\.tm-cal|\.cal\b/.test(sel)) continue;
    /* v40.61 — 간트 막대 안 글자(.ptx-bl)도 달력 칸처럼 막대 폭에 맞춘다. */
    if (/\.ptx-bl\b/.test(sel)) continue;
    if (parseFloat(m[2]) < 12) bad.push(sel.trim() + ' ' + m[2]);
  }
  assert.deepEqual(bad.slice(0, 5), []);
});

test('원래 font-size 선언 수만큼 다시 적는다(순서 유지용)', () => {
  const base = stripBlock(css);
  const block = css.slice(css.indexOf(START));
  const count = (s) => (s.match(/font-size\s*:/g) || []).length;
  // 인쇄·키프레임 등은 빼므로 원본보다 많을 수는 없다
  assert.ok(count(block) > 1000 && count(block) <= count(base));
});

test('흐린 글자 변수(--faint)도 진하게 다시 적는다', () => {
  const { text } = generate(stripBlock(css));
  assert.ok(/진하게/.test(text));
  assert.match(text, /--faint:#[0-9A-F]{6}/);
});
