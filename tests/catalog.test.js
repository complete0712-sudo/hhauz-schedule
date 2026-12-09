// v39.90 — 자재 카탈로그 줄이기: 뺀 값을 화면(normMat)이 똑같이 다시 만드는지
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { execFileSync } from 'node:child_process';
import { slimRecord, matNorm, MAT_CAT_LABELS } from '../scripts/slim-catalog.mjs';

const src = readFileSync(new URL('../public/js/app-core.js', import.meta.url), 'utf8');
function grab(name) {
  const i = src.indexOf('function ' + name + '(');
  let d = 0;
  for (let k = src.indexOf('{', i); k < src.length; k++) {
    if (src[k] === '{') d++;
    else if (src[k] === '}' && !--d) return src.slice(i, k + 1);
  }
  throw new Error(name + ' 를 찾지 못했습니다');
}
const ctx = {};
vm.createContext(ctx);
const groups = src.match(/var MAT_GROUPS = \{[\s\S]*?\n  \};/)[0]
  + src.match(/var MAT_CAT_GROUP = \{[\s\S]*?\n  \};/)[0];
vm.runInContext(src.match(/var MAT_CATS = (\[[\s\S]*?\]);/)[0] + groups
  + src.match(/var DECO_MOLDING_RE = .*;/)[0]
  + grab('matCatKey') + grab('matIsDecoMolding') + grab('matGroupCats') + grab('matCatGroupKey') + grab('matCatLabel') + grab('matNorm') + grab('normMat')
  + ';this.normMat=normMat;this.MAT_CATS=MAT_CATS;this.matNorm=matNorm;', ctx);
const view = (r, custom) => JSON.stringify(ctx.normMat(r, custom));

test('분류 이름표가 화면(MAT_CATS)과 같다', () => {
  assert.deepEqual(Object.fromEntries(ctx.MAT_CATS.map((c) => [c[0], c[1]])), MAT_CAT_LABELS);
});

test('검색 정규화 규칙이 화면과 같다', () => {
  for (const s of ['현대L&C(보닥) MTS-6163', 'LX Z:IN 디아망 PR002-01', 'Ã é ß', '', null, '1,220W × 25,000L']) {
    assert.equal(ctx.matNorm(s), matNorm(s), String(s));
  }
});

test('값을 빼도 화면에 보이는 자재 정보는 같다', () => {
  const full = (o) => ({
    category_label: MAT_CAT_LABELS[o.category] || '기타', review_status: '검수대기', dup_status: '후보 없음',
    img_status: o.image_url ? '보유' : '누락', source_status: o.source_url ? '보유' : '누락',
    spec_status: o.spec ? '보유' : '누락', code_status: o.model ? '보유' : '누락', series_status: o.series ? '보유' : '누락',
    search_brand: matNorm(o.brand), search_name: matNorm(o.name), ...(o.model ? { search_code: matNorm(o.model) } : {}),
    ...o
  });
  const cases = [
    full({ id: 'a', category: 'tile', sub_type: '600×600 포세린', brand: '윤현상재(수입)', name: '플레인 55 PLAIN 55', model: 'PLAIN 55 600x600', spec: '600x600mm', image_url: 'https://x/y.jpg', source_url: 'https://x' }),
    full({ id: 'b', category: 'furniture_door', sub_type: '가구 도어·PET/PP', brand: '한솔', name: '스토리필름 클레이크림', spec: '1,220W' }),
    full({ id: 'c', category: 'grout', brand: '아덱스', name: 'FG 4 화이트', review_status: '확인완료', dup_status: '중복후보', dup_key: 'k' }),
    full({ id: 'd', category: 'wallpaper', brand: 'LX', name: '디아망', search_name: '사람이적은검색어', img_status: '미확보' })
  ];
  for (const c of cases) assert.equal(view(slimRecord(c), false), view(c, false), c.id);
});

test('직접 추가한 자재(custom)는 예전처럼 빈 값으로 둔다', () => {
  const m = ctx.normMat({ id: 'x', category: 'tile', brand: 'A', name: 'B' }, true);
  assert.equal(m.reviewStatus, '');
  assert.equal(m.dupStatus, '');
  assert.equal(m.sBrand, '');
});

test('명시적 proposal_ok:false(전구·부속)는 검수완료여도 제안서에서 뺀다', () => {
  /* v40.38 — 베르몬드 전구·유리 패널 같은 부속 13종은 검수완료지만 제안서에 넣지 않는다. */
  const acc = ctx.normMat({ id: 'x', category: 'lighting', brand: '베르몬드', name: 'LED G9 전구', inspection_status: '검수완료', proposal_ok: false });
  assert.equal(acc.proposalOk, false);
  const fix = ctx.normMat({ id: 'y', category: 'lighting', brand: '베르몬드', name: 'WAVE', inspection_status: '검수완료', proposal_ok: true });
  assert.equal(fix.proposalOk, true);
  const noFlag = ctx.normMat({ id: 'z', category: 'tile', brand: 'A', name: 'B', inspection_status: '검수완료' });
  assert.equal(noFlag.proposalOk, true, '값이 없으면 검수완료로 계산한다');
});

test('저장소의 카탈로그는 이미 줄여 둔 상태다', () => {
  execFileSync(process.execPath, [new URL('../scripts/slim-catalog.mjs', import.meta.url).pathname, '--check']);
});
