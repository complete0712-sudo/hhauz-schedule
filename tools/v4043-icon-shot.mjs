// v40.43 — 마감재 리스트 `필름` 아이콘이 `도배`(롤러)와 다르게 보이는지 PC·모바일 스크린샷.
//   실행: /workspace/.tools/node-v22.14.0-linux-x64/bin/node tools/v4043-icon-shot.mjs
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { startApp } from '../tests/helpers/app-server.mjs';

const CHROME = '/workspace/tools/chrome/chrome-linux64/chrome';
const DBG = 9501;
const OUT = '/workspace/shots/v40.43-icons';
fs.mkdirSync(OUT, { recursive: true });
const env = Object.assign({}, process.env, {
  LD_LIBRARY_PATH: (process.env.LD_LIBRARY_PATH || '') +
    ':/workspace/tools/chrome/deps/usr/lib/x86_64-linux-gnu:/workspace/tools/libs2/usr/lib/x86_64-linux-gnu:/workspace/tools/chrome/deps/lib/x86_64-linux-gnu'
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const app = await startApp({ env: { EDIT_PIN: '7015' } });
const post = async (p, b) => (await fetch(app.url + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) })).json();
const T = (await post('/api/schedule', { action: 'login', pin: '7015' })).token;

const chrome = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars',
  '--user-data-dir=/tmp/cdp-v4043ic-' + DBG, '--remote-debugging-port=' + DBG, '--window-size=1500,1000', 'about:blank'
], { env, stdio: ['ignore', 'ignore', 'inherit'] });
async function targets() { for (let i = 0; i < 200; i++) { try { const r = await fetch('http://127.0.0.1:' + DBG + '/json/list'); if (r.ok) return await r.json(); } catch (e) {} await sleep(250); } throw new Error('no devtools'); }
let id = 0;
const cdp = (ws, method, params) => new Promise((res, rej) => {
  const mid = ++id;
  const on = (ev) => { let m; try { m = JSON.parse(ev.data); } catch (e) { return; } if (m.id === mid) { ws.removeEventListener('message', on); m.error ? rej(new Error(JSON.stringify(m.error))) : res(m.result); } };
  ws.addEventListener('message', on); ws.send(JSON.stringify({ id: mid, method, params: params || {} }));
});
const page = (await targets()).find((t) => t.type === 'page');
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
const evalJs = async (e) => { const r = await cdp(ws, 'Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true }); return r.exceptionDetails ? { __err: r.exceptionDetails.text } : r.result.value; };
await cdp(ws, 'Page.enable'); await cdp(ws, 'Runtime.enable');

await cdp(ws, 'Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
await cdp(ws, 'Page.navigate', { url: app.url + '/admin' });
await sleep(2500);
await evalJs(`localStorage.setItem('hhauz:edit-token', ${JSON.stringify(T)}); 'ok'`);
await cdp(ws, 'Page.navigate', { url: app.url + '/admin' });
await sleep(6500);
await evalJs(`(function(){ var s=(state.sites||[])[0]; if(!s) return ''; state.currentSiteId=s.id; try{ selectSite(s.id); }catch(e){} return s.id; })()`);
await sleep(1200);
await evalJs(`(async function(){ try{ await loadMaterials(); }catch(e){} return 'ok'; })()`);
await sleep(600);
await evalJs(`(function(){ state.tab='finish'; state.finSpace='living'; state.finCat=''; render(); return 'ok'; })()`);
await sleep(1600);

const grab = async (name, sel) => {
  const rect = await evalJs(`(function(){ var e=document.querySelector(${JSON.stringify(sel)}); if(!e) return ''; var r=e.getBoundingClientRect(); return JSON.stringify({x:Math.max(0,r.left-6),y:Math.max(0,r.top-6),w:Math.min(innerWidth,r.width+12),h:Math.min(innerHeight-r.top+6,r.height+12)}); })()`);
  if (!rect) { console.log('no rect', name, sel); return; }
  const r = JSON.parse(rect);
  const cap = await cdp(ws, 'Page.captureScreenshot', { format: 'png', clip: { x: r.x, y: r.y, width: r.w, height: r.h, scale: 2 } });
  fs.writeFileSync(OUT + '/' + name + '.png', Buffer.from(cap.data, 'base64'));
  console.log('shot', name, JSON.stringify(r));
};
const full = async (name) => { const cap = await cdp(ws, 'Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(OUT + '/' + name + '.png', Buffer.from(cap.data, 'base64')); };

const icons = await evalJs(`(function(){
  var out=[];
  document.querySelectorAll('.fxp-k, .fx-cat-main').forEach(function(b){
    var t=b.querySelector('b, .fx-cat-t'); out.push({ t: t ? t.textContent.trim().slice(0,12) : '', svg: (b.querySelector('.fxi svg, .fx-cat-ic svg')||{}).outerHTML || '' });
  });
  return JSON.stringify(out.slice(0,14));
})()`);
console.log('icons', String(icons).slice(0, 900));
await full('pc-finish-living');
await grab('pc-kind-chips', '.fxp-kstrip');
await grab('pc-cat-cards', '.fx-cats, .fx-catlist, .fx-grid2');

/* 공간 상세(카드 목록)도 */
await evalJs(`(function(){ try{ state.finDetail='living'; state.finCat=''; render(); }catch(e){} return 'ok'; })()`);
await sleep(1400);
await full('pc-space-detail');
await grab('pc-detail-cats', '.fxv-cats, .fx-cat-list, .fxcats');

/* 모바일 390 */
await cdp(ws, 'Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
await evalJs(`(function(){ state.finDetail=''; state.finSpace='living'; state.finCat=''; state.tab='finish'; render(); window.scrollTo(0,0); return 'ok'; })()`);
await sleep(1600);
await full('mo-finish-living');
await grab('mo-kind-chips', '.fxp-kstrip');
const icons2 = await evalJs(`(function(){
  var out=[];
  document.querySelectorAll('.fxp-k').forEach(function(b){ var t=b.querySelector('b'); out.push((t?t.textContent.trim():'') + (b.querySelector('svg') ? ' svg' : '')); });
  return JSON.stringify(out);
})()`);
console.log('mobile kinds', icons2);

await app.close(); chrome.kill('SIGKILL'); process.exit(0);
