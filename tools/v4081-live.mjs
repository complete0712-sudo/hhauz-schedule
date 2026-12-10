// v40.81 라이브 확인 — 배포본이 v40.81 코드로 도는지 화면·API 로 확인한다.
//   읽기 전용: 주소를 저장하지 않고, 렌더링을 돌리지 않고, 제안서·설정을 저장하지 않는다.
//   PIN 은 환경변수로만 받는다:  LIVE_PIN=****** node tools/v4081-live.mjs
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const CHROME = '/workspace/tools/chrome/chrome-linux64/chrome';
const BASE = process.env.BASE || 'https://hhauz-schedule.vercel.app';
const OUT = '/workspace/shots/v40.81-comfyui';
const PIN = process.env.LIVE_PIN || '';
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const assert = (c, m) => { if (!c) { console.error('FAIL — ' + m); process.exitCode = 1; throw new Error(m); } };

const version = (await (await fetch(BASE + '/admin', { cache: 'no-store' })).text()).match(/app-samdo\.js\?v=([\w.]+)/);
console.log('라이브 판:', version && version[1]);
assert(version && version[1] === '40.81', '라이브가 v40.81 이 아닙니다: ' + (version && version[1]));

const appjs = await (await fetch(BASE + '/js/app-samdo.js?v=40.81', { cache: 'no-store' })).text();
for (const s of ['sdmAreaLine', 'materialMeta', '1_install_models.bat', 'modeLabel']) assert(appjs.indexOf(s) >= 0, '배포된 app-samdo.js 에 ' + s + ' 가 없습니다');
const appcss = await (await fetch(BASE + '/css/app.css?v=40.81', { cache: 'no-store' })).text();
assert(appcss.indexOf('.ppr-mbs') >= 0, '배포된 app.css 에 렌더링 방식 스타일이 없습니다');
const kit = await fetch(BASE + '/dl/OHU-comfyui-pc-kit.zip', { cache: 'no-store' });
assert(kit.ok, 'PC 키트를 내려받지 못했습니다');
const kitBytes = Buffer.from(await kit.arrayBuffer());
assert(kitBytes.length > 12000, 'PC 키트 크기가 이상합니다: ' + kitBytes.length);

/* ---------- 브라우저 ---------- */
const DBG = 9797;
const env = Object.assign({}, process.env, { LD_LIBRARY_PATH: (process.env.LD_LIBRARY_PATH || '') + ':/workspace/tools/chrome/deps/usr/lib/x86_64-linux-gnu:/workspace/tools/libs2/usr/lib/x86_64-linux-gnu:/workspace/tools/chrome/deps/lib/x86_64-linux-gnu' });
const ch = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--window-size=1500,1100', '--user-data-dir=/tmp/v4081live' + Date.now(), '--remote-debugging-port=' + DBG, 'about:blank'], { env, stdio: 'ignore' });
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
await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Log.enable');
const errs = [];
ws.addEventListener('message', (e) => {
  let j; try { j = JSON.parse(e.data); } catch (_) { return; }
  if (j.method === 'Runtime.exceptionThrown') errs.push('EXC ' + String((j.params.exceptionDetails.exception && j.params.exceptionDetails.exception.description) || j.params.exceptionDetails.text).slice(0, 200));
  if (j.method === 'Log.entryAdded' && j.params.entry.level === 'error') errs.push('ERR ' + String(j.params.entry.text).slice(0, 200));
});
const ev = async (x) => {
  const r = await cdp('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true, userGesture: true });
  if (r.exceptionDetails) return { __err: String((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text).slice(0, 300) };
  return r.result.value;
};
const shot = async (n) => { const c = await cdp('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(OUT, n + '.png'), Buffer.from(c.data, 'base64')); console.log('  shot', n); };

try {
  await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await cdp('Page.navigate', { url: BASE + '/admin' });
  await sleep(3500);
  await shot('10-live-login');

  if (PIN) {
    /* 실제 로그인 화면으로 들어간다(앱이 토큰을 저장하는 정상 경로). */
    await ev("(function(){var i=document.querySelector('#spPin, input[type=password]'); if(!i) return 0; i.value=" + JSON.stringify(PIN) + "; i.dispatchEvent(new Event('input',{bubbles:true})); var b=document.querySelector('[data-act=sp-pin-ok], #spGo, button[type=submit]'); if(b) b.click(); return 1})()");
    await sleep(3500);
    const tok = await ev("JSON.stringify({tok: !!(state.token), canEdit: !!state.canEdit})");
    console.log('  로그인 상태:', tok);
    const st = await ev("(async function(){ try { return await sdApi('GET','/status'); } catch(e){ return { __e: String((e && e.message) || e) }; } })()");
    console.log('  라이브 status:', JSON.stringify({ mode: st && st.comfyui && st.comfyui.mode, modes: st && st.comfyui && st.comfyui.modes, oneFormer: st && st.comfyui && st.comfyui.models && st.comfyui.models.oneFormer }));
    assert(st && st.comfyui && st.comfyui.mode === 'structure', '라이브 서버가 v40.81 모드 기본값을 주지 않습니다: ' + JSON.stringify(st).slice(0, 200));
    assert(st.comfyui.models && st.comfyui.models.oneFormer, '라이브 서버 모델 목록에 OneFormer 가 없습니다');

    await ev("(function(){ state.tab='samdo'; SAMDO.sub='start'; render(); return 1; })()");
    await sleep(1800);
    await ev("window.scrollTo({top:0})");
    await shot('11-live-comfy-card');
    await ev(`(function(){var b=document.querySelector('[data-sdact="comfy-guide"]'); if(b) b.click(); return 1;})()`);
    await sleep(700);
    const gtext = await ev(`(function(){var el=document.querySelector('.sd-comfy-guide'); return el?el.innerText.replace(/\\s+/g,' '):'';})()`);
    console.log('  설치 안내:', String(gtext).slice(0, 140));
    assert(String(gtext).indexOf('1_install_models.bat') >= 0, '라이브 설치 안내가 새 키트 파일명을 쓰지 않습니다');
    assert(String(gtext).indexOf('OneFormer') >= 0, '라이브 설치 안내에 OneFormer 가 없습니다');
    await shot('12-live-install-guide');
  }

  const bad = errs.filter((e) => e.indexOf('favicon') < 0);
  console.log('  브라우저 오류:', bad.length ? bad : '없음');
  console.log('라이브 확인 통과 — v' + version[1] + ' · 스크린샷 ' + OUT);
} catch (e) {
  console.error(String((e && e.message) || e));
  try { await shot('99-live-failure'); } catch (_) {}
  process.exitCode = 1;
} finally {
  try { ws.close(); ch.kill(); } catch (_) {}
}
