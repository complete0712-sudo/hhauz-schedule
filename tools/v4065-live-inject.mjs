// v40.65 — 라이브 화면 확인(로그인 불가 시): 라이브 페이지의 실제 CSS/JS로 직원등록 목록·수정 창을
//   그려 본다. 서버 데이터는 건드리지 않으며, 직원 이름은 화면 확인용 임시 값이다.
import { spawn } from 'node:child_process';
import fs from 'node:fs';

const CHROME = '/workspace/tools/chrome/chrome-linux64/chrome';
const DBG = 9591;
const BASE = 'https://hhauz-schedule.vercel.app';
const OUT = '/workspace/shots/v40.65-live';
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const env = Object.assign({}, process.env, { LD_LIBRARY_PATH: (process.env.LD_LIBRARY_PATH || '') + ':/workspace/tools/chrome/deps/usr/lib/x86_64-linux-gnu:/workspace/tools/libs2/usr/lib/x86_64-linux-gnu:/workspace/tools/chrome/deps/lib/x86_64-linux-gnu' });
const ch = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--window-size=1500,1000', '--user-data-dir=/tmp/v4065inj' + Date.now(), '--remote-debugging-port=' + DBG, 'about:blank'], { env, stdio: 'ignore' });
let t;
for (let i = 0; i < 120; i++) { try { const r = await fetch('http://127.0.0.1:' + DBG + '/json/list'); if (r.ok) { t = await r.json(); break; } } catch (e) {} await sleep(200); }
const ws = new WebSocket(t.find((x) => x.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let id = 0;
const cdp = (m, p) => new Promise((res, rej) => { const mid = ++id; const on = (e) => { let j; try { j = JSON.parse(e.data); } catch (_) { return; } if (j.id === mid) { ws.removeEventListener('message', on); j.error ? rej(j.error) : res(j.result); } }; ws.addEventListener('message', on); ws.send(JSON.stringify({ id: mid, method: m, params: p || {} })); });
await cdp('Page.enable'); await cdp('Runtime.enable');
const ev = async (x) => { const r = await cdp('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); return r.exceptionDetails ? { err: String((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text).slice(0, 300) } : r.result.value; };
const shot = async (n) => { const c = await cdp('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(OUT + '/' + n + '.png', Buffer.from(c.data, 'base64')); console.log('shot', n); };

console.log('ver:', await (await fetch(BASE + '/sw.js')).text().then((s) => (s.match(/ohu-schedule-v[\d.]+/) || [])[0]));
console.log('app-team has edit:', (await (await fetch(BASE + '/js/app-team.js?v=40.65')).text()).includes('team-member-edit'));

async function pass(w, h, mobile) {
  await cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: mobile ? 2 : 1, mobile: !!mobile });
  await cdp('Page.navigate', { url: BASE + '/admin' });
  await sleep(4000);
  await ev("(function(){var sp=document.getElementById('hhauzSplash'); if(sp) sp.style.display='none'; var lo=document.getElementById('loginOverlay'); if(lo) lo.style.display='none'; state.canEdit=true; state.loaded=true; state.tab='team'; state.teamView='month'; state.teamMembers=[{id:'tmem_demo1',name:'김현수',role:'현장실장',phone:'010-1234-5678'},{id:'tmem_demo2',name:'이정민',role:'사원',phone:'010-2222-3333'}]; render(); window.scrollTo(0,0); teamOpenMembers(); return 1})()");
  await sleep(900);
  await shot((mobile ? 'a-phone' : 'a-pc') + '-members-' + w);
  const on = await ev("(function(){var b=document.querySelector('[data-act=team-member-edit]'); if(!b) return 0; b.click(); return 1})()");
  await sleep(500);
  await shot((mobile ? 'b-phone' : 'b-pc') + '-edit-' + w);
  console.log(w, 'edit:', on, await ev("(function(){var s=document.querySelector('.tm-sheet');var a=document.querySelector('.tm-medit-acts');return JSON.stringify({prefill:(document.querySelector('[data-field=eName]')||{}).value,role:(document.querySelector('[data-field=eRole]')||{}).value,sheetH:s?Math.round(s.getBoundingClientRect().height):0,actsBottom:a?Math.round(a.getBoundingClientRect().bottom):0,vh:innerHeight,overflowX:document.documentElement.scrollWidth>innerWidth,btn:(document.querySelector('.tm-mrow-e')||{}).innerText})})()"));
  await ev("(function(){var c=document.querySelector('[data-act=team-member-edit-cancel]'); if(c)c.click(); return 1})()");
  await sleep(300);
  await shot((mobile ? 'c-phone' : 'c-pc') + '-after-cancel-' + w);
}
await pass(1440, 900, false);
await pass(390, 844, true);
await cdp('Browser.close').catch(() => {});
ch.kill();
process.exit(0);
