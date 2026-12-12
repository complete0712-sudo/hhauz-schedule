// v41.2 — 울트라 실사 단계(실사 LoRA · Z-Image 사진 질감 · SeedVR2 확대 · 카메라 마감)
//   갈라진 v40.84 개발본의 v4084-ultra-real.test.js 를 현행 API 로 이식했다.
//   차이: ④ 마감은 OHUPhotoFinish 가 아니라 현행 OHUCameraFinish(v40.89)이고,
//   단계 기록은 info.stages(A~E)와 분리된 info.ultraStages 로 남는다.
//   깔린 단계만 자동으로 켜지고, 그래프 연결·입력 이름이 공식 템플릿과 맞는지 확인한다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startMockComfy } from './helpers/mock-comfyui.mjs';
import { buildQwenWorkflow, QWEN_MODELS } from '../lib/samdo/comfy-qwen.js';
import { testConnection, pickEngine, buildEngineWorkflow, ultraStages } from '../lib/samdo/comfyui.js';

const ofType = (g, t) => Object.entries(g).filter(([, n]) => n.class_type === t);
const ALL = { realLora: true, zimage: true, seedvr2: true, finish: true };
function checkRefs(g) {
  for (const [id, n] of Object.entries(g)) for (const [k, v] of Object.entries(n.inputs)) {
    if (Array.isArray(v)) assert.ok(g[v[0]], id + '.' + k + ' → 없는 노드 ' + v[0]);
  }
}
/* 마지막 SaveImage 에서 거꾸로 두 칸 */
function chainBack(g) {
  const save = ofType(g, 'SaveImage')[0][1];
  const a = g[save.inputs.images[0]];
  const b = a.inputs.image ? g[a.inputs.image[0]] : null;
  return [a.class_type, b ? b.class_type : ''];
}

test('모든 단계 — Qwen(+실사 LoRA) → Z-Image 질감 → SeedVR2 → 조명 보정 → 카메라 마감 순서', () => {
  const b = buildQwenWorkflow({ source: 's.png', quality: 'high', seed: 5, stages: ALL,
    materials: [{ image: 'f.png', name: '오크 강마루', category: '바닥재' }] });
  const g = b.prompt;
  checkRefs(g);
  assert.deepEqual(b.info.ultraStages, ['realLora', 'zimage', 'seedvr2', 'finish']);
  /* A~E 단계 기록도 함께: Z-Image 가 C 단계를 채우고, 단계 노드 수 합 = 전체 노드 수 */
  const stageKeys = b.info.stages.map((s) => s.key);
  assert.ok(stageKeys.indexOf('C') >= 0, 'Z-Image 질감 패스가 C 단계로 잡힌다');
  assert.equal(b.info.stages.reduce((a, s) => a + s.nodes, 0), Object.keys(g).length, '단계 노드 수 합 = 전체 노드 수');
  /* ① 실사 LoRA — Lightning 다음, 0.8, 지시문 첫머리 공식 형식 */
  const loras = ofType(g, 'LoraLoaderModelOnly').map(([, n]) => n.inputs);
  assert.deepEqual(loras.map((l) => l.lora_name), [QWEN_MODELS.lightning, QWEN_MODELS.realLora]);
  assert.equal(loras[1].strength_model, 0.8);
  assert.match(ofType(g, 'TextEncodeQwenImageEditPlus')[0][1].inputs.prompt, /^change the picture 1 to realistic photograph\./);
  /* ② Z-Image — 템플릿 값: lumina2 · shift 3 · 8스텝 · CFG 1 · res_multistep · Canny 0.1/0.32 */
  assert.equal(ofType(g, 'CLIPLoader').find(([, n]) => n.inputs.clip_name === QWEN_MODELS.zClip)[1].inputs.type, 'lumina2');
  const cn = ofType(g, 'QwenImageDiffsynthControlnet')[0][1].inputs;
  assert.equal(g[cn.model[0]].inputs.unet_name, QWEN_MODELS.zUnet);
  assert.equal(g[cn.model_patch[0]].inputs.name, QWEN_MODELS.zControl);
  assert.equal(g[cn.image[0]].class_type, 'Canny');
  assert.deepEqual([g[cn.image[0]].inputs.low_threshold, g[cn.image[0]].inputs.high_threshold], [0.1, 0.32]);
  const zks = ofType(g, 'KSampler').find(([, n]) => n.inputs.sampler_name === 'res_multistep')[1].inputs;
  assert.deepEqual([zks.steps, zks.cfg, zks.denoise], [8, 1, 0.32]);
  assert.equal(g[zks.negative[0]].class_type, 'ConditioningZeroOut');
  /* ③ SeedVR2 — 원스텝, 타일 인코드·디코드, 조건 노드 두 출력 */
  const sks = ofType(g, 'KSampler').find(([, n]) => g[n.inputs.positive[0]].class_type === 'SeedVR2Conditioning')[1].inputs;
  assert.deepEqual([sks.steps, sks.cfg, sks.denoise], [1, 1, 1]);
  assert.deepEqual([sks.positive[1], sks.negative[1]], [0, 1]);
  assert.equal(ofType(g, 'ImageUpscaleWithModel').length, 0, 'SeedVR2 가 있으면 RealESRGAN 은 쓰지 않는다');
  assert.equal(ofType(g, 'ImageScaleBy')[0][1].inputs.scale_by, 1.5);
  /* 순서 — 저장 ← 카메라 마감(OHUCameraFinish) ← 조명 보정 ← SeedVR2 ← … ← Z-Image ← Qwen */
  const order = chainBack(g);
  assert.deepEqual(order.slice(0, 2), ['OHUCameraFinish', 'OHULightAdjust']);
  const lightAdj = ofType(g, 'OHULightAdjust')[0][1];
  assert.equal(g[lightAdj.inputs.image[0]].class_type, 'SeedVR2PostProcessing');
  /* SeedVR2 가 키우는 그림 = Z-Image 결과, Z-Image 가 다듬는 그림 = Qwen 결과 */
  const post = ofType(g, 'SeedVR2PostProcessing')[0][1].inputs;
  const resized = g[post.original_resized_images[0]];
  const zdec = g[resized.inputs.image[0]];
  assert.equal(g[zdec.inputs.samples[0]].inputs.sampler_name, 'res_multistep');
  const zlat = g[g[zdec.inputs.samples[0]].inputs.latent_image[0]];
  const qdec = g[zlat.inputs.pixels[0]];
  assert.equal(g[qdec.inputs.samples[0]].inputs.sampler_name, 'euler', 'Z-Image 는 Qwen 결과를 다듬는다');
});

test('단계가 없으면 울트라 노드는 붙지 않는다(확대는 RealESRGAN, 마감은 기본 카메라 후처리)', () => {
  const b = buildQwenWorkflow({ source: 's.png', quality: 'high', seed: 5 });
  assert.deepEqual(b.info.ultraStages, []);
  assert.equal(ofType(b.prompt, 'ImageUpscaleWithModel').length, 1);
  assert.equal(ofType(b.prompt, 'SeedVR2Preprocess').length, 0);
  assert.equal(ofType(b.prompt, 'QwenImageDiffsynthControlnet').length, 0);
  /* 카메라 후처리 노드 자체는 v40.89 기본 동작이라 그대로 있다 — 울트라 'finish' 로 기록만 안 될 뿐 */
  assert.equal(ofType(b.prompt, 'OHUCameraFinish').length, 1);
  assert.ok(!/change the picture 1/.test(ofType(b.prompt, 'TextEncodeQwenImageEditPlus')[0][1].inputs.prompt));
  /* 기본 화질: 확대 없음 → SeedVR2 도 안 붙는다, 마감만 */
  const m = buildQwenWorkflow({ source: 's.png', quality: 'medium', seed: 5, stages: ALL });
  assert.equal(ofType(m.prompt, 'SeedVR2Preprocess').length, 0);
  assert.deepEqual(m.info.ultraStages, ['realLora', 'zimage', 'finish']);
});

test('감지 — 깔린 단계만 켜지고 빠진 것을 이름으로 알려 준다', async () => {
  const some = await startMockComfy({ qwen: 'gguf', ultra: ['realLora', 'finish'] });
  const all = await startMockComfy({ qwen: 'fp8', ultra: true });
  try {
    const t = await testConnection(some.url);
    assert.equal(t.qwen.ready, true);
    assert.equal(t.qwen.stages.realLora, true);
    assert.equal(t.qwen.stages.zimage, false);
    assert.ok(t.qwen.stages.missing.zimage.indexOf(QWEN_MODELS.zUnet) >= 0);
    assert.ok(t.qwen.stages.missing.seedvr2.some((m) => /SeedVR2 노드/.test(m)));
    assert.deepEqual(t.qwen.workflowIssues, []);
    const p = await pickEngine(some.url, 'auto');
    /* v41.12 — stageFlags 에 relight · lightMigration 이 늘었다(둘 다 미설치라 false) */
    /* v41.24 — 막 걷기(autoLevels)도 stageFlags 에 늘었다(미설치라 false) */
    assert.deepEqual(p.stages, { realLora: true, zimage: false, seedvr2: false, finish: true, relight: false, lightMigration: false, lineClean: false, autoLevels: false, refLatent: false });
    const ta = await testConnection(all.url);
    assert.deepEqual([ta.qwen.stages.realLora, ta.qwen.stages.zimage, ta.qwen.stages.seedvr2, ta.qwen.stages.finish], [true, true, true, true]);
    assert.deepEqual(ta.qwen.workflowIssues, [], '전 단계 그래프가 PC 노드 입력과 맞아야 한다');
    const pa = await pickEngine(all.url, 'auto');
    const w = buildEngineWorkflow({ engine: 'qwen', variant: pa.variant, stages: pa.stages, quality: 'xhigh', srcWidth: 1600, srcHeight: 1200, seed: 1 });
    assert.deepEqual(w.ultraStageLabels, ['실사 LoRA', 'Z-Image 사진 질감', 'SeedVR2 확대', '카메라 마감']);
    assert.ok(w.pipeline.some((x) => /^③ SeedVR2 3072px$/.test(x)));
    assert.equal(ultraStages({}, QWEN_MODELS).finish, false);
  } finally { await some.close(); await all.close(); }
});
