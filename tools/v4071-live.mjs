// v40.71 라이브 확인 — 폰(390×844)에서 실제 배포본을 눌러 본다.
//   A. 고객제안서 위 `공간별 메테리얼 적용` 버튼 → #sdMatOverlay 가 뜨는가 (#41804)
//   B. `자재 변경 시 자동 실사화` 토글 반응
//   C. 마감재 리스트의 `[메테리얼 적용하기]`
//   D. 하단 `더보기` → `이미지 렌더링` 화면 전환 (#41750)
// 읽기 전용 — 저장·생성·삭제를 하지 않는다. 관리자 PIN 은 plan.md 에서 읽어 쓰고 새로 남기지 않는다.
//
//   node --experimental-websocket tools/v4071-live.mjs [tag]
import { spawn } from 'node:child_process';
import fs from 'node:fs';

const CHROME = '/workspace/tools/chrome/chrome-linux64/chrome';
const BASE = 'https://hhauz-schedule.vercel.app';
const TAG = process.argv[2] || 'pre';
const OUT = '/workspace/shots/v40.71-live';
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* 관리자 PIN — 브리프 파일에서만 읽는다(스크립트에 값으로 남기지 않는다). */
const PLAN = fs.readFileSync('/workspace/handoffs/\u{1F4F1}-v40-71-\uBAA8\uBC14\uC77C-\uC774\uBBF8\uC9C0-\uB80C\uB354\uB9C1-\uC774\uB3D9-\uC218\uC815-\uBC0F-\uBC30\uD3EC/plan.md', 'utf8');
const PIN = (PLAN.match(/PIN `(\d{4,8})`/) || [])[1];
if (!PIN) { console.log('PIN 없음'); process.exit(1); }

const DBG = 9601 + (TAG === 'post' ? 1 : 0);
const env = Object.assign({}, process.env, { LD_LIBRARY_PATH: (process.env.LD_LIBRARY_PATH || '') + ':/workspace/tools/chrome/deps/usr/lib/x86_64-linux-gnu:/workspace/tools/libs2/usr/lib/x86_64-linux-gnu:/workspace/tools/chrome/deps/lib/x86_64-linux-gnu' });
const ch = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--window-size=1400,1000', '--user-data-dir=/tmp/v4071live' + TAG + Date.now(), '--remote-debugging-port=' + DBG, 'about:blank'], { env, stdio: 'ignore' });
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
  /* 화면 밖에 있으면 먼저 가운데로 스크롤한다(진짜 손가락은 보이는 곳만 누른다). */
  await ev("(function(){var e=document.querySelector(" + JSON.stringify(sel) + "); if(e&&e.scrollIntoView) e.scrollIntoView({block:'center'}); return 1})()");
  await sleep(350);
  const box = await ev("(function(){var e=document.querySelector(" + JSON.stringify(sel) + "); if(!e) return null; var r=e.getBoundingClientRect(); if(!r.width||!r.height) return {zero:1,hidden:!!e.closest('[hidden]')}; var x=r.left+r.width/2, y=r.top+r.height/2; var top=document.elementFromPoint(x,y); return {x:x,y:y,w:Math.round(r.width),h:Math.round(r.height),top:top?{tag:top.tagName,cls:String(top.className||'').slice(0,60),act:top.getAttribute&&top.getAttribute('data-act'),inBtn:!!(top.closest&&top.closest(" + JSON.stringify(sel) + "))}:null};})()");
  if (!box || box.zero || box.x == null) return { ok: false, why: 'no-box', box };
  await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: box.x, y: box.y, button: 'none', clickCount: 0 });
  await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: box.x, y: box.y, button: 'left', clickCount: 1 });
  await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: box.x, y: box.y, button: 'left', clickCount: 1 });
  await sleep(1000);
  box.ok = true;
  return box;
}
const overlay = () => ev("(function(){var o=document.getElementById('sdMatOverlay'); if(!o) return {none:1}; var cs=getComputedStyle(o); var r=o.getBoundingClientRect(); var mid=document.elementFromPoint(195, 500); return {hidden:o.hidden, display:cs.display, z:cs.zIndex, w:Math.round(r.width), h:Math.round(r.height), topAtCenter:mid?String(mid.className||mid.tagName).slice(0,40):null};})()");
const esc = async () => { await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }); await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }); await sleep(400); };

try {
  await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await cdp('Page.navigate', { url: BASE + '/admin' });
  await sleep(4000);
  console.log('login:', await ev("(function(){var i=document.querySelector('#spPin, input[type=password]'); if(!i) return 'no-pin'; i.value='" + PIN + "'; i.dispatchEvent(new Event('input',{bubbles:true})); var b=document.querySelector('[data-act=sp-pin-ok], #spGo, button[type=submit]'); if(!b) return 'no-btn'; b.click(); return 'ok';})()"));
  await sleep(5000);
  console.log('state:', await ev("JSON.stringify({ver:(window.APP_VERSION||''), canEdit:state.canEdit, tab:state.tab, sites:(state.sites||[]).length, cur:currentSite()?currentSite().name:null})"));
  console.log('sw/cache:', await ev("JSON.stringify({cache: document.documentElement.innerHTML.indexOf('40.71')>=0})"));

  /* 엔진 키·오늘 작업 (읽기) — 렌더링이 '안 먹는' 이유가 키·크레딧인지 확인한다. */
  console.log('samdo status:', await ev("(async function(){ try{ await sdLoadStatus(true); }catch(e){} var s=SAMDO.status||{}; return JSON.stringify({enabled:s.enabled, keyReady:s.keyReady, prov:s.provider, today:s.today, month:s.month, running:s.running}); })()"));
  console.log('jobs:', await ev("(async function(){ try{ var r = await sdApi('GET','/jobs'); var j=(r&&r.jobs)||[]; return JSON.stringify(j.slice(0,6).map(function(x){return {id:String(x.id).slice(0,10), st:x.status, stage:x.failedStage, at:x.createdAt}})); }catch(e){ return 'err '+e.message; } })()"));

  /* ---- A. 제안서 ---- */
  const pick = await ev("(function(){var s=(state.sites||[]).filter(function(x){return (x.proposal&&Object.keys(x.proposal.slots||{}).length)}); return JSON.stringify(s.map(function(x){return {id:x.id,name:x.name,slots:Object.keys(x.proposal.slots||{}).length,auto:!!x.proposal.renderAuto}}))})()");
  console.log('sites with proposal:', pick);
  await ev("(function(){var s=(state.sites||[]).filter(function(x){return (x.proposal&&Object.keys(x.proposal.slots||{}).length)})[0]; if(s) state.currentId=s.id; state.tab='proposal'; render(); return 1})()");
  await sleep(2500);
  console.log('proposal:', await ev("JSON.stringify({cur:currentSite()&&currentSite().name, strip:!!document.querySelector('.sdm-strip'), btns:document.querySelectorAll('.sdm-sp').length, auto:document.querySelectorAll('[data-act=sdmat-auto]').length, note:(document.querySelector('.sdm-strip-n')||{}).innerText})"));
  await shot(TAG + '-proposal-top');
  const a = await tap('.sdm-sp');
  console.log('tap strip:', JSON.stringify(a));
  console.log('overlay A:', JSON.stringify(await overlay()));
  await shot(TAG === 'post' ? 'm-proposal-mat' : TAG + '-proposal-mat');
  await esc();

  /* 제안서 본문의 공간 사진 칸 — 눌러서 '공간 사진' 창이 뜨는지(메테리얼 창과 다른 창) */
  {
    const ph = await tap('[data-act=prop-img]');
    await sleep(1200);
    console.log('공간 사진 칸 누름:', JSON.stringify(ph), '->', await ev("(function(){var el=document.querySelector('.matpick, .picksheet, .sheetwrap:not([hidden]), #matPicker, .prop-img-sheet'); return JSON.stringify({sheet:!!el, cls:el?String(el.className).slice(0,40):'', bodyLocked:document.body.classList.contains('modal-open')});})()"));
    await shot(TAG + '-proposal-photo');
    await esc();
  }

  /* ---- B. 자동 실사화 토글 ---- (SKIP_AUTO=1 이면 저장을 하지 않으려고 누르지 않는다) */
  if (process.env.SKIP_AUTO) {
    console.log('auto toggle (건너뜀, 읽기만):', await ev("(function(){var a=document.querySelector('[data-act=sdmat-auto]'); if(!a) return {none:1}; var r=a.getBoundingClientRect(); var cs=getComputedStyle(a); var top=document.elementFromPoint(r.left+r.width/2, r.top+r.height/2); return JSON.stringify({pressed:a.getAttribute('aria-pressed'), w:Math.round(r.width), h:Math.round(r.height), pe:cs.pointerEvents, hit:!!(top&&top.closest&&top.closest('[data-act=sdmat-auto]'))});})()"));
  } else {
  const b0 = await ev("JSON.stringify({auto:!!(currentSite().proposal||{}).renderAuto})");
  const b = await tap('[data-act=sdmat-auto]');
  await sleep(1500);
  const b1 = await ev("JSON.stringify({auto:!!(currentSite().proposal||{}).renderAuto, on:!!document.querySelector('.sdm-auto.on')})");
  console.log('tap auto:', JSON.stringify(b), b0, '->', b1);
  await shot(TAG + '-proposal-auto');
  /* 읽기 전용 원칙 — 토글을 눌러 저장됐다면 원래대로 되돌린다. */
  await sleep(500);
  const b2 = await ev("JSON.stringify({auto:!!(currentSite().proposal||{}).renderAuto})");
  if (b2.indexOf('true') >= 0) { await tap('[data-act=sdmat-auto]'); await sleep(1500); }
  console.log('auto after restore:', await ev("JSON.stringify({auto:!!(currentSite().proposal||{}).renderAuto})"));
  }

  /* ---- C. 마감재 리스트 ---- */
  await ev("(function(){state.tab='finish'; render(); return 1})()");
  await sleep(2500);
  console.log('finish:', await ev("JSON.stringify({cards:document.querySelectorAll('.fx-spc').length, matBtns:document.querySelectorAll('[data-act=sd-mat]').length, first:(document.querySelector('[data-act=sd-mat]')||{}).innerText})"));
  await shot(TAG + '-finish-top');
  if (!(await ev("document.querySelectorAll('[data-act=sd-mat]').length"))) {
    /* 공간 상세(진행률 줄 `>` = fxp-open)로 들어가면 히어로에 `메테리얼 적용` 버튼이 있다. */
    const op = await tap('[data-act=fxp-open]');
    await sleep(1800);
    console.log('공간 상세 열기:', JSON.stringify(op), '->', await ev("JSON.stringify({detail:state.finDetail, mat:document.querySelectorAll('[data-act=sd-mat]').length, hero:(document.querySelector('.sdm-hero-btn')||{}).innerText})"));
    await shot(TAG + '-finish-space');
  }
  if (await ev("document.querySelectorAll('[data-act=sd-mat]').length")) {
    const c = await tap('[data-act=sd-mat]');
    console.log('tap finish mat:', JSON.stringify(c));
    console.log('overlay C:', JSON.stringify(await overlay()));
    await shot(TAG + '-finish-mat');
    await esc();
  }

  /* ---- D. 더보기 → 이미지 렌더링 ---- */
  await ev("(function(){state.tab='schedule'; state.subTab='tasks'; render(); return 1})()");
  await sleep(1500);
  const moreTap = await tap('[data-nav=more]');
  await sleep(900);
  console.log('tap more:', JSON.stringify(moreTap));
  console.log('more items:', await ev("JSON.stringify([].slice.call(document.querySelectorAll('#allList button')).map(function(b){return (b.textContent||'').trim()+'|act='+b.getAttribute('data-act')+'|tab='+b.getAttribute('data-tab')}))"));
  await shot(TAG + '-more-sheet');
  const d = await tap("#allList [data-act='tab']");
  await sleep(2500);
  console.log('tap samdo:', JSON.stringify(d));
  console.log('after samdo:', await ev("JSON.stringify({crumb:(document.querySelector('.winbar .wt')||{}).innerText, tab:state.tab, sheetHidden:document.getElementById('allSheet')?document.getElementById('allSheet').hidden:null, screen:!!document.querySelector('.sd-start, [data-sdact], .sd-kpis'), head:(document.querySelector('.sd-head, .win-title, .lvl1')||{}).innerText})"));
  await shot(TAG === 'post' ? 'm-samdo-from-more' : TAG + '-samdo-from-more');
  console.log('errors:', JSON.stringify(errs.slice(0, 10)));
} catch (e) {
  console.log('ERR', e && (e.message || e));
} finally {
  try { ws.close(); } catch (e) {}
  try { ch.kill('SIGKILL'); } catch (e) {}
  console.log('done');
}
