/* 오하우 현장공정표 — 사진 · 작업지시서 · 라이트박스 · 그림판
   (public/index.html 한 파일에서 분리 · 원래 실행 순서 그대로)
   index.html > app-core > app-render > app-photos > app-settle > app-actions > app-events 순서로 실행된다. */
'use strict';

  function calAnchor(){
    if (state.calMonth && /^\d{4}-\d{2}$/.test(String(state.calMonth))){
      var p = String(state.calMonth).split('-').map(Number);
      var d = new Date(p[0], p[1] - 1, 1);
      if (!isNaN(d.getTime())) return d;
    }
    var base = toDate(state.calSel) || new Date();
    return new Date(base.getFullYear(), base.getMonth(), 1);
  }

  /* 보고 있는 달 안에서 고른 날짜 — 달을 넘기면 그 달 1일(이번 달이면 오늘)로 돌아간다. */
  function calSelDate(){
    var anchor = calAnchor(), am = fmtDate(anchor).slice(0, 7), today = todayStr();
    if (state.calSel && String(state.calSel).slice(0, 7) === am) return state.calSel;
    return today.slice(0, 7) === am ? today : fmtDate(anchor);
  }

  function calMonthStats(anchor){
    var from = fmtDate(new Date(anchor.getFullYear(), anchor.getMonth(), 1));
    var to = fmtDate(new Date(anchor.getFullYear(), anchor.getMonth() + 1, 0));
    var sites = calSites(), n = 0, ids = {};
    for (var i = 0; i < sites.length; i++){
      var list = loadTasks(sites[i].id);
      for (var j = 0; j < list.length; j++){
        var t = list[j] || {};
        var a = t.start || t.end, b = t.end || t.start;
        if (!a || !b) continue;
        if (a <= to && b >= from){ n++; ids[sites[i].id] = 1; }
      }
    }
    return { n: n, sites: Object.keys(ids).length };
  }

  /* v40.57 — 시안(#40115) 상단 요약: 이 달의 일정을 상태별로 센다. */
  function calAgendaCounts(anchor){
    var from = fmtDate(new Date(anchor.getFullYear(), anchor.getMonth(), 1));
    var to = fmtDate(new Date(anchor.getFullYear(), anchor.getMonth() + 1, 0));
    var out = { total: 0, done: 0, now: 0, ready: 0, late: 0 };
    var sites = calSites();
    for (var i = 0; i < sites.length; i++){
      var list = loadTasks(sites[i].id);
      for (var j = 0; j < list.length; j++){
        var t = list[j] || {};
        var a = t.start || t.end, b = t.end || t.start;
        if (!a || !b || a > to || b < from) continue;
        out.total++;
        var k = taskStatus(t).key;
        out[k] = (out[k] || 0) + 1;
      }
    }
    return out;
  }
  function calAgendaSumHTML(anchor){
    var c = calAgendaCounts(anchor);
    var badge = function(key, label, n){
      return '<span class="ag-sb ' + key + '">' + (PT_IC[key] || '') + '<span>' + label + '</span><b>' + n + '</b></span>';
    };
    return '<div class="ag-sum">'
      + '<div class="ag-sum-k"><i>' + PT_IC.pin + '</i><span>전체 현장</span><b>' + (state.sites || []).length + '<em>곳</em></b></div>'
      + '<div class="ag-sum-k"><i>' + PT_IC.cal + '</i><span>전체 일정</span><b>' + c.total + '<em>건</em></b></div>'
      + '<div class="ag-sum-b">'
      +   badge('done', '완료', c.done) + badge('doing', '진행중', c.now) + badge('plan', '예정', c.ready) + badge('late', '지연', c.late)
      + '</div></div>';
  }

  /* v40.58 — 폰 달력의 하루 일정 막대는 공정명을 두 줄까지 보여 준다(글자 잘림 해소).
     `설비·방수` 처럼 `·` 로 이은 이름이 `설비·방` / `수` 로 아무 데서나 끊기지 않도록
     `·` 앞뒤를 한 덩어리(inline-block)로 묶어 `설비·` / `방수` 로 끊기게 한다.
     `·` 가 없는 이름은 예전처럼 글자 단위로 줄바꿈한다(긴 한 단어도 두 줄에 담기게). */
  function calBarNameHTML(nm){
    var s = String(nm || '');
    if (s.indexOf('·') < 0) return esc(s);
    var parts = s.split('·');
    return parts.map(function(p, i){
      return '<i class="cal-nmseg">' + esc(p) + (i < parts.length - 1 ? '·' : '') + '</i>';
    }).join('');
  }
  /* 단일 현장 보기 — 달력 제목에 이미 현장명이 있으니 칸 라벨에서는 현장명을 뺀다. */
  function calOneSite(){ return !!(state.calSite && state.calSite !== 'all'); }

  /* 공정 기간 — '12.3 – 12.5 · 3일' (하루면 '12.3 · 1일') */
  function calPeriod(t){
    var a = t.start || t.end, b = t.end || t.start;
    if (!a || !b) return '';
    var text = fmtShort(a) + (a !== b ? ' – ' + fmtShort(b) : '');
    return text + ' · ' + durDays(a, b) + '일';
  }

  /* v38.16 — 달력 칸에 공정을 그대로 보여 준다.
     공정 하나가 한 줄 칩이고, 그 날 겹친 공정 수만큼 칸이 아래로 늘어난다(숨김·+N 없음).
     현장 구분은 칩 왼쪽 색기둥이 맡고, 누르면 아래 목록에서 현장·기간·담당까지 펼친다. */
  function calChipHTML(r, dateStr){
    var t = r.task;
    var tip = r.site.name + ' · ' + (t.name || '') + (calPeriod(t) ? ' · ' + calPeriod(t) : '');
    var cls = 'cal-chip ' + calColorClass(r.site) + (r.stt.key === 'done' ? ' done' : '');
    /* v40.57 — 시안(#40115)처럼 `● 현장명` 한 줄 + `공정명` 한 줄. 현장 하나만 볼 때는 현장명을 뺀다. */
    var siteNm = calOneSite() ? '' : String(r.site.name || '').replace(/\s+/g, ' ').trim();
    return '<span class="' + cls + '" title="' + esc(tip) + '">'
      + (siteNm ? '<i class="cal-cs"><u aria-hidden="true"></u>' + esc(siteNm) + '</i>' : '')
      + '<b>' + esc(t.name) + '</b></span>';
  }

  function calDayHTML(dateStr){
    var d = toDate(dateStr);
    if (!d) return '';
    var rows = calRows(dateStr);
    var wd = d.getDay(), hol = holidayName(dateStr);
    var cls = 'cal-d' + (wd === 0 ? ' sun' : (wd === 6 ? ' sat' : '')) + (hol ? ' hol' : '')
      + (dateStr === todayStr() ? ' today' : '') + (dateStr === calSelDate() ? ' sel' : '');
    var label = (d.getMonth() + 1) + '월 ' + d.getDate() + '일 ' + CAL_WD[wd] + '요일'
      + (hol ? ' ' + hol : '') + ', 공정 ' + rows.length + '건';

    var chips = '';
    for (var i = 0; i < rows.length; i++) chips += calChipHTML(rows[i], dateStr);

    var inner = '<span class="dn">' + d.getDate() + '</span>'
      + (hol ? '<span class="cal-hol">' + esc(hol) + '</span>' : '')
      + (rows.length > 1 ? '<span class="cal-cn">' + rows.length + '</span>' : '')
      + (chips ? '<span class="cal-chips">' + chips + '</span>' : '');

    return '<button type="button" class="' + cls + '" data-act="cal-day" data-date="' + dateStr + '"'
      + ' title="' + esc(label) + '" aria-label="' + esc(label) + '">' + inner + '</button>';
  }

  /* v39.99 — 달력 막대용 짧은 현장 이름. 이름 첫 단어(예: '위례')를 쓰고,
     다른 현장과 겹치면 다음 단어(예: '미사강변 센트럴자이' → '센트럴자이')로 구분한다. */
  function calShortNames(){
    var all = state.sites || [], cands = [], count = {}, out = {};
    for (var i = 0; i < all.length; i++){
      var full = String(all[i].name || '').trim() || '현장';
      var tk = full.split(/\s+/), list = [tk[0]];
      if (tk[1]) list.push(tk[1]);
      if (tk[2]) list.push(tk[1] + ' ' + tk[2]);
      list.push(full);
      var seen = {};
      list = list.filter(function(c){ if (seen[c]) return false; seen[c] = 1; return true; });
      for (var j = 0; j < list.length; j++) count[list[j]] = (count[list[j]] || 0) + 1;
      cands.push(list);
    }
    for (var k = 0; k < all.length; k++){
      var pick = cands[k][cands[k].length - 1];
      for (var m = 0; m < cands[k].length; m++){ if (count[cands[k][m]] === 1){ pick = cands[k][m]; break; } }
      out[all[k].id] = pick;
    }
    return out;
  }

  /* v40.60 — 전체일정 월간 달력 (대표 시안 #40252)
     · 7열 달력. 날짜 숫자는 칸 왼쪽 위, 오늘은 테두리 + `오늘` 배지, 토/일 색 구분.
     · 공정 하나 = 막대 하나. 여러 날에 걸치면 막대가 칸을 가로질러 이어지고, 막대 안에
       공정명과 상태 표시(✓ · 40% · ▲)를 그대로 적는다. 이름을 말줄임표로 자르지 않는다 —
       좁은 칸에서는 막대가 두 줄 높이로 늘어나 이름을 끝까지 보여 준다.
     · 그날 겹친 일정은 아래 줄(lane)로 내려 서로 가리지 않는다. 한 주에 보여 줄 수 있는
       줄(폰 3 · PC 4)을 넘으면 그 날짜 칸 오른쪽 아래에 `+N` 만 남기고, 누르면 아래
       날짜별 일정 목록에 전부 나온다.
     · 색은 상태(완료=초록 · 진행중=파랑 · 예정=호박 · 지연=빨강)로만 쓴다. */
  /* 상태 키를 화면 색 이름(done/doing/plan/late)으로 맞춘다 — taskStatus 는 now/ready 를 쓴다. */
  function cal60Status(t){
    var st = taskStatus(t);
    var key = st.key === 'now' ? 'doing' : (st.key === 'ready' ? 'plan' : st.key);
    var label = st.key === 'now' ? '진행중' : (st.key === 'ready' ? '예정' : st.label);
    return { key: key, label: label, pct: taskPct(t) };
  }
  function cal60LaneCap(){
    return (typeof window !== 'undefined' && window.innerWidth >= 900) ? 4 : 3;
  }
  function cal60Period(t){
    var a = t.start || t.end, b = t.end || t.start;
    if (!a || !b) return '기간 미정';
    function f(v){
      var d = toDate(v);
      return d ? (d.getMonth() + 1) + '.' + pad2(d.getDate()) + '(' + CAL_WD[d.getDay()] + ')' : '';
    }
    return a === b ? f(a) : f(a) + ' ~ ' + f(b);
  }
  function cal60Mark(stt, pct){
    if (stt.key === 'done') return '<i class="c60-mk" aria-hidden="true">✓</i>';
    if (stt.key === 'late') return '<i class="c60-mk" aria-hidden="true">▲</i>';
    if (stt.key === 'doing' && pct) return '<i class="c60-mk num" aria-hidden="true">' + pct + '%</i>';
    return '';
  }

  function calMonthHTML(anchor){
    var y = anchor.getFullYear(), m = anchor.getMonth();
    var first = new Date(y, m, 1);
    var days = new Date(y, m + 1, 0).getDate();
    var lead = first.getDay();
    var weeks = Math.ceil((lead + days) / 7);
    var sites = calSites();
    var sel = calSelDate();
    var today = todayStr();
    var cap = cal60LaneCap();

    var allTasks = [];
    for (var si = 0; si < sites.length; si++){
      var s = sites[si], list = loadTasks(s.id);
      for (var ti = 0; ti < list.length; ti++){
        var t = list[ti] || {};
        var a = t.start || t.end, b = t.end || t.start;
        if (!a || !b) continue;
        if (b < a){ var tmp = a; a = b; b = tmp; }
        allTasks.push({ site: s, task: t, a: a, b: b, stt: cal60Status(t), pct: taskPct(t) });
      }
    }

    var shortNm = calShortNames();
    var html = '<div class="c60-wd">';
    for (var w = 0; w < 7; w++){
      html += '<span class="c60-w' + (w === 0 ? ' sun' : (w === 6 ? ' sat' : '')) + '">' + CAL_WD[w] + '</span>';
    }
    html += '</div><div class="c60-weeks">';

    /* 이어지는 막대가 주마다 위아래로 튀지 않게, 지난주 줄(lane)을 먼저 비켜 준다. */
    var lastLane = {};

    for (var wk = 0; wk < weeks; wk++){
      var weekDates = [];
      var wStart = null, wEnd = null;
      for (var c = 0; c < 7; c++){
        var idx = wk * 7 + c, n = idx - lead + 1;
        if (n >= 1 && n <= days){
          var ds = fmtDate(new Date(y, m, n));
          weekDates.push(ds);
          if (!wStart) wStart = ds;
          wEnd = ds;
        } else {
          weekDates.push(null);
        }
      }

      /* 이 주에 걸치는 공정 — 주 밖으로 나간 부분은 잘라 시작 열·끝 열을 맞춘다. */
      var segs = [];
      if (wStart && wEnd){
        for (var k = 0; k < allTasks.length; k++){
          var item = allTasks[k];
          if (item.a > wEnd || item.b < wStart) continue;
          var sDate = item.a < wStart ? wStart : item.a;
          var eDate = item.b > wEnd ? wEnd : item.b;
          var sCol = weekDates.indexOf(sDate), eCol = weekDates.indexOf(eDate);
          if (sCol < 0 || eCol < 0 || eCol < sCol) continue;
          segs.push({
            item: item, sCol: sCol, eCol: eCol, span: eCol - sCol + 1,
            contL: item.a < wStart, contR: item.b > wEnd, lane: 0
          });
        }
        segs.sort(function(x, z){
          if (x.sCol !== z.sCol) return x.sCol - z.sCol;
          if (x.span !== z.span) return z.span - x.span;
          return String(x.item.task.id) < String(z.item.task.id) ? -1 : 1;
        });
      }

      /* 빈 줄(hole)을 만들지 않는다 — 지난주 줄을 이어받으려다 윗줄이 비면
         아래 공정이 밀려 `+N` 으로 숨는다. 가장 위의 빈 줄부터 채우고,
         이어지는 막대는 그 줄이 바로 그 줄일 때만 그대로 쓴다. */
      var laneEnds = [];
      for (var q = 0; q < segs.length; q++){
        var sg = segs[q];
        var key = sg.item.site.id + '|' + sg.item.task.id;
        var lane = laneEnds.length;
        for (var li = 0; li < laneEnds.length; li++){
          if (laneEnds[li] == null || laneEnds[li] < sg.sCol){ lane = li; break; }
        }
        laneEnds[lane] = sg.eCol;
        sg.lane = lane;
        lastLane[key] = lane;
      }

      var usedLanes = 0;
      for (var ul = 0; ul < laneEnds.length; ul++) if (laneEnds[ul] != null) usedLanes = ul + 1;
      var shownLanes = Math.min(usedLanes, cap);
      var rowsSpan = Math.max(shownLanes, 1) + 1;

      /* 칸에 다 담지 못한 일정은 날짜별로 세어 `+N` 으로 알린다. */
      var hiddenByDate = {};
      for (var q2 = 0; q2 < segs.length; q2++){
        if (segs[q2].lane < cap) continue;
        for (var hc = segs[q2].sCol; hc <= segs[q2].eCol; hc++){
          var hd = weekDates[hc];
          if (hd) hiddenByDate[hd] = (hiddenByDate[hd] || 0) + 1;
        }
      }

      var dayCells = '';
      for (var dci = 0; dci < 7; dci++){
        var dds = weekDates[dci], col = dci + 1;
        if (!dds){
          var od = new Date(y, m, wk * 7 + dci - lead + 1);
          dayCells += '<span class="c60-d out" style="grid-column:' + col + ';grid-row:1 / span ' + rowsSpan + '" aria-hidden="true">'
            + '<span class="c60-dn">' + (od.getMonth() + 1) + '.' + od.getDate() + '</span></span>';
          continue;
        }
        var dd = toDate(dds), wd = dd.getDay(), hol = holidayName(dds);
        var dcls = 'c60-d' + (wd === 0 ? ' sun' : (wd === 6 ? ' sat' : '')) + (hol ? ' hol' : '')
          + (dds === today ? ' today' : '') + (dds === sel ? ' sel' : '');
        var dlabel = (dd.getMonth() + 1) + '월 ' + dd.getDate() + '일 ' + CAL_WD[wd] + '요일'
          + (hol ? ' ' + hol : '') + ', 공정 ' + calRows(dds).length + '건';
        dayCells += '<button type="button" class="' + dcls + '" style="grid-column:' + col + ';grid-row:1 / span ' + rowsSpan + '"'
          + ' data-act="cal-day" data-date="' + dds + '" title="' + esc(dlabel) + '" aria-label="' + esc(dlabel) + '">'
          + '<span class="c60-dn">' + dd.getDate() + '</span>'
          + (dds === today ? '<span class="c60-today">오늘</span>' : '')
          + (hiddenByDate[dds] ? '<span class="c60-more">+' + hiddenByDate[dds] + '</span>' : '')
          + '</button>';
      }

      var barsHtml = '';
      for (var bq = 0; bq < segs.length; bq++){
        var bg = segs[bq];
        if (bg.lane >= cap) continue;
        var tk = bg.item.task, stt = bg.item.stt;
        var siteShort = calOneSite() ? '' : (shortNm[bg.item.site.id] || bg.item.site.name || '');
        var showSite = !!(siteShort && bg.span >= 2);
        var tip = bg.item.site.name + ' · ' + (tk.name || '') + ' · ' + cal60Period(tk) + ' · ' + stt.label;
        var bcls = 'c60-bar ' + stt.key
          + (bg.contL ? ' cont-l' : '') + (bg.contR ? ' cont-r' : '') + (bg.span === 1 ? ' one' : '');
        barsHtml += '<button type="button" class="' + bcls + '"'
          + ' style="grid-column:' + (bg.sCol + 1) + ' / span ' + bg.span + ';grid-row:' + (bg.lane + 2) + ';--sc:' + calTaskColor(tk) + '"'
          + ' data-act="cal-day" data-date="' + (bg.contL ? weekDates[bg.sCol] : bg.item.a) + '"'
          + ' title="' + esc(tip) + '" aria-label="' + esc(tip) + '">'
          + '<i class="c60-dot" aria-hidden="true"></i>'
          + '<b class="c60-nm">' + (showSite ? '<em>' + esc(siteShort) + '</em>' : '') + calBarNameHTML(tk.name) + '</b>'
          + cal60Mark(stt, bg.item.pct)
          + '</button>';
      }

      html += '<div class="c60-week" style="--lanes:' + Math.max(shownLanes, 1) + '">'
        + dayCells + barsHtml + '</div>';
    }
    return html + '</div>';
  }

  /* 주간 보기 한 공정 — 현장·공정·상태·내용·담당자(이름 직책)·기간 */
  function calWeekEvHTML(r){
    var t = r.task, w = calWorker(t);
    var memo = String(t.memo || '').trim();
    return '<div class="wk-ev" style="' + calTaskStyle(t) + '">'
      + '<div class="wk-ev-h">' + (calOneSite() ? '' : '<b>' + esc(r.site.name) + '</b>') + '<span class="wk-tk">' + esc(t.name) + '</span>'
      +   '<span class="badge ' + r.stt.key + '">' + r.stt.label + '</span></div>'
      + (memo ? '<div class="wk-memo">' + esc(memo) + '</div>' : '')
      + '<div class="wk-meta"><span>' + esc(calPeriod(t)) + '</span>'
      +   (w.name ? '<span class="who">' + esc(w.name) + '</span>' : '')
      +   (w.phone ? '<a href="' + esc(telHref(w.phone)) + '">' + esc(w.phone) + '</a>' : '') + '</div>'
      + '</div>';
  }

  function calWeekHTML(selDate){
    var sel = toDate(selDate) || new Date();
    var start = addDays(selDate, -sel.getDay());
    var html = '<div class="wk-list">';
    for (var i = 0; i < 7; i++){
      var ds = addDays(start, i), d = toDate(ds), rows = calRows(ds), hol = holidayName(ds);
      var wd = d.getDay();
      var evs = '';
      for (var j = 0; j < rows.length; j++) evs += calWeekEvHTML(rows[j]);
      if (!rows.length) evs = '<span class="wk-none">일정 없음</span>';
      var cls = 'wk-row' + (wd === 0 ? ' sun' : '') + (wd === 6 ? ' sat' : '') + (hol ? ' hol' : '')
        + (ds === todayStr() ? ' today' : '') + (ds === selDate ? ' sel' : '');
      var label = (d.getMonth() + 1) + '월 ' + d.getDate() + '일 ' + CAL_WD[wd] + '요일'
        + (hol ? ' ' + hol : '') + ', 공정 ' + rows.length + '건';
      html += '<div class="' + cls + '" role="button" tabindex="0" data-act="cal-day" data-date="' + ds + '"'
        + ' title="' + esc(label) + '" aria-label="' + esc(label) + '">'
        + '<span class="wk-d' + (wd === 0 ? ' sun' : '') + (wd === 6 ? ' sat' : '') + (hol ? ' hol' : '') + '">'
        +   '<b>' + d.getDate() + '</b><i>' + CAL_WD[wd] + '</i>'
        +   (hol ? '<em class="wk-hol">' + esc(hol) + '</em>' : '') + '</span>'
        + '<span class="wk-evs">' + evs + '</span>'
        + '</div>';
    }
    return html + '</div>';
  }

  function briefRowHTML(r){
    var t = r.task, w = calWorker(t);
    var sub = (w.name || w.phone)
      ? (w.name ? '<b>' + esc(w.name) + '</b>' : '')
        + (w.phone ? '<a href="' + esc(telHref(w.phone)) + '">' + esc(w.phone) + '</a>' : '')
      : '<span>' + fmtShort(t.start) + ' – ' + fmtShort(t.end) + '</span>';
    return '<div class="ag-row" role="button" tabindex="0" data-act="agenda-go"'
      + ' data-site="' + esc(r.site.id) + '" data-id="' + esc(t.id) + '">'
      + '<i class="ag-dot" style="' + calTaskStyle(t) + '"></i>'
      + '<div class="ag-main">'
      +   '<div class="ag-l1">' + (calOneSite() ? '' : '<b>' + esc(r.site.name) + '</b>') + '<i>' + esc(t.name) + '</i></div>'
      +   '<div class="ag-l2">' + sub + '</div>'
      + '</div>'
      + '<span class="badge ' + r.stt.key + '">' + r.stt.label + '</span>'
      + '</div>';
  }

  function briefHTML(label, phrase, dateStr){
    var d = toDate(dateStr), rows = calRows(dateStr);
    var body = rows.length
      ? rows.map(briefRowHTML).join('')
      : '<p class="bc-empty">' + phrase + ' 잡힌 공정이 없어요</p>';
    return '<div class="bc"><div class="bc-head"><b>' + label + '</b>'
      + '<span class="d">' + (d.getMonth() + 1) + '.' + d.getDate() + ' (' + CAL_WD[d.getDay()] + ')</span>'
      + '<span class="n">' + (rows.length ? rows.length + '건' : '없음') + '</span></div>'
      + body + '</div>';
  }

  /* v39.99 — 선택한 날 일정 한 줄: 현장 | 공정 | 담당 | 상태 | ›  (시간 칸은 두지 않는다).
     기간·전화·메모는 예전처럼 그대로 보여 준다(전화는 담당 이름을 누르면 걸림). */
  function dayRowHTML(r){
    var t = r.task, w = calWorker(t);
    var period = calPeriod(t);
    var memo = String(t.memo || '').trim();
    var who = w.name || w.phone
      ? (w.phone
        ? '<a class="dl2-who" href="' + esc(telHref(w.phone)) + '"><svg class="dl2-ic" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/></svg>' + esc(w.name || w.phone) + '</a>'
        : '<span class="dl2-who"><svg class="dl2-ic" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/></svg>' + esc(w.name) + '</span>')
      : '<span class="dl2-who none"><svg class="dl2-ic" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/></svg>담당 미정</span>';
    return '<div class="dl-row dl2" role="button" tabindex="0" data-act="agenda-go"'
      + ' data-site="' + esc(r.site.id) + '" data-id="' + esc(t.id) + '">'
      + '<span class="dl2-site"><i class="ag-dot" style="' + calTaskStyle(t) + '"></i>' + (calOneSite() ? '' : '<span>' + esc(r.site.name) + '</span>') + '</span>'
      + '<b class="dl2-task">' + esc(t.name) + '</b>'
      + who
      + '<span class="badge ' + r.stt.key + '">' + r.stt.label + '</span>'
      + '<span class="dl2-go" aria-hidden="true">›</span>'
      + '<span class="dl2-sub">' + (period ? esc(period) : '기간 미정') + (memo ? ' · ' + esc(memo) : '') + '</span>'
      + '</div>';
  }

  /* v38.49 — 관리자 공정표 머리: 시안처럼 현장 요약 카드(썸네일·현장명·평형/기간)를 맨 위에 둔다. */
  function schSiteCardHTML(site, st){
    return '<section class="sch-card">'
      + '<div class="sch-card-main" role="button" tabindex="0" data-act="edit-site" aria-label="현장 정보 열기">'
      +   '<button type="button" class="sch-th is-edit" data-act="site-cover-edit" data-id="' + esc(site.id) + '" aria-label="현장 대표 이미지 바꾸기">'
      +     '<img src="' + esc(siteCoverSrc(site)) + '" alt="" decoding="async" referrerpolicy="no-referrer">'
      +   '</button>'
      +   '<span class="sch-id">'
      +     '<b class="sch-nm">' + esc(site.name) + '</b>'
      +     '<small class="sch-sub">' + esc([site.pyeong, periodShort(site)].filter(Boolean).join(' · ')) + '</small>'
      +   '</span>'
      +   '<span class="sch-dd"><b>' + esc(st.dd.value) + '</b><small>' + esc(st.dd.label) + '</small></span>'
      + '</div>'
      + '</section>';
  }

  /* v38.49 — 공정표·하자접수·추가견적·입금일정·계약서를 한 줄 세그먼트로 오간다. */
  function adminSegHTML(sub){
    var defs = [
      ['tasks', '공정표'], ['as', 'AS접수'], ['changes', '추가견적'], ['payment', '입금일정'], ['contract', '계약서']
    ];
    return '<div class="seg-adm" role="tablist" aria-label="현장 화면 전환">'
      + defs.map(function(d){
          var on = sub === d[0];
          return '<button type="button" class="seg-adm-b' + (on ? ' on' : '') + '" role="tab"'
            + ' aria-selected="' + (on ? 'true' : 'false') + '"'
            + ' data-act="subtab" data-sub="' + d[0] + '">' + d[1] + '</button>';
        }).join('')
      + '</div>';
  }

  /* v40.60 — 상단 현황(시안 #40252): 전체 현장 수·이 달 공정 수를 따로, 상태는 네 칸으로. */
  function cal60SumHTML(anchor){
    var c = calAgendaCounts(anchor);
    var cell = function(key, label, n){
      return '<span class="c60-st ' + key + '"><i aria-hidden="true"></i><em>' + label + '</em><b>' + n + '</b></span>';
    };
    return '<div class="c60-sum">'
      + '<div class="c60-sumline"><span>현장 <b>' + calSites().length + '</b>곳</span><i aria-hidden="true">·</i>'
      +   '<span>' + (anchor.getMonth() + 1) + '월 공정 <b>' + c.total + '</b>개</span></div>'
      + '<div class="c60-stats">'
      +   cell('done', '완료', c.done) + cell('doing', '진행중', c.now)
      +   cell('plan', '예정', c.ready) + cell('late', '지연', c.late)
      + '</div></div>';
  }

  /* v40.60 — 날짜별 일정 한 줄: 공정명 · 현장명 · 시작~종료일 · 상태 · 상세로 이동. */
  function cal60DayRowHTML(r){
    var t = r.task;
    var stt = cal60Status(t);
    var period = cal60Period(t);
    var tip = r.site.name + ' · ' + (t.name || '') + ' · ' + period + ' · ' + stt.label;
    return '<div class="c60-row ' + stt.key + '" role="button" tabindex="0" data-act="agenda-go"'
      + ' data-site="' + esc(r.site.id) + '" data-id="' + esc(t.id) + '" title="' + esc(tip) + '">'
      + '<i class="c60-dot" aria-hidden="true"></i>'
      + '<span class="c60-rt"><b>' + esc(t.name) + '</b>'
      +   '<em class="c60-badge ' + stt.key + '">' + stt.label + (stt.key === 'doing' || stt.key === 'late' ? ' ' + stt.pct + '%' : '') + '</em></span>'
      + '<span class="c60-sub">'
      +   (calOneSite() ? '' : '<span class="c60-rs">' + esc(r.site.name) + '</span>')
      +   '<span class="c60-rp">' + esc(period) + '</span>'
      + '</span>'
      + '<span class="c60-go" aria-hidden="true">›</span>'
      + '</div>';
  }

  function renderAgendaView(view){
    if (state.calSite !== 'all' && !state.sites.some(function(s){ return s.id === state.calSite; })){
      state.calSite = 'all';
    }
    var sel = calSelDate();
    var anchor = calAnchor();
    var isWeek = state.calView === 'week';
    var today = todayStr();

    /* 현장 선택 — 전체 + 현장별 칩. 한 곳만 골라 그 현장 달력만 깔끔히 볼 수 있다. */
    var siteChips = '<button type="button" class="ag-sitechip' + (state.calSite === 'all' ? ' on' : '') + '"'
      + ' data-act="agenda-site-chip" data-site="all" aria-pressed="' + (state.calSite === 'all' ? 'true' : 'false') + '">전체 현장<span class="n">' + state.sites.length + '</span></button>'
      + state.sites.map(function(s){
          var n = (loadTasks(s.id) || []).length;
          return '<button type="button" class="ag-sitechip ' + calColorClass(s) + (state.calSite === s.id ? ' on' : '') + '"'
            + ' data-act="agenda-site-chip" data-site="' + esc(s.id) + '" aria-pressed="' + (state.calSite === s.id ? 'true' : 'false') + '"'
            + ' title="' + esc(s.name) + '">' + esc(s.name) + '<span class="n">' + n + '</span></button>';
        }).join('');
    var oneSite = null;
    for (var si = 0; si < state.sites.length; si++) if (state.sites[si].id === state.calSite) oneSite = state.sites[si];

    var month = calMonthStats(anchor);
    var title;
    if (isWeek){
      var ws = addDays(sel, -toDate(sel).getDay());
      var we = addDays(ws, 6);
      var wsd = toDate(ws), wed = toDate(we);
      title = (wsd.getMonth() + 1) + '.' + wsd.getDate() + ' – ' + (wed.getMonth() + 1) + '.' + wed.getDate();
    } else {
      title = anchor.getFullYear() + '년 ' + (anchor.getMonth() + 1) + '월';
    }

    var rows = calRows(sel);
    var sd = toDate(sel);
    var selHol = holidayName(sel);
    var dayLabel = (sd.getMonth() + 1) + '월 ' + sd.getDate() + '일 (' + CAL_WD[sd.getDay()] + ')';

    var listHTML = rows.length
      ? rows.map(cal60DayRowHTML).join('')
      : '<p class="c60-empty">이 날은 잡힌 공정이 없어요</p>';

    var agendaHtml = '<section class="agenda c60' + (calOneSite() ? ' one-site' : '') + '">'
      + '<div class="ag-head"><div><h2>' + (oneSite ? '현장일정' : '전체일정') + '</h2><p>'
      +   (state.sites.length
          ? (oneSite ? esc(oneSite.name) : '전체 현장 일정')
          : '아직 등록된 현장이 없어요')
      + '</p></div></div>'
      + (state.sites.length ? cal60SumHTML(anchor) : '')
      + (state.sites.length ? '<div class="ag-sitechips" role="group" aria-label="현장 선택">' + siteChips + '</div>' : '')
      + '<div class="ag-print-head"><b>' + (oneSite ? esc(oneSite.name) : '전체 현장') + '</b><span>' + esc(title) + ' · 공정 달력</span></div>'
      + '<div class="cal c60-cal">'
      +   '<div class="cal-head">'
      +     '<button type="button" class="cal-nav" data-act="cal-nav" data-dir="-1" aria-label="' + (isWeek ? '이전 주' : '이전 달') + '">‹</button>'
      +     '<span class="cal-title">' + title + '</span>'
      +     '<button type="button" class="cal-nav" data-act="cal-nav" data-dir="1" aria-label="' + (isWeek ? '다음 주' : '다음 달') + '">›</button>'
      +     '<button type="button" class="cal-today" data-act="cal-today">오늘</button>'
      +     '<div class="cal-seg" role="group" aria-label="달력 보기">'
      +       '<button type="button" data-act="cal-view" data-view="month" class="' + (isWeek ? '' : 'on') + '" aria-pressed="' + (isWeek ? 'false' : 'true') + '">월간</button>'
      +       '<button type="button" data-act="cal-view" data-view="week" class="' + (isWeek ? 'on' : '') + '" aria-pressed="' + (isWeek ? 'true' : 'false') + '">주간</button>'
      +     '</div>'
      +   '</div>'
      +   (isWeek ? calWeekHTML(sel) : calMonthHTML(anchor))
      + '</div>'
      + '<div class="daylist c60-daylist">'
      +   '<div class="c60-lh' + (selHol ? ' hol' : '') + '">'
      +     '<b>' + dayLabel + '</b><span class="c60-lhw">' + (sel === today ? '오늘 일정' : '선택한 날 일정') + '</span>'
      +     (selHol ? '<span class="dl-hol">' + esc(selHol) + '</span>' : '')
      +     '<span class="c60-lhn">' + (rows.length ? '총 ' + rows.length + '건' : '공정 없음') + '</span>'
      +   '</div>'
      +   listHTML
      + '</div>'
      + '</section>'
      + (showBodyTools()
        ? '<div class="foot-tools">'
          +   '<button type="button" class="linkbtn util" data-act="print">인쇄</button>'
          +   '<button type="button" class="linkbtn util" data-act="pdf-save">PDF 저장</button>'
          +   '<button type="button" class="linkbtn util set" data-act="settings-open" aria-label="설정 열기">'
          +     '설정</button>'
          + '</div>'
        : '');
    /* 전체일정으로 넘어갈 때도 paintView 를 지난다 — 작성 중이던 값이 초안에 남아 돌아왔을 때 살아난다. */
    paintView(view, agendaHtml);
    /* 고른 현장 칩이 화면 밖에 있으면 그 칩이 보이게 칩 줄만 옆으로 옮긴다. */
    if (state.calSite !== 'all'){
      setTimeout(function(){
        var chip = document.querySelector('.c60 .ag-sitechip.on');
        var row = chip && chip.parentNode;
        if (!chip || !row || !row.scrollTo) return;
        var target = Math.max(0, chip.offsetLeft - 14);
        if (Math.abs(row.scrollLeft - target) > 4) row.scrollTo({ left: target, behavior: 'smooth' });
      }, 60);
    }
  }

  function calNav(dir){
    if (!dir) return;
    var anchor = calAnchor();
    if (state.calView === 'week'){
      var sel = addDays(calSelDate(), dir * 7);
      state.calSel = sel;
      state.calMonth = sel.slice(0, 7);
    } else {
      var d = new Date(anchor.getFullYear(), anchor.getMonth() + dir, 1);
      state.calMonth = fmtDate(d).slice(0, 7);
      if (String(calSelDate()).slice(0, 7) !== state.calMonth) state.calSel = null;
    }
    renderView();
  }

  /* v38.14 — 고객·시공자 화면에서 공정 이름을 누르면 그 카드로 바로 내려간다. */
  function jumpInView(taskId){
    if (!taskId) return;
    if (state.clientTab && state.clientTab !== 'tasks'){
      state.clientTab = 'tasks';
      renderTabs();
      renderView();
    }
    setTimeout(function(){
      var target = null, cards = document.querySelectorAll('#view .task');
      for (var i = 0; i < cards.length; i++){
        if (cards[i].getAttribute('data-id') === taskId){ target = cards[i]; break; }
      }
      if (!target) return;
      if (target.scrollIntoView) target.scrollIntoView({ behavior: 'smooth', block: 'center' });
      target.classList.add('sec-flash');
      setTimeout(function(){ target.classList.remove('sec-flash'); }, 1700);
    }, 80);
  }

  /* 현장/공정을 누르면 그 현장을 선택하고 공정표 탭으로 바로 간다. */
  function openAgendaTarget(siteId, taskId){
    if (!siteId || !state.sites.some(function(s){ return s.id === siteId; })) return;
    state.tab = 'schedule';
    state.subTab = 'tasks';
    selectSite(siteId);
    if (!taskId) return;
    var target = null, cards = document.querySelectorAll('#view .task');
    for (var i = 0; i < cards.length; i++){
      if (cards[i].getAttribute('data-id') === taskId){ target = cards[i]; break; }
    }
    if (!target) return;
    setTimeout(function(){
      if (target.scrollIntoView) target.scrollIntoView({ behavior: 'smooth', block: 'center' });
      target.classList.add('sec-flash');
      setTimeout(function(){ target.classList.remove('sec-flash'); }, 1700);
    }, 90);
  }

  /* ================= v38 홈 뷰 (관리자 첫 화면) =================
     위: 선택한 현장의 핵심만 담은 컴팩트 요약 카드(현장명 · 평형/동호수 · D-Day · 진행률 · 지연 · 저장소).
     아래: 오더체크처럼 성격별 카테고리(공정 · 현장 / 발송 · 공유 / 계약 · 정산 / 출력 · 문서 / 시스템 · 보안)로
     나눈 4열 아이콘 타일 — 둥근 정사각 박스 + 라벨, 자주 쓰는 타일만 검정(#1A1918)으로 강조. */
  function homeTileHTML(t, off){
    var cls = 'htile' + (t.tile ? ' tile-' + t.tile : '') + (off ? ' off' : '');
    var attrs = ' data-act="' + t.act + '"'
      + (t.sub ? ' data-sub="' + t.sub + '"' : '')
      + (t.tab ? ' data-tab="' + t.tab + '"' : '')
      + (t.scope ? ' data-scope="' + t.scope + '"' : '')
      + (t.focus ? ' data-focus="' + t.focus + '"' : '')
      + (t.tile ? ' data-tile="' + t.tile + '"' : '')
      + (t.grp ? ' data-grp="' + t.grp + '"' : '')
      + (t.pickSite ? ' data-pick-site="1"' : '')
      + (t.asForm ? ' data-as-form="1"' : '')
      + (t.req ? ' data-req="' + t.req + '"' : '')
      + (off ? ' disabled aria-disabled="true"' : '');
    var badge = (t.badge && t.badge > 0) ? '<span class="hn">' + (t.badge > 99 ? '99+' : t.badge) + '</span>' : '';
    return '<button type="button" class="' + cls + '"' + attrs + '>'
      + '<span class="hb" aria-hidden="true">' + (UI_ICON[t.icon] || '') + badge + '</span>'
      + '<span class="hl">' + esc(t.label) + '</span></button>';
  }

  /* 공정표 탭 맨 위 — 현장 카드 대신 진행률·필터·보기만 한 줄(현장명·D-day·공통정보는 홈과 `현장정보`에).
     v38.6 — 위에서 네 줄을 차지하던 진행률 박스·공정 개수 줄·상태 필터·보기 토글을
     한 블록 두 줄(진행률 + 필터/보기)로 합쳤다. 첫 화면부터 공정 리스트가 바로 보인다. */
  /* v38.14 — 고객 화면에서 입금일정·하자접수를 볼 때의 얇은 머리.
     공정표를 걷어내고 제목·D-day·진행률만 남겨서, 고른 내용이 첫 화면에 바로 들어오게 한다. */
  function clientMiniHeadHTML(site, st, ctab){
    var n = taskCountsOf(loadTasks(site.id));
    var extra = '';
    if (ctab === 'pay' && site.payments){
      var rows = payRows(site.payments), left = 0;
      for (var i = 0; i < rows.length; i++){
        var it = rows[i].item || {};
        if (it.date && !it.paid) left++;
      }
      if (left) extra = '<span>남은 입금 <b>' + left + '건</b></span>';
    }
    if (ctab === 'as' && n.total){
      var asOpen = 0, list = asOf(site);
      for (var j = 0; j < list.length; j++) if (list[j].status !== 'done') asOpen++;
      if (asOpen) extra = '<span>처리 중 <b>' + asOpen + '건</b></span>';
    }
    return '<section class="head cmini">'
      + '<div class="cmini-top">'
      +   '<div class="cmini-id">'
      +     '<div class="cmini-k"><i></i>우리 집 공사 매거진</div>'
      +     '<h1>' + esc(site.name) + '</h1>'
      +   '</div>'
      +   '<div class="cmini-dd"><b>' + esc(st.dd.value) + '</b><span>' + esc(st.dd.label) + '</span></div>'
      + '</div>'
      + '<div class="cmini-bar"><span style="width:' + st.pct + '%"></span></div>'
      + '<div class="cmini-facts"><span>진행 <b>' + st.pct + '%</b></span><span>완료 <b>' + st.done + '/' + st.total + '</b></span>' + extra + '</div>'
      + '</section>';
  }

  /* v38.14 — 공정표 머리의 상태 요약: 완료 · 진행 중 · 예정 · 지연 · 일정 미정.
     카드의 배지와 같은 기준(taskStatus)을 써서 화면과 숫자가 어긋나지 않게 한다. */
  function taskCountsOf(tasks){
    var c = { total: (tasks || []).length, done: 0, now: 0, late: 0, ready: 0, undated: 0, today: 0, lateNames: [], todayRows: [], nextRow: null };
    var today = todayStr();
    for (var i = 0; i < (tasks || []).length; i++){
      var t = tasks[i] || {};
      if (t.done){ c.done++; continue; }
      var hasStart = !!t.start, hasEnd = !!t.end;
      if (!hasStart && !hasEnd){ c.undated++; continue; }
      if (hasEnd && today > t.end){
        c.late++;
        c.lateNames.push({ id: t.id, name: t.name || '공정', days: daysBetween(toDate(t.end), toDate(today)) });
        continue;
      }
      if (hasStart && today < t.start){ c.ready++; continue; }
      c.now++;
      if (hasStart && hasEnd && t.start <= today && today <= t.end){ c.today++; c.todayRows.push(t); }
    }
    /* 다음 공정 — 아직 안 끝난 공정 중 오늘 뒤에 시작하는 가장 이른 것(목록 순서와 무관). */
    for (var j = 0; j < (tasks || []).length; j++){
      var nx = tasks[j] || {};
      if (nx.done || !nx.start || nx.start <= today) continue;
      if (!c.nextRow || nx.start < c.nextRow.start) c.nextRow = nx;
    }
    return c;
  }

  /* v38.14 — 진행률을 상태별로 나눠 그린다(완료 초록 · 진행 중 황동 · 지연 빨강 · 예정 회색).
     줄 아래 상태 칩을 누르면 그 상태만 걸러 보고, 지연은 이름과 날짜까지 바로 보인다. */
  function schedHeadHTML(site, st, tasks){
    var c = taskCols();
    var n = taskCountsOf(tasks);
    var f = ['now', 'ready', 'done', 'late', 'undated'].indexOf(state.filter) >= 0 ? state.filter : 'all';
    var total = n.total || 1;
    var seg = function(key, cls){
      var v = n[key] || 0;
      return v ? '<i class="' + cls + '" style="width:' + (v / total * 100).toFixed(2) + '%"></i>' : '';
    };
    var chip = function(key, label, num, cls){
      var on = f === key;
      return '<button type="button" class="stc' + (cls ? ' ' + cls : '') + (on ? ' on' : '') + '" data-act="filter" data-filter="' + key + '"'
        + ' aria-pressed="' + (on ? 'true' : 'false') + '">' + label + ' <b>' + num + '</b></button>';
    };
    var chips = chip('all', '전체', n.total)
      + (n.now ? chip('now', '진행 중', n.now) : '')
      + (n.ready ? chip('ready', '예정', n.ready) : '')
      + (n.done ? chip('done', '완료', n.done) : '')
      + (n.late ? chip('late', '지연', n.late, 'late') : '')
      + (n.undated ? chip('undated', '일정 미정', n.undated) : '');
    var lateNames = '';
    if (n.late){
      lateNames = '<button type="button" class="st-late" data-act="filter" data-filter="late"'
        + ' aria-label="지연된 공정만 보기">'
        + '<em>지연 ' + n.late + '</em>'
        + '<span>' + n.lateNames.slice(0, 2).map(function(x){ return esc(x.name) + ' ' + x.days + '일'; }).join(' · ')
        +   (n.lateNames.length > 2 ? ' 외 ' + (n.lateNames.length - 2) : '') + '</span>'
        + '<i class="go" aria-hidden="true">›</i></button>';
    }
    return '<section class="schedtop">'
      + '<div class="st-row">'
      +   '<div class="st-prog"><b>' + st.pct + '<i>%</i></b>'
      +     '<span>완료 <b>' + n.done + '/' + n.total + '</b></span>'
      +     (n.now ? '<span>진행 <b>' + n.now + '</b></span>' : '')
      +     (n.late ? '<span class="late">지연 <b>' + n.late + '</b></span>' : '')
      +   '</div>'
      +   '<div class="st-tools">'
      +     '<button type="button" class="st-cols" data-act="task-cols" data-cols="' + (c === '1' ? '2' : '1') + '"'
      +       ' aria-label="' + (c === '1' ? '간편보기로 바꾸기' : '사진 보기로 바꾸기') + '" title="' + (c === '1' ? '간편보기' : '사진 보기') + '">'
      +       (c === '1'
            ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg>'
            : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M8 6h13M8 12h13M8 18h13"/><path d="M3.5 6h.01M3.5 12h.01M3.5 18h.01"/></svg>')
      +     '</button>'
      +   '</div>'
      + '</div>'
      + '<div class="st-bar seg" role="img" aria-label="완료 ' + n.done + ' · 진행 중 ' + n.now + ' · 지연 ' + n.late + ' · 예정 ' + n.ready + '">'
      +   seg('done', 'done') + seg('now', 'now') + seg('late', 'late') + seg('ready', 'ready')
      + '</div>'
      + '<div class="st-chips" role="group" aria-label="공정 상태별 보기">' + chips + '</div>'
      + lateNames
      + '</section>';
  }

  /* ============================================================
     v39.84 — 공정표 시안 개편
     크림(#FCFCFD · #F4F4F5) + 에스프레소(#252422), 1.5px 라인 아이콘, 이모지 없음.
     · 상단 요약 : 원형 도넛(공정 진행률) + 전체/완료/진행중/예정 + 전체 가로 진행 바
     · 필터 줄   : 전체/완료/진행중/예정 칩 + 간트보기/일정표 전환
     · 일정표     : No · 공정명 · 일정 · 기간 · 진행률 · 상태 · 담당/연락처 · 자료
                   390px 에서는 좌측 두 칸(No·공정명)을 고정하고 나머지를 옆으로 밀어 본다.
     기존 카드(간트) 보기와 공정 수정·완료·사진·삭제 동작은 그대로 살아 있다.
     ============================================================ */
  var TASK_VIEW_KEY = 'ohau:task-view';
  /* v40.10 — 공정 팝업을 쓰는 화면인가: 관리자 공정표(일정표·간트보기 모두). 고객·시공자 화면은 예전처럼 목록 안 폼. */
  function taskSheetMode(){ return !!state.canEdit && !PARTNER_MODE && !CLIENT_MODE; }
  function taskViewMode(){
    var v = state.taskView;
    if (v !== 'table' && v !== 'gantt'){
      try { v = localStorage.getItem(TASK_VIEW_KEY) === 'gantt' ? 'gantt' : 'table'; } catch(e){ v = 'table'; }
      state.taskView = v;
    }
    return v;
  }
  function setTaskViewMode(v){
    state.taskView = (v === 'gantt') ? 'gantt' : 'table';
    try { localStorage.setItem(TASK_VIEW_KEY, state.taskView); } catch(e){}
    render();
  }

  /* 공정 상태 세 갈래 — 완료 / 진행중(지연 포함) / 예정(일정 미정 포함).
     칩 숫자와 실제 걸러지는 목록이 언제나 같도록 한 함수에서만 판정한다. */
  function taskGroupOf(t){
    if (!t) return 'plan';
    if (t.done) return 'done';
    var today = todayStr();
    if ((t.start && t.start <= today) || (t.end && t.end < today)) return 'doing';
    return 'plan';
  }
  function schedGroups(tasks){
    var g = { total: 0, done: 0, doing: 0, plan: 0 };
    for (var i = 0; i < (tasks || []).length; i++){
      g.total++;
      g[taskGroupOf(tasks[i])]++;
    }
    return g;
  }

  /* 줄별 진행률 — 완료 100%, 진행중은 시작~오늘/전체 기간, 예정 0%.
     끝났는데 체크가 안 된 공정은 95%에서 멈춘다(100%는 완료 표시의 몫). */
  function taskPct(t){
    if (!t) return 0;
    if (t.done) return 100;
    if (taskGroupOf(t) !== 'doing') return 0;
    var today = todayStr();
    if (t.start && t.end){
      var len = durDays(t.start, t.end);
      var cut = (t.end < today) ? t.end : today;
      var el = durDays(t.start, cut);
      return Math.min(95, Math.max(5, Math.round(el / len * 100)));
    }
    return 5;
  }

  /* 2026-12-02 → 12.02 (월) · 해가 다르면 27.1.08 (금) */
  function ptDateW(v){
    var d = toDate(v);
    if (!d) return '—';
    var y = d.getFullYear() !== new Date().getFullYear() ? String(d.getFullYear()).slice(2) + '.' : '';
    return y + (d.getMonth() + 1) + '.' + pad2(d.getDate()) + ' (' + CAL_WD[d.getDay()] + ')';
  }

  var PT_IC = {
    done: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10.2" fill="currentColor"/><path d="M7.4 12.4l3.1 3.1 6.2-6.4" fill="none" stroke="#FCFCFD" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    doing: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10.2" fill="currentColor"/><path d="M9.9 8.2 16.4 12l-6.5 3.8z" fill="#FCFCFD"/></svg>',
    plan: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9.3"/><path d="M12 7.4V12l3.1 1.9"/></svg>',
    gantt: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 6.5h9M7 12h10M5 17.5h7"/></svg>',
    table: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.2" y="4.5" width="17.6" height="15" rx="2"/><path d="M3.2 9.5h17.6M9.4 9.5v10"/></svg>',
    phone: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21.5 16.4v2.6a2 2 0 0 1-2.2 2 19.6 19.6 0 0 1-8.5-3 19.3 19.3 0 0 1-5.9-5.9 19.6 19.6 0 0 1-3-8.6A2 2 0 0 1 3.9 1.3h2.6a2 2 0 0 1 2 1.7c.1 1 .3 1.9.7 2.8a2 2 0 0 1-.5 2.1L7.6 9a15.7 15.7 0 0 0 5.9 5.9l1.1-1.1a2 2 0 0 1 2.1-.5c.9.4 1.8.6 2.8.7a2 2 0 0 1 2 2z"/></svg>',
    pin: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 21.2s6.8-6.1 6.8-10.9a6.8 6.8 0 1 0-13.6 0C5.2 15.1 12 21.2 12 21.2z"/><circle cx="12" cy="10.1" r="2.5"/></svg>',
    file: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.2" y="4.6" width="17.6" height="14.8" rx="2.4"/><circle cx="8.6" cy="9.6" r="1.5"/><path d="m20.4 16-4.6-4.6L5.2 19.4"/></svg>',
    more: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="12" cy="5.2" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="12" cy="18.8" r="1.6"/></svg>',
    cal: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.4" y="5" width="17.2" height="15.2" rx="2.4"/><path d="M8 3.4v3.2M16 3.4v3.2M3.4 10h17.2"/></svg>',
    layers: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m12 3.2 8.6 4.6L12 12.4 3.4 7.8z"/><path d="m3.4 12.4 8.6 4.6 8.6-4.6"/><path d="m3.4 16.9 8.6 4.6 8.6-4.6"/></svg>',
    chev: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 5.5 6.5 6.5L9 18.5"/></svg>',
    late: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10.2" fill="currentColor"/><path d="M12 6.8v6.4" stroke="#FCFCFD" stroke-width="2.3" stroke-linecap="round"/><circle cx="12" cy="16.9" r="1.35" fill="#FCFCFD"/></svg>',
    warn: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10.3 3.9 2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" fill="currentColor"/><path d="M12 9v4.6" stroke="#FCFCFD" stroke-width="2.2" stroke-linecap="round"/><circle cx="12" cy="17.1" r="1.25" fill="#FCFCFD"/></svg>',
    person: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="3.8"/><path d="M4.5 20.2c.9-3.9 3.9-5.9 7.5-5.9s6.6 2 7.5 5.9"/></svg>',
    clip: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m20.2 11.4-8.3 8.3a5.2 5.2 0 0 1-7.4-7.4l8.6-8.6a3.5 3.5 0 0 1 4.9 4.9l-8.6 8.6a1.7 1.7 0 0 1-2.5-2.5l7.9-7.9"/></svg>',
    up: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 14.5 6-6 6 6"/></svg>',
    down: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9.5 6 6 6-6"/></svg>',
    sort: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 19V5M4.5 8.5 8 5l3.5 3.5M16 5v14M12.5 15.5 16 19l3.5-3.5"/></svg>'
  };

  /* v40.04 — 공정 이름으로 고르는 공종 아이콘(선 아이콘 · 없으면 공구) */
  var PT_TRADE = [
    [/철거/, '<path d="M3.5 20.5h17"/><path d="M5 20.5v-3.2h7.6v3.2"/><path d="M7 17.3V14h3.6l1.8 3.3"/><path d="M10.6 14 14 7.6l5.2 2.6"/><path d="m19.2 10.2-.9 3.7-3.1-1.1"/>'],
    [/설비|방수|배관|수도/, '<path d="M4 10.5h7.5a2.5 2.5 0 0 1 2.5 2.5v1.5"/><path d="M4 7.5v6"/><path d="M14 14.5v1"/><path d="M12.6 18.6c0 .9.6 1.6 1.4 1.6s1.4-.7 1.4-1.6c0-1-1.4-2.6-1.4-2.6s-1.4 1.6-1.4 2.6z"/><path d="M7.5 7.5V5h5"/><path d="M10 3.5V5"/>'],
    [/창호|샷시|섀시|창문/, '<rect x="4" y="4" width="16" height="16" rx="1.2"/><path d="M12 4v16M4 12h16"/>'],
    [/목공|목재|몰딩|천장/, '<path d="m3.5 14.2 11-7.7 6 3.8-11 7.7z"/><path d="m3.5 14.2v2.6l6 3.8 11-7.7v-2.6"/><path d="m9.5 18 0 2.6"/>'],
    [/전기|조명|등기구/, '<path d="M9 17.5h6M9.8 20.5h4.4"/><path d="M12 3.5a5.8 5.8 0 0 0-3.4 10.5c.5.4.8 1 .8 1.6v1.9h5.2v-1.9c0-.6.3-1.2.8-1.6A5.8 5.8 0 0 0 12 3.5z"/>'],
    [/타일/, '<path d="m12 3.5 8.5 4.6L12 12.7 3.5 8.1z"/><path d="m3.5 12.3 8.5 4.6 8.5-4.6"/><path d="m3.5 16.3 8.5 4.6 8.5-4.6"/><path d="m7.8 5.8 8.4 4.6M16.2 5.8l-8.4 4.6"/>'],
    [/필름|시트/, '<path d="M5 9.5 15.5 4l3.5 6.5L8.5 16z"/><path d="M8.5 16 6 20.5"/><path d="m5 9.5-1.5 4 2.5 7"/><path d="m9 8 2.6 4.6M12.4 6.2l2.6 4.6"/>'],
    [/도배|도장|페인트|벽지|탄성/, '<rect x="4" y="3.5" width="13" height="5.5" rx="1.4"/><path d="M17 6.2h2.5v4.6H11v3.2"/><rect x="9.6" y="14" width="2.8" height="6.5" rx="1"/>'],
    [/마루|장판|바닥/, '<path d="M4 20 7 4h4l-3 16zM11 20 14 4h4l-3 16z"/><path d="M5.5 12h4.6M12.5 12h4.6"/>'],
    [/가구|중문|싱크|붙박이|수납/, '<rect x="4" y="3.5" width="16" height="17" rx="1.2"/><path d="M12 3.5v17M4 11h16"/><path d="M10 15.5v1.6M14 15.5v1.6"/>'],
    [/청소|정리|준공/, '<path d="m14.5 3.5-4 8"/><path d="M8.2 11.2 13 13.6l-1 2.2c-.8 1.9-2.9 4.1-6.8 4.7 0-3 1-6.4 2.9-8.7z"/><path d="m9.4 17.4 1.6.8"/>'],
    [/욕실|도기|수전|화장실/, '<path d="M4 12.5h16v1.5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5z"/><path d="M6 12.5V6.2A2.2 2.2 0 0 1 10.2 5"/><path d="M8 19l-1 1.5M16 19l1 1.5"/>']
  ];
  function ptTradeIcon(name){
    var nm = String(name || '');
    for (var i = 0; i < PT_TRADE.length; i++){
      if (PT_TRADE[i][0].test(nm)) return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + PT_TRADE[i][1] + '</svg>';
    }
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14.7 6.3a4 4 0 0 0 5 5L12 19a2.1 2.1 0 0 1-3-3z"/><path d="m5 5 4.5 4.5"/><path d="M3.5 7.5 7.5 3.5"/></svg>';
  }
  window.__hhauzPtTradeIcon = ptTradeIcon;

  /* v40.19 — 공정표 한 화면: 상단 요약(도높·숫자·공사기간·현장정보/고객정보 한 줄). */
  function ptxDateW(v){
    var d = toDate(v);
    if (!d) return '—';
    /* 요일은 폰 한 줄에 다 담기도록 따로 감싼다(.ptx-wd — 좀은 화면에서 접힌다) */
    return (d.getMonth() + 1) + '.' + pad2(d.getDate()) + ' <i class="ptx-wd">(' + CAL_WD[d.getDay()] + ')</i>';
  }
  function ptxMD(v){
    var d = toDate(v);
    if (!d) return '—';
    var y = d.getFullYear() !== new Date().getFullYear() ? String(d.getFullYear()).slice(2) + '.' : '';
    return y + (d.getMonth() + 1) + '.' + pad2(d.getDate());
  }
  function ptxMode(){ return state.ptxMode === 'month' ? 'month' : 'week'; }
  /* v40.57 — 대표님 시안(공정표 화면)대로 요약 카드를 다시 짰다.
     도넛 오른쪽: `전체 공정 진행률` 제목 → `12개 공정 | 공사기간 12.02 ~ 12.23` 한 줄 → 진행 막대 → 상태 4칸.
     `현장정보 · 고객정보`는 카드 아래 2열 가로 풀폭 버튼으로 내렸다(예전엔 오른쪽에 작게 붙어 있었다). */
  function schedSummaryHTML(site, st, tasks){
    var g = schedGroups(tasks);
    var lateN = taskCountsOf(tasks).late || 0;
    var pct = g.total ? Math.round(g.done / g.total * 100) : 0;
    var C = 2 * Math.PI * 41;
    var off = C * (1 - pct / 100);
    var days = (site.start && site.end) ? durDays(site.start, site.end) : 0;
    var period = (site.start && site.end)
      ? '<b>' + ptxMD(site.start) + ' ~ ' + ptxMD(site.end) + '</b>'
      : '<b>기간 미정</b>';
    return '<section class="ptx-sum">'
      + '<div class="pt-donut ptx-dn" role="img" aria-label="공정 진행률 ' + pct + '%">'
      +   '<svg viewBox="0 0 100 100" aria-hidden="true">'
      +     '<circle class="bg" cx="50" cy="50" r="41"></circle>'
      +     '<circle class="fg" cx="50" cy="50" r="41" stroke-dasharray="' + C.toFixed(1) + '" stroke-dashoffset="' + off.toFixed(1) + '"></circle>'
      +   '</svg>'
      +   '<span class="pt-dc"><b>' + pct + '<i>%</i></b><em>공정 진행률</em></span>'
      + '</div>'
      + '<div class="ptx-sum-b">'
      +   '<div class="ptx-sum-t">전체 공정 진행률</div>'
      +   '<div class="ptx-sum-meta">'
      +     '<span class="ptx-sm-n"><b>' + g.total + '</b>개 공정</span>'
      +     '<i class="ptx-sm-d" aria-hidden="true"></i>'
      +     '<span class="ptx-sm-p">공사기간 ' + period + '</span>'
      +   '</div>'
      +   '<div class="pt-sum-bar" role="img" aria-label="공정 진행률 ' + pct + '%"><span style="width:' + pct + '%"></span></div>'
      +   '<div class="ptx-sum-row">'
      +     '<span class="pt-sr done">' + PT_IC.done + '완료 <b>' + g.done + '</b></span>'
      +     '<i class="pt-div" aria-hidden="true"></i>'
      +     '<span class="pt-sr doing">' + PT_IC.doing + '진행중 <b>' + g.doing + '</b></span>'
      +     '<i class="pt-div" aria-hidden="true"></i>'
      +     '<span class="pt-sr plan">' + PT_IC.plan + '예정 <b>' + g.plan + '</b></span>'
      +     (lateN ? '<i class="pt-div" aria-hidden="true"></i><span class="pt-sr late">' + PT_IC.late + '지연 <b>' + lateN + '</b></span>' : '')
      +   '</div>'
      + '</div>'
      + '<div class="ptx-acts">'
      +   '<button type="button" class="ptx-ab" data-act="edit-site">' + PT_IC.pin + '현장정보</button>'
      +   '<button type="button" class="ptx-ab" data-act="client-info">' + PT_IC.person + '고객정보</button>'
      + '</div>'
      + '</section>';
  }

  /* v40.06 — 공정표와 같은 요약 카드(도넛 · 숫자 줄 · 막대)를 AS · 입금일정 · 추가견적도 같이 쓴다.
     o = { pct, cap(도넛 아래 글), title(HTML), items:[{ cls: done|doing|plan|late, label, num }], id } */
  function ucSumHTML(o){
    var pct = Math.max(0, Math.min(100, Math.round(Number(o.pct) || 0)));
    var C = 2 * Math.PI * 41;
    var off = C * (1 - pct / 100);
    var items = (o.items || []).map(function(it){
      return '<span class="pt-sr ' + it.cls + '">' + (PT_IC[it.cls] || '') + esc(it.label) + ' <b>' + it.num + '</b></span>';
    }).join('<i class="pt-div" aria-hidden="true"></i>');
    return '<section class="pt-sum uc-sum"' + (o.id ? ' id="' + o.id + '"' : '') + '>'
      + '<div class="pt-donut" role="img" aria-label="' + esc(o.cap || '') + ' ' + pct + '%">'
      +   '<svg viewBox="0 0 100 100" aria-hidden="true">'
      +     '<circle class="bg" cx="50" cy="50" r="41"></circle>'
      +     '<circle class="fg" cx="50" cy="50" r="41" stroke-dasharray="' + C.toFixed(1) + '" stroke-dashoffset="' + off.toFixed(1) + '"></circle>'
      +   '</svg>'
      +   '<span class="pt-dc"><b>' + pct + '<i>%</i></b><em>' + esc(o.cap || '') + '</em></span>'
      + '</div>'
      + '<div class="pt-sum-r">'
      +   '<div class="pt-sum-t">' + (o.title || '') + '</div>'
      +   '<div class="pt-sum-row">' + items + '</div>'
      +   '<div class="pt-sum-bar" role="img" aria-label="' + esc(o.cap || '') + ' ' + pct + '%"><span style="width:' + pct + '%"></span></div>'
      + '</div>'
      + '</section>';
  }
  window.__hhauzUcSumHTML = ucSumHTML;

  /* v40.07 — ① 공정 팝업: 맨 위 큰 버튼 3개(완료 처리 · 사진 올리기 · 오늘부터 다시) + 시공 담당 전화·문자 + 예전 공정수정 폼 그대로.
     배경을 누르거나 × · 취소 · 뒤로가기로 닫힌다(closeEditor). */
  /* v40.08 — ③ 공정 팝업(대표님 그림 `신규 공정 등록`): 머리(아이콘 · 신규 공정 등록/공정 수정 · 상태 · ×)
     · 탭 3개(새 공정: 공정 등록 / 있던 공정: 완료 처리 · 사진 올리기 · 오늘부터 다시) · 예전 공정수정 폼 그대로 · 큰 `등록하기`/`저장하기`. */
  function taskSheetHTML(site, tasks){
    var idx = findTask(tasks, state.editingTask);
    if (idx < 0) return '';
    var t = tasks[idx];
    var id = esc(t.id);
    var isNew = state.newTaskId === t.id;
    var pcount = Array.isArray(t.photos) ? t.photos.length : 0;
    var wname = [t.workerName || t.assignee, t.workerTitle].filter(Boolean).join(' ');
    var digits = String(t.workerPhone || '').replace(/[^0-9]/g, '');
    var contact = digits.length >= 9
      ? '<div class="tsh-who"><span class="tsh-who-t"><b>' + esc(wname || '시공 담당') + '</b><em>' + esc(telDisplay(t.workerPhone)) + '</em></span>'
        + '<a class="tsh-cbtn" href="' + esc(telHref(t.workerPhone)) + '" aria-label="전화 걸기">' + PT_IC.phone + '</a>'
        + '<a class="tsh-cbtn" href="sms:' + digits + '" aria-label="문자 보내기"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/></svg></a></div>'
      : '';
    var tab = function(act, cls, icon, label){
      return '<button type="button" class="tsh-tab ' + cls + '" data-act="' + act + '" data-id="' + id + '">'
        + '<span aria-hidden="true">' + icon + '</span><b>' + label + '</b></button>';
    };
    var p = ptPillInfo(t);
    var pill = '<span class="tsh-pill ' + p.bcls + '"><i aria-hidden="true"></i>' + p.badge + ((p.bcls === 'doing' || p.bcls === 'late') ? ' ' + p.pct + '%' : '') + '</span>';
    var form = editorHTML(t, idx, tasks.length)
      .replace('<button type="submit" class="btn primary sm">저장</button>', '<button type="submit" class="btn primary sm tsh-submit">' + (isNew ? '등록하기' : '저장하기') + '</button>');
    return '<div class="tsh" id="taskSheet">'
      + '<button type="button" class="tsh-bg" data-act="cancel-edit" aria-label="공정 팝업 닫기"></button>'
      + '<div class="tsh-sheet pop-card" role="dialog" aria-modal="true" aria-label="' + esc(t.name) + ' 공정">'
      +   popHeadHTML(PT_IC.layers, isNew ? '신규 공정 등록' : '공정 수정', isNew ? '' : pad2(idx + 1) + '. ' + (t.name || ''), 'cancel-edit', isNew ? '' : pill)
      +   '<div class="tsh-tabs">'
      +     (isNew ? tab('tsh-name', 'on', PT_IC.layers, '공정 등록')
                   : (t.done ? tab('tsh-done', 'done', PT_IC.done, '완료 취소') : tab('tsh-done', 'on', PT_IC.done, '완료 처리')))
      +     tab('tsh-photos', '', '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2.5"/><circle cx="9" cy="10" r="2"/><path d="m21 16-5-5-9 9"/></svg>', '사진 올리기' + (pcount ? ' ' + pcount : ''))
      +     tab('tsh-resched', '', PT_IC.cal, '오늘부터 다시')
      +   '</div>'
      +   contact
      +   form
      + '</div></div>';
  }
  /* v40.08 — ④ 등록 완료 팝업: 큰 보라 체크 · `공정이 등록되었습니다.` · 공정 이름/날짜 · 계속 추가 / 확인 */
  function taskDonePopHTML(){
    var d = state.taskDone;
    if (!d) return '';
    var days = (d.start && d.end) ? durDays(d.start, d.end) : 1;
    return '<div class="tsh tdone" id="taskDonePop">'
      + '<button type="button" class="tsh-bg" data-act="tdone-ok" aria-label="닫기"></button>'
      + '<div class="tsh-sheet pop-card tdone-card" role="dialog" aria-modal="true" aria-label="공정 등록 완료">'
      +   '<button type="button" class="pop-x tdone-x" data-act="tdone-ok" aria-label="닫기">' + POP_IC.x + '</button>'
      +   '<span class="tdone-ok" aria-hidden="true">' + POP_IC.check + '</span>'
      +   '<h3 class="tdone-t">공정이 등록되었습니다.</h3>'
      +   '<div class="tdone-box"><span class="tdone-ic">' + PT_IC.layers + '</span><span class="tdone-tx"><b>' + esc(d.name || '') + '</b>'
      +     '<em>' + PT_IC.cal + esc((d.start || '').replace(/-/g, '.') + ' ~ ' + (d.end || '').replace(/-/g, '.') + ' (' + days + '일)') + '</em></span></div>'
      +   '<div class="tdone-acts"><button type="button" class="pop-sub" data-act="tdone-more">계속 추가</button>'
      +   '<button type="button" class="pop-go" data-act="tdone-ok">확인</button></div>'
      + '</div></div>';
  }

  function schedToolbarHTML(tasks){
    var g = schedGroups(tasks);
    var n = taskCountsOf(tasks);
    var f = state.filter;
    var onOf = function(key){
      if (key === 'all') return f === 'all' || ['done', 'doing', 'plan'].indexOf(f) < 0;
      if (key === 'done') return f === 'done';
      if (key === 'late') return f === 'late';
      if (key === 'doing') return f === 'doing' || f === 'now';
      return f === 'plan' || f === 'ready' || f === 'undated';
    };
    var chip = function(key, label, num){
      var on = onOf(key);
      return '<button type="button" class="pt-chip c-' + key + (on ? ' on' : '') + '" data-act="filter" data-filter="' + key
        + '" aria-pressed="' + (on ? 'true' : 'false') + '">' + label + ' <b>' + num + '</b></button>';
    };
    var mode = ptxMode();
    return '<div class="ptx-bar">'
      + '<div class="pt-chips" role="group" aria-label="공정 상태별 보기">'
      /* v40.04 — 대표님 그림 순서: 전체 · 지연 · 진행중 · 예정 · 완료 (지연은 0건이어도 보인다) */
      +   chip('all', '전체', g.total) + chip('late', '지연', n.late || 0) + chip('doing', '진행중', g.doing) + chip('plan', '예정', g.plan) + chip('done', '완료', g.done)
      + '</div>'
      + '<div class="ptx-bar-r">'
      /* v40.57 — 보이는 기간을 옮기는 `‹ 이전 · 오늘 · 다음 ›` (주간표 2주 · 월간표 1달) */
      +   '<div class="ptx-nav" role="group" aria-label="기간 이동">'
      +     '<button type="button" class="ptx-nb prev" data-act="ptx-shift" data-dir="-1" aria-label="이전 기간">' + PT_IC.chev + '</button>'
      +     '<button type="button" class="ptx-nb today" data-act="ptx-shift" data-dir="0">오늘</button>'
      +     '<button type="button" class="ptx-nb next" data-act="ptx-shift" data-dir="1" aria-label="다음 기간">' + PT_IC.chev + '</button>'
      +   '</div>'
      +   '<div class="ptx-seg" role="group" aria-label="공정표 기간">'
      +     '<button type="button" class="ptx-sg' + (mode === 'week' ? ' on' : '') + '" data-act="ptx-mode" data-mode="week" aria-pressed="' + (mode === 'week' ? 'true' : 'false') + '">주간표</button>'
      +     '<button type="button" class="ptx-sg' + (mode === 'month' ? ' on' : '') + '" data-act="ptx-mode" data-mode="month" aria-pressed="' + (mode === 'month' ? 'true' : 'false') + '">월간표</button>'
      +   '</div>'
      +   '<button type="button" class="ptx-add" data-act="add-task"><span aria-hidden="true">+</span>공정 추가</button>'
      + '</div>'
      + '</div>';
  }

  /* ============================================================
     v40.19 — 공정표 한 화면 (좌: 공정 목록 / 우: 간트 타임라인)
     · PC(≥900px): 목록과 타임라인을 좌우로 나란히 — 같은 높이의 줄로 맞춘다
     · 폰: 목록 표를 위에, 주간/월간 타임라인을 아래에 세로로 붙인다(가로 깨짐 없음)
     · 기간표 창은 오늘을 기준으로: 주간표=이번 주 월요일부터 14일, 월간표=이번 달 1일부터 말일
     ============================================================ */
  /* v40.57 — 대표 지시(#40042): 창을 주 단위로 자르지 않고, **이 현장 공정의 처음 시작일부터
     마지막 종료일까지** 날짜 열을 만든다. 그래서 `01 철거` 부터 `12 입주청소` 까지 모두
     제 날짜 칸에 색 막대로 그려진다(범위 밖 `< … >` 칩 없음). 길면 달력만 가로로 스크롤한다. */
  function ptxRange(tasks){
    var min = '', max = '';
    (tasks || []).forEach(function(t){
      var a = t.start || t.end, b = t.end || t.start;
      if (!a) return;
      if (!min || a < min) min = a;
      if (!max || b > max) max = b;
    });
    var today = todayStr();
    if (!min){ min = today; max = addDays(today, 13); }
    var first = toDate(min), last = toDate(max);
    /* 주 머리(월~일)에 맞춰 앞뒤를 조금 늘리고, 최소 14일은 채운다. */
    var back = first.getDay() === 0 ? 6 : first.getDay() - 1;
    var start = addDays(min, -back);
    var tail = last.getDay() === 0 ? 0 : 7 - last.getDay();
    var end = addDays(max, tail);
    var n = daysBetween(toDate(start), toDate(end)) + 1;
    if (n < 14) end = addDays(start, 13);
    return { start: start, end: end };
  }
  function ptxWindow(mode, tasks){
    var today = todayStr();
    var r = ptxRange(tasks);
    var days = [];
    var n = daysBetween(toDate(r.start), toDate(r.end)) + 1;
    for (var i = 0; i < n; i++) days.push(addDays(r.start, i));
    return { start: r.start, end: r.end, days: days, today: today, mode: mode };
  }
  function ptxWeeks(win){
    var out = [], cur = null;
    win.days.forEach(function(ds, i){
      var d = toDate(ds);
      if (!cur || i === 0 || d.getDay() === 1){
        /* v40.57 — 주 번호는 그 주가 시작하는 날짜로 센다(월을 넘겨도 `12월 1주` 가 어긋나지 않게). */
        cur = { s: ds, e: ds, m: d.getMonth() + 1, n: Math.ceil(d.getDate() / 7), len: 1 };
        out.push(cur);
      } else { cur.e = ds; cur.len++; }
    });
    return out;
  }
  function ptxTintHTML(win){
    var n = win.days.length, out = '';
    win.days.forEach(function(ds, i){
      var d = toDate(ds), wd = d.getDay(), hol = isHoliday(ds);
      var cls = ds === win.today ? 't' : ((hol || wd === 0) ? 's' : (wd === 6 ? 'a' : ''));
      if (!cls) return;
      out += '<i class="' + cls + '" style="left:' + (i / n * 100).toFixed(3) + '%;width:' + (100 / n).toFixed(3) + '%"></i>';
    });
    /* v40.28 — 주 경계선(12월 1주 | 12월 2주)과 오늘 세로선을 막대 뒤에 또렷하게 긋는다. */
    var acc = 0;
    ptxWeeks(win).forEach(function(w, k){
      if (k) out += '<i class="wk" style="left:' + (acc / n * 100).toFixed(3) + '%"></i>';
      acc += w.len;
    });
    var ti = win.days.indexOf(win.today);
    if (ti >= 0) out += '<i class="td" style="left:' + (ti / n * 100).toFixed(3) + '%"></i>';
    return out ? '<div class="ptx-tint" aria-hidden="true">' + out + '</div>' : '';
  }
  function ptxHeadHTML(win){
    var weeks = ptxWeeks(win).map(function(w){
      return '<span class="ptx-wk" style="flex:' + w.len + '"><b>' + w.m + '월 ' + w.n + '주</b>'
        + '<em>(' + ptxMD(w.s) + ' ~ ' + ptxMD(w.e) + ')</em></span>';
    }).join('');
    var days = win.days.map(function(ds){
      var d = toDate(ds), wd = d.getDay(), hol = isHoliday(ds);
      var cls = ds === win.today ? ' is-today' : ((hol || wd === 0) ? ' is-sun' : (wd === 6 ? ' is-sat' : ''));
      return '<span class="ptx-d' + cls + '"><i>' + CAL_WD[wd] + '</i><b>' + pad2(d.getDate()) + '</b></span>';
    }).join('');
    return '<div class="ptx-th">' + weeks + '</div><div class="ptx-dh">' + days + '</div>';
  }
  /* v40.24 — 막대 한 칸(하루)이 화면에서 몇 px인지 어림한다. 공정명을 막대 안에 넣을지
     바로 옆에 붙일지 고르는 데만 쓴다(빗나가면 그린 뒤 ptxFitBarLabels가 바로잡는다). */
  function ptxDayPx(n, mode){
    /* v40.57 — 달력은 이제 가로로 늘어나므로(칸 너비 고정) 하루가 몇 px 인지 그대로 쓴다. */
    var w = (typeof window !== 'undefined' && window.innerWidth) ? window.innerWidth : 900;
    var narrow = w < 900;
    /* v40.60 — 대표 지시(#40225): 칸이 좁아 `✓` 만 찍히던 문제. 날짜 칸을 넓혀
       `✓ 철거` · `진행 95%` · `▲ 지연` 이 막대 안에서 실제로 읽히게 한다. */
    if (mode === "month" || state.ptxMode === "month") return narrow ? 17 : 34;
    return narrow ? 30 : 50;
  }
  /* v40.24 — 막대 안에 넣은 공정명이 칸에 다 안 들어가면 막대 옆으로 옮긴다.
     v40.57 — 시안대로 막대 **안**에만 상태를 적으므로(옆으로 튀어나오던 글자 없앰) 이 보정은 더 쓰지 않는다.
     함수는 그대로 두어 부르는 곳이 깨지지 않게 한다. */
  function ptxFitBarLabels(root){ return; }
  function ptxFitBarLabelsOld(root){
    if (!root || !root.querySelectorAll) return;
    var labs = root.querySelectorAll('.ptx-bl.in');
    for (var i = 0; i < labs.length; i++){
      var lab = labs[i];
      if (lab.scrollWidth <= lab.clientWidth + 1) continue;
      var tr = lab.parentNode, bar = tr ? tr.querySelector('.ptx-b') : null;
      if (!bar) continue;
      var trW = tr.clientWidth || 1;
      var startPct = bar.offsetLeft / trW * 100;
      var endPct = (bar.offsetLeft + bar.offsetWidth) / trW * 100;
      var roomR = 100 - endPct, roomL = startPct;
      var toRight = roomR >= 26 || roomR >= roomL;
      lab.className = lab.className.replace(/(^|\s)in(\s|$)/, '$1side$2');
      if (toRight){
        lab.style.left = 'calc(' + endPct.toFixed(3) + '% + 5px)';
        lab.style.right = 'auto';
        lab.style.maxWidth = 'calc(' + Math.max(6, roomR).toFixed(3) + '% - 8px)';
      } else {
        lab.style.left = 'auto';
        lab.style.right = 'calc(' + (100 - startPct).toFixed(3) + '% + 5px)';
        lab.style.maxWidth = 'calc(' + Math.max(6, roomL).toFixed(3) + '% - 8px)';
      }
    }
  }
  /* v40.28 — 공정 수에 맞춰 줄 높이를 계산한다. 공정표 안에는 스크롤이 없다.
     PC는 목록·주간표 줄이 1:1로 서도록 같은 높이를 쓰고, 폰은 목록·주간표가 위아래로
     나뉘어 있으니 (남는 높이 - 머리 높이) 를 두 칸에 나눠 담는다. */
  function ptxFitEl(x){
    var list = x.querySelector('.ptx-list'), tl = x.querySelector('.ptx-tl');
    if (!list || !tl) return;
    var n = x.querySelectorAll('.ptx-tr').length;
    if (!n) return;
    var H = x.clientHeight;
    if (!H) return;
    var lh = list.querySelector('.ptx-lh');
    var listHead = (lh && lh.offsetHeight) || 0;
    var th = tl.querySelector('.ptx-th'), dh = tl.querySelector('.ptx-dh');
    var tlHead = ((th && th.offsetHeight) || 0) + ((dh && dh.offsetHeight) || 0);
    var wide = (typeof window !== 'undefined' ? window.innerWidth : 1200) >= 1180;
    var rh, tight = false;
    if (wide){
      rh = (Math.min(H - listHead, H - tlHead) - 3) / n;
      tight = rh < 16;
      rh = Math.max(16, Math.min(50, rh));
      x.style.removeProperty('--ptx-list-h');
    } else {
      var gap = 6;
      /* 목록 테두리 2px + 주간표 테두리 2px + 여유 2px를 빼야 아래 칸이 넘치지 않는다 */
      rh = (H - gap - listHead - tlHead - 6) / (2 * n);
      tight = rh < 12;
      rh = Math.max(12, Math.min(30, rh));
      /* 목록 칸 높이 = 머리(폰은 숨김) + 줄 n개 + 위아래 테두리 2px */
      x.style.setProperty('--ptx-list-h', (listHead + n * rh + 2).toFixed(2) + 'px');
    }
    /* 소수점까지 써서 남는 여백 없이 꽉 채운다(목록·주간표 줄이 1:1로 선다). */
    x.style.setProperty('--ptx-rh', rh.toFixed(2) + 'px');
    x.__ptxRh = rh;
    /* 아주 많은 공정(20개 이상)이라 15px 밑으로 줄여야 할 때만 스크롤을 허용한다. */
    x.classList.toggle('ptx-tight', tight);
  }
  function ptxFitRows(root){
    if (!root || !root.querySelector) return;
    var x = root.querySelector('.ptx-x');
    if (!x) return;
    ptxFitEl(x);
    /* 글꼴·탭바 높이가 늦게 자리 잡거나 창 크기가 바뀌면 다시 맞춘다.
       (처음 그릴 때는 요약 카드가 아직 큰 글꼴로 재어져 실제보다 높게 잡힌다) */
    if (typeof ResizeObserver === 'function' && !x.__ptxRo){
      x.__ptxRo = new ResizeObserver(function(){ ptxFitEl(x); });
      x.__ptxRo.observe(x);
    }
    [120, 400, 900].forEach(function(ms){
      setTimeout(function(){ if (x.isConnected && x.clientHeight) ptxFitEl(x); }, ms);
    });
    try {
      if (document.fonts && document.fonts.ready && !x.__ptxFont){
        x.__ptxFont = true;
        document.fonts.ready.then(function(){ if (x.isConnected && x.clientHeight) ptxFitEl(x); });
      }
    } catch(e){}
  }
  window.__hhauzPtxFitRows = ptxFitRows;
  if (typeof window !== 'undefined' && !window.__hhauzPtxRz){
    window.__hhauzPtxRz = true;
    var ptxRzT = 0;
    window.addEventListener('resize', function(){
      clearTimeout(ptxRzT);
      ptxRzT = setTimeout(function(){
        if (!document.body.classList.contains('ptx-one')) return;
        var v = document.getElementById('view');
        if (v) ptxFitRows(v);
      }, 140);
    });
  }

  /* 간트 막대 — v40.24: 막대 안(또는 바로 옆)에 공정명을 함께 적는다.
     기간 밖 공정도 날짜만 두지 않고 `공정명 · 12.01~12.03`으로 알린다. */
  function ptxBarHTML(win, t){
    var n = win.days.length;
    var nm = String(t.name || '').trim() || '공정';
    if (!t.start && !t.end) return '<span class="ptx-away" style="left:4px" title="' + esc(nm + ' · 일정 미정') + '">' + esc(nm) + ' · 일정 미정</span>';
    var s = t.start || t.end, e = t.end || t.start;
    var i0 = daysBetween(toDate(win.start), toDate(s));
    var i1 = daysBetween(toDate(win.start), toDate(e));
    var pi = ptPillInfo(t);
    var span = ptxMD(s) + (s === e ? '' : '~' + ptxMD(e));
    /* v40.57 — 창 밖(지난주·다음주) 공정은 달력에 칩을 띄우지 않는다. 왼쪽 목록에 이름·상태·기간이 다 있고,
       날짜 칸을 뚫고 나오던 회색 칩이 헤더·칸과 겹쳐 지저분했다(대표 지시 #40029). `‹ 이전 / 다음 ›` 으로 본다. */
    if (i1 < 0 || i0 > n - 1) return '';
    var a = Math.max(0, i0), b = Math.min(n - 1, i1);
    var left = a / n * 100, width = (b - a + 1) / n * 100;
    /* v40.57 — 시안대로 막대 안에 상태를 적는다(밖으로 튀어나오던 공정명·`새 공정` 글자를 없앴다).
       완료 = ✓ · 진행중 = `진행 95%` · 지연 = `▲ 지연` · 예정 = 공정명(들어갈 때만).
       좁아서 다 안 들어가면 짧은 표기로 줄이고, 그것도 안 되면 글자를 두지 않는다(막대 색·상태 칸으로 읽힌다). */
    var fontPx = (typeof window !== 'undefined' && window.innerWidth && window.innerWidth <= 1179) ? 10.5 : 11.5;
    var barPx = (b - a + 1) * ptxDayPx(n, win.mode);
    var fits = function(txt, pad){
      var w = 0;
      for (var k = 0; k < txt.length; k++) w += (txt.charCodeAt(k) > 127 ? fontPx : fontPx * 0.56);
      return barPx >= w + (pad == null ? 10 : pad);
    };
    var labIn = '', labIcon = '', labBadge = '';
    var okSvg = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12.4 4.6 4.6L19 7"/></svg>';
    /* v40.60 — 대표 지시(#40225): `✓` 하나만 찍혀 무슨 공정인지 안 보이던 막대.
       이제 막대 안에 `✓ 공정명` · `진행 95%` · `▲ 지연` 을 그대로 적는다(칸도 넓혔다).
       아주 좁은 달(1일)에서만 글자를 줄이고, 그래도 안 들어가면 아이콘·퍼센트만 남긴다. */
    if (pi.bcls === 'done'){
      if (fits('✓ ' + nm)) labIn = '✓ ' + esc(nm);
      else if (fits(nm, 8)) labIn = esc(nm);
      else if (barPx >= 18) labIcon = okSvg;
    } else if (pi.bcls === 'late'){
      if (fits('▲ 지연 ' + pi.pct + '%')) labIn = '▲ 지연 ' + pi.pct + '%';
      else if (fits('▲ 지연', 8)) labIn = '▲ 지연';
      else labBadge = '▲ 지연';
    } else if (pi.bcls === 'doing'){
      if (fits('진행 ' + pi.pct + '%')) labIn = '진행 ' + pi.pct + '%';
      /* v40.60 — 하루짜리 막대는 퍼센트보다 공정명이 먼저 읽힌다. */
      else if (fits(nm, 8)) labIn = esc(nm);
      else if (fits(pi.pct + '%', 6)) labIn = pi.pct + '%';
      else labBadge = pi.pct + '%';
    } else {
      if (fits(nm)) labIn = esc(nm);
      else if (fits(nm, 6)) labIn = esc(nm);
    }
    var labStyle = 'left:' + left.toFixed(3) + '%';
    var labCls = 'ptx-bl in b-' + pi.bcls;
    if (labIcon || labIn) labStyle += ';width:' + width.toFixed(3) + '%';
    if (labBadge) labCls += ' bl-badge';
    var label = (labIn || labIcon || labBadge)
      ? '<span class="' + labCls + (labIcon ? ' has-ic' : '') + '" style="' + labStyle + '">'
          + (labIcon ? labIcon : '') + (labIn || labBadge ? '<b>' + (labIn || labBadge) + '</b>' : '') + '</span>'
      : '';
    return '<i class="ptx-b ' + pi.bcls + (i0 < 0 ? ' off-l' : '') + (i1 > n - 1 ? ' off-r' : '') + '"'
      + ' style="left:' + left.toFixed(3) + '%;width:' + width.toFixed(3) + '%"'
      + ' title="' + esc(nm + ' · ' + span) + '"></i>' + label;
  }
  function ptxRowHTML(site, t, order){
    var pi = ptPillInfo(t);
    var pcount = Array.isArray(t.photos) ? t.photos.length : 0;
    /* v40.28 — 폰 한 줄 행에 들어가도록 `12.02~12.09`로 붙여 쓴다(같은 날은 하나만). */
    var dates = (t.start || t.end)
      ? (t.start && t.end && t.start !== t.end ? ptxMD(t.start) + '~' + ptxMD(t.end) : ptxMD(t.start || t.end))
      : '미정';
    var pct = pi.pct;
    return '<div class="ptx-r ' + pi.bcls + '" data-act="edit" data-id="' + esc(t.id) + '">'
      + '<span class="c-no">' + pad2(order + 1) + '</span>'
      + '<span class="c-nm"><b>' + esc(t.name) + '</b>'
      +   (pcount ? '<em class="c-ph">' + PT_IC.clip + pcount + '</em>' : '') + '</span>'
      + '<span class="c-st"><span class="ptx-st ' + pi.bcls + '">' + pi.sicon + '<b>' + pi.badge + '</b>'
      +   ((pi.bcls === 'doing' || pi.bcls === 'late') ? '<em>' + pct + '%</em>' : '') + '</span></span>'
      + '<span class="c-dt">' + esc(dates) + '</span>'
      + '<span class="c-pc"><i><b style="width:' + pct + '%"></b></i><em>' + pct + '%</em></span>'
      + '<button type="button" class="c-mo" data-act="task-menu" data-id="' + esc(t.id) + '" aria-label="' + esc(t.name) + ' 공정 관리">' + PT_IC.chev + '</button>'
      + '</div>';
  }
  function ptxGridHTML(site, rows, tasks){
    var mode = ptxMode();
    var win = ptxWindow(mode, tasks);
    var head = '<div class="ptx-lh"><span class="c-no">No</span><span class="c-nm">공정명</span><span class="c-st">상태</span><span class="c-dt">기간</span><span class="c-pc">공정률</span><span class="c-mo"></span></div>';
    var list = rows.map(function(r){ return ptxRowHTML(site, r.t, r.i); }).join('');
    /* v40.57 — 날짜 칸 너비: 주간표 34px(폰 28px) · 월간표 18px(폰 15px). 모자라면 달력만 가로 스크롤. */
    var narrow = (typeof window !== 'undefined' && window.innerWidth && window.innerWidth < 900);
    /* v40.60 — 날짜 칸을 넓혀 막대 안 상태 글자가 읽히게(주간표 PC 50px · 폰 30px). */
    var colw = mode === 'month' ? (narrow ? 17 : 34) : (narrow ? 30 : 50);
    var ti = win.days.indexOf(win.today);
    return '<div class="ptx-x' + (mode === 'month' ? ' is-month' : '') + '" style="--n:' + win.days.length + ';--colw:' + colw + 'px" data-today-idx="' + ti + '">'
      + '<div class="ptx-list" role="list" aria-label="공정 ' + rows.length + '개">' + head + list + '</div>'
      + '<div class="ptx-tl">'
      +  '<div class="ptx-tlscroll">'
      +   '<div class="ptx-tlin">'
      +     ptxTintHTML(win)
      +     ptxHeadHTML(win)
      +     '<div class="ptx-tb">' + rows.map(function(r){
              return '<div class="ptx-tr ' + ptPillInfo(r.t).bcls + '" data-act="edit" data-id="' + esc(r.t.id) + '" title="' + esc((r.t.name || '') + ' · 눌러서 수정') + '">'
                + '<span class="ptx-rl" aria-hidden="true">' + pad2(r.i + 1) + '</span>'
                + ptxBarHTML(win, r.t) + '</div>';
            }).join('') + '</div>'
      +   '</div>'
      +  '</div>'
      + '</div>'
      + '</div>';
  }

  /* v40.04 — 공정표(일정표 보기)를 대표님 그림처럼 카드 목록으로.
     한 줄 = 번호 · 공종 아이콘 · 공정명/날짜·기간 · 상태(누르면 완료 표시) · 담당(전화) · 자료(마감사진) · ›(공정 메뉴).
     줄을 누르면 예전처럼 공정수정, › 는 예전 `⋯` 메뉴(공정수정·마감사진·오늘부터 다시 잡기·아래에 추가·삭제).
     진행률(%)은 진행중·지연 상태 칸 안에 함께 적는다. 휴대폰(좁은 화면)은 두 줄로 접힌다. */
  /* v40.07 — 공정 상태 알약(색 · 글자 · 아이콘 · %) 한 곳에서: 카드 · 공정 팝업 · 상태 팝업이 같이 쓴다 */
  function ptPillInfo(t){
    var g = taskGroupOf(t);
    var bcls = g, badge = g === 'done' ? '완료' : (g === 'doing' ? '진행중' : '예정');
    if (g === 'doing' && t.end && todayStr() > t.end){ bcls = 'late'; badge = '지연'; }
    var sicon = bcls === 'late' ? PT_IC.warn : (g === 'done' ? PT_IC.done : (g === 'doing' ? PT_IC.doing : PT_IC.plan));
    return { g: g, bcls: bcls, badge: badge, sicon: sicon, pct: taskPct(t) };
  }
  function ptPillHTML(t, tag){
    var p = ptPillInfo(t);
    var el = tag || 'span';
    return '<' + el + ' class="ptc-st ' + p.bcls + '">' + p.sicon + '<span>' + p.badge
      + ((p.bcls === 'doing' || p.bcls === 'late') ? ' <em>' + p.pct + '%</em>' : '') + '</span></' + el + '>';
  }
  function ptRowHTML(site, t, order, total){
    var pi = ptPillInfo(t);
    var g = pi.g;
    var pct = pi.pct;
    var pcount = Array.isArray(t.photos) ? t.photos.length : 0;
    var bcls = pi.bcls, badge = pi.badge;
    var sicon = pi.sicon;
    var wname = [t.workerName || t.assignee, t.workerTitle].filter(Boolean).join(' ');
    var sname = [t.supplierName, t.supplierTitle].filter(Boolean).join(' ');
    var who = '';
    if (t.workerPhone){
      who += '<a class="ptc-who" href="' + esc(telHref(t.workerPhone)) + '" aria-label="' + esc(wname || '담당') + ' 전화 걸기">'
        + PT_IC.person + '<b>' + esc(wname || '담당') + '</b><i class="ptc-call">' + PT_IC.phone + '</i></a>';
    } else if (wname){
      who += '<span class="ptc-who flat">' + PT_IC.person + '<b>' + esc(wname) + '</b></span>';
    } else {
      who += '<span class="ptc-who none">' + PT_IC.person + '<b><i class="ptc-lbl">담당 </i>미지정</b></span>';
    }
    if (sname || t.supplierPhone){
      who += '<span class="ptc-sup">자재 '
        + (t.supplierPhone
            ? '<a href="' + esc(telHref(t.supplierPhone)) + '">' + esc(sname || '연락처') + '</a>'
            : esc(sname)) + '</span>';
    }
    var dates = (t.start || t.end)
      ? (ptDateW(t.start) + ' ~ ' + ptDateW(t.end) + ((t.start && t.end) ? ' · ' + durDays(t.start, t.end) + '일' : ''))
      : '일정 미정';
    var reorder = !!(state.ptReorder && state.canEdit && !PARTNER_MODE && !CLIENT_MODE);
    var tail = reorder
      ? '<span class="ptc-ord">'
        + '<button type="button" class="ptc-mv" data-act="task-up" data-id="' + esc(t.id) + '"' + (order <= 0 ? ' disabled' : '') + ' aria-label="' + esc(t.name) + ' 위로">' + PT_IC.up + '</button>'
        + '<button type="button" class="ptc-mv" data-act="task-down" data-id="' + esc(t.id) + '"' + (order >= total - 1 ? ' disabled' : '') + ' aria-label="' + esc(t.name) + ' 아래로">' + PT_IC.down + '</button>'
        + '</span>'
      : '<button type="button" class="ptc-more" data-act="task-menu" data-id="' + esc(t.id) + '" aria-label="공정 관리 메뉴">' + PT_IC.chev + '</button>';
    return '<div class="pt-row pt-card ' + bcls + (reorder ? ' ordering' : '') + '"' + (reorder ? '' : ' data-act="edit"') + ' data-id="' + esc(t.id) + '">'
      + '<span class="ptc-no">' + pad2(order + 1) + '</span>'
      + '<span class="ptc-ic">' + ptTradeIcon(t.name) + '</span>'
      + '<span class="ptc-main"><b class="ptc-nm">' + esc(t.name) + '</b>'
      +   '<span class="ptc-dt' + ((t.start || t.end) ? '' : ' none') + '">' + PT_IC.cal + '<span>' + dates + '</span></span></span>'
      + '<span class="ptc-meta">'
      /* v40.07 — 상태를 누르면 바로 완료로 바뀌던 것 대신 작은 선택 팝업(완료 · 오늘부터 다시 · 미루기). 실수로 눌러도 안전. */
      +   '<button type="button" class="ptc-st ' + bcls + '" data-act="task-st" data-id="' + esc(t.id) + '" aria-haspopup="dialog" aria-label="' + esc(t.name) + ' ' + badge + ' · 눌러서 상태 바꾸기" title="눌러서 상태 바꾸기">'
      +     sicon + '<span>' + badge + ((bcls === 'doing' || bcls === 'late') ? ' <em>' + pct + '%</em>' : '') + '</span></button>'
      +   '<span class="ptc-whow">' + who + '</span>'
      +   '<button type="button" class="ptc-file' + (pcount ? '' : ' off') + '" data-act="photos" data-id="' + esc(t.id) + '" aria-label="마감사진 ' + pcount + '장 관리">' + PT_IC.clip + '<b>' + pcount + '</b></button>'
      + '</span>'
      + tail
      + '</div>';
  }

  function taskTableHTML(site, rows, total){
    var editable = state.canEdit && !PARTNER_MODE && !CLIENT_MODE;
    var foot = editable
      ? '<div class="ptc-foot">'
        + '<button type="button" class="ptc-fbtn add" data-act="add-task"><span aria-hidden="true">＋</span>공정 추가</button>'
        + '<button type="button" class="ptc-fbtn sort' + (state.ptReorder ? ' on' : '') + '" data-act="pt-reorder" aria-pressed="' + (state.ptReorder ? 'true' : 'false') + '">' + PT_IC.sort + (state.ptReorder ? '순서 변경 끝내기' : '공정 순서 변경') + '</button>'
        + '</div>'
      : '';
    return '<div class="pt-shell ptc-list' + (state.ptReorder && editable ? ' ordering' : '') + '" role="list" aria-label="공정 ' + total + '개">'
      + rows.map(function(row){ return ptRowHTML(site, row.t, row.i, total); }).join('')
      + '</div>' + foot;
  }

  /* v38.14 — 홈 요약 아래 `오늘` 한 줄: 오늘 하는 공정 이름을 그대로 보여 주고, 누르면 그 공정으로 간다. */
  function homeTodayHTML(cnt){
    if (!cnt || !cnt.total) return '';
    if (cnt.todayRows.length){
      var chips = cnt.todayRows.slice(0, 3).map(function(t){
        return '<button type="button" class="ht-chip now" data-act="jump-task" data-id="' + esc(t.id) + '">' + esc(t.name) + '<i>' + fmtShort(t.end) + '까지</i></button>';
      }).join('');
      return '<div class="hsum-today"><div class="ht-k">오늘 진행 중</div><div class="ht-list">' + chips + '</div></div>';
    }
    if (cnt.nextRow){
      return '<div class="hsum-today"><div class="ht-k">다음 공정</div><div class="ht-list">'
        + '<button type="button" class="ht-chip" data-act="jump-task" data-id="' + esc(cnt.nextRow.id) + '">' + esc(cnt.nextRow.name)
        + '<i>' + fmtShort(cnt.nextRow.start) + ' 시작</i></button></div></div>';
    }
    if (cnt.total && cnt.done === cnt.total) return '<div class="hsum-today"><span class="ht-empty">모든 공정이 끝났어요. 마감사진을 확인해 보세요.</span></div>';
    return '';
  }

  function homeSummaryHTML(site){
    if (!site){
      return '<div class="hsum"><div class="hsum-empty">'
        + '<div><b>아직 현장이 없어요</b>'
        + '<p>단지명과 공사 기간만 넣으면 표준 11공정이 자동으로 짜여요.</p></div>'
        + '</div></div>';
    }
    var tasks = loadTasks(site.id);
    var st = stats(site, tasks);
    var cnt = taskCountsOf(tasks);
    var n = fileCountOf(site);
    var html = '<div class="hsum">'
      + '<div class="hsum-top">'
      +   '<div class="hsum-id">'
      +     '<div class="hsum-tags">'
      +       (site.pyeong ? '<span class="hsum-tag">' + esc(site.pyeong) + '</span>' : '')
      +       ((site.unit || site.viewPin) && String(site.name || '').indexOf(String(site.unit || site.viewPin)) < 0 ? '<span class="hsum-tag unit">' + esc(site.unit || site.viewPin) + '</span>' : '')
      +       (site.sample ? '<span class="hsum-tag">예시</span>' : '')
      +       (siteIsDone(site) ? '<span class="hsum-tag done">완료</span>' : '')
      +     '</div>'
      +     '<h1>' + esc(site.name) + '</h1>'
      +     '<p class="hsum-period">' + periodText(site) + '</p>'
      +   '</div>'
      +   '<div class="hsum-dd"><b>' + esc(st.dd.value) + '</b><span>' + esc(st.dd.label) + '</span></div>'
      + '</div>'
      + '<div class="hsum-bar"><span style="width:' + st.pct + '%"></span></div>'
      + '<div class="hsum-facts">'
      +   '<span><em>진행</em><b>' + st.pct + '%</b></span>'
      +   '<span><em>완료</em><b>' + st.done + '/' + st.total + '</b></span>'
      +   (cnt.now ? '<span><em>진행 중</em><b>' + cnt.now + '</b></span>' : '')
      +   (cnt.ready ? '<span><em>예정</em><b>' + cnt.ready + '</b></span>' : '')
      +   (cnt.late ? '<span class="late"><em>지연</em><b>' + cnt.late + '</b></span>' : '')
      + '</div>'
      + homeTodayHTML(cnt)
      + (cnt.late ? '<p class="hsum-warn"><i></i>지연된 공정 ' + cnt.late + '개 — '
          + cnt.lateNames.slice(0, 2).map(function(x){ return esc(x.name) + ' ' + x.days + '일'; }).join(' · ')
          + (cnt.lateNames.length > 2 ? ' 외 ' + (cnt.lateNames.length - 2) : '') + '</p>' : '');
    var stg = state.storage;
    var usage = '';
    if (stg && stg.limit > 0){
      var mb = stg.bytes / (1024 * 1024);
      var used = Math.round((stg.bytes / stg.limit) * 1000) / 10;
      usage = '<span class="usage ' + (used >= 90 ? 'hot' : (used >= 75 ? 'warn' : '')) + '">저장소 '
        + mb.toFixed(1) + ' MB / 250 MB · ' + used + '%</span>';
    }
    html += '<div class="hsum-foot">'
      +   '<span>사진 ' + n.photos + '</span><span>계약서 ' + n.contracts + '</span><span>지시서 ' + n.workOrders + '</span>'
      +   usage
      + '</div>';
    if (stg && stg.limit > 0 && (stg.bytes / stg.limit) >= 0.75){
      var pctNow = Math.round((stg.bytes / stg.limit) * 1000) / 10;
      html += '<p class="hsum-warn"><i></i>저장 공간이 ' + pctNow + '% 찼어요 — 완료된 현장은 ZIP 백업 후 삭제를 권장합니다</p>';
    }
    html += '</div>';
    return html;
  }

  /* v39.68 — 홈 한 페이지(시안). 아래 지표는 모두 실제 데이터에서 센다(임의 값 없음).
     · 확인 필요     : 지연 공정 + 7일 안에 시작(또는 진행 중)인 작업자 미배정 공정 + 입금 예정일 지난 미수금 (지표 값 = 팝업 행 수)
     · 진행 현장     : 공정이 남아 있는 현장
     · AS 접수       : 아직 `처리 완료`가 아닌 AS (모든 현장 합계) — 오늘 접수분도 따로 센다
     · 완료(이번달)  : 공정이 1개 이상이고 전부 끝난 현장(공사 자체가 완공) 중 최종 완료일이 이번 달인 곳 */
  function homeLocalDay(v){
    if (!v) return '';
    var d = new Date(v);
    return isNaN(d.getTime()) ? String(v).slice(0, 10) : fmtDate(d);
  }

  /* v39.68 — 홈 지표 4칸의 `숫자`와 `팝업 목록`은 같은 배열에서 나온다.
     (지표 값 = 목록 길이 · 지표를 누르면 그 배열을 그대로 그리므로 건수가 어긋날 수 없다) */
  function homeStatusData(){
    var d = {
      activeSites: 0, asOpen: 0, monthDone: 0, latestSite: null,
      activeRows: [], asRows: [], checkRows: [], doneSiteRows: [],
      todayStarts: [], todayEnds: [],
      checks: 0, checkLate: 0, checkMiss: 0, checkPay: 0, checkPayAmount: 0
    };
    var sites = state.sites || [];
    var today = todayStr();
    var ym = today.slice(0, 7);
    /* v39.98 — `확인 필요` 의 미배정은 오늘부터 7일 안에 시작(또는 진행 중)인 공정만 센다. */
    var soon = addDays(today, 7);
    for (var i = 0; i < sites.length; i++){
      var s = sites[i] || {};
      var tasks = loadTasks(s.id);
      var n = taskCountsOf(tasks);
      var allDone = tasks.length > 0;
      var lastDoneRaw = '';
      /* 완공 판정은 현장 필터(siteIsDone)와 같은 기준(done === true)을 쓴다. */
      for (var t = 0; t < tasks.length; t++){
        var tk = tasks[t] || {};
        var tkStart = String(tk.start || '').slice(0, 10);
        var tkEnd = String(tk.end || '').slice(0, 10);
        /* 완료된 공정은 확인 필요·오늘 일정에서 빼고, 마지막 완료일만 모은다. */
        if (tk.done === true){
          if (tk.doneAt && String(tk.doneAt) > lastDoneRaw) lastDoneRaw = String(tk.doneAt);
          continue;
        }
        allDone = false;
        /* v39.68 — 공지 `오늘 시작 / 오늘 마감` 용. (지표가 아니라 공지에만 쓴다) */
        if (tkStart === today) d.todayStarts.push({ site: s, task: tk });
        if (tkEnd === today) d.todayEnds.push({ site: s, task: tk });
        /* v39.68 — `확인 필요` ①②. 같은 공정은 한 번만 센다(지연이면 미배정이어도 1건). */
        /* v39.92 — 예전 판에서 넣은 `assignee`(담당) 도 배정으로 본다. 공정표·고객 화면과 같은 기준. */
        var unassigned = !String(tk.workerName || '').trim() && !String(tk.workerPhone || '').trim() && !String(tk.assignee || '').trim();
        if (tkEnd && tkEnd < today){
          d.checkRows.push({ kind: 'task', site: s, task: tk,
            badge: unassigned ? '지연·미배정' : '지연', badgeCls: 'late',
            date: tkEnd, order: 0 });
        } else if ((tkStart || tkEnd) && unassigned && (tkStart || tkEnd) <= soon){
          /* 진행 중이거나 7일 안에 시작하는 미완료 공정 중 작업자가 비어 있는 건(일정 미정 공정은 뺀다).
             v39.98 — 한참 뒤 공정의 미배정까지 세면 숫자가 커져 진짜 급한 일이 묻혔다(현장 3곳에 27건). */
          d.checkRows.push({ kind: 'task', site: s, task: tk,
            badge: '미배정', badgeCls: 'now', date: tkStart || tkEnd, order: 1 });
        }
      }
      /* v39.68 — 완료(이번달) = 공사 자체가 끝난 현장.
         공정이 1개 이상 · 전부 완료 · 마지막 완료일(없으면 현장 종료일)이 이번 달. */
      if (allDone){
        var lastDay = lastDoneRaw ? homeLocalDay(lastDoneRaw) : String(s.end || '').slice(0, 10);
        if (lastDay && lastDay.slice(0, 7) === ym){
          d.doneSiteRows.push({ site: s, total: tasks.length, lastDay: lastDay });
        }
      }
      if (!siteIsDone(s)) d.activeRows.push({ site: s, tasks: tasks, counts: n });
      var asList = asOf(s);
      for (var a = 0; a < asList.length; a++){
        var ar = asList[a] || {};
        if (ar.status === 'done') continue;
        d.asRows.push({ site: s, as: ar });
      }
      /* v39.68 — `확인 필요` ③: 입금 예정일이 지난 미입금 건(가계약금·착수금·중도금·잔금). */
      if (s.payments){
        var payList = payRows(s.payments) || [];
        for (var p = 0; p < payList.length; p++){
          var it = (payList[p] && payList[p].item) || {};
          var pd = String(it.date || it.dueDate || '').slice(0, 10);
          var amt = Number(it.amount) || 0;
          if (pd && pd < today && !it.paid && amt > 0){
            d.checkRows.push({ kind: 'pay', site: s, label: (payList[p] && payList[p].label) || '입금',
              amount: amt, dueDate: pd, badge: '미수금', badgeCls: 'pay', date: pd, order: 2 });
          }
        }
      }
      if (!d.latestSite || String(s.updatedAt || '') > String(d.latestSite.updatedAt || '')) d.latestSite = s;
    }
    d.activeSites = d.activeRows.length;
    d.asOpen = d.asRows.length;
    d.checks = d.checkRows.length;
    d.monthDone = d.doneSiteRows.length;
    for (var ci = 0; ci < d.checkRows.length; ci++){
      var cr = d.checkRows[ci];
      if (cr.kind === 'pay'){ d.checkPay++; d.checkPayAmount += cr.amount; }
      else if (cr.badgeCls === 'late') d.checkLate++;
      else d.checkMiss++;
    }
    /* 최근 것부터 — 팝업에서 위쪽이 가장 최근 접수·완료가 되게. */
    d.asRows.sort(function(x, y){ return String(y.as.createdAt || '').localeCompare(String(x.as.createdAt || '')); });
    d.doneSiteRows.sort(function(x, y){ return String(y.lastDay || '').localeCompare(String(x.lastDay || '')); });
    /* 확인 필요 — 지연 → 미배정 → 미수금 순, 같은 종류에서는 예정일이 오래된 것부터. */
    d.checkRows.sort(function(x, y){
      if (x.order !== y.order) return x.order - y.order;
      return String(x.date || '').localeCompare(String(y.date || ''));
    });
    return d;
  }

  /* 금액을 짧게 — 팝업·공지 한 줄에 들어가게(만 원 단위). */
  function homeMoneyShort(n){
    n = Number(n) || 0;
    if (n >= 10000){
      var man = n / 10000;
      var txt = (Math.round(man) === man) ? String(Math.round(man)) : String(Math.round(man * 10) / 10);
      return txt.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + '만 원';
    }
    return moneyText(n) + '원';
  }

  /* 이번 달 안에 걸치는 공정만 추린다 — 진행 현장 팝업의 `이번 달 공정` 요약. */
  function homeMonthTaskSummary(tasks){
    var today = todayStr();
    var ym = today.slice(0, 7);
    var from = ym + '-01';
    var d0 = toDate(from);
    var last = new Date(d0.getFullYear(), d0.getMonth() + 1, 0);
    var to = fmtDate(last);
    var out = { total: 0, done: 0, open: 0, start: '', end: '' };
    for (var i = 0; i < (tasks || []).length; i++){
      var t = tasks[i] || {};
      var s = String(t.start || '').slice(0, 10);
      var e = String(t.end || '').slice(0, 10) || s;
      if (!s && !e) continue;
      if (!s) s = e;
      if (e < from || s > to) continue;
      out.total++;
      if (t.done) out.done++; else out.open++;
      var bs = s < from ? from : s;
      var be = e > to ? to : e;
      if (!out.start || bs < out.start) out.start = bs;
      if (!out.end || be > out.end) out.end = be;
    }
    return out;
  }

  /* 공지 한 줄 + 공지 창에 들어갈 목록.
     v39.68 — 대표님 지시 `공지랑 중복항목은 공지에서 제거할것`.
     `확인 필요`(지연·미배정·미수금)와 `AS 접수`(미처리 AS)는 위 지표 칸이 이미 보여 주므로
     공지에서는 빼고, 지표에 없는 소식(오늘 시작/마감 · 최근 바뀐 현장 · 이번 업데이트)만 담는다. */
  function homeNoticeData(st){
    if (!state.sites || !state.sites.length){
      return { text: '등록된 현장이 없어요 · 먼저 현장을 등록해 주세요', tone: '',
        rows: [{ k: '안내', t: '가운데 + 버튼으로 현장을 등록하면 표준 공정이 자동으로 짜여요' }] };
    }
    var rows = [];

    /* ① 오늘 시작/마감 공정 — 지표(확인 필요)와 겹치지 않는 `오늘의 일정` 소식. */
    var starts = st.todayStarts || [], ends = st.todayEnds || [];
    if (starts.length || ends.length){
      var bits = [];
      if (starts.length) bits.push('오늘 시작 ' + starts.length + '건');
      if (ends.length) bits.push('오늘 마감 ' + ends.length + '건');
      rows.push({ k: '오늘', t: bits.join(' · ') + ' 공정이 있어요' });
      var map = {}, order = [];
      var put = function(r, tag){
        var t = r.task || {};
        var key = String((r.site && r.site.id) || '') + '|' + String(t.id || t.name || '');
        if (!map[key]){ map[key] = { site: r.site || {}, task: t, tags: [] }; order.push(key); }
        if (map[key].tags.indexOf(tag) < 0) map[key].tags.push(tag);
      };
      for (var si = 0; si < starts.length; si++) put(starts[si], '시작');
      for (var ei = 0; ei < ends.length; ei++) put(ends[ei], '마감');
      for (var oi = 0; oi < order.length; oi++){
        var m = map[order[oi]];
        rows.push({ k: m.tags.join('·'), act: 'home-notice-task', siteId: (m.site && m.site.id) || '',
          taskId: (m.task && m.task.id) || '',
          t: ((m.site && m.site.name) || '현장') + ' · ' + (m.task.name || '공정') });
      }
    }

    /* ② 최근 사흘 안에 바뀐 현장 정보 — 오래된 변경을 `최근`이라고 하지 않는다. */
    if (st.latestSite){
      var day = homeLocalDay(st.latestSite.updatedAt);
      if (day && daysBetween(toDate(day), toDate(todayStr())) <= 3){
        rows.push({ k: '변경', act: 'home-notice-task', siteId: st.latestSite.id || '',
          t: (st.latestSite.name || '현장') + ' 정보가 최근에 바뀌었어요 · ' + fmtShort(day) });
      }
    }

    /* ③ 앱 업데이트 안내 — 새 소식이 없을 때 공지 줄이 비지 않게 마지막에 둔다. */
    if (todayStr() <= '2026-12-20'){
      rows.push({ k: '업데이트', t: '홈 화면 개편 및 확인 필요 · 완공 현장 기준 반영 (12.07)' });
    }
    if (!rows.length) rows.push({ k: '안내', t: '새로 알릴 소식이 없어요' });
    var top = rows[0];
    return { text: top.t, tone: top.tone || '', rows: rows };
  }

  /* v39.68 — 지표 한 칸이 각자 자기 팝업을 여는 버튼이다(카드 머리는 전체일정). */
  function homeMetricHTML(icon, label, n, kind){
    /* v39.90 — 0건은 흐리게(zero), 확인 필요가 있으면 강조(hot). */
    var tone = !(n > 0) ? ' zero' : (kind === 'check' ? ' hot' : '');
    return '<button type="button" class="hm2-metric' + tone + '" data-act="home-stat" data-kind="' + esc(kind || '') + '"'
      + ' aria-label="' + esc(label) + ' ' + (n || 0) + '건 · 자세히 보기">'
      + '<span class="hm2-mic" aria-hidden="true">' + (UI_ICON[icon] || '') + '</span>'
      + '<span class="hm2-mlb">' + esc(label) + '</span>'
      + '<span class="hm2-mv"><b>' + (n || 0) + '</b><i>건</i></span>'
      + '</button>';
  }

  /* 시안 타일 — 흰 카드 위 얇은 아이콘 + 라벨, 우상단에 미처리 건수 원형 배지. */
  function homeTile2HTML(t, off){
    var attrs = ' data-act="' + t.act + '" data-tile="' + esc(t.label) + '"'
      + (t.sub ? ' data-sub="' + t.sub + '"' : '')
      + (t.tab ? ' data-tab="' + t.tab + '"' : '')
      + (t.scope ? ' data-scope="' + t.scope + '"' : '')
      + (t.focus ? ' data-focus="' + t.focus + '"' : '')
      + (t.grp ? ' data-grp="' + t.grp + '"' : '')
      + (t.req ? ' data-req="' + t.req + '"' : '')
      + (t.pickSite ? ' data-pick-site="1"' : '')
      + (t.asForm ? ' data-as-form="1"' : '');
    var badge = (t.badge && t.badge > 0) ? '<span class="hm2-badge">' + (t.badge > 99 ? '99+' : t.badge) + '</span>' : '';
    return '<button type="button" class="hm2-tile' + (off ? ' off' : '') + '"' + attrs
      + (off ? ' disabled aria-disabled="true"' : '') + '>'
      + '<span class="hm2-ic" aria-hidden="true">' + (UI_ICON[t.icon] || '') + '</span>'
      + '<b class="hm2-lb hl">' + esc(t.label) + '</b>' + badge + '</button>';
  }

  /* ===== v40.48 — 홈 카테고리 개인화 =====
     메뉴의 동작·배지는 데이터에 붙어 있으니 코드가 기본값을 갖고,
     저장은 `카테고리 순서 · 이름 · 아이콘 · 숨김`과 `어느 카테고리에 어떤 타일이 어떤 순서로`만 한다.
     서버(api/schedule.js `homeLayout`) + 이 기기(localStorage)에 함께 저장해 PC·모바일이 같은 구성을 본다. */
  var HOME_LAYOUT_KEY = 'ohau:home-layout';
  /* v40.58 — 직원별 홈. 이 기기를 쓰는 직원(팀원 id)을 기기에 기억하고, 홈 설정은 서버의
     homeLayouts[직원 id] 에 따로 둔다. 이름을 고르지 않은 기기는 예전처럼 회사 공통(homeLayout)을 본다. */
  var HOME_ME_KEY = 'ohau:home-me';
  function homeMeId(){
    var id = '';
    try { id = localStorage.getItem(HOME_ME_KEY) || ''; } catch(e){}
    if (!id || id === '-') return '';      /* '-' = 회사 공통을 고른 기기 */
    var list = Array.isArray(state.teamMembers) ? state.teamMembers : [];
    /* 직원 목록을 받았는데 그 사람이 없으면(삭제됨) 공통으로 돌아간다. 아직 못 받았으면 기억한 값을 믿는다. */
    if (state.teamMembersLoaded && !list.some(function(m){ return m && m.id === id; })) return '';
    return id;
  }
  /* 이 기기에서 '누구의 홈'을 한 번이라도 골랐는지(공통 포함). 안 골랐으면 편집 창이 먼저 묻는다. */
  function homeMeAsked(){
    try { return !!localStorage.getItem(HOME_ME_KEY) && !!(homeMeId() || localStorage.getItem(HOME_ME_KEY) === '-'); } catch(e){ return false; }
  }
  function homeMeName(){
    var id = homeMeId();
    if (!id) return '';
    var list = Array.isArray(state.teamMembers) ? state.teamMembers : [];
    for (var i = 0; i < list.length; i++) if (list[i] && list[i].id === id) return String(list[i].name || '');
    return '';
  }
  function homeLayoutValid(v){ return !!(v && typeof v === 'object' && Array.isArray(v.cats)); }
  function homeLayoutKey(me){ return me ? HOME_LAYOUT_KEY + ':' + me : HOME_LAYOUT_KEY; }
  /* 지금 홈 주인(직원 또는 공통)의 서버 값. */
  function homeLayoutCurrent(){
    var me = homeMeId();
    if (me) return (state.homeLayouts && homeLayoutValid(state.homeLayouts[me])) ? state.homeLayouts[me] : null;
    return homeLayoutValid(state.homeLayout) ? state.homeLayout : null;
  }
  function homeLayoutCacheRead(me){
    try {
      var raw = localStorage.getItem(homeLayoutKey(me));
      var o = raw ? JSON.parse(raw) : null;
      if (homeLayoutValid(o)) return o;
    } catch(e){}
    return null;
  }
  /* 이 기기를 쓰는 직원을 고른다('' = 공통). 처음 고른 사람은 지금 보던 공통 홈을 복사해 시작한다. */
  function homeMeSet(id){
    id = String(id || '');
    try { localStorage.setItem(HOME_ME_KEY, id || '-'); } catch(e){}
    homeSaveSeq++;
    if (id && !homeLayoutCurrent()){
      var common = homeLayoutValid(state.homeLayout) ? state.homeLayout : homeLayoutCacheRead('');
      if (common) homeLayoutWrite(JSON.parse(JSON.stringify(common)));
    }
    render();
  }
  var HOME_LAYOUT_ICONS = ['home', 'schedule', 'calendar', 'checkcircle', 'tool', 'send', 'worker', 'users', 'user', 'chart',
    'wallet', 'expense', 'contract', 'fileplus', 'print', 'mail', 'inbox', 'image', 'finish', 'proposal', 'library',
    'gear', 'megaphone', 'taskadd', 'leave', 'sick', 'family', 'spark', 'sitecard', 'menu'];

  /* 기본 카테고리 — v39.96 구성 그대로. id 는 저장·비교에만 쓰고 화면에는 나오지 않는다. */
  function homeDefaultCats(st, badges){
    st = st || (typeof homeStatusData === 'function' ? homeStatusData() : { asOpen: 0 });
    if (!badges){
      try { badges = tabBadges(currentSite()); } catch(e){ badges = { chgWait: 0 }; }
    }
    return [
      { id: 'site', title: '공정 · 현장', g: 'site', icon: 'finish', items: [
        { label: '공정표', icon: 'schedule', act: 'subtab', sub: 'tasks', pickSite: true },
        { label: '현장일정', icon: 'calendar', act: 'home-agenda', scope: 'site', site: true, pickSite: true },
        { label: '현장별정보', icon: 'image', act: 'edit-site', pickSite: true },
        { label: 'AS접수', icon: 'tool', act: 'subtab', sub: 'as', asForm: true, badge: st.asOpen, site: true, pickSite: true }
      ] },
      { id: 'client', title: '고객 관리', g: 'client', icon: 'user', items: [
        { label: '고객정보 입력', icon: 'users', act: 'client-info', site: true, pickSite: true },
        { label: '마감재 리스트', icon: 'finish', act: 'tab', tab: 'finish', site: true, pickSite: true },
        { label: '고객 제안서', icon: 'proposal', act: 'tab', tab: 'proposal', site: true, pickSite: true }
      ] },
      { id: 'send', title: '발송 · 공유', g: 'send', icon: 'send', items: [
        { label: '고객발송', icon: 'send', act: 'share-site', site: true, pickSite: true },
        { label: '시공자발송', icon: 'worker', act: 'copy-partner-link', site: true, pickSite: true },
        { label: '이메일 보내기', icon: 'mail', act: 'mail-open', site: true, pickSite: true }
      ] },
      { id: 'team', title: '사내 관리', g: 'team', icon: 'calendar', items: [
        { label: '팀 캘린더', icon: 'calendar', act: 'team-open' },
        { label: '연차신청서', icon: 'leave', act: 'team-req-open', req: 'leave' },
        { label: '병가·경조사', icon: 'family', act: 'home-subgrp', grp: 'sickfam' },
        { label: '직원등록', icon: 'user', act: 'team-members-open' }
      ] },
      { id: 'company', title: '계약 · 정산', g: 'company', icon: 'contract', items: [
        { label: '계약 관리', icon: 'contract', act: 'home-subgrp', grp: 'contract', badge: badges.chgWait },
        { label: '견적서', icon: 'fileplus', act: 'tab', tab: 'estimate' },
        { label: '손익 관리', icon: 'chart', act: 'home-subgrp', grp: 'finance' },
        { label: '거래처 관리 · 현황', icon: 'users', act: 'tab', tab: 'contacts' }
      ] }
    ];
  }

  /* 저장본을 읽는다 — 서버 값이 있으면 그것, 없으면 이 기기 캐시(첫 화면 깜박임 방지). */
  function homeLayoutRead(){
    var me = homeMeId();
    var v = homeLayoutCurrent();
    if (v) return v;
    var loaded = me ? state.homeLayouts !== undefined : state.homeLayout !== undefined;
    if (!loaded){ var c = homeLayoutCacheRead(me); if (c) return c; }
    /* 직원 설정이 아직 없으면 회사 공통 홈을 그대로 보여 준다. */
    if (me){
      if (homeLayoutValid(state.homeLayout)) return state.homeLayout;
      if (state.homeLayout === undefined) return homeLayoutCacheRead('');
    }
    return null;
  }
  function homeLayoutCleanTitle(t, fallback){
    var s2 = String(t == null ? '' : t).replace(/\s+/g, ' ').trim().slice(0, 20);
    return s2 || fallback || '카테고리';
  }
  function homeLayoutIcon(ic, fallback){
    return (ic && UI_ICON[ic]) ? ic : (fallback || 'menu');
  }
  /* 기본값 + 저장본을 합쳐 지금 화면에 그릴 카테고리 목록을 만든다. */
  function homeCatsResolved(st, badges){
    var defs = homeDefaultCats(st, badges);
    var byId = {}, byLabel = {}, i, j;
    for (i = 0; i < defs.length; i++){
      byId[defs[i].id] = defs[i];
      for (j = 0; j < defs[i].items.length; j++) byLabel[defs[i].items[j].label] = defs[i].items[j];
    }
    var saved = homeLayoutRead();
    var out = [], used = {}, placed = {};
    function mk(id, title, icon, g, hidden){
      return { id: id, title: title, icon: icon, g: g || '', hidden: !!hidden,
        custom: !byId[id], items: [], cols: 3 };
    }
    if (saved){
      for (i = 0; i < saved.cats.length; i++){
        var sc = saved.cats[i];
        if (!sc || typeof sc.id !== 'string' || !sc.id || used[sc.id]) continue;
        var d = byId[sc.id];
        var c = mk(sc.id,
          homeLayoutCleanTitle(sc.title, d ? d.title : '카테고리'),
          homeLayoutIcon(sc.icon, d ? d.icon : 'menu'),
          d ? d.g : '', sc.hidden);
        var tiles = Array.isArray(sc.tiles) ? sc.tiles : [];
        for (j = 0; j < tiles.length; j++){
          var lb = tiles[j];
          if (byLabel[lb] && !placed[lb]){ c.items.push(byLabel[lb]); placed[lb] = 1; }
        }
        used[sc.id] = 1;
        out.push(c);
      }
    }
    /* 저장본에 없는 기본 카테고리(새 버전에서 늘어난 것)는 뒤에 붙인다. */
    for (i = 0; i < defs.length; i++){
      if (used[defs[i].id]) continue;
      var nc = mk(defs[i].id, defs[i].title, defs[i].icon, defs[i].g, false);
      for (j = 0; j < defs[i].items.length; j++){
        if (placed[defs[i].items[j].label]) continue;
        nc.items.push(defs[i].items[j]); placed[defs[i].items[j].label] = 1;
      }
      out.push(nc);
    }
    /* 어디에도 없는 새 타일은 원래 카테고리로 되돌린다. */
    for (i = 0; i < defs.length; i++){
      for (j = 0; j < defs[i].items.length; j++){
        var t = defs[i].items[j];
        if (placed[t.label]) continue;
        var host = null;
        for (var k = 0; k < out.length; k++) if (out[k].id === defs[i].id) host = out[k];
        if (!host){ host = mk(defs[i].id, defs[i].title, defs[i].icon, defs[i].g, false); out.push(host); }
        host.items.push(t); placed[t.label] = 1;
      }
    }
    for (i = 0; i < out.length; i++) out[i].cols = out[i].items.length >= 4 ? 4 : 3;
    return out;
  }
  function homeLayoutSnapshot(cats){
    return { v: 1, cats: (cats || []).map(function(c){
      return { id: String(c.id), title: homeLayoutCleanTitle(c.title), icon: homeLayoutIcon(c.icon),
        hidden: !!c.hidden, tiles: (c.items || []).map(function(t){ return t.label; }) };
    }) };
  }
  /* 기기 캐시 — 공통 값과 지금 직원 값을 각각의 칸에 둔다(첫 화면 깜박임 방지). */
  function homeLayoutCacheWrite(){
    var me = homeMeId();
    var pairs = [['', homeLayoutValid(state.homeLayout) ? state.homeLayout : null]];
    if (me) pairs.push([me, homeLayoutCurrent()]);
    pairs.forEach(function(p){
      try {
        if (p[1]) localStorage.setItem(homeLayoutKey(p[0]), JSON.stringify(p[1]));
        else localStorage.removeItem(homeLayoutKey(p[0]));
      } catch(e){}
    });
  }
  /* 지금 홈 주인(직원 또는 공통)의 설정을 바꾼다. */
  function homeLayoutWrite(layout){
    homeSaveSeq++;
    var me = homeMeId();
    if (me){
      var all = {};
      var cur = state.homeLayouts || {};
      Object.keys(cur).forEach(function(k){ all[k] = cur[k]; });
      if (layout) all[me] = layout; else delete all[me];
      state.homeLayouts = all;
    } else {
      state.homeLayout = layout || null;
    }
    state.homeDirty = true;
    homeLayoutCacheWrite();
    homeLayoutSaveSoon();
  }
  /* 서버 저장 — 연달아 바꿔도 마지막 것만 올린다(350ms). 실패하면 토스트에서 바로 다시 시도. */
  var homeSaveTimer = null, homeSaving = false, homeSaveAgain = false;
  /* v40.58 — 고칠 때마다 1씩 오르는 판 번호. 저장 응답이 늦게 와도, 그사이 또 고쳤으면(번호가 달라졌으면)
     응답 속 옛 값으로 화면·기기 캐시를 덮지 않는다(이름을 빨리 고치면 마지막 글자가 사라지던 문제). */
  var homeSaveSeq = 0;
  function homeLayoutSaveSoon(){
    if (!state.canEdit || PARTNER_MODE || CLIENT_MODE) return;
    clearTimeout(homeSaveTimer);
    homeSaveTimer = setTimeout(homeLayoutFlush, 350);
  }
  function homeLayoutFlush(){
    clearTimeout(homeSaveTimer);
    if (!state.canEdit || PARTNER_MODE || CLIENT_MODE) return;
    if (homeSaving){ homeSaveAgain = true; return; }
    homeSaving = true;
    homeSaveAgain = false;
    var sentSeq = homeSaveSeq;
    var me = homeMeId();
    apiPost(withToken({ action: 'save-home-layout', memberId: me, homeLayout: homeLayoutCurrent() }))
      .then(function(body){
        homeSaving = false;
        var fresh = sentSeq === homeSaveSeq;      /* 보낸 뒤 더 고친 것이 없다 */
        if (!fresh) homeSaveAgain = true;
        state.homeDirty = homeSaveAgain;
        if (body && fresh && !homeSaveAgain){
          if (body.homeLayout !== undefined) state.homeLayout = body.homeLayout || null;
          if (body.homeLayouts !== undefined) state.homeLayouts = body.homeLayouts || {};
          homeLayoutCacheWrite();
        }
        if (homeSaveAgain) homeLayoutFlush();
      })
      .catch(function(err){
        homeSaving = false;
        homeSaveAgain = false;
        toast('홈 카테고리 설정을 저장하지 못했어요', { label: '다시 시도', fn: homeLayoutFlush });
      });
  }
  /* 지금 화면 기준 카테고리 목록을 고쳐 저장하고 다시 그린다. */
  function homeLayoutEdit(mut){
    var cats = homeCatsResolved();
    mut(cats);
    homeLayoutWrite(homeLayoutSnapshot(cats));
    render();
  }
  function homeLayoutReset(){
    if (homeMeId()){
      /* 직원 홈은 '처음 상태'를 그대로 적어 둔다(비워 두면 회사 공통 홈이 다시 보이므로). */
      var defs = homeDefaultCats();
      homeLayoutWrite({ v: 1, cats: defs.map(function(c){
        return { id: c.id, title: c.title, icon: c.icon, hidden: false,
          tiles: (c.items || []).map(function(t){ return t.label; }) };
      }) });
    } else {
      homeLayoutWrite(null);
    }
    homeLayoutFlush();
    render();
    toast('홈 카테고리를 처음 상태로 되돌렸어요');
  }
  /* 설정의 `기본 순서로 되돌리기` — 예전 이름 그대로 부른다. */
  function clearHomeTileOrder(){ homeLayoutReset(); }
  /* 끌어서 놓은 결과를 화면 DOM 그대로 저장한다(카테고리 순서 + 타일 소속·순서). */
  function homeLayoutFromDOM(){
    var cats = homeCatsResolved();
    var byId = {};
    for (var i = 0; i < cats.length; i++) byId[cats[i].id] = cats[i];
    var byLabel = {};
    cats.forEach(function(c){ c.items.forEach(function(t){ byLabel[t.label] = t; }); });
    /* PC 대시보드와 폰 홈이 같은 DOM 에 함께 있을 수 있다 — 지금 보이는 쪽만 읽는다. */
    var hosts = document.querySelectorAll('.hm2-cats[data-hcats="1"]');
    var host = null;
    for (var h = 0; h < hosts.length; h++){ if (hosts[h].getClientRects().length){ host = hosts[h]; break; } }
    if (!host && hosts.length) host = hosts[0];
    if (!host) return null;
    var secs = host.querySelectorAll('.hm2-cat[data-cat-id]');
    if (!secs.length) return null;
    var out = [];
    for (var s2 = 0; s2 < secs.length; s2++){
      var id = secs[s2].getAttribute('data-cat-id');
      var base = byId[id];
      if (!base) continue;
      var grid = secs[s2].querySelector('[data-cat-tiles]');
      var labels = [];
      if (grid){
        var tiles = grid.querySelectorAll('.hm2-tile[data-tile]');
        for (var t2 = 0; t2 < tiles.length; t2++){
          var lb = tiles[t2].getAttribute('data-tile');
          if (byLabel[lb]) labels.push(lb);
        }
      }
      out.push({ id: id, title: base.title, icon: base.icon, hidden: !!base.hidden, tiles: labels });
    }
    /* 화면에 없는(숨긴) 카테고리는 뒤에 그대로 둔다. */
    cats.forEach(function(c){
      if (c.hidden) out.push({ id: c.id, title: c.title, icon: c.icon, hidden: true,
        tiles: c.items.map(function(t){ return t.label; }) });
    });
    return { v: 1, cats: out };
  }
  function homeLayoutSaveDOM(){
    var lay = homeLayoutFromDOM();
    if (!lay) return;
    homeLayoutWrite(lay);
    render();
    toast('홈 카테고리 순서를 저장했어요');
  }

  /* 카테고리 한 칸 — 모바일 홈과 PC 대시보드(주요 업무)가 같은 함수를 쓴다.
     헤더 오른쪽 `편집` 알약(v40.48) · 제목을 누르면 이름 바로 수정 · 끌어서 순서/타일 이동. */
  function homeCatSectionHTML(c, hasSite, extraCls){
    var tiles = (c.items || []).map(function(t){ return homeTile2HTML(t, !hasSite && t.site); }).join('');
    return '<section class="hm2-cat' + (c.g ? ' g-' + c.g : '') + (extraCls ? ' ' + extraCls : '') + '"'
      + ' data-cat="' + esc(c.title) + '" data-cat-id="' + esc(c.id) + '">'
      + '<div class="hm2-cat-h">'
      +   '<i class="hm2-cic" aria-hidden="true">' + (UI_ICON[c.icon] || UI_ICON.menu || '') + '</i>'
      +   '<b class="hm2-ct" data-act="hc-rename" data-id="' + esc(c.id) + '" title="눌러서 이름 수정">' + esc(c.title) + '</b>'
      +   '<button type="button" class="hm2-cedit" data-act="hc-open" data-id="' + esc(c.id) + '"'
      +     ' aria-label="' + esc(c.title) + ' 카테고리 편집">'
      +     '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">'
      +     '<rect x="3.5" y="3.5" width="17" height="17" rx="3"/><path d="M9 3.5v17M3.5 9h5.5"/></svg>'
      +     '<span>편집</span></button>'
      + '</div>'
      + '<div class="hm2-tiles c' + c.cols + '" data-cat-tiles="' + esc(c.id) + '">'
      +   (tiles || '<p class="hm2-cempty">아래 편집에서 타일을 끌어다 놓거나, 다른 카테고리 타일을 이리로 옮겨 오세요</p>')
      + '</div></section>';
  }

  function renderHomeView(view){
    document.body.classList.add('home-view');
    var site = currentSite();
    var hasSite = !!site;

    /* v38.66 — 거래처관리·계약정산·회계정산은 `회사 관리` 허브 안에서 연다. */
    var badges = tabBadges(site);
    window.__hhauzCompanyGroups = {
      vendors: { title: '거래처 관리 · 현황', items: [
        { label: '거래처 · 담당자', icon: 'users', act: 'tab', tab: 'contacts' }
      ] },
      contract: { title: '계약 관리', items: [
        { label: '계약서', icon: 'contract', act: 'subtab', sub: 'contract', site: true, pickSite: true },
        { label: '추가견적', icon: 'fileplus', act: 'subtab', sub: 'changes', badge: badges.chgWait, site: true, pickSite: true },
        { label: '입금일정', icon: 'wallet', act: 'subtab', sub: 'payment', site: true, pickSite: true }
      ] },
      /* v39.96 — 병가·경조사는 `사내 관리` 의 한 칸 안으로(누르면 둘 중 고른다) */
      sickfam: { title: '병가 · 경조사 신청', items: [
        { label: '병가', icon: 'sick', act: 'team-req-open', req: 'sick' },
        { label: '경조사', icon: 'family', act: 'team-req-open', req: 'family' }
      ] },
      finance: { title: '손익 관리', items: [
        { label: '현장별 손익', icon: 'chart', act: 'tab', tab: 'finance', pickSite: true },
        { label: '사업 전체 손익', icon: 'chart', act: 'tab', tab: 'company' },
        { label: '미수금', icon: 'inbox', act: 'tab', tab: 'unpaid', focus: 'due' }
      ] }
    };
    window.__hhauzHomeTileHTML = homeTileHTML;

    var st = homeStatusData();
    var notice = homeNoticeData(st);

    /* v40.48 — 카테고리·타일 구성은 저장된 개인화 설정(homeLayout)을 따른다.
       기본값(코드) → 저장본(서버·이 기기) 순서로 합쳐 지금 그릴 목록을 만든다. */
    var cats = homeCatsResolved(st, badges);
    var visibleCats = cats.filter(function(c){ return !c.hidden; });

    var statusHTML = '<section class="hm2-stat">'
      + '<button type="button" class="hm2-stat-h" data-act="home-agenda" data-scope="all" aria-label="오늘의 업무 현황 · 전체일정 열기">'
      +   '<b>오늘의 업무 현황</b><span class="hm2-chev" aria-hidden="true">›</span></button>'
      + '<div class="hm2-metrics">'
      +   homeMetricHTML('inbox', '확인 필요', st.checks, 'check')
      +   homeMetricHTML('worker', '진행 현장', st.activeSites, 'active')
      +   homeMetricHTML('tool', 'AS 접수', st.asOpen, 'as')
      +   homeMetricHTML('checkcircle', '완료(이번달)', st.monthDone, 'done')
      + '</div></section>';

    var noticeHTML = '<button type="button" class="hm2-notice" data-act="home-notice" aria-label="공지 · 알림 열기">'
      + '<span class="hm2-nic" aria-hidden="true">' + (UI_ICON.megaphone || '') + '</span>'
      + '<b class="hm2-nk">공지</b><i class="hm2-nsep" aria-hidden="true"></i>'
      + '<span class="hm2-nt' + (notice.tone ? ' ' + notice.tone : '') + '">' + esc(notice.text) + '</span>'
      + '<span class="hm2-chev" aria-hidden="true">›</span></button>';

    /* v40.45 — 오늘 팀 일정이 있으면 공지 아래 한 줄로(폰 한 화면 유지). */
    var teamLineHTML = (typeof pcMobileTeamLineHTML === 'function') ? pcMobileTeamLineHTML() : '';

    var catsHTML = visibleCats.map(function(c){
      return homeCatSectionHTML(c, hasSite);
    }).join('');

    /* v40.44 — 넓은 화면에서는 시안대로 PC 대시보드(4지표 · 진행중인 현장 · 주간 일정 · 바로가기 · 공지/알림/손익)를
       같은 데이터(st)로 그린다. 폰에서는 이 블록을 만들지 않고 기존 한 화면 홈을 그대로 쓴다. */
    var pcHtml = (typeof pcDashHTML === 'function' && typeof pcIsPC === 'function' && pcIsPC())
      ? pcDashHTML(st) : '';
    /* 카테고리를 한 덩어리(.hm2-cats)로 묶어 끌어서 순서를 바꾼다(v40.48). */
    if (!visibleCats.length){
      catsHTML = '<div class="hm2-allhidden"><b>모든 카테고리가 숨겨져 있어요</b>'
        + '<button type="button" class="btn sm" data-act="hc-manage">카테고리 관리</button></div>';
    }
    var html = pcHtml + '<div class="hm2">' + statusHTML + noticeHTML + teamLineHTML
      + '<div class="hm2-cats" data-hcats="1">' + catsHTML + '</div></div>';
    paintView(view, html);
    syncHomePushTile();
    /* v39.69 — 공지 한 줄을 8초마다 다음 소식으로 넘긴다(소식 2개 이상일 때만). */
    startNoticeRotation(notice);
  }

  /* v39.69 — 홈 `공지` 한 줄 순환.
     homeNoticeData().rows 를 8초 간격으로 위로 살짝 밀어 올리며 바꿔 보여 준다.
     소식이 1개면 그대로 두고, 홈을 벗어나거나 화면을 다시 그리면 타이머를 먼저 정리한다
     (renderView 맨 앞의 stopNoticeRotation — 타이머가 겹쳐 빨라지는 일을 막는다).
     한 줄을 눌러 `공지 · 알림` 시트를 여는 동작(버튼 하나)은 그대로다. */
  var noticeTimer = null, noticeSwap = null;
  function stopNoticeRotation(){
    if (noticeTimer){ clearInterval(noticeTimer); noticeTimer = null; }
    if (noticeSwap){ clearTimeout(noticeSwap); noticeSwap = null; }
  }
  function startNoticeRotation(notice){
    stopNoticeRotation();
    var rows = (notice && Array.isArray(notice.rows)) ? notice.rows : [];
    if (rows.length < 2) return;
    var idx = 0;
    noticeTimer = setInterval(function(){
      if (state.tab !== 'home' || !document.body.classList.contains('home-view')){ stopNoticeRotation(); return; }
      var cur = document.querySelector('.hm2-notice .hm2-nt');
      if (!cur){ stopNoticeRotation(); return; }
      idx = (idx + 1) % rows.length;
      var next = rows[idx] || {};
      cur.classList.add('rot-out');
      noticeSwap = setTimeout(function(){
        noticeSwap = null;
        var el = document.querySelector('.hm2-notice .hm2-nt');
        if (!el){ stopNoticeRotation(); return; }
        el.textContent = next.t || '';
        el.className = 'hm2-nt rot-in' + (next.tone ? ' ' + next.tone : '');
      }, 280);
    }, 8000);
  }

  function renderView(){
    /* 화면을 다시 그리면 공지 순환 타이머를 먼저 정리한다(홈을 벗어나면 새로 걸지 않는다). */
    stopNoticeRotation();
    /* 홈에서만 흰 블록·연회색 바탕(오더체크식). 다른 화면은 기존 크림 톤 그대로. */
    document.body.classList.toggle('home-view',
      state.tab === 'home' && !PARTNER_MODE && !CLIENT_MODE && !!state.canEdit);
    /* v40 — 자재 라이브러리는 화면 전체를 쓰는 3단 작업 공간이다(사이드바·사이트 칩 접음). */
    document.body.classList.toggle('mat-ws',
      state.tab === 'materials' && !PARTNER_MODE && !CLIENT_MODE && !!state.canEdit);
    var view = document.getElementById('view');
    if (!view) return;
    /* 정산 폼은 화면과 함께 새로 그려진다 — 지금 커서가 그 폼 안에 있을 때만 '입력 중'으로 본다.
       (예전에는 그릴 때마다 무조건 false 로 풀어서, 폴링이 한 번만 돌아도 입력 보호가 꺼졌다) */
    var payFocus = document.activeElement;
    state.payEditing = !!(payFocus && payFocus.closest && payFocus.closest('form[data-form="payments"]') && isTypingElement(payFocus));

    if (!state.loaded && state.failed){
      view.innerHTML = '<div class="empty">'
        + '<h2>' + (PARTNER_MODE ? '시공자용 링크를 열지 못했어요' : '현장 정보를 불러오지 못했어요') + '</h2>'
        + '<p>' + esc(state.failMessage || '잠시 후 다시 시도해 주세요.') + '</p>'
        + '<button type="button" class="btn primary" data-act="refresh">다시 시도</button>'
        + '</div>';
      return;
    }

    if (!state.loaded){
      view.innerHTML = '<div class="loading"><span class="spinner"></span><span>현장 공정표를 불러오는 중…</span></div>';
      return;
    }

    /* 홈 — 관리자 첫 화면 (v38). 현장 요약 + 카테고리별 아이콘 타일 */
    if (!PARTNER_MODE && !CLIENT_MODE && state.canEdit && state.tab === 'home'){
      renderHomeView(view);
      return;
    }

    /* v40.44 — PC 전용 목록 화면: 현장목록 · 고객관리 · 발송·공유 */
    if (!PARTNER_MODE && !CLIENT_MODE && state.canEdit && state.tab === 'sites' && typeof pcSitesView === 'function'){
      pcSitesView(view); return;
    }
    if (!PARTNER_MODE && !CLIENT_MODE && state.canEdit && state.tab === 'clients' && typeof pcClientsView === 'function'){
      pcClientsView(view); return;
    }
    if (!PARTNER_MODE && !CLIENT_MODE && state.canEdit && state.tab === 'send' && typeof pcSendView === 'function'){
      pcSendView(view); return;
    }

    /* 회사 관리 — 사업 전체 손익 (관리자 전용, v38.2) */
    if (!PARTNER_MODE && !CLIENT_MODE && state.canEdit && state.tab === 'company'){
      renderCompanyView(view);
      return;
    }

    /* 회사 관리 — 거래처 · 담당자 관리 (v38.6) */
    if (!PARTNER_MODE && !CLIENT_MODE && state.canEdit && state.tab === 'contacts'){
      renderContactsView(view);
      return;
    }

    /* 회사 관리 — 전체 미수금 · AS 현황 (v38.6) */
    if (!PARTNER_MODE && !CLIENT_MODE && state.canEdit && state.tab === 'unpaid'){
      renderUnpaidView(view);
      return;
    }

    /* v38.7 — 회사 관리 · 자재 라이브러리 */
    if (!PARTNER_MODE && !CLIENT_MODE && state.canEdit && state.tab === 'materials'){
      injectFinishPaperStyle();
      renderMaterialsView(view);
      return;
    }

    /* v38.7 — 제안 · 마감 · 마감재 리스트 */
    if (!PARTNER_MODE && !CLIENT_MODE && state.canEdit && state.tab === 'finish'){
      injectFinishPaperStyle();
      renderFinishView(view);
      return;
    }

    /* v38.7 — 제안 · 마감 · 고객 제안서 */
    if (!PARTNER_MODE && !CLIENT_MODE && state.canEdit && state.tab === 'proposal'){
      injectFinishPaperStyle();
      renderProposalView(view);
      return;
    }

    /* v40.46 — 계약 · 정산 · 견적서 (순수 견적 장부) */
    if (!PARTNER_MODE && !CLIENT_MODE && state.canEdit && state.tab === 'estimate' && typeof renderEstimateView === 'function'){
      renderEstimateView(view);
      return;
    }

    /* 손익정산 탭 — 현장별 손익 (관리자 전용 화면) */
    if (!PARTNER_MODE && state.canEdit && state.tab === 'finance'){
      renderFinanceView(view);
      return;
    }

    /* v39.85 — 사내일정: 팀 캘린더 · 연차신청서 · 병가 · 경조사 */
    if (!PARTNER_MODE && !CLIENT_MODE && state.canEdit && state.tab === 'team' && typeof renderTeamView === 'function'){
      if (state.teamReqKind && typeof renderTeamRequestView === 'function') renderTeamRequestView(view, state.teamReqKind);
      else renderTeamView(view);
      return;
    }

    /* 전체일정 탭 — 관리자 전용 통합 캘린더 */
    if (!PARTNER_MODE && !CLIENT_MODE && state.canEdit && state.tab === 'agenda'){
      renderAgendaView(view);
      return;
    }

    var site = currentSite();
    if (!site){
      if (PARTNER_MODE){
        view.innerHTML = '<div class="empty">'
          + '<h2>현장을 찾지 못했어요</h2>'
          + '<p>링크가 만료되었거나 주소가 빠진 것 같아요.<br>담당자에게 시공자용 링크를 다시 받아 주세요.</p>'
          + '</div>';
        return;
      }
      if (!state.canEdit){
        var lookHtml = '<section class="head hero look">'
          + '<div class="hero-eyebrow"><i></i>우리 집 공사 매거진</div>'
          + '<h1 class="look-title">내 현장 공정표 보기</h1>'
          + '<p class="look-desc">안내받으신 <b>아파트명</b>과 <b>동·호수</b>를 넣으면<br>우리 집 공사 일정과 마감사진을 바로 볼 수 있어요.</p>'
          + '<form class="lookupform" data-form="lookup-site" data-no-submit>'
          +   '<label class="field"><span>아파트명</span><input name="siteName" autocomplete="off" placeholder="예: 미사강변 센트럴자이" required></label>'
          +   '<label class="field"><span>동·호수 <em>안내받으신 경우</em></span><input name="pin" autocomplete="off" placeholder="예: 101동 1204호"></label>'
          +   '<button type="submit" class="btn primary look-submit">내 현장 보기</button>'
          + '</form>'
          + '<p class="look-foot">공사가 끝난 뒤에도 마감사진과 하자 접수를 이 링크에서 볼 수 있어요.</p>'
          + '</section>';
        paintView(view, lookHtml);
        return;
      }
      view.innerHTML = '<div class="empty">'
        + '<h2>' + (state.canEdit ? '현장을 하나 만들어 볼까요?' : '아직 공정표가 없어요') + '</h2>'
        + '<p>' + (state.canEdit
            ? '단지명과 공사 기간만 넣으면<br>표준 인테리어 11공정이 자동으로 짜여요.'
            : '현장 공정표가 등록되면 이 링크에서 바로 볼 수 있어요.') + '</p>'
        + (state.canEdit ? '<button type="button" class="btn primary" data-act="new-site">+ 새 현장 만들기</button>' : '')
        + '</div>';
      return;
    }

    var tasks = loadTasks(site.id);
    var st = stats(site, tasks);

    var asList = asOf(site), asOpen = 0;
    for (var ai = 0; ai < asList.length; ai++) if (asList[ai].status !== 'done') asOpen++;
    var chgList0 = changesOf(site), chgWait = 0;
    for (var ci = 0; ci < chgList0.length; ci++) if (!chgList0[ci].approved) chgWait++;

    /* 관리자 화면은 상단 탭에서 고른 뷰(공정표·하자·추가견적·정산·계약서) 하나만 보여 준다. */
    var isAdmin = !!state.canEdit && !PARTNER_MODE;
    var sub = isAdmin ? normSubTab(state.subTab) : 'tasks';
    if (isAdmin) state.subTab = sub;
    var showTasks = !isAdmin || sub === 'tasks';

    /* ---- 히어로 요약 — 현장명·동호수·진행률·D-day를 한 카드에 ---- */
    var isClientView = !state.canEdit && !PARTNER_MODE;
    var todayStr0 = todayStr();
    /* 고객 화면 — 지금 고른 탭(공정표·입금일정·하자접수)을 먼저 정해 두고 머리를 거기에 맞게 그린다. */
    var ctab = 'tasks';
    if (isClientView){
      ctab = (state.clientTab === 'pay' || state.clientTab === 'as') ? state.clientTab : 'tasks';
      state.clientTab = ctab;
      /* 관리자에서 고른 필터(지연·예정)가 고객 화면까지 넘어오지 않게 고객 기준으로 되돌린다. */
      if (['all', 'now', 'done'].indexOf(state.filter) < 0) state.filter = 'all';
    }
    var heroFacts = '';
    if (PARTNER_MODE){
      heroFacts = '<span><em>공정</em><b>' + st.total + '</b>개</span>'
        + '<span><em>완료</em><b>' + st.done + '</b>개</span>'
        + '<span><em>오늘</em><b>' + st.todayCount + '</b>건</span>';
    } else {
      heroFacts = '<span><em>완료</em><b>' + st.done + '</b>/' + st.total + '</span>'
        + '<span><em>오늘</em><b>' + st.todayCount + '</b>건</span>'
        + (st.late ? '<span><em>지연</em><b>' + st.late + '</b>건</span>' : '');
    }
    var heroEyebrow = PARTNER_MODE
      ? '<i></i>시공 현장'
      : (isClientView ? '<i></i>우리 집 공사 매거진' : '<i></i>현장 공정표');
    /* 고객 화면 — 오늘 하는 공정과 다음 공정을 히어로에 나란히 강조한다.
       (전에는 둘 중 하나만 보여서, 오늘 공정이 있으면 다음 공정은 안 보였다) */
    var heroToday = '';
    if (isClientView){
      var nowRows = [], nextRow = null;
      for (var hi = 0; hi < tasks.length; hi++){
        var ht = tasks[hi];
        if (ht.done) continue;
        if (ht.start && ht.end && ht.start <= todayStr0 && todayStr0 <= ht.end){ nowRows.push(ht); continue; }
        if (!nextRow && ht.start && ht.start >= todayStr0) nextRow = ht;
      }
      var htChip = function(x, cls){
        return '<button type="button" class="ht-chip' + (cls ? ' ' + cls : '') + '" data-act="jump-task" data-id="' + esc(x.id) + '">'
          + esc(x.name) + '<i>' + fmtShort(x.end) + '까지</i></button>';
      };
      var parts = '';
      if (nowRows.length){
        parts += '<div class="ht-k">오늘 진행 중</div><div class="ht-list">'
          + nowRows.slice(0, 3).map(function(x){ return htChip(x, 'now'); }).join('')
          + (nowRows.length > 3 ? '<span class="ht-chip">외 ' + (nowRows.length - 3) + '</span>' : '')
          + '</div>';
      }
      if (nextRow){
        parts += '<div class="ht-sub"><div class="ht-k next">다음 공정</div>'
          + '<div class="ht-list"><button type="button" class="ht-chip" data-act="jump-task" data-id="' + esc(nextRow.id) + '">'
          + esc(nextRow.name) + '<i>' + fmtShort(nextRow.start) + ' 시작</i></button></div></div>';
      }
      if (!parts){
        parts = '<span class="ht-empty">' + (st.total ? '모든 공정이 끝났어요. 마감사진을 확인해 보세요.' : '공정이 등록되면 여기에서 바로 보여요.') + '</span>';
      }
      heroToday = '<div class="hero-today">' + parts + '</div>';
    }

    /* v38.2 — 관리자 `공정표` 탭은 공정표만 보이게 한다(큰 현장 카드·공통정보 바는 홈/현장정보로).
       고객·시공자 화면은 예전 정보 노출 그대로. */
    var leanSchedule = !!isAdmin && !CLIENT_MODE && !PARTNER_MODE;

    /* 시공자 화면 — 현장에 도착해 제일 먼저 누르는 담당자 전화 버튼을 맨 위에 크게 하나 둔다. */
    var heroHTML = '<section class="head hero">'
      + '<div class="head-top">'
      +   '<div class="hero-eyebrow">' + heroEyebrow + '</div>'
      +   '<div class="hero-top">'
      +     '<div class="hero-id">'
      +       '<div class="tags">'
      +         (site.pyeong ? '<span class="tag">' + esc(site.pyeong) + '</span>' : '')
      +         (site.sample ? '<span class="tag sample">예시</span>' : '')
      +         (PARTNER_MODE ? '<span class="tag">시공자용</span>' : '')
      +         (site.locked ? '<span class="tag">동·호수 확인</span>' : ((site.unit || site.viewPin) && String(site.name || '').indexOf(String(site.unit || site.viewPin)) < 0 ? '<span class="tag unit">' + esc(site.unit || site.viewPin) + '</span>' : ''))
      +         (isClientView ? '<span class="tag sample">보기 전용</span>' : '')
      +       '</div>'
      +       '<h1>' + esc(site.name) + '</h1>'
      +       '<p class="period">' + periodText(site) + '</p>'
      +     '</div>'
      +     '<div class="hero-side">'
      +       (state.canEdit
            ? '<div class="head-actions">'
              + '<button type="button" class="icon-btn" data-act="edit-site" aria-label="현장 수정">' + ICON_PENCIL + '</button>'
              + '<button type="button" class="icon-btn" data-act="ask-del-site" aria-label="현장 삭제">' + ICON_TRASH + '</button>'
              + '</div>'
            : '')
      +       '<div class="hero-dday"><b>' + esc(st.dd.value) + '</b><span>' + esc(st.dd.label) + '</span></div>'
      +     '</div>'
      +   '</div>'
      +   (showTasks
          ? '<div class="hero-progress">'
            + '<div class="hp-row"><span class="k">전체 진행률</span>'
            +   '<span class="v">' + st.pct + '<i>%</i></span></div>'
            + '<div class="bar"><span style="width:' + st.pct + '%"></span></div>'
            + '<div class="hero-facts">' + heroFacts + '</div>'
            + '</div>'
          : '')
      +   heroToday
      +   (isClientView ? siteInfoHTML(site) : '')
      +   (st.late && PARTNER_MODE ? '<p class="warn">예정일이 지난 공정 ' + st.late + '개가 있어요. 새 일정은 담당자가 다시 잡습니다.</p>' : '')
      +   (st.late && !isClientView && !PARTNER_MODE ? '<p class="warn">지연된 공정 ' + st.late + '개가 있어요. 날짜를 다시 잡아 주세요.</p>' : '')
      +   (st.late && isClientView ? '<p class="hero-hint">예정일이 지난 공정이 <b>' + st.late + '개</b> 있어요. 새 일정이 정해지면 바로 반영됩니다.</p>' : '')
      +   (site.sample && state.canEdit ? '<p class="hint">예시 현장이에요. 공정을 눌러 완료 표시를 해 보고, 필요 없으면 삭제하고 새 현장을 만들어 보세요.</p>' : '')
      +   (state.canEdit ? storageHTML(site) : '')
      + '</div>'
      + '</section>';

    /* v38.2 — 관리자 `공정표` 탭은 공정표만(현장 카드·공통정보 바 없이 진행률 한 줄).
       v38.14 — 고객 화면에서 입금일정·하자접수를 고르면 진행률·정보 카드를 접고 얇은 머리만 남긴다. */
    var html = (PARTNER_MODE ? partnerCallHTML(site) : '')
      + ((isClientView && ctab !== 'tasks') ? clientMiniHeadHTML(site, st, ctab) : (leanSchedule ? '' : heroHTML))
      + ((leanSchedule && sub === 'tasks') ? schedSummaryHTML(site, st, tasks) + schedToolbarHTML(tasks) : '')
      + (isAdmin && sub === 'tasks' && !leanSchedule ? siteInfoHTML(site) : '');

    if (site.locked){
      html += '<section class="head" style="margin-top:14px;text-align:center;padding:28px 18px">'
        + '<div class="lockmark" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg></div>'
        + '<h2 style="font-size:17px;font-weight:800;margin-bottom:6px">이 현장은 열람 비밀번호가 걸려 있어요</h2>'
        + '<p style="font-size:13px;color:var(--sub);margin-bottom:16px">안내받으신 현장 비밀번호를 입력하면 공정표와 마감사진을 볼 수 있어요.</p>'
        + '<form data-form="unlock-site" data-site-id="' + esc(site.id) + '" style="max-width:260px;margin:0 auto;display:grid;gap:8px" data-no-submit>'
        +   '<input name="pin" type="password" autocomplete="off" placeholder="현장 비밀번호 입력" style="height:44px;border-radius:12px;border:1px solid var(--line-strong);padding:0 14px;text-align:center;font-size:16px;background:var(--bg)">'
        +   '<button type="submit" class="btn primary" style="height:44px">현장 열기</button>'
        + '</form>'
        + '</section>';
      paintView(view, html);
      return;
    }

    if (PARTNER_MODE){
      if (!PARTNER_ONLY_AS) html += partnerCopyHTML(site);
      html += asPartnerHTML(site);
      if (PARTNER_ONLY_AS) showTasks = false;
    } else if (isAdmin){
      if (sub === 'as') html += asAdminHTML(site);
      else if (sub === 'changes') html += changesAdminHTML(site);
      else if (sub === 'payment') html += paymentsCardHTML(site);
      else if (sub === 'contract') html += contractCardHTML(site);
    } else {
      /* 고객 화면 — 3탭은 위 고정 탭 독(#modetabs)에서 그린다. 본문에는 탭을 두지 않는다. */
      var asOpenCount = 0;
      for (var aci = 0; aci < asList.length; aci++) if (asList[aci].status !== 'done') asOpenCount++;
      var payHtml = site.payments ? clientPaymentsHTML(site.payments) : '';
      if (ctab === 'pay'){
        html += payHtml || '<div class="ctab-empty"><b>아직 등록된 입금 일정이 없어요</b><span>계약금·중도금·잔금 일정이 등록되면 여기에서 날짜와 입금 여부를 확인하실 수 있어요.</span></div>';
      } else if (ctab === 'as'){
        html += asCardHTML(site);
      } else {
        if (chgList0.length) html += changesCardHTML(site);
      }
      showTasks = showTasks && ctab === 'tasks';
    }

    var rows = tasks.map(function(t, i){ return { t: t, i: i }; }).filter(function(row){
      var tk = row.t;
      /* v39.84 — 일정표 칩과 같은 기준(완료 / 진행중·지연 / 예정·미정)으로 거른다. */
      if (state.filter === 'doing') return taskGroupOf(tk) === 'doing';
      if (state.filter === 'plan') return taskGroupOf(tk) === 'plan';
      if (state.filter === 'done') return tk.done === true;
      if (state.filter === 'late') return !tk.done && !!tk.end && todayStr() > tk.end;
      if (state.filter === 'ready') return !tk.done && !!tk.start && todayStr() < tk.start;
      if (state.filter === 'undated') return !tk.done && !tk.start && !tk.end;
      if (state.filter === 'now'){
        /* 오늘·진행중 — 오늘 날짜에 걸친 공정이거나 아직 끝나지 않은 공정.
           (오늘 시작한 완료 건처럼 '오늘 걸친' 공정도 함께 보여 준다) */
        var live = !tk.done;
        var crossing = !!(tk.start && tk.end && tk.start <= todayStr() && todayStr() <= tk.end);
        return live || crossing;
      }
      return true;
    });

    if (showTasks && !leanSchedule){
      html += '<div class="toolbar">'
        + '<div class="tb-left">공정 <b>' + st.total + '</b>개 · 완료 <b>' + st.done + '</b>개</div>'
        + '<div class="tb-right">'
        +   (state.canEdit ? '<button type="button" class="linkbtn" data-act="sort-date">날짜순</button>' : '')
        +   '<div class="seg filter" role="group" aria-label="공정 필터">'
        +     '<button type="button" class="' + (state.filter === 'all' ? 'on' : '') + '" data-act="filter" data-filter="all" aria-pressed="' + (state.filter === 'all' ? 'true' : 'false') + '">전체</button>'
        +     '<button type="button" class="' + (state.filter === 'now' ? 'on' : '') + '" data-act="filter" data-filter="now" aria-pressed="' + (state.filter === 'now' ? 'true' : 'false') + '">오늘·진행중</button>'
        +     '<button type="button" class="' + (state.filter === 'done' ? 'on' : '') + '" data-act="filter" data-filter="done" aria-pressed="' + (state.filter === 'done' ? 'true' : 'false') + '">완료</button>'
        +   '</div>'
        + '</div>'
        + '</div>';
    }

    if (showTasks){
      /* v39.84 — 일정표 보기에서 행을 누르면 그 공정의 수정 폼이 열린다.
         폼은 넓은 카드 모양 그대로 보여야 손보기 편해서, 수정하는 동안은 카드 보기로 잠시 바꾼다. */
      /* v40.07 — 카드(일정표) 보기에서는 수정 폼을 목록 안에 펼치지 않고, 아래에서 올라오는 공정 팝업에 담는다. */
      var tableMode = leanSchedule && taskViewMode() === 'table';
      if (rows.length){
        if (leanSchedule){
          /* v40.19 — 관리자 공정표는 한 화면(목록 + 간트 타임라인)으로만 그린다. */
          html += ptxGridHTML(site, rows, tasks);
          if (state.canEdit && state.editingTask) html += taskSheetHTML(site, tasks);
          if (state.canEdit && state.taskDone && !state.editingTask) html += taskDonePopHTML();
        } else if (tableMode){
          html += taskTableHTML(site, rows, tasks.length);
          if (state.canEdit && state.editingTask) html += taskSheetHTML(site, tasks);
          if (state.canEdit && state.taskDone && !state.editingTask) html += taskDonePopHTML();
        } else {
          if (!leanSchedule && !isClientView) html += colsBarHTML();
          /* v40.10 — 관리자 간트보기도 공정 수정은 목록 안이 아니라 같은 공정 팝업에서(대표님: 팝업이 안 바뀌었다) */
          var edId = state.editingTask;
          if (leanSchedule) state.editingTask = null;
          try {
            html += '<div class="tasks ' + taskColsClass() + '">' + rows.map(function(row){
              return taskHTML(site, row.t, row.i, tasks.length);
            }).join('') + '</div>';
          } finally { state.editingTask = edId; }
          if (leanSchedule && state.canEdit && state.editingTask) html += taskSheetHTML(site, tasks);
          if (leanSchedule && state.canEdit && state.taskDone && !state.editingTask) html += taskDonePopHTML();
        }
      } else {
        html += '<div class="empty-filter">'
          + '<b>해당 조건의 공정이 없어요</b>'
          + '<span>' + (state.filter === 'done'
            ? '아직 완료한 공정이 없어요. 공정을 끝내면 여기 모입니다.'
            : (state.filter === 'now'
              ? '오늘 걸친 공정도, 남은 공정도 없어요. 전체에서 지난 공정을 볼 수 있어요.'
              : (state.filter === 'late'
                ? '지연된 공정이 없어요. 일정대로 가고 있어요.'
                : (state.filter === 'ready'
                  ? '아직 시작 전인 공정이 없어요.'
                  : (state.filter === 'undated'
                    ? '일정이 비어 있는 공정이 없어요.'
                    : '아직 등록된 공정이 없어요.'))))) + '</span>'
          + '</div>';
      }

      if (state.canEdit && state.filter !== 'done'){
        /* v40.24 — 관리자 한 화면 공정표에서는 `빠른 추가` 칩을 접는다(한 화면에 다 담기게).
           공정 등록은 상단 `+ 공정 추가`가 맡는다. */
        if (!leanSchedule) html += taskQuickAddHTML();
        /* v40.04 — 일정표(카드 목록) 보기에서는 목록 바로 아래 `공정 추가 · 공정 순서 변경` 두 버튼이 맡는다 */
        /* v40.19 — 관리자 한 화면 공정표는 상단 바의 `+ 공정 추가`가 맡는다. */
        if (!leanSchedule && !(tableMode && rows.length)) html += '<button type="button" class="addcard" data-act="add-task">+ 공정 추가</button>';
      }
    }

    if (isAdmin && sub !== 'tasks' && !winBarOn()){
      html += '<div class="subback"><button type="button" class="linkbtn" data-act="go-home">← 홈으로 돌아가기</button></div>';
    }
    /* 시공자 화면 — 상세 정보는 공정 아래에 두고, 맨 위는 원터치 복사 카드가 맡는다. */
    if (PARTNER_MODE && sub === 'tasks'){
      html += '<div class="si-block"><div class="si-cap">현장 정보 전체</div>' + siteInfoHTML(site) + '</div>';
    }

    /* v38.72 — 하자·추가견적·입금일정·계약서 탭에서는 공정표용 안내문이 맞지 않아 공정표에서만 띄운다. */
    var footText = PARTNER_MODE
        ? '마감사진 올리기와 하자 처리 완료는 이 화면에서 바로 저장됩니다. 일정·작업지시서는 담당자가 올린 그대로 보입니다.'
        : (state.canEdit
          ? ((sub === 'tasks' && !leanSchedule) ? '완료 표시와 일정 수정은 누르는 즉시 서버에 저장되고, 이 링크를 보는 화면에도 반영돼요.' : '')
          : '이 화면은 보기 전용입니다. 사진을 크게 열면 그림·글자를 남길 수 있어요.');
    if (footText) html += '<p class="foot">' + footText + '</p>';

    /* 현장 하단 보조 도구 — 관리자 화면에서는 `+ 추가옵션` 메뉴로 모았고, 고객·시공자 화면에만 남긴다. */
    if (showBodyTools()){
      html += '<div class="foot-tools">'
        + '<button type="button" class="linkbtn util" data-act="print">인쇄</button>'
        + '<button type="button" class="linkbtn util" data-act="pdf-save">PDF 저장</button>'
        + '<button type="button" class="linkbtn util set" data-act="settings-open" aria-label="설정 열기">'
        +   '설정</button>'
        + '</div>';
    }

    /* 새로 그리는 화면의 입력값을 기준선으로 잡고, 그 전에 잡아 둔 작성 중 값을 되돌린다. */
    paintView(view, html);
    /* v40.24 — 한 화면 공정표: 막대 안 공정명이 칸에 다 안 들어가면 바로 옆으로 옮긴다. */
    if (leanSchedule && sub === 'tasks'){ ptxFitRows(view); ptxFitBarLabels(view); }

    if (state.focusEditor){
      state.focusEditor = false;
      var input = view.querySelector('.editor input[name="name"]');
      if (input){
        var card = input.closest('.editor');
        if (card && card.scrollIntoView) card.scrollIntoView({ block: 'center', behavior: 'smooth' });
        input.focus();
        try { input.setSelectionRange(0, input.value.length); } catch(e){}
      }
    }
  }

  /* ================= photos ================= */
  function photoUrl(id){ return '/api/photo?id=' + encodeURIComponent(id); }
  function fileUrl(kind, id){
    return kind === 'workorder'
      ? '/api/photo?kind=workorder&id=' + encodeURIComponent(id)
      : photoUrl(id);
  }

  function tagsOf(t, fileId){
    var map = (t && t.tags) || {};
    var list = map[fileId];
    return Array.isArray(list) ? list : [];
  }
  function tagCountHTML(t, fileId){
    var n = tagsOf(t, fileId).length;
    return n ? '<span class="tagcount">' + n + '</span>' : '';
  }

  function photosHTML(t){
    var photos = Array.isArray(t.photos) ? t.photos : [];
    if (!photos.length) return '';
    var cells = photos.map(function(pid, i){
      return '<button type="button" class="photo" data-act="photo" data-id="' + esc(t.id) + '" data-index="' + i + '" aria-label="마감사진 ' + (i + 1) + ' 크게 보기">'
        + '<img src="' + photoUrl(pid) + '" alt="' + esc(t.name) + ' 마감사진 ' + (i + 1) + '" loading="lazy" decoding="async">'
        + tagCountHTML(t, pid)
        + '</button>';
    }).join('');
    return '<div class="photos">' + cells + '</div>';
  }

  /* 작업지시서가 붙은 공정 — 카드에서 바로 이름을 눌러 연다. */
  function workOrdersHTML(t){
    var wos = Array.isArray(t.workOrders) ? t.workOrders : [];
    var memo = typeof t.workOrderMemo === 'string' ? t.workOrderMemo.trim() : '';
    if (!wos.length && !memo) return '';
    var chips = wos.map(function(w, i){
      var isPdf = w.type === 'application/pdf';
      var n = tagsOf(t, w.id).length;
      return '<button type="button" class="wochip' + (isPdf ? ' pdf' : '') + '" data-act="wo-open" data-id="' + esc(t.id) + '" data-file="' + esc(w.id) + '"'
        + ' aria-label="작업지시서 ' + esc(w.name || (i + 1)) + ' 열기">'
        + '<span class="k">' + (isPdf ? 'PDF' : 'IMG') + '</span>'
        + '<b>' + esc(w.name || ('작업지시서 ' + (i + 1))) + '</b>'
        + (n ? '<span class="cnt">' + n + '</span>' : '')
        + '</button>';
    }).join('');
    var memoHtml = memo
      ? '<div class="womemo"><span class="womemo-k">작업지시 메모</span>'
        + '<div class="womemo-text">' + esc(memo) + '</div>'
        + (memo.length > 140 ? '<button type="button" class="womemo-more" data-act="wo-memo-more">더보기</button>' : '')
        + '</div>'
      : '';
    return '<div class="wos">'
      + (wos.length ? '<span class="wos-head">작업지시서</span>' + chips : '')
      + memoHtml
      + '</div>';
  }

  var _heicLoader = null;
  function ensureHeic2Any(){
    if (window.heic2any) return Promise.resolve(window.heic2any);
    if (_heicLoader) return _heicLoader;
    _heicLoader = new Promise(function(resolve, reject){
      var s = document.createElement('script');
      s.src = 'https://cdn.jsdelivr.net/npm/heic2any@0.0.4/dist/heic2any.min.js';
      s.async = true;
      s.onload = function(){
        if (window.heic2any) resolve(window.heic2any);
        else { _heicLoader = null; reject(new Error('heic2any load failed')); }
      };
      s.onerror = function(){ _heicLoader = null; reject(new Error('heic2any script error')); };
      document.head.appendChild(s);
    });
    return _heicLoader;
  }

  function drawToJpegDataUrl(srcObj, w, h, maxSize, quality){
    var max = maxSize || 1000;
    var q = quality || 0.78;
    if (!w || !h) throw apiError('사진 크기를 읽지 못했어요');
    var scale = Math.min(1, max / Math.max(w, h));
    var cw = Math.max(1, Math.round(w * scale));
    var ch = Math.max(1, Math.round(h * scale));
    var canvas = document.createElement('canvas');
    canvas.width = cw;
    canvas.height = ch;
    var ctx = canvas.getContext('2d');
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, cw, ch);
    ctx.drawImage(srcObj, 0, 0, cw, ch);
    return canvas.toDataURL('image/jpeg', q);
  }

  function decodeViaImageUrl(srcUrl, maxSize, quality){
    return new Promise(function(resolve, reject){
      var img = new Image();
      img.onload = function(){
        try {
          var w = img.naturalWidth || img.width;
          var h = img.naturalHeight || img.height;
          resolve(drawToJpegDataUrl(img, w, h, maxSize, quality));
        } catch(err){
          reject(err);
        }
      };
      img.onerror = function(){ reject(new Error('img decode error')); };
      img.src = srcUrl;
    });
  }

  function decodeFileToJpeg(file, maxSize, quality){
    var tryBitmap = (typeof createImageBitmap === 'function')
      ? createImageBitmap(file).then(function(bmp){
          try {
            var out = drawToJpegDataUrl(bmp, bmp.width, bmp.height, maxSize, quality);
            if (bmp.close) bmp.close();
            return out;
          } catch(e){
            if (bmp && bmp.close) bmp.close();
            throw e;
          }
        })
      : Promise.reject(new Error('no createImageBitmap'));

    return tryBitmap.catch(function(){
      var blobUrl = null;
      try { blobUrl = URL.createObjectURL(file); } catch(e){}
      if (!blobUrl) return Promise.reject(new Error('no blob url'));
      return decodeViaImageUrl(blobUrl, maxSize, quality).finally(function(){
        try { URL.revokeObjectURL(blobUrl); } catch(e){}
      });
    }).catch(function(){
      return new Promise(function(resolve, reject){
        try {
          var fr = new FileReader();
          fr.onload = function(){
            decodeViaImageUrl(String(fr.result || ''), maxSize, quality).then(resolve, reject);
          };
          fr.onerror = function(){ reject(new Error('filereader error')); };
          fr.readAsDataURL(file);
        } catch(e){ reject(e); }
      });
    });
  }

  function compressImage(file, maxSize, quality){
    return decodeFileToJpeg(file, maxSize, quality).catch(function(){
      return ensureHeic2Any().then(function(heic2any){
        return heic2any({ blob: file, toType: 'image/jpeg', quality: 0.85 });
      }).then(function(res){
        var jpegBlob = Array.isArray(res) ? res[0] : res;
        if (!jpegBlob) throw new Error('empty heic result');
        return decodeFileToJpeg(jpegBlob, maxSize, quality);
      });
    }).catch(function(){
      throw apiError('이 사진 형식은 브라우저에서 열 수 없어요. JPG로 저장해서 올려 주세요.');
    });
  }

  function pickPhoto(taskId){
    if (!state.canEdit || state.photoBusy) return;
    var input = document.getElementById('photoInput');
    if (!input) return;
    state.photoTaskId = taskId;
    input.value = '';
    input.click();
  }

  async function onPhotoPicked(input){
    if (!state.canEdit || state.photoBusy) return;
    var taskId = state.photoTaskId;
    var site = currentSite();
    if (!site || !taskId) return;

    var files = [];
    var picked = input.files || [];
    for (var i = 0; i < picked.length; i++) files.push(picked[i]);
    input.value = '';
    if (!files.length) return;

    var list0 = loadTasks(site.id);
    var idx0 = findTask(list0, taskId);
    if (idx0 < 0) return;
    var have = (list0[idx0].photos || []).length;
    var room = 20 - have;
    if (room <= 0){ toast('사진은 공정당 20장까지예요'); return; }
    var pickedList = files.slice(0, room);
    if (files.length > room) toast('20장까지만 저장돼요. 앞의 ' + room + '장만 올렸어요');
    uploadTaskPhotos(taskId, pickedList);
  }

  /* ------------------------------------------------------------------
     v38.12 — 마감사진 올리기
      ① 한 장씩 압축→업로드하고 성공한 것부터 모아 한 번에 공정에 붙인다(왕복·rev 증가·고객 알림을 아낀다).
      ② 중간에 실패하면 성공한 사진은 그대로 살리고, 실패한 파일은 기억해 두었다가 `다시 시도`로 이어 올린다.
         (조용히 사라지거나 `올리는 중`에서 멈추지 않는다)
      ③ 사진은 올라갔는데 공정에 붙이는 저장이 실패하면 그 id 를 이 기기에 남겨 두고, 화면에 `저장 대기` 로 띄운다.
         다음 저장이나 새로고침 뒤에 자동으로 한 번 더 붙인다.
     ------------------------------------------------------------------ */
  var PHOTO_PENDING_KEY = 'hhauz:photo-pending';
  function readPhotoPending(){
    try {
      var v = JSON.parse(localStorage.getItem(PHOTO_PENDING_KEY) || '{}');
      return (v && typeof v === 'object') ? v : {};
    } catch(e){ return {}; }
  }
  function writePhotoPending(map){
    state.photoPending = map;
    try { localStorage.setItem(PHOTO_PENDING_KEY, JSON.stringify(map)); } catch(e){}
  }
  function pendingFor(siteId, taskId){
    var map = readPhotoPending();
    var key = siteId + ':' + taskId;
    var item = map[key];
    return (item && Array.isArray(item.photoIds) && item.photoIds.length) ? item : null;
  }
  function queuePendingPhotos(siteId, taskId, ids){
    if (!siteId || !taskId || !ids || !ids.length) return;
    var map = readPhotoPending();
    var key = siteId + ':' + taskId;
    var cur = (map[key] && Array.isArray(map[key].photoIds)) ? map[key].photoIds : [];
    map[key] = { siteId: siteId, taskId: taskId, photoIds: cur.concat(ids).filter(function(v, i, a){ return a.indexOf(v) === i; }).slice(0, 20), at: nowIso() };
    writePhotoPending(map);
  }
  function clearPendingPhotos(siteId, taskId, ids){
    var map = readPhotoPending();
    var key = siteId + ':' + taskId;
    if (!map[key]) return;
    if (Array.isArray(ids) && ids.length){
      var rest = (map[key].photoIds || []).filter(function(id){ return ids.indexOf(id) < 0; });
      if (rest.length) map[key] = Object.assign({}, map[key], { photoIds: rest });
      else delete map[key];
    } else delete map[key];
    writePhotoPending(map);
  }

  async function uploadTaskPhotos(taskId, files){
    var site = currentSite();
    if (!site || !state.canEdit || !taskId || state.photoBusy || !files || !files.length) return;
    var added = [];
    var failedFiles = [];
    var lastErr = null;
    state.photoBusy = true;
    state.saving++;
    renderSync();
    try {
      for (var k = 0; k < files.length; k++){
        toast('마감사진 올리는 중… ' + (k + 1) + '/' + files.length, null, 20000);
        try {
          var dataUrl = await compressImage(files[k]);
          var res = await apiPost({ action: 'upload', data: dataUrl }, '/api/photo');
          if (!res || !res.id) throw apiError('사진을 저장하지 못했어요');
          added.push(res.id);
        } catch(err){
          lastErr = err;
          for (var r = k; r < files.length; r++) failedFiles.push(files[r]);
          break;
        }
      }
    } finally {
      state.saving--;
      state.photoBusy = false;
    }
    state.photoRetry = failedFiles.length ? { taskId: taskId, files: failedFiles } : null;

    var siteId = site.id;
    if (added.length){
      var linked = await linkTaskPhotos(siteId, taskId, added);
      if (!linked) queuePendingPhotos(siteId, taskId, added);
    }
    if (state.photoTask === taskId) renderPhotoBody();
    else if (added.length) state.editingTask = taskId;
    render();

    if (failedFiles.length){
      toast((lastErr && lastErr.message ? lastErr.message : '사진을 올리지 못했어요') + ' · ' + failedFiles.length + '장 남았어요',
        { label: '다시 시도', fn: function(){ retryTaskPhotoUpload(taskId); } }, 6000);
      return;
    }
    toast(added.length + '장 첨부했어요' + (pendingFor(siteId, taskId) ? ' · 저장이 늦어지면 자동으로 다시 붙여요' : ''));
  }

  /* 사진 id 들을 공정에 붙이고, 서버 응답에 그대로 들어왔는지 확인한다. */
  async function linkTaskPhotos(siteId, taskId, ids){
    var tasks = loadTasks(siteId).slice();
    var j = findTask(tasks, taskId);
    if (j < 0) return false;
    var have = Array.isArray(tasks[j].photos) ? tasks[j].photos.slice() : [];
    var pushed = [];
    for (var i = 0; i < ids.length; i++){
      if (have.indexOf(ids[i]) >= 0) pushed.push(ids[i]);
      else if (have.length < 20){ have.push(ids[i]); pushed.push(ids[i]); }
    }
    /* 20장을 넘어 붙일 수 없는 몇 장은 대기열에서 빼 둔다(영원히 다시 시도하지 않게). */
    var overflow = ids.filter(function(id){ return pushed.indexOf(id) < 0; });
    if (!pushed.length){ clearPendingPhotos(siteId, taskId, overflow); return true; }
    tasks[j] = Object.assign({}, tasks[j], { photos: have });
    var body = await mutate({ action: 'save-tasks', siteId: siteId, tasks: tasks }, null);
    if (!body) return false;
    var now = loadTasks(siteId);
    var at = findTask(now, taskId);
    var saved = at >= 0 && Array.isArray(now[at].photos) ? now[at].photos : [];
    clearPendingPhotos(siteId, taskId, overflow);
    for (var q = 0; q < pushed.length; q++) if (saved.indexOf(pushed[q]) < 0) return false;
    clearPendingPhotos(siteId, taskId, pushed);
    return true;
  }

  function retryTaskPhotoUpload(taskId){
    var r = state.photoRetry;
    if (!r || r.taskId !== taskId || !r.files.length) return;
    var files = r.files.slice();
    state.photoRetry = null;
    uploadTaskPhotos(taskId, files);
  }

  /* 사진은 올라갔는데 공정에 못 붙은 것 — 화면의 `다시 붙이기` 와 새로고침 뒤 자동 시도가 같은 곳을 쓴다. */
  async function retryPendingPhotos(siteId, taskId){
    var item = pendingFor(siteId, taskId);
    if (!item || state.saving > 0) return false;
    toast('사진 ' + item.photoIds.length + '장을 다시 붙이는 중…', null, 8000);
    var ok = await linkTaskPhotos(siteId, taskId, item.photoIds);
    if (ok) toast('사진 ' + item.photoIds.length + '장을 저장했어요');
    if (state.photoTask === taskId) renderPhotoBody();
    render();
    return ok;
  }

  /* 새로고침·앱 재실행 뒤 — 서버에 붙지 못한 사진이 남아 있으면 한 번만 조용히 이어 붙인다. */
  async function resumePendingPhotos(){
    if (!state.canEdit) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    var map = readPhotoPending();
    var todo = [];
    for (var key in map){
      if (!has(map, key)) continue;
      var item = map[key];
      if (!item || !item.siteId || !item.taskId || !Array.isArray(item.photoIds) || !item.photoIds.length){ delete map[key]; continue; }
      if (findTask(loadTasks(item.siteId), item.taskId) < 0){ delete map[key]; continue; }
      todo.push(item);
    }
    writePhotoPending(map);
    for (var i = 0; i < todo.length; i++) await retryPendingPhotos(todo[i].siteId, todo[i].taskId);
  }

  /* ================= 시공자(반장님) 쓰기 =================
     시공자용 링크로 연 화면에서 현장에서 바로 하는 두 가지 — 마감사진 올리기와 하자 처리 완료.
     일반 업로드와 같은 압축·용량 제한을 그대로 쓰고, 서버가 현장 범위를 확인한 뒤에만 저장한다. */
  function partnerPickPhoto(taskId){
    if (!PARTNER_MODE || state.photoBusy) return;
    var input = document.getElementById('photoInput');
    if (!input) return;
    state.photoTaskId = taskId;
    input.value = '';
    input.click();
  }

  async function onPartnerPhotoPicked(input){
    if (!PARTNER_MODE || state.photoBusy) return;
    var taskId = state.photoTaskId;
    var site = currentSite();
    if (!site || !taskId || !PARTNER) return;
    var files = [];
    var picked = input.files || [];
    for (var i = 0; i < picked.length; i++) files.push(picked[i]);
    input.value = '';
    if (!files.length) return;

    var list0 = loadTasks(site.id);
    var idx0 = findTask(list0, taskId);
    if (idx0 < 0){ toast('공정을 찾지 못했어요. 새로고침 후 다시 시도해 주세요'); return; }
    var room = 20 - (list0[idx0].photos || []).length;
    if (room <= 0){ toast('마감사진은 공정당 20장까지예요'); return; }
    var use = files.slice(0, room);
    if (files.length > room) toast('20장까지만 저장돼요. 앞의 ' + room + '장만 올렸어요');

    state.photoBusy = true;
    state.saving++;
    render();
    var added = 0;
    var failed = 0;
    var lastErr = null;
    for (var k = 0; k < use.length; k++){
      toast('마감사진 올리는 중… ' + (k + 1) + '/' + use.length, null, 20000);
      try {
        var dataUrl = await compressImage(use[k]);
        var up = await apiPost({ action: 'upload', data: dataUrl }, '/api/photo');
        if (!up || !up.id) throw apiError('사진을 올리지 못했어요');
        /* 한 장씩 바로 그 공정에 붙인다 — 중간에 끊겨도 앞의 사진은 이미 저장돼 있다. */
        var body = await apiPost({ action: 'partner-add-task-photo', siteId: site.id, taskId: taskId, photoId: up.id });
        if (body && body.sites) applyServerState(body);
        added++;
      } catch(err){
        lastErr = err;
        failed++;
      }
    }
    state.saving--;
    state.photoBusy = false;
    render();
    if (added || failed){
      toast((added ? added + '장 마감사진을 올렸어요' : '사진을 올리지 못했어요')
        + (failed ? ' · ' + failed + '장 실패' + (lastErr && lastErr.message ? ' (' + lastErr.message + ')' : '') : ''),
        null, failed ? 6000 : 1900);
    }
  }

  async function partnerSetAsStatus(id, status){
    var site = currentSite();
    if (!PARTNER_MODE || !site || !id || state.partnerAsBusy) return;
    if (status !== 'assigned' && status !== 'done') return;
    state.partnerAsBusy = id;
    state.saving++;
    render();
    try {
      var body = await apiPost({ action: 'partner-set-as-status', siteId: site.id, requestId: id, status: status });
      if (body && body.sites) applyServerState(body);
      toast(status === 'done' ? '처리 완료로 바꿨어요 · 담당자 화면에도 표시됩니다' : '진행중으로 되돌렸어요');
    } catch(err){
      toast(err.message || '상태를 바꾸지 못했어요', null, 4200);
    }
    state.saving--;
    state.partnerAsBusy = null;
    render();
  }

  /* v38.12 — 마감사진 삭제
     화면(공정.photos)에서 빼는 저장 한 번으로 끝낸다. 파일은 서버가 `참조가 끊긴 사진` 만 골라 함께 지운다
     (제안서 대표 이미지처럼 다른 곳이 같은 사진 id 를 쓰고 있으면 파일은 남긴다 — 그 화면이 깨지지 않게).
     예전에는 저장 뒤에 /api/photo DELETE 를 또 불렀는데, 그 요청이 나중에 도착하면 다른 곳이 쓰는 파일까지 지웠다. */
  async function removePhoto(taskId, photoId){
    var site = currentSite();
    if (!site || !state.canEdit || !photoId) return;
    var tasks = loadTasks(site.id).slice();
    var idx = findTask(tasks, taskId);
    if (idx < 0) return;
    var next = (tasks[idx].photos || []).filter(function(p){ return p !== photoId; });
    var tags = Object.assign({}, tasks[idx].tags || {});
    delete tags[photoId];
    tasks[idx] = Object.assign({}, tasks[idx], { photos: next, tags: tags });

    var body = await mutate({ action: 'save-tasks', siteId: site.id, tasks: tasks }, null);
    if (!body) return;
    /* 열려 있던 크게 보기가 지운 사진을 가리키고 있으면 그 자리에서 정리한다. */
    if (state.lightbox && state.lightbox.taskId === taskId && (state.lightbox.ids || []).indexOf(photoId) >= 0){
      var ids = state.lightbox.ids.filter(function(x){ return x !== photoId; });
      if (!ids.length){ closeLightbox(); }
      else {
        state.lightbox = Object.assign({}, state.lightbox, { ids: ids, index: Math.min(state.lightbox.index, ids.length - 1) });
        if (!document.getElementById('lightbox').hidden) showLightbox();
      }
    }
    if (state.photoTask === taskId){ renderPhotoBody(); render(); }
    else { state.editingTask = taskId; render(); }
    toast('사진을 삭제했어요');
  }

  function editorWorkOrdersHTML(t){
    var wos = Array.isArray(t.workOrders) ? t.workOrders : [];
    var pub = t.woPublic !== false;
    var html = '<div class="photos-label" style="margin-top:14px">작업지시서 <em>' + wos.length + '/' + MAX_WORK_ORDERS + ' · 사진·PDF</em></div>';
    if (wos.length){
      html += '<div class="doclist">' + wos.map(function(w){
        var isPdf = w.type === 'application/pdf';
        var n = tagsOf(t, w.id).length;
        return '<div class="docrow">'
          + '<span class="docico' + (isPdf ? ' pdf' : '') + '">' + (isPdf ? 'PDF' : 'IMG') + '</span>'
          + '<div class="docmeta"><b>' + esc(w.name || '작업지시서') + '</b>'
          +   '<span>' + fmtBytes(w.size) + ' · ' + fmtFull(String(w.uploadedAt || '').slice(0, 10)) + (n ? ' · 태그 ' + n : '') + '</span></div>'
          + '<button type="button" class="btn sm" data-act="wo-open" data-id="' + esc(t.id) + '" data-file="' + esc(w.id) + '">보기</button>'
          + '<button type="button" class="icon-btn sm" data-act="wo-remove" data-id="' + esc(t.id) + '" data-file="' + esc(w.id) + '" aria-label="작업지시서 삭제">×</button>'
          + '</div>';
      }).join('') + '</div>';
    } else {
      html += '<p class="wos-empty">아직 첨부된 작업지시서가 없어요. 인테리어 도면·지시서 사진이나 PDF를 올려 두면 고객이 바로 확인할 수 있어요.</p>';
    }
    if (wos.length < MAX_WORK_ORDERS){
      html += '<button type="button" class="addcard" data-act="wo-add" data-id="' + esc(t.id) + '">+ 작업지시서 올리기 (사진 · PDF · 4MB 이하)</button>';
    }
    /* 작업지시서 메모 — 여러 줄로 자유롭게 적으면 멈추면 자동 저장된다. */
    html += '<div class="womemo-field">'
      +   '<label class="field" style="margin:0"><span>작업지시서 메모 <em>작업지시서와 함께 보여요</em></span>'
      +     '<textarea name="woMemo" data-act="wo-memo" data-id="' + esc(t.id) + '" rows="3" maxlength="1500"'
      +     ' placeholder="현장에서 참고할 내용 · 예: 상부장 높이 2,400 / 콘센트 위치 조정 / 자재 입고일">' + esc(t.workOrderMemo || '') + '</textarea>'
      +   '</label>'
      +   '<span class="wos-tip">입력 후 잠시 기다리면 자동 저장돼요 · 최대 1,500자(줄바꿈 그대로 반영)</span>'
      + '</div>'
    html += '<label class="switchrow" style="margin-top:10px">'
      +   '<span class="sw' + (pub ? ' on' : '') + '"><input type="checkbox" data-act="wo-public" data-id="' + esc(t.id) + '"' + (pub ? ' checked' : '') + '><i></i></span>'
      +   '<span class="swtext"><b>고객 화면에 작업지시서 공개</b><em>'
      +     (pub ? '고객이 작업지시서를 열어 보고, 이미지마다 태그를 남길 수 있어요.' : '고객 화면에는 마감사진만 보입니다.') + '</em></span>'
      + '</label>';
    return html;
  }

  /* 작업지시서를 바꾼 뒤 — 시공담당자정보 패널이 열려 있으면 그 안만 다시 그리고, 아니면 공정 편집기를 다시 연다. */
  function refreshWorkOrderView(taskId){
    if (state.partnerTask && state.partnerTask === taskId){
      renderPartnerBody();
      renderView();
      return;
    }
    state.editingTask = taskId;
    render();
  }

  /* --- 작업지시서 파일 --- */
  function pickWorkOrder(taskId){
    if (!state.canEdit || state.woBusy) return;
    var input = document.getElementById('workOrderInput');
    if (!input) return;
    state.woTaskId = taskId;
    input.value = '';
    input.click();
  }

  async function onWorkOrderPicked(input){
    if (!state.canEdit || state.woBusy) return;
    var site = currentSite();
    var taskId = state.woTaskId;
    if (!site || !taskId) return;

    var files = [];
    var picked = input.files || [];
    for (var i = 0; i < picked.length; i++) files.push(picked[i]);
    input.value = '';
    if (!files.length) return;

    var tasks0 = loadTasks(site.id).slice();
    var idx0 = findTask(tasks0, taskId);
    if (idx0 < 0) return;
    var have = Array.isArray(tasks0[idx0].workOrders) ? tasks0[idx0].workOrders.length : 0;
    var room = MAX_WORK_ORDERS - have;
    if (room <= 0){ toast('작업지시서는 공정당 ' + MAX_WORK_ORDERS + '개까지예요'); return; }
    var list = files.slice(0, room);
    if (files.length > room) toast('작업지시서는 ' + MAX_WORK_ORDERS + '개까지라 앞의 ' + room + '개만 올렸어요');

    state.woBusy = true;
    state.saving++;
    renderSync();
    var added = [];
    var failed = 0;
    try {
      for (var k = 0; k < list.length; k++){
        var file = list[k];
        toast('작업지시서 올리는 중… ' + (k + 1) + '/' + list.length, null, 30000);
        var dataUrl = '';
        if (isPdfFile(file)){
          if (file.size > MAX_WORK_ORDER_BYTES) throw apiError((file.name || 'PDF') + ' · PDF는 4MB까지 올릴 수 있어요');
          dataUrl = await readAsDataUrl(file);
        } else if (isImageFile(file)){
          dataUrl = await compressImage(file, 1600, 0.85);
        } else {
          throw apiError((file.name || '파일') + ' · 사진(JPG·PNG)이나 PDF만 올릴 수 있어요');
        }
        var res = await apiPost({ action: 'upload', kind: 'workorder', name: file.name || '작업지시서', data: dataUrl }, '/api/photo');
        if (res && res.id){
          added.push({
            id: res.id,
            name: res.name || file.name || '작업지시서',
            type: res.type || (isPdfFile(file) ? 'application/pdf' : 'image/jpeg'),
            size: res.size || file.size || 0,
            uploadedAt: res.uploadedAt || nowIso()
          });
        }
      }
    } catch(err){
      failed = list.length - added.length;
      toast(err.message || '작업지시서를 올리지 못했어요', null, 4600);
    }
    state.saving--;
    state.woBusy = false;

    if (added.length){
      var fresh = currentSite();
      var list1 = fresh ? loadTasks(fresh.id).slice() : [];
      var j = findTask(list1, taskId);
      var cur = (j >= 0 && Array.isArray(list1[j].workOrders)) ? list1[j].workOrders.slice() : [];
      cancelMemoSave();
      var body = await mutate({ action: 'save-workorders', siteId: (fresh || site).id, taskId: taskId, workOrders: cur.concat(added).slice(0, MAX_WORK_ORDERS), workOrderMemo: woMemoValue(j >= 0 ? list1[j] : null) }, null);
      if (body){
        refreshWorkOrderView(taskId);
        toast(added.length + '개 작업지시서를 첨부했어요' + (failed ? ' · ' + failed + '개 실패' : ''));
      } else {
        /* 목록 저장이 실패하면 올라간 파일만 남으므로 지운다. */
        for (var d = 0; d < added.length; d++){
          try { await apiDelete('/api/photo?kind=workorder&id=' + encodeURIComponent(added[d].id)); } catch(e){}
        }
      }
      return;
    }
    render();
  }

  async function removeWorkOrder(taskId, fileId){
    var site = currentSite();
    if (!site || !state.canEdit || !fileId) return;
    var tasks = loadTasks(site.id).slice();
    var idx = findTask(tasks, taskId);
    if (idx < 0) return;
    var next = (Array.isArray(tasks[idx].workOrders) ? tasks[idx].workOrders : []).filter(function(w){ return w.id !== fileId; });
    cancelMemoSave();
    var body = await mutate({ action: 'save-workorders', siteId: site.id, taskId: taskId, workOrders: next, workOrderMemo: woMemoValue(tasks[idx]) }, null);
    if (!body) return;
    /* 목록 저장이 늦게 보이는 경우에도 파일은 바로 지운다(서버 정리와 별개로). */
    try { await apiDelete('/api/photo?kind=workorder&id=' + encodeURIComponent(fileId)); } catch(e){}
    refreshWorkOrderView(taskId);
    toast('작업지시서를 삭제했어요');
  }

  async function setWorkOrderPublic(taskId, on){
    var site = currentSite();
    if (!site || !state.canEdit) return;
    var tasks = loadTasks(site.id).slice();
    var idx = findTask(tasks, taskId);
    if (idx < 0) return;
    var wos = Array.isArray(tasks[idx].workOrders) ? tasks[idx].workOrders : [];
    cancelMemoSave();
    var body = await mutate({ action: 'save-workorders', siteId: site.id, taskId: taskId, workOrders: wos, woPublic: !!on, workOrderMemo: woMemoValue(tasks[idx]) }, null);
    if (!body) return;
    refreshWorkOrderView(taskId);
    toast(on ? '고객 화면에 작업지시서를 공개했어요' : '고객 화면에서 작업지시서를 숨겼어요');
  }

  /* --- 작업지시서 메모 (자동 저장) --- */
  var WO_MEMO_MAX = 1500;
  var woMemoTimer = null;
  var woMemoPending = null;
  var woMemoBusy = false;
  var woMemoQueued = null;

  function memoInputEl(taskId){
    if (!taskId) return null;
    return document.querySelector('[data-act="wo-memo"][data-id="' + String(taskId) + '"]');
  }

  /* 화면에 열린 메모 입력칸이 있으면 그 글자를, 없으면 저장된 값을 쓴다. */
  function woMemoValue(t){
    var el = t ? memoInputEl(t.id) : null;
    if (el) return String(el.value || '').slice(0, WO_MEMO_MAX);
    return (t && typeof t.workOrderMemo === 'string') ? t.workOrderMemo : '';
  }

  function cancelMemoSave(){
    if (woMemoTimer){ clearTimeout(woMemoTimer); woMemoTimer = null; }
    woMemoPending = null;
  }

  function memoStateEl(el, text, bad){
    var box = (el && el.closest) ? el.closest('.womemo-field') : null;
    if (!box) return;
    var tip = box.querySelector('.wos-tip');
    if (!tip) return;
    var st = tip.querySelector('.womemo-state');
    if (!st){
      st = document.createElement('span');
      st.className = 'womemo-state';
      tip.appendChild(st);
    }
    st.textContent = text ? ' · ' + text : '';
    st.className = 'womemo-state' + (bad ? ' err' : '');
  }

  function scheduleMemoSave(el){
    if (!el || !state.canEdit) return;
    var taskId = el.getAttribute('data-id');
    if (!taskId) return;
    if (woMemoTimer){ clearTimeout(woMemoTimer); woMemoTimer = null; }
    woMemoPending = { taskId: taskId, el: el };
    memoStateEl(el, '…');
    woMemoTimer = setTimeout(function(){
      var p = woMemoPending;
      woMemoTimer = null;
      woMemoPending = null;
      if (p) saveWorkOrderMemo(p.taskId, p.el.value, p.el);
    }, 700);
  }

  async function saveWorkOrderMemo(taskId, text, el){
    var site = currentSite();
    if (!site || !state.canEdit || !taskId) return;
    if (woMemoBusy){
      woMemoQueued = { taskId: taskId, text: text, el: el };
      return;
    }
    var tasks = loadTasks(site.id);
    var idx = findTask(tasks, taskId);
    if (idx < 0) return;
    var clean = String(text == null ? '' : text).slice(0, WO_MEMO_MAX);
    if ((tasks[idx].workOrderMemo || '') === clean){
      memoStateEl(el, '저장됨');
      return;
    }
    woMemoBusy = true;
    state.saving++;
    renderSync();
    try {
      var body = await apiPost(withToken({
        action: 'save-workorders', siteId: site.id, taskId: taskId,
        workOrders: Array.isArray(tasks[idx].workOrders) ? tasks[idx].workOrders : [],
        workOrderMemo: clean
      }));
      /* 편집 중 포커스와 커서를 지키기 위해 화면은 다시 그리지 않고 상태만 맞춘다. */
      applyServerState(body);
      memoStateEl(el, '저장됨');
    } catch(err){
      memoStateEl(el, '저장 실패', true);
      toast(err && err.message ? err.message : '메모를 저장하지 못했어요', 'err', 3800);
    }
    woMemoBusy = false;
    state.saving--;
    renderSync();
    var q = woMemoQueued;
    woMemoQueued = null;
    if (q) saveWorkOrderMemo(q.taskId, q.text, q.el);
  }

  /* ================= 공정 카드 `⋮` 관리 메뉴 (v38.6) =================
     카드 겉에 줄줄이 붙어 있던 `공정수정 · 시공담당자정보 · 마감사진 · 아래에 공정 추가 · 삭제`
     다섯 군데를 큰 터치 영역의 바텀 액션 시트 하나로 모은다. 창 공통 규칙(손잡이 당기기 ·
     뒤로가기 · X)을 그대로 따른다. */
  var AM_ICON = {
    edit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h4L18.5 9.5a2.1 2.1 0 0 0-3-3L5 17v3Z"/><path d="m13.5 6.5 4 4"/></svg>',
    worker: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M2 18a1 1 0 0 0 1 1h18a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1H3a1 1 0 0 0-1 1z"/><path d="M10 10V5a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v5"/><path d="M4 15v-3a6 6 0 0 1 6-6"/><path d="M14 6a6 6 0 0 1 6 6v3"/></svg>',
    photo: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21"/></svg>',
    plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14M5 12h14"/></svg>',
    copy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M15 6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2"/></svg>',
    up: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5M5.5 11.5 12 5l6.5 6.5"/></svg>',
    down: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14M5.5 12.5 12 19l6.5-6.5"/></svg>',
    trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16"/><path d="M9.5 7V4.8h5V7"/><path d="M6.5 7 7.6 20h8.8L17.5 7"/></svg>',
    cal: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/></svg>'
  };

  function taskMenuContext(){
    var site = currentSite();
    if (!site || !state.taskMenuId) return null;
    var tasks = loadTasks(site.id);
    var idx = findTask(tasks, state.taskMenuId);
    if (idx < 0) return null;
    return { site: site, task: tasks[idx], idx: idx };
  }
  function renderTaskMenu(){
    var info = taskMenuContext();
    var list = document.getElementById('taskMenuList');
    var title = document.getElementById('taskMenuTask');
    if (!list) return;
    if (!info){ list.innerHTML = ''; return; }
    var t = info.task;
    var pcount = Array.isArray(t.photos) ? t.photos.length : 0;
    var total = loadTasks(info.site.id).length;
    if (title) title.textContent = pad2(info.idx + 1) + '  ' + (t.name || '');
    var askDel = state.taskMenuDel === t.id;
    var mtitle = document.getElementById('taskMenuTitle');
    if (mtitle) mtitle.textContent = state.taskMenuMode === 'status' ? '상태 바꾸기' : '공정 관리';
    var tmOv = document.getElementById('taskMenuOverlay');
    if (tmOv) tmOv.classList.toggle('pop-mode', state.taskMenuMode === 'status');
    if (state.taskMenuMode === 'status'){
      list.innerHTML = taskStatusRowsHTML(t);
      return;
    }
    /* v38.13 — 복사 · 위/아래 이동을 같은 시트에 둔다(카드에는 ⋮ 하나만).
       v38.14 — 지연된 공정에는 `오늘부터 다시 잡기`를 함께 둔다(기간은 그대로, 날짜만 오늘로). */
    var rows = [
      { act: 'edit', icon: 'edit', label: '공정수정', sub: '공정명 · 날짜 · 시공/자재 담당 · 메모' },
      { act: 'photos', icon: 'photo', label: '마감사진 관리', sub: pcount ? pcount + '장' : '아직 없음' },
      { act: 'task-insert', icon: 'plus', label: '아래에 공정 추가', sub: '이 공정 바로 뒤에' },
      { act: 'task-menu-del', icon: 'trash', label: askDel ? '정말 삭제할까요?' : '공정 삭제', sub: askDel ? '한 번 더 누르면 지워집니다' : '되돌릴 수 없어요', danger: true }
    ];
    if (taskStatus(t).key === 'late'){
      var reschedDays = Math.max(1, durDays(t.start || todayStr(), t.end || t.start || todayStr()));
      rows.splice(1, 0, { act: 'reschedule-today', icon: 'cal', label: '오늘부터 다시 잡기', sub: '기간 ' + reschedDays + '일 그대로 · 시작일을 오늘로' });
    }
    list.innerHTML = rows.map(function(r){
      return '<button type="button" class="amrow' + (r.danger ? ' danger' : '') + (askDel && r.danger ? ' confirm' : '') + '"'
        + ' data-act="' + r.act + '" data-id="' + esc(t.id) + '"' + (r.disabled ? ' disabled aria-disabled="true"' : '') + '>'
        + '<span class="am-ic" aria-hidden="true">' + (AM_ICON[r.icon] || '') + '</span>'
        + '<span class="am-t"><b>' + esc(r.label) + '</b><em>' + esc(r.sub) + '</em></span>'
        + '<span class="am-arrow" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="m9 6 6 6-6 6"/></svg></span>'
        + '</button>';
    }).join('');
  }
  /* v40.07 — ② 상태 선택 팝업: 지금 상태(점) · 완료(또는 완료 취소) · 오늘부터 다시 잡기 · 날짜 미루기(1일 · 3일 · 1주).
     공정 관리 시트(#taskMenuOverlay)를 그대로 쓴다. 고르면 시트는 닫힌다. */
  /* v40.08 — ① 상태 변경 팝업(대표님 그림): 머리(아이콘 · 상태 변경 · 01. 철거) · 진행 상자(상태 · % · 막대)
     · 고르기(완료 · 오늘부터 다시 진행 · 날짜 미루기 +1일/+3일/+7일) · `적용하기`. 고른 뒤 적용하기를 눌러야 바뀐다. */
  var POP_IC = {
    refresh: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 11a8 8 0 0 0-14.6-4.5L4 8"/><path d="M4 4v4h4"/><path d="M4 13a8 8 0 0 0 14.6 4.5L20 16"/><path d="M20 20v-4h-4"/></svg>',
    plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/></svg>',
    pin: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/></svg>',
    chev: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>',
    down: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>',
    x: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    box: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 8 12 3 3 8v8l9 5 9-5z"/><path d="m3 8 9 5 9-5M12 13v8"/></svg>',
    check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7"/></svg>'
  };
  window.__hhauzPopIc = POP_IC;
  function popHeadHTML(icon, title, sub, closeAct, extra){
    return '<div class="pop-head"><span class="pop-ic">' + icon + '</span>'
      + '<span class="pop-tt"><b>' + esc(title) + '</b>' + (sub ? '<em>' + esc(sub) + '</em>' : '') + '</span>'
      + (extra || '')
      + '<button type="button" class="pop-x" data-act="' + closeAct + '" aria-label="닫기">' + POP_IC.x + '</button></div>';
  }
  function taskStatusRowsHTML(t){
    var p = ptPillInfo(t);
    var id = esc(t.id);
    var site = currentSite();
    var idx = site ? findTask(loadTasks(site.id), t.id) : -1;
    var pctShown = p.bcls === 'done' ? 100 : p.pct;
    var label = p.badge + ((p.bcls === 'doing' || p.bcls === 'late') ? ' ' + p.pct + '%' : '');
    var opt = function(val, text, checked){
      return '<label class="tst-opt"><input type="radio" name="tstSel" value="' + val + '"' + (checked ? ' checked' : '') + '><i aria-hidden="true">' + POP_IC.check + '</i><span>' + text + '</span></label>';
    };
    var html = popHeadHTML(POP_IC.refresh, '상태 변경', (idx >= 0 ? pad2(idx + 1) + '. ' : '') + (t.name || ''), 'task-menu-close')
      + '<div class="tst-prog ' + p.bcls + '"><div class="tst-prog-t"><b>' + esc(label) + '</b><span>' + pctShown + '%</span></div>'
      + '<div class="tst-bar"><span style="width:' + pctShown + '%"></span></div></div>'
      + '<div class="tst-opts" role="radiogroup" aria-label="상태 고르기">'
      + (t.done ? opt('undone', '완료 취소', true) : opt('done', '완료', true));
    if (!t.done){
      html += opt('restart', '오늘부터 다시 진행', false) + opt('shift', '날짜 미루기', false);
    }
    html += '</div>';
    if (!t.done){
      html += '<div class="tst-days" role="group" aria-label="미룰 날짜">'
        + '<button type="button" class="tst-day on" data-act="tst-days" data-days="1">+1일</button>'
        + '<button type="button" class="tst-day" data-act="tst-days" data-days="3">+3일</button>'
        + '<button type="button" class="tst-day" data-act="tst-days" data-days="7">+7일</button></div>';
    }
    html += '<button type="button" class="pop-go" data-act="tst-apply" data-id="' + id + '">적용하기</button>';
    return html;
  }
  function openTaskStatus(taskId){
    openTaskMenu(taskId, 'status');
  }
  function openTaskMenu(taskId, mode){
    if (!state.canEdit || PARTNER_MODE || CLIENT_MODE || !taskId) return;
    var site = currentSite();
    if (!site || findTask(loadTasks(site.id), taskId) < 0) return;
    var ov = document.getElementById('taskMenuOverlay');
    if (!ov) return;
    state.taskMenuId = taskId;
    state.taskMenuDel = null;
    state.taskMenuMode = mode === 'status' ? 'status' : '';
    renderTaskMenu();
    ov.hidden = false;
    document.body.classList.add('modal-open');
  }
  function closeTaskMenu(){
    var ov = document.getElementById('taskMenuOverlay');
    state.taskMenuId = null;
    state.taskMenuDel = null;
    state.taskMenuMode = '';
    if (ov) ov.hidden = true;
    if (isModalClosed()) document.body.classList.remove('modal-open');
  }

  /* ================= 시공담당자정보 패널 (관리자 전용) =================
     공정수정은 공정명·일정만 다루고, 업체명·성함·연락처·작업지시서(파일·메모)는
     공정 행의 `시공담당자정보` 버튼으로 연 이 패널에서 한 번에 관리한다.
     저장은 save-tasks 로 나머지 공정 필드(사진·메모·담당·완료 여부)를 그대로 살려 보낸다. */
  function partnerContext(){
    var site = currentSite();
    if (!site || !state.partnerTask) return null;
    var tasks = loadTasks(site.id);
    var idx = findTask(tasks, state.partnerTask);
    if (idx < 0) return null;
    return { site: site, tasks: tasks, idx: idx, task: tasks[idx] };
  }

  function partnerBodyHTML(t){
    return '<form data-form="partner" data-id="' + esc(t.id) + '" novalidate>'
      + '<label class="field"><span>업체명</span>'
      +   '<input name="workerName" list="workerNameList" value="' + esc(t.workerName || '') + '" placeholder="예: ○○목공" autocomplete="off"></label>'
      + vendorQuickHTML()
      + '<div class="two">'
      +   '<label class="field"><span>성함 <em>선택</em></span>'
      +     '<input name="workerTitle" list="workerTitleList" value="' + esc(t.workerTitle || '') + '" placeholder="예: 김반장" autocomplete="off"></label>'
      +   '<label class="field"><span>연락처 <em>선택</em></span>'
      +     '<input name="workerPhone" list="workerPhoneList" type="tel" inputmode="tel" value="' + esc(t.workerPhone || '') + '" placeholder="010-0000-0000" autocomplete="off"></label>'
      + '</div>'
      + workerPickHTML(currentSite() ? currentSite().id : '', t.name)
      + workerQuickHTML()
      + editorWorkOrdersHTML(t)
      + '<p class="err" hidden></p>'
      + '<div class="sheet-actions">'
      +   '<button type="submit" class="btn primary">저장</button>'
      +   '<button type="button" class="btn ghost" data-act="close-partner">닫기</button>'
      + '</div>'
      + '</form>';
  }

  function renderPartnerBody(){
    var info = partnerContext();
    var body = document.getElementById('partnerBody');
    if (!body) return;
    if (!info){ body.innerHTML = ''; return; }
    body.innerHTML = partnerBodyHTML(info.task);
    /* v38.11 — 같은 패널에 `자주 쓰는 담당` 줄이 두 번 생기지 않게 한 번만 남긴다. */
    var qrows = body.querySelectorAll('.wk-quick-worker');
    for (var qi = 1; qi < qrows.length; qi++) qrows[qi].parentNode.removeChild(qrows[qi]);
    var nameEl = document.getElementById('partnerTaskName');
    if (nameEl) nameEl.textContent = info.task.name || '';
  }

  function openPartner(taskId){
    if (!state.canEdit || PARTNER_MODE || CLIENT_MODE) return;
    var site = currentSite();
    if (!site || !taskId) return;
    if (findTask(loadTasks(site.id), taskId) < 0) return;
    var ov = document.getElementById('partnerOverlay');
    if (!ov) return;

    /* 한 번에 하나만 열린다 — 공정 편집기를 열고 있었다면 닫는다. */
    var memoPending = woMemoPending;
    if (memoPending && memoPending.el && document.body.contains(memoPending.el)){
      saveWorkOrderMemo(memoPending.taskId, memoPending.el.value, memoPending.el);
    }
    cancelMemoSave();
    state.editingTask = null;
    state.confirmDeleteTask = null;
    state.photoTask = null;
    var photoOv = document.getElementById('photoOverlay');
    if (photoOv) photoOv.hidden = true;
    state.partnerTask = taskId;
    renderPartnerBody();
    ov.hidden = false;
    document.body.classList.add('modal-open');
    var first = ov.querySelector('input[name="workerName"]');
    if (first) setTimeout(function(){ try { first.focus(); } catch(e){} }, 60);
    renderView();
  }

  function closePartner(){
    var ov = document.getElementById('partnerOverlay');
    /* 아직 저장 안 된 작업지시서 메모는 닫을 때 바로 저장한다. */
    if (woMemoPending && woMemoPending.el && document.body.contains(woMemoPending.el)){
      saveWorkOrderMemo(woMemoPending.taskId, woMemoPending.el.value, woMemoPending.el);
    }
    cancelMemoSave();
    state.partnerTask = null;
    if (ov) ov.hidden = true;
    if (isModalClosed()) document.body.classList.remove('modal-open');
    if (!flushPendingRefresh()) renderView();   /* 보류분을 반영했으면 다시 그리지 않는다 */
  }

  /* render() 가 불릴 때 패널이 사라진 공정을 가리키고 있으면 닫는다.
     열려 있는 동안에는 입력 중인 글자를 지키기 위해 본문을 다시 그리지 않는다. */
  function syncPartnerPanel(){
    var ov = document.getElementById('partnerOverlay');
    if (!ov || ov.hidden) return;
    if (!partnerContext()){
      state.partnerTask = null;
      ov.hidden = true;
      if (isModalClosed()) document.body.classList.remove('modal-open');
    }
  }

  /* ================= 마감사진 패널 (관리자 전용) =================
     공정수정은 공정명·일정만 다루고, 마감사진 첨부·삭제는 공정 행의 `마감사진` 버튼으로 연
     이 패널에서 한다. 저장은 save-tasks 로 나머지 필드(일정·메모·시공담당자·작업지시서)를 살려 보낸다. */
  function photoPanelContext(){
    var site = currentSite();
    if (!site || !state.photoTask) return null;
    var tasks = loadTasks(site.id);
    var idx = findTask(tasks, state.photoTask);
    if (idx < 0) return null;
    return { site: site, tasks: tasks, idx: idx, task: tasks[idx] };
  }

  function photoPanelHTML(t){
    var photos = Array.isArray(t.photos) ? t.photos : [];
    var cells = photos.map(function(pid, i){
      return '<span class="photo">'
        + '<img src="' + photoUrl(pid) + '" alt="마감사진 ' + (i + 1) + '" loading="lazy" decoding="async">'
        + '<button type="button" class="photo-del" data-act="photo-remove" data-id="' + esc(t.id) + '" data-photo="' + esc(pid) + '" aria-label="마감사진 ' + (i + 1) + ' 삭제">×</button>'
        + '</span>';
    }).join('');
    if (photos.length < 20){
      cells += '<button type="button" class="photo add" data-act="photo-add" data-id="' + esc(t.id) + '">+ 마감사진<br>첨부</button>';
    }
    /* v38.12 — 실패·저장 대기를 숨기지 않고 이 자리에서 다시 시도할 수 있게 둔다. */
    var notes = '';
    var pending = pendingFor((currentSite() || {}).id, t.id);
    if (pending){
      notes += '<div class="photo-note"><b>사진 ' + pending.photoIds.length + '장 저장 대기</b>'
        + '<span>올라갔지만 공정에 붙이지 못했어요. 연결되면 자동으로 붙고, 지금 눌러도 돼요.</span>'
        + '<button type="button" class="btn sm" data-act="photo-link-retry" data-id="' + esc(t.id) + '">다시 붙이기</button></div>';
    }
    var retry = (state.photoRetry && state.photoRetry.taskId === t.id) ? state.photoRetry : null;
    if (retry && retry.files && retry.files.length){
      notes += '<div class="photo-note err"><b>사진 ' + retry.files.length + '장이 올라가지 않았어요</b>'
        + '<span>기기에 고른 사진이 그대로 남아 있어요. 다시 시도하면 이어서 올립니다.</span>'
        + '<button type="button" class="btn sm" data-act="photo-upload-retry" data-id="' + esc(t.id) + '">다시 시도</button></div>';
    }
    return '<div class="photos-label">마감사진 <em>' + photos.length + '/20</em></div>'
      + '<div class="photos">' + cells + '</div>'
      + notes
      + (photos.length ? '' : '<p class="wos-empty">아직 첨부된 마감사진이 없어요. 공정이 끝난 곳의 사진을 올려 두면 고객·시공자가 바로 확인할 수 있어요.</p>')
      + '<div class="sheet-actions">'
      +   '<button type="button" class="btn ghost" data-act="close-photos">닫기</button>'
      + '</div>';
  }

  function renderPhotoBody(){
    var info = photoPanelContext();
    var body = document.getElementById('photoBody');
    if (!body) return;
    if (!info){ body.innerHTML = ''; return; }
    body.innerHTML = photoPanelHTML(info.task);
    var nameEl = document.getElementById('photoTaskName');
    if (nameEl) nameEl.textContent = info.task.name || '';
  }

  function openPhotos(taskId){
    if (!state.canEdit || PARTNER_MODE || CLIENT_MODE) return;
    var site = currentSite();
    if (!site || !taskId) return;
    if (findTask(loadTasks(site.id), taskId) < 0) return;
    var ov = document.getElementById('photoOverlay');
    if (!ov) return;
    /* 한 번에 하나만 열린다 — 공정수정 편집기와 시공담당자정보 패널은 닫는다. */
    state.editingTask = null;
    state.confirmDeleteTask = null;
    state.partnerTask = null;
    var pov = document.getElementById('partnerOverlay');
    if (pov) pov.hidden = true;
    state.photoTask = taskId;
    renderPhotoBody();
    ov.hidden = false;
    document.body.classList.add('modal-open');
    renderView();
  }

  function closePhotos(){
    var ov = document.getElementById('photoOverlay');
    state.photoTask = null;
    if (ov) ov.hidden = true;
    if (isModalClosed()) document.body.classList.remove('modal-open');
    if (!flushPendingRefresh()) renderView();   /* 보류분을 반영했으면 다시 그리지 않는다 */
  }

  /* render() 가 불릴 때 패널이 사라진 공정을 가리키고 있으면 닫는다. */
  function syncPhotoPanel(){
    var ov = document.getElementById('photoOverlay');
    if (!ov || ov.hidden) return;
    if (!photoPanelContext()){
      state.photoTask = null;
      ov.hidden = true;
      if (isModalClosed()) document.body.classList.remove('modal-open');
    }
  }

  async function savePartnerForm(form){    var site = currentSite();
    if (!site || !state.canEdit) return;
    var taskId = form.getAttribute('data-id');
    var tasks = loadTasks(site.id).slice();
    var idx = findTask(tasks, taskId);
    if (idx < 0) return;
    var cur = tasks[idx];
    var memoEl = form.querySelector('[data-act="wo-memo"]');
    var workerName = form.elements.workerName ? form.elements.workerName.value.trim().slice(0, 40) : String(cur.workerName || '');
    var workerTitle = form.elements.workerTitle ? form.elements.workerTitle.value.trim().slice(0, 20) : String(cur.workerTitle || '');
    var workerPhone = form.elements.workerPhone ? form.elements.workerPhone.value.replace(/[^0-9+\-() ]/g, '').trim().slice(0, 30) : String(cur.workerPhone || '');
    var woMemo = memoEl ? String(memoEl.value || '').slice(0, 1500) : String(cur.workOrderMemo || '');

    cancelMemoSave();
    var next = tasks.slice();
    next[idx] = Object.assign({}, cur, {
      workerName: workerName, workerTitle: workerTitle, workerPhone: workerPhone,
      workOrderMemo: woMemo
    });

    var body = await mutate({ action: 'save-tasks', siteId: site.id, tasks: next }, null);
    if (!body) return;
    /* 저장한 업체명은 '자주 쓰는 업체'에 자동으로 쌓인다. */
    if (workerName) rememberVendor(workerName);
    closePartner();
    toast('시공담당자정보를 저장했어요');
  }

  async function openFileDoc(kind, id, meta){
    var headers = state.token ? { 'Authorization': 'Bearer ' + state.token } : {};
    try {
      toast(((meta && meta.name) || '파일') + ' 불러오는 중…', null, 8000);
      var res = await fetch('/api/photo?kind=' + encodeURIComponent(kind) + '&id=' + encodeURIComponent(id), { headers: headers, cache: 'no-store' });
      if (!res.ok) throw apiError(res.status === 401 ? '로그인이 만료됐어요. 다시 로그인해 주세요.' : '파일을 열지 못했어요');
      showDocModal(Object.assign({ name: '파일' }, meta || {}), await res.blob());
    } catch(err){
      toast(err.message || '파일을 열지 못했어요');
    }
  }

  /* ================= lightbox · 이미지별 태그 ================= */
  function openLightbox(taskId, index){
    var site = currentSite();
    if (!site) return;
    var list = loadTasks(site.id);
    var idx = findTask(list, taskId);
    if (idx < 0) return;
    var photos = (Array.isArray(list[idx].photos) ? list[idx].photos : []).slice();
    if (!photos.length) return;
    var at = Number(index) || 0;
    state.lightbox = { siteId: site.id, taskId: taskId, kind: 'photo', ids: photos, index: Math.max(0, Math.min(at, photos.length - 1)) };
    showLightbox();
  }

  function openWorkOrderViewer(taskId, fileId){
    var site = currentSite();
    if (!site) return;
    var list = loadTasks(site.id);
    var idx = findTask(list, taskId);
    if (idx < 0) return;
    var wos = Array.isArray(list[idx].workOrders) ? list[idx].workOrders : [];
    var wo = null;
    for (var i = 0; i < wos.length; i++) if (wos[i].id === fileId) wo = wos[i];
    if (!wo) return;
    if (wo.type === 'application/pdf'){ openFileDoc('workorder', wo.id, wo); return; }
    var ids = [];
    for (var k = 0; k < wos.length; k++) if (wos[k].type !== 'application/pdf') ids.push(wos[k].id);
    if (!ids.length) ids = [wo.id];
    var at = ids.indexOf(fileId);
    state.lightbox = { siteId: site.id, taskId: taskId, kind: 'workorder', ids: ids, index: at < 0 ? 0 : at };
    showLightbox();
  }

  function lbContext(){
    var lb = state.lightbox;
    if (!lb) return null;
    var site = siteById(lb.siteId) || currentSite();
    var tasks = site ? loadTasks(site.id) : [];
    var idx = findTask(tasks, lb.taskId);
    var task = idx >= 0 ? tasks[idx] : null;
    var fileId = lb.ids[lb.index] || '';
    var wo = null;
    if (task && lb.kind === 'workorder'){
      var wos = Array.isArray(task.workOrders) ? task.workOrders : [];
      for (var i = 0; i < wos.length; i++) if (wos[i].id === fileId) wo = wos[i];
    }
    return { lb: lb, task: task, fileId: fileId, wo: wo };
  }

  function showLightbox(){
    var ctx = lbContext();
    if (!ctx) return;
    var lb = ctx.lb;
    var el = document.getElementById('lightbox');
    var img = document.getElementById('lbImg');
    if (!el || !img) return;
    var count = document.getElementById('lbCount');
    var prev = document.getElementById('lbPrev');
    var next = document.getElementById('lbNext');
    img.src = fileUrl(lb.kind, ctx.fileId);
    img.alt = lb.kind === 'workorder'
      ? (((ctx.wo && ctx.wo.name) || '작업지시서') + ' 미리보기')
      : (((ctx.task && ctx.task.name) || '현장') + ' 마감사진');
    if (count) count.textContent = (lb.index + 1) + ' / ' + lb.ids.length;
    if (prev) prev.hidden = lb.ids.length < 2;
    if (next) next.hidden = lb.ids.length < 2;
    var kindEl = document.getElementById('lbKind');
    if (kindEl) kindEl.textContent = lb.kind === 'workorder' ? '작업지시서' : '마감사진';
    var titleEl = document.getElementById('lbTitle');
    if (titleEl){
      titleEl.textContent = lb.kind === 'workorder'
        ? ((ctx.wo && ctx.wo.name) || '작업지시서')
        : ((ctx.task && ctx.task.name) || '');
    }
    renderLbTags();
    var cta = document.getElementById('lbDrawCta');
    if (cta) cta.hidden = !(!state.draw && canAnnotate() && lightboxDrawable());
    el.hidden = false;
    document.body.classList.add('modal-open');
    img.onload = function(){ layoutLightboxAnnot(); };
    if (img.complete && img.naturalWidth) setTimeout(layoutLightboxAnnot, 0);
    layoutLightboxAnnot();
  }

  function fmtTagTime(iso){
    var d = new Date(iso || '');
    if (isNaN(d.getTime())) return '';
    var now = new Date();
    var sameDay = d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
    if (sameDay) return pad2(d.getHours()) + ':' + pad2(d.getMinutes());
    return pad2(d.getMonth() + 1) + '.' + pad2(d.getDate());
  }

  function renderLbTags(){
    var ctx = lbContext();
    if (!ctx) return;
    var list = ctx.task ? tagsOf(ctx.task, ctx.fileId) : [];

    var box = document.getElementById('lbTags');
    if (box){
      if (!list.length){
        box.innerHTML = '<span class="lb-empty">' + (PARTNER_MODE
          ? '아직 남긴 메모가 없어요.'
          : (state.canEdit
            ? '아직 태그가 없어요.'
            : '아직 남긴 태그가 없어요. 확인한 느낌을 아래 버튼으로 남겨 주세요.')) + '</span>';
      } else {
        box.innerHTML = list.map(function(tg){
          var at = fmtTagTime(tg.at);
          var statusKey = tagStatusLabel(tg.status) === '접수' && tg.status !== 'received' ? 'received' : (tg.status || 'received');
          var status = state.canEdit && !PARTNER_MODE
            ? '<select class="lb-status" data-act="tag-status" data-tag="' + esc(tg.id) + '" aria-label="처리 상태">'
                + TAG_STATUS.map(function(s){
                    return '<option value="' + s.key + '"' + (s.key === statusKey ? ' selected' : '') + '>' + s.label + '</option>';
                  }).join('')
                + '</select>'
            : '<span class="lb-state st-' + esc(statusKey) + '">' + esc(tagStatusLabel(statusKey)) + '</span>';
          return '<span class="lb-tag"><i>' + esc(tg.text) + '</i><em>'
            + esc(tg.by || '고객') + (at ? ' · ' + esc(at) : '') + '</em>'
            + status
            + (state.canEdit
                ? '<button type="button" class="x" data-act="tag-del" data-tag="' + esc(tg.id) + '" aria-label="태그 삭제">×</button>'
                : '')
            + '</span>';
        }).join('');
      }
    }

    var full = list.length >= MAX_TAGS;
    var presets = document.getElementById('lbPresets');
    if (presets){
      presets.innerHTML = (PARTNER_MODE || full) ? '' : TAG_PRESETS.filter(function(p){
        return !list.some(function(tg){ return tg.text === p; });
      }).map(function(p){
        return '<button type="button" data-act="tag-preset" data-text="' + esc(p) + '">+ ' + esc(p) + '</button>';
      }).join('');
    }
    var form = document.getElementById('lbTagForm');
    if (form) form.hidden = PARTNER_MODE || full;
  }

  function stepLightbox(dir){
    var lb = state.lightbox;
    if (!lb || lb.ids.length < 2) return;
    lb.index = (lb.index + dir + lb.ids.length) % lb.ids.length;
    showLightbox();
  }

  function closeLightbox(){
    var el = document.getElementById('lightbox');
    if (!el || el.hidden) return;
    if (state.draw) closeDraw();
    el.hidden = true;
    state.lightbox = null;
    var annot = document.getElementById('lbAnnot');
    if (annot){ annot.style.display = 'none'; annot.width = 1; annot.height = 1; }
    var img = document.getElementById('lbImg');
    if (img){ img.onload = null; img.removeAttribute('src'); }
    var input = document.getElementById('lbTagText');
    if (input) input.value = '';
    if (isModalClosed()) document.body.classList.remove('modal-open');
  }

  /* ================= lightbox · 표시(그림·글자) =================
     원본 사진 파일은 건드리지 않는다. 그림은 정규화(0~1) 좌표의 벡터 획으로,
     글자는 같은 좌표계의 텍스트로 task.annotations[파일 id] 에 쌓인다.
     - 고객: 자기 현장 사진에 획·글자를 남길 수 있다(현장 열람 토큰).
     - 관리자: 남길 수도 있고, 고객이 남긴 표시를 하나씩/한 번에 지울 수도 있다.
     - 지우개는 픽셀이 아니라 획·글자 단위로 지운다(원본 훼손 없음). */
  var ANN_COLORS = ['#FF3B30', '#FF9500', '#FFD60A', '#34C759', '#3D3934', '#252422', '#FFFFFF', '#111111'];
  var DRAW_WIDTHS = { thin: 0.004, normal: 0.009, thick: 0.018 };
  /* 사진 위 글자는 현장 메모·치수에 어울리는 크기로 — 펜 굵기와 별도 스케일. */
  var TEXT_SIZES = { thin: 0.032, normal: 0.045, thick: 0.062 };
  /* 인테리어 스튜디오 마킹 느낌 — Pretendard(있으면) → 기기 산세리프 순으로 폴백. */
  var ANN_FONT = '"Pretendard Variable","Pretendard","Apple SD Gothic Neo","Malgun Gothic","Noto Sans KR",system-ui,-apple-system,sans-serif';
  var ANN_WEIGHT = 600;
  var ANN_TRACK = -0.02;
  var ANN_MAX_ITEMS = 60;
  var ANN_MAX_POINTS = 400;

  function drawEl(id){ return document.getElementById(id); }

  function annotationsOf(task, fileId){
    var map = (task && task.annotations) || {};
    var list = map[fileId];
    return Array.isArray(list) ? list : [];
  }

  /* 그림·글자를 남길 수 있는 사람: 관리자이거나, 이 현장의 열람 토큰을 가진 고객. */
  function canAnnotate(){
    if (PARTNER_MODE) return false;
    if (state.canEdit) return true;
    var site = currentSite();
    if (!site) return false;
    return !!readSiteTokens()[site.id];
  }

  function annRound(v, digits){
    var p = Math.pow(10, digits);
    return Math.round(v * p) / p;
  }

  function annNewId(){
    return 'ann-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7);
  }

  function openDraw(mode){
    var ctx = lbContext();
    if (!ctx){ return; }
    if (!canAnnotate()){ toast('표시를 남기려면 그 현장의 공유 링크로 열어 주세요'); return; }
    if (ctx.lb.kind === 'workorder' && ctx.wo && ctx.wo.type === 'application/pdf'){
      toast('PDF 작업지시서에는 표시를 남길 수 없어요');
      return;
    }
    var img = drawEl('ldImg');
    if (!img) return;
    var d = {
      siteId: ctx.lb.siteId, taskId: ctx.lb.taskId, kind: ctx.lb.kind, fileId: ctx.fileId,
      base: annotationsOf(ctx.task, ctx.fileId).slice(),
      items: [], color: ANN_COLORS[0], width: 'normal',
      mode: mode === 'text' ? 'text' : 'pen', busy: false, pointer: null, editing: null, vvBound: false
    };
    state.draw = d;
    document.body.classList.add('drawing');
    var kindEl = drawEl('ldKind');
    if (kindEl) kindEl.textContent = d.kind === 'workorder' ? '작업지시서' : '마감사진';
    var titleEl = drawEl('ldTitle');
    if (titleEl){
      titleEl.textContent = d.kind === 'workorder'
        ? ((ctx.wo && ctx.wo.name) || '작업지시서')
        : ((ctx.task && ctx.task.name) || '');
    }
    syncDrawUI();
    img.onload = function(){ layoutDraw(); };
    img.onerror = function(){ toast('이미지를 불러오지 못했어요', 'err', 3600); };
    img.src = fileUrl(d.kind, d.fileId);
    if (img.complete && img.naturalWidth) setTimeout(layoutDraw, 0);
  }

  function closeDraw(){
    cancelText();
    var el = drawEl('lbDraw');
    if (el) el.hidden = true;
    document.body.classList.remove('drawing');
    state.draw = null;
    var img = drawEl('ldImg');
    if (img){ img.onload = null; img.onerror = null; img.removeAttribute('src'); }
    var cv = drawEl('ldInk');
    if (cv){ cv.width = 1; cv.height = 1; }
    syncDrawUI();
  }

  function inkCanvas(){ return drawEl('ldInk'); }

  function layoutDraw(){
    var d = state.draw;
    var img = drawEl('ldImg'), box = drawEl('ldBox'), stage = drawEl('ldStage'), cv = inkCanvas();
    if (!d || !img || !box || !stage || !cv) return;
    var nw = img.naturalWidth || 0, nh = img.naturalHeight || 0;
    if (!nw || !nh) return;
    var availW = stage.clientWidth - 16;
    var availH = stage.clientHeight - 16;
    if (availW <= 0 || availH <= 0){
      /* 아직 레이아웃 전 — 다음 프레임에 한 번 더 */
      setTimeout(function(){ if (state.draw === d) layoutDraw(); }, 30);
      return;
    }
    var s = Math.min(availW / nw, availH / nh, 1);
    var w = Math.max(1, Math.round(nw * s));
    var h = Math.max(1, Math.round(nh * s));
    box.style.width = w + 'px';
    box.style.height = h + 'px';
    var dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    var bw = Math.max(1, Math.round(w * dpr));
    var bh = Math.max(1, Math.round(h * dpr));
    if (cv.width !== bw || cv.height !== bh){ cv.width = bw; cv.height = bh; }
    redrawInk();
  }

  /* ---------- 그리기(벡터) ---------- */

  function annLineWidth(a, W){ return Math.max(1, (a.w || DRAW_WIDTHS.normal) * W); }

  function paintAnnStroke(g, W, H, a){
    var pts = a.pts || [];
    var n = Math.floor(pts.length / 2);
    if (!n) return;
    g.save();
    g.globalCompositeOperation = 'source-over';
    g.strokeStyle = a.color || '#FF3B30';
    g.fillStyle = a.color || '#FF3B30';
    g.lineWidth = annLineWidth(a, W);
    g.lineCap = 'round';
    g.lineJoin = 'round';
    if (n === 1){
      g.beginPath();
      g.arc(pts[0] * W, pts[1] * H, Math.max(0.6, g.lineWidth / 2), 0, Math.PI * 2);
      g.fill();
    } else {
      g.beginPath();
      g.moveTo(pts[0] * W, pts[1] * H);
      if (n === 2){
        g.lineTo(pts[2] * W, pts[3] * H);
      } else {
        var mx = (pts[0] + pts[2]) / 2, my = (pts[1] + pts[3]) / 2;
        g.lineTo(mx * W, my * H);
        for (var i = 1; i < n - 1; i++){
          var cx = pts[i * 2], cy = pts[i * 2 + 1];
          var ex = (pts[i * 2] + pts[i * 2 + 2]) / 2, ey = (pts[i * 2 + 1] + pts[i * 2 + 3]) / 2;
          g.quadraticCurveTo(cx * W, cy * H, ex * W, ey * H);
        }
        g.lineTo(pts[(n - 1) * 2] * W, pts[(n - 1) * 2 + 1] * H);
      }
      g.stroke();
    }
    g.restore();
  }

  /* 손가락이 움직이는 동안 새로 그린 부분만 칠한다(긴 획도 빠르게). 손을 떼면 전체를 다시 그려 마무리. */
  function paintAnnIncrement(g, W, H, a){
    var pts = a.pts || [];
    var n = Math.floor(pts.length / 2);
    if (!n) return;
    g.save();
    g.globalCompositeOperation = 'source-over';
    g.strokeStyle = a.color || '#FF3B30';
    g.fillStyle = a.color || '#FF3B30';
    g.lineWidth = annLineWidth(a, W);
    g.lineCap = 'round';
    g.lineJoin = 'round';
    if (n === 1){
      g.beginPath();
      g.arc(pts[0] * W, pts[1] * H, Math.max(0.6, g.lineWidth / 2), 0, Math.PI * 2);
      g.fill();
    } else if (n === 2){
      var m1x = (pts[0] + pts[2]) / 2, m1y = (pts[1] + pts[3]) / 2;
      g.beginPath();
      g.moveTo(pts[0] * W, pts[1] * H);
      g.lineTo(m1x * W, m1y * H);
      g.stroke();
    } else {
      var ax = (pts[(n - 3) * 2] + pts[(n - 2) * 2]) / 2, ay = (pts[(n - 3) * 2 + 1] + pts[(n - 2) * 2 + 1]) / 2;
      var bx = (pts[(n - 2) * 2] + pts[(n - 1) * 2]) / 2, by = (pts[(n - 2) * 2 + 1] + pts[(n - 1) * 2 + 1]) / 2;
      g.beginPath();
      g.moveTo(ax * W, ay * H);
      g.quadraticCurveTo(pts[(n - 2) * 2] * W, pts[(n - 2) * 2 + 1] * H, bx * W, by * H);
      g.stroke();
    }
    g.restore();
  }

  function annFontPx(a, W){ return Math.max(7, (a.fs || TEXT_SIZES.normal) * W); }

  function annFontSpec(fs){ return ANN_WEIGHT + ' ' + fs + 'px ' + ANN_FONT; }

  /* 캔버스 자간 — 지원되는 브라우저에서만 조용히 적용(미지원이면 기본 자간). */
  function annTrack(g, fs){
    try { if ('letterSpacing' in g) g.letterSpacing = (fs * ANN_TRACK).toFixed(2) + 'px'; } catch(err){}
  }

  function wrapAnnText(g, text, maxW){
    var lines = [];
    var paras = String(text || '').split(/\n/).slice(0, 4);
    for (var p = 0; p < paras.length && lines.length < 6; p++){
      var words = paras[p].split(/\s+/);
      var cur = '';
      for (var i = 0; i < words.length && lines.length < 6; i++){
        var word = words[i];
        if (!word) continue;
        var test = cur ? cur + ' ' + word : word;
        if (g.measureText(test).width <= maxW){
          cur = test;
        } else if (!cur && g.measureText(word).width > maxW){
          var chunk = '';
          for (var c = 0; c < word.length; c++){
            if (chunk && g.measureText(chunk + word[c]).width > maxW){ lines.push(chunk); chunk = word[c]; }
            else chunk += word[c];
          }
          cur = chunk;
        } else {
          lines.push(cur);
          cur = word;
        }
      }
      if (cur) lines.push(cur);
    }
    return lines.slice(0, 6);
  }

  function annTextBox(g, W, H, a){
    var fs = annFontPx(a, W);
    g.save();
    g.font = annFontSpec(fs);
    annTrack(g, fs);
    g.textBaseline = 'top';
    g.textAlign = 'left';
    var lines = wrapAnnText(g, a.text, W * 0.92);
    var lh = fs * 1.24;
    var bw = 0;
    for (var i = 0; i < lines.length; i++) bw = Math.max(bw, g.measureText(lines[i]).width);
    g.restore();
    var x = Math.max(W * 0.015, Math.min((a.x || 0) * W, W - bw - W * 0.015));
    var y = Math.max(H * 0.01, Math.min((a.y || 0) * H, H - lines.length * lh - H * 0.01));
    return { fs: fs, lines: lines, lh: lh, w: bw, x: x, y: y };
  }

  function isLightColor(hex){
    var m = /^#([0-9a-f]{6})$/i.exec(String(hex || ''));
    if (!m) return false;
    var n = parseInt(m[1], 16);
    var r = (n >> 16) & 255, g2 = (n >> 8) & 255, b = n & 255;
    return (0.299 * r + 0.587 * g2 + 0.114 * b) > 150;
  }

  /* 글자 — 두꺼운 검정 테두리 대신 부드러운 다층 그림자와 0.8px 안쪽 윤곽만.
     흰·노랑 글자는 검은 그림자, 검정 글자는 흰 그림자로 어떤 사진 위에서도 읽힌다. */
  function annTextShadow(color){
    var c = String(color || '').toUpperCase();
    if (c === '#111111' || c === '#000000') return '255,255,255';
    return '0,0,0';
  }

  function paintAnnText(g, W, H, a){
    var box = annTextBox(g, W, H, a);
    if (!box.lines.length) return;
    var light = isLightColor(a.color);
    var halo = annTextShadow(a.color);
    var i, ly;
    g.save();
    g.font = annFontSpec(box.fs);
    annTrack(g, box.fs);
    g.textBaseline = 'top';
    g.textAlign = 'left';
    g.lineJoin = 'round';
    g.fillStyle = a.color || '#FF3B30';
    /* 1) 넓고 옅은 그림자 */
    g.shadowColor = 'rgba(' + halo + ',.32)';
    g.shadowBlur = box.fs * 0.5;
    g.shadowOffsetY = box.fs * 0.05;
    for (i = 0; i < box.lines.length; i++) g.fillText(box.lines[i], box.x, box.y + i * box.lh);
    /* 2) 가깝고 진한 그림자 */
    g.shadowColor = 'rgba(' + halo + ',.45)';
    g.shadowBlur = box.fs * 0.16;
    g.shadowOffsetY = box.fs * 0.02;
    for (i = 0; i < box.lines.length; i++) g.fillText(box.lines[i], box.x, box.y + i * box.lh);
    /* 3) 선명한 글자 본체 */
    g.shadowColor = 'transparent';
    g.shadowBlur = 0;
    g.shadowOffsetY = 0;
    for (i = 0; i < box.lines.length; i++) g.fillText(box.lines[i], box.x, box.y + i * box.lh);
    /* 4) 0.8px 남짓의 절제된 윤곽 — 밝은 글자에만 */
    if (light){
      g.lineWidth = Math.max(0.8, box.fs * 0.013);
      g.strokeStyle = 'rgba(0,0,0,.20)';
      for (i = 0; i < box.lines.length; i++){
        ly = box.y + i * box.lh;
        g.strokeText(box.lines[i], box.x, ly);
      }
    }
    g.restore();
  }

  function paintAnn(g, W, H, a){
    if (!a) return;
    if (a.type === 'text') paintAnnText(g, W, H, a);
    else paintAnnStroke(g, W, H, a);
  }

  function paintAnnList(g, W, H, list){
    for (var i = 0; i < list.length; i++) paintAnn(g, W, H, list[i]);
  }

  function redrawInk(){
    var d = state.draw, cv = inkCanvas();
    if (!d || !cv) return;
    var g = cv.getContext('2d');
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, cv.width, cv.height);
    var dr = (d.drag && d.drag.ann) ? d.drag : null;
    /* 끌고 있는 글자: 판·가이드선 → 글자 → 테두리 순서로 그려 "들린 채 옮기는 중"으로 보이게. */
    if (dr) paintDragLift(g, cv.width, cv.height, dr);
    paintAnnList(g, cv.width, cv.height, d.base);
    paintAnnList(g, cv.width, cv.height, d.items);
    if (dr) paintDragFrame(g, cv.width, cv.height, dr);
  }

  /* ---------- 입력 ---------- */

  function pointerId(e){ return (e && e.pointerId != null) ? e.pointerId : 1; }

  function drawPoint(e, cv){
    var r = cv.getBoundingClientRect();
    if (!r.width || !r.height) return null;
    return {
      x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)),
      y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))
    };
  }

  function distToSeg(px, py, ax, ay, bx, by){
    var dx = bx - ax, dy = by - ay;
    var len = dx * dx + dy * dy;
    var t = len ? ((px - ax) * dx + (py - ay) * dy) / len : 0;
    t = Math.max(0, Math.min(1, t));
    var qx = ax + t * dx, qy = ay + t * dy;
    return Math.sqrt((px - qx) * (px - qx) + (py - qy) * (py - qy));
  }
