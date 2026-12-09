// v40.43 — PC(1440×900 등)에서 창 바깥(어두운 바탕)을 누르면 닫히는지 전수 실측.
//   · 창 안쪽을 누르면 그대로 열려 있어야 한다(오탐 방지).
//   · 바깥을 누르면 닫히고, 히스토리 칸(modalStack)도 깨끗이 비워져야 한다.
//   실행: /workspace/.tools/node-v22.14.0-linux-x64/bin/node tools/v4043-backdrop.mjs [1440x900]
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { startApp } from '../tests/helpers/app-server.mjs';

const CHROME = '/workspace/tools/chrome/chrome-linux64/chrome';
const SIZE = String(process.argv[2] || '1440x900');
const [W, H] = SIZE.split('x').map(Number);
const MOBILE = W < 600;
const OUT = '/workspace/shots/v40.43-backdrop-' + SIZE;
const DBG = 9491;
fs.mkdirSync(OUT, { recursive: true });
const env = Object.assign({}, process.env, {
  LD_LIBRARY_PATH: (process.env.LD_LIBRARY_PATH || '') +
    ':/workspace/tools/chrome/deps/usr/lib/x86_64-linux-gnu:/workspace/tools/libs2/usr/lib/x86_64-linux-gnu:/workspace/tools/chrome/deps/lib/x86_64-linux-gnu'
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const app = await startApp({ env: { EDIT_PIN: '7015' } });
const post = async (path, body) => {
  const r = await fetch(app.url + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return r.json();
};
const login = await post('/api/schedule', { action: 'login', pin: '7015' });
const T = login.token;

const chrome = spawn(CHROME, [
  '--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars',
  '--user-data-dir=/tmp/cdp-v4043bd-' + DBG, '--remote-debugging-port=' + DBG, '--window-size=' + W + ',' + (H + 80), 'about:blank'
], { env, stdio: ['ignore', 'ignore', 'inherit'] });
async function targets() {
  for (let i = 0; i < 200; i++) {
    try { const r = await fetch('http://127.0.0.1:' + DBG + '/json/list'); if (r.ok) return await r.json(); } catch (e) {}
    await sleep(250);
  }
  throw new Error('no devtools');
}
let id = 0;
function cdp(ws, method, params) {
  return new Promise((resolve, reject) => {
    const mid = ++id;
    const on = (ev) => { let m; try { m = JSON.parse(ev.data); } catch (e) { return; } if (m.id === mid) { ws.removeEventListener('message', on); m.error ? reject(new Error(method + ': ' + JSON.stringify(m.error))) : resolve(m.result); } };
    ws.addEventListener('message', on);
    ws.send(JSON.stringify({ id: mid, method, params: params || {} }));
  });
}
const page = (await targets()).find((t) => t.type === 'page');
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
const problems = [];
ws.addEventListener('message', (ev) => {
  let m; try { m = JSON.parse(ev.data); } catch (e) { return; }
  if (m.method === 'Runtime.exceptionThrown') problems.push('EXCEPTION ' + String((m.params.exceptionDetails.exception && m.params.exceptionDetails.exception.description) || m.params.exceptionDetails.text).slice(0, 300));
});
const evalJs = async (expr) => {
  const r = await cdp(ws, 'Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) return { __err: (r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text };
  return r.result.value;
};
const J = (v) => { try { return typeof v === 'string' ? JSON.parse(v) : v; } catch (e) { return v; } };
await cdp(ws, 'Page.enable');
await cdp(ws, 'Runtime.enable');
await cdp(ws, 'Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: MOBILE ? 2 : 1, mobile: MOBILE });
const shot = async (name) => {
  const cap = await cdp(ws, 'Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(OUT + '/' + name + '.png', Buffer.from(cap.data, 'base64'));
};
const clickAt = async (x, y) => {
  await cdp(ws, 'Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none' });
  await cdp(ws, 'Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
  await cdp(ws, 'Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
};
const res = [];
const ok = (n, c, x) => { res.push({ n, c: !!c }); console.log((c ? 'ok   ' : 'FAIL ') + n + (c ? '' : (x == null ? '' : '  → ' + String(typeof x === 'string' ? x : JSON.stringify(x)).slice(0, 400)))); };

await cdp(ws, 'Page.navigate', { url: app.url + '/admin' });
await sleep(2500);
await evalJs(`localStorage.setItem('hhauz:edit-token', ${JSON.stringify(T)}); 'ok'`);
await cdp(ws, 'Page.navigate', { url: app.url + '/admin' });
await sleep(6500);
await evalJs(`(function(){ var s=(state.sites||[])[0]; if(!s) return ''; state.currentSiteId=s.id; try{ selectSite(s.id); }catch(e){} return s.id; })()`);
await sleep(1200);
await evalJs(`(async function(){ try{ await loadMaterials(); }catch(e){} return 'ok'; })()`);
await sleep(600);
const F = J(await evalJs(`(function(){
  var p = proposalOf(currentSite()); var sp = spacesOf(p)[0]; var slots = slotsOf(p, sp);
  var m = (matAll()||[])[0];
  return JSON.stringify({ space: sp.key, item: slots[0][0], mat: m ? m.id : '' });
})()`));
const base = J(await evalJs(`JSON.stringify({ hist: history.length, stack: (typeof modalStack!=='undefined'?modalStack.length:-1) })`));
console.log('base', JSON.stringify(base), 'F', JSON.stringify(F));

/* 안쪽에서 '아무 동작 없는' 점 찾기 — 단추·링크·입력칸이 아닌 곳 */
async function inertPoint(rootId) {
  const raw = await evalJs(`(function(){
    var ov=document.getElementById(${JSON.stringify(rootId)});
    var card=ov&&ov.querySelector('.sheet, .pv-modal, .all-sheet, .pop-card, .lb-card');
    if(!card) return '';
    var r=card.getBoundingClientRect();
    var xs=[0.12,0.3,0.5,0.7,0.88], ys=[0.06,0.12,0.2,0.5,0.8,0.94];
    for (var j=0;j<ys.length;j++) for (var i=0;i<xs.length;i++){
      var x=Math.round(r.left+r.width*xs[i]), y=Math.round(r.top+r.height*ys[j]);
      var el=document.elementFromPoint(x,y);
      if(!el || !card.contains(el)) continue;
      if(el.closest('button, a, input, select, textarea, label, [data-act]')) continue;
      return JSON.stringify({x:x,y:y});
    }
    return JSON.stringify({skip:true});
  })()`);
  return J(raw) || { skip: true };
}

/* 한 창 검사: 열기 → 안쪽 클릭(열려 있어야) → 바깥 클릭(닫혀야) */
async function check(name, openExpr, rootId, insidePoint) {
  const opened = J(await evalJs(`(function(){
    try { ${openExpr} } catch(e){ return JSON.stringify({ err: String(e && e.message || e) }); }
    var ov = document.getElementById(${JSON.stringify(rootId)});
    return JSON.stringify({ hidden: ov ? ov.hidden : null, stack: (typeof modalStack!=='undefined'?modalStack.length:-1) });
  })()`));
  await sleep(650);
  const vis = J(await evalJs(`(function(){
    var ov=document.getElementById(${JSON.stringify(rootId)});
    var card=ov&&ov.querySelector('.sheet, .pv-modal, .all-sheet, .pop-card, .lb-card');
    var r=card?card.getBoundingClientRect():null;
    return JSON.stringify({ hidden: ov?ov.hidden:null, inStack: (typeof modalIndex==='function') ? modalIndex(ov) : null, card: r?{t:Math.round(r.top),b:Math.round(r.bottom),l:Math.round(r.left),r:Math.round(r.right)}:null });
  })()`));
  if (!vis || vis.hidden !== false) { ok(name + ' · 열림', false, { opened, vis }); return; }
  ok(name + ' · 열림', true);
  /* 1) 창 안쪽(누를 것 없는 자리) 클릭 → 닫히면 안 된다 */
  const p = insidePoint || await inertPoint(rootId);
  if (!p || p.skip){ ok(name + ' · 안쪽 클릭은 그대로', true, '건너뜀(누를 것 없는 자리 없음)'); }
  else {
  await clickAt(p.x, p.y);
  await sleep(400);
  const stillOpen = J(await evalJs(`(function(){ var ov=document.getElementById(${JSON.stringify(rootId)}); return JSON.stringify({ hidden: ov?ov.hidden:null }); })()`));
  ok(name + ' · 안쪽 클릭은 그대로', stillOpen && stillOpen.hidden === false, { stillOpen, p });
  }
  await shot('inside-' + rootId);
  /* 2) 바깥(어두운 바탕) 클릭 → PC에서는 닫혀야 한다(폰에서는 그대로) */
  await clickAt(10, 10);
  await sleep(650);
  const after = J(await evalJs(`(function(){
    var ov=document.getElementById(${JSON.stringify(rootId)});
    return JSON.stringify({ hidden: ov?ov.hidden:null, stack: (typeof modalStack!=='undefined'?modalStack.length:-1),
      hist: history.length, modalOpen: document.body.classList.contains('modal-open'),
      visible: document.querySelectorAll('.overlay:not([hidden]), .pv-overlay:not([hidden]), .sheetwrap:not([hidden])').length });
  })()`));
  if (MOBILE){
    ok(name + ' · 폰에서는 바깥 클릭해도 그대로', after && after.hidden === false, after);
    await shot('mobile-' + rootId);
  } else {
    ok(name + ' · 바깥 클릭 닫힘', after && after.hidden === true, after);
    /* 겹쳐 연 창(제품 상세 위에 자재 고르기)은 아래 창이 남는 게 맞다. */
    const stackOk = after && (after.stack === 0 || (rootId === 'matDetailOverlay' && after.stack === 1));
    ok(name + ' · 히스토리 정리', stackOk, after);
    await shot('closed-' + rootId);
  }
  /* 남은 창이 있으면(겹쳐 뜬 것) 정리 */
  await evalJs(`(function(){
    ['matDetailOverlay','matOverlay','matFilterOverlay','finAdmOverlay','matCompareOverlay','askOverlay'].forEach(function(i){
      var el=document.getElementById(i);
      if (el && !el.hidden){ el.hidden=true; }
    });
    if (typeof modalStack!=='undefined') modalStack.length=0;
    document.body.classList.remove('modal-open');
    return 'ok';
  })()`);
  await sleep(300);
  return after;
}

await evalJs(`(function(){ state.tab='finish'; if(typeof closeMatPicker==='function') closeMatPicker(); render(); return 'ok'; })()`);
await sleep(1500);

await check('공간 추가', `document.querySelector('[data-act="space-add"]').click();`, 'spaceAddOverlay');
await check('항목 관리', `document.querySelector('[data-act="fin-admin"]').click();`, 'finAdmOverlay');
await check('자재 고르기', `openMatPicker({ mode:'slot', space:${JSON.stringify(F.space)}, item:${JSON.stringify(F.item)} });`, 'matOverlay');
await check('제품 상세', `openMatPicker({ mode:'slot', space:${JSON.stringify(F.space)}, item:${JSON.stringify(F.item)} }); openMatDetail(${JSON.stringify(F.mat)},'mat');`, 'matDetailOverlay');
await check('자재 찾기', `openMatFilter('lib');`, 'matFilterOverlay');
await check('수기 추가', `openManualForm(${JSON.stringify(F.space)},'');`, 'manualOverlay');
await check('이름 입력', `openAsk({ title:'공간 이름', value:'테스트' });`, 'askOverlay');
await check('현장 수정', `document.querySelector('[data-act="edit-site"]').click();`, 'overlay');
await check('전체 시트', `openAllSheet();`, 'allSheet');
await check('설정', `openSettings();`, 'settingsOverlay');
await check('알림 설정', `openPushSheet();`, 'pushOverlay');
await check('메일 보내기', `openMailSheet();`, 'mailOverlay');
await check('계약서 자동 입력', `openContractFill();`, 'cfOverlay');
await check('현장 선택', `openSitePick();`, 'sitePickOverlay');
await check('지출 관리', `openExpenseSheet();`, 'expSheetOverlay');
await check('공유', `openShareSheet('테스트','테스트');`, 'shareOverlay');

await evalJs(`(function(){ state.tab='proposal'; render(); return 'ok'; })()`);
await sleep(1500);
await check('인쇄 미리보기', `document.querySelector('[data-act="prop-print"]').click();`, 'pvOverlay');

console.log('problems', problems.slice(0, 8));
const fails = res.filter((r) => !r.c).length;
console.log('== ' + SIZE + ' 바깥클릭 : ' + (res.length - fails) + '/' + res.length + ' ok, fails ' + fails + ' → ' + OUT);
await app.close();
chrome.kill('SIGKILL');
process.exit(0);
