import { spawn } from 'node:child_process';
import fs from 'node:fs';

const CHROME = '/workspace/tools/chrome/chrome-linux64/chrome';
const DBG = 9581;
const BASE = 'http://127.0.0.1:8765';
const OUT = '/workspace/shots/v40.46-local';
fs.mkdirSync(OUT, { recursive: true });
const env = Object.assign({}, process.env, { LD_LIBRARY_PATH: (process.env.LD_LIBRARY_PATH || '') + ':/workspace/tools/chrome/deps/usr/lib/x86_64-linux-gnu:/workspace/tools/libs2/usr/lib/x86_64-linux-gnu:/workspace/tools/chrome/deps/lib/x86_64-linux-gnu' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ch = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--window-size=1500,1000', '--user-data-dir=/tmp/est' + Date.now(), '--remote-debugging-port=' + DBG, 'about:blank'], { env, stdio: 'ignore' });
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
await sleep(4000);
log(await ev("(function(){return JSON.stringify({canEdit:state.canEdit, sites:(state.sites||[]).length, est:(state.estimates||[]).length, tab:state.tab})})()"));
log(await ev("(function(){state.canEdit=true; state.tab='home'; render(); return 1})()"));
await sleep(800);
await shot('01-home-1440');
// 계약·정산 카테고리의 견적서 타일
log(await ev("(function(){var t=[].slice.call(document.querySelectorAll('.hm2-tile,.hm2-cat button')).filter(function(b){return (b.textContent||'').indexOf('견적서')>=0}).length; return 'est tiles: '+t})()"));
log(await ev("(function(){state.tab='estimate'; render(); return 1})()"));
await sleep(1200);
await shot('02-est-list-empty-1440');
log(await ev("(function(){return JSON.stringify({h:!!document.querySelector('.est-lhead'), empty:!!document.querySelector('.est-empty'), txt:(document.body.innerText||'').slice(0,120)})})()"));
// 새 견적서
log(await ev("(function(){var b=document.querySelector('[data-act=est-new]'); if(!b) return 'no btn'; b.click(); return 1})()"));
await sleep(900);
await shot('03-est-editor-1440');
log(await ev("(function(){return JSON.stringify({ed:!!document.querySelector('.est-ed'), trades:document.querySelectorAll('.est-trade').length, rows:document.querySelectorAll('.est-row').length, sum:(document.querySelector('.est-sum')||{}).innerText})})()"));
// 품목 체크 몇 개
log(await ev(`(function(){
  var pick=function(name){var r=[].slice.call(document.querySelectorAll('.est-row.off'));for(var i=0;i<r.length;i++){if(r[i].innerText.indexOf(name)>=0){var b=r[i].querySelector('.est-ck');if(b){b.click();return name+' ok'}}}return name+' miss'};
  state.estimates[0].pyeong='24평'; state.estimates[0].siteName='미사강변 센트럴자이 101동';
  return 'ready';
})()`));
// 평형 넣고 다시 열기(평 단위 기본수량 확인)
log(await ev("(function(){EST.draft.pyeong='24평'; EST.draft.siteName='미사강변 센트럴자이 101동'; render(); return 1})()"));
await sleep(500);
log(await ev("(function(){document.querySelector('[data-act=est-openall]').click();return 1})()"));
await sleep(900);
log(await ev("(function(){return JSON.stringify({rows:document.querySelectorAll('.est-row.off').length, tradesOpen:document.querySelectorAll('.est-trade.open').length})})()"));
for (const nm of ['강마루 기본 (한솔/스타/노바)','장판 2.2T (자재+시공)','기존 싱크대·상부장 철거','실크벽지 (신한/개나리/LX)','문틀 문짝 (일반/기성)','타일기술자','시스템 에어컨']){
  log(nm + ' → ' + await ev(`(function(){var it=EST.db.items.filter(function(x){return x.name==='${nm}'})[0]; if(!it) return 'nodb'; var row=document.querySelector('[data-est-item-row="'+it.id+'"]'); if(!row) return 'norow'; var b=row.querySelector('.est-ck'); b.click(); return 'ok'})()`));
  await sleep(500);
}
await sleep(900);
await shot('04-est-items-1440');
log(await ev("(function(){var c=estCalc(EST.draft);return JSON.stringify({count:c.count,supply:c.supply,vat:c.vat,total:c.total,cost:c.cost,margin:Math.round(c.margin*10)/10,trades:c.trades.length, qty:(EST.draft.items[0]||{}).qty})})()"));
// 검색
await ev("(function(){EST.tab='items'; render(); return 1})()");
await sleep(400);
log('search: ' + await ev("(function(){var q=document.querySelector('[data-est-q]'); q.value='도어락'; q.dispatchEvent(new Event('input',{bubbles:true})); return document.querySelectorAll('.est-hits .est-row').length})()"));
await sleep(500); await shot('04b-est-search-1440');
log('pick search: ' + await ev("(function(){var b=document.querySelector('.est-hits .est-row.off .est-ck'); if(!b) return 'none'; b.click(); return 'ok'})()"));
await sleep(600);
// 직접 추가
log('add form: ' + await ev("(function(){var q=document.querySelector('[data-est-q]'); q.value=''; q.dispatchEvent(new Event('input',{bubbles:true})); return 1})()"));
await sleep(500);
log('custom: ' + await ev("(function(){var s=document.querySelector('.est-trade[data-key=마루]'); if(!s.classList.contains('open')) s.querySelector('.est-th').click(); return s.classList.contains('open')?'open':'closed'})()"));
await sleep(600);
log('open add: ' + await ev("(function(){var b=document.querySelector('.est-trade[data-key=마루] .est-addbtn'); if(!b) return 'nobtn'; b.click(); return 'ok'})()"));
await sleep(500);
log('fill add: ' + await ev(`(function(){
 var set=function(k,v){var el=document.querySelector('[data-est-add="'+k+'"]'); if(el){el.value=v; el.dispatchEvent(new Event('input',{bubbles:true}))}};
 set('name','헤링본 특수 시공'); set('spec','와이드 190'); set('sale','135000'); set('cost','118000'); set('qty','18');
 var b=document.querySelector('[data-act=est-add-save]'); if(!b) return 'nobtn'; b.click(); return 'clicked';
})()`));
await sleep(800);
log('after add: ' + await ev("(function(){var c=estCalc(EST.draft); return JSON.stringify({items:c.count, custom:EST.draft.items.filter(function(l){return l.id.indexOf('el')===0}).length})})()"));
await shot('04c-est-custom-1440');

// 집계 탭
log(await ev("(function(){EST.tab='sum'; render(); return 1})()"));
await sleep(600); await shot('05-est-sum-1440');
// 변경·추가
log(await ev("(function(){EST.tab='changes'; render(); return 1})()"));
await sleep(500);
log(await ev("(function(){document.querySelector('[data-act=est-ch-add]').click(); return 1})()"));
await sleep(500);
log(await ev("(function(){var i=document.querySelector('[data-est-chf=content]'); if(i){i.value='주방 상판 교체'; i.dispatchEvent(new Event('input',{bubbles:true}))} var a=document.querySelector('[data-est-chf=amount]'); if(a){a.value='550000'; a.dispatchEvent(new Event('input',{bubbles:true}))} var s=document.querySelector('[data-est-chf=status]'); if(s){s.value='승인'; s.dispatchEvent(new Event('change',{bubbles:true}))} return 1})()"));
await sleep(600); await shot('06-est-changes-1440');
// 고객용
log(await ev("(function(){EST.tab='doc'; render(); return 1})()"));
await sleep(1200); await shot('07-est-doc-1440');
log(await ev("(function(){return JSON.stringify({pages:document.querySelectorAll('.est-docview .est-page').length, h:document.querySelector('.est-page')&&document.querySelector('.est-page').offsetHeight})})()"));
// 인쇄용 PDF (브라우저 인쇄와 같은 CSS)
await ev("(function(){var root=document.getElementById('estPrintRoot');root.innerHTML=estDocHTML(EST.draft).html;root.hidden=false;document.body.classList.add('est-printing');return 1})()");
await sleep(600);
const pdfr = await cdp('Page.printToPDF', { printBackground: true, paperWidth: 8.27, paperHeight: 11.69, marginTop: 0, marginBottom: 0, marginLeft: 0, marginRight: 0, preferCSSPageSize: true });
fs.writeFileSync(OUT + '/est-print.pdf', Buffer.from(pdfr.data, 'base64'));
await ev("(function(){document.body.classList.remove('est-printing');var r=document.getElementById('estPrintRoot');r.hidden=true;r.innerHTML='';return 1})()");
await ev("(function(){var b=document.getElementById('estBody'); if(b) b.scrollTop=b.scrollHeight; return 1})()");
await sleep(400); await shot('07b-est-doc-bottom-1440');

// 많은 품목 페이지 나눔 확인
log('bulk: ' + await ev(`(function(){
  var keys=Object.keys(EST.open); EST.open={}; (EST.db.trades||[]).forEach(function(t){EST.open[t.key]=true});
  var have={}; EST.draft.items.forEach(function(l){have[l.id]=1});
  var add=0;
  for(var i=0;i<EST.db.items.length && add<38;i++){var it=EST.db.items[i]; if(have[it.id])continue; EST.draft.items.push({id:it.id,trade:it.trade,mid:it.mid,name:it.name,spec:it.spec,unit:it.unit,qty:1,sale:it.sale,cost:it.cost,mat:it.mat,labor:it.labor,out:it.out,trans:it.trans,exp:it.exp,note:''}); add++}
  EST.tab='doc'; render(); var b=estDocPages(EST.draft); return JSON.stringify({items:EST.draft.items.length, pages:b.pages.length, per:b.pages.map(function(p){return p.length})});
})()`));
await sleep(1200); await shot('14-est-doc-bulk-1440');
const pdfr2 = await (async()=>{ await ev("(function(){var root=document.getElementById('estPrintRoot');root.innerHTML=estDocHTML(EST.draft).html;root.hidden=false;document.body.classList.add('est-printing');return 1})()"); await sleep(500); const p=await cdp('Page.printToPDF',{printBackground:true,paperWidth:8.27,paperHeight:11.69,marginTop:0,marginBottom:0,marginLeft:0,marginRight:0,preferCSSPageSize:true}); await ev("(function(){document.body.classList.remove('est-printing');var r=document.getElementById('estPrintRoot');r.hidden=true;r.innerHTML='';return 1})()"); return p; })();
fs.writeFileSync(OUT + '/est-print-bulk.pdf', Buffer.from(pdfr2.data, 'base64'));

// 저장 확인
log(await ev("(function(){return estSave().then(function(){return JSON.stringify({saved:(state.estimates||[]).length, items:(state.estimates[0]||{}).items.length, changes:(state.estimates[0]||{}).changes.length})})})()"));
await sleep(600);
// 목록
log('copy: ' + await ev("(function(){var id=state.estimates[0].id; estCopy(id); return 'ok'})()"));
await sleep(900);
log('count after copy: ' + await ev("(function(){return (state.estimates||[]).length})()"));
log(await ev("(function(){EST.view='list'; EST.draft=null; render(); window.scrollTo(0,0); return 1})()"));
await sleep(600); await shot('08-est-list-1440');

// ---- 모바일
await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
await sleep(700);
await ev("(function(){state.tab='home'; render(); return 1})()");
await sleep(800); await shot('15-home-390');
log('home tile click: ' + await ev("(function(){var b=[].slice.call(document.querySelectorAll('[data-tab=estimate]'))[0]; if(!b) return 'none'; b.click(); return state.tab})()"));
await sleep(900); await shot('16-est-from-home-390');
await ev("(function(){window.scrollTo(0,0);return 1})()");
await sleep(300); await shot('09-est-list-390');
log(await ev("(function(){EST.view='edit'; EST.id=state.estimates[0].id; estOpenEditor(state.estimates[0].id); return 1})()"));
await sleep(1400);
console.log('scroll check: ' + await ev("(function(){var b=document.getElementById('estBody'); var f=b&&b.querySelector('.est-row.on'); if(!b||!f) return 'none'; var br=f.getBoundingClientRect(), bb=b.getBoundingClientRect(); return JSON.stringify({scroll:Math.round(b.scrollTop), offset:Math.round(br.top-bb.top)})})()"));
await shot('10-est-items-390');
log(await ev("(function(){var ed=document.querySelector('.est-ed'), body=document.querySelector('.est-body'); return JSON.stringify({vh:innerHeight, edH:ed&&ed.offsetHeight, bodyH:body&&body.offsetHeight, scroll:body&&body.scrollHeight, tabsTop:(document.querySelector('.est-tabs')||{}).getBoundingClientRect?document.querySelector('.est-tabs').getBoundingClientRect().top:null})})()"));
log(await ev("(function(){EST.tab='sum'; render(); return 1})()"));
await sleep(700); await shot('11-est-sum-390');
log(await ev("(function(){EST.tab='changes'; render(); return 1})()"));
await sleep(600); await shot('12-est-changes-390');
log(await ev("(function(){EST.tab='doc'; render(); return 1})()"));
await sleep(1200); await shot('13-est-doc-390');
// 실제 PDF 저장(다운로드) 확인
await ev("(function(){EST.tab='doc'; render(); return 1})()");
await sleep(1000);
await cdp('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: '/workspace/shots/v40.46-local/dl' });
await ev("(function(){var b=document.querySelector('[data-act=est-pdf]'); if(b) b.click(); return 1})()");
await sleep(12000);
console.log('downloads: ' + JSON.stringify(fs.existsSync('/workspace/shots/v40.46-local/dl') ? fs.readdirSync('/workspace/shots/v40.46-local/dl') : []));
// PDF 생성(파일 저장 없이 pdf 객체 페이지만 확인)
log(await ev("(function(){return Promise.all([loadPdfScript('html2canvas'),loadPdfScript('jspdf')]).then(function(){return 'pdf libs ok'}).catch(function(e){return 'pdf libs fail '+e.message})})()"));

await cdp('Browser.close').catch(() => {}); ch.kill(); process.exit(0);
