import { spawn } from 'node:child_process';
import fs from 'node:fs';
/* v40.58 — 관리자 비밀번호는 코드에 적지 않는다(공개 저장소). 실행할 때 HHAUZ_PIN 환경변수로 넣는다. */
const HH_PIN = process.env.HHAUZ_PIN || '';
if (!HH_PIN) { console.error('HHAUZ_PIN 환경변수가 필요합니다'); process.exit(1); }
/* 실제 사이트(운영 데이터)를 건드리는 스크립트 — HHAUZ_LIVE=1 일 때만 돈다. */
if (process.env.HHAUZ_LIVE !== '1') { console.error('실제 사이트용입니다. HHAUZ_LIVE=1 을 함께 주어야 실행됩니다.'); process.exit(1); }
const CHROME = '/workspace/tools/chrome/chrome-linux64/chrome';
const DBG = 9553;
const BASE = process.argv[2] || 'https://hhauz-schedule.vercel.app';
const OUT = process.argv[3] || '/workspace/shots/v40.44-live';
fs.mkdirSync(OUT, { recursive: true });
const env = Object.assign({}, process.env, { LD_LIBRARY_PATH: (process.env.LD_LIBRARY_PATH || '') + ':/workspace/tools/chrome/deps/usr/lib/x86_64-linux-gnu:/workspace/tools/libs2/usr/lib/x86_64-linux-gnu:/workspace/tools/chrome/deps/lib/x86_64-linux-gnu' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ch = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--window-size=1500,1000', '--user-data-dir=/tmp/vx' + Date.now(), '--remote-debugging-port=' + DBG, 'about:blank'], { env, stdio: 'ignore' });
let t;
for (let i = 0; i < 120; i++) { try { const r = await fetch('http://127.0.0.1:' + DBG + '/json/list'); if (r.ok) { t = await r.json(); break; } } catch (e) {} await sleep(200); }
const ws = new WebSocket(t.find((x) => x.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let id = 0;
const cdp = (m, p) => new Promise((res, rej) => { const mid = ++id; const on = (e) => { let j; try { j = JSON.parse(e.data); } catch (_) { return; } if (j.id === mid) { ws.removeEventListener('message', on); j.error ? rej(j.error) : res(j.result); } }; ws.addEventListener('message', on); ws.send(JSON.stringify({ id: mid, method: m, params: p || {} })); });
await cdp('Page.enable'); await cdp('Runtime.enable');
const ev = async (x) => { const r = await cdp('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); return r.exceptionDetails ? { err: String((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text).slice(0, 200) } : r.result.value; };
const shot = async (n) => { const c = await cdp('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(OUT + '/' + n + '.png', Buffer.from(c.data, 'base64')); console.log('shot', n); };
await cdp('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
await cdp('Page.navigate', { url: BASE + '/admin' }); await sleep(5000);
await ev("(function(){var i=document.querySelector('input[type=password], #spPin');if(i){i.value="+JSON.stringify(HH_PIN)+";i.dispatchEvent(new Event('input',{bubbles:true}))}var b=document.querySelector('[data-act=sp-pin-ok], #spGo, button[type=submit]');if(b)b.click();return 1})()");
await sleep(2500);
await ev("(function(){var s=(state.sites||[])[0];if(s)selectSite(s.id);state.tab='finish';render();window.scrollTo(0,0);return 1})()");
await sleep(2000);
// 카드형으로 전환
await ev("(function(){var b=document.querySelector('.pcft-view button[data-act=pc-fin-table]'); if(b) b.click(); return document.querySelectorAll('.fxp-grid').length})()");
await sleep(1500); await shot('51-finish-cards-1440');
// 다시 표형
await ev("(function(){var b=document.querySelectorAll('.pcft-view button[data-act=pc-fin-table]')[0]; if(b) b.click(); return 1})()");
await sleep(1200);
// 도움말 창
await ev("(function(){var b=document.querySelector('.pch-acts [data-act=pc-help]'); if(b) b.click(); return 1})()");
await sleep(900); await shot('52-help-1440');
await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
await sleep(500);
// 통합 검색
await ev("(function(){var b=document.querySelector('.pch-search'); if(b) b.click(); return 1})()");
await sleep(700); await ev("(function(){var i=document.getElementById('pcSearchInput'); if(i){i.value='타일'; i.dispatchEvent(new Event('input',{bubbles:true}))} return 1})()");
await sleep(900); await shot('53-search-1440');
console.log('done', await ev("JSON.stringify({help:document.getElementById('pcHelpOverlay')?document.getElementById('pcHelpOverlay').hidden:null, search:document.getElementById('pcSearchOverlay')?document.getElementById('pcSearchOverlay').hidden:null})"));
await cdp('Browser.close').catch(() => {}); ch.kill(); process.exit(0);
