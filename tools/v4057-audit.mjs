// v40.57 — 전 화면 실측 검수 (로컬 앱 · 390×844 / 1440×900)
//   node --experimental-websocket tools/v4057-audit.mjs [tag]
//   화면마다 스크린샷 · 콘솔 오류 · 가로 넘침 · 주요 요소 크기를 남긴다.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startApp } from '../tests/helpers/app-server.mjs';
import { createFakeRedis } from '../tests/helpers/fake-redis.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const CHROME = '/workspace/tools/chrome/chrome-linux64/chrome';
const DBG = 9663;
const TAG = process.argv[2] || 'run';
const OUT = '/workspace/shots/v40.57-audit-' + TAG;
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const base = JSON.parse(fs.readFileSync('/workspace/backups/hhauz-schedule/2026-12-09.json', 'utf8'));
const redis = await createFakeRedis();
redis.set('hhauz:state', 'V1:1:json|g=a57|rv=' + (base.rev || 790));
redis.set('hhauz:state:ga57:c0', JSON.stringify(base));
const app = await startApp({ redis, env: { EDIT_PIN: '7015' } });

const env = Object.assign({}, process.env, {
  LD_LIBRARY_PATH: (process.env.LD_LIBRARY_PATH || '') +
    ':/workspace/tools/chrome/deps/usr/lib/x86_64-linux-gnu:/workspace/tools/libs2/usr/lib/x86_64-linux-gnu:/workspace/tools/chrome/deps/lib/x86_64-linux-gnu'
});
const ch = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars',
  '--window-size=1500,1000', '--user-data-dir=/workspace/tmp/v4057au' + Date.now(), '--remote-debugging-port=' + DBG, 'about:blank'
], { env, stdio: 'ignore' });
let t;
for (let i = 0; i < 150; i++) { try { const r = await fetch('http://127.0.0.1:' + DBG + '/json/list'); if (r.ok) { t = await r.json(); break; } } catch (e) {} await sleep(200); }
const ws = new WebSocket(t.find((x) => x.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let id = 0;
const cdp = (m, p) => new Promise((res, rej) => {
  const mid = ++id;
  const on = (e) => { let j; try { j = JSON.parse(e.data); } catch (_) { return; } if (j.id === mid) { ws.removeEventListener('message', on); j.error ? rej(new Error(m + ': ' + JSON.stringify(j.error))) : res(j.result); } };
  ws.addEventListener('message', on);
  ws.send(JSON.stringify({ id: mid, method: m, params: p || {} }));
});
await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Log.enable');
let logs = [];
ws.addEventListener('message', (e) => {
  let j; try { j = JSON.parse(e.data); } catch (_) { return; }
  if (j.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(j.params.type)) {
    logs.push(j.params.type + ': ' + (j.params.args || []).map((a) => a.value || a.description || a.type).join(' ').slice(0, 200));
  }
  if (j.method === 'Runtime.exceptionThrown') {
    const d = j.params.exceptionDetails;
    logs.push('exception: ' + String((d.exception && d.exception.description) || d.text).slice(0, 300));
  }
  if (j.method === 'Log.entryAdded' && j.params.entry.level === 'error') logs.push('log: ' + j.params.entry.text.slice(0, 200));
});
const ev = async (x) => {
  try {
    const r = await cdp('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true });
    return r.exceptionDetails ? 'ERR ' + String((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text).slice(0, 200) : r.result.value;
  } catch (e) { return 'NAV ' + String(e.message || e); }
};
const shot = async (n) => { try { const c = await cdp('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(OUT + '/' + n + '.png', Buffer.from(c.data, 'base64')); } catch (e) {} };

const report = {};
async function audit(name, js, wait) {
  logs = [];
  if (js) await ev(js);
  await sleep(wait == null ? 900 : wait);
  const m = await ev(`(function(){
    var vw = window.innerWidth, over = [];
    var all = document.querySelectorAll('#view *');
    for (var i = 0; i < all.length; i++){
      var e = all[i], r = e.getBoundingClientRect();
      if (r.width > 0 && (r.right > vw + 1.5 || r.left < -1.5)){
        var cs = getComputedStyle(e);
        if (cs.position === 'fixed' || cs.visibility === 'hidden' || cs.display === 'none') continue;
        if (e.closest('.ptx-tl, .ptx-tint, .est-pdf-host, .pv-sheet')) continue;
        over.push((e.className && e.className.baseVal === undefined ? e.className : e.tagName) + ' ' + Math.round(r.left) + '..' + Math.round(r.right));
      }
    }
    return JSON.stringify({
      docW: document.documentElement.scrollWidth, vw: vw,
      over: over.slice(0, 6), nOver: over.length,
      h: document.documentElement.scrollHeight
    });
  })()`);
  await shot(name);
  report[name] = { metrics: m, errors: logs.slice(0, 5) };
  console.log(name, m, logs.length ? ' ERR ' + JSON.stringify(logs.slice(0, 3)) : '');
}

async function boot(w, h, mobile) {
  await cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: mobile ? 2 : 1, mobile });
  if (mobile) await cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await cdp('Page.navigate', { url: app.url + '/admin' });
  await sleep(3400);
  await ev(`(function(){var i=document.querySelector('input[type=password], #spPin');if(i){i.value='7015';i.dispatchEvent(new Event('input',{bubbles:true}))}var b=document.querySelector('[data-act=sp-pin-ok], #spGo, button[type=submit]');if(b)b.click();return 1})()`);
  await sleep(2400);
  return ev("JSON.stringify({canEdit:state.canEdit,sites:(state.sites||[]).length,tasks:(state.sites&&state.sites[0]?state.sites[0].tasks.length:0)})");
}

const dev = process.argv[3] === '1440' ? { name: '1440', w: 1440, h: 900, mobile: false } : { name: '390', w: 390, h: 844, mobile: true };
console.log('boot', await boot(dev.w, dev.h, dev.mobile));

if (dev.mobile) {
  await audit('01-home', "(function(){state.tab='home';render();window.scrollTo(0,0);return 1})()");
  await audit('02-tasks', "(function(){state.tab='schedule';state.subTab='tasks';state.currentId=state.sites[0].id;render();return 1})()", 1400);
  await audit('03-task-popup', "(function(){var r=document.querySelectorAll('.ptx-r')[3];if(r)r.click();return document.querySelector('.tsh-sheet')?1:0})()", 1200);
  await audit('04-finish', "(function(){state.editingTask=null;state.tab='finish';render();return 1})()", 1600);
  await audit('05-estimate', "(function(){state.tab='estimate';EST.view='list';render();return 1})()", 1500);
  await audit('06-est-items', "(function(){var c=document.querySelector('[data-act=est-open]');if(c)c.click();else estNew();return 1})()", 1800);
  await audit('07-est-sum', "(function(){EST.tab='sum';renderView();return 1})()", 900);
  await audit('08-est-doc', "(function(){EST.tab='doc';renderView();return 1})()", 900);
  await audit('09-contract', "(function(){EST.tab='items';state.tab='schedule';state.subTab='contract';state.currentId=state.sites[0].id;render();return 1})()", 1300);
  await audit('10-changes', "(function(){state.subTab='changes';render();return 1})()", 1100);
  await audit('11-finance', "(function(){state.tab='finance';state.currentId=state.sites[0].id;render();return 1})()", 1300);
  await audit('12-as', "(function(){state.tab='schedule';state.subTab='as';render();return 1})()", 1100);
  await audit('13-contacts', "(function(){state.tab='contacts';render();return 1})()", 1200);
  await audit('14-team', "(function(){state.tab='team';render();return 1})()", 1200);
  await audit('15-agenda', "(function(){state.tab='agenda';render();return 1})()", 1200);
  await audit('16-sites', "(function(){state.tab='sites';render();return 1})()", 1100);
} else {
  await audit('01-pc-dashboard', "(function(){state.tab='home';render();window.scrollTo(0,0);return 1})()", 1400);
  await audit('02-pc-tasks', "(function(){state.tab='schedule';state.subTab='tasks';state.currentId=state.sites[0].id;render();return 1})()", 1500);
  await audit('03-pc-task-popup', "(function(){var r=document.querySelectorAll('.ptx-r')[3];if(r)r.click();return document.querySelector('.tsh-sheet')?1:0})()", 1200);
  await audit('04-pc-finish', "(function(){state.editingTask=null;state.tab='finish';render();return 1})()", 1800);
  await audit('05-pc-estimate', "(function(){state.tab='estimate';EST.view='list';render();return 1})()", 1600);
  await audit('06-pc-est-items', "(function(){var c=document.querySelector('[data-act=est-open]');if(c)c.click();else estNew();return 1})()", 2000);
  await audit('07-pc-est-sum', "(function(){EST.tab='sum';renderView();return 1})()", 1000);
  await audit('08-pc-est-doc', "(function(){EST.tab='doc';renderView();return 1})()", 1000);
  await audit('09-pc-contract', "(function(){EST.tab='items';state.tab='schedule';state.subTab='contract';state.currentId=state.sites[0].id;render();return 1})()", 1400);
  await audit('10-pc-changes', "(function(){state.subTab='changes';render();return 1})()", 1200);
  await audit('11-pc-finance', "(function(){state.tab='finance';state.currentId=state.sites[0].id;render();return 1})()", 1400);
  await audit('12-pc-as', "(function(){state.tab='schedule';state.subTab='as';render();return 1})()", 1200);
  await audit('13-pc-contacts', "(function(){state.tab='contacts';render();return 1})()", 1300);
  await audit('14-pc-team', "(function(){state.tab='team';render();return 1})()", 1300);
  await audit('15-pc-agenda', "(function(){state.tab='agenda';render();return 1})()", 1300);
  await audit('16-pc-sites', "(function(){state.tab='sites';render();return 1})()", 1200);
}
fs.writeFileSync(OUT + '/report.json', JSON.stringify(report, null, 2));
console.log('OUT', OUT);
await cdp('Browser.close').catch(() => {});
ch.kill();
await app.close().catch(() => {});
process.exit(0);
