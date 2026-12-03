# 하우즈 현장공정표 (hhauz-schedule)

단지별 인테리어 공정표를 **관리자은 실시간으로 수정**하고, **고객·협력업체는 링크로 보기만** 하는 웹앱입니다.
피클 앱 없이 `https://hhauz-schedule.vercel.app` 주소로 열립니다.

- 프런트: `public/index.html` (단일 HTML · 사진 글자용 Pretendard만 CDN, 없으면 기기 폰트로 폴백) · `public/admin.html`·`public/partner.html` 은 같은 코드에서 파생
- API: `api/schedule.js`, `api/photo.js` (Vercel Serverless Functions + Vercel Blob)
- 저장소: Vercel Blob
  - `schedule/state.json` — 현장·공정·정산·계약서·작업지시서 목록과 이미지별 태그·표시(그림·글자) JSON (파일은 id만 들어가 가볍게 유지)
  - `photos/{id}` — 공정별 마감사진 바이너리 (JPEG/PNG/WebP, 4MB 이하)
  - `docs/{id}` — 계약서 파일 바이너리 (PDF/JPEG/PNG/WebP, 4MB 이하) · 관리자 전용
  - `workorders/{id}` — 작업지시서 파일 바이너리 (PDF/JPEG/PNG/WebP, 4MB 이하) · 고객도 열람
- 옛 Netlify 배포본(`netlify/`, `hhauz-schedule.netlify.app`)은 무료 크레딧 소진으로 멈춰 있고, 최신 본선은 Vercel입니다.

## 화면 모드

| 모드 | 들어가는 방법 | 할 수 있는 일 |
|---|---|---|
| 보기 전용 (기본) | 주소 그대로 접속 (`/`) | 현장·공정·진행률 조회, 20초 자동 새로고침, 수동 새로고침, 관리자가 켠 경우 입금 예정일 확인 |
| 관리자 편집 | `/admin` 또는 `?edit=1` → 4자리 PIN | 현장 추가·수정·삭제, 공정 완료 체크, 일정·순서·담당·메모 수정, 마감사진 첨부, **작업지시서 첨부·공개 설정**, **정산(선금·중도금·잔금) 관리, 계약서 첨부**, 이미지 태그 삭제 |
| 고객 태그·표시 | 아파트명 + 동·호수로 연 현장 | 마감사진·작업지시서를 크게 보고 이미지마다 태그 남기기, **✏️ 그리기·T 텍스트로 그림·글자 남기기** |
| 시공자용 (협력업체) | 관리자가 보낸 `/partner?site=<현장 id>&k=<키>` 링크 | **그 현장 하나만** 일정·작업지시서·현장사진 열람. 로그인·동호수 입력 없음, 수정·태그·그리기 없음 |

편집 권한은 PIN으로 발급한 토큰(90일)을 브라우저 `localStorage`(`hhauz:edit-token`)에 보관합니다.
`편집 중 · 나가기`를 누르면 토큰이 지워지고 보기 전용으로 돌아갑니다.
보기 전용 화면에서는 체크·추가·수정·삭제 버튼이 아예 그려지지 않고, 서버도 토큰 없는 쓰기 요청을 401로 거부합니다.

## 현장 공통정보 · 시공자용 화면

### 현장 공통정보 (고객 · 시공자 공통)

`새 현장` / `현장 수정` 모달에서 세 항목을 선택 입력으로 넣습니다.

- `lobbyPin` 공동현관 비밀번호 · `doorPin` 세대현관 비밀번호 · `managerPhone` 담당자 연락처
- 입력된 항목만 현장 상단 정보 카드에 줄로 나옵니다. 비밀번호 옆 `복사` 버튼은 클립보드 복사 + 토스트,
  담당자 연락처는 탭하면 바로 전화(`tel:`)가 걸리고 복사 버튼도 함께 있습니다.
- 고객·시공자·관리자 화면 모두 같은 카드를 쓰며, 동·호수가 잠긴 현장 응답에는 값이 아예 없습니다.

### 시공자(협력업체) 전용 `/partner` — 완전 보기 전용

- 관리자 화면 현장 헤더의 `👷 시공자용 링크 복사` 를 누르면 카톡 전달용 문구까지 함께 복사됩니다.
  링크는 `/partner?site=<현장 id>&k=<partnerKey>` 이고, `partnerKey` 는 현장마다 서버가 자동 발급합니다
  (이 기능 이전에 만든 현장도 관리자 화면을 열면 자동 백필).
- 시공자는 로그인도 동·호수 입력도 없이 그 현장 **하나만** 봅니다. 키가 틀리면 403, 다른 현장은 응답에 없습니다.
- 서버(`api/schedule.js`)가 시공자 응답에서 **완전히 빼는 것**: 계약서(`contracts`), 정산(`payments`),
  동·호수 확인값(`viewPin`), 고객 태그(`by === '고객'`), 고객 그림·글자 주석(`by === '고객'`).
- 서버가 내려주는 것: 공정 일정, 현장 공통정보 3종, 마감사진,
  **작업지시서 파일·메모(고객 공개 토글과 무관하게 항상)**, 관리자 태그·관리자 마킹.
- `/partner` 화면에는 그리기·텍스트·태그 입력 버튼, 정산·계약서 영역, 편집·삭제 버튼이 없습니다.
- 카톡 썸네일은 `og-card-partner.png`(어두운 스튜디오 톤 · `협력업체용` / `HHAUZ · PARTNER`)로 따로 나갑니다.

## 정산 · 계약서 (관리자 전용)

`💰 정산 · 계약서 (관리자 전용)` 카드는 관리자으로 로그인했을 때만 현장 카드 아래에 나타납니다.

- 선금 / 중도금 / 잔금 각각 **금액·입금 예정일·입금 완료·메모**를 입력하면 자동 저장되고, 합계·입금·미수금이 바로 계산됩니다.
- `고객 화면에 입금 예정일 표시` 스위치를 켜면 고객 화면에 **날짜와 입금 여부만** 보입니다.
  금액(`amount`)과 메모(`memo`)는 서버가 고객 응답에서 아예 제거하므로 화면을 넘어설 수 없습니다.
- **계약서 첨부**: PDF·사진을 최대 10개(파일당 4MB)까지 올리고 보기·내려받기·삭제할 수 있습니다.
  계약서 목록과 파일 열람은 모두 관리자 토큰이 있어야 하며, 고객 응답에는 포함되지 않습니다.

## 손익정산 (관리자 전용)

관리자(`/admin`)로 로그인하면 상단에 `📋 공정표` / `💰 손익정산` 탭이 생깁니다. 고객·시공자 화면에는 이 탭도, 손익 데이터도 없습니다.

- **사업 전체**: 총 계약매출 · 총 지출(세전) · 총 순이익 · 평균 마진율(총 순이익 ÷ 총 계약매출).
  부가세 매입 · 원천세 납부 · 부가세 포함 실지출도 함께 보여줍니다.
- **현장별 손익**: 현장마다 매출·지출·순이익·마진율이 한 줄로 나오고, 누르면 아래 상세가 그 현장으로 바뀝니다.
- **계약매출**: 기본은 선금+중도금+잔금 합계. `총 계약금액` 을 직접 넣으면 그 금액을 쓰고, 비우면(자동으로 되돌리기) 다시 합계 기준으로 돌아갑니다.
- **지출 기록** — 날짜 · 증빙구분 · 공종/항목 · 업체/작업자 · 금액 · 메모. 증빙구분별로 자동 계산됩니다.
  | 증빙구분 | 입력 | 자동 계산 |
  |---|---|---|
  | 세금계산서 | 공급가(세전) | 부가세 10% · 합계 = 공급가+부가세 |
  | 세금계산서 + 부가세 포함 토글 | 총액 | 공급가 = 총액÷1.1 · 부가세 = 차액 (역산) |
  | 원천징수 3.3% | 총 인건비(세전) | 원천세 3.3%(소득3%+지방0.3%) · 실지급 = 총액−원천세 |
  | 간이영수증·현금 / 카드·기타 | 금액 | 입력 금액 그대로 |
- **손익 지출 기준은 세전 금액**(공급가 · 총 인건비)입니다. 부가세 매입액과 원천세 납부액은 따로 합산해 신고·납부에 쓸 수 있고, 실지출(부가세 포함·원천세 차감 후)도 별도로 보입니다.
- 지출은 추가·수정·삭제할 수 있고, `⬇ CSV(엑셀) 내려받기` 로 **UTF-8 BOM** CSV(엑셀에서 한글 안 깨짐)를 받습니다. 열: 날짜·증빙구분·공종/항목·업체/작업자·입력금액·부가세포함·공급가(세전)·부가세·원천세·실지출·메모 + 합계/계약매출/순이익 요약행.
- 서버가 입력값에서 공급가·세액·실지급액을 다시 계산해 저장합니다(화면 계산과 어긋난 값은 저장되지 않음). 현장당 지출 300건까지.
- 고객·시공자 응답에는 `finance` 키 자체가 없습니다(관리자 토큰이 있을 때만 내려갑니다).

## 현장 백업(ZIP) · 저장소 완전 삭제

공사를 마친 현장은 자료를 한 번에 내려받아 보관하고, 서버 저장소(Redis)에서 통째로 지워 용량을 비웁니다.

- **📦 현장 백업(ZIP)** — 현장을 고른 상태에서 현장 헤더의 `📦 현장 백업(ZIP)`(또는 하단 링크)을 누르면
  그 현장 자료 전부를 **`{현장명}_백업_{YYYY-MM-DD}.zip`** 한 파일로 내려받습니다.
  - `00_현장요약_공정일정.txt` — 현장명·평형·기간·동호수·공통정보, 정산 요약, 공정별 일정·상태·담당·메모·작업지시서 메모
  - `01_손익정산.csv` — 손익정산 탭의 CSV와 같은 UTF-8 BOM(엑셀 한글 안 깨짐) 형식
  - `02_계약서/` · `03_작업지시서/{공정명}/` · `04_마감사진/{공정명}/`
  - 외부 CDN 없이 브라우저에서 만드는 무압축 ZIP(store)이고, 파일명은 UTF-8 플래그로 넣어 한글 폴더·이름이 그대로 보입니다.
  - 받지 못한 파일이 있어도 백업은 끝까지 진행되고, 그 목록과 사유가 `누락파일안내.txt`로 ZIP에 함께 들어갑니다.
- **🗑 저장소까지 완전 삭제** — 현장 삭제 버튼을 누르면 바로 지우지 않고 확인 창을 띄웁니다.
  `이 현장의 일정·손익·사진·계약서·작업지시서가 저장소에서 영구 삭제됩니다. 먼저 📦 백업(ZIP)을 받으셨나요?`
  안내와 함께 **`📦 먼저 백업 받기`** / **`🗑 저장소까지 완전 삭제`** 를 고르게 하고, 백업을 마치면 토스트의 `🗑 완전 삭제`로 바로 이어갈 수 있습니다.
  삭제 시 `hhauz:state`의 현장 데이터와 그 현장에 달린 사진·계약서·작업지시서 파일 키(`hhauz:f:<kind>:<id>`, 청크 키 포함)를 저장소에서 실제로 지우고, 지운 뒤 키를 다시 읽어 비워졌는지 확인합니다(`purge` 응답).
  개별 사진·계약서·작업지시서를 지울 때도 같은 정리가 함께 일어납니다.
- **저장소 현황** — 현장 헤더 아래에 `이 현장 N건 · 사진 · 계약서 · 지시서 | 저장소 전체 N건`을 작게 보여 줍니다.

## 작업지시서 · 이미지별 태그

- **작업지시서**: 공정을 수정하면 `📋 작업지시서` 칸에서 사진·PDF를 공정당 20개(파일당 4MB)까지 올리고 보기·삭제할 수 있습니다.
  첨부된 공정 카드에는 `📋 작업지시서` 칩이 생겨 이름을 누르면 바로 열립니다(이미지는 라이트박스, PDF는 뷰어).
- `고객 화면에 작업지시서 공개` 토글로 공정별 공개 여부를 정합니다(기본 ON). 끄면 서버가 고객 응답에서 작업지시서와 그 태그를 아예 빼고 내려보냅니다.
- **이미지별 태그**: 마감사진·작업지시서 이미지를 크게 보면 그 이미지에 달린 태그 목록과 프리셋 칩(`확인 완료`, `수정 요청`, `재시공 문의` …), 직접 입력칸이 함께 나옵니다.
  썸네일에는 `🏷 N` 배지로 태그 개수가 표시되고, 좌우 스와이프로 넘기면 이미지마다 태그가 함께 바뀝니다.
- 고객은 PIN 없이 `아파트명 + 동·호수`로 연 현장에 한해 태그를 남길 수 있습니다.
  서버는 `X-Site-Tokens` 헤더의 그 현장 토큰을 검증하고, 그 현장에 실제로 있는 이미지 ID에만,
  이미지당 30개·40자 이내로 제한합니다(IP당 10분에 40회). 작성자는 서버가 자동으로 기록하며(관리자은 `관리자`, 고객은 `고객`), 라이트박스 입력칸은 태그 내용만 받습니다.
- 관리자는 라이트박스에서 태그마다 `×` 로 삭제할 수 있습니다.
- **작업지시서 메모**: 공정 편집의 `📋 작업지시서` 칸에서 최대 1,500자 메모를 여러 줄로 적을 수 있습니다.
  입력이 0.7초 멈추면 자동 저장되고(포커스는 그대로), 공정 카드에는 작업지시서 칩 아래 `📝 작업지시 메모` 로 보입니다(길면 `더보기`).
  `고객 화면에 작업지시서 공개` 가 꺼져 있으면 서버가 고객 응답에서 `workOrders`·태그와 함께 `workOrderMemo` 도 빼고 내려보냅니다.

## 사진 표시 (그림·글자 · 고객+관리자)

- 마감사진·작업지시서 이미지를 크게 본 라이트박스 위에 `그리기` 와 `텍스트` 버튼이 다크 글래스 필(SVG 아이콘 + 13.5px 화이트 텍스트)로 나란히 있습니다.
  두 버튼 모두 **관리자와 그 현장의 동·호수 링크를 가진 고객**이 쓸 수 있습니다.
- 그리기 화면: `펜` · `텍스트` · `지우개` 모드(세그먼트 컨트롤, SVG 아이콘), 색 8가지(코럴 레드·오렌지·웜 옐로우·에메랄드·스카이 블루·퍼플·화이트·차콜), 굵기/글자 크기 3단계, 되돌리기, 모두 지우기, 취소·저장.
  글자 크기는 펜 굵기와 별도 스케일(작게 3.2% · 보통 4.5% · 크게 6.2%)이라 사진 위 메모·치수에 맞게 작게 들어갑니다.
  `텍스트` 모드는 빈 곳을 탭하면 입력창이 뜨고, 넣으면 Pretendard 600(`letter-spacing -0.02em`) 글자가 들어갑니다.
  **이미 올린 글자는 드래그 없이 탭하면 수정창**이 열려 글자·색·크기를 바꿀 수 있습니다. 이번에 넣은 글자는 고객·관리자 모두, 이미 저장된 글자는 관리자가 저장하면 서버에도 반영됩니다(`update-photo-annotation`).
  넣은 글자는 그 자리에서 **끌어서 원하는 위치로 옮길 수 있습니다.** 끄는 동안 놓일 자리에 **1.5px 실선 테두리 + 네 모서리 핸들**이 떠 있고, 사진 전체로 뻗는 **십자 정렬 가이드선**(얇은 흰 점선)이 따라오며, 사진 한가운데 50% 근처에 오면 **살짝 스냅**되고 그 선이 밝게 강조됩니다. 끌고 있는 글자는 아래에 옅은 판·그림자가 깔려 **살짝 들린 느낌**으로 보입니다.
  손가락으로도 한 번에 잡히도록 글자 히트 영역에 화면 기준 **16px 여유**를 두었고, 캔버스는 `touch-action:none` 으로 스크롤·확대 간섭 없이 바로 끌립니다. 사진 경계 밖으로는 나가지 않게 좌표가 보정됩니다.
  고객은 이번에 새로 넣은 글자를 자유롭게 옮기고, 관리자는 이미 저장된 글자도 끌어 옮겨 새 좌표로 저장합니다(`move-photo-annotation`).
- 글자는 두꺼운 검정 외곽선 대신 **부드러운 다층 그림자 + 0.8px 절제된 윤곽**으로 사진 위에 자연스럽게 얹힙니다(흰·노랑은 검은 그림자, 검정은 흰 그림자).
- **원본 파일은 절대 수정·교체하지 않습니다.** 그림은 정규화(0~1) 좌표의 벡터 획, 글자는 같은 좌표계의 텍스트로
  `task.annotations[<이미지 id>]` 에 쌓이고, 라이트박스·썸네일 위에 실시간으로 겹쳐 그려집니다.
- 지우개는 픽셀이 아니라 **획·글자 단위**로 지웁니다. 되돌리기는 이번에 새로 그린 것만 취소하고, 저장 전에는 서버에 아무것도 보내지 않습니다.
- 고객은 자기 현장 사진에 표시를 남길 수만 있고, 이미 저장된 표시는 지울 수 없습니다.
- 관리자는 그리기 화면에서 `🗑 고객 표시 N개 지우기` 로 고객이 남긴 획·글자를 한 번에 지우거나,
  지우개로 지운 표시 하나하나를 지울 수 있습니다. 원본 사진은 그대로라 언제든 깨끗한 상태로 돌아갑니다.
- 제한: 이미지당 표시 60개, 획당 점 400개, 글자 120자, 색은 `#RRGGBB`. 고객 저장은 IP당 10분에 120회.

## 환경변수 (Vercel → Settings → Environment Variables)

| 이름 | 필수 | 설명 |
|---|---|---|
| `BLOB_READ_WRITE_TOKEN` | 필수 | Vercel Blob 스토어 연결 시 자동 주입됩니다. |
| `EDIT_PIN` | 권장 | 관리자 편집 PIN. **설정하지 않으면 기본값 `0000`** 이고, 앱 로그인 창에 "초기 PIN 0000" 안내가 표시됩니다. |
| `EDIT_SECRET` | 선택 | 토큰 서명 비밀값. 비워 두면 `EDIT_PIN`에서 파생됩니다. |

`EDIT_PIN`을 바꾸면 이전에 발급된 편집 토큰은 모두 무효가 됩니다.

## API

- `GET /api/schedule` → `{ ok, rev, updatedAt, pinIsDefault, sites:[...] }`
  - 관리자 토큰(Authorization: Bearer)이 있으면 `payments` 전체와 `contracts`, `finance`(계약 총액·지출 내역) 까지,
    고객에게는 `payments.showDatesToClient` 가 켜진 경우 `{ deposit:{date,paid}, ... }` 만 내려갑니다(금액·메모 없음).
  - 관리자 응답의 현장에는 `partnerKey` 가 함께 오고, 열람이 풀린 현장에는 `lobbyPin`·`doorPin`·`managerPhone` 이 옵니다.
- `GET /api/schedule?partner=1&site=<id>&k=<partnerKey>` → 시공자용 `{ ok, partner:true, rev, sites:[그 현장 하나] }`
  - 키가 틀리거나 현장이 없으면 403. 계약서·정산·동호수·고객 태그/주석은 응답에 없습니다.
- `POST /api/schedule`
  - `{"action":"login","pin":"****"}` → `{ ok, token }`
  - `{"action":"session","token":"..."}` → 토큰 유효성 확인
  - `{"action":"unlock-site","siteName":"...","pin":"101동 1204호"}` → 고객 열람 토큰
  - `{"action":"create-site","token":"...","site":{...},"tasks":[...]}`
  - `{"action":"update-site","token":"...","site":{id,name,pyeong,start,end,viewPin,clearViewPin,lobbyPin,doorPin,managerPhone}}`
    — `lobbyPin`·`doorPin`·`managerPhone` 은 보낸 경우에만 바뀝니다(예전 화면이 값을 지우지 않게).
  - `{"action":"partner-link","token":"...","siteId":"site_..."}` → `{ ok, siteId, partnerKey, siteName }` — 키가 없으면 발급해 저장
  - `{"action":"delete-site","token":"...","id":"site_..."}` → 현장과 그 현장의 사진·계약서·작업지시서 파일을 저장소에서 함께 삭제. 응답 `purge: {photos, contracts, workOrders, total, remaining}`
  - `{"action":"save-tasks","token":"...","siteId":"site_...","tasks":[...]}`
  - `{"action":"toggle-task","token":"...","siteId":"site_...","taskId":"t_...","done":true}`
  - `{"action":"save-payments","token":"...","siteId":"site_...","payments":{deposit,interim,balance,showDatesToClient}}`
  - `{"action":"save-contracts","token":"...","siteId":"site_...","contracts":[{id,name,type,size,uploadedAt}]}`
  - 손익정산 (`token` 필요, 매일 전화 정산 뒤 그대로 호출해도 되는 스키마)
    - `{"action":"add-expense","token":"...","siteId":"site_...","expense":{"id":"exp_...","date":"2026-12-03","category":"목공","vendor":"○○목공","proofType":"tax|withholding|simple|card","amountInput":1000000,"vatIncluded":false,"memo":"3차 잔금"}}`
      — `id` 는 생략 가능(서버 발급). `supplyAmount`·`taxAmount`·`netPaid` 는 서버가 계산해 응답의 `expense` 로 돌려줍니다.
    - `{"action":"update-expense","token":"...","siteId":"site_...","expense":{"id":"exp_...", ...같은 필드}}` — 없는 id면 404
    - `{"action":"delete-expense","token":"...","siteId":"site_...","expenseId":"exp_..."}`
    - `{"action":"set-contract-total","token":"...","siteId":"site_...","contractTotal":45000000}` — `0` 또는 `""` 이면 선금+중도금+잔금 자동
    - 지출 쓰기는 write-verify-retry(쓰고 다시 읽어 확인, 최대 3회)로 동시 입력에서도 잃지 않습니다.
  - `{"action":"save-workorders","token":"...","siteId":"site_...","taskId":"t_...","workOrders":[{id,name,type,size,uploadedAt}],"woPublic":true,"workOrderMemo":"여러 줄 메모"}`
    — `workOrderMemo`(최대 1,500자)는 보낸 경우에만 갱신되므로 파일 추가·삭제·공개 토글 때는 빠져도 유지됩니다.
  - `{"action":"replace-file","token":"...","siteId":"site_...","taskId":"t_...","kind":"photo|workorder","oldId":"...","newId":"...","file":{name,type,size,uploadedAt}}`
    — (예전 방식) 낙서를 합성한 새 파일 id로 기존 항목을 교체합니다. **현재 앱은 쓰지 않습니다** — 표시는 원본을 건드리지 않는 `add-photo-annotations` 벡터로만 저장됩니다.
  - `{"action":"add-photo-tag","siteId":"site_...","taskId":"t_...","fileId":"<사진·작업지시서 id>","text":"수정 요청","by":"고객"}`
    — 관리자 토큰 또는 그 현장의 동·호수 열람 토큰(`X-Site-Tokens`) 필요. 응답에 `fileId`, `tags` 와 최신 상태를 돌려줍니다.
  - `{"action":"delete-photo-tag","token":"...","siteId":"site_...","taskId":"t_...","fileId":"...","tagId":"tag_..."}` — 관리자 전용
  - `{"action":"add-photo-annotations","siteId":"site_...","taskId":"t_...","fileId":"...","annotations":[{type:\"stroke\",pts:[x,y,...],color,w},{type:\"text\",x,y,text,color,fs}]}`
    — 관리자 토큰 또는 그 현장의 동·호수 열람 토큰(`X-Site-Tokens`) 필요. 작성자(`by`)는 서버가 `관리자`/`고객`으로 기록합니다.
  - `{"action":"delete-photo-annotation","token":"...","siteId":"site_...","taskId":"t_...","fileId":"...","annotationId":"ann-..."}` — 관리자 전용, 표시 하나 삭제
  - `{"action":"clear-customer-annotations","token":"...","siteId":"site_...","taskId":"t_...","fileId":"..."}` — 관리자 전용, 그 이미지의 고객 표시만 모두 삭제(`removed` 반환)
  - `{"action":"move-photo-annotation","token":"...","siteId":"site_...","taskId":"t_...","fileId":"...","annotationId":"ann-...","x":0.32,"y":0.18}` — 관리자 전용, 글자 표시 하나의 정규화 좌표만 이동
  - `{"action":"update-photo-annotation","token":"...","siteId":"site_...","taskId":"t_...","fileId":"...","annotationId":"ann-...","text":"수정한 글자","color":"#AF52DE","fs":0.045}` — 관리자 전용, 글자 표시의 내용·색·크기만 변경(위치 유지)
  - 쓰기 응답은 항상 최신 전체 상태를 돌려줍니다.
- 파일 API
  - `POST /api/photo` — `{"action":"upload","token":"...","data":"data:image/jpeg;base64,..."}` → `{ ok, id }`
  - `POST /api/photo?kind=contract` — `{"action":"upload","kind":"contract","name":"계약서.pdf","data":"data:application/pdf;base64,..."}`
  - `POST /api/photo?kind=workorder` — `{"action":"upload","kind":"workorder","name":"도면.pdf","data":"..."}` (관리자 토큰 필요)
  - `GET /api/photo?id=...` — 이미지 바이너리 (장기 캐시, id는 추측 불가한 UUID)
  - `GET /api/photo?id=...&kind=workorder` — 작업지시서 바이너리 (공개 · 고객 열람용)
  - `GET /api/photo?id=...&kind=contract` — **`Authorization: Bearer <token>` 필수**
  - `DELETE /api/photo?id=...&kind=contract` — 관리자 토큰 필요
  - 공정 하나에 사진 최대 20장, 현장 하나에 계약서 최대 10개. 문서에서 떼어내면 Blob에서도 정리됩니다.
  - 마감사진은 업로드 전 브라우저에서 **긴 변 1000px · JPEG 0.78** 로, 계약서 사진은 **1600px · 0.85** 로 압축합니다.

로그인 실패는 IP 기준 10분에 8회까지로 제한합니다(함수 인스턴스 단위).

## 배포

1. GitHub `complete0712-sudo/hhauz-schedule` `main` 에 푸시하면 Vercel이 자동으로 프로덕션 배포합니다.
   (자동 배포가 안 걸리면 Vercel 대시보드에서 `main` 브랜치로 직접 배포)
2. `https://hhauz-schedule.vercel.app/` 은 고객용, `https://hhauz-schedule.vercel.app/admin` 은 관리자용,
   `https://hhauz-schedule.vercel.app/partner?site=…&k=…` 은 시공자용입니다.
3. `admin.html`·`partner.html` 은 `index.html` 을 고친 뒤 `python3 scripts/make-admin.py` 로 다시 만들어 주세요(제목·OG 메타·`/admin` 로그인 한 줄만 다릅니다).
   `og-card-partner.png` 는 `python3 scripts/make-og-card.py` 로 함께 생성됩니다.
4. 첫 조회 때 예시 현장 1개가 생성됩니다.

## 검색 노출 차단

`<meta name="robots" content="noindex, nofollow, noarchive">`, `X-Robots-Tag` 헤더, `public/robots.txt`(`Disallow: /`) 세 가지로 막아 두었습니다.
