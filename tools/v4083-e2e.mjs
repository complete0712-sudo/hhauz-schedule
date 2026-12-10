// v40.83 — 고화질 엔진(Qwen) + 공간 사진 자동 인식 실동작 검증 (v40.84 엔진 이름 통일 반영) (가짜 Gemini · Qwen 이 깔린 가짜 ComfyUI · 진짜 브라우저)
//
//   node --experimental-websocket tools/v4083-e2e.mjs   (CHROME= OUT= SRC= RENDER= 로 경로 변경 가능)
//
// ① 이미지 렌더링 화면에서 Mock ComfyUI 주소 입력 → [저장] → [연결 테스트] 실제 클릭
//    → 온라인 · GPU · 모델/노드 체크리스트 화면 스크린샷
// ② 제안서 사진 클릭 → <이미지 렌더링 설정> → [3D 렌더링 실행] 실제 클릭
//    → /upload/image(+자재 사진) → /prompt → /comfy_status 폴링 → /history → /view → 제안서 반영
//    → 스크린샷 + 가짜 서버가 실제로 받은 요청 기록
//
// 실패하면 exit 1. 스크린샷은 /workspace/shots/v40.80-comfyui/ 에 남긴다.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { startApp } from '../tests/helpers/app-server.mjs';
import { startMockComfy } from '../tests/helpers/mock-comfyui.mjs';

const CHROME = process.env.CHROME || '/workspace/tools/chrome/chrome-linux64/chrome';
const OUT = process.env.OUT || '/workspace/shots/v40.83-qwen';
const PIN = '4030';
const SRC = process.env.SRC || '/workspace/tmp/e2e/kitchen-source.jpg';
const RENDER = process.env.RENDER || '/workspace/tmp/e2e/kitchen-render.jpg';
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let SDM_RECORD = null;
const assert = (cond, msg) => { if (!cond) { console.error('FAIL — ' + msg); process.exitCode = 1; throw new Error(msg); } };

/* 가짜 Gemini — 장면 분석 응답 */
import http from 'node:http';
const SCENE = { space: 'kitchen', space_ko: '주방', view: 'high_angle', objects: ['white base cabinets', 'upper wall cabinets', 'countertop', 'sink'], surfaces: {}, annotations: { arrows: true, text: true, dimension_lines: false, light_markers: true } };
const gcalls = [];
const gsrv = http.createServer((req, res) => { let b = ''; req.on('data', (c) => { b += c; }); req.on('end', () => { gcalls.push(req.url); res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(SCENE) }] } }] })); }); });
await new Promise((r) => gsrv.listen(0, '127.0.0.1', r));
process.env.GEMINI_API_BASE = 'http://127.0.0.1:' + gsrv.address().port;
const comfy = await startMockComfy({ delayMs: 6000, qwen: 'gguf', imagePath: fs.existsSync(RENDER) ? RENDER : undefined });
const app = await startApp({ env: { EDIT_PIN: PIN, OPENAI_API_KEY: '', GEMINI_API_KEY: 'e2e-gemini-key' } });
console.log('app', app.url, '· mock comfy', comfy.url);

const env = Object.assign({}, process.env, { LD_LIBRARY_PATH: (process.env.LD_LIBRARY_PATH || '') + ':/workspace/tools/chrome/deps/usr/lib/x86_64-linux-gnu:/workspace/tools/libs2/usr/lib/x86_64-linux-gnu:/workspace/tools/chrome/deps/lib/x86_64-linux-gnu' });
const DBG = 9791;
const ch = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--window-size=1500,1100', '--user-data-dir=/tmp/v4080' + Date.now(), '--remote-debugging-port=' + DBG, 'about:blank'], { env, stdio: 'ignore' });
let tab = null;
for (let i = 0; i < 150; i++) { try { const r = await fetch('http://127.0.0.1:' + DBG + '/json/list'); if (r.ok) { tab = (await r.json()).find((x) => x.type === 'page'); break; } } catch (e) {} await sleep(200); }
const ws = new WebSocket(tab.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let seq = 0;
const cdp = (m, p) => new Promise((res, rej) => {
  const mid = ++seq;
  const on = (e) => { let j; try { j = JSON.parse(e.data); } catch (_) { return; } if (j.id === mid) { ws.removeEventListener('message', on); j.error ? rej(j.error) : res(j.result); } };
  ws.addEventListener('message', on);
  ws.send(JSON.stringify({ id: mid, method: m, params: p || {} }));
});
await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Log.enable');
const errs = [];
ws.addEventListener('message', (e) => {
  let j; try { j = JSON.parse(e.data); } catch (_) { return; }
  if (j.method === 'Runtime.exceptionThrown') errs.push('EXC ' + String((j.params.exceptionDetails.exception && j.params.exceptionDetails.exception.description) || j.params.exceptionDetails.text).slice(0, 200));
  if (j.method === 'Log.entryAdded' && j.params.entry.level === 'error') errs.push('ERR ' + String(j.params.entry.text).slice(0, 200));
});
const ev = async (x) => {
  const r = await cdp('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true, userGesture: true });
  if (r.exceptionDetails) return { __err: String((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text).slice(0, 400) };
  return r.result.value;
};
const shot = async (name) => {
  const c = await cdp('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(OUT + '/' + name + '.png', Buffer.from(c.data, 'base64'));
  console.log('  shot', name);
};
const click = async (sel) => ev("(function(){var el=document.querySelector(" + JSON.stringify(sel) + "); if(!el) return 'none'; el.scrollIntoView({block:'center'}); el.click(); return 'ok';})()");
const waitFor = async (js, ms, label) => {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    if (await ev(js)) return true;
    await sleep(300);
  }
  assert(false, '시간 안에 나타나지 않았습니다: ' + label);
};

async function viewport(w, h, mobile) {
  await cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: mobile ? 2 : 1, mobile: !!mobile });
}

try {
  await viewport(390, 844, true);
  await cdp('Page.navigate', { url: app.url + '/admin' });
  await sleep(3500);
  await ev("(function(){var i=document.querySelector('#spPin, input[type=password]'); if(!i) return 0; i.value='" + PIN + "'; i.dispatchEvent(new Event('input',{bubbles:true})); var b=document.querySelector('[data-act=sp-pin-ok], #spGo, button[type=submit]'); if(b) b.click(); return 1})()");
  await sleep(3000);

  /* ---------- 제안서 준비: 현장 + 공간 사진 + 자재 사진 2장 ---------- */
  const b64 = (p) => fs.readFileSync(p).toString('base64');
  const seed = await ev(`(async function(){
    var post = function(b,p){ return apiPost(b,p); };
    var site = null;
    var made = await post({ action:'create-site', site:{ name:'ComfyUI검증', start:'2026-12-10', end:'2026-12-20' } });
    if (made) applyServerState(made);
    site = (state.sites||[]).filter(function(s){ return s.name==='ComfyUI검증'; })[0];
    if (!site) return 'no-site';
    var src = await post({ action:'upload', data:'data:image/jpeg;base64,${b64(SRC)}', kind:'photo', name:'주방-원본.jpg' }, '/api/photo');
    var m1 = await post({ action:'upload', data:'data:image/jpeg;base64,${b64(SRC)}', kind:'photo', name:'상판.jpg' }, '/api/photo');
    var m2 = await post({ action:'upload', data:'data:image/jpeg;base64,${b64(RENDER)}', kind:'photo', name:'가구필름.jpg' }, '/api/photo');
    var p = proposalOf(site);
    p.images.kitchen = src.id;
    p.slots['kitchen.ct1'] = { brand:'예림', name:'인조대리석 화이트', model:'EW-210', color:'화이트', image:m1.id, category:'countertop', categoryLabel:'상판' };
    p.slots['kitchen.furn1'] = { brand:'LX하우시스', name:'무광 화이트 필름', model:'MF-120', color:'화이트', image:m2.id, category:'furniture_film', categoryLabel:'가구필름' };
    p.slots['kitchen.walltile'] = { brand:'대보', name:'화이트 세라믹 타일', model:'DT-300', color:'화이트', image:'', category:'tile', categoryLabel:'타일' };
    p.layout.kitchen = [
      { k:'ct1', label:'인조대리석', kind:'material', custom:false },
      { k:'furn1', label:'가구 필름', kind:'material', custom:false },
      { k:'walltile', label:'주방 벽 타일', kind:'material', custom:false }
    ];
    var saved = await post({ action:'save-proposal', siteId:site.id, proposal:p });
    if (saved) applyServerState(saved);
    state.currentId = site.id;
    state.tab = 'samdo'; SAMDO.sub = 'start'; render();
    return 'ok';
  })()`);
  assert(seed === 'ok', '현장·제안서 준비 실패: ' + JSON.stringify(seed));

  /* ---------- ① 연결 테스트 ---------- */
  await sleep(1200);
  const typed = await ev("(function(){var i=document.querySelector('[data-sdinput=\"comfy-url\"]'); if(!i) return 'no-input'; i.focus(); i.value=" + JSON.stringify(comfy.url) + "; i.dispatchEvent(new Event('input',{bubbles:true})); return i.value;})()");
  assert(typed === comfy.url, '주소 칸에 값을 넣지 못했습니다: ' + JSON.stringify(typed));
  assert(await click('[data-sdact="comfy-save"]') === 'ok', '저장 버튼이 없습니다');
  await sleep(2000);
  const savedUrl = await ev("((SAMDO.status||{}).comfyui||{}).url || ''");
  assert(savedUrl === comfy.url, '주소가 저장되지 않았습니다: ' + savedUrl);

  assert(await click('[data-sdact="comfy-test"]') === 'ok', '연결 테스트 버튼이 없습니다');
  await waitFor("!!(SAMDO.comfy && SAMDO.comfy.result && SAMDO.comfy.result.online === true)", 20000, '연결 테스트 결과');
  const tested = await ev("JSON.stringify({ready:SAMDO.comfy.result.ready, gpu:SAMDO.comfy.result.gpu.name, vram:SAMDO.comfy.result.gpu.vramTotalMb, nodes:(SAMDO.comfy.result.nodes||[]).length, models:(SAMDO.comfy.result.models||[]).length})");
  console.log('  연결 테스트:', tested);
  const qready = await ev("JSON.stringify({qwen:(SAMDO.comfy.result.qwen||{}).ready, variant:(SAMDO.comfy.result.qwen||{}).variant, engineSel:(document.querySelector('[data-sdinput=\"comfy-engine\"]')||{}).value||'', text:(document.querySelector('.sd-comfy')||{}).innerText||''})");
  console.log('  고화질 엔진:', qready.slice(0, 300));
  const qj = JSON.parse(qready);
  assert(qj.qwen === true && qj.variant === 'gguf', 'Qwen 준비 상태가 화면에 오지 않았습니다');
  assert(qj.engineSel === 'auto', '엔진 선택 칸이 없습니다');
  assert(/고화질 엔진\(Qwen-Image-Edit 2511 · GGUF\)도 준비되었습니다/.test(qj.text), '고화질 엔진 준비 문구가 없습니다');
  await sleep(4200); /* 안내 토스트가 사라진 뒤에 찍는다 */
  await ev("window.scrollTo({top:0})");
  await sleep(500);
  await shot('01-phone-connect-test');

  await viewport(1440, 980, false);
  await sleep(600);
  await ev("window.scrollTo({top:0})");
  await shot('02-pc-connect-test');

  /* 펼친 체크리스트 · 설치 안내 */
  await click('[data-sdact="comfy-guide"]');
  await sleep(500);
  await ev("window.scrollTo({top:0})");
  await shot('03-pc-install-guide');

  /* ---------- ② 제안서 → 이미지 렌더링 설정 → 3D 렌더링 실행 ---------- */
  await viewport(390, 844, true);
  await sleep(400);
  const opened = await ev("(function(){ state.tab='proposal'; render(); return 1; })()");
  await sleep(1500);
  await shot('04-phone-proposal-before');
  const clickedPhoto = await ev("(function(){var b=document.querySelector('[data-act=\"prop-img\"][data-space=\"kitchen\"]')||document.querySelector('[data-act=\"prop-img\"]'); if(!b) return 'none'; b.scrollIntoView({block:'center'}); b.click(); return 'ok';})()");
  assert(clickedPhoto === 'ok', '제안서 공간 사진을 누르지 못했습니다');
  await waitFor("!!document.querySelector('#pprOverlay:not([hidden])')", 8000, '이미지 렌더링 설정 팝업');
  await sleep(500);
  await shot('05-phone-render-settings');

  /* 화질: 초고화질로 두고 실행 — 프리셋 매핑까지 함께 본다. */
  await click('[data-ppr-q="xhigh"]');
  const ran = await click('[data-act="ppr-run"]');
  assert(ran === 'ok', '3D 렌더링 실행 버튼이 없습니다');
  await sleep(1200);
  await waitFor("!!document.querySelector('#sdMatOverlay:not([hidden])')", 10000, '렌더링 진행 창');
  await shot('06-phone-rendering');

  await waitFor("!!(SDM.job && SDM.job.comfy && SDM.job.comfy.promptId)", 20000, 'ComfyUI prompt_id');
  const sub = await ev("JSON.stringify(SDM.job.comfy)");
  console.log('  ComfyUI 제출:', sub);

  await waitFor("SDM.stage === 'done' || SDM.stage === 'failed'", 60000, '렌더링 완료');
  const stage = await ev("JSON.stringify({stage:SDM.stage, err:SDM.error, status:(SDM.job||{}).status, errCode:(SDM.job||{}).errorCode})");
  console.log('  렌더링 결과:', stage);
  assert((JSON.parse(stage)).stage === 'done', '렌더링이 완료되지 않았습니다: ' + stage);
  await sleep(800);
  await shot('07-phone-render-result');
  SDM_RECORD = JSON.parse(await ev("JSON.stringify({engine:(SDM.job.comfy||{}).engine, scene:(SDM.job.comfy||{}).sceneLine, pipeline:(SDM.job.comfy||{}).pipeline, ui:(document.querySelector('.sdm-areas')||{}).innerText||''})"));
  console.log('  화면 기록:', JSON.stringify(SDM_RECORD));
  assert(SDM_RECORD.engine === 'qwen', '고화질 엔진으로 돌지 않았습니다');
  assert(/엔진\s*고화질 \(Qwen\) · GGUF/.test(SDM_RECORD.ui), '화면에 엔진 줄이 없습니다');
  assert(/사진 자동 인식\s*주방 · 위에서 비스듬히 본 시점/.test(SDM_RECORD.ui), '화면에 자동 인식 줄이 없습니다');

  const beforeIds = await ev("(function(){var p=proposalOf(currentSite()); return JSON.stringify({img:p.images.kitchen, render:p.render && p.render.kitchen ? p.render.kitchen.photoId : ''});})()");
  console.log('  적용 전 제안서 사진:', beforeIds);
  const applied = await click('[data-sdmat="apply"]');
  assert(applied === 'ok', '적용 버튼이 없습니다');
  await sleep(2500);
  await click('[data-sdmat="close"]');
  await sleep(800);
  await ev("(function(){ state.tab='proposal'; render(); return 1; })()");
  await sleep(1500);
  const appliedOk = await ev("(function(){var s=currentSite(); var p=proposalOf(s); return !!(p.render && p.render.kitchen && p.images.kitchen); })()");
  const afterIds = await ev("(function(){var p=proposalOf(currentSite()); return JSON.stringify({img:p.images.kitchen, render:p.render && p.render.kitchen ? p.render.kitchen.photoId : '', orig:p.render && p.render.kitchen ? p.render.kitchen.origImage : ''});})()");
  console.log('  적용 후 제안서 사진:', afterIds);
  const shown = await ev("(function(){var el=document.querySelector('.pp-visual[data-space=\"kitchen\"] img'); return el ? el.getAttribute('src') : '';})()");
  console.log('  화면에 그려진 사진:', shown);
  assert(appliedOk === true, '제안서에 결과가 반영되지 않았습니다');
  await shot('08-phone-proposal-applied');

  /* 가짜 서버가 실제로 받은 것 — Qwen 그래프 */
  const p0 = comfy.state.prompts[0] || { nodes: [], prompt: {} };
  const ofT = (t) => Object.values(p0.prompt).filter((n) => n.class_type === t);
  const encs = ofT('TextEncodeQwenImageEditPlus');
  const log = {
    uploads: comfy.state.uploads.map((u) => u.name),
    nodes: p0.nodes,
    passes: ofT('KSampler').length,
    steps: ofT('KSampler').map((n) => n.inputs.steps + '/cfg' + n.inputs.cfg),
    instruction: encs[0] ? encs[0].inputs.prompt : '',
    geminiCalls: gcalls.length,
    recorded: SDM_RECORD,
    historyCalls: comfy.state.historyCalls,
    viewed: comfy.state.viewed.length
  };
  console.log('  가짜 ComfyUI 기록:', JSON.stringify(log, null, 1));
  fs.writeFileSync(OUT + '/e2e-log.json', JSON.stringify({ comfy: log, requests: comfy.state.requests }, null, 2));
  assert(log.uploads.length >= 3, '원본 + 자재 사진 2장이 올라가야 합니다');
  for (const n of ['UnetLoaderGGUF', 'CLIPLoader', 'TextEncodeQwenImageEditPlus', 'FluxKontextImageScale', 'ImageUpscaleWithModel']) {
    assert(log.nodes.indexOf(n) >= 0, n + ' 노드가 /prompt 에 없습니다');
  }
  assert(log.nodes.indexOf('LoraLoaderModelOnly') < 0 && log.steps[0] === '20/cfg4', '초고화질은 Lightning 없이 20스텝 정밀이어야 합니다: ' + log.steps);
  assert(log.geminiCalls >= 1, '렌더링 전에 사진 분석을 하지 않았습니다');
  assert(/upper wall cabinets/.test(log.instruction), '분석한 물체가 지시문에 없습니다');
  assert(/Remove all drawing annotations/.test(log.instruction), '도면 표시 제거 지시가 없습니다');
  assert(/countertop finish with the material shown in picture 2/.test(log.instruction), '자재 지시가 없습니다');
  assert(log.viewed === 1, '/view 로 결과를 받지 않았습니다');

  const bad = errs.filter((e) => e.indexOf('favicon') < 0);
  console.log('  브라우저 오류:', bad.length ? bad : '없음');
  console.log('검증 통과 — 스크린샷 ' + OUT);
} catch (e) {
  console.error(String((e && e.message) || e));
  try { await shot('99-failure'); } catch (_) {}
  process.exitCode = 1;
} finally {
  try { await app.close(); await comfy.close(); gsrv.close(); } catch (_) {}
  try { ws.close(); ch.kill(); } catch (_) {}
}
