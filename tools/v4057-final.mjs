// v40.57 — 라이브 최종 캡처: 공정표 · 손익관리 · 현장관리 · 현장일정 (PC·폰)
import { spawn } from 'node:child_process';
import fs from 'node:fs';
/* v40.58 — 관리자 비밀번호는 코드에 적지 않는다(공개 저장소). 실행할 때 HHAUZ_PIN 환경변수로 넣는다. */
const HH_PIN = process.env.HHAUZ_PIN || '';
if (!HH_PIN) { console.error('HHAUZ_PIN 환경변수가 필요합니다'); process.exit(1); }
/* 실제 사이트(운영 데이터)를 건드리는 스크립트 — HHAUZ_LIVE=1 일 때만 돈다. */
if (process.env.HHAUZ_LIVE !== '1') { console.error('실제 사이트용입니다. HHAUZ_LIVE=1 을 함께 주어야 실행됩니다.'); process.exit(1); }
const CHROME = '/workspace/tools/chrome/chrome-linux64/chrome';
const DBG = 9841;
const BASE = 'https://hhauz-schedule.vercel.app';
const PIN = HH_PIN;
const OUT = '/workspace/shots/v40.57-live';
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const env = Object.assign({}, process.env, { LD_LIBRARY_PATH: (process.env.LD_LIBRARY_PATH || '') + ':/workspace/tools/chrome/deps/usr/lib/x86_64-linux-gnu:/workspace/tools/libs2/usr/lib/x86_64-linux-gnu:/workspace/tools/chrome/deps/lib/x86_64-linux-gnu' });
const ch = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--window-size=1500,1000', '--user-data-dir=/workspace/tmp/v4057fin2' + Date.now(), '--remote-debugging-port=' + DBG, 'about:blank'], { env, stdio: 'ignore' });
let t; for (let i = 0; i < 160; i++) { try { const r = await fetch('http://127.0.0.1:' + DBG + '/json/list'); if (r.ok) { t = await r.json(); break; } } catch (e) {} await sleep(250); }
const ws = new WebSocket(t.find((x) => x.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let id = 0;
const cdp = (m, p) => new Promise((res, rej) => { const mid = ++id; const on = (e) => { let j; try { j = JSON.parse(e.data); } catch (_) { return; } if (j.id === mid) { ws.removeEventListener('message', on); j.error ? rej(new Error(m + ': ' + JSON.stringify(j.error))) : res(j.result); } }; ws.addEventListener('message', on); ws.send(JSON.stringify({ id: mid, method: m, params: p || {} })); });
await cdp('Page.enable'); await cdp('Runtime.enable');
let logs = [];
ws.addEventListener('message', (e) => { let j; try { j = JSON.parse(e.data); } catch (_) { return; } if (j.method === 'Runtime.exceptionThrown') { const d = j.params.exceptionDetails; logs.push(String((d.exception && d.exception.description) || d.text).slice(0, 200)); } });
const ev = async (x) => { try { const r = await cdp('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); return r.exceptionDetails ? 'ERR ' + String((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text).slice(0, 200) : r.result.value; } catch (e) { return 'NAV ' + e.message; } };
const shot = async (n) => { const c = await cdp('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(OUT + '/' + n + '.png', Buffer.from(c.data, 'base64')); console.log('shot', n); };
async function boot(w, h, mobile) {
  await cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: mobile ? 2 : 1, mobile });
  if (mobile) await cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await cdp('Page.navigate', { url: BASE + '/admin' }); await sleep(4200);
  await ev(`(function(){var i=document.querySelector('input[type=password], #spPin');if(i){i.value=${JSON.stringify(PIN)};i.dispatchEvent(new Event('input',{bubbles:true}))}var b=document.querySelector('[data-act=sp-pin-ok], #spGo, button[type=submit]');if(b)b.click();return 1})()`);
  await sleep(3000);
}
const report = {};
/* PC */
await boot(1440, 900, false);
await ev("(function(){state.tab='schedule';state.subTab='tasks';state.currentId=state.sites[0].id;render();return 1})()"); await sleep(1800);
await shot('02-pc-tasks');
report.pcTasks = await ev("(function(){var x=document.querySelector('.ptx-x'),s=document.querySelector('.ptx-tlscroll');return JSON.stringify({days:x&&x.style.getPropertyValue('--n'),colw:x&&x.style.getPropertyValue('--colw'),scrollW:s&&s.scrollWidth,clientW:s&&s.clientWidth,bars:document.querySelectorAll('.ptx-b').length,aways:document.querySelectorAll('.ptx-away').length})})()");
await ev("(function(){state.tab='finance';state.currentId=state.sites[0].id;render();return 1})()"); await sleep(1800);
await shot('13-pc-finance');
report.pcFinance = await ev("(function(){return JSON.stringify({order:[].slice.call(document.querySelectorAll('#view .fincard .fin-head b')).map(function(b){return b.textContent}), budget:!!document.querySelector('#finBudget'), form:!!document.querySelector('#finWrite .expadds')})})()");
await ev("(function(){state.tab='agenda';render();return 1})()"); await sleep(1800);
await shot('17-pc-agenda');
await ev("(function(){var b=document.querySelector('[data-nav=site], [data-act=edit-site]');if(b)b.click();return 1})()"); await sleep(1500);
await shot('18-pc-site');
/* 폰 */
await boot(390, 844, true);
await ev("(function(){state.tab='schedule';state.subTab='tasks';state.currentId=state.sites[0].id;render();return 1})()"); await sleep(1800);
await shot('21-m-tasks');
await ev("(function(){state.tab='finance';state.currentId=state.sites[0].id;render();return 1})()"); await sleep(1800);
await shot('29-m-finance');
await ev("(function(){state.tab='agenda';render();return 1})()"); await sleep(1800);
await shot('30-m-agenda');
await ev("(function(){var b=document.querySelector('[data-nav=site], [data-act=edit-site]');if(b)b.click();return 1})()"); await sleep(1600);
await shot('31-m-site');
report.mSite = await ev("(function(){var s=document.querySelector('.site-sheet');if(!s)return 'none';return JSON.stringify({h:Math.round(s.getBoundingClientRect().height),sh:s.scrollHeight,ch:s.clientHeight,top:Math.round(s.getBoundingClientRect().top),vh:innerHeight})})()");
report.errors = logs.slice(0, 6);
fs.writeFileSync(OUT + '/final-report.json', JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
await cdp('Browser.close').catch(() => {}); ch.kill();
process.exit(0);
