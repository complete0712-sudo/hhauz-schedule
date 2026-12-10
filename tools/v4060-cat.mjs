import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
const require = createRequire('/workspace/tmp/hhauz-mock/node_modules/');
const WebSocket = require('ws');
const CHROME = '/workspace/tools/chrome/chrome-headless-shell-linux64/chrome-headless-shell';
const DBG = 9903;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const env = Object.assign({}, process.env, { LD_LIBRARY_PATH: ':/workspace/tools/chrome/deps/usr/lib/x86_64-linux-gnu:/workspace/tools/libs2/usr/lib/x86_64-linux-gnu:/workspace/tools/chrome/deps/lib/x86_64-linux-gnu' });
const srv = spawn('/workspace/.node/node-v20.18.1-linux-x64/bin/node', ['/workspace/repo-hhauz/tools/v4060-mock.mjs'], { env, stdio: 'ignore' });
await sleep(800);
const ch = spawn(CHROME, ['--no-sandbox', '--disable-gpu', '--window-size=390,900', '--user-data-dir=/workspace/tmp/v4060cat' + Date.now(), '--remote-debugging-port=' + DBG, 'about:blank'], { env, stdio: 'ignore' });
let t;
for (let i = 0; i < 120; i++) { try { const r = await fetch('http://127.0.0.1:' + DBG + '/json/list'); if (r.ok) { t = await r.json(); break; } } catch (e) {} await sleep(250); }
const ws = new WebSocket(t.find((x) => x.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let id = 0;
const cdp = (m, p) => new Promise((res, rej) => { const mid = ++id; const on = (e) => { let j; try { j = JSON.parse(e.data.toString()); } catch (_) { return; } if (j.id === mid) { ws.removeEventListener('message', on); j.error ? rej(new Error(m + ': ' + JSON.stringify(j.error))) : res(j.result); } }; ws.addEventListener('message', on); ws.send(JSON.stringify({ id: mid, method: m, params: p || {} })); });
await cdp('Page.enable'); await cdp('Runtime.enable');
const ev = async (x) => { const r = await cdp('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); return r.exceptionDetails ? 'ERR ' + JSON.stringify(r.exceptionDetails).slice(0, 400) : r.result.value; };
await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
await cdp('Page.navigate', { url: 'http://127.0.0.1:8899/admin' }); await sleep(1500);
await ev("(async function(){try{var rs=await navigator.serviceWorker.getRegistrations();for(var i=0;i<rs.length;i++)await rs[i].unregister();var ks=await caches.keys();for(var j=0;j<ks.length;j++)await caches.delete(ks[j]);}catch(e){}return 1})()");
await cdp('Page.navigate', { url: 'http://127.0.0.1:8899/admin' }); await sleep(3000);
await ev("(function(){var i=document.getElementById('spPin');if(i){i.value='7015';i.dispatchEvent(new Event('input',{bubbles:true}))}var f=document.getElementById('spLoginForm');if(f&&f.requestSubmit)f.requestSubmit();return 1})()");
await sleep(3000);
console.log('sites', await ev('state.sites.length'));
await ev("(function(){state.currentId=state.sites[0].id;return 1})()");
for (const [label, item] of [['가구(TV장)','tvwall'],['가구 필름','film']]) {
  await ev(`(function(){openMatPicker({mode:'slot',space:'living',item:'${item}'});return 1})()`);
  await sleep(2600);
  console.log(label, await ev(`(function(){
    var rows = mpRows();
    var cats = {}; rows.forEach(function(m){ cats[m.category]=(cats[m.category]||0)+1 });
    var link = (state.matLink||[]).map(function(f){return f.cat}).join(',');
    var chips = [].map.call(document.querySelectorAll('.mp-fsum .m4-fchip span'),function(x){return x.textContent}).join('|');
    return JSON.stringify({scope:state.matScope, link:link, n:rows.length, cats:cats, chips:chips});
  })()`));
  await ev("(function(){document.querySelectorAll('.overlay').forEach(function(o){o.hidden=true});state.matPick=null;return 1})()");
  await sleep(300);
}
await cdp('Browser.close').catch(() => {}); ch.kill(); srv.kill(); process.exit(0);
