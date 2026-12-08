#!/usr/bin/env node
/* v40.15 — 대표님 새 그림(보라 #4F25A0 · 흰 바탕)으로 앱 색을 다시 맞춘다.
   v40.08 의 남색·청보라(색상각 230~256°)를 보라(260°)로 옮긴다.
   - 글자색(color:)으로 쓰인 아주 진한 남색 → 거의 검정(그림의 글자는 검정)
   - 바탕·테두리로 쓰인 진한 남색 → 대표 보라 #4F25A0 (밝기 0.38 아래로 내려가지 않게)
   - 중간 밝기 → 선명한 보라, 아주 밝은 것 → 연보라(밝기 그대로)
   - 회색 기운(채도 0.12 미만)은 그대로. 파랑(토요일·링크, 230° 아래)도 그대로.
   건너뜀: 실제 자재 색 견본(.ld-sw), 브랜드 로고 파일.
   쓰는 법: node tools/theme-violet.mjs        (바꾸기)
            node tools/theme-violet.mjs --check (남은 남색이 있으면 실패) */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CSS = path.join(ROOT, 'public/css/app.css');
const JS = ['app-render.js', 'app-photos.js', 'app-settle.js', 'app-events.js', 'app-team.js', 'app-actions.js', 'app-core.js', 'app-finish.js', 'img-fallback.js'].map(f => path.join(ROOT, 'public/js', f));
const HTML = ['index.html'].map(f => path.join(ROOT, 'public', f));
export const HUE = 260;
export const PRIMARY = '#4F25A0';
const SKIP_PRELUDE = /\.ld-sw/;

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
export function isIndigo(r, g, b) {
  const [h, s, l] = rgb2hsl(r, g, b);
  if (s < 0.12 || l < 0.04 || l > 0.985) return false;
  return h >= 230 && h <= 256;
}
/* asText: 이 색이 글자색(color:)으로 쓰였는가 */
export function toViolet(r, g, b, asText) {
  const [, s, l] = rgb2hsl(r, g, b);
  if (l < 0.34) {
    if (asText) return hsl2rgb(HUE, 0.16, Math.min(l, 0.12));   // 거의 검정
    if (s > 0.35 && l > 0.16) return [0x4F, 0x25, 0xA0];         // 남색 강조(버튼·선택) → 대표 보라
    return hsl2rgb(HUE, Math.min(s, 0.3), l);                    // 어두운 화면 바탕 등은 어둡게 그대로
  }
  if (s < 0.3) return hsl2rgb(HUE, s, l);                       // 흐린 회보라(보조 글자·옅은 바탕)는 흐린 그대로
  if (l > 0.82) return hsl2rgb(HUE, Math.max(0.55, Math.min(0.85, s * 1.15)), l); // 연보라 바탕
  if (l > 0.62) return hsl2rgb(HUE, Math.max(0.5, Math.min(0.75, s)), l);
  return hsl2rgb(HUE, Math.max(0.58, Math.min(0.72, s * 1.2)), Math.min(l, 0.52)); // 선명한 보라
}
const hex2 = (n) => n.toString(16).padStart(2, '0').toUpperCase();
/* 앞 글자를 보고 글자색인지 판단: `color:` 바로 뒤(background-color·border-color 는 아님) */
function textCtx(text, at) {
  const before = text.slice(Math.max(0, at - 40), at);
  const m = before.match(/([a-z0-9-]+)\s*:\s*[^;:{}]*$/i);
  if (!m) return false;
  const pn = m[1].toLowerCase();
  if (pn.startsWith('--')) return /ink|text|-sub|faint|-fg|-tx/.test(pn) && !/soft|bg/.test(pn);
  return m[1].toLowerCase() === 'color' || m[1].toLowerCase() === '-webkit-text-fill-color' || m[1].toLowerCase() === 'caret-color';
}
export function mapColors(text) {
  let n = 0;
  text = text.replace(/#([0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b/g, (m0, hx, at) => {
    let full = hx.length === 3 ? [...hx].map(c => c + c).join('') : hx;
    const a = full.length === 8 ? full.slice(6) : '';
    const r = parseInt(full.slice(0, 2), 16), g = parseInt(full.slice(2, 4), 16), b = parseInt(full.slice(4, 6), 16);
    if (!isIndigo(r, g, b)) return m0;
    n++;
    const [R, G, B] = toViolet(r, g, b, textCtx(text, at));
    return '#' + hex2(R) + hex2(G) + hex2(B) + a.toUpperCase();
  });
  text = text.replace(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(,\s*[\d.]+\s*)?\)/g, (m0, r, g, b, a, at) => {
    if (!isIndigo(+r, +g, +b)) return m0;
    n++;
    const [R, G, B] = toViolet(+r, +g, +b, textCtx(text, at));
    return (a ? 'rgba(' : 'rgb(') + R + ',' + G + ',' + B + (a ? ',' + a.replace(/^,\s*/, '') : '') + ')';
  });
  return { text, n };
}
export function themeCss(css) {
  let out = '', count = 0, seg = '', buf = '';
  const stack = [];
  const skipping = () => stack.some(p => SKIP_PRELUDE.test(p));
  const flush = () => { if (!seg) return; if (skipping()) out += seg; else { const r = mapColors(seg); out += r.text; count += r.n; } seg = ''; };
  for (let i = 0; i < css.length; i++) {
    if (css.startsWith('/*', i)) { const e = css.indexOf('*/', i + 2); const end = e < 0 ? css.length : e + 2; seg += css.slice(i, end); i = end - 1; continue; }
    const c = css[i];
    if (c === '{') { flush(); stack.push(buf.trim()); buf = ''; out += c; continue; }
    if (c === '}') { flush(); stack.pop(); buf = ''; out += c; continue; }
    if (c === ';') buf = ''; else buf += c;
    seg += c;
  }
  flush();
  return { css: out, count };
}
function leftovers(text) {
  const out = [];
  for (const m of text.matchAll(/#([0-9a-fA-F]{6})\b/g)) {
    const h = m[1]; if (isIndigo(parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16))) out.push('#' + h);
  }
  return out;
}
function main() {
  const check = process.argv.includes('--check');
  const css = fs.readFileSync(CSS, 'utf8');
  if (check) {
    let bad = 0;
    const r = themeCss(css); bad += r.count;
    for (const f of [...JS, ...HTML]) bad += leftovers(fs.readFileSync(f, 'utf8')).length;
    if (bad) { console.error('남은 남색 ' + bad + ' 곳 — node tools/theme-violet.mjs 를 돌리세요'); process.exit(1); }
    console.log('보라 색 최신 · 남색 0');
    return;
  }
  const r = themeCss(css);
  fs.writeFileSync(CSS, r.css);
  let js = 0;
  for (const f of [...JS, ...HTML]) { const m = mapColors(fs.readFileSync(f, 'utf8')); js += m.n; fs.writeFileSync(f, m.text); }
  console.log('바꾼 색: CSS ' + r.count + ' 곳 · JS/HTML ' + js + ' 곳');
}
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) main();
