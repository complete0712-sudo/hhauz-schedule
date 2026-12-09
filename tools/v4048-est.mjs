import { spawn } from 'node:child_process';
import fs from 'node:fs';
/* v40.58 — 관리자 비밀번호는 코드에 적지 않는다(공개 저장소). 실행할 때 HHAUZ_PIN 환경변수로 넣는다. */
const HH_PIN = process.env.HHAUZ_PIN || '';
if (!HH_PIN) { console.error('HHAUZ_PIN 환경변수가 필요합니다'); process.exit(1); }
const CHROME='/workspace/tools/chrome/chrome-linux64/chrome';
const DBG=9595, BASE='http://127.0.0.1:8808';
const OUT='/workspace/shots/v40.48-dev';
fs.mkdirSync(OUT,{recursive:true});
const env=Object.assign({},process.env,{LD_LIBRARY_PATH:(process.env.LD_LIBRARY_PATH||'')+':/workspace/tools/chrome/deps/usr/lib/x86_64-linux-gnu:/workspace/tools/libs2/usr/lib/x86_64-linux-gnu:/workspace/tools/chrome/deps/lib/x86_64-linux-gnu'});
const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));
const ch=spawn(CHROME,['--headless=new','--no-sandbox','--disable-gpu','--hide-scrollbars','--window-size=1500,1000','--user-data-dir=/tmp/v48est'+Date.now(),'--remote-debugging-port='+DBG,'about:blank'],{env,stdio:'ignore'});
let t; for(let i=0;i<150;i++){try{const r=await fetch('http://127.0.0.1:'+DBG+'/json/list'); if(r.ok){t=await r.json();break;}}catch(e){} await sleep(200);}
const ws=new WebSocket(t.find(x=>x.type==='page').webSocketDebuggerUrl);
await new Promise(r=>ws.addEventListener('open',r,{once:true}));
let id=0; const cdp=(m,p)=>new Promise((res,rej)=>{const mid=++id;const on=e=>{let j;try{j=JSON.parse(e.data)}catch(_){return} if(j.id===mid){ws.removeEventListener('message',on);j.error?rej(j.error):res(j.result)}};ws.addEventListener('message',on);ws.send(JSON.stringify({id:mid,method:m,params:p||{}}))});
await cdp('Page.enable'); await cdp('Runtime.enable');
const ev=async x=>{const r=await cdp('Runtime.evaluate',{expression:x,returnByValue:true,awaitPromise:true});return r.exceptionDetails?{err:String((r.exceptionDetails.exception&&r.exceptionDetails.exception.description)||r.exceptionDetails.text).slice(0,400)}:r.result.value};
const shot=async(n)=>{const c=await cdp('Page.captureScreenshot',{format:'png'});fs.writeFileSync(OUT+'/'+n+'.png',Buffer.from(c.data,'base64'));console.log('shot',n)};
const J=x=>JSON.stringify(x);

await cdp('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:2,mobile:true});
await cdp('Page.navigate',{url:BASE+'/admin'}); await sleep(6000);
await ev("(function(){var i=document.querySelector('#spPin');if(i){i.value="+JSON.stringify(HH_PIN)+";i.dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('#spSubmit').click();}return 1})()");
await sleep(4500);
await ev("(function(){window.__errs=[];window.addEventListener('error',function(e){window.__errs.push(e.message+' @'+(e.filename||'').split('/').pop()+':'+e.lineno)});return 1})()");
await ev("(function(){state.tab='estimate'; EST.view='list'; EST.draft=null; render(); return 1})()");
await sleep(1500);
await ev("(function(){var c=document.querySelector('.est-card'); if(c) c.click(); return 1})()");
await sleep(2200);
await shot('20-est-items-mobile');
console.log('grid: '+await ev("(function(){var r=document.querySelector('.est-row.on'); var c=getComputedStyle(r); var h=document.querySelector('.est-hrow'); return JSON.stringify({cols:c.gridTemplateColumns, hcols:h?getComputedStyle(h).gridTemplateColumns:null, scrollW:document.querySelector('.est-body').scrollWidth, clientW:document.querySelector('.est-body').clientWidth})})()"));
const snap=async(tag)=>{ const v = await ev("(function(){var r=document.querySelector('.est-row.on'); var inp=r.querySelector('[data-est-f=qty]'); var amt=r.querySelector('[data-est-amt]'); var ta=document.querySelector('.est-trade.open .est-ta'); var tf=document.querySelector('.est-trade.open [data-est-tfoot]'); var sum=document.getElementById('estSum'); var bb=document.getElementById('estBbar'); return JSON.stringify({qty:inp&&inp.value, amt:amt&&amt.textContent, head:ta&&ta.textContent, foot:tf&&tf.innerText.replace(/\\n/g,' '), supply:(sum&&sum.querySelector('.hr b')||{}).textContent, total:(sum&&sum.querySelector('.hr.total b')||{}).textContent, bb:(bb||{}).innerText?bb.innerText.replace(/\\n/g,' ').slice(0,90):''})})()"); console.log(tag+': '+(typeof v==='string'?v:JSON.stringify(v))); };
await snap('before');
// + 두 번
await ev("(function(){var r=document.querySelector('.est-row.on'); var b=r.querySelector('[data-act=est-step][data-step=\"1\"]'); b.click(); b.click(); b.click(); return 1})()");
await sleep(150);
await snap('plus x3');
await shot('21-est-plus');
// - 한 번
await ev("(function(){var r=document.querySelector('.est-row.on'); r.querySelector('[data-act=est-step][data-step=\"-1\"]').click(); return 1})()");
await sleep(150);
await snap('minus x1');
// 직접 입력
await ev("(function(){var r=document.querySelector('.est-row.on'); var i=r.querySelector('[data-est-f=qty]'); i.focus(); i.value='31'; i.dispatchEvent(new Event('input',{bubbles:true})); return 1})()");
await sleep(200);
await snap('type 31');
await shot('22-est-type');
// 저장·폴링 후에도 값 유지?
await sleep(3000);
await snap('after save/poll');
// 두 번째 줄 체크(수량 0 이던 줄) — 체크 상태 확인
console.log('row2: '+await ev("(function(){var rs=document.querySelectorAll('.est-row.on'); if(rs.length<2) return 'one-row'; var r=rs[1]; var i=r.querySelector('[data-est-f=qty]'); return JSON.stringify({qty:i&&i.value, amt:(r.querySelector('[data-est-amt]')||{}).textContent})})()"));
// 카테고리 전체 선택
console.log('allsel before: '+await ev("(function(){return document.querySelectorAll('.est-trade.open .est-row').length+' rows'})()"));
await ev("(function(){var b=document.querySelector('.est-trade.open .est-ckall'); b.click(); return 1})()");
await sleep(1200);
console.log('allsel after: '+await ev("(function(){var tr=document.querySelector('.est-trade.open'); return JSON.stringify({rows:tr.querySelectorAll('.est-row').length, on:tr.querySelectorAll('.est-row.on').length, foot:tr.querySelector('[data-est-tfoot]').innerText.replace(/\\n/g,' '), head:tr.querySelector('.est-ta').textContent, sum:document.getElementById('estSum').innerText.replace(/\\n/g,' | ').slice(0,120)})})()"));
await shot('23-est-allsel');
// 전체 해제
await ev("(function(){document.querySelector('.est-trade.open .est-ckall').click(); return 1})()");
await sleep(1200);
console.log('allsel off: '+await ev("(function(){var tr=document.querySelector('.est-trade.open'); return JSON.stringify({on:tr.querySelectorAll('.est-row.on').length, foot:tr.querySelector('[data-est-tfoot]').innerText.replace(/\\n/g,' ')})})()"));
// 고객용 문서 — 원가/이익 노출 확인
await ev("(function(){document.querySelector('[data-act=est-tab][data-tab=doc]').click(); return 1})()");
await sleep(900);
console.log('doc leak: '+await ev("(function(){var d=document.querySelector('.est-doc'); if(!d) return 'no-doc'; var t=d.innerText; return JSON.stringify({won:['원가','이익','이익률','마진','비고'].filter(function(k){return t.indexOf(k)>=0}), sample:t.replace(/\\n/g,' ').slice(0,160)})})()"));
await shot('24-est-doc-mobile');
// PC
await cdp('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
await sleep(1200);
await ev("(function(){EST.tab='items'; EST.force=true; render(); return 1})()");
await sleep(1500);
await shot('25-est-items-pc');
console.log('pc grid: '+await ev("(function(){var r=document.querySelector('.est-row.on'); var b=document.querySelector('.est-body'); return JSON.stringify({cols:getComputedStyle(r).gridTemplateColumns, scrollW:b.scrollWidth, clientW:b.clientWidth})})()"));
// PC 홈
await cdp('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
await ev("(function(){state.tab='home'; render(); window.scrollTo(0,0); return 1})()");
await sleep(1800);
await shot('26-pc-home');
console.log('pc home: '+await ev("(function(){var d=document.querySelector('.pcdash'); var s=document.querySelector('.pcd-shorts'); var hm=document.querySelector('.pcdash + .hm2'); return JSON.stringify({pcdash:!!d, shortsH:s?Math.round(s.getBoundingClientRect().height):0, hm2Visible:hm?getComputedStyle(hm).display:'none', cats:document.querySelectorAll('.pcd-cats .hm2-cat').length, docH:document.documentElement.scrollHeight})})()"));
console.log('js errors: '+await ev("(window.__errs||[]).join(' | ')"));
await cdp('Browser.close').catch(()=>{}); ch.kill(); process.exit(0);
