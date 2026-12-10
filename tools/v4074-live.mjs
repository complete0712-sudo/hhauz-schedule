// v40.74 라이브 확인 — 실제 배포본에서
//   ① 폰 390×844 · PC 1440×900 한 화면(01~04 스크롤 0) ② 02 가 `메테리얼 인식하기` + [변경] 뿐인지
//   ③ 사진 없는 공간에서 `현장 사진 등록 안내` 가 시안대로 뜨고 [사진 등록하기]가 사진 창으로 이어지는지
//   ④ 03 의 렌더링 실행 · 다시 인식 · 비교 보기 · A4 미리보기가 그대로인지.
//   읽기 전용 — 저장·업로드·렌더링(API 과금) 없음. 관리자 PIN 은 브리프(plan.md)에서만 읽는다.
//
//   node --experimental-websocket tools/v4074-live.mjs
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const CHROME = '/workspace/tools/chrome/chrome-linux64/chrome';
const BASE = process.env.BASE || 'https://hhauz-schedule.vercel.app';
const OUT = '/workspace/shots/v40.74-live';
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const PLAN_DIR = fs.readdirSync('/workspace/handoffs').filter((d) => d.indexOf('v40-73') >= 0)[0];
const PLAN = fs.readFileSync(path.join('/workspace/handoffs', PLAN_DIR, 'plan.md'), 'utf8');
const PIN = (PLAN.match(/PIN `(\d{4,8})`/) || [])[1];
if (!PIN) { console.log('PIN 없음'); process.exit(1); }

const DBG = 9701;
const env = Object.assign({}, process.env, { LD_LIBRARY_PATH: (process.env.LD_LIBRARY_PATH || '') + ':/workspace/tools/chrome/deps/usr/lib/x86_64-linux-gnu:/workspace/tools/libs2/usr/lib/x86_64-linux-gnu:/workspace/tools/chrome/deps/lib/x86_64-linux-gnu' });
const ch = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--window-size=1460,1000', '--user-data-dir=/tmp/v4074live' + Date.now(), '--remote-debugging-port=' + DBG, 'about:blank'], { env, stdio: 'ignore' });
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
  const box = await ev("(function(){var e=document.querySelector(" + JSON.stringify(sel) + "); if(!e) return null; var r=e.getBoundingClientRect(); if(!r.width||!r.height) return {zero:1}; var x=r.left+r.width/2, y=r.top+r.height/2; var top=document.elementFromPoint(x,y); return {x:x,y:y,w:Math.round(r.width),h:Math.round(r.height),inBtn:!!(top&&top.closest&&top.closest(" + JSON.stringify(sel) + "))};})()");
  if (!box || box.zero) return { ok: false, box };
  await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: box.x, y: box.y, button: 'none', clickCount: 0 });
  await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: box.x, y: box.y, button: 'left', clickCount: 1 });
  await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: box.x, y: box.y, button: 'left', clickCount: 1 });
  await sleep(900);
  box.ok = true;
  return box;
}
const esc = async () => { await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }); await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }); await sleep(500); };
const st = () => ev("JSON.stringify({ver:(document.querySelector('script[src*=app-core]')||{}).src, ppSpace:state.ppSpace, guide:(document.getElementById('pppGuideOverlay')||{}).hidden===false, mat:(document.getElementById('matOverlay')||{}).hidden===false, cmp:(document.getElementById('pppCmpOverlay')||{}).hidden===false, pv:(document.getElementById('pvOverlay')||{}).hidden===false, cur:(document.querySelector('.ppp-cur')||{textContent:''}).textContent})");

const MEASURE = `(function(){
  var q = function(s){ return document.querySelector(s); };
  var doc = document.scrollingElement || document.documentElement;
  var prev = q('.ppp-prev'), tb = q('.tabbar');
  var vis = function(s){ var e = q(s); if(!e) return false; var r = e.getBoundingClientRect(); var lim = tb && tb.getBoundingClientRect().height ? tb.getBoundingClientRect().top : window.innerHeight; return r.bottom <= lim + 1 && r.top >= 0; };
  return JSON.stringify({
    scrollH: Math.round(doc.scrollHeight), clientH: Math.round(doc.clientHeight),
    fits: Math.round(doc.scrollHeight) <= Math.round(doc.clientHeight),
    bottomGap: prev && tb && tb.getBoundingClientRect().height ? Math.round(tb.getBoundingClientRect().top - prev.getBoundingClientRect().bottom) : (prev ? Math.round(window.innerHeight - prev.getBoundingClientRect().bottom) : null),
    see: { s1: vis('.ppp > .ppp-sec'), s2: vis('.ppp-card'), s3: vis('.ppp-b2 > .ppp-sec:nth-child(2)'), s4: vis('.ppp-prev') },
    ver: (q('script[src*=app-core]')||{}).src,
    rec: q('.ppp-rec') ? q('.ppp-rec').textContent.trim() : null,
    cats: document.querySelectorAll('.ppp-cat').length,
    strip: document.querySelectorAll('.sdm-strip,.sdm-sp,.sdm-auto').length,
    chg: document.querySelectorAll('.ppp-mat .ppp-chg').length,
    mats: document.querySelectorAll('.ppp-mat').length,
    photoH: q('.ppp-photo') ? getComputedStyle(q('.ppp-photo')).height : null,
    secH: [].map.call(document.querySelectorAll('.ppp-sec'), function(e){ return Math.round(e.getBoundingClientRect().height); })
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

  /* 02 — 메테리얼 인식하기 · [변경] */
  console.log('tap 메테리얼 인식하기:', JSON.stringify(await tap('.ppp-rec')), await st());
  await sleep(1200);
  await shot('m-relearn');
  const tapChg = await tap('.ppp-mat .ppp-chg');
  console.log('tap 변경:', JSON.stringify(tapChg), await st());
  await shot('m-mat');
  await esc();

  /* 사진 없는 공간 → 원본 사진 빈 칸 → 현장 사진 등록 안내 */
  console.log('space w/o photo:', await ev("(function(){var s=currentSite(), p=proposalOf(s); var list=pppSpaces(s); for (var i=0;i<list.length;i++){ if(!pppPhotoSrc(p,list[i].key)){ state.ppSpace=list[i].key; state.ppMatMore=false; render(); window.scrollTo(0,0); return list[i].ko; } } return 'none';})()"));
  await sleep(900);
  console.log('tap 원본 사진 빈 칸:', JSON.stringify(await tap('.ppp-photo:not(.is-res)')));
  console.log('guide:', await ev("JSON.stringify({open:(document.getElementById('pppGuideOverlay')||{}).hidden===false, title:(document.querySelector('.ppp-guide h2')||{textContent:''}).textContent, sub:(document.querySelector('.ppp-guide-sub')||{innerText:''}).innerText.replace(/\\n/g,' / '), steps:[].map.call(document.querySelectorAll('.ppp-guide-l li'),function(e){return e.innerText.replace(/\\n/g,' ')}), acts:[].map.call(document.querySelectorAll('.ppp-guide-acts .ppp-gb'),function(e){return e.textContent.trim()}), box:(function(){var e=document.querySelector('.ppp-guide'); if(!e) return null; var r=e.getBoundingClientRect(); return Math.round(r.width)+'x'+Math.round(r.height);})()})"));
  await shot('m-guide');

  /* 렌더링 실행도 같은 안내로 */
  await tap('[data-act="ppp-guide-close"]');
  await sleep(400);
  console.log('tap 렌더링 실행:', JSON.stringify(await tap('.ppp-rb[data-act="ppp-run"]')));
  console.log('guide again:', await ev("(document.getElementById('pppGuideOverlay')||{}).hidden===false"));

  /* [사진 등록하기] → 사진 등록 창(업로드는 하지 않는다 · 읽기 전용) */
  console.log('tap 사진 등록하기:', JSON.stringify(await tap('[data-act="ppp-guide-photo"]')), await st());
  await shot('m-guide-photo');
  await ev("(function(){if(typeof closeMatPicker==='function') closeMatPicker(); return 1})()");
  await sleep(500);

  /* 비교 보기 · A4 미리보기 그대로 */
  await ev("(function(){state.ppSpace=''; state.ppMatMore=false; render(); window.scrollTo(0,0); return 1})()");
  await sleep(900);
  console.log('tap 비교 보기:', JSON.stringify(await tap(".ppp-rb[data-act='ppp-compare']")), await st());
  await shot('m-compare');
  await tap("[data-act='ppp-cmp-close']");
  console.log('tap PDF·인쇄 미리보기:', JSON.stringify(await tap('.ppp-pbtn')), await st());
  console.log('preview:', await ev("JSON.stringify({pages:document.querySelectorAll('#pvStage .pp-page').length, sub:(document.getElementById('pvSub')||{textContent:''}).textContent})"));
  await shot('m-preview');
  await esc();

  /* ---------------- PC 1440×900 ---------------- */
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await sleep(700);
  await ev("state.ppSpace=''; state.tab='proposal'; render(); window.scrollTo(0,0); 1");
  await sleep(1600);
  console.log('PC', await ev(MEASURE));
  await shot('pc-proposal');
  await ev("pppGuideOpen(pppSelKey(currentSite())); 1");
  await sleep(500);
  await shot('pc-guide');
  await tap('[data-act="ppp-guide-close"]');
  console.log('errors:', JSON.stringify(errs.slice(0, 8)));
} catch (e) {
  console.log('ERR', e && (e.message || e));
} finally {
  try { ws.close(); } catch (e) {}
  try { ch.kill('SIGKILL'); } catch (e) {}
  console.log('done');
}
