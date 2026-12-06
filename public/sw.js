/* 현장공정표 PWA service worker (network-first, API untouched) — v38
 *
 * v35 규칙을 그대로 지킨다: 이 워커는 새 버전이 잡혀도 페이지를 자동으로 새로고침(reload)하지 않는다.
 * 새 워커가 바로 활성화(skipWaiting·clients.claim)되더라도 열려 있는 화면은 그대로 두고,
 * 다음에 페이지를 열 때 새 코드가 적용된다. 관리자 화면에서 글을 쓰던 중
 * 업데이트 때문에 입력이 날아가는 일을 막기 위한 규칙이라 함부로 reload 를 넣지 말 것.
 *
 * v36 추가: Web Push 알림 수신(push) · 알림을 누르면 화면 열기/포커스(notificationclick).
 *   payload 모양: { title, body, url, tag }  (lib/push.js 가 보낸다)
 * v37.6: 계약서 AI 모델 교체(gemini-3.8-flash · 죽은 모델이면 자동 탐색).
 * v37.7: 모든 창에 뒤로가기·아래로 당겨 닫기, 관리자 상단 2줄 탭을 우측 하단 메뉴로 이동,
 *   보기 이름(기본보기·간편보기), 공정 날짜 범위 달력, 가로 회전 레이아웃.
 * v37.9: 메뉴 팝업의 소제목·구분선 제거(한 목록), 플로팅 두 버튼 색·글자 통일(검정),
 *   본문의 중복 `인쇄`·`PDF`·`설정` 제거(추가옵션 안 항목만), `설정`을 추가옵션 맨 아래로,
 *   보기 이름(보기·간편보기), `고객발송`·`시공자발송`을 메뉴로 이동, 알람 버튼 `알람꺼짐`·`알람켜짐`.
 *   화면 캐시만 올리는 변경이다(서버 API·데이터는 그대로).
 * v38: 관리자 첫 화면을 오더체크식 `홈`(현장 요약 + 카테고리별 4열 아이콘 타일)으로,
 *   우측 하단 플로팅 `메뉴`·`추가옵션` 두 알약을 화면 하단 고정 5탭 바(홈·공정표·하자접수·손익정산·전체)로.
 *   `전체` 탭 시트에 공정 추가·PDF·인쇄·설정(맨 아래)을 담았다. 화면 캐시만 올린다.
 * v38.6: 홈 카테고리의 `공정추가` 타일 삭제, 홈에서 연 모든 화면을 같은 방식으로 닫기
 *   (위 손잡이 바를 아래로 당기기 · 휴대폰 뒤로가기 · 우측 상단 X → 홈), `공정표로 돌아가기`를
 *   `홈으로 돌아가기`로, `회사 관리`에 `거래처 · 담당자`·`미수금 · AS` 추가. 화면 캐시만 올린다.
 * v38.8: 가구필름·도어(한솔·예림·영앤썬·LX하우시스) 분리, 중문·도어락·문틀·문짝·걸레받이·몰딩 슬롯 필터,
 *   현관 월패드·가구필름(선택) 삭제, 거실 문틀·문짝 추가, 제안서 A4 가로 1장 고정. 화면 캐시만 올린다.
 * v38.7: 자재 라이브러리(`public/data/materials-catalog.json` 정적 카탈로그 + `hhauz:materials-custom`),
 *   공간별 마감재 리스트(site.proposal), HHAUZ 고객 제안서 13장·A4 가로 인쇄. 화면 캐시만 올린다.
 * v38.9: 자재 8,993종(상판 940종 병합 · 공간 연출컷 정리), 마감재 리스트 `공통` 구역 + 구역별 수기 항목,
 *   손익정산 공정별 예상 원가 vs 실제 지출, 홈 고객·거래처 관리 묶음, 화면·창·탭 전체를
 *   한 줄기 히스토리 스택으로(휴대폰 뒤로가기가 맨 위 한 겹씩 닫는다). 화면 캐시만 올린다.
 * v38.10: 자재 19,314종(5차 수집 10,784 병합 · 비자재 463건 제외), 자재 고르기·자재 라이브러리에
 *   `인기순`(다나와 인기순위 → 리뷰 수 → 사진 → 이름) 기본 정렬과 `인기 3위`·`리뷰 120` 뱃지,
 *   크게 보기에 인기 근거 출처 한 줄. 자료 파일 판 번호(?v=19217)로 캐시를 가른다.
 * v38.11: 자재 18,358종 — 11개 대분류를 공정 순서로(벽지·바닥·필름·가구필름·하드웨어·타일·욕실·주방·조명·가전·줄눈),
 *   흩어져 있던 sub_type 을 표준 분류로 통합(강마루 라인명 → `강마루`, 중문·중문·도어 → `중문`,
 *   실내 도어·ABS/발포 → `문짝·도어`, 스마트 도어락 → `도어락`, 손잡이류 → `도어·가구 손잡이`),
 *   세부분류 칩을 실무 순서(SUB_TYPE_ORDER)로, 공통 구역에 `방문손잡이` 슬롯 추가,
 *   락소(LAKSO) 히든몰딩·히든걸레받이 19종 추가, 비자재 878건 정리. 자료 판 번호(?v=13433).
 * v38.12: 저장·불러오기 안정화 — 모든 요청에 20초 응답 제한, 불러오기는 일시 오류에 3번까지·저장은 결과가 같은
 *   동작만 2번까지 자동 재시도, 화면의 쓰기 요청을 한 줄로 세워(저장 큐) 연속 클릭·자동저장이 겹쳐도 서버에는
 *   순서대로 도착한다. 서버 응답의 rev 가 화면보다 옛것이면 반영하지 않아(늦게 온 옛 응답이 지운 사진을
 *   되살리는 일 방지) 서버 rev 가 그대로면 화면을 다시 그리지 않는다. 사진은 올라간 것부터 공정에 붙이고,
 *   붙이지 못한 사진·실패한 파일은 화면에 남겨 `다시 시도`로 이어 올린다. 마감사진 삭제는 저장 한 번으로
 *   끝내고(중복 DELETE 제거) 참조가 끊긴 파일만 서버가 지운다 — 제안서 대표 이미지가 쓰는 사진은 남는다.
 *   달력 머리(`확대·인쇄·PDF 저장`)가 좁은 폭에서 두 줄로 찌그러지지 않게 정리. 화면 캐시만 올린다.
 * v38.13: 공정 편집 편의성 — 공정수정 한 자리에서 공정명·날짜·담당·메모를 고치고(자주 쓰는 공정·기간·담당 칩),
 *   기간 칩(당일·2일·3일·5일)과 시작일을 옮기면 종료일이 따라가는 자동 맞춤, 앞뒤 공정과의
 *   겹침·연속·며칠 쉼 표시, 기존 공정 복사, ⋮ 시트의 위/아래 이동, 공정명만 눌러 바로 추가하는
 *   `빠른 추가` 줄, 새 공정 날짜 기본값(직전 공정 다음 날·오늘), 모바일 입력칸 44px 이상·
 *   키보드에 가리지 않게 초점 시 가운데 정렬, 스크롤 중 삭제·복사 오탭 방지. 화면 캐시만 올린다.
 * v38.14: 관리자·고객 화면 UX — 관리자 공정표 머리를 상태별 분할 진행률 + 상태 칩(전체·진행 중·예정·완료·지연·일정 미정)으로,
 *   진행 중·지연 카드는 바탕·기둥으로 구분하고 `N일 지남` 표시, 지연 공정 ⋮ 에 `오늘부터 다시 잡기`,
 *   홈 요약에 상태 개수·오늘 진행 중 공정(누르면 그 공정으로 이동), 편집기 저장 줄을 화면 아래 고정,
 *   좁은 화면에서 날짜 두 칸이 카드 밖으로 넘치던 문제 수정. 고객 화면은 3탭 칸 고정(겹침 수정)·입금 남은 건수 배지,
 *   공정 카드 한 줄 고정·상태 표시(완료 체크 / 진행 중 점 / 예정 빈 점 / 지연 !)·공정 사진 캡션,
 *   오늘 진행 중 + 다음 공정 함께 표시, 현장 정보 접힘, 입금·하자 화면은 얇은 머리만. 데이터·API 그대로. 화면 캐시만 올린다.
 * v38.15: PC·모바일·성능 최적화 — 1200/1440px 본문·사이드바 폭, 공정 카드 3·4열, 홈 카테고리 2열,
 *   PC에서 창(시트)을 가운데 대화상자로, 자재 분류 칩 줄바꿈, 마우스 hover, Ctrl/⌘+S 저장,
 *   사진 칸 content-visibility·lazy/async, 창 크기 변경 시 다시 그리기 1회로 제한, 보조 목록 지연 로딩,
 *   /data 자재 카탈로그 1년 캐시. 데이터·API 그대로. 화면 캐시만 올린다.
 * v38.16: 달력 확대(전체 화면)·배율(−/+·Ctrl+휠) 제거, 달력 칸에 공정을 바로 표시
 *   (공정마다 공정명 칩 · 겹친 수만큼 칸이 늘어나고 +N 숨김 없음 · 390px는 3줄까지). 데이터·API 그대로.
 * v38.17: 마감재 DB 2.1(13,277종 · 이미지누락 1,797 · 규격누락 3,248 · 중복후보 624) 정확 반영,
 *   자재 고르기·자재 라이브러리를 홈 탭(전체·최근 본·즐겨찾기·인기)·통합 검색·이미지 카드·
 *   제품 상세·2~4개 비교·고객 자재 보드로 개편. 관리자 품질 대시보드·중복 후보/누락 필터와
 *   기본 카탈로그 오버라이드(Redis `hhauz:materials-overrides`) 추가. 자료 판 번호 ?v=2.1-13277.
 * v38.19: 2단계 마감재 리스트 전면 개선 — 공간을 8종(공통·현관·거실·주방·안방·방·욕실·발코니)으로 나눠
 *   세부 항목을 카탈로그(항목 50여 개)로 묶고, 항목마다 자재 분류를 정확히 연결(관련 분류/전체 자재),
 *   항목 그룹 접기·펼치기·공간 넘기기·상태(미선택·선택 완료·미정·공통·개별·직접 입력)를 글자·아이콘으로,
 *   관리자 `항목 관리`(추가·이름·그룹·분류 연결·중지/복구·순서·제품 연결)와 `다른 항목에도 넣기`,
 *   삭제 대신 숨김(itemOff)으로 기존 선택·공통 연결을 보존한다. 화면 캐시만 올린다.
 * v38.18: 1단계 공통 항목 관리 — 에어컨·바닥·문짝·문틀·창호·걸레받이·몰딩을 고유 ID(common-*)로 묶어
 *   적용 공간·공통 값·개별 설정 보호·변경 범위 선택·충돌 확인·변경 이력/복원을 관리자 화면에서 다룬다.
 *   저장은 현장 proposal.common 한 곳, 공간별 자재 값은 지금 그대로(데이터·제품 ID 100% 보존).
 * v38.20: UX 4.0(PC 3단·모바일 2열·가독성/대비·사문 정리·인라인 입력·원본 비교) + 마감재/제안서 인쇄 미리보기 통일 + 고객 제안서 보기 이동 수정 + AS 현장별 한 줄 요약.
 * v38.21: 홈 큰 현장 요약 카드 제거 · 상단 현장 선택 바 sticky 고정 · 현장선택/정보 전환 통합.
 * v38.22: 풀스크린 HHAUZ 인트로/로그인 + AS 현장별 처리 상태(현장명·공종·하자내용·처리상태 + 수정/삭제 버튼).
 * v38.23: 미수금(회사관리)과 AS(거래처관리) 화면 완전 분리 + `AS 접수 · 미완료` 통합.
 * v38.24: 모바일 마감재리스트(.m4-body / .m4-main) 스크롤 잠김 수정.
 * v38.25: 마감재리스트/자재 라이브러리 홈 화면 톤(웜 아이보리 바탕 + 단정한 흰 카드 + 배지/버튼 다이어트) 개편.
 * v38.26: 화면 파일 분리 — 한 파일(1.4MB)이던 index.html 을 `public/css/app.css` + `public/js/app-core·render·photos·
 *   settle·actions·events.js` 6장으로 나눴다. 세 화면(/·/admin·/partner)이 같은 자산을 함께 쓰고, 페이지를 열 때마다
 *   다시 받지 않는다(HTML 은 그대로 no-store, 자산은 캐시된 사본을 쓴다). 화면 동작은 그대로. 화면 캐시만 올린다.
 * v38.27: 추가공사 서명 완료 → 미수금 자동 반영 — 합의된 추가공사 중 `입금 확인`이 안 된 금액을
 *   회사 관리 `미수금`과 입금일정 화면에 함께 잡고(계약·중도·잔금 줄은 그대로, 매출은 이미 합의 금액),
 *   추가공사 카드에서 `입금 확인`/`취소` 한 번으로 미수금에서 빼고 되돌린다. 화면 캐시만 올린다.
 * v38.28: 고객 주소(/)에서 시작 인트로가 관리자 PIN 입력창을 띄우던 것을 고쳤다(인트로만 보여 주고 닫음),
 *   고객 첫 화면의 큰 집 이모지를 뺐다. 화면 캐시만 올린다.
 * v38.29: 추가공사 `입금 확인` 표시를 관리자 화면에만 — 고객·시공자 화면에 입금 여부가 보이던 것을 뺐다. 화면 캐시만 올린다.
 * v38.30: 미수금 `추가공사 미수금` 줄이 좁은 폰(390px)에서 넘치지 않게 금액·버튼을 줄바꿈 허용. 화면 캐시만 올린다.
 * v38.31: 마감재 리스트 줄을 `썸네일 · 항목명/제품명 · 상태` 한 격자로 통일(안 고른 항목은 빈 사진 박스),
 *   공간 머리에 `4/6` 진행 배지, `미선택만` 필터, 공통 항목은 브론즈 태그. 자재 고르기·라이브러리에
 *   적용 중인 조건 칩(×로 하나씩 해제)과 `지금 지정` 배너, 카드 사진 자리 톤 정리. 화면 캐시만 올린다.
 * v38.32: 마감재 DB 3.0 반영(13,277종 ID 그대로, 고화질 이미지 2,137건 교체, 분류 교정 35건).
 *   상세의 `검증 완료`·`유통 확인` 배지와 `자료 확인` 줄, 부자재(몰딩·걸레받이·경첩) 표시·후순위 정렬,
 *   공용/광고 링크의 `공식 출처` 버튼 숨김, 카탈로그 사진 `referrerpolicy=no-referrer`(LG 등 리퍼러 차단 대응).
 *   한글 ID 106건·48자 초과 ID 2건 저장 허용, 이름·규격·이미지 상한 확대. 화면 캐시만 올린다.
 * v38.33: 마감재리스트 문짝/몰딩/걸레받이 오분류 40건 재정렬 + 아이보리 통통 캐릭터 로딩창.
 * v38.34: 미니멀 원형 캐릭터 로딩창.
 * v38.35: 선으로만 그린 집 모양 캐릭터 로딩창.
 * v38.36: 바닥 선이 먼저 그어진 후 집 캐릭터가 화면 밖에서 통통 튀어 들어오는 로딩 모션.
 * v38.37: 로딩창 속도 여유롭게(3초) + 착지할 때마다 `>_<` 아파하는 표정.
 * v38.38: 밀려서 불규칙 물리 바운스로 통통톡 자리잡는 로딩 모션.
 * v38.39: 로딩창 캐릭터 중앙 착지 후 충분히 보이도록 유지 시간 조정.
 * v38.40: 모바일 폭 기준 통통 바운스 범위 조정 + CSS 캐시 쿼리 + 새로고침 시 스플래시 재표시.
 * v38.41: 로딩창 1.8초로 단축(가운데 안착 직후 바로 열림).
 * v38.42: 로딩창 부드럽게 3.8초로 조정.
 * v38.43: 모바일 마감재 상단 스트립에 분류·브랜드 선택 버튼 복구 및 브랜드 바로 이동.
 * v38.44: 로딩창 2.25초까지 가운데 안착 완료 후 3.8초에 닫힘/PIN 표시(중간 짤림 제거) + 모바일 브랜드/분류 버튼.
 */
 * v38.45: 영림·예림 공식 페이지 기준 몰딩·몰딩(디자인)·걸레받이·문틀·문짝 전면 교체 + 창호 4종 + 시스템에어컨 15종.
const CACHE = 'hhauz-schedule-v38.45';

self.addEventListener('install', (e) => {
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  if (url.pathname.startsWith('/api/')) return;

  /* v38.7 — 자료 파일(자재 카탈로그 5,800종)은 캐시 먼저. 5MB를 페이지를 열 때마다 다시 받지 않는다.
     뒤에서 조용히 새 판을 받아 두고, 다음에 열 때 바뀐 사본을 쓴다(파일 이름에 판 번호를 붙여 무효화). */
  if (url.pathname.startsWith('/data/')) {
    e.respondWith(
      caches.open(CACHE).then((c) => c.match(req).then((hit) => {
        const net = fetch(req)
          .then((res) => {
            if (res && res.ok) c.put(req, res.clone());
            return res;
          })
          .catch(() => hit);
        return hit || net;
      }))
    );
    return;
  }

  /* 화면(HTML)은 항상 네트워크에서 먼저 받는다. 오프라인일 때만 마지막 사본을 쓴다. */
  e.respondWith(
    fetch(req, { cache: 'no-store' })
      .then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        return res;
      })
      .catch(() => caches.match(req))
  );
});

/* ---------- Web Push ---------- */

function readPushPayload(event) {
  if (!event.data) return {};
  try {
    const parsed = event.data.json();
    return (parsed && typeof parsed === 'object') ? parsed : {};
  } catch (err) {
    try { return { body: event.data.text() }; } catch (e) { return {}; }
  }
}

self.addEventListener('push', (event) => {
  const payload = readPushPayload(event);
  const title = (typeof payload.title === 'string' && payload.title) ? payload.title : '하우즈 현장공정표';
  const body = typeof payload.body === 'string' ? payload.body : '';
  const url = (typeof payload.url === 'string' && payload.url) ? payload.url : '/';
  const tag = (typeof payload.tag === 'string' && payload.tag) ? payload.tag : 'hhauz';

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      data: { url },
      tag
    })
  );
});

/* 알림을 누르면 — 이미 열려 있는 창이 있으면 그 창을 앞으로(입력 중인 화면은 건드리지 않는다),
 * 없으면 url 로 새 창을 연다. */
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const target = (typeof data.url === 'string' && data.url) ? data.url : '/';

  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    let fallback = null;
    for (const client of all) {
      let sameOrigin = false;
      try { sameOrigin = new URL(client.url).origin === self.location.origin; } catch (e) { sameOrigin = false; }
      if (!sameOrigin) continue;
      if (client.url.indexOf(target.split('?')[0]) === 0 && typeof client.focus === 'function') {
        try { return await client.focus(); } catch (e) {}
      }
      if (!fallback) fallback = client;
    }
    if (fallback && typeof fallback.focus === 'function') {
      try { return await fallback.focus(); } catch (e) {}
    }
    if (self.clients.openWindow) {
      try { return await self.clients.openWindow(target); } catch (e) {}
    }
    return undefined;
  })());
});
