// v40.74 로컬 검증 — 02 정리(메테리얼 인식하기 + [변경]) 뒤 한 화면 유지와
//   `현장 사진 등록 안내` 팝업(시안 #42058)이 시안대로 뜨고 [사진 등록하기]가 사진 창으로 이어지는지.
//   node --experimental-websocket tools/v4074-local.mjs
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { startApp } from '../tests/helpers/app-server.mjs';

const CHROME = '/workspace/tools/chrome/chrome-linux64/chrome';
const OUT = process.env.OUT || '/workspace/shots/v40.74-local';
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const DATA = fs.readFileSync('/workspace/tmp/live-sites-v4073.json', 'utf8');

const app = await startApp({ env: { EDIT_PIN: '4030' } });
const DBG = 9681;
const env = Object.assign({}, process.env, { LD_LIBRARY_PATH: (process.env.LD_LIBRARY_PATH || '') + ':/workspace/tools/chrome/deps/usr/lib/x86_64-linux-gnu:/workspace/tools/libs2/usr/lib/x86_64-linux-gnu:/workspace/tools/chrome/deps/lib/x86_64-linux-gnu' });
const ch = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--window-size=1500,1000', '--user-data-dir=/tmp/v4074l' + Date.now(), '--remote-debugging-port=' + DBG, 'about:blank'], { env, stdio: 'ignore' });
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
  const box = await ev("(function(){var e=document.querySelector(" + JSON.stringify(sel) + "); if(!e) return null; var r=e.getBoundingClientRect(); if(!r.width||!r.height) return {zero:1}; var x=r.left+r.width/2, y=r.top+r.height/2; var top=document.elementFromPoint(x,y); return {x:x,y:y,w:Math.round(r.width),h:Math.round(r.height),inBtn:!!(top&&top.closest&&top.closest(" + JSON.stringify(sel) + "))};})()");
  if (!box || box.zero) return { ok: false, box };
  await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: box.x, y: box.y, button: 'none', clickCount: 0 });
  await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: box.x, y: box.y, button: 'left', clickCount: 1 });
  await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: box.x, y: box.y, button: 'left', clickCount: 1 });
  await sleep(700);
  box.ok = true;
  return box;
}

const MEASURE = `(function(){
  var q = function(s){ return document.querySelector(s); };
  var box = function(s){ var e = q(s); if(!e) return null; var r = e.getBoundingClientRect(); return {top:Math.round(r.top), h:Math.round(r.height)}; };
  var doc = document.scrollingElement || document.documentElement;
  var prev = q('.ppp-prev'), tb = q('.tabbar');
  var vis = function(s){ var e = q(s); if(!e) return false; var r = e.getBoundingClientRect(); var lim = tb && tb.getBoundingClientRect().height ? tb.getBoundingClientRect().top : window.innerHeight; return r.bottom <= lim + 1 && r.top >= 0; };
  return JSON.stringify({
    scrollH: Math.round(doc.scrollHeight), clientH: Math.round(doc.clientHeight),
    fits: Math.round(doc.scrollHeight) <= Math.round(doc.clientHeight),
    see: { s1: vis('.ppp > .ppp-sec'), s2: vis('.ppp-card'), s3: vis('.ppp-b2 > .ppp-sec:nth-child(2)'), s4: vis('.ppp-prev') },
    bottomGap: prev && tb && tb.getBoundingClientRect().height ? Math.round(tb.getBoundingClientRect().top - prev.getBoundingClientRect().bottom) : (prev ? Math.round(window.innerHeight - prev.getBoundingClientRect().bottom) : null),
    secH: [].map.call(document.querySelectorAll('.ppp-sec'), function(e){ return Math.round(e.getBoundingClientRect().height); }),
    rec: q('.ppp-rec') ? q('.ppp-rec').textContent.trim() : null,
    chgBtns: document.querySelectorAll('.ppp-mat .ppp-chg').length,
    cats: document.querySelectorAll('.ppp-cat').length,
    strip: document.querySelectorAll('.sdm-strip,.sdm-sp').length,
    mats: document.querySelectorAll('.ppp-mat').length,
    photoH: q('.ppp-photo') ? getComputedStyle(q('.ppp-photo')).height : null
  });
})()`;

async function openAt(w, h, mobile, tag) {
  await cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: mobile ? 2 : 1, mobile: !!mobile });
  await cdp('Page.navigate', { url: app.url + '/admin' });
  await sleep(3200);
  await ev("(function(){var i=document.querySelector('#spPin, input[type=password]'); if(!i) return 'no-pin'; i.value='4030'; i.dispatchEvent(new Event('input',{bubbles:true})); var b=document.querySelector('[data-act=sp-pin-ok], #spGo, button[type=submit]'); if(!b) return 'no-go'; b.click(); return 'ok';})()");
  await sleep(2600);
  await ev("(function(){var d=JSON.parse(" + JSON.stringify(DATA) + "); state.sites=d.sites; state.tasks=d.tasks||{}; var s=(state.sites||[]).filter(function(x){return x.name&&x.name.indexOf('두산알프')>=0})[0]; if(!s) return 'no-site'; state.currentId=s.id; state.canEdit=true; state.tab='proposal'; state.ppSpace=''; state.ppMatMore=false; render(); window.scrollTo(0,0); return 'ok';})()");
  await sleep(1000);
  await ev('window.scrollTo(0,0); 1');
  await sleep(300);
  console.log(tag, await ev(MEASURE));
  await shot(tag + '-proposal');
}

try {
  await openAt(390, 844, true, 'm');

  /* 사진이 없는 공간을 골라 `현장 사진 등록 안내` 확인 */
  console.log('space w/o photo:', await ev("(function(){var s=currentSite(), p=proposalOf(s); var list=pppSpaces(s); for (var i=0;i<list.length;i++){ if(!pppPhotoSrc(p,list[i].key)){ state.ppSpace=list[i].key; state.ppMatMore=false; render(); return list[i].key+'|'+list[i].ko; } } return 'none';})()"));
  await sleep(800);
  console.log('click 원본 사진 빈 칸:', JSON.stringify(await tap('.ppp-photo:not(.is-res)')));
  console.log('guide:', await ev("JSON.stringify({open:(document.getElementById('pppGuideOverlay')||{}).hidden===false, title:(document.querySelector('.ppp-guide h2')||{textContent:''}).textContent, sub:(document.querySelector('.ppp-guide-sub')||{innerText:''}).innerText.replace(/\\n/g,' / '), steps:[].map.call(document.querySelectorAll('.ppp-guide-l li'),function(e){return e.innerText.replace(/\\n/g,' ')}), acts:[].map.call(document.querySelectorAll('.ppp-guide-acts .ppp-gb'),function(e){return e.textContent.trim()}), w:Math.round((document.querySelector('.ppp-guide')||{getBoundingClientRect:function(){return {width:0}}}).getBoundingClientRect().width), h:Math.round((document.querySelector('.ppp-guide')||{getBoundingClientRect:function(){return {height:0}}}).getBoundingClientRect().height)})"));
  await shot('m-guide');

  /* 렌더링 실행을 눌러도 같은 안내가 뜨는지 */
  await tap('[data-act="ppp-guide-close"]');
  await sleep(400);
  console.log('closed:', await ev("(document.getElementById('pppGuideOverlay')||{}).hidden===true"));
  console.log('click 렌더링 실행:', JSON.stringify(await tap('.ppp-rb[data-act="ppp-run"]')));
  console.log('guide again:', await ev("(document.getElementById('pppGuideOverlay')||{}).hidden===false"));

  /* [사진 등록하기] → 사진 등록 창 + 자동 렌더링 예약 */
  console.log('click 사진 등록하기:', JSON.stringify(await tap('[data-act="ppp-guide-photo"]')));
  console.log('after photo btn:', await ev("JSON.stringify({guide:(document.getElementById('pppGuideOverlay')||{}).hidden===true, sheet:(document.getElementById('matOverlay')||{}).hidden===false, mode:(state.matPick||{}).mode, space:(state.matPick||{}).space, auto:state.pppPhotoAuto})"));
  await shot('m-guide-photo');
  await ev("(function(){if(typeof closeMatPicker==='function') closeMatPicker(); return 1})()");
  await sleep(500);

  /* PC */
  await openAt(1440, 900, false, 'pc');
  console.log('pc guide width:', await ev("(function(){pppGuideOpen(pppSelKey(currentSite())); var r=document.querySelector('.ppp-guide').getBoundingClientRect(); return Math.round(r.width)+'x'+Math.round(r.height);})()"));
  await sleep(400);
  await shot('pc-guide');
  console.log('errors:', JSON.stringify(errs.slice(0, 6)));
} catch (e) {
  console.log('ERR', e && (e.message || e));
} finally {
  try { ws.close(); } catch (e) {}
  try { ch.kill('SIGKILL'); } catch (e) {}
  try { await app.close(); } catch (e) {}
  console.log('done');
}
