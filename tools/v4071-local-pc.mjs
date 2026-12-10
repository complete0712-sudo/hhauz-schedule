// v40.71 로컬 보조 확인 — ① PC(1440×900) 제안서의 메테리얼 버튼 ② 마감재 리스트의 [메테리얼 적용하기]
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { startApp } from '../tests/helpers/app-server.mjs';

const CHROME = '/workspace/tools/chrome/chrome-linux64/chrome';
const DBG = 9583;
const OUT = '/workspace/shots/v40.71-local';
const PIN = '4030';
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const app = await startApp({ env: { EDIT_PIN: PIN } });
const env = Object.assign({}, process.env, { LD_LIBRARY_PATH: (process.env.LD_LIBRARY_PATH || '') + ':/workspace/tools/chrome/deps/usr/lib/x86_64-linux-gnu:/workspace/tools/libs2/usr/lib/x86_64-linux-gnu:/workspace/tools/chrome/deps/lib/x86_64-linux-gnu' });
const ch = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--window-size=1500,1000', '--user-data-dir=/tmp/v4071p' + Date.now(), '--remote-debugging-port=' + DBG, 'about:blank'], { env, stdio: 'ignore' });
let t = null;
for (let i = 0; i < 150; i++) { try { const r = await fetch('http://127.0.0.1:' + DBG + '/json/list'); if (r.ok) { t = await r.json(); break; } } catch (e) {} await sleep(200); }
const ws = new WebSocket(t.find((x) => x.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let id = 0;
const cdp = (m, p) => new Promise((res, rej) => { const mid = ++id; const on = (e) => { let j; try { j = JSON.parse(e.data); } catch (_) { return; } if (j.id === mid) { ws.removeEventListener('message', on); j.error ? rej(j.error) : res(j.result); } }; ws.addEventListener('message', on); ws.send(JSON.stringify({ id: mid, method: m, params: p || {} })); });
await cdp('Page.enable'); await cdp('Runtime.enable');
const errs = [];
ws.addEventListener('message', (e) => { let j; try { j = JSON.parse(e.data); } catch (_) { return; } if (j.method === 'Runtime.exceptionThrown') errs.push(String((j.params.exceptionDetails.exception && j.params.exceptionDetails.exception.description) || j.params.exceptionDetails.text).slice(0, 200)); });
const ev = async (x) => { const r = await cdp('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); return r.exceptionDetails ? { err: String((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text).slice(0, 300) } : r.result.value; };
const shot = async (n) => { const c = await cdp('Page.captureScreenshot', { format: 'png' }); const f = OUT + '/' + n + '.png'; fs.writeFileSync(f, Buffer.from(c.data, 'base64')); console.log('  shot', f); };
async function tap(sel) {
  const box = await ev("(function(){var e=document.querySelector(" + JSON.stringify(sel) + "); if(!e) return null; var r=e.getBoundingClientRect(); if(!r.width||!r.height) return {zero:1,hidden:!!e.closest('[hidden]')}; var x=r.left+r.width/2, y=r.top+r.height/2; var top=document.elementFromPoint(x,y); return {x:x,y:y,w:Math.round(r.width),h:Math.round(r.height),top:top?{tag:top.tagName,cls:String(top.className||'').slice(0,60),act:top.getAttribute&&top.getAttribute('data-act'),inBtn:!!(top.closest&&top.closest(" + JSON.stringify(sel) + "))}:null};})()");
  if (!box || box.zero || box.x == null) return { ok: false, why: 'no-box', box };
  await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: box.x, y: box.y, button: 'none', clickCount: 0 });
  await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: box.x, y: box.y, button: 'left', clickCount: 1 });
  await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: box.x, y: box.y, button: 'left', clickCount: 1 });
  await sleep(900);
  box.ok = true; return box;
}
const overlay = () => ev("(function(){var o=document.getElementById('sdMatOverlay'); if(!o) return {none:1}; var cs=getComputedStyle(o); var r=o.getBoundingClientRect(); return {hidden:o.hidden, display:cs.display, z:cs.zIndex, w:Math.round(r.width), h:Math.round(r.height)};})()");

try {
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await cdp('Page.navigate', { url: app.url + '/admin' });
  await sleep(3200);
  await ev("(function(){var i=document.querySelector('#spPin, input[type=password]'); if(!i) return 'no-pin'; i.value='" + PIN + "'; i.dispatchEvent(new Event('input',{bubbles:true})); var b=document.querySelector('[data-act=sp-pin-ok], #spGo, button[type=submit]'); if(b) b.click(); return 'ok';})()");
  await sleep(3000);
  const seeded = await ev(`(async function(){
    var r = await apiPost({ action:'create-site', site:{
      name:'PC 검증 현장', pyeong:'24평', start:'2026-12-15', end:'2027-01-20',
      proposal:{
        slots:{ 'living.wallpaper':{brand:'LX하우시스',name:'베니프',model:'LX-1',spec:'실크 18T',color:'아이보리',category:'wallpaper',categoryLabel:'벽지',status:'fixed'},
                 'living.flooring':{brand:'구정마루',name:'강마루',model:'GJ-9',category:'flooring',categoryLabel:'마루',status:'fixed'} },
        layout:{ living:[{k:'wallpaper',label:'벽지',kind:'palette'},{k:'flooring',label:'바닥',kind:'palette'}] }
      }}});
    applyServerState(r,{force:true});
    var s=(state.sites||[]).filter(function(x){return x.name==='PC 검증 현장'})[0];
    if(s) state.currentId=s.id;
    return s? s.id : 'no-site';
  })()`);
  console.log('seed:', seeded);

  /* PC 제안서 */
  await ev("state.tab='proposal'; render(); 1");
  await sleep(2000);
  console.log('pc proposal:', await ev("JSON.stringify({strip:!!document.querySelector('.sdm-strip'), btns:document.querySelectorAll('.sdm-sp').length, rect:(function(){var s=document.querySelector('.sdm-strip'); if(!s) return null; var r=s.getBoundingClientRect(); return {x:Math.round(r.left),y:Math.round(r.top),w:Math.round(r.width),h:Math.round(r.height)};})()})"));
  await shot('pc-01-proposal');
  console.log('tap strip:', JSON.stringify(await tap('.sdm-sp')));
  console.log('overlay PC:', JSON.stringify(await overlay()));
  await shot('pc-02-proposal-mat');
  await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await sleep(400);

  /* 마감재 리스트 — 공간 하나를 연 상세 화면(finDetail)에서 메테리얼 버튼 확인 */
  await ev("state.finDetail='living'; state.tab='finish'; render(); 1");
  await sleep(2500);
  console.log('finish:', await ev("JSON.stringify({cards:document.querySelectorAll('.fx-spc').length, spaces:document.querySelectorAll('[data-space]').length, matBtns:document.querySelectorAll('[data-act=sd-mat]').length, body:(document.querySelector('.fin-body, #view')||{}).innerText ? String(((document.querySelector('.fin-body, #view')||{}).innerText||'').slice(0,160)) : ''})"));
  await shot('pc-03-finish');
  if (await ev("document.querySelectorAll('[data-act=sd-mat]').length")) {
    console.log('tap finish mat:', JSON.stringify(await tap('[data-act=sd-mat]')));
    console.log('overlay finish:', JSON.stringify(await overlay()));
    await shot('pc-04-finish-mat');
    await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await sleep(300);
  } else {
    console.log('finish detail HTML 앞부분:', await ev("String(document.body.innerText).slice(0,180)"));
  }
  /* PC 사이드바 → 이미지 렌더링 (다른 경로) */
  await ev("state.tab='home'; render(); 1");
  await sleep(1200);
  console.log('사이드바 렌더 관련:', await ev("JSON.stringify([].slice.call(document.querySelectorAll('button, a')).filter(function(b){return (b.innerText||'').indexOf('이미지 렌더링')>=0}).map(function(b){return JSON.stringify({cls:String(b.className), txt:(b.innerText||'').trim().replace(/\s+/g,' ').slice(0,30), act:b.getAttribute('data-act'), tab:b.getAttribute('data-tab'), sdact:b.getAttribute('data-sdact'), sub:b.getAttribute('data-sub'), key:b.getAttribute('data-key')})}))"));
  await shot('pc-05-sidebar');
  console.log('그룹 열기:', JSON.stringify(await tap("[data-act='pc-nav-group'][data-key='samdo'], .pcn-item[data-key='samdo']")));
  await sleep(900);
  await shot('pc-06-sidebar-open');
  console.log('하위 항목:', await ev("JSON.stringify([].slice.call(document.querySelectorAll('[data-sdact=sub], [data-tab=samdo]')).map(function(b){return JSON.stringify({txt:(b.innerText||'').trim().replace(/\s+/g,' ').slice(0,20), sub:b.getAttribute('data-sub'), tab:b.getAttribute('data-tab')})}))"));
  console.log('렌더링 시작 누름:', JSON.stringify(await tap("[data-sdact='sub'][data-sub='start']")));
  await sleep(2000);
  console.log('사이드바 결과:', await ev("JSON.stringify({tab:state.tab, sub:SAMDO.sub})"));
  await shot('pc-07-samdo-sidebar');

  console.log('errors:', JSON.stringify(errs.slice(0, 6)));
} catch (e) { console.log('ERR', e && (e.message || e)); }
finally { try { ws.close(); } catch (e) {} try { ch.kill('SIGKILL'); } catch (e) {} try { await app.close(); } catch (e) {} console.log('done'); }
