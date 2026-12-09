import { spawn } from 'node:child_process';
import fs from 'node:fs';
/* v40.49 — 관리자 비밀번호는 코드에 적지 않는다(공개 저장소). 실행할 때 HHAUZ_PIN 환경변수로 넣는다. */
const HH_PIN = process.env.HHAUZ_PIN || '';
if (!HH_PIN) { console.error('HHAUZ_PIN 환경변수가 필요합니다'); process.exit(1); }
/* 실제 사이트(운영 데이터)를 건드리는 스크립트 — HHAUZ_LIVE=1 일 때만 돈다. */
if (process.env.HHAUZ_LIVE !== '1') { console.error('실제 사이트용입니다. HHAUZ_LIVE=1 을 함께 주어야 실행됩니다.'); process.exit(1); }
const CHROME = '/workspace/tools/chrome/chrome-linux64/chrome';
const DBG = 9585, BASE = 'https://hhauz-schedule.vercel.app';
const OUT = '/workspace/shots/v40.47-live';
fs.mkdirSync(OUT, { recursive: true });
const env = Object.assign({}, process.env, { LD_LIBRARY_PATH: (process.env.LD_LIBRARY_PATH || '') + ':/workspace/tools/chrome/deps/usr/lib/x86_64-linux-gnu:/workspace/tools/libs2/usr/lib/x86_64-linux-gnu:/workspace/tools/chrome/deps/lib/x86_64-linux-gnu' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ch = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--window-size=1500,1000', '--user-data-dir=/tmp/v47live' + Date.now(), '--remote-debugging-port=' + DBG, 'about:blank'], { env, stdio: 'ignore' });
let t;
for (let i = 0; i < 120; i++) { try { const r = await fetch('http://127.0.0.1:' + DBG + '/json/list'); if (r.ok) { t = await r.json(); break; } } catch (e) {} await sleep(200); }
const ws = new WebSocket(t.find((x) => x.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let id = 0;
const cdp = (m, p) => new Promise((res, rej) => { const mid = ++id; const on = (e) => { let j; try { j = JSON.parse(e.data); } catch (_) { return; } if (j.id === mid) { ws.removeEventListener('message', on); j.error ? rej(j.error) : res(j.result); } }; ws.addEventListener('message', on); ws.send(JSON.stringify({ id: mid, method: m, params: p || {} })); });
await cdp('Page.enable'); await cdp('Runtime.enable');
const ev = async (x) => { const r = await cdp('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); return r.exceptionDetails ? { err: String((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text).slice(0, 300) } : r.result.value; };
const shot = async (n) => { const c = await cdp('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(OUT + '/' + n + '.png', Buffer.from(c.data, 'base64')); console.log('shot', n); };
const log = (x) => console.log(typeof x === 'string' ? x : JSON.stringify(x));

await cdp('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
await cdp('Page.navigate', { url: BASE + '/admin' });
await sleep(5000);
log('login: ' + await ev("(function(){var i=document.querySelector('#spPin');if(!i) return 'already'; i.value="+JSON.stringify(HH_PIN)+"; i.dispatchEvent(new Event('input',{bubbles:true})); var b=document.querySelector('#spSubmit'); if(b) b.click(); return 'submitted'})()"));
await sleep(4500);
await ev("(function(){window.__errs=[];window.addEventListener('error',function(e){window.__errs.push(e.message)});return 1})()");
log('state: ' + await ev("(function(){return JSON.stringify({canEdit:state.canEdit, sites:(state.sites||[]).length, estimates:(state.estimates||[]).length, ver:(document.querySelector('script[src*=app-estimate]')||{}).src})})()"));
await ev("(function(){state.tab='estimate'; render(); return 1})()");
await sleep(2200);
await shot('01-est-list-1440');
log('db: ' + await ev("(function(){return JSON.stringify({v:EST.db&&EST.db.version, items:(EST.db&&EST.db.items||[]).length})})()"));
log('list: ' + await ev("(function(){return JSON.stringify({cards:document.querySelectorAll('.est-card').length, empty:!!document.querySelector('.est-empty')})})()"));
const first = await ev("(function(){var c=document.querySelector('.est-card'); if(!c) return ''; c.click(); return c.getAttribute('data-id')})()");
if (first){ await sleep(2000); await shot('02-est-editor-1440');
  log('hero: ' + await ev("(function(){var h=document.querySelector('.est-hero'); return h?h.innerText.replace(/\\n/g,' / ').slice(0,160):'NONE'})()"));
  log('tabs: ' + await ev("(function(){return [].map.call(document.querySelectorAll('.est-tab'),function(b){return b.innerText.replace(/\\n/g,' ')}).join(' | ')})()"));
  log('row: ' + await ev("(function(){var r=document.querySelector('.est-row'); return r?r.innerText.replace(/\\n/g,' · ').slice(0,80):'none'})()"));
  await ev("(function(){var b=document.querySelector('[data-act=est-filter]'); if(b) b.click(); return 1})()");
  await sleep(500); await shot('03-est-items-1440');
}
// 계약관리 > 추가견적 (읽기만)
log('site: ' + await ev("(function(){var s=(state.sites||[])[0]; if(!s) return 'nosites'; state.currentId=s.id; state.tab='site'; state.subTab='changes'; render(); return s.name+' / changes:'+((s.changes||[]).length)})()"));
await sleep(1800);
await shot('04-cg-main-1440');
log('cg: ' + await ev("(function(){var h=document.querySelector('.cg-hero'); return h?h.innerText.replace(/\\n/g,' / ').slice(0,180):'NONE'})()"));
log('cg rows: ' + await ev("(function(){return document.querySelectorAll('.cg-row').length+' rows / chips '+[].map.call(document.querySelectorAll('.cg-chip'),function(b){return b.innerText.replace(/\\n/g,'')}).join(',')})()"));
// 모바일
await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
await sleep(900);
await ev("(function(){window.scrollTo(0,0); render(); return 1})()");
await sleep(800);
await shot('05-cg-main-390');
await ev("(function(){state.tab='estimate'; render(); return 1})()");
await sleep(1500);
if (first){ await ev("(function(){estOpenEditor('" + first + "'); return 1})()"); await sleep(1500); }
await shot('06-est-editor-390');
console.log('js errors: ' + await ev("(function(){return (window.__errs||[]).join(' | ')})()"));
await cdp('Browser.close').catch(() => {}); ch.kill(); process.exit(0);
