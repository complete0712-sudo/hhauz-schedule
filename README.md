# 하우즈 현장공정표 (hhauz-schedule)

단지별 인테리어 공정표를 **팀장은 실시간으로 수정**하고, **고객·협력업체는 링크로 보기만** 하는 웹앱입니다.
피클 앱 없이 `https://hhauz-schedule.vercel.app` 주소로 열립니다.

- 프런트: `public/index.html` (단일 HTML, 외부 CDN 없음) · `public/admin.html` 은 같은 코드에서 파생
- API: `api/schedule.js`, `api/photo.js` (Vercel Serverless Functions + Vercel Blob)
- 저장소: Vercel Blob
  - `schedule/state.json` — 현장·공정·정산·계약서·작업지시서 목록과 이미지별 태그 JSON (파일은 id만 들어가 가볍게 유지)
  - `photos/{id}` — 공정별 마감사진 바이너리 (JPEG/PNG/WebP, 4MB 이하)
  - `docs/{id}` — 계약서 파일 바이너리 (PDF/JPEG/PNG/WebP, 4MB 이하) · 관리자 전용
  - `workorders/{id}` — 작업지시서 파일 바이너리 (PDF/JPEG/PNG/WebP, 4MB 이하) · 고객도 열람
- 옛 Netlify 배포본(`netlify/`, `hhauz-schedule.netlify.app`)은 무료 크레딧 소진으로 멈춰 있고, 최신 본선은 Vercel입니다.

## 화면 모드

| 모드 | 들어가는 방법 | 할 수 있는 일 |
|---|---|---|
| 보기 전용 (기본) | 주소 그대로 접속 (`/`) | 현장·공정·진행률 조회, 20초 자동 새로고침, 수동 새로고침, 관리자가 켠 경우 입금 예정일 확인 |
| 팀장 편집 | `/admin` 또는 `?edit=1` → 4자리 PIN | 현장 추가·수정·삭제, 공정 완료 체크, 일정·순서·담당·메모 수정, 마감사진 첨부, **작업지시서 첨부·공개 설정**, **정산(선금·중도금·잔금) 관리, 계약서 첨부**, 이미지 태그 삭제 |
| 고객 태그 | 아파트명 + 동·호수로 연 현장 | 마감사진·작업지시서를 크게 보고 이미지마다 태그 남기기 |

편집 권한은 PIN으로 발급한 토큰(90일)을 브라우저 `localStorage`(`hhauz:edit-token`)에 보관합니다.
`편집 중 · 나가기`를 누르면 토큰이 지워지고 보기 전용으로 돌아갑니다.
보기 전용 화면에서는 체크·추가·수정·삭제 버튼이 아예 그려지지 않고, 서버도 토큰 없는 쓰기 요청을 401로 거부합니다.

## 정산 · 계약서 (관리자 전용)

`💰 정산 · 계약서 (관리자 전용)` 카드는 팀장으로 로그인했을 때만 현장 카드 아래에 나타납니다.

- 선금 / 중도금 / 잔금 각각 **금액·입금 예정일·입금 완료·메모**를 입력하면 자동 저장되고, 합계·입금·미수금이 바로 계산됩니다.
- `고객 화면에 입금 예정일 표시` 스위치를 켜면 고객 화면에 **날짜와 입금 여부만** 보입니다.
  금액(`amount`)과 메모(`memo`)는 서버가 고객 응답에서 아예 제거하므로 화면을 넘어설 수 없습니다.
- **계약서 첨부**: PDF·사진을 최대 10개(파일당 4MB)까지 올리고 보기·내려받기·삭제할 수 있습니다.
  계약서 목록과 파일 열람은 모두 팀장 토큰이 있어야 하며, 고객 응답에는 포함되지 않습니다.

## 작업지시서 · 이미지별 태그

- **작업지시서**: 공정을 수정하면 `📋 작업지시서` 칸에서 사진·PDF를 공정당 20개(파일당 4MB)까지 올리고 보기·삭제할 수 있습니다.
  첨부된 공정 카드에는 `📋 작업지시서` 칩이 생겨 이름을 누르면 바로 열립니다(이미지는 라이트박스, PDF는 뷰어).
- `고객 화면에 작업지시서 공개` 토글로 공정별 공개 여부를 정합니다(기본 ON). 끄면 서버가 고객 응답에서 작업지시서와 그 태그를 아예 빼고 내려보냅니다.
- **이미지별 태그**: 마감사진·작업지시서 이미지를 크게 보면 그 이미지에 달린 태그 목록과 프리셋 칩(`확인 완료`, `수정 요청`, `재시공 문의` …), 직접 입력칸이 함께 나옵니다.
  썸네일에는 `🏷 N` 배지로 태그 개수가 표시되고, 좌우 스와이프로 넘기면 이미지마다 태그가 함께 바뀝니다.
- 고객은 PIN 없이 `아파트명 + 동·호수`로 연 현장에 한해 태그를 남길 수 있습니다.
  서버는 `X-Site-Tokens` 헤더의 그 현장 토큰을 검증하고, 그 현장에 실제로 있는 이미지 ID에만,
  이미지당 30개·40자 이내로 제한합니다(IP당 10분에 40회). 작성자는 서버가 자동으로 기록하며(팀장은 `관리자`, 고객은 `고객`), 라이트박스 입력칸은 태그 내용만 받습니다.
- 관리자는 라이트박스에서 태그마다 `×` 로 삭제할 수 있습니다.
- **작업지시서 메모**: 공정 편집의 `📋 작업지시서` 칸에서 최대 1,500자 메모를 여러 줄로 적을 수 있습니다.
  입력이 0.7초 멈추면 자동 저장되고(포커스는 그대로), 공정 카드에는 작업지시서 칩 아래 `📝 작업지시 메모` 로 보입니다(길면 `더보기`).
  `고객 화면에 작업지시서 공개` 가 꺼져 있으면 서버가 고객 응답에서 `workOrders`·태그와 함께 `workOrderMemo` 도 빼고 내려보냅니다.

## 사진 낙서 (그림판 · 관리자 전용)

- 마감사진·작업지시서 이미지를 크게 본 라이트박스에서 `✏️ 그리기` 를 누르면 그 위에 바로 표시(낙서)할 수 있습니다.
- 펜 색 5가지(빨강·노랑·파랑·검정·흰색), 굵기 3단계(얇게·보통·굵게), 지우개, 되돌리기(획 단위), 전체 지우기, 취소·저장.
- 원본 사진과 낙서 레이어를 분리해 그리므로 **지우개나 전체 지우기는 낙서만** 지웁니다(원본 훼손 없음).
- 저장하면 원본 + 낙서를 고화질 JPEG(긴 변 최대 2,000px, 4MB 이하로 자동 조절)로 합성해 `/api/photo` 에 새 파일로 올리고,
  `replace-file` 이 그 항목의 id 만 새 id로 바꿉니다. 그 이미지에 달린 태그는 새 id로 그대로 옮겨지고 옛 Blob은 정리됩니다.
  (사진은 같은 자리에서 id만 교체, 작업지시서는 이름·형식·용량만 새 파일 기준으로 갱신)
- 고객이 원본 시공사진·지시서를 임의로 덮어쓰지 못하도록 `✏️ 그리기` 는 관리자 로그인 상태에서만 보이고, 저장 API도 팀장 토큰을 요구합니다.

## 환경변수 (Vercel → Settings → Environment Variables)

| 이름 | 필수 | 설명 |
|---|---|---|
| `BLOB_READ_WRITE_TOKEN` | 필수 | Vercel Blob 스토어 연결 시 자동 주입됩니다. |
| `EDIT_PIN` | 권장 | 팀장 편집 PIN. **설정하지 않으면 기본값 `0000`** 이고, 앱 로그인 창에 "초기 PIN 0000" 안내가 표시됩니다. |
| `EDIT_SECRET` | 선택 | 토큰 서명 비밀값. 비워 두면 `EDIT_PIN`에서 파생됩니다. |

`EDIT_PIN`을 바꾸면 이전에 발급된 편집 토큰은 모두 무효가 됩니다.

## API

- `GET /api/schedule` → `{ ok, rev, updatedAt, pinIsDefault, sites:[...] }`
  - 팀장 토큰(Authorization: Bearer)이 있으면 `payments` 전체와 `contracts` 까지,
    고객에게는 `payments.showDatesToClient` 가 켜진 경우 `{ deposit:{date,paid}, ... }` 만 내려갑니다(금액·메모 없음).
- `POST /api/schedule`
  - `{"action":"login","pin":"****"}` → `{ ok, token }`
  - `{"action":"session","token":"..."}` → 토큰 유효성 확인
  - `{"action":"unlock-site","siteName":"...","pin":"101동 1204호"}` → 고객 열람 토큰
  - `{"action":"create-site","token":"...","site":{...},"tasks":[...]}`
  - `{"action":"update-site","token":"...","site":{id,name,pyeong,start,end}}`
  - `{"action":"delete-site","token":"...","id":"site_..."}`
  - `{"action":"save-tasks","token":"...","siteId":"site_...","tasks":[...]}`
  - `{"action":"toggle-task","token":"...","siteId":"site_...","taskId":"t_...","done":true}`
  - `{"action":"save-payments","token":"...","siteId":"site_...","payments":{deposit,interim,balance,showDatesToClient}}`
  - `{"action":"save-contracts","token":"...","siteId":"site_...","contracts":[{id,name,type,size,uploadedAt}]}`
  - `{"action":"save-workorders","token":"...","siteId":"site_...","taskId":"t_...","workOrders":[{id,name,type,size,uploadedAt}],"woPublic":true,"workOrderMemo":"여러 줄 메모"}`
    — `workOrderMemo`(최대 1,500자)는 보낸 경우에만 갱신되므로 파일 추가·삭제·공개 토글 때는 빠져도 유지됩니다.
  - `{"action":"replace-file","token":"...","siteId":"site_...","taskId":"t_...","kind":"photo|workorder","oldId":"...","newId":"...","file":{name,type,size,uploadedAt}}`
    — 낙서를 합성해 새로 올린 파일 id로 기존 항목을 교체합니다. 그 이미지의 태그는 새 id로 옮겨지고 옛 Blob은 정리됩니다.
  - `{"action":"add-photo-tag","siteId":"site_...","taskId":"t_...","fileId":"<사진·작업지시서 id>","text":"수정 요청","by":"고객"}`
    — 팀장 토큰 또는 그 현장의 동·호수 열람 토큰(`X-Site-Tokens`) 필요. 응답에 `fileId`, `tags` 와 최신 상태를 돌려줍니다.
  - `{"action":"delete-photo-tag","token":"...","siteId":"site_...","taskId":"t_...","fileId":"...","tagId":"tag_..."}` — 팀장 전용
  - 쓰기 응답은 항상 최신 전체 상태를 돌려줍니다.
- 파일 API
  - `POST /api/photo` — `{"action":"upload","token":"...","data":"data:image/jpeg;base64,..."}` → `{ ok, id }`
  - `POST /api/photo?kind=contract` — `{"action":"upload","kind":"contract","name":"계약서.pdf","data":"data:application/pdf;base64,..."}`
  - `POST /api/photo?kind=workorder` — `{"action":"upload","kind":"workorder","name":"도면.pdf","data":"..."}` (팀장 토큰 필요)
  - `GET /api/photo?id=...` — 이미지 바이너리 (장기 캐시, id는 추측 불가한 UUID)
  - `GET /api/photo?id=...&kind=workorder` — 작업지시서 바이너리 (공개 · 고객 열람용)
  - `GET /api/photo?id=...&kind=contract` — **`Authorization: Bearer <token>` 필수**
  - `DELETE /api/photo?id=...&kind=contract` — 팀장 토큰 필요
  - 공정 하나에 사진 최대 20장, 현장 하나에 계약서 최대 10개. 문서에서 떼어내면 Blob에서도 정리됩니다.
  - 마감사진은 업로드 전 브라우저에서 **긴 변 1000px · JPEG 0.78** 로, 계약서 사진은 **1600px · 0.85** 로 압축합니다.

로그인 실패는 IP 기준 10분에 8회까지로 제한합니다(함수 인스턴스 단위).

## 배포

1. GitHub `complete0712-sudo/hhauz-schedule` `main` 에 푸시하면 Vercel이 자동으로 프로덕션 배포합니다.
   (자동 배포가 안 걸리면 Vercel 대시보드에서 `main` 브랜치로 직접 배포)
2. `https://hhauz-schedule.vercel.app/` 은 고객용, `https://hhauz-schedule.vercel.app/admin` 은 관리자용입니다.
3. `admin.html` 은 `index.html` 을 고친 뒤 `python3 scripts/make-admin.py` 로 다시 만들어 주세요(제목·OG 메타·`/admin` 로그인 한 줄만 다릅니다).
4. 첫 조회 때 예시 현장 1개가 생성됩니다.

## 검색 노출 차단

`<meta name="robots" content="noindex, nofollow, noarchive">`, `X-Robots-Tag` 헤더, `public/robots.txt`(`Disallow: /`) 세 가지로 막아 두었습니다.
