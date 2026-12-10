/* 오하우 현장공정표 — 화면 그리기 (render · 창 · 설정 · 추가공사 · AS · 히어로)
   (public/index.html 한 파일에서 분리 · 원래 실행 순서 그대로)
   index.html > app-core > app-render > app-photos > app-settle > app-actions > app-events 순서로 실행된다. */
'use strict';

  /* ================= render ================= */
  function render(){
    asFocusCapture();
    syncBrandTitle();
    if (PARTNER_MODE) document.body.classList.add('partner-mode');
    document.body.classList.toggle('client-mode', !PARTNER_MODE && !state.canEdit);
    /* 전체일정 탭에서는 인쇄·PDF 때 달력만 남긴다. */
    document.body.classList.toggle('print-agenda', state.tab === 'agenda' && !PARTNER_MODE);
    /* v38.47 — 마감재 화면은 자체 헤더를 쓰므로 상단 브랜드 바·현장 칩 줄을 접는다. */
    document.body.classList.toggle('fin-page',
      state.tab === 'finish' && !PARTNER_MODE && !CLIENT_MODE && !!state.canEdit);
    ensureSiteOrder();
    renderTools();
    renderSidebar();
    renderChips();
    renderTabs();
    /* 전체일정 탭은 달력이 화면을 넓게 쓰도록 현장 칩 줄을 접는다(필터는 화면 안에 있음). */
    var chipsWrap = document.getElementById('chipsWrap');
    if (chipsWrap && (state.tab === 'agenda' || state.tab === 'team' || state.tab === 'sites' || state.tab === 'clients' || state.tab === 'send' || state.tab === 'estimate' || state.tab === 'samdo') && state.canEdit && !PARTNER_MODE && !CLIENT_MODE) chipsWrap.hidden = true;
    else if (chipsWrap) chipsWrap.hidden = false;
    renderView();
    /* v39.76 — 지출관리 팝업이 열려 있으면 저장 뒤 새 값으로 다시 그린다(입력 중이면 건너뛴다). */
    if (typeof renderExpenseSheet === 'function') renderExpenseSheet();
    /* v39.77 — 그 앞의 현장 선택 팝업도 현장·지출이 바뀌면 새 값으로. */
    if (state.expPickOpen && typeof renderExpPickSheet === 'function') renderExpPickSheet();
    /* v38.18 — 열려 있는 공통 항목 창은 저장 뒤에도 최신 값으로 다시 그린다. */
    if (state.ci.open) renderCommonSheet();
    if (state.commonScope) renderCommonScope();
    /* v40.46 — 견적서 화면은 자체 머리·요약·탭을 쓴다(현장 칩 줄 접음). */
    document.body.classList.toggle('est-view',
      state.tab === 'estimate' && !PARTNER_MODE && !CLIENT_MODE && !!state.canEdit);
    /* v40.44 — PC 셸(좌측 사이드바·공통 헤더)을 화면 상태에 맞춘다. 폰에서는 아무것도 하지 않는다. */
    if (typeof pcAfterRender === 'function') pcAfterRender();
    renderSync();
    syncPartnerPanel();
    syncPhotoPanel();
    renderNotice();
    decorateThumbAnnots();
    renderTabBar();
    var sideNew = document.getElementById('sideNew');
    if (sideNew) sideNew.hidden = PARTNER_MODE || !state.canEdit;
    var sideNote = document.getElementById('sideNote');
    if (sideNote) sideNote.textContent = PARTNER_MODE
      ? '시공자용 현장 화면입니다. 마감사진을 올리고 하자 처리 완료를 바로 남길 수 있어요.'
      : (state.canEdit
        ? '변경 사항은 누르는 즉시 서버에 저장됩니다. 현장은 길게 눌러 끌면 순서가 바뀝니다.'
        : '공유 링크는 보기 전용입니다. 사진 위에는 그림·글자를 남길 수 있어요.');
    asFocusRestore();
    /* 작성 중인 편집 폼이 없으면 초안을 지운다 — 저장·취소한 뒤 옛 값이 다시 살아나지 않게.
       (화면을 처음 열 때는 아직 되살리기 전이라 지우지 않는다 — draftBooted) */
    if (draftFlags()) queueDraftSave();
    else if (draftBooted && state.loaded) clearDraft();
    /* v38.6 — 홈 ↔ 창 전환을 히스토리에 맞춘다(뒤로가기 = 홈으로). */
    syncWinHistory();
    /* v39.72 — 마감재 공간 상세도 히스토리 한 칸(뒤로가기 = 공간 목록). */
    syncFxDetailHistory();
  }

  /* ================= 추가옵션 플로팅 버튼 (관리자) =================
     화면 우측 하단에 버튼 '하나만' 스크롤을 따라다니고, 누르면 위로 빠른 실행 메뉴가 펼쳐진다.
     메뉴는 지금 보는 화면에 맞는 항목만 담는다(공정표·전체일정·기타). */
  var OPT_ICON = {
    plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
    share: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 13v6a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-6"/><path d="M12 16V3M8 7l4-4 4 4"/></svg>',
    worker: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3 20h18"/><path d="M5 20V9l7-5 7 5v11"/><path d="M9.5 20v-5.5h5V20"/></svg>',
    pdf: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v11M8 11l4 4 4-4"/><path d="M5 20h14"/></svg>',
    print: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M7.5 8V4h9v4"/><rect x="4" y="8" width="16" height="8" rx="2"/><path d="M7.5 14h9v6h-9z"/></svg>',
    gear: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="2.6"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>',
    cal: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/></svg>'
  };

  function optItems(){
    if (PARTNER_MODE || CLIENT_MODE || !state.canEdit || !state.loaded) return [];
    var site = currentSite();
    var onSchedule = state.tab === 'schedule';
    var onTasks = onSchedule && normSubTab(state.subTab) === 'tasks';
    var items = [];
    /* v37.9 — `고객 공유`·`시공자 공유`는 `메뉴` 팝업의 `고객발송`·`시공자발송`으로 옮겼다. */
    if (onSchedule && site){
      if (onTasks) items.push({ act: 'add-task', label: '공정 추가', icon: 'plus' });
      items.push({ act: 'pdf-save', label: 'PDF 저장', icon: 'pdf' });
      items.push({ act: 'print', label: '인쇄', icon: 'print', key: '미리보기' });
    } else if (state.tab === 'agenda'){
      items.push({ act: 'print', label: '달력 인쇄', icon: 'cal', key: '미리보기' });
      items.push({ act: 'print-2m', label: '2달 묶어 인쇄', icon: 'print', key: 'A4 1장' });
      items.push({ act: 'pdf-save', label: 'PDF 저장', icon: 'pdf' });
    } else {
      items.push({ act: 'pdf-save', label: 'PDF 저장', icon: 'pdf' });
      items.push({ act: 'print', label: '인쇄', icon: 'print', key: '미리보기' });
    }
    /* v37.9 — `설정`은 항상 이 메뉴의 맨 마지막(제일 하단)에 둔다. */
    items.push({ sep: true });
    items.push({ act: 'settings-open', label: '설정', icon: 'gear' });
    return items;
  }

  function renderOptFab(){
    var fab = document.getElementById('optFab');
    var menu = document.getElementById('optMenu');
    if (!fab || !menu) return;
    var items = optItems();
    if (!items.length){
      fab.hidden = true;
      state.optOpen = false;
      syncOptFab();
      return;
    }
    fab.hidden = false;
    menu.innerHTML = items.map(function(it){
      if (it.sep) return '<span class="sep" role="separator"></span>';
      return '<button type="button" role="menuitem" data-act="' + it.act + '">'
        + '<span class="ic" aria-hidden="true">' + (OPT_ICON[it.icon] || '') + '</span>'
        + '<span>' + esc(it.label) + '</span>'
        + (it.key ? '<span class="kbd">' + esc(it.key) + '</span>' : '') + '</button>';
    }).join('');
    syncOptFab();
  }

  function syncOptFab(){
    var fab = document.getElementById('optFab');
    var menu = document.getElementById('optMenu');
    var btn = document.getElementById('optBtn');
    var scrim = document.getElementById('optScrim');
    if (!fab || !menu || !btn) return;
    var open = !!state.optOpen && !fab.hidden;
    fab.classList.toggle('open', open);
    menu.hidden = !open;
    if (scrim) scrim.hidden = !open;
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    btn.setAttribute('aria-label', open ? '추가옵션 닫기' : '추가옵션 열기');
  }

  function toggleOptFab(){ state.optOpen = !state.optOpen; if (state.optOpen) state.menuOpen = false; syncOptFab(); syncMenuFab(); }
  function closeOptFab(){ if (!state.optOpen) return; state.optOpen = false; syncOptFab(); }

  /* ================= 화면 메뉴 플로팅 버튼 (관리자) — v37.7 =================
     상단에 두 줄로 붙어 있던 탭(공정표·전체일정·손익정산 / 공정표·하자접수·추가견적·입금일정·계약서)을
     화면에서 없애고, 같은 전환을 우측 하단 `메뉴 · 공정표` 버튼 하나로 옮겼다.
     항목은 기존과 똑같이 data-act="tab" · data-act="subtab" 을 쓰므로 탭 전환 함수·상태·테스트가 그대로 산다. */
  var MENU_SUB = [
    { key: 'tasks', label: '공정표' },
    { key: 'as', label: 'AS접수', badge: 'asOpen' },
    { key: 'changes', label: '추가견적', badge: 'chgWait' },
    { key: 'payment', label: '입금일정' },
    { key: 'contract', label: '계약서' }
  ];

  function menuNowLabel(){
    if (state.tab === 'estimate') return '견적서';
    if (state.tab === 'finance') return '손익정산';
    if (state.tab === 'agenda') return '전체일정';
    var sub = normSubTab(state.subTab);
    for (var i = 0; i < MENU_SUB.length; i++) if (MENU_SUB[i].key === sub) return MENU_SUB[i].label;
    return '공정표';
  }

  function menuFabVisible(){
    return !!state.canEdit && !PARTNER_MODE && !CLIENT_MODE && !!state.loaded;
  }

  /* v37.9 — 관리자 화면의 `인쇄`·`PDF`·`설정`은 `+ 추가옵션` 메뉴로 모았다(중복 제거).
     그 메뉴가 없는 고객·시공자 화면에는 본문 하단 버튼을 그대로 둔다. */
  function showBodyTools(){
    return !(state.canEdit && !PARTNER_MODE && !CLIENT_MODE);
  }

  function menuItemsHTML(){
    var badges = tabBadges(currentSite());
    var sub = normSubTab(state.subTab);
    var onSchedule = state.tab === 'schedule';
    var site = currentSite();
    /* v37.9 — 소제목(`현장 화면`·`전체`)과 구분선을 걷어내고 한 목록으로 그린다. */
    var html = '';
    for (var i = 0; i < MENU_SUB.length; i++){
      var d = MENU_SUB[i];
      var on = onSchedule && sub === d.key;
      var n = d.badge ? badges[d.badge] : 0;
      html += '<button type="button" role="menuitem" class="' + (on ? 'on' : '') + '"'
        + ' data-act="subtab" data-sub="' + d.key + '"'
        + (on ? ' aria-current="true"' : '') + '>'
        + '<span>' + d.label + '</span>'
        + (n ? '<span class="mf-n">' + n + '</span>' : '') + '</button>';
    }
    html += '<button type="button" role="menuitem" class="' + (state.tab === 'agenda' ? 'on' : '') + '"'
      + ' data-act="tab" data-tab="agenda"' + (state.tab === 'agenda' ? ' aria-current="true"' : '') + '><span>전체일정</span></button>';
    html += '<button type="button" role="menuitem" class="' + (state.tab === 'finance' ? 'on' : '') + '"'
      + ' data-act="tab" data-tab="finance"' + (state.tab === 'finance' ? ' aria-current="true"' : '') + '><span>손익정산</span></button>';
    /* 이미지 렌더링 — 독립 모듈(SAMDO 엔진). 켜져 있을 때만 메뉴에 나온다. */
    if (typeof samdoMenuOn === 'function' && samdoMenuOn()){
      html += '<button type="button" role="menuitem" class="' + (state.tab === 'samdo' ? 'on' : '') + '"'
        + ' data-act="tab" data-tab="samdo"' + (state.tab === 'samdo' ? ' aria-current="true"' : '') + '><span>이미지 렌더링</span></button>';
    }
    /* 현장이 열려 있을 때만 — `고객발송`·`시공자발송`(동작은 예전 고객 공유·시공자 공유 그대로). */
    if (site){
      html += '<button type="button" role="menuitem" data-act="share-site"><span>고객발송</span></button>';
      html += '<button type="button" role="menuitem" data-act="copy-partner-link"><span>시공자발송</span></button>';
    }
    return html;
  }

  function renderMenuFab(){
    var fab = document.getElementById('menuFab');
    var menu = document.getElementById('menuFabMenu');
    var now = document.getElementById('menuFabNow');
    if (!fab || !menu) return;
    if (!menuFabVisible()){
      fab.hidden = true;
      menu.hidden = true;
      state.menuOpen = false;
      syncMenuFab();
      return;
    }
    fab.hidden = false;
    menu.innerHTML = menuItemsHTML();
    if (now) now.textContent = menuNowLabel();
    var btn = document.getElementById('menuFabBtn');
    if (btn) btn.setAttribute('aria-label', '화면 메뉴 · 지금 ' + menuNowLabel());
    syncMenuFab();
  }

  function syncMenuFab(){
    var fab = document.getElementById('menuFab');
    var menu = document.getElementById('menuFabMenu');
    var btn = document.getElementById('menuFabBtn');
    var scrim = document.getElementById('optScrim');
    if (!fab || !menu || !btn) return;
    var open = !!state.menuOpen && !fab.hidden;
    fab.classList.toggle('open', open);
    menu.hidden = !open;
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (scrim) scrim.hidden = !(open || (!!state.optOpen && !document.getElementById('optFab').hidden));
  }

  function toggleMenuFab(){
    state.menuOpen = !state.menuOpen;
    if (state.menuOpen) closeOptFab();
    syncMenuFab();
  }
  function closeMenuFab(){ if (!state.menuOpen) return; state.menuOpen = false; syncMenuFab(); }

  /* ================= v38 홈 런처 · 하단 고정 5탭 바 (관리자) =================
     v37.9까지 우측 하단에 떠 있던 `메뉴 · 공정표` · `+ 추가옵션` 두 알약 버튼을 걷어내고,
     첫 화면을 오더체크식 `홈`(카테고리별 큰 아이콘 타일)으로 바꿨다.
     화면 전환은 맨 아래 고정 탭 바(홈 · 공정표 · 하자접수 · 손익정산 · 전체)가 맡고,
     예전 `+ 추가옵션`의 빠른 실행(공정 추가 · PDF · 인쇄 · 설정)은 `전체` 시트로 옮겼다.
     아이콘은 모두 같은 굵기(1.8)의 라인 SVG — 이모지는 쓰지 않는다. */
  var UI_ICON = {
    /* 정품 Lucide 규격(viewBox 24 · stroke 1.6 · round)에서 가져온 균형 잡힌 라인 아이콘. */
    home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3 9.5 12 3l9 6.5V20a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 20z"/><path d="M9 21.5v-7h6v7"/></svg>',
    schedule: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="8" y="2" width="8" height="4" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><path d="M12 11h4M12 16h4M8 11h.01M8 16h.01"/></svg>',
    calendar: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/><path d="M8 14h.01M12 14h.01M16 14h.01M8 18h.01M12 18h.01M16 18h.01"/></svg>',
    plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14M5 12h14"/></svg>',
    taskadd: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M21 13V6a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h8"/><path d="M16 2v4M8 2v4M3 10h18"/><path d="M16 19h6M19 16v6"/></svg>',
    tool: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/></svg>',
    send: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M14.54 21.69a.5.5 0 0 0 .94-.03l6.5-19a.5.5 0 0 0-.64-.63l-19 6.5a.5.5 0 0 0-.02.93l7.93 3.18a2 2 0 0 1 1.11 1.11z"/><path d="M21.85 2.15 10.91 13.09"/></svg>',
    worker: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M2 18a1 1 0 0 0 1 1h18a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1H3a1 1 0 0 0-1 1z"/><path d="M10 10V5a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v5"/><path d="M4 15v-3a6 6 0 0 1 6-6"/><path d="M14 6a6 6 0 0 1 6 6v3"/></svg>',
    wallet: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="12" cy="12" r="2"/><path d="M6 12h.01M18 12h.01"/></svg>',
    /* v39.76 — 하단 바 `지출관리`: 영수증 모양 1.5px 라인 아이콘 */
    expense: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M6 2.9h12v18.2l-2.4-1.8-2.4 1.8-2.4-1.8-2.4 1.8z"/><path d="M9.2 8.5h5.6M9.2 12.5h5.6"/></svg>',
    chart: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3v18h18"/><path d="M8 17V9M13 17V5M18 17v-3"/></svg>',
    fileplus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7z"/><path d="M14 2v6h6"/><path d="M12 18v-6M9 15h6"/></svg>',
    contract: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7z"/><path d="M14 2v6h6"/><path d="M16 13H8M16 17H8M10 9H8"/></svg>',
    pdf: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/><path d="M12 15V3"/></svg>',
    print: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9V2h12v7"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8" rx="1"/></svg>',
    bell: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M10.27 21a2 2 0 0 0 3.46 0"/><path d="M3.26 15.33A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.67C19.41 13.96 18 12.5 18 8A6 6 0 0 0 6 8c0 4.5-1.41 5.96-2.74 7.33"/></svg>',
    bellOff: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M10.27 21a2 2 0 0 0 3.46 0"/><path d="M3.26 15.33A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.67C19.41 13.96 18 12.5 18 8A6 6 0 0 0 6 8c0 4.5-1.41 5.96-2.74 7.33"/><line x1="3" y1="3" x2="21" y2="21" stroke-width="2"/></svg>',
    spark: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/><path d="M18 15.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z"/></svg>',
    logout: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5"/><path d="M21 12H9"/></svg>',
    sitecard: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="5" width="20" height="14" rx="2"/><circle cx="9" cy="11" r="2"/><path d="M6.17 15a3 3 0 0 1 5.66 0"/><path d="M16 10h2M16 14h2"/></svg>',
    gear: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73z"/><circle cx="12" cy="12" r="3"/></svg>',
    mail: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/></svg>',
    users: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>',
    inbox: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/></svg>',
    menu: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18M3 12h18M3 18h18"/></svg>',
    finish: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="m12 3 9 5-9 5-9-5 9-5z"/><path d="m3 13 9 5 9-5"/><path d="m3 17 9 5 9-5"/></svg>',
    proposal: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3 4h18"/><path d="M4 4v10a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V4"/><path d="m9 21 3-3 3 3"/></svg>',
    library: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21a9 9 0 1 1 9-9c0 2.2-1.8 3.5-3.5 3.5H16a2 2 0 0 0-1.4 3.4c.5.6.4 1.6-.3 2.1-.7.5-1.5 0-2.3 0z"/><circle cx="7.5" cy="11.5" r="1"/><circle cx="10.5" cy="7.5" r="1"/><circle cx="15" cy="8.5" r="1"/></svg>',
    /* v39.66 — 홈 한 페이지 시안용: 사람(프로필) · 확성기(공지) · 사진(현장사진) · 체크 원(완료) */
    user: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="3.7"/><path d="M4.8 20.4a7.4 7.4 0 0 1 14.4 0"/></svg>',
    megaphone: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="m3 11 18-5v12L3 13v-2z"/><path d="M11.6 16.8a3 3 0 1 1-5.8-1.6"/></svg>',
    image: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.8" cy="8.8" r="1.6"/><path d="m21 15-4.6-4.6L4 22"/></svg>',
    checkcircle: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="m8.4 12.3 2.5 2.5 4.9-5"/></svg>',
    /* v39.85 — 사내일정: 연차신청서 · 병가 · 경조사 (같은 1.6px 라인) */
    leave: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7z"/><path d="M14 2v6h6"/><path d="m9 15 2 2 4-4"/></svg>',
    sick: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M14 14.76V3.5a2.5 2.5 0 0 0-5 0v11.26a4.5 4.5 0 1 0 5 0z"/><path d="M11.5 8v6"/></svg>',
    family: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="8" width="18" height="4" rx="1"/><path d="M12 8v13"/><path d="M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7"/><path d="M7.5 8a2.5 2.5 0 0 1 0-5A4.8 4.8 0 0 1 12 8a4.8 4.8 0 0 1 4.5-5 2.5 2.5 0 0 1 0 5"/></svg>'
  };

  /* v38.9 — 하단 고정 바 5칸: 홈 · 인쇄/PDF · 현장등록 · 지출관리 · 설정.
     v39.76 — `알람켜짐/꺼짐`을 빼고 그 자리에 `지출관리`를 두었다(알림은 헤더 종 아이콘 → 알림 팝업).
     현장 등록은 여기서만 한다. */
  /* v39.95 — 하단 탭을 자주 쓰는 것 위주로: 홈 · 공정표 · ＋(빠른 추가) · 일정 · 더보기.
     예전 칸(인쇄/PDF · 현장등록 · 지출관리 · 설정)은 ＋ 와 더보기 안으로 옮겼다(설정은 홈의 사람 아이콘으로도 열린다). */
  var TABBAR_DEFS = [
    { nav: 'home', label: '홈', icon: 'home' },
    { nav: 'tasks', label: '공정표', icon: 'schedule' },
    /* v40.06 — 하단 6칸(＋ 포함 7개): 현장관리 · 자재 추가.
       두 칸은 홈 타일 `현장별정보` · `마감재 리스트` 와 똑같이 현장 선택 창 → 그 화면을 연다. */
    { nav: 'site', label: '현장관리', icon: 'sitecard', act: 'edit-site' },
    { nav: 'quick', label: '추가', icon: 'plus', mid: true },
    { nav: 'agenda', label: '일정', icon: 'calendar' },
    { nav: 'mat', label: '자재', icon: 'finish', act: 'tab', tab: 'finish' },
    { nav: 'more', label: '더보기', icon: 'menu' }
  ];

  /* 관리자 화면에서만 — 고객·시공자 화면은 예전 그대로 둔다(하단 도구 버튼 유지). */
  function tabBarVisible(){
    return !!state.canEdit && !PARTNER_MODE && !CLIENT_MODE && !!state.loaded;
  }
  function tabBarActive(){
    /* v39.76 — 지출관리 팝업이 열려 있으면 그 칸을 켜진 상태로 보여 준다.
       v39.77 — 그 앞의 현장 선택 팝업도 같은 칸이다. */
    if (state.allOpen) return state.allMode === 'quick' ? 'quick' : 'more';
    if (state.expSheetOpen || state.expPickOpen) return 'quick';
    if (state.tab === 'home') return 'home';
    if (state.tab === 'schedule' && normSubTab(state.subTab) === 'tasks') return 'tasks';
    if (state.tab === 'agenda') return 'agenda';
    if (state.tab === 'finish') return 'mat';
    return '';
  }
  function renderTabBar(){
    var bar = document.getElementById('tabBar');
    var box = document.getElementById('tabBarIn');
    if (!bar || !box) return;
    var show = tabBarVisible();
    bar.hidden = !show;
    document.body.classList.toggle('has-tabbar', show);
    if (!show){
      box.innerHTML = '';
      if (state.allOpen) closeAllSheet(true);
      return;
    }
    var on = tabBarActive();
    box.innerHTML = TABBAR_DEFS.map(function(d){
      var active = on === d.nav;
      var extra = d.mid ? ' mid' : '';
      var actAttr = d.act
        ? 'data-act="' + d.act + '"' + (d.tab ? ' data-tab="' + d.tab + '"' : '') + ' data-pick-site="1" data-tile="' + esc(d.label) + '"'
        : 'data-act="tabbar"';
      return '<button type="button" class="tbtn' + (active ? ' on' : '') + extra + '" ' + actAttr + ' data-nav="' + d.nav + '"'
        + (active ? ' aria-current="true"' : '') + '>'
        + '<span class="ti" aria-hidden="true">' + (UI_ICON[d.icon] || '') + '</span>'
        + '<span class="tl">' + esc(d.label) + '</span></button>';
    }).join('');
    if (window.__pushAnim){
      var animKind = window.__pushAnim;
      setTimeout(function(){
        document.querySelectorAll('[data-act="push-toggle"], [data-act="push-sheet-toggle"]').forEach(function(b){
          b.classList.remove('anim-bell-on', 'anim-bell-off');
          void b.offsetWidth;
          b.classList.add(animKind === 'on' ? 'anim-bell-on' : 'anim-bell-off');
        });
      }, 0);
      setTimeout(function(){ window.__pushAnim = null; }, 520);
    }
  }

  /* 하단 `전체` 시트 — 예전 `+ 추가옵션`의 빠른 실행을 그대로 옮겨 담는다.
     `설정`은 늘 맨 마지막(구분선 아래)에 둔다. */
  function allSheetItems(){
    /* v39.95 — 하단 ＋ (빠른 추가) — 무엇을 넣을지 먼저 고르고, 현장이 필요한 것은 그다음 현장을 고른다. */
    if (state.allMode === 'quick'){
      return [
        { act: 'quick-expense', label: '지출 입력', icon: 'expense' },
        { act: 'quick-as', label: 'AS 접수', icon: 'tool' },
        { act: 'quick-task', label: '공정 추가', icon: 'taskadd' },
        { act: 'quick-team', label: '팀 일정 추가', icon: 'calendar' },
        { sep: true },
        { act: 'quick-newsite', label: '현장 등록', icon: 'plus' }
      ];
    }
    /* v39.99 — 창 머리 제목(예: 공정표 ⌄)을 누르면 같은 현장의 다른 화면으로 바로 간다(홈 → 현장 고르기를 거치지 않음). */
    if (state.allMode === 'screens'){
      var now = winTitle();
      var defs = [
        { label: '공정표', icon: 'schedule', go: 'subtab', sub: 'tasks' },
        { label: 'AS접수', icon: 'tool', go: 'subtab', sub: 'as' },
        { label: '추가견적', icon: 'fileplus', go: 'subtab', sub: 'changes' },
        { label: '입금일정', icon: 'wallet', go: 'subtab', sub: 'payment' },
        { label: '계약서', icon: 'contract', go: 'subtab', sub: 'contract' },
        { label: '현장별 손익', icon: 'chart', go: 'tab', tab: 'finance', now: '손익정산' },
        { sep: true },
        { label: '현장일정', icon: 'calendar', go: 'home-agenda', scope: 'site' },
        { label: '마감재 리스트', icon: 'finish', go: 'tab', tab: 'finish' },
        { label: '고객 제안서', icon: 'proposal', go: 'tab', tab: 'proposal' },
        { sep: true },
        { label: '현장별정보', icon: 'image', go: 'edit-site' },
        { label: '고객정보 입력', icon: 'users', go: 'client-info' }
      ];
      return defs.map(function(d){
        if (d.sep) return d;
        var attrs = ' data-go="' + d.go + '"' + (d.sub ? ' data-sub="' + d.sub + '"' : '')
          + (d.tab ? ' data-tab="' + d.tab + '"' : '') + (d.scope ? ' data-scope="' + d.scope + '"' : '');
        return { act: 'win-screen-go', label: d.label, icon: d.icon, attrs: attrs, key: (d.now || d.label) === now ? '지금' : '' };
      });
    }
    /* v39.95 — 하단 더보기 */
    if (state.allMode === 'more'){
      var more = [
        { act: 'quick-print', label: '인쇄 · PDF 저장', icon: 'print' },
        { sep: true },
        { act: 'quick-share', label: '고객발송', icon: 'send' },
        { act: 'quick-partner', label: '시공자발송', icon: 'worker' },
        { sep: true }
      ];
      if (typeof samdoMenuOn === 'function' && samdoMenuOn()) more.push({ act: 'tab', tab: 'samdo', label: '이미지 렌더링', icon: 'spark' });
      more.push({ act: 'settings-open', label: '설정', icon: 'gear' });
      return more;
    }
    var site = currentSite();
    var items = [
      { act: 'add-task', label: '공정 추가', icon: 'taskadd' },
      { act: 'sort-date', label: '날짜순 정리', icon: 'calendar' },
      { act: 'pdf-save', label: 'PDF 저장', icon: 'pdf' },
      { act: 'print', label: '인쇄', icon: 'print', key: '미리보기' }
    ];
    if (state.tab === 'agenda') items.push({ act: 'print-2m', label: '2달 묶어 인쇄', icon: 'print', key: 'A4 1장' });
    if (site){
      items.push({ sep: true });
      items.push({ act: 'share-site', label: '고객발송', icon: 'send' });
      items.push({ act: 'copy-partner-link', label: '시공자발송', icon: 'worker' });
    }
    items.push({ sep: true });
    items.push({ act: 'settings-open', label: '설정', icon: 'gear' });
    return items;
  }
  /* v40.07 — ③ ＋ 큰 버튼 팝업: 지금 보고 있는 현장에 바로 넣는다(현장을 다시 고르지 않음, 바꾸려면 위 현장 줄).
     예전 빠른 추가 항목(지출 입력 · AS 접수 · 공정 추가 · 팀 일정 추가 · 현장 등록)은 모두 그대로 있고,
     입금 확인 · 추가견적 두 칸을 더했다. 현장이 정해지지 않았으면 예전처럼 현장 고르기 창이 먼저 뜬다. */
  /* v40.08 — ② 작업 추가하기 팝업(대표님 그림): 머리(⊕ · 작업 추가하기 · ×) · 현장 줄(누르면 현장 바꾸기)
     · 한 줄 목록(아이콘 · 이름 · ›). 예전 항목은 모두 그대로 + `자재 입력`(그 현장 마감재 리스트). */
  /* v40.19 — `작업 추가하기` 팝업 항목 순서(이 기기에 저장). 꾹 눌러 끌어 옮긴 순서를 그대로 기억한다. */
  var QUICK_ORDER_KEY = 'ohau:quick-order';
  function quickOrder(){
    try {
      var a = JSON.parse(localStorage.getItem(QUICK_ORDER_KEY) || '[]');
      return Array.isArray(a) ? a.filter(function(x){ return typeof x === 'string'; }) : [];
    } catch(e){ return []; }
  }
  function saveQuickOrder(keys){
    if (!Array.isArray(keys) || !keys.length) return;
    try { localStorage.setItem(QUICK_ORDER_KEY, JSON.stringify(keys)); } catch(e){}
  }
  function quickGridHTML(){
    var cs = currentSite();
    var IC = window.__hhauzPopIc || {};
    var grip = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="9" cy="6.5" r="1.5"/><circle cx="15" cy="6.5" r="1.5"/><circle cx="9" cy="12" r="1.5"/><circle cx="15" cy="12" r="1.5"/><circle cx="9" cy="17.5" r="1.5"/><circle cx="15" cy="17.5" r="1.5"/></svg>';
    /* 항목 정의 — key 는 저장된 순서를 알아보는 이름이다. */
    var defs = [
      { key: 'task', act: 'qk-task', icon: 'taskadd', label: '공정 추가', attrs: '' },
      { key: 'as', act: 'qk-go', icon: 'tool', label: 'AS 접수', attrs: ' data-go="subtab" data-sub="as" data-as-form="1"' },
      { key: 'mat', act: 'qk-go', icon: 'box', label: '자재 입력', attrs: ' data-go="tab" data-tab="finish"' },
      { key: 'expense', act: 'quick-expense', icon: 'expense', label: '지출 입력', attrs: '' },
      { key: 'pay', act: 'qk-go', icon: 'wallet', label: '입금 확인', attrs: ' data-go="subtab" data-sub="payment"' },
      { key: 'chg', act: 'qk-go', icon: 'fileplus', label: '추가견적', attrs: ' data-go="subtab" data-sub="changes"' },
      { key: 'team', act: 'quick-team', icon: 'calendar', label: '팀 일정 추가', attrs: '' },
      { key: 'site', act: 'quick-newsite', icon: 'plus', label: '새 현장 등록', attrs: '' }
    ];
    var by = {}, list = [];
    defs.forEach(function(d){ by[d.key] = d; });
    quickOrder().forEach(function(k){ if (by[k]){ list.push(by[k]); delete by[k]; } });
    defs.forEach(function(d){ if (by[d.key]) list.push(by[d.key]); });
    var rows = list.map(function(d){
      return '<button type="button" class="qk-row" data-qk="' + d.key + '" data-act="' + d.act + '"' + (d.attrs || '') + '>'
        + '<span class="qk-grip" aria-hidden="true">' + grip + '</span>'
        + '<span class="qk-ic" aria-hidden="true">' + (UI_ICON[d.icon] || IC[d.icon] || '') + '</span><b>' + esc(d.label) + '</b>'
        + '<span class="qk-chev" aria-hidden="true">' + (IC.chev || '›') + '</span></button>';
    }).join('');
    return '<div class="pop-head"><span class="pop-ic">' + (IC.plus || '') + '</span><span class="pop-tt"><b>작업 추가하기</b></span>'
      +   '<button type="button" class="pop-x" data-act="all-close" aria-label="닫기">' + (IC.x || '×') + '</button></div>'
      + '<button type="button" class="qk-site" data-act="qk-site">'
      +   '<span class="qk-pin" aria-hidden="true">' + (IC.pin || '') + '</span>'
      +   '<span class="qk-site-k">현장</span><b>' + esc(cs ? (cs.name || '현장') : '현장 고르기') + '</b>'
      +   '<span class="qk-down" aria-hidden="true">' + (IC.down || '') + '</span></button>'
      + '<div class="qk-list">' + rows + '</div>'
      + '<p class="qk-hint">꾹 눌러 위아래로 옮기면 순서가 저장됩니다.</p>';
  }
  function renderAllSheet(){
    var list = document.getElementById('allList');
    if (!list) return;
    var quick = state.allMode === 'quick';
    list.classList.toggle('qk', quick);
    var shw = document.getElementById('allSheet');
    if (shw) shw.classList.toggle('pop-mode', quick);
    if (quick){ list.innerHTML = quickGridHTML(); return; }
    list.innerHTML = allSheetItems().map(function(it){
      if (it.sep) return '<span class="sep" role="separator"></span>';
      /* v40.71 — 항목이 가진 화면 이름(it.tab)도 함께 붙인다.
         이걸 빼먹어서 `더보기 > 이미지 렌더링`(act='tab')이 data-tab 없이 그려지고, 눌러도 화면이 안 바뀌었다(#41750). */
      return '<button type="button" role="menuitem" data-act="' + it.act + '"' + (it.tab ? ' data-tab="' + it.tab + '"' : '') + (it.attrs || '') + '>'
        + '<span class="ic" aria-hidden="true">' + (UI_ICON[it.icon] || '') + '</span>'
        + '<span>' + esc(it.label) + '</span>'
        + (it.key ? '<span class="kbd">' + esc(it.key) + '</span>' : '') + '</button>';
    }).join('');
  }
  function openAllSheet(mode){
    var el = document.getElementById('allSheet');
    if (!el || !tabBarVisible()) return;
    state.allMode = (mode === 'quick' || mode === 'more' || mode === 'screens') ? mode : '';
    var ttl = document.getElementById('allSheetTitle');
    var cs = state.allMode === 'screens' ? currentSite() : null;
    if (ttl) ttl.textContent = state.allMode === 'quick' ? '무엇을 추가할까요?' : (state.allMode === 'more' ? '더보기'
      : (state.allMode === 'screens' ? '다른 화면' + (cs ? ' · ' + String(cs.name || '') : '') : '전체'));
    renderAllSheet();
    state.allOpen = true;
    el.hidden = false;
    document.body.classList.add('modal-open');
    renderTabBar();
  }
  function closeAllSheet(silent){
    var el = document.getElementById('allSheet');
    state.allOpen = false;
    if (el && !el.hidden){
      el.hidden = true;
      document.body.classList.remove('modal-open');
    }
    if (!silent) renderTabBar();
  }

  /* v39.80 — 인쇄/PDF도 현장을 골라야 하므로, 다른 현장 선택과 같은 가운데 3열 창을 먼저 연다. */
  function promptPrintSite(){
    /* v39.95 — 현장이 1곳이면 고르는 창 없이 바로 인쇄 · PDF 창을 연다. */
    if (state.sites && state.sites.length === 1){
      selectSite(state.sites[0].id);
      openTabPrintPrompt();
      return;
    }
    if (state.sites && state.sites.length && typeof openHomeSitePicker === 'function'){
      openHomeSitePicker(null, {
        title: '현장 선택',
        sub: '인쇄 · PDF로 저장할 현장을 선택해 주세요.',
        onPick: function(){ setTimeout(openTabPrintPrompt, 40); }
      });
      return;
    }
    openTabPrintPrompt();
  }

  /* 하단 탭 바에서 화면을 고른다. */
  function openTabPrintPrompt(){
    var ov = document.getElementById('tabPrintOverlay');
    if (!ov){
      ov = document.createElement('div');
      ov.id = 'tabPrintOverlay';
      ov.className = 'overlay';
      ov.hidden = true;
      document.body.appendChild(ov);
    }
    var onHome = state.tab === 'home';
    ov.innerHTML = '<div class="sheet hsp-sheet" style="max-width:360px">'
      + '<div class="sh-head"><h3>인쇄 / PDF 저장</h3>'
      + '<button type="button" class="x" data-act="tabbar-print-close" aria-label="닫기">×</button></div>'
      + '<div class="sh-body" style="padding:14px 18px 18px">'
      + '<p style="margin:0 0 6px;font-size:14.5px;font-weight:700;color:var(--ink)">'
      +   esc(pvScreenLabel()) + ' 화면을 인쇄 / PDF로 저장합니다.</p>'
      + '<p style="margin:0 0 16px;font-size:12px;color:var(--ink-3);line-height:1.45">'
      +   (onHome
          ? '홈에서는 지금 선택한 현장의 <b>공정표</b>를 인쇄합니다. 다른 화면을 인쇄하려면 그 화면으로 먼저 이동해 주세요.'
          : 'PDF 저장은 지금 화면 그대로 파일로 바로 저장하고, 인쇄는 A4 미리보기를 먼저 엽니다.')
      + '</p>'
      + '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">'
      + '<button type="button" class="btn primary" data-act="tabbar-do-pdf">PDF 저장</button>'
      + '<button type="button" class="btn ghost" data-act="tabbar-do-print">인쇄 미리보기</button>'
      + '</div></div></div>';
    ov.hidden = false;
  }

  function navTabBar(nav){
    if (PARTNER_MODE || CLIENT_MODE || !state.canEdit) return;
    /* v38.9 — 하단 바의 현장등록·설정은 창을 연다(창은 히스토리 한 칸으로 쌓여 뒤로가기로 닫힌다).
       v39.76 — 4번째 칸은 `지출관리` 팝업을 연다. */
    if (nav === 'all'){ openAllSheet(); return; }
    if (nav === 'quick' || nav === 'more'){
      if (state.allOpen && state.allMode === nav){ closeAllSheet(); return; }
      openAllSheet(nav);
      return;
    }
    if (nav === 'agenda'){
      closeAllSheet(true);
      if (state.tab !== 'agenda'){
        state.tab = 'agenda';
        state.calSite = 'all';
        state.calMonth = null;
        render();
      } else renderTabBar();
      window.scrollTo({ top: 0 });
      return;
    }
    if (nav === 'printpdf'){ promptPrintSite(); return; }
    if (nav === 'newsite'){ openSiteModal(null); return; }
    if (nav === 'expense'){ openExpPickSheet(); return; }
    if (nav === 'push'){ onPushToggle(); return; }
    if (nav === 'settings'){ openSettings(); return; }
    closeAllSheet(true);
    var nextTab = (nav === 'home') ? 'home' : (nav === 'finance' ? 'finance' : 'schedule');
    var nextSub = nav === 'as' ? 'as' : 'tasks';
    var same = state.tab === nextTab && (nextTab !== 'schedule' || normSubTab(state.subTab) === nextSub);
    if (!same){
      /* v39.72 — 마감재 공간 상세에서 다른 탭으로 나가면 그 히스토리 칸을 다음 화면이 물려받는다. */
      if (state.tab === 'finish' && state.finDetail){
        state.finDetail = '';
        fxDetailHist = '';
        histReplacePending = true;
      }
      state.tab = nextTab;
      if (nextTab === 'schedule') state.subTab = nextSub;
      state.finEdit = null;
      state.confirmDelExpense = null;
      state.confirmDeleteDoc = null;
      render();
      window.scrollTo({ top: 0 });
      return;
    }
    renderTabBar();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  /* 홈에서 PDF·인쇄를 누르면 먼저 공정표 화면으로 넘어간 뒤 찍는다. */
  function homeLeaveToSchedule(){
    if (state.tab !== 'home') return true;
    if (!currentSite()){ toast('현장을 먼저 골라 주세요'); return false; }
    state.tab = 'schedule';
    state.subTab = 'tasks';
    render();
    window.scrollTo({ top: 0 });
    return true;
  }

  /* ================= v38.6 — 홈에서 연 화면의 공통 창 닫기 =================
     홈은 런처(바탕)이고, 홈 카테고리에서 여는 모든 화면은 그 위에 열린 `창`이다.
     어느 화면이든 같은 3가지로 닫힌다.
       ① 화면 맨 위 손잡이 바를 아래로 70px 넘게 당기기
       ② 휴대폰 뒤로가기(popstate) — 페이지를 나가지 않고 홈으로
       ③ 우측 상단 X 버튼
     창이 열릴 때 히스토리 한 칸을 쌓고, 홈으로 돌아오면 그 칸을 걷어 낸다.
     모달 창(.overlay)은 그 위에 또 한 칸을 쌓으므로 뒤로가기는 늘 맨 위 창 하나만 닫는다. */
  /* v38.9 — 홈을 바탕(0층)으로, 화면(탭)과 창(모달)을 한 줄기 히스토리 스택에 쌓는다.
       navStack   : 홈 위에 열린 화면들 [{ key, tab, subTab, sub, unpaidFocus }]
       modalStack : 그 위에 겹쳐 열린 창들(.overlay · .pv-overlay · .sheetwrap)
     뒤로가기는 늘 맨 위 한 겹만 닫는다 — 창 → 화면 → 홈 순서.
     앱이 스스로 history 를 움직인 직후(histGuard)의 popstate 는 우리가 만든 것이라 무시한다. */
  var navStack = [];
  var navRestoring = false;
  var histGuardAt = 0;
  var histReplacePending = false;
  var winDrag = null;

  function histGuard(ms){ histGuardAt = Date.now() + (ms || 700); }
  function histPush(state){
    try {
      if (histReplacePending){ histReplacePending = false; history.replaceState(state, ''); }
      else history.pushState(state, '');
    } catch(e){}
  }
  function navKeyOf(){
    var tab = state.tab || 'home';
    if (tab === 'home') return 'home';
    if (tab === 'schedule') return 'schedule:' + normSubTab(state.subTab);
    if (tab === 'unpaid') return 'unpaid:' + (state.unpaidFocus === 'as' ? 'as' : 'due');
    /* v39.85 — 팀 캘린더 안에서도 연차신청서 · 병가 · 경조사가 각자의 화면(뒤로가기 한 칸)이다. */
    if (tab === 'team') return 'team:' + (state.teamReqKind || '');
    return tab;
  }
  function navEntry(){
    return { key: navKeyOf(), tab: state.tab || 'home', subTab: state.subTab || '',
      sub: state.sub || '', unpaidFocus: state.unpaidFocus || '', teamReq: state.teamReqKind || '' };
  }
  /* 홈으로 — 남은 화면 칸을 한꺼번에 걷어 낸다(X·당겨 닫기·탭 바 홈).
     extra 는 화면 칸 위에 더 쌓인 상세 칸 수(마감재 공간 상세)다. */
  function navTrimToHome(extra){
    var n = navStack.length + (extra || 0);
    navStack = [];
    if (n > 0){
      histGuard();
      try { history.go(-n); } catch(e){}
    }
  }
  function navRestore(entry){
    if (!entry) return;
    navRestoring = true;
    state.tab = entry.tab || 'home';
    if (state.tab === 'schedule') state.subTab = entry.subTab || 'tasks';
    if (state.tab === 'unpaid') state.unpaidFocus = entry.unpaidFocus === 'as' ? 'as' : 'due';
    /* v39.85 — 팀 캘린더 안의 신청서 화면도 돌아올 때 그대로 복원한다. */
    if (state.tab === 'team') state.teamReqKind = entry.teamReq || '';
    state.pv = null;
    state.finEdit = null;
    state.confirmDelExpense = null;
    state.confirmDeleteDoc = null;
    render();
    window.scrollTo({ top: 0 });
    navRestoring = false;
  }

  function winBarOn(){
    /* v38.47 — 마감재 화면은 화면 안에 자체 헤더(뒤로 · 현장명 · 알림 · 메뉴)가 있어 창 머리를 두지 않는다. */
    if (state.tab === 'finish') return false;
    return !!state.canEdit && !PARTNER_MODE && !CLIENT_MODE && !!state.loaded && state.tab !== 'home';
  }
  function winTitle(){
    if (state.tab === 'schedule'){
      var sub = normSubTab(state.subTab);
      for (var i = 0; i < MENU_SUB.length; i++) if (MENU_SUB[i].key === sub) return MENU_SUB[i].label;
      return '공정표';
    }
    if (state.tab === 'estimate') return '견적서';
    if (state.tab === 'finance') return '손익정산';
    if (state.tab === 'agenda') return (state.calSite && state.calSite !== 'all') ? '현장일정' : '전체일정';
    if (state.tab === 'team'){
      if (state.teamReqKind === 'leave') return '연차신청서';
      if (state.teamReqKind === 'sick') return '병가';
      if (state.teamReqKind === 'family') return '경조사';
      return '팀 캘린더';
    }
    if (state.tab === 'company') return '사업 전체 손익';
    if (state.tab === 'contacts') return '거래처 · 담당자';
    if (state.tab === 'unpaid') return '미수금 · AS';
    if (state.tab === 'materials') return '자재 라이브러리';
    if (state.tab === 'finish') return '마감재 리스트';
    if (state.tab === 'proposal') return '고객 제안서';
    /* v40.71 — 이미지 렌더링 화면도 창 머리 제목이 `홈` 으로 떨어져 있었다(더보기로 들어오면 첫 줄이 `홈`). */
    if (state.tab === 'samdo') return '이미지 렌더링';
    return '홈';
  }
  function winBarHTML(){
    /* v39.81 — 거래처 · 담당자 창은 시안처럼 제목 앞에 사람 아이콘을 둔다. */
    var lead = state.tab === 'contacts'
      ? '<span class="winbar-ic" aria-hidden="true">' + (UI_ICON.users || '') + '</span>' : '';
    /* v39.99 — 현장 화면에서는 제목을 누르면 같은 현장의 다른 화면 목록이 열린다. */
    var tt = (winSiteScoped() && currentSite())
      ? '<button type="button" class="wt wt-btn" data-act="win-screen-pick" aria-label="다른 화면으로 · 지금 ' + esc(winTitle()) + '" title="다른 화면으로">'
        + esc(winTitle()) + '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 10l5 5 5-5"/></svg></button>'
      : '<span class="wt">' + esc(winTitle()) + '</span>';
    /* v40.42 — PC(마우스)에서는 창 머리 왼쪽에 `← 뒤로` 를 크게 둔다. 폰에서는 CSS 로 감춘다
       (폰은 화면을 당겨 닫기·휴대폰 뒤로가기·우측 X 그대로). */
    var back = '<button type="button" class="wback" data-act="win-back" aria-label="뒤로 가기" title="뒤로 (Esc)">'
      + '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m14.5 5.5-7 6.5 7 6.5"/></svg>'
      + '<span>뒤로</span></button>';
    return '<div class="winbar" data-winbar="1"><span class="winbar-l">' + back + lead + tt + winSiteHTML() + '</span>'
      + '<span class="wgrab" aria-hidden="true"></span>'
      + '<button type="button" class="wx" data-act="go-home" aria-label="홈으로 돌아가기" title="홈으로 돌아가기">'
      + '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>'
      + '</button></div>';
  }
  /* v40.42 — PC `← 뒤로`: 창(모달) → 화면 → 홈 순서로 앱 히스토리를 한 칸 되돌린다.
     되돌릴 칸이 없으면(주소로 바로 연 경우) 홈으로 보낸다. 두 번 눌림(더블클릭)은 무시한다. */
  function navBack(){
    var now = Date.now();
    if (now - (window.__navBackAt || 0) < 380) return;
    window.__navBackAt = now;
    /* 앱이 방금 스스로 history 를 움직인 직후(histGuard)에는 popstate 가 무시된다.
       그 창에 걸린 클릭은 삼키지 말고, 창이 끝난 뒤 한 번 다시 되돌린다. */
    if (now < histGuardAt){
      clearTimeout(window.__navBackTimer);
      window.__navBackTimer = setTimeout(function(){ window.__navBackAt = 0; navBack(); }, (histGuardAt - now) + 40);
      return;
    }
    var deep = (modalStack && modalStack.length) || (navStack && navStack.length)
      || state.editingTask || state.allOpen || state.optOpen || fxDetailHist
      || (state.tab && state.tab !== 'home');
    if (!deep){ goHome(); return; }
    try { history.back(); } catch(e){ goHome(); }
  }
  /* v40.42 — Esc 로 닫을 창을 하나 고른다: 지금 화면에 떠 있는 창 중 가장 나중에 열린 것. */
  function escTopModal(){
    var list = document.querySelectorAll('.overlay:not([hidden]), .sheetwrap:not([hidden])');
    for (var i = list.length - 1; i >= 0; i--){
      if (list[i].offsetParent === null && getComputedStyle(list[i]).position !== 'fixed') continue;
      return list[i];
    }
    return null;
  }
  /* v39.94 — 현장에 딸린 화면(공정표·AS·추가견적·입금·계약서·손익·제안서)은 창 머리에
     지금 현장 이름을 보여 준다. 현장이 2곳 이상이면 눌러서 그 화면 그대로 현장만 바꾼다. */
  function winSiteScoped(){
    return state.tab === 'schedule' || state.tab === 'finance' || state.tab === 'proposal';
  }
  function winSiteHTML(){
    if (!winSiteScoped()) return '';
    var s = currentSite();
    if (!s) return '';
    var name = String(s.name || '현장');
    if ((state.sites || []).length < 2){
      return '<span class="wsite one" title="' + esc(name) + '"><span class="wsn">' + esc(name) + '</span></span>';
    }
    return '<button type="button" class="wsite" data-act="win-site-pick" aria-label="현장 바꾸기 · 지금 ' + esc(name) + '" title="현장 바꾸기">'
      + '<span class="wsn">' + esc(name) + '</span>'
      + '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 10l5 5 5-5"/></svg>'
      + '</button>';
  }
  /* v39.94 — 창 머리 제목과 같은 글자의 큰 제목이 화면 안에 또 있으면 숨긴다(예: 팀 캘린더 · 전체일정).
     제목 아래 요약 줄(팀원 수·현장 수 등)은 그대로 둔다. */
  function hideDupTitle(){
    if (!winBarOn()) return;
    var view = document.getElementById('view');
    if (!view) return;
    var t = String(winTitle()).replace(/\s+/g, '');
    var hs = view.querySelectorAll('h1, h2, .fin-head > b');
    for (var i = 0; i < hs.length && i < 4; i++){
      if (String(hs[i].textContent || '').replace(/\s+/g, '') === t) hs[i].classList.add('dup-title');
    }
  }
  /* 홈으로 — 탭 바 `홈`·창의 X·하위 화면의 `홈으로 돌아가기`가 모두 이 길로 온다. */
  function goHome(){
    winResetView();
    /* v39.72 — 공간 상세가 열려 있으면 그 히스토리 칸까지 함께 걷어 낸다(홈 복귀가 한 번에). */
    var fxExtra = fxDetailHist ? 1 : 0;
    fxDetailHist = '';
    state.finDetail = '';
    state.tab = 'home';
    state.pv = null;
    closeAllSheet(true);
    closeOptFab();
    closeMenuFab();
    navTrimToHome(fxExtra);
    render();
    window.scrollTo({ top: 0 });
  }
  function winResetView(){
    var view = document.getElementById('view');
    if (!view) return;
    view.style.transition = '';
    view.style.transform = '';
    view.style.opacity = '';
    document.body.classList.remove('win-dragging');
  }
  /* render() 끝에서 — 지금 화면이 홈 위에 열린 화면이면 히스토리 한 칸을 쌓는다.
     같은 화면을 다시 그리는 것(폴링·입력)은 칸을 늘리지 않는다(key 비교). */
  function syncWinHistory(){
    try { hideDupTitle(); } catch(e){}
    var on = winBarOn();
    document.body.classList.toggle('win-view', on);
    /* v40.24 — 공정표(관리자 공정 탭)는 창 높이에 딱 맞춰 그리고 바깥 페이지는 스크롤하지 않는다.
       목록·타임라인 칸 안에서만 넘친다. */
    var ptxOne = on && state.tab === 'schedule' && normSubTab(state.subTab) === 'tasks';
    if (ptxOne && !document.body.classList.contains('ptx-one') && window.scrollY){
      try { window.scrollTo(0, 0); } catch(e){}
    }
    document.body.classList.toggle('ptx-one', ptxOne);
    if (navRestoring){ navRestoring = false; return; }
    var inSub = !!state.canEdit && !PARTNER_MODE && !CLIENT_MODE && !!state.loaded && state.tab !== 'home';
    var key = navKeyOf();
    if (!inSub || key === 'home'){
      if (navStack.length) navStack = [];
      return;
    }
    var top = navStack.length ? navStack[navStack.length - 1] : null;
    if (top && top.key === key) return;
    navStack.push(navEntry());
    histPush({ hhauzWin: 1, hhauzNav: navStack.length });
  }

  /* ================= v39.72 — 마감재 공간 상세 뒤로가기 =================
     마감재 화면 안에서 공간 카드를 눌러 들어간 `공간 상세`도 히스토리 한 칸을 쌓는다.
     그래서 휴대폰 뒤로가기와 헤더 `←` 는 홈으로 나가지 않고 공간 목록(공간별)으로 돌아온다.
     상세가 모달(자재·사진 시트)을 위에 열었다 닫혀도 칸 순서는 그대로 유지된다. */
  function fxDetailWant(){
    if (state.tab !== 'finish' || PARTNER_MODE || CLIENT_MODE || !state.canEdit) return '';
    if (state.finView && state.finView !== 'space') return '';
    return state.finDetail || '';
  }
  function fxDetailHistDrop(){
    if (!fxDetailHist) return;
    fxDetailHist = '';
    histGuard();
    try { history.back(); } catch(e){}
  }
  /* render() 끝에서 — 상세가 열려 있으면 칸을 쌓고, 닫혔으면 쌓아 둔 칸을 걷어 낸다.
     같은 상세를 다시 그리는 것(입력·저장·폴링)은 칸을 늘리지 않는다. */
  function syncFxDetailHistory(){
    var want = fxDetailWant();
    if (want === fxDetailHist) return;
    if (!want){ fxDetailHistDrop(); return; }
    /* v39.74 — 스트립에서 다른 공간으로 넘어가는 것은 같은 상세 칸 안의 이동이다.
       칸을 또 쌓으면 뒤로가기가 공간 목록이 아니라 앞 공간으로 돌아가 버린다. */
    if (fxDetailHist){ fxDetailHist = want; return; }
    fxDetailHist = want;
    histPush({ hhauzWin: 1, hhauzNav: navStack.length, hhauzFx: 1 });
  }
  /* 앱 안에서 상세를 닫는 길(상세 머리의 뒤로 · 탭 바꿈 · 공간 지움)은 모두 이 상태 비우기를 거친다. */
  function fxDetailClose(){
    if (!state.finDetail) return false;
    state.finDetail = '';
    return true;
  }

  /* --- 창 머리(손잡이 바)에서 아래로 당겨 닫기 (모바일 터치) ---
     v40.17 — 시작 자리를 `창 머리(손잡이 바)`로만 좁혔다. 예전에는 화면을 맨 위까지 올린
     상태에서 본문 아무 데나 손가락을 내려도 창 전체가 따라 내려가며 홈으로 닫혔다(스크롤하다
     창이 사라지는 원인). 이제 본문에서 내리는 손가락은 스크롤일 뿐이고, 팝업이 떠 있는 동안에는
     창 자체도 당기지 않는다 — 닫기는 닫기 버튼·뒤로가기·창 머리 당기기로만. */
  function winDragStart(e){
    winDrag = null;
    if (!e.touches || e.touches.length !== 1) return;
    if (!state.canEdit || PARTNER_MODE || CLIENT_MODE || !state.loaded || state.tab === 'home') return;
    var tgt = e.target;
    if (!tgt || !tgt.closest) return;
    var view = document.getElementById('view');
    if (!view) return;
    if (!tgt.closest('.winbar, .fx-head')) return;
    if (document.body.classList.contains('modal-open')) return;
    if (document.querySelector('.tsh, .overlay:not([hidden]), .sheetwrap:not([hidden])')) return;
    if (tgt.closest('input, textarea, select, button, a, .hscroll')) return;
    var t = e.touches[0];
    winDrag = { view: view, y: t.clientY, x: t.clientX, dy: 0, active: false };
  }
  function winDragMove(e){
    var s = winDrag;
    if (!s || !e.touches || e.touches.length !== 1) return;
    var t = e.touches[0];
    var dy = t.clientY - s.y;
    var dx = t.clientX - s.x;
    if (!s.active){
      if (Math.abs(dy) < 10) return;
      if (dy < 0 || Math.abs(dx) > Math.abs(dy) * 1.1){ winDrag = null; return; }
      s.active = true;
      document.body.classList.add('win-dragging');
      s.view.style.transition = 'none';
    }
    if (e.cancelable) e.preventDefault();
    s.dy = Math.max(0, dy);
    s.view.style.transform = 'translateY(' + s.dy + 'px)';
    s.view.style.opacity = String(Math.max(0.35, 1 - s.dy / 620));
  }
  function winDragEnd(){
    var s = winDrag;
    winDrag = null;
    if (!s || !s.active) return;
    document.body.classList.remove('win-dragging');
    var view = s.view;
    view.style.transition = 'transform .18s ease, opacity .18s ease';
    if (s.dy >= 70){
      view.style.transform = 'translateY(100%)';
      view.style.opacity = '0';
      setTimeout(function(){ winResetView(); goHome(); }, 170);
    } else {
      view.style.transform = 'translateY(0)';
      view.style.opacity = '1';
      setTimeout(winResetView, 220);
    }
  }
  function initWinChrome(){
    document.addEventListener('touchstart', winDragStart, { passive: true });
    document.addEventListener('touchmove', winDragMove, { passive: false });
    document.addEventListener('touchend', winDragEnd);
    document.addEventListener('touchcancel', winDragEnd);
  }

  /* 푸시 상태가 바뀌면 홈 타일 표시도 같이 맞춘다. */
  function syncHomePushTile(){
    var el = document.querySelector('.htile[data-tile="push"]');
    if (!el) return;
    el.classList.toggle('on', pushUI.state === 'on');
    el.setAttribute('aria-pressed', pushUI.state === 'on' ? 'true' : 'false');
  }

  /* ================= 모든 창: 뒤로가기 · 아래로 당겨 닫기 (v37.7) =================
     `.overlay` · `.pv-overlay` 로 열리는 모든 창(현장 수정·설정·시공자 공유·계약서 자동 입력·
     주소 검색·사진 뷰어·인쇄 미리보기·서명 등)에 한꿈에 적용한다.
     1) 창이 열리면 history 에 한 칸을 쌓고, 핸드폰 뒤로가기는 페이지를 나가지 않고
        맨 위에 열린 창 하나만 닫는다(겹쳐 열렸으면 한 번에 하나씩).
     2) 창 상단 손잡이·머리(바디가 맨 위 scrollTop<=0)를 70px 넘게 아래로 당기면
        손가락을 따라 내려오다 닫힌다 — 본문 스크롤과는 섞이지 않는다. */
  var MODAL_SEL = '.overlay, .pv-overlay, .sheetwrap';
  var MODAL_CLOSER = {
    overlay: 'close-modal', settingsOverlay: 'settings-close',
    psOverlay: 'ps-close', cfOverlay: 'cf-close', addrOverlay: 'addr-close',
    loginOverlay: 'close-login', installOverlay: 'close-install', shareOverlay: 'close-share',
    partnerOverlay: 'close-partner', photoOverlay: 'close-photos',
    zipOverlay: 'close-zip', delOverlay: 'cancel-del-site', signOverlay: 'sig-cancel',
    lightbox: 'lb-close', docOverlay: 'doc-close', pvOverlay: 'pv-close',
    mailOverlay: 'mail-close', taskMenuOverlay: 'task-menu-close', matPreview: 'mat-preview-close',
    matOverlay: 'mat-close', matDetailOverlay: 'mat-detail-close', matCompareOverlay: 'mat-compare-close',
    askOverlay: 'ask-cancel', matFilterOverlay: 'mat-filter-close',
    /* v40.34 — 뒤로가기로도 닫히게 닫기 단추를 창마다 정확히 가리킨다 */
    sitePickOverlay: 'site-pick-close', spaceAddOverlay: 'space-add-close',
    finAdmOverlay: 'fin-adm-close', finMultiOverlay: 'fin-multi-close', manualOverlay: 'manual-close',
    homeSitePickOverlay: 'home-site-pick-close', homeGroupOverlay: 'home-subgrp-close',
    homeNoticeOverlay: 'home-notice-close', homeStatOverlay: 'home-stat-close',
    tabPrintOverlay: 'tabbar-print-close', workerContactsOverlay: 'worker-contacts-close',
    /* v39.76 — 하단 바 `지출관리` 팝업 · 헤더 종 아이콘의 알림 팝업
       v39.77 — 그 앞에 먼저 뜨는 지출관리 현장 선택 팝업 */
    expSheetOverlay: 'exp-sheet-close', expPickOverlay: 'exp-pick-close', pushOverlay: 'push-close',
    /* v38.9 — 아래에서 올라오는 `전체` 시트도 같은 규칙(뒤로가기로 닫힘)을 따른다. */
    allSheet: 'all-close',
    /* v39.85 — 팀 캘린더의 일정 · 신청서 · 팀원 시트도 같은 규칙(뒤로가기·당겨서 닫기) */
    teamSheetOverlay: 'team-sheet-close'
  };
  function closeModalForNav(ovId){
    var ov = document.getElementById(ovId);
    if (!ov || ov.hidden) return;
    var wasInStack = modalIndex(ov) >= 0;
    ov.__hhauzSoft = true;
    ov.hidden = true;
    if (typeof modalRemove === 'function') modalRemove(ov);
    if (typeof modalReset === 'function') modalReset(ov);
    if (wasInStack) histReplacePending = true;
  }
  var modalStack = [];
  var modalSwipe = null;
  /* v39.72 — 마감재 리스트의 공간 상세(카드를 눌러 들어간 화면)가 히스토리에 쌓아 둔 칸의 공간 key.
     빈 값이면 쌓인 칸이 없다. 상세를 열면 한 칸, 닫으면 그 칸을 걷어 낸다. */
  var fxDetailHist = '';

  function modalRoots(){
    var list = document.querySelectorAll(MODAL_SEL);
    var out = [];
    for (var i = 0; i < list.length; i++) out.push(list[i]);
    return out;
  }
  function modalRootOf(node){
    var el = node;
    while (el && el !== document.body){
      if (el.nodeType === 1 && el.matches && el.matches(MODAL_SEL)) return el;
      el = el.parentElement;
    }
    return null;
  }
  function modalIndex(root){
    for (var i = 0; i < modalStack.length; i++) if (modalStack[i] === root) return i;
    return -1;
  }
  function modalSheetOf(root){
    if (!root || !root.querySelector) return null;
    return root.querySelector('.sheet, .pv-modal, .dv-inner');
  }
  /* 당기기·opacity 등으로 남은 인라인 스타일을 거둔다 — 다음에 열 때 그대로 보이게. */
  function modalReset(root){
    if (!root) return;
    root.style.opacity = '';
    var sheet = modalSheetOf(root);
    if (sheet){ sheet.style.transform = ''; sheet.style.transition = ''; }
  }
  function modalPush(root){
    if (modalIndex(root) >= 0) return;
    modalReset(root);
    modalStack.push(root);
    histPush({ hhauzModal: root.id || 'modal' });
  }
  function modalRemove(root){
    var i = modalIndex(root);
    if (i < 0) return;
    modalStack.splice(i, 1);
  }
  /* 창을 앱의 닫기 버튼으로 닫는다 — 창마다 해야 할 정리(입력·상태 비우기)를 그대로 탄다.
     soft=true 는 히스토리가 이미 한 칸 내려온 경우(뒤로가기·당기기) — 다시 back() 하지 않는다. */
  function modalRequestClose(root, soft){
    if (!root) return;
    var act = MODAL_CLOSER[root.id];
    var btn = act ? root.querySelector('[data-act="' + act + '"]') : null;
    if (!btn || btn.disabled){
      btn = root.querySelector('.addr-close, .pv-close, .lb-close, .dv-close, [data-act="close-modal"], [data-act="cancel-del-site"], [data-act="sig-cancel"]');
    }
    if (soft) root.__hhauzSoft = true;
    if (btn && !btn.disabled){
      try { btn.click(); } catch(e){}
    }
    setTimeout(function(){
      if (soft && root.__hhauzSoft){
        delete root.__hhauzSoft;
        /* 백업(ZIP)은 진행 중에 창을 닫으면 진행률·완료 안내를 놓친다 — 끝나면 닫히게 둔다. */
        var zipBtn = root.id === 'zipOverlay' ? root.querySelector('[data-act="close-zip"]') : null;
        if (zipBtn && zipBtn.disabled) return;
        if (!root.hidden) root.hidden = true;
        modalReset(root);
      }
    }, 0);
  }
  /* 직접(버튼·배경 탭·당기기) 닫았을 때는 남은 히스토리 한 칸도 깔끔히 지운다. */
  function modalHistoryPop(root){
    var i = modalIndex(root);
    if (i < 0) return;
    if (i !== modalStack.length - 1) return;   /* 겹친 창의 아래쪽이 닫히면 히스토리는 관찰자가 맞춘다 */
    /* `전체` 시트에서 항목을 골라 닫은 경우 — 그 히스토리 칸은 다음 화면(또는 창)이 물려받는다. */
    if (histReplacePending) return;
    histGuard();
    try { history.back(); } catch(e){}
  }
  /* v40.42 — PC: 창 어디를 눌러도 보이는 우측 상단 `✕` 를 하나 보장한다.
     이미 창 안에 닫기 단추(주소 닫기·인쇄 닫기·하자 상세 × 등)가 있으면 그대로 둔다. */
  function pcNeedClose(root){
    if (!root || !root.querySelector) return false;
    if (!window.matchMedia || !window.matchMedia('(min-width:900px)').matches) return false;
    if (root.querySelector('.pc-modal-x')) return false;
    return !root.querySelector('.addr-close, .pv-close, .hd-x, .spk-x, .cx-x, .nclose, .all-close, .lb-close, .dv-close, .tm-sh-x, [data-act="settings-close"], [data-act="cancel-del-site"], [data-act="sig-cancel"], [data-act="doc-close"], [data-act="all-close"]');
  }
  function ensurePcClose(root){
    var sheet0 = modalSheetOf(root) || root.querySelector('.sheet');
    if (!sheet0) return;
    /* v40.53 — `← 뒤로` 는 닫기 단추가 이미 있는 창에도 붙인다(창마다 닫는 길을 하나로 통일). */
    if (!sheet0.querySelector('.pc-modal-back') && !sheet0.querySelector('.wback')){
      var bk = document.createElement('button');
      bk.type = 'button';
      bk.className = 'pc-modal-back';
      bk.setAttribute('aria-label', '뒤로');
      bk.setAttribute('title', '뒤로 (Esc)');
      bk.innerHTML = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="m14.5 5.5-7 6.5 7 6.5"/></svg><span>뒤로</span>';
      bk.addEventListener('click', function(ev){
        ev.preventDefault();
        ev.stopPropagation();
        try { modalRequestClose(root); } catch(e){}
      });
      if (getComputedStyle(sheet0).position === 'static') sheet0.style.position = 'relative';
      sheet0.appendChild(bk);
    }
    if (!pcNeedClose(root)) return;
    var sheet = modalSheetOf(root) || root.querySelector('.sheet');
    if (!sheet) return;
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'pc-modal-x';
    b.setAttribute('aria-label', '닫기');
    b.setAttribute('title', '닫기 (Esc)');
    b.innerHTML = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>';
    b.addEventListener('click', function(ev){
      ev.preventDefault();
      ev.stopPropagation();
      try { modalRequestClose(root); } catch(e){}
    });
    if (getComputedStyle(sheet).position === 'static') sheet.style.position = 'relative';
    sheet.appendChild(b);
  }

  /* v40.43 — PC: 창 바깥(어두운 바탕)을 누르면 그 창이 닫힌다.
     · 넓은 화면(mouse)에서만. 폰은 지금처럼 당겨 닫기·뒤로가기 그대로.
     · 창 카드(.sheet 등)가 아니라 오버레이 자체를 누른 경우만 — 안쪽 클릭은 건드리지 않는다.
     · 닫기는 그 창의 닫기 단추를 그대로 눌러 상태 정리·히스토리(뒤로가기 한 칸)를 함께 맞춘다.
     · 백업(ZIP)처럼 진행 중에는 닫으면 안 되는 창은 단추가 잠겨 있으므로 그대로 둔다. */
  function pcBackdropClose(e){
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    if (!window.matchMedia || !window.matchMedia('(min-width:900px)').matches) return;
    if (document.documentElement.getAttribute('data-view') === 'mobile') return;
    var t = e.target;
    if (!t || t.nodeType !== 1 || !t.matches) return;
    if (!t.matches('.overlay, .pv-overlay, .sheetwrap')) return;
    if (t.hidden || modalIndex(t) < 0) return;
    e.preventDefault();
    e.stopPropagation();
    var act = MODAL_CLOSER[t.id];
    var btn = act ? t.querySelector('[data-act="' + act + '"]') : null;
    if (!btn){
      btn = t.querySelector('.addr-close, .pv-close, .lb-close, .dv-close, [data-act="close-modal"]');
    }
    if (btn && !btn.disabled){ try { btn.click(); } catch(err){} return; }
    if (btn && btn.disabled) return;   /* 진행 중 — 끝나야 닫힌다 */
    /* 닫기 단추가 없는 창은 오버레이만 잠깐 숨긴다(히스토리는 관찰자가 맞춘다). */
    t.hidden = true;
  }
  document.addEventListener('click', pcBackdropClose, true);

  function modalObserve(records){
    for (var i = 0; i < records.length; i++){
      var el = records[i].target;
      if (!el || el.nodeType !== 1 || !el.matches || !el.matches(MODAL_SEL)) continue;
      var open = !el.hidden;
      var known = modalIndex(el) >= 0;
      if (open && !known){ ensurePcClose(el); modalPush(el); }
      else if (!open && known){
        var soft = !!el.__hhauzSoft;
        if (soft) delete el.__hhauzSoft;
        /* 히스토리 한 칸은 빼기 전에 먼저 정리해야 한다(홈은 아직 스택 맨 위에 있음). */
        if (!soft) modalHistoryPop(el);
        modalRemove(el);
        modalReset(el);
      }
    }
  }
  window.addEventListener('popstate', function(){
    /* 앱이 직접 history.back()/go() 로 걷어 낸 칸은 우리 몫이라 건너뛴다. */
    if (Date.now() < histGuardAt) return;
    var pContact = document.getElementById('contactInfoPortal');
    if (pContact){ pContact.remove(); return; }
    var pNotify = document.getElementById('asNotifyPortal');
    if (pNotify && pNotify.innerHTML && pNotify.innerHTML.trim()){
      pNotify.remove();
      if (state.asAskPrompt){ state.asAskPrompt = false; state.tab = 'home'; render(); }
      else if (state.confirmDelAs){ state.confirmDelAs = null; render(); }
      else if (state.asNotifyId){ state.asNotifyId = null; state.asNotifyStep = null; render(); }
      else if (state.asOpenId){ state.asOpenId = null; render(); }
      return;
    }
    var st = null;
    try { st = history.state; } catch(e){ st = null; }
    /* 1) 창(모달) — 지금 히스토리 칸에 해당하는 창까지만 남기고 위에서부터 하나씩 닫는다. */
    var want = 0;
    if (st && st.hhauzModal){
      for (var i = 0; i < modalStack.length; i++){
        if (modalStack[i].id === st.hhauzModal){ want = i + 1; break; }
      }
    }
    while (modalStack.length > want){
      var top = modalStack[modalStack.length - 1];
      modalRemove(top);
      modalRequestClose(top, true);
      modalReset(top);
    }
    /* 맨 위 창을 닫았으면 거기서 멈춘다 — 화면은 다음 뒤로가기에서 닫힌다. */
    if (modalStack.length) return;
    /* 1.2) v40.34 — 화면 안에서 열린 편집 창(공정 팝업·일정 추가/수정)은 화면을 나가기 전에 먼저 닫는다.
       이 창들은 .overlay 가 아니라 히스토리 칸을 쌓지 않으므로, 되돌린 칸을 다시 세워 화면에 남는다. */
    if (state.editingTask){
      try { if (typeof closeEditor === 'function') closeEditor(); } catch(e){}
      try { history.pushState({ hhauzNav: navStack.length }, ''); } catch(e){}
      return;
    }
    if (state.optOpen){
      try { closeOptFab(); } catch(e){}
      try { history.pushState({ hhauzNav: navStack.length }, ''); } catch(e){}
      return;
    }
    /* 1.5) v39.72 — 마감재 공간 상세: 상세 칸에서 내려오면 화면을 닫지 않고 상세만 닫는다. */
    if (fxDetailHist){
      if (st && st.hhauzFx) return;   /* 상세 칸으로 되돌아온 경우(앞으로가기) — 그대로 둔다 */
      fxDetailHist = '';
      state.finDetail = '';
      render();
      return;
    }
    /* 2) 화면(탭·창) — 히스토리 칸 수만큼 남기고 그 화면으로 되돌린다. */
    var target = (st && st.hhauzNav) ? Number(st.hhauzNav) : 0;
    if (!(target >= 0)) target = 0;
    if (target > navStack.length) target = navStack.length;
    while (navStack.length > target) navStack.pop();
    if (target === 0){
      if (state.tab !== 'home'){
        navRestoring = true;
        fxDetailHist = '';
        state.finDetail = '';
        state.tab = 'home';
        state.pv = null;
        closeAllSheet(true);
        closeOptFab();
        closeMenuFab();
        render();
        window.scrollTo({ top: 0 });
        navRestoring = false;
      }
      return;
    }
    var entry = navStack[target - 1];
    if (entry && entry.key !== navKeyOf()) navRestore(entry);
  });

  /* --- 아래로 당겨 닫기 (모바일 터치) ---
     v40.17 — 스크롤을 끝까지 올린 뒤 계속 내리면 창이 따라 내려가 닫히던 문제를 막았다.
     v40.28 — 그때 손잡이 바(`.grab`)에서만 당겨 닫게 좁혔더니 헤더·제목을 잡고 내려도
     창이 안 닫혀 불편했다(대표님: "스크롤 내려서 창 끄는 건 왜 막아뒀어"). 다시 모든 팝업·
     시트에서 당겨 닫히게 하되, `한 번에 내릴 때`만 막는다:
       · 손잡이 바 · 시트 머리(제목 줄) · 시트 위쪽 띠에서 시작한 손가락 → 언제나 당겨 닫기
       · 본문에서 시작 → 그 순간 스크롤이 맨 위(0)일 때만 당겨 닫기
       · 시작할 때 스크롤이 내려가 있었으면, 끄는 도중 맨 위에 닿아도 이 제스처 안에서는
         절대 닫지 않는다(손을 떼고 맨 위에서 다시 당겨야 닫힌다).
       · 관성 스크롤로 방금 맨 위에 닿은 직후(250ms)에도 닫지 않는다. */
  var SWIPE_HEADER = '.grab, .pop-head, .pop-hd, .sh-head, .sh-h, .msh-h, .modal-hd, .mpf2-hd, .mpf2-hdr,'
    + ' .pv-head, .pv-sheet-head, .addr-head, .set-head, .lb-phead, .ld-top, .ed-head, .sign-head,'
    + ' .dv-top, .winbar, .fx-head, .spk-head, h2, h3, [class*="head"], [class*="hdr"]';
  /* 관성 스크롤이 맨 위에 닿은 시각 — 그 직후의 당김은 실수로 본다. */
  var SWIPE_TOP_MS = 250;
  if (!window.__hhauzTopScroll){
    window.__hhauzTopScroll = true;
    document.addEventListener('scroll', function(e){
      var el = e.target;
      if (el && el.nodeType === 1 && el.scrollTop === 0) el.__hhauzTopAt = Date.now();
    }, true);
  }
  var SWIPE_SKIP = 'input, textarea, select, canvas, iframe, .lb-stage, .pv-viewport, .ld-stage';
  /* 시트 안에서 지금 세로로 내려가 있는 스크롤(시트 자신 또는 안쪽 스크롤 영역)의 scrollTop. */
  function sheetScrolled(sheet, tgt){
    var el = tgt;
    while (el && el !== sheet){
      if (el.scrollTop > 0) return el.scrollTop;
      el = el.parentElement;
    }
    return sheet.scrollTop || 0;
  }
  /* 시트 위쪽 띠(머리·제목 자리)에서 시작한 손가락인지 — 클래스가 없어도 잡히게. */
  function inSheetHeadBand(sheet, tgt, y){
    var r = sheet.getBoundingClientRect();
    if (!r.height) return false;
    var band = Math.min(72, r.height * 0.45);
    return y >= r.top - 8 && y <= r.top + band;
  }
  /* 이 손가락이 시작한 자리의 스크롤이 방금(250ms) 맨 위에 닿았는지. */
  function justHitTop(sheet, tgt){
    var now = Date.now(), el = tgt;
    while (el && el !== sheet){
      if (el.__hhauzTopAt && now - el.__hhauzTopAt < SWIPE_TOP_MS) return true;
      el = el.parentElement;
    }
    return !!(sheet.__hhauzTopAt && now - sheet.__hhauzTopAt < SWIPE_TOP_MS);
  }
  /* v40.28 — 공정 팝업(`.tsh`)은 .overlay 계열이 아니라 따로 잡는다(히스토리·닫기 흐름을 건드리지 않게). */
  function tshRootOf(node){
    var el = node;
    while (el && el !== document.body){
      if (el.nodeType === 1 && el.classList && el.classList.contains('tsh') && !el.hidden) return el;
      el = el.parentElement;
    }
    return null;
  }
  /* v40.52 — 바닥에 붙지 않는 가운데 팝업(거래처 정보 · AS 안내 · 하자 상세 · 삭제 확인)도
     아래로 당겨 닫을 수 있게 같은 제스처를 붙인다. 이 팝업들은 `.as-notify-ov` 껍데기 안에 있다. */
  function portalRootOf(node){
    var el = node;
    while (el && el !== document.body){
      if (el.nodeType === 1 && el.classList && el.classList.contains('as-notify-ov')) return el;
      el = el.parentElement;
    }
    return null;
  }
  function modalSwipeStart(e){
    modalSwipe = null;
    if (!e.touches || e.touches.length !== 1) return;
    var tgt = e.target;
    if (!tgt || !tgt.closest) return;
    if (tgt.closest(SWIPE_SKIP)) return;
    var root = modalRootOf(tgt), sheet = null, isTsh = false, isPortal = false;
    if (root && !root.hidden) sheet = modalSheetOf(root);
    if (!sheet){
      root = tshRootOf(tgt);
      if (root){
        sheet = root.querySelector('.tsh-sheet');
        isTsh = true;
      }
    }
    if (!sheet){
      root = portalRootOf(tgt);
      if (root){
        sheet = root.querySelector('.as-notify-modal, .ci-modal, .h-sheet') || root;
        isPortal = true;
      }
    }
    if (!root || !sheet) return;
    var t = e.touches[0];
    var header = !!tgt.closest(SWIPE_HEADER) || inSheetHeadBand(sheet, tgt, t.clientY);
    var scrolled = sheetScrolled(sheet, tgt);
    /* 본문에서 시작했는데 이미 스크롤이 내려가 있으면 이 제스처는 스크롤이다.
       (끄는 도중 맨 위에 닿아도 닫지 않는다 — 손을 떼고 다시 당겨야 닫힌다) */
    if (!header && (scrolled > 0 || justHitTop(sheet, tgt))) return;
    modalSwipe = { root: root, sheet: sheet, target: tgt, y: t.clientY, x: t.clientX, dy: 0, active: false, header: header, tsh: isTsh, portal: isPortal };
  }
  function modalSwipeMove(e){
    var s = modalSwipe;
    if (!s || !e.touches || e.touches.length !== 1) return;
    var t = e.touches[0];
    var dy = t.clientY - s.y;
    var dx = t.clientX - s.x;
    if (!s.active){
      if (Math.abs(dy) < 10) return;
      /* 가로로 더 많이 움직였거나 위로 올렸으면 당기기 아님 (사진 넘김·본문 스크롤) */
      if (dy < 0 || Math.abs(dx) > Math.abs(dy) * 1.1){ modalSwipe = null; return; }
      /* 본문에서 시작한 당김은 맨 위일 때만 — 머리에서 시작했으면 스크롤 위치와 무관하다. */
      if (!s.header && sheetScrolled(s.sheet, s.target) > 0){ modalSwipe = null; return; }
      s.active = true;
      s.sheet.style.transition = 'none';
    }
    if (e.cancelable) e.preventDefault();
    s.dy = Math.max(0, dy);
    s.sheet.style.transform = 'translateY(' + s.dy + 'px)';
    s.root.style.opacity = String(Math.max(0.15, 1 - s.dy / 460));
  }
  function modalSwipeEnd(){
    var s = modalSwipe;
    modalSwipe = null;
    if (!s || !s.active) return;
    var sheet = s.sheet, root = s.root;
    sheet.style.transition = 'transform .18s ease, opacity .18s ease';
    if (s.dy >= 70){
      sheet.style.transform = 'translateY(105%)';
      root.style.opacity = '0';
      setTimeout(function(){
        /* 공정 팝업은 자기 닫기 버튼(바탕 클릭 = cancel-edit · tdone-ok)을 눌러 정리 흐름을 그대로 탄다. */
        if (s.tsh){
          var bg = root.querySelector('.tsh-bg');
          if (bg) { try { bg.click(); } catch(e){} }
          /* 닫기 버튼이 상태를 비웠는데도 팝업이 남아 있으면(그리기 보류 등) 여기서 확실히 걷어 낸다. */
          setTimeout(function(){
            if (document.body.contains(root) && root.getClientRects().length){
              modalReset(root);
              try { if (typeof closeEditor === 'function') closeEditor(); } catch(e){}
            } else {
              modalReset(root);
            }
          }, 80);
          return;
        }
        if (s.portal){
          /* 가운데 팝업은 껍데기(.as-notify-ov)를 눌러 닫는 흐름을 그대로 탄다. */
          try { root.click(); } catch(e){}
          setTimeout(function(){
            if (document.body.contains(root)){
              var x = root.querySelector('.as-notify-x, #ciXBtn');
              if (x) { try { x.click(); } catch(e){} }
            }
            modalReset(root);
          }, 60);
          return;
        }
        modalRequestClose(root, false);
        modalReset(root);
      }, 170);
    } else {
      sheet.style.transform = 'translateY(0)';
      root.style.opacity = '1';
      setTimeout(function(){ modalReset(root); }, 210);
    }
  }
  /* 창이 열리고 닫히는 것을 `hidden` 속성 변화로 잡아, 모든 창을 한 곳에서 관리한다. */
  function initModalChrome(){
    if (window.MutationObserver){
      var mo = new MutationObserver(modalObserve);
      var roots = modalRoots();
      for (var i = 0; i < roots.length; i++){
        mo.observe(roots[i], { attributes: true, attributeFilter: ['hidden'] });
      }
      var bodyMo = new MutationObserver(function(recs){
        for (var r = 0; r < recs.length; r++){
          var added = recs[r].addedNodes || [];
          for (var a = 0; a < added.length; a++){
            var nd = added[a];
            if (nd && nd.nodeType === 1 && nd.matches && nd.matches(MODAL_SEL)){
              mo.observe(nd, { attributes: true, attributeFilter: ['hidden'] });
              if (!nd.hidden && modalIndex(nd) < 0) modalPush(nd);
            }
          }
        }
      });
      bodyMo.observe(document.body, { childList: true });
    }
    document.addEventListener('touchstart', modalSwipeStart, { passive: true });
    document.addEventListener('touchmove', modalSwipeMove, { passive: false });
    document.addEventListener('touchend', modalSwipeEnd);
    document.addEventListener('touchcancel', modalSwipeEnd);
  }

  function toolsHTML(){
    var html = '';
    if (!state.loaded) return '<span class="pill"><span class="dot"></span>연결 중</span>';
    /* 알림 버튼은 세 화면(관리자·고객·시공자) 모두 헤더 오른쪽에 작은 알약으로 둔다. */
    html += pushPillHTML();
    if (PARTNER_MODE){
      html += '<span class="pill live" title="시공자용 링크로 열린 화면입니다 — 마감사진·하자 처리만 저장됩니다">'
        + '<span class="dot"></span>시공자용 · 현장 화면</span>';
      html += '<button type="button" class="icon-btn" data-act="refresh" aria-label="새로고칠">' + ICON_REFRESH + '</button>';
      return html;
    }
    if (state.canEdit){
      html += '<button type="button" class="pill live" data-act="logout" title="편집 모드를 끝냅니다">'
        + '<span class="dot"></span>' + (state.tab === 'home' ? '나가기' : '편집 중 · 나가기') + '</button>';
      html += '<button type="button" class="icon-btn" data-act="refresh" aria-label="새로고침">' + ICON_REFRESH + '</button>';
    } else {
      html += '<button type="button" class="icon-btn" data-act="refresh" aria-label="새로고침">' + ICON_REFRESH + '</button>';
      /* 고객 전용 링크(?c=)는 그 집 화면만 — 관리자 로그인 버튼도 두지 않는다. */
      if (!CLIENT_MODE) html += '<button type="button" class="btn sm" data-act="login">관리자 로그인</button>';
    }
    return html;
  }

  function renderTools(){
    /* v39.76 — 하단 바의 `지출관리` 칸 상태도 함께 맞춘다. */
    if (typeof renderTabBar === 'function') { try { renderTabBar(); } catch(e){} }
    var top = document.getElementById('topTools');
    var side = document.getElementById('sideTools');
    var html = toolsHTML();
    /* v38.49 — 홈 상단은 시안처럼 `OHAU!` + 알림 벨.
       v39.76 — 벨을 누르면 바로 켜고 끄지 않고 알림 팝업(켜기/끄기 + 확인 필요 소식)을 연다.
       권한·지원 여부·차단 안내를 한 화면에서 보여 줘 '이 화면에서 켤 수 있는 알림이 아닙니다' 같은 막힘을 없앴다. */
    var homeAdmin = !!state.canEdit && !PARTNER_MODE && !CLIENT_MODE && state.tab === 'home' && !!state.loaded;
    if (homeAdmin){
      var bellOn = pushUI.state === 'on';
      /* v39.66 — 시안대로 오른쪽은 `알림 종` + `프로필` 두 버튼만. 프로필은 설정(로그아웃·보안 포함)을 연다. */
      html = '<button type="button" class="icon-btn hm-refresh" data-act="refresh-home" aria-label="새로고침" title="최신 상태로 새로고침">' + ICON_REFRESH + '</button>'
        + '<button type="button" class="icon-btn hm-bell' + (bellOn ? ' on' : '') + '"'
        + ' data-act="push-sheet" aria-pressed="' + (bellOn ? 'true' : 'false') + '"'
        + ' aria-label="알림" title="' + (bellOn ? '알림 켜짐' : '알림 꺼짐') + '">' + (bellOn ? UI_ICON.bell : UI_ICON.bellOff) + '</button>'
        + '<button type="button" class="hm-avatar" data-act="settings-open" aria-label="관리자 설정" title="설정">' + UI_ICON.user + '</button>';
    }
    if (top) top.innerHTML = html;
    if (side) side.innerHTML = html;
    /* 푸시 알람을 켜고 끄면 홈의 `푸시 알람` 타일 표시도 따라 바뀐다. */
    syncHomePushTile();
    /* 알림 팝업이 열려 있으면 상태·버튼을 그 자리에서 다시 그린다. */
    if (state.pushSheetOpen) renderPushSheet();
  }

  /* ================= v39.76 — 알림 팝업 (헤더 종 아이콘) =================
     홈·모든 화면의 종 아이콘을 누르면 이 창이 열린다. 이 기기의 알림을 켜고 끄고,
     지금 확인해야 할 소식(확인 필요·서명 대기·AS 접수)을 함께 보여 준다.
     권한 문제로 켜지 못하는 경우에도 오류 토스트 대신 이유와 해결 방법을 이 창에 적는다. */
  function pushCenterState(){
    var st = pushUI.state;
    if (st === 'on') return { on: true, tone: 'on', label: '켜짐', text: '새 공정 · AS · 서명 소식이 오면 이 폰으로 알려 드려요.' };
    if (st === 'blocked') return { on: false, tone: 'blocked', label: '브라우저에서 차단됨', text: '브라우저 설정에서 이 사이트의 알림을 허용해야 켤 수 있어요. 주소창 자물쇠(또는 ⓘ) → 알림 → 허용으로 바꾼 뒤 아래 다시 확인을 눌러 주세요.' };
    if (st === 'unsupported') return { on: false, tone: 'blocked', label: '이 브라우저는 지원하지 않음', text: '크롬·사파리 최신 버전으로 열거나, 홈 화면에 추가한 앱으로 열면 알림을 받을 수 있어요.' };
    return { on: false, tone: 'off', label: '꺼짐', text: '켜면 새 사진 · 일정 · 서명 소식이 올 때 이 폰으로 알려 드려요.' };
  }
  function pushCenterRowsHTML(){
    var st = (typeof homeStatusData === 'function') ? homeStatusData() : { checks: 0, asOpen: 0 };
    var chgWait = 0, chgSites = 0;
    var sites = state.sites || [];
    for (var i = 0; i < sites.length; i++){
      var chgs = (typeof changesOf === 'function') ? changesOf(sites[i]) : [];
      var n = 0;
      for (var j = 0; j < chgs.length; j++) if (chgs[j] && !chgs[j].approved) n++;
      chgWait += n;
      if (n) chgSites++;
    }
    var rows = [
      { key: 'check', label: '확인 필요', note: '지연 · 미배정 공정과 입금 예정일', n: Number(st.checks) || 0, tone: '' },
      { key: 'changes', label: '서명 대기 추가공사', note: chgSites ? chgSites + '개 현장' : '고객 서명을 기다리는 항목', n: chgWait, tone: 'bronze' },
      { key: 'as', label: 'AS 접수', note: '아직 처리하지 않은 하자', n: Number(st.asOpen) || 0, tone: 'hot' }
    ];
    return rows.map(function(r){
      return '<button type="button" class="push-row' + (r.tone ? ' ' + r.tone : '') + '" data-act="push-go" data-go="' + r.key + '"'
        + (r.n ? '' : ' data-zero="1"') + '>'
        + '<span class="pr-n">' + r.n + '</span>'
        + '<span class="pr-t"><b>' + esc(r.label) + '</b><em>' + esc(r.note) + '</em></span>'
        + '<span class="pr-go" aria-hidden="true">›</span></button>';
    }).join('');
  }
  function pushCenterHTML(){
    var s = pushCenterState();
    var html = '<div class="pushcenter">';
    html += '<div class="pc-card ' + s.tone + '">'
      + '<div class="pc-top"><span class="pc-ic" aria-hidden="true">' + (s.on ? UI_ICON.bell : UI_ICON.bellOff) + '</span>'
      +   '<span class="pc-tt"><b>이 기기 알림</b><em>' + esc(s.label) + '</em></span>'
      +   '<span class="pc-sw' + (s.on ? ' on' : '') + '" aria-hidden="true"></span></div>'
      + '<p class="pc-text">' + esc(s.text) + '</p>'
      + '<div class="pc-acts">'
      +   (pushUI.state === 'unsupported'
            ? '<button type="button" class="btn ghost sm" data-act="push-refresh">다시 확인</button>'
            : (s.on
              ? '<button type="button" class="btn ghost sm" data-act="push-sheet-toggle"' + (pushUI.busy ? ' disabled' : '') + '>' + (pushUI.busy ? '끄는 중…' : '알림 끄기') + '</button>'
                + '<button type="button" class="btn sm" data-act="push-test"' + (pushUI.busy ? ' disabled' : '') + '>테스트 알림</button>'
              : (s.tone === 'blocked'
                ? '<button type="button" class="btn ghost sm" data-act="push-refresh">다시 확인</button>'
                : '<button type="button" class="btn primary sm" data-act="push-sheet-toggle"' + (pushUI.busy ? ' disabled' : '') + '>' + (pushUI.busy ? '켜는 중…' : '알림 켜기') + '</button>')))
      + '</div></div>';
    html += '<div class="pc-sec"><b>확인할 소식</b><span>누르면 그 화면으로 갑니다</span></div>';
    html += '<div class="push-rows">' + pushCenterRowsHTML() + '</div>';
    html += '<p class="pc-note">알림은 새 현장·공정 완료·AS 접수·시공자 전달·추가공사 서명처럼 저장이 일어날 때만 옵니다.</p>';
    return html + '</div>';
  }
  function renderPushSheet(){
    var body = document.getElementById('pushBody');
    if (!body) return;
    body.innerHTML = pushCenterHTML();
  }
  function openPushSheet(){
    var ov = document.getElementById('pushOverlay');
    if (!ov) return;
    state.pushSheetOpen = true;
    ov.hidden = false;
    document.body.classList.add('modal-open');
    renderPushSheet();
    /* 열 때 이 기기의 실제 구독 상태를 한 번 더 확인한다(권한을 바꾸고 왔을 수 있다). */
    if (typeof refreshPushUI === 'function'){ try { refreshPushUI(); } catch(e){} }
  }
  function closePushSheet(){
    var ov = document.getElementById('pushOverlay');
    if (!ov) return;
    state.pushSheetOpen = false;
    ov.hidden = true;
    if (isModalClosed()) document.body.classList.remove('modal-open');
  }

  /* 관리자 로그인 시에만 뜨는 상단 탭 — 공정표 / 손익정산 / 전체일정 */
  /* v37.5 — 탭 독 하나에 역할 탭(1줄) + 관리자 5탭(2줄)을 그린다.
     스크롤해도 화면 위에 붙어 있고(top dock), 본문 가운데에 같은 탭이 또 나오지 않는다. */
  function tabBadges(site){
    var out = { asOpen: 0, chgWait: 0 };
    if (!site) return out;
    var asList = asOf(site);
    for (var i = 0; i < asList.length; i++) if (asList[i].status !== 'done') out.asOpen++;
    var chgs = changesOf(site);
    for (var j = 0; j < chgs.length; j++) if (!chgs[j].approved) out.chgWait++;
    return out;
  }

  function renderTabs(){
    var el = document.getElementById('modetabs');
    if (!el) return;
    var admin = !!state.canEdit && !PARTNER_MODE && !CLIENT_MODE;
    var client = !!CLIENT_MODE && !PARTNER_MODE && !admin;
    var site = currentSite();
    if (PARTNER_MODE || (!admin && !client) || !state.loaded || (client && (!site || site.locked))){
      el.hidden = true;
      el.innerHTML = '';
      renderMenuFab();
      return;
    }
    var html = '';
    if (admin){
      var tab = ['finance', 'agenda', 'home', 'company', 'contacts', 'unpaid', 'materials', 'finish', 'proposal', 'team', 'estimate', 'samdo', 'sites', 'clients', 'send'].indexOf(state.tab) >= 0
        ? state.tab : 'schedule';
      if (state.tab !== tab) state.tab = tab;
      /* v37.7 — 관리자 화면의 상단 2줄 탭은 화면에서 걷어냈다(위쪽 공간 확보).
         같은 전환은 우측 하단 `메뉴 · 공정표` 플로팅 버튼이 맡는다(renderMenuFab). */
      el.hidden = true;
      el.innerHTML = '';
      renderMenuFab();
      return;
    } else {
      var ctab = (state.clientTab === 'pay' || state.clientTab === 'as') ? state.clientTab : 'tasks';
      state.clientTab = ctab;
      var cb = tabBadges(site);
      /* v38.14 — 입금일정에도 남은 건수를 붙여서, 고객이 지금 무엇을 확인해야 하는지 바로 보이게. */
      var payLeft = 0;
      if (site && site.payments){
        var prs = payRows(site.payments);
        for (var pi = 0; pi < prs.length; pi++){
          var pit = prs[pi].item || {};
          if (pit.date && !pit.paid) payLeft++;
        }
      }
      html += '<div class="tabrow"><div class="ctabs" role="tablist" aria-label="고객 화면 전환">'
        + '<button type="button" class="ctab' + (ctab === 'tasks' ? ' on' : '') + '" role="tab" aria-selected="' + (ctab === 'tasks' ? 'true' : 'false') + '" data-act="ctab" data-ctab="tasks"><span class="ctl">공정표</span></button>'
        + '<button type="button" class="ctab' + (ctab === 'pay' ? ' on' : '') + '" role="tab" aria-selected="' + (ctab === 'pay' ? 'true' : 'false') + '" data-act="ctab" data-ctab="pay"><span class="ctl">입금일정</span>'
        +   (payLeft ? '<span class="cn">' + payLeft + '</span>' : '') + '</button>'
        + '<button type="button" class="ctab' + (ctab === 'as' ? ' on' : '') + '" role="tab" aria-selected="' + (ctab === 'as' ? 'true' : 'false') + '" data-act="ctab" data-ctab="as"><span class="ctl">AS접수</span>'
        +   (cb.asOpen ? '<span class="cn">' + cb.asOpen + '</span>' : '') + '</button>'
        + '</div></div>';
    }
    el.hidden = false;
    el.innerHTML = html;
    renderMenuFab();
    syncTabDockTop();
  }

  /* 위 고정 헤더(.topbar) 높이만큼 아래에 붙인다 — 겹치지 않게. (데스크톱은 헤더가 숨어 0) */
  function syncTabDockTop(){
    try {
      var tb = document.querySelector('.topbar');
      var h = (tb && tb.offsetHeight) ? tb.offsetHeight : 0;
      document.documentElement.style.setProperty('--topbar-h', h + 'px');
    } catch(e){}
  }

  function renderSync(){
    var el = document.getElementById('syncbar');
    if (!el) return;
    el.hidden = false;
    if (!state.loaded && state.failed){
      el.className = 'syncbar err';
      el.innerHTML = '<span class="dot"></span><span>' + esc(state.failMessage || '불러오지 못했어요') + '</span><span class="grow"></span><button type="button" data-act="refresh">다시 시도</button>';
      return;
    }
    if (!state.loaded){
      el.className = 'syncbar';
      el.innerHTML = '<span class="spin"></span><span>불러오는 중…</span>';
      return;
    }
    el.className = 'syncbar';
    var clock = fmtClock(state.updatedAt);
    if (state.saving > 0){
      el.innerHTML = '<span class="spin"></span><span>저장 중…</span>';
      return;
    }
    /* v38.6 — 관리자 화면은 헤더에 `편집 중`·생김표 아이콘이 있어 갱신 줄을 또 두지 않는다.
       꼭 필요한 오류·저장 중만 보이고, 평소에는 숨겨 공정 리스트를 바로 보여 준다. */
    if (state.canEdit && !PARTNER_MODE && !CLIENT_MODE){
      el.hidden = true;
      return;
    }
    el.innerHTML = '<span class="dot"></span><span>' + (PARTNER_MODE ? '시공자용 · 현장 화면' : (state.canEdit ? '실시간 공유' : '실시간 공유 · 보기 전용'))
      + (clock ? ' · ' + clock + ' 갱신' : '')
      + '</span><span class="grow"></span><button type="button" data-act="refresh">새로고침</button>';
  }

  /* 현장 필터 — 공정이 하나 이상 있고 전부 완료면 '완료', 그 외는 '진행 중'. */
  function siteIsDone(s){
    var list = loadTasks(s && s.id);
    if (!list.length) return false;
    for (var i = 0; i < list.length; i++) if (list[i].done !== true) return false;
    return true;
  }

  function siteFilterCounts(){
    var out = { all: state.sites.length, active: 0, done: 0 };
    for (var i = 0; i < state.sites.length; i++){
      if (siteIsDone(state.sites[i])) out.done++;
      else out.active++;
    }
    return out;
  }

  function visibleSites(){
    if (state.siteFilter === 'all') return state.sites;
    var want = state.siteFilter === 'done';
    return state.sites.filter(function(s){ return siteIsDone(s) === want; });
  }

  function renderSiteFilter(){
    var boxes = [document.getElementById('sitefilter'), document.getElementById('sitefilterSide')];
    var show = !PARTNER_MODE && !CLIENT_MODE && state.canEdit && state.tab !== 'agenda' && state.sites.length > 0;
    var counts = siteFilterCounts();
    var defs = [
      { key: 'all', label: '전체', n: counts.all },
      { key: 'active', label: '진행 중', n: counts.active },
      { key: 'done', label: '완료', n: counts.done }
    ];
    var html = defs.map(function(d){
      var on = state.siteFilter === d.key;
      return '<button type="button" class="sfbtn' + (on ? ' on' : '') + '" data-act="site-filter" data-filter="' + d.key + '"'
        + ' aria-pressed="' + (on ? 'true' : 'false') + '">' + d.label + '<b>' + d.n + '</b></button>';
    }).join('');
    /* 직접 끌어서 바꿔 둔 순서가 있으면, 마감 임박순 자동 정렬로 되돌리는 버튼을 작게 둔다. */
    if (state.orderManual) html += '<button type="button" class="sfbtn sortbtn" data-act="sort-deadline"'
      + ' title="마감이 임박한 현장부터 다시 정렬합니다">마감순 정렬</button>';
    for (var i = 0; i < boxes.length; i++){
      if (!boxes[i]) continue;
      boxes[i].hidden = !show;
      boxes[i].innerHTML = show ? html : '';
    }
  }

  function renderSidebar(){
    var el = document.getElementById('siteList');
    if (!el) return;
    if (PARTNER_MODE){ el.innerHTML = ''; return; }
    if (!state.sites.length){
      el.innerHTML = '<p class="side-empty">' + (state.canEdit ? '아직 등록된 현장이 없어요' : '등록된 현장이 없어요') + '</p>';
      return;
    }
    var shown = visibleSites();
    if (!shown.length){
      el.innerHTML = '<p class="side-empty">조건에 맞는 현장이 없어요</p>';
      return;
    }
    el.innerHTML = shown.map(function(s){
      var st = stats(s, loadTasks(s.id));
      var active = s.id === state.currentId ? ' active' : '';
      var sub = (s.pyeong ? esc(s.pyeong) + ' · ' : '') + esc(periodShort(s));
      var lockMark = '';
      return '<button type="button" class="site-item' + active + '" data-act="open-site" data-id="' + esc(s.id) + '"'
        + ' title="끌어서 순서를 바꿀 수 있어요">'
        + '<span class="si-top"><span class="si-name">' + lockMark + esc(s.name) + '</span><span class="si-dd">' + st.dd.value + '</span></span>'
        + '<span class="si-sub">' + sub + '</span>'
        + (s.locked
            ? '<span class="si-foot">열람 비밀번호 필요</span>'
            : '<span class="si-bar"><i style="width:' + st.pct + '%"></i></span><span class="si-foot">완료 ' + st.done + '/' + st.total + ' · ' + st.pct + '%</span>')
        + '</button>';
    }).join('');
  }

  /* 현장 바 — 칩 목록 + `새 현장` 버튼. 순서는 칩을 길게 눌러 끌어서 바꾼다. */
  function renderSitebarActs(){
    var acts = document.getElementById('sitebarActs');
    if (!acts) return;
    if (PARTNER_MODE || !state.sites.length || !state.canEdit){ acts.innerHTML = ''; return; }
    /* v38.9 — 새 현장은 하단 바 `현장등록`에서만. 칩 줄에서는 뺐다. */
    acts.innerHTML = '';
  }

  function renderChips(){
    var el = document.getElementById('chips');
    var wrap = document.getElementById('chipsWrap');
    if (!el || !wrap) return;
    if (PARTNER_MODE || CLIENT_MODE || state.canEdit){ el.innerHTML = ''; wrap.hidden = true; return; }
    renderSitebarActs();
    renderSiteFilter();
    if (!state.sites.length){
      el.innerHTML = '';
      el.className = 'chips';
      wrap.hidden = true;
      return;
    }
    wrap.hidden = false;
    el.className = 'chips';
    var shown = visibleSites();
    if (!shown.length){
      el.innerHTML = '<span class="chips-empty">조건에 맞는 현장이 없어요</span>';
      return;
    }
    el.innerHTML = shown.map(function(s){
      var st = stats(s, loadTasks(s.id));
      var on = s.id === state.currentId ? ' on' : '';
      var lockMark = '';
      return '<button type="button" class="site-chip' + on + '" data-act="open-site" data-id="' + esc(s.id) + '"'
        + ' title="길게 눌러 끌면 순서를 바꿀 수 있어요">'
        + '<span class="nm">' + lockMark + esc(s.name) + '</span><b>' + (s.locked ? '잠금' : (st.pct + '%')) + '</b></button>';
    }).join('');
  }

  /* ================= 현장 순서 =================
     ① 기본은 마감 임박순 자동 정렬 — 진행 중 현장이 마감 가까운 순으로 앞, 완료 현장은 뒤.
     ② 손으로 끌어서 바꾸면 그 순서를 유지(manual)하고 서버에 저장한다.
        서버에 저장된 순서는 고객·시공자 화면의 순서이기도 하다. */
  var ORDER_MANUAL_KEY = 'hhauz:order-manual';
  var ORDER_PRESS_MS = 350;
  var orderPress = null;
  var orderDrag = null;

  function readOrderManual(){
    try { return localStorage.getItem(ORDER_MANUAL_KEY) === '1'; } catch(e){ return false; }
  }
  function setOrderManual(on){
    state.orderManual = !!on;
    try {
      if (on) localStorage.setItem(ORDER_MANUAL_KEY, '1');
      else localStorage.removeItem(ORDER_MANUAL_KEY);
    } catch(e){}
  }

  /* 현장의 공사 마감일 = 공정 중 가장 늦은 끝일(없으면 현장 종료일). */
  function siteDeadline(s){
    var list = loadTasks(s && s.id), best = '';
    for (var i = 0; i < list.length; i++){
      var t = list[i] || {};
      var e = t.end || t.start || '';
      if (!e) continue;
      if (!best || e > best) best = e;
    }
    if (!best) best = (s && s.end) || '';
    return best;
  }

  function sortedSitesByDeadline(){
    var rows = state.sites.map(function(s, i){
      return { s: s, i: i, done: siteIsDone(s), dl: siteDeadline(s) };
    });
    rows.sort(function(a, b){
      if (a.done !== b.done) return a.done ? 1 : -1;      /* 완료 현장은 뒤로 */
      if (!!a.dl !== !!b.dl) return a.dl ? -1 : 1;        /* 마감일 없는 현장은 그룹 뒤로 */
      if (a.dl && b.dl && a.dl !== b.dl) return a.dl < b.dl ? -1 : 1;
      return a.i - b.i;                                   /* 같으면 원래 순서 유지 */
    });
    return rows.map(function(r){ return r.s; });
  }

  /* 직접 바꾼 순서가 없을 때만 화면 순서를 마감 임박순으로 맞춘다. */
  function ensureSiteOrder(){
    if (state.orderManual || orderDrag) return;
    var next = sortedSitesByDeadline(), changed = false;
    for (var i = 0; i < next.length; i++){
      if (next[i] !== state.sites[i]){ changed = true; break; }
    }
    if (changed) state.sites = next;
  }

  function applyDeadlineOrder(save){
    setOrderManual(false);
    state.sites = sortedSitesByDeadline();
    renderChips();
    renderSidebar();
    renderView();
    if (save) saveSiteOrder();
  }

  function orderChip(target){
    if (!target || !target.closest) return null;
    /* v39.80 — 현장 칩·목록에 더해 마감재 공간 카드와 홈 메뉴 타일도 같은 방식으로 끌어서 바꾼다.
       v40.19 — `작업 추가하기` 팝업의 한 줄 목록도 같은 끌기를 쓴다.
       v40.48 — 홈 카테고리 헤더(편집 버튼 제외)도 꾹 누르면 카테고리째 끌어 순서를 바꾼다. */
    if (target.closest('.hm2-cedit') || target.closest('.pcd-hcedit')) return null;
    var catH = target.closest('.hm2-cat-h');
    if (catH) return catH.closest('.hm2-cat');
    return target.closest('.site-chip') || target.closest('.site-item')
      || target.closest('.fx-grid9 > .fx-spc') || target.closest('.fx-spc')
      || target.closest('.hm2-tiles > .hm2-tile') || target.closest('.hm2-tile')
      || target.closest('.qk-row[data-qk]');
  }

  /* 어느 목록을 끌고 있는지 — site(현장) · space(마감재 공간) · tile(홈 메뉴 타일) · qk(작업 추가하기) */
  function orderContainerKind(c){
    if (!c || !c.classList) return '';
    if (c.classList.contains('fx-grid9')) return 'space';
    if (c.classList.contains('hm2-tiles')) return 'tile';
    if (c.classList.contains('hm2-cats')) return 'hmcat';
    if (c.classList.contains('qk-list')) return 'qk';
    return 'site';
  }
  function orderKeyOf(el){
    if (!el || !el.getAttribute) return '';
    return el.getAttribute('data-id') || el.getAttribute('data-space') || el.getAttribute('data-tile')
      || el.getAttribute('data-cat-id') || el.getAttribute('data-qk') || '';
  }
  function orderKeysOf(container){
    var out = [], nodes = container && container.children ? container.children : [];
    for (var i = 0; i < nodes.length; i++){
      var k = orderKeyOf(nodes[i]);
      if (k && out.indexOf(k) < 0) out.push(k);
    }
    return out;
  }

  function orderIdsOf(container){
    var out = [], nodes = container ? container.querySelectorAll('[data-id]') : [];
    for (var i = 0; i < nodes.length; i++){
      var id = nodes[i].getAttribute('data-id');
      if (id) out.push(id);
    }
    return out;
  }

  function orderPressCancel(){
    if (orderPress && orderPress.timer) clearTimeout(orderPress.timer);
    orderPress = null;
  }

  /* v39.83 — 끌어서 옮기기: 손가락을 따라 떠 있는 카드(고스트) + 이웃 카드가 미끄러져 자리를 비켜 주는 FLIP 이동. */
  function orderGhostCreate(el, r){
    try {
      var g = el.cloneNode(true);
      g.removeAttribute('id');
      var acts = g.querySelectorAll ? g.querySelectorAll('[data-act]') : [];
      for (var i = 0; i < acts.length; i++) acts[i].removeAttribute('data-act');
      g.className = String(el.className || '').replace(/\b(drag-on|drop-on)\b/g, '').trim() + ' order-ghost';
      g.style.left = r.left + 'px';
      g.style.top = r.top + 'px';
      g.style.width = r.width + 'px';
      g.style.height = r.height + 'px';
      /* 화면 스타일과 별개로 떠 있는 느낌은 인라인으로도 보장한다. */
      g.style.position = 'fixed';
      g.style.zIndex = '9000';
      g.style.pointerEvents = 'none';
      g.style.margin = '0';
      g.style.borderRadius = '14px';
      g.style.overflow = 'hidden';
      g.style.background = '#FCFCFC';
      g.style.boxShadow = '0 20px 44px rgba(24,23,22,.30), 0 3px 8px rgba(24,23,22,.16)';
      g.style.willChange = 'transform';
      g.setAttribute('aria-hidden', 'true');
      document.body.appendChild(g);
      return g;
    } catch(e){ return null; }
  }
  function orderGhostMove(x, y){
    var d = orderDrag;
    if (!d || !d.ghost) return;
    var dx = x - d.px, dy = y - d.py;
    d.ghost.style.transform = 'translate3d(' + dx.toFixed(1) + 'px,' + dy.toFixed(1) + 'px,0) scale(1.045)';
  }
  /* v40.05 — 끝낼 때 부르는 쪽이 orderDrag 를 먼저 비우므로 그 드래그를 직접 받는다.
     예전엔 비워진 orderDrag 를 읽어 떠 있는 카드(고스트)가 화면에 그대로 남았다. */
  function orderGhostDone(drag){
    var d = drag || orderDrag;
    var g = d && d.ghost;
    if (!g) return;
    var el = d.el, r0 = d.rect0;
    var r = el && el.getBoundingClientRect ? el.getBoundingClientRect() : null;
    try {
      var ox = r && r0 ? (r.left - r0.left) : 0, oy = r && r0 ? (r.top - r0.top) : 0;
      g.style.transition = 'transform .19s cubic-bezier(.22,1,.36,1), opacity .19s ease';
      g.style.transform = 'translate3d(' + ox + 'px,' + oy + 'px,0) scale(1)';
      g.style.opacity = '0';
    } catch(e){}
    setTimeout(function(){ if (g && g.parentNode) g.parentNode.removeChild(g); }, 210);
    d.ghost = null;
  }
  /* 카드가 자리를 바꿀 때 이웃이 미끄러지듯 이동한다(측정 → 바꾸기 → 역변환 → 트랜지션). */
  function orderFlip(container, mutate){
    var kids = [], i;
    for (i = 0; i < container.children.length; i++) if (container.children[i].nodeType === 1) kids.push(container.children[i]);
    for (i = 0; i < kids.length; i++){ kids[i].style.transition = 'none'; kids[i].style.transform = ''; }
    var before = [];
    for (i = 0; i < kids.length; i++) before.push(kids[i].getBoundingClientRect());
    mutate();
    for (i = 0; i < kids.length; i++){
      var k = kids[i], a = k.getBoundingClientRect(), b = before[i];
      var dx = b.left - a.left, dy = b.top - a.top;
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) continue;
      k.style.transform = 'translate3d(' + dx.toFixed(1) + 'px,' + dy.toFixed(1) + 'px,0)';
      (function(el){
        requestAnimationFrame(function(){
          el.style.transition = 'transform .22s cubic-bezier(.22,1,.36,1)';
          el.style.transform = '';
          setTimeout(function(){ el.style.transition = ''; el.style.transform = ''; }, 250);
        });
      })(k);
    }
  }
  function orderDragStart(){
    if (!orderPress) return;
    var p = orderPress;
    orderPress = null;
    var box = p.el.parentNode;
    var r = p.el.getBoundingClientRect ? p.el.getBoundingClientRect() : null;
    orderDrag = { el: p.el, container: box, container0: box, before: orderKeysOf(box), moved: false, touch: p.type === 'touch',
      px: p.x, py: p.y, rect0: r, ghost: null, dropGrid: null };
    if (r) orderDrag.ghost = orderGhostCreate(p.el, r);
    p.el.classList.add('drag-on');
    /* 자리를 비운 카드는 흐린 점선 윤곽만 남긴다(인라인으로도 보장). */
    p.el.style.opacity = '.22';
    p.el.style.transform = 'none';
    p.el.style.boxShadow = 'none';
    p.el.style.outline = '1.5px dashed #252422';
    p.el.style.outlineOffset = '-2px';
    if (orderDrag.container) orderDrag.container.classList.add('dragging');
    document.body.classList.add('order-dragging');
    try { if (navigator.vibrate) navigator.vibrate(15); } catch(e){}
  }

  function orderDragFinish(){
    var d = orderDrag;
    orderDrag = null;
    if (!d) return false;
    var kind = orderContainerKind(d.container);
    d.el.classList.remove('drag-on');
    d.el.style.transition = 'none';
    d.el.style.transform = '';
    d.el.style.opacity = '';
    d.el.style.boxShadow = '';
    d.el.style.outline = '';
    d.el.style.outlineOffset = '';
    orderGhostDone(d);
    if (d.container) d.container.classList.remove('dragging');
    document.body.classList.remove('order-dragging');
    var keys = orderKeysOf(d.container);
    var same = keys.length === d.before.length;
    for (var i = 0; same && i < keys.length; i++) if (keys[i] !== d.before[i]) same = false;
    if (d.dropGrid) d.dropGrid.classList.remove('drop-on');
    var movedOut = !!(d.container0 && d.container !== d.container0);
    if (!d.moved || (same && !movedOut)){ if (kind === 'site'){ renderChips(); renderSidebar(); } return false; }

    if (kind === 'space'){
      if (typeof fxReorderSpaces === 'function') fxReorderSpaces(keys);
      return true;
    }
    /* v40.48 — 홈 타일(다른 카테고리로 옮긴 것 포함)과 카테고리 순서는 홈 개인화 설정에 저장한다. */
    if (kind === 'tile' || kind === 'hmcat'){
      if (typeof homeLayoutSaveDOM === 'function') homeLayoutSaveDOM();
      return true;
    }
    if (kind === 'qk'){
      /* v40.19 — `작업 추가하기` 팝업 순서: 이 기기에 저장하고 목록을 다시 그린다. */
      if (typeof saveQuickOrder === 'function') saveQuickOrder(keys);
      if (typeof renderAllSheet === 'function') renderAllSheet();
      if (typeof toast === 'function') toast('순서를 저장했어요');
      return true;
    }

    applyOrder(keys);
    setOrderManual(true);
    renderChips();
    renderSidebar();
    renderView();
    saveSiteOrder();
    toast('현장 순서를 저장했어요');
    return true;
  }

  function orderDragCancel(){
    var d = orderDrag;
    orderDrag = null;
    if (!d) return;
    d.el.classList.remove('drag-on');
    d.el.style.transition = 'none';
    d.el.style.transform = '';
    d.el.style.opacity = '';
    d.el.style.boxShadow = '';
    d.el.style.outline = '';
    d.el.style.outlineOffset = '';
    orderGhostDone(d);
    if (d.container) d.container.classList.remove('dragging');
    if (d.dropGrid) d.dropGrid.classList.remove('drop-on');
    document.body.classList.remove('order-dragging');
    var kind = orderContainerKind(d.container);
    if (kind === 'qk'){ if (typeof renderAllSheet === 'function') renderAllSheet(); return; }
    if (kind !== 'site'){ render(); return; }
    applyOrder(d.before);
    renderChips();
    renderSidebar();
  }

  function suppressOrderClick(){
    var remove = function(){ document.removeEventListener('click', kill, true); };
    var kill = function(ev){ ev.preventDefault(); ev.stopPropagation(); remove(); };
    document.addEventListener('click', kill, true);
    setTimeout(remove, 180);
  }

  function orderDown(e){
    if (!state.canEdit || PARTNER_MODE || CLIENT_MODE) return;
    if (e.button != null && e.button !== 0) return;
    /* 손가락은 touch 이벤트로 처리한다(pointercancel 에 끊기지 않게). */
    if (e.pointerType === 'touch') return;
    if (e.target && e.target.closest && e.target.closest('.fx-spc-cam')) return;
    var el = orderChip(e.target);
    if (!el || !el.parentNode) return;
    /* v39.87 — 현장 칩은 data-id, 마감재 공간 카드는 data-space, 홈 타일은 data-tile 을 쓴다.
       예전에는 여기서 data-id 만 확인해 마우스로 공간 카드·홈 타일을 끌면 시작조차 하지 못했다(터치는 정상). */
    var id = orderKeyOf(el);
    if (!id) return;
    orderPressCancel();
    orderPress = { el: el, x: e.clientX, y: e.clientY, type: 'mouse', timer: null };
    /* 현장 칩은 데스크톱 마우스로 바로 끌 수 있게 두고,
       v39.80 — 마감재 공간 카드·홈 메뉴 타일은 마우스도 350ms 꾹 누른 뒤에 들린다. */
    if (orderContainerKind(el.parentNode) !== 'site'){
      orderPress.timer = setTimeout(orderDragStart, ORDER_PRESS_MS);
    }
  }

  function orderDragMoveTo(x, y, target){
    if (!orderDrag) return;
    orderDrag.moved = true;
    orderGhostMove(x, y);
    /* 손가락 touchmove 의 target 은 처음 누른 요소라, 그 자리에서 화면 아래 요소를 직접 찾는다. */
    /* v40.05 — 손가락으로 끌 때 target 은 처음 누른 '타일 안 아이콘·글자'로 남는다.
       예전엔 target 이 카드 자신일 때만 화면 아래 요소를 찾아서, 홈 타일(아이콘·글자를 누름)은
       계속 '자기 자신 위'로 판단돼 자리가 바뀌지 않았다. 카드 안쪽이어도 손가락 아래를 다시 찾는다. */
    if ((!target || target === orderDrag.el || (orderDrag.el.contains && orderDrag.el.contains(target))) && document.elementFromPoint){
      target = document.elementFromPoint(x, y) || target;
    }
    /* v40.48 — 홈 타일을 다른 카테고리의 그릇 위로 끌면 그 카테고리로 옮긴다. */
    var curKind = orderContainerKind(orderDrag.container);
    if (curKind === 'tile'){
      var under = (document.elementFromPoint ? document.elementFromPoint(x, y) : null) || target;
      var grid = under && under.closest ? under.closest('.hm2-tiles') : null;
      if (grid && grid !== orderDrag.container){
        var underTile = under.closest('.hm2-tile');
        if (orderDrag.dropGrid && orderDrag.dropGrid !== grid) orderDrag.dropGrid.classList.remove('drop-on');
        orderDrag.dropGrid = grid;
        grid.classList.add('drop-on');
        orderDrag.container.classList.remove('dragging');
        if (underTile && underTile !== orderDrag.el && underTile.parentNode === grid){
          var tr = underTile.getBoundingClientRect();
          var before2 = x < tr.left + tr.width / 2;
          grid.insertBefore(orderDrag.el, before2 ? underTile : (underTile.nextSibling || null));
        } else {
          grid.appendChild(orderDrag.el);
        }
        orderDrag.container = grid;
        grid.classList.add('dragging');
        return;
      }
      if (grid === orderDrag.container && orderDrag.dropGrid && orderDrag.dropGrid !== grid){
        orderDrag.dropGrid.classList.remove('drop-on');
        orderDrag.dropGrid = null;
      }
    }
    var hit = orderChip(target);
    if (hit && hit !== orderDrag.el && hit.parentNode === orderDrag.container){
      var rect = hit.getBoundingClientRect ? hit.getBoundingClientRect() : null;
      var horizontal = orderDrag.container.id === 'chips';
      var sized = !!(rect && (rect.width || rect.height));
      /* v40.05 — 바둑판(홈 타일 · 마감재 공간)에서 같은 줄 안이면 좌우로 앞뒤를 정한다. */
      var er = orderDrag.el.getBoundingClientRect ? orderDrag.el.getBoundingClientRect() : null;
      var sameRow = !!(sized && er && er.height && Math.abs(rect.top - er.top) < rect.height / 2);
      var past = !sized || ((horizontal || sameRow) ? x > rect.left + rect.width / 2 : y > rect.top + rect.height / 2);
      var beforeNode = past ? hit.nextSibling : hit;
      if (beforeNode !== orderDrag.el){
        orderFlip(orderDrag.container, function(){
          orderDrag.container.insertBefore(orderDrag.el, past ? hit.nextSibling : hit);
        });
      }
    }
    var box = orderDrag.container;
    if (box && box.id === 'chips'){
      var b = box.getBoundingClientRect ? box.getBoundingClientRect() : null;
      if (b && b.width){
        if (x < b.left + 34) box.scrollLeft -= 10;
        else if (x > b.right - 34) box.scrollLeft += 10;
      }
    }
  }

  function orderMove(e){
    if (!orderPress && !orderDrag) return;
    if (!orderDrag){
      if (!orderPress || orderPress.type !== 'mouse') return;
      var dx = Math.abs(e.clientX - orderPress.x), dy = Math.abs(e.clientY - orderPress.y);
      if (orderPress.timer){
        /* 꾹 누르기 전에 손이 움직이면 그냥 넘긴다(스크롤·짧은 탭). */
        if (dx + dy > 8) orderPressCancel();
        return;
      }
      if (dx + dy < 5) return;
      orderDragStart();
    }
    orderDragMoveTo(e.clientX, e.clientY, e.target);
  }

  /* 손가락 롱프레스 — touchstart/touchmove/touchend 로 직접 처리해
     브라우저가 스크롤로 판단해 pointercancel 을 보내도 끊기지 않는다. */
  function orderTouchStart(e){
    if (!state.canEdit || PARTNER_MODE || CLIENT_MODE) return;
    var t = e.touches && e.touches[0];
    if (!t) return;
    if (e.target && e.target.closest && e.target.closest('.fx-spc-cam')) return;
    var el = orderChip(e.target);
    if (!el || !el.parentNode) return;
    var id = orderKeyOf(el);
    if (!id) return;
    orderPressCancel();
    orderPress = { el: el, x: t.clientX, y: t.clientY, type: 'touch', timer: null };
    orderPress.timer = setTimeout(orderDragStart, ORDER_PRESS_MS);
  }

  function orderTouchMove(e){
    if (!orderPress && !orderDrag) return;
    var t = e.touches && e.touches[0];
    if (!t) return;
    if (orderPress && !orderDrag){
      if (Math.abs(t.clientX - orderPress.x) > 12 || Math.abs(t.clientY - orderPress.y) > 12) orderPressCancel();
      return;
    }
    if (orderDrag){
      if (e.cancelable) e.preventDefault();
      orderDragMoveTo(t.clientX, t.clientY, e.target);
    }
  }

  function orderTouchEnd(){
    if (orderDrag){
      var kd = orderContainerKind(orderDrag.container);
      orderDragFinish();
      if (kd !== 'site') suppressOrderClick();
      return;
    }
    orderPressCancel();
  }

  function orderUp(){
    if ((orderPress && orderPress.type === 'touch') || (orderDrag && orderDrag.touch)) return;
    if (orderDrag){
      var ku = orderContainerKind(orderDrag.container);
      orderDragFinish();
      if (ku !== 'site') suppressOrderClick();
      return;
    }
    orderPressCancel();
  }

  function orderCancel(){
    if ((orderPress && orderPress.type === 'touch') || (orderDrag && orderDrag.touch)) return;
    if (orderDrag) orderDragCancel();
    else orderPressCancel();
  }

  function applyOrder(ids){
    var byId = {};
    for (var k = 0; k < state.sites.length; k++) byId[state.sites[k].id] = state.sites[k];
    var next = [], used = {};
    for (var a = 0; a < ids.length; a++){
      var s = byId[ids[a]];
      if (s && !used[s.id]){ used[s.id] = true; next.push(s); }
    }
    for (var b = 0; b < state.sites.length; b++) if (!used[state.sites[b].id]) next.push(state.sites[b]);
    state.sites = next;
  }

  async function saveSiteOrder(){
    if (!state.canEdit || state.orderBusy){ state.orderDirty = true; return; }
    state.orderBusy = true;
    state.orderDirty = false;
    var ids = state.sites.map(function(s){ return s.id; });
    try {
      var body = await apiPost(withToken({ action: 'reorder-sites', siteIds: ids }));
      var newer = state.orderDirty;
      applyServerState(body);
      if (newer) applyOrder(ids);
    } catch(err){
      toast(err && err.message ? err.message : '현장 순서를 저장하지 못했어요');
    }
    state.orderBusy = false;
    renderChips();
    renderSidebar();
    if (state.orderDirty){ saveSiteOrder(); }
  }

  function trackHTML(site, t){
    if (!site.start || !site.end || !t.start || !t.end) return '';
    var span = daysBetween(toDate(site.start), toDate(site.end)) + 1;
    if (span <= 0) return '';
    var s0 = Math.max(0, daysBetween(toDate(site.start), toDate(t.start)));
    var len = Math.max(1, daysBetween(toDate(t.start), toDate(t.end)) + 1);
    var left = clamp(s0 / span * 100, 0, 100);
    var width = clamp(len / span * 100, 2, Math.max(2, 100 - left));
    return '<div class="track"><i class="seg-fill" style="left:' + left.toFixed(2) + '%;width:' + width.toFixed(2) + '%"></i></div>';
  }

  function checkHTML(t){
    var label = esc(t.name) + ' 완료 표시';
    if (state.canEdit){
      return '<button type="button" class="check" data-act="toggle" data-id="' + esc(t.id) + '" aria-pressed="' + (t.done ? 'true' : 'false') + '" aria-label="' + label + '">' + ICON_CHECK + '</button>';
    }
    return '<span class="check view" aria-hidden="true">' + ICON_CHECK + '</span>';
  }

  /* v37.5 — 모바일 공정 보기: 2열(기본) / 1열. 이 기기에 기억한다. */
  var TASK_COLS_KEY = 'hhauz:task-cols';
  function taskCols(){
    /* v38.14 — 고객 화면은 언제나 한 줄. 두 칸이면 이름·메모가 잘려 읽기 어려웠다. */
    if (!state.canEdit && !PARTNER_MODE) return '1';
    var v = state.taskCols;
    if (v !== '1' && v !== '2'){
      /* v38.6 — 기본은 한 줄(보기). 이름·담당자·사진이 잘리지 않게. 간편보기는 토글로. */
      var adminDef = !!state.canEdit && !PARTNER_MODE && !CLIENT_MODE;
      try {
        var stored = localStorage.getItem(TASK_COLS_KEY);
        v = stored === '1' ? '1' : (stored === '2' ? '2' : (adminDef ? '1' : '2'));
      } catch(e){ v = adminDef ? '1' : '2'; }
      state.taskCols = v;
    }
    return v;
  }
  function taskColsClass(){
    return taskCols() === '1' ? 'cols1' : 'cols2';
  }
  function setTaskCols(v){
    state.taskCols = v === '1' ? '1' : '2';
    try { localStorage.setItem(TASK_COLS_KEY, state.taskCols); } catch(e){}
    render();
  }
  function colsBarHTML(){
    var c = taskCols();
    /* v37.7 — 2열(카드 요약)=간편보기, 1열(사진 썸네일)=보기 / v37.9 — `기본보기`→`보기`.
       v38.2 — 버튼 순서를 `보기` · `간편보기`로(기본값은 그대로 간편보기=2열). */
    return '<div class="colbar" role="group" aria-label="공정 보기 방식">'
      + '<button type="button" class="cbt' + (c === '1' ? ' on' : '') + '" data-act="task-cols" data-cols="1" aria-pressed="' + (c === '1' ? 'true' : 'false') + '">보기</button>'
      + '<button type="button" class="cbt' + (c === '2' ? ' on' : '') + '" data-act="task-cols" data-cols="2" aria-pressed="' + (c === '2' ? 'true' : 'false') + '">간편보기</button>'
      + '</div>';
  }

  function taskHTML(site, t, order, total){
    if (state.canEdit && state.editingTask === t.id) return editorHTML(t, order, total);

    var stt = taskStatus(t);
    var pcount = Array.isArray(t.photos) ? t.photos.length : 0;
    /* v38.14 — 고객 화면은 체크 자리에 '상태 표시'를 둔다(완료 체크 · 진행 중 속이 찬 점 · 예정 빈 점 · 지연 !). */
    var viewer = !state.canEdit && !PARTNER_MODE;
    var meta = '<b class="tm-a">' + fmtShort(t.start) + '</b><i class="tm-arrow">→</i><b class="tm-b">' + fmtShort(t.end) + '</b>'
      + '<i class="tm-dur">' + durDays(t.start, t.end) + '일</i>';
    if (stt.key === 'late' && t.end){
      var lateDays = daysBetween(toDate(t.end), toDate(todayStr()));
      if (lateDays > 0) meta += '<i class="tm-late">' + lateDays + '일 지남</i>';
    }
    if (t.memo) { /* 메모는 아래 줄에 그대로 */ }
    if (t.assignee) meta += '<i class="tm-as">' + esc(t.assignee) + '</i>';

    /* v38.6 — 관리자 공정 카드: 순번 · 공정명 · 상태 · 날짜 · 담당자 · 사진만 단정하게.
       관리 버튼 다섯 개는 카드 우측 `⋮` 하나로 모아 바텀 시트에서 큰 터치 영역으로 연다.
       한 번에 쓰는 것은 그대로 원탭 — 왼쪽 동그라미 완료, 사진 썸네일, 담당자 전화. */
    if (state.canEdit && !PARTNER_MODE){
      var admWorker = '';
      if (t.workerName || t.workerTitle || t.workerPhone){
        var wname = [t.workerName, t.workerTitle].filter(Boolean).join(' ');
        if (t.workerPhone){
          admWorker = '<a class="task-worker call" href="' + esc(telHref(t.workerPhone)) + '" aria-label="' + esc(wname || '담당') + ' 전화 걸기">'
            + (wname ? '<b>' + esc(wname) + '</b>' : '')
            + '<span>' + esc(telDisplay(t.workerPhone)) + '</span>'
            + '<i aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z"/></svg></i></a>';
        } else {
          admWorker = '<button type="button" class="task-worker" data-act="edit" data-id="' + esc(t.id) + '" aria-label="공정수정 열기"><b>' + esc(wname) + '</b></button>';
        }
      }
      var admSupplier = '';
      if (t.supplierName || t.supplierTitle || t.supplierPhone){
        var sname = [t.supplierName, t.supplierTitle].filter(Boolean).join(' ');
        if (t.supplierPhone){
          admSupplier = '<a class="task-worker call supplier" href="' + esc(telHref(t.supplierPhone)) + '" aria-label="' + esc(sname || '자재납품') + ' 전화 걸기">'
            + '<em class="sup-tag">자재</em>'
            + (sname ? '<b>' + esc(sname) + '</b>' : '')
            + '<span>' + esc(telDisplay(t.supplierPhone)) + '</span>'
            + '<i aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z"/></svg></i></a>';
        } else {
          admSupplier = '<button type="button" class="task-worker supplier" data-act="edit" data-id="' + esc(t.id) + '" aria-label="공정수정 열기"><em class="sup-tag">자재</em><b>' + esc(sname) + '</b></button>';
        }
      }
      var admThumbs = '';
      if (pcount){
        admThumbs = '<div class="task-thumbs">' + t.photos.slice(0, 3).map(function(pid, pi){
          return '<button type="button" data-act="photo" data-id="' + esc(t.id) + '" data-index="' + pi + '" aria-label="마감사진 ' + (pi + 1) + ' 크게 보기">'
            + '<img src="' + photoUrl(pid) + '" alt="" loading="lazy" decoding="async"></button>';
        }).join('')
        + '<button type="button" class="thumbs-n" data-act="photos" data-id="' + esc(t.id) + '" aria-label="마감사진 관리">' + pcount + '장</button>'
        + '</div>';
      }
      return '<article class="task ' + (t.done ? 'done' : stt.key) + '" data-id="' + esc(t.id) + '">'
        + checkHTML(t)
        + '<div class="task-body" data-act="edit" data-id="' + esc(t.id) + '">'
        +   '<div class="task-line"><span class="order">' + pad2(order + 1) + '</span><h3>' + esc(t.name) + '</h3><span class="badge ' + stt.key + '">' + stt.label + '</span></div>'
        +   '<p class="task-meta">' + meta + '</p>'
        +   admWorker
        +   admSupplier
        +   (t.memo ? '<p class="task-memo">' + esc(t.memo) + '</p>' : '')
        +   admThumbs
        + '</div>'
        + '<button type="button" class="task-more" data-act="task-menu" data-id="' + esc(t.id) + '" aria-label="공정 관리 메뉴" title="공정 관리">'
        +   '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="12" cy="5" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="12" cy="19" r="1.7"/></svg>'
        + '</button>'
        + '</article>';
    }
    var worker = '';
    if (state.canEdit && (t.workerName || t.workerTitle || t.workerPhone)){
      var wname = [t.workerName, t.workerTitle].filter(Boolean).join(' ');
      worker = '<p class="task-worker">'
        + (wname ? '<b>' + esc(wname) + '</b>' : '')
        + (wname && t.workerPhone ? '<span class="wk-dot">·</span>' : '')
        + (t.workerPhone ? '<a href="' + esc(telHref(t.workerPhone)) + '">' + esc(t.workerPhone) + '</a>' : '')
        + '</p>';
    }

    var pacts = '';
    if (PARTNER_MODE){
      var woFirst = (Array.isArray(t.workOrders) && t.workOrders[0]) ? t.workOrders[0] : null;
      var camBusy = !!state.photoBusy && state.photoTaskId === t.id;
      pacts = '<div class="pacts">'
        + '<button type="button" class="pact primary cam" data-act="partner-photo-add" data-id="' + esc(t.id) + '"'
        +   (camBusy ? ' disabled aria-busy="true"' : '') + '>'
        +   (camBusy ? '올리는 중…' : '마감사진 올리기') + '</button>'
        + (pcount ? '<button type="button" class="pact" data-act="photo" data-id="' + esc(t.id) + '" data-index="0">사진 크게 보기 ' + pcount + '</button>' : '')
        + (woFirst ? '<button type="button" class="pact" data-act="wo-open" data-id="' + esc(t.id) + '" data-file="' + esc(woFirst.id) + '">작업지시서</button>' : '')
        /* 담당자 전화는 화면 맨 위 큰 버튼 하나로 모은다 — 공정마다 같은 링크를 되풀이하지 않는다. */
        + '</div>';
    }

    return '<article class="task ' + (t.done ? 'done' : stt.key) + '" data-id="' + esc(t.id) + '">'
      + (viewer ? '<span class="st-mark ' + stt.key + '" role="img" aria-label="' + stt.label + '">' + ICON_CHECK + '</span>' : checkHTML(t))
      + '<div class="task-body' + (state.canEdit ? '' : ' static') + '"' + (state.canEdit ? ' data-act="edit" data-id="' + esc(t.id) + '"' : '') + '>'
      +   '<div class="task-line"><span class="order">' + pad2(order + 1) + '</span><h3>' + esc(t.name) + '</h3><span class="badge ' + stt.key + '">' + stt.label + '</span></div>'
      +   '<p class="task-meta">' + meta + '</p>'
      +   (pcount && !PARTNER_MODE && !viewer ? '<' + (state.canEdit ? 'button type="button" class="photo-pill" data-act="photos"' : 'button type="button" class="photo-pill" data-act="photo" data-index="0"')
            + ' data-id="' + esc(t.id) + '">마감사진 ' + pcount + '장</button>' : '')
      +   worker
      +   (t.memo ? '<p class="task-memo">' + esc(t.memo) + '</p>' : '')
      +   (viewer && pcount ? '<div class="ph-cap">공정 사진 <b>' + pcount + '장</b>' + (pcount > 1 ? '<em>눌러서 크게 보기</em>' : '') + '</div>' : '')
      +   photosHTML(t)
      +   workOrdersHTML(t)
      +   trackHTML(site, t)
      +   pacts
      + '</div>'
      + (state.canEdit ? '<div class="task-acts">'
        + '<button type="button" class="tq edit" data-act="edit" data-id="' + esc(t.id) + '" aria-label="공정수정" title="공정수정 · 공정명·시작일·종료일">' + ICON_PENCIL + '<span class="tq-full">공정수정</span><span class="tq-short">수정</span></button>'
        + '<button type="button" class="tq photos' + (pcount ? ' has' : '') + '" data-act="photos" data-id="' + esc(t.id) + '" aria-label="마감사진" title="마감사진 · 첨부·삭제"><span class="tq-full">마감사진' + (pcount ? ' (' + pcount + ')' : '') + '</span><span class="tq-short">사진' + (pcount ? ' ' + pcount : '') + '</span></button>'
        + '<button type="button" class="tq add" data-act="task-insert" data-id="' + esc(t.id) + '" aria-label="아래에 공정 추가" title="아래에 공정 추가">＋ <span class="tq-full">아래에 공정 추가</span><span class="tq-short">추가</span></button>'
        + '<button type="button" class="tq del' + (state.quickDel === t.id ? ' on' : '') + '" data-act="task-del" data-id="' + esc(t.id) + '" aria-label="공정 삭제" title="공정 삭제">' + (state.quickDel === t.id ? '정말 삭제?' : '삭제') + '</button>'
        + '</div>' : '')
      + '</article>';
  }

  /* 자주 쓰는 공정 담당자 — 모든 현장의 공정에 입력된 이름·연락처를 모아 빈도순으로.
     따로 설정할 것 없이 기존 입력이 그대로 학습된다(화면에서만 쓰고 저장하지 않는다). */
  function workerDirectory(){
    var map = {}, order = [];
    for (var i = 0; i < state.sites.length; i++){
      var list = loadTasks(state.sites[i].id) || [];
      for (var j = 0; j < list.length; j++){
        var t = list[j] || {};
        var name = String(t.workerName || '').trim();
        var title = String(t.workerTitle || '').trim();
        var phone = String(t.workerPhone || '').trim();
        if (!name && !phone) continue;
        var key = (name || phone).toLowerCase();
        if (isWorkerHidden(key)) continue;
        if (map[key]){
          map[key].count++;
          if (!map[key].phone && phone) map[key].phone = phone;
          if (!map[key].name && name) map[key].name = name;
          if (!map[key].title && title) map[key].title = title;
        } else {
          map[key] = { name: name, title: title, phone: phone, count: 1, order: order.length };
          order.push(key);
        }
      }
    }
    var out = [];
    for (var k = 0; k < order.length; k++) if (map[order[k]]) out.push(map[order[k]]);
    out.sort(function(a, b){
      if (b.count !== a.count) return b.count - a.count;
      return a.order - b.order;
    });
    return out;
  }

  /* 자주 쓰는 담당 — 모든 현장의 입력에서 모은 이름·연락처(빈도순).
     프리셋마다 빨간 ✕ 로 목록에서 뺄 수 있고, 뺀 이름은 서버(`hhauz:workers:hidden`)에 남는다.
     프리셋 자체는 저장된 값이 아니라 입력에서 학습한 목록이라, 지우는 대신 '숨김'만 기록한다. */
  function workerKeyOf(name, phone){
    return String(name || phone || '').replace(/\s+/g, ' ').trim().toLowerCase();
  }
  function readWorkerHiddenCache(){
    try {
      var raw = localStorage.getItem(WORKER_HIDDEN_KEY);
      if (!raw) return [];
      var list = JSON.parse(raw);
      if (!Array.isArray(list)) return [];
      return list.map(function(v){ return String(v || '').replace(/\s+/g, ' ').trim().toLowerCase(); }).filter(Boolean);
    } catch(e){ return []; }
  }
  function workerHiddenList(){
    if (!Array.isArray(state.workerHidden)) state.workerHidden = readWorkerHiddenCache();
    return state.workerHidden;
  }
  function isWorkerHidden(key){
    return workerHiddenList().indexOf(String(key || '').toLowerCase()) >= 0;
  }
  function setWorkerHidden(list){
    var seen = {}, out = [];
    for (var i = 0; i < (list || []).length; i++){
      var k = String(list[i] || '').replace(/\s+/g, ' ').trim().toLowerCase();
      if (!k || seen[k]) continue;
      seen[k] = 1;
      out.push(k);
    }
    state.workerHidden = out;
    try { localStorage.setItem(WORKER_HIDDEN_KEY, JSON.stringify(out)); } catch(e){}
    refreshWorkerQuick();
  }
  async function loadWorkerHidden(){
    if (!state.canEdit || !state.token) return;
    try {
      var res = await fetch('/api/worker-presets', {
        headers: { 'Authorization': 'Bearer ' + state.token },
        cache: 'no-store'
      });
      var body = null;
      try { body = await res.json(); } catch(e){}
      if (res.ok && body && body.ok){
        if (Array.isArray(body.vendors)) saveVendorCache(body.vendors.map(function(v){
          return { name: String((v && v.name) || v || ''), at: (v && v.at) || '' };
        }));
        if (Array.isArray(body.hidden)) setWorkerHidden(body.hidden);
      }
    } catch(e){}
  }
  /* ===== 자주 쓰는 업체 (v37.5) =====
     업체명 입력란에서 바로 고르는 칩. 저장할 때마다 자동으로 쌓이고(중복 제외),
     칩 옆 빨간 ✕ 로 목록에서 뺄 수 있다(서버 `hhauz:workers:vendors` · 숨김은 담당과 같은 목록). */
  function readVendorCache(){
    try {
      var raw = localStorage.getItem(VENDOR_CACHE_KEY);
      if (!raw) return [];
      var list = JSON.parse(raw);
      if (!Array.isArray(list)) return [];
      return list.map(function(v){
        var name = String((v && v.name) || v || '').replace(/\s+/g, ' ').trim();
        return name ? { name: name, at: (v && v.at) || '' } : null;
      }).filter(Boolean);
    } catch(e){ return []; }
  }
  function vendorList(){
    if (!Array.isArray(state.vendors)) state.vendors = readVendorCache();
    return state.vendors;
  }
  function saveVendorCache(list){
    state.vendors = list;
    try { localStorage.setItem(VENDOR_CACHE_KEY, JSON.stringify(list)); } catch(e){}
  }
  function vendorDirectory(){
    var out = [], seen = {};
    var add = function(name){
      var n = String(name || '').replace(/\s+/g, ' ').trim();
      if (!n) return;
      var k = n.toLowerCase();
      if (seen[k] || isWorkerHidden(k)) return;
      seen[k] = 1;
      out.push({ name: n, key: k });
    };
    var stored = vendorList();
    for (var i = 0; i < stored.length; i++){
      var v = stored[i];
      add(v && typeof v === 'object' ? v.name : v);
    }
    var dir = workerDirectory();
    for (var j = 0; j < dir.length; j++) add(dir[j].name);
    return out;
  }
  function vendorChipsHTML(dir){
    return dir.slice(0, 8).map(function(v){
      return '<span class="wk-chipwrap">'
        + '<button type="button" class="wk-chip" data-act="pick-vendor" data-name="' + esc(v.name) + '"'
        +   ' title="' + esc(v.name) + '">' + esc(v.name) + '</button>'
        + '<button type="button" class="wk-chip-del" data-act="vendor-forget" data-key="' + esc(v.key) + '"'
        +   ' aria-label="' + esc(v.name) + ' 자주 쓰는 업체에서 삭제" title="자주 쓰는 업체에서 삭제">✕</button>'
        + '</span>';
    }).join('');
  }
  function vendorQuickHTML(){
    var dir = vendorDirectory();
    if (!dir.length) return '';
    return '<div class="wk-quick wk-vendor"><span class="wk-quick-t">자주 쓰는 업체</span>' + vendorChipsHTML(dir) + '</div>';
  }
  function refreshVendorQuick(){
    var dir = vendorDirectory();
    var rows = document.querySelectorAll('.wk-quick.wk-vendor');
    for (var i = 0; i < rows.length; i++){
      var row = rows[i];
      if (!dir.length){ if (row.parentNode) row.parentNode.removeChild(row); continue; }
      row.innerHTML = '<span class="wk-quick-t">자주 쓰는 업체</span>' + vendorChipsHTML(dir);
    }
  }
  /* 업체명을 저장할 때 목록에도 쌓는다(화면은 바로, 서버는 뒤따라). */
  function rememberVendor(name){
    var n = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 60);
    if (!n || !state.canEdit) return;
    var k = n.toLowerCase();
    var list = vendorList().filter(function(v){
      return String((v && v.name) || v || '').toLowerCase() !== k;
    });
    list.unshift({ name: n, at: nowIso() });
    saveVendorCache(list.slice(0, 60));
    if (isWorkerHidden(k)){
      state.workerHidden = workerHiddenList().filter(function(x){ return x !== k; });
      try { localStorage.setItem(WORKER_HIDDEN_KEY, JSON.stringify(state.workerHidden)); } catch(e){}
    }
    refreshVendorQuick();
    refreshWorkerQuick();
    apiPost({ action: 'remember', name: n }, '/api/worker-presets').then(function(body){
      if (body && Array.isArray(body.vendors)) saveVendorCache(body.vendors);
      if (body && Array.isArray(body.hidden)) state.workerHidden = body.hidden;
      refreshVendorQuick();
      refreshWorkerQuick();
    }).catch(function(){});
  }
  async function forgetVendor(key){
    var k = String(key || '').replace(/\s+/g, ' ').trim().toLowerCase();
    if (!k || !state.canEdit) return;
    saveVendorCache(vendorList().filter(function(v){
      return String((v && v.name) || v || '').toLowerCase() !== k;
    }));
    setWorkerHidden(workerHiddenList().concat([k]));
    refreshVendorQuick();
    toast('자주 쓰는 업체에서 뺐어요', { label: '되돌리기', fn: function(){ unhideWorkerPreset(k); } }, 5600);
    try {
      var body = await apiPost({ action: 'forget', key: k }, '/api/worker-presets');
      if (body && Array.isArray(body.vendors)) saveVendorCache(body.vendors);
      if (body && Array.isArray(body.hidden)) state.workerHidden = body.hidden;
      refreshVendorQuick();
      refreshWorkerQuick();
    } catch(err){
      toast('이 기기에서만 숨겼어요 · 서버 저장은 실패했어요', null, 4600);
    }
  }

  /* 이름으로 거래처 장부를 찾아 공종을 붙인다 — [타일] 김반장 처럼 한눈에 보이게. */
  function tradeOfWorker(w){
    if (w && w.trade) return w.trade;
    var list = contactsList(), nm = String((w && (w.name || w.title)) || '');
    for (var i = 0; i < list.length; i++){
      var c = list[i];
      if (!c.trade) continue;
      if ((c.name && nm.indexOf(c.name) >= 0) || (c.company && nm.indexOf(c.company) >= 0)) return c.trade;
    }
    return '';
  }
  function tradeBadgeHTML(trade){
    return trade ? '<span class="wk-badge">' + esc(trade) + '</span>' : '';
  }
  function workerChipsHTML(dir){
    return dir.slice(0, 6).map(function(w){
      var label = [w.name, w.title].filter(Boolean).join(' ') || w.phone;
      var tr = tradeOfWorker(w);
      return '<span class="wk-chipwrap">'
        + '<button type="button" class="wk-chip" data-act="pick-worker" data-name="' + esc(w.name) + '" data-trade="' + esc(tr) + '"'
        +   ' data-title="' + esc(w.title) + '" data-phone="' + esc(w.phone) + '"'
        +   ' title="' + esc([tr, w.name, w.title, w.phone].filter(Boolean).join(' · ')) + '">' + tradeBadgeHTML(tr) + esc(label)
        +   (w.phone ? '<em>' + esc(w.phone) + '</em>' : '') + '</button>'
        + '<button type="button" class="wk-chip-del" data-act="worker-hide" data-key="' + esc(workerKeyOf(w.name, w.phone)) + '"'
        +   ' aria-label="' + esc(label) + ' 자주 쓰는 담당에서 삭제" title="자주 쓰는 담당에서 삭제">✕</button>'
        + '</span>';
    }).join('');
  }
  /* 업체명 자동완성 — 저장한 '자주 쓰는 업체' + 학습한 담당 이름 + 거래처 장부를 함께 보여 준다. */
  function workerNameOptionsHTML(dir){
    var seen = {}, out = '';
    var vendors = vendorDirectory();
    for (var i = 0; i < vendors.length; i++){
      seen[vendors[i].key] = 1;
      out += '<option value="' + esc(vendors[i].name) + '">자주 쓰는 업체</option>';
    }
    for (var j = 0; j < dir.length; j++){
      var w = dir[j];
      if (!w.name || seen[String(w.name).toLowerCase()]) continue;
      out += '<option value="' + esc(w.name) + '">' + esc([w.title, w.phone].filter(Boolean).join(' ')) + '</option>';
    }
    var cs = contactsList();
    for (var k = 0; k < cs.length; k++){
      var c = cs[k];
      var nm = c.company || c.name;
      if (!nm || seen[String(nm).toLowerCase()]) continue;
      seen[String(nm).toLowerCase()] = 1;
      out += '<option value="' + esc(nm) + '">거래처' + (c.name && c.company ? ' · ' + esc(c.name) : '') + '</option>';
    }
    return out;
  }
  /* 거래처 장부의 담당자 성함·연락처를 자동완성에 넣는다(공정 입력에서 바로 불러오기). */
  function contactDatalistOptions(kind){
    var out = '';
    var list = contactsList();
    for (var i = 0; i < list.length; i++){
      var c = list[i];
      if (kind === 'name' && c.name) out += '<option value="' + esc(c.name) + '">' + esc(c.company || '거래처') + '</option>';
      else if (kind === 'title' && c.role && c.name) out += '<option value="' + esc(c.role) + '">' + esc(c.name) + '</option>';
      else if (kind === 'phone' && c.phone) out += '<option value="' + esc(c.phone) + '">' + esc([c.company, c.name].filter(Boolean).join(' ')) + '</option>';
    }
    return out;
  }
  function workerDatalistsHTML(dir){
    var titles = dir.filter(function(w){ return !!w.title; }).map(function(w){ return '<option value="' + esc(w.title) + '">' + esc(w.name || '') + '</option>'; }).join('');
    var phones = dir.filter(function(w){ return !!w.phone; }).map(function(w){ return '<option value="' + esc(w.phone) + '">' + esc([w.name, w.title].filter(Boolean).join(' ')) + '</option>'; }).join('');
    return '<datalist id="workerNameList">' + workerNameOptionsHTML(dir) + '</datalist>'
      + '<datalist id="workerTitleList">' + contactDatalistOptions('name') + titles + '</datalist>'
      + '<datalist id="workerPhoneList">' + contactDatalistOptions('phone') + phones + '</datalist>';
  }
  function workerRestoreHTML(){
    var n = workerHiddenList().length;
    if (!n) return '';
    return '<button type="button" class="wk-restore" data-act="worker-restore-all">숨긴 담당 ' + n + '명 되돌리기</button>';
  }
  function workerQuickHTML(){
    var dir = workerDirectory();
    if (!dir.length && !workerHiddenList().length) return '';
    return workerDatalistsHTML(dir)
      + '<div class="wk-quick wk-quick-worker"><span class="wk-quick-t">자주 쓰는 담당</span>'
      +   workerChipsHTML(dir) + workerRestoreHTML() + '</div>';
  }

  /* 화면을 통째로 다시 그리지 않고 칩·자동완성만 갱신한다(작성 중 입력 보호). */
  function refreshWorkerQuick(){
    var dir = workerDirectory();
    var rows = document.querySelectorAll('.wk-quick.wk-quick-worker');
    for (var i = 0; i < rows.length; i++){
      var row = rows[i];
      row.innerHTML = '<span class="wk-quick-t">자주 쓰는 담당</span>' + workerChipsHTML(dir) + workerRestoreHTML();
      if (!dir.length && !workerHiddenList().length && row.parentNode) row.parentNode.removeChild(row);
    }
    var names = document.getElementById('workerNameList');
    var titles = document.getElementById('workerTitleList');
    var phones = document.getElementById('workerPhoneList');
    if (names) names.innerHTML = workerNameOptionsHTML(dir);
    if (titles) titles.innerHTML = contactDatalistOptions('name') + dir.filter(function(w){ return !!w.title; }).map(function(w){ return '<option value="' + esc(w.title) + '">' + esc(w.name || '') + '</option>'; }).join('');
    if (phones) phones.innerHTML = contactDatalistOptions('phone') + dir.filter(function(w){ return !!w.phone; }).map(function(w){ return '<option value="' + esc(w.phone) + '">' + esc([w.name, w.title].filter(Boolean).join(' ')) + '</option>'; }).join('');
    refreshVendorQuick();
  }

  async function hideWorkerPreset(key){
    var k = String(key || '').replace(/\s+/g, ' ').trim().toLowerCase();
    if (!k || !state.canEdit || isWorkerHidden(k)) return;
    setWorkerHidden(workerHiddenList().concat([k]));
    toast('자주 쓰는 담당에서 뺐어요', { label: '되돌리기', fn: function(){ unhideWorkerPreset(k); } }, 5600);
    try {
      var body = await apiPost({ action: 'hide', key: k }, '/api/worker-presets');
      if (body && Array.isArray(body.hidden)) setWorkerHidden(body.hidden);
    } catch(err){
      toast('이 기기에서만 숨겼어요 · 서버 저장은 실패했어요', null, 4600);
    }
  }
  async function unhideWorkerPreset(key){
    var k = String(key || '').replace(/\s+/g, ' ').trim().toLowerCase();
    if (!k) return;
    setWorkerHidden(workerHiddenList().filter(function(v){ return v !== k; }));
    try {
      var body = await apiPost({ action: 'unhide', key: k }, '/api/worker-presets');
      if (body && Array.isArray(body.hidden)) setWorkerHidden(body.hidden);
    } catch(err){ toast('되돌리기를 저장하지 못했어요', null, 4200); }
  }
  async function restoreWorkerPresets(){
    if (!workerHiddenList().length) return;
    setWorkerHidden([]);
    try {
      var body = await apiPost({ action: 'clear' }, '/api/worker-presets');
      if (body && Array.isArray(body.hidden)) setWorkerHidden(body.hidden);
      toast('숨긴 담당을 모두 되돌렸어요');
    } catch(err){ toast('되돌리기를 저장하지 못했어요', null, 4200); }
  }

  /* 당일시공 — 시작일이 있으면 종료일을 같은 날로, 비어 있으면 오늘로 둘 다 채운다.
     저장 로직(saveTaskFromForm 의 end<start 보정)과 겹치지 않게 값만 맞춘다. */
  /* ===== v37.7 — 공정수정·공정추가: 달력 한 판에서 시작일~종료일 =====
     첫 번째 날짜 = 시작일, 두 번째 날짜 = 종료일. 두 번째가 앞이면 알아서 자리를 바꾸고,
     같은 날을 두 번 누르면 그날 하루(1일 시공)가 된다. 직접 입력(input[type=date])도 그대로 쓸 수 있고,
     달력과 입력칸은 항상 같은 값을 가리킨다. */
  function edCalYM(seed, forId){
    if (state.edCalFor !== forId){
      state.edCalFor = forId;
      state.edCalMonth = null;
    }
    var m = state.edCalMonth;
    if (m && /^\d{4}-\d{2}$/.test(m)) return m;
    var base = seed ? toDate(seed) : null;
    if (!base || isNaN(base.getTime())) base = new Date();
    return base.getFullYear() + '-' + pad2(base.getMonth() + 1);
  }

  function edCalInnerHTML(start, end, forId){
    var s = String(start || ''), e = String(end || '');
    if (s && e && e < s){ var swap = s; s = e; e = swap; }
    var ym = edCalYM(s, forId);
    var y = Number(ym.slice(0, 4)), mo = Number(ym.slice(5, 7)) - 1;
    var startPad = new Date(y, mo, 1).getDay();
    var daysIn = new Date(y, mo + 1, 0).getDate();
    var prevDays = new Date(y, mo, 0).getDate();
    var today = todayStr();
    var html = '<div class="edcal-head">'
      + '<button type="button" class="edcal-nav" data-act="edcal-nav" data-dir="-1">‹ 이전 달</button>'
      + '<b class="edcal-title">' + y + '년 ' + (mo + 1) + '월</b>'
      + '<button type="button" class="edcal-nav" data-act="edcal-nav" data-dir="1">다음 달 ›</button>'
      + '</div>';
    if (s && e){
      html += '<div class="edcal-sum"><b>' + fmtShort(s) + ' ~ ' + fmtShort(e) + '</b> · ' + durDays(s, e) + '일</div>';
    } else if (s){
      html += '<div class="edcal-sum wait"><b>' + fmtShort(s) + '</b> 시작일 · 종료일을 눌러 주세요</div>';
    } else {
      html += '<div class="edcal-sum wait">시작일을 눌러 주세요</div>';
    }
    html += '<div class="edcal-grid">';
    var wd = ['일', '월', '화', '수', '목', '금', '토'];
    for (var w = 0; w < 7; w++){
      html += '<span class="edcal-w' + (w === 0 ? ' sun' : (w === 6 ? ' sat' : '')) + '">' + wd[w] + '</span>';
    }
    var cells = [];
    for (var p = startPad; p > 0; p--) cells.push({ n: prevDays - p + 1, out: true });
    for (var d = 1; d <= daysIn; d++) cells.push({ n: d, date: ym + '-' + pad2(d) });
    while (cells.length % 7 !== 0) cells.push({ n: '', out: true });
    for (var i = 0; i < cells.length; i++){
      var c = cells[i];
      var col = i % 7;
      if (c.out){
        html += '<button type="button" class="edcal-d out" tabindex="-1" disabled>' + c.n + '</button>';
        continue;
      }
      var cls = 'edcal-d';
      if (col === 0) cls += ' sun';
      if (col === 6) cls += ' sat';
      if (c.date === today) cls += ' today';
      if (c.date === s || c.date === e) cls += ' edge';
      else if (s && e && c.date > s && c.date < e) cls += ' range';
      html += '<button type="button" class="' + cls + '" data-act="edcal-day" data-date="' + c.date + '"'
        + ' aria-label="' + c.date + '">' + c.n + '</button>';
    }
    html += '</div>';
    return html;
  }

  function edCalBlockHTML(start, end, forId){
    return '<div class="edcal">'
      + '<div class="edcal-body">' + edCalInnerHTML(start, end, forId) + '</div>'
      + '<p class="edcal-tip">한 번 시작일 · 두 번 종료일 (같은 날은 1일)</p>'
      + '</div>';
  }

  function edCalRender(form){
    if (!form || !form.querySelector) return;
    var box = form.querySelector('.edcal-body');
    if (!box) return;
    var sEl = form.elements.start, eEl = form.elements.end;
    box.innerHTML = edCalInnerHTML(sEl ? sEl.value : '', eEl ? eEl.value : '', form.getAttribute('data-id'));
  }

  function edCalPick(el){
    var form = el && el.closest ? el.closest('form[data-form="task"]') : null;
    var date = el ? String(el.getAttribute('data-date') || '') : '';
    if (!form || !date) return;
    var sEl = form.elements.start, eEl = form.elements.end;
    if (!sEl || !eEl) return;
    var s = String(sEl.value || ''), e = String(eEl.value || '');
    if (!s || (s && e)){
      /* 처음 누른 날 = 시작일. 이미 기간이 차 있으면 새로 시작한다. */
      sEl.value = date;
      eEl.value = '';
    } else if (date < s){
      /* 두 번째가 시작일보다 앞 — 자리를 바꿔 준다. */
      eEl.value = s;
      sEl.value = date;
    } else {
      eEl.value = date;
    }
    state.edCalMonth = date.slice(0, 7);
    edCalRender(form);
    edRelRender(form);
  }

  function edCalNav(el){
    var form = el && el.closest ? el.closest('form[data-form="task"]') : null;
    var dir = Number(el.getAttribute('data-dir')) || 0;
    var seed = form && form.elements.start ? String(form.elements.start.value || '') : '';
    var ym = edCalYM(seed, form ? form.getAttribute('data-id') : '');
    var d = new Date(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)) - 1 + dir, 1);
    state.edCalMonth = d.getFullYear() + '-' + pad2(d.getMonth() + 1);
    if (form) edCalRender(form);
  }

  function applySameDayTask(el){
    /* v38.13 — 기간 칩 `당일`과 같은 동작. */
    edSetDuration(el, 1);
  }

  /* ================= v38.13 — 공정 편집 입력 도우미 =================
     공정명·기간·담당을 칩으로 채우고(키보드 입력 최소화), 앞뒤 공정과의 일정 관계
     (겹침·연속·며칠 쉼)를 그 자리에서 보여 준다. 날짜를 고치면 바로 다시 계산한다. */

  /* 자주 쓰는 공정명 — 지금까지 쓴 이름(많이 쓴 순) + 기본 공정. 따로 설정하지 않아도 학습된다. */
  var TASK_NAME_PRESETS = ['철거', '설비', '전기', '목공', '타일', '필름', '도배', '마루', '가구', '준공청소'];
  function taskNameDirectory(){
    var out = [], seen = {};
    var push = function(name){
      var n = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 20);
      if (!n) return;
      var k = n.toLowerCase();
      if (seen[k]) return;
      seen[k] = 1;
      out.push(n);
    };
    var counts = {}, order = [];
    for (var s = 0; s < state.sites.length; s++){
      var list = loadTasks(state.sites[s].id) || [];
      for (var j = 0; j < list.length; j++){
        var nm = String((list[j] || {}).name || '').replace(/\s+/g, ' ').trim();
        if (!nm || nm === '새 공정' || nm.length > 20) continue;
        if (!has(counts, nm)) order.push(nm);
        counts[nm] = (counts[nm] || 0) + 1;
      }
    }
    order.sort(function(a, b){ return counts[b] - counts[a]; });
    for (var o = 0; o < order.length && o < 8; o++) push(order[o]);
    for (var i = 0; i < TASK_NAME_PRESETS.length; i++) push(TASK_NAME_PRESETS[i]);
    return out.slice(0, 14);
  }
  /* v38.78 — 기본 주거 인테리어 공정 시공 순서대로 나열 · 누르면 해당 공정명으로 공정 수정 창이 열린다. */
  var QUICK_ADD_ORDER = [
    '철거', '설비', '창호(샷시)', '목공', '전기·조명',
    '욕실방수·타일', '타일', '도장·탄성', '필름', '도배',
    '마루·장판', '가구(싱크·붙박이)', '중문', '입주청소'
  ];
  function taskQuickAddHTML(){
    if (!state.canEdit || PARTNER_MODE || CLIENT_MODE) return '';
    var site = currentSite();
    if (!site) return '';
    return '<div class="quickadd">'
      + '<span class="quickadd-t">빠른 추가 (시공 순서)</span>'
      + '<div class="ed-chips">' + QUICK_ADD_ORDER.map(function(n){
          return '<button type="button" class="ed-chip" data-act="task-quick-add" data-name="' + esc(n) + '">' + esc(n) + '</button>';
        }).join('') + '</div>'
      + '</div>';
  }

  function taskNameChipsHTML(current){
    var dir = taskNameDirectory();
    if (!dir.length) return '';
    var cur = String(current || '').trim();
    return '<div class="ed-sec"><span>자주 쓰는 공정</span><div class="ed-chips">'
      + dir.map(function(n){
          return '<button type="button" class="ed-chip' + (n === cur ? ' on' : '') + '" data-act="pick-task-name" data-name="' + esc(n) + '">' + esc(n) + '</button>';
        }).join('')
      + '</div></div>';
  }
  /* 담당 — 거래처 목록 불러오기 버튼 + 자주 쓴 업체·성함·연락처 칩. */
  function edWorkerQuickHTML(){
    var btn = '<div class="ed-wload-row">'
      + '<button type="button" class="btn ghost sm ed-wload-btn" data-act="open-worker-contacts">업체 목록 불러오기</button>'
      + '<span class="ed-wload-hint">거래처 공종에 맞는 시공협력업체</span>'
      + '</div>';
    var dir = workerDirectory().slice(0, 8);
    if (!dir.length) return btn;
    return btn + '<div class="ed-chips">' + dir.map(function(w){
      var label = [w.name, w.title].filter(Boolean).join(' ') || w.phone;
      var tr = tradeOfWorker(w);
      return '<button type="button" class="ed-chip" data-act="pick-worker" data-name="' + esc(w.name) + '"'
        + ' data-title="' + esc(w.title) + '" data-phone="' + esc(w.phone) + '">'
        + (tr ? '<em>' + esc(tr) + '</em>' : '') + esc(label) + '</button>';
    }).join('') + '</div>';
  }
  /* 기간 칩 — 시작일에서 1·2·3·5일. 이미 그 기간이면 칩이 켜져 있다. */
  function edDurHTML(start, end){
    var n = (toDate(start) && toDate(end)) ? durDays(start, end) : 0;
    var list = [1, 2, 3, 5];
    if (n && list.indexOf(n) < 0){ list.push(n); list.sort(function(a, b){ return a - b; }); }
    return '<div class="ed-sec"><span>기간</span><div class="ed-chips">'
      + list.map(function(d){
          return '<button type="button" class="ed-chip' + (d === n ? ' on' : '') + '" data-act="ed-dur" data-days="' + d + '">'
            + (d === 1 ? '당일' : d + '일') + '</button>';
        }).join('')
      + '</div></div>';
  }
  function edMarkDur(form){
    if (!form || !form.elements) return;
    var sEl = form.elements.start, eEl = form.elements.end;
    var n = (sEl && eEl && toDate(sEl.value) && toDate(eEl.value)) ? durDays(sEl.value, eEl.value) : 0;
    var chips = form.querySelectorAll('.ed-chip[data-days]');
    for (var i = 0; i < chips.length; i++){
      chips[i].classList.toggle('on', Number(chips[i].getAttribute('data-days')) === n);
    }
  }
  /* 앞뒤 공정과의 관계 — 겹침 / 연속 / 며칠 쉼. */
  function edRelInner(id, start, end){
    var site = currentSite();
    if (!site || !id) return '';
    var tasks = loadTasks(site.id);
    var idx = findTask(tasks, id);
    if (idx < 0) return '';
    var prev = tasks[idx - 1] || null, next = tasks[idx + 1] || null;
    var s = String(start || ''), e = String(end || '') || s;
    var out = '';
    var chip = function(cls, html){ return '<span class="' + cls + '">' + html + '</span>'; };
    if (!prev){
      out += chip('', '첫 공정');
    } else if (!prev.end || !s){
      out += chip('', '앞 <b>' + esc(prev.name || '공정') + '</b>');
    } else {
      var pg = daysBetween(toDate(prev.end), toDate(s));
      if (pg <= 0) out += chip('warn', '앞 <b>' + esc(prev.name || '공정') + '</b> ' + fmtShort(prev.end) + ' 종료 · <b>' + (1 - pg) + '일 겹침</b>');
      else if (pg === 1) out += chip('even', '앞 <b>' + esc(prev.name || '공정') + '</b> ' + fmtShort(prev.end) + ' 종료 · <b>연속</b>');
      else out += chip('', '앞 <b>' + esc(prev.name || '공정') + '</b> ' + fmtShort(prev.end) + ' 종료 · ' + (pg - 1) + '일 쉼');
    }
    if (!next){
      out += chip('', '마지막 공정');
    } else if (!next.start || !e){
      out += chip('', '뒤 <b>' + esc(next.name || '공정') + '</b>');
    } else {
      var ng = daysBetween(toDate(e), toDate(next.start));
      if (ng <= 0) out += chip('warn', '뒤 <b>' + esc(next.name || '공정') + '</b> ' + fmtShort(next.start) + ' 시작 · <b>' + (1 - ng) + '일 겹침</b>');
      else if (ng === 1) out += chip('even', '뒤 <b>' + esc(next.name || '공정') + '</b> ' + fmtShort(next.start) + ' 시작 · <b>연속</b>');
      else out += chip('', '뒤 <b>' + esc(next.name || '공정') + '</b> ' + fmtShort(next.start) + ' 시작 · ' + (ng - 1) + '일 쉼');
    }
    return out;
  }
  function edRelRender(form){
    if (!form || !form.elements) return;
    var box = form.querySelector('[data-rel]');
    if (box) box.innerHTML = edRelInner(form.getAttribute('data-id'),
      form.elements.start ? form.elements.start.value : '',
      form.elements.end ? form.elements.end.value : '');
    edMarkDur(form);
  }
  /* 기간 칩 — 시작일에서 N일(당일 포함)로 종료일을 맞춘다. */
  function edSetDuration(el, days){
    var form = el && el.closest ? el.closest('form[data-form="task"]') : null;
    if (!form || !form.elements) return;
    var n = clamp(Number(days) || 1, 1, 60);
    var sEl = form.elements.start, eEl = form.elements.end;
    if (!sEl || !eEl) return;
    if (!toDate(sEl.value)) sEl.value = todayStr();
    eEl.value = addDays(sEl.value, n - 1);
    state.edCalMonth = sEl.value.slice(0, 7);
    edCalRender(form);
    edRelRender(form);
    try {
      sEl.classList.add('flash'); eEl.classList.add('flash');
      setTimeout(function(){ sEl.classList.remove('flash'); eEl.classList.remove('flash'); }, 900);
    } catch(e){}
    toast((n === 1 ? '당일' : n + '일') + ' 일정으로 맞췄어요', null, 1600);
  }
  /* 시작일을 옮기면 종료일도 따라 옮긴다(기간 유지). 비었거나 앞서면 같은 날로 맞춘다. */
  function edFitEnd(form, prevStart){
    if (!form || !form.elements) return false;
    var sEl = form.elements.start, eEl = form.elements.end;
    if (!sEl || !eEl) return false;
    var sv = String(sEl.value || ''), ev = String(eEl.value || '');
    if (!toDate(sv)) return false;
    var span = (toDate(prevStart) && toDate(ev)) ? durDays(prevStart, ev) : 0;
    var want = sv;
    if (span > 1) want = addDays(sv, span - 1);
    else if (toDate(ev) && ev > sv) want = ev;
    if (want === ev) return false;
    eEl.value = want;
    return true;
  }

  function editorHTML(t, order, total){
    var head = '<div class="ed-head"><span class="order">' + pad2(order + 1) + '</span><b>공정수정</b></div>';

    if (state.confirmDeleteTask === t.id){
      return '<div class="editor" data-id="' + esc(t.id) + '">' + head
        + '<div class="confirmbox" style="margin-top:0">'
        +   '<span>이 공정을 삭제하시겠습니까?</span>'
        +   '<span class="cb-actions">'
        +     '<button type="button" class="btn danger sm" data-act="confirm-del-task" data-id="' + esc(t.id) + '">삭제</button>'
        +     '<button type="button" class="btn ghost sm" data-act="cancel-del-task">취소</button>'
        +   '</span>'
        + '</div></div>';
    }

    /* v38.13 — 한 자리에서 공정명·담당·메모까지 고친다. 저장·취소는 아래 한 줄에 모은다. */
    return '<div class="editor" data-id="' + esc(t.id) + '">' + head
      + '<form data-form="task" data-id="' + esc(t.id) + '" novalidate>'
      +   '<label class="field"><span>공정명</span><input name="name" value="' + esc(t.name) + '" autocomplete="off" enterkeyhint="done"></label>'
      +   taskNameChipsHTML(t.name)
      +   '<div class="two">'
      +     '<label class="field"><span>시작일</span><input type="date" name="start" value="' + esc(t.start || '') + '"></label>'
      +     '<label class="field"><span>종료일</span><input type="date" name="end" value="' + esc(t.end || '') + '"></label>'
      +   '</div>'
      +   edDurHTML(t.start || '', t.end || '')
      +   '<div class="ed-rel" data-rel>' + edRelInner(t.id, t.start || '', t.end || '') + '</div>'
      +   '<details class="ed-fold">'
      +     '<summary><span>시공 담당</span><em>' + esc([t.workerName, t.workerTitle].filter(Boolean).join(' ') || '선택') + '</em></summary>'
      +     '<div class="ed-fold-body">'
      +       '<label class="field"><span>업체명</span><input name="workerName" value="' + esc(t.workerName || '') + '" placeholder="예: ○○목공" autocomplete="off"></label>'
      +       edWorkerQuickHTML()
      +       '<div class="two">'
      +         '<label class="field"><span>성함 <em>선택</em></span><input name="workerTitle" value="' + esc(t.workerTitle || '') + '" placeholder="예: 김반장" autocomplete="off"></label>'
      +         '<label class="field"><span>연락처 <em>선택</em></span><input name="workerPhone" type="tel" inputmode="tel" value="' + esc(t.workerPhone || '') + '" placeholder="010-0000-0000" autocomplete="off"></label>'
      +       '</div>'
      +     '</div>'
      +   '</details>'
      +   '<details class="ed-fold ed-fold-supplier">'
      +     '<summary><span>자재 납품업체</span><em>' + esc([t.supplierName, t.supplierTitle].filter(Boolean).join(' ') || '선택') + '</em></summary>'
      +     '<div class="ed-fold-body">'
      +       '<div class="ed-wload-row">'
      +         '<button type="button" class="btn ghost sm ed-wload-btn" data-act="open-supplier-contacts">업체 목록 불러오기</button>'
      +         '<span class="ed-wload-hint">거래처 자재납품업체 목록</span>'
      +       '</div>'
      +       '<label class="field"><span>납품업체명</span><input name="supplierName" value="' + esc(t.supplierName || '') + '" placeholder="예: ○○자재" autocomplete="off"></label>'
      +       '<div class="two">'
      +         '<label class="field"><span>성함 <em>선택</em></span><input name="supplierTitle" value="' + esc(t.supplierTitle || '') + '" placeholder="예: 김팀장" autocomplete="off"></label>'
      +         '<label class="field"><span>연락처 <em>선택</em></span><input name="supplierPhone" type="tel" inputmode="tel" value="' + esc(t.supplierPhone || '') + '" placeholder="010-0000-0000" autocomplete="off"></label>'
      +       '</div>'
      +     '</div>'
      +   '</details>'
      +   '<label class="field"><span>메모 <em>선택</em></span><textarea name="memo" rows="2" placeholder="현장에서 필요한 한 줄" autocomplete="off">' + esc(t.memo || '') + '</textarea></label>'
      +   '<div class="ed-actions">'
      +     '<button type="submit" class="btn primary sm">저장</button>'
      +     '<button type="button" class="btn ghost sm" data-act="cancel-edit">취소</button>'
      +     '<button type="button" class="btn ghost sm" data-act="task-copy" data-id="' + esc(t.id) + '">복사</button>'
      +     '<button type="button" class="btn ghost sm danger' + (state.quickDel === t.id ? ' on' : '') + '" data-act="ask-del-task" data-id="' + esc(t.id) + '">삭제</button>'
      +   '</div>'
      /* v37.7 — 달력 한 판에서 시작일·종료일을 연달아 고른다(범위가 칠해진다).
         v38.13 — 빠른 편집(이름·날짜·담당·메모)을 위로 올리고 달력은 보조 도구로 아래에 둔다. */
      +   edCalBlockHTML(t.start || '', t.end || '', t.id)
      +   '<p class="err" hidden></p>'
      + '</form></div>';
  }

  /* 현장 공통정보 — 입력된 항목만. 비번은 복사, 연락처는 전화걸기 + 복사. */
  function telHref(phone){
    return 'tel:' + String(phone || '').replace(/[^0-9+]/g, '');
  }

  /* 전화번호 표시 — 저장된 번호가 숫자로만 들어 있어도 읽기 좋게 끊어 보여 준다.
     이미 - ( ) 로 적힌 번호는 손대지 않고 그대로 둔다. */
  function telDisplay(phone){
    var raw = String(phone || '').trim();
    if (!raw) return '';
    if (/[^0-9]/.test(raw)) return raw;
    var d = raw;
    if (d.length === 11 && /^01/.test(d)) return d.slice(0, 3) + '-' + d.slice(3, 7) + '-' + d.slice(7);
    if (d.length === 10 && /^02/.test(d)) return '02-' + d.slice(2, 6) + '-' + d.slice(6);
    if (d.length === 10 && /^0/.test(d)) return d.slice(0, 3) + '-' + d.slice(3, 6) + '-' + d.slice(6);
    if (d.length === 9 && /^02/.test(d)) return '02-' + d.slice(2, 5) + '-' + d.slice(5);
    if (d.length === 8 && /^(15|16|18)/.test(d)) return d.slice(0, 4) + '-' + d.slice(4);
    return raw;
  }

  function managerNameOf(site){
    return String((site && site.managerName) || '').trim();
  }

  /* ===== 공통정보 항목별 수정 폼 — 입력값을 state.inlineDraft 에 살려 둔다 =====
     주소 검색(카카오 우편번호)으로 넣은 값이나 직접 고치던 값이, 폴링·포커스로 화면이 다시 그려져도
     서버의 옛 값으로 되돌아가지 않게 입력할 때마다 초안에 적어 두고 그릴 때 초안으로 채운다. */
  function inlineDraftSet(el){
    if (!el || !el.closest) return;
    var f = el.closest('form[data-form="site-field"]');
    if (!f) return;
    var field = f.getAttribute('data-field');
    if (!field) return;
    var site = currentSite();
    var d = { field: field, siteId: site ? site.id : '' };
    if (field === 'manager'){
      d.managerName = f.elements.managerName ? String(f.elements.managerName.value == null ? '' : f.elements.managerName.value) : '';
      d.managerTitle = f.elements.managerTitle ? String(f.elements.managerTitle.value == null ? '' : f.elements.managerTitle.value) : '';
      d.managerPhone = f.elements.managerPhone ? String(f.elements.managerPhone.value == null ? '' : f.elements.managerPhone.value) : '';
    } else if (f.elements.value){
      d.value = String(f.elements.value.value == null ? '' : f.elements.value.value);
    } else {
      return;
    }
    state.inlineDraft = d;
  }
  function inlineDraftClear(){ state.inlineDraft = null; }
  /* 지금 열려 있는 폼의 초안 — 다른 현장·다른 항목의 초안은 쓰지 않는다. */
  function inlineDraftFor(field, site){
    var d = state.inlineDraft;
    if (!d || !d.field || d.field !== field) return null;
    if (d.siteId && site && d.siteId !== site.id) return null;
    return d;
  }

  function siteInfoHTML(site){
    if (!site) return '';
    /* 관리자만 주소·공동현관·세대현관을 항목별로 바로 고칠 수 있다(고객·시공자 화면은 보기 전용 그대로). */
    var admin = !!state.canEdit && !PARTNER_MODE && !CLIENT_MODE;
    var editing = admin ? state.inlineField : null;
    var rows = [];

    var editForm = function(field, value, placeholder, search){
      var d = inlineDraftFor(field, site);
      var shown = (d && d.value != null) ? String(d.value) : value;
      return '<form class="si-form" data-form="site-field" data-field="' + field + '" novalidate>'
        + '<div class="si-in"><input name="value" maxlength="' + (field === 'address' ? 120 : 24) + '" value="' + esc(shown) + '"'
        +   ' placeholder="' + esc(placeholder) + '" autocomplete="off">'
        +   (search ? '<button type="button" class="si-mini" data-act="addr-search">주소 검색</button>' : '')
        + '</div>'
        + '<div class="si-acts"><button type="submit" class="si-save">저장</button>'
        +   '<button type="button" class="si-cancel" data-act="inline-cancel">취소</button></div>'
        + '</form>';
    };
    var editBtn = function(field){
      return admin ? '<button type="button" class="si-copy" data-act="inline-edit" data-field="' + field + '">수정</button>' : '';
    };
    var pinRow = function(label, field, value, ph){
      var v = String(value || '');
      if (editing === field){
        return '<div class="si-row si-edit"><span class="si-k">' + esc(label) + '</span>' + editForm(field, v, ph || '예: #1234*', false) + '</div>';
      }
      return '<div class="si-row pin"><span class="si-k">' + esc(label) + '</span>'
        + '<span class="si-v' + (v ? ' pin' : ' si-empty') + '">' + (v ? esc(v) : '미입력') + '</span>'
        + '<span class="si-acts">' + editBtn(field) + '</span></div>';
    };
    /* 담당자 — 이름·직책·연락처를 한 번에 고친다. */
    var managerEditForm = function(){
      var dm = inlineDraftFor('manager', site) || {};
      var mName = dm.managerName != null ? dm.managerName : (site.managerName || '');
      var mTitle = dm.managerTitle != null ? dm.managerTitle : (site.managerTitle || '');
      var mPhone = dm.managerPhone != null ? dm.managerPhone : (site.managerPhone || '');
      return '<form class="si-form si-form-mgr" data-form="site-field" data-field="manager" novalidate>'
        + '<div class="two">'
        +   '<div class="si-in"><input name="managerName" maxlength="20" value="' + esc(mName) + '" placeholder="이름 · 예: 김강민" autocomplete="off"></div>'
        +   '<div class="si-in"><input name="managerTitle" maxlength="20" value="' + esc(mTitle) + '" placeholder="직책 · 예: 대표" autocomplete="off"></div>'
        + '</div>'
        + '<div class="si-in"><input name="managerPhone" type="tel" inputmode="tel" maxlength="30" value="' + esc(mPhone) + '" placeholder="연락처 · 010-1212-3434" autocomplete="off"></div>'
        + '<div class="si-acts"><button type="submit" class="si-save">저장</button>'
        +   '<button type="button" class="si-cancel" data-act="inline-cancel">취소</button></div>'
        + '</form>';
    };

    /* 동·호수 — 현장 위치를 한눈에. 공동·세대 비번과 같은 강조로 보여 준다. */
    var unitText = site.unit || site.viewPin || '';
    if (unitText || admin) rows.push(pinRow('동·호수', 'viewPin', unitText, '예: 101동 1204호'));

    /* 현장 주소 — 바로 수정할 때도 다음 우편번호 검색을 그 자리에서 연다. */
    if (editing === 'address'){
      rows.push('<div class="si-row addr si-edit"><span class="si-k">현장 주소</span>'
        + editForm('address', site.address || '', '예: 하남대로 123 (센트럴자이)', true) + '</div>');
    } else if (site.address){
      rows.push('<div class="si-row addr"><span class="si-k">현장 주소</span>'
        + '<span class="si-v addr-v">' + esc(site.address) + '</span>'
        + '<span class="si-acts">' + editBtn('address') + '</span></div>');
    } else if (admin){
      rows.push('<div class="si-row addr"><span class="si-k">현장 주소</span>'
        + '<span class="si-v si-empty">미입력</span>'
        + '<span class="si-acts">' + editBtn('address') + '</span></div>');
    }
    if (site.lobbyPin || admin) rows.push(pinRow('공동현관 비밀번호', 'lobbyPin', site.lobbyPin));
    if (site.doorPin || admin) rows.push(pinRow('세대현관 비밀번호', 'doorPin', site.doorPin));
    if (site.managerPhone || site.managerName || site.managerTitle || admin){
      var who = [managerNameOf(site), site.managerTitle].filter(Boolean).join(' ');
      if (editing === 'manager'){
        rows.push('<div class="si-row tel si-edit"><span class="si-k">담당자</span>' + managerEditForm() + '</div>');
      } else {
        var telInner = who || site.managerPhone
          ? '<span class="si-v tel-v">'
            +   (who ? '<b class="si-who">' + esc(who) + '</b>' : '')
            +   (who && site.managerPhone ? '<span class="si-dot">·</span>' : '')
            +   (site.managerPhone ? (PARTNER_MODE
                  ? '<span class="si-tel-tx">' + esc(site.managerPhone) + '</span>'
                  : '<a class="si-tel" href="' + esc(telHref(site.managerPhone)) + '">' + esc(site.managerPhone) + '</a>') : '')
            + '</span>'
          : '<span class="si-v si-empty">미입력</span>';
        rows.push('<div class="si-row tel"><span class="si-k">담당자</span>'
          + telInner
          + '<span class="si-acts">' + editBtn('manager') + '</span>'
          + '</div>');
      }
    }
    if (!rows.length) return '';
    /* 현장 공통정보는 한 번에 복사한다 — 주소·동호수·비밀번호를 카톡으로 바로 전달할 수 있게. */
    var copyAll = siteInfoCopyText(site)
      ? '<div class="si-foot"><button type="button" class="si-copyall" data-act="copy-site-info">주소·비번 한 번에 복사</button></div>'
      : '';
    var card = '<div class="siteinfo">' + rows.join('') + copyAll + '</div>';
    /* v38.14 — 고객 화면도 한 줄 요약으로 접어 둔다. 주소·비번은 누르면 그대로 펼쳐진다.
       (전에는 첫 화면 절반을 차지해 공정 목록이 아래로 밀렸다. 시공자 화면은 지금처럼 전체를 바로 보여 준다.) */
    if (!admin && PARTNER_MODE) return card;
    var sumUnit = String(site.unit || site.viewPin || '').trim();
    var sumAddr = String(site.address || '').trim();
    var sumText = [sumUnit, sumAddr || (sumUnit ? '' : '주소·비번 미입력')].filter(Boolean).join(' · ');
    var open = !!state.siOpen;
    return '<div class="sicard' + (admin ? '' : ' si-client') + (open ? '' : ' collapsed') + '">'
      + '<button type="button" class="si-sum" data-act="si-toggle" aria-expanded="' + (open ? 'true' : 'false') + '" aria-controls="siBody">'
      +   '<span class="k">' + (admin ? '현장 정보' : '현장 주소 · 비번') + '</span>'
      +   '<span class="v">' + esc(sumText) + '</span>'
      +   '<span class="t">' + (open ? '접기' : '펼치기') + '<span class="cv" aria-hidden="true">▾</span></span>'
      + '</button>'
      + '<div class="si-body" id="siBody">' + card + '</div>'
      + '</div>';
  }

  async function copyInfoValue(el){
    var text = el.getAttribute('data-text') || '';
    var label = el.getAttribute('data-label') || '내용';
    if (!text) return;
    var ok = await copyText(text);
    toast(ok ? label + '를 복사했어요' : '복사가 안 되면 값을 길게 눌러 복사해 주세요');
  }

  /* 현장 공통정보 한 번에 복사 — 입력된 항목만 깔끔한 줄로 만든다. */
  function siteInfoCopyText(site){
    if (!site) return '';
    var lines = [];
    var push = function(k, v){
      var val = String(v == null ? '' : v).trim();
      if (val) lines.push(k + ' · ' + val);
    };
    push('현장', site.name);
    push('주소', site.address);
    push('동·호수', site.unit || site.viewPin);
    push('공동현관', site.lobbyPin);
    push('세대현관', site.doorPin);
    var who = [managerNameOf(site), site.managerTitle].filter(Boolean).join(' ');
    if (site.managerPhone) push('담당자', (who ? who + ' ' : '') + site.managerPhone);
    return lines.join('\n');
  }

  async function copySiteInfo(){
    var site = currentSite();
    if (!site){ toast('현장을 먼저 선택해 주세요'); return; }
    var text = siteInfoCopyText(site);
    if (!text){ toast('복사할 현장 정보가 없어요'); return; }
    var ok = await copyText(text);
    toast(ok ? '현장 주소·비번이 복사됐어요' : '복사가 안 되면 값을 길게 눌러 복사해 주세요');
  }

  /* ================= 주소 검색 (카카오 우편번호 · 무료) =================
     스크립트는 처음 한 번만 불러오고, 오프라인·차단이면 직접 입력으로 자연스럽게 넘긴다.
     주소는 로드 즉시 바로 반영하고, 동·호수는 입력란 끝에서 바로 덧붙일 수 있게 커서를 둔다.
     ※ 카카오 공지(#1562) — 기존 daum CDN 은 2026-12-20 종료 예정이라 kakaocdn 도메인을 쓴다. */
  var POSTCODE_SRC = 'https://t1.kakaocdn.net/mapjsapi/bundle/postcode/prod/postcode.v2.js';

  function postcodeCtor(){
    if (window.kakao && window.kakao.Postcode) return window.kakao.Postcode;
    if (window.daum && window.daum.Postcode) return window.daum.Postcode;
    return null;
  }

  function loadPostcode(){
    return new Promise(function(resolve, reject){
      var ctor = postcodeCtor();
      if (ctor) return resolve(ctor);
      var s = document.getElementById('kakaoPostcodeScript');
      if (s){
        s.addEventListener('load', function(){ resolve(postcodeCtor()); });
        s.addEventListener('error', function(){ reject(new Error('postcode-load')); });
        return;
      }
      s = document.createElement('script');
      s.id = 'kakaoPostcodeScript';
      s.src = POSTCODE_SRC;
      s.async = true;
      s.onload = function(){ resolve(postcodeCtor()); };
      s.onerror = function(){ reject(new Error('postcode-load')); };
      document.head.appendChild(s);
    });
  }

  var pcPreloaded = false;
  function preloadPostcode(){
    if (pcPreloaded) return;
    pcPreloaded = true;
    setTimeout(function(){ loadPostcode().catch(function(){}); }, 700);
  }

  function openAddrSearch(el){
    var form = (el && el.closest) ? el.closest('form') : null;
    if (!form) form = document.getElementById('siteForm');
    if (!form) return;
    var ov = document.getElementById('addrOverlay');
    var body = document.getElementById('addrBody');
    if (!ov || !body) return;
    /* DOM 노드를 들고 있으면 그 사이 화면이 다시 그려질 때 사라진 노드에 값을 넣게 된다.
       그래서 '어느 입력란인지'(공통정보 인라인 폼의 field / 현장 추가 모달의 address)만 기억한다. */
    state.addrTarget = {
      field: (form.getAttribute ? (form.getAttribute('data-field') || '') : ''),
      siteForm: (form.id === 'siteForm')
    };
    var site = currentSite();
    var q = '';
    if (form.elements.name) q = String(form.elements.name.value || '').trim();
    if (!q && site) q = String(site.name || '').trim();
    if (!q && form.elements.address) q = String(form.elements.address.value || '').trim();
    if (!q && form.elements.value) q = String(form.elements.value.value || '').trim();

    body.innerHTML = '<div class="addr-msg">주소 검색을 불러오는 중…</div>';
    ov.hidden = false;
    document.body.classList.add('modal-open');

    var settled = false;
    var fail = function(msg){
      if (settled) return;
      settled = true;
      body.innerHTML = '<div class="addr-msg">' + msg + '</div>';
    };
    Promise.race([
      loadPostcode(),
      new Promise(function(_, rej){ setTimeout(function(){ rej(new Error('postcode-timeout')); }, 20000); })
    ]).then(function(Postcode){
      if (settled) return;
      if (!Postcode){ fail('주소 검색을 불러오지 못했어요.<br>주소를 직접 입력해 주세요.'); return; }
      settled = true;
      body.innerHTML = '';
      try {
        /* 모바일에서 flex 높이가 0 으로 계산되는 경우가 있어 실제 높이를 px 로 넘긴다. */
        var boxH = Math.max(320, Math.round(body.clientHeight || window.innerHeight * 0.6));
        new Postcode({
          q: q,
          width: '100%',
          height: boxH + 'px',
          oncomplete: function(data){ applyPostcode(data); }
        }).embed(body);
        /* 카카오가 심은 iframe 이 컨테이너를 꽉 채우도록 한 번 더 보정 */
        setTimeout(function(){
          var f = body.querySelector('iframe');
          if (f){
            f.style.width = '100%';
            f.style.height = (body.clientHeight || boxH) + 'px';
            f.style.border = '0';
            f.setAttribute('title', '우편번호 검색');
          }
        }, 60);
      } catch(e){
        body.innerHTML = '<div class="addr-msg">주소 검색을 열지 못했어요.<br>주소를 직접 입력해 주세요.</div>';
      }
    }).catch(function(){
      fail('주소 검색을 불러오지 못했어요.<br>인터넷 연결을 확인하거나 주소를 직접 입력해 주세요.');
    });
  }

  function closeAddrSearch(){
    var ov = document.getElementById('addrOverlay');
    var body = document.getElementById('addrBody');
    if (ov) ov.hidden = true;
    if (body) body.innerHTML = '';
    state.addrTarget = null;
    var sheet = document.getElementById('overlay');
    if (!sheet || sheet.hidden) document.body.classList.remove('modal-open');
  }

  /* 지금 화면에 살아 있는 주소 입력란을 찾는다. 폼이 다시 그려져 닫혔으면 그 자리에서 다시 연다. */
  function addrInputFor(t){
    var f = null;
    if (t && t.field){
      f = document.querySelector('#view .siteinfo form[data-form="site-field"][data-field="' + t.field + '"]');
      if (!f && t.field === 'address' && state.canEdit){
        state.inlineField = 'address';
        renderView();
        f = document.querySelector('#view .siteinfo form[data-form="site-field"][data-field="address"]');
      }
      if (f && f.elements && f.elements.value) return f.elements.value;
    }
    var sf = document.getElementById('siteForm');
    if (sf && sf.elements && sf.elements.address) return sf.elements.address;
    return document.querySelector('#view .siteinfo form[data-field="address"] input[name="value"]');
  }

  /* 선택한 주소를 입력란에 넣고 커서를 끝으로 — 동·호수를 바로 덧붙일 수 있게. */
  function applyPostcode(data){
    var target = state.addrTarget;
    var base = String((data && (data.roadAddress || data.jibunAddress)) || '').trim();
    var bname = String((data && data.buildingName) || '').trim();
    var addr = base;
    if (bname && base.indexOf(bname) < 0) addr = base + ' (' + bname + ')';
    closeAddrSearch();
    if (!addr){ toast('주소를 읽지 못했어요. 직접 입력해 주세요', 'err'); return; }
    var input = addrInputFor(target);
    if (!input){ toast('주소를 넣을 칸을 찾지 못했어요. 다시 시도해 주세요', 'err'); return; }
    input.value = addr.slice(0, 120);
    inlineDraftSet(input);
    try { input.dispatchEvent(new Event('input', { bubbles: true })); } catch(e){}
    try { input.focus(); input.setSelectionRange(input.value.length, input.value.length); } catch(e){}
    toast('주소를 넣었어요. 저장을 누르면 반영돼요 · 동·호수는 덧붙여 주세요');
  }

  /* ================= 화면 보기 모드 · 인쇄 =================
     선택은 이 기기에 저장한다. PC 보기는 뷰포트를 1120px로 펴서
     모바일에서도 달력·공정표·공통정보를 넓게 본다. */
  var VIEW_KEY = 'hhauz:view-mode';

  function applyViewMode(){
    var html = document.documentElement;
    var meta = document.querySelector('meta[name="viewport"]');
    var mode = state.pcView;
    if (mode === true){
      html.setAttribute('data-view', 'pc');
      if (meta) meta.setAttribute('content', 'width=1120, initial-scale=1, viewport-fit=cover');
    } else if (mode === false){
      html.setAttribute('data-view', 'mobile');
      if (meta) meta.setAttribute('content', 'width=device-width, initial-scale=1, viewport-fit=cover');
    } else {
      html.removeAttribute('data-view');
      if (meta) meta.setAttribute('content', 'width=device-width, initial-scale=1, viewport-fit=cover');
    }
    var btns = document.querySelectorAll('[data-act="view-toggle"]');
    var pc = viewModeIsPc();
    for (var i = 0; i < btns.length; i++){
      btns[i].textContent = pc ? '모바일 보기' : 'PC 보기';
      btns[i].setAttribute('aria-pressed', String(pc));
      btns[i].setAttribute('title', pc ? '모바일 보기로 전환' : 'PC처럼 넓게 보기');
    }
  }

  /* 화면 이름 — 관리자는 `오하우 앱`, 고객·시공자도 같은 이름(· 시공자용)으로 통일(v40.32). */
  function syncBrandTitle(){
    var ttl = document.querySelector('.brandline .title');
    if (!ttl) return;
    /* v38.49 — 관리자 홈은 시안처럼 워드마크 `OHAU!`만. */
    if (state.tab === 'home' && !PARTNER_MODE && !CLIENT_MODE && state.canEdit && state.loaded){ ttl.textContent = BRAND.mark; return; }
    if (PARTNER_MODE){ ttl.textContent = BRAND.app + ' · 시공자용'; return; }
    if (CLIENT_MODE){ ttl.textContent = BRAND.app; return; }
    ttl.textContent = (state.canEdit || ADMIN_ENTRY) ? BRAND.admin : BRAND.app;
  }

  function viewModeIsPc(){
    if (state.pcView === true) return true;
    if (state.pcView === false) return false;
    return (window.innerWidth || 0) >= 900;
  }

  function setViewMode(mode){
    state.pcView = mode === 'pc' ? true : (mode === 'mobile' ? false : null);
    try {
      if (state.pcView === null) localStorage.removeItem(VIEW_KEY);
      else localStorage.setItem(VIEW_KEY, mode);
    } catch(e){}
    applyViewMode();
    var ov = document.getElementById('settingsOverlay');
    if (ov && !ov.hidden) ov.innerHTML = settingsSheetHTML();
    toast(mode === 'pc' ? 'PC 보기로 넓게 봅니다' : '모바일 보기로 돌아왔어요');
  }

  /* ================= 설정 시트 ================= */
  function settingsSheetHTML(){
    var pc = viewModeIsPc();
    var html = '<div class="sheet set-sheet" role="dialog" aria-label="설정">'
      + '<div class="set-head"><h2>설정</h2>'
      +   '<button type="button" class="addr-close" data-act="settings-close" aria-label="설정 닫기">✕</button></div>'
      + '<div class="set-sec"><b>보기 방식</b><p>휴대폰 화면에 맞추거나, PC처럼 넓게 봅니다.</p>'
      +   '<div class="set-row">'
      +     '<button type="button" class="btn sm' + (pc ? '' : ' primary') + '" data-act="set-view" data-view="mobile" aria-pressed="' + (!pc ? 'true' : 'false') + '">모바일 보기</button>'
      +     '<button type="button" class="btn sm' + (pc ? ' primary' : '') + '" data-act="set-view" data-view="pc" aria-pressed="' + (pc ? 'true' : 'false') + '">PC 보기</button>'
      +   '</div></div>'
      /* v39.80 — 홈 메뉴 타일을 꾹 눌러 끌어 바꾼 순서를 기본으로 되돌린다. */
      + '<div class="set-sec"><b>홈 메뉴 순서</b><p>홈에서 메뉴 타일을 꾹 누른 채 끌면 순서를 바꿀 수 있어요.</p>'
      +   '<div class="set-row"><button type="button" class="btn sm" data-act="home-tile-reset">기본 순서로 되돌리기</button></div></div>';
    if (state.canEdit && !PARTNER_MODE && !CLIENT_MODE){
      /* v39.69 — 회사 입금 계좌. 입금 안내(카톡·문자) 문구에 그대로 들어간다. */
      var cbank = state.companyBank || {};
      html += '<div class="set-sec"><b>회사 입금 계좌</b><p>입금 안내 카톡·문자에 이 계좌가 자동으로 들어갑니다.</p>'
        + '<form class="bankform" data-form="company-bank" novalidate>'
        +   '<div class="two">'
        +     '<label class="field"><span>은행명</span><input name="bankName" maxlength="40" autocomplete="off" placeholder="예: 국민은행" value="' + esc(cbank.bankName || '') + '"></label>'
        +     '<label class="field"><span>예금주</span><input name="accountHolder" maxlength="40" autocomplete="off" placeholder="예: ' + esc(BRAND.name) + '" value="' + esc(cbank.accountHolder || '') + '"></label>'
        +   '</div>'
        +   '<label class="field"><span>계좌번호</span><input name="accountNo" maxlength="40" inputmode="numeric" autocomplete="off" placeholder="예: 123456-01-234567" value="' + esc(cbank.accountNo || '') + '"></label>'
        +   '<div class="ed-actions" style="margin-top:4px">'
        +     '<button type="submit" class="btn primary sm">저장</button>'
        +     '<span class="ac-note bank-note">' + ((cbank.bankName || cbank.accountNo) ? '저장됨 · 안내 문구에 들어갑니다' : '계좌를 넣으면 안내 문구에 자동으로 들어갑니다') + '</span>'
        +   '</div>'
        + '</form></div>';
      html += '<div class="set-sec"><b>알림</b><p>이 기기의 새 소식 알림을 켜고 끕니다. 확인이 필요한 소식도 함께 보고, 언제든 바로 그 화면으로 갑니다.</p>'
        + '<div class="set-list">'
        +   '<button type="button" data-act="push-sheet">알림 설정 · 확인할 소식</button>'
        + '</div></div>';
      html += '<div class="set-sec"><b>자재 · 데이터</b><p>전체 자재 카탈로그를 조회하고 검색합니다.</p>'
        + '<div class="set-list">'
        +   '<button type="button" data-act="open-materials-from-settings">자재 라이브러리 열기</button>'
        + '</div></div>';
      html += '<div class="set-sec"><b>백업</b><p>현장·전체 자료를 파일로 내려받거나 되돌립니다.</p>'
        + '<div class="set-list">'
        +   '<button type="button" data-act="zip-backup">현장 백업 (ZIP)</button>'
        +   '<button type="button" data-act="export">JSON 백업</button>'
        +   '<button type="button" data-act="backup-all">전체 백업 (ZIP · 복구용)</button>'
        +   '<button type="button" class="restore" data-act="restore-backup">백업으로 복구</button>'
        + '</div></div>';
      /* v37 — 관리자 로그인은 14일이고, 잃어버린 기기는 여기서 한 번에 끊는다. */
      html += '<div class="set-sec"><b>보안</b><p>관리자 로그인은 14일 동안 유지됩니다. 폰을 잃어버렸거나 다른 기기를 끊으려면 아래를 누르세요. 이 기기는 그대로 남습니다.</p>'
        + '<div class="set-list">'
        +   '<button type="button" class="warn" data-act="revoke-tokens">모든 기기 로그아웃 (토큰 폐기)</button>'
        +   '<button type="button" data-act="logout">관리자 로그아웃 (편집 모드 끝내기)</button>'
        + '</div></div>';
    }
    html += aiKeySectionHTML();
    html += '<div class="set-sec"><b>앱 정보</b><p>' + esc(BRAND.app) + ' · 실시간 공유<br>자료는 누르는 즉시 저장됩니다.</p></div>';
    return html + '</div>';
  }

  function openSettings(){
    var ov = document.getElementById('settingsOverlay');
    if (!ov) return;
    ov.innerHTML = settingsSheetHTML();
    ov.hidden = false;
    document.body.classList.add('modal-open');
    /* v37.5 — 설정을 열 때 AI 키 상태를 서버에서 확인해 마스킹으로 보여 준다. */
    if (state.canEdit && !PARTNER_MODE && !CLIENT_MODE) loadAiKey(true);
  }

  function closeSettings(){
    var ov = document.getElementById('settingsOverlay');
    if (!ov) return;
    ov.hidden = true;
    ov.innerHTML = '';
    document.body.classList.remove('modal-open');
  }


  /* 인쇄 / PDF — 지금 보고 있는 화면을 그대로 인쇄한다(@media print).
     전체일정은 가로 A4로 넓게 편다. */
  /* 전체일정 인쇄 — A4 가로 한 장에 달력이 꽉 차도록 달력 행 높이(mm)를 계산한다.
     A4 가로(297×210mm)에서 위아래 여백 8mm씩, 머리글·요일줄을 뺀 나머지를 행 수로 나눈다. */
  function fitAgendaPrintRows(){
    var agenda = document.querySelector('.main .agenda') || document.querySelector('.agenda');
    var grid = agenda && agenda.querySelector('.cal-grid');
    if (!grid) return;
    var cells = grid.children.length;
    var rows = Math.max(1, Math.round((cells - 7) / 7)) || 5;
    /* A4 가로 194mm 안쪽: 머리글·요일줄 ≈ 20mm, 행 사이 간격 1mm씩을 빼고 남는 높이를 행 수로 나눈다. */
    var avail = 172;
    var h = Math.max(16, Math.min(32, Math.floor((avail - (rows - 1)) / rows)));
    document.documentElement.style.setProperty('--cal-row-h', h + 'mm');
    window.__agendaPrintRows = { rows: rows, rowH: h };
  }
  function printScreen(){
    var st = document.getElementById('printPageStyle');
    if (!st){ st = document.createElement('style'); st.id = 'printPageStyle'; document.head.appendChild(st); }
    st.textContent = state.tab === 'agenda'
      ? '@page{size:A4 landscape;margin:8mm}'
      : '@page{size:A4 portrait;margin:10mm}';
    if (state.tab === 'agenda') fitAgendaPrintRows();
    setTimeout(function(){ try { window.print(); } catch(e){} }, 80);
  }
  /* 브라우저 기본 인쇄(Ctrl+P)에서도 같은 높이로 맞춘다. */
  window.addEventListener('beforeprint', function(){ if (state.tab === 'agenda') fitAgendaPrintRows(); });

  /* ================= PDF 저장 =================
     화면을 그림으로 떠서 A4 여러 장으로 나눠 PDF 한 파일로 바로 내려받는다.
     필요한 도구(html2canvas · jsPDF)는 처음 누를 때만 CDN에서 불러오고,
     오프라인·차단으로 못 불러오면 자동으로 인쇄 창으로 넘긴다. */
  var PDF_LIB = {
    html2canvas: 'https://cdn.jsdelivr.net/npm/html2canvas@1.4.1/dist/html2canvas.min.js',
    jspdf: 'https://cdn.jsdelivr.net/npm/jspdf@2.5.1/dist/jspdf.umd.min.js'
  };
  var pdfLibLoading = {};
  function loadPdfScript(key){
    if (key === 'html2canvas' && window.html2canvas) return Promise.resolve();
    if (key === 'jspdf' && window.jspdf && window.jspdf.jsPDF) return Promise.resolve();
    if (pdfLibLoading[key]) return pdfLibLoading[key];
    pdfLibLoading[key] = new Promise(function(resolve, reject){
      var s = document.createElement('script');
      var timer = setTimeout(function(){ reject(apiError('PDF 도구를 불러오는 데 시간이 너무 오래 걸려요')); }, 9000);
      s.src = PDF_LIB[key];
      s.async = true;
      s.onload = function(){ clearTimeout(timer); resolve(); };
      s.onerror = function(){ clearTimeout(timer); reject(apiError('PDF 도구를 불러오지 못했어요')); };
      document.head.appendChild(s);
    }).catch(function(err){ delete pdfLibLoading[key]; throw err; });
    return pdfLibLoading[key];
  }

  /* 지금 보고 있는 화면의 이름 — 인쇄 시트 머리와 PDF 파일 이름에 함께 쓴다. */
  function pvScreenLabel(){
    var tab = state.tab || 'schedule';
    if (tab === 'schedule'){
      var sub = normSubTab(state.subTab);
      if (sub === 'as') return 'AS 접수';
      if (sub === 'changes') return '추가공사 · 변경';
      if (sub === 'payment') return '입금일정';
      if (sub === 'contract') return '계약서';
      return '공정표';
    }
    if (tab === 'agenda') return '전체일정';
    if (tab === 'finish') return '마감재 리스트';
    if (tab === 'proposal') return '고객 제안서';
    if (tab === 'estimate') return '견적서';
    if (tab === 'finance') return '현장별 손익';
    if (tab === 'company') return '사업 전체 손익';
    if (tab === 'contacts') return '거래처 · 담당자';
    if (tab === 'unpaid') return '미수금 · AS 현황';
    if (tab === 'materials') return '자재 라이브러리';
    return '화면 인쇄';
  }
  function pvFileLabel(){
    return pvScreenLabel().replace(/[\\/:*?"<>|·]/g, ' ').replace(/\s+/g, '').trim() || '화면';
  }
  function pdfFileName(){
    var tab = state.tab || 'schedule';
    var base = BRAND.name;
    if (tab === 'agenda'){
      var ag = pvSiteForAgenda();
      base = ag ? String(ag.name || '현장') : '전체현장';
    } else if (tab === 'company' || tab === 'contacts' || tab === 'unpaid' || tab === 'materials'){
      base = BRAND.name;
    } else {
      var site = currentSite();
      base = site ? String(site.name || '현장') : BRAND.name;
    }
    var safe = base.replace(/[\\/:*?"<>|]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) || '현장';
    return safe + '-' + pvFileLabel() + '-' + todayStr() + '.pdf';
  }

  /* ================= 인쇄 미리보기 =================
     인쇄를 누르면 OS 인쇄 창 전에 실제 A4 배치를 보여 준다.
     · 전체일정  : 현재 월 + 다음 월을 A4 가로 한 장에 담는다(연속 막대·색상·날짜).
     · 공정표    : 세로 A4 한 장(공정·기간·상태·시공담당·자재납품).
     · 그 밖 화면: 지금 화면을 A4 세로 문서로 옮겨 담고, 내용이 길면 페이지를 나눈다.
     미리보기·인쇄·PDF 저장이 모두 같은 시트를 쓰므로 셋의 결과가 어긋나지 않는다. */
  var PV_STEP = 0.15, PV_MIN = 0.25, PV_MAX = 2.5;
  var PV_MM_PX = 96 / 25.4;
  var PV_COMPANY_PERIOD = { all: '전체 기간', year: '년', q1: '1분기', q2: '2분기', q3: '3분기', q4: '4분기' };

  function pvSiteForAgenda(){
    if (!state.calSite || state.calSite === 'all') return null;
    for (var i = 0; i < state.sites.length; i++) if (state.sites[i].id === state.calSite) return state.sites[i];
    return null;
  }
  function pvMonthTitle(d){ return d.getFullYear() + '년 ' + (d.getMonth() + 1) + '월'; }
  function pvRangeText(months, anchor){
    var a = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
    if (months < 2) return pvMonthTitle(a);
    var b = new Date(a.getFullYear(), a.getMonth() + 1, 1);
    return pvMonthTitle(a) + ' – ' + pvMonthTitle(b);
  }
  function pvStampLabel(){
    var d = new Date();
    return d.getFullYear() + '.' + pad2(d.getMonth() + 1) + '.' + pad2(d.getDate());
  }
  /* 인쇄 칸은 좁다 — 긴 현장명은 첫 낱말(단지명)만 짧게 줄인다. */
  function pvShortName(name){
    var s = String(name || '').trim();
    if (!s) return '';
    if (s.length <= 9) return s;
    var head = s.split(/\s+/)[0];
    if (head.length >= 2 && head.length <= 9) return head;
    return s.slice(0, 8) + '…';
  }
  function pvCompanyPeriodText(){
    var y = state.companyYear || new Date().getFullYear();
    var p = state.companyPeriod || 'all';
    if (p === 'all') return '전체 기간';
    if (p === 'year') return y + '년';
    return y + '년 ' + (PV_COMPANY_PERIOD[p] || '');
  }

  /* 인쇄 시트의 옅은 색 — html2canvas 가 color-mix() 를 못 읽어 직접 섞는다. */
  function pvHex6(hex){
    var h = String(hex || '').replace('#', '');
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    return /^[0-9a-fA-F]{6}$/.test(h) ? h : '8A6A45';
  }
  function pvTint(hex, a){
    var h = pvHex6(hex);
    var r = parseInt(h.slice(0, 2), 16), g = parseInt(h.slice(2, 4), 16), b = parseInt(h.slice(4, 6), 16);
    var f = 1 - a;
    return 'rgb(' + Math.round(r * a + 255 * f) + ',' + Math.round(g * a + 255 * f) + ',' + Math.round(b * a + 255 * f) + ')';
  }
  function pvAlpha(hex, a){
    var h = pvHex6(hex);
    return 'rgba(' + parseInt(h.slice(0, 2), 16) + ',' + parseInt(h.slice(2, 4), 16) + ',' + parseInt(h.slice(4, 6), 16) + ',' + a + ')';
  }

  /* ---------- 전체일정 — 한 달치 달력(연속 막대) ---------- */
  /* 공정 하나가 시작일~종료일에 걸친 막대 하나다. 주 단위로 잘라 이어 붙이고,
     겹치면 아래 줄(lane)로 내려 서로 가리지 않는다(화면 달력과 같은 규칙). */
  function pvMonthGridHTML(anchor, opts){
    opts = opts || {};
    var y = anchor.getFullYear(), m = anchor.getMonth();
    var days = new Date(y, m + 1, 0).getDate();
    var lead = new Date(y, m, 1).getDay();
    var weeks = opts.rows || Math.ceil((lead + days) / 7);
    var sites = calSites();
    var oneSite = sites.length === 1;
    var monthStart = fmtDate(new Date(y, m, 1)), monthEnd = fmtDate(new Date(y, m, days));
    var all = [];
    for (var si = 0; si < sites.length; si++){
      var s = sites[si], list = loadTasks(s.id) || [];
      for (var ti = 0; ti < list.length; ti++){
        var t = list[ti] || {};
        var a = t.start || t.end, b = t.end || t.start;
        if (!a || !b) continue;
        if (b < a){ var tmp = a; a = b; b = tmp; }
        if (b < monthStart || a > monthEnd) continue;
        all.push({ site: s, task: t, a: a, b: b, stt: taskStatus(t) });
      }
    }
    var maxLanes = opts.compact ? 4 : 5;
    var laneStep = opts.compact ? 3.9 : 5.4;   /* mm */
    var barH = opts.compact ? 3.3 : 4.5;       /* mm */

    var html = '<div class="pv-cal' + (opts.compact ? ' compact' : '') + '">';
    html += '<div class="pv-wrow">';
    for (var w = 0; w < 7; w++){
      html += '<span class="pv-w' + (w === 0 ? ' sun' : (w === 6 ? ' sat' : '')) + '">' + CAL_WD[w] + '</span>';
    }
    html += '</div>';

    for (var wk = 0; wk < weeks; wk++){
      var dates = [], cells = '';
      var wStart = '', wEnd = '';
      for (var c = 0; c < 7; c++){
        var idx = wk * 7 + c, n = idx - lead + 1;
        if (n >= 1 && n <= days){
          var ds = fmtDate(new Date(y, m, n)), d = new Date(y, m, n);
          dates.push(ds);
          if (!wStart) wStart = ds;
          wEnd = ds;
          var wd = d.getDay(), hol = holidayName(ds);
          cells += '<div class="pv-day' + (wd === 0 ? ' sun' : (wd === 6 ? ' sat' : '')) + (hol ? ' hol' : '') + (ds === todayStr() ? ' today' : '') + '">'
            + '<span class="dn">' + n + '</span>'
            + (hol ? '<span class="pv-hol">' + esc(hol) + '</span>' : '')
            + '</div>';
        } else {
          dates.push('');
          cells += '<div class="pv-day out"></div>';
        }
      }

      var segs = [];
      if (wStart && wEnd){
        for (var k = 0; k < all.length; k++){
          var item = all[k];
          if (item.a > wEnd || item.b < wStart) continue;
          var sDate = item.a < wStart ? wStart : item.a;
          var eDate = item.b > wEnd ? wEnd : item.b;
          var sCol = dates.indexOf(sDate), eCol = dates.indexOf(eDate);
          if (sCol < 0 || eCol < 0 || eCol < sCol) continue;
          segs.push({ item: item, sCol: sCol, eCol: eCol, span: eCol - sCol + 1,
            contL: item.a < wStart, contR: item.b > wEnd });
        }
        segs.sort(function(x, z){
          if (x.sCol !== z.sCol) return x.sCol - z.sCol;
          return z.span - x.span;
        });
      }

      var laneEnds = [], bars = '', hidden = 0;
      for (var q = 0; q < segs.length; q++){
        var sg = segs[q], lane = -1;
        for (var li = 0; li < laneEnds.length; li++){
          if (laneEnds[li] < sg.sCol){ lane = li; break; }
        }
        if (lane < 0){ lane = laneEnds.length; laneEnds.push(-1); }
        laneEnds[lane] = sg.eCol;
        if (lane >= maxLanes){ hidden++; continue; }
        var tk = sg.item.task, stt = sg.item.stt;
        var tcol = calTaskColor(tk);
        var label = '<b>' + esc(tk.name || '') + '</b>' + (oneSite ? '' : '<em>' + esc(pvShortName(sg.item.site.name)) + '</em>');
        /* 칸 위치는 %·mm로 직접 잡는다 — 그리드 계산은 인쇄(PDF)에서 어긋나기 쉽다. */
        bars += '<div class="pv-bar' + (stt.key === 'done' ? ' done' : '') + '"'
          + ' style="left:' + (sg.sCol / 7 * 100).toFixed(4) + '%;width:' + (sg.span / 7 * 100).toFixed(4) + '%;'
          + 'top:' + (lane * laneStep).toFixed(2) + 'mm;height:' + barH + 'mm;'
          + 'background:' + pvTint(tcol, stt.key === 'done' ? 0.08 : 0.18) + ';border-left-color:' + tcol + '">'
          + '<span class="pv-bc">' + label + '</span></div>';
      }
      if (hidden){
        bars += '<div class="pv-bar more"><span class="pv-bc"><b>+ 이 주에 ' + hidden + '건 더</b></span></div>';
      }

      html += '<div class="pv-week">'
        + '<div class="pv-days">' + cells + '</div>'
        + '<div class="pv-bars">' + bars + '</div>'
        + '</div>';
    }
    return html + '</div>';
  }

  function pvCalendarHTML(months){
    var anchor = calAnchor();
    var oneSite = pvSiteForAgenda();
    var sites = calSites();
    var weekRows = 0;
    for (var ri = 0; ri < months; ri++){
      var rd = new Date(anchor.getFullYear(), anchor.getMonth() + ri, 1);
      var rn = Math.ceil((rd.getDay() + new Date(rd.getFullYear(), rd.getMonth() + 1, 0).getDate()) / 7);
      if (rn > weekRows) weekRows = rn;
    }
    var inner = '';
    for (var i = 0; i < months; i++){
      var d = new Date(anchor.getFullYear(), anchor.getMonth() + i, 1);
      var st = calMonthStats(d);
      inner += '<div class="pv-month">'
        + '<div class="pv-mtitle"><b>' + (d.getMonth() + 1) + '월</b><span>' + d.getFullYear() + '</span>'
        +   '<em>공정 ' + st.n + '개 · 현장 ' + st.sites + '곳</em></div>'
        + pvMonthGridHTML(d, { compact: months > 1, rows: weekRows })
        + '</div>';
    }
    return '<div class="pv-sheet pv-sheet-cal">'
      + '<div class="pv-sheet-head">'
      +   '<div class="pv-brand"><span class="mk">' + esc(BRAND.mark) + '</span><b>' + esc(oneSite ? oneSite.name : '전체 현장') + '</b>'
      +     (oneSite ? '<i>' + esc([oneSite.pyeong, oneSite.unit || oneSite.viewPin].filter(Boolean).join(' · ')) + '</i>' : '')
      +   '</div>'
      +   '<div class="pv-range">' + esc(pvRangeText(months, anchor)) + ' · 공정 달력</div>'
      + '</div>'
      + (sites.length > 1 ? pvTaskLegendHTML(months, sites) : '')
      + '<div class="pv-months ' + (months > 1 ? 'two' : 'one') + '">' + inner + '</div>'
      + '<div class="pv-sheet-foot"><span>' + esc(BRAND.name + ' · ' + BRAND.host) + '</span><span>' + pvStampLabel() + ' 기준</span></div>'
      + '</div>';
  }

  /* 막대 색은 공정 이름이 정한다(화면 달력과 같은 색 규칙). 범례도 공정 기준. */
  function pvTaskLegendHTML(months, sites){
    var anchor = calAnchor(), seen = {}, order = [];
    for (var i = 0; i < months; i++){
      var d = new Date(anchor.getFullYear(), anchor.getMonth() + i, 1);
      var last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
      for (var n = 1; n <= last; n++){
        var rows = calRows(fmtDate(new Date(d.getFullYear(), d.getMonth(), n)));
        for (var r = 0; r < rows.length; r++){
          var nm = String(rows[r].task.name || '').trim();
          if (!nm || seen[nm]) continue;
          seen[nm] = 1; order.push(nm);
        }
      }
    }
    if (!order.length) return '';
    var shown = order.slice(0, 10).map(function(nm){
      return '<span><i style="background:' + calTaskColor({ name: nm }) + '"></i>' + esc(nm) + '</span>';
    }).join('');
    if (order.length > 10) shown += '<span class="pv-lg-more">외 ' + (order.length - 10) + '</span>';
    return '<div class="pv-legend pv-legend-task">' + shown + '</div>';
  }

  /* ---------- 공정표 — 세로 A4 한 장 ---------- */
  function pvScheduleFiltered(tasks){
    var f = state.filter || 'all';
    if (f === 'all') return tasks;
    return tasks.filter(function(tk){
      if (f === 'done') return tk.done === true;
      if (f === 'late') return !tk.done && !!tk.end && todayStr() > tk.end;
      if (f === 'ready') return !tk.done && !!tk.start && todayStr() < tk.start;
      if (f === 'undated') return !tk.done && !tk.start && !tk.end;
      if (f === 'now'){
        var live = !tk.done;
        var crossing = !!(tk.start && tk.end && tk.start <= todayStr() && todayStr() <= tk.end);
        return live || crossing;
      }
      return true;
    });
  }
  function pvFilterLabel(){
    var f = state.filter || 'all';
    return { all: '', now: '오늘·진행중', done: '완료', late: '지연', ready: '예정', undated: '날짜 미정' }[f] || '';
  }

  function pvScheduleHTML(){
    var site = currentSite();
    if (!site) return '<div class="pv-sheet pv-sheet-sch"><div class="pv-sch-empty">인쇄할 현장을 먼저 골라 주세요.</div></div>';
    var allTasks = loadTasks(site.id) || [];
    var tasks = pvScheduleFiltered(allTasks).slice().sort(function(a, b){
      var sa = a.start || a.end || '9999-12-31';
      var sb = b.start || b.end || '9999-12-31';
      if (sa !== sb) return sa < sb ? -1 : 1;
      return 0;
    });
    var st = stats(site, allTasks);
    var rows = tasks.map(function(t, i){
      var s = taskStatus(t), who = calWorker(t);
      var per = (t.start || t.end) ? (fmtShort(t.start) + ' – ' + fmtShort(t.end) + ' · ' + durDays(t.start, t.end) + '일') : '기간 미정';
      var memo = String(t.memo || '').trim();
      var supplier = [t.supplierName, t.supplierTitle].filter(Boolean).join(' ');
      var supCell = '<span class="pv-dim">—</span>';
      if (supplier || t.supplierPhone){
        supCell = '<b>' + esc(supplier || '자재납품') + '</b>'
          + (t.supplierPhone ? '<span class="pv-sch-memo">' + esc(telDisplay(t.supplierPhone)) + '</span>' : '');
      }
      return '<tr>'
        + '<td class="n">' + pad2(i + 1) + '</td>'
        + '<td class="nm">' + esc(t.name) + (memo ? '<span class="pv-sch-memo">' + esc(memo.length > 90 ? memo.slice(0, 90) + '…' : memo) + '</span>' : '') + '</td>'
        + '<td class="per">' + esc(per) + '</td>'
        + '<td class="st"><span class="stb ' + s.key + '">' + s.label + '</span></td>'
        + '<td class="wk">' + (who.name || who.phone
            ? '<b>' + esc(who.name || '') + '</b>' + (who.phone ? '<span class="pv-sch-memo">' + esc(telDisplay(who.phone)) + '</span>' : '')
            : '<span class="pv-dim">—</span>') + '</td>'
        + '<td class="sup">' + supCell + '</td>'
        + '</tr>';
    }).join('');
    var filterNote = pvFilterLabel();
    return '<div class="pv-sheet pv-sheet-sch">'
      + '<div class="pv-sheet-head">'
      +   '<div class="pv-brand"><span class="mk">' + esc(BRAND.mark) + '</span><b>' + esc(site.name) + '</b>'
      +     '<i>' + esc([site.pyeong, site.unit || site.viewPin].filter(Boolean).join(' · ')) + '</i></div>'
      +   '<div class="pv-range">' + esc(periodText(site)) + '</div>'
      + '</div>'
      + '<div class="pv-sch-stats">'
      +   '<div><span>진행률</span><b>' + st.pct + '%</b></div>'
      +   '<div><span>완료</span><b>' + st.done + ' / ' + st.total + '</b></div>'
      +   '<div><span>' + esc(st.dd.label) + '</span><b>' + esc(st.dd.value) + '</b></div>'
      +   '<div><span>오늘 공정</span><b>' + st.todayCount + '</b></div>'
      +   (filterNote ? '<div><span>표시</span><b>' + esc(filterNote) + ' ' + tasks.length + '개</b></div>' : '')
      + '</div>'
      + (tasks.length
          ? '<table class="pv-sch-table"><thead><tr><th class="n">#</th><th class="nm">공정</th><th class="per">기간</th><th class="st">상태</th><th class="wk">시공담당</th><th class="sup">자재납품</th></tr></thead><tbody>' + rows + '</tbody></table>'
          : '<p class="pv-sch-empty">' + (allTasks.length ? '이 조건에 해당하는 공정이 없어요.' : '등록된 공정이 없어요.') + '</p>')
      + '<div class="pv-sheet-foot" style="margin-top:auto"><span>' + esc(BRAND.name + ' · ' + BRAND.host) + '</span><span>' + pvStampLabel() + ' 기준</span></div>'
      + '</div>';
  }


  /* ---------- 자재 라이브러리 — 지금 걸러진 목록을 표로 ---------- */
  function pvMaterialsHTML(){
    var rows = (typeof matRows === 'function') ? matRows('lib') : [];
    var s = (typeof matKindState === 'function') ? matKindState('lib') : {};
    var list = rows.slice(0, 200);
    var filt = [];
    if (s && s.q) filt.push('검색 “' + s.q + '”');
    if (s && s.cat && s.cat !== 'all') filt.push('분류 ' + s.cat);
    var body = '';
    for (var i = 0; i < list.length; i++){
      var m = list[i];
      var p = (typeof matNameParts === 'function') ? matNameParts(m) : { brand: m.brand || '', name: m.name || '' };
      body += '<tr>'
        + '<td class="c">' + esc(m.categoryLabel || m.category || '') + '</td>'
        + '<td class="b">' + esc(p.brand || '') + (m.series ? '<span class="pv-sch-memo">' + esc(m.series) + '</span>' : '') + '</td>'
        + '<td class="nm">' + esc(p.name || m.model || '') + '</td>'
        + '<td class="md">' + esc([m.model, m.spec].filter(Boolean).join(' · ')) + '</td>'
        + '<td class="sp">' + esc([m.colorName || '', m.material || ''].filter(Boolean).join(' · ')) + '</td>'
        + '</tr>';
    }
    return '<div class="pv-sheet pv-sheet-flow">'
      + '<div class="pv-fhead"><div class="pv-brand"><span class="mk">' + esc(BRAND.mark) + '</span><b>자재 라이브러리</b></div>'
      +   '<div class="pv-fmeta"><b>' + esc(filt.join(' · ') || '전체') + '</b><span>' + pvStampLabel() + ' 기준' + (rows.length ? ' · ' + rows.length.toLocaleString('ko-KR') + '종 중 ' + list.length + '종' : '') + '</span></div></div>'
      + '<div class="pv-fbody">'
      + (list.length
          ? '<table class="pv-mat-table"><thead><tr><th class="c">분류</th><th class="b">브랜드</th><th class="nm">제품</th><th class="md">모델 · 규격</th><th class="sp">색 · 재질</th></tr></thead><tbody>' + body + '</tbody></table>'
          : '<p class="pv-flow-empty">' + (rows.length ? '조건에 맞는 자재가 없어요.' : '자재 목록을 아직 불러오지 못했어요. 화면에서 목록을 연 뒤 다시 인쇄해 주세요.') + '</p>')
      + '</div>'
      + '<div class="pv-ffoot"><span>' + esc(BRAND.name + ' · ' + BRAND.host) + '</span><span class="pv-fpnum"></span></div>'
      + '</div>';
  }

  /* ---------- 그 밖 화면 — 화면을 A4 문서로 옮겨 담는다 ---------- */
  function pvFlowMetaHTML(){
    var tab = state.tab || 'schedule';
    var site = currentSite();
    var who = '';
    if (tab === 'company' || tab === 'contacts' || tab === 'unpaid') who = '전체 현장';
    else if (tab === 'finance' || tab === 'finish' || tab === 'proposal' || tab === 'agenda'){
      who = [site && site.name, site && site.pyeong].filter(Boolean).join(' · ');
    } else if (site){
      who = [site.name, site.pyeong].filter(Boolean).join(' · ');
    }
    var when = tab === 'company' ? pvCompanyPeriodText() : (pvStampLabel() + ' 기준');
    return '<div class="pv-fmeta">' + (who ? '<b>' + esc(who) + '</b>' : '') + '<span>' + esc(when) + '</span></div>';
  }

  /* 화면을 그대로 옮기되, 손으로 누르는 것(버튼·입력칸·스위치·필터)은 걷어 낸다.
     입력값은 글자로 바꿔 남기고, 체크박스는 ✓/빈칸으로 그린다. */
  function pvFlowCleanHTML(){
    var content = document.querySelector('.main .content') || document.getElementById('view');
    if (!content) return '<p class="pv-flow-empty">인쇄할 화면이 없어요.</p>';
    var clone = content.cloneNode(true);
    var kill = '.winbar,.addcard,.foot-tools,.foot,.icon-btn,.ic-btn,.task-acts,.cal-nav,.cal-today,.cal-seg,'
      + '.ag-filters,.modetabs,.syncbar,.notice,.share-row,.btn,.linkbtn,.jump,.si-copy,.si-copyall,.si-acts,.si-form,'
      + '.cf-banner,.cf-open,.adminsub,.as-tools,.as-more,.as-more-btn,.as-status,.as-pick,.as-tip,'
      + '.doc-pv-head,.doc-pv-loading,.doc-pv-title,.switchrow,.payadd,.paydel,.ac-status,.expadds,.ex-acts,.ex-cmp,.c-more,.pcall-go,.toolbar,.empty-filter,.sortbtn,.ed-actions,.fin-live,.fin-tools,.fx-tools,.as-sms,.as-notify,'
      + '.m4-more,.sugg,.suggs,.empty-cta,.hint,.fin-target-note,.pv-none,.cfilter,.cp-period-bar,form[data-form="contract"]';
    Array.prototype.forEach.call(clone.querySelectorAll(kill), function(n){
      if (n.parentNode) n.parentNode.removeChild(n);
    });
    Array.prototype.forEach.call(clone.querySelectorAll('input,textarea,select'), function(n){
      var tag = n.tagName;
      var cls = (n.className && typeof n.className === 'string') ? n.className : '';
      if (tag === 'INPUT' && (n.type === 'hidden' || n.type === 'file')){ n.remove(); return; }
      if (tag === 'INPUT' && (n.type === 'checkbox' || n.type === 'radio')){
        var chk = document.createElement('span');
        chk.className = 'pv-chk' + (n.checked ? ' on' : '');
        chk.textContent = n.checked ? '✓' : '';
        if (n.parentNode) n.parentNode.replaceChild(chk, n);
        return;
      }
      var v;
      if (tag === 'SELECT') v = (n.options && n.selectedIndex >= 0) ? String(n.options[n.selectedIndex].text || '') : '';
      else v = String(n.value == null ? '' : n.value);
      if (n.type === 'date' && v) v = v.replace(/-/g, '.');
      if (!v && /pay-memo/.test(cls)){ n.remove(); return; }
      var sp = document.createElement('span');
      if (/pay-memo/.test(cls)){
        sp.className = 'pv-flow-memo';
        sp.textContent = '메모 · ' + v;
      } else {
        sp.className = 'pv-flow-v' + (v ? '' : ' empty');
        sp.textContent = v;
        /* 금액칸이 비어 있으면 '원'만 남지 않게 한 줄로 '—'를 둔다. */
        if (!v && n.parentNode && n.parentNode.classList && n.parentNode.classList.contains('moneywrap')){
          var em = n.parentNode.querySelector('em');
          if (em && em.parentNode) em.parentNode.removeChild(em);
          sp.className = 'pv-flow-v dim';
          sp.textContent = '—';
        }
      }
      if (n.parentNode) n.parentNode.replaceChild(sp, n);
    });
    /* 미리보기가 비어 있는 계약서 카드(불러오기 전·PDF)는 인쇄지에서 뺀다. */
    Array.prototype.forEach.call(clone.querySelectorAll('.doc-pv-card'), function(card){
      if (!card.querySelector('img') && card.parentNode) card.parentNode.removeChild(card);
    });
    /* PDF 계약서는 인쇄에 iframe 이 찍히지 않는다 — 안내 줄로 바꾼다(사진 계약서는 그대로). */
    Array.prototype.forEach.call(clone.querySelectorAll('.ac-note,.fin-note'), function(n){
      if (/누르면|입력하면|자동 저장|눌러|다시 열|저장돼요/.test(n.textContent || '')) n.remove();
    });
    Array.prototype.forEach.call(clone.querySelectorAll('iframe'), function(n){
      var note = document.createElement('p');
      note.className = 'pv-flow-note';
      note.textContent = 'PDF 계약서 · 화면에서 [보기]로 확인할 수 있어요.';
      if (n.parentNode) n.parentNode.replaceChild(note, n);
    });
    /* 비어 버린 카드(남은 제목뿐)는 인쇄지에서 지운다. */
    Array.prototype.forEach.call(clone.querySelectorAll('section'), function(sec){
      var rich = sec.querySelector('table,tr,img,.crow,.asitem,.exp,.docrow,.payrow,.brow,.bz-chk,.pv-chk,.pv-flow-v,.doclist,.as-list,.bizlist,.mboard');
      if (!rich && sec.textContent.replace(/\s+/g, '').length < 24 && sec.parentNode) sec.parentNode.removeChild(sec);
    });
    return clone.innerHTML;
  }

  function pvFlowHTML(){
    return '<div class="pv-sheet pv-sheet-flow">'
      + '<div class="pv-fhead"><div class="pv-brand"><span class="mk">' + esc(BRAND.mark) + '</span><b>' + esc(pvScreenLabel()) + '</b></div>' + pvFlowMetaHTML() + '</div>'
      + '<div class="pv-fbody">' + pvFlowCleanHTML() + '</div>'
      + '<div class="pv-ffoot"><span>' + esc(BRAND.name + ' · ' + BRAND.host) + '</span><span class="pv-fpnum"></span></div>'
      + '</div>';
  }

  /* 긴 화면을 A4 세로 페이지로 나눈다. 카드(block)는 가능한 한 쪼개지 않고 통째로 다음 장으로 넘기고,
     카드 하나가 한 장보다 크면 그 안의 줄 단위로 나눈다. */
  function pvPaginateFlow(doc){
    var src = doc.querySelector('.pv-sheet-flow');
    if (!src) return;
    var fbody = src.querySelector('.pv-fbody');
    if (!fbody) return;
    var headHTML = src.querySelector('.pv-fhead') ? src.querySelector('.pv-fhead').outerHTML : '';
    var footHTML = src.querySelector('.pv-ffoot') ? src.querySelector('.pv-ffoot').outerHTML : '';
    var pages = [], curBody = null;

    function newPage(){
      var page = document.createElement('div');
      page.className = 'pv-sheet pv-sheet-flow pv-page';
      page.innerHTML = headHTML + '<div class="pv-fbody"></div>' + footHTML;
      doc.appendChild(page);
      pages.push(page);
      curBody = page.querySelector('.pv-fbody');
      return curBody;
    }
    function full(){ return curBody && curBody.scrollHeight > curBody.clientHeight + 1; }

    function splitChildren(node, depth){
      var shell = node.cloneNode(false);
      curBody.appendChild(shell);
      var kids = Array.prototype.slice.call(node.children);
      var placed = 0;
      for (var i = 0; i < kids.length; i++){
        var kid = kids[i];
        shell.appendChild(kid);
        if (full()){
          shell.removeChild(kid);
          if (!placed){
            if (shell.parentNode) shell.parentNode.removeChild(shell);
            return place(kid, depth + 1);
          }
          newPage();
          shell = node.cloneNode(false);
          curBody.appendChild(shell);
          shell.appendChild(kid);
          placed = 0;
        }
        placed++;
      }
      return true;
    }
    /* 표는 줄 경계에서 나누고, 페이지마다 머리행(thead)을 다시 붙인다. */
    function placeTable(table){
      var head = table.querySelector('thead');
      var body = table.querySelector('tbody');
      if (!body) return false;
      var rows = Array.prototype.slice.call(body.children);
      var shell = table.cloneNode(false);
      if (head) shell.appendChild(head.cloneNode(true));
      var tbody = document.createElement('tbody');
      shell.appendChild(tbody);
      curBody.appendChild(shell);
      var placed = 0;
      for (var i = 0; i < rows.length; i++){
        tbody.appendChild(rows[i]);
        if (full()){
          tbody.removeChild(rows[i]);
          if (!placed){
            tbody.appendChild(rows[i]);   /* 한 줄이 한 장보다 큼 — 그대로 둔다 */
          } else {
            newPage();
            shell = table.cloneNode(false);
            if (head) shell.appendChild(head.cloneNode(true));
            tbody = document.createElement('tbody');
            shell.appendChild(tbody);
            curBody.appendChild(shell);
            tbody.appendChild(rows[i]);
          }
          placed = 0;
        }
        placed++;
      }
      return true;
    }
    function place(node, depth){
      if (!curBody) newPage();
      if (node.tagName === 'TABLE') return placeTable(node);
      curBody.appendChild(node);
      if (!full()) return true;
      curBody.removeChild(node);
      if (!curBody.children.length){
        if (depth < 2 && node.children && node.children.length > 1) return splitChildren(node, depth);
        curBody.appendChild(node);
        newPage();
        return true;
      }
      newPage();
      curBody.appendChild(node);
      if (full()){
        curBody.removeChild(node);
        if (depth < 2 && node.children && node.children.length > 1) return splitChildren(node, depth);
        curBody.appendChild(node);
        newPage();
      }
      return true;
    }

    var blocks = Array.prototype.slice.call(fbody.children);
    for (var i = 0; i < blocks.length; i++) place(blocks[i], 0);
    if (src.parentNode) src.parentNode.removeChild(src);
    if (!pages.length) newPage();
    for (var p = 0; p < pages.length; p++){
      var num = pages[p].querySelector('.pv-fpnum');
      if (num) num.textContent = (p + 1) + ' / ' + pages.length;
    }
    doc.setAttribute('data-pages', String(pages.length));
  }

  function pvFinishHTML(){
    var site = currentSite();
    if (!site) return '<div class="pv-sheet pv-sheet-flow">현장을 먼저 골라 주세요.</div>';
    var raw = finishPaperHTML(site, proposalOf(site));
    return '<div class="pv-sheet pv-sheet-flow pv-sheet-fin" style="width:297mm;min-height:210mm;padding:10mm;background:#fff;box-sizing:border-box">' + raw + '</div>';
  }

  function pvProposalHTML(){
    var stack = document.querySelector('#view .pp-stack');
    if (!stack){
      var site = currentSite();
      if (!site) return '<div class="pv-sheet pv-sheet-flow">현장을 먼저 골라 주세요.</div>';
      return '<div class="pv-sheet pv-sheet-flow">제안서 화면에서 다시 열어 주세요.</div>';
    }
    var pgs = stack.querySelectorAll('.pp-page');
    if (!pgs.length) return '<div class="pv-sheet pv-sheet-flow">제안서 페이지가 없어요.</div>';
    var out = '<div class="pv-sheet pv-sheet-prop" style="width:297mm;background:transparent;box-shadow:none;padding:0;display:flex;flex-direction:column;gap:14px">';
    for (var i = 0; i < pgs.length; i++){
      var cl = pgs[i].cloneNode(true);
      cl.style.margin = '0';
      cl.style.boxShadow = '0 4px 18px rgba(0,0,0,.12)';
      out += cl.outerHTML;
    }
    out += '</div>';
    return out;
  }

  function pvModeForTab(){
    if (state.tab === 'agenda') return 'cal';
    if (state.tab === 'finish') return 'finish';
    if (state.tab === 'proposal') return 'proposal';
    if (state.tab === 'materials') return 'mat';
    if (state.tab === 'schedule' && normSubTab(state.subTab) === 'tasks' && currentSite()) return 'sch';
    return 'flow';
  }

  function pvSheetHTML(mode, months){
    if (mode === 'cal') return pvCalendarHTML(months);
    if (mode === 'sch') return pvScheduleHTML();
    if (mode === 'finish') return pvFinishHTML();
    if (mode === 'proposal') return pvProposalHTML();
    if (mode === 'mat') return pvMaterialsHTML();
    return pvFlowHTML();
  }

  /* 미리보기·인쇄·PDF가 함께 쓰는 문서 한 벌.
     페이지 나눔은 실제 배치(높이)를 재야 하므로, 화면에 붙인 뒤에 만든다. */
  function pvBuildDoc(parent, mode, months){
    var doc = document.createElement('div');
    doc.className = 'pv-doc' + (mode === 'cal' || mode === 'finish' || mode === 'proposal' ? ' pv-doc-land' : '');
    if (parent) parent.appendChild(doc);
    doc.innerHTML = pvSheetHTML(mode, months);
    if (mode === 'flow' || mode === 'mat') pvPaginateFlow(doc);
    if (mode === 'finish'){
      var fp = doc.querySelector('.fin-paper');
      if (fp) fp.style.display = 'block';
    }
    return doc;
  }

  function pvPagesHTML(){
    var docEl = document.querySelector('#pvStage .pv-doc');
    return docEl;
  }

  function openPrintPreview(opts){
    opts = opts || {};
    var mode = opts.mode || pvModeForTab();
    var months = mode === 'cal' ? (opts.months === 1 ? 1 : 2) : 1;
    state.pv = { mode: mode, months: months, zoom: 1, fit: true, portrait: (mode === 'sch' || mode === 'flow' || mode === 'mat') };
    var ov = document.getElementById('pvOverlay');
    if (!ov) return;
    histReplacePending = false;
    ov.hidden = false;
    document.body.classList.add('modal-open');
    pvRender();
    var vpEl = document.getElementById('pvViewport');
    if (vpEl) vpEl.scrollTop = 0, vpEl.scrollLeft = 0;
  }

  function closePrintPreview(){
    var ov = document.getElementById('pvOverlay');
    if (!ov || ov.hidden) return;
    ov.hidden = true;
    state.pv = null;
    var stage = document.getElementById('pvStage');
    if (stage) stage.innerHTML = '';
    if (isModalClosed()) document.body.classList.remove('modal-open');
    pvEndPrint();
  }

  function pvRender(){
    var stage = document.getElementById('pvStage');
    var pv = state.pv;
    if (!stage || !pv) return;
    stage.innerHTML = '';
    var docEl = pvBuildDoc(stage, pv.mode, pv.months);
    var seg = document.getElementById('pvSeg');
    if (seg){
      seg.classList.toggle('on', pv.mode === 'cal');
      var bs = seg.querySelectorAll('button');
      for (var i = 0; i < bs.length; i++) bs[i].classList.toggle('on', Number(bs[i].getAttribute('data-months')) === pv.months);
    }
    var sub = document.getElementById('pvSub');
    if (sub){
      if (pv.mode === 'cal') sub.textContent = 'A4 가로 · 1장 · ' + pvRangeText(pv.months, calAnchor());
      else if (pv.mode === 'sch') sub.textContent = 'A4 세로 · 공정표 1장';
      else if (pv.mode === 'finish') sub.textContent = 'A4 가로 · 마감재 리스트';
      else if (pv.mode === 'proposal'){
        var cntP = docEl.querySelectorAll('.pp-page').length || 1;
        sub.textContent = 'A4 가로 · 고객 제안서 ' + cntP + '장';
      } else if (pv.mode === 'mat') sub.textContent = 'A4 세로 · 자재 목록';
      else {
        var n = docEl.getAttribute('data-pages') || 1;
        sub.textContent = 'A4 세로 · ' + n + '장';
      }
    }
    pvApplyZoom(true);
  }

  /* 확대·축소 — 시트는 mm로 그린 실제 크기, 화면에는 scale로만 키운다. */
  function pvApplyZoom(refit){
    var pv = state.pv;
    if (!pv) return;
    var docEl = document.querySelector('#pvStage .pv-doc');
    var frame = document.getElementById('pvFrame');
    var vpEl = document.getElementById('pvViewport');
    if (!docEl || !frame || !vpEl) return;
    docEl.style.transform = 'none';
    var w = docEl.offsetWidth || (pv.portrait ? 794 : 1123);
    var h = docEl.offsetHeight || w;
    if (refit && pv.fit){
      var cs = getComputedStyle(vpEl) || {};
      var padX = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0);
      pv.zoom = clamp((Math.max(200, vpEl.clientWidth - padX - 8)) / w, 0.2, 1);
    }
    var z = clamp(pv.zoom, PV_MIN, PV_MAX);
    pv.zoom = z;
    docEl.style.transform = 'scale(' + z + ')';
    frame.style.width = Math.round(w * z) + 'px';
    frame.style.height = Math.round(h * z) + 'px';
    frame.style.marginTop = Math.max(0, Math.round((vpEl.clientHeight - h * z) / 2)) + 'px';
    var pct = document.getElementById('pvPct');
    if (pct) pct.textContent = Math.round(z * 100) + '%';
  }

  function pvZoomStep(step){
    var pv = state.pv;
    if (!pv) return;
    if (step === 'fit'){ pv.fit = true; pvApplyZoom(true); return; }
    var n = Number(step);
    pv.fit = false;
    pv.zoom = n ? clamp(Math.round((pv.zoom + n * PV_STEP) * 100) / 100, PV_MIN, PV_MAX) : 1;
    pvApplyZoom(false);
  }

  function pvSetMonths(n){
    var pv = state.pv;
    if (!pv || pv.mode !== 'cal') return;
    pv.months = n === 1 ? 1 : 2;
    pv.fit = true;
    pvRender();
    var vpEl = document.getElementById('pvViewport');
    if (vpEl) vpEl.scrollTop = 0;
  }

  /* 인쇄 — 문서를 인쇄 전용 루트로 옮겨 시트만, 시트가 잡은 여백 그대로 내보낸다. */
  function pvPreparePrint(){
    var stage = document.getElementById('pvStage');
    var root = document.getElementById('pvPrintRoot');
    var docEl = stage ? stage.querySelector('.pv-doc') : null;
    if (!docEl || !root) return false;
    var clone = docEl.cloneNode(true);
    clone.style.transform = '';
    root.innerHTML = '';
    root.appendChild(clone);
    root.hidden = false;
    var st = document.getElementById('printPageStyle');
    if (!st){ st = document.createElement('style'); st.id = 'printPageStyle'; document.head.appendChild(st); }
    var pv = state.pv || {};
    st.textContent = '@page{size:A4 ' + (pv.portrait ? 'portrait' : 'landscape') + ';margin:0}';
    document.body.classList.add('pv-printing');
    window.__pvInfo = { mode: pv.mode, months: pv.months, portrait: !!pv.portrait, pages: clone.querySelectorAll('.pv-page').length || 1 };
    var done = false;
    var finish = function(){
      if (done) return;
      done = true;
      window.removeEventListener('afterprint', finish);
      pvEndPrint();
    };
    window.addEventListener('afterprint', finish);
    setTimeout(finish, 60000);
    return true;
  }
  function pvEndPrint(){
    document.body.classList.remove('pv-printing');
    var root = document.getElementById('pvPrintRoot');
    if (root){ root.hidden = true; root.innerHTML = ''; }
    var st = document.getElementById('printPageStyle');
    if (st) st.textContent = '';
  }
  function pvDoPrint(){
    if (!pvPreparePrint()) return;
    setTimeout(function(){ try { window.print(); } catch(e){} }, 60);
  }
  window.__pvPreparePrint = pvPreparePrint;

  /* ================= PDF 저장 =================
     미리보기와 똑같은 시트를 그대로 담는다.
     · 화면 문서(flow) : 페이지마다 한 장
     · 전체일정·공정표·제안서 : 시트 한 장 = PDF 한 장
     · 마감재 리스트 : 표 줄 경계에서 나눠 여러 장(줄이 잘리지 않게) */
  function pvCanvasOpts(el){
    return {
      backgroundColor: '#ffffff', scale: 2, useCORS: true, logging: false,
      scrollX: 0, scrollY: 0,
      windowWidth: Math.max(el.scrollWidth || 0, document.documentElement.clientWidth || 0, 1280),
      windowHeight: Math.max(el.scrollHeight || 0, document.documentElement.clientHeight || 0, 1400)
    };
  }

  /* 마감재처럼 세로로 긴 가로 시트 — 표 줄 경계에서 자른다. */
  function pvSliceTallCanvas(canvas, sheetEl, pageW, pageH){
    var parts = [];
    var scale = canvas.width / Math.max(1, sheetEl.offsetWidth);
    var pageCssH = pageH * PV_MM_PX;
    var totalCss = sheetEl.offsetHeight;
    var rows = Array.prototype.slice.call(sheetEl.querySelectorAll('tr'));
    var sr = sheetEl.getBoundingClientRect();
    var tops = rows.map(function(tr){
      var r = tr.getBoundingClientRect();
      return { top: r.top - sr.top, bottom: r.bottom - sr.top };
    });
    var y = 0;
    while (y < totalCss - 2){
      var ideal = y + pageCssH;
      var cut = Math.min(totalCss, ideal);
      if (ideal < totalCss){
        var best = 0;
        for (var i = 0; i < tops.length; i++){
          if (tops[i].top > y + pageCssH * 0.25 && tops[i].top < ideal && tops[i].top > best) best = tops[i].top;
        }
        if (best) cut = best;
      }
      var yPx = Math.round(y * scale), hPx = Math.max(1, Math.round((cut - y) * scale));
      var part = document.createElement('canvas');
      part.width = canvas.width;
      part.height = hPx;
      var ctx = part.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, part.width, part.height);
      ctx.drawImage(canvas, 0, yPx, canvas.width, hPx, 0, 0, canvas.width, hPx);
      parts.push({ data: part.toDataURL('image/jpeg', 0.93), h: (cut - y) / PV_MM_PX });
      y = cut;
      if (parts.length > 30) break;
    }
    return parts;
  }

  async function pvExportPdf(docEl, mode){
    var landscape = (mode === 'cal' || mode === 'finish' || mode === 'proposal');
    var JsPDF = window.jspdf.jsPDF;
    var pdf = new JsPDF({ orientation: landscape ? 'landscape' : 'portrait', unit: 'mm', format: 'a4', compress: true });
    var pageW = landscape ? 297 : 210, pageH = landscape ? 210 : 297;
    var targets;
    if (mode === 'flow' || mode === 'mat') targets = Array.prototype.slice.call(docEl.querySelectorAll('.pv-page'));
    else if (mode === 'proposal') targets = Array.prototype.slice.call(docEl.querySelectorAll('.pp-page'));
    else {
      var sh = docEl.querySelector('.pv-sheet');
      targets = sh ? [sh] : [];
    }
    if (!targets.length) throw apiError('저장할 화면이 없어요');
    var first = true, total = 0;
    for (var i = 0; i < targets.length; i++){
      var el = targets[i];
      var canvas = await window.html2canvas(el, pvCanvasOpts(el));
      if (mode === 'finish' && el.offsetHeight > pageH * PV_MM_PX * 1.02){
        var parts = pvSliceTallCanvas(canvas, el, pageW, pageH);
        for (var s = 0; s < parts.length; s++){
          if (!first) pdf.addPage();
          first = false;
          pdf.addImage(parts[s].data, 'JPEG', 0, 0, pageW, parts[s].h);
          total++;
        }
        continue;
      }
      if (!first) pdf.addPage();
      first = false;
      var k = Math.min(pageW / canvas.width, pageH / canvas.height);
      var w = canvas.width * k, h = canvas.height * k;
      pdf.addImage(canvas.toDataURL('image/jpeg', 0.94), 'JPEG', (pageW - w) / 2, (pageH - h) / 2, w, h);
      total++;
    }
    window.__pdfInfo = { mode: mode, pages: total, landscape: landscape };
    return pdf;
  }

  /* 탭 바의 `PDF 저장` — 미리보기를 열지 않고도 지금 화면과 똑같은 PDF를 만든다. */
  async function savePagePdf(){
    if (state.pdfBusy) return;
    state.pdfBusy = true;
    var mode = pvModeForTab();
    var months = mode === 'cal' ? (state.pv && state.pv.months === 1 ? 1 : 2) : 1;
    var host = null;
    try {
      toast('PDF로 저장하는 중…', null, 20000);
      await Promise.all([loadPdfScript('html2canvas'), loadPdfScript('jspdf')]);
      if (!window.html2canvas || !(window.jspdf && window.jspdf.jsPDF)) throw apiError('PDF 도구를 불러오지 못했어요');
      host = document.createElement('div');
      host.className = 'pv-offscreen';
      document.body.appendChild(host);
      var docEl = pvBuildDoc(host, mode, months);
      await new Promise(function(r){ setTimeout(r, 80); });
      var pdf = await pvExportPdf(docEl, mode);
      pdf.save(pdfFileName());
      toast('PDF로 저장했어요 · ' + pdfFileName(), null, 4200);
    } catch(err){
      toast((err && err.message ? err.message : 'PDF 저장을 못 했어요') + ' · 인쇄 창으로 열게요', null, 4200);
      setTimeout(function(){ try { window.print(); } catch(e){} }, 500);
    } finally {
      if (host && host.parentNode) host.parentNode.removeChild(host);
      state.pdfBusy = false;
    }
  }

  /* 미리보기 안 `PDF 저장` — 지금 보고 있는 그 시트를 저장한다. */
  async function pvSavePdf(){
    if (state.pdfBusy) return;
    var pv = state.pv || {};
    var docEl = document.querySelector('#pvStage .pv-doc');
    if (!docEl) return;
    state.pdfBusy = true;
    var prevTransform = docEl.style.transform;
    try {
      toast('PDF로 저장하는 중…', null, 20000);
      await Promise.all([loadPdfScript('html2canvas'), loadPdfScript('jspdf')]);
      if (!window.html2canvas || !(window.jspdf && window.jspdf.jsPDF)) throw apiError('PDF 도구를 불러오지 못했어요');
      docEl.style.transform = 'none';
      var pdf = await pvExportPdf(docEl, pv.mode || 'flow');
      docEl.style.transform = prevTransform;
      pdf.save(pdfFileName());
      toast('PDF로 저장했어요 · ' + pdfFileName(), null, 4200);
    } catch(err){
      docEl.style.transform = prevTransform;
      toast((err && err.message ? err.message : 'PDF 저장을 못 했어요') + ' · 인쇄 창으로 열게요', null, 4200);
      setTimeout(function(){ try { window.print(); } catch(e){} }, 500);
    } finally {
      state.pdfBusy = false;
    }
  }

  /* 미리보기 안 드래그로 화면 옮기기(확대했을 때 세밀 확인). */
  function pvBindPan(){
    var vpEl = document.getElementById('pvViewport');
    if (!vpEl || vpEl.getAttribute('data-pan') === '1') return;
    vpEl.setAttribute('data-pan', '1');
    var drag = null;
    vpEl.addEventListener('pointerdown', function(e){
      if (e.button && e.button !== 0) return;
      drag = { x: e.clientX, y: e.clientY, l: vpEl.scrollLeft, t: vpEl.scrollTop };
      vpEl.classList.add('panning');
    });
    vpEl.addEventListener('pointermove', function(e){
      if (!drag) return;
      vpEl.scrollLeft = drag.l - (e.clientX - drag.x);
      vpEl.scrollTop = drag.t - (e.clientY - drag.y);
    });
    var end = function(){ drag = null; vpEl.classList.remove('panning'); };
    vpEl.addEventListener('pointerup', end);
    vpEl.addEventListener('pointercancel', end);
    vpEl.addEventListener('pointerleave', end);
  }

  /* ================= 날짜·시각 표기 ================= */
  function fmtStamp(iso){
    if (!iso) return '';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    return d.getFullYear() + '.' + pad2(d.getMonth() + 1) + '.' + pad2(d.getDate())
      + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }

  /* ================= 추가공사·변경 (고객 손가락 서명) ================= */
  function changesOf(site){
    return (site && Array.isArray(site.changes)) ? site.changes : [];
  }
  function changeTotalOf(site){
    var list = changesOf(site), t = 0;
    for (var i = 0; i < list.length; i++) if (list[i].approved) t += Number(list[i].amount) || 0;
    return t;
  }
  function changeApprovedCount(site){
    var list = changesOf(site), n = 0;
    for (var i = 0; i < list.length; i++) if (list[i].approved) n++;
    return n;
  }
  /* 아직 고객 서명(합의) 전인 추가공사 — 매출에는 넣지 않고, 손익정산에 '예상'으로만 보여 준다. */
  function changePendingOf(site){
    var list = changesOf(site), total = 0, count = 0;
    for (var i = 0; i < list.length; i++){
      if (!list[i].approved){
        total += Number(list[i].amount) || 0;
        count++;
      }
    }
    return { total: total, count: count };
  }
  function changeBadgeHTML(c){
    if (c.approved) return '<span class="donebadge">합의 완료</span>';
    return '<span class="waitbadge">⏳ 고객 확인 대기</span>';
  }
  function changeMetaHTML(c, noDate){
    /* v40.06 — 관리자 카드는 등록일·부가세를 카드 윗줄에 보이므로 여기서는 뺀다(noDate). */
    var html = '<div class="chg-meta">' + (noDate ? '' : '<span>등록 ' + fmtFull(c.date) + '</span>'
      + '<span>' + (c.vatIncluded !== false ? '부가세 포함' : '부가세 별도') + '</span>');
    if (c.approved) html += '<span>' + esc(c.approvedBy || '고객') + ' 서명 · ' + esc(fmtStamp(c.approvedAt)) + '</span>';
    /* v38.27 — 합의된 추가공사 금액이 통장에 들어왔는지도 한 줄로 남긴다(미수금 계산에 쓰인다).
       v38.28 — 관리자 화면에만. 고객·시공자 화면에는 돈이 들어왔는지를 보여 주지 않는다(서버도 paid 를 보내지 않는다). */
    if (c.approved && state.canEdit && !PARTNER_MODE && !CLIENT_MODE){
      html += '<span class="chg-paid">' + (c.paid ? '입금 확인 · ' + esc(fmtStamp(c.paidAt)) : '입금 확인 전') + '</span>';
    }
    html += '</div>';
    return html;
  }
  function changeSigHTML(c){
    if (!c.approved || !c.sig) return '';
    return '<div class="chg-sig"><img src="/api/photo?kind=signature&id=' + encodeURIComponent(c.sig) + '" alt="고객 서명 이미지" loading="lazy" decoding="async">'
      + '<div class="cs-t"><b>' + esc(c.approvedBy || '고객') + '</b> 고객 서명<br>'
      + esc(fmtStamp(c.approvedAt)) + '<br>합의 완료 · 수정 잠금</div></div>';
  }

  function changeFormHTML(site, ch){
    var c = ch || (state.changeEdit === 'new' && state.chgPrefill ? state.chgPrefill : {});
    if (ch) state.chgPrefill = null;
    var vat = c.vatIncluded !== false;
    return '<form class="chg-form expform" data-form="change" data-site-id="' + esc(site.id) + '" data-id="' + esc(c.id || '') + '" novalidate>'
      + '<div class="etitle">' + (ch ? '추가공사 수정' : '추가공사·변경 등록') + '<span class="tag">관리자 전용</span></div>'
      + '<label class="field"><span>항목명</span><input name="title" maxlength="60" autocomplete="off" placeholder="예: 주방 상부장 추가" value="' + esc(c.title || '') + '"></label>'
      + '<label class="field"><span>상세 내용 <em>선택</em></span><textarea name="detail" rows="3" maxlength="600" placeholder="변경 범위·자재·사유 등">' + esc(c.detail || '') + '</textarea></label>'
      + '<div class="two">'
      +   '<label class="field"><span>추가 금액</span><span class="moneywrap"><input class="chg-amount" name="amount" inputmode="numeric" autocomplete="off" placeholder="0" value="' + (c.amount ? esc(moneyText(c.amount)) : '') + '"><em>원</em></span></label>'
      +   '<label class="field"><span>등록일</span><input type="date" name="date" value="' + esc(c.date || todayStr()) + '"></label>'
      + '</div>'
      + '<label class="switchrow"><span class="sw' + (vat ? ' on' : '') + '"><input type="checkbox" name="vatIncluded"' + (vat ? ' checked' : '') + '><i></i></span>'
      +   '<span class="swtext"><b>' + (vat ? '부가세 포함 금액' : '부가세 별도 금액') + '</b><em>끄면 부가세 별도 금액으로 표시됩니다.</em></span></label>'
      + '<div class="ed-actions">'
      +   '<button type="submit" class="btn primary sm">' + (ch ? '수정 저장' : '등록') + '</button>'
      +   '<button type="button" class="btn ghost sm" data-act="chg-cancel">취소</button>'
      + '</div>'
      + '</form>';
  }

    /* ================= 추가견적 (계약관리 > 추가공사·변경) =================
     v40.47 — 기존 추가공사 데이터(site.changes)와 서명·계약금액 연동은 그대로 두고
     화면 양식만 추가견적 시안(#39288)으로 바꾼다: 3서브탭 · 필터칩 · 수량 스텝퍼 ·
     하단 2열 합계 · 임시저장/추가견적 확정. 견적서(estimates)와는 연동하지 않는다. */
  function chgKindOf(c){
    var a = Number(c.amount) || 0;
    if (a < 0) return '삭제';
    var t = String(c.title || '') + ' ' + String(c.detail || '');
    if (/변경|교체|변경분/.test(t)) return '변경';
    return '추가';
  }
  function chgIncluded(c){
    return !(state.chgInc && state.chgInc[c.id] === false);
  }
  function chgQtyOf(c){
    var q = state.chgQty && state.chgQty[c.id];
    return (q > 0) ? q : 1;
  }
  function chgRowAmount(c){
    return (Number(c.amount) || 0) * chgQtyOf(c);
  }
  function chgBaseOf(site){
    if (typeof financeOf === 'function'){
      var f = financeOf(site);
      if (f && Number(f.baseRevenue) > 0) return Number(f.baseRevenue);
    }
    var fin = (site && site.finance) || {};
    return Number(fin.contractTotal) || 0;
  }
  function chgNums(site){
    var list = changesOf(site);
    var base = chgBaseOf(site);
    var add = 0, appr = 0, pend = 0, addSupply = 0, cnt = 0;
    for (var i = 0; i < list.length; i++){
      var c = list[i];
      if (!chgIncluded(c)) continue;
      cnt++;
      var a = chgRowAmount(c);
      var incl = c.vatIncluded !== false ? a : Math.round(a * 1.1);
      var sup = c.vatIncluded !== false ? Math.round(a / 1.1) : a;
      add += incl; addSupply += sup;
      if (c.approved) appr += incl; else pend += incl;
    }
    var finalTotal = base + add;
    var supply = Math.round(base / 1.1) + addSupply;
    return { base: base, add: add, approved: appr, pending: pend, count: cnt,
      final: finalTotal, supply: supply, vat: finalTotal - supply };
  }

  function chgRowHTML(site, c, idx){
    var kind = chgKindOf(c);
    var amt = chgRowAmount(c);
    var q = chgQtyOf(c);
    var open = state.chgOpen === c.id;
    var confirming = state.confirmDelChange === c.id;
    var badge = kind === '삭제' ? 'del' : kind === '변경' ? 'mod' : 'add';
    var html = '<div class="cg-row' + (c.approved ? ' ok' : '') + (chgIncluded(c) ? '' : ' off') + (open ? ' menu' : '') + '" data-id="' + esc(c.id) + '">'
      + '<button type="button" class="cg-ck' + (chgIncluded(c) ? ' on' : '') + '" data-act="chg-inc" data-id="' + esc(c.id) + '" aria-pressed="' + chgIncluded(c) + '" aria-label="합계 포함">' + (chgIncluded(c) ? '✓' : '') + '</button>'
      + '<div class="cg-n"><b>' + esc(c.title) + '</b>' + (c.detail ? '<em>' + esc(c.detail) + '</em>' : '<em>' + esc(fmtFull(c.date)) + ' 등록 · ' + (c.vatIncluded !== false ? '부가세 포함' : '부가세 별도') + '</em>') + '</div>'
      + '<span class="cg-badge ' + badge + '">' + kind + '</span>'
      + '<div class="cg-r2"><span class="cg-u">식</span>'
      + (c.approved
        ? '<span class="cg-lock">서명 완료</span>'
        : '<div class="cg-step">'
          + '<button type="button" data-act="chg-qty" data-id="' + esc(c.id) + '" data-step="-1" aria-label="수량 줄이기">−</button>'
          + '<span>' + (q % 1 ? q.toFixed(1) : q) + '</span>'
          + '<button type="button" data-act="chg-qty" data-id="' + esc(c.id) + '" data-step="1" aria-label="수량 늘리기">＋</button>'
          + '</div>')
      + '<span class="cg-p">' + moneyText(c.amount) + '</span>'
      + '<span class="cg-a' + (amt < 0 ? ' neg' : '') + '">' + (amt < 0 ? '-' : '') + moneyText(Math.abs(amt)) + '<u>원</u></span></div>'
      + '<button type="button" class="cg-more' + (open ? ' on' : '') + '" data-act="chg-open" data-id="' + esc(c.id) + '" aria-label="상세">⋮</button>'
      + '</div>';
    if (open){
      html += '<div class="cg-det">'
        + '<div class="cg-dmeta"><span>등록 ' + esc(fmtFull(c.date)) + '</span><span>' + (c.vatIncluded !== false ? '부가세 포함' : '부가세 별도') + '</span>'
        + (c.approved ? '<span>' + esc(c.approvedBy || '고객') + ' 서명 · ' + esc(fmtStamp(c.approvedAt)) + '</span>' : '<span>고객 확인 대기</span>')
        + (c.approved && state.canEdit ? '<span>' + (c.paid ? '입금 확인 · ' + esc(fmtStamp(c.paidAt)) : '입금 확인 전') + '</span>' : '')
        + '</div>'
        + changeSigHTML(c)
        + '<div class="cg-dacts">'
        + (c.approved
          ? '<span class="hint" style="margin:0;padding:5px 9px">서명 확정 · 수정 불가</span>'
            + (c.paid
              ? '<button type="button" class="btn ghost sm" data-act="chg-paid" data-id="' + esc(c.id) + '" data-paid="0">입금 확인 취소</button>'
              : '<button type="button" class="btn primary sm" data-act="chg-paid" data-id="' + esc(c.id) + '" data-paid="1">입금 확인</button>')
          : (confirming
            ? '<button type="button" class="btn danger sm" data-act="chg-del-confirm" data-id="' + esc(c.id) + '">삭제</button>'
              + '<button type="button" class="btn ghost sm" data-act="chg-del-cancel">취소</button>'
            : '<button type="button" class="btn primary sm" data-act="sign-open" data-id="' + esc(c.id) + '">확인 및 서명</button>'
              + '<button type="button" class="btn sm" data-act="chg-edit" data-id="' + esc(c.id) + '">수정</button>'
              + '<button type="button" class="btn ghost sm" data-act="chg-del-ask" data-id="' + esc(c.id) + '">삭제</button>'))
        + '</div></div>';
    }
    return html;
  }

  function chgHistoryHTML(site){
    var list = changesOf(site).slice().sort(function(a, b){
      var da = String(a.date || ''), db = String(b.date || '');
      if (da === db) return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
      return db.localeCompare(da);
    });
    if (!list.length) return '<p class="as-empty">아직 추가견적 이력이 없어요.</p>';
    var rows = list.map(function(c){
      var k = chgKindOf(c);
      var amt = Number(c.amount) || 0;
      return '<div class="cg-hrow">'
        + '<span class="cg-hd">' + esc(fmtFull(c.date)) + '</span>'
        + '<span class="cg-badge ' + (k === '삭제' ? 'del' : k === '변경' ? 'mod' : 'add') + '">' + k + '</span>'
        + '<div class="cg-hn"><b>' + esc(c.title) + '</b><em>' + (c.detail ? esc(c.detail) : (c.vatIncluded !== false ? '부가세 포함' : '부가세 별도')) + '</em></div>'
        + '<span class="cg-ha' + (amt < 0 ? ' neg' : '') + '">' + (amt > 0 ? '+' : '') + moneyText(amt) + '원</span>'
        + '<span class="cg-hst ' + (c.approved ? 'ok' : 'wait') + '">' + (c.approved ? '합의' : '대기') + '</span>'
        + '</div>';
    }).join('');
    var n = chgNums(site);
    return '<div class="cg-hist">' + rows
      + '<div class="cg-htot"><span>합의 <b>' + moneyText(n.approved) + '원</b> · 대기 <b>' + moneyText(n.pending) + '원</b></span>'
      + '<b>변경 후 ' + moneyText(n.final) + '원</b></div></div>';
  }

  function chgCompareHTML(site){
    var list = changesOf(site);
    var n = chgNums(site);
    var rows = list.map(function(c){
      var amt = chgRowAmount(c);
      return '<tr><td>' + esc(c.title) + '</td><td class="r">' + (amt > 0 ? '+' : '') + moneyText(amt) + '</td>'
        + '<td class="r ' + (c.approved ? 'pos' : '') + '">' + (c.approved ? '합의' : '대기') + '</td></tr>';
    }).join('');
    return '<div class="cg-cmp">'
      + '<div class="est-tablewrap"><table class="est-table"><thead><tr><th>추가·변경 항목</th><th class="r">금액(부가세 포함)</th><th class="r">상태</th></tr></thead>'
      + '<tbody>' + (rows || '<tr><td colspan="3" class="cg-none">아직 추가견적이 없습니다</td></tr>') + '</tbody>'
      + '<tfoot><tr><th>합계</th><th class="r">' + (n.add > 0 ? '+' : '') + moneyText(n.add) + '</th><th class="r"></th></tr></tfoot></table></div>'
      + '<div class="cg-cmp3">'
      + '<div><i>기존 계약금액</i><b>' + moneyText(n.base) + '원</b></div>'
      + '<div><i>추가·변경금액(합의 ' + moneyText(n.approved) + ' · 대기 ' + moneyText(n.pending) + ')</i><b class="pos">' + (n.add > 0 ? '+' : '') + moneyText(n.add) + '원</b></div>'
      + '<div class="on"><i>변경 후 총 계약금액</i><b>' + moneyText(n.final) + '원</b></div>'
      + '</div></div>';
  }

  function changesAdminHTML(site){
    var list = changesOf(site);
    var n = chgNums(site);
    if (!state.chgSub) state.chgSub = 'edit';
    if (state.chgFilter === undefined) state.chgFilter = '';
    var sub = state.chgSub;
    var kindCounts = { '': list.length, '추가': 0, '변경': 0, '삭제': 0 };
    for (var i = 0; i < list.length; i++) kindCounts[chgKindOf(list[i])]++;
    var html = '<section class="changes uc-page cg" id="sec-changes">';

    /* 상단 요약 — 기존 계약금액 / 추가·변경 / 변경 후 총액 */
    html += '<div class="cg-hero">'
      + '<div class="cg-hero-l"><div class="cg-hero-top"><b>' + esc(site.name || '현장') + '</b><span class="cg-pill">추가견적</span></div>'
      + '<div class="cg-hero-meta">' + (site.pyeong ? esc(site.pyeong) + ' · ' : '') + '계약관리 > 추가견적'
      + (state.canEdit ? ' · 관리자 작성' : ' · 고객 서명') + '</div>'
      + '<div class="cg-hero-meta">' + (list.length ? '등록 ' + esc(fmtFull(list[list.length - 1].date)) : '아직 등록된 항목 없음') + '</div></div>'
      + '<div class="cg-hero-r">'
      + '<div class="hr"><span>기존 계약금액</span><b>' + moneyText(n.base) + '<u>원</u></b></div>'
      + '<div class="hr"><span>추가·변경금액</span><b class="' + (n.add < 0 ? 'neg' : 'pos') + '">' + (n.add > 0 ? '+' : '') + moneyText(n.add) + '<u>원</u></b></div>'
      + '<div class="hr total"><span>변경 후 총 계약금액</span><b>' + moneyText(n.final) + '<u>원</u></b></div>'
      + '<div class="hr-sub"><span>합의 ' + moneyText(n.approved) + ' · 대기 ' + moneyText(n.pending) + '</span>'
      + (n.count ? '<em class="es-band ' + (n.pending ? 'low' : 'ok') + '">' + (n.pending ? '서명 대기' : '합의 완료') + '</em>'
        : '<em class="es-band">등록된 추가견적이 없습니다</em>') + '</div></div></div>';

    /* 내부 3서브탭 */
    html += '<div class="cg-subtabs">'
      + [['edit', '추가·변경견적'], ['history', '변경이력'], ['compare', '최종금액 비교']].map(function(t){
        return '<button type="button" class="cg-sub' + (sub === t[0] ? ' on' : '') + '" data-act="chg-sub" data-sub="' + t[0] + '">' + t[1] + '</button>';
      }).join('') + '</div>';

    if (sub === 'history') return html + chgHistoryHTML(site) + '</section>';
    if (sub === 'compare') return html + chgCompareHTML(site) + '</section>';

    /* 필터 칩 */
    html += '<div class="cg-chips">'
      + [['', '전체'], ['추가', '추가'], ['변경', '변경'], ['삭제', '삭제']].map(function(k){
        return '<button type="button" class="cg-chip' + ((state.chgFilter || '') === k[0] ? ' on' : '') + '" data-act="chg-filter" data-f="' + k[0] + '">'
          + k[1] + '<em>' + (kindCounts[k[0]] || 0) + '</em></button>';
      }).join('') + '</div>';

    /* 등록·수정 폼 (기존 폼 그대로) */
    if (state.canEdit && state.changeEdit === 'new') html += changeFormHTML(site, null);
    else if (state.canEdit && state.changeEdit && list.some(function(c){ return c.id === state.changeEdit; })){
      html += changeFormHTML(site, list.filter(function(c){ return c.id === state.changeEdit; })[0]);
    }

    /* 표 */
    var shown = list.filter(function(c){ return !state.chgFilter || chgKindOf(c) === state.chgFilter; });
    html += '<div class="cg-table">'
      + '<div class="cg-hrow2"><span></span><span>품목 / 상세내용</span><span>구분</span><span>단위</span><span>수량</span><span>단가</span><span>금액</span><span></span></div>'
      + shown.map(function(c, idx){ return chgRowHTML(site, c, idx); }).join('')
      + (shown.length ? '' : '<p class="cg-none">' + (state.chgFilter ? esc(state.chgFilter) + ' 항목이 없습니다' : '추가·변경할 항목을 등록해 보세요') + '</p>')
      + '</div>';

    /* 액션 */
    if (state.canEdit){
      var copySrc = state.chgOpen || (list.length ? list[list.length - 1].id : '');
      html += '<div class="cg-acts">'
        + '<button type="button" class="cg-a-add" data-act="chg-add">＋ 품목 추가</button>'
        + '<button type="button" class="cg-a-copy" data-act="chg-copy" data-id="' + esc(copySrc) + '">복사 추가</button>'
        + '<button type="button" class="cg-a-sign" data-act="chg-confirm">고객 서명 · 확정</button>'
        + '</div>';
      html += '<label class="cg-memo"><span>변경 사유 / 메모</span>'
        + '<input class="no-box" id="chgMemo" value="' + esc(state.chgMemo || '') + '" placeholder="적으면 새 항목의 상세내용에 들어갑니다."></label>';
    }

    /* 하단 2열 합계 */
    html += '<div class="cg-sum2">'
      + '<div class="cs2"><div class="r"><span>기존 계약금액</span><b>' + moneyText(n.base) + '원</b></div>'
      + '<div class="r"><span>추가·변경금액</span><b class="' + (n.add < 0 ? 'neg' : 'pos') + '">' + (n.add > 0 ? '+' : '') + moneyText(n.add) + '원</b></div>'
      + '<div class="r total"><span>변경 후 총 계약금액</span><b>' + moneyText(n.final) + '원</b></div></div>'
      + '<div class="cs2"><div class="r"><span>공급가액</span><b>' + moneyText(n.supply) + '원</b></div>'
      + '<div class="r"><span>부가세(10%)</span><b>' + moneyText(n.vat) + '원</b></div>'
      + '<div class="r total"><span>총액</span><b>' + moneyText(n.supply + n.vat) + '원</b></div></div></div>';

    /* 하단 액션 바 */
    if (state.canEdit){
      html += '<div class="cg-bar">'
        + '<button type="button" class="cg-bar-save" data-act="chg-save-draft">임시저장</button>'
        + '<button type="button" class="cg-bar-ok" data-act="chg-confirm">추가견적 확정</button>'
        + '</div>';
    }
    return html + '</section>';
  }

  /* --- 추가견적 화면 동작 (기존 저장·서명 로직 재사용) --- */
  function chgSetSub(sub){ state.chgSub = sub || 'edit'; state.chgOpen = ''; render(); }
  function chgSetFilter(f){ state.chgFilter = f || ''; render(); }
  function chgToggleInc(id){
    state.chgInc = state.chgInc || {};
    state.chgInc[id] = (state.chgInc[id] === false) ? true : false;
    render();
  }
  function chgToggleOpen(id){ state.chgOpen = (state.chgOpen === id) ? '' : id; render(); }
  function chgStepQty(id, d){
    var site = currentSite();
    var c = site ? changesOf(site).filter(function(x){ return x.id === id; })[0] : null;
    if (!c || c.approved) return;
    state.chgQty = state.chgQty || {};
    var q = chgQtyOf(c) + (Number(d) || 0);
    state.chgQty[id] = Math.max(1, Math.round(q * 10) / 10);
    render();
  }
  function chgCopy(id){
    var site = currentSite();
    var c = site ? changesOf(site).filter(function(x){ return x.id === id; })[0] : null;
    if (!c) return;
    state.chgPrefill = { title: c.title + ' (복사)', detail: c.detail || '', amount: Number(c.amount) || 0, vatIncluded: c.vatIncluded !== false, date: todayStr() };
    state.changeEdit = 'new';
    state.chgOpen = '';
    render();
  }
  async function chgFlush(){
    var site = currentSite();
    if (!site || !state.canEdit) return false;
    var list = changesOf(site);
    var dirty = 0;
    for (var i = 0; i < list.length; i++){
      var c = list[i];
      var q = state.chgQty && state.chgQty[c.id];
      if (c.approved || !q || q === 1) continue;
      var body = await mutate({
        action: 'save-change', siteId: site.id,
        change: { id: c.id, title: c.title, detail: c.detail || '', amount: Math.round((Number(c.amount) || 0) * q), vatIncluded: c.vatIncluded !== false, date: c.date }
      }, '추가견적 수량을 저장했어요');
      if (body){ delete state.chgQty[c.id]; dirty++; }
    }
    if (dirty) render();
    return true;
  }
  async function chgSaveDraft(){
    await chgFlush();
    toast('저장했습니다');
  }
  async function chgConfirm(){
    var site = currentSite();
    if (!site) return;
    await chgFlush();
    var list = changesOf(site);
    var next = null;
    for (var i = 0; i < list.length; i++){
      if (!list[i].approved && chgIncluded(list[i])){ next = list[i]; break; }
    }
    if (!next){ toast('서명할 추가견적이 없습니다 · 모두 합의 완료'); return; }
    if (!state.canEdit){
      openSign(next.id);
      return;
    }
    var pending = list.filter(function(c){ return !c.approved && chgIncluded(c); });
    openSign(next.id);
    toast('추가견적 확정 · ' + pending.length + '건은 고객 서명으로 확정됩니다');
  }

  function changesCardHTML(site){
    var list = changesOf(site);
    if (!list.length) return '';
    var html = '<section class="changes">'
      + '<div class="chg-head"><b>추가공사·변경 내역</b>'
      +   '<span class="ac-note">합의 금액 <b>' + moneyText(changeTotalOf(site)) + '원</b></span></div>'
      + '<div class="chg-list">';
    for (var i = 0; i < list.length; i++){
      var c = list[i];
      html += '<div class="chg' + (c.approved ? ' approved' : '') + '">'
        + '<div class="chg-top"><span class="chg-title">' + esc(c.title) + '</span>' + changeBadgeHTML(c)
        +   '<span class="chg-amt">' + moneyText(c.amount) + '원</span></div>'
        + (c.detail ? '<div class="chg-detail">' + esc(c.detail) + '</div>' : '')
        + changeMetaHTML(c)
        + changeSigHTML(c)
        + (c.approved ? ''
          : '<div class="chg-acts"><button type="button" class="btn primary sm" data-act="sign-open" data-id="' + esc(c.id) + '">확인 및 서명하기</button></div>')
        + '</div>';
    }
    html += '</div><p class="fin-note" style="margin-top:9px">서명하시면 표시된 내용과 금액에 합의하신 것으로 기록됩니다. 합의 후에는 수정할 수 없습니다.</p></section>';
    return html;
  }

  async function saveChangeForm(form){
    if (!state.canEdit || !form) return;
    var site = currentSite();
    if (!site) return;
    var title = form.elements.title ? String(form.elements.title.value || '').trim().slice(0, 60) : '';
    if (!title){
      toast('항목명을 입력해 주세요', 'err');
      if (form.elements.title) form.elements.title.focus();
      return;
    }
    var change = {
      id: form.getAttribute('data-id') || '',
      title: title,
      detail: form.elements.detail ? String(form.elements.detail.value || '').trim().slice(0, 600) : '',
      amount: form.elements.amount ? moneyValue(form.elements.amount.value) : 0,
      vatIncluded: !!(form.elements.vatIncluded && form.elements.vatIncluded.checked),
      date: form.elements.date ? (form.elements.date.value || todayStr()) : todayStr()
    };
    var body = await mutate({ action: 'save-change', siteId: site.id, change: change }, '추가공사를 저장했어요');
    if (!body) return;
    state.changeEdit = null;
    state.confirmDelChange = null;
    render();
  }

  async function deleteChange(id){
    var site = currentSite();
    if (!site || !state.canEdit) return;
    var body = await mutate({ action: 'delete-change', siteId: site.id, changeId: id }, '추가공사를 삭제했어요');
    if (!body) return;
    state.confirmDelChange = null;
    render();
  }

  /* v38.27 — 합의된 추가공사의 입금 확인. 미수금(추가공사 몫)에서 빼고 넣는 용도다.
     현장을 인자로 받는 경우(회사 관리 > 미수금 화면)와 지금 보고 있는 현장을 쓰는 경우 둘 다 있다. */
  async function setChangePaid(changeId, paid, siteId){
    var site = siteId ? siteById(siteId) : currentSite();
    if (!site || !state.canEdit || !changeId) return;
    var body = await mutate(
      { action: 'set-change-paid', siteId: site.id, changeId: changeId, paid: paid === true },
      paid === true ? '추가공사 입금을 확인했어요' : '추가공사 입금 확인을 취소했어요'
    );
    if (!body) return;
    render();
  }

  /* --- 고객 손가락 서명 --- */
  function openSign(changeId){
    var site = currentSite();
    if (!site) return;
    var list = changesOf(site), change = null;
    for (var i = 0; i < list.length; i++) if (list[i].id === changeId) change = list[i];
    if (!change || change.approved){ toast('이미 합의 완료된 항목입니다'); return; }
    state.sign = { changeId: changeId, drawing: false, hasInk: false, last: null, ctx: null, cv: null, w: 0, h: 0, byAdmin: !!state.canEdit };
    var desc = document.getElementById('signDesc');
    if (desc){
      desc.textContent = state.canEdit
        ? '관리자 화면입니다. 고객에게 확인받은 내용·금액과 이름으로 서명·확정해 주세요. 저장하면 합의 완료로 잠깁니다.'
        : '아래 내용과 금액을 확인하시고 이름과 서명을 남겨 주세요.';
    }
    var sum = document.getElementById('signSummary');
    if (sum){
      sum.innerHTML = '<b>' + esc(change.title) + '</b>'
        + (change.detail ? esc(change.detail) + '<br>' : '')
        + '<span class="sign-amt">' + moneyText(change.amount) + '원 <em style="font-style:normal;font-size:11.5px;font-weight:700;color:var(--faint)">'
        + (change.vatIncluded !== false ? '부가세 포함' : '부가세 별도') + '</em></span>';
    }
    var nameEl = document.getElementById('signName');
    if (nameEl){
      var saved = '';
      try { saved = localStorage.getItem('hhauz:sign-name') || ''; } catch(e){}
      nameEl.value = saved;
    }
    var btn = document.getElementById('sigSubmit');
    if (btn){ btn.disabled = false; btn.textContent = '합의 서명 완료'; }
    var ov = document.getElementById('signOverlay');
    if (ov){ ov.hidden = false; document.body.classList.add('modal-open'); }
    updateSignState();
    setTimeout(function(){ layoutSignPad(); if (nameEl && !nameEl.value) nameEl.focus(); }, 80);
  }

  function closeSign(){
    var ov = document.getElementById('signOverlay');
    if (ov) ov.hidden = true;
    state.sign = null;
    if (isModalClosed()) document.body.classList.remove('modal-open');
  }

  function layoutSignPad(){
    var s = state.sign;
    var cv = document.getElementById('sigPad');
    var wrapEl = document.getElementById('sigPadWrap');
    if (!s || !cv || !wrapEl) return;
    var rect = wrapEl.getBoundingClientRect();
    var w = Math.max(220, Math.round(rect.width || 320));
    var h = 190;
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    var prev = null;
    if (s.hasInk && s.cv && s.cv.width > 0){
      try { prev = s.cv.toDataURL('image/png'); } catch(e){ prev = null; }
    }
    cv.width = Math.round(w * dpr);
    cv.height = Math.round(h * dpr);
    cv.style.width = w + 'px';
    cv.style.height = h + 'px';
    var ctx = cv.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#191817';
    ctx.lineWidth = 2.6;
    s.ctx = ctx; s.cv = cv; s.w = w; s.h = h; s.dpr = dpr;
    if (prev){
      /* 화면 폭이 바뀌어도 그린 서명을 그대로 다시 그린다. */
      var img = new Image();
      img.onload = function(){
        try { ctx.drawImage(img, 0, 0, w, h); } catch(e){}
      };
      img.src = prev;
    }
  }

  function updateSignState(){
    var s = state.sign;
    var el = document.getElementById('sigState');
    var ph = document.getElementById('sigPh');
    var has = !!(s && s.hasInk);
    if (el){
      el.textContent = has ? '서명됨 · 합의 서명 완료를 누르세요' : '서명 전';
      el.className = 'sig-state' + (has ? ' on' : '');
    }
    if (ph) ph.hidden = has;
  }

  function clearSignPad(){
    var s = state.sign;
    if (!s || !s.ctx) return;
    s.ctx.clearRect(0, 0, s.w, s.h);
    s.hasInk = false;
    s.last = null;
    updateSignState();
  }

  function sigPoint(ev){
    var s = state.sign;
    if (!s || !s.cv) return null;
    var r = s.cv.getBoundingClientRect();
    return { x: clamp(ev.clientX - r.left, 0, s.w), y: clamp(ev.clientY - r.top, 0, s.h) };
  }

  function sigDown(ev){
    var s = state.sign;
    if (!s || !s.ctx) return;
    ev.preventDefault();
    try { if (ev.pointerId !== undefined && s.cv.setPointerCapture) s.cv.setPointerCapture(ev.pointerId); } catch(e){}
    var p = sigPoint(ev);
    if (!p) return;
    s.drawing = true;
    s.last = p;
    s.ctx.beginPath();
    s.ctx.moveTo(p.x, p.y);
    s.ctx.lineTo(p.x + 0.1, p.y + 0.1);
    s.ctx.stroke();
    s.hasInk = true;
    updateSignState();
  }

  function sigMove(ev){
    var s = state.sign;
    if (!s || !s.drawing || !s.ctx) return;
    ev.preventDefault();
    var p = sigPoint(ev);
    if (!p || !s.last) return;
    s.ctx.beginPath();
    s.ctx.moveTo(s.last.x, s.last.y);
    s.ctx.lineTo(p.x, p.y);
    s.ctx.stroke();
    s.last = p;
  }

  function sigUp(){
    var s = state.sign;
    if (!s) return;
    s.drawing = false;
    s.last = null;
  }

  async function submitSign(){
    var s = state.sign;
    var site = currentSite();
    if (!s || !site || !s.cv) return;
    var nameEl = document.getElementById('signName');
    var name = nameEl ? String(nameEl.value || '').trim().slice(0, 20) : '';
    if (!name){
      toast('고객 이름을 적어 주세요', 'err');
      if (nameEl) nameEl.focus();
      return;
    }
    if (!s.hasInk){
      toast('서명을 손가락으로 그려 주세요', 'err');
      return;
    }
    var data = '';
    try { data = s.cv.toDataURL('image/png'); } catch(e){ data = ''; }
    if (!data || data.length < 200){ toast('서명을 다시 그려 주세요', 'err'); return; }
    var btn = document.getElementById('sigSubmit');
    if (btn){ btn.disabled = true; btn.textContent = '저장 중…'; }
    try {
      var body = await apiPost({
        action: 'approve-change-order', siteId: site.id, changeId: s.changeId, name: name, sig: data
      });
      try { localStorage.setItem('hhauz:sign-name', name); } catch(e){}
      applyServerState(body);
      closeSign();
      render();
      toast('서명이 저장됐어요 · 합의 완료');
    } catch(err){
      if (btn){ btn.disabled = false; btn.textContent = '합의 서명 완료'; }
      toast(err.message || '서명을 저장하지 못했어요', 'err');
    }
  }

  /* ================= AS·하자 접수 ================= */
  var AS_STATUS_LABEL = { received: '접수됨', assigned: '시공자 전달', done: '처리 완료' };
  var AS_PROCESS_DEFAULT = ['철거', '설비·방수', '목공', '전기·조명', '타일', '욕실', '필름', '도장', '도배', '마루·바닥', '가구·주방', '창호', '중문', '기타'];

  /* 공정 이름 정리 — 현장 공정 골격의 `도배·도장` 은 하자 목록에서 `도장` 으로 본다
     (목록에 `도배`·`도장` 이 따로 있으므로 같은 공정이 두 번 보이지 않게). */
  function normProcName(name){
    var n = String(name || '').trim();
    if (n === '도배·도장' || n === '도배도장' || n === '도배·도장공사' || n === '도배도장공사') return '도장';
    return n;
  }

  /* 공정 선택지 — 현재 현장에 투입된 공정만 공정 일정(start/end) 순으로 반환 (등록 공정이 없을 때만 기본 목록) */
  function asProcessEntries(site){
    var seen = {}, out = [];
    var tasks = (site ? loadTasks(site.id) : []).slice();
    tasks.sort(function(a, b){
      var da = (a && (a.start || a.end)) || '9999-99-99';
      var db = (b && (b.start || b.end)) || '9999-99-99';
      if (da !== db) return da < db ? -1 : 1;
      return 0;
    });
    for (var j = 0; j < tasks.length; j++){
      var tk = tasks[j];
      var nm = String((tk && tk.name) || '').trim();
      if (!nm || seen[nm]) continue;
      seen[nm] = 1;
      var wnm = String(tk.workerName || '').trim();
      out.push({
        name: nm,
        label: wnm ? (nm + ' (' + wnm + ')') : nm,
        workerName: wnm,
        workerPhone: String(tk.workerPhone || '').trim(),
        fromSite: true
      });
    }
    if (!out.length){
      for (var i = 0; i < AS_PROCESS_DEFAULT.length; i++){
        var dnm = String(AS_PROCESS_DEFAULT[i] || '').trim();
        if (dnm && !seen[dnm]){
          seen[dnm] = 1;
          out.push({ name: dnm, label: dnm, start: '', end: '', workerName: '', workerPhone: '', fromSite: false });
        }
      }
    }
    return out;
  }

  function asProcessOptions(site){
    return asProcessEntries(site).map(function(it){ return it.name; });
  }

  function asProcessHintHTML(site, procName){
    var p = String(procName || '').trim();
    if (!p) return '';
    var entries = asProcessEntries(site);
    var hit = null;
    for (var i = 0; i < entries.length; i++){
      if (entries[i].name === p || normProcName(entries[i].name) === normProcName(p)){ hit = entries[i]; break; }
    }
    if (!hit || !hit.fromSite) return '';
    var txt = hit.workerName
      ? ('담당 ' + hit.workerName + (hit.workerPhone ? ' ' + hit.workerPhone : ''))
      : '공정표 작업자 미배정';
    return '<div class="as-proc-hint" style="margin-top:5px;padding:6px 10px;border-radius:9px;background:#ECEBE9;color:#201F1D;font-size:11.5px;font-weight:750">'
      + '현장 공정 인식 · ' + esc(txt) + '</div>';
  }

  function asWantText(a){
    var d = a.wantDate ? fmtShort(a.wantDate) : '';
    return [d, a.wantTime].filter(Boolean).join(' ');
  }

  /* 위치·입주 여부·희망일정·연락처를 한 줄 칩으로 (공정은 카드 상단 asProcHTML 로 따로) */
  function asMetaHTML(a, admin){
    var out = '';
    if (a.moveIn === 'before') out += '<span class="as-tag">입주 전</span>';
    else if (a.moveIn === 'living') out += '<span class="as-tag live">입주 완료 · 거주 중</span>';
    var wish = asWantText(a);
    if (wish) out += '<span class="as-tag wish">희망 ' + esc(wish) + '</span>';
    if (a.customerPhone){
      out += '<a class="as-tag tel" href="' + esc(telHref(a.customerPhone)) + '">' + esc(a.customerPhone) + '</a>';
      if (admin) out += '<span class="as-tag' + (a.sharePhoneWithWorker ? ' share' : '') + '">' + (a.sharePhoneWithWorker ? '시공자 공개' : '시공자 비공개') + '</span>';
    }
    return out ? '<div class="as-meta">' + out + '</div>' : '';
  }

  function asNoteHTML(a){
    return a && a.note ? '<p class="as-note"><b>특이사항</b> ' + esc(a.note) + '</p>' : '';
  }

  /* 하자 카드 상단의 공정 배지 — 고객·시공자·관리자 모두 같은 자리에 보여 준다. */
  function asProcHTML(a){
    if (!a || !a.process) return '';
    return '<span class="as-proc" title="하자 공종">공종 · ' + esc(normProcName(a.process)) + '</span>';
  }

  function asOf(site){
    return (site && Array.isArray(site.asRequests)) ? site.asRequests : [];
  }
  function asStatusHTML(a){
    if (a.status === 'done') return '<span class="donebadge"><i></i>처리 완료</span>';
    if (a.status === 'assigned') return '<span class="as-badge assigned"><i></i>시공자 전달</span>';
    return '<span class="as-badge received"><i></i>접수됨</span>';
  }
  function asPhotosHTML(ids, labelPrefix){
    if (!ids || !ids.length) return '';
    var cells = ids.map(function(id, i){
      return '<button type="button" class="as-ph" data-act="as-photo" data-photo="' + esc(id) + '" data-name="' + esc((labelPrefix || 'AS 사진') + ' ' + (i + 1)) + '" aria-label="AS 사진 ' + (i + 1) + ' 크게 보기">'
        + '<img src="' + photoUrl(id) + '" alt="AS 사진 ' + (i + 1) + '" loading="lazy" decoding="async"></button>';
    }).join('');
    return '<div class="as-photos">' + cells + '</div>';
  }
  function asDoneBlockHTML(a){
    if (a.status !== 'done') return '';
    return '<div class="as-done-wrap">'
      + '<div class="as-done-lbl">처리 완료' + (a.doneAt ? ' <span class="as-done-at">' + esc(fmtStamp(a.doneAt)) + '</span>' : '') + '</div>'
      + (a.donePhotos && a.donePhotos.length ? asPhotosHTML(a.donePhotos, '완료 사진') : '<p class="as-prog" style="color:#2C6B41">처리 완료로 기록됐습니다.</p>')
      + '</div>';
  }
  function asItemClientHTML(a){
    return '<div class="asitem' + (a.status === 'done' ? ' done' : '') + '">'
      + '<div class="asitem-top">' + asStatusHTML(a)
      +   asProcHTML(a)
      +   (a.location ? '<span class="as-loc">' + esc(a.location) + '</span>' : '')
      +   '<span class="as-date">' + esc(fmtStamp(a.createdAt)) + '</span></div>'
      + asMetaHTML(a)
      + (a.symptom ? '<p class="as-sym">' + esc(a.symptom) + '</p>' : '')
      + asNoteHTML(a)
      + asPhotosHTML(a.photos, '접수 사진')
      + asDoneBlockHTML(a)
      + (a.status === 'received' ? '<p class="as-prog">접수됐어요. 확인 후 시공자를 배정하면 상태가 바뀝니다.</p>' : '')
      + (a.status === 'assigned' ? '<p class="as-prog">시공자에게 전달됐어요. 방문 일정은 따로 연락드립니다.</p>' : '')
      + '</div>';
  }

  function asThumbHTML(){
    if (!state.asFiles.length) return '';
    return state.asFiles.map(function(item, i){
      return '<span class="as-thumb"><img src="' + item.url + '" alt="첨부 사진 ' + (i + 1) + '" loading="lazy" decoding="async">'
        + '<button type="button" data-act="as-thumb-remove" data-i="' + i + '" aria-label="사진 빼기">×</button></span>';
    }).join('');
  }
  function refreshAsThumbs(){
    var box = document.getElementById('asThumbs');
    if (box) box.innerHTML = asThumbHTML();
    var cnt = document.getElementById('asFileCount');
    if (cnt) cnt.textContent = state.asFiles.length
      ? state.asFiles.length + '장 선택됨'
      : '증상을 보여 주는 사진이 있으면 함께 올려 주세요';
  }
  function clearAsFiles(){
    for (var i = 0; i < state.asFiles.length; i++){
      try { URL.revokeObjectURL(state.asFiles[i].url); } catch(e){}
    }
    state.asFiles = [];
  }

  /* ===== AS 하자 작성 폼 — 입력값을 state.asDraft 에 살려 둔다 =====
     화면이 다시 그려져도(폴링·포커스·입주여부/공정 조작 등) 입력하던 값과 사진이 날아가지 않게
     폼 값을 그릴 때마다 초안에서 채우고, 입력할 때마다 초안에 적어 둔다. */
  function asDraft(){ if (!state.asDraft || typeof state.asDraft !== 'object') state.asDraft = {}; return state.asDraft; }
  function asDraftFor(site){
    var d = asDraft();
    if (site && d.siteId && d.siteId !== site.id) return {};
    return d;
  }
  function asFieldValue(site, name){
    var d = asDraftFor(site);
    return d[name] == null ? '' : String(d[name]);
  }
  function asDraftDirty(){
    var d = asDraft();
    for (var k in d){
      if (!Object.prototype.hasOwnProperty.call(d, k)) continue;
      if (k === 'siteId') continue;
      if (String(d[k] || '') !== '') return true;
    }
    return !!(state.asFiles && state.asFiles.length);
  }
  function asDraftSet(el){
    if (!el || !el.name) return;
    var d = asDraft();
    var site = currentSite();
    if (site) d.siteId = site.id;
    d[el.name] = (el.type === 'checkbox') ? (el.checked ? '1' : '') : String(el.value == null ? '' : el.value);
  }
  function asDraftClear(){ state.asDraft = {}; }
  /* 다시 그리기 전에 입력 커서를 기억했다가 같은 칸으로 되돌린다(한글 조합이 끊기지 않게). */
  function asFocusCapture(){
    var el = document.activeElement;
    if (!el || !el.closest || !el.name) return;
    var f = el.closest('form[data-form="as"]');
    if (!f) return;
    var memo = { name: el.name, start: null, end: null };
    try { if (typeof el.selectionStart === 'number'){ memo.start = el.selectionStart; memo.end = el.selectionEnd; } } catch(e){}
    state.asFocus = memo;
  }
  function asFocusRestore(){
    var memo = state.asFocus;
    if (!memo) return;
    state.asFocus = null;
    var f = document.querySelector('#view form[data-form="as"]');
    if (!f || !f.elements || !f.elements[memo.name]) return;
    var el = f.elements[memo.name];
    try {
      el.focus({ preventScroll: true });
      if (memo.start != null && typeof el.setSelectionRange === 'function') el.setSelectionRange(memo.start, memo.end);
    } catch(e){}
  }
  function asSelected(v, want){ return v === want ? ' selected' : ''; }

  function asFormHTML(site, adminForm){
    var submitLabel = adminForm ? '하자 등록하기' : 'AS 접수하기';
    var d = asDraftFor(site);
    var val = function(name){ return esc(asFieldValue(site, name)); };
    var curProc = asFieldValue(site, 'process');
    var entries = asProcessEntries(site);
    var curEntry = null;
    for (var pei = 0; pei < entries.length; pei++){
      if (entries[pei].name === curProc){ curEntry = entries[pei]; break; }
    }
    var triggerLabel = curEntry
      ? ('<b>' + esc(curEntry.name) + '</b>' + (curEntry.workerName ? '<em>' + esc(curEntry.workerName) + '</em>' : ''))
      : '<span class="ph">공종 선택</span>';
    return '<form class="as-form" data-form="as" data-site-id="' + esc(site.id) + '" novalidate>'
      + '<div class="field" style="gap:6px"><span>사진 <em>선택 · 최대 5장</em></span>'
      +   '<div class="chg-acts" style="margin-top:0"><button type="button" class="btn sm" data-act="as-pick">사진 첨부</button>'
      +   '<span class="as-tip" id="asFileCount">' + (state.asFiles.length ? state.asFiles.length + '장 선택됨' : '증상을 보여 주는 사진이 있으면 함께 올려 주세요') + '</span></div>'
      +   '<div class="as-thumbs" id="asThumbs">' + asThumbHTML() + '</div></div>'
      + '<label class="field"><span>위치 <em>필수</em></span>'
      +   '<input name="location" maxlength="80" autocomplete="off" value="' + val('location') + '" placeholder="예: 안방 / 거실 베란다 / 주방 싱크대"></label>'
      + '<div class="field"><span>공종 <em>어느 공종의 하자인지 선택</em></span>'
      +   '<input type="hidden" name="process" id="asProcInput" value="' + esc(curProc) + '">'
      +   '<button type="button" class="h-select-btn" id="asProcTrigger" data-act="as-proc-sheet">'
      +     '<span class="h-select-val">' + triggerLabel + '</span>'
      +     '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg>'
      +   '</button>'
      +   '<div id="asProcHint">' + asProcessHintHTML(site, curProc) + '</div></div>'
      + '<label class="field"><span>세부내용 <em>필수</em></span>'
      +   '<textarea name="symptom" rows="3" maxlength="1000" placeholder="예: 도어가 덜컥거리고 경첩이 헐거워졌어요">' + val('symptom') + '</textarea></label>'
      + '<label class="field"><span>고객 입주 여부</span>'
      +   '<select name="moveIn"><option value=""' + asSelected(asFieldValue(site, 'moveIn'), '') + '>선택 안 함</option>'
      +     '<option value="before"' + asSelected(asFieldValue(site, 'moveIn'), 'before') + '>입주 전</option>'
      +     '<option value="living"' + asSelected(asFieldValue(site, 'moveIn'), 'living') + '>입주 완료(거주 중)</option></select></label>'
      + '<div class="two">'
      +   '<label class="field"><span>희망 날짜 <em>선택</em></span><input type="date" name="wantDate" value="' + val('wantDate') + '"></label>'
      +   '<label class="field"><span>희망 시간 <em>선택</em></span><input type="time" name="wantTime" value="' + val('wantTime') + '"></label>'
      + '</div>'
      + '<label class="field"><span>특이사항 <em>선택</em></span>'
      +   '<textarea name="note" rows="2" maxlength="300" placeholder="예: 입주 완료 — 현관 비번이 바뀌었어요 / 대면 방문 필요">' + val('note') + '</textarea></label>'
      + '<label class="field"><span>고객님 연락처 <em>선택</em></span>'
      +   '<input name="customerPhone" type="tel" inputmode="tel" maxlength="30" autocomplete="off" value="' + val('customerPhone') + '" placeholder="예: 010-1234-5678"></label>'
      + '<label class="switchrow as-share"><span class="sw"><input type="checkbox" name="sharePhone"' + (String((d.sharePhone) || '') ? ' checked' : '') + '><i></i></span>'
      +   '<span class="swtext"><b>작업자에게 연락처 공개</b><em>켜면 시공자 화면에도 고객님 연락처가 보입니다.</em></span></label>'
      + '<div class="ed-actions">'
      +   '<button type="submit" class="btn primary sm" id="asSubmit">' + submitLabel + '</button>'
      +   '<button type="button" class="btn ghost sm" data-act="as-cancel">취소</button>'
      + '</div></form>';
  }

  function asCardHTML(site){
    var list = asOf(site);
    var html = '<section class="ascard"><div class="as-head"><b>AS · 하자 접수</b>'
      + '<span class="ac-note">' + (list.length ? list.length + '건 · 진행 상태는 실시간으로 보여요' : '공사 중이거나 끝난 뒤에도 접수할 수 있어요') + '</span></div>';
    if (state.asForm){
      html += asFormHTML(site, false);
    } else {
      html += '<div class="as-tools" style="margin-top:10px"><button type="button" class="btn primary sm" data-act="as-open">+ AS 접수하기</button>'
        + '<span class="as-tip">증상과 사진을 남겨 주시면 확인 후 연락드려요.</span></div>';
    }
    if (list.length){
      html += '<div class="as-list">';
      for (var i = 0; i < list.length; i++) html += asItemClientHTML(list[i]);
      html += '</div>';
    } else if (!state.asForm){
      html += '<p class="as-empty">아직 접수된 AS가 없어요.</p>';
    }
    return html + '</section>';
  }

  /* ===== 접수된 하자·AS 재수정 (관리자) =====
     이미 접수된 건의 위치·공정·세부내용·입주여부·희망일정·특이사항·연락처·사진을 그 자리에서 고친다.
     고치는 동안 화면이 다시 그려져도 입력값이 날아가지 않게 state.asEditDraft 에 적어 둔다. */
  function asEditOf(site){
    if (!state.asEdit) return null;
    var list = asOf(site);
    for (var i = 0; i < list.length; i++){ if (list[i].id === state.asEdit) return list[i]; }
    return null;
  }
  function asEditDraftSet(el){
    if (!el || !el.name) return;
    var d = state.asEditDraft && typeof state.asEditDraft === 'object' ? state.asEditDraft : {};
    d[el.name] = (el.type === 'checkbox') ? (el.checked ? '1' : '') : String(el.value == null ? '' : el.value);
    state.asEditDraft = d;
  }
  function asEditVal(a, name){
    var d = state.asEditDraft || {};
    if (Object.prototype.hasOwnProperty.call(d, name)) return d[name] == null ? '' : String(d[name]);
    if (name === 'sharePhone') return a.sharePhoneWithWorker ? '1' : '';
    var v = a[name];
    return v == null ? '' : String(v);
  }
  function resetAsEdit(){
    state.asEdit = null;
    state.asEditDraft = {};
    state.asEditPhotos = [];
    clearAsFiles();
  }
  function asEditPhotosHTML(){
    var ids = state.asEditPhotos || [];
    if (!ids.length) return '';
    return ids.map(function(id, i){
      return '<span class="as-thumb"><img src="' + photoUrl(id) + '" alt="접수 사진 ' + (i + 1) + '" loading="lazy" decoding="async">'
        + '<button type="button" data-act="as-edit-photo-del" data-photo="' + esc(id) + '" aria-label="사진 빼기">×</button></span>';
    }).join('');
  }
  function refreshAsEditPhotos(){
    var box = document.getElementById('asEditPhotos');
    if (box) box.innerHTML = asEditPhotosHTML();
    var cnt = document.getElementById('asEditFileCount');
    if (cnt){
      var n = (state.asEditPhotos || []).length + (state.asFiles || []).length;
      cnt.textContent = n ? n + '/5장' : '증상을 보여 주는 사진이 있으면 함께 올려 주세요';
    }
  }
  function asEditFormHTML(site, a){
    var procOpts = asProcessOptions(site).map(function(n){
      return '<option value="' + esc(n) + '"' + asSelected(asEditVal(a, 'process'), n) + '>' + esc(n) + '</option>';
    }).join('');
    var total = (state.asEditPhotos || []).length + (state.asFiles || []).length;
    return '<div class="asitem as-edit" data-id="' + esc(a.id) + '">'
      + '<div class="asitem-top"><b class="as-edit-title">✎ 하자 접수 수정</b>'
      +   '<span class="as-date">' + esc(fmtStamp(a.createdAt)) + '</span></div>'
      + '<form class="as-form" data-form="as-edit" data-id="' + esc(a.id) + '" novalidate>'
      + '<div class="field" style="gap:6px"><span>사진 <em>최대 5장</em></span>'
      +   '<div class="as-thumbs" id="asEditPhotos">' + asEditPhotosHTML() + '</div>'
      +   '<div class="chg-acts" style="margin-top:0"><button type="button" class="btn sm" data-act="as-pick"' + (total >= 5 ? ' disabled' : '') + '>사진 추가</button>'
      +   '<span class="as-tip" id="asEditFileCount">' + (total ? total + '/5장' : '증상을 보여 주는 사진이 있으면 함께 올려 주세요') + '</span></div>'
      +   '<div class="as-thumbs" id="asThumbs">' + asThumbHTML() + '</div></div>'
      + '<label class="field"><span>위치 <em>필수</em></span>'
      +   '<input name="location" maxlength="80" autocomplete="off" value="' + esc(asEditVal(a, 'location')) + '" placeholder="예: 안방 / 거실 베란다 / 주방 싱크대"></label>'
      + '<label class="field"><span>공종 <em>어느 공종의 하자인지 선택</em></span>'
      +   '<select name="process"><option value=""' + asSelected(asEditVal(a, 'process'), '') + '>공종 선택</option>' + procOpts + '</select></label>'
      + '<label class="field"><span>세부내용 <em>필수</em></span>'
      +   '<textarea name="symptom" rows="3" maxlength="1000" placeholder="예: 도어가 덜컥거리고 경첩이 헐거워졌어요">' + esc(asEditVal(a, 'symptom')) + '</textarea></label>'
      + '<label class="field"><span>고객 입주 여부</span>'
      +   '<select name="moveIn"><option value=""' + asSelected(asEditVal(a, 'moveIn'), '') + '>선택 안 함</option>'
      +     '<option value="before"' + asSelected(asEditVal(a, 'moveIn'), 'before') + '>입주 전</option>'
      +     '<option value="living"' + asSelected(asEditVal(a, 'moveIn'), 'living') + '>입주 완료(거주 중)</option></select></label>'
      + '<div class="two">'
      +   '<label class="field"><span>희망 날짜</span><input type="date" name="wantDate" value="' + esc(asEditVal(a, 'wantDate')) + '"></label>'
      +   '<label class="field"><span>희망 시간</span><input type="time" name="wantTime" value="' + esc(asEditVal(a, 'wantTime')) + '"></label>'
      + '</div>'
      + '<label class="field"><span>특이사항</span>'
      +   '<textarea name="note" rows="2" maxlength="300" placeholder="예: 입주 완료 — 현관 비번이 바뀌었어요">' + esc(asEditVal(a, 'note')) + '</textarea></label>'
      + '<label class="field"><span>고객님 연락처</span>'
      +   '<input name="customerPhone" type="tel" inputmode="tel" maxlength="30" autocomplete="off" value="' + esc(asEditVal(a, 'customerPhone')) + '" placeholder="예: 010-1234-5678"></label>'
      + '<label class="switchrow as-share"><span class="sw"><input type="checkbox" name="sharePhone"' + (asEditVal(a, 'sharePhone') ? ' checked' : '') + '><i></i></span>'
      +   '<span class="swtext"><b>작업자에게 연락처 공개</b><em>켜면 시공자 화면에도 고객님 연락처가 보입니다.</em></span></label>'
      + '<div class="two">'
      +   '<label class="field"><span>보수 비용 <em>손익 지출로 자동 반영</em></span><span class="moneywrap"><input name="repairCost" inputmode="numeric" autocomplete="off" placeholder="0" value="' + (a.repairCost ? esc(moneyText(a.repairCost)) : '') + '"><em>원</em></span></label>'
      +   '<label class="field"><span>처리 업체</span><input name="repairVendor" maxlength="40" autocomplete="off" list="expVendorList" placeholder="예: ○○목공" value="' + esc(a.repairVendor || '') + '"></label>'
      + '</div>'
      + '<label class="field"><span>보수 메모 <em>선택</em></span><input name="repairMemo" maxlength="200" autocomplete="off" placeholder="예: 방문 2회 · 자재비 포함" value="' + esc(asEditVal(a, 'repairMemo')) + '"></label>'
      + expVendorOptionsHTML()
      + '<div class="ed-actions">'
      +   '<button type="submit" class="btn primary sm">저장</button>'
      +   '<button type="button" class="btn ghost sm" data-act="as-edit-cancel">취소</button>'
      + '</div></form></div>';
  }

  /* 하자 공종에 맞는 담당자 찾기:
     1순위: 해당 현장 그 공종 작업자(있으면 그 사람만)
     2순위: 현장 작업자가 없을 때 등록된 거래처 목록(없으면 직접 입력) */
  function asNotifyContacts(site, process){
    var proc = String(process || '').trim();
    if (!proc) return [];
    var siteWorkers = [], seen = {};
    var add = function(arr, company, name, phone, trade){
      var digits = String(phone || '').replace(/[^0-9]/g, '');
      if (!digits || seen[digits]) return;
      seen[digits] = true;
      arr.push({ company: company || '', name: name || '', phone: phone, trade: trade || '', fromSite: arr === siteWorkers });
    };
    if (site){
      var tasks = loadTasks(site.id) || [];
      for (var i = 0; i < tasks.length; i++){
        var t = tasks[i] || {};
        if (t.workerPhone && t.name && tradeMatchesTask(proc, t.name)){
          add(siteWorkers, t.workerName, t.workerTitle, t.workerPhone, t.name);
        }
      }
    }
    if (siteWorkers.length) return siteWorkers;
    var tradeContacts = [];
    var list = (typeof contactsForSite === 'function') ? contactsForSite(site && site.id) : [];
    for (var j = 0; j < list.length; j++){
      var c = list[j];
      if (!c || c.kind === 'material' || !c.phone) continue;
      if (c.trade && tradeMatchesTask(c.trade, proc)) add(tradeContacts, c.company, c.name, c.phone, c.trade);
    }
    return tradeContacts;
  }
  function asNotifyContact(site, process){
    var list = asNotifyContacts(site, process);
    return list.length ? list[0] : null;
  }
  function asPartnerUrl(site, process){
    if (!site || !site.partnerKey) return '';
    var proc = process ? normProcName(process) : '';
    var payload = site.id + '~' + site.partnerKey + '~' + proc + '~as';
    return APP_URL + '/partner?q=' + encodeURIComponent(payload);
  }
  function asSmsBody(site, a, contact){
    var siteLabel = (site && site.name ? site.name : '') + (site && site.address ? ' (' + site.address + ')' : '');
    var lines = ['[' + BRAND.name + ' AS 요청] ' + siteLabel];
    if (a.process) lines.push('공종: ' + normProcName(a.process));
    if (a.location) lines.push('위치: ' + a.location);
    if (a.symptom) lines.push('내용: ' + String(a.symptom).slice(0, 140));
    if (a.note) lines.push('특이사항: ' + String(a.note).slice(0, 100));
    if (a.wantDate) lines.push('희망일: ' + a.wantDate + (a.wantTime ? ' ' + a.wantTime : ''));
    if (Array.isArray(a.photos) && a.photos.length){
      lines.push('하자 사진(' + a.photos.length + '장):');
      for (var pi = 0; pi < a.photos.length; pi++){
        lines.push(APP_URL + photoUrl(a.photos[pi]));
      }
    }
    var url = asPartnerUrl(site, a.process);
    if (url) lines.push('하자 페이지: ' + url);
    return lines.join('\n');
  }
  function asSmsButtonHTML(site, a, cls){
    var contacts = asNotifyContacts(site, a.process);
    var body = asSmsBody(site, a, contacts[0] || null);
    var btns = contacts.map(function(c){
      var co = String(c.company || '').trim();
      var nm = String(c.name || '').trim();
      var who = (co && nm && co !== nm) ? (co + ' ' + nm) : (co || nm);
      var href = smsHref([String(c.phone).replace(/[^0-9]/g, '')], body);
      return '<a class="as-sms' + (cls ? ' ' + cls : '') + '" href="' + esc(href) + '" data-act="as-sms-send" data-id="' + esc(a.id) + '"'
        + ' aria-label="' + esc((who || '담당') + '에게 문자 보내기') + '">'
        + '<span>' + esc(who || '담당 기사') + ' 문자 보내기</span></a>';
    }).join('');
    if (contacts.length && contacts[0].fromSite){
      return contacts.length === 1 ? btns : ('<div class="as-sms-multi">' + btns + '</div>');
    }
    var directBox = '<div class="as-sms-direct">'
      + '<input type="tel" inputmode="tel" class="as-sms-tel" placeholder="직접 번호 입력 (010-0000-0000)" aria-label="문자 보낼 번호 직접 입력">'
      + '<button type="button" class="btn sm ghost" data-act="as-sms-direct" data-id="' + esc(a.id) + '">문자</button>'
      + '</div>';
    return '<div class="as-sms-pick">'
      + (btns ? '<div class="as-sms-multi">' + btns + '</div>' : '')
      + directBox
      + '</div>';
  }

  function asAdminDetailBodyHTML(site, a){
    var allWorkers = asNotifyContacts(site, a.process);
    var workerName = '';
    var workerPhone = '';
    if (allWorkers.length){
      var c0 = allWorkers[0];
      var co = String(c0.company || '').trim();
      var nm = String(c0.name || '').trim();
      workerName = (co && nm && co !== nm) ? (co + ' ' + nm) : (co || nm || '담당 작업자');
      workerPhone = String(c0.phone || '').trim();
    } else if (site && a.process){
      var tks = loadTasks(site.id) || [];
      for (var ti = 0; ti < tks.length; ti++){
        if (tks[ti] && tks[ti].name && tradeMatchesTask(a.process, tks[ti].name) && (tks[ti].workerName || tks[ti].workerPhone)){
          workerName = String(tks[ti].workerName || '').trim();
          workerPhone = String(tks[ti].workerPhone || '').trim();
          break;
        }
      }
    }
    var directSaved = String(a.directPhone || '').trim();
    var activePhone = workerPhone || directSaved;
    var activeDigits = activePhone.replace(/[^0-9]/g, '');
    var smsHrefMain = activeDigits.length >= 9 ? smsHref([activeDigits], asSmsBody(site, a, allWorkers[0] || null)) : '';

    var createdStr = String(a.createdAt || '');
    var reqNo = 'REQUEST #' + (createdStr ? createdStr.slice(0, 10).replace(/-/g, '') : '00000000') + '-' + String(a.id || '001').slice(-3).toUpperCase();
    var createdPretty = createdStr ? fmtStamp(createdStr) + ' 접수' : '';

    var procName = a.process ? normProcName(a.process) : '공종 미정';
    var titleText = [a.location, a.process ? normProcName(a.process) : ''].filter(Boolean).join(' ') || 'AS 요청 상세';
    var wishStr = asWantText(a);
    var photos = Array.isArray(a.photos) ? a.photos : [];
    var donePhotos = Array.isArray(a.donePhotos) ? a.donePhotos : [];

    var statusSteps = [
      { k: 'received', lbl: '접수됨', ico: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>' },
      { k: 'assigned', lbl: '시공자 전달', ico: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></svg>' },
      { k: 'done', lbl: '처리 완료', ico: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><polyline points="9 12 11.5 14.5 15.5 10"/></svg>' }
    ];
    var stepHtml = statusSteps.map(function(st, idx){
      var on = a.status === st.k;
      return (idx > 0 ? '<span class="hd-step-arr" aria-hidden="true">›</span>' : '')
        + '<button type="button" class="hd-step' + (on ? ' on' : '') + '" data-act="as-status" data-id="' + esc(a.id) + '" data-status="' + st.k + '" aria-pressed="' + (on ? 'true' : 'false') + '">'
        + st.ico + '<span>' + st.lbl + '</span></button>';
    }).join('');

    var chipsHtml = '';
    if (a.moveIn === 'before') chipsHtml += '<span class="hd-chip"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>입주 전</span>';
    else if (a.moveIn === 'living') chipsHtml += '<span class="hd-chip"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>입주 완료</span>';
    if (a.customerPhone){
      chipsHtml += '<span class="hd-chip"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/></svg>' + (a.sharePhoneWithWorker ? '시공자 공개' : '시공자 비공개') + '</span>';
      chipsHtml += '<a class="hd-chip tel" href="' + esc(telHref(a.customerPhone)) + '">' + esc(a.customerPhone) + '</a>';
    }
    chipsHtml += '<label class="hd-chip sel"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/></svg>'
      + '<span>공종 : <b>' + esc(procName) + '</b></span>'
      + '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="6 9 12 15 18 9"/></svg>'
      + '<select data-act="as-process" data-id="' + esc(a.id) + '" aria-label="하자 공종 지정">'
      +   '<option value=""' + (!a.process ? ' selected' : '') + '>공종 선택 안 함</option>'
      +   asProcessOptions(site).map(function(n){
            var sel = a.process === n || (a.process && normProcName(a.process) === normProcName(n));
            return '<option value="' + esc(n) + '"' + (sel ? ' selected' : '') + '>' + esc(n) + '</option>';
          }).join('')
      + '</select></label>';

    var statusPillCls = a.status === 'done' ? 'done' : (a.status === 'assigned' ? 'assigned' : 'received');

    return '<div class="hd-wrap">'
      + '<div class="hd-head">'
      +   '<h2>현장 요청 상세</h2>'
      +   '<div class="hd-head-r">'
      +     '<span class="hd-st ' + statusPillCls + '">' + esc(AS_STATUS_LABEL[a.status] || '접수됨') + '</span>'
      +     (a.hold ? '<span class="hd-hold">보류</span>' : '')
      +     '<button type="button" class="hd-x" data-act="as-detail-close" aria-label="상세 닫기">×</button>'
      +   '</div>'
      + '</div>'
      + '<div class="hd-sub">'
      +   '<span>' + esc(reqNo) + '</span>'
      +   (createdPretty ? '<span>' + esc(createdPretty) + '</span>' : '')
      + '</div>'
      + '<div class="hd-chips">' + chipsHtml + '</div>'
      + '<div class="hd-title-row"><i aria-hidden="true"></i><b>' + esc(titleText) + '</b></div>'
      + (wishStr ? '<div class="hd-wish"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg><span>희망일 ' + esc(wishStr) + '</span></div>' : '')
      + '<div class="hd-worker-card">'
      +   '<div class="hd-wk-col">'
      +     '<span class="hd-wk-k"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>시공담당자</span>'
      +     '<b>' + esc(workerName || '미배정') + '</b>'
      +   '</div>'
      +   '<div class="hd-wk-div" aria-hidden="true"></div>'
      +   '<div class="hd-wk-col">'
      +     '<span class="hd-wk-k"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/></svg>연락처</span>'
      +     '<b>' + esc(activePhone || '미등록') + '</b>'
      +   '</div>'
      +   (activeDigits.length >= 9
            ? '<div class="hd-wk-acts">'
              + '<a class="hd-btn-call" href="' + esc(telHref(activePhone)) + '"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/></svg>전화</a>'
              + '<a class="hd-btn-sms" href="' + esc(smsHrefMain) + '" data-act="as-sms-send" data-id="' + esc(a.id) + '"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>문자</a>'
              + '</div>'
            : '')
      + '</div>'
      + (a.status !== 'done'
          ? '<div class="as-sms-direct hd-direct">'
            + '<input type="tel" inputmode="tel" class="as-sms-tel" value="' + esc(directSaved) + '" placeholder="다른 번호로 보낼 때 직접 입력 (010-0000-0000)" aria-label="문자 보낼 번호 직접 등록">'
            + '<button type="button" class="hd-btn-sms" data-act="as-sms-direct" data-id="' + esc(a.id) + '">문자</button>'
            + '</div>'
          : '')
      + '<div class="hd-two">'
      +   '<div class="hd-box"><span class="hd-box-k"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/></svg>공종</span><b>' + esc(procName) + '</b></div>'
      +   '<div class="hd-box"><span class="hd-box-k"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg>위치</span><b>' + esc(a.location || '미기재') + '</b></div>'
      + '</div>'
      + ((a.symptom || a.note)
          ? '<div class="hd-notes-card">'
            + (a.symptom ? '<div class="hd-note-row"><span class="hd-note-k"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>세부내용</span><div class="hd-note-v">' + esc(a.symptom) + '</div></div>' : '')
            + (a.note ? '<div class="hd-note-row"><span class="hd-note-k"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>특이사항</span><div class="hd-note-v">' + esc(a.note) + '</div></div>' : '')
            + '</div>'
          : '')
      + (photos.length
          ? '<div class="hd-sec-card">'
            +   '<div class="hd-sec-head"><span><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg><b>현장 첨부사진</b> <em>' + photos.length + '장</em></span>'
            +     '<button type="button" class="hd-all-btn" data-act="as-photo" data-photo="' + esc(photos[0]) + '" data-name="현장 첨부사진 1">전체보기 ›</button></div>'
            +   '<div class="hd-photo-strip">' + photos.map(function(pid, pi){
                  return '<button type="button" class="hd-photo-item" data-act="as-photo" data-photo="' + esc(pid) + '" data-name="현장 첨부사진 ' + (pi + 1) + '"><img src="' + photoUrl(pid) + '" alt="현장 첨부사진 ' + (pi + 1) + '"></button>';
                }).join('') + '</div>'
            + '</div>'
          : '')
      + '<div class="hd-sec-card">'
      +   '<div class="hd-sec-head"><span><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/></svg><b>처리 진행 상태</b></span></div>'
      +   '<div class="hd-stepper">' + stepHtml + '</div>'
      +   '<p class="hd-tip">시공자 전달부터 시공자 화면에 노출됩니다.</p>'
      + '</div>'
      /* v39.69 — AS 보수 비용·처리 업체. 저장하면 그 현장 손익의 지출로 자동 반영된다. */
      + '<div class="hd-sec-card as-cost">'
      +   '<div class="hd-sec-head"><span><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="1" x2="12" y2="23"/><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/></svg><b>보수 비용</b> <em>손익 지출로 자동 반영</em></span>'
      +     (a.repairCost ? '<b class="as-cost-total">' + moneyText(a.repairCost) + '원</b>' : '') + '</div>'
      +   '<div class="two">'
      +     '<label class="field"><span>보수 비용</span><span class="moneywrap"><input class="as-cost-in" inputmode="numeric" autocomplete="off" placeholder="0" value="' + (a.repairCost ? esc(moneyText(a.repairCost)) : '') + '"><em>원</em></span></label>'
      +     '<label class="field"><span>처리 업체</span><input class="as-cost-vendor" maxlength="40" autocomplete="off" list="expVendorList" placeholder="예: ○○목공" value="' + esc(a.repairVendor || '') + '"></label>'
      +   '</div>'
      +   '<label class="field"><span>보수 메모 <em>선택</em></span><input class="as-cost-memo" maxlength="200" autocomplete="off" placeholder="예: 방문 2회 · 자재비 포함" value="' + esc(a.repairMemo || '') + '"></label>'
      +   '<div class="as-cost-foot">'
      +     '<span class="as-cost-hint">' + (a.repairCost ? '저장하면 손익 지출의 [AS 보수] 항목이 갱신됩니다.' : '금액을 넣으면 손익 지출에 [AS 보수] 항목이 생깁니다.') + '</span>'
      +     '<button type="button" class="btn primary sm as-cost-save" data-act="as-cost-save" data-id="' + esc(a.id) + '">보수 비용 저장</button>'
      +   '</div>'
      + '</div>'
      + (donePhotos.length
          ? '<div class="hd-sec-card">'
            +   '<div class="hd-sec-head"><span><b>처리 완료 사진</b> <em>' + donePhotos.length + '장' + (a.doneAt ? ' · ' + esc(fmtStamp(a.doneAt)) : '') + '</em></span></div>'
            +   '<div class="hd-photo-strip">' + donePhotos.map(function(pid, pi){
                  return '<button type="button" class="hd-photo-item" data-act="as-photo" data-photo="' + esc(pid) + '" data-name="완료 사진 ' + (pi + 1) + '"><img src="' + photoUrl(pid) + '" alt="완료 사진 ' + (pi + 1) + '"></button>';
                }).join('') + '</div>'
            + '</div>'
          : '')
      + '<div class="hd-foot">'
      +   (donePhotos.length >= 5 ? '' : '<button type="button" class="hd-foot-done" data-act="as-done-add" data-id="' + esc(a.id) + '"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>완료 사진 첨부</button>')
      +   '<button type="button" class="hd-foot-del" data-act="as-del-ask" data-id="' + esc(a.id) + '"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/></svg>삭제</button>'
      + '</div>'
      + '</div>';
  }

  /* v40.06 — AS 상태를 공정표 상태 알약 색으로: 접수됨=예정색 · 시공자 전달=진행중색 · 처리 완료=완료색 */
  function asPillHTML(a){
    if (a.status === 'done') return '<span class="ptc-st done">' + PT_IC.done + '처리 완료</span>';
    if (a.status === 'assigned') return '<span class="ptc-st doing">' + PT_IC.doing + '시공자 전달</span>';
    return '<span class="ptc-st plan">' + PT_IC.plan + '접수됨</span>';
  }
  function asAdminItemHTML(site, a, idx){
    if (state.asEdit === a.id) return asEditFormHTML(site, a);
    var procLbl = a.process ? normProcName(a.process) : '공종미정';
    var sumTxt = [a.location, a.symptom].filter(Boolean).join(' · ') || '내용 없음';
    var photos = Array.isArray(a.photos) ? a.photos : [];
    var thumbHtml = photos.length
      ? '<span class="as-row-thumb"><img src="' + photoUrl(photos[0]) + '" alt="" loading="lazy">' + (photos.length > 1 ? '<em>+' + (photos.length - 1) + '</em>' : '') + '</span>'
      : '';
    var dateShort = a.createdAt ? fmtShort(String(a.createdAt).slice(0, 10)) : '';
    var smsBtn = (a.status !== 'done'
      ? '<button type="button" class="as-row-ico" data-act="as-kakao-share" data-id="' + esc(a.id) + '" aria-label="카톡 공유" title="카톡 공유">'
        +   '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3C6.48 3 2 6.58 2 11c0 2.83 1.84 5.31 4.62 6.74-.2.74-.73 2.68-.84 3.1-.13.52.19.51.4.37.17-.11 2.63-1.78 3.69-2.5.69.1 1.4.15 2.13.15 5.52 0 10-3.58 10-8s-4.48-8-10-8z"/></svg>'
        + '</button>'
        + '<button type="button" class="as-row-ico" data-act="as-row-sms" data-id="' + esc(a.id) + '" aria-label="문자 보내기" title="문자 보내기">'
        +   '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><polyline points="3 7 12 13 21 7"/></svg>'
        + '</button>'
      : '')
      + '<button type="button" class="as-row-ico danger" data-act="as-del-ask" data-id="' + esc(a.id) + '" aria-label="삭제" title="삭제">'
      +   '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/></svg>'
      + '</button>';
    /* v40.06 — 공정표와 같은 카드: 번호 · 공종 아이콘 · 공종·위치(굵게)/접수일·증상 · 상태 알약 · 사진·비용 · 카톡·문자·삭제.
       카드 아무 곳이나 누르면 예전처럼 상세가 열린다(as-toggle). */
    var nm = procLbl + (a.location ? ' · ' + a.location : '');
    var sub = (dateShort ? dateShort + ' 접수' : '') + (a.symptom ? (dateShort ? ' · ' : '') + a.symptom : '');
    return '<div class="asitem compact uc-card pt-card st-' + esc(a.status || 'received') + (a.status === 'done' ? ' done' : '') + (a.hold ? ' is-hold' : '') + '"'
      +   ' data-act="as-toggle" data-id="' + esc(a.id) + '" role="button" tabindex="0" aria-label="' + esc(nm) + ' 상세 보기">'
      + '<span class="ptc-no">' + pad2((idx || 0) + 1) + '</span>'
      + '<span class="ptc-ic">' + (typeof ptTradeIcon === 'function' ? ptTradeIcon(procLbl) : '') + '</span>'
      + '<span class="ptc-main"><b class="ptc-nm">' + esc(nm) + '</b>'
      +   '<span class="ptc-dt">' + PT_IC.cal + '<span>' + esc(sub || sumTxt) + '</span></span></span>'
      + '<span class="ptc-meta">'
      +   asPillHTML(a)
      +   (a.hold ? '<span class="ptc-st late">' + PT_IC.warn + '보류</span>' : '')
      +   thumbHtml
      +   (a.repairCost ? '<span class="as-row-cost uc-amt">' + moneyText(a.repairCost) + '원</span>' : '')
      +   '<span class="uc-acts">' + smsBtn + '</span>'
      + '</span>'
      + '</div>';
  }

  function asAdminHTML(site){
    var list = asOf(site);
    var open = 0, done = 0, holdCnt = 0;
    for (var i = 0; i < list.length; i++){
      if (list[i].status === 'done') done++; else open++;
      if (list[i].hold) holdCnt++;
    }
    var flt = state.asFilter || 'all';
    var filtered = list.filter(function(x){
      if (flt === 'open') return x.status !== 'done';
      if (flt === 'done') return x.status === 'done';
      if (flt === 'hold') return !!x.hold;
      return true;
    });
    /* v40.06 — 공정표와 같은 요약 카드 + 상태 칩(전체 · 진행중 · 완료 · 보류). 칩 동작(as-filter)은 그대로. */
    var asChip = function(key, cls, label, num){
      var on = flt === key;
      return '<button type="button" class="pt-chip c-' + cls + (on ? ' on' : '') + '" data-act="as-filter" data-val="' + key + '" aria-pressed="' + (on ? 'true' : 'false') + '">'
        + label + ' <b>' + num + '</b></button>';
    };
    var html = '<section class="ascard ascard-clean uc-page" id="sec-as">'
      + '<div class="as-page-head"><h2>AS 접수 관리</h2></div>'
      + ucSumHTML({ pct: list.length ? done / list.length * 100 : 0, cap: '처리율',
          title: '전체 <b>' + list.length + '</b>건 AS',
          items: [{ cls: 'done', label: '완료', num: done }, { cls: 'doing', label: '진행중', num: open }, { cls: 'late', label: '보류', num: holdCnt }] })
      + '<div class="pt-bar uc-bar"><div class="pt-chips as-filter-bar" role="group" aria-label="AS 상태별 보기">'
      +   asChip('all', 'all', '전체', list.length) + asChip('open', 'doing', '진행중', open) + asChip('done', 'done', '완료', done) + asChip('hold', 'late', '보류', holdCnt)
      + '</div></div>';
    var notifyOverlayHtml = '';
    if (state.confirmDelAs){
      var delItem = null;
      for (var di = 0; di < list.length; di++) if (list[di].id === state.confirmDelAs) delItem = list[di];
      if (delItem){
        var delLoc = [delItem.location, delItem.process ? normProcName(delItem.process) : ''].filter(Boolean).join(' · ');
        notifyOverlayHtml = '<div class="as-notify-ov" data-act="as-del-cancel">'
          + '<div class="as-notify-modal" data-act="as-modal-noop" role="dialog" aria-modal="true">'
          +   '<button type="button" class="as-notify-x" data-act="as-del-cancel" aria-label="안내 닫기">×</button>'
          +   '<div class="as-notify-badge" style="background:#FEF2F2;color:#B91C1C" aria-hidden="true"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg></div>'
          +   '<div class="as-notify-k" style="color:#B91C1C">AS 삭제</div>'
          +   (delLoc ? '<div class="as-notify-loc">' + esc(delLoc) + '</div>' : '')
          +   '<p class="as-notify-q">삭제하시겠습니까?</p>'
          +   '<div class="as-notify-yn">'
          +     '<button type="button" class="btn danger" data-act="as-del-confirm" data-id="' + esc(delItem.id) + '">삭제</button>'
          +     '<button type="button" class="btn ghost" data-act="as-del-cancel">취소</button>'
          +   '</div>'
          + '</div></div>';
      }
    } else if (state.asAskPrompt && !state.asNotifyId){
      notifyOverlayHtml = '<div class="as-notify-ov" data-act="as-ask-no">'
        + '<div class="as-notify-modal" data-act="as-modal-noop" role="dialog" aria-modal="true">'
        +   '<button type="button" class="as-notify-x" data-act="as-ask-no" aria-label="안내 닫기">×</button>'
        +   '<div class="as-notify-badge" aria-hidden="true"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/></svg></div>'
        +   '<div class="as-notify-k">AS 접수</div>'
        +   (site && site.name ? '<div class="as-notify-loc">현장명 : ' + esc(site.name) + '</div>' : '')
        +   '<p class="as-notify-q">A/S 접수하시겠습니까?</p>'
        +   '<div class="as-notify-yn">'
        +     '<button type="button" class="btn primary" data-act="as-ask-yes">예</button>'
        +     '<button type="button" class="btn ghost" data-act="as-ask-no">아니오</button>'
        +   '</div>'
        + '</div></div>';
    } else if (state.asNotifyId){
      var na = null;
      for (var ni = 0; ni < list.length; ni++) if (list[ni].id === state.asNotifyId) na = list[ni];
      if (na){
        var step = state.asNotifyStep || 'ask';
        var contacts = asNotifyContacts(site, na.process);
        var notifyBody = '';
        if (step === 'ask'){
          var askText = '담당 작업자';
          if (contacts.length === 1){
            var c0 = contacts[0];
            var co0 = String(c0.company || '').trim();
            var nm0 = String(c0.name || '').trim();
            var who0 = (co0 && nm0 && co0 !== nm0) ? (co0 + ' ' + nm0) : (co0 || nm0 || '담당 작업자');
            var ph0 = c0.phone ? (' (' + esc(c0.phone) + ')') : '';
            askText = '<b>' + esc(who0) + '</b>' + ph0;
          } else if (contacts.length > 1){
            askText = '등록된 담당자 ' + contacts.length + '명';
          } else {
            askText = '등록된 작업자가 없어요';
          }
          notifyBody = '<p class="as-notify-q">' + askText + '</p>'
            + '<div class="as-notify-yn" style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px">'
            +   '<button type="button" class="btn as-kakao-btn" data-act="as-kakao-share" data-id="' + esc(na.id) + '" style="justify-content:center;padding:0 6px;font-size:12.5px">'
            +     '<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 3C6.48 3 2 6.58 2 11c0 2.83 1.84 5.31 4.62 6.74-.2.74-.73 2.68-.84 3.1-.13.52.19.51.4.37.17-.11 2.63-1.78 3.69-2.5.69.1 1.4.15 2.13.15 5.52 0 10-3.58 10-8s-4.48-8-10-8z"/></svg>'
            +     '<span>카톡발송</span></button>'
            +   '<button type="button" class="btn primary" data-act="as-notify-yes" data-id="' + esc(na.id) + '" style="padding:0 6px;font-size:12.5px">문자발송</button>'
            +   '<button type="button" class="btn ghost" data-act="as-notify-no" data-id="' + esc(na.id) + '" style="padding:0 6px;font-size:12.5px">직접입력</button>'
            + '</div>'
            + '<div style="margin-top:8px"><button type="button" class="linkbtn" data-act="as-notify-hold" data-id="' + esc(na.id) + '" style="font-size:12px;color:#3C3833">보류하기</button></div>';
        } else if (step === 'manual'){
          notifyBody = '<p class="as-notify-q">보내실 번호를 직접 입력해 주세요.</p>'
            + '<div class="as-sms-direct">'
            +   '<input type="tel" inputmode="tel" class="as-sms-tel" placeholder="010-0000-0000" aria-label="문자 보낼 번호 직접 입력">'
            +   '<button type="button" class="btn primary" data-act="as-sms-direct" data-id="' + esc(na.id) + '">문자</button>'
            + '</div>'
            + '<div class="as-notify-yn" style="margin-top:10px">'
            +   '<button type="button" class="btn ghost" data-act="as-notify-hold" data-id="' + esc(na.id) + '">보류하기</button>'
            + '</div>';
        } else {
          if (contacts.length){
            var bodyStr = asSmsBody(site, na, contacts[0]);
            notifyBody = '<p class="as-notify-q">문자 보낼 담당자를 선택해 주세요.</p>'
              + '<div class="as-sms-multi">' + contacts.map(function(c){
                  var co = String(c.company || '').trim();
                  var nm = String(c.name || '').trim();
                  var who = (co && nm && co !== nm) ? (co + ' ' + nm) : (co || nm);
                  var href = smsHref([String(c.phone).replace(/[^0-9]/g, '')], bodyStr);
                  return '<a class="as-sms wide" href="' + esc(href) + '" data-act="as-sms-send" data-id="' + esc(na.id) + '">'
                    + '<span>' + esc(who || '담당 기사') + ' 문자 보내기</span></a>';
                }).join('') + '</div>';
          } else {
            notifyBody = '<p class="as-notify-q">해당 공종에 등록된 작업자가 없어요.<br>번호를 직접 입력해 주세요.</p>'
              + '<div class="as-sms-direct">'
              +   '<input type="tel" inputmode="tel" class="as-sms-tel" placeholder="010-0000-0000" aria-label="문자 보낼 번호 직접 입력">'
              +   '<button type="button" class="btn primary" data-act="as-sms-direct" data-id="' + esc(na.id) + '">문자</button>'
              + '</div>';
          }
        }
        var locStr = [na.location, na.process ? normProcName(na.process) : ''].filter(Boolean).join(' · ');
        notifyOverlayHtml = '<div class="as-notify-ov" data-act="as-notify-close">'
          + '<div class="as-notify-modal" data-act="as-modal-noop" role="dialog" aria-modal="true">'
          +   '<button type="button" class="as-notify-x" data-act="as-notify-close" aria-label="안내 닫기">×</button>'
          +   '<div class="as-notify-badge" aria-hidden="true"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg></div>'
          +   '<div class="as-notify-k">접수 완료</div>'
          +   (site && site.name ? '<div class="as-notify-site" style="font-size:12.5px;font-weight:800;color:#201F1D;margin-top:2px">현장명 : ' + esc(site.name) + '</div>' : '')
          +   (locStr ? '<div class="as-notify-loc">' + esc(locStr) + '</div>' : '')
          +   notifyBody
          + '</div></div>';
      }
    } else if (state.asOpenId){
      var da = null;
      for (var ddi = 0; ddi < list.length; ddi++) if (list[ddi].id === state.asOpenId) da = list[ddi];
      if (da){
        notifyOverlayHtml = '<div class="as-notify-ov" data-act="as-detail-close">'
          + '<div class="as-notify-modal as-detail-modal hd-modal" data-act="as-modal-noop" role="dialog" aria-modal="true">'
          +   asAdminDetailBodyHTML(site, da)
          + '</div></div>';
      }
    }
    setTimeout(function(){
      var p = document.getElementById('asNotifyPortal');
      if (notifyOverlayHtml){
        var wasOpen = !!(p && p.innerHTML && p.innerHTML.trim());
        if (!p){ p = document.createElement('div'); p.id = 'asNotifyPortal'; document.body.appendChild(p); }
        p.innerHTML = notifyOverlayHtml;
        if (!wasOpen){
          try {
            var curSt = history.state || {};
            if (!curSt.hhauzPortal) history.pushState(Object.assign({}, curSt, { hhauzPortal: 'as' }), '', location.href);
          } catch(e){}
        }
      } else if (p){
        p.remove();
      }
    }, 0);
    if (state.asForm){
      html += asFormHTML(site, true);
    } else {
      html += '<button type="button" class="as-add-wide" data-act="as-open">+ 하자 직접 등록</button>';
    }
    html += '<div class="as-list-head"><b>접수 목록</b><span>진행 ' + open + '건 · 완료 ' + done + '건</span></div>';
    if (!filtered.length){
      html += '<p class="as-empty">' + (list.length ? '선택한 조건에 해당하는 AS가 없어요.' : '고객이 AS를 접수하면 여기에서 상태 변경·메모·완료 사진을 관리할 수 있어요.') + '</p>';
    } else {
      html += '<div class="as-list">';
      for (var j = 0; j < filtered.length; j++) html += asAdminItemHTML(site, filtered[j], j);
      html += '</div>';
    }
    return html + '</section>';
  }

  /* 시공자 화면 맨 위 — 주소·공동비번·세대비번을 한 번에 복사하는 원터치 카드.
     현장에 도착해 한 손으로 열쇠 정보를 확인하고 그대로 복사한다. */
  function partnerCopyHTML(site){
    if (!site) return '';
    var rows = '';
    if (site.lobbyPin) rows += '<div class="pc-row"><span>공동현관</span><b>' + esc(site.lobbyPin) + '</b></div>';
    if (site.doorPin) rows += '<div class="pc-row"><span>세대현관</span><b>' + esc(site.doorPin) + '</b></div>';
    var copyText0 = siteInfoCopyText(site);
    return '<section class="pcopy">'
      + '<div class="pc-k">현장 열쇠</div>'
      + '<div class="pc-addr">' + esc(site.address || '주소 미입력')
      +   (site.unit ? ' · ' + esc(site.unit) : '') + '</div>'
      + (rows ? '<div class="pc-rows">' + rows + '</div>' : '')
      + (copyText0 ? '<button type="button" class="pc-btn" data-act="copy-site-info">주소·비번 한 번에 복사<span class="ct">눌러서 복사</span></button>' : '')
      + '</section>';
  }

  /* 시공자 화면 맨 위 — 담당자에게 바로 거는 큰 전화 버튼 하나.
     현장 공통정보의 담당자(이름·직책·연락처)를 그대로 쓰고, 번호가 비어 있으면
     걸리지 않는 버튼 대신 연락처가 없다는 안내만 남긴다. */
  function partnerCallHTML(site){
    if (!site) return '';
    var who = [managerNameOf(site), String(site.managerTitle || '').trim()].filter(Boolean).join(' ');
    var ic = '<span class="pcall-ic" aria-hidden="true"></span>';
    if (!site.managerPhone){
      return '<div class="pcall off" role="note" data-call="none">' + ic
        + '<span class="pcall-tx"><b>담당자 전화하기</b>'
        +   '<span>' + (who ? esc(who) + ' · ' : '') + '연락처가 아직 등록되지 않았어요</span></span>'
        + '</div>';
    }
    var sub = (who ? esc(who) + ' · ' : '') + '<em class="pcall-num">' + esc(telDisplay(site.managerPhone)) + '</em>';
    return '<a class="pcall" href="' + esc(telHref(site.managerPhone)) + '" data-call="manager"'
      +   ' aria-label="담당자 전화하기' + (who ? ' · ' + esc(who) : '') + ' · ' + esc(telDisplay(site.managerPhone)) + '">'
      +   ic
      +   '<span class="pcall-tx"><b>담당자 전화하기</b><span>' + sub + '</span></span>'
      +   '<span class="pcall-go" aria-hidden="true">›</span>'
      + '</a>';
  }

  /* 시공자 화면의 공종 필터 — ?trade=전기 로 들어오면 그 공종 하자만 먼저 보인다. */
  function asTradeChips(list){
    var seen = {}, out = [];
    for (var i = 0; i < list.length; i++){
      var p = String((list[i] && list[i].process) || '').trim();
      if (!p) continue;
      var n = normProcName(p);
      if (!n || seen[n]) continue;
      seen[n] = 1; out.push(n);
    }
    return out;
  }
  function asTradeHit(a, trade){
    if (!trade || trade === 'all') return true;
    var p = String((a && a.process) || '').trim();
    if (!p) return false;
    return tradeMatchesTask(trade, normProcName(p));
  }

  function asPartnerHTML(site){
    var all = asOf(site);
    if (!all.length) return '';
    var cur = state.partnerAsTrade || PARTNER_TRADE || 'all';
    state.partnerAsTrade = cur;
    var trades = asTradeChips(all);
    var list = all.filter(function(a){ return asTradeHit(a, cur); });
    var chips = '';
    if (trades.length > 1 || cur !== 'all'){
      var mk = function(key, label, n){
        return '<button type="button" class="as-tchip' + (cur === key ? ' on' : '') + '"'
          + ' data-act="partner-as-trade" data-trade="' + esc(key) + '"'
          + ' aria-pressed="' + (cur === key ? 'true' : 'false') + '">' + esc(label) + '<b>' + n + '</b></button>';
      };
      chips = '<div class="as-tradechips" role="group" aria-label="공종 필터">'
        + mk('all', '전체', all.length)
        + trades.map(function(t){
            var n = all.filter(function(a){ return asTradeHit(a, t); }).length;
            return mk(t, t, n);
          }).join('')
        + '</div>';
    }
    var html = '<section class="ascard"><div class="as-head"><b>AS · 하자 접수</b><span class="tag">시공자용</span>'
      + '<span class="ac-note">' + (cur === 'all' ? list.length + '건' : esc(cur) + ' ' + list.length + '건') + ' · 담당자에게 전달된 건</span></div>'
      + chips
      + (list.length ? '' : '<p class="as-empty">' + (cur === 'all' ? '아직 접수된 AS가 없어요.' : esc(cur) + ' 공종으로 접수된 하자가 없어요.') + '</p>')
      + '<div class="as-list">';
    for (var i = 0; i < list.length; i++){
      var a = list[i];
      html += '<div class="asitem' + (a.status === 'done' ? ' done' : '') + '" data-id="' + esc(a.id) + '">'
        + '<div class="asitem-top">' + asStatusHTML(a)
        +   asProcHTML(a)
        +   (a.location ? '<span class="as-loc">' + esc(a.location) + '</span>' : '')
        +   '<span class="as-date">' + esc(fmtStamp(a.createdAt)) + '</span></div>'
        + asMetaHTML(a)
        + (a.symptom ? '<p class="as-sym">' + esc(a.symptom) + '</p>' : '')
        + asNoteHTML(a)
        + asPhotosHTML(a.photos, '접수 사진')
        + asDoneBlockHTML(a)
        + ((a.status === 'assigned' || a.status === 'done')
          ? '<div class="as-acts">'
            +   (state.partnerAsBusy === a.id
              ? '<span class="pbusy">저장 중…</span>'
              : (a.status === 'done'
                ? '<button type="button" class="pact green ghost" data-act="partner-as-status" data-id="' + esc(a.id) + '" data-status="assigned">진행중으로 되돌리기</button>'
                : '<button type="button" class="pact green" data-act="partner-as-status" data-id="' + esc(a.id) + '" data-status="done">처리 완료</button>'))
            + '</div>'
          : '')
        + '</div>';
    }
    return html + '</div></section>';
  }

  /* 하자 공정 지정 — 나중에라도 어느 공정 하자인지 표시한다(관리자). */
  async function setAsProcess(id, value){
    var site = currentSite();
    if (!site || !state.canEdit || !id) return;
    var val = String(value || '').slice(0, 40);
    var body = await mutate({ action: 'update-as-request', siteId: site.id, requestId: id, process: val }, null);
    if (!body) return;
    toast(val ? '하자 공종을 ' + val + '(으)로 변경했어요' : '하자 공종을 지웠어요');
  }

  async function openAsPhoto(id, name){
    if (!id) return;
    try {
      toast('사진 불러오는 중…', null, 8000);
      var res = await fetch(photoUrl(id), { cache: 'no-store' });
      if (!res.ok) throw apiError('사진을 열지 못했어요');
      var blob = await res.blob();
      showDocModal({ name: name || 'AS 사진', type: blob.type || 'image/jpeg' }, blob);
    } catch(err){
      toast(err.message || '사진을 열지 못했어요');
    }
  }

  async function submitAsRequest(form){
    var site = currentSite();
    if (!site || state.asBusy) return;
    var location = form.elements.location ? String(form.elements.location.value || '').trim().slice(0, 80) : '';
    if (!location){
      toast('위치를 입력해 주세요', 'err');
      if (form.elements.location) form.elements.location.focus();
      return;
    }
    var symptom = form.elements.symptom ? String(form.elements.symptom.value || '').trim().slice(0, 1000) : '';
    if (!symptom){
      toast('세부내용을 적어 주세요', 'err');
      if (form.elements.symptom) form.elements.symptom.focus();
      return;
    }
    var process = form.elements.process ? String(form.elements.process.value || '').trim().slice(0, 40) : '';
    var moveIn = form.elements.moveIn ? String(form.elements.moveIn.value || '') : '';
    if (moveIn !== 'before' && moveIn !== 'living') moveIn = '';
    var wantDate = form.elements.wantDate ? String(form.elements.wantDate.value || '') : '';
    var wantTime = form.elements.wantTime ? String(form.elements.wantTime.value || '') : '';
    var note = form.elements.note ? String(form.elements.note.value || '').trim().slice(0, 300) : '';
    var customerPhone = form.elements.customerPhone ? String(form.elements.customerPhone.value || '').trim().slice(0, 30) : '';
    var sharePhone = !!(form.elements.sharePhone && form.elements.sharePhone.checked);
    var files = state.asFiles.slice(0, 5);
    var btn = document.getElementById('asSubmit');
    state.asBusy = true;
    if (btn){ btn.disabled = true; btn.textContent = '접수 중…'; }
    var ids = [];
    try {
      for (var i = 0; i < files.length; i++){
        toast('사진 올리는 중… ' + (i + 1) + '/' + files.length, null, 20000);
        var dataUrl = await compressImage(files[i].file, 1280, 0.75);
        var up = await apiPost({ action: 'upload-as-photo', siteId: site.id, data: dataUrl });
        if (up && up.id) ids.push(up.id);
      }
      var before = {};
      var beforeList = asOf(site);
      for (var bi = 0; bi < beforeList.length; bi++) before[beforeList[bi].id] = 1;
      /* v39.92 — 이 접수 한 건의 id 를 화면이 먼저 정해 보낸다. 연결이 끊겨 실패로 보였는데 실제로는
         저장된 경우, 같은 내용으로 다시 누르면 같은 id 라 서버가 새로 만들지 않는다(AS 중복 접수 방지). */
      var asReqId = retryId('as', [site.id, location, process, symptom, moveIn, wantDate, wantTime, note, customerPhone, sharePhone, files.length]);
      var body = await apiPost({ action: 'create-as-request', siteId: site.id, requestId: asReqId, location: location, process: process, symptom: symptom,
        moveIn: moveIn, wantDate: wantDate, wantTime: wantTime, note: note, customerPhone: customerPhone,
        sharePhoneWithWorker: sharePhone, photos: ids });
      applyServerState(body);
      retryIdDone('as');
      clearAsFiles();
      asDraftClear();
      state.asForm = false;
      /* 방금 만든 접수 건 — 담당 기사에게 문자로 알릴 수 있게 표시해 둔다. */
      var afterList = asOf(currentSite());
      for (var ai2 = 0; ai2 < afterList.length; ai2++){
        if (!before[afterList[ai2].id]){ state.asNotifyId = afterList[ai2].id; state.asNotifyStep = 'ask'; break; }
      }
      render();
      var nc = state.canEdit ? asNotifyContact(currentSite(), process) : null;
      toast(state.canEdit
        ? (nc ? '하자·AS를 등록했어요 · ' + [nc.company, nc.name].filter(Boolean).join(' ') + '에 문자로 알려 주세요' : '하자·AS를 등록했어요 · 아래에서 상태를 관리하세요')
        : 'AS 접수됐어요 · 처리 상태는 여기에서 확인하실 수 있어요');
    } catch(err){
      /* 접수 자체가 실패하면 방금 올린 사진은 붙을 곳이 없다 — 저장소에 남기지 않고 지운다.
         (고른 사진은 그대로 남아 있어 다시 누르면 새로 올린다) */
      for (var d = 0; d < ids.length; d++){
        try { await apiDelete('/api/photo?id=' + encodeURIComponent(ids[d])); } catch(e){}
      }
      toast((err.message || 'AS를 접수하지 못했어요') + (isRetriableError(err) ? ' · 다시 눌러 주세요' : ''), 'err', 4200);
    } finally {
      state.asBusy = false;
      if (btn){ btn.disabled = false; btn.textContent = state.canEdit ? '하자 등록하기' : 'AS 접수하기'; }
    }
  }

  /* 접수된 하자·AS 재수정 저장 — 입력값과 사진(기존 유지·삭제·새 추가)을 그대로 반영한다. */
  async function saveAsEditForm(form){
    var site = currentSite();
    if (!site || !state.canEdit || !state.asEdit || state.asBusy) return;
    var a = asEditOf(site);
    if (!a){ resetAsEdit(); render(); return; }
    var val = function(name){ return form.elements[name] ? String(form.elements[name].value || '') : ''; };
    var location = val('location').trim().slice(0, 80);
    var symptom = val('symptom').trim().slice(0, 1000);
    if (!location){
      toast('위치를 입력해 주세요', 'err');
      if (form.elements.location) form.elements.location.focus();
      return;
    }
    if (!symptom){
      toast('세부내용을 적어 주세요', 'err');
      if (form.elements.symptom) form.elements.symptom.focus();
      return;
    }
    var process = val('process').trim().slice(0, 40);
    var moveIn = val('moveIn');
    if (moveIn !== 'before' && moveIn !== 'living') moveIn = '';
    var wantDate = val('wantDate');
    var wantTime = val('wantTime');
    var note = val('note').trim().slice(0, 300);
    var customerPhone = val('customerPhone').trim().slice(0, 30);
    var sharePhone = !!(form.elements.sharePhone && form.elements.sharePhone.checked);
    /* v39.69 — AS 보수 비용 · 처리 업체 · 메모 */
    var repairCost = form.elements.repairCost ? moneyValue(form.elements.repairCost.value) : 0;
    var repairVendor = val('repairVendor').trim().slice(0, 40);
    var repairMemo = val('repairMemo').trim().slice(0, 200);
    var kept = (state.asEditPhotos || []).slice(0, 5);
    var files = (state.asFiles || []).slice(0, Math.max(0, 5 - kept.length));
    var btn = form.querySelector('button[type="submit"]');
    var prevLabel = btn ? btn.textContent : '';
    state.asBusy = true;
    if (btn){ btn.disabled = true; btn.textContent = '저장 중…'; }
    try {
      var ids = [];
      for (var i = 0; i < files.length; i++){
        toast('사진 올리는 중… ' + (i + 1) + '/' + files.length, null, 20000);
        var dataUrl = await compressImage(files[i].file, 1280, 0.75);
        var up = await apiPost({ action: 'upload-as-photo', siteId: site.id, data: dataUrl });
        if (up && up.id) ids.push(up.id);
      }
      var photos = kept.concat(ids).slice(0, 5);
      var body = await apiPost({ action: 'update-as-request', siteId: site.id, requestId: state.asEdit,
        location: location, process: process, symptom: symptom, moveIn: moveIn,
        wantDate: wantDate, wantTime: wantTime, note: note, customerPhone: customerPhone,
        sharePhoneWithWorker: sharePhone, photos: photos,
        repairCost: repairCost, repairVendor: repairVendor, repairMemo: repairMemo });
      if (!body || body.ok === false) throw new Error((body && body.error) || '수정하지 못했어요');
      applyServerState(body);
      resetAsEdit();
      render();
      toast('하자 접수 내용을 수정했어요 · 고객·시공자 화면에도 반영됩니다');
    } catch(err){
      /* 수정이 실패하면 이번에 올린 사진만 지운다 — 기존 사진(kept)은 건드리지 않는다. */
      for (var d = 0; d < ids.length; d++){
        try { await apiDelete('/api/photo?id=' + encodeURIComponent(ids[d])); } catch(e){}
      }
      toast(err.message || '하자 접수 내용을 수정하지 못했어요', 'err', 4200);
    } finally {
      state.asBusy = false;
      if (btn && btn.isConnected){ btn.disabled = false; btn.textContent = prevLabel || '저장'; }
    }
  }

  async function setAsStatus(id, status){
    var site = currentSite();
    if (!site || !state.canEdit || !id || !status) return;
    var body = await mutate({ action: 'update-as-request', siteId: site.id, requestId: id, status: status }, null);
    if (!body) return;
    toast(status === 'done' ? '처리 완료로 바꿨어요 · 고객·시공자 화면에도 표시됩니다'
      : (status === 'assigned' ? '시공자에게 전달했어요 · 시공자 화면에 보입니다' : '접수됨으로 되돌렸어요 · 시공자 화면에서 숨겼어요'));
  }

  window.setAsHold = async function(id, hold){
    var site = currentSite();
    if (!site || !state.canEdit || !id) return;
    var body = await mutate({ action: 'update-as-request', siteId: site.id, requestId: id, hold: !!hold }, hold ? '보류 상태로 표시했어요' : null);
    if (!body) return;
  };

  window.saveAsDirectPhone = async function(id, phone, andAssign){
    var site = currentSite();
    if (!site || !state.canEdit || !id) return;
    var payload = { action: 'update-as-request', siteId: site.id, requestId: id, directPhone: String(phone || '').trim(), hold: false };
    if (andAssign) payload.status = 'assigned';
    await mutate(payload, null);
  };

  async function saveAsMemo(id, value){
    var site = currentSite();
    if (!site || !state.canEdit) return;
    await mutate({ action: 'update-as-request', siteId: site.id, requestId: id, memo: String(value || '').slice(0, 600) }, null);
  }

  async function deleteAsRequest(id){
    var site = currentSite();
    if (!site || !state.canEdit) return;
    var body = await mutate({ action: 'delete-as-request', siteId: site.id, requestId: id }, 'AS 접수를 삭제했어요');
    if (!body) return;
    state.confirmDelAs = null;
    render();
  }

  /* 관리자 — 처리 완료 사진 첨부 (고객 AS 사진과 같은 photo 저장) */
  function pickAsDonePhotos(id){
    if (!state.canEdit || state.asDoneBusy) return;
    var input = document.getElementById('asDoneInput');
    if (!input) return;
    state.asDoneTarget = id;
    input.value = '';
    input.click();
  }

  async function onAsDonePicked(input){
    var site = currentSite();
    var id = state.asDoneTarget;
    if (!site || !state.canEdit || !id || state.asDoneBusy) return;
    var files = [];
    var picked = input.files || [];
    for (var i = 0; i < picked.length; i++) files.push(picked[i]);
    input.value = '';
    if (!files.length) return;
    var list = asOf(site);
    var req = null;
    for (var j = 0; j < list.length; j++) if (list[j].id === id) req = list[j];
    if (!req) return;
    var have = (req.donePhotos || []).length;
    var room = 5 - have;
    if (room <= 0){ toast('완료 사진은 5장까지 올릴 수 있어요'); return; }
    var use = files.slice(0, room);
    state.asDoneBusy = true;
    state.saving++;
    renderSync();
    var ids = [];
    try {
      for (var k = 0; k < use.length; k++){
        toast('완료 사진 올리는 중… ' + (k + 1) + '/' + use.length, null, 20000);
        var dataUrl = await compressImage(use[k], 1280, 0.78);
        var up = await apiPost({ action: 'upload', data: dataUrl }, '/api/photo');
        if (up && up.id) ids.push(up.id);
      }
    } catch(err){
      toast(err.message || '사진을 올리지 못했어요', null, 4200);
    }
    state.saving--;
    state.asDoneBusy = false;
    if (!ids.length){ render(); return; }
    var fresh = currentSite();
    var cur = [];
    var fl = fresh ? asOf(fresh) : [];
    for (var q = 0; q < fl.length; q++) if (fl[q].id === id) cur = (fl[q].donePhotos || []).slice();
    var body = await mutate({ action: 'update-as-request', siteId: (fresh || site).id, requestId: id, donePhotos: cur.concat(ids).slice(0, 5) }, ids.length + '장 완료 사진을 첨부했어요');
    if (!body){
      for (var d = 0; d < ids.length; d++){
        try { await apiDelete('/api/photo?id=' + encodeURIComponent(ids[d])); } catch(e){}
      }
    }
    render();
  }

  async function removeAsDonePhoto(id, photoId){
    var site = currentSite();
    if (!site || !state.canEdit || !photoId) return;
    var list = asOf(site);
    var req = null;
    for (var i = 0; i < list.length; i++) if (list[i].id === id) req = list[i];
    if (!req) return;
    var next = (req.donePhotos || []).filter(function(p){ return p !== photoId; });
    var body = await mutate({ action: 'update-as-request', siteId: site.id, requestId: id, donePhotos: next }, null);
    if (!body) return;
    try { await apiDelete('/api/photo?id=' + encodeURIComponent(photoId)); } catch(e){}
    render();
  }


  /* 관리자 → 시공자용 링크(카톡 전달 문구) 복사 */
  function partnerShareText(site, key){
    return [
      '[' + BRAND.app + ' · 시공자용]',
      '아래 링크를 누르면 로그인 없이 「' + site.name + '」 현장의 일정·작업지시서·현장사진을 바로 볼 수 있습니다.',
      '',
      APP_URL + '/partner?site=' + encodeURIComponent(site.id) + '&k=' + encodeURIComponent(key),
      '',
      '※ 이 링크로 마감사진 올리기와 하자 처리 완료까지 할 수 있습니다. 다른 곳에는 공유하지 말아 주세요.'
    ].join('\n');
  }

  /* ================= 시공자 공유 — 반장님 고르기 (v37.5) =================
     '메뉴 → 시공자발송'(v37.9 · 예전 `추가옵션 → 시공자 공유`)은 링크만 복사하지 않고, 이 현장 공정에 등록된
     시공담당(성함·공종·전화)을 모아 체크박스로 고르게 한다.
       · 문자: sms:번호1,번호2?body=... (안드로이드 단체 문자 · 1명도 같은 방식)
       · 공유: Web Share(navigator.share) → 없거나 실패하면 클립보드 복사
     번호는 숫자만 남겨 중복을 합치고, 같은 번호의 공종은 ' · ' 로 이어 보여 준다. */
  function partnerWorkers(site){
    var out = [], byPhone = {};
    var tasks = site ? loadTasks(site.id) : [];
    for (var i = 0; i < tasks.length; i++){
      var t = tasks[i] || {};
      var digits = String(t.workerPhone || '').replace(/[^0-9]/g, '');
      if (digits.length < 9) continue;
      var trade = String(t.name || '').trim();
      if (byPhone[digits]){
        if (trade && byPhone[digits].trades.indexOf(trade) < 0) byPhone[digits].trades.push(trade);
        continue;
      }
      byPhone[digits] = {
        phone: digits,
        name: String(t.workerTitle || '').trim() || String(t.workerName || '').trim() || '반장님',
        company: String(t.workerName || '').trim(),
        trades: trade ? [trade] : []
      };
      out.push(byPhone[digits]);
    }
    return out;
  }

  async function ensurePartnerKey(site){
    var key = (site && site.partnerKey) || '';
    if (key) return key;
    try {
      var res = await apiPost({ action: 'partner-link', siteId: site.id });
      key = (res && res.partnerKey) || '';
    } catch(err){
      toast(err.message || '시공자용 링크를 만들지 못했어요');
      return '';
    }
    if (!key){ toast('시공자용 링크를 만들지 못했어요'); return ''; }
    site.partnerKey = key;
    return key;
  }

  function psCheckedPhones(){
    var out = [];
    var boxes = document.querySelectorAll('#psBody .ps-check');
    for (var i = 0; i < boxes.length; i++) if (boxes[i].checked) out.push(boxes[i].getAttribute('data-phone') || '');
    return out.filter(Boolean);
  }

  function renderPartnerShare(){
    var body = document.getElementById('psBody');
    if (!body) return;
    var workers = state.psWorkers || [];
    var checked = psCheckedPhones();
    if (!document.querySelector('#psBody .ps-check')) checked = state.psChecked || [];
    var html = '<p class="ps-lead">이 현장 공정에 등록된 시공담당 <b>' + workers.length + '명</b>이에요. 보낼 반장님을 골라 주세요.</p>'
      + '<div class="ps-list">';
    for (var i = 0; i < workers.length; i++){
      var w = workers[i];
      var on = checked.indexOf(w.phone) >= 0;
      html += '<div class="ps-row' + (on ? ' on' : '') + '">'
        + '<input type="checkbox" class="ps-check" id="psc' + i + '" data-phone="' + esc(w.phone) + '"' + (on ? ' checked' : '') + ' aria-label="' + esc(w.name) + ' 선택">'
        + '<label class="ps-who" for="psc' + i + '"><b>' + esc(w.name) + '</b>'
        +   '<em>' + esc(w.trades.join(' · ') || '공정 미지정') + (w.company && w.company !== w.name ? ' · ' + esc(w.company) : '') + '</em></label>'
        + '<span class="ps-phone">' + esc(telDisplay(w.phone)) + '</span>'
        + '<button type="button" class="btn ghost sm ps-one" data-act="ps-sms-one" data-phone="' + esc(w.phone) + '" aria-label="' + esc(w.name) + '에게 문자">문자</button>'
        + '</div>';
    }
    html += '</div>';
    html += '<div class="ps-pre"><span>보낼 문구</span><p>' + esc(state.psText || '') + '</p></div>';
    /* 버튼은 묶지 않고 세 개를 따로 둔다 — 문자 / 카톡 공유 / 링크 복사. */
    html += '<div class="ps-actions">'
      + '<button type="button" class="btn primary ps-act" id="psSmsBtn" data-act="ps-sms">문자 보내기 (' + (checked.length || 0) + '명)</button>'
      + '<button type="button" class="btn ps-act" data-act="ps-kakao">카톡 공유</button>'
      + '<button type="button" class="btn ghost ps-act" data-act="ps-copy">링크 복사</button>'
      + '</div>'
      + '<p class="cf-note">문자를 누르면 폰의 문자 앱이 열립니다. 보내기 전에 받는 사람과 내용을 확인해 주세요.</p>';
    body.innerHTML = html;
    var boxes = body.querySelectorAll('.ps-check');
    for (var b = 0; b < boxes.length; b++){
      boxes[b].addEventListener('change', function(e){
        var row = e.target.closest ? e.target.closest('.ps-row') : null;
        if (row) row.classList.toggle('on', !!e.target.checked);
        updatePsSmsLabel();
      });
    }
    updatePsSmsLabel();
  }

  /* 체크한 반장님 수만큼 버튼 문구를 바로 바꾼다 — '문자 보내기 (N명)'. */
  function updatePsSmsLabel(){
    var btn = document.getElementById('psSmsBtn');
    if (!btn) return;
    var n = psCheckedPhones().length;
    btn.textContent = '문자 보내기 (' + n + '명)';
    btn.disabled = n === 0;
  }

  function openPartnerShare(){
    var site = currentSite();
    if (!site){ toast('먼저 현장을 선택해 주세요'); return; }
    return (async function(){
      var key = await ensurePartnerKey(site);
      if (!key) return;
      var workers = partnerWorkers(site);
      if (!workers.length){
        /* 번호가 있는 담당이 없으면 예전처럼 링크만 복사하고 안내한다. */
        var text0 = partnerShareText(site, key);
        var ok0 = await copyText(text0);
        toast(ok0
          ? '연락처가 등록된 시공담당이 없어 링크만 복사했어요 · 카톡에 붙여넣어 보내세요'
          : '연락처가 등록된 시공담당이 없어요. 공정수정에서 연락처를 먼저 넣어 주세요', null, 5400);
        if (!ok0) openShareSheet(text0, '시공자에게 보낼 안내');
        return;
      }
      state.psSiteId = site.id;
      state.psText = partnerShareText(site, key);
      state.psWorkers = workers;
      state.psChecked = workers.map(function(w){ return w.phone; });
      var ov = document.getElementById('psOverlay');
      var body = document.getElementById('psBody');
      if (body) body.innerHTML = '';
      if (ov){ ov.hidden = false; document.body.classList.add('modal-open'); }
      renderPartnerShare();
    })();
  }

  function closePartnerShare(){
    var ov = document.getElementById('psOverlay');
    if (!ov || ov.hidden) return;
    ov.hidden = true;
    if (isModalClosed()) document.body.classList.remove('modal-open');
  }

  function smsHref(phones, text){
    return 'sms:' + phones.join(',') + '?body=' + encodeURIComponent(text || '');
  }

  /* 문자 앱 열기 — 숨은 링크를 눌러 폰의 문자 앱으로 넘긴다(안드로이드 단체 문자). */
  function openSms(phones, text){
    var href = smsHref(phones, text);
    var a = document.getElementById('smsLink');
    if (a){
      a.setAttribute('href', href);
      a.click();
    } else {
      try { location.href = href; } catch(e){}
    }
    return href;
  }

  function sendPartnerSms(phones){
    var list = [];
    var seen = {};
    for (var i = 0; i < (phones || []).length; i++){
      var d = String(phones[i] || '').replace(/[^0-9]/g, '');
      if (d.length < 9 || seen[d]) continue;
      seen[d] = 1;
      list.push(d);
    }
    if (!list.length){ toast('문자 보낼 반장님을 체크해 주세요'); return; }
    if (!state.psText){ toast('보낼 문구가 없어요. 창을 닫고 다시 시도해 주세요'); return; }
    openSms(list, state.psText);
    toast(list.length + '명에게 문자를 준비했어요 · 문자 앱에서 보내기를 눌러 주세요', null, 4600);
  }

  /* 카톡 공유 — Web Share 시트만 연다(복사는 링크 복사 버튼이 따로 한다). */
  async function sharePartnerKakao(){
    var text = state.psText || '';
    if (!text){ toast('보낼 문구가 없어요. 창을 닫고 다시 시도해 주세요'); return; }
    if (!navigator.share){
      toast('이 브라우저에서는 공유 창을 쓸 수 없어요 · 링크 복사를 눌러 주세요', null, 4600);
      return;
    }
    try {
      await navigator.share({ title: BRAND.app + ' · 시공자용', text: text });
    } catch(err){
      if (err && err.name === 'AbortError') return;
      toast('공유 창을 열지 못했어요 · 링크 복사를 눌러 주세요', null, 4600);
    }
  }

  /* 링크 복사 — 시공자 링크 + 안내 문구를 클립보드로. */
  async function copyPartnerShareText(){
    var text = state.psText || '';
    if (!text){ toast('보낼 문구가 없어요. 창을 닫고 다시 시도해 주세요'); return; }
    var ok = await copyText(text);
    if (ok) toast('링크와 안내 문구를 복사했어요 · 카톡에 붙여넣어 보내세요', null, 4600);
    else openShareSheet(text, '시공자에게 보낼 안내');
  }

  async function copyPartnerLink(){
    var site = currentSite();
    if (!site){ toast('먼저 현장을 선택해 주세요'); return; }
    var key = await ensurePartnerKey(site);
    if (!key) return;
    var text = partnerShareText(site, key);
    var ok = await copyText(text);
    if (ok){
      toast('시공자용 링크를 복사했어요 · 카톡에 붙여넣어 보내세요', { label: '미리보기', fn: function(){ openShareSheet(text, '시공자에게 보낼 안내'); } });
    } else {
      openShareSheet(text, '시공자에게 보낼 안내');
    }
  }

  /* v37 — 공유 링크 재발급. 링크가 외부에 돌았을 때 옛 링크를 그 즉시 끊고 새 링크를 준다. */
  async function rotateShareLink(kind, siteId){
    if (!state.canEdit) return;
    var site = siteById(siteId) || currentSite();
    if (!site){ toast('먼저 현장을 선택해 주세요'); return; }
    var isPartner = kind === 'partner';
    var ask = isPartner
      ? '시공자 링크를 새로 발급합니다.\n지금까지 보낸 옛 시공자 링크는 바로 열리지 않습니다.\n재발급할까요?'
      : '고객 링크를 새로 발급합니다.\n지금까지 보낸 옛 고객 링크는 바로 열리지 않습니다.\n재발급할까요?';
    hhConfirm(ask, async function(){
      try {
      var res = await apiPost({ action: isPartner ? 'rotate-partner-key' : 'rotate-client-key', siteId: site.id });
      closeModal();
      var text, title, label;
      if (isPartner){
      site.partnerKey = res.partnerKey || '';
      text = partnerShareText(site, site.partnerKey);
      title = '시공자에게 보낼 안내';
      label = '시공자 링크를 새로 발급해 복사했어요 · 새 링크를 보내 주세요';
      } else {
      site.clientKey = res.clientKey || '';
      text = shareText(site);
      title = '고객에게 보낼 안내';
      label = '고객 링크를 새로 발급해 복사했어요 · 새 링크를 보내 주세요';
      }
      render();
      var ok = await copyText(text);
      if (ok) toast(label, { label: '미리보기', fn: function(){ openShareSheet(text, title); } });
      else openShareSheet(text, title);
      } catch(err){
      toast(err.message || '링크를 재발급하지 못했어요', 'err');
      }
    });
  }

  /* v37 — 모든 기기 로그아웃(서버의 토큰 세대를 올려 이전 토큰을 전부 무효로). */
  async function revokeAllDevices(){
    if (!state.canEdit) return;
    hhConfirm('다른 기기의 관리자 로그인을 모두 끊습니다.\n폰을 잃어버렸을 때 쓰세요. 이 기기는 그대로 남습니다.\n계속할까요?', async function(){
      try {
      var res = await apiPost({ action: 'revoke-tokens' });
      if (res && res.token){ state.token = res.token; writeToken(res.token); }
      closeSettings();
      toast('다른 기기는 모두 로그아웃됐어요 · 이 기기만 남았습니다');
      } catch(err){
      toast(err.message || '다른 기기를 로그아웃하지 못했어요', 'err');
      }
    });
  }

  /* 관리자 화면 서브뷰 — 상단 탭 버튼 하나만 보고 그 섹션만 연다 */
  var ADMIN_SUBTABS = ['tasks', 'as', 'changes', 'payment', 'contract'];
  function normSubTab(v){ return ADMIN_SUBTABS.indexOf(v) >= 0 ? v : 'tasks'; }

  /* v37.7 — 상단 5탭을 그리던 adminViewTabsHTML 은 없앴다.
     같은 목록(MENU_SUB)을 우측 하단 `메뉴` 플로팅 메뉴가 그린다. */

  /* ================= 전체일정 (관리자 전용 통합 캘린더) =================
     모든 현장의 공정을 한 달 단위로 모아 본다. 고객(?c=)·시공자(/partner) 화면에서는
     탭 자체가 열리지 않으므로 여기서도 관리자일 때만 그린다. */
  var CAL_COLORS = 6;
  var CAL_WD = ['일', '월', '화', '수', '목', '금', '토'];

  var CAL_TASK_PALETTE = [
    '#C95B50', '#37342F', '#D18B28', '#4E8C7C', '#3E3A35', '#252422',
    '#838891', '#252422', '#6B8E4E', '#3B3832', '#252422', '#3B3732',
    '#3B8A90', '#52876A'
  ];
  var CAL_TASK_RULES = [
    [/철거|해체|폐기/, '#C95B50'],
    [/설비|배관|방수|미장|조적/, '#37342F'],
    [/전기|조명|통신|배선/, '#D18B28'],
    [/샷시|창호|터닝|유리|중문/, '#4E8C7C'],
    [/에어컨|공조|환기|냉난방/, '#3E3A35'],
    [/목공|목수|가설|석고|단열/, '#252422'],
    [/타일|석재|대리석|줄눈/, '#838891'],
    [/필름|시트|랩핑/, '#252422'],
    [/도장|페인트|탄성/, '#6B8E4E'],
    [/도배|벽지/, '#3B3832'],
    [/마루|바닥|장판|데코타일/, '#252422'],
    [/가구|싱크|주방|붙박이|신발장/, '#3B3732'],
    [/금속|잡철|도어락|인터폰/, '#3B8A90'],
    [/청소|준공|입주|마감|검수/, '#52876A']
  ];
  function calTaskColor(task){
    var nm = String((task && task.name) || '').trim();
    for (var i = 0; i < CAL_TASK_RULES.length; i++){
      if (CAL_TASK_RULES[i][0].test(nm)) return CAL_TASK_RULES[i][1];
    }
    var h = 0;
    for (var j = 0; j < nm.length; j++) h = (h * 31 + nm.charCodeAt(j)) >>> 0;
    return CAL_TASK_PALETTE[h % CAL_TASK_PALETTE.length];
  }
  function calTaskStyle(task){
    return '--sc:' + calTaskColor(task);
  }
  function calColorClass(site){
    var i = state.sites.indexOf(site);
    return 'sc' + ((i < 0 ? 0 : i) % CAL_COLORS);
  }

  function calWorker(t){
    var name = String(t.workerName || '').trim() || String(t.assignee || '').trim();
    var title = String(t.workerTitle || '').trim();
    return {
      name: [name, title].filter(Boolean).join(' '),
      phone: String(t.workerPhone || '').trim()
    };
  }

  /* 현장 필터(전체/진행 중/완료) + 특정 현장 선택을 함께 적용한 현장 목록. */
  function calSites(){
    var list = visibleSites();
    if (state.calSite && state.calSite !== 'all'){
      list = list.filter(function(s){ return s.id === state.calSite; });
    }
    return list;
  }

  /* 그 날짜에 걸쳐 있는 모든 현장 공정 — 현장 순서, 공정 순서 그대로. */
  function calRows(dateStr){
    var sites = calSites(), out = [];
    for (var i = 0; i < sites.length; i++){
      var s = sites[i], list = loadTasks(s.id);
      for (var j = 0; j < list.length; j++){
        var t = list[j] || {};
        var a = t.start || t.end, b = t.end || t.start;
        if (!a || !b) continue;
        if (a <= dateStr && dateStr <= b) out.push({ site: s, task: t, stt: taskStatus(t) });
      }
    }
    return out;
  }
