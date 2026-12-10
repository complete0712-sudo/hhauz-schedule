// SAMDO 화면에서 '렌더링 시작' 이후 무슨 일이 일어나는지 콘솔·네트워크로 본다(디버그).
import { spawn } from 'node:child_process';
import fs from 'node:fs';

const CHROME = '/workspace/tools/chrome/chrome-linux64/chrome';
const BASE = 'https://hhauz-schedule.vercel.app';
const DBG = 9667;
const IMG = '/workspace/work/samdo-live/src/16174811-9108-4238-834a-891505a0783b.jpg';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const TOKEN = fs.readFileSync('/workspace/work/samdo-live/token.txt', 'utf8').trim();
const env = Object.assign({}, process.env, {
  LD_LIBRARY_PATH: (process.env.LD_LIBRARY_PATH || '') + ':/workspace/tools/chrome/deps/usr/lib/x86_64-linux-gnu:/workspace/tools/libs2/usr/lib/x86_64-linux-gnu:/workspace/tools/chrome/deps/lib/x86_64-linux-gnu'
});
const ch = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-gpu', '--window-size=1500,1000', '--user-data-dir=/tmp/dbgui' + Date.now(), '--remote-debugging-port=' + DBG, 'about:blank'], { env, stdio: 'ignore' });
let target = null;
for (let i = 0; i < 150; i++) {
  try { const r = await fetch('http://127.0.0.1:' + DBG + '/json/list'); if (r.ok) { const j = await r.json(); target = j.find((x) => x.type === 'page'); if (target) break; } } catch (e) {}
  await sleep(200);
}
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let id = 0;
const cdp = (m, p) => new Promise((res, rej) => { const mid = ++id; const on = (e) => { let j; try { j = JSON.parse(e.data); } catch (_) { return; } if (j.id === mid) { ws.removeEventListener('message', on); j.error ? rej(j.error) : res(j.result); } }; ws.addEventListener('message', on); ws.send(JSON.stringify({ id: mid, method: m, params: p || {} })); });
ws.addEventListener('message', (e) => {
  let o; try { o = JSON.parse(e.data); } catch (_) { return; }
  if (o.method === 'Runtime.exceptionThrown') console.log('EXC', String((o.params.exceptionDetails.exception && o.params.exceptionDetails.exception.description) || o.params.exceptionDetails.text).slice(0, 400));
  if (o.method === 'Runtime.consoleAPICalled') console.log('CON', o.params.type, (o.params.args || []).map((a) => a.value || a.description || '').join(' ').slice(0, 300));
  if (o.method === 'Network.requestWillBeSent' && String(o.params.request.url).indexOf('/api/samdo') >= 0) console.log('REQ', o.params.request.method, String(o.params.request.url).replace(BASE, ''), String(o.params.request.postData || '').slice(0, 80));
  if (o.method === 'Network.responseReceived' && String(o.params.response.url).indexOf('/api/samdo') >= 0) console.log('RES', o.params.response.status, String(o.params.response.url).replace(BASE, ''));
  if (o.method === 'Network.loadingFailed' && String(o.params.errorText || '').length) console.log('FAIL', o.params.errorText, o.params.type || '');
});
await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('DOM.enable'); await cdp('Network.enable');
const ev = async (x) => { const r = await cdp('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); return r.exceptionDetails ? { err: String((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text).slice(0, 400) } : r.result.value; };

await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
await cdp('Page.navigate', { url: BASE + '/admin' });
await sleep(2000);
await ev('try{localStorage.setItem("hhauz:edit-token",' + JSON.stringify(TOKEN) + ');localStorage.setItem("hhauz:admin-mode","1");}catch(e){}');
await cdp('Page.reload', {});
await sleep(5000);
await ev("state.tab='samdo'; render();");
await sleep(1200);
const doc = await cdp('DOM.getDocument', { depth: -1 });
const node = await cdp('DOM.querySelector', { nodeId: doc.root.nodeId, selector: 'input[data-sdinput="file"]' });
await cdp('DOM.setFileInputFiles', { nodeId: node.nodeId, files: [IMG] });
await sleep(2500);
console.log('src', await ev('JSON.stringify(SAMDO.source && {id:SAMDO.source.fileId})'));
console.log('--- click start ---');
await ev("document.querySelector('[data-sdact=\"start\"]').click()");
await sleep(1500);
console.log('state after click', await ev('JSON.stringify({sub:SAMDO.sub, job:SAMDO.job&&SAMDO.job.status, jobId:SAMDO.jobId})'));
console.log('typeof sdRunChain', await ev('typeof sdRunChain'));
console.log('manual run', await ev("(async()=>{try{const r=await sdApi('POST','/jobs/'+SAMDO.jobId+'/run',{},75000);return JSON.stringify({ok:r.ok,code:r.code,status:(r.job||{}).status,error:String(r.error||'').slice(0,120)});}catch(e){return 'THROW '+e.message;}})()"));
await sleep(1500);
console.log('job now', await ev("JSON.stringify({status:SAMDO.job&&SAMDO.job.status, code:SAMDO.job&&SAMDO.job.errorCode})"));
await sleep(3000);
try { ws.close(); } catch (e) {}
ch.kill('SIGKILL');
console.log('done');
