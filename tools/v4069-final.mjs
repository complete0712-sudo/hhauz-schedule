// v40.69 마지막 라이브 확인 — 엔진 설정 화면 + 실패 단계 표시 + 정리(작업 삭제)
import { spawn } from 'node:child_process';
import fs from 'node:fs';

const CHROME = '/workspace/tools/chrome/chrome-linux64/chrome';
const BASE = 'https://hhauz-schedule.vercel.app';
const OUT = '/workspace/shots/v40.69-live';
const DBG = 9673;
const RUN = new Date().toISOString().slice(11, 19).replace(/:/g, '');
const IMG = '/workspace/work/samdo-live/src/16174811-9108-4238-834a-891505a0783b.jpg';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const TOKEN = fs.readFileSync('/workspace/work/samdo-live/token.txt', 'utf8').trim();
const env = Object.assign({}, process.env, {
  LD_LIBRARY_PATH: (process.env.LD_LIBRARY_PATH || '') + ':/workspace/tools/chrome/deps/usr/lib/x86_64-linux-gnu:/workspace/tools/libs2/usr/lib/x86_64-linux-gnu:/workspace/tools/chrome/deps/lib/x86_64-linux-gnu'
});
const ch = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--window-size=1500,1000', '--user-data-dir=/tmp/v4069s' + Date.now(), '--remote-debugging-port=' + DBG, 'about:blank'], { env, stdio: 'ignore' });
let target = null;
for (let i = 0; i < 150; i++) { try { const r = await fetch('http://127.0.0.1:' + DBG + '/json/list'); if (r.ok) { const j = await r.json(); target = j.find((x) => x.type === 'page'); if (target) break; } } catch (e) {} await sleep(200); }
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let id = 0;
const cdp = (m, p) => new Promise((res, rej) => { const mid = ++id; const on = (e) => { let j; try { j = JSON.parse(e.data); } catch (_) { return; } if (j.id === mid) { ws.removeEventListener('message', on); j.error ? rej(j.error) : res(j.result); } }; ws.addEventListener('message', on); ws.send(JSON.stringify({ id: mid, method: m, params: p || {} })); });
await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('DOM.enable');
const ev = async (x) => { const r = await cdp('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); return r.exceptionDetails ? { err: String((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text).slice(0, 300) } : r.result.value; };
const shot = async (n) => { const c = await cdp('Page.captureScreenshot', { format: 'png' }); const f = OUT + '/' + n + '-' + RUN + '.png'; fs.writeFileSync(f, Buffer.from(c.data, 'base64')); console.log('  shot', f); };

try {
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await cdp('Page.navigate', { url: BASE + '/admin' });
  await sleep(2500);
  await ev('try{localStorage.setItem("hhauz:edit-token",' + JSON.stringify(TOKEN) + ');localStorage.setItem("hhauz:admin-mode","1");}catch(e){}');
  await cdp('Page.reload', {});
  await sleep(5200);
  await ev("state.tab='samdo'; SAMDO.sub='settings'; render();");
  await sleep(2500);
  await shot('pc-samdo-settings');
  console.log('  settings', await ev("JSON.stringify({cards:document.querySelectorAll('.sd-settings .sd-card').length, prov:document.querySelector('.sd-prov')?document.querySelector('.sd-prov').innerText.replace(/\\n/g,' | '):'', kpi:document.querySelector('.sd-kpis')?document.querySelector('.sd-kpis').innerText.replace(/\\n/g,' '):''})"));

  /* 폰에서 실패 단계 표시 */
  await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await ev("state.tab='samdo'; SAMDO.sub='start'; render();");
  await sleep(1200);
  const doc = await cdp('DOM.getDocument', { depth: -1 });
  const node = await cdp('DOM.querySelector', { nodeId: doc.root.nodeId, selector: 'input[data-sdinput="file"]' });
  await cdp('DOM.setFileInputFiles', { nodeId: node.nodeId, files: [IMG] });
  await sleep(2500);
  await ev("document.querySelector('[data-sdact=\"start\"]').click()");
  for (let i = 0; i < 8; i++) {
    await sleep(3500);
    const st = await ev("JSON.stringify({status:SAMDO.job&&SAMDO.job.status, stage:SAMDO.job&&SAMDO.job.failedStage})");
    console.log('  poll', i, st);
    if (String(st).indexOf('failed') >= 0) break;
  }
  await shot('m-samdo-failed-stage');
  console.log('  job', await ev("JSON.stringify({id:SAMDO.job&&SAMDO.job.id, status:SAMDO.job&&SAMDO.job.status, stage:SAMDO.job&&SAMDO.job.failedStage})"));
} catch (e) { console.log('ERR', e && e.message); }
finally { try { ws.close(); } catch (e) {} try { ch.kill('SIGKILL'); } catch (e) {} console.log('done'); }
