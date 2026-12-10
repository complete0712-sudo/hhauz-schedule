// v40.76 로컬 검증 — 제안서 본 화면이 v40.71 그대로인지, 공간 사진 칸을 누르면
//   `< 이미지 렌더링 설정` 창이 뜨는지(엔진 호출은 가로채 확인만 — 과금 없음).
//   node --experimental-websocket tools/v4076-local.mjs
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { startApp } from '../tests/helpers/app-server.mjs';

const CHROME = '/workspace/tools/chrome/chrome-linux64/chrome';
const OUT = process.env.OUT || '/workspace/shots/v40.76-local';
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const DATA = fs.readFileSync('/workspace/tmp/live-sites-v4073.json', 'utf8');

const app = await startApp({ env: { EDIT_PIN: '4030' } });
const DBG = 9746;
const env = Object.assign({}, process.env, { LD_LIBRARY_PATH: (process.env.LD_LIBRARY_PATH || '') + ':/workspace/tools/chrome/deps/usr/lib/x86_64-linux-gnu:/workspace/tools/libs2/usr/lib/x86_64-linux-gnu:/workspace/tools/chrome/deps/lib/x86_64-linux-gnu' });
const ch = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--window-size=1500,1000', '--user-data-dir=/tmp/v4076l' + Date.now(), '--remote-debugging-port=' + DBG, 'about:blank'], { env, stdio: 'ignore' });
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
  if (j.method === 'Runtime.exceptionThrown') errs.push('EXC ' + String((j.params.exceptionDetails.exception && j.params.exceptionDetails.exception.description) || j.params.exceptionDetails.text).slice(0, 240));
  if (j.method === 'Log.entryAdded' && j.params.entry.level === 'error') errs.push('ERR ' + String(j.params.entry.text).slice(0, 200));
});
const ev = async (x) => { const r = await cdp('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); return r.exceptionDetails ? { err: String((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text).slice(0, 400) } : r.result.value; };
const shot = async (n) => { const c = await cdp('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(OUT + '/' + n + '.png', Buffer.from(c.data, 'base64')); console.log('  shot', n); };
async function tap(sel) {
  const box = await ev("(function(){var e=document.querySelector(" + JSON.stringify(sel) + "); if(!e) return null; e.scrollIntoView({block:'center'}); var r=e.getBoundingClientRect(); if(!r.width||!r.height) return {zero:1}; var x=r.left+r.width/2, y=r.top+r.height/2; var top=document.elementFromPoint(x,y); return {x:x,y:y,w:Math.round(r.width),h:Math.round(r.height),inBtn:!!(top&&top.closest&&top.closest(" + JSON.stringify(sel) + "))};})()");
  if (!box || box.zero) return { ok: false, box };
  await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: box.x, y: box.y, button: 'none', clickCount: 0 });
  await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: box.x, y: box.y, button: 'left', clickCount: 1 });
  await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: box.x, y: box.y, button: 'left', clickCount: 1 });
  await sleep(800);
  box.ok = true;
  return box;
}

/* 제안서 본 화면 — v40.71 의 그 모습인지 */
const SHAPE = `(function(){
  var q = function(s){ return document.querySelector(s); };
  return JSON.stringify({
    ver: (q('script[src*=app-core]')||{}).src,
    firm: !!q('.pp-firm #ppFirmName'),
    tools: [].map.call(document.querySelectorAll('.pp-tools [data-act]'), function(b){ return b.getAttribute('data-act'); }),
    note: (q('.pp-note')||{textContent:''}).textContent.slice(0, 40),
    pages: document.querySelectorAll('#ppStack .pp-page').length,
    wraps: document.querySelectorAll('.pp-wrap #ppStack').length,
    photos: document.querySelectorAll('.pp-visual[data-act="prop-img"]').length,
    ppp: document.querySelectorAll('[class*="ppp-"]').length,
    strip: document.querySelectorAll('.sdm-strip').length,
    zoom: document.querySelectorAll('.pp-zoom button').length
  });
})()`;
const SHEET = `JSON.stringify({
  open:(document.getElementById('pprOverlay')||{}).hidden===false,
  title:(document.querySelector('.ppr-h b')||{textContent:''}).textContent,
  photo:(document.querySelector('.ppr-photo')||{}).className,
  rows:[].map.call(document.querySelectorAll('.ppr-row b'),function(b){return b.textContent}),
  q:[].map.call(document.querySelectorAll('.ppr-qb'),function(e){return (e.classList.contains('on')?'● ':'○ ')+e.textContent}),
  run:(document.querySelector('.ppr-run')||{textContent:''}).textContent.trim(),
  size:(function(){var e=document.querySelector('.ppr'); if(!e) return null; var r=e.getBoundingClientRect(); return Math.round(r.width)+'x'+Math.round(r.height);})()
})`;

async function openAt(w, h, mobile, tag) {
  await cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: mobile ? 2 : 1, mobile: !!mobile });
  await cdp('Page.navigate', { url: app.url + '/admin' });
  await sleep(3200);
  console.log(tag, 'login:', await ev("(function(){var i=document.querySelector('#spPin, input[type=password]'); if(!i) return 'no-pin'; i.value='4030'; i.dispatchEvent(new Event('input',{bubbles:true})); var b=document.querySelector('[data-act=sp-pin-ok], #spGo, button[type=submit]'); if(!b) return 'no-go'; b.click(); return 'ok';})()"));
  await sleep(2600);
  console.log(tag, 'sites:', await ev("(function(){var d=JSON.parse(" + JSON.stringify(DATA) + "); state.sites=d.sites; state.tasks=d.tasks||{}; var s=(state.sites||[]).filter(function(x){return x.name&&x.name.indexOf('두산알프')>=0})[0]; if(!s) return 'no-site'; state.currentId=s.id; state.canEdit=true; state.tab='proposal'; state.pprDraft=null; render(); window.scrollTo(0,0); window.__runs=[]; sdmExecute=function(k,o){ window.__runs.push({k:k,o:o}); }; return s.name;})()"));
  await sleep(1500);
  await ev('window.scrollTo(0,0); 1');
  await sleep(400);
  console.log(tag, await ev(SHAPE));
  await shot(tag + '-proposal');
}

try {
  /* ---------------- 폰 390×844 ---------------- */
  await openAt(390, 844, true, 'M');
  /* 공간 사진 칸(첫 공간 페이지의 렌더링·시안 이미지) → `< 이미지 렌더링 설정` */
  console.log('tap 사진 칸:', JSON.stringify(await tap('.pp-visual[data-act="prop-img"]')));
  console.log('sheet:', await ev(SHEET));
  await shot('m-settings');
  /* 창 안의 사진 등록하기 → 사진 고르기 창(설정 창 위에 뜨는지) */
  console.log('tap 사진 등록:', JSON.stringify(await tap('.ppr-photo')));
  console.log('photo picker:', await ev("JSON.stringify({mat:(document.getElementById('matOverlay')||{}).hidden===false, after:state.pprAfterPhoto, pprStillOpen:(document.getElementById('pprOverlay')||{}).hidden===false})"));
  await ev("(function(){if(typeof closeMatPicker==='function') closeMatPicker(); return 1})()");
  await sleep(400);
  /* 3D 렌더링 실행 — 엔진은 가로채 확인만(과금 없음) */
  console.log('tap 실행:', JSON.stringify(await tap('.ppr-run')));
  console.log('runs:', await ev("JSON.stringify(window.__runs)"));
  console.log('closed:', await ev("(document.getElementById('pprOverlay')||{}).hidden===true"));
  /* 닫기 */
  await ev("pprOpen(pppSelKey(currentSite())); 1");
  await sleep(500);
  await tap('[data-act="ppr-close"]');
  console.log('after close:', await ev("(document.getElementById('pprOverlay')||{}).hidden===true"));

  /* ---------------- PC 1440×900 ---------------- */
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await sleep(700);
  await ev("state.pprDraft=null; state.tab='proposal'; render(); window.scrollTo(0,0); 1");
  await sleep(1600);
  console.log('PC', await ev(SHAPE));
  await shot('pc-proposal');
  console.log('PC tap 사진 칸:', JSON.stringify(await tap('.pp-visual[data-act="prop-img"]')));
  console.log('pc sheet:', await ev(SHEET));
  await shot('pc-settings');
  console.log('errors:', JSON.stringify(errs.slice(0, 8)));
} catch (e) {
  console.log('ERR', e && (e.message || e));
} finally {
  try { ws.close(); } catch (e) {}
  try { ch.kill('SIGKILL'); } catch (e) {}
  try { await app.close(); } catch (e) {}
  console.log('done');
}
