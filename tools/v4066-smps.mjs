// v40.66(#40883) 검증 — 견적서 라인조명·마그네틱 수량 변화가 조명 전원장치(SMPS, e107)에
// 그 자리에서 반영되는지 실제 화면(로컬 목 서버 + 헤드리스 크롬)에서 클릭·입력으로 확인한다.
//
//   node tools/v4066-smps.mjs            (mock 8897 · 디버그 9897)
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire('/workspace/tmp/hhauz-mock/node_modules/');
const WebSocket = require('ws');
const CHROME = '/workspace/tools/chrome/chrome-headless-shell-linux64/chrome-headless-shell';
const NODE = '/workspace/.node/node-v20.18.1-linux-x64/bin/node';
const PORT = Number(process.env.PORT || 8897);
const DBG = Number(process.env.DBG || 9897);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const env = Object.assign({}, process.env, {
  PORT: String(PORT),
  LD_LIBRARY_PATH: (process.env.LD_LIBRARY_PATH || '') + ':/workspace/tools/chrome/deps/usr/lib/x86_64-linux-gnu:/workspace/tools/libs2/usr/lib/x86_64-linux-gnu:/workspace/tools/chrome/deps/lib/x86_64-linux-gnu'
});
const srv = spawn(NODE, [process.env.MOCK || '/workspace/repo-hhauz/tools/v4060-mock.mjs'], { env, stdio: 'ignore' });
await sleep(900);
const ch = spawn(CHROME, ['--no-sandbox', '--disable-gpu', '--window-size=390,900', '--user-data-dir=/workspace/tmp/v4066smps' + Date.now(), '--remote-debugging-port=' + DBG, 'about:blank'], { env, stdio: 'ignore' });
let t;
for (let i = 0; i < 120; i++) { try { const r = await fetch('http://127.0.0.1:' + DBG + '/json/list'); if (r.ok) { t = await r.json(); break; } } catch (e) {} await sleep(250); }
const ws = new WebSocket(t.find((x) => x.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let id = 0;
const cdp = (m, p) => new Promise((res, rej) => { const mid = ++id; const on = (e) => { let j; try { j = JSON.parse(e.data.toString()); } catch (_) { return; } if (j.id === mid) { ws.removeEventListener('message', on); j.error ? rej(new Error(m + ': ' + JSON.stringify(j.error))) : res(j.result); } }; ws.addEventListener('message', on); ws.send(JSON.stringify({ id: mid, method: m, params: p || {} })); });
await cdp('Page.enable'); await cdp('Runtime.enable');
const ev = async (x) => { const r = await cdp('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); return r.exceptionDetails ? { __err: String((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text).slice(0, 400) } : r.result.value; };
const OUT = '/workspace/shots/v40.66-smps';
fs.mkdirSync(OUT, { recursive: true });
const shot = async (n) => { const c = await cdp('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true }); fs.writeFileSync(OUT + '/' + n + '.png', Buffer.from(c.data, 'base64')); };

const fails = [];
const ok = (name, cond, info) => { console.log((cond ? 'PASS ' : 'FAIL ') + name + (info === undefined ? '' : ' | ' + JSON.stringify(info))); if (!cond) fails.push(name); };
/* 화면이 다시 그려지는 중일 수 있으니, 누르고 결과가 나올 때까지 몇 번 더 시도한다. */
const clickUntil = async (expr, cond, tries = 6) => {
  for (let i = 0; i < tries; i++) {
    await ev(expr); await sleep(350);
    if (await ev(cond)) return true;
  }
  return false;
};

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

// 새 견적서(34평) + 검사 도우미
await ev(`(function(){
  estNew(); EST.draft.pyeong='34평'; EST.draft.siteName='SMPS 테스트';
  (EST.db.trades||[]).forEach(function(t){ EST.open[t.key]=true; });
  renderView();
  window.__E = function(id){ return EST.draft.items.filter(function(l){return l.id===id})[0] || null; };
  window.__row = function(id){ return document.querySelector('[data-est-line="'+id+'"]'); };
  window.__qty = function(id){ var r=window.__row(id); var i=r&&r.querySelector('[data-est-f="qty"]'); return i?i.value:null; };
  window.__amt = function(id){ var r=window.__row(id); var a=r&&r.querySelector('[data-est-amt]'); return a?a.textContent:null; };
  window.__pick = function(id){ var r=document.querySelector('[data-est-item-row="'+id+'"]'); var b=r&&r.querySelector('.est-ck'); if(b){b.click();return true} return false; };
  window.__ck = function(id){ var r=window.__row(id); var b=r&&r.querySelector('.est-ck'); if(b){b.click();return true} return false; };
  window.__step = function(id,d){ var r=window.__row(id); if(!r)return false; var b=r.querySelector('[data-act="est-step"][data-step="'+d+'"]'); if(b){b.click();return true} return false; };
  window.__sum = function(){ var s=document.getElementById('estSum'); var tt=s&&s.querySelector('.hr.total b'); return tt?tt.textContent:null; };
  window.__foot = function(key){ var f=document.querySelector('[data-est-tfoot="'+key+'"]'); return f?f.innerText.replace(/\\n/g,' '):null; };
  window.__tag = function(id){ var r=window.__row(id); var t=r&&r.querySelector('.qa-tag'); return t?t.textContent:null; };
  return 1;
})()`);
await sleep(900);
ok('준비: 전기 공종 품목이 화면에 있다', (await ev("!!document.querySelector('[data-est-item-row=\"e120\"]')")) === true);

// ① 라인조명 체크 → SMPS 자동 체크
const added = await clickUntil("window.__pick('e120')", "!!window.__E('e107') && !!window.__row('e107')");
ok('① 라인조명 체크 → SMPS 줄이 담긴다', added, await ev("JSON.stringify({model:!!window.__E('e107'), row:!!window.__row('e107')})"));
ok('① SMPS 수량 = ceil(1m/2) = 1', (await ev("window.__qty('e107')")) === '1', await ev("window.__qty('e107')"));
ok('① SMPS 금액 = 단가 × 수량', (await ev("window.__amt('e107')")) === (await ev("(function(){var l=window.__E('e107'); return estWon(estLineSupply(l))+'원'})()")), await ev("JSON.stringify({dom:window.__amt('e107'), calc:estWon(estLineSupply(window.__E('e107')))+'원'})"));
ok('① 자동 태그 표시', /라인·마그네틱 1m/.test(String(await ev("window.__tag('e107')"))), await ev("window.__tag('e107')"));
await shot('01-line-checked');

// ② 스텝퍼 + 두 번 → 3m, SMPS 2 (전체 재렌더 없이)
await ev("(function(){var i=window.__row('e120').querySelector('[data-est-f=qty]'); i.__stamp='원래칸'; return 1})()");
await ev("window.__step('e120',1)"); await sleep(200);
await ev("window.__step('e120',1)"); await sleep(400);
ok('② 스텝퍼로 라인조명 3m', (await ev("window.__qty('e120')")) === '3', await ev("window.__qty('e120')"));
ok('② 스텝퍼 → SMPS 2 (즉시)', (await ev("window.__qty('e107')")) === '2', await ev("JSON.stringify({model:(window.__E('e107')||{}).qty, dom:window.__qty('e107')})"));
ok('② SMPS 금액이 수량 2 로 다시 계산', (await ev("window.__amt('e107')")) === (await ev("(function(){var l=window.__E('e107'); return estWon(estLineSupply(l))+'원'})()")), await ev("JSON.stringify({dom:window.__amt('e107'), calc:estWon(estLineSupply(window.__E('e107')))+'원'})"));
ok('② 전체 재렌더 없음(입력칸 DOM 그대로)', (await ev("window.__row('e120').querySelector('[data-est-f=qty]').__stamp")) === '원래칸');
await shot('02-stepped');

// ③ 직접 입력 8 → SMPS 4, 포커스 유지
const typed = await ev(`(function(){
  var i=window.__row('e120').querySelector('[data-est-f=qty]');
  i.focus(); i.value='8'; i.dispatchEvent(new Event('input',{bubbles:true}));
  var act=document.activeElement;
  return JSON.stringify({focused: act===i, activeItem: act&&act.getAttribute&&act.getAttribute('data-est-item'), value: act&&act.value, smps: window.__qty('e107'), smpsModel: (window.__E('e107')||{}).qty});
})()`);
const tp = JSON.parse(String(typed).startsWith('{') ? typed : '{}');
ok('③ 직접 입력 8m → SMPS 4 · 포커스/값 유지', tp.focused === true && tp.smps === '4', tp);
await shot('03-typed');

// ④ 마그네틱 체크 → 1m, 합 9m → SMPS 5
const mag = await clickUntil("window.__pick('e121')", "!!window.__E('e121')");
ok('④ 마그네틱 체크 → 합 9m, SMPS 5', mag && (await ev("window.__qty('e107')")) === '5', await ev("JSON.stringify({m:qaSmpsLen(EST.draft), smps:window.__qty('e107'), amt:window.__amt('e107')})"));
const foot = await ev("window.__foot('전기')");
ok('④ 전기 소계에 SMPS 포함', /선택/.test(String(foot)), foot);
await shot('04-magnetic');

// ⑤ 둘 다 해제 → SMPS 자동 정리
await ev("window.__ck('e120')"); await sleep(300);
await ev("window.__ck('e121')"); await sleep(500);
ok('⑤ 라인·마그네틱 0m → SMPS 줄이 함께 빠진다', !(await ev("!!window.__E('e107')")) && !(await ev("!!window.__row('e107')")), await ev("JSON.stringify({model:!!window.__E('e107'), row:!!window.__row('e107')})"));
ok('⑤ SMPS 는 다시 체크 전(흐린) 줄로', (await ev("(function(){var r=document.querySelector('[data-est-item-row=\"e107\"]'); return !!(r&&r.classList.contains('off'))})()")) === true);
await shot('05-cleared');

// ⑥ 손으로 뺀 SMPS 는 되살리지 않는다 → `수량 다시 채우기` 로만 복구
await clickUntil("window.__pick('e120')", "!!window.__E('e107')");
ok('⑥ 다시 라인조명 → SMPS 1', (await ev("window.__qty('e107')")) === '1', await ev("window.__qty('e107')"));
await ev("window.__ck('e107')"); await sleep(450);
ok('⑥ SMPS 손으로 빼기', !(await ev("!!window.__E('e107')")));
await ev("window.__step('e120',1)"); await sleep(450);
ok('⑥ 손으로 뺀 뒤 수량을 바꿔도 다시 담지 않는다', !(await ev("!!window.__E('e107')")), await ev("JSON.stringify({smpsOff:EST.draft.smpsOff, model:!!window.__E('e107')})"));
await ev("(function(){var b=document.querySelector('[data-act=est-qa-fill]'); if(b)b.click(); return 1})()"); await sleep(600);
ok('⑥ 수량 다시 채우기 → SMPS 복구(2m→1)', (await ev("window.__qty('e107')")) === String(Math.ceil((await ev("qaSmpsLen(EST.draft)")) / 2)), await ev("JSON.stringify({m:qaSmpsLen(EST.draft), smps:window.__qty('e107'), smpsOff:EST.draft.smpsOff})"));
await shot('06-refill');

// ⑦ 물량 자동 산출 정지 상태에서도 SMPS 는 따라간다
await ev("(function(){var b=document.querySelector('[data-act=est-qa-toggle][data-on=\"0\"]'); if(b)b.click(); return 1})()"); await sleep(500);
const qaOff = await ev("qaOn(EST.draft)");
await ev("window.__step('e120',1)"); await sleep(450);
ok('⑦ 자동 산출 정지에서도 수량을 바꾸면 SMPS 가 따라간다', qaOff === false && (await ev("window.__qty('e107')")) === String(Math.ceil((await ev("qaSmpsLen(EST.draft)")) / 2)), await ev("JSON.stringify({qaOn:qaOn(EST.draft), line:window.__qty('e120'), smps:window.__qty('e107'), amt:window.__amt('e107')})"));
await ev("(function(){var b=document.querySelector('[data-act=est-qa-toggle][data-on=\"1\"]'); if(b)b.click(); return 1})()"); await sleep(400);
await shot('07-qa-off');

// ⑧ 직접 추가한 `라인조명` 품목도 SMPS 를 움직인다
const addRes = await ev(`(function(){
  EST.add={trade:'전기',name:'라인조명 추가(직접)',spec:'',unit:'m',qty:4,sale:50000,cost:40000,note:''};
  estAddItem();
  return JSON.stringify({m:qaSmpsLen(EST.draft), smps:window.__qty('e107')});
})()`);
const ar = JSON.parse(String(addRes).startsWith('{') ? addRes : '{}');
ok('⑧ 직접 추가한 라인조명 4m → SMPS 도 다시 계산(7m→4)', ar.m === 7 && String(ar.smps) === '4', ar);

// ⑩ 검색 결과에서 수량을 치는 중에 SMPS 가 새로 담기는 경우 — 오류 없이 모델·합계가 따라간다
const searchRes = await ev(`(function(){
  var e=EST.draft; e.items=[]; e.smpsOff=0;
  EST.q='라인조명'; EST.open={}; renderView();
  var hit=document.querySelector('[data-est-item-row="e120"]');
  if(!hit) return JSON.stringify({ok:false, why:'no hit row'});
  hit.querySelector('.est-ck').click();
  var row=window.__row('e120');
  var i=row&&row.querySelector('[data-est-f=qty]');
  if(!i) return JSON.stringify({ok:false, why:'no qty input'});
  i.focus(); i.value='6'; i.dispatchEvent(new Event('input',{bubbles:true}));
  return JSON.stringify({ok:true, smps:(window.__E('e107')||{}).qty, m:qaSmpsLen(e), focused:document.activeElement===i, sum:window.__sum()});
})()`);
const sr = JSON.parse(String(searchRes).startsWith('{') ? searchRes : '{}');
ok('⑩ 검색 결과에서 6m 입력 → SMPS 3 · 포커스 유지 · 오류 없음', sr.ok === true && sr.smps === 3 && sr.focused === true, sr);
await ev("(function(){EST.q='';renderView();return 1})()"); await sleep(400);
await shot('09-search');

// ⑪ 저장된 견적서에도 SMPS 가 그대로 남는다(서버 왕복)
await sleep(1200);
const saved = await ev(`(function(){
  var id=EST.draft.id;
  var e=(state.estimates||[]).filter(function(x){return x.id===id})[0];
  var l=e&&(e.items||[]).filter(function(x){return x.id==='e107'})[0];
  return JSON.stringify({found:!!e, smps:l?l.qty:null, model:(EST.draft.items.filter(function(x){return x.id==='e107'})[0]||{}).qty, auto:l?l.smpsAuto:null});
})()`);
const sv = JSON.parse(String(saved).startsWith('{') ? saved : '{}');
ok('⑪ 저장된 견적서에 SMPS 수량이 남는다', sv.found === true && String(sv.smps) === String(sv.model), sv);

// ⑨ 합계·문서 반영
const sumTxt = await ev("window.__sum()");
ok('⑨ 총 견적금액이 화면에 표시된다', /\d/.test(String(sumTxt)), sumTxt);
await shot('08-final');

const errs = await ev("JSON.stringify(window.__errs||[])");
console.log('page errors', errs);
ok('오류 없음', String(errs) === '[]', errs);

console.log(fails.length ? 'RESULT FAIL ' + fails.length + ' : ' + fails.join(' / ') : 'RESULT PASS (all checks)');
await cdp('Browser.close').catch(() => {});
ch.kill(); srv.kill();
process.exit(fails.length ? 1 : 0);
