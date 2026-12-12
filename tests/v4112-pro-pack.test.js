// v41.12 — 프로 단계(텍스트 검출+SAM2 · 깊이 DA3 · 원본 톤 맞춤 · 조명 다시 입히기)
//   2026-12-11 조사에서 "당장 붙일 가치 있음"으로 확정된 4종. 전부 상업 라이선스 확인분만:
//   GroundingDINO(Apache-2.0)/SAM 2.1(Apache-2.0)/ComfyUI-Grounding 팩(MIT),
//   Depth Anything 3 Small·Base(Apache-2.0)/노드팩(MIT), KJNodes ColorMatchV2(color-matcher),
//   dx8152 Relight LoRA(Apache-2.0, HF 원본 카드 확인).
//   원칙: PC 에 깔린 것만 켜지고(감지 기반), 없으면 기존 그래프와 완전히 같아야 한다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildOhuWorkflow } from '../lib/samdo/comfy-workflow.js';
import { buildQwenWorkflow, QWEN_MODELS } from '../lib/samdo/comfy-qwen.js';
import { proStages, ultraStages, buildEngineWorkflow } from '../lib/samdo/comfyui.js';

const ofType = (g, t) => Object.entries(g).filter(([, n]) => n.class_type === t);
function checkRefs(g) {
  for (const [id, n] of Object.entries(g)) for (const [k, v] of Object.entries(n.inputs)) {
    if (Array.isArray(v)) assert.ok(g[v[0]], id + '.' + k + ' → 없는 노드 ' + v[0]);
  }
}
const MAT = [{ image: 'floor.png', name: '오크 강마루', category: '바닥재', region: 'floor' }];

/* ── 감지 ─────────────────────────────────────────────── */

const fakeInfo = {
  DownloadAndLoadDepthAnythingV3Model: { input: { required: { model: [['da3_base.safetensors', 'da3_small.safetensors', 'da3_large.safetensors']] } } },
  DepthAnything_V3: {},
  GroundingModelLoader: { input: { required: { model: [['Florence-2: Base (0.23B params)', 'GroundingDINO: SwinT OGC (694MB)']] } } },
  GroundingDetector: {},
  DownLoadSAM2Model: { input: { required: { model: [['sam2.1_hiera_base_plus.safetensors', 'sam2.1_hiera_large.safetensors']] } } },
  Sam2Segment: {},
  ColorMatchV2: {},
  LCToneMatch: {},
  LoraLoaderModelOnly: { input: { required: { lora_name: [[QWEN_MODELS.lightning, QWEN_MODELS.relight]] } } }
};

test('proStages — 실제 선택지 문자열을 집어 온다 (Small 우선 · SwinT 우선 · base_plus 우선)', () => {
  const p = proStages(fakeInfo);
  assert.equal(p.da3Model, 'da3_small.safetensors');
  assert.equal(p.groundingModel, 'GroundingDINO: SwinT OGC (694MB)');
  assert.equal(p.sam2Model, 'sam2.1_hiera_base_plus.safetensors');
  assert.equal(p.colorMatch, true);
  assert.equal(p.toneMatch, true);
});

test('proStages — 팩이 없으면 전부 빈 값', () => {
  assert.deepEqual(proStages({}), { da3Model: null, groundingModel: null, sam2Model: null, colorMatch: false, toneMatch: false });
  assert.deepEqual(proStages(null), { da3Model: null, groundingModel: null, sam2Model: null, colorMatch: false, toneMatch: false });
});

test('proStages — DA3 Large 만 있으면 쓰지 않는다 (CC BY-NC 회피)', () => {
  const p = proStages({
    DownloadAndLoadDepthAnythingV3Model: { input: { required: { model: [['da3_large.safetensors']] } } },
    DepthAnything_V3: {}
  });
  assert.equal(p.da3Model, null);
});

test('ultraStages — Relight LoRA 파일이 있으면 relight 감지', () => {
  const st = ultraStages(fakeInfo, {});
  assert.equal(st.relight, true);
  assert.equal(st.lightMigration, false);
});

/* ── SDXL: DA3 깊이 ──────────────────────────────────── */

test('SDXL — depthV3Model 이 있으면 DA3 체인, 없으면 기존 V2 그대로', () => {
  const withV3 = buildOhuWorkflow({ source: 's.png', quality: 'high', seed: 3, depthV3Model: 'da3_small.safetensors', materials: [] });
  checkRefs(withV3.prompt);
  assert.equal(ofType(withV3.prompt, 'DepthAnything_V3').length, 1);
  assert.equal(ofType(withV3.prompt, 'DepthAnythingV2Preprocessor').length, 0);
  const v3 = ofType(withV3.prompt, 'DepthAnything_V3')[0][1].inputs;
  assert.equal(v3.normalization_mode, 'V2-Style');
  assert.equal(withV3.prompt[v3.da3_model[0]].inputs.model, 'da3_small.safetensors');
  assert.equal(withV3.info.depthV3, true);

  const plain = buildOhuWorkflow({ source: 's.png', quality: 'high', seed: 3, materials: [] });
  assert.equal(ofType(plain.prompt, 'DepthAnythingV2Preprocessor').length, 1);
  assert.equal(ofType(plain.prompt, 'DepthAnything_V3').length, 0);
  assert.equal(plain.info.depthV3, false);
});

/* ── SDXL: 텍스트 검출 마스크 ─────────────────────────── */

test('SDXL — grounded 소스: 영역마다 검출→SAM2 마스크, OHURegionMask·OneFormer 없음', () => {
  const b = buildOhuWorkflow({ source: 's.png', quality: 'high', seed: 3, maskSource: 'grounded',
    groundingModel: 'GroundingDINO: SwinT OGC (694MB)', sam2Model: 'sam2.1_hiera_base_plus.safetensors', materials: MAT });
  checkRefs(b.prompt);
  assert.equal(b.info.maskSource, 'grounded');
  assert.equal(ofType(b.prompt, 'Sam2Segment').length >= 1, true);
  assert.equal(ofType(b.prompt, 'GroundingDetector')[0][1].inputs.prompt, 'floor');
  assert.equal(ofType(b.prompt, 'OHURegionMask').length, 0);
  assert.equal(ofType(b.prompt, 'OneFormer-ADE20K-SemSegPreprocessor').length, 0);
  /* 로더는 한 번씩만 */
  assert.equal(ofType(b.prompt, 'GroundingModelLoader').length, 1);
  assert.equal(ofType(b.prompt, 'DownLoadSAM2Model').length, 1);
  assert.equal(ofType(b.prompt, 'DownLoadSAM2Model')[0][1].inputs.segmentor, 'single_image');
});

/* ── SDXL: 원본 톤 맞춤 ──────────────────────────────── */

test('SDXL — colorMatch 가 켜지면 저장 바로 앞에 ColorMatchV2 (mkl · 0.6 · 참조=원본)', () => {
  const b = buildOhuWorkflow({ source: 's.png', quality: 'high', seed: 3, colorMatch: true, materials: [] });
  checkRefs(b.prompt);
  const cm = ofType(b.prompt, 'ColorMatchV2');
  assert.equal(cm.length, 1);
  assert.equal(cm[0][1].inputs.method, 'mkl');
  assert.equal(cm[0][1].inputs.strength, 0.6);
  const save = ofType(b.prompt, 'SaveImage')[0][1];
  assert.equal(save.inputs.images[0], cm[0][0], '저장은 ColorMatch 출력을 받는다');
  assert.equal(b.info.colorMatch, true);

  const plain = buildOhuWorkflow({ source: 's.png', quality: 'high', seed: 3, materials: [] });
  assert.equal(ofType(plain.prompt, 'ColorMatchV2').length, 0);
});

/* ── Qwen: 조명 다시 입히기 ──────────────────────────── */

test('Qwen — 감지+토글이 둘 다 있을 때만 Relight 패스가 붙는다', () => {
  const on = buildQwenWorkflow({ source: 's.png', quality: 'high', seed: 5, stages: { relight: true }, relight: true, materials: [] });
  checkRefs(on.prompt);
  assert.ok(on.info.ultraStages.includes('relight'));
  const lora = ofType(on.prompt, 'LoraLoaderModelOnly').map(([, n]) => n.inputs.lora_name);
  assert.ok(lora.includes(QWEN_MODELS.relight));
  const enc = ofType(on.prompt, 'TextEncodeQwenImageEditPlus').map(([, n]) => n.inputs.prompt).join(' ');
  assert.match(enc, /重新照明/);
  /* 순서 확인: SaveImage ← 카메라 마감 ← 조명 보정 ← Relight 디코드 (Relight 는 조명 보정보다 앞) */
  const save = ofType(on.prompt, 'SaveImage')[0][1];
  const cf = on.prompt[save.inputs.images[0]];
  assert.equal(cf.class_type, 'OHUCameraFinish');
  const la = on.prompt[cf.inputs.image[0]];
  assert.equal(la.class_type, 'OHULightAdjust');
  const rd = on.prompt[la.inputs.image[0]];
  assert.equal(rd.class_type, 'VAEDecode', '조명 보정의 입력이 Relight 패스 결과다');

  const noToggle = buildQwenWorkflow({ source: 's.png', quality: 'high', seed: 5, stages: { relight: true }, materials: [] });
  assert.ok(!noToggle.info.ultraStages.includes('relight'), '토글이 없으면 감지돼도 붙지 않는다');
  const noStage = buildQwenWorkflow({ source: 's.png', quality: 'high', seed: 5, relight: true, materials: [] });
  assert.ok(!noStage.info.ultraStages.includes('relight'), '파일이 없으면 토글이 있어도 붙지 않는다');
});

/* ── 엔진 경유 ───────────────────────────────────────── */

test('buildEngineWorkflow — SDXL 에 프로 감지값이 그대로 전달된다', () => {
  const b = buildEngineWorkflow({ engine: 'sdxl', quality: 'high', sourceName: 's.png', seed: 3,
    depthV3Model: 'da3_small.safetensors', colorMatch: true, maskSource: 'oneformer', materials: [] });
  assert.equal(b.depthV3, true);
  assert.equal(b.colorMatch, true);
  assert.ok(b.pipeline.some((x) => x.includes('DA3')));
});
