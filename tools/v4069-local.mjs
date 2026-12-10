// v40.69 로컬 화면 검증 — 견적서 `집계` 탭 한 페이지 맞춤 + SAMDO AI 렌더링 화면
//
// 가짜 Redis(tests/helpers) 위에 앱 서버를 띄우고, 실제 배포와 같은 public/·api/ 를 쓴다.
// 헤드리스 크롬(CDP)으로 390×844 · 1440×900 화면을 찍고, 스크롤이 생기는지 잰다.
//
//   node tools/v4069-local.mjs [--only sum|samdo]
//
// 주의 — 실제 대표 데이터가 아니라 시험용 가짜 저장소다. 저장 버튼은 누르지 않는다.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { startApp } from '../tests/helpers/app-server.mjs';

const CHROME = '/workspace/tools/chrome/chrome-linux64/chrome';
const OUT = '/workspace/shots/v40.69-local';
const DBG = 9611;
const only = (() => { const i = process.argv.indexOf('--only'); return i > 0 ? process.argv[i + 1] : ''; })();
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const app = await startApp({ env: { EDIT_PIN: '7015', OPENAI_API_KEY: '', GEMINI_API_KEY: '' } });

async function api(method, path, token, body) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = 'Bearer ' + token;
  const res = await fetch(app.url + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  try { return JSON.parse(text); } catch (e) { return { raw: text }; }
}
const login = await api('POST', '/api/schedule', '', { action: 'login', pin: '7015' });
const token = login.token;
const made = await api('POST', '/api/schedule', token, { action: 'create-site', site: { name: '집계검증', start: '2026-12-10', end: '2026-12-20' } });
const siteId = (made.sites || []).filter((s) => s.name === '집계검증')[0].id;

const env = Object.assign({}, process.env, {
  LD_LIBRARY_PATH: (process.env.LD_LIBRARY_PATH || '') + ':/workspace/tools/chrome/deps/usr/lib/x86_64-linux-gnu:/workspace/tools/libs2/usr/lib/x86_64-linux-gnu:/workspace/tools/chrome/deps/lib/x86_64-linux-gnu'
});
const ch = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars',
  '--window-size=1500,1000', '--user-data-dir=/tmp/v4069' + Date.now(), '--remote-debugging-port=' + DBG, 'about:blank'],
{ env, stdio: 'ignore' });

let target = null;
for (let i = 0; i < 150; i++) {
  try { const r = await fetch('http://127.0.0.1:' + DBG + '/json/list'); if (r.ok) { const j = await r.json(); target = j.find((x) => x.type === 'page'); if (target) break; } } catch (e) {}
  await sleep(200);
}
if (!target) { console.log('NO CHROME'); process.exit(1); }
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let id = 0;
const cdp = (m, p) => new Promise((res, rej) => {
  const mid = ++id;
  const on = (e) => { let j; try { j = JSON.parse(e.data); } catch (_) { return; } if (j.id === mid) { ws.removeEventListener('message', on); j.error ? rej(j.error) : res(j.result); } };
  ws.addEventListener('message', on);
  ws.send(JSON.stringify({ id: mid, method: m, params: p || {} }));
});
await cdp('Page.enable'); await cdp('Runtime.enable');
const ev = async (x) => {
  const r = await cdp('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true });
  return r.exceptionDetails ? { err: String((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text).slice(0, 400) } : r.result.value;
};
const RUN = new Date().toISOString().slice(11, 19).replace(/:/g, '');
const shot = async (n) => { const c = await cdp('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false }); const f = OUT + '/' + n + '-' + RUN + '.png'; fs.writeFileSync(f, Buffer.from(c.data, 'base64')); console.log('  shot', f); };

async function viewport(w, h, mobile) {
  await cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: mobile ? 2 : 1, mobile: !!mobile });
}

async function boot(w, h, mobile) {
  await viewport(w, h, mobile);
  /* /__probe 의 인라인 스크립트는 배포와 같은 CSP 에 막힌다 — 주소를 열고 저장소에 직접 토큰을 넣은 뒤 새로고침한다. */
  await cdp('Page.navigate', { url: app.url + '/admin?edit=1' });
  await sleep(1500);
  await ev('try{localStorage.setItem("hhauz:edit-token",' + JSON.stringify(token) + ');localStorage.setItem("hhauz:admin-mode","1");}catch(e){}');
  await cdp('Page.reload', {});
  await sleep(4200);
  const st = await ev('(function(){try{return JSON.stringify({tab:state.tab,loaded:state.loaded,canEdit:state.canEdit,sites:(state.sites||[]).length})}catch(e){return "ERR "+e.message}})()');
  console.log('  boot', w + 'x' + h, st);
  return st;
}

/* 견적서: 새 견적 → 34평 기본 → 집계 탭 */
async function openSumTab() {
  await ev(`(()=>{ state.tab='estimate'; render(); return 1; })()`);
  await sleep(700);
  await ev(`(()=>{ const b=document.querySelector('[data-act="est-new"]'); if(b) b.click(); return !!b; })()`);
  await sleep(900);
  await ev(`(()=>{ const b=document.querySelector('[data-act="est-py"][data-py="34"]'); if(b) b.click(); return !!b; })()`);
  await sleep(1200);
  await ev(`(()=>{ const b=document.querySelector('.est-tabs [data-act="est-tab"][data-tab="sum"]'); if(b) b.click(); return !!b; })()`);
  await sleep(900);
}

async function measureSum(label) {
  const m = await ev(`(function(){
    var body=document.getElementById('estBody');
    var sum=document.querySelector('.est-sumtab');
    var rows=document.querySelectorAll('.est-slist .est-srow').length;
    var trs=document.querySelectorAll('.est-sumtab tbody tr').length;
    var doc=document.documentElement;
    return JSON.stringify({
      tab:(typeof EST!=='undefined'&&EST.tab)||'',
      rowsMobile:rows, rowsTable:trs,
      pageScrollH:doc.scrollHeight, viewH:window.innerHeight,
      pageOverflow:doc.scrollHeight-window.innerHeight,
      bodyScrollH:body?body.scrollHeight:0, bodyClientH:body?body.clientHeight:0,
      bodyOverflow:body?(body.scrollHeight-body.clientHeight):0,
      sumH:sum?Math.round(sum.getBoundingClientRect().height):0,
      tableWrapH:document.querySelector('.est-sumtab .est-tablewrap')?Math.round(document.querySelector('.est-sumtab .est-tablewrap').getBoundingClientRect().height):0,
      sideH:document.querySelector('.est-side')?Math.round(document.querySelector('.est-side').getBoundingClientRect().height):0,
      listVisible:document.querySelector('.est-slist')?getComputedStyle(document.querySelector('.est-slist')).display:'',
      tableVisible:document.querySelector('.est-sumtab .est-tablewrap')?getComputedStyle(document.querySelector('.est-sumtab .est-tablewrap')).display:'',
      bodyScrollH2:document.body.scrollHeight,
      htmlOverflow:getComputedStyle(document.documentElement).overflow,
      bodyOverflowY:getComputedStyle(document.body).overflowY,
      heroMini:!!document.querySelector('.est-hero-mini'),
      heroH:document.querySelector('.est-hero')?Math.round(document.querySelector('.est-hero').getBoundingClientRect().height):(document.querySelector('.est-hero-mini')?Math.round(document.querySelector('.est-hero-mini').getBoundingClientRect().height):0),
      lastBottom:Math.round((document.querySelector('.est-body').lastElementChild||document.querySelector('.est-body')).getBoundingClientRect().bottom),
      bodyTop:Math.round(document.querySelector('.est-body').getBoundingClientRect().top)
    });
  })()`);
  console.log('  measure', label, m);
  return m;
}

try {
  if (!only || only === 'sum') {
    console.log('== 견적서 집계 탭 ==');
    await boot(390, 844, true);
    await openSumTab();
    await shot('sum-390x844');
    await measureSum('390x844');

    await boot(1440, 900, false);
    await openSumTab();
    await shot('sum-1440x900');
    await measureSum('1440x900');
  }

  if (!only || only === 'samdo') {
    console.log('== SAMDO 화면 ==');
    await boot(390, 844, true);
    const r1 = await ev(`(()=>{ try{ state.tab='samdo'; render(); }catch(e){ return 'ERR '+e.message; } var b=document.querySelector('.sd'); return b? 'ok' : 'no .sd'; })()`);
    console.log('  samdo mobile', r1);
    await sleep(1200);
    await shot('samdo-390x844');
    const m1 = await ev(`(()=>JSON.stringify({h:document.documentElement.scrollHeight,v:window.innerHeight,txt:(document.querySelector('.sd-head h2')||{}).textContent||'',cards:document.querySelectorAll('.sd-card').length,err:(document.querySelector('.sd-empty b')||{}).textContent||''}))()`);
    console.log('  samdo mobile measure', m1);

    await boot(1440, 900, false);
    const r2 = await ev(`(()=>{ try{ state.tab='samdo'; render(); }catch(e){ return 'ERR '+e.message; } var b=document.querySelector('.sd'); return b? 'ok' : 'no .sd'; })()`);
    console.log('  samdo pc', r2);
    await sleep(1200);
    await shot('samdo-1440x900');
    const m2 = await ev(`(()=>JSON.stringify({h:document.documentElement.scrollHeight,v:window.innerHeight,nav:document.querySelectorAll('.pcn-menu .pcn-item').length}))()`);
    console.log('  samdo pc measure', m2);
  }
} catch (e) {
  console.log('ERR', e && e.message);
} finally {
  try { ws.close(); } catch (e) {}
  try { ch.kill('SIGKILL'); } catch (e) {}
  await app.close();
  console.log('done');
}
