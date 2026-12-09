// v40.52 — 로컬 미리보기 + 스크린샷 (가짜 Redis + 실제 public/ 화면)
//   사용: node tools/v4052-preview.mjs [outDir] [--mobile] [--wide]
//   실제 데이터 대신 2026-12-09 백업에 시연용 현장 몇 개를 더해 띄운다(저장소에는 커밋하지 않는다).
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startApp } from '../tests/helpers/app-server.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const CHROME = '/workspace/tools/chrome/chrome-linux64/chrome';
const DBG = 9581;
const OUT = process.argv[2] || '/workspace/shots/v40.52-local';
const MOBILE = process.argv.includes('--mobile');
fs.mkdirSync(OUT, { recursive: true });

const base = JSON.parse(fs.readFileSync('/workspace/backups/hhauz-schedule/2026-12-09.json', 'utf8'));
const sample = (id, name, pyeong, start, end, client, phone, pct, memo) => ({
  id, name, pyeong, address: '경기 하남시 미사강변대로 ' + (10 + pct), start, end,
  hasViewPin: false, locked: false, lobbyPin: '', doorPin: '', managerPhone: '010-7318-4030',
  clientName: client, clientPhone: phone, clientMoveIn: end, clientFamily: '부부 + 자녀 1',
  changes: [], asRequests: [], sample: false,
  createdAt: '2026-12-02T18:22:06.898Z', updatedAt: '2026-12-08T11:01:09.609Z',
  tasks: [
    { id: id + '_t1', name: '철거', start: start, end: start, done: true, workerName: '김철거', workerPhone: '010-2222-1111', photos: [] },
    { id: id + '_t2', name: '설비', start: start, end: end, done: pct > 60, workerName: '박설비', workerPhone: '010-2222-2222', photos: [] },
    { id: id + '_t3', name: '목공', start: start, end: end, done: pct > 70, workerName: '이목공', workerPhone: '010-2222-3333', photos: [] },
    { id: id + '_t4', name: '도배', start: start, end: end, done: false, workerName: '', workerPhone: '', photos: [] },
    { id: id + '_t5', name: '마루', start: start, end: end, done: false, workerName: '', workerPhone: '', photos: [] }
  ],
  finance: { baseRevenue: 32000000 + pct * 200000, contractDate: start, deposit: 3000000, mid: 15000000, balance: 10000000, memo: memo || '' }
});
base.sites = [
  sample('site_demo1', '두산알프하임', '34평', '2026-12-02', '2026-12-23', '김서연', '010-3322-1188', 50),
  sample('site_demo2', '미사주상복합', '30평', '2026-12-01', '2026-12-20', '이준호', '010-8877-6655', 70),
  sample('site_demo3', '구리e편한세상', '32평', '2026-12-05', '2026-12-27', '박지훈', '010-4455-2211', 30),
  ...(base.sites || [])
];
base.teamEvents = base.teamEvents || [];
const redis = await (await import('../tests/helpers/fake-redis.mjs')).createFakeRedis();
const gen = 'demo4052';
redis.set('hhauz:state', 'V1:1:json|g=' + gen + '|rv=' + (base.rev || 788));
redis.set('hhauz:state:g' + gen + ':c0', JSON.stringify(base));
const app = await startApp({ redis, env: { EDIT_PIN: '7015' } });

const env = Object.assign({}, process.env, { LD_LIBRARY_PATH: (process.env.LD_LIBRARY_PATH || '') + ':/workspace/tools/chrome/deps/usr/lib/x86_64-linux-gnu:/workspace/tools/libs2/usr/lib/x86_64-linux-gnu:/workspace/tools/chrome/deps/lib/x86_64-linux-gnu' });
const ch = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--window-size=1500,1000', '--user-data-dir=/tmp/v4052' + Date.now(), '--remote-debugging-port=' + DBG, 'about:blank'], { env, stdio: 'ignore' });
let t;
for (let i = 0; i < 120; i++) { try { const r = await fetch('http://127.0.0.1:' + DBG + '/json/list'); if (r.ok) { t = await r.json(); break; } } catch (e) {} await new Promise((r) => setTimeout(r, 200)); }
const ws = new WebSocket(t.find((x) => x.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let id = 0;
const cdp = (m, p) => new Promise((res, rej) => { const mid = ++id; const on = (e) => { let j; try { j = JSON.parse(e.data); } catch (_) { return; } if (j.id === mid) { ws.removeEventListener('message', on); j.error ? rej(j.error) : res(j.result); } }; ws.addEventListener('message', on); ws.send(JSON.stringify({ id: mid, method: m, params: p || {} })); });
await cdp('Page.enable'); await cdp('Runtime.enable');
const ev = async (x) => { const r = await cdp('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); return r.exceptionDetails ? { err: String((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text).slice(0, 300) } : r.result.value; };
const shot = async (n) => { await ev('window.scrollTo(0,0)'); await new Promise((r) => setTimeout(r, 350)); const c = await cdp('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true }); fs.writeFileSync(OUT + '/' + n + '.png', Buffer.from(c.data, 'base64')); console.log('shot', n); };

if (MOBILE) await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
else await cdp('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
await cdp('Page.navigate', { url: app.url + '/admin' });
await new Promise((r) => setTimeout(r, 3500));
console.log(await ev("(function(){var i=document.querySelector('input[type=password], #spPin');if(i){i.value='7015';i.dispatchEvent(new Event('input',{bubbles:true}))}var b=document.querySelector('[data-act=sp-pin-ok], #spGo, button[type=submit]');if(b)b.click();return document.title})()"));
await new Promise((r) => setTimeout(r, 2500));
console.log(await ev("(function(){return JSON.stringify({tab:state.tab,sites:(state.sites||[]).length,canEdit:state.canEdit,pc:document.body.className})})()"));
const steps = JSON.parse(process.env.V4052_STEPS || '[]');
for (const s of steps) {
  if (s.js) await ev(s.js);
  await new Promise((r) => setTimeout(r, s.wait || 700));
  if (s.shot) await shot(s.shot);
  if (s.log) console.log(s.log, await ev(s.logJs || '1'));
}
if (!steps.length) await shot(MOBILE ? 'mobile-home' : 'pc-home');
await cdp('Browser.close').catch(() => {}); ch.kill();
await app.close(); await redis.close();
process.exit(0);
