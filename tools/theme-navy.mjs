#!/usr/bin/env node
/* v40.18 — 대표님 새 그림(딥 네이비 #1E325C · 화이트 · 쿨그레이)으로 앱 색을 다시 맞춘다.
   v40.15 의 보라(색상각 260°)를 딥 네이비(219°)로 옮긴다.
   - 글자색(color:)으로 쓰인 진한 보라 → 짙은 차콜 #1C1E22 (그림의 글자는 거의 검정)
   - 바탕·버튼·선택으로 쓰인 진한 보라 → 딥 네이비 #1E325C
   - 중간 밝기 → 딥 네이비 계열, 아주 밝은 것 → 밝기를 지킨 쿨그레이(연보라 → 연회색)
   - 회색 기운(채도 0.12 미만)은 그대로. 빨강·주황·초록·파랑(상태색)도 그대로.
   건너뜀: 실제 자재 색 견본(.ld-sw), 브랜드 로고 파일(brand-logos.js), 자재 카탈로그(data).
   쓰는 법: node tools/theme-navy.mjs        (바꾸기)
            node tools/theme-navy.mjs --check (남은 보라가 있으면 실패) */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CSS = path.join(ROOT, 'public/css/app.css');
const JS = ['app-render.js', 'app-photos.js', 'app-settle.js', 'app-events.js', 'app-team.js', 'app-actions.js', 'app-core.js', 'app-finish.js', 'img-fallback.js'].map(f => path.join(ROOT, 'public/js', f));
const HTML = ['index.html', 'admin.html', 'partner.html'].map(f => path.join(ROOT, 'public', f));
const MANIFEST = path.join(ROOT, 'public/manifest.json');
export const HUE = 219;
export const PRIMARY = '#1E325C';
const INK = '#1C1E22';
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
/* 보라·라벤더: 236~340°, 채도 0.12 이상. 아주 어둡거나 아주 밝은 흰색은 뺀다. */
export function isViolet(r, g, b) {
  const [h, s, l] = rgb2hsl(r, g, b);
  if (s < 0.08 || l < 0.03 || l > 0.97) return false;
  return h >= 236 && h <= 340;
}
/* asText: 이 색이 글자색(color:)으로 쓰였는가 */
export function toNavy(r, g, b, asText) {
  const [, s, l] = rgb2hsl(r, g, b);
  if (l < 0.34) {
    if (asText || s < 0.30) return hsl2rgb(HUE, 0.10, Math.min(l, 0.13));  // 짙은 글자·바탕 → 거의 검정
    return hsl2rgb(HUE, 0.44, 0.16 + l * 0.18);                    // 버튼·선택 → 딥 네이비(#162646~#1E325C)
  }
  if (s < 0.30) return hsl2rgb(HUE, Math.min(s, 0.06), l);         // 흐린 회보라(보조 글자) → 쿨그레이
  if (l > 0.86) return hsl2rgb(HUE, 0.05, l);                      // 연보라 바탕 → 연회색
  if (l > 0.74) return hsl2rgb(HUE, 0.13, l);                      // 옅은 테두리·칩
  if (l > 0.62) return hsl2rgb(HUE, 0.34, 0.26 + (l - 0.62) * 0.45); // 중간 톤 → 딥 네이비 계열
  return hsl2rgb(HUE, 0.42, 0.17 + (l - 0.34) * 0.28);              // 진한 강조 → 딥 네이비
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
    if (!isViolet(r, g, b)) return m0;
    n++;
    const [R, G, B] = toNavy(r, g, b, textCtx(text, at));
    return '#' + hex2(R) + hex2(G) + hex2(B) + a.toUpperCase();
  });
  text = text.replace(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(,\s*[\d.]+\s*)?\)/g, (m0, r, g, b, a, at) => {
    if (!isViolet(+r, +g, +b)) return m0;
    n++;
    const [R, G, B] = toNavy(+r, +g, +b, textCtx(text, at));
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
    const h = m[1]; if (isViolet(parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16))) out.push('#' + h);
  }
  return out;
}
function main() {
  const check = process.argv.includes('--check');
  const css = fs.readFileSync(CSS, 'utf8');
  if (check) {
    let bad = 0;
    const r = themeCss(css); bad += r.count;
    for (const f of [...JS, ...HTML, MANIFEST]) bad += leftovers(fs.readFileSync(f, 'utf8')).length;
    if (bad) { console.error('남은 보라 ' + bad + ' 곳 — node tools/theme-navy.mjs 를 돌리세요'); process.exit(1); }
    console.log('딥 네이비 최신 · 보라 0');
    return;
  }
  const r = themeCss(css);
  fs.writeFileSync(CSS, r.css);
  let js = 0;
  for (const f of [...JS, ...HTML, MANIFEST]) { const m = mapColors(fs.readFileSync(f, 'utf8')); js += m.n; fs.writeFileSync(f, m.text); }
  console.log('바꾼 색: CSS ' + r.count + ' 곳 · JS/HTML ' + js + ' 곳');
}
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) main();
