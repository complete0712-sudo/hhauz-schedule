// v40.60 — 라이브 캡처: 폰(390) 화면을 clip 으로 정확히 뜬다.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire('/workspace/tmp/hhauz-mock/node_modules/');
const WebSocket = require('ws');
const CHROME = '/workspace/tools/chrome/chrome-headless-shell-linux64/chrome-headless-shell';
const DBG = 9901;
const BASE = 'https://hhauz-schedule.vercel.app';
const PIN = process.env.HHAUZ_PIN || '7015';
const OUT = '/workspace/shots/v40.60-live';
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const env = Object.assign({}, process.env, { LD_LIBRARY_PATH: ':/workspace/tools/chrome/deps/usr/lib/x86_64-linux-gnu:/workspace/tools/libs2/usr/lib/x86_64-linux-gnu:/workspace/tools/chrome/deps/lib/x86_64-linux-gnu' });
const ch = spawn(CHROME, ['--no-sandbox', '--disable-gpu', '--window-size=390,900', '--user-data-dir=/workspace/tmp/v4060live' + Date.now(), '--remote-debugging-port=' + DBG, 'about:blank'], { env, stdio: 'ignore' });
let t;
for (let i = 0; i < 160; i++) { try { const r = await fetch('http://127.0.0.1:' + DBG + '/json/list'); if (r.ok) { t = await r.json(); break; } } catch (e) {} await sleep(250); }
const ws = new WebSocket(t.find((x) => x.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let id = 0;
const cdp = (m, p) => new Promise((res, rej) => { const mid = ++id; const on = (e) => { let j; try { j = JSON.parse(e.data.toString()); } catch (_) { return; } if (j.id === mid) { ws.removeEventListener('message', on); j.error ? rej(new Error(m + ': ' + JSON.stringify(j.error))) : res(j.result); } }; ws.addEventListener('message', on); ws.send(JSON.stringify({ id: mid, method: m, params: p || {} })); });
await cdp('Page.enable'); await cdp('Runtime.enable');
const ev = async (x) => { const r = await cdp('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); return r.exceptionDetails ? 'ERR ' + JSON.stringify(r.exceptionDetails).slice(0, 400) : r.result.value; };
const shot = async (n, h) => {
  const H = h || 844;
  const c = await cdp('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width: 390, height: H, scale: 1 } });
  fs.writeFileSync(OUT + '/' + n + '.png', Buffer.from(c.data, 'base64')); console.log('shot', n);
};
async function boot(w, h, mobile) {
  await cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 2, mobile });
  if (mobile) await cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await cdp('Page.navigate', { url: BASE + '/admin' }); await sleep(2500);
  await ev("(async function(){try{var rs=await navigator.serviceWorker.getRegistrations();for(var i=0;i<rs.length;i++)await rs[i].unregister();var ks=await caches.keys();for(var j=0;j<ks.length;j++)await caches.delete(ks[j]);}catch(e){}return 1})()");
  await cdp('Page.navigate', { url: BASE + '/admin' }); await sleep(3800);
  console.log('login ui', await ev("(function(){var i=document.getElementById('spPin');var b=document.getElementById('spSubmit');var f=document.getElementById('spLoginForm');return (i?'pin':'-')+' '+(b?'btn':'-')+' '+(f&&!f.hidden?'form':'hidden')})()"));
  await ev(`(function(){var i=document.getElementById('spPin');if(i){i.value=${JSON.stringify(PIN)};i.dispatchEvent(new Event('input',{bubbles:true}))}var f=document.getElementById('spLoginForm');if(f&&f.requestSubmit)f.requestSubmit();else{var b=document.getElementById('spSubmit');if(b)b.click();}return 1})()`);
  await sleep(3600);
  console.log('pin err', await ev("(function(){var e=document.getElementById('spErr');return e&&!e.hidden?e.textContent:'-'})()"));
  console.log('pin msg', await ev("(function(){var e=document.querySelector('.pin-msg,.err,.sp-msg');return e?e.textContent.slice(0,40):'-'})()"));
  console.log('version', await ev("(function(){var s=document.querySelector('link[href*=\"app.css\"]');return s?s.getAttribute('href'):'-'})()"), '| sites', await ev('state.sites.length'));
}
const go = async (js) => { const r = await ev(js); if (r !== 1) console.log('go>', r); await sleep(1400); };

await boot(390, 844, true);
await go("(function(){state.tab='agenda';state.canEdit=true;state.calSite='all';state.calView='month';state.calMonth='2026-12';state.calSel='2026-12-10';render();return 1})()");
await shot('m1-agenda', 844);
console.log('docW', await ev('document.documentElement.scrollWidth+"x"+document.documentElement.clientHeight'));
await go("(function(){state.calSite='all';state.calSel='2026-12-20';render();return 1})()");
await shot('m2-agenda-empty-day', 844);
await go("(function(){state.calView='week';render();return 1})()");
await go("(function(){state.calView='month';state.calMonth='2027-01';render();return 1})()");
await shot('m3-agenda-next-month', 844);
// 자재 고르기
await go("(function(){state.calMonth='2026-12';render();return 1})()");
await ev("(function(){state.currentId=state.sites[0].id;openMatPicker({mode:'slot',space:'living',item:'wallpaper'});return 1})()");
await sleep(3200);
await shot('m4-mat-picker', 844);
await ev("(function(){document.querySelectorAll('.overlay').forEach(function(o){o.hidden=true});state.matPick=null;return 1})()");
// 견적서
await go("(function(){state.tab='estimate';render();return 1})()");
await sleep(3000);
await shot('m5-estimate-list', 844);
console.log('est cards', await ev("(function(){return document.querySelectorAll('.est-card').length+' / stamp='+((document.querySelector('.ec-stamp')||{}).textContent||'-')})()"));
await ev("(function(){var c=document.querySelector('.est-card');if(c)c.click();return 1})()");
await sleep(3000);
await shot('m6-estimate-editor', 844);
console.log('editor', await ev("(function(){return 'draft='+!!EST.draft+' stamp='+((document.getElementById('estStamp')||{}).textContent||'-')+' qa='+((document.querySelector('.qa-bar')||{}).className||'-')})()"));
// 34평 가이드 (새 견적서)
await ev("(function(){estNew();EST.draft.pyeong='34평';renderView();qaGuideAdd();EST.space='에어컨';EST.open['에어컨']=true;renderView();window.scrollTo(0,0);return 1})()");
await sleep(2000);
await shot('m7-estimate-guide', 844);
console.log('guide items', await ev("(function(){return EST.draft.items.length+'개 · '+EST.draft.items.filter(function(l){return l.id==='e025'}).map(function(l){return l.name+' '+l.qty})[0]+' · 타일 '+EST.draft.items.filter(function(l){return /욕실 타일/.test(l.name)}).length+'종'})()"));
// PC
await boot(1440, 900, false);
await go("(function(){state.tab='agenda';state.canEdit=true;state.calSite='all';state.calView='month';state.calMonth='2026-12';state.calSel='2026-12-10';render();return 1})()");
await shot('pc1-agenda', 900);
await go("(function(){state.tab='tasks';state.currentId=state.sites[0].id;render();return 1})()");
await sleep(1200);
await shot('pc2-tasks-gantt', 900);
console.log('gantt', await ev("[].map.call(document.querySelectorAll('.ptx-bl'),function(x){return x.textContent}).slice(0,8).join(' | ')"));
await go("(function(){state.tab='estimate';render();return 1})()");
await shot('pc3-estimate-list', 900);

await cdp('Browser.close').catch(() => {}); ch.kill(); process.exit(0);
