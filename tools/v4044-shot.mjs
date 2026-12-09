// v40.44 — 로컬 실측·스크린샷 도구 (CDP).  실행: node tools/v4044-shot.mjs [url] [outdir]
import { spawn } from 'node:child_process';
import fs from 'node:fs';
/* v40.49 — 관리자 비밀번호는 코드에 적지 않는다(공개 저장소). 실행할 때 HHAUZ_PIN 환경변수로 넣는다. */
const HH_PIN = process.env.HHAUZ_PIN || '';
if (!HH_PIN) { console.error('HHAUZ_PIN 환경변수가 필요합니다'); process.exit(1); }

const CHROME = '/workspace/tools/chrome/chrome-linux64/chrome';
const DBG = 9527;
const BASE = process.argv[2] || 'http://127.0.0.1:8899';
const PIN = HH_PIN;
const OUT = process.argv[3] || '/workspace/shots/v40.44-local';
fs.mkdirSync(OUT, { recursive: true });
const env = Object.assign({}, process.env, {
  LD_LIBRARY_PATH: (process.env.LD_LIBRARY_PATH || '') +
    ':/workspace/tools/chrome/deps/usr/lib/x86_64-linux-gnu:/workspace/tools/libs2/usr/lib/x86_64-linux-gnu:/workspace/tools/chrome/deps/lib/x86_64-linux-gnu'
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const chrome = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars',
  '--user-data-dir=/tmp/cdp-v4044' + Date.now(), '--remote-debugging-port=' + DBG, '--window-size=1500,1000', 'about:blank'
], { env, stdio: ['ignore', 'ignore', 'inherit'] });
async function targets() { for (let i = 0; i < 200; i++) { try { const r = await fetch('http://127.0.0.1:' + DBG + '/json/list'); if (r.ok) return await r.json(); } catch (e) {} await sleep(250); } throw new Error('no devtools'); }
let id = 0;
const cdp = (ws, method, params) => new Promise((res, rej) => {
  const mid = ++id;
  const on = (ev) => { let m; try { m = JSON.parse(ev.data); } catch (e) { return; } if (m.id === mid) { ws.removeEventListener('message', on); m.error ? rej(new Error(JSON.stringify(m.error))) : res(m.result); } };
  ws.addEventListener('message', on); ws.send(JSON.stringify({ id: mid, method, params: params || {} }));
});
const page = (await targets()).find((t) => t.type === 'page');
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
const problems = [];
ws.addEventListener('message', (ev) => { let m; try { m = JSON.parse(ev.data); } catch (e) { return; }
  if (m.method === 'Runtime.exceptionThrown') problems.push('EXCEPTION ' + String((m.params.exceptionDetails.exception && m.params.exceptionDetails.exception.description) || m.params.exceptionDetails.text).slice(0, 300));
  if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') problems.push('CONSOLE ' + String(m.params.entry.text).slice(0, 300));
});
const evalJs = async (e) => { const r = await cdp(ws, 'Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) return { __err: (r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text };
  return r.result.value; };
const J = (v) => { try { return typeof v === 'string' ? JSON.parse(v) : v; } catch (e) { return v; } };
await cdp(ws, 'Page.enable'); await cdp(ws, 'Runtime.enable'); await cdp(ws, 'Log.enable');
const metrics = (w, h, mob) => cdp(ws, 'Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: mob ? 2 : 1, mobile: !!mob, screenWidth: w, screenHeight: h });
const shot = async (name) => { const c = await cdp(ws, 'Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(OUT + '/' + name + '.png', Buffer.from(c.data, 'base64')); console.log('shot ' + name); };
const clickAt = async (x, y) => {
  await cdp(ws, 'Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none' });
  await cdp(ws, 'Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
  await cdp(ws, 'Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
};
const res = [];
const ok = (n, c, x) => { res.push(!!c); console.log((c ? 'ok   ' : 'FAIL ') + n + (c ? '' : '  → ' + String(typeof x === 'string' ? x : JSON.stringify(x)).slice(0, 600))); };

await metrics(1440, 900, false);
await cdp(ws, 'Page.navigate', { url: BASE + '/admin' });
await sleep(5000);
await evalJs(`(function(){ var i=document.querySelector('input[type="password"], #spPin'); if(i){ i.value=${JSON.stringify(PIN)}; i.dispatchEvent(new Event('input',{bubbles:true})); } var b=document.querySelector('[data-act="sp-pin-ok"], #spGo, button[type="submit"]'); if(b) b.click(); return 'ok'; })()`);
await sleep(3000);
const logged = J(await evalJs(`JSON.stringify({ canEdit: !!state.canEdit, sites: (state.sites||[]).length, tab: state.tab })`));
ok('로그인', logged && logged.canEdit === true && logged.sites > 0, logged);

const go = async (js, name, wait) => { await evalJs(js); await sleep(wait || 1400); await shot(name); };
if (process.env.MODE !== 'login'){
  await go(`(function(){ state.tab='home'; render(); window.scrollTo(0,0); return 'ok'; })()`, '10d-home-1440', 1800);
  await go(`(function(){ var s=(state.sites||[])[0]; if(s) selectSite(s.id); state.tab='schedule'; state.subTab='tasks'; render(); window.scrollTo(0,0); return 'ok'; })()`, '11d-schedule-1440', 1800);
  await go(`(function(){ state.tab='finish'; state.finSpace='living'; state.finCat=''; render(); window.scrollTo(0,0); return 'ok'; })()`, '12d-finish-1440', 2200);
  await go(`(function(){ state.tab='contacts'; render(); window.scrollTo(0,0); return 'ok'; })()`, '13-contacts-1440', 1600);
  await go(`(function(){ state.tab='agenda'; state.calSite='all'; render(); window.scrollTo(0,0); return 'ok'; })()`, '14-agenda-1440', 1800);
  await go(`(function(){ state.tab='finance'; render(); window.scrollTo(0,0); return 'ok'; })()`, '15-finance-1440', 1800);
  await go(`(function(){ state.tab='company'; render(); window.scrollTo(0,0); return 'ok'; })()`, '16-company-1440', 1800);
  await metrics(390, 844, true);
  await go(`(function(){ state.tab='home'; render(); window.scrollTo(0,0); return 'ok'; })()`, '20d-home-mobile', 1600);
  await go(`(function(){ state.tab='finish'; render(); return 'ok'; })()`, '21d-finish-mobile', 1800);
}
const pageW = J(await evalJs(`JSON.stringify({sw:document.documentElement.scrollWidth, iw:innerWidth})`));
console.log('pageWidth', JSON.stringify(pageW), 'problems', problems.length ? problems : 'none');
console.log('RESULT', res.every(Boolean) ? 'PASS' : 'FAIL');
await cdp(ws, 'Browser.close').catch(() => {});
chrome.kill();
process.exit(0);
