/* 오하우 현장공정표 — 설정·상태·마감재 데이터 (config · state · catalog · proposal)
   (public/index.html 한 파일에서 분리 · 원래 실행 순서 그대로)
   index.html > app-core > app-render > app-photos > app-settle > app-actions > app-events 순서로 실행된다. */
'use strict';

  /* ================= config ================= */
  var API = '/api/schedule';
  var TOKEN_KEY = 'hhauz:edit-token';
  /* v40.30 — 이 기기를 관리자 화면으로 기억한다. /admin 에서 로그인한 기기는 주소가 /
     로 바뀌거나 홈 화면 앱으로 다시 열려도 관리자 화면으로 열린다(로그인 유지). */
  var ADMIN_MODE_KEY = 'hhauz:admin-mode';
  var WORKER_HIDDEN_KEY = 'hhauz:worker-hidden';
  var VENDOR_CACHE_KEY = 'hhauz:worker-vendors';
  var SITE_TOKENS_KEY = 'hhauz:site-tokens';
  var SYNC_KEY = 'hhauz:sync';
  var SITE_PINS_KEY = 'hhauz:site-pins';
  var SS_SITE = 'ui:currentSite';
  var SS_FILTER = 'ui:filter';
  var AUTO_REFRESH_MS = 20000;
  var FULL_REFRESH_MS = 3 * 60 * 1000; /* v39.89 — 가벼운 확인만 하다가도 이 간격마다 한 번은 전체를 받는다 */

  /* v38.15 — 첫 화면을 그린 뒤로 미뤄 두는 일(담당·거래처 같은 보조 목록).
     로딩 직후에 서버를 여러 번 두드리지 않아 첫 화면이 빨리 뜬다. */
  function afterPaint(fn, delay){
    var run = function(){
      setTimeout(function(){
        try { fn(); } catch(e){}
      }, 120);
    };
    if (typeof requestIdleCallback === 'function') requestIdleCallback(run, { timeout: delay || 1200 });
    else setTimeout(run, delay || 600);
  }

  var STANDARD = [
    ['철거', 2], ['설비·방수', 3], ['창호', 1], ['목공', 5], ['전기·조명', 2],
    ['타일', 4], ['필름', 1], ['도배·도장', 3], ['마루', 1], ['가구·중문', 2], ['입주청소', 1]
  ];

  var PAY_KEYS = ['preDeposit', 'deposit', 'interim', 'balance'];
  var PAY_LABEL = { preDeposit: '가계약금', deposit: '착수금', interim: '중도금', balance: '잔금' };
  var MAX_EXTRA_INTERIMS = 10;
  /* 지출 요약의 목표 마진 — 매출의 20%를 남기고, 지출은 80% 안에서 쓴다. */
  var TARGET_MARGIN = 0.2;
  var TARGET_SPEND_RATIO = 0.8;
  var MAX_CONTRACTS = 10;
  var MAX_CONTRACT_BYTES = 4 * 1024 * 1024;
  var MAX_WORK_ORDERS = 20;
  var MAX_WORK_ORDER_BYTES = 4 * 1024 * 1024;
  var MAX_TAGS = 30;
  var TAG_PRESETS = ['확인 완료', '수정 요청', '재시공 문의', '색감/마감 좋음', '자재 확인', '일정 조정'];
  /* 고객 수정 요청 처리 상태 — 접수 / 확인 / 작업 중 / 완료 */
  var TAG_STATUS = [
    { key: 'received', label: '접수' },
    { key: 'checking', label: '확인' },
    { key: 'working', label: '작업 중' },
    { key: 'done', label: '완료' }
  ];
  function tagStatusLabel(k){
    for (var i = 0; i < TAG_STATUS.length; i++) if (TAG_STATUS[i].key === k) return TAG_STATUS[i].label;
    return '접수';
  }
  /* 손익정산 증빙구분 — 서버(api/schedule.js PROOF_TYPES)와 같은 순서·키 */
  var PROOF_ORDER = ['tax', 'withholding', 'simple', 'card'];
  var PROOF_LABEL = { tax: '세금계산서', withholding: '원천징수 3.3%', simple: '간이영수증·현금', card: '카드·기타' };
  /* v39.69 — 세금계산서 수취 확인 상태(증빙구분이 세금계산서인 지출만) */
  var TAX_STATUS_LABEL = { received: '수취 확인', pending: '미수취' };
  function taxStatusLabel(k){ return TAX_STATUS_LABEL[k] || '미수취'; }
  var MAX_EXPENSES = 300;

  var state = {
    sites: [], tasks: {},
    currentId: null, filter: 'all',
    editingTask: null, confirmDeleteTask: null, confirmDeleteSite: false,
    focusEditor: false, pendingRefresh: false, pendingServerState: null,
    loaded: false, failed: false, failMessage: '',
    token: null, canEdit: false, pinIsDefault: false, pinConfigured: true,
    saving: 0, updatedAt: null,
    /* v38.12 — 서버가 지금 몇 번째 리비전인지. 이보다 옛 응답은 화면에 반영하지 않는다
       (저장 직후 도착한 옛 조회 응답이 방금 지운 사진·공정을 되살리는 일을 막는다). */
    rev: 0,
    /* v39.89 — 마지막으로 전체를 받은 시각. 가벼운 확인만 하다가도 이로부터 3분이 지나면 한 번은 전체를 받는다. */
    fullAt: 0,
    /* v38.12 — 사진은 올라갔는데 공정에 붙이는 저장이 실패한 경우(연결 대기)·실패한 파일(다시 올리기). */
    photoPending: null, photoRetry: null,
    loginOpen: false, loginError: '', loginBusy: false, addrTarget: null, pcView: null,
    wantLogin: false, photoTaskId: null, photoBusy: false,
    payEditing: false, paySaving: false, payQueued: false, cf: null, cfRecent: null, aiKey: null, workerHidden: null, vendors: null, psSiteId: null, psText: '', psWorkers: null, psChecked: null, taskCols: null,
    tab: 'home', subTab: 'tasks', finEdit: null, expFocus: false, confirmDelExpense: null,
    finProof: null, expFiles: [], expReceipts: [],
    /* v39.76 — 하단 바 `지출관리` 팝업 · 헤더 종 아이콘의 알림 팝업
       v39.77 — 지출관리 앞에 먼저 뜨는 `현장 선택` 팝업 */
    expSheetOpen: false, expPickOpen: false, pushSheetOpen: false,
    contractBusy: false, confirmDeleteDoc: null, docUrls: null,
    lightbox: null, woTaskId: null, woBusy: false, tagBusy: false, lbSwipe: null, lbSwipeAt: 0,
    zipBusy: false, zipResult: null, zipFromDelete: false,
    changeEdit: null, confirmDelChange: null,
    orderBusy: false, orderDirty: false, orderManual: false, siteFilter: 'all',
    quickDel: null, partnerTask: null, photoTask: null, taskDrag: null, suppressTaskClick: false, pdfBusy: false,
    partnerAsBusy: null,
    calMonth: null, calSel: null, calView: 'month', calSite: 'all',
    optOpen: false, menuOpen: false, allOpen: false, allMode: '', pv: null, mailKind: 'schedule',
    edCalMonth: null, edCalFor: null,
    inlineField: null, inlineDraft: null,
    sign: null,
    asForm: false, asFiles: [], asBusy: false, asDoneTarget: null, asDoneBusy: false, confirmDelAs: null, asNotifyId: null, partnerAsTrade: '',
    asEdit: null, asEditDraft: {}, asEditPhotos: [], asMore: null,
    storage: null,
    asDraft: {}, asFocus: null,
    draw: null, siOpen: false, clientTab: 'tasks',
    contacts: null, contactLoaded: false, contactEdit: null, contactFilter: 'all',
    /* v39.81 — 거래처 · 담당자: 위 탭(거래처/연락처/즐겨찾기) · 검색 · 정렬 · 분류 칩 */
    contactTab: 'vendors', contactQuery: '', contactSort: 'recent', contactKind: 'all',
    contactFiltersOpen: true, cxSortOpen: false,
    contactConfirmDel: null, contactBusy: false, taskMenuId: null, taskMenuDel: null,
    matSort: 'pop', libSort: 'pop', libSub: '', matSeries: '', libBrand: '', libSeries: '', slotMenu: null, spaceMenu: null, finMenuBusy: false,
    ci: { open: false, id: '', showHist: false }, commonScope: null,
    /* v38.17 — 마감재 플랫폼 2.1: 홈 탭(전체·최근 본·즐겨찾기·인기) · 즐겨찾기 · 비교 · 상세 · 관리자 품질/검수 */
    matHome: 'all', libHome: 'all', matFav: null, matRecent: null, matCompare: [], matDetail: null,
    matOverrides: null, matOvrLoading: false, libAdmin: false, libFilter: '', libDupKey: '',
    libBoard: false, libEditBase: null, matDetailSlot: '', matBusy: false,
    /* v38.19 — 마감재 항목 카탈로그(관리자 수정분) · 그룹 접기 · 항목 관리 창 · 관련 분류 범위 */
    finOver: null, finOverLoaded: false, finOverLoading: null, finClosed: {}, finFocus: '',
    /* v39.74 — 공간 상세 2단: 지금 고른 세부 카테고리 · 카테고리 정리 모드 · 스펙 수정 중인 항목 */
    finCat: '', fxCatEdit: false, fxSpec: '',
    /* v40.19 — 자재 선택(3단) 화면에서 고른 공간 · 자재 목록의 자재별 보기 */
    finPick: '', finByMat: false,
    /* v40.19 — 공정표 한 화면의 기간표: 주간표(기본) · 월간표 */
    ptxMode: 'week',
    finTodoOnly: false, finEmptyOnly: false,
    finAdmin: false, faKind: '', faCat: null, faAdd: null, faBusy: false,
    matScope: 'link', matLink: null, finMulti: null,
    /* v40 — 자재 워크스페이스: 펼친 분류 · 선택한 제품 · 사진 재시도 · 목록 계산 메모 · 인라인 입력 */
    m4open: '', m4brandAll: false, matSel: '', matImgNonce: 0, matRowsMemo: null,
    matIdIndex: null, matIdIndexVer: -1,
    matFilterOpen: false, faFilter: '', ask: null,
    finFlashKey: '', finFlashAt: 0, finFlashTimer: null,
    /* v39.69 — 회사 입금 계좌(설정) · AS 보수비 저장 중 */
    companyBank: null, bankBusy: false, asCostBusy: false,
    /* v39.85 — 팀 캘린더 · 사내 신청서(연차 · 병가 · 경조사) */
    teamEvents: [], teamMembers: [], teamLabels: [], teamRequests: [],
    /* v40.46 — 견적서(계약 · 정산). 현장·계약·손익과 섞이지 않는 독립 장부. */
    estimates: [],
    /* v40.72 — 고객 제안서 새 화면: 지금 고른 공간 · 인식된 자재 더 보기
       v40.75 — 이미지 렌더링 설정: 열려 있는 공간 · 사진을 기다리는 공간 · 적던 지시(pprDraft) */
    ppSpace: '', ppMatMore: false, pprSpace: '', pprAfterPhoto: '', pprDraft: null,
    teamMonth: null, teamSel: null, teamView: 'month', teamMemberFilter: 'all', teamLabelFilter: 'all',
    teamSheet: null, teamBusy: false, teamReqKind: '', teamReqStatusFilter: 'all', teamShowSites: false, teamReqDelAsk: ''
  };
  var refreshTimer = null;
  var autoTimer = null;

  /* v38.13 — 스크롤하는 손가락이 버튼을 눌러 버리는 일 막기.
     손가락이 닿은 뒤 28px 넘게 움직였고 그 뒤 200ms 안이면 `누름`으로 치지 않는다. */
  var tapGuard = { x: 0, y: 0, moved: false, at: 0 };
  function tapGuardStart(e){
    var pt = e.touches && e.touches[0];
    if (!pt) return;
    tapGuard.x = pt.clientX;
    tapGuard.y = pt.clientY;
    tapGuard.moved = false;
    tapGuard.at = 0;
  }
  function tapGuardMove(e){
    var pt = e.touches && e.touches[0];
    if (!pt) return;
    if (Math.abs(pt.clientY - tapGuard.y) > 28 || Math.abs(pt.clientX - tapGuard.x) > 28){
      tapGuard.moved = true;
      tapGuard.at = Date.now();
    }
  }
  function tapGuardBlocked(){
    return tapGuard.moved && (Date.now() - tapGuard.at) < 200;
  }

  /* ================= 작성 중 보호 (v35) =================
     관리자 화면에서 무언가를 쓰고 있는 동안에는 폴링·창 복귀·포커스·다른 곳의 저장 때문에
     화면을 다시 그려도 입력값 · 커서 · 폼 열림 상태가 그대로 남는다.
     (v34까지는 asDraft · inlineField · 정산 · 지출만 따로따로 막아서, 하자 접수 · 추가공사 ·
      공통정보 · 공정수정 · 총 계약금액 같은 폼은 20초 폴링 한 번에 입력값이 날아갔다.) */
  var NON_TYPING_INPUT_TYPES = ['button', 'submit', 'reset', 'checkbox', 'radio', 'file', 'image', 'color', 'range', 'hidden'];
  function isTypingElement(el){
    if (!el || !el.tagName) return false;
    var tag = String(el.tagName).toUpperCase();
    if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
    if (tag === 'INPUT') return NON_TYPING_INPUT_TYPES.indexOf(String(el.type || 'text').toLowerCase()) < 0;
    return el.isContentEditable === true;
  }

  /* 폼 하나를 가리키는 이름 — 화면이 다시 그려져도 같은 폼인지 알아볼 수 있게. */
  function formSignature(form){
    if (!form || !form.getAttribute) return '';
    return [form.getAttribute('data-form') || '', form.getAttribute('data-id') || '',
      form.getAttribute('data-field') || '', form.getAttribute('data-site-id') || '',
      form.getAttribute('data-key') || ''].join('~');
  }
  function listViewForms(scope){
    if (!scope || !scope.querySelectorAll) return [];
    var forms = scope.querySelectorAll('form[data-form]');
    var count = {}, out = [];
    for (var i = 0; i < forms.length; i++){
      var sig = formSignature(forms[i]);
      count[sig] = (count[sig] || 0) + 1;
      out.push({ form: forms[i], key: sig + '#' + count[sig] });
    }
    return out;
  }
  function listFormFields(form){
    if (!form || !form.querySelectorAll) return [];
    var els = form.querySelectorAll('input[name], textarea[name], select[name]');
    var count = {}, out = [];
    for (var i = 0; i < els.length; i++){
      var el = els[i];
      if (String(el.type || '').toLowerCase() === 'file') continue;
      count[el.name] = (count[el.name] || 0) + 1;
      out.push({ el: el, key: el.name + '#' + count[el.name] });
    }
    return out;
  }
  function controlValue(el){
    var t = String(el.type || '').toLowerCase();
    if (t === 'checkbox' || t === 'radio') return el.checked ? '1' : '';
    return String(el.value == null ? '' : el.value);
  }

  /* 화면을 서버 값으로 그린 직후의 값 = '손대지 않은 상태'의 기준값.
     기준값과 달라진 칸이 하나라도 있으면 그 폼은 작성 중(dirty)이다. */
  var viewBaseline = {};
  function captureViewBaseline(){
    viewBaseline = {};
    var view = document.getElementById('view');
    if (!view) return;
    var forms = listViewForms(view);
    for (var i = 0; i < forms.length; i++){
      var fields = listFormFields(forms[i].form);
      for (var j = 0; j < fields.length; j++){
        viewBaseline[forms[i].key + '|' + fields[j].key] = controlValue(fields[j].el);
      }
    }
  }
  function viewDirty(){
    var view = document.getElementById('view');
    if (!view) return false;
    var forms = listViewForms(view);
    for (var i = 0; i < forms.length; i++){
      var fields = listFormFields(forms[i].form);
      for (var j = 0; j < fields.length; j++){
        var k = forms[i].key + '|' + fields[j].key;
        if (!has(viewBaseline, k)) continue;
        if (controlValue(fields[j].el) !== viewBaseline[k]) return true;
      }
    }
    return false;
  }

  /* 지금 열려 있는 편집 폼·패널 이름 — 없으면 빈 문자열. */
  function openEditorName(){
    if (state.editingTask) return '공정수정';                    /* 공정수정 · 아래에 공정 추가 */
    if (state.inlineField) return '공통정보 수정';                /* 주소 · 동호수 · 비번 · 담당자 */
    if (state.asForm) return '하자 접수 작성';
    if (state.asEdit) return '하자 접수 수정';
    if (state.changeEdit) return '추가공사 등록·수정';
    if (state.finEdit) return '지출 추가·수정';
    if (state.payEditing) return '정산 입력';
    if (state.loginOpen) return '로그인';
    if (!isModalClosed()) return '열린 창';
    return '';
  }
  /* 작성 중인가? — ① 입력 중인 칸 ② 열린 편집 폼/창 ③ 폼에 남은 미저장 값 */
  function isUserEditing(){
    if (state.saving > 0) return true;
    if (isTypingElement(document.activeElement)) return true;
    if (openEditorName()) return true;
    if (viewDirty()) return true;
    return false;
  }

  /* 다시 그리기 직전에 입력 중인 폼의 값과 커서를 기억한다. */
  function captureEditSnapshot(){
    var view = document.getElementById('view');
    if (!view) return null;
    var active = document.activeElement;
    var forms = listViewForms(view);
    var keep = [];
    for (var i = 0; i < forms.length; i++){
      var form = forms[i].form;
      var fields = listFormFields(form);
      var focused = !!(active && form.contains(active));
      var dirty = false, vals = {};
      for (var j = 0; j < fields.length; j++){
        var el = fields[j].el;
        var v = controlValue(el);
        vals[fields[j].key] = v;
        var k = forms[i].key + '|' + fields[j].key;
        if (has(viewBaseline, k) && v !== viewBaseline[k]) dirty = true;
      }
      if (!focused && !dirty) continue;
      keep.push({ key: forms[i].key, values: vals });
    }
    return { forms: keep, focus: captureFocusMemo(forms) };
  }
  function captureFocusMemo(forms){
    var active = document.activeElement;
    if (!active || !active.closest || !active.name) return null;
    var form = active.closest('form[data-form]');
    if (!form) return null;
    var key = '';
    for (var i = 0; i < forms.length; i++) if (forms[i].form === form) key = forms[i].key;
    if (!key) return null;
    var fields = listFormFields(form), fieldKey = '';
    for (var j = 0; j < fields.length; j++) if (fields[j].el === active) fieldKey = fields[j].key;
    if (!fieldKey) return null;
    var memo = { form: key, field: fieldKey, start: null, end: null };
    try {
      if (typeof active.selectionStart === 'number'){ memo.start = active.selectionStart; memo.end = active.selectionEnd; }
    } catch(e){}
    return memo;
  }
  /* 다시 그린 화면에 같은 폼·같은 칸이 있으면 값과 커서를 되돌린다. */
  function restoreEditSnapshot(snap){
    if (!snap) return;
    var view = document.getElementById('view');
    if (!view) return;
    var forms = listViewForms(view);
    for (var i = 0; i < forms.length; i++){
      var saved = null;
      for (var s = 0; s < snap.forms.length; s++) if (snap.forms[s].key === forms[i].key) saved = snap.forms[s];
      if (!saved) continue;
      var fields = listFormFields(forms[i].form);
      for (var j = 0; j < fields.length; j++){
        if (!has(saved.values, fields[j].key)) continue;
        var el = fields[j].el, v = saved.values[fields[j].key];
        var t = String(el.type || '').toLowerCase();
        if (t === 'checkbox' || t === 'radio'){ el.checked = (v === '1'); }
        else if (String(el.value == null ? '' : el.value) !== v){ el.value = v; }
      }
    }
    var memo = snap.focus;
    if (!memo) return;
    for (var m = 0; m < forms.length; m++){
      if (forms[m].key !== memo.form) continue;
      var fs = listFormFields(forms[m].form);
      for (var n = 0; n < fs.length; n++){
        if (fs[n].key !== memo.field) continue;
        var target = fs[n].el;
        try {
          target.focus({ preventScroll: true });
          if (memo.start != null && typeof target.setSelectionRange === 'function') target.setSelectionRange(memo.start, memo.end);
        } catch(e){}
      }
    }
  }

  /* ================= 작성 중 초안 — 앱이 다시 열려도 글이 살아 있게 (v35) =================
     폰이 메모리를 회수해 페이지를 새로 열거나, 카톡·메모장에서 복사하려 갔다 돌아오는 사이
     페이지가 다시 로드되면 화면 다시 그리기 보호만으로는 글이 남지 않는다.
     그래서 관리자 편집 폼의 값과 '어떤 폼이 열려 있었는지'를 sessionStorage 에 적어 두고
     (저장·취소하면 바로 지운다) 새로 열린 화면·다른 탭에서 같은 자리로 되살린다. */
  var DRAFT_KEY = 'hhauz:edit-draft:v35';
  var DRAFT_TTL = 12 * 60 * 60 * 1000;
  var DRAFT_FORMS = ['task', 'site-field', 'as', 'as-edit', 'change', 'expense', 'contract'];
  var draftTimer = null;
  var draftBooted = false;
  var draftRestoring = false;   /* 되살리는 중에는 지금 화면을 초안으로 덮어쓰지 않는다 */
  function readDraft(){
    try {
      var raw = sessionStorage.getItem(DRAFT_KEY);
      if (!raw) return null;
      var d = JSON.parse(raw);
      if (!d || !d.forms || !d.forms.length) return null;
      if (!d.at || (Date.now() - d.at) > DRAFT_TTL) return null;
      return d;
    } catch(e){ return null; }
  }
  function clearDraft(){
    clearTimeout(draftTimer);
    draftTimer = null;
    try { sessionStorage.removeItem(DRAFT_KEY); } catch(e){}
  }
  function draftFlags(){
    if (!(state.editingTask || state.inlineField || state.asForm || state.asEdit || state.changeEdit || state.finEdit)) return null;
    return {
      siteId: state.currentId || '', tab: state.tab, subTab: state.subTab, clientTab: state.clientTab,
      editingTask: state.editingTask || null, inlineField: state.inlineField || null,
      asForm: !!state.asForm, asEdit: state.asEdit || null,
      changeEdit: state.changeEdit || null, finEdit: state.finEdit || null
    };
  }
  function saveDraftNow(){
    draftTimer = null;
    var view = document.getElementById('view');
    var flags = draftFlags();
    if (!view || !flags){ clearDraft(); return; }
    var out = [];
    var list = listViewForms(view);
    for (var i = 0; i < list.length; i++){
      var name = list[i].form.getAttribute('data-form');
      if (DRAFT_FORMS.indexOf(name) < 0) continue;
      var fields = listFormFields(list[i].form), vals = {}, touched = false;
      for (var j = 0; j < fields.length; j++){
        var v = controlValue(fields[j].el);
        vals[fields[j].key] = v;
        var k = list[i].key + '|' + fields[j].key;
        if (!has(viewBaseline, k) || viewBaseline[k] !== v) touched = true;
      }
      if (!touched) continue;                    /* 손대지 않은 폼은 담지 않는다 */
      out.push({ form: name, key: list[i].key, values: vals });
    }
    /* 지금 화면에 편집 폼이 없으면(다른 탭·전체일정) 이미 남겨 둔 초안을 지우지 않는다 —
       돌아왔을 때 살아나야 한다. 초안 정리는 render() 끝에서 '열린 편집 폼이 없을 때' 한다. */
    if (!out.length) return;
    try { sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ at: Date.now(), siteId: state.currentId, flags: flags, forms: out })); } catch(e){}
  }
  function queueDraftSave(){
    clearTimeout(draftTimer);
    draftTimer = setTimeout(saveDraftNow, 350);
  }
  function applyDraftForms(d, view){
    if (!d || !d.forms || !d.forms.length || !view) return 0;
    var filled = 0;
    var list = listViewForms(view);
    for (var i = 0; i < list.length; i++){
      var formName = list[i].form.getAttribute('data-form');
      var want = null;
      for (var s = 0; s < d.forms.length; s++){
        if (d.forms[s].form === formName && d.forms[s].key === list[i].key) want = d.forms[s];
      }
      if (!want) continue;
      var fields = listFormFields(list[i].form);
      for (var j = 0; j < fields.length; j++){
        if (!has(want.values, fields[j].key)) continue;
        var el = fields[j].el, v = want.values[fields[j].key];
        var t = String(el.type || '').toLowerCase();
        if (t === 'checkbox' || t === 'radio'){ el.checked = (v === '1'); }
        else if (String(el.value == null ? '' : el.value) !== v){ el.value = v; }
        filled++;
      }
    }
    return filled;
  }

  /* 페이지가 새로 열렸을 때 — 열려 있던 편집 폼과 입력값을 같은 자리로 되살린다. */
  function restoreDraftOnLoad(){
    var d = readDraft();
    if (!d || !d.flags) return;
    var f = d.flags;
    if (!state.canEdit && !f.asForm && !f.asEdit){ clearDraft(); return; }
    if (f.siteId && f.siteId !== state.currentId){ clearDraft(); return; }
    var site = currentSite();
    var changed = false;
    if (state.canEdit && (f.tab === 'finance' || f.tab === 'agenda' || f.tab === 'schedule' || f.tab === 'home' || f.tab === 'company' || f.tab === 'contacts' || f.tab === 'unpaid' || f.tab === 'materials' || f.tab === 'finish' || f.tab === 'proposal' || f.tab === 'estimate' || f.tab === 'samdo') && f.tab !== state.tab){ state.tab = f.tab; changed = true; }
    if (state.canEdit && f.subTab && f.subTab !== state.subTab){ state.subTab = f.subTab; changed = true; }
    if (!state.canEdit && f.clientTab && f.clientTab !== state.clientTab){ state.clientTab = f.clientTab; changed = true; }
    /* 되살릴 대상이 아직 있는지 확인한다 — 사라진 항목을 가리키면 폼이 영영 열린 채로 남는다. */
    if (state.canEdit && f.editingTask && loadTasks(state.currentId).some(function(t){ return t.id === f.editingTask; })){
      state.editingTask = f.editingTask; changed = true;
    }
    if (state.canEdit && f.inlineField && ['address', 'lobbyPin', 'doorPin', 'viewPin', 'manager'].indexOf(f.inlineField) >= 0){
      state.inlineField = f.inlineField; changed = true;
    }
    if (f.asForm){ state.asForm = true; changed = true; }
    if (f.asEdit && site && asOf(site).some(function(a){ return a.id === f.asEdit; })){ state.asEdit = f.asEdit; changed = true; }
    if (state.canEdit && f.changeEdit){
      if (f.changeEdit === 'new' || (site && changesOf(site).some(function(c){ return c.id === f.changeEdit; }))){
        state.changeEdit = f.changeEdit; changed = true;
      }
    }
    if (state.canEdit && f.finEdit){
      if (f.finEdit === 'new'){ state.finEdit = 'new'; changed = true; }
      else if (site){
        var fin = financeOf(site);
        if ((fin.expenses || []).some(function(e){ return e.id === f.finEdit; })){ state.finEdit = f.finEdit; changed = true; }
      }
    }
    if (!changed) return;
    draftRestoring = true;
    render();          /* paintView 가 readDraft() 의 값으로 칸을 채운다 */
    draftRestoring = false;
    toast('작성 중이던 내용을 그대로 살려 뒀어요', { label: '지우기', fn: function(){
      clearDraft();
      state.editingTask = null; state.inlineField = null;
      state.changeEdit = null; state.finEdit = null;
      state.asForm = false; state.asEdit = null;
      render();
    } }, 7000);
  }

  /* 화면(#view)을 새로 그리는 유일한 통로 — 그리기 전에 작성 중인 값을 잡아 두고,
     그린 뒤에 서버 값 기준선을 새로 잡은 다음 입력값·커서·초안을 되돌린다. */
  function paintView(view, html){
    if (!view) return;
    /* 화면을 갈아 끼우기 직전에 지금까지 쓴 값을 초안에 내려 둔다 —
       탭을 바꾸거나 앱이 다시 열려도 방금 쓴 글까지 살아나게. */
    if (draftFlags() && !draftRestoring) saveDraftNow();
    var snap = isUserEditing() ? captureEditSnapshot() : null;
    /* v38.6 — 홈에서 연 화면에는 어디서든 같은 창 머리(손잡이 · X)를 붙인다. */
    view.innerHTML = (winBarOn() ? winBarHTML() : '') + html;
    /* v39.81 — 거래처 화면을 띄우지 않았으면 `거래처 등록` 버튼도 감순다. */
    if (typeof window.cxFabSync === 'function') window.cxFabSync();
    captureViewBaseline();
    var d = readDraft();
    if (d) applyDraftForms(d, view);
    if (snap) restoreEditSnapshot(snap);
  }

  /* ================= v38.7 — 자재 라이브러리 · 마감재 리스트 · 고객 제안서 =================
     세 화면이 한 몸으로 움직인다.
       · 자재 라이브러리 — 기본 카탈로그(정적 JSON) + 직접 추가분(Redis). 검색·10분류 필터.
       · 마감재 리스트 — 공간별 슬롯(벽지·마루·타일·필름 …)을 눌러 자재를 고르면 확정/미정으로 관리.
       · 고객 제안서 — 같은 슬롯에서 A4 가로 13장(표지 + 공간 7 + 자재/줄눈/제품/가전/체크)을 자동으로 그린다.
     슬롯 하나를 고르면 두 문서에 동시에 반영된다(같은 site.proposal 을 읽는다).
     저장은 현장 데이터(site.proposal) 한 곳 — 현장·공정·정산 데이터는 건드리지 않는다. */

  /* v40.23 — 마감재 DB 3.3 (6,963종 · 분류 전면 재정리: 주방·타일·하드웨어·가구도어 분리, 일반 전자기기 신설).
     /data 는 1년 immutable 캐시라 판 번호로 무효화한다(40.21-6963b → 40.23-6832a → 40.25-6741a → 40.26-9302a
     → 40.27-9302a: 티앤피세라믹 458종 이미지를 라이브 CSP에 막히는 http:// 원본 대신 /data/tnp-tile 로 바꿈
     → 40.28-9645a: 영림 인테리어필름 343종 병합(9,302 → 9,645종)
     → 40.49-14872: 몰딩에서 재현하늘창 212종 제거(15,084 → 14,872종)
     → 40.50-14869: 창호에서 재현하늘창 제외 3종(KCC·LX·영림) 제거(14,872 → 14,869종)
     → 40.51-14869: 점검 정리본 반영 — 카탈로그는 14,869종 그대로, 판 번호만 올림.
     → 40.58-14836: 예림 `렉스판` 8종을 몰딩 → 욕실 천장재로 옮기고 · 동아글라스 33종 삭제(14,869 → 14,836).
     → 40.59-14836: 카탈로그는 그대로, 배포 직후 폰 캐시를 갈아 끼우려고 판 번호만 올림. */
  var MAT_JSON_URL = '/data/materials-catalog.json?v=40.63-14836';
  var MAT_PAGE = 48;
  var MAT_CACHE_KEY = 'hhauz:materials-custom-cache';
  /* v38.11 — 대분류 순서는 인테리어 공정·마감 실무 순서. 자재 고르기·자재 라이브러리·폼 셀렉트가
     모두 이 배열 하나를 쓴다(칩 순서가 화면마다 달라지지 않게). */
  /* v40.26 — 현장에서 고르는 순서: 벽지 → 바닥재 → 타일 → 필름 → 도어·몰딩·걸레받이·손잡이 → 창호 → 욕실
     → 주방 상판 → 싱크 → 후드 → 빌트인 조리기기 → 스위치·콘센트 → 조명 → 빌트인 가전 → 일반 전자기기 → 줄눈.
     타일은 바닥·벽·모자이크·수입을 `tile` 한 칸으로 합쳤고, 몰딩과 걸레받이는 `molding` · `baseboard`
     두 리스트로 나눴다(대표 지시 v40.26). */
  var MAT_CATS = [
    ['wallpaper', '벽지·도배'],
    ['flooring', '바닥재·마루'],
    ['tile', '타일'],
    ['film', '인테리어필름'],
    ['furniture_door', '가구'],
    ['furniture_film', '가구 필름'],
    ['door', '문짝·도어'],
    ['molding', '몰딩'],
    ['deco_molding', '데코몰딩'],
    ['baseboard', '걸레받이'],
    ['glass_mirror', '유리·거울'],
    ['handle', '방문하드웨어'],
    /* v40.35 — 대표 지시: `하드웨어` 표기를 화면에서 모두 `도어락/인터폰`으로 바꾼다.
       내부 키(hardware)와 저장값은 그대로라 예전 현장·카탈로그가 그대로 읽힌다. */
    ['hardware', '도어락/인터폰'],
    ['window', '창호'],
    ['bath', '욕실 도기·수전'],
    ['countertop', '주방 상판'],
    ['sink', '싱크볼·수전'],
    ['hood', '후드'],
    ['kitchen_acc', '주방 액세서리'],
    ['smallappliance', '빌트인 조리기기'],
    ['switch', '스위치'],
    ['outlet', '콘센트'],
    ['lighting', '조명'],
    ['appliance', '빌트인 가전·시스템에어컨'],
    ['electronics', '일반 전자기기'],
    ['grout', '줄눈·케라폭시']
  ];
  /* v40.26 — 타일은 `tile` 하나로 합쳤다. 예전에 저장된 현장·관리자 설정·필터 값이
     `tile_porcelain` 같은 옛 키를 들고 있어도 `tile` 로 읽히게 별칭 표만 남긴다. */
  var MAT_GROUPS = {
    tile: { label: '타일', cats: ['tile'] }
  };
  var MAT_CAT_GROUP = {
    tile_porcelain: 'tile', tile_ceramic: 'tile', tile_mosaic: 'tile', tile_import: 'tile'
  };
  /* 옛 분류 키 → 지금 키. 타일 4분할은 `tile` 로, 옛 몰딩 분류는 그대로 둔다. */
  function matCatKey(key){
    var k = String(key == null ? '' : key);
    if (MAT_CAT_GROUP[k]) return MAT_CAT_GROUP[k];
    return k;
  }
  /* v40.35 — `데코몰딩` = 몰딩 중 기둥몰딩 · 장식류(디자인 몰딩).
     카탈로그 파일의 category 는 `molding` 그대로 두고, 읽을 때(normMat)만 `deco_molding` 으로 갈라 낸다.
     갈라 내는 조건(둘 중 하나면 데코몰딩):
       ① sub_type 이 `몰딩(디자인)` 또는 `데코몰딩`
       ② 제품명·시리즈에 기둥 · 장식 · 코너장식 · 루바 · 액자 · 포인트몰딩 · 기둥머리 · 알판 같은 디자인 낱말
     그래서 평판·천장·문선·계단몰딩 같은 기본 몰딩은 그대로 `몰딩` 에 남는다. */
  var DECO_MOLDING_RE = /기둥|장식|데코|루바|액자|포인트몰딩|알판|라운드|빗각/;
  function matIsDecoMolding(raw){
    if (!raw || typeof raw !== 'object') return false;
    var sub = String(raw.sub_type || raw.subType || '');
    if (sub === '몰딩(디자인)' || sub === '데코몰딩') return true;
    var nm = [raw.name, raw.series].join(' ');
    return DECO_MOLDING_RE.test(nm);
  }
  /* v40.36 — `방문하드웨어`(옛 `손잡이`)는 화면에서 일반손잡이 · 스탭도어용 · 히든도어용 셋으로 나눈다.
     카탈로그 파일은 그대로 두고(2026-12-09 기준 46종 모두 sub_type `손잡이`), 읽을 때(normMat)만
     제품명·시리즈로 갈라 낸다. 예전에 저장된 `sub: '손잡이'` 조회는 셋 모두를 뜻하도록 읽는다. */
  var HANDLE_SUBS = ['일반손잡이', '스탭도어용', '히든도어용'];
  var HANDLE_SUB_RE = [[/히든|hidden/i, '히든도어용'], [/스탭도어|스텝도어|스태프도어|staff/i, '스탭도어용']];
  function matHandleSub(m){
    if (!m || typeof m !== 'object') return '일반손잡이';
    var raw = String(m.subType || m.sub_type || '');
    if (HANDLE_SUBS.indexOf(raw) >= 0) return raw;
    var nm = [m.name, m.series, m.model, raw].join(' ');
    for (var i = 0; i < HANDLE_SUB_RE.length; i++) if (HANDLE_SUB_RE[i][0].test(nm)) return HANDLE_SUB_RE[i][1];
    return '일반손잡이';
  }
  function matGroupCats(key){ var g = MAT_GROUPS[key]; return g ? g.cats.slice() : (key && key !== 'all' ? [key] : []); }
  function matCatGroupKey(key){ return MAT_CAT_GROUP[key] || (MAT_GROUPS[key] ? key : ''); }
  /* v38.11 — 세부분류(sub_type) 표준 이름과 실무 순서. 카탈로그의 sub_type 값과 글자까지 같다.
     필터 칩·정렬은 건수순이 아니라 이 순서대로 뜬다. */
  var SUB_TYPE_ORDER = {
    wallpaper: ['실크벽지', '프리미엄 실크', '합지벽지', '방염·기능성벽지', '일반·기타 벽지'],
    /* v40.35 — 2026-12-09 수집분의 세부분류(강화마루·학교용마루)를 그대로 받는다. */
    flooring: ['강마루', '강화마루', '원목마루', '패턴마루', '리니어 비스포크 마루', '벽장재', '강화·온돌마루', '학교용마루', '장판(PVC 시트)', '데코타일'],
    tile: ['600×1200 대형 포세린', '600×600 포세린', '300×600 벽타일', '300×300 바닥타일', '자기질·도기질', '모자이크', '수입·모자이크·특수타일', '기타 타일'],
    film: ['솔리드·단색', '우드', '스톤·대리석', '메탈·패브릭', '인테리어필름(일반)'],
    furniture_door: ['가구 도어·PET/PP'],
    furniture_film: ['가구 필름'],
    door: ['문짝·도어', '문틀', '중문', '도어락'],
    /* v40.35 — 몰딩 안의 기둥몰딩·장식류는 `데코몰딩` 으로 따로 분류한다.
       (카탈로그 파일은 건드리지 않고, 읽을 때 matIsDecoMolding 으로 갈라 낸다) */
    molding: ['몰딩'],
    deco_molding: ['데코몰딩'],
    baseboard: ['걸레받이'],
    glass_mirror: ['유리·거울'],
    /* v40.36 — 대표 지시: `손잡이` 표기를 화면에서 모두 `방문하드웨어`로 바꾸고,
       세부분류를 일반손잡이 · 스탭도어용 · 히든도어용 셋으로 세운다. */
    handle: ['일반손잡이', '스탭도어용', '히든도어용'],
    /* v40.35 — 도어락/인터폰 수집분(2026-12-09)의 인터폰·월패드를 세부분류로 세운다.
       예전에는 목록에 없어 `기타 철물` 로 떨어졌다. */
    hardware: ['경첩', '서랍레일·서랍장치', '도어부속', '도어락', '인터폰', '월패드', '기타 철물'],
    window: ['창호'],
    /* v40.35 — 2026-12-09 욕실 8브랜드 수집분의 세부분류(욕조·샤워기·헤드)를 그대로 받는다.
       (주방 수전 82종은 카탈로그에서 `sink` 로 옮겨 이 목록에 두지 않는다) */
    bath: ['양변기', '양변기 시트', '양변기 부속', '소변기', '비데', '세면기', '세면·샤워 수전', '샤워기·헤드', '욕조', '욕실장·거울', '욕실 액세서리', '수건걸이', '휴지걸이', '장애인·실버용',
      /* v40.58 — 대표 지시(#40151): 몰딩에 있던 예림 `렉스판` 8종을 욕실 천장재로 옮기면서
         트리에도 `욕실 천장재`(SMC 5종 + 예림 렉스판 8종)와 `이노솔` 칸이 서게 한다. */
      '욕실 천장재', '이노솔'],
    countertop: ['인조대리석', '칸스톤', '세라믹'],
    sink: ['싱크볼', '주방 수전', '싱크볼 부속'],
    hood: ['후드'],
    kitchen_acc: ['후드 필터·부속', '싱크·배수 부속', '주방 수납·정리', '기타 주방 액세서리'],
    smallappliance: ['쿡탑·인덕션', '식기세척기·오븐'],
    /* v40.35 — 르그랑 수집분의 통신·모듈 · 통합수구 · 플레이트·부속을 스위치 트리에도 둔다. */
    switch: ['단로 스위치', '3로 스위치', '지연·일괄소등', '리모컨·스마트 스위치', '통신·모듈', '통합수구', '플레이트·부속'],
    outlet: ['매입 콘센트', 'USB 충전 콘센트', '스위치 부착 콘센트', '통합수구', '방우·노출 콘센트', '빌트인·가구용', '통신·모듈', '플레이트·부속'],
    lighting: ['다운라이트(매입등)', '간접조명(T5·라인)', '직부·펜던트·벽등', '센서등·레일·기타'],
    appliance: ['시스템에어컨', '냉장고·김치냉장고', '워시타워·세탁·건조기', '스타일러·정수기·기타'],
    electronics: ['조리·주방가전', '청소·세탁', '공조·환기', '냉장·김치냉장고', '욕실가전'],
    grout: ['케라폭시·에폭시 줄눈', '시멘트계 줄눈']
  };
  /* v40.23 — 묶음(타일)을 골랐을 때 세부 분류 순서는 네 묶음을 이어 붙인다. */
  function subOrderFor(key){
    var g = MAT_GROUPS[key];
    if (!g) return SUB_TYPE_ORDER[key] || [];
    var out = [];
    g.cats.forEach(function(k){ (SUB_TYPE_ORDER[k] || []).forEach(function(s){ if (out.indexOf(s) < 0) out.push(s); }); });
    return out;
  }

  /* v40.23 — 공간별로 실제 쓰는 자재 분류. 자재 고르기를 열면 이 순서대로 위에 오고
     나머지는 `전체 자재`로 내려간다(화면에 순위 라벨은 쓰지 않는다). */
  var SPACE_CATS = {
    entry: ['furniture_door', 'furniture_film', 'molding', 'deco_molding', 'baseboard', 'wallpaper', 'film', 'lighting', 'switch', 'outlet', 'tile', 'glass_mirror', 'door', 'hardware'],
    living: ['wallpaper', 'flooring', 'molding', 'deco_molding', 'baseboard', 'door', 'lighting', 'outlet', 'switch', 'film', 'glass_mirror'],
    room: ['wallpaper', 'flooring', 'molding', 'deco_molding', 'baseboard', 'door', 'lighting', 'switch', 'outlet', 'film', 'glass_mirror'],
    kitchen: ['furniture_door', 'furniture_film', 'molding', 'deco_molding', 'baseboard', 'countertop', 'sink', 'hood', 'smallappliance', 'tile', 'lighting', 'outlet', 'switch', 'film', 'door', 'glass_mirror'],
    bath: ['tile', 'bath', 'lighting', 'switch', 'outlet', 'electronics', 'film', 'handle'],
    balcony: ['tile', 'flooring', 'window', 'lighting', 'switch', 'outlet']
  };
  function spaceCatFamily(key){
    if (key === 'master' || key === 'small' || key === 'middle') return 'room';
    if (key === 'mbath') return 'bath';
    if (key === 'mbalcony') return 'balcony';
    return key || '';
  }
  /* 그 공간에서 몇 번째로 쓰는 분류인지 — 없으면 뒤로(999). */
  function matCatSpaceRank(spaceKey, cat){
    var order = SPACE_CATS[spaceCatFamily(spaceKey)] || [];
    var i = order.indexOf(cat);
    return i < 0 ? 999 : i;
  }
  /* 제안서 공간·슬롯 구성 — 사용자가 준 13장 참고 양식의 순서를 그대로 따르되 브랜드는 오하우.
     kind: palette(자재) / product(제품·가전). layout: stack(세로 사진) / wide(가로 사진). */
  /* v39.70 — `공통` 구역은 쓰지 않는다(대표 지시). 기본 목록에서는 빼고, 예전에 저장된 현장의
     `common` 구역·슬롯 값은 지우지 않고 화면에서만 감춘다(HIDDEN_SPACES). */
  var HIDDEN_SPACES = { common: 1 };
  var PROP_SPACES = [
    /* v39.71 — 기본 9개 공간(대표 지시): 현관 → 거실욕실 → 입구방 → 중간방 → 거실 → 주방 → 안방 → 거실발코니 → 주방발코니.
       (v39.70 — 맨 앞 `공통` 구역 제거. 안방욕실·안방발코니는 기본에서 빠지고, 예전에 저장된 값은
        LEGACY_SPACES 로 그대로 살아난다) */
    { key: 'common', ko: '공통', en: 'COMMON', foot: 'COMMON FINISH SCHEDULE', layout: 'stack',
      palette: [['baseboard', '걸레받이'], ['molding', '몰딩'], ['doorframe', '문틀'], ['doorleaf', '문짝'], ['handle', '방문하드웨어']],
      products: [] },
    { key: 'entry', ko: '현관', en: 'ENTRANCE', foot: 'ENTRANCE INTERIOR PROPOSAL', layout: 'stack',
      /* v40.26 — 대표 지시: 가구 · 마감 · 도배 · 필름 · 조명 · 타일 · 유리·거울 · 문·보안 8종. */
      palette: [['shoe', '키큰신발장'], ['cabinet', '하프신발장'], ['pantry', '팬트리장'],
        ['molding', '몰딩'], ['baseboard', '걸레받이'],
        ['wall', '도배'], ['film', '벽필름'], ['filmsill', '디딤석필름'], ['filmceil', '천장필름'],
        ['light', '현관 조명'], ['tile', '바닥타일'], ['tilewall', '벽타일'], ['tilesill', '디딤석'],
        ['glass', '유리·거울']],
      /* v40.38 — 조명 종류의 `스위치` · `콘센트` 도 기본 가이드에 함께 둔다(새 현장 기본값). */
      products: [['door', '중문'], ['lock', '도어락'], ['switch', '스위치'], ['outlet', '콘센트']] },
    { key: 'lbath', ko: '거실욕실', en: 'LIVING BATHROOM', foot: 'LIVING BATHROOM INTERIOR PROPOSAL', layout: 'stack',
      palette: [['tile1', '벽타일'], ['tile2', '바닥타일'], ['pointtile', '포인트타일'], ['film', '문·문틀 필름'], ['handle', '방문하드웨어']],
      products: [['toilet', '양변기'], ['basin', '세면대'], ['basinfaucet', '세면수전'], ['slidebar', '슬라이드바'], ['shower', '샤워수전'], ['cabinet', '욕실장']] },
    { key: 'entrance', ko: '입구방', en: 'ENTRY ROOM', foot: 'ENTRY ROOM INTERIOR PROPOSAL', layout: 'wide',
      palette: [['wallpaper', '도배'], ['flooring', '마루'], ['film', '가구 필름'], ['curtainbox', '커튼박스'], ['wallpad', '조명']],
      products: [['switch', '스위치'], ['outlet', '콘센트'], ['p4', '제품 4'], ['p5', '제품 5'], ['p6', '제품 6']] },
    { key: 'middle', ko: '중간방', en: 'MIDDLE ROOM', foot: 'MIDDLE ROOM INTERIOR PROPOSAL', layout: 'wide',
      palette: [['wallpaper', '도배'], ['flooring', '마루'], ['film', '가구 필름'], ['curtainbox', '커튼박스'], ['wallpad', '조명']],
      products: [['switch', '스위치'], ['outlet', '콘센트'], ['p4', '제품 4'], ['p5', '제품 5'], ['p6', '제품 6']] },
    { key: 'living', ko: '거실', en: 'LIVING ROOM', foot: 'LIVING ROOM INTERIOR PROPOSAL', layout: 'wide',
      palette: [['wallpaper', '도배'], ['flooring', '마루'], ['film', '가구 필름']],
      /* v40.38 — 조명 종류의 `스위치` · `콘센트` 도 기본 가이드에 함께 둔다(새 현장 기본값). */
      products: [['p1', '제품 1'], ['p2', '제품 2'], ['p3', '제품 3'], ['p4', '제품 4'], ['p5', '제품 5'], ['p6', '제품 6'], ['switch', '스위치'], ['outlet', '콘센트']] },
    { key: 'kitchen', ko: '주방', en: 'KITCHEN', foot: 'KITCHEN INTERIOR PROPOSAL', layout: 'stack',
      palette: [['wallpaper', '도배'], ['flooring', '마루'], ['walltile', '주방 벽 타일'], ['ct1', '인조대리석'], ['ct2', '칸스톤'], ['ct3', '세라믹'], ['furn1', '가구 필름'], ['furn2', '가구 필름 / 마루']],
      /* v40.38 — 조명 종류의 `스위치` · `콘센트` 도 기본 가이드에 함께 둔다(새 현장 기본값). */
      products: [['sink', '싱크볼'], ['faucet', '주방수전'], ['hood', '후드'], ['p4', '제품 4'], ['p5', '제품 5'], ['p6', '제품 6'], ['switch', '스위치'], ['outlet', '콘센트']] },
    { key: 'master', ko: '안방', en: 'MASTER BEDROOM', foot: 'MASTER BEDROOM INTERIOR PROPOSAL', layout: 'wide',
      palette: [['wallpaper', '도배'], ['flooring', '마루'], ['film', '가구 필름'], ['curtainbox', '커튼박스'], ['wallpad', '조명']],
      products: [['switch', '스위치'], ['outlet', '콘센트'], ['p4', '제품 4'], ['p5', '제품 5'], ['p6', '제품 6']] },
    { key: 'lbalcony', ko: '거실발코니', en: 'LIVING BALCONY', foot: 'LIVING BALCONY PROPOSAL', layout: 'stack',
      palette: [['tile', '바닥 타일'], ['dryer', '빨래건조대'], ['wallpad', '조명']],
      /* v40.38 — 조명 종류의 `스위치` · `콘센트` 도 기본 가이드에 함께 둔다(새 현장 기본값). */
      products: [['p1', '제품 1'], ['p2', '제품 2'], ['p3', '제품 3'], ['switch', '스위치'], ['outlet', '콘센트']] },
    { key: 'kbalcony', ko: '주방발코니', en: 'KITCHEN BALCONY', foot: 'KITCHEN BALCONY PROPOSAL', layout: 'stack',
      palette: [['tile', '바닥 타일'], ['dryer', '빨래건조대'], ['wallpad', '조명']],
      /* v40.38 — 조명 종류의 `스위치` · `콘센트` 도 기본 가이드에 함께 둔다(새 현장 기본값). */
      products: [['p1', '제품 1'], ['p2', '제품 2'], ['p3', '제품 3'], ['switch', '스위치'], ['outlet', '콘센트']] }
  ];

  /* 예전 현장(small·bath·balcony)과 새로 추가하는 공간의 기본 구성. */
  var LEGACY_SPACES = {
    bath: { key: 'bath', ko: '욕실', en: 'BATHROOM', foot: 'BATHROOM INTERIOR PROPOSAL', layout: 'stack',
      palette: [['tile1', '벽타일'], ['tile2', '바닥타일'], ['pointtile', '포인트타일'], ['film', '문·문틀 필름'], ['handle', '방문하드웨어']],
      products: [['toilet', '양변기'], ['basin', '세면대'], ['basinfaucet', '세면수전'], ['slidebar', '슬라이드바'], ['shower', '샤워수전'], ['cabinet', '욕실장']] },
    /* v39.71 — 기본 9공간에서 빠진 예전 구역. 저장된 슬롯 값이 있으면 목록에 그대로 살아난다. */
    mbath: { key: 'mbath', ko: '안방욕실', en: 'MASTER BATHROOM', foot: 'MASTER BATHROOM INTERIOR PROPOSAL', layout: 'stack',
      palette: [['tile1', '벽타일'], ['tile2', '바닥타일'], ['pointtile', '포인트타일'], ['film', '문·문틀 필름'], ['handle', '방문하드웨어']],
      products: [['toilet', '양변기'], ['basin', '세면대'], ['basinfaucet', '세면수전'], ['slidebar', '슬라이드바'], ['shower', '샤워수전'], ['cabinet', '욕실장']] },
    mbalcony: { key: 'mbalcony', ko: '안방발코니', en: 'MASTER BALCONY', foot: 'MASTER BALCONY PROPOSAL', layout: 'stack',
      palette: [['tile', '바닥 타일'], ['dryer', '빨래건조대'], ['wallpad', '조명']],
      products: [['p1', '제품 1'], ['p2', '제품 2'], ['p3', '제품 3']] },
    small: { key: 'small', ko: '작은방', en: 'ROOM', foot: 'ROOM INTERIOR PROPOSAL', layout: 'wide',
      palette: [['film', '가구 필름']],
      products: [['switch', '스위치'], ['outlet', '콘센트'], ['p4', '제품 4'], ['p5', '제품 5'], ['p6', '제품 6']] },
    balcony: { key: 'balcony', ko: '발코니', en: 'BALCONY', foot: 'BALCONY INTERIOR PROPOSAL', layout: 'stack',
      palette: [['tile', '타일'], ['turning', '터닝도어 (선택사항)']],
      products: [['p1', '제품 1'], ['p2', '제품 2'], ['p3', '제품 3']] }
  };
  /* 새 공간을 만들 때 고르는 구성. */
  var SPACE_TEMPLATES = {
    bath: { ko: '욕실', en: 'BATHROOM', foot: 'BATHROOM INTERIOR PROPOSAL', layout: 'stack',
      palette: LEGACY_SPACES.bath.palette, products: LEGACY_SPACES.bath.products },
    room: { ko: '방', en: 'ROOM', foot: 'ROOM INTERIOR PROPOSAL', layout: 'wide',
      palette: [['wallpaper', '도배'], ['flooring', '마루'], ['film', '가구 필름'], ['curtainbox', '커튼박스'], ['wallpad', '조명']],
      products: [['switch', '스위치'], ['outlet', '콘센트'], ['p4', '제품 4'], ['p5', '제품 5'], ['p6', '제품 6']] },
    balcony: { ko: '발코니', en: 'BALCONY', foot: 'BALCONY INTERIOR PROPOSAL', layout: 'stack',
      palette: LEGACY_SPACES.balcony.palette, products: LEGACY_SPACES.balcony.products },
    empty: { ko: '새 공간', en: 'SPACE', foot: 'INTERIOR PROPOSAL', layout: 'stack', palette: [], products: [] }
  };
  function spaceDefOf(key){
    for (var i = 0; i < PROP_SPACES.length; i++) if (PROP_SPACES[i].key === key) return PROP_SPACES[i];
    return LEGACY_SPACES[key] || null;
  }
  function spaceFromEntry(x){
    var tpl = x.template ? SPACE_TEMPLATES[x.template] : null;
    var base = tpl || spaceDefOf(x.k) || SPACE_TEMPLATES.empty;
    return {
      key: x.k, ko: x.ko || base.ko, en: x.en || base.en, foot: x.foot || base.foot,
      layout: base.layout, palette: tpl ? tpl.palette : (x.palette || base.palette), products: tpl ? tpl.products : (x.products || base.products),
      /* v39.75 — 추가한 공간도 어떤 템플릿(욕실·방·발코니·직접)으로 만들었는지 남긴다.
         그래야 그 공간의 세부 카테고리(도기·수전 / 수납·가구 / 마감 …)가 종류에 맞게 나온다. */
      template: x.template || '',
      custom: !!tpl
    };
  }
  /* 구역 목록을 저장 가능한 형태로 만든다(처음 이름·삭제·추가할 때 한 번). */
  function materializeSpaces(p){
    if (Array.isArray(p.spaces) && p.spaces.length) return p.spaces.filter(function(x){ return x && x.k && !HIDDEN_SPACES[x.k]; });
    var list = spacesOf(p).map(function(sp){
      var isDefault = PROP_SPACES.some(function(d){ return d.key === sp.key; });
      var entry = { k: sp.key, ko: sp.ko, en: sp.en, foot: sp.foot };
      if (sp.template) entry.template = sp.template;
      else if (!isDefault && !LEGACY_SPACES[sp.key]) entry.template = detectTemplate(sp);
      return entry;
    });
    p.spaces = list;
    return list;
  }
  function detectTemplate(sp){
    if (sp.template) return sp.template;
    if (sp.palette && sp.palette.some(function(x){ return x[0] === 'toilet'; })) return 'bath';
    if (sp.palette && sp.palette.some(function(x){ return x[0] === 'dryer'; })) return 'balcony';
    return 'empty';
  }

  /* 이 현장의 구역 목록 — 저장된 구성이 있으면 그것을, 없으면 기본 9구역(+값이 남아 있는 예전 구역). */
  function spacesOf(p){
    if (p && Array.isArray(p.spaces) && p.spaces.length){
      return p.spaces.filter(function(x){ return x && x.k && !HIDDEN_SPACES[x.k]; }).map(spaceFromEntry);
    }
    var out = PROP_SPACES.filter(function(sp){ return !HIDDEN_SPACES[sp.key]; }).slice();
    var hasData = function(k){
      if (!p || !p.slots) return false;
      for (var sk in p.slots) if (has(p.slots, sk) && sk.indexOf(k + '.') === 0) return true;
      return false;
    };
    /* v39.71 — 예전 기본 구역(안방욕실·안방발코니 포함)에 값이 남아 있으면 목록 끝에 그대로 살린다. */
    ['bath', 'small', 'balcony', 'mbath', 'mbalcony'].forEach(function(k){ if (hasData(k)) out.push(LEGACY_SPACES[k]); });
    return out;
  }

  /* 슬롯에 맞는 자재 분류 — 시트를 열면 그 공정(과 세부 품목)이 먼저 걸린다.
     v40.26: 몰딩·걸레받이는 두 리스트로 나뉘었고, 타일은 `tile` 하나로 합쳤다.
     v38.8: 가구필름(furniture_film)을 인테리어필름(film)과 분리하고,
     중문·도어락·문틀·문짝은 door/hardware 안에서 sub_type으로 한 번 더 좁힌다.
     v38.11: sub_type 표준 이름이 바뀌어(중문·문짝·도어락·손잡이 통합) 슬롯도 그 이름을 쓰고,
     공통 `마루` 는 마루(강마루·원목마루·강화/온돌마루)만 먼저 보여 주되 칩으로 장판·데코타일까지 넓힌다. */
  var SLOT_FILTER = {
    wallpaper: { cat: 'wallpaper' },
    flooring: { cat: 'flooring', subs: ['강마루', '원목마루', '패턴마루', '리니어 비스포크 마루', '벽장재'], subLabel: '마루' },
    film: { cat: 'film' },
    /* v40.62 — 대표 지시(#40488·#40499): 가구와 가구 필름을 완전히 분리한다. furn1·furn2 는 가구 필름 슬롯. */
    furn1: { cat: 'furniture_film' }, furn2: { cat: 'furniture_film' },
    tile: { cat: 'tile' },
    /* v40.36 — 욕실 타일은 벽타일 · 바닥타일 · 포인트타일 셋으로 나눈다(대표 지시 #37603).
       슬롯 키(tile1·tile2)는 예전 현장의 고른 값이 그대로 살아나도록 그대로 쓴다. */
    tile1: { cat: 'tile', subs: ['300×600 벽타일', '600×1200 대형 포세린', '기타 타일'], subLabel: '벽타일' },
    tile2: { cat: 'tile', subs: ['300×300 바닥타일', '600×600 포세린'], subLabel: '바닥타일' },
    pointtile: { cat: 'tile', subs: ['모자이크', '수입·모자이크·특수타일'], maxMm: 400, subLabel: '포인트타일' },
    /* v40.36 — 욕실 파티션은 조적파티션 · 강화유리부스 · 유리파티션(카탈로그 sub_type `파티션`)만. */
    partition: { cat: 'all', sub: '파티션', exact: true },
    walltile: { cat: 'tile' },
    baseboard: { cat: 'baseboard', sub: '걸레받이', exact: true },
    /* v40.35 — 몰딩은 `몰딩` / `데코몰딩` 두 분류로 나뉜다. */
    molding: { cat: 'molding', subs: ['몰딩'], subLabel: '몰딩' },
    decomolding: { cat: 'deco_molding' },
    trim: { cat: 'molding', subs: ['걸레받이', '몰딩'], subLabel: '걸레받이·몰딩' },
    window: { cat: 'window', sub: '창호', exact: true },
    ct1: { cat: 'countertop', sub: '인조대리석', exact: true },
    ct2: { cat: 'countertop', sub: '칸스톤', exact: true },
    ct3: { cat: 'countertop', sub: '세라믹', exact: true },
    top: { cat: 'countertop', subs: ['인조대리석', '칸스톤', '세라믹'], exact: true, subLabel: '상판' },
    aircon: { cat: 'appliance', sub: '시스템에어컨', exact: true },
    turning: { cat: 'door' },
    doorframe: { cat: 'door', sub: '문틀', exact: true }, doorleaf: { cat: 'door', sub: '문짝·도어', exact: true },
    door: { cat: 'door', sub: '중문', exact: true }, lock: { cat: 'hardware', sub: '도어락', exact: true },
    /* v40.38 — 조명 자리는 조명 자재만. 스위치·콘센트는 각자 항목(`switch` · `outlet`)이 맡는다
       (v40.33 의 조명·스위치·콘센트 묶음은 대표 지시로 걷어 냄 — 여기는 기본 목록에 없는 옛 슬롯의 대비책). */
    wallpad: { cat: 'lighting' },
    light: { cat: 'lighting' },
    sink: { cat: 'sink', sub: '싱크볼', exact: true }, faucet: { cat: 'sink', sub: '주방 수전' },
    hood: { cat: 'hood' },
    toilet: { cat: 'bath', sub: '양변기' }, basin: { cat: 'bath', sub: '세면기' },
    /* v40.35 — 욕실 도기·수전 3번 자재 선택에 `수건걸이` · `휴지걸이`(대표 지시 #36717).
       카탈로그에 수건걸이/휴지걸이 세부 분류가 생기면 그대로 걸리고, 아직 `욕실 액세서리` 로만
       들어와 있어도 이름의 수건·타월 / 휴지 글자로 함께 찾는다. */
    towelbar: { cat: 'bath', subs: ['수건걸이', '욕실 액세서리'], subLabel: '수건걸이', kw: '수건|타월|타월바|수건바|타월링' },
    tproll: { cat: 'bath', subs: ['휴지걸이', '욕실 액세서리'], subLabel: '휴지걸이', kw: '휴지' },
    basinfaucet: { cat: 'bath', sub: '세면·샤워 수전' }, slidebar: { cat: 'bath', sub: '세면·샤워 수전', kw: '슬라이드|샤워' },
    shower: { cat: 'bath', sub: '세면·샤워 수전', kw: '샤워' }, cabinet: { cat: 'bath', sub: '욕실장·거울' },
    switch: { cat: 'switch' }, outlet: { cat: 'outlet' },
    /* v40.36 — `방문하드웨어`(옛 `손잡이`)는 일반손잡이 · 스탭도어용 · 히든도어용 셋을 모두 건다. */
    handle: { cat: 'handle' }
  };
  function slotDefaultFilter(spaceKey, itemKey){
    /* 거실·안방·작은방의 `가구 필름` 슬롯은 가구 표면재로, 현관·욕실의 `필름`은 시공용 인테리어필름으로. */
    if (itemKey === 'film' && (spaceKey === 'living' || spaceKey === 'master' || spaceKey === 'small')){
      /* v40.62 — `가구 필름` 슬롯은 가구 필름만(#40499). */
      return { cat: 'furniture_film' };
    }
    return SLOT_FILTER[itemKey] || { cat: 'all' };
  }
  function slotDefaultCat(spaceKey, itemKey){
    var f = slotDefaultFilter(spaceKey, itemKey);
    return f.cat || (f.cats && f.cats[0]) || 'all';
  }

  /* ================= v38.19 — 마감재 리스트 항목 카탈로그 (기본값) =================
     공간(종류)마다 세부 항목과 그 항목에 붙는 자재 분류를 한 곳에 모은다.
     · k 는 기존 슬롯 ID 그대로다 — 저장된 site.proposal.slots['공간.항목'] 값이 그대로 살아난다.
     · f 는 이 항목에 연결된 자재 분류 목록(여러 개면 `관련 분류`로 함께 보인다). 빈 배열이면
       연결된 분류가 없다는 뜻이라 자재 고르기에서 `전체 자재`로 시작한다(임의로 다른 분류를 보여 주지 않는다).
     · 이 값은 기본값이고, 관리자가 `항목 관리`에서 바꾼 것만 Redis(hhauz:finish-items)에 얹힌다.
     · 현장별 이름·순서·삭제는 지금처럼 site.proposal.layout · itemOff 가 맡는다. */
  /* v40.36 — 욕실 타일 3분할(대표 지시 #37603): 벽타일 · 바닥타일 · 포인트타일.
     2026-12-09 카탈로그의 타일 세부분류(600×1200 대형 포세린 · 600×600 포세린 · 300×600 벽타일 ·
     300×300 바닥타일 · 모자이크 · 수입·모자이크·특수타일 · 기타 타일)를 셋으로 나눠 건다. */
  var BATH_TILE_SUBS = {
    wall: ['600×1200 대형 포세린', '300×600 벽타일', '기타 타일'],
    floor: ['600×600 포세린', '300×300 바닥타일'],
    point: ['모자이크', '수입·모자이크·특수타일']
  };
  /* v40.39 — 대표 지시: `포인트타일` 칸에는 포인트타일만.
     카탈로그의 `수입·모자이크·특수타일` 347종에는 1,600×3,200 대형 포세린·1,200×2,700 슬래브·
     규격이 없는 수입 포세린 시리즈가 섞여 있어, 세부분류만 걸면 벽·바닥타일이 함께 떴다.
     그래서 규격의 가장 긴 변이 400mm를 넘는 판과 규격을 모르는 제품은 빼고,
     작은 모자이크·펜타일·패치워크 타일만 포인트타일로 건다. */
  var BATH_TILE_POINT_MAX_MM = 400;
  /* 규격 글자(`12T · 760 × 3,680mm`, `1200×2700mm`, `50x200mm`)에서 가장 긴 변(mm). 없으면 0. */
  function matMaxSideMm(m){
    if (!m) return 0;
    /* `3,680mm` 처럼 천 단위 쉼표를 쓰는 규격이 있어 먼저 떼어 낸다(소수점은 남긴다). */
    var s = String(m.spec || '') + ' ' + String(m.name || '');
    s = s.replace(/(\d),(\d{3})(?![\d])/g, '$1$2').replace(/(\d),(\d{3})(?![\d])/g, '$1$2');
    var re = /(\d{1,4}(?:\.\d)?)\s*[x×*]\s*(\d{1,4}(?:\.\d)?)/g;
    var best = 0, x;
    while ((x = re.exec(s))){
      var a = parseFloat(String(x[1]).replace(',', '.')), b = parseFloat(String(x[2]).replace(',', '.'));
      if (!(a > 1) || !(b > 1)) continue;
      if (a > best) best = a;
      if (b > best) best = b;
    }
    return best;
  }
  /* 필터가 정한 최대 변(포인트타일 400mm) 안에 드는지. maxMm 이 없으면 모두 통과. */
  function matMaxSideOk(m, maxMm){
    if (!maxMm) return true;
    var mm = matMaxSideMm(m);
    return mm > 0 && mm <= maxMm;
  }
  /* v40.36 — `이너솔`(욕실 천장 천 소재: 이노솔 · 바리솔 · 미러솔)을 글자로 잡는 조건.
     데이터 패치가 sub_type·brand·이름 어느 쪽에 적혀도 걸리게 한다. */
  var INOSOL_KW = '이너솔|이노솔|바리솔|미러솔|innossol|barrisol|mirrorsol';
  var FIN_ITEMS = {
    common: [
      { k: 'baseboard', label: '걸레받이', g: '마감재', mk: 'palette', f: [{ cat: 'baseboard' }] },
      { k: 'molding', label: '몰딩', g: '마감재', mk: 'palette', f: [{ cat: 'molding' }] },
      { k: 'window', label: '창호', g: '문·창호', mk: 'palette', f: [{ cat: 'window', sub: '창호', exact: true }] },
      { k: 'doorframe', label: '문틀', g: '문·창호', mk: 'palette', f: [{ cat: 'door', sub: '문틀', exact: true }] },
      { k: 'doorleaf', label: '문짝', g: '문·창호', mk: 'palette', f: [{ cat: 'door', sub: '문짝·도어', exact: true }] },
      { k: 'handle', label: '방문하드웨어', g: '방문하드웨어', mk: 'palette', f: [{ cat: 'handle' }] }
    ],
    entry: [
      /* v40.35 — 대표 지시(#37171): 현관 종류에서 `문·보안` 을 빼고 `문짝·문틀` 을 넣는다.
         · 문틀 · 문짝을 따로 고르고(카탈로그 door / 문틀 · door / 문짝·도어), 중문은 문짝·문틀 안에 남긴다.
         · 도어락은 `도어락/인터폰`(내부 키 hardware) 종류로 옮긴다.
         · 기둥몰딩·장식류는 `데코몰딩` 종류로 따로 표기한다.
         예전 현장의 슬롯 키(shoe · cabinet · film · tile · light · door · lock)는 그대로 이어 쓴다. */
      { k: 'shoe', label: '키큰신발장', g: '가구', mk: 'palette', f: [{ cat: 'furniture_door' }] },
      { k: 'cabinet', label: '하프신발장', g: '가구', mk: 'palette', f: [{ cat: 'furniture_door' }] },
      { k: 'pantry', label: '팬트리장', g: '가구', mk: 'palette', f: [{ cat: 'furniture_door' }] },
      { k: 'molding', label: '몰딩', g: '몰딩/걸레받이', mk: 'palette', f: [{ cat: 'molding' }] },
      { k: 'baseboard', label: '걸레받이', g: '몰딩/걸레받이', mk: 'palette', f: [{ cat: 'baseboard' }] },
      { k: 'decomolding', label: '데코몰딩', g: '몰딩/걸레받이', mk: 'palette', f: [{ cat: 'deco_molding' }] },
      { k: 'wall', label: '도배', g: '도배', mk: 'palette', f: [{ cat: 'wallpaper' }] },
      { k: 'film', label: '벽필름', g: '필름', mk: 'palette', f: [{ cat: 'film' }] },
      { k: 'filmsill', label: '디딤석필름', g: '필름', mk: 'palette', f: [{ cat: 'film' }] },
      { k: 'filmceil', label: '천장필름', g: '필름', mk: 'palette', f: [{ cat: 'film' }] },
      /* v40.38 — 대표 지시: 2번 종류에 `조명` 이 있는 공간은 3번 자재 선택에 `스위치` · `콘센트` 를
         각각 따로 둔다. 조명 항목은 조명 자재만 걸고(v40.33 의 조명·스위치·콘센트 묶음은 걷어 냄),
         스위치·콘센트는 제 분류만 건다. 슬롯 키는 방(room)·안방과 같은 `switch` · `outlet` 을 쓴다. */
      { k: 'light', label: '현관 조명', g: '조명', mk: 'palette', f: [{ cat: 'lighting' }] },
      { k: 'switch', label: '스위치', g: '조명', mk: 'product', f: [{ cat: 'switch' }] },
      { k: 'outlet', label: '콘센트', g: '조명', mk: 'product', f: [{ cat: 'outlet' }] },
      { k: 'tile', label: '바닥타일', g: '타일', mk: 'palette', f: [{ cat: 'tile' }] },
      { k: 'tilewall', label: '벽타일', g: '타일', mk: 'palette', f: [{ cat: 'tile' }] },
      { k: 'tilesill', label: '디딤석', g: '타일', mk: 'palette', f: [{ cat: 'tile' }] },
      { k: 'glass', label: '유리·거울', g: '유리·거울', mk: 'palette', f: [{ cat: 'glass_mirror' }] },
      { k: 'doorframe', label: '문틀', g: '문짝·문틀', mk: 'palette', f: [{ cat: 'door', sub: '문틀', exact: true }] },
      { k: 'doorleaf', label: '문짝', g: '문짝·문틀', mk: 'palette', f: [{ cat: 'door', sub: '문짝·도어', exact: true }] },
      /* v40.36 — 대표 지시: 2번 종류에 `문짝·문틀` 이 있는 공간은 3번 자재 선택에도 `방문하드웨어`를 둔다. */
      { k: 'handle', label: '방문하드웨어', g: '문짝·문틀', mk: 'palette', f: [{ cat: 'handle' }] },
      { k: 'door', label: '중문', g: '문짝·문틀', mk: 'product', f: [{ cat: 'door', sub: '중문', exact: true }, { cat: 'door', sub: '문짝·도어', exact: true, kw: '중문|아치|파티션' }] },
      { k: 'lock', label: '도어락', g: '도어락/인터폰', mk: 'product', f: [{ cat: 'hardware', sub: '도어락', exact: true }, { cat: 'hardware', sub: '인터폰', exact: true }] }
    ],
    living: [
      { k: 'tvwall', label: 'TV장', g: '가구', mk: 'palette', f: [{ cat: 'furniture_door' }] },
      { k: 'storage', label: '거실 수납장', g: '가구', mk: 'palette', f: [{ cat: 'furniture_door' }] },
      { k: 'film', label: '가구 필름', g: '가구', mk: 'palette', f: [{ cat: 'furniture_film' }] },
      { k: 'molding', label: '몰딩', g: '몰딩/걸레받이', mk: 'palette', f: [{ cat: 'molding' }] },
      { k: 'baseboard', label: '걸레받이', g: '몰딩/걸레받이', mk: 'palette', f: [{ cat: 'baseboard' }] },
      { k: 'decomolding', label: '데코몰딩', g: '몰딩/걸레받이', mk: 'palette', f: [{ cat: 'deco_molding' }] },
      /* v40.40 — 거실도 `마감재` 종류를 없앤다(대표 지시).
         · 아트월·천장 특화 마감은 `필름` 종류로(벽·천장 필름과 같은 자리), 마루는 `마루` 종류로.
         · 커튼박스는 `몰딩/걸레받이` 로. */
      { k: 'curtainbox', label: '커튼박스', g: '몰딩/걸레받이', mk: 'palette', f: [{ cat: 'wallpaper' }, { cat: 'film' }] },
      { k: 'wallpaper', label: '거실 벽지', g: '도배', mk: 'palette', f: [{ cat: 'wallpaper' }] },
      /* v40.35 — 현관과 같은 종류·자재 선택 구조(필름 · 타일 · 유리·거울 · 문짝·문틀). */
      { k: 'wallfilm', label: '벽필름', g: '필름', mk: 'palette', f: [{ cat: 'film' }] },
      { k: 'filmceil', label: '천장필름', g: '필름', mk: 'palette', f: [{ cat: 'film' }] },
      { k: 'artwall', label: '아트월', g: '필름', mk: 'palette', f: [{ cat: 'film' }, { cat: 'tile' }, { cat: 'wallpaper', subs: ['프리미엄 실크', '실크벽지'] }] },
      { k: 'ceiling', label: '천장 특화 마감', g: '필름', mk: 'palette', f: [{ cat: 'wallpaper' }, { cat: 'film' }] },
      { k: 'flooring', label: '마루', g: '마루', mk: 'palette', f: [{ cat: 'flooring' }] },
      { k: 'indirect', label: '간접조명', g: '조명', mk: 'palette', f: [{ cat: 'lighting', sub: '간접조명(T5·라인)', exact: true }] },
      /* v40.38 — 조명 종류 아래 스위치 · 콘센트를 따로(현관과 같은 규칙). */
      { k: 'switch', label: '스위치', g: '조명', mk: 'product', f: [{ cat: 'switch' }] },
      { k: 'outlet', label: '콘센트', g: '조명', mk: 'product', f: [{ cat: 'outlet' }] },
      { k: 'floortile', label: '바닥타일', g: '타일', mk: 'palette', f: [{ cat: 'tile' }] },
      { k: 'glass', label: '유리·거울', g: '유리·거울', mk: 'palette', f: [{ cat: 'glass_mirror' }] },
      { k: 'doorframe', label: '문틀', g: '문짝·문틀', mk: 'palette', f: [{ cat: 'door', sub: '문틀', exact: true }] },
      { k: 'doorleaf', label: '문짝', g: '문짝·문틀', mk: 'palette', f: [{ cat: 'door', sub: '문짝·도어', exact: true }] },
      /* v40.36 — 대표 지시: 2번 종류에 `문짝·문틀` 이 있는 공간은 3번 자재 선택에도 `방문하드웨어`를 둔다. */
      { k: 'handle', label: '방문하드웨어', g: '문짝·문틀', mk: 'palette', f: [{ cat: 'handle' }] },
      { k: 'p1', label: '제품 1', g: '제품', mk: 'product', f: [] },
      { k: 'p2', label: '제품 2', g: '제품', mk: 'product', f: [] },
      { k: 'p3', label: '제품 3', g: '제품', mk: 'product', f: [] },
      { k: 'p4', label: '제품 4', g: '제품', mk: 'product', f: [] },
      { k: 'p5', label: '제품 5', g: '제품', mk: 'product', f: [] },
      { k: 'p6', label: '제품 6', g: '제품', mk: 'product', f: [] }
    ],
    kitchen: [
      { k: 'lower', label: '싱크대 하부장', g: '가구', mk: 'palette', f: [{ cat: 'furniture_door' }] },
      { k: 'upper', label: '싱크대 상부장', g: '가구', mk: 'palette', f: [{ cat: 'furniture_door' }] },
      { k: 'tall', label: '키큰장', g: '가구', mk: 'palette', f: [{ cat: 'furniture_door' }] },
      { k: 'kdoor', label: '주방 도어', g: '가구', mk: 'palette', f: [{ cat: 'furniture_door' }] },
      { k: 'furn1', label: '가구 필름', g: '가구', mk: 'palette', f: [{ cat: 'furniture_film' }] },
      { k: 'furn2', label: '가구 필름 / 마루', g: '가구', mk: 'palette', f: [{ cat: 'furniture_film' }] },
      { k: 'molding', label: '몰딩', g: '몰딩/걸레받이', mk: 'palette', f: [{ cat: 'molding' }] },
      { k: 'baseboard', label: '걸레받이', g: '몰딩/걸레받이', mk: 'palette', f: [{ cat: 'baseboard' }] },
      { k: 'decomolding', label: '데코몰딩', g: '몰딩/걸레받이', mk: 'palette', f: [{ cat: 'deco_molding' }] },
      { k: 'wallpaper', label: '도배', g: '도배', mk: 'palette', f: [{ cat: 'wallpaper' }] },
      { k: 'wallfilm', label: '벽필름', g: '필름', mk: 'palette', f: [{ cat: 'film' }] },
      { k: 'filmceil', label: '천장필름', g: '필름', mk: 'palette', f: [{ cat: 'film' }] },
      /* v40.40 — 주방 `마감재` 종류를 없애고 마루를 `필름` 뒤 `마루` 종류로 센다(대표 지시). */
      { k: 'flooring', label: '마루', g: '마루', mk: 'palette', f: [{ cat: 'flooring' }] },
      { k: 'walltile', label: '주방 벽 타일', g: '타일', mk: 'palette', f: [{ cat: 'tile' }] },
      { k: 'floortile', label: '바닥타일', g: '타일', mk: 'palette', f: [{ cat: 'tile' }] },
      /* v40.35 — 현관과 같은 종류 체계에 맞춰 주방에도 `조명` 종류를 둔다. */
      /* v40.38 — 조명 종류 아래 스위치 · 콘센트를 따로(현관과 같은 규칙). */
      { k: 'light', label: '주방 조명', g: '조명', mk: 'palette', f: [{ cat: 'lighting' }] },
      { k: 'switch', label: '스위치', g: '조명', mk: 'product', f: [{ cat: 'switch' }] },
      { k: 'outlet', label: '콘센트', g: '조명', mk: 'product', f: [{ cat: 'outlet' }] },
      { k: 'ct1', label: '인조대리석', g: '상판', mk: 'palette', f: [{ cat: 'countertop', sub: '인조대리석', exact: true }] },
      { k: 'ct2', label: '칸스톤', g: '상판', mk: 'palette', f: [{ cat: 'countertop', sub: '칸스톤', exact: true }] },
      { k: 'ct3', label: '세라믹', g: '상판', mk: 'palette', f: [{ cat: 'countertop', sub: '세라믹', exact: true }] },
      { k: 'sink', label: '싱크볼', g: '설비·가전', mk: 'product', f: [{ cat: 'sink', sub: '싱크볼', exact: true }] },
      { k: 'faucet', label: '주방수전', g: '설비·가전', mk: 'product', f: [{ cat: 'sink', sub: '주방 수전', exact: true }] },
      { k: 'hood', label: '후드', g: '설비·가전', mk: 'product', f: [{ cat: 'hood' }] },
      { k: 'induction', label: '인덕션', g: '설비·가전', mk: 'product', f: [{ cat: 'smallappliance', sub: '쿡탑·인덕션', exact: true }] },
      { k: 'hw', label: '주방 하드웨어·액세서리', g: '액세서리', mk: 'palette', f: [{ cat: 'handle' }] },
      { k: 'glass', label: '유리·거울', g: '유리·거울', mk: 'palette', f: [{ cat: 'glass_mirror' }] },
      { k: 'doorframe', label: '문틀', g: '문짝·문틀', mk: 'palette', f: [{ cat: 'door', sub: '문틀', exact: true }] },
      { k: 'doorleaf', label: '문짝', g: '문짝·문틀', mk: 'palette', f: [{ cat: 'door', sub: '문짝·도어', exact: true }] },
      /* v40.36 — 대표 지시: 2번 종류에 `문짝·문틀` 이 있는 공간은 3번 자재 선택에도 `방문하드웨어`를 둔다. */
      { k: 'handle', label: '방문하드웨어', g: '문짝·문틀', mk: 'palette', f: [{ cat: 'handle' }] },
      { k: 'p4', label: '제품 4', g: '제품', mk: 'product', f: [] },
      { k: 'p5', label: '제품 5', g: '제품', mk: 'product', f: [] },
      { k: 'p6', label: '제품 6', g: '제품', mk: 'product', f: [] }
    ],
    room: [
      { k: 'builtin', label: '붙박이장', g: '가구', mk: 'palette', f: [{ cat: 'furniture_door' }] },
      { k: 'desk', label: '책상', g: '가구', mk: 'palette', f: [{ cat: 'furniture_door' }] },
      { k: 'shelf', label: '책장', g: '가구', mk: 'palette', f: [{ cat: 'furniture_door' }] },
      { k: 'cabinet', label: '수납장', g: '가구', mk: 'palette', f: [{ cat: 'furniture_door' }] },
      { k: 'sysfurn', label: '시스템 가구', g: '가구', mk: 'palette', f: [{ cat: 'furniture_door' }] },
      { k: 'film', label: '가구 필름', g: '가구', mk: 'palette', f: [{ cat: 'furniture_film' }] },
      { k: 'molding', label: '몰딩', g: '몰딩/걸레받이', mk: 'palette', f: [{ cat: 'molding' }] },
      { k: 'baseboard', label: '걸레받이', g: '몰딩/걸레받이', mk: 'palette', f: [{ cat: 'baseboard' }] },
      { k: 'decomolding', label: '데코몰딩', g: '몰딩/걸레받이', mk: 'palette', f: [{ cat: 'deco_molding' }] },
      /* v40.40 — 대표 지시: 방·거실·주방의 `마감재` 종류를 없앤다(안이 중복이었다).
         · 마루(바닥재)는 `필름` 바로 뒤 `마루` 종류로 따로 센다.
         · 그 안에 있던 커튼박스는 `몰딩/걸레받이` 로 옮긴다(빈 종류를 만들지 않는다).
         · 욕실 `마감재`(욕실 천장재·이너솔·문·문틀 필름·방문하드웨어)는 그대로 둔다. */
      { k: 'curtainbox', label: '커튼박스', g: '몰딩/걸레받이', mk: 'palette', f: [{ cat: 'wallpaper' }, { cat: 'film' }] },
      { k: 'wallpaper', label: '방별 벽지', g: '도배', mk: 'palette', f: [{ cat: 'wallpaper' }] },
      /* v40.35 — 현관과 같은 종류·자재 선택 구조(필름 · 타일 · 유리·거울 · 문짝·문틀). */
      { k: 'wallfilm', label: '벽필름', g: '필름', mk: 'palette', f: [{ cat: 'film' }] },
      { k: 'filmceil', label: '천장필름', g: '필름', mk: 'palette', f: [{ cat: 'film' }] },
      { k: 'flooring', label: '마루', g: '마루', mk: 'palette', f: [{ cat: 'flooring' }] },
      /* v40.38 — 조명 항목은 조명 자재만(스위치·콘센트는 바로 아래 각자 항목). */
      { k: 'wallpad', label: '조명', g: '조명', mk: 'palette', f: [{ cat: 'lighting' }] },
      { k: 'switch', label: '스위치', g: '조명', mk: 'product', f: [{ cat: 'switch' }] },
      { k: 'outlet', label: '콘센트', g: '조명', mk: 'product', f: [{ cat: 'outlet' }] },
      { k: 'floortile', label: '바닥타일', g: '타일', mk: 'palette', f: [{ cat: 'tile' }] },
      { k: 'mirror', label: '거울', g: '유리·거울', mk: 'palette', f: [{ cat: 'glass_mirror' }, { cat: 'bath', sub: '욕실장·거울', exact: true, kw: '거울|미러' }] },
      { k: 'doorframe', label: '문틀', g: '문짝·문틀', mk: 'palette', f: [{ cat: 'door', sub: '문틀', exact: true }] },
      { k: 'doorleaf', label: '문짝', g: '문짝·문틀', mk: 'palette', f: [{ cat: 'door', sub: '문짝·도어', exact: true }] },
      /* v40.36 — 대표 지시: 2번 종류에 `문짝·문틀` 이 있는 공간은 3번 자재 선택에도 `방문하드웨어`를 둔다. */
      { k: 'handle', label: '방문하드웨어', g: '문짝·문틀', mk: 'palette', f: [{ cat: 'handle' }] },
      { k: 'p4', label: '제품 4', g: '제품', mk: 'product', f: [] },
      { k: 'p5', label: '제품 5', g: '제품', mk: 'product', f: [] },
      { k: 'p6', label: '제품 6', g: '제품', mk: 'product', f: [] }
    ],
    master: [
      { k: 'builtin', label: '붙박이장', g: '가구', mk: 'palette', f: [{ cat: 'furniture_door' }] },
      { k: 'dress', label: '드레스룸', g: '가구', mk: 'palette', f: [{ cat: 'furniture_door' }] },
      { k: 'vanity', label: '화장대', g: '가구', mk: 'palette', f: [{ cat: 'furniture_door' }] },
      { k: 'cabinet', label: '안방 수납장', g: '가구', mk: 'palette', f: [{ cat: 'furniture_door' }] },
      { k: 'film', label: '가구 필름', g: '가구', mk: 'palette', f: [{ cat: 'furniture_film' }] },
      { k: 'molding', label: '몰딩', g: '몰딩/걸레받이', mk: 'palette', f: [{ cat: 'molding' }] },
      { k: 'baseboard', label: '걸레받이', g: '몰딩/걸레받이', mk: 'palette', f: [{ cat: 'baseboard' }] },
      { k: 'decomolding', label: '데코몰딩', g: '몰딩/걸레받이', mk: 'palette', f: [{ cat: 'deco_molding' }] },
      /* v40.40 — 안방도 `마감재` 종류를 없앤다(대표 지시). 마루는 `필름` 뒤 `마루` 종류로,
         커튼박스는 `몰딩/걸레받이` 로 옮긴다. */
      { k: 'curtainbox', label: '커튼박스', g: '몰딩/걸레받이', mk: 'palette', f: [{ cat: 'wallpaper' }, { cat: 'film' }] },
      { k: 'wallpaper', label: '안방 벽지', g: '도배', mk: 'palette', f: [{ cat: 'wallpaper' }] },
      /* v40.35 — 현관과 같은 종류·자재 선택 구조(필름 · 타일 · 유리·거울 · 문짝·문틀). */
      { k: 'wallfilm', label: '벽필름', g: '필름', mk: 'palette', f: [{ cat: 'film' }] },
      { k: 'filmceil', label: '천장필름', g: '필름', mk: 'palette', f: [{ cat: 'film' }] },
      { k: 'flooring', label: '마루', g: '마루', mk: 'palette', f: [{ cat: 'flooring' }] },
      /* v40.38 — 조명 항목은 조명 자재만(스위치·콘센트는 바로 아래 각자 항목). */
      { k: 'wallpad', label: '조명', g: '조명', mk: 'palette', f: [{ cat: 'lighting' }] },
      { k: 'switch', label: '스위치', g: '조명', mk: 'product', f: [{ cat: 'switch' }] },
      { k: 'outlet', label: '콘센트', g: '조명', mk: 'product', f: [{ cat: 'outlet' }] },
      { k: 'floortile', label: '바닥타일', g: '타일', mk: 'palette', f: [{ cat: 'tile' }] },
      { k: 'mirror', label: '거울', g: '유리·거울', mk: 'palette', f: [{ cat: 'glass_mirror' }, { cat: 'bath', sub: '욕실장·거울', exact: true, kw: '거울|미러' }] },
      { k: 'doorframe', label: '문틀', g: '문짝·문틀', mk: 'palette', f: [{ cat: 'door', sub: '문틀', exact: true }] },
      { k: 'doorleaf', label: '문짝', g: '문짝·문틀', mk: 'palette', f: [{ cat: 'door', sub: '문짝·도어', exact: true }] },
      /* v40.36 — 대표 지시: 2번 종류에 `문짝·문틀` 이 있는 공간은 3번 자재 선택에도 `방문하드웨어`를 둔다. */
      { k: 'handle', label: '방문하드웨어', g: '문짝·문틀', mk: 'palette', f: [{ cat: 'handle' }] },
      { k: 'p4', label: '제품 4', g: '제품', mk: 'product', f: [] },
      { k: 'p5', label: '제품 5', g: '제품', mk: 'product', f: [] },
      { k: 'p6', label: '제품 6', g: '제품', mk: 'product', f: [] }
    ],
    bath: [
      /* v40.36 — 종류 선택 맨 앞이 `타일` 이고, 그 안에서 벽 · 바닥 · 포인트로 나눈다(대표 지시 #37603).
         예전 `마감재` 안에 중복으로 있던 타일 항목(tile1·tile2)은 여기로 옮겨 마감재에서는 뺐다.
         슬롯 키는 그대로라 예전 현장에서 고른 타일 값도 이어진다. */
      { k: 'tile1', label: '벽타일', g: '타일', mk: 'palette', f: [{ cat: 'tile', subs: BATH_TILE_SUBS.wall, subLabel: '벽타일' }] },
      { k: 'tile2', label: '바닥타일', g: '타일', mk: 'palette', f: [{ cat: 'tile', subs: BATH_TILE_SUBS.floor, subLabel: '바닥타일' }] },
      /* v40.39 — 대표 지시: 포인트타일 칸은 포인트타일만(400mm 넘는 큰 판·규격 미상 제외). */
      { k: 'pointtile', label: '포인트타일', g: '타일', mk: 'palette', f: [{ cat: 'tile', subs: BATH_TILE_SUBS.point, maxMm: BATH_TILE_POINT_MAX_MM, subLabel: '포인트타일' }] },
      { k: 'toilet', label: '양변기', g: '도기·수전', mk: 'product', f: [{ cat: 'bath', sub: '양변기', exact: true }] },
      /* v40.36 — 세면대는 카탈로그 세부분류가 `세면기` 든 `세면대` 든 모두 건다(누오보 수집분 대비). */
      { k: 'basin', label: '세면대', g: '도기·수전', mk: 'product', f: [{ cat: 'bath', sub: '세면기', exact: true }, { cat: 'bath', sub: '세면대', exact: true }] },
      { k: 'basinfaucet', label: '세면 수전', g: '도기·수전', mk: 'product', f: [{ cat: 'bath', sub: '세면·샤워 수전', exact: true }] },
      { k: 'shower', label: '샤워기', g: '도기·수전', mk: 'product', f: [{ cat: 'bath', sub: '세면·샤워 수전', exact: true, kw: '샤워' }, { cat: 'bath', sub: '샤워기·헤드', exact: true }] },
      { k: 'slidebar', label: '슬라이드바', g: '도기·수전', mk: 'product', f: [{ cat: 'bath', sub: '세면·샤워 수전', exact: true, kw: '슬라이드|샤워' }] },
      /* v40.35 — 대표 지시(#36717): 욕실 도기·수전 3번 자재 선택에 수건걸이 · 휴지걸이를 만든다.
         카탈로그에 `수건걸이`·`휴지걸이` 세부 분류가 들어오면 그대로 걸리고,
         아직 `욕실 액세서리` 로만 들어와 있어도 이름의 수건·타월 / 휴지 글자로 함께 걸린다. */
      { k: 'towelbar', label: '수건걸이', g: '도기·수전', mk: 'product', f: [{ cat: 'bath', sub: '수건걸이', exact: true }, { cat: 'bath', sub: '욕실 액세서리', exact: true, kw: '수건|타월|타월바|수건바|타월링' }] },
      { k: 'tproll', label: '휴지걸이', g: '도기·수전', mk: 'product', f: [{ cat: 'bath', sub: '휴지걸이', exact: true }, { cat: 'bath', sub: '욕실 액세서리', exact: true, kw: '휴지' }] },
      { k: 'cabinet', label: '욕실장', g: '수납·거울', mk: 'product', f: [{ cat: 'bath', sub: '욕실장·거울', exact: true }] },
      { k: 'mirror', label: '거울', g: '수납·거울', mk: 'product', f: [{ cat: 'bath', sub: '욕실장·거울', exact: true, kw: '거울|미러' }] },
      { k: 'acc', label: '욕실 액세서리', g: '수납·거울', mk: 'palette', f: [{ cat: 'bath', sub: '욕실 액세서리', exact: true, nkw: '환풍기|휴젠뜨|환기' }] },
      /* v40.36 — 욕실 파티션은 자기 `파티션` 종류로 옮기고, 실제 파티션 자재 3종
         (조적파티션 · 강화유리부스 · 유리파티션, sub_type `파티션`)만 건다(대표 지시 #37603).
         카탈로그 대분류가 어디로 들어와도 걸리도록 분류는 `all`(분류에 걸지 않음)로 둔다. */
      { k: 'partition', label: '파티션', g: '파티션', mk: 'product', f: [{ cat: 'all', sub: '파티션', exact: true }] },
      /* v40.36 — 환풍기(힘펠 수집분 대비): 세부분류가 `환풍기` 든 `욕실 액세서리` 든, 브랜드·이름에
         환풍기/힘펠이 있으면 모두 걸린다. */
      { k: 'fan', label: '환풍기', g: '환기·설비', mk: 'product', f: [{ cat: 'bath', sub: '환풍기', exact: true }, { cat: 'bath', sub: '욕실 액세서리', exact: true, kw: '환풍기|휴젠뜨|환기|힘펠' }, { cat: 'bath', kw: '힘펠|환풍기' }, { cat: 'electronics', kw: '환풍|욕실팬' }] },
      { k: 'drain', label: '배수 및 설비', g: '환기·설비', mk: 'palette', f: [{ cat: 'bath', sub: '욕실 액세서리', exact: true, kw: '트랩|폽업|배수|오수' }, { cat: 'bath', sub: '세면기', exact: true, kw: '트랩|폽업|배수' }, { cat: 'sink', sub: '싱크볼', exact: true, kw: '트랩|폽업|배수' }] },
      /* v40.36 — 욕실 천장재는 SMC 천장판 수집분(data/v4036-smc-ceiling.json: 분류 bath · 세부분류
         `욕실 천장재`)과 글자에 SMC 가 있는 천장재만 건다.
         v40.36b — 라이브 실측에서 이 칸에 벽지 2,500여 종이 함께 떠 SMC 5종이 뒤로 묻혔다.
         벽지·필름·도기 전체를 거는 넓은 조건을 걷어 내고 SMC 천장재만 남긴다(대표 지시
         `욕실 천장재에 욕실 smc천장들 가져오기`). 바로 아래 `이너솔`은 따로 고르도록 빼 둔다(nkw). */
      { k: 'ceil', label: '욕실 천장재', g: '마감재', mk: 'palette', f: [{ cat: 'bath', sub: '욕실 천장재', exact: true }, { cat: 'all', kw: 'SMC', nkw: INOSOL_KW }] },
      /* v40.36 — 대표 통화 지시: 욕실 천장재(SMC)와 별도로 `이너솔` 전용 칸을 둔다.
         데이터 패치(data/v4036-inosol.json)의 이노솔 · 바리솔 · 미러솔 3종은 카탈로그 분류 bath ·
         sub_type `이노솔` 로 들어온다. sub_type 이 다르게 들어와도 이름·브랜드 글자로 걸린다. */
      { k: 'inosol', label: '이너솔', g: '마감재', mk: 'palette', f: [{ cat: 'all', subs: ['이너솔', '이노솔'] }, { cat: 'all', kw: INOSOL_KW }] },
      { k: 'film', label: '문·문틀 필름', g: '마감재', mk: 'palette', f: [{ cat: 'film' }] },
      /* v40.39 — 대표 지시: 욕실 `마감재` 안의 자재 선택에 `방문하드웨어`를 `문·문틀 필름` 다음에 둔다.
         카탈로그 `handle` 46종(가와준)을 그대로 건다. */
      { k: 'handle', label: '방문하드웨어', g: '마감재', mk: 'palette', f: [{ cat: 'handle' }] }
    ],
    balcony: [
      { k: 'tile', label: '바닥 타일', g: '마감재', mk: 'palette', f: [{ cat: 'tile' }] },
      { k: 'finish', label: '발코니 특화 마감', g: '마감재', mk: 'palette', f: [{ cat: 'film' }, { cat: 'tile' }] },
      { k: 'cabinet', label: '보조 수납장', g: '가구', mk: 'palette', f: [{ cat: 'furniture_door' }] },
      { k: 'dryer', label: '빨래건조대', g: '수납·설비', mk: 'palette', f: [{ cat: 'electronics', sub: '청소·세탁', kw: '건조대' }] },
      { k: 'drain', label: '배수 및 설비', g: '수납·설비', mk: 'palette', f: [{ cat: 'bath', sub: '욕실 액세서리', exact: true, kw: '트랩|폽업|배수|오수' }, { cat: 'bath', sub: '세면기', exact: true, kw: '트랩|폽업|배수' }, { cat: 'sink', sub: '싱크볼', exact: true, kw: '트랩|폽업|배수' }] },
      /* v40.38 — 발코니도 조명 종류 아래 스위치 · 콘센트를 따로(현관과 같은 규칙). */
      { k: 'wallpad', label: '조명', g: '조명', mk: 'palette', f: [{ cat: 'lighting' }] },
      { k: 'switch', label: '스위치', g: '조명', mk: 'product', f: [{ cat: 'switch' }] },
      { k: 'outlet', label: '콘센트', g: '조명', mk: 'product', f: [{ cat: 'outlet' }] },
      { k: 'p1', label: '제품 1', g: '제품', mk: 'product', f: [] },
      { k: 'p2', label: '제품 2', g: '제품', mk: 'product', f: [] },
      { k: 'p3', label: '제품 3', g: '제품', mk: 'product', f: [] }
    ],
    blank: []
  };
  /* 항목 관리 화면의 공간 탭 — 방은 입구방·중간방·작은방이 같은 구성을 함께 쓴다. */
  var FIN_KINDS = ['entry', 'living', 'kitchen', 'master', 'room', 'bath', 'balcony'];
  var FIN_KIND_LABEL = { entry: '현관', living: '거실', kitchen: '주방', master: '안방',
    room: '방', bath: '욕실', balcony: '발코니', blank: '빈 공간' };
  var FIN_KIND_SPACES = { entry: '현관', living: '거실', kitchen: '주방', master: '안방',
    room: '입구방 · 중간방 · 작은방', bath: '거실욕실 · 안방욕실 · 욕실', balcony: '거실발코니 · 주방발코니 · 발코니' };
  var FIN_SPACE_KIND = { common: 'common', entry: 'entry', living: 'living', kitchen: 'kitchen', master: 'master',
    entrance: 'room', middle: 'room', small: 'room', lbath: 'bath', mbath: 'bath', bath: 'bath',
    kbalcony: 'balcony', lbalcony: 'balcony', mbalcony: 'balcony', balcony: 'balcony' };
  var FIN_TEMPLATE_KIND = { room: 'room', bath: 'bath', balcony: 'balcony', empty: 'blank' };

  function finNormFilter(f){
    if (!f || typeof f !== 'object' || !f.cat) return null;
    /* v40.26 — 관리자 항목 관리·예전 현장에 남은 옛 분류 키(tile_porcelain …)는 지금 키로 읽는다. */
    var out = { cat: matCatKey(f.cat) };
    if (Array.isArray(f.subs) && f.subs.length) out.subs = f.subs.map(String).slice(0, 8);
    else if (f.sub) out.sub = String(f.sub);
    if (f.exact) out.exact = true;
    /* v40.39 — 포인트타일처럼 규격(가장 긴 변)까지 보는 조건. */
    if (f.maxMm) out.maxMm = Number(f.maxMm) || 0;
    if (f.kw) out.kw = String(f.kw);
    if (f.nkw) out.nkw = String(f.nkw);
    /* v40.36 — 예전에 저장된 `손잡이` 조회(관리자 항목 조건 · 예전 현장)는
       방문하드웨어 세부분류 셋 모두를 뜻한다(일반손잡이 · 스탭도어용 · 히든도어용). */
    if (out.cat === 'handle' && out.sub === '손잡이'){
      delete out.sub;
      out.subs = HANDLE_SUBS.slice();
      delete out.exact;
    }
    return out;
  }
  function finKindOfSpace(sp){
    if (!sp) return 'blank';
    if (sp.template && FIN_TEMPLATE_KIND[sp.template]) return FIN_TEMPLATE_KIND[sp.template];
    if (FIN_SPACE_KIND[sp.key]) return FIN_SPACE_KIND[sp.key];
    var t = detectTemplate(sp);
    return FIN_TEMPLATE_KIND[t] || 'blank';
  }
  function finSortedByOrder(list){
    return list.map(function(it, i){ return Object.assign({}, it, { _i: i, order: typeof it.order === 'number' ? it.order : i * 10 }); });
  }
  /* 기본 항목 + 관리자 수정분(이름·그룹·종류·노출·순서·분류 연결) + 추가 항목 */
  function finCatalog(kind){
    var base = finSortedByOrder(FIN_ITEMS[kind] || []);
    var ov = (state.finOver && typeof state.finOver === 'object') ? state.finOver : null;
    var over = (ov && ov.over && typeof ov.over === 'object') ? ov.over : {};
    var add = (ov && Array.isArray(ov.add)) ? ov.add : [];
    var out = [];
    base.forEach(function(it){
      var o = over[kind + '.' + it.k];
      if (o){
        if (o.label) it.label = o.label;
        if (o.g) it.g = o.g;
        if (o.mk) it.mk = o.mk;
        if (o.note !== undefined) it.note = o.note;
        if (typeof o.order === 'number') it.order = o.order;
        if (Array.isArray(o.f)) it.f = o.f.map(finNormFilter).filter(Boolean);
        if (o.on === false) it.on = false;
      }
      if (it.on === undefined) it.on = true;
      it.added = false;
      it.f = (it.f || []).map(finNormFilter).filter(Boolean);
      out.push(it);
    });
    add.forEach(function(a){
      if (!a || a.kind !== kind || !a.k || !a.label) return;
      if (out.some(function(x){ return x.k === a.k; })) return;
      out.push({ k: String(a.k), label: String(a.label), g: String(a.g || '직접 추가'),
        mk: a.mk === 'product' ? 'product' : 'palette', f: (a.f || []).map(finNormFilter).filter(Boolean),
        added: true, on: a.on !== false, order: typeof a.order === 'number' ? a.order : 900, _i: 900 });
    });
    return out;
  }
  /* v40.27 — 예전 현장의 저장된 슬롯 중 지금 기본 목록에 없는 항목(현관 옛 `가구 필름`).
     v40.26 에서는 저장된 레이아웃에 남아 있으면 화면에 되살렸는데, 두산알프하임 현관 `가구`가
     4칸(키큰신발장·하프신발장·팬트리장·가구 필름)으로 보이는 원인이었다.
     v40.27 — 대표 지시로 화면에서는 감춘다(slotsOf 에서 걸러 낸다). 값은 지우지 않고 저장소에 그대로 두어
     예전 현장 데이터를 손대지 않는다. 이 표는 그 값을 이름·분류까지 해석해야 하는 곳을 위한 것이다. */
  var FIN_LEGACY_ITEMS = {
    entry: { furn1: { k: 'furn1', label: '가구 필름', g: '가구', mk: 'palette', f: [{ cat: 'furniture_film' }] } }
  };
  /* v40.27 — 현관의 옛 `가구 필름`(furn1)은 화면에 내보내지 않는다.
     저장된 레이아웃에 남아 있거나, 관리자 항목 목록(Redis)에 옛 값이 남아 있어도 마찬가지다.
     주방의 `가구 필름`(furn1)은 지금도 쓰는 슬롯이라 여기에 넣지 않는다. */
  var FIN_LEGACY_HIDDEN = { entry: { furn1: 1 } };
  function finItemOf(sp, key){
    var list = finCatalog(finKindOfSpace(sp));
    for (var i = 0; i < list.length; i++) if (list[i].k === key) return list[i];
    /* v40.33 — 현장에서 직접 추가한 항목은 현장 저장값(이름·종류·적용 조건)을 그대로 읽는다.
       그래야 추가할 때 붙은 종류(그룹)와 `적용 조건`이 다시 열어도 그대로 보인다. */
    var cst = finSiteCustomItem(sp, key);
    if (cst) return cst;
    var lg = FIN_LEGACY_ITEMS[finKindOfSpace(sp)];
    if (lg && lg[key]){
      var it = Object.assign({}, lg[key]);
      it.f = (it.f || []).map(finNormFilter).filter(Boolean);
      return it;
    }
    return null;
  }
  /* 현장 저장소(site.proposal.layout[공간])에만 있는 `직접 추가` 항목 하나.
     v40.33 — 항목을 더할 때 이름·종류로 만든 `적용 조건`(f)과 종류(g)도 함께 저장되므로 여기서 되살린다. */
  function finSiteCustomItem(sp, key){
    if (!sp || !sp.key || !key) return null;
    var st = currentSite();
    var p = st ? proposalOf(st) : null;
    var lay = (p && p.layout) ? p.layout[sp.key] : null;
    if (!Array.isArray(lay)) return null;
    for (var i = 0; i < lay.length; i++){
      var x = lay[i];
      if (!x || String(x.k) !== String(key) || !x.custom) continue;
      var it = {
        k: String(x.k), label: String(x.label || key), g: String(x.g || '직접 추가'),
        mk: x.kind === 'product' ? 'product' : 'palette',
        custom: true, added: false, on: true,
        order: typeof x.order === 'number' ? x.order : 1900, _i: 1900
      };
      it.f = (Array.isArray(x.f) ? x.f : []).map(finNormFilter).filter(Boolean);
      return it;
    }
    return null;
  }

  /* ================= v40.33 — 항목 이름·종류로 `적용 조건`(자재 분류) 자동 추론 =================
     대표 지시: 항목을 추가하면 그 이름과 연관 있는 적용 조건이 저절로 생겨 3 자재 선택에 걸린다.
       · 먼저 이름을 본다 — 구체적인 낱말이 이긴다(`기둥몰딩` → 몰딩, `걸레받이` → 걸레받이, `도어락` → 도어락).
       · 이름만으로 모르면 그 항목이 놓인 종류(그룹)를 쓴다(`조명` → 조명, `도배` → 벽지).
       · v40.38 — 조명은 조명 자재만 건다(스위치·콘센트는 각자 항목·이름이 맡는다). `간접조명`처럼
         세부 품목이 분명한 이름은 그 세부(간접조명 T5·라인)만 건다.
       · 돌려주는 모양은 finNormFilter 가 읽는 필터 배열({cat, sub, subs, exact, kw})이다. */
  /* v40.38 — `조명` 이름·종류는 조명 자재만 건다. 스위치·콘센트는 각자 항목·이름으로 건다. */
  var FIN_AUTO_LIGHT = [{ cat: 'lighting' }];
  /* 이름 → 적용 조건. 위에서부터 먼저 맞는 것을 쓴다(좀 더 구체적인 낱말을 위에 둔다). */
  var FIN_AUTO_NAMES = [
    [/걸레받이|굽도리|마루굽틀/, [{ cat: 'baseboard' }]],
    /* v40.35 — 기둥몰딩·장식류는 데코몰딩으로 먼저 걸린다(기본 몰딩보다 구체적인 낱말). */
    [/기둥몰딩|장식몰딩|데코몰딩|기둥머리|코너장식|보장식|루바몰딩|액자몰딩|포인트몰딩|사각기둥|원기둥|알판/, [{ cat: 'deco_molding' }]],
    [/몰딩|문선|크라운/, [{ cat: 'molding' }]],
    [/수건걸이|타월바|수건바|타월링/, [{ cat: 'bath', sub: '수건걸이', exact: true }, { cat: 'bath', sub: '욕실 액세서리', exact: true, kw: '수건|타월' }]],
    [/휴지걸이/, [{ cat: 'bath', sub: '휴지걸이', exact: true }, { cat: 'bath', sub: '욕실 액세서리', exact: true, kw: '휴지' }]],
    [/도어락|도어록|디지털키|스마트락|키패드/, [{ cat: 'hardware', sub: '도어락', exact: true }]],
    /* v40.36 — `방문하드웨어`(옛 손잡이): 이름에 히든/스탭(스텝)도어가 있으면 그 세부분류로,
       그 밖에는 방문하드웨어 전체(일반손잡이 포함)를 건다. */
    [/손잡이|핸들|방문하드웨어|문고리/, function(nm){
      if (/히든|hidden/i.test(nm)) return [{ cat: 'handle', sub: '히든도어용', exact: true }];
      if (/스탭도어|스텝도어|스태프도어|staff/i.test(nm)) return [{ cat: 'handle', sub: '스탭도어용', exact: true }];
      return [{ cat: 'handle' }];
    }],
    /* v40.36 — 욕실 `이너솔`(이노솔·바리솔·미러솔)은 SMC 천장재와 따로 건다. */
    [/이너솔|이노솔|바리솔|미러솔|innossol|barrisol|mirrorsol/, [{ cat: 'all', subs: ['이너솔', '이노솔'] }, { cat: 'all', kw: INOSOL_KW }]],
    [/가구필름/, [{ cat: 'furniture_film' }]],
    [/가구도어|가구문/, [{ cat: 'furniture_door' }]],
    [/문틀|도어프레임/, [{ cat: 'door', sub: '문틀', exact: true }]],
    /* v40.36 — 욕실 타일 3분할(대표 지시 #37603): 공간이 욕실이면 이름에 따라 벽·바닥·포인트로 건다.
       다른 공간의 `바닥타일`·`벽타일`은 지금처럼 타일 전체를 건다. */
    [/벽타일|바닥타일|포인트타일/, function(nm, g, sp){
      var bath = /^(bath|lbath|mbath)$/.test(sp) || /욕실/.test(sp);
      if (!bath) return [{ cat: 'tile' }];
      if (/벽타일|벽/.test(nm)) return [{ cat: 'tile', subs: BATH_TILE_SUBS.wall, subLabel: '벽타일' }];
      if (/포인트|모자이크/.test(nm)) return [{ cat: 'tile', subs: BATH_TILE_SUBS.point, maxMm: BATH_TILE_POINT_MAX_MM, subLabel: '포인트타일' }];
      return [{ cat: 'tile', subs: BATH_TILE_SUBS.floor, subLabel: '바닥타일' }];
    }],
    /* v40.36 — 욕실의 파티션(조적파티션·강화유리부스·유리파티션)은 카탈로그 sub_type `파티션` 만.
       현관·거실의 `파티션`은 예전처럼 중문·문짝에서 찾는다. */
    [/파티션|부스/, function(nm, g, sp){
      var bath = /^(bath|lbath|mbath)$/.test(sp) || /욕실/.test(sp) || /파티션/.test(g);
      if (bath) return [{ cat: 'all', sub: '파티션', exact: true }];
      return [{ cat: 'door', sub: '문짝·도어', exact: true, kw: '중문|아치|파티션' }];
    }],
    [/중문|아치|파티션|슬라이딩도어/, [{ cat: 'door', sub: '문짝·도어', exact: true, kw: '중문|아치|파티션' }]],
    [/도어|문짝|히든도어|스텝도어|미닫이|여닫이/, [{ cat: 'door', sub: '문짝·도어', exact: true }]],
    [/타일|포세린|폴리싱|모자이크|디딤석|메트로/, [{ cat: 'tile' }]],
    [/필름|래핑|시트/, [{ cat: 'film' }]],
    [/도배|벽지|실크|합지|천장지/, [{ cat: 'wallpaper' }]],
    [/강마루|원목마루|마루|장판|데코타일|바닥재|바닥/, [{ cat: 'flooring' }]],
    [/인조대리석/, [{ cat: 'countertop', sub: '인조대리석', exact: true }]],
    [/칸스톤/, [{ cat: 'countertop', sub: '칸스톤', exact: true }]],
    [/세라믹|엔지니어드|상판|대리석/, [{ cat: 'countertop' }]],
    [/싱크볼|싱크대볼/, [{ cat: 'sink', sub: '싱크볼', exact: true }]],
    [/샤워기|샤워수전|샤워|슬라이드바/, [{ cat: 'bath', sub: '세면·샤워 수전', exact: true, kw: '샤워|슬라이드' }]],
    /* 수전은 공간에 따라 답이 갈린다(주방 수전 / 욕실 수전). */
    [/수전|수도꼭지|믹서/, function(nm, g, sp){
      var bath = /욕실|세면|샤워|화장실/.test(nm) || /도기·수전|수납·거울/.test(g)
        || sp === 'bath' || sp === 'lbath' || sp === 'mbath';
      var kitchen = /주방|싱크|개수대/.test(nm) || /주방/.test(g) || sp === 'kitchen';
      if (kitchen && !bath) return [{ cat: 'sink', sub: '주방 수전', exact: true }];
      if (bath && !kitchen) return [{ cat: 'bath', sub: '세면·샤워 수전', exact: true }];
      return [{ cat: 'bath', sub: '세면·샤워 수전', exact: true }, { cat: 'sink', sub: '주방 수전', exact: true }];
    }],
    [/양변기|소변기/, [{ cat: 'bath', sub: '양변기', exact: true }]],
    [/비데/, [{ cat: 'bath', sub: '비데', exact: true }]],
    [/세면/, [{ cat: 'bath', sub: '세면기', exact: true }]],
    [/욕실장|거울장/, [{ cat: 'bath', sub: '욕실장·거울', exact: true }]],
    [/거울|유리|은경|흑경|브론즈경|미러/, [{ cat: 'glass_mirror' }, { cat: 'bath', sub: '욕실장·거울', exact: true, kw: '거울|미러' }]],
    [/환풍기|휴젠뜨|환기/, [{ cat: 'bath', sub: '욕실 액세서리', exact: true, kw: '환풍기|휴젠뜨|환기' }, { cat: 'electronics', sub: '공조·환기', kw: '환풍|욕실팬' }]],
    [/배수|트랩|폽업|오수/, [{ cat: 'bath', sub: '욕실 액세서리', exact: true, kw: '트랩|폽업|배수|오수' }, { cat: 'bath', sub: '세면기', exact: true, kw: '트랩|폽업|배수' }, { cat: 'sink', sub: '싱크볼', exact: true, kw: '트랩|폽업|배수' }]],
    [/후드/, [{ cat: 'hood' }]],
    [/인덕션|쿡탑|하이라이트|가스레인지|식기세척기|오븐/, [{ cat: 'smallappliance' }]],
    [/간접조명|간접등|t5|라인조명|코브/, [{ cat: 'lighting', sub: '간접조명(T5·라인)', exact: true }]],
    [/다운라이트|매입등|매입조명|스포트/, [{ cat: 'lighting', sub: '다운라이트(매입등)', exact: true }]],
    [/펜던트|직부등|직부|벽등|브라켓/, [{ cat: 'lighting', sub: '직부·펜던트·벽등', exact: true }]],
    [/센서등|레일등|레일조명|무드등/, [{ cat: 'lighting', sub: '센서등·레일·기타', exact: true }]],
    /* v40.38 — `조명 스위치` 처럼 두 낱말이 겹치는 이름은 스위치·콘센트를 먼저 본다(조명보다 구체적). */
    [/스위치/, [{ cat: 'switch' }]],
    [/콘센트|아울렛|통합수구/, [{ cat: 'outlet' }]],
    [/조명|등기구|전등|램프|led|월패드|wallpad/, FIN_AUTO_LIGHT],
    [/창호|샷시|새시|유리창|미서기|시스템창/, [{ cat: 'window' }]],
    [/줄눈|케라폭시|에폭시/, [{ cat: 'grout' }]],
    [/에어컨/, [{ cat: 'appliance', sub: '시스템에어컨', exact: true }]],
    [/냉장고/, [{ cat: 'appliance', sub: '냉장고·김치냉장고', exact: true }]],
    [/건조대|빨래/, [{ cat: 'electronics', sub: '청소·세탁', kw: '건조대' }]],
    [/커튼박스/, [{ cat: 'wallpaper' }, { cat: 'film' }]],
    [/아트월|포인트월/, [{ cat: 'film' }, { cat: 'tile' }]],
    [/신발장|붙박이|팬트리|수납장|싱크대|주방가구|아일랜드|상부장|하부장|키큰장|드레스룸|화장대|책상|책장|tv장|가구|수납|장식장|서랍장|장롱/, [{ cat: 'furniture_door' }]]
  ];
  /* 종류(그룹) → 적용 조건 — 이름만으로 모를 때 쓰는 2차 폴백. */
  var FIN_AUTO_GROUPS = {
    '가구': [{ cat: 'furniture_door' }],
    '가구 필름': [{ cat: 'furniture_film' }],
    '몰딩/걸레받이': [{ cat: 'molding' }, { cat: 'deco_molding' }, { cat: 'baseboard' }],
    '데코몰딩': [{ cat: 'deco_molding' }],
    '도배': [{ cat: 'wallpaper' }],
    '필름': [{ cat: 'film' }],
    /* v40.40 — `필름` 옆 `마루` 종류. 이름 없이 종류만 골라 더한 항목도 마루 자재를 건다. */
    '마루': [{ cat: 'flooring' }],
    '조명': FIN_AUTO_LIGHT,
    '타일': [{ cat: 'tile' }],
    '유리·거울': [{ cat: 'glass_mirror' }, { cat: 'bath', sub: '욕실장·거울', exact: true, kw: '거울|미러' }],
    '문짝·문틀': [{ cat: 'door' }],
    '도어락/인터폰': [{ cat: 'hardware' }],
    '문·보안': [{ cat: 'door' }, { cat: 'hardware', sub: '도어락', exact: true }],
    '문·창호': [{ cat: 'door' }, { cat: 'window' }],
    '도기·수전': [{ cat: 'bath' }],
    '수납·거울': [{ cat: 'bath' }],
    /* v40.36 — 욕실 `파티션` 종류는 실제 파티션 자재(sub_type `파티션`)만 건다. */
    '파티션': [{ cat: 'all', sub: '파티션', exact: true }],
    '환기·설비': [{ cat: 'bath' }, { cat: 'electronics', sub: '공조·환기' }],
    '마감재': [{ cat: 'wallpaper' }, { cat: 'film' }, { cat: 'tile' }, { cat: 'flooring' }],
    '상판': [{ cat: 'countertop' }],
    '설비·가전': [{ cat: 'sink' }, { cat: 'hood' }, { cat: 'smallappliance' }, { cat: 'appliance' }],
    '액세서리': [{ cat: 'handle' }, { cat: 'kitchen_acc' }],
    /* v40.36 — 옛 그룹 이름(`손잡이·부속`)도 그대로 받는다(예전 현장·항목 관리 저장값). */
    '방문하드웨어': [{ cat: 'handle' }],
    '손잡이·부속': [{ cat: 'handle' }, { cat: 'hardware' }]
  };
  function finAutoFilters(name, groupName, spaceKey){
    var nm = String(name == null ? '' : name).toLowerCase().replace(/\s+/g, '');
    var g = String(groupName == null ? '' : groupName).replace(/\s+/g, ' ').trim();
    var sp = String(spaceKey == null ? '' : spaceKey);
    var base = null;
    if (nm){
      for (var i = 0; i < FIN_AUTO_NAMES.length; i++){
        if (!FIN_AUTO_NAMES[i][0].test(nm)) continue;
        base = FIN_AUTO_NAMES[i][1];
        if (typeof base === 'function') base = base(nm, g, sp);
        break;
      }
    }
    if ((!base || !base.length) && g && FIN_AUTO_GROUPS[g]) base = FIN_AUTO_GROUPS[g];
    return (base || []).map(finNormFilter).filter(Boolean);
  }
  /* 항목에 붙은 자재 분류 — 없으면(또는 연결이 비어 있으면) 전체에서 찾는다고 알린다. */
  function finFiltersOf(sp, key){
    var it = finItemOf(sp, key);
    if (it){
      var fs = it.f || [];
      /* v40.33 — 연결 분류가 비어 있는 항목(직접 추가 · 항목 관리에서 분류를 안 고른 항목)은
         이름과 종류로 `적용 조건`을 그 자리에서 만들어 건다. 예전에 추가해 둔 항목도 함께 살아난다. */
      if (!fs.length && (it.added || it.custom)){
        var auto = finAutoFilters(it.label, it.g, sp ? sp.key : '');
        if (auto.length) return { f: auto, noLink: false, note: it.note || '', label: it.label, g: it.g, auto: true };
      }
      return { f: fs, noLink: !fs.length, note: it.note || '', label: it.label, g: it.g };
    }
    var legacy = slotDefaultFilter(sp.key, key);
    if (legacy && ((legacy.cats && legacy.cats.length) || (legacy.cat && legacy.cat !== 'all'))){
      var cats = legacy.cats && legacy.cats.length ? legacy.cats : [legacy.cat];
      var f = cats.map(function(c){ return finNormFilter({ cat: c, sub: legacy.sub, subs: legacy.subs, exact: legacy.exact, kw: legacy.kw, nkw: legacy.nkw }); }).filter(Boolean);
      return { f: f, noLink: false, note: '', label: '', g: '' };
    }
    return { f: [], noLink: true, note: '', label: '', g: '' };
  }
  function finCatLabel(cat){
    /* v40.36 — `all` 은 분류에 걸지 않는다는 표시(욕실 파티션처럼 sub_type 으로만 거는 항목). */
    if (cat === 'all') return '전체 자재';
    for (var i = 0; i < MAT_CATS.length; i++) if (MAT_CATS[i][0] === cat) return MAT_CATS[i][1];
    return '기타';
  }
  /* `가구필름·도어` · `도어·도어락/인터폰` — 자재 고르기 머리에 붙는 연결 분류 한 줄. */
  function finLinkText(fs){
    var seen = [], out = [];
    (fs || []).forEach(function(f){
      if (seen.indexOf(f.cat) >= 0) return;
      seen.push(f.cat);
      out.push(finCatLabel(f.cat));
    });
    return out.join(' · ');
  }
  function finOffList(p, spaceKey){
    var o = (p && p.itemOff) ? p.itemOff[spaceKey] : null;
    return Array.isArray(o) ? o : [];
  }
  function finGroupOrder(kind){
    var map = {}, n = 0;
    (FIN_ITEMS[kind] || []).forEach(function(it){
      var g = it.g || '기타';
      if (map[g] === undefined) map[g] = n++;
    });
    return map;
  }
  /* 공간 하나의 항목 줄을 그룹으로 나눠 돌려준다 — 화면·개수·상태가 모두 이 한 곳에서 나온다. */
  function finSpaceGroups(p, sp){
    var items = slotsOf(p, sp);
    var gorder = finGroupOrder(finKindOfSpace(sp));
    /* v40.35 — 공간 화면에서 바꾼 종류 이름(g)은 그 공간 저장값(layout)에만 적힌다.
       같은 종류(방·욕실 등)의 다른 공간까지 함께 바뀌지 않게 하기 위해서다(대표 지시). */
    var lay = (p && p.layout) ? p.layout[sp.key] : null;
    var gOverride = {};
    if (Array.isArray(lay)){
      for (var li = 0; li < lay.length; li++){
        var le = lay[li];
        if (le && le.k && le.g) gOverride[String(le.k)] = String(le.g);
      }
    }
    var groups = [], gmap = {};
    for (var i = 0; i < items.length; i++){
      var it = items[i];
      var def = finItemOf(sp, it[0]);
      var gname = gOverride[it[0]] || (def ? (def.g || '기타') : '직접 추가');
      var g = gmap[gname];
      if (!g){
        g = { name: gname, rows: [], n: 0, done: 0, todo: 0, empty: 0,
          rank: gorder[gname] === undefined ? 99 : gorder[gname] };
        gmap[gname] = g;
        groups.push(g);
      }
      var v = propSlotOf(p, sp.key, it[0]);
      var st = !v ? 'empty' : (v.status === 'todo' ? 'todo' : 'fixed');
      g.rows.push({ k: it[0], label: it[1], mk: it[2], custom: !!it[3], def: def || null,
        v: v, st: st, ord: def ? def.order : (2000 + i) });
      g.n++;
      if (st === 'fixed') g.done++;
      else if (st === 'todo') g.todo++;
      else g.empty++;
    }
    groups.forEach(function(g){
      g.rows.sort(function(a, b){ return (a.ord || 0) - (b.ord || 0); });
    });
    groups.sort(function(a, b){ return a.rank - b.rank; });
    return groups;
  }

  function propSpaceOf(key){
    var list = spacesOf(proposalOf(currentSite()));
    for (var i = 0; i < list.length; i++) if (list[i].key === key) return list[i];
    return spaceDefOf(key);
  }
  function propSlotDef(spaceKey, itemKey){
    var sp = propSpaceOf(spaceKey);
    if (!sp) return null;
    var slots = slotsOf(proposalOf(currentSite()), sp);
    for (var i = 0; i < slots.length; i++) if (slots[i][0] === itemKey) return { space: sp, label: slots[i][1], kind: slots[i][2] === 'product' ? 'product' : 'palette' };
    return null;
  }
  function propSlotKey(spaceKey, itemKey){ return spaceKey + '.' + itemKey; }

  /* ---------- v38.11 — 구역 슬롯 구성(이름 수정·삭제·추가) ----------
     저장은 site.proposal.layout[공간] = [{ k, label, kind, custom }].
     저장된 구성이 없으면 PROP_SPACES 의 기본 슬롯을 그대로 쓴다(현장마다 따로). */
  function slotsBaseOf(p, sp){
    var l = p && p.layout ? p.layout[sp.key] : null;
    if (Array.isArray(l) && l.length){
      return l.filter(function(x){ return x && x.k; }).map(function(x){
        return [String(x.k), String(x.label || x.k), x.kind === 'product' ? 'product' : 'palette', x.custom ? 1 : 0, x.renamed ? 1 : 0];
      });
    }
    return sp.palette.map(function(a){ return [a[0], a[1], 'palette', 0, 0]; })
      .concat((sp.products || []).map(function(a){ return [a[0], a[1], 'product', 0, 0]; }));
  }
  /* v38.19 — 저장된 구성(현장별)에 아직 없는 새 기본 항목을 뒤에 붙인다.
     현장에서 지운 항목(p.itemOff)과 관리자가 숨긴 항목(on:false)은 붙이지 않는다.
     저장 구조는 그대로다 — 새 항목의 자재도 site.proposal.slots['공간.항목'] 한 곳에 들어간다. */
  function slotsOf(p, sp){
    var base = slotsBaseOf(p, sp);
    var off = finOffList(p, sp.key);
    var cat = finCatalog(finKindOfSpace(sp));
    var legacyHidden = FIN_LEGACY_HIDDEN[finKindOfSpace(sp)] || null;
    var hidden = {}, seen = {}, out = [];
    cat.forEach(function(it){ if (it.on === false && it.k) hidden[it.k] = 1; });
    var defs = {};
    cat.forEach(function(it){ if (it.k) defs[it.k] = it; });
    base.forEach(function(x){
      var k = String(x[0]);
      seen[k] = 1;
      /* v40.27 — 지금 기본 목록에 없는 옛 슬롯(현관 옛 `가구 필름` 등)은 화면에 내보내지 않는다.
         관리자 항목 목록에 옛 키가 다시 들어와도 마찬가지다. 현장에서 직접 추가한 항목(x[3]=custom)만 예외다. */
      if (!x[3] && ((legacyHidden && legacyHidden[k]) || !defs[k])) return;
      if (hidden[k] || off.indexOf(k) >= 0) return;
      /* 관리자가 이름·종류를 바꾼 항목은 저장된 구성보다 그 값을 먼저 따른다.
         현장에서 직접 이름을 바꾼 항목(x[4]=renamed)만 현장 이름을 그대로 쓴다. */
      var d = defs[k];
      if (d && !x[4]){ out.push([k, d.label, d.mk === 'product' ? 'product' : 'palette', x[3], 0]); return; }
      out.push(x);
    });
    cat.forEach(function(it){
      if (it.on === false || !it.k) return;
      if (legacyHidden && legacyHidden[it.k]) return;
      if (seen[it.k]) return;
      if (off.indexOf(it.k) >= 0) return;
      out.push([it.k, it.label, it.mk === 'product' ? 'product' : 'palette', it.added ? 1 : 0, 0]);
    });
    return out;
  }
  function slotsPaletteOf(p, sp){ return slotsOf(p, sp).filter(function(x){ return x[2] !== 'product'; }); }
  function slotsProductsOf(p, sp){ return slotsOf(p, sp).filter(function(x){ return x[2] === 'product'; }); }
  function ensureLayout(p, sp){
    if (!Array.isArray(p.layout[sp.key]) || !p.layout[sp.key].length){
      p.layout[sp.key] = slotsOf(p, sp).map(function(x){
        return { k: x[0], label: x[1], kind: x[2], custom: !!x[3], renamed: !!x[4] };
      });
    }
    return p.layout[sp.key];
  }

  /* ---------- 자재 정규화 · 검색 ---------- */
  function matCatLabel(key){
    if (!key) return '기타';
    /* `tile_porcelain|tile_ceramic|…` 처럼 묶인 값은 합쳐진 분류 이름 하나로 보여 준다. */
    var parts = String(key).split('|').filter(Boolean);
    if (parts.length > 1){
      var g0 = matCatGroupKey(parts[0]);
      var same = g0 && parts.every(function(p){ return matCatGroupKey(p) === g0; });
      if (same && MAT_GROUPS[g0]) return MAT_GROUPS[g0].label;
    }
    if (MAT_GROUPS[key]) return MAT_GROUPS[key].label;
    var key0 = matCatKey(key);
    if (key0 !== key) return matCatLabel(key0);
    for (var i = 0; i < MAT_CATS.length; i++) if (MAT_CATS[i][0] === key) return MAT_CATS[i][1];
    return '기타';
  }
  /* v39.90 — 검색용 정규화(소문자 · 한글/영문/숫자만). 카탈로그에서 뺀 search_* 를 여기서 다시 만든다.
     scripts/slim-catalog.mjs 의 matNorm 과 같은 규칙이어야 한다. */
  function matNorm(s){
    return String(s == null ? '' : s).toLowerCase().replace(/[^0-9a-z가-힣]/g, '');
  }
  function normMat(raw, custom){
    if (!raw || typeof raw !== 'object') return null;
    /* v40.26 — 카탈로그·관리자 수정분에 남은 옛 타일 분류는 `tile` 하나로 읽는다. */
    var cat = matCatKey(raw.category);
    /* v40.35 — 몰딩 속 기둥몰딩·장식류는 화면에서 `데코몰딩` 분류로 따로 보여 준다. */
    if (cat === 'molding' && matIsDecoMolding(raw)) cat = 'deco_molding';
    var m = {
      id: String(raw.id || ''),
      category: cat,
      categoryLabel: String(raw.category_label || raw.categoryLabel || (cat ? matCatLabel(cat) : '')),
      subType: cat === 'deco_molding' ? '데코몰딩' : String(raw.sub_type || raw.subType || ''),
      series: String(raw.series || ''),
      brand: String(raw.brand || ''),
      name: String(raw.name || ''),
      model: String(raw.model || ''),
      spec: String(raw.spec || ''),
      /* v40.12 — 수입/국산 구분(전기·스위치·조명 카탈로그의 origin 필드). */
      origin: String(raw.origin || raw.originLabel || ''),
      country: String(raw.country || raw.made_in || raw.madeIn || ''),
      /* v39.83 — 타일 규격·두께(카탈로그에 채워 둔 값). 없으면 화면이 스펙 글자에서 읽는다. */
      sizeTag: String(raw.size_tag || raw.sizeTag || ''),
      thickness: String(raw.thickness || ''),
      color: String(raw.color_hex || raw.color || ''),
      image: String(raw.image || raw.image_url || raw.thumb || ''),
      note: String(raw.note || ''),
      source: String(raw.source_url || raw.sourceUrl || ''),
      custom: !!custom
    };
    /* v38.10 — 다나와 인기순위·리뷰 수. 없으면 0으로 두고 화면에서 절대 `인기`를 붙이지 않는다. */
    var pop = parseInt(raw.pop_rank, 10);
    var rev = parseInt(raw.review_count, 10);
    m.pop = (isFinite(pop) && pop > 0) ? pop : 0;
    m.reviews = (isFinite(rev) && rev > 0) ? rev : 0;
    m.popSource = String(raw.pop_source || raw.popSource || '');
    /* v40.32 — 네이버 쇼핑 리뷰 많은 순 인기 1·2·3위(대표 지시). 실제 조회로 확인된 값만 넣는다. */
    var pr = parseInt(raw.popular_rank || raw.popularRank, 10);
    m.popularRank = (isFinite(pr) && pr >= 1 && pr <= 3) ? pr : 0;
    var prv = parseInt(raw.popular_reviews || raw.popularReviews, 10);
    m.popularReviews = (isFinite(prv) && prv > 0) ? prv : 0;
    /* v38.17 — 마감재 DB 2.1 품질·검수 필드. 관리자 오버라이드가 있으면 이미 합쳐진 raw 가 들어온다. */
    m.colorName = String(raw.color_name || raw.colorName || '');
    /* v39.90 — 기본 카탈로그는 '검수대기' 를 파일에서 빼 두었다(직접 추가분은 예전처럼 빈 값). */
    m.reviewStatus = String(raw.review_status || raw.reviewStatus || (custom ? '' : '검수대기'));
    m.reviewNote = String(raw.review_note || raw.reviewNote || '');
    m.dupStatus = String(raw.dup_status || raw.dupStatus || (custom ? '' : '후보 없음'));
    m.dupKey = String(raw.dup_key || raw.dupKey || '');
    m.dupType = String(raw.dup_type || raw.dupType || '');
    m.dupNote = String(raw.dup_note || raw.dupNote || '');
    m.dupGroup = parseInt(raw.dup_group_size, 10) || 0;
    m.imgStatus = String(raw.img_status || raw.imgStatus || (m.image ? '보유' : '누락'));
    m.sourceStatus = String(raw.source_status || raw.sourceStatus || (m.source ? '보유' : '누락'));
    m.specStatus = String(raw.spec_status || raw.specStatus || (m.spec ? '보유' : '누락'));
    m.codeStatus = String(raw.code_status || raw.codeStatus || (m.model ? '보유' : '누락'));
    m.seriesStatus = String(raw.series_status || raw.seriesStatus || (m.series ? '보유' : '누락'));
    m.sBrand = String(raw.search_brand || raw.sBrand || (custom ? '' : matNorm(m.brand)));
    m.sName = String(raw.search_name || raw.sName || (custom ? '' : matNorm(m.name)));
    m.sCode = String(raw.search_code || raw.sCode || (custom ? '' : matNorm(m.model)));
    var comp = Number(raw.completeness);
    m.completeness = isFinite(comp) ? Math.max(0, Math.min(1, comp)) : 0;
    m.disabled = !!raw.disabled;
    m.override = !!raw._override;
    /* v38.32 — DB 3.0 검증 상태와 자산 플래그(부자재·공용/광고 링크·광고 이미지).
       · 검증 완료 / 유통 확인 — 상세 화면의 단정한 상태 배지
       · sub_material — 자재 고르기에서 본자재 뒤로 보내고 `부자재`로 표시
       · source_generic_page · source_ad_link — 상세의 `공식 출처` 버튼을 숨긴다(허탕 방지)
       · image_ad_or_logo — 제품 사진 대신 색·분류 스와치를 보여 준다 */
    m.verifyStatus = String(raw.verify_status || raw.verifyStatus || '');
    m.verifyReason = String(raw.verify_reason || raw.verifyReason || '');
    /* v39.90 — 검증(사실 확인)과 검수(제안서 노출 승인)를 다른 축으로 읽는다.
       · verifyStatus — 공식 출처·모델·규격·이미지·출처 응답을 확인한 정도
       · inspectionStatus — 고객 제안서에 써도 된다고 승인된 상태(검수완료/검수대기/검수보류)
       · proposalOk — 제안서 슬롯에 넣을 수 있는지. 카탈로그의 proposal_ok 를 그대로 쓰고,
         값이 없으면 inspectionStatus 로 계산한다. 명시적 false(전구·유리 패널 같은 부속 13종)는
         검수완료여도 제안서에 넣지 않는다. */
    m.inspectionStatus = String(raw.inspection_status || raw.inspectionStatus || '검수대기');
    m.inspectionBasis = String(raw.inspection_basis || raw.inspectionBasis || '');
    m.verifyScore = parseInt(raw.verify_score, 10) || 0;
    m.sourceHttp = String(raw.source_http || '');
    m.sellStatus = String(raw.sell_status || '');
    m.proposalOk = (raw.proposal_ok === false || raw.proposal_ok === 'false')
      ? false
      : ((raw.proposal_ok === true || raw.proposal_ok === 'true') ? true : (m.inspectionStatus === '검수완료'));
    /* 직접 추가한 자재는 사장님이 직접 넣은 것이므로 검수 완료로 본다. */
    if (custom){ m.proposalOk = true; m.inspectionStatus = '검수완료'; if (!m.inspectionBasis) m.inspectionBasis = '직접 추가'; }
    m.flags = Array.isArray(raw.asset_flags) ? raw.asset_flags : [];
    m.subMat = m.flags.indexOf('sub_material') >= 0;
    m.srcBad = m.flags.indexOf('source_generic_page') >= 0 || m.flags.indexOf('source_ad_link') >= 0;
    if (m.flags.indexOf('image_ad_or_logo') >= 0) m.image = '';
    if (!m.brand && !m.name && !m.model) return null;
    /* v39.78 — 카탈로그가 `가구필름·도어` 한 덩어리여도 화면에서는 제품마다
       `가구도어` / `가구필름` 으로 나눠 보여 준다(카탈로그 파일은 건드리지 않는다). */
    if (m.category === 'furniture_film'){
      m.categoryLabel = /도어/.test(m.subType) ? '가구도어' : '가구필름';
    }
    /* v40.36 — 방문하드웨어는 이름으로 일반손잡이 · 스탭도어용 · 히든도어용을 갈라 낸다. */
    if (m.category === 'handle') m.subType = matHandleSub(m);
    /* 검색·정렬용 글자 — 1만 3천 종을 검색어마다 다시 만들지 않고 한 번만 만들어 둔다.
       2.1 정규화 키(search_brand·search_name·search_code)와 색상명·시리즈·규격까지 담고,
       띄어쓰기·하이픈을 뺀 사본(_hayz)도 둔다 — `PR00201` 로 `PR002-01` 을 찾는다. */
    m._hay = [m.brand, m.name, m.model, m.spec, m.categoryLabel, m.subType, m.series, m.note, m.colorName,
      m.origin, m.country,
      m.sBrand, m.sName, m.sCode, String(raw.model || '').replace(/[-\s_\/]/g, '')].join(' ').toLowerCase();
    m._hayz = m._hay.replace(/[\s\-_\/\.\(\)\[\],·]/g, '');
    m._name = String(m.name || m.model || '').toLowerCase();
    return m;
  }
  /* 사진 — 앱에 올린 사진 id(32자)면 /api/photo 로, http 주소면 그대로. */
  function matImageSrc(v){
    var s = String(v == null ? '' : v).trim();
    if (!s) return '';
    if (/^https?:\/\//i.test(s)) return s;
    /* v40.14 — 앱이 함께 담은 자재 사진(외부 핫링크를 막는 사이트) */
    if (s.charAt(0) === '/') return s;
    if (/^[0-9a-f-]{20,64}$/i.test(s)) return '/api/photo?id=' + s;
    return '';
  }
  function matTitle(m){
    if (!m) return '';
    return [m.brand, m.name].filter(Boolean).join(' ') || m.model || '';
  }
  /* 대표 색이 어두우면 그 위 글자를 흰색으로 — 갈색 필름·검정 도어 위에서도 읽히게. */
  function isDarkColor(hex){
    var h = String(hex || '').replace('#', '');
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    if (!/^[0-9a-fA-F]{6}$/.test(h)) return false;
    var r = parseInt(h.slice(0, 2), 16), g = parseInt(h.slice(2, 4), 16), b = parseInt(h.slice(4, 6), 16);
    return (0.299 * r + 0.587 * g + 0.114 * b) < 150;
  }
  function matSwatchHTML(m, cls, previewId){
    var k = cls || 'mat-sw';
    var hook = previewId ? ' data-act="mat-preview" data-id="' + esc(previewId) + '"' : '';
    var src = m ? matImageSrc(m.image) : '';
    var color = m ? String(m.color || '') : '';
    var hex = (color && /^#[0-9a-fA-F]{3,8}$/.test(color)) ? color : '';
    var fb = m && m.categoryLabel ? esc(m.categoryLabel.slice(0, 2)) : '—';
    var style = hex ? ' style="background:' + esc(hex) + ';color:' + (isDarkColor(hex) ? '#FFFFFF' : '#413E38') + '"' : '';
    /* 사진이 안 열려도 깨진 아이콘 대신 색 스와치·글자가 보인다(아래 형제 레이어). */
    return '<span class="' + k + ' imgbox' + (src ? '' : ' noimg') + '"' + hook + style + '>'
      + '<span class="sw-fb">' + fb + '</span>'
      + (src ? '<img src="' + esc(src) + '" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">' : '')
      + '</span>';
  }
  /* 큰 사진 카드(그리드) — 브랜드 · 제품명 2줄 · 모델/규격 1줄. */
  /* 인기 표기 — pop_rank(다나와 순위)가 있는 자재만. `인기` 뱃지에 순위를 붙이고, 20위 밖은 숫자를 접는다. */
  function matPopBadge(m){
    if (!m || !m.pop) return '';
    return '인기' + (m.pop <= 20 ? ' ' + m.pop + '위' : '');
  }
  function matReviewText(n){
    try { return Number(n).toLocaleString('ko-KR'); } catch(e){ return String(n); }
  }
  function matPopSourceLine(m){
    var src = String((m && m.popSource) || '').replace(/\s*\(검색어:\s*([^)]*)\)\s*/, ' · $1').trim();
    var parts = [src || '다나와'];      /* 출처는 무엇이든 남긴다 */
    if (m.pop) parts.push('인기 ' + m.pop + '위');
    if (m.reviews) parts.push('리뷰 ' + matReviewText(m.reviews) + '건');
    return parts.join(' · ');
  }
  function matHay(m){
    return m._hay || [m.brand, m.name, m.model, m.spec, m.categoryLabel, m.subType, m.series, m.note].join(' ').toLowerCase();
  }
  /* 검색어 한 줄 — 띄어쓰기·하이픈을 뺀 사본으로도 맞춰 본다(`PR00201` → `PR002-01`).
     v40 — 13,277건마다 검색어를 다시 나누지 않도록 마지막 검색어의 토큰을 기억한다. */
  var matQueryCache = { q: '\u0000', toks: [] };
  function matQueryTokens(q){
    var key = String(q == null ? '' : q);
    if (matQueryCache.q === key) return matQueryCache.toks;
    var raw = key.toLowerCase().split(/\s+/).filter(Boolean);
    var toks = [];
    for (var i = 0; i < raw.length; i++){
      toks.push({ t: raw[i], z: raw[i].replace(/[\s\-_\/\.\(\)\[\],·]/g, '') });
    }
    matQueryCache = { q: key, toks: toks };
    return toks;
  }
  function matQueryMatch(m, q){
    var toks = matQueryTokens(q);
    if (!toks.length) return true;
    var hay = m._hay || matHay(m);
    var hayz = m._hayz || hay.replace(/[\s\-_\/\.\(\)\[\],·]/g, '');
    for (var i = 0; i < toks.length; i++){
      if (hay.indexOf(toks[i].t) >= 0) continue;
      if (toks[i].z && hayz.indexOf(toks[i].z) >= 0) continue;
      return false;
    }
    return true;
  }
  /* 정렬 — 기본 `인기순`: 근거 있는 순위(1위부터) → 리뷰 많은 순 → 사진 있는 제품 → 이름순.
     `이름순`은 사진·인기와 무관하게 이름 가나다순. `none`은 브랜드 칩 집계용(정렬 생략). */
  var MAT_COLL = (typeof Intl !== 'undefined' && Intl.Collator) ? new Intl.Collator('ko') : null;
  function matNameCmp(a, b){
    var x = a._name || '', y = b._name || '';
    return MAT_COLL ? MAT_COLL.compare(x, y) : (x < y ? -1 : (x > y ? 1 : 0));
  }
  function matTier(m){ return m.pop ? 0 : ((m.reviews || 0) >= 10 ? 1 : 2); }
  /* v40.26 — 같은 브랜드끼리 붙여 보여 줄 분류(대표 지시: `도배는 도배, 같은 브랜드끼리는 묶고`).
     목록이 그 분류 하나로 차 있을 때만 브랜드 단위로 이어 세운다(다른 분류 정렬은 그대로). */
  var MAT_BRAND_GROUP = { wallpaper: 1 };
  /* 같은 회사를 다르게 적은 브랜드 이름 — 묶어 세울 때만 같은 이름으로 본다(카탈로그 값은 그대로). */
  var MAT_BRAND_SAME = { '신한벽지(KCC)': '신한벽지' };
  function matBrandKey(b){
    var s = String(b == null ? '' : b);
    return MAT_BRAND_SAME[s] || s;
  }
  function matBrandGrouped(list){
    if (!list || list.length < 2) return false;
    var c0 = list[0] && list[0].category;
    if (!c0 || !MAT_BRAND_GROUP[c0]) return false;
    for (var i = 1; i < list.length; i++) if (!list[i] || list[i].category !== c0) return false;
    return true;
  }
  function matSortRows(out, mode){
    if (mode === 'none') return out;
    var byBrand = matBrandGrouped(out);
    var brandRank = null;
    if (byBrand && mode !== 'name'){
      /* 건수가 많은 브랜드부터 차례로 — 같은 브랜드가 끊기지 않게 브랜드 단위로 이어 세운다. */
      var cnt = {}, keys = [];
      for (var i = 0; i < out.length; i++){
        var kb = matBrandKey(out[i].brand);
        if (!has(cnt, kb)){ cnt[kb] = 0; keys.push(kb); }
        cnt[kb]++;
      }
      keys.sort(function(a, b){ return (cnt[b] - cnt[a]) || (MAT_COLL ? MAT_COLL.compare(a, b) : (a < b ? -1 : 1)); });
      brandRank = {};
      for (var j = 0; j < keys.length; j++) brandRank[keys[j]] = j;
    }
    out.sort(function(a, b){
      /* 내가 직접 넣은 자재는 항상 맨 앞 — 방금 추가한 자재를 찾아 헤매지 않게. */
      if (!!a.custom !== !!b.custom) return a.custom ? -1 : 1;
      /* v38.32 — 부자재(몰딩·걸레받이·경첩)는 본자재 뒤로. 이름순 정렬에서는 섞지 않는다. */
      if (!!a.subMat !== !!b.subMat) return a.subMat ? 1 : -1;
      /* 브랜드 묶음 분류(도배)는 브랜드가 끊기지 않게 먼저 브랜드로 세운다. */
      if (brandRank){
        var ra = brandRank[matBrandKey(a.brand)], rb = brandRank[matBrandKey(b.brand)];
        if (ra !== rb) return ra - rb;
      }
      /* v40.32 — 같은 브랜드 안에서 네이버 인기 1·2·3위를 먼저 세운다. */
      if (mode !== 'name' && (a.popularRank || b.popularRank)
        && matBrandKey(a.brand) === matBrandKey(b.brand)){
        var pa = a.popularRank || 99, pb = b.popularRank || 99;
        if (pa !== pb) return pa - pb;
      }
      if (mode !== 'name'){
        var ta = matTier(a), tb = matTier(b);
        if (ta !== tb) return ta - tb;
        if (ta === 0 && a.pop !== b.pop) return a.pop - b.pop;
        if (ta < 2 && (a.reviews || 0) !== (b.reviews || 0)) return (b.reviews || 0) - (a.reviews || 0);
      }
      if (mode !== 'name' && (a.image ? 0 : 1) !== (b.image ? 0 : 1)) return (a.image ? 0 : 1) - (b.image ? 0 : 1);
      return matNameCmp(a, b) || (a.id < b.id ? -1 : (a.id > b.id ? 1 : 0));
    });
    return out;
  }
  /* v39.83 — 한 조건에 여러 값(OR)을 담을 수 있다. 값은 `|` 로 잇는다. */
  function matSelVals(v){
    if (Array.isArray(v)) return v.filter(Boolean).map(String);
    return String(v == null ? '' : v).split('|').filter(Boolean);
  }
  function matFilter(list, q, cat, brand, sub, exactSub, subs, sortMode, series){
    var out = [];
    var tokens = String(q || '').toLowerCase().split(/\s+/).filter(Boolean);
    var cats = matSelVals(cat).filter(function(x){ return x !== 'all'; });
    var brands = matSelVals(brand);
    var seriesList = matSelVals(series);
    var subList = matSelVals(sub);
    for (var i = 0; i < list.length; i++){
      var m = list[i];
      if (cats.length && cats.indexOf(m.category) < 0) continue;
      if (brands.length && brands.indexOf(m.brand) < 0) continue;
      if (seriesList.length && seriesList.indexOf(m.series || '') < 0) continue;
      if (Array.isArray(subs) && subs.length){
        var hit = false;
        for (var si = 0; si < subs.length; si++) if (String(m.subType || '') === subs[si]){ hit = true; break; }
        if (!hit) continue;
      } else if (subList.length){
        var st = String(m.subType || '').toLowerCase(), sh = false;
        for (var sj = 0; sj < subList.length; sj++){
          var sv = String(subList[sj]).toLowerCase();
          if (exactSub ? st === sv : st.indexOf(sv) >= 0){ sh = true; break; }
        }
        if (!sh) continue;
      }
      if (tokens.length){
        var hay = matHay(m);
        var hayz = m._hayz || hay.replace(/[\s\-_\/\.\(\)\[\],·]/g, '');
        var miss = false;
        for (var t = 0; t < tokens.length; t++){
          if (hay.indexOf(tokens[t]) >= 0) continue;
          var tz = tokens[t].replace(/[\s\-_\/\.\(\)\[\],·]/g, '');
          if (tz && hayz.indexOf(tz) >= 0) continue;
          miss = true; break;
        }
        if (miss) continue;
      }
      out.push(m);
    }
    return matSortRows(out, sortMode || 'pop');
  }

  /* 지금 걸러진 목록에서 많이 나오는 브랜드 — 시트의 빠른 브랜드 칩. */
  function topBrands(list, limit){
    var count = {}, order = [];
    for (var i = 0; i < list.length; i++){
      var b = list[i].brand;
      if (!b) continue;
      if (!has(count, b)){ count[b] = 0; order.push(b); }
      count[b]++;
    }
    order.sort(function(a, b){ return count[b] - count[a] || a.localeCompare(b, 'ko'); });
    return order.slice(0, limit || 6);
  }

  /* ---------- 카탈로그 · 직접 추가분 불러오기 ---------- */
  function readMatCache(){
    try {
      var raw = localStorage.getItem(MAT_CACHE_KEY);
      var list = raw ? JSON.parse(raw) : [];
      return Array.isArray(list) ? list.map(function(x){ return normMat(x, true); }).filter(Boolean) : [];
    } catch(e){ return []; }
  }
  function writeMatCache(list){
    try { localStorage.setItem(MAT_CACHE_KEY, JSON.stringify(list || [])); } catch(e){}
  }
  function matAll(){
    var custom = Array.isArray(state.matCustom) ? state.matCustom : [];
    var base = Array.isArray(state.matBase) ? state.matBase : [];
    if (state.matAllCache && state.matAllCache.n === custom.length + base.length) return state.matAllCache.list;
    var out = [];
    for (var i = 0; i < custom.length; i++) out.push(custom[i]);
    for (var j = 0; j < base.length; j++) out.push(base[j]);
    state.matAllCache = { n: out.length, list: out };
    return out;
  }
  function matById(id){
    if (!id) return null;
    var all = matAll();
    /* v40 — 13,277건 선형 탐색 대신 id 표를 한 번 만들어 둔다(마감재 줄·상세가 여러 번 찾는다). */
    if (!state.matIdIndex || state.matIdIndex.n !== all.length
      || state.matIdIndexVer !== (state.matDataVer || 0)){
      var idx = {};
      for (var i = 0; i < all.length; i++) idx[all[i].id] = all[i];
      state.matIdIndex = { n: all.length, idx: idx };
      state.matIdIndexVer = state.matDataVer || 0;
    }
    return state.matIdIndex.idx[id] || null;
  }
  /* v40.36 — 후드에 LG 는 쓰지 않는다(대표 지시 #37603 `해당 후드에서 lg삭제`).
     카탈로그에 LG 후드가 섞여 들어와도 자재 목록 · 브랜드 칩 · 조건 필터 · 추천 브랜드 · 검색 어디에도
     세우지 않는다. 다른 분류의 LG 제품은 그대로 둔다. */
  var MAT_HIDE_BRANDS = {
    hood: /^(lg|lge|lg전자|lgelectronics|엘지|엘지전자)$/
  };
  function matBrandHidden(m){
    if (!m) return false;
    var re = MAT_HIDE_BRANDS[m.category];
    if (!re) return false;
    return re.test(String(m.brand || '').toLowerCase().replace(/\s+/g, ''));
  }
  /* v38.17 — 기본 카탈로그 13,277종 위에 관리자 오버라이드(수정·검수상태·비활성)를 합친다.
     오버라이드는 Redis `hhauz:materials-overrides` (id → 바뀐 필드만). 원본 파일은 그대로 둔다. */
  function matApplyOverrides(){
    state.matDataVer = (state.matDataVer || 0) + 1;
    state.matRowsMemo = null;
    var arr = Array.isArray(state.matRawBase) ? state.matRawBase : [];
    var ovr = (state.matOverrides && typeof state.matOverrides === 'object') ? state.matOverrides : {};
    state.matBase = arr.map(function(x){
      var o = ovr[x.id];
      return normMat(o ? Object.assign({}, x, o, { _override: true }) : x, false);
    }).filter(Boolean).filter(function(m){ return !matBrandHidden(m); });
    state.matAllCache = null;
  }
  function loadMaterials(force){
    if (state.matLoaded && !force) return Promise.resolve();
    if (state.matLoading) return state.matLoading;
    if (!Array.isArray(state.matCustom)) state.matCustom = readMatCache();
    state.matLoading = (async function(){
      /* 기본 카탈로그 — 정적 파일. 1만 3천 종이라도 Redis 를 쓰지 않는다.
         v38.17 — `no-store` 를 걷어 브라우저·서비스워커 캐시가 정상 동작하게 한다(판 번호로 무효화). */
      try {
        var res = await fetch(MAT_JSON_URL);
        if (res && res.ok){
          var data = await res.json();
          var arr = Array.isArray(data) ? data : ((data && Array.isArray(data.items)) ? data.items : []);
          state.matRawBase = arr;
          matApplyOverrides();
        } else {
          state.matBase = Array.isArray(state.matBase) ? state.matBase : [];
        }
      } catch(e){
        state.matBase = Array.isArray(state.matBase) ? state.matBase : [];
      }
      /* 직접 추가분 + 기본 카탈로그 관리자 오버라이드 — 작은 Redis 키(관리자만).
         실패하면 이 기기에 남은 사본을 쓴다. */
      if (state.canEdit && state.token){
        try {
          var r2 = await fetch('/api/materials', {
            headers: { 'Authorization': 'Bearer ' + state.token }, cache: 'no-store'
          });
          var b2 = null;
          try { b2 = await r2.json(); } catch(e){}
          if (r2.ok && b2 && b2.ok && Array.isArray(b2.materials)){
            state.matCustom = b2.materials.map(function(x){ return normMat(x, true); }).filter(Boolean);
            state.matAllCache = null;
            writeMatCache(state.matCustom);
          }
          if (r2.ok && b2 && b2.ok && b2.overrides && typeof b2.overrides === 'object'){
            state.matOverrides = b2.overrides;
            matApplyOverrides();
          }
        } catch(e){}
      }
      state.matLoaded = true;
      state.matLoading = null;
    })();
    return state.matLoading;
  }

  /* ---------- v38.19 관리자 항목 구성(Redis hhauz:finish-items) ----------
     기본 카탈로그는 앱 코드에 있고, 여기에는 관리자가 바꾼 것만 담긴다.
     못 받아 와도 기본값으로 화면은 그대로 뜬다(저장만 잠긴다). */
  function loadFinishOver(force){
    if (state.finOverLoaded && !force) return Promise.resolve();
    if (state.finOverLoading) return state.finOverLoading;
    if (!state.canEdit || !state.token) return Promise.resolve();
    state.finOverLoading = (async function(){
      try {
        var r = await fetch('/api/finish-items', { headers: { 'Authorization': 'Bearer ' + state.token }, cache: 'no-store' });
        var b = null;
        try { b = await r.json(); } catch(e){}
        if (r.ok && b && b.ok){
          state.finOver = { over: (b.over && typeof b.over === 'object') ? b.over : {},
            add: Array.isArray(b.add) ? b.add : [] };
          state.finOverLoaded = true;
        }
      } catch(e){}
      state.finOverLoading = null;
    })();
    return state.finOverLoading;
  }
  function saveFinishOver(action, payload){
    if (!state.canEdit || !state.token) return Promise.reject(new Error('관리자만 바꿀 수 있어요'));
    var body = Object.assign({ action: action }, payload || {});
    return fetch('/api/finish-items', {
      method: 'POST',
      headers: { 'Authorization': 'Bearer ' + state.token, 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    }).then(function(r){
      return r.json().catch(function(){ return null; }).then(function(b){ return { res: r, body: b }; });
    }).then(function(x){
      if (!x.res.ok || !x.body || x.body.ok !== true) throw new Error((x.body && x.body.error) || '저장하지 못했어요');
      state.finOver = { over: (x.body.over && typeof x.body.over === 'object') ? x.body.over : {},
        add: Array.isArray(x.body.add) ? x.body.add : [] };
      state.finOverLoaded = true;
      return x.body;
    });
  }

  /* ---------- 제안/마감 데이터 (site.proposal) ---------- */
  function emptyProposal(){
    return { updatedAt: '', images: {}, slots: {}, layout: {}, grout: [],
      extras: { materials: [], products: [], appliances: [] }, manual: {}, check: '', common: null, itemOff: {},
      /* v40.40 — 제안서 최상단 상호명. 비어 있으면 기본 브랜드(오하우)를 쓴다. */
      firmName: '',
      /* v40.70 — 공간별 메테리얼 적용 기록(자재 변경 감지·되돌리기) · 자동 실사화 토글 */
      render: {}, renderAuto: false };
  }
  function proposalOf(site){
    var out = emptyProposal();
    var p = (site && site.proposal && typeof site.proposal === 'object') ? site.proposal : null;
    if (!p) return out;
    if (p.images && typeof p.images === 'object'){
      for (var k in p.images) if (has(p.images, k) && typeof p.images[k] === 'string') out.images[k] = p.images[k];
    }
    if (p.slots && typeof p.slots === 'object'){
      for (var s in p.slots) if (has(p.slots, s) && p.slots[s] && typeof p.slots[s] === 'object') out.slots[s] = p.slots[s];
    }
    /* v38.11 — 구역 구성이 바뀌었다. 예전 자리에 남은 선택을 잃지 않게 옮겨 보여 준다.
       · `공통`에 있던 도배·마루 → 거실 (이제 방마다 도배·마루를 고른다)
       · 예전 방에 남아 있던 몰딩·문틀·문짝 → 공통
       v40.36 — `방문하드웨어`(옛 손잡이)는 이제 공간마다 고르는 3번 자재(문짝·문틀 종류)라
       공통으로 옮기지 않는다. 예전에 공통으로 옮겨 간 값(common.handle)은 그대로 읽힌다. */
    var MOVE_TO = [['wallpaper', 'living'], ['flooring', 'living'], ['trim', 'common'], ['baseboard', 'common'],
                   ['molding', 'common'], ['doorframe', 'common'], ['doorleaf', 'common']];
    var MOVE_SPACES = ['common', 'living', 'master', 'small', 'bath', 'balcony', 'entry', 'kitchen', 'entrance', 'middle', 'kbalcony', 'mbalcony'];
    MOVE_SPACES.forEach(function(srcKey){
      var srcDef = spaceDefOf(srcKey);
      MOVE_TO.forEach(function(mv){
        var itemKey = mv[0], target = mv[1];
        if (srcKey === target) return;
        var from = out.slots[srcKey + '.' + itemKey];
        if (!from) return;
        if (srcDef){
          var hasIt = false;
          (srcDef.palette || []).forEach(function(x){ if (x[0] === itemKey) hasIt = true; });
          (srcDef.products || []).forEach(function(x){ if (x[0] === itemKey) hasIt = true; });
          if (hasIt) return;
        }
        if (!out.slots[target + '.' + itemKey]) out.slots[target + '.' + itemKey] = from;
      });
    });
    /* v38.11 — 걸레받이·몰딩이 두 슬롯으로 나뉘었다. 예전 `공통.trim` 하나에 담긴 선택은
       그 자재가 걸레받이인지 몰딩인지 보고 알맞은 슬롯으로 옮긴다(값은 그대로). */
    if (out.slots['common.trim']){
      var tv = out.slots['common.trim'];
      var tkey = /걸레받이/.test((tv.categoryLabel || '') + ' ' + (tv.name || '') + ' ' + (tv.model || '')) ? 'common.baseboard' : 'common.molding';
      if (!out.slots[tkey]) out.slots[tkey] = tv;
      delete out.slots['common.trim'];
    }
    /* v38.11 — 현장별 구역 목록(추가·이름·삭제). 저장된 그대로 읽는다. */
    if (Array.isArray(p.spaces) && p.spaces.length){
      out.spaces = p.spaces.slice(0, 16).filter(function(x){ return x && typeof x === 'object' && x.k; }).map(function(x){
        return { k: String(x.k), ko: String(x.ko || '').slice(0, 20), en: String(x.en || '').slice(0, 30),
          foot: String(x.foot || '').slice(0, 60), template: String(x.template || '').slice(0, 20) };
      });
    }
    /* v38.11 — 구역 슬롯 구성(이름 수정·삭제·추가). 저장된 그대로 읽는다. */
    if (p.layout && typeof p.layout === 'object'){
      for (var lk in p.layout){
        if (!has(p.layout, lk) || !Array.isArray(p.layout[lk])) continue;
        out.layout[lk] = p.layout[lk].filter(function(x){ return x && typeof x === 'object' && x.k; }).map(function(x){
          var row = { k: String(x.k), label: String(x.label || ''), kind: x.kind === 'product' ? 'product' : 'palette', custom: !!x.custom };
          /* v40.33 — 직접 더한 항목의 종류(그룹)와 자동 생성된 `적용 조건` 을 그대로 살린다. */
          if (x.g) row.g = String(x.g).slice(0, 16);
          if (Array.isArray(x.f) && x.f.length) row.f = x.f.map(finNormFilter).filter(Boolean);
          return row;
        });
      }
    }
    if (Array.isArray(p.grout)) out.grout = p.grout.map(function(g){ return Object.assign({}, g); });
    /* v38.9 — 구역별 수기 항목 { 공간키: [항목…] } */
    if (p.manual && typeof p.manual === 'object'){
      for (var mk in p.manual){
        if (!has(p.manual, mk) || !Array.isArray(p.manual[mk])) continue;
        out.manual[mk] = p.manual[mk].filter(function(x){ return x && typeof x === 'object'; }).map(function(x){ return Object.assign({}, x); });
      }
    }
    if (p.extras && typeof p.extras === 'object'){
      ['materials', 'products', 'appliances'].forEach(function(k){
        if (Array.isArray(p.extras[k])) out.extras[k] = p.extras[k].map(function(e){ return Object.assign({}, e); });
      });
    }
    if (typeof p.check === 'string') out.check = p.check;
    /* v40.40 — 제안서 최상단 상호명(현장마다 따로). 서버도 30자로 자른다. */
    if (typeof p.firmName === 'string') out.firmName = p.firmName.replace(/\s+/g, ' ').trim().slice(0, 30);
    /* v38.18 — 공통 항목 마스터(적용 공간·공통 값·개별 표시·변경 이력)도 그대로 옮긴다.
       저장 때 통째로 다시 실어 보내야 하므로 사본을 만든다(원본 현장 데이터는 건드리지 않는다). */
    if (p.common && typeof p.common === 'object'){
      try { out.common = JSON.parse(JSON.stringify(p.common)); } catch (e) { out.common = null; }
    }
    /* v38.19 — 현장에서 지운 항목 목록. 저장은 { 공간키: [항목키…] } 하나뿐이고
       자재 값·공간 구성은 건드리지 않는다. 비활성 대신 목록에서 잠시 감추는 자리다. */
    if (p.itemOff && typeof p.itemOff === 'object'){
      for (var ik in p.itemOff){
        if (!has(p.itemOff, ik) || !Array.isArray(p.itemOff[ik])) continue;
        var offArr = p.itemOff[ik].filter(function(x){ return typeof x === 'string' && x; }).slice(0, 24);
        if (offArr.length) out.itemOff[String(ik).slice(0, 40)] = offArr;
      }
    }
    /* v40.70 — 공간별 메테리얼 적용 기록. 저장할 때 통째로 다시 실어 보내야 하므로 그대로 옮긴다.
       (빠뜨리면 다음 저장에서 해시·원본 사진 기록이 지워져 `자재 변경됨` 판정과 되돌리기가 사라진다) */
    if (p.render && typeof p.render === 'object'){
      try { out.render = JSON.parse(JSON.stringify(p.render)); } catch (e) { out.render = {}; }
    }
    out.renderAuto = p.renderAuto === true;
    return out;
  }
  function propSlotOf(p, spaceKey, itemKey){
    var v = p.slots[propSlotKey(spaceKey, itemKey)];
    return (v && typeof v === 'object') ? v : null;
  }
  function snapshotOf(m){
    return {
      materialId: m.id || '',
      category: m.category || '',
      categoryLabel: m.categoryLabel || '',
      brand: m.brand || '',
      name: m.name || '',
      model: m.model || '',
      spec: m.spec || '',
      image: m.image || '',
      color: m.color || '',
      inspectionStatus: m.inspectionStatus || '',
      proposalOk: !!m.proposalOk,
      memo: '',
      status: 'fixed'
    };
  }


  /* ================= v38.18 — 공통 항목 관리 =================
     에어컨·바닥·문짝·문틀·창호·걸레받이·몰딩 7개를 고유 ID(common-*)로 묶는다.
     · 자재 값은 지금처럼 proposal.slots['공간.항목'] 에 그대로 둔다(옮기지 않는다).
     · proposal.common 은 ① 적용 공간 ② 공통 값 ③ 개별 설정 표시 ④ 변경 이력만 들고 있다.
     · 이름이 같다고 붙이지 않는다 — 연결은 언제나 공통 ID(links)로만 한다.
     · 이 화면은 관리자 전용이다. 고객·시공자 화면에는 그리지 않고, 응답에도 마스터가 실리지 않는다. */
  var COMMON_DEFS = [
    { id: 'common-aircon', label: '에어컨', slot: 'aircon', kind: 'product', spaces: ['living', 'master'] },
    { id: 'common-floor', label: '바닥', slot: 'flooring', kind: 'palette', spaces: ['living', 'kitchen', 'middle', 'master', 'entrance'] },
    { id: 'common-door', label: '문짝', slot: 'doorleaf', kind: 'palette', spaces: ['common'] },
    { id: 'common-doorframe', label: '문틀', slot: 'doorframe', kind: 'palette', spaces: ['common'] },
    { id: 'common-window', label: '창호', slot: 'window', kind: 'palette', spaces: [] },
    { id: 'common-baseboard', label: '걸레받이', slot: 'baseboard', kind: 'palette', spaces: ['common'] },
    { id: 'common-molding', label: '몰딩', slot: 'molding', kind: 'palette', spaces: ['common'] }
  ];
  var COMMON_HIST_MAX = 30;
  var COMMON_HIST_BYTES = 48000;
  var COMMON_SCOPE_KO = { space: '현재 공간만', all: '전체 적용', conflict: '충돌 덮어쓰기',
    restore: '복원', value: '공통 값', spaces: '적용 공간' };

  function commonSnap(m){
    if (!m) return null;
    return {
      materialId: String(m.materialId || m.id || ''),
      category: String(m.category || ''),
      categoryLabel: String(m.categoryLabel || ''),
      brand: String(m.brand || ''), name: String(m.name || ''),
      model: String(m.model || ''), spec: String(m.spec || ''),
      image: String(m.image || ''), color: String(m.color || ''),
      memo: String(m.memo || ''),
      status: m.status === 'todo' ? 'todo' : 'fixed'
    };
  }
  function commonSame(a, b){
    if (!a || !b) return !a && !b;
    var ka = a.materialId || [a.brand, a.name, a.model, a.spec].join('|');
    var kb = b.materialId || [b.brand, b.name, b.model, b.spec].join('|');
    return ka === kb;
  }
  function commonCfg(id){
    for (var i = 0; i < COMMON_DEFS.length; i++) if (COMMON_DEFS[i].id === id) return COMMON_DEFS[i];
    return null;
  }
  function commonItemsOf(p){
    var c = (p && p.common && typeof p.common === 'object') ? p.common : null;
    if (!c || !Array.isArray(c.items)) return [];
    return c.items.filter(function(x){ return x && typeof x === 'object' && x.id; });
  }
  function commonItemOf(p, id){
    var list = commonItemsOf(p);
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }
  function commonLinkedItem(p, spaceKey, itemKey){
    var c = (p && p.common && typeof p.common === 'object') ? p.common : null;
    if (!c || !c.links || typeof c.links !== 'object') return null;
    var id = c.links[spaceKey + '.' + itemKey];
    if (!id) return null;
    return commonItemOf(p, id);
  }
  /* 공간 슬롯의 공통 상태 — linked(공통 적용 중) / custom(이 공간만 따로) / empty(값 없음). */
  function commonSlotState(p, item, spaceKey){
    if (!item || !item.slot) return '';
    var key = spaceKey + '.' + item.slot;
    var c = (p && p.common && typeof p.common === 'object') ? p.common : {};
    if (!c.links || c.links[key] !== item.id) return '';
    var v = p.slots ? p.slots[key] : null;
    if (!v) return 'empty';
    if (c.overrides && c.overrides[key]) return 'custom';
    if (item.value && commonSame(v, item.value)) return 'linked';
    return 'custom';
  }
  /* 처음 여는 현장이면 7개 항목과 기본 적용 공간을 만든다.
     · 값은 절대 옮기지 않는다. 이미 그 자리에 있는 슬롯만 연결한다.
     · 없는 슬롯을 미리 만들지 않는다(적용 공간을 추가할 때 만든다). */
  function commonSeed(p){
    if (!p.common || typeof p.common !== 'object'){
      p.common = { v: 1, items: [], links: {}, overrides: {}, history: [] };
    }
    var c = p.common;
    if (!Array.isArray(c.items)) c.items = [];
    if (!c.links || typeof c.links !== 'object') c.links = {};
    if (!c.overrides || typeof c.overrides !== 'object') c.overrides = {};
    if (!Array.isArray(c.history)) c.history = [];
    if (c.seededAt) return c;
    var spaces = spacesOf(p);
    var hasSpace = function(k){ for (var i = 0; i < spaces.length; i++) if (spaces[i].key === k) return true; return false; };
    if (!c.items.length){
      COMMON_DEFS.forEach(function(d, i){
        c.items.push({ id: d.id, label: d.label, slot: d.slot, kind: d.kind, active: true, order: i,
          value: null, spaces: d.spaces.filter(hasSpace), updatedAt: '' });
      });
      c.items.forEach(function(it){
        var def = commonCfg(it.id);
        it.spaces.forEach(function(k){
          var sp = null;
          for (var j = 0; j < spaces.length; j++) if (spaces[j].key === k) sp = spaces[j];
          if (!sp) return;
          var hasSlot = false;
          slotsOf(p, sp).forEach(function(x){ if (x[0] === it.slot) hasSlot = true; });
          if (hasSlot) c.links[k + '.' + it.slot] = it.id;
        });
        /* 공통 구역에서 쓰는 항목(문짝·문틀·걸레받이·몰딩)은 그 값이 곧 공통 값이다. */
        if (def && def.spaces.indexOf('common') >= 0 && it.spaces.indexOf('common') >= 0){
          var cv = p.slots['common.' + it.slot];
          if (cv) it.value = commonSnap(cv);
        }
      });
    }
    c.seededAt = nowIso();
    return c;
  }
  /* 화면에서 읽을 때 쓰는 사본 — 아직 저장 전이어도 7개 기본 항목·기본 적용 공간이 보이게 한다.
     원본(site.proposal)은 건드리지 않고, 다음 저장 때 이 사본이 함께 저장된다. */
  function commonProposal(site){
    var p = proposalOf(site || currentSite());
    if (p) commonSeed(p);
    return p;
  }
  function commonTrim(p){
    var c = p && p.common;
    if (!c || !Array.isArray(c.history)) return;
    while (c.history.length > COMMON_HIST_MAX) c.history.shift();
    while (c.history.length > 1 && JSON.stringify(c.history).length > COMMON_HIST_BYTES) c.history.shift();
  }
  function commonHistoryAdd(p, rec){
    if (!p.common) return;
    if (!Array.isArray(p.common.history)) p.common.history = [];
    p.common.history.push(Object.assign({
      id: 'ch_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
      at: nowIso(), by: '관리자'
    }, rec));
    commonTrim(p);
  }
  function commonTimeText(iso){
    var d = new Date(iso);
    if (!iso || !isFinite(d.getTime())) return '';
    return pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }
  function commonSpaceName(p, key){
    var list = spacesOf(p);
    for (var i = 0; i < list.length; i++) if (list[i].key === key) return list[i].ko;
    return key;
  }
  function commonSpaceNames(p, keys){
    return (keys || []).map(function(k){ return commonSpaceName(p, k); }).join(' · ');
  }
  function commonChipHTML(st){
    if (st === 'linked') return '<span class="chip st-common">공통</span>';
    if (st === 'custom') return '<span class="chip st-custom">개별</span>';
    if (st === 'empty') return '<span class="chip st-common dim">미지정</span>';
    return '';
  }
  /* 마감재 리스트 줄에 붙는 배지 — 이 슬롯이 어느 공통 항목과 연결돼 있고 어떤 상태인지. */
  function commonSlotChipHTML(p, spaceKey, itemKey){
    var item = commonLinkedItem(p, spaceKey, itemKey);
    if (!item || item.active === false) return '';
    var st = commonSlotState(p, item, spaceKey);
    if (st === 'linked') return '<span class="chip st-common">공통</span>';
    if (st === 'custom') return '<span class="chip st-custom">개별</span>';
    if (st === 'empty') return '<span class="chip st-common dim">공통</span>';
    return '';
  }
  function commonCardHTML(p){
    var items = commonItemsOf(p);
    var seeded = !!(p && p.common && p.common.seededAt);
    var list = items.length ? items : COMMON_DEFS.map(function(d, i){
      return { id: d.id, label: d.label, slot: d.slot, active: true, order: i, value: null, spaces: [] };
    });
    var rows = '';
    list.forEach(function(it){
      var cnt = { linked: 0, custom: 0, empty: 0 };
      it.spaces.forEach(function(k){ var st = commonSlotState(p, it, k); if (cnt[st] !== undefined) cnt[st]++; });
      var stateText = it.spaces.length
        ? ('공통 ' + cnt.linked + ' · 개별 ' + cnt.custom + (cnt.empty ? ' · 미지정 ' + cnt.empty : ''))
        : (seeded ? '적용 공간 없음' : '설정 전');
      rows += '<button type="button" class="ci-row" data-act="ci-open" data-id="' + esc(it.id) + '">'
        + '<span class="ci-k">' + esc(it.label) + '</span>'
        + (it.active === false ? '<span class="chip st-manual">중지</span>' : '')
        + '<span class="ci-sp">' + esc(stateText) + '</span>'
        + '<span class="ci-go">관리</span><span class="fr-arrow" aria-hidden="true">›</span>'
        + '</button>';
    });
    /* v38.49 — 공통 항목은 평소 접어 두고, 머리(`공통 항목 N개`)를 눌러야 펼쳐진다. */
    var cOpen = state.finCommonOpen === true;
    return '<section class="fincard fin-sec ci-sec' + (cOpen ? ' open' : '') + '">'
      + '<button type="button" class="fin-sec-h ci-h" data-act="fx-common" aria-expanded="' + (cOpen ? 'true' : 'false') + '">'
      +   '<b>공통 항목</b><em>COMMON ITEMS</em><span>' + list.length + '개</span>'
      +   '<i class="ci-chev" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9.5 6 6 6-6"/></svg></i>'
      + '</button>'
      + '<div class="ci-body"' + (cOpen ? '' : ' hidden') + '>'
      +   '<p class="mat-note">에어컨·바닥·문짝·문틀·창호·걸레받이·몰딩은 고유 ID로 공간을 연결합니다. 한 공간에서 바꾸면 변경 범위를 골라 반영합니다.</p>'
      +   rows
      + '</div>'
      + '</section>';
  }

  /* ---------- 공통 항목 시트 (관리자) ----------
     창은 관리자가 처음 열 때 만든다 — 고객·시공자 화면의 HTML에는 이 메뉴가 아예 없다. */
  function ensureCommonOverlays(){
    if (document.getElementById('ciOverlay')) return;
    var closeSvg = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>';
    var ov = document.createElement('div');
    ov.className = 'overlay';
    ov.id = 'ciOverlay';
    ov.hidden = true;
    ov.innerHTML = '<div class="sheet ci-sheet" role="dialog" aria-modal="true" aria-labelledby="ciTitle">'
      + '<div class="grab"></div>'
      + '<div class="pv-head"><h2 id="ciTitle">공통 항목</h2><span class="pv-task">적용 공간 · 공통 값 · 이력</span>'
      + '<button type="button" class="pv-close" data-act="ci-close" aria-label="공통 항목 닫기">' + closeSvg + '</button></div>'
      + '<div id="ciBody"></div></div>';
    document.body.appendChild(ov);
    var sc = document.createElement('div');
    sc.className = 'overlay';
    sc.id = 'ciScopeOverlay';
    sc.hidden = true;
    sc.innerHTML = '<div class="sheet ci-scope-sheet" role="dialog" aria-modal="true" aria-labelledby="ciScopeTitle">'
      + '<div class="grab"></div>'
      + '<div class="pv-head"><h2 id="ciScopeTitle">변경 범위</h2><span class="pv-task">현재 공간만 · 전체 적용 공간</span>'
      + '<button type="button" class="pv-close" data-act="ci-sc-close" aria-label="변경 범위 닫기">' + closeSvg + '</button></div>'
      + '<div id="ciScopeBody"></div></div>';
    document.body.appendChild(sc);
  }
  function openCommonSheet(itemId){
    if (!state.canEdit || PARTNER_MODE || CLIENT_MODE) return;
    if (!currentSite()){ toast('현장을 먼저 골라 주세요'); return; }
    ensureCommonOverlays();
    var ov = document.getElementById('ciOverlay');
    if (!ov) return;
    state.ci = { open: true, id: itemId || '', showHist: false };
    renderCommonSheet();
    ov.hidden = false;
    document.body.classList.add('modal-open');
  }
  function closeCommonSheet(){
    var ov = document.getElementById('ciOverlay');
    if (!ov || ov.hidden) return;
    ov.hidden = true;
    state.ci.open = false;
    if (isModalClosed()) document.body.classList.remove('modal-open');
  }
  function renderCommonSheet(){
    var body = document.getElementById('ciBody');
    if (!body) return;
    var site = currentSite();
    if (!site || !state.canEdit || PARTNER_MODE || CLIENT_MODE){
      body.innerHTML = '<div class="empty"><h2>관리자만 볼 수 있어요</h2></div>';
      return;
    }
    var p = commonProposal(site);
    var c = p.common;
    var items = c.items;
    var curId = state.ci.id;
    if (!curId || !commonItemOf(p, curId)) curId = (items[0] && items[0].id) || '';
    state.ci.id = curId;
    var item = commonItemOf(p, curId);
    var tabs = '';
    items.forEach(function(it){
      tabs += '<button type="button" class="ci-tab' + (it.id === curId ? ' on' : '') + (it.active === false ? ' off' : '')
        + '" data-act="ci-item" data-id="' + esc(it.id) + '">' + esc(it.label) + '</button>';
    });
    tabs += '<button type="button" class="ci-tab add" data-act="ci-new">+ 항목</button>';
    var h = '<div class="ci-tabs">' + tabs + '</div>'
      + '<p class="ci-legend">공통 = 적용 중 · 개별 = 이 공간만 따로 · 미지정 = 자재 없음</p>';
    if (!item){
      body.innerHTML = h + '<p class="ci-empty">공통 항목이 없어요. <b>+ 항목</b>으로 하나 만들어 주세요.</p>';
      return;
    }
    h += '<div class="ci-head"><div class="ci-head-t"><b>' + esc(item.label) + '</b><code>' + esc(item.id) + '</code>'
      + (item.active === false ? '<span class="chip st-manual">사용 중지</span>' : '') + '</div>'
      + '<div class="ci-head-a"><button type="button" class="linkbtn" data-act="ci-rename" data-id="' + esc(item.id) + '">이름</button>'
      + '<button type="button" class="linkbtn" data-act="ci-active" data-id="' + esc(item.id) + '">'
      + (item.active === false ? '다시 사용' : '사용 중지') + '</button></div></div>';

    /* 공통 값 */
    var v = item.value;
    h += '<div class="ci-blk"><h3>공통 값 <em>COMMON VALUE</em></h3>'
      + '<div class="ci-val">'
      + (v
        ? matSwatchHTML(v, 'fr-sw') + '<span class="ci-vt"><b>' + esc(matTitle(v) || v.model || '공통 값') + '</b><small>'
          + esc([v.model, v.spec].filter(Boolean).join(' · ') || v.categoryLabel || '') + '</small></span>'
          + '<span class="ci-val-act">'
          +   '<button type="button" class="btn sm" data-act="ci-value" data-id="' + esc(item.id) + '">바꾸기</button>'
          +   '<button type="button" class="linkbtn" data-act="ci-value-clear" data-id="' + esc(item.id) + '">지우기</button>'
          + '</span>'
        : '<span class="ci-vt"><b>공통 값 없음</b><small>공간마다 따로 고른 상태예요</small></span>'
          + '<span class="ci-val-act"><button type="button" class="btn sm" data-act="ci-value" data-id="' + esc(item.id) + '">공통 값 지정</button></span>')
      + '</div></div>';

    /* 적용 공간 */
    var cnt = { linked: 0, custom: 0, empty: 0 };
    item.spaces.forEach(function(k){ var st = commonSlotState(p, item, k); if (cnt[st] !== undefined) cnt[st]++; });
    h += '<div class="ci-blk"><h3>적용 공간 <em>DEFAULT SPACES</em><span>' + item.spaces.length + '곳</span></h3>';
    h += '<p class="ci-legend">공통 ' + cnt.linked + ' · 개별 ' + cnt.custom + ' · 미지정 ' + cnt.empty + ' — 적용 공간은 관리자가 고른 곳만 대상입니다.</p>';
    if (!item.spaces.length){
      h += '<p class="ci-empty">아직 적용 공간이 없어요. 아래에서 공간을 더해 주세요.</p>';
    } else {
      item.spaces.forEach(function(k, idx){
        var st = commonSlotState(p, item, k);
        var sv = p.slots[k + '.' + item.slot];
        h += '<div class="ci-space">'
          + '<span class="ci-sp-n">' + esc(commonSpaceName(p, k)) + '</span>'
          + commonChipHTML(st)
          + '<small class="ci-sp-v">' + esc(sv ? (matTitle(sv) || sv.model || '') : '자재 없음') + '</small>'
          + '<span class="ci-acts">'
          +   '<button type="button" data-act="ci-space-up" data-id="' + esc(item.id) + '" data-space="' + esc(k) + '"'
          +     (idx === 0 ? ' disabled' : '') + ' aria-label="' + esc(commonSpaceName(p, k)) + ' 적용 순서 위로">↑</button>'
          +   '<button type="button" data-act="ci-space-down" data-id="' + esc(item.id) + '" data-space="' + esc(k) + '"'
          +     (idx === item.spaces.length - 1 ? ' disabled' : '') + ' aria-label="' + esc(commonSpaceName(p, k)) + ' 적용 순서 아래로">↓</button>'
          +   '<button type="button" class="wide" data-act="ci-space-del" data-id="' + esc(item.id) + '" data-space="' + esc(k) + '">제외</button>'
          + '</span></div>';
      });
    }
    var remain = spacesOf(p).filter(function(sp){ return item.spaces.indexOf(sp.key) < 0; });
    if (remain.length){
      h += '<div class="ci-add"><select id="ciSpaceSel" aria-label="적용 공간 추가">'
        + remain.map(function(sp){ return '<option value="' + esc(sp.key) + '">' + esc(sp.ko) + '</option>'; }).join('')
        + '</select><button type="button" class="btn sm" data-act="ci-space-add" data-id="' + esc(item.id) + '">공간 추가</button></div>';
    } else {
      h += '<p class="ci-empty">모든 공간이 적용 공간이에요.</p>';
    }
    h += '</div>';

    /* 변경 이력 */
    var hist = (c.history || []).slice().reverse();
    h += '<div class="ci-blk"><h3>변경 이력 <em>HISTORY</em><span>' + hist.length + '건</span></h3>';
    if (!hist.length){
      h += '<p class="ci-empty">아직 변경 이력이 없어요. 공통 값을 정하거나 공간을 바꾸면 여기에 쌓입니다.</p>';
    } else {
      hist.forEach(function(x){
        var ch = (x.rows || []).filter(function(r){ return !r.kept; }).length;
        var detail = commonSpaceNames(p, x.spaces);
        if (ch) detail = (detail ? detail + ' · ' : '') + ch + '곳 변경';
        var itName = x.itemLabel || (commonItemOf(p, x.itemId) ? commonItemOf(p, x.itemId).label : '공통 항목');
        h += '<div class="ci-hist"><div class="ci-hist-h"><b>' + esc(itName) + '</b>'
          + '<span>' + esc(COMMON_SCOPE_KO[x.scope] || x.scope || '') + '</span>'
          + '<em>' + esc(commonTimeText(x.at)) + '</em></div>'
          + '<button type="button" class="linkbtn" data-act="ci-restore" data-id="' + esc(x.id) + '">복원</button>'
          + '<small>' + esc(detail || '값만 변경') + ' · ' + esc(x.by || '관리자') + '</small></div>';
      });
    }
    h += '</div>';
    body.innerHTML = h;
  }

  /* ---------- 변경 범위 선택 (① 현재 공간만 / ② 전체 적용 공간) ---------- */
  function openCommonScope(cfg){
    if (!state.canEdit || PARTNER_MODE || CLIENT_MODE) return;
    var p = commonProposal();
    var item = commonItemOf(p, cfg.itemId);
    if (!item) return;
    ensureCommonOverlays();
    var targets = {};
    item.spaces.forEach(function(k){ targets[k] = true; });
    state.commonScope = {
      mode: cfg.mode, itemId: item.id, space: cfg.space || '', mat: cfg.mat || null,
      choice: cfg.mode === 'master' ? 'value' : 'space',
      targets: targets, conflict: 'keep'
    };
    var ov = document.getElementById('ciScopeOverlay');
    if (!ov) return;
    renderCommonScope();
    ov.hidden = false;
    document.body.classList.add('modal-open');
  }
  function closeCommonScope(){
    var ov = document.getElementById('ciScopeOverlay');
    if (!ov || ov.hidden) return;
    ov.hidden = true;
    state.commonScope = null;
    if (isModalClosed()) document.body.classList.remove('modal-open');
  }
  function commonConflicts(p, item, targets, snap){
    var out = [];
    item.spaces.forEach(function(k){
      if (!targets[k]) return;
      var v = p.slots[k + '.' + item.slot];
      if (v && !commonSame(v, snap)) out.push({ key: k, value: v });
    });
    return out;
  }
  function renderCommonScope(){
    var body = document.getElementById('ciScopeBody');
    var sc = state.commonScope;
    if (!body || !sc) return;
    var site = currentSite();
    var p = commonProposal(site);
    var item = commonItemOf(p, sc.itemId);
    if (!item){ closeCommonScope(); return; }
    var snap = sc.mat ? commonSnap(sc.mat) : null;
    var h = '<div class="ci-sc-mat' + (snap ? '' : ' none') + '">'
      + (snap ? matSwatchHTML(snap, 'fr-sw') : '')
      + '<span class="ci-vt"><b>' + esc(snap ? (matTitle(snap) || snap.model || '자재') : '자재 선택을 지웁니다') + '</b>'
      + '<small>' + esc(snap ? ([snap.model, snap.spec].filter(Boolean).join(' · ') || snap.categoryLabel || '') : '이 공간의 자재를 비웁니다') + '</small></span></div>'
      + '<p class="ci-sc-where">' + esc(item.label) + (sc.space ? ' · ' + esc(commonSpaceName(p, sc.space)) : '') + ' — 변경 범위를 골라 주세요.</p>';

    var optOneTitle = sc.mode === 'master' ? '① 공통 값만 저장' : '① 현재 공간만 변경';
    var optOneSub = sc.mode === 'master'
      ? '공통 값만 바꿔 두고, 공간에 들어가 있는 자재는 그대로 둡니다.'
      : esc(sc.space ? commonSpaceName(p, sc.space) : '이 공간') + '만 바뀌고 다른 공간은 그대로 둡니다. 이 공간은 개별 설정으로 보호됩니다.';
    h += '<button type="button" class="ci-opt' + (sc.choice === ('space') ? ' on' : '') + '" data-act="ci-sc-choice" data-choice="space">'
      + '<b>' + optOneTitle + '</b><small>' + optOneSub + '</small></button>';
    var optAllTitle = sc.mode === 'master' ? '② 적용 공간에 함께 반영' : '② 전체 적용 공간 변경';
    var optAllSub = '적용 공간 ' + item.spaces.length + '곳' + (sc.mode === 'master' ? '' : '에 함께 반영') + ' — 적용 전에 대상 공간을 확인합니다.';
    if (!item.spaces.length) optAllSub = '적용 공간이 없어 함께 반영할 곳이 없습니다. 먼저 적용 공간을 더해 주세요.';
    h += '<button type="button" class="ci-opt' + (sc.choice === 'all' ? ' on' : '') + '" data-act="ci-sc-choice" data-choice="all"'
      + (item.spaces.length ? '' : ' disabled') + '><b>' + optAllTitle + '</b><small>' + esc(optAllSub) + '</small></button>';

    if (sc.choice === 'all' && item.spaces.length){
      var conflicts = commonConflicts(p, item, sc.targets, snap);
      h += '<p class="ci-sc-where">적용 예정 공간 — 빼려면 눌러 주세요.</p>';
      h += '<div class="ci-sc-list">';
      item.spaces.forEach(function(k){
        var on = !!sc.targets[k];
        var cur = p.slots[k + '.' + item.slot] || null;
        var cf = cur && !commonSame(cur, snap);
        h += '<button type="button" class="ci-sc-t' + (on ? ' on' : '') + '" data-act="ci-sc-target" data-space="' + esc(k) + '" aria-pressed="' + (on ? 'true' : 'false') + '">'
          + '<span class="nm">' + esc(commonSpaceName(p, k)) + '</span>'
          + '<span class="ex">' + esc(cur ? (cf ? '충돌 · 기존 ' + (matTitle(cur) || cur.model || '자재') : '같은 값') : '값 없음') + '</span>'
          + '<span class="bx">' + (on ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12.5 9.5 18 20 6.5"/></svg>' : '') + '</span>'
          + '</button>';
      });
      h += '</div>';
      if (conflicts.length){
        h += '<p class="ci-sc-where">충돌 ' + conflicts.length + '곳 — ' + esc(conflicts.map(function(x){ return commonSpaceName(p, x.key); }).join(' · '))
          + '. 기존 개별 설정은 확인 없이 지우지 않습니다.</p>'
          + '<div class="ci-sc-conf">'
          + '<button type="button" class="' + (sc.conflict === 'keep' ? 'on' : '') + '" data-act="ci-sc-conflict" data-mode="keep">기존 개별 설정 유지</button>'
          + '<button type="button" class="' + (sc.conflict === 'overwrite' ? 'on' : '') + '" data-act="ci-sc-conflict" data-mode="overwrite">공통 값으로 덮어쓰기</button>'
          + '</div>';
      }
      var n = item.spaces.filter(function(k){ return sc.targets[k]; }).length;
      var applyLabel = sc.mode === 'master' && snap === null ? '공통 값을 비우기' : (snap === null ? n + '곳에서 지우기' : n + '곳에 적용');
      if (conflicts.length && sc.conflict === 'keep') applyLabel += ' · 충돌 ' + conflicts.length + '곳 유지';
      h += '<div class="ci-sc-foot"><button type="button" class="btn ghost" data-act="ci-sc-close">취소</button>'
        + '<button type="button" class="btn primary" data-act="ci-sc-apply"' + (n ? '' : ' disabled') + '>' + esc(applyLabel) + '</button></div>';
    } else {
      if (sc.choice === 'space' && item.spaces.indexOf(sc.space) < 0){
        h += '<p class="ci-sc-where">이 공간은 아직 적용 공간이 아니에요. 현재 공간만 바꾸면 연결 없이 개별 값으로 저장됩니다.</p>';
      }
      h += '<div class="ci-sc-foot"><button type="button" class="btn ghost" data-act="ci-sc-close">취소</button>'
        + '<button type="button" class="btn primary" data-act="ci-sc-apply">'
        + (sc.mode === 'master' ? '공통 값만 저장' : '적용') + '</button></div>';
    }
    body.innerHTML = h;
  }
  function commonScopeApply(){
    var sc = state.commonScope;
    if (!sc) return;
    var site = currentSite();
    if (!site || !state.canEdit) return;
    var p = proposalOf(site);
    commonSeed(p);
    var item = commonItemOf(p, sc.itemId);
    if (!item) return;
    var snap = sc.mat ? commonSnap(sc.mat) : null;
    var rows = [];
    /* 공통 값 화면에서 ①을 고르면 '공통 값만 저장'이다(공간 슬롯은 건드리지 않는다). */
    var choice = (sc.mode === 'master' && sc.choice === 'space') ? 'value' : sc.choice;
    var scope = choice;
    var changedSpaces = [];
    if (choice === 'space'){
      if (!sc.space){ closeCommonScope(); return; }
      var key = sc.space + '.' + item.slot;
      var before = p.slots[key] || null;
      if (snap) p.slots[key] = Object.assign({}, snap); else delete p.slots[key];
      if (item.spaces.indexOf(sc.space) >= 0) p.common.links[key] = item.id;
      p.common.overrides[key] = { at: nowIso(), by: '관리자' };
      rows.push({ slot: key, before: commonSnap(before), after: snap, ov: true });
      changedSpaces = [sc.space];
    } else if (choice === 'value'){
      scope = 'value';
    } else {
      var overwritten = 0;
      item.spaces.forEach(function(k){
        if (!sc.targets[k]) return;
        var kk = k + '.' + item.slot;
        /* 그 공간에 이 항목의 자리가 아직 없으면 슬롯을 함께 만든다(마감재·제안서에 줄이 생긴다). */
        var ksp = propSpaceOf(k);
        if (ksp){
          var klay = ensureLayout(p, ksp);
          var khas = false;
          for (var kz = 0; kz < klay.length; kz++) if (klay[kz].k === item.slot) khas = true;
          if (!khas && klay.length < 24){
            klay.push({ k: item.slot, label: item.label, kind: item.kind === 'product' ? 'product' : 'palette', custom: true });
            p.layout[k] = klay;
          }
        }
        p.common.links[kk] = item.id;
        var b = p.slots[kk] || null;
        var differs = b && !commonSame(b, snap);
        if (differs && sc.conflict !== 'overwrite'){
          p.common.overrides[kk] = { at: nowIso(), by: '관리자' };
          return;
        }
        if (differs) overwritten++;
        if (snap) p.slots[kk] = Object.assign({}, snap); else delete p.slots[kk];
        delete p.common.overrides[kk];
        rows.push({ slot: kk, before: commonSnap(b), after: snap, ov: false });
        changedSpaces.push(k);
      });
      scope = overwritten ? 'conflict' : 'all';
    }
    /* ① 현재 공간만 바꿀 때는 공통 값(item.value)을 건드리지 않는다. */
    var changesValue = (choice !== 'space');
    var valueBefore = commonSnap(item.value);
    if (changesValue){
      item.value = snap;
      item.updatedAt = nowIso();
    }
    commonHistoryAdd(p, {
      scope: scope, itemId: item.id, itemLabel: item.label,
      spaces: changedSpaces, rows: rows.slice(0, 16),
      valueBefore: valueBefore, valueAfter: changesValue ? snap : valueBefore, valueChanged: changesValue
    });
    state.commonScope = null;
    closeCommonScope();
    saveProposal(p, snap ? '공통 항목을 저장했어요' : '공통 항목의 자재를 지웠어요');
    if (state.ci.open) renderCommonSheet();
  }
  /* 이전 설정 복원 — 지금 설정을 먼저 이력에 남기고 되돌린다. */
  function commonRestore(histId){
    var site = currentSite();
    if (!site || !state.canEdit) return;
    var p = proposalOf(site);
    commonSeed(p);
    var h = null;
    (p.common.history || []).forEach(function(x){ if (x.id === histId) h = x; });
    if (!h) return;
    hhConfirm('이 시점으로 되돌릴까요?\n지금 설정은 이력에 남겨 두고, 복원 내용도 새 이력으로 기록합니다.', function(){
      var rows = [];
      (h.rows || []).forEach(function(r){
      var key = String(r.slot || '');
      if (!key) return;
      var before = p.slots[key] || null;
      if (r.before) p.slots[key] = Object.assign({}, r.before); else delete p.slots[key];
      if (r.before && r.ov) p.common.overrides[key] = { at: nowIso(), by: '관리자' };
      else if (!r.ov) delete p.common.overrides[key];
      rows.push({ slot: key, before: commonSnap(before), after: r.before || null, ov: !!r.ov });
      });
      var item = commonItemOf(p, h.itemId);
      var valueBefore = item ? commonSnap(item.value) : null;
      /* 공통 값이 바뀐 이력만 값을 되돌린다(적용 공간만 바꾼 이력은 값이 비어 있다). */
      var touchesValue = !!(h.valueChanged || h.valueBefore || h.valueAfter);
      if (item && touchesValue) item.value = h.valueBefore ? Object.assign({}, h.valueBefore) : null;
      /* 적용 공간·순서를 바꾼 이력은 그 목록까지 되돌린다(자재 값은 건드리지 않는다). */
      if (item && Array.isArray(h.spacesBefore)){
      var nowSpaces = spacesOf(p).map(function(x){ return x.key; });
      item.spaces = h.spacesBefore.filter(function(k){ return nowSpaces.indexOf(k) >= 0; });
      item.spaces.forEach(function(k){
      var lk2 = k + '.' + item.slot;
      var sp3 = propSpaceOf(k);
      var has3 = false;
      if (sp3) slotsOf(p, sp3).forEach(function(x){ if (x[0] === item.slot) has3 = true; });
      if (has3) p.common.links[lk2] = item.id; else delete p.common.links[lk2];
      });
      for (var lkx in p.common.links) if (has(p.common.links, lkx) && p.common.links[lkx] === item.id && item.spaces.indexOf(lkx.slice(0, lkx.indexOf('.'))) < 0) delete p.common.links[lkx];
      }
      commonHistoryAdd(p, {
      scope: 'restore', itemId: h.itemId, itemLabel: h.itemLabel,
      spaces: h.spaces || [], rows: rows.slice(0, 16),
      valueBefore: valueBefore, valueAfter: h.valueBefore || null, valueChanged: touchesValue, note: h.id
      });
      saveProposal(p, '이전 설정으로 되돌렸어요');
      if (state.ci.open) renderCommonSheet();
    });
  }
  /* 공통 항목에 연결된 슬롯은 반드시 변경 범위를 고르게 한다(연결되지 않은 슬롯은 지금처럼 바로 저장). */
  function applySlotMaterial(spaceKey, itemKey, mat){
    var site = currentSite();
    if (!site) return;
    var item = commonLinkedItem(commonProposal(site), spaceKey, itemKey);
    if (item && item.active !== false){
      openCommonScope({ mode: 'slot', itemId: item.id, space: spaceKey, mat: mat });
      return;
    }
    setSlotMaterial(spaceKey, itemKey, mat);
  }

  /* v38.9 — 다른 구역에서 `공통`으로 옮겨 간 슬롯 이름. v38.11: 방문손잡이도 공통으로. */
  var COMMON_MOVED = { wallpaper: 1, flooring: 1, trim: 1, baseboard: 1, molding: 1, doorframe: 1, doorleaf: 1, handle: 1 };

  var propSaveTimer = null;
  function saveProposal(p, okMsg){
    var site = currentSite();
    if (!site || !state.canEdit) return;
    var payload = Object.assign({}, p, { updatedAt: nowIso() });
    site.proposal = payload;            /* 화면은 바로 반영하고, 서버 저장은 뒤따른다 */
    /* v40.70 — 마감재가 바뀌면 그 공간의 `메테리얼 적용` 상태(자재 변경됨)가 바로 갱신되고,
       `자재 변경 시 자동 실사화` 가 켜져 있으면 1.5초 뒤 한 번만 다시 만든다. */
    if (typeof sdmAfterSave === 'function') { try { sdmAfterSave(site); } catch (e) {} }
    return mutate({ action: 'save-proposal', siteId: site.id, proposal: payload }, okMsg);
  }
  /* 글자를 칠 때처럼 화면을 다시 그리면 안 되는 저장 — 서버 응답만 조용히 반영한다. */
  function saveProposalQuiet(p){
    var site = currentSite();
    if (!site || !state.canEdit) return Promise.resolve();
    var payload = Object.assign({}, p, { updatedAt: nowIso() });
    site.proposal = payload;
    if (typeof sdmAfterSave === 'function') { try { sdmAfterSave(site); } catch (e) {} }
    return apiPost({ action: 'save-proposal', siteId: site.id, proposal: payload })
      .then(function(body){ if (body) applyServerState(body); })
      .catch(function(err){ toast((err && err.message) || '저장하지 못했어요'); });
  }
  function queueProposalSave(p, ms){
    clearTimeout(propSaveTimer);
    propSaveTimer = setTimeout(function(){ saveProposalQuiet(p); }, typeof ms === 'number' ? ms : 700);
  }
  function setSlotMaterial(spaceKey, itemKey, mat){
    var site = currentSite();
    if (!site) return;
    var p = proposalOf(site);
    p.slots[propSlotKey(spaceKey, itemKey)] = snapshotOf(mat);
    /* v39.71 — 마감재 리스트 `최근 선택한 마감재` 줄에 남긴다(이 기기 기준). */
    if (typeof fxRecentPush === 'function'){ try { fxRecentPush(spaceKey, itemKey); } catch(e){} }
    saveProposal(p);
  }
  function clearSlot(spaceKey, itemKey){
    var site = currentSite();
    if (!site) return;
    var p = proposalOf(site);
    delete p.slots[propSlotKey(spaceKey, itemKey)];
    saveProposal(p, '선택을 지웠어요');
  }
  function setSlotStatus(spaceKey, itemKey, status){
    var site = currentSite();
    if (!site) return;
    var p = proposalOf(site);
    var key = propSlotKey(spaceKey, itemKey);
    if (!p.slots[key]) return;
    p.slots[key] = Object.assign({}, p.slots[key], { status: status });
    saveProposal(p);
  }
  function siteCoverSrc(site){
    var p = site ? proposalOf(site) : null;
    var id = (p && p.images && p.images.__cover) ? p.images.__cover : '';
    return id ? matImageSrc(id) : '/img/finish-hero.jpg';
  }

  /* ===== v39.80 — 현장 선택 창(가운데 3열 카드) 공통 부품 =====
     메뉴 타일 · 지출관리 · 추가공사가 같은 카드 모양을 쓴다. 창마다 고른 현장은 하나(SPK_SEL). */
  var SPK_SEL = {};
  function spkSel(key){ return SPK_SEL[key] || ''; }
  function spkSetSel(key, id){ SPK_SEL[key] = id || ''; }
  var SPK_CAL_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15.5" rx="3"/><path d="M8 3.5v3M16 3.5v3M3.5 10h17"/></svg>';
  var SPK_CHK_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
  var SPK_CAM_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 8.5h3l1.6-2h6.8L17 8.5h3v10H4z"/><circle cx="12" cy="13" r="3.2"/></svg>';
  /* 2026-12-02 → 12.02 */
  function spkDateText(v){
    var t = String(v || '').trim();
    if (!t) return '';
    var m = t.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    return m ? (m[2] + '.' + m[3]) : t;
  }
  function spkPeriodText(site){
    if (!site) return '';
    var a = spkDateText(site.start), b = spkDateText(site.end);
    return (a && b) ? (a + ' ~ ' + b) : (a || b || '');
  }
  /* v40.18 — 현장 선택 창: 사진 카드 대신 한 줄 목록(대표님 시안).
     [건물 아이콘] 현장명 / 세로 구분선 / 달력 · 기간 / 오른쪽 라디오 원. 고른 줄은 연한 베이지 바탕. */
  var SPK_BLD_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 21V3.8h14V21"/><path d="M3 21h18"/><path d="M8.5 7h1.4M14.1 7h1.4M8.5 10.6h1.4M14.1 10.6h1.4M8.5 14.2h1.4M14.1 14.2h1.4"/><path d="M10.4 21v-3.2h3.2V21"/></svg>';
  /* o = { act, id, name, sub, period, on, edit } */
  function spkCardHTML(o){
    var on = !!o.on;
    return '<div class="spk-row-wrap' + (on ? ' on' : '') + '">'
      + '<button type="button" class="spk-row' + (on ? ' on' : '') + '" data-act="' + esc(o.act) + '" data-id="' + esc(o.id) + '"'
      +   ' aria-pressed="' + (on ? 'true' : 'false') + '">'
      +   '<span class="spk-bld" aria-hidden="true">' + SPK_BLD_ICON + '</span>'
      +   '<span class="spk-txt"><b class="spk-nm">' + esc(o.name || '') + '</b>'
      +     (o.sub ? '<i class="spk-sub">' + esc(o.sub) + '</i>' : '') + '</span>'
      +   (o.period ? '<span class="spk-sep" aria-hidden="true"></span>'
      +     '<span class="spk-dt">' + SPK_CAL_ICON + '<em>' + esc(o.period) + '</em></span>' : '')
      +   '<span class="spk-rdo" aria-hidden="true"></span>'
      + '</button>'
      + '</div>';
  }
  function homeHeroSrc(){
    var site = currentSite();
    return site ? siteCoverSrc(site) : (state.homeHeroImage ? matImageSrc(state.homeHeroImage) : '/img/finish-hero.jpg');
  }
  async function setSiteCoverImage(siteId, img){
    var targetId = siteId || state.currentId || '';
    if (targetId === '__new__'){
      state.newSiteCoverId = img || '';
      if (typeof syncSiteHeroPreview === 'function') syncSiteHeroPreview();
      toast(img ? '대표 이미지를 골랐어요' : '기본 이미지로 되돌렸어요');
      return;
    }
    var site = targetId ? siteById(targetId) : currentSite();
    var nextId = img || '';
    if (site){
      var p = proposalOf(site);
      if (nextId) p.images.__cover = nextId; else delete p.images.__cover;
    } else {
      state.homeHeroImage = nextId;
    }
    var res = await mutate(
      { action: 'set-home-hero', siteId: site ? site.id : '', imageId: nextId },
      nextId ? '대표 이미지를 바꿨어요' : '기본 이미지로 되돌렸어요'
    );
    if (typeof syncSiteHeroPreview === 'function') syncSiteHeroPreview();
    if (typeof refreshHomeSitePickerThumbs === 'function') refreshHomeSitePickerThumbs();
    return res;
  }
  async function setHomeHeroImage(img){
    return setSiteCoverImage(state.coverTargetSiteId || state.currentId || '', img);
  }
  async function setSpaceImage(spaceKey, img){
    if (spaceKey === '__home_hero' || spaceKey === '__cover') return setSiteCoverImage(state.coverTargetSiteId || state.currentId || '', img);
    var site = currentSite();
    if (!site) return null;
    var p = proposalOf(site);
    if (img) p.images[spaceKey] = img; else delete p.images[spaceKey];
    return saveProposal(p, img ? '대표 이미지를 넣었어요' : '기본 이미지로 되돌렸어요');
  }

  /* ---------- v38.9 구역별 수기 항목 ----------
     카탈로그에 없는 자재·자재명이 다른 현장 자재를 구역마다 한 줄씩 직접 적는다.
     저장은 site.proposal.manual[공간키] 한 곳 — 제안서 그 구역 페이지와 마감재 표에 함께 들어간다. */
  var MANUAL_MAX = 12;
  function manualOf(p, spaceKey){
    var arr = (p && p.manual) ? p.manual[spaceKey] : null;
    return Array.isArray(arr) ? arr : [];
  }
  function manualNorm(d){
    return {
      id: d.id || '',
      label: String(d.label || '').replace(/\s+/g, ' ').trim().slice(0, 30),
      brand: String(d.brand || '').replace(/\s+/g, ' ').trim().slice(0, 40),
      name: String(d.name || '').replace(/\s+/g, ' ').trim().slice(0, 60),
      model: String(d.model || '').replace(/\s+/g, ' ').trim().slice(0, 40),
      spec: String(d.spec || '').replace(/\s+/g, ' ').trim().slice(0, 80),
      memo: String(d.memo || '').replace(/\s+/g, ' ').trim().slice(0, 120),
      color: String(d.color || '').trim().slice(0, 16),
      image: String(d.image || '').trim().slice(0, 300),
      status: d.status === 'todo' ? 'todo' : 'fixed'
    };
  }
  function manualSave(spaceKey, item, okMsg){
    var site = currentSite();
    if (!site) return false;
    var p = proposalOf(site);
    var arr = manualOf(p, spaceKey).slice();
    var it = manualNorm(item);
    if (!it.label && !it.brand && !it.name && !it.model && !it.spec) return false;
    var at = -1;
    for (var i = 0; i < arr.length; i++) if (arr[i].id === it.id){ at = i; break; }
    if (at >= 0){
      arr[at] = Object.assign({}, arr[at], it);
    } else {
      if (arr.length >= MANUAL_MAX){ toast('구역마다 수기 항목은 ' + MANUAL_MAX + '개까지예요'); return false; }
      it.id = 'mn_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      arr.push(it);
    }
    p.manual[spaceKey] = arr;
    /* v39.75 — 공간 상세에서 수기 항목을 저장하면 `직접 입력` 묶음을 열어 새 항목이 바로 보이게. */
    if (state.tab === 'finish' && state.finDetail === spaceKey) state.finCat = '직접 입력';
    saveProposal(p, okMsg || '항목을 저장했어요');
    return true;
  }
  function manualDelete(spaceKey, id){
    var site = currentSite();
    if (!site || !id) return;
    var p = proposalOf(site);
    p.manual[spaceKey] = manualOf(p, spaceKey).filter(function(x){ return x.id !== id; });
    if (!p.manual[spaceKey].length) delete p.manual[spaceKey];
    saveProposal(p, '수기 항목을 지웠어요');
  }
  function manualTitle(m){
    return [m.brand, m.name].filter(Boolean).join(' ') || m.label || m.model || '수기 항목';
  }
  function openManualForm(spaceKey, id){
    if (!state.canEdit || PARTNER_MODE || CLIENT_MODE) return;
    var site = currentSite();
    if (!site) return;
    var sp = propSpaceOf(spaceKey);
    var p = proposalOf(site);
    var found = null;
    var arr = manualOf(p, spaceKey);
    for (var i = 0; i < arr.length; i++) if (arr[i].id === id){ found = arr[i]; break; }
    state.manualEdit = { space: spaceKey, id: found ? found.id : '' };
    state.manualDraft = found ? Object.assign({}, found) : { id: '', label: '', brand: '', name: '', model: '', spec: '', memo: '', color: '', image: '' };
    var ov = document.getElementById('manualOverlay');
    if (!ov) return;
    renderManualForm();
    ov.hidden = false;
    document.body.classList.add('modal-open');
    var first = ov.querySelector('input[name="label"]');
    if (first && first.focus) setTimeout(function(){ try { first.focus(); } catch(e){} }, 60);
    return sp;
  }
  function closeManualForm(){
    var ov = document.getElementById('manualOverlay');
    if (ov && !ov.hidden) ov.hidden = true;
    state.manualEdit = null;
    state.manualDraft = null;
    if (!document.querySelector('.overlay:not([hidden]), .pv-overlay:not([hidden]), .sheetwrap:not([hidden])')) document.body.classList.remove('modal-open');
  }
  function manualField(ov, name){
    var el = ov ? ov.querySelector('[name="' + name + '"]') : null;
    return el ? el : null;
  }
  function renderManualForm(){
    var ov = document.getElementById('manualOverlay');
    if (!ov) return;
    var d = state.manualDraft || {};
    var sp = propSpaceOf((state.manualEdit && state.manualEdit.space) || '');
    var t = document.getElementById('manualTitle');
    var sub = document.getElementById('manualSub');
    if (t) t.textContent = state.manualEdit && state.manualEdit.id ? '항목 수정' : '항목 추가 (수기)';
    if (sub) sub.textContent = sp ? sp.ko : '';
    ['label', 'brand', 'name', 'model', 'spec', 'memo'].forEach(function(k){
      var el = manualField(ov, k);
      if (el) el.value = d[k] || '';
    });
    var del = ov.querySelector('[data-act="manual-del"]');
    if (del) del.hidden = !(state.manualEdit && state.manualEdit.id);
    var picked = ov.querySelector('.manual-picked');
    if (picked){
      picked.hidden = !(d.brand || d.name || d.model || d.spec || d.image);
      picked.innerHTML = (d.brand || d.name || d.model || d.spec)
        ? '<span class="mp-k">카탈로그</span><b>' + esc(matTitle(d) || d.model) + '</b>'
          + '<small>' + esc([d.model, d.spec].filter(Boolean).join(' · ')) + '</small>'
          + '<button type="button" class="linkbtn" data-act="manual-unpick">빼기</button>'
        : '';
    }
  }
  function submitManualForm(form){
    if (!form) return;
    var v = function(n){ var el = form.elements[n]; return el ? String(el.value || '') : ''; };
    var space = state.manualEdit ? state.manualEdit.space : '';
    var d = Object.assign({}, state.manualDraft || {}, {
      label: v('label'), brand: v('brand'), name: v('name'), model: v('model'),
      spec: v('spec'), memo: v('memo')
    });
    if (!d.label && !d.brand && !d.name && !d.model && !d.spec){
      var err = form.querySelector('.err');
      if (err){ err.textContent = '항목명이나 브랜드·제품명 중 하나는 적어 주세요.'; err.hidden = false; }
      return;
    }
    if (!d.label) d.label = d.name || d.brand || '수기 항목';
    if (manualSave(space, d, state.manualEdit && state.manualEdit.id ? '항목을 수정했어요' : '항목을 추가했어요')){
      closeManualForm();
    }
  }

  /* 줄눈 · 케라폭시 */
  function groutOf(p){ return Array.isArray(p.grout) ? p.grout : []; }
  function addGroutRow(){
    var site = currentSite();
    if (!site) return;
    var p = proposalOf(site);
    if (p.grout.length >= 20){ toast('줄눈 항목은 20개까지예요'); return; }
    p.grout.push({ id: uid('gr'), place: '', criteria: '', material: null, status: 'todo' });
    saveProposal(p);
  }
  function updateGroutRow(id, patch){
    var site = currentSite();
    if (!site) return;
    var p = proposalOf(site);
    for (var i = 0; i < p.grout.length; i++){
      if (p.grout[i].id === id){ p.grout[i] = Object.assign({}, p.grout[i], patch); break; }
    }
    queueProposalSave(p, 500);
  }
  function deleteGroutRow(id){
    var site = currentSite();
    if (!site) return;
    var p = proposalOf(site);
    p.grout = p.grout.filter(function(g){ return g.id !== id; });
    saveProposal(p);
  }

  /* 리스트 추가 항목(자재·제품·가전) */
  function addExtraItem(listKey, mat){
    var site = currentSite();
    if (!site || !mat) return;
    var p = proposalOf(site);
    var arr = p.extras[listKey] || (p.extras[listKey] = []);
    if (arr.length >= 30){ toast('추가 항목은 목록마다 30개까지예요'); return; }
    arr.push(Object.assign({ id: uid('ex'), usage: mat.categoryLabel || '', place: '' }, snapshotOf(mat)));
    saveProposal(p);
  }
  function deleteExtraItem(listKey, id){
    var site = currentSite();
    if (!site) return;
    var p = proposalOf(site);
    p.extras[listKey] = (p.extras[listKey] || []).filter(function(e){ return e.id !== id; });
    saveProposal(p);
  }
  /* 선택한 슬롯들을 자재·제품·가전 리스트로 집계한다(같은 자재는 한 줄로 합치고 적용 위치를 모은다).
     제품 슬롯에 고른 자재의 분류가 '빌트인 가전'이면 가전 리스트로 간다. */
  function matKeyOf(m){
    if (!m) return '';
    return String(m.materialId || '') || [m.brand || '', m.name || '', m.model || ''].join('|');
  }
  function propListItems(p, listKey){
    var order = [];
    var map = {};
    function put(m, usage, place, status, extraId){
      if (!m) return;
      var key = (listKey + '#' + matKeyOf(m)).toLowerCase();
      var it = map[key];
      if (!it){
        it = {
          key: key,
          mat: { brand: m.brand || '', name: m.name || '', model: m.model || '', spec: m.spec || '',
            image: m.image || '', color: m.color || '', category: m.category || '', categoryLabel: m.categoryLabel || '' },
          usages: [], places: [], status: status || 'fixed', extraId: extraId || '', todoCount: 0
        };
        map[key] = it;
        order.push(it);
      }
      if (usage && it.usages.indexOf(usage) < 0) it.usages.push(usage);
      if (place && it.places.indexOf(place) < 0) it.places.push(place);
      if (status === 'todo') it.todoCount++;
      return it;
    }
    var i, j;
    var spList = spacesOf(p);
    for (i = 0; i < spList.length; i++){
      var sp = spList[i];
      var slots = slotsOf(p, sp).map(function(x){ return { k: x[0], label: x[1], kind: x[2] === 'product' ? 'product' : 'palette' }; });
      for (j = 0; j < slots.length; j++){
        var sl = slots[j];
        var v = propSlotOf(p, sp.key, sl.k);
        if (!v) continue;
        var isAppliance = (v.category === 'appliance');
        if (listKey === 'appliances'){ if (!isAppliance && sl.kind !== 'product') continue; if (!isAppliance) continue; }
        else if (listKey === 'products'){ if (sl.kind !== 'product' || isAppliance) continue; }
        else { if (sl.kind !== 'palette' || isAppliance) continue; }
        var useLabel = /^제품\s*\d$/.test(sl.label) ? (v.categoryLabel || sl.label) : sl.label;
        put(v, useLabel, sp.ko, v.status);
      }
    }
    var extras = (p.extras && Array.isArray(p.extras[listKey])) ? p.extras[listKey] : [];
    for (i = 0; i < extras.length; i++){
      var e = extras[i];
      put(e, e.usage || e.categoryLabel || '추가 항목', e.place || '', e.status || 'fixed', e.id);
    }
    return order;
  }

  /* ---------- 자재 고르기 시트 ---------- */
  function closeMatPicker(){
    var ov = document.getElementById('matOverlay');
    if (!ov || ov.hidden) return;
    ov.hidden = true;
    state.matPick = null;
    state.matCustomForm = null;
    if (!document.querySelector('.overlay:not([hidden]), .pv-overlay:not([hidden]), .sheetwrap:not([hidden])')) document.body.classList.remove('modal-open');
  }
  function pickSlotMaterial(){
    var pick = state.matPick;
    if (!pick) return null;
    if (pick.mode === 'slot') return propSlotOf(proposalOf(currentSite()), pick.space, pick.item);
    if (pick.mode === 'common'){
      var ci = commonItemOf(commonProposal(), pick.itemId);
      return ci ? (ci.value || null) : null;
    }
    if (pick.mode === 'grout'){
      var gs = groutOf(proposalOf(currentSite()));
      for (var i = 0; i < gs.length; i++) if (gs[i].id === pick.groutId) return gs[i].material || null;
      return null;
    }
    return null;
  }
  function pickTitle(){
    var pick = state.matPick;
    if (!pick) return '자재 고르기';
    if (pick.mode === 'slot'){
      var d = propSlotDef(pick.space, pick.item);
      var lk0 = commonLinkedItem(commonProposal(), pick.space, pick.item);
      return (d ? (d.space.ko + ' · ' + d.label) : '자재 고르기')
        + (lk0 && lk0.active !== false && pick.space !== 'common' ? ' · 공통 연결' : '');
    }
    if (pick.mode === 'common'){
      var ci = commonItemOf(commonProposal(), pick.itemId);
      return '공통 값 · ' + (ci ? ci.label : '공통 항목');
    }
    if (pick.mode === 'grout') return '줄눈 · 케라폭시';
    if (pick.mode === 'extra') return (pick.listKey === 'materials' ? '자재' : (pick.listKey === 'products' ? '제품' : '가전')) + ' 추가';
    return '자재 고르기';
  }
  /* v38.11 — 세라믹 상판은 거래처가 정해져 있다: 안토니·티앤피·윤현상재·인피니티를 칩 맨 앞에. */
  var BRAND_PRIORITY = { '세라믹': ['안토니', '티앤피', '윤현상재', '인피니티'] };
  /* 우선 브랜드는 목록에 없더라도 앞에 세운다(세라믹 4사 등). */
  function brandsWithPriority(list, sub, n){
    var top = topBrands(list, n || 8);
    var pri = BRAND_PRIORITY[sub || ''] || [];
    pri.forEach(function(b){
      if (top.indexOf(b) >= 0) return;
      for (var i = 0; i < list.length; i++) if (list[i].brand === b){ top.push(b); break; }
    });
    return orderBrands(top, sub);
  }
  function orderBrands(brands, sub){
    var pri = BRAND_PRIORITY[sub || ''];
    if (!pri || !pri.length) return brands;
    var front = pri.filter(function(b){ return brands.indexOf(b) >= 0; });
    var rest = brands.filter(function(b){ return front.indexOf(b) < 0; });
    return front.concat(rest);
  }
  function materialCustomFormHTML(){
    var isLib = state.matCustomForm === 'lib';
    var d = state.matEditDraft || {};
    var cats = MAT_CATS.map(function(c){
      return '<option value="' + c[0] + '"' + ((d.category || '') === c[0] ? ' selected' : '') + '>' + esc(c[1]) + '</option>';
    }).join('');
    return '<div class="cform mat-form">'
      + '<form data-form="material" data-lib="' + (isLib ? '1' : '0') + '" data-id="' + esc(d.id || '') + '" novalidate>'
      +   '<div class="two">'
      +     '<label class="field"><span>분류</span><select name="category">' + cats + '</select></label>'
      +     '<label class="field"><span>브랜드</span><input name="brand" maxlength="40" value="' + esc(d.brand || '') + '" placeholder="예: LX하우시스" autocomplete="off"></label>'
      +   '</div>'
      +   '<label class="field"><span>제품명</span><input name="name" maxlength="60" value="' + esc(d.name || '') + '" placeholder="예: 디아망 회벽 화이트" autocomplete="off"></label>'
      +   '<div class="two">'
      +     '<label class="field"><span>모델명 · 품번</span><input name="model" maxlength="40" value="' + esc(d.model || '') + '" placeholder="예: PR002-01" autocomplete="off"></label>'
      +     '<label class="field"><span>규격</span><input name="spec" maxlength="80" value="' + esc(d.spec || '') + '" placeholder="예: 106cm × 15.5m" autocomplete="off"></label>'
      +   '</div>'
      +   '<div class="two">'
      +     '<label class="field"><span>대표 색상 <em>선택 · #RRGGBB</em></span><input name="color" maxlength="16" value="' + esc(d.color || '') + '" placeholder="예: #F1F1F2" autocomplete="off"></label>'
      +     '<label class="field"><span>사진 주소 <em>선택</em></span><input name="image" maxlength="300" value="' + esc(d.image || '') + '" placeholder="https://…" autocomplete="off"></label>'
      +   '</div>'
      +   '<p class="err" hidden></p>'
      +   '<div class="cform-actions">'
      +     '<button type="submit" class="btn primary sm">' + (isLib ? (d.id ? '수정 저장' : '라이브러리에 추가') : '이 자재로 넣기') + '</button>'
      +     '<button type="button" class="btn ghost sm" data-act="mat-custom-cancel">취소</button>'
      +   '</div>'
      + '</form>'
      + (isLib && d.id ? '<div class="cdel"><button type="button" class="linkbtn" data-act="lib-del" data-id="' + esc(d.id) + '">이 자재 삭제</button></div>' : '')
      + '</div>';
  }
  /* 직접 입력 — 라이브러리에 넣지 않고 지금 슬롯에만 적어 넣는다(수동 입력). */
  function submitCustomMaterial(form){
    var v = function(n){ var el = form.elements[n]; return el ? String(el.value || '').replace(/\s+/g, ' ').trim() : ''; };
    var cat = v('category');
    var m = { id: '', category: cat, categoryLabel: matCatLabel(cat), brand: v('brand'), name: v('name'),
      model: v('model'), spec: v('spec'), color: v('color'), image: v('image') };
    if (!m.brand && !m.name && !m.model){
      var err = form.querySelector('.err');
      if (err){ err.textContent = '브랜드 · 제품명 · 모델명 중 하나는 넣어 주세요.'; err.hidden = false; }
      return;
    }
    state.matCustomForm = null;
    state.matEditDraft = null;
    applyPickedMaterial(m);
  }

  /* v39.90 — 제안서(슬롯·공통·줄눈·추가 목록)에 넣을 수 있는 상태인지.
     `전체 보기`로 검수 전 자재를 눈으로 보는 것은 허용하되, 넣기는 막는다. */
  function matProposalGateOn(kind){
    if (kind === 'lib') return false;
    var mk = state.matPick;
    return !!(mk && /^(slot|common|grout|extra)$/.test(String(mk.mode || '')) && !state.matShowAll);
  }
  function applyPickedMaterial(mat){
    var pick = state.matPick;
    if (!pick || !mat) return;
    if (pick.mode !== 'manual' && mat.proposalOk === false){
      toast('검수 완료 자재만 제안서에 넣을 수 있어요');
      return;
    }
    /* v38.18 — 공통 항목의 공통 값은 범위(공통 값만 / 적용 공간에 반영)를 골라 저장한다. */
    if (pick.mode === 'common'){
      var cm = commonItemOf(commonProposal(), pick.itemId);
      closeMatPicker();
      if (cm) openCommonScope({ mode: 'master', itemId: cm.id, mat: mat });
      return;
    }
    if (pick.mode === 'slot'){
      /* 공통 항목에 연결된 슬롯이면 반드시 변경 범위를 고르게 한다. */
      var lk = commonLinkedItem(commonProposal(), pick.space, pick.item);
      if (lk && lk.active !== false){
        closeMatPicker();
        openCommonScope({ mode: 'slot', itemId: lk.id, space: pick.space, mat: mat });
        return;
      }
      state.finFocus = pick.space + '.' + pick.item;
      setSlotMaterial(pick.space, pick.item, mat);
      closeMatPicker();
      toast(mat.brand ? (mat.brand + (mat.name ? ' ' + mat.name : '')) + ' 넣었어요' : '자재를 넣었어요');
      return;
    }
    if (pick.mode === 'grout'){
      var site = currentSite();
      var p = proposalOf(site);
      for (var i = 0; i < p.grout.length; i++){
        if (p.grout[i].id === pick.groutId){
          p.grout[i] = Object.assign({}, p.grout[i], { material: snapshotOf(mat), status: 'fixed' });
          break;
        }
      }
      saveProposal(p);
      closeMatPicker();
      return;
    }
    if (pick.mode === 'extra'){
      addExtraItem(pick.listKey, mat);
      closeMatPicker();
      toast('목록에 추가했어요');
      return;
    }
    /* 수기 항목 작성 중 `카탈로그에서 고르기` — 고른 자재의 브랜드·제품명·규격·사진만 폼에 채운다. */
    if (pick.mode === 'manual'){
      var d = state.manualDraft || {};
      d.brand = mat.brand || '';
      d.name = mat.name || '';
      d.model = mat.model || '';
      d.spec = mat.spec || '';
      d.color = mat.color || '';
      d.image = mat.image || '';
      if (!d.label) d.label = mat.categoryLabel || '항목';
      state.manualDraft = d;
      closeMatPicker();
      renderManualForm();
    }
  }

  /* 썸네일을 크게 — 질감(벽지·타일·수전)을 고르기 전에 눈으로 확인한다. */
  function openMaterialPreview(id){
    var m = matById(id);
    if (!m) return;
    var body = document.getElementById('matPrevBody');
    if (!body) return;
    var src = matImageSrc(m.image);
    var hex = (m.color && /^#[0-9a-fA-F]{3,8}$/.test(m.color)) ? m.color : '';
    body.innerHTML = '<div class="matprev-view">'
      + (src ? '<img class="matprev-img" src="' + esc(src) + '" alt="" referrerpolicy="no-referrer">'
        : '<div class="matprev-img swatch" style="background:' + esc(hex || '#F4F3F1') + '">' + esc(m.categoryLabel || '') + '</div>')
      + '</div>'
      + '<div class="matprev-meta">'
      +   (m.brand ? '<span class="mat-br">' + esc(m.brand) + '</span>' : '')
      +   '<b>' + esc(m.name || m.model) + '</b>'
      +   '<span class="mat-sp">' + esc([m.model, m.spec].filter(Boolean).join(' · ') || m.categoryLabel) + '</span>'
      +   (m.pop ? '<span class="matprev-src">' + esc(matPopSourceLine(m)) + '</span>' : '')
      + '</div>';
    var ov = document.getElementById('matPreview');
    if (ov) ov.hidden = false;
  }
  function closeMaterialPreview(){
    var ov = document.getElementById('matPreview');
    if (ov) ov.hidden = true;
  }

  /* ---------- 자재 라이브러리 화면 ---------- */
  async function saveLibraryMaterial(form){
    var v = function(n){ var el = form.elements[n]; return el ? String(el.value || '').replace(/\s+/g, ' ').trim() : ''; };
    var m = {
      id: form.getAttribute('data-id') || '',
      category: v('category'),
      brand: v('brand'),
      name: v('name'),
      model: v('model'),
      spec: v('spec'),
      color: v('color'),
      image: v('image')
    };
    if (!m.brand && !m.name && !m.model){
      var err = form.querySelector('.err');
      if (err){ err.textContent = '브랜드 · 제품명 · 모델명 중 하나는 넣어 주세요.'; err.hidden = false; }
      return;
    }
    if (state.libBusy) return;
    state.libBusy = true;
    try {
      var body = await apiPost({ action: 'save', material: m }, '/api/materials');
      if (body && Array.isArray(body.materials)){
        state.matCustom = body.materials.map(function(x){ return normMat(x, true); }).filter(Boolean);
        state.matAllCache = null;
        writeMatCache(state.matCustom);
      }
      state.matCustomForm = null;
      state.matEditDraft = null;
      state.libQuery = '';   /* 방금 넣은 자재가 목록에 바로 보이게 검색어를 푼다 */
      state.libShown = MAT_PAGE;
      toast(m.id ? '자재를 수정했어요' : '자재를 추가했어요');
      render();
    } catch(err){
      var e = form.querySelector('.err');
      if (e){ e.textContent = err.message || '서버에 저장하지 못했어요'; e.hidden = false; }
    }
    state.libBusy = false;
  }
  async function deleteLibraryMaterial(id){
    var m = matById(id);
    if (!m) return;
    hhConfirm('「' + matTitle(m) + '」 자재를 라이브러리에서 삭제하시겠습니까?\n이미 제안서에 넣은 자재는 그대로 남습니다.', async function(){
      try {
      var body = await apiPost({ action: 'delete', id: id }, '/api/materials');
      if (body && Array.isArray(body.materials)){
      state.matCustom = body.materials.map(function(x){ return normMat(x, true); }).filter(Boolean);
      state.matAllCache = null;
      writeMatCache(state.matCustom);
      }
      state.matCustomForm = null;
      state.matEditDraft = null;
      toast('자재를 지웠어요');
      render();
      } catch(err){ toast(err.message || '지우지 못했어요'); }
    });
  }

  /* ---------- 마감재 리스트 화면 ---------- */
  function finStatusOf(v){ return (v && v.status === 'todo') ? 'todo' : (v ? 'fixed' : 'empty'); }
  /* v38.19 — 상태는 색만이 아니라 글자와 아이콘으로 함께 알린다(미선택·선택 완료·미정·공통·개별·직접 입력). */
  var FIN_ICO = {
    check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="m4.6 12.4 5 5 9.8-10.8"/></svg>',
    todo: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="8.2"/><path d="M12 7.6v4.6l2.6 1.8"/></svg>',
    empty: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><circle cx="12" cy="12" r="7.4" stroke-dasharray="2.2 3"/></svg>',
    common: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 3.5v17M5 7.5h14M5 16.5h14"/></svg>',
    own: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M5 12h14"/><circle cx="12" cy="12" r="2.4" fill="currentColor" stroke="none"/></svg>',
    manual: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h4l10-10a2.1 2.1 0 0 0-3-3L5 17z"/><path d="m14.5 6.5 3 3"/></svg>',
    pic: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3.6" y="5" width="16.8" height="14" rx="3.2"/><path d="m6.6 16.2 3.6-3.3 2.5 2.1 2.2-1.8 2.5 2.2"/><circle cx="15.5" cy="9.5" r="1.1"/></svg>',
    alert: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4.2 21 20H3z"/><path d="M12 10v4.2M12 17.2h.01"/></svg>'
  };
  function finIco(k){ return '<i class="fic" aria-hidden="true">' + (FIN_ICO[k] || '') + '</i>'; }
  /* 브랜드가 제품명 앞에 그대로 또 들어간 자재(예: `예림 예림 FDP-406S`)는 한 번만 쓴다. */
  function finMatName(v){
    if (!v) return '';
    var b = String(v.brand || ''), n = String(v.name || '');
    if (b && n && n.toLowerCase().indexOf(b.toLowerCase()) === 0) return n;
    return [b, n].filter(Boolean).join(' ') || String(v.model || '');
  }
  /* 값은 있지만 규격이 비었거나 출처가 없는 자재 — 고르긴 했어도 손봐야 한다. */
  function finInfoNeed(v){
    if (!v || v.status === 'todo') return false;
    if (!String(v.spec || '').trim()) return true;
    var full = v.materialId ? matById(String(v.materialId)) : null;
    if (full && full.sourceStatus === '누락') return true;
    return false;
  }
  /* 공간 머리의 진행 배지 — `선택 완료 / 전체`를 `4/6` 한 알로 보여 주고,
     다 채운 공간은 체크와 초록 톤으로 바뀐다(글자만으로는 100%가 눈에 안 들어온다). */
  function finRatioHTML(s){
    s = s || { n: 0, done: 0 };
    var full = s.n > 0 && s.done >= s.n;
    return '<div class="fin-ratio' + (full ? ' done' : '') + (s.n && !s.done ? ' zero' : '') + '"'
      + ' title="선택 완료 ' + s.done + ' / 전체 ' + s.n + '">'
      + (full ? finIco('check') : '')
      + '<b>' + s.done + '</b><span class="fin-ratio-n">/' + s.n + '</span>'
      + '</div>';
  }
  function finStateChip(st){
    if (st === 'fixed') return '<span class="fst done">' + finIco('check') + '선택 완료</span>';
    if (st === 'info') return '<span class="fst info" title="규격·출처가 비어 있거나 임시값(미정)입니다">' + finIco('alert') + '확인 필요</span>';
    if (st === 'todo') return '<span class="fst todo">' + finIco('todo') + '미정</span>';
    return '<span class="fst empty">' + finIco('empty') + '미선택</span>';
  }
  /* v38.31 — 줄 모양을 하나로 통일한다.
     `썸네일(정사각) | 항목명 / 브랜드 제품명 / 모델·규격 | 상태 | ›`
     아직 안 고른 항목도 같은 칸에 단정한 빈 사진 박스를 두어, 고른 줄과 섞여도 세로줄이 흐트러지지 않는다. */
  function finSlotRowHTML(space, item, p){
    p = p || proposalOf(currentSite());
    var v = propSlotOf(p, space.key, item[0]);
    var rowKey = space.key + '.' + item[0];
    var st = finStatusOf(v);
    var showSt = (st === 'fixed' && finInfoNeed(v)) ? 'info' : st;
    var tags = v
      ? finStateChip(showSt) + commonSlotChipHTML(p, space.key, item[0])
      : commonSlotChipHTML(p, space.key, item[0]);
    var row = '<button type="button" class="finrow' + (!v ? ' is-empty' : '') + (v && st === 'todo' ? ' is-todo' : '') + '"'
      + ' data-row="' + esc(rowKey) + '" data-act="mat-open" data-space="' + esc(space.key) + '" data-item="' + esc(item[0]) + '">'
      + (v ? matSwatchHTML(v, 'fr-sw')
           : '<span class="fr-sw fr-sw-empty" aria-hidden="true">' + FIN_ICO.pic + '</span>')
      + '<span class="fr-t">'
      +   (v
            ? '<span class="fr-k">' + esc(item[1]) + '</span>'
              + '<span class="fr-v">'
              +   '<b class="fr-b">' + esc(finMatName(v) || v.model) + '</b>'
              +   '<small class="fr-m">' + esc([v.model, v.spec, v.colorName].filter(Boolean).join(' · ') || v.categoryLabel || '') + '</small>'
              + '</span>'
            : '<span class="fr-v">'
              +   '<b class="fr-b fr-b-empty">' + esc(item[1]) + '</b>'
              +   '<small class="fr-m">아직 고르지 않았어요 · 눌러서 자재 고르기</small>'
              + '</span>')
      + '</span>'
      + '<span class="fr-tags">' + tags + '</span>'
      + '<span class="fr-arrow" aria-hidden="true">›</span>'
      + '</button>';
    var menu = state.slotMenu === rowKey
      ? '<div class="fr-menu">'
        + '<button type="button" data-act="slot-rename" data-space="' + esc(space.key) + '" data-item="' + esc(item[0]) + '">이름 바꾸기</button>'
        + (v ? '<button type="button" data-act="fin-multi" data-space="' + esc(space.key) + '" data-item="' + esc(item[0]) + '">다른 항목에도 넣기</button>' : '')
        + '<button type="button" class="del" data-act="slot-del" data-space="' + esc(space.key) + '" data-item="' + esc(item[0]) + '">이 항목 숨기기</button>'
        + '</div>'
      : '';
    return '<div class="fr-wrap' + (state.slotMenu === rowKey ? ' open' : '') + '">' + row
      + '<button type="button" class="fr-more" data-act="slot-menu" data-space="' + esc(space.key) + '" data-item="' + esc(item[0]) + '" aria-label="' + esc(item[1]) + ' 항목 편집">⋯</button>'
      + menu + '</div>';
  }
  function finManualRowHTML(spaceKey, m){
    var sw = (m.image || m.color) ? matSwatchHTML(m, 'fr-sw')
      : '<span class="fr-sw fr-sw-empty" aria-hidden="true">' + FIN_ICO.manual + '</span>';
    return '<div class="finrow manual" data-space="' + esc(spaceKey) + '" data-id="' + esc(m.id) + '">'
      + '<button type="button" class="fr-main" data-act="manual-open" data-space="' + esc(spaceKey) + '" data-id="' + esc(m.id) + '">'
      +   sw
      +   '<span class="fr-t">'
      +     '<span class="fr-k">' + esc(m.label || '수기 항목') + '</span>'
      +     '<span class="fr-v">'
      +       '<b class="fr-b">' + esc(manualTitle(m)) + '</b>'
      +       '<small class="fr-m">' + esc([m.model, m.spec, m.memo].filter(Boolean).join(' · ') || '직접 입력') + '</small>'
      +     '</span>'
      +   '</span>'
      +   '<span class="fr-tags"><span class="fst manual">' + finIco('manual') + '직접 입력</span></span>'
      + '</button>'
      + '<button type="button" class="fr-del" data-act="manual-del-row" data-space="' + esc(spaceKey) + '" data-id="' + esc(m.id) + '">삭제</button>'
      + '</div>';
  }
  /* 지금 보이는 구역 — 아직 고르지 않았으면 전체. (v39.70: `공통` 구역 제거) */
  function finSpaceCurrent(){
    if (state.finSpace === undefined || state.finSpace === null) return '';
    var cur = String(state.finSpace || '');
    return HIDDEN_SPACES[cur] ? '' : cur;
  }
  /* 공간 하나의 집계 — 항목 수·선택 완료·미정·미선택·수기. */
  function finSpaceStat(p, sp){
    var s = { n: 0, done: 0, todo: 0, empty: 0, manual: 0, info: 0 };
    finSpaceGroups(p, sp).forEach(function(g){
      s.n += g.n; s.done += g.done; s.todo += g.todo; s.empty += g.empty;
      g.rows.forEach(function(r){ if (r.st === 'fixed' && finInfoNeed(r.v)) s.info++; });
    });
    s.manual = manualOf(p, sp.key).length;
    s.n += s.manual; s.done += s.manual;
    return s;
  }
  /* 지금 공간을 크게, 앞뒤로 바로 넘긴다(폰에서 칩 줄을 헤매지 않게).
     mode — `todo`(미정만) · `empty`(미선택만)이면 그 수를 앞세운다. */
  function finSpaceBarHTML(spaces, onlySpace, stat, mode){
    var idx = -1, i;
    for (i = 0; i < spaces.length; i++) if (spaces[i].key === onlySpace) idx = i;
    var cur = idx >= 0 ? spaces[idx] : null;
    var s = cur ? (stat[cur.key] || {}) : null;
    var prev = idx > 0 ? spaces[idx - 1] : null;
    var next = idx >= 0 && idx < spaces.length - 1 ? spaces[idx + 1] : null;
    var nowText;
    if (cur) nowText = (mode === 'todo')
      ? ('미정 <b>' + (s.todo || 0) + '</b> / ' + s.n + ' · 여기서 하나씩 채우세요')
      : (mode === 'empty')
        ? ('미선택 <b>' + (s.empty || 0) + '</b> / ' + s.n + ' · 고르면 바로 빠집니다')
        : ('선택 <b>' + s.done + '</b> / ' + s.n + (s.todo ? ' · 미정 <b>' + s.todo + '</b>' : '') + (s.empty ? ' · 미선택 <b>' + s.empty + '</b>' : ''));
    else nowText = (mode === 'empty')
      ? ('공간 ' + spaces.length + '곳 · 미선택 항목만 모았습니다')
      : ('공간 ' + spaces.length + '곳 · 항목을 누르면 자재를 고릅니다');
    return '<div class="fin-bar">'
      + '<button type="button" class="fb-step" data-act="fin-step" data-step="-1"' + ((prev || idx < 0) ? '' : ' disabled') + ' aria-label="이전 공간">'
      +   '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="m14.5 5.5-7 6.5 7 6.5"/></svg>'
      + '</button>'
      + '<div class="fb-now">'
      +   '<b>' + esc(cur ? cur.ko : '전체 공간') + '</b>'
      +   '<span>' + nowText + '</span>'
      + '</div>'
      + '<button type="button" class="fb-step" data-act="fin-step" data-step="1"' + ((next || idx < 0) ? '' : ' disabled') + ' aria-label="다음 공간">'
      +   '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="m9.5 5.5 7 6.5-7 6.5"/></svg>'
      + '</button>'
      + '</div>';
  }
  function finGroupOpen(sp, name){
    var k = sp.key + '|' + name;
    return state.finClosed[k] !== true;
  }
  function renderFinishView(view){
    /* v38.47 — 마감재 화면은 app-finish.js 의 새 시안 화면이 그린다.
       (옛 화면 코드는 그대로 남겨 두어, 새 파일을 못 받은 기기에서도 화면이 뜨게 한다.) */
    if (typeof fxRenderFinish === 'function'){ fxRenderFinish(view); return; }
    var site = currentSite();
    if (!state.canEdit || PARTNER_MODE || CLIENT_MODE){
      view.innerHTML = '<div class="empty"><h2>관리자만 볼 수 있어요</h2></div>';
      return;
    }
    if (!site){
      view.innerHTML = '<div class="empty"><h2>현장을 먼저 골라 주세요</h2><p>마감재 리스트는 현장마다 따로 저장됩니다.</p></div>';
      return;
    }
    var p = proposalOf(site);
    /* v38.18 — 공통 항목은 처음 열 때 기본 7개·기본 적용 공간으로 보여 준다(값은 그대로). */
    commonSeed(p);
    if (!state.finOverLoaded) loadFinishOver().then(function(){ if (state.tab === 'finish') render(); });

    var spaces = spacesOf(p);
    var stat = {}, grand = { n: 0, done: 0, todo: 0, empty: 0, manual: 0, info: 0 };
    spaces.forEach(function(sp){
      var s = finSpaceStat(p, sp);
      stat[sp.key] = s;
      grand.n += s.n; grand.done += s.done; grand.todo += s.todo; grand.empty += s.empty; grand.manual += s.manual; grand.info += s.info;
    });
    var pct = grand.n ? Math.round((grand.done / grand.n) * 100) : 0;
    /* 공간 빠른 이동 · 미정/미선택만 보기 — 아래 카드들이 이 값을 함께 본다. */
    var onlySpace = finSpaceCurrent();
    var onlyTodo = !!state.finTodoOnly;
    var onlyEmpty = !!state.finEmptyOnly && !onlyTodo;
    var filterMode = onlyTodo ? 'todo' : (onlyEmpty ? 'empty' : '');

    var html = '<section class="fincard fin-top">'
      + '<div class="fin-head"><b>' + esc(site.name) + ' 마감재</b>'
      +   '<span class="ac-note">' + esc(site.pyeong || '') + '</span>'
      +   '<button type="button" class="btn sm ghost" data-act="fin-admin" style="margin-left:auto">항목 관리</button>'
      + '</div>'
      + '<div class="fin-progress"><span style="width:' + pct + '%"></span></div>'
      + '<div class="fin-sum">'
      +   '<span>전체 <b>' + grand.n + '</b></span>'
      +   '<span>선택 완료 <b>' + grand.done + '</b></span>'
      +   (grand.info ? '<span>확인 필요 <b>' + grand.info + '</b></span>' : '')
      +   '<span>미정 <b>' + grand.todo + '</b></span>'
      +   '<span>미선택 <b>' + grand.empty + '</b></span>'
      +   '<span>직접 입력 <b>' + grand.manual + '</b></span>'
      +   '<span class="fsum-pct">' + pct + '%</span>'
      + '</div>'
      + '<div class="fin-legend">'
      +   '<span class="fl-item">' + finIco('empty') + '미선택</span>'
      +   '<span class="fl-item done">' + finIco('check') + '선택 완료</span>'
      +   '<span class="fl-item todo">' + finIco('alert') + '확인 필요</span>'
      +   '<span class="fl-item todo">' + finIco('todo') + '미정</span>'
      +   '<span class="fl-item common">' + finIco('common') + '공통 적용</span>'
      +   '<span class="fl-item own">' + finIco('own') + '개별 설정</span>'
      +   '<span class="fl-item manual">' + finIco('manual') + '직접 입력</span>'
      + '</div>'
      + '<div class="fin-tools">'
      +   '<button type="button" class="btn sm primary" data-act="prop-open-finish"><span>고객 제안서 보기</span></button>'
      +   '<button type="button" class="btn sm" data-act="fin-print">PDF · 인쇄</button>'
      +   '<button type="button" class="btn sm ghost" data-act="space-add">+ 공간 추가</button>'
      + '</div>'
      + '</section>';

    /* v38.18 — 공통 항목 (관리자 전용). 고객·시공자 화면에는 그리지 않는다.
       미정·미선택만 보기 중에는 빠진 항목에 집중하도록 이 관리 카드는 접어 둔다. */
    if (!onlyTodo && !onlyEmpty) html += commonCardHTML(p);

    /* 공간 빠른 이동 · 미정/미선택만 보기 */
    var navChips = '';
    spaces.forEach(function(sp){
      var s = stat[sp.key] || { n: 0, done: 0 };
      navChips += '<button type="button" class="' + (onlySpace === sp.key ? 'on' : '') + '" data-act="fin-space" data-space="' + esc(sp.key) + '">'
        + esc(sp.ko) + '<em class="fin-n">' + s.done + '/' + s.n + '</em></button>';
    });
    navChips += '<button type="button" class="' + (!onlySpace ? 'on' : '') + '" data-act="fin-space" data-space="">전체</button>';
    html += '<div class="fin-nav" id="finNav">'
      + '<div class="cfilter fin-navscroll">' + navChips + '</div>'
      + '<div class="fin-toggles">'
      +   '<button type="button" class="todofilter' + (onlyTodo ? ' on' : '') + '" data-act="fin-todo" aria-pressed="' + (onlyTodo ? 'true' : 'false') + '" title="아직 자재를 확정하지 않은 미정 항목만 봅니다">미정만</button>'
      +   '<button type="button" class="emptyfilter' + (onlyEmpty ? ' on' : '') + '" data-act="fin-empty" aria-pressed="' + (onlyEmpty ? 'true' : 'false') + '" title="자재를 아직 고르지 않은 항목만 모아 봅니다">미선택만</button>'
      + '</div>'
      + '</div>';

    html += finSpaceBarHTML(spaces, onlySpace, stat, filterMode);

    spaces.forEach(function(sp){
      if (onlySpace && onlySpace !== sp.key) return;
      var groups = finSpaceGroups(p, sp);
      var manuals = manualOf(p, sp.key);
      var s = stat[sp.key] || { n: 0, done: 0, todo: 0, empty: 0, manual: 0 };
      var body = '', shown = 0;
      groups.forEach(function(g){
        var rows = '';
        g.rows.forEach(function(r){
          if (onlyTodo && r.st !== 'todo') return;
          if (onlyEmpty && r.st !== 'empty') return;
          rows += finSlotRowHTML(sp, [r.k, r.label, r.mk, r.custom ? 1 : 0], p);
        });
        if (!rows) return;
        shown++;
        var open = finGroupOpen(sp, g.name);
        body += '<div class="fin-grp' + (open ? '' : ' closed') + '">'
          + '<button type="button" class="fg-head" data-act="fin-group" data-space="' + esc(sp.key) + '" data-group="' + esc(g.name) + '" aria-expanded="' + (open ? 'true' : 'false') + '">'
          +   '<svg class="fg-car" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="m9.5 5.5 7 6.5-7 6.5"/></svg>'
          +   '<b>' + esc(g.name) + '</b>'
          +   '<span>선택 <b>' + g.done + '</b> / ' + g.n
          +     (g.todo ? ' · <em class="todo">미정 ' + g.todo + '</em>' : '')
          +     (g.empty ? ' · <em class="empty">미선택 ' + g.empty + '</em>' : '') + '</span>'
          + '</button>'
          + '<div class="fg-body">' + rows + '</div>'
          + '</div>';
      });
      if (manuals.length && !onlyTodo && !onlyEmpty){
        shown++;
        var mOpen = finGroupOpen(sp, '직접 입력');
        body += '<div class="fin-grp' + (mOpen ? '' : ' closed') + '">'
          + '<button type="button" class="fg-head" data-act="fin-group" data-space="' + esc(sp.key) + '" data-group="직접 입력" aria-expanded="' + (mOpen ? 'true' : 'false') + '">'
          +   '<svg class="fg-car" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="m9.5 5.5 7 6.5-7 6.5"/></svg>'
          +   '<b>직접 입력</b><span>' + manuals.length + '개</span>'
          + '</button>'
          + '<div class="fg-body">' + manuals.map(function(m){ return finManualRowHTML(sp.key, m); }).join('') + '</div>'
          + '</div>';
      }
      var isCommon = sp.key === 'common';
      if (onlyEmpty && !body) return;
      if (!onlySpace && !body && !isCommon) return;
      var img = (!isCommon && p.images[sp.key]) ? matImageSrc(p.images[sp.key]) : '';
      html += '<section class="fincard fin-sec' + (isCommon ? ' fin-sec-common' : '') + '" id="fin-' + esc(sp.key) + '">'
        + '<div class="fin-sec-h"><b>' + esc(sp.ko) + '</b><em>' + esc(sp.en) + '</em>'
        +   finRatioHTML(s)
        +   '<button type="button" class="sp-more" data-act="space-menu" data-space="' + esc(sp.key) + '" aria-label="' + esc(sp.ko) + ' 구역 편집">⋯</button>'
        +   (state.spaceMenu === sp.key ? '<div class="fr-menu sp-menu">'
        + '<button type="button" data-act="space-rename" data-space="' + esc(sp.key) + '">이름 바꾸기</button>'
        + '<button type="button" data-act="space-up" data-space="' + esc(sp.key) + '">위로</button>'
        + '<button type="button" data-act="space-down" data-space="' + esc(sp.key) + '">아래로</button>'
        + (p && p._undoSpace && p._undoSpace.entry ? '<button type="button" data-act="space-undo" data-space="' + esc(sp.key) + '">삭제한 공간 되돌리기</button>' : '')
        + '<button type="button" class="del" data-act="space-del" data-space="' + esc(sp.key) + '">공간 삭제</button></div>' : '')
        + '</div>'
        + '<div class="fin-tools">'
        +   (isCommon ? '' : '<button type="button" class="btn sm ghost" data-act="prop-img" data-space="' + esc(sp.key) + '">' + (img ? '대표 이미지 바꾸기' : '대표 이미지 넣기') + '</button>')
        +   (img ? '<button type="button" class="fin-rep" data-act="prop-img" data-space="' + esc(sp.key) + '" aria-label="대표 이미지 크게 보기 · 바꾸기"><img src="' + esc(img) + '" alt="" referrerpolicy="no-referrer"></button>' : '')
        +   (img ? '<button type="button" class="btn sm ghost" data-act="prop-img-clear" data-space="' + esc(sp.key) + '">이미지 지우기</button>' : '')
        +   '<button type="button" class="btn sm" data-act="fin-add-slot" data-space="' + esc(sp.key) + '">+ 항목 추가</button>'
        +   '<button type="button" class="btn sm ghost" data-act="manual-open" data-space="' + esc(sp.key) + '">수기 입력</button>'
        +   '<button type="button" class="linkbtn" data-act="fin-collapse" data-space="' + esc(sp.key) + '">접기·펼치기</button>'
        +   (Array.isArray(p.layout[sp.key]) && p.layout[sp.key].length ? '<button type="button" class="linkbtn" data-act="fin-restore" data-space="' + esc(sp.key) + '">기본 항목 복원</button>' : '')
        + '</div>'
        + (body || '<p class="fin-none">' + (onlyTodo ? '이 공간에는 미정 항목이 없어요.' : (onlyEmpty ? '이 공간은 미선택 항목이 없어요.' : '표시할 항목이 없어요. <b>+ 항목 추가</b>로 하나 넣어 주세요.')) + '</p>')
        + '</section>';
    });

    /* 미선택만 보기에서 빠진 항목이 하나도 없을 때 — 빈 화면 대신 상태를 알린다 */
    if (onlyEmpty && !grand.empty) html += '<section class="fincard"><p class="fin-none">미선택 항목이 없어요. 모든 항목에 자재가 들어가 있습니다.</p></section>';

    /* 줄눈 · 추가 항목은 전체 보기에서만 */
    var tail = '';
    var gs = groutOf(p);
    tail += '<section class="fincard fin-sec">'
      + '<div class="fin-sec-h"><b>줄눈 · 케라폭시</b><em>GROUT / KERAPOXY</em><span>' + gs.length + '곳</span></div>'
      + '<div class="fin-tools"><button type="button" class="btn sm" data-act="grout-add">+ 줄눈 항목</button></div>'
      + (gs.length ? gs.map(function(g){
          return '<div class="gr-row">'
            + '<label class="gr-f"><span>적용 위치</span><input data-grout="place" data-id="' + esc(g.id) + '" maxlength="40" value="' + esc(g.place || '') + '" placeholder="예: 욕실 벽 타일" autocomplete="off"></label>'
            + '<label class="gr-f"><span>적용 기준</span><input data-grout="criteria" data-id="' + esc(g.id) + '" maxlength="120" value="' + esc(g.criteria || '') + '" placeholder="예: 2mm · 동일 색" autocomplete="off"></label>'
            + '<button type="button" class="gr-mat" data-act="mat-open" data-mode="grout" data-grout="' + esc(g.id) + '">'
            +   (g.material ? matSwatchHTML(g.material, 'fr-sw') : '<span class="fr-sw noimg">—</span>')
            +   '<span class="fr-v"><b class="fr-b' + (g.material ? '' : ' todo') + '">' + esc(g.material ? (matTitle(g.material) || g.material.model) : '선정 색상 · 자재 고르기') + '</b>'
            +   '<small class="fr-m">' + esc(g.material ? ([g.material.model, g.material.spec].filter(Boolean).join(' · ') || g.material.categoryLabel) : '눌러서 고르세요') + '</small></span>'
            + '</button>'
            + '<button type="button" class="gr-del" data-act="grout-del" data-id="' + esc(g.id) + '">이 줄 삭제</button>'
            + '</div>';
        }).join('') : '<p class="mat-note">아직 줄눈 항목이 없어요. <b>+ 줄눈 항목</b>으로 적용 위치와 색을 적어 두세요.</p>')
      + '</section>';
    ['materials', 'products', 'appliances'].forEach(function(listKey){
      var label = listKey === 'materials' ? '자재' : (listKey === 'products' ? '제품' : '가전');
      var ex = (p.extras && p.extras[listKey]) ? p.extras[listKey] : [];
      tail += '<section class="fincard fin-sec">'
        + '<div class="fin-sec-h"><b>' + label + ' 리스트 추가 항목</b><span>' + ex.length + '개</span></div>'
        + '<div class="fin-tools"><button type="button" class="btn sm ghost" data-act="mat-extra" data-list="' + listKey + '">+ ' + label + ' 추가</button></div>'
        + (ex.length ? ex.map(function(e){
            return '<div class="finrow finrow-extra">'
              + matSwatchHTML(e, 'fr-sw')
              + '<span class="fr-t">'
              +   '<span class="fr-k">' + esc(e.usage || e.categoryLabel || '추가') + '</span>'
              +   '<span class="fr-v"><b class="fr-b">' + esc(matTitle(e) || e.model) + '</b>'
              +   '<small class="fr-m">' + esc([e.model, e.spec].filter(Boolean).join(' · ') || e.place || '') + '</small></span>'
              + '</span>'
              + '<span class="fr-tags">'
              +   '<span class="fst manual">' + finIco('manual') + '추가</span>'
              +   '<button type="button" class="gr-del" data-act="mat-extra-del" data-list="' + listKey + '" data-id="' + esc(e.id) + '">삭제</button>'
              + '</span>'
              + '</div>';
          }).join('') : '<p class="mat-note">제안서 뒤쪽 리스트에만 넣고 싶은 항목을 여기서 더할 수 있어요.</p>')
        + '</section>';
    });
    if (!onlySpace && !onlyEmpty) html += tail;

    /* 화면용 목록과 인쇄용 A4 표를 나눠 담는다 — 인쇄에서는 목록(.fin-live)을 걷어낸다. */
    paintView(view, '<div class="fin-live">' + html + '</div>' + finishPaperHTML(site, p));
    /* v40 — 넣기로 돌아온 자리를 2.6초 동안 다시 강조한다. 그 사이 화면이 다시 그려져도
       key 를 기억해 두었다가 같은 줄에 표시를 다시 붙인다(렌더 한 번에 사라지지 않게). */
    var flashKey = (typeof state.finFocus === 'string') ? state.finFocus : '';
    if (!flashKey && state.finFlashKey && Date.now() - (state.finFlashAt || 0) < 2600) flashKey = state.finFlashKey;
    if (flashKey){
      var fel = view.querySelector('.finrow[data-row="' + flashKey + '"]');
      if (fel){
        if (state.finFocus){ try { fel.scrollIntoView({ block: 'center' }); } catch(e){} }
        fel.classList.add('fin-flash');
        state.finFlashKey = flashKey;
        state.finFlashAt = Date.now();
        if (!state.finFlashTimer){
          state.finFlashTimer = setTimeout(function(){
            state.finFlashKey = ''; state.finFlashAt = 0; state.finFlashTimer = null;
            var on = document.querySelectorAll('.fin-flash');
            for (var fi2 = 0; fi2 < on.length; fi2++) on[fi2].classList.remove('fin-flash');
          }, 2600);
        }
      }
      state.finFocus = '';
    }
  }

  /* ================= v38.19 — 항목 관리 (관리자 전용) =================
     공간(종류)마다 항목을 추가·이름·그룹·분류 연결·노출·순서까지 바꾼다.
     저장은 Redis `hhauz:finish-items` — 현장·공정·정산 데이터는 건드리지 않는다.
     기본 항목은 지우지 않고 `중지`(숨김)만 한다 — 연결된 제품·과거 현장 값이 그대로 남는다. */
  function finFaKey(it){ return state.faKind + '.' + it.k; }
  function renderFinAdmin(){
    var body = document.getElementById('finAdmBody');
    if (!body) return;
    var kind = state.faKind || 'common';
    var list = finCatalog(kind);
    var tabs = '';
    FIN_KINDS.forEach(function(k){
      tabs += '<button type="button" class="fa-tab' + (kind === k ? ' on' : '') + '" data-act="fa-kind" data-kind="' + k + '">'
        + esc(FIN_KIND_LABEL[k]) + '</button>';
    });
    var h = '<div class="fa-tabs">' + tabs + '</div>'
      + '<p class="fa-note"><b>' + esc(FIN_KIND_SPACES[kind] || FIN_KIND_LABEL[kind]) + '</b>에 함께 적용됩니다. 현장마다 이름·순서를 따로 바꾸려면 마감재 리스트의 <b>⋯</b>에서 하세요.</p>'
      + '<div class="fa-list">';
    var site0 = currentSite();
    var p0 = site0 ? proposalOf(site0) : null;
    var spOfKind = null;
    if (p0){
      var sps0 = spacesOf(p0);
      for (var si = 0; si < sps0.length; si++) if (finKindOfSpace(sps0[si]) === kind){ spOfKind = sps0[si]; break; }
    }
    list.forEach(function(it){
      var on = it.on !== false;
      var ftext = (it.f && it.f.length) ? finLinkText(it.f) : '연결된 분류 없음 · 전체에서 찾기';
      var cur0 = (spOfKind && p0) ? propSlotOf(p0, spOfKind.key, it.k) : null;
      h += '<div class="fa-row' + (on ? '' : ' off') + '">'
        + '<div class="fa-main"><b>' + esc(it.label) + '</b>'
        +   '<span class="fa-badge">' + (it.mk === 'product' ? '제품' : '자재') + '</span>'
        +   (it.added ? '<span class="fa-badge add">추가</span>' : '')
        +   '<small>' + esc(it.g) + ' · ' + esc(ftext) + '</small>'
        +   '<small class="fa-cur">' + (spOfKind ? ('이 현장 · ' + esc(spOfKind.ko) + ' · ' + (cur0 ? esc(finMatName(cur0) || cur0.model) : '미선택')) : '') + '</small>'
        + '</div>'
        + '<div class="fa-acts">'
        +   '<button type="button" data-act="fa-up" data-k="' + esc(it.k) + '" aria-label="위로">↑</button>'
        +   '<button type="button" data-act="fa-down" data-k="' + esc(it.k) + '" aria-label="아래로">↓</button>'
        +   '<button type="button" data-act="fa-rename" data-k="' + esc(it.k) + '">이름</button>'
        +   '<button type="button" data-act="fa-group" data-k="' + esc(it.k) + '">그룹</button>'
        +   '<button type="button" data-act="fa-cat" data-k="' + esc(it.k) + '">분류</button>'
        +   '<button type="button" data-act="fa-toggle" data-k="' + esc(it.k) + '">' + (on ? '중지' : '복구') + '</button>'
        +   (spOfKind
            ? '<button type="button" data-act="fa-link" data-k="' + esc(it.k) + '">' + (cur0 ? '제품 변경' : '제품 연결') + '</button>'
              + (cur0 ? '<button type="button" class="del" data-act="fa-unlink" data-k="' + esc(it.k) + '">연결 해제</button>' : '')
            : '<button type="button" disabled title="이 현장에 ' + esc(FIN_KIND_LABEL[kind] || '') + ' 공간이 없어요">공간 없음</button>')
        +   (it.added ? '<button type="button" class="del" data-act="fa-del" data-k="' + esc(it.k) + '">삭제</button>' : '')
        + '</div>'
        + ((state.faCat && state.faCat.k === it.k) ? finCatEditorHTML(it) : '')
        + '</div>';
    });
    if (!list.length) h += '<p class="fin-none">이 공간에는 기본 항목이 없어요. 아래에서 하나 추가해 주세요.</p>';
    h += '</div>';
    h += '<div class="fa-add">'
      + (state.faAdd ? finAddFormHTML(list) : '<button type="button" class="btn sm primary" data-act="fa-add-new">+ 항목 추가</button>')
      + '</div>';
    body.innerHTML = h;
  }
  function finCatEditorHTML(it){
    var picked = {};
    (it.f || []).forEach(function(f){ picked[f.cat] = 1; });
    var boxes = MAT_CATS.map(function(c){
      return '<label class="fa-chk"><input type="checkbox" name="faCat" value="' + c[0] + '"' + (picked[c[0]] ? ' checked' : '') + '> ' + esc(c[1]) + '</label>';
    }).join('');
    var f0 = (it.f && it.f.length === 1) ? it.f[0] : null;
    var subVal = f0 ? (Array.isArray(f0.subs) ? f0.subs.join(', ') : (f0.sub || '')) : '';
    return '<div class="fa-catedit">'
      + '<p class="fa-note">이 항목을 눌렀을 때 먼저 보여 줄 자재 분류입니다. 여러 개를 고르면 <b>관련 분류</b>로 함께 보입니다.</p>'
      + '<div class="fa-chks">' + boxes + '</div>'
      + '<div class="two">'
      +   '<label class="field"><span>세부 분류 <em>선택 · 쉼표</em></span><input id="faSubs" maxlength="120" value="' + esc(subVal) + '" placeholder="예: 가구 도어·PET/PP, 몰딩, 걸레받이"></label>'
      +   '<label class="field"><span>제품명 키워드 <em>선택 · |</em></span><input id="faKw" maxlength="80" value="' + esc(f0 && f0.kw ? f0.kw : '') + '" placeholder="예: 파티션|슬라이딩"></label>'
      + '</div>'
      + '<div class="fa-catact">'
      +   '<button type="button" class="btn sm primary" data-act="fa-cat-save" data-k="' + esc(it.k) + '">저장</button>'
      +   '<button type="button" class="btn sm ghost" data-act="fa-cat-cancel">취소</button>'
      + '</div></div>';
  }
  function finAddFormHTML(list){
    var groups = [], seen = {};
    list.forEach(function(it){ var g = it.g || '기타'; if (!seen[g]){ seen[g] = 1; groups.push(g); } });
    var opts = groups.map(function(g){ return '<option value="' + esc(g) + '">'; }).join('');
    var boxes = MAT_CATS.map(function(c){
      return '<label class="fa-chk"><input type="checkbox" name="faNewCat" value="' + c[0] + '"> ' + esc(c[1]) + '</label>';
    }).join('');
    return '<div class="fa-catform">'
      + '<div class="two">'
      +   '<label class="field"><span>항목 이름</span><input id="faLabel" maxlength="24" placeholder="예: 신발장" autocomplete="off"></label>'
      +   '<label class="field"><span>그룹</span><input id="faGroup" maxlength="16" list="faGroups" placeholder="예: 수납·가구" autocomplete="off"><datalist id="faGroups">' + opts + '</datalist></label>'
      + '</div>'
      + '<div class="two">'
      +   '<label class="field"><span>종류</span><select id="faMk"><option value="palette">자재(마감)</option><option value="product">제품(설비·가전)</option></select></label>'
      +   '<label class="field"><span>제품명 키워드 <em>선택 · |</em></span><input id="faNewKw" maxlength="80" placeholder="예: 파티션|슬라이딩"></label>'
      + '</div>'
      + '<p class="fa-note">연결할 자재 분류를 고르세요. 안 고르면 전체 자재에서 찾습니다.</p>'
      + '<div class="fa-chks">' + boxes + '</div>'
      + '<div class="fa-catact">'
      +   '<button type="button" class="btn sm primary" data-act="fa-add-save">추가</button>'
      +   '<button type="button" class="btn sm ghost" data-act="fa-add-cancel">취소</button>'
      + '</div></div>';
  }
  function openFinAdmin(kind){
    if (!state.canEdit || PARTNER_MODE || CLIENT_MODE) return;
    var sp = propSpaceOf(state.finSpace || '');
    state.finAdmin = true;
    state.faKind = kind || (sp ? finKindOfSpace(sp) : 'entry');
    state.faCat = null;
    state.faAdd = null;
    state.slotMenu = null;
    renderFinAdmin();
    var ov = document.getElementById('finAdmOverlay');
    if (ov){ ov.hidden = false; document.body.classList.add('modal-open'); }
    loadFinishOver().then(function(){ if (state.finAdmin) renderFinAdmin(); });
  }
  function closeFinAdmin(){
    state.finAdmin = false;
    state.faCat = null;
    state.faAdd = null;
    var ov = document.getElementById('finAdmOverlay');
    if (ov) ov.hidden = true;
    if (!document.querySelector('.overlay:not([hidden]), .pv-overlay:not([hidden]), .sheetwrap:not([hidden])')) document.body.classList.remove('modal-open');
  }
  function finFaBusy(on){
    state.faBusy = !!on;
    var btns = document.querySelectorAll('#finAdmBody button');
    for (var i = 0; i < btns.length; i++) btns[i].disabled = !!on;
  }
  function finFaPatch(key, patch, msg){
    if (state.faBusy) return Promise.resolve();
    finFaBusy(true);
    return saveFinishOver('patch', { key: key, patch: patch }).then(function(){
      finFaBusy(false);
      renderFinAdmin();
      if (msg) toast(msg);
      if (state.tab === 'finish') render();
    }).catch(function(err){
      finFaBusy(false);
      toast((err && err.message) || '저장하지 못했어요');
      renderFinAdmin();
    });
  }

  /* ---- 여러 항목에 같은 제품 넣기 ---- */
  function openFinMulti(spaceKey, itemKey){
    var site = currentSite();
    if (!site) return;
    var p = proposalOf(site);
    var v = propSlotOf(p, spaceKey, itemKey);
    if (!v){ toast('먼저 이 항목의 제품을 골라 주세요'); return; }
    var full = matById(v.materialId) || v;
    var cands = [], i, j;
    var spaces = spacesOf(p);
    for (i = 0; i < spaces.length; i++){
      var sp = spaces[i];
      var slots = slotsOf(p, sp);
      for (j = 0; j < slots.length; j++){
        var key = sp.key + '.' + slots[j][0];
        if (key === spaceKey + '.' + itemKey) continue;
        if (propSlotOf(p, sp.key, slots[j][0])) continue;
        var ff = finFiltersOf(sp, slots[j][0]);
        /* 연결 분류가 있는 항목만 — 필터 없는 `제품 1` 같은 칸에 마감재가 들어가지 않게. */
        var ok = ff.f.length && ff.f.some(function(f){ return matLinkMatch(full, f); });
        if (!ok) continue;
        cands.push({ key: key, space: sp.ko, label: slots[j][1] });
        if (cands.length >= 40) break;
      }
    }
    if (!cands.length){ toast('같은 분류를 쓰는 빈 항목이 없어요'); return; }
    state.finMulti = { from: spaceKey + '.' + itemKey, mat: v, cands: cands, pick: {} };
    renderFinMulti();
    var ov = document.getElementById('finMultiOverlay');
    if (ov){ ov.hidden = false; document.body.classList.add('modal-open'); }
  }
  function renderFinMulti(){
    var body = document.getElementById('finMultiBody');
    var m = state.finMulti;
    if (!body || !m) return;
    var bySpace = {}, order = [];
    m.cands.forEach(function(c){
      if (!bySpace[c.space]){ bySpace[c.space] = []; order.push(c.space); }
      bySpace[c.space].push(c);
    });
    var html = '<div class="fm-mat">' + matSwatchHTML(m.mat, 'fr-sw')
      + '<span class="fr-v"><b class="fr-b">' + esc(matTitle(m.mat) || m.mat.model) + '</b>'
      + '<small class="fr-m">' + esc([m.mat.model, m.mat.spec].filter(Boolean).join(' · ') || m.mat.categoryLabel || '') + '</small></span></div>'
      + '<p class="fa-note">같은 분류를 쓰는 빈 항목만 보여 줍니다. 넣을 항목을 고르세요.</p>';
    order.forEach(function(spName){
      html += '<div class="fm-g"><div class="mgroup-h"><b>' + esc(spName) + '</b><span>' + bySpace[spName].length + '</span></div>';
      bySpace[spName].forEach(function(c){
        var on = !!m.pick[c.key];
        html += '<button type="button" class="fm-row' + (on ? ' on' : '') + '" data-act="fin-multi-toggle" data-key="' + esc(c.key) + '">'
          + '<span class="fm-bx">' + (on ? '✓' : '') + '</span><span class="fm-l">' + esc(c.label) + '</span></button>';
      });
      html += '</div>';
    });
    body.innerHTML = html
      + '<div class="fa-catact"><button type="button" class="btn sm primary" data-act="fin-multi-apply">'
      + Object.keys(m.pick).length + '개 항목에 넣기</button>'
      + '<button type="button" class="btn sm ghost" data-act="fin-multi-close">닫기</button></div>';
  }
  function closeFinMulti(){
    state.finMulti = null;
    var ov = document.getElementById('finMultiOverlay');
    if (ov) ov.hidden = true;
    if (!document.querySelector('.overlay:not([hidden]), .pv-overlay:not([hidden]), .sheetwrap:not([hidden])')) document.body.classList.remove('modal-open');
  }
  function applyFinMulti(){
    var m = state.finMulti;
    var site = currentSite();
    if (!m || !site) return;
    var keys = Object.keys(m.pick);
    if (!keys.length){ toast('넣을 항목을 골라 주세요'); return; }
    var p = proposalOf(site);
    keys.forEach(function(k){
      var at = k.indexOf('.');
      var sk = k.slice(0, at), ik = k.slice(at + 1);
      p.slots[k] = Object.assign({}, m.mat, { status: 'fixed' });
      /* 공통 항목에 연결된 슬롯이면 그 자리만 바뀐 것으로 표시한다(다른 공간 값은 그대로). */
      var lk = commonLinkedItem(p, sk, ik);
      if (lk && lk.active !== false && p.common && p.common.overrides) p.common.overrides[k] = { at: nowIso(), by: '관리자' };
    });
    saveProposal(p, keys.length + '개 항목에 넣었어요');
    closeFinMulti();
    render();
  }

  function finishPaperRows(p){
    var groups = [];
    spacesOf(p).forEach(function(sp){
      var rows = [];
      slotsOf(p, sp).forEach(function(it){
        var v = propSlotOf(p, sp.key, it[0]);
        if (v) rows.push({ label: it[1], v: v });
      });
      /* v38.9 — 구역별 수기 항목도 같은 표에 한 줄씩. */
      manualOf(p, sp.key).forEach(function(m){
        rows.push({ label: m.label || '수기 항목', v: m, memo: m.memo || '', manual: true });
      });
      if (rows.length) groups.push({ title: sp.ko, rows: rows });
    });
    if (groutOf(p).length){
      groups.push({ title: '줄눈 · 케라폭시', rows: groutOf(p).map(function(g){
        return { label: g.place || '줄눈', v: g.material, criteria: g.criteria || '', status: g.status };
      }) });
    }
    ['materials', 'products', 'appliances'].forEach(function(listKey){
      var ex = (p.extras && p.extras[listKey]) ? p.extras[listKey] : [];
      if (!ex.length) return;
      groups.push({ title: listKey === 'materials' ? '자재 추가' : (listKey === 'products' ? '제품 추가' : '가전 추가'),
        rows: ex.map(function(e){ return { label: e.usage || e.categoryLabel || '추가', v: e, status: e.status }; }) });
    });
    return groups;
  }
  function finishPaperHTML(site, p){
    var groups = finishPaperRows(p);
    var today = new Date();
    var dateText = today.getFullYear() + '.' + pad2(today.getMonth() + 1) + '.' + pad2(today.getDate());
    var body = '';
    groups.forEach(function(g){
      g.rows.forEach(function(r, i){
        var v = r.v;
        var st = (r.status === 'todo' || !v || v.status === 'todo') ? '미정' : '확정';
        body += '<tr' + (i === 0 ? ' class="grp"' : '') + '>'
          + '<td class="sp">' + (i === 0 ? esc(g.title) : '') + '</td>'
          + '<td>' + esc(r.label) + '</td>'
          + '<td>' + esc(v ? v.brand : '') + '</td>'
          + '<td>' + esc(v ? (v.name || '') : '') + (v && v.model ? '<br><span class="sub">' + esc(v.model) + '</span>' : '') + '</td>'
          + '<td>' + esc(v ? [v.spec, r.criteria, r.memo].filter(Boolean).join(' · ') : (r.criteria || '')) + '</td>'
          + '<td class="ph">' + (v ? matSwatchHTML(v, 'fp-sw') : '') + '</td>'
          + '<td class="st">' + st + '</td>'
          + '</tr>';
      });
    });
    var count = 0;
    groups.forEach(function(g){ count += g.rows.length; });
    return '<div class="fin-paper">'
      + '<div class="fp-head">'
      +   '<div class="fp-logo"><b>' + esc(BRAND.mark) + '</b><span>' + esc(BRAND.name) + '</span></div>'
      +   '<span class="fp-kind">FINISH SCHEDULE</span>'
      + '</div>'
      + '<h1 class="fp-title">공간별 마감재 리스트</h1>'
      + '<p class="fp-meta">' + esc(site.name) + (site.pyeong ? ' · ' + esc(site.pyeong) : '') + ' / ' + dateText + ' / 자재 ' + count + '개</p>'
      + '<table class="fp-table"><colgroup><col style="width:16mm"><col style="width:42mm"><col style="width:34mm"><col style="width:78mm"><col style="width:67mm"><col style="width:20mm"><col style="width:14mm"></colgroup><thead><tr>'
      +   '<th class="sp">공간</th><th>품목/위치</th><th>브랜드</th><th>제품명 · 모델</th><th>규격 / 옵션</th><th class="ph">자재 사진</th><th class="st">상태</th>'
      + '</tr></thead><tbody>' + body + '</tbody></table>'
      + '<p class="fp-note">본 화면은 실제 제품과 다소 차이가 있을 수 있으니 반드시 상담 후 선택 부탁드립니다.</p>'
      + '<div class="fp-foot"><span>' + esc(BRAND.mark) + ' / MATERIAL LIBRARY</span><b>' + esc(BRAND.name) + '</b></div>'
      + '</div>';
  }

  /* ================= v40.72 — 고객 제안서 화면(시안 그대로) =================
     대표님 시안(2026-12-10)의 순서를 그대로 그린다.
       ① 상호명 · PDF · 인쇄 · 제안서 미리보기
       ② 5단계 스텝 바 — 사진 등록 › 자재 인식 › 자재 수정 › 렌더링 › 제안서 완성
       ③ 01. 공간 — 공간 카드(지금 자재 수 · 선택 표시)
       ④ 02. 선택 공간 상세 — 인식된 자재(칸마다 [변경]) + 자재 변경하기 2×2
       ⑤ 03. 렌더링 결과 — 원본 사진 › 렌더링 결과 · 렌더링 실행 / 다시 인식 / 비교 보기
       ⑥ 04. 제안서 미리보기 — A4 가로 제안서(미리보기 창)로 바로
     A4 제안서 13장 · 자재 칸 수정 · PDF 인쇄는 예전 그대로 살아 있다(미리보기 창이 그 A4 를 그린다). */
  var PPP_STEPS = ['사진 등록', '자재 인식', '자재 수정', '렌더링', '제안서 완성'];
  /* 시안의 1.5px 라인 아이콘 — 이 화면만 쓰므로 여기에 둔다(다른 파일 로딩 순서와 무관). */
  var PPP_ICO = {
    tile: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="m12 3.2 8.6 4.6L12 12.4 3.4 7.8z"/><path d="m3.4 12.2 8.6 4.6 8.6-4.6"/><path d="m3.4 16.4 8.6 4.6 8.6-4.6"/></svg>',
    wall: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="2.8" y="4" width="11" height="5.4" rx="1.4"/><path d="M13.8 6.7h3.6a1.2 1.2 0 0 1 1.2 1.2v2.6h-6.1v2.4"/><rect x="11" y="13" width="2.6" height="7.8" rx="1.3"/></svg>',
    light: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3a5.7 5.7 0 0 0-3.2 10.4c.6.4.9 1 .9 1.7v.5h4.6v-.5c0-.7.3-1.3.9-1.7A5.7 5.7 0 0 0 12 3z"/><path d="M9.7 18.3h4.6M10.6 20.7h2.8"/></svg>',
    etc: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"><rect x="3.4" y="3.4" width="7.2" height="7.2" rx="1.4"/><rect x="13.4" y="3.4" width="7.2" height="7.2" rx="1.4"/><rect x="3.4" y="13.4" width="7.2" height="7.2" rx="1.4"/><rect x="13.4" y="13.4" width="7.2" height="7.2" rx="1.4"/></svg>',
    spark: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M11 3.6l1.7 4.6 4.6 1.7-4.6 1.7L11 16.2 9.3 11.6 4.7 9.9l4.6-1.7z"/><path d="M17.6 15.2l.7 1.9 1.9.7-1.9.7-.7 1.9-.7-1.9-1.9-.7 1.9-.7z"/></svg>',
    again: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M20.4 12a8.4 8.4 0 1 1-2.6-6"/><path d="M20.6 4.4v4.8h-4.8"/></svg>',
    cmp: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="2.8" y="4.4" width="8" height="15.2" rx="1.6"/><rect x="13.2" y="4.4" width="8" height="15.2" rx="1.6"/></svg>',
    print: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M6.4 9V3.2h11.2V9"/><path d="M6.4 17.6H4.6a1.8 1.8 0 0 1-1.8-1.8v-4.6a1.8 1.8 0 0 1 1.8-1.8h14.8a1.8 1.8 0 0 1 1.8 1.8v4.6a1.8 1.8 0 0 1-1.8 1.8h-1.8"/><rect x="6.4" y="13.6" width="11.2" height="7.2" rx="1.2"/></svg>',
    doc: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M14.4 2.8H6.6a1.8 1.8 0 0 0-1.8 1.8v14.8a1.8 1.8 0 0 0 1.8 1.8h10.8a1.8 1.8 0 0 0 1.8-1.8V7.4z"/><path d="M14.2 2.8v4.8h4.8"/><path d="M8.6 12.4h6.4M8.6 16h4.4"/></svg>',
    left: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m14.4 5.6-6.4 6.4 6.4 6.4"/></svg>',
    right: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m9.6 5.6 6.4 6.4-6.4 6.4"/></svg>',
    check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="m5.4 12.4 4.6 4.6L18.8 6.6"/></svg>',
    close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    photo: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><rect x="3.2" y="5" width="17.6" height="14" rx="2.4"/><path d="m6.4 16.4 3.7-3.4 2.6 2.2 2.3-1.9 2.6 2.3"/><circle cx="15.4" cy="9.6" r="1.2"/></svg>',
    /* v40.74 — 현장 사진 등록 안내의 카메라 + 아이콘 */
    camadd: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M2.8 8.6a1.8 1.8 0 0 1 1.8-1.8h1.9l1.4-2h5.4l1.4 2h1.5a1.8 1.8 0 0 1 1.8 1.8v7a1.8 1.8 0 0 1-1.8 1.8H4.6a1.8 1.8 0 0 1-1.8-1.8z"/><circle cx="9.5" cy="11.8" r="2.7"/><path d="M19.2 14.6v4.6M16.9 16.9h4.6"/></svg>',
    /* v40.75 — 이미지 렌더링 설정: 작업 지시(클립보드) · 결과 화질(기어) */
    clip: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M9 4.6H7.4A1.6 1.6 0 0 0 5.8 6.2v13.2a1.6 1.6 0 0 0 1.6 1.6h9.2a1.6 1.6 0 0 0 1.6-1.6V6.2a1.6 1.6 0 0 0-1.6-1.6H15"/><rect x="9" y="2.8" width="6" height="3.6" rx="1.2"/><path d="m9.2 11.6 1.6 1.6 3-3.2M9.2 16.4h5.6"/></svg>',
    gear: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3.1"/><path d="M19.2 14.2a1.5 1.5 0 0 0 .3 1.7l.1.1a1.8 1.8 0 1 1-2.5 2.5l-.1-.1a1.5 1.5 0 0 0-2.5 1v.4a1.8 1.8 0 1 1-3.6 0v-.2a1.5 1.5 0 0 0-2.6-1l-.1.1a1.8 1.8 0 1 1-2.5-2.5l.1-.1a1.5 1.5 0 0 0-1-2.5H4.5a1.8 1.8 0 1 1 0-3.6h.2a1.5 1.5 0 0 0 1-2.6l-.1-.1A1.8 1.8 0 1 1 8.1 4.8l.1.1a1.5 1.5 0 0 0 1.7.3h.2A1.5 1.5 0 0 0 11 3.8V3.6a1.8 1.8 0 1 1 3.6 0v.2a1.5 1.5 0 0 0 2.5 1l.1-.1a1.8 1.8 0 1 1 2.5 2.5l-.1.1a1.5 1.5 0 0 0 1 2.5h.4a1.8 1.8 0 1 1 0 3.6h-.2a1.5 1.5 0 0 0-1.4.8z"/></svg>',
    /* v40.74 — 메테리얼 인식하기(스캔) */
    scan: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8.6V6a1.8 1.8 0 0 1 1.8-1.8H8.6M15.4 4.2h2.8A1.8 1.8 0 0 1 20 6v2.6M20 15.4V18a1.8 1.8 0 0 1-1.8 1.8h-2.8M8.6 19.8H6A1.8 1.8 0 0 1 4.2 18v-2.6"/><path d="M8.4 12h7.2"/></svg>'
  };
  function pppSpaces(site){
    if (!site) return [];
    return spacesOf(proposalOf(site)).filter(function(sp){ return sp && sp.key && sp.key !== 'common'; });
  }
  function pppMatCount(p, sp){
    var n = 0;
    slotsOf(p, sp).forEach(function(it){ if (propSlotOf(p, sp.key, it[0])) n++; });
    return n + manualOf(p, sp.key).length;
  }
  function pppRenderRec(p, key){
    return (p && p.render && p.render[key]) ? p.render[key] : null;
  }
  function pppPhotoSrc(p, key){
    var id = (p && p.images) ? p.images[key] : '';
    return id ? matImageSrc(id) : '';
  }
  function pppResultSrc(p, key){
    var rec = pppRenderRec(p, key);
    var id = rec && rec.photoId ? rec.photoId : '';
    return id ? matImageSrc(id) : '';
  }
  /* 스텝 바 상태 — ①사진 ②자재 ③자재 수정(사진 있는 공간 모두 자재가 있음) ④렌더링(사진 있는 공간 모두 결과가 있음).
     다 끝나면 ⑤ 제안서 완성이 활성. */
  function pppStepsOf(site){
    var p = proposalOf(site);
    var img = 0, mat = 0, ren = 0;
    pppSpaces(site).forEach(function(sp){
      if (pppPhotoSrc(p, sp.key)) img++;
      if (pppMatCount(p, sp)) mat++;
      if (pppResultSrc(p, sp.key)) ren++;
    });
    var done = [img > 0, mat > 0, (img > 0 && mat >= img), (img > 0 && ren >= img)];
    var active = 5;
    for (var i = 0; i < done.length; i++){ if (!done[i]){ active = i + 1; break; } }
    return { done: done, active: active, img: img, mat: mat, ren: ren };
  }
  function pppStepsHTML(site){
    var st = pppStepsOf(site);
    var out = '';
    for (var i = 0; i < PPP_STEPS.length; i++){
      var n = i + 1, on = st.active === n, done = !!st.done[i];
      out += '<li class="ppp-step' + (on ? ' on' : '') + (done ? ' done' : '') + '"' + (on ? ' aria-current="step"' : '') + '>'
        + '<span class="ppp-dot">' + (done ? PPP_ICO.check : String(n)) + '</span>'
        + '<b>' + esc(PPP_STEPS[i]) + '</b></li>';
    }
    return '<ol class="ppp-steps" aria-label="제안서 진행 단계">' + out + '</ol>';
  }
  function pppSelKey(site){
    var list = pppSpaces(site);
    if (!list.length) return '';
    var p = proposalOf(site);
    var want = String(state.ppSpace || '');
    var i;
    for (i = 0; i < list.length; i++) if (list[i].key === want) return want;
    for (i = 0; i < list.length; i++) if (pppMatCount(p, list[i])) return list[i].key;
    for (i = 0; i < list.length; i++) if (pppPhotoSrc(p, list[i].key)) return list[i].key;
    return list[0].key;
  }
  function pppSelSpace(site){
    var key = pppSelKey(site);
    var list = pppSpaces(site);
    for (var i = 0; i < list.length; i++) if (list[i].key === key) return list[i];
    return null;
  }
  function pppSpaceCardsHTML(site, selKey){
    var p = proposalOf(site);
    return pppSpaces(site).map(function(sp){
      var n = pppMatCount(p, sp);
      var on = sp.key === selKey;
      return '<button type="button" class="ppp-sp' + (on ? ' is-on' : '') + (n ? '' : ' is-empty') + '"'
        + ' data-act="ppp-space" data-space="' + esc(sp.key) + '" aria-pressed="' + (on ? 'true' : 'false') + '">'
        + '<b>' + esc(sp.ko) + '</b>'
        + '<em>' + (n ? n + '종' : '자재 없음') + '</em>'
        + (on ? '<span class="ppp-spck" aria-hidden="true">' + PPP_ICO.check + '</span>' : '')
        + '</button>';
    }).join('');
  }
  /* 이 공간에 실제로 고른 자재 — 자재 칸(슬롯) + 직접 입력(수기). */
  function pppSpaceRows(p, sp){
    var rows = [];
    slotsOf(p, sp).forEach(function(it){
      var v = propSlotOf(p, sp.key, it[0]);
      if (v) rows.push({ key: it[0], label: it[1], v: v, manual: false });
    });
    manualOf(p, sp.key).forEach(function(m){
      rows.push({ key: '', label: m.label || '직접 입력', v: m, manual: true });
    });
    return rows;
  }
  function pppMatRowHTML(sp, row){
    var v = row.v || {};
    var src = matImageSrc(v.image);
    var sw = row.manual
      ? '<span class="ppp-sw imgbox' + (src ? '' : ' noimg') + '"><span class="sw-fb">' + esc(String(row.label || '수기').slice(0, 2)) + '</span>'
        + (src ? '<img src="' + esc(src) + '" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">' : '') + '</span>'
      : matSwatchHTML(v, 'ppp-sw');
    var sub = [v.brand, v.name || v.model, v.spec, v.color].filter(Boolean).join(' · ') || v.categoryLabel || '';
    return '<div class="ppp-mat">'
      + sw
      + '<div class="ppp-mat-tx"><b>' + esc(row.label) + (v.status === 'todo' ? '<em class="ppp-todo">미정</em>' : '') + '</b>'
      +   '<span>' + esc(sub || '제품 정보 없음') + '</span></div>'
      + '<button type="button" class="ppp-chg"'
      +   (row.manual
          ? ' data-act="manual-open" data-space="' + esc(sp.key) + '" data-id="' + esc(v.id || '') + '"'
          : ' data-act="mat-open" data-space="' + esc(sp.key) + '" data-item="' + esc(row.key) + '"')
      +   '>변경</button>'
      + '</div>';
  }
  /* v40.73 — 인식된 자재를 몇 줄까지 보일지. 폰(≤600px)은 2줄까지만 두고 나머지는 `N종 더 보기`로
     접어, 01~04가 한 화면에 다 들어오게 한다. 넓은 화면은 예전처럼 5줄. */
  function pppMatLimit(){
    try {
      if (typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(max-width:600px)').matches) return 2;
    } catch(e){}
    return 5;
  }
  /* v40.74 — 02 의 머리 줄: `인식된 자재 N종` + 핵심 단추 하나(`메테리얼 인식하기`).
     자재를 고르고 바꾸는 일은 줄마다 붙은 [변경](수정·검토) 하나로 끝낸다 — 2×2 분류 상자는 걷어냈다. */
  function pppMatsHeadHTML(sp, n){
    return '<div class="ppp-lab">'
      + '<b>인식된 자재</b>' + (n ? '<em>' + n + '종</em>' : '')
      + '<button type="button" class="ppp-rec" data-act="ppp-relearn" data-space="' + esc(sp.key) + '">'
      +   PPP_ICO.scan + '<span>메테리얼 인식하기</span></button>'
      + '</div>';
  }
  function pppMatsHTML(site, sp){
    var p = proposalOf(site);
    var rows = pppSpaceRows(p, sp);
    if (!rows.length){
      return pppMatsHeadHTML(sp, 0)
        + '<p class="ppp-none">이 공간에 고른 마감재가 아직 없습니다. 마감재 리스트에서 항목을 고르면 여기에 그대로 모입니다.</p>';
    }
    var lim = pppMatLimit();
    var open = !!state.ppMatMore;
    var show = open ? rows : rows.slice(0, lim);
    var rest = rows.length - show.length;
    return pppMatsHeadHTML(sp, rows.length)
      + '<div class="ppp-mats-l">' + show.map(function(r){ return pppMatRowHTML(sp, r); }).join('') + '</div>'
      + (rest > 0 ? '<button type="button" class="ppp-more" data-act="ppp-more">' + rest + '종 더 보기' + PPP_ICO.right + '</button>' : '')
      + (open && rows.length > lim ? '<button type="button" class="ppp-more" data-act="ppp-more">접기</button>' : '');
  }
  function pppDetailHTML(site, sp){
    var list = pppSpaces(site);
    var i = 0;
    for (var k = 0; k < list.length; k++) if (list[k].key === sp.key) i = k;
    var prevKey = list[(i - 1 + list.length) % list.length].key;
    var nextKey = list[(i + 1) % list.length].key;
    return '<section class="ppp-sec pp-detail-sec">'
      + '<div class="ppp-h"><b>02. 선택 공간 상세</b><span class="ppp-vbar" aria-hidden="true"></span><b class="ppp-cur">' + esc(sp.ko) + '</b>'
      +   '<span class="grow"></span>'
      +   '<span class="ppp-nav">'
      +     '<button type="button" data-act="ppp-space" data-space="' + esc(prevKey) + '" aria-label="이전 공간 · ' + esc(list[(i - 1 + list.length) % list.length].ko) + '">' + PPP_ICO.left + '</button>'
      +     '<button type="button" data-act="ppp-space" data-space="' + esc(nextKey) + '" aria-label="다음 공간 · ' + esc(list[(i + 1) % list.length].ko) + '">' + PPP_ICO.right + '</button>'
      +   '</span></div>'
      + '<div class="ppp-card">' + pppMatsHTML(site, sp) + '</div></section>';
  }
  function pppRenderHTML(site, sp){
    var p = proposalOf(site);
    var orig = pppPhotoSrc(p, sp.key);
    var res = pppResultSrc(p, sp.key);
    var stale = false;
    try { if (typeof sdmState === 'function') stale = !!sdmState(site, sp.key).stale; } catch(e){}
    var ph = function(tx, sub){ return '<span class="ppp-ph">' + PPP_ICO.photo + '<em>' + esc(tx) + '</em>' + (sub ? '<i>' + esc(sub) + '</i>' : '') + '</span>'; };
    return '<section class="ppp-sec">'
      + '<div class="ppp-h"><b>03. 렌더링 결과</b><span class="ppp-sub">(원본과 동일한 구조로 선택한 마감재를 적용한 이미지입니다.)</span></div>'
      + '<div class="ppp-render">'
      +   '<div class="ppp-pair">'
      /* v40.75 — 원본 사진 칸을 누르면 `이미지 렌더링 설정`(사진 등록·작업 지시·화질)으로 들어간다. */
      +     '<button type="button" class="ppp-photo" data-act="ppr-open" data-space="' + esc(sp.key) + '" aria-label="' + esc(sp.ko) + ' 사진·렌더링 설정">'
      +       '<span class="ppp-tag">원본 사진</span>'
      +       (orig ? '<img src="' + esc(orig) + '" alt="' + esc(sp.ko) + ' 원본 사진" loading="lazy" decoding="async" referrerpolicy="no-referrer">' : ph('사진 넣기', '눌러서 원본 사진 등록'))
      +     '</button>'
      +     '<span class="ppp-to" aria-hidden="true">' + PPP_ICO.right + '</span>'
      +     '<button type="button" class="ppp-photo is-res" data-act="ppp-compare" data-space="' + esc(sp.key) + '" aria-label="' + esc(sp.ko) + ' 렌더링 결과 보기">'
      +       '<span class="ppp-tag is-brown">렌더링 결과' + (stale ? ' · 자재 변경됨' : '') + '</span>'
      +       (res ? '<img src="' + esc(res) + '" alt="' + esc(sp.ko) + ' 렌더링 결과" loading="lazy" decoding="async" referrerpolicy="no-referrer">' : ph('아직 렌더링 전', '렌더링 실행을 눌러 주세요'))
      +     '</button>'
      +   '</div>'
      +   '<div class="ppp-racts">'
      +     '<button type="button" class="ppp-rb is-primary" data-act="ppp-run" data-space="' + esc(sp.key) + '">' + PPP_ICO.spark + '<span>렌더링 실행</span></button>'
      +     '<button type="button" class="ppp-rb" data-act="ppp-relearn" data-space="' + esc(sp.key) + '">' + PPP_ICO.again + '<span>다시 인식</span></button>'
      +     '<button type="button" class="ppp-rb" data-act="ppp-compare" data-space="' + esc(sp.key) + '">' + PPP_ICO.cmp + '<span>비교 보기</span></button>'
      +   '</div>'
      + '</div></section>';
  }
  function pppPreviewHTML(site){
    var pages = propDocPages(site).length;
    return '<section class="ppp-sec ppp-prev">'
      + '<div class="ppp-prev-tx"><b>04. 제안서 미리보기</b>'
      +   '<span>선택한 공간의 렌더링 결과와 자재 정보를 A4 가로형 제안서로 확인하세요.</span>'
      +   '<em>' + pages + '장 · A4 가로 · 상호명·자재 칸 수정 그대로</em></div>'
      + '<button type="button" class="ppp-pbtn" data-act="prop-print">' + PPP_ICO.doc + '<span>PDF · 인쇄 미리보기</span>' + PPP_ICO.right + '</button>'
      + '</section>';
  }

  /* ---------- 고객 제안서 화면 ---------- */
  function renderProposalView(view){
    var site = currentSite();
    if (!state.canEdit || PARTNER_MODE || CLIENT_MODE){
      view.innerHTML = '<div class="empty"><h2>관리자만 볼 수 있어요</h2></div>';
      return;
    }
    if (!site){
      view.innerHTML = '<div class="empty"><h2>현장을 먼저 골라 주세요</h2><p>제안서는 현장마다 따로 저장됩니다.</p></div>';
      return;
    }
    /* v40.40 — 제안서 맨 위 상호명. 저장된 값이 없으면 빈 칸(기본 오하우)으로 보인다. */
    var firm = propFirmName(proposalOf(site));
    var list = pppSpaces(site);
    var selKey = pppSelKey(site);
    var sp = pppSelSpace(site);
    var html = '<div class="ppp">'
      + '<div class="ppp-top">'
      +   '<div class="pp-firm">'
      +     '<label class="pp-firm-lb" for="ppFirmName">상호명</label>'
      +     '<input id="ppFirmName" class="pp-firm-in no-box" data-prop="firm" type="text" maxlength="30" inputmode="text" autocomplete="off" spellcheck="false"'
      +       ' placeholder="' + esc(BRAND.name) + '" value="' + esc(firm) + '" aria-label="제안서 최상단 상호명">'
      +   '</div>'
      +   '<div class="ppp-topacts">'
      +     '<button type="button" class="ppp-act is-primary" data-act="prop-print">' + PPP_ICO.print + '<span>PDF · 인쇄</span></button>'
      +     '<button type="button" class="ppp-act" data-act="prop-print">' + PPP_ICO.doc + '<span>제안서 미리보기</span></button>'
      +   '</div>'
      + '</div>'
      + pppStepsHTML(site)
      + '<section class="ppp-sec">'
      +   '<div class="ppp-h"><b>01. 공간</b><span class="ppp-sub">공간을 선택하여 자재를 확인하고 변경하세요.</span>'
      +     '<em class="ppp-cnt">전체 ' + list.length + '개 공간</em></div>'
      +   (list.length
          ? '<div class="ppp-spaces">' + pppSpaceCardsHTML(site, selKey) + '</div>'
          : '<p class="ppp-none">이 현장에는 아직 공간이 없습니다. 마감재 리스트에서 공간을 먼저 만들어 주세요.</p>')
      + '</section>'
      /* v40.73 — 02·03 은 한 묶음(.ppp-b2). 폰은 위아래로 쌓고, PC 는 좌우 2단으로 나눠
         세로 길이를 반으로 줄인다(스크롤 없이 04까지). */
      + '<div class="ppp-b2">'
      +   (sp ? pppDetailHTML(site, sp) : '')
      +   (sp ? pppRenderHTML(site, sp) : '')
      + '</div>'
      + pppPreviewHTML(site)
      /* v40.72 — A4 제안서 13장은 화면 밖에 그대로 그려 둔다.
         `PDF · 인쇄` · `제안서 미리보기` 가 여는 미리보기 창(pvProposalHTML)이 이 .pp-stack 을 그대로 복사해
         예전과 같은 A4(자재 칸 클릭 수정 · 확대/축소 · 인쇄)로 보여 준다. 화면에는 보이지 않는다. */
      + '<div class="ppp-a4" aria-hidden="true"><div class="pp-stack" id="ppStack">'
      + propDocPages(site).map(function(pg){ return propPageHTML(pg, site); }).join('')
      + '</div></div>'
      + '</div>';
    paintView(view, html);
    /* 화면 밖 A4 도 실제 크기로 재야 자재 칸이 페이지를 꽉 채운다(예전 그대로). */
    try { fitProposalBoxHeights(); } catch(e){}
  }

  /* ---------- 원본 · 렌더링 결과 비교 창(v40.72) ---------- */
  function pppCmpEnsure(){
    if (typeof document === 'undefined') return null;
    var ov = document.getElementById('pppCmpOverlay');
    if (ov) return ov;
    ov = document.createElement('div');
    ov.id = 'pppCmpOverlay';
    ov.className = 'ppp-cmp-ov';
    ov.hidden = true;
    document.body.appendChild(ov);
    ov.addEventListener('click', function(e){ if (e.target === ov) pppCompareClose(); });
    document.addEventListener('keydown', function(e){
      if (e.key === 'Escape' && !ov.hidden) pppCompareClose();
    });
    return ov;
  }
  function pppCompareOpen(key){
    var site = currentSite();
    if (!site) return;
    var p = proposalOf(site);
    var sp = null;
    pppSpaces(site).forEach(function(x){ if (x.key === key) sp = x; });
    if (!sp) return;
    var orig = pppPhotoSrc(p, key), res = pppResultSrc(p, key);
    var ov = pppCmpEnsure();
    if (!ov) return;
    var box = function(src, tx, alt){
      return '<div class="ppp-cmp-im' + (src ? '' : ' no') + '">'
        + (src ? '<img src="' + esc(src) + '" alt="' + esc(alt) + '" referrerpolicy="no-referrer">' : '<span>' + esc(tx) + '</span>') + '</div>';
    };
    ov.innerHTML = '<div class="ppp-cmp" role="dialog" aria-modal="true" aria-label="원본 · 렌더링 결과 비교">'
      + '<header class="ppp-cmp-h"><b>' + esc(sp.ko) + ' · 비교 보기</b>'
      +   '<button type="button" class="ppp-cmp-x" data-act="ppp-cmp-close" aria-label="닫기">' + PPP_ICO.close + '</button></header>'
      + '<div class="ppp-cmp-b">'
      +   '<figure><figcaption>원본 사진</figcaption>' + box(orig, '원본 사진이 아직 없습니다', sp.ko + ' 원본 사진') + '</figure>'
      +   '<figure><figcaption>렌더링 결과</figcaption>' + box(res, '아직 렌더링 결과가 없습니다', sp.ko + ' 렌더링 결과') + '</figure>'
      + '</div>'
      + '<p class="ppp-cmp-n">렌더링 결과는 원본과 같은 구조 위에 이 공간의 마감재만 입힌 이미지입니다. 원본 사진은 그대로 남습니다.</p>'
      + (res ? '' : '<div class="ppp-cmp-acts"><button type="button" class="ppp-rb is-primary" data-act="ppp-run" data-space="' + esc(key) + '">' + PPP_ICO.spark + '<span>렌더링 실행</span></button></div>')
      + '</div>';
    ov.hidden = false;
    document.body.classList.add('modal-open');
  }
  function pppCompareClose(){
    var ov = document.getElementById('pppCmpOverlay');
    if (ov) ov.hidden = true;
    try {
      if (typeof isModalClosed === 'function' && isModalClosed()) document.body.classList.remove('modal-open');
    } catch(e){}
  }

  /* ---------- v40.75 — 이미지 렌더링 설정(대표님 시안 2026-12-10 · #42109) ----------
     `03. 렌더링 결과`의 원본 사진·렌더링 실행, 마감재의 `메테리얼 적용`, 사이드바 `이미지 렌더링`에서
     모두 이 설정 화면으로 들어온다. 시안 그대로 —
       ① 사진 등록하기(점선 상자 · 이미 있으면 미리보기 + 눌러서 교체)
       ② 작업 지시 — 조명·분위기 / 색상·자재 변경 / 특정 객체 제거·교체 / 조명·분위기 수정 / 추가 요청(200자)
       ③ 결과 화질 — 기본 · 고화질 · 초고화질
       ④ `3D 렌더링 실행` — 체크된 지시 + 자재 + 화질을 모아 기존 SAMDO(sdmExecute)로 넘긴다.
     입력값은 state.pprDraft 에 담아 두어, 사진을 바꾸거나 다시 열어도 적던 지시가 남는다. */
  var PPR_LIGHT = [
    ['natural', '밝고 따뜻한 분위기 (자연광)'],
    ['soft', '부드럽고 차분한 간접조명'],
    ['cool', '밝고 깨끗한 주광색'],
    ['evening', '해 질 무렵 따뜻한 조명'],
    ['keep', '원본 조명 그대로']
  ];
  var PPR_COLOR = [
    '바닥은 밝은 타일로 변경, 벽은 아이보리 톤',
    '전체 화이트 톤으로 밝게',
    '우드 톤을 살려 따뜻하게',
    '무채색 그레이 톤으로 차분하게'
  ];
  var PPR_QUALITY = [['medium', '기본'], ['high', '고화질'], ['xhigh', '초고화질']];
  function pprDraft(spaceKey){
    var d = state.pprDraft;
    if (!d || d.space !== spaceKey){
      d = {
        space: spaceKey || '',
        light: true, lightSel: PPR_LIGHT[0][0],
        color: true, colorTx: '',
        remove: false, removeTx: '',
        lightMod: false, lightModTx: '',
        extra: true, extraTx: '',
        quality: 'medium'
      };
      state.pprDraft = d;
    }
    return d;
  }
  function pprRowHTML(k, label, ctl, on){
    return '<div class="ppr-row' + (on ? '' : ' is-off') + '" data-row="' + k + '">'
      +   '<label class="ppr-lb"><input type="checkbox" data-ppr="' + k + '"' + (on ? ' checked' : '') + '>'
      +     '<b>' + esc(label) + '</b></label>'
      +   '<span class="ppr-ctl">' + ctl + '</span>'
      + '</div>';
  }
  function pprHTML(site, sp){
    var d = pprDraft(sp.key);
    var p = proposalOf(site);
    var photo = pppPhotoSrc(p, sp.key);
    var lightOpts = PPR_LIGHT.map(function(o){
      return '<option value="' + o[0] + '"' + (d.lightSel === o[0] ? ' selected' : '') + '>' + esc(o[1]) + '</option>';
    }).join('');
    var lightCtl = '<select class="ppr-in" data-ppr="lightSel" aria-label="조명 · 분위기">' + lightOpts + '</select>';
    var colorCtl = '<input class="ppr-in" list="pprColorList" data-ppr="colorTx" maxlength="120" value="' + esc(d.colorTx)
      + '" placeholder="예: 바닥은 밝은 타일로 변경, 벽은 아이보리 톤" aria-label="색상 · 자재 변경">'
      + '<datalist id="pprColorList">' + PPR_COLOR.map(function(x){ return '<option value="' + esc(x) + '"></option>'; }).join('') + '</datalist>';
    var removeCtl = '<input class="ppr-in" data-ppr="removeTx" maxlength="120" value="' + esc(d.removeTx)
      + '" placeholder="예: 가전 교체, 가구 삭제, 문 교체" aria-label="특정 객체 제거 · 교체">';
    var lightModCtl = '<input class="ppr-in" data-ppr="lightModTx" maxlength="120" value="' + esc(d.lightModTx)
      + '" placeholder="예: 간접조명 추가, 조도 높이기" aria-label="조명 · 분위기 수정">';
    var extraCtl = '<textarea class="ppr-in ppr-ta" data-ppr="extraTx" maxlength="200" rows="3"'
      + ' placeholder="예: 상부장은 아이보리, 하부장은 우드톤으로 적용해 주세요." aria-label="추가 요청">' + esc(d.extraTx) + '</textarea>'
      + '<span class="ppr-cnt" data-cnt="extraTx">' + (d.extraTx || '').length + '/200</span>';
    var q = PPR_QUALITY.map(function(o){
      return '<button type="button" class="ppr-qb' + (d.quality === o[0] ? ' on' : '') + '" data-ppr-q="' + o[0] + '">' + esc(o[1]) + '</button>';
    }).join('');
    var photoBox = photo
      ? '<button type="button" class="ppr-photo has" data-act="ppr-photo" aria-label="' + esc(sp.ko) + ' 사진 바꾸기">'
        +   '<img src="' + esc(photo) + '" alt="' + esc(sp.ko) + ' 원본 사진" referrerpolicy="no-referrer">'
        +   '<span class="ppr-photo-x"><em>사진 바꾸기</em></span></button>'
      : '<button type="button" class="ppr-photo" data-act="ppr-photo" aria-label="' + esc(sp.ko) + ' 사진 등록하기">'
        +   PPP_ICO.camadd + '<em>사진 등록하기</em></button>';
    return '<div class="ppr" role="dialog" aria-modal="true" aria-labelledby="pprT">'
      + '<header class="ppr-h">'
      +   '<button type="button" class="ppr-back" data-act="ppr-close" aria-label="뒤로">' + PPP_ICO.left + '</button>'
      +   '<b id="pprT">이미지 렌더링 설정</b>'
      +   '<button type="button" class="ppr-x" data-act="ppr-close" aria-label="닫기">' + PPP_ICO.close + '</button>'
      + '</header>'
      + '<div class="ppr-b">'
      +   '<section class="ppr-card ppr-cphoto">'
      +     photoBox
      +     (pppResultSrc(p, sp.key) ? '<button type="button" class="ppr-prev" data-act="ppr-result" data-space="' + esc(sp.key) + '">적용된 결과 보기 · 되돌리기' + PPP_ICO.right + '</button>' : '')
      +   '</section>'
      +   '<section class="ppr-card">'
      +     '<h3 class="ppr-t"><i aria-hidden="true">' + PPP_ICO.clip + '</i>작업 지시</h3>'
      +     pprRowHTML('light', '조명 · 분위기', lightCtl, d.light)
      +     pprRowHTML('color', '색상 · 자재 변경', colorCtl, d.color)
      +     pprRowHTML('remove', '특정 객체 제거 · 교체', removeCtl, d.remove)
      +     pprRowHTML('lightMod', '조명 · 분위기 수정', lightModCtl, d.lightMod)
      +     pprRowHTML('extra', '추가 요청', extraCtl, d.extra)
      +   '</section>'
      +   '<section class="ppr-card ppr-cq">'
      +     '<h3 class="ppr-t"><i aria-hidden="true">' + PPP_ICO.gear + '</i>결과 화질</h3>'
      +     '<div class="ppr-qbs">' + q + '</div>'
      +   '</section>'
      + '</div>'
      + '<footer class="ppr-f">'
      +   '<button type="button" class="ppr-run" data-act="ppr-run">' + PPP_ICO.spark + '<span>3D 렌더링 실행</span></button>'
      + '</footer></div>';
  }
  function pprEnsure(){
    if (typeof document === 'undefined') return null;
    var ov = document.getElementById('pprOverlay');
    if (ov) return ov;
    ov = document.createElement('div');
    ov.id = 'pprOverlay';
    ov.className = 'ppr-ov';
    ov.hidden = true;
    document.body.appendChild(ov);
    ov.addEventListener('click', function(e){
      if (e.target === ov) pprClose();
      var q = e.target && e.target.closest ? e.target.closest('[data-ppr-q]') : null;
      if (q){
        var d = state.pprDraft;
        if (d){
          d.quality = q.getAttribute('data-ppr-q') || 'medium';
          var list = ov.querySelectorAll('[data-ppr-q]');
          for (var i = 0; i < list.length; i++) list[i].classList.toggle('on', list[i] === q);
        }
        return;
      }
      var ck = e.target && e.target.closest ? e.target.closest('input[type="checkbox"][data-ppr]') : null;
      if (ck){
        var k = ck.getAttribute('data-ppr');
        var row = ck.closest('.ppr-row');
        if (state.pprDraft) state.pprDraft[k] = !!ck.checked;
        if (row) row.classList.toggle('is-off', !ck.checked);
      }
    });
    ov.addEventListener('input', function(e){
      var t = e.target;
      if (!t || !t.getAttribute) return;
      var k = t.getAttribute('data-ppr');
      if (!k || !state.pprDraft) return;
      if (/Tx$/.test(k)){
        state.pprDraft[k] = String(t.value || '').slice(0, k === 'extraTx' ? 200 : 120);
        var cnt = ov.querySelector('[data-cnt="' + k + '"]');
        if (cnt) cnt.textContent = state.pprDraft[k].length + '/200';
      } else if (k === 'lightSel'){
        state.pprDraft.lightSel = String(t.value || PPR_LIGHT[0][0]);
      }
    });
    document.addEventListener('keydown', function(e){
      if (e.key === 'Escape' && !ov.hidden) pprClose();
    });
    return ov;
  }
  function pprOpen(spaceKey){
    var site = currentSite();
    if (!site) return;
    var list = pppSpaces(site);
    var key = spaceKey || pppSelKey(site);
    var sp = null;
    for (var i = 0; i < list.length; i++) if (list[i].key === key) sp = list[i];
    if (!sp) sp = list[0] || null;
    if (!sp) return;
    pprDraft(sp.key);
    state.pprSpace = sp.key;
    var ov = pprEnsure();
    if (!ov) return;
    ov.innerHTML = pprHTML(site, sp);
    ov.hidden = false;
    document.body.classList.add('modal-open');
    var box = ov.querySelector('.ppr-b');
    if (box) box.scrollTop = 0;
  }
  function pprClose(){
    var ov = document.getElementById('pprOverlay');
    if (ov) ov.hidden = true;
    state.pprSpace = '';
    try {
      if (typeof isModalClosed === 'function' && isModalClosed()) document.body.classList.remove('modal-open');
    } catch(e){}
  }
  /* 사진이 저장된 뒤 — 설정 화면으로 돌아와 방금 넣은 사진을 보여 준다(자동으로 돈을 쓰지 않는다). */
  function pprAfterPhoto(spaceKey, saved){
    if (!saved || !spaceKey) return false;
    if (state.pprAfterPhoto !== spaceKey) return false;
    state.pprAfterPhoto = '';
    try { pprOpen(spaceKey); } catch(e){ return false; }
    return true;
  }
  /* 작업 지시 → SAMDO 필드(lighting · color · extra). 체크한 줄만 담는다. */
  function pprFieldsOf(d, base){
    var out = Object.assign({}, base || {});
    var light = [];
    if (d.light){
      var pick = '';
      PPR_LIGHT.forEach(function(o){ if (o[0] === d.lightSel) pick = o[1]; });
      if (pick) light.push(pick);
    }
    if (d.lightMod && String(d.lightModTx || '').trim()) light.push(String(d.lightModTx).trim());
    if (light.length) out.lighting = light.join(' / ');
    if (d.color && String(d.colorTx || '').trim()) out.color = String(d.colorTx).trim();
    var extra = [];
    if (out.extra) extra.push(out.extra);
    if (d.remove && String(d.removeTx || '').trim()) extra.push('제거·교체: ' + String(d.removeTx).trim());
    if (d.extra && String(d.extraTx || '').trim()) extra.push('추가 요청: ' + String(d.extraTx).trim());
    if (extra.length) out.extra = extra.join(' · ');
    return out;
  }
  function propPageNoHTML(pg){
    return '<footer class="pp-foot"><span>| ' + esc(pg.foot || 'INTERIOR PROPOSAL') + '</span><b>' + pad2(pg.no) + ' / ' + pad2(pg.total) + '</b></footer>';
  }
  /* v40.40 — 제안서 최상단 상호명.
     · 저장은 site.proposal.firmName (현장마다 따로 · 서버 cleanProposal 이 30자로 자름).
     · 비어 있으면 지금까지처럼 기본 브랜드 표기, 넣으면 그 상호명 한 줄만 단정하게 보인다. */
  function propFirmName(p){
    var v = (p && typeof p.firmName === 'string') ? p.firmName.replace(/\s+/g, ' ').trim() : '';
    return v.slice(0, 30);
  }
  function propLogoInner(firm, isCover){
    var tag = isCover ? '<span class="pp-tag">' + esc(BRAND.slogan) + '<br>' + esc(BRAND.tagline) + '</span>' : '';
    if (firm) return '<b>' + esc(firm) + '</b>' + tag;
    return '<b>' + esc(BRAND.mark) + '</b><i>' + esc(BRAND.name) + '</i>' + tag;
  }
  function propLogoHTML(p){
    var firm = propFirmName(p);
    return '<div class="pp-logo' + (firm ? ' is-firm' : '') + '">' + propLogoInner(firm, false) + '</div>';
  }
  /* 입력하는 동안 화면(PDF 미리보기가 그대로 복사하는 DOM)만 다시 칠한다 — 화면 전체를 다시 그리지 않는다. */
  function propFirmPaint(name){
    var stack = document.getElementById('ppStack');
    if (!stack) return;
    var firm = propFirmName({ firmName: name });
    var nodes = stack.querySelectorAll('.pp-logo');
    for (var i = 0; i < nodes.length; i++){
      var el = nodes[i];
      var isCover = !!(el.closest && el.closest('.pp-cover'));
      if (firm) el.classList.add('is-firm'); else el.classList.remove('is-firm');
      el.innerHTML = propLogoInner(firm, isCover);
    }
  }
  function propSetFirm(name){
    var site = currentSite();
    if (!site || !state.canEdit) return '';
    var p = proposalOf(site);
    p.firmName = propFirmName({ firmName: name });
    site.proposal = p;
    propFirmPaint(p.firmName);
    queueProposalSave(p, 900);
    return p.firmName;
  }
  /* v40.34 — 제안서 카드에도 `종류 분류`를 보여 준다(대표 지시).
     카탈로그의 대분류 라벨을 그대로 쓰되, 좁은 칸에서는 짧게 적는다. */
  var PP_CAT_SHORT = {
    wallpaper: '벽지', flooring: '마루', tile: '타일', film: '필름',
    furniture_door: '가구도어', furniture_film: '가구필름', door: '문짝',
    molding: '몰딩', deco_molding: '데코몰딩', baseboard: '걸레받이', glass_mirror: '유리·거울',
    handle: '방문하드웨어', hardware: '도어락', window: '창호', bath: '욕실',
    countertop: '상판', sink: '싱크', hood: '후드', kitchen_acc: '주방용품',
    smallappliance: '조리기기', switch: '스위치', outlet: '콘센트',
    lighting: '조명', appliance: '가전', electronics: '전자기기', grout: '줄눈'
  };
  function propCatLabel(v){
    if (!v) return '';
    var key = matCatKey(v.category || '');
    if (key === 'furniture_film'){
      var mm = v.materialId ? matById(String(v.materialId)) : null;
      if (mm) return matIsDoorSub(mm) ? '가구도어' : '가구필름';
    }
    if (key && PP_CAT_SHORT[key]) return PP_CAT_SHORT[key];
    var full = String(v.categoryLabel || '').trim();
    return full ? String(full).split('·')[0].trim() : '';
  }
  function propBoxHTML(spaceKey, item, v){
    var label = item[1];
    var st = (v && v.status === 'todo') ? 'todo' : (v ? 'fixed' : '');
    var fb = v ? (matTitle(v) || v.model || label) : label;
    var src = v ? matImageSrc(v.image) : '';
    var hex = (v && v.color && /^#[0-9a-fA-F]{3,8}$/.test(v.color)) ? v.color : '';
    var style = hex ? ' style="background:' + esc(hex) + ';color:' + (isDarkColor(hex) ? '#FFFFFF' : '#2F2C28') + '"' : '';
    return '<button type="button" class="pp-box" data-act="mat-open" data-space="' + esc(spaceKey) + '" data-item="' + esc(item[0]) + '">'
      + '<span class="pp-bx imgbox' + (v ? '' : ' noimg') + '"' + style + '>'
      +   '<span class="sw-fb">' + esc(fb) + '</span>'
      +   (src ? '<img src="' + esc(src) + '" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">' : '')
      + '</span>'
      + (v && propCatLabel(v) ? '<em class="pp-bcat">' + esc(propCatLabel(v)) + '</em>' : '')
      + '<b class="pp-bn">' + esc(fb) + '</b>'
      + '<small class="pp-bm">' + esc(v ? ([v.model, v.spec].filter(Boolean).join(' · ') || v.categoryLabel || '') : '모델명') + '</small>'
      + (st === 'todo' ? '<em class="pp-bs">미정</em>' : '')
      + '</button>';
  }
  function propVisualHTML(site, space, p, isWide){
    var img = p.images[space.key] ? matImageSrc(p.images[space.key]) : '';
    var size = isWide ? '3910 × 2460 px' : (space.key === 'bath' || space.key === 'balcony' ? '2400 × 3000 px' : '2304 × 4096 px');
    return '<button type="button" class="pp-visual" data-act="prop-img" data-space="' + esc(space.key) + '">'
      + '<span class="pp-vimg">'
      +   (img ? '<img src="' + esc(img) + '" alt="" referrerpolicy="no-referrer">' : '<span class="pp-vph"><span>렌더링 · 시안 이미지</span><b>' + esc(size) + '</b><span>눌러서 넣기</span></span>')
      + '</span>'
      + '<span class="pp-vnote">본 이미지는 이해를 돕기 위한 예시이며, 실제 시공 결과는 색상·질감·형태 등에 차이가 있을 수 있습니다.</span>'
      + '</button>';
  }
  function propManualBoxHTML(spaceKey, m){
    var src = matImageSrc(m.image);
    var hex = (m.color && /^#[0-9a-fA-F]{3,8}$/.test(m.color)) ? m.color : '';
    var fb = m.label || m.name || '수기';
    return '<button type="button" class="pp-box manual" data-act="manual-open" data-space="' + esc(spaceKey) + '" data-id="' + esc(m.id) + '">'
      + '<span class="pp-bx imgbox' + (src ? '' : ' noimg') + '"' + (hex ? ' style="background:' + esc(hex) + ';color:' + (isDarkColor(hex) ? '#FFFFFF' : '#2F2C28') + '"' : '') + '>'
      +   '<span class="sw-fb">' + esc(fb) + '</span>'
      +   (src ? '<img src="' + esc(src) + '" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">' : '')
      + '</span>'
      + (m.label ? '<em class="pp-bcat">' + esc(String(m.label).slice(0, 8)) + '</em>' : '')
      + '<b class="pp-bn">' + esc(manualTitle(m)) + '</b>'
      + '<small class="pp-bm">' + esc([m.spec, m.memo].filter(Boolean).join(' · ') || m.label || '직접 입력') + '</small>'
      + '<em class="pp-bs manual">수기</em>'
      + '</button>';
  }
  /* v38.11 — 제안서에는 고른 것만 그린다. 한 칸도 고르지 않았고 사진·수기도 없으면 그 공간 페이지를 뺀다. */
  function spaceHasContent(p, sp){
    if (p.images && p.images[sp.key]) return true;
    if (manualOf(p, sp.key).length) return true;
    var slots = slotsOf(p, sp);
    for (var i = 0; i < slots.length; i++) if (propSlotOf(p, sp.key, slots[i][0])) return true;
    return false;
  }
  /* v39.70 — 자재 칸 높이(mm). 행 수가 많아도 A4 가로 한 장(210mm) 안에 들어오게 정해 둔다.
     페이지는 210mm 고정·overflow hidden 이라 이 표를 벗어나면 칸이 잘리므로 행 수까지 보고 고른다. */
  var PP_BOX_H = {
    stack: { pal: [34, 26, 20, 16], prod: [30, 22, 17] },
    wide: { pal: [48, 36, 28, 18], prod: [32, 24, 17] },
    common: { pal: [36, 30, 24, 19, 14, 13], prod: [30, 22, 17] }
  };
  function ppBoxHm(kind, which, rows){
    var t = PP_BOX_H[kind] || PP_BOX_H.stack;
    var arr = t[which] || t.pal;
    var i = Math.max(1, Math.min(Number(rows) || 1, arr.length)) - 1;
    return arr[i];
  }
  function propSpacePageHTML(pg, site, p){
    var sp = pg.space;
    var wide = sp.layout === 'wide';
    var manuals = manualOf(p, sp.key);
    var palSlots = slotsPaletteOf(p, sp).filter(function(it){ return !!propSlotOf(p, sp.key, it[0]); });
    var prodSlots = slotsProductsOf(p, sp).filter(function(it){ return !!propSlotOf(p, sp.key, it[0]); });
    var palCount = palSlots.length + manuals.length;
    /* 고른 자재가 하나도 없으면 MATERIAL PALETTE 칸 자체를 그리지 않는다. */
    if (!palSlots.length && !manuals.length && !prodSlots.length && !(p.images && p.images[sp.key])) return '';
    var paletteGrid = wide ? 'g2' : ('g' + Math.min(4, Math.max(2, palCount)));
    var palKind = (sp.key === 'common') ? 'common' : (wide ? 'wide' : 'stack');
    var palRows = Math.max(1, Math.ceil(palCount / (wide ? 2 : Math.min(4, Math.max(2, palCount)))));
    var prodRows = Math.max(1, Math.ceil(prodSlots.length / Math.min(6, Math.max(3, prodSlots.length))));
    var palH = ppBoxHm(palKind, 'pal', palRows);
    var prodH = ppBoxHm(wide ? 'wide' : 'stack', 'prod', prodRows);
    var palHTML = (!palSlots.length && !manuals.length) ? '' : '<div class="pp-sect"><h3>MATERIAL PALETTE</h3><div class="pp-grid palette ' + paletteGrid + '" style="--bxh:' + palH + 'mm">'
      + palSlots.map(function(it){ return propBoxHTML(sp.key, it, propSlotOf(p, sp.key, it[0])); }).join('')
      + manuals.map(function(m){ return propManualBoxHTML(sp.key, m); }).join('')
      + '</div></div>';
    var prodHTML = (!prodSlots.length) ? '' : '<div class="pp-sect"><h3>KEY PRODUCTS</h3><div class="pp-grid prods g' + Math.min(6, Math.max(3, prodSlots.length)) + '" style="--bxh:' + prodH + 'mm">'
      + prodSlots.map(function(it){ return propBoxHTML(sp.key, it, propSlotOf(p, sp.key, it[0])); }).join('')
      + '</div></div>';
    var body;
    if (sp.key === 'common'){
      /* 공통은 공간 사진이 없는 구역 — 큰 렌더링 칸 없이 마감표만 폭 넓게. */
      body = '<div class="pp-body common"><div class="pp-right">' + palHTML + '</div></div>';
    } else if (wide){
      body = '<div class="pp-body">' + propVisualHTML(site, sp, p, true)
        + '<div class="pp-right">' + palHTML + '</div></div>'
        + '<div class="pp-prods">' + prodHTML + '</div>';
    } else {
      body = '<div class="pp-body">' + propVisualHTML(site, sp, p, false)
        + '<div class="pp-right">' + palHTML + prodHTML + '</div></div>';
    }
    return '<section class="pp-page pp-space" data-layout="' + (wide ? 'wide' : 'stack') + '" data-space="' + esc(sp.key) + '">'
      + '<header class="pp-head"><div><h1 class="pp-h1">' + esc(sp.ko) + '</h1><span class="pp-en">' + esc(sp.en) + '</span></div>' + propLogoHTML(p) + '</header>'
      + body
      + propPageNoHTML({ no: pg.no, total: pg.total, foot: sp.foot })
      + '</section>';
  }
  function propCoverHTML(pg, site, p){
    var today = new Date();
    var dateText = today.getFullYear() + '.' + pad2(today.getMonth() + 1) + '.' + pad2(today.getDate());
    var who = [site.managerName, site.managerTitle].filter(Boolean).join(' ');
    var firm = propFirmName(p);
    return '<section class="pp-page pp-cover">'
      + '<div class="pp-rule"></div>'
      + '<div class="pp-cover-mid">'
      +   '<div class="pp-logo' + (firm ? ' is-firm' : '') + '">' + propLogoInner(firm, true) + '</div>'
      +   '<div class="pp-cover-title"><h1>인테리어 제안서</h1><span>고객용</span></div>'
      +   '<div class="pp-cover-meta">'
      +     '<b>' + esc(site.name) + '</b>'
      +     '<span>' + esc([site.pyeong, site.viewPin || site.unit].filter(Boolean).join(' · ')) + '</span>'
      +     '<span>' + dateText + (who ? ' · ' + esc(who) : '') + '</span>'
      +   '</div>'
      + '</div>'
      + propPageNoHTML({ no: pg.no, total: pg.total, foot: 'INTERIOR PROPOSAL' })
      + '</section>';
  }
  function propListPageHTML(pg, site, p){
    var items = pg.items || [];
    var cards = [];
    var i;
    for (i = 0; i < Math.max(pg.part === 0 ? 6 : items.length, items.length); i++){
      var it = items[i];
      if (!it){
        cards.push('<div class="pp-litem" style="opacity:.45"><span class="pp-lsw">미정</span>'
          + '<span class="pp-lmain"><span class="pp-luse">용도 · ' + (pg.kind === 'materials' ? '자재명' : (pg.kind === 'products' ? '제품명' : '가전명')) + '</span>'
          + '<b class="pp-lnm">—</b><span class="pp-lspec">규격</span><span class="pp-lplace">적용 위치</span></span></div>');
        continue;
      }
      var src = matImageSrc(it.mat.image);
      var hex = (it.mat.color && /^#[0-9a-fA-F]{3,8}$/.test(it.mat.color)) ? it.mat.color : '';
      var fb = it.mat.categoryLabel ? it.mat.categoryLabel.slice(0, 2) : '—';
      var sw = '<span class="pp-lsw imgbox"' + (hex ? ' style="background:' + esc(hex) + '"' : '') + '>'
        + '<span class="sw-fb">' + esc(fb) + '</span>'
        + (src ? '<img src="' + esc(src) + '" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">' : '') + '</span>';
      cards.push('<div class="pp-litem">'
        + sw
        + '<span class="pp-lmain">'
        +   '<span class="pp-luse">' + (propCatLabel(it.mat) ? esc(propCatLabel(it.mat)) + ' · ' : '') + esc(it.usages.slice(0, 3).join(' · ') || it.mat.categoryLabel || '') + (it.todoCount && it.todoCount >= (it.usages.length || 1) ? ' · 미정' : '') + '</span>'
        +   '<b class="pp-lnm">' + esc(matTitle(it.mat) || it.mat.model) + '</b>'
        +   '<span class="pp-lspec">' + esc(it.mat.spec || it.mat.model || '') + '</span>'
        +   '<span class="pp-lplace">적용 위치 · ' + esc(it.places.join(' · ') || site.name) + '</span>'
        + '</span>'
        + '<button type="button" class="pp-xonly" data-act="prop-extra-del" data-list="' + esc(pg.kind) + '" data-id="' + esc(it.extraId) + '"' + (it.extraId ? '' : ' hidden') + ' aria-label="추가 항목 삭제">×</button>'
        + '</div>');
    }
    var title = pg.title + ' ' + pad2(pg.part + 1);
    return '<section class="pp-page pp-list" data-list="' + esc(pg.kind) + '">'
      + '<header class="pp-head"><div><h1 class="pp-h1">' + esc(title) + '</h1><span class="pp-en">' + esc(pg.en) + '</span></div>' + propLogoHTML(p) + '</header>'
      + '<div class="pp-listbox"><div class="pp-listgrid">' + cards.join('') + '</div>'
      +   '<button type="button" class="pp-addbtn" data-act="mat-extra" data-list="' + esc(pg.kind) + '">+ ' + esc(pg.title.replace(' 리스트', '')) + ' 추가</button>'
      + '</div>'
      + propPageNoHTML({ no: pg.no, total: pg.total, foot: (pg.kind === 'materials' ? 'MATERIAL' : (pg.kind === 'products' ? 'PRODUCT' : 'APPLIANCES')) + ' INTERIOR PROPOSAL' })
      + '</section>';
  }
  function propGroutPageHTML(pg, site, p){
    var rows = groutOf(p);
    var list = [];
    var i;
    for (i = 0; i < Math.max(rows.length ? rows.length : 4, rows.length); i++){
      var g = rows[i];
      if (!g){
        list.push('<div class="pp-grrow" style="opacity:.45"><span class="pp-grplace"><span>적용 위치</span></span>'
          + '<span class="pp-grcolor"><span class="pp-grsw">—</span><span style="color:#ABA49A;font-weight:700">선정 색상</span></span>'
          + '<span class="pp-grcrit">—</span></div>');
        continue;
      }
      var m = g.material;
      var src = m ? matImageSrc(m.image) : '';
      var hex = (m && m.color && /^#[0-9a-fA-F]{3,8}$/.test(m.color)) ? m.color : '';
      var fb = m && m.categoryLabel ? m.categoryLabel.slice(0, 2) : '—';
      var sw = '<span class="pp-grsw imgbox"' + (hex ? ' style="background:' + esc(hex) + '"' : '') + '>'
        + '<span class="sw-fb">' + esc(fb) + '</span>'
        + (src ? '<img src="' + esc(src) + '" alt="" referrerpolicy="no-referrer">' : '') + '</span>';
      var num = (i + 1 < 10 ? '0' : '') + (i + 1);
      list.push('<div class="pp-grrow">'
        + '<span class="pp-grplace">' + sw
        +   '<input class="pp-pin" data-grout="place" data-id="' + esc(g.id) + '" value="' + esc(g.place || '') + '" placeholder="적용 위치" maxlength="40">'
        + '</span>'
        + '<button type="button" class="pp-grcolor" data-act="mat-open" data-mode="grout" data-grout="' + esc(g.id) + '">'
        +   '<span>' + esc(m ? (m.name || m.model) : '선정 색상') + '</span>'
        +   (m && m.model ? '<span class="pp-grmodel">' + esc(m.model) + '</span>' : '') + '</button>'
        + '<span class="pp-grcrit"><input class="pp-pin" data-grout="criteria" data-id="' + esc(g.id) + '" value="' + esc(g.criteria || '') + '" placeholder="적용 기준 · 예: 2mm · 동일 색" maxlength="120"></span>'
        + '</div>');
    }
    return '<section class="pp-page pp-groutpage">'
      + '<header class="pp-head"><div><h1 class="pp-h1">줄눈 · 케라폭시</h1><span class="pp-en">GROUT / KERAPOXY</span></div>' + propLogoHTML(p) + '</header>'
      + '<div class="pp-grout"><div class="pp-grhead"><span>적용 위치</span><span>선정 색상</span><span>적용 기준</span></div>'
      +   list.join('')
      +   '<button type="button" class="pp-addbtn" data-act="grout-add">+ 줄눈 항목</button>'
      + '</div>'
      + propPageNoHTML({ no: pg.no, total: pg.total, foot: 'MATERIAL INTERIOR PROPOSAL' })
      + '</section>';
  }
  function propCheckPageHTML(pg, site, p){
    return '<section class="pp-page pp-checkpage">'
      + '<header class="pp-head">'
      +   '<div><span class="pp-en" style="margin-top:0">SELECTION / CHECK</span></div>' + propLogoHTML(p) + '</header>'
      + '<div class="pp-check"><textarea data-prop="check" maxlength="2000" placeholder="확정된 내용과 확인할 내용을 적어 주세요. (예: 주방 상판 샘플 확정 / 욕실 타일 2차 방문 시 결정)">' + esc(p.check || '') + '</textarea></div>'
      + propPageNoHTML({ no: pg.no, total: pg.total, foot: 'INTERIOR PROPOSAL' })
      + '</section>';
  }
  function propPageHTML(pg, site){
    var p = proposalOf(site);
    if (pg.type === 'cover') return propCoverHTML(pg, site, p);
    if (pg.type === 'space') return propSpacePageHTML(pg, site, p);
    if (pg.type === 'list') return propListPageHTML(pg, site, p);
    if (pg.type === 'grout') return propGroutPageHTML(pg, site, p);
    return propCheckPageHTML(pg, site, p);
  }
  function propDocPages(site){
    var p = proposalOf(site);
    var pages = [{ type: 'cover' }];
    spacesOf(p).forEach(function(sp){ if (spaceHasContent(p, sp)) pages.push({ type: 'space', space: sp }); });
    function chunks(items){ var out = []; for (var i = 0; i < items.length; i += 6) out.push(items.slice(i, i + 6)); if (!out.length) out.push([]); return out; }
    chunks(propListItems(p, 'materials')).forEach(function(items, i){
      pages.push({ type: 'list', kind: 'materials', title: '자재 리스트', en: 'MATERIAL LIST', items: items, part: i });
    });
    pages.push({ type: 'grout' });
    chunks(propListItems(p, 'products')).forEach(function(items, i){
      pages.push({ type: 'list', kind: 'products', title: '제품 리스트', en: 'PRODUCT LIST', items: items, part: i });
    });
    chunks(propListItems(p, 'appliances')).forEach(function(items, i){
      pages.push({ type: 'list', kind: 'appliances', title: '가전 리스트', en: 'APPLIANCES', items: items, part: i });
    });
    pages.push({ type: 'check' });
    pages.forEach(function(pg, i){ pg.no = i + 1; pg.total = pages.length; });
    return pages;
  }
  /* v39.70 — 자재 칸이 남는 높이를 채우게 한 번 늘린다(넘치지는 않게).
     왼쪽 사진은 cover 로 꽉 채우고, 오른쪽 자재 사진은 contain 이라 잘리지 않는다.
     남는 공간은 마지막 줄(KEY PRODUCTS → 없으면 PALETTE)의 칸 높이로만 나눠 넣어
     페이지(210mm) 높이을 넘기지 않는다. */
  function growPropGrid(container, grid){
    if (!container || !grid) return;
    var kids = container.children, used = 0, shown = 0;
    for (var k = 0; k < kids.length; k++){
      if (!kids[k].offsetHeight) continue;
      used += kids[k].offsetHeight; shown++;
    }
    var gap = parseFloat(getComputedStyle(container).rowGap) || 0;
    used += gap * Math.max(0, shown - 1);
    var free = container.clientHeight - used;
    if (!(free > 6)) return;
    var cols = String(getComputedStyle(grid).gridTemplateColumns || '').split(' ').filter(Boolean).length || 1;
    var rows = Math.max(1, Math.ceil(grid.children.length / cols));
    var cur = parseFloat(getComputedStyle(grid).getPropertyValue('--bxh')) || 22;
    var next = Math.min(46, cur + (free / rows) * (25.4 / 96));
    grid.style.setProperty('--bxh', (Math.round(next * 10) / 10) + 'mm');
  }
  function fitProposalBoxHeights(){
    var pages = document.querySelectorAll('#ppStack .pp-page');
    for (var i = 0; i < pages.length; i++){
      var page = pages[i];
      if (!page.querySelector('.pp-right')) continue;
      var right = page.querySelector('.pp-right');
      var palG = right.querySelector('.pp-grid.palette');
      var prodG = right.querySelector('.pp-grid.prods');
      if (prodG) growPropGrid(right, prodG);
      if (palG) growPropGrid(right, palG);
      var prods = page.querySelector('.pp-prods');
      if (prods){ growPropGrid(prods, prods.querySelector('.pp-grid')); }
    }
  }
  function fitProposalPages(){
    var wrap = document.getElementById('ppWrap');
    var stack = document.getElementById('ppStack');
    if (!wrap || !stack) return;
    try { fitProposalBoxHeights(); } catch(e){}
    stack.style.transform = 'none';
    wrap.style.height = '';
    var baseW = stack.offsetWidth || 1123;
    var baseH = stack.offsetHeight || 0;
    var avail = wrap.clientWidth - 20;
    if (avail <= 0 || baseH <= 0){ return; }
    var scale = state.ppZoom ? Number(state.ppZoom) : Math.min(1, avail / baseW);
    if (!(scale > 0)) scale = 1;
    scale = Math.min(2, Math.max(0.15, scale));
    stack.style.transform = 'scale(' + scale + ')';
    wrap.style.height = Math.round(baseH * scale + 20) + 'px';
  }
  function setProposalZoom(step){
    var stack = document.getElementById('ppStack');
    if (!stack) return;
    var wrap = document.getElementById('ppWrap');
    stack.style.transform = 'none';
    var baseW = stack.offsetWidth || 1123;
    var cur = state.ppZoom ? Number(state.ppZoom) : Math.min(1, ((wrap ? wrap.clientWidth : 390) - 20) / baseW);
    if (step === 'fit') state.ppZoom = 0;
    else if (step === 'in') state.ppZoom = Math.min(2, Math.round((cur + 0.1) * 10) / 10);
    else state.ppZoom = Math.max(0.2, Math.round((cur - 0.1) * 10) / 10);
    render();
  }
  function printDoc(kind){
    var st = document.getElementById('printPageStyle');
    if (!st){ st = document.createElement('style'); st.id = 'printPageStyle'; document.head.appendChild(st); }
    st.textContent = kind === 'finish' ? '@page{size:A4 landscape;margin:10mm}' : '@page{size:A4 landscape;margin:0}';
    document.body.classList.remove('print-proposal', 'print-finish');
    document.body.classList.add(kind === 'finish' ? 'print-finish' : 'print-proposal');
    setTimeout(function(){ try { window.print(); } catch(e){} }, 160);
  }

  /* ---------- 제안서 이미지 넣기 ----------
     왼쪽 사진 칸을 누르면 ① 기기에서 올리기 ② 이 현장에 이미 올린 사진에서 고르기 중에 고른다. */
  function openProposalImageSheet(spaceKey){
    if (!state.canEdit) return;
    var sp = (spaceKey === '__home_hero' || spaceKey === '__cover') ? null : propSpaceOf(spaceKey);
    var title = spaceKey === '__home_hero'
      ? '홈 배너 이미지'
      : (spaceKey === '__cover'
          ? ((currentSite() ? currentSite().name + ' ' : '') + '대표 이미지')
          : (sp ? sp.ko + ' 대표 이미지' : '대표 이미지'));
    state.matPick = { mode: 'img', space: spaceKey, title: title };
    state.matCustomForm = null;
    var ov = document.getElementById('matOverlay');
    if (!ov) return;
    renderMatSheet();
    ov.hidden = false;
    document.body.classList.add('modal-open');
  }
  function sitePhotos(){
    var site = (state.coverTargetSiteId && state.coverTargetSiteId !== '__new__') ? siteById(state.coverTargetSiteId) : currentSite();
    if (!site) return [];
    var tasks = loadTasks(site.id) || [];
    var out = [];
    for (var i = 0; i < tasks.length; i++){
      var ps = Array.isArray(tasks[i].photos) ? tasks[i].photos : [];
      for (var j = 0; j < ps.length; j++) out.push({ id: ps[j], task: tasks[i].name || '' });
    }
    return out;
  }
  function pickProposalImage(spaceKey){
    if (!state.canEdit) return;
    state.propImgSpace = spaceKey;
    var input = document.getElementById('propImgInput');
    if (!input) return;
    input.value = '';
    input.click();
  }
  async function onProposalImagePicked(input){
    var spaceKey = state.propImgSpace;
    var file = (input && input.files && input.files[0]) ? input.files[0] : null;
    if (input) input.value = '';
    if (!spaceKey || !file) return;
    if (state.propImgBusy) return;
    state.propImgBusy = true;
    var uploadedId = '';
    try {
      toast('이미지를 올리는 중…', null, 20000);
      var dataUrl = await compressImage(file, 1600, 0.82);
      var res = await apiPost({ action: 'upload', data: dataUrl }, '/api/photo');
      if (res && res.id){
        uploadedId = res.id;
        var saved = await setSpaceImage(spaceKey, res.id);
        /* v38.12 — 사진은 올라갔는데 저장이 실패했으면 방금 올린 파일을 지운다(빈 유령 파일을 남기지 않게). */
        if (!saved){ try { await apiDelete('/api/photo?id=' + encodeURIComponent(uploadedId)); } catch(e){} }
        else if (spaceKey !== '__home_hero' && spaceKey !== '__cover') toast('대표 이미지를 넣었어요');
        /* v40.75 — 이미지 렌더링 설정에서 사진을 넣으러 온 공간이면, 저장된 뒤 설정 화면으로 돌아온다. */
        if (saved) pprAfterPhoto(spaceKey, true);
      }
    } catch(err){
      if (uploadedId){ try { await apiDelete('/api/photo?id=' + encodeURIComponent(uploadedId)); } catch(e){} }
      toast(err.message || '이미지를 넣지 못했어요', null, 4200);
    }
    state.propImgBusy = false;
  }

  /* ---------- 마감재 표 인쇄 스타일(화면 밖) ---------- */
  function injectFinishPaperStyle(){
    if (document.getElementById('finPaperStyle')) return;
    var st = document.createElement('style');
    st.id = 'finPaperStyle';
    st.textContent = ''
      + '.fin-paper{background:#fff;color:#1D1C1B;width:100%;box-sizing:border-box;padding:0;font-family:Pretendard,-apple-system,BlinkMacSystemFont,"Malgun Gothic",sans-serif;-webkit-print-color-adjust:exact;print-color-adjust:exact}'
      + '.fin-paper .fp-head{display:flex;align-items:center;justify-content:space-between;padding-bottom:3mm}'
      + '.fin-paper .fp-logo{display:flex;flex-direction:column;gap:.4mm}'
      + '.fin-paper .fp-logo b{font-size:6mm;font-weight:850;letter-spacing:.16em;line-height:1;color:#201F1D}'
      + '.fin-paper .fp-logo span{font-size:2.2mm;font-weight:750;letter-spacing:.32em;color:#413E38}'
      + '.fin-paper .fp-kind{font-size:2.5mm;font-weight:750;letter-spacing:.22em;color:#413E38}'
      + '.fin-paper .fp-title{font-size:9mm;font-weight:850;letter-spacing:-.05em;color:#252422;margin:2mm 0 2mm}'
      + '.fin-paper .fp-meta{font-size:2.9mm;font-weight:700;color:#383530;margin-bottom:4mm}'
      + '.fin-paper table.fp-table{width:100%;border-collapse:collapse;table-layout:fixed}'
      + '.fin-paper .fp-table th{border:.2mm solid #E0DEDA;background:#F0EFEE;padding:1.6mm 1.8mm;font-size:2.6mm;font-weight:800;color:#252422;text-align:left}'
      + '.fin-paper .fp-table td{border:.2mm solid #E8E6E2;padding:1.5mm 1.8mm;font-size:2.5mm;font-weight:650;color:#1D1C1B;vertical-align:middle;word-break:break-word;line-height:1.35}'
      + '.fin-paper .fp-table td.sp{font-weight:850;font-size:2.8mm;color:#2F2C28;vertical-align:top;background:#FCFCFD}'
      + '.fin-paper .fp-table tr.grp td{border-top:.45mm solid #D5D1CC}'
      + '.fin-paper .fp-table td.st{text-align:center;font-weight:800;font-size:2.5mm}'
      + '.fin-paper .fp-table td.ph{text-align:center}'
      + '.fin-paper .fp-table th.sp{width:16mm}.fin-paper .fp-table th.ph{width:20mm}.fin-paper .fp-table th.st{width:14mm}'
      + '.fin-paper .sub{font-size:2.2mm;font-weight:600;color:#383530}'
      + '.fin-paper .fp-sw{display:inline-block;width:14mm;height:10mm;border:.2mm solid #DAD7D2;background:#F8F8F7;overflow:hidden;vertical-align:middle}'
      + '.fin-paper .fp-sw img{width:100%;height:100%;object-fit:contain;display:block;background:#fff}'
      + '.fin-paper .fp-note{margin-top:4mm;font-size:2.4mm;font-weight:600;color:#413E38}'
      + '.fin-paper .fp-foot{display:flex;justify-content:space-between;margin-top:3mm;padding-top:2mm;border-top:.2mm solid #DAD7D2;font-size:2.2mm;font-weight:700;letter-spacing:.16em;color:#413E38}'
      + '.pp-xonly{position:absolute;right:0;top:0;width:18px;height:18px;border:0;border-radius:50%;background:#F6F2ED;color:#383530;font-size:12px;line-height:1;display:grid;place-items:center;padding:0}'
      + '.pp-addbtn{margin-top:3mm;height:8mm;padding:0 4mm;border:.22mm dashed #D5D1CC;background:none;border-radius:2mm;font-size:2.6mm;font-weight:750;color:#383530}'
      + '.pp-listgrid .pp-litem{position:relative}'
      + '@media screen{.pp-addbtn,.pp-xonly{display:none!important}}'
      + '@media print{.pp-addbtn,.pp-xonly{display:none!important}.pp-pin{border-bottom:0!important}.pp-pin::placeholder{color:transparent}}';
    document.head.appendChild(st);
  }

  /* ================= utils ================= */
  function $(sel, root){ return (root || document).querySelector(sel); }
  function pad2(n){ return String(n).padStart(2, '0'); }
  function esc(s){
    return String(s == null ? '' : s).replace(/[&<>"']/g, function(c){
      return ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[c];
    });
  }
  function uid(prefix){
    return (prefix || 'id') + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }
  /* v39.92 — 새로 만드는 기록(지출·AS 접수)의 id 를 "같은 내용이면 같은 id" 로 준다.
     저장 응답을 받지 못해(연결 끊김) 다시 누르면 서버가 이미 저장된 같은 id 를 알아보고 새로 만들지 않는다.
     내용을 하나라도 바꾸면 새 id 라 다른 기록이 막히지 않는다. 성공하면 retryIdDone 으로 비운다. */
  var RETRY_IDS = {};
  function retryId(kind, payload){
    var fp = '';
    try { fp = JSON.stringify(payload); } catch (e) { fp = String(Math.random()); }
    var cur = RETRY_IDS[kind];
    if (cur && cur.fp === fp) return cur.id;
    RETRY_IDS[kind] = { fp: fp, id: uid(kind) };
    return RETRY_IDS[kind].id;
  }
  function retryIdDone(kind){ delete RETRY_IDS[kind]; }
  function nowIso(){ return new Date().toISOString(); }
  function clamp(n, lo, hi){ return Math.min(hi, Math.max(lo, n)); }
  function has(obj, key){ return Object.prototype.hasOwnProperty.call(obj, key); }

  /* ================= dates ================= */
  function toDate(s){
    if (!s) return null;
    var p = String(s).split('-').map(Number);
    if (p.length !== 3 || !p[0] || !p[1] || !p[2]) return null;
    var d = new Date(p[0], p[1] - 1, p[2]);
    return isNaN(d.getTime()) ? null : d;
  }
  function fmtDate(d){ return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  function todayStr(){ return fmtDate(new Date()); }
  function addDays(s, n){
    var d = toDate(s);
    if (!d) return s;
    d.setDate(d.getDate() + n);
    return fmtDate(d);
  }
  function daysBetween(a, b){
    if (!a || !b) return 0;
    var A = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
    var B = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
    return Math.round((B - A) / 86400000);
  }
  function durDays(a, b){
    var x = toDate(a), y = toDate(b);
    if (!x || !y) return 1;
    return Math.max(1, daysBetween(x, y) + 1);
  }
  function fmtShort(s){
    var d = toDate(s);
    if (!d) return '—';
    var head = d.getFullYear() !== new Date().getFullYear() ? String(d.getFullYear()).slice(2) + '.' : '';
    return head + (d.getMonth() + 1) + '.' + d.getDate();
  }
  function fmtFull(s){
    var d = toDate(s);
    if (!d) return '—';
    return d.getFullYear() + '.' + pad2(d.getMonth() + 1) + '.' + pad2(d.getDate());
  }
  function fmtClock(iso){
    if (!iso) return '';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    return pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds());
  }

  /* ================= 한국 법정 공휴일 (2025~2028) =================
     「관공서의 공휴일에 관한 규정」 기준. 양력 고정 공휴일 + 음력 명절(설날·
     부처님오신날·추석) + 대체공휴일 + 선거일을 날짜 그대로 표에 담았다.
     2027·2028년은 한국천문연구원 달력자료(잠정) 기준이라 월력요항 확정 시 바뀔 수 있다.
     외부 API 없이 표에서 바로 찾으므로 달력이 느려지지 않는다. */
  var KR_HOLIDAYS = {
    /* 2025 */
    '2025-01-01': '신정',
    '2025-01-28': '설날 연휴', '2025-01-29': '설날', '2025-01-30': '설날 연휴',
    '2025-03-01': '삼일절', '2025-03-03': '삼일절 대체',
    '2025-05-05': '어린이날·부처님오신날', '2025-05-06': '부처님오신날 대체',
    '2025-06-06': '현충일',
    '2025-08-15': '광복절',
    '2025-10-03': '개천절',
    '2025-10-05': '추석 연휴', '2025-10-06': '추석', '2025-10-07': '추석 연휴', '2025-10-08': '추석 대체',
    '2025-10-09': '한글날',
    '2025-12-25': '성탄절',
    /* 2026 — 노동절(5/1)·제헌절(7/17)이 관공서 공휴일로 새로 들어왔다. */
    '2026-01-01': '신정',
    '2026-02-16': '설날 연휴', '2026-02-17': '설날', '2026-02-18': '설날 연휴',
    '2026-03-01': '삼일절', '2026-03-02': '삼일절 대체',
    '2026-05-01': '노동절',
    '2026-05-05': '어린이날',
    '2026-05-24': '부처님오신날', '2026-05-25': '부처님오신날 대체',
    '2026-06-03': '지방선거일',
    '2026-06-06': '현충일',
    '2026-07-17': '제헌절',
    '2026-08-15': '광복절', '2026-08-17': '광복절 대체',
    '2026-09-24': '추석 연휴', '2026-09-25': '추석', '2026-09-26': '추석 연휴',
    '2026-10-03': '개천절', '2026-10-05': '개천절 대체',
    '2026-10-09': '한글날',
    '2026-12-25': '성탄절',
    /* 2027 (잠정) */
    '2027-01-01': '신정',
    '2027-02-06': '설날 연휴', '2027-02-07': '설날', '2027-02-08': '설날 연휴', '2027-02-09': '설날 대체',
    '2027-03-01': '삼일절',
    '2027-05-01': '노동절', '2027-05-03': '노동절 대체',
    '2027-05-05': '어린이날',
    '2027-05-13': '부처님오신날',
    '2027-06-06': '현충일',
    '2027-07-17': '제헌절', '2027-07-19': '제헌절 대체',
    '2027-08-15': '광복절', '2027-08-16': '광복절 대체',
    '2027-09-14': '추석 연휴', '2027-09-15': '추석', '2027-09-16': '추석 연휴',
    '2027-10-03': '개천절', '2027-10-04': '개천절 대체',
    '2027-10-09': '한글날', '2027-10-11': '한글날 대체',
    '2027-12-25': '성탄절', '2027-12-27': '성탄절 대체',
    /* 2028 (잠정) */
    '2028-01-01': '신정',
    '2028-01-26': '설날 연휴', '2028-01-27': '설날', '2028-01-28': '설날 연휴',
    '2028-03-01': '삼일절',
    '2028-04-12': '국회의원선거일',
    '2028-05-01': '노동절',
    '2028-05-02': '부처님오신날',
    '2028-05-05': '어린이날',
    '2028-06-06': '현충일',
    '2028-07-17': '제헌절',
    '2028-08-15': '광복절',
    '2028-10-02': '추석 연휴', '2028-10-03': '추석·개천절', '2028-10-04': '추석 연휴', '2028-10-05': '추석 대체',
    '2028-10-09': '한글날',
    '2028-12-25': '성탄절'
  };

  function holidayName(dateStr){ return KR_HOLIDAYS[String(dateStr == null ? '' : dateStr)] || ''; }
  function isHoliday(dateStr){ return holidayName(dateStr) !== ''; }
  function isRedDay(dateStr){
    if (isHoliday(dateStr)) return true;
    var d = toDate(dateStr);
    return !!d && d.getDay() === 0;
  }

  /* ================= api ================= */
  function apiError(message, code){
    var e = new Error(message || '요청을 처리하지 못했어요');
    e.code = code || 'failed';
    return e;
  }

  /* ------------------------------------------------------------------
     v38.12 — 저장·불러오기 안정화
      ① 모든 요청에 응답 제한 시간(20초)을 둔다. 회선이 끊긴 채로 두면 `저장 중`에서 영영 멈춘다.
      ② 불러오기는 일시 오류(연결 실패·시간 늦음·5xx)에 3번까지 조용히 다시 보낸다.
      ③ 저장은 결과가 같은 동작(같은 내용을 다시 보내도 상태가 같아지는 것)만 2번까지 다시 보낸다.
         현장 생성·사진 업로드처럼 다시 보내면 하나 더 생기는 동작은 다시 보내지 않는다.
      ④ 화면에서 나가는 쓰기 요청은 한 줄로 세워 하나씩 보낸다. 연속 클릭·0.7초 자동저장·
         사진 여러 장 첨부가 겹쳐도, 늦게 도착한 옛 요청이 새 저장을 되돌리지 않는다.
     ------------------------------------------------------------------ */
  var API_TIMEOUT_MS = 20000;
  /* 다시 보내도 결과가 같은 동작만. (현장 생성·사진 업로드·추가공사 등록처럼 보낼 때마다 하나 더 생기는 것은 넣지 않는다.
     삭제는 성공 뒤 응답이 유실되면 두 번째 요청이 404 가 되어 오해를 준다 — 자동 재시도 대신 `다시 시도` 버튼으로 둔다) */
  var RETRY_POST = {
    'session': 1, 'save-tasks': 1, 'toggle-task': 1, 'update-site': 1, 'reorder-sites': 1,
    'save-proposal': 1, 'save-payments': 1, 'save-workorders': 1, 'save-contracts': 1,
    'save-budget': 1, 'set-contract-total': 1,
    'add-photo-tag': 1, 'delete-photo-tag': 1, 'set-tag-status': 1,
    'add-photo-annotations': 1, 'delete-photo-annotation': 1, 'clear-customer-annotations': 1,
    'move-photo-annotation': 1, 'update-photo-annotation': 1,
    'update-as-request': 1
  };

  function sleepMs(ms){ return new Promise(function(r){ setTimeout(r, ms); }); }
  function isRetriableError(err){ return !!err && (err.code === 'network' || err.code === 'timeout'); }

  async function fetchJson(url, opts, ms){
    var o = {};
    for (var k in opts){ if (has(opts, k)) o[k] = opts[k]; }
    var ctl = null, timer = null;
    if (typeof AbortController === 'function'){
      ctl = new AbortController();
      o.signal = ctl.signal;
      timer = setTimeout(function(){ try { ctl.abort(); } catch(e){} }, ms || API_TIMEOUT_MS);
    }
    try {
      var res = await fetch(url, o);
      var body = null;
      try { body = await res.json(); } catch(e){ body = null; }
      return { res: res, body: body };
    } catch(err){
      var aborted = !!(ctl && ctl.signal && ctl.signal.aborted);
      throw apiError(aborted ? '서버 응답이 늦어 요청을 멈췄어요' : '서버에 연결하지 못했어요', aborted ? 'timeout' : 'network');
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  /* 불러오기 — 일시 오류는 0.5초·1초 쉬었다 다시(최대 3번).
     401·403·404 처럼 다시 보내도 답이 같은 응답은 그대로 올린다. */
  async function fetchGet(url, headers, softError){
    var last = null;
    for (var attempt = 0; attempt < 3; attempt++){
      if (attempt) await sleepMs(500 * attempt);
      try {
        var got = await fetchJson(url, { method: 'GET', headers: headers, cache: 'no-store' });
        if (got.res.status >= 500 && attempt < 2){ last = apiError(softError, 'failed'); continue; }
        return got;
      } catch(err){
        last = err;
        if (!isRetriableError(err) || attempt === 2) throw err;
      }
    }
    throw last || apiError(softError, 'failed');
  }

  /* 쓰기 요청 한 줄 세우기 — 앞 요청이 끝나야 다음 요청이 나간다. */
  var sendChain = Promise.resolve();
  function queueSend(run){
    var next = sendChain.then(function(){ return run(); }, function(){ return run(); });
    sendChain = next.then(function(){}, function(){});
    return next;
  }

  /* v39.89 — since: 지금 화면이 가진 rev. 서버 rev 가 같으면 전체 대신 { unchanged:true } 만 온다. */
  function sinceQuery(since, first){
    var n = Number(since) || 0;
    return n > 0 ? (first ? '?' : '&') + 'since=' + n : '';
  }

  async function apiGet(since){
    var headers = { 'Accept': 'application/json' };
    if (state.token) headers['Authorization'] = 'Bearer ' + state.token;
    var st = readSiteTokens();
    if (st && Object.keys(st).length) headers['X-Site-Tokens'] = JSON.stringify(st);
    var got = await fetchGet(API + sinceQuery(since, true), headers, '현장 정보를 불러오지 못했어요');
    var res = got.res, body = got.body;
    if (!res.ok || !body || body.ok !== true) {
      throw apiError((body && body.error) || '현장 정보를 불러오지 못했어요', res.status === 401 ? 'unauthorized' : 'failed');
    }
    return body;
  }

  async function apiGetPartner(since){
    var url = API + '?partner=1&site=' + encodeURIComponent(PARTNER.site) + '&k=' + encodeURIComponent(PARTNER.key) + sinceQuery(since, false);
    var got = await fetchGet(url, { 'Accept': 'application/json' }, '현장 정보를 불러오지 못했어요');
    var res = got.res, body = got.body;
    if (res.status === 403) throw apiError((body && body.error) || '링크가 올바르지 않습니다.', 'forbidden');
    if (!res.ok || !body || body.ok !== true) {
      throw apiError((body && body.error) || '현장 정보를 불러오지 못했어요', res.status === 401 ? 'unauthorized' : 'failed');
    }
    return body;
  }

  /* since(선택) — 20초 자동 새로고침만 준다. 저장 충돌 뒤·로그인·수동 새로고침은 항상 전체를 받는다. */
  function fetchState(since){
    if (CLIENT_MODE) return apiGetClient(since);
    if (!PARTNER_MODE) return apiGet(since);
    if (!PARTNER) return Promise.reject(apiError('링크에 현장 정보가 없습니다. 담당자에게 시공자용 링크를 다시 받아 주세요.', 'forbidden'));
    return apiGetPartner(since);
  }

  /* 고객 전용 링크(?c=) — 그 현장 하나만 받는다. */
  async function apiGetClient(since){
    var headers = { 'Accept': 'application/json' };
    var st = readSiteTokens();
    if (st && Object.keys(st).length) headers['X-Site-Tokens'] = JSON.stringify(st);
    var got = await fetchGet(API + '?c=' + encodeURIComponent(CLIENT_KEY) + sinceQuery(since, false), headers, '현장 정보를 불러오지 못했어요');
    var res = got.res, body = got.body;
    if (res.status === 404) throw apiError((body && body.error) || '링크가 올바르지 않습니다.', 'forbidden');
    if (!res.ok || !body || body.ok !== true) throw apiError((body && body.error) || '현장 정보를 불러오지 못했어요', 'failed');
    return body;
  }

  /* 시공자 화면의 쓰기 요청 — 그 현장 링크의 site·k 를 헤더로 함께 보낸다(서버가 현장 하나만 연다). */
  function addPartnerHeaders(headers){
    if (PARTNER_MODE && PARTNER && PARTNER.site && PARTNER.key){
      headers['X-Partner-Site'] = PARTNER.site;
      headers['X-Partner-Key'] = PARTNER.key;
    }
    return headers;
  }

  /* 쓰기 요청 — 큐에 세워 순서대로 보낸다. 같은 동작은 일시 오류에 한 번 더 보낸다.
     (409 는 아래 sendPost 안에서 최신 상태를 받아 한 번만 다시 보낸다 — 큐 안에서 다시 큐를 부르면 서로 기다린다) */
  function apiPost(payload, url, retried){
    return queueSend(function(){ return sendPost(payload, url, retried); });
  }

  async function sendPost(payload, url, retried){
    var headers = addPartnerHeaders({ 'Content-Type': 'application/json' });
    if (state.token) headers['Authorization'] = 'Bearer ' + state.token;
    /* 관리자 토큰은 헤더로 보내지만, 서버의 일부 액션이 body.token 만 보는 경우가 있어 함께 실어 둔다.
       (하자 수정·공정 지정처럼 apiPost 를 직접 부르는 곳이 '권한이 없습니다'로 막히지 않게) */
    var sendBody = payload;
    if ((!url || url === API) && state.token && payload && typeof payload === 'object' && !payload.token){
      sendBody = Object.assign({}, payload, { token: state.token });
    }
    var st = readSiteTokens();
    if (st && Object.keys(st).length) headers['X-Site-Tokens'] = JSON.stringify(st);
    var action = (sendBody && typeof sendBody.action === 'string') ? sendBody.action : '';
    var tries = ((!url || url === API) && RETRY_POST[action]) ? 2 : 1;
    var got = null, lastErr = null;
    for (var attempt = 0; attempt < tries; attempt++){
      if (attempt) await sleepMs(600);
      try { got = await fetchJson(url || API, { method: 'POST', headers: headers, body: JSON.stringify(sendBody) }); break; }
      catch(err){
        lastErr = err;
        if (!isRetriableError(err) || attempt === tries - 1) throw err;
      }
    }
    if (!got) throw lastErr || apiError('저장하지 못했어요');
    var res = got.res, body = got.body;
    if (res.status === 401) throw apiError((body && body.error) || '비밀번호가 맞지 않습니다.', 'unauthorized');
    if (res.status === 429) throw apiError((body && body.error) || '시도가 너무 많습니다.', 'locked');
    /* 다른 관리자가 같은 순간에 먼저 저장함(409) — 최신 상태를 받아 한 번만 다시 보낸다. */
    if (res.status === 409){
      if (!retried){
        try { if (applyServerState(await fetchState())) render(); } catch(e){}
        return sendPost(payload, url, true);
      }
      throw apiError((body && body.error) || '다른 곳에서 먼저 저장했습니다. 새로고침 후 다시 시도해 주세요.', 'conflict');
    }
    if (res.status === 404) throw apiError((body && body.error) || '대상을 찾지 못했어요.', 'notfound');
    if (!res.ok || !body || body.ok !== true) {
      throw apiError((body && body.error) || '저장하지 못했어요', 'failed');
    }
    return body;
  }

  async function apiDelete(url){
    var headers = {};
    if (state.token) headers['Authorization'] = 'Bearer ' + state.token;
    /* 지우기는 다시 보내도 결과가 같다 — 연결이 끊겼으면 한 번 더 보낸다. */
    var got = null, lastErr = null;
    for (var attempt = 0; attempt < 2; attempt++){
      if (attempt) await sleepMs(500);
      try { got = await fetchJson(url, { method: 'DELETE', headers: headers }); break; }
      catch(err){
        lastErr = err;
        if (!isRetriableError(err)) throw err;
      }
    }
    if (!got) throw lastErr || apiError('삭제하지 못했어요');
    var res = got.res, body = got.body;
    if (!res.ok || !body || body.ok !== true) {
      throw apiError((body && body.error) || '삭제하지 못했어요', res.status === 401 ? 'unauthorized' : 'failed');
    }
    return body;
  }

  function readSiteTokens(){
    try { return JSON.parse(localStorage.getItem(SITE_TOKENS_KEY) || '{}') || {}; } catch(e){ return {}; }
  }
  function writeSiteToken(siteId, token){
    try {
      var map = readSiteTokens();
      if (token) map[siteId] = token;
      else delete map[siteId];
      localStorage.setItem(SITE_TOKENS_KEY, JSON.stringify(map));
    } catch(e){}
  }

  function readToken(){
    try { return localStorage.getItem(TOKEN_KEY) || null; } catch(e){ return null; }
  }
  function writeToken(token){
    try { localStorage.setItem(TOKEN_KEY, token); } catch(e){}
    try { localStorage.setItem(ADMIN_MODE_KEY, '1'); } catch(e){}
  }
  function readAdminMode(){
    try { return localStorage.getItem(ADMIN_MODE_KEY) === '1'; } catch(e){ return false; }
  }
  function clearAdminMode(){
    try { localStorage.removeItem(ADMIN_MODE_KEY); } catch(e){}
  }
  function clearToken(){
    try { localStorage.removeItem(TOKEN_KEY); } catch(e){}
    state.token = null;
  }

  /* ================= state sync ================= */
  /* 서버 응답을 화면 상태로 옮긴다.
     v38.12 — 응답의 rev 가 지금 화면보다 옛것이면 반영하지 않는다(return false).
     느린 조회 응답이 저장 뒤에 도착해 방금 지운 사진·공정을 되살리는 일을 막는다. */
  function applyServerState(body, opts){
    if (!body || typeof body !== 'object') return false;
    var incomingRev = Number(body.rev) || 0;
    if (!(opts && opts.force) && state.rev && incomingRev && incomingRev < state.rev) return false;
    var prevRev = Number(state.rev) || 0;
    var map = {};
    var sites = [];
    var list = Array.isArray(body.sites) ? body.sites : [];
    for (var i = 0; i < list.length; i++){
      var s = list[i] || {};
      if (!s.id) continue;
      map[s.id] = Array.isArray(s.tasks) ? s.tasks : [];
      sites.push({
        id: s.id, name: s.name || '', pyeong: s.pyeong || '',
        start: s.start || '', end: s.end || '', sample: s.sample === true,
        hasViewPin: s.hasViewPin === true, locked: s.locked === true,
        viewPin: typeof s.viewPin === 'string' ? s.viewPin : '',
        /* 동·호수 — 고객·시공자 응답은 viewPin 대신 unit 으로 내려온다. */
        unit: typeof s.unit === 'string' ? s.unit : '',
        address: typeof s.address === 'string' ? s.address : '',
        lobbyPin: typeof s.lobbyPin === 'string' ? s.lobbyPin : '',
        doorPin: typeof s.doorPin === 'string' ? s.doorPin : '',
        managerPhone: typeof s.managerPhone === 'string' ? s.managerPhone : '',
        managerName: typeof s.managerName === 'string' ? s.managerName : '',
        managerTitle: typeof s.managerTitle === 'string' ? s.managerTitle : '',
        clientName: typeof s.clientName === 'string' ? s.clientName : '',
        clientPhone: typeof s.clientPhone === 'string' ? s.clientPhone : '',
        clientMoveIn: typeof s.clientMoveIn === 'string' ? s.clientMoveIn : '',
        clientFamily: typeof s.clientFamily === 'string' ? s.clientFamily : '',
        clientMemo: typeof s.clientMemo === 'string' ? s.clientMemo : '',
        /* v39.76 — 현장별 목표 마진율(이윤율). 서버에 저장되어 새로고침·다른 기기에서도 유지된다. */
        targetMargin: (typeof s.targetMargin === 'number' && isFinite(s.targetMargin)) ? s.targetMargin : null,
        partnerKey: typeof s.partnerKey === 'string' ? s.partnerKey : '',
        createdAt: s.createdAt || '', updatedAt: s.updatedAt || '',
        payments: (s.payments && typeof s.payments === 'object') ? s.payments : null,
        changes: Array.isArray(s.changes) ? s.changes : [],
        asRequests: Array.isArray(s.asRequests) ? s.asRequests : [],
        finance: (s.finance && typeof s.finance === 'object') ? s.finance : { contractTotal: 0, expenses: [] },
        contracts: Array.isArray(s.contracts) ? s.contracts : [],
        /* v38.7 — 제안서 · 마감재 (관리자 응답에만 실린다) */
        proposal: (s.proposal && typeof s.proposal === 'object') ? s.proposal : null
      });
    }
    state.sites = sites;
    state.tasks = map;
    state.updatedAt = body.updatedAt || nowIso();
    if (incomingRev) state.rev = incomingRev;
    /* 관리자 응답에 실려 오는 저장소 사용량(250MB 무료 한도) */
    if (body.storage && typeof body.storage === 'object' && body.storage.limit > 0){
      state.storage = {
        bytes: Math.max(0, Number(body.storage.bytes) || 0),
        limit: Number(body.storage.limit) || 0,
        percent: Math.max(0, Number(body.storage.percent) || 0)
      };
    }
    if (typeof body.pinIsDefault === 'boolean') state.pinIsDefault = body.pinIsDefault;
    if (typeof body.pinConfigured === 'boolean') state.pinConfigured = body.pinConfigured;
    if (typeof body.homeHeroImage === 'string') state.homeHeroImage = body.homeHeroImage;
    /* v39.69 — 회사 입금 계좌(관리자 응답에만 실린다). */
    if (body.companyBank && typeof body.companyBank === 'object'){
      state.companyBank = {
        bankName: typeof body.companyBank.bankName === 'string' ? body.companyBank.bankName : '',
        accountNo: typeof body.companyBank.accountNo === 'string' ? body.companyBank.accountNo : '',
        accountHolder: typeof body.companyBank.accountHolder === 'string' ? body.companyBank.accountHolder : ''
      };
    }
    /* v39.85 — 팀 캘린더 · 사내 신청서(관리자 응답에만 실린다).
       고객·시공자 응답에는 없으므로, 없을 때는 지금 값을 그대로 둔다. */
    if (Array.isArray(body.teamEvents)) state.teamEvents = body.teamEvents;
    if (Array.isArray(body.teamMembers)) state.teamMembers = body.teamMembers;
    if (Array.isArray(body.teamLabels)) state.teamLabels = body.teamLabels;
    if (Array.isArray(body.teamRequests)) state.teamRequests = body.teamRequests;
    if (Array.isArray(body.estimates)) state.estimates = body.estimates;
    /* v40.48 — 홈 카테고리 개인화 설정(관리자 응답에만 실린다).
       아직 서버에 못 올린 편집이 있으면(homeDirty) 서버 값으로 덮지 않는다. */
    if (body.homeLayout !== undefined && !state.homeDirty){
      state.homeLayout = body.homeLayout || null;
      if (typeof homeLayoutCacheWrite === 'function') homeLayoutCacheWrite(state.homeLayout);
    }
    if (!state.currentId || !map.hasOwnProperty(state.currentId)) {
      state.currentId = state.sites.length ? state.sites[0].id : null;
    }
    state.loaded = true;
    state.failed = false;
    state.failMessage = '';
    /* v38.12 — 같은 기기의 다른 창(관리자·고객·시공자 화면)에 '바뀌었다'를 알린다.
       그 창은 받은 즉시 새 rev 를 불러와 맞춘다 — 20초 주기를 기다리지 않는다. */
    if (incomingRev && incomingRev > prevRev){
      try { localStorage.setItem(SYNC_KEY, incomingRev + ':' + Date.now()); } catch(e){}
    }
    state.fullAt = Date.now();
    return true;
  }

  async function loadInitial(){
    /* 고객용 주소(/)에서는 저장된 관리자 토큰을 읽지 않는다 — 항상 보기 전용으로 연다. */
    state.token = ADMIN_ENTRY ? readToken() : null;
    /* 자주 쓰는 담당 숨김은 이 기기에 먼저 캐시해 두고, 로그인 뒤 서버 값으로 맞춘다. */
    state.workerHidden = readWorkerHiddenCache();
    try {
      var body = await fetchState();
      applyServerState(body);
      if (ADMIN_ENTRY && state.token) {
        try {
          /* v37 — session 은 만료·폐기된 토큰에도 200 { ok:true, valid:false } 로 답한다.
             valid 를 보지 않으면 옛 토큰을 그대로 들고 '편집 중'으로 남아 빈 화면을 보게 된다. */
          var sess = await apiPost({ action: 'session', token: state.token });
          if (!sess || sess.valid !== true) { clearToken(); state.canEdit = false; }
          else { state.canEdit = true; preloadPostcode(); }
        } catch(err){
          if (err.code === 'unauthorized') { clearToken(); state.canEdit = false; }
          else state.canEdit = true;
        }
      }
      render();
      startAutoRefresh();
      if (state.canEdit) afterPaint(loadWorkerHidden, 900);
      if (state.canEdit) afterPaint(loadContacts, 1400);
      /* 이 기기가 이미 알림을 켰는지 화면 버튼에 반영한다. */
      refreshPushUI();
      /* 앱이 다시 열렸다면 작성 중이던 폼을 같은 자리로 되살린다. */
      restoreDraftOnLoad();
      draftBooted = true;
      /* v38.12 — 지난번에 올렸지만 공정에 붙이지 못한 사진이 있으면 조용히 이어 붙인다. */
      if (state.canEdit) setTimeout(function(){ resumePendingPhotos(); }, 900);
      if (ADMIN_ENTRY && state.wantLogin && !state.canEdit) {
        state.wantLogin = false;
        openLogin();
      }
      return;
    } catch(err){
      state.loaded = false;
      state.failed = true;
      state.failMessage = err.message;
      render();
    }
    startAutoRefresh();
  }

  function refreshNow(manual, force){
    if (state.saving > 0) return Promise.resolve(false);
    /* v35 — 어떤 폼이든 작성 중이면 화면을 다시 그리지 않는다.
       (서버에서 받은 최신 상태는 pendingRefresh 로 미뤄 두었다가 저장·취소 뒤에 반영한다)
       force=true 는 로그인·현장 열기처럼 '지금 꼭 반영해야 하는' 흐름만 쓴다. */
    if (!force && isUserEditing()){
      state.pendingRefresh = true;
      if (manual) toast('작성 중인 내용이 지워지지 않게 새로고침을 미뤘어요 · 마치면 최신 상태로 맞춰 드릴게요');
      return Promise.resolve(false);
    }
    clearTimeout(refreshTimer);
    return new Promise(function(resolve){
      refreshTimer = setTimeout(async function(){
        refreshTimer = null;
        try {
          /* v39.89 — 자동(20초) 새로고침은 '바뀐 게 있나'만 먼저 묻는다. 수동·강제·3분에 한 번은 전체를 받는다
             (저장소 사용량·권한 만료처럼 rev 가 안 바뀌어도 달라지는 것을 따라잡기 위해). */
          var lite = !manual && !force && state.loaded && Number(state.rev) > 0 &&
            (Date.now() - (Number(state.fullAt) || 0)) < FULL_REFRESH_MS;
          var body = await fetchState(lite ? state.rev : 0);
          if (body && body.unchanged === true){
            /* 관리자 화면의 토큰 유효 여부가 화면 상태와 다르면(만료·전체 로그아웃) 전체를 다시 받는다. */
            var editorMismatch = (typeof body.editor === 'boolean') && body.editor !== !!state.token;
            if (!editorMismatch && Number(body.rev) === Number(state.rev)){
              if (manual) toast('최신 상태에요');
              resolve(true);
              return;
            }
            body = await fetchState(0);
          }
          /* 전체를 받은 시각 — rev 가 같아 화면에 반영하지 않는 경우에도 기록해야
             3분 주기 전체 받기가 매번 반복되지 않는다. */
          if (body && body.unchanged !== true) state.fullAt = Date.now();
          /* 받아 오는 사이에 작성을 시작했으면 화면에 바로 덮지 않고 보류해 둔다. */
          if (!force && isUserEditing()){
            state.pendingServerState = body;
            state.pendingRefresh = true;
            resolve(false);
            return;
          }
          /* v38.12 — 서버 rev 가 그대로면(바뀐 게 없으면) 화면을 다시 그리지 않는다.
             20초마다 통째로 다시 그리면 사진·글이 깜박이고, 느린 옛 응답은 지운 것을 되살린다. */
          var incomingRev = Number(body.rev) || 0;
          if (!force && state.loaded && incomingRev && incomingRev === Number(state.rev)){
            if (manual) toast('최신 상태에요');
            resolve(true);
            return;
          }
          if (!applyServerState(body)){ resolve(false); return; }
          if (state.token && !state.canEdit) { state.canEdit = true; }
          render();
          if (manual) toast('최신 상태로 새로고침했어요');
          resolve(true);
        } catch(err){
          if (manual) toast(err.message || '새로고침하지 못했어요');
          render();
          resolve(false);
        }
      }, manual ? 0 : 120);
    });
  }

  /* 보류해 둔 최신 상태를 지금 반영한다. 작성 중이면 아무것도 하지 않는다. */
  function flushPendingRefresh(){
    if (state.saving > 0) return false;
    if (!state.pendingRefresh && !state.pendingServerState) return false;
    if (isUserEditing()) return false;
    var body = state.pendingServerState;
    state.pendingServerState = null;
    state.pendingRefresh = false;
    if (body){
      if (!applyServerState(body)){ state.pendingRefresh = false; return false; }
      if (state.token && !state.canEdit) state.canEdit = true;
      render();
      return true;
    }
    refreshNow(false);
    return true;
  }

  /* 화면이 다시 보이거나 창이 앞으로 나왔을 때의 동기화 — 작성 중이면 미뤄 둔다. */
  function backgroundRefresh(){
    if (!state.loaded) return;
    if (state.saving > 0) return;
    if (isUserEditing()){ state.pendingRefresh = true; return; }
    if (state.pendingRefresh || state.pendingServerState){ flushPendingRefresh(); return; }
    refreshNow(false);
  }

  function startAutoRefresh(){
    if (autoTimer) clearInterval(autoTimer);
    autoTimer = setInterval(function(){
      if (document.hidden) return;
      if (state.saving > 0) return;
      if (isUserEditing()) return;
      if (state.pendingRefresh || state.pendingServerState){ flushPendingRefresh(); return; }
      refreshNow(false);
    }, AUTO_REFRESH_MS);
  }

  /* ================= data helpers ================= */
  function loadTasks(id){ return state.tasks[id] || []; }

  /* v39.80 — 공정은 날짜 순서대로. 시작일 오름차순, 같으면 끝일 오름차순, 날짜가 없는 공정은 뒤로.
     저장할 때 이 순서로 넣어 두면 화면의 번호(01·02·03…)도 날짜 순서를 따른다. */
  function sortTasksByDate(list){
    var arr = (list || []).slice();
    arr.sort(function(a, b){
      var as = String((a && a.start) || ''), bs = String((b && b.start) || '');
      if (!as && !bs) return 0;
      if (!as) return 1;
      if (!bs) return -1;
      if (as !== bs) return as < bs ? -1 : 1;
      var ae = String((a && a.end) || as), be = String((b && b.end) || bs);
      if (ae !== be) return ae < be ? -1 : 1;
      return 0;
    });
    return arr;
  }

  function buildTasks(start, end){
    var s = toDate(start), e = toDate(end);
    var span = (s && e) ? Math.max(0, daysBetween(s, e)) : 0;
    var days = span + 1;
    var totalW = STANDARD.reduce(function(a, x){ return a + x[1]; }, 0);
    var bounds = [0];
    var acc = 0;
    for (var i = 0; i < STANDARD.length; i++){
      acc += STANDARD[i][1];
      bounds.push(Math.min(days, Math.max(1, Math.round(acc / totalW * days))));
    }
    for (var j = 1; j < bounds.length; j++){
      if (bounds[j] < bounds[j - 1]) bounds[j] = bounds[j - 1];
    }
    bounds[bounds.length - 1] = days;

    return STANDARD.map(function(st, i){
      var so = Math.min(bounds[i], days - 1);
      var eo = Math.min(days - 1, Math.max(so, bounds[i + 1] - 1));
      return {
        id: uid('t'), name: st[0],
        start: addDays(start, so), end: addDays(start, eo),
        assignee: '', memo: '', done: false, doneAt: null
      };
    });
  }

  function currentSite(){
    for (var i = 0; i < state.sites.length; i++){
      if (state.sites[i].id === state.currentId) return state.sites[i];
    }
    return null;
  }

  function dday(site){
    if (!site.start || !site.end) return { value: '–', label: '기간 미정' };
    var today = toDate(todayStr());
    var st = toDate(site.start), en = toDate(site.end);
    if (!st || !en) return { value: '–', label: '기간 미정' };
    if (today < st) return { value: 'D-' + daysBetween(today, st), label: '시작까지' };
    if (today > en) return { value: 'D+' + daysBetween(en, today), label: '종료 후' };
    return { value: 'D-' + daysBetween(today, en), label: '남은 기간' };
  }

  function stats(site, tasks){
    var total = tasks.length;
    var done = 0;
    for (var i = 0; i < tasks.length; i++) if (tasks[i].done) done++;
    var today = todayStr();
    var todayCount = 0, late = 0;
    for (var j = 0; j < tasks.length; j++){
      var t = tasks[j];
      if (!t.done && t.start && t.end && t.start <= today && today <= t.end) todayCount++;
      if (!t.done && t.end && today > t.end) late++;
    }
    return {
      total: total, done: done,
      pct: total ? Math.round(done / total * 100) : 0,
      todayCount: todayCount, late: late, dd: dday(site)
    };
  }

  function taskStatus(t){
    if (t.done) return { key: 'done', label: '완료' };
    var today = todayStr();
    if (t.end && today > t.end) return { key: 'late', label: '지연' };
    if (t.start && t.end && t.start <= today && today <= t.end) return { key: 'now', label: '진행 중' };
    if (t.start && today < t.start) return { key: 'ready', label: '예정' };
    return { key: 'now', label: '진행 중' };
  }

  function periodShort(site){
    if (!site.start || !site.end) return '기간 미정';
    return fmtShort(site.start) + ' – ' + fmtShort(site.end);
  }
  function periodText(site){
    if (!site.start || !site.end) return '공사 기간 미정';
    var days = durDays(site.start, site.end);
    return fmtFull(site.start) + ' – ' + fmtFull(site.end) + ' · ' + days + '일';
  }

  /* ================= icons ================= */
  var ICON_CHECK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7"/></svg>';
  var ICON_PENCIL = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4L18.5 9.5a2.1 2.1 0 0 0-3-3L5 17v3Z"/><path d="m13.5 6.5 4 4"/></svg>';
  var ICON_TRASH = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16"/><path d="M9.5 7V4.8h5V7"/><path d="M6.5 7 7.6 20h8.8L17.5 7"/></svg>';
  var ICON_REFRESH = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/></svg>';

  /* ================= install · external browser · share ================= */
  /* v39.92 — 공유 링크의 앱 주소는 brand.json(baseUrl) 에서 읽는다. */
  var APP_URL = String(BRAND.baseUrl).replace(/\/+$/, '');

  /*
   * 시공자(협력업체) 전용 화면 — /partner?site=<현장 id>&k=<시공자 키>
   * 링크만 있으면 로그인·동호수 입력 없이 그 현장 하나를 연다.
   * 쓰기는 현장에서 필요한 두 가지(마감사진 올리기·하자 처리 완료)만 서버가 허용한다.
   */
  var PARTNER = (function(){
    try {
      var p = new URLSearchParams(location.search);
      var q = p.get('q');
      if (q && q.indexOf('~') >= 0){
        var parts = q.split('~');
        if (parts[0] && parts[1]) return { site: parts[0], key: parts[1], trade: parts[2] || '', onlyAs: parts[3] === 'as' };
      }
      var site = p.get('site') || p.get('s');
      var key = p.get('k') || p.get('key');
      if (site && key) return { site: site, key: key };
    } catch(e){}
    return null;
  })();
  /* /partner 로 왔는데 링크 파라미터가 빠진 경우도 시공자용 화면으로 보고 안내한다. */
  var PARTNER_TRADE = (function(){
    try {
      if (PARTNER && PARTNER.trade) return String(PARTNER.trade).trim().slice(0, 40);
      var q = new URLSearchParams(location.search);
      return String(q.get('trade') || '').trim().slice(0, 40);
    } catch(e){ return ''; }
  })();
  var PARTNER_PATH = location.pathname.replace(/\/+$/, '') === '/partner';
  var PARTNER_MODE = !!PARTNER || PARTNER_PATH;
  var PARTNER_ONLY_AS = !!(PARTNER && PARTNER.onlyAs);
  /*
   * 고객 전용 링크 — ?c=<clientKey>. 그 현장 하나만 열린다.
   * 목록·새 현장·관리자 UI 없이 바로 그 집 화면이다.
   */
  var CLIENT_KEY = (function(){
    if (PARTNER_MODE) return '';
    try {
      var q = new URLSearchParams(location.search);
      var c = q.get('c');
      if (c && /^[a-z0-9]{16,64}$/.test(c.trim().toLowerCase())) return c.trim().toLowerCase();
    } catch(e){}
    return '';
  })();
  var CLIENT_MODE = !!CLIENT_KEY;
  /*
   * 저장된 관리자 토큰은 관리자 화면에서만 쓴다.
   * 같은 폰에서 /admin 으로 로그인한 뒤 고객용 주소(/)를 열어도 고객 화면으로 열려야 한다.
   * 관리자로 열리는 경우: /admin(·/admin.html) 경로, ?login=1, ?edit=1, window.HHAUZ_ADMIN.
   */
  var ADMIN_ENTRY = (function(){
    if (PARTNER_MODE) return false;
    var path = '';
    try { path = location.pathname.replace(/\/+$/, ''); } catch(e){}
    if (path === '/admin' || path === '/admin.html') return true;
    if (window.HHAUZ_ADMIN === true) return true;
    if (readAdminMode()) return true;
    try {
      var q = new URLSearchParams(location.search);
      if (q.get('login') === '1' || q.get('edit') === '1') return true;
    } catch(e){}
    return false;
  })();
  var INSTALL_DISMISS_KEY = 'hhauz:install-hint-off';
  var EXT_TRIED_KEY = 'hhauz:ext-tried';
  var deferredPrompt = null;

  function uaText(){ return navigator.userAgent || ''; }
  function isIOS(){
    return /iPad|iPhone|iPod/.test(uaText()) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  }
  function isAndroid(){ return /Android/i.test(uaText()); }
  function isSamsung(){ return /SamsungBrowser/i.test(uaText()); }
  function isInApp(){
    return /KAKAOTALK|NAVER\(inapp|DaumApps|Instagram|FBAN|FBAV|Line\/|KakaoStory/i.test(uaText());
  }
  function isInstalled(){
    try {
      if (window.matchMedia){
        if (window.matchMedia('(display-mode: standalone)').matches) return true;
        if (window.matchMedia('(display-mode: minimal-ui)').matches) return true;
        if (window.matchMedia('(display-mode: fullscreen)').matches) return true;
      }
    } catch(e){}
    return navigator.standalone === true;
  }

  function installMode(){
    return isIOS() ? 'ios' : (isAndroid() ? (isSamsung() ? 'samsung' : 'android') : 'desktop');
  }

  function intentUrl(){
    var rest = location.search + location.hash;
    return 'intent://' + BRAND.host + '/' + rest + '#Intent;scheme=https;package=com.android.chrome;end';
  }

  function extTried(){
    try { return sessionStorage.getItem(EXT_TRIED_KEY) === '1'; } catch(e){ return false; }
  }
  function markExtTried(){
    try { sessionStorage.setItem(EXT_TRIED_KEY, '1'); } catch(e){}
  }

  function openExternalBrowser(){
    if (isAndroid()){
      try { location.href = intentUrl(); }
      catch(e){ toast('링크를 복사해 크롬에 붙여넣어 주세요'); }
    } else {
      openInstallHelp('external');
    }
  }

  function installBannerOff(){
    try { localStorage.setItem(INSTALL_DISMISS_KEY, String(Date.now())); } catch(e){}
    renderNotice();
  }
  function installBannerHidden(){
    try {
      var t = Number(localStorage.getItem(INSTALL_DISMISS_KEY) || 0);
      return t > 0 && (Date.now() - t) < 1000 * 60 * 60 * 24 * 14;
    } catch(e){ return false; }
  }

  function renderNotice(){
    var el = document.getElementById('notice');
    if (!el) return;
    if (isInstalled()){ el.innerHTML = ''; return; }

    var html = '';

    if (isInApp()){
      if (inAppOff()){ el.innerHTML = ''; return; }
      var sub = isAndroid()
        ? '카톡 창에서는 설치가 안 돼요. 아래 버튼으로 크롬에서 열어 주세요.'
        : (isIOS()
            ? '오른쪽 위 <em>⋯</em> 또는 공유 버튼을 눌러 <em>Safari로 열기</em>를 선택해 주세요.'
            : '메뉴에서 <em>브라우저로 열기</em>를 선택해 주세요.');
      html += '<div class="ncard accent">'
        + '<div class="ntext"><b>크롬·사파리로 열어야 앱처럼 설치돼요</b><span>' + sub + '</span></div>'
        + '<div class="nact"><button type="button" class="btn primary sm" data-act="open-external">' + (isAndroid() ? '크롬으로 열기' : '여는 방법') + '</button>'
        + '<button type="button" class="nclose" data-act="dismiss-inapp" aria-label="안내 닫기">×</button></div>'
        + '</div>';
      el.innerHTML = html;
      return;
    }

    if (deferredPrompt && !installBannerHidden()){
      html += '<div class="ncard">'
        + '<div class="ntext"><b>앱으로 설치하기</b><span>한 번만 누르면 홈 화면에 바로 추가돼요.</span></div>'
        + '<div class="nact"><button type="button" class="btn primary sm" data-act="install">설치</button>'
        + '<button type="button" class="nclose" data-act="dismiss-install" aria-label="배너 닫기">×</button></div>'
        + '</div>';
    } else if (!installBannerHidden()){
      html += '<div class="notice-line"><button type="button" class="installpill" data-act="install-help">홈 화면에 앱으로 추가</button></div>';
    }

    el.innerHTML = html;
  }

  function inAppOff(){
    try { return sessionStorage.getItem('hhauz:inapp-off') === '1'; } catch(e){ return false; }
  }
  function dismissInApp(){
    try { sessionStorage.setItem('hhauz:inapp-off', '1'); } catch(e){}
    renderNotice();
  }

  async function copyLink(){
    var ok = await copyText(APP_URL + '/');
    toast(ok ? '링크를 복사했어요' : '복사가 안 되면 주소를 길게 눌러 복사해 주세요');
  }
  async function copyShareText(){
    var box = document.getElementById('sharePreview');
    var text = box ? box.textContent : '';
    if (!text){
      var site = currentSite();
      text = site ? shareText(site) : APP_URL + '/';
    }
    var ok = await copyText(text);
    toast(ok ? '안내 문구를 복사했어요' : '문구를 길게 눌러 직접 복사해 주세요');
  }

  async function doInstall(){
    if (!deferredPrompt){
      openInstallHelp(installMode());
      return;
    }
    var ev = deferredPrompt;
    try {
      ev.prompt();
      var choice = await ev.userChoice;
      deferredPrompt = null;
      if (choice && choice.outcome === 'accepted'){
        try { localStorage.setItem(INSTALL_DISMISS_KEY, String(Date.now())); } catch(e){}
        renderNotice();
        toast('앱으로 설치했어요. 홈 화면에서 바로 열 수 있어요');
      } else {
        renderNotice();
        toast('나중에 다시 설치할 수 있어요');
      }
    } catch(e){
      deferredPrompt = null;
      openInstallHelp(installMode());
    }
  }

  var INSTALL_STEPS = {
    ios: {
      desc: '사파리에서만 홈 화면에 추가할 수 있어요. 두 단계면 끝나요.',
      steps: [
        ['공유 버튼 누르기', '사파리 화면 아래(기종에 따라 위쪽)의 <em>공유</em> 버튼(공유 아이콘)을 누릅니다.'],
        ['\'홈 화면에 추가\' 선택', '목록을 조금 내리면 <em>홈 화면에 추가</em>가 있어요. 누른 뒤 <em>추가</em>를 선택합니다.']
      ],
      hint: '카톡·인스타 안에서 열렸다면 먼저 <b>Safari로 열기</b>를 해 주세요.'
    },
    external: {
      desc: '지금 화면은 앱 안의 브라우저예요. 사파리로 옮기기만 하면 됩니다.',
      steps: [
        ['오른쪽 위 ⋯ / 공유 버튼', '화면 오른쪽 위의 <em>⋯</em>이나 공유 버튼을 누릅니다.'],
        ['Safari로 열기 선택', '목록에서 <em>Safari로 열기</em>(또는 <em>다른 브라우저로 열기</em>)를 누릅니다.'],
        ['사파리에서 홈 화면에 추가', '사파리의 <em>공유</em> 버튼 → <em>홈 화면에 추가</em>를 선택합니다.']
      ],
      hint: '버튼이 보이지 않으면 <b>링크 복사</b>로 주소를 복사해 사파리 주소창에 붙여넣어 주세요.'
    },
    samsung: {
      desc: '삼성 인터넷에서는 메뉴에서 바로 추가할 수 있어요.',
      steps: [
        ['하단 메뉴(≡) 누르기', '삼성 인터넷 오른쪽 아래의 <em>메뉴</em> 버튼을 누릅니다.'],
        ['\'현재 페이지 추가\' → \'홈 화면\'', '목록에서 <em>현재 페이지 추가</em>를 눌러 <em>홈 화면</em>을 선택합니다.']
      ],
      hint: '크롬에서 열면 <b>앱 설치</b>로 더 깔끔하게 설치할 수 있어요.'
    },
    desktop: {
      desc: 'PC 크롬에서는 주소창의 설치 아이콘으로 바로 앱처럼 설치할 수 있어요.',
      steps: [
        ['주소창 오른쪽 설치 아이콘', '크롬 주소창 오른쪽의 <em>설치</em> 아이콘(모니터에 화살표가 있는 모양)을 누릅니다.'],
        ['설치 선택', '뜨는 창에서 <em>설치</em>를 누르면 별도 창의 앱으로 열립니다.']
      ],
      hint: '아이콘이 없다면 주소창 옆 <b>⋮ → 저장 및 공유 → 바로가기 만들기</b>로도 만들 수 있어요.'
    },
    android: {
      desc: '크롬 오른쪽 위 메뉴에서 한 번만 누르면 설치돼요.',
      steps: [
        ['오른쪽 위 ⋮ 메뉴', '크롬 오른쪽 위의 <em>⋮</em> 버튼을 누릅니다.'],
        ['\'앱 설치\' 또는 \'홈 화면에 추가\'', '목록에서 <em>앱 설치</em>(또는 <em>홈 화면에 추가</em>)를 선택하고 <em>설치</em>를 누릅니다.']
      ],
      hint: '메뉴에 항목이 없다면 크롬을 최신 버전으로 업데이트해 주세요.'
    }
  };

  function openInstallHelp(mode){
    var conf = INSTALL_STEPS[mode] || INSTALL_STEPS.android;
    var desc = document.getElementById('installDesc');
    var steps = document.getElementById('installSteps');
    var hint = document.getElementById('installHint');
    if (desc) desc.textContent = conf.desc;
    if (steps){
      steps.innerHTML = conf.steps.map(function(s, i){
        return '<div class="step"><span class="num">' + (i + 1) + '</span>'
          + '<span class="stxt"><b>' + s[0] + '</b>' + s[1] + '</span></div>';
      }).join('');
    }
    if (hint) hint.innerHTML = conf.hint;
    var overlay = document.getElementById('installOverlay');
    if (overlay){ overlay.hidden = false; document.body.classList.add('modal-open'); }
  }

  function closeInstallHelp(){
    var overlay = document.getElementById('installOverlay');
    if (!overlay || overlay.hidden) return;
    overlay.hidden = true;
    if (isModalClosed()) document.body.classList.remove('modal-open');
  }

  /* --- 클립보드 --- */
  function fallbackCopy(text){
    try {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.top = '-1000px';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try { ta.setSelectionRange(0, ta.value.length); } catch(e){}
      var ok = document.execCommand('copy');
      ta.parentNode.removeChild(ta);
      return !!ok;
    } catch(e){ return false; }
  }
  function copyText(text){
    return new Promise(function(resolve){
      if (navigator.clipboard && navigator.clipboard.writeText){
        navigator.clipboard.writeText(text).then(function(){ resolve(true); }, function(){ resolve(fallbackCopy(text)); });
      } else {
        resolve(fallbackCopy(text));
      }
    });
  }

  /* --- 현장별 동·호수 기억 (공유 문구용) --- */
  function sitePins(){
    try { return JSON.parse(localStorage.getItem(SITE_PINS_KEY) || '{}') || {}; } catch(e){ return {}; }
  }
  function rememberSitePin(id, pin){
    if (!id) return;
    try {
      var map = sitePins();
      if (pin) map[id] = pin;
      else delete map[id];
      localStorage.setItem(SITE_PINS_KEY, JSON.stringify(map));
    } catch(e){}
  }

  function clientLinkOf(site){
    return (site && site.clientKey) ? (APP_URL + '/?c=' + encodeURIComponent(site.clientKey)) : '';
  }

  function shareText(site){
    var pin = site.viewPin || sitePins()[site.id] || '';
    var link = clientLinkOf(site) || (APP_URL + '/');
    var lines = [
      '[' + BRAND.app + ']',
      '아래 링크를 눌러 우리 집 공사 일정과 마감사진을 확인하세요.',
      '',
      link,
      '아파트명: ' + site.name
    ];
    if (pin) lines.push('동·호수: ' + pin);
    else if (site.hasViewPin) lines.push('동·호수: 안내받으신 동·호수를 입력해 주세요');
    return lines.join('\n');
  }

  function openShareSheet(text, title){
    var box = document.getElementById('sharePreview');
    if (box) box.textContent = text;
    var head = document.getElementById('shareTitle');
    if (head) head.textContent = title || '고객에게 보낼 안내';
    var overlay = document.getElementById('shareOverlay');
    if (overlay){ overlay.hidden = false; document.body.classList.add('modal-open'); }
  }
  function closeShareSheet(){
    var overlay = document.getElementById('shareOverlay');
    if (!overlay || overlay.hidden) return;
    overlay.hidden = true;
    if (isModalClosed()) document.body.classList.remove('modal-open');
  }

  async function shareSite(){
    var site = currentSite();
    if (!site){ toast('공유할 현장을 먼저 선택해 주세요'); return; }
    /* 이 현장만 여는 고객 전용 링크 키가 없으면 지금 발급받아 문구에 넣는다. */
    if (state.canEdit && !site.clientKey){
      try {
        var linkBody = await apiPost(withToken({ action: 'client-link', siteId: site.id }));
        if (linkBody && linkBody.clientKey) site.clientKey = linkBody.clientKey;
      } catch(err){}
    }
    var text = shareText(site);
    var title = BRAND.app + ' · ' + site.name;

    if (navigator.share){
      try {
        await navigator.share({ title: title, text: text });
        return;
      } catch(err){
        if (err && err.name === 'AbortError') return;
      }
    }

    var ok = await copyText(text);
    if (ok){
      toast('복사했어요 · 카톡에 붙여넣어 보내세요', { label: '미리보기', fn: function(){ openShareSheet(text); } });
    } else {
      openShareSheet(text);
    }
  }

  /* --- 설치 이벤트 수신 (가능한 한 빨리) --- */
  window.addEventListener('beforeinstallprompt', function(e){
    if (e && e.preventDefault) e.preventDefault();
    deferredPrompt = e;
    renderNotice();
  });
  window.addEventListener('appinstalled', function(){
    deferredPrompt = null;
    try { localStorage.setItem(INSTALL_DISMISS_KEY, String(Date.now())); } catch(e){}
    renderNotice();
    toast('앱으로 설치됐어요 · 홈 화면에서 바로 열 수 있어요');
  });

  /* ================= Web Push 알림 (v36) =================
     관리자(/admin·?edit=1)·고객(/?c=·/ 보기 전용)·시공자(/partner) 세 화면이 같은 버튼 하나를 쓴다.
     구독은 /api/push 가 역할·현장을 확인해 Redis 에 저장하고, 서버에서 실제 저장이 일어날 때만
     알림이 온다. 알림을 누르면 sw.js 가 열려 있는 창을 앞으로 가져온다. */
  var PUSH_KEY_MEMO = null;
  var pushUI = { state: 'off', busy: false, ready: false };
  var PUSH_IOS_HINT = '아이폰은 하단 공유 버튼 → \'홈 화면에 추가\'로 설치한 뒤 열어야 푸시 알림을 받을 수 있어요';
  var PUSH_DENIED_HINT = '브라우저 설정에서 이 사이트의 알림 허용을 켜 주세요';

  function pushRole(){
    if (PARTNER_MODE) return PARTNER ? 'partner' : '';
    if (CLIENT_MODE) return 'client';
    /* v39.76 — 관리자는 경로(/admin)가 아니라 편집 권한으로 판단한다.
       앱(APK)·저장된 홈 주소(/)에서 관리자로 로그인한 경우 ADMIN_ENTRY 가 아니어도
       관리자 토큰으로 구독하므로 서버가 403(이 화면에서 켤 수 있는 알림이 아닙니다)으로 막지 않는다. */
    if (state.canEdit && state.token) return 'admin';
    if (ADMIN_ENTRY) return state.canEdit ? 'admin' : '';
    return 'client';
  }
  function pushSupported(){
    return typeof navigator !== 'undefined' && 'serviceWorker' in navigator
      && 'PushManager' in window && 'Notification' in window;
  }
  function pushNeedsInstall(){ return isIOS() && !isInstalled(); }

  function urlB64ToBytes(base64){
    var pad = new Array((4 - (String(base64).length % 4)) % 4 + 1).join('=');
    var b64 = (String(base64) + pad).replace(/-/g, '+').replace(/_/g, '/');
    var raw = atob(b64);
    var out = new Uint8Array(raw.length);
    for (var i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
    return out;
  }

  async function getPushRegistration(create){
    if (!pushSupported()) return null;
    var reg = null;
    try { if (navigator.serviceWorker.getRegistration) reg = await navigator.serviceWorker.getRegistration(); } catch(e){ reg = null; }
    if (!reg && create){
      reg = await navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' });
    }
    if (reg && create && !reg.active && navigator.serviceWorker.ready){
      try { reg = await navigator.serviceWorker.ready; } catch(e){}
    }
    return reg || null;
  }

  async function fetchPushKey(){
    if (PUSH_KEY_MEMO) return PUSH_KEY_MEMO;
    var res;
    try {
      res = await fetch('/api/push?action=vapid-public-key', { headers: { 'Accept': 'application/json' }, cache: 'no-store' });
    } catch(err){ throw apiError('서버에 연결하지 못했어요', 'network'); }
    var body = null;
    try { body = await res.json(); } catch(err){ body = null; }
    if (!res.ok || !body || body.ok !== true || !body.publicKey){
      throw apiError((body && body.error) || '알림 설정을 불러오지 못했어요');
    }
    PUSH_KEY_MEMO = body.publicKey;
    return PUSH_KEY_MEMO;
  }

  /* 지금 이 기기가 구독돼 있는지 화면 상태에 반영한다. */
  async function refreshPushUI(){
    pushUI.ready = true;
    var role = pushRole();
    if (!role){ pushUI.state = 'off'; renderTools(); return; }
    if (!pushSupported()){ pushUI.state = 'unsupported'; renderTools(); return; }
    try {
      var reg = await getPushRegistration(false);
      var sub = (reg && reg.pushManager) ? await reg.pushManager.getSubscription() : null;
      pushUI.state = sub ? 'on' : (Notification.permission === 'denied' ? 'blocked' : 'off');
    } catch(e){ pushUI.state = 'off'; }
    renderTools();
  }

  async function enablePush(){
    if (pushUI.busy) return;
    var role = pushRole();
    if (!role) return;
    if (!pushSupported()){
      if (isIOS()){ toast(PUSH_IOS_HINT, null, 8000); openInstallHelp('ios'); }
      else toast('이 브라우저는 알림을 지원하지 않아요 · 크롬·사파리 최신 버전으로 열어 주세요', null, 6500);
      return;
    }
    if (pushNeedsInstall()){ toast(PUSH_IOS_HINT, null, 8000); openInstallHelp('ios'); return; }
    pushUI.busy = true; renderTools();
    try {
      var perm = Notification.permission;
      if (perm === 'default'){
        try { perm = await Notification.requestPermission(); } catch(e){ perm = Notification.permission; }
      }
      if (perm !== 'granted'){
        pushUI.busy = false; pushUI.state = 'blocked'; renderTools();
        toast(PUSH_DENIED_HINT, null, 7000);
        return;
      }
      var reg = await getPushRegistration(true);
      if (!reg || !reg.pushManager) throw apiError('알림을 준비하지 못했어요. 앱을 다시 열어 주세요.');
      var key = await fetchPushKey();
      var sub = await reg.pushManager.getSubscription();
      if (!sub){
        sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlB64ToBytes(key) });
      }
      await apiPost({
        action: 'subscribe',
        role: role,
        siteId: role === 'admin' ? null : state.currentId,
        clientKey: CLIENT_KEY || '',
        subscription: sub.toJSON()
      }, '/api/push');
      pushUI.busy = false; pushUI.state = 'on'; renderTools();
      toast(role === 'admin' ? '알람을 켰어요 · 새 소식이 오면 이 폰으로 알려 드려요' : '진행 알람을 켰어요 · 공정 소식이 오면 알려 드려요');
    } catch(err){
      pushUI.busy = false; pushUI.state = 'off'; renderTools();
      toast(err.message || '알림을 켜지 못했어요', null, 5200);
    }
  }

  async function disablePush(){
    if (pushUI.busy) return;
    pushUI.busy = true; renderTools();
    try {
      var role = pushRole();
      var reg = await getPushRegistration(false);
      var sub = (reg && reg.pushManager) ? await reg.pushManager.getSubscription() : null;
      if (sub){
        try {
          await apiPost({
            action: 'unsubscribe', endpoint: sub.endpoint, role: role,
            siteId: role === 'admin' ? null : state.currentId, clientKey: CLIENT_KEY || ''
          }, '/api/push');
        } catch(e){}
        try { await sub.unsubscribe(); } catch(e){}
      }
      pushUI.busy = false; pushUI.state = 'off'; window.__pushAnim = 'off'; renderTools();
      toast('알람을 껐어요');
    } catch(err){
      pushUI.busy = false; renderTools();
      toast(err.message || '알림을 끄지 못했어요', null, 4800);
    }
  }

  async function sendPushTest(){
    if (pushUI.busy) return;
    pushUI.busy = true; renderTools();
    try {
      var res = await apiPost({ action: 'test' }, '/api/push');
      pushUI.busy = false; renderTools();
      if (res && res.sent > 0) toast('테스트 알림 ' + res.sent + '건 보냈어요' + (res.failed ? ' · 실패 ' + res.failed + '건' : ''), null, 4200);
      else toast('이 폰의 구독을 찾지 못했어요 · 알림을 껐다가 다시 켜 주세요', null, 5200);
    } catch(err){
      pushUI.busy = false; renderTools();
      toast(err.message || '테스트 알림을 보내지 못했어요', null, 4800);
    }
  }

  function onPushToggle(){
    if (pushUI.busy) return;
    if (pushUI.state === 'on') disablePush();
    else enablePush();
  }

  function pushPillHTML(){
    var role = pushRole();
    if (!role) return '';
    /* v38.9 — 관리자 화면의 알림 토글은 하단 바 `푸시알람`이 맡는다(헤더 중복 제거). */
    if (role === 'admin') return '';
    /* 현장을 아직 열지 않은 고객 첫 화면에서는 알림 버튼을 두지 않는다 — 현장을 열면 그때 나온다. */
    if (role !== 'admin' && !state.currentId) return '';
    var on = pushUI.state === 'on';
    var label = role === 'admin'
      ? (on ? '알람 켜짐' : '알람 꺼짐')
      : (on ? '알림 받는 중' : '알림 켜기');
    var html = '<button type="button" class="pill pushpill' + (on ? ' on' : '') + '" data-act="push-toggle"'
      + ' aria-pressed="' + (on ? 'true' : 'false') + '"'
      + (pushUI.busy ? ' disabled' : '')
      + ' title="' + (on ? '이 기기의 알림 끄기' : '이 기기로 진행 알림 받기') + '">' + label + '</button>';
    /* v37.5 — 관리자 화면의 '테스트 알림' 버튼은 뺐다(알림 켜기/켜짐 토글만 남긴다).
       서버의 `{action:'test'}` 는 그대로 있으니 필요하면 API 로 보낼 수 있다. */
    return html;
  }
