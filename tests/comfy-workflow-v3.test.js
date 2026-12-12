// 대표님이 #42811 로 주신 v3 패키지의 시험 그대로 (ohu-render/tests/comfy-workflow.test.js).
// 그래프 생성기(lib/samdo/comfy-workflow.js)를 한 글자도 바꾸지 않고 앱에 넣었으므로,
// 대표님 시험도 그대로 통과해야 한다 — 분류, 없는 노드·출력 참조, 순환, 영역 마스크 재사용, tile 2차, 초고화질 3072px.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildOhuWorkflow, classifyMaterial, REGIONS } from '../lib/samdo/comfy-workflow.js';

// 노드 종류별 출력 개수 (연결 검사용)
const OUTPUTS = {
  CheckpointLoaderSimple: 3, LoadImage: 2, ImageScaleToTotalPixels: 1, CLIPTextEncode: 1,
  DepthAnythingV2Preprocessor: 1, CannyEdgePreprocessor: 1, ControlNetLoader: 1, SetUnionControlNetType: 1,
  ControlNetApplyAdvanced: 2, IPAdapterUnifiedLoader: 2, IPAdapterAdvanced: 1,
  'OneFormer-ADE20K-SemSegPreprocessor': 1, ImageColorToMask: 1, MaskComposite: 1, GrowMask: 1,
  VAEEncode: 1, KSampler: 1, VAEDecode: 1, UpscaleModelLoader: 1, ImageUpscaleWithModel: 1,
  ImageScaleBy: 1, SaveImage: 0,
  // v4 (v40.82~) — O:HU 영역 마스크 노드 · 인페인팅 · 합성
  OHURegionMask: 3, DifferentialDiffusion: 1, InpaintModelConditioning: 3, ImageCompositeMasked: 1,
  // v40.85 — 다운라이트 · 조명 보정 · 각도 재투영
  OHUDownlight: 3, OHULightAdjust: 1, OHUReprojectView: 2,
  // v40.89 — 카메라 후처리
  OHUCameraFinish: 1,
  // v41.12 — 원본 톤 맞춤
  ColorMatchV2: 1,
  // v41.17 — 원본 톤 맞춤(LC Tone Match)
  LCToneMatch: 1,
  // v41.1 — 합성 검사(출력: image · report)
  OHUCompositeGuard: 2,
};

function checkGraph(g) {
  for (const [id, node] of Object.entries(g)) {
    assert.ok(node.class_type in OUTPUTS, `모르는 노드 ${node.class_type}`);
    for (const [k, v] of Object.entries(node.inputs)) {
      if (!Array.isArray(v)) continue;
      const [ref, idx] = v;
      assert.ok(g[ref], `${id}.${k} → 없는 노드 ${ref}`);
      assert.ok(idx < OUTPUTS[g[ref].class_type], `${id}.${k} → ${ref} 출력 ${idx} 없음`);
    }
  }
  // 순환 없음
  const seen = new Set(), stack = new Set();
  const dfs = (id) => {
    if (stack.has(id)) throw new Error('순환 ' + id);
    if (seen.has(id)) return;
    stack.add(id);
    for (const v of Object.values(g[id].inputs)) if (Array.isArray(v)) dfs(v[0]);
    stack.delete(id); seen.add(id);
  };
  Object.keys(g).forEach(dfs);
}
const byType = (g, t) => Object.values(g).filter((n) => n.class_type === t);

test('마감재 분류', () => {
  assert.equal(classifyMaterial({ category: '바닥재', name: '오크 헤링본 강마루' }), 'floor');
  assert.equal(classifyMaterial({ name: 'LX 실크벽지 화이트' }), 'wall');
  assert.equal(classifyMaterial({ category: '주방가구', name: '무광 화이트 하부장' }), 'cabinet');
  assert.equal(classifyMaterial({ name: '세라믹 상판' }), 'counter');
  assert.equal(classifyMaterial({ name: '3연동 중문' }), 'door');
  assert.equal(classifyMaterial({ name: '천장 도장' }), 'ceiling');
  assert.equal(classifyMaterial({ name: '포인트 조명' }), null);
  assert.equal(classifyMaterial({ name: '아무거나', region: 'wall' }), 'wall');
});

test('자재 없음: 세그먼트 없이 기본 그래프', () => {
  const { prompt } = buildOhuWorkflow({ source: 's.png', seed: 1 });
  checkGraph(prompt);
  assert.equal(byType(prompt, 'IPAdapterAdvanced').length, 0);
  assert.equal(byType(prompt, 'OneFormer-ADE20K-SemSegPreprocessor').length, 0);
  assert.equal(byType(prompt, 'KSampler')[0].inputs.denoise, 0.9);
});

test('자재 3개: 영역 마스크가 각자 붙음, 같은 영역 마스크는 재사용', () => {
  const { prompt, info } = buildOhuWorkflow({
    source: 's.png', mode: 'structure', seed: 7,
    materials: [
      { image: 'm1.png', category: '바닥재', name: '오크 헤링본 강마루' },
      { image: 'm2.png', name: '실크벽지 웜그레이' },
      { image: 'm3.png', name: '포세린 바닥타일 600각' },
      { image: 'm4.png', name: '포인트 조명' },
    ],
  });
  checkGraph(prompt);
  assert.equal(byType(prompt, 'OneFormer-ADE20K-SemSegPreprocessor').length, 1);
  // v4 — 영역 마스크는 OHURegionMask 한 노드가 만들고, 같은 영역은 재사용한다
  const masks = byType(prompt, 'OHURegionMask');
  assert.equal(masks.length, 2, '바닥·벽 두 영역만');
  assert.deepEqual(masks.map((m) => m.inputs.region).sort(), ['floor', 'wall']);
  const ips = byType(prompt, 'IPAdapterAdvanced');
  assert.equal(ips.length, 4 + 2, '자재 4장 + 영역별 재그리기 2개');
  assert.equal(ips.filter((n) => n.inputs.attn_mask).length, 3);
  assert.deepEqual(info.materials.map((m) => m.region), ['floor', 'wall', 'floor', null]);
  assert.equal(byType(prompt, 'KSampler')[0].inputs.denoise, 0.75);
  assert.match(info.positive, /floor: 오크 헤링본 강마루/);
  // 1차·2차 샘플러 모두 마지막 IP-Adapter 모델을 씀
  const lastIp = Object.entries(prompt).filter(([, n]) => n.class_type === 'IPAdapterAdvanced' && n._meta.title.startsWith('자재 ')).pop()[0];
  const mainSamplers = Object.entries(prompt).filter(([, n]) => n.class_type === 'KSampler' && /1차 실사화|2차 디테일/.test(n._meta.title));
  assert.equal(mainSamplers.length, 2);
  for (const [, ks] of mainSamplers) assert.equal(ks.inputs.model[0], lastIp);
  // v4 — 영역별 재그리기: 영역마다 한 번, 부드러운 마스크(출력 1)로 마스크 밖은 1차 결과 유지
  assert.deepEqual(info.inpainted, ['floor', 'wall']);
  const inpaints = byType(prompt, 'InpaintModelConditioning');
  assert.equal(inpaints.length, 2);
  for (const ic of inpaints) {
    assert.equal(prompt[ic.inputs.mask[0]].class_type, 'OHURegionMask');
    assert.equal(ic.inputs.mask[1], 1, '부드러운 마스크(soft_mask) 출력');
  }
  /* v41.1 — 합성은 기본으로 합성 검사 노드(OHUCompositeGuard)가 맡는다 */
  assert.equal(byType(prompt, 'OHUCompositeGuard').length, 2);
  assert.equal(byType(prompt, 'ImageCompositeMasked').length, 0);
  // 바닥 영역 마스크는 floor + rug 두 색을 다 잡는다
  assert.equal(REGIONS.floor.colors.length, 2);
});

test('2차는 tile ControlNet 을 거침', () => {
  const { prompt } = buildOhuWorkflow({ source: 's.png', seed: 1 });
  const [, s2] = byType(prompt, 'KSampler');
  const cond = prompt[s2.inputs.positive[0]];
  assert.equal(cond.class_type, 'ControlNetApplyAdvanced');
  assert.equal(prompt[cond.inputs.control_net[0]].inputs.type, 'tile');
});

test('초고화질: 최종 긴 변 3072', () => {
  const { prompt } = buildOhuWorkflow({ source: 's.png', quality: 'ultra', size: { width: 1600, height: 1200 }, seed: 1 });
  checkGraph(prompt);
  const scales = byType(prompt, 'ImageScaleBy');
  const last = scales[scales.length - 1].inputs.scale_by;
  const long1MP = Math.sqrt(1e6 * 1600 / 1200);
  const finalLong = long1MP * 1.75 * 4 * last;
  assert.ok(Math.abs(finalLong - 3072) < 3, `final ${finalLong}`);
});

test('요청 문구 줄바꿈·길이 정리, 잘못된 입력 거절', () => {
  const { info } = buildOhuWorkflow({ source: 's.png', extra: '창가에\n화분 추가', remove: 'x'.repeat(1000) });
  assert.match(info.positive, /창가에 화분 추가/);
  assert.ok(info.negative.length < 1000);
  assert.throws(() => buildOhuWorkflow({}), /source/);
  assert.throws(() => buildOhuWorkflow({ source: 'a', mode: 'x' }), /모드/);
});
