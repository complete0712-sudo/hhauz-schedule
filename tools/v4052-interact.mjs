// v40.52 — 뒤로가기 · 아래로 당겨 닫기 실제 동작 점검 (모바일 390×844)
//   각 시나리오마다 앱을 새로 열어(뒤로가기가 앱 밖으로 나가는지까지 본다) 확인한다.
//   node tools/v4052-interact.mjs
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startApp } from '../tests/helpers/app-server.mjs';
import { createFakeRedis } from '../tests/helpers/fake-redis.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const CHROME = '/workspace/tools/chrome/chrome-linux64/chrome';
const DBG = 9593;
const OUT = '/workspace/shots/v40.52-interact';
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const base = JSON.parse(fs.readFileSync('/workspace/backups/hhauz-schedule/2026-12-09.json', 'utf8'));
const redis = await createFakeRedis();
redis.set('hhauz:state', 'V1:1:json|g=i52b|rv=' + (base.rev || 788));
redis.set('hhauz:state:gi52b:c0', JSON.stringify(base));
const app = await startApp({ redis, env: { EDIT_PIN: '7015' } });

const env = Object.assign({}, process.env, { LD_LIBRARY_PATH: (process.env.LD_LIBRARY_PATH || '') + ':/workspace/tools/chrome/deps/usr/lib/x86_64-linux-gnu:/workspace/tools/libs2/usr/lib/x86_64-linux-gnu:/workspace/tools/chrome/deps/lib/x86_64-linux-gnu' });
const ch = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--window-size=500,900', '--user-data-dir=/workspace/tmp/v4052j' + Date.now(), '--remote-debugging-port=' + DBG, 'about:blank'], { env, stdio: 'ignore' });
let t;
for (let i = 0; i < 120; i++) { try { const r = await fetch('http://127.0.0.1:' + DBG + '/json/list'); if (r.ok) { t = await r.json(); break; } } catch (e) {} await sleep(200); }
const ws = new WebSocket(t.find((x) => x.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let id = 0;
const cdp = (m, p) => new Promise((res, rej) => { const mid = ++id; const on = (e) => { let j; try { j = JSON.parse(e.data); } catch (_) { return; } if (j.id === mid) { ws.removeEventListener('message', on); j.error ? rej(j.error) : res(j.result); } }; ws.addEventListener('message', on); ws.send(JSON.stringify({ id: mid, method: m, params: p || {} })); });
await cdp('Page.enable'); await cdp('Runtime.enable');
let NAV = null;
const ev = async (x) => {
  try {
    const r = await cdp('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true });
    return r.exceptionDetails ? 'ERR ' + String((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text).slice(0, 160) : r.result.value;
  } catch (e) { NAV = String(e.message || e); return 'NAVIGATED'; }
};
const shot = async (n) => { try { const c = await cdp('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(OUT + '/' + n + '.png', Buffer.from(c.data, 'base64')); } catch (e) {} };
const opened = () => ev("JSON.stringify([].slice.call(document.querySelectorAll('.overlay,.sheetwrap,.pv-overlay,.tsh')).filter(function(e){return !e.hidden}).map(function(e){return e.id||e.className}))");
const inApp = () => ev("(function(){return (typeof state!=='undefined' && !!document.querySelector('.app')) ? 'app' : 'out:' + location.href.slice(0,40)})()");

await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
await cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });

async function boot() {
  NAV = null;
  await cdp('Page.navigate', { url: app.url + '/admin' });
  await sleep(3200);
  await ev("(function(){var i=document.querySelector('input[type=password], #spPin');if(i){i.value='7015';i.dispatchEvent(new Event('input',{bubbles:true}))}var b=document.querySelector('[data-act=sp-pin-ok], #spGo, button[type=submit]');if(b)b.click();return 1})()");
  await sleep(2200);
  return ev("JSON.stringify({sites:(state.sites||[]).length,canEdit:state.canEdit,tab:state.tab})");
}
async function clickJs(sel) {
  return ev(`(function(){var el=document.querySelector(${JSON.stringify(sel)});if(!el)return 'none';el.click();return 'ok'})()`);
}
async function swipeDown(sel, dist) {
  const box = await ev(`(function(){var ov=[].slice.call(document.querySelectorAll('.overlay,.sheetwrap')).filter(function(e){return !e.hidden})[0];if(!ov)return 'none';var sh=${sel ? "ov.querySelector(" + JSON.stringify(sel) + ")||ov" : "ov.querySelector('.sheet')||ov"};var r=sh.getBoundingClientRect();return JSON.stringify({x:r.left+r.width/2,y:r.top+16})})()`);
  if (box === 'none') return 'none';
  const p = JSON.parse(box);
  const pt = (yy) => [{ x: p.x, y: yy, radiusX: 6, radiusY: 6, force: 1 }];
  await cdp('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt(p.y) });
  for (let i = 1; i <= 8; i++) { await cdp('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pt(p.y + (dist * i) / 8) }); await sleep(16); }
  await cdp('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await sleep(700);
  return 'swiped';
}

const tests = [
  { name: '설정 창', open: 'settings-open' },
  { name: '알림 창', open: 'push-sheet' },
  { name: '공지 창', open: 'home-notice' },
  { name: '지표(확인필요)', open: 'home-stat-check' },
  { name: '카테고리 관리', open: 'hc-manage' },
  { name: '현장 선택', open: 'tile-공정표' },
  { name: '공정 팝업', open: 'task-edit' },
  { name: '거래처 정보', open: 'contact' },
  { name: 'AS 상세', open: 'as' }
];

function selOf(k) {
  if (k === 'home-stat-check') return '[data-act="home-stat"][data-kind="check"]';
  if (k === 'tile-공정표') return '[data-tile="공정표"]';
  if (k === 'task-edit') return '[data-act="edit"]';
  if (k === 'contact') return '[data-act="tab"][data-tab="contacts"]';
  if (k === 'as') return '[data-act="subtab"][data-sub="as"]';
  return '[data-act="' + k + '"]';
}
async function prep(k) {
  if (k === 'task-edit') { await ev("(function(){state.tab='schedule';state.subTab='tasks';render();return 1})()"); await sleep(900); }
  if (k === 'contact') { await ev("(function(){state.tab='contacts';render();return 1})()"); await sleep(900); }
  if (k === 'as') { await ev("(function(){state.tab='home';render();return 1})()"); await sleep(400); }
}

for (const s of tests) {
  const boot0 = await boot();
  await prep(s.open);
  if (s.open === 'as') {
    // 홈 타일 AS접수 → 현장 선택 창
    await clickJs('[data-tile="AS접수"]');
  } else {
    await clickJs(selOf(s.open));
  }
  await sleep(900);
  const st1 = await opened();
  await ev('history.back()');
  await sleep(900);
  const st2 = await opened();
  const where = await inApp();
  console.log('▶', s.name.padEnd(12), '| 연 뒤:', st1, '→ 뒤로:', st2, '|', where, NAV ? '⚠ ' + NAV : '');
  await shot('back-' + s.open);
}

// 스와이프: 설정 창의 머리에서 아래로
for (const s of [{ name: '설정', open: 'settings-open' }, { name: '알림', open: 'push-sheet' }]) {
  await boot();
  await clickJs('[data-act="' + s.open + '"]');
  await sleep(900);
  const b = await opened();
  const r = await swipeDown(null, 150);
  const a = await opened();
  console.log('▶ 당겨 닫기', s.name.padEnd(6), '|', b, '→', a, '|', await inApp());
  await shot('swipe-' + s.open);
}

await cdp('Browser.close').catch(() => {}); ch.kill();
await app.close(); await redis.close();
process.exit(0);
