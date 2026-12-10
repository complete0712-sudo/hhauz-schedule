// v40.60 — 전체일정 시안 검증: 라이브 앱에 새 달력 코드를 얹어 7가지 데이터 조건을 캡처한다.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = '/workspace/repo-hhauz';
const CHROME = '/workspace/tools/chrome/chrome-linux64/chrome';
const DBG = 9871;
const BASE = 'https://hhauz-schedule.vercel.app';
const PIN = process.env.HHAUZ_PIN || '701512';
const OUT = '/workspace/shots/v40.60-preview';
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const env = Object.assign({}, process.env, { LD_LIBRARY_PATH: (process.env.LD_LIBRARY_PATH || '') + ':/workspace/tools/chrome/deps/usr/lib/x86_64-linux-gnu:/workspace/tools/libs2/usr/lib/x86_64-linux-gnu:/workspace/tools/chrome/deps/lib/x86_64-linux-gnu' });
const ch = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--window-size=1500,1000', '--user-data-dir=/workspace/tmp/v4060' + Date.now(), '--remote-debugging-port=' + DBG, 'about:blank'], { env, stdio: 'ignore' });
let t;
for (let i = 0; i < 160; i++) { try { const r = await fetch('http://127.0.0.1:' + DBG + '/json/list'); if (r.ok) { t = await r.json(); break; } } catch (e) {} await sleep(250); }
const ws = new WebSocket(t.find((x) => x.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let id = 0;
const cdp = (m, p) => new Promise((res, rej) => { const mid = ++id; const on = (e) => { let j; try { j = JSON.parse(e.data); } catch (_) { return; } if (j.id === mid) { ws.removeEventListener('message', on); j.error ? rej(new Error(m + ': ' + JSON.stringify(j.error))) : res(j.result); } }; ws.addEventListener('message', on); ws.send(JSON.stringify({ id: mid, method: m, params: p || {} })); });
await cdp('Page.enable'); await cdp('Runtime.enable');
const ev = async (x) => { try { const r = await cdp('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); return r.exceptionDetails ? 'ERR ' + JSON.stringify(r.exceptionDetails).slice(0, 400) : r.result.value; } catch (e) { return 'NAV ' + e.message; } };
const shot = async (n, full) => { const c = await cdp('Page.captureScreenshot', Object.assign({ format: 'png' }, full ? { captureBeyondViewport: true } : {})); fs.writeFileSync(OUT + '/' + n + '.png', Buffer.from(c.data, 'base64')); console.log('shot', n); };

function fnSource(src, name) {
  const at = src.indexOf('function ' + name + '(');
  if (at < 0) throw new Error('no fn ' + name);
  let i = src.indexOf('{', at), depth = 0;
  for (; i < src.length; i++) { if (src[i] === '{') depth++; else if (src[i] === '}' && --depth === 0) break; }
  return src.slice(at, i + 1);
}
const photos = fs.readFileSync(path.join(ROOT, 'public/js/app-photos.js'), 'utf8');
const NAMES = ['cal60Status', 'cal60LaneCap', 'cal60Period', 'cal60Mark', 'calMonthHTML', 'cal60SumHTML', 'cal60DayRowHTML', 'renderAgendaView'];
const inject = '(function(){\n' + NAMES.map((n) => fnSource(photos, n)).join('\n')
  + '\n' + NAMES.map((n) => 'window.' + n + '=' + n + ';').join('') + '\nreturn "ok" })()';

async function boot(w, h, mobile) {
  await cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: mobile ? 2 : 1, mobile });
  if (mobile) await cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await cdp('Page.navigate', { url: BASE + '/admin' }); await sleep(4200);
  await ev(`(function(){var i=document.querySelector('input[type=password], #spPin');if(i){i.value=${JSON.stringify(PIN)};i.dispatchEvent(new Event('input',{bubbles:true}))}var b=document.querySelector('[data-act=sp-pin-ok], #spGo, button[type=submit]');if(b)b.click();return 1})()`);
  await sleep(3000);
  console.log('inject:', await ev(inject));
}

function iso(y, m, d) { return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`; }
function mkSite(i, name) { return { id: 's' + i, name, start: '2026-11-20', end: '2027-01-30', pyeong: '34평' }; }
function mkTask(id, name, s, e, done) { return { id, name, start: s, end: e, done: !!done, pct: done ? 100 : 40, workerName: '김반장' }; }

function scen() {
  const S = {};
  // ① 현장 1 / 공정 8
  S.one = {
    sites: [mkSite(1, '두산알프하임 101동')],
    tasks: {
      s1: [
        mkTask('t1', '철거', '2026-12-02', '2026-12-04', true),
        mkTask('t2', '설비', '2026-12-03', '2026-12-05', true),
        mkTask('t3', '전기', '2026-12-04', '2026-12-04', true),
        mkTask('t4', '타일', '2026-12-07', '2026-12-11'),
        mkTask('t5', '새 공정', '2026-12-08', '2026-12-09'),
        mkTask('t6', '도배', '2026-12-14', '2026-12-18'),
        mkTask('t7', '마루', '2026-12-16', '2026-12-19'),
        mkTask('t8', '입주청소', '2026-12-24', '2026-12-24')
      ]
    }
  };
  // ② 현장 6 / 공정 48+
  const sites = [], tasks = {};
  const names = ['두산알프하임', '미사리버뷰', '하남감일', '구리수택', '평택통복', '위례자이'];
  for (let i = 0; i < 6; i++) { sites.push(mkSite(i + 1, names[i])); tasks['s' + (i + 1)] = []; }
  const flow = ['철거', '설비·방수', '전기', '목공', '타일', '도배', '마루', '가구·중문', '입주청소'];
  let n = 0;
  for (let i = 0; i < 6; i++) {
    let day = 1 + (i % 3);
    for (let k = 0; k < 8; k++) {
      const len = k === 4 ? 8 : (k % 3) + 1;   // ④ 장기 공정(타일 8일)
      const s = `2026-12-${String(Math.min(day, 28)).padStart(2, '0')}`;
      const e = `2026-12-${String(Math.min(day + len - 1, 31)).padStart(2, '0')}`;
      tasks['s' + (i + 1)].push(mkTask('t' + (++n), flow[k], s, e, (i + k) % 4 === 0));
      day += 2;
      if (day > 26) day = 2;
    }
  }
  S.many = { sites, tasks };
  // ③ 하루 3~5개 겹침 + ⑤ 타현장 같은 날짜
  S.overlap = {
    sites: [mkSite(1, '두산알프하임'), mkSite(2, '미사리버뷰')],
    tasks: {
      s1: [
        mkTask('a1', '철거', '2026-12-08', '2026-12-12', true),
        mkTask('a2', '설비', '2026-12-09', '2026-12-11'),
        mkTask('a3', '전기', '2026-12-10', '2026-12-10'),
        mkTask('a4', '목공', '2026-12-10', '2026-12-14'),
        mkTask('a5', '타일', '2026-12-10', '2026-12-16')
      ],
      s2: [
        mkTask('b1', '철거', '2026-12-10', '2026-12-11'),
        mkTask('b2', '도배', '2026-12-10', '2026-12-15')
      ]
    }
  };
  return S;
}

const S = scen();
async function show(key, opts) {
  opts = opts || {};
  const data = S[key];
  const js = `(function(){
    state.sites = ${JSON.stringify(data.sites)};
    state.tasks = ${JSON.stringify(data.tasks)};
    state.siteFilter = 'all';
    state.tab = 'agenda'; state.calSite = 'all';
    state.calView = '${opts.view || 'month'}';
    state.calMonth = '${opts.month || '2026-12'}';
    state.calSel = '${opts.sel || '2026-12-10'}';
    state.canEdit = true;
    render();
    return 1;
  })()`;
  console.log(key, await ev(js));
  await sleep(1200);
}

await boot(390, 844, true);
await show('one'); await shot('m1-one-site-8');
await show('many');
await shot('m2-six-sites-48');
// 셀 안 +N 확인: 하루에 3~5개 겹치는 날
await show('overlap'); await shot('m3-overlap-5');
// 일정 없는 날짜 선택
await show('overlap', { sel: '2026-12-20' }); await shot('m4-empty-day');
// 월 변경
await show('many', { month: '2027-01', sel: '2027-01-05' }); await shot('m5-next-month');
// 주간 전환
await show('many', { view: 'week', sel: '2026-12-10' }); await shot('m6-week');
// 가로 스크롤 없음 검사
const scroll = await ev(`(function(){var d=document.documentElement;return JSON.stringify({sw:d.scrollWidth,cw:d.clientWidth})})()`);
console.log('mobile scroll', scroll);

await boot(1440, 1000, false);
await show('many'); await shot('pc1-six-sites-48');
await show('overlap'); await shot('pc2-overlap');
await show('many', { view: 'week' }); await shot('pc3-week');

await cdp('Browser.close').catch(() => {}); ch.kill(); process.exit(0);
