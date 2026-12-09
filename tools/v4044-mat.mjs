// v40.44 — 자재 라이브러리 화면 실측용 (로컬)
import { spawn } from 'node:child_process';
import fs from 'node:fs';
/* v40.49 — 관리자 비밀번호는 코드에 적지 않는다(공개 저장소). 실행할 때 HHAUZ_PIN 환경변수로 넣는다. */
const HH_PIN = process.env.HHAUZ_PIN || '';
if (!HH_PIN) { console.error('HHAUZ_PIN 환경변수가 필요합니다'); process.exit(1); }
const CHROME = '/workspace/tools/chrome/chrome-linux64/chrome';
const DBG = 9531;
const BASE = process.argv[2] || 'http://127.0.0.1:8899';
const OUT = process.argv[3] || '/workspace/shots/v40.44-local';
fs.mkdirSync(OUT, { recursive: true });
const env = Object.assign({}, process.env, { LD_LIBRARY_PATH: (process.env.LD_LIBRARY_PATH || '') + ':/workspace/tools/chrome/deps/usr/lib/x86_64-linux-gnu:/workspace/tools/libs2/usr/lib/x86_64-linux-gnu:/workspace/tools/chrome/deps/lib/x86_64-linux-gnu' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const chrome = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--user-data-dir=/tmp/cdp-mat' + Date.now(), '--remote-debugging-port=' + DBG, '--window-size=1500,1000', 'about:blank'], { env, stdio: 'ignore' });
async function targets(){ for (let i=0;i<200;i++){ try{ const r=await fetch('http://127.0.0.1:'+DBG+'/json/list'); if(r.ok) return await r.json(); }catch(e){} await sleep(250);} throw new Error('no devtools'); }
let id=0; const cdp=(ws,method,params)=>new Promise((res,rej)=>{ const mid=++id; const on=(ev)=>{ let m; try{m=JSON.parse(ev.data);}catch(e){return;} if(m.id===mid){ ws.removeEventListener('message',on); m.error?rej(new Error(JSON.stringify(m.error))):res(m.result);} }; ws.addEventListener('message',on); ws.send(JSON.stringify({id:mid,method,params:params||{}})); });
const page=(await targets()).find(t=>t.type==='page'); const ws=new WebSocket(page.webSocketDebuggerUrl); await new Promise(r=>ws.addEventListener('open',r,{once:true}));
const evalJs=async(e)=>{ const r=await cdp(ws,'Runtime.evaluate',{expression:e,awaitPromise:true,returnByValue:true}); if(r.exceptionDetails) return {__err:(r.exceptionDetails.exception&&r.exceptionDetails.exception.description)||r.exceptionDetails.text}; return r.result.value; };
await cdp(ws,'Page.enable'); await cdp(ws,'Runtime.enable');
const metrics=(w,h,mob)=>cdp(ws,'Emulation.setDeviceMetricsOverride',{width:w,height:h,deviceScaleFactor:mob?2:1,mobile:!!mob});
const shot=async(n)=>{ const c=await cdp(ws,'Page.captureScreenshot',{format:'png'}); fs.writeFileSync(OUT+'/'+n+'.png',Buffer.from(c.data,'base64')); console.log('shot '+n); };
await metrics(1440,900,false);
await cdp(ws,'Page.navigate',{url:BASE+'/admin'}); await sleep(5000);
await evalJs(`(function(){ var i=document.querySelector('input[type="password"], #spPin'); if(i){ i.value=${JSON.stringify(HH_PIN)}; i.dispatchEvent(new Event('input',{bubbles:true})); } var b=document.querySelector('[data-act="sp-pin-ok"], #spGo, button[type="submit"]'); if(b) b.click(); return 'ok'; })()`);
await sleep(3000);
await evalJs(`(async function(){ try{ await loadMaterials(); }catch(e){} var s=(state.sites||[])[0]; if(s) selectSite(s.id); state.tab='materials'; render(); window.scrollTo(0,0); return (matAll()||[]).length; })()`);
await sleep(2500); await shot('30c-materials-1440');
const info = await evalJs(`JSON.stringify({wide:(typeof mat4IsWide==='function'?mat4IsWide():null), nav:!!document.querySelector('.m4-nav'), panel:!!document.querySelector('.m4-panel'), rows:(document.querySelectorAll('.m4-listbox .m4-card, .m4-listbox .mp-card, .m4-listbox .mat-card').length)})`);
console.log('mat', info);
// picker
await evalJs(`(function(){ var s=(state.sites||[])[0]; try{ selectSite(s.id); }catch(e){} state.tab='finish'; state.finSpace='living'; render(); return 'ok'; })()`);
await sleep(1500);
await evalJs(`(function(){ var m=(typeof matAll==='function'?matAll():[])[0]; openMatPicker({mode:'slot', space:'living', item:(slotsOf(proposalOf(currentSite()),spacesOf(proposalOf(currentSite()))[0])[0]||['a'])[0]}); return 'ok'; })()`);
await sleep(2200); await shot('31c-matpicker-1440');
await metrics(390,844,true); await sleep(800); await shot('32c-matpicker-390');
await cdp(ws,'Browser.close').catch(()=>{}); chrome.kill(); process.exit(0);
