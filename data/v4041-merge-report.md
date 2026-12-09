# v40.41 병합 보고서 (배포 커밋용)

작성: 2026-12-09 · 기준 커밋: 946a833 (v40.40) · 대상: `data/v4041-image-polish.json` + `data/v4041-category-expand.json` + `data/v4041-logos.json`

## 1. 카탈로그 병합

| 항목 | 값 |
|---|---|
| 병합 전 | 13,069종 |
| 병합 | +2,015종 |
| 병합 후 | **15,084종** |
| ID 중복(기존·신규 내부) | 0건 |
| 브랜드+모델 중복 | 0건 |
| 검수완료 · proposal_ok | 15,084 / 15,071 (조명 부속 13종은 제안서 제외 — v40.38 규칙) |

분류별 병합 후: 걸레받이 **26** · 몰딩 **456**(화면에서 몰딩 334 + 데코몰딩 122) · 방문하드웨어 **382**(일반손잡이 340 · 히든도어용 42) ·
가구 필름 **1,121** · 유리·거울 **42** · 빌트인 조리기기 **163** · 세라믹 상판 **725** · 문틀(문짝·도어) **392** 합산.

백업: `/workspace/backups/materials-catalog/materials-catalog.before-v4041.json` · `brand-logos.before-v4041.json`

## 2. 이미지 품질 패치 적용

| 묶음 | 계획 | 실제 적용 |
|---|---|---|
| 계림바스 | 19 | 19건 `image_url` → `/data/kelim/*.png` (640×640) |
| 티앤피세라믹 | 140 | 140건 `image_url` → `/data/tnp/*.jpg`, 미확보 10건은 기존 `/data/tnp-tile/*` 유지 |
| 두영조명 | 18 | **11건만 반영** — 아래 3) 참조 |
| 욕실 조적파티션 | 1 | `image_url` → `/data/bath-partition/masonry-partition-stock.jpg`, `image_origin`·`img_quality`·`note` → 무료 스톡(참고 이미지). 원본 `juck-partition.jpg` 보존 |

브라우저 실측에서 `/data/tnp/` 448장(기존 308 + 신규 140) · `/data/kelim/` 19장 · `/data/lighting/dooyoung/` 75장 모두 로드, 깨진 사진 0.

## 3. 두영조명 18건 중 7건은 되돌림 (판단 근거)

수집분의 새 크롭 18장 중 7장이 **규격표·치수도 조각만 잡힌 띠 이미지**였다(600×78 ~ 600×168). 카드에서 세로로 늘어나 보이는
저품질 컷이라, 해당 7종은 v40.38 공식 목록컷(600~700px, 제품이 보이는 컷)을 그대로 두었다.

- 되돌린 7종: dooyoung-557 · 560 · 561 · 562 · 565 · 568 · 569
- 반영 11종: dooyoung-516 · 546 · 554 · 555 · 556 · 558 · 559 · 563 · 564 · 566 · 567 (규격표 없는 제품 사진만 크롭)
- 미확보 1종: dooyoung-596 (로고가 합성된 컷뿐 — 기존 유지)

## 4. 로고

`public/data/brand-logos.json` 76 → **82종**(도무스메탈 · 동아글라스 · 브라운스톤 · 파나리아 · 폰도발레 · 재현하늘창).
`public/js/brand-logos.js` `OFFICIAL` 6종 + `ALIAS` 보강(`누오보코르소(이태리)` · `라미남(이태리)` · `폰도발레(이태리)` · `파나리아(이태리)` · `도무스`/`DOMUS` · `DONGAGLASS` · `BrownStone` · `JAEHYUN INTEX` 등).
이미지 로고가 없는 락소(LAXO)는 인라인 SVG 워드마크를 새로 그렸다(브랜드 줄이 글자 배지로 보이지 않게).

전체 77개 브랜드 중 공식 이미지 로고 65 · 인라인 SVG 2(비반트·락소) · 이니셜 심볼 10(힘펠·VIGO·이삼건축·아틀라스콩코드·깔레·가르데니아·이노솔·바리솔·미러솔·공통).

## 5. 검증

- `node --test` 170/173 — 실패 3건은 v40.39·v40.40과 같은 기존 실패(`hw-gateman-gp300un` 색상값, 팝업 테마 2건). 신규 실패 0.
- `node scripts/slim-catalog.mjs --check` ok · `node tools/readable-css.mjs --check` ok · `python3 scripts/make-admin.py --check` ok
- 390×844 실측 `tools/v4041-check.mjs` 34/34, 콘솔 오류 0
