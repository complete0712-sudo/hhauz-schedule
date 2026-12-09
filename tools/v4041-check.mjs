// v40.41 실측 (390×844) — 카탈로그 15,084종 병합 · 이미지 4종 교체 · 브랜드 로고 6종
//   ① 카탈로그 15,084종 · 분류별 건수(걸레받이 26 · 몰딩 456 · 방문하드웨어 382 · 가구필름 1,121 · 세라믹 상판 145 …)
//   ② 걸레받이 — 영림·예림·락소 26종, 브랜드 줄에 예림 로고(이미지)·락소 워드마크(SVG)
//   ③ 방문하드웨어 — 382종, `히든도어용` 칩 42종, 도무스메탈·예림 로고
//   ④ 가구필름 1,121종 · 몰딩 456종
//   ⑤ 계림바스 19 · 티앤피세라믹 140 · 두영조명 18 · 욕실 조적파티션 사진 로드(깨진 사진 0)
//   ⑥ 콘솔 오류 0
//   로컬: node tools/v4041-check.mjs
//   라이브(읽기 전용): node tools/v4041-check.mjs --live https://hhauz-schedule.vercel.app
import { spawn } from 'node:child_process';
import fs from 'node:fs';
/* v40.49 — 관리자 비밀번호는 코드에 적지 않는다(공개 저장소). 실행할 때 HHAUZ_PIN 환경변수로 넣는다. */
const HH_PIN = process.env.HHAUZ_PIN || '';
if (!HH_PIN && process.argv.includes('--live')) { console.error('HHAUZ_PIN 환경변수가 필요합니다'); process.exit(1); }
/* 실제 사이트(운영 데이터)를 건드리는 스크립트 — HHAUZ_LIVE=1 일 때만 돈다. */
if (process.argv.includes('--live') && process.env.HHAUZ_LIVE !== '1') { console.error('실제 사이트용입니다. HHAUZ_LIVE=1 을 함께 주어야 실행됩니다.'); process.exit(1); }

const LIVE = process.argv.indexOf('--live') >= 0;
const LIVE_URL = (process.argv[process.argv.indexOf('--live') + 1] || 'https://hhauz-schedule.vercel.app').replace(/\/$/, '');
const PIN = LIVE ? HH_PIN : '7015';
const CHROME = '/workspace/tools/chrome/chrome-linux64/chrome';
const DBG = LIVE ? 9595 : 9594;
const OUT = LIVE ? '/workspace/shots/v40.41-live' : '/workspace/shots/v40.41-local';
fs.mkdirSync(OUT, { recursive: true });
const env = Object.assign({}, process.env, {
  LD_LIBRARY_PATH: (process.env.LD_LIBRARY_PATH || '') +
    ':/workspace/tools/chrome/deps/usr/lib/x86_64-linux-gnu:/workspace/tools/libs2/usr/lib/x86_64-linux-gnu:/workspace/tools/chrome/deps/lib/x86_64-linux-gnu'
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let app = null;
let BASE = LIVE_URL;
if (!LIVE) {
  const { startApp } = await import('../tests/helpers/app-server.mjs');
  app = await startApp({ env: { EDIT_PIN: PIN } });
  BASE = app.url;
}
const post = async (path, body) => {
  const r = await fetch(BASE + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return r.json();
};
const login = await post('/api/schedule', { action: 'login', pin: PIN });
const T = login.token;
if (!T) { console.error('로그인 실패', login); process.exit(2); }
if (!LIVE) {
  await post('/api/schedule', { token: T, action: 'create-site',
    site: { name: '두산알프하임', start: '2026-12-09', end: '2027-02-15', address: '성남시 분당구 판교역로 10', unit: '203동 1501호', viewPin: '203동 1501호' } });
}
console.log((LIVE ? '라이브 ' : '로컬 ') + BASE, '· PIN', PIN);

const chrome = spawn(CHROME, [
  '--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars',
  '--user-data-dir=/tmp/cdp-v4041-' + (LIVE ? 'live' : 'local'), '--remote-debugging-port=' + DBG, '--window-size=390,900', 'about:blank'
], { env, stdio: ['ignore', 'ignore', 'inherit'] });
async function targets() {
  for (let i = 0; i < 160; i++) {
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
const ok = (n, c, x) => { res.push(!!c); console.log((c ? 'ok   ' : 'FAIL ') + n + (c ? '' : (x == null ? '' : '  → ' + String(typeof x === 'string' ? x : JSON.stringify(x)).slice(0, 900)))); };
const J = (v) => { try { return typeof v === 'string' ? JSON.parse(v) : v; } catch (e) { return v; } };

/* ---------- 로그인 · 현장 선택 ---------- */
await cdp(ws, 'Page.navigate', { url: BASE + '/admin' });
await sleep(2500);
await evalJs(`localStorage.setItem('hhauz:edit-token', ${JSON.stringify(T)}); 'ok'`);
await cdp(ws, 'Page.navigate', { url: BASE + '/admin' });
await sleep(6000);
const site = J(await evalJs(`(function(){ var s=(state.sites||[])[0]; if(!s) return JSON.stringify({ none: true }); state.currentSiteId=s.id; try{ selectSite(s.id); }catch(e){} return JSON.stringify({ id: s.id, name: s.name }); })()`));
console.log('현장', JSON.stringify(site));
ok('관리자 로그인 · 현장 열림', !site.none, site);
const ver = await evalJs(`(function(){ try { return document.querySelector('script[src*="app-core.js"]').src } catch(e){ return '' } })()`);
console.log('app-core', ver);
ok('화면 판 v40.41', /v=40\.41/.test(String(ver)), ver);
const nMat = await evalJs(`(async function(){ try{ await loadMaterials(); }catch(e){} return (matAll()||[]).length; })()`);
await sleep(1000);
ok('카탈로그 15,084종', nMat === 15084, nMat);

/* ---------- ① 분류별 건수 ---------- */
const counts = J(await evalJs(`(function(){
  var c = {};
  (matAll()||[]).forEach(function(m){ var k = matCatKey(m.category||''); c[k] = (c[k]||0)+1; });
  return JSON.stringify(c);
})()`));
console.log('분류', JSON.stringify(counts));
ok('걸레받이 26종', counts.baseboard === 26, counts.baseboard);
ok('몰딩 456종(화면 몰딩 + 데코몰딩)', counts.molding + counts.deco_molding === 456, { molding: counts.molding, deco: counts.deco_molding });
ok('방문하드웨어 382종', counts.handle === 382, counts.handle);
ok('가구 필름 1,121종', counts.furniture_film === 1121, counts.furniture_film);
ok('세라믹 상판 725종(기존 592 + 133)', counts.countertop === 725, counts.countertop);
ok('유리·거울 42종(기존 10 + 32)', counts.glass_mirror === 42, counts.glass_mirror);
ok('문짝·도어 392종', counts.door === 392, counts.door);

/* ---------- ② 걸레받이 ---------- */
const base = J(await evalJs(`(function(){
  openMatPicker({ mode: 'slot', space: 'living', item: 'baseboard' });
  var list = mpPool();
  var subs = {}; list.forEach(function(m){ subs[m.subType] = (subs[m.subType]||0)+1; });
  return JSON.stringify({ n: list.length, subs: subs,
    brands: Array.from(new Set(list.map(function(m){ return m.brand; }))),
    names: list.slice(0, 4).map(function(m){ return m.brand + ' · ' + m.name; }) });
})()`));
console.log('걸레받이', JSON.stringify(base));
ok('걸레받이 26종(영림 9 · 예림 10 · 락소 7)', base.n === 26 && base.brands.length === 3
  && base.brands.indexOf('영림') >= 0 && base.brands.indexOf('예림') >= 0 && base.brands.indexOf('락소(LAXO)') >= 0, base);
await evalJs(`(function(){ renderMatSheet(); return 'ok'; })()`);
await sleep(1200);
const baseDom = J(await evalJs(`(function(){
  var st = document.querySelector('#matSheetBody .mp-brands');
  var cards = st ? Array.prototype.slice.call(st.querySelectorAll('.mp-bcard')) : [];
  return JSON.stringify({ has: !!st, n: cards.length,
    text: st ? st.textContent.replace(/\\s+/g,' ').trim() : '',
    logos: cards.map(function(c){ var im = c.querySelector('img'); return (im ? im.getAttribute('src') : (c.querySelector('svg') ? 'svg:' + (c.querySelector('svg').getAttribute('aria-label')||'') : 'none')); }),
    marks: cards.filter(function(c){ return c.querySelector('.mp-blogo.is-mark'); }).length });
})()`));
console.log('걸레받이 브랜드 줄', JSON.stringify(baseDom));
ok('걸레받이 브랜드 줄 3곳 · 텍스트 배지 아님', baseDom.has && baseDom.n === 3 && baseDom.marks === 0, baseDom);
ok('예림 로고 이미지(yerim.png)', baseDom.logos.join(' ').indexOf('yerim.png') >= 0, baseDom.logos);
ok('락소 워드마크(SVG)', baseDom.logos.join(' ').toLowerCase().indexOf('svg:락소') >= 0, baseDom.logos);
await sleep(2500);
const baseImg = J(await evalJs(`(function(){
  var imgs = Array.prototype.slice.call(document.querySelectorAll('#matSheetBody img'));
  return JSON.stringify({ n: imgs.length, loaded: imgs.filter(function(i){ return i.complete && i.naturalWidth > 0; }).length,
    broken: imgs.filter(function(i){ return i.complete && i.naturalWidth === 0; }).map(function(i){ return i.getAttribute('src'); }).slice(0,4) });
})()`));
console.log('걸레받이 사진', JSON.stringify(baseImg));
ok('걸레받이 카드 사진 로드 · 깨진 사진 0', baseImg.n > 0 && baseImg.loaded > 0 && baseImg.broken.length === 0, baseImg);
await shot('01-걸레받이-26종-브랜드3');
await evalJs(`(function(){ closeMatPicker(); return 'ok'; })()`);

/* ---------- ③ 방문하드웨어 (+ 히든도어용) ---------- */
const handle = J(await evalJs(`(function(){
  openMatPicker({ mode: 'slot', space: 'lbath', item: 'handle' });
  var list = mpPool();
  var subs = {}; list.forEach(function(m){ subs[m.subType] = (subs[m.subType]||0)+1; });
  return JSON.stringify({ n: list.length, subs: subs, brands: Array.from(new Set(list.map(function(m){ return m.brand; }))) });
})()`));
console.log('방문하드웨어', JSON.stringify(handle));
ok('방문하드웨어 382종', handle.n === 382, handle.n);
ok('세부분류 일반손잡이 340(가와준 46 포함) · 히든도어용 42', handle.subs['일반손잡이'] === 340 && handle.subs['히든도어용'] === 42, handle.subs);
ok('도무스메탈 · 예림 두 브랜드', handle.brands.indexOf('도무스메탈') >= 0 && handle.brands.indexOf('예림') >= 0, handle.brands);
await evalJs(`(function(){ renderMatSheet(); return 'ok'; })()`);
await sleep(1200);
const handleStrip = J(await evalJs(`(function(){
  var st = document.querySelector('#matSheetBody .mp-brands');
  var cards = st ? Array.prototype.slice.call(st.querySelectorAll('.mp-bcard')) : [];
  return JSON.stringify({ n: cards.length, text: st ? st.textContent.replace(/\\s+/g,' ').trim() : '',
    logos: cards.map(function(c){ var im = c.querySelector('img'); return im ? im.getAttribute('src') : (c.querySelector('svg') ? 'svg' : 'none'); }),
    mark: cards.filter(function(c){ return c.querySelector('.mp-blogo.is-mark'); }).length });
})()`));
console.log('방문하드웨어 브랜드 줄', JSON.stringify(handleStrip));
ok('방문하드웨어 브랜드 줄 3곳 · 도무스메탈·예림 로고 · 텍스트 배지 없음',
  handleStrip.n === 3 && /domusmetal\.png/.test(handleStrip.logos.join(' ')) && /yerim\.png/.test(handleStrip.logos.join(' ')) && handleStrip.mark === 0, handleStrip);
await sleep(1500);
await shot('02a-방문하드웨어-382종-브랜드줄');
const hidden = J(await evalJs(`(function(){
  state.matSub = '히든도어용'; state.matSubs = null; state.matSubExact = false;
  var n = mpPool().length;
  renderMatSheet();
  return JSON.stringify({ n: n });
})()`));
console.log('히든도어용', JSON.stringify(hidden));
ok('`히든도어용` 으로 좁히면 42종', hidden.n === 42, hidden);
await sleep(1600);
const handleDom = J(await evalJs(`(function(){
  var body = document.getElementById('matSheetBody');
  var st = body.querySelector('.mp-brands');
  var cards = st ? Array.prototype.slice.call(st.querySelectorAll('.mp-bcard')) : [];
  var on = body.querySelector('.mp-subchip.on, .mp-chip.on, [data-act="mp-sub"].on');
  return JSON.stringify({ brandCards: cards.length,
    logos: cards.map(function(c){ var im = c.querySelector('img'); return im ? im.getAttribute('src') : (c.querySelector('svg') ? 'svg' : 'none'); }),
    mark: cards.filter(function(c){ return c.querySelector('.mp-blogo.is-mark'); }).length,
    onChip: on ? on.textContent.replace(/\\s+/g,' ').trim() : (state.matSub || ''),
    cards: body.querySelectorAll('.mp-card').length,
    sum: (body.querySelector('.mp-fsum')||{}).textContent || '' });
})()`));
console.log('방문하드웨어 화면', JSON.stringify(handleDom));
ok('방문하드웨어 — 히든도어용 칩이 켜져 있고 42종만', String(handleDom.onChip).indexOf('히든도어용') >= 0 && handleDom.cards > 0 && handleDom.cards <= 42, handleDom);
await shot('02-방문하드웨어-382종-히든도어용42');
await evalJs(`(function(){ state.matSub=''; closeMatPicker(); return 'ok'; })()`);

/* ---------- ④ 가구 필름 · 몰딩 ---------- */
const film = J(await evalJs(`(function(){
  openMatPicker({ mode: 'slot', space: 'living', item: 'film' });
  state.matCat = 'furniture_film'; state.matSub=''; state.matBrand='';
  var n = mpPool().length;
  renderMatSheet();
  return JSON.stringify({ n: n, brands: Array.from(new Set(mpPool().map(function(m){ return m.brand; }))) });
})()`));
console.log('가구 필름', JSON.stringify(film));
ok('가구 필름 1,121종(현대L&C·예림·LX하우시스·한솔키친)', film.n === 1121, film.n);
await sleep(2200);
const filmDom = J(await evalJs(`(function(){
  var body = document.getElementById('matSheetBody');
  var cards = Array.prototype.slice.call(body.querySelectorAll('.mp-card'));
  var imgs = Array.prototype.slice.call(body.querySelectorAll('img'));
  var st = body.querySelector('.mp-brands');
  return JSON.stringify({ cards: cards.length, sum: (body.querySelector('.mp-fsum')||{}).textContent || '',
    strip: st ? st.textContent.replace(/\\s+/g,' ').trim().slice(0,60) : '',
    loaded: imgs.filter(function(i){ return i.complete && i.naturalWidth > 0; }).length,
    broken: imgs.filter(function(i){ return i.complete && i.naturalWidth === 0; }).length });
})()`));
console.log('가구 필름 화면', JSON.stringify(filmDom));
ok('가구 필름 화면에 카드·브랜드 줄 · 사진 로드', filmDom.cards > 0 && filmDom.strip.length > 0 && filmDom.loaded > 0 && filmDom.broken === 0, filmDom);
await shot('03-가구필름-1121종');
const molding = J(await evalJs(`(function(){
  openMatPicker({ mode: 'slot', space: 'living', item: 'molding' });
  var n = mpPool().length;
  renderMatSheet();
  return JSON.stringify({ n: n, brands: Array.from(new Set(mpPool().map(function(m){ return m.brand; }))) });
})()`));
console.log('몰딩', JSON.stringify(molding));
ok('몰딩 칸 334종 + 데코몰딩 122종 = 456종', molding.n === 334 && counts.molding + counts.deco_molding === 456, { picker: molding.n, total: counts.molding + counts.deco_molding });
await sleep(2200);
const molDom = J(await evalJs(`(function(){
  var body = document.getElementById('matSheetBody');
  var cards = body.querySelectorAll('.mp-card');
  var imgs = Array.prototype.slice.call(body.querySelectorAll('img'));
  var st = body.querySelector('.mp-brands');
  return JSON.stringify({ cards: cards.length, strip: st ? st.textContent.replace(/\\s+/g,' ').trim().slice(0,60) : '',
    loaded: imgs.filter(function(i){ return i.complete && i.naturalWidth > 0; }).length,
    broken: imgs.filter(function(i){ return i.complete && i.naturalWidth === 0; }).length });
})()`));
console.log('몰딩 화면', JSON.stringify(molDom));
ok('몰딩 화면에 카드·브랜드 줄 · 사진 로드', molDom.cards > 0 && molDom.strip.length > 0 && molDom.loaded > 0 && molDom.broken === 0, molDom);
await shot('04-몰딩-456종');
await evalJs(`(function(){ closeMatPicker(); return 'ok'; })()`);

/* ---------- ⑤ 이미지 4종 교체 ---------- */
/* 카드가 화면에 다 렌더되지 않아도 사진 파일 자체가 열리는지 브라우저에서 직접 확인한다. */
await evalJs(`(function(){ window.__pre = function(urls){ return Promise.all(urls.map(function(u){
  return new Promise(function(r){ var i = new Image(); i.onload = function(){ r({ u: u, ok: i.naturalWidth > 0, w: i.naturalWidth }); };
    i.onerror = function(){ r({ u: u, ok: false, w: 0 }); };
    i.src = u; }); })); }; return 'ok'; })()`);
const preload = async (expr) => {
  const v = await evalJs(`(async function(){ var urls = ${expr}; var r = await window.__pre(urls);
    return JSON.stringify({ n: urls.length, ok: r.filter(function(x){ return x.ok; }).length,
      broken: r.filter(function(x){ return !x.ok; }).map(function(x){ return x.u; }).slice(0, 5) }); })()`);
  return J(v);
};

/* 계림바스 19건 — 셈면·샤워 수전 칸에서 새 제품컷(/data/kelim/*.png) */
const kelim = J(await evalJs(`(function(){
  openMatPicker({ mode: 'slot', space: 'lbath', item: 'basinfaucet' });
  state.matBrand = '계림(계림바스)';
  var list = mpPool();
  renderMatSheet();
  return JSON.stringify({ n: list.length, kelim: list.filter(function(m){ return (m.image||'').indexOf('/data/kelim/') >= 0; }).length });
})()`));
console.log('계림바스', JSON.stringify(kelim));
ok('계림바스 칸에 새 제품컷 19종', kelim.n > 0 && kelim.kelim === 19, kelim);
const kelimImg = await preload(`(matAll()||[]).filter(function(m){ return (m.image||'').indexOf('/data/kelim/') >= 0; }).map(function(m){ return m.image; })`);
console.log('계림바스 사진', JSON.stringify(kelimImg));
ok('계림바스 새 제품컷 19장 로드 · 깨진 사진 0', kelimImg.n === 19 && kelimImg.ok === 19 && kelimImg.broken.length === 0, kelimImg);
await sleep(2500);
await shot('05-계림바스-새제품컷');
await evalJs(`(function(){ closeMatPicker(); return 'ok'; })()`);

/* 티앤피세라믹 140건 — 스와치 사진(/data/tnp/*.jpg) */
const tnp = J(await evalJs(`(function(){
  openMatPicker({ mode: 'slot', space: 'lbath', item: 'tile2' });
  state.matBrand = '티앤피세라믹';
  var list = mpPool();
  renderMatSheet();
  return JSON.stringify({ n: list.length, tnp: list.filter(function(m){ return (m.image||'').indexOf('/data/tnp/') >= 0; }).length });
})()`));
console.log('티앤피세라믹', JSON.stringify(tnp));
ok('티앤피세라믹 바닥타일 칸에 새 스와치', tnp.n > 0 && tnp.tnp > 0, tnp);
const tnpImg = await preload(`(matAll()||[]).filter(function(m){ return (m.image||'').indexOf('/data/tnp/') >= 0; }).map(function(m){ return m.image; })`);
console.log('티앤피 사진', JSON.stringify(tnpImg));
ok('티앤피 새 스와치 140장 포함 448장 로드 · 깨진 사진 0', tnpImg.n === 448 && tnpImg.ok === 448 && tnpImg.broken.length === 0, tnpImg);
await sleep(2500);
await shot('06-티앤피-새스와치');
await evalJs(`(function(){ closeMatPicker(); return 'ok'; })()`);

/* 두영조명 18건 — 같은 파일명으로 사진만 교체 */
const doy = J(await evalJs(`(function(){
  openMatPicker({ mode: 'slot', space: 'living', item: 'light' });
  state.matBrand = '두영조명(DOOYOUNG)'; state.matCat = 'all';
  var list = mpPool();
  renderMatSheet();
  return JSON.stringify({ n: list.length });
})()`));
console.log('두영조명', JSON.stringify(doy));
ok('두영조명 칸 75종', doy.n === 75, doy.n);
const doyImg = await preload(`(matAll()||[]).filter(function(m){ return (m.image||'').indexOf('/data/lighting/dooyoung/') >= 0; }).map(function(m){ return m.image; })`);
console.log('두영조명 사진', JSON.stringify(doyImg));
ok('두영조명 사진 75장 로드 · 깨진 사진 0', doyImg.n === 75 && doyImg.ok === 75 && doyImg.broken.length === 0, doyImg);
await sleep(2500);
await shot('07-두영조명-새제품컷');
await evalJs(`(function(){ closeMatPicker(); return 'ok'; })()`);

/* 욕실 조적파티션 — 무료 스톡 사진 + 정직 표기 */
const part = J(await evalJs(`(async function(){
  openMatPicker({ mode: 'slot', space: 'lbath', item: 'partition' });
  renderMatSheet();
  await new Promise(function(r){ setTimeout(r, 2500); });
  var imgs = Array.prototype.slice.call(document.querySelectorAll('#matSheetBody img')).filter(function(i){ return (i.getAttribute('src')||'').indexOf('bath-partition') >= 0; });
  var item = matById('bath-partition-masonry');
  return JSON.stringify({ n: mpPool().length, imgs: imgs.length,
    loaded: imgs.filter(function(i){ return i.complete && i.naturalWidth > 0; }).length,
    broken: imgs.filter(function(i){ return i.complete && i.naturalWidth === 0; }).map(function(i){ return i.getAttribute('src'); }),
    image: item ? item.image : '', note: item ? item.note : '' });
})()`));
console.log('욕실 파티션', JSON.stringify(part));
ok('조적파티션 = 무료 스톡 사진 · 표기 정직', part.image === '/data/bath-partition/masonry-partition-stock.jpg'
  && /무료 스톡/.test(String(part.note)) && !/실제 시공 사진\(워크씨엔/.test(String(part.note)), part);
ok('파티션 사진 4장 로드 · 깨진 사진 0', part.imgs === 4 && part.loaded === 4 && part.broken.length === 0, part);
await shot('08-욕실-파티션-스톡');

/* ---------- ⑥ 콘솔 ---------- */
console.log('콘솔 문제', problems.length, problems.slice(0, 5));
ok('콘솔 오류 0', problems.length === 0, problems.slice(0, 4));

const pass = res.filter(Boolean).length;
console.log('\n결과 ' + pass + '/' + res.length + ' · 스크린샷 ' + OUT);
ws.close();
chrome.kill('SIGTERM');
if (app) await app.close();
process.exit(pass === res.length ? 0 : 1);
