import { spawn } from 'node:child_process';
/* v40.58 — 관리자 비밀번호는 코드에 적지 않는다(공개 저장소). 실행할 때 HHAUZ_PIN 환경변수로 넣는다. */
const HH_PIN = process.env.HHAUZ_PIN || '';
if (!HH_PIN) { console.error('HHAUZ_PIN 환경변수가 필요합니다'); process.exit(1); }
/* 실제 사이트(운영 데이터)를 건드리는 스크립트 — HHAUZ_LIVE=1 일 때만 돈다. */
if (process.env.HHAUZ_LIVE !== '1') { console.error('실제 사이트용입니다. HHAUZ_LIVE=1 을 함께 주어야 실행됩니다.'); process.exit(1); }
const CHROME='/workspace/tools/chrome/chrome-linux64/chrome';
const DBG=9605, BASE='https://hhauz-schedule.vercel.app';
const env=Object.assign({},process.env,{LD_LIBRARY_PATH:(process.env.LD_LIBRARY_PATH||'')+':/workspace/tools/chrome/deps/usr/lib/x86_64-linux-gnu:/workspace/tools/libs2/usr/lib/x86_64-linux-gnu:/workspace/tools/chrome/deps/lib/x86_64-linux-gnu'});
const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));
const ch=spawn(CHROME,['--headless=new','--no-sandbox','--disable-gpu','--hide-scrollbars','--window-size=1500,1000','--user-data-dir=/tmp/v48m'+Date.now(),'--remote-debugging-port='+DBG,'about:blank'],{env,stdio:'ignore'});
let t; for(let i=0;i<150;i++){try{const r=await fetch('http://127.0.0.1:'+DBG+'/json/list'); if(r.ok){t=await r.json();break;}}catch(e){} await sleep(200);}
const ws=new WebSocket(t.find(x=>x.type==='page').webSocketDebuggerUrl);
await new Promise(r=>ws.addEventListener('open',r,{once:true}));
let id=0; const cdp=(m,p)=>new Promise((res,rej)=>{const mid=++id;const on=e=>{let j;try{j=JSON.parse(e.data)}catch(_){return} if(j.id===mid){ws.removeEventListener('message',on);j.error?rej(j.error):res(j.result)}};ws.addEventListener('message',on);ws.send(JSON.stringify({id:mid,method:m,params:p||{}}))});
await cdp('Page.enable'); await cdp('Runtime.enable');
const ev=async x=>{const r=await cdp('Runtime.evaluate',{expression:x,returnByValue:true,awaitPromise:true});return r.exceptionDetails?{err:String((r.exceptionDetails.exception&&r.exceptionDetails.exception.description)||'').slice(0,300)}:r.result.value};
await cdp('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
await cdp('Page.navigate',{url:BASE+'/admin'}); await sleep(7000);
await ev("(function(){var i=document.querySelector('#spPin');if(i){i.value="+JSON.stringify(HH_PIN)+";i.dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('#spSubmit').click();}return 1})()");
await sleep(5000);
await ev("(function(){state.tab='estimate'; EST.view='list'; EST.draft=null; render(); return 1})()");
await sleep(1500);
await ev("(function(){var c=document.querySelector('.est-card'); if(c) c.click(); return 1})()");
await sleep(2500);
console.log(JSON.stringify(await ev(`(function(){
  function R(sel){var e=document.querySelector(sel); if(!e) return null; var r=e.getBoundingClientRect(); return {l:Math.round(r.left),r:Math.round(r.right),w:Math.round(r.width)};}
  var b=document.querySelector('.hr.total b');
  return {heroR:R('.est-hero-r'), totalB:R('.hr.total b'), scrollW:document.querySelector('.est-hero-r')?document.querySelector('.est-hero-r').scrollWidth:null,
    clientW:document.querySelector('.est-hero-r')?document.querySelector('.est-hero-r').clientWidth:null, padR:getComputedStyle(document.querySelector('.est-hero-r')).paddingRight, txt:b&&b.textContent};
})()`)));
await cdp('Browser.close').catch(()=>{}); ch.kill(); process.exit(0);
