// 문지기(ohu_guard.py) 너머로 ComfyUI 를 부를 수 있는지 — 실제 파이썬 문지기를 띄워 확인한다.
//   node tools/guard-check.mjs
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startMockComfy, makePng } from '../tests/helpers/mock-comfyui.mjs';
import { testConnection, uploadImage, submitPrompt, getHistory, fetchView, buildWorkflow } from '../lib/samdo/comfyui.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const comfy = await startMockComfy({ delayMs: 100 });
const keyFile = path.join(os.tmpdir(), 'ohu-key-' + Date.now() + '.txt');
const guardPort = 18189;

const key = (await new Promise((res, rej) => {
  const p = spawn('python3', ['tools/comfyui-kit/ohu_guard.py', '--init-key', keyFile], { cwd: process.cwd() });
  let out = '';
  p.stdout.on('data', (d) => (out += d));
  p.on('close', (c) => (c === 0 ? res(out.trim()) : rej(new Error('key fail ' + c))));
}));
console.log('key', key, '· 길이', key.length);

const guard = spawn('python3', ['tools/comfyui-kit/ohu_guard.py', '--upstream', String(comfy.port), '--listen', String(guardPort), '--key-file', keyFile], { cwd: process.cwd() });
let log = '';
guard.stdout.on('data', (d) => (log += d));
guard.stderr.on('data', (d) => (log += d));
await sleep(1200);

const base = 'http://127.0.0.1:' + guardPort + '/k/' + key;
try {
  const t = await testConnection(base, { timeoutMs: 5000 });
  console.log('연결 테스트:', JSON.stringify({ ok: t.ok, online: t.online, ready: t.ready, guarded: t.guarded, gpu: t.gpu && t.gpu.name, nodes: (t.nodes || []).length, models: (t.models || []).length, wf: t.workflow && t.workflow.ok, missingNodes: (t.missingNodes || []).map((n) => n.name), missingModels: (t.missingModels || []).map((m) => m.key), unknownModels: (t.unknownModels || []).map((m) => m.key) }));
  if (!t.online) throw new Error('문지기 너머로 오프라인: ' + t.message);

  const png = makePng(320, 240);
  const up = await uploadImage(base, 'ohau-source.png', png.toString('base64'), 'image/png', 5000);
  console.log('업로드:', JSON.stringify(up));
  if (!up.ok) throw new Error('업로드 실패: ' + up.message);

  const built = buildWorkflow({ quality: 'high', mode: 'structure', srcWidth: 320, srcHeight: 240, sourceName: up.name, seed: 5, fields: { lighting: '밝고 따뜻한 분위기 (자연광)' }, materials: [{ image: up.name, title: '오크 강마루', label: '바닥', category: '바닥재' }] });
  const sub = await submitPrompt(base, built.workflow, 5000);
  console.log('제출:', JSON.stringify(sub));
  if (!sub.ok) throw new Error('제출 실패: ' + sub.message);

  await sleep(400);
  const h = await getHistory(base, sub.promptId, 5000);
  console.log('history:', JSON.stringify({ ok: h.ok, row: !!h.row, outputs: h.row && Object.keys(h.row.outputs || {}) }));
  const out = h.row && h.row.outputs && h.row.outputs[Object.keys(h.row.outputs)[0]];
  const im = out && out.images && out.images[0];
  const view = await fetchView(base, im, 5000);
  console.log('view:', JSON.stringify({ ok: view.ok, bytes: view.bytes, mime: view.mime }));

  // 키 없이 / 다른 길은 막히는지
  const noKey = await fetch('http://127.0.0.1:' + guardPort + '/system_stats');
  const wrongKey = await fetch('http://127.0.0.1:' + guardPort + '/k/wrongkey123/system_stats');
  const badPath = await fetch(base + '/queue'); // 허용된 길(큐 조회)
  const notAllowed = await fetch(base + '/api/manager/queue/install');
  console.log('차단 확인:', noKey.status, wrongKey.status, 'queue', badPath.status, 'manager', notAllowed.status);
  if (noKey.status !== 401 || wrongKey.status !== 401) throw new Error('키 없는 요청이 막히지 않았습니다');
  if (notAllowed.status !== 403) throw new Error('노드 설치 길이 막히지 않았습니다: ' + notAllowed.status);
  console.log('통과 — 문지기 /k/<키> 주소로 연결·업로드·제출·결과·차단 모두 정상');
} catch (e) {
  console.error('실패:', e.message);
  console.error('guard log:', log);
  process.exitCode = 1;
} finally {
  guard.kill();
  await comfy.close();
  try { fs.unlinkSync(keyFile); } catch (e) {}
}
