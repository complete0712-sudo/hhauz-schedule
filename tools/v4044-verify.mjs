import { spawn } from 'node:child_process';
import fs from 'node:fs';
/* v40.58 — 관리자 비밀번호는 코드에 적지 않는다(공개 저장소). 실행할 때 HHAUZ_PIN 환경변수로 넣는다. */
const HH_PIN = process.env.HHAUZ_PIN || '';
if (!HH_PIN) { console.error('HHAUZ_PIN 환경변수가 필요합니다'); process.exit(1); }
const CHROME = '/workspace/tools/chrome/chrome-linux64/chrome';
const DBG = 9551;
const BASE = process.argv[2] || 'http://127.0.0.1:8899';
const OUT = process.argv[3] || '/workspace/shots/v40.44-local';
fs.mkdirSync(OUT, { recursive: true });
const env = Object.assign({}, process.env, { LD_LIBRARY_PATH: (process.env.LD_LIBRARY_PATH || '') + ':/workspace/tools/chrome/deps/usr/lib/x86_64-linux-gnu:/workspace/tools/libs2/usr/lib/x86_64-linux-gnu:/workspace/tools/chrome/deps/lib/x86_64-linux-gnu' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ch = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--window-size=1500,1000', '--user-data-dir=/tmp/vf' + Date.now(), '--remote-debugging-port=' + DBG, 'about:blank'], { env, stdio: 'ignore' });
let t;
for (let i = 0; i < 120; i++) { try { const r = await fetch('http://127.0.0.1:' + DBG + '/json/list'); if (r.ok) { t = await r.json(); break; } } catch (e) {} await sleep(200); }
const ws = new WebSocket(t.find((x) => x.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let id = 0;
const cdp = (m, p) => new Promise((res, rej) => { const mid = ++id; const on = (e) => { let j; try { j = JSON.parse(e.data); } catch (_) { return; } if (j.id === mid) { ws.removeEventListener('message', on); j.error ? rej(j.error) : res(j.result); } }; ws.addEventListener('message', on); ws.send(JSON.stringify({ id: mid, method: m, params: p || {} })); });
await cdp('Page.enable'); await cdp('Runtime.enable');
const problems = [];
ws.addEventListener('message', (e) => { let j; try { j = JSON.parse(e.data); } catch (_) { return; } if (j.method === 'Runtime.exceptionThrown') problems.push(String((j.params.exceptionDetails.exception && j.params.exceptionDetails.exception.description) || j.params.exceptionDetails.text).slice(0, 200)); });
const ev = async (x) => { const r = await cdp('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); return r.exceptionDetails ? { err: String((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text).slice(0, 300) } : r.result.value; };
const metrics = (w, h, mob) => cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: mob ? 2 : 1, mobile: !!mob });
const shot = async (n) => { const c = await cdp('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(OUT + '/' + n + '.png', Buffer.from(c.data, 'base64')); console.log('shot', n); };
await metrics(1440, 900, false);
await cdp('Page.navigate', { url: BASE + '/admin' }); await sleep(5000);
await ev("(function(){var i=document.querySelector('input[type=password], #spPin');if(i){i.value="+JSON.stringify(HH_PIN)+";i.dispatchEvent(new Event('input',{bubbles:true}))}var b=document.querySelector('[data-act=sp-pin-ok], #spGo, button[type=submit]');if(b)b.click();return 1})()");
await sleep(2500);
const ok = (n, c, x) => console.log((c ? 'ok   ' : 'FAIL ') + n + (c ? '' : '  → ' + JSON.stringify(x)));
for (const [w, h] of [[1920, 1080], [1600, 900], [1440, 900], [1366, 768]]) {
  await metrics(w, h, false); await sleep(400);
  await ev("(function(){state.tab='home';render();window.scrollTo(0,0);return 1})()"); await sleep(700);
  let m = await ev("({sw:document.documentElement.scrollWidth, iw:innerWidth, body:document.body.className})");
  ok('home ' + w + ' 가로 스크롤 0', m && m.sw <= m.iw + 1, m);
  if (w === 1366) await shot('40-home-1366');
  await ev("(function(){var s=(state.sites||[])[0]; if(s)selectSite(s.id); state.tab='schedule'; state.subTab='tasks'; render(); window.scrollTo(0,0); return 1})()"); await sleep(700);
  m = await ev("({sw:document.documentElement.scrollWidth, iw:innerWidth})");
  ok('schedule ' + w + ' 가로 스크롤 0', m && m.sw <= m.iw + 1, m);
}
await metrics(1440, 900, false); await sleep(300);
await ev("(function(){var s=(state.sites||[])[0]; if(s)selectSite(s.id); state.tab='finish'; render(); window.scrollTo(0,0); return 1})()"); await sleep(1800);
let f = await ev("({sw:document.documentElement.scrollWidth, iw:innerWidth, table:!!document.querySelector('.pcft-wrap'), rows:document.querySelectorAll('.pcft-row').length})");
ok('finish 1440 표 렌더·스크롤 0', f && f.table && f.rows > 0 && f.sw <= f.iw + 1, f);
await shot('41-finish-1440');
await metrics(390, 844, true); await sleep(500);
await ev("(function(){state.tab='schedule'; render(); window.scrollTo(0,0); return 1})()"); await sleep(900);
let mob = await ev("({sw:document.documentElement.scrollWidth, iw:innerWidth})");
ok('mobile 390 가로 스크롤 0', mob && mob.sw <= mob.iw + 1, mob);
await shot('42-schedule-390');
await ev("(function(){state.tab='home'; render(); window.scrollTo(0,0); return 1})()"); await sleep(900);
await shot('43-home-390');
const dash = await ev("(function(){var e=document.querySelector('.pcdash'); return e? getComputedStyle(e).display : 'none'})()");
ok('mobile PC 대시보드 숨김', dash === 'none', dash);
console.log('problems', problems.length ? problems : 'none');
await cdp('Browser.close').catch(() => {}); ch.kill(); process.exit(0);
