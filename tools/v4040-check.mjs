// v40.40 로컬 실측(390×844 · 로컬 서버 + 가짜 Redis + 실제 크롬)
//   ① 중간방·거실·안방·주방 2 종류 선택에 `마감재` 없음 · `필름` 바로 뒤 `마루` 종류
//   ② 욕실 `마감재` 유지
//   ③ 편집 → 전체적용: 마루가 다른 공간 마루 칸에 빠짐없이 들어간다(수기 항목도)
//   ④ 고객제안서 맨 위 상호명 입력 → 표지·모든 장 머리 반영 → 저장(서버) → 새로고침 유지
//   실행: /workspace/.tools/node-v22.14.0-linux-x64/bin/node tools/v4040-check.mjs
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { startApp } from '../tests/helpers/app-server.mjs';

const CHROME = '/workspace/tools/chrome/chrome-linux64/chrome';
const DBG = 9494;
const OUT = '/workspace/shots/v40.40-local';
fs.mkdirSync(OUT, { recursive: true });
const env = Object.assign({}, process.env, {
  LD_LIBRARY_PATH: (process.env.LD_LIBRARY_PATH || '') +
    ':/workspace/tools/chrome/deps/usr/lib/x86_64-linux-gnu:/workspace/tools/libs2/usr/lib/x86_64-linux-gnu:/workspace/tools/chrome/deps/lib/x86_64-linux-gnu'
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const app = await startApp({ env: { EDIT_PIN: '7015' } });
const post = async (path, body) => {
  const r = await fetch(app.url + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return r.json();
};
const login = await post('/api/schedule', { action: 'login', pin: '7015' });
const T = login.token;
const seeded = await post('/api/schedule', { token: T, action: 'create-site',
  site: { name: '두산알프하임', start: '2026-12-09', end: '2027-02-15', address: '성남시 분당구 판교역로 10', unit: '203동 1501호', viewPin: '203동 1501호' } });
const SITE = seeded.sites.find((s) => s.name === '두산알프하임');
console.log('seed', app.url);

const chrome = spawn(CHROME, [
  '--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars',
  '--user-data-dir=/tmp/cdp-v4040', '--remote-debugging-port=' + DBG, '--window-size=390,900', 'about:blank'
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
const ok = (n, c, x) => { res.push(!!c); console.log((c ? 'ok   ' : 'FAIL ') + n + (c ? '' : (x == null ? '' : '  → ' + String(typeof x === 'string' ? x : JSON.stringify(x)).slice(0, 700)))); };
const J = (v) => { try { return typeof v === 'string' ? JSON.parse(v) : v; } catch (e) { return v; } };

await cdp(ws, 'Page.navigate', { url: app.url + '/admin' });
await sleep(2000);
await evalJs(`localStorage.setItem('hhauz:edit-token', ${JSON.stringify(T)}); 'ok'`);
await cdp(ws, 'Page.navigate', { url: app.url + '/admin' });
await sleep(4500);
await evalJs(`(function(){ var s=(state.sites||[])[0]; if(!s) return ''; state.currentSiteId=s.id; try{ selectSite(s.id); }catch(e){} return s.id; })()`);
await sleep(800);
await evalJs(`(async function(){ try{ await loadMaterials(); }catch(e){} return (matAll()||[]).length; })()`);
await sleep(800);
console.log('현장', await evalJs(`(document.querySelector('.fx-site b, .topbar .site, #siteName') || {}).textContent || ''`));

/* ---------- ① 종류 구성 ---------- */
const groups = J(await evalJs(`(function(){
  var p = proposalOf(currentSite());
  function gs(k){ var sp = propSpaceOf(k); return finSpaceGroups(p, sp).map(function(g){ return g.name + ':' + g.rows.map(function(r){ return r.k; }).join('|'); }); }
  return JSON.stringify({ middle: gs('middle'), entrance: gs('entrance'), living: gs('living'), master: gs('master'), kitchen: gs('kitchen'), lbath: gs('lbath') });
})()`));
const names = (arr) => arr.map((x) => x.split(':')[0]);
console.log('중간방', names(groups.middle).join(' · '));
for (const [ko, key] of [['중간방', 'middle'], ['입구방', 'entrance'], ['거실', 'living'], ['안방', 'master'], ['주방', 'kitchen']]) {
  const g = names(groups[key]);
  ok(ko + ' — `마감재` 종류 없음', g.indexOf('마감재') < 0, g);
  const fi = g.indexOf('필름'), mi = g.indexOf('마루');
  ok(ko + ' — `필름` 바로 뒤 `마루`', fi >= 0 && mi === fi + 1, g);
  ok(ko + ' — `마루` 종류에 마루 항목', ((groups[key][mi] || '').split(':')[1] || '') === 'flooring', groups[key][mi]);
}
ok('욕실 — `마감재` 유지(욕실 천장재·이너솔·문·문틀 필름·방문하드웨어)', (groups.lbath.find((x) => x.indexOf('마감재:') === 0) || '').indexOf('ceil|inosol|film|handle') > 0, groups.lbath);

/* ---------- ② 화면(390) — 중간방 ---------- */
await evalJs(`(function(){ state.tab='finish'; state.finView='pick'; state.finPick='middle'; state.finSpace='middle'; state.finCat='마루'; state.finDetail=''; render(); return 'ok'; })()`);
await sleep(1200);
const dom = J(await evalJs(`(function(){
  var chips = Array.prototype.map.call(document.querySelectorAll('.fxp-kstrip .fxp-k'), function(b){ return b.textContent.trim(); });
  var on = document.querySelector('.fxp-kstrip .fxp-kb.on .fxp-k b');
  var cards = Array.prototype.map.call(document.querySelectorAll('.fxp-card .fxp-ct b'), function(b){ return b.textContent.trim(); });
  return JSON.stringify({ chips: chips, on: on ? on.textContent.trim() : '', cards: cards, brand: (document.querySelector('.fx-brand, .fx-head b') || {}).textContent || '' });
})()`));
console.log('중간방 화면', JSON.stringify(dom));
ok('390 화면 — 종류 칩에 마감재 없음 · 마루 있음', dom.chips.join(' ').indexOf('마감재') < 0 && dom.chips.join(' ').indexOf('마루') >= 0, dom.chips);
ok('390 화면 — 마루 종류를 열면 마루 항목 카드', dom.on === '마루' && dom.cards.length >= 1 && dom.cards[0].indexOf('마루') >= 0, dom);
await shot('01-중간방-마루-종류');

/* ---------- ③ 전체적용 ---------- */
const applyBefore = await evalJs(`(async function(){
  var mats = (matAll()||[]).filter(function(m){ return matCatKey(m.category||'') === 'flooring'; });
  var pick = mats[0]; if (!pick) return 'NO_MAT';
  var site = currentSite(); var p = proposalOf(site);
  var snap = { materialId: String(pick.id), category: pick.category, categoryLabel: pick.categoryLabel || '', brand: pick.brand || '', name: pick.name || '', model: pick.model || '', spec: pick.spec || '', image: pick.image || '', color: pick.color || '', status: 'fixed' };
  p.slots['middle.flooring'] = snap;
  /* 다른 공간의 마루 칸은 비워 두고, 수기 항목 하나도 넣어 둔다. */
  ['entrance.flooring','living.flooring','master.flooring','kitchen.flooring'].forEach(function(k){ delete p.slots[k]; });
  p.manual = p.manual || {}; p.manual.master = [{ id: 'mn_test', label: '수기 마루', brand: '동화', name: '강마루', spec: '190 × 1,200', status: 'fixed' }];
  await saveProposal(p, '');
  return JSON.stringify({ mat: pick.brand + ' ' + pick.name, id: snap.materialId });
})()`);
console.log('전체적용 준비', applyBefore);
ok('전체적용 준비 — 마루 자재를 중간방에 넣고 다른 공간은 비움', String(applyBefore).indexOf('NO_MAT') < 0, applyBefore);

await evalJs(`(function(){ state.tab='finish'; state.finView='pick'; state.finPick='middle'; state.finSpace='middle'; state.finCat='마루'; state.finDetail=''; render(); return 'ok'; })()`);
await sleep(900);
await evalJs(`(function(){ state.fxpEdit = true; state.fxpPicked = {}; render(); return 'ok'; })()`);
await sleep(900);
await evalJs(`(function(){ var c = document.querySelector('.fxp-card[data-act="fxp-pick"]'); if (c) c.click(); return 'ok'; })()`);
await sleep(600);
const barState = J(await evalJs(`(function(){ var b = document.querySelector('.fxp-ebar [data-act="fxp-applyall"]'); return JSON.stringify({ has: !!b, disabled: b ? b.disabled : null }); })()`));
ok('편집 바 — 마루를 체크하면 전체적용 버튼이 살아난다', barState.has && barState.disabled === false, barState);
await evalJs(`(function(){ var b = document.querySelector('.fxp-ebar [data-act="fxp-applyall"]'); if (b) b.click(); return 'ok'; })()`);
await sleep(700);
const confirmMsg = await evalJs(`(function(){ var m = document.querySelector('#teamConfirmOverlay .tm-cf-msg'); return m ? m.textContent : ''; })()`);
console.log('확인 문구', confirmMsg);
await shot('02-전체적용-확인');
await evalJs(`(function(){ var y = document.querySelector('#teamConfirmOverlay .tm-cf-btn.yes'); if (y) y.click(); return 'ok'; })()`);
await sleep(2200);
const applied = J(await evalJs(`(async function(){
  var r = await fetch('/api/schedule', { headers: { Authorization: 'Bearer ' + localStorage.getItem('hhauz:edit-token') } });
  var d = await r.json();
  var s = d.sites.filter(function(x){ return x.id === currentSite().id; })[0];
  var p = s.proposal || {};
  function v(k){ var x = (p.slots||{})[k]; return x ? (x.brand + ' ' + x.name) : ''; }
  return JSON.stringify({ middle: v('middle.flooring'), entrance: v('entrance.flooring'), living: v('living.flooring'), master: v('master.flooring'), kitchen: v('kitchen.flooring') });
})()`));
console.log('전체적용 결과', JSON.stringify(applied));
const matName = String(applyBefore && J(applyBefore).mat || '');
ok('전체적용 — 입구방·거실·안방·주방 마루 칸에 같은 자재', ['entrance', 'living', 'master', 'kitchen'].every((k) => applied[k] === matName), { applied, matName });

/* 수기 항목 전체적용 — 안방 수기 '수기 마루'를 중간방에서 체크 */
await evalJs(`(function(){ state.tab='finish'; state.finView='pick'; state.finPick='master'; state.finSpace='master'; state.finCat='직접 입력'; state.fxpEdit = true; state.fxpPicked = {}; render(); return 'ok'; })()`);
await sleep(900);
const manualBar = J(await evalJs(`(function(){ var c = document.querySelector('.fxp-card[data-act="fxp-pick"]'); if (c) c.click(); var b = document.querySelector('.fxp-ebar [data-act="fxp-applyall"]'); return JSON.stringify({ disabled: b ? b.disabled : null }); })()`));
ok('수기 항목도 전체적용 버튼이 살아난다', manualBar.disabled === false, manualBar);

/* ---------- ④ 고객제안서 상호명 ---------- */
await evalJs(`(function(){ state.tpaEdit = false; if (typeof fxpEditReset === 'function') fxpEditReset(); state.tab='proposal'; state.finDetail=''; render(); return 'ok'; })()`);
await sleep(1400);
const firmBefore = J(await evalJs(`(function(){
  var inp = document.getElementById('ppFirmName');
  var logos = Array.prototype.slice.call(document.querySelectorAll('#ppStack .pp-logo'));
  return JSON.stringify({ has: !!inp, value: inp ? inp.value : null, ph: inp ? inp.placeholder : '',
    n: logos.length, first: logos[0] ? logos[0].innerHTML : '', coverTag: !!document.querySelector('#ppStack .pp-cover .pp-tag') });
})()`));
console.log('상호명 칸', firmBefore.has, 'value="' + firmBefore.value + '"', 'placeholder=' + firmBefore.ph, '로고', firmBefore.n);
ok('제안서 맨 위에 상호명 입력 칸', firmBefore.has === true && firmBefore.n > 0, firmBefore);
ok('기본값은 빈 칸(placeholder = 브랜드 이름)', firmBefore.value === '' && firmBefore.ph === '오하우', firmBefore);
await shot('03-고객제안서-상호명-전');

await evalJs(`(function(){
  var inp = document.getElementById('ppFirmName');
  inp.value = '하우즈(주)';
  inp.dispatchEvent(new Event('input', { bubbles: true }));
  return 'ok';
})()`);
await sleep(500);
const firmAfter = J(await evalJs(`(function(){
  var logos = Array.prototype.slice.call(document.querySelectorAll('#ppStack .pp-logo'));
  return JSON.stringify({ n: logos.length,
    texts: logos.slice(0, 3).map(function(el){ return el.textContent.trim(); }),
    firm: logos.filter(function(el){ return el.classList.contains('is-firm'); }).length,
    cover: (document.querySelector('#ppStack .pp-cover .pp-logo') || {}).textContent.trim ? document.querySelector('#ppStack .pp-cover .pp-logo').textContent.trim() : '' });
})()`));
console.log('상호명 반영', JSON.stringify(firmAfter));
ok('넣은 상호명이 표지·모든 장 머리에 나온다', firmAfter.n > 1 && firmAfter.firm === firmAfter.n
  && firmAfter.texts.every((t) => t.indexOf('하우즈(주)') === 0), firmAfter);
ok('표지는 상호명 + 기존 문구(슬로건) 유지', firmAfter.cover.indexOf('하우즈(주)') === 0 && firmAfter.cover.indexOf('우리 집') > 0, firmAfter.cover);
await shot('04-고객제안서-상호명-하우즈');

await sleep(1600);
const savedFirm = await evalJs(`(async function(){
  var r = await fetch('/api/schedule', { headers: { Authorization: 'Bearer ' + localStorage.getItem('hhauz:edit-token') } });
  var d = await r.json();
  var s = d.sites.filter(function(x){ return x.id === currentSite().id; })[0];
  return (s && s.proposal && s.proposal.firmName) || '';
})()`);
ok('서버에 상호명이 저장된다(site.proposal.firmName)', savedFirm === '하우즈(주)', savedFirm);

/* 새로고침 뒤에도 남는지 */
await cdp(ws, 'Page.navigate', { url: app.url + '/admin' });
await sleep(4500);
await evalJs(`(function(){ var s=(state.sites||[])[0]; if(s){ state.currentSiteId=s.id; try{ selectSite(s.id); }catch(e){} } state.tab='proposal'; render(); return 'ok'; })()`);
await sleep(1500);
const afterReload = J(await evalJs(`(function(){ var inp = document.getElementById('ppFirmName'); var b = document.querySelector('#ppStack .pp-logo b'); return JSON.stringify({ value: inp ? inp.value : '', logo: b ? b.textContent.trim() : '' }); })()`));
ok('새로고침해도 상호명이 그대로', afterReload.value === '하우즈(주)' && afterReload.logo === '하우즈(주)', afterReload);

/* 비우면 기본 표기로 돌아간다 */
await evalJs(`(function(){ var inp = document.getElementById('ppFirmName'); inp.value=''; inp.dispatchEvent(new Event('input',{bubbles:true})); return 'ok'; })()`);
await sleep(1600);
const cleared = J(await evalJs(`(function(){ var b = document.querySelector('#ppStack .pp-logo b'); var i = document.querySelector('#ppStack .pp-logo i'); return JSON.stringify({ b: b ? b.textContent.trim() : '', i: i ? i.textContent.trim() : '' }); })()`));
ok('비우면 기본 표기(O:HU / 오하우)로 돌아간다', cleared.b === 'O:HU' && cleared.i === '오하우', cleared);
await shot('05-고객제안서-상호명-비움');

/* 인쇄 미리보기에도 같은 이름이 찍히는지 */
await evalJs(`(function(){ var inp = document.getElementById('ppFirmName'); inp.value='하우즈(주)'; inp.dispatchEvent(new Event('input',{bubbles:true})); return 'ok'; })()`);
await sleep(600);
await evalJs(`(function(){ openPrintPreview({ mode: 'proposal' }); return 'ok'; })()`);
await sleep(1200);
const pv = J(await evalJs(`(function(){ var d = document.querySelector('#pvStage'); var t = d ? d.textContent : ''; return JSON.stringify({ has: t.indexOf('하우즈(주)') >= 0, n: (d ? d.querySelectorAll('.pp-page .pp-logo') : []).length }); })()`));
ok('PDF·인쇄 미리보기에도 넣은 상호명', pv.has === true && pv.n > 1, pv);
await shot('06-제안서-인쇄미리보기-상호명');

console.log('콘솔 문제', problems.length, problems.slice(0, 5));
ok('콘솔 오류 0', problems.length === 0, problems.slice(0, 3));

const pass = res.filter(Boolean).length;
console.log('\n결과 ' + pass + '/' + res.length);
ws.close();
chrome.kill('SIGTERM');
await app.close();
process.exit(pass === res.length ? 0 : 1);
