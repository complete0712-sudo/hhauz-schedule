// v40.71 로컬 검증 — 폰(390×844)에서
//   ① 하단 `더보기` → `이미지 렌더링` 이 실제로 그 화면으로 넘어가는지(#41750)
//   ② 고객제안서 위 `공간별 메테리얼 적용` 버튼 / `자재 변경 시 자동 실사화` 토글이 눌리는지(#41804)
//   ③ 마감재 리스트의 `[메테리얼 적용하기]` 가 눌리는지
//
// 진짜 손가락처럼 CDP Input.dispatchMouseEvent 로 그 자리를 누른다(JS .click() 은
// 위에 덮인 투명 요소를 건너뛰므로, 가려짐 버그를 못 잡는다).
// 가짜 Upstash 위에 앱을 띄우므로 라이브 데이터는 건드리지 않는다.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { startApp } from '../tests/helpers/app-server.mjs';

const CHROME = '/workspace/tools/chrome/chrome-linux64/chrome';
const DBG = 9581;
const OUT = '/workspace/shots/v40.71-local';
const PIN = '4030';
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const app = await startApp({ env: { EDIT_PIN: PIN } });
const env = Object.assign({}, process.env, { LD_LIBRARY_PATH: (process.env.LD_LIBRARY_PATH || '') + ':/workspace/tools/chrome/deps/usr/lib/x86_64-linux-gnu:/workspace/tools/libs2/usr/lib/x86_64-linux-gnu:/workspace/tools/chrome/deps/lib/x86_64-linux-gnu' });
const ch = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--window-size=1400,1000', '--user-data-dir=/tmp/v4071l' + Date.now(), '--remote-debugging-port=' + DBG, 'about:blank'], { env, stdio: 'ignore' });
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
const shot = async (n) => { const c = await cdp('Page.captureScreenshot', { format: 'png' }); const f = OUT + '/' + n + '.png'; fs.writeFileSync(f, Buffer.from(c.data, 'base64')); console.log('  shot', f); return f; };
/* 그 요소의 화면 좌표(중앙)를 구해 진짜 마우스로 누른다. */
async function tap(sel) {
  const box = await ev("(function(){var e=document.querySelector(" + JSON.stringify(sel) + "); if(!e) return null; var r=e.getBoundingClientRect(); if(!r.width||!r.height) return {zero:1,hidden:!!e.closest('[hidden]')}; var x=r.left+r.width/2, y=r.top+r.height/2; var top=document.elementFromPoint(x,y); return {x:x,y:y,w:Math.round(r.width),h:Math.round(r.height),top:top?{tag:top.tagName,cls:String(top.className||'').slice(0,60),act:top.getAttribute&&top.getAttribute('data-act'),inBtn:!!(top.closest&&top.closest(" + JSON.stringify(sel) + "))}:null};})()");
  if (!box || box.zero || box.x == null) return { ok: false, why: 'no-box', box };
  await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: box.x, y: box.y, button: 'none', clickCount: 0 });
  await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: box.x, y: box.y, button: 'left', clickCount: 1 });
  await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: box.x, y: box.y, button: 'left', clickCount: 1 });
  await sleep(900);
  box.ok = true;
  return box;
}
const overlay = () => ev("(function(){var o=document.getElementById('sdMatOverlay'); if(!o) return {none:1}; var cs=getComputedStyle(o); var r=o.getBoundingClientRect(); return {hidden:o.hidden, display:cs.display, z:cs.zIndex, pe:cs.pointerEvents, w:Math.round(r.width), h:Math.round(r.height)};})()");

try {
  await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await cdp('Page.navigate', { url: app.url + '/admin' });
  await sleep(3200);
  console.log('login:', await ev("(function(){var i=document.querySelector('#spPin, input[type=password]'); if(!i) return 'no-pin'; i.value='" + PIN + "'; i.dispatchEvent(new Event('input',{bubbles:true})); var b=document.querySelector('[data-act=sp-pin-ok], #spGo, button[type=submit]'); if(!b) return 'no-btn'; b.click(); return 'ok';})()"));
  await sleep(3000);
  console.log('canEdit:', await ev("JSON.stringify({canEdit:state.canEdit, tab:state.tab, sites:(state.sites||[]).length})"));

  /* ---- 씨앗: 공간 2곳 · 마감재 몇 종 · 공간 사진 ---- */
  const seeded = await ev(`(async function(){
    var r = await apiPost({ action:'create-site', site:{
      name:'모바일 검증 현장', pyeong:'24평', start:'2026-12-15', end:'2027-01-20',
      clientName:'검증', clientPhone:'010-0000-0000',
      proposal:{
        slots:{
          'living.wallpaper':{brand:'LX하우시스',name:'베니프 클래식',model:'LX-1',spec:'실크 18T',color:'아이보리',category:'wallpaper',categoryLabel:'벽지',status:'fixed'},
          'living.flooring':{brand:'구정마루',name:'강마루 오크',model:'GJ-9',category:'flooring',categoryLabel:'마루',status:'fixed'},
          'kitchen.counter':{brand:'LX하우시스',name:'칸스톤',model:'CS-1',color:'스노우 화이트',category:'countertop',categoryLabel:'상판',status:'fixed'}
        },
        layout:{ living:[{k:'wallpaper',label:'벽지',kind:'palette'},{k:'flooring',label:'바닥',kind:'palette'}],
                 kitchen:[{k:'counter',label:'상판',kind:'palette'}] }
      }
    }});
    applyServerState(r, {force:true});
    var s = (state.sites||[]).filter(function(x){return x.name==='모바일 검증 현장'})[0];
    if(!s) return 'no-site';
    state.currentId = s.id;
    return JSON.stringify({id:s.id, spaces:(spacesOf(s.proposal)||[]).map(function(x){return x.key+':'+x.ko})});
  })()`);
  console.log('seed:', seeded);

  /* ---- ②-1 제안서 위 공간별 메테리얼 적용 줄 ---- */
  await ev("state.tab='proposal'; render(); 1");
  await sleep(1500);
  await shot('01-proposal-390');
  console.log('strip:', await ev("(function(){var s=document.querySelector('.sdm-strip'); if(!s) return {none:1}; var r=s.getBoundingClientRect(); var cs=getComputedStyle(s); return {y:Math.round(r.top),h:Math.round(r.height),btns:document.querySelectorAll('.sdm-strip .sdm-sp').length,auto:document.querySelectorAll('[data-act=sdmat-auto]').length,pe:cs.pointerEvents,vis:cs.visibility};})()"));
  const tapStrip = await tap('.sdm-strip .sdm-sp');
  console.log('tap strip:', JSON.stringify(tapStrip));
  console.log('overlay after strip tap:', JSON.stringify(await overlay()));
  await shot('02-after-strip-tap-390');
  /* 창이 열렸으면 ESC 로 닫는다. */
  await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await sleep(400);
  console.log('overlay after esc:', JSON.stringify(await overlay()));

  /* ---- ②-2 자동 실사화 토글 ---- */
  const before = await ev("JSON.stringify({auto:!!(currentSite().proposal||{}).renderAuto})");
  const tapAuto = await tap('.sdm-strip [data-act=sdmat-auto]');
  await sleep(1200);
  const after = await ev("JSON.stringify({auto:!!(currentSite().proposal||{}).renderAuto, on:!!document.querySelector('.sdm-auto.on')})");
  console.log('tap auto:', JSON.stringify(tapAuto), before, '->', after);
  await shot('03-after-auto-tap-390');

  /* ---- ③ 마감재 리스트의 [메테리얼 적용하기] ---- */
  await ev("state.finDetail=''; state.tab='finish'; render(); 1");
  await sleep(1800);
  const fin = await ev("(function(){var b=document.querySelector('[data-act=sd-mat]'); return {count:document.querySelectorAll('[data-act=sd-mat]').length, first:b?{cls:String(b.className), space:b.getAttribute('data-space'), txt:(b.innerText||'').trim().slice(0,20)}:null};})()");
  console.log('finish screen:', JSON.stringify(fin));
  if (fin && fin.count) {
    const tapFin = await tap("[data-act='sd-mat']");
    console.log('tap finish:', JSON.stringify(tapFin));
    console.log('overlay after finish tap:', JSON.stringify(await overlay()));
    await shot('04-after-finish-tap-390');
    await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await sleep(300);
  }

  /* ---- ① 더보기 → 이미지 렌더링 ---- */
  await ev("state.tab='schedule'; state.subTab='tasks'; render(); 1");
  await sleep(1200);
  const moreOpen = await ev("(function(){var b=document.querySelector('[data-nav=more]'); if(!b) return 'no-more-btn'; b.click(); return document.querySelectorAll('#allList button').length;})()");
  await sleep(700);
  await shot('05-more-sheet-390');
  console.log('more sheet buttons:', moreOpen);
  console.log('more items:', await ev("JSON.stringify([].slice.call(document.querySelectorAll('#allList button')).map(function(b){return (b.textContent||'').trim()+'|act='+b.getAttribute('data-act')+'|tab='+b.getAttribute('data-tab')}))"));
  const tapSamdo = await tap("#allList [data-act='tab']");
  await sleep(2000);
  console.log('tap samdo:', JSON.stringify(tapSamdo));
  console.log('after samdo:', await ev("JSON.stringify({tab:state.tab, sub:(window.SAMDO&&SAMDO.sub)||'', sheetHidden:document.getElementById('allSheet')?document.getElementById('allSheet').hidden:null, hasScreen:!!document.querySelector('.sd-start, .sd-wrap, .sd-kpis, [data-sdact]')})"));
  await shot('06-samdo-from-more-390');
  console.log('errors:', JSON.stringify(errs.slice(0, 8)));
} catch (e) {
  console.log('ERR', e && (e.message || e));
} finally {
  try { ws.close(); } catch (e) {}
  try { ch.kill('SIGKILL'); } catch (e) {}
  try { await app.close(); } catch (e) {}
  console.log('done');
}
