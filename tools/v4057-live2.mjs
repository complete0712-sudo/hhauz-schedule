// v40.57 — 라이브 견적서 품목 체크표시 실측 + 검수 중 넣었던 품목 되돌리기
//   node --experimental-websocket tools/v4057-live2.mjs
import { spawn } from 'node:child_process';
import fs from 'node:fs';
/* v40.58 — 관리자 비밀번호는 코드에 적지 않는다(공개 저장소). 실행할 때 HHAUZ_PIN 환경변수로 넣는다. */
const HH_PIN = process.env.HHAUZ_PIN || '';
if (!HH_PIN) { console.error('HHAUZ_PIN 환경변수가 필요합니다'); process.exit(1); }
/* 실제 사이트(운영 데이터)를 건드리는 스크립트 — HHAUZ_LIVE=1 일 때만 돈다. */
if (process.env.HHAUZ_LIVE !== '1') { console.error('실제 사이트용입니다. HHAUZ_LIVE=1 을 함께 주어야 실행됩니다.'); process.exit(1); }

const CHROME = '/workspace/tools/chrome/chrome-linux64/chrome';
const DBG = 9751;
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
  '--window-size=1500,1000', '--user-data-dir=/workspace/tmp/v4057live2' + Date.now(), '--remote-debugging-port=' + DBG, 'about:blank'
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
  if (j.method === 'Runtime.consoleAPICalled' && j.params.type === 'error') logs.push('console: ' + (j.params.args || []).map((a) => a.value || a.type).join(' ').slice(0, 150));
});
const ev = async (x) => {
  try { const r = await cdp('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); return r.exceptionDetails ? 'ERR ' + String((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text).slice(0, 160) : r.result.value; } catch (e) { return 'NAV ' + String(e.message || e); }
};
const shot = async (n) => { const c = await cdp('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(OUT + '/' + n + '.png', Buffer.from(c.data, 'base64')); console.log('shot', n); };
/* 요소를 화면 안으로 끌어온 뒤 그 자리를 실제 마우스로 누른다. */
async function clickEl(sel) {
  const box = await ev(`(function(){var e=document.querySelector(${JSON.stringify(sel)});if(!e)return 'none';
    e.scrollIntoView({block:'center'});
    var r=e.getBoundingClientRect();return JSON.stringify({x:r.left+r.width/2,y:r.top+r.height/2,w:r.width,h:r.height})})()`);
  if (box === 'none' || String(box).startsWith('ERR')) return box;
  await sleep(350);
  const box2 = await ev(`(function(){var e=document.querySelector(${JSON.stringify(sel)});if(!e)return 'none';var r=e.getBoundingClientRect();return JSON.stringify({x:r.left+r.width/2,y:r.top+r.height/2})})()`);
  const b = JSON.parse(box2);
  await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: b.x, y: b.y, button: 'left', clickCount: 1, pointerType: 'mouse' });
  await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: b.x, y: b.y, button: 'left', clickCount: 1, pointerType: 'mouse' });
  return 'ok ' + Math.round(b.x) + ',' + Math.round(b.y);
}
const state = () => ev(`(function(){
  var c=(window.EST&&EST.draft)?EST.draft:null;
  return JSON.stringify({items:c?(c.items||[]).length:-1,
    supply:(typeof estCalc==='function'&&c)?estCalc(c).supply:-1,
    total:(typeof estCalc==='function'&&c)?estCalc(c).total:-1,
    save:(document.getElementById('estSaveState')||{}).textContent||''});
})()`);

async function boot(w, h, mobile) {
  await cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: mobile ? 2 : 1, mobile });
  if (mobile) await cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await cdp('Page.navigate', { url: BASE + '/admin' });
  await sleep(4200);
  await ev(`(function(){var i=document.querySelector('input[type=password], #spPin');
    if(i){i.value=${JSON.stringify(PIN)};i.dispatchEvent(new Event('input',{bubbles:true}))}
    var b=document.querySelector('[data-act=sp-pin-ok], #spGo, button[type=submit]');if(b)b.click();return 1})()`);
  await sleep(3000);
  await ev("JSON.stringify({canEdit:state.canEdit,sites:(state.sites||[]).length})");
}
async function openFirstEstimate() {
  await ev("(function(){state.tab='estimate';EST.view='list';render();return 1})()");
  await sleep(2200);
  await ev("(function(){var cards=document.querySelectorAll('[data-act=est-open]');for(var i=0;i<cards.length;i++){var c=cards[i];var t=c.innerText||'';if(t.indexOf('품목 21')>=0||t.indexOf('21개')>=0){c.click();return 1}}cards[0].click();return 2})()");
  await sleep(2500);
  await ev("(function(){EST.tab='items';renderView();return 1})()");
  await sleep(1200);
  return state();
}

const out = {};
/* ---------- PC: 검수 중 넣은 `발코니 확장 신고 대행`(40만)을 체크표시로 빼서 원상복구 ---------- */
await boot(1440, 900, false);
out.pcBefore = await openFirstEstimate();
await shot('30-pc-est-restore-before');
const sel = "(function(){var rows=[].slice.call(document.querySelectorAll('.est-row.on'));for(var i=0;i<rows.length;i++){var n=rows[i].querySelector('.est-n b');if(n&&n.textContent.indexOf('발코니 확장 신고 대행')>=0)return rows[i];}return null})()";
out.pcFind = await ev(`(function(){var r=${sel};if(!r)return 'none';r.setAttribute('data-target','1');return 'found'})()`);
out.pcClick = await clickEl('[data-target="1"] .est-ck');
await sleep(3500);
out.pcAfter = await state();
await shot('31-pc-est-checkbox-removed');
out.pcErrors = logs.slice(0, 6);

/* ---------- 폰: 새 품목을 담았다가 체크표시로 빼기(원상복구) ---------- */
logs = [];
await boot(390, 844, true);
out.mBefore = await openFirstEstimate();
out.mPick = await ev(`(function(){
  var b=document.querySelector('.est-row.off [data-act=est-toggle-pick]');
  if(!b) return 'none';
  b.setAttribute('data-target','pick');
  b.scrollIntoView({block:'center'});
  return b.getAttribute('data-id');
})()`);
await sleep(400);
out.mPickClick = await clickEl('[data-target="pick"]');
await sleep(2500);
out.mPicked = await state();
await shot('32-m-est-picked');
/* 방금 담은 줄의 체크표시를 눌러 빼기 */
out.mFind = await ev(`(function(){
  var id=${JSON.stringify('')};
  var rows=[].slice.call(document.querySelectorAll('.est-row.on'));
  var last=rows[rows.length-1];
  if(!last) return 'none';
  last.setAttribute('data-target','new'); return last.getAttribute('data-est-line');
})()`);
await sleep(200);
out.mUncheck = await clickEl('[data-target="new"] .est-ck');
await sleep(3000);
out.mAfter = await state();
await shot('33-m-est-checkbox-removed');
out.mErrors = logs.slice(0, 6);

fs.writeFileSync(OUT + '/live-check2.json', JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 2));
await cdp('Browser.close').catch(() => {});
ch.kill();
process.exit(0);
