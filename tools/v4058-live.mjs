// v40.58 라이브 검증 — ① 몰딩 렉스판 8종이 욕실 천장재(브랜드 예림)로 ② 동아글라스 0건
//   ③ PC 현장일정 요약 카드 위치 ④ 폰 달력 오늘 배지·하루 일정 글자
// 사용: node --experimental-websocket tools/v4058-live.mjs
import { spawn } from 'node:child_process';
import fs from 'node:fs';
const CHROME = '/workspace/tools/chrome/chrome-linux64/chrome';
const DBG = 9871;
const BASE = process.env.HHAUZ_BASE || 'https://hhauz-schedule.vercel.app';
const PIN = process.env.HHAUZ_PIN || '701512';
const OUT = process.env.HHAUZ_OUT || '/workspace/shots/v40.58-live';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
fs.mkdirSync(OUT, { recursive: true });
const env = Object.assign({}, process.env, { LD_LIBRARY_PATH: (process.env.LD_LIBRARY_PATH || '') + ':/workspace/tools/chrome/deps/usr/lib/x86_64-linux-gnu:/workspace/tools/libs2/usr/lib/x86_64-linux-gnu:/workspace/tools/chrome/deps/lib/x86_64-linux-gnu' });
const ch = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--window-size=1500,1000', '--user-data-dir=/workspace/tmp/v4058live' + Date.now(), '--remote-debugging-port=' + DBG, 'about:blank'], { env, stdio: 'ignore' });
let t; for (let i = 0; i < 160; i++) { try { const r = await fetch('http://127.0.0.1:' + DBG + '/json/list'); if (r.ok) { t = await r.json(); break; } } catch (e) {} await sleep(250); }
const ws = new WebSocket(t.find((x) => x.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let id = 0;
const cdp = (m, p) => new Promise((res, rej) => { const mid = ++id; const on = (e) => { let j; try { j = JSON.parse(e.data); } catch (_) { return; } if (j.id === mid) { ws.removeEventListener('message', on); j.error ? rej(new Error(m + ': ' + JSON.stringify(j.error))) : res(j.result); } }; ws.addEventListener('message', on); ws.send(JSON.stringify({ id: mid, method: m, params: p || {} })); });
await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Log.enable');
const errs = [];
ws.addEventListener('message', (e) => { try { const j = JSON.parse(e.data); if (j.method === 'Runtime.exceptionThrown') errs.push(String(j.params.exceptionDetails.text || 'ex').slice(0, 120)); if (j.method === 'Log.entryAdded' && j.params.entry.level === 'error') errs.push(String(j.params.entry.text || '').slice(0, 120)); } catch (_) {} });
const ev = async (x) => { try { const r = await cdp('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); return r.exceptionDetails ? 'ERR ' + JSON.stringify(r.exceptionDetails).slice(0, 300) : r.result.value; } catch (e) { return 'NAV ' + e.message; } };
const shot = async (n) => { const c = await cdp('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(OUT + '/' + n + '.png', Buffer.from(c.data, 'base64')); console.log('shot', n); };
async function boot(w, h, mobile) {
  await cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: mobile ? 2 : 1, mobile });
  if (mobile) await cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await cdp('Page.navigate', { url: BASE + '/admin' }); await sleep(4800);
  await ev(`(function(){var i=document.querySelector('input[type=password], #spPin');if(i){i.value=${JSON.stringify(PIN)};i.dispatchEvent(new Event('input',{bubbles:true}))}var b=document.querySelector('[data-act=sp-pin-ok], #spGo, button[type=submit]');if(b)b.click();return 1})()`);
  await sleep(3400);
}

/* ---------- 1) 데이터 ---------- */
const DATA = `(async function(){
  var d = await (await fetch('/data/materials-catalog.json?v=40.58-14836', {cache:'no-store'})).json();
  var moldRex = d.filter(function(x){ return x.category==='molding' && /렉스/.test((x.name||'')+(x.series||'')); });
  var ceil = d.filter(function(x){ return x.category==='bath' && x.sub_type==='욕실 천장재'; });
  var donga = d.filter(function(x){ return JSON.stringify(x).indexOf('동아글라스')>=0 || x.brand==='동아글라스'; });
  var glass = d.filter(function(x){ return x.category==='glass_mirror'; });
  var ids = {}, dup = 0;
  d.forEach(function(x){ if(ids[x.id]) dup++; ids[x.id]=1; });
  return {total:d.length, molding: d.filter(function(x){return x.category==='molding';}).length,
    moldRex: moldRex.map(function(x){return x.id+' '+x.name;}),
    ceil: ceil.map(function(x){return x.brand+' / '+x.name+' / '+(x.series||'');}), ceilBrands: Array.from(new Set(ceil.map(function(x){return x.brand;}))),
    donga: donga.length, glass: glass.length, glassBrands: Array.from(new Set(glass.map(function(x){return x.brand||'';}))), dupId: dup,
    logoDonga: (function(){ try { return document.documentElement.innerHTML.indexOf('dongaglass')>=0; } catch(e){ return 'na'; } })()};
})()`;

/* ---------- 2) PC 현장일정 ---------- */
const PCAG = `(function(){
  var ag=document.querySelector('.agenda'), sum=document.querySelector('.ag-sum');
  var out={areas:getComputedStyle(ag).gridTemplateAreas};
  if(sum){var r=sum.getBoundingClientRect(); out.sum={top:Math.round(r.top),inView:r.top<innerHeight&&r.bottom>0,h:Math.round(r.height),
    text:sum.textContent.replace(/\\s+/g,' ').trim().slice(0,80), gridArea:getComputedStyle(sum).gridArea};}
  out.todayOverlap=(function(){var td=document.querySelector('.cal-d.today');if(!td)return null;
    var tr=td.getBoundingClientRect(),dn=td.querySelector('.dn'),af=getComputedStyle(td,'::after');
    var c=document.createElement('canvas').getContext('2d');c.font=(af.fontWeight||'800')+' '+af.fontSize+' '+getComputedStyle(td).fontFamily;
    var bw=c.measureText('오늘').width+(parseFloat(af.paddingLeft)||0)+(parseFloat(af.paddingRight)||0);
    var nw=c.measureText(dn.textContent).width;var dl=dn.getBoundingClientRect().left+(parseFloat(getComputedStyle(dn).paddingLeft)||0);
    return +(tr.right-(parseFloat(af.right)||0)-bw-(dl+nw)).toFixed(1);})();
  return out;
})()`;

/* ---------- 3) 폰 달력 ---------- */
const MAG = `(function(){
  var out={};
  var td=document.querySelector('.cal-d.today');
  if(td){var tr=td.getBoundingClientRect(),dn=td.querySelector('.dn'),af=getComputedStyle(td,'::after');
    var c=document.createElement('canvas').getContext('2d');c.font=(af.fontWeight||'800')+' '+af.fontSize+' '+getComputedStyle(td).fontFamily;
    var bw=c.measureText('오늘').width+(parseFloat(af.paddingLeft)||0)+(parseFloat(af.paddingRight)||0);
    var nw=c.measureText(dn.textContent).width;var dl=dn.getBoundingClientRect().left+(parseFloat(getComputedStyle(dn).paddingLeft)||0);
    out.today={cellW:Math.round(tr.width),numW:+nw.toFixed(1),badgeW:+bw.toFixed(1),gap:+(tr.right-(parseFloat(af.right)||0)-bw-(dl+nw)).toFixed(1),font:af.fontSize};}
  out.bars=[].slice.call(document.querySelectorAll('.cal-span.cal-bar')).map(function(b){
    var tk=b.querySelector('.cal-bl-tk'),br=b.getBoundingClientRect(),tr2=tk.getBoundingClientRect();
    var lh=parseFloat(getComputedStyle(tk).lineHeight)||11;
    return {txt:tk.textContent,w:Math.round(br.width),h:Math.round(br.height),tkH:Math.round(tr2.height),
      lines:Math.max(1,Math.round(tr2.height/lh)),overflow:tk.scrollWidth-tk.clientWidth};});
  var wk=document.querySelector('.cal-week'); out.weekH=wk?Math.round(wk.getBoundingClientRect().height):null;
  return out;
})()`;

/* ---------- 4) 자재 고르기(욕실 천장재) ---------- */
const PICK = `(function(){
  try { openMatPicker({ mode:'slot', space:'bath', item:'ceil' }); } catch(e){ return 'ERR '+e.message; }
  return 1;
})()`;
const PICKM = `(function(){
  var brandCards=[].slice.call(document.querySelectorAll('.mp-brands .mp-bcard b')).map(function(b){return b.textContent.trim();});
  var logos=[].slice.call(document.querySelectorAll('.mp-brands .mp-bcard .mp-blogo')).map(function(b){return b.className;});
  var cards=[].slice.call(document.querySelectorAll('.mp-cards article')).slice(0,20).map(function(a){
    return a.textContent.replace(/\\s+/g,' ').trim().slice(0,70);});
  var cnt=document.querySelector('.mp-fsum, .m4-count'); 
  var title=document.querySelector('.mp-top h1, .mp-top b, .mp-headrow');
  return {brands:brandCards, logoClasses:logos.slice(0,5), cards:cards, count:(document.querySelector('.mp-bar')||{}).textContent?document.querySelector('.mp-bar').textContent.replace(/\\s+/g,' ').trim():null};
})()`;

await boot(1440, 900, false);
console.log('DATA', JSON.stringify(await ev(DATA)));
await ev("(function(){state.tab='agenda';state.calView='month';state.calMonth='2026-12';state.calSel='2026-12-10';render();return 1})()"); await sleep(1900);
console.log('PC agenda', JSON.stringify(await ev(PCAG)));
await shot('01-pc-agenda');
console.log('PICK', await ev(PICK)); await sleep(2200);
console.log('PICKM', JSON.stringify(await ev(PICKM)));
await shot('02-pc-mat-bath-ceiling');
await ev("(function(){state.tab='materials';if(typeof matLibOpen==='function'){}render();return 1})()"); await sleep(1500);
await shot('03-pc-materials');

await boot(390, 844, true);
await ev("(function(){state.tab='agenda';state.calView='month';state.calMonth='2026-12';state.calSel='2026-12-10';render();return 1})()"); await sleep(1900);
console.log('M agenda', JSON.stringify(await ev(MAG)));
await shot('04-m-agenda');
await ev("(function(){state.tab='agenda';render();return 1})()"); await sleep(400);
console.log('PICK', await ev(PICK)); await sleep(2200);
console.log('PICKM(m)', JSON.stringify(await ev(PICKM)));
await shot('05-m-mat-bath-ceiling');
console.log('ERRORS', JSON.stringify(errs.slice(0, 8)));
await cdp('Browser.close').catch(() => {}); ch.kill(); process.exit(0);
