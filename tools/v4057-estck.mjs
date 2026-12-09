// v40.57 — 견적서 품목 체크표시 클릭 실측 (로컬 앱 · 모바일 390×844 / PC 1440×900)
//   node tools/v4057-estck.mjs
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startApp } from '../tests/helpers/app-server.mjs';
import { createFakeRedis } from '../tests/helpers/fake-redis.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const CHROME = '/workspace/tools/chrome/chrome-linux64/chrome';
const DBG = 9651;
const OUT = '/workspace/shots/v40.57-estck';
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const base = JSON.parse(fs.readFileSync('/workspace/backups/hhauz-schedule/2026-12-09.json', 'utf8'));
const redis = await createFakeRedis();
redis.set('hhauz:state', 'V1:1:json|g=57|rv=' + (base.rev || 790));
redis.set('hhauz:state:g57:c0', JSON.stringify(base));
const app = await startApp({ redis, env: { EDIT_PIN: '7015' } });

const env = Object.assign({}, process.env, {
  LD_LIBRARY_PATH: (process.env.LD_LIBRARY_PATH || '') +
    ':/workspace/tools/chrome/deps/usr/lib/x86_64-linux-gnu:/workspace/tools/libs2/usr/lib/x86_64-linux-gnu:/workspace/tools/chrome/deps/lib/x86_64-linux-gnu'
});
const ch = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars',
  '--window-size=1500,1000', '--user-data-dir=/workspace/tmp/v4057ck' + Date.now(), '--remote-debugging-port=' + DBG, 'about:blank'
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
await cdp('Page.enable'); await cdp('Runtime.enable');
const errors = [];
await cdp('Runtime.addBinding', { name: '__err' }).catch(() => {});
const ev = async (x) => {
  try {
    const r = await cdp('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true });
    return r.exceptionDetails ? 'ERR ' + String((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text).slice(0, 200) : r.result.value;
  } catch (e) { return 'NAV ' + String(e.message || e); }
};
const shot = async (n) => { try { const c = await cdp('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(OUT + '/' + n + '.png', Buffer.from(c.data, 'base64')); } catch (e) {} };
const clickEl = async (sel) => {
  const box = await ev(`(function(){var e=document.querySelector(${JSON.stringify(sel)});if(!e)return 'none';var r=e.getBoundingClientRect();return JSON.stringify({x:r.left+r.width/2,y:r.top+r.height/2,w:r.width,h:r.height})})()`);
  if (box === 'none' || String(box).startsWith('ERR')) return box;
  const b = JSON.parse(box);
  for (const type of ['mousePressed', 'mouseReleased']) {
    await cdp('Input.dispatchMouseEvent', { type, x: b.x, y: b.y, button: 'left', clickCount: 1, pointerType: 'mouse' });
  }
  return 'clicked ' + Math.round(b.x) + ',' + Math.round(b.y);
};

async function boot(w, h, mobile) {
  await cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: mobile ? 2 : 1, mobile });
  if (mobile) await cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await cdp('Page.navigate', { url: app.url + '/admin' });
  await sleep(3200);
  await ev(`(function(){var i=document.querySelector('input[type=password], #spPin');if(i){i.value='7015';i.dispatchEvent(new Event('input',{bubbles:true}))}var b=document.querySelector('[data-act=sp-pin-ok], #spGo, button[type=submit]');if(b)b.click();return 1})()`);
  await sleep(2200);
  return ev("JSON.stringify({canEdit:state.canEdit,sites:(state.sites||[]).length})");
}

async function openEstimate() {
  await ev("(function(){state.tab='estimate'; EST.view='list'; render(); return 1})()");
  await sleep(1500);
  const n = await ev("(function(){return document.querySelectorAll('[data-act=est-open]').length})()");
  if (n > 0) {
    await ev("(function(){var c=document.querySelector('[data-act=est-open]');c.click();return 1})()");
  } else {
    await ev("(function(){if(typeof estNew==='function')estNew();return 1})()");
  }
  await sleep(1800);
  return ev("(function(){return JSON.stringify({view:EST.view,tab:EST.tab,items:(EST.draft&&EST.draft.items||[]).length})})()");
}

const out = {};
for (const dev of [{ name: '390', w: 390, h: 844, mobile: true }, { name: '1440', w: 1440, h: 900, mobile: false }]) {
  out[dev.name] = {};
  out[dev.name].boot = await boot(dev.w, dev.h, dev.mobile);
  out[dev.name].open = await openEstimate();
  // 품목 탭에서 첫 공종 펼치고 2개 담기
  out[dev.name].setup = await ev(`(function(){
    EST.tab='items'; EST.q=''; EST.filter=false; EST.selOnly=false;
    var k=(EST.db.trades||[])[0].key; EST.open[k]=true; renderView();
    var ids=[].slice.call(document.querySelectorAll('.est-trade.open .est-row.off [data-act=est-toggle-pick]')).slice(0,2).map(function(b){return b.getAttribute('data-id')});
    ids.forEach(function(id){ document.querySelector('.est-row.off [data-act=est-toggle-pick][data-id="'+id+'"]').click(); });
    return JSON.stringify({trade:k, picked:ids.length, items:(EST.draft.items||[]).length});
  })()`);
  await sleep(900);
  await shot(dev.name + '-1-items');
  // 체크된 품목의 체크표시 클릭
  const before = await ev("(function(){return JSON.stringify({items:(EST.draft.items||[]).length, tfoot:document.querySelector('.est-tfoot')?document.querySelector('.est-tfoot').innerText.replace(/\\n/g,' '):''})})()");
  const click = await clickEl('.est-row.on .est-ck');
  await sleep(900);
  const after = await ev("(function(){return JSON.stringify({items:(EST.draft.items||[]).length, tfoot:document.querySelector('.est-tfoot')?document.querySelector('.est-tfoot').innerText.replace(/\\n/g,' '):'', pressed:document.querySelector('.est-row.on .est-ck')?document.querySelector('.est-row.on .est-ck').getAttribute('aria-pressed'):null})})()");
  await shot(dev.name + '-2-after-click');
  out[dev.name].toggle = { before, click, after };
  // 다시 담기 동작(빈 체크)
  const back = await clickEl('.est-row.off .est-ck');
  await sleep(900);
  out[dev.name].repick = { back, items: await ev("(function(){return (EST.draft.items||[]).length})()") };
  out[dev.name].scroll = await ev("(function(){return JSON.stringify({winY:window.scrollY, bodyH:document.body.scrollHeight, innerH:window.innerHeight, estBodyH:(document.getElementById('estBody')||{}).offsetHeight})})()");
}
console.log(JSON.stringify(out, null, 2));
await cdp('Browser.close').catch(() => {});
ch.kill();
await app.close().catch(() => {});
process.exit(0);
