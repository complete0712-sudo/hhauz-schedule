// v40.14 — 자재 카탈로그 6,316종(아덱스 54 · 마페이 58 · 쌍곰 10 줄눈 신규)의 검수 상태와 제안서 검수 제한.
//   ① 카탈로그의 inspection_status·proposal_ok 가 서로 맞고, 검수완료만 proposal_ok=true 인지
//   ② 제안서 자재 고르기의 gate(matProposalGateOn)가 슬롯·공통·줄눈·추가에서만 켜지는지
//   ③ applyPickedMaterial 이 검수 전 자재를 막는지
//   ④ api/materials.js 의 cleanOverridePatch 가 inspection_status 를 받아 proposal_ok·review_status 를 맞추는지
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createContext, runInContext } from 'node:vm';

const catalog = JSON.parse(readFileSync(new URL('../public/data/materials-catalog.json', import.meta.url), 'utf8'));
const core = readFileSync(new URL('../public/js/app-core.js', import.meta.url), 'utf8');
const api = readFileSync(new URL('../api/materials.js', import.meta.url), 'utf8');

function extractFunction(src, name) {
  const start = src.indexOf('function ' + name + '(');
  assert.ok(start >= 0, name + ' 를 찾지 못했습니다');
  let depth = 0;
  for (let i = src.indexOf('{', start); i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}' && --depth === 0) return src.slice(start, i + 1);
  }
  throw new Error('괄호가 맞지 않습니다: ' + name);
}

/* v40.38 — 베르몬드 조명 부속(전구·전선·유리 패널·GX53 뒷판) 13종은 검수는 마쳤지만 등기구가 아니라
   제안서에는 쓰지 않는다(proposal_ok=false). 카탈로그에는 남겨 조명 목록에서는 보이게 둔다. */
const LIGHT_ACCESSORY = new Set(['vermond-code', 'vermond-wvgl', 'vermond-wvgl-re', 'vermond-gx53plate',
  'vermond-lenzg9', 'vermond-gu10', 'vermond-gx53', 'vermond-g9-01', 'vermond-ledmirrorch-75-77',
  'vermond-ledmirrorch', 'vermond-ledmirror', 'vermond-g9-a-type', 'vermond-g9-c-type']);

test('카탈로그: 9,645종 · ID 중복 없음 · 검수 값은 세 가지뿐', () => {
  /* v40.25 — 예림 도어·바디재 116종 + 한솔홈데코 1종 삭제(대표 지시)
     v40.26 — 신규 브랜드 2,561종 병합(6,741 → 9,302)
     v40.28 — 영림 인테리어필름 343종 병합(9,302 → 9,645)
     v40.35 — 2026-12-09 수집 7파일 3,084종 병합 + 이미지 패치(9,651 → 12,735)
     v40.36 — 파티션 3 · SMC 천장 5 · 이너솔 3 · 힘펠 37 · 도어유리 1 병합(12,735 → 12,784)
     v40.38 — 조명 베르몬드 33 · 루이스폴센 176 · 두영조명 75 병합(12,784 → 13,068)
     v40.39 — 욕실 파티션 목록 정리 + 바닥~천장 일자형 `유리파티션` 1종 추가(13,068 → 13,069)
     v40.41 — 부족 분류 6종 2,015종 병합(13,069 → 15,084)
     v40.49 — 몰딩에서 재현하늘창 212종 제거(15,084 → 14,872)
     v40.50 — 창호에서 재현하늘창 제외 3종 제거(14,872 → 14,869)
     v40.58 — 동아글라스 33종 전수 삭제(14,869 → 14,836) */
  assert.equal(catalog.length, 14836);
  const ids = new Set();
  const allowed = new Set(['검수완료', '검수대기', '검수보류']);
  for (const m of catalog) {
    assert.ok(m.id && !ids.has(m.id), 'ID 가 비었거나 중복입니다: ' + m.id);
    ids.add(m.id);
    assert.ok(allowed.has(m.inspection_status), 'inspection_status 가 이상합니다: ' + m.id + ' → ' + m.inspection_status);
  }
  assert.equal(ids.size, catalog.length);
});

test('카탈로그: proposal_ok 는 검수완료와 정확히 일치한다', () => {
  let ok = 0;
  for (const m of catalog) {
    const want = m.inspection_status === '검수완료' && !LIGHT_ACCESSORY.has(m.id);
    assert.equal(m.proposal_ok === true, want, '검수 상태와 proposal_ok 가 어긋납니다: ' + m.id);
    if (want) ok++;
  }
  assert.equal(ok, 14823, '검수완료 건수가 바뀌었습니다');  /* v40.49·50 재현하늘창 215종(15,071 → 14,856) · v40.58 동아글라스 33종(→ 14,823) 제거 */
  const hold = catalog.filter((m) => m.inspection_status === '검수보류').length;
  const wait = catalog.filter((m) => m.inspection_status === '검수대기').length;
  assert.equal(hold, 0, '미검수 자재는 카탈로그에 남기지 않습니다');
  assert.equal(wait, 0, '미검수 자재는 카탈로그에 남기지 않습니다');
});

test('카탈로그: 제안서에 쓸 수 있는 자재만 남는다(미검수·품절·할인배지 정리)', () => {
  /* v40.11 — 사용자 지시: 미검수 자재 전부 삭제, 윤현상재(수입) 할인%·Special Price·SOLD OUT 컷 삭제.
     v40.13 — 하츠(haatzmall) 쇼핑몰 배지가 남은 54종(대체 컷 없음) 삭제, 카티파티 공식 컷의 KATY PATY 워터마크 제거.
     카티파티 8종은 대표 지시(2026-12-08)대로 공식 사이트에도 로고 없는 컷이 없어 사진을 비우고 카드에 색상 스와치·"사진 없음" 자리표시로 둔다.
     원래 이미지 URL 은 작업 폴더 backups/katypaty-image-urls-v4012.json 에 남겨 두어 한 줄로 되돌릴 수 있다. */
  const NO_PHOTO = new Set(['katypaty-roo-10', 'katypaty-roo-2', 'katypaty-roo-17', 'katypaty-roox-544',
    'katypaty-roox-548', 'katypaty-pura-366', 'katypaty-pura-493', 'katypaty-roo-1891']);
  let noPhoto = 0;
  /* v40.14 — 줄눈 색상은 공식 사이트에 색상별 제품 컷이 없고 색상값(팔레트)만 있다.
     그런 항목은 사진 대신 공식 색상값을 두고 카드에는 색상 칩으로 보인다(img_quality 로 구분한다). */
  const SWATCH = (m) => !m.image_url && /^#[0-9a-fA-F]{6}$/.test(String(m.color_hex || ''))
    && m.img_quality === '공식 색상표(디지털 색)';
  let swatch = 0;
  for (const m of catalog) {
    if (LIGHT_ACCESSORY.has(m.id)) {
      /* 조명 부속 13종 — 검수완료 · 제안서 제외(사진은 있다). */
      assert.equal(m.proposal_ok, false, '조명 부속이 제안서 자재로 남아 있습니다: ' + m.id);
      assert.ok(m.image_url, '조명 부속에 사진이 없습니다: ' + m.id);
      continue;
    }
    assert.equal(m.proposal_ok, true, '미검수 자재가 남아 있습니다: ' + m.id);
    assert.equal(m.inspection_status, '검수완료', '검수완료가 아닌 자재가 남아 있습니다: ' + m.id);
    if (NO_PHOTO.has(m.id)) {
      assert.ok(!m.image_url, '워터마크 컷을 비워 둔 카티파티 항목에 사진이 남아 있습니다: ' + m.id);
      noPhoto++;
      continue;
    }
    /* v40.58 — 사진은 image_url 또는 image 칸에 있다(앱은 image || image_url 로 읽는다). 도어락 6종은 image 칸. */
    if (!m.image_url && !m.image) {
      assert.ok(SWATCH(m), '사진이 없는 자재는 공식 색상값(색상 칩)이 있어야 합니다: ' + m.id);
      swatch++;
      continue;
    }
    assert.ok(!/KATY PATY/i.test(String(m.image_url || m.image)), '브랜드 워터마크가 있는 카티파티 컷이 남아 있습니다: ' + m.id);
  }
  assert.equal(noPhoto, 8, '사진 없이 두는 카티파티 항목이 8종이 아닙니다');
  assert.equal(swatch, 0, '줄눈 색상 104종은 앱 안 색상 칩 이미지를 가져야 합니다');
  /* v40.35 — 줄눈 색상 104종은 공식 색상값 대신 앱 안에 둔 색상 칩 이미지(`/data/grout/*.png`)로 바뀌었다.
     사진이 없는 자재는 이제 카티파티 8종(대표 지시로 사진을 비우고 색상 스와치로 보여 준다) 뿐이다. */
  const groutChip = catalog.filter((m) => String(m.image_url || '').startsWith('/data/grout/'));
  assert.equal(groutChip.length, 114, '앱 안 줄눈 칩 이미지를 쓰는 항목이 114종이 아닙니다(신규 104 + 기존 10)');
  const haatzBadge = catalog.filter((m) => /쇼핑몰 배지(무상A\/S·복합연동) 표시가 이미지에 남아 있음/.test(String(m.img_quality_note || '')));
  assert.equal(haatzBadge.length, 0, '하츠 쇼핑몰 배지 컷이 남아 있습니다: ' + haatzBadge.map((m) => m.id).join(', '));
  const bad = catalog.filter((m) => /sold\s*-?\s*out/i.test(JSON.stringify(m)));
  assert.equal(bad.length, 0, '품절(SOLD OUT) 표기가 남아 있습니다: ' + bad.map((m) => m.id).join(', '));
});

test('gate: 제안서 고르기(슬롯·공통·줄눈·추가)에서만 켜지고, 전체 보기면 꺼진다', () => {
  const ctx = createContext({ state: {}, String, RegExp });
  runInContext(extractFunction(core, 'matProposalGateOn'), ctx);
  for (const mode of ['slot', 'common', 'grout', 'extra']) {
    ctx.state = { matPick: { mode }, matShowAll: false };
    assert.equal(ctx.matProposalGateOn(), true, mode + ' 에서 gate 가 켜져야 합니다');
    ctx.state.matShowAll = true;
    assert.equal(ctx.matProposalGateOn(), false, mode + ' 에서 전체 보기면 gate 가 꺼져야 합니다');
  }
  for (const mode of ['manual', 'lib', '']) {
    ctx.state = { matPick: { mode }, matShowAll: false };
    assert.equal(ctx.matProposalGateOn(), false, mode + ' 에서는 gate 가 꺼져야 합니다');
  }
  ctx.state = { matPick: null, matShowAll: false };
  assert.equal(ctx.matProposalGateOn(), false);
});

test('applyPickedMaterial: 검수 전 자재는 넣지 않고 알린다', () => {
  const toasts = [];
  const ctx = createContext({
    state: { matPick: { mode: 'slot', itemId: 'x' } },
    toast: (msg) => toasts.push(msg),
    proposalOf: () => { throw new Error('검수 전 자재인데 제안서를 건드렸습니다'); },
    String, RegExp,
  });
  runInContext(extractFunction(core, 'applyPickedMaterial'), ctx);
  ctx.applyPickedMaterial({ id: 'm1', proposalOk: false });
  assert.equal(toasts.length, 1, '안내가 한 번 나가야 합니다');
  assert.match(toasts[0], /검수 완료/);
});

test('api/materials.js: inspection_status 를 받아 proposal_ok·review_status 를 맞춘다', () => {
  const parts = [extractFunction(api, 'cleanText'), extractFunction(api, 'cleanImage'),
    extractFunction(api, 'cleanUrl'), extractFunction(api, 'cleanOverridePatch')];
  for (const name of ['MAX_ID', 'MAX_BRAND', 'MAX_NAME', 'MAX_MODEL', 'MAX_SPEC', 'MAX_SUBTYPE',
    'MAX_COLOR', 'MAX_IMAGE', 'MAX_NOTE', 'MAX_SOURCE', 'MAX_OVR_NOTE']) {
    const m = api.match(new RegExp('const ' + name + ' = [^;]+;'));
    assert.ok(m, name + ' 를 찾지 못했습니다');
    parts.push(m[0]);
  }
  const cats = api.slice(api.indexOf('const CATEGORIES = {'));
  parts.push(cats.slice(0, cats.indexOf('};') + 2));
  parts.push("const REVIEW_STATUS = ['검수대기', '확인완료', '수정필요'];");
  parts.push("const INSPECTION_STATUS = ['검수완료', '검수대기', '검수보류'];");
  parts.push('const inspectionToReview = ' + api.match(/const inspectionToReview = ([^;]+);/)[1] + ';');
  parts.push('const reviewToInspection = ' + api.match(/const reviewToInspection = ([^;]+);/)[1] + ';');

  const ctx = createContext({ String, Date, encodeURIComponent });
  runInContext(parts.join('\n'), ctx);
  const patch = ctx.cleanOverridePatch;

  const done = patch({ inspection_status: '검수완료' });
  assert.equal(done.inspection_status, '검수완료');
  assert.equal(done.review_status, '확인완료');
  assert.equal(done.proposal_ok, true);

  const hold = patch({ inspection_status: '검수보류' });
  assert.equal(hold.review_status, '수정필요');
  assert.equal(hold.proposal_ok, false);

  const wait = patch({ inspection_status: '검수대기' });
  assert.equal(wait.review_status, '검수대기');
  assert.equal(wait.proposal_ok, false);

  const bad = patch({ inspection_status: '아무거나' });
  assert.equal(bad.inspection_status, '검수대기', '모르는 값은 검수대기로 눌러야 합니다');
  assert.equal(bad.proposal_ok, false);

  /* 예전 화면(검수 상태 없이 review_status 만)도 같은 규칙으로 맞춘다. */
  const legacyOk = patch({ review_status: '확인완료' });
  assert.equal(legacyOk.inspection_status, '검수완료');
  assert.equal(legacyOk.proposal_ok, true);
  const legacyFix = patch({ review_status: '수정필요' });
  assert.equal(legacyFix.inspection_status, '검수보류');
  assert.equal(legacyFix.proposal_ok, false);
});
