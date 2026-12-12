// SAMDO — 스케치업 캡처 정리 (v41.22)
//
// 증상: 결과가 스케치업 캡처에 필터만 씌운 것처럼 나오고 검은 윤곽선·액자 테두리가 그대로 남는다.
// 원인: 고화질 엔진(Qwen 편집)은 입력을 최대한 보존하는 모델이라 검은 선을 "지켜야 할 구조"로 본다.
//       4스텝 Lightning 은 cfg 1 이라 네거티브("black outlines, sketchup look")도 작동하지 않는다.
// 대책: (1) 생성 전에 PC 전용 노드 OHULineClean 으로 원본의 선·액자를 지운다(그래프 패치).
//       (2) Qwen 1패스 지시문 앞에 "윤곽선 제거 · 평면 색 → 실제 재질" 문장을 붙이고,
//           모델을 원본 복사 쪽으로 미는 "exactly … every object in the same place and shape" 를 누그러뜨린다.
//
// 이 모듈은 다른 모듈을 import 하지 않는다 — 생성기(comfy-workflow.js · comfy-qwen.js)가 만든
// API 그래프를 받아 새 그래프를 돌려줄 뿐이고, 원본 객체는 건드리지 않는다.
// 노드가 PC 에 없으면(옛 키트) 호출하는 쪽이 lineClean 을 끄므로 /prompt 거절이 생기지 않는다.

export const LINE_CLEAN_NODE = 'OHULineClean';
/* mode auto — 진한 얇은 선이 많을 때(스케치)만 지운다. 실사 사진은 액자만 잘라내고 그대로 둔다 */
export const LINE_CLEAN_DEFAULTS = { width: 2, strength: 0.06, crop_frame: true, mode: 'auto' };

export const QWEN_SKETCH_PREFIX =
  'Convert this SketchUp 3D model screenshot into a real photograph of the finished interior. ' +
  'Remove every black outline and edge line; surfaces meet with real physical edges, not drawn lines. ' +
  'Replace flat untextured colors with real materials: painted plaster walls with subtle texture, ' +
  'wood veneer with visible grain, matte lacquer cabinet doors, real fabric, glass with reflections. ';

function clone(o) { return JSON.parse(JSON.stringify(o || {})); }

function isLink(v) { return Array.isArray(v) && v.length === 2 && typeof v[0] === 'string' && typeof v[1] === 'number'; }

function nextId(wf) {
  var max = 0;
  Object.keys(wf).forEach(function (k) { var n = Number(k); if (Number.isFinite(n) && n > max) max = n; });
  return String(max + 1);
}

/** 공간 사진(원본)을 읽는 LoadImage 노드 id 들. 자재 사진(LoadImage)은 이름이 달라 제외된다. */
export function sourceLoadIds(wf, sourceName) {
  var want = String(sourceName || 'ohau-source.png');
  return Object.keys(wf || {}).filter(function (id) {
    var n = wf[id] || {};
    return n.class_type === 'LoadImage' && n.inputs && String(n.inputs.image) === want;
  });
}

/*
 * 원본 LoadImage 의 IMAGE 출력(슬롯 0)을 쓰던 모든 입력을 OHULineClean 출력으로 돌린다.
 * 이미 끼워져 있으면 그대로 둔다(두 번 불러도 같은 결과).
 */
export function insertLineClean(workflow, sourceName, params) {
  var wf = clone(workflow);
  var p = Object.assign({}, LINE_CLEAN_DEFAULTS, params || {});
  var inserted = [];
  sourceLoadIds(wf, sourceName).forEach(function (src) {
    var already = Object.keys(wf).some(function (id) {
      var n = wf[id];
      return n.class_type === LINE_CLEAN_NODE && isLink(n.inputs && n.inputs.image) && n.inputs.image[0] === src;
    });
    if (already) return;
    var nid = nextId(wf);
    var rewired = 0;
    Object.keys(wf).forEach(function (id) {
      var ins = (wf[id] && wf[id].inputs) || {};
      Object.keys(ins).forEach(function (k) {
        if (isLink(ins[k]) && ins[k][0] === src && ins[k][1] === 0) { ins[k] = [nid, 0]; rewired++; }
      });
    });
    if (!rewired) return; /* 원본을 아무도 안 쓰면 끼울 필요가 없다 */
    wf[nid] = {
      class_type: LINE_CLEAN_NODE,
      inputs: { image: [src, 0], width: p.width, strength: p.strength, crop_frame: !!p.crop_frame, mode: p.mode === 'on' || p.mode === 'off' ? p.mode : 'auto' },
      _meta: { title: '선 정리 (v41.22)' }
    };
    inserted.push({ id: nid, source: src, rewired: rewired });
  });
  return { workflow: wf, inserted: inserted };
}

/* 이 노드에서 IMAGE 입력을 위로 따라가 원본에 닿는지 — 생성 결과(VAEDecode)를 지나면 원본이 아니다. */
function reachesSource(wf, link, srcIds, seen) {
  if (!isLink(link)) return false;
  var id = link[0];
  if (srcIds.indexOf(id) >= 0) return true;
  seen = seen || {};
  if (seen[id]) return false;
  seen[id] = true;
  var n = wf[id];
  if (!n || n.class_type === 'VAEDecode' || n.class_type === 'VAEDecodeTiled') return false;
  var ins = n.inputs || {};
  var keys = ['image', 'pixels', 'images', 'image1'];
  for (var i = 0; i < keys.length; i++) {
    if (isLink(ins[keys[i]]) && reachesSource(wf, ins[keys[i]], srcIds, seen)) return true;
  }
  return false;
}

/*
 * Qwen 지시문 보정 — KSampler 의 positive 로 쓰이는 TextEncodeQwenImageEditPlus 중
 * image1 이 원본(선 정리 포함)에서 오는 것(=1패스)에만 붙인다. 2패스 이후는 이미 사진이라 건드리지 않는다.
 * 네거티브 인코더는 positive 가 아니라서 대상이 아니다.
 */
export function patchQwenSketchPrompt(workflow, sourceName) {
  var wf = clone(workflow);
  var srcIds = sourceLoadIds(wf, sourceName);
  var positives = {};
  Object.keys(wf).forEach(function (id) {
    var n = wf[id] || {};
    if (/^KSampler/.test(String(n.class_type)) && isLink(n.inputs && n.inputs.positive)) positives[n.inputs.positive[0]] = true;
  });
  var patched = [];
  Object.keys(positives).forEach(function (id) {
    var n = wf[id];
    if (!n || n.class_type !== 'TextEncodeQwenImageEditPlus') return;
    var ins = n.inputs || {};
    if (!reachesSource(wf, ins.image1, srcIds)) return;
    var p = String(ins.prompt || '');
    if (p.indexOf(QWEN_SKETCH_PREFIX.slice(0, 40)) === 0) return;
    p = p
      .replace(/^Turn picture 1 into a real professional interior photograph,?\s*/i, 'Shot as a real professional interior photograph ')
      .replace(/Keep exactly the same/gi, 'Keep the same')
      .replace(/,?\s*and every object in the same place and shape\.?/i, ' and furniture positions.');
    ins.prompt = QWEN_SKETCH_PREFIX + p;
    patched.push(id);
  });
  return { workflow: wf, patched: patched };
}

/*
 * 한 번에 — 엔진별로 필요한 것만.
 *   opts.lineClean : PC 에 OHULineClean 이 있을 때만 true(없으면 그래프에 넣지 않는다)
 *   opts.engine    : 'qwen' 이면 지시문 보정도 한다(노드 유무와 무관 — 글자만 바뀐다)
 */
export function applySketchCleanup(workflow, sourceName, opts) {
  var o = opts || {};
  var wf = workflow;
  var info = { lineClean: false, lineCleanNodes: [], promptPatched: [] };
  if (o.lineClean) {
    var r = insertLineClean(wf, sourceName, o.lineCleanParams);
    wf = r.workflow;
    info.lineClean = r.inserted.length > 0;
    info.lineCleanNodes = r.inserted;
  }
  if (o.engine === 'qwen' && o.qwenPrompt !== false) {
    var q = patchQwenSketchPrompt(wf, sourceName);
    wf = q.workflow;
    info.promptPatched = q.patched;
  }
  return { workflow: wf, info: info };
}
