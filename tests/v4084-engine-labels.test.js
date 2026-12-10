// v40.84 — 대표님 #43124 `"이름만 바꿔그냥 더 좋은걸 고화질 아닌걸 일반화질"`.
//
// 기능은 v40.83 그대로 두고 **부르는 이름만** 바꿨다. 이름이 화면·서버·설명서·PC 키트에서
// 한 가지로 유지되는지, 옛 이름(`고사양 실사` · `기본(SDXL)`)이 남아 있지 않은지 본다.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import { ENGINE_LABELS, buildEngineWorkflow, pickEngine, MODE_LABELS } from '../lib/samdo/comfyui.js';

const root = new URL('..', import.meta.url).pathname;
const read = (p) => fs.readFileSync(root + p, 'utf8');

test('엔진 이름 — 고화질 (Qwen) · 일반화질 (SDXL) · 자동은 그대로', () => {
  assert.equal(ENGINE_LABELS.qwen, '고화질 (Qwen)');
  assert.equal(ENGINE_LABELS.sdxl, '일반화질 (SDXL)');
  assert.equal(ENGINE_LABELS.auto, '자동(설치된 최고 엔진)');
  assert.deepEqual(Object.keys(ENGINE_LABELS).sort(), ['auto', 'qwen', 'sdxl'], '엔진 키는 auto·qwen·sdxl 그대로');
});

test('Qwen 결과는 엔진 이름 고화질 (Qwen) · 방식은 실사 우선', () => {
  const w = buildEngineWorkflow({
    engine: 'qwen', variant: 'gguf', quality: 'high', srcWidth: 4000, srcHeight: 3000,
    materials: [{ image: 'm.png', name: '오크 강마루', category: '바닥재' }]
  });
  assert.equal(w.engine, 'qwen');
  assert.equal(w.engineLabel, '고화질 (Qwen)');
  assert.equal(w.modeLabel, MODE_LABELS.photo, 'Qwen 은 모드가 하나라 실사 우선');
  assert.equal(w.modeLabel, '실사 우선');
});

test('일반화질(SDXL) 워크플로우도 이름이 일반화질 (SDXL)', () => {
  const w = buildEngineWorkflow({ quality: 'high', mode: 'structure', srcWidth: 4000, srcHeight: 3000 });
  assert.equal(w.engine, 'sdxl');
  assert.equal(w.engineLabel, '일반화질 (SDXL)');
});

test('pickEngine — 지정한 엔진 이름을 그대로 알려 준다(옛 이름 없음)', async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: false, status: 502, text: async () => '' });
  try {
    const sdxl = await pickEngine('https://pc.example.com/k/key', 'sdxl', {}, 500);
    assert.equal(sdxl.engine, 'sdxl');
    assert.match(sdxl.why, /일반화질 \(SDXL\)/);
    const qwen = await pickEngine('https://pc.example.com/k/key', 'qwen', {}, 500);
    assert.equal(qwen.engine, '', 'Qwen 지정인데 PC 에 없으면 넘어가지 않는다');
    assert.match(qwen.why, /고화질\(Qwen\) 엔진이 아직 준비되지 않았습니다/);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('화면 — 드롭다운·준비 안내가 같은 이름을 쓴다', () => {
  const js = read('public/js/app-samdo.js');
  assert.match(js, /qwen: '고화질 \(Qwen\)', sdxl: '일반화질 \(SDXL\)'/, '화면 기본값도 같은 이름');
  assert.match(js, /고화질 엔진\(Qwen-Image-Edit 2511 · /, '연결 테스트 준비 문구');
  assert.match(js, /고화질 엔진\(Qwen\) — 아직 설치 전/);
  assert.match(js, /3_install_qwen_engine\.bat<\/b> \(선택 · 고화질\)/);
  assert.ok(js.indexOf('고사양') < 0, '화면 코드에 옛 이름(고사양)이 남아 있으면 안 됩니다');
});

test('서버 — 방식 칸에 옛 이름을 적지 않는다', () => {
  const api = read('api/samdo.js');
  assert.ok(api.indexOf("'고사양 실사'") < 0, 'api/samdo.js 에 옛 이름이 남아 있습니다');
  assert.match(api, /modeLabel: sub\.engine === 'qwen' \? MODE_LABELS\.photo/, 'Qwen 은 MODE_LABELS.photo 를 쓴다');
});

test('설명서 — 고화질·일반화질로 통일(옛 이름 없음) · 대표님 보강본 4단계 구성 유지', () => {
  const txt = read('tools/comfyui-kit/README_3steps.txt');
  assert.ok(txt.indexOf('고사양') < 0, 'README_3steps.txt 에 옛 이름이 남아 있습니다');
  assert.match(txt, /일반화질 \(SDXL\)/);
  assert.match(txt, /고화질 \(Qwen 2511\)/);
  assert.match(txt, /■ 1단계 — 일반화질 엔진 설치/);
  assert.match(txt, /■ 2단계 — 고화질 엔진 설치/);
  assert.match(txt, /■ 3단계 — 연결 실행/);
  assert.match(txt, /■ 4단계 — 렌더링/);
  assert.match(txt, /결과 화질/, '엔진 이름과 결과 화질이 다르다는 안내');
  /* 결과 화질 프리셋 이름은 그대로 있어야 한다(바꾼 것은 엔진 이름뿐) */
  for (const q of ['기본', '고화질', '초고화질']) assert.ok(txt.indexOf(q) >= 0, '화질 프리셋 ' + q);
  assert.ok(txt.indexOf('\r') < 0, '저장소 원본은 LF — zip 을 만들 때 CRLF 로 바꾼다');
});

test('PC 키트 3번 파일 문구도 고화질 엔진', () => {
  const bat = read('tools/comfyui-kit/3_install_qwen_engine.bat');
  assert.ok(bat.indexOf('고사양') < 0, '3_install_qwen_engine.bat 에 옛 이름이 남아 있습니다');
  assert.match(bat, /title O:HU ComfyUI - 3\. 고화질 엔진 설치/);
  assert.match(bat, /"고화질 엔진도 준비되었습니다"/);
});
