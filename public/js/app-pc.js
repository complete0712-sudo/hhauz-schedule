/* 오하우 — v40.44 PC 버전 전면 개편 (좌측 사이드바 · 공통 헤더 · PC 대시보드 · PC 목록 화면)
   넓은 화면(@media min-width:900px)에서만 보인다. 폰 화면(390×844)·동작·저장 구조는 그대로 둔다.
   · 좌측 다크 네이비 사이드바: 대시보드 / 현장관리 / 고객관리 / 마감재 리스트 / 계약·정산 / 발송·공유 / 사내관리 / 통계·리포트
   · 상단 공통 헤더: 현재 메뉴명 + 통합 검색(현장·고객·자재) + 알림 + 도움말 + 전체화면
   · PC 대시보드: 오늘의 업무 지표 · 진행중인 현장 · 주간 일정 · 바로가기 · 공지/알림/이번달 손익
   · PC 전용 목록 화면: 현장목록 · 고객관리 · 발송·공유
   기존 data-act 동작(tab·subtab·edit-site·home-agenda …)을 그대로 불러 쓴다. */
'use strict';

/* ================= 아이콘 (1.6px 단색 라인) ================= */
var PC_ICO = {
  dash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7.5" height="7.5" rx="1.6"/><rect x="13.5" y="3" width="7.5" height="7.5" rx="1.6"/><rect x="3" y="13.5" width="7.5" height="7.5" rx="1.6"/><rect x="13.5" y="13.5" width="7.5" height="7.5" rx="1.6"/></svg>',
  site: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3 21h18"/><path d="M5 21V6.2L12 3l7 3.2V21"/><path d="M9.5 9.5h1M13.5 9.5h1M9.5 13h1M13.5 13h1"/><path d="M10 21v-3.4h4V21"/></svg>',
  user: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="3.7"/><path d="M4.8 20.4a7.4 7.4 0 0 1 14.4 0"/></svg>',
  layers: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="m12 3 9 5-9 5-9-5 9-5z"/><path d="m3 13 9 5 9-5"/><path d="m3 17 9 5 9-5"/></svg>',
  contract: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7z"/><path d="M14 2v6h6"/><path d="M16 13H8M16 17H8M10 9H8"/></svg>',
  send: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M14.54 21.69a.5.5 0 0 0 .94-.03l6.5-19a.5.5 0 0 0-.64-.63l-19 6.5a.5.5 0 0 0-.02.93l7.93 3.18a2 2 0 0 1 1.11 1.11z"/><path d="M21.85 2.15 10.91 13.09"/></svg>',
  users: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>',
  chart: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3v18h18"/><path d="M8 17V9M13 17V5M18 17v-3"/></svg>',
  bell: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M10.27 21a2 2 0 0 0 3.46 0"/><path d="M3.26 15.33A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.67C19.41 13.96 18 12.5 18 8A6 6 0 0 0 6 8c0 4.5-1.41 5.96-2.74 7.33"/></svg>',
  gear: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>',
  search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.2-3.2"/></svg>',
  help: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M9.6 9.2a2.5 2.5 0 1 1 3.8 2.2c-.9.5-1.4 1-1.4 2"/><path d="M12 17h.01"/></svg>',
  expand: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9V4h5M20 15v5h-5M20 9V4h-5M4 15v5h5"/></svg>',
  caret: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m7 10 5 5 5-5"/></svg>',
  chevR: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m9.5 5.5 7 6.5-7 6.5"/></svg>',
  cal: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4.5" width="18" height="16.5" rx="2.2"/><path d="M16 2.5v4M8 2.5v4M3 10h18"/></svg>',
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="m8.4 12.3 2.5 2.5 4.9-5"/></svg>',
  alert: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M10.3 3.9 1.9 18a2 2 0 0 0 1.7 3h16.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/></svg>',
  grid: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7.5" height="7.5" rx="1.4"/><rect x="13.5" y="3" width="7.5" height="7.5" rx="1.4"/><rect x="3" y="13.5" width="7.5" height="7.5" rx="1.4"/><rect x="13.5" y="13.5" width="7.5" height="7.5" rx="1.4"/></svg>',
  rows: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6h16M4 12h16M4 18h16"/></svg>',
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14M5 12h14"/></svg>',
  dots: '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="19" cy="12" r="1.7"/></svg>',
  edit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>',
  /* v40.69 — 이미지 렌더링(반짝임) */
  spark: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/><path d="M18 15.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z"/></svg>'
};

/* ================= 공통 ================= */
function pcIsPC(){
  try {
    if (PARTNER_MODE || CLIENT_MODE) return false;
    if (!state.canEdit) return false;
    if (document.documentElement.getAttribute('data-view') === 'mobile') return false;
    return window.matchMedia ? window.matchMedia('(min-width:900px)').matches : window.innerWidth >= 900;
  } catch(e){ return false; }
}
function pcMoney(n){
  n = Math.round(Number(n) || 0);
  return n === 0 ? '0' : String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}
function pcWeekdayKo(i){ return ['일', '월', '화', '수', '목', '금', '토'][i]; }
function pcTodayLabel(){
  var d = toDate(todayStr());
  return d ? (d.getMonth() + 1) + '월 ' + d.getDate() + '일 (' + pcWeekdayKo(d.getDay()) + ')' : '';
}
function pcSiteStatus(s, c){
  if (!c || !c.total) return { key: 'plan', label: '예정' };
  if (c.done >= c.total) return { key: 'done', label: '완료' };
  if (c.late > 0) return { key: 'late', label: '지연' };
  if (todayStr() < String(s.start || '').slice(0, 10)) return { key: 'plan', label: '예정' };
  return { key: 'doing', label: '진행중' };
}
function pcSitePeriod(s, tasks){
  var a = String(s.start || '').slice(0, 10), b = String(s.end || '').slice(0, 10);
  if (!a || !b){
    var lo = '', hi = '';
    (tasks || []).forEach(function(t){
      var st = String(t.start || '').slice(0, 10), en = String(t.end || '').slice(0, 10) || st;
      if (st && (!lo || st < lo)) lo = st;
      if (en && (!hi || en > hi)) hi = en;
    });
    a = a || lo; b = b || hi;
  }
  if (!a && !b) return '—';
  return fmtShort(a) + ' ~ ' + fmtShort(b);
}
function pcSiteClient(s){ return String(s.clientName || '').trim(); }
function pcOpenSite(id){
  if (!id) return;
  selectSite(id);
  state.tab = 'schedule';
  state.subTab = 'tasks';
  render();
  window.scrollTo({ top: 0 });
}

/* ================= 좌측 사이드바 ================= */
var PC_NAV = [
  { key: 'home', label: '대시보드', icon: 'dash', act: 'pc-tab', tab: 'home' },
  { key: 'sites', label: '현장관리', icon: 'site', children: [
    { label: '현장목록', act: 'pc-tab', tab: 'sites' },
    { label: '공정표', act: 'subtab', sub: 'tasks', pick: 1 },
    { label: '현장일정', act: 'home-agenda', scope: 'site', pick: 1 },
    { label: '현장별정보', act: 'edit-site', pick: 1 }
  ] },
  { key: 'clients', label: '고객관리', icon: 'user', act: 'pc-tab', tab: 'clients' },
  { key: 'finish', label: '마감재 리스트', icon: 'layers', act: 'tab', tab: 'finish', pick: 1 },
  { key: 'samdo', label: '이미지 렌더링', icon: 'spark', children: [
    { label: '렌더링 시작', act: 'tab', tab: 'samdo', sdact: 'sub', sdsub: 'start' },
    { label: '진행 현황', sdact: 'sub', sdsub: 'progress' },
    { label: '생성 이미지 보관함', sdact: 'sub', sdsub: 'gallery' },
    { label: '현장별 이력', sdact: 'sub', sdsub: 'history' },
    { label: '엔진 설정', sdact: 'sub', sdsub: 'settings' }
  ] },
  { key: 'deal', label: '계약 · 정산', icon: 'contract', children: [
    { label: '계약관리', act: 'subtab', sub: 'contract', pick: 1 },
    { label: '견적서', act: 'tab', tab: 'estimate' },
    { label: '손익관리', act: 'tab', tab: 'finance', pick: 1 },
    { label: '거래처 관리 · 현황', act: 'tab', tab: 'contacts' }
  ] },
  { key: 'send', label: '발송 · 공유', icon: 'send', act: 'pc-tab', tab: 'send' },
  { key: 'team', label: '사내관리', icon: 'users', children: [
    { label: '팀 캘린더', act: 'tab', tab: 'team' },
    { label: '연차신청서', act: 'team-req-open', req: 'leave' },
    { label: '병가 · 경조사', act: 'team-req-open', req: 'sick' },
    { label: '직원등록', act: 'team-members-open' }
  ] },
  { key: 'stats', label: '통계 · 리포트', icon: 'chart', children: [
    { label: '사업 전체 손익', act: 'tab', tab: 'company' },
    { label: '손익정산', act: 'tab', tab: 'finance' },
    { label: '전체일정', act: 'tab', tab: 'agenda' }
  ] }
];

function pcNavOpenMap(){
  try {
    var raw = localStorage.getItem('hhauz:pc-nav-open');
    var o = raw ? JSON.parse(raw) : null;
    return (o && typeof o === 'object') ? o : {};
  } catch(e){ return {}; }
}
function pcNavOpenSet(key, on){
  var o = pcNavOpenMap();
  o[key] = !!on;
  try { localStorage.setItem('hhauz:pc-nav-open', JSON.stringify(o)); } catch(e){}
}
function pcActiveNav(){
  var t = state.tab;
  if (t === 'home') return { key: 'home', child: '' };
  if (t === 'sites') return { key: 'sites', child: '현장목록' };
  if (t === 'clients') return { key: 'clients', child: '' };
  if (t === 'send') return { key: 'send', child: '' };
  if (t === 'finish') return { key: 'finish', child: '' };
  if (t === 'contacts') return { key: 'deal', child: '거래처 관리 · 현황' };
  if (t === 'unpaid') return { key: 'deal', child: '거래처 관리 · 현황' };
  if (t === 'estimate') return { key: 'deal', child: '견적서' };
  if (t === 'finance') return { key: 'deal', child: '손익관리' };
  if (t === 'company') return { key: 'stats', child: '사업 전체 손익' };
  if (t === 'team') return { key: 'team', child: '팀 캘린더' };
  if (t === 'agenda') return { key: 'stats', child: '전체일정' };
  if (t === 'proposal') return { key: 'clients', child: '' };
  if (t === 'materials') return { key: 'finish', child: '' };
  if (t === 'samdo') return { key: 'samdo', child: '' };
  if (t === 'schedule'){
    var sub = normSubTab(state.subTab);
    if (sub === 'contract') return { key: 'deal', child: '계약관리' };
    if (sub === 'as') return { key: 'sites', child: '' };
    return { key: 'sites', child: '공정표' };
  }
  return { key: '', child: '' };
}
function pcNavItemAttrs(n){
  var a = '';
  if (n.sdact) {
    a += ' data-sdact="' + n.sdact + '"' + (n.sdsub ? ' data-sub="' + esc(n.sdsub) + '"' : '');
  } else {
    a += ' data-act="' + n.act + '"';
    if (n.tab) a += ' data-tab="' + esc(n.tab) + '"';
    if (n.sub) a += ' data-sub="' + esc(n.sub) + '"';
    if (n.scope) a += ' data-scope="' + esc(n.scope) + '"';
  }
  if (n.req) a += ' data-req="' + esc(n.req) + '"';
  if (n.pick) a += ' data-pick-site="1"';
  return a;
}
function pcNavHTML(){
  var now = pcActiveNav();
  var open = pcNavOpenMap();
  var badges = { as: 0, check: 0 };
  try {
    if (state.loaded && typeof homeStatusData === 'function'){
      var st = homeStatusData();
      badges.as = st.asOpen || 0;
      badges.check = st.checks || 0;
    }
  } catch(e){}
  var items = PC_NAV.map(function(n){
    var on = now.key === n.key;
    var isOpen = (n.children ? (open[n.key] === true || (on && open[n.key] !== false)) : false);
    var row = '<button type="button" class="pcn-item' + (on && !n.children ? ' on' : '') + ' pcn-' + n.key + '"'
      + (n.children ? ' data-act="pc-nav-group" data-key="' + n.key + '" aria-expanded="' + (isOpen ? 'true' : 'false') + '"'
                     : pcNavItemAttrs(n))
      + '>' + '<i class="pcn-ic" aria-hidden="true">' + (PC_ICO[n.icon] || '') + '</i>'
      + '<span class="pcn-lb">' + esc(n.label) + '</span>'
      + (n.key === 'sites' && badges.check > 0 ? '<em class="pcn-bd">' + badges.check + '</em>' : '')
      + (n.children ? '<i class="pcn-car' + (isOpen ? ' on' : '') + '" aria-hidden="true">' + PC_ICO.caret + '</i>' : '')
      + '</button>';
    if (!n.children) return row;
    var kids = '<div class="pcn-kids' + (isOpen ? ' on' : '') + '">' + n.children.map(function(k){
      var kOn = on && now.child === k.label;
      return '<button type="button" class="pcn-kid' + (kOn ? ' on' : '') + '"' + pcNavItemAttrs(k) + '>'
        + '<i class="pcn-dot" aria-hidden="true"></i><span>' + esc(k.label) + '</span>'
        + (k.label === '계약관리' && badges.check > 0 ? '<em class="pcn-bd">' + badges.check + '</em>' : '')
        + '</button>';
    }).join('') + '</div>';
    return row + kids;
  }).join('');

  var name = '';
  try { name = String(((state.sites || [])[0] || {}).managerName || '').trim(); } catch(e){}
  var role = '관리자';
  return '<div class="pcn-brand">'
      + '<div class="pcn-logo"><b data-brand="mark">O:HAU</b><span data-brand="name">' + BRAND.name + '</span></div>'
      + '<p>인테리어 프로젝트 관리</p>'
    + '</div>'
    + '<nav class="pcn-menu" aria-label="주 메뉴">' + items + '</nav>'
    + '<div class="pcn-foot">'
      + '<button type="button" class="pcn-item pcn-bell" data-act="pc-push">' + '<i class="pcn-ic">' + PC_ICO.bell + '</i>'
      +   '<span class="pcn-lb">알림</span>' + (badges.check + badges.as > 0 ? '<em class="pcn-bd hot">' + (badges.check + badges.as) + '</em>' : '') + '</button>'
      + '<button type="button" class="pcn-item" data-act="pc-settings">' + '<i class="pcn-ic">' + PC_ICO.gear + '</i><span class="pcn-lb">설정</span></button>'
      + '<div class="pcn-who"><i class="pcn-ava" aria-hidden="true">' + PC_ICO.user + '</i>'
      +   '<span><b>' + esc(name || '대표') + ' 님</b><em>' + esc(role) + '</em></span></div>'
    + '</div>';
}

/* ================= 상단 공통 헤더 ================= */
function pcTitleOf(){
  var t = state.tab;
  if (t === 'home') return '대시보드';
  if (t === 'sites') return '현장 목록';
  if (t === 'clients') return '고객관리';
  if (t === 'send') return '발송 · 공유';
  if (t === 'finish') return '마감재 리스트';
  if (t === 'proposal') return '고객 제안서';
  if (t === 'contacts') return '거래처 관리 · 현황';
  if (t === 'unpaid') return '미수금';
  if (t === 'estimate') return '견적서';
  if (t === 'finance') return '손익관리';
  if (t === 'company') return '사업 전체 손익';
  if (t === 'agenda') return (state.calSite && state.calSite !== 'all') ? '현장일정' : '전체일정';
  if (t === 'team') return '사내관리';
  if (t === 'materials') return '자재 라이브러리';
  if (t === 'samdo') return '이미지 렌더링';
  if (t === 'schedule'){
    var sub = normSubTab(state.subTab);
    if (sub === 'tasks') return '공정표';
    if (sub === 'as') return 'AS 접수';
    if (sub === 'contract') return '계약서';
    if (sub === 'changes') return '추가견적';
    if (sub === 'payment') return '입금일정';
    return '공정표';
  }
  return BRAND.name;
}
function pcHeadHTML(){
  return '<div class="pch-title"><b id="pcHeadTitle">' + esc(pcTitleOf()) + '</b>'
      + '<span id="pcHeadSub">' + esc(pcHeadSub()) + '</span></div>'
    + '<label class="pch-search" data-act="pc-search-open">'
      + '<i aria-hidden="true">' + PC_ICO.search + '</i>'
      + '<input id="pcQuickQ" type="text" readonly tabindex="-1" placeholder="현장명, 고객명, 자재명 검색" aria-label="통합 검색">'
      + '<kbd>Ctrl K</kbd></label>'
    + '<div class="pch-acts">'
      + '<button type="button" class="pch-btn pch-bell" data-act="pc-push" aria-label="알림"><i>' + PC_ICO.bell + '</i><span class="pch-dot" id="pchDot" hidden></span></button>'
      + '<button type="button" class="pch-btn" data-act="pc-help" aria-label="도움말"><i>' + PC_ICO.help + '</i></button>'
      + '<button type="button" class="pch-btn" data-act="pc-full" aria-label="전체 화면"><i>' + PC_ICO.expand + '</i></button>'
    + '</div>';
}
function pcHeadSub(){
  if (state.tab === 'home') return pcTodayLabel();
  if (state.tab === 'sites' || state.tab === 'clients' || state.tab === 'send') return '현장 ' + ((state.sites || []).length) + '곳';
  var s = currentSite();
  return s ? (s.name || '') : '';
}
function pcSyncHead(){
  var t = document.getElementById('pcHeadTitle');
  if (t) t.textContent = pcTitleOf();
  var sub = document.getElementById('pcHeadSub');
  if (sub) sub.textContent = pcHeadSub();
  var dot = document.getElementById('pchDot');
  if (dot){
    var n = 0;
    try { if (state.loaded && typeof homeStatusData === 'function'){ var st = homeStatusData(); n = (st.checks || 0) + (st.asOpen || 0); } } catch(e){}
    dot.hidden = !(n > 0);
  }
  var bell = document.querySelector('.pcn-bell .pcn-bd');
  if (bell) bell.hidden = false;
}

/* ================= 셸 만들기 ================= */
function pcEnsureShell(){
  if (!state.canEdit || PARTNER_MODE || CLIENT_MODE) return;
  var side = document.querySelector('.sidebar');
  if (side && !side.querySelector('.pcnav')){
    var nav = document.createElement('div');
    nav.className = 'pcnav';
    nav.id = 'pcNav';
    side.insertBefore(nav, side.firstChild);
  }
  var main = document.querySelector('.main');
  if (main && !main.querySelector('.pchead')){
    var head = document.createElement('div');
    head.className = 'pchead';
    head.id = 'pcHead';
    main.insertBefore(head, main.firstChild);
  }
}
function pcSyncShell(){
  if (!state.canEdit || PARTNER_MODE || CLIENT_MODE) return;
  if (!pcIsPC()){ document.body.classList.remove('pc-admin'); return; }
  pcEnsureShell();
  var nav = document.getElementById('pcNav');
  var html = '';
  try { html = pcNavHTML(); } catch(e){ html = ''; }
  if (nav && nav.innerHTML !== html) nav.innerHTML = html;
  var head = document.getElementById('pcHead');
  var hh = pcHeadHTML();
  if (head && head.innerHTML !== hh) head.innerHTML = hh;
  pcSyncHead();
  document.body.classList.toggle('pc-admin', pcIsPC());
}
function pcNavRefresh(){
  var nav = document.getElementById('pcNav');
  if (nav) nav.innerHTML = pcNavHTML();
  pcSyncHead();
}

/* ================= 대시보드 (v40.52 — 시안 #39701 웜 아이보리·브라운) =================
   구성: ① 오늘의 업무 바(브라운 라운드 블록 + 4지표)
        ② 3열 카드 — 전체 현장 진행률(도넛) · 월별 공사 매출(막대+선) · 주요 지표(이번달)
        ③ 2열 — 진행중인 현장 표 · 주간 일정
        ④ 바로가기 한 줄(아이콘 타일 9개 + 메뉴 편집)
   숫자는 모두 실제 데이터(state.sites · 공정 · estimates · 계약 · 지출)에서 계산한다. */
var PC_WEEK_KO = ['일', '월', '화', '수', '목', '금', '토'];
function pcYmOf(d){ return d.getFullYear() + '-' + pad2(d.getMonth() + 1); }
function pcLastMonths(n){
  var base = toDate(todayStr()) || new Date();
  var out = [];
  for (var i = n - 1; i >= 0; i--){
    var d = new Date(base.getFullYear(), base.getMonth() - i, 1);
    out.push({ ym: pcYmOf(d), label: (d.getMonth() + 1) + '월', revenue: 0, spend: 0, profit: 0 });
  }
  return out;
}
/* 현장 매출을 어느 달로 볼지 — 계약일(직접 넣은 값) → 첫 입금 예정일 → 착공일 순. */
function pcSiteDealMonth(s){
  var f = (s && s.finance) || {};
  var cd = String(f.contractDate || '').slice(0, 10);
  if (cd) return cd.slice(0, 7);
  try {
    var rows = payRows(sitePayments(s)) || [];
    var best = '';
    for (var i = 0; i < rows.length; i++){
      var it = (rows[i] && rows[i].item) || {};
      var d = String(it.date || it.dueDate || '').slice(0, 10);
      if (!d || !(Number(it.amount) > 0)) continue;
      if (!best || d < best) best = d;
    }
    if (best) return best.slice(0, 7);
  } catch(e){}
  var st = String((s && s.start) || '').slice(0, 10);
  return st ? st.slice(0, 7) : '';
}
/* 최근 6개월 매출·지출 — 매출은 계약월 기준(현장 1곳 = 한 달), 지출은 지출일 기준. */
function pcMonthSeries(){
  var months = pcLastMonths(6);
  var byYm = {};
  months.forEach(function(m){ byYm[m.ym] = m; });
  (state.sites || []).forEach(function(s){
    var f = null;
    try { f = financeOf(s); } catch(e){ return; }
    var dm = pcSiteDealMonth(s);
    if (byYm[dm]) byYm[dm].revenue += Number(f.revenue) || 0;
    (f.expenses || []).forEach(function(e){
      var ed = String(e.date || '').slice(0, 7);
      if (byYm[ed]) byYm[ed].spend += Number(e.supplyAmount) || 0;
    });
  });
  months.forEach(function(m){ m.profit = m.revenue - m.spend; });
  return months;
}
function pcDashMetricsHTML(st){
  return '<section class="pcd-hero">'
    + '<div class="pcd-hero-t"><b>오늘의 업무</b><span>' + esc(pcTodayLabel()) + '</span></div>'
    + '<div class="pcd-metrics">'
    +   pcDashMetric('inbox', '확인 필요', st.checks, 'check', st.checkLate ? '지연 ' + st.checkLate + ' · 미배정 ' + st.checkMiss : '지금 챙길 일이 없어요')
    +   pcDashMetric('worker', '진행 현장', st.activeSites, 'active', '공사 진행 중')
    +   pcDashMetric('tool', 'AS 접수', st.asOpen, 'as', '처리 대기 중')
    +   pcDashMetric('checkcircle', '완료(이번달)', st.monthDone, 'done', '이번 달 완공')
    + '</div></section>';
}
function pcDashMetric(icon, label, n, kind, sub){
  return '<button type="button" class="pcd-metric' + (n > 0 && kind === 'check' ? ' hot' : '') + '" data-act="home-stat" data-kind="' + esc(kind) + '"'
    + ' aria-label="' + esc(label) + ' ' + (n || 0) + '건 · 자세히 보기">'
    + '<i class="pcd-mi" aria-hidden="true">' + (UI_ICON[icon] || '') + '</i>'
    + '<span class="pcd-mt"><em>' + esc(label) + '</em><b>' + (n || 0) + '</b><i>건</i><small>' + esc(sub) + '</small></span></button>';
}

/* ---------- ① 전체 현장 진행률 (도넛) ---------- */
function pcRingData(st){
  var rows = (st.activeRows || []).slice();
  var doing = 0, late = 0, sum = 0;
  rows.forEach(function(r){
    var c = r.counts || {};
    var pct = c.total ? (c.done / c.total) * 100 : 0;
    sum += pct;
    var ss = pcSiteStatus(r.site || {}, c);
    if (ss.key === 'late') late++; else doing++;
  });
  var done = st.monthDone || 0;
  var total = doing + late + done;
  return { doing: doing, late: late, done: done, total: total, avg: rows.length ? Math.round(sum / rows.length) : 0 };
}
function pcRingHTML(st){
  var d = pcRingData(st);
  var R = 54, W = 20, C = 2 * Math.PI * R;
  var segs = [
    { n: d.doing, color: '#8A6D53' },
    { n: d.late, color: '#C95B4B' },
    { n: d.done, color: '#DFD0BC' }
  ];
  var total = d.total || 1;
  var off = 0;
  var arcs = segs.map(function(s){
    var len = (s.n / total) * C;
    var el = s.n > 0
      ? '<circle cx="70" cy="70" r="' + R + '" fill="none" stroke="' + s.color + '" stroke-width="' + W + '"'
        + ' stroke-dasharray="' + Math.max(0, len - 1.5).toFixed(2) + ' ' + (C - Math.max(0, len - 1.5)).toFixed(2) + '"'
        + ' stroke-dashoffset="' + (-off).toFixed(2) + '" stroke-linecap="butt"/>'
      : '';
    off += len;
    return el;
  }).join('');
  if (!d.total) arcs = '<circle cx="70" cy="70" r="' + R + '" fill="none" stroke="#EFE8DE" stroke-width="' + W + '"/>';
  var legend = [
    { label: '진행 중', n: d.doing, color: '#8A6D53' },
    { label: '지연', n: d.late, color: '#C95B4B' },
    { label: '완료(이번달)', n: d.done, color: '#DFD0BC' }
  ].map(function(x){
    return '<li><i style="background:' + x.color + '"></i><span>' + esc(x.label) + '</span><b>' + x.n + '건</b></li>';
  }).join('');
  return '<section class="pcd-card pcd-ring">'
    + '<div class="pcd-ch"><b>' + PC_ICO.chart + ' 전체 현장 진행률</b></div>'
    + '<div class="pcd-ring-body">'
    +   '<div class="pcd-ring-svg"><svg viewBox="0 0 140 140" role="img" aria-label="평균 공정률 ' + d.avg + '%">'
    +     '<g transform="rotate(-90 70 70)">' + arcs + '</g></svg>'
    +     '<span class="pcd-ring-c"><b>' + d.avg + '%</b><em>평균 공정률</em></span></div>'
    +   '<ul class="pcd-ring-lg">' + legend + '</ul>'
    + '</div></section>';
}

/* ---------- ② 월별 공사 매출 (막대 + 선) ---------- */
function pcRevenueHTML(){
  var months = pcMonthSeries();
  var cur = months[months.length - 1] || { revenue: 0, label: '이번달' };
  var prev = months[months.length - 2] || { revenue: 0 };
  var diff = (cur.revenue || 0) - (prev.revenue || 0);
  var pct = prev.revenue > 0 ? (diff / prev.revenue) * 100 : (cur.revenue > 0 ? 100 : 0);
  var up = diff >= 0;
  var max = 0;
  months.forEach(function(m){ if (m.revenue > max) max = m.revenue; });
  if (max <= 0) max = 1;
  /* 도표 좌표 — viewBox 0 0 520 216, 막대 영역 y 24~168, x 26~500 */
  var x0 = 26, x1 = 500, yTop = 26, yBot = 168;
  var slot = (x1 - x0) / months.length;
  var barW = Math.min(46, slot * 0.46);
  var pts = [];
  var bars = months.map(function(m, i){
    var h = (m.revenue / max) * (yBot - yTop);
    if (m.revenue > 0 && h < 4) h = 4;
    var cx = x0 + slot * i + slot / 2;
    var y = yBot - h;
    var last = i === months.length - 1;
    pts.push({ x: cx, y: y });
    return '<rect x="' + (cx - barW / 2).toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + barW.toFixed(1) + '" height="' + Math.max(1, h).toFixed(1) + '"'
      + ' rx="' + Math.min(7, barW / 2).toFixed(1) + '" fill="' + (last ? 'url(#pcdBarOn)' : 'url(#pcdBarOff)') + '"/>'
      + '<text class="pcd-cx' + (last ? ' on' : '') + '" x="' + cx.toFixed(1) + '" y="' + (yBot + 28) + '" text-anchor="middle">' + esc(m.label) + '</text>';
  }).join('');
  var line = pts.map(function(p, i){ return (i ? 'L' : 'M') + p.x.toFixed(1) + ' ' + p.y.toFixed(1); }).join(' ');
  var dots = pts.map(function(p){
    return '<circle cx="' + p.x.toFixed(1) + '" cy="' + p.y.toFixed(1) + '" r="4.2" fill="#FFFFFF" stroke="#7A5C43" stroke-width="2.4"/>';
  }).join('');
  var val = '월 매출 ' + pcMoney(cur.revenue) + '원';
  return '<section class="pcd-card pcd-rev">'
    + '<div class="pcd-ch"><b>' + PC_ICO.chart + ' 월별 공사 매출</b>'
    +   '<span class="pcd-rev-sum"><em>' + esc(val) + '</em>'
    +     (prev.revenue > 0
        ? '<i class="pcd-rev-badge' + (up ? ' up' : ' down') + '">전월 대비 ' + (up ? '▲' : '▼') + Math.abs(pct).toFixed(1) + '%</i>'
        : '<i class="pcd-rev-badge flat">이번 달부터 집계</i>') + '</span></div>'
    + '<div class="pcd-chart">'
    +   '<svg viewBox="0 0 520 216" role="img" aria-label="최근 6개월 공사 매출 ' + esc(months.map(function(m){ return m.label + ' ' + pcMoney(m.revenue); }).join(', ')) + '">'
    +     '<defs>'
    +       '<linearGradient id="pcdBarOff" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#EEE2D3"/><stop offset="1" stop-color="#F7EFE5"/></linearGradient>'
    +       '<linearGradient id="pcdBarOn" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#9C7C5E"/><stop offset="1" stop-color="#7A5C43"/></linearGradient>'
    +     '</defs>'
    +     '<line x1="' + x0 + '" y1="' + yBot + '" x2="' + x1 + '" y2="' + yBot + '" stroke="#EDE4D8" stroke-width="1"/>'
    +     bars
    +     '<path d="' + line + '" fill="none" stroke="#7A5C43" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>'
    +     dots
    +   '</svg>'
    + '</div></section>';
}

/* ---------- ③ 주요 지표 (이번달) ---------- */
function pcKeyMetrics(st){
  var ym = todayStr().slice(0, 7);
  var first = ym + '-01';
  var d0 = toDate(first);
  var last = d0 ? fmtDate(new Date(d0.getFullYear(), d0.getMonth() + 1, 0)) : first;
  var out = {
    est: { n: 0, amount: 0 }, contract: { n: 0, amount: 0 },
    work: { n: 0, amount: 0 }, settle: { n: 0, amount: 0 }
  };
  /* 견적 — 이번 달에 쓴 견적서와 그 합계(부가세 포함). */
  (state.estimates || []).forEach(function(e){
    var qd = String(e.quoteDate || e.createdAt || '').slice(0, 10);
    if (qd.slice(0, 7) !== ym) return;
    out.est.n++;
    try { out.est.amount += Number(estCalc(e).total) || 0; } catch(err){}
  });
  (state.sites || []).forEach(function(s){
    var f = null;
    try { f = financeOf(s); } catch(e){ return; }
    var a = String(s.start || '').slice(0, 10), b = String(s.end || '').slice(0, 10);
    /* 계약 — 이번 달에 계약한 현장 */
    if (pcSiteDealMonth(s) === ym){
      out.contract.n++;
      out.contract.amount += Number(f.baseRevenue) || 0;
    }
    /* 공사 — 이번 달에 공사가 걸쳐 있는 현장 */
    if ((!a || a <= last) && (!b || b >= first)){
      out.work.n++;
      out.work.amount += Number(f.revenue) || 0;
    }
    /* 정산 — 이번 달에 넣은 지출(정산) 건과 금액 */
    (f.expenses || []).forEach(function(e){
      if (String(e.date || '').slice(0, 7) !== ym) return;
      out.settle.n++;
      out.settle.amount += Number(e.supplyAmount) || 0;
    });
  });
  var rows = [
    { ic: 'fileplus', label: '견적', n: out.est.n, amount: out.est.amount },
    { ic: 'contract', label: '계약', n: out.contract.n, amount: out.contract.amount },
    { ic: 'worker', label: '공사', n: out.work.n, amount: out.work.amount },
    { ic: 'wallet', label: '정산', n: out.settle.n, amount: out.settle.amount }
  ];
  return '<section class="pcd-card pcd-kpi">'
    + '<div class="pcd-ch"><b>' + PC_ICO.rows + ' 주요 지표 <em>이번달</em></b></div>'
    + '<ul class="pcd-kpi-list">' + rows.map(function(r){
        return '<li data-act="home-stat" data-kind="' + (r.label === '견적' ? 'est' : r.label === '계약' ? 'contract' : r.label === '공사' ? 'active' : 'as') + '">'
          + '<i class="pcd-kic">' + (UI_ICON[r.ic] || '') + '</i>'
          + '<b class="pcd-klb">' + r.label + '</b>'
          + '<span class="pcd-kn">' + r.n + '건</span>'
          + '<span class="pcd-ka">' + pcMoney(r.amount) + '원</span></li>';
      }).join('') + '</ul></section>';
}

/* ---------- ④ 진행중인 현장 ---------- */
function pcDashSitesHTML(st){
  var rows = (st.activeRows || []).slice();
  rows.sort(function(a, b){
    var ae = String((a.site && a.site.end) || ''), be = String((b.site && b.site.end) || '');
    if (ae && be && ae !== be) return ae < be ? -1 : 1;
    return String((a.site && a.site.name) || '').localeCompare(String((b.site && b.site.name) || ''));
  });
  var body = rows.slice(0, 4).map(function(r){
    var s = r.site || {}, c = r.counts || {};
    var s2 = s;
    if (s2 && s2.id && !s2.end){ s2 = Object.assign({}, s, { end: s.end || '' }); }
    var pct = c.total ? Math.round((c.done / c.total) * 100) : 0;
    var ss = pcSiteStatus(s, c);
    var sub = [s.pyeong, String(s.address || '').trim() ? '' : ''].filter(Boolean).join(' · ');
    var memo = String(s.pyeong || '').trim();
    var pyeong = String(s.pyeong || '').trim();
    return '<button type="button" class="pcd-srow" data-act="pc-open-site" data-id="' + esc(s.id) + '">'
      + '<span class="pcd-sn"><i class="pcd-sdot st-' + ss.key + '"></i>'
      +   '<span><b>' + esc(s.name || '현장') + '</b><small>' + esc(pyeong || '현장') + '</small></span></span>'
      + '<span class="pcd-sp"><i class="pcd-sb"><em style="width:' + pct + '%;background:' + (ss.key === 'late' ? '#C95B4B' : '#8A6D53') + '"></em></i><small>' + pct + '%</small></span>'
      + '<span class="pcd-sst st-' + ss.key + '">' + esc(ss.label) + '</span>'
      + '<span class="pcd-sd">' + esc(pcSitePeriod(s, r.tasks)) + '</span></button>';
  }).join('');
  if (!body) body = '<p class="pcd-none">진행 중인 현장이 없어요.</p>';
  return '<section class="pcd-card pcd-sites">'
    + '<div class="pcd-ch"><b>' + PC_ICO.site + ' 진행중인 현장 <em>(' + rows.length + '건)</em></b>'
    +   '<button type="button" class="pcd-more" data-act="pc-tab" data-tab="sites">전체 보기 ' + PC_ICO.chevR + '</button></div>'
    + '<div class="pcd-tbody">' + body + '</div></section>';
}
/* v40.45 — 팀 캘린더 일정을 대시보드 주간 일정에 합쳐 보여 준다.
   기존 teamEvents(state.teamEvents)를 그대로 쓰고, 라벨 색은 teamEventColor()/TEAM_LABEL_DEFS 를 따른다. */
function pcTeamEventsOn(day){
  var out = [];
  var list = (typeof teamEventsList === 'function') ? teamEventsList() : (state.teamEvents || []);
  for (var i = 0; i < list.length; i++){
    var ev = list[i] || {};
    var r = (typeof teamRange === 'function') ? teamRange(ev) : { a: String(ev.start || '').slice(0, 10), b: String(ev.end || '').slice(0, 10) };
    if (!r.a) continue;
    if (day < r.a || day > (r.b || r.a)) continue;
    var st = String(ev.start || '');
    var time = (ev.allDay === false && st.length > 10) ? st.slice(11, 16) : '종일';
    out.push({ ev: ev, time: time, color: (typeof teamEventColor === 'function') ? teamEventColor(ev) : (ev.color || '#3978C8') });
  }
  out.sort(function(a, b){
    return (typeof teamEventCompare === 'function') ? teamEventCompare(a.ev, b.ev) : 0;
  });
  return out;
}
function pcTeamEventChip(ev){
  var lb = String(ev.label || '기타');
  return '<em class="pcd-tmchip" style="--tc:' + esc(teamLabelColorOf ? teamLabelColorOf(lb) : (ev.color || '#8A6D53')) + '">' + esc(lb) + '</em>';
}
function pcWeekHTML(){
  var base = toDate(todayStr());
  var off = Number(state.pcWeek) || 0;
  var dow = base.getDay();
  var monday = new Date(base.getFullYear(), base.getMonth(), base.getDate() + (dow === 0 ? -6 : 1 - dow) + off * 7);
  var days = [];
  for (var i = 0; i < 7; i++) days.push(fmtDate(new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i)));
  var today = todayStr();
  var cols = days.map(function(day, idx){
    var dd = toDate(day);
    var items = [];
    (state.sites || []).forEach(function(s){
      var tasks = loadTasks(s.id);
      for (var t = 0; t < tasks.length; t++){
        var tk = tasks[t] || {};
        var a = String(tk.start || '').slice(0, 10), b = String(tk.end || '').slice(0, 10) || a;
        if (!a || day < a || day > b) continue;
        var stt = tk.done ? 'done' : (b < today ? 'late' : (day === today ? 'now' : 'plan'));
        items.push({ site: s, task: tk, st: stt });
      }
    });
    items.sort(function(x, y){ return (x.st === 'late' ? 0 : 1) - (y.st === 'late' ? 0 : 1); });
    var tev = pcTeamEventsOn(day);
    var tlist = tev.slice(0, 2).map(function(t){
      return '<button type="button" class="pcd-ev pcd-tmev" data-act="pc-tab" data-tab="team" style="--tc:' + esc(t.color) + '">'
        + '<b>' + (t.time !== '종일' ? '<i class="pcd-tvtime">' + esc(t.time) + '</i>' : '') + esc(t.ev.title || '팀 일정') + '</b>'
        + '<small>' + pcTeamEventChip(t.ev) + '</small></button>';
    }).join('');
    var list = tlist + items.slice(0, 2).map(function(it){
      return '<button type="button" class="pcd-ev st-' + it.st + '" data-act="pc-open-site" data-id="' + esc(it.site.id) + '">'
        + '<b>' + esc(it.site.name || '') + '</b><small>' + esc(it.task.name || '공정') + '</small></button>';
    }).join('');
    var extra = Math.max(0, items.length - 2) + Math.max(0, tev.length - 2);
    if (extra > 0) list += '<span class="pcd-evmore">+' + extra + '건 더보기</span>';
    return '<div class="pcd-day' + (day === today ? ' today' : '') + (idx >= 5 ? ' weekend' : '') + '">'
      + '<div class="pcd-dh"><b>' + PC_WEEK_KO[dd.getDay()] + '</b><em>' + (Number(day.slice(5, 7))) + '.' + Number(day.slice(8, 10)) + '</em></div>'
      + '<div class="pcd-db">' + (list || '<span class="pcd-dempty"></span>') + '</div></div>';
  }).join('');
  return '<section class="pcd-card pcd-week">'
    + '<div class="pcd-ch"><b>' + PC_ICO.cal + ' 주간 일정</b><em>(' + fmtShort(days[0]) + ' ~ ' + fmtShort(days[6]) + ')</em>'
    +   '<button type="button" class="pcd-more pcd-tmlink" data-act="pc-tab" data-tab="team">팀 캘린더 ' + PC_ICO.chevR + '</button>'
    +   '<div class="pcd-wknav"><button type="button" data-act="pc-week" data-dir="-1" aria-label="이전 주">' + PC_ICO.chevR + '</button>'
    +   '<button type="button" class="on" data-act="pc-week" data-dir="0">이번주</button>'
    +   '<button type="button" data-act="pc-week" data-dir="1" aria-label="다음 주">' + PC_ICO.chevR + '</button></div></div>'
    + '<div class="pcd-weekg">' + cols + '</div>'
    + '</section>';
}

/* ---------- ⑤ 바로가기 (아이콘 타일 한 줄) ---------- */
var PC_SHORT_DEFS = [
  { find: '공정표' }, { find: '현장일정' }, { find: '현장별정보' }, { find: 'AS접수', badge: 'as' },
  { find: '고객정보 입력', show: '고객정보' }, { find: '마감재 리스트' },
  { find: '견적서' }, { find: '계약 관리', show: '계약관리' }, { find: '손익 관리', show: '손익관리' }
];
function pcShortTile(t, def, st){
  var label = def.show || t.label;
  var n = def.badge === 'as' ? (st.asOpen || 0) : (t.badge || 0);
  var attrs = ' data-act="' + t.act + '" data-tile="' + esc(t.label) + '"'
    + (t.sub ? ' data-sub="' + t.sub + '"' : '')
    + (t.tab ? ' data-tab="' + t.tab + '"' : '')
    + (t.scope ? ' data-scope="' + t.scope + '"' : '')
    + (t.focus ? ' data-focus="' + t.focus + '"' : '')
    + (t.grp ? ' data-grp="' + t.grp + '"' : '')
    + (t.req ? ' data-req="' + t.req + '"' : '')
    + (t.pickSite ? ' data-pick-site="1"' : '')
    + (t.asForm ? ' data-as-form="1"' : '');
  return '<button type="button" class="pcd-short"' + attrs + '>'
    + '<i class="pcd-sic" aria-hidden="true">' + (UI_ICON[t.icon] || '') + '</i>'
    + '<b>' + esc(label) + '</b>'
    + (n > 0 ? '<span class="pcd-sbadge">' + (n > 99 ? '99+' : n) + '</span>' : '')
    + '</button>';
}
function pcShortcutsHTML(st){
  st = st || homeStatusData();
  var cats = (typeof homeCatsResolved === 'function') ? homeCatsResolved(st) : [];
  var pool = {};
  cats.forEach(function(c){
    if (c.hidden) return;
    (c.items || []).forEach(function(t){ if (!pool[t.label]) pool[t.label] = t; });
  });
  var tiles = PC_SHORT_DEFS.map(function(def){
    var t = pool[def.find];
    return t ? pcShortTile(t, def, st) : '';
  }).join('');
  return '<section class="pcd-card pcd-shorts">'
    + '<div class="pcd-ch"><b>바로가기</b>'
    +   '<button type="button" class="pcd-more pcd-menu-edit" data-act="hc-manage">' + PC_ICO.gear + ' 메뉴 편집</button></div>'
    + '<div class="pcd-shgrid">' + tiles + '</div></section>';
}
function pcDashHTML(st){
  st = st || homeStatusData();
  return '<div class="pcdash">'
    + pcDashMetricsHTML(st)
    + '<div class="pcd-row3">' + pcRingHTML(st) + pcRevenueHTML() + pcKeyMetrics(st) + '</div>'
    + '<div class="pcd-row2">' + pcDashSitesHTML(st) + pcWeekHTML() + '</div>'
    + pcShortcutsHTML(st)
    + '</div>';
}

/* ================= PC 전용 목록 화면 ================= */
function pcProgressOf(s){
  var tasks = loadTasks(s.id);
  var c = taskCountsOf(tasks);
  return { pct: c.total ? Math.round((c.done / c.total) * 100) : 0, c: c, tasks: tasks };
}
function pcSitesView(view){
  var rows = (state.sites || []).slice().sort(function(a, b){
    var ae = String(a.end || ''), be = String(b.end || '');
    return ae === be ? 0 : (ae < be ? 1 : -1);
  });
  var body = rows.map(function(s){
    var pr = pcProgressOf(s);
    var ss = pcSiteStatus(s, pr.c);
    return '<button type="button" class="pcv-row" data-act="pc-open-site" data-id="' + esc(s.id) + '">'
      + '<span class="pcv-site"><b>' + esc(s.name || '현장') + '</b><small>' + esc([s.pyeong, s.unit || s.viewPin].filter(Boolean).join(' · ')) + '</small></span>'
      + '<span class="pcv-client"><b>' + esc(pcSiteClient(s) || '고객 미등록') + '</b><small>' + esc(s.clientPhone || '') + '</small></span>'
      + '<span class="pcv-prog"><i><em style="width:' + pr.pct + '%"></em></i><small>' + pr.pct + '% · ' + pr.c.done + '/' + pr.c.total + '</small></span>'
      + '<span class="pcv-st st-' + ss.key + '">' + esc(ss.label) + '</span>'
      + '<span class="pcv-date">' + esc(pcSitePeriod(s, pr.tasks)) + '</span>'
      + '<span class="pcv-go">' + PC_ICO.chevR + '</span></button>';
  }).join('');
  if (!body) body = '<div class="pcv-empty">등록된 현장이 없어요. <button type="button" class="btn primary sm" data-act="new-site">+ 새 현장</button></div>';
  paintView(view, '<div class="pcview">'
    + '<div class="pcv-head"><div><h2>현장 목록</h2><p>현장별 공정률·고객·공사기간을 한눈에 봅니다.</p></div>'
    +   '<button type="button" class="btn primary" data-act="new-site">+ 새 현장 등록</button></div>'
    + '<section class="pcd-card pcv-card"><div class="pcv-thead"><span>현장</span><span>고객</span><span>공정률</span><span>상태</span><span>공사기간</span><span></span></div>'
    +   '<div class="pcv-body">' + body + '</div></section></div>');
}
function pcClientsView(view){
  var rows = (state.sites || []).slice();
  var withC = rows.filter(function(s){ return pcSiteClient(s) || s.clientPhone; });
  var body = rows.map(function(s){
    var pr = pcProgressOf(s);
    return '<div class="pcv-row pcc-row">'
      + '<span class="pcv-site"><b>' + esc(s.name || '현장') + '</b><small>' + esc([s.pyeong, s.unit || s.viewPin].filter(Boolean).join(' · ')) + '</small></span>'
      + '<span class="pcv-client"><b>' + esc(pcSiteClient(s) || '—') + '</b><small>' + esc(s.clientPhone || '') + '</small></span>'
      + '<span class="pcc-meta">' + esc(s.clientFamily || '거주 형태 미등록') + '</span>'
      + '<span class="pcc-meta">' + esc(s.clientMoveIn ? fmtShort(s.clientMoveIn) + ' 입주 예정' : '입주일 미등록') + '</span>'
      + '<span class="pcv-go2">'
      +   (s.clientPhone ? '<a class="pcv-mini" href="tel:' + esc(String(s.clientPhone).replace(/[^0-9]/g, '')) + '">전화</a>' : '')
      +   '<button type="button" class="pcv-mini" data-act="pc-client" data-id="' + esc(s.id) + '">고객정보</button>'
      + '</span></div>';
  }).join('');
  if (!body) body = '<div class="pcv-empty">등록된 현장이 없어요.</div>';
  paintView(view, '<div class="pcview">'
    + '<div class="pcv-head"><div><h2>고객관리</h2><p>현장별 고객 성함·연락처·입주 예정일을 확인하고 바로 수정합니다.</p></div>'
    +   '<em class="pcv-count">고객 정보 ' + withC.length + ' / 현장 ' + rows.length + '</em></div>'
    + '<section class="pcd-card pcv-card"><div class="pcv-thead pcc-thead"><span>현장</span><span>고객</span><span>가족 · 거주</span><span>입주 예정</span><span></span></div>'
    +   '<div class="pcv-body">' + body + '</div></section></div>');
}
function pcSendView(view){
  var rows = (state.sites || []).slice();
  var body = rows.map(function(s){
    var pr = pcProgressOf(s);
    return '<div class="pcv-row pcs-row">'
      + '<span class="pcv-site"><b>' + esc(s.name || '현장') + '</b><small>' + esc([s.pyeong, s.unit || s.viewPin].filter(Boolean).join(' · ')) + '</small></span>'
      + '<span class="pcv-client"><b>' + esc(pcSiteClient(s) || '고객 미등록') + '</b><small>' + esc(s.clientPhone || '') + '</small></span>'
      + '<span class="pcv-prog"><i><em style="width:' + pr.pct + '%"></em></i><small>' + pr.pct + '%</small></span>'
      + '<span class="pcv-go2">'
      +   '<button type="button" class="pcv-mini" data-act="pc-send" data-kind="client" data-id="' + esc(s.id) + '">고객발송</button>'
      +   '<button type="button" class="pcv-mini" data-act="pc-send" data-kind="partner" data-id="' + esc(s.id) + '">시공자발송</button>'
      +   '<button type="button" class="pcv-mini" data-act="pc-send" data-kind="mail" data-id="' + esc(s.id) + '">이메일</button>'
      + '</span></div>';
  }).join('');
  if (!body) body = '<div class="pcv-empty">등록된 현장이 없어요.</div>';
  paintView(view, '<div class="pcview">'
    + '<div class="pcv-head"><div><h2>발송 · 공유</h2><p>현장을 골라 고객 링크·시공자 링크를 보내고, 이메일로 공유합니다.</p></div></div>'
    + '<section class="pcd-card pcv-card"><div class="pcv-thead pcs-thead"><span>현장</span><span>고객</span><span>공정률</span><span>보내기</span></div>'
    +   '<div class="pcv-body">' + body + '</div></section></div>');
}

/* ================= 통합 검색 ================= */
function pcSearchEl(){
  var ov = document.getElementById('pcSearchOverlay');
  if (ov) return ov;
  ov = document.createElement('div');
  ov.id = 'pcSearchOverlay';
  ov.className = 'pcso';
  ov.hidden = true;
  ov.innerHTML = '<div class="pcso-bg" data-act="pc-search-close"></div>'
    + '<div class="pcso-card" role="dialog" aria-modal="true" aria-label="통합 검색">'
    +   '<div class="pcso-in"><i>' + PC_ICO.search + '</i>'
    +     '<input id="pcSearchInput" type="search" placeholder="현장명, 고객명, 자재명으로 찾기" autocomplete="off" aria-label="통합 검색">'
    +     '<button type="button" data-act="pc-search-close" aria-label="닫기">Esc</button></div>'
    +   '<div class="pcso-body" id="pcSearchBody"></div>'
    +   '<div class="pcso-foot"><span>현장 · 고객 · 자재를 한 번에 찾습니다</span><em>↑↓ 이동 · Enter 열기</em></div>'
    + '</div>';
  document.body.appendChild(ov);
  return ov;
}
function pcSearchOpen(){
  var ov = pcSearchEl();
  ov.hidden = false;
  document.body.classList.add('pcso-open');
  var inp = document.getElementById('pcSearchInput');
  if (inp){ inp.value = ''; setTimeout(function(){ try { inp.focus(); } catch(e){} }, 30); }
  pcSearchRender('');
}
function pcSearchClose(){
  var ov = document.getElementById('pcSearchOverlay');
  if (ov) ov.hidden = true;
  document.body.classList.remove('pcso-open');
}
function pcSearchRows(q){
  q = String(q || '').trim().toLowerCase();
  var out = [];
  var sites = (state.sites || []);
  var byName = function(s){ return [s.name, s.address, s.pyeong, s.unit, s.viewPin, s.clientName, s.clientPhone].filter(Boolean).join(' ').toLowerCase(); };
  sites.forEach(function(s){
    if (!q || byName(s).indexOf(q) >= 0) out.push({ kind: 'site', id: s.id, t: s.name || '현장', s: [s.pyeong, s.clientName].filter(Boolean).join(' · ') || '현장 열기' });
  });
  sites.forEach(function(s){
    if (q && byName(s).indexOf(q) < 0) return;
    if (!pcSiteClient(s) && !s.clientPhone) return;
    out.push({ kind: 'client', id: s.id, t: (pcSiteClient(s) || '고객') + ' · ' + (s.name || ''), s: s.clientPhone || '고객 정보' });
  });
  if (q && typeof matAll === 'function'){
    var mats = [];
    try { mats = matAll() || []; } catch(e){ mats = []; }
    for (var i = 0; i < mats.length && out.filter(function(x){ return x.kind === 'mat'; }).length < 6; i++){
      var m = mats[i] || {};
      var hay = [m.brand, m.model, m.name, m.colorName, m.categoryLabel].filter(Boolean).join(' ').toLowerCase();
      if (hay.indexOf(q) < 0) continue;
      out.push({ kind: 'mat', id: m.id, q: q, t: m.model || m.name || '자재', s: [m.brand, m.colorName].filter(Boolean).join(' · ') });
    }
  }
  return out.slice(0, 18);
}
function pcSearchRender(q){
  var box = document.getElementById('pcSearchBody');
  if (!box) return;
  var rows = pcSearchRows(q);
  if (!rows.length){
    box.innerHTML = '<div class="pcso-none">‘' + esc(q) + '’에 맞는 결과가 없어요.</div>';
    pcSearchIdx = -1;
    return;
  }
  var groups = [['site', '현장'], ['client', '고객'], ['mat', '자재']];
  var html = '';
  groups.forEach(function(g){
    var list = rows.filter(function(r){ return r.kind === g[0]; });
    if (!list.length) return;
    html += '<div class="pcso-grp">' + g[1] + '</div>' + list.map(function(r){
      return '<button type="button" class="pcso-row" data-act="pc-search-go" data-kind="' + r.kind + '" data-id="' + esc(r.id) + '" data-q="' + esc(r.q || '') + '">'
        + '<i>' + (r.kind === 'site' ? PC_ICO.site : (r.kind === 'client' ? PC_ICO.user : PC_ICO.layers)) + '</i>'
        + '<span><b>' + esc(r.t) + '</b><small>' + esc(r.s) + '</small></span>'
        + '<em>' + PC_ICO.chevR + '</em></button>';
    }).join('');
  });
  box.innerHTML = html;
  pcSearchSel(0);
}
var pcSearchIdx = -1;
function pcSearchSel(i){
  var rows = document.querySelectorAll('#pcSearchBody .pcso-row');
  if (!rows.length){ pcSearchIdx = -1; return; }
  pcSearchIdx = ((i % rows.length) + rows.length) % rows.length;
  rows.forEach(function(r, j){ r.classList.toggle('on', j === pcSearchIdx); });
  var cur = rows[pcSearchIdx];
  if (cur && cur.scrollIntoView) cur.scrollIntoView({ block: 'nearest' });
}
function pcSearchMove(d){ pcSearchSel((pcSearchIdx < 0 ? 0 : pcSearchIdx) + d); }
function pcSearchEnter(){
  var rows = document.querySelectorAll('#pcSearchBody .pcso-row');
  var cur = rows[pcSearchIdx < 0 ? 0 : pcSearchIdx];
  if (cur) cur.click();
}

/* ================= 도움말 · 전체화면 ================= */
function pcHelpOpen(){
  var ov = document.getElementById('pcHelpOverlay');
  if (!ov){
    ov = document.createElement('div');
    ov.id = 'pcHelpOverlay';
    ov.className = 'pcho';
    ov.innerHTML = '<div class="pcho-bg" data-act="pc-help-close"></div>'
      + '<div class="pcho-card" role="dialog" aria-modal="true" aria-label="도움말">'
      +   '<div class="pcho-h"><b>' + BRAND.name + ' PC 화면 안내</b><button type="button" data-act="pc-help-close" aria-label="닫기">×</button></div>'
      +   '<div class="pcho-b">'
      +     '<section><h3>메뉴</h3><p>왼쪽 사이드바에서 <b>현장관리 · 고객관리 · 마감재 리스트 · 계약·정산 · 발송·공유 · 사내관리 · 통계·리포트</b>를 엽니다. 묶인 메뉴는 이름을 누르면 펼쳐집니다.</p></section>'
      +     '<section><h3>통합 검색</h3><p>상단 검색창 또는 <kbd>Ctrl</kbd> + <kbd>K</kbd>. 현장명·고객명·자재명을 한 번에 찾습니다.</p></section>'
      +     '<section><h3>바로가기</h3><p>대시보드의 <b>진행중인 현장</b>과 <b>주간 일정</b>에서 현장을 누르면 공정표로 이동합니다. 지표 4칸은 각각 상세 목록을 엽니다.</p></section>'
      +     '<section><h3>창 닫기</h3><p>바깥을 누르거나 <kbd>Esc</kbd>로 닫습니다. 입력 중인 내용은 저장 전까지 남아 있습니다.</p></section>'
      +     '<section><h3>현장 등록</h3><p><b>현장 목록</b> 화면의 <b>+ 새 현장 등록</b>을 누릅니다. 폰과 같은 4단계 입력입니다.</p></section>'
      +   '</div>'
      + '</div>';
    document.body.appendChild(ov);
  }
  ov.hidden = false;
  document.body.classList.add('pcho-open');
}
function pcHelpClose(){
  var ov = document.getElementById('pcHelpOverlay');
  if (ov) ov.hidden = true;
  document.body.classList.remove('pcho-open');
}
function pcFullToggle(){
  try {
    if (!document.fullscreenElement) document.documentElement.requestFullscreen();
    else document.exitFullscreen();
  } catch(e){}
}

/* ================= 동작 ================= */
var pcBound = false;
function pcBind(){
  if (pcBound) return;
  pcBound = true;
  document.addEventListener('click', function(e){
    var el = e.target && e.target.closest ? e.target.closest('[data-act]') : null;
    if (!el) return;
    var act = el.getAttribute('data-act') || '';
    if (act.indexOf('pc-') !== 0 && act.indexOf('pcso') !== 0 && act !== 'mat-gal') return;
    if (act === 'pc-nav-group'){
      var key = el.getAttribute('data-key') || '';
      var now = el.getAttribute('aria-expanded') === 'true';
      pcNavOpenSet(key, !now);
      pcNavRefresh();
      return;
    }
    if (act === 'pc-tab'){
      var tab = el.getAttribute('data-tab') || 'home';
      if (state.tab !== tab){
        state.tab = tab;
        state.finEdit = null;
        render();
        window.scrollTo({ top: 0 });
      }
      return;
    }
    if (act === 'pc-open-site'){ pcOpenSite(el.getAttribute('data-id') || ''); return; }
    if (act === 'pc-client'){
      var cid = el.getAttribute('data-id') || '';
      var csite = siteById(cid) || currentSite();
      if (csite) selectSite(csite.id);
      if (typeof openClientInfoModal === 'function') openClientInfoModal(currentSite());
      return;
    }
    if (act === 'pc-send'){
      var sid = el.getAttribute('data-id') || '';
      var kind = el.getAttribute('data-kind') || 'client';
      if (sid) selectSite(sid);
      if (kind === 'client') shareSite();
      else if (kind === 'partner') openPartnerShare();
      else if (typeof openMailSheet === 'function') openMailSheet();
      return;
    }
    if (act === 'pc-week'){
      var dir = Number(el.getAttribute('data-dir')) || 0;
      state.pcWeek = dir === 0 ? 0 : (Number(state.pcWeek) || 0) + dir;
      render();
      return;
    }
    if (act === 'pc-push'){ if (typeof openPushSheet === 'function') openPushSheet(); return; }
    if (act === 'pc-settings'){ if (typeof openSettings === 'function') openSettings(); return; }
    if (act === 'pc-search-open'){ pcSearchOpen(); return; }
    if (act === 'pc-search-close'){ pcSearchClose(); return; }
    if (act === 'pc-search-go'){
      var gkind = el.getAttribute('data-kind') || '';
      var gid = el.getAttribute('data-id') || '';
      var gq = el.getAttribute('data-q') || '';
      pcSearchClose();
      if (gkind === 'site'){ pcOpenSite(gid); }
      else if (gkind === 'client'){
        var cs = siteById(gid);
        if (cs) selectSite(cs.id);
        if (typeof openClientInfoModal === 'function') openClientInfoModal(currentSite());
      } else if (gkind === 'mat'){
        state.tab = 'materials';
        state.libQuery = gq;
        render();
      }
      return;
    }
    if (act === 'pc-help'){ pcHelpOpen(); return; }
    if (act === 'pc-help-close'){ pcHelpClose(); return; }
    if (act === 'pc-full'){ pcFullToggle(); return; }
    if (act === 'mat-gal'){
      var src = el.getAttribute('data-src') || '';
      var hero = document.querySelector('.m4-panel .m4-detail .d-ph img, .m4-detail .d-ph img');
      if (src && hero) hero.src = src;
      var btns = el.parentNode ? el.parentNode.querySelectorAll('button') : [];
      for (var bi = 0; bi < btns.length; bi++) btns[bi].classList.toggle('on', btns[bi] === el);
      return;
    }
    if (act === 'pc-fin-table'){
      state.finTable = !el.classList.contains('on');
      render();
      return;
    }
  });
  document.addEventListener('input', function(e){
    if (e.target && e.target.id === 'pcSearchInput'){ pcSearchRender(e.target.value); return; }
    if (e.target && (e.target.id === 'pcBrandSel' || e.target.id === 'pcColorSel')){
      if (e.target.id === 'pcBrandSel') state.finBrand = e.target.value || '';
      else state.finColor = e.target.value || '';
      if (typeof fxPaintList === 'function') { render(); }
      return;
    }
    if (e.target && e.target.id === 'pcFinQ'){
      state.finQ = e.target.value || '';
      if (typeof fxPaintList === 'function') fxPaintList();
      return;
    }
  });
  document.addEventListener('change', function(e){
    if (e.target && e.target.id === 'pcBrandSel'){ state.finBrand = e.target.value || ''; render(); return; }
    if (e.target && e.target.id === 'pcColorSel'){ state.finColor = e.target.value || ''; render(); return; }
  });
  document.addEventListener('keydown', function(e){
    var mod = e.ctrlKey || e.metaKey;
    if (mod && (e.key === 'k' || e.key === 'K')){ e.preventDefault(); pcSearchOpen(); return; }
    var sov = document.getElementById('pcSearchOverlay');
    if (sov && !sov.hidden){
      if (e.key === 'ArrowDown'){ e.preventDefault(); pcSearchMove(1); return; }
      if (e.key === 'ArrowUp'){ e.preventDefault(); pcSearchMove(-1); return; }
      if (e.key === 'Enter' && e.target && e.target.id === 'pcSearchInput'){ e.preventDefault(); pcSearchEnter(); return; }
    }
    if (e.key !== 'Escape') return;
    var ov = document.getElementById('pcSearchOverlay');
    if (ov && !ov.hidden){ pcSearchClose(); return; }
    var ho = document.getElementById('pcHelpOverlay');
    if (ho && !ho.hidden){ pcHelpClose(); }
  });
  pcFocusWatch();
  var lastWide = null;
  var onResize = function(){
    var wide = pcIsPC();
    if (lastWide !== null && wide !== lastWide) render();
    lastWide = wide;
  };
  window.addEventListener('resize', onResize);
  lastWide = pcIsPC();
}


/* v41.13 — PC 모달 포커스: 열리면 첫 입력으로 이동, 닫히면 원래 자리로 복귀 */
function pcFocusWatch(){
  if (pcFocusWatch.on) return; pcFocusWatch.on = true;
  var stack = [];
  function vis(el){ return !el.hidden && el.getClientRects().length > 0; }
  function scan(){
    if (typeof pcIsPC !== 'function' || !pcIsPC()) return;
    var els = document.querySelectorAll('.overlay, .sheetwrap, .spk-ov');
    for (var i = 0; i < els.length; i++){
      var el = els[i], at = -1;
      for (var j = 0; j < stack.length; j++) if (stack[j].el === el) at = j;
      if (vis(el) && at < 0){
        var prev = document.activeElement;
        stack.push({ el: el, prev: prev });
        if (!el.contains(prev)){
          var t = el.querySelector('input:not([type="hidden"]):not([readonly]), select, textarea') || el.querySelector('button:not([disabled]), a[href]');
          if (t) (function(tt){ setTimeout(function(){ try { tt.focus(); } catch(e){} }, 40); })(t);
        }
      } else if (!vis(el) && at >= 0){
        var rec = stack.splice(at, 1)[0];
        if (rec.prev && rec.prev.isConnected && rec.prev !== document.body){ try { rec.prev.focus(); } catch(e){} }
      }
    }
  }
  if (document.body && window.MutationObserver) new MutationObserver(scan).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['hidden', 'class', 'style'] });
}

/* ================= 마감재 PC 표(dataview) ================= */
function pcFinViewToggleHTML(){
  if (typeof pcIsPC !== 'function' || !pcIsPC()) return '';
  return '<div class="pcft-view" role="group" aria-label="보기 방식">'
    + '<button type="button" class="' + (pcFinTableOn() ? '' : 'on') + '" data-act="pc-fin-table" aria-label="카드형 보기" title="카드형">' + PC_ICO.grid + '</button>'
    + '<button type="button" class="' + (pcFinTableOn() ? 'on' : '') + '" data-act="pc-fin-table" aria-label="표형 보기" title="표형">' + PC_ICO.rows + '</button>'
    + '</div>';
}
function pcFinTableOn(){
  return pcIsPC() && state.finTable !== false;
}
function pcFinBrands(all){
  var map = {};
  all.forEach(function(x){ var b = x.v && String(x.v.brand || '').trim(); if (b) map[b] = 1; });
  return Object.keys(map).sort();
}
function pcFinColors(all){
  var map = {};
  all.forEach(function(x){ var c = x.v && String(x.v.colorName || x.v.color || '').trim(); if (c) map[c] = 1; });
  return Object.keys(map).sort();
}
function pcFinValueText(v){
  if (!v) return '';
  return String(v.model || v.name || '').trim() || String(v.categoryLabel || '').trim();
}
function pcFinTableHTML(p, sp, kind, all, shown, actHTML){
  var edit = state.fxpEdit === true;
  var brand = state.finBrand || '', color = state.finColor || '';
  var rows = shown.filter(function(x){
    var v = x.v || {};
    if (brand && String(v.brand || '') !== brand) return false;
    if (color && String(v.colorName || v.color || '') !== color) return false;
    return true;
  });
  var brands = pcFinBrands(all), colors = pcFinColors(all);
  var bar = '<div class="pcft-tools">'
    + '<label class="pcft-q"><i>' + PC_ICO.search + '</i><input id="pcFinQ" type="search" value="' + esc(state.finQ || '') + '" placeholder="자재명, 브랜드 검색" aria-label="자재 검색"></label>'
    + '<select id="pcBrandSel" class="pcft-sel" aria-label="브랜드">' + '<option value="">브랜드 전체</option>'
      + brands.map(function(b){ return '<option value="' + esc(b) + '"' + (brand === b ? ' selected' : '') + '>' + esc(b) + '</option>'; }).join('') + '</select>'
    + '<select id="pcColorSel" class="pcft-sel" aria-label="색상">' + '<option value="">색상 전체</option>'
      + colors.map(function(c){ return '<option value="' + esc(c) + '"' + (color === c ? ' selected' : '') + '>' + esc(c) + '</option>'; }).join('') + '</select>'
    + (typeof pcFinViewToggleHTML === 'function' ? pcFinViewToggleHTML() : '')
    + (actHTML || '')
    + '</div>';
  var body = rows.map(function(x){
    var v = x.v || {}, st = fxStatusOf(x);
    var pkey = x.spaceKey + '.' + x.itemKey;
    var picked = !!(edit && state.fxpPicked && state.fxpPicked[pkey]);
    var thumb = v ? matSwatchHTML(v, 'pcft-th') : '<span class="pcft-th is-ph">' + fxS('pic') + '</span>';
    var sw = (v && /^#[0-9a-fA-F]{3,8}$/.test(String(v.color || ''))) ? '<i class="pcft-dot" style="background:' + esc(v.color) + '"></i>' : '<i class="pcft-dot is-ph"></i>';
    var colorTxt = v ? (fxColorText(v) || '—') : '—';
    var spec = v ? (String(v.spec || v.model || '').trim() || '—') : '—';
    var memo = [x.spaceKo, x.group].filter(Boolean).join(' ');
    var open = state.slotMenu === pkey;
    var menu = open ? '<div class="pcft-menu">'
      + '<button type="button" data-act="slot-rename" data-space="' + esc(x.spaceKey) + '" data-item="' + esc(x.itemKey) + '">이름 바꾸기</button>'
      + (v ? '<button type="button" data-act="fin-multi" data-space="' + esc(x.spaceKey) + '" data-item="' + esc(x.itemKey) + '">다른 항목에도 넣기</button>' : '')
      + '<button type="button" class="del" data-act="slot-del" data-space="' + esc(x.spaceKey) + '" data-item="' + esc(x.itemKey) + '">이 항목 숨기기</button></div>' : '';
    var chk = '<button type="button" class="pcft-chk' + (picked ? ' on' : '') + '"'
      + ' data-act="fxp-pick" data-space="' + esc(x.spaceKey) + '" data-id="' + esc(x.itemKey) + '" aria-pressed="' + (picked ? 'true' : 'false') + '"'
      + ' aria-label="' + esc(x.label) + ' 선택">' + (picked ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12.5 4.5 4.5L19 7"/></svg>' : '') + '</button>';
    return '<div class="pcft-row' + (picked ? ' on' : '') + (v ? '' : ' is-empty') + '">'
      + '<span class="pcft-c">' + chk + '</span>'
      + '<span class="pcft-img">' + thumb + '</span>'
      + '<span class="pcft-item"><b>' + esc(x.label) + '</b></span>'
      + '<span class="pcft-brand">' + (v && v.brand ? '<em class="pcft-badge">' + esc(v.brand) + '</em>' : '<em class="pcft-badge none">—</em>') + '</span>'
      + '<span class="pcft-model">' + esc(pcFinValueText(v) || '—') + '</span>'
      + '<span class="pcft-color">' + sw + '<small>' + esc(colorTxt) + '</small></span>'
      + '<span class="pcft-spec">' + esc(spec) + '</span>'
      + '<span class="pcft-memo">' + esc(memo) + '</span>'
      + '<span class="pcft-st">' + (st === 'fixed'
          ? '<em class="pcft-pill on">' + fxS('check') + '선택됨</em>'
          : (st === 'todo' ? '<em class="pcft-pill todo">' + fxS('circle') + '미정</em>' : '<em class="pcft-pill">' + fxS('circle') + '미선택</em>')) + '</span>'
      + '<span class="pcft-act">'
      +   '<button type="button" class="pcft-ed" data-act="mat-open" data-space="' + esc(x.spaceKey) + '" data-item="' + esc(x.itemKey) + '" aria-label="' + esc(x.label) + ' 수정">' + PC_ICO.edit + '</button>'
      +   '<button type="button" class="pcft-more' + (open ? ' on' : '') + '" data-act="slot-menu" data-space="' + esc(x.spaceKey) + '" data-item="' + esc(x.itemKey) + '" aria-label="더보기">' + PC_ICO.dots + '</button>'
      +   menu + '</span></div>';
  }).join('');
  if (!body) body = '<div class="pcft-none">조건에 맞는 자재가 없습니다.</div>';
  return '<div class="pcft">' + bar
    + '<div class="pcft-wrap"><div class="pcft-head"><span></span><span>이미지</span><span>항목명</span><span>브랜드</span><span>제품명</span><span>색상</span><span>규격</span><span>비고</span><span>상태</span><span></span></div>'
    + body + '</div>'
    + '<div class="pcft-foot"><button type="button" class="pcft-add" data-act="fin-add-slot" data-space="' + esc(sp.key) + '">' + PC_ICO.plus + ' 자재 추가</button>'
    +   '<em>선택 ' + rows.filter(function(x){ return fxStatusOf(x) === 'fixed'; }).length + '건 / 총 ' + rows.length + '건</em></div>'
    + '</div>';
}

/* 화면에 PC 셸을 붙이고 상태를 맞춘다 — render() 끝에서 부른다. */
function pcAfterRender(){
  if (PARTNER_MODE || CLIENT_MODE || !state.canEdit) return;
  pcEnsureShell();
  pcSyncShell();
  pcBind();
  document.body.classList.toggle('pc-fin-table', state.tab === 'finish' && pcFinTableOn());
}

/* v40.45 — 모바일 홈 `오늘의 팀 일정` 한 줄(있을 때만). 폰 한 화면을 크게 밀지 않도록 1줄로 접는다. */
function pcMobileTeamLineHTML(){
  var list = (typeof teamEventsList === 'function') ? teamEventsList() : [];
  if (!list.length) return '';
  var today = todayStr();
  var rows = pcTeamEventsOn(today);
  if (!rows.length) return '';
  var txt = rows.slice(0, 3).map(function(t){
    return (t.time !== '종일' ? t.time + ' ' : '') + String(t.ev.title || '');
  }).join(' · ') + (rows.length > 3 ? ' 외 ' + (rows.length - 3) : '');
  var c0 = rows[0].color;
  return '<button type="button" class="hm2-notice pc-tmline" data-act="tab" data-tab="team" style="--tc:' + esc(c0) + '">'
    + '<span class="hm2-nic" aria-hidden="true">' + PC_ICO.cal + '</span>'
    + '<b class="hm2-nk">팀 일정</b><i class="hm2-nsep" aria-hidden="true"></i>'
    + '<span class="hm2-nt">' + esc(txt) + '</span>'
    + '<span class="hm2-chev" aria-hidden="true">›</span></button>';
}
