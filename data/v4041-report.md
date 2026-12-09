# v40.41 자재 이미지 4종 품질 개선 보고

- 생성: 2026-12-09T12:32:59+09:00
- 기준 커밋: 946a833 (v40.40)
- 패치 파일: `data/v4041-image-polish.json`
- ⚠️ public/data/materials-catalog.json · public/js/* · git commit/push 는 병행 작업(🛠️ 고객제안서 최상단 상호명 직접 입력 v40.40) 충돌 방지를 위해 이번 작업에서 손대지 않았습니다. 아래 패치를 병합해야 화면에 반영됩니다.

## 결과 요약

| 항목 | 교체 | 잔여 미확보 |
|---|---|---|
| 욕실 조적파티션 | 1 | 0 |
| 두영조명 | 18 | 1 |
| 티앤피세라믹(TNP) | 140 | 10 |
| 계림바스(계림) | 19 | 0 |

## 1. 욕실 조적파티션

- 교체: `/data/bath-partition/juck-partition.jpg` → `/data/bath-partition/masonry-partition-stock.jpg` (1600×1221, 321,127B)
- 출처: https://www.pexels.com/photo/shower-in-bathroom-12700528/ · Pexels License (무료 · 상업적 이용 가능 · 저작자 표시 불필요)
- 비고: 워크씨엔 로고/워터마크가 박힌 기존 시공사진을 대체하는 무료 스톡 컷(반조적 반높이 타일벽 + 상부 유리 샤워 파티션). 시공 실적 사진이 아니므로 카탈로그 note의 "실제 시공 사진(워크씨엔 파티션·샤워부스)" 문구와 image_origin을 "무료 스톡(참고 이미지)"로 함께 바꿔야 함. 기존 파일은 그대로 보존.
- **주의**: 기존 파일(juck-partition.jpg)은 삭제하지 않고 보존했습니다. 카탈로그 note의 "실제 시공 사진(워크씨엔…)" 문구와 `image_origin`은 스톡 이미지에 맞게 함께 수정해야 합니다.

## 2. 두영조명

- 교체 18건: dooyoung-516, dooyoung-546, dooyoung-554, dooyoung-555, dooyoung-556, dooyoung-557, dooyoung-558, dooyoung-559, dooyoung-560, dooyoung-561, dooyoung-562, dooyoung-563, dooyoung-564, dooyoung-565, dooyoung-566, dooyoung-567, dooyoung-568, dooyoung-569
- 방식: 각 제품 공식 상세 페이지의 "내용" 이미지(800×900 내외)에서 규격표·치수도가 없는 제품 사진 영역만 검출해 크롭 → 최대 3배 업스케일(600px 기준) 후 JPG 저장
- 파일명은 기존과 동일(`/data/lighting/dooyoung/dooyoung-N.jpg`)하므로 카탈로그 `image_url` 변경 불필요
- 미확보: dooyoung-596 — 현재 컷에 "New 이지홈 Lighting" 로고가 합성되어 있고, 공식 상세는 카탈로그형 합성 이미지(제품+규격표)뿐이라 로고 없는 단독 제품컷을 확보하지 못함

## 3. 티앤피세라믹(TNP) 150건

- 교체 140건 → `/data/tnp/tnp-<품번>.jpg` (카탈로그 `image_url`을 `/data/tnp-tile/…`에서 이 경로로 바꿔야 반영)
- 방식: 공식 타일플랜 품목 페이지의 스와치/제품시트(780~800px 폭, 1,200~2,300px 높이 GIF)에서 흰 배경·텍스트·규격표를 제외한 타일 면만 검출·크롭. 시트가 연한 색이라 자동 검출이 안 되는 건 밴드 검출+수동 크롭

### 미확보 10건

| ID | 품명 | 사유 |
|---|---|---|
| tnp-1550033530 | ARTISAN 아티산 | 상품 페이지 삭제(에디터 이미지 0건) |
| tnp-1550207871 | STONE PIT 스톤핏 | 상품 페이지 삭제(에디터 이미지 0건) |
| tnp-1577422216 | ARDESIA 아르데시아 | 상품 페이지 삭제(상품 없음 안내) |
| tnp-1598497133 | SHAPE 쉐이프 | 상품 페이지 삭제(상품 없음 안내) |
| tnp-1692926768 | ROMAN TRAVERTINO 로만 트라버티노 | 상품 페이지 삭제(상품 없음 안내) |
| tnp-1550135267 | MIAMI 마이애미 | 상품 페이지 삭제(상품 없음 안내) |
| tnp-1661151119 | SPLIT LOOP 스플릿 루프 | 제품 면 사진 없이 연출 오브제(나무 진열대) 컷만 제공 |
| tnp-1668761939 | VIBE 바이브 | 60px 미만 소형 컬러칩 팔레트뿐 — 단독컷 확보 불가 |
| tnp-1718756882 | VALDORCIA 발도르시아 | 라벨 포함 스와치 그리드(140px 미만)뿐 — 단독컷 확보 불가 |
| tnp-1664945505 | COSTA NOVA 코스타 노바 | 컬러칩 팔레트 도식(라벨 포함)만 제공 — 단독컷 확보 불가 |

## 4. 계림바스(계림) 19건

- C/D 병기 모델의 C형 단독 모델을 공식 사이트(modelcode)에서 조회 → 1080×1080 제품컷 확보 → 640×640 PNG로 경량화해 `/data/kelim/<id>.png` 저장
- 모든 건 HTTP 200 · `image/png` · 1080×1080 바이트 확인 후 저장
  - kl-KBAC100SD KBAC-100S/D 샤워욕조용 → /data/kelim/kl-KBAC100SD.png (307,618B 원본)
  - kl-KBBC200CD KBBC-200C/D 샤워욕조용 → /data/kelim/kl-KBBC200CD.png (272,410B 원본)
  - kl-KBU900CD KBU-900C/D 샤워욕조용 → /data/kelim/kl-KBU900CD.png (235,152B 원본)
  - (나머지 16건 동일 방식, 상세는 패치 JSON 참조)
