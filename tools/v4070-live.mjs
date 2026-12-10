// v40.70 라이브 확인 — https://hhauz-schedule.vercel.app
// 메뉴명 · 화면 제목 · 공간별 [메테리얼 적용] · 제안서 공간 줄 · 공정표 주간/월간 공정명 · 홈 카테고리 인라인 편집.
// 읽기만 한다 — 렌더링 시작·저장·아이콘 변경 같은 쓰기는 누르지 않는다.
//
//   node tools/v4070-live.mjs
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { WebSocket } from 'ws';

const BASE = 'https://hhauz-schedule.vercel.app';
const CHROME = '/workspace/tools/chrome/chrome-linux64/chrome';
const OUT = '/workspace/shots/v40.70-live/live';
const DBG = 9641;
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const PIN = process.env.HH_PIN || '';
if (!PIN) { console.log('HH_PIN 이 없습니다'); process.exit(1); }
const loginRes = await fetch(BASE + '/api/schedule', {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ action: 'login', pin: PIN })
});
const login = await loginRes.json();
const token = login.token || '';
console.log('login', loginRes.status, token ? 'ok' : JSON.stringify(login).slice(0, 200));
if (!token) process.exit(1);

const env = Object.assign({}, process.env, {
  LD_LIBRARY_PATH: (process.env.LD_LIBRARY_PATH || '') + ':/workspace/tools/chrome/deps/usr/lib/x86_64-linux-gnu:/workspace/tools/libs2/usr/lib/x86_64-linux-gnu:/workspace/tools/chrome/deps/lib/x86_64-linux-gnu'
});
const ch = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars',
  '--window-size=1500,1000', '--user-data-dir=/tmp/v4070live' + Date.now(), '--remote-debugging-port=' + DBG, 'about:blank'],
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
const shot = async (n) => { const c = await cdp('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false }); const f = OUT + '/' + n + '-' + RUN + '.png'; fs.writeFileSync(f, Buffer.from(c.data, 'base64')); console.log('  shot', f); return f; };
const fails = [];
const ok = (c, l, x) => { console.log((c ? '  PASS ' : '  FAIL ') + l + (x ? ' — ' + x : '')); if (!c) fails.push(l); };
const errors = [];
await cdp('Log.enable').catch(() => {});
ws.addEventListener('message', (e) => {
  let j; try { j = JSON.parse(e.data); } catch (_) { return; }
  if (j.method === 'Runtime.exceptionThrown') errors.push(String(j.params.exceptionDetails.text || '').slice(0, 120));
});

async function boot(w, h, mobile) {
  await cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: mobile ? 2 : 1, mobile: !!mobile });
  await cdp('Page.navigate', { url: BASE + '/admin?edit=1' });
  await sleep(1800);
  await ev('try{localStorage.setItem("hhauz:edit-token",' + JSON.stringify(token) + ');localStorage.setItem("hhauz:admin-mode","1");}catch(e){}');
  await cdp('Page.reload', {});
  await sleep(4600);
  return ev('(function(){try{return JSON.stringify({tab:state.tab,loaded:state.loaded,canEdit:state.canEdit,sites:(state.sites||[]).length,v:(document.querySelector(\'script[src*="app-core.js"]\')||{}).src})}catch(e){return "ERR "+e.message}})()');
}

console.log('\n== PC 1440 라이브 ==');
console.log('  boot', await boot(1440, 900, false));
let r = await ev(`(function(){ var n=[].map.call(document.querySelectorAll('.pcn-lb'),function(x){return x.textContent;}); return JSON.stringify(n); })()`);
ok(/이미지 렌더링/.test(r) && !/SAMDO/.test(r), 'PC 사이드바 = 이미지 렌더링', r);
r = await ev(`(function(){ var k=[].slice.call(document.querySelectorAll('.pcn-kid')); for(var i=0;i<k.length;i++){ if(/렌더링 시작/.test(k[i].textContent)){ k[i].click(); return 'clicked'; } } return 'none'; })()`);
await sleep(1200);
r = await ev(`JSON.stringify({tab:state.tab, head:(document.querySelector('.sd-hl h2')||{}).textContent||'', err:(document.querySelector('.sd-start-err')||{}).innerText||''})`);
ok(JSON.parse(r).tab === 'samdo' && /이미지 렌더링/.test(JSON.parse(r).head), '사이드바에서 화면이 열린다', r);
await shot('live-pc-samdo');

await ev(`(()=>{ state.tab='home'; render(); return 1; })()`);
await sleep(900);
r = await ev(`JSON.stringify({ cedit:document.querySelectorAll('.hm2-cedit').length })`);
ok(JSON.parse(r).cedit === 0, '홈 [편집] 알약 없음', r);
await ev(`(()=>{ var b=document.querySelector('.hm2-ct'); if(b) b.click(); return !!b; })()`);
await sleep(600);
r = await ev(`JSON.stringify({ input:!!document.getElementById('hm2Ren'), icons:document.querySelectorAll('.hm2-cin-ic').length })`);
ok(JSON.parse(r).input && JSON.parse(r).icons > 10, '이름 클릭 → 이름+아이콘 편집', r);
await shot('live-pc-home-inline');
await ev(`(()=>{ if(typeof hcInlineClose==='function') hcInlineClose(); return 1; })()`);

/* 현장 하나 — 마감재 공간 상세의 [메테리얼 적용] · 제안서 공간 줄 */
r = await ev(`(function(){ var s=(state.sites||[])[0]; if(!s) return 'none'; state.currentId=s.id; state.tab='finish'; state.finDetail=(typeof spacesOf==='function'? (spacesOf(proposalOf(s))[0]||{}).key : ''); render(); return JSON.stringify({site:s.name, space:state.finDetail}); })()`);
console.log('  site', r);
await sleep(1600);
r = await ev(`JSON.stringify({ hero:(document.querySelector('.sdm-hero-btn')||{}).textContent||'', btns:document.querySelectorAll('[data-act="sd-mat"]').length })`);
ok(JSON.parse(r).btns >= 1, '마감재 공간 상세에 [메테리얼 적용] 버튼', r);
await shot('live-pc-finish-detail');

await ev(`(()=>{ state.tab='proposal'; render(); return 1; })()`);
await sleep(1500);
r = await ev(`JSON.stringify({ n:document.querySelectorAll('.sdm-sp').length, auto:!!document.querySelector('.sdm-auto') })`);
ok(JSON.parse(r).n >= 3, '고객제안서 공간별 메테리얼 줄', r);
await shot('live-pc-proposal');

/* 공정표 — 주간·월간 공정명 · 지연 없음 */
await ev(`(()=>{ state.tab='schedule'; state.subTab='tasks'; state.ptxMode='week'; render(); return 1; })()`);
await sleep(1500);
r = await ev(`(function(){
  var ls=[].map.call(document.querySelectorAll('.ptx-bl'),function(x){return x.textContent;});
  var bars=[].map.call(document.querySelectorAll('.ptx-tr'),function(tr){var b=tr.querySelector('.ptx-bl');return b?b.textContent:'';});
  return JSON.stringify({ labels:ls, rows:bars.length, missing:bars.filter(function(x){return !x;}).length, late:/지연/.test(ls.join('|')) });
})()`);
console.log('  week', r);
ok(JSON.parse(r).late === false, '라이브 주간표에 지연 글자 없음', r);
await shot('live-pc-gantt-week');
await ev(`(()=>{ state.ptxMode='month'; render(); return 1; })()`);
await sleep(1500);
r = await ev(`(function(){
  var ls=[].map.call(document.querySelectorAll('.ptx-bl'),function(x){return x.textContent;});
  var bars=[].map.call(document.querySelectorAll('.ptx-tr'),function(tr){var b=tr.querySelector('.ptx-bl');return b?b.textContent:'';});
  return JSON.stringify({ labels:ls, rows:bars.length, missing:bars.filter(function(x){return !x;}).length, late:/지연/.test(ls.join('|')) });
})()`);
console.log('  month', r);
ok(JSON.parse(r).late === false, '라이브 월간표에 지연 글자 없음', r);
ok(JSON.parse(r).missing === 0, '라이브 월간표 모든 줄에 공정명', r);
await shot('live-pc-gantt-month');

console.log('\n== 폰 390 라이브 ==');
console.log('  boot', await boot(390, 844, true));
await ev(`(()=>{ state.tab='home'; render(); return 1; })()`);
await sleep(900);
r = await ev(`JSON.stringify({ cedit:document.querySelectorAll('.hm2-cedit').length })`);
ok(JSON.parse(r).cedit === 0, '폰 홈 [편집] 알약 없음', r);
await shot('live-m-home');
r = await ev(`(function(){ state.allMode='more'; try{ var it=allSheetItems().filter(function(x){return x&&x.act==='tab'&&x.tab==='samdo';})[0]; return JSON.stringify({label:it?it.label:''}); }catch(e){ return JSON.stringify({err:String(e&&e.message||e)}); } })()`);
ok(/이미지 렌더링/.test(JSON.parse(r).label || ''), '폰 더보기 메뉴 = 이미지 렌더링', r);
await ev(`(()=>{ state.tab='schedule'; state.subTab='tasks'; state.ptxMode='month'; render(); return 1; })()`);
await sleep(1500);
r = await ev(`(function(){
  var ls=[].map.call(document.querySelectorAll('.ptx-bl'),function(x){return x.textContent;});
  var bars=[].map.call(document.querySelectorAll('.ptx-tr'),function(tr){var b=tr.querySelector('.ptx-bl');return b?b.textContent:'';});
  return JSON.stringify({ labels:ls, missing:bars.filter(function(x){return !x;}).length, late:/지연/.test(ls.join('|')) });
})()`);
console.log('  m-month', r);
ok(JSON.parse(r).late === false && JSON.parse(r).missing === 0, '폰 월간표 — 지연 없이 모든 공정명', r);
await shot('live-m-gantt-month');

console.log('\n  page errors:', errors.length ? errors.slice(0, 5) : 'none');
ok(errors.length === 0, '라이브 화면 자바스크립트 오류 0건', errors.slice(0, 3).join(' / '));
console.log(fails.length ? 'FAIL ' + fails.length : 'ALL PASS');
try { ch.kill('SIGKILL'); } catch (e) {}
process.exit(fails.length ? 1 : 0);
