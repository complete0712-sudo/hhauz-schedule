// v41.24 — 스케치업 캡처 정리(검은 윤곽선·액자 제거)
//   증상: 결과가 스케치업 캡처에 필터만 씌운 것처럼 나오고 검은 윤곽선·액자 테두리가 그대로 남는다.
//   원인: Qwen 편집 모델은 입력을 최대한 보존하려 해서 검은 선을 "지켜야 할 구조"로 본다.
//         4스텝 Lightning 은 cfg 1 이라 네거티브("black outlines, sketchup look")도 작동하지 않는다.
//   대책: (1) PC 전용 노드 OHULineClean 으로 원본의 선·액자를 지운다(그래프 패치).
//         (2) Qwen 1패스 지시문 앞에 윤곽선 제거·실제 재질 문장을 붙이고,
//             원본 복사 쪽으로 미는 "exactly … every object in the same place and shape" 를 누그러뜨린다.
//   노드가 PC 에 없으면(옛 키트) 호출하는 쪽이 lineClean 을 끄므로 /prompt 거절이 생기지 않는다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildQwenWorkflow } from '../lib/samdo/comfy-qwen.js';
import { ultraStages, buildEngineWorkflow, buildWorkflow, lineCleanWanted, OHU_NODES_VERSION, LINE_CLEAN_NODE, QWEN_SKETCH_PREFIX } from '../lib/samdo/comfyui.js';
import { sourceLoadIds, insertLineClean, patchQwenSketchPrompt, applySketchCleanup, LINE_CLEAN_DEFAULTS } from '../lib/samdo/sketch-clean.js';
import { structureScore, sketchInkRatio, grayClosing, suppressThinLines, SKETCH_INK_MIN } from '../lib/samdo/structure.js';

const ofType = (g, t) => Object.entries(g).filter(([, n]) => n.class_type === t);
function checkRefs(g) {
  for (const [id, n] of Object.entries(g)) for (const [k, v] of Object.entries(n.inputs || {})) {
    if (Array.isArray(v)) assert.ok(g[v[0]], id + '.' + k + ' → 없는 노드 ' + v[0]);
  }
}

/* ── 원본 찾기 ─────────────────────────────────────────── */

test('sourceLoadIds — 원본 LoadImage만 찾고 자재 사진은 제외한다', () => {
  const wf = {
    1: { class_type: 'LoadImage', inputs: { image: 'ohau-source.png' } },
    2: { class_type: 'LoadImage', inputs: { image: 'ohau-material-01.png' } },
    3: { class_type: 'LoadImage', inputs: { image: 'ohau-source.png' } },
    4: { class_type: 'VAEEncode', inputs: { pixels: ['1', 0] } },
  };
  assert.deepEqual(sourceLoadIds(wf, 'ohau-source.png'), ['1', '3']);
  assert.deepEqual(sourceLoadIds(wf, 'nope.png'), []);
});

/* ── 노드 끼우기 ───────────────────────────────────────── */

test('insertLineClean — 원본 LoadImage 뒤에 노드를 끼우고 IMAGE 입력을 돌린다', () => {
  const wf = {
    1: { class_type: 'LoadImage', inputs: { image: 'ohau-source.png' } },
    2: { class_type: 'VAEEncode', inputs: { pixels: ['1', 0] } },
    3: { class_type: 'CLIPTextEncode', inputs: { text: 'x' } },
  };
  const r = insertLineClean(wf, 'ohau-source.png');
  assert.equal(r.inserted.length, 1);
  const nid = r.inserted[0].id;
  assert.equal(r.workflow[nid].class_type, LINE_CLEAN_NODE);
  assert.deepEqual(r.workflow[nid].inputs.image, ['1', 0]);
  assert.equal(r.workflow[nid].inputs.width, LINE_CLEAN_DEFAULTS.width);
  assert.equal(r.workflow[nid].inputs.strength, LINE_CLEAN_DEFAULTS.strength);
  assert.equal(r.workflow[nid].inputs.crop_frame, true);
  assert.deepEqual(r.workflow['2'].inputs.pixels, [nid, 0]);
  assert.equal(r.workflow['3'].inputs.text, 'x', 'IMAGE가 아닌 입력은 안 건든다');
  checkRefs(r.workflow);
  assert.deepEqual(wf['2'].inputs.pixels, ['1', 0], '원본 객체는 안 건든다');
});

test('insertLineClean — 두 번 불러도 한 번만 끼운다(멱등), 원본을 아무도 안 쓰면 안 끼운다', () => {
  const wf = {
    1: { class_type: 'LoadImage', inputs: { image: 'ohau-source.png' } },
    2: { class_type: 'VAEEncode', inputs: { pixels: ['1', 0] } },
  };
  const once = insertLineClean(wf, 'ohau-source.png');
  const twice = insertLineClean(once.workflow, 'ohau-source.png');
  assert.equal(ofType(twice.workflow, LINE_CLEAN_NODE).length, 1);
  assert.equal(twice.inserted.length, 0);

  const unused = { 1: { class_type: 'LoadImage', inputs: { image: 'ohau-source.png' } } };
  assert.equal(insertLineClean(unused, 'ohau-source.png').inserted.length, 0);
});

/* ── Qwen 지시문 보정 ──────────────────────────────────── */

test('patchQwenSketchPrompt — 1패스 positive에만 윤곽선 제거 문장을 붙이고 복사 어구를 누그러뜨린다', () => {
  const b = buildQwenWorkflow({ source: 'ohau-source.png', quality: 'high', variant: 'fp8', seed: 1 });
  const before = JSON.stringify(b.prompt);
  const r = patchQwenSketchPrompt(b.prompt, 'ohau-source.png');
  assert.ok(r.patched.length >= 1, '1패스 positive가 보정된다');
  const n = r.workflow[r.patched[0]];
  assert.equal(n.class_type, 'TextEncodeQwenImageEditPlus');
  assert.ok(n.inputs.prompt.startsWith(QWEN_SKETCH_PREFIX.slice(0, 40)), '윤곽선 제거 문장이 앞에 붙는다');
  assert.doesNotMatch(n.inputs.prompt, /Keep exactly the same/);
  assert.doesNotMatch(n.inputs.prompt, /every object in the same place and shape/);
  assert.match(n.inputs.prompt, /Keep the same/);
  checkRefs(r.workflow);
  assert.equal(JSON.stringify(b.prompt), before, '원본 그래프는 안 건든다');
  // 두 번 보정해도 한 번만 붙는다
  const again = patchQwenSketchPrompt(r.workflow, 'ohau-source.png');
  assert.equal(again.patched.length, 0);
});

test('patchQwenSketchPrompt — 2패스 이후(이미 사진)는 건드리지 않는다', () => {
  const b = buildQwenWorkflow({ source: 'ohau-source.png', quality: 'xhigh', variant: 'fp8', seed: 1, stages: { seedvr2: true } });
  const r = patchQwenSketchPrompt(b.prompt, 'ohau-source.png');
  // 2패스 positive는 image1이 원본이 아니라 1패스 결과라 보정 대상이 아니다
  const all = Object.values(r.workflow).filter((n) => n.class_type === 'TextEncodeQwenImageEditPlus');
  const patched = new Set(r.patched);
  all.forEach((n) => {
    const id = Object.keys(r.workflow).find((k) => r.workflow[k] === n);
    if (!patched.has(id)) assert.doesNotMatch(String(n.inputs.prompt || ''), /Remove every black outline/);
  });
});

/* ── 한 번에 ───────────────────────────────────────────── */

test('applySketchCleanup — lineClean이면 노드를 끼우고, qwen이면 지시문도 보정한다', () => {
  const b = buildQwenWorkflow({ source: 'ohau-source.png', quality: 'high', variant: 'fp8', seed: 1 });
  const r = applySketchCleanup(b.prompt, 'ohau-source.png', { lineClean: true, engine: 'qwen' });
  assert.equal(r.info.lineClean, true);
  assert.equal(ofType(r.workflow, LINE_CLEAN_NODE).length, 1);
  assert.ok(r.info.promptPatched.length >= 1);
  checkRefs(r.workflow);

  const sdxl = applySketchCleanup(b.prompt, 'ohau-source.png', { lineClean: true, engine: 'sdxl' });
  assert.equal(sdxl.info.lineClean, true);
  assert.equal(sdxl.info.promptPatched.length, 0, 'SDXL은 지시문 보정을 안 한다');

  const off = applySketchCleanup(b.prompt, 'ohau-source.png', { lineClean: false, engine: 'qwen' });
  assert.equal(off.info.lineClean, false);
  assert.equal(ofType(off.workflow, LINE_CLEAN_NODE).length, 0);
  assert.ok(off.info.promptPatched.length >= 1, '지시문 보정은 노드 유무와 무관하게 된다');
});

/* ── 감지·원함 ─────────────────────────────────────────── */

test('ultraStages — OHULineClean이 있으면 lineClean 감지, 없으면 끔', () => {
  assert.equal(ultraStages({ [LINE_CLEAN_NODE]: {} }).lineClean, true);
  assert.equal(ultraStages({}).lineClean, false);
  assert.equal(ultraStages(null).lineClean, false);
});

test('lineCleanWanted — 직접 지정이 우선, 없으면 stages를 본다', () => {
  assert.equal(lineCleanWanted({ lineClean: true }), true);
  assert.equal(lineCleanWanted({ lineClean: false }), false);
  assert.equal(lineCleanWanted({ stages: { lineClean: true } }), true);
  assert.equal(lineCleanWanted({ stages: {} }), false);
  assert.equal(lineCleanWanted({}), false);
  assert.equal(lineCleanWanted(null), false);
});

/* ── 빌더 배선 ─────────────────────────────────────────── */

test('Qwen — stages.lineClean이면 OHULineClean이 끼워지고 info에 남는다', () => {
  const base = { source: 'ohau-source.png', quality: 'high', variant: 'fp8', seed: 1 };
  const on = buildEngineWorkflow(Object.assign({}, base, { engine: 'qwen', stages: { lineClean: true } }));
  assert.equal(ofType(on.workflow, LINE_CLEAN_NODE).length, 1);
  assert.equal(on.info.lineClean, true);
  assert.equal(on.info.sketchPrompt, true);
  assert.equal(on.lineClean, true);
  checkRefs(on.workflow);
  const off = buildEngineWorkflow(Object.assign({}, base, { engine: 'qwen', stages: {} }));
  assert.equal(ofType(off.workflow, LINE_CLEAN_NODE).length, 0);
  assert.equal(off.info.lineClean, false);
});

test('SDXL — stages.lineClean이면 OHULineClean이 끼워진다', () => {
  const on = buildWorkflow({ source: 's.png', quality: 'high', seed: 3, materials: [], stages: { lineClean: true } });
  assert.equal(ofType(on.workflow, LINE_CLEAN_NODE).length, 1);
  assert.equal(on.info.lineClean, true);
  assert.equal(on.lineClean, true);
  checkRefs(on.workflow);
  const off = buildWorkflow({ source: 's.png', quality: 'high', seed: 3, materials: [] });
  assert.equal(ofType(off.workflow, LINE_CLEAN_NODE).length, 0);
});

test('판 — 노드 버전은 41.23 (앱 41.25와 별개, 노드 파일 변경 없음)', () => {
  assert.equal(OHU_NODES_VERSION, '41.23');
});

/* ── 최종본: Qwen 생성기가 직접 선 정리·지시문 보정·질감 세기 ── */

test('Qwen 지시문 — SKETCH_SENTENCE가 들어가고 "Keep exactly" 복사 어구가 누그러진다', () => {
  const b = buildQwenWorkflow({ source: 'ohau-source.png', quality: 'high', variant: 'fp8', seed: 1 });
  const p = Object.values(b.prompt).find((n) => n.class_type === 'TextEncodeQwenImageEditPlus');
  assert.ok(p, 'Qwen 인코더가 있다');
  assert.match(p.inputs.prompt, /If picture 1 is a 3D model screenshot \(SketchUp\)/);
  assert.match(p.inputs.prompt, /remove every black outline and drawn edge line/);
  assert.doesNotMatch(p.inputs.prompt, /Keep exactly the same/);
  assert.match(p.inputs.prompt, /Keep the same camera angle/);
  assert.match(p.inputs.prompt, /redraw all of their surfaces as real materials/);
});

test('Qwen — opt.lineClean이면 생성기가 OHULineClean을 원본 바로 뒤에 넣는다(mode auto 기본)', () => {
  const base = { source: 'ohau-source.png', quality: 'high', variant: 'fp8', seed: 1 };
  const on = buildQwenWorkflow(Object.assign({}, base, { lineClean: true }));
  const nodes = ofType(on.prompt, LINE_CLEAN_NODE);
  assert.equal(nodes.length, 1);
  assert.equal(nodes[0][1].inputs.mode, 'auto');
  assert.equal(nodes[0][1].inputs.width, 2);
  assert.equal(nodes[0][1].inputs.crop_frame, true);
  assert.equal(on.info.lineClean, true);
  checkRefs(on.prompt);
  const onMode = buildQwenWorkflow(Object.assign({}, base, { lineClean: true, lineCleanMode: 'on' }));
  assert.equal(ofType(onMode.prompt, LINE_CLEAN_NODE)[0][1].inputs.mode, 'on');
  const off = buildQwenWorkflow(base);
  assert.equal(ofType(off.prompt, LINE_CLEAN_NODE).length, 0);
  assert.equal(off.info.lineClean, false);
});

test('Qwen — Z-Image 질감 패스 세기(zDenoise): 기본 0.32, 0.2~0.5로 clamp', () => {
  const base = { source: 'ohau-source.png', quality: 'high', variant: 'fp8', seed: 1, stages: { zimage: true } };
  const findZ = (g) => {
    const ks = Object.values(g).filter((n) => n.class_type === 'KSampler' && n.inputs.sampler_name === 'res_multistep');
    assert.equal(ks.length, 1, 'Z-Image KSampler가 하나');
    return ks[0].inputs.denoise;
  };
  assert.equal(findZ(buildQwenWorkflow(base).prompt), 0.32);
  assert.equal(findZ(buildQwenWorkflow(Object.assign({}, base, { zDenoise: 0.5 })).prompt), 0.5);
  assert.equal(findZ(buildQwenWorkflow(Object.assign({}, base, { zDenoise: 0.1 })).prompt), 0.2, '0.1은 하한 0.2로');
  assert.equal(findZ(buildQwenWorkflow(Object.assign({}, base, { zDenoise: 0.9 })).prompt), 0.5, '0.9는 상한 0.5로');
  const noZ = buildQwenWorkflow({ source: 'ohau-source.png', quality: 'high', variant: 'fp8', seed: 1 });
  assert.equal(Object.values(noZ.prompt).filter((n) => n.class_type === 'KSampler' && n.inputs.sampler_name === 'res_multistep').length, 0);
});

test('insertLineClean — mode 기본 auto, on/off 지정도 그대로 들어간다', () => {
  const wf = {
    1: { class_type: 'LoadImage', inputs: { image: 'ohau-source.png' } },
    2: { class_type: 'VAEEncode', inputs: { pixels: ['1', 0] } },
  };
  const auto = insertLineClean(wf, 'ohau-source.png');
  assert.equal(auto.workflow[auto.inserted[0].id].inputs.mode, 'auto');
  const on = insertLineClean(wf, 'ohau-source.png', { mode: 'on' });
  assert.equal(on.workflow[on.inserted[0].id].inputs.mode, 'on');
  assert.equal(LINE_CLEAN_DEFAULTS.mode, 'auto');
});

/* ── 최종본: 구조 검수 — 스케치 원본 선을 빼고 비교 ── */

function grayImage(w, h, fill, lines) {
  const a = new Float32Array(w * h).fill(fill);
  (lines || []).forEach(([x, v]) => { for (let y = 0; y < h; y++) a[y * w + x] = v; });
  return a;
}

test('sketchInkRatio — 스케치(얇은 검은 선)는 경계 이상, 평평한 사진은 0에 가깝다', () => {
  const sketch = grayImage(64, 64, 128, [[32, 0]]);
  assert.ok(sketchInkRatio(sketch, 64, 64) >= SKETCH_INK_MIN, '선 비율이 경계(0.45%) 이상');
  const clean = grayImage(64, 64, 128);
  assert.equal(sketchInkRatio(clean, 64, 64), 0);
  assert.equal(SKETCH_INK_MIN, 0.0045);
});

test('grayClosing · suppressThinLines — 얇은 어두운 선만 메우고 면은 그대로 둔다', () => {
  const a = grayImage(32, 32, 200, [[16, 0]]);
  const closed = grayClosing(a, 32, 32, 2);
  assert.ok(closed[16] > 100, '선 자리가 주변 밝기로 메워진다');
  assert.equal(closed[0], 200, '면은 그대로');
  const out = suppressThinLines(a, 32, 32);
  assert.ok(out[16] > 100, '선이 메워진다');
  assert.equal(out[0], 200, '면은 그대로');
});

test('structureScore — cleanSource면 스케치 원본의 선을 빼고 비교해 오탐을 막는다', () => {
  const sketch = grayImage(32, 32, 128, [[16, 0]]); // 원본: 스케치업 캡처(얇은 검은 선)
  const photo = grayImage(32, 32, 128); // 결과: 사진(선 없음, 배치 동일)
  const plain = structureScore(sketch, photo, 32, 32);
  const cleaned = structureScore(sketch, photo, 32, 32, { cleanSource: true });
  assert.ok(plain < 100, '선을 빼지 않으면 배치가 같아도 점수가 깎인다: ' + plain);
  assert.ok(cleaned > plain, '선을 빼고 비교하면 점수가 오른다: ' + cleaned);
  assert.equal(cleaned, 100, '선을 빼면 배치가 완전히 같아 100점');
  const auto = structureScore(sketch, photo, 32, 32, { cleanSource: 'auto' });
  assert.equal(auto, 100, 'auto도 스케치로 판단해 선을 뺀다');
  const autoPhoto = structureScore(photo, photo, 32, 32, { cleanSource: 'auto' });
  assert.equal(autoPhoto, 100, '사진 원본은 auto여도 그대로 비교한다');
  // 기본(옵션 없음)은 종전 동작 — 선을 빼지 않는다
  assert.equal(structureScore(sketch, photo, 32, 32), plain);
});
