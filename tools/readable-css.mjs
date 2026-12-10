#!/usr/bin/env node
/* v40.03 — 휴대폰 가독성 규칙 자동 생성.
   app.css 의 모든 font-size · color 선언을 원래 순서 그대로 한 번 더(맨 끝에) 적는다.
   - 휴대폰(≤600px)에서 14px 미만 글자는 키운다(9→12, 10→12.5, 11→13.5, 12→14, 13→15).
     달력 칸 안 글자(cal-*)는 좁아서 1px 정도만 키운다.
   - 밝은 화면에서 흐린 회색 글자(흰 바탕 대비 1.8~5)는 5 이상이 될 때까지 진하게 한다.
     어두운 모드·인쇄 규칙은 값은 그대로 두고 순서만 맞춘다.
   원래 선언을 전부 같은 순서로 다시 적으므로 "나중 규칙이 이긴다"는 관계가 그대로 유지된다
   (큰 글자가 작은 글자로 되돌아가는 일이 없다).
   사용: node tools/readable-css.mjs        → app.css 끝의 블록을 새로 만든다
         node tools/readable-css.mjs --check → 블록이 최신인지 확인(테스트에서 사용) */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FILE = path.join(ROOT, 'public/css/app.css');
export const START = '/* ==== v40.03 가독성 — 자동 생성(node tools/readable-css.mjs). 손으로 고치지 마세요 ==== */';
export const END = '/* ==== /가독성 자동 생성 끝 ==== */';

export function stripBlock(css) {
  const a = css.indexOf(START);
  if (a < 0) return css;
  const b = css.indexOf(END, a);
  if (b < 0) throw new Error('가독성 블록 끝 표시가 없습니다');
  return (css.slice(0, a).replace(/\s+$/, '') + '\n' + css.slice(b + END.length).replace(/^\s+/, '')).replace(/\n+$/, '\n');
}

/* ---- 아주 작은 CSS 파서: 주석·문자열·중첩 블록을 안다 ---- */
function parse(css) {
  let i = 0;
  const n = css.length;
  function skipWsComments() {
    for (;;) {
      while (i < n && /\s/.test(css[i])) i++;
      if (css.startsWith('/*', i)) { const e = css.indexOf('*/', i + 2); i = e < 0 ? n : e + 2; continue; }
      break;
    }
  }
  function readUntil(stops) { // 문자열·괄호·주석을 건너뛰며 stops 중 하나까지
    let s = '', depth = 0;
    while (i < n) {
      const c = css[i];
      if (css.startsWith('/*', i)) { const e = css.indexOf('*/', i + 2); i = e < 0 ? n : e + 2; continue; }
      if (c === '"' || c === "'") { let j = i + 1; while (j < n && css[j] !== c) { if (css[j] === '\\') j++; j++; } s += css.slice(i, j + 1); i = j + 1; continue; }
      if (c === '(') depth++;
      if (c === ')') depth--;
      if (depth <= 0 && stops.includes(c)) break;
      s += c; i++;
    }
    return s;
  }
  function block() { // { 다음부터 } 까지: 선언 또는 중첩 규칙
    const items = [];
    for (;;) {
      skipWsComments();
      if (i >= n) return items;
      if (css[i] === '}') { i++; return items; }
      if (css[i] === ';') { i++; continue; }
      const head = readUntil(['{', ';', '}']);
      if (css[i] === '{') {
        i++;
        const h = head.trim();
        if (h.startsWith('@')) items.push({ type: 'at', prelude: h, items: block() });
        else items.push({ type: 'rule', sel: h, items: block() });
      } else {
        if (css[i] === ';') i++;
        const h = head.trim();
        if (!h) continue;
        if (h.startsWith('@')) { items.push({ type: 'stmt', text: h }); continue; }
        const k = h.indexOf(':');
        if (k > 0) items.push({ type: 'decl', prop: h.slice(0, k).trim().toLowerCase(), value: h.slice(k + 1).trim() });
      }
    }
  }
  const top = [];
  for (;;) {
    skipWsComments();
    if (i >= n) break;
    if (css[i] === '}') { i++; continue; }
    const head = readUntil(['{', ';']);
    if (css[i] === ';') { i++; continue; }
    if (css[i] !== '{') break;
    i++;
    const h = head.trim();
    if (h.startsWith('@')) top.push({ type: 'at', prelude: h, items: block() });
    else top.push({ type: 'rule', sel: h, items: block() });
  }
  return top;
}

/* ---- 값 바꾸기 ---- */
const SMALL = (fs) => fs < 10 ? 12 : fs < 11 ? 12.5 : fs < 12 ? 13.5 : fs < 13 ? 14 : fs < 14 ? 15 : fs;
const GENTLE = (fs) => fs >= 12.5 ? fs : Math.min(12.5, fs < 10 ? fs + 1.5 : fs + 1);
/* 처음부터 큰 글자로 새로 만든 화면은 다시 키우지 않는다(v40.04 공정표 카드 목록 · v40.19 자재 선택·공정표 한 화면의 촘촘한 표) */
const SKIP_SEL = /\.ptc-|\.pt-card|\.uc-|\.tsh|\.tst-|\.qk-|\.pop-|\.tdone|\.sp-ko|\.sp-en|\.sp-load|\.pv-close|\.addr-close|\.spk-x|\.fxp-|\.ptx-|\.ppp|\.ppr/;
const isCal = (sel) => /\.cal-|\.dn\b|\.tm-cal|\.cal\b/.test(sel);

function mapFontSize(value, sel) {
  const m = value.match(/^([\d.]+)px(\s*!important)?$/i);
  if (!m) return null;
  const fs = parseFloat(m[1]);
  const nf = isCal(sel) ? GENTLE(fs) : SMALL(fs);
  return nf === fs ? null : (Math.round(nf * 10) / 10) + 'px' + (m[2] ? '!important' : '');
}

function parseColor(v) {
  let m = v.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (m) { let h = m[1]; if (h.length === 3) h = h.split('').map((c) => c + c).join(''); return [0, 2, 4].map((k) => parseInt(h.slice(k, k + 2), 16)).concat(1); }
  m = v.match(/^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+%?))?\s*\)$/i);
  if (m) { let a = m[4] === undefined ? 1 : m[4].endsWith('%') ? parseFloat(m[4]) / 100 : +m[4]; return [+m[1], +m[2], +m[3], a]; }
  return null;
}
const lum = ([r, g, b]) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
const contrastWhite = (c) => 1.05 / (lum(c) + 0.05);
const hex = (c) => '#' + c.slice(0, 3).map((v) => Math.round(v).toString(16).padStart(2, '0')).join('').toUpperCase();

function darken(value) {
  const imp = /!important\s*$/i.test(value);
  const raw = value.replace(/!important\s*$/i, '').trim();
  const c = parseColor(raw);
  if (!c) return null;
  // 투명도가 있으면 흰 바탕 위에 섞인 색으로 본다
  let col = c.slice(0, 3).map((v) => v * c[3] + 255 * (1 - c[3]));
  const cr = contrastWhite(col);
  if (cr <= 1.8 || cr >= 5) return null; // 어두운 바탕용 밝은 글자 · 이미 충분히 진한 글자
  let k = 0;
  while (contrastWhite(col) < 5 && k < 60) { col = col.map((v) => v * 0.96); k++; }
  return hex(col) + (imp ? '!important' : '');
}
const TEXT_VARS = /^--(sub|faint|mut|muted|cx-sub|cx-mut|ink-2|ink-3|text-2|text-3|tx-sub|tx-mut)$/;

/* ---- 문맥(미디어 등)을 따라가며 다시 적기 ---- */
const isDark = (p) => /prefers-color-scheme\s*:\s*dark/i.test(p);
const isPrint = (p) => /^@media\s+print\b/i.test(p) || /^@page\b/i.test(p);
const SKIP_AT = /^@(keyframes|-webkit-keyframes|font-face|page|counter-style|property)\b/i;

function collect(items, ctx, out) {
  for (const it of items) {
    if (it.type === 'at') {
      if (SKIP_AT.test(it.prelude)) continue;
      if (!/^@(media|supports|container|layer|scope)\b/i.test(it.prelude)) continue;
      collect(it.items, ctx.concat(it.prelude), out);
    } else if (it.type === 'rule') {
      const decls = [];
      const skip = SKIP_SEL.test(it.sel);
      const dark = ctx.some(isDark);
      const print = ctx.some(isPrint);
      for (const d of it.items) {
        if (d.type !== 'decl') continue;
        if (d.prop === 'font-size') {
          const mv = print || skip ? null : mapFontSize(d.value, it.sel);
          decls.push({ kind: 'size', prop: d.prop, value: mv || d.value, changed: !!mv });
        } else if (d.prop === 'color' || TEXT_VARS.test(d.prop)) {
          const dv = dark || print || skip ? null : darken(d.value);
          decls.push({ kind: 'color', prop: d.prop, value: dv || d.value, changed: !!dv });
        }
      }
      if (decls.length) out.push({ ctx, sel: it.sel, decls });
      const nested = it.items.filter((x) => x.type === 'rule' || x.type === 'at');
      if (nested.length) collect(nested, ctx, out); // 중첩은 드물다: 그대로 따라간다
    }
  }
}

function wrap(ctx, body) {
  let s = body;
  for (let k = ctx.length - 1; k >= 0; k--) s = ctx[k] + '{' + s + '}';
  return s;
}

export function generate(cssWithoutBlock) {
  const rules = [];
  collect(parse(cssWithoutBlock), [], rules);
  // 바뀐 값이 하나도 없는 규칙만 있는 선택자 묶음이라도 순서를 위해 모두 적는다.
  const size = [], color = [];
  for (const r of rules) {
    const s = r.decls.filter((d) => d.kind === 'size');
    const c = r.decls.filter((d) => d.kind === 'color');
    if (s.length) size.push(wrap(r.ctx, r.sel + '{' + s.map((d) => d.prop + ':' + d.value).join(';') + '}'));
    if (c.length) color.push(wrap(r.ctx, r.sel + '{' + c.map((d) => d.prop + ':' + d.value).join(';') + '}'));
  }
  const changedSize = rules.reduce((a, r) => a + r.decls.filter((d) => d.kind === 'size' && d.changed).length, 0);
  const changedColor = rules.reduce((a, r) => a + r.decls.filter((d) => d.kind === 'color' && d.changed).length, 0);
  const text = START + '\n'
    + '/* 글자 크기 ' + changedSize + '곳 키움 · 흐린 글자색 ' + changedColor + '곳 진하게. 원래 선언 순서 그대로 다시 적음. */\n'
    + '@media (max-width:600px){\n' + size.join('\n') + '\n}\n'
    + color.join('\n') + '\n'
    + END + '\n';
  return { text, changedSize, changedColor };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const css = fs.readFileSync(FILE, 'utf8');
  const base = stripBlock(css);
  const { text, changedSize, changedColor } = generate(base);
  const next = base.replace(/\n*$/, '\n\n') + text;
  if (process.argv.includes('--check')) {
    if (next !== css) { console.error('가독성 블록이 최신이 아닙니다: node tools/readable-css.mjs 를 실행하세요'); process.exit(1); }
    console.log('가독성 블록 최신 · 크기', changedSize, '· 색', changedColor);
  } else {
    fs.writeFileSync(FILE, next);
    console.log('가독성 블록 생성 · 크기', changedSize, '곳 · 색', changedColor, '곳');
  }
}
