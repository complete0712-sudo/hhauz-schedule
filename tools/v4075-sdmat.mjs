// v40.75 점검 — 마감재 화면의 `메테리얼 적용`(sd-mat) 버튼이 실제로 그려지는지, 누르면 설정 화면이 열리는지.
//   node --experimental-websocket tools/v4075-sdmat.mjs
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const CHROME = '/workspace/tools/chrome/chrome-linux64/chrome';
const BASE = process.env.BASE || 'https://hhauz-schedule.vercel.app';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const PLAN_DIR = fs.readdirSync('/workspace/handoffs').filter((d) => d.indexOf('v40-73') >= 0)[0];
const PIN = (fs.readFileSync(path.join('/workspace/handoffs', PLAN_DIR, 'plan.md'), 'utf8').match(/PIN `(\d{4,8})`/) || [])[1];

const DBG = 9761;
const env = Object.assign({}, process.env, { LD_LIBRARY_PATH: (process.env.LD_LIBRARY_PATH || '') + ':/workspace/tools/chrome/deps/usr/lib/x86_64-linux-gnu:/workspace/tools/libs2/usr/lib/x86_64-linux-gnu:/workspace/tools/chrome/deps/lib/x86_64-linux-gnu' });
const ch = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--window-size=1460,1000', '--user-data-dir=/tmp/v4075sd' + Date.now(), '--remote-debugging-port=' + DBG, 'about:blank'], { env, stdio: 'ignore' });
let t = null;
for (let i = 0; i < 150; i++) { try { const r = await fetch('http://127.0.0.1:' + DBG + '/json/list'); if (r.ok) { t = await r.json(); break; } } catch (e) {} await sleep(200); }
const ws = new WebSocket(t.find((x) => x.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let id = 0;
const cdp = (m, p) => new Promise((res, rej) => { const mid = ++id; const on = (e) => { let j; try { j = JSON.parse(e.data); } catch (_) { return; } if (j.id === mid) { ws.removeEventListener('message', on); j.error ? rej(j.error) : res(j.result); } }; ws.addEventListener('message', on); ws.send(JSON.stringify({ id: mid, method: m, params: p || {} })); });
await cdp('Page.enable'); await cdp('Runtime.enable');
const ev = async (x) => { const r = await cdp('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); return r.exceptionDetails ? { err: String((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text).slice(0, 300) } : r.result.value; };

try {
  await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await cdp('Page.navigate', { url: BASE + '/admin' });
  await sleep(4200);
  await ev("(function(){var i=document.querySelector('#spPin, input[type=password]'); if(!i) return 0; i.value='" + PIN + "'; i.dispatchEvent(new Event('input',{bubbles:true})); var b=document.querySelector('[data-act=sp-pin-ok], #spGo, button[type=submit]'); if(b) b.click(); return 1})()");
  await sleep(5200);
  console.log('sdmAllow:', await ev("(function(){try{return String(sdmAllow())}catch(e){return 'err:'+e.message}})()"));
  await ev("(function(){state.tab='finish'; state.finSpace=''; state.finFocus=''; state.finCat=''; render(); window.scrollTo(0,0); return 1})()");
  await sleep(1600);
  console.log('grid:', await ev("JSON.stringify({grid:document.querySelectorAll('.fx-grid9').length, cards:document.querySelectorAll('.fx-spc').length, sdmat:document.querySelectorAll('[data-act=\"sd-mat\"]').length, tab:state.tab, finSpace:state.finSpace, fx:Object.keys(state).filter(function(k){return k.indexOf('fx')===0}).map(function(k){return k+'='+JSON.stringify(state[k])}), top:(document.querySelector('#view')||{innerText:''}).innerText.slice(0,160)})"));
  /* 공간 보기(pick) — 공간 카드/상세에 `메테리얼 적용` 버튼이 있다 */
  await ev("(function(){state.finView='pick'; state.finDetail=''; state.finSpace=''; render(); window.scrollTo(0,0); return 1})()");
  await sleep(1200);
  console.log('pick view:', await ev("JSON.stringify({cards:document.querySelectorAll('.fx-spc').length, grid:document.querySelectorAll('.fx-grid9').length, sdmat:document.querySelectorAll('[data-act=\"sd-mat\"]').length})"));
  await sleep(1200);
  console.log('detail:', await ev("JSON.stringify({sdmat:document.querySelectorAll('[data-act=\"sd-mat\"]').length, labels:[].map.call(document.querySelectorAll('[data-act=\"sd-mat\"]'),function(e){return e.textContent.trim()}), hero:(document.querySelector('.fx-hero2')||{innerText:''}).innerText.slice(0,60)})"));
  const clicked = await ev("(function(){var b=document.querySelector('[data-act=\"sd-mat\"]'); if(!b) return 'none'; var k=b.getAttribute('data-space'); b.click(); return k;})()");
  await sleep(900);
  console.log('click:', clicked, await ev("JSON.stringify({sheet:(document.getElementById('pprOverlay')||{}).hidden===false, title:(document.querySelector('.ppr-h b')||{textContent:''}).textContent, space:state.pprSpace})"));
  const c = await cdp('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync('/workspace/shots/v40.75-live/m-sdmat-settings.png', Buffer.from(c.data, 'base64'));
  console.log('shot m-sdmat-settings');
} catch (e) {
  console.log('ERR', e && (e.message || e));
} finally {
  try { ws.close(); } catch (e) {}
  try { ch.kill('SIGKILL'); } catch (e) {}
  console.log('done');
}
