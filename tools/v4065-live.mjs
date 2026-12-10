// v40.65 — 라이브 검증: 관리자 PIN 4030 1회 로그인 후 사내관리 > 직원등록 목록과 수정 창을
//   1440x900 · 390x844 에서 열어 본다. 저장은 누르지 않는다(대표 실제 데이터 보호).
import { spawn } from 'node:child_process';
import fs from 'node:fs';

const CHROME = '/workspace/tools/chrome/chrome-linux64/chrome';
const DBG = 9581;
const BASE = 'https://hhauz-schedule.vercel.app';
const OUT = '/workspace/shots/v40.65-live';
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const env = Object.assign({}, process.env, { LD_LIBRARY_PATH: (process.env.LD_LIBRARY_PATH || '') + ':/workspace/tools/chrome/deps/usr/lib/x86_64-linux-gnu:/workspace/tools/libs2/usr/lib/x86_64-linux-gnu:/workspace/tools/chrome/deps/lib/x86_64-linux-gnu' });
const ch = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--window-size=1500,1000', '--user-data-dir=/tmp/v4065live' + Date.now(), '--remote-debugging-port=' + DBG, 'about:blank'], { env, stdio: 'ignore' });
let t;
for (let i = 0; i < 120; i++) { try { const r = await fetch('http://127.0.0.1:' + DBG + '/json/list'); if (r.ok) { t = await r.json(); break; } } catch (e) {} await sleep(200); }
const ws = new WebSocket(t.find((x) => x.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let id = 0;
const cdp = (m, p) => new Promise((res, rej) => { const mid = ++id; const on = (e) => { let j; try { j = JSON.parse(e.data); } catch (_) { return; } if (j.id === mid) { ws.removeEventListener('message', on); j.error ? rej(j.error) : res(j.result); } }; ws.addEventListener('message', on); ws.send(JSON.stringify({ id: mid, method: m, params: p || {} })); });
await cdp('Page.enable'); await cdp('Runtime.enable');
const ev = async (x) => { const r = await cdp('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); return r.exceptionDetails ? { err: String((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text).slice(0, 300) } : r.result.value; };
const shot = async (n) => { const c = await cdp('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(OUT + '/' + n + '.png', Buffer.from(c.data, 'base64')); console.log('shot', n); };

async function openAdmin(w, h, mobile) {
  await cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: mobile ? 2 : 1, mobile: !!mobile });
  await cdp('Page.navigate', { url: BASE + '/admin' });
  await sleep(4500);
  const mode = await ev("(function(){return JSON.stringify({pw:!!document.querySelector('#spPin, input[type=password]'), tab:state.tab, loaded:state.loaded, canEdit:state.canEdit})})()");
  console.log('state', w, mode);
  if (String(mode).indexOf('"pw":true') >= 0) {
    console.log('pin:', await ev("(function(){var i=document.querySelector('#spPin, input[type=password]'); i.value='4030'; i.dispatchEvent(new Event('input',{bubbles:true})); var b=document.querySelector('[data-act=sp-pin-ok], #spGo, button[type=submit]'); b.click(); return 'clicked'})()"));
    await sleep(3000);
  }
  console.log('after', await ev("(function(){return JSON.stringify({loaded:state.loaded, canEdit:state.canEdit, members:(state.teamMembers||[]).length})})()"));
}

/* 사내관리 > 직원등록 열기 — 화면의 실제 버튼을 누른다. */
async function openMembers() {
  const r = await ev("(function(){state.tab='team'; if(state.teamView!=='month'&&state.teamView!=='list')state.teamView='month'; render(); window.scrollTo(0,0); var b=document.querySelector('[data-act=team-members-open]'); if(b){b.click(); return 'clicked'} teamOpenMembers(); return 'js'})()");
  await sleep(900);
  return r;
}

console.log('ver:', await (await fetch(BASE + '/sw.js')).text().then((s) => (s.match(/ohu-schedule-v[\d.]+/) || [])[0]));

await openAdmin(1440, 900, false);
await shot('01-pc-after-login-1440');
console.log('open1440:', await openMembers());
await shot('02-pc-members-1440');
console.log('rows1440:', await ev("(function(){return JSON.stringify([].slice.call(document.querySelectorAll('.tm-mrow')).map(function(r){return r.innerText.replace(/\\n/g,' | ')}))})()"));
const hasEdit = await ev("(function(){var b=document.querySelector('[data-act=team-member-edit]'); if(!b) return 0; b.click(); return 1})()");
await sleep(600);
await shot('03-pc-edit-1440');
console.log('editOpen1440:', hasEdit, await ev("(function(){return JSON.stringify({name:!!document.querySelector('[data-field=eName]'),role:!!document.querySelector('[data-field=eRole]'),phone:!!document.querySelector('[data-field=ePhone]'),prefill:(document.querySelector('[data-field=eName]')||{}).value,acts:(document.querySelector('.tm-medit-acts')?1:0)})})()"));
if (hasEdit) await ev("(function(){document.querySelector('[data-act=team-member-edit-cancel]').click();return 1})()");
await sleep(400);
console.log('cancelled:', await ev("(function(){return JSON.stringify({edit:document.querySelectorAll('[data-field=eName]').length,rows:document.querySelectorAll('.tm-mrow').length})})()"));

await openAdmin(390, 844, true);
await shot('04-phone-team-390');
console.log('open390:', await openMembers());
await shot('05-phone-members-390');
console.log('rows390:', await ev("(function(){return JSON.stringify([].slice.call(document.querySelectorAll('.tm-mrow')).map(function(r){return r.innerText.replace(/\\n/g,' | ')}))})()"));
const hasEdit390 = await ev("(function(){var b=document.querySelector('[data-act=team-member-edit]'); if(!b) return 0; b.click(); return 1})()");
await sleep(600);
await shot('06-phone-edit-390');
console.log('edit390:', hasEdit390, await ev("(function(){var s=document.querySelector('.tm-sheet');var a=document.querySelector('.tm-medit-acts');return JSON.stringify({prefill:(document.querySelector('[data-field=eName]')||{}).value, sheetH:s?Math.round(s.getBoundingClientRect().height):0, actsBottom:a?Math.round(a.getBoundingClientRect().bottom):0, vh:innerHeight, overflowX:document.documentElement.scrollWidth>innerWidth})})()"));
if (hasEdit390) await ev("(function(){document.querySelector('[data-act=team-member-edit-cancel]').click();return 1})()");
await sleep(400);
await shot('07-phone-members-after-cancel-390');

console.log('final:', await ev("(function(){return JSON.stringify({members:(state.teamMembers||[]).map(function(m){return m.name+'/'+(m.role||'')}),editOpen:document.querySelectorAll('[data-field=eName]').length})})()"));
await cdp('Browser.close').catch(() => {});
ch.kill();
process.exit(0);
