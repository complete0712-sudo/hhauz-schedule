// v40.75 로컬 검증 — `이미지 렌더링 설정` 화면(시안 #42109)이 시안대로 뜨고,
//   작업 지시 · 화질이 sdmExecute 로 제대로 넘어가는지(엔진 호출은 가로채 확인만), 한 화면 맞춤이 유지되는지.
//   node --experimental-websocket tools/v4075-local.mjs
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { startApp } from '../tests/helpers/app-server.mjs';

const CHROME = '/workspace/tools/chrome/chrome-linux64/chrome';
const OUT = process.env.OUT || '/workspace/shots/v40.75-local';
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const DATA = fs.readFileSync('/workspace/tmp/live-sites-v4073.json', 'utf8');

const app = await startApp({ env: { EDIT_PIN: '4030' } });
const DBG = 9721;
const env = Object.assign({}, process.env, { LD_LIBRARY_PATH: (process.env.LD_LIBRARY_PATH || '') + ':/workspace/tools/chrome/deps/usr/lib/x86_64-linux-gnu:/workspace/tools/libs2/usr/lib/x86_64-linux-gnu:/workspace/tools/chrome/deps/lib/x86_64-linux-gnu' });
const ch = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--window-size=1500,1000', '--user-data-dir=/tmp/v4075l' + Date.now(), '--remote-debugging-port=' + DBG, 'about:blank'], { env, stdio: 'ignore' });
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
async function type(sel, text) {
  await ev("(function(){var e=document.querySelector(" + JSON.stringify(sel) + "); e.focus(); e.value=''; e.dispatchEvent(new Event('input',{bubbles:true})); return 1})()");
  await ev("(function(){var e=document.querySelector(" + JSON.stringify(sel) + "); e.value=" + JSON.stringify(text) + "; e.dispatchEvent(new Event('input',{bubbles:true})); return 1})()");
  await sleep(150);
}

const MEASURE = `(function(){
  var q = function(s){ return document.querySelector(s); };
  var doc = document.scrollingElement || document.documentElement;
  var prev = q('.ppp-prev'), tb = q('.tabbar');
  var vis = function(s){ var e = q(s); if(!e) return false; var r = e.getBoundingClientRect(); var lim = tb && tb.getBoundingClientRect().height ? tb.getBoundingClientRect().top : window.innerHeight; return r.bottom <= lim + 1 && r.top >= 0; };
  return JSON.stringify({
    scrollH: Math.round(doc.scrollHeight), clientH: Math.round(doc.clientHeight),
    fits: Math.round(doc.scrollHeight) <= Math.round(doc.clientHeight),
    see: { s1: vis('.ppp > .ppp-sec'), s2: vis('.ppp-card'), s3: vis('.ppp-b2 > .ppp-sec:nth-child(2)'), s4: vis('.ppp-prev') },
    bottomGap: prev && tb && tb.getBoundingClientRect().height ? Math.round(tb.getBoundingClientRect().top - prev.getBoundingClientRect().bottom) : (prev ? Math.round(window.innerHeight - prev.getBoundingClientRect().bottom) : null)
  });
})()`;

async function openAt(w, h, mobile, tag) {
  await cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: mobile ? 2 : 1, mobile: !!mobile });
  await cdp('Page.navigate', { url: app.url + '/admin' });
  await sleep(3200);
  await ev("(function(){var i=document.querySelector('#spPin, input[type=password]'); if(!i) return 'no-pin'; i.value='4030'; i.dispatchEvent(new Event('input',{bubbles:true})); var b=document.querySelector('[data-act=sp-pin-ok], #spGo, button[type=submit]'); if(!b) return 'no-go'; b.click(); return 'ok';})()");
  await sleep(2600);
  await ev("(function(){var d=JSON.parse(" + JSON.stringify(DATA) + "); state.sites=d.sites; state.tasks=d.tasks||{}; var s=(state.sites||[]).filter(function(x){return x.name&&x.name.indexOf('두산알프')>=0})[0]; if(!s) return 'no-site'; state.currentId=s.id; state.canEdit=true; state.tab='proposal'; state.ppSpace=''; state.ppMatMore=false; render(); window.scrollTo(0,0); window.__runs=[]; sdmExecute=function(k,o){ window.__runs.push({k:k,o:o}); }; return 'ok';})()");
  await sleep(1000);
  await ev('window.scrollTo(0,0); 1');
  await sleep(300);
  console.log(tag, await ev(MEASURE));
  await shot(tag + '-proposal');
}

try {
  await openAt(390, 844, true, 'm');

  /* 원본 사진 칸 → 이미지 렌더링 설정 */
  console.log('tap 원본 사진:', JSON.stringify(await tap('.ppp-photo:not(.is-res)')));
  console.log('sheet:', await ev("JSON.stringify({open:(document.getElementById('pprOverlay')||{}).hidden===false, title:(document.querySelector('.ppr-h b')||{textContent:''}).textContent, photo:(document.querySelector('.ppr-photo')||{}).className, rows:[].map.call(document.querySelectorAll('.ppr-row'),function(r){return (r.querySelector('input[type=checkbox]').checked?'☑ ':'☐ ')+r.querySelector('b').textContent+' | '+(r.querySelector('.ppr-in')||{}).tagName}), q:[].map.call(document.querySelectorAll('.ppr-qb'),function(e){return (e.classList.contains('on')?'● ':'○ ')+e.textContent}), run:(document.querySelector('.ppr-run')||{textContent:''}).textContent.trim(), size:(function(){var e=document.querySelector('.ppr'); var r=e.getBoundingClientRect(); return Math.round(r.width)+'x'+Math.round(r.height);})()})"));
  await shot('m-settings');

  /* 작업 지시 입력 */
  await type('[data-ppr="colorTx"]', '벽은 아이보리 톤, 바닥은 밝은 타일');
  await ev("(function(){var e=document.querySelector('[data-ppr=\"lightSel\"]'); e.value='soft'; e.dispatchEvent(new Event('input',{bubbles:true})); return 1})()");
  await tap('.ppr-row[data-row="remove"] .ppr-lb');
  await type('[data-ppr="removeTx"]', '가전 교체');
  await tap('.ppr-row[data-row="lightMod"] .ppr-lb');
  await type('[data-ppr="lightModTx"]', '간접조명 추가');
  await type('[data-ppr="extraTx"]', '상부장은 아이보리, 하부장은 우드톤으로 적용해 주세요.');
  console.log('counter:', await ev("(document.querySelector('[data-cnt=\"extraTx\"]')||{textContent:''}).textContent"));
  await tap('.ppr-row[data-row="color"] .ppr-lb');  /* 색상 줄은 꺼 본다 */
  await tap('.ppr-qb[data-ppr-q="xhigh"]');
  await shot('m-settings-filled');
  console.log('filled:', await ev("JSON.stringify({draft:state.pprDraft, rows:[].map.call(document.querySelectorAll('.ppr-row'),function(r){return r.getAttribute('data-row')+(r.classList.contains('is-off')?':off':'')})})"));

  /* 3D 렌더링 실행 — 엔진은 가로채 확인만 */
  console.log('tap 실행:', JSON.stringify(await tap('.ppr-run')));
  console.log('runs:', await ev("JSON.stringify(window.__runs)"));
  console.log('closed:', await ev("(document.getElementById('pprOverlay')||{}).hidden===true"));

  /* 사진 있는 공간 — 미리보기 + 교체 */
  await ev("(function(){state.pprSpace=''; var s=currentSite(), p=proposalOf(s); var list=pppSpaces(s); for(var i=0;i<list.length;i++){ if(pppPhotoSrc(p,list[i].key)){ pprOpen(list[i].key); return list[i].ko; } } return 'none';})()");
  await sleep(600);
  console.log('has-photo sheet:', await ev("JSON.stringify({photo:(document.querySelector('.ppr-photo')||{}).className, img:!!document.querySelector('.ppr-photo.has img'), prev:!!document.querySelector('.ppr-prev')})"));
  await shot('m-settings-hasphoto');

  /* 사진 등록하기 → 사진 창 */
  console.log('tap 사진 바꾸기:', JSON.stringify(await tap('.ppr-photo')));
  console.log('after:', await ev("JSON.stringify({sheet:(document.getElementById('matOverlay')||{}).hidden===false, mode:(state.matPick||{}).mode, after:state.pprAfterPhoto})"));
  await ev("(function(){if(typeof closeMatPicker==='function') closeMatPicker(); return 1})()");
  await sleep(400);

  /* PC — 사이드바 없이 화면 안에서 띄워 본다 */
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await sleep(700);
  await ev("state.pprSpace=''; state.tab='proposal'; render(); window.scrollTo(0,0); 1");
  await sleep(1400);
  console.log('PC', await ev(MEASURE));
  await shot('pc-proposal');
  await ev("pprOpen(pppSelKey(currentSite())); 1");
  await sleep(600);
  console.log('pc sheet:', await ev("(function(){var e=document.querySelector('.ppr'); var r=e.getBoundingClientRect(); return Math.round(r.width)+'x'+Math.round(r.height)+' / scrollH '+Math.round(document.querySelector('.ppr-b').scrollHeight)+' clientH '+Math.round(document.querySelector('.ppr-b').clientHeight);})()"));
  await shot('pc-settings');
  console.log('errors:', JSON.stringify(errs.slice(0, 6)));
} catch (e) {
  console.log('ERR', e && (e.message || e));
} finally {
  try { ws.close(); } catch (e) {}
  try { ch.kill('SIGKILL'); } catch (e) {}
  try { await app.close(); } catch (e) {}
  console.log('done');
}
