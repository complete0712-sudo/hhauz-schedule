#!/usr/bin/env node
/* v40.18 — 대표님 시안(2026-12-08 둘째 그림)으로 앱 색을 맞춘다.
   웜 아이보리 바탕(#F7F4EE) · 흰 카드 · 딥차콜 글자(#22201E) · 모카골드 포인트(#AE8B57).
   앞선 v40.15 보라 → v40.18-1 딥네이비로 바뀐 색을, 이번 그림의 따뜻한 색으로 옮긴다.
   - 차가운 남색·청회색(색상각 190~250°) → 밝기에 따라 딥차콜(어두운 것) 또는 웜 아이보리·샌드(밝은 것)
   - 회색 기운이 있는 차가운 회색도 따뜻한 회색으로
   - 빨강·주황·초록(상태색)은 그대로. 토요일 파랑(--sat)·자재 실제 색 견본(.ld-sw)·브랜드 로고는 건너뛴다.
   쓰는 법: node tools/theme-warm.mjs        (바꾸기)
            node tools/theme-warm.mjs --check (남은 차가운 남색이 있으면 실패) */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CSS = path.join(ROOT, 'public/css/app.css');
const JS = ['app-render.js', 'app-photos.js', 'app-settle.js', 'app-events.js', 'app-team.js', 'app-actions.js', 'app-core.js', 'app-finish.js', 'img-fallback.js'].map(f => path.join(ROOT, 'public/js', f));
const HTML = ['index.html', 'admin.html', 'partner.html'].map(f => path.join(ROOT, 'public', f));
const MANIFEST = path.join(ROOT, 'public/manifest.json');
const SKIP_PRELUDE = /\.ld-sw/;
/* 그대로 두는 색: 토요일·링크 파랑, 상태 초록, 경고 빨강 */
/* v40.78 — v40.52 상태 배지(진행중 스틸 블루)와 v40.31 팀 캘린더 라벨 색, v40.57 현장일정 칩 색은
   대표님 시안에서 고른 색이라 웜 팔레트로 바꾸지 않는다(다크 모드 대응색 포함). */
export const KEEP = new Set(['#3a6fa8', '#3a6690', '#2560ae', '#0b4da2', '#7ba3f5', '#8aa6cc', '#1f4e5f', '#2e5f8a', '#2a6ea8', '#1b5fa8',
  '#3b76b8', '#3971b1', '#2563a8', '#9cc0ec', '#e8f0fa', '#eaf1fb', '#eaf1fa', '#cbdbef', '#1e2a38',
  '#0284c7', '#2563eb', '#6b7280']);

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
/* 차가운 남색·청회색: 190~250°, 채도 0.06 이상 */
export function isCool(r, g, b) {
  const [h, s, l] = rgb2hsl(r, g, b);
  if (l < 0.02 || l > 0.985) return false;
  if (s < 0.06) return false;
  return h >= 190 && h <= 250;
}
const WARM_HUE = 36;
export function toWarm(r, g, b, asText) {
  const [, s, l] = rgb2hsl(r, g, b);
  if (l < 0.30) return hsl2rgb(WARM_HUE, 0.05, Math.max(0.09, Math.min(l, 0.14)));  // 딥차콜 글자·버튼
  if (l < 0.62) return hsl2rgb(WARM_HUE, 0.08, 0.16 + (l - 0.30) * 0.28);           // 어두운 웜그레이(보조 버튼·강조)
  if (s < 0.22) return hsl2rgb(WARM_HUE, Math.min(s, 0.10), l);                      // 흐린 회보라 → 따뜻한 회색
  if (l > 0.86) return hsl2rgb(WARM_HUE, 0.30, Math.min(0.985, l));                  // 연한 바탕 → 웜 아이보리
  if (l > 0.74) return hsl2rgb(WARM_HUE, 0.26, l);                                   // 옅은 테두리 → 샌드
  return hsl2rgb(WARM_HUE, 0.20, 0.62 + (l - 0.62) * 0.6);                           // 중간 톤 → 따뜻한 베이지
}
const hex2 = (n) => n.toString(16).padStart(2, '0').toUpperCase();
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
    const key = '#' + full.slice(0, 6).toLowerCase();
    if (KEEP.has(key)) return m0;
    const r = parseInt(full.slice(0, 2), 16), g = parseInt(full.slice(2, 4), 16), b = parseInt(full.slice(4, 6), 16);
    if (!isCool(r, g, b)) return m0;
    n++;
    const [R, G, B] = toWarm(r, g, b, textCtx(text, at));
    return '#' + hex2(R) + hex2(G) + hex2(B) + a.toUpperCase();
  });
  text = text.replace(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(,\s*[\d.]+\s*)?\)/g, (m0, r, g, b, a, at) => {
    if (!isCool(+r, +g, +b)) return m0;
    n++;
    const [R, G, B] = toWarm(+r, +g, +b, textCtx(text, at));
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
    const h = '#' + m[1].toLowerCase();
    if (KEEP.has(h)) continue;
    if (isCool(parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16))) out.push(h);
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
    if (bad) { console.error('남은 차가운 남색 ' + bad + ' 곳 — node tools/theme-warm.mjs 를 돌리세요'); process.exit(1); }
    console.log('웜 아이보리 최신 · 차가운 남색 0');
    return;
  }
  const r = themeCss(css);
  fs.writeFileSync(CSS, r.css);
  let js = 0;
  for (const f of [...JS, ...HTML, MANIFEST]) { const m = mapColors(fs.readFileSync(f, 'utf8')); js += m.n; fs.writeFileSync(f, m.text); }
  console.log('바꾼 색: CSS ' + r.count + ' 곳 · JS/HTML ' + js + ' 곳');
}
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) main();
