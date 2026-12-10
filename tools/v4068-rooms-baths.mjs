// v40.68(#41240) 검증 — 견적서 `방 − N +` · `욕실 − N +` 스텝퍼를 누르면
// 34평 기본 76개 품목 중 문(방+욕실)·욕실 품목 수량·합계·저장이 그 자리에서 따라오는지
// 로컬 목 서버 + 헤드리스 크롬에서 실제 클릭으로 확인하고, 대표님께 보여 드릴 스크린샷을 남긴다.
//   node tools/v4068-rooms-baths.mjs            (mock 8897 · 디버그 9897)
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import vm from 'node:vm';
import { createRequire } from 'node:module';
const require = createRequire('/workspace/tmp/hhauz-mock/node_modules/');
const WebSocket = require('ws');
const CHROME = '/workspace/tools/chrome/chrome-headless-shell-linux64/chrome-headless-shell';
const NODE = '/workspace/.node/node-v20.18.1-linux-x64/bin/node';
const PORT = Number(process.env.PORT || 8897);
const DBG = Number(process.env.DBG || 9897);
const OUT = '/workspace/shots/v40.68-rooms-baths';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* 기대값은 화면과 따로, 34평 기본 표에서 직접 계산한다. */
const estSrc = fs.readFileSync('/workspace/repo-hhauz/public/js/app-estimate.js', 'utf8');
const ctx = {};
vm.runInNewContext(
  estSrc.slice(estSrc.indexOf('var QA_EPY_RATIO'), estSrc.indexOf('function qaGuideQty')) +
    '\nthis.QA_T34 = QA_T34; this.qaTmplQty = qaTmplQty;',
  ctx
);
const { QA_T34, qaTmplQty } = ctx;
const lineSupply = (qty, sale) => { const v = Math.round(qty * sale); return v ? Math.ceil(v / 1000) * 1000 : 0; };
const expect = (py, rooms, baths) => {
  const supply = QA_T34.reduce((a, r) => a + lineSupply(qaTmplQty(r, py, rooms, baths), r.s), 0);
  return { supply, total: supply + Math.round(supply * 0.1) };
};
const qtyOf = (id, py, rooms, baths) => {
  const r = QA_T34.find((x) => x.id === id);
  return qaTmplQty(r, py, rooms, baths);
};

const env = Object.assign({}, process.env, {
  PORT: String(PORT),
  LD_LIBRARY_PATH: (process.env.LD_LIBRARY_PATH || '') + ':/workspace/tools/chrome/deps/usr/lib/x86_64-linux-gnu:/workspace/tools/libs2/usr/lib/x86_64-linux-gnu:/workspace/tools/chrome/deps/lib/x86_64-linux-gnu'
});
const srv = spawn(NODE, ['/workspace/repo-hhauz/tools/v4060-mock.mjs'], { env, stdio: 'ignore' });
await sleep(900);
const ch = spawn(CHROME, ['--no-sandbox', '--disable-gpu', '--window-size=390,900', '--user-data-dir=/workspace/tmp/v4068rb' + Date.now(), '--remote-debugging-port=' + DBG, 'about:blank'], { env, stdio: 'ignore' });
let t;
for (let i = 0; i < 120; i++) { try { const r = await fetch('http://127.0.0.1:' + DBG + '/json/list'); if (r.ok) { t = await r.json(); break; } } catch (e) {} await sleep(250); }
const ws = new WebSocket(t.find((x) => x.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let id = 0;
const cdp = (m, p) => new Promise((res, rej) => { const mid = ++id; const on = (e) => { let j; try { j = JSON.parse(e.data.toString()); } catch (_) { return; } if (j.id === mid) { ws.removeEventListener('message', on); j.error ? rej(new Error(m + ': ' + JSON.stringify(j.error))) : res(j.result); } }; ws.addEventListener('message', on); ws.send(JSON.stringify({ id: mid, method: m, params: p || {} })); });
await cdp('Page.enable'); await cdp('Runtime.enable');
const ev = async (x) => { const r = await cdp('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); return r.exceptionDetails ? { __err: String((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text).slice(0, 400) } : r.result.value; };
const J = (v) => { try { return typeof v === 'string' ? JSON.parse(v) : v; } catch (e) { return {}; } };
fs.mkdirSync(OUT, { recursive: true });
const shot = async (n) => { const c = await cdp('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(OUT + '/' + n + '.png', Buffer.from(c.data, 'base64')); };
const shotEl = async (n, sel) => {
  const box = await ev("(function(){var e=document.querySelector('" + sel + "'); if(!e) return null; var r=e.getBoundingClientRect(); return JSON.stringify({x:Math.max(0,r.x-4),y:Math.max(0,r.y-4),w:Math.min(390,r.width+8),h:r.height+8});})()");
  const b = J(box); if (!b) return false;
  const c = await cdp('Page.captureScreenshot', { format: 'png', clip: { x: b.x, y: b.y, width: b.w, height: b.h, scale: 2 } });
  fs.writeFileSync(OUT + '/' + n + '.png', Buffer.from(c.data, 'base64')); return true;
};
const top = async () => { await ev("(function(){window.scrollTo(0,0); var b=document.getElementById('estBody'); if(b&&b.scrollTop) b.scrollTop=0; return 1})()"); await sleep(250); };

const fails = [];
const ok = (name, cond, info) => { console.log((cond ? 'PASS ' : 'FAIL ') + name + (info === undefined ? '' : ' | ' + JSON.stringify(info))); if (!cond) fails.push(name); };

await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
await cdp('Page.navigate', { url: 'http://127.0.0.1:' + PORT + '/admin' }); await sleep(1600);
await ev("(async function(){try{var rs=await navigator.serviceWorker.getRegistrations();for(var i=0;i<rs.length;i++)await rs[i].unregister();var ks=await caches.keys();for(var j=0;j<ks.length;j++)await caches.delete(ks[j]);}catch(e){}return 1})()");
await cdp('Page.navigate', { url: 'http://127.0.0.1:' + PORT + '/admin' }); await sleep(3000);
await ev("(function(){var i=document.querySelector('input[type=password], #spPin');if(i){i.value='7015';i.dispatchEvent(new Event('input',{bubbles:true}))}var b=document.querySelector('[data-act=sp-pin-ok], #spGo, button[type=submit]');if(b)b.click();return 1})()");
await sleep(2600);
await ev("(function(){window.__errs=[];window.addEventListener('error',function(e){window.__errs.push(e.message)});return 1})()");
await ev("(function(){state.tab='estimate';render();return 1})()");
await sleep(3500);
console.log('db', await ev("EST.db ? EST.db.items.length : 'no db'"));

/* 새 견적서를 열고 도우미(window.__*)만 심는다 — 새로 고침 뒤에는 SETUP 없이 HELPERS 만 다시 심는다. */
const SETUP = `(function(){
  estNew();
  EST.draft.pyeong = ''; EST.draft.siteName = '방·욕실 변동 테스트'; EST.draft.qa = {};
  (EST.db.trades||[]).forEach(function(t){ EST.open[t.key]=true; });
  renderView();
  return 1;
})()`;
const HELPERS = `(function(){
  window.__E = function(id){ return EST.draft.items.filter(function(l){return l.id===id})[0] || null; };
  window.__n = function(){ return (EST.draft.items||[]).length; };
  window.__qty = function(id){ var l=window.__E(id); return l ? l.qty : null; };
  window.__total = function(){ return estCalc(EST.draft).total; };
  window.__supply = function(){ return estCalc(EST.draft).supply; };
  window.__btn = function(p){ var b=document.querySelector('[data-act="est-py"][data-py="'+p+'"]'); if(!b) return false; b.click(); return true; };
  window.__cnt = function(k){ var n=document.querySelector('[data-qa-cnt="'+k+'"]'); return n?Number(n.textContent):null; };
  window.__step = function(k,d){ var b=document.querySelector('[data-act="est-cnt"][data-k="'+k+'"][data-d="'+d+'"]'); if(!b) return 'none'; if(b.disabled) return 'disabled'; b.click(); return true; };
  window.__cntBtns = function(){ return document.querySelectorAll('[data-act="est-cnt"]').length; };
  window.__chips = function(){ var c=document.querySelector('.qa-chips span'); return c?c.textContent:null; };
  window.__hero = function(){ var s=document.getElementById('estSum'); var b=s&&s.querySelector('.hr.total b'); return b?b.textContent:null; };
  window.__rowVal = function(id){ var r=document.querySelector('[data-est-line="'+id+'"] [data-est-f=qty]'); return r?r.value:null; };
  window.__tag = function(id){ var r=document.querySelector('[data-qa-tag="'+id+'"]'); return r?r.textContent:null; };
  window.__formOpen = function(){ return !!document.querySelector('.qa-form'); };
  window.__qaOpen = function(){ return !!EST.qaOpen; };
  window.__py = function(){ return EST.draft.pyeong; };
  window.__on = function(){ var b=document.querySelector('[data-act="est-py"].on'); return b?b.getAttribute('data-py'):null; };
  window.__row = function(id){ return document.querySelector('[data-est-line="'+id+'"]'); };
  window.__pick = function(id){ var r=document.querySelector('[data-est-item-row="'+id+'"]'); var b=r&&r.querySelector('.est-ck'); if(b){b.click();return true} return false; };
  window.__qset = function(id,v){ var i=window.__row(id)&&window.__row(id).querySelector('[data-est-f=qty]'); if(!i) return false; i.focus(); i.value=String(v); i.dispatchEvent(new Event('input',{bubbles:true})); return true; };
  return 1;
})()`;
await ev(SETUP);
await ev(HELPERS);
await sleep(800);

// ① 스텝퍼가 `기준 수정`을 열지 않아도 평형 줄에 보인다
ok('① 방·욕실 스텝퍼 버튼 4개(방 −/+, 욕실 −/+)', (await ev('window.__cntBtns()')) === 4, await ev('window.__cntBtns()'));
ok('① 기준 수정이 닫힌 상태에서도 보인다', (await ev('window.__formOpen()')) === false && (await ev('window.__qaOpen()')) === false, { form: await ev('window.__formOpen()'), open: await ev('window.__qaOpen()') });
await sleep(1500); await top(); await shot('01-empty-mobile'); await shotEl('01-empty-bar', '.qa-bar');

// ② 34평 기본 → 방3·욕실2
await ev('window.__btn(34)'); await sleep(900);
const b34 = J(await ev("JSON.stringify({py:window.__py(), rooms:window.__cnt('rooms'), baths:window.__cnt('baths'), n:window.__n(), total:window.__total(), supply:window.__supply(), e184:window.__qty('e184'), e026:window.__qty('e026'), e516:window.__qty('e516'), e211:window.__qty('e211'), e530:window.__qty('e530'), e533:window.__qty('e533'), chips:window.__chips(), hero:window.__hero(), row184:window.__rowVal('e184')})"));
const E34 = expect(34, 3, 2);
ok('② 34평 — 스텝퍼 방3 · 욕실2로 바로 맞춰진다', b34.rooms === 3 && b34.baths === 2, { rooms: b34.rooms, baths: b34.baths, chips: b34.chips });
ok('② 34평 — 기본 수량·합계 그대로(문 5세트 · 욕실 2곳 · 합계 ' + E34.total.toLocaleString() + ')',
  b34.e184 === 5 && b34.e211 === 2 && b34.e530 === 20 && b34.e533 === 17 && b34.total === E34.total && b34.supply === E34.supply, b34);
ok('② 화면 합계 = 계산 합계', String(b34.hero).replace(/[^0-9]/g, '') === String(E34.total), b34.hero);
await sleep(1500); await top(); await shot('02-34-default'); await shotEl('02-34-default-bar', '.qa-bar');

// ③ 방 3 → 4 : 문 품목이 그 자리에서 늘어난다
const r4 = J(await ev("(function(){var r=window.__step('rooms',1); return JSON.stringify({act:r, rooms:window.__cnt('rooms'), e184:window.__qty('e184'), e026:window.__qty('e026'), e516:window.__qty('e516'), row184:window.__rowVal('e184'), e211:window.__qty('e211'), e530:window.__qty('e530'), supply:window.__supply(), total:window.__total(), hero:window.__hero(), chips:window.__chips(), tag:window.__tag('e184')});})()"));
const E43 = expect(34, 4, 2);
ok('③ 방 + → 4개 (스텝퍼 숫자·기준 칩)', r4.rooms === 4 && /방 4 · 욕실 2/.test(String(r4.chips)), { rooms: r4.rooms, chips: r4.chips });
ok('③ 문 품목이 6세트로 즉시 · 줄 입력칸도 6', r4.e184 === 6 && r4.e026 === 6 && r4.e516 === 6 && r4.row184 === '6', r4);
ok('③ 욕실 품목은 그대로(방수2 · 욕실타일20/17)', r4.e211 === 2 && r4.e530 === 20, r4);
ok('③ 합계가 그 자리에서 는다 — ' + E34.total.toLocaleString() + ' → ' + E43.total.toLocaleString(),
  r4.supply === E43.supply && r4.total === E43.total && r4.total - b34.total === E43.total - E34.total, { supply: r4.supply, total: r4.total, hero: r4.hero });
ok('③ 화면 합계도 함께 바뀐다', String(r4.hero).replace(/[^0-9]/g, '') === String(E43.total), r4.hero);
ok('③ 문 줄 자동 태그도 `방 4·욕실 2`로 바뀐다', /방 4·욕실 2/.test(String(r4.tag)), r4.tag);
await sleep(1500); await top(); await shot('03-rooms-4'); await shotEl('03-rooms-4-bar', '.qa-bar');

// ④ 방 4 → 5 → 4 : 두 번 눌러도 겹치지 않고 되돌아온다
const r5 = J(await ev("(function(){window.__step('rooms',1); return JSON.stringify({rooms:window.__cnt('rooms'), e184:window.__qty('e184'), total:window.__total()});})()"));
const E53 = expect(34, 5, 2);
ok('④ 방 + → 5개 · 문 7세트 · 합계 ' + E53.total.toLocaleString(), r5.rooms === 5 && r5.e184 === 7 && r5.total === E53.total, r5);
const r4b = J(await ev("(function(){window.__step('rooms',-1); return JSON.stringify({rooms:window.__cnt('rooms'), e184:window.__qty('e184'), total:window.__total()});})()"));
ok('④ 방 − → 4개로 되돌아온다(누적 안 됨)', r4b.rooms === 4 && r4b.e184 === 6 && r4b.total === E43.total, r4b);

// ⑤ 욕실 2 → 1 : 욕실 품목·욕실 타일 박스·문까지 함께 줄어든다
const c1 = J(await ev("(function(){window.__step('baths',-1); return JSON.stringify({rooms:window.__cnt('rooms'), baths:window.__cnt('baths'), e211:window.__qty('e211'), e268:window.__qty('e268'), e270:window.__qty('e270'), e283:window.__qty('e283'), e292:window.__qty('e292'), e530:window.__qty('e530'), e533:window.__qty('e533'), row530:window.__rowVal('e530'), e037:window.__qty('e037'), e184:window.__qty('e184'), supply:window.__supply(), total:window.__total(), chips:window.__chips(), hero:window.__hero()});})()"));
const E41 = expect(34, 4, 1);
ok('⑤ 욕실 − → 1곳 (스텝퍼·칩)', c1.baths === 1 && /방 4 · 욕실 1/.test(String(c1.chips)), { baths: c1.baths, chips: c1.chips });
ok('⑤ 욕실 품목 1개씩 · 타일 박스 거실10/안방9 · 방수1 · 타일철거1',
  c1.e211 === 1 && c1.e268 === 1 && c1.e270 === 1 && c1.e283 === 1 && c1.e292 === 1 && c1.e530 === 10 && c1.e533 === 9 && c1.e037 === 1 && c1.row530 === '10', c1);
ok('⑤ 욕실이 줄면 문도 방4+욕실1=5세트로 줄어든다', c1.e184 === 5, c1.e184);
ok('⑤ 합계 ' + E43.total.toLocaleString() + ' → ' + E41.total.toLocaleString(),
  c1.supply === E41.supply && c1.total === E41.total, { supply: c1.supply, total: c1.total });
ok('⑤ 화면 합계도 함께', String(c1.hero).replace(/[^0-9]/g, '') === String(E41.total), c1.hero);
await sleep(1500); await top(); await shot('04-baths-1'); await shotEl('04-baths-1-bar', '.qa-bar');

// ⑥ 욕실 1 → 3 : 두 칸 늘어난 만큼(타일 30/26박스)
const c3 = J(await ev("(function(){window.__step('baths',1); var a={}; window.__step('baths',1); return JSON.stringify({baths:window.__cnt('baths'), e211:window.__qty('e211'), e530:window.__qty('e530'), e533:window.__qty('e533'), e184:window.__qty('e184'), total:window.__total(), chips:window.__chips(), hero:window.__hero()});})()"));
const E43b = expect(34, 4, 3);
ok('⑥ 욕실 + 두 번 → 3곳 · 타일 30/26박스 · 방수3 · 문 7세트',
  c3.baths === 3 && c3.e530 === 30 && c3.e533 === 26 && c3.e211 === 3 && c3.e184 === 7, c3);
ok('⑥ 합계 ' + E43b.total.toLocaleString(), c3.total === E43b.total && String(c3.hero).replace(/[^0-9]/g, '') === String(E43b.total), { total: c3.total, hero: c3.hero });
await sleep(1500); await top(); await shot('05-baths-3'); await shotEl('05-baths-3-bar', '.qa-bar');

// ⑥b 기본 표에 없는 욕실 부속(ABS 도어)·다른 타일 디자인도 욕실 수를 따라온다
await ev("window.__pick('e531')"); await sleep(500);
await ev("window.__pick('e515')"); await sleep(600);
const ex3 = J(await ev("JSON.stringify({e531:window.__qty('e531'), e515:window.__qty('e515'), n:window.__n()})"));
ok('⑥b 욕실 3곳 — 다른 거실욕실 타일 30박스 · ABS 도어 3개', ex3.e531 === 30 && ex3.e515 === 3, ex3);
await ev("(function(){window.__step('baths',-1); return 1})()"); await sleep(700);
const ex2 = J(await ev("JSON.stringify({baths:window.__cnt('baths'), e531:window.__qty('e531'), e515:window.__qty('e515')})"));
ok('⑥b 욕실을 2곳으로 줄이면 그 두 줄도 20박스 · 2개로 함께 줄어든다', ex2.baths === 2 && ex2.e531 === 20 && ex2.e515 === 2, ex2);
await ev("window.__pick('e531')"); await sleep(400);
await ev("window.__pick('e515')"); await sleep(600);

// ⑦ 범위 — 방은 1~8 · 욕실은 1~5, 끝에서는 버튼이 잠긴다
const lim = J(await ev("(function(){for(var i=0;i<9;i++){window.__step('rooms',1);} var r={rooms:window.__cnt('rooms'), plus:window.__step('rooms',1)}; for(var j=0;j<9;j++){window.__step('baths',1);} r.baths=window.__cnt('baths'); r.bplus=window.__step('baths',1); return JSON.stringify(r);})()"));
ok('⑦ 방은 8개 · 욕실은 5곳에서 멈추고 `+`가 잠긴다', lim.rooms === 8 && lim.baths === 5 && lim.plus === 'disabled' && lim.bplus === 'disabled', lim);
await sleep(1200); await shotEl('06-limits-bar', '.qa-bar');
await ev("(function(){for(var i=0;i<9;i++){window.__step('rooms',-1);} for(var j=0;j<9;j++){window.__step('baths',-1);} return 1})()"); await sleep(600);
const lim2 = J(await ev("JSON.stringify({rooms:window.__cnt('rooms'), baths:window.__cnt('baths'), minus:window.__step('rooms',-1), bminus:window.__step('baths',-1)})"));
ok('⑦ 방은 1개 · 욕실은 1곳 밑으로 안 내려간다', lim2.rooms === 1 && lim2.baths === 1 && lim2.minus === 'disabled' && lim2.bminus === 'disabled', lim2);

// ⑧ 다른 평형을 거쳤다 돌아오면 그 평형 기본값, 같은 평형 버튼을 다시 누르면 맞춰 둔 방·욕실 수 유지
await ev("(function(){window.__btn(24); return 1})()"); await sleep(800);
await ev("(function(){window.__btn(34); return 1})()"); await sleep(900);
const back34 = J(await ev("JSON.stringify({rooms:window.__cnt('rooms'), baths:window.__cnt('baths'), e184:window.__qty('e184'), total:window.__total()})"));
ok('⑧ 24평 → 34평으로 돌아오면 방3 · 욕실2 기본값', back34.rooms === 3 && back34.baths === 2 && back34.e184 === 5 && back34.total === E34.total, back34);
await ev("(function(){window.__step('rooms',1); return 1})()"); await sleep(600);
await ev("(function(){window.__btn(34); return 1})()"); await sleep(900);
const same = J(await ev("JSON.stringify({rooms:window.__cnt('rooms'), e184:window.__qty('e184'), total:window.__total()})"));
ok('⑧ 같은 34평 버튼을 다시 눌러도 방4·문6세트·합계 유지', same.rooms === 4 && same.e184 === 6 && same.total === E43.total, same);

// ⑨ `기준 수정`에서 직접 쳐도 스텝퍼·문 품목·합계가 함께 따라온다
await ev("(function(){var b=document.querySelector('[data-act=est-qa-edit]'); if(b)b.click(); return 1})()"); await sleep(800);
ok('⑨ 기준 수정을 열면 방·욕실 입력칸이 있다', (await ev('window.__formOpen()')) === true, await ev('window.__formOpen()'));
await ev("(function(){var i=document.querySelector('[data-qa-f=rooms]'); if(!i) return 1; i.focus(); i.value='5'; i.dispatchEvent(new Event('input',{bubbles:true})); i.dispatchEvent(new Event('change',{bubbles:true})); return 1})()");
await sleep(900);
const form5 = J(await ev("JSON.stringify({rooms:window.__cnt('rooms'), e184:window.__qty('e184'), total:window.__total()})"));
const E53c = expect(34, 5, 2);
ok('⑨ 방에 5를 치면 스텝퍼 5 · 문 7세트 · 합계 ' + E53c.total.toLocaleString(), form5.rooms === 5 && form5.e184 === 7 && form5.total === E53c.total, form5);
await ev("(function(){var i=document.querySelector('[data-qa-f=rooms]'); if(!i) return 1; i.value='3'; i.dispatchEvent(new Event('input',{bubbles:true})); i.dispatchEvent(new Event('change',{bubbles:true})); return 1})()");
await sleep(900);
await ev("(function(){if(document.activeElement&&document.activeElement.blur)document.activeElement.blur(); var b=document.querySelector('[data-act=est-qa-edit]'); if(b)b.click(); return 1})()"); await sleep(600);
const back3 = J(await ev("JSON.stringify({rooms:window.__cnt('rooms'), e184:window.__qty('e184'), total:window.__total(), form:window.__formOpen()})"));
ok('⑨ 3으로 되돌리면 스텝퍼·문 품목·합계도 되돌아온다', back3.rooms === 3 && back3.e184 === 5 && back3.total === E34.total && back3.form === false, back3);

// ⑩ 물량 자동 산출을 정지해도 스텝퍼는 그대로 먹는다
await ev("(function(){var b=document.querySelector('[data-act=\"est-qa-toggle\"][data-on=\"0\"]'); if(b)b.click(); return 1})()"); await sleep(800);
const pz = J(await ev("(function(){var before=window.__qty('e184'); window.__step('rooms',1); return JSON.stringify({paused:!!(EST.draft.qa&&EST.draft.qa.off), before:before, rooms:window.__cnt('rooms'), e184:window.__qty('e184'), e530:window.__qty('e530'), total:window.__total()});})()"));
ok('⑩ 자동 산출 정지 상태에서도 방 + → 4개 · 문 6세트', pz.paused === true && pz.rooms === 4 && pz.e184 === 6, pz);
await ev("(function(){var b=document.querySelector('[data-act=\"est-qa-toggle\"][data-on=\"1\"]'); if(b)b.click(); return 1})()"); await sleep(700);
const resume = J(await ev("JSON.stringify({paused:!!(EST.draft.qa&&EST.draft.qa.off), rooms:window.__cnt('rooms'), e184:window.__qty('e184'), total:window.__total()})"));
ok('⑩ 다시 `사용`을 누르면 방4 · 문6 그대로 유지', resume.paused === false && resume.rooms === 4 && resume.e184 === 6 && resume.total === E43.total, resume);
await sleep(1500); await top(); await shot('07-paused-resumed'); await shotEl('07-paused-resumed-bar', '.qa-bar');

// ⑪ 저장(서버 왕복) → 새로 고침해도 방·욕실 수와 수량이 그대로
const saved = J(await ev(`(function(){
  var id = EST.draft.id;
  var e = (state.estimates||[]).filter(function(x){return x.id===id})[0];
  return JSON.stringify({found:!!e, py:e?e.pyeong:null, rooms:e&&e.qa?e.qa.rooms:null, baths:e&&e.qa?e.qa.baths:null, q184:e?(e.items.filter(function(x){return x.id==='e184'})[0]||{}).qty:null, q530:e?(e.items.filter(function(x){return x.id==='e530'})[0]||{}).qty:null, n:e?(e.items||[]).length:0});
})()`));
ok('⑪ 저장된 견적서 — 방4 · 욕실2 · 문6세트 · 욕실타일20 · 76줄',
  saved.found === true && saved.rooms === 4 && saved.baths === 2 && saved.q184 === 6 && saved.q530 === 20 && saved.n === 76, saved);

const savedId = await ev('EST.draft.id');
await cdp('Page.navigate', { url: 'http://127.0.0.1:' + PORT + '/admin' }); await sleep(3800);
await ev("(function(){state.tab='estimate';render();return 1})()"); await sleep(2500);
const after = J(await ev("(function(){var e=(state.estimates||[]).filter(function(x){return x.id===" + JSON.stringify(savedId) + "})[0]; return JSON.stringify({found:!!e, py:e?e.pyeong:null, rooms:e&&e.qa?e.qa.rooms:null, baths:e&&e.qa?e.qa.baths:null, q184:e?(e.items.filter(function(x){return x.id==='e184'})[0]||{}).qty:null});})()"));
ok('⑫ 새로 고침(서버 재조회) 뒤에도 방4 · 욕실2 · 문6세트 그대로', after.found === true && after.rooms === 4 && after.baths === 2 && after.q184 === 6, after);

// ⑬ PC 화면에서도 같은 스텝퍼가 보이고 눌린다
await ev("(function(){var e=(state.estimates||[]).filter(function(x){return x.id===" + JSON.stringify(savedId) + "})[0]; if(e){estOpenEditor(e.id);} return 1})()");
await sleep(2400);
await ev(HELPERS); await sleep(600);
await cdp('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
await sleep(400);
await ev("(function(){EST.tab='items';renderView();var b=document.getElementById('estBody'); if(b) b.scrollTop=0; window.scrollTo(0,0); return 1})()"); await sleep(900);
await ev(HELPERS); await sleep(300);
const pc = J(await ev("JSON.stringify({btns:window.__cntBtns(), rooms:window.__cnt('rooms'), baths:window.__cnt('baths'), e184:window.__qty('e184')})"));
ok('⑬ PC 화면에도 스텝퍼 4개 · 방4 · 욕실2 · 문6세트', pc.btns === 4 && pc.rooms === 4 && pc.baths === 2 && pc.e184 === 6, pc);
await shot('08-pc-rooms4');
await ev("(function(){window.__step('baths',1); return 1})()"); await sleep(1200);
await shot('09-pc-baths3');
const pcAfter = J(await ev("JSON.stringify({baths:window.__cnt('baths'), e530:window.__qty('e530'), e533:window.__qty('e533'), e184:window.__qty('e184'), total:window.__total()})"));
const E43c = expect(34, 4, 3);
ok('⑬ PC에서 욕실 3곳 — 타일 30/26박스 · 문 7세트 · 합계 ' + E43c.total.toLocaleString(), pcAfter.e530 === 30 && pcAfter.e533 === 26 && pcAfter.e184 === 7 && pcAfter.total === E43c.total, pcAfter);

// ⑭ 오류 없음
const errs = await ev('JSON.stringify(window.__errs||[])');
ok('⑭ 화면 오류 없음', String(errs) === '[]', errs);

console.log(fails.length ? 'RESULT FAIL ' + fails.length + ' : ' + fails.join(' / ') : 'RESULT PASS (all checks)');
await cdp('Browser.close').catch(() => {});
ch.kill(); srv.kill();
process.exit(fails.length ? 1 : 0);
