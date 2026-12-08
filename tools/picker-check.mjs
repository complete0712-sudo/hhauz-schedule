// v40.32 — 자재 고르기(390px) 실측 하네스.
//   로컬 서버(가짜 Redis) + 실제 크롬으로 ① 공간·품목 슬롯 목록을 전수 열어 `총 0개`가 있는지,
//   ② 상단 현장명 잘림·검색 돋보기 겹침·브랜드 줄 노출을 수치로 확인하고 스크린샷을 남긴다.
//   실행: /workspace/.tools/node-v22.14.0-linux-x64/bin/node tools/picker-check.mjs [space] [item]
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { startApp } from '../tests/helpers/app-server.mjs';

const CHROME = '/workspace/tools/chrome/chrome-linux64/chrome';
const DBG = 9411;
const OUT = '/workspace/shots/v40.32';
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
await post('/api/schedule', { action: 'create-site', token: T, site: { name: '미사힐즈파크', start: '2026-12-01', end: '2026-12-30', address: '하남시 미사강변대로 100', unit: '108동 1201호' } }, T);
for (const ev of [
  { title: '도배팀 하자 보수', start: '2026-12-10', end: '2026-12-12', label: '도배', members: ['김강민'] },
  { title: '전기 하자 보수', start: '2026-12-15', end: '2026-12-16', label: '전기', members: ['김강민'] },
  { title: '미사힐즈파크 준공', start: '2026-12-22', end: '2026-12-23', label: '준공', members: ['김강민'] }
]) await post('/api/schedule', { action: 'save-team-event', token: T, event: ev }, T);
console.log('seed', app.url);

const chrome = spawn(CHROME, [
  '--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars',
  '--user-data-dir=/tmp/cdp-v4032b', '--remote-debugging-port=' + DBG, '--window-size=390,900', 'about:blank'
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
await cdp(ws, 'Page.enable');
await cdp(ws, 'Runtime.enable');
await cdp(ws, 'Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
const shot = async (name) => {
  const cap = await cdp(ws, 'Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
  fs.writeFileSync(OUT + '/' + name + '.png', Buffer.from(cap.data, 'base64'));
};
const res = [];
const ok = (n, c, x) => { res.push(!!c); console.log((c ? 'ok   ' : 'FAIL ') + n + (c ? '' : (x == null ? '' : '  → ' + String(typeof x === 'string' ? x : JSON.stringify(x)).slice(0, 400)))); };

await cdp(ws, 'Page.navigate', { url: app.url + '/admin' });
await sleep(3000);
await evalJs(`localStorage.setItem('hhauz:edit-token', ${JSON.stringify(T)}); 'ok'`);
await cdp(ws, 'Page.navigate', { url: app.url + '/admin' });
await sleep(6000);

// 사이트 선택
const siteId = await evalJs(`(function(){ var s=(state.sites||[])[0]; if(!s) return ''; state.currentSiteId=s.id; try{ selectSite(s.id); }catch(e){ state.currentSiteId=s.id; } return s.id; })()`);
await sleep(1500);
console.log('site', siteId);

// 자재 카탈로그 로드
await evalJs(`(async function(){ try{ await loadMaterials(); }catch(e){} return (matAll()||[]).length; })()`);
const matN = await evalJs(`(matAll()||[]).length`);
console.log('materials', matN);

// 모든 공간·품목 슬롯을 열어 개수 세기
const spaces = await evalJs(`JSON.stringify(spacesOf(proposalOf(currentSite())).map(function(sp){ return {key: sp.key, ko: sp.ko}; }))`);
const spaceList = JSON.parse(spaces || '[]');
const audit = [];
for (const sp of spaceList) {
  const items = await evalJs(`JSON.stringify(slotsOf(proposalOf(currentSite()), propSpaceOf(${JSON.stringify(sp.key)})).map(function(it){ return it[0]; }))`);
  for (const item of JSON.parse(items || '[]')) {
    const r = await evalJs(`(function(){
      openMatPicker({ mode: 'slot', space: ${JSON.stringify(sp.key)}, item: ${JSON.stringify(item)} });
      var n = 0; try { n = mpPool().length; } catch(e){}
      var f = (function(){ try { return (state.matLink||[]).map(function(x){ return x.cat + (x.sub ? '/' + x.sub : '') + (x.kw ? '~' + x.kw : ''); }).join(' , '); } catch(e){ return ''; } })();
      var note = state.mpEmptyNote || '';
      closeMatPicker();
      return JSON.stringify({ n: n, f: f, note: note });
    })()`);
    let o = r;
    try { o = typeof r === 'string' ? JSON.parse(r) : r; } catch (e) {}
    audit.push({ space: sp.key, ko: sp.ko, item, n: o && o.n, f: o && o.f, note: o && o.note });
  }
}
const zeros = audit.filter((a) => !a.n);
console.log('slots', audit.length, 'zero', zeros.length);
if (zeros.length) console.log(JSON.stringify(zeros, null, 1));

// 실제 화면: 거실욕실 · 샤워기
const sp = process.argv[2] || 'lbath';
const it = process.argv[3] || 'shower';
const open = await evalJs(`(function(){
  openMatPicker({ mode: 'slot', space: ${JSON.stringify(sp)}, item: ${JSON.stringify(it)} });
  return 'opened';
})()`);
await sleep(1600);
const m = await evalJs(`(function(){
  var top = document.querySelector('.mp-top');
  var ttl = document.querySelector('.mp-ttl b');
  var ic = document.querySelector('.mp-searchbar .fxi');
  var inp = document.querySelector('.mp-searchbar input');
  var brd = document.querySelector('.mp-brands');
  var tot = document.querySelector('.mp-count');
  var hero = document.querySelector('.mp-hero');
  var gate = document.querySelector('.mp-gate');
  var r = function(e){ return e ? e.getBoundingClientRect() : null; };
  var tb = r(ttl), ib = r(ic), nb = r(inp), bb = r(brd), tp = r(top);
  var cards = Array.from(document.querySelectorAll('.mp-bcard'));
  var names = cards.map(function(c){ var b=c.querySelector('b'); var nr=b?b.getBoundingClientRect():null; return { t:(b?b.textContent:'') , w: nr?Math.round(nr.width):0, sw: b?b.scrollWidth:0 }; });
  return JSON.stringify({
    count: tot ? tot.textContent.replace(/\\s+/g,' ') : '',
    brands: cards.length,
    brandOverflow: names.filter(function(x){ return x.sw > x.w + 1; }).map(function(x){ return x.t; }),
    titleClipped: tb ? (tb.top - tp.top < 2 || ttl.scrollHeight > ttl.clientHeight + 1) : null,
    titleGap: tb ? Math.round(tb.top - tp.top) : null,
    iconGap: (ib && nb) ? Math.round(nb.left + parseFloat(getComputedStyle(inp).paddingLeft) - (ib.left + ib.width)) : null,
    dbg: (function(){ var cs=getComputedStyle(ic); return { pos: cs.position, left: cs.left, w: Math.round(ib.width), il: Math.round(ib.left), nl: Math.round(nb.left), pl: getComputedStyle(inp).paddingLeft }; })(),
    hero: !!hero, gate: !!gate,
    brandRowH: bb ? Math.round(bb.height) : 0,
    pageW: document.documentElement.scrollWidth,
    pop: Array.from(document.querySelectorAll('.pop-rank')).slice(0,6).map(function(e){ return e.textContent.trim(); })
  });
})()`);
console.log('picker', m);
const mj = typeof m === 'string' ? JSON.parse(m) : m;
ok('히어로 배너 제거', mj && mj.hero === false, mj);
ok('검수 안내 바 제거', mj && mj.gate === false, mj);
ok('브랜드 줄 노출(2개 이상)', mj && mj.brands >= 2, mj);
ok('브랜드 이름 잘림 없음', mj && (mj.brandOverflow || []).length === 0, mj);
ok('현장명 잘림 없음', mj && mj.titleClipped === false, mj);
ok('돋보기와 글자 겹침 없음(간격 6px 이상)', mj && mj.iconGap >= 6, mj);
ok('목록 총 개수 0 아님', mj && !/총\s*0개/.test(mj.count), mj);
ok('390px 가로 넘침 없음', mj && mj.pageW <= 390, mj);
await shot('picker-' + sp + '-' + it);

// 브랜드 카드 클릭 → 종류 탭
const brandClick = await evalJs(`(function(){
  var c = document.querySelector('.mp-bcard'); if (!c) return 'no-card';
  var name = c.getAttribute('data-brand');
  c.click();
  return name;
})()`);
await sleep(1200);
const after = await evalJs(`(function(){
  var f = document.getElementById('matFilterOverlay');
  var tabs = Array.from(document.querySelectorAll('.mpf2-tab')).map(function(t){ return t.textContent.trim() + (t.classList.contains('on') ? '*' : ''); });
  var rows = document.querySelectorAll('.mpf2-card, .mpf2-row').length;
  return JSON.stringify({ open: !!(f && !f.hidden), tabs: tabs.join(' '), rows: rows, brand: state.matBrand });
})()`);
console.log('brand-click', brandClick, after);
const aj = typeof after === 'string' ? JSON.parse(after) : after;
ok('브랜드 카드 클릭 → 종류 창 열림', aj && aj.open === true, aj);
ok('브랜드로 걸러짐', aj && aj.brand === brandClick, aj);
await shot('picker-brand-click');

/* 팀 캘린더 — 390px 막대 글씨가 잘리지 않는지 */
await evalJs(`(function(){ try{ closeMatFilter(); }catch(e){} try{ closeMatPicker(); }catch(e){} if (typeof state.teamMonth==='undefined') state.teamMonth=''; state.teamAnchor='2026-12-01'; state.teamView='month'; state.tab='team'; render(); return 'ok'; })()`);
await sleep(1200);
const team = await evalJs(`(function(){
  var bars = Array.from(document.querySelectorAll('.tm-cal .cal-span b'));
  var out = bars.slice(0, 12).map(function(b){
    var r = b.getBoundingClientRect();
    var cs = getComputedStyle(b);
    return { t: b.textContent.slice(0, 24), h: Math.round(r.height), sh: b.scrollHeight, ch: b.clientHeight, fs: cs.fontSize };
  });
  return JSON.stringify({ n: bars.length, bars: out, pageW: document.documentElement.scrollWidth });
})()`);
console.log('team', team);
const tj = typeof team === 'string' ? JSON.parse(team) : team;
const clipped = (tj && tj.bars || []).filter((b) => b.ch > 0 && b.sh > b.ch + 1);
ok('팀 캘린더 글자 잘림 없음', tj && tj.n > 0 && clipped.length === 0, { clipped, sample: (tj.bars || []).slice(0, 5) });
ok('팀 캘린더 가로 넘침 없음', tj && tj.pageW <= 390, tj && tj.pageW);
await shot('team-390');

/* 마감재 리스트(공간별 카테고리 이름이 `마감` → `몰딩/걸레받이` 인지) */
const finTab = await evalJs(`(function(){ state.tab='finish'; render(); return 'ok'; })()`);
await sleep(1200);
const catNames = await evalJs(`(function(){
  var names = Array.from(document.querySelectorAll('.fx-cat-t, .fx-grp-n, .fxp-k b')).map(function(e){ return e.textContent.replace(/\\s+/g,' ').trim(); });
  var hit = names.filter(function(n){ return n.split(' ').indexOf('마감') >= 0 || /마감$/.test(n); });
  return JSON.stringify({ cats: names.slice(0, 12), oldNames: hit, hasNew: names.join('|').indexOf('몰딩/걸레받이') >= 0 });
})()`);
console.log('finish', catNames);
await shot('finish-390');

// 공통 현장명 잘림: 상단 y 값
/* PC(1280) — 마감재 카드 규격이 잘리지 않는지 */
await cdp(ws, 'Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
await sleep(800);
await evalJs(`(function(){ state.tab='materials'; state.matSel=''; render(); return 'ok'; })()`);
await sleep(1500);
const pc = await evalJs(`(function(){
  var specs = Array.from(document.querySelectorAll('.m4-card .m4-spec, .mat4 .m4-spec')).slice(0, 40);
  var cut = specs.filter(function(e){ return e.scrollHeight > e.clientHeight + 1; }).map(function(e){ return e.textContent.slice(0, 40); });
  return JSON.stringify({ cards: document.querySelectorAll('.m4-card').length, specs: specs.length, cut: cut.slice(0, 6), pageW: document.documentElement.scrollWidth });
})()`);
console.log('pc', pc);
const pcj = typeof pc === 'string' ? JSON.parse(pc) : pc;
ok('PC(1280) 카드 규격 잘림 없음', pcj && pcj.cut.length === 0, pcj);
ok('PC(1280) 가로 넘침 없음', pcj && pcj.pageW <= 1281, pcj);
await shot('pc-1280-cards');

console.log('\n결과: ' + res.filter(Boolean).length + '/' + res.length + ' · 슬롯 ' + audit.length + '개 중 0건 ' + zeros.length + ' · 콘솔 ' + problems.length);
if (problems.length) console.log(problems.slice(0, 6).join('\n'));
fs.writeFileSync(OUT + '/slot-audit.json', JSON.stringify(audit, null, 1));
ws.close(); chrome.kill('SIGKILL');
process.exit(0);
