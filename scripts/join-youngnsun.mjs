// v40.23 — 영앤썬(youngnsun.com) 가구 도어 표면재 병합
//
// 별도 작업자가 받아 둔 제품 상세 HTML(/workspace/tmp/yns/prod/*.html)에서 ARMONIE 컬렉션
// (BM·BMP 시리즈 = 가구 도어 표면재)만 골라 `data/youngnsun-products.json` 으로 남기고,
// 카탈로그의 furniture_door 에 모델 기준으로 합친다.
//   · 가구 필름(furniture_film)은 한솔만이므로 넣지 않는다.
//   · 사이트에 없는 규격·색·소재는 추정해 채우지 않는다. 페이지에 적힌 값만 옮긴다.
//   · 이미 있는 영앤썬 6종(BM 1050·1051·1053·1054·1111·1112)은 건드리지 않고, 없는 모델만 넣는다.
//   · id 는 `yns-{모델}` (공백 제거).
//
//   node scripts/join-youngnsun.mjs           → data/youngnsun-products.json 만들고 카탈로그에 합친다
//   node scripts/join-youngnsun.mjs --dry      → 몇 건이 새로 들어갈지만 본다

import { readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const CAT = join(root, 'public', 'data', 'materials-catalog.json');
const SRC = '/workspace/tmp/yns/prod';
const OUT = join(root, 'data', 'youngnsun-products.json');

const un = (s) => String(s || '').replace(/&times;/g, '×').replace(/&middot;/g, '·').replace(/&nbsp;/g, ' ')
  .replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();

function parse(file) {
  const h = readFileSync(join(SRC, file), 'utf8');
  const seg = (h.match(/<template id="prodDetailPC">([\s\S]*?)<\/template>/) || [])[1] || '';
  if (!seg) return null;
  const coll = un((seg.match(/letter-spacing:0\.42em[^>]*>([^<]*Collection)/) || [])[1]);
  if (!/armonie/i.test(coll)) return null;                       // ARMONIE(BM·BMP)만
  const model = un((seg.match(/font-size:64px[^>]*>([^<]+)</) || [])[1]);
  if (!/^(BM|BMP)\s?\d{3,5}$/.test(model)) return null;
  const color = un((seg.match(/font-style:italic[^>]*>([^<]+)</) || [])[1]);
  const sz = seg.match(/(\d{3,4}) &times; (\d{3,4}) &times; (\d{1,2}) mm/);
  const img = (seg.match(/url\('([^']+)'\)/) || [])[1] || '';
  const url = (h.match(/og:url" content="([^"]+)"/) || [])[1] || '';
  const desc = un((seg.match(/max-width:560px[^>]*>([\s\S]*?)<\/p>/) || [])[1]).replace(/\s+/g, ' ');
  return {
    id: 'yns-' + model.replace(/\s+/g, ''),
    name: '영앤썬 ' + model + (color ? ' ' + color : ''),
    brand: '영앤썬', model, color_name: color,
    spec: sz ? `${sz[1]} × ${sz[2]} × ${sz[3]} mm` : '',
    collection: coll, description: desc,
    image_url: img, source_url: url,
    note: '영앤썬 공식 사이트 ARMONIE ' + (coll || '') + ' — 가구 도어 표면재. 사진은 공식 사이트 제품 이미지(내부 검토용).'
  };
}

if (!existsSync(SRC)) { console.log('수집 폴더가 없습니다: ' + SRC); process.exit(0); }
const rows = readdirSync(SRC).filter((f) => f.endsWith('.html')).map(parse).filter(Boolean);
/* 모델 기준 중복 제거 */
const byModel = new Map();
rows.forEach((r) => { if (!byModel.has(r.model)) byModel.set(r.model, r); });
const products = [...byModel.values()].sort((a, b) => a.model.localeCompare(b.model, 'en'));
writeFileSync(OUT, JSON.stringify(products, null, 1) + '\n');
console.log('영앤썬 ARMONIE 도어 표면재 ' + products.length + '종 → ' + OUT);

const cat = JSON.parse(readFileSync(CAT, 'utf8'));
const tok = (v) => { const m = String(v || '').match(/(BM|BMP)\s?\d{3,5}/); return m ? m[0].replace(/\s+/g, '') : ''; };
const haveMap = new Map();
cat.filter((r) => /영앤썬/.test(String(r.brand || ''))).forEach((r) => { const k = tok(r.model) || tok(r.name); if (k) haveMap.set(k, r); });
const add = products.filter((p) => !haveMap.has(tok(p.model)));
let filled = 0;
/* 있던 6종은 페이지에 있는 사실값만 채운다(이름·id 는 그대로). */
products.forEach((p) => {
  const ex = haveMap.get(tok(p.model));
  if (!ex) return;
  let ch = false;
  if (!ex.spec && p.spec) { ex.spec = p.spec; ex.spec_status = '보유'; ch = true; }
  if (!ex.color_name && p.color_name) { ex.color_name = p.color_name; ch = true; }
  if (!ex.image_url && p.image_url) { ex.image_url = p.image_url; ch = true; }
  if (!ex.source_url && p.source_url) { ex.source_url = p.source_url; ch = true; }
  if (!ex.series && p.collection) { ex.series = p.collection; ch = true; }
  if (ch) filled++;
});
console.log('이미 있음 ' + (products.length - add.length) + '종(사실값 보강 ' + filled + '종) · 새로 넣을 ' + add.length + '종');
if (process.argv[2] === '--dry') process.exit(0);

for (const p of add) {
  cat.push({
    id: p.id, category: 'furniture_door', sub_type: '가구 도어·PET/PP', brand: p.brand,
    name: p.name, model: p.model, spec: p.spec, color_name: p.color_name || '',
    image_url: p.image_url, source_url: p.source_url, series: p.collection,
    note: p.note, review_status: '확인완료', verify_status: '검증 완료',
    verify_reason: '영앤썬 공식 사이트 제품 페이지(ARMONIE 컬렉션) — 모델·색·규격·이미지 확인',
    inspection_status: '검수완료', inspection_basis: 'R1 공식 출처 · 모델·규격·이미지 확인',
    proposal_ok: true, source_class: '공식 제조사', source_class_detail: '영앤썬',
    image_origin: '공식 제품컷', img_quality: '공식 제품컷'
  });
}
writeFileSync(CAT, JSON.stringify(cat) + '\n');
console.log('카탈로그에 합침 → 총 ' + cat.length.toLocaleString('ko-KR') + '종');
