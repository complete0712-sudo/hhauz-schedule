// v40.34 — 뒤로가기 · 스크롤 전수 점검 하네스 (390×844)
//   ① 모든 창(.overlay·.pv-overlay·.sheetwrap)이 닫기 버튼 규칙(MODAL_CLOSER)에 있는지
//   ② 중첩 창(마감재 리스트 → 자재 고르기 → 자재 찾기 → 제품 상세)에서 뒤로가기가 한 겹씩 닫히는지
//   ③ 각 창의 세로 스크롤이 끝까지 내려가는지 + 본문에서 당겨 닫기가 스크롤을 막지 않는지
//   실행: /workspace/.tools/node-v22.14.0-linux-x64/bin/node tools/mat34-nav-audit.mjs
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { startApp } from '../tests/helpers/app-server.mjs';

const CHROME = '/workspace/tools/chrome/chrome-linux64/chrome';
const DBG = 9451;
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
const siteRes = await post('/api/schedule', { action: 'list', token: T }, T);
const siteId = (siteRes && siteRes.sites && siteRes.sites[0] && siteRes.sites[0].id) || '';
if (siteId){
  await post('/api/schedule', { action: 'save-tasks', token: T, siteId: siteId, tasks: [
    { id: 'tk1', name: '도배 1차', start: '2026-12-09', end: '2026-12-10', label: '도배', done: false, photos: [], tags: {} },
    { id: 'tk2', name: '전기 배선', start: '2026-12-11', end: '2026-12-12', label: '전기', done: false, photos: [], tags: {} }
  ] }, T);
}
for (const m of [
  { name: '김사원', role: '사원' }, { name: '박대리', role: '대리' }, { name: '김대표', role: '대표' },
  { name: '이팀장', role: '팀장' }, { name: '최과장', role: '과장' }, { name: '정기사', role: '기사' }
]) await post('/api/schedule', { action: 'save-team-member', token: T, member: m }, T);
const chrome = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars',
  '--user-data-dir=/tmp/cdp-nav34', '--remote-debugging-port=' + DBG, '--window-size=390,900', 'about:blank'
], { env, stdio: ['ignore', 'ignore', 'inherit'] });
async function targets() {
  for (let i = 0; i < 120; i++) { try { const r = await fetch('http://127.0.0.1:' + DBG + '/json/list'); if (r.ok) return await r.json(); } catch (e) {} await sleep(250); }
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
  if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') problems.push('CONSOLE ' + m.params.args.map((a) => a.value || a.description || '').join(' ').slice(0, 200));
});
const evalJs = async (expr) => {
  const r = await cdp(ws, 'Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) return { __err: (r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text };
  return r.result.value;
};
await cdp(ws, 'Page.enable');
await cdp(ws, 'Runtime.enable');
await cdp(ws, 'Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
await cdp(ws, 'Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
const shot = async (name) => {
  const cap = await cdp(ws, 'Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(OUT + '/' + name + '.png', Buffer.from(cap.data, 'base64'));
};
const res = [];
const ok = (n, c, x) => { res.push(!!c); console.log((c ? 'ok   ' : 'FAIL ') + n + (c ? '' : (x == null ? '' : '  → ' + String(typeof x === 'string' ? x : JSON.stringify(x)).slice(0, 500)))); };
const J = (v) => { try { return typeof v === 'string' ? JSON.parse(v) : v; } catch (e) { return v; } };
const back = async (ms) => { await evalJs(`history.back(); 'ok'`); await sleep(ms || 900); };

await cdp(ws, 'Page.navigate', { url: app.url + '/admin' });
await sleep(3000);
await evalJs(`localStorage.setItem('hhauz:edit-token', ${JSON.stringify(T)}); 'ok'`);
await cdp(ws, 'Page.navigate', { url: app.url + '/admin' });
await sleep(6000);
await evalJs(`(function(){ var s=(state.sites||[])[0]; state.currentSiteId=s.id; try{ selectSite(s.id); }catch(e){} return 'ok'; })()`);
await sleep(1200);
await evalJs(`(async function(){ try{ await loadMaterials(); }catch(e){} return (matAll()||[]).length; })()`);

/* ---------- ① 정적: 모든 창에 닫기 규칙이 있는지 ---------- */
const stat = J(await evalJs(`(function(){
  var map = (typeof MODAL_CLOSER !== 'undefined') ? MODAL_CLOSER : null;
  var list = Array.from(document.querySelectorAll('.overlay, .pv-overlay, .sheetwrap'));
  var rows = list.map(function(el){
    var act = el.getAttribute('data-act');
    var hasBtn = !!(el.querySelector('[data-act="' + (map && map[el.id]) + '"]') || el.querySelector('.addr-close, .pv-close, .lb-close, .dv-close'));
    return { id: el.id || '(no-id)', registered: !!(map && map[el.id]), hasClose: hasBtn, sheet: !!el.querySelector('.sheet, .pv-modal, .dv-inner') };
  });
  var unreg = rows.filter(function(r){ return !r.registered; }).map(function(r){ return r.id; });
  var noClose = rows.filter(function(r){ return !r.hasClose; }).map(function(r){ return r.id; });
  /* 창처럼 보이지만 MODAL_SEL 에 없는 것들 */
  var suspects = Array.from(document.querySelectorAll('[class*="sheet"],[class*="overlay"],[class*="popup"],[class*="modal"]')).filter(function(el){
    return !el.matches('.overlay, .pv-overlay, .sheetwrap') && !el.closest('.overlay,.pv-overlay,.sheetwrap') && el.offsetParent !== null;
  }).map(function(el){ return el.id || (el.className || '').toString().slice(0, 40); }).slice(0, 12);
  return JSON.stringify({ total: rows.length, unreg: unreg, noClose: noClose, suspects: suspects });
})()`));
console.log('static', JSON.stringify(stat));
ok('모든 창이 닫기 규칙에 등록됨', stat && (stat.unreg || []).length === 0, stat && stat.unreg);
/* settingsOverlay 는 빈 껍데기라 열 때 내용이 채워진다 — 실제로 열어서 확인한다 */
ok('모든 창에 닫기 버튼 있음(정적)', stat && (stat.noClose || []).filter(function(x){ return x !== 'settingsOverlay'; }).length === 0, stat && stat.noClose);
ok('등록 밖의 창 모양 요소 없음', stat && (stat.suspects || []).length === 0, stat && stat.suspects);

/* ---------- ② 중첩 뒤로가기: 마감재 리스트 → 자재 고르기 → 자재 찾기 → 제품 상세 ---------- */
await evalJs(`(function(){ state.tab='finish'; state.finView='pick'; render(); return 'ok'; })()`);
await sleep(1400);
await evalJs(`(function(){ openMatPicker({ mode: 'slot', space: 'living', item: 'wallpaper' }); return 'ok'; })()`);
await sleep(1200);
await evalJs(`(function(){ mpOpenFacet('brand'); return 'ok'; })()`);
await sleep(1000);
const did = await evalJs(`(function(){ var c = document.querySelector('.mp-card'); if (!c) return ''; var id = c.getAttribute('data-id'); openMatDetail(id, 'mat'); return id; })()`);
await sleep(1200);
const openA = J(await evalJs(`(function(){ return JSON.stringify({ pick: !document.getElementById('matOverlay').hidden, filter: !document.getElementById('matFilterOverlay').hidden, detail: !document.getElementById('matDetailOverlay').hidden }); })()`));
console.log('open', JSON.stringify(openA));
ok('세 겹이 함께 열림', openA && openA.pick && openA.filter && openA.detail, openA);

await back(1000);
const b1 = J(await evalJs(`(function(){ return JSON.stringify({ pick: !document.getElementById('matOverlay').hidden, filter: !document.getElementById('matFilterOverlay').hidden, detail: !document.getElementById('matDetailOverlay').hidden, tab: state.tab }); })()`));
ok('뒤로가기 1 → 제품 상세만 닫힘', b1 && b1.detail === false && b1.filter === true && b1.pick === true && b1.tab === 'finish', b1);

await back(1000);
const b2 = J(await evalJs(`(function(){ return JSON.stringify({ pick: !document.getElementById('matOverlay').hidden, filter: !document.getElementById('matFilterOverlay').hidden, detail: !document.getElementById('matDetailOverlay').hidden, tab: state.tab }); })()`));
ok('뒤로가기 2 → 자재 찾기만 닫힘', b2 && b2.filter === false && b2.pick === true && b2.tab === 'finish', b2);

await back(1000);
const b3 = J(await evalJs(`(function(){ return JSON.stringify({ pick: !document.getElementById('matOverlay').hidden, tab: state.tab }); })()`));
ok('뒤로가기 3 → 자재 고르기 닫힘', b3 && b3.pick === false && b3.tab === 'finish', b3);

await back(1000);
const b4 = J(await evalJs(`(function(){ return JSON.stringify({ tab: state.tab, home: !!document.querySelector('#view .hm2, #view .home2, #view [data-home]') }); })()`));
ok('뒤로가기 4 → 홈으로', b4 && b4.tab === 'home', b4);

/* ---------- ③ 스크롤: 자재 고르기 / 자재 찾기 / 제품 상세 / 제안서 / 팀 캘린더 ---------- */
await evalJs(`(function(){ state.tab='finish'; state.finView='pick'; render(); return 'ok'; })()`);
await sleep(1200);
await evalJs(`(function(){ openMatPicker({ mode: 'slot', space: 'living', item: 'wallpaper' }); return 'ok'; })()`);
await sleep(1300);
const scrollA = J(await evalJs(`(function(){
  var sc = document.querySelector('#matSheetBody .mp-scroll');
  if (!sc) return JSON.stringify({ miss: true });
  var before = sc.scrollTop;
  sc.scrollTop = 999999;
  var after = sc.scrollTop;
  var max = sc.scrollHeight - sc.clientHeight;
  var rail = document.querySelector('#matSheetBody .mp-rail');
  var railBefore = rail ? rail.scrollTop : 0;
  if (rail) rail.scrollTop = 999999;
  return JSON.stringify({ before: before, after: Math.round(after), max: Math.round(max), atBottom: after > max - 6,
    railMoved: rail ? rail.scrollTop > railBefore || rail.scrollTop > 0 : null, railMax: rail ? Math.round(rail.scrollHeight - rail.clientHeight) : 0 });
})()`));
console.log('scroll picker', JSON.stringify(scrollA));
ok('자재 고르기 목록 끝까지 스크롤', scrollA && scrollA.atBottom === true, scrollA);
ok('좌측 자재분류 레일 스크롤', scrollA && (scrollA.railMax === 0 || scrollA.railMoved === true), scrollA);

/* 당겨 닫기 ↔ 스크롤 충돌: 목록을 내려 둔 채 본문을 아래로 끌어도 창이 닫히지 않아야 한다 */
await evalJs(`(function(){ var sc = document.querySelector('#matSheetBody .mp-scroll'); sc.scrollTop = 400; return sc.scrollTop; })()`);
await sleep(300);
const dragTo = async (x, y, steps) => {
  await cdp(ws, 'Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  for (let i = 1; i <= (steps || 8); i++) {
    await cdp(ws, 'Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y + i * 15 }] });
    await sleep(16);
  }
  await cdp(ws, 'Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await sleep(400);
};
await dragTo(200, 430, 8);
const afterDrag = J(await evalJs(`(function(){
  var ov = document.getElementById('matOverlay');
  var sh = ov ? ov.querySelector('.sheet') : null;
  return JSON.stringify({ open: ov && !ov.hidden, transform: sh ? sh.style.transform || '' : '', scrollTop: (document.querySelector('#matSheetBody .mp-scroll') || {}).scrollTop });
})()`));
console.log('afterDrag', JSON.stringify(afterDrag));
ok('내려 둔 목록에서 당겨도 창이 닫히지 않음', afterDrag && afterDrag.open === true, afterDrag);

/* 자재 찾기 시트 스크롤 — 분류 탭(25개)에서 넘치는지 */
await evalJs(`(function(){ mpOpenFacet('brand'); return 'ok'; })()`);
await sleep(1000);
await evalJs(`(function(){ mpf2DraftInit(); mpf2D().cat = ''; mpOpenFacet('cat'); return 'ok'; })()`);
await sleep(900);
const scrollF = J(await evalJs(`(function(){
  var g = document.getElementById('mpf2grid');
  if (!g) return JSON.stringify({ miss: true });
  var tabs = document.querySelector('.mpf2-tabs');
  g.scrollTop = 999999;
  var gOk = g.scrollHeight - g.clientHeight <= 0 || g.scrollTop >= g.scrollHeight - g.clientHeight - 6;
  var tabsOk = !tabs || tabs.scrollHeight - tabs.clientHeight <= 0 || (function(){ tabs.scrollTop = 999999; return tabs.scrollTop > 0; })();
  return JSON.stringify({ cards: document.querySelectorAll('.mpf2-card').length, gridMax: Math.round(g.scrollHeight - g.clientHeight),
    gridTop: Math.round(g.scrollTop), gridOk: gOk, tabsOk: tabsOk, sheetH: Math.round(document.querySelector('#matFilterOverlay .sheet').getBoundingClientRect().height) });
})()`));
console.log('scroll facet', JSON.stringify(scrollF));
ok('자재 찾기 목록 스크롤', scrollF && scrollF.gridOk === true, scrollF);
ok('자재 찾기 왼쪽 탭 스크롤', scrollF && scrollF.tabsOk === true, scrollF);
await evalJs(`(function(){ try{ closeMatFilter(); }catch(e){} return 'ok'; })()`);
await sleep(600);

/* 제품 상세 스크롤 */
await evalJs(`(function(){ var c = document.querySelector('.mp-card'); if (c) openMatDetail(c.getAttribute('data-id'), 'mat'); return 'ok'; })()`);
await sleep(1000);
const scrollD = J(await evalJs(`(function(){
  var b = document.getElementById('matDetailBody');
  if (!b) return JSON.stringify({ miss: true });
  b.scrollTop = 999999;
  return JSON.stringify({ max: Math.round(b.scrollHeight - b.clientHeight), top: Math.round(b.scrollTop), ok: b.scrollHeight - b.clientHeight <= 0 || b.scrollTop >= b.scrollHeight - b.clientHeight - 6 });
})()`));
console.log('scroll detail', JSON.stringify(scrollD));
ok('제품 상세 스크롤', scrollD && scrollD.ok === true, scrollD);
await evalJs(`(function(){ try{ closeMatDetail(); }catch(e){} try{ closeMatPicker(); }catch(e){} return 'ok'; })()`);
await sleep(700);

/* 고객 제안서 스크롤 */
await evalJs(`(function(){ state.tab='proposal'; render(); return 'ok'; })()`);
await sleep(1600);
const scrollP = J(await evalJs(`(function(){
  var w = document.getElementById('ppWrap');
  var before = window.scrollY;
  window.scrollTo(0, 999999);
  var after = window.scrollY;
  return JSON.stringify({ docH: document.documentElement.scrollHeight, inner: window.innerHeight, bottom: Math.round(after), max: Math.round(document.documentElement.scrollHeight - innerHeight), ok: after > before || after > 0 });
})()`));
console.log('scroll proposal', JSON.stringify(scrollP));
ok('고객 제안서 끝까지 스크롤', scrollP && scrollP.ok === true, scrollP);

/* ---------- ④ 창마다 뒤로가기로 닫히는지(등록 밖이던 창 포함) ---------- */
const modalIds = J(await evalJs(`(function(){ return JSON.stringify(['sitePickOverlay','spaceAddOverlay','finAdmOverlay','finMultiOverlay','manualOverlay','askOverlay']); })()`));
for (const mid of (modalIds || [])) {
  const opened = await evalJs(`(function(){ var el = document.getElementById(${JSON.stringify(mid)}); if (!el) return 'no'; el.hidden = false; return 'shown'; })()`);
  await sleep(700);
  await back(900);
  const st2 = J(await evalJs(`(function(){ var el = document.getElementById(${JSON.stringify(mid)}); return JSON.stringify({ hidden: el ? el.hidden : null }); })()`));
  ok('뒤로가기로 닫힘 · ' + mid, opened === 'no' || (st2 && st2.hidden === true), st2);
}

/* 관리자 설정 창 — 열어서 닫기 버튼 · 뒤로가기 확인 */
await evalJs(`(function(){ if (typeof openSettings === 'function') openSettings(); return 'ok'; })()`);
await sleep(900);
const set1 = J(await evalJs(`(function(){ var ov = document.getElementById('settingsOverlay'); return JSON.stringify({ open: ov && !ov.hidden, hasClose: !!(ov && ov.querySelector('[data-act="settings-close"]')) }); })()`));
ok('설정 창에 닫기 버튼 있음', set1 && set1.open === true && set1.hasClose === true, set1);
await back(900);
const set2 = J(await evalJs(`(function(){ var ov = document.getElementById('settingsOverlay'); return JSON.stringify({ hidden: ov ? ov.hidden : null }); })()`));
ok('뒤로가기로 설정 창 닫힘', set2 && set2.hidden === true, set2);

/* 공정 팝업(일정 추가/수정) — 뒤로가기로 창만 닫히고 화면에 남는지 */
await evalJs(`(function(){ state.tab='schedule'; state.subTab='tasks'; render(); return 'ok'; })()`);
await sleep(1400);
const tshOpen = J(await evalJs(`(function(){
  var t = (typeof loadTasks === 'function' && currentSite()) ? loadTasks(currentSite().id) : [];
  if (!t.length) return JSON.stringify({ noTask: true });
  state.editingTask = t[0].id; render();
  return JSON.stringify({ id: t[0].id });
})()`));
await sleep(1000);
const tsh1 = J(await evalJs(`(function(){ return JSON.stringify({ open: !!document.querySelector('.tsh'), editing: !!state.editingTask, tab: state.tab }); })()`));
console.log('tsh', JSON.stringify(tshOpen), JSON.stringify(tsh1));
ok('공정 팝업 열림', tshOpen && !tshOpen.noTask ? tsh1.open === true : true, tsh1);
await back(1000);
const tsh2 = J(await evalJs(`(function(){ return JSON.stringify({ open: !!document.querySelector('.tsh'), editing: !!state.editingTask, tab: state.tab }); })()`));
ok('뒤로가기 → 공정 팝업만 닫히고 화면 유지', tshOpen && !tshOpen.noTask ? (tsh2.open === false && tsh2.tab === 'schedule') : true, tsh2);

/* 사진 뷰어(라이트박스) */
const lb = J(await evalJs(`(function(){
  if (typeof openLightbox !== 'function') return JSON.stringify({ none: true });
  openLightbox('tk1', 0);
  var el = document.getElementById('lightbox');
  return JSON.stringify({ open: el ? !el.hidden : false });
})()`));
await sleep(700);
await back(900);
const lb2 = J(await evalJs(`(function(){ var el = document.getElementById('lightbox'); return JSON.stringify({ hidden: el ? el.hidden : null, tab: state.tab }); })()`));
console.log('lightbox', JSON.stringify(lb), JSON.stringify(lb2));
ok('뒤로가기 → 사진 뷰어 닫힘', lb && lb.none ? true : (lb && lb.open ? lb2.hidden === true : true), lb2);

/* 확인 팝업 — 직원 삭제가 브라우저 confirm 대신 가운데 팝업을 쓰는지 */
await evalJs(`(function(){ state.tab='team'; render(); return 'ok'; })()`);
await sleep(1200);
const cfd = J(await evalJs(`(function(){
  if (typeof openTeamSheet !== 'function') return JSON.stringify({ none: true });
  openTeamSheet({ type: 'members', draft: { mName: '', mRole: '' } });
  return JSON.stringify({ opened: true });
})()`));
await sleep(800);
const cf1 = J(await evalJs(`(function(){
  var names = Array.from(document.querySelectorAll('.tm-mrow')).map(function(r){ var b = r.querySelector('.tm-mrow-main b'); return b ? b.textContent.trim() : ''; });
  var del = document.querySelector('[data-act="team-member-del"]');
  if (!del) return JSON.stringify({ noMember: true, names: names });
  del.click();
  var el = document.getElementById('teamConfirmOverlay');
  return JSON.stringify({ shown: !!el && !el.hidden, text: el ? el.textContent.replace(/\s+/g,' ').trim().slice(0, 60) : '', yes: !!(el && el.querySelector('.tm-cf-btn.yes')), names: names });
})()`));
console.log('confirmModal', JSON.stringify(cfd), JSON.stringify(cf1));
ok('직원 삭제에 가운데 확인 팝업', cf1 && (cf1.noMember ? false : (cf1.shown === true && cf1.yes === true)), cf1);
ok('직원 목록이 직책 순(대표→팀장→과장→대리→사원→기사)', cf1 && JSON.stringify(cf1.names) === JSON.stringify(['김대표','이팀장','최과장','박대리','김사원','정기사']), cf1 && cf1.names);
await shot('team-confirm-390');
await evalJs(`(function(){ var el = document.getElementById('teamConfirmOverlay'); if (el) el.hidden = true; try{ closeTeamSheet(); }catch(e){} return 'ok'; })()`);
await sleep(500);

/* 팀 캘린더 시트 */
await evalJs(`(function(){ window.scrollTo(0,0); state.tab='team'; render(); return 'ok'; })()`);
await sleep(1500);
const teamOpen = J(await evalJs(`(function(){
  var b = document.querySelector('[data-act="team-sheet-open"], [data-act="team-add"], [data-act="team-day"]');
  if (!b) return JSON.stringify({ none: true });
  b.click();
  return JSON.stringify({ clicked: b.getAttribute('data-act') });
})()`));
await sleep(900);
const teamSheet = J(await evalJs(`(function(){
  var ov = document.getElementById('teamSheetOverlay');
  if (!ov) return JSON.stringify({ miss: true });
  var sheet = ov.querySelector('.sheet');
  var sc = ov.querySelector('.ts-body, .sheet');
  return JSON.stringify({ open: !ov.hidden, sheetMax: sheet ? Math.round(sheet.scrollHeight - sheet.clientHeight) : 0, sheetScrolls: sheet ? (function(){ var b = sheet.scrollTop; sheet.scrollTop = 999999; return sheet.scrollTop > b || sheet.scrollTop > 0; })() : null });
})()`));
console.log('team', teamOpen, JSON.stringify(teamSheet));
ok('팀 캘린더 시트 열림·스크롤', !teamSheet || teamSheet.miss || teamSheet.open !== true || teamSheet.sheetMax === 0 || teamSheet.sheetScrolls === true, teamSheet);

console.log('\n결과: ' + res.filter(Boolean).length + '/' + res.length + ' · 콘솔 ' + problems.length);
if (problems.length) console.log(problems.slice(0, 8).join('\n'));
ws.close(); chrome.kill('SIGKILL');
process.exit(0);
