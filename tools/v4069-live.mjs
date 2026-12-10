// v40.69 라이브 검증 — 실제 배포본에서 화면을 열어 본다(저장·수정 없음).
//   · 관리자 토큰을 저장소에 넣고 /admin 을 연다(로그인 화면 통과).
//   · 견적서는 **이미 있는 견적서를 열기만** 한다(새로 만들지 않는다 — 실제 데이터 보호).
//   · 390×844 · 1440×900 에서 집계 탭 · SAMDO 화면 · 기존 화면(공정표/마감재)을 찍는다.
import { spawn } from 'node:child_process';
import fs from 'node:fs';

const CHROME = '/workspace/tools/chrome/chrome-linux64/chrome';
const BASE = 'https://hhauz-schedule.vercel.app';
const OUT = '/workspace/shots/v40.69-live';
const DBG = 9653;
const RUN = new Date().toISOString().slice(11, 19).replace(/:/g, '');
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const TOKEN = fs.readFileSync('/workspace/work/samdo-live/token.txt', 'utf8').trim();

const env = Object.assign({}, process.env, {
  LD_LIBRARY_PATH: (process.env.LD_LIBRARY_PATH || '') + ':/workspace/tools/chrome/deps/usr/lib/x86_64-linux-gnu:/workspace/tools/libs2/usr/lib/x86_64-linux-gnu:/workspace/tools/chrome/deps/lib/x86_64-linux-gnu'
});
const ch = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars',
  '--window-size=1500,1000', '--user-data-dir=/tmp/v4069live' + Date.now(), '--remote-debugging-port=' + DBG, 'about:blank'],
{ env, stdio: 'ignore' });

let target = null;
for (let i = 0; i < 150; i++) {
  try { const r = await fetch('http://127.0.0.1:' + DBG + '/json/list'); if (r.ok) { const j = await r.json(); target = j.find((x) => x.type === 'page'); if (target) break; } } catch (e) {}
  await sleep(200);
}
if (!target) { console.log('NO CHROME'); process.exit(1); }
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let id = 0;
const logs = [];
const cdp = (m, p) => new Promise((res, rej) => {
  const mid = ++id;
  const on = (e) => { let j; try { j = JSON.parse(e.data); } catch (_) { return; } if (j.id === mid) { ws.removeEventListener('message', on); j.error ? rej(j.error) : res(j.result); } };
  ws.addEventListener('message', on);
  ws.send(JSON.stringify({ id: mid, method: m, params: p || {} }));
});
ws.addEventListener('message', (e) => {
  let o; try { o = JSON.parse(e.data); } catch (_) { return; }
  if (o.method === 'Runtime.exceptionThrown') logs.push('EXC ' + String((o.params.exceptionDetails.exception && o.params.exceptionDetails.exception.description) || o.params.exceptionDetails.text).slice(0, 200));
  if (o.method === 'Log.entryAdded' && o.params.entry.level === 'error') logs.push('LOG ' + String(o.params.entry.text).slice(0, 160) + ' ' + String(o.params.entry.url || '').slice(0, 80));
});
await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Log.enable');
const ev = async (x) => {
  const r = await cdp('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true });
  return r.exceptionDetails ? { err: String((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text).slice(0, 300) } : r.result.value;
};
const shot = async (n) => { const c = await cdp('Page.captureScreenshot', { format: 'png' }); const f = OUT + '/' + n + '-' + RUN + '.png'; fs.writeFileSync(f, Buffer.from(c.data, 'base64')); console.log('  shot', f); };

async function boot(w, h, mobile) {
  await cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: mobile ? 2 : 1, mobile: !!mobile });
  await cdp('Page.navigate', { url: BASE + '/admin' });
  await sleep(2500);
  await ev('try{localStorage.setItem("hhauz:edit-token",' + JSON.stringify(TOKEN) + ');localStorage.setItem("hhauz:admin-mode","1");}catch(e){}');
  await cdp('Page.reload', {});
  await sleep(5200);
  const s = await ev('(function(){try{return JSON.stringify({canEdit:state.canEdit,loaded:state.loaded,sites:(state.sites||[]).length,ests:(state.estimates||[]).length})}catch(e){return "ERR "+e.message}})()');
  console.log('  boot', w + 'x' + h, s);
}

async function measure(tag) {
  const m = await ev(`(function(){
    var doc=document.documentElement;
    var body=document.getElementById('estBody');
    return JSON.stringify({scroll:doc.scrollHeight, view:window.innerHeight, overflow:doc.scrollHeight-window.innerHeight,
      estBody: body?[body.scrollHeight,body.clientHeight]:null});
  })()`);
  console.log('  [' + tag + ']', m);
}

try {
  /* ---------- 폰 ---------- */
  await boot(390, 844, true);
  await shot('m-home');

  /* 기존 견적서 열기 → 집계 탭 (새로 만들지 않음) */
  const opened = await ev(`(()=>{ state.tab='estimate'; render(); return 1; })()`);
  await sleep(900);
  await shot('m-est-list');
  const first = await ev(`(()=>{ const b=document.querySelector('[data-act="est-open"]'); if(!b) return 'no-open'; b.click(); return 'opened'; })()`);
  console.log('  open estimate', first, opened);
  await sleep(1400);
  await ev(`(()=>{ const b=document.querySelector('.est-tabs [data-act="est-tab"][data-tab="sum"]'); if(b) b.click(); return 1; })()`);
  await sleep(1000);
  await shot('m-est-sum');
  await measure('m-est-sum');

  await ev(`(()=>{ state.tab='samdo'; render(); return 1; })()`);
  await sleep(1500);
  await shot('m-samdo');

  await ev(`(()=>{ state.tab='schedule'; state.subTab='tasks'; render(); return 1; })()`);
  await sleep(1200);
  await shot('m-schedule');

  await ev(`(()=>{ state.tab='finish'; render(); return 1; })()`);
  await sleep(1500);
  await shot('m-finish');

  /* ---------- PC ---------- */
  await boot(1440, 900, false);
  await shot('pc-home');
  await ev(`(()=>{ state.tab='samdo'; render(); return 1; })()`);
  await sleep(1500);
  await shot('pc-samdo');

  await ev(`(()=>{ state.tab='estimate'; render(); return 1; })()`);
  await sleep(900);
  await ev(`(()=>{ const b=document.querySelector('[data-act="est-open"]'); if(b) b.click(); return 1; })()`);
  await sleep(1500);
  await ev(`(()=>{ const b=document.querySelector('.est-tabs [data-act="est-tab"][data-tab="sum"]'); if(b) b.click(); return 1; })()`);
  await sleep(1000);
  await shot('pc-est-sum');
  await measure('pc-est-sum');

  console.log('errors:', logs.slice(0, 10));
} catch (e) {
  console.log('ERR', e && e.message);
} finally {
  try { ws.close(); } catch (e) {}
  try { ch.kill('SIGKILL'); } catch (e) {}
  console.log('done');
}
