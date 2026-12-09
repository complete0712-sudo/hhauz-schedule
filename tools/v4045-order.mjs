import { spawn } from 'node:child_process';
import fs from 'node:fs';
/* v40.58 — 관리자 비밀번호는 코드에 적지 않는다(공개 저장소). 실행할 때 HHAUZ_PIN 환경변수로 넣는다. */
const HH_PIN = process.env.HHAUZ_PIN || '';
if (!HH_PIN) { console.error('HHAUZ_PIN 환경변수가 필요합니다'); process.exit(1); }
const CHROME = '/workspace/tools/chrome/chrome-linux64/chrome';
const DBG = 9557;
const BASE = process.argv[2] || 'http://127.0.0.1:8899';
const OUT = process.argv[3] || '/workspace/shots/v40.45-local';
fs.mkdirSync(OUT, { recursive: true });
const env = Object.assign({}, process.env, { LD_LIBRARY_PATH: (process.env.LD_LIBRARY_PATH || '') + ':/workspace/tools/chrome/deps/usr/lib/x86_64-linux-gnu:/workspace/tools/libs2/usr/lib/x86_64-linux-gnu:/workspace/tools/chrome/deps/lib/x86_64-linux-gnu' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ch = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--window-size=1500,1000', '--user-data-dir=/tmp/vs' + Date.now(), '--remote-debugging-port=' + DBG, 'about:blank'], { env, stdio: 'ignore' });
let t;
for (let i = 0; i < 120; i++) { try { const r = await fetch('http://127.0.0.1:' + DBG + '/json/list'); if (r.ok) { t = await r.json(); break; } } catch (e) {} await sleep(200); }
const ws = new WebSocket(t.find((x) => x.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let id = 0;
const cdp = (m, p) => new Promise((res, rej) => { const mid = ++id; const on = (e) => { let j; try { j = JSON.parse(e.data); } catch (_) { return; } if (j.id === mid) { ws.removeEventListener('message', on); j.error ? rej(j.error) : res(j.result); } }; ws.addEventListener('message', on); ws.send(JSON.stringify({ id: mid, method: m, params: p || {} })); });
await cdp('Page.enable'); await cdp('Runtime.enable');
const problems = [];
ws.addEventListener('message', (e) => { let j; try { j = JSON.parse(e.data); } catch (_) { return; } if (j.method === 'Runtime.exceptionThrown') problems.push(String((j.params.exceptionDetails.exception && j.params.exceptionDetails.exception.description) || j.params.exceptionDetails.text).slice(0, 200)); });
const ev = async (x) => { const r = await cdp('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); return r.exceptionDetails ? { err: String((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text).slice(0, 300) } : r.result.value; };
const shot = async (n) => { const c = await cdp('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(OUT + '/' + n + '.png', Buffer.from(c.data, 'base64')); console.log('shot', n); };
const ok = (n, c, x) => console.log((c ? 'ok   ' : 'FAIL ') + n + (c ? '' : ' → ' + JSON.stringify(x)));
await cdp('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
await cdp('Page.navigate', { url: BASE + '/admin' }); await sleep(5000);
await ev("(function(){var i=document.querySelector('input[type=password], #spPin');if(i){i.value="+JSON.stringify(HH_PIN)+";i.dispatchEvent(new Event('input',{bubbles:true}))}var b=document.querySelector('[data-act=sp-pin-ok], #spGo, button[type=submit]');if(b)b.click();return 1})()");
await sleep(2500);
const res = await ev(`(function(){
  var d=todayStr();
  state.teamEvents=[
    {id:'a',title:'오후 회의',label:'회의',start:d+'T13:00',end:d+'T14:00',allDay:false},
    {id:'b',title:'아침 미팅',label:'실측/미팅',start:d+'T08:30',end:d+'T09:00',allDay:false},
    {id:'c',title:'종일 연차',label:'연차/휴무',start:d,end:d,allDay:true},
    {id:'e',title:'점심 상담',label:'회의',start:d+'T12:00',end:d+'T13:00',allDay:false},
    {id:'f',title:'퇴근 전 정리',label:'기타',start:d+'T18:00',end:d+'T18:30',allDay:false},
    {id:'g',title:'오전 회의',label:'회의',start:d+'T09:00',end:d+'T11:00',allDay:false}
  ];
  state.tab='home'; render();
  var dash = pcTeamEventsOn(d).map(function(x){return x.time+' '+x.ev.title;});
  teamOpenDay(d);
  var sheet = [].slice.call(document.querySelectorAll('.tm-daysheet .tm-row')).map(function(b){return b.querySelector('b').innerText;});
  state.teamView='list'; state.tab='team'; render();
  var list = [].slice.call(document.querySelectorAll('.tm-list .tm-row')).map(function(b){return b.querySelector('b').innerText;});
  state.tab='home'; render();
  return JSON.stringify({dash:dash, sheet:sheet, list:list});
})()`);
console.log(res);
const r = typeof res === 'string' ? JSON.parse(res) : {};
const want = ['08:30 아침 미팅', '09:00 오전 회의', '12:00 점심 상담', '13:00 오후 회의', '18:00 퇴근 전 정리'];
ok('대시보드 시간순', JSON.stringify((r.dash || []).slice(1)) === JSON.stringify(want), r.dash);
ok('일자 상세 시간순(종일 먼저)', (r.sheet || [])[0] === '종일 연차' && JSON.stringify((r.sheet || []).slice(1)) === JSON.stringify(want.map(x => x.split(' ')[1])), r.sheet);
ok('리스트 시간순', (r.list || [])[0] === '종일 연차' && JSON.stringify((r.list || []).slice(1)) === JSON.stringify(want.map(x => x.split(' ')[1])), r.list);
await sleep(600); await shot('62-team-order-1440');
console.log('problems', problems.length ? problems : 'none');
await cdp('Browser.close').catch(() => {}); ch.kill(); process.exit(0);
