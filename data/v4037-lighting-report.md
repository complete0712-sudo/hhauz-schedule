# v40.37 · 조명 브랜드 전수 수집 보고 (베르몬드 + 루이스폴센 + 두영조명)

- 수집일: 2026-12-09
- 결과 파일: `data/v4037-lighting.json` (284건, 이 중 제안서 사용 가능 271건)
- 로고 매핑: `data/v4037-lighting-logos.json` (3종, `public/data/brand-logos/{slug}.png`)
- 대상 카테고리: `lighting` (기존 카탈로그의 `sub_type` 4종 체계 그대로 사용)

## 1. 브랜드별 수집 결과

| 브랜드 | 건수 | 등기구(제안 가능) | sub_type 분포 | 출처 |
|---|---|---|---|---|
| 베르몬드(VERMOND) | 33 | 20 | 직부·펜던트·벽등 20 / 센서등·레일·기타 13(전구·부속) | vermond.co.kr 공식몰 SHOP 카탈로그 |
| 루이스폴센(Louis Poulsen) | 176 | 176 | 직부·펜던트·벽등 133 / 다운라이트(매입등) 17 / 센서등·레일·기타 21 / 간접조명(T5·라인) 5 | louispoulsen.com 공식 제품 피드 + 제품 페이지 |
| 두영조명(DOOYOUNG) | 75 | 75 | 직부·펜던트·벽등 34 / 센서등·레일·기타 32 / 다운라이트(매입등) 9 | dy-l.co.kr 공식 제품소개 6개 분류 |
| **합계** | **284** | **271** | | |

전체 sub_type 분포: 직부·펜던트·벽등 187 · 센서등·레일·기타 66 · 다운라이트(매입등) 26 · 간접조명(T5·라인) 5

## 2. 브랜드별 수집 방법과 범위

### 베르몬드(VERMOND) — 33건
- 공식몰(식스샵) 카탈로그 API(`/apis/mall/shop/products-catalog`)로 SHOP 전체 상품 33건을 받아, 제품 페이지의 JSON-LD·옵션(색상)·규격 문구로 항목을 채웠다.
- 등기구 20건: WAVE·PLOP·GLO·LEN·DEW·OPTICA 벽등, Flare Wall Lamp, RICO·Sonnet·Ruum XL/S·MUKA 펜던트, TOSKA·WAVE·HEYBO(3색)·Saint·Ruum 테이블, Ruum Floor.
- 나머지 13건은 전구·전선·유리 패널·GX53 뒷판 등 부속으로, `proposal_ok=false`.
- 제외: **FLUSH Bracket (4color)** — 제품 페이지는 살아 있으나 공식몰 카탈로그·카테고리에 없어 판매 종료로 판단.
- 가격: 공식몰 정가(KRW) `price_official`로 기록. 품절 여부 `sold_out` 표기(Ruum 계열·HEYBO Cream Beige·MUKA·G9 C-type은 품절).

### 루이스폴센(Louis Poulsen) — 176건
- 공식 Google 제품 피드(`https://www.louispoulsen.com/product-feed.xml`, 4,683개 변형)를 제품 단위(224개)로 묶고, 그중 **등기구 176개**를 수집.
- 제품 페이지에서 변형표(치수·색상·광원·광속·IP등급·제품번호), 재질·마감, 광원 개념 설명을 읽어 `spec`·`model`(10자리 제품번호)·`designer`(디자이너)로 정리.
- 제외: 스페어파트 122 · LED 키트 22 · 트랙 2 · 한정판 컬렉션 24(기존 제품의 에디션).
- 가격은 영국 공식몰 GBP 기준(`price_gbp`)만 있어 원화 표기는 하지 않았다(국내는 유통사 문의).
- 링크는 국내에서 바로 열리는 한국어 제품 페이지(`/ko-kr/...`)로 넣고, 영문 원문은 `source_url_en`에 함께 남겼다.

### 두영조명(DOOYOUNG) — 75건
- 공식 사이트 제품소개 6개 분류(신제품·LED램프·홈조명·실내조명·실외&오피스·조달제품)와 하위 45개 분류를 모두 넘겨 **중복 없이 75개 제품**을 확인. 조달제품 분류는 등록 제품이 없었다.
- 각 제품 상세 페이지에서 적용분야(가정·사무실·상가 등)를 읽어 `note`·`spaces`에 반영.
- 규격은 제조사가 제품명에만 표기하고 있어(예: `LED 십자등 85w - 국산 스위치,일반타입`) 이름에서 W·인치·3색변환·센서 여부를 뽑아 `spec`으로 정리했고, 세부 규격표는 상세 이미지에만 있어 `verify_reason`에 그 사실을 적었다.

## 3. 로고

| 브랜드 | 파일 | 원본 | 비고 |
|---|---|---|---|
| 베르몬드 | `/data/brand-logos/vermond.png` | 공식몰 파비콘·애플터치아이콘(512px) | 다크 타일 위 화이트 VM 모노그램. `light=true` |
| 루이스폴센 | `/data/brand-logos/louispoulsen.png` | 공식 사이트 헤더 인라인 SVG 워드마크 | 1400px 렌더 후 여백 제거, 315×72 |
| 두영조명(DOOYOUNG) | `/data/brand-logos/dooyoung.png` | dy-l.co.kr/images/logo.png | 194×42 → 332×72 확대 |

`data/v4037-lighting-logos.json`에 `brand/slug/file/kind/light/aliases/source_url/source_page/note` 형식으로 정리했다.
`public/data/brand-logos.json`은 이 작업에서 건드리지 않았다(통합 단계에서 합치면 된다).

## 4. 검증

- **이미지**: 284건 전부 HTTP 200 + `image/*` 응답, 실제 디코딩 성공(0바이트·깨짐 없음).
- **중복 이미지**: 4쌍이 같은 공식 사진을 공유한다 — 베르몬드 유리 패널/리퍼브, LED 미러 램프 온오프/디밍(같은 부품 사진), 루이스폴센 AJ Eklipta 천장/벽, Panthella 플로어/The Originals. 모두 제조사가 같은 사진을 쓰는 경우다.
- **저해상**: 두영조명 14건이 300px 미만(제조사 원본 업로드 자체가 작음, 목록·상세 모두 같은 크기). 나머지는 400px 이상.
- **공간 값**: 카탈로그가 쓰는 8개 값(현관·거실·주방·안방·작은방·욕실·발코니·공통)으로 맞췄다(침실→안방, 식탁→거실, 외부/사무/상업→공통, 복도→현관).
- **루이스폴센 규격**: `spec`에는 광원·광속·IP등급·치수(mm, 원형은 Ø)만 넣고, 영문 재질 설명은 `material` 필드로 분리했다. 가격은 등기구 변형만 골라 최저~최고(GBP)로 계산했다(부속 변형 가격 제외).
- **ID**: 기존 `materials-catalog.json` 12,784건과 충돌 0건(`vermond-`, `louispoulsen-`, `dooyoung-` 접두).
- **카탈로그 미수정**: `public/data/materials-catalog.json`·`public/js/*`·git commit은 이 작업에서 손대지 않았다.

## 5. 인기 순위(네이버 쇼핑·오늘의집) — 조회 불가

- 오늘의집(ohou.se) 검색: 서버에서 `403 Access Denied`, 브라우저로 열면 "서비스 이용에 불편을 드려 죄송해요" 차단 페이지.
- 네이버 쇼핑(search.shopping.naver.com): 비로그인 검색이 `nid.naver.com` 로그인으로 리다이렉트.
- 두 채널 모두 로그인·우회 없이 접근하지 않았고, `popular_rank`는 비워 두었다(`popular_rank_status: blocked`).

## 6. 남은 판단

- 루이스폴센 가격은 GBP뿐이라 원화가 필요하면 환율·유통마진을 태워 별도 산정해야 한다.
- 두영조명은 규격이 이름 수준이라, 제안서에 규격을 크게 쓰려면 제조사 상세 이미지를 사람이 확인해야 한다.
- 기존 조명 카탈로그는 레드밴스 188건뿐이었고, 이번 수집으로 3개 브랜드가 더해져 조명 472건이 된다(통합 후).
