// v40.34 — 라이브(hhauz-schedule.vercel.app) 실측: PIN 로그인 후 390×844 · 1280×800 스크린샷.
//   실행: /workspace/.tools/node-v22.14.0-linux-x64/bin/node tools/live-shot.mjs
import { spawn } from 'node:child_process';
import fs from 'node:fs';
/* v40.58 — 관리자 비밀번호는 코드에 적지 않는다(공개 저장소). 실행할 때 HHAUZ_PIN 환경변수로 넣는다. */
const HH_PIN = process.env.HHAUZ_PIN || '';
if (!HH_PIN) { console.error('HHAUZ_PIN 환경변수가 필요합니다'); process.exit(1); }
/* 실제 사이트(운영 데이터)를 건드리는 스크립트 — HHAUZ_LIVE=1 일 때만 돈다. */
if (process.env.HHAUZ_LIVE !== '1') { console.error('실제 사이트용입니다. HHAUZ_LIVE=1 을 함께 주어야 실행됩니다.'); process.exit(1); }

const CHROME = '/workspace/tools/chrome/chrome-linux64/chrome';
const DBG = 9461;
const BASE = 'https://hhauz-schedule.vercel.app';
const PIN = HH_PIN;
const OUT = '/workspace/shots/v40.34';
fs.mkdirSync(OUT, { recursive: true });
const env = Object.assign({}, process.env, {
  LD_LIBRARY_PATH: (process.env.LD_LIBRARY_PATH || '') +
    ':/workspace/tools/chrome/deps/usr/lib/x86_64-linux-gnu:/workspace/tools/libs2/usr/lib/x86_64-linux-gnu:/workspace/tools/chrome/deps/lib/x86_64-linux-gnu'
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const chrome = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars',
  '--user-data-dir=/tmp/cdp-live34', '--remote-debugging-port=' + DBG, '--window-size=390,900', 'about:blank'
], { env, stdio: ['ignore', 'ignore', 'inherit'] });
async function targets() {
  for (let i = 0; i < 160; i++) { try { const r = await fetch('http://127.0.0.1:' + DBG + '/json/list'); if (r.ok) return await r.json(); } catch (e) {} await sleep(250); }
  throw new Error('no devtools');
}
let id = 0;
function cdp(ws, method, params) {
  return new Promise((resolve, reject) => {
    const mid = ++id;
    const on = (ev) => { let m; try { m = JSON.parse(ev.data); } catch (e) { return; } if (m.id === mid) { ws.removeEventListener('message', on); m.error ? reject(new Error(method + ': ' + JSON.stringify(m.error))) : resolve(m.result); } };
    ws.addEventListener('message', on);
    ws.send(JSON.stringify({ id: mid, method, params: params || {} }));
  });
}
const page = (await targets()).find((t) => t.type === 'page');
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
const problems = [];
ws.addEventListener('message', (ev) => {
  let m; try { m = JSON.parse(ev.data); } catch (e) { return; }
  if (m.method === 'Runtime.exceptionThrown') problems.push('EXCEPTION ' + String((m.params.exceptionDetails.exception && m.params.exceptionDetails.exception.description) || m.params.exceptionDetails.text).slice(0, 200));
});
const evalJs = async (expr) => {
  const r = await cdp(ws, 'Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) return { __err: (r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text };
  return r.result.value;
};
await cdp(ws, 'Page.enable');
await cdp(ws, 'Runtime.enable');
const metrics = (w, h, mobile) => cdp(ws, 'Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: mobile ? 2 : 1, mobile: !!mobile });
const shot = async (name) => {
  const cap = await cdp(ws, 'Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(OUT + '/' + name + '.png', Buffer.from(cap.data, 'base64'));
};
const J = (v) => { try { return typeof v === 'string' ? JSON.parse(v) : v; } catch (e) { return v; } };
const res = [];
const ok = (n, c, x) => { res.push(!!c); console.log((c ? 'ok   ' : 'FAIL ') + n + (c ? '' : '  → ' + String(typeof x === 'string' ? x : JSON.stringify(x)).slice(0, 400))); };

await metrics(390, 844, true);
await cdp(ws, 'Page.navigate', { url: BASE + '/admin' });
await sleep(5000);
await evalJs(`(function(){ var i = document.querySelector('input[type="password"], #spPin'); if (i){ i.value = ${JSON.stringify(PIN)}; i.dispatchEvent(new Event('input', {bubbles:true})); } var b = document.querySelector('[data-act="sp-pin-ok"], #spGo, button[type="submit"]'); if (b) b.click(); return 'ok'; })()`);
await sleep(1500);
const logged = J(await evalJs(`(function(){ return JSON.stringify({ canEdit: !!state.canEdit, sites: (state.sites||[]).length, ver: (document.querySelector('script[src*="app-core"]')||{}).src || '' }); })()`));
console.log('login', JSON.stringify(logged));
ok('라이브 관리자 로그인(v40.34)', logged && logged.canEdit === true && /40\.34/.test(logged.ver || ''), logged);

/* 사이트 선택 + 자재 로드 */
await evalJs(`(function(){ var s=(state.sites||[])[0]; if(!s) return 'none'; state.currentSiteId=s.id; try{ selectSite(s.id); }catch(e){} return s.name; })()`);
await sleep(1500);
const siteName = await evalJs(`(function(){ var s=currentSite(); return s ? s.name : ''; })()`);
console.log('site', siteName);
await evalJs(`(async function(){ try{ await loadMaterials(); }catch(e){} return (matAll()||[]).length; })()`);

/* ① 공정표 */
await evalJs(`(function(){ state.tab='schedule'; state.subTab='tasks'; render(); window.scrollTo(0,0); return 'ok'; })()`);
await sleep(1800);
await shot('live-390-schedule');

/* ② 마감재 리스트 */
await evalJs(`(function(){ state.tab='finish'; state.finView='pick'; render(); window.scrollTo(0,0); return 'ok'; })()`);
await sleep(1600);
const fin = J(await evalJs(`(function(){ var b = document.querySelector('.fx-hbtn-t'); return JSON.stringify({ btn: !!b, label: b ? b.textContent.trim() : '' }); })()`));
ok('라이브 마감재 리스트 · 제안서 버튼', fin && fin.btn === true, fin);
await shot('live-390-finish');

/* ③ 자재 고르기 */
await evalJs(`(function(){ openMatPicker({ mode: 'slot', space: 'living', item: 'wallpaper' }); return 'ok'; })()`);
await sleep(1800);
const pick = J(await evalJs(`(function(){
  var rail = document.querySelector('#matSheetBody .mp-rail');
  var card = document.querySelector('#matSheetBody .mp-card');
  var sp = document.querySelectorAll('#matSheetBody .mp-spaces .mp-sp').length;
  var chips = document.querySelectorAll('#matSheetBody .mp-fdrop').length;
  return JSON.stringify({ rail: rail ? Math.round(rail.getBoundingClientRect().width) : 0, cards: document.querySelectorAll('#matSheetBody .mp-card').length,
    spaces: sp, chips: chips, pageW: document.documentElement.scrollWidth, count: (document.querySelector('#matSheetBody .mp-count')||{}).textContent || '' });
})()`));
console.log('picker', JSON.stringify(pick));
ok('라이브 자재 고르기 좌측 레일', pick && pick.rail >= 74 && pick.cards > 0, pick);
ok('라이브 자재 고르기 가로 넘침 없음', pick && pick.pageW <= 390, pick && pick.pageW);
await shot('live-390-picker');
await evalJs(`(function(){ var c = document.querySelector('#matSheetBody .mp-card'); if (c) c.click(); return 'ok'; })()`);
await sleep(900);
await shot('live-390-picker-selected');
await evalJs(`(function(){ try{ closeMatPicker(); }catch(e){} return 'ok'; })()`);
await sleep(600);

/* ④ 자재 라이브러리 */
await evalJs(`(function(){ state.tab='materials'; render(); window.scrollTo(0,0); return 'ok'; })()`);
await sleep(1600);
await shot('live-390-library');

/* ⑤ 고객 제안서 */
await evalJs(`(function(){ state.tab='proposal'; render(); window.scrollTo(0,0); return 'ok'; })()`);
await sleep(2000);
const prop = J(await evalJs(`(function(){
  var note = document.querySelector('.pp-note'); var bar = document.querySelector('.winbar');
  var nr = note ? note.getBoundingClientRect() : null; var br = bar ? bar.getBoundingClientRect() : null;
  return JSON.stringify({ pages: document.querySelectorAll('#ppStack .pp-page').length, cats: document.querySelectorAll('#ppStack .pp-bcat').length,
    noteTop: nr ? Math.round(nr.top) : -1, barBottom: br ? Math.round(br.bottom) : -1, pageW: document.documentElement.scrollWidth });
})()`));
console.log('proposal', JSON.stringify(prop));
ok('라이브 제안서 · 종류 분류 칩', prop && prop.pages > 0 && prop.cats > 0, prop);
ok('라이브 제안서 안내 문구 가림 없음', prop && prop.noteTop >= prop.barBottom - 1, prop);
await shot('live-390-proposal');

/* 뒤로가기 한 겹씩(라이브) */
await evalJs(`(function(){ state.tab='finish'; state.finView='pick'; render(); return 'ok'; })()`);
await sleep(1200);
await evalJs(`(function(){ openMatPicker({ mode: 'slot', space: 'living', item: 'wallpaper' }); return 'ok'; })()`);
await sleep(1200);
await evalJs(`(function(){ openMatDetail(document.querySelector('#matSheetBody .mp-card').getAttribute('data-id'), 'mat'); return 'ok'; })()`);
await sleep(1000);
await evalJs(`history.back(); 'ok'`); await sleep(1000);
const lb1 = J(await evalJs(`(function(){ return JSON.stringify({ pick: !document.getElementById('matOverlay').hidden, detail: !document.getElementById('matDetailOverlay').hidden }); })()`));
await evalJs(`history.back(); 'ok'`); await sleep(1000);
const lb2 = J(await evalJs(`(function(){ return JSON.stringify({ pick: !document.getElementById('matOverlay').hidden, tab: state.tab }); })()`));
ok('라이브 뒤로가기 1 → 상세만 닫힘', lb1 && lb1.detail === false && lb1.pick === true, lb1);
ok('라이브 뒤로가기 2 → 고르기 닫힘', lb2 && lb2.pick === false, lb2);
await evalJs(`(function(){ try{ closeMatPicker(); }catch(e){} return 'ok'; })()`);
await sleep(500);

/* PC 1280×800 */
await metrics(1280, 800, false);
await sleep(800);
await evalJs(`(function(){ state.tab='materials'; state.matSel=''; render(); window.scrollTo(0,0); return 'ok'; })()`);
await sleep(1600);
const pc = J(await evalJs(`(function(){ return JSON.stringify({ cards: document.querySelectorAll('.m4-card').length, pageW: document.documentElement.scrollWidth }); })()`));
ok('라이브 PC(1280) 라이브러리', pc && pc.cards > 0 && pc.pageW <= 1281, pc);
await shot('live-1280-library');
await evalJs(`(function(){ state.tab='proposal'; render(); window.scrollTo(0,0); return 'ok'; })()`);
await sleep(1800);
await shot('live-1280-proposal');
await evalJs(`(function(){ state.tab='finish'; state.finView='pick'; render(); window.scrollTo(0,0); return 'ok'; })()`);
await sleep(1600);
await shot('live-1280-finish');
await evalJs(`(function(){ openMatPicker({ mode: 'slot', space: 'living', item: 'wallpaper' }); return 'ok'; })()`);
await sleep(1600);
await shot('live-1280-picker');

console.log('\n결과: ' + res.filter(Boolean).length + '/' + res.length + ' · 예외 ' + problems.length);
if (problems.length) console.log(problems.slice(0, 5).join('\n'));
ws.close(); chrome.kill('SIGKILL');
process.exit(0);
