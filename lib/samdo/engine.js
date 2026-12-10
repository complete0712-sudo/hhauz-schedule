// SAMDO BOOTING ENGINE v1.1.0 — 엔진 설정(프롬프트 · 규칙 · 검수 기준 · 비용 계산)
//
// 명령서 4장: "엔진 프롬프트는 코드에 직접 하드코딩하지 말고 버전 관리 가능한 설정으로 관리한다."
// 그래서 프롬프트·우선순위·검수 항목·모델 기본값을 이 파일 한 곳(버전별 객체)에 모은다.
// 엔진을 새로 낼 때는 VERSIONS 에 새 객체를 더하고, 관리자 화면에서 활성 버전을 고른다
// (Redis `hhauz:samdo:config` 의 engineVersion — 활성화는 관리자만).
//
// 원칙(명령서 1·4·9장)
//   · 이미지 모델이 구조 보존을 "완벽히 보장"한다고 쓰지 않는다. 검수는 AI 시각 평가이고
//     실제 픽셀·기하 측정이 아니다 — 결과에도 그 문구를 함께 내려보낸다.
//   · P0(구조·카메라) > P1(가구 구조) > P2(객체 보존) > P3(실사화) 순서를 프롬프트 맨 앞에 둔다.

/* ============================================================ 공통 규칙 블록 */

const RULES_P0 = [
  'PRIORITY P0 — STRUCTURE AND CAMERA (highest priority, overrides everything below)',
  '- Keep walls, ceiling, floor, windows, doors, doorways and other openings exactly where they are, with the same size and shape.',
  '- Keep the camera position, field of view, focal length, perspective, horizon line and crop of the input photo.',
  '- Keep the position and silhouette of every piece of furniture and built-in fixture.'
].join('\n');

const RULES_P1 = [
  'PRIORITY P1 — FURNITURE STRUCTURE',
  '- Keep the number of doors and drawers, panel divisions, shelf positions, handles, baseboards (걸레받이), moldings and countertop-to-wall joints exactly as in the input.',
  '- Do not merge, split, add or remove cabinet/furniture modules.'
].join('\n');

const RULES_P2 = [
  'PRIORITY P2 — OBJECT PRESERVATION',
  '- Do not add any object that is not in the input photo (no extra props, plants, furniture, appliances, lighting fixtures, or decorative items).',
  '- Do not remove any object that is in the input photo unless the task explicitly asks for it.',
  '- Do not move, resize or rotate objects.',
  '- Do not add text, watermarks, logos, people or brand marks.'
].join('\n');

const RULES_P3 = [
  'PRIORITY P3 — PHOTOREALISM (lowest priority)',
  '- Render as a photo of the finished space: realistic surface texture, material reflectance, gloss level, micro texture, indirect light, contact shadows, exposure and white balance, like a natural architectural photograph.',
  '- Keep the original lighting direction unless the task asks to change the lighting.'
].join('\n');

const RULES_SAFE = [
  'IF UNCERTAIN',
  '- When a detail is unclear, keep the input as it is instead of inventing a design.',
  '- Only the area the user explicitly asked to change may differ from the input. Everything else must stay recognizably the same.',
  '- Never claim or imply that structure is guaranteed to be preserved; just follow the rules above.'
].join('\n');

const OUTPUT_RULES = [
  'OUTPUT',
  '- One image, the same scene as the input, framed the same way.',
  '- No border, no caption, no lettering, no split before/after layout.'
].join('\n');

/* ============================================================ 작업 유형 */

const TASK_TYPES = [
  {
    key: 'full',
    label: '전체 공간 실사화',
    help: '도면·스케치업 화면을 실제 촬영한 듯한 사진으로 바꿉니다. 구조는 그대로 둡니다.',
    directive: [
      'TASK — FULL SPACE PHOTOREALIZATION',
      'Turn this drawing / SketchUp / clay render of the space into a photorealistic photograph of the SAME space after construction.',
      'Everything keeps its position and shape; only the rendering style changes (materials read as real, lighting reads as real).',
      'Do not change the layout and do not add furniture or props that are not in the input.'
    ].join('\n'),
    optionalFields: ['space', 'materials', 'brand', 'color', 'lighting', 'extra']
  },
  {
    key: 'material',
    label: '지정 자재·제품 적용',
    help: '지정한 자재·제품을 지정한 면에만 입힙니다.',
    directive: [
      'TASK — APPLY SPECIFIED MATERIALS / PRODUCTS',
      'Apply the materials described below to the surfaces described below, and only there.',
      'Keep the panel divisions, joints and edges of those surfaces; the material follows the existing geometry (do not re-cut or resize the surface).',
      'All other surfaces keep their original material and color.'
    ].join('\n'),
    optionalFields: ['space', 'materials', 'brand', 'color', 'targets', 'keepOut', 'extra']
  },
  {
    key: 'recolor',
    label: '특정 부위 색상·재질 변경',
    help: '지정한 부위의 색·마감만 바꿉니다.',
    directive: [
      'TASK — CHANGE COLOR / FINISH OF A SPECIFIED AREA',
      'Change only the color and/or finish of the area described below.',
      'Keep the area boundaries, joints, shadows and texture scale; do not repaint adjacent surfaces.',
      'Everything outside the described area stays exactly as in the input.'
    ].join('\n'),
    optionalFields: ['space', 'targets', 'color', 'materials', 'brand', 'keepOut', 'extra']
  },
  {
    key: 'object',
    label: '특정 객체 제거·교체',
    help: '지정한 객체만 지우거나 바꿔 끼웁니다. 빈 자리는 주변과 자연스럽게 이어집니다.',
    directive: [
      'TASK — REMOVE OR REPLACE A SPECIFIED OBJECT',
      'Remove or replace only the object described below.',
      'Fill the empty area so that the surface behind it continues naturally (same material, same joints, same lighting).',
      'Do not add any replacement object other than the one described, and do not touch anything else.'
    ].join('\n'),
    optionalFields: ['space', 'targets', 'materials', 'brand', 'color', 'extra']
  },
  {
    key: 'lighting',
    label: '조명·분위기 수정',
    help: '조명 기구를 새로 넣지 않고 밝기·색온도·분위기만 조정합니다.',
    directive: [
      'TASK — LIGHTING AND ATMOSPHERE',
      'Adjust only the lighting and atmosphere of the photo (brightness, color temperature, softness, time of day feel).',
      'Keep geometry, materials, colors and every object unchanged. Do not add or remove light fixtures.'
    ].join('\n'),
    optionalFields: ['space', 'lighting', 'extra']
  }
];

const TASK_LABEL = TASK_TYPES.reduce(function (acc, t) { acc[t.key] = t.label; return acc; }, {});

/* ============================================================ 검수(A~L) */

const RUBRIC = [
  { key: 'A', label: '카메라 및 구도', group: 'structure', hint: '카메라 위치·화각·원근·크롭이 원본과 같은가' },
  { key: 'B', label: '벽체와 개구부', group: 'structure', hint: '벽·천장·바닥·창호·문 개구부의 위치와 형태가 같은가' },
  { key: 'C', label: '가구 위치와 외곽선', group: 'structure', hint: '가구·붙박이의 위치와 외곽선이 같은가' },
  { key: 'D', label: '문짝 및 서랍 분할', group: 'structure', hint: '문짝·서랍 개수와 패널 분할이 같은가' },
  { key: 'E', label: '가전 및 설비 위치', group: 'structure', hint: '가전·설비(후드·싱크·콘센트 등)의 위치가 같은가' },
  { key: 'F', label: '격자 및 패턴', group: 'structure', hint: '타일·패턴의 격자와 줄눈 방향·간격이 같은가' },
  { key: 'G', label: '상판과 벽체 마감 경계', group: 'structure', hint: '상판·마감재 경계선과 마감 두께가 같은가' },
  { key: 'H', label: '바닥 타일과 줄눈', group: 'structure', hint: '바닥 재료·타일 크기·줄눈 방향이 같은가' },
  { key: 'I', label: '객체 추가 및 제거 여부', group: 'structure', hint: '요청하지 않은 객체가 생기거나 사라지지 않았는가' },
  { key: 'J', label: '재질 표현', group: 'quality', hint: '요청한 재질의 질감·반사·광택이 자연스러운가' },
  { key: 'K', label: '조명 표현', group: 'quality', hint: '간접광·그림자·광원 방향이 자연스러운가' },
  { key: 'L', label: '사진 노출 및 색감', group: 'quality', hint: '노출·화이트밸런스·색감이 사진처럼 자연스러운가' }
];

const STRUCTURE_KEYS = RUBRIC.filter(function (r) { return r.group === 'structure'; }).map(function (r) { return r.key; });
const QUALITY_KEYS = RUBRIC.filter(function (r) { return r.group === 'quality'; }).map(function (r) { return r.key; });

/* 판정 — 구조 항목(A~I) 중 하나라도 4점 미만이면 구조 검수 실패.
   종합 점수 하나로 구조 실패를 덮지 않는다(명령서 9장). */
const MIN_STRUCTURE_SCORE = 4;

/* ============================================================ 비용 (토큰 기준) */

/* 2026-12-10 OpenAI 문서 기준 토큰 단가(USD / 1M tokens).
   gpt-image-2.x 계열: 텍스트 입력 $5 · 이미지 입력 $8 · 이미지 출력 $30.
   실제 청구액은 응답의 usage 토큰으로 계산하고, usage 가 없을 때만 예상값을 쓴다. */
const PRICE_PER_M = { textIn: 5, imageIn: 8, imageOut: 30 };

const VERSIONS = {
  '1.1.0': {
    version: '1.1.0',
    name: 'SAMDO BOOTING ENGINE',
    releasedAt: '2026-12-10',
    notes: '구조·카메라 보존(P0) 우선 프롬프트, A~L 자동 검수, 단일 생성 + 제한적 재시도.',
    imageProvider: 'openai',
    imageModel: 'gpt-image-2.6-sunburst',
    fallbackImageModel: 'gpt-image-2.5-sunburst',
    reviewProvider: 'gemini',
    reviewModel: '',
    size: '1536x1024',
    quality: 'medium',
    allowedSizes: ['1024x1024', '1536x1024', '1024x1536'],
    allowedQualities: ['low', 'medium', 'high', 'xhigh'],
    maxOutputTokens: 0,
    taskTypes: TASK_TYPES,
    rubric: RUBRIC,
    structureKeys: STRUCTURE_KEYS,
    qualityKeys: QUALITY_KEYS,
    minStructureScore: MIN_STRUCTURE_SCORE,
    pricePerM: PRICE_PER_M,
    rules: { p0: RULES_P0, p1: RULES_P1, p2: RULES_P2, p3: RULES_P3, safe: RULES_SAFE, output: OUTPUT_RULES }
  }
};

const ACTIVE_VERSION = '1.1.0';

export function engineVersions() {
  return Object.keys(VERSIONS).map(function (v) {
    var e = VERSIONS[v];
    return { version: e.version, name: e.name, releasedAt: e.releasedAt, notes: e.notes };
  });
}

export function engineOf(version) {
  return VERSIONS[version] || VERSIONS[ACTIVE_VERSION];
}

export function defaultEngineVersion() {
  return ACTIVE_VERSION;
}

export function taskTypes(version) {
  return engineOf(version).taskTypes.map(function (t) {
    return { key: t.key, label: t.label, help: t.help, fields: t.optionalFields.slice() };
  });
}

export function taskLabelOf(key) { return TASK_LABEL[key] || '작업'; }

export function isTaskType(key) {
  return TASK_TYPES.some(function (t) { return t.key === key; });
}

/* ============================================================ 프롬프트 조립 */

function line(label, value) {
  var v = String(value == null ? '' : value).trim();
  return v ? label + ': ' + v.replace(/\s+/g, ' ').slice(0, 600) : '';
}

/*
 * 작업 하나의 최종 프롬프트를 만든다.
 *   job = { taskType, fields:{ space, materials, brand, color, targets, keepOut, lighting, extra }, engineVersion }
 * 반환 { prompt, version, taskType }
 *
 * 사용자가 재질·색 변경을 요청하지 않았으면 "원본 디자인 의도 유지"를 명시한다(명령서 3장 ④).
 */
export function buildPrompt(job, opts) {
  var engine = engineOf(job && job.engineVersion);
  var type = null;
  for (var i = 0; i < engine.taskTypes.length; i++) {
    if (engine.taskTypes[i].key === job.taskType) { type = engine.taskTypes[i]; break; }
  }
  if (!type) type = engine.taskTypes[0];
  var f = (job && job.fields) || {};
  var o = opts || {};

  var parts = [];
  parts.push('Photorealistic architectural rendering task. Edit the attached photo.');
  parts.push('');
  parts.push(engine.rules.p0);
  parts.push(engine.rules.p1);
  parts.push(engine.rules.p2);
  parts.push(engine.rules.p3);
  parts.push('');
  parts.push(type.directive);
  parts.push('');

  var wants = [];
  wants.push(line('- Space', f.space));
  wants.push(line('- Materials / products to apply', f.materials));
  wants.push(line('- Brand', f.brand));
  wants.push(line('- Color / finish', f.color));
  wants.push(line('- Area or object to change', f.targets));
  wants.push(line('- Must NOT change', f.keepOut));
  wants.push(line('- Lighting / atmosphere', f.lighting));
  wants.push(line('- Additional request', f.extra));
  wants = wants.filter(Boolean);
  parts.push('USER INSTRUCTIONS (from the site manager, Korean) — apply only what is written here:');
  parts.push(wants.length ? wants.join('\n') : '- (none beyond the task above)');
  parts.push('');

  /* v40.81 — 공간에 고른 자재가 어느 면에 붙는지(`바닥 → 오크 강마루`).
     ComfyUI v3 는 이 값을 영역 마스크로 쓰고, PC 가 꺼져 OpenAI/Gemini 로 이어서 만들 때도
     같은 문장이 프롬프트에 남아 자재가 엉뚱한 면에 가지 않는다. */
  var meta = (job && Array.isArray(job.materialMeta)) ? job.materialMeta : [];
  var placed = meta.filter(function (m) { return m && (m.title || m.label); }).map(function (m) {
    return '- ' + (m.label || m.category || '해당 면') + ' → ' + (m.title || m.category || '');
  });
  if (placed.length) {
    parts.push('MATERIAL PLACEMENT — apply each material only on its own surface, keep every other surface as in the original:');
    parts.push(placed.join('\n'));
    parts.push('');
  }

  /* 사용자가 아무 재질 변경을 요청하지 않았으면 원본 디자인 의도를 유지한다. */
  var asksMaterial = String(f.materials || '').trim() || String(f.color || '').trim();
  if (!asksMaterial && (type.key === 'full' || type.key === 'lighting')) {
    parts.push('No material or color change was requested: keep the original design intent and the original colors of every surface.');
    parts.push('');
  }
  if (o.reinforce && o.reinforce.length) {
    parts.push('REINFORCEMENT (the previous attempt failed these checks on the original photo):');
    for (var k = 0; k < o.reinforce.length; k++) {
      var r = o.reinforce[k];
      parts.push('- ' + (r.label || r.key) + ': ' + (r.hint || '') + ' (previous score ' + (r.score == null ? '-' : r.score) + '/5) — match the original exactly.');
    }
    parts.push('Trace every edge of the original photo. Do not reinterpret geometry.');
    parts.push('');
  }
  parts.push(engine.rules.safe);
  parts.push('');
  parts.push(engine.rules.output);

  return { prompt: parts.join('\n').slice(0, 12000), version: engine.version, taskType: type.key };
}

/* ============================================================ 검수 프롬프트 */

export function buildReviewPrompt(job, engineVersion) {
  var engine = engineOf(engineVersion || (job && job.engineVersion));
  var rows = engine.rubric.map(function (r) { return r.key + '. ' + r.label + ' — ' + r.hint; }).join('\n');
  return [
    'You compare two interior photographs: IMAGE 1 = original (before), IMAGE 2 = AI-rendered result (after).',
    'Score how well the result keeps the original, and how natural the render is. Be strict: this review decides whether the result is accepted.',
    '',
    'Score each item 0-5 (5 = identical / natural, 4 = minor difference, 3 = noticeable difference, 2 = clear change of shape or position, 1 = major change, 0 = different scene):',
    rows,
    '',
    'Rules:',
    '- A~I are structural checks against IMAGE 1. Compare walls, openings, camera angle, furniture outlines, door and drawer counts, appliance positions, patterns, joints, floor tiles, and whether any object was added or removed.',
    '- J~L are quality checks of IMAGE 2 only.',
    '- If an object that is in IMAGE 1 is missing in IMAGE 2, or an object appears that is not in IMAGE 1, set I to 0 or 1 and list it.',
    '- Do not inflate scores. When unsure between two values, choose the lower one.',
    '',
    'Answer with JSON only:',
    '{"scores":{"A":0,"B":0,"C":0,"D":0,"E":0,"F":0,"G":0,"H":0,"I":0,"J":0,"K":0,"L":0},',
    ' "added":["object added, if any"], "removed":["object removed, if any"],',
    ' "notes":{"A":"short reason", "...":"..."}, "summary":"one short Korean sentence"}'
  ].join('\n');
}

/* ============================================================ 검수 결과 정리 */

function clampScore(v) {
  var n = Math.round(Number(v));
  if (!Number.isFinite(n)) return null;
  return Math.max(0, Math.min(5, n));
}

/*
 * 모델이 준 JSON 을 검수 결과로 정리한다.
 * 점수가 하나라도 빠지면 통과로 보지 않는다 — 확인하지 못한 항목을 통과로 덮지 않기 위해서다.
 */
export function normalizeReview(raw, engineVersion) {
  var engine = engineOf(engineVersion);
  var scores = {};
  var notes = {};
  var missing = [];
  var src = (raw && raw.scores) || {};
  for (var i = 0; i < engine.rubric.length; i++) {
    var k = engine.rubric[i].key;
    var v = clampScore(src[k]);
    if (v == null) missing.push(k); else scores[k] = v;
  }
  var nsrc = (raw && raw.notes) || {};
  for (var j = 0; j < engine.rubric.length; j++) {
    var key = engine.rubric[j].key;
    var txt = String(nsrc[key] || '').trim();
    if (txt) notes[key] = txt.slice(0, 200);
  }
  var structureFail = [];
  for (var s = 0; s < engine.structureKeys.length; s++) {
    var sk = engine.structureKeys[s];
    if (scores[sk] == null || scores[sk] < engine.minStructureScore) structureFail.push(sk);
  }
  var sum = 0, count = 0;
  for (var q = 0; q < engine.rubric.length; q++) {
    var qk = engine.rubric[q].key;
    if (scores[qk] != null) { sum += scores[qk]; count++; }
  }
  var structural = missing.filter(function (m) { return engine.structureKeys.indexOf(m) >= 0; });
  var verdict = structural.length ? 'incomplete'
    : (structureFail.length ? 'structural_fail' : 'pass');
  return {
    method: 'ai-visual',
    disclaimer: 'AI 시각 평가입니다. 실제 픽셀·기하 측정이 아니므로 구조 보존을 100% 보증하지 않습니다.',
    engineVersion: engine.version,
    scores: scores,
    notes: notes,
    missing: missing,
    structureFail: structureFail,
    added: Array.isArray(raw && raw.added) ? raw.added.slice(0, 8).map(String) : [],
    removed: Array.isArray(raw && raw.removed) ? raw.removed.slice(0, 8).map(String) : [],
    average: count ? Math.round((sum / count) * 10) / 10 : null,
    verdict: verdict,
    summary: String((raw && raw.summary) || '').slice(0, 200),
    reviewedAt: new Date().toISOString()
  };
}

/* ============================================================ 비용 계산 */

/*
 * 응답의 usage 로 실제 토큰 사용량을 USD 로 환산한다.
 *   usage = { input_tokens, output_tokens, input_tokens_details:{ text_tokens, image_tokens } }
 * usage 가 없으면 null — 예상값과 실제값을 섞지 않는다.
 */
export function costFromUsage(usage, engineVersion) {
  if (!usage || typeof usage !== 'object') return null;
  var p = engineOf(engineVersion).pricePerM;
  var out = Number(usage.output_tokens) || 0;
  var details = usage.input_tokens_details || usage.input_tokens_details === 0 ? usage.input_tokens_details : null;
  var textIn = details && Number.isFinite(Number(details.text_tokens)) ? Number(details.text_tokens) : null;
  var imageIn = details && Number.isFinite(Number(details.image_tokens)) ? Number(details.image_tokens) : null;
  var totalIn = Number(usage.input_tokens) || 0;
  if (textIn == null && imageIn == null) textIn = totalIn; /* 세부가 없으면 전부 텍스트로 본다(보수적) */
  var usd = ((textIn || 0) * p.textIn + (imageIn || 0) * p.imageIn + out * p.imageOut) / 1000000;
  return Math.round(usd * 100000) / 100000;
}

/* usage 를 못 받았을 때 관리자 화면에 보여 줄 예상값(명령서 13장 "예상 비용"). */
export function estimateCost(quality, size) {
  var q = String(quality || 'medium');
  var s = String(size || '1536x1024');
  var square = s === '1024x1024';
  var table = {
    low: { sq: 0.011, wide: 0.016 },
    medium: { sq: 0.042, wide: 0.063 },
    high: { sq: 0.167, wide: 0.25 },
    xhigh: { sq: 0.25, wide: 0.38 }
  };
  var row = table[q] || table.medium;
  return square ? row.sq : row.wide;
}

/* ============================================================ 이미지 크기 읽기 */

/* 매직 바이트로 실제 형식을 확인한다(확장자·MIME 만 믿지 않는다 — 명령서 14장). */
export function sniffImage(buf) {
  if (!buf || buf.length < 12) return '';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47
    && buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a) return 'image/png';
  if (buf[0] === 0x52 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x46
    && buf[8] === 0x57 && buf[9] === 0x45 && buf[10] === 0x42 && buf[11] === 0x50) return 'image/webp';
  return '';
}

/* JPEG/PNG/WEBP 헤더에서 가로·세로 픽셀을 읽는다. 못 읽으면 null. */
export function imageSize(buf) {
  var type = sniffImage(buf);
  if (!type) return null;
  if (type === 'image/png') {
    if (buf.length < 24) return null;
    return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  }
  if (type === 'image/jpeg') {
    var i = 2;
    while (i + 9 < buf.length) {
      if (buf[i] !== 0xff) { i++; continue; }
      var marker = buf[i + 1];
      var len = buf.readUInt16BE(i + 2);
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) };
      }
      i += 2 + (len || 0);
      if (len <= 0) break;
    }
    return null;
  }
  /* WEBP — VP8X(확장) / VP8(손실) / VP8L(무손실) */
  if (buf.length < 30) return null;
  var chunk = buf.toString('ascii', 12, 16);
  if (chunk === 'VP8X') {
    var w = 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16));
    var h = 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16));
    return { width: w, height: h };
  }
  if (chunk === 'VP8 ') {
    return { width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff };
  }
  if (chunk === 'VP8L') {
    var bits = buf.readUInt32LE(21);
    return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
  }
  return null;
}
