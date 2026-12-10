// v40.43 — 라이브(hhauz-schedule.vercel.app) 실측: PIN 로그인 → 마감재 팝업 잘림 0 · PC 바깥 클릭 닫힘 · 필름 아이콘.
//   실행: /workspace/.tools/node-v22.14.0-linux-x64/bin/node tools/v4043-live.mjs
import { spawn } from 'node:child_process';
import fs from 'node:fs';

const CHROME = '/workspace/tools/chrome/chrome-linux64/chrome';
const DBG = 9511;
const BASE = 'https://hhauz-schedule.vercel.app';
const PIN = '701512';
const OUT = '/workspace/shots/v40.43-live';
fs.mkdirSync(OUT, { recursive: true });
const env = Object.assign({}, process.env, {
  LD_LIBRARY_PATH: (process.env.LD_LIBRARY_PATH || '') +
    ':/workspace/tools/chrome/deps/usr/lib/x86_64-linux-gnu:/workspace/tools/libs2/usr/lib/x86_64-linux-gnu:/workspace/tools/chrome/deps/lib/x86_64-linux-gnu'
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const chrome = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars',
  '--user-data-dir=/tmp/cdp-v4043live', '--remote-debugging-port=' + DBG, '--window-size=1500,1000', 'about:blank'
], { env, stdio: ['ignore', 'ignore', 'inherit'] });
async function targets() { for (let i = 0; i < 200; i++) { try { const r = await fetch('http://127.0.0.1:' + DBG + '/json/list'); if (r.ok) return await r.json(); } catch (e) {} await sleep(250); } throw new Error('no devtools'); }
let id = 0;
const cdp = (ws, method, params) => new Promise((res, rej) => {
  const mid = ++id;
  const on = (ev) => { let m; try { m = JSON.parse(ev.data); } catch (e) { return; } if (m.id === mid) { ws.removeEventListener('message', on); m.error ? rej(new Error(JSON.stringify(m.error))) : res(m.result); } };
  ws.addEventListener('message', on); ws.send(JSON.stringify({ id: mid, method, params: params || {} }));
});
const page = (await targets()).find((t) => t.type === 'page');
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
const problems = [];
ws.addEventListener('message', (ev) => { let m; try { m = JSON.parse(ev.data); } catch (e) { return; }
  if (m.method === 'Runtime.exceptionThrown') problems.push('EXCEPTION ' + String((m.params.exceptionDetails.exception && m.params.exceptionDetails.exception.description) || m.params.exceptionDetails.text).slice(0, 240)); });
const evalJs = async (e) => { const r = await cdp(ws, 'Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) return { __err: (r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text }; return r.result.value; };
const J = (v) => { try { return typeof v === 'string' ? JSON.parse(v) : v; } catch (e) { return v; } };
await cdp(ws, 'Page.enable'); await cdp(ws, 'Runtime.enable');
const metrics = (w, h, mob) => cdp(ws, 'Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: mob ? 2 : 1, mobile: !!mob });
const shot = async (name) => { const c = await cdp(ws, 'Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(OUT + '/' + name + '.png', Buffer.from(c.data, 'base64')); };
const grab = async (name, sel) => {
  const rect = J(await evalJs(`(function(){ var e=document.querySelector(${JSON.stringify(sel)}); if(!e) return ''; var r=e.getBoundingClientRect(); return JSON.stringify({x:Math.max(0,r.left-6),y:Math.max(0,r.top-6),w:Math.min(innerWidth,r.width+12),h:Math.min(innerHeight-r.top+6,r.height+12)}); })()`));
  if (!rect || !rect.w) { console.log('no rect', name); return; }
  const c = await cdp(ws, 'Page.captureScreenshot', { format: 'png', clip: { x: rect.x, y: rect.y, width: rect.w, height: rect.h, scale: 2 } });
  fs.writeFileSync(OUT + '/' + name + '.png', Buffer.from(c.data, 'base64'));
};
const clickAt = async (x, y) => {
  await cdp(ws, 'Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none' });
  await cdp(ws, 'Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
  await cdp(ws, 'Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
};
const res = [];
const ok = (n, c, x) => { res.push(!!c); console.log((c ? 'ok   ' : 'FAIL ') + n + (c ? '' : '  → ' + String(typeof x === 'string' ? x : JSON.stringify(x)).slice(0, 500))); };

const AUDIT = `(function(){
  function RR(e){ var r=e.getBoundingClientRect(); return {t:+r.top.toFixed(1),b:+r.bottom.toFixed(1),l:+r.left.toFixed(1),r:+r.right.toFixed(1),w:Math.round(r.width),h:Math.round(r.height)}; }
  var vw = innerWidth, vh = innerHeight;
  var roots = [].slice.call(document.querySelectorAll('.overlay, .pv-overlay, .sheetwrap, .tsh')).filter(function(e){ if(e.hidden) return false; var cs=getComputedStyle(e); if(cs.display==='none') return false; var r=e.getBoundingClientRect(); return r.width>4&&r.height>4; });
  var out=[];
  roots.forEach(function(root){
    var card=root.querySelector('.sheet, .pv-modal, .all-sheet, .tsh-sheet, .pop-card'); if(!card) return;
    var cr=card.getBoundingClientRect(), cs=getComputedStyle(card);
    var shown=function(e){ if(!e) return false; var s=getComputedStyle(e); return s.display!=='none'&&s.visibility!=='hidden'&&e.getBoundingClientRect().width>0; };
    var inH=function(e){ var n=e.parentElement; while(n&&n!==card.parentElement){ var s=getComputedStyle(n); if(/auto|scroll/.test(s.overflowX)&&n.scrollWidth>n.clientWidth+2) return true; n=n.parentElement; } return false; };
    var off=function(e){ var n=e; while(n&&n!==card.parentElement){ var s=getComputedStyle(n); if(s.transform!=='none'){ var nr=n.getBoundingClientRect(); if(nr.left>=cr.right-1||nr.right<=cr.left+1) return true; } n=n.parentElement; } return false; };
    var over=0;
    [].slice.call(card.querySelectorAll('*')).forEach(function(e){ if(!shown(e)||inH(e)||off(e)) return; var s=getComputedStyle(e); if(s.position==='fixed') return; var r=e.getBoundingClientRect(); if(r.right>cr.right+2||r.left<cr.left-2) over++; });
    var scrollers=[card].concat([].slice.call(card.querySelectorAll('*')).filter(function(e){ var s=getComputedStyle(e); return /auto|scroll/.test(s.overflowY)&&e.scrollHeight>e.clientHeight+2; }));
    var prev=scrollers.map(function(e){return e.scrollTop;}); scrollers.forEach(function(e){ e.scrollTop=e.scrollHeight; });
    var btns=[].slice.call(card.querySelectorAll('.m4-facts .btn, .sheet-actions .btn, button.primary, .d-apply .btn')).filter(shown);
    var last=btns.length?btns[btns.length-1]:null; var lr=last?last.getBoundingClientRect():null;
    scrollers.forEach(function(e,i){ e.scrollTop=prev[i]; });
    out.push({ id: root.id||root.className, box: RR(card), fits: cr.top>=-1&&cr.bottom<=vh+1&&cr.left>=-1&&cr.right<=vw+1, ov: over,
      scroll: /auto|scroll/.test(cs.overflowY), lastBtn: last?last.textContent.replace(/\\s+/g,' ').trim().slice(0,14):'', lastIn: lr?(lr.top>=cr.top-1&&lr.bottom<=Math.min(cr.bottom,vh)+1):null });
  });
  return JSON.stringify({ vw:vw, vh:vh, pageW: document.documentElement.scrollWidth, roots: out });
})()`;

await metrics(1440, 900, false);
await cdp(ws, 'Page.navigate', { url: BASE + '/admin' });
await sleep(5500);
await evalJs(`(function(){ var i=document.querySelector('input[type="password"], #spPin'); if(i){ i.value=${JSON.stringify(PIN)}; i.dispatchEvent(new Event('input',{bubbles:true})); } var b=document.querySelector('[data-act="sp-pin-ok"], #spGo, button[type="submit"]'); if(b) b.click(); return 'ok'; })()`);
await sleep(2500);
const logged = J(await evalJs(`JSON.stringify({ canEdit: !!state.canEdit, sites: (state.sites||[]).length })`));
ok('라이브 관리자 로그인', logged && logged.canEdit === true && logged.sites > 0, logged);
await evalJs(`(function(){ var s=(state.sites||[])[0]; if(!s) return ''; state.currentSiteId=s.id; try{ selectSite(s.id); }catch(e){} return s.id; })()`);
await sleep(1500);
await evalJs(`(async function(){ try{ await loadMaterials(); }catch(e){} return (matAll()||[]).length; })()`);
await sleep(1200);
await evalJs(`(function(){ state.tab='finish'; state.finSpace='living'; state.finCat=''; try{ closeMatPicker(); }catch(e){} render(); window.scrollTo(0,0); return 'ok'; })()`);
await sleep(2000);
await shot('00-finish-1440');
await grab('00-icons-1440', '.fxp-kstrip');

const F = J(await evalJs(`(function(){ var p=proposalOf(currentSite()); var sp=spacesOf(p)[0]; var slots=slotsOf(p,sp); var m=(matAll()||[])[0];
  return JSON.stringify({ space: sp.key, item: slots[0][0], mat: m?m.id:'' }); })()`));
console.log('pick', JSON.stringify(F));

const checkClip = async (name) => {
  const a = J(await evalJs(AUDIT));
  if (!a || a.__err) { ok(name + ' · 실측', false, a); return null; }
  const bad = a.roots.filter((r) => !r.fits || r.ov > 0 || r.lastIn === false);
  ok(name + ' · 잘림 0 (' + a.roots.length + '창)', a.roots.length > 0 && bad.length === 0, bad);
  a.roots.forEach((r) => console.log('     [' + r.id + '] ' + JSON.stringify(r.box) + ' fit=' + r.fits + ' over=' + r.ov + ' lastIn=' + r.lastIn + ' ' + r.lastBtn));
  return a;
};

// 자재 고르기
await evalJs(`(function(){ openMatPicker({ mode:'slot', space:${JSON.stringify(F.space)}, item:${JSON.stringify(F.item)} }); return 'ok'; })()`);
await sleep(2200);
await checkClip('라이브 자재 고르기'); await shot('01-picker-1440');
// 제품 상세(카드 클릭)
await evalJs(`(function(){ var c=document.querySelector('#matSheetBody .mp-card, #matSheetBody .m4-card'); if(c) c.click(); return 'ok'; })()`);
await sleep(1500);
await shot('02-picker-detail-1440');
await checkClip('라이브 자재 상세(패널)');
// 조건 창
await evalJs(`(function(){ try{ mpOpenFacet('cat'); }catch(e){ try{ openMatFilter('mat','cat'); }catch(e2){} } return 'ok'; })()`);
await sleep(1400);
await shot('03-facet-1440');
await checkClip('라이브 자재 찾기');
await evalJs(`(function(){ try{ closeMatFilter(); }catch(e){} return 'ok'; })()`);
await sleep(700);
// 바깥 클릭으로 닫기
await clickAt(10, 10);
await sleep(900);
const closed = J(await evalJs(`JSON.stringify({ hidden: document.getElementById('matOverlay').hidden, stack: (typeof modalStack!=='undefined'?modalStack.length:-1) })`));
ok('라이브 자재 고르기 · 바깥 클릭 닫힘', closed && closed.hidden === true, closed);
await shot('04-picker-closed-1440');

// 공간 추가 · 항목 관리
await evalJs(`(function(){ var b=document.querySelector('[data-act="space-add"]'); if(b) b.click(); return 'ok'; })()`);
await sleep(900); await checkClip('라이브 공간 추가'); await shot('05-space-add-1440');
await clickAt(10, 10); await sleep(700);
await evalJs(`(function(){ var b=document.querySelector('[data-act="fin-admin"]'); if(b) b.click(); return 'ok'; })()`);
await sleep(1000); await checkClip('라이브 항목 관리'); await shot('06-fin-admin-1440');
await clickAt(10, 10); await sleep(700);
const closed2 = J(await evalJs(`JSON.stringify({ hidden: document.getElementById('finAdmOverlay').hidden })`));
ok('라이브 항목 관리 · 바깥 클릭 닫힘', closed2 && closed2.hidden === true, closed2);

// 제안서 → 인쇄 미리보기
await evalJs(`(function(){ state.tab='proposal'; render(); window.scrollTo(0,0); return 'ok'; })()`);
await sleep(2200); await shot('07-proposal-1440');
await evalJs(`(function(){ var b=document.querySelector('[data-act="prop-print"]'); if(b) b.click(); return 'ok'; })()`);
await sleep(2200); await checkClip('라이브 인쇄 미리보기'); await shot('08-print-1440');
await clickAt(10, 10); await sleep(900);
const closed3 = J(await evalJs(`JSON.stringify({ hidden: document.getElementById('pvOverlay').hidden })`));
ok('라이브 인쇄 미리보기 · 바깥 클릭 닫힘', closed3 && closed3.hidden === true, closed3);

// 모바일
await metrics(390, 844, true);
await evalJs(`(function(){ state.tab='finish'; state.finSpace='living'; state.finCat=''; state.finDetail=''; render(); window.scrollTo(0,0); return 'ok'; })()`);
await sleep(2000);
await shot('09-finish-390');
await grab('09-icons-390', '.fxp-kstrip');
await evalJs(`(function(){ openMatPicker({ mode:'slot', space:${JSON.stringify(F.space)}, item:${JSON.stringify(F.item)} }); return 'ok'; })()`);
await sleep(2200);
await checkClip('모바일 자재 고르기'); await shot('10-picker-390');
await clickAt(8, 8); await sleep(800);
const mob = J(await evalJs(`JSON.stringify({ hidden: document.getElementById('matOverlay').hidden })`));
ok('모바일은 바깥 클릭해도 그대로(당겨 닫기 유지)', mob && mob.hidden === false, mob);
await shot('11-picker-390-after-backdrop');

console.log('problems', problems.slice(0, 6));
const fails = res.filter((r) => !r).length;
console.log('== LIVE : ' + (res.length - fails) + '/' + res.length + ' ok, fails ' + fails + ' → ' + OUT);
chrome.kill('SIGKILL');
process.exit(0);
