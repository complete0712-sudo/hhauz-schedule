// v40.33 — `항목 추가` 시 이름·종류로 자동 생성되는 `적용 조건`(자재 분류) 실측 하네스.
//   로컬 서버(가짜 Redis) + 실제 크롬(390×844)으로 3 자재 선택 화면에서 항목을 실제로 추가하고,
//   열린 자재 고르기의 적용 조건 칩·총 개수를 읽어 확인한 뒤 스크린샷을 남긴다.
//   실행: node tools/slot-auto-check.mjs
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { startApp } from '../tests/helpers/app-server.mjs';

const CHROME = '/workspace/tools/chrome/chrome-linux64/chrome';
const DBG = 9423;
const OUT = '/workspace/shots/v40.33';
fs.mkdirSync(OUT, { recursive: true });
const env = Object.assign({}, process.env, {
  LD_LIBRARY_PATH: (process.env.LD_LIBRARY_PATH || '') +
    ':/workspace/tools/chrome/deps/usr/lib/x86_64-linux-gnu:/workspace/tools/libs2/usr/lib/x86_64-linux-gnu:/workspace/tools/chrome/deps/lib/x86_64-linux-gnu'
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const app = await startApp({ env: { EDIT_PIN: '7015' } });
const post = async (path, body, token) => {
  const r = await fetch(app.url + path, { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, token ? { Authorization: 'Bearer ' + token } : {}), body: JSON.stringify(body) });
  return r.json();
};
const login = await post('/api/schedule', { action: 'login', pin: '7015' });
const T = login.token;
await post('/api/schedule', { action: 'create-site', token: T, site: { name: '두산알프하임', start: '2026-12-08', end: '2027-02-15', address: '성남시 분당구 판교역로 10', unit: '203동 1501호', viewPin: '203동 1501호' } }, T);
console.log('seed', app.url);

const chrome = spawn(CHROME, [
  '--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars',
  '--user-data-dir=/tmp/cdp-v4033', '--remote-debugging-port=' + DBG, '--window-size=390,900', 'about:blank'
], { env, stdio: ['ignore', 'ignore', 'inherit'] });

async function targets() {
  for (let i = 0; i < 120; i++) {
    try { const r = await fetch('http://127.0.0.1:' + DBG + '/json/list'); if (r.ok) return await r.json(); } catch (e) {}
    await sleep(250);
  }
  throw new Error('devtools not ready');
}
let id = 0;
function cdp(ws, method, params) {
  return new Promise((resolve, reject) => {
    const mid = ++id;
    const on = (ev) => {
      let m; try { m = JSON.parse(ev.data); } catch (e) { return; }
      if (m.id === mid) { ws.removeEventListener('message', on); m.error ? reject(new Error(method + ': ' + JSON.stringify(m.error))) : resolve(m.result); }
    };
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
  if (m.method === 'Runtime.exceptionThrown') problems.push('EXCEPTION ' + String((m.params.exceptionDetails.exception && m.params.exceptionDetails.exception.description) || m.params.exceptionDetails.text).slice(0, 300));
  if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') problems.push('CONSOLE ' + m.params.args.map((a) => a.value || a.description || '').join(' ').slice(0, 300));
});
const evalJs = async (expr) => {
  const r = await cdp(ws, 'Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) return { __err: (r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text };
  return r.result.value;
};
const j = (v) => { try { return typeof v === 'string' ? JSON.parse(v) : v; } catch (e) { return v; } };
await cdp(ws, 'Page.enable');
await cdp(ws, 'Runtime.enable');
await cdp(ws, 'Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
const shot = async (name) => {
  const cap = await cdp(ws, 'Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  fs.writeFileSync(OUT + '/' + name + '.png', Buffer.from(cap.data, 'base64'));
};
const res = [];
const ok = (n, c, x) => { res.push(!!c); console.log((c ? 'ok   ' : 'FAIL ') + n + (c ? '' : (x == null ? '' : '  → ' + String(typeof x === 'string' ? x : JSON.stringify(x)).slice(0, 500)))); };

await cdp(ws, 'Page.navigate', { url: app.url + '/admin' });
await sleep(2500);
await evalJs(`localStorage.setItem('hhauz:edit-token', ${JSON.stringify(T)}); 'ok'`);
await cdp(ws, 'Page.navigate', { url: app.url + '/admin' });
await sleep(6000);
const siteId = await evalJs(`(function(){ var s=(state.sites||[])[0]; if(!s) return ''; state.currentSiteId=s.id; try{ selectSite(s.id); }catch(e){ state.currentSiteId=s.id; } return s.id; })()`);
await sleep(1500);
await evalJs(`(async function(){ try{ await loadMaterials(); }catch(e){} return (matAll()||[]).length; })()`);
console.log('site', siteId, 'materials', await evalJs(`(matAll()||[]).length`));

/* 3 자재 선택 화면 — 공간·종류를 고른 뒤 실제로 `+ 항목 추가` 버튼을 눌러 이름을 넣는다. */
async function addByUi(space, kind, name) {
  await evalJs(`(function(){ try{ closeMatPicker(); }catch(e){} state.tab='finish'; state.finView='pick'; state.finDetail=''; state.finPick=${JSON.stringify(space)}; state.finCat=${JSON.stringify(kind)}; state.finStatus=''; render(); return 'ok'; })()`);
  await sleep(900);
  const clicked = await evalJs(`(function(){ var b=document.querySelector('.fxp-add[data-space=${JSON.stringify(space)}]'); if(!b) return 'no-add'; b.click(); return 'clicked'; })()`);
  await sleep(700);
  const typed = await evalJs(`(function(){ var i=document.getElementById('askInput'); if(!i||document.getElementById('askOverlay').hidden) return 'no-ask'; i.value=${JSON.stringify(name)}; var ok=document.querySelector('[data-act="ask-ok"]'); ok.click(); return 'ok'; })()`);
  await sleep(1500);
  return clicked + '/' + typed;
}
async function pickerState() {
  const r = await evalJs(`(function(){
    var ov = document.getElementById('matOverlay');
    var cond = Array.from(document.querySelectorAll('.m4-fchip')).map(function(b){ return b.textContent.replace(/\\s+/g,' ').trim(); });
    var cnt = document.querySelector('.mp-count');
    var rails = Array.from(document.querySelectorAll('.mp-cats .mp-cat em')).map(function(e){ return e.textContent.trim(); });
    var links = (state.matLink||[]).map(function(f){ return f.cat + (f.sub ? '/' + f.sub : '') + (f.kw ? '~' + f.kw : ''); });
    var n = 0; try { n = mpPool().length; } catch(e){}
    return JSON.stringify({ open: !!(ov && !ov.hidden), cond: cond, count: cnt ? cnt.textContent.replace(/\\s+/g,' ') : '', n: n, links: links, rails: rails.slice(0, 6), pageW: document.documentElement.scrollWidth });
  })()`);
  return j(r);
}

/* ① 현관 · 몰딩/걸레받이 → `기둥몰딩` 추가 */
console.log('\n[1] 현관 · 기둥몰딩');
console.log('click', await addByUi('entry', '몰딩/걸레받이', '기둥몰딩'));
const p1 = await pickerState();
console.log(p1);
ok('자재 고르기 열림', p1 && p1.open === true, p1);
ok('적용 조건에 몰딩 자동', p1 && (p1.cond || []).some((c) => /^몰딩/.test(c)), p1);
ok('몰딩 133종', p1 && p1.n === 133, p1);
ok('390px 가로 넘침 없음', p1 && p1.pageW <= 390, p1 && p1.pageW);
await shot('01-기둥몰딩-적용조건');

/* 저장값 확인 — 현장 저장소(site.proposal.layout)에 이름·종류·적용 조건이 남았는지 */
await evalJs(`(function(){ try{ closeMatPicker(); }catch(e){} var p=proposalOf(currentSite()); var lay=p.layout['entry']||[]; var it=null; for(var i=0;i<lay.length;i++){ if(lay[i].label==='기둥몰딩') it=lay[i]; } state.tab='finish'; state.finView='pick'; state.finDetail=''; state.finPick='entry'; state.finCat='몰딩/걸레받이'; render(); return JSON.stringify(it); })()`).then((v) => console.log('stored', v));
await sleep(900);
const card = await evalJs(`(function(){
  var cards = Array.from(document.querySelectorAll('.fxp-card[data-item]')).map(function(c){ return { label:(c.querySelector('.fxp-ct b')||{}).textContent||'', item:c.getAttribute('data-item'), act:c.getAttribute('data-act') }; });
  return JSON.stringify(cards.filter(function(c){ return c.label === '기둥몰딩'; }));
})()`);
console.log('card', card);

/* ② 저장된 항목 카드를 다시 눌러도 같은 적용 조건 */
const reopen = await evalJs(`(function(){
  var cards = Array.from(document.querySelectorAll('.fxp-card'));
  var t = null;
  for (var i=0;i<cards.length;i++){ var b=cards[i].querySelector('.fxp-ct b'); if (b && b.textContent.trim()==='기둥몰딩'){ t=cards[i]; break; } }
  if (!t) return 'no-card';
  t.click();
  return 'clicked';
})()`);
await sleep(1500);
const p2 = await pickerState();
console.log('[2] 다시 열기', reopen, p2);
ok('다시 열어도 적용 조건 몰딩', p2 && p2.open === true && (p2.cond || []).some((c) => /^몰딩/.test(c)), p2);
ok('다시 열어도 133종', p2 && p2.n === 133, p2);
await shot('02-다시열기-기둥몰딩');

/* ③ 현관 · 조명 → 콘센트·스위치도 함께 */
await evalJs(`(function(){ try{ closeMatPicker(); }catch(e){} state.tab='finish'; state.finView='pick'; state.finDetail=''; state.finPick='entry'; state.finCat='조명'; render(); return 'ok'; })()`);
await sleep(900);
const lightOpen = await evalJs(`(function(){
  var cards = Array.from(document.querySelectorAll('.fxp-card[data-item]'));
  var t = null;
  for (var i=0;i<cards.length;i++){ var b=cards[i].querySelector('.fxp-ct b'); if (b && b.textContent.trim().indexOf('조명') >= 0){ t=cards[i]; break; } }
  if (!t) return 'no-card';
  var label = (t.querySelector('.fxp-ct b')||{}).textContent;
  t.click();
  return label;
})()`);
await sleep(1800);
const p3 = await pickerState();
console.log('[3] 조명', lightOpen, p3);
ok('조명 자재선택에 조명·스위치·콘센트', p3 && (p3.links || []).length === 3 && p3.links.indexOf('switch') >= 0 && p3.links.indexOf('outlet') >= 0, p3);
ok('조명 적용 조건 칩 3개', p3 && (p3.cond || []).length === 3, p3);
ok('조명 목록 0 아님', p3 && p3.n > 0, p3);
await shot('03-조명-콘센트-스위치');

/* ④ 거실 · 필름 → `거실 필름`(공간 공통 확인) */
await evalJs(`(function(){ try{ closeMatPicker(); }catch(e){} state.tab='finish'; state.finView='pick'; state.finDetail=''; state.finPick='living'; state.finCat='필름'; render(); return 'ok'; })()`);
await sleep(900);
console.log('[4] 거실 필름', await addByUi('living', '필름', '거실 필름'));
const p4 = await pickerState();
console.log(p4);
ok('거실 필름 → 인터테리어필름 자동', p4 && (p4.links || []).indexOf('film') >= 0 && p4.n > 0, p4);
await shot('04-거실필름');

/* ⑤ 욕실 · 도기·수전 → `욕실 수전` (공간 공통 · 이름 우선) */
await evalJs(`(function(){ try{ closeMatPicker(); }catch(e){} state.tab='finish'; state.finView='pick'; state.finDetail=''; state.finPick='lbath'; state.finCat='도기·수전'; render(); return 'ok'; })()`);
await sleep(900);
console.log('[5] 욕실 수전', await addByUi('lbath', '도기·수전', '욕실 수전'));
const p5 = await pickerState();
console.log(p5);
ok('욕실 수전 → 세면·샤워 수전 216종', p5 && (p5.links || [])[0] === 'bath/세면·샤워 수전' && p5.n === 216, p5);
await shot('05-욕실수전');

console.log('\nproblems', problems.length ? problems : 'none');
const bad = res.filter((x) => !x).length;
console.log('결과', res.length - bad, '/', res.length);
await app.close();
process.exit(bad || problems.length ? 1 : 0);
