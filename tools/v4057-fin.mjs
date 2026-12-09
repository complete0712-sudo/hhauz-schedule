// v40.57 — 손익관리 화면 전체 높이 캡처(PC·폰) + 지출 쓰기 폼 확인
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { startApp } from '../tests/helpers/app-server.mjs';
import { createFakeRedis } from '../tests/helpers/fake-redis.mjs';
const CHROME = '/workspace/tools/chrome/chrome-linux64/chrome';
const DBG = 9821;
const OUT = '/workspace/shots/v40.57-fin';
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const base = JSON.parse(fs.readFileSync('/workspace/backups/hhauz-schedule/2026-12-09.json', 'utf8'));
/* 시험용 지출 2건을 넣어 목록·합계가 어떻게 보이는지 함께 본다. */
const s0 = base.sites[0];
s0.finance = s0.finance || {};
s0.finance.expenses = [
  { id: 'ex_test1', date: '2026-12-08', proofType: 'tax', category: '철거', vendor: '대성철거', amountInput: 550000, supplyAmount: 500000, taxAmount: 50000, netPaid: 550000, vatIncluded: false, taxStatus: 'received', memo: '철거 1차', receipts: [] },
  { id: 'ex_test2', date: '2026-12-09', proofType: 'withholding', category: '전기', vendor: '김전기', amountInput: 1000000, supplyAmount: 1000000, taxAmount: 33000, netPaid: 967000, memo: '', receipts: [] }
];
const redis = await createFakeRedis();
redis.set('hhauz:state', 'V1:1:json|g=z57|rv=790');
redis.set('hhauz:state:gz57:c0', JSON.stringify(base));
const app = await startApp({ redis, env: { EDIT_PIN: '7015' } });
const env = Object.assign({}, process.env, { LD_LIBRARY_PATH: (process.env.LD_LIBRARY_PATH || '') + ':/workspace/tools/chrome/deps/usr/lib/x86_64-linux-gnu:/workspace/tools/libs2/usr/lib/x86_64-linux-gnu:/workspace/tools/chrome/deps/lib/x86_64-linux-gnu' });
const ch = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--window-size=1500,1200', '--user-data-dir=/workspace/tmp/v4057fin' + Date.now(), '--remote-debugging-port=' + DBG, 'about:blank'], { env, stdio: 'ignore' });
let t; for (let i = 0; i < 150; i++) { try { const r = await fetch('http://127.0.0.1:' + DBG + '/json/list'); if (r.ok) { t = await r.json(); break; } } catch (e) {} await sleep(200); }
const ws = new WebSocket(t.find((x) => x.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let id = 0;
const cdp = (m, p) => new Promise((res, rej) => { const mid = ++id; const on = (e) => { let j; try { j = JSON.parse(e.data); } catch (_) { return; } if (j.id === mid) { ws.removeEventListener('message', on); j.error ? rej(new Error(m + ': ' + JSON.stringify(j.error))) : res(j.result); } }; ws.addEventListener('message', on); ws.send(JSON.stringify({ id: mid, method: m, params: p || {} })); });
await cdp('Page.enable'); await cdp('Runtime.enable');
const ev = async (x) => { try { const r = await cdp('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); return r.exceptionDetails ? 'ERR ' + String((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text).slice(0, 200) : r.result.value; } catch (e) { return 'NAV ' + e.message; } };
const shot = async (n, full) => {
  const params = { format: 'png' };
  if (full) { const m = await cdp('Page.getLayoutMetrics'); const h = Math.min(4000, Math.ceil(m.cssContentSize.height)); await cdp('Emulation.setDeviceMetricsOverride', { width: m.cssContentSize.width, height: h, deviceScaleFactor: 1, mobile: false }); }
  const c = await cdp('Page.captureScreenshot', params); fs.writeFileSync(OUT + '/' + n + '.png', Buffer.from(c.data, 'base64'));
};
async function boot(w, h, mobile) {
  await cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: mobile ? 2 : 1, mobile });
  if (mobile) await cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await cdp('Page.navigate', { url: app.url + '/admin' }); await sleep(3400);
  await ev("(function(){var i=document.querySelector('input[type=password], #spPin');if(i){i.value='7015';i.dispatchEvent(new Event('input',{bubbles:true}))}var b=document.querySelector('[data-act=sp-pin-ok], #spGo, button[type=submit]');if(b)b.click();return 1})()");
  await sleep(2400);
  await ev("(function(){state.tab='finance';state.currentId=state.sites[0].id;render();return 1})()");
  await sleep(1500);
}
await boot(1440, 900, false);
await shot('pc-finance-top');
await ev("(function(){window.scrollTo(0, document.body.scrollHeight);return 1})()"); await sleep(600);
await shot('pc-finance-bottom');
console.log('pc order', await ev("(function(){return [].slice.call(document.querySelectorAll('#view .fincard .fin-head b')).map(function(b){return b.textContent}).join(' | ')})()"));
/* 지출 쓰기 → 세금계산서 폼 열기 */
await ev("(function(){window.scrollTo(0,0);var b=document.querySelector('#finWrite [data-act=exp-add][data-proof=tax]');if(b)b.click();return 1})()");
await sleep(1200);
await shot('pc-finance-form');
console.log('form', await ev("(function(){var f=document.querySelector('#finWrite .expform');return f?f.innerText.replace(/\\n/g,' | ').slice(0,200):'none'})()"));
await boot(390, 844, true);
await shot('m-finance-top');
await ev("(function(){window.scrollTo(0, 500);return 1})()"); await sleep(500);
await shot('m-finance-mid');
console.log('m order', await ev("(function(){return [].slice.call(document.querySelectorAll('#view .fincard .fin-head b')).map(function(b){return b.textContent}).join(' | ')})()"));
await cdp('Browser.close').catch(() => {}); ch.kill(); await app.close().catch(() => {}); process.exit(0);
