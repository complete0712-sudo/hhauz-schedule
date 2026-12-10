// v40.77 라이브 확인 — 배포본에서 `< 이미지 렌더링 설정` 창의 `작업 지시`가
//   세 줄(조명 · 분위기 / 특정 객체 제거 · 교체 / 추가 요청)만인지,
//   뺀 두 줄(색상 · 자재 변경 · 조명 · 분위기 수정)이 화면에 없는지, 창이 폰 한 화면에 들어오는지.
//   읽기 전용 — 저장·업로드·실제 렌더링 없음(엔진 호출은 가로채 확인만). PIN 은 브리프(plan.md)에서만 읽는다.
//   node --experimental-websocket tools/v4077-live.mjs
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const CHROME = '/workspace/tools/chrome/chrome-linux64/chrome';
const BASE = process.env.BASE || 'https://hhauz-schedule.vercel.app';
const OUT = process.env.OUT || '/workspace/shots/v40.77-live';
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* PIN 은 이 작업의 브리프에서만 읽는다 */
const PLAN_DIR = fs.readdirSync('/workspace/handoffs').filter((d) => d.indexOf('v40-77') >= 0)[0];
const PLAN = fs.readFileSync(path.join('/workspace/handoffs', PLAN_DIR, 'plan.md'), 'utf8');
const PIN = (PLAN.match(/PIN `(\d{4,8})`/) || [])[1];
if (!PIN) { console.log('PIN 없음'); process.exit(1); }

const DBG = 9748;
const env = Object.assign({}, process.env, { LD_LIBRARY_PATH: (process.env.LD_LIBRARY_PATH || '') + ':/workspace/tools/chrome/deps/usr/lib/x86_64-linux-gnu:/workspace/tools/libs2/usr/lib/x86_64-linux-gnu:/workspace/tools/chrome/deps/lib/x86_64-linux-gnu' });
const ch = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--window-size=1460,1000', '--user-data-dir=/tmp/v4077live' + Date.now(), '--remote-debugging-port=' + DBG, 'about:blank'], { env, stdio: 'ignore' });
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

const SHEET = `JSON.stringify({
  open:(document.getElementById('pprOverlay')||{}).hidden===false,
  ver:(document.querySelector('script[src*=app-core]')||{}).src,
  title:(document.querySelector('.ppr-h b')||{textContent:''}).textContent,
  rows:[].map.call(document.querySelectorAll('.ppr-row'),function(r){return (r.querySelector('input[type=checkbox]').checked?'☑ ':'☐ ')+r.querySelector('b').textContent+' | '+((r.querySelector('.ppr-in')||{tagName:''}).tagName||'')}),
  rowCount:document.querySelectorAll('.ppr-row').length,
  gone:{color:!!document.querySelector('[data-ppr=\\"colorTx\\"]'), lightMod:!!document.querySelector('[data-ppr=\\"lightModTx\\"]'), datalist:!!document.getElementById('pprColorList')},
  labels:/(색상 · 자재 변경|조명 · 분위기 수정)/.test((document.getElementById('pprOverlay')||{textContent:''}).textContent||''),
  q:[].map.call(document.querySelectorAll('.ppr-qb'),function(e){return (e.classList.contains('on')?'● ':'○ ')+e.textContent}),
  run:(document.querySelector('.ppr-run')||{textContent:''}).textContent.trim(),
  box:(function(){var e=document.querySelector('.ppr'); if(!e) return null; var r=e.getBoundingClientRect(); var b=document.querySelector('.ppr-b'); return Math.round(r.width)+'x'+Math.round(r.height)+' / body scrollH '+Math.round(b.scrollHeight)+' clientH '+Math.round(b.clientHeight);})()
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
  console.log('errors:', JSON.stringify(errs.slice(0, 8)));
} catch (e) {
  console.log('ERR', e && (e.message || e));
} finally {
  try { ws.close(); } catch (e) {}
  try { ch.kill('SIGKILL'); } catch (e) {}
  console.log('done');
}
