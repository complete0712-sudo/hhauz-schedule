// v40.57 — 폰에서 방금 담은 품목(e015)의 체크표시를 터치로 빼서 원상복구
import { spawn } from 'node:child_process';
import fs from 'node:fs';
/* v40.58 — 관리자 비밀번호는 코드에 적지 않는다(공개 저장소). 실행할 때 HHAUZ_PIN 환경변수로 넣는다. */
const HH_PIN = process.env.HHAUZ_PIN || '';
if (!HH_PIN) { console.error('HHAUZ_PIN 환경변수가 필요합니다'); process.exit(1); }
/* 실제 사이트(운영 데이터)를 건드리는 스크립트 — HHAUZ_LIVE=1 일 때만 돈다. */
if (process.env.HHAUZ_LIVE !== '1') { console.error('실제 사이트용입니다. HHAUZ_LIVE=1 을 함께 주어야 실행됩니다.'); process.exit(1); }
const CHROME = '/workspace/tools/chrome/chrome-linux64/chrome';
const DBG = 9781;
const BASE = 'https://hhauz-schedule.vercel.app';
const PIN = HH_PIN;
const OUT = '/workspace/shots/v40.57-live';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const env = Object.assign({}, process.env, { LD_LIBRARY_PATH: (process.env.LD_LIBRARY_PATH || '') + ':/workspace/tools/chrome/deps/usr/lib/x86_64-linux-gnu:/workspace/tools/libs2/usr/lib/x86_64-linux-gnu:/workspace/tools/chrome/deps/lib/x86_64-linux-gnu' });
const ch = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--window-size=500,1000', '--user-data-dir=/workspace/tmp/v4057live5' + Date.now(), '--remote-debugging-port=' + DBG, 'about:blank'], { env, stdio: 'ignore' });
let t; for (let i = 0; i < 160; i++) { try { const r = await fetch('http://127.0.0.1:' + DBG + '/json/list'); if (r.ok) { t = await r.json(); break; } } catch (e) {} await sleep(250); }
const ws = new WebSocket(t.find((x) => x.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let id = 0;
const cdp = (m, p) => new Promise((res, rej) => { const mid = ++id; const on = (e) => { let j; try { j = JSON.parse(e.data); } catch (_) { return; } if (j.id === mid) { ws.removeEventListener('message', on); j.error ? rej(new Error(m + ': ' + JSON.stringify(j.error))) : res(j.result); } }; ws.addEventListener('message', on); ws.send(JSON.stringify({ id: mid, method: m, params: p || {} })); });
await cdp('Page.enable'); await cdp('Runtime.enable');
const ev = async (x) => { try { const r = await cdp('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); return r.exceptionDetails ? 'ERR ' + String((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text).slice(0, 160) : r.result.value; } catch (e) { return 'NAV ' + String(e.message || e); } };
const shot = async (n) => { const c = await cdp('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(OUT + '/' + n + '.png', Buffer.from(c.data, 'base64')); console.log('shot', n); };
const st = () => ev(`(function(){var c=EST.draft;return JSON.stringify({items:(c.items||[]).length,supply:estCalc(c).supply,total:estCalc(c).total,save:(document.getElementById('estSaveState')||{}).textContent||''})})()`);
await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
await cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
await cdp('Page.navigate', { url: BASE + '/admin' });
await sleep(4200);
await ev(`(function(){var i=document.querySelector('input[type=password], #spPin');if(i){i.value=${JSON.stringify(PIN)};i.dispatchEvent(new Event('input',{bubbles:true}))}var b=document.querySelector('[data-act=sp-pin-ok], #spGo, button[type=submit]');if(b)b.click();return 1})()`);
await sleep(3000);
await ev("(function(){state.tab='estimate';EST.view='list';render();return 1})()");
await sleep(2400);
await ev("(function(){var cs=document.querySelectorAll('[data-act=est-open]');for(var i=0;i<cs.length;i++){if((cs[i].innerText||'').indexOf('품목 22')>=0){cs[i].click();return 1}}return 0})()");
await sleep(2800);
await ev("(function(){EST.tab='items';renderView();return 1})()");
await sleep(1400);
console.log('before', await st());
console.log('rows', await ev("(function(){return JSON.stringify([].slice.call(document.querySelectorAll('.est-row.on')).map(function(r){return r.getAttribute('data-est-item-row')+':'+(r.querySelector('.est-n b')||{}).textContent}).slice(-4))})()"));
const target = await ev("(function(){var rows=[].slice.call(document.querySelectorAll('.est-row.on'));for(var i=0;i<rows.length;i++){var b=rows[i].querySelector('.est-n b');if(b&&b.textContent.indexOf('발코니')>=0){rows[i].setAttribute('data-t','rm');return rows[i].getAttribute('data-est-item-row')}}return 'none'})()");
console.log('target', target);
const box = JSON.parse(await ev("(function(){var e=document.querySelector('[data-t=\"rm\"] .est-ck');if(!e)return 'null';e.scrollIntoView({block:'center'});var r=e.getBoundingClientRect();return JSON.stringify({x:r.left+r.width/2,y:r.top+r.height/2})})()"));
await sleep(500);
const b2 = JSON.parse(await ev("(function(){var e=document.querySelector('[data-t=\"rm\"] .est-ck');var r=e.getBoundingClientRect();return JSON.stringify({x:r.left+r.width/2,y:r.top+r.height/2})})()"));
const pt = [{ x: b2.x, y: b2.y, radiusX: 8, radiusY: 8, force: 1, id: 1 }];
await cdp('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt });
await sleep(70);
await cdp('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
await sleep(3000);
console.log('after', await st());
await shot('39-m-est-checkbox-removed-final');
await cdp('Browser.close').catch(() => {});
ch.kill();
process.exit(0);
