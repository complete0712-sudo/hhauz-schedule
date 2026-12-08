// v40.23 — 마감재 카탈로그 재분류
//
// 카탈로그가 한 분류 안에 서로 다른 물건을 몰아 두어(주방 927 안에 상판·싱크볼·후드·소형가전,
// 타일 1,082 중 1,011 이 `수입·모자이크·특수타일` 한 덩어리) 마감재 리스트가 섞여 보이던 것을
// 실무 공정 순서대로 나눈다.
//
//   · id 는 절대 바꾸지 않는다(현장 저장분이 id 로 묶여 있다).
//   · name·brand·model·spec 같은 사실값은 고치지 않는다. 바꾸는 것은 category · sub_type 뿐이고,
//     규격이 비어 있거나 스크레이프 부스러기(`(W X D X H)` · `,무게`)인 항목만 하츠 공식몰
//     제품 페이지의 `크기` 값으로 채운다(data/haatz-pages.json).
//   · 나누는 근거는 카탈로그가 이미 들고 있는 값(기존 sub_type · 규격 · 이름)과, 하츠 제품은
//     공식몰 페이지의 분류 경로(`카테고리 > 후드 > 데코`)다.
//
// 브랜드 규칙 (다음 수집·재분류에도 그대로 적용한다)
//   · 가구 필름(furniture_film)에는 한솔 계열만 넣는다.
//   · 가구 도어·바디재(furniture_door)는 한솔·예림·영림(LX하우시스) 셋을 정규 브랜드로 본다.
//   · 손잡이는 handle 칸에 그대로 두고, 경첩·레일·서랍·도어락 같은 부속 철물은 hardware 칸으로 모은다.
//
//   node scripts/reclass-catalog.mjs            → 그 자리에서 다시 분류한다
//   node scripts/reclass-catalog.mjs --check     → 바뀔 것이 남았는지만 확인(고치지 않음)
//   node scripts/reclass-catalog.mjs --table     → 분류별 건수 표만 본다
//   node scripts/reclass-catalog.mjs --mismatch  → 이름 키워드와 sub_type 이 어긋난 항목을 센다

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const FILE = join(root, 'public', 'data', 'materials-catalog.json');

/* 하츠 공식몰 페이지에서 받아 둔 분류·크기(scripts/haatz-fetch.mjs 로 받는다). */
const HZ_FILE = join(root, 'data', 'haatz-pages.json');
const HZ = existsSync(HZ_FILE) ? JSON.parse(readFileSync(HZ_FILE, 'utf8')) : {};
/* 하츠 공식몰의 시공사례(아파트 단지) 페이지 — 상품이 아니라 납품 사례다. */
const HZ_CASES = existsSync(join(root, 'data', 'haatz-cases.json'))
  ? new Set(JSON.parse(readFileSync(join(root, 'data', 'haatz-cases.json'), 'utf8'))) : new Set();
const goodsNo = (r) => {
  const m = String(r.source_url || '').match(/goodsNo=(\d+)/);
  return m ? m[1] : '';
};

function dims(spec) {
  const m = String(spec || '').match(/(\d{2,4})\s*[x×X]\s*(\d{2,4})/);
  return m ? [Number(m[1]), Number(m[2])] : null;
}
const JUNK_SPEC = /^(,|\(W X D X H\)|-|없음)$|^,무게/;

/* ---------- 타일: 규격(치수)으로 가른다 ---------- */
function tileRule(r) {
  const name = String(r.name || '');
  const d = dims(r.spec);
  if (/모자이크/.test(name)) return ['tile_mosaic', '모자이크'];
  if (!d) return ['tile_import', '수입·특수'];
  const mx = Math.max(d[0], d[1]), mn = Math.min(d[0], d[1]);
  if (mx >= 1200 || mn >= 600) return ['tile_porcelain', mx >= 1200 ? '대형' : '포세린'];
  if (mn <= 60 && mx >= 250) return ['tile_import', '수입·특수'];   // 띠·장식·트림
  if (mx <= 150) return ['tile_mosaic', '모자이크'];
  if (mx >= 250) return ['tile_ceramic', mx >= 600 ? '벽타일' : '자기질·도기'];
  return ['tile_import', '수입·특수'];
}

/* ---------- 하츠 생활가전: 이름의 제품 종류로 ---------- */
function smallAppSub(name) {
  const n = String(name || '');
  if (/비데|구강세정기/.test(n)) return '욕실가전';
  if (/냉장고|냉동고|김치/.test(n)) return '냉장·김치냉장고';
  if (/식기세척기|식기건조기|식기건조대|살균기|칼도마|전자레인지|전기포트|커피|블렌더|초퍼|그라인더|진공포장|제빙기/.test(n)) return '조리·주방가전';
  if (/청소기|스팀|다리미|건조기|탈수기|세탁|휴지통/.test(n)) return '청소·세탁';
  if (/선풍기|써큘레이터|에어컨|제습|가습|공기청정|공기질|환풍|히터|온풍|댐퍼|배플|필터/.test(n)) return '공조·환기';
  return '조리·주방가전';
}

/* ---------- 주방: 싱크대·조리대에 붙는 것만 남기고 나머지는 일반 전자기기로 ---------- */
/* 주방 액세서리 = 시공 뒤에도 주방에 남아 계속 쓰고 눈에 보이는 설치·수납 부속.
   소모품·필터·리필·패드·브러시·날·봉투는 액세서리가 아니라 `소모품·필터` 로 보낸다. */
const ACC_RULES = [
  [/쿡탑 거치대|인덕션.*거치대/, '기타 주방 액세서리', '설치 뒤에도 쓰는 프리스탠딩 거치대'],
  [/싱크.*(거름망|덮개|배수구|트랩)|배수구/, '싱크·배수 부속', '설치되는 배수구 부속'],
  [/밀폐용기|김치통|식기건조대/, '주방 수납·정리', '주방에서 계속 쓰는 수납·정리 용품']
];
/* 판단 보류 — 어느 칸에도 밀어 넣지 않고 대표가 정한다. */
const PENDING_RULES = [
  [/후라이팬 덮개/, 'kitchen_acc', '조리 도구인지 주방 액세서리인지 확인 필요'],
  [/레인지 손잡이/, 'hardware', '교체 부속(철물)인지 주방 액세서리인지 확인 필요']
];

function kitchenRule(r) {
  const sub = String(r.sub_type || '');
  const name = String(r.name || '');
  if (HZ_CASES.has(goodsNo(r))) return ['pending', '시공사례'];
  if (/비데/.test(name)) return ['bath', '비데'];
  for (const p of PENDING_RULES) if (p[0].test(name)) return ['pending', '판단 보류'];
  for (const a of ACC_RULES) if (a[0].test(name)) return ['kitchen_acc', a[1]];
  if (/음식물 탈수기/.test(name)) return ['electronics', '조리·주방가전'];
  if (/탈수통/.test(name)) return ['electronics', '소모품·필터'];

  const page = HZ[goodsNo(r)];
  if (page && page.crumb) {
    const c = page.crumb;
    if (/^후드/.test(c)) return ['hood', '후드'];
    if (/^쿡탑/.test(c)) return [/거치대|부속/.test(name) ? 'kitchen_acc' : 'smallappliance', /거치대|부속/.test(name) ? '기타 주방 액세서리' : '쿡탑·인덕션'];
    if (/^빌트인기기 > 수전/.test(c)) return ['sink', '주방 수전'];
    if (/^빌트인기기 > 싱크볼/.test(c)) return ['sink', '싱크볼'];
    if (/^소모품/.test(c)) return ['electronics', '소모품·필터'];
    if (/^빌트인기기/.test(c)) {
      if (/댐퍼|환풍|환기/.test(name)) return ['electronics', '공조·환기'];
      if (/건조대|건조기|청소기/.test(name)) return ['electronics', '청소·세탁'];
      return ['electronics', '조리·주방가전'];
    }
    if (/^환기시스템/.test(c)) return ['electronics', '공조·환기'];
    if (/^생활용품 > 주방용품/.test(c)) return ['kitchen_acc', '기타 주방 액세서리'];
    if (/^생활용품 > 욕실용품/.test(c)) return ['electronics', '욕실가전'];
    if (/^생활용품/.test(c)) return ['electronics', '조리·주방가전'];
    if (/^생활가전 > 계절가전/.test(c)) return ['electronics', '공조·환기'];
    if (/^생활가전 > 주방소형가전/.test(c)) return ['electronics', '조리·주방가전'];
    if (/^생활가전/.test(c)) return ['electronics', smallAppSub(name)];
  }
  if (sub === '인조대리석' || sub === '칸스톤' || sub === '세라믹') return ['countertop', sub];
  if (sub === '싱크볼') return ['sink', /수전/.test(name) ? '주방 수전' : '싱크볼'];
  if (/수전/.test(name)) return ['sink', '주방 수전'];
  if (sub === '후드' || sub === '레인지후드') return ['hood', '후드'];
  /* 하츠 후드 8종 — 이름에 `후드` 가 없지만 공식몰 분류가 `카테고리 > 후드` 다. */
  if (/MSH90|SWL-60|PCS90|PMA90|CTMR90|SSL-60|CPMB90|DAC90/.test(name)) return ['hood', '후드'];
  if (/매립형 콘센트/.test(name)) return ['outlet', '매입 콘센트'];
  if (sub === '인덕션·쿡탑' || /쿡탑|인덕션|가스버너/.test(name)) return ['smallappliance', '쿡탑·인덕션'];
  if (sub === '주방 소형가전') return ['electronics', smallAppSub(name)];
  return null;
}

/* ---------- 빌트인 가전: 조리대·싱크대에 들어가는 것은 빌트인 조리기기 한 칸으로 ---------- */
function applianceRule(r) {
  const sub = String(r.sub_type || '');
  if (sub === '인덕션·쿡탑') return ['smallappliance', '쿡탑·인덕션'];
  if (sub === '식기세척기·오븐') return ['smallappliance', '식기세척기·오븐'];
  return null;
}

/* ---------- 하드웨어: 문짝·몰딩·손잡이는 그대로, 부속 철물만 따로 ---------- */
function hardwareRule(r) {
  const name = String(r.name || '');
  const sub = String(r.sub_type || '');
  if (/경첩|힌지|서랍레일|서랍장치|도어클로저|도어락|자동문하드/.test(name)) return ['hardware', /경첩|힌지/.test(name) ? '경첩' : (/서랍/.test(name) ? '서랍레일·서랍장치' : (/도어락/.test(name) ? '도어락' : '도어부속'))];
  if (sub === '문짝·도어' || sub === '중문') return ['door', '문짝·도어'];
  if (sub === '문틀') return ['door', '문틀'];
  if (sub === '몰딩' || sub === '몰딩(디자인)' || sub === '걸레받이') return ['molding', sub];
  if (sub === '도어·가구 손잡이') return ['handle', '손잡이'];
  return null;
}

/* ---------- 가구도어·가구필름 ---------- */
function furnitureRule(r) {
  const sub = String(r.sub_type || '');
  if (sub === '가구 도어·PET/PP' || sub === '예림 도어·바디재') return ['furniture_door', sub];
  if (sub === '가구 필름') return ['furniture_film', '가구 필름'];
  return null;
}

/* ---------- 욕실: 비데·양변기 시트·부속을 가른다 ---------- */
function bathRule(r) {
  const name = String(r.name || '');
  if (/양변기용 시트/.test(name)) return ['bath', '양변기 시트'];
  if (/배수관|바피괴|연결부/.test(name) && /양변기/.test(name)) return ['bath', '양변기 부속'];
  if (/일체형 세면기/.test(name)) return ['bath', '세면기'];
  return null;
}

/* ---------- 벽지: 글자만 다른 중복 sub_type 을 표준 이름으로 ---------- */
function wallpaperRule(r) {
  const sub = String(r.sub_type || '');
  if (sub === '방염벽지') return ['wallpaper', '방염·기능성벽지'];
  if (sub === '프리미엄벽지') return ['wallpaper', '프리미엄 실크'];
  return null;
}

/* ---------- 필름: 한솔 필름은 가구 필름 칸으로(이미 있는 것과 겹치지 않는 것만) ---------- */
function filmRule(r) {
  const name = String(r.name || '');
  const brand = String(r.brand || '');
  if (/한솔/.test(brand) && !/furniture_film/.test(r.category)) return ['furniture_film', '가구 필름'];
  return null;
}

const RULES = {
  tile: tileRule, kitchen: kitchenRule, appliance: applianceRule, hardware: hardwareRule,
  door: hardwareRule, molding: hardwareRule, handle: hardwareRule,
  furniture_film: furnitureRule, bath: bathRule, wallpaper: wallpaperRule, film: filmRule
};

function fillSpec(r) {
  const page = HZ[goodsNo(r)];
  if (!page || !page.size) return false;
  const cur = String(r.spec || '').trim();
  if (cur && !JUNK_SPEC.test(cur)) return false;
  r.spec = page.size;
  r.spec_status = '보유';
  return true;
}

/* 시공사례(아파트 단지 페이지) 78건 — 제품 정보가 없어 일반 전자기기 `기타`로 보내고 이유를 남긴다. */
function markCase(r) {
  if (!HZ_CASES.has(goodsNo(r))) return false;
  if (r.category === 'electronics' && r.verify_status === '검증 보류') return false;
  r.verify_status = '검증 보류';
  r.verify_reason = '하츠 공식몰 납품 사례(아파트 단지) 페이지 — 제품 분류·규격 정보가 없어 품목을 확정하지 못함';
  return true;
}

export function reclassify(list) {
  let changed = 0, filled = 0, marked = 0;
  const untouched = {};
  const nk = (s) => String(s || '').toLowerCase().replace(/한솔/g, '').replace(/[^0-9a-z가-힣]/g, '');
  const filmNames = new Set(list.filter((r) => r.category === 'furniture_film').map((r) => nk(r.name)));
  for (const r of list) {
    const fn = RULES[r.category];
    if (fn) {
      /* 가구 필름에 같은 이름이 이미 있으면 필름 칸에 그대로 둔다(중복을 만들지 않는다). */
      const hit = (r.category === 'film' && filmNames.has(nk(r.name))) ? null : fn(r);
      if (!hit) {
        const k = r.category + ' / ' + (r.sub_type || '(빈값)');
        untouched[k] = (untouched[k] || 0) + 1;
      } else if (r.category !== hit[0] || r.sub_type !== hit[1]) {
        r.category = hit[0];
        r.sub_type = hit[1];
        changed++;
      }
    }
    if (fillSpec(r)) filled++;
    if (markCase(r)) marked++;
  }
  return { changed, filled, marked, untouched };
}

const MISMATCH = [
  { re: /수전/, ok: (r) => /수전/.test(String(r.sub_type || '')) },
  { re: /싱크볼/, ok: (r) => /싱크볼/.test(String(r.sub_type || '')) },
  { re: /세면기|세면볼/, ok: (r) => /세면기|수전/.test(String(r.sub_type || '')) },
  { re: /양변기/, ok: (r) => /양변기|비데/.test(String(r.sub_type || '')) },
  { re: /비데/, ok: (r) => /비데|양변기/.test(String(r.sub_type || '')) },
  { re: /후드/, skip: /필터|부속|거치대|인덕션|쿡탑/, ok: (r) => /후드/.test(String(r.sub_type || '')) },
  { re: /쿡탑|인덕션/, skip: /거치대|부속|필터/, ok: (r) => /쿡탑/.test(String(r.sub_type || '')) },
  { re: /콘센트/, ok: (r) => r.category === 'outlet' },
  { re: /스위치/, skip: /콘센트|거울/, ok: (r) => r.category === 'switch' || /스위치/.test(String(r.sub_type || '')) },
  { re: /몰딩|걸레받이/, ok: (r) => /몰딩|걸레받이/.test(String(r.sub_type || '')) },
  { re: /타일/, skip: /벽지|줄눈|테이프/, ok: (r) => /^tile_/.test(String(r.category || '')) || r.category === 'wallpaper' }
];
export function mismatches(list) {
  const out = [];
  for (const r of list) {
    const name = String(r.name || '');
    for (const m of MISMATCH) {
      if (m.skip && m.skip.test(name)) continue;
      if (m.re.test(name) && !m.ok(r)) { out.push({ id: r.id, name: r.name, category: r.category, sub_type: r.sub_type, rule: m.re.source }); break; }
    }
  }
  return out;
}

function counts(list) {
  const out = {};
  for (const r of list) {
    out[r.category] = out[r.category] || { n: 0, subs: {} };
    out[r.category].n++;
    const s = r.sub_type || '(빈값)';
    out[r.category].subs[s] = (out[r.category].subs[s] || 0) + 1;
  }
  return out;
}
function printTable(list, title) {
  const c = counts(list);
  const keys = Object.keys(c).sort((a, b) => c[b].n - c[a].n);
  console.log('\n== ' + title + ' (' + list.length.toLocaleString('ko-KR') + '종) ==');
  for (const k of keys) {
    console.log('  ' + k.padEnd(16) + String(c[k].n).padStart(5) + '  ' + Object.entries(c[k].subs).map(([s, n]) => s + ' ' + n).join(' · '));
  }
}

const arg = process.argv[2] || '';
const list = JSON.parse(readFileSync(FILE, 'utf8'));

if (arg === '--table') { printTable(list, '현재'); process.exit(0); }
if (arg === '--mismatch') {
  const mm = mismatches(list);
  console.log('이름 키워드와 분류가 어긋난 항목: ' + mm.length + '건');
  mm.forEach((x) => console.log('  ' + x.id + ' | ' + x.name + ' | ' + x.category + ' / ' + x.sub_type));
  process.exit(0);
}

const before = list.map((r) => ({ category: r.category, sub_type: r.sub_type, spec: r.spec }));
const idsBefore = list.map((r) => r.id).join('\u0001');
const mmBefore = mismatches(list);
const { changed, filled, marked, untouched } = reclassify(list);

if (arg === '--check') {
  const mmAfter = mismatches(list);
  if (changed || mmAfter.length) { console.log('아직 정리가 남았습니다: 분류 ' + changed + '종 · 어긋남 ' + mmAfter.length + '건'); process.exit(1); }
  console.log('정리 완료 상태입니다'); process.exit(0);
}

const idsAfter = list.map((r) => r.id).join('\u0001');
if (idsBefore !== idsAfter) { console.error('id 가 바뀌었습니다 — 중단'); process.exit(2); }

writeFileSync(FILE, JSON.stringify(list) + '\n');

const beforeList = list.map((r, i) => ({ ...r, ...before[i] }));
printTable(beforeList, '변경 전');
printTable(list, '변경 후');
const mmAfter = mismatches(list);
console.log('\n바뀐 자재: ' + changed.toLocaleString('ko-KR') + '종 · 규격 채움: ' + filled + '종 · 시공사례 표시: ' + marked + '종 · id ' + list.length.toLocaleString('ko-KR') + '건 그대로');
console.log('이름↔분류 어긋남: ' + mmBefore.length + ' → ' + mmAfter.length + '건');
if (mmAfter.length) mmAfter.forEach((x) => console.log('   남음 | ' + x.id + ' | ' + x.name + ' | ' + x.category + ' / ' + x.sub_type));
