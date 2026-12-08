// 자재 카탈로그 줄이기 — v39.90
//
// public/data/materials-catalog.json 에서 "화면이 스스로 다시 만들 수 있는 값"만 뺀다.
// 화면(app-core.js 의 normMat)은 값이 없으면 아래와 똑같은 규칙으로 채우므로, 보이는 내용은 그대로다.
//   · category_label  = 분류 키의 기본 이름과 같으면 뺀다 (matCatLabel)
//   · review_status   = '검수대기' 면 뺀다
//   · dup_status      = '후보 없음' 이면 뺀다
//   · img/source/spec/code/series_status = 값이 있으면 '보유', 없으면 '누락' 과 같으면 뺀다
//   · search_brand/name/code = 브랜드·이름·모델을 소문자로 바꾸고 한글·영문·숫자만 남긴 것과 같으면 뺀다
// 같지 않은 값(사람이 따로 적은 값)은 그대로 둔다. 다른 필드(메모·출처·사진·검증 근거 등)는 건드리지 않는다.
//
// build-materials-2.1.py · fill-tile-thickness.py 로 카탈로그를 다시 만든 뒤에는 이 스크립트를 한 번 돌린다.
//   node scripts/slim-catalog.mjs            → 그 자리에서 줄인다
//   node scripts/slim-catalog.mjs --check    → 더 줄일 것이 남았는지만 확인(npm test 가 쓴다)

import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const FILE = join(root, 'public', 'data', 'materials-catalog.json');

/* app-core.js MAT_CATS 와 같아야 한다(tests/catalog.test.js 가 맞춰 본다). */
export const MAT_CAT_LABELS = {
  wallpaper: '벽지·도배', flooring: '바닥재·마루',
  tile_porcelain: '타일 · 포세린·대형', tile_ceramic: '타일 · 자기질·도기',
  tile_mosaic: '타일 · 모자이크', tile_import: '타일 · 수입·특수',
  film: '인테리어필름',
  furniture_door: '가구 도어·바디재', furniture_film: '가구 필름',
  door: '문짝·도어', molding: '몰딩·걸레받이', handle: '손잡이', hardware: '하드웨어',
  window: '창호', bath: '욕실 도기·수전',
  countertop: '주방 상판', sink: '싱크볼·수전', hood: '후드',
  kitchen_acc: '주방 액세서리', smallappliance: '빌트인 조리기기',
  switch: '스위치', outlet: '콘센트', lighting: '조명',
  appliance: '빌트인 가전·시스템에어컨', electronics: '일반 전자기기',
  grout: '줄눈·케라폭시'
};

/* app-core.js matNorm 과 같은 규칙 */
export function matNorm(s) {
  return String(s == null ? '' : s).toLowerCase().replace(/[^0-9a-z가-힣]/g, '');
}

const has = (v) => !!(v && String(v));

/* 레코드 하나에서 다시 만들 수 있는 값을 뺀 사본을 돌려준다. */
export function slimRecord(r) {
  const o = { ...r };
  const drop = (k, derived) => { if (k in o && String(o[k]) === String(derived)) delete o[k]; };
  drop('category_label', MAT_CAT_LABELS[o.category] || '기타');
  drop('review_status', '검수대기');
  drop('dup_status', '후보 없음');
  drop('img_status', has(r.image || r.image_url || r.thumb) ? '보유' : '누락');
  drop('source_status', has(r.source_url || r.sourceUrl) ? '보유' : '누락');
  drop('spec_status', has(r.spec) ? '보유' : '누락');
  drop('code_status', has(r.model) ? '보유' : '누락');
  drop('series_status', has(r.series) ? '보유' : '누락');
  drop('search_brand', matNorm(r.brand));
  drop('search_name', matNorm(r.name));
  drop('search_code', matNorm(r.model));
  return o;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const raw = readFileSync(FILE, 'utf8');
  const data = JSON.parse(raw);
  const arr = Array.isArray(data) ? data : data.items;
  const slim = arr.map(slimRecord);
  const out = JSON.stringify(Array.isArray(data) ? slim : { ...data, items: slim });
  if (process.argv.includes('--check')) {
    if (Buffer.byteLength(out) < Buffer.byteLength(raw)) {
      console.error('카탈로그에 줄일 값이 남아 있습니다. node scripts/slim-catalog.mjs 를 실행하세요.');
      process.exit(1);
    }
    console.log('ok');
  } else {
    writeFileSync(FILE, out);
    const mb = (t) => (Buffer.byteLength(t) / 1048576).toFixed(1) + 'MB';
    console.log('카탈로그: ' + mb(raw) + ' → ' + mb(out));
  }
}
