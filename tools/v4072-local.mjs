// v40.72 로컬 검증 — 고객 제안서 새 화면(대표님 시안 2026-12-10).
//   휴대폰(390×844)과 PC(1440×900)에서
//   ① 5단계 스텝 바 · 01.공간 카드 · 02.선택 공간 상세 · 03.렌더링 결과 · 04.제안서 미리보기가 그려지는지
//   ② 공간 카드를 누르면 그 공간으로 바뀌는지(02 · 03 이 따라 바뀜)
//   ③ [변경] → 자재 고르기 창, [자재 변경하기] 4칸 → 그 묶음 자재 창
//   ④ [비교 보기] → 원본·결과 비교 창, [PDF·인쇄] · [제안서 미리보기] → A4 미리보기 창
//   ⑤ 렌더링은 실제로 돌리지 않는다(읽기 전용 · API 호출 금지) — 버튼이 있는지만 본다.
// 가짜 Upstash 위에 앱을 띄우므로 라이브 데이터는 건드리지 않는다.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { startApp } from '../tests/helpers/app-server.mjs';

const CHROME = '/workspace/tools/chrome/chrome-linux64/chrome';
const DBG = 9583;
const OUT = '/workspace/shots/v40.72-local';
const PIN = '4030';
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const app = await startApp({ env: { EDIT_PIN: PIN } });
const env = Object.assign({}, process.env, { LD_LIBRARY_PATH: (process.env.LD_LIBRARY_PATH || '') + ':/workspace/tools/chrome/deps/usr/lib/x86_64-linux-gnu:/workspace/tools/libs2/usr/lib/x86_64-linux-gnu:/workspace/tools/chrome/deps/lib/x86_64-linux-gnu' });
const ch = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--window-size=1460,1000', '--user-data-dir=/tmp/v4072l' + Date.now(), '--remote-debugging-port=' + DBG, 'about:blank'], { env, stdio: 'ignore' });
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
async function tap(sel) {
  /* 화면 밖에 있으면 먼저 화면 가운데로 가져온 뒤(현장 확인 도구와 같은 방식) 그 자리를 누른다. */
  await ev("(function(){var e=document.querySelector(" + JSON.stringify(sel) + "); if(!e) return 0; var r=e.getBoundingClientRect(); if(r.top<70||r.bottom>window.innerHeight-90){ e.scrollIntoView({block:'center'}); } return 1;})()");
  await sleep(320);
  const box = await ev("(function(){var e=document.querySelector(" + JSON.stringify(sel) + "); if(!e) return null; var r=e.getBoundingClientRect(); if(!r.width||!r.height) return {zero:1,hidden:!!e.closest('[hidden]')}; var x=r.left+r.width/2, y=r.top+r.height/2; var el=document.elementFromPoint(x,y); return {x:x,y:y,w:Math.round(r.width),h:Math.round(r.height),top:el?{tag:el.tagName,cls:String(el.className||'').slice(0,60),act:el.getAttribute&&el.getAttribute('data-act'),inBtn:!!(el.closest&&el.closest(" + JSON.stringify(sel) + "))}:null};})()");
  if (!box || box.zero || box.x == null) return { ok: false, why: 'no-box', box };
  await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: box.x, y: box.y, button: 'none', clickCount: 0 });
  await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: box.x, y: box.y, button: 'left', clickCount: 1 });
  await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: box.x, y: box.y, button: 'left', clickCount: 1 });
  await sleep(900);
  box.ok = true;
  return box;
}
async function esc() {
  await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await sleep(400);
}
const state = () => ev("JSON.stringify({tab:state.tab, ppSpace:state.ppSpace, matPick:state.matPick?state.matPick.mode+':'+(state.matPick.space||'')+':'+(state.matPick.item||''):'', cmp:(document.getElementById('pppCmpOverlay')||{}).hidden===false, pv:(document.getElementById('pvOverlay')||{}).hidden===false, mat:(document.getElementById('matOverlay')||{}).hidden===false})");

const SEED = `(async function(){
  function px(txt, bg){
    var c=document.createElement('canvas'); c.width=800; c.height=600; var g=c.getContext('2d');
    g.fillStyle=bg; g.fillRect(0,0,800,600);
    g.fillStyle='rgba(255,255,255,.72)'; g.font='bold 46px sans-serif'; g.fillText(txt, 40, 120);
    g.fillStyle='rgba(0,0,0,.10)'; g.fillRect(40,180,720,360);
    return c.toDataURL('image/jpeg', 0.8);
  }
  var up1 = await apiPost({ action:'upload', data:px('현관 원본','#E6DCCB') }, '/api/photo');
  var up2 = await apiPost({ action:'upload', data:px('현관 렌더링','#D8C6AC') }, '/api/photo');
  var up3 = await apiPost({ action:'upload', data:px('거실 원본','#E3DED3') }, '/api/photo');
  var r = await apiPost({ action:'create-site', site:{
    name:'두산알파힘', pyeong:'34평 · 전체', start:'2026-12-15', end:'2027-01-30',
    clientName:'검증', clientPhone:'010-0000-0000',
    proposal:{
      firmName:'오하우',
      slots:{
        'entry.tile':{brand:'예림',name:'포세린 타일 600×600',model:'YR-660',spec:'600×600 · 10T',color:'라이트 그레이',category:'tile',categoryLabel:'타일',status:'fixed'},
        'entry.wall':{brand:'LX하우시스',name:'도장 (원그레이)',model:'LX-W1',spec:'실크 18T',category:'wallpaper',categoryLabel:'벽지',status:'fixed'},
        'living.wallpaper':{brand:'LX하우시스',name:'베니프 클래식',model:'LXZ-1234',spec:'실크 18T',color:'아이보리',category:'wallpaper',categoryLabel:'벽지',status:'fixed'},
        'living.flooring':{brand:'구정마루',name:'강마루 오크',model:'GJ-9',spec:'9.5T',color:'내추럴 오크',category:'flooring',categoryLabel:'마루',status:'fixed'},
        'living.indirect':{brand:'비츠조명',name:'T5 간접조명',model:'T5-1',category:'lighting',categoryLabel:'조명',status:'fixed'},
        'kitchen.lower':{brand:'LX하우시스',name:'무광 화이트',model:'K-1',category:'furniture_door',categoryLabel:'가구도어',status:'fixed'},
        'kitchen.counter':{brand:'LX하우시스',name:'칸스톤',model:'CS-1',color:'스노우 화이트',category:'countertop',categoryLabel:'상판',status:'fixed'},
        'master.wallpaper':{brand:'개나리벽지',name:'실크 베이지',model:'GN-2',category:'wallpaper',categoryLabel:'벽지',status:'fixed'},
        'bath.tile1':{brand:'예림',name:'벽타일 300×600',model:'YR-3060',category:'tile',categoryLabel:'타일',status:'fixed'}
      },
      manual:{ entry:[{ id:'m1', label:'걸레받이', brand:'한솔', name:'화이트', spec:'60mm', status:'fixed' }] },
      images:{ entry: up1.id, living: up3.id },
      render:{ entry:{ photoId: up2.id, hash:'seedhash', jobId:'job-seed', resultFileId:'f-seed', origImage: up1.id, count:2, at:'2026-12-10T05:00:00.000Z' } }
    }
  }});
  applyServerState(r, {force:true});
  var s = (state.sites||[]).filter(function(x){return x.name==='두산알파힘'})[0];
  if(!s) return 'no-site';
  state.currentId = s.id;
  state.tab = 'proposal';
  state.ppSpace = '';
  render();
  return JSON.stringify({id:s.id, spaces:pppSpaces(s).map(function(x){return x.key+':'+x.ko+':'+pppMatCount(proposalOf(s),x)})});
})()`;

try {
  /* ---------------- 휴대폰 390×844 ---------------- */
  await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await cdp('Page.navigate', { url: app.url + '/admin' });
  await sleep(3200);
  console.log('login:', await ev("(function(){var i=document.querySelector('#spPin, input[type=password]'); if(!i) return 'no-pin'; i.value='" + PIN + "'; i.dispatchEvent(new Event('input',{bubbles:true})); var b=document.querySelector('[data-act=sp-pin-ok], #spGo, button[type=submit]'); if(!b) return 'no-btn'; b.click(); return 'ok';})()"));
  await sleep(3000);
  console.log('seed:', await ev(SEED));
  await sleep(1500);
  await shot('m01-proposal-top');
  console.log('steps:', await ev("JSON.stringify([].slice.call(document.querySelectorAll('.ppp-step')).map(function(e){return (e.className)+'|'+e.textContent.trim()}))"));
  console.log('spaces:', await ev("JSON.stringify([].slice.call(document.querySelectorAll('.ppp-sp')).map(function(e){return e.getAttribute('data-space')+'|'+e.textContent.trim()+'|'+e.className}))"));
  console.log('mats:', await ev("JSON.stringify([].slice.call(document.querySelectorAll('.ppp-mat')).map(function(e){return e.querySelector('.ppp-mat-tx').textContent.trim()}))"));
  console.log('cats:', await ev("JSON.stringify([].slice.call(document.querySelectorAll('.ppp-cat')).map(function(e){return e.textContent.trim()}))"));
  console.log('layout:', await ev("(function(){var s=document.querySelector('.ppp-spaces'); var cs=getComputedStyle(s); var doc=document.documentElement; return JSON.stringify({cols:cs.gridTemplateColumns, scrollW:doc.scrollWidth, clientW:doc.clientWidth, overflowX:doc.scrollWidth>doc.clientWidth});})()"));

  /* 02 · 03 이 화면 어디에 있는지 */
  console.log('sections:', await ev("JSON.stringify([].slice.call(document.querySelectorAll('.ppp-sec')).map(function(e){var r=e.getBoundingClientRect(); return (e.querySelector('.ppp-h b')||{textContent:''}).textContent+'|y='+Math.round(r.top+window.scrollY)+'|h='+Math.round(r.height)}))"));
  await ev("window.scrollTo(0, document.querySelector('.ppp-sec:nth-of-type(3)')?document.querySelectorAll('.ppp-sec')[1].getBoundingClientRect().top+window.scrollY-60:600); 1");
  await sleep(500);
  await shot('m02-detail');
  await ev("window.scrollTo(0, document.querySelectorAll('.ppp-sec')[2].getBoundingClientRect().top+window.scrollY-60); 1");
  await sleep(400);
  await shot('m03-render');
  await ev("window.scrollTo(0, document.querySelectorAll('.ppp-sec')[3].getBoundingClientRect().top+window.scrollY-60); 1");
  await sleep(400);
  await shot('m04-preview-sec');

  /* 공간 카드 → 그 공간으로 바뀌는지 */
  const tapSp = await tap(".ppp-sp[data-space='living']");
  console.log('tap space:', JSON.stringify(tapSp), await state());
  console.log('after space:', await ev("JSON.stringify({cur:(document.querySelector('.ppp-cur')||{textContent:''}).textContent, mats:[].slice.call(document.querySelectorAll('.ppp-mat-tx b')).map(function(e){return e.textContent.trim()})})"));
  await shot('m05-space-living');

  /* [변경] → 자재 고르기 창 */
  const tapChg = await tap('.ppp-mat .ppp-chg');
  console.log('tap 변경:', JSON.stringify(tapChg), await state());
  await shot('m06-mat-picker');
  await esc();

  /* [자재 변경하기] 4칸 */
  const tapCat = await tap(".ppp-cat[data-g='tile']");
  console.log('tap 자재 변경하기(타일/바닥):', JSON.stringify(tapCat), await state());
  await shot('m07-cat-picker');
  await esc();
  const tapCat2 = await tap(".ppp-cat[data-g='wall']");
  console.log('tap 자재 변경하기(벽 마감):', JSON.stringify(tapCat2), await state());
  await esc();

  /* [비교 보기] */
  const tapCmp = await tap(".ppp-rb[data-act='ppp-compare']");
  console.log('tap 비교 보기:', JSON.stringify(tapCmp), await state());
  await shot('m08-compare');
  await tap("[data-act='ppp-cmp-close']");
  console.log('after close compare:', await state());

  /* [제안서 미리보기] → A4 미리보기 창 */
  const tapPv = await tap('.ppp-pbtn');
  console.log('tap PDF·인쇄 미리보기:', JSON.stringify(tapPv), await state());
  console.log('preview doc:', await ev("JSON.stringify({pages:document.querySelectorAll('#pvStage .pp-page').length, sub:(document.getElementById('pvSub')||{textContent:''}).textContent, zoom:(document.getElementById('pvPct')||{textContent:''}).textContent})"));
  await shot('m09-a4-preview');
  await esc();

  /* 상호명 입력 — 저장(firmName)과 A4 로고 즉시 반영이 그대로인지 */
  const firmBefore = await ev("JSON.stringify({inp:(document.getElementById('ppFirmName')||{}).value, saved:(proposalOf(currentSite())||{}).firmName})");
  await ev("(function(){var i=document.getElementById('ppFirmName'); i.value='하우즈(주)'; i.dispatchEvent(new Event('input',{bubbles:true})); return 1;})()");
  await sleep(1600);
  console.log('firm:', firmBefore, '->', await ev("JSON.stringify({saved:(proposalOf(currentSite())||{}).firmName, logos:[].slice.call(document.querySelectorAll('#ppStack .pp-logo')).slice(0,2).map(function(e){return e.textContent.trim().slice(0,12)})})"));

  /* ---------------- PC 1440×900 ---------------- */
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await sleep(600);
  await ev("state.tab='proposal'; state.ppSpace='entry'; render(); window.scrollTo(0,0); 1");
  await sleep(1200);
  await shot('pc01-proposal-top');
  console.log('pc layout:', await ev("(function(){var s=document.querySelector('.ppp-spaces'); var cs=getComputedStyle(s); var d=document.querySelector('.ppp-detail'); var dd=getComputedStyle(d); var pair=document.querySelector('.ppp-render'); return JSON.stringify({spacesCols:cs.gridTemplateColumns, detailCols:dd.gridTemplateColumns, renderDir:getComputedStyle(pair).flexDirection, docW:document.documentElement.scrollWidth, winW:document.documentElement.clientWidth});})()"));
  await ev("window.scrollTo(0, document.querySelectorAll('.ppp-sec')[1].getBoundingClientRect().top+window.scrollY-70); 1");
  await sleep(400);
  await shot('pc02-detail');
  await ev("window.scrollTo(0, document.querySelectorAll('.ppp-sec')[2].getBoundingClientRect().top+window.scrollY-70); 1");
  await sleep(400);
  await shot('pc03-render');
  await ev("window.scrollTo(0,0); 1");
  await sleep(300);
  await shot('pc04-top-full');
  console.log('errors:', JSON.stringify(errs.slice(0, 10)));
} catch (e) {
  console.log('ERR', e && (e.message || e));
} finally {
  try { ws.close(); } catch (e) {}
  try { ch.kill('SIGKILL'); } catch (e) {}
  try { await app.close(); } catch (e) {}
  console.log('done');
}
