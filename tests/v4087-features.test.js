// v40.87 — 기능 묶음: 영역 % 표시 · 파라미터 대조 · 적용값 요약 · 창문/자연광 인식 ·
//           스케일 추정→반경 환산 · 구조 일치율 검수 · 자재 질감 인식
//
// 전부 fail-soft 가 원칙: 정보가 없으면 기존 동작 그대로, 새 표시만 조용히 빠진다.
import test from 'node:test';
import assert from 'node:assert/strict';

const { buildWorkflow, buildEngineWorkflow, testConnection, describeRun, viewLightLine, materialPhrase, collectRegionCoverage, regionCoverageLine, downlightRadiusCheck } = await import('../lib/samdo/comfyui.js');
const { buildOhuWorkflow, normalizeViewLight, DOWNLIGHT_RADIUS_DEFAULT } = await import('../lib/samdo/comfy-workflow.js');
const { normalizeScene, sceneLine, sceneForSdxl, daylightNoteOf } = await import('../lib/samdo/scene.js');
const { buildQwenWorkflow } = await import('../lib/samdo/comfy-qwen.js');
const { textureOfMaterial, texturePhraseEn, texturePhraseKo } = await import('../lib/samdo/texture.js');
const { estimateRoomScale, downlightRadiusForScale } = await import('../lib/samdo/scale.js');
const { structureScore, edgeMap } = await import('../lib/samdo/structure.js');
const { startMockComfy } = await import('./helpers/mock-comfyui.mjs');
const { getHistory } = await import('../lib/samdo/comfyui.js');

const ofType = (g, t) => Object.entries(g).filter(([, n]) => n.class_type === t);

/* ============================================================ 7) 자재 질감 인식 */

test('질감 — 마감·거침·결 방향을 글자에서 뽑고, 단서가 없으면 비어 있다', () => {
  assert.equal(textureOfMaterial({ name: '포세린 폴리싱 타일 600각' }).finishKo, '폴리싱');
  assert.equal(textureOfMaterial({ name: '무광 강마루' }).finishKo, '무광');
  assert.equal(textureOfMaterial({ name: '고광택 하이그로시 도어' }).finishKo, '유광');
  assert.equal(textureOfMaterial({ name: '반광 새틴 페인트' }).finishKo, '반광');
  assert.equal(textureOfMaterial({ name: '매트 블랙 수전' }).finishKo, '무광');
  /* '무광' 이 '유광' 규칙에 걸리지 않는다(구체적인 규칙이 먼저) */
  assert.notEqual(textureOfMaterial({ name: '무광 타일' }).finishKo, '유광');
  const wood = textureOfMaterial({ name: '오크 원목 가로결 루버' });
  assert.equal(wood.grainKo, '가로결');
  assert.match(wood.grainEn, /horizontally/);
  assert.equal(textureOfMaterial({ name: '월넛 세로결 도어' }).grainKo, '세로결');
  assert.equal(textureOfMaterial({ name: '거친 천연석 타일' }).rough, true);
  const none = textureOfMaterial({ name: 'LX 실크벽지 웜그레이' });
  assert.deepEqual(none, { finishKo: null, finishEn: null, rough: false, grainKo: null, grainEn: null });
  assert.equal(texturePhraseEn({ name: 'LX 실크벽지 웜그레이' }), '');
  assert.equal(texturePhraseKo({ name: '무광 오크 강마루' }), '무광 · 나뭇결');
  assert.match(texturePhraseEn({ name: '무광 오크 강마루' }), /matte finish/);
});

test('질감 — materialPhrase 와 워크플로우 프롬프트에 반영되고, 단서 없으면 기존 문구 그대로', () => {
  const rows = materialPhrase([{ brand: '한솔', name: '무광 오크 강마루', surface: 'floor' }]);
  assert.match(rows[0], /matte finish/);
  const plain = materialPhrase([{ brand: 'LX', name: '실크벽지 웜그레이', surface: 'wall' }]);
  assert.ok(!/matte|gloss|grain/.test(plain[0]), '단서 없는 자재는 문구가 늘지 않는다');
  const b = buildOhuWorkflow({ source: 's.png', seed: 1, materials: [{ image: 'f.png', name: '무광 오크 강마루', category: '바닥재' }] });
  assert.match(b.info.positive, /floor: 무광 오크 강마루, matte finish/);
  assert.equal(b.info.materials[0].texture, '무광 · 나뭇결');
  const b2 = buildOhuWorkflow({ source: 's.png', seed: 1, materials: [{ image: 'w.png', name: '실크벽지 웜그레이', category: '벽지' }] });
  assert.match(b2.info.positive, /walls: 실크벽지 웜그레이,/);
  assert.equal(b2.info.materials[0].texture, '');
});

/* ============================================================ 5) 스케일 추정 → 반경 환산 */

test('스케일 — 타일 장수×600mm 로 방 폭을 추정하고 반경을 환산한다', () => {
  const s = estimateRoomScale({ tilesAcross: 6, widthPx: 1600 });
  assert.equal(s.roomWidthMm, 3600);
  assert.ok(Math.abs(s.mmPerPx - 2.25) < 1e-9);
  const r = downlightRadiusForScale({ tilesAcross: 6, widthPx: 1600, heightPx: 1200 });
  /* 웅덩이 지름 800mm / 2.25mm·px ≈ 356px, 반경 178px / 짧은 변 1200 ≈ 0.148 */
  assert.ok(Math.abs(r.radius - 0.148) < 0.002, 'radius=' + r.radius);
  assert.equal(r.roomWidthMm, 3600);
  /* 타일이 적게 보이면(작은 방) 웅덩이는 상대적으로 커진다 */
  const r2 = downlightRadiusForScale({ tilesAcross: 3, widthPx: 1600, heightPx: 1200 });
  assert.ok(r2.radius > r.radius);
  /* 범위 클램프 — 좁은 방·큰 사진이면 반경이 상한에 걸린다 */
  const r3 = downlightRadiusForScale({ tilesAcross: 2, widthPx: 6000, heightPx: 3000 });
  assert.equal(r3.radius, 0.6);
  /* 말이 안 되면 null — 부르는 쪽이 기본값을 쓴다 */
  assert.equal(downlightRadiusForScale({ tilesAcross: 0, widthPx: 1600 }), null);
  assert.equal(downlightRadiusForScale({ tilesAcross: 6, widthPx: 0 }), null);
  assert.equal(downlightRadiusForScale({}), null);
  assert.equal(estimateRoomScale({ tilesAcross: 100, widthPx: 1600 }), null, '방 폭 60m는 버린다');
});

test('스케일 — 반경이 그래프까지 흐르고, 없으면 기본 0.13', () => {
  assert.equal(DOWNLIGHT_RADIUS_DEFAULT, 0.13);
  const b = buildOhuWorkflow({ source: 's.png', seed: 1, downlightRadius: 0.21 });
  assert.equal(ofType(b.prompt, 'OHUDownlight')[0][1].inputs.radius, 0.21);
  assert.equal(b.info.downlightRadius, 0.21);
  const d = buildOhuWorkflow({ source: 's.png', seed: 1 });
  assert.equal(ofType(d.prompt, 'OHUDownlight')[0][1].inputs.radius, 0.13);
  const clamped = normalizeViewLight({ downlightRadius: 9 });
  assert.equal(clamped.downlightRadius, 0.6);
  const q = buildQwenWorkflow({ source: 's.png', seed: 1, downlightRadius: 0.18 });
  assert.equal(ofType(q.prompt, 'OHUDownlight')[0][1].inputs.radius, 0.18);
  const w = buildWorkflow({ quality: 'high', seed: 1, downlightRadius: 0.2 });
  assert.equal(w.downlightRadius, 0.2);
  const e = buildEngineWorkflow({ engine: 'qwen', quality: 'high', seed: 1, downlightRadius: 0.2 });
  assert.equal(e.downlightRadius, 0.2);
});

/* ============================================================ 4) 창문 · 자연광 인식 */

test('장면 — 창문 위치·자연광 방향·타일 장수를 정리하고 이상한 값은 버린다', () => {
  const s = normalizeScene({ space: 'living room', space_ko: '거실', view: 'eye_level', window_position: 'left', daylight_from: 'left', floor_tiles_across: 6 });
  assert.deepEqual(s.window, { position: 'left', daylightFrom: 'left' });
  assert.equal(s.floorTilesAcross, 6);
  assert.equal(daylightNoteOf(s), '자연광 왼쪽 창');
  assert.match(sceneLine(s), /자연광 왼쪽 창/);
  assert.match(sceneLine(s), /바닥 타일 가로 약 6장/);
  const h = sceneForSdxl(s);
  assert.match(h.extra, /natural daylight streaming in from the window on the left/);
  const bad = normalizeScene({ window_position: 'ceiling', daylight_from: 'up', floor_tiles_across: -3 });
  assert.deepEqual(bad.window, { position: '', daylightFrom: '' });
  assert.equal(bad.floorTilesAcross, 0);
  assert.equal(daylightNoteOf(bad), '');
  const none = normalizeScene({ window_position: 'none', daylight_from: 'none' });
  assert.equal(daylightNoteOf(none), '', '창문이 없으면 자연광 표시도 없다');
  const old = normalizeScene({ space: 'bathroom', view: 'plan' });
  assert.equal(sceneLine(old).includes('자연광'), false, '옛 분석 결과 모양이어도 기존 동작 그대로');
});

test('장면 — Qwen 지시문에 자연광 방향이 들어가고, 창문이 없으면 안 들어간다', () => {
  const withWin = buildQwenWorkflow({ source: 's.png', seed: 1, scene: normalizeScene({ space: 'living room', window_position: 'right', daylight_from: 'right' }) });
  const t = withWin.info.instructions.join(' ');
  assert.match(t, /Natural daylight comes in through the window on the right side/);
  const noWin = buildQwenWorkflow({ source: 's.png', seed: 1, scene: normalizeScene({ space: 'bathroom' }) });
  assert.ok(!/Natural daylight comes in/.test(noWin.info.instructions.join(' ')));
});

/* ============================================================ 1) 영역 % 수집 */

test('영역 % — 히스토리 출력의 여러 모양에서 coverage 를 읽고, 없으면 빈 값', () => {
  const row = { outputs: { '101': { coverage: [0.423] }, '102': { coverage: 0.287 }, '103': { images: [] } } };
  const nodes = [{ id: '101', region: 'floor' }, { id: '102', region: 'wall' }, { id: '103', region: 'door' }];
  const cov = collectRegionCoverage(row, nodes);
  assert.deepEqual(cov, [
    { region: 'floor', label: '바닥', coverage: 0.423 },
    { region: 'wall', label: '벽', coverage: 0.287 }
  ]);
  assert.equal(regionCoverageLine(cov), '[O:HU] 영역: 바닥 42.3% · 벽 28.7%');
  assert.equal(regionCoverageLine([{ region: '', label: '', coverage: 0.5 }]), '[O:HU] 영역: 화면의 50%');
  assert.equal(regionCoverageLine([]), '');
  assert.deepEqual(collectRegionCoverage(null, nodes), []);
  assert.deepEqual(collectRegionCoverage({ outputs: {} }, nodes), []);
  /* 노드 텍스트 로그에서도 읽는다 */
  const rowT = { outputs: { '101': { text: ['[O:HU] floor: 화면의 33.3%'] } } };
  assert.deepEqual(collectRegionCoverage(rowT, [{ id: '101', region: 'floor' }]), [{ region: 'floor', label: '바닥', coverage: 0.333 }]);
  /* 범위 밖 값은 버린다 */
  assert.deepEqual(collectRegionCoverage({ outputs: { '1': { coverage: [1.7] } } }, [{ id: '1', region: 'floor' }]), []);
});

test('영역 % — 가짜 ComfyUI 히스토리에서 실제로 수집된다', async () => {
  const comfy = await startMockComfy({ delayMs: 10, regionCoverage: { floor: 0.42, wall: 0.31 } });
  try {
    const built = buildWorkflow({
      quality: 'high', mode: 'structure', seed: 1, sourceName: 's.png',
      materials: [
        { image: 'f.png', name: '오크 강마루', category: '바닥재' },
        { image: 'w.png', name: '실크벽지', category: '벽지' }
      ]
    });
    const { submitPrompt } = await import('../lib/samdo/comfyui.js');
    const sub = await submitPrompt(comfy.url, built.workflow);
    assert.equal(sub.ok, true);
    let row = null;
    for (let i = 0; i < 50 && !row; i++) {
      const h = await getHistory(comfy.url, sub.promptId);
      if (h.ok && h.row && h.row.status && h.row.status.completed) row = h.row;
      else await new Promise((r) => setTimeout(r, 20));
    }
    assert.ok(row, '히스토리가 완료되어야 한다');
    const maskNodes = Object.keys(built.workflow).filter((id) => built.workflow[id].class_type === 'OHURegionMask')
      .map((id) => ({ id, region: built.workflow[id].inputs.region }));
    const cov = collectRegionCoverage(row, maskNodes);
    assert.equal(regionCoverageLine(cov), '[O:HU] 영역: 바닥 42% · 벽 31%');
  } finally { await comfy.close(); }
});

/* ============================================================ 2) 파라미터 기본값 대조 */

test('파라미터 대조 — 노드 기본값이 기대값과 같은지 읽고, 없으면 unknown', async () => {
  assert.deepEqual(downlightRadiusCheck(null), { key: 'downlightRadius', label: '다운라이트 반경 기본값', expected: 0.13, actual: null, ok: null, unknown: true });
  assert.equal(downlightRadiusCheck({}).unknown, true);
  const okInfo = { OHUDownlight: { input: { required: { radius: ['FLOAT', { default: 0.13 }] } } } };
  assert.equal(downlightRadiusCheck(okInfo).ok, true);
  const badInfo = { OHUDownlight: { input: { required: { radius: ['FLOAT', { default: 0.25 }] } } } };
  const bad = downlightRadiusCheck(badInfo);
  assert.equal(bad.ok, false);
  assert.equal(bad.actual, 0.25);
  assert.equal(bad.expected, 0.13);

  const good = await startMockComfy({});
  try {
    const r = await testConnection(good.url);
    assert.equal(r.ok, true);
    /* v41.1 — 파라미터 대조에 전용 노드 버전 행이 하나 더 붙는다 */
    /* v41.22 — 선 정리 노드 행이 하나 더 붙는다(없으면 안내만, 준비 판정은 안 깬다) */
    assert.equal(r.paramChecks.length, 3);
    assert.equal(r.paramChecks[0].ok, true, '기본 mock 은 0.13');
    assert.equal(r.paramChecks[1].key, 'ohuNodesVersion');
    assert.equal(r.paramChecks[1].ok, true, '기본 mock 노드 버전은 41.22');
    assert.equal(r.paramChecks[2].key, 'lineClean');
    assert.equal(r.paramChecks[2].ok, false, 'mock에는 OHULineClean이 없어 안내만');
    assert.equal(r.ready, true);
  } finally { await good.close(); }

  const off = await startMockComfy({ downlightRadiusDefault: 0.25 });
  try {
    const r = await testConnection(off.url);
    assert.equal(r.paramChecks[0].ok, false);
    assert.equal(r.paramChecks[0].actual, 0.25);
    assert.equal(r.ready, true, '파라미터 불일치는 준비 여부 판정을 깨지 않는다');
  } finally { await off.close(); }

  const missing = await startMockComfy({ omitNodes: ['OHUDownlight'] });
  try {
    const r = await testConnection(missing.url);
    assert.equal(r.ok, true, '노드가 없어도 연결 테스트 자체는 돈다');
    assert.equal(r.paramChecks[0].unknown, true);
  } finally { await missing.close(); }
});

/* ============================================================ 3) 적용값 요약 */

test('요약 — 기본값이면 짧고, 벗어난 값·추정 정보가 있으면 그만큼만 는다', () => {
  const plain = describeRun({ quality: 'high', mode: 'structure' });
  assert.ok(!/조명|반경|자연광|추정/.test(plain), '기본 실행 요약에 조명 줄이 없다: ' + plain);
  const rich = describeRun({
    quality: 'high', mode: 'structure', viewAngle: 'eye', lightTempK: 2700, lightBrightness: 1.2,
    downlight: true, downlightRadius: 0.21,
    daylightNote: '자연광 왼쪽 창', scaleNote: '방 폭 약 3.6m 추정(바닥 타일 6장)'
  });
  assert.match(rich, /각도 눈높이/);
  assert.match(rich, /조명 2700K · 밝기 1\.2 · 반경 0\.21 · 천장 다운라이트/);
  assert.match(rich, /자연광 왼쪽 창/);
  assert.match(rich, /방 폭 약 3\.6m 추정/);
  assert.equal(viewLightLine({}), '');
  assert.equal(viewLightLine({ downlightRadius: 0.2 }), '조명 반경 0.2 · 천장 다운라이트');
});

/* ============================================================ 6) 구조 일치율 */

test('구조 검수 — 같은 그림 100, 어긋난 그림은 낮고, 계산 불가면 null', () => {
  const W = 32, H = 24;
  const room = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    room[y * W + x] = (x > 8 && x < 24 && y > 4 && y < 18) ? 220 : 90; /* 창문 덩어리 */
    if (y >= 18) room[y * W + x] = 150; /* 바닥 */
  }
  assert.equal(structureScore(room, room, W, H), 100);
  const flat = new Float32Array(W * H).fill(128);
  assert.equal(structureScore(flat, flat, W, H), 100, '엣지 없는 그림끼리는 100');
  const moved = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    moved[y * W + x] = (x > 16 && x < 30 && y > 2 && y < 12) ? 220 : 90;
    if (y >= 10 && y < 14) moved[y * W + x] = 160;
  }
  const s = structureScore(room, moved, W, H);
  assert.ok(s < 70, '배치가 어긋나면 점수가 내려간다: ' + s);
  assert.ok(s > 0);
  assert.equal(structureScore(flat, room, W, H) < 30, true, '단색 vs 구조 그림은 낮다');
  assert.equal(structureScore(null, room, W, H), null);
  assert.equal(structureScore(room, room, 0, 0), null);
  assert.equal(structureScore(room, room.slice(0, 10), W, H), null);
  const em = edgeMap(room, W, H);
  assert.equal(em.length, W * H);
  assert.ok(em[10 * W + 9] > 0, '경계에서 엣지가 잡힌다');
});
