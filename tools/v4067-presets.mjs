// v40.67(#40966·#40969) 검증 — 견적서 `34평 기본` 과 `24 · 34 · 38 · 42평` 원클릭 반영을
// 로컬 목 서버 + 헤드리스 크롬에서 실제 클릭으로 확인하고, 대표님께 보여 드릴 스크린샷을 남긴다.
//   node tools/v4067-presets.mjs            (mock 8898 · 디버그 9898)
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire('/workspace/tmp/hhauz-mock/node_modules/');
const WebSocket = require('ws');
const CHROME = '/workspace/tools/chrome/chrome-headless-shell-linux64/chrome-headless-shell';
const NODE = '/workspace/.node/node-v20.18.1-linux-x64/bin/node';
const PORT = Number(process.env.PORT || 8898);
const DBG = Number(process.env.DBG || 9898);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const env = Object.assign({}, process.env, {
  PORT: String(PORT),
  LD_LIBRARY_PATH: (process.env.LD_LIBRARY_PATH || '') + ':/workspace/tools/chrome/deps/usr/lib/x86_64-linux-gnu:/workspace/tools/libs2/usr/lib/x86_64-linux-gnu:/workspace/tools/chrome/deps/lib/x86_64-linux-gnu'
});
const srv = spawn(NODE, [process.env.MOCK || '/workspace/repo-hhauz/tools/v4060-mock.mjs'], { env, stdio: 'ignore' });
await sleep(900);
const ch = spawn(CHROME, ['--no-sandbox', '--disable-gpu', '--window-size=390,900', '--user-data-dir=/workspace/tmp/v4067pre' + Date.now(), '--remote-debugging-port=' + DBG, 'about:blank'], { env, stdio: 'ignore' });
let t;
for (let i = 0; i < 120; i++) { try { const r = await fetch('http://127.0.0.1:' + DBG + '/json/list'); if (r.ok) { t = await r.json(); break; } } catch (e) {} await sleep(250); }
const ws = new WebSocket(t.find((x) => x.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let id = 0;
const cdp = (m, p) => new Promise((res, rej) => { const mid = ++id; const on = (e) => { let j; try { j = JSON.parse(e.data.toString()); } catch (_) { return; } if (j.id === mid) { ws.removeEventListener('message', on); j.error ? rej(new Error(m + ': ' + JSON.stringify(j.error))) : res(j.result); } }; ws.addEventListener('message', on); ws.send(JSON.stringify({ id: mid, method: m, params: p || {} })); });
await cdp('Page.enable'); await cdp('Runtime.enable');
const ev = async (x) => { const r = await cdp('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); return r.exceptionDetails ? { __err: String((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text).slice(0, 400) } : r.result.value; };
const J = (v) => { try { return typeof v === 'string' ? JSON.parse(v) : v; } catch (e) { return {}; } };
const OUT = '/workspace/shots/v40.67-presets';
fs.mkdirSync(OUT, { recursive: true });
/* 화면에 보이는 그대로(390×844 · 1440×900) 한 장 — 대표님께 보여 드릴 컷. */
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

/* 새 견적서 + 검사 도우미 */
await ev(`(function(){
  estNew();
  EST.draft.pyeong = ''; EST.draft.siteName = '평형 반영 테스트'; EST.draft.qa = {};
  (EST.db.trades||[]).forEach(function(t){ EST.open[t.key]=true; });
  renderView();
  window.__E = function(id){ return EST.draft.items.filter(function(l){return l.id===id})[0] || null; };
  window.__n = function(){ return (EST.draft.items||[]).length; };
  window.__qty = function(id){ var l=window.__E(id); return l ? l.qty : null; };
  window.__sale = function(id){ var l=window.__E(id); return l ? l.sale : null; };
  window.__cost = function(id){ var l=window.__E(id); return l ? l.cost : null; };
  window.__total = function(){ return estCalc(EST.draft).total; };
  window.__pyeong = function(){ return EST.draft.pyeong; };
  window.__btn = function(p){ var b=document.querySelector('[data-act="est-py"][data-py="'+p+'"]'); if(!b) return false; b.click(); return true; };
  window.__btnCount = function(){ return document.querySelectorAll('[data-act="est-py"]').length; };
  window.__btnOn = function(){ var b=document.querySelector('[data-act="est-py"].on'); return b?b.getAttribute('data-py'):null; };
  window.__chips = function(){ var c=document.querySelector('.qa-chips span'); return c?c.textContent:null; };
  window.__hero = function(){ var s=document.getElementById('estSum'); var b=s&&s.querySelector('.hr.total b'); return b?b.textContent:null; };
  window.__pick = function(id){ var r=document.querySelector('[data-est-item-row="'+id+'"]'); var b=r&&r.querySelector('.est-ck'); if(b){b.click();return true} return false; };
  window.__row = function(id){ return document.querySelector('[data-est-line="'+id+'"]'); };
  window.__qset = function(id,v){ var i=window.__row(id)&&window.__row(id).querySelector('[data-est-f=qty]'); if(!i) return false; i.focus(); i.value=String(v); i.dispatchEvent(new Event('input',{bubbles:true})); return true; };
  return 1;
})()`);
await sleep(800);

const PYEONG = { 24: 47516700, 34: 61531800, 38: 66418000, 42: 71536300 };

// ① 버튼 4개가 품목 화면 맨 위에 있다
ok('① 평형 버튼 4개(24·34·38·42)가 한 줄로 있다', (await ev('window.__btnCount()')) === 4, await ev('window.__btnCount()'));
ok('① 버튼 줄이 품목 화면 맨 위(자동 산출 위)에 있다', (await ev("(function(){var p=document.querySelector('.qa-pys'); if(!p) return 'none'; var bar=p.closest('.qa-bar'); if(!bar) return 'nobar'; return p.compareDocumentPosition(bar.querySelector('.qa-top')) & Node.DOCUMENT_POSITION_FOLLOWING ? 'top' : 'below';})()")) === 'top');
await sleep(2300); await top(); await shot('01-empty-mobile'); await shotEl('01-empty-mobile-bar', '.qa-bar');

// ② 24평 — 원클릭 반영
await ev('window.__btn(24)'); await sleep(900);
const c24 = J(await ev("JSON.stringify({py:window.__pyeong(), n:window.__n(), total:window.__total(), e001:window.__qty('e001'), e141:window.__qty('e141'), e027:window.__qty('e027'), e505:window.__qty('e505'), e184:window.__qty('e184'), e211:window.__qty('e211'), shoe:window.__qty('elmxgu3bu97449'), e351:window.__qty('e351'), chips:window.__chips(), hero:window.__hero(), on:window.__btnOn()})"));
ok('② 24평 — 평형·버튼 표시', c24.py === '24평' && c24.on === '24', c24.py + ' / ' + c24.on);
ok('② 24평 — 76개 품목', c24.n === 76, c24.n);
ok('② 24평 — 합계 47,516,700원(VAT 포함)', c24.total === PYEONG[24], { total: c24.total, dom: c24.hero });
ok('② 24평 — 면적·길이 품목 비례(설계24 · 단창19 · 몰딩철거48 · 마루20)', c24.e001 === 24 && c24.e141 === 19 && c24.e027 === 48 && c24.e351 === 20, c24);
ok('② 24평 — 개소 품목 고정(분전반6 · 문5 · 방수2)', c24.e505 === 6 && c24.e184 === 5 && c24.e211 === 2, c24);
ok('② 24평 — 기준 칩(전용 63㎡ · 방3 · 욕실2)', /24평 · 전용 약 63㎡ · 방 3 · 욕실 2/.test(String(c24.chips)), c24.chips);
ok('② 화면 합계 = 계산 합계', String(c24.hero).replace(/[^0-9]/g, '') === String(PYEONG[24]), c24.hero);
await sleep(2300); await top(); await shot('02-24pyeong-mobile'); await shotEl('02-24pyeong-mobile-bar', '.qa-bar');

// ③ 34평 — 대표님 견적서와 같게
await ev('window.__btn(34)'); await sleep(900);
const c34 = J(await ev("JSON.stringify({py:window.__pyeong(), n:window.__n(), total:window.__total(), e001:window.__qty('e001'), e368:window.__qty('e368'), e507:window.__qty('e507'), e188:window.__qty('e188'), blk:window.__qty('e530'), bc:window.__qty('e533'), w141:window.__sale('e141'), w144:window.__sale('e144'), w507:window.__sale('e507'), shoe:window.__qty('elmxgu3bu97449'), hero:window.__hero()})"));
ok('③ 34평 — 76개 · 합계 61,531,800원', c34.n === 76 && c34.total === PYEONG[34], { n: c34.n, total: c34.total });
ok('③ 34평 — 수량이 견적서 그대로(설계34 · 도배34 · T5 18 · 몰딩27 · 타일20/17 · 신발장1.2)',
  c34.e001 === 34 && c34.e368 === 34 && c34.e507 === 18 && c34.e188 === 27 && c34.blk === 20 && c34.bc === 17 && c34.shoe === 1.2, c34);
ok('③ 34평 — 단가도 견적서 값(단창242,000 · 이중창152,000 · T5 12,000)',
  c34.w141 === 242000 && c34.w144 === 152000 && c34.w507 === 12000, c34);
ok('③ 34평 — 화면 합계', String(c34.hero).replace(/[^0-9]/g, '') === String(PYEONG[34]), c34.hero);
await sleep(2300); await top(); await shot('03-34pyeong-mobile'); await shotEl('03-34pyeong-mobile-bar', '.qa-bar');

// ④ 38평 → 42평 → 24평 : 줄이 겹치지 않고 수량만 바뀐다
await ev('window.__btn(38)'); await sleep(900);
const c38 = J(await ev("JSON.stringify({py:window.__pyeong(), n:window.__n(), total:window.__total(), e184:window.__qty('e184'), e188:window.__qty('e188'), e001:window.__qty('e001'), chips:window.__chips()})"));
ok('④ 38평 — 76개 그대로 · 합계 66,418,000원', c38.n === 76 && c38.total === PYEONG[38], { n: c38.n, total: c38.total });
ok('④ 38평 — 방 4개라 문 6세트 · 몰딩 30본', c38.e184 === 6 && c38.e188 === 30 && c38.e001 === 38, c38);
await sleep(2300); await top(); await shot('04-38pyeong-mobile'); await shotEl('04-38pyeong-mobile-bar', '.qa-bar');
await ev('window.__btn(42)'); await sleep(900);
const c42 = J(await ev("JSON.stringify({py:window.__pyeong(), n:window.__n(), total:window.__total(), e188:window.__qty('e188'), e184:window.__qty('e184'), e368:window.__qty('e368'), hero:window.__hero()})"));
ok('④ 42평 — 76개 · 합계 71,536,300원', c42.n === 76 && c42.total === PYEONG[42], { n: c42.n, total: c42.total });
ok('④ 42평 — 수량이 42평 값(몰딩33 · 문6 · 도배42)', c42.e188 === 33 && c42.e184 === 6 && c42.e368 === 42, c42);
await sleep(2300); await top(); await shot('05-42pyeong-mobile'); await shotEl('05-42pyeong-mobile-bar', '.qa-bar');
await ev('window.__btn(24)'); await sleep(900);
const back = J(await ev("JSON.stringify({n:window.__n(), total:window.__total(), py:window.__pyeong()})"));
ok('④ 42 → 24평으로 되돌려도 76개 · 중복 없음', back.n === 76 && back.total === PYEONG[24], back);

// ⑤ 수량 입력칸에 커서가 있어도 버튼이 먹는다
await ev("(function(){var i=window.__row('e001')&&window.__row('e001').querySelector('[data-est-f=qty]'); if(i) i.focus(); return 1})()");
await sleep(200);
await ev('window.__btn(34)'); await sleep(900);
ok('⑤ 수량칸 입력 중에도 평형 버튼이 반영된다', (await ev('window.__pyeong()')) === '34평' && (await ev("window.__qty('e001')")) === 34, await ev('window.__pyeong()'));

// ⑥ 라인조명이 있으면 SMPS 도 함께 따라온다
await ev("window.__pick('e120')"); await sleep(600);
const sm0 = await ev("window.__qty('e107')");
await ev("window.__qset('e120', 8)"); await sleep(600);
const sm1 = await ev("window.__qty('e107')");
await ev('window.__btn(24)'); await sleep(900);
const sm2 = J(await ev("JSON.stringify({e120:window.__qty('e120'), smps:window.__qty('e107'), n:window.__n(), total:window.__total()})"));
ok('⑥ 라인조명 1m → SMPS 1', sm0 === 1, sm0);
ok('⑥ 라인조명 8m → SMPS 4', sm1 === 4, sm1);
ok('⑥ 24평 반영 뒤에도 SMPS 4 유지 · 라인조명 8 · 78줄(76+라인조명+SMPS)', sm2.smps === 4 && sm2.e120 === 8 && sm2.n === 78, sm2);
await sleep(2300); await top(); await shot('06-smps-with-preset'); await shotEl('06-smps-with-preset-bar', '.qa-bar');

// ⑦ 저장(서버 왕복) — 평형·76개가 그대로 남는다
await sleep(1500);
const saved = J(await ev(`(function(){
  var id = EST.draft.id;
  var e = (state.estimates||[]).filter(function(x){return x.id===id})[0];
  return JSON.stringify({found:!!e, py:e?e.pyeong:null, n:e?(e.items||[]).length:0, area:e&&e.qa?e.qa.area:null, rooms:e&&e.qa?e.qa.rooms:null, baths:e&&e.qa?e.qa.baths:null, q1:e?(e.items.filter(function(x){return x.id==='e001'})[0]||{}).qty:null});
})()`));
ok('⑦ 저장된 견적서 — 24평 · 78줄 · 전용 63㎡ · 방3/욕실2 · 설계 24', saved.found === true && saved.py === '24평' && saved.n === 78 && saved.area === 63 && saved.rooms === 3 && saved.baths === 2 && saved.q1 === 24, saved);

// ⑧ PC 화면
await cdp('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
await sleep(300);
await ev("(function(){EST.tab='items';renderView();return 1})()"); await sleep(900);
const pc = J(await ev("JSON.stringify({btns:window.__btnCount(), on:window.__btnOn(), sum:window.__hero()})"));
ok('⑧ PC 화면에도 평형 버튼 4개 · 지금 평형 표시', pc.btns === 4 && pc.on === '24', pc);
await ev('window.__btn(34)'); await sleep(900);
await ev("(function(){var b=document.getElementById('estBody'); if(b) b.scrollTop=0; window.scrollTo(0,0); return 1})()");
await sleep(300);
await shot('07-pc-34pyeong');

// ⑨ 오류 없음
const errs = await ev('JSON.stringify(window.__errs||[])');
ok('⑨ 화면 오류 없음', String(errs) === '[]', errs);

// ⑪ 새로 고침(서버에서 다시 읽기) 뒤에도 저장된 평형·수량이 그대로다
const savedId = await ev('EST.draft.id');
await cdp('Page.navigate', { url: 'http://127.0.0.1:' + PORT + '/admin' }); await sleep(3800);
await ev("(function(){state.tab='estimate';render();return 1})()"); await sleep(2500);
const after = J(await ev("(function(){var e=(state.estimates||[]).filter(function(x){return x.id===" + JSON.stringify(savedId) + "})[0]; return JSON.stringify({found:!!e, py:e?e.pyeong:null, n:e?(e.items||[]).length:0, q1:e?(e.items.filter(function(x){return x.id==='e001'})[0]||{}).qty:null, smps:e?(e.items.filter(function(x){return x.id==='e107'})[0]||{}).qty:null});})()"));
ok('⑪ 새로 고침(서버 재조회) 뒤에도 마지막으로 누른 34평 · 78줄 · SMPS 4 그대로', after.found === true && after.py === '34평' && after.n === 78 && after.q1 === 34 && after.smps === 4, after);

console.log(fails.length ? 'RESULT FAIL ' + fails.length + ' : ' + fails.join(' / ') : 'RESULT PASS (all checks)');
await cdp('Browser.close').catch(() => {});
ch.kill(); srv.kill();
process.exit(fails.length ? 1 : 0);
