// v40.43 — 마감재(및 앱 전체) 팝업 잘림 · 바깥 클릭 닫힘 실측.
//   로컬 서버 + 실제 크롬(CDP)로 PC 1440×900 / 1280×800 / 모바일 390×844에서
//   팝업을 하나씩 열어 boundingBox 잘림·내부 스크롤·닫기 버튼 도달을 수치로 확인하고 스크린샷을 남긴다.
//   실행: /workspace/.tools/node-v22.14.0-linux-x64/bin/node tools/v4043-audit.mjs [1440x900] [out]
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { startApp } from '../tests/helpers/app-server.mjs';

const CHROME = '/workspace/tools/chrome/chrome-linux64/chrome';
const SIZE = String(process.argv[2] || '1440x900');
const [W, H] = SIZE.split('x').map(Number);
const OUT = process.argv[3] || ('/workspace/shots/v40.43-' + SIZE);
const DBG = 9481;
fs.mkdirSync(OUT, { recursive: true });
const env = Object.assign({}, process.env, {
  LD_LIBRARY_PATH: (process.env.LD_LIBRARY_PATH || '') +
    ':/workspace/tools/chrome/deps/usr/lib/x86_64-linux-gnu:/workspace/tools/libs2/usr/lib/x86_64-linux-gnu:/workspace/tools/chrome/deps/lib/x86_64-linux-gnu'
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const app = await startApp({ env: { EDIT_PIN: '7015' } });
const post = async (path, body) => {
  const r = await fetch(app.url + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return r.json();
};
const login = await post('/api/schedule', { action: 'login', pin: '7015' });
const T = login.token;

const chrome = spawn(CHROME, [
  '--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars',
  '--user-data-dir=/tmp/cdp-v4043-' + DBG, '--remote-debugging-port=' + DBG, '--window-size=' + W + ',' + (H + 80), 'about:blank'
], { env, stdio: ['ignore', 'ignore', 'inherit'] });
async function targets() {
  for (let i = 0; i < 200; i++) {
    try { const r = await fetch('http://127.0.0.1:' + DBG + '/json/list'); if (r.ok) return await r.json(); } catch (e) {}
    await sleep(250);
  }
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
const problems = [];
ws.addEventListener('message', (ev) => {
  let m; try { m = JSON.parse(ev.data); } catch (e) { return; }
  if (m.method === 'Runtime.exceptionThrown') problems.push('EXCEPTION ' + String((m.params.exceptionDetails.exception && m.params.exceptionDetails.exception.description) || m.params.exceptionDetails.text).slice(0, 300));
  if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') problems.push('CONSOLE ' + m.params.args.map((a) => a.value || a.description || '').join(' ').slice(0, 300));
});
const evalJs = async (expr) => {
  const r = await cdp(ws, 'Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) return { __err: (r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text };
  return r.result.value;
};
const J = (v) => { try { return typeof v === 'string' ? JSON.parse(v) : v; } catch (e) { return v; } };
await cdp(ws, 'Page.enable');
await cdp(ws, 'Runtime.enable');
const mobile = W < 600;
await cdp(ws, 'Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: mobile ? 2 : 1, mobile });
const shot = async (name) => {
  const cap = await cdp(ws, 'Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(OUT + '/' + name + '.png', Buffer.from(cap.data, 'base64'));
};
const res = [];
const ok = (n, c, x) => { res.push({ n, c: !!c }); console.log((c ? 'ok   ' : 'FAIL ') + n + (c ? '' : (x == null ? '' : '  → ' + String(typeof x === 'string' ? x : JSON.stringify(x)).slice(0, 600)))); };

/* ---------- 실측 함수: 화면에 떠 있는 모든 창의 잘림 ---------- */
const AUDIT = `(function(){
  function RR(e){ var r=e.getBoundingClientRect(); return { t:+r.top.toFixed(1), b:+r.bottom.toFixed(1), l:+r.left.toFixed(1), r:+r.right.toFixed(1), w:Math.round(r.width), h:Math.round(r.height) }; }
  var vw = innerWidth, vh = innerHeight;
  var roots = Array.prototype.slice.call(document.querySelectorAll('.overlay, .pv-overlay, .sheetwrap, .tsh, .lightbox')).filter(function(e){
    if (e.hidden) return false;
    var cs = getComputedStyle(e);
    if (cs.display === 'none' || cs.visibility === 'hidden') return false;
    var r = e.getBoundingClientRect();
    return r.width > 4 && r.height > 4;
  });
  var out = [];
  roots.forEach(function(root){
    var card = root.querySelector('.sheet, .pv-modal, .all-sheet, .tsh-sheet, .pop-card, .lb-card, .dv-inner') || root.firstElementChild;
    if (!card) return;
    var cr = card.getBoundingClientRect();
    var cs = getComputedStyle(card);
    var oy = cs.overflowY, ox = cs.overflowX;
    var scrollable = (/auto|scroll/.test(oy)) && card.scrollHeight > card.clientHeight + 1;
    var clipY = card.scrollHeight > card.clientHeight + 1 && !/auto|scroll/.test(oy) && oy !== 'hidden';
    var hardClip = oy === 'hidden' && card.scrollHeight > card.clientHeight + 1;
    var shown = function(e){ if (!e) return false; var s = getComputedStyle(e); if (s.display === 'none' || s.visibility === 'hidden' || +s.opacity === 0) return false; var r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
    /* 머리(제목·닫기) 가 창 위쪽 밖으로 나갔는지 */
    var heads = Array.prototype.slice.call(card.querySelectorAll('h2, .pv-head, .all-head, .mpf2-head, .mp-top, .m4-top')).filter(shown);
    var head = heads[0] || null;
    var headR = head ? head.getBoundingClientRect() : null;
    /* 안쪽 스크롤 칸을 모두 끝까지 내린 뒤 주 행동 버튼이 창 안에 들어오는지 */
    var scrollers = [card].concat(Array.prototype.slice.call(card.querySelectorAll('*')).filter(function(e){ var s = getComputedStyle(e); return /auto|scroll/.test(s.overflowY) && e.scrollHeight > e.clientHeight + 2; }));
    var prevTops = scrollers.map(function(e){ return e.scrollTop; });
    scrollers.forEach(function(e){ e.scrollTop = e.scrollHeight; });
    var btns = Array.prototype.slice.call(card.querySelectorAll('.sheet-actions .btn, .fa-catact .btn, .m4-facts .btn, .ms-acts .btn, .fm-act .btn, button.primary, [data-act="mat-apply"], [data-act="fin-multi-apply"], .d-apply .btn, .pv-foot .btn')).filter(shown);
    var lastB = btns.length ? btns[btns.length - 1] : null;
    var lastR = lastB ? lastB.getBoundingClientRect() : null;
    scrollers.forEach(function(e, i){ e.scrollTop = prevTops[i]; });
    /* 가로 잘림 — 창 밖으로 넘어간 자식(스크롤로도 닿을 수 없는 것) */
    var inHScroll = function(e){
      var n = e.parentElement;
      while (n && n !== card.parentElement){
        var s = getComputedStyle(n);
        if (/auto|scroll/.test(s.overflowX) && n.scrollWidth > n.clientWidth + 2) return true;
        n = n.parentElement;
      }
      return false;
    };
    var offCanvas = function(e){
      var n = e;
      while (n && n !== card.parentElement){
        var s = getComputedStyle(n);
        if (s.transform !== 'none'){
          var nr = n.getBoundingClientRect();
          if (nr.left >= cr.right - 1 || nr.right <= cr.left + 1) return true;
        }
        n = n.parentElement;
      }
      return false;
    };
    var over = [];
    Array.prototype.slice.call(card.querySelectorAll('*')).forEach(function(e){
      if (!shown(e)) return;
      var s = getComputedStyle(e);
      if (s.position === 'fixed') return;
      if (inHScroll(e)) return;          /* 가로로 밀어 보는 줄은 잘린 것이 아니다 */
      if (offCanvas(e)) return;          /* 일부러 화면 밖에 둔 서랍은 잘린 것이 아니다 */
      var r = e.getBoundingClientRect();
      if (r.right > cr.right + 2 || r.left < cr.left - 2) over.push((e.className || e.tagName) + ':' + Math.round(r.left) + '~' + Math.round(r.right));
    });
    out.push({
      id: root.id || root.className,
      view: RR(card),
      vw: vw, vh: vh,
      fits: cr.top >= -1 && cr.bottom <= vh + 1 && cr.left >= -1 && cr.right <= vw + 1,
      topGap: +cr.top.toFixed(1), bottomGap: +(vh - cr.bottom).toFixed(1),
      overflow: oy + '/' + ox,
      scrollable: scrollable, clipY: clipY, hardClip: hardClip,
      need: Math.max(0, card.scrollHeight - card.clientHeight),
      headVisible: headR ? (headR.top >= cr.top - 1 && headR.bottom <= Math.min(cr.bottom, vh) + 1) : null,
      headTopGap: headR ? +(headR.top - cr.top).toFixed(1) : null,
      lastBtn: lastB ? (lastB.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 20) : '',
      lastBtnIn: lastR ? (lastR.top >= cr.top - 1 && lastR.bottom <= Math.min(cr.bottom, vh) + 1) : null,
      closeIn: (function(){ var b = Array.prototype.slice.call(card.querySelectorAll('.pc-modal-x, .addr-close, .pv-close, .hd-x, .spk-x, .nclose, .mpf2-x, .mat-close, [data-act$="-close"]')).filter(shown)[0]; if (!b) return null; var r = b.getBoundingClientRect(); return r.top >= cr.top - 1 && r.bottom <= Math.min(cr.bottom, vh) + 1 && r.left >= cr.left - 1 && r.right <= cr.right + 1; })(),
      over: over.slice(0, 6), overN: over.length
    });
  });
  return JSON.stringify({ vw: vw, vh: vh, pageW: document.documentElement.scrollWidth, roots: out });
})()`;

const audit = async (name) => {
  const raw = await evalJs(AUDIT);
  const a = J(raw);
  if (!a || a.__err) { ok(name + ' · 실측', false, raw); return null; }
  const bad = a.roots.filter((r) => !r.fits || r.clipY || r.hardClip || r.headVisible === false || r.lastBtnIn === false || r.overN > 0);
  ok(name + ' · 창 잘림 0', a.roots.length > 0 && bad.length === 0, bad.length ? bad : { roots: a.roots.length });
  ok(name + ' · 가로 넘침 없음', a.pageW <= a.vw + 1, a.pageW + ' > ' + a.vw);
  a.roots.forEach((r) => console.log('     [' + r.id + '] box=' + JSON.stringify(r.view) + ' fit=' + r.fits + ' top=' + r.topGap + ' bottom=' + r.bottomGap + ' ov=' + r.overflow + ' scroll=' + r.scrollable + ' need=' + r.need + ' head=' + r.headVisible + ' lastBtn=' + r.lastBtnIn + '(' + r.lastBtn + ') close=' + r.closeIn + ' over=' + r.overN + (r.overN ? ' ' + r.over.join(' ') : '')));
  return a;
};

const auditScreen = async (name) => {
  const raw = await evalJs(AUDIT);
  const a = J(raw);
  if (!a || a.__err) { ok(name + ' · 실측', false, raw); return null; }
  ok(name + ' · 화면 가로 넘침 없음', a.pageW <= a.vw + 1, a.pageW + ' > ' + a.vw);
  return a;
};

/* ---------- 시작 ---------- */
await cdp(ws, 'Page.navigate', { url: app.url + '/admin' });
await sleep(2500);
await evalJs(`localStorage.setItem('hhauz:edit-token', ${JSON.stringify(T)}); 'ok'`);
await cdp(ws, 'Page.navigate', { url: app.url + '/admin' });
await sleep(6500);
await evalJs(`(function(){ var s=(state.sites||[])[0]; if(!s) return ''; state.currentSiteId=s.id; try{ selectSite(s.id); }catch(e){} return s.id; })()`);
await sleep(1200);
await evalJs(`(async function(){ try{ await loadMaterials(); }catch(e){} return 'ok'; })()`);
await sleep(600);
await evalJs(`(function(){ state.tab='finish'; try{ closeMatPicker(); }catch(e){} render(); return 'ok'; })()`);
await sleep(1500);
await shot('00-finish-home');
const fin = await evalJs(`(function(){
  var p = proposalOf(currentSite()); var sp = spacesOf(p)[0]; var slots = slotsOf(p, sp);
  return JSON.stringify({ site: currentSite().name, space: sp.key, spaceKo: sp.ko, item: slots[0][0], itemKo: slots[0][1], slots: slots.length, spaces: spacesOf(p).length });
})()`);
const F = J(fin);
console.log('finish', JSON.stringify(F));

/* 1. 공간 추가 */
await evalJs(`(function(){ var b=document.querySelector('[data-act="space-add"]'); if(b) b.click(); return 'ok'; })()`);
await sleep(700); await audit('공간 추가'); await shot('01-space-add');
await evalJs(`(function(){ var b=document.querySelector('#spaceAddOverlay [data-act="space-add-close"]'); if(b) b.click(); return 'ok'; })()`);
await sleep(500);

/* 2. 항목 관리 */
await evalJs(`(function(){ var b=document.querySelector('[data-act="fin-admin"]'); if(b) b.click(); return 'ok'; })()`);
await sleep(700); await audit('항목 관리'); await shot('02-fin-admin');
await evalJs(`(function(){ var b=document.querySelector('#finAdmOverlay [data-act="fin-adm-close"]'); if(b) b.click(); return 'ok'; })()`);
await sleep(500);

/* 3. 자재 고르기 */
await evalJs(`(function(){ openMatPicker({ mode:'slot', space:${JSON.stringify(F.space)}, item:${JSON.stringify(F.item)} }); return 'ok'; })()`);
await sleep(1400); await audit('자재 고르기'); await shot('03-mat-picker');
await evalJs(`(function(){ var ov=document.getElementById('matOverlay'); var c=ov&&ov.querySelector('canvas'); return 'ok'; })()`);

/* 4. 자재 찾기(조건 창) */
await evalJs(`(function(){ try{ mpOpenFacet('cat'); }catch(e){ try{ openMatFilter('mat','cat'); }catch(e2){} } return 'ok'; })()`);
await sleep(900); await audit('자재 찾기 조건 창'); await shot('04-mat-facet');
await evalJs(`(function(){ try{ closeMatFilter(); }catch(e){} return 'ok'; })()`);
await sleep(400);

/* 5. 제품 상세 */
await evalJs(`(function(){ var arr=(matAll()||[]); var m=arr[0]; if(!m) return 'none'; openMatDetail(m.id,'mat'); return m.id; })()`);
await sleep(900); await audit('제품 상세'); await shot('05-mat-detail');
await evalJs(`(function(){ var b=document.querySelector('#matDetailOverlay [data-act="mat-detail-close"]'); if(b) b.click(); return 'ok'; })()`);
await sleep(500);
await evalJs(`(function(){ try{ closeMatPicker(); }catch(e){} return 'ok'; })()`);
await sleep(500);

/* 6. 고객 제안서 */
await evalJs(`(function(){ try{ state.tab='proposal'; render(); }catch(e){} return 'ok'; })()`);
await sleep(1800); await auditScreen('고객 제안서'); await shot('06-proposal');
await evalJs(`(function(){ var b=document.querySelector('[data-act="prop-print"]'); if(b) b.click(); return 'ok'; })()`);
await sleep(1800); await audit('인쇄 미리보기'); await shot('07-print-preview');
await evalJs(`(function(){ try{ closePrintPreview(); }catch(e){} return 'ok'; })()`);
await sleep(500);

/* 7. 자재 라이브러리(화면 전체) */
await evalJs(`(function(){ state.tab='finish'; render(); return 'ok'; })()`);
await sleep(800);
await evalJs(`(function(){ try{ openMatLibrary(); }catch(e){ try{ state.tab='materials'; render(); }catch(e2){} } return 'ok'; })()`);
await sleep(1400); await auditScreen('자재 라이브러리'); await shot('08-mat-library');
await evalJs(`(function(){ try{ closeMatPicker(); }catch(e){} try{ closeMatFilter(); }catch(e){} state.tab='finish'; render(); return 'ok'; })()`);
await sleep(600);

/* 7-b. 수기 추가 · 현장 선택 */
await evalJs(`(function(){ openManualForm(${JSON.stringify(F.space)},''); return 'ok'; })()`);
await sleep(800); await audit('수기 추가'); await shot('12-manual');
await evalJs(`(function(){ var b=document.querySelector('#manualOverlay [data-act="manual-close"]'); if(b) b.click(); return 'ok'; })()`);
await sleep(400);
await evalJs(`(function(){ var b=document.querySelector('[data-act="fx-site"]'); if(b) b.click(); return 'ok'; })()`);
await sleep(800); await audit('현장 선택'); await shot('13-site-pick');
await evalJs(`(function(){ var b=document.querySelector('#sitePickOverlay [data-act="site-pick-close"]'); if(b) b.click(); return 'ok'; })()`);
await sleep(400);

/* 7-c. 메뉴 → 다른 항목에도 넣기(전체적용) */
await evalJs(`(function(){ var b=document.querySelector('[data-act="fx-menu"]'); if(b) b.click(); return 'ok'; })()`);
await sleep(700); await audit('마감재 메뉴'); await shot('14-fx-menu');
await evalJs(`(function(){ var b=document.querySelector('[data-act="fx-menu"]'); if(b) b.click(); try{ closeAllSheet(); }catch(e){} return 'ok'; })()`);
await sleep(400);

/* 7-d. 자재 비교 */
await evalJs(`(function(){
  try{
    var arr=(matAll()||[]);
    state.matCompare = arr.slice(0,3).map(function(m){ return m.id; });
    if (typeof renderMatCompare === 'function') renderMatCompare();
    var ov=document.getElementById('matCompareOverlay'); if(ov) ov.hidden=false;
  }catch(e){}
  return 'ok';
})()`);
await sleep(900); await audit('자재 비교'); await shot('15-mat-compare');
await evalJs(`(function(){ var b=document.querySelector('#matCompareOverlay [data-act="mat-compare-close"]'); if(b) b.click(); return 'ok'; })()`);
await sleep(400);

/* 8. 현장 등록/수정 창 · 설정 · 전체 시트 */
await evalJs(`(function(){ var b=document.querySelector('[data-act="edit-site"]'); if(b) b.click(); return 'ok'; })()`);
await sleep(900); await audit('현장 수정 창'); await shot('09-site-edit');
await evalJs(`(function(){ var b=document.querySelector('#overlay [data-act="close-modal"]'); if(b) b.click(); return 'ok'; })()`);
await sleep(500);

await evalJs(`(function(){ try{ openAllSheet(); }catch(e){ var b=document.querySelector('[data-act="tabbar"]'); } return 'ok'; })()`);
await sleep(700); await audit('전체 시트'); await shot('10-all-sheet');
await evalJs(`(function(){ try{ closeAllSheet(); }catch(e){ var b=document.querySelector('#allSheet [data-act="all-close"]'); if(b) b.click(); } return 'ok'; })()`);
await sleep(400);

/* 9. 이름 입력(ask) */
await evalJs(`(function(){ openAsk({ title:'공간 이름', value:'테스트' }); return 'ok'; })()`);
await sleep(600); await audit('이름 입력 창'); await shot('11-ask');
await evalJs(`(function(){ try{ closeAsk(false); }catch(e){} return 'ok'; })()`);
await sleep(300);

console.log('problems', problems.slice(0, 12));
const fails = res.filter((r) => !r.c).length;
console.log('== ' + SIZE + ' : ' + (res.length - fails) + '/' + res.length + ' ok, fails ' + fails + ' → ' + OUT);
await app.close();
chrome.kill('SIGKILL');
process.exit(0);
