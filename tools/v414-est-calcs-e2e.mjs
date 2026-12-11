// v41.4 — 수량 계산기 8개 · 공통 개선 · 항목 정리 실동작 검증(헤드리스 크롬)
//   node --experimental-websocket tools/v414-est-calcs-e2e.mjs   (CHROME= OUT= 로 경로 변경)
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { startApp } from '../tests/helpers/app-server.mjs';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const OUT = process.env.OUT || '/workspace/shots/v41.4-est-calcs';
fs.mkdirSync(OUT, { recursive: true });
const assert=(c,m)=>{ if(!c){ console.log('FAIL '+m); process.exitCode=1; } else console.log('OK '+m); };
const errs=[];
const app = await startApp({ env: { EDIT_PIN: '7015', OPENAI_API_KEY: '', GEMINI_API_KEY: '' } });
const DBG = 9821;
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
console.log(await ev("(function(){estNew();EST.draft.pyeong='34평';EST.draft.siteName='34평 테스트';var n=qaGuideAdd();EST.open={};renderView();return 'guide '+n})()"));
await sleep(1200);

ws.addEventListener('message',(e)=>{ const j=JSON.parse(e.data); if(j.method==='Runtime.exceptionThrown') errs.push(String(j.params.exceptionDetails.exception&&j.params.exceptionDetails.exception.description||j.params.exceptionDetails.text).slice(0,200)); });
const scrollTo = async (k, sel) => ev("(function(){var s=document.querySelector('"+(sel||".est-trade[data-key=\\\""+k+"\\\"]")+"');if(!s)return 'none';window.scrollTo(0,s.getBoundingClientRect().top+window.scrollY-70);return 'ok'})()");
const click = async (sel) => ev("(function(){var el=document.querySelector("+JSON.stringify(sel)+");if(!el)return 'none';el.click();return 'ok'})()");
const line = async (id) => ev("(function(){var l=EST.draft.items.filter(function(x){return x.id==='"+id+"'})[0];return l?JSON.stringify({q:l.qty,c:l.calc||'',w:l.calcWhy||'',qa:l.qa}):''})()");

const st = async (k) => ev("(function(){var s=ecStatus('"+k+"');return s.cls+'|'+s.df.chg.length})()");
// ① 항목 정리
assert(await ev("EST.db.trades.length")===22, '공종 22개');
assert(await ev("EST.draft.items.length")===73, '34평 기본 73줄');
assert(await ev("estCalc(EST.draft).supply")===55938000, '34평 공급가 55,938,000원 그대로');
assert(await ev("!!document.querySelector('.est-trade[data-key=\"실리콘\"]')")===false, '실리콘 공종 칸 없음(청소에 합침)');
assert(await ev("EST.draft.items.filter(function(l){return l.id==='e454'})[0].trade")==='청소', '실리콘 마감 → 실리콘·청소');
// ② 바로가기 줄
assert(await ev("document.querySelectorAll('.ec-nav [data-act=\"est-calc-jump\"]').length")===10, '계산기 바로가기 10개');
await ev("window.scrollTo(0,0)"); await sleep(200);
await ev("(function(){var n=document.querySelector('.ec-nav');window.scrollTo(0,n.getBoundingClientRect().top+window.scrollY-120);return 1})()"); await sleep(300);
await shot('01-nav');
// ③ 도배: 바로가기 → 계산기 펼침, 합지로 바꾸고 미리보기 → 반영 → 되돌리기
await click('.ec-nav [data-key="도배"]'); await sleep(900);
assert(await ev("!!document.querySelector('.ec.open[data-ec=\"도배\"]')"), '바로가기로 도배 계산기가 펼쳐짐');
assert(await st('도배')==='todo|0', '기본값이 견적과 같음 → 미반영·바뀌는 줄 0');
await click('[data-act="est-calc-seg"][data-key="도배"][data-f="type"][data-v="e369"]'); await sleep(400);
const pv = await ev("document.querySelector('.ec[data-ec=\"도배\"] .ec-pv').innerText.replace(/\\n/g,' ')");
console.log('preview', pv);
assert(/빼기 실크벽지/.test(pv) && /새로 합지벽지/.test(pv), '미리보기: 실크 빼기 · 합지 새로');
assert(/견적에 반영 · 2줄 \(−/.test(await ev("document.querySelector('.ec[data-ec=\"도배\"] .ec-go').textContent")), '반영 버튼에 줄 수·금액 차이');
await scrollTo('', '.ec[data-ec="도배"]'); await sleep(300); await shot('02-paper-preview');
await click('[data-act="est-calc-apply"][data-key="도배"]'); await sleep(600);
assert((await line('e368'))==='' && JSON.parse(await line('e369')).q===34, '반영: 실크 줄 빠지고 합지 34평');
assert(await st('도배')==='done|0', '상태 반영됨');
assert(await ev("!!document.querySelector('[data-act=\"est-calc-undo\"][data-key=\"도배\"]')"), '되돌리기 버튼');
await scrollTo('', '.ec[data-ec="도배"]'); await sleep(300); await shot('03-paper-applied');
await click('[data-act="est-calc-undo"][data-key="도배"]'); await sleep(600);
assert(JSON.parse(await line('e368')).q===34 && (await line('e369'))==='', '되돌리기: 실크 34평 복구');
assert(await ev("estCalc(EST.draft).supply")===55938000, '되돌린 뒤 금액 원래대로');
// ④ 욕실: 스텝퍼로 3곳 + 브랜드 → 반영
await click('.ec-nav [data-key="욕실"]'); await sleep(900);
await click('[data-act="est-calc-step"][data-key="욕실"][data-f="baths"][data-d="1"]'); await sleep(250);
assert(await ev("document.querySelector('[data-ecf=\"bath.baths\"]').value")==='3', '스텝퍼 + → 3곳 (화면 그대로)');
await click('[data-act="est-calc-seg"][data-key="욕실"][data-f="grade"][data-v="brand"]'); await sleep(400);
await scrollTo('', '.ec[data-ec="욕실"]'); await sleep(300); await shot('04-bath', false);
await click('[data-act="est-calc-apply"][data-key="욕실"]'); await sleep(600);
assert(JSON.parse(await line('e269')).q===3 && (await line('e268'))==='', '세면대 브랜드 3개 · 보급형 줄 빠짐');
assert(JSON.parse(await line('e253')).q===3 && JSON.parse(await line('e253')).c==='bath', '설치비 3식 계산기 줄');
// ⑤ 철거(합친 줄 e540) · 전기 SMPS
await click('.ec-nav [data-key="철거"]'); await sleep(900);
await click('[data-act="est-calc-seg"][data-key="철거"][data-f="scope"][data-v="part"]'); await sleep(300);
await click('[data-act="est-calc-apply"][data-key="철거"]'); await sleep(600);
assert(JSON.parse(await line('e019')).q===1 && (await line('e541'))==='', '부분 철거: 폐기물 1대 · 전기·액세서리 철거 빠짐');
assert(JSON.parse(await line('e540')).q===2, '욕실 철거(합친 줄) 2개소');
await click('.ec-nav [data-key="전기"]'); await sleep(900);
await ev("(function(){var i=document.querySelector('[data-ecf=\"elec.line\"]');i.focus();i.value='6';i.dispatchEvent(new Event('input',{bubbles:true}));return 1})()"); await sleep(250);
assert(await ev("document.activeElement && document.activeElement.getAttribute('data-ecf')")==='elec.line', '입력 중 커서 유지');
await click('[data-act="est-calc-apply"][data-key="전기"]'); await sleep(600);
assert(JSON.parse(await line('e120')).q===6 && JSON.parse(await line('e107')).q===3, '라인조명 6m → SMPS 3세트 자동');
// ⑥ 마루 바닥재 바꾸기
await click('.ec-nav [data-key="마루"]'); await sleep(900);
await ev("(function(){var s=document.querySelector('[data-ecf-sel=\"floor.mat\"]');s.value='e354';s.dispatchEvent(new Event('change',{bubbles:true}));return 1})()"); await sleep(300);
await click('[data-act="est-calc-apply"][data-key="마루"]'); await sleep(600);
console.log('floor', await line('e351'), await line('e354'), await ev("JSON.stringify(EST.draft.calc.f.floor)"), await ev("!!document.querySelector('[data-ecf-sel=\"floor.mat\"]')"));
assert((await line('e351'))==='' && JSON.parse(await line('e354')).q===29, '강마루 → 원목마루 29평');
// ⑦ 계산기 접힌 모습(상태 칩) + 창호·타일도 공통 미리보기
await ev("(function(){EC.open={};EST.open={'철거':true,'전기':true,'목공':true};renderView();return 1})()"); await sleep(600);
await scrollTo('철거'); await sleep(300); await shot('05-closed-heads');
await ev("(function(){EC.open={'창호':true};EST.open={'창호':true};renderView();return 1})()"); await sleep(500);
await click('[data-act="est-calc-preset"][data-key="창호"]'); await sleep(500);
const wpv = await ev("document.querySelector('.ec[data-ec=\"창호\"] .ec-pv').innerText.replace(/\\n/g,' ')");
assert(/수량 발코니 단창/.test(wpv) && /새로 발코니 이중창/.test(wpv), '창호도 미리보기(27㎡ → 1.32㎡ 등)');
await ev("(function(){var s=document.querySelector('.ec[data-ec=\"창호\"] .ec-prev');window.scrollTo(0,s.getBoundingClientRect().top+window.scrollY-250);return 1})()"); await sleep(300); await shot('06-window-preview');
// ⑧ 옛 견적서(합친 공종 줄) 열기
await ev("estSave()"); await sleep(1500);
const old = await ev("(function(){var e=estClone(EST.draft);e.id='est_old86';e.siteName='옛 견적';e.items=[{id:'e021',trade:'철거',name:'욕실 도기·천장재 철거',unit:'식',qty:2,sale:150000,cost:75000},{id:'e454',trade:'실리콘',name:'실리콘 마감 (전체)',unit:'평',qty:34,sale:10000,cost:8000},{id:'e004',trade:'실측',name:'현장 실측',unit:'회',qty:1,sale:100000,cost:50000}];state.estimates=(state.estimates||[]).concat([e]);estOpenEditor('est_old86');return JSON.stringify(EST.draft.items.map(function(l){return l.id+':'+l.trade}))})()");
console.log('old', old); await sleep(800);
assert(/e454:청소/.test(old) && /e004:설계/.test(old), '옛 공종 줄 → 새 공종');
assert(await ev("!!document.querySelector('.est-trade[data-key=\"철거\"] [data-est-line=\"e021\"]')"), '숨긴 옛 품목 줄도 그대로 보임');
assert(await ev("estCalc(EST.draft).supply")===300000+340000+100000, '옛 견적 금액 그대로');
// ⑨ 화면 넘침 (3가지 폭)
for (const [w,h] of [[375,667],[390,844],[1280,760]]) {
  await cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: w<500 });
  await ev("(function(){EC.open={'욕실':true,'창호':true,'도배':true};EST.open={'욕실':true,'창호':true,'도배':true};renderView();return 1})()"); await sleep(600);
  const ov = await ev("document.documentElement.scrollWidth");
  assert(ov<=w, w+'px 가로 넘침 없음 ('+ov+')');
}
console.log('errs', JSON.stringify(errs));
assert(errs.length===0, '스크립트 오류 없음');
await cdp('Browser.close').catch(()=>{}); ch.kill(); await app.close(); process.exit(process.exitCode||0);
