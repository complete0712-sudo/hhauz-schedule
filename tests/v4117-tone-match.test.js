// v41.17 — 원본 톤 맞춤(LC Tone Match, MIT · 모델 없음 · 주파수 분리)
//   LC123 팩의 LCToneMatch: refined 이미지의 고주파 디테일은 유지하고
//   원본의 넓은 톤·조명만 입힌다. 참조는 원본을 최종 크기로 맞춰 쓴다
//   (크기가 다르면 톤이 번진다). 감지(proStages) 기반으로 켜진다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildOhuWorkflow } from '../lib/samdo/comfy-workflow.js';
import { buildQwenWorkflow } from '../lib/samdo/comfy-qwen.js';
import { proStages, buildEngineWorkflow } from '../lib/samdo/comfyui.js';

const ofType = (g, t) => Object.entries(g).filter(([, n]) => n.class_type === t);
function checkRefs(g) {
  for (const [id, n] of Object.entries(g)) for (const [k, v] of Object.entries(n.inputs)) {
    if (Array.isArray(v)) assert.ok(g[v[0]], id + '.' + k + ' → 없는 노드 ' + v[0]);
  }
}

/* ── 감지 ─────────────────────────────────────────────── */

test('proStages — LCToneMatch 가 있으면 toneMatch 감지, 없으면 끔', () => {
  assert.equal(proStages({ LCToneMatch: {} }).toneMatch, true);
  assert.equal(proStages({}).toneMatch, false);
  assert.equal(proStages(null).toneMatch, false);
});

/* ── SDXL ─────────────────────────────────────────────── */

test('SDXL — toneMatch 가 켜지면 저장 바로 앞에 LCToneMatch (참조=원본·최종 크기 맞춤)', () => {
  const b = buildOhuWorkflow({ source: 's.png', quality: 'high', seed: 3, toneMatch: true, materials: [] });
  checkRefs(b.prompt);
  const tm = ofType(b.prompt, 'LCToneMatch');
  assert.equal(tm.length, 1);
  const inp = tm[0][1].inputs;
  assert.equal(inp.tone_match, 0.85);
  assert.equal(inp.refinement_strength, 0.55);
  assert.equal(inp.detail_radius, 32);
  assert.equal(inp.split, 'guided (no halos)');
  /* 참조는 원본을 최종 크기(고화질 hiresScale 1.5배)로 맞춘다.
     참조 원본은 condImg — 다운라이트 기본 켬이라 OHUDownlight 출력이다 */
  const refNode = b.prompt[inp.reference[0]];
  assert.equal(refNode.class_type, 'ImageScaleBy');
  assert.equal(refNode.inputs.scale_by, 1.5);
  assert.equal(b.prompt[refNode.inputs.image[0]].class_type, 'OHUDownlight');
  const save = ofType(b.prompt, 'SaveImage')[0][1];
  assert.equal(save.inputs.images[0], tm[0][0], '저장은 ToneMatch 출력을 받는다');
  assert.equal(b.info.toneMatch, true);

  const plain = buildOhuWorkflow({ source: 's.png', quality: 'high', seed: 3, materials: [] });
  assert.equal(ofType(plain.prompt, 'LCToneMatch').length, 0);
  assert.equal(plain.info.toneMatch, false);
});

test('SDXL — toneMatchParams 로 수치 재정의', () => {
  const b = buildOhuWorkflow({ source: 's.png', quality: 'high', seed: 3, toneMatch: true,
    toneMatchParams: { toneMatch: 0.7, detailRadius: 48 }, materials: [] });
  const inp = ofType(b.prompt, 'LCToneMatch')[0][1].inputs;
  assert.equal(inp.tone_match, 0.7);
  assert.equal(inp.detail_radius, 48);
  assert.equal(inp.refinement_strength, 0.55, '안 준 값은 기본값');
});

test('SDXL — 초고화질(finalLongSide)에서는 참조 배율도 최종 크기를 따른다', () => {
  const b = buildOhuWorkflow({ source: 's.png', quality: 'ultra', size: { width: 1600, height: 1200 }, seed: 3, toneMatch: true, materials: [] });
  checkRefs(b.prompt);
  const inp = ofType(b.prompt, 'LCToneMatch')[0][1].inputs;
  const refNode = b.prompt[inp.reference[0]];
  assert.equal(refNode.class_type, 'ImageScaleBy');
  assert.ok(refNode.inputs.scale_by > 2.6 && refNode.inputs.scale_by < 2.7, '최종 배율 ≈2.66, 실제값 ' + refNode.inputs.scale_by);
});

/* ── Qwen ─────────────────────────────────────────────── */

test('Qwen — toneMatch 가 켜지면 저장 바로 앞에 LCToneMatch (참조=원본·최종 배율)', () => {
  const b = buildQwenWorkflow({ source: 's.png', quality: 'xhigh', variant: 'fp8', size: { width: 1600, height: 1200 }, seed: 1, toneMatch: true });
  checkRefs(b.prompt);
  const tm = ofType(b.prompt, 'LCToneMatch');
  assert.equal(tm.length, 1);
  const inp = tm[0][1].inputs;
  assert.equal(inp.tone_match, 0.85);
  assert.equal(inp.split, 'guided (no halos)');
  const refNode = b.prompt[inp.reference[0]];
  assert.equal(refNode.class_type, 'ImageScaleBy');
  /* xhigh 최종 배율 = finalLongSide 3072 / long1MP(1600×1200) ≈ 2.6604 */
  assert.ok(Math.abs(refNode.inputs.scale_by - 2.6604) < 0.0001, '최종 배율 ≈2.6604, 실제값 ' + refNode.inputs.scale_by);
  /* v41.24 — 참조는 1MP 맞춤(FluxKontextImageScale)을 먼저 거쳐 결과와 같은 자름·비율이 된다.
     그 앞이 다운라이트 처리된 원본(seeded) — 원본(src)을 그대로 쓰면 노란 마커가 저주파 색으로
     스며들어 빛나는 구가 되살아난다 (15차 실증) */
  const tmBase = b.prompt[refNode.inputs.image[0]];
  assert.equal(tmBase.class_type, 'FluxKontextImageScale');
  assert.equal(b.prompt[tmBase.inputs.image[0]].class_type, 'OHUDownlight');
  const save = ofType(b.prompt, 'SaveImage')[0][1];
  assert.equal(save.inputs.images[0], tm[0][0], '저장은 ToneMatch 출력을 받는다');
  assert.equal(b.info.toneMatch, true);

  const plain = buildQwenWorkflow({ source: 's.png', quality: 'xhigh', variant: 'fp8', seed: 1 });
  assert.equal(ofType(plain.prompt, 'LCToneMatch').length, 0);
  assert.equal(plain.info.toneMatch, false);
});

test('Qwen — toneMatchParams 로 detail_radius 재정의 (고해상도는 64)', () => {
  const b = buildQwenWorkflow({ source: 's.png', quality: 'xhigh', variant: 'fp8', seed: 1, toneMatch: true, toneMatchParams: { detailRadius: 64 } });
  assert.equal(ofType(b.prompt, 'LCToneMatch')[0][1].inputs.detail_radius, 64);
});

/* ── 엔진 경유 ───────────────────────────────────────── */

test('buildEngineWorkflow — SDXL·Qwen 모두 toneMatch 가 그대로 전달된다', () => {
  const s = buildEngineWorkflow({ engine: 'sdxl', quality: 'high', sourceName: 's.png', seed: 3, toneMatch: true, materials: [] });
  assert.equal(s.toneMatch, true);
  assert.ok(s.pipeline.some((x) => x.includes('원본 톤 맞춤(LC)')));
  const q = buildEngineWorkflow({ engine: 'qwen', quality: 'high', sourceName: 's.png', seed: 3, toneMatch: true, materials: [] });
  assert.equal(q.toneMatch, true);
  assert.ok(q.pipeline.some((x) => x.includes('원본 톤 맞춤(LC)')));
});
