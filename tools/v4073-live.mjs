// v40.73 라이브 확인 — 실제 배포본(https://hhauz-schedule.vercel.app)의 고객 제안서 화면이
//   폰 390×844 · PC 1440×900 에서 세로 스크롤 없이 01~04 를 다 보여 주는지 재고,
//   기능(공간 전환 · [변경] · 자재 변경하기 · 비교 보기 · PDF 미리보기)이 그대로인지 눌러 본다.
//   읽기 전용 — 저장·생성·삭제·렌더링(API 과금) 없음. 관리자 PIN 은 브리프(plan.md)에서만 읽는다.
//
//   node --experimental-websocket tools/v4073-live.mjs
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const CHROME = '/workspace/tools/chrome/chrome-linux64/chrome';
const BASE = process.env.BASE || 'https://hhauz-schedule.vercel.app';
const OUT = '/workspace/shots/v40.73-live';
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const PLAN_DIR = fs.readdirSync('/workspace/handoffs').filter((d) => d.indexOf('v40-73') >= 0)[0];
const PLAN = fs.readFileSync(path.join('/workspace/handoffs', PLAN_DIR, 'plan.md'), 'utf8');
const PIN = (PLAN.match(/PIN `(\d{4,8})`/) || [])[1];
if (!PIN) { console.log('PIN 없음'); process.exit(1); }

const DBG = 9661;
const env = Object.assign({}, process.env, { LD_LIBRARY_PATH: (process.env.LD_LIBRARY_PATH || '') + ':/workspace/tools/chrome/deps/usr/lib/x86_64-linux-gnu:/workspace/tools/libs2/usr/lib/x86_64-linux-gnu:/workspace/tools/chrome/deps/lib/x86_64-linux-gnu' });
const ch = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--window-size=1460,1000', '--user-data-dir=/tmp/v4073live' + Date.now(), '--remote-debugging-port=' + DBG, 'about:blank'], { env, stdio: 'ignore' });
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
const ev = async (x) => { const r = await cdp('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); return r.exceptionDetails ? { err: String((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text).slice(0, 300) } : r.result.value; };
const shot = async (n) => { const c = await cdp('Page.captureScreenshot', { format: 'png' }); const f = OUT + '/' + n + '.png'; fs.writeFileSync(f, Buffer.from(c.data, 'base64')); console.log('  shot', f); };
async function tap(sel) {
  await ev("(function(){var e=document.querySelector(" + JSON.stringify(sel) + "); if(e&&e.scrollIntoView) e.scrollIntoView({block:'center'}); return 1})()");
  await sleep(350);
  const box = await ev("(function(){var e=document.querySelector(" + JSON.stringify(sel) + "); if(!e) return null; var r=e.getBoundingClientRect(); if(!r.width||!r.height) return {zero:1}; var x=r.left+r.width/2, y=r.top+r.height/2; var top=document.elementFromPoint(x,y); return {x:x,y:y,w:Math.round(r.width),h:Math.round(r.height),top:top?{tag:top.tagName,act:top.getAttribute&&top.getAttribute('data-act'),inBtn:!!(top.closest&&top.closest(" + JSON.stringify(sel) + "))}:null};})()");
  if (!box || box.zero || box.x == null) return { ok: false, why: 'no-box', box };
  await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: box.x, y: box.y, button: 'none', clickCount: 0 });
  await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: box.x, y: box.y, button: 'left', clickCount: 1 });
  await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: box.x, y: box.y, button: 'left', clickCount: 1 });
  await sleep(900);
  box.ok = true;
  return box;
}
const esc = async () => { await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }); await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }); await sleep(500); };
const st = () => ev("JSON.stringify({ver:(document.querySelector('script[src*=app-core]')||{}).src, ppSpace:state.ppSpace, mat:(document.getElementById('matOverlay')||{}).hidden===false, cmp:(document.getElementById('pppCmpOverlay')||{}).hidden===false, pv:(document.getElementById('pvOverlay')||{}).hidden===false, cur:(document.querySelector('.ppp-cur')||{textContent:''}).textContent})");

const MEASURE = `(function(){
  var q = function(s){ return document.querySelector(s); };
  var box = function(s){ var e = q(s); if(!e) return null; var r = e.getBoundingClientRect(); return {top:Math.round(r.top), h:Math.round(r.height)}; };
  var doc = document.scrollingElement || document.documentElement;
  var prev = q('.ppp-prev'), tb = q('.tabbar');
  var vis = function(s){ var e = q(s); if(!e) return false; var r = e.getBoundingClientRect(); var lim = tb && tb.getBoundingClientRect().height ? tb.getBoundingClientRect().top : window.innerHeight; return r.bottom <= lim + 1 && r.top >= 0; };
  return JSON.stringify({
    scrollH: Math.round(doc.scrollHeight), clientH: Math.round(doc.clientHeight),
    fits: Math.round(doc.scrollHeight) <= Math.round(doc.clientHeight),
    tabbarTop: tb ? Math.round(tb.getBoundingClientRect().top) : null,
    bottomGap: prev && tb && tb.getBoundingClientRect().height ? Math.round(tb.getBoundingClientRect().top - prev.getBoundingClientRect().bottom) : (prev ? Math.round(window.innerHeight - prev.getBoundingClientRect().bottom) : null),
    see: { s1: vis('.ppp > .ppp-sec'), s2: vis('.ppp-detail'), s3: vis('.ppp-b2 > .ppp-sec:nth-child(2)'), s4: vis('.ppp-prev') },
    top: box('.ppp-top'), steps: box('.ppp-steps'), s1: box('.ppp > .ppp-sec'), spaces: box('.ppp-spaces'),
    spaceCols: q('.ppp-spaces') ? getComputedStyle(q('.ppp-spaces')).gridTemplateColumns.split(' ').length : null,
    detail: box('.ppp-detail'), b2: box('.ppp-b2'), photo: box('.ppp-photo'), prev: box('.ppp-prev'),
    mats: document.querySelectorAll('.ppp-mat').length, photoH: q('.ppp-photo') ? getComputedStyle(q('.ppp-photo')).height : null,
    ver: (q('script[src*=app-core]')||{}).src
  });
})()`;

try {
  /* ---------------- 폰 390×844 ---------------- */
  await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await cdp('Page.navigate', { url: BASE + '/admin' });
  await sleep(4200);
  console.log('login:', await ev("(function(){var i=document.querySelector('#spPin, input[type=password]'); if(!i) return 'no-pin'; i.value='" + PIN + "'; i.dispatchEvent(new Event('input',{bubbles:true})); var b=document.querySelector('[data-act=sp-pin-ok], #spGo, button[type=submit]'); if(!b) return 'no-btn'; b.click(); return 'ok';})()"));
  await sleep(5200);
  console.log('site:', await ev("(function(){var list=(state.sites||[]); var s=list.filter(function(x){return x.name&&x.name.indexOf('두산알프')>=0})[0]||list.filter(function(x){return x.proposal&&Object.keys(x.proposal.slots||{}).length})[0]; if(!s) return 'none'; state.currentId=s.id; state.tab='proposal'; state.ppSpace=''; state.ppMatMore=false; render(); window.scrollTo(0,0); return JSON.stringify({name:s.name, spaces:pppSpaces(s).length});})()"));
  await sleep(2600);
  await ev('window.scrollTo(0,0); 1');
  await sleep(400);
  console.log('M', await ev(MEASURE));
  await shot('m-proposal');
  console.log('steps:', await ev("JSON.stringify([].slice.call(document.querySelectorAll('.ppp-step')).map(function(e){return e.className.replace('ppp-step','').trim()+'|'+e.textContent.trim()}))"));
  console.log('spaces:', await ev("JSON.stringify([].slice.call(document.querySelectorAll('.ppp-sp')).map(function(e){return e.textContent.trim()}))"));

  /* 기능 — 공간 전환 */
  const tapSp = await tap('.ppp-sp:not(.is-on)');
  console.log('tap space:', JSON.stringify(tapSp), await st());
  await shot('m-proposal-space');
  await tap('.ppp-sp.is-on');

  /* [변경] → 자재 고르기 창 */
  const tapChg = await tap('.ppp-mat .ppp-chg');
  console.log('tap 변경:', JSON.stringify(tapChg), await st());
  await shot('m-proposal-mat');
  await esc();

  /* 자재 변경하기 2×2 */
  const tapCat = await tap(".ppp-cat[data-g='wall']");
  console.log('tap 자재 변경하기:', JSON.stringify(tapCat), await st());
  await esc();

  /* 더 보기 — 자재가 많은 공간(거실 9종)에서 2줄 + `7종 더 보기` 로 접히는지 */
  console.log('거실:', await ev("(function(){var b=document.querySelector('.ppp-sp[data-space=\"living\"]'); if(!b) return 'none'; b.click(); return 1})()"));
  await sleep(900);
  console.log('거실 접힘:', await ev("JSON.stringify({rows:document.querySelectorAll('.ppp-mat').length, more:(document.querySelector('.ppp-more')||{textContent:null}).textContent, fits:Math.round((document.scrollingElement||document.documentElement).scrollHeight)<=Math.round((document.scrollingElement||document.documentElement).clientHeight)})"));
  await shot('m-proposal-more-closed');
  const more = await ev("(function(){var b=document.querySelector('.ppp-more'); if(!b) return 'none'; var t=b.textContent.trim(); b.click(); return t;})()");
  await sleep(600);
  console.log('더 보기 누름:', more, '→ rows:', await ev("document.querySelectorAll('.ppp-mat').length"), 'scrollW:', await ev("Math.round((document.scrollingElement||document.documentElement).scrollWidth)"));
  await shot('m-proposal-more-open');
  await ev("(function(){var b=document.querySelector('.ppp-more'); if(b) b.click(); state.ppSpace=''; render(); window.scrollTo(0,0); return 1})()");
  await sleep(800);

  /* 비교 보기 */
  const tapCmp = await tap(".ppp-rb[data-act='ppp-compare']");
  console.log('tap 비교 보기:', JSON.stringify(tapCmp), await st());
  await shot('m-proposal-compare');
  await tap("[data-act='ppp-cmp-close']");

  /* PDF · 인쇄 미리보기 (A4 15장) */
  const tapPv = await tap('.ppp-pbtn');
  await sleep(1200);
  console.log('tap PDF·인쇄 미리보기:', JSON.stringify(tapPv), await st());
  console.log('preview:', await ev("JSON.stringify({pages:document.querySelectorAll('#pvStage .pp-page').length, sub:(document.getElementById('pvSub')||{textContent:''}).textContent})"));
  await shot('m-proposal-preview');
  await esc();

  /* ---------------- PC 1440×900 ---------------- */
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await sleep(700);
  await ev("state.ppSpace=''; state.tab='proposal'; render(); window.scrollTo(0,0); 1");
  await sleep(1600);
  console.log('PC', await ev(MEASURE));
  await shot('pc-proposal');
  const pv2 = await tap('.ppp-pbtn');
  await sleep(1400);
  console.log('pc preview:', JSON.stringify(pv2), await st());
  await shot('pc-proposal-preview');
  await esc();
  console.log('errors:', JSON.stringify(errs.slice(0, 8)));
} catch (e) {
  console.log('ERR', e && (e.message || e));
} finally {
  try { ws.close(); } catch (e) {}
  try { ch.kill('SIGKILL'); } catch (e) {}
  console.log('done');
}
