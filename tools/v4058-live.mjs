// v40.58 라이브 검증 — ① 몰딩 렉스판 8종이 욕실 천장재(브랜드 예림)로 ② 동아글라스 0건
//   ③ PC 현장일정 요약 카드 위치 ④ 폰 달력 오늘 배지·하루 일정 글자
// 사용: node --experimental-websocket tools/v4058-live.mjs
import { spawn } from 'node:child_process';
import fs from 'node:fs';
/* v40.61 — 관리자 비밀번호는 코드에 적지 않는다(공개 저장소). 실행할 때 HHAUZ_PIN 환경변수로 넣는다. */
const HH_PIN = process.env.HHAUZ_PIN || '';
if (!HH_PIN) { console.error('HHAUZ_PIN 환경변수가 필요합니다'); process.exit(1); }
/* 실제 사이트(운영 데이터)를 건드리는 스크립트 — HHAUZ_LIVE=1 일 때만 돈다. */
if (process.env.HHAUZ_LIVE !== '1') { console.error('실제 사이트용입니다. HHAUZ_LIVE=1 을 함께 주어야 실행됩니다.'); process.exit(1); }
const CHROME = '/workspace/tools/chrome/chrome-linux64/chrome';
const DBG = 9877;
const BASE = process.env.HHAUZ_BASE || 'https://hhauz-schedule.vercel.app';
const PIN = HH_PIN;
const OUT = process.env.HHAUZ_OUT || '/workspace/shots/v40.58-live';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
fs.mkdirSync(OUT, { recursive: true });
const env = Object.assign({}, process.env, { LD_LIBRARY_PATH: (process.env.LD_LIBRARY_PATH || '') + ':/workspace/tools/chrome/deps/usr/lib/x86_64-linux-gnu:/workspace/tools/libs2/usr/lib/x86_64-linux-gnu:/workspace/tools/chrome/deps/lib/x86_64-linux-gnu' });
const ch = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--window-size=1500,1000', '--user-data-dir=/workspace/tmp/v4058v' + Date.now(), '--remote-debugging-port=' + DBG, 'about:blank'], { env, stdio: 'ignore' });
let t; for (let i = 0; i < 160; i++) { try { const r = await fetch('http://127.0.0.1:' + DBG + '/json/list'); if (r.ok) { t = await r.json(); break; } } catch (e) {} await sleep(250); }
const ws = new WebSocket(t.find((x) => x.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let id = 0;
const cdp = (m, p) => new Promise((res, rej) => { const mid = ++id; const on = (e) => { let j; try { j = JSON.parse(e.data); } catch (_) { return; } if (j.id === mid) { ws.removeEventListener('message', on); j.error ? rej(new Error(m + ': ' + JSON.stringify(j.error))) : res(j.result); } }; ws.addEventListener('message', on); ws.send(JSON.stringify({ id: mid, method: m, params: p || {} })); });
await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Log.enable');
const errs = [];
ws.addEventListener('message', (e) => { try { const j = JSON.parse(e.data); if (j.method === 'Runtime.exceptionThrown') errs.push(String(j.params.exceptionDetails.text || 'ex').slice(0, 120)); if (j.method === 'Log.entryAdded' && j.params.entry.level === 'error') errs.push(String(j.params.entry.text || '').slice(0, 120)); } catch (_) {} });
const ev = async (x) => { try { const r = await cdp('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); return r.exceptionDetails ? 'ERR ' + JSON.stringify(r.exceptionDetails).slice(0, 300) : r.result.value; } catch (e) { return 'NAV ' + e.message; } };
const waitFor = async (expr, ms) => { const t0 = Date.now(); while (Date.now() - t0 < (ms || 20000)) { if (await ev(expr)) return true; await sleep(500); } return false; };
const shot = async (n) => { const c = await cdp('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(OUT + '/' + n + '.png', Buffer.from(c.data, 'base64')); console.log('shot', n); };
async function boot(w, h, mobile) {
  await cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: mobile ? 2 : 1, mobile });
  if (mobile) await cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await cdp('Page.navigate', { url: BASE + '/admin' }); await sleep(4800);
  await ev(`(function(){var i=document.querySelector('input[type=password], #spPin');if(i){i.value=${JSON.stringify(PIN)};i.dispatchEvent(new Event('input',{bubbles:true}))}var b=document.querySelector('[data-act=sp-pin-ok], #spGo, button[type=submit]');if(b)b.click();return 1})()`);
  await sleep(3400);
}
const DATA = `(async function(){
  var d = await (await fetch('/data/materials-catalog.json?v=40.59-14836', {cache:'no-store'})).json();
  var moldRex = d.filter(function(x){ return x.category==='molding' && /렉스/.test((x.name||'')+(x.series||'')); });
  var ceil = d.filter(function(x){ return x.category==='bath' && x.sub_type==='욕실 천장재'; });
  var donga = d.filter(function(x){ return JSON.stringify(x).indexOf('동아글라스')>=0 || x.brand==='동아글라스'; });
  var glass = d.filter(function(x){ return x.category==='glass_mirror'; });
  var ids={},dup=0; d.forEach(function(x){ if(ids[x.id])dup++; ids[x.id]=1; });
  return {total:d.length, molding:d.filter(function(x){return x.category==='molding';}).length,
    moldRexZero: moldRex.length, ceilCount: ceil.length, ceilBrands: Array.from(new Set(ceil.map(function(x){return x.brand;}))),
    regs: ceil.filter(function(x){return x.brand==='예림';}).map(function(x){return x.id+' '+x.name;}).sort(),
    donga: donga.length, glass: glass.length, dupId: dup};
})()`;
const PCAG = `(function(){
  var ag=document.querySelector('.agenda'), sum=document.querySelector('.ag-sum'), out={};
  out.areas=getComputedStyle(ag).gridTemplateAreas;
  if(sum){var r=sum.getBoundingClientRect();out.sum={top:Math.round(r.top),inView:r.top<innerHeight&&r.bottom>0,
    text:sum.textContent.replace(/\\s+/g,' ').trim().slice(0,60),gridArea:getComputedStyle(sum).gridArea};}
  return out;})()`;
const MAG = `(function(){
  var out={};var td=document.querySelector('.cal-d.today');
  if(td){var tr=td.getBoundingClientRect(),dn=td.querySelector('.dn'),af=getComputedStyle(td,'::after');
    var c=document.createElement('canvas').getContext('2d');c.font=(af.fontWeight||'800')+' '+af.fontSize+' '+getComputedStyle(td).fontFamily;
    var bw=c.measureText('오늘').width+(parseFloat(af.paddingLeft)||0)+(parseFloat(af.paddingRight)||0);
    var nw=c.measureText(dn.textContent).width;var dl=dn.getBoundingClientRect().left+(parseFloat(getComputedStyle(dn).paddingLeft)||0);
    out.today={cellW:Math.round(tr.width),gap:+(tr.right-(parseFloat(af.right)||0)-bw-(dl+nw)).toFixed(1),badgeFont:af.fontSize};}
  out.bars=[].slice.call(document.querySelectorAll('.cal-span.cal-bar')).map(function(b){
    var tk=b.querySelector('.cal-bl-tk'),tr2=tk.getBoundingClientRect(),lh=parseFloat(getComputedStyle(tk).lineHeight)||11;
    return tk.textContent+':'+Math.max(1,Math.round(tr2.height/lh))+'줄/넘침'+Math.max(0,tk.scrollWidth-tk.clientWidth);});
  return out;})()`;
const OPPICK = `(function(){
  var p=proposalOf(currentSite()),sps=spacesOf(p),spk='';
  for(var i=0;i<sps.length;i++)if(finKindOfSpace(sps[i])==='bath'){spk=sps[i].key;break;}
  if(!spk)return 'NO_BATH';openMatPicker({mode:'slot',space:spk,item:'ceil'});return spk;})()`;
const PICKINFO = `(function(){
  var body=document.getElementById('matSheetBody');
  var logoBrands=[].slice.call(body.querySelectorAll('.mp-brands .mp-bcard')).map(function(b){
    return b.textContent.replace(/\s+/g,' ').trim()+'['+(b.querySelector('.mp-blogo.is-logo')?'로고':'글자')+']';});
  var brands=[].slice.call(body.querySelectorAll('[data-brand]')).map(function(b){return b.textContent.replace(/\\s+/g,' ').trim();});
  var cards=[].slice.call(body.querySelectorAll('.m4-card')).slice(0,14).map(function(a){
    var t=a.querySelector('.m4-brand'),n=a.querySelector('.m4-name');
    return (t?t.textContent.trim():'')+' | '+(n?n.textContent.trim():'');});
  var sub=[].slice.call(body.querySelectorAll('.m4-sub')).map(function(b){return b.textContent.replace(/\\s+/g,' ').trim();}).slice(0,8);
  var cnt=body.querySelector('.m4-count, .mp-bar');
  return {brands:brands, cards:cards, sub:sub, count:cnt?cnt.textContent.replace(/\\s+/g,' ').trim():null};})()`;
const CLOSEPICK = `(function(){ try{ var o=document.getElementById('matOverlay'); if(o) o.hidden=true; document.body.classList.remove('modal-open'); var d=document.getElementById('matDetailOverlay'); if(d) d.hidden=true; }catch(e){} return 1;})()`;
const LIB = `(function(){
  try{ var o=document.getElementById('matOverlay'); if(o) o.hidden=true; var d=document.getElementById('matDetailOverlay'); if(d) d.hidden=true; document.body.classList.remove('modal-open'); }catch(e){}
  state.tab='materials'; state.libCat='bath'; state.libSub='욕실 천장재'; state.libBrand=''; state.libSeries='';
  state.libHome='all'; state.libQuery=''; render(); return 1;})()`;
const LIBINFO = `(function(){
  try{
  var root=document.querySelector('#view .mat4'); if(!root) return 'noRoot';
  var brands=[].slice.call(root.querySelectorAll('.mp-brands .mp-bcard')).map(function(b){
    return b.textContent.replace(/\\s+/g,' ').trim()+'['+(b.querySelector('.mp-blogo.is-logo')?'로고':'글자')+']';});
  var cards=[].slice.call(root.querySelectorAll('.mp-cards article')).slice(0,14).map(function(a){return a.textContent.replace(/\\s+/g,' ').trim().slice(0,60);});
  var series=[].slice.call(root.querySelectorAll('.mp-fdrop')).map(function(b){return b.textContent.replace(/\\s+/g,' ').trim();});
  var subchips=[].slice.call(root.querySelectorAll('.mp-rail .mp-rcat, .mp-sub, .mp-where')).map(function(b){return b.textContent.replace(/\\s+/g,' ').trim();}).slice(0,14);
  return {brands:brands, cards:cards, drops:series, subchips:subchips};
  }catch(e){ return 'ERRM '+e.message; }})()`;

await boot(1440, 900, false);
console.log('DATA', JSON.stringify(await ev(DATA)));
await waitFor("state.matLoaded===true", 30000);
await ev("(function(){state.tab='agenda';state.calView='month';state.calMonth='2026-12';state.calSel='2026-12-10';render();return 1})()"); await sleep(1900);
console.log('PC agenda', JSON.stringify(await ev(PCAG)));
await shot('01-pc-agenda');
console.log('open picker', await ev(OPPICK));
await waitFor("!!(document.getElementById('matSheetBody') && document.getElementById('matSheetBody').querySelector('.m4-card, .m4-nav-empty'))", 25000); await sleep(800);
console.log('PICK(pc)', JSON.stringify(await ev(PICKINFO)));
await shot('02-pc-mat-ceil-picker');
console.log('lib', await ev(LIB));
await waitFor("!!(document.querySelector('#view .mat4 .mp-cards article, #view .mat4 .m4-empty'))", 25000); await sleep(800);
console.log('LIB(pc)', JSON.stringify(await ev(LIBINFO)));
await shot('03-pc-materials-ceil');

await boot(390, 844, true);
await waitFor("state.matLoaded===true", 30000);
await ev("(function(){state.tab='agenda';state.calView='month';state.calMonth='2026-12';state.calSel='2026-12-10';render();return 1})()"); await sleep(1900);
console.log('M agenda', JSON.stringify(await ev(MAG)));
await shot('04-m-agenda');
console.log('lib(m)', await ev(LIB));
await waitFor("!!(document.querySelector('#view .mat4 .mp-cards article, #view .mat4 .m4-empty'))", 25000); await sleep(800);
console.log('LIB(m)', JSON.stringify(await ev(LIBINFO)));
await shot('05-m-materials-ceil');
await ev("(function(){state.tab='agenda';render();return 1})()"); await sleep(600);
console.log('open picker(m)', await ev(OPPICK));
await waitFor("!!(document.getElementById('matSheetBody') && document.getElementById('matSheetBody').querySelector('.m4-card, .m4-nav-empty'))", 25000); await sleep(800);
console.log('PICK(m)', JSON.stringify(await ev(PICKINFO)));
await shot('06-m-mat-ceil-picker');
console.log('ERRORS', JSON.stringify(errs.slice(0, 6)));
await cdp('Browser.close').catch(() => {}); ch.kill(); process.exit(0);
