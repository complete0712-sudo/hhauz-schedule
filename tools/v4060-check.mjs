// v40.60 — 로컬 목 서버로 전체일정·공정표·자재·견적서 화면을 캡처한다 (CDP + ws).
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire('/workspace/tmp/hhauz-mock/node_modules/');
const WebSocket = require('ws');

const CHROME = '/workspace/tools/chrome/chrome-headless-shell-linux64/chrome-headless-shell';
const DBG = 9881;
const BASE = 'http://127.0.0.1:8899';
const OUT = "/workspace/shots/v40.60-live/mobile";
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const env = Object.assign({}, process.env, { LD_LIBRARY_PATH: (process.env.LD_LIBRARY_PATH || '') + ':/workspace/tools/chrome/deps/usr/lib/x86_64-linux-gnu:/workspace/tools/libs2/usr/lib/x86_64-linux-gnu:/workspace/tools/chrome/deps/lib/x86_64-linux-gnu' });

const srv = spawn('/workspace/.node/node-v20.18.1-linux-x64/bin/node', ['/workspace/repo-hhauz/tools/v4060-mock.mjs'], { env, stdio: ['ignore', 'pipe', 'pipe'] });
await sleep(900);
const ch = spawn(CHROME, ['--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--window-size=1500,1000', '--user-data-dir=/workspace/tmp/v4060l' + Date.now(), '--remote-debugging-port=' + DBG, 'about:blank'], { env, stdio: 'ignore' });
let t;
for (let i = 0; i < 160; i++) { try { const r = await fetch('http://127.0.0.1:' + DBG + '/json/list'); if (r.ok) { t = await r.json(); break; } } catch (e) {} await sleep(250); }
const ws = new WebSocket(t.find((x) => x.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let id = 0;
const cdp = (m, p) => new Promise((res, rej) => { const mid = ++id; const on = (e) => { let j; try { j = JSON.parse(e.data.toString()); } catch (_) { return; } if (j.id === mid) { ws.removeEventListener('message', on); j.error ? rej(new Error(m + ': ' + JSON.stringify(j.error))) : res(j.result); } }; ws.addEventListener('message', on); ws.send(JSON.stringify({ id: mid, method: m, params: p || {} })); });
await cdp('Page.enable'); await cdp('Runtime.enable');
const ev = async (x) => { try { const r = await cdp('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); return r.exceptionDetails ? 'ERR ' + JSON.stringify(r.exceptionDetails).slice(0, 500) : r.result.value; } catch (e) { return 'NAV ' + e.message; } };
const shot = async (n) => { const c = await cdp('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true }); fs.writeFileSync(OUT + '/' + n + '.png', Buffer.from(c.data, 'base64')); console.log('shot', n); };

async function boot(w, h, mobile) {
  await cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: mobile ? 2 : 1, mobile });
  if (mobile) await cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await cdp('Page.navigate', { url: BASE + '/admin' }); await sleep(1800);
  /* 옛 화면이 서비스워커 캐시에서 나오지 않게 비운 뒤 새로 연다. */
  await ev("(async function(){try{var rs=await navigator.serviceWorker.getRegistrations();for(var i=0;i<rs.length;i++)await rs[i].unregister();var ks=await caches.keys();for(var j=0;j<ks.length;j++)await caches.delete(ks[j]);}catch(e){}return 1})()");
  await cdp('Page.navigate', { url: BASE + '/admin' }); await sleep(3600);
  await ev(`(function(){var i=document.querySelector('input[type=password], #spPin');if(i){i.value='7015';i.dispatchEvent(new Event('input',{bubbles:true}))}var b=document.querySelector('[data-act=sp-pin-ok], #spGo, button[type=submit]');if(b)b.click();return 1})()`);
  await sleep(2600);
  console.log('sites', await ev('state.sites.length + " sites / " + state.estimates.length + " est"'));
}
async function go(js) { const r = await ev(js); if (r !== 1 && r !== '1') console.log('go>', r); await sleep(900); }

await boot(390, 844, true);
// 전체일정 — 6현장/48+
await go("(function(){state.tab='agenda';state.canEdit=true;state.calSite='all';state.calView='month';state.calMonth='2026-12';state.calSel='2026-12-10';render();return 1})()");
await shot('m1-agenda-6sites');
// 하루 5개 겹침 → +N
await go("(function(){state.calSite='s1';state.calSel='2026-12-10';render();return 1})()");
await shot('m2-agenda-overlap');
// 일정 없는 날
await go("(function(){state.calSel='2026-12-20';render();return 1})()");
await shot('m3-agenda-empty');
// 월 변경
await go("(function(){state.calMonth='2027-01';state.calSel='2027-01-05';state.calSite='all';render();return 1})()");
await shot('m4-agenda-nextmonth');
// 주간
await go("(function(){state.calView='week';state.calMonth='2026-12';state.calSel='2026-12-10';render();return 1})()");
await shot('m5-agenda-week');
const sc = await ev("(function(){var d=document.documentElement;return d.scrollWidth+'/'+d.clientWidth})()");
console.log('mobile scrollWidth/clientWidth', sc);

// 자재 고르기 (모바일)
await ev("(function(){state.calView='month';state.tab='sites';state.currentId='s1';render();return 1})()");
await sleep(600);
await ev("(function(){openMatPicker({mode:'slot',space:'living',item:'wallpaper'});return 1})()");
await sleep(2600);
await shot('m6-mat-picker');
const pick = await ev("(function(){var b=document.querySelector('#matSheetBody .mp-pick');return b? (b.querySelectorAll('.mp-frow').length+' rows / '+b.querySelectorAll('.mp-card').length+' cards') : 'NO PICKER'})()");
console.log('picker', pick);
// 견적서 목록
await ev("(function(){document.querySelectorAll('.overlay').forEach(function(o){o.hidden=true});state.matPick=null;state.tab='estimate';render();return 1})()");
await sleep(4500);
await shot('m7-estimate-list');
// 견적서 편집
await ev("(function(){estOpenEditor('est_demo2');return 1})()");
await sleep(2600);
await shot('m8-estimate-editor');
const stamp = await ev("(function(){var s=document.getElementById('estStamp');return s? s.textContent : 'NO STAMP'})()");
const qa = await ev("(function(){var q=document.querySelector('.qa-bar');return q? q.className+' | '+q.textContent.slice(0,80).replace(/\\s+/g,' ') : 'NO QA'})()");
console.log('stamp', stamp); console.log('qa', qa);
// 자동 산출 정지
await ev("(function(){var b=document.querySelector('[data-act=est-qa-toggle][data-on=\\'0\\']');if(b)b.click();return 1})()");
await sleep(1200);
await shot('m9-estimate-qa-paused');
console.log('qa paused', await ev("(function(){var q=document.querySelector('.qa-bar');return q? q.className : 'NO QA'})()"));

await boot(1440, 1000, false);
await go("(function(){state.tab='agenda';state.canEdit=true;state.calSite='all';state.calView='month';state.calMonth='2026-12';state.calSel='2026-12-10';render();return 1})()");
await shot('pc1-agenda-6sites');
await go("(function(){state.calSite='s1';state.calSel='2026-12-10';render();return 1})()");
await shot('pc2-agenda-overlap');
// 공정표 (간트) — s1
await go("(function(){state.tab='tasks';state.currentId='s1';state.taskView='table';render();return 1})()");
await sleep(1200);
await shot('pc3-tasks-gantt');
const bar = await ev("(function(){var ls=document.querySelectorAll('.ptx-bl');var out=[];for(var i=0;i<Math.min(6,ls.length);i++)out.push(ls[i].textContent);return out.join(' | ')})()");
console.log('gantt labels', bar);
await go("(function(){state.tab='estimate';render();return 1})()");
await shot('pc4-estimate-list');

await cdp('Browser.close').catch(() => {}); ch.kill(); srv.kill(); process.exit(0);
