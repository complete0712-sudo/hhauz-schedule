// v40.65 — 로컬 검증: 가짜 Upstash 위에 앱을 띄우고(라이브 무접촉) 직원등록 수정 버튼을
//   1440x900 · 390x844 에서 누르고 저장해 본다. shots/v40.65-local/ 에 스크린샷을 남긴다.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { startApp } from '../tests/helpers/app-server.mjs';

const CHROME = '/workspace/tools/chrome/chrome-linux64/chrome';
const DBG = 9571;
const OUT = '/workspace/shots/v40.65-local';
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const app = await startApp({ env: { EDIT_PIN: '4030' } });
const env = Object.assign({}, process.env, { LD_LIBRARY_PATH: (process.env.LD_LIBRARY_PATH || '') + ':/workspace/tools/chrome/deps/usr/lib/x86_64-linux-gnu:/workspace/tools/libs2/usr/lib/x86_64-linux-gnu:/workspace/tools/chrome/deps/lib/x86_64-linux-gnu' });
const ch = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--window-size=1500,1000', '--user-data-dir=/tmp/v4065' + Date.now(), '--remote-debugging-port=' + DBG, 'about:blank'], { env, stdio: 'ignore' });
let t;
for (let i = 0; i < 120; i++) { try { const r = await fetch('http://127.0.0.1:' + DBG + '/json/list'); if (r.ok) { t = await r.json(); break; } } catch (e) {} await sleep(200); }
const ws = new WebSocket(t.find((x) => x.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let id = 0;
const cdp = (m, p) => new Promise((res, rej) => { const mid = ++id; const on = (e) => { let j; try { j = JSON.parse(e.data); } catch (_) { return; } if (j.id === mid) { ws.removeEventListener('message', on); j.error ? rej(j.error) : res(j.result); } }; ws.addEventListener('message', on); ws.send(JSON.stringify({ id: mid, method: m, params: p || {} })); });
await cdp('Page.enable'); await cdp('Runtime.enable');
const ev = async (x) => { const r = await cdp('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); return r.exceptionDetails ? { err: String((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text).slice(0, 300) } : r.result.value; };
const shot = async (n) => { const c = await cdp('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(OUT + '/' + n + '.png', Buffer.from(c.data, 'base64')); console.log('shot', n); };

async function openAdminAt(w, h, mobile) {
  await cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: mobile ? 2 : 1, mobile: !!mobile });
  await cdp('Page.navigate', { url: app.url + '/admin' });
  await sleep(3500);
  const pin = await ev("(function(){var i=document.querySelector('#spPin, input[type=password]'); if(!i) return 'no-pin-field'; i.value='4030'; i.dispatchEvent(new Event('input',{bubbles:true})); var b=document.querySelector('[data-act=sp-pin-ok], #spGo, button[type=submit]'); if(!b) return 'no-go'; b.click(); return 'clicked'})()");
  await sleep(2500);
  return pin;
}

/* 직원 두 명을 서버에 넣고 직원등록 창을 연다. */
async function seedAndOpen() {
  await ev("(async function(){var r=await apiPost({action:'save-team-member',member:{name:'김철수',role:'사원',phone:'010-1111-2222'}});applyServerState(r);var r2=await apiPost({action:'save-team-member',member:{name:'박영희',role:'현장실장'}});applyServerState(r2);var r3=await apiPost({action:'save-team-event',event:{title:'주간회의',label:'회의',start:'2026-12-11',end:'2026-12-11',members:['박영희']}});applyServerState(r3);state.tab='team';render();return (state.teamMembers||[]).length})()");
  await sleep(600);
  await ev("(function(){teamOpenMembers();return 1})()");
  await sleep(700);
}

console.log('pin:', await openAdminAt(390, 844, true));
console.log('members+open:', await ev("(function(){return 1})()"));
await seedAndOpen();
await shot('01-members-390');
console.log('rows:', await ev("(function(){return JSON.stringify([].slice.call(document.querySelectorAll('.tm-mrow')).map(function(r){return r.innerText.replace(/\\n/g,' | ')}))})()"));
console.log('editBtns:', await ev("(function(){return document.querySelectorAll('[data-act=team-member-edit]').length})()"));

/* 수정 누르기 → 그 줄이 입력칸으로 바뀐다. */
const editHit = await ev("(function(){var b=document.querySelector('[data-act=team-member-edit]'); if(!b) return 'none'; b.click(); return document.querySelectorAll('[data-field=eName]').length})()");
await sleep(500);
await shot('02-edit-open-390');
console.log('editHit:', editHit, 'prefill:', await ev("(function(){var n=document.querySelector('[data-field=eName]'),r=document.querySelector('[data-field=eRole]'),p=document.querySelector('[data-field=ePhone]'); return JSON.stringify({n:n&&n.value,r:r&&r.value,p:p&&p.value,sheetH:document.querySelector('.tm-sheet')&&document.querySelector('.tm-sheet').getBoundingClientRect().height})})()"));

/* 이름·직책·연락처를 고치고 저장. */
await ev("(function(){function set(k,v){var el=document.querySelector('[data-field='+k+']'); el.value=v; el.dispatchEvent(new Event('input',{bubbles:true}))} set('eName','박영숙'); set('eRole','현장실장'); set('ePhone','010-3333-4444'); return 1})()");
await shot('03-edit-typed-390');
await ev("(function(){document.querySelector('[data-act=team-member-save]').click(); return 1})()");
await sleep(1500);
await shot('04-after-save-390');
console.log('saved:', await ev("(function(){return JSON.stringify((state.teamMembers||[]).map(function(m){return m.name+'/'+m.role+'/'+m.phone}))})()"));
console.log('eventAfter:', await ev("(function(){var e=(state.teamEvents||[]).filter(function(x){return x.title==='주간회의'})[0];return JSON.stringify(e&&e.members)})()"));
console.log('rowsAfter:', await ev("(function(){return JSON.stringify([].slice.call(document.querySelectorAll('.tm-mrow')).map(function(r){return r.innerText.replace(/\\n/g,' | ')}))})()"));

/* 취소도 확인 — 수정 → 취소 → 원래 줄. */
await ev("(function(){document.querySelector('[data-act=team-member-edit]').click();return 1})()");
await sleep(300);
await shot('05-edit-again-390');
await ev("(function(){document.querySelector('[data-act=team-member-edit-cancel]').click();return 1})()");
await sleep(400);
console.log('afterCancel:', await ev("(function(){return JSON.stringify({edit:document.querySelectorAll('[data-field=eName]').length,rows:document.querySelectorAll('.tm-mrow').length})})()"));

/* PC 1440x900 */
console.log('pin1440:', await openAdminAt(1440, 900, false));
await seedAndOpen();
await shot('06-members-1440');
await ev("(function(){document.querySelector('[data-act=team-member-edit]').click();return 1})()");
await sleep(400);
await shot('07-edit-open-1440');
console.log('pc:', await ev("(function(){var s=document.querySelector('.tm-sheet').getBoundingClientRect();var a=document.querySelector('.tm-medit-acts').getBoundingClientRect();return JSON.stringify({sheet:[Math.round(s.width),Math.round(s.height)],actsBottom:Math.round(a.bottom),vh:innerHeight,overflowX:document.documentElement.scrollWidth>innerWidth})})()"));

/* 이름 중복은 막힌다 — 고친 줄을 다른 직원 이름으로. */
await ev("(function(){function set(k,v){var el=document.querySelector('[data-field='+k+']'); el.value=v; el.dispatchEvent(new Event('input',{bubbles:true}))} set('eName','김철수'); document.querySelector('[data-act=team-member-save]').click(); return 1})()");
await sleep(1200);
console.log('dup:', await ev("(function(){return JSON.stringify({toast:(document.querySelector('.toast')||{}).innerText||'',members:(state.teamMembers||[]).map(function(m){return m.name})})})()"));
await shot('08-dup-toast-1440');

/* 390 — 직원이 많은 날: 수정 칸을 열어도 시트가 스크롤되고 저장 버튼에 닿는지. */
console.log('pin390many:', await openAdminAt(390, 844, true));
await ev("(async function(){for (var i=1;i<=12;i++){var r=await apiPost({action:'save-team-member',member:{name:'테스트'+i,role:'사원'}});applyServerState(r)} state.tab='team'; render(); teamOpenMembers(); return (state.teamMembers||[]).length})()");
await sleep(900);
await ev("(function(){document.querySelector('[data-act=team-member-edit]').click();return 1})()");
await sleep(500);
await shot('09-many-edit-390');
console.log('manySheet:', await ev("(function(){var s=document.querySelector('.tm-sheet'),a=document.querySelector('.tm-medit-acts').getBoundingClientRect(),o=document.getElementById('teamSheetOverlay');return JSON.stringify({scrollH:s.scrollHeight,clientH:s.clientHeight,actsBottom:Math.round(a.bottom),vh:innerHeight,overlayScroll:!!(o&&o.scrollHeight>o.clientHeight)})})()"));
await ev("(function(){var s=document.querySelector('.tm-sheet'); s.scrollTop=s.scrollHeight; return 1})()");
await sleep(300);
await shot('10-many-edit-scrolled-390');

await cdp('Browser.close').catch(() => {});
ch.kill();
await app.close();
process.exit(0);
