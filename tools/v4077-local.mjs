// v40.77 로컬 검증 — `< 이미지 렌더링 설정` 팝업의 `작업 지시`가 세 줄(조명 · 분위기 / 특정 객체 제거 · 교체 / 추가 요청)만
//   남았는지, 뺀 두 줄(색상 · 자재 변경 · 조명 · 분위기 수정)이 화면에도 state.pprDraft 에도 없는지,
//   세 줄로 넘긴 지시가 sdmExecute 로 그대로 가는지(엔진 호출은 가로채 확인만 — 과금 없음).
//   node --experimental-websocket tools/v4077-local.mjs
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { startApp } from '../tests/helpers/app-server.mjs';

const CHROME = '/workspace/tools/chrome/chrome-linux64/chrome';
const OUT = process.env.OUT || '/workspace/shots/v40.77-local';
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const DATA = fs.readFileSync('/workspace/tmp/live-sites-v4073.json', 'utf8');

const app = await startApp({ env: { EDIT_PIN: '4030' } });
const DBG = 9747;
const env = Object.assign({}, process.env, { LD_LIBRARY_PATH: (process.env.LD_LIBRARY_PATH || '') + ':/workspace/tools/chrome/deps/usr/lib/x86_64-linux-gnu:/workspace/tools/libs2/usr/lib/x86_64-linux-gnu:/workspace/tools/chrome/deps/lib/x86_64-linux-gnu' });
const ch = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--window-size=1500,1000', '--user-data-dir=/tmp/v4077l' + Date.now(), '--remote-debugging-port=' + DBG, 'about:blank'], { env, stdio: 'ignore' });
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
  await sleep(700);
  box.ok = true;
  return box;
}
async function type(sel, text) {
  await ev("(function(){var e=document.querySelector(" + JSON.stringify(sel) + "); if(!e) return 0; e.focus(); e.value=''; e.dispatchEvent(new Event('input',{bubbles:true})); return 1})()");
  await ev("(function(){var e=document.querySelector(" + JSON.stringify(sel) + "); if(!e) return 0; e.value=" + JSON.stringify(text) + "; e.dispatchEvent(new Event('input',{bubbles:true})); return 1})()");
  await sleep(150);
}

const SHEET = `JSON.stringify({
  open:(document.getElementById('pprOverlay')||{}).hidden===false,
  title:(document.querySelector('.ppr-h b')||{textContent:''}).textContent,
  rows:[].map.call(document.querySelectorAll('.ppr-row'),function(r){return (r.querySelector('input[type=checkbox]').checked?'☑ ':'☐ ')+r.querySelector('b').textContent+' | '+((r.querySelector('.ppr-in')||{tagName:''}).tagName||'')}),
  rowCount:document.querySelectorAll('.ppr-row').length,
  gone:{color:!!document.querySelector('[data-ppr=\\"colorTx\\"]'), lightMod:!!document.querySelector('[data-ppr=\\"lightModTx\\"]'), datalist:!!document.getElementById('pprColorList')},
  draft:state.pprDraft,
  q:[].map.call(document.querySelectorAll('.ppr-qb'),function(e){return (e.classList.contains('on')?'● ':'○ ')+e.textContent}),
  run:(document.querySelector('.ppr-run')||{textContent:''}).textContent.trim(),
  box:(function(){var e=document.querySelector('.ppr'); if(!e) return null; var r=e.getBoundingClientRect(); var b=document.querySelector('.ppr-b'); return Math.round(r.width)+'x'+Math.round(r.height)+' / body scrollH '+Math.round(b.scrollHeight)+' clientH '+Math.round(b.clientHeight);})()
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
  console.log(tag, 'ver:', await ev("(document.querySelector('script[src*=app-core]')||{}).src"));
}

try {
  /* ---------------- 폰 390×844 ---------------- */
  await openAt(390, 844, true, 'M');
  console.log('tap 사진 칸:', JSON.stringify(await tap('.pp-visual[data-act="prop-img"]')));
  console.log('sheet:', await ev(SHEET));
  await shot('m-settings');

  /* 세 줄 채워 보기 — 제거·교체 체크 + 추가 요청 */
  await tap('.ppr-row[data-row="remove"] .ppr-lb');
  await type('[data-ppr="removeTx"]', '가전 교체, 가구 삭제');
  await type('[data-ppr="extraTx"]', '상부장은 아이보리, 하부장은 우드톤으로 적용해 주세요.');
  console.log('counter:', await ev("(document.querySelector('[data-cnt=\"extraTx\"]')||{textContent:''}).textContent"));
  await tap('.ppr-qb[data-ppr-q="high"]');
  await shot('m-settings-filled');
  console.log('filled draft:', await ev("JSON.stringify(state.pprDraft)"));
  console.log('rows state:', await ev("JSON.stringify([].map.call(document.querySelectorAll('.ppr-row'),function(r){return r.getAttribute('data-row')+(r.classList.contains('is-off')?':off':'')}))"));
  console.log('overlap/touch:', await ev("JSON.stringify([].map.call(document.querySelectorAll('.ppr-row .ppr-in'),function(e){var r=e.getBoundingClientRect();return {tag:e.tagName,h:Math.round(r.height)}}))"));

  /* 3D 렌더링 실행 — 엔진은 가로채 확인만(과금 없음) */
  console.log('tap 실행:', JSON.stringify(await tap('.ppr-run')));
  console.log('runs:', await ev("JSON.stringify(window.__runs)"));
  console.log('closed:', await ev("(document.getElementById('pprOverlay')||{}).hidden===true"));

  /* 다시 열어 적던 값이 남는지 */
  await ev("pprOpen(pppSelKey(currentSite())); 1");
  await sleep(500);
  console.log('reopen:', await ev(SHEET));
  await tap('[data-act="ppr-close"]');
  console.log('after close:', await ev("(document.getElementById('pprOverlay')||{}).hidden===true"));

  /* ---------------- PC 1440×900 ---------------- */
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await sleep(700);
  await ev("state.pprDraft=null; state.tab='proposal'; render(); window.scrollTo(0,0); 1");
  await sleep(1600);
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
