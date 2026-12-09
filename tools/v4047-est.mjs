import { spawn } from 'node:child_process';
import fs from 'node:fs';

const CHROME = '/workspace/tools/chrome/chrome-linux64/chrome';
const DBG = 9583;
const BASE = 'http://127.0.0.1:8765';
const OUT = '/workspace/shots/v40.47-local';
fs.mkdirSync(OUT, { recursive: true });
const env = Object.assign({}, process.env, { LD_LIBRARY_PATH: (process.env.LD_LIBRARY_PATH || '') + ':/workspace/tools/chrome/deps/usr/lib/x86_64-linux-gnu:/workspace/tools/libs2/usr/lib/x86_64-linux-gnu:/workspace/tools/chrome/deps/lib/x86_64-linux-gnu' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ch = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--window-size=1500,1000', '--user-data-dir=/tmp/est47' + Date.now(), '--remote-debugging-port=' + DBG, 'about:blank'], { env, stdio: 'ignore' });
let t;
for (let i = 0; i < 120; i++) { try { const r = await fetch('http://127.0.0.1:' + DBG + '/json/list'); if (r.ok) { t = await r.json(); break; } } catch (e) {} await sleep(200); }
const ws = new WebSocket(t.find((x) => x.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let id = 0;
const cdp = (m, p) => new Promise((res, rej) => { const mid = ++id; const on = (e) => { let j; try { j = JSON.parse(e.data); } catch (_) { return; } if (j.id === mid) { ws.removeEventListener('message', on); j.error ? rej(j.error) : res(j.result); } }; ws.addEventListener('message', on); ws.send(JSON.stringify({ id: mid, method: m, params: p || {} })); });
await cdp('Page.enable'); await cdp('Runtime.enable');
const ev = async (x) => { const r = await cdp('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); return r.exceptionDetails ? { err: String((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text).slice(0, 300) } : r.result.value; };
const shot = async (n) => { const c = await cdp('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(OUT + '/' + n + '.png', Buffer.from(c.data, 'base64')); console.log('shot', n); };
const log = (x) => console.log(typeof x === 'string' ? x : JSON.stringify(x));

await cdp('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
await cdp('Page.navigate', { url: BASE + '/admin?login=1' });
await sleep(3500);
await ev("(function(){localStorage.setItem('hhauz:edit-token','test'); return document.title})()");
await cdp('Page.navigate', { url: BASE + '/admin?login=1' });
await sleep(4500);
console.log('errors so far: ' + await ev("(function(){return (window.__errs||[]).join(' | ')})()"));
await ev("(function(){window.__errs=[];window.addEventListener('error',function(e){window.__errs.push(e.message)});state.canEdit=true; state.tab='estimate'; render(); return 1})()");
await sleep(1500);
await shot('01-est-list-1440');
log('db: ' + await ev("(function(){var db=EST.db||{}; return JSON.stringify({version:db.version, items:(db.items||[]).length, trades:(db.trades||[]).length})})()"));
await ev("(function(){document.querySelector('[data-act=est-new]').click();return 1})()");
await sleep(1000);
await ev("(function(){EST.draft.pyeong='24평'; EST.draft.siteName='미사강변 센트럴자이 101동'; EST.tab='items'; render(); return 1})()");
await sleep(700);
await ev("(function(){document.querySelector('[data-act=est-filter]').click();return 1})()");
await sleep(400);
log('openall: ' + await ev("(function(){document.querySelector('[data-act=est-openall]').click();return 1})()"));
await sleep(800);
const names = ['행위허가·구조변경 신고 대행', '폐기물 반출 (2.5톤 트럭)', '비내력벽 철거 (행위허가 연계)', '분전반 교체 (12~24회로)', 'T5 간접조명 (커튼박스·우물천장)', '실링팬 설치 (목재 보강 포함)', '발코니 확장 단열 (열반사+아이소핑크)', '템바보드·우드슬랫 마감', 'ABS 도어 (욕실·방문)', '타일 줄눈 케라폭시 (욕실·현관)', '비데 일체형 양변기', '원슬라이딩 중문 (초슬림)', '싱크대 상하부장 필름 랩핑', '도배 바탕 퍼티·곰팡이 처리', '바닥 단열·소음 충전재', '드레스룸 시스템 행거', '피톤치드·새집증후군 시공', '강마루 기본 (한솔/스타/노바)', '강마루·원목마루 시공', '실크벽지 (신한/개나리/LX)', '타일기술자'];
for (const nm of names) {
  const r = await ev(`(function(){var it=EST.db.items.filter(function(x){return x.name==='${nm}'})[0]; if(!it) return 'nodb'; var row=document.querySelector('[data-est-item-row="'+it.id+'"]'); if(!row){var tr=document.querySelector('.est-trade[data-key="'+(it.trade)+'"]'); if(tr&&!tr.classList.contains('open')) tr.querySelector('.est-th').click(); return 'closed'} var b=row.querySelector('.est-ck'); b.click(); return 'ok '+it.id})()`);
  if (String(r) !== 'ok') console.log(nm + ' -> ' + JSON.stringify(r));
  await sleep(200);
}
await sleep(900);
await shot('02-est-editor-1440');
log('calc: ' + await ev("(function(){var c=estCalc(EST.draft);return JSON.stringify({count:c.count,supply:c.supply,total:c.total,cost:c.cost,margin:+c.margin.toFixed(2)})})()"));
log('hero: ' + await ev("(function(){var el=document.querySelector('.est-hero-r'); return el?el.innerText.replace(/\\n/g,' / '):'none'})()"));
log('badges: ' + await ev("(function(){var o={}; [].forEach.call(document.querySelectorAll('.est-row.on .est-mg'),function(e){o[e.className]=(o[e.className]||0)+1}); return JSON.stringify(o)})()"));
// ⋮ 상세 편집
log('menu: ' + await ev("(function(){var b=document.querySelector('.est-row.on .est-more'); if(!b) return 'none'; b.click(); var d=document.querySelector('.est-det'); return d?d.innerText.replace(/\\n/g,' / ').slice(0,120):'nodet'})()"));
await sleep(500); await shot('03-est-row-detail-1440');
log('step: ' + await ev("(function(){var l=EST.draft.items[0]; var b=document.querySelector('[data-act=est-step][data-step=\"1\"]'); b.click(); return l.qty})()"));
await sleep(400);
await ev("(function(){EST.menu=''; render(); return 1})()");
// 집계
await ev("(function(){EST.tab='sum'; render(); return 1})()");
await sleep(800); await shot('04-est-sum-1440');
// 15% 미만 표시
log('low test: ' + await ev(`(function(){EST.tab='items'; var l=EST.draft.items[0]; l.sale=Math.round(l.cost*1.11); render(); var b=document.querySelector('[data-est-mg="'+l.id+'"]'); var c=estCalc(EST.draft); return JSON.stringify({mg:+(((l.sale-l.cost)/l.sale)*100).toFixed(1), badge:b&&b.className, low:c.low})})()`));
await sleep(400);
log('warnbox: ' + await ev("(function(){EST.tab='sum'; render(); var w=document.querySelector('.est-sumtab .est-warnbox'); return w?w.innerText:'none'})()"));
await sleep(500); await shot('05-est-low-margin-1440');
await ev("(function(){var l=EST.draft.items[0]; var it=EST.db.items.filter(function(x){return x.id===l.id})[0]; l.sale=it.sale; render(); return 1})()");

// ---- 변경·추가견적
await ev("(function(){EST.tab='changes'; EST.chgTab='edit'; render(); return 1})()");
await sleep(900); await shot('06-est-changes-1440');
log('chg hero: ' + await ev("(function(){return document.querySelector('.est-hero-r').innerText.replace(/\\n/g,' / ')})()"));
log('chg tabs: ' + await ev("(function(){return [].map.call(document.querySelectorAll('.chg-sub'),function(b){return b.innerText}).join(' | ')})()"));
log('chips: ' + await ev("(function(){return [].map.call(document.querySelectorAll('.chg-chip'),function(b){return b.innerText.replace(/\\n/g,'')}).join(' | ')})()"));
// 품목 추가
log('add form: ' + await ev("(function(){document.querySelector('[data-act=est-ch-add]').click(); var f=document.querySelector('.chg-addform'); return !!f})()"));
await sleep(500);
log('fill: ' + await ev(`(function(){
  var set=function(k,v){var el=document.querySelector('[data-chadd="'+k+'"]'); if(!el)return; el.value=v; el.dispatchEvent(new Event('input',{bubbles:true})); el.dispatchEvent(new Event('change',{bubbles:true}))};
  set('name','주방 상판 변경'); set('spec','인조대리석 → 세라믹 상판'); set('unit','식'); set('qty','1'); set('sale','2000000'); set('kind','변경');
  document.querySelector('[data-act=est-ch-add-save]').click(); return EST.draft.changes.length;
})()`));
await sleep(700);
log('rows: ' + await ev("(function(){return [].map.call(document.querySelectorAll('.chg-row'),function(r){return r.innerText.replace(/\\n/g,' · ').slice(0,80)}).join(' || ')})()"));
// 기존견적 불러오기 → 변경/삭제
log('pick: ' + await ev("(function(){document.querySelector('[data-act=est-ch-pick]').click(); return document.querySelectorAll('.chg-prow').length})()"));
await sleep(500);
log('pick add: ' + await ev("(function(){var b=document.querySelector('.chg-prow button[data-kind=\"변경\"]'); if(!b) return 'none'; b.click(); return EST.draft.changes.length})()"));
await sleep(500);
await ev("(function(){if(EST.chgPick){document.querySelector('[data-act=est-ch-pick]').click()} return 1})()");
await sleep(400);
// 복사
log('copy: ' + await ev("(function(){document.querySelector('[data-act=est-ch-copy]').click(); return EST.draft.changes.length})()"));
await sleep(600);
log('sum2: ' + await ev("(function(){return document.querySelector('.chg-sum2').innerText.replace(/\\n/g,' / ')})()"));
await sleep(300); await shot('07-est-changes-filled-1440');
// 필터
log('filter 추가: ' + await ev("(function(){document.querySelector('[data-act=est-ch-filter][data-f=\"추가\"]').click(); return document.querySelectorAll('.chg-row').length})()"));
await sleep(400);
await ev("(function(){document.querySelector('[data-act=est-ch-filter][data-f=\"\"]').click(); return 1})()");
await sleep(300);
// 변경이력
await ev("(function(){document.querySelector('[data-act=est-ch-sub][data-sub=history]').click(); return 1})()");
await sleep(600); await shot('08-est-changes-history-1440');
log('history: ' + await ev("(function(){return document.querySelector('.chg-hist').innerText.replace(/\\n/g,' / ').slice(0,240)})()"));
// 비교
await ev("(function(){document.querySelector('[data-act=est-ch-sub][data-sub=compare]').click(); return 1})()");
await sleep(600); await shot('09-est-changes-compare-1440');
log('compare: ' + await ev("(function(){return document.querySelector('.chg-compare').innerText.replace(/\\n/g,' / ').slice(0,220)})()"));
// 확정
await ev("(function(){document.querySelector('[data-act=est-ch-sub][data-sub=edit]').click(); return 1})()");
await sleep(500);
log('confirm: ' + await ev("(function(){document.querySelector('[data-act=est-ch-confirm]').click(); var c=estCalc(EST.draft); return JSON.stringify({final:c.finalTotal, approved:(EST.draft.changes||[]).filter(function(x){return x.status==='승인'}).length})})()"));
await sleep(800); await shot('10-est-changes-confirmed-1440');
// 고객용에 반영
await ev("(function(){EST.tab='doc'; render(); return 1})()");
await sleep(1200); await shot('11-est-doc-1440');
log('doc: ' + await ev("(function(){var t=document.querySelector('.est-docview').innerText; return JSON.stringify({chars:t.length, hasFinal:/최종/.test(t), hasMargin:/이익률/.test(t)})})()"));
// 저장
log('save: ' + await ev("(function(){return estSave().then(function(){return JSON.stringify({saved:(state.estimates||[]).length, changes:(state.estimates[0]||{}).changes.length})})})()"));
await sleep(700);

// ---- 모바일
await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
await sleep(800);
await ev("(function(){EST.tab='items'; render(); window.scrollTo(0,0); return 1})()");
await sleep(800); await shot('12-est-items-390');
log('mobile row: ' + await ev("(function(){var r=document.querySelector('.est-row.on'); return r?JSON.stringify({h:r.offsetHeight, name:r.querySelector('.est-n b').getBoundingClientRect().width, cols:getComputedStyle(r).gridTemplateAreas}):'none'})()"));
await ev("(function(){EST.tab='changes'; EST.chgTab='edit'; render(); return 1})()");
await sleep(800); await shot('13-est-changes-390');
log('mobile chg: ' + await ev("(function(){var r=document.querySelector('.chg-row'); return r?JSON.stringify({h:r.offsetHeight, name:r.querySelector('.chg-n b').getBoundingClientRect().width}):'none'})()"));
await ev("(function(){EST.chgTab='compare'; render(); return 1})()");
await sleep(600); await shot('14-est-chg-compare-390');
await ev("(function(){EST.tab='sum'; render(); return 1})()");
await sleep(600); await shot('15-est-sum-390');
console.log('js errors: ' + await ev("(function(){return (window.__errs||[]).join(' | ')})()"));
await cdp('Browser.close').catch(() => {}); ch.kill(); process.exit(0);
