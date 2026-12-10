// v40.79 라이브 확인 — 배포본에서 ComfyUI 연결 화면이 실제로 뜨고 버튼이 동작하는지.
//   읽기 전용: 주소를 저장하지 않는다(라이브 설정 무접촉). 연결 테스트만 실제로 눌러 본다.
//   node --experimental-websocket tools/v4079-live.mjs
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const CHROME = '/workspace/tools/chrome/chrome-linux64/chrome';
const BASE = process.env.BASE || 'https://hhauz-schedule.vercel.app';
const OUT = '/workspace/shots/v40.79-comfyui';
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const PLAN_DIR = fs.readdirSync('/workspace/handoffs').filter((d) => d.indexOf('v40-79') >= 0)[0];
const PLAN = fs.readFileSync(path.join('/workspace/handoffs', PLAN_DIR, 'plan.md'), 'utf8');
const PIN = (PLAN.match(/PIN `(\d{4,8})`/) || [])[1];
if (!PIN) { console.log('PIN 없음'); process.exit(1); }

const DBG = 9795;
const env = Object.assign({}, process.env, { LD_LIBRARY_PATH: (process.env.LD_LIBRARY_PATH || '') + ':/workspace/tools/chrome/deps/usr/lib/x86_64-linux-gnu:/workspace/tools/libs2/usr/lib/x86_64-linux-gnu:/workspace/tools/chrome/deps/lib/x86_64-linux-gnu' });
const ch = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--window-size=1460,1000', '--user-data-dir=/tmp/v4079live' + Date.now(), '--remote-debugging-port=' + DBG, 'about:blank'], { env, stdio: 'ignore' });
let tab = null;
for (let i = 0; i < 150; i++) { try { const r = await fetch('http://127.0.0.1:' + DBG + '/json/list'); if (r.ok) { tab = (await r.json()).find((x) => x.type === 'page'); break; } } catch (e) {} await sleep(200); }
const ws = new WebSocket(tab.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let seq = 0;
const cdp = (m, p) => new Promise((res, rej) => {
  const mid = ++seq;
  const on = (e) => { let j; try { j = JSON.parse(e.data); } catch (_) { return; } if (j.id === mid) { ws.removeEventListener('message', on); j.error ? rej(j.error) : res(j.result); } };
  ws.addEventListener('message', on);
  ws.send(JSON.stringify({ id: mid, method: m, params: p || {} }));
});
await cdp('Page.enable'); await cdp('Runtime.enable');
const ev = async (x) => {
  const r = await cdp('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true, userGesture: true });
  if (r.exceptionDetails) return { __err: String((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text).slice(0, 300) };
  return r.result.value;
};
const shot = async (n) => {
  const c = await cdp('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(OUT + '/' + n + '.png', Buffer.from(c.data, 'base64'));
  console.log('  shot', n);
};

try {
  await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await cdp('Page.navigate', { url: BASE + '/admin' });
  await sleep(2500);
  /* 서비스워커가 같은 판(?v=40.79)의 옛 파일을 캐시로 들고 있을 수 있다 — 확인 전에 걷어낸다. */
  await ev("(async function(){ try{ if(navigator.serviceWorker){ var rs=await navigator.serviceWorker.getRegistrations(); for(var i=0;i<rs.length;i++) await rs[i].unregister(); } if(window.caches){ var ks=await caches.keys(); for(var j=0;j<ks.length;j++) await caches.delete(ks[j]); } }catch(e){} return 1; })()");
  await cdp('Page.reload', { ignoreCache: true });
  await sleep(4500);
  await ev("(function(){var i=document.querySelector('#spPin, input[type=password]'); if(!i) return 0; i.value='" + PIN + "'; i.dispatchEvent(new Event('input',{bubbles:true})); var b=document.querySelector('[data-act=sp-pin-ok], #spGo, button[type=submit]'); if(b) b.click(); return 1})()");
  await sleep(5500);

  const version = await ev("(function(){var s=[].slice.call(document.scripts).map(function(x){return x.src}).filter(function(u){return u.indexOf('app-core')>=0})[0]||''; return s.split('?v=')[1]||'';})()");
  console.log('  라이브 판:', version);

  await ev("(function(){ state.tab='samdo'; if (typeof SAMDO!=='undefined') SAMDO.sub='start'; render(); return 1; })()");
  await sleep(2500);
  const hasCard = await ev("!!document.querySelector('[data-sdinput=\"comfy-url\"]')");
  console.log('  연결 카드:', hasCard);
  await shot('11-live-phone-start');

  /* 주소 없이 연결 테스트 → 서버가 이유를 돌려주는지 */
  await ev("(function(){var b=document.querySelector('[data-sdact=\"comfy-test\"]'); if(!b) return 0; b.scrollIntoView({block:'center'}); b.click(); return 1})()");
  await sleep(2500);
  console.log('  빈 주소 결과:', await ev("JSON.stringify(SAMDO.comfy.result || SAMDO.comfy.error || '')"));
  await shot('12-live-phone-no-url');

  /* 닿지 않는 주소 → 오프라인 표시 */
  await ev("(function(){var i=document.querySelector('[data-sdinput=\"comfy-url\"]'); i.value='https://ohau-test-not-real.trycloudflare.com'; i.dispatchEvent(new Event('input',{bubbles:true})); return 1})()");
  await sleep(300);
  await ev("(function(){var b=document.querySelector('[data-sdact=\"comfy-test\"]'); if(!b) return 0; b.click(); return 1})()");
  await sleep(9000);
  console.log('  오프라인 결과:', await ev("JSON.stringify({online:(SAMDO.comfy.result||{}).online, code:(SAMDO.comfy.result||{}).code, msg:(SAMDO.comfy.result||{}).message})"));
  await shot('13-live-phone-offline');

  /* 저장은 하지 않는다 — 입력값만 지우고 원래 화면으로 */
  await ev("(function(){var i=document.querySelector('[data-sdinput=\"comfy-url\"]'); if(i){i.value=''; i.dispatchEvent(new Event('input',{bubbles:true}));} SAMDO.comfy.result=null; render(); return 1})()");
  await sleep(800);

  await cdp('Emulation.setDeviceMetricsOverride', { width: 1440, height: 980, deviceScaleFactor: 1, mobile: false });
  await sleep(800);
  await ev("window.scrollTo({top:0})");
  await shot('14-live-pc-start');

  /* 엔진 설정의 이미지 공급자 선택지에 ComfyUI 가 있는지 */
  await ev("(function(){ SAMDO.sub='settings'; SAMDO.configLoaded=false; render(); return 1; })()");
  await sleep(2500);
  const opts = await ev("(function(){var s=document.querySelector('[data-sdinput=\"cfg-provider\"]'); if(!s) return 'none'; return [].slice.call(s.options).map(function(o){return o.text}).join(' | ');})()");
  console.log('  공급자 선택지:', opts);
  await shot('15-live-pc-settings');
  console.log('라이브 확인 완료');
} catch (e) {
  console.error(String((e && e.message) || e));
  process.exitCode = 1;
} finally {
  try { ws.close(); ch.kill(); } catch (_) {}
}
