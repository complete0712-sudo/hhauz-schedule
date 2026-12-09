// v40.57 — 라이브(hhauz-schedule.vercel.app) 실측: PC 1440×900 · 폰 390×844
//   스크린샷 shots/v40.57-live/ · 견적서 품목 체크표시 실제 클릭 확인
//   node --experimental-websocket tools/v4057-live.mjs
import { spawn } from 'node:child_process';
import fs from 'node:fs';

const CHROME = '/workspace/tools/chrome/chrome-linux64/chrome';
const DBG = 9741;
const BASE = 'https://hhauz-schedule.vercel.app';
/* v40.58 — 실제 사이트(운영 데이터)용 — HHAUZ_LIVE=1 일 때만 돈다. */
if (process.env.HHAUZ_LIVE !== '1') { console.error('실제 사이트용입니다. HHAUZ_LIVE=1 을 함께 주어야 실행됩니다.'); process.exit(1); }
const PIN = process.env.HHAUZ_PIN || '7015';
const OUT = '/workspace/shots/v40.57-live';
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const env = Object.assign({}, process.env, {
  LD_LIBRARY_PATH: (process.env.LD_LIBRARY_PATH || '') +
    ':/workspace/tools/chrome/deps/usr/lib/x86_64-linux-gnu:/workspace/tools/libs2/usr/lib/x86_64-linux-gnu:/workspace/tools/chrome/deps/lib/x86_64-linux-gnu'
});
const ch = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars',
  '--window-size=1500,1000', '--user-data-dir=/workspace/tmp/v4057live' + Date.now(), '--remote-debugging-port=' + DBG, 'about:blank'
], { env, stdio: 'ignore' });
let t;
for (let i = 0; i < 160; i++) { try { const r = await fetch('http://127.0.0.1:' + DBG + '/json/list'); if (r.ok) { t = await r.json(); break; } } catch (e) {} await sleep(250); }
const ws = new WebSocket(t.find((x) => x.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let id = 0;
const cdp = (m, p) => new Promise((res, rej) => {
  const mid = ++id;
  const on = (e) => { let j; try { j = JSON.parse(e.data); } catch (_) { return; } if (j.id === mid) { ws.removeEventListener('message', on); j.error ? rej(new Error(m + ': ' + JSON.stringify(j.error))) : res(j.result); } };
  ws.addEventListener('message', on);
  ws.send(JSON.stringify({ id: mid, method: m, params: p || {} }));
});
await cdp('Page.enable'); await cdp('Runtime.enable');
let logs = [];
ws.addEventListener('message', (e) => {
  let j; try { j = JSON.parse(e.data); } catch (_) { return; }
  if (j.method === 'Runtime.consoleAPICalled' && j.params.type === 'error') logs.push('console: ' + (j.params.args || []).map((a) => a.value || a.description || a.type).join(' ').slice(0, 160));
  if (j.method === 'Runtime.exceptionThrown') { const d = j.params.exceptionDetails; logs.push('exception: ' + String((d.exception && d.exception.description) || d.text).slice(0, 240)); }
});
const ev = async (x) => {
  try {
    const r = await cdp('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true });
    return r.exceptionDetails ? 'ERR ' + String((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text).slice(0, 160) : r.result.value;
  } catch (e) { return 'NAV ' + String(e.message || e); }
};
const shot = async (n) => { const c = await cdp('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(OUT + '/' + n + '.png', Buffer.from(c.data, 'base64')); console.log('shot', n); };
const clickAt = async (sel) => {
  const box = await ev(`(function(){var e=document.querySelector(${JSON.stringify(sel)});if(!e)return 'none';var r=e.getBoundingClientRect();return JSON.stringify({x:r.left+r.width/2,y:r.top+r.height/2})})()`);
  if (box === 'none' || String(box).startsWith('ERR')) return box;
  const b = JSON.parse(box);
  await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: b.x, y: b.y, button: 'left', clickCount: 1, pointerType: 'mouse' });
  await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: b.x, y: b.y, button: 'left', clickCount: 1, pointerType: 'mouse' });
  return 'ok';
};
const metrics = () => ev(`(function(){return JSON.stringify({vw:innerWidth,docW:document.documentElement.scrollWidth,h:document.documentElement.scrollHeight,ver:(document.querySelector('script[src*="app-core"]')||{}).src})})()`);

async function boot(w, h, mobile) {
  await cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: mobile ? 2 : 1, mobile });
  if (mobile) await cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await cdp('Page.navigate', { url: BASE + '/admin' });
  await sleep(4200);
  const r = await ev(`(function(){var i=document.querySelector('input[type=password], #spPin');
    if(i){i.value=${JSON.stringify(PIN)};i.dispatchEvent(new Event('input',{bubbles:true}))}
    var b=document.querySelector('[data-act=sp-pin-ok], #spGo, button[type=submit]');if(b)b.click();return 1})()`);
  await sleep(3000);
  return ev("JSON.stringify({canEdit:(typeof state!=='undefined')&&state.canEdit,sites:(typeof state!=='undefined'?(state.sites||[]).length:-1)})");
}

const pc = { name: 'pc', w: 1440, h: 900, mobile: false };
const mo = { name: 'm', w: 390, h: 844, mobile: true };
const out = {};

/* ---------- PC ---------- */
out.pcBoot = await boot(pc.w, pc.h, pc.mobile);
await ev("(function(){state.tab='home';render();window.scrollTo(0,0);return 1})()"); await sleep(1600); await shot('01-pc-dashboard');
await ev("(function(){state.tab='schedule';state.subTab='tasks';state.currentId=state.sites[0].id;render();return 1})()"); await sleep(1800); await shot('02-pc-tasks'); out.pcTasks = await metrics();
await ev("(function(){var r=document.querySelectorAll('.ptx-r')[3];if(r)r.click();return 1})()"); await sleep(1400); await shot('03-pc-task-popup');
await ev("(function(){var b=document.querySelector('[data-act=cancel-edit]');if(b)b.click();return 1})()"); await sleep(800);
await ev("(function(){state.tab='finish';render();return 1})()"); await sleep(2200); await shot('04-pc-finish');
await ev("(function(){state.tab='estimate';EST.view='list';render();return 1})()"); await sleep(2200); await shot('05-pc-estimate');
const hasEst = await ev("(function(){return document.querySelectorAll('[data-act=est-open]').length})()");
out.pcEstimates = hasEst;
let created = false;
if (hasEst > 0) { await ev("(function(){document.querySelector('[data-act=est-open]').click();return 1})()"); }
else { await ev("(function(){estNew();return 1})()"); created = true; }
await sleep(2400);
await ev("(function(){EST.tab='items';renderView();return 1})()"); await sleep(1200); await shot('06-pc-est-items');
/* 품목 체크표시 클릭 실측 */
out.pcToggle = await ev(`(function(){
  var picks=[].slice.call(document.querySelectorAll('.est-row.off [data-act=est-toggle-pick]')).slice(0,2);
  picks.forEach(function(b){ b.click(); });
  return JSON.stringify({picked:picks.length, items:(EST.draft.items||[]).length});
})()`);
await sleep(1200);
const pBefore = await ev("(function(){return JSON.stringify({items:(EST.draft.items||[]).length, total:(document.getElementById('estSum')||{}).innerText})})()");
await shot('07-pc-est-picked');
const pClick = await clickAt('.est-row.on .est-ck');
await sleep(1200);
const pAfter = await ev("(function(){return JSON.stringify({items:(EST.draft.items||[]).length, total:(document.getElementById('estSum')||{}).innerText})})()");
out.pcCheck = { before: pBefore, click: pClick, after: pAfter };
await shot('08-pc-est-uncheck');
await ev("(function(){EST.tab='sum';renderView();return 1})()"); await sleep(900); await shot('09-pc-est-sum');
await ev("(function(){EST.tab='doc';renderView();return 1})()"); await sleep(1000); await shot('10-pc-est-doc');
if (created) { await ev("(function(){EST.tab='items';estDel(EST.id);return 1})()"); await sleep(1200); }
await ev("(function(){state.tab='schedule';state.subTab='contract';state.currentId=state.sites[0].id;render();return 1})()"); await sleep(1600); await shot('11-pc-contract');
await ev("(function(){state.subTab='changes';render();return 1})()"); await sleep(1400); await shot('12-pc-changes');
await ev("(function(){state.tab='finance';state.currentId=state.sites[0].id;render();return 1})()"); await sleep(1800); await shot('13-pc-finance');
await ev("(function(){state.tab='schedule';state.subTab='as';render();return 1})()"); await sleep(1500); await shot('14-pc-as');
await ev("(function(){state.tab='contacts';render();return 1})()"); await sleep(1500); await shot('15-pc-contacts');
await ev("(function(){state.tab='team';render();return 1})()"); await sleep(1500); await shot('16-pc-team');
await ev("(function(){state.tab='agenda';render();return 1})()"); await sleep(1500); await shot('17-pc-agenda');
out.pcErrors = logs.slice(0, 10);

/* ---------- 모바일 ---------- */
logs = [];
out.mBoot = await boot(mo.w, mo.h, mo.mobile);
await ev("(function(){state.tab='home';render();window.scrollTo(0,0);return 1})()"); await sleep(1500); await shot('20-m-home');
await ev("(function(){state.tab='schedule';state.subTab='tasks';state.currentId=state.sites[0].id;render();return 1})()"); await sleep(1800); await shot('21-m-tasks'); out.mTasks = await metrics();
await ev("(function(){var r=document.querySelectorAll('.ptx-r')[3];if(r)r.click();return 1})()"); await sleep(1400); await shot('22-m-task-popup');
await ev("(function(){var b=document.querySelector('[data-act=cancel-edit]');if(b)b.click();return 1})()"); await sleep(900);
await ev("(function(){state.tab='finish';render();return 1})()"); await sleep(2000); await shot('23-m-finish');
await ev("(function(){state.tab='estimate';EST.view='list';render();return 1})()"); await sleep(2000); await shot('24-m-estimate');
const mHasEst = await ev("(function(){return document.querySelectorAll('[data-act=est-open]').length})()");
out.mEstimates = mHasEst;
let mCreated = false;
if (mHasEst > 0) { await ev("(function(){document.querySelector('[data-act=est-open]').click();return 1})()"); }
else { await ev("(function(){estNew();return 1})()"); mCreated = true; }
await sleep(2400);
await ev("(function(){EST.tab='items';renderView();window.scrollTo(0,0);return 1})()"); await sleep(1200); await shot('25-m-est-items');
out.mToggle = await ev(`(function(){
  var picks=[].slice.call(document.querySelectorAll('.est-row.off [data-act=est-toggle-pick]')).slice(0,2);
  picks.forEach(function(b){ b.click(); });
  return JSON.stringify({picked:picks.length, items:(EST.draft.items||[]).length});
})()`);
await sleep(1200);
const mBefore = await ev("(function(){return JSON.stringify({items:(EST.draft.items||[]).length, total:(document.getElementById('estSum')||{}).innerText})})()");
const mClick = await clickAt('.est-row.on .est-ck');
await sleep(1200);
const mAfter = await ev("(function(){return JSON.stringify({items:(EST.draft.items||[]).length, total:(document.getElementById('estSum')||{}).innerText})})()");
out.mCheck = { before: mBefore, click: mClick, after: mAfter };
await shot('26-m-est-uncheck');
await ev("(function(){EST.tab='doc';renderView();window.scrollTo(0,0);return 1})()"); await sleep(1000); await shot('27-m-est-doc');
if (mCreated) { await ev("(function(){EST.tab='items';estDel(EST.id);return 1})()"); await sleep(1200); }
await ev("(function(){state.tab='schedule';state.subTab='as';state.currentId=state.id||state.sites[0].id;render();return 1})()"); await sleep(1500); await shot('28-m-as');
await ev("(function(){state.tab='finance';state.currentId=state.sites[0].id;render();return 1})()"); await sleep(1600); await shot('29-m-finance');
out.mErrors = logs.slice(0, 10);

fs.writeFileSync(OUT + '/live-report.json', JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 2));
await cdp('Browser.close').catch(() => {});
ch.kill();
process.exit(0);
