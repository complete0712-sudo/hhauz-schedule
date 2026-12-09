import { spawn } from 'node:child_process';
import fs from 'node:fs';
const CHROME='/workspace/tools/chrome/chrome-linux64/chrome', DBG=9584, BASE='http://127.0.0.1:8765';
const OUT='/workspace/shots/v40.47-local'; fs.mkdirSync(OUT,{recursive:true});
const env=Object.assign({},process.env,{LD_LIBRARY_PATH:(process.env.LD_LIBRARY_PATH||'')+':/workspace/tools/chrome/deps/usr/lib/x86_64-linux-gnu:/workspace/tools/libs2/usr/lib/x86_64-linux-gnu:/workspace/tools/chrome/deps/lib/x86_64-linux-gnu'});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const ch=spawn(CHROME,['--headless=new','--no-sandbox','--disable-gpu','--hide-scrollbars','--window-size=1500,1000','--user-data-dir=/tmp/cg'+Date.now(),'--remote-debugging-port='+DBG,'about:blank'],{env,stdio:'ignore'});
let t; for(let i=0;i<120;i++){try{const r=await fetch('http://127.0.0.1:'+DBG+'/json/list'); if(r.ok){t=await r.json();break}}catch(e){} await sleep(200)}
const ws=new WebSocket(t.find(x=>x.type==='page').webSocketDebuggerUrl); await new Promise(r=>ws.addEventListener('open',r,{once:true}));
let id=0; const cdp=(m,p)=>new Promise((res,rej)=>{const mid=++id;const on=e=>{let j;try{j=JSON.parse(e.data)}catch(_){return} if(j.id===mid){ws.removeEventListener('message',on); j.error?rej(j.error):res(j.result)}};ws.addEventListener('message',on);ws.send(JSON.stringify({id:mid,method:m,params:p||{}}))});
await cdp('Page.enable');await cdp('Runtime.enable');
const ev=async x=>{const r=await cdp('Runtime.evaluate',{expression:x,returnByValue:true,awaitPromise:true});return r.exceptionDetails?{err:String((r.exceptionDetails.exception&&r.exceptionDetails.exception.description)||r.exceptionDetails.text).slice(0,300)}:r.result.value};
const shot=async n=>{const c=await cdp('Page.captureScreenshot',{format:'png'}); fs.writeFileSync(OUT+'/'+n+'.png',Buffer.from(c.data,'base64')); console.log('shot',n)};
const log=x=>console.log(typeof x==='string'?x:JSON.stringify(x));
await cdp('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
await cdp('Page.navigate',{url:BASE+'/admin?login=1'}); await sleep(3500);
await ev("(function(){localStorage.setItem('hhauz:edit-token','test');return document.title})()");
await cdp('Page.navigate',{url:BASE+'/admin?login=1'}); await sleep(4500);
await ev("(function(){window.__errs=[];window.addEventListener('error',function(e){window.__errs.push(e.message)});state.canEdit=true;state.currentId='site-demo';state.tab='site';state.subTab='changes';render();return 1})()");
await sleep(1200);
log('sites: '+await ev("(function(){return (state.sites||[]).length+' / changes '+(currentSite()&&currentSite().changes.length)})()"));
await shot('20-cg-main-1440');
log('hero: '+await ev("(function(){var h=document.querySelector('.cg-hero');return h?h.innerText.replace(/\\n/g,' / '):'NONE'})()"));
log('tabs: '+await ev("(function(){return [].map.call(document.querySelectorAll('.cg-sub'),function(b){return b.innerText}).join(' | ')})()"));
log('chips: '+await ev("(function(){return [].map.call(document.querySelectorAll('.cg-chip'),function(b){return b.innerText.replace(/\\n/g,'')}).join(' | ')})()"));
log('rows: '+await ev("(function(){return [].map.call(document.querySelectorAll('.cg-row'),function(r){return r.innerText.replace(/\\n/g,' · ').slice(0,90)}).join(' || ')})()"));
log('sum2: '+await ev("(function(){return document.querySelector('.cg-sum2').innerText.replace(/\\n/g,' / ')})()"));
// 스텝퍼
log('step: '+await ev("(function(){var b=document.querySelector('[data-act=chg-qty][data-step=\"1\"]'); b.click(); return JSON.stringify({qty:state.chgQty, sum:document.querySelector('.cg-sum2').innerText.replace(/\\n/g,' / ')})})()"));
await sleep(500); await shot('21-cg-qty-1440');
// 필터
log('filter 변경: '+await ev("(function(){var b=document.querySelector('[data-act=chg-filter][data-f=\"변경\"]'); b.click(); return document.querySelectorAll('.cg-row').length})()"));
await sleep(400);
await ev("(function(){document.querySelector('[data-act=chg-filter][data-f=\"\"]').click();return 1})()");
await sleep(300);
// 상세(⋮)
log('open: '+await ev("(function(){document.querySelector('.cg-more').click(); return (document.querySelector('.cg-det')||{innerText:'none'}).innerText.replace(/\\n/g,' / ').slice(0,150)})()"));
await sleep(400); await shot('22-cg-detail-1440');
await ev("(function(){document.querySelector('.cg-more.on').click();return 1})()");
await sleep(300);
// 복사 추가
log('copy: '+await ev("(function(){document.querySelector('[data-act=chg-copy]').click(); var f=document.querySelector('form[data-form=change]'); return f?f.elements.title.value:'noform'})()"));
await sleep(400); await shot('23-cg-copy-1440');
await ev("(function(){document.querySelector('[data-act=chg-cancel]').click();return 1})()");
await sleep(300);
// 변경이력 / 비교
await ev("(function(){document.querySelector('[data-act=chg-sub][data-sub=history]').click();return 1})()");
await sleep(600); await shot('24-cg-history-1440');
log('history: '+await ev("(function(){return document.querySelector('.cg-hist').innerText.replace(/\\n/g,' / ').slice(0,220)})()"));
await ev("(function(){document.querySelector('[data-act=chg-sub][data-sub=compare]').click();return 1})()");
await sleep(600); await shot('25-cg-compare-1440');
log('compare: '+await ev("(function(){return document.querySelector('.cg-cmp').innerText.replace(/\\n/g,' / ').slice(0,240)})()"));
// 임시저장
await ev("(function(){document.querySelector('[data-act=chg-sub][data-sub=edit]').click();return 1})()");
await sleep(400);
log('save draft: '+await ev("(function(){document.querySelector('[data-act=chg-save-draft]').click(); return 'clicked'})()"));
await sleep(900);
log('after save changes: '+await ev("(function(){return JSON.stringify(currentSite().changes.map(function(c){return c.title+':'+c.amount}))})()"));
// 확정 → 서명창
log('confirm: '+await ev("(function(){document.querySelector('[data-act=chg-confirm]').click(); return document.getElementById('signOverlay')?!document.getElementById('signOverlay').hidden:'noov'})()"));
await sleep(900); await shot('26-cg-sign-1440');
log('sign summary: '+await ev("(function(){return (document.getElementById('signSummary')||{innerText:''}).innerText.replace(/\\n/g,' / ')})()"));
await ev("(function(){var b=document.querySelector('[data-act=sig-cancel]'); if(b) b.click(); return 1})()");
await sleep(400);
// 모바일
await cdp('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:2,mobile:true});
await sleep(700);
await ev("(function(){state.subTab='changes'; state.chgSub='edit'; render(); window.scrollTo(0,0); return 1})()");
await sleep(800); await shot('27-cg-main-390');
log('mobile row: '+await ev("(function(){var r=document.querySelector('.cg-row'); return r?JSON.stringify({h:r.offsetHeight,name:r.querySelector('.cg-n b').getBoundingClientRect().width,areas:getComputedStyle(r).gridTemplateAreas}):'none'})()"));
await ev("(function(){window.scrollTo(0,document.querySelector('.cg-sum2').getBoundingClientRect().top+window.scrollY-80);return 1})()");
await sleep(500); await shot('28-cg-sum-390');
await ev("(function(){document.querySelector('[data-act=chg-sub][data-sub=history]').click(); return 1})()");
await sleep(600); await shot('29-cg-history-390');
console.log('js errors: '+await ev("(function(){return (window.__errs||[]).join(' | ')})()"));
await cdp('Browser.close').catch(()=>{}); ch.kill(); process.exit(0);
