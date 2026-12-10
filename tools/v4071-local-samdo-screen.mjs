// v40.71 로컬 — 더보기로 들어온 `이미지 렌더링` 화면 안에서 탭 전환·`렌더링 시작` 이 눌리는지.
// 작업을 만들지 않는다(원본 사진을 넣지 않고 시작을 눌러 '막는 이유' 안내만 확인).
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { startApp } from '../tests/helpers/app-server.mjs';

const CHROME = '/workspace/tools/chrome/chrome-linux64/chrome';
const DBG = 9591;
const OUT = '/workspace/shots/v40.71-local';
const PIN = '4030';
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const app = await startApp({ env: { EDIT_PIN: PIN } });
const env = Object.assign({}, process.env, { LD_LIBRARY_PATH: (process.env.LD_LIBRARY_PATH || '') + ':/workspace/tools/chrome/deps/usr/lib/x86_64-linux-gnu:/workspace/tools/libs2/usr/lib/x86_64-linux-gnu:/workspace/tools/chrome/deps/lib/x86_64-linux-gnu' });
const ch = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--window-size=1400,1000', '--user-data-dir=/tmp/v4071s' + Date.now(), '--remote-debugging-port=' + DBG, 'about:blank'], { env, stdio: 'ignore' });
let t = null;
for (let i = 0; i < 150; i++) { try { const r = await fetch('http://127.0.0.1:' + DBG + '/json/list'); if (r.ok) { t = await r.json(); break; } } catch (e) {} await sleep(200); }
const ws = new WebSocket(t.find((x) => x.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let id = 0;
const cdp = (m, p) => new Promise((res, rej) => { const mid = ++id; const on = (e) => { let j; try { j = JSON.parse(e.data); } catch (_) { return; } if (j.id === mid) { ws.removeEventListener('message', on); j.error ? rej(j.error) : res(j.result); } }; ws.addEventListener('message', on); ws.send(JSON.stringify({ id: mid, method: m, params: p || {} })); });
await cdp('Page.enable'); await cdp('Runtime.enable');
const errs = [];
ws.addEventListener('message', (e) => { let j; try { j = JSON.parse(e.data); } catch (_) { return; } if (j.method === 'Runtime.exceptionThrown') errs.push(String((j.params.exceptionDetails.exception && j.params.exceptionDetails.exception.description) || j.params.exceptionDetails.text).slice(0, 200)); });
const ev = async (x) => { const r = await cdp('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); return r.exceptionDetails ? { err: String((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text).slice(0, 300) } : r.result.value; };
const shot = async (n) => { const c = await cdp('Page.captureScreenshot', { format: 'png' }); const f = OUT + '/' + n + '.png'; fs.writeFileSync(f, Buffer.from(c.data, 'base64')); console.log('  shot', f); };
async function tap(sel) {
  const box = await ev("(function(){var e=document.querySelector(" + JSON.stringify(sel) + "); if(!e) return null; var r=e.getBoundingClientRect(); if(!r.width||!r.height) return {zero:1,hidden:!!e.closest('[hidden]')}; var x=r.left+r.width/2, y=r.top+r.height/2; var top=document.elementFromPoint(x,y); return {x:x,y:y,w:Math.round(r.width),h:Math.round(r.height),txt:(e.innerText||'').trim().slice(0,18),top:top?{tag:top.tagName,cls:String(top.className||'').slice(0,40),inBtn:!!(top.closest&&top.closest(" + JSON.stringify(sel) + "))}:null};})()");
  if (!box || box.zero || box.x == null) return { ok: false, why: 'no-box', box };
  await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: box.x, y: box.y, button: 'none', clickCount: 0 });
  await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: box.x, y: box.y, button: 'left', clickCount: 1 });
  await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: box.x, y: box.y, button: 'left', clickCount: 1 });
  await sleep(1000);
  box.ok = true; return box;
}
try {
  await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await cdp('Page.navigate', { url: app.url + '/admin' });
  await sleep(3200);
  await ev("(function(){var i=document.querySelector('#spPin, input[type=password]'); if(i){i.value='" + PIN + "'; i.dispatchEvent(new Event('input',{bubbles:true})); var b=document.querySelector('[data-act=sp-pin-ok], #spGo, button[type=submit]'); if(b) b.click();} return 1})()");
  await sleep(3000);
  await ev(`(async function(){
    var r = await apiPost({ action:'create-site', site:{ name:'렌더러 검증', pyeong:'24평', start:'2026-12-15', end:'2027-01-20' } });
    applyServerState(r,{force:true});
    var s=(state.sites||[]).filter(function(x){return x.name==='렌더러 검증'})[0]; if(s) state.currentId=s.id;
    state.tab='schedule'; state.subTab='tasks'; render(); return 1;
  })()`);
  await sleep(1500);
  console.log('더보기:', JSON.stringify(await tap('[data-nav=more]')));
  await sleep(700);
  console.log('이미지 렌더링:', JSON.stringify(await tap("#allList [data-act='tab']")));
  await sleep(2000);
  console.log('들어옴:', await ev("JSON.stringify({tab:state.tab, crumb:(document.querySelector('.winbar .wt')||{}).innerText, sub:SAMDO.sub})"));
  await shot('s1-start');

  /* 화면 안 탭 전환 */
  for (const [label, sel, name] of [
    ['작업 진행 현황', ".sd-tabs [data-sub='progress']", 'progress'],
    ['생성 이미지 보관함', ".sd-tabs [data-sub='gallery']", 'gallery'],
    ['현장별 이력', ".sd-tabs [data-sub='history']", 'history'],
    ['엔진 설정', ".sd-tabs [data-sub='settings']", 'settings'],
    ['렌더링 시작(탭)', ".sd-tabs [data-sub='start']", 'start-tab']
  ]) {
    const r = await tap(sel);
    const st = await ev("JSON.stringify({sub:SAMDO.sub, body:(document.querySelector('.sdwrap, .sd-body, #view')||{}).innerText?String(((document.querySelector('.sdwrap, .sd-body, #view')||{}).innerText||'').slice(0,70)):''})");
    console.log(label + ':', JSON.stringify(r), '->', st);
    await shot('s2-' + name);
  }

  /* 시작 버튼 — 원본이 없으니 '막는 이유'가 화면에 남아야 한다(작업 생성 없음) */
  const press = await tap(".sd-run, [data-sdact='start']");
  await sleep(1500);
  console.log('렌더링 시작 누름:', JSON.stringify(press));
  console.log('안내:', await ev("JSON.stringify({err:SAMDO.startError&&SAMDO.startError.code, text:(document.querySelector('.sd-warn, .sd-start-err, .sd-note')||{}).innerText})"));
  await shot('s3-start-blocked');
  /* 다른 경로 — 화면 오른쪽 아래 메뉴(☰)에서도 같은 화면으로 가는지 */
  await ev("state.tab='schedule'; state.subTab='tasks'; render(); 1");
  await sleep(1200);
  console.log('메뉴 열기:', JSON.stringify(await tap('[data-act=menu-toggle]')));
  await sleep(600);
  console.log('메뉴 항목:', await ev("JSON.stringify([].slice.call(document.querySelectorAll('#menuFabMenu [data-act=tab]')).map(function(b){return (b.innerText||'').trim()+'|tab='+b.getAttribute('data-tab')}))"));
  console.log('메뉴에서 눌러봄:', JSON.stringify(await tap("#menuFabMenu [data-tab='samdo']")));
  await sleep(1800);
  console.log('메뉴 경로 결과:', await ev("JSON.stringify({tab:state.tab, sub:SAMDO.sub, crumb:(document.querySelector('.winbar .wt')||{}).innerText})"));
  await shot('s4-samdo-from-menu');

  console.log('errors:', JSON.stringify(errs.slice(0, 6)));
} catch (e) { console.log('ERR', e && (e.message || e)); }
finally { try { ws.close(); } catch (e) {} try { ch.kill('SIGKILL'); } catch (e) {} try { await app.close(); } catch (e) {} console.log('done'); }
