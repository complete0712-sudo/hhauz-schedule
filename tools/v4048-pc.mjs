import { spawn } from 'node:child_process';
import fs from 'node:fs';
/* v40.49 — 관리자 비밀번호는 코드에 적지 않는다(공개 저장소). 실행할 때 HHAUZ_PIN 환경변수로 넣는다. */
const HH_PIN = process.env.HHAUZ_PIN || '';
if (!HH_PIN) { console.error('HHAUZ_PIN 환경변수가 필요합니다'); process.exit(1); }
const CHROME='/workspace/tools/chrome/chrome-linux64/chrome';
const DBG=9601, BASE='http://127.0.0.1:8808';
const OUT='/workspace/shots/v40.48-dev';
const env=Object.assign({},process.env,{LD_LIBRARY_PATH:(process.env.LD_LIBRARY_PATH||'')+':/workspace/tools/chrome/deps/usr/lib/x86_64-linux-gnu:/workspace/tools/libs2/usr/lib/x86_64-linux-gnu:/workspace/tools/chrome/deps/lib/x86_64-linux-gnu'});
const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));
const ch=spawn(CHROME,['--headless=new','--no-sandbox','--disable-gpu','--hide-scrollbars','--window-size=1500,1000','--user-data-dir=/tmp/v48pc'+Date.now(),'--remote-debugging-port='+DBG,'about:blank'],{env,stdio:'ignore'});
let t; for(let i=0;i<150;i++){try{const r=await fetch('http://127.0.0.1:'+DBG+'/json/list'); if(r.ok){t=await r.json();break;}}catch(e){} await sleep(200);}
const ws=new WebSocket(t.find(x=>x.type==='page').webSocketDebuggerUrl);
await new Promise(r=>ws.addEventListener('open',r,{once:true}));
let id=0; const cdp=(m,p)=>new Promise((res,rej)=>{const mid=++id;const on=e=>{let j;try{j=JSON.parse(e.data)}catch(_){return} if(j.id===mid){ws.removeEventListener('message',on);j.error?rej(j.error):res(j.result)}};ws.addEventListener('message',on);ws.send(JSON.stringify({id:mid,method:m,params:p||{}}))});
await cdp('Page.enable'); await cdp('Runtime.enable');
const ev=async x=>{const r=await cdp('Runtime.evaluate',{expression:x,returnByValue:true,awaitPromise:true});return r.exceptionDetails?{err:String((r.exceptionDetails.exception&&r.exceptionDetails.exception.description)||'').slice(0,300)}:r.result.value};
const shot=async(n)=>{const c=await cdp('Page.captureScreenshot',{format:'png'});fs.writeFileSync(OUT+'/'+n+'.png',Buffer.from(c.data,'base64'));console.log('shot',n)};
await cdp('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
await cdp('Page.navigate',{url:BASE+'/admin'}); await sleep(6500);
await ev("(function(){var i=document.querySelector('#spPin');if(i){i.value="+JSON.stringify(HH_PIN)+";i.dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('#spSubmit').click();}return 1})()");
await sleep(5000);
await ev("(function(){state.tab='home'; render(); window.scrollTo(0,0); return 1})()");
await sleep(1500);
await shot('40-pc-home');
console.log('pc home: '+JSON.stringify(await ev("(function(){var s=document.querySelector('.pcd-shorts');var r=s.getBoundingClientRect();return {h:Math.round(r.height),cats:document.querySelectorAll('.pcd-cats .hm2-cat').length,tiles:document.querySelectorAll('.pcd-cats .hm2-tile').length,edit:document.querySelectorAll('.pcd-cats .hm2-cedit').length,docH:document.documentElement.scrollHeight}})()")));
// 편집 시트
await ev("(function(){document.querySelector('.pcd-cats .hm2-cedit').click(); return 1})()");
await sleep(700);
await shot('41-pc-sheet');
console.log('sheet: '+JSON.stringify(await ev("(function(){var ov=document.getElementById('homeCatOverlay');var sh=ov.querySelector('.sheet');var r=sh.getBoundingClientRect();var c=getComputedStyle(sh);var b=ov.querySelector('.hc-body');var br=b?b.getBoundingClientRect():null;return {open:!ov.hidden,w:Math.round(r.width),h:Math.round(r.height),top:Math.round(r.top),bot:Math.round(r.bottom),radius:c.borderRadius,ovf:c.overflow,ovfY:c.overflowY,maxH:c.maxHeight, bodyBot:br?Math.round(br.bottom):null, bodyH:br?Math.round(br.height):null}})()")));
// 제목 인라인 수정 (PC)
await ev("(function(){var b=document.querySelector('#homeCatOverlay [data-act=hc-close]'); if(b) b.click(); return 1})()");
await sleep(400);
await ev("(function(){var el=document.querySelector('.pcd-cats .hm2-ct'); el.click(); return 1})()");
await sleep(400);
await shot('42-pc-rename');
console.log('rename input: '+JSON.stringify(await ev("(function(){var i=document.querySelector('.pcd-cats .hm2-renin');return {has:!!i,val:i&&i.value}})()")));
await ev("(function(){var i=document.querySelector('.pcd-cats .hm2-renin'); if(i){ i.value='현장 진행'; i.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true})); } return 1})()");
await sleep(900);
console.log('after rename: '+JSON.stringify(await ev("(function(){return {home:[].map.call(document.querySelectorAll('.pcd-cats .hm2-ct'),function(e){return e.textContent}).slice(0,3), state:(state.homeLayout&&state.homeLayout.cats[0].title)}})()")));
await shot('43-pc-after-rename');
await cdp('Browser.close').catch(()=>{}); ch.kill(); process.exit(0);
