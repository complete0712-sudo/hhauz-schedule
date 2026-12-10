// v40.81 — ComfyUI v3(영역별 자재 · Tile · 문지기) **실동작** 검증 (가짜 ComfyUI + 진짜 문지기 + 진짜 브라우저)
//
//   node tools/v4081-e2e.mjs
//
// ① [연결 테스트] — PC 키트가 주는 `http://…/k/<비밀키>` 주소 그대로. 그 사이에 실제 `ohu_guard.py` 가 서서
//    키 없는 요청은 막는다(앱이 `/k/키` 를 자르지 않고 붙여 부르는지 이걸로 증명된다).
// ② 제안서 사진 클릭 → <이미지 렌더링 설정> → [실사 우선] 선택 → [3D 렌더링 실행]
//    → /upload/image(원본 + 자재 3장) → /prompt(v3: OneFormer · 영역 마스크 · Tile) → 폴링 → /history → /view
//    → 결과 창의 `바닥 ← … · 벽 ← …` 표시 → 제안서 반영.
// ③ 다시 열어 [구조 우선] 으로 한 번 더 — 두 모드가 실제 그래프(denoise·ControlNet 세기)에 반영되는지.
//
// 실패하면 exit 1. 스크린샷은 /workspace/shots/v40.81-comfyui/ 에 남긴다.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startApp } from '../tests/helpers/app-server.mjs';
import { startMockComfy } from '../tests/helpers/mock-comfyui.mjs';

const CHROME = '/workspace/tools/chrome/chrome-linux64/chrome';
const OUT = '/workspace/shots/v40.81-comfyui';
const PIN = '4030';
const SRC = '/workspace/tmp/e2e/kitchen-source.jpg';
const RENDER = '/workspace/tmp/e2e/kitchen-render.jpg';
const GUARD_PORT = 18291;
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const assert = (cond, msg) => { if (!cond) { console.error('FAIL — ' + msg); process.exitCode = 1; throw new Error(msg); } };

/* ---------- 가짜 ComfyUI + 실제 문지기 ---------- */
const comfy = await startMockComfy({ delayMs: 5000, imagePath: fs.existsSync(RENDER) ? RENDER : undefined });
const keyFile = path.join(os.tmpdir(), 'ohu-e2e-key-' + Date.now() + '.txt');
const key = await new Promise((res, rej) => {
  const p = spawn('python3', ['tools/comfyui-kit/ohu_guard.py', '--init-key', keyFile], { cwd: process.cwd() });
  let out = '';
  p.stdout.on('data', (d) => (out += d));
  p.on('close', (c) => (c === 0 ? res(out.trim()) : rej(new Error('키 생성 실패'))));
});
const guardLog = [];
const guard = spawn('python3', ['tools/comfyui-kit/ohu_guard.py', '--upstream', String(comfy.port), '--listen', String(GUARD_PORT), '--key-file', keyFile], { cwd: process.cwd() });
guard.stdout.on('data', (d) => guardLog.push(String(d)));
guard.stderr.on('data', (d) => guardLog.push(String(d)));
await sleep(1200);
const COMFY_URL = 'http://127.0.0.1:' + GUARD_PORT + '/k/' + key;

const app = await startApp({ env: { EDIT_PIN: PIN, OPENAI_API_KEY: '', GEMINI_API_KEY: '' } });
console.log('app', app.url, '· mock comfy', comfy.url, '· guard', COMFY_URL);

/* ---------- 브라우저 ---------- */
const env = Object.assign({}, process.env, { LD_LIBRARY_PATH: (process.env.LD_LIBRARY_PATH || '') + ':/workspace/tools/chrome/deps/usr/lib/x86_64-linux-gnu:/workspace/tools/libs2/usr/lib/x86_64-linux-gnu:/workspace/tools/chrome/deps/lib/x86_64-linux-gnu' });
const DBG = 9793;
const ch = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--window-size=1500,1100', '--user-data-dir=/tmp/v4081' + Date.now(), '--remote-debugging-port=' + DBG, 'about:blank'], { env, stdio: 'ignore' });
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
  while (Date.now() < until) { if (await ev(js)) return true; await sleep(300); }
  assert(false, '시간 안에 나타나지 않았습니다: ' + label);
};
const viewport = async (w, h, mobile) => cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: mobile ? 2 : 1, mobile: !!mobile });
const prompts = () => comfy.state.prompts.map((p) => p.prompt);
const ofType = (wf, t) => Object.values(wf).filter((n) => n && n.class_type === t);
const inputOf = (wf, t, k) => (ofType(wf, t)[0] || {}).inputs[k];

try {
  await viewport(390, 844, true);
  await cdp('Page.navigate', { url: app.url + '/admin' });
  await sleep(3500);
  await ev("(function(){var i=document.querySelector('#spPin, input[type=password]'); if(!i) return 0; i.value='" + PIN + "'; i.dispatchEvent(new Event('input',{bubbles:true})); var b=document.querySelector('[data-act=sp-pin-ok], #spGo, button[type=submit]'); if(b) b.click(); return 1})()");
  await sleep(3000);

  /* ---------- 제안서 준비: 현장 + 공간 사진 + 자재 3장(바닥 · 벽 · 상판) ---------- */
  const b64 = (p) => fs.readFileSync(p).toString('base64');
  const seed = await ev(`(async function(){
    var post = function(b,p){ return apiPost(b,p); };
    var made = await post({ action:'create-site', site:{ name:'ComfyUI v3 검증', start:'2026-12-10', end:'2026-12-20' } });
    if (made) applyServerState(made);
    var site = (state.sites||[]).filter(function(s){ return s.name==='ComfyUI v3 검증'; })[0];
    if (!site) return 'no-site';
    var src = await post({ action:'upload', data:'data:image/jpeg;base64,${b64(SRC)}', kind:'photo', name:'주방-원본.jpg' }, '/api/photo');
    var m1 = await post({ action:'upload', data:'data:image/jpeg;base64,${b64(RENDER)}', kind:'photo', name:'바닥-강마루.jpg' }, '/api/photo');
    var m2 = await post({ action:'upload', data:'data:image/jpeg;base64,${b64(SRC)}', kind:'photo', name:'벽-실크벽지.jpg' }, '/api/photo');
    var m3 = await post({ action:'upload', data:'data:image/jpeg;base64,${b64(RENDER)}', kind:'photo', name:'상판-대리석.jpg' }, '/api/photo');
    var p = proposalOf(site);
    p.images.kitchen = src.id;
    p.slots['kitchen.floor1'] = { brand:'LX하우시스', name:'오크 강마루', model:'GR-210', color:'오크', image:m1.id, category:'flooring', categoryLabel:'바닥재' };
    p.slots['kitchen.wall1']  = { brand:'LX하우시스', name:'실크벽지 웜그레이', model:'SW-120', color:'웜그레이', image:m2.id, category:'wallpaper', categoryLabel:'벽지' };
    p.slots['kitchen.ct1']    = { brand:'예림', name:'인조대리석 화이트', model:'EW-210', color:'화이트', image:m3.id, category:'countertop', categoryLabel:'상판' };
    p.layout.kitchen = [
      { k:'floor1', label:'바닥', kind:'material', custom:false },
      { k:'wall1', label:'벽', kind:'material', custom:false },
      { k:'ct1', label:'상판', kind:'material', custom:false }
    ];
    var saved = await post({ action:'save-proposal', siteId:site.id, proposal:p });
    if (saved) applyServerState(saved);
    state.currentId = site.id;
    state.tab = 'samdo'; SAMDO.sub = 'start'; render();
    return 'ok';
  })()`);
  assert(seed === 'ok', '현장·제안서 준비 실패: ' + JSON.stringify(seed));

  /* ---------- ① 연결 테스트 — 문지기(/k/키) 주소 ---------- */
  await sleep(1200);
  const typed = await ev("(function(){var i=document.querySelector('[data-sdinput=\\\"comfy-url\\\"]'); if(!i) return 'no-input'; i.focus(); i.value=" + JSON.stringify(COMFY_URL) + "; i.dispatchEvent(new Event('input',{bubbles:true})); return i.value;})()");
  assert(typed === COMFY_URL, '주소 칸에 값을 넣지 못했습니다: ' + JSON.stringify(typed));
  assert(await click('[data-sdact="comfy-save"]') === 'ok', '저장 버튼이 없습니다');
  await sleep(2000);
  const savedUrl = await ev("((SAMDO.status||{}).comfyui||{}).url || ''");
  assert(savedUrl === COMFY_URL, '문지기 주소가 그대로 저장되지 않았습니다: ' + savedUrl);

  assert(await click('[data-sdact="comfy-test"]') === 'ok', '연결 테스트 버튼이 없습니다');
  await waitFor("!!(SAMDO.comfy && SAMDO.comfy.result && SAMDO.comfy.result.online === true)", 20000, '연결 테스트 결과');
  const tested = await ev("JSON.stringify({ready:SAMDO.comfy.result.ready, guarded:SAMDO.comfy.result.guarded, gpu:SAMDO.comfy.result.gpu.name, nodes:(SAMDO.comfy.result.nodes||[]).length, models:(SAMDO.comfy.result.models||[]).length, missing:(SAMDO.comfy.result.missingNodes||[]).length, unknown:(SAMDO.comfy.result.unknownModels||[]).map(function(m){return m.key;})})");
  console.log('  연결 테스트:', tested);
  const tinfo = JSON.parse(tested);
  assert(tinfo.ready === true, '연결 테스트가 ready 가 아닙니다: ' + tested);
  assert(tinfo.guarded === true, '문지기 주소로 인식되지 않았습니다');
  await sleep(4200);
  await ev("window.scrollTo({top:0})");
  await sleep(500);
  await shot('01-phone-connect-test');

  await viewport(1440, 980, false);
  await sleep(600);
  await ev("window.scrollTo({top:0})");
  await shot('02-pc-connect-test');
  await click('[data-sdact="comfy-guide"]');
  await sleep(500);
  await ev("window.scrollTo({top:0})");
  await shot('03-pc-install-guide');

  /* ---------- ② 설정 창 — 실사 우선 선택 → 렌더링 ---------- */
  await viewport(390, 844, true);
  await sleep(400);
  await ev("(function(){ state.tab='proposal'; render(); return 1; })()");
  await sleep(1500);
  const clickedPhoto = await ev("(function(){var b=document.querySelector('[data-act=\\\"prop-img\\\"][data-space=\\\"kitchen\\\"]')||document.querySelector('[data-act=\\\"prop-img\\\"]'); if(!b) return 'none'; b.scrollIntoView({block:'center'}); b.click(); return 'ok';})()");
  assert(clickedPhoto === 'ok', '제안서 공간 사진을 누르지 못했습니다');
  await waitFor("!!document.querySelector('#pprOverlay:not([hidden])')", 8000, '이미지 렌더링 설정 팝업');
  await sleep(500);
  await shot('04-phone-render-settings');

  const modes = await ev("(function(){var b=document.querySelectorAll('#pprOverlay [data-ppr-m]'); return JSON.stringify(Array.prototype.map.call(b, function(x){return x.getAttribute('data-ppr-m')+':'+x.className;}));})()");
  console.log('  렌더링 방식 버튼:', modes);
  assert(String(modes).indexOf('structure:ppr-qb on') >= 0, '기본이 구조 우선이 아닙니다: ' + modes);

  assert(await click('#pprOverlay [data-ppr-m="photo"]') === 'ok', '실사 우선 버튼이 없습니다');
  await sleep(300);
  const draftMode = await ev("state.pprDraft && state.pprDraft.mode");
  assert(draftMode === 'photo', '실사 우선 선택이 저장되지 않았습니다: ' + draftMode);
  await click('#pprOverlay [data-ppr-q="xhigh"]');
  await sleep(300);
  await shot('05-phone-render-settings-photo');

  assert(await click('[data-act="ppr-run"]') === 'ok', '3D 렌더링 실행 버튼이 없습니다');
  await sleep(1000);
  await waitFor("!!document.querySelector('#sdMatOverlay:not([hidden])')", 10000, '렌더링 진행 창');
  await shot('06-phone-rendering');

  await waitFor("!!(SDM.job && SDM.job.comfy && SDM.job.comfy.promptId)", 25000, 'ComfyUI prompt_id');
  const sub = await ev("JSON.stringify(SDM.job.comfy)");
  console.log('  ComfyUI 제출:', sub);
  const cj = JSON.parse(sub);
  assert(cj.mode === 'photo', '실사 우선이 작업에 실리지 않았습니다: ' + sub);
  assert((cj.materials || []).length === 3, '자재 3개가 materials 에 없습니다: ' + sub);
  assert((cj.materials || []).every((m) => m.region), '영역이 비어 있는 자재가 있습니다: ' + sub);

  await waitFor("SDM.stage === 'done' || SDM.stage === 'failed'", 90000, '렌더링 완료');
  const stage = await ev("JSON.stringify({stage:SDM.stage, err:SDM.error, status:(SDM.job||{}).status})");
  console.log('  렌더링 결과:', stage);
  assert(JSON.parse(stage).stage === 'done', '렌더링이 완료되지 않았습니다: ' + stage);
  const areaText = await ev("(function(){var el=document.querySelector('#sdMatOverlay .sdm-areas'); return el ? el.innerText.replace(/\\s+/g,' ').trim() : '';})()");
  console.log('  결과 창 영역 표시:', areaText);
  assert(/바닥\s*←/.test(areaText) && /벽\s*←/.test(areaText), '영역 매핑이 화면에 없습니다: ' + areaText);
  assert(/실사 우선/.test(areaText), '모드 표시가 없습니다: ' + areaText);
  await sleep(800);
  await shot('07-phone-render-result');

  assert(await click('[data-sdmat="apply"]') === 'ok', '적용 버튼이 없습니다');
  await sleep(2500);
  await click('[data-sdmat="close"]');
  await sleep(800);
  await ev("(function(){ state.tab='proposal'; render(); return 1; })()");
  await sleep(1500);
  const appliedOk = await ev("(function(){var p=proposalOf(currentSite()); return !!(p.render && p.render.kitchen && p.images.kitchen); })()");
  assert(appliedOk === true, '제안서에 결과가 반영되지 않았습니다');
  await shot('08-phone-proposal-applied');

  /* 첫 요청의 그래프 — v3 그대로인지 */
  const first = prompts()[0];
  const ips = ofType(first, 'IPAdapterAdvanced');
  const log1 = {
    nodes: Object.values(first).map((n) => n.class_type),
    mode: cj.mode,
    denoise: ofType(first, 'KSampler')[0].inputs.denoise,
    oneFormer: ofType(first, 'OneFormer-ADE20K-SemSegPreprocessor').length,
    masks: ofType(first, 'GrowMask').length,
    ip: ips.length,
    ipMasked: ips.filter((n) => n.inputs.attn_mask).length,
    tile: ofType(first, 'SetUnionControlNetType').map((n) => n.inputs.type),
    pos: inputOf(first, 'CLIPTextEncode', 'text').slice(-220)
  };
  console.log('  v3 그래프(실사 우선):', JSON.stringify(log1, null, 1));
  assert(log1.denoise === 0.9, '실사 우선 denoise 가 아닙니다: ' + log1.denoise);
  assert(log1.oneFormer === 1, 'OneFormer 영역 인식 노드가 없습니다');
  assert(log1.ip === 3 && log1.ipMasked === 3, '자재 3개가 영역 마스크와 함께 들어가지 않았습니다: ' + JSON.stringify(log1));
  assert(log1.tile.indexOf('tile') >= 0, 'tile ControlNet 이 없습니다');

  /* ---------- ③ 다시 열어 구조 우선으로 한 번 더 ---------- */
  await ev("(function(){ state.tab='proposal'; render(); return 1; })()");
  await sleep(1200);
  await ev("(function(){var b=document.querySelector('[data-act=\\\"prop-img\\\"][data-space=\\\"kitchen\\\"]'); if(b){b.click(); return 1;} return 0;})()");
  await waitFor("!!document.querySelector('#pprOverlay:not([hidden])')", 8000, '설정 팝업(2번째)');
  await sleep(400);
  const kept = await ev("state.pprDraft.mode");
  console.log('  다시 열었을 때 모드:', kept);
  assert(await click('#pprOverlay [data-ppr-m="structure"]') === 'ok', '구조 우선 버튼이 없습니다');
  await click('#pprOverlay [data-ppr-q="medium"]');
  await sleep(300);
  await shot('09-phone-render-settings-structure');
  assert(await click('[data-act="ppr-run"]') === 'ok', '3D 렌더링 실행 버튼이 없습니다(2번째)');
  await waitFor("!!(SDM.job && SDM.job.comfy && SDM.job.comfy.mode === 'structure' && SDM.job.comfy.promptId)", 25000, '구조 우선 제출');
  const sub2 = await ev("JSON.stringify(SDM.job.comfy)");
  console.log('  ComfyUI 제출(구조 우선):', sub2);
  await waitFor("SDM.stage === 'done' || SDM.stage === 'failed'", 90000, '구조 우선 완료');
  const second = prompts()[1];
  const log2 = {
    denoise: ofType(second, 'KSampler')[0].inputs.denoise,
    depth: ofType(second, 'ControlNetApplyAdvanced')[0].inputs.strength,
    steps: ofType(second, 'KSampler')[0].inputs.steps
  };
  console.log('  v3 그래프(구조 우선):', JSON.stringify(log2));
  assert(log2.denoise === 0.75, '구조 우선 denoise 가 아닙니다: ' + log2.denoise);
  assert(log2.depth === 0.85, '구조 우선 Depth 세기가 아닙니다: ' + log2.depth);
  assert(log2.steps === 26, '기본 화질 26스텝이 아닙니다: ' + log2.steps);
  await click('[data-sdmat="close"]');

  /* ---------- 문지기 · 업로드 기록 ---------- */
  const glog = guardLog.join('');
  const denied = (glog.match(/거절/g) || []).length;
  const passed = (glog.match(/통과/g) || []).length;
  const report = {
    guardUrl: COMFY_URL,
    guardPassed: passed,
    guardDenied: denied,
    uploads: comfy.state.uploads.map((u) => u.name),
    prompts: comfy.state.prompts.length,
    historyCalls: comfy.state.historyCalls,
    viewed: comfy.state.viewed.length,
    modes: [log1.mode, 'structure'],
    graph1: log1,
    graph2: log2,
    areaText
  };
  console.log('  기록:', JSON.stringify({ guardPassed: passed, guardDenied: denied, uploads: report.uploads.length, prompts: report.prompts, viewed: report.viewed }));
  fs.writeFileSync(OUT + '/e2e-log.json', JSON.stringify(Object.assign({ requests: comfy.state.requests, guardLog: guardLog.join('') }, report), null, 2));
  assert(denied === 0, '문지기가 요청을 거절했습니다: ' + glog.slice(0, 300));
  assert(passed >= 6, '문지기를 지난 요청이 너무 적습니다: ' + passed);
  assert(report.uploads.filter((n) => /-mat\d\./.test(n)).length === 6, '자재 사진이 두 번(3+3) 올라가지 않았습니다: ' + report.uploads.join(', '));
  assert(report.prompts === 2, '두 번 렌더링하지 않았습니다');
  assert(report.viewed === 2, '/view 로 결과를 두 번 받지 않았습니다');

  const bad = errs.filter((e) => e.indexOf('favicon') < 0);
  console.log('  브라우저 오류:', bad.length ? bad : '없음');
  console.log('검증 통과 — 스크린샷 ' + OUT);
} catch (e) {
  console.error(String((e && e.message) || e));
  try { await shot('99-failure'); } catch (_) {}
  try { fs.writeFileSync(OUT + '/e2e-log.json', JonSONstring()); } catch (_) {}
  process.exitCode = 1;
} finally {
  try { await app.close(); await comfy.close(); } catch (_) {}
  try { guard.kill(); } catch (_) {}
  try { fs.unlinkSync(keyFile); } catch (_) {}
  try { ws.close(); ch.kill(); } catch (_) {}
}
function JonSONstring() { return JSON.stringify({ fail: true, guardLog: guardLog.join(''), requests: comfy.state.requests }, null, 2); }
