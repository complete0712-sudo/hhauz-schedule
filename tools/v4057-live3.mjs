// v40.57 — 라이브 견적서 원상복구 + 품목 체크표시 양방향 실측
//   node --experimental-websocket tools/v4057-live3.mjs
import { spawn } from 'node:child_process';
import fs from 'node:fs';
/* v40.58 — 관리자 비밀번호는 코드에 적지 않는다(공개 저장소). 실행할 때 HHAUZ_PIN 환경변수로 넣는다. */
const HH_PIN = process.env.HHAUZ_PIN || '';
if (!HH_PIN) { console.error('HHAUZ_PIN 환경변수가 필요합니다'); process.exit(1); }
/* 실제 사이트(운영 데이터)를 건드리는 스크립트 — HHAUZ_LIVE=1 일 때만 돈다. */
if (process.env.HHAUZ_LIVE !== '1') { console.error('실제 사이트용입니다. HHAUZ_LIVE=1 을 함께 주어야 실행됩니다.'); process.exit(1); }

const CHROME = '/workspace/tools/chrome/chrome-linux64/chrome';
const DBG = 9761;
const BASE = 'https://hhauz-schedule.vercel.app';
const PIN = HH_PIN;
const OUT = '/workspace/shots/v40.57-live';
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const env = Object.assign({}, process.env, {
  LD_LIBRARY_PATH: (process.env.LD_LIBRARY_PATH || '') +
    ':/workspace/tools/chrome/deps/usr/lib/x86_64-linux-gnu:/workspace/tools/libs2/usr/lib/x86_64-linux-gnu:/workspace/tools/chrome/deps/lib/x86_64-linux-gnu'
});
const ch = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars',
  '--window-size=1500,1000', '--user-data-dir=/workspace/tmp/v4057live3' + Date.now(), '--remote-debugging-port=' + DBG, 'about:blank'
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
  if (j.method === 'Runtime.exceptionThrown') { const d = j.params.exceptionDetails; logs.push('exception: ' + String((d.exception && d.exception.description) || d.text).slice(0, 200)); }
});
const ev = async (x) => {
  try { const r = await cdp('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); return r.exceptionDetails ? 'ERR ' + String((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text).slice(0, 160) : r.result.value; } catch (e) { return 'NAV ' + String(e.message || e); }
};
const shot = async (n) => { const c = await cdp('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(OUT + '/' + n + '.png', Buffer.from(c.data, 'base64')); console.log('shot', n); };
async function clickSel(sel) {
  const b0 = await ev(`(function(){var e=document.querySelector(${JSON.stringify(sel)});if(!e)return 'none';e.scrollIntoView({block:'center'});var r=e.getBoundingClientRect();return JSON.stringify({x:r.left+r.width/2,y:r.top+r.height/2})})()`);
  if (b0 === 'none' || String(b0).startsWith('ERR')) return b0;
  await sleep(400);
  const b = JSON.parse(await ev(`(function(){var e=document.querySelector(${JSON.stringify(sel)});if(!e)return 'null';var r=e.getBoundingClientRect();return JSON.stringify({x:r.left+r.width/2,y:r.top+r.height/2})})()`));
  await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: b.x, y: b.y, button: 'left', clickCount: 1, pointerType: 'mouse' });
  await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: b.x, y: b.y, button: 'left', clickCount: 1, pointerType: 'mouse' });
  return 'ok ' + Math.round(b.x) + ',' + Math.round(b.y);
}
const st = () => ev(`(function(){var c=EST.draft;return JSON.stringify({items:(c.items||[]).length,supply:estCalc(c).supply,total:estCalc(c).total,save:(document.getElementById('estSaveState')||{}).textContent||''})})()`);
async function boot(w, h, mobile) {
  await cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: mobile ? 2 : 1, mobile });
  if (mobile) await cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await cdp('Page.navigate', { url: BASE + '/admin' });
  await sleep(4200);
  await ev(`(function(){var i=document.querySelector('input[type=password], #spPin');
    if(i){i.value=${JSON.stringify(PIN)};i.dispatchEvent(new Event('input',{bubbles:true}))}
    var b=document.querySelector('[data-act=sp-pin-ok], #spGo, button[type=submit]');if(b)b.click();return 1})()`);
  await sleep(3000);
}
async function openEstByItems(nItems) {
  await ev("(function(){state.tab='estimate';EST.view='list';render();return 1})()");
  await sleep(2400);
  await ev(`(function(){var cs=document.querySelectorAll('[data-act=est-open]');for(var i=0;i<cs.length;i++){if((cs[i].innerText||'').indexOf('품목 ${nItems}')>=0){cs[i].click();return 'bycount'}}return 'none'})()`);
  await sleep(2600);
  await ev("(function(){EST.tab='items';renderView();return 1})()");
  await sleep(1200);
  return st();
}
const out = {};
/* ---------- 1) PC: 잘못 들어간 `발코니 확장 신고 대행` 빼고, 지워진 `실크벽지(디아망·포티스)` 다시 담기 ---------- */
await boot(1440, 900, false);
out.before = await openEstByItems(21);
await ev(`(function(){var rows=[].slice.call(document.querySelectorAll('.est-row.on'));for(var i=0;i<rows.length;i++){var b=rows[i].querySelector('.est-n b');if(b&&b.textContent.indexOf('발코니 확장 신고 대행')>=0){rows[i].setAttribute('data-t','1');return 'y'}}return 'n'})()`);
out.removeClick = await clickSel('[data-t="1"] .est-ck');
await sleep(3000);
out.afterRemove = await st();
await shot('34-pc-est-before-refix');
/* 도배 — 실크벽지(디아망·포티스)는 지금 꺼진 줄이다. 그 체크를 눌러 다시 담는다. */
out.findPick = await ev(`(function(){var rows=[].slice.call(document.querySelectorAll('.est-row.off'));for(var i=0;i<rows.length;i++){var b=rows[i].querySelector('.est-n b');if(b&&b.textContent.indexOf('다이아')>=0||b&&b.textContent.indexOf('디아망')>=0){rows[i].setAttribute('data-t','2');return b.textContent}}return 'none'})()`);
out.pickClick = await clickSel('[data-t="2"] .est-ck');
await sleep(3000);
out.afterPick = await st();
await shot('35-pc-est-item-checkbox');
out.errors = logs.slice(0, 5);

fs.writeFileSync(OUT + '/live-check3.json', JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 2));
await cdp('Browser.close').catch(() => {});
ch.kill();
process.exit(0);
