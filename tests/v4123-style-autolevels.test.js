// v41.24 — 분위기 참조 사진(styleRef) · 막 걷기(OHUAutoLevels) · FP8 VRAM 선택
//   증상: (1) A~E 실측에서 결과가 뿌옇다 — 스케치 원본의 좁은 밝기 범위(흑점 ~75)를 모델이
//         그대로 물려받아 흑점이 76~78에 머문다. (2) 기준 사진의 빛·색감을 지시문만으로 못 잡는다.
//   대책: (1) 저장 바로 앞 OHUAutoLevels 로 흑점·백점을 14~250 으로 펴서 막을 걷는다.
//         (2) 실제 완공 현장 사진 한 장을 1패스에 함께 넣어 빛·색감·사진 질감만 참조한다.
//         (3) FP8 본체(약 20GB)는 VRAM 22GB 이상에서만 — 더 작으면 GGUF 로 자동 전환.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildQwenWorkflow, styleRefSentence } from '../lib/samdo/comfy-qwen.js';
import { styleRefKind, pickStyleRef, prepareStyleRef, buildEngineWorkflow, pickEngine, ultraStages, FP8_MIN_VRAM_MB, QWEN_MODELS } from '../lib/samdo/comfyui.js';
import { startMockComfy } from './helpers/mock-comfyui.mjs';

const ofType = (g, t) => Object.entries(g).filter(([, n]) => n.class_type === t);
function checkRefs(g) {
  for (const [id, n] of Object.entries(g)) for (const [k, v] of Object.entries(n.inputs || {})) {
    if (Array.isArray(v)) assert.ok(g[v[0]], id + '.' + k + ' → 없는 노드 ' + v[0]);
  }
}

/* ── 분위기 참조 문장 ─────────────────────────────────────── */

test('styleRefSentence — 빛·사진 질감만 참조하고, 원본에 있는 가구·자재는 참조 모습으로 그려도 되며, 없는 배치·가구는 만들지 않는다', () => {
  const s = styleRefSentence(3);
  assert.match(s, /Picture 3 is a reference photograph/);
  assert.match(s, /Match only its photographic qualities/);
  assert.match(s, /natural light falloff/);
  assert.match(s, /Objects and materials that already exist in the original picture may be drawn to look like the ones in picture 3/);
  assert.match(s, /Do not add anything that is not in the original picture/);
  assert.match(s, /no new layout, walls, windows, furniture/);
});

/* ── 공간 종류 판별 ───────────────────────────────────────── */

test('styleRefKind — 공간 이름에서 종류를 정한다', () => {
  assert.equal(styleRefKind('안방 침실'), 'bedroom');
  assert.equal(styleRefKind('욕실'), 'bathroom');
  assert.equal(styleRefKind('주방'), 'kitchen');
  assert.equal(styleRefKind('거실'), 'living');
  assert.equal(styleRefKind('현관'), 'living');
  assert.equal(styleRefKind('서재'), 'default');
  assert.equal(styleRefKind(''), 'default');
  assert.equal(styleRefKind(null), 'default');
});

test('pickStyleRef — 공간에 맞는 사진을 고르고 없으면 기본 사진을 쓴다', () => {
  const refs = { bedroom: 'bed.jpg', default: 'def.jpg' };
  assert.deepEqual(pickStyleRef('침실', refs), { kind: 'bedroom', image: 'bed.jpg', uploadName: 'ohau-style-bedroom.jpg' });
  assert.deepEqual(pickStyleRef('욕실', refs), { kind: 'default', image: 'def.jpg', uploadName: 'ohau-style-default.jpg' });
  assert.equal(pickStyleRef('침실', {}), null);
  assert.equal(pickStyleRef('침실', null), null);
});

/* ── Qwen 빌더: 분위기 참조 사진 ─────────────────────────── */

test('Qwen — styleRef 가 있으면 1패스에 참조 사진을 자재 뒤 칸에 붙인다', () => {
  const b = buildQwenWorkflow({
    source: 's.png', quality: 'high', variant: 'fp8', seed: 1, styleRef: 'style-living.jpg',
    materials: [{ image: 'm1.png', name: 'oak', region: 'floor' }, { image: 'm2.png', name: 'tile', region: 'wall' }]
  });
  checkRefs(b.prompt);
  const loads = ofType(b.prompt, 'LoadImage');
  // 원본 1 + 자재 1(1패스는 참조 때문에 1장만) + 참조 1 + 자재 1(2패스) = 4
  assert.equal(loads.length, 4);
  assert.ok(loads.some(([, n]) => n.inputs.image === 'style-living.jpg'), '참조 사진 LoadImage 가 있다');
  assert.equal(b.info.styleRef, true);
  // 1패스 지시문에 참조 문장이 들어간다
  assert.match(b.info.instructions[0], /reference photograph of a different, real finished apartment interior/);
  const plain = buildQwenWorkflow({ source: 's.png', quality: 'high', variant: 'fp8', seed: 1 });
  assert.equal(plain.info.styleRef, false);
  assert.equal(ofType(plain.prompt, 'LoadImage').length, 1);
});

/* ── Qwen 빌더: 막 걷기 ───────────────────────────────────── */

test('Qwen — autoLevels 단계가 있으면 저장 바로 앞에 OHUAutoLevels 가 붙는다', () => {
  const b = buildQwenWorkflow({
    source: 's.png', quality: 'high', variant: 'fp8', seed: 1,
    stages: { autoLevels: true, finish: true }
  });
  checkRefs(b.prompt);
  const lv = ofType(b.prompt, 'OHUAutoLevels');
  assert.equal(lv.length, 1);
  assert.equal(lv[0][1].inputs.strength, 1.0);
  assert.equal(lv[0][1].inputs.black, 14);
  assert.equal(lv[0][1].inputs.white, 250);
  const save = ofType(b.prompt, 'SaveImage')[0][1];
  assert.equal(save.inputs.images[0], lv[0][0], '저장은 막 걷기 출력을 받는다');
  // 파이프라인 순서: 카메라 마감(finish) 뒤에 막 걷기(autoLevels)가 붙는다
  assert.deepEqual(b.info.ultraStages, ['finish', 'autoLevels']);
  const off = buildQwenWorkflow({
    source: 's.png', quality: 'high', variant: 'fp8', seed: 1,
    stages: { autoLevels: true, finish: true }, autoLevels: false
  });
  assert.equal(ofType(off.prompt, 'OHUAutoLevels').length, 0, 'opt.autoLevels === false 면 끈다');
  assert.deepEqual(off.info.ultraStages, ['finish']);
  const none = buildQwenWorkflow({ source: 's.png', quality: 'high', variant: 'fp8', seed: 1 });
  assert.equal(ofType(none.prompt, 'OHUAutoLevels').length, 0);
});

test('buildEngineWorkflow — autoLevels 단계가 있으면 파이프라인에 막 걷기가 붙는다', () => {
  const w = buildEngineWorkflow({ engine: 'qwen', variant: 'fp8', quality: 'high', seed: 1, stages: { autoLevels: true, finish: true } });
  assert.ok(w.pipeline.some((x) => x === '막 걷기'));
  assert.ok(w.ultraStageLabels.includes('막 걷기'));
});

/* ── Qwen 빌더: 톤 맞춤 기본값 ───────────────────────────── */

test('Qwen — 선 정리를 켠 작업은 톤 맞춤 기본값이 0.45 (스케치 회색 톤을 0.85 로 입히면 뿌옇다)', () => {
  const withClean = buildQwenWorkflow({ source: 's.png', quality: 'high', variant: 'fp8', seed: 1, toneMatch: true, lineClean: true });
  const tm1 = ofType(withClean.prompt, 'LCToneMatch')[0][1];
  assert.equal(tm1.inputs.tone_match, 0.45);
  const withoutClean = buildQwenWorkflow({ source: 's.png', quality: 'high', variant: 'fp8', seed: 1, toneMatch: true });
  const tm2 = ofType(withoutClean.prompt, 'LCToneMatch')[0][1];
  assert.equal(tm2.inputs.tone_match, 0.85);
  const explicit = buildQwenWorkflow({ source: 's.png', quality: 'high', variant: 'fp8', seed: 1, toneMatch: true, lineClean: true, toneMatchParams: { toneMatch: 0.7 } });
  assert.equal(ofType(explicit.prompt, 'LCToneMatch')[0][1].inputs.tone_match, 0.7, '직접 준 값은 그대로');
});

/* ── FP8 VRAM 선택 ────────────────────────────────────────── */

test('pickEngine — FP8·GGUF 가 둘 다 있고 VRAM 이 22GB 미만이면 GGUF 로 돌린다', async () => {
  assert.ok(FP8_MIN_VRAM_MB === 22528);
  const both = await startMockComfy({ qwen: 'both', ultra: true });
  try {
    const p = await pickEngine(both.url, 'auto');
    assert.equal(p.engine, 'qwen');
    // mock /system_stats 는 12GB 를 돌려준다 → FP8_MIN_VRAM_MB(22528MB) 미만이라 GGUF
    assert.equal(p.variant, 'gguf');
    assert.match(p.why, /VRAM 12GB 라 GGUF/);
  } finally { await both.close(); }
});

test('ultraStages — OHUAutoLevels 노드가 있으면 autoLevels 감지', () => {
  assert.equal(ultraStages({ OHUAutoLevels: {} }).autoLevels, true);
  assert.equal(ultraStages({}).autoLevels, false);
  assert.equal(ultraStages(null).autoLevels, false);
});
