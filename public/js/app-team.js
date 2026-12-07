/* 오하우 현장공정표 — 팀 캘린더 · 사내 신청서 (v39.85)
   회사 사람들의 일정(연차·병가·경조사·회의·실측·외근 …)을 한 달력에 모은다.
   연차신청서 · 병가 · 경조사는 신청하면 같은 기간의 달력 일정이 서버에서 함께 만들어지고,
   수정 · 반려 · 삭제할 때도 그 일정이 같이 정리된다.
   색은 크림·에스프레소(#5D4730) 톤, 아이콘은 1.6px 라인 SVG — 이모지는 쓰지 않는다. */

var TEAM_LABEL_DEFS = [
  { name: '연차/휴무', color: '#4A6C8C' },
  { name: '회의', color: '#5D4730' },
  { name: '실측/미팅', color: '#7A6A3A' },
  { name: '외근/본사', color: '#4F6E5A' },
  { name: '인증/행사', color: '#9A7B4F' },
  { name: '현장/AS', color: '#8E6B58' },
  { name: '병가', color: '#A2604F' },
  { name: '경조사', color: '#7C6A9A' },
  { name: '기타', color: '#8B8578' }
];

var TEAM_REQ_META = {
  leave: { label: '연차신청서', short: '연차', icon: 'leave', color: '#4A6C8C', sub: '연차 · 반차 · 공가' },
  sick: { label: '병가', short: '병가', icon: 'sick', color: '#A2604F', sub: '병가 신청과 처리 상태' },
  family: { label: '경조사', short: '경조사', icon: 'family', color: '#7C6A9A', sub: '경조사 신청과 처리 상태' }
};
var TEAM_LEAVE_TYPES = ['연차', '반차-오전', '반차-오후', '공가'];
var TEAM_FAMILY_TYPES = ['결혼', '조의', '출산', '돌잔치', '기타'];
var TEAM_FAMILY_SUBJECTS = ['본인', '배우자', '부모', '자녀', '형제자매', '조부모', '기타'];
var TEAM_STATUS_LABEL = { waiting: '대기', approved: '승인', rejected: '반려' };
var TEAM_X = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>';

function teamEventsList(){ return Array.isArray(state.teamEvents) ? state.teamEvents : []; }
function teamMembersList(){ return Array.isArray(state.teamMembers) ? state.teamMembers : []; }
function teamRequestsList(){ return Array.isArray(state.teamRequests) ? state.teamRequests : []; }
function teamCustomLabels(){ return Array.isArray(state.teamLabels) ? state.teamLabels : []; }

function teamLabelColorOf(name){
  for (var i = 0; i < TEAM_LABEL_DEFS.length; i++) if (TEAM_LABEL_DEFS[i].name === name) return TEAM_LABEL_DEFS[i].color;
  var custom = teamCustomLabels();
  for (var j = 0; j < custom.length; j++) if (custom[j].name === name) return custom[j].color || '#8B8578';
  return '#8B8578';
}
function teamLabelsAll(){
  var out = TEAM_LABEL_DEFS.slice();
  var custom = teamCustomLabels();
  for (var i = 0; i < custom.length; i++){
    var seen = false;
    for (var j = 0; j < out.length; j++) if (out[j].name === custom[i].name){ seen = true; break; }
    if (!seen && custom[i].name) out.push({ name: custom[i].name, color: custom[i].color || '#8B8578', id: custom[i].id });
  }
  return out;
}
function teamEventColor(ev){
  if (ev && ev.color) return ev.color;
  return teamLabelColorOf(ev && ev.label);
}
function teamMemberNames(){
  var out = [];
  var list = teamMembersList();
  for (var i = 0; i < list.length; i++) if (list[i].name && out.indexOf(list[i].name) < 0) out.push(list[i].name);
  /* 거래처 · 담당자도 참석자로 고를 수 있다(서버 장부는 건드리지 않고 이름만 쓴다). */
  if (typeof contactsList === 'function'){
    var cs = contactsList();
    for (var j = 0; j < cs.length && out.length < 60; j++){
      var nm = String(cs[j].name || '').trim();
      if (nm && out.indexOf(nm) < 0) out.push(nm);
    }
  }
  return out;
}
function teamInitial(name){ return String(name || '').trim().slice(0, 1) || '?'; }
function teamAvatarHTML(name, color){
  return '<span class="tm-av" style="--mc:' + esc(color || '#8B8578') + '">' + esc(teamInitial(name)) + '</span>';
}
function teamMemberColor(name){
  var list = teamMembersList();
  for (var i = 0; i < list.length; i++) if (list[i].name === name && list[i].color) return list[i].color;
  /* 저장된 색이 없으면 이름으로 고정된 색을 고른다(같은 사람은 늘 같은 색). */
  var palette = ['#5D4730', '#4A6C8C', '#4F6E5A', '#7C6A9A', '#8E6B58', '#7A6A3A', '#A2604F', '#9A7B4F'];
  var h = 0, s = String(name || '');
  for (var j = 0; j < s.length; j++) h = (h * 31 + s.charCodeAt(j)) & 0xffff;
  return palette[h % palette.length] || '#8B8578';
}

/* ---------- 날짜 ---------- */
function teamAnchor(){
  if (state.teamMonth && /^\d{4}-\d{2}$/.test(String(state.teamMonth))){
    var p = String(state.teamMonth).split('-').map(Number);
    var d = new Date(p[0], p[1] - 1, 1);
    if (!isNaN(d.getTime())) return d;
  }
  var t = new Date();
  return new Date(t.getFullYear(), t.getMonth(), 1);
}
function teamSelDate(){
  var anchor = teamAnchor(), am = fmtDate(anchor).slice(0, 7), today = todayStr();
  if (state.teamSel && String(state.teamSel).slice(0, 7) === am) return state.teamSel;
  return today.slice(0, 7) === am ? today : fmtDate(anchor);
}
function teamDay(s){ return String(s || '').slice(0, 10); }
function teamFmtDay(s){
  var d = toDate(teamDay(s));
  if (!d) return '';
  return (d.getMonth() + 1) + '.' + pad2(d.getDate()) + ' (' + CAL_WD[d.getDay()] + ')';
}
function teamRange(ev){
  var a = teamDay(ev && ev.start), b = teamDay(ev && ev.end) || a;
  if (!a) return { a: '', b: '' };
  if (b < a){ var t = a; a = b; b = t; }
  return { a: a, b: b };
}
function teamPeriodText(ev){
  var r = teamRange(ev);
  if (!r.a) return '기간 미정';
  var at = String(ev.start || '').length > 10 ? String(ev.start).slice(11, 16) : '';
  var bt = String(ev.end || '').length > 10 ? String(ev.end).slice(11, 16) : '';
  if (ev.allDay !== false){
    return teamFmtDay(r.a) + (r.b !== r.a ? ' – ' + teamFmtDay(r.b) : '') + ' · ' + durDays(r.a, r.b) + '일';
  }
  if (r.a === r.b) return teamFmtDay(r.a) + ' ' + at + (bt ? ' – ' + bt : '');
  return teamFmtDay(r.a) + ' ' + at + ' – ' + teamFmtDay(r.b) + ' ' + bt;
}

function teamFilterPass(ev){
  if (state.teamMemberFilter !== 'all'){
    var mem = ev.members || [];
    if (mem.indexOf(state.teamMemberFilter) < 0) return false;
  }
  if (state.teamLabelFilter !== 'all' && ev.label !== state.teamLabelFilter) return false;
  return true;
}
function teamMonthItems(anchor){
  var from = fmtDate(new Date(anchor.getFullYear(), anchor.getMonth(), 1));
  var to = fmtDate(new Date(anchor.getFullYear(), anchor.getMonth() + 1, 0));
  var out = [];
  var list = teamEventsList();
  for (var i = 0; i < list.length; i++){
    var ev = list[i];
    if (!teamFilterPass(ev)) continue;
    var r = teamRange(ev);
    if (!r.a || r.b < from || r.a > to) continue;
    out.push({ ev: ev, a: r.a, b: r.b });
  }
  out.sort(function(x, y){
    if (x.a !== y.a) return x.a < y.a ? -1 : 1;
    return String(x.ev.title).localeCompare(String(y.ev.title));
  });
  return out;
}

/* `현장 일정` 토글 — 전체일정의 공정을 같은 달력에 회색 막대로 겹쳐 본다(기본은 꺼짐).
   팀 일정이 중심이고, 현장 공정은 눌렀을 때 그 현장 공정표로 이동하는 참고용이다. */
function teamSiteItems(anchor){
  var out = [];
  if (!state.teamShowSites) return out;
  var from = fmtDate(new Date(anchor.getFullYear(), anchor.getMonth(), 1));
  var to = fmtDate(new Date(anchor.getFullYear(), anchor.getMonth() + 1, 0));
  for (var i = 0; i < state.sites.length; i++){
    var s = state.sites[i];
    var tasks = loadTasks(s.id) || [];
    for (var j = 0; j < tasks.length; j++){
      var t = tasks[j] || {};
      var a = t.start || t.end, b = t.end || t.start;
      if (!a || !b) continue;
      if (b < a){ var tmp = a; a = b; b = tmp; }
      if (b < from || a > to) continue;
      if (state.teamLabelFilter !== 'all') continue;
      if (state.teamMemberFilter !== 'all'){
        var who = String(t.workerName || t.assignee || '');
        if (who !== state.teamMemberFilter) continue;
      }
      out.push({ a: a, b: b, ev: {
        id: 'site:' + s.id + ':' + t.id, title: teamSiteShort(s.name) + ' · ' + (t.name || '공정'), label: '현장',
        color: '#A99E8E', allDay: true, start: a, end: b, members: t.workerName ? [t.workerName] : [],
        _site: s.id, _task: t.id
      } });
    }
  }
  return out;
}
function teamCalendarItems(anchor){
  return teamMonthItems(anchor).concat(teamSiteItems(anchor));
}
/* 현장 이름은 첫 낱말만 — 좁은 달력 칸에서 `미사강변 · 철거`처럼 읽히게. */
function teamSiteShort(name){
  var p = String(name || '').trim().split(/\s+/);
  return p[0] || '현장';
}
function teamCounts(anchor){
  var items = teamMonthItems(anchor);
  var today = todayStr(), pending = 0, todayN = 0;
  var list = teamRequestsList();
  for (var i = 0; i < list.length; i++) if (list[i].status === 'waiting') pending++;
  for (var j = 0; j < items.length; j++) if (items[j].a <= today && today <= items[j].b) todayN++;
  return { month: items.length, today: todayN, pending: pending };
}

/* ---------- 화면: 팀 캘린더 ---------- */
function renderTeamView(view){
  if (!state.canEdit || PARTNER_MODE || CLIENT_MODE){
    view.innerHTML = '<div class="empty"><h2>관리자만 볼 수 있어요</h2></div>';
    return;
  }
  if (state.teamMemberFilter !== 'all' && teamMemberNames().indexOf(state.teamMemberFilter) < 0) state.teamMemberFilter = 'all';
  var anchor = teamAnchor();
  var c = teamCounts(anchor);
  /* v39.87 — 머리말 인원은 필터 칩과 같은 목록(teamMemberNames: 등록 팀원 + 거래처 담당자)에서 센다.
     예전에는 등록 팀원 수만 세서 `팀원 0명`인데 칩에는 담당자 3명이 뜨는 불일치가 있었다. */
  var peopleN = teamMemberNames().length;
  var html = '<section class="tm">'
    + '<div class="tm-head">'
    +   '<div><h2>팀 캘린더</h2><p>팀원 ' + peopleN + '명 · 이번 달 일정 ' + c.month + '건'
    +     (c.pending ? ' · 승인 대기 ' + c.pending + '건' : '') + '</p></div>'
    +   '<div class="tm-seg" role="group" aria-label="보기 방식">'
    +     '<button type="button" data-act="team-view" data-view="month" class="' + (state.teamView === 'list' ? '' : 'on') + '">일정</button>'
    +     '<button type="button" data-act="team-view" data-view="list" class="' + (state.teamView === 'list' ? 'on' : '') + '">리스트</button>'
    +   '</div>'
    + '</div>'
    + teamFilterBarHTML()
    + '<div class="tm-cal">'
    +   '<div class="cal-head">'
    +     '<button type="button" class="cal-nav" data-act="team-nav" data-dir="-1" aria-label="이전 달">‹</button>'
    +     '<span class="cal-title">' + anchor.getFullYear() + '년 ' + (anchor.getMonth() + 1) + '월</span>'
    +     '<button type="button" class="cal-nav" data-act="team-nav" data-dir="1" aria-label="다음 달">›</button>'
    +     '<button type="button" class="cal-today" data-act="team-today">오늘</button>'
    +     '<button type="button" class="tm-add" data-act="team-event-new"><span class="tm-add-ic" aria-hidden="true">' + (UI_ICON.plus || '') + '</span>일정</button>'
    +   '</div>'
    +   (state.teamView === 'list' ? teamListHTML(anchor) : teamMonthHTML(anchor))
    + '</div>'
    + '<div class="tm-foot">'
    +   '<button type="button" class="tm-link" data-act="team-members-open">팀원 관리</button>'
    +   (c.pending ? '<button type="button" class="tm-link" data-act="team-req-open" data-req="leave">승인 대기 ' + c.pending + '건</button>' : '')
    + '</div>'
    + '</section>';
  paintView(view, html);
}

function teamFilterBarHTML(){
  var names = teamMemberNames();
  var chips = '<button type="button" class="tm-fchip' + (state.teamMemberFilter === 'all' ? ' on' : '') + '" data-act="team-filter-member" data-name="all">전체</button>';
  for (var i = 0; i < names.length; i++){
    var nm = names[i];
    chips += '<button type="button" class="tm-fchip' + (state.teamMemberFilter === nm ? ' on' : '') + '" data-act="team-filter-member" data-name="' + esc(nm) + '">'
      + teamAvatarHTML(nm, teamMemberColor(nm)) + esc(nm) + '</button>';
  }
  var labels = teamLabelsAll();
  var lchips = '<button type="button" class="tm-fchip' + (state.teamLabelFilter === 'all' ? ' on' : '') + '" data-act="team-filter-label" data-label="all">전체 라벨</button>';
  for (var j = 0; j < labels.length; j++){
    var lb = labels[j];
    lchips += '<button type="button" class="tm-fchip' + (state.teamLabelFilter === lb.name ? ' on' : '') + '" data-act="team-filter-label" data-label="' + esc(lb.name) + '">'
      + '<i class="tm-fdot" style="--sc:' + esc(lb.color) + '"></i>' + esc(lb.name) + '</button>';
  }
  return '<div class="tm-filters">'
    + '<div class="tm-frow" role="group" aria-label="팀원 필터">' + chips + '</div>'
    + '<div class="tm-frow" role="group" aria-label="라벨 필터">' + lchips
    +   '<button type="button" class="tm-fchip site' + (state.teamShowSites ? ' on' : '') + '" data-act="team-toggle-sites">'
    +     '<i class="tm-fdot" style="--sc:#A99E8E"></i>현장 일정</button>'
    + '</div>'
    + '</div>';
}

function teamBarHTML(sg, weekStart, weekEnd){
  var ev = sg.ev;
  var color = teamEventColor(ev);
  var cells = '';
  var title = ev.title || '';
  for (var i = 0; i < sg.span; i++){
    cells += '<span class="cal-span-c' + (i > 0 ? ' is-cont' : '') + '"><b>' + esc(title) + '</b></span>';
  }
  var tip = title + ' · ' + teamPeriodText(ev) + (ev.members && ev.members.length ? ' · ' + ev.members.join(', ') : '')
    + (ev.requestId ? ' · ' + (TEAM_STATUS_LABEL[ev.reqStatus] || '') : '');
  return '<button type="button" class="cal-span tm-span' + (ev._site ? ' site' : '') + (sg.span === 1 ? ' one' : '')
    + (sg.contL ? ' cont-l' : '') + (sg.contR ? ' cont-r' : '')
    + (ev.requestId ? ' req' : '') + (ev.reqStatus === 'waiting' ? ' pending' : '')
    + '" style="grid-column:' + (sg.sCol + 1) + ' / span ' + sg.span + ';grid-row:' + (sg.lane + 1) + ';--cols:' + sg.span + ';--sc:' + esc(color) + '"'
    + (ev._site ? ' data-act="team-site" data-site="' + esc(ev._site) + '" data-task="' + esc(ev._task || '') + '"' : ' data-act="team-event" data-id="' + esc(ev.id) + '"')
    + ' title="' + esc(tip) + '">' + cells + '</button>';
}

function teamMonthHTML(anchor){
  var y = anchor.getFullYear(), m = anchor.getMonth();
  var days = new Date(y, m + 1, 0).getDate();
  var lead = new Date(y, m, 1).getDay();
  var weeks = Math.ceil((lead + days) / 7);
  var items = teamCalendarItems(anchor);
  var sel = state.teamSel;
  var today = todayStr();

  var html = '<div class="cal-wd-row">';
  for (var w = 0; w < 7; w++) html += '<span class="cal-w' + (w === 0 ? ' sun' : (w === 6 ? ' sat' : '')) + '">' + CAL_WD[w] + '</span>';
  html += '</div><div class="cal-weeks">';

  for (var wk = 0; wk < weeks; wk++){
    var dates = [], wStart = null, wEnd = null, cellsHTML = '';
    for (var c = 0; c < 7; c++){
      var n = wk * 7 + c - lead + 1;
      if (n >= 1 && n <= days){
        var d = new Date(y, m, n), ds = fmtDate(d);
        dates.push(ds);
        if (!wStart) wStart = ds;
        wEnd = ds;
        var wd = d.getDay(), hol = holidayName(ds);
        var cls = 'cal-d' + (wd === 0 ? ' sun' : (wd === 6 ? ' sat' : '')) + (hol ? ' hol' : '')
          + (ds === today ? ' today' : '') + (ds === sel ? ' sel' : '');
        var label = (m + 1) + '월 ' + n + '일 ' + CAL_WD[wd] + '요일' + (hol ? ' ' + hol : '');
        cellsHTML += '<button type="button" class="' + cls + '" data-act="team-day" data-date="' + ds + '"'
          + ' title="' + esc(label) + '" aria-label="' + esc(label) + '">'
          + '<span class="dn">' + n + '</span>'
          + (hol ? '<span class="cal-hol">' + esc(hol) + '</span>' : '')
          + '</button>';
      } else {
        dates.push(null);
        cellsHTML += '<span class="cal-d out" aria-hidden="true"></span>';
      }
    }

    var segs = [];
    if (wStart && wEnd){
      for (var k = 0; k < items.length; k++){
        var it = items[k];
        if (it.a > wEnd || it.b < wStart) continue;
        var sDate = it.a < wStart ? wStart : it.a;
        var eDate = it.b > wEnd ? wEnd : it.b;
        var sCol = dates.indexOf(sDate), eCol = dates.indexOf(eDate);
        if (sCol < 0 || eCol < 0 || eCol < sCol) continue;
        segs.push({ ev: it.ev, sCol: sCol, eCol: eCol, span: eCol - sCol + 1, contL: it.a < wStart, contR: it.b > wEnd });
      }
      segs.sort(function(x, z){
        if (x.sCol !== z.sCol) return x.sCol - z.sCol;
        /* 팀 일정이 위, 현장 일정은 아래 줄로 — 현장 일정이 팀 일정을 가리지 않게. */
        if (!!x.ev._site !== !!z.ev._site) return x.ev._site ? 1 : -1;
        return z.span - x.span;
      });
    }
    var laneEnds = [], bars = '', hidden = 0, MAXLANE = 5, siteLanes = 0;
    for (var q = 0; q < segs.length; q++){
      var sg = segs[q], lane = -1;
      for (var li = 0; li < laneEnds.length; li++) if (laneEnds[li] < sg.sCol){ lane = li; break; }
      if (lane < 0){ lane = laneEnds.length; laneEnds.push(-1); }
      laneEnds[lane] = sg.eCol;
      if (sg.ev._site){
        if (siteLanes >= 2 || lane >= MAXLANE){ hidden++; continue; }
        siteLanes++;
      } else if (lane >= MAXLANE){ hidden++; continue; }
      sg.lane = lane;
      bars += teamBarHTML(sg, wStart, wEnd);
    }
    if (hidden){
      bars += '<button type="button" class="tm-more" data-act="team-view" data-view="list"><b>+' + hidden + '건 더</b></button>';
    }

    html += '<div class="cal-week' + (bars ? ' has-bars' : '') + '">'
      + '<div class="cal-week-days">' + cellsHTML + '</div>'
      + (bars ? '<div class="cal-week-bars">' + bars + '</div>' : '')
      + '</div>';
  }
  return html + '</div>';
}

function teamListHTML(anchor){
  var items = teamCalendarItems(anchor);
  if (!items.length) return '<p class="tm-empty">이 달에는 일정이 없어요.<br>날짜를 눌러 첫 일정을 넣어 보세요.</p>';
  var html = '<div class="tm-list">';
  var last = '';
  for (var i = 0; i < items.length; i++){
    var it = items[i], ev = it.ev;
    if (it.a !== last){
      var d = toDate(it.a);
      html += '<div class="tm-lhead' + (d && d.getDay() === 0 ? ' sun' : '') + (d && d.getDay() === 6 ? ' sat' : '') + '">'
        + '<b>' + (d ? (d.getMonth() + 1) + '월 ' + d.getDate() + '일' : '') + '</b>'
        + '<span>' + (d ? CAL_WD[d.getDay()] + '요일' : '') + (holidayName(it.a) ? ' · ' + esc(holidayName(it.a)) : '') + '</span></div>';
      last = it.a;
    }
    html += teamRowHTML(ev);
  }
  return html + '</div>';
}

function teamRowHTML(ev){
  var color = teamEventColor(ev);
  var mem = ev.members || [];
  var status = ev.requestId ? (TEAM_STATUS_LABEL[ev.reqStatus] || '') : '';
  var act = ev._site
    ? ' data-act="team-site" data-site="' + esc(ev._site) + '" data-task="' + esc(ev._task || '') + '"'
    : ' data-act="team-event" data-id="' + esc(ev.id) + '"';
  return '<button type="button" class="tm-row' + (ev._site ? ' site' : '') + '"' + act + '>'
    + '<i class="tm-dot" style="--sc:' + esc(color) + '"></i>'
    + '<span class="tm-row-main">'
    +   '<span class="tm-row-1"><b>' + esc(ev.title) + '</b>'
    +     '<em class="tm-lb" style="--sc:' + esc(color) + '">' + esc(ev.label || '') + '</em>'
    +     (status ? '<em class="tm-badge ' + esc(ev.reqStatus) + '">' + esc(status) + '</em>' : '')
    +   '</span>'
    +   '<span class="tm-row-2">' + esc(teamPeriodText(ev))
    +     (mem.length ? ' · ' + esc(mem.join(', ')) : '')
    +     (ev.place ? ' · ' + esc(ev.place) : '')
    +   '</span>'
    + '</span>'
    + '</button>';
}

/* ---------- 화면: 연차신청서 · 병가 · 경조사 ---------- */
function renderTeamRequestView(view, kind){
  var meta = TEAM_REQ_META[kind];
  if (!meta || !state.canEdit || PARTNER_MODE || CLIENT_MODE){
    view.innerHTML = '<div class="empty"><h2>관리자만 볼 수 있어요</h2></div>';
    return;
  }
  var all = teamRequestsList().filter(function(r){ return r.kind === kind; }).sort(function(a, b){
    if (a.start !== b.start) return a.start < b.start ? 1 : -1;
    return String(b.createdAt).localeCompare(String(a.createdAt));
  });
  var counts = { waiting: 0, approved: 0, rejected: 0 };
  for (var i = 0; i < all.length; i++) if (counts[all[i].status] !== undefined) counts[all[i].status]++;
  var filter = state.teamReqStatusFilter;
  var rows = all.filter(function(r){ return filter === 'all' || r.status === filter; });

  var filters = '<div class="tm-frow tm-reqfilter">'
    + '<button type="button" class="tm-fchip' + (filter === 'all' ? ' on' : '') + '" data-act="team-req-filter" data-status="all">전체 ' + all.length + '</button>'
    + '<button type="button" class="tm-fchip' + (filter === 'waiting' ? ' on' : '') + '" data-act="team-req-filter" data-status="waiting">대기 ' + counts.waiting + '</button>'
    + '<button type="button" class="tm-fchip' + (filter === 'approved' ? ' on' : '') + '" data-act="team-req-filter" data-status="approved">승인 ' + counts.approved + '</button>'
    + '<button type="button" class="tm-fchip' + (filter === 'rejected' ? ' on' : '') + '" data-act="team-req-filter" data-status="rejected">반려 ' + counts.rejected + '</button>'
    + '</div>';

  var listHTML = rows.length ? rows.map(function(r){ return teamReqRowHTML(r); }).join('')
    : '<p class="tm-empty">' + (all.length ? '이 상태의 신청이 없어요.' : '아직 신청 내역이 없어요.<br>아래 버튼으로 첫 신청서를 올려 보세요.') + '</p>';

  var html = '<section class="tm">'
    + '<div class="tm-head">'
    +   '<div><h2><span class="tm-hic" aria-hidden="true">' + (UI_ICON[meta.icon] || '') + '</span>' + meta.label + '</h2>'
    +     '<p>' + meta.sub + ' · ' + (counts.waiting ? '대기 ' + counts.waiting + '건' : '대기 없음') + '</p></div>'
    +   '<button type="button" class="tm-add" data-act="team-req-new" data-req="' + esc(kind) + '">'
    +     '<span class="tm-add-ic" aria-hidden="true">' + (UI_ICON.plus || '') + '</span>신청서</button>'
    + '</div>'
    + filters
    + '<div class="tm-reqlist">' + listHTML + '</div>'
    + '<div class="tm-foot"><button type="button" class="tm-link" data-act="team-open">팀 캘린더에서 보기</button></div>'
    + '</section>';
  paintView(view, html);
}

function teamReqTitle(r){
  if (r.kind === 'sick') return r.memberName + ' 병가';
  if (r.kind === 'family') return r.memberName + ' 경조사 · ' + r.subtype + (r.subject ? ' (' + r.subject + ')' : '');
  return r.memberName + ' ' + (r.subtype || '연차');
}
function teamReqRowHTML(r){
  var color = r.kind === 'leave' ? '#4A6C8C' : (r.kind === 'sick' ? '#A2604F' : '#7C6A9A');
  var status = TEAM_STATUS_LABEL[r.status] || '대기';
  var period = teamFmtDay(r.start) + (r.end !== r.start ? ' – ' + teamFmtDay(r.end) : '') + ' · ' + durDays(r.start, r.end) + '일';
  var note = r.kind === 'leave' ? (r.handover ? '인수인계: ' + r.handover : (r.reason || ''))
    : (r.kind === 'sick' ? r.reason : [r.reason, r.memo].filter(Boolean).join(' · '));
  var main = r.kind === 'family'
    ? '<b>경조사 · ' + esc(r.subject || '본인') + '</b><span>' + esc(period) + '</span>'
    : '<b>' + esc(period) + '</b>';
  return '<div class="tm-req" data-id="' + esc(r.id) + '">'
    + '<div class="tm-req-top">'
    +   '<span class="tm-req-who">' + teamAvatarHTML(r.memberName, teamMemberColor(r.memberName)) + '<b>' + esc(r.memberName) + '</b></span>'
    +   '<em class="tm-lb" style="--sc:' + color + '">' + esc(r.subtype || TEAM_REQ_META[r.kind].short) + '</em>'
    +   '<em class="tm-badge ' + esc(r.status) + '">' + esc(status) + '</em>'
    + '</div>'
    + '<div class="tm-req-main">' + main + '</div>'
    + (note ? '<div class="tm-req-note">' + esc(note) + '</div>' : '')
    + '<div class="tm-req-foot">'
    +   '<div class="tm-seg tm-statusseg" role="group" aria-label="처리 상태">'
    +     ['waiting', 'approved', 'rejected'].map(function(st){
            return '<button type="button" class="' + (r.status === st ? 'on ' + st : '') + '" data-act="team-req-status" data-id="' + esc(r.id) + '" data-status="' + st + '">' + TEAM_STATUS_LABEL[st] + '</button>';
          }).join('')
    +   '</div>'
    +   '<div class="tm-req-tools">'
    +     '<button type="button" data-act="team-req-edit" data-id="' + esc(r.id) + '">수정</button>'
    +     '<button type="button" data-act="team-req-del" data-id="' + esc(r.id) + '"' + (state.teamReqDelAsk === r.id ? ' class="ask"' : '') + '>' + (state.teamReqDelAsk === r.id ? '정말 삭제' : '삭제') + '</button>'
    +   '</div>'
    + '</div>'
    + '</div>';
}

/* ---------- 시트(바텀) ---------- */
function teamSheetHost(){
  var ov = document.getElementById('teamSheetOverlay');
  if (ov) return ov;
  ov = document.createElement('div');
  ov.id = 'teamSheetOverlay';
  ov.className = 'overlay';
  ov.hidden = true;
  document.body.appendChild(ov);
  return ov;
}
function openTeamSheet(cfg){
  state.teamSheet = cfg;
  paintTeamSheet();
}
function paintTeamSheet(){
  var ov = teamSheetHost();
  var s = state.teamSheet;
  if (!s){
    ov.hidden = true;
    ov.innerHTML = '';
    document.body.classList.remove('modal-open');
    return;
  }
  ov.innerHTML = teamSheetInnerHTML(s);
  ov.hidden = false;
  document.body.classList.add('modal-open');
}
function closeTeamSheet(){
  state.teamSheet = null;
  var ov = document.getElementById('teamSheetOverlay');
  if (ov){ ov.hidden = true; ov.innerHTML = ''; }
  document.body.classList.remove('modal-open');
}
/* 입력 중인 값을 시트를 다시 그리기 전에 초안으로 옮긴다(포커스·글자가 날아가지 않게). */
function teamSheetSync(){
  var s = state.teamSheet;
  var ov = document.getElementById('teamSheetOverlay');
  if (!s || !ov) return;
  var fields = ov.querySelectorAll('[data-field]');
  for (var i = 0; i < fields.length; i++){
    var el = fields[i], key = el.getAttribute('data-field');
    if (el.type === 'checkbox') s.draft[key] = el.checked === true;
    else s.draft[key] = el.value;
  }
}

function teamSheetHeadHTML(title, sub){
  return '<div class="tm-sh-head"><div><h2>' + esc(title) + '</h2>' + (sub ? '<p>' + esc(sub) + '</p>' : '') + '</div>'
    + '<button type="button" class="tm-sh-x" data-act="team-sheet-close" aria-label="닫기">' + TEAM_X + '</button></div>';
}
/* 시트 머리말 — 초안(날짜·시각) 그대로 보여 준다. */
function teamDraftWhenText(d){
  if (!d || !d.startDate) return '';
  var a = teamFmtDay(d.startDate), b = teamFmtDay(d.endDate || d.startDate);
  if (d.allDay !== false) return a + (d.endDate && d.endDate !== d.startDate ? ' – ' + b : '') + ' · 종일';
  if (!d.endDate || d.endDate === d.startDate) return a + ' ' + (d.startTime || '') + (d.endTime ? ' – ' + d.endTime : '');
  return a + ' ' + (d.startTime || '') + ' – ' + b + ' ' + (d.endTime || '');
}
function teamSheetInnerHTML(s){
  if (s.type === 'day') return teamDaySheetHTML(s);
  if (s.type === 'members') return teamMembersSheetHTML(s);
  if (s.type === 'request') return teamRequestSheetHTML(s);
  return teamEventSheetHTML(s);
}

function teamDaySheetHTML(s){
  var d = toDate(s.date);
  var hol = holidayName(s.date);
  var items = [];
  for (var i = 0; i < teamEventsList().length; i++){
    var ev = teamEventsList()[i], r = teamRange(ev);
    if (!r.a) continue;
    if (r.a <= s.date && s.date <= r.b) items.push(ev);
  }
  var rows = items.length ? items.map(function(ev){ return teamRowHTML(ev); }).join('')
    : '<p class="tm-empty sm">이 날은 일정이 없어요.</p>';
  return '<div class="sheet tm-sheet">'
    + '<div class="grab"></div>'
    + teamSheetHeadHTML((d ? (d.getMonth() + 1) + '월 ' + d.getDate() + '일 ' : '') + (d ? CAL_WD[d.getDay()] + '요일' : '') + (hol ? ' · ' + hol : ''),
        items.length ? '일정 ' + items.length + '건' : '일정 없음')
    + '<div class="tm-list tm-daysheet">' + rows + '</div>'
    + '<div class="tm-sh-actions">'
    +   '<button type="button" class="btn primary" data-act="team-event-new" data-date="' + esc(s.date) + '">+ 일정 추가</button>'
    + '</div>'
    + '</div>';
}

function teamMembersSheetHTML(s){
  var list = teamMembersList();
  var rows = list.length ? list.map(function(m){
    return '<div class="tm-mrow">' + teamAvatarHTML(m.name, m.color || '#8B8578')
      + '<span class="tm-mrow-main"><b>' + esc(m.name) + '</b>'
      + (m.role || m.phone ? '<span>' + esc([m.role, m.phone].filter(Boolean).join(' · ')) + '</span>' : '')
      + '</span>'
      + '<button type="button" class="tm-mrow-x" data-act="team-member-del" data-id="' + esc(m.id) + '">삭제</button>'
      + '</div>';
  }).join('') : '<p class="tm-empty sm">아직 등록한 팀원이 없어요.<br>이름을 넣으면 일정·신청서에서 고를 수 있어요.</p>';
  return '<div class="sheet tm-sheet">'
    + '<div class="grab"></div>'
    + teamSheetHeadHTML('팀원 관리', '일정과 신청서의 담당자 · 신청자로 쓰입니다')
    + '<div class="tm-mlist">' + rows + '</div>'
    + '<div class="tm-addrow">'
    +   '<input data-field="mName" value="' + esc(s.draft.mName || '') + '" placeholder="이름" maxlength="20">'
    +   '<input data-field="mRole" value="' + esc(s.draft.mRole || '') + '" placeholder="직책 (선택)" maxlength="20">'
    +   '<button type="button" class="tm-mini primary" data-act="team-member-add">추가</button>'
    + '</div>'
    + '</div>';
}

function teamEventSheetHTML(s){
  var d = s.draft;
  var linked = !!s.linked;
  var labels = teamLabelsAll();
  var labelChips = labels.map(function(lb){
    return '<button type="button" class="tm-lchip' + (d.label === lb.name ? ' on' : '') + '" style="--sc:' + esc(lb.color) + '"'
      + ' data-act="team-sheet-label" data-label="' + esc(lb.name) + '">' + esc(lb.name) + '</button>';
  }).join('');

  var memberChips = '';
  var names = teamMemberNames();
  for (var i = 0; i < names.length; i++){
    var nm = names[i], on = (d.members || []).indexOf(nm) >= 0;
    memberChips += '<button type="button" class="tm-mchip' + (on ? ' on' : '') + '"' + (linked ? ' disabled aria-disabled="true"' : '') + ' data-act="team-sheet-member" data-name="' + esc(nm) + '">'
      + teamAvatarHTML(nm, teamMemberColor(nm)) + esc(nm) + '</button>';
  }

  var todos = (d.todos || []).map(function(t){
    return '<div class="tm-todo' + (t.done ? ' done' : '') + '">'
      + '<button type="button" class="tm-tcheck" data-act="team-sheet-todo" data-id="' + esc(t.id) + '" aria-label="완료 표시">'
      +   (t.done ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12.5 4.5 4.5L19 7"/></svg>' : '')
      + '</button>'
      + '<span class="tm-ttx">' + esc(t.text) + '</span>'
      + '<button type="button" class="tm-tdel" data-act="team-sheet-todo-del" data-id="' + esc(t.id) + '" aria-label="삭제">' + TEAM_X + '</button>'
      + '</div>';
  }).join('');

  /* 신청서와 연결된 일정은 기간·참석자를 신청서에서만 고친다 — 여기서 만질 수 있게 보이면
     고친 줄 알고 확인을 눌렀는데 조용히 버려진다. 기간은 머리말에 이미 나오므로 입력칸을 두지 않는다. */
  var dateFields = linked ? '' : d.allDay
    ? '<div class="tm-daterow">'
      + '<label class="tm-date"><span>시작</span><input type="date" data-field="startDate" value="' + esc(d.startDate) + '"></label>'
      + '<label class="tm-date"><span>종료</span><input type="date" data-field="endDate" value="' + esc(d.endDate) + '"></label>'
      + '</div>'
    : '<div class="tm-daterow two">'
      + '<label class="tm-date"><span>시작</span><input type="date" data-field="startDate" value="' + esc(d.startDate) + '"></label>'
      + '<label class="tm-time"><span>시각</span><input type="time" data-field="startTime" value="' + esc(d.startTime) + '"></label>'
      + '<label class="tm-date"><span>종료</span><input type="date" data-field="endDate" value="' + esc(d.endDate) + '"></label>'
      + '<label class="tm-time"><span>시각</span><input type="time" data-field="endTime" value="' + esc(d.endTime) + '"></label>'
      + '</div>';

  var linkedBox = linked
    ? '<div class="tm-linked"><b>' + esc(TEAM_REQ_META[s.reqKind || 'leave'].label) + ' · ' + esc(TEAM_STATUS_LABEL[s.reqStatus] || '') + '</b>'
      + '<p>신청서와 연결된 일정이에요. 내용·기간은 신청서에서 고칩니다.</p>'
      + '<button type="button" class="tm-mini" data-act="team-sheet-open-request" data-kind="' + esc(s.reqKind || '') + '" data-id="' + esc(s.requestId || '') + '">신청서 열기</button></div>'
    : '';

  return '<div class="sheet tm-sheet">'
    + '<div class="grab"></div>'
    + teamSheetHeadHTML(s.eventId ? '일정 수정' : '일정 추가', teamDraftWhenText(d))
    + linkedBox
    + (linked ? '' : '<label class="tm-fld"><span>제목</span><input data-field="title" value="' + esc(d.title || '') + '" placeholder="예: 주간회의" maxlength="60"></label>')
    + (linked ? '' : '<div class="tm-fblock"><div class="tm-flabel">라벨</div><div class="tm-lchips">' + labelChips + '</div>'
      + '<div class="tm-lnew"><input type="color" data-field="newLabelColor" value="' + esc(d.newLabelColor || '#8B8578') + '" aria-label="라벨 색">'
      + '<input data-field="newLabel" value="' + esc(d.newLabel || '') + '" placeholder="새 라벨 이름" maxlength="20">'
      + '<button type="button" class="tm-mini" data-act="team-sheet-addlabel">추가</button></div></div>')
    + (linked ? '' : '<div class="tm-swrow"><button type="button" class="tm-switch' + (d.allDay ? ' on' : '') + '" data-act="team-sheet-allday" role="switch" aria-checked="' + (d.allDay ? 'true' : 'false') + '"><i></i></button><b>종일</b></div>')
    + dateFields
    + '<div class="tm-fblock"><div class="tm-flabel">담당 · 참석자</div>'
    +   '<div class="tm-mchips">' + (memberChips || '<span class="tm-hint">팀원을 먼저 등록해 주세요.</span>') + '</div>'
    +   (linked ? '' : '<div class="tm-addrow"><input data-field="newMember" value="' + esc(d.newMember || '') + '" placeholder="팀원 이름 직접 추가" maxlength="20">'
      + '<button type="button" class="tm-mini" data-act="team-sheet-addmember">추가</button>'
      + '<button type="button" class="tm-mini" data-act="team-members-open">팀원 관리</button></div>')
    + '</div>'
    + (linked ? '' : '<label class="tm-fld"><span>장소</span><input data-field="place" value="' + esc(d.place || '') + '" placeholder="예: 본사 · 현장 주소" maxlength="80"></label>')
    + (linked ? '' : '<label class="tm-fld"><span>메모</span><textarea data-field="memo" rows="3" maxlength="1000" placeholder="준비물 · 참고 사항">' + esc(d.memo || '') + '</textarea></label>')
    + (linked ? '' : '<div class="tm-fblock"><div class="tm-flabel">To-Do</div>' + (todos || '<p class="tm-hint">체크할 일을 한 줄씩 넣어 두세요.</p>')
      + '<div class="tm-addrow"><input data-field="newTodo" value="' + esc(d.newTodo || '') + '" placeholder="할 일" maxlength="120">'
      + '<button type="button" class="tm-mini" data-act="team-sheet-addtodo">추가</button></div></div>')
    + '<div class="tm-sh-actions">'
    +   '<button type="button" class="btn primary" data-act="team-sheet-save">' + (linked ? '확인' : (s.eventId ? '저장' : '일정 추가')) + '</button>'
    +   (s.eventId && !linked ? '<button type="button" class="btn tm-del' + (s.delAsk ? ' ask' : '') + '" data-act="team-sheet-del">' + (s.delAsk ? '정말 삭제' : '삭제') + '</button>' : '')
    + '</div>'
    + '</div>';
}

function teamRequestSheetHTML(s){
  var meta = TEAM_REQ_META[s.kind] || TEAM_REQ_META.leave;
  var d = s.draft;
  var names = teamMemberNames();
  var memberChips = names.map(function(nm){
    return '<button type="button" class="tm-mchip' + (d.memberName === nm ? ' on' : '') + '" data-act="team-req-member" data-name="' + esc(nm) + '">'
      + teamAvatarHTML(nm, teamMemberColor(nm)) + esc(nm) + '</button>';
  }).join('');

  var subChips = '';
  if (s.kind === 'leave'){
    subChips = '<div class="tm-schiprow">' + TEAM_LEAVE_TYPES.map(function(t){
      return '<button type="button" class="tm-schip' + (d.subtype === t ? ' on' : '') + '" data-act="team-req-subtype" data-sub="' + esc(t) + '">' + esc(t) + '</button>';
    }).join('') + '</div>';
  } else if (s.kind === 'family'){
    subChips = '<div class="tm-schiprow">' + TEAM_FAMILY_TYPES.map(function(t){
      return '<button type="button" class="tm-schip' + (d.subtype === t ? ' on' : '') + '" data-act="team-req-subtype" data-sub="' + esc(t) + '">' + esc(t) + '</button>';
    }).join('') + '</div>'
      + '<div class="tm-flabel sm">대상</div>'
      + '<div class="tm-schiprow">' + TEAM_FAMILY_SUBJECTS.map(function(t){
          return '<button type="button" class="tm-schip' + (d.subject === t ? ' on' : '') + '" data-act="team-req-subject" data-sub="' + esc(t) + '">' + esc(t) + '</button>';
        }).join('') + '</div>';
  }

  var label = s.kind === 'leave' ? '사유' : (s.kind === 'sick' ? '사유 · 비고' : '메모');
  return '<div class="sheet tm-sheet">'
    + '<div class="grab"></div>'
    + teamSheetHeadHTML(s.requestId ? meta.label + ' 수정' : meta.label, '저장하면 팀 캘린더에 ' + meta.short + ' 일정이 바로 표시됩니다')
    + '<div class="tm-fblock"><div class="tm-flabel">신청자</div>'
    +   '<div class="tm-mchips">' + (memberChips || '<span class="tm-hint">팀원을 먼저 등록해 주세요.</span>') + '</div>'
    +   '<div class="tm-addrow"><input data-field="memberName" value="' + esc(d.memberName || '') + '" placeholder="이름 직접 입력" maxlength="20">'
    +   '<button type="button" class="tm-mini" data-act="team-req-addmember">추가</button></div>'
    + '</div>'
    + (s.kind !== 'sick' ? '<div class="tm-fblock"><div class="tm-flabel">' + (s.kind === 'leave' ? '구분' : '경조사 구분') + '</div>' + subChips + '</div>' : '')
    + '<div class="tm-daterow">'
    +   '<label class="tm-date"><span>시작</span><input type="date" data-field="start" value="' + esc(d.start) + '"></label>'
    +   '<label class="tm-date"><span>종료</span><input type="date" data-field="end" value="' + esc(d.end) + '"></label>'
    + '</div>'
    + '<label class="tm-fld"><span>' + label + '</span><textarea data-field="reason" rows="3" maxlength="300" placeholder="' + (s.kind === 'sick' ? '증상 · 병원 방문 등' : '간단히 적어 주세요') + '">' + esc(d.reason || '') + '</textarea></label>'
    + (s.kind === 'leave' ? '<label class="tm-fld"><span>인수인계 메모</span><textarea data-field="handover" rows="2" maxlength="300" placeholder="현장 · 연락처 등 인수인계할 내용">' + esc(d.handover || '') + '</textarea></label>' : '')
    + (s.kind === 'family' ? '<label class="tm-fld"><span>메모</span><textarea data-field="memo" rows="2" maxlength="1000" placeholder="참고 사항">' + esc(d.memo || '') + '</textarea></label>' : '')
    + '<div class="tm-sh-actions">'
    +   '<button type="button" class="btn primary" data-act="team-req-save">' + (s.requestId ? '저장' : '신청') + '</button>'
    +   (s.requestId ? '<button type="button" class="btn tm-del' + (s.delAsk ? ' ask' : '') + '" data-act="team-req-sheet-del">' + (s.delAsk ? '정말 삭제' : '삭제') + '</button>' : '')
    + '</div>'
    + '</div>';
}

/* ---------- 열기 · 동작 ---------- */
function teamOpen(){
  state.tab = 'team';
  state.teamReqKind = '';
  state.teamView = state.teamView === 'list' ? 'list' : 'month';
  render();
  window.scrollTo({ top: 0 });
}
function teamOpenRequestPage(kind){
  if (!TEAM_REQ_META[kind]) kind = 'leave';
  state.tab = 'team';
  state.teamReqKind = kind;
  state.teamReqStatusFilter = 'all';
  render();
  window.scrollTo({ top: 0 });
}

function teamObjToDraft(ev){
  var a = String(ev.start || ''), b = String(ev.end || ev.start || '');
  return {
    title: ev.title || '',
    label: ev.label || '회의',
    allDay: ev.allDay !== false,
    startDate: teamDay(a),
    endDate: teamDay(b) || teamDay(a),
    startTime: a.length > 10 ? a.slice(11, 16) : '09:00',
    endTime: b.length > 10 ? b.slice(11, 16) : '10:00',
    members: (ev.members || []).slice(),
    place: ev.place || '',
    memo: ev.memo || '',
    todos: (ev.todos || []).map(function(t){ return { id: t.id, text: t.text, done: t.done === true }; }),
    newLabel: '', newLabelColor: '#8B8578', newMember: '', newTodo: ''
  };
}
function teamOpenEvent(id, date){
  var ev = null;
  if (id){
    var list = teamEventsList();
    for (var i = 0; i < list.length; i++) if (list[i].id === id){ ev = list[i]; break; }
  }
  var day = date || todayStr();
  if (!ev){
    var d = { title: '', label: '회의', allDay: true, startDate: day, endDate: day, startTime: '09:00', endTime: '10:00',
      members: state.teamMemberFilter !== 'all' ? [state.teamMemberFilter] : [], place: '', memo: '', todos: [],
      newLabel: '', newLabelColor: '#8B8578', newMember: '', newTodo: '' };
    openTeamSheet({ type: 'event', eventId: '', draft: d, linked: false });
    return;
  }
  if (ev.requestId){
    openTeamSheet({ type: 'event', eventId: ev.id, draft: teamObjToDraft(ev), linked: true,
      requestId: ev.requestId, reqKind: (function(){
        var rs = teamRequestsList();
        for (var j = 0; j < rs.length; j++) if (rs[j].id === ev.requestId) return rs[j].kind;
        return '';
      })(), reqStatus: ev.reqStatus });
    return;
  }
  openTeamSheet({ type: 'event', eventId: ev.id, draft: teamObjToDraft(ev), linked: false });
}
function teamOpenDay(date){
  openTeamSheet({ type: 'day', date: date || todayStr() });
}
function teamOpenMembers(){
  openTeamSheet({ type: 'members', draft: { mName: '', mRole: '' } });
}
function teamOpenRequestSheet(kind, id){
  var r = null;
  if (id){
    var list = teamRequestsList();
    for (var i = 0; i < list.length; i++) if (list[i].id === id){ r = list[i]; break; }
  }
  var today = todayStr();
  var draft = r ? {
    memberName: r.memberName, subtype: r.subtype, subject: r.subject || '본인',
    start: r.start, end: r.end, reason: r.reason || '', handover: r.handover || '', memo: r.memo || ''
  } : {
    memberName: state.teamMemberFilter !== 'all' ? state.teamMemberFilter : (teamMembersList()[0] ? teamMembersList()[0].name : ''),
    subtype: kind === 'leave' ? '연차' : (kind === 'family' ? '결혼' : ''),
    subject: '본인', start: today, end: today, reason: '', handover: '', memo: ''
  };
  openTeamSheet({ type: 'request', kind: kind, requestId: r ? r.id : '', draft: draft, delAsk: false });
}

function teamNavMonth(dir){
  var anchor = teamAnchor();
  var d = new Date(anchor.getFullYear(), anchor.getMonth() + dir, 1);
  state.teamMonth = fmtDate(d).slice(0, 7);
  var sel = String(state.teamSel || '').slice(0, 7);
  if (sel !== state.teamMonth) state.teamSel = null;
  renderView();
}
function teamToday(){
  state.teamMonth = null;
  state.teamSel = todayStr();
  renderView();
}

function teamSaveEvent(){
  var s = state.teamSheet;
  if (!s || s.type !== 'event') return;
  if (s.linked){ closeTeamSheet(); return; }
  if (state.teamBusy) return;
  teamSheetSync();
  var d = s.draft;
  var title = String(d.title || '').replace(/\s+/g, ' ').trim();
  if (!title){ toast('일정 제목을 넣어 주세요'); return; }
  var allDay = d.allDay !== false;
  var start = allDay ? d.startDate : (d.startDate + 'T' + (d.startTime || '09:00'));
  var end = allDay ? (d.endDate || d.startDate) : ((d.endDate || d.startDate) + 'T' + (d.endTime || d.startTime || '09:00'));
  if (!d.startDate){ toast('시작일을 골라 주세요'); return; }
  if (end < start) end = start;
  var todo = [];
  for (var i = 0; i < (d.todos || []).length; i++){
    var t = d.todos[i];
    if (String(t.text || '').trim()) todo.push({ id: t.id, text: t.text, done: t.done === true });
  }
  var ev = {
    id: s.eventId || '', title: title, label: d.label || '기타', color: teamLabelColorOf(d.label || '기타'),
    allDay: allDay, start: start, end: end, members: d.members || [], place: d.place || '',
    memo: d.memo || '', todos: todo
  };
  state.teamBusy = true;
  apiPost({ action: 'save-team-event', event: ev }).then(function(body){
    applyServerState(body);
    state.teamBusy = false;
    closeTeamSheet();
    render();
    toast(s.eventId ? '일정을 저장했어요' : (body.duplicate ? '같은 일정이 이미 있어요' : '일정을 추가했어요'));
  }).catch(function(err){
    state.teamBusy = false;
    toast(err && err.message ? err.message : '일정을 저장하지 못했어요', null, 4600);
  });
}
function teamDeleteEvent(){
  var s = state.teamSheet;
  if (!s || !s.eventId) return;
  if (!s.delAsk){ s.delAsk = true; paintTeamSheet(); return; }
  if (state.teamBusy) return;
  state.teamBusy = true;
  apiPost({ action: 'delete-team-event', id: s.eventId }).then(function(body){
    applyServerState(body);
    state.teamBusy = false;
    closeTeamSheet();
    render();
    toast('일정을 삭제했어요');
  }).catch(function(err){
    state.teamBusy = false;
    toast(err && err.message ? err.message : '삭제하지 못했어요', null, 4600);
  });
}

function teamAddLabel(){
  var s = state.teamSheet;
  if (!s) return;
  teamSheetSync();
  var name = String(s.draft.newLabel || '').replace(/\s+/g, ' ').trim();
  if (!name){ toast('라벨 이름을 넣어 주세요'); return; }
  var color = s.draft.newLabelColor || '#8B8578';
  var existing = null;
  var labels = teamLabelsAll();
  for (var i = 0; i < labels.length; i++) if (labels[i].name === name) existing = labels[i];
  s.draft.label = name;
  s.draft.newLabel = '';
  if (existing){ paintTeamSheet(); return; }
  apiPost({ action: 'save-team-label', label: { name: name, color: color } }).then(function(body){
    applyServerState(body);
    var s2 = state.teamSheet;
    if (s2){ s2.draft.label = name; paintTeamSheet(); }
    render();
    toast('라벨을 추가했어요');
  }).catch(function(err){
    toast(err && err.message ? err.message : '라벨을 저장하지 못했어요', null, 4600);
  });
}

function teamAddMemberToEvent(){
  var s = state.teamSheet;
  if (!s || s.type !== 'event') return;
  teamSheetSync();
  var name = String(s.draft.newMember || '').replace(/\s+/g, ' ').trim().slice(0, 20);
  if (!name){ toast('이름을 넣어 주세요'); return; }
  s.draft.members = s.draft.members || [];
  if (s.draft.members.indexOf(name) < 0) s.draft.members.push(name);
  s.draft.newMember = '';
  var known = false;
  var names = teamMemberNames();
  for (var i = 0; i < names.length; i++) if (names[i] === name) known = true;
  if (known){ paintTeamSheet(); render(); return; }
  apiPost({ action: 'save-team-member', member: { name: name } }).then(function(body){
    applyServerState(body);
    paintTeamSheet();
    render();
  }).catch(function(err){
    paintTeamSheet();
    toast(err && err.message ? err.message : '팀원을 저장하지 못했어요', null, 4600);
  });
}

function teamAddTodo(){
  var s = state.teamSheet;
  if (!s) return;
  teamSheetSync();
  var text = String(s.draft.newTodo || '').replace(/\s+/g, ' ').trim();
  if (!text) return;
  s.draft.todos = s.draft.todos || [];
  s.draft.todos.push({ id: uid('todo'), text: text.slice(0, 120), done: false });
  s.draft.newTodo = '';
  paintTeamSheet();
  var inp = document.querySelector('#teamSheetOverlay [data-field="newTodo"]');
  if (inp) try { inp.focus(); } catch(e){}
}

function teamSaveRequest(){
  var s = state.teamSheet;
  if (!s || s.type !== 'request') return;
  if (state.teamBusy) return;
  teamSheetSync();
  var d = s.draft;
  var name = String(d.memberName || '').replace(/\s+/g, ' ').trim().slice(0, 20);
  if (!name){ toast('신청자를 골라 주세요'); return; }
  if (!d.start){ toast('시작일을 골라 주세요'); return; }
  var req = {
    id: s.requestId || '', kind: s.kind, memberName: name,
    subtype: s.kind === 'leave' ? (d.subtype || '연차') : (s.kind === 'family' ? (d.subtype || '결혼') : ''),
    subject: s.kind === 'family' ? (String(d.subject || '본인').trim() || '본인') : '',
    start: d.start, end: d.end || d.start,
    reason: d.reason || '', handover: s.kind === 'leave' ? (d.handover || '') : '',
    memo: s.kind === 'family' ? (d.memo || '') : ''
  };
  if (req.end < req.start) req.end = req.start;
  state.teamBusy = true;
  apiPost({ action: 'save-team-request', request: req }).then(function(body){
    applyServerState(body);
    state.teamBusy = false;
    closeTeamSheet();
    render();
    toast(s.requestId ? '신청서를 저장했어요' : (body.duplicate ? '같은 기간의 신청이 이미 있어요' : '신청했어요 · 팀 캘린더에 표시됩니다'));
  }).catch(function(err){
    state.teamBusy = false;
    toast(err && err.message ? err.message : '신청서를 저장하지 못했어요', null, 4600);
  });
}

function teamSetRequestStatus(id, status){
  if (state.teamBusy) return;
  var req = null, list = teamRequestsList();
  for (var i = 0; i < list.length; i++) if (list[i].id === id) req = list[i];
  if (!req) return;
  if (req.status === status){ return; }
  state.teamBusy = true;
  apiPost({ action: 'set-team-request-status', id: id, status: status }).then(function(body){
    applyServerState(body);
    state.teamBusy = false;
    render();
    toast(status === 'approved' ? '승인했어요' : (status === 'rejected' ? '반려했어요 · 달력 일정도 정리했어요' : '대기로 되돌렸어요'));
  }).catch(function(err){
    state.teamBusy = false;
    toast(err && err.message ? err.message : '상태를 바꾸지 못했어요', null, 4600);
  });
}

function teamDeleteRequest(id){
  if (state.teamBusy) return;
  state.teamBusy = true;
  apiPost({ action: 'delete-team-request', id: id }).then(function(body){
    applyServerState(body);
    state.teamBusy = false;
    closeTeamSheet();
    render();
    toast('신청서와 달력 일정을 삭제했어요');
  }).catch(function(err){
    state.teamBusy = false;
    toast(err && err.message ? err.message : '삭제하지 못했어요', null, 4600);
  });
}

function teamDeleteRequestSheet(){
  var s = state.teamSheet;
  if (!s || !s.requestId) return;
  if (!s.delAsk){ s.delAsk = true; paintTeamSheet(); return; }
  teamDeleteRequest(s.requestId);
}

function teamAddMemberToRequest(){
  var s = state.teamSheet;
  if (!s || s.type !== 'request') return;
  teamSheetSync();
  var name = String(s.draft.memberName || '').replace(/\s+/g, ' ').trim().slice(0, 20);
  if (!name){ toast('이름을 넣어 주세요'); return; }
  s.draft.memberName = name;
  var known = false;
  var names = teamMemberNames();
  for (var i = 0; i < names.length; i++) if (names[i] === name) known = true;
  if (known){ paintTeamSheet(); render(); return; }
  apiPost({ action: 'save-team-member', member: { name: name } }).then(function(body){
    applyServerState(body);
    paintTeamSheet();
    render();
  }).catch(function(err){
    paintTeamSheet();
    toast(err && err.message ? err.message : '팀원을 저장하지 못했어요', null, 4600);
  });
}

function teamAddMemberRow(){
  var s = state.teamSheet;
  if (!s || s.type !== 'members') return;
  teamSheetSync();
  var name = String(s.draft.mName || '').replace(/\s+/g, ' ').trim().slice(0, 20);
  if (!name){ toast('이름을 넣어 주세요'); return; }
  var role = String(s.draft.mRole || '').trim().slice(0, 20);
  apiPost({ action: 'save-team-member', member: { name: name, role: role } }).then(function(body){
    applyServerState(body);
    var s2 = state.teamSheet;
    if (s2){ s2.draft.mName = ''; s2.draft.mRole = ''; paintTeamSheet(); }
    render();
    toast('팀원을 추가했어요');
  }).catch(function(err){
    toast(err && err.message ? err.message : '팀원을 저장하지 못했어요', null, 4600);
  });
}

function teamDeleteMember(id){
  apiPost({ action: 'delete-team-member', id: id }).then(function(body){
    applyServerState(body);
    paintTeamSheet();
    render();
    toast('팀원을 삭제했어요');
  }).catch(function(err){
    toast(err && err.message ? err.message : '삭제하지 못했어요', null, 4600);
  });
}

function teamToggleTodo(id){
  var s = state.teamSheet;
  if (!s || !s.draft.todos) return;
  teamSheetSync();
  for (var i = 0; i < s.draft.todos.length; i++){
    if (s.draft.todos[i].id === id){ s.draft.todos[i].done = !s.draft.todos[i].done; break; }
  }
  paintTeamSheet();
}
function teamDeleteTodo(id){
  var s = state.teamSheet;
  if (!s || !s.draft.todos) return;
  teamSheetSync();
  s.draft.todos = s.draft.todos.filter(function(t){ return t.id !== id; });
  paintTeamSheet();
}
