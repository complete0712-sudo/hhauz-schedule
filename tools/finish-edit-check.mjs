// v40.35 — 3 자재 선택 `편집` 버튼 · 편집 모드(체크 → 상세정보 / 삭제) 실측 하네스.
//   로컬 서버(가짜 Redis) + 실제 크롬(390×844): 필터 줄 한 줄 배치, 체크 토글, 상세 시트,
//   가운데 확인 팝업, 자재 비우기까지 실제 클릭으로 확인하고 스크린샷을 남긴다.
//   실행: node tools/finish-edit-check.mjs
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { startApp } from '../tests/helpers/app-server.mjs';

const CHROME = '/workspace/tools/chrome/chrome-linux64/chrome';
const DBG = 9471;
const OUT = '/workspace/shots/v40.35';
fs.mkdirSync(OUT, { recursive: true });
const env = Object.assign({}, process.env, {
  LD_LIBRARY_PATH: (process.env.LD_LIBRARY_PATH || '') +
    ':/workspace/tools/chrome/deps/usr/lib/x86_64-linux-gnu:/workspace/tools/libs2/usr/lib/x86_64-linux-gnu:/workspace/tools/chrome/deps/lib/x86_64-linux-gnu'
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const app = await startApp({ env: { EDIT_PIN: '7015' } });
const post = async (path, body, token) => {
  const r = await fetch(app.url + path, {
    method: 'POST',
    headers: Object.assign({ 'Content-Type': 'application/json' }, token ? { Authorization: 'Bearer ' + token } : {}),
    body: JSON.stringify(body)
  });
  return r.json();
};
const login = await post('/api/schedule', { action: 'login', pin: '7015' });
const T = login.token;
await post('/api/schedule', { action: 'create-site', token: T, site: { name: '두산알프하임', start: '2026-12-08', end: '2027-02-15', address: '성남시 분당구 판교역로 10', unit: '203동 1501호', viewPin: '203동 1501호' } }, T);
console.log('seed', app.url);

const chrome = spawn(CHROME, [
  '--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars',
  '--user-data-dir=/tmp/cdp-v4035', '--remote-debugging-port=' + DBG, '--window-size=390,900', 'about:blank'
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
  const cap = await cdp(ws, 'Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(OUT + '/' + name + '.png', Buffer.from(cap.data, 'base64'));
};
const res = [];
const ok = (n, c, x) => { res.push(!!c); console.log((c ? 'ok   ' : 'FAIL ') + n + (c ? '' : (x == null ? '' : '  → ' + String(typeof x === 'string' ? x : JSON.stringify(x)).slice(0, 500)))); };
const J = (v) => { try { return typeof v === 'string' ? JSON.parse(v) : v; } catch (e) { return v; } };

await cdp(ws, 'Page.navigate', { url: app.url + '/admin' });
await sleep(2500);
await evalJs(`localStorage.setItem('hhauz:edit-token', ${JSON.stringify(T)}); 'ok'`);
await cdp(ws, 'Page.navigate', { url: app.url + '/admin' });
await sleep(5000);
await evalJs(`(function(){ var s=(state.sites||[])[0]; if(!s) return ''; state.currentSiteId=s.id; try{ selectSite(s.id); }catch(e){ state.currentSiteId=s.id; } return s.id; })()`);
await sleep(1200);
await evalJs(`(async function(){ try{ await loadMaterials(); }catch(e){} return (matAll()||[]).length; })()`);
const matN = await evalJs(`(matAll()||[]).length`);
console.log('materials', matN);

/* ---------- 1. 현관 · 종류에 문짝·문틀 / 도어락·인터폰 ---------- */
const kindList = J(await evalJs(`JSON.stringify(fxCatGroups(proposalOf(currentSite()), propSpaceOf('entry')).map(function(g){ return g.name; }))`));
console.log('현관 종류', JSON.stringify(kindList));
ok('현관 종류에 문짝·문틀 있음', kindList && kindList.indexOf('문짝·문틀') >= 0, kindList);
ok('현관 종류에 문·보안 없음', kindList && kindList.indexOf('문·보안') < 0, kindList);
ok('현관 종류에 도어락/인터폰 있음', kindList && kindList.indexOf('도어락/인터폰') >= 0, kindList);
ok('현관 종류에 데코몰딩 항목 있음', J(await evalJs(`JSON.stringify(fxCatGroups(proposalOf(currentSite()), propSpaceOf('entry')).filter(function(g){ return g.name === '몰딩/걸레받이'; }).map(function(g){ return g.rows.map(function(r){ return r.label; }); }))`))[0].indexOf('데코몰딩') >= 0);

/* ---------- 2. 자재 하나 넣고 화면 열기 ---------- */
const put = await evalJs(`(function(){
  var m = (matAll()||[]).filter(function(x){ return x.category === 'door' && x.subType === '문틀'; })[0];
  if (!m) return 'no-mat';
  setSlotMaterial('entry', 'doorframe', m);
  var m2 = (matAll()||[]).filter(function(x){ return x.category === 'door' && x.subType === '문짝·도어'; })[0];
  if (m2) setSlotMaterial('entry', 'doorleaf', m2);
  state.tab = 'finish'; state.finView = 'pick'; state.finDetail = '';
  state.finPick = 'entry'; state.finCat = '문짝·문틀'; state.finStatus = '';
  render(); window.scrollTo(0, 0);
  return 'ok';
})()`);
console.log('put material', put);
await sleep(900);
await shot('01-문짝문틀-편집전');

/* ---------- 3. 필터 줄 + 편집 버튼 한 줄 ---------- */
const row = J(await evalJs(`(function(){
  var r = document.querySelector('.fxp-fchips');
  if (!r) return JSON.stringify({ none: true });
  var chips = [].slice.call(r.querySelectorAll('.fxp-f'));
  var b = r.querySelector('.fxp-ebtn');
  var tops = chips.concat(b ? [b] : []).map(function(e){ return Math.round(e.getBoundingClientRect().top); });
  var rb = r.getBoundingClientRect(); var bb = b ? b.getBoundingClientRect() : null;
  return JSON.stringify({
    chips: chips.length, labels: chips.map(function(c){ return c.textContent.trim(); }),
    btn: b ? b.textContent.trim() : '', btnRight: bb ? Math.round(bb.right) : -1,
    rowRight: Math.round(rb.right), rowBottom: Math.round(rb.bottom),
    oneLine: new Set(tops).size === 1, btnH: bb ? Math.round(bb.height) : -1, chipH: chips[0] ? Math.round(chips[0].getBoundingClientRect().height) : -1,
    docW: document.documentElement.scrollWidth
  });
})()`));
console.log('filter row', JSON.stringify(row));
ok('필터 3칸 + 편집 버튼', row && row.chips === 3 && row.btn === '편집', row);
ok('390 한 줄에 들어감(같은 높이·넘침 없음)', row && row.oneLine === true && row.btnRight <= row.rowRight + 1 && row.docW <= 390, row);

/* ---------- 4. 편집 모드 ---------- */
await evalJs(`(function(){ document.querySelector('.fxp-ebtn').click(); return 'ok'; })()`);
await sleep(700);
const edit1 = J(await evalJs(`(function(){
  var b = document.querySelector('.fxp-ebtn');
  var bar = document.querySelector('.fxp-ebar');
  var chk = document.querySelectorAll('.fxp-card .fxp-bd.chk').length;
  return JSON.stringify({ btn: b ? b.textContent.trim() : '', bar: bar ? bar.textContent.replace(/\\s+/g, ' ').trim() : '',
    chk: chk, cards: document.querySelectorAll('.fxp-card:not(.fxp-add)').length,
    detailDisabled: bar ? bar.querySelector('[data-act="fxp-detail"]').disabled : null,
    clearDisabled: bar ? bar.querySelector('[data-act="fxp-clear"]').disabled : null });
})()`));
console.log('edit mode', JSON.stringify(edit1));
ok('편집 → 완료 로 바뀌고 카드마다 체크 표시', edit1 && edit1.btn === '완료' && edit1.chk === edit1.cards && edit1.chk > 0, edit1);
ok('아무것도 체크 안 하면 상세·삭제 비활성', edit1 && edit1.detailDisabled === true && edit1.clearDisabled === true, edit1);
await shot('02-편집모드');

/* ---------- 5. 카드 두 개 체크 ---------- */
for (let ci = 0; ci < 2; ci++) {
  await evalJs(`(function(){ var c = document.querySelectorAll('.fxp-card:not(.fxp-add)')[${ci}]; if (c) c.click(); return 'ok'; })()`);
  await sleep(250);
}
await sleep(400);
const edit2 = J(await evalJs(`(function(){
  var bar = document.querySelector('.fxp-ebar');
  return JSON.stringify({ on: document.querySelectorAll('.fxp-card.on').length,
    detailDisabled: bar.querySelector('[data-act="fxp-detail"]').disabled, clearDisabled: bar.querySelector('[data-act="fxp-clear"]').disabled });
})()`));
console.log('picked', JSON.stringify(edit2));
ok('카드 탭 → 체크 토글', edit2 && edit2.on === 2, edit2);
ok('체크하면 상세·삭제 활성', edit2 && edit2.detailDisabled === false && edit2.clearDisabled === false, edit2);
{
  const cap = await cdp(ws, 'Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
  fs.writeFileSync(OUT + '/03-체크됨-전체.png', Buffer.from(cap.data, 'base64'));
}
await shot('03-체크됨');

/* ---------- 6. 상세정보 ---------- */
await evalJs(`(function(){ document.querySelector('.fxp-ebar [data-act="fxp-detail"]').click(); return 'ok'; })()`);
await sleep(1400);
const detail = J(await evalJs(`(function(){
  var ov = document.getElementById('matDetailOverlay');
  var wide = (function(){ try { return document.querySelector('#matSheetBody .mp-rail') !== null; } catch(e){ return false; } })();
  return JSON.stringify({ open: !!ov && !ov.hidden, title: (document.querySelector('.md-title, .mat-detail-t, #matDetailTitle')||{}).textContent || '', wide: wide });
})()`));
console.log('detail', JSON.stringify(detail));
ok('상세정보 → 제품 상세 시트 열림', detail && (detail.open === true || detail.wide === true), detail);
await shot('04-상세정보');
await evalJs(`(function(){ try { closeMatDetail(); } catch(e){} try { if (state.matSel){ state.matSel=''; mat4Panel && mat4Panel('mat'); } } catch(e){} try { document.querySelectorAll('.mp-close, [data-act="mat-close"]').forEach(function(b){ b.click(); }); } catch(e){} return 'ok'; })()`);
await sleep(600);

/* ---------- 7. 삭제 → 아니오 → 예 ---------- */
const before = J(await evalJs(`JSON.stringify(!!(proposalOf(currentSite()).slots['entry.doorframe']))`));
await evalJs(`(function(){ var b = document.querySelector('.fxp-ebar [data-act="fxp-clear"]'); if (b) b.click(); return 'ok'; })()`);
await sleep(600);
const cf = J(await evalJs(`(function(){
  var ov = document.getElementById('teamConfirmOverlay');
  var card = ov ? ov.querySelector('.tm-cf-card') : null;
  var r = card ? card.getBoundingClientRect() : null;
  return JSON.stringify({ open: !!ov && !ov.hidden, msg: ov && !ov.hidden ? ov.querySelector('.tm-cf-msg').textContent : '',
    centered: r ? Math.abs((r.left + r.width / 2) - 195) < 30 : false, yes: !!ov && !!ov.querySelector('.tm-cf-btn.yes') });
})()`));
console.log('confirm', JSON.stringify(cf));
ok('삭제 → 가운데 확인 팝업(예/아니오)', cf && cf.open === true && cf.centered === true && cf.yes === true, cf);
await shot('05-삭제확인');
await evalJs(`(function(){ document.querySelector('#teamConfirmOverlay .tm-cf-btn.no').click(); return 'ok'; })()`);
await sleep(400);
const afterNo = J(await evalJs(`JSON.stringify({ slot: !!(proposalOf(currentSite()).slots['entry.doorframe']), picked: (document.querySelector('.fxp-ebar')||{}).textContent || '' })`));
ok('아니오 → 그대로 남음', before === true && afterNo.slot === true, afterNo);

await evalJs(`(function(){ var b = document.querySelector('.fxp-ebar [data-act="fxp-clear"]'); if (b) b.click(); return 'ok'; })()`);
await sleep(500);
await evalJs(`(function(){ document.querySelector('#teamConfirmOverlay .tm-cf-btn.yes').click(); return 'ok'; })()`);
await sleep(900);
const afterYes = J(await evalJs(`JSON.stringify({ slot: !!(proposalOf(currentSite()).slots['entry.doorframe']), leaf: !!(proposalOf(currentSite()).slots['entry.doorleaf']), mode: state.fxpEdit === true, picked: Object.keys(state.fxpPicked||{}).length })`));
console.log('after clear', JSON.stringify(afterYes));
ok('예 → 고른 자재 비움 · 체크 풀림', afterYes && afterYes.slot === false && afterYes.leaf === false && afterYes.picked === 0, afterYes);
await shot('06-비운뒤');

/* ---------- 8. 취소 · 완료 ---------- */
await evalJs(`(function(){ var b = document.querySelector('.fxp-ebtn'); if (b) b.click(); return 'ok'; })()`);
await sleep(500);
await evalJs(`(function(){ var c = document.querySelector('.fxp-card:not(.fxp-add)'); if (c) c.click(); return 'ok'; })()`);
await sleep(400);
await evalJs(`(function(){ var b = document.querySelector('.fxp-ebar [data-act="fxp-cancel"]'); if (b) b.click(); return 'ok'; })()`);
await sleep(500);
const cancel = J(await evalJs(`JSON.stringify({ mode: state.fxpEdit === true, picked: Object.keys(state.fxpPicked||{}).length, bar: !!document.querySelector('.fxp-ebar') })`));
ok('취소 → 편집 종료 · 체크 해제', cancel && cancel.mode === false && cancel.picked === 0 && cancel.bar === false, cancel);

/* ---------- 9. 다른 공간(입구방·주방·안방·거실)도 문짝·문틀 · 공간 독립 ---------- */
const rooms = [];
for (const key of ['entrance', 'middle', 'living', 'kitchen', 'master']) {
  const g = J(await evalJs(`JSON.stringify(fxCatGroups(proposalOf(currentSite()), propSpaceOf(${JSON.stringify(key)})).map(function(x){ return x.name; }))`));
  rooms.push({ key, g });
}
console.log('rooms', JSON.stringify(rooms));
ok('입구방~안방 모두 문짝·문틀 종류', rooms.every((r) => r.g.indexOf('문짝·문틀') >= 0), rooms);
ok('입구방~안방 모두 유리·거울·타일·필름 종류', rooms.every((r) => ['타일', '유리·거울', '필름'].every((n) => r.g.indexOf(n) >= 0)), rooms);

/* 공간 독립: 입구방 문틀만 넣고 중간방은 비어 있어야 한다 */
const indep = J(await evalJs(`(function(){
  var m = (matAll()||[]).filter(function(x){ return x.category === 'door' && x.subType === '문틀'; })[1];
  setSlotMaterial('entrance', 'doorframe', m);
  return JSON.stringify({ a: !!(proposalOf(currentSite()).slots['entrance.doorframe']), b: !!(proposalOf(currentSite()).slots['middle.doorframe']) });
})()`));
ok('공간 독립 — 입구방 값이 중간방에 번지지 않음', indep && indep.a === true && indep.b === false, indep);

/* 종류 추가도 그 공간에만 */
const addOnly = J(await evalJs(`(function(){
  var sp = propSpaceOf('entrance');
  fxAddKindToSpace(sp, '시험종류');
  var a = fxCatGroups(proposalOf(currentSite()), sp).map(function(x){ return x.name; });
  var b = fxCatGroups(proposalOf(currentSite()), propSpaceOf('middle')).map(function(x){ return x.name; });
  return JSON.stringify({ a: a.indexOf('시험종류') >= 0, b: b.indexOf('시험종류') >= 0 });
})()`));
ok('종류 추가도 그 공간에만 적용', addOnly && addOnly.a === true && addOnly.b === false, addOnly);

/* ---------- 10. 욕실 수건걸이 · 휴지걸이 슬롯 ---------- */
const bath = J(await evalJs(`(function(){
  var sp = propSpaceOf('lbath');
  var g = fxCatGroups(proposalOf(currentSite()), sp).filter(function(x){ return x.name === '도기·수전'; })[0];
  var labels = g ? g.rows.map(function(r){ return r.label; }) : [];
  openMatPicker({ mode: 'slot', space: 'lbath', item: 'towelbar' });
  var n1 = 0; try { n1 = mpPool().length; } catch(e){}
  closeMatPicker();
  openMatPicker({ mode: 'slot', space: 'lbath', item: 'tproll' });
  var n2 = 0; try { n2 = mpPool().length; } catch(e){}
  closeMatPicker();
  return JSON.stringify({ labels: labels, towel: n1, roll: n2 });
})()`));
console.log('bath', JSON.stringify(bath));
ok('욕실 도기·수전에 수건걸이·휴지걸이', bath && bath.labels.indexOf('수건걸이') >= 0 && bath.labels.indexOf('휴지걸이') >= 0, bath);

/* ---------- 11. 하드웨어 표기 · 데코몰딩 레일 ---------- */
const labels = J(await evalJs(`(function(){
  openMatPicker({ mode: 'slot', space: 'entry', item: 'lock' });
  var rail = [].slice.call(document.querySelectorAll('#matSheetBody .mp-rail .mp-rcat em')).map(function(e){ return e.textContent; });
  closeMatPicker();
  openMatPicker({ mode: 'slot', space: 'entry', item: 'decomolding' });
  var rail2 = [].slice.call(document.querySelectorAll('#matSheetBody .mp-rail .mp-rcat em')).map(function(e){ return e.textContent; });
  var n = 0; try { n = mpPool().length; } catch(e){}
  closeMatPicker();
  return JSON.stringify({ rail: rail, rail2: rail2, deco: n });
})()`));
console.log('rail', JSON.stringify(labels));
ok('자재분류 레일에 하드웨어 없음 · 도어락/인터폰 있음', labels && labels.rail.indexOf('하드웨어') < 0 && labels.rail.indexOf('도어락/인터폰') >= 0, labels);
ok('데코몰딩 레일 · 제품 있음', labels && labels.rail2.indexOf('데코몰딩') >= 0 && labels.deco > 0, labels);
await evalJs(`(function(){ openMatPicker({ mode: 'slot', space: 'entry', item: 'decomolding' }); return 'ok'; })()`);
await sleep(1200);
await shot('07-데코몰딩-레일');
await evalJs(`(function(){ try{ closeMatPicker(); }catch(e){} return 'ok'; })()`);
await sleep(400);

/* ---------- 11b. 화면 캡처: 현관 도어락/인터폰 · 입구방 문짝·문틀 ---------- */
await evalJs(`(function(){ state.tab='finish'; state.finView='pick'; state.finPick='entry'; state.finCat='도어락/인터폰'; state.finStatus=''; render(); window.scrollTo(0,0); return 'ok'; })()`);
await sleep(800);
await shot('10-현관-도어락인터폰');
await evalJs(`(function(){ state.finPick='entrance'; state.finCat='문짝·문틀'; render(); window.scrollTo(0,0); return 'ok'; })()`);
await sleep(800);
await shot('11-입구방-문짝문틀');

/* ---------- 12. 슬롯별 자재 수(문틀·문짝·도어락·몰딩·데코몰딩·후드) ---------- */
const counts = J(await evalJs(`(function(){
  var out = {};
  [['entry','doorframe'],['entry','doorleaf'],['entry','door'],['entry','lock'],['entry','molding'],['entry','decomolding'],['kitchen','hood'],['lbath','towelbar'],['lbath','tproll']].forEach(function(a){
    openMatPicker({ mode: 'slot', space: a[0], item: a[1] });
    var n = 0; try { n = mpPool().length; } catch(e){}
    out[a[0] + '.' + a[1]] = n;
    closeMatPicker();
  });
  return JSON.stringify(out);
})()`));
console.log('slot counts', JSON.stringify(counts));
ok('문틀·문짝·도어락 슬롯에 자재 있음', counts['entry.doorframe'] > 0 && counts['entry.doorleaf'] > 0 && counts['entry.lock'] > 0, counts);
ok('몰딩은 기본 몰딩만(데코몰딩 분리)', counts['entry.molding'] === 54 && counts['entry.decomolding'] === 79, counts);
ok('후드 슬롯에 후드 자재', counts['kitchen.hood'] >= 57, counts);

/* ---------- 13. 360px 폭에서도 한 줄 ---------- */
await cdp(ws, 'Emulation.setDeviceMetricsOverride', { width: 360, height: 800, deviceScaleFactor: 2, mobile: true });
await sleep(400);
await evalJs(`(function(){ state.tab='finish'; state.finView='pick'; state.finPick='entry'; state.finCat='문짝·문틀'; render(); window.scrollTo(0,0); return 'ok'; })()`);
await sleep(700);
const narrow = J(await evalJs(`(function(){ var r=document.querySelector('.fxp-fchips'); var chips=[].slice.call(r.querySelectorAll('.fxp-f')); var b=r.querySelector('.fxp-ebtn'); var tops=chips.concat([b]).map(function(e){ return Math.round(e.getBoundingClientRect().top); }); return JSON.stringify({ oneLine: new Set(tops).size===1, right: Math.round(b.getBoundingClientRect().right), rowRight: Math.round(r.getBoundingClientRect().right), docW: document.documentElement.scrollWidth }); })()`));
ok('360px 에서도 한 줄 · 넘침 없음', narrow && narrow.oneLine === true && narrow.right <= narrow.rowRight + 1 && narrow.docW <= 360, narrow);
await shot('09-360-편집전');

/* ---------- 14. PC 폭에서도 한 줄 ---------- */
await cdp(ws, 'Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
await cdp(ws, 'Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
await sleep(500);
await evalJs(`(function(){ state.tab='finish'; state.finView='pick'; state.finPick='entry'; state.finCat='문짝·문틀'; render(); window.scrollTo(0,0); return 'ok'; })()`);
await sleep(800);
await shot('08-1280-편집전');
const wide = J(await evalJs(`(function(){ var r=document.querySelector('.fxp-fchips'); var b=r?r.querySelector('.fxp-ebtn'):null; var rb=r?r.getBoundingClientRect():null; var bb=b?b.getBoundingClientRect():null; return JSON.stringify({ btn: b?b.textContent.trim():'', right: bb?Math.round(bb.right):-1, rowRight: rb?Math.round(rb.right):-1, docW: document.documentElement.scrollWidth }); })()`));
ok('PC(1280)에서도 편집 버튼 우측 끝', wide && wide.btn === '편집' && wide.right <= wide.rowRight + 1 && wide.docW <= 1281, wide);

/* ---------- 15. 탭 전환 스모크(예외 없음) ---------- */
await cdp(ws, 'Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
for (const t of ['home', 'schedule', 'finish', 'materials', 'proposal']) {
  await evalJs(`(function(){ state.tab = ${JSON.stringify(t)}; state.finDetail = ''; render(); return 'ok'; })()`);
  await sleep(500);
}
ok('탭 전환 중 스크립트 예외 없음', problems.length === 0, problems.slice(0, 3));

console.log('\n결과: ' + res.filter(Boolean).length + '/' + res.length + ' · 예외 ' + problems.length);
if (problems.length) console.log(problems.slice(0, 6).join('\n'));
ws.close();
chrome.kill('SIGKILL');
await (app.stop ? app.stop() : Promise.resolve());
process.exit(0);
