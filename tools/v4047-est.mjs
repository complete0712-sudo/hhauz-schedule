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
const ev = async (x) => { const r = await cdp('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); return r.exceptionDetails ? { err: String((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text).slice(0, 400) } : r.result.value; };
const shot = async (n) => { const c = await cdp('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(OUT + '/' + n + '.png', Buffer.from(c.data, 'base64')); console.log('shot', n); };
const log = (x) => console.log(typeof x === 'string' ? x : JSON.stringify(x));

await cdp('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
await cdp('Page.navigate', { url: BASE + '/admin?login=1' });
await sleep(3500);
log(await ev("(function(){localStorage.setItem('hhauz:edit-token','test'); return document.title})()"));
await cdp('Page.navigate', { url: BASE + '/admin?login=1' });
await sleep(4500);
log(await ev("(function(){return JSON.stringify({canEdit:state.canEdit, est:(state.estimates||[]).length})})()"));
await ev("(function(){state.canEdit=true; state.tab='estimate'; render(); return 1})()");
await sleep(1500);
await shot('01-est-list-1440');
log('db: ' + await ev("(function(){var db=EST.db||{}; return JSON.stringify({version:db.version, items:(db.items||[]).length, trades:(db.trades||[]).length})})()"));
log('margin scan: ' + await ev(`(function(){
  var db=EST.db||{}; var bad=[], inv=0, min=999, max=-999, sum=0;
  (db.items||[]).forEach(function(it){
    var m=(it.sale-it.cost)/it.sale*100;
    if(it.cost>it.sale) inv++;
    if(m<15||m>25) bad.push(it.id+':'+it.name+':'+m.toFixed(1));
    min=Math.min(min,m); max=Math.max(max,m); sum+=m;
  });
  return JSON.stringify({items:(db.items||[]).length, inversions:inv, outOfBand:bad.length, first:bad.slice(0,3), min:min.toFixed(2), max:max.toFixed(2), avg:(sum/(db.items||[]).length).toFixed(2)});
})()`));
// 새 견적서
log('new: ' + await ev("(function(){var b=document.querySelector('[data-act=est-new]'); if(!b) return 'no btn'; b.click(); return 1})()"));
await sleep(1000);
await ev("(function(){EST.draft.pyeong='24평'; EST.draft.siteName='미사강변 센트럴자이 101동'; EST.tab='items'; render(); return 1})()");
await sleep(700);
log('openall: ' + await ev("(function(){document.querySelector('[data-act=est-openall]').click();return 1})()"));
await sleep(1000);
const names = ['행위허가·구조변경 신고 대행', '폐기물 반출 (2.5톤 트럭)', '비내력벽 철거 (행위허가 연계)', '분전반 교체 (12~24회로)', 'T5 간접조명 (커튼박스·우물천장)', '실링팬 설치 (목재 보강 포함)', '발코니 확장 단열 (열반사+아이소핑크)', '템바보드·우드슬랫 마감', 'ABS 도어 (욕실·방문)', '타일 줄눈 케라폭시 (욕실·현관)', '비데 일체형 양변기', '원슬라이딩 중문 (초슬림)', '싱크대 상하부장 필름 랩핑', '도배 바탕 퍼티·곰팡이 처리', '바닥 단열·소음 완충재', '드레스룸 시스템 행거', '피톤치드·새집증후군 시공', '강마루 기본 (한솔/스타/노바)', '강마루·원목마루 시공', '실크벽지 (신한/개나리/LX)', '타일기술자'];
for (const nm of names) {
  log(nm + ' → ' + await ev(`(function(){var it=EST.db.items.filter(function(x){return x.name==='${nm}'})[0]; if(!it) return 'nodb'; var row=document.querySelector('[data-est-item-row="'+it.id+'"]'); if(!row) return 'norow'; var b=row.querySelector('.est-ck'); b.click(); return 'ok '+it.id})()`));
  await sleep(260);
}
await sleep(900);
await shot('02-est-editor-1440');
log('calc: ' + await ev("(function(){var c=estCalc(EST.draft);return JSON.stringify({count:c.count,supply:c.supply,vat:c.vat,total:c.total,cost:c.cost,margin:+c.margin.toFixed(2),flagged:c.flagged,low:c.low,negative:c.negative})})()"));
log('band: ' + await ev("(function(){var el=document.querySelector('.es-b[data-est-k=margin]'); return el?el.innerText.replace(/\\n/g,' / '):'none'})()"));
log('badges: ' + await ev("(function(){var o={}; [].forEach.call(document.querySelectorAll('.est-row.on .est-mg'),function(e){o[e.className]=o[e.className]?o[e.className]+1:1}); return JSON.stringify(o)})()"));
await ev("(function(){EST.tab='sum'; render(); return 1})()");
await sleep(900);
await shot('03-est-sum-1440');
log('sum: ' + await ev("(function(){return (document.querySelector('.est-sumtab')||{innerText:''}).innerText.replace(/\\n+/g,' | ').slice(0,420)})()"));
// 10% margin line -> 주의 배지 + 경고문
log('low test: ' + await ev(`(function(){
  var l=EST.draft.items[0]; l.sale=l.cost*1.11; render(); var c=estCalc(EST.draft);
  var badge=document.querySelector('[data-est-mg="'+l.id+'"]');
  var warn=document.querySelector('.est-sumtab .est-warnbox');
  return JSON.stringify({name:l.name, mg:+(((l.sale-l.cost)/l.sale)*100).toFixed(1), badgeClass:badge&&badge.className, warn:warn&&warn.innerText});
})()`));
await sleep(600);
await shot('04-est-low-margin-1440');
log('restore: ' + await ev("(function(){var l=EST.draft.items[0]; var it=EST.db.items.filter(function(x){return x.id===l.id})[0]; l.sale=it.sale; render(); return 1})()"));
await sleep(500);
// 고객용 문서는 이익률을 싣지 않는지
await ev("(function(){EST.tab='doc'; render(); return 1})()");
await sleep(1300);
await shot('05-est-doc-1440');
log('doc no margin: ' + await ev("(function(){var t=(document.querySelector('.est-docview')||{innerText:''}).innerText; return JSON.stringify({hasMargin:/이익률|직접원가|원가/.test(t), chars:t.length})})()"));
// 모바일
await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
await sleep(800);
await ev("(function(){EST.tab='items'; window.scrollTo(0,0); render(); return 1})()");
await sleep(900);
await shot('06-est-items-390');
await ev("(function(){EST.tab='sum'; render(); return 1})()");
await sleep(800);
await shot('07-est-sum-390');
log('mobile fit: ' + await ev("(function(){var ed=document.querySelector('.est-ed');var b=document.querySelector('.est-body');return JSON.stringify({vh:innerHeight, edH:ed&&ed.offsetHeight, bodyH:b&&b.offsetHeight, scroll:b&&b.scrollHeight})})()"));
await cdp('Browser.close').catch(() => {}); ch.kill(); process.exit(0);
