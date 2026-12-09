// v40.52 — 2차 점검: 실제 화면 흐름(홈→공정표→공정 팝업, 마감재→자재 고르기, 팀 캘린더, 거래처 정보)에서
//   뒤로가기(popstate)와 아래로 당겨 닫기가 되는지. 각 단계 스크린샷도 남긴다.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startApp } from '../tests/helpers/app-server.mjs';
import { createFakeRedis } from '../tests/helpers/fake-redis.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const CHROME = '/workspace/tools/chrome/chrome-linux64/chrome';
const DBG = 9595;
const OUT = '/workspace/shots/v40.52-flow';
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const base = JSON.parse(fs.readFileSync('/workspace/backups/hhauz-schedule/2026-12-09.json', 'utf8'));
const redis = await createFakeRedis();
redis.set('hhauz:state', 'V1:1:json|g=f52|rv=' + (base.rev || 788));
redis.set('hhauz:state:gf52:c0', JSON.stringify(base));
const app = await startApp({ redis, env: { EDIT_PIN: '7015' } });

const env = Object.assign({}, process.env, { LD_LIBRARY_PATH: (process.env.LD_LIBRARY_PATH || '') + ':/workspace/tools/chrome/deps/usr/lib/x86_64-linux-gnu:/workspace/tools/libs2/usr/lib/x86_64-linux-gnu:/workspace/tools/chrome/deps/lib/x86_64-linux-gnu' });
const ch = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--window-size=500,900', '--user-data-dir=/workspace/tmp/v4052k' + Date.now(), '--remote-debugging-port=' + DBG, 'about:blank'], { env, stdio: 'ignore' });
let t;
for (let i = 0; i < 120; i++) { try { const r = await fetch('http://127.0.0.1:' + DBG + '/json/list'); if (r.ok) { t = await r.json(); break; } } catch (e) {} await sleep(200); }
const ws = new WebSocket(t.find((x) => x.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let id = 0;
const cdp = (m, p) => new Promise((res, rej) => { const mid = ++id; const on = (e) => { let j; try { j = JSON.parse(e.data); } catch (_) { return; } if (j.id === mid) { ws.removeEventListener('message', on); j.error ? rej(j.error) : res(j.result); } }; ws.addEventListener('message', on); ws.send(JSON.stringify({ id: mid, method: m, params: p || {} })); });
await cdp('Page.enable'); await cdp('Runtime.enable');
let NAV = null;
const ev = async (x) => {
  try {
    const r = await cdp('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true });
    return r.exceptionDetails ? 'ERR ' + String((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text).slice(0, 200) : r.result.value;
  } catch (e) { NAV = String(e.message || e); return 'NAVIGATED'; }
};
const shot = async (n) => { try { const c = await cdp('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(OUT + '/' + n + '.png', Buffer.from(c.data, 'base64')); } catch (e) {} };
const opened = () => ev("JSON.stringify([].slice.call(document.querySelectorAll('.overlay,.sheetwrap,.pv-overlay,.tsh,.pop')).filter(function(e){return !e.hidden && e.getClientRects().length}).map(function(e){return (e.id||e.className).slice(0,40)}))");
const where = () => ev("(function(){return (typeof state!=='undefined' && document.querySelector('.app')) ? ('app:'+state.tab) : 'OUT:' + location.href.slice(0,40)})()");
const click = (sel) => ev(`(function(){var el=document.querySelector(${JSON.stringify(sel)});if(!el)return 'none';el.click();return 'ok'})()`);

await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
await cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
await cdp('Page.navigate', { url: app.url + '/admin' });
await sleep(3200);
await ev("(function(){var i=document.querySelector('input[type=password], #spPin');if(i){i.value='7015';i.dispatchEvent(new Event('input',{bubbles:true}))}var b=document.querySelector('[data-act=sp-pin-ok], #spGo, button[type=submit]');if(b)b.click();return 1})()");
await sleep(2400);

async function step(label, fn, backToo) {
  await fn();
  await sleep(900);
  const o1 = await opened();
  await shot('a-' + label);
  if (backToo) {
    await ev('history.back()');
    await sleep(900);
    console.log('▶', label.padEnd(16), '| 열림:', o1, '| 뒤로:', await opened(), '|', await where());
    await shot('b-' + label);
  } else {
    console.log('▶', label.padEnd(16), '| 열림:', o1, '|', await where());
  }
}

// 1) 카테고리 관리 시트
await step('hc', () => ev("(function(){hcOpen('');return 1})()"), true);
await ev("(function(){try{hcClose()}catch(e){}return 1})()");

// 2) 공정표 → 공정 눌러 편집 창 → 뒤로
await step('task-sheet', async () => {
  await ev("(function(){state.tab='schedule';state.subTab='tasks';render();window.scrollTo(0,0);return 1})()");
  await sleep(900);
  await click('.pt-row, [data-act="edit"]');
}, true);

// 3) 공정 편집 창을 연 뒤 아래로 당겨 닫기
await ev("(function(){try{closeEditor()}catch(e){}return 1})()");
await sleep(400);
await ev("(function(){state.tab='schedule';state.subTab='tasks';render();return 1})()");
await sleep(700);
await click('.pt-row, [data-act="edit"]');
await sleep(900);
const taskBox = await ev("(function(){var el=document.querySelector('.tsh:not([hidden]) .tsh-sheet')||document.querySelector('.tsh:not([hidden])');if(!el)return 'none';var r=el.getBoundingClientRect();return JSON.stringify({x:r.left+r.width/2,y:r.top+14})})()");
if (taskBox !== 'none') {
  const p = JSON.parse(taskBox);
  const pt = (yy) => [{ x: p.x, y: yy, radiusX: 6, radiusY: 6, force: 1 }];
  await cdp('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt(p.y) });
  for (let i = 1; i <= 8; i++) { await cdp('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pt(p.y + (150 * i) / 8) }); await sleep(16); }
  await cdp('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await sleep(800);
}
console.log('▶ 공정팝업 당겨닫기 |', await opened(), '|', await where());

// 4) 마감재 → 공간 상세 → 자재 고르기 시트
await step('finish-space', async () => {
  await ev("(function(){state.tab='finish';state.finView='space';state.finDetail='';render();return 1})()");
  await sleep(900);
  await click('.fx-spc-main');
}, true);

// 5) 마감재 공간 상세에서 '자재 고르기' 창
await step('mat-sheet', async () => {
  await ev("(function(){state.tab='finish';state.finView='space';render();return 1})()");
  await sleep(700);
  await click('.fx-spc-main');
  await sleep(900);
  await click('[data-act="mat-open"], [data-act="fin-open-slot"], .fx-slot');
}, true);

// 6) 팀 캘린더 → 일정 시트
await step('team', async () => {
  await ev("(function(){state.tab='team';render();return 1})()");
  await sleep(900);
  await click('[data-act="team-new"], .tm-add, [data-act="tm-day"]');
}, true);

// 7) 거래처 → 이름 눌러 정보 팝업
await step('contact', async () => {
  await ev("(function(){state.tab='contacts';render();return 1})()");
  await sleep(900);
  await click('[data-act="cx-open"], .cx-name, .cx-row');
}, true);

// 8) 견적서 → 새 견적서 편집 창
await step('estimate', async () => {
  await ev("(function(){state.tab='estimate';render();return 1})()");
  await sleep(900);
  await click('[data-act="est-new"], .est-new');
}, true);

await cdp('Browser.close').catch(() => {}); ch.kill();
await app.close(); await redis.close();
process.exit(0);
