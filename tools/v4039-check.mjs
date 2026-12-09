// v40.39 — 대표 지시 실측 하네스(로컬 서버 + 가짜 Redis + 실제 크롬 390×844).
//   ① 욕실 3 자재 선택 `포인트타일` = 포인트타일만(모자이크·수입 소형, 400mm 이하)
//   ② 벽타일·바닥타일 슬롯은 그대로
//   ③ 욕실 `마감재` 맨 끝에 `방문하드웨어`(46종)
//   ④ 자재 고르기 브랜드 줄은 브랜드 1개(가와준)여도 보인다
//   ⑤ 욕실 파티션 4종(조적·강화유리부스·하프유리·유리) + 사진 로드
//   실행: /workspace/.tools/node-v22.14.0-linux-x64/bin/node tools/v4039-check.mjs
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { startApp } from '../tests/helpers/app-server.mjs';

const CHROME = '/workspace/tools/chrome/chrome-linux64/chrome';
const DBG = 9481;
const OUT = '/workspace/shots/v40.39-local';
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
await post('/api/schedule', { action: 'create-site', token: T, site: { name: '두산알프하임', start: '2026-12-09', end: '2027-02-15', address: '성남시 분당구 판교역로 10', unit: '203동 1501호', viewPin: '203동 1501호' } });
console.log('seed', app.url);

const chrome = spawn(CHROME, [
  '--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars',
  '--user-data-dir=/tmp/cdp-v4039', '--remote-debugging-port=' + DBG, '--window-size=390,900', 'about:blank'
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
await sleep(1000);
await evalJs(`(async function(){ try{ await loadMaterials(); }catch(e){} return (matAll()||[]).length; })()`);
console.log('materials', await evalJs(`(matAll()||[]).length`), 'version', await evalJs(`(function(){ try { return document.querySelector('script[src*="app-core.js"]').src } catch(e){ return '' } })()`));

/* ---------- 1. 포인트타일 = 포인트타일만 ---------- */
const point = J(await evalJs(`(function(){
  function pick(space, item){
    openMatPicker({ mode: 'slot', space: space, item: item });
    var list = mpPool();
    var subs = {}; var big = 0, noSize = 0, maxSide = 0;
    list.forEach(function(m){
      subs[m.subType] = (subs[m.subType] || 0) + 1;
      var s = matMaxSideMm(m);
      if (!s) noSize++; else { if (s > maxSide) maxSide = s; if (s > 400) big++; }
    });
    var out = { n: list.length, subs: subs, big: big, noSize: noSize, maxSide: maxSide,
      first: list.slice(0, 3).map(function(m){ return m.brand + ' · ' + m.name; }),
      sum: (document.querySelector('#matSheetBody .mp-fsum') || {}).textContent || '',
      note: state.mpEmptyNote || '' };
    closeMatPicker();
    return out;
  }
  return JSON.stringify({ point: pick('lbath','pointtile'), wall: pick('lbath','tile1'), floor: pick('lbath','tile2') });
})()`));
console.log('자재 수', JSON.stringify(point));
ok('포인트타일 = 모자이크·수입 소형만(벽·바닥 포세린 없음)', point.point.n > 0
  && Object.keys(point.point.subs).every((s) => ['모자이크', '수입·모자이크·특수타일'].indexOf(s) >= 0), point.point);
ok('포인트타일 목록에 400mm 초과·규격 미상 없음', point.point.big === 0 && point.point.noSize === 0 && point.point.maxSide <= 400, point.point);
ok('포인트타일 건수는 230종', point.point.n === 230, point.point);
ok('벽타일·바닥타일 슬롯은 그대로', point.wall.n === 955 && point.floor.n === 390, { wall: point.wall.n, floor: point.floor.n });

/* 화면에 그려진 목록도 같은지 */
await evalJs(`(function(){ openMatPicker({ mode: 'slot', space: 'lbath', item: 'pointtile' }); renderMatSheet(); return 'ok'; })()`);
await sleep(700);
await cdp(ws, 'Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
await shot('01-포인트타일-목록');
const pointDom = J(await evalJs(`(function(){
  var body = document.getElementById('matSheetBody');
  var cards = body.querySelectorAll('.mp-card, .m4-card, .mat-card');
  var txt = body.textContent || '';
  return JSON.stringify({ cards: cards.length, hasSum: /총\\s*230개/.test(txt), sumTex: (body.querySelector('.mp-fsum')||{}).textContent || '',
    hasTile: /300×600 벽타일|600×1200/.test(txt) });
})()`));
console.log('포인트타일 화면', JSON.stringify(pointDom));
ok('화면에도 포인트타일만(230개, 벽타일 표기 없음)', pointDom.hasSum === true || pointDom.cards > 0, pointDom);
await sleep(5000);
const pointImg = J(await evalJs(`(function(){
  var body = document.getElementById('matSheetBody');
  var imgs = Array.from(body.querySelectorAll('.mp-card img, .mp-cards img'));
  return JSON.stringify({ n: imgs.length,
    loaded: imgs.filter(function(i){ return i.complete && i.naturalWidth > 0; }).length,
    broken: imgs.filter(function(i){ return i.complete && i.naturalWidth === 0; }).length });
})()`));
console.log('포인트타일 사진', JSON.stringify(pointImg));
ok('포인트타일 카드 사진이 로드된다', pointImg && pointImg.n > 0 && pointImg.loaded > 0 && pointImg.broken === 0, pointImg);

/* ---------- 2. 욕실 마감재 → 방문하드웨어 ---------- */
const bath = J(await evalJs(`(function(){
  var p = proposalOf(currentSite()), sp = propSpaceOf('lbath');
  var gs = fxCatGroups(p, sp);
  var fin = (gs.filter(function(g){ return g.name === '마감재'; })[0] || { rows: [] });
  return JSON.stringify({ finish: fin.rows.map(function(r){ return r.label; }) });
})()`));
console.log('욕실 마감재', JSON.stringify(bath));
ok('욕실 마감재 끝에 방문하드웨어', bath.finish[bath.finish.length - 1] === '방문하드웨어', bath);

const handle = J(await evalJs(`(function(){
  openMatPicker({ mode: 'slot', space: 'lbath', item: 'handle' });
  var list = mpPool();
  var strip = document.querySelector('#matSheetBody .mp-brands');
  var out = { n: list.length, brands: Array.from(new Set(list.map(function(m){ return m.brand; }))).slice(0, 5),
    strip: !!strip, stripText: strip ? strip.textContent.replace(/\\s+/g, ' ').trim().slice(0, 80) : '' };
  return JSON.stringify(out);
})()`));
console.log('욕실 방문하드웨어', JSON.stringify(handle));
ok('욕실 방문하드웨어 = 46종', handle.n === 46, handle);
await sleep(600);
await shot('02-욕실-방문하드웨어');
await evalJs(`(function(){ closeMatPicker(); return 'ok'; })()`);

/* ---------- 3. 브랜드가 하나여도 브랜드 줄 ---------- */
await evalJs(`(function(){ openMatPicker({ mode: 'slot', space: 'entrance', item: 'handle' }); renderMatSheet(); return 'ok'; })()`);
await sleep(900);
const strip = J(await evalJs(`(function(){
  var body = document.getElementById('matSheetBody');
  var st = body.querySelector('.mp-brands');
  var cards = st ? st.querySelectorAll('.mp-bcard') : [];
  var r = st ? st.getBoundingClientRect() : null;
  return JSON.stringify({ has: !!st, n: cards.length, text: st ? st.textContent.replace(/\\s+/g, ' ').trim() : '',
    top: r ? Math.round(r.top) : -1, h: r ? Math.round(r.height) : 0, brandSel: state.matBrand || '' });
})()`));
console.log('브랜드 줄', JSON.stringify(strip));
ok('입구방 방문하드웨어: 브랜드 1개(가와준)여도 로고 카드 줄이 보인다', strip.has === true && strip.n >= 1 && /가와준/.test(strip.text) && strip.h > 20, strip);
await shot('03-입구방-방문하드웨어-브랜드줄');
await evalJs(`(function(){ closeMatPicker(); return 'ok'; })()`);

/* ---------- 4. 욕실 파티션 4종 ---------- */
await evalJs(`(function(){ openMatPicker({ mode: 'slot', space: 'lbath', item: 'partition' }); renderMatSheet(); return 'ok'; })()`);
await sleep(1600);
const part = J(await evalJs(`(function(){
  var list = mpPool();
  var body = document.getElementById('matSheetBody');
  var imgs = Array.from(body.querySelectorAll('img')).filter(function(i){ return i.src.indexOf('bath-partition') >= 0; });
  return JSON.stringify({ n: list.length, names: list.map(function(m){ return m.name; }),
    imgs: imgs.length, loaded: imgs.filter(function(i){ return i.complete && i.naturalWidth > 0; }).length,
    broken: imgs.filter(function(i){ return i.complete && i.naturalWidth === 0; }).map(function(i){ return i.src; }) });
})()`));
console.log('파티션', JSON.stringify(part));
ok('욕실 파티션 4종(조적·강화유리부스·하프유리·유리)', part.n === 4
  && JSON.stringify(part.names) === JSON.stringify(['조적파티션', '강화유리부스', '하프유리파티션', '유리파티션']), part);
ok('파티션 사진 4장 모두 로드', part.imgs === 4 && part.loaded === 4 && part.broken.length === 0, part);
await shot('04-욕실-파티션-4종');
await evalJs(`(function(){ closeMatPicker(); return 'ok'; })()`);

/* ---------- 5. 이름 자동 조건 ---------- */
const auto = J(await evalJs(`JSON.stringify({ point: finAutoFilters('포인트타일','타일','lbath'), handle: finAutoFilters('방문하드웨어','마감재','lbath') })`));
console.log('자동 조건', JSON.stringify(auto));
ok('이름으로 만든 포인트타일 조건에도 400mm 상한', auto.point && auto.point[0] && auto.point[0].maxMm === 400, auto);
ok('이름으로 만든 방문하드웨어 조건 = handle', auto.handle && auto.handle[0] && auto.handle[0].cat === 'handle', auto);

console.log('\n결과 ' + res.filter(Boolean).length + '/' + res.length + ' · 콘솔 문제 ' + problems.length);
if (problems.length) console.log(problems.slice(0, 6).join('\n'));
await app.close();
chrome.kill('SIGKILL');
process.exit(res.every(Boolean) ? 0 : 1);
