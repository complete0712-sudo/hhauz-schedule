// v40.36 — 대표 지시 #37603 실측 하네스(로컬 서버 + 가짜 Redis + 실제 크롬 390×844).
//   ① 후드에서 LG 삭제  ② 탭 줄 `고객제안서`  ③ 편집 → `자재 선택 취소`
//   ④ 2 종류 선택 우측 `초기화`  ⑤ 욕실 타일 3분할 · 마감재 중복 제거 · 파티션 3종 필터
//   실행: /workspace/.tools/node-v22.14.0-linux-x64/bin/node tools/v4036-check.mjs
//   (WebSocket 을 쓰므로 Node 22 이상에서 돌린다 — v40.35 finish-edit-check 와 같은 방식)
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { startApp } from '../tests/helpers/app-server.mjs';

const CHROME = '/workspace/tools/chrome/chrome-linux64/chrome';
const DBG = 9476;
const OUT = '/workspace/shots/v40.36';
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
await post('/api/schedule', { action: 'create-site', token: T, site: { name: '두산알프하임', start: '2026-12-09', end: '2027-02-15', address: '성남시 분당구 판교역로 10', unit: '203동 1501호', viewPin: '203동 1501호' } }, T);
console.log('seed', app.url);

const chrome = spawn(CHROME, [
  '--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars',
  '--user-data-dir=/tmp/cdp-v4036', '--remote-debugging-port=' + DBG, '--window-size=390,900', 'about:blank'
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
const ok = (n, c, x) => { res.push(!!c); console.log((c ? 'ok   ' : 'FAIL ') + n + (c ? '' : (x == null ? '' : '  → ' + String(typeof x === 'string' ? x : JSON.stringify(x)).slice(0, 600)))); };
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

/* ---------- 1. 욕실 종류: 맨 앞 타일 · 3분할 · 마감재 중복 제거 · 파티션 ---------- */
const bath = J(await evalJs(`(function(){
  var p = proposalOf(currentSite()), sp = propSpaceOf('lbath');
  var gs = fxCatGroups(p, sp);
  return JSON.stringify({
    kinds: gs.map(function(g){ return g.name; }),
    tile: (gs.filter(function(g){ return g.name === '타일'; })[0] || { rows: [] }).rows.map(function(r){ return r.label; }),
    finish: (gs.filter(function(g){ return g.name === '마감재'; })[0] || { rows: [] }).rows.map(function(r){ return r.label; }),
    part: (gs.filter(function(g){ return g.name === '파티션'; })[0] || { rows: [] }).rows.map(function(r){ return r.label; })
  });
})()`));
console.log('욕실 종류', JSON.stringify(bath));
ok('욕실 종류 맨 앞이 타일', bath && bath.kinds[0] === '타일', bath);
ok('타일 자재 선택 = 벽타일 · 바닥타일 · 포인트타일', bath && JSON.stringify(bath.tile) === JSON.stringify(['벽타일', '바닥타일', '포인트타일']), bath);
ok('마감재에는 타일 중복 없음(욕실 천장재 · 이너솔 · 문·문틀 필름)', bath && JSON.stringify(bath.finish) === JSON.stringify(['욕실 천장재', '이너솔', '문·문틀 필름']), bath);
ok('파티션 종류가 따로 있음', bath && bath.part.length === 1 && bath.part[0] === '파티션', bath);

/* 다른 욕실 공간(안방욕실·욕실)도 같은 구성 */
const bath2 = J(await evalJs(`(function(){
  var out = {};
  ['mbath','bath'].forEach(function(k){
    var sp = propSpaceOf(k);
    if (!sp) return;
    var gs = fxCatGroups(proposalOf(currentSite()), sp);
    out[k] = gs.map(function(g){ return g.name; });
  });
  return JSON.stringify(out);
})()`));
console.log('다른 욕실', JSON.stringify(bath2));
ok('안방욕실·욕실도 타일이 첫 종류', Object.keys(bath2).every((k) => bath2[k][0] === '타일'), bath2);

/* ---------- 2. 타일 3분할 · 파티션 필터가 실제 자재를 잡는지 ---------- */
const pools = J(await evalJs(`(function(){
  function pick(space, item){
    openMatPicker({ mode: 'slot', space: space, item: item });
    var list = mpPool();
    var subs = {}; list.forEach(function(m){ subs[m.subType] = (subs[m.subType] || 0) + 1; });
    var out = { n: list.length, subs: subs, note: state.mpEmptyNote || '' };
    closeMatPicker();
    return out;
  }
  return JSON.stringify({ wall: pick('lbath','tile1'), floor: pick('lbath','tile2'), point: pick('lbath','pointtile'),
    part: pick('lbath','partition'), fan: pick('lbath','fan'), ceil: pick('lbath','ceil'), basin: pick('lbath','basin') });
})()`));
console.log('자재 수', JSON.stringify(pools));
ok('벽타일 = 벽·대형 포세린만', pools.wall.n > 0 && Object.keys(pools.wall.subs).every((s) => ['600×1200 대형 포세린', '300×600 벽타일', '기타 타일'].indexOf(s) >= 0), pools.wall);
ok('바닥타일 = 600×600 · 300×300 만', pools.floor.n > 0 && Object.keys(pools.floor.subs).every((s) => ['600×600 포세린', '300×300 바닥타일'].indexOf(s) >= 0), pools.floor);
ok('포인트타일 = 모자이크 계열만', pools.point.n > 0 && Object.keys(pools.point.subs).every((s) => ['모자이크', '수입·모자이크·특수타일'].indexOf(s) >= 0), pools.point);
ok('환풍기 슬롯에 자재 있음', pools.fan.n > 0, pools.fan);
ok('욕실 천장재 슬롯에 자재 있음', pools.ceil.n > 0, pools.ceil);
ok('욕실 천장재 = SMC 5종만(벽지·필름 안 섞임)', pools.ceil.n === 5 && Object.keys(pools.ceil.subs).join() === '욕실 천장재', pools.ceil);
ok('세면대 슬롯에 자재 있음', pools.basin.n > 0, pools.basin);
console.log('파티션(수집 전)', JSON.stringify(pools.part));

/* ---------- 3. 후드에서 LG 삭제 ---------- */
const lg = J(await evalJs(`(function(){
  var before = (matAll() || []).filter(function(m){ return m.category === 'hood' && /^(lg|lg전자|엘지전자)$/i.test(String(m.brand || '').replace(/\\s+/g,'')); }).length;
  var raw = (state.matRawBase || []).slice();
  var fake = { id: 'test-lg-hood-1', category: 'hood', sub_type: '후드', brand: 'LG전자', name: 'LG 후드 시험', model: 'LG-TEST', proposal_ok: true, review_status: '확인완료', inspection_status: '검수완료' };
  state.matRawBase = raw.concat([fake]);
  matApplyOverrides();
  var after = (matAll() || []).filter(function(m){ return m.category === 'hood' && /^(lg|lg전자|엘지전자)$/i.test(String(m.brand || '').replace(/\\s+/g,'')); }).length;
  var hoodN = (matAll() || []).filter(function(m){ return m.category === 'hood'; }).length;
  openMatPicker({ mode: 'slot', space: 'kitchen', item: 'hood' });
  var pool = mpPool().map(function(m){ return m.brand; });
  var lgInPool = pool.filter(function(b){ return /^lg/i.test(String(b || '')); }).length;
  var sheetLg = 0;
  try { sheetLg = (document.getElementById('matSheetBody').textContent.match(/LG/g) || []).length; } catch(e){}
  closeMatPicker();
  state.matRawBase = raw;
  matApplyOverrides();
  return JSON.stringify({ before: before, after: after, hoodN: hoodN, lgInPool: lgInPool, sheetLg: sheetLg });
})()`));
console.log('후드 LG', JSON.stringify(lg));
ok('LG 후드가 카탈로그에 섞여도 목록·후드 고르기에 안 나옴', lg && lg.before === 0 && lg.after === 0 && lg.lgInPool === 0 && lg.sheetLg === 0, lg);

/* ---------- 4. 탭 줄: 고객제안서 (4칸 한 줄) ---------- */
await evalJs(`(function(){ state.tab='finish'; state.finView='pick'; state.finDetail=''; state.finPick='lbath'; state.finCat='타일'; state.finStatus=''; state.fxpEdit=false; render(); window.scrollTo(0,0); return 'ok'; })()`);
await sleep(900);
const tabs = J(await evalJs(`(function(){
  var nav = document.querySelector('.fx-tabs');
  var bs = [].slice.call(nav.querySelectorAll('.fx-tab'));
  var r = bs.map(function(b){ return b.getBoundingClientRect(); });
  return JSON.stringify({ n: bs.length, labels: bs.map(function(b){ return b.textContent.trim(); }),
    oneLine: new Set(r.map(function(x){ return Math.round(x.top); })).size === 1,
    right: Math.round(r[r.length-1].right), navRight: Math.round(nav.getBoundingClientRect().right),
    docW: document.documentElement.scrollWidth,
    sameH: new Set(r.map(function(x){ return Math.round(x.height); })).size === 1 });
})()`));
console.log('탭 줄', JSON.stringify(tabs));
ok('탭 4칸 · 마지막이 고객제안서', tabs && tabs.n === 4 && tabs.labels[3] === '고객제안서', tabs);
ok('390 에서 4칸 한 줄 · 넘침 없음', tabs && tabs.oneLine === true && tabs.sameH === true && tabs.right <= tabs.navRight + 1 && tabs.docW <= 390, tabs);
await shot('01-욕실-타일-탭4');

await evalJs(`(function(){ document.querySelector('.fx-tab-doc').click(); return 'ok'; })()`);
await sleep(900);
const proposal = J(await evalJs(`JSON.stringify({ tab: state.tab, hasProp: /제안서|PROPOSAL/.test((document.getElementById('view')||{}).textContent || '') })`));
ok('고객제안서 버튼 → 제안서 화면', proposal && proposal.tab === 'proposal' && proposal.hasProp === true, proposal);
await shot('02-고객제안서-화면');

/* ---------- 5. 초기화 (2 종류 선택 우측) ---------- */
await evalJs(`(function(){
  var t = (matAll() || []).filter(function(m){ return m.category === 'tile' && m.subType === '600×600 포세린'; })[0];
  var to = (matAll() || []).filter(function(m){ return m.category === 'bath' && m.subType === '양변기'; })[0];
  if (t){ setSlotMaterial('lbath', 'tile1', t); setSlotMaterial('lbath', 'tile2', t); }
  if (to) setSlotMaterial('lbath', 'toilet', to);
  /* proposalOf 는 매번 새 객체라 — 값을 넣은 뒤 다시 읽어 수기 항목·숨김을 적는다. */
  var p = proposalOf(currentSite());
  p.manual = p.manual || {};
  p.manual['lbath'] = [{ id: 'm-test-1', label: '수기시험', brand: '직접', status: 'fixed' }];
  p.itemOff = p.itemOff || {};
  p.itemOff['lbath'] = ['film'];
  saveProposal(p, '');
  fxAddKindToSpace(propSpaceOf('lbath'), '시험종류');
  state.tab='finish'; state.finView='pick'; state.finDetail=''; state.finPick='lbath'; state.finCat='타일'; state.finStatus='';
  render(); window.scrollTo(0,0);
  return 'ok';
})()`);
await sleep(900);
const beforeReset = J(await evalJs(`(function(){
  var p = proposalOf(currentSite());
  var gs = fxCatGroups(p, propSpaceOf('lbath')).map(function(g){ return g.name; });
  var btn = document.querySelector('.fxp-reset');
  var b = btn ? btn.getBoundingClientRect() : null;
  var head = document.querySelectorAll('.fxp-sh')[1];
  return JSON.stringify({ slot1: !!p.slots['lbath.tile1'], slotToilet: !!p.slots['lbath.toilet'],
    kinds: gs, manual: (p.manual['lbath'] || []).length,
    resetBtn: btn ? btn.textContent.trim() : '', resetRight: b ? Math.round(b.right) : -1,
    headRight: head ? Math.round(head.getBoundingClientRect().right) : -1, docW: document.documentElement.scrollWidth });
})()`));
console.log('초기화 전', JSON.stringify(beforeReset));
ok('2 종류 선택 오른쪽에 초기화 버튼', beforeReset && beforeReset.resetBtn === '초기화' && beforeReset.resetRight <= beforeReset.headRight + 1 && beforeReset.docW <= 390, beforeReset);
ok('초기화 전: 자재 2종 · 시험종류 · 수기 항목 있음', beforeReset && beforeReset.slot1 && beforeReset.slotToilet && beforeReset.kinds.indexOf('시험종류') >= 0 && beforeReset.manual === 1, beforeReset);
await shot('03-초기화-전');

await evalJs(`(function(){ document.querySelector('.fxp-reset').click(); return 'ok'; })()`);
await sleep(600);
const cf1 = J(await evalJs(`(function(){
  var ov = document.getElementById('teamConfirmOverlay');
  var card = ov ? ov.querySelector('.tm-cf-card') : null;
  var r = card ? card.getBoundingClientRect() : null;
  return JSON.stringify({ open: !!ov && !ov.hidden, msg: ov && !ov.hidden ? ov.querySelector('.tm-cf-msg').textContent : '',
    centered: r ? Math.abs((r.left + r.width / 2) - 195) < 30 : false,
    no: !!ov && !!ov.querySelector('.tm-cf-btn.no'), yes: !!ov && !!ov.querySelector('.tm-cf-btn.yes') });
})()`));
console.log('초기화 확인', JSON.stringify(cf1));
ok('초기화 → 가운데 예/아니오 모달 · 문구', cf1 && cf1.open === true && cf1.centered === true && cf1.no && cf1.yes
  && /현재 공간의 종류·자재 선택을 초기화하시겠습니까/.test(cf1.msg), cf1);
await shot('04-초기화-확인');

await evalJs(`(function(){ document.querySelector('#teamConfirmOverlay .tm-cf-btn.no').click(); return 'ok'; })()`);
await sleep(500);
const afterNo = J(await evalJs(`JSON.stringify({ slot1: !!proposalOf(currentSite()).slots['lbath.tile1'] })`));
ok('초기화 아니오 → 그대로', afterNo && afterNo.slot1 === true, afterNo);

await evalJs(`(function(){ document.querySelector('.fxp-reset').click(); return 'ok'; })()`);
await sleep(500);
await evalJs(`(function(){ document.querySelector('#teamConfirmOverlay .tm-cf-btn.yes').click(); return 'ok'; })()`);
await sleep(900);
const afterYes = J(await evalJs(`(function(){
  var p = proposalOf(currentSite());
  var gs = fxCatGroups(p, propSpaceOf('lbath'));
  var left = Object.keys(p.slots || {}).filter(function(k){ return k.indexOf('lbath.') === 0; });
  var finish = gs.filter(function(g){ return g.name === '마감재'; })[0];
  return JSON.stringify({ left: left.length, kinds: gs.map(function(g){ return g.name; }),
    finish: finish ? finish.rows.map(function(r){ return r.label; }) : [],
    layout: !!(p.layout && p.layout['lbath']), off: !!(p.itemOff && p.itemOff['lbath']),
    manual: (manualOf(p, 'lbath') || []).length, cat: state.finCat });
})()`));
console.log('초기화 후', JSON.stringify(afterYes));
ok('초기화 예 → 자재 비움 · 종류 기본 · 숨김 되돌림', afterYes && afterYes.left === 0 && !afterYes.layout && !afterYes.off
  && afterYes.kinds.indexOf('시험종류') < 0 && afterYes.kinds[0] === '타일'
  && afterYes.finish.indexOf('문·문틀 필름') >= 0, afterYes);
ok('초기화 예 → 직접 입력(수기) 항목은 남음', afterYes && afterYes.manual === 1, afterYes);
await shot('05-초기화-후');

/* ---------- 6. 편집 → 자재 선택 취소 ---------- */
await evalJs(`(function(){
  var p = proposalOf(currentSite());
  var t = (matAll() || []).filter(function(m){ return m.category === 'tile'; })[0];
  var t2 = (matAll() || []).filter(function(m){ return m.category === 'tile'; })[1];
  setSlotMaterial('lbath', 'tile1', t);
  setSlotMaterial('lbath', 'tile2', t2);
  state.tab='finish'; state.finView='pick'; state.finDetail=''; state.finPick='lbath'; state.finCat='타일'; state.finStatus='';
  state.fxpEdit = true; state.fxpPicked = {};
  render(); window.scrollTo(0,0);
  return 'ok';
})()`);
await sleep(800);
for (let ci = 0; ci < 2; ci++) {
  await evalJs(`(function(){ var c = document.querySelectorAll('.fxp-card:not(.fxp-add)')[${ci}]; if (c) c.click(); return 'ok'; })()`);
  await sleep(250);
}
await sleep(400);
const bar = J(await evalJs(`(function(){
  var b = document.querySelector('.fxp-ebar');
  if (!b) return JSON.stringify({ none: true });
  var bs = [].slice.call(b.querySelectorAll('button'));
  var br = b.getBoundingClientRect();
  var rows = {};
  bs.forEach(function(x){ var t = Math.round(x.getBoundingClientRect().top); rows[t] = (rows[t] || 0) + 1; });
  return JSON.stringify({ labels: bs.map(function(x){ return x.textContent.trim(); }),
    disabled: bs.map(function(x){ return !!x.disabled; }),
    rows: Object.keys(rows).length, rowSizes: Object.keys(rows).map(function(k){ return rows[k]; }).sort(),
    right: Math.round(Math.max.apply(null, bs.map(function(x){ return x.getBoundingClientRect().right; }))),
    left: Math.round(Math.min.apply(null, bs.map(function(x){ return x.getBoundingClientRect().left; }))),
    bottom: Math.round(br.bottom), docW: document.documentElement.scrollWidth });
})()`));
console.log('편집 바', JSON.stringify(bar));
ok('편집 바에 상세정보 · 자재 선택 취소 · 전체적용 · 삭제 · 취소', bar && bar.labels.join('|') === '상세정보|자재 선택 취소|전체적용|삭제|취소', bar);
ok('편집 바 390 안에 두 줄로 깔끔히(위 1 · 아래 4) · 넘침 없음', bar
  && bar.rows === 2 && JSON.stringify(bar.rowSizes) === JSON.stringify([1, 4])
  && bar.left >= 0 && bar.right <= 390 && bar.docW <= 390, bar);
await shot('06-편집-자재선택취소');

await evalJs(`(function(){ document.querySelector('.fxp-ebar [data-act="fxp-unpick"]').click(); return 'ok'; })()`);
await sleep(600);
const cf2 = J(await evalJs(`(function(){
  var ov = document.getElementById('teamConfirmOverlay');
  var card = ov ? ov.querySelector('.tm-cf-card') : null;
  var r = card ? card.getBoundingClientRect() : null;
  return JSON.stringify({ open: !!ov && !ov.hidden, msg: ov && !ov.hidden ? ov.querySelector('.tm-cf-msg').textContent : '',
    centered: r ? Math.abs((r.left + r.width / 2) - 195) < 30 : false });
})()`));
console.log('자재 선택 취소 확인', JSON.stringify(cf2));
ok('자재 선택 취소 → 가운데 확인 모달', cf2 && cf2.open === true && cf2.centered === true && /자재 선택을 취소할까요/.test(cf2.msg), cf2);
await shot('07-자재선택취소-확인');
await evalJs(`(function(){ document.querySelector('#teamConfirmOverlay .tm-cf-btn.yes').click(); return 'ok'; })()`);
await sleep(900);
const unpick = J(await evalJs(`(function(){
  var p = proposalOf(currentSite());
  var gs = fxCatGroups(p, propSpaceOf('lbath'));
  var tile = gs.filter(function(g){ return g.name === '타일'; })[0];
  return JSON.stringify({ slot1: !!p.slots['lbath.tile1'], slot2: !!p.slots['lbath.tile2'],
    labels: tile.rows.map(function(r){ return r.label; }), picked: Object.keys(state.fxpPicked || {}).length });
})()`));
console.log('자재 선택 취소 후', JSON.stringify(unpick));
ok('자재 선택 취소 → 고른 자재만 비움 · 항목 이름 그대로', unpick && unpick.slot1 === false && unpick.slot2 === false
  && JSON.stringify(unpick.labels) === JSON.stringify(['벽타일', '바닥타일', '포인트타일']), unpick);
await shot('08-자재선택취소-후');

/* ---------- 7. 예전 현장(저장된 layout) 도 새 구조로 보이는지 ---------- */
const legacy = J(await evalJs(`(function(){
  var p = proposalOf(currentSite());
  var old = null;
  p.layout = p.layout || {};
  p.layout['lbath'] = [
    { k: 'tile1', label: '타일', kind: 'palette' },
    { k: 'tile2', label: '타일 / 필름', kind: 'palette' },
    { k: 'film', label: '문·문틀 필름', kind: 'palette' },
    { k: 'toilet', label: '양변기', kind: 'product' }
  ];
  delete p.itemOff;
  old = (matAll() || []).filter(function(m){ return m.category === 'tile'; })[0];
  p.slots['lbath.tile1'] = snapshotOf(old);
  saveProposal(p, '');
  var gs = fxCatGroups(proposalOf(currentSite()), propSpaceOf('lbath'));
  var tile = gs.filter(function(g){ return g.name === '타일'; })[0];
  var finish = gs.filter(function(g){ return g.name === '마감재'; })[0];
  return JSON.stringify({
    kinds: gs.map(function(g){ return g.name; }),
    tile: tile ? tile.rows.map(function(r){ return r.label + ':' + (r.v ? 'O' : '-'); }) : [],
    finish: finish ? finish.rows.map(function(r){ return r.label; }) : [],
    slotKept: !!proposalOf(currentSite()).slots['lbath.tile1']
  });
})()`));
console.log('예전 현장 migration', JSON.stringify(legacy));
ok('저장된 옛 layout 도 타일이 맨 앞 · 3분할 · 마감재 중복 없음', legacy && legacy.kinds[0] === '타일'
  && legacy.tile.length === 3 && legacy.tile[0].indexOf('벽타일:O') === 0 && legacy.tile[2].indexOf('포인트타일:') === 0
  && legacy.finish.indexOf('타일') < 0 && legacy.slotKept === true, legacy);

/* ---------- 8. 360px · PC 폭 ---------- */
await cdp(ws, 'Emulation.setDeviceMetricsOverride', { width: 360, height: 800, deviceScaleFactor: 2, mobile: true });
await sleep(400);
await evalJs(`(function(){ state.fxpEdit=false; state.finCat='타일'; render(); window.scrollTo(0,0); return 'ok'; })()`);
await sleep(700);
const narrow = J(await evalJs(`(function(){
  var nav = document.querySelector('.fx-tabs');
  var r = [].slice.call(nav.querySelectorAll('.fx-tab')).map(function(b){ return b.getBoundingClientRect(); });
  var res = document.querySelector('.fxp-reset');
  return JSON.stringify({ oneLine: new Set(r.map(function(x){ return Math.round(x.top); })).size === 1,
    right: Math.round(r[r.length-1].right), navRight: Math.round(nav.getBoundingClientRect().right),
    docW: document.documentElement.scrollWidth, reset: !!res });
})()`));
ok('360px 에서도 탭 4칸 한 줄 · 넘침 없음', narrow && narrow.oneLine === true && narrow.right <= narrow.navRight + 1 && narrow.docW <= 360, narrow);
await shot('09-360-탭4');

await cdp(ws, 'Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
await sleep(500);
await evalJs(`(function(){ state.finCat=''; state.finPick='lbath'; render(); window.scrollTo(0,0); return 'ok'; })()`);
await sleep(800);
await shot('10-1280-욕실-타일');

/* ---------- 9. v40.36b — 방문하드웨어 · 전체적용 · 이너솔 ---------- */
await cdp(ws, 'Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
await evalJs(`(function(){ state.fxpEdit=false; state.fxpPicked={}; state.finDetail=''; render(); return 'ok'; })()`);
await sleep(500);

/* (1) 분류 이름표 · 세부분류 · 예전 조건 호환 */
const hw = J(await evalJs(`JSON.stringify({
  cat: matCatLabel('handle'), rail: mpRailLabel('handle'), subs: SUB_TYPE_ORDER.handle,
  legacy: finNormFilter({ cat: 'handle', sub: '손잡이', exact: true }),
  slot: SLOT_FILTER.handle
})`));
console.log('방문하드웨어', JSON.stringify(hw));
ok('분류 이름표가 `방문하드웨어` (자재 레일 포함)', hw && hw.cat === '방문하드웨어' && hw.rail === '방문하드웨어', hw);
ok('세부분류 = 일반손잡이 · 스탭도어용 · 히든도어용', hw && JSON.stringify(hw.subs) === JSON.stringify(['일반손잡이', '스탭도어용', '히든도어용']), hw);
ok('예전 `손잡이` 조건은 셋 모두로 읽힘', hw && hw.legacy && !hw.legacy.sub && Array.isArray(hw.legacy.subs) && hw.legacy.subs.length === 3, hw);

/* (2) 문짝·문틀 이 있는 모든 공간의 3번 자재 선택에 방문하드웨어 */
const hwSpaces = J(await evalJs(`(function(){
  var out = {};
  ['entry','living','kitchen','master','entrance','middle'].forEach(function(k){
    var sp = propSpaceOf(k); if (!sp) return;
    var gs = fxCatGroups(proposalOf(currentSite()), sp);
    var g = gs.filter(function(x){ return x.name === '문짝·문틀'; })[0];
    out[k] = g ? g.rows.map(function(r){ return r.label; }) : [];
  });
  return JSON.stringify(out);
})()`));
console.log('문짝·문틀 자재 선택', JSON.stringify(hwSpaces));
ok('현관·거실·주방·안방·입구방·중간방 문짝·문틀에 `방문하드웨어`', Object.keys(hwSpaces).length === 6
  && Object.keys(hwSpaces).every(function(k){ return hwSpaces[k].indexOf('방문하드웨어') >= 0; }), hwSpaces);

/* (3) 방문하드웨어 슬롯이 handle 자재를 잡고 일반손잡이로 보이는지 */
const hp = J(await evalJs(`(function(){
  openMatPicker({ mode: 'slot', space: 'entry', item: 'handle' });
  var list = mpPool();
  var subs = {}; list.forEach(function(m){ subs[m.subType] = (subs[m.subType] || 0) + 1; });
  var out = { n: list.length, subs: subs, cats: Array.from(new Set(list.map(function(m){ return m.category; }))) };
  closeMatPicker();
  return JSON.stringify(out);
})()`));
console.log('방문하드웨어 슬롯', JSON.stringify(hp));
ok('방문하드웨어 슬롯 = handle 자재 · 일반손잡이로 걸림', hp && hp.n > 0 && hp.cats.join() === 'handle' && hp.subs['일반손잡이'] > 0, hp);
await evalJs(`(function(){ openMatPicker({ mode: 'slot', space: 'entry', item: 'handle' }); return 'ok'; })()`);
await sleep(1000);
await shot('14-방문하드웨어-고르기');
await evalJs(`(function(){ closeMatPicker(); return 'ok'; })()`);
await sleep(300);

/* (4) 이너솔 — 데이터 패치 3종(이노솔·바리솔·미러솔)을 넣어 전용 칸과 SMC 칸을 확인 */
const ino = J(await evalJs(`(function(){
  var raw = (state.matRawBase || []).slice();
  function fake(id, category, sub, brand, name){
    return { id: id, category: category, sub_type: sub, brand: brand, name: name, model: id,
      proposal_ok: true, review_status: '확인완료', inspection_status: '검수완료' };
  }
  /* data/v4036-inosol.json 과 같은 모양(bath · sub_type 이노솔) + 분류가 달라 들어온 경우 하나 */
  state.matRawBase = raw.concat([
    fake('test-inosol-1', 'bath', '이노솔', '이노솔', '이노솔'),
    fake('test-inosol-2', 'bath', '이노솔', '바리솔(Barrisol)', '바리솔'),
    fake('test-inosol-3', 'film', '인테리어필름(일반)', '미러솔', '미러솔'),
    /* 같은 날 데이터 수집분 모양: 분류 bath · 세부분류 욕실 천장재(SMC) */
    fake('test-smc-1', 'bath', '욕실 천장재', '이삼건축', '평천장 SMC')
  ]);
  matApplyOverrides();
  function pick(space, item){
    openMatPicker({ mode: 'slot', space: space, item: item });
    var ids = mpPool().map(function(m){ return m.id; });
    closeMatPicker();
    return ids;
  }
  var mine = pick('lbath', 'inosol');
  var ceil = pick('lbath', 'ceil');
  var gs = fxCatGroups(proposalOf(currentSite()), propSpaceOf('lbath')).filter(function(g){ return g.name === '마감재'; })[0];
  var out = { mine: mine.filter(function(id){ return id.indexOf('test-inosol') === 0; }),
    mineSmc: mine.filter(function(id){ return id === 'test-smc-1'; }),
    ceilIno: ceil.filter(function(id){ return id.indexOf('test-inosol') === 0; }),
    ceilSmc: ceil.filter(function(id){ return id === 'test-smc-1'; }),
    rows: gs ? gs.rows.map(function(r){ return r.label; }) : [] };
  state.matRawBase = raw;
  matApplyOverrides();
  return JSON.stringify(out);
})()`));
console.log('이너솔', JSON.stringify(ino));
ok('욕실 `이너솔` 칸이 이노솔 · 바리솔 · 미러솔 3종을 잡음', ino && ino.mine.length === 3, ino);
ok('`욕실 천장재`(SMC)에는 이너솔 3종이 섞이지 않음', ino && ino.ceilIno.length === 0, ino);
ok('SMC 천장 수집분(bath · 욕실 천장재)은 `욕실 천장재` 칸에만 걸림', ino && ino.ceilSmc.length === 1 && ino.mineSmc.length === 0, ino);
ok('욕실 마감재 = 욕실 천장재 · 이너솔 · 문·문틀 필름', ino && JSON.stringify(ino.rows) === JSON.stringify(['욕실 천장재', '이너솔', '문·문틀 필름']), ino);

/* 이너솔 칸 시안 — 데이터 패치 3종을 다시 넣고 욕실 마감재 화면을 찍는다 */
await evalJs(`(function(){
  state._inoRaw = (state.matRawBase || []).slice();
  function fake(id, category, brand, name){
    return { id: id, category: category, sub_type: '이노솔', brand: brand, name: name, model: id,
      proposal_ok: true, review_status: '확인완료', inspection_status: '검수완료' };
  }
  state.matRawBase = state._inoRaw.concat([
    fake('test-inosol-1', 'bath', '이너솔', '이노솔'),
    fake('test-inosol-2', 'bath', '바리솔(Barrisol)', '바리솔'),
    fake('test-inosol-3', 'bath', '미러솔', '미러솔')
  ]);
  matApplyOverrides();
  state.tab='finish'; state.finView='pick'; state.finDetail=''; state.finPick='lbath'; state.finCat='마감재'; state.finStatus='';
  state.fxpEdit=false; state.fxpPicked={};
  render(); window.scrollTo(0,0);
  return 'ok';
})()`);
await sleep(1000);
await shot('15-욕실-마감재-이너솔');
await evalJs(`(function(){
  state.matRawBase = state._inoRaw || [];
  delete state._inoRaw;
  matApplyOverrides();
  state.finCat = '';
  render();
  return 'ok';
})()`);
await sleep(400);

/* (5) 전체적용 — 현관 방문하드웨어 자재를 다른 공간 같은 품목에 */
const seedAll = J(await evalJs(`(function(){
  var m = (matAll() || []).filter(function(x){ return x.category === 'handle'; })[0];
  if (m) setSlotMaterial('entry', 'handle', m);
  state.tab='finish'; state.finView='pick'; state.finDetail=''; state.finPick='entry'; state.finCat='문짝·문틀'; state.finStatus='';
  state.fxpEdit = true; state.fxpPicked = {}; state.fxpPicked['entry.handle'] = 1;
  render(); window.scrollTo(0,0);
  return JSON.stringify({ id: m ? m.id : '' });
})()`));
await sleep(900);
const barAll = J(await evalJs(`(function(){
  var btn = document.querySelector('.fxp-ebar [data-act="fxp-applyall"]');
  var b = document.querySelector('.fxp-ebar');
  var bs = b ? [].slice.call(b.querySelectorAll('button')) : [];
  return JSON.stringify({ has: !!btn, disabled: btn ? !!btn.disabled : null,
    rows: bs.length ? new Set(bs.map(function(x){ return Math.round(x.getBoundingClientRect().top); })).size : 0,
    docW: document.documentElement.scrollWidth });
})()`));
ok('자재가 골라진 항목을 체크하면 `전체적용` 활성', barAll && barAll.has === true && barAll.disabled === false, barAll);
ok('편집 바 390 두 줄 · 넘침 없음(현관)', barAll && barAll.rows === 2 && barAll.docW <= 390, barAll);

/* 360px 에서도 다섯 버튼 글자가 잘리지 않는지 */
await cdp(ws, 'Emulation.setDeviceMetricsOverride', { width: 360, height: 800, deviceScaleFactor: 2, mobile: true });
await sleep(300);
await evalJs(`(function(){ render(); window.scrollTo(0,0); return 'ok'; })()`);
await sleep(700);
const bar360 = J(await evalJs(`(function(){
  var bs = [].slice.call(document.querySelectorAll('.fxp-ebar button'));
  return JSON.stringify({ n: bs.length,
    clipped: bs.filter(function(b){ return b.scrollWidth > b.clientWidth + 1; }).map(function(b){ return b.textContent.trim(); }),
    right: bs.length ? Math.round(Math.max.apply(null, bs.map(function(b){ return b.getBoundingClientRect().right; }))) : 0,
    docW: document.documentElement.scrollWidth,
    rows: new Set(bs.map(function(b){ return Math.round(b.getBoundingClientRect().top); })).size });
})()`));
ok('360px 에서도 편집 바 다섯 버튼 글자 잘림 없음 · 넘침 없음', bar360 && bar360.n === 5 && bar360.clipped.length === 0
  && bar360.right <= 360 && bar360.docW <= 360, bar360);
await shot('16-360-편집바');
await cdp(ws, 'Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
await sleep(300);
await evalJs(`(function(){ render(); window.scrollTo(0,0); return 'ok'; })()`);
await sleep(500);
await shot('11-방문하드웨어-편집바');

await evalJs(`document.querySelector('.fxp-ebar [data-act="fxp-applyall"]').click(); 'ok'`);
await sleep(600);
const cf3 = J(await evalJs(`(function(){
  var ov = document.getElementById('teamConfirmOverlay');
  var card = ov ? ov.querySelector('.tm-cf-card') : null;
  var r = card ? card.getBoundingClientRect() : null;
  return JSON.stringify({ open: !!ov && !ov.hidden, msg: ov && !ov.hidden ? ov.querySelector('.tm-cf-msg').textContent : '',
    centered: r ? Math.abs((r.left + r.width / 2) - 195) < 30 : false,
    no: !!ov && !!ov.querySelector('.tm-cf-btn.no'), yes: !!ov && !!ov.querySelector('.tm-cf-btn.yes') });
})()`));
console.log('전체적용 확인', JSON.stringify(cf3));
ok('전체적용 → 가운데 예/아니오 확인 · 어느 공간 몇 개인지', cf3 && cf3.open === true && cf3.centered === true && cf3.no && cf3.yes
  && /전체 적용할까요/.test(cf3.msg) && /거실/.test(cf3.msg) && /개/.test(cf3.msg), cf3);
await shot('12-전체적용-확인');
await evalJs(`document.querySelector('#teamConfirmOverlay .tm-cf-btn.no').click(); 'ok'`);
await sleep(500);
const allNo = J(await evalJs(`JSON.stringify({ living: !!proposalOf(currentSite()).slots['living.handle'] })`));
ok('전체적용 아니오 → 다른 공간 그대로', allNo && allNo.living === false, allNo);

await evalJs(`document.querySelector('.fxp-ebar [data-act="fxp-applyall"]').click(); 'ok'`);
await sleep(500);
await evalJs(`document.querySelector('#teamConfirmOverlay .tm-cf-btn.yes').click(); 'ok'`);
await sleep(1000);
const allYes = J(await evalJs(`(function(){
  var p = proposalOf(currentSite());
  var keys = Object.keys(p.slots || {}).filter(function(k){ return /\\.handle$/.test(k); }).sort();
  var base = String((p.slots['entry.handle'] || {}).materialId || '');
  var same = !!base && keys.every(function(k){ return String(p.slots[k].materialId || '') === base; });
  return JSON.stringify({ keys: keys, same: same, picked: Object.keys(state.fxpPicked || {}).length });
})()`));
console.log('전체적용 후', JSON.stringify(allYes));
ok('전체적용 예 → 거실·주방·안방·입구방·중간방에 같은 자재(6칸)', allYes && allYes.keys.length === 6
  && allYes.keys.indexOf('entry.handle') >= 0 && allYes.keys.indexOf('lbath.handle') < 0 && allYes.same === true, allYes);
await shot('13-전체적용-후');

/* ---------- 8. 탭 전환 스모크 ---------- */
await cdp(ws, 'Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
for (const t of ['home', 'schedule', 'finish', 'materials', 'proposal']) {
  await evalJs(`(function(){ state.tab = ${JSON.stringify(t)}; state.finDetail = ''; render(); return 'ok'; })()`);
  await sleep(400);
}
ok('탭 전환 중 스크립트 예외 없음', problems.length === 0, problems.slice(0, 3));

console.log('\n결과: ' + res.filter(Boolean).length + '/' + res.length + ' · 예외 ' + problems.length);
if (problems.length) console.log(problems.slice(0, 6).join('\n'));
ws.close();
chrome.kill('SIGKILL');
await (app.stop ? app.stop() : Promise.resolve());
process.exit(0);
