/* v40.48 — 홈 카테고리/타일 드래그(롱프레스) 검증 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
/* v40.58 — 관리자 비밀번호는 코드에 적지 않는다(공개 저장소). 실행할 때 HHAUZ_PIN 환경변수로 넣는다. */
const HH_PIN = process.env.HHAUZ_PIN || '';
if (!HH_PIN) { console.error('HHAUZ_PIN 환경변수가 필요합니다'); process.exit(1); }
const CHROME='/workspace/tools/chrome/chrome-linux64/chrome';
const DBG=9599, BASE='http://127.0.0.1:8808';
const OUT='/workspace/shots/v40.48-dev';
const env=Object.assign({},process.env,{LD_LIBRARY_PATH:(process.env.LD_LIBRARY_PATH||'')+':/workspace/tools/chrome/deps/usr/lib/x86_64-linux-gnu:/workspace/tools/libs2/usr/lib/x86_64-linux-gnu:/workspace/tools/chrome/deps/lib/x86_64-linux-gnu'});
const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));
const ch=spawn(CHROME,['--headless=new','--no-sandbox','--disable-gpu','--hide-scrollbars','--window-size=1500,1000','--user-data-dir=/tmp/v48drag'+Date.now(),'--remote-debugging-port='+DBG,'about:blank'],{env,stdio:'ignore'});
let t; for(let i=0;i<150;i++){try{const r=await fetch('http://127.0.0.1:'+DBG+'/json/list'); if(r.ok){t=await r.json();break;}}catch(e){} await sleep(200);}
const ws=new WebSocket(t.find(x=>x.type==='page').webSocketDebuggerUrl);
await new Promise(r=>ws.addEventListener('open',r,{once:true}));
let id=0; const cdp=(m,p)=>new Promise((res,rej)=>{const mid=++id;const on=e=>{let j;try{j=JSON.parse(e.data)}catch(_){return} if(j.id===mid){ws.removeEventListener('message',on);j.error?rej(j.error):res(j.result)}};ws.addEventListener('message',on);ws.send(JSON.stringify({id:mid,method:m,params:p||{}}))});
await cdp('Page.enable'); await cdp('Runtime.enable');
const ev=async x=>{const r=await cdp('Runtime.evaluate',{expression:x,returnByValue:true,awaitPromise:true});return r.exceptionDetails?{err:String((r.exceptionDetails.exception&&r.exceptionDetails.exception.description)||'').slice(0,300)}:r.result.value};
const shot=async(n)=>{const c=await cdp('Page.captureScreenshot',{format:'png'});fs.writeFileSync(OUT+'/'+n+'.png',Buffer.from(c.data,'base64'));console.log('shot',n)};
async function touch(type,x,y){ await cdp('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x,y,id:1}], modifiers:0}); }
async function longDrag(x0,y0,x1,y1,steps=8){
  await touch('touchStart',x0,y0); await sleep(420);
  for(let i=1;i<=steps;i++){ await touch('touchMove',x0+(x1-x0)*i/steps, y0+(y1-y0)*i/steps); await sleep(40); }
  await sleep(120); await touch('touchEnd',x1,y1); await sleep(600);
}
await cdp('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:2,mobile:true});
await cdp('Page.navigate',{url:BASE+'/admin'}); await sleep(6500);
await ev("(function(){var i=document.querySelector('#spPin');if(i){i.value="+JSON.stringify(HH_PIN)+";i.dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('#spSubmit').click();}return 1})()");
await sleep(4500);
await ev("(function(){window.__errs=[];window.addEventListener('error',function(e){window.__errs.push(e.message)});return 1})()");
const order=()=>ev("(function(){return [].map.call(document.querySelectorAll('.hm2-cats .hm2-cat'),function(c){return c.getAttribute('data-cat-id')}).join(',')})()");
console.log('order0: '+await order());
// 카테고리 1번 머리를 잡고 3번째 카테고리 자리로 끌기
const box=await ev("(function(){var cs=document.querySelectorAll('.hm2-cats .hm2-cat');var a=cs[0].querySelector('.hm2-cat-h').getBoundingClientRect();var b=cs[2].getBoundingClientRect();return JSON.stringify({x0:Math.round(a.left+60),y0:Math.round(a.top+a.height/2),y1:Math.round(b.top+b.height-10)})})()");
console.log('box: '+box);
const b0=JSON.parse(box);
await longDrag(b0.x0,b0.y0,b0.x0,b0.y1);
console.log('order1: '+await order());
await shot('31-after-cat-drag');
// 타일을 다른 카테고리로 끌기: 1번 카테고리의 첫 타일 → 마지막 카테고리 그릇
const tb=await ev("(function(){var cs=document.querySelectorAll('.hm2-cats .hm2-cat');var t0=cs[0].querySelector('.hm2-tile').getBoundingClientRect();var g=cs[cs.length-1].querySelector('.hm2-tiles').getBoundingClientRect();return JSON.stringify({label:cs[0].querySelector('.hm2-tile').getAttribute('data-tile'),x0:Math.round(t0.left+t0.width/2),y0:Math.round(t0.top+t0.height/2),x1:Math.round(g.left+g.width/2),y1:Math.round(g.top+g.height/2)})})()");
console.log('tile: '+tb);
const b1=JSON.parse(tb);
await longDrag(b1.x0,b1.y0,b1.x1,b1.y1,10);
console.log('cats after tile drag: '+await ev("(function(){return [].map.call(document.querySelectorAll('.hm2-cats .hm2-cat'),function(c){return c.getAttribute('data-cat-id')+'['+[].map.call(c.querySelectorAll('.hm2-tile'),function(t){return t.getAttribute('data-tile')}).join('/')+']'}).join(' | ')})()"));
await shot('32-after-tile-drag');
await sleep(1200);
console.log('saved: '+(fs.existsSync('/tmp/v4048-layout.json')?fs.readFileSync('/tmp/v4048-layout.json','utf8').slice(0,500):'none'));
console.log('js errors: '+await ev("(window.__errs||[]).join(' | ')"));
await cdp('Browser.close').catch(()=>{}); ch.kill(); process.exit(0);
