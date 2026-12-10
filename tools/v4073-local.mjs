// v40.73 로컬 검증 — 라이브에서 떠 둔 자료(tmp/live-sites-v4073.json)를 가짜 서버 위 앱에 그대로 넣고
//   폰 390×844 · PC 1440×900 에서 고객 제안서 01~04가 한 화면에 들어오는지 잰다(저장·생성 없음).
//   node --experimental-websocket tools/v4073-local.mjs
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { startApp } from '../tests/helpers/app-server.mjs';

const CHROME = '/workspace/tools/chrome/chrome-linux64/chrome';
const OUT = process.env.OUT || '/workspace/shots/v40.73-local';
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const DATA = fs.readFileSync('/workspace/tmp/live-sites-v4073.json', 'utf8');

const app = await startApp({ env: { EDIT_PIN: '4030' } });
const DBG = 9651;
const env = Object.assign({}, process.env, { LD_LIBRARY_PATH: (process.env.LD_LIBRARY_PATH || '') + ':/workspace/tools/chrome/deps/usr/lib/x86_64-linux-gnu:/workspace/tools/libs2/usr/lib/x86_64-linux-gnu:/workspace/tools/chrome/deps/lib/x86_64-linux-gnu' });
const ch = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--window-size=1500,1000', '--user-data-dir=/tmp/v4073l' + Date.now(), '--remote-debugging-port=' + DBG, 'about:blank'], { env, stdio: 'ignore' });
let t;
for (let i = 0; i < 150; i++) { try { const r = await fetch('http://127.0.0.1:' + DBG + '/json/list'); if (r.ok) { t = await r.json(); break; } } catch (e) {} await sleep(200); }
const ws = new WebSocket(t.find((x) => x.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let id = 0;
const cdp = (m, p) => new Promise((res, rej) => { const mid = ++id; const on = (e) => { let j; try { j = JSON.parse(e.data); } catch (_) { return; } if (j.id === mid) { ws.removeEventListener('message', on); j.error ? rej(j.error) : res(j.result); } }; ws.addEventListener('message', on); ws.send(JSON.stringify({ id: mid, method: m, params: p || {} })); });
await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Log.enable');
const errs = [];
ws.addEventListener('message', (e) => {
  let j; try { j = JSON.parse(e.data); } catch (_) { return; }
  if (j.method === 'Runtime.exceptionThrown') errs.push('EXC ' + String((j.params.exceptionDetails.exception && j.params.exceptionDetails.exception.description) || j.params.exceptionDetails.text).slice(0, 200));
  if (j.method === 'Log.entryAdded' && j.params.entry.level === 'error') errs.push('ERR ' + String(j.params.entry.text).slice(0, 160));
});
const ev = async (x) => { const r = await cdp('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); return r.exceptionDetails ? { err: String((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text).slice(0, 300) } : r.result.value; };
const shot = async (n) => { const c = await cdp('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(OUT + '/' + n + '.png', Buffer.from(c.data, 'base64')); console.log('  shot', n); };

const MEASURE = `(function(){
  var q = function(s){ return document.querySelector(s); };
  var box = function(s){ var e = q(s); if(!e) return null; var r = e.getBoundingClientRect(); return {top:Math.round(r.top), h:Math.round(r.height)}; };
  var doc = document.scrollingElement || document.documentElement;
  var prev = q('.ppp-prev');
  var tb = q('.tabbar');
  return JSON.stringify({
    scrollH: Math.round(doc.scrollHeight), clientH: Math.round(doc.clientHeight), winH: window.innerHeight,
    fits: Math.round(doc.scrollHeight) <= Math.round(doc.clientHeight),
    tabbarTop: tb ? Math.round(tb.getBoundingClientRect().top) : null,
    top: box('.ppp-top'), steps: box('.ppp-steps'),
    s1: box('.ppp > .ppp-sec'), spaces: box('.ppp-spaces'), spaceCols: q('.ppp-spaces') ? getComputedStyle(q('.ppp-spaces')).gridTemplateColumns.split(' ').length : null,
    detail: box('.ppp-b2 > .ppp-detail, .ppp-detail'), b2: box('.ppp-b2'),
    render: box('.ppp-b2 > .ppp-sec:nth-child(2), .ppp-render'), photo: box('.ppp-photo'),
    prev: box('.ppp-prev'), prevBottom: prev ? Math.round(prev.getBoundingClientRect().bottom) : null, gapToTab: prev && tb ? Math.round(tb.getBoundingClientRect().top - prev.getBoundingClientRect().bottom) : null,
    mats: document.querySelectorAll('.ppp-mat').length, catH: box('.ppp-cat'),
    firm: box('.ppp-top .pp-firm'), firmIn: box('.pp-firm-in'), act: box('.ppp-act'),
    firmInH: q('.pp-firm-in') ? getComputedStyle(q('.pp-firm-in')).height : null,
    stepLabel: (function(){ var e=q('.ppp-step b'); return e ? getComputedStyle(e).fontSize + '/' + Math.round(e.getBoundingClientRect().height) : null; })(),
    firstMat: box('.ppp-mat'),
    secH: [].map.call(document.querySelectorAll('.ppp-sec'), function(e){ return Math.round(e.getBoundingClientRect().height); })
  });
})()`;

async function openAt(w, h, mobile, tag) {
  await cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: mobile ? 2 : 1, mobile: !!mobile });
  await cdp('Page.navigate', { url: app.url + '/admin' });
  await sleep(3200);
  console.log('pin:', await ev("(function(){var i=document.querySelector('#spPin, input[type=password]'); if(!i) return 'no-pin'; i.value='4030'; i.dispatchEvent(new Event('input',{bubbles:true})); var b=document.querySelector('[data-act=sp-pin-ok], #spGo, button[type=submit]'); if(!b) return 'no-go'; b.click(); return 'ok';})()"));
  await sleep(2600);
  console.log('inject:', await ev("(function(){var d=JSON.parse(" + JSON.stringify(DATA) + "); state.sites=d.sites; state.tasks=d.tasks||{}; var s=(state.sites||[]).filter(function(x){return x.name&&x.name.indexOf('두산알프')>=0})[0]; if(!s) return 'no-site'; state.currentId=s.id; state.canEdit=true; state.tab='proposal'; state.ppSpace=''; state.ppMatMore=false; render(); window.scrollTo(0,0); return JSON.stringify({name:s.name, spaces:(state.sites||[]).length});})()"));
  await sleep(1200);
  await ev('window.scrollTo(0,0); 1');
  await sleep(300);
  console.log(tag, await ev(MEASURE));
  await shot(tag + '-proposal');
}

try {
  await openAt(390, 844, true, 'm');
  await openAt(1440, 900, false, 'pc');
  console.log('errors:', JSON.stringify(errs.slice(0, 6)));
} catch (e) {
  console.log('ERR', e && (e.message || e));
} finally {
  try { ws.close(); } catch (e) {}
  try { ch.kill('SIGKILL'); } catch (e) {}
  try { await app.close(); } catch (e) {}
  console.log('done');
}
