// v40.57 — PC 현장일정에서 요약 카드가 있는지 확인
import { spawn } from 'node:child_process';
import fs from 'node:fs';
const CHROME = '/workspace/tools/chrome/chrome-linux64/chrome';
const DBG = 9861;
const BASE = 'https://hhauz-schedule.vercel.app';
const PIN = process.env.HHAUZ_PIN || '701512';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const env = Object.assign({}, process.env, { LD_LIBRARY_PATH: (process.env.LD_LIBRARY_PATH || '') + ':/workspace/tools/chrome/deps/usr/lib/x86_64-linux-gnu:/workspace/tools/libs2/usr/lib/x86_64-linux-gnu:/workspace/tools/chrome/deps/lib/x86_64-linux-gnu' });
const ch = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--window-size=1500,1000', '--user-data-dir=/workspace/tmp/v4057ag' + Date.now(), '--remote-debugging-port=' + DBG, 'about:blank'], { env, stdio: 'ignore' });
let t; for (let i = 0; i < 160; i++) { try { const r = await fetch('http://127.0.0.1:' + DBG + '/json/list'); if (r.ok) { t = await r.json(); break; } } catch (e) {} await sleep(250); }
const ws = new WebSocket(t.find((x) => x.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let id = 0;
const cdp = (m, p) => new Promise((res, rej) => { const mid = ++id; const on = (e) => { let j; try { j = JSON.parse(e.data); } catch (_) { return; } if (j.id === mid) { ws.removeEventListener('message', on); j.error ? rej(new Error(m + ': ' + JSON.stringify(j.error))) : res(j.result); } }; ws.addEventListener('message', on); ws.send(JSON.stringify({ id: mid, method: m, params: p || {} })); });
await cdp('Page.enable'); await cdp('Runtime.enable');
const ev = async (x) => { try { const r = await cdp('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); return r.exceptionDetails ? 'ERR ' + String(r.exceptionDetails.exception && r.exceptionDetails.exception.description).slice(0, 300) : r.result.value; } catch (e) { return 'NAV ' + e.message; } };
const shot = async (n) => { const c = await cdp('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync('/workspace/shots/v40.57-live/' + n + '.png', Buffer.from(c.data, 'base64')); };
await cdp('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
await cdp('Page.navigate', { url: BASE + '/admin' }); await sleep(4200);
await ev(`(function(){var i=document.querySelector('input[type=password], #spPin');if(i){i.value=${JSON.stringify(PIN)};i.dispatchEvent(new Event('input',{bubbles:true}))}var b=document.querySelector('[data-act=sp-pin-ok], #spGo, button[type=submit]');if(b)b.click();return 1})()`);
await sleep(3000);
await ev("(function(){state.tab='agenda';render();return 1})()"); await sleep(1800);
console.log(await ev("(function(){var a=document.querySelector('.ag-sum');if(!a)return 'none';var r=a.getBoundingClientRect(),c=getComputedStyle(a);return JSON.stringify({r:{t:Math.round(r.top),l:Math.round(r.left),w:Math.round(r.width),h:Math.round(r.height)},d:c.display,v:c.visibility,op:c.opacity,pos:c.position,parent:a.parentNode.className,ps:getComputedStyle(a.parentNode).display})})()"));
await shot('17-pc-agenda');
await cdp('Browser.close').catch(() => {}); ch.kill(); process.exit(0);
