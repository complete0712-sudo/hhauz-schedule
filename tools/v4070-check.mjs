// v40.70 로컬 검증 — 이미지 렌더링 메뉴 · 고객제안서 공간별 [메테리얼 적용하기] ·
// 공정표 주간/월간표 공정명 · 홈 카테고리 인라인 편집.
//
// 가짜 Redis(tests/helpers) 위에 실제 public/·api/ 를 띄우고 헤드리스 크롬으로 직접 누른다.
// 이미지 생성(OpenAI)은 이 저장소에 키가 없으므로 /api/samdo/* 만 가짜 응답으로 바꿔
// 우리 쪽 흐름(자재 자동 인식 → 작업 만들기 → 결과 → 제안서 이미지 적용 → 자재 변경 감지)을 본다.
// 적용(사진 저장)은 진짜 /api/photo 로 한다.
//
//   node tools/v4070-check.mjs
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { startApp } from '../tests/helpers/app-server.mjs';
import { WebSocket } from 'ws';

const CHROME = '/workspace/tools/chrome/chrome-linux64/chrome';
const OUT = '/workspace/shots/v40.70-live';
const DBG = 9621;
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const app = await startApp({ env: { EDIT_PIN: '7015', OPENAI_API_KEY: '', GEMINI_API_KEY: '' } });

async function api(method, path, token, body) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = 'Bearer ' + token;
  const res = await fetch(app.url + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  try { return JSON.parse(text); } catch (e) { return { raw: text }; }
}
const login = await api('POST', '/api/schedule', '', { action: 'login', pin: '7015' });
const token = login.token;
const made = await api('POST', '/api/schedule', token, { action: 'create-site', site: { name: 'v4070 검증 현장', pyeong: '34평', start: '2026-12-01', end: '2026-12-31' } });
const siteId = (made.sites || []).filter((s) => s.name === 'v4070 검증 현장')[0].id;

/* 공정 — 지연 1 · 진행중 1 · 완료 1 · 예정 3 (주간표·월간표 둘 다 확인) */
const tasks = [
  { id: 't1', name: '철거', start: '2026-12-01', end: '2026-12-03', done: true, doneAt: '2026-12-03T10:00:00+09:00' },
  { id: 't2', name: '설비·방수', start: '2026-12-04', end: '2026-12-08', done: false },
  { id: 't3', name: '도배·도장', start: '2026-12-09', end: '2026-12-10', done: false },
  { id: 't4', name: '목공·가구', start: '2026-12-12', end: '2026-12-18' },
  { id: 't5', name: '타일·욕실', start: '2026-12-19', end: '2026-12-23' },
  { id: 't6', name: '전기·조명', start: '2026-12-24', end: '2026-12-27' }
];
await api('POST', '/api/schedule', token, { action: 'save-tasks', siteId, tasks });

/* 제안서 — 거실 벽지·바닥·가구 필름, 주방 상판·필름. 사진은 브라우저에서 올린다. */
const slots = {
  'living.wallpaper': { brand: 'LX하우시스', name: '베니프 클래식', model: 'LXZ-1234', spec: '실크 · 18T', color: '메트 아이보리', category: 'wallpaper', categoryLabel: '벽지', status: 'fixed' },
  'living.flooring': { brand: '구정마루', name: '강마루 오크', model: 'GJ-9', spec: '9.5T', color: '내추럴 오크', category: 'flooring', categoryLabel: '마루', status: 'fixed' },
  'living.film': { brand: '한솔', name: '무광 화이트 필름', model: 'HS-3', spec: 'PET 0.5T', color: '크림 화이트', category: 'film', categoryLabel: '필름', status: 'fixed' },
  'kitchen.counter': { brand: 'LX하우시스', name: '칸스톤', model: 'CS-1', spec: '12T', color: '스노우 화이트', category: 'countertop', categoryLabel: '상판', status: 'fixed' }
};
const layout = {
  living: [{ k: 'wallpaper', label: '벽지', kind: 'palette' }, { k: 'flooring', label: '바닥', kind: 'palette' }, { k: 'film', label: '가구 필름', kind: 'palette' }],
  kitchen: [{ k: 'counter', label: '상판', kind: 'palette' }]
};
await api('POST', '/api/schedule', token, { action: 'save-proposal', siteId, proposal: { slots, layout } });

/* ---------- 헤드리스 크롬 ---------- */
const env = Object.assign({}, process.env, {
  LD_LIBRARY_PATH: (process.env.LD_LIBRARY_PATH || '') + ':/workspace/tools/chrome/deps/usr/lib/x86_64-linux-gnu:/workspace/tools/libs2/usr/lib/x86_64-linux-gnu:/workspace/tools/chrome/deps/lib/x86_64-linux-gnu'
});
const ch = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars',
  '--window-size=1500,1000', '--user-data-dir=/tmp/v4070' + Date.now(), '--remote-debugging-port=' + DBG, 'about:blank'],
{ env, stdio: 'ignore' });

let target = null;
for (let i = 0; i < 150; i++) {
  try { const r = await fetch('http://127.0.0.1:' + DBG + '/json/list'); if (r.ok) { const j = await r.json(); target = j.find((x) => x.type === 'page'); if (target) break; } } catch (e) {}
  await sleep(200);
}
if (!target) { console.log('NO CHROME'); process.exit(1); }
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let id = 0;
const cdp = (m, p) => new Promise((res, rej) => {
  const mid = ++id;
  const on = (e) => { let j; try { j = JSON.parse(e.data); } catch (_) { return; } if (j.id === mid) { ws.removeEventListener('message', on); j.error ? rej(j.error) : res(j.result); } };
  ws.addEventListener('message', on);
  ws.send(JSON.stringify({ id: mid, method: m, params: p || {} }));
});
await cdp('Page.enable'); await cdp('Runtime.enable');
const ev = async (x) => {
  const r = await cdp('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true });
  return r.exceptionDetails ? { err: String((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text).slice(0, 600) } : r.result.value;
};
const RUN = new Date().toISOString().slice(11, 19).replace(/:/g, '');
const shot = async (n) => { const c = await cdp('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false }); const f = OUT + '/' + n + '-' + RUN + '.png'; fs.writeFileSync(f, Buffer.from(c.data, 'base64')); console.log('  shot', f); return f; };
const fails = [];
const ok = (cond, label, extra) => { console.log((cond ? '  PASS ' : '  FAIL ') + label + (extra ? ' — ' + extra : '')); if (!cond) fails.push(label + (extra ? ' — ' + extra : '')); };

async function viewport(w, h, mobile) {
  await cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: mobile ? 2 : 1, mobile: !!mobile });
}
async function boot(w, h, mobile) {
  await viewport(w, h, mobile);
  await cdp('Page.navigate', { url: app.url + '/admin?edit=1' });
  await sleep(1500);
  await ev('try{localStorage.setItem("hhauz:edit-token",' + JSON.stringify(token) + ');localStorage.setItem("hhauz:admin-mode","1");}catch(e){}');
  await cdp('Page.reload', {});
  await sleep(4200);
  const st = await ev('(function(){try{return JSON.stringify({tab:state.tab,loaded:state.loaded,canEdit:state.canEdit,sites:(state.sites||[]).length})}catch(e){return "ERR "+e.message}})()');
  console.log('  boot', w + 'x' + h, st);
}

/* 공간 사진 만들기 + 올리기(진짜 /api/photo) */
async function makePhoto() {
  const out = await ev(`(async function(){
    try{
      var c=document.createElement('canvas'); c.width=900; c.height=675; var g=c.getContext('2d');
      g.fillStyle='#EDE6DA'; g.fillRect(0,0,900,675);
      g.fillStyle='#D8CCBC'; g.fillRect(0,420,900,255);
      g.fillStyle='#F7F3EC'; g.fillRect(60,60,420,260);
      g.fillStyle='#C9B79F'; g.fillRect(540,150,300,270);
      g.fillStyle='#8A6E54'; g.fillRect(540,150,300,16);
      var d=c.toDataURL('image/jpeg',0.82);
      var r=await apiPost({action:'upload',data:d},'/api/photo');
      if(!r||!r.id) return {err:'upload '+JSON.stringify(r)};
      var site=currentSite(); var p=proposalOf(site); p.images.living=r.id; p.images.kitchen=r.id;
      await saveProposal(p,'');
      return {id:r.id};
    }catch(e){ return {err:String(e&&e.message||e)}; }
  })()`);
  console.log('  photo', JSON.stringify(out));
}

/* /api/samdo/* 가짜 응답 — 이미지 생성만 흉내 낸다 */
const MOCK = `(function(){
  if (window.__sdMock) return 'already';
  window.__sdMock = true;
  var of = window.fetch.bind(window);
  var PNG = 'iVBORw0KGgoAAAANSUhEUgAAAMgAAADICAYAAACtWK6eAAAAP0lEQVR42u3BAQ0AAADCoPdPbQ43oAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAADwZgAAAQAB';
  function job(status, extra){
    return Object.assign({ id:'j1', siteId:'x', status:status, taskType:'material', taskLabel:'지정 자재·제품 적용',
      sourceFileId:'s1', resultFileId:'r1', resultMime:'image/png', createdAt:new Date().toISOString(), attempts:[], review:null, costUsd:0 }, extra||{});
  }
  window.fetch = function(u, o){
    u = String(u);
    if (u.indexOf('/api/samdo') !== 0) return of(u, o);
    var body = { ok:true };
    if (u.indexOf('/status') >= 0) body = { ok:true, enabled:true, keyReady:true, engineVersion:'1.1.0', engines:[], running:0 };
    else if (u.indexOf('/upload') >= 0) body = { ok:true, fileId:'s1', type:'image/jpeg', bytes:1000, width:900, height:675 };
    else if (u.indexOf('/jobs/j1/run') >= 0) body = { ok:true, job: job('completed') };
    else if (u.indexOf('/jobs/j1/review') >= 0) body = { ok:true, job: job('completed', { review:{ verdict:'pass', scores:{A:5,B:4}, summary:'가짜 검수' } }) };
    else if (u.indexOf('/jobs/j1') >= 0) body = { ok:true, job: job('completed') };
    else if (u.indexOf('/jobs') >= 0) body = { ok:true, job: job('queued') };
    else if (u.indexOf('/files') >= 0) {
      /* 진짜 이미지(캔버스 PNG) — 적용 단계에서 /api/photo 가 시그니처를 확인한다 */
      return new Promise(function(res){
        var c=document.createElement('canvas'); c.width=900; c.height=675; var g=c.getContext('2d');
        g.fillStyle='#F4EFE6'; g.fillRect(0,0,900,675);
        g.fillStyle='#E6DACA'; g.fillRect(0,420,900,255);
        g.fillStyle='#FFFFFF'; g.fillRect(60,60,420,260);
        g.fillStyle='#CBB79B'; g.fillRect(540,150,300,270);
        g.fillStyle='#7B5D45'; g.fillRect(540,150,300,18);
        g.fillStyle='#8A6E54'; g.font='700 28px sans-serif'; g.fillText('MOCK RENDER', 80, 520);
        c.toBlob(function(b){ res(new Response(b, { status:200, headers:{'Content-Type':'image/png'} })); }, 'image/png');
      });
    }
    return Promise.resolve(new Response(JSON.stringify(body), { status:200, headers:{'Content-Type':'application/json'} }));
  };
  return 'ok';
})()`;

/* ============================================================ PC */
console.log('\n== PC 1440 ==');
await boot(1440, 900, false);
/* 이 시험용 현장을 연다(처음 열면 샘플 현장이 잡혀 있다). */
console.log('  site', await ev('(()=>{ state.currentId=' + JSON.stringify(siteId) + '; render(); return state.currentId; })()'));
await sleep(900);
await makePhoto();

/* 1) 홈 — 편집 알약 없음 · 제목 클릭 → 이름+아이콘 편집 */
await ev(`(()=>{ state.tab='home'; render(); return 1; })()`);
await sleep(900);
let r = await ev(`(function(){
  return JSON.stringify({
    cedit: document.querySelectorAll('.hm2-cedit').length,
    title: document.querySelectorAll('.hm2-ct').length,
    ic: document.querySelectorAll('.hm2-cib').length
  });
})()`);
ok(JSON.parse(r).cedit === 0, '홈에 [편집] 알약이 없다', r);
ok(JSON.parse(r).ic > 0, '아이콘·이름이 편집 진입점(.hm2-cib)이다', r);
await ev(`(()=>{ var b=document.querySelector('.hm2-ct'); if(b) b.click(); return !!b; })()`);
await sleep(500);
r = await ev(`(function(){
  var inp=document.getElementById('hm2Ren');
  return JSON.stringify({ input:!!inp, icons:document.querySelectorAll('.hm2-cin-ic').length,
    acts:document.querySelectorAll('.hm2-cin-acts button').length, titleVal: inp?inp.value:'' });
})()`);
ok(JSON.parse(r).input === true, '카테고리 이름 클릭 → 이름 입력칸', r);
ok(JSON.parse(r).icons > 10, '같이 아이콘 고르기가 뜬다', r);
ok(JSON.parse(r).acts >= 2, '같이 숨김/자세히가 뜬다', r);
await shot('pc-home-inline-edit');
/* 아이콘 바꾸기 — 저장되는지 */
r = await ev(`(function(){
  var b=document.querySelectorAll('.hm2-cin-ic')[3]; var ic=b.getAttribute('data-icon');
  b.click();
  var on=document.querySelector('.hm2-cin-ic.on');
  var lay=null; try{ lay=homeLayoutSnapshot(homeCatsResolved()); }catch(e){}
  var found=null;
  try{ (lay.cats||[]).forEach(function(c){ if(on && c.icon===ic) found=ic; }); }catch(e){}
  return JSON.stringify({ clicked:ic, onIcon: on?on.getAttribute('data-icon'):'', found:found });
})()`);
ok(JSON.parse(r).onIcon === JSON.parse(r).clicked, '아이콘을 누르면 그 자리에서 바뀐다', r);
await shot('pc-home-icon-changed');
await ev(`(()=>{ if(typeof hcInlineClose==='function') hcInlineClose(); return 1; })()`);
await sleep(400);

/* 2) PC 사이드바 이미지 렌더링 */
r = await ev(`(function(){
  var names=[].map.call(document.querySelectorAll('.pcn-lb'),function(x){return x.textContent;});
  return JSON.stringify(names);
})()`);
ok(/이미지 렌더링/.test(r) && !/SAMDO/.test(r), 'PC 사이드바 메뉴명 = 이미지 렌더링', r);
r = await ev(`(function(){
  var kids=[].slice.call(document.querySelectorAll('.pcn-kid'));
  var kid=null;
  for (var i=0;i<kids.length;i++){ if (/렌더링 시작/.test(kids[i].textContent)) { kid=kids[i]; break; } }
  if (!kid) return JSON.stringify({ err:'no-kid', kids:kids.map(function(k){return k.textContent;}) });
  kid.click();
  return JSON.stringify({ clicked:true, tab: (typeof state!=='undefined')?state.tab:'', sub: (typeof SAMDO!=='undefined')?SAMDO.sub:'' });
})()`);
await sleep(900);
const pcNav = await ev(`JSON.stringify({tab:state.tab, sub:SAMDO.sub, head:(document.querySelector('.sd-hl h2')||{}).textContent||''})`);
ok(JSON.parse(pcNav).tab === 'samdo', 'PC 사이드바에서 눌러도 이미지 렌더링 화면이 열린다', pcNav);
ok(/이미지 렌더링/.test(JSON.parse(pcNav).head), '화면 제목 = 이미지 렌더링', pcNav);
await shot('pc-samdo-open');

/* 2b) 렌더링 시작 — 키 없음 안내가 화면에 남는지 */
await ev(`(()=>{ var b=document.querySelector('[data-sdact="start"]'); if(b) b.click(); return !!b; })()`);
await sleep(600);
r = await ev(`(function(){ var e=document.querySelector('.sd-start-err'); return e?e.innerText.replace(/\\n/g,' / '):''; })()`);
if (typeof r === 'object') r = JSON.stringify(r);
ok(/원본 이미지가 없습니다|이미지 생성 키/.test(r), '렌더링 시작 실패 이유가 인라인으로 남는다', r);
await shot('pc-samdo-start-error');

/* 3) 마감재 리스트 공간 카드 — 메테리얼 적용하기 버튼 */
await ev(`(()=>{ state.tab='finish'; state.finDetail='living'; render(); return 1; })()`);
await sleep(1600);
r = await ev(`(function(){
  var hero=document.querySelector('.sdm-hero-btn');
  var btns=document.querySelectorAll('[data-act="sd-mat"]');
  return JSON.stringify({ hero: hero?hero.textContent:'', n:btns.length, spaces:document.querySelectorAll('.fx-st').length });
})()`);
ok(JSON.parse(r).hero.length > 0, '공간 상세에 [메테리얼 적용] 버튼', r);
ok(JSON.parse(r).n >= 1, '지금 공간에 적용 버튼이 있다', r);
await shot('pc-finish-space-detail');

/* 자재 자동 인식 확인(프롬프트 조립) */
r = await ev(`(function(){
  try{
    var site=currentSite(); var sp=sdmSpaceOf(site,'living');
    var list=sdmMaterials(site,'living'); var f=sdmFields(site,sp,list);
    return JSON.stringify({ n:list.length, labels:list.map(function(x){return x.label;}), materials:f.materials, targets:f.targets, hash:sdmMatHash(list) });
  }catch(e){ return 'ERR '+e.message; }
})()`);
console.log('  prompt', r);
try {
  const o = JSON.parse(r);
  ok(o.n === 3, '거실 선택 마감재 3종을 자동 인식', r);
  ok(/LX하우시스/.test(o.materials) && /베니프/.test(o.materials), '브랜드·제품명이 프롬프트에 들어간다', o.materials);
  ok(/벽과 천장/.test(o.targets) && /바닥/.test(o.targets), '자재 → 적용 면(targets) 자동 매핑', o.targets);
} catch (e) { ok(false, '프롬프트 조립', r); }

/* 4) 메테리얼 적용 — 창 열기 → (가짜) 렌더링 → 제안서 이미지 적용 */
await ev(`(()=>{ var b=document.querySelector('.sdm-hero-btn'); if(b) b.click(); return !!b; })()`);
await sleep(900);
r = await ev(`(function(){ var o=document.getElementById('sdMatOverlay'); if(!o) return JSON.stringify({open:false}); return JSON.stringify({ open:!o.hidden, chips:o.querySelectorAll('.sdm-chip').length, btn:(o.querySelector('.sdm-f .btn.primary')||{}).textContent||'' }); })()`);
if (typeof r === 'object') r = JSON.stringify(r);
ok(JSON.parse(r).open === true, '버튼 → 메테리얼 적용 창이 열린다', r);
ok(JSON.parse(r).chips === 3, '창에 인식한 마감재가 보인다', r);
await shot('pc-sdm-modal');
await ev(MOCK);
await ev(`(()=>{ var b=document.querySelector('[data-sdmat="run"]'); if(b) b.click(); return !!b; })()`);
await sleep(2600);
r = await ev(`(function(){ var o=document.getElementById('sdMatOverlay'); var s=o.querySelector('.sdm-state'); return JSON.stringify({ state:s?s.innerText.replace(/\\n/g,' / '):'', img:!!o.querySelector('.sdm-img.has img'), apply:!!o.querySelector('[data-sdmat="apply"]') }); })()`);
ok(JSON.parse(r).img === true && JSON.parse(r).apply === true, '렌더링 결과와 [제안서 이미지로 적용] 이 뜬다', r);
await shot('pc-sdm-result');
await ev(`(()=>{ var b=document.querySelector('[data-sdmat="apply"]'); if(b) b.click(); return !!b; })()`);
await sleep(2600);
r = await ev(`(function(){
  var site=currentSite(); var p=proposalOf(site); var rec=p.render?p.render.living:null;
  var btn=document.querySelector('.sdm-hero-btn');
  return JSON.stringify({ photo:!!(p.images&&p.images.living), rec:!!rec, hash:rec?rec.hash:'', orig:rec?rec.origImage:'', label:btn?btn.textContent:'' });
})()`);
ok(JSON.parse(r).rec === true, '적용하면 공간 사진이 바뀌고 render 기록이 남는다', r);
ok(/적용됨/.test(JSON.parse(r).label || ''), '카드 버튼 상태가 적용됨으로 바뀐다', r);
await ev(`(()=>{ var o=document.getElementById('sdMatOverlay'); if(o) o.hidden=true; SDM.open=false; document.body.classList.remove('modal-open'); return 1; })()`);
await ev(`(()=>{ state.finDetail='living'; render(); return 1; })()`);
await sleep(600);
await shot('pc-finish-applied');
r = await ev(`(function(){ var b=document.querySelector('.sdm-hero-btn'); return b?b.textContent:''; })()`);
ok(/적용됨|재적용/.test(r || ''), '적용 뒤 히어로 버튼 상태', r);

/* 5) 자재를 바꾸면 `자재 변경됨 · 재적용` 이 바로 */
r = await ev(`(async function(){
  var site=currentSite(); var p=proposalOf(site);
  p.slots['living.wallpaper']=Object.assign({}, p.slots['living.wallpaper'], {name:'베니프 프리미엄', color:'그레이지'});
  await saveProposal(p,'');
  await new Promise(function(r){setTimeout(r,900);});
  state.tab='finish'; state.finDetail='living'; render();
  await new Promise(function(r){setTimeout(r,500);});
  var btn=document.querySelector('.sdm-hero-btn');
  return btn?btn.textContent:'';
})()`);
ok(/자재 변경됨/.test(r || ''), '마감재를 바꾸면 카드가 `자재 변경됨 · 재적용`', r);
await shot('pc-finish-stale');

/* 5b) 고객제안서 화면 — 공간마다 한 줄 + 자동 실사화 토글 */
await ev(`(()=>{ state.tab='proposal'; render(); return 1; })()`);
await sleep(1200);
r = await ev(`(function(){
  var b=document.querySelectorAll('.sdm-sp');
  var auto=document.querySelector('.sdm-auto');
  var living=(document.querySelector('.sdm-sp[data-space="living"]')||{}).textContent||'';
  return JSON.stringify({ n:b.length, living:living, auto: auto?auto.getAttribute('aria-pressed'):'' });
})()`);
ok(JSON.parse(r).n >= 5, '고객제안서에 공간별 메테리얼 적용 줄', r);
ok(/자재 변경됨|적용됨|종/.test(JSON.parse(r).living || ''), '공간마다 상태가 보인다', r);
await shot('pc-proposal-strip');
await ev(`(()=>{ var a=document.querySelector('.sdm-auto'); if(a) a.click(); return !!a; })()`);
await sleep(1200);
r = await ev(`JSON.stringify({ auto: proposalOf(currentSite()).renderAuto===true, pressed: (document.querySelector('.sdm-auto')||{}).getAttribute?document.querySelector('.sdm-auto').getAttribute('aria-pressed'):'' })`);
ok(JSON.parse(r).auto === true, '자동 실사화 토글이 현장에 저장된다', r);
await shot('pc-proposal-auto-on');

/* 5c) 되돌리기 — 처음 공간 사진으로 */
await ev(`(async function(){
  try{
    var site=currentSite(); var p=proposalOf(site); var rec=p.render.living;
    SDM.spaceKey='living'; SDM.spaceKo='거실';
    await sdmRevert();
    await new Promise(function(r){setTimeout(r,900);});
    var p2=proposalOf(currentSite());
    window.__revert={ img:p2.images.living, rec:!!(p2.render&&p2.render.living), orig:rec?rec.origImage:'' };
  }catch(e){ window.__revert={err:String(e&&e.message||e)}; }
  return 1;
})()`);
r = await ev(`JSON.stringify(window.__revert||{})`);
ok(JSON.parse(r).img === JSON.parse(r).orig && JSON.parse(r).rec === false, '되돌리면 처음 사진으로 돌아간다', r);

/* 6) 공정표 주간·월간 — 지연 글자 없이 공정명 */
await ev(`(()=>{ state.tab='schedule'; state.subTab='tasks'; state.ptxMode='week'; render(); return 1; })()`);
await sleep(1200);
r = await ev(`(function(){
  var ls=[].map.call(document.querySelectorAll('.ptx-bl'),function(x){return x.textContent;});
  var bars=[].map.call(document.querySelectorAll('.ptx-tr'),function(tr){var b=tr.querySelector('.ptx-bl');return b?b.textContent:'';});
  return JSON.stringify({ labels:ls, rows:bars.length, missing:bars.filter(function(x){return !x;}).length, late:/지연/.test(ls.join('|')) });
})()`);
console.log('  week', r);
ok(JSON.parse(r).late === false, '주간표 막대에 `지연` 글자가 없다', r);
ok(JSON.parse(r).missing === 0, '주간표 모든 줄에 공정명이 보인다', r);
await shot('pc-gantt-week');
await ev(`(()=>{ state.ptxMode='month'; render(); return 1; })()`);
await sleep(1200);
r = await ev(`(function(){
  var ls=[].map.call(document.querySelectorAll('.ptx-bl'),function(x){return x.textContent;});
  var bars=[].map.call(document.querySelectorAll('.ptx-tr'),function(tr){var b=tr.querySelector('.ptx-bl');return b?b.textContent:'';});
  var names=[].map.call(document.querySelectorAll('.ptx-r .c-nm b'),function(x){return x.textContent;});
  return JSON.stringify({ labels:ls, rows:bars.length, missing:bars.filter(function(x){return !x;}).length, names:names, late:/지연/.test(ls.join('|')) });
})()`);
console.log('  month', r);
ok(JSON.parse(r).late === false, '월간표 막대에 `지연` 글자가 없다', r);
ok(JSON.parse(r).missing === 0, '월간표 모든 줄에 공정명이 보인다', r);
await shot('pc-gantt-month');

/* ============================================================ 모바일 390 */
console.log('\n== 모바일 390 ==');
await boot(390, 844, true);
await ev(`(()=>{ state.tab='home'; render(); return 1; })()`);
await sleep(900);
r = await ev(`JSON.stringify({ cedit:document.querySelectorAll('.hm2-cedit').length, titles:document.querySelectorAll('.hm2-ct').length })`);
ok(JSON.parse(r).cedit === 0, '폰 홈에도 [편집] 알약이 없다', r);
await shot('m-home');
await ev(`(()=>{ var b=document.querySelector('.hm2-ct'); if(b) b.click(); return !!b; })()`);
await sleep(600);
r = await ev(`JSON.stringify({ input:!!document.getElementById('hm2Ren'), icons:document.querySelectorAll('.hm2-cin-ic').length })`);
ok(JSON.parse(r).input === true && JSON.parse(r).icons > 10, '폰에서 이름 클릭 → 이름+아이콘 편집', r);
await shot('m-home-inline-edit');
await ev(`(()=>{ if(typeof hcInlineClose==='function') hcInlineClose(); return 1; })()`);
await sleep(300);

/* 폰 더보기 메뉴 → 이미지 렌더링 */
r = await ev(`(function(){
  try{
    state.allMode = 'more';
    var it = allSheetItems().filter(function(x){ return x && x.act==='tab' && x.tab==='samdo'; })[0];
    return JSON.stringify({ label: it?it.label:'', act: it?it.act:'', tab: it?it.tab:'' });
  }catch(e){ return JSON.stringify({ err:String(e&&e.message||e) }); }
})()`);
ok(/이미지 렌더링/.test(JSON.parse(r).label || ''), '폰 더보기 메뉴 이름 = 이미지 렌더링', r);
/* 더보기 메뉴 항목과 같은 속성의 버튼을 눌러 화면 전환을 확인한다 */
await ev(`(()=>{ var b=document.createElement('button'); b.id='__mMore'; b.setAttribute('data-act','tab'); b.setAttribute('data-tab','samdo'); b.textContent='이미지 렌더링'; document.body.appendChild(b); b.click(); return 1; })()`);
await sleep(900);
r = await ev(`(function(){ var b=document.getElementById('__mMore'); if(b) b.remove(); return 1; })()`);
r = await ev(`JSON.stringify({ tab:state.tab, head:(document.querySelector('.sd-hl h2')||{}).textContent||'' })`);
ok(JSON.parse(r).tab === 'samdo' && /이미지 렌더링/.test(JSON.parse(r).head), '폰 더보기에서 눌러도 화면이 열린다', r);
await shot('m-more-samdo');

await ev(`(()=>{ state.tab='finish'; state.finDetail='living'; render(); return 1; })()`);
await sleep(1400);
r = await ev(`JSON.stringify({ btns:document.querySelectorAll('[data-act="sd-mat"]').length, hero:(document.querySelector('.sdm-hero-btn')||{}).textContent||'' })`);
ok(JSON.parse(r).btns >= 1 && /적용/.test(r), '폰 공간 상세 버튼', r);
await shot('m-finish-detail');

await ev(`(()=>{ state.tab='schedule'; state.subTab='tasks'; state.ptxMode='week'; render(); return 1; })()`);
await sleep(1200);
r = await ev(`(function(){
  var ls=[].map.call(document.querySelectorAll('.ptx-bl'),function(x){return x.textContent;});
  var bars=[].map.call(document.querySelectorAll('.ptx-tr'),function(tr){var b=tr.querySelector('.ptx-bl');return b?b.textContent:'';});
  return JSON.stringify({ labels:ls, missing:bars.filter(function(x){return !x;}).length, late:/지연/.test(ls.join('|')) });
})()`);
console.log('  m-week', r);
ok(JSON.parse(r).late === false && JSON.parse(r).missing === 0, '폰 주간표 — 지연 없이 모든 공정명', r);
await shot('m-gantt-week');
await ev(`(()=>{ state.ptxMode='month'; render(); return 1; })()`);
await sleep(1200);
r = await ev(`(function(){
  var ls=[].map.call(document.querySelectorAll('.ptx-bl'),function(x){return x.textContent;});
  var bars=[].map.call(document.querySelectorAll('.ptx-tr'),function(tr){var b=tr.querySelector('.ptx-bl');return b?b.textContent:'';});
  return JSON.stringify({ labels:ls, missing:bars.filter(function(x){return !x;}).length, late:/지연/.test(ls.join('|')) });
})()`);
console.log('  m-month', r);
ok(JSON.parse(r).late === false && JSON.parse(r).missing === 0, '폰 월간표 — 지연 없이 모든 공정명', r);
await shot('m-gantt-month');

console.log('\n== 결과 ==');
console.log(fails.length ? 'FAIL ' + fails.length + '\n- ' + fails.join('\n- ') : 'ALL PASS');
try { ch.kill('SIGKILL'); } catch (e) {}
await app.close();
process.exit(fails.length ? 1 : 0);
