// v40.73 — 라이브 자료 덤프(읽기 전용). 로컬 한 화면 검증에 쓸 state.sites 를 그대로 저장한다.
//   node --experimental-websocket tools/v4073-dump.mjs
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const CHROME = '/workspace/tools/chrome/chrome-linux64/chrome';
const BASE = 'https://hhauz-schedule.vercel.app';
const OUT = '/workspace/tmp/live-sites-v4073.json';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const PLAN_DIR = fs.readdirSync('/workspace/handoffs').filter((d) => d.indexOf('v40-73') >= 0)[0];
const PIN = (fs.readFileSync(path.join('/workspace/handoffs', PLAN_DIR, 'plan.md'), 'utf8').match(/PIN `(\d{4,8})`/) || [])[1];

const DBG = 9641;
const env = Object.assign({}, process.env, { LD_LIBRARY_PATH: (process.env.LD_LIBRARY_PATH || '') + ':/workspace/tools/chrome/deps/usr/lib/x86_64-linux-gnu:/workspace/tools/libs2/usr/lib/x86_64-linux-gnu:/workspace/tools/chrome/deps/lib/x86_64-linux-gnu' });
const ch = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--window-size=1460,1000', '--user-data-dir=/tmp/v4073d' + Date.now(), '--remote-debugging-port=' + DBG, 'about:blank'], { env, stdio: 'ignore' });
let t = null;
for (let i = 0; i < 150; i++) { try { const r = await fetch('http://127.0.0.1:' + DBG + '/json/list'); if (r.ok) { t = await r.json(); break; } } catch (e) {} await sleep(200); }
const ws = new WebSocket(t.find((x) => x.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let id = 0;
const cdp = (m, p) => new Promise((res, rej) => { const mid = ++id; const on = (e) => { let j; try { j = JSON.parse(e.data); } catch (_) { return; } if (j.id === mid) { ws.removeEventListener('message', on); j.error ? rej(j.error) : res(j.result); } }; ws.addEventListener('message', on); ws.send(JSON.stringify({ id: mid, method: m, params: p || {} })); });
await cdp('Page.enable'); await cdp('Runtime.enable');
const ev = async (x) => { const r = await cdp('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); return r.exceptionDetails ? { err: String((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text).slice(0, 300) } : r.result.value; };

try {
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await cdp('Page.navigate', { url: BASE + '/admin' });
  await sleep(4200);
  console.log('login:', await ev("(function(){var i=document.querySelector('#spPin, input[type=password]'); if(!i) return 'no-pin'; i.value='" + PIN + "'; i.dispatchEvent(new Event('input',{bubbles:true})); var b=document.querySelector('[data-act=sp-pin-ok], #spGo, button[type=submit]'); if(!b) return 'no-btn'; b.click(); return 'ok';})()"));
  await sleep(5200);
  const js = await ev("JSON.stringify({sites:state.sites, tasks:state.tasks, photos:state.photos||null})");
  if (typeof js === 'string' && js.startsWith('{')) {
    fs.writeFileSync(OUT, js);
    const o = JSON.parse(js);
    console.log('saved', OUT, 'sites:', (o.sites || []).length, 'bytes:', js.length);
    const s = (o.sites || []).find((x) => x.name && x.name.indexOf('두산알프') >= 0);
    console.log('두산:', s ? JSON.stringify({ name: s.name, spaces: (s.proposal && s.proposal.spaces || []).length, slots: Object.keys((s.proposal && s.proposal.slots) || {}) }) : 'none');
  } else console.log('dump 실패:', js);
} catch (e) {
  console.log('ERR', e && (e.message || e));
} finally {
  try { ws.close(); } catch (e) {}
  try { ch.kill('SIGKILL'); } catch (e) {}
  console.log('done');
}
