// v40.34 — 자재 선택·마감재 리스트 UI 시안 정돈(좌측 분류 레일) 실측 하네스.
//   로컬 서버(가짜 Redis) + 실제 크롬으로
//     ① 자재 고르기 390×844 : 좌측 세로 레일 · 우측 2열 카드 · 가로 넘침 0 · 하단 선택 바
//     ② 자재 라이브러리 390×844 : 같은 좌측 레일 · 2열 카드
//     ③ PC 1280×800 : 카드 규격 잘림·가로 넘침
//   실행: /workspace/.tools/node-v22.14.0-linux-x64/bin/node tools/mat34-check.mjs [space] [item]
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { startApp } from '../tests/helpers/app-server.mjs';

const CHROME = '/workspace/tools/chrome/chrome-linux64/chrome';
const DBG = 9431;
const OUT = '/workspace/shots/v40.34';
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
await post('/api/schedule', { action: 'create-site', token: T, site: { name: '미사힐즈파크', start: '2026-12-08', end: '2027-02-15', address: '하남시 미사강변대로 100', unit: '108동 1201호', viewPin: '108동 1201호' } }, T);
console.log('seed', app.url);

const chrome = spawn(CHROME, [
  '--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars',
  '--user-data-dir=/tmp/cdp-v4034', '--remote-debugging-port=' + DBG, '--window-size=390,900', 'about:blank'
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
const shot = async (name) => {
  const cap = await cdp(ws, 'Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  fs.writeFileSync(OUT + '/' + name + '.png', Buffer.from(cap.data, 'base64'));
};
const res = [];
const ok = (n, c, x) => { res.push(!!c); console.log((c ? 'ok   ' : 'FAIL ') + n + (c ? '' : (x == null ? '' : '  → ' + String(typeof x === 'string' ? x : JSON.stringify(x)).slice(0, 500)))); };
const J = (v) => { try { return typeof v === 'string' ? JSON.parse(v) : v; } catch (e) { return v; } };

await cdp(ws, 'Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
await cdp(ws, 'Page.navigate', { url: app.url + '/admin' });
await sleep(3000);
await evalJs(`localStorage.setItem('hhauz:edit-token', ${JSON.stringify(T)}); 'ok'`);
await cdp(ws, 'Page.navigate', { url: app.url + '/admin' });
await sleep(6000);

const siteId = await evalJs(`(function(){ var s=(state.sites||[])[0]; if(!s) return ''; state.currentSiteId=s.id; try{ selectSite(s.id); }catch(e){ state.currentSiteId=s.id; } return s.id; })()`);
await sleep(1200);
console.log('site', siteId);
await evalJs(`(async function(){ try{ await loadMaterials(); }catch(e){} return (matAll()||[]).length; })()`);
console.log('materials', await evalJs(`(matAll()||[]).length`));

/* ---------- ① 자재 고르기 ---------- */
const sp = process.argv[2] || 'living';
const it = process.argv[3] || 'wallpaper';
await evalJs(`(function(){ openMatPicker({ mode: 'slot', space: ${JSON.stringify(sp)}, item: ${JSON.stringify(it)} }); return 'opened'; })()`);
await sleep(1800);

const picker = J(await evalJs(`(function(){
  var r = function(e){ return e ? e.getBoundingClientRect() : null; };
  var rail = document.querySelector('.mp-rail');
  var railItems = Array.from(document.querySelectorAll('.mp-rail .mp-rcat'));
  var grid = document.querySelector('.mp-grid');
  var cards = Array.from(document.querySelectorAll('.mp-card'));
  var spaces = Array.from(document.querySelectorAll('.mp-spaces .mp-sp'));
  var head = document.querySelector('.mp-top');
  var search = document.querySelector('.mp-searchbar');
  var chips = Array.from(document.querySelectorAll('.mp-fdrop'));
  var sel = document.querySelector('.mp-selbar');
  var visible = function(e){ var b = r(e); return !!b && b.width > 0 && b.height > 0; };
  return JSON.stringify({
    railW: rail ? Math.round(r(rail).width) : 0,
    railItems: railItems.map(function(e){ return e.textContent.replace(/\\s+/g,' ').trim(); }),
    railActive: railItems.filter(function(e){ return e.classList.contains('on'); }).map(function(e){ return e.textContent.trim(); }),
    railScrollX: rail ? rail.scrollWidth - rail.clientWidth : -1,
    spaces: spaces.map(function(e){ return e.textContent.trim() + (e.classList.contains('on') ? '*' : ''); }),
    cards: cards.length,
    gridCols: grid ? getComputedStyle(grid).gridTemplateColumns : '',
    filterChips: chips.map(function(e){ return e.textContent.replace(/\\s+/g,' ').trim(); }),
    hasSearch: visible(search), hasHead: visible(head), hasSelBar: visible(sel),
    count: (document.querySelector('.mp-count') || {}).textContent || '',
    pageW: document.documentElement.scrollWidth,
    bodyW: document.body.scrollWidth,
    over: Array.from(document.querySelectorAll('.mat4.mp *')).filter(function(e){ var b = r(e); if (!b || b.right <= 391.5) return false; var p = e.parentElement; while (p) { var ox = getComputedStyle(p).overflowX; if (ox === 'auto' || ox === 'scroll') return false; p = p.parentElement; } return true; }).slice(0, 8).map(function(e){ return (e.className && String(e.className).slice(0, 40)) + '@' + Math.round(r(e).left) + '~' + Math.round(r(e).right); }),
    cardBtn: Array.from(document.querySelectorAll('.mp-card .mp-btns button')).map(function(b){ return b.textContent.trim(); }).slice(0, 4)
  });
})()`));
console.log('picker', JSON.stringify(picker));
ok('좌측 레일 있음(78~88px)', picker && picker.railW >= 74 && picker.railW <= 96, picker && picker.railW);
ok('레일 분류 5개 이상', picker && (picker.railItems || []).length >= 5, picker && picker.railItems);
ok('레일 가로 넘침 없음', picker && picker.railScrollX <= 0, picker && picker.railScrollX);
ok('공간 탭 있음', picker && (picker.spaces || []).length >= 3, picker && picker.spaces);
ok('공간 탭 활성 1개', picker && (picker.spaces || []).filter(function(s){ return String(s).slice(-1) === '*'; }).length === 1, picker && picker.spaces);
ok('2열 카드', picker && picker.cards > 0 && (picker.gridCols || '').split(' ').length === 2, picker && picker.gridCols);
ok('필터 드롭다운 칩 3개 이상', picker && (picker.filterChips || []).length >= 3, picker && picker.filterChips);
ok('검색바 노출', picker && picker.hasSearch === true);
ok('390px 가로 넘침 없음', picker && picker.pageW <= 390 && picker.bodyW <= 390, picker && picker.pageW);
ok('넘친 요소 없음', picker && (picker.over || []).length === 0, picker && picker.over);
ok('카드에 비교 버튼 없음', picker && !(picker.cardBtn || []).some(function(t){ return /비교/.test(t); }), picker && picker.cardBtn);
await shot('picker-390-' + sp + '-' + it);

/* 카드 선택 → 하단 선택 바 */
const tap = await evalJs(`(function(){
  var c = document.querySelector('.mp-card'); if (!c) return 'no-card';
  var b = c.querySelector('.mp-btns button[data-act="mat-pick"]') || c;
  b.click();
  return 'clicked';
})()`);
await sleep(900);
const bar = J(await evalJs(`(function(){
  var s = document.querySelector('.mp-selbar');
  var r = s ? s.getBoundingClientRect() : null;
  return JSON.stringify({ shown: !!s && r.height > 0, text: s ? s.textContent.replace(/\\s+/g,' ').trim().slice(0, 80) : '', bottom: r ? Math.round(window.innerHeight - r.bottom) : -1, stillOpen: !!document.querySelector('.mat4.mp') });
})()`));
console.log('selbar', tap, JSON.stringify(bar));
ok('카드 선택 시 하단 선택 바 노출', bar && bar.shown === true, bar);
ok('선택 바가 화면 아래에 붙음', bar && bar.bottom >= 0 && bar.bottom <= 24, bar && bar.bottom);
await shot('picker-390-selected');

/* 선택 적용 */
const applied = await evalJs(`(function(){
  var b = document.querySelector('.mp-selbar .mp-apply'); if (!b) return 'no-btn';
  b.click(); return 'clicked';
})()`);
await sleep(1200);
const afterApply = J(await evalJs(`(function(){
  var v = propSlotOf(proposalOf(currentSite()), ${JSON.stringify(sp)}, ${JSON.stringify(it)});
  var ov = document.getElementById('matOverlay');
  return JSON.stringify({ closed: !ov || ov.hidden, slot: v ? (v.name || v.model || 'set') : '' });
})()`));
console.log('apply', applied, JSON.stringify(afterApply));
ok('선택 적용 → 슬롯에 저장', afterApply && afterApply.slot, afterApply);
ok('선택 적용 → 창 닫힘', afterApply && afterApply.closed === true, afterApply);

/* ---------- ② 자재 라이브러리 ---------- */
await evalJs(`(function(){ try{ closeMatPicker(); }catch(e){} state.tab='materials'; render(); return 'ok'; })()`);
await sleep(1600);
const lib = J(await evalJs(`(function(){
  var r = function(e){ return e ? e.getBoundingClientRect() : null; };
  var view = document.getElementById('view');
  var rail = view ? view.querySelector('.mp-rail') : null;
  var cards = view ? view.querySelectorAll('.mp-card') : [];
  var ancScroll = function(e){ var p = e.parentElement; while (p) { var ox = getComputedStyle(p).overflowX; if (ox === 'auto' || ox === 'scroll') return true; p = p.parentElement; } return false; };
  return JSON.stringify({
    railW: rail ? Math.round(r(rail).width) : 0,
    railItems: rail ? rail.querySelectorAll('.mp-rcat').length : 0,
    cards: cards.length,
    cols: (function(){ var g = view ? view.querySelector('.mp-grid') : null; return g ? getComputedStyle(g).gridTemplateColumns : ''; })(),
    scrolls: (function(){ var sc = view ? view.querySelector('.mp-scroll') : null; return sc ? { sh: sc.scrollHeight, ch: sc.clientHeight } : null; })(),
    pageW: document.documentElement.scrollWidth,
    over: Array.from(document.querySelectorAll('#view .mat4 *')).filter(function(e){ var b = r(e); return b && b.right > 391.5 && !ancScroll(e); }).slice(0, 6).map(function(e){ return (e.className && String(e.className).slice(0, 40)) + '@' + Math.round(r(e).right); })
  });
})()`));
console.log('lib', JSON.stringify(lib));
ok('라이브러리 좌측 레일', lib && lib.railW >= 74 && lib.railItems >= 5, lib);
ok('라이브러리 2열 카드', lib && lib.cards > 0 && (lib.cols || '').split(' ').length === 2, lib);
ok('라이브러리 390px 넘침 없음', lib && lib.pageW <= 390 && (lib.over || []).length === 0, lib);
await shot('library-390');

/* ---------- ③ 마감재 리스트 → 고객 제안서 ---------- */
await evalJs(`(function(){ try{ closeMatPicker(); }catch(e){} state.tab='finish'; state.finView='pick'; render(); return 'ok'; })()`);
await sleep(1600);
const fin = J(await evalJs(`(function(){
  var b = document.querySelector('.fx-hbtn-t, [data-act="prop-open-finish"]');
  var r = b ? b.getBoundingClientRect() : null;
  return JSON.stringify({ hasBtn: !!b, label: b ? b.textContent.replace(/\\s+/g,' ').trim() : '', top: r ? Math.round(r.top) : -1, h: r ? Math.round(r.height) : 0, pageW: document.documentElement.scrollWidth });
})()`));
console.log('finish', JSON.stringify(fin));
ok('마감재 리스트 헤더에 고객 제안서 버튼', fin && fin.hasBtn === true && /제안서/.test(fin.label || ''), fin);
ok('제안서 버튼이 화면 안에 있음', fin && fin.top >= 0 && fin.top < 90, fin);
await shot('finish-390');

await evalJs(`(function(){ var b = document.querySelector('.fx-hbtn-t'); if (b) b.click(); return 'ok'; })()`);
await sleep(1800);
const prop = J(await evalJs(`(function(){
  var note = document.querySelector('.pp-note');
  var bar = document.querySelector('.winbar');
  var nr = note ? note.getBoundingClientRect() : null;
  var br = bar ? bar.getBoundingClientRect() : null;
  var pages = document.querySelectorAll('#ppStack .pp-page').length;
  var cat = document.querySelectorAll('#ppStack .pp-bcat').length;
  var other = document.querySelectorAll('#ppStack .pp-luse .pp-bcat').length;
  var sample = Array.from(document.querySelectorAll('#ppStack .pp-bcat')).slice(0, 6).map(function(e){ return e.textContent.trim(); });
  return JSON.stringify({ tab: state.tab, noteTop: nr ? Math.round(nr.top) : -1, barBottom: br ? Math.round(br.bottom) : -1,
    scrollY: Math.round(window.scrollY), pages: pages, catChips: cat + other, sample: sample,
    pageW: document.documentElement.scrollWidth });
})()`));
console.log('proposal', JSON.stringify(prop));
ok('제안서 버튼 → 고객 제안서 화면', prop && prop.tab === 'proposal', prop);
ok('제안서 안내 문구가 창 머리에 가리지 않음', prop && prop.noteTop >= prop.barBottom - 1, prop);
ok('제안서 카드에 종류 분류 칩', prop && prop.catChips > 0, prop);
ok('제안서 390px 넘침 없음', prop && prop.pageW <= 390, prop);
await shot('proposal-390');

/* ---------- ③ PC 1280×800 ---------- */
await cdp(ws, 'Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
await sleep(900);
await evalJs(`(function(){ state.tab='materials'; state.matSel=''; render(); return 'ok'; })()`);
await sleep(1400);
const pc = J(await evalJs(`(function(){
  var specs = Array.from(document.querySelectorAll('.mat4 .m4-spec')).slice(0, 40);
  var cut = specs.filter(function(e){ return e.scrollHeight > e.clientHeight + 1; });
  return JSON.stringify({ cards: document.querySelectorAll('.m4-card').length, cut: cut.length, pageW: document.documentElement.scrollWidth });
})()`));
console.log('pc1280', JSON.stringify(pc));
ok('PC 카드 규격 잘림 없음', pc && pc.cut === 0, pc);
ok('PC 가로 넘침 없음', pc && pc.pageW <= 1281, pc && pc.pageW);
await shot('pc-1280-library');

console.log('\n결과: ' + res.filter(Boolean).length + '/' + res.length + ' · 콘솔 ' + problems.length);
if (problems.length) console.log(problems.slice(0, 6).join('\n'));
ws.close(); chrome.kill('SIGKILL');
process.exit(0);
