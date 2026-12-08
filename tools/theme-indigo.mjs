#!/usr/bin/env node
/* v40.08 — 앱 색을 갈색·베이지에서 남색·보라로(대표님 그림).
   app.css 와 화면 JS 안의 색 글자(#hex · rgb())를 한 번 바꾼다(되돌리려면 git 으로).
   - 바꾸는 것: 따뜻한 갈색·베이지·누런 흰색(색상 12°~62°). 밝기는 그대로, 색상만 남보라(244°)로.
   - 그대로 두는 것: 빨강·초록·파랑 같은 상태색, 진한 주황·노랑 경고색(채도 60% 넘는 것),
     제안서(.pp-* · .pv-* · proposal) 규칙과 인쇄(@media print) 규칙.
   사용: node tools/theme-indigo.mjs            → 바꾼다
         node tools/theme-indigo.mjs --check    → 바꿀 색이 남아 있으면 실패(테스트용) */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CSS = path.join(ROOT, 'public/css/app.css');
const JS = ['app-render.js', 'app-photos.js', 'app-settle.js', 'app-events.js', 'app-team.js', 'app-actions.js', 'app-core.js', 'app-finish.js', 'img-fallback.js'].map(f => path.join(ROOT, 'public/js', f));
export const HUE = 244;
export const SKIP_PRELUDE = /\.ld-sw/;  // v40.09: 제안서·인쇄도 바꾼다. 실제 자재 색 견본(.ld-sw)만 그대로

function rgb2hsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
  let h = 0, s = 0;
  if (mx !== mn) {
    const d = mx - mn;
    s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
    h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h *= 60;
  }
  return [h, s, l];
}
function hsl2rgb(h, s, l) {
  h /= 360;
  if (s === 0) return [l, l, l].map(v => Math.round(v * 255));
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
  const f = (t) => { if (t < 0) t += 1; if (t > 1) t -= 1; return t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p; };
  return [f(h + 1 / 3), f(h), f(h - 1 / 3)].map(v => Math.round(v * 255));
}
export function isWarm(r, g, b) {
  const [h, s, l] = rgb2hsl(r, g, b);
  if (s < 0.03 || l < 0.02) return false;
  if (h < 12 || h > 62) return false;
  return l >= 0.955 || s <= 0.6;
}
export function toIndigo(r, g, b) {
  const [, s, l] = rgb2hsl(r, g, b);
  let s2;
  if (s < 0.12) s2 = Math.min(0.14, s * 1.3);                 // 회색 기운: 살짝 푸른 회색
  else if (l > 0.9) s2 = Math.max(0.35, Math.min(0.75, s * 1.1)); // 아주 밝은 바탕: 연보라
  else if (l < 0.4) s2 = Math.max(0.36, Math.min(0.5, s * 1.25));  // 진한 갈색: 남색
  else s2 = Math.max(0.3, Math.min(0.7, s * 1.35));                // 중간 갈색: 보라
  return hsl2rgb(HUE, s2, l);
}
const hex2 = (n) => n.toString(16).padStart(2, '0').toUpperCase();

export function mapColors(text) {
  let n = 0;
  text = text.replace(/#([0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b/g, (m, h) => {
    let full = h.length === 3 ? h.split('').map(c => c + c).join('') : h;
    const a = full.length === 8 ? full.slice(6) : '';
    full = full.slice(0, 6);
    const r = parseInt(full.slice(0, 2), 16), g = parseInt(full.slice(2, 4), 16), b = parseInt(full.slice(4, 6), 16);
    if (!isWarm(r, g, b)) return m;
    n++;
    const [R, G, B] = toIndigo(r, g, b);
    return '#' + hex2(R) + hex2(G) + hex2(B) + a.toUpperCase();
  });
  text = text.replace(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(,\s*[\d.]+\s*)?\)/g, (m, r, g, b, a) => {
    if (!isWarm(+r, +g, +b)) return m;
    n++;
    const [R, G, B] = toIndigo(+r, +g, +b);
    return (a ? 'rgba(' : 'rgb(') + R + ',' + G + ',' + B + (a ? ',' + a.replace(/^,\s*/, '').trim() : '') + ')';
  });
  return { text, n };
}

/* CSS: 블록 머리(선택자 · @media)를 쌓아 두고, 제안서·인쇄 안쪽은 건너뛴다 */
export function themeCss(css) {
  let out = '', i = 0, seg = '', count = 0;
  const stack = [];
  let headStart = 0;
  const skipping = () => stack.some(p => SKIP_PRELUDE.test(p.replace(/:not\([^()]*(\([^()]*\)[^()]*)*\)/g, '')));  // `:not(.pp-x)` 처럼 빼는 말은 제안서 규칙이 아니다
  const flush = () => { if (!seg) return; if (skipping()) out += seg; else { const r = mapColors(seg); out += r.text; count += r.n; } seg = ''; };
  let lastBoundary = 0; // out+seg 기준 마지막 { } ; 위치 — 머리 글자를 얻으려고
  let buf = '';
  while (i < css.length) {
    if (css.startsWith('/*', i)) { const e = css.indexOf('*/', i + 2); const end = e < 0 ? css.length : e + 2; seg += css.slice(i, end); buf += ' '; i = end; continue; }
    const c = css[i];
    if (c === '"' || c === "'") { let j = i + 1; while (j < css.length && css[j] !== c) { if (css[j] === '\\') j++; j++; } seg += css.slice(i, j + 1); buf += css.slice(i, j + 1); i = j + 1; continue; }
    if (c === '{') { flush(); stack.push(buf.trim()); buf = ''; out += c; i++; continue; }
    if (c === '}') { flush(); stack.pop(); buf = ''; out += c; i++; continue; }
    if (c === ';') { seg += c; flush(); buf = ''; i++; continue; }
    seg += c; buf += c; i++;
  }
  flush();
  return { css: out, count };
}

function main() {
  const check = process.argv.includes('--check');
  const css = fs.readFileSync(CSS, 'utf8');
  const r = themeCss(css);
  let jsCount = 0;
  const jsOut = JS.map(f => { const t = fs.readFileSync(f, 'utf8'); const m = mapColors(t); jsCount += m.n; return [f, m.text]; });
  if (check) {
    if (r.count || jsCount) { console.error('남은 갈색 계열 색: CSS ' + r.count + ' · JS ' + jsCount); process.exit(1); }
    console.log('남보라 색 최신 · 갈색 계열 0'); return;
  }
  fs.writeFileSync(CSS, r.css);
  jsOut.forEach(([f, t]) => fs.writeFileSync(f, t));
  console.log('바꾼 색: CSS ' + r.count + ' 곳 · JS ' + jsCount + ' 곳');
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
