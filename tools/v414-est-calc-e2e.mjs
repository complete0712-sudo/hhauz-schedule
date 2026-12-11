// v41.4 — 견적서 창호·타일 계산기 실동작 검증(헤드리스 크롬)
//   node --experimental-websocket tools/v414-est-calc-e2e.mjs   (CHROME= OUT= 로 경로 변경)
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { startApp } from '../tests/helpers/app-server.mjs';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const OUT = process.env.OUT || '/workspace/shots/v41.4-est-calc';
fs.mkdirSync(OUT, { recursive: true });
const assert=(c,m)=>{ if(!c){ console.log('FAIL '+m); process.exitCode=1; } else console.log('OK '+m); };
const errs=[];
const app = await startApp({ env: { EDIT_PIN: '7015', OPENAI_API_KEY: '', GEMINI_API_KEY: '' } });
const DBG = 9811;
const ch = spawn(process.env.CHROME || '/workspace/tools/chrome/chrome-linux64/chrome', ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--user-data-dir=/tmp/estshot' + Date.now(), '--remote-debugging-port=' + DBG, 'about:blank'], { stdio: 'ignore' });
let tab; for (let i = 0; i < 150; i++) { try { const r = await fetch('http://127.0.0.1:' + DBG + '/json/list'); if (r.ok) { tab = (await r.json()).find((x) => x.type === 'page'); if (tab) break; } } catch (e) {} await sleep(200); }
const ws = new WebSocket(tab.webSocketDebuggerUrl); await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let seq = 0;
const cdp = (m, p) => new Promise((res, rej) => { const mid = ++seq; const on = (e) => { const j = JSON.parse(e.data); if (j.id === mid) { ws.removeEventListener('message', on); j.error ? rej(j.error) : res(j.result); } }; ws.addEventListener('message', on); ws.send(JSON.stringify({ id: mid, method: m, params: p || {} })); });
const ev = async (x) => { const r = await cdp('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); return r.exceptionDetails ? 'ERR ' + (r.exceptionDetails.exception && r.exceptionDetails.exception.description || r.exceptionDetails.text) : r.result.value; };
const shot = async (n, full) => { const c = await cdp('Page.captureScreenshot', { format: 'png', captureBeyondViewport: !!full }); fs.writeFileSync(OUT + '/' + n + '.png', Buffer.from(c.data, 'base64')); console.log('shot', n); };
await cdp('Page.enable'); await cdp('Runtime.enable');
await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
await cdp('Page.navigate', { url: app.url + '/admin' }); await sleep(3500);
await ev("(function(){var i=document.querySelector('#spPin');i.value='7015';i.dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('#spSubmit').click();return 1})()");
await sleep(3000);
await ev("(function(){state.tab='estimate';render();return 1})()"); await sleep(3000);
console.log(await ev("(function(){estNew();EST.draft.pyeong='34평';EST.draft.siteName='34평 테스트';var n=qaGuideAdd();EST.open={};EST.open['창호']=true;renderView();return 'guide '+n})()"));
await sleep(1200);

ws.addEventListener('message',(e)=>{ const j=JSON.parse(e.data); if(j.method==='Runtime.exceptionThrown') errs.push(String(j.params.exceptionDetails.exception&&j.params.exceptionDetails.exception.description||j.params.exceptionDetails.text).slice(0,200)); });
const scrollTo = async (k, sel) => ev("(function(){var s=document.querySelector('"+(sel||".est-trade[data-key=\\\""+k+"\\\"]")+"');if(!s)return 'none';window.scrollTo(0,s.getBoundingClientRect().top+window.scrollY-70);return 'ok'})()");
const click = async (sel) => ev("(function(){var el=document.querySelector("+JSON.stringify(sel)+");if(!el)return 'none';el.click();return 'ok'})()");
const line = async (id) => ev("(function(){var l=EST.draft.items.filter(function(x){return x.id==='"+id+"'})[0];return l?JSON.stringify({q:l.qty,c:l.calc||'',w:l.calcWhy||'',qa:l.qa}):''})()");
// 창호
console.log('preset', await click('[data-act="est-calc-preset"][data-key="창호"]')); await sleep(500);
assert(await ev("EST.draft.calc.win.rows.length")===6, '34평 기본 창 6개');
await scrollTo('창호'); await sleep(300); await shot('window-calc');
// 숫자 입력 — 거실 발코니 가로 3600 → 3700
await ev("(function(){var i=document.querySelector('[data-ecalc=\"win.rows.0.w\"]');i.focus();i.value='3700';i.dispatchEvent(new Event('input',{bubbles:true}));return 1})()");
await sleep(200);
assert((await ev("document.querySelector('[data-ec-out=\"win.0.area\"]').textContent"))==='8.51㎡', '가로 3,700 → 8.51㎡ 즉시 계산');
assert(await ev("document.activeElement && document.activeElement.getAttribute('data-ecalc')")==='win.rows.0.w', '입력 중 커서 유지');
console.log('apply', await click('[data-act="est-calc-apply"][data-key="창호"]')); await sleep(600);
const e142 = JSON.parse(await line('e142')); const e141 = await line('e141'); const e144 = JSON.parse(await line('e144'));
console.log('e142',e142,'e141',e141,'e144',e144);
assert(Math.abs(e142.q - (8.51+5.52+2.70+2.25))<0.02 && e142.c==='win', '발코니 이중창 ㎡ = 4개 합');
assert(JSON.parse(e141).q===1.32, '발코니 단창(주방) 1.32㎡ — 기존 27㎡ 가이드 값이 계산값으로');
assert(e144.q===6.9, '실내 이중창 6.9㎡');
assert(JSON.parse(await line('e140')).q===6, '방충망 6짝');
assert(JSON.parse(await line('e153')).q===1, '양중비 1식 추가');
// LX 전환 후 반영 → KCC 줄 빠지고 LX 줄
await click('[data-act="est-calc-brand"][data-v="LX"]'); await sleep(300);
await click('[data-act="est-calc-apply"][data-key="창호"]'); await sleep(500);
assert((await line('e142'))==='' && JSON.parse(await line('e147')).q>0, 'LX 로 바꿔 반영하면 KCC 줄은 빠지고 LX 줄로');
// 수량 다시 채우기에도 그대로
await ev("qaRefill(true)");
assert(JSON.parse(await line('e146')).q===1.32, '「수량 다시 채우기」가 계산기 줄을 덮어쓰지 않음');
await scrollTo('창호'); await sleep(200);
await ev("(function(){var s=document.querySelector('.est-trade[data-key=\"창호\"] .ec');window.scrollTo(0,s.getBoundingClientRect().bottom+window.scrollY-500);return 1})()"); await sleep(300); await shot('window-applied');
// 타일
await ev("(function(){EST.open['창호']=false;EST.open['타일']=true;renderView();return 1})()"); await sleep(600);
await click('[data-act="est-calc-preset"][data-key="타일"]'); await sleep(500);
await scrollTo('타일'); await sleep(300); await shot('tile-calc');
const sum = await ev("document.querySelector('[data-ec-out=\"tile.sum\"]').innerText");
console.log(sum.replace(/\n/g,' | '));
assert(/43\.0㎡ \(46\.4㎡\)/.test(sum), '시공 면적 43.0㎡ (할증 8% → 46.4㎡)');
await click('[data-act="est-calc-apply"][data-key="타일"]'); await sleep(600);
const tl = await ev("JSON.stringify(EST.draft.items.filter(function(l){return l.trade==='타일'}).map(function(l){return l.id+':'+l.qty+(l.calc?'*':'')}))");
console.log('tile lines', tl);
assert(!/e530|e533|e217/.test(tl), '겹치는 기본 줄(욕실 타일 박스·주방 자재포함) 빠짐');
assert(/e235:12\*/.test(tl) && /e239:14\*/.test(tl) && /e233:5\*/.test(tl) && /e232:4\*/.test(tl), '규격별 박스 합산');
assert(/e244:6\*/.test(tl) && /e245:2\*/.test(tl), '기술자 6품 · 준기술자 2품');
assert(/e243:47\*/.test(tl), '부자재 47㎡');
assert(/e250:1(?!\*)/.test(tl), '욕조 줄은 그대로');
await click('[data-act="est-calc-labor"][data-v="sqm"]'); await sleep(300);
await click('[data-act="est-calc-apply"][data-key="타일"]'); await sleep(500);
const tl2 = await ev("JSON.stringify(EST.draft.items.filter(function(l){return l.trade==='타일'}).map(function(l){return l.id+':'+l.qty+(l.calc?'*':'')}))");
console.log('sqm lines', tl2);
assert(!/e244|e245/.test(tl2) && /e219:30\.2\*/.test(tl2) && /e227:6\.3\*/.test(tl2) && /e216:4\*/.test(tl2) && /e231:2\.5\*/.test(tl2), '㎡ 시공단가로 바꾸면 품 줄 대신 ㎡ 줄');
await scrollTo('타일'); await ev("window.scrollBy(0,820)"); await sleep(300); await shot('tile-applied');
// 저장 → 서버에서 다시 읽기
await ev("estSave()"); await sleep(2500);
const back = await ev("(async function(){var r=await fetch('/api/schedule',{headers:{Authorization:'Bearer '+(state.token||localStorage.getItem('hhauzToken')||'')}});var j=await r.json();var d=(j.estimates||(j.doc&&j.doc.estimates)||[]).filter(function(x){return x.id===EST.draft.id})[0];return d?JSON.stringify({win:d.calc&&d.calc.win&&d.calc.win.rows.length,brand:d.calc&&d.calc.win.brand,tile:d.calc&&d.calc.tile.spaces.length,labor:d.calc&&d.calc.tile.labor,lineCalc:(d.items.filter(function(l){return l.id==='e146'})[0]||{}).calc}):'not found '+Object.keys(j).join(',')})()");
console.log('server', back);
// 화면 넘침
const ov = await ev("document.documentElement.scrollWidth");
assert(ov<=390, '가로 넘침 없음 '+ov);
console.log('errs', JSON.stringify(errs));
await cdp('Browser.close').catch(()=>{}); ch.kill(); await app.close(); process.exit(0);
