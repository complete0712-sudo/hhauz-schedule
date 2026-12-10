// v40.68 — 라이브 배포 확인(읽기만): 로그인 없이 /admin 을 열어 새 판(40.68) 자산이 내려오는지,
// 화면이 오류 없이 뜨는지 본다. 라이브 데이터에는 아무것도 쓰지 않는다(견적서 생성·저장 없음).
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire('/workspace/tmp/hhauz-mock/node_modules/');
const WebSocket = require('ws');
const CHROME = '/workspace/tools/chrome/chrome-headless-shell-linux64/chrome-headless-shell';
const DBG = 9598;
const BASE = 'https://hhauz-schedule.vercel.app';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const env = Object.assign({}, process.env, { LD_LIBRARY_PATH: (process.env.LD_LIBRARY_PATH || '') + ':/workspace/tools/chrome/deps/usr/lib/x86_64-linux-gnu:/workspace/tools/libs2/usr/lib/x86_64-linux-gnu:/workspace/tools/chrome/deps/lib/x86_64-linux-gnu' });
const ch = spawn(CHROME, ['--no-sandbox', '--disable-gpu', '--window-size=390,900', '--user-data-dir=/workspace/tmp/v4068live' + Date.now(), '--remote-debugging-port=' + DBG, 'about:blank'], { env, stdio: 'ignore' });
let t;
for (let i = 0; i < 120; i++) { try { const r = await fetch('http://127.0.0.1:' + DBG + '/json/list'); if (r.ok) { t = await r.json(); break; } } catch (e) {} await sleep(250); }
const ws = new WebSocket(t.find((x) => x.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let id = 0;
const cdp = (m, p) => new Promise((res, rej) => { const mid = ++id; const on = (e) => { let j; try { j = JSON.parse(e.data.toString()); } catch (_) { return; } if (j.id === mid) { ws.removeEventListener('message', on); j.error ? rej(new Error(JSON.stringify(j.error))) : res(j.result); } }; ws.addEventListener('message', on); ws.send(JSON.stringify({ id: mid, method: m, params: p || {} })); });
await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Log.enable');
const ev = async (x) => { const r = await cdp('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); return r.exceptionDetails ? { __err: String(r.exceptionDetails.text).slice(0, 300) } : r.result.value; };
const fails = [];
const ok = (n, c, i) => { console.log((c ? 'PASS ' : 'FAIL ') + n + (i === undefined ? '' : ' | ' + JSON.stringify(i))); if (!c) fails.push(n); };

await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
await cdp('Page.navigate', { url: BASE + '/admin' });
await sleep(6000);
const info = await ev(`(function(){
  var vs = [].map.call(document.querySelectorAll('script[src], link[href]'), function(e){ var s=e.getAttribute('src')||e.getAttribute('href')||''; var m=s.match(/\\?v=([0-9.]+)/); return m?m[1]:''; }).filter(Boolean);
  var uniq = vs.filter(function(v,i){ return vs.indexOf(v)===i; });
  return JSON.stringify({url:location.href, title:document.title, vers:uniq, sw:!!navigator.serviceWorker, hasPin:!!document.querySelector('#spPin, input[type=password]'), fn: typeof window.qaSetCount, css: (document.querySelector('link[href*="estimate.css"]')||{}).href||''});
})()`);
console.log('page', info);
const I = JSON.parse(info);
ok('라이브 자산이 모두 40.68 판', I.vers.length === 1 && I.vers[0] === '40.68', I.vers);
ok('화면이 정상으로 뜬다(제목·PIN 화면)', /오하우|O:HAU/.test(String(I.title)) && I.hasPin === true, { title: I.title, pin: I.hasPin });
/* 라이브는 배포할 때 압축(minify)되어 지역 변수 이름이 바뀐다 — 문자열·함수 이름으로 본다. */
const js = await ev("fetch('/js/app-estimate.js?v=40.68').then(function(r){return r.text()}).then(function(t){return JSON.stringify({set:/function qaSetCount\\(/.test(t), cnt:/data-qa-cnt/.test(t), cnts:/qa-cnts/.test(t), act:/est-cnt/.test(t), sync:/qaCountSync/.test(t), len:t.length})})");
console.log('js', js);
const J2 = JSON.parse(js);
ok('라이브 견적서 코드에 방·욕실 스텝퍼가 들어 있다', J2.set && J2.cnt && J2.cnts && J2.act && J2.sync, J2);
const css = await ev("fetch('/css/estimate.css?v=40.68').then(function(r){return r.text()}).then(function(t){return (t.match(/qa-cnt/g)||[]).length})");
ok('라이브 견적서 CSS 에 스텝퍼 모양이 들어 있다', Number(css) >= 5, css);
const swv = await ev("fetch('/sw.js').then(function(r){return r.text()}).then(function(t){return (t.match(/ohu-schedule-v([0-9.]+)/)||[])[1]})");
ok('라이브 서비스워커 캐시가 v40.68', swv === '40.68', swv);

console.log(fails.length ? 'RESULT FAIL ' + fails.length + ' : ' + fails.join(' / ') : 'RESULT PASS (live read-only)');
await cdp('Browser.close').catch(() => {});
ch.kill();
process.exit(fails.length ? 1 : 0);
