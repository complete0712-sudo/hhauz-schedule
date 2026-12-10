// v40.76 라이브 확인 — 배포본에서
//   ① 고객 제안서 화면이 v40.71 그대로인지(상호명 · PDF·인쇄 · A4 판 · 스텝 바/카드 없음)
//   ② 그 화면의 공간 사진 칸을 누르면 `< 이미지 렌더링 설정` 창이 뜨는지
//   ③ 창 안에서 사진 등록 · 작업 지시 · 결과 화질 · 3D 렌더링 실행이 그대로인지(엔진은 가로채 확인만 · 과금 없음)
//   읽기 전용 — 저장·업로드·실제 렌더링 없음. 관리자 PIN 은 브리프(plan.md)에서만 읽는다.
//
//   node --experimental-websocket tools/v4076-live.mjs
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const CHROME = '/workspace/tools/chrome/chrome-linux64/chrome';
const BASE = process.env.BASE || 'https://hhauz-schedule.vercel.app';
const OUT = process.env.OUT || '/workspace/shots/v40.76-live';
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* PIN 은 이 작업의 브리프에서만 읽는다 */
const PLAN_DIR = fs.readdirSync('/workspace/handoffs').filter((d) => d.indexOf('v40-76') >= 0)[0];
const PLAN = fs.readFileSync(path.join('/workspace/handoffs', PLAN_DIR, 'plan.md'), 'utf8');
const PIN = (PLAN.match(/PIN `(\d{4,8})`/) || [])[1];
if (!PIN) { console.log('PIN 없음'); process.exit(1); }

const DBG = 9742;
const env = Object.assign({}, process.env, { LD_LIBRARY_PATH: (process.env.LD_LIBRARY_PATH || '') + ':/workspace/tools/chrome/deps/usr/lib/x86_64-linux-gnu:/workspace/tools/libs2/usr/lib/x86_64-linux-gnu:/workspace/tools/chrome/deps/lib/x86_64-linux-gnu' });
const ch = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--window-size=1460,1000', '--user-data-dir=/tmp/v4076live' + Date.now(), '--remote-debugging-port=' + DBG, 'about:blank'], { env, stdio: 'ignore' });
let t = null;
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
const shot = async (n) => { const c = await cdp('Page.captureScreenshot', { format: 'png' }); const f = OUT + '/' + n + '.png'; fs.writeFileSync(f, Buffer.from(c.data, 'base64')); console.log('  shot', f); };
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
const escKey = async () => { await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }); await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }); await sleep(400); };

const SHAPE = `(function(){
  var q = function(s){ return document.querySelector(s); };
  var doc = document.scrollingElement || document.documentElement;
  return JSON.stringify({
    ver: (q('script[src*=app-core]')||{}).src,
    firm: !!q('.pp-firm #ppFirmName'),
    tools: [].map.call(document.querySelectorAll('.pp-tools [data-act]'), function(b){ return b.getAttribute('data-act'); }).filter(function(v,i,a){ return a.indexOf(v)===i; }),
    note: (q('.pp-note')||{textContent:''}).textContent.slice(0, 24),
    pages: document.querySelectorAll('#ppStack .pp-page').length,
    photos: document.querySelectorAll('.pp-visual[data-act="prop-img"]').length,
    ppp: document.querySelectorAll('[class*="ppp-"]').length,
    strip: document.querySelectorAll('.sdm-strip').length,
    scrollH: Math.round(doc.scrollHeight), clientH: Math.round(doc.clientHeight)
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
  await cdp('Page.navigate', { url: BASE + '/admin' });
  await sleep(4200);
  console.log(tag, 'login:', await ev("(function(){var i=document.querySelector('#spPin, input[type=password]'); if(!i) return 'no-pin'; i.value='" + PIN + "'; i.dispatchEvent(new Event('input',{bubbles:true})); var b=document.querySelector('[data-act=sp-pin-ok], #spGo, button[type=submit]'); if(!b) return 'no-btn'; b.click(); return 'ok';})()"));
  await sleep(5200);
  console.log(tag, 'site:', await ev("(function(){var list=(state.sites||[]); var s=list.filter(function(x){return x.name&&x.name.indexOf('두산알프')>=0})[0]||list.filter(function(x){return x.proposal&&Object.keys(x.proposal.slots||{}).length})[0]; if(!s) return 'none'; state.currentId=s.id; state.tab='proposal'; state.pprDraft=null; window.__runs=[]; sdmExecute=function(k,o){ window.__runs.push({k:k,o:o}); }; render(); window.scrollTo(0,0); return JSON.stringify({name:s.name, spaces:pppSpaces(s).length});})()"));
  await sleep(2600);
  await ev('window.scrollTo(0,0); 1');
  await sleep(500);
  console.log(tag, await ev(SHAPE));
  await shot(tag + '-proposal');
}

try {
  /* ---------------- PC 1440×900 ---------------- */
  await openAt(1440, 900, false, 'pc');
  console.log('PC tap 사진 칸:', JSON.stringify(await tap('.pp-visual[data-act="prop-img"]')));
  console.log('pc sheet:', await ev(SHEET));
  await shot('pc-settings');
  await tap('[data-act="ppr-close"]');
  console.log('pc closed:', await ev("(document.getElementById('pprOverlay')||{}).hidden===true"));

  /* ---------------- 폰 390×844 ---------------- */
  await openAt(390, 844, true, 'm');
  console.log('M tap 사진 칸:', JSON.stringify(await tap('.pp-visual[data-act="prop-img"]')));
  console.log('m sheet:', await ev(SHEET));
  await shot('m-settings');
  /* 사진 등록하기 → 사진 고르기 창(설정 창 위) — 실제 업로드·저장 없음 */
  console.log('tap 사진 등록:', JSON.stringify(await tap('.ppr-photo')));
  console.log('photo picker:', await ev("JSON.stringify({mat:(document.getElementById('matOverlay')||{}).hidden===false, after:state.pprAfterPhoto, pprStillOpen:(document.getElementById('pprOverlay')||{}).hidden===false})"));
  await ev("(function(){if(typeof closeMatPicker==='function') closeMatPicker(); return 1})()");
  await sleep(500);
  console.log('errors:', JSON.stringify(errs.slice(0, 8)));
} catch (e) {
  console.log('ERR', e && (e.message || e));
} finally {
  try { ws.close(); } catch (e) {}
  try { ch.kill('SIGKILL'); } catch (e) {}
  console.log('done');
}
