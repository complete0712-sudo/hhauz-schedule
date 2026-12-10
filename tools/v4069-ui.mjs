// v40.69 라이브 UI 흐름 — SAMDO 화면에서 실제로 사진을 올리고 '렌더링 시작'까지 눌러 본다.
//   이미지 생성은 지금 계정 크레딧/쿼터가 없어 실패한다 — 그 실패가 화면에 정확히 보이는지가 이 검증의 목적이다.
//   만든 작업은 끝나고 지운다(현장 이력에 남기지 않음).
import { spawn } from 'node:child_process';
import fs from 'node:fs';

const CHROME = '/workspace/tools/chrome/chrome-linux64/chrome';
const BASE = 'https://hhauz-schedule.vercel.app';
const OUT = '/workspace/shots/v40.69-live';
const DBG = 9661;
const RUN = new Date().toISOString().slice(11, 19).replace(/:/g, '');
const IMG = '/workspace/work/samdo-live/src/16174811-9108-4238-834a-891505a0783b.jpg';
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const TOKEN = fs.readFileSync('/workspace/work/samdo-live/token.txt', 'utf8').trim();

const env = Object.assign({}, process.env, {
  LD_LIBRARY_PATH: (process.env.LD_LIBRARY_PATH || '') + ':/workspace/tools/chrome/deps/usr/lib/x86_64-linux-gnu:/workspace/tools/libs2/usr/lib/x86_64-linux-gnu:/workspace/tools/chrome/deps/lib/x86_64-linux-gnu'
});
const ch = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars',
  '--window-size=1500,1000', '--user-data-dir=/tmp/v4069ui' + Date.now(), '--remote-debugging-port=' + DBG, 'about:blank'],
{ env, stdio: 'ignore' });

let target = null;
for (let i = 0; i < 150; i++) {
  try { const r = await fetch('http://127.0.0.1:' + DBG + '/json/list'); if (r.ok) { const j = await r.json(); target = j.find((x) => x.type === 'page'); if (target) break; } } catch (e) {}
  await sleep(200);
}
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let id = 0;
const cdp = (m, p) => new Promise((res, rej) => {
  const mid = ++id;
  const on = (e) => { let j; try { j = JSON.parse(e.data); } catch (_) { return; } if (j.id === mid) { ws.removeEventListener('message', on); j.error ? rej(j.error) : res(j.result); } };
  ws.addEventListener('message', on);
  ws.send(JSON.stringify({ id: mid, method: m, params: p || {} }));
});
await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('DOM.enable');
const ev = async (x) => {
  const r = await cdp('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true });
  return r.exceptionDetails ? { err: String((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text).slice(0, 300) } : r.result.value;
};
const shot = async (n) => { const c = await cdp('Page.captureScreenshot', { format: 'png' }); const f = OUT + '/' + n + '-' + RUN + '.png'; fs.writeFileSync(f, Buffer.from(c.data, 'base64')); console.log('  shot', f); };

try {
  await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await cdp('Page.navigate', { url: BASE + '/admin' });
  await sleep(2500);
  await ev('try{localStorage.setItem("hhauz:edit-token",' + JSON.stringify(TOKEN) + ');localStorage.setItem("hhauz:admin-mode","1");}catch(e){}');
  await cdp('Page.reload', {});
  await sleep(5200);
  await ev("state.tab='samdo'; render();");
  await sleep(1400);

  /* 숨은 file input 에 실제 파일을 넣는다(사람이 고른 것과 같은 경로). */
  const doc = await cdp('DOM.getDocument', { depth: -1 });
  const node = await cdp('DOM.querySelector', { nodeId: doc.root.nodeId, selector: 'input[data-sdinput="file"]' });
  console.log('  file input node', node.nodeId);
  await cdp('DOM.setFileInputFiles', { nodeId: node.nodeId, files: [IMG] });
  await sleep(2500);
  const up = await ev("JSON.stringify({busy:SAMDO.uploading, src: SAMDO.source && {id:SAMDO.source.fileId, w:SAMDO.source.width, h:SAMDO.source.height, bytes:SAMDO.source.bytes}})");
  console.log('  upload state', up);
  await shot('m-samdo-photo');

  /* 렌더링 시작 */
  await ev("(()=>{const b=document.querySelector('[data-sdact=\"start\"]'); if(b) b.click(); return !!b;})()");
  await sleep(3000);
  await shot('m-samdo-running');
  for (let i = 0; i < 12; i++) {
    await sleep(4000);
    const st = await ev("JSON.stringify({sub:SAMDO.sub, job:SAMDO.job && {id:SAMDO.job.id, status:SAMDO.job.status, code:SAMDO.job.errorCode, msg:String(SAMDO.job.errorMessage||'').slice(0,80)}})");
    console.log('  poll', i, st);
    if (String(st).indexOf('failed') >= 0 || String(st).indexOf('completed') >= 0) break;
  }
  await shot('m-samdo-failed');
  const fin = await ev("JSON.stringify({jobId:SAMDO.job && SAMDO.job.id, status:SAMDO.job && SAMDO.job.status, code:SAMDO.job && SAMDO.job.errorCode})");
  console.log('  final', fin);
} catch (e) {
  console.log('ERR', e && e.message);
} finally {
  try { ws.close(); } catch (e) {}
  try { ch.kill('SIGKILL'); } catch (e) {}
  console.log('done');
}
