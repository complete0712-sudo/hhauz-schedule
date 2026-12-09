import { spawn } from 'node:child_process';
import fs from 'node:fs';
/* v40.58 — 관리자 비밀번호는 코드에 적지 않는다(공개 저장소). 실행할 때 HHAUZ_PIN 환경변수로 넣는다. */
const HH_PIN = process.env.HHAUZ_PIN || '';
if (!HH_PIN) { console.error('HHAUZ_PIN 환경변수가 필요합니다'); process.exit(1); }
/* 실제 사이트(운영 데이터)를 건드리는 스크립트 — HHAUZ_LIVE=1 일 때만 돈다. */
if (process.env.HHAUZ_LIVE !== '1') { console.error('실제 사이트용입니다. HHAUZ_LIVE=1 을 함께 주어야 실행됩니다.'); process.exit(1); }
const CHROME='/workspace/tools/chrome/chrome-linux64/chrome';
const DBG=9609, BASE='https://hhauz-schedule.vercel.app';
const OUT='/workspace/shots/v40.48-live';
const env=Object.assign({},process.env,{LD_LIBRARY_PATH:(process.env.LD_LIBRARY_PATH||'')+':/workspace/tools/chrome/deps/usr/lib/x86_64-linux-gnu:/workspace/tools/libs2/usr/lib/x86_64-linux-gnu:/workspace/tools/chrome/deps/lib/x86_64-linux-gnu'});
const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));
const ch=spawn(CHROME,['--headless=new','--no-sandbox','--disable-gpu','--hide-scrollbars','--window-size=1500,1000','--user-data-dir=/tmp/v48fin'+Date.now(),'--remote-debugging-port='+DBG,'about:blank'],{env,stdio:'ignore'});
let t; for(let i=0;i<150;i++){try{const r=await fetch('http://127.0.0.1:'+DBG+'/json/list'); if(r.ok){t=await r.json();break;}}catch(e){} await sleep(200);}
const ws=new WebSocket(t.find(x=>x.type==='page').webSocketDebuggerUrl);
await new Promise(r=>ws.addEventListener('open',r,{once:true}));
let id=0; const cdp=(m,p)=>new Promise((res,rej)=>{const mid=++id;const on=e=>{let j;try{j=JSON.parse(e.data)}catch(_){return} if(j.id===mid){ws.removeEventListener('message',on);j.error?rej(j.error):res(j.result)}};ws.addEventListener('message',on);ws.send(JSON.stringify({id:mid,method:m,params:p||{}}))});
await cdp('Page.enable'); await cdp('Runtime.enable');
const ev=async x=>{const r=await cdp('Runtime.evaluate',{expression:x,returnByValue:true,awaitPromise:true});return r.exceptionDetails?{err:String((r.exceptionDetails.exception&&r.exceptionDetails.exception.description)||'').slice(0,300)}:r.result.value};
const shot=async(n)=>{const c=await cdp('Page.captureScreenshot',{format:'png'});fs.writeFileSync(OUT+'/'+n+'.png',Buffer.from(c.data,'base64'));console.log('shot',n)};
await cdp('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:2,mobile:true});
await cdp('Page.navigate',{url:BASE+'/admin'}); await sleep(7000);
await ev("(function(){var i=document.querySelector('#spPin');if(i){i.value="+JSON.stringify(HH_PIN)+";i.dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('#spSubmit').click();}return 1})()");
await sleep(5000);
await ev("(function(){state.tab='estimate'; EST.view='list'; EST.draft=null; render(); return 1})()");
await sleep(1500);
await ev("(function(){var c=document.querySelector('.est-card'); if(c) c.click(); return 1})()");
await sleep(2500);
console.log('no h-scroll: '+JSON.stringify(await ev("(function(){var b=document.getElementById('estBody'); var r=document.querySelector('.est-row'); var hr=document.querySelector('.est-hrow'); return {bodyScrollW:b.scrollWidth, bodyClientW:b.clientWidth, rowW:Math.round(r.getBoundingClientRect().width), hrowW:Math.round(hr.getBoundingClientRect().width)}})()")));
// 카테고리 전체 선택 UI(라이브 데이터를 바꾸지 않도록 즉시 되돌림): 첫 공종이 3개뿐이라 위험 → 건너뛰고 소계 바만 확인
console.log('foot: '+await ev("(function(){var f=document.querySelector('[data-est-tfoot]'); return f?f.innerText.replace(/\\n/g,' '):'none'})()"));
await shot('14-mobile-est-final');
await ev("(function(){var b=document.querySelector('[data-act=est-tab][data-tab=\"doc\"]'); if(b) b.click(); return 1})()");
await sleep(1200);
console.log('doc: '+JSON.stringify(await ev("(function(){var d=document.querySelector('.est-doc'); var v=document.querySelector('.est-docview'); return {pages:d?d.querySelectorAll('.est-page').length:0, leak:(d?['원가','이익','이익률','비고'].filter(function(k){return d.innerText.indexOf(k)>=0}):[]), scrollW:v?v.scrollWidth:0, clientW:v?v.clientWidth:0}})()")));
await shot('15-mobile-est-doc-final');
await cdp('Browser.close').catch(()=>{}); ch.kill(); process.exit(0);
