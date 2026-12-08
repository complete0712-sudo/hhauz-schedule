// 디버그 — 자재 고르기 시트의 레이아웃 상자·스크롤 컨테이너를 그대로 찍는다.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { startApp } from '../tests/helpers/app-server.mjs';

const CHROME = '/workspace/tools/chrome/chrome-linux64/chrome';
const DBG = 9441;
fs.mkdirSync('/workspace/shots/v40.34', { recursive: true });
const env = Object.assign({}, process.env, {
  LD_LIBRARY_PATH: (process.env.LD_LIBRARY_PATH || '') +
    ':/workspace/tools/chrome/deps/usr/lib/x86_64-linux-gnu:/workspace/tools/libs2/usr/lib/x86_64-linux-gnu:/workspace/tools/chrome/deps/lib/x86_64-linux-gnu'
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const app = await startApp({ env: { EDIT_PIN: '7015' } });
const post = async (path, body, token) => {
  const r = await fetch(app.url + path, { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, token ? { Authorization: 'Bearer ' + token } : {}), body: JSON.stringify(body) });
  return r.json();
};
const login = await post('/api/schedule', { action: 'login', pin: '7015' });
const T = login.token;
await post('/api/schedule', { action: 'create-site', token: T, site: { name: '미사힐즈파크', start: '2026-12-08', end: '2027-02-15', address: '하남시 미사강변대로 100', unit: '108동 1201호', viewPin: '108동 1201호' } }, T);
const chrome = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars',
  '--user-data-dir=/tmp/cdp-dbg34', '--remote-debugging-port=' + DBG, '--window-size=390,900', 'about:blank'
], { env, stdio: ['ignore', 'ignore', 'inherit'] });
async function targets() {
  for (let i = 0; i < 120; i++) { try { const r = await fetch('http://127.0.0.1:' + DBG + '/json/list'); if (r.ok) return await r.json(); } catch (e) {} await sleep(250); }
  throw new Error('no devtools');
}
let id = 0;
function cdp(ws, method, params) {
  return new Promise((resolve, reject) => {
    const mid = ++id;
    const on = (ev) => { let m; try { m = JSON.parse(ev.data); } catch (e) { return; } if (m.id === mid) { ws.removeEventListener('message', on); m.error ? reject(new Error(method + ': ' + JSON.stringify(m.error))) : resolve(m.result); } };
    ws.addEventListener('message', on);
    ws.send(JSON.stringify({ id: mid, method, params: params || {} }));
  });
}
const page = (await targets()).find((t) => t.type === 'page');
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
const evalJs = async (expr) => {
  const r = await cdp(ws, 'Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) return { __err: (r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text };
  return r.result.value;
};
await cdp(ws, 'Page.enable');
await cdp(ws, 'Runtime.enable');
await cdp(ws, 'Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
await cdp(ws, 'Page.navigate', { url: app.url + '/admin' });
await sleep(3000);
await evalJs(`localStorage.setItem('hhauz:edit-token', ${JSON.stringify(T)}); 'ok'`);
await cdp(ws, 'Page.navigate', { url: app.url + '/admin' });
await sleep(6000);
await evalJs(`(function(){ var s=(state.sites||[])[0]; state.currentSiteId=s.id; try{ selectSite(s.id); }catch(e){} return 'ok'; })()`);
await sleep(1200);
await evalJs(`(async function(){ try{ await loadMaterials(); }catch(e){} return (matAll()||[]).length; })()`);
await evalJs(`(function(){ state.tab='materials'; render(); return 'ok'; })()`);
await sleep(1500);
const libBox = await evalJs(`(function(){
  var q = function(sel){ var e = document.querySelector(sel); if (!e) return null; var r = e.getBoundingClientRect(); return { top: Math.round(r.top), h: Math.round(r.height), bottom: Math.round(r.bottom) }; };
  return JSON.stringify({ view: q('#view'), page: q('#view .mat4.mp'), tabbar: q('.tabbar'), doc: document.documentElement.scrollHeight, inner: window.innerHeight });
})()`);
console.log('LIBBOX ' + libBox);
await evalJs(`(function(){ openMatPicker({ mode: 'slot', space: 'living', item: 'wallpaper' }); return 'ok'; })()`);
await sleep(1800);
await evalJs(`(function(){ try{ closeMatPicker(); }catch(e){} state.tab='schedule'; state.subTab='tasks'; render(); window.scrollTo(0,0); return 'ok'; })()`);
await sleep(1500);
const cap1 = await cdp(ws, 'Page.captureScreenshot', { format: 'png' });
fs.writeFileSync('/workspace/shots/v40.34/schedule-now.png', Buffer.from(cap1.data, 'base64'));
await evalJs(`(function(){ state.editingTask = (typeof loadTasks==='function' && currentSite()) ? (loadTasks(currentSite().id)[0]||{}).id : null; render(); window.scrollTo(0,0); return 'ok'; })()`);
await sleep(1200);
const cap2 = await cdp(ws, 'Page.captureScreenshot', { format: 'png' });
fs.writeFileSync('/workspace/shots/v40.34/task-edit-now.png', Buffer.from(cap2.data, 'base64'));
console.log('SHOTS done');
await evalJs(`(function(){ mpOpenFacet('brand'); return 'ok'; })()`);
await sleep(1200);
const facet = await evalJs(`(function(){
  var q = function(sel){ var e = document.querySelector(sel); if (!e) return null; var r = e.getBoundingClientRect(); var cs = getComputedStyle(e);
    return { sel: sel, top: Math.round(r.top), h: Math.round(r.height), disp: cs.display, ov: cs.overflowY, sh: e.scrollHeight, ch: e.clientHeight, flex: cs.flex }; };
  return JSON.stringify(['#matFilterOverlay','#matFilterOverlay .sheet','#matFilterBody','.mpf2','.mpf2-body','.mpf2-tabs','.mpf2-main','#mpf2grid','.mpf2-foot'].map(q).concat([{hidden: document.getElementById('matFilterOverlay').hidden, cards: document.querySelectorAll('.mpf2-card').length}]));
})()`);
console.log('FACET ' + facet);
await evalJs(`(function(){ try{ closeMatFilter(); }catch(e){} return 'ok'; })()`);
await sleep(600);
const out = await evalJs(`(function(){
  var pick = function(sel){
    var e = document.querySelector(sel);
    if (!e) return null;
    var r = e.getBoundingClientRect(), cs = getComputedStyle(e);
    return { sel: sel, top: Math.round(r.top), h: Math.round(r.height), left: Math.round(r.left), w: Math.round(r.width),
      disp: cs.display, pos: cs.position, ov: cs.overflowY, flex: cs.flex, sh: e.scrollHeight, ch: e.clientHeight };
  };
  var sels = ['#matOverlay', '#matOverlay .sheet', '.mat4.mp', '.mp-top', '.mp-spaces', '.mp-body', '.mp-rail', '.mp-main', '.mp-headrow', '.mp-headrow .mp-searchbar input', '.mp-scroll', '.mp-grid', '.mp-selbar'];
  var css = (function(){
    var cs = function(sel, prop){ var e = document.querySelector(sel); return e ? getComputedStyle(e)[prop] : null; };
    var sheets = Array.from(document.styleSheets).map(function(ss){ return (ss.href || 'inline') + (ss.cssRules ? ':' + ss.cssRules.length : ':blocked'); });
    return { inputFont: cs('.mp-headrow .mp-searchbar input', 'fontSize'), inputH: cs('.mp-headrow .mp-searchbar input', 'height'),
      railW: cs('.mp-rail', 'width'), spacesH: cs('.mp-spaces', 'height'), sheets: sheets };
    })();
  var dom = { headrow: document.querySelectorAll('.mp-headrow').length, searchbar: document.querySelectorAll('.mp-searchbar').length,
    searchInHead: document.querySelectorAll('.mp-headrow .mp-searchbar input').length, topHtml: (document.querySelector('.mp-top') ? document.querySelector('.mp-top').outerHTML.slice(0, 200) : ''),
    headHtml: (document.querySelector('.mp-headrow') ? document.querySelector('.mp-headrow').outerHTML.slice(0, 300) : '') };
  var matched = [];
  try {
    for (var si = 0; si < document.styleSheets.length; si++){
      var rs = document.styleSheets[si].cssRules;
      for (var ri = 0; ri < rs.length; ri++){
        var rule = rs[ri];
        var list = rule.cssRules ? rule.cssRules : [rule];
        for (var li = 0; li < list.length; li++){
          var r2 = list[li];
          if (!r2.selectorText) continue;
          try {
            if (document.querySelector('.mp-headrow .mp-searchbar input').matches(r2.selectorText)){
              var txt = r2.style && (r2.style.fontSize || '') + '|' + (r2.style.height || '') + '|' + (r2.style.padding || '');
              if (txt !== '||') matched.push((rule.media ? '@' + rule.conditionText + ' ' : '') + r2.selectorText + ' → ' + txt);
            }
          } catch(e){}
        }
      }
    }
  } catch(e){ matched.push('ERR ' + e.message); }
  var hasCss34 = false;
  try { for (var i = 0; i < document.styleSheets.length; i++){ var rs = document.styleSheets[i].cssRules; for (var j = 0; j < rs.length; j++){ if (rs[j].cssText && rs[j].cssText.indexOf('mp-headrow') >= 0){ hasCss34 = true; } } } } catch(e){}
  var arr = sels.map(pick);
  var overs = Array.from(document.querySelectorAll('#matSheetBody *')).filter(function(e){
    var r = e.getBoundingClientRect();
    var p = e.parentElement;
    var pox = p ? getComputedStyle(p).overflowX : '';
    return r.right > 391.5 && pox !== 'auto' && pox !== 'scroll';
  }).slice(0, 10).map(function(e){ var r=e.getBoundingClientRect(); return (String(e.className).slice(0,30)) + '@' + Math.round(r.left) + '~' + Math.round(r.right); });
  return JSON.stringify({ boxes: arr, overs: overs, innerH: window.innerHeight, docH: document.documentElement.scrollHeight, css: css, hasCss34: hasCss34, dom: dom, matched: matched });
})()`);
console.log(JSON.stringify(JSON.parse(out), null, 1));
ws.close(); chrome.kill('SIGKILL');
process.exit(0);
