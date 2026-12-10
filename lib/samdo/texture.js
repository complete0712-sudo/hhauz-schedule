// 자재 질감 인식 (v40.87)
//
// 제안서 자재의 이름·분류·규격·색 글자에서 질감 단서를 뽑는 순수 함수 모음.
// 사진 분석이 아니라 **글자에 적힌 단서만** 본다 — 단서가 없으면 빈 값을 돌려주고,
// 부르는 쪽(프롬프트 생성)은 기존 문구 그대로 둔다(fail-soft).
//   · 표면 마감 — 폴리싱 · 유광(고광택) · 반광(새틴) · 무광(매트)
//   · 표면감   — 거친(러프)
//   · 우드 결  — 나뭇결 자체 + 가로결/세로결(글자에 방향이 적혀 있을 때만)
// 서버·시험이 같이 쓴다(외부 의존성 없음).

const FINISH_RULES = [
  /* 앞에 있는 규칙이 먼저 이긴다 — '무광' 안의 '광' 같은 부분 일치를 피하려고 구체적인 것부터 본다. */
  { ko: '폴리싱', en: 'polished glossy finish', re: /폴리싱|폴리시드|polished/i },
  { ko: '유광', en: 'high-gloss finish', re: /고광택|유광|글로스|gloss/i },
  { ko: '반광', en: 'semi-gloss satin finish', re: /반광|새틴|세미글로스|satin|semi[- ]?gloss/i },
  { ko: '무광', en: 'matte finish, no shine', re: /무광|매트|matte/i }
];

const ROUGH_RE = /거친|러프|천연\s*질감|rough/i;
const WOOD_RE = /우드|원목|목재|나뭇결|오크|월넛|자작|애쉬|메이플|체리|wood|oak|walnut|teak|birch|ash|maple|cherry/i;
const GRAIN_H_RE = /가로결|가로\s*방향|horizontal\s*grain/i;
const GRAIN_V_RE = /세로결|세로\s*방향|vertical\s*grain/i;

function textOf(m) {
  var x = m || {};
  return [x.name, x.title, x.category, x.categoryLabel, x.spec, x.color, x.label, x.place]
    .filter(Boolean).join(' ');
}

/**
 * 자재 하나의 질감 단서. 모르면 해당 칸은 null.
 * @returns {{finishKo:string|null, finishEn:string|null, rough:boolean,
 *            grainKo:string|null, grainEn:string|null}}
 */
export function textureOfMaterial(m) {
  var t = textOf(m);
  var out = { finishKo: null, finishEn: null, rough: false, grainKo: null, grainEn: null };
  if (!t) return out;
  for (var i = 0; i < FINISH_RULES.length; i++) {
    if (FINISH_RULES[i].re.test(t)) { out.finishKo = FINISH_RULES[i].ko; out.finishEn = FINISH_RULES[i].en; break; }
  }
  out.rough = ROUGH_RE.test(t);
  if (WOOD_RE.test(t)) {
    if (GRAIN_H_RE.test(t)) { out.grainKo = '가로결'; out.grainEn = 'wood grain running horizontally'; }
    else if (GRAIN_V_RE.test(t)) { out.grainKo = '세로결'; out.grainEn = 'wood grain running vertically'; }
    else { out.grainKo = '나뭇결'; out.grainEn = 'natural wood grain'; }
  }
  return out;
}

/** 프롬프트에 얹을 영어 질감 문구 — 단서가 없으면 ''. */
export function texturePhraseEn(m) {
  var x = textureOfMaterial(m);
  var bits = [];
  if (x.finishEn) bits.push(x.finishEn);
  if (x.rough) bits.push('rough tactile surface texture');
  if (x.grainEn) bits.push(x.grainEn);
  return bits.join(', ');
}

/** 화면·기록에 보여 줄 한국어 질감 문구 — 단서가 없으면 ''. */
export function texturePhraseKo(m) {
  var x = textureOfMaterial(m);
  var bits = [];
  if (x.finishKo) bits.push(x.finishKo);
  if (x.rough) bits.push('거친 질감');
  if (x.grainKo) bits.push(x.grainKo);
  return bits.join(' · ');
}

/*
 * v40.88 — 재질 거칠기·반사도 등급. v40.87 질감 인식의 마감 단서를 광택 등급으로 바꾼다.
 * 폴리싱·유광 → 고광택 / 반광 → 반광 / 무광·거침 → 무광 / 단서 없음 → 보통(프롬프트에 안 적는다).
 */
var ROUGHNESS_EN = {
  '고광택': 'glossy low-roughness surface with sharp, mirror-like reflections',
  '반광': 'satin medium-roughness surface with soft, blurred reflections',
  '무광': 'rough high-roughness surface with only diffuse reflections, no mirror reflections'
};

export function roughnessOfMaterial(m) {
  var x = textureOfMaterial(m);
  if (x.finishKo === '폴리싱' || x.finishKo === '유광') return '고광택';
  if (x.finishKo === '반광') return '반광';
  if (x.finishKo === '무광' || x.rough) return '무광';
  return '보통';
}

/** 반사도 영어 구 — 등급이 '보통'이면 ''. */
export function roughnessPhraseEn(m) {
  return ROUGHNESS_EN[roughnessOfMaterial(m)] || '';
}
