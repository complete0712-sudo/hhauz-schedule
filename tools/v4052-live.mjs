// v40.52 — 라이브 실측: PC 1440×900 · 모바일 390×844 스크린샷 + 뒤로가기/당겨 닫기 동작 확인
//   실행: node tools/v4052-live.mjs
import { spawn } from 'node:child_process';
import fs from 'node:fs';
/* v40.58 — 관리자 비밀번호는 코드에 적지 않는다(공개 저장소). 실행할 때 HHAUZ_PIN 환경변수로 넣는다. */
const HH_PIN = process.env.HHAUZ_PIN || '';
if (!HH_PIN) { console.error('HHAUZ_PIN 환경변수가 필요합니다'); process.exit(1); }
/* 실제 사이트(운영 데이터)를 건드리는 스크립트 — HHAUZ_LIVE=1 일 때만 돈다. */
if (process.env.HHAUZ_LIVE !== '1') { console.error('실제 사이트용입니다. HHAUZ_LIVE=1 을 함께 주어야 실행됩니다.'); process.exit(1); }

const CHROME = '/workspace/tools/chrome/chrome-linux64/chrome';
const DBG = 9611;
const BASE = 'https://hhauz-schedule.vercel.app';
const PIN = HH_PIN;
const OUT = '/workspace/shots/v40.55-live';
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const env = Object.assign({}, process.env, {
  LD_LIBRARY_PATH: (process.env.LD_LIBRARY_PATH || '') +
    ':/workspace/tools/chrome/deps/usr/lib/x86_64-linux-gnu:/workspace/tools/libs2/usr/lib/x86_64-linux-gnu:/workspace/tools/chrome/deps/lib/x86_64-linux-gnu'
});
const chrome = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars',
  '--user-data-dir=/workspace/tmp/cdp-live52' + Date.now(), '--remote-debugging-port=' + DBG, '--window-size=1500,1000', 'about:blank'
], { env, stdio: ['ignore', 'ignore', 'ignore'] });
async function targets() {
  for (let i = 0; i < 160; i++) { try { const r = await fetch('http://127.0.0.1:' + DBG + '/json/list'); if (r.ok) return await r.json(); } catch (e) {} await sleep(250); }
  throw new Error('no devtools');
}
let id = 0;
const cdp = (ws, method, params) => new Promise((resolve, reject) => {
  const mid = ++id;
  const on = (ev) => { let m; try { m = JSON.parse(ev.data); } catch (e) { return; } if (m.id === mid) { ws.removeEventListener('message', on); m.error ? reject(new Error(method + ': ' + JSON.stringify(m.error))) : resolve(m.result); } };
  ws.addEventListener('message', on);
  ws.send(JSON.stringify({ id: mid, method, params: params || {} }));
});
const page = (await targets()).find((t) => t.type === 'page');
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
const problems = [];
ws.addEventListener('message', (ev) => {
  let m; try { m = JSON.parse(ev.data); } catch (e) { return; }
  if (m.method === 'Runtime.exceptionThrown') problems.push('EXCEPTION ' + String((m.params.exceptionDetails.exception && m.params.exceptionDetails.exception.description) || m.params.exceptionDetails.text).slice(0, 200));
});
await cdp(ws, 'Page.enable');
await cdp(ws, 'Runtime.enable');
const ev = async (x) => {
  const r = await cdp(ws, 'Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true });
  return r.exceptionDetails ? 'ERR ' + String((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text).slice(0, 160) : r.result.value;
};
const shot = async (name) => {
  const cap = await cdp(ws, 'Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
  fs.writeFileSync(OUT + '/' + name + '.png', Buffer.from(cap.data, 'base64'));
  console.log('  shot', name);
};
const results = [];
const ok = (n, c, x) => { results.push(!!c); console.log((c ? 'ok   ' : 'FAIL ') + n + (c ? '' : '  → ' + String(x).slice(0, 300))); };

await cdp(ws, 'Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
await cdp(ws, 'Page.navigate', { url: BASE + '/admin' });
await sleep(6000);
await ev(`(function(){ var i = document.querySelector('input[type="password"], #spPin'); if (i){ i.value = ${JSON.stringify(PIN)}; i.dispatchEvent(new Event('input', {bubbles:true})); } var b = document.querySelector('[data-act="sp-pin-ok"], #spGo, button[type="submit"]'); if (b) b.click(); return 'ok'; })()`);
await sleep(3500);

// 판·로그인
const ver = await ev("document.querySelector('script[src*=app-core]')?.getAttribute('src') || ''");
ok('라이브 판 40.55', /v=40\.55/.test(String(ver)), ver);
const ready = await ev("(function(){try{return JSON.stringify({sites:(state.sites||[]).length,pc:document.body.classList.contains('pc-admin'),dash:!!document.querySelector('.pcd-row3')})}catch(e){return String(e)}})()");
ok('PC 대시보드(3열 카드) 표시', /"dash":true/.test(String(ready)), ready);
await shot('01-pc-dashboard');

// 대시보드 구성 요소
const comp = await ev("JSON.stringify({hero:!!document.querySelector('.pcd-hero-t'),donut:!!document.querySelector('.pcd-ring-svg'),chart:!!document.querySelector('.pcd-chart svg'),kpi:!!document.querySelector('.pcd-kpi-list'),sites:!!document.querySelector('.pcd-sites'),week:!!document.querySelector('.pcd-week'),shorts:document.querySelectorAll('.pcd-short').length})");
ok('구성: 오늘의업무·도넛·차트·주요지표·현장·주간·바로가기9', /"donut":true.*"chart":true.*"kpi":true.*"shorts":9/.test(String(comp)), comp);
// 사이드바 밝은 크림
const side = await ev("(function(){var s=document.querySelector('.pcnav');if(!s)return 'none';var c=getComputedStyle(s).backgroundColor;var on=document.querySelector('.pcn-item.on');return JSON.stringify({bg:c,on:on?getComputedStyle(on).backgroundImage.slice(0,60):''})})()");
ok('사이드바 크림 + 활성 브라운', /250, 247, 242|248, 244, 238|250, 248, 243/.test(String(side)) && /gradient/.test(String(side)), side);
// 주간 일정 오늘 칸
const wk = await ev("(function(){var t=document.querySelector('.pcd-day.today .pcd-dh');var d=document.querySelector('.pcd-day.today');return JSON.stringify({dh:t?getComputedStyle(t).backgroundColor:'',day:d?getComputedStyle(d).backgroundColor:'',ev:document.querySelectorAll('.pcd-ev').length,more:document.querySelectorAll('.pcd-evmore').length})})()");
ok('주간 일정 오늘 칸 브라운 헤더 + 일정 카드', /rgb\(142, 112, 86\)/.test(String(wk)), wk);
// 주 버튼 브라운
const btn = await ev("(function(){var b=document.querySelector('.btn.primary');return b?getComputedStyle(b).backgroundColor:'none'})()");
ok('주 버튼 웜 브라운', /123, 93, 69/.test(String(btn)), btn);

// PC 화면들
for (const [tab, name, label] of [['sites', '02-pc-sites', '현장목록'], ['finish', '03-pc-finish', '마감재'], ['estimate', '04-pc-estimate', '견적서'], ['contacts', '05-pc-contacts', '거래처'], ['finance', '06-pc-finance', '손익']]) {
  await ev(`(function(){ try { state.tab='${tab}'; if('${tab}'==='finance'){var s=(state.sites||[])[0]; if(s) selectSite(s.id);} render(); window.scrollTo(0,0); } catch(e){} return 1; })()`);
  await sleep(1200);
  await shot(name);
}

// PC 창(모달) → ← 뒤로 버튼
await ev("(function(){try{state.tab='home';render();}catch(e){};return 1})()");
await sleep(700);
await ev("(function(){try{openSettings()}catch(e){}return 1})()");
await sleep(900);
const m1 = await ev("!!document.querySelector('.overlay:not([hidden])')");
const hasBack = await ev("!!document.querySelector('.overlay:not([hidden]) .pc-modal-back')");
await ev("(function(){var ov=document.querySelector('.overlay:not([hidden])');var b=ov&&ov.querySelector('.pc-modal-back');if(b)b.click();return 1})()");
await sleep(900);
const m2 = await ev("!!document.querySelector('.overlay:not([hidden])')");
ok('PC 창 열림 → ← 뒤로 로 닫힘', m1 && hasBack && !m2, JSON.stringify({ m1, hasBack, m2 }));
await shot('07-pc-after-back');

// 모바일
await cdp(ws, 'Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
await cdp(ws, 'Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
await ev("(function(){try{state.tab='home';render();}catch(e){};return 1})()");
await sleep(1500);
await shot('10-mobile-home');
const mhome = await ev("(function(){var b=getComputedStyle(document.body).backgroundColor;var plus=document.querySelector('.tbtn.mid .ti');return JSON.stringify({bg:b,plus:plus?getComputedStyle(plus).backgroundColor:'',tiles:document.querySelectorAll('.hm2-tile').length})})()");
ok('모바일 홈 크림 바탕 #F6F2EB', /246, 242, 235/.test(String(mhome)), mhome);

await ev("(function(){state.tab='schedule';state.subTab='tasks';render();window.scrollTo(0,0);return 1})()");
await sleep(1400);
await shot('11-mobile-tasks');
const pill = await ev("(function(){var out=[];document.querySelectorAll('.ptc-st,.pt-badge,.tsh-pill,.pt-chip').forEach(function(e){var t=(e.textContent||'').trim().slice(0,8);var bg=getComputedStyle(e).backgroundColor;if(bg!=='rgba(0, 0, 0, 0)')out.push(t+'='+bg)});return JSON.stringify(out.slice(0,10))})()");
ok('상태 배지 톤(진행 블루·완료 그린·지연 코랄)', /232, 240, 250/.test(String(pill)) && /233, 242, 230/.test(String(pill)), pill);

// 공정 팝업 → 아래로 당겨 닫기 (실제 터치)
const rowSel = await ev("(function(){var s=['.pt-row','.ptx-r','.pt-card','.pt-card2'];for(var i=0;i<s.length;i++){var e=document.querySelector(s[i]);if(e)return s[i]}return 'none'})()");
console.log('  rowSel', rowSel);
await ev(`(function(){var el=document.querySelector(${JSON.stringify(rowSel)});if(!el)return 'none';var t=el.querySelector('[data-act=\"edit\"]')||el;t.click();return 'ok'})()`);
await sleep(1200);
const opened1 = await ev("!!document.querySelector('.tsh:not([hidden]), #taskSheet')");
const box = await ev("(function(){var s=document.querySelector('.tsh:not([hidden]) .tsh-sheet')||document.querySelector('.overlay:not([hidden]) .sheet');if(!s)return 'none';var r=s.getBoundingClientRect();return JSON.stringify({x:r.left+r.width/2,y:r.top+14})})()");
if (box !== 'none' && box !== 'ERR') {
  const p = JSON.parse(box);
  const pt = (yy) => [{ x: p.x, y: yy, radiusX: 6, radiusY: 6, force: 1 }];
  await cdp(ws, 'Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt(p.y) });
  for (let i = 1; i <= 8; i++) { await cdp(ws, 'Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pt(p.y + (160 * i) / 8) }); await sleep(18); }
  await cdp(ws, 'Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await sleep(900);
}
const closed1 = await ev("!document.querySelector('.tsh:not([hidden])') && !document.querySelector('#taskSheet')");
ok('공정 팝업 아래로 당겨 닫힘', opened1 && closed1, JSON.stringify({ opened1, closed1, box }));
await shot('12-mobile-after-swipe');

// 하드웨어 뒤로가기 — 설정 창이면 앱을 나가지 않고 창만 닫힌다
await ev("(function(){try{openSettings()}catch(e){}return 1})()");
await sleep(900);
const s1 = await ev("!!document.querySelector('.overlay:not([hidden])')");
await ev('history.back()');
await sleep(1000);
const s2 = await ev("JSON.stringify({open:!!document.querySelector('.overlay:not([hidden])'),inApp:!!document.querySelector('.app')})");
ok('뒤로가기: 창만 닫히고 앱 유지', s1 && /"open":false/.test(String(s2)) && /"inApp":true/.test(String(s2)), s2);

console.log('\nexceptions:', problems.length ? problems.slice(0, 5) : 'none');
console.log('결과:', results.filter(Boolean).length + '/' + results.length);
await cdp(ws, 'Browser.close').catch(() => {});
chrome.kill();
process.exit(0);
