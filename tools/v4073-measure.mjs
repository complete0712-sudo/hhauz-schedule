// v40.73 측정 — 고객 제안서 화면이 폰 390×844 · PC 1440×900 한 화면에 다 들어오는지 잰다.
//   BASE 환경변수로 대상 주소를 바꾼다(기본: 라이브). 읽기 전용 — 저장·생성·렌더링 없음.
//   node --experimental-websocket tools/v4073-measure.mjs
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const CHROME = '/workspace/tools/chrome/chrome-linux64/chrome';
const BASE = process.env.BASE || 'https://hhauz-schedule.vercel.app';
const OUT = process.env.OUT || '/workspace/shots/v40.73-measure';
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const PLAN_DIR = fs.readdirSync('/workspace/handoffs').filter((d) => d.indexOf('v40-73') >= 0)[0];
const PLAN = fs.readFileSync(path.join('/workspace/handoffs', PLAN_DIR, 'plan.md'), 'utf8');
const PIN = process.env.PIN || (PLAN.match(/PIN `(\d{4,8})`/) || [])[1];
if (!PIN) { console.log('PIN 없음'); process.exit(1); }

const DBG = 9621 + Number(process.env.DBGADD || 0);
const env = Object.assign({}, process.env, { LD_LIBRARY_PATH: (process.env.LD_LIBRARY_PATH || '') + ':/workspace/tools/chrome/deps/usr/lib/x86_64-linux-gnu:/workspace/tools/libs2/usr/lib/x86_64-linux-gnu:/workspace/tools/chrome/deps/lib/x86_64-linux-gnu' });
const ch = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--window-size=1460,1000', '--user-data-dir=/tmp/v4073m' + Date.now(), '--remote-debugging-port=' + DBG, 'about:blank'], { env, stdio: 'ignore' });
let t = null;
for (let i = 0; i < 150; i++) { try { const r = await fetch('http://127.0.0.1:' + DBG + '/json/list'); if (r.ok) { t = await r.json(); break; } } catch (e) {} await sleep(200); }
const ws = new WebSocket(t.find((x) => x.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let id = 0;
const cdp = (m, p) => new Promise((res, rej) => { const mid = ++id; const on = (e) => { let j; try { j = JSON.parse(e.data); } catch (_) { return; } if (j.id === mid) { ws.removeEventListener('message', on); j.error ? rej(j.error) : res(j.result); } }; ws.addEventListener('message', on); ws.send(JSON.stringify({ id: mid, method: m, params: p || {} })); });
await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Log.enable');
const errs = [];
ws.addEventListener('message', (e) => {
  let j; try { j = JSON.parse(e.data); } catch (_) { return; }
  if (j.method === 'Runtime.exceptionThrown') errs.push('EXC ' + String((j.params.exceptionDetails.exception && j.params.exceptionDetails.exception.description) || j.params.exceptionDetails.text).slice(0, 240));
  if (j.method === 'Log.entryAdded' && j.params.entry.level === 'error') errs.push('ERR ' + String(j.params.entry.text).slice(0, 200));
});
const ev = async (x) => { const r = await cdp('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); return r.exceptionDetails ? { err: String((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text).slice(0, 300) } : r.result.value; };
const shot = async (n) => { const c = await cdp('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(OUT + '/' + n + '.png', Buffer.from(c.data, 'base64')); console.log('  shot', OUT + '/' + n + '.png'); };

/* 화면 안에서 잴 것 — 문서 스크롤 길이 · 구역별 위치/높이 · 마지막 구역(04)의 바닥이 탭바 위로 들어오는지 */
const MEASURE = `(function(){
  var q = function(s){ return document.querySelector(s); };
  var box = function(s){ var e = q(s); if(!e) return null; var r = e.getBoundingClientRect(); return {top:Math.round(r.top), h:Math.round(r.height)}; };
  var view = q('#view') || q('.view');
  var tb = q('.tabbar') || q('#tabbar') || q('nav.tabbar');
  var doc = document.scrollingElement || document.documentElement;
  var vis = function(s){ var b = box(s); return b ? b.top + b.h : null; };
  return JSON.stringify({
    scrollH: Math.round(doc.scrollHeight), clientH: Math.round(doc.clientHeight), winH: window.innerHeight,
    ver: (q('script[src*=app-core]')||{}).src,
    viewTop: view ? Math.round(view.getBoundingClientRect().top) : null,
    tabbar: tb ? box('.tabbar') : null,
    top: box('.ppp-top'), steps: box('.ppp-steps'),
    s1: box('.ppp > .ppp-sec:nth-of-type(1)'),
    detail: box('.ppp-detail-sec'), render: box('.ppp > .ppp-sec:nth-of-type(3)'),
    prev: box('.ppp-prev'), prevBottom: vis('.ppp-prev'),
    spacesCols: q('.ppp-spaces') ? getComputedStyle(q('.ppp-spaces')).gridTemplateColumns.split(' ').length : null,
    spacesH: box('.ppp-spaces'),
    matRows: document.querySelectorAll('.ppp-mat').length,
    detailH: box('.ppp-detail'),
    pairH: box('.ppp-pair'),
    photoH: box('.ppp-photo'),
    gaps: window.innerHeight - (vis('.ppp-prev') || 0),
    probe: (function(){
      var g = function(s, ps){ var e = q(s); if(!e) return null; var r = e.getBoundingClientRect(); var c = getComputedStyle(e); var o = {w:Math.round(r.width), h:Math.round(r.height), l:Math.round(r.left)}; (ps||[]).forEach(function(p){ o[p] = c[p]; }); return o; };
      return {
        view: g('#view', ['padding','paddingTop','paddingLeft']),
        ppp: g('.ppp', ['padding','gap']),
        sec: g('.ppp > .ppp-sec', ['padding','margin']),
        h: g('.ppp-h', ['margin','fontSize']),
        sub: g('.ppp-sub', ['display','fontSize','lineHeight']),
        sp: g('.ppp-sp', ['minHeight','padding','fontSize']),
        step: g('.ppp-step', ['padding','gap','fontSize']),
        dot: g('.ppp-dot', ['width','height']),
        mat: g('.ppp-mat', ['padding','height','gap']),
        cat: g('.ppp-cat', ['minHeight','padding']),
        pair: g('.ppp-pair', ['gap','height']),
        photo: g('.ppp-photo', ['aspectRatio','height']),
        rb: g('.ppp-rb', ['height','fontSize']),
        pbtn: g('.ppp-pbtn', ['height']),
        prevtx: g('.ppp-prev-tx', ['gap','fontSize']),
        head: g('#view > *:first-child', ['height','padding'])
      };
    })()
  });
})()`;

async function openAndMeasure(w, h, mobile, tag) {
  await cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: mobile ? 2 : 1, mobile: !!mobile });
  await cdp('Page.navigate', { url: BASE + '/admin' });
  await sleep(4200);
  console.log('login:', await ev("(function(){var i=document.querySelector('#spPin, input[type=password]'); if(!i) return 'no-pin'; i.value='" + PIN + "'; i.dispatchEvent(new Event('input',{bubbles:true})); var b=document.querySelector('[data-act=sp-pin-ok], #spGo, button[type=submit]'); if(!b) return 'no-btn'; b.click(); return 'ok';})()"));
  await sleep(5200);
  console.log('site:', await ev("(function(){var list=(state.sites||[]); var s=list.filter(function(x){return x.name&&x.name.indexOf('두산알파힘')>=0})[0]||list.filter(function(x){return x.proposal&&Object.keys(x.proposal.slots||{}).length})[0]; if(!s) return 'none'; state.currentId=s.id; state.tab='proposal'; state.ppSpace=''; render(); window.scrollTo(0,0); return JSON.stringify({name:s.name, spaces:pppSpaces(s).length});})()"));
  await sleep(2400);
  await ev('window.scrollTo(0,0); 1');
  await sleep(400);
  console.log(tag, await ev(MEASURE));
  await shot(tag + '-full');
  await shot(tag + '-viewport');
}

try {
  await openAndMeasure(390, 844, true, 'm');
  await openAndMeasure(1440, 900, false, 'pc');
  console.log('errors:', JSON.stringify(errs.slice(0, 10)));
} catch (e) {
  console.log('ERR', e && (e.message || e));
} finally {
  try { ws.close(); } catch (e) {}
  try { ch.kill('SIGKILL'); } catch (e) {}
  console.log('done');
}
