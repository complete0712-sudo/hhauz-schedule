// v40.23 — 카탈로그에서 부속·부자재·소모품 걷어내기
//
// 마감재 카탈로그는 고객과 마주앉아 색·재질·모델을 고르는 자리다. 필터·리필·패드·밸브·배수관
// 연결부 같은 것은 시공하는 쪽이 알아서 쓰는 물건이라 목록에 있으면 고르는 사람을 헷갈리게 한다.
// (대표 지시 2026-12-08: "부속, 뭐 딱풀 같은 것들은 아예 넣지 마. 보류도 다 삭제. 싹 다.")
//
// 남기는 것: 고객이 골라야 하는 마감재·제품 본체(벽지·타일·마루·필름·도어·몰딩·손잡이·수전·
//   양변기·세면기·후드·상판·조명·스위치·콘센트·가전).
// 지우는 것: 설치 뒤 소비되어 없어지는 것(필터·리필·패드·브러시·봉투·용제), 배관·수전 내부 부속
//   (밸브·플랜지·배수관 연결부), 공구·소모품, 그리고 분류를 정하지 못해 보류해 둔 항목.
//
// 이름에 우연히 같은 글자가 들어간 것은 남긴다 — 타일 `테이프 by Raw Edges`, 도어 `예림 YM-8001 헤라`,
// 영림 몰딩/걸레받이, 한솔 `스토리필름`, `싱크수전 필터형 FC-TA200FT`(수전 본체).
//
//   node scripts/purge-consumables.mjs --check   → 지울 것이 남았는지만 확인
//   node scripts/purge-consumables.mjs           → 지우고 목록을 찍는다

import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const FILE = join(root, 'public', 'data', 'materials-catalog.json');

/* 이름으로 지우는 부자재 — 앞의 규칙부터 본다. */
const DROP_NAME = [
  /필터망|알루미늄 필터|배플 필터|헤파필터|필터세트|정품필터|가습기필터|필터 \(/,
  /전용세제|전용 필터|전용 바닥패드|리필 봉투|진공포장롤|추가 구성품/,
  /롤브러시|브러시 3종/,
  /배수관 연결부|세척밸브|앵글밸브|플랜지/,
  /샤워헤드 or 필터/,
  /YM-8001 헤라|테이프 by Raw Edges/
];
/* 이름에 같은 글자가 들어 있어도 남기는 것(제품·디자인 이름). */
const KEEP_NAME = /스토리필름|걸레받이|필터형 FC-TA200FT|볼트 디지|볼트 엘지|볼트 와이지|앙카라|그리스펄피스|유니온스톤|2in1 청소기/;

function shouldDrop(r) {
  if (r.category === 'pending') return '분류 보류(대표 지시로 삭제)';
  if (r.sub_type === '소모품·필터') return '교체 소모품';
  if (r.category === 'kitchen_acc') return '주방 액세서리 — 부속·용품이라 목록에서 뺀다';
  const name = String(r.name || '');
  if (KEEP_NAME.test(name)) return '';
  for (const re of DROP_NAME) if (re.test(name)) return '교체 소모품·배관 부속';
  return '';
}

const arg = process.argv[2] || '';
const list = JSON.parse(readFileSync(FILE, 'utf8'));
const drop = [];
for (const r of list) { const why = shouldDrop(r); if (why) drop.push({ ...r, _why: why }); }

if (arg === '--check') {
  if (drop.length) { console.log('아직 지울 것이 남았습니다: ' + drop.length + '종'); process.exit(1); }
  console.log('부속·부자재 없음'); process.exit(0);
}

const keep = list.filter((r) => !shouldDrop(r));
const by = {};
drop.forEach((r) => { const k = r.category + ' / ' + r.sub_type; (by[k] = by[k] || []).push(r.name); });

console.log('삭제 전 ' + list.length.toLocaleString('ko-KR') + '종 → 삭제 후 ' + keep.length.toLocaleString('ko-KR') + '종 (삭제 ' + drop.length + '종)');
for (const [k, names] of Object.entries(by)) {
  console.log('\n## ' + k + ' — ' + names.length);
  names.forEach((n) => console.log('   ' + n));
}

writeFileSync(FILE, JSON.stringify(keep) + '\n');
writeFileSync(join(root, 'data', 'removed-v40.23.json'), JSON.stringify(drop.map((r) => ({ id: r.id, name: r.name, brand: r.brand || '', category: r.category, sub_type: r.sub_type, why: r._why })), null, 1) + '\n');
