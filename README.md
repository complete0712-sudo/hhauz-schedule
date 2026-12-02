# 하우즈 현장공정표 (hhauz-schedule)

단지별 인테리어 공정표를 **팀장은 실시간으로 수정**하고, **고객·협력업체는 링크로 보기만** 하는 웹앱입니다.
피클 앱 없이 `https://hhauz-schedule.netlify.app` 주소로 열립니다.

- 프런트: `public/index.html` (단일 HTML, 외부 CDN 없음)
- API: `netlify/functions/schedule.mjs`, `netlify/functions/photo.mjs` (Netlify Functions + Netlify Blobs)
- 저장소: Netlify Blobs 스토어 `hhauz-schedule`
  - `state` — 현장·공정 JSON (사진은 id만 들어가 가볍게 유지)
  - `photo:{id}` — 공정별 마감사진 바이너리 (JPEG/PNG/WebP, 3MB 이하)

## 화면 모드

| 모드 | 들어가는 방법 | 할 수 있는 일 |
|---|---|---|
| 보기 전용 (기본) | 주소 그대로 접속 | 현장·공정·진행률 조회, 20초 자동 새로고침, 수동 새로고침 |
| 팀장 편집 | 우측 상단 `팀장 로그인` → 4자리 PIN (또는 `?edit=1`) | 현장 추가·수정·삭제, 공정 완료 체크, 일정·순서·담당·메모 수정, 공정 추가·삭제, 마감사진 첨부 |

편집 권한은 PIN으로 발급한 토큰(90일)을 브라우저 `localStorage`(`hhauz:edit-token`)에 보관합니다.
`편집 중 · 나가기`를 누르면 토큰이 지워지고 보기 전용으로 돌아갑니다.
보기 전용 화면에서는 체크·추가·수정·삭제 버튼이 아예 그려지지 않고, 서버도 토큰 없는 쓰기 요청을 401로 거부합니다.

## 환경변수 (Netlify → Site configuration → Environment variables)

| 이름 | 필수 | 설명 |
|---|---|---|
| `EDIT_PIN` | 권장 | 팀장 편집 PIN. **설정하지 않으면 기본값 `0000`** 이고, 앱 로그인 창에 "초기 PIN 0000" 안내가 표시됩니다. |
| `EDIT_SECRET` | 선택 | 토큰 서명 비밀값. 비워 두면 `EDIT_PIN`에서 파생됩니다. |

`EDIT_PIN`을 바꾸면 이전에 발급된 편집 토큰은 모두 무효가 됩니다.

## API

- `GET /api/schedule` → `{ ok, rev, updatedAt, pinIsDefault, sites:[{ ..., tasks:[...] }] }`
- `POST /api/schedule`
  - `{"action":"login","pin":"0000"}` → `{ ok, token }`
  - `{"action":"session","token":"..."}` → 토큰 유효성 확인
  - `{"action":"create-site","token":"...","site":{...},"tasks":[...]}`
  - `{"action":"update-site","token":"...","site":{id,name,pyeong,start,end}}`
  - `{"action":"delete-site","token":"...","id":"site_..."}`
  - `{"action":"save-tasks","token":"...","siteId":"site_...","tasks":[...]}`
  - `{"action":"toggle-task","token":"...","siteId":"site_...","taskId":"t_...","done":true}`
  - 쓰기 응답은 항상 최신 전체 상태를 돌려줍니다.
- 마감사진 API
  - `POST /api/photo` — `{"action":"upload","token":"...","data":"data:image/jpeg;base64,..."}` (또는 `Content-Type: image/*` 바이너리) → `{ ok, id }`
  - `GET /api/photo?id=...` — 이미지 바이너리 (장기 캐시, id는 추측 불가한 UUID)
  - `DELETE /api/photo?id=...` — `Authorization: Bearer <token>` 필요
  - 공정 하나에 최대 20장. 사진을 공정/현장에서 떼어내면 Blobs에서도 정리됩니다.
  - 업로드 전 브라우저에서 **긴 변 1000px · JPEG 0.78**로 압축합니다(보통 150~400KB).

로그인 실패는 IP 기준 10분에 8회까지로 제한합니다(함수 인스턴스 단위).

## 배포

1. GitHub `complete0712-sudo/hhauz-schedule` 저장소에 이 폴더를 푸시합니다.
2. Netlify에서 **Add new site → Import an existing project → GitHub** 로 이 저장소를 연결합니다.
   - Build command: 없음(비워 둠), Publish directory: `public` — `netlify.toml`이 그대로 잡습니다.
3. 배포가 끝나면 **Site configuration → Environment variables** 에 `EDIT_PIN`(원하는 4자리)을 넣고 재배포합니다.
4. 사이트 주소 `hhauz-schedule.netlify.app` 을 열어 `팀장 로그인`이 되는지, 시크릿 창에서 보기 전용으로 열리는지 확인합니다.

Netlify Blobs는 별도 설정 없이 Functions 런타임에서 자동으로 붙습니다. 첫 조회 때 예시 현장 1개가 생성됩니다.

## 검색 노출 차단

`<meta name="robots" content="noindex, nofollow, noarchive">`, `X-Robots-Tag` 헤더, `public/robots.txt`(`Disallow: /`) 세 가지로 막아 두었습니다.
