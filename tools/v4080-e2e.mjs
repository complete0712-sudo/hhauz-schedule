// v40.80 — ComfyUI 연동 **실동작** 검증 (대표님 v2 워크플로우 · 가짜 ComfyUI 서버 + 진짜 브라우저)
//
//   node --experimental-websocket tools/v4080-e2e.mjs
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

const CHROME = '/workspace/tools/chrome/chrome-linux64/chrome';
const OUT = '/workspace/shots/v40.80-comfyui';
const PIN = '4030';
const SRC = '/workspace/tmp/e2e/kitchen-source.jpg';
const RENDER = '/workspace/tmp/e2e/kitchen-render.jpg';
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const assert = (cond, msg) => { if (!cond) { console.error('FAIL — ' + msg); process.exitCode = 1; throw new Error(msg); } };

const comfy = await startMockComfy({ delayMs: 6000, imagePath: fs.existsSync(RENDER) ? RENDER : undefined });
const app = await startApp({ env: { EDIT_PIN: PIN, OPENAI_API_KEY: '', GEMINI_API_KEY: '' } });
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

  /* 가짜 서버가 실제로 받은 것 */
  const log = {
    uploads: comfy.state.uploads.map((u) => u.name),
    promptCount: comfy.state.prompts.length,
    nodes: comfy.state.prompts.length ? comfy.state.prompts[0].nodes : [],
    scale: comfy.state.prompts.length ? comfy.state.prompts[0].prompt['11'].inputs : null,
    steps: comfy.state.prompts.length ? comfy.state.prompts[0].prompt['60'].inputs.steps : null,
    finalUpscale: comfy.state.prompts.length ? !!comfy.state.prompts[0].prompt['86'] : false,
    ipadapter: comfy.state.prompts.length && comfy.state.prompts[0].prompt['52']
      ? {
          image: comfy.state.prompts[0].prompt['50'].inputs.image,
          weight: comfy.state.prompts[0].prompt['52'].inputs.weight,
          weightType: comfy.state.prompts[0].prompt['52'].inputs.weight_type,
          embeds: comfy.state.prompts[0].prompt['52'].inputs.embeds_scaling,
          preset: comfy.state.prompts[0].prompt['51'].inputs.preset
        }
      : null,
    historyCalls: comfy.state.historyCalls,
    viewed: comfy.state.viewed.length
  };
  console.log('  가짜 ComfyUI 기록:', JSON.stringify(log, null, 1));
  fs.writeFileSync(OUT + '/e2e-log.json', JSON.stringify({ comfy: log, requests: comfy.state.requests }, null, 2));

  assert(log.uploads.length >= 2, '원본 + 자재 사진이 올라가야 합니다: ' + JSON.stringify(log.uploads));
  assert(log.uploads.some((n) => /-source\./.test(n)), '원본 업로드 없음');
  assert(log.uploads.some((n) => /-mat1\./.test(n)), '자재 사진 업로드 없음');
  assert(log.nodes.indexOf('IPAdapterAdvanced') >= 0, 'IP-Adapter Advanced 노드 없음');
  assert(log.nodes.indexOf('SetUnionControlNetType') >= 0, 'ControlNet Union 타입 노드 없음');
  assert(log.nodes.indexOf('ImageScaleToTotalPixels') >= 0, 'img2img 1MP 노드 없음');
  assert(log.steps === 30, 'v2 1차 30스텝이 아닙니다: ' + log.steps);
  assert(log.scale && log.scale.megapixels === 1, '1MP 리사이즈가 아닙니다: ' + JSON.stringify(log.scale));
  assert(log.finalUpscale === true, '초고화질 최종 업스케일 노드가 없습니다');
  assert(log.ipadapter && log.ipadapter.weight > 0, 'IP-Adapter 가 자재 사진에 걸리지 않았습니다: ' + JSON.stringify(log.ipadapter));
  assert(log.ipadapter.weightType === 'style transfer', 'IP-Adapter weight_type 이 style transfer 가 아닙니다');
  assert(log.ipadapter.embeds === 'V only', 'IP-Adapter embeds_scaling 이 V only 가 아닙니다');
  assert(log.ipadapter.preset === 'PLUS (high strength)', 'IP-Adapter Plus 프리셋이 아닙니다');
  assert(log.historyCalls >= 2, '폴링이 여러 번 있지 않았습니다: ' + log.historyCalls);
  assert(log.viewed === 1, '/view 로 결과를 받지 않았습니다');

  const bad = errs.filter((e) => e.indexOf('favicon') < 0);
  console.log('  브라우저 오류:', bad.length ? bad : '없음');
  console.log('검증 통과 — 스크린샷 ' + OUT);
} catch (e) {
  console.error(String((e && e.message) || e));
  try { await shot('99-failure'); } catch (_) {}
  process.exitCode = 1;
} finally {
  try { await app.close(); await comfy.close(); } catch (_) {}
  try { ws.close(); ch.kill(); } catch (_) {}
}
