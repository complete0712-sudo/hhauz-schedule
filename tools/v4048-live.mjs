/* v40.48 라이브 검증 — PC(1440×900) · 모바일(390×844) 스크린샷 + 홈 개인화 저장/초기화 + 견적서 수량 즉시 반영 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
/* v40.49 — 관리자 비밀번호는 코드에 적지 않는다(공개 저장소). 실행할 때 HHAUZ_PIN 환경변수로 넣는다. */
const HH_PIN = process.env.HHAUZ_PIN || '';
if (!HH_PIN) { console.error('HHAUZ_PIN 환경변수가 필요합니다'); process.exit(1); }
/* 실제 사이트(운영 데이터)를 건드리는 스크립트 — HHAUZ_LIVE=1 일 때만 돈다. */
if (process.env.HHAUZ_LIVE !== '1') { console.error('실제 사이트용입니다. HHAUZ_LIVE=1 을 함께 주어야 실행됩니다.'); process.exit(1); }
const CHROME='/workspace/tools/chrome/chrome-linux64/chrome';
const DBG=9603, BASE='https://hhauz-schedule.vercel.app';
const OUT='/workspace/shots/v40.48-live';
fs.mkdirSync(OUT,{recursive:true});
const env=Object.assign({},process.env,{LD_LIBRARY_PATH:(process.env.LD_LIBRARY_PATH||'')+':/workspace/tools/chrome/deps/usr/lib/x86_64-linux-gnu:/workspace/tools/libs2/usr/lib/x86_64-linux-gnu:/workspace/tools/chrome/deps/lib/x86_64-linux-gnu'});
const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));
const ch=spawn(CHROME,['--headless=new','--no-sandbox','--disable-gpu','--hide-scrollbars','--window-size=1500,1000','--user-data-dir=/tmp/v48live'+Date.now(),'--remote-debugging-port='+DBG,'about:blank'],{env,stdio:'ignore'});
let t; for(let i=0;i<150;i++){try{const r=await fetch('http://127.0.0.1:'+DBG+'/json/list'); if(r.ok){t=await r.json();break;}}catch(e){} await sleep(200);}
const ws=new WebSocket(t.find(x=>x.type==='page').webSocketDebuggerUrl);
await new Promise(r=>ws.addEventListener('open',r,{once:true}));
let id=0; const cdp=(m,p)=>new Promise((res,rej)=>{const mid=++id;const on=e=>{let j;try{j=JSON.parse(e.data)}catch(_){return} if(j.id===mid){ws.removeEventListener('message',on);j.error?rej(j.error):res(j.result)}};ws.addEventListener('message',on);ws.send(JSON.stringify({id:mid,method:m,params:p||{}}))});
await cdp('Page.enable'); await cdp('Runtime.enable');
const ev=async x=>{const r=await cdp('Runtime.evaluate',{expression:x,returnByValue:true,awaitPromise:true});return r.exceptionDetails?{err:String((r.exceptionDetails.exception&&r.exceptionDetails.exception.description)||'').slice(0,300)}:r.result.value};
const shot=async(n)=>{const c=await cdp('Page.captureScreenshot',{format:'png'});fs.writeFileSync(OUT+'/'+n+'.png',Buffer.from(c.data,'base64'));console.log('shot',n)};
const J=(x)=>JSON.stringify(x);

await cdp('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:2,mobile:true});
await cdp('Page.navigate',{url:BASE+'/admin'}); await sleep(7000);
await ev("(function(){var i=document.querySelector('#spPin');if(i){i.value="+JSON.stringify(HH_PIN)+";i.dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('#spSubmit').click();}return 1})()");
await sleep(5000);
await ev("(function(){window.__errs=[];window.addEventListener('error',function(e){window.__errs.push(e.message+' @'+(e.filename||'').split('/').pop()+':'+e.lineno)});return 1})()");
console.log('ver: '+J(await ev("(function(){var s=document.querySelector('script[src*=app-core]');return {src:s&&s.src, canEdit:state.canEdit, layout:!!state.homeLayout}})()")));
await ev("(function(){state.tab='home'; render(); window.scrollTo(0,0); return 1})()");
await sleep(1500);
await shot('01-mobile-home');
console.log('fit: '+J(await ev("(function(){var h=document.querySelector('.hm2'),tb=document.querySelector('.tabbar');var cats=[].map.call(document.querySelectorAll('.hm2-cats .hm2-cat'),function(c){var r=c.getBoundingClientRect();return c.getAttribute('data-cat-id')+':'+Math.round(r.top)+'-'+Math.round(r.bottom)});return {docH:document.documentElement.scrollHeight,vh:innerHeight,hm2Bot:Math.round(h.getBoundingClientRect().bottom),tabTop:tb?Math.round(tb.getBoundingClientRect().top):null,cats:cats}})()")));
// 이름 클릭 인라인 수정 → ESC
await ev("(function(){var el=document.querySelector('.hm2-cats .hm2-ct'); el.click(); return 1})()");
await sleep(400);
await shot('02-mobile-rename-inline');
console.log('inline: '+J(await ev("(function(){var i=document.querySelector('.hm2-renin');if(!i) return {has:false}; i.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})); return {has:true,val:i.value}})()")));
await sleep(600);
// 편집 시트
await ev("(function(){document.querySelector('.hm2-cedit').click(); return 1})()");
await sleep(700);
await shot('03-mobile-cat-sheet');
// 아이콘 변경(서버 저장 확인용) → 4번째 아이콘
await ev("(function(){document.querySelectorAll('#homeCatOverlay .hc-iconic')[3].click(); return 1})()");
await sleep(1000);
await ev("(function(){document.querySelector('#homeCatOverlay [data-act=hc-close]').click(); return 1})()");
await sleep(1600);
console.log('saved layout: '+J(await ev("(function(){return state.homeLayout&&state.homeLayout.cats.map(function(c){return c.id+':'+c.title+':'+c.icon})})()")));
await shot('04-mobile-home-after-icon');
// 새로고침 후 유지(서버 저장 확인)
await cdp('Page.navigate',{url:BASE+'/admin'}); await sleep(7000);
await ev("(function(){var i=document.querySelector('#spPin');if(i){i.value="+JSON.stringify(HH_PIN)+";i.dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('#spSubmit').click();}return 1})()");
await sleep(5000);
await ev("(function(){state.tab='home'; render(); return 1})()");
await sleep(1500);
console.log('after reload: '+J(await ev("(function(){return {lay:!!state.homeLayout, first:(state.homeLayout&&state.homeLayout.cats[0]), dom:(document.querySelector('.hm2-cats .hm2-cic')||{}).innerHTML?document.querySelector('.hm2-cats .hm2-cic').innerHTML.slice(0,40):''}})()")));
await shot('05-mobile-after-reload');
// 초기화 → 기본값 복원
await ev("(function(){document.querySelector('.hm2-cedit').click(); return 1})()");
await sleep(500);
await ev("(function(){document.querySelector('#homeCatOverlay [data-act=hc-list]').click(); return 1})()");
await sleep(400);
await ev("(function(){document.querySelector('#homeCatOverlay [data-act=hc-reset]').click(); return 1})()");
await sleep(500);
await shot('06-mobile-reset-confirm');
await ev("(function(){var y=document.querySelector('#teamConfirmOverlay .tm-cf-btn.yes'); if(y) y.click(); return 1})()");
await sleep(2000);
console.log('after reset: '+J(await ev("(function(){return {lay:state.homeLayout, cats:[].map.call(document.querySelectorAll('.hm2-cats .hm2-cat'),function(c){return c.getAttribute('data-cat-id')+':'+c.querySelector('.hm2-ct').textContent}).join(' / ')}})()")));
await shot('07-mobile-home-default');
// 견적서
await ev("(function(){state.tab='estimate'; EST.view='list'; EST.draft=null; render(); return 1})()");
await sleep(1800);
await shot('08-mobile-est-list');
await ev("(function(){var c=document.querySelector('.est-card'); if(c) c.click(); return 1})()");
await sleep(2500);
await shot('09-mobile-est-items');
const before = await ev("(function(){var r=document.querySelector('.est-row.on'); if(!r) return null; var i=r.querySelector('[data-est-f=qty]'); return {qty:i?i.value:null, head:(document.querySelector('.est-trade.open .est-ta')||{}).textContent, supply:(document.querySelector('#estSum .hr b')||{}).textContent}})()");
console.log('est before: '+J(before));
// +1 → -1 (원래 값으로 되돌림)
await ev("(function(){var r=document.querySelector('.est-row.on'); var b=r.querySelector('[data-act=est-step][data-step=\"1\"]'); b.click(); return 1})()");
await sleep(200);
const afterPlus = await ev("(function(){var r=document.querySelector('.est-row.on'); var i=r.querySelector('[data-est-f=qty]'); return {qty:i?i.value:null, amt:(r.querySelector('[data-est-amt]')||{}).textContent, head:(document.querySelector('.est-trade.open .est-ta')||{}).textContent, supply:(document.querySelector('#estSum .hr b')||{}).textContent, bb:(document.getElementById('estBbar')||{}).innerText}})()");
console.log('after +1: '+J(afterPlus));
await shot('10-mobile-est-plus');
await ev("(function(){var r=document.querySelector('.est-row.on'); var b=r.querySelector('[data-act=est-step][data-step=\"-1\"]'); b.click(); return 1})()");
await sleep(200);
const afterMinus = await ev("(function(){var r=document.querySelector('.est-row.on'); var i=r.querySelector('[data-est-f=qty]'); return {qty:i?i.value:null, amt:(r.querySelector('[data-est-amt]')||{}).textContent, head:(document.querySelector('.est-trade.open .est-ta')||{}).textContent, supply:(document.querySelector('#estSum .hr b')||{}).textContent}})()");
console.log('after -1: '+J(afterMinus));
// 고객용 문서 보안
await ev("(function(){var b=document.querySelector('[data-act=est-tab][data-tab=doc]'); if(b) b.click(); return 1})()");
await sleep(1200);
console.log('doc leak: '+J(await ev("(function(){var d=document.querySelector('.est-doc'); if(!d) return 'no-doc'; var t=d.innerText; return {leak:['원가','이익','이익률','마진','비고','cost','margin'].filter(function(k){return t.indexOf(k)>=0})}})()")));
await shot('11-mobile-est-doc');
// PC
await cdp('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
await sleep(1200);
await ev("(function(){state.tab='home'; render(); window.scrollTo(0,0); return 1})()");
await sleep(1800);
await shot('12-pc-home');
console.log('pc: '+J(await ev("(function(){return {cats:document.querySelectorAll('.pcd-cats .hm2-cat').length,tiles:document.querySelectorAll('.pcd-cats .hm2-tile').length,edit:document.querySelectorAll('.pcd-cats .hm2-cedit').length,shortsH:Math.round(document.querySelector('.pcd-shorts').getBoundingClientRect().height)}})()")));
await ev("(function(){state.tab='estimate'; EST.view='list'; EST.draft=null; render(); return 1})()");
await sleep(1600);
await ev("(function(){var c=document.querySelector('.est-card'); if(c) c.click(); return 1})()");
await sleep(2500);
await shot('13-pc-est-items');
console.log('js errors: '+await ev("(window.__errs||[]).join(' | ')"));
await cdp('Browser.close').catch(()=>{}); ch.kill(); process.exit(0);
