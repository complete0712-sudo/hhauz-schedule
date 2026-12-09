import { spawn } from 'node:child_process';
import fs from 'node:fs';
/* v40.49 — 관리자 비밀번호는 코드에 적지 않는다(공개 저장소). 실행할 때 HHAUZ_PIN 환경변수로 넣는다. */
const HH_PIN = process.env.HHAUZ_PIN || '';
if (!HH_PIN) { console.error('HHAUZ_PIN 환경변수가 필요합니다'); process.exit(1); }
const CHROME = '/workspace/tools/chrome/chrome-linux64/chrome';
const DBG = 9591, BASE = 'http://127.0.0.1:8808';
const OUT = '/workspace/shots/v40.48-dev';
fs.mkdirSync(OUT, { recursive: true });
const env = Object.assign({}, process.env, { LD_LIBRARY_PATH: (process.env.LD_LIBRARY_PATH || '') + ':/workspace/tools/chrome/deps/usr/lib/x86_64-linux-gnu:/workspace/tools/libs2/usr/lib/x86_64-linux-gnu:/workspace/tools/chrome/deps/lib/x86_64-linux-gnu' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ch = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--window-size=1500,1000', '--user-data-dir=/tmp/v48dev' + Date.now(), '--remote-debugging-port=' + DBG, 'about:blank'], { env, stdio: 'ignore' });
let t;
for (let i = 0; i < 150; i++) { try { const r = await fetch('http://127.0.0.1:' + DBG + '/json/list'); if (r.ok) { t = await r.json(); break; } } catch (e) {} await sleep(200); }
const ws = new WebSocket(t.find((x) => x.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let id = 0;
const cdp = (m, p) => new Promise((res, rej) => { const mid = ++id; const on = (e) => { let j; try { j = JSON.parse(e.data); } catch (_) { return; } if (j.id === mid) { ws.removeEventListener('message', on); j.error ? rej(j.error) : res(j.result); } }; ws.addEventListener('message', on); ws.send(JSON.stringify({ id: mid, method: m, params: p || {} })); });
await cdp('Page.enable'); await cdp('Runtime.enable');
const ev = async (x) => { const r = await cdp('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); return r.exceptionDetails ? { err: String((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text).slice(0, 400) } : r.result.value; };
const shot = async (n, full) => { const c = await cdp('Page.captureScreenshot', { format: 'png', captureBeyondViewport: !!full }); fs.writeFileSync(OUT + '/' + n + '.png', Buffer.from(c.data, 'base64')); console.log('shot', n); };
const log = (x) => console.log(typeof x === 'string' ? x : JSON.stringify(x));

async function loginIfNeeded() {
  const r = await ev("(function(){var i=document.querySelector('#spPin');if(!i) return 'already'; i.value="+JSON.stringify(HH_PIN)+"; i.dispatchEvent(new Event('input',{bubbles:true})); var b=document.querySelector('#spSubmit'); if(b) b.click(); return 'submitted'})()");
  log('login: ' + r);
  await sleep(4500);
}
await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
await cdp('Page.navigate', { url: BASE + '/admin' });
await sleep(5500);
await loginIfNeeded();
await ev("(function(){window.__errs=[];window.addEventListener('error',function(e){window.__errs.push(e.message+' @'+(e.filename||'').split('/').pop()+':'+e.lineno)});return 1})()");
log('state: ' + await ev("(function(){return JSON.stringify({canEdit:state.canEdit, lay:!!state.homeLayout, cats:document.querySelectorAll('.hm2-cats .hm2-cat').length})})()"));
await shot('01-mobile-home');
log('fit: ' + await ev("(function(){var h=document.querySelector('.hm2'); var tb=document.querySelector('.tabbar'); var cats=[].map.call(document.querySelectorAll('.hm2-cats .hm2-cat'),function(c){var r=c.getBoundingClientRect();return c.getAttribute('data-cat-id')+':'+Math.round(r.top)+'-'+Math.round(r.bottom)}); return JSON.stringify({docH:document.documentElement.scrollHeight, vh:innerHeight, hm2Bot:Math.round(h.getBoundingClientRect().bottom), tabTop:tb?Math.round(tb.getBoundingClientRect().top):null, cats:cats})})()"));
// 편집 시트 열기
await ev("(function(){var b=document.querySelector('.hm2-cedit'); b.click(); return 1})()");
await sleep(600);
await shot('02-cat-edit-sheet');
log('sheet: ' + await ev("(function(){var ov=document.getElementById('homeCatOverlay'); return JSON.stringify({open:ov&&!ov.hidden, h2:ov&&ov.querySelector('h2').textContent, icons:ov?ov.querySelectorAll('.hc-iconic').length:0, foot:ov?[].map.call(ov.querySelectorAll('.btn,button')).length:0})})()"));
// 이름 바꾸기
await ev("(function(){var i=document.getElementById('hcName'); i.focus(); i.value='공정·현장 일정'; i.dispatchEvent(new Event('input',{bubbles:true})); i.blur(); return 1})()");
await sleep(700);
log('rename: ' + await ev("(function(){var b=document.querySelector('.hm2-cats .hm2-cat .hm2-ct'); return JSON.stringify({home:b?b.textContent:'-', state:JSON.stringify(state.homeLayout).slice(0,200)})})()"));
await shot('03-after-rename');
// 아이콘 변경
await ev("(function(){var b=document.querySelectorAll('#homeCatOverlay .hc-iconic')[3]; b.click(); return 1})()");
await sleep(500);
await shot('04-after-icon');
// 순서 이동(아래로)
await ev("(function(){var b=document.querySelector('#homeCatOverlay [data-act=hc-move][data-dir=\"1\"]'); if(b) b.click(); return 1})()");
await sleep(600);
log('order: ' + await ev("(function(){return [].map.call(document.querySelectorAll('.hm2-cats .hm2-cat'),function(c){return c.getAttribute('data-cat-id')}).join(',')})()"));
// 숨기기
await ev("(function(){var b=document.querySelector('#homeCatOverlay .hc-hide'); b.click(); return 1})()");
await sleep(700);
log('hidden: ' + await ev("(function(){return [].map.call(document.querySelectorAll('.hm2-cats .hm2-cat'),function(c){return c.getAttribute('data-cat-id')}).join(',')+' | sheetRows:'+document.querySelectorAll('#homeCatOverlay .hc-row').length})()"));
await shot('05-after-hide');
// 목록으로
await ev("(function(){var b=document.querySelector('#homeCatOverlay [data-act=hc-list]'); if(b) b.click(); return 1})()");
await sleep(500);
await shot('06-manage-list');
// 카테고리 추가
await ev("(function(){var b=document.querySelector('#homeCatOverlay [data-act=hc-add]'); b.click(); return 1})()");
await sleep(800);
await shot('07-added');
log('added: ' + await ev("(function(){return JSON.stringify({cats:document.querySelectorAll('.hm2-cats .hm2-cat').length, last:[].slice.call(document.querySelectorAll('.hm2-cats .hm2-cat')).pop().innerText.replace(/\\n/g,' | ').slice(0,90), sheetH2:document.querySelector('#homeCatOverlay h2').textContent})})()"));
// 닫고 상태 저장 기다리기
await ev("(function(){document.querySelector('#homeCatOverlay [data-act=hc-close]').click(); return 1})()");
await sleep(1500);
log('saved: ' + fs.readFileSync('/tmp/v4048-layout.json', 'utf8').slice(0, 600));
await shot('08-home-saved');
// 새로고침 후 유지
await cdp('Page.navigate', { url: BASE + '/admin' });
await sleep(6000);
await loginIfNeeded();
log('after reload: ' + await ev("(function(){return JSON.stringify({lay:!!state.homeLayout, cats:[].map.call(document.querySelectorAll('.hm2-cats .hm2-cat'),function(c){return c.getAttribute('data-cat-id')+':'+c.querySelector('.hm2-ct').textContent})})})()"));
await shot('09-after-reload');
// 초기화
await ev("(function(){var b=document.querySelector('.hm2-cedit'); b.click(); return 1})()");
await sleep(500);
await ev("(function(){document.querySelector('#homeCatOverlay [data-act=hc-list]').click(); return 1})()");
await sleep(400);
await ev("(function(){document.querySelector('#homeCatOverlay [data-act=hc-reset]').click(); return 1})()");
await sleep(500);
log('confirm: ' + await ev("(function(){var el=document.getElementById('teamConfirmOverlay'); return el&&!el.hidden ? el.innerText.replace(/\\n/g,' | ') : 'none'})()"));
await ev("(function(){var y=document.querySelector('#teamConfirmOverlay .tm-cf-btn.yes'); if(y) y.click(); return 1})()");
await sleep(1200);
log('after reset: ' + await ev("(function(){return JSON.stringify({cats:[].map.call(document.querySelectorAll('.hm2-cats .hm2-cat'),function(c){return c.getAttribute('data-cat-id')+':'+c.querySelector('.hm2-ct').textContent}).join(' / '), lay:state.homeLayout})})()"));
await shot('10-after-reset');
// PC
await cdp('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
await sleep(1200);
await ev("(function(){window.scrollTo(0,0); render(); return 1})()");
await sleep(1500);
await shot('11-pc-home', true);
log('pc: ' + await ev("(function(){var c=document.querySelector('.pcd-cats'); return JSON.stringify({cats:c?c.querySelectorAll('.hm2-cat').length:0, tiles:c?c.querySelectorAll('.hm2-tile').length:0, edit:c?c.querySelectorAll('.hm2-cedit').length:0})})()"));
console.log('js errors: ' + await ev("(window.__errs||[]).join(' | ')"));
await cdp('Browser.close').catch(() => {}); ch.kill(); process.exit(0);
