import { spawn } from 'node:child_process';
import fs from 'node:fs';
/* v40.49 — 관리자 비밀번호는 코드에 적지 않는다(공개 저장소). 실행할 때 HHAUZ_PIN 환경변수로 넣는다. */
const HH_PIN = process.env.HHAUZ_PIN || '';
if (!HH_PIN) { console.error('HHAUZ_PIN 환경변수가 필요합니다'); process.exit(1); }
const CHROME='/workspace/tools/chrome/chrome-linux64/chrome';
const DBG=9607, BASE='http://127.0.0.1:8808';
const env=Object.assign({},process.env,{LD_LIBRARY_PATH:(process.env.LD_LIBRARY_PATH||'')+':/workspace/tools/chrome/deps/usr/lib/x86_64-linux-gnu:/workspace/tools/libs2/usr/lib/x86_64-linux-gnu:/workspace/tools/chrome/deps/lib/x86_64-linux-gnu'});
const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));
const ch=spawn(CHROME,['--headless=new','--no-sandbox','--disable-gpu','--hide-scrollbars','--window-size=1500,1000','--user-data-dir=/tmp/v48pcd'+Date.now(),'--remote-debugging-port='+DBG,'about:blank'],{env,stdio:'ignore'});
let t; for(let i=0;i<150;i++){try{const r=await fetch('http://127.0.0.1:'+DBG+'/json/list'); if(r.ok){t=await r.json();break;}}catch(e){} await sleep(200);}
const ws=new WebSocket(t.find(x=>x.type==='page').webSocketDebuggerUrl);
await new Promise(r=>ws.addEventListener('open',r,{once:true}));
let id=0; const cdp=(m,p)=>new Promise((res,rej)=>{const mid=++id;const on=e=>{let j;try{j=JSON.parse(e.data)}catch(_){return} if(j.id===mid){ws.removeEventListener('message',on);j.error?rej(j.error):res(j.result)}};ws.addEventListener('message',on);ws.send(JSON.stringify({id:mid,method:m,params:p||{}}))});
await cdp('Page.enable'); await cdp('Runtime.enable');
const ev=async x=>{const r=await cdp('Runtime.evaluate',{expression:x,returnByValue:true,awaitPromise:true});return r.exceptionDetails?{err:String((r.exceptionDetails.exception&&r.exceptionDetails.exception.description)||'').slice(0,200)}:r.result.value};
const mouse=async(type,x,y)=>cdp('Input.dispatchMouseEvent',{type,x,y,button:'left',buttons:type==='mouseReleased'?0:1,clickCount:1});
await cdp('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
await cdp('Page.navigate',{url:BASE+'/admin'}); await sleep(6500);
await ev("(function(){var i=document.querySelector('#spPin');if(i){i.value="+JSON.stringify(HH_PIN)+";i.dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('#spSubmit').click();}return 1})()");
await sleep(5000);
await ev("(function(){state.tab='home'; render(); window.scrollTo(0,0); return 1})()");
await sleep(1200);
const order=()=>ev("(function(){return [].map.call(document.querySelectorAll('.pcd-cats .hm2-cat'),function(c){return c.getAttribute('data-cat-id')}).join(',')})()");
console.log('order0: '+await order());
const b=JSON.parse(await ev("(function(){var cs=document.querySelectorAll('.pcd-cats .hm2-cat');var a=cs[0].querySelector('.hm2-cat-h').getBoundingClientRect();var b=cs[1].getBoundingClientRect();return JSON.stringify({x0:Math.round(a.left+50),y0:Math.round(a.top+a.height/2),x1:Math.round(b.left+50),y1:Math.round(b.top+b.height+20)})})()"));
await mouse('mouseMoved',b.x0,b.y0); await mouse('mousePressed',b.x0,b.y0);
await sleep(430);
for(let i=1;i<=8;i++){ await mouse('mouseMoved', b.x0+(b.x1-b.x0)*i/8, b.y0+(b.y1-b.y0)*i/8); await sleep(45); }
await sleep(150); await mouse('mouseReleased',b.x1,b.y1); await sleep(800);
console.log('order1: '+await order());
// 타일 하나를 다른 카테고리로 (PC 마우스)
const t2=JSON.parse(await ev("(function(){var cs=document.querySelectorAll('.pcd-cats .hm2-cat');var t0=cs[0].querySelector('.hm2-tile').getBoundingClientRect();var g=cs[2].querySelector('.hm2-tiles').getBoundingClientRect();return JSON.stringify({x0:Math.round(t0.left+t0.width/2),y0:Math.round(t0.top+t0.height/2),x1:Math.round(g.left+g.width/2),y1:Math.round(g.top+g.height/2)})})()"));
await mouse('mouseMoved',t2.x0,t2.y0); await mouse('mousePressed',t2.x0,t2.y0);
await sleep(430);
for(let i=1;i<=10;i++){ await mouse('mouseMoved', t2.x0+(t2.x1-t2.x0)*i/10, t2.y0+(t2.y1-t2.y0)*i/10); await sleep(45); }
await sleep(150); await mouse('mouseReleased',t2.x1,t2.y1); await sleep(900);
console.log('layout: '+await ev("(function(){return [].map.call(document.querySelectorAll('.pcd-cats .hm2-cat'),function(c){return c.getAttribute('data-cat-id')+'['+[].map.call(c.querySelectorAll('.hm2-tile'),function(x){return x.getAttribute('data-tile')}).join('/')+']'}).join(' | ')})()"));
await cdp('Browser.close').catch(()=>{}); ch.kill(); process.exit(0);
