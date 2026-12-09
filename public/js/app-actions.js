/* 오하우 현장공정표 — 변경(mutations) · 정렬 · 현장 창 · 로그인 · 내보내기
   (public/index.html 한 파일에서 분리 · 원래 실행 순서 그대로)
   index.html > app-core > app-render > app-photos > app-settle > app-actions > app-events 순서로 실행된다. */
'use strict';

  function mailScheduleBody(site, tasks, st){
    var L = [];
    L.push('[현장 공정표]');
    L.push('현장: ' + (site.name || ''));
    L.push('평형: ' + [site.pyeong, site.unit || site.viewPin].filter(Boolean).join(' · '));
    L.push('기간: ' + periodText(site));
    L.push('진행: ' + st.pct + '% (완료 ' + st.done + '/' + st.total + (st.late ? ' · 지연 ' + st.late : '') + ')');
    L.push('');
    if (!tasks.length) L.push('등록된 공정이 없습니다.');
    for (var i = 0; i < tasks.length; i++){
      var t = tasks[i], stt = taskStatus(t);
      L.push((i + 1) + '. ' + t.name + '  ' + (t.start || t.end ? fmtShort(t.start) + ' – ' + fmtShort(t.end) : '기간 미정') + '  [' + stt.label + ']');
      var memo = String(t.memo || '').trim();
      if (memo) L.push('   · ' + memo);
      var who = [t.workerName, t.workerPhone].filter(Boolean).join(' ');
      if (who) L.push('   · 담당: ' + who);
    }
    L.push('');
    L.push('— ' + BRAND.name + ' ' + (todayStr().replace(/-/g, '.')) + ' 기준');
    return L.join('\n');
  }
  function mailMoneyBody(site){
    var L = [];
    var rows = payRows(sitePayments(site));
    var chgs = changesOf(site);
    var f = financeOf(site);
    L.push('[추가견적 · 입금 내역]');
    L.push('현장: ' + (site.name || ''));
    L.push('기간: ' + periodText(site));
    L.push('계약(기본 매출): ' + moneyText(f.baseRevenue) + '원');
    L.push('');
    L.push('[입금 일정]');
    if (!rows.length) L.push('- 등록된 입금 일정이 없습니다.');
    var payTotal = 0, paidTotal = 0;
    for (var i = 0; i < rows.length; i++){
      var it = rows[i].item || {};
      var amt = Number(it.amount) || 0;
      payTotal += amt;
      if (it.paid) paidTotal += amt;
      L.push('- ' + rows[i].label + ': ' + moneyText(amt) + '원' + (it.date ? ' · ' + it.date : '') + (it.paid ? ' · 입금 완료' : ' · 입금 예정'));
      if (it.memo) L.push('   · ' + it.memo);
    }
    L.push('  합계 ' + moneyText(payTotal) + '원 · 입금 완료 ' + moneyText(paidTotal) + '원 · 미수 ' + moneyText(payTotal - paidTotal) + '원');
    L.push('');
    L.push('[추가견적]');
    if (!chgs.length) L.push('- 등록된 추가견적이 없습니다.');
    var appr = 0, pend = 0;
    for (var j = 0; j < chgs.length; j++){
      var c = chgs[j];
      var amt2 = Number(c.amount) || 0;
      if (c.approved) appr += amt2; else pend += amt2;
      L.push('- ' + (c.title || c.name || '추가공사') + ': ' + moneyText(amt2) + '원 · ' + (c.approved ? '합의 완료' : '합의 대기'));
      if (c.detail) L.push('   · ' + String(c.detail).replace(/\n/g, ' '));
    }
    L.push('  합의 완료 ' + moneyText(appr) + '원 · 대기 ' + moneyText(pend) + '원');
    L.push('');
    L.push('총 매출(계약 + 합의된 추가) = ' + moneyText(f.revenue) + '원');
    L.push('— ' + BRAND.name + ' ' + (todayStr().replace(/-/g, '.')) + ' 기준');
    return L.join('\n');
  }
  function mailFinanceBody(site){
    var f = financeOf(site);
    var L = [];
    L.push('[지출 · 손익 정산서]');
    L.push('현장: ' + (site.name || ''));
    L.push('기간: ' + periodText(site));
    L.push('매출: ' + moneyText(f.revenue) + '원 (기본 ' + moneyText(f.baseRevenue) + '원 + 합의 추가 ' + moneyText(f.changeTotal) + '원)');
    L.push('');
    L.push('[지출 내역 — 일반 공사 지출]');
    if (!f.genExpenses.length) L.push('- 일반 공사 지출이 없습니다.');
    for (var i = 0; i < f.genExpenses.length; i++){
      var e = f.genExpenses[i] || {};
      var proof = PROOF_LABEL[e.proofType] || '기타';
      var bits = ['공급가 ' + moneyText(Number(e.supplyAmount) || 0)];
      if (Number(e.taxAmount)) bits.push('부가세 ' + moneyText(Number(e.taxAmount)));
      if (Number(e.withholdingTax)) bits.push('원천세 ' + moneyText(Number(e.withholdingTax)));
      bits.push('실지출 ' + moneyText(Number(e.netPaid) || 0));
      L.push((i + 1) + '. ' + (e.date || '') + ' · ' + (e.category || '지출') + (e.vendor ? ' / ' + e.vendor : '') + ' · ' + proof);
      L.push('   ' + bits.join(' · ') + '원');
      if (e.memo) L.push('   · ' + String(e.memo).replace(/\n/g, ' '));
    }
    L.push('  일반 지출 합계(세전) ' + moneyText(f.genSpend) + '원 · ' + f.genCount + '건');
    L.push('');
    /* v39.70 — AS 보수 비용은 일반 지출과 섞지 않고 따로 적는다. */
    L.push('[AS 항목 지출 비용]');
    if (!f.asExpenses.length) L.push('- 등록된 AS 지출 비용이 없습니다.');
    for (var k = 0; k < f.asExpenses.length; k++){
      var ea = f.asExpenses[k] || {};
      var aSrc = asExpenseSource(site, ea);
      var aProc = (aSrc && aSrc.process) ? normProcName(aSrc.process) : String(ea.category || '').replace(/^\[AS 보수\]\s*/, '');
      var aWhere = aSrc ? (aSrc.location || aSrc.symptom || '') : '';
      var aVendor = (aSrc && aSrc.repairVendor) || ea.vendor || '';
      L.push((k + 1) + '. ' + (ea.date || '') + ' · ' + (aProc || 'AS') + (aWhere ? ' / ' + aWhere : '')
        + (aVendor ? ' / ' + aVendor : '') + ' · ' + (PROOF_LABEL[ea.proofType] || '기타'));
      L.push('   실지출 ' + moneyText(Number(ea.netPaid) || 0) + '원 (세전 ' + moneyText(Number(ea.supplyAmount) || 0) + '원)');
      if (aSrc && aSrc.repairMemo) L.push('   · ' + String(aSrc.repairMemo).replace(/\n/g, ' '));
    }
    L.push('  AS 지출 합계(세전) ' + moneyText(f.asSpend) + '원 · ' + f.asCount + '건');
    L.push('');
    L.push('[합계]');
    L.push('지출 합계(세전): ' + moneyText(f.spend) + '원 (일반 ' + moneyText(f.genSpend) + ' + AS ' + moneyText(f.asSpend) + ')');
    L.push('부가세 매입: ' + moneyText(f.vat) + '원 · 원천세 납부: ' + moneyText(f.withholdingTax) + '원');
    L.push('부가세 포함 실지출: ' + moneyText(f.netPaid) + '원');
    L.push('공사 순수익(AS 제외): ' + moneyText(f.profitExAs) + '원');
    L.push('최종 순수익(AS 차감 후): ' + moneyText(f.profit) + '원 (마진 ' + pctText(f.margin) + ')');
    L.push('');
    L.push('— ' + BRAND.name + ' ' + (todayStr().replace(/-/g, '.')) + ' 기준');
    return L.join('\n');
  }
  function mailBodyText(site, kind){
    if (!site) return '';
    var tasks = loadTasks(site.id) || [];
    if (kind === 'money') return mailMoneyBody(site);
    if (kind === 'finance') return mailFinanceBody(site);
    return mailScheduleBody(site, tasks, stats(site, tasks));
  }
  function mailtoUrl(to, subject, body){
    var b = String(body || '');
    if (b.length > 1800) b = b.slice(0, 1800) + '\n… (이하 생략 · 앱에서 전체를 복사해 붙여넣으세요)';
    return 'mailto:' + String(to || '').trim()
      + '?subject=' + encodeURIComponent(subject || '')
      + '&body=' + encodeURIComponent(b);
  }
  /* ===== v39.80 — 이메일 `자주 보낸 사람` =====
     보낸 주소를 이 기기에 빈도·최근 사용순으로 기억해 두고, 받는 사람 칸 아래에 칩으로 띄운다.
     탭하면 바로 채워지고, 칩의 × 로 목록에서 지운다. */
  var MAIL_FREC_KEY = 'ohau:mail-recipients';
  function mailFrecList(){
    try { var a = JSON.parse(localStorage.getItem(MAIL_FREC_KEY) || '[]'); return Array.isArray(a) ? a : []; }
    catch(e){ return []; }
  }
  function mailFrecStore(list){
    try { localStorage.setItem(MAIL_FREC_KEY, JSON.stringify((list || []).slice(0, 12))); } catch(e){}
  }
  function mailFrecRemember(raw){
    var parts = String(raw || '').split(/[,;\s]+/).filter(function(x){ return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x); });
    if (!parts.length) return;
    var list = mailFrecList();
    parts.forEach(function(em){
      var row = null;
      for (var i = 0; i < list.length; i++) if (String(list[i].email || '').toLowerCase() === em.toLowerCase()) row = list[i];
      if (!row){ row = { email: em, count: 0, last: 0 }; list.push(row); }
      row.count = (Number(row.count) || 0) + 1;
      row.last = Date.now();
    });
    list.sort(function(a, b){ return (Number(b.count) || 0) - (Number(a.count) || 0) || (Number(b.last) || 0) - (Number(a.last) || 0); });
    mailFrecStore(list);
  }
  function mailFrecForget(email){
    var em = String(email || '').toLowerCase();
    mailFrecStore(mailFrecList().filter(function(r){ return String(r.email || '').toLowerCase() !== em; }));
    renderMailFrec();
  }
  function renderMailFrec(){
    var box = document.getElementById('mailFrec');
    if (!box) return;
    var list = mailFrecList();
    if (!list.length){ box.hidden = true; box.innerHTML = ''; return; }
    box.hidden = false;
    box.innerHTML = '<span class="mf-k">자주 보낸 사람</span>' + list.slice(0, 6).map(function(r){
      var em = String(r.email || '');
      return '<span class="mf-chip">'
        + '<button type="button" class="mf-go" data-act="mail-frec" data-mail="' + esc(em) + '">' + esc(em) + '</button>'
        + '<button type="button" class="mf-del" data-act="mail-frec-del" data-mail="' + esc(em) + '" aria-label="목록에서 지우기">×</button>'
        + '</span>';
    }).join('');
  }

  function renderMailSheet(){
    var site = currentSite();
    var kind = mailKind();
    var kinds = document.getElementById('mailKinds');
    if (kinds){
      kinds.innerHTML = MAIL_KINDS.map(function(k){
        return '<button type="button" class="' + (k.key === kind ? 'on' : '') + '" data-act="mail-kind" data-kind="' + k.key + '"'
          + ' aria-pressed="' + (k.key === kind ? 'true' : 'false') + '">' + esc(k.label) + '</button>';
      }).join('');
    }
    var subj = document.getElementById('mailSubject');
    var body = document.getElementById('mailBody');
    if (subj) subj.value = site ? mailSubjectText(site, kind) : '';
    if (body) body.value = site ? mailBodyText(site, kind) : '';
    renderMailFrec();
  }
  function openMailSheet(){
    if (!state.canEdit || PARTNER_MODE || CLIENT_MODE) return;
    if (!currentSite()){ toast('현장을 먼저 골라 주세요'); return; }
    renderMailSheet();
    var ov = document.getElementById('mailOverlay');
    if (ov){ ov.hidden = false; document.body.classList.add('modal-open'); }
  }
  function closeMailSheet(){
    var ov = document.getElementById('mailOverlay');
    if (!ov) return;
    ov.hidden = true;
    document.body.classList.remove('modal-open');
  }
  async function copyMailBody(){
    var body = document.getElementById('mailBody');
    if (!body || !body.value){ toast('복사할 내용이 없어요'); return; }
    var ok = await copyText(body.value);
    toast(ok ? '메일 본문을 복사했어요 · 메일 앱에 붙여넣으세요' : '복사가 안 되면 본문을 길게 눌러 복사해 주세요');
  }
  function openMailApp(){
    var site = currentSite();
    if (!site) return;
    var kind = mailKind();
    var to = (document.getElementById('mailTo') || {}).value || '';
    mailFrecRemember(to);
    var url = mailtoUrl(to, mailSubjectText(site, kind), mailBodyText(site, kind));
    var link = document.getElementById('mailLink');
    if (link){
      link.href = url;
      try { link.click(); } catch(e){}
    } else {
      try { window.location.href = url; } catch(e){}
    }
    toast('메일 앱을 엽니다 · 앱이 없으면 [본문 복사]로 붙여넣어 주세요', null, 4200);
  }

  /* ===== 사업 전체 손익 (회사 관리) =====
     모든 현장 합산 매출·지출·순수익 + 미수금 + 현장별 비교. `손익정산` 탭은 현장별만 본다. */
  function companyPeriodRange(year, period){
    var y = Number(year) || new Date().getFullYear();
    if (period === 'year') return { start: y + '-01-01', end: y + '-12-31' };
    if (period === 'q1') return { start: y + '-01-01', end: y + '-03-31' };
    if (period === 'q2') return { start: y + '-04-01', end: y + '-06-30' };
    if (period === 'q3') return { start: y + '-07-01', end: y + '-09-30' };
    if (period === 'q4') return { start: y + '-10-01', end: y + '-12-31' };
    return null;
  }
  function siteMatchesPeriod(site, range){
    if (!range) return true;
    var s = String(site.start || '').slice(0, 10);
    var e = String(site.end || '').slice(0, 10) || s;
    if (s && e) return !(e < range.start || s > range.end);
    var exps = (site && site.finance && Array.isArray(site.finance.expenses)) ? site.finance.expenses : [];
    for (var i = 0; i < exps.length; i++){
      var d = String(exps[i].date || '').slice(0, 10);
      if (d && d >= range.start && d <= range.end) return true;
    }
    var cr = String(site.createdAt || '').slice(0, 10);
    if (cr && cr >= range.start && cr <= range.end) return true;
    return false;
  }
  function renderCompanyView(view){
    if (!state.canEdit || PARTNER_MODE || CLIENT_MODE){
      view.innerHTML = '<div class="empty"><h2>관리자만 볼 수 있어요</h2></div>';
      return;
    }
    var curYear = state.companyYear || new Date().getFullYear();
    var curPeriod = state.companyPeriod || 'all';
    state.companyYear = curYear;
    state.companyPeriod = curPeriod;
    if (!state.companyUnchecked) state.companyUnchecked = {};

    var range = companyPeriodRange(curYear, curPeriod);
    var periodSites = state.sites.filter(function(s){ return siteMatchesPeriod(s, range); });
    var checkedSites = periodSites.filter(function(s){ return !state.companyUnchecked[s.id]; });

    /* 체크된 현장들만 합산 */
    var t = {
      revenue: 0, baseRevenue: 0, changeTotal: 0, changeCount: 0,
      changePendingTotal: 0, changePendingCount: 0,
      spend: 0, vat: 0, withholdingTax: 0, netPaid: 0, count: 0, profit: 0, margin: 0,
      doneRevenue: 0, doneSpend: 0, doneSites: 0, doneMargin: 0
    };
    var u = { due: 0, paid: 0, dueSites: 0 };
    var rows = periodSites.map(function(s){
      var f = financeOf(s), un = unpaidOf(s);
      var checked = !state.companyUnchecked[s.id];
      if (checked){
        t.revenue += f.revenue;
        t.baseRevenue += f.baseRevenue;
        t.changeTotal += f.changeTotal;
        t.changeCount += f.changeCount;
        t.changePendingTotal += f.changePendingTotal;
        t.changePendingCount += f.changePendingCount;
        t.spend += f.spend;
        t.vat += f.vat;
        t.withholdingTax += f.withholdingTax;
        t.netPaid += f.netPaid;
        t.count += f.expenses.length;
        u.due += un.due;
        u.paid += un.paid;
        if (un.due > 0) u.dueSites++;
        /* v39.98 — 공사가 끝난 현장만 따로 모은다(공사 중 현장은 지출이 덜 들어와 마진율이 부풀려 보임). */
        if (siteIsDone(s)){ t.doneRevenue += f.revenue; t.doneSpend += f.spend; t.doneSites++; }
      }
      return { site: s, f: f, u: un, checked: checked };
    }).sort(function(a, b){ return b.f.profit - a.f.profit; });
    t.profit = t.revenue - t.spend;
    t.margin = t.revenue > 0 ? Math.round((t.profit / t.revenue) * 1000) / 10 : 0;
    t.doneMargin = t.doneRevenue > 0 ? Math.round(((t.doneRevenue - t.doneSpend) / t.doneRevenue) * 1000) / 10 : 0;

    var pDefs = [
      ['all', '전체'], ['year', curYear + '년'], ['q1', '1분기'], ['q2', '2분기'], ['q3', '3분기'], ['q4', '4분기']
    ];
    var periodBar = '<div class="cp-period-bar">'
      + '<div class="cp-yr">'
      +   '<button type="button" class="cp-yr-btn" data-act="company-year" data-dir="-1" aria-label="이전 연도">‹</button>'
      +   '<span>' + curYear + '년</span>'
      +   '<button type="button" class="cp-yr-btn" data-act="company-year" data-dir="1" aria-label="다음 연도">›</button>'
      + '</div>'
      + '<div class="cp-pchips">'
      + pDefs.map(function(d){
          return '<button type="button" class="ed-chip' + (curPeriod === d[0] ? ' on' : '') + '" data-act="company-period" data-period="' + d[0] + '">' + d[1] + '</button>';
        }).join('')
      + '</div></div>';

    var allChecked = periodSites.length > 0 && checkedSites.length === periodSites.length;
    var listHTML = rows.length
      ? rows.map(function(r){
          return '<div class="bizrow2-wrap' + (r.checked ? '' : ' unchecked') + '">'
            + '<label class="bz-chk-lbl" aria-label="' + esc(r.site.name) + ' 합산 포함">'
            +   '<input type="checkbox" class="bz-chk" data-act="company-site-toggle" data-id="' + esc(r.site.id) + '"' + (r.checked ? ' checked' : '') + '>'
            + '</label>'
            + '<button type="button" class="bizrow2" data-act="open-site" data-id="' + esc(r.site.id) + '">'
            +   '<span class="bz-n">' + esc(r.site.name) + '</span>'
            +   '<span class="bz-m">매출 ' + moneyText(r.f.revenue) + ' · 지출 ' + moneyText(r.f.spend)
            +     (r.u.due ? ' · 미수 ' + moneyText(r.u.due) : '') + '</span>'
            +   '<span class="bz-v ' + (r.f.profit >= 0 ? 'profit' : 'loss') + '">' + (r.f.profit >= 0 ? '+' : '-') + moneyText(Math.abs(r.f.profit)) + '원</span>'
            +   '<span class="bz-p">' + pctText(r.f.margin) + '</span>'
            + '</button></div>';
        }).join('')
      : '<p class="fin-empty">선택한 기간에 해당하는 현장이 없어요.</p>';

    var cpPct = getMarginPct('company');
    var html = '<section class="fincard">'
      +   '<div class="fin-head"><b>사업 전체 손익</b><span class="tag">관리자 전용</span>'
      +     '<span class="ac-status">선택 ' + checkedSites.length + '/' + periodSites.length + '개 현장 · 지출 ' + t.count + '건</span></div>'
      +   periodBar
      +   '<div class="fin-grid">'
      +     fstatHTML('rev', '총 매출', moneyText(t.revenue) + '<i>원</i>')
      +     fstatHTML('', '총 지출 (세전)', moneyText(t.spend) + '<i>원</i>')
      +     fstatHTML(t.profit >= 0 ? 'profit' : 'loss', '총 순이익', moneyText(t.profit) + '<i>원</i>')
      /* v39.98 — 마진율은 완공 현장 기준을 크게, 진행 중 포함 값은 아래 작은 글씨로. 완공 현장이 없으면 `—`. */
      +     (t.doneSites
          ? fstatHTML(t.doneMargin >= 0 ? 'profit' : 'loss', '마진율 (완공 ' + t.doneSites + '곳)', pctText(t.doneMargin), '진행 중 포함 ' + pctText(t.margin))
          : fstatHTML('', '마진율 (완공 현장)', '—', '완공 현장 없음 · 진행 중 포함 ' + pctText(t.margin)))
      +   '</div>'
      +   '<div class="fin-grid two" style="margin-top:8px">'
      +     fstatHTML('', '미수금 (입금 예정)', moneyText(u.due) + '<i>원</i>', u.dueSites + '개 현장')
      +     fstatHTML('rev', '입금 완료', moneyText(u.paid) + '<i>원</i>')
      +   '</div>'
      +   '<p class="fin-note">매출 = 계약(또는 입금 합계) <b>' + moneyText(t.baseRevenue) + '원</b> + 서명 완료 추가공사 <b>'
      +     moneyText(t.changeTotal) + '원</b>(' + t.changeCount + '건)'
      +     (t.changePendingCount ? ' · 서명 대기 <b>' + t.changePendingCount + '건 ' + moneyText(t.changePendingTotal) + '원</b>은 예상에만 반영' : '')
      +     '<br>지출은 세전 <b>' + moneyText(t.spend) + '원</b> 기준 — 부가세 매입 <b>' + moneyText(t.vat) + '원</b> · '
      +     '원천세 <b>' + moneyText(t.withholdingTax) + '원</b> · 부가세 포함 실지출 <b>' + moneyText(t.netPaid) + '원</b></p>'
      +   targetHTML(t.revenue, t.spend, cpPct, 'company')
      + '</section>'
      + '<section class="fincard"><div class="fin-head"><b>현장별 비교 (체크 시 합산 반영)</b>'
      +   (periodSites.length ? '<button type="button" class="btn ghost sm" data-act="company-toggle-all" style="margin-left:auto">' + (allChecked ? '전체 해제' : '전체 선택') + '</button>' : '')
      +   '</div>'
      +   '<div class="bizlist">' + listHTML + '</div>'
      + '</section>';
    paintView(view, html);
  }

  /* ================= 거래처 · 담당자 관리 (v38.6) =================
     현장별·자주 쓰는 시공담당자/협력업체 연락처를 한곳에서 조회·추가·수정·삭제한다.
     저장은 장부(state)가 아니라 작은 Redis 키 `hhauz:contacts` — 현장·공정·정산 데이터는 건드리지 않는다.
     공정 입력(시공담당자정보)에서는 이 목록을 칩과 자동완성으로 불러온다. */
  var CONTACTS_CACHE_KEY = 'hhauz:contacts-cache';
  var CONTACT_TRADES = ['철거', '설비', '전기', '목공', '가구', '타일', '도기', '도배', '필름', '페인트', '도어', '중문', '조명', '에어컨', '청소', '기타'];
  var MAX_CONTACTS = 200;

  function cleanContactText(v, max){
    return String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max);
  }
  function readContactsCache(){
    try {
      var raw = localStorage.getItem(CONTACTS_CACHE_KEY);
      if (!raw) return [];
      var list = JSON.parse(raw);
      if (!Array.isArray(list)) return [];
      return list.map(normContact).filter(Boolean);
    } catch(e){ return []; }
  }
  function normContact(raw){
    if (!raw || typeof raw !== 'object') return null;
    var c = {
      id: cleanContactText(raw.id, 40),
      /* v39.81 — 분류는 시공협력 · 자재납품 · 기타 세 가지. 즐겨찾기는 서버(contact.fav)에 함께 저장한다. */
      kind: raw.kind === 'material' ? 'material' : (raw.kind === 'etc' ? 'etc' : 'partner'),
      fav: raw.fav === true,
      company: cleanContactText(raw.company, 40),
      name: cleanContactText(raw.name, 20),
      role: cleanContactText(raw.role, 20),
      trade: cleanContactText(raw.trade, 20),
      phone: cleanContactText(raw.phone, 24),
      memo: cleanContactText(raw.memo, 120),
      sites: Array.isArray(raw.sites) ? raw.sites.map(function(x){ return cleanContactText(x, 40); }).filter(Boolean).slice(0, 40) : [],
      at: typeof raw.at === 'string' ? raw.at : ''
    };
    if (!c.company && !c.name && !c.phone) return null;
    return c;
  }
  function contactsList(){
    if (!Array.isArray(state.contacts)) state.contacts = readContactsCache();
    return state.contacts;
  }
  function saveContactsCache(list){
    state.contacts = (Array.isArray(list) ? list : []).map(normContact).filter(Boolean).slice(0, MAX_CONTACTS);
    try { localStorage.setItem(CONTACTS_CACHE_KEY, JSON.stringify(state.contacts)); } catch(e){}
  }
  function contactById(id){
    var list = contactsList();
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }
  function contactLabel(c){
    return [c.company, c.name].filter(Boolean).join(' ') || c.phone || '거래처';
  }
  function contactSiteNames(c){
    var out = [];
    for (var i = 0; i < (c.sites || []).length; i++){
      var s = state.sites.filter(function(x){ return x.id === c.sites[i]; })[0];
      if (s) out.push(s.name);
    }
    return out;
  }
  function contactsForSite(siteId){
    var out = [];
    var list = contactsList();
    for (var i = 0; i < list.length; i++){
      var c = list[i];
      if (!c.sites || !c.sites.length || (siteId && c.sites.indexOf(siteId) >= 0)) out.push(c);
    }
    return out;
  }
  async function loadContacts(){
    if (!state.canEdit || !state.token) return;
    try {
      var res = await fetch('/api/contacts', {
        headers: { 'Authorization': 'Bearer ' + state.token },
        cache: 'no-store'
      });
      var body = null;
      try { body = await res.json(); } catch(e){}
      if (res.ok && body && body.ok && Array.isArray(body.contacts)){
        saveContactsCache(body.contacts);
        state.contactLoaded = true;
      }
    } catch(e){}
  }

  function contactDigits(p){ return String(p || '').replace(/\D/g, ''); }
  function contactAssignedRows(c){
    if (!c || c.kind === 'material') return [];
    var out = [];
    var cp = contactDigits(c.phone);
    var cName = String(c.name || '').trim();
    var cComp = String(c.company || '').trim();
    for (var i = 0; i < state.sites.length; i++){
      var s = state.sites[i];
      var tasks = loadTasks(s.id);
      for (var j = 0; j < tasks.length; j++){
        var t = tasks[j];
        var tp = contactDigits(t.workerPhone);
        var wn = String(t.workerName || '').trim();
        var wt = String(t.workerTitle || '').trim();
        var hit = (cp && tp && cp === tp)
          || (cComp && wn && wn === cComp)
          || (cName && (wn === cName || wt === cName));
        if (!hit) continue;
        var dt = (t.start && t.end) ? (t.start.slice(5).replace('-', '.') + '~' + t.end.slice(5).replace('-', '.')) : (t.start ? t.start.slice(5).replace('-', '.') : '');
        out.push({ site: s.name, siteId: s.id, task: t.name, date: dt, start: t.start || '', end: t.end || '' });
      }
    }
    return out;
  }

  /* v39.70 — 이 거래처·작업자가 맡은 AS 건.
     ① AS `처리 업체`(repairVendor)로 이름이 같거나, ② AS 직통 번호(directPhone)가 같거나,
     ③ 그 현장·공종의 작업자(공정 담당)인데 그 공종에 AS가 잡혀 있으면 그 건을 붙인다. */
  function contactNormName(v){ return String(v || '').replace(/\s+/g, '').toLowerCase(); }
  function contactAsRows(c){
    var out = [];
    if (!c || c.kind === 'material') return out;
    var cp = contactDigits(c.phone);
    var nName = contactNormName(c.name);
    var nComp = contactNormName(c.company);
    var nameHit = function(v){
      var n = contactNormName(v);
      if (!n) return false;
      return (nName && (n === nName || n.indexOf(nName) >= 0 || nName.indexOf(n) >= 0))
        || (nComp && (n === nComp || n.indexOf(nComp) >= 0 || nComp.indexOf(n) >= 0));
    };
    var seen = {};
    for (var i = 0; i < state.sites.length; i++){
      var s = state.sites[i];
      var list = (typeof asOf === 'function' ? asOf(s) : []) || [];
      if (!list.length) continue;
      var tasks = loadTasks(s.id) || [];
      for (var j = 0; j < list.length; j++){
        var a = list[j] || {};
        if (!a.id) continue;
        var hit = nameHit(a.repairVendor);
        if (!hit && cp && cp.length >= 9 && contactDigits(a.directPhone) === cp) hit = true;
        if (!hit && a.process){
          for (var k = 0; k < tasks.length; k++){
            var t = tasks[k] || {};
            var tHit = (cp && cp.length >= 9 && contactDigits(t.workerPhone) === cp)
              || (nComp && contactNormName(t.workerName) === nComp)
              || (nName && (contactNormName(t.workerName) === nName || contactNormName(t.workerTitle) === nName));
            if (!tHit) continue;
            if (budgetMatchTask([String(t.name || '')], a.process)) { hit = true; break; }
          }
        }
        if (!hit) continue;
        var key = s.id + '|' + (a.process || '') + '|' + (a.status || '') + '|' + (a.hold ? 'h' : '');
        if (seen[key]) continue;
        seen[key] = 1;
        out.push({ site: s.name, siteId: s.id, process: a.process || '', status: a.status || 'received', hold: a.hold === true, start: s.start || '', end: s.end || '' });
      }
    }
    /* 진행 중인 건을 먼저, 끝난 건을 뒤로 */
    out.sort(function(x, y){
      var xd = (x.status === 'done' && !x.hold) ? 1 : 0;
      var yd = (y.status === 'done' && !y.hold) ? 1 : 0;
      return xd - yd;
    });
    return out;
  }
  function contactAsStatusLabel(a){
    if (a.hold) return '보류';
    if (a.status === 'done') return '완료';
    if (a.status === 'assigned') return '진행중';
    return '접수';
  }
  function contactAsChipHTML(a){
    var cls = a.hold ? ' hold' : (a.status === 'done' ? ' done' : '');
    return '<span class="c-assign as' + cls + '"><em class="c-as-tag">AS</em>'
      + esc(a.site || '현장') + (a.process ? ' ' + esc(normProcName(a.process)) : '')
      + '<em class="c-as-st">' + contactAsStatusLabel(a) + '</em></span>';
  }

  /* ================= v39.81 — 거래처 · 담당자 시안 개편 =================
     시안: 위 3탭(거래처 · 연락처 · 즐겨찾기) → 검색·필터 → 분류 칩·정렬 → 한 줄 카드
     (왼쪽 담당 정보 · 가운데 연결 현장/일정/상태 · 오른쪽 전화·문자) → 우측 하단 `거래처 등록`.
     저장 구조는 그대로 `hhauz:contacts` — 즐겨찾기(contact.fav)만 이번에 함께 저장한다. */
  var CX_IC = {
    building: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M4.6 21V6.3A1.3 1.3 0 0 1 5.9 5h7.2a1.3 1.3 0 0 1 1.3 1.3V21"/><path d="M2.6 21h18.8"/><path d="M14.4 10.2h3.7a1.3 1.3 0 0 1 1.3 1.3V21"/><path d="M7.4 9.2h3.6M7.4 12.8h3.6M7.4 16.4h3.6"/></svg>',
    phone: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M15.6 21.5a2 2 0 0 0 2-.5l1.3-1.3a1.7 1.7 0 0 0 0-2.4l-2.1-2.1a1.7 1.7 0 0 0-2.4 0l-.7.7a12.7 12.7 0 0 1-5.6-5.6l.7-.7a1.7 1.7 0 0 0 0-2.4L6.7 4.1a1.7 1.7 0 0 0-2.4 0L3 5.4a2 2 0 0 0-.5 2C3.7 14.1 9.9 20.3 15.6 21.5z"/></svg>',
    sms: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M20.5 11.6a8 8 0 0 1-11.8 7.1l-4.6 1.4 1.4-4.5a8 8 0 1 1 15-4z"/><path d="M8.6 11.9h.01M12 11.9h.01M15.4 11.9h.01"/></svg>',
    search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="6.6"/><path d="m20 20-4.4-4.4"/></svg>',
    sliders: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h8.4M17.2 7H20"/><circle cx="14.8" cy="7" r="2.2"/><path d="M4 17h2.8M11.6 17H20"/><circle cx="9.2" cy="17" r="2.2"/></svg>',
    star: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="m12 3.8 2.5 5.1 5.6.8-4 3.9 1 5.6-5.1-2.7-5 2.7.9-5.6-4-3.9 5.6-.8z"/></svg>',
    starOn: '<svg viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="m12 3.8 2.5 5.1 5.6.8-4 3.9 1 5.6-5.1-2.7-5 2.7.9-5.6-4-3.9 5.6-.8z"/></svg>',
    users: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M15.4 20.6v-1.8a3.6 3.6 0 0 0-3.6-3.6H6.2a3.6 3.6 0 0 0-3.6 3.6v1.8"/><circle cx="9" cy="7.4" r="3.6"/><path d="M21.4 20.6v-1.8a3.6 3.6 0 0 0-2.7-3.48"/><path d="M15.4 3.9a3.6 3.6 0 0 1 0 6.97"/></svg>',
    card: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="2.8" y="5" width="18.4" height="14" rx="2.2"/><circle cx="9" cy="11" r="1.9"/><path d="M6.2 15.2a2.9 2.9 0 0 1 5.6 0"/><path d="M15.2 10.4h3.3M15.2 13.8h3.3"/></svg>',
    chev: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="m9.5 6 6 6-6 6"/></svg>',
    caret: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9.5 6 6 6-6"/></svg>',
    plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14M5 12h14"/></svg>',
    cal: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="3.4" y="5" width="17.2" height="16" rx="2"/><path d="M8 3v4M16 3v4M3.4 10.2h17.2"/></svg>',
    doc: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M14.6 2.6H6.4a1.8 1.8 0 0 0-1.8 1.8v15.2a1.8 1.8 0 0 0 1.8 1.8h11.2a1.8 1.8 0 0 0 1.8-1.8V7.4z"/><path d="M14.4 2.6v4.8h4.8"/><path d="M8.6 13h6.8M8.6 16.6h4.6"/></svg>',
    x: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>'
  };

  var CX_KIND = {
    partner: { label: '시공협력', cls: 'pt' },
    material: { label: '자재납품', cls: 'mt' },
    etc: { label: '기타', cls: 'et' }
  };
  function cxKindOf(c){ var k = c && c.kind; return (k === 'material' || k === 'etc') ? k : 'partner'; }
  function cxKindLabel(c){ return CX_KIND[cxKindOf(c)].label; }
  function cxKindCls(c){ return CX_KIND[cxKindOf(c)].cls; }
  function cxToday(){ return todayStr(); }
  function cxShortDate(d){ return d ? (String(d).slice(5, 7) + '.' + String(d).slice(8, 10)) : ''; }
  function cxRangeText(start, end){
    if (!start && !end) return '';
    if (start && end) return cxShortDate(start) + ' ~ ' + cxShortDate(end);
    return cxShortDate(start || end);
  }

  /* 카드 가운데 칸 — 이 거래처가 지금 어느 현장·공정에 들어가 있고 어떤 상태인지.
     AS 건이 열려 있으면 AS, 아니면 진행 중 → 예정 → 완료 순으로 가장 가까운 공정을 고른다. */
  function cxInfo(c){
    var kind = cxKindOf(c);
    var today = cxToday();
    var assigned = contactAssignedRows(c);
    var asRows = contactAsRows(c);
    var info = { site: '', task: '', date: '', start: '', end: '', status: { text: '', tone: 'mute' }, activity: assigned.length + asRows.length };
    var openAs = [], doneAs = [], nowTask = null, nextTask = null, pastTask = null;
    for (var i = 0; i < asRows.length; i++){
      var a = asRows[i];
      if (a.status === 'done' && !a.hold) doneAs.push(a); else openAs.push(a);
    }
    for (var j = 0; j < assigned.length; j++){
      var r = assigned[j];
      if (r.start && r.end && r.start <= today && today <= r.end){ if (!nowTask) nowTask = r; }
      else if (r.start && r.start > today){ if (!nextTask || r.start < nextTask.start) nextTask = r; }
      else pastTask = r;
    }
    var pick = null, pickKind = '';
    if (openAs.length){ pick = openAs[0]; pickKind = 'as'; }
    else if (nowTask){ pick = nowTask; pickKind = 'task'; }
    else if (nextTask){ pick = nextTask; pickKind = 'task'; }
    else if (doneAs.length){ pick = doneAs[0]; pickKind = 'asdone'; }
    else if (pastTask){ pick = pastTask; pickKind = 'task'; }

    if (pick){
      info.site = pick.site || '';
      if (pickKind === 'as' || pickKind === 'asdone'){
        info.task = pick.process ? normProcName(pick.process) : '';
        /* AS 건은 같은 현장·공종 공정의 날짜를 먼저 쓰고, 없으면 현장 공사기간을 쓴다. */
        var same = assigned.filter(function(x){
          return x.siteId === pick.siteId && budgetMatchTask([String(x.task || '')], pick.process);
        })[0];
        if (same && same.start){ info.start = same.start; info.end = same.end || same.start; }
        else {
          var s0 = (state.sites || []).filter(function(x){ return x.id === pick.siteId; })[0];
          if (s0 && s0.start){ info.start = s0.start; info.end = s0.end || s0.start; }
          else {
            var ar = assigned.filter(function(x){ return x.site === pick.site; })[0];
            if (ar){ info.start = ar.start; info.end = ar.end; }
          }
        }
        info.status = pickKind === 'as' ? { text: 'AS 진행중', tone: 'as' } : { text: 'AS 완료', tone: 'mute' };
      } else {
        info.task = pick.task || '';
        info.start = pick.start || '';
        info.end = pick.end || pick.start || '';
        if (pick.start && pick.end && pick.start <= today && today <= pick.end) info.status = { text: '진행중', tone: 'now' };
        else if (pick.start && pick.start > today) info.status = { text: '진행예정', tone: 'soon' };
        else info.status = { text: '완료', tone: 'mute' };
      }
      info.date = cxRangeText(info.start, info.end);
    } else {
      /* 공정·AS 로 잡힌 건이 없으면 거래처에 체크한 현장 → 분류 순으로 채운다. */
      var linked = (c.sites || []).map(function(id){
        return (state.sites || []).filter(function(x){ return x.id === id; })[0];
      }).filter(Boolean);
      if (linked.length){
        var ls = linked[0];
        info.site = ls.name;
        if (kind === 'material') info.task = c.trade || '';
        info.start = ls.start || '';
        info.end = ls.end || '';
        info.date = cxRangeText(info.start, info.end) || '일정 미정';
        if (kind === 'material') info.status = (ls.start && ls.start > today) ? { text: '납품대기', tone: 'wait' } : { text: '거래중', tone: 'deal' };
        else info.status = { text: '진행예정', tone: 'soon' };
      } else if (kind === 'material'){
        info.site = c.trade ? c.trade + ' 납품' : '자재 납품';
        info.date = '상시거래';
        info.status = { text: '거래중', tone: 'deal' };
      } else {
        info.site = c.trade || '';
        info.date = '일정 없음';
        info.status = { text: '대기', tone: 'mute' };
      }
    }
    return info;
  }

  function cxCallBtn(c, cls){
    var d = contactDigits(c.phone);
    if (d.length < 9) return '';
    return '<a class="' + cls + '" href="tel:' + esc(d) + '" aria-label="' + esc((c.company || c.name || '') + ' 전화')
      + '" title="전화">' + CX_IC.phone + '</a>';
  }
  function cxSmsBtn(c, cls){
    var d = contactDigits(c.phone);
    if (d.length < 9) return '';
    return '<a class="' + cls + '" href="sms:' + esc(d) + '" aria-label="' + esc((c.company || c.name || '') + ' 문자')
      + '" title="문자">' + CX_IC.sms + '</a>';
  }

  /* 거래처 카드 1줄 — 시안 그대로. 카드 전체를 누르면 기존 정보/수정 팝업이 열린다. */
  function contactRowHTML(c){
    var info = cxInfo(c);
    var kind = cxKindOf(c);
    var co = String(c.company || '').trim();
    var nm = String(c.name || '').trim();
    var who = co ? [nm, String(c.role || '').trim()].filter(Boolean).join(' ') : String(c.role || '').trim();
    var tel = c.phone ? telDisplay(c.phone) : '';
    var siteLine = info.site ? (info.site + (info.task ? ' ' + info.task : '')) : '현장 미지정';
    var hasPhone = contactDigits(c.phone).length >= 9;
    return '<div class="cx-card' + (c.fav ? ' fav' : '') + '" data-act="contact-view" data-id="' + esc(c.id) + '" role="button" tabindex="0"'
      + ' aria-label="' + esc((co || nm) + ' 정보 보기') + '">'
      + '<button type="button" class="cx-star' + (c.fav ? ' on' : '') + '" data-act="contact-star" data-id="' + esc(c.id) + '"'
      +   ' aria-pressed="' + (c.fav ? 'true' : 'false') + '" aria-label="즐겨찾기">' + (c.fav ? CX_IC.starOn : CX_IC.star) + '</button>'
      + '<div class="cx-c-main">'
      +   '<span class="cx-kb ' + cxKindCls(c) + '">' + cxKindLabel(c) + '</span>'
      +   '<b class="cx-co">' + esc(co || nm || '이름 없음') + '</b>'
      +   (who ? '<span class="cx-who">' + esc(who) + '</span>' : '')
      +   (tel ? '<a class="cx-tel" href="tel:' + esc(contactDigits(c.phone)) + '">' + CX_IC.phone + '<span>' + esc(tel) + '</span></a>' : '<span class="cx-tel empty">연락처 없음</span>')
      + '</div>'
      + '<div class="cx-c-mid">'
      +   '<span class="cx-ml">' + CX_IC.building + '<span>' + esc(siteLine) + '</span></span>'
      +   '<span class="cx-ml">' + CX_IC.cal + '<span>' + esc(info.date || '일정 없음') + '</span></span>'
      +   '<span class="cx-st ' + info.status.tone + '">' + esc(info.status.text) + '</span>'
      + '</div>'
      + '<div class="cx-c-side">'
      +   '<span class="cx-chev" aria-hidden="true">' + CX_IC.chev + '</span>'
      +   (hasPhone ? cxCallBtn(c, 'cx-ib') + cxSmsBtn(c, 'cx-ib') : '')
      + '</div>'
      + '</div>';
  }

  window.openContactInfoModal = function(id){
    var list = state.contacts || [];
    var c = null;
    for (var i = 0; i < list.length; i++) if (list[i].id === id) { c = list[i]; break; }
    if (!c) return;
    var isMat = c.kind === 'material';
    var kindLabel = cxKindLabel(c);
    var title = c.company || c.name || '거래처 정보';
    var subName = (c.company && c.name) ? (c.name + (c.role ? ' · ' + c.role : '')) : (c.role || '');
    var phoneStr = c.phone ? telDisplay(c.phone) : '';
    var digits = String(c.phone || '').replace(/[^0-9]/g, '');
    var assigned = !isMat ? contactAssignedRows(c) : [];
    var asRows = !isMat ? contactAsRows(c) : [];
    var hasCert = !!(c.bizCert && c.bizCert.id);
    var rows = '';
    if (c.trade) rows += '<div class="ci-row"><span>공종</span><b>' + esc(c.trade) + '</b></div>';
    if (subName) rows += '<div class="ci-row"><span>담당자</span><b>' + esc(subName) + '</b></div>';
    if (phoneStr) rows += '<div class="ci-row"><span>연락처</span><b>' + esc(phoneStr) + '</b></div>';
    if (assigned.length){
      rows += '<div class="ci-row"><span>투입 현장</span><b>' + assigned.map(function(a){
        return esc(a.site) + ' (' + esc(a.task) + (a.date ? ' · ' + esc(a.date) : '') + ')';
      }).join('<br>') + '</b></div>';
    }
    if (asRows.length){
      rows += '<div class="ci-row"><span>AS 진행</span><b>' + asRows.map(function(a){
        return 'AS · ' + esc(a.site) + (a.process ? ' ' + esc(normProcName(a.process)) : '') + ' — ' + contactAsStatusLabel(a);
      }).join('<br>') + '</b></div>';
    }
    var quickBtns = '';
    if (digits.length >= 9){
      quickBtns += '<div class="ci-quick">'
        + '<a class="btn sm ghost" href="tel:' + esc(digits) + '">전화 걸기</a>'
        + '<a class="btn sm ghost" href="sms:' + esc(digits) + '">문자 보내기</a>'
        + '</div>';
    }
    if (hasCert){
      quickBtns += '<div class="ci-quick" style="margin-top:6px"><button type="button" class="btn sm ghost" id="ciCertBtn" style="width:100%;justify-content:center">' + CX_IC.doc + '사업자등록증 보기</button></div>';
    }
    var p = document.getElementById('contactInfoPortal');
    if (!p){ p = document.createElement('div'); p.id = 'contactInfoPortal'; document.body.appendChild(p); }
    p.innerHTML = '<div class="as-notify-ov" id="ciOverlay">'
      + '<div class="as-notify-modal ci-modal" role="dialog" aria-modal="true">'
      +   '<button type="button" class="as-notify-x" id="ciXBtn" aria-label="닫기">×</button>'
      +   '<button type="button" class="ci-star' + (c.fav ? ' on' : '') + '" id="ciStarBtn" aria-pressed="' + (c.fav ? 'true' : 'false') + '"'
      +     ' aria-label="즐겨찾기" title="즐겨찾기">' + (c.fav ? CX_IC.starOn : CX_IC.star) + '</button>'
      +   '<div class="as-notify-k">' + esc(cxKindOf(c) === 'etc' ? '기타 업체' : kindLabel + '업체') + '</div>'
      +   '<div class="ci-title">' + esc(title) + '</div>'
      +   (rows ? '<div class="ci-rows">' + rows + '</div>' : '')
      +   quickBtns
      +   '<div class="as-notify-yn" style="margin-top:14px">'
      +     '<button type="button" class="btn primary" id="ciEditBtn">수정하기</button>'
      +     '<button type="button" class="btn ghost" id="ciCloseBtn">닫기</button>'
      +   '</div>'
      + '</div></div>';
    var closeIt = function(){ var px = document.getElementById('contactInfoPortal'); if (px) px.remove(); };
    document.getElementById('ciOverlay').onclick = function(ev){ if (ev.target.id === 'ciOverlay') closeIt(); };
    document.getElementById('ciXBtn').onclick = closeIt;
    document.getElementById('ciCloseBtn').onclick = closeIt;
    var starBtn = document.getElementById('ciStarBtn');
    if (starBtn) starBtn.onclick = function(){
      closeIt();
      if (typeof toggleContactFav === 'function') toggleContactFav(c.id);
    };
    document.getElementById('ciEditBtn').onclick = function(){
      closeIt();
      state.contactEdit = c.id;
      state.contactConfirmDel = null;
      render();
    };
    var certBtn = document.getElementById('ciCertBtn');
    if (certBtn) certBtn.onclick = function(){
      closeIt();
      if (c.bizCert && c.bizCert.id && typeof openContractDocById === 'function') openContractDocById(c.bizCert);
    };
  };

  function contactFormHTML(c){
    var isNew = !c;
    c = c || { id: '', kind: 'partner', company: '', name: '', role: '', trade: '', phone: '', memo: '', bizCert: null, sites: [] };
    if (state.contactDraftFor !== c.id){
      state.contactDraftFor = c.id;
      state.contactDraftCert = c.bizCert ? Object.assign({}, c.bizCert) : null;
    }
    var cert = state.contactDraftCert;
    var kind = cxKindOf(c);
    var sites = (state.sites || []).map(function(s){
      var on = (c.sites || []).indexOf(s.id) >= 0;
      return '<label class="sitecheck' + (on ? ' on' : '') + '">'
        + '<input type="checkbox" name="sites" value="' + esc(s.id) + '"' + (on ? ' checked' : '') + '>'
        + esc(s.name) + '</label>';
    }).join('');
    var trades = CONTACT_TRADES.map(function(t){ return '<option value="' + esc(t) + '">'; }).join('');
    return '<div class="cform">'
      + '<datalist id="contactTradeList">' + trades + '</datalist>'
      + '<form data-form="contact" data-id="' + esc(c.id) + '" novalidate>'
      +   '<div class="field"><span>구분</span>'
      +     '<div class="ckind-row cx-ckind">'
      +       '<label class="ckind-opt"><input type="radio" name="kind" value="partner"' + (kind === 'partner' ? ' checked' : '') + '><span>시공협력</span></label>'
      +       '<label class="ckind-opt"><input type="radio" name="kind" value="material"' + (kind === 'material' ? ' checked' : '') + '><span>자재납품</span></label>'
      +       '<label class="ckind-opt"><input type="radio" name="kind" value="etc"' + (kind === 'etc' ? ' checked' : '') + '><span>기타</span></label>'
      +     '</div>'
      +   '</div>'
      +   '<div class="two">'
      +     '<label class="field"><span>거래처 · 업체명</span><input name="company" maxlength="40" value="' + esc(c.company) + '" placeholder="예: ○○목공" autocomplete="off"></label>'
      +     '<label class="field"><span>담당자 성함</span><input name="name" maxlength="20" value="' + esc(c.name) + '" placeholder="예: 김반장" autocomplete="off"></label>'
      +   '</div>'
      +   '<div class="two">'
      +     '<label class="field"><span>직책 <em>선택</em></span><input name="role" maxlength="20" value="' + esc(c.role) + '" placeholder="예: 반장 · 사장" autocomplete="off"></label>'
      +     '<label class="field"><span>공종 <em>선택</em></span><input name="trade" list="contactTradeList" maxlength="20" value="' + esc(c.trade) + '" placeholder="예: 목공" autocomplete="off"></label>'
      +   '</div>'
      +   '<label class="field"><span>연락처</span><input name="phone" type="tel" inputmode="tel" maxlength="24" value="' + esc(c.phone) + '" placeholder="010-0000-0000" autocomplete="off"></label>'
      +   (sites ? '<div class="field"><span>연결 현장 <em>선택</em></span><div class="sitechecks">' + sites + '</div></div>' : '')
      +   '<div class="field"><span>사업자등록증 <em>선택 · 사진 또는 PDF</em></span>'
      +     '<div class="ccert-box">'
      +       (cert && cert.id
                  ? '<div class="ccert-info"><b>' + CX_IC.doc + esc(cert.name || '사업자등록증') + '</b>'
                    + '<button type="button" class="btn ghost sm" data-act="contact-cert-preview">보기</button>'
                    + '<button type="button" class="btn ghost sm" data-act="contact-cert-pick">교체</button>'
                    + '<button type="button" class="btn ghost sm" data-act="contact-cert-clear">삭제</button></div>'
                  : '<button type="button" class="btn ghost sm" data-act="contact-cert-pick">+ 사업자등록증 첨부 (사진 · PDF)</button>')
      +     '</div>'
      +   '</div>'
      +   '<p class="err" hidden></p>'
      +   '<div class="cform-actions">'
      +     '<button type="submit" class="btn primary sm">' + (isNew ? '추가' : '저장') + '</button>'
      +     '<button type="button" class="btn ghost sm" data-act="contact-cancel">취소</button>'
      +   '</div>'
      + '</form>'
      + (isNew ? '' : '<div class="cdel"><button type="button" class="linkbtn" data-act="contact-del-ask" data-id="' + esc(c.id) + '">이 거래처 삭제</button></div>')
      + '</div>';
  }

  /* ---------- v39.81 — 거래처 화면 조각들 ---------- */
  var CX_SORT_LABEL = { recent: '최근등록순', name: '이름순', site: '현장투입순' };

  function cxTabHTML(key, icon, label, count){
    var on = (state.contactTab || 'vendors') === key;
    return '<button type="button" class="cx-tab' + (on ? ' on' : '') + '" role="tab" aria-selected="' + (on ? 'true' : 'false') + '"'
      + ' data-act="contact-tab" data-id="' + key + '">'
      + '<span class="cx-tab-ic" aria-hidden="true">' + icon + '</span>'
      + '<span>' + esc(label) + (count ? '<b>' + count + '</b>' : '') + '</span></button>';
  }
  function cxHeadHTML(all){
    var tab = state.contactTab || 'vendors';
    var q = String(state.contactQuery || '');
    var html = '<div class="cx-tabs" role="tablist" aria-label="거래처 보기">'
      + cxTabHTML('vendors', CX_IC.card, '거래처', all.length)
      + cxTabHTML('book', CX_IC.phone, '연락처', 0)
      + cxTabHTML('fav', CX_IC.star, '즐겨찾기', 0)
      + '</div>';
    html += '<div class="cx-searchrow">'
      + '<div class="cx-search">' + CX_IC.search
      +   '<input id="cxQuery" type="search" autocomplete="off" enterkeyhint="search" aria-label="업체명 · 담당자 검색"'
      +     ' placeholder="업체명 · 담당자 검색" value="' + esc(q) + '">'
      +   (q ? '<button type="button" class="cx-qx" data-act="cx-query-clear" aria-label="검색어 지우기">' + CX_IC.x + '</button>' : '')
      + '</div>'
      + '<button type="button" class="cx-filterbtn' + (state.contactFiltersOpen ? ' on' : '') + '" data-act="cx-filter-toggle" aria-pressed="' + (state.contactFiltersOpen ? 'true' : 'false') + '"'
      +   (tab === 'book' ? ' hidden' : '') + '>' + CX_IC.sliders + '<span>필터</span></button>'
      + '</div>';
    if (tab !== 'book' && state.contactFiltersOpen){
      var nPt = 0, nMat = 0, nEt = 0;
      for (var i = 0; i < all.length; i++){
        var k = cxKindOf(all[i]);
        if (k === 'material') nMat++; else if (k === 'etc') nEt++; else nPt++;
      }
      var kind = state.contactKind || 'all';
      var chip = function(id, label, n){
        return '<button type="button" class="cx-chip' + (kind === id ? ' on' : '') + '" data-act="contact-kind" data-id="' + id + '">'
          + esc(label) + '<b>' + n + '</b></button>';
      };
      var sort = CX_SORT_LABEL[state.contactSort] ? state.contactSort : 'recent';
      html += '<div class="cx-filters">'
        + '<div class="cx-chips">'
        +   chip('all', '전체', all.length) + chip('partner', '시공협력', nPt) + chip('material', '자재납품', nMat) + chip('etc', '기타', nEt)
        + '</div>'
        + '<div class="cx-sortwrap">'
        +   '<button type="button" class="cx-sortbtn" data-act="cx-sort-toggle" aria-haspopup="listbox" aria-expanded="' + (state.cxSortOpen ? 'true' : 'false') + '">'
        +     '<span>' + esc(CX_SORT_LABEL[sort]) + '</span>' + CX_IC.caret + '</button>'
        +   '<div class="cx-sortmenu' + (state.cxSortOpen ? ' on' : '') + '" role="listbox" aria-label="정렬">'
        +     ['recent', 'name', 'site'].map(function(id){
                return '<button type="button" role="option" aria-selected="' + (sort === id ? 'true' : 'false') + '"'
                  + ' class="' + (sort === id ? 'on' : '') + '" data-act="cx-sort-set" data-id="' + id + '">' + esc(CX_SORT_LABEL[id]) + '</button>';
              }).join('')
        +   '</div>'
        + '</div>'
        + '</div>';
    }
    return html;
  }

  function cxSortRows(rows){
    var sort = CX_SORT_LABEL[state.contactSort] ? state.contactSort : 'recent';
    if (sort === 'name'){
      rows.sort(function(a, b){ return String(a.company || a.name || '').localeCompare(String(b.company || b.name || ''), 'ko'); });
      return;
    }
    if (sort === 'site'){
      var memo = {};
      var inf = function(c){ return memo[c.id] || (memo[c.id] = cxInfo(c)); };
      rows.sort(function(a, b){
        var x = inf(a), y = inf(b);
        if (x.activity !== y.activity) return y.activity - x.activity;
        var xs = String(x.start || ''), ys = String(y.start || '');
        if (xs !== ys) return xs < ys ? 1 : -1;
        return String(a.company || a.name || '').localeCompare(String(b.company || b.name || ''), 'ko');
      });
      return;
    }
    rows.sort(function(a, b){ return String(b.at || '').localeCompare(String(a.at || '')); });
  }

  function cxVendorListHTML(){
    var all = contactsList();
    var tab = state.contactTab === 'fav' ? 'fav' : 'vendors';
    var q = String(state.contactQuery || '').trim().toLowerCase();
    var kind = state.contactKind || 'all';
    var rows = all.filter(function(c){
      if (tab === 'fav' && !c.fav) return false;
      if (kind !== 'all' && cxKindOf(c) !== kind) return false;
      if (!q) return true;
      var hay = [c.company, c.name, c.role, c.trade, c.phone, cxKindLabel(c), (contactSiteNames(c) || []).join(' ')].join(' ').toLowerCase();
      return hay.indexOf(q) >= 0;
    });
    cxSortRows(rows);
    if (!rows.length){
      var msg;
      if (!all.length) msg = '아직 저장한 거래처가 없어요.<br>오른쪽 아래 <b>거래처 등록</b>을 누르면 업체명 · 담당자 · 연락처를 저장해 두고 공정 입력에서 바로 불러올 수 있어요.';
      else if (q) msg = '‘' + esc(state.contactQuery) + '’에 맞는 거래처가 없어요.';
      else if (tab === 'fav') msg = '즐겨찾기한 거래처가 없어요.<br>카드 왼쪽 <b>별</b>을 누르면 여기에 모여요.';
      else msg = '이 분류에 맞는 거래처가 없어요.';
      return '<p class="cx-empty">' + msg + '</p>';
    }
    return rows.map(contactRowHTML).join('');
  }

  /* 연락처 탭 — 거래처 담당자 · 현장 담당자 · 공정 작업자까지, 이름·번호가 있는 사람을 모두 모아
     가나다 순으로 보여 준다. 번호가 같으면 한 번만(거래처 담당자를 먼저). */
  function cxInitialOf(name){
    var ch = String(name || '').trim().charAt(0);
    if (!ch) return '';
    var code = ch.charCodeAt(0);
    if (code >= 0xAC00 && code <= 0xD7A3){
      var INIT = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
      var jamo = INIT.charAt(Math.floor((code - 0xAC00) / 588));
      return ({ 'ㄲ': 'ㄱ', 'ㄸ': 'ㄷ', 'ㅃ': 'ㅂ', 'ㅆ': 'ㅅ', 'ㅉ': 'ㅈ' })[jamo] || jamo;
    }
    if (/[A-Za-z]/.test(ch)) return ch.toUpperCase();
    if (/[0-9]/.test(ch)) return '#';
    return '기타';
  }
  function cxBookEntries(){
    var out = [], byPhone = {}, byName = {};
    var push = function(e){
      var name = String(e.name || '').trim();
      var ph = contactDigits(e.phone);
      if (!name && !ph) return;
      if (ph && byPhone[ph]) return;
      var nkey = name.replace(/\s+/g, '');
      if (nkey && byName[nkey]){
        /* 같은 이름이 이미 있으면 번호가 있는 쪽을 남긴다. */
        var old = byName[nkey];
        if (contactDigits(old.phone).length >= 9 || ph.length < 9) return;
        var idx = out.indexOf(old);
        if (idx >= 0) out.splice(idx, 1);
      }
      if (ph) byPhone[ph] = 1;
      if (nkey) byName[nkey] = e;
      out.push(e);
    };
    contactsList().forEach(function(c){
      push({ name: c.name || c.company, role: c.role || '', org: c.name ? c.company : (c.trade || ''), phone: c.phone, src: cxKindLabel(c), cid: c.id, fav: !!c.fav });
    });
    (state.sites || []).forEach(function(s){
      if (!s.managerName && !s.managerPhone) return;
      push({ name: s.managerName || s.name, role: s.managerTitle || '', org: s.name, phone: s.managerPhone, src: '현장 담당', cid: '' });
    });
    (state.sites || []).forEach(function(s){
      (loadTasks(s.id) || []).forEach(function(t){
        if (!t.workerName && !t.workerPhone) return;
        push({ name: t.workerName || '', role: t.workerTitle || '', org: s.name + (t.name ? ' · ' + t.name : ''), phone: t.workerPhone, src: '공정 담당', cid: '' });
      });
    });
    return out;
  }
  function cxBookRowHTML(e){
    var ph = contactDigits(e.phone);
    var has = ph.length >= 9;
    return '<div class="cx-brow"' + (e.cid ? ' data-act="contact-view" data-id="' + esc(e.cid) + '" role="button" tabindex="0"' : '') + '>'
      + '<span class="cx-av" aria-hidden="true">' + esc(cxInitialOf(e.name) || '·') + '</span>'
      + '<div class="cx-binfo">'
      +   '<div class="cx-btop"><b>' + esc(e.name || '이름 없음') + '</b>' + (e.role ? '<em>' + esc(e.role) + '</em>' : '') + (e.src ? '<span class="cx-bsrc">' + esc(e.src) + '</span>' : '') + '</div>'
      +   '<span class="cx-borg">' + esc(e.org || '') + '</span>'
      + '</div>'
      + (has ? '<div class="cx-bacts">'
        + '<a class="cx-ib" href="tel:' + esc(ph) + '" aria-label="' + esc(e.name || '') + ' 전화">' + CX_IC.phone + '</a>'
        + '<a class="cx-ib" href="sms:' + esc(ph) + '" aria-label="' + esc(e.name || '') + ' 문자">' + CX_IC.sms + '</a></div>' : '')
      + '</div>';
  }
  function cxBookListHTML(){
    var q = String(state.contactQuery || '').trim().toLowerCase();
    var list = cxBookEntries().filter(function(e){
      if (!q) return true;
      return [e.name, e.role, e.org, e.phone, e.src].join(' ').toLowerCase().indexOf(q) >= 0;
    });
    list.sort(function(a, b){
      var ia = cxInitialOf(a.name), ib = cxInitialOf(b.name);
      if (ia !== ib) return ia < ib ? -1 : 1;
      return String(a.name || '').localeCompare(String(b.name || ''), 'ko');
    });
    if (!list.length){
      return '<p class="cx-empty">' + (q ? '‘' + esc(state.contactQuery) + '’에 맞는 연락처가 없어요.' : '보여 줄 연락처가 없어요.') + '</p>';
    }
    var html = '<div class="cx-bookhead"><span class="cx-bh-t">전체 연락처 <b>' + list.length + '</b>명</span><span class="cx-bh-s">거래처 · 현장 · 공정 담당</span></div>';
    var last = '';
    for (var i = 0; i < list.length; i++){
      var ini = cxInitialOf(list[i].name);
      if (ini !== last){ last = ini; html += '<div class="cx-grp">' + esc(ini || '기타') + '</div>'; }
      html += cxBookRowHTML(list[i]);
    }
    return html;
  }
  function cxListInner(){
    return (state.contactTab === 'book') ? cxBookListHTML() : cxVendorListHTML();
  }
  /* 검색어를 칠 때 목록 칸만 다시 그린다 — 입력 중인 칸(커서)은 건드리지 않는다. */
  window.cxPaintList = function(){
    var box = document.getElementById('cxList');
    if (!box) return;
    box.innerHTML = cxListInner();
  };

  function renderContactsView(view){
    if (!state.canEdit || PARTNER_MODE || CLIENT_MODE){
      view.innerHTML = '<div class="empty"><h2>관리자만 볼 수 있어요</h2></div>';
      return;
    }
    var all = contactsList();
    var editing = state.contactEdit === 'new' ? null : (state.contactEdit ? contactById(state.contactEdit) : null);
    var formOpen = state.contactEdit === 'new' || !!editing;
    var html = '<div class="cx-screen">' + cxHeadHTML(all);
    if (formOpen){
      html += '<section class="cx-formcard">'
        + '<div class="cx-formcard-h"><b>' + (editing ? '거래처 수정' : '거래처 등록') + '</b>'
        + '<button type="button" class="cx-x" data-act="contact-cancel" aria-label="닫기">' + CX_IC.x + '</button></div>'
        + contactFormHTML(editing)
        + '</section>';
    }
    html += '<div class="cx-list" id="cxList">' + cxListInner() + '</div>';
    html += '</div>';
    paintView(view, html);
    view.classList.toggle('has-cx-fab', !formOpen);
    cxFabHost();
    if (window.cxFabSync) window.cxFabSync();
  }

  /* v39.81 — `거래처 등록` 버튼은 #view 밖(body)에 둔다.
     #view 가 will-change:transform 이라 그 안의 position:fixed 는 화면이 아니라 #view 기준이 돼 버린다
     ( 라이브에서 카드 위에 둥둥 떴다 ). body 에 하나만 만들어 두고 화면에 맞춰 보이/숨긴다. */
  function cxFabHost(){
    var el = document.getElementById('cxFab');
    if (el) return el;
    el = document.createElement('button');
    el.id = 'cxFab';
    el.type = 'button';
    el.className = 'cx-fab';
    el.setAttribute('data-act', 'contact-new');
    el.setAttribute('aria-label', '거래처 등록');
    el.innerHTML = '<span class="cx-fab-ic" aria-hidden="true">' + CX_IC.plus + '</span><span class="cx-fab-lb">거래처 등록</span>';
    document.body.appendChild(el);
    return el;
  }
  window.cxFabSync = function(){
    var el = document.getElementById('cxFab');
    if (!el) return;
    var view = document.getElementById('view');
    var on = !!(view && view.querySelector('.cx-screen') && !view.querySelector('.cx-formcard'));
    el.hidden = !on;
  };

  function submitContactForm(form){
    if (!state.canEdit) return;
    var id = form.getAttribute('data-id') || '';
    var val = function(n){
      var el = form.elements[n];
      return el ? cleanContactText(el.value, n === 'memo' ? 120 : 40) : '';
    };
    var checked = [];
    var boxes = form.querySelectorAll('input[name="sites"]');
    for (var i = 0; i < boxes.length; i++) if (boxes[i].checked) checked.push(boxes[i].value);
    var kindEl = form.querySelector('input[name="kind"]:checked');
    var kindVal = kindEl ? kindEl.value : 'partner';
    var prev = id ? contactById(id) : null;
    var c = { id: id, kind: (kindVal === 'material' ? 'material' : (kindVal === 'etc' ? 'etc' : 'partner')),
      company: val('company'), name: val('name'), role: val('role'), trade: val('trade'), phone: val('phone'),
      /* v39.87 — 폼에 없는 메모를 빈 값으로 덮어쓰면 기존 거래처의 메모가 사라진다. */
      memo: (prev && prev.memo) ? prev.memo : '',
      bizCert: state.contactDraftCert || null, sites: checked,
      fav: prev ? prev.fav === true : false,
      at: prev && prev.at ? prev.at : new Date().toISOString() };
    if (!c.company && !c.name && !c.phone){
      var err = form.querySelector('.err');
      if (err){ err.textContent = '업체명 · 담당자 · 연락처 중 하나는 넣어 주세요.'; err.hidden = false; }
      return;
    }
    saveContact(c);
  }
  async function saveContact(c){
    if (state.contactBusy) return;
    state.contactBusy = true;
    var isNew = !c.id;
    if (isNew) c.id = uid('ct');
    if (!c.at) c.at = new Date().toISOString();
    var list = contactsList().filter(function(x){ return x.id !== c.id; });
    list.unshift(c);
    saveContactsCache(list);
    state.contactEdit = null;
    state.contactDraftFor = undefined;
    render();
    toast(isNew ? '거래처를 등록했어요' : '거래처를 저장했어요');
    try {
      var body = await apiPost({ action: 'save', contact: c }, '/api/contacts');
      if (body && Array.isArray(body.contacts)) saveContactsCache(body.contacts);
      state.contactLoaded = true;
      render();
    } catch(err){
      toast(err && err.message ? err.message : '서버에 저장하지 못했어요 — 이 기기에만 남아 있어요', null, 4600);
    }
    state.contactBusy = false;
  }
  /* v39.81 — 즐겨찾기 별. 화면은 바로 바꾸고, 서버(contact.fav)에 차곡차곡 저장한다. */
  async function toggleContactFav(id){
    if (!state.canEdit || !id) return;
    var c = contactById(id);
    if (!c) return;
    c.fav = !c.fav;
    saveContactsCache(contactsList());
    render();
    if (navigator.vibrate) try { navigator.vibrate(8); } catch(e){}
    try {
      var body = await apiPost({ action: 'save', contact: c }, '/api/contacts');
      if (body && Array.isArray(body.contacts)) saveContactsCache(body.contacts);
      state.contactLoaded = true;
    } catch(err){
      toast('즐겨찾기를 서버에 저장하지 못했어요 — 이 기기에만 남아 있어요', null, 3800);
    }
  }
  async function deleteContact(id){
    if (!state.canEdit || !id) return;
    var c = contactById(id);
    if (!c) return;
    hhConfirm(contactLabel(c) + ' 거래처를 삭제하시겠습니까?', async function(){
      saveContactsCache(contactsList().filter(function(x){ return x.id !== id; }));
      state.contactEdit = null;
      state.contactConfirmDel = null;
      render();
      toast('거래처를 삭제했어요');
      try {
      var body = await apiPost({ action: 'delete', id: id }, '/api/contacts');
      if (body && Array.isArray(body.contacts)) saveContactsCache(body.contacts);
      render();
      } catch(err){
      toast(err && err.message ? err.message : '서버 저장은 실패했어요', null, 4200);
      }
    });
  }

  /* v38.11 — 공정명과 거래처 공종(trade)을 단어로 맞춰 본다. `타일` ↔ `욕실 타일`, `도배` ↔ `도배·장판`. */
  function tradeTokensOf(text){
    return String(text || '').split(/[^0-9A-Za-z가-힣]+/).filter(function(t){ return t.length >= 2; });
  }
  function tradeMatchesTask(trade, taskName){
    var tt = tradeTokensOf(trade), nt = tradeTokensOf(taskName);
    if (!tt.length || !nt.length) return false;
    var i, j;
    for (i = 0; i < tt.length; i++){
      for (j = 0; j < nt.length; j++){
        if (tt[i].indexOf(nt[j]) >= 0 || nt[j].indexOf(tt[i]) >= 0) return true;
      }
    }
    return false;
  }
  function contactPickChip(c){
    var who = [c.company || c.name, c.name && c.company ? c.name : ''].filter(Boolean).join(' · ');
    var tr = c.trade || '';
    return '<span class="wk-chipwrap"><button type="button" class="wk-chip" data-act="pick-contact" data-id="' + esc(c.id) + '"'
      + ' title="' + esc([tr, c.company, c.name, c.phone].filter(Boolean).join(' · ')) + '">'
      + tradeBadgeHTML(tr) + esc(who || c.name || '거래처') + (c.phone ? '<em>' + esc(c.phone) + '</em>' : '') + '</button></span>';
  }
  /* 시공담당자 정보 — 현재 공종과 맞는 거래처를 위에, 나머지는 공종별로 묶어 `전체 거래처에서 찾기` 안에.
     자동으로 채우지 않는다(사용자가 탭할 때만 들어간다). */
  function workerPickHTML(siteId, taskName){
    var list = contactsForSite(siteId);
    if (!list.length) return '';
    var matched = [], rest = [];
    list.forEach(function(c){ (c.trade && tradeMatchesTask(c.trade, taskName) ? matched : rest).push(c); });
    matched = matched.slice(0, 8);
    var groups = {};
    rest.forEach(function(c){ var t = c.trade || '공종 미지정'; (groups[t] = groups[t] || []).push(c); });
    var groupHTML = Object.keys(groups).sort(function(a, b){ return groups[b].length - groups[a].length; }).map(function(t){
      return '<div class="wk-group"><span class="wk-badge">' + esc(t) + '</span>' + groups[t].slice(0, 8).map(contactPickChip).join('') + '</div>';
    }).join('');
    return '<div class="wk-pick">'
      + '<div class="wk-pick-h">거래처 담당<em>현재 공정: ' + esc(taskName || '공정명 없음') + '</em></div>'
      + (matched.length
          ? '<div class="wk-quick"><span class="wk-quick-t">현재 공종 일치</span>' + matched.map(contactPickChip).join('') + '</div>'
          : '')
      + (groupHTML ? '<details class="wk-all"><summary>전체 거래처에서 찾기 (' + rest.length + ')</summary>' + groupHTML + '</details>' : '')
      + '</div>';
  }

  /* 공정 입력(시공담당자정보)에서 거래처를 바로 불러오는 칩. */
  function contactQuickHTML(siteId){
    var list = contactsForSite(siteId);
    if (!list.length) return '';
    return '<div class="wk-quick wk-contact"><span class="wk-quick-t">거래처</span>'
      + list.slice(0, 8).map(function(c){
          var label = [c.company || c.name, c.trade].filter(Boolean).join(' · ');
          return '<span class="wk-chipwrap"><button type="button" class="wk-chip" data-act="pick-contact" data-id="' + esc(c.id) + '"'
            + ' title="' + esc([c.company, c.name, c.trade, c.phone].filter(Boolean).join(' · ')) + '">' + esc(label) + '</button></span>';
        }).join('')
      + '</div>';
  }

  /* ================= 전체 미수금 · AS 현황 (v38.6) =================
     진행/완료 모든 현장의 미수금(입금 예정일 순)과 AS 접수·미완료 건을 한 화면에 모은다.
     줄을 누르면 그 현장의 입금일정 · 하자접수 화면으로 바로 넘어간다. */
  function renderUnpaidView(view){
    if (!state.canEdit || PARTNER_MODE || CLIENT_MODE){
      view.innerHTML = '<div class="empty"><h2>관리자만 볼 수 있어요</h2></div>';
      return;
    }
    var t = unpaidTotals();
    var dueRows = [], asAllRows = [], asOpen = 0, chgRows = [];
    for (var i = 0; i < state.sites.length; i++){
      var site = state.sites[i];
      var rows = payRows(sitePayments(site));
      for (var j = 0; j < rows.length; j++){
        var it = rows[j].item || {};
        var amt = Number(it.amount) || 0;
        if (!amt || it.paid) continue;
        dueRows.push({ site: site, label: rows[j].label, amount: amt, date: it.date || '' });
      }
      /* v38.27 — 서명은 끝났지만 입금 확인이 안 된 추가공사 몫. */
      var chgU = changeUnpaidOf(site);
      for (var ci = 0; ci < chgU.items.length; ci++) chgRows.push({ site: site, c: chgU.items[ci] });
      var list = asOf(site);
      for (var k = 0; k < list.length; k++){
        var a = list[k] || {};
        if (a.status !== 'done') asOpen++;
        asAllRows.push({ site: site, a: a });
      }
    }
    dueRows.sort(function(a, b){
      if (!a.date && !b.date) return b.amount - a.amount;
      if (!a.date) return 1;
      if (!b.date) return -1;
      return a.date < b.date ? -1 : (a.date > b.date ? 1 : b.amount - a.amount);
    });
    asAllRows.sort(function(a, b){
      var adone = a.a.status === 'done' ? 1 : 0, bdone = b.a.status === 'done' ? 1 : 0;
      if (adone !== bdone) return adone - bdone;
      var ad = String(a.a.createdAt || ''), bd = String(b.a.createdAt || '');
      return ad < bd ? -1 : (ad > bd ? 1 : 0);
    });
    var today = todayStr();

    var dueHTML = dueRows.length ? dueRows.map(function(r){
      var overdue = !!r.date && r.date < today;
      return '<button type="button" class="crow" data-act="goto-site-sub" data-sub="payment" data-id="' + esc(r.site.id) + '">'
        + '<span class="c-main">'
        +   '<span class="c-name">' + esc(r.site.name) + '</span>'
        +   '<span class="c-sub">' + esc(r.label) + (r.date ? ' · ' + fmtFull(r.date) : ' · 입금일 미정')
        +     (overdue ? '<span class="ctag due">기한 지남</span>' : '') + '</span>'
        + '</span>'
        + '<span class="c-right"><span class="c-v due">' + moneyText(r.amount) + '원</span></span>'
        + '<span class="c-more" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="m9 6 6 6-6 6"/></svg></span>'
        + '</button>';
    }).join('') : '<p class="c-empty">미수금이 없어요 — 모든 현장의 입금이 완료됐습니다.</p>';

    /* v38.27 — 추가공사 미수금. 합의(서명)된 금액 중 입금 확인이 안 된 것만 모아 한 번에 확인할 수 있게 한다. */
    var chgDueHTML = chgRows.length ? chgRows.map(function(r){
      return '<div class="crow" style="padding:10px 4px;cursor:default">'
        + '<span class="c-main" style="min-width:0">'
        +   '<span class="c-name">' + esc(r.site.name) + '</span>'
        +   '<span class="c-sub">추가공사 · ' + esc(r.c.title) + ' · 입금 확인 전</span>'
        + '</span>'
        + '<span class="c-right" style="display:flex;align-items:center;justify-content:flex-end;gap:8px;flex-shrink:0;flex-wrap:wrap;max-width:58%">'
        +   '<span class="c-v due" style="white-space:nowrap">' + moneyText(r.c.amount) + '원</span>'
        +   '<button type="button" class="btn primary sm" data-act="chg-paid-quick" data-site="' + esc(r.site.id) + '" data-id="' + esc(r.c.id) + '">입금 확인</button>'
        + '</span>'
        + '</div>';
    }).join('') : '';

    var asSiteHTML = asAllRows.length ? asAllRows.map(function(r){
      var a = r.a;
      var st = AS_STATUS_LABEL[a.status] || '접수됨';
      var proc = a.process || '공종 미지정';
      var sym = String(a.symptom || a.location || '내용 없음').replace(/\s+/g, ' ').trim();
      var badgeCls = a.status === 'done' ? 'ctag' : 'ctag due';
      var asking = state.confirmDelAs === a.id;
      return '<div class="crow" style="padding:10px 4px;cursor:default">'
        + '<span class="c-main" style="min-width:0">'
        +   '<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;min-width:0">'
        +     '<span class="c-name" style="white-space:nowrap">' + esc(r.site.name) + '</span>'
        +     '<span class="c-sub" style="margin:0;white-space:nowrap">· ' + esc(proc) + '</span>'
        +     '<span class="' + badgeCls + '" style="margin-left:auto;flex-shrink:0">' + esc(st) + '</span>'
        +   '</div>'
        +   '<div class="c-sub" style="margin-top:3px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + esc(sym) + '</div>'
        + '</span>'
        + '<span class="c-right" style="display:flex;align-items:center;gap:4px;flex-shrink:0">'
        +   (asking
              ? '<button type="button" class="btn danger sm" data-act="unpaid-as-del-confirm" data-site="' + esc(r.site.id) + '" data-id="' + esc(a.id) + '">확인</button>'
                + '<button type="button" class="btn ghost sm" data-act="as-del-cancel">취소</button>'
              : '<button type="button" class="btn ghost sm" data-act="unpaid-as-edit" data-site="' + esc(r.site.id) + '" data-id="' + esc(a.id) + '">수정</button>'
                + '<button type="button" class="btn ghost sm danger-ink" data-act="as-del-ask" data-id="' + esc(a.id) + '">삭제</button>')
        + '</span>'
        + '</div>';
    }).join('') : '<p class="c-empty">접수된 하자 내역이 없어요.</p>';

    /* v38.23 — `미수금`(회사 관리)과 `AS`(거래처 관리) 화면을 완전히 분리하고, 카드 이름을 `AS 접수 · 미완료`로 통합한다. */
    var focus = state.unpaidFocus === 'as' ? 'as' : 'due';
    var html = focus === 'as'
      ? '<section class="fincard">'
        +   '<div class="fin-head"><b>한눈에</b><span class="ac-status">' + state.sites.length + '개 현장</span></div>'
        +   '<div class="fin-grid">'
        +     fstatHTML(asOpen ? 'loss' : 'profit', 'AS 미완료', asOpen + '<i>건</i>', asOpen ? '처리 필요' : '모두 완료')
        +     fstatHTML('', '전체 접수', asAllRows.length + '<i>건</i>', '완료 포함')
        +   '</div>'
        + '</section>'
        + '<section class="fincard">'
        +   '<div class="fin-head"><b>AS 접수 · 미완료</b><span class="ac-note">현장명 · 공종 · 하자내용 · 처리상태</span></div>'
        +   asSiteHTML
        + '</section>'
      : '<section class="fincard">'
        +   '<div class="fin-head"><b>한눈에</b><span class="ac-status">' + state.sites.length + '개 현장</span></div>'
        +   '<div class="fin-grid">'
        +     fstatHTML('loss', '미수금 합계', moneyText(t.due) + '<i>원</i>',
              t.dueSites + '개 현장' + (t.chgCount ? ' · 추가공사 ' + t.chgCount + '건 포함' : ''))
        +     fstatHTML('rev', '입금 완료', moneyText(t.paid) + '<i>원</i>')
        +     fstatHTML('', '전체 계약', moneyText(t.total) + '<i>원</i>', t.chgCount ? '기본 + 추가공사' : '')
        +   '</div>'
        + '</section>'
        + '<section class="fincard">'
        +   '<div class="fin-head"><b>미수금</b><span class="ac-note">입금 예정일 순 · 누르면 입금일정</span></div>'
        +   dueHTML
        + '</section>'
        + (chgDueHTML
          ? '<section class="fincard">'
            +   '<div class="fin-head"><b>추가공사 미수금</b><span class="ac-note">서명 완료 · 입금 확인 전</span></div>'
            +   chgDueHTML
            + '</section>'
          : '');
    paintView(view, html);
  }

  /* ---------- v38.9 공정별 예상 원가 vs 실제 지출 ----------
     공정 이름을 열쇠로 예상 원가를 한 줄씩 적고, 이미 기록한 지출을 공정명으로 이어 붙여
     `예상 원가 | 실제 지출 | 차액`을 한 표에서 본다. 어느 공정에서 마진이 남고 초과되는지 바로 보인다.
     지출의 `공종/항목`(category)이 공정명과 같거나 한쪽이 다른 쪽을 품으면 그 공정에 붙는다. */
  function budgetKey(t){
    return String(t || '').replace(/[\s·ㆍ,.()\/\-]/g, '').toLowerCase();
  }
  function budgetMatchTask(tasks, category){
    var c = budgetKey(category);
    if (!c) return '';
    for (var i = 0; i < tasks.length; i++){
      var k = budgetKey(tasks[i]);
      if (!k) continue;
      if (c === k) return tasks[i];
    }
    for (var j = 0; j < tasks.length; j++){
      var k2 = budgetKey(tasks[j]);
      if (k2 && (c.indexOf(k2) >= 0 || k2.indexOf(c) >= 0)) return tasks[j];
    }
    return '';
  }
  function budgetPlan(site, fin){
    var tasks = [];
    var list = loadTasks(site.id);
    for (var i = 0; i < list.length; i++){
      var nm = String((list[i] && list[i].name) || '').trim();
      if (nm && tasks.indexOf(nm) < 0) tasks.push(nm);
    }
    var budget = fin.budgetByTask || {};
    var extra = [];
    for (var k in budget) if (has(budget, k) && tasks.indexOf(k) < 0) extra.push(k);
    extra.sort(function(a, b){ return a.localeCompare(b, 'ko'); });
    var names = tasks.concat(extra);
    var spend = {}, counts = {};
    var unlinked = 0, unlinkedCount = 0;
    for (var e = 0; e < fin.expenses.length; e++){
      var ex = fin.expenses[e] || {};
      /* v39.70 — AS 보수 비용은 공정 예상 원가가 아니라 아래 `AS 항목 지출 비용`에서 따로 본다. */
      if (isAsExpense(ex)) continue;
      var hit = budgetMatchTask(names, ex.category);
      var amt = Number(ex.supplyAmount) || 0;
      if (hit){ spend[hit] = (spend[hit] || 0) + amt; counts[hit] = (counts[hit] || 0) + 1; }
      else { unlinked += amt; unlinkedCount++; }
    }
    var rows = names.map(function(n){
      var b = Number(budget[n]) || 0;
      var a = Number(spend[n]) || 0;
      return { name: n, budget: b, actual: a, count: counts[n] || 0, extra: tasks.indexOf(n) < 0 };
    });
    var totalBudget = 0, totalActual = 0;
    for (var r = 0; r < rows.length; r++){ totalBudget += rows[r].budget; totalActual += rows[r].actual; }
    return { rows: rows, totalBudget: totalBudget, totalActual: totalActual + unlinked,
      unlinked: unlinked, unlinkedCount: unlinkedCount, matched: totalActual,
      expectMargin: fin.revenue - totalBudget, hasBudget: totalBudget > 0 };
  }
  function budgetRowHTML(r){
    var diff = r.budget - r.actual;
    var hasB = r.budget > 0;
    var cls = !hasB ? '' : (diff < 0 ? 'over' : 'room');
    return '<div class="brow' + (r.extra ? ' extra' : '') + '" data-brow="' + esc(r.name) + '">'
      + '<span class="bname">' + esc(r.name) + (r.extra ? '<em>직접</em>' : '') + '</span>'
      + '<label class="binput"><input data-budget="' + esc(r.name) + '" data-money="1" inputmode="numeric" autocomplete="off" value="'
      +   (r.budget ? esc(moneyText(r.budget)) : '') + '" placeholder="0"><i>원</i></label>'
      + '<span class="bact">' + (r.actual ? moneyText(r.actual) + '원' : '—') + (r.count ? '<em>' + r.count + '건</em>' : '') + '</span>'
      + '<span class="bdiff ' + cls + '">' + (!hasB ? '<em>예상 없음</em>' : (diff < 0 ? '초과 ' : '여유 ') + moneyText(Math.abs(diff)) + '원') + '</span>'
      + '</div>';
  }
  function budgetHTML(site, fin){
    var plan = budgetPlan(site, fin);
    var rowsHTML = plan.rows.length
      ? plan.rows.map(budgetRowHTML).join('')
      : '<p class="fin-empty">아직 공정이 없어요. 공정표에 공정을 먼저 넣으면 여기에 한 줄씩 생깁니다.</p>';
    if (plan.unlinkedCount){
      rowsHTML += '<div class="brow unlinked">'
        + '<span class="bname"><em class="u">미연결</em>공정명이 다른 지출</span>'
        + '<span class="binput"><span class="bnote">' + plan.unlinkedCount + '건 · 공정명을 맞추면 자동으로 붙습니다</span></span>'
        + '<span class="bact">' + moneyText(plan.unlinked) + '원</span>'
        + '<span class="bdiff"><em>—</em></span>'
        + '</div>';
    }
    return '<section class="fincard" id="finBudget">'
      + '<div class="fin-head"><b>공정별 예상 원가</b><span class="ac-note">실행예산 · 누르면 적고 나가면 저장</span></div>'
      + '<div class="fin-grid three">'
      +   fstatHTML('', '총 예상 원가', moneyText(plan.totalBudget) + '<i>원</i>')
      +   fstatHTML('', '현재 실제 지출', moneyText(plan.totalActual) + '<i>원</i>')
      +   fstatHTML(plan.hasBudget ? (plan.expectMargin >= 0 ? 'profit' : 'loss') : '', '예상 잔여 마진',
          plan.hasBudget ? moneyText(plan.expectMargin) + '<i>원</i>' : '—',
          plan.hasBudget ? '매출 ' + moneyText(fin.revenue) + '원 − 예상 원가' : '예상 원가를 적으면 계산됩니다')
      + '</div>'
      + '<div class="btable">'
      +   '<div class="bhead"><span>공정</span><span>예상 원가</span><span>실제 지출</span><span>차액</span></div>'
      +   rowsHTML
      + '</div>'
      + '<p class="fin-note">지출의 <b>공종/항목</b>이 공정명과 같으면 그 공정에 자동으로 붙습니다. 예: 공정 <b>철거</b> ↔ 지출 <b>철거</b>.'
      +   (fin.asCount ? ' AS 지출 비용 <b>' + moneyText(fin.asSpend) + '원</b>은 여기 넣지 않고 아래 AS 항목 지출 비용에서 따로 정리합니다.' : '')
      + '</p>'
      + '</section>';
  }
  var budgetTimer = null;
  function queueBudgetSave(name, value){
    var site = currentSite();
    if (!site) return;
    var fin = financeOf(site);
    var map = {};
    for (var k in fin.budgetByTask) if (has(fin.budgetByTask, k)) map[k] = Number(fin.budgetByTask[k]) || 0;
    var n = moneyValue(value);
    if (n) map[name] = n; else delete map[name];
    if (!site.finance) site.finance = { contractTotal: 0, expenses: [] };
    site.finance.budgetByTask = map;
    clearTimeout(budgetTimer);
    budgetTimer = setTimeout(function(){ saveBudgetQuiet(site, map); }, 600);
  }
  function saveBudgetQuiet(site, map){
    if (!state.canEdit || !site) return Promise.resolve();
    return apiPost({ action: 'save-budget', siteId: site.id, budgetByTask: map })
      .then(function(body){ if (body) applyServerState(body); refreshBudgetSummary(); })
      .catch(function(err){ toast((err && err.message) || '예상 원가를 저장하지 못했어요'); });
  }
  /* 값이 바뀌면 위 요약 3칸만 다시 계산한다(입력 중 화면을 갈아 끼우지 않게). */
  function refreshBudgetSummary(){
    var site = currentSite();
    var card = document.getElementById('finBudget');
    if (!site || !card) return;
    var fin = financeOf(site);
    var plan = budgetPlan(site, fin);
    /* 줄별 차액도 그 자리에서 다시 계산 — 입력 중 화면을 갈아 끼우지 않는다. */
    for (var ri = 0; ri < plan.rows.length; ri++){
      var r = plan.rows[ri];
      var row = card.querySelector('.brow[data-brow="' + (window.CSS && CSS.escape ? CSS.escape(r.name) : r.name) + '"]');
      if (!row) continue;
      var dcell = row.querySelector('.bdiff');
      if (!dcell) continue;
      var diff = r.budget - r.actual;
      var hasB = r.budget > 0;
      dcell.className = 'bdiff' + (!hasB ? '' : (diff < 0 ? ' over' : ' room'));
      dcell.innerHTML = !hasB ? '<em>예상 없음</em>' : ((diff < 0 ? '초과 ' : '여유 ') + moneyText(Math.abs(diff)) + '원');
      var acell = row.querySelector('.bact');
      if (acell) acell.innerHTML = (r.actual ? moneyText(r.actual) + '원' : '—') + (r.count ? '<em>' + r.count + '건</em>' : '');
    }
    var cells = card.querySelectorAll('.fin-grid.three .fstat');
    if (cells && cells.length >= 3){
      var vals = [moneyText(plan.totalBudget) + '<i>원</i>', moneyText(plan.totalActual) + '<i>원</i>',
        plan.hasBudget ? moneyText(plan.expectMargin) + '<i>원</i>' : '—'];
      var mins = ['', '', plan.hasBudget ? '매출 ' + moneyText(fin.revenue) + '원 − 예상 원가' : '예상 원가를 적으면 계산됩니다'];
      for (var ci = 0; ci < 3; ci++){
        var b = cells[ci].querySelector('b');
        if (b) b.innerHTML = vals[ci];
        var mi = cells[ci].querySelector('.mini');
        if (mi) mi.textContent = mins[ci];
      }
      cells[2].classList.toggle('profit', plan.hasBudget && plan.expectMargin >= 0);
      cells[2].classList.toggle('loss', plan.hasBudget && plan.expectMargin < 0);
    }
  }

  function renderFinanceView(view){
    var site = currentSite();
    var t = financeTotals();
    /* v38.6 — 손익정산 탭은 `이 현장` 손익만. 사업 전체 손익은 회사 관리 → 사업 전체 손익에서만 본다. */
    var html = '';
    if (!site){
      html += '<section class="fincard"><p class="fin-empty">아직 등록된 현장이 없어요.</p></section>';
    }

    if (site){
      var fin = financeOf(site);
      html += '<section class="fincard">'
        + '<div class="fin-head"><b>계약매출 · ' + esc(site.name) + '</b></div>'
        + '<form data-form="contract" data-site-id="' + esc(site.id) + '" novalidate>'
        +   '<label class="field"><span>총 계약금액 <em>입력하면 이 금액을 매출로 씀</em></span>'
        +     '<span class="moneywrap"><input name="contractTotal" inputmode="numeric" autocomplete="off" value="'
        +       (fin.contractTotal ? esc(moneyText(fin.contractTotal)) : '') + '" placeholder="비우면 자동"><em>원</em></span></label>'
        +   '<div class="ed-actions"><button type="submit" class="btn primary sm">저장</button>'
        +     (fin.contractTotal ? '<button type="button" class="btn ghost sm" data-act="contract-reset">자동으로 되돌리기</button>' : '')
        +   '</div>'
        + '</form>'
        + revenueBoxHTML({
            base: fin.baseRevenue, changeTotal: fin.changeTotal, changeCount: fin.changeCount, revenue: fin.revenue,
            items: approvedChangeItems(site),
            pendingCount: fin.changePendingCount, pendingTotal: fin.changePendingTotal, expected: fin.expectedRevenue
          })
        /* v39.76 — 현장별 목표 이윤율을 매출 바로 아래에 둔다(서버 저장 · 새로고침 유지). */
        + targetHTML(fin.revenue, fin.spend, getMarginPct('site', site.id), 'site', site.id)
        + '<p class="fin-note">기본 계약은 <b>' + (fin.revenueAuto ? '가계약금+착수금+중도금+잔금 자동 합계' : '직접 입력한 계약 총액') + '</b>입니다'
        +   ' · 가계약금·착수금·중도금·잔금 합계 <b>' + moneyText(fin.payTotal) + '원</b>은 공정표 탭의 <b>정산 · 계약서</b> 카드에서 입력합니다.</p>'
        + '</section>';

      /* v40.57 — 대표 지시(#40014): `공정별 예상 원가` 표는 화면에서 뺀다. 저장값(fin.budgetByTask)과
         budgetHTML() 은 그대로 두어 예전 데이터·복구가 깨지지 않게 한다.
         대신 계약매출·목표마진 바로 아래에서 지출을 바로 쓰고 바로 확인하게 한다. */
      var editingExp = null;
      if (state.finEdit && state.finEdit !== 'new'){
        for (var qi = 0; qi < fin.expenses.length; qi++){
          if (fin.expenses[qi].id === state.finEdit){ editingExp = fin.expenses[qi]; break; }
        }
      }
      html += '<section class="fincard" id="finWrite">'
        + '<div class="fin-head"><b>지출 쓰기</b><span class="ac-note">증빙을 고르면 입력칸이 바로 열립니다</span></div>'
        + '<div class="expadds top exps-adds">'
        +   '<button type="button" class="btn primary sm" data-act="exp-add" data-proof="tax">+ ' + esc(PROOF_LABEL.tax) + '</button>'
        +   '<button type="button" class="btn sm" data-act="exp-add" data-proof="withholding">+ ' + esc(PROOF_LABEL.withholding) + '</button>'
        +   '<button type="button" class="btn sm" data-act="exp-add" data-proof="simple">+ ' + esc(PROOF_LABEL.simple) + '</button>'
        +   '<button type="button" class="btn sm" data-act="exp-add" data-proof="card">+ ' + esc(PROOF_LABEL.card) + '</button>'
        + '</div>'
        + (state.finEdit ? expenseFormHTML(site, editingExp) : '<p class="fin-note fin-writehint">증빙 종류를 고르면 날짜 · 공종 · 금액 · 메모 · 영수증을 그 자리에서 적을 수 있어요.</p>')
        + '</section>';

      html += '<section class="fincard">'
        + '<div class="fin-head"><b>지출 요약</b><span class="ac-note">' + fin.expenses.length + '건 · 일반 ' + fin.genCount + ' · AS ' + fin.asCount + '</span></div>'
        + '<div class="fin-grid">'
        +   fstatHTML('', '총 지출 (세전)', moneyText(fin.spend) + '<i>원</i>')
        +   fstatHTML('', '부가세 포함 실지출', moneyText(fin.netPaid) + '<i>원</i>')
        +   fstatHTML('', '부가세 매입', moneyText(fin.vat) + '<i>원</i>')
        +   fstatHTML('', '원천세 납부', moneyText(fin.withholdingTax) + '<i>원</i>')
        + '</div>'
        /* v39.70 — 일반 공사 지출 · AS 항목 지출 비용 · 공사 순수익을 한 블록에서 */
        + spendSplitHTML(fin)
        + '<div class="proofgrid">' + proofCardsHTML(fin) + '</div>'
        /* v39.69 — 세금계산서 수취 확인 / 미수취 건수 */
        + taxSummaryHTML(fin)
        + '<div class="fin-grid two" style="margin-top:8px">'
        +   fstatHTML(fin.profit >= 0 ? 'profit' : 'loss', '최종 순수익', moneyText(fin.profit) + '<i>원</i>', 'AS 지출 차감 후')
        +   fstatHTML(fin.margin >= 0 ? 'profit' : 'loss', '마진율', pctText(fin.margin), '매출 ' + moneyText(fin.revenue) + '원 기준')
        + '</div>'
        + '</section>';

      html += '<section class="fincard">'
        + '<div class="fin-head"><b>지출 내역</b><span class="fin-sub">일반 공사 지출 ' + fin.genCount + '건</span>'
        +   '<button type="button" class="linkbtn" data-act="fin-csv" style="margin-left:auto">CSV 내려받기</button></div>'
        /* v39.76 — 손익정산에서는 지출을 직접 추가·편집하지 않는다. 작성·수정은 하단 바 `지출관리` 팝업에서.
           데이터는 같은 것을 쓰므로 이 화면의 합계·순이익·마진율·CSV에는 그대로 반영된다. */
        + '<div class="finreadonly"><span>지출은 위 <b>지출 쓰기</b>에서 바로 적고, 줄을 눌러 <b>수정·삭제</b>할 수 있어요.</span>'
        +   '<button type="button" class="btn ghost sm" data-act="exp-sheet-open">지출관리 크게 열기</button></div>';

      if (!fin.genExpenses.length){
        html += '<p class="fin-empty">아직 기록한 일반 지출이 없어요. 위 <b>지출 쓰기</b>에서 첫 장을 남겨 보세요.</p>';
      } else {
        for (var r = 0; r < fin.genExpenses.length; r++) html += expenseRowHTML(fin.genExpenses[r]);
      }

      html += '<div class="fin-tbl">'
        + '<span class="fin-total">일반 합계 <b>' + moneyText(fin.genSpend) + '원</b> (세전) · 실지출 <b>' + moneyText(fin.genNetPaid) + '원</b></span>'
        + '<span class="grow" style="flex:1 1 auto"></span>'
        + '</div>'
        + '</section>';

      /* v39.70 — AS 항목 지출 비용은 일반 공사 지출과 섞지 않고 별도 카드로 모은다. */
      html += asExpenseCardHTML(site, fin);
    }

    /* v38.2 — 사업 전체 손익은 `회사 관리 → 사업 전체 손익`으로 옮겼다(이 탭은 현장별 손익만). */
    paintView(view, html);

    if (state.expFocus){
      state.expFocus = false;
      var fm = view.querySelector('.expform');
      if (fm && fm.scrollIntoView) fm.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
  }

  async function saveExpense(form){
    if (!state.canEdit || !form) return;
    var site = currentSite();
    if (!site) return;
    var expense = readExpenseForm(form);
    if (!expense.amountInput){
      toast('지출 금액을 입력해 주세요', 'err');
      if (form.elements.amountInput) form.elements.amountInput.focus();
      return;
    }
    var editing = !!expense.id;
    /* v39.92 — 같은 내용으로 다시 누르면 같은 id(연결 끊김 뒤 재시도 때 지출 두 번 기록 방지). */
    if (!expense.id) expense.id = retryId('exp', [site.id, expense, (state.expFiles || []).length]);
    var btn = form.querySelector('button[type="submit"]');
    if (btn){ btn.disabled = true; btn.textContent = '저장 중…'; }
    /* 영수증은 선택 — 고른 사진만 먼저 올리고 id 를 지출에 붙인다. */
    var receipts = (state.expReceipts || []).slice(0, 5);
    try {
      for (var fi = 0; fi < (state.expFiles || []).length && receipts.length < 5; fi++){
        toast('영수증 올리는 중… ' + (fi + 1) + '/' + state.expFiles.length, null, 20000);
        var dataUrl = await compressImage(state.expFiles[fi].file, 1280, 0.78);
        var up = await apiPost({ action: 'upload-as-photo', siteId: site.id, data: dataUrl });
        if (up && up.id) receipts.push(up.id);
      }
    } catch(err){
      if (btn){ btn.disabled = false; btn.textContent = editing ? '수정 저장' : '지출 기록'; }
      toast(err.message || '영수증 사진을 올리지 못했어요', 'err', 4200);
      return;
    }
    expense.receipts = receipts;
    var body = await mutate({ action: editing ? 'update-expense' : 'add-expense', siteId: site.id, expense: expense });
    if (btn){ btn.disabled = false; btn.textContent = editing ? '수정 저장' : '지출 기록'; }
    if (body){
      if (!editing) retryIdDone('exp');
      state.finEdit = null;
      state.finProof = null;
      state.confirmDelExpense = null;
      clearExpFiles();
      state.expReceipts = [];
      render();
      /* v39.76 — 지출관리 팝업에서 저장했으면 맨 위 요약·목록부터 보이게 올린다. */
      if (state.expSheetOpen){
        var expBody = document.getElementById('expSheetBody');
        if (expBody) expBody.scrollTop = 0;
      }
      toast(editing ? '지출 내역을 수정했어요' : '지출을 기록했어요');
    }
  }

  async function deleteExpense(id){
    var site = currentSite();
    if (!site || !state.canEdit || !id) return;
    var body = await mutate({ action: 'delete-expense', siteId: site.id, expenseId: id });
    state.confirmDelExpense = null;
    if (state.finEdit === id) state.finEdit = null;
    render();
    if (state.expSheetOpen){
      var delBody = document.getElementById('expSheetBody');
      if (delBody) delBody.scrollTop = 0;
    }
    if (body) toast('지출 내역을 지웠어요');
  }

  async function saveContractTotal(value){
    var site = currentSite();
    if (!site || !state.canEdit) return;
    var n = moneyValue(value);
    var body = await mutate({ action: 'set-contract-total', siteId: site.id, contractTotal: n });
    if (body){
      render();
      toast(n ? '총 계약금액을 저장했어요' : '가계약금+착수금+중도금+잔금 합계로 돌아갔어요');
    }
  }

  /* v39.69 — 설정: 회사 입금 계좌 저장(관리자만). 성공하면 창을 그대로 두고 입력값·안내만 맞춘다. */
  async function saveCompanyBank(form){
    if (!state.canEdit || !form) return;
    var val = function(n){ return form.elements[n] ? String(form.elements[n].value || '').trim() : ''; };
    var payload = {
      bankName: val('bankName').slice(0, 40),
      accountNo: val('accountNo').replace(/\s+/g, '').slice(0, 40),
      accountHolder: val('accountHolder').slice(0, 40)
    };
    var btn = form.querySelector('button[type="submit"]');
    var note = form.querySelector('.bank-note');
    if (btn){ btn.disabled = true; btn.textContent = '저장 중…'; }
    try {
      var body = await apiPost({ action: 'save-company-bank', companyBank: payload });
      if (!body || body.ok === false) throw new Error((body && body.error) || '계좌를 저장하지 못했어요');
      var saved = body.companyBank || payload;
      state.companyBank = {
        bankName: typeof saved.bankName === 'string' ? saved.bankName : '',
        accountNo: typeof saved.accountNo === 'string' ? saved.accountNo : '',
        accountHolder: typeof saved.accountHolder === 'string' ? saved.accountHolder : ''
      };
      if (form.elements.bankName) form.elements.bankName.value = state.companyBank.bankName;
      if (form.elements.accountNo) form.elements.accountNo.value = state.companyBank.accountNo;
      if (form.elements.accountHolder) form.elements.accountHolder.value = state.companyBank.accountHolder;
      if (note) note.textContent = (state.companyBank.bankName || state.companyBank.accountNo)
        ? '저장했어요 · 입금 안내에 바로 반영됩니다'
        : '계좌를 넣으면 안내 문구에 자동으로 들어갑니다';
      toast('회사 입금 계좌를 저장했어요');
    } catch(err){
      toast((err && err.message) || '계좌를 저장하지 못했어요', 'err', 4200);
    } finally {
      if (btn && btn.isConnected){ btn.disabled = false; btn.textContent = '저장'; }
    }
  }

  function csvCell(v){
    var s = String(v == null ? '' : v);
    return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }

  /* 엑셀에서 바로 열리는 손익정산 CSV 문자열 — UTF-8 BOM + CRLF (내려받기·ZIP 백업 공용) */
  function financeCsvText(site){
    var fin = financeOf(site);
    var list = fin.expenses.slice().sort(function(a, b){
      var da = String(a.date || ''), db = String(b.date || '');
      if (da !== db) return da < db ? -1 : 1;
      return String(a.createdAt || '') < String(b.createdAt || '') ? -1 : 1;
    });
    var head = ['구분', '날짜', '증빙구분', '세금계산서 수취', '공종/항목', '업체/작업자', '입력금액', '부가세포함', '공급가(세전)', '부가세', '원천세', '실지출', '메모'];
    var rows = [head.map(csvCell).join(',')];
    var tot = { input: 0, supply: 0, vat: 0, wh: 0, net: 0 };
    var totG = { input: 0, supply: 0, vat: 0, wh: 0, net: 0 };
    var totA = { input: 0, supply: 0, vat: 0, wh: 0, net: 0 };
    for (var i = 0; i < list.length; i++){
      var e = list[i] || {};
      var vat = e.proofType === 'tax' ? (Number(e.taxAmount) || 0) : 0;
      var wh = e.proofType === 'withholding' ? (Number(e.taxAmount) || 0) : 0;
      var row = {
        input: Number(e.amountInput) || 0,
        supply: Number(e.supplyAmount) || 0,
        vat: vat,
        wh: wh,
        net: Number(e.netPaid) || 0
      };
      var isAsRow = isAsExpense(e);
      var bucketSum = isAsRow ? totA : totG;
      tot.input += row.input; tot.supply += row.supply; tot.vat += row.vat; tot.wh += row.wh; tot.net += row.net;
      bucketSum.input += row.input; bucketSum.supply += row.supply; bucketSum.vat += row.vat; bucketSum.wh += row.wh; bucketSum.net += row.net;
      rows.push([
        isAsRow ? 'AS 지출' : '일반 지출',
        e.date || '',
        PROOF_LABEL[e.proofType] || e.proofType || '',
        e.proofType === 'tax' ? taxStatusLabel(e.taxStatus) : '',
        e.category || '',
        e.vendor || '',
        String(row.input),
        (e.proofType === 'tax' && e.vatIncluded ? '포함' : '별도'),
        String(row.supply),
        String(row.vat),
        String(row.wh),
        String(row.net),
        e.memo || ''
      ].map(csvCell).join(','));
    }
    rows.push('');
    /* 일반 / AS 를 각각 합계 내고, 마지막에 둘을 더한 전체 합계 */
    rows.push(['합계 (일반 지출)', '', '', '', '', '', String(totG.input), '', String(totG.supply), String(totG.vat), String(totG.wh), String(totG.net), ''].map(csvCell).join(','));
    rows.push(['합계 (AS 지출)', '', '', '', '', '', String(totA.input), '', String(totA.supply), String(totA.vat), String(totA.wh), String(totA.net), ''].map(csvCell).join(','));
    rows.push(['합계 (전체)', '', '', '', '', '', String(tot.input), '', String(tot.supply), String(tot.vat), String(tot.wh), String(tot.net), ''].map(csvCell).join(','));
    rows.push('');
    rows.push(['추가공사·변경', '등록일', '항목', '상세', '금액', '부가세', '상태', '서명자', '합의일시'].map(csvCell).join(','));
    var chgs = changesOf(site);
    for (var c = 0; c < chgs.length; c++){
      var ch = chgs[c];
      rows.push([
        '추가공사', ch.date || '', ch.title || '', ch.detail || '', String(Number(ch.amount) || 0),
        (ch.vatIncluded !== false ? '포함' : '별도'),
        (ch.approved ? '합의 완료' : '고객 확인 대기'), ch.approvedBy || '', ch.approvedAt || ''
      ].map(csvCell).join(','));
    }
    rows.push(['추가공사 합계(합의)', String(fin.changeTotal), fin.changeCount + '건'].map(csvCell).join(','));
    rows.push('');
    rows.push(['정산 항목', '입금 예정일', '금액', '입금 여부', '메모'].map(csvCell).join(','));
    var csvPayRows = payRows(sitePayments(site));
    for (var q = 0; q < csvPayRows.length; q++){
      var pi = csvPayRows[q].item || {};
      rows.push([
        csvPayRows[q].label, pi.date || '', String(Number(pi.amount) || 0),
        pi.paid ? '입금 완료' : (Number(pi.amount) ? '미입금' : '-'), pi.memo || ''
      ].map(csvCell).join(','));
    }
    rows.push(['정산 합계', '', String(fin.payTotal), '', ''].map(csvCell).join(','));
    rows.push('');
    rows.push(['계약매출', String(fin.revenue), fin.revenueAuto ? '가계약금+착수금+중도금+잔금 자동 + 추가공사' : '총 계약금액 직접 입력 + 추가공사'].map(csvCell).join(','));
    rows.push(['기본 계약매출', String(fin.baseRevenue), '추가공사 합의', String(fin.changeTotal)].map(csvCell).join(','));
    rows.push(['지출(세전)', String(fin.spend), '일반 지출', String(fin.genSpend), 'AS 지출', String(fin.asSpend),
      '건수', (fin.genCount || 0) + '건 일반 / ' + (fin.asCount || 0) + '건 AS'].map(csvCell).join(','));
    rows.push(['공사 순수익(AS 제외)', String(fin.profitExAs), '최종 순수익(AS 차감 후)', String(fin.profit), '마진율', pctText(fin.margin)].map(csvCell).join(','));
    /* 목표 마진은 화면의 `목표 마진율 설정` 값(기본 20%)을 그대로 쓴다 — 20%로 고정하지 않는다. */
    var csvPct = getMarginPct('site', site.id);
    var csvGoal = Math.round(fin.revenue * (csvPct / 100));
    var csvLimit = Math.round(fin.revenue * ((100 - csvPct) / 100));
    var csvRoom = csvLimit - fin.spend;
    rows.push(['목표 마진 ' + csvPct + '%', String(csvGoal), '목표 지출 한도(' + (Math.round((100 - csvPct) * 10) / 10) + '%)', String(csvLimit),
      (csvRoom < 0 ? '한도 초과' : '지출 여유'), String(Math.abs(csvRoom))].map(csvCell).join(','));
    return '\ufeff' + rows.join('\r\n') + '\r\n';
  }

  function exportFinanceCsv(){
    var site = currentSite();
    if (!site){ toast('먼저 현장을 선택해 주세요'); return; }
    triggerDownload(new Blob([financeCsvText(site)], { type: 'text/csv;charset=utf-8' }),
      '손익정산_' + zipSafeName(site.name, '현장') + '_' + todayStr() + '.csv');
    toast('지출 내역 CSV를 내려받았어요');
  }

  /* ================= mutations ================= */
  function withToken(payload){
    var out = { token: state.token };
    for (var k in payload){
      if (has(payload, k)) out[k] = payload[k];
    }
    return out;
  }

  /* v40.05 — 날짜가 바뀌었거나 새 공정이 들어왔을 때만 날짜순으로 다시 세운다.
     사진·메모·담당만 고친 저장은 지금 순서(손으로 옮긴 순서 포함)를 그대로 둔다. */
  function tasksDatesChanged(siteId, next){
    var cur = (typeof loadTasks === 'function' && siteId) ? (loadTasks(siteId) || []) : [];
    var by = {};
    for (var i = 0; i < cur.length; i++) if (cur[i] && cur[i].id) by[cur[i].id] = cur[i];
    for (var j = 0; j < next.length; j++){
      var t = next[j] || {}, o = by[t.id];
      if (!o) return true;
      if (String(o.start || '') !== String(t.start || '') || String(o.end || '') !== String(t.end || '')) return true;
    }
    return false;
  }
  async function mutate(payload, okMsg){
    if (!state.canEdit) return null;
    /* 공정 저장에는 표시(주석)를 싣지 않는다 — 서버가 기존 값을 그대로 지킨다. */
    if (payload && payload.action === 'save-tasks' && Array.isArray(payload.tasks)){
      /* v40.05 — 공정 순서는 날짜를 따라 자동으로: 어디서 저장하든(수정 · 추가 · 오늘부터 다시 잡기 · 아래에 추가 ·
         복사 · 빠른 추가 · 간트 날짜 변경 등) 시작일 → 종료일 순으로 다시 세운다.
         손으로 옮긴 순서(▲▼ · 끌어서 놓기)만 keepOrder 로 그대로 둔다. */
      var keep = !!payload.keepOrder;
      payload = Object.assign({}, payload);
      delete payload.keepOrder;
      if (!keep && typeof sortTasksByDate === 'function' && tasksDatesChanged(payload.siteId, payload.tasks)) payload.tasks = sortTasksByDate(payload.tasks);
      payload = Object.assign({}, payload, { tasks: payload.tasks.map(function(t){
        var c = Object.assign({}, t);
        delete c.annotations;
        return c;
      }) });
    }
    /* 저장을 시작하면 미뤄 두었던 옛 화면 상태는 버린다 — 저장 뒤에 옛 목록이 되살아나는 일을 막는다. */
    state.pendingServerState = null;
    state.pendingRefresh = false;
    state.saving++;
    renderSync();
    try {
      var body = await apiPost(withToken(payload));
      state.saving--;
      applyServerState(body);
      render();
      if (okMsg) toast(okMsg);
      return body;
    } catch(err){
      state.saving--;
      if (err.code === 'unauthorized'){
        clearToken();
        state.canEdit = false;
        state.loginError = '편집 권한이 만료됐어요. 비밀번호를 다시 넣어 주세요.';
        render();
        openLogin();
        return null;
      }
      /* 회선이 끊겼거나 서버가 늦었을 때 — 같은 내용을 그대로 한 번 더 보낼 수 있게 버튼을 준다. */
      var retry = (err.code === 'network' || err.code === 'timeout')
        ? { label: '다시 시도', fn: function(){ mutate(payload, okMsg); } }
        : null;
      toast(err.message || '저장하지 못했어요', retry);
      render();
      resync();
      return null;
    }
  }

  async function resync(){
    try {
      var body = await apiGet();
      applyServerState(body);
      render();
    } catch(e){}
  }

  function findTask(list, id){
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return i;
    return -1;
  }

  async function toggleTask(id){
    var site = currentSite();
    if (!site || !state.canEdit) return;
    var tasks = loadTasks(site.id);
    var idx = findTask(tasks, id);
    if (idx < 0) return;
    var name = tasks[idx].name;
    var next = !tasks[idx].done;

    tasks[idx].done = next;
    tasks[idx].doneAt = next ? nowIso() : null;
    render();
    if (navigator.vibrate) { try { navigator.vibrate(8); } catch(e){} }

    var body = await mutate({ action: 'toggle-task', siteId: site.id, taskId: id, done: next }, null);
    if (!body) return;

    var fresh = currentSite();
    var freshTasks = fresh ? loadTasks(fresh.id) : [];
    var st = fresh ? stats(fresh, freshTasks) : { pct: 0 };
    if (next){
      toast(name + ' 완료 · ' + st.pct + '%', {
        label: '되돌리기',
        fn: function(){ toggleTask(id); }
      });
    } else {
      toast(name + ' 완료를 취소했어요');
    }
  }

  async function addTask(){
    var site = currentSite();
    if (!site || !state.canEdit) return;
    /* 홈·다른 탭에서 `공정 추가`를 눌러도 공정표 화면으로 넘어간 뒤 새 공정 편집기를 연다. */
    if (state.tab !== 'schedule' || normSubTab(state.subTab) !== 'tasks'){
      state.tab = 'schedule';
      state.subTab = 'tasks';
      state.filter = 'all';
      persistFilter();
      render();
      window.scrollTo({ top: 0 });
    }
    var base = todayStr();
    if (toDate(site.start) && toDate(base) < toDate(site.start)) base = site.start;
    if (toDate(site.end) && toDate(base) > toDate(site.end)) base = site.end;
    /* v38.13 — 새 공정은 하루짜리로 시작하고, 날짜는 지금 바로 고칠 수 있게 편집기가 열린다. */
    var end = base;

    var task = {
      id: uid('t'), name: '새 공정', start: base, end: end,
      assignee: '', memo: '', photos: [], workOrders: [], woPublic: true, tags: {},
      done: false, doneAt: null
    };
    /* v39.80 — 새 공정도 날짜 순서 자리에 들어간다. */
    var next = sortTasksByDate(loadTasks(site.id).concat([task]));

    state.filter = 'all';
    state.editingTask = null;
    state.confirmDeleteTask = null;
    state.confirmDeleteSite = false;
    persistFilter();

    var body = await mutate({ action: 'save-tasks', siteId: site.id, tasks: next }, null);
    if (!body) return;
    state.editingTask = task.id;
    state.newTaskId = task.id;   /* v40.08 — 공정 팝업 제목 `신규 공정 등록` · 저장 뒤 `등록되었습니다` 팝업 */
    state.focusEditor = true;
    render();
  }

  async function saveTaskFromForm(form){
    var site = currentSite();
    if (!site || !state.canEdit) return;
    cancelMemoSave();
    var id = form.getAttribute('data-id');
    var list = loadTasks(site.id);
    var idx = findTask(list, id);
    if (idx < 0) return;

    var name = form.elements.name.value.trim().slice(0, 80);
    var start = form.elements.start.value || todayStr();
    var end = form.elements.end.value || start;
    /* v38.13 — 공정명·날짜·담당·메모를 이 폼에서 한 번에 고친다. 주소록·사진 등 나머지는 그대로 살린다. */
    var assignee = String(list[idx].assignee || '');
    var val = function(field, fallback){
      return form.elements[field] ? String(form.elements[field].value || '') : String(fallback || '');
    };
    var workerName = val('workerName', list[idx].workerName).replace(/\s+/g, ' ').trim().slice(0, 40);
    var workerTitle = val('workerTitle', list[idx].workerTitle).replace(/\s+/g, ' ').trim().slice(0, 20);
    var workerPhone = val('workerPhone', list[idx].workerPhone).replace(/\s+/g, ' ').trim().slice(0, 30);
    var supplierName = val('supplierName', list[idx].supplierName).replace(/\s+/g, ' ').trim().slice(0, 40);
    var supplierTitle = val('supplierTitle', list[idx].supplierTitle).replace(/\s+/g, ' ').trim().slice(0, 20);
    var supplierPhone = val('supplierPhone', list[idx].supplierPhone).replace(/\s+/g, ' ').trim().slice(0, 30);
    var memo = val('memo', list[idx].memo).trim().slice(0, 500);
    var errEl = form.querySelector('.err');

    if (!name){
      if (errEl){ errEl.textContent = '공정명을 입력해 주세요.'; errEl.hidden = false; }
      form.elements.name.focus();
      return;
    }

    var prevWorker = String(list[idx].workerName || '').trim();
    var fixed = false;
    if (end < start){ end = start; fixed = true; }

    var next = list.slice();
    next[idx] = {
      id: next[idx].id, name: name, start: start, end: end,
      assignee: assignee, workerName: workerName, workerTitle: workerTitle, workerPhone: workerPhone,
      supplierName: supplierName, supplierTitle: supplierTitle, supplierPhone: supplierPhone, memo: memo,
      photos: Array.isArray(next[idx].photos) ? next[idx].photos.slice() : [],
      workOrders: Array.isArray(next[idx].workOrders) ? next[idx].workOrders.slice() : [],
      woPublic: next[idx].woPublic !== false,
      workOrderMemo: String(next[idx].workOrderMemo || '').slice(0, 1500),
      tags: (next[idx].tags && typeof next[idx].tags === 'object') ? next[idx].tags : {},
      done: !!next[idx].done, doneAt: next[idx].doneAt || null
    };

    /* v39.80 — 날짜를 고쳐 저장하면 시작일 순서로 다시 정렬해 번호도 따라 바뀐다. */
    next = sortTasksByDate(next);
    var body = await mutate({ action: 'save-tasks', siteId: site.id, tasks: next }, null);
    if (!body) return;
    var wasNew = state.newTaskId === id;
    state.newTaskId = null;
    state.editingTask = null;
    state.confirmDeleteTask = null;
    if (wasNew && typeof taskSheetMode === 'function' && taskSheetMode()) state.taskDone = { name: name, start: start, end: end };
    render();
    /* 새로 적은 업체명은 `자주 쓰는 담당`에 바로 올린다(다음부터 칩으로 채운다). */
    if (workerName && workerName !== prevWorker) rememberVendor(workerName);
    if (!(wasNew && state.taskDone)) toast(fixed ? '종료일을 시작일에 맞춰 저장했어요' : '공정을 저장했어요');
  }

  /* v38.14 — 지연된 공정을 오늘부터 다시 잡는다. 기간(일수)은 그대로 두고 날짜만 오늘로 옮긴다. */
  async function rescheduleTask(id){
    var site = currentSite();
    if (!site || !state.canEdit) return;
    var tasks = loadTasks(site.id).slice();
    var idx = findTask(tasks, id);
    if (idx < 0) return;
    var t = tasks[idx];
    var dur = Math.max(1, durDays(t.start || todayStr(), t.end || t.start || todayStr()));
    var start = todayStr();
    if (toDate(site.start) && toDate(start) < toDate(site.start)) start = site.start;
    if (toDate(site.end) && toDate(start) > toDate(site.end)) start = site.end;
    var end = addDays(start, dur - 1);
    if (toDate(site.end) && toDate(end) > toDate(site.end)) end = site.end;
    if (end < start) end = start;
    tasks[idx] = Object.assign({}, t, { start: start, end: end });
    var body = await mutate({ action: 'save-tasks', siteId: site.id, tasks: tasks }, null);
    if (!body) return;
    /* 지연만 보고 있었다면, 옮긴 공정이 목록에서 사라진 것처럼 보이지 않게 전체로 돌아간다. */
    if (state.filter !== 'all'){ state.filter = 'all'; persistFilter(); }
    render();
    jumpInView(id);
    toast('오늘부터 ' + dur + '일로 다시 잡았어요');
  }

  /* v40.07 — 날짜 미루기: 시작·종료일을 함께 N일 뒤로(기간 그대로). 날짜가 없으면 오늘부터 N일 뒤. */
  async function shiftTask(id, days){
    var site = currentSite();
    if (!site || !state.canEdit) return;
    days = Math.max(1, Math.min(60, Number(days) || 1));
    var tasks = loadTasks(site.id).slice();
    var idx = findTask(tasks, id);
    if (idx < 0) return;
    var t = tasks[idx];
    var s0 = t.start || t.end || todayStr();
    var e0 = t.end || t.start || todayStr();
    tasks[idx] = Object.assign({}, t, { start: addDays(s0, days), end: addDays(e0, days) });
    var body = await mutate({ action: 'save-tasks', siteId: site.id, tasks: tasks }, null);
    if (!body) return;
    render();
    jumpInView(id);
    toast((t.name || '공정') + ' · ' + (days === 7 ? '1주' : days + '일') + ' 미뤘어요');
  }

  /* v38.13 — 위/아래로 한 칸 옮기기. 편집기를 열어 둔 채로 옮기면 그 편집기를 그대로 유지한다. */
  async function moveTask(id, dir){
    var site = currentSite();
    if (!site || !state.canEdit) return;
    var tasks = loadTasks(site.id).slice();
    var idx = findTask(tasks, id);
    var to = idx + dir;
    if (idx < 0 || to < 0 || to >= tasks.length) return;
    var tmp = tasks[idx];
    tasks[idx] = tasks[to];
    tasks[to] = tmp;
    var body = await mutate({ action: 'save-tasks', siteId: site.id, tasks: tasks, keepOrder: true }, null);
    if (!body) return;
    toast(dir < 0 ? '공정을 한 칸 위로 옮겼어요' : '공정을 한 칸 아래로 옮겼어요');
  }

  /* 공정 행에서 바로 ↑↓ — 편집기를 열지 않고 순서만 저장 */
  async function moveTaskQuick(id, dir){
    var site = currentSite();
    if (!site || !state.canEdit) return;
    var tasks = loadTasks(site.id).slice();
    var idx = findTask(tasks, id);
    var to = idx + dir;
    if (idx < 0 || to < 0 || to >= tasks.length) return;
    var tmp = tasks[idx];
    tasks[idx] = tasks[to];
    tasks[to] = tmp;
    var body = await mutate({ action: 'save-tasks', siteId: site.id, tasks: tasks, keepOrder: true }, null);
    if (!body) return;
    state.quickDel = null;
    render();
    toast('공정 순서를 옮겼어요');
  }

  /* 공정 바로 아래에 새 공정을 끼워 넣고 편집기를 연다.
     v38.13 — 날짜는 직전 공정 다음 날(이미 지났으면 오늘)로 잡고, 하루짜리로 시작한다. */
  async function insertTaskAfter(id){
    var site = currentSite();
    if (!site || !state.canEdit) return;
    var tasks = loadTasks(site.id).slice();
    var idx = findTask(tasks, id);
    if (idx < 0) idx = tasks.length - 1;
    var src = tasks[idx] || {};
    var base = toDate(src.end) ? addDays(src.end, 1) : todayStr();
    if (toDate(base) && toDate(base) < toDate(todayStr())) base = todayStr();
    if (toDate(site.start) && toDate(base) < toDate(site.start)) base = site.start;
    if (toDate(site.end) && toDate(base) > toDate(site.end)) base = site.end;
    var task = {
      id: uid('t'), name: '새 공정', start: base, end: base,
      assignee: '', memo: '', photos: [], workOrders: [], woPublic: true, tags: {},
      done: false, doneAt: null
    };
    tasks.splice(idx + 1, 0, task);
    var body = await mutate({ action: 'save-tasks', siteId: site.id, tasks: tasks }, null);
    if (!body) return;
    state.editingTask = task.id;
    state.focusEditor = true;
    render();
    toast('공정을 끼워 넣었어요 · 이름을 적어 주세요');
  }

  /* v38.13 — 기존 공정 복사: 날짜·공정명·담당·메모를 그대로 이어받고 새 id 를 준다.
     사진·작업지시서·주석은 복사하지 않는다(같은 사진이 두 공정에 겹치지 않게). */
  async function copyTask(id, openEditor){
    var site = currentSite();
    if (!site || !state.canEdit) return;
    var tasks = loadTasks(site.id).slice();
    var idx = findTask(tasks, id);
    if (idx < 0) return;
    var src = tasks[idx] || {};
    var base = toDate(src.start) ? src.start : todayStr();
    var task = {
      id: uid('t'), name: String(src.name || '새 공정'),
      start: base, end: toDate(src.end) ? src.end : base,
      assignee: String(src.assignee || ''),
      workerName: String(src.workerName || ''), workerTitle: String(src.workerTitle || ''), workerPhone: String(src.workerPhone || ''),
      memo: String(src.memo || ''),
      photos: [], workOrders: [], woPublic: src.woPublic !== false, tags: {},
      done: false, doneAt: null
    };
    tasks.splice(idx + 1, 0, task);
    state.editingTask = openEditor ? task.id : null;
    state.focusEditor = !!openEditor;
    state.confirmDeleteTask = null;
    var body = await mutate({ action: 'save-tasks', siteId: site.id, tasks: tasks }, null);
    if (!body) return;
    toast('공정을 복사했어요 · 날짜와 이름만 확인해 주세요');
  }

  /* v38.13 — 공정명 칩을 누르면 그 이름으로 바로 하나 추가한다(지난번 같은 공정의 담당을 이어받는다). */
  async function quickAddTask(name){
    var site = currentSite();
    if (!site || !state.canEdit) return;
    var nm = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 80);
    if (!nm) return;
    var tasks = loadTasks(site.id).slice();
    var last = tasks.length ? tasks[tasks.length - 1] : null;
    var same = null;
    for (var i = tasks.length - 1; i >= 0; i--){
      if (String((tasks[i] || {}).name || '').trim() === nm){ same = tasks[i]; break; }
    }
    var base = (last && toDate(last.end)) ? addDays(last.end, 1) : todayStr();
    if (toDate(base) && toDate(base) < toDate(todayStr())) base = todayStr();
    if (toDate(site.start) && toDate(base) < toDate(site.start)) base = site.start;
    if (toDate(site.end) && toDate(base) > toDate(site.end)) base = site.end;
    var task = {
      id: uid('t'), name: nm, start: base, end: base,
      assignee: '', memo: '', photos: [], workOrders: [], woPublic: true, tags: {},
      done: false, doneAt: null
    };
    if (same){
      task.workerName = String(same.workerName || '');
      task.workerTitle = String(same.workerTitle || '');
      task.workerPhone = String(same.workerPhone || '');
    }
    tasks.push(task);
    state.filter = 'all';
    persistFilter();
    state.editingTask = task.id;
    var body = await mutate({ action: 'save-tasks', siteId: site.id, tasks: tasks }, null);
    if (!body) return;
    state.editingTask = task.id;
    render();
    setTimeout(function(){
      var ed = document.querySelector('.editor[data-id="' + task.id + '"]');
      if (ed && ed.scrollIntoView) ed.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 40);
  }

  /* ================= 공정 순서 — 350ms 꾹 누른 뒤 드래그 ================= */
  var TASK_PRESS_MS = 350;
  var taskPress = null, taskPressTimer = null;

  function clearTaskPress(){
    if (taskPressTimer){ clearTimeout(taskPressTimer); taskPressTimer = null; }
    taskPress = null;
  }

  function beginTaskDrag(card, id, touch){
    if (!card || !id) return;
    state.taskDrag = { id: id, touch: !!touch, overId: null, lastX: 0, lastY: 0 };
    state.suppressTaskClick = true;
    card.classList.add('drag-on');
    try { if (navigator.vibrate) navigator.vibrate(12); } catch(err){}
    setTimeout(function(){ state.suppressTaskClick = false; }, 900);
  }

  function startTaskPress(e, touch){
    if (!state.canEdit || PARTNER_MODE || CLIENT_MODE || state.editingTask) return;
    var card = e.target && e.target.closest ? e.target.closest('#view .task') : null;
    if (!card) return;
    if (e.target.closest('button,a,input,textarea,select')) return;
    var id = card.getAttribute('data-id');
    if (!id) return;
    var pt = touch ? ((e.touches && e.touches[0]) || null) : e;
    if (!pt) return;
    clearTaskPress();
    taskPress = { id: id, card: card, x: pt.clientX, y: pt.clientY, touch: !!touch };
    taskPressTimer = setTimeout(function(){
      if (!taskPress) return;
      var p = taskPress;
      taskPressTimer = null;
      taskPress = null;
      beginTaskDrag(p.card, p.id, p.touch);
    }, TASK_PRESS_MS);
  }

  function taskDragHighlight(x, y, target){
    var cards = document.querySelectorAll('#view .task');
    var over = null;
    for (var i = 0; i < cards.length; i++){
      var r = cards[i].getBoundingClientRect();
      if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom){ over = cards[i]; break; }
    }
    if (!over && target && target.closest) over = target.closest('#view .task');
    for (var j = 0; j < cards.length; j++) cards[j].classList.toggle('drop-on', !!over && cards[j] === over);
    if (state.taskDrag){
      state.taskDrag.overId = over ? over.getAttribute('data-id') : null;
      state.taskDrag.lastX = x;
      state.taskDrag.lastY = y;
    }
  }

  function finishTaskDrag(x, y){
    var dragging = state.taskDrag;
    clearTaskPress();
    if (!dragging) return;
    state.taskDrag = null;
    var cards = document.querySelectorAll('#view .task');
    for (var i = 0; i < cards.length; i++) cards[i].classList.remove('drag-on', 'drop-on');
    var over = null;
    try { over = document.elementFromPoint ? document.elementFromPoint(x, y) : null; } catch(err){ over = null; }
    var target = over && over.closest ? over.closest('#view .task') : null;
    if (!target && dragging.overId){
      for (var k = 0; k < cards.length; k++){
        if (cards[k].getAttribute('data-id') === dragging.overId){ target = cards[k]; break; }
      }
    }
    if (!target) return;
    var targetId = target.getAttribute('data-id');
    if (!targetId || targetId === dragging.id) return;
    var rect = target.getBoundingClientRect();
    dropTaskAt(dragging.id, targetId, y < rect.top + rect.height / 2);
  }

  function taskPressDown(e){
    if (e.pointerType === 'touch') return;   /* 손가락은 touch 이벤트로 */
    startTaskPress(e, false);
  }

  function taskPressMove(e){
    if (e.pointerType === 'touch') return;
    if (!taskPress && !state.taskDrag) return;
    if (taskPress && !state.taskDrag){
      if (Math.abs(e.clientX - taskPress.x) > 12 || Math.abs(e.clientY - taskPress.y) > 12) clearTaskPress();
      return;
    }
    if (!state.taskDrag) return;
    if (e.cancelable) e.preventDefault();
    taskDragHighlight(e.clientX, e.clientY, e.target);
  }

  function taskPressUp(e){
    if (e.pointerType === 'touch') return;
    if (state.taskDrag && state.taskDrag.touch) return;
    if (!state.taskDrag){ clearTaskPress(); return; }
    finishTaskDrag(e.clientX, e.clientY);
  }

  /* 손가락 — 같은 350ms 꾹 누르기, 12px까지는 손떨림으로 보아 넘긴다. */
  function taskTouchStart(e){
    startTaskPress(e, true);
  }

  function taskTouchMove(e){
    var t = e.touches && e.touches[0];
    if (!t) return;
    if (taskPress && !state.taskDrag){
      if (Math.abs(t.clientX - taskPress.x) > 12 || Math.abs(t.clientY - taskPress.y) > 12) clearTaskPress();
      return;
    }
    if (state.taskDrag){
      if (e.cancelable) e.preventDefault();
      taskDragHighlight(t.clientX, t.clientY, e.target);
    }
  }

  function taskTouchEnd(e){
    if (state.taskDrag){
      var t = (e.changedTouches && e.changedTouches[0]) || null;
      var x = t ? t.clientX : state.taskDrag.lastX;
      var y = t ? t.clientY : state.taskDrag.lastY;
      finishTaskDrag(x, y);
      return;
    }
    clearTaskPress();
  }

  function taskTouchCancel(){
    if (state.taskDrag){
      var cards = document.querySelectorAll('#view .task');
      for (var i = 0; i < cards.length; i++) cards[i].classList.remove('drag-on', 'drop-on');
      state.taskDrag = null;
    }
    clearTaskPress();
  }

  async function dropTaskAt(id, targetId, before){
    var site = currentSite();
    if (!site || !state.canEdit) return;
    var tasks = loadTasks(site.id).slice();
    var from = findTask(tasks, id);
    if (from < 0) return;
    var moved = tasks.splice(from, 1)[0];
    var to = findTask(tasks, targetId);
    if (to < 0) to = tasks.length;
    else if (!before) to = to + 1;
    tasks.splice(to, 0, moved);
    var body = await mutate({ action: 'save-tasks', siteId: site.id, tasks: tasks, keepOrder: true }, null);
    if (!body) return;
    state.quickDel = null;
    render();
    toast('공정 순서를 옮겼어요');
  }

  async function deleteTask(id){
    var site = currentSite();
    if (!site || !state.canEdit) return;
    var tasks = loadTasks(site.id).filter(function(t){ return t.id !== id; });
    var body = await mutate({ action: 'save-tasks', siteId: site.id, tasks: tasks }, null);
    if (!body) return;
    state.editingTask = null;
    state.confirmDeleteTask = null;
    render();
    toast('공정을 삭제했어요');
  }

  async function sortTasks(){
    var site = currentSite();
    if (!site || !state.canEdit) return;
    var tasks = loadTasks(site.id).slice();
    tasks.sort(function(a, b){
      var as = a.start || '9999-99-99', bs = b.start || '9999-99-99';
      if (as < bs) return -1;
      if (as > bs) return 1;
      var ae = a.end || '', be = b.end || '';
      return ae < be ? -1 : ae > be ? 1 : 0;
    });
    var body = await mutate({ action: 'save-tasks', siteId: site.id, tasks: tasks }, null);
    if (!body) return;
    state.editingTask = null;
    render();
    toast('시작일 순으로 정렬했어요');
  }

  async function deleteSite(){
    var site = currentSite();
    if (!site || !state.canEdit) return;
    var body = await mutate({ action: 'delete-site', id: site.id }, null);
    if (!body) return;
    var purge = body.purge || {};
    state.confirmDeleteSite = false;
    state.editingTask = null;
    state.confirmDeleteTask = null;
    state.currentId = state.sites.length ? state.sites[0].id : null;
    try { sessionStorage.setItem(SS_SITE, state.currentId || ''); } catch(e){}
    closeDelSite();
    render();
    if (purge.remaining){
      toast('현장은 지웠지만 파일 ' + purge.remaining + '건은 저장소에서 지우지 못했어요');
    } else if (purge.total){
      toast('현장과 파일 ' + purge.total + '건을 저장소에서 지웠어요');
    } else {
      toast('현장을 삭제했어요');
    }
  }

  function persistFilter(){
    try { sessionStorage.setItem(SS_FILTER, state.filter); } catch(e){}
  }

  /* v38.11 — 추가공사 현장 선택. v39.80 — 화면 가운데 3열 카드, 체크 → `선택 완료`(또는 체크된 카드를 한 번 더)로 바로. */
  function sitePickHTML(){
    var list = (state.sites && state.sites.length) ? state.sites : ((state.doc && state.doc.sites) ? state.doc.sites : []);
    if (!list.length) return '<p class="spk-empty">등록된 현장이 없어요.<br>아래 <b>새 현장 추가</b>로 먼저 만들어 주세요.</p>';
    var sel = spkSel('site');
    return list.map(function(si){
      var cnt = Array.isArray(si.changes) ? si.changes.length : 0;
      var sub = [si.pyeong, '추가공사 ' + cnt + '건'].filter(Boolean).join(' · ');
      return spkCardHTML({
        act: 'site-pick-card', id: si.id, name: si.name, sub: sub,
        period: spkPeriodText(si), img: siteCoverSrc(si), on: si.id === sel
      });
    }).join('');
  }
  function openSitePick(){
    var ov = document.getElementById('sitePickOverlay');
    var box = document.getElementById('sitePickList');
    if (!ov || !box) return false;
    if (!spkSel('site') && state.currentId) spkSetSel('site', state.currentId);
    box.innerHTML = sitePickHTML();
    var go = ov.querySelector('.spk-go');
    if (go) go.disabled = !spkSel('site');
    ov.hidden = false;
    document.body.classList.add('modal-open');
    return true;
  }
  function closeSitePick(){
    var ov = document.getElementById('sitePickOverlay');
    if (ov) ov.hidden = true;
    if (isModalClosed()) document.body.classList.remove('modal-open');
  }
  function selectSite(id){
    if (!state.sites.some(function(s){ return s.id === id; })) return;
    state.currentId = id;
    state.subTab = 'tasks';
    state.inlineField = null;
    state.quickDel = null;
    state.taskDrag = null;
    state.editingTask = null;
    state.confirmDeleteTask = null;
    state.confirmDeleteSite = false;
    state.confirmDeleteDoc = null;
    state.finEdit = null;
    state.confirmDelExpense = null;
    state.changeEdit = null;
    state.confirmDelChange = null;
    state.confirmDelAs = null;
    state.asForm = false;
    resetAsEdit();
    clearAsFiles();
    state.filter = 'all';
    try {
      sessionStorage.setItem(SS_SITE, id);
      sessionStorage.setItem(SS_FILTER, 'all');
    } catch(e){}
    render();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function filterBy(f){
    if (f === 'left') f = 'now';
    if (['all', 'now', 'ready', 'done', 'late', 'undated', 'doing', 'plan'].indexOf(f) < 0) f = 'all';
    state.filter = f;
    state.editingTask = null;
    state.confirmDeleteTask = null;
    persistFilter();
    render();
  }

  /* ================= site sheet ================= */
  function isModalClosed(){
    var a = document.getElementById('overlay');
    var b = document.getElementById('loginOverlay');
    var c = document.getElementById('lightbox');
    var d = document.getElementById('installOverlay');
    var e = document.getElementById('shareOverlay');
    var f = document.getElementById('zipOverlay');
    var g = document.getElementById('delOverlay');
    var h = document.getElementById('signOverlay');
    var p = document.getElementById('partnerOverlay');
    var ph = document.getElementById('photoOverlay');
    var ad = document.getElementById('addrOverlay');
    var pv = document.getElementById('pvOverlay');
    var cfOv = document.getElementById('cfOverlay');
    var psOv = document.getElementById('psOverlay');
    var tmOv = document.getElementById('taskMenuOverlay');
    var expOv = document.getElementById('expSheetOverlay');
    var expPickOv = document.getElementById('expPickOverlay');
    var pushOv = document.getElementById('pushOverlay');
    return (!a || a.hidden) && (!b || b.hidden) && (!c || c.hidden)
      && (!d || d.hidden) && (!e || e.hidden) && (!f || f.hidden) && (!g || g.hidden) && (!h || h.hidden)
      && (!p || p.hidden) && (!ph || ph.hidden) && (!ad || ad.hidden) && (!pv || pv.hidden)
      && (!cfOv || cfOv.hidden) && (!psOv || psOv.hidden) && (!tmOv || tmOv.hidden) && isDocClosed()
      && (!expOv || expOv.hidden) && (!expPickOv || expPickOv.hidden) && (!pushOv || pushOv.hidden);
  }

  function isDocClosed(){
    var el = document.getElementById('docOverlay');
    return !el || el.hidden;
  }

  var SITE_WIZ_TITLES = [
    '',
    '어느 현장인가요?',
    '어디에 있나요?',
    '언제 공사하나요?',
    '출입 비번과 담당자를 알려주세요'
  ];
  function setSiteWizStep(step){
    var form = document.getElementById('siteForm');
    if (!form) return;
    var bar = document.getElementById('siteWizBar');
    var prevBtn = document.getElementById('sitePrevBtn');
    var cancelBtn = document.getElementById('siteCancelBtn');
    var nextBtn = document.getElementById('siteNextBtn');
    var subBtn = document.getElementById('siteSubmit');
    var errEl = document.getElementById('siteErr');
    if (errEl){ errEl.hidden = true; errEl.textContent = ''; }
    if (!step){
      form.classList.remove('wiz-mode');
      form.removeAttribute('data-wiz-step');
      if (bar) bar.hidden = true;
      var all = form.querySelectorAll('.sg-sec');
      for (var i = 0; i < all.length; i++) all[i].hidden = false;
      if (prevBtn) prevBtn.hidden = true;
      if (cancelBtn) cancelBtn.hidden = false;
      if (nextBtn) nextBtn.hidden = true;
      if (subBtn) subBtn.hidden = false;
      return;
    }
    var s = Math.max(1, Math.min(4, Number(step) || 1));
    form.classList.add('wiz-mode');
    form.setAttribute('data-wiz-step', String(s));
    if (bar){
      bar.hidden = false;
      var bEl = document.getElementById('swbBadge');
      var tEl = document.getElementById('swbTitle');
      var fEl = document.getElementById('swbFill');
      if (bEl) bEl.textContent = s + ' / 4';
      if (tEl) tEl.textContent = SITE_WIZ_TITLES[s] || '';
      if (fEl) fEl.style.width = (s * 25) + '%';
    }
    var secs = form.querySelectorAll('.sg-sec');
    for (var j = 0; j < secs.length; j++){
      secs[j].hidden = Number(secs[j].getAttribute('data-step')) !== s;
    }
    if (prevBtn) prevBtn.hidden = (s === 1);
    if (cancelBtn) cancelBtn.hidden = (s !== 1);
    if (nextBtn) nextBtn.hidden = (s === 4);
    if (subBtn) subBtn.hidden = (s !== 4);
    setTimeout(function(){
      var curSec = form.querySelector('.sg-sec[data-step="' + s + '"]');
      var inp = curSec && curSec.querySelector('input:not([type="hidden"])');
      if (inp && s === 1) inp.focus();
    }, 60);
  }
  function syncSiteHeroPreview(){
    var form = document.getElementById('siteForm');
    var img = document.getElementById('siteHeroImg');
    if (!form || !img) return;
    var sid = form.elements.id ? form.elements.id.value : '';
    if (sid){
      var s = siteById(sid);
      img.src = s ? siteCoverSrc(s) : '/img/finish-hero.jpg';
    } else {
      img.src = state.newSiteCoverId ? matImageSrc(state.newSiteCoverId) : '/img/finish-hero.jpg';
    }
  }
  function openSiteModal(site){
    if (!state.canEdit){
      toast('먼저 관리자 로그인을 해 주세요', 'err');
      openLogin();
      return;
    }
    var form = document.getElementById('siteForm');
    form.reset();
    var errEl = document.getElementById('siteErr');
    if (errEl){ errEl.hidden = true; errEl.textContent = ''; }

    form.elements.id.value = site ? site.id : '';
    var clearRow = document.getElementById('clearPinRow');
    if (site){
      form.elements.name.value = site.name || '';
      form.elements.pyeong.value = site.pyeong || '';
      if (form.elements.address) form.elements.address.value = site.address || '';
      form.elements.start.value = site.start || todayStr();
      form.elements.end.value = site.end || addDays(todayStr(), 30);
      form.elements.viewPin.value = '';
      form.elements.viewPin.placeholder = site.hasViewPin
        ? '현재: ' + (site.viewPin || '설정됨') + ' · 새 값 입력 시 변경 · 비워두면 유지'
        : '예: 101동 1204호 (비워두면 아파트명만으로 열람)';
      if (clearRow) clearRow.hidden = !site.hasViewPin;
      if (form.elements.lobbyPin) form.elements.lobbyPin.value = site.lobbyPin || '';
      if (form.elements.doorPin) form.elements.doorPin.value = site.doorPin || '';
      if (form.elements.managerName) form.elements.managerName.value = site.managerName || '';
      if (form.elements.managerTitle) form.elements.managerTitle.value = site.managerTitle || '';
      if (form.elements.managerPhone) form.elements.managerPhone.value = site.managerPhone || '';
    } else {
      form.elements.name.value = '';
      form.elements.pyeong.value = '';
      if (form.elements.address) form.elements.address.value = '';
      form.elements.start.value = todayStr();
      form.elements.end.value = addDays(todayStr(), 30);
      form.elements.viewPin.value = '';
      form.elements.viewPin.placeholder = '예: 101동 1204호 (입력 시 해당 고객님만 열람)';
      if (clearRow) clearRow.hidden = true;
      if (form.elements.lobbyPin) form.elements.lobbyPin.value = '';
      if (form.elements.doorPin) form.elements.doorPin.value = '';
      if (form.elements.managerName) form.elements.managerName.value = '';
      if (form.elements.managerTitle) form.elements.managerTitle.value = '';
      if (form.elements.managerPhone) form.elements.managerPhone.value = '';
    }
    /* v37 — 공유 링크 재발급은 이미 있는 현장에서만(새 현장은 저장할 때 키가 생긴다). */
    setSiteWizStep(site ? 0 : 1);
    if (!site) state.newSiteCoverId = '';
    syncSiteHeroPreview();
    var infoRow = document.getElementById('siteInfoRow');
    if (infoRow) infoRow.hidden = !site;
    var linkRow = document.getElementById('linkMgrRow');
    if (linkRow){
      linkRow.hidden = !site;
      var linkBtns = linkRow.querySelectorAll('[data-act="rotate-partner"],[data-act="rotate-client"]');
      for (var li = 0; li < linkBtns.length; li++) linkBtns[li].setAttribute('data-id', site ? site.id : '');
    }
    var qsw = document.getElementById('siteQuickSwitch');
    if (qsw){
      if (site && state.sites.length){
        qsw.hidden = false;
        qsw.innerHTML = state.sites.map(function(st){
          var active = st.id === site.id;
          return '<button type="button" class="btn sm ' + (active ? 'primary' : 'ghost') + '" data-act="pick-site-in-modal" data-id="' + esc(st.id) + '">' + esc(st.name) + '</button>';
        }).join('');
      } else {
        qsw.hidden = true;
        qsw.innerHTML = '';
      }
    }
    document.getElementById('sheetTitle').textContent = site ? '현장선택/정보' : '새 현장';
    document.getElementById('siteSubmit').textContent = site ? '저장' : '현장 만들기';
    var delRow = document.getElementById('siteDelRow');
    if (delRow) delRow.hidden = !site;
    var infoRow = document.getElementById('siteInfoRow');
    if (infoRow) infoRow.hidden = !site;
    document.getElementById('overlay').hidden = false;
    document.body.classList.add('modal-open');
    setTimeout(function(){ form.elements.name.focus(); }, 60);
  }

  function closeModal(){
    var overlay = document.getElementById('overlay');
    if (!overlay || overlay.hidden) return;
    overlay.hidden = true;
    if (isModalClosed()) document.body.classList.remove('modal-open');
    flushPendingRefresh();
  }

  async function submitSite(form){
    if (!state.canEdit) return;
    var errEl = document.getElementById('siteErr');
    var name = form.elements.name.value.trim();
    var pyeong = form.elements.pyeong.value.trim();
    var address = form.elements.address ? form.elements.address.value.trim().slice(0, 120) : '';
    var start = form.elements.start.value;
    var end = form.elements.end.value;
    var viewPin = form.elements.viewPin ? form.elements.viewPin.value.trim() : '';
    var clearViewPin = !!(form.elements.clearViewPin && form.elements.clearViewPin.checked);
    var lobbyPin = form.elements.lobbyPin ? form.elements.lobbyPin.value.trim() : '';
    var doorPin = form.elements.doorPin ? form.elements.doorPin.value.trim() : '';
    var managerPhone = form.elements.managerPhone ? form.elements.managerPhone.value.trim() : '';
    var managerName = form.elements.managerName ? form.elements.managerName.value.trim().slice(0, 40) : '';
    var managerTitle = form.elements.managerTitle ? form.elements.managerTitle.value.trim().slice(0, 20) : '';

    if (!name){
      if (errEl){ errEl.textContent = '단지명을 입력해 주세요.'; errEl.hidden = false; }
      form.elements.name.focus();
      return;
    }
    if (!start || !end){
      if (errEl){ errEl.textContent = '공사 시작일과 종료일을 넣어 주세요.'; errEl.hidden = false; }
      return;
    }
    var fixed = false;
    if (end < start){ end = start; form.elements.end.value = start; fixed = true; }

    var submitBtn = document.getElementById('siteSubmit');
    var prevBtnText = submitBtn ? submitBtn.textContent : '';
    if (submitBtn){ submitBtn.disabled = true; submitBtn.textContent = '저장 중…'; }

    try {
      var id = form.elements.id.value;
      if (id){
        var body = await mutate({ action: 'update-site', site: { id: id, name: name, pyeong: pyeong, address: address, start: start, end: end, viewPin: viewPin, clearViewPin: clearViewPin, lobbyPin: lobbyPin, doorPin: doorPin, managerPhone: managerPhone, managerName: managerName, managerTitle: managerTitle } },
          fixed ? '종료일을 시작일에 맞춰 저장했어요' : '현장 정보를 저장했어요');
        if (!body) return;
        if (clearViewPin) rememberSitePin(id, '');
        else if (viewPin) rememberSitePin(id, viewPin);
        closeModal();
        render();
      } else {
        var newId = uid('site');
        var tasks = buildTasks(start, end);
        var made = await mutate({ action: 'create-site', site: { id: newId, name: name, pyeong: pyeong, address: address, start: start, end: end, viewPin: viewPin, lobbyPin: lobbyPin, doorPin: doorPin, managerPhone: managerPhone, managerName: managerName, managerTitle: managerTitle }, tasks: tasks },
          '현장을 만들었어요 · 표준 11공정 자동 생성');
        if (!made) return;
        if (viewPin) rememberSitePin(newId, viewPin);
        state.currentId = newId;
        state.filter = 'all';
        try { sessionStorage.setItem(SS_SITE, newId); } catch(e){}
        if (state.newSiteCoverId && typeof setSiteCoverImage === 'function'){
          var covId = state.newSiteCoverId;
          state.newSiteCoverId = '';
          await setSiteCoverImage(newId, covId);
        }
        closeModal();
        render();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    } finally {
      if (submitBtn){ submitBtn.disabled = false; submitBtn.textContent = prevBtnText; }
    }
  }

  /* ================= 현장 공통정보 — 항목별 바로 저장 =================
     주소·공동현관·세대현관은 전체 수정 모달을 거치지 않고 그 자리에서 한 번에 고친다. */
  async function saveSiteFieldForm(form){
    if (!state.canEdit || !form) return;
    var site = currentSite();
    if (!site) return;
    var field = form.getAttribute('data-field');
    if (['address', 'lobbyPin', 'doorPin', 'viewPin', 'manager'].indexOf(field) < 0) return;
    /* update-site 는 이름·기간을 함께 받으므로, 지금 값 그대로 실어 보내고 한 칸만 바꾸다. */
    var patch = {
      id: site.id, name: site.name, pyeong: site.pyeong || '',
      start: site.start || '', end: site.end || '',
      address: site.address || '', lobbyPin: site.lobbyPin || '', doorPin: site.doorPin || '', viewPin: site.viewPin || '',
      managerPhone: site.managerPhone || '', managerName: site.managerName || '', managerTitle: site.managerTitle || ''
    };
    var label;
    if (field === 'manager'){
      patch.managerName = String(form.elements.managerName ? form.elements.managerName.value : '').trim().slice(0, 20);
      patch.managerTitle = String(form.elements.managerTitle ? form.elements.managerTitle.value : '').trim().slice(0, 20);
      patch.managerPhone = String(form.elements.managerPhone ? form.elements.managerPhone.value : '').replace(/[^0-9+\-() ]/g, '').trim().slice(0, 30);
      label = '담당자 정보';
    } else {
      var input = form.elements.value;
      var value = input ? String(input.value || '').trim() : '';
      value = value.slice(0, field === 'address' ? 120 : 24);
      /* 동·호수는 비우는 저장을 받지 않는다(열람 잠금 해제는 현장 수정에서). */
      if (field === 'viewPin' && !value){
        state.inlineField = null;
        inlineDraftClear();
        renderView();
        toast('동·호수를 바꾸려면 값을 넣어 주세요 · 잠금을 풀려면 현장 수정에서 해제');
        return;
      }
      patch[field] = value;
      label = field === 'address' ? '주소' : (field === 'lobbyPin' ? '공동현관 비밀번호' : (field === 'viewPin' ? '동·호수' : '세대현관 비밀번호'));
    }
    state.inlineField = null;
    var body = await mutate({ action: 'update-site', site: patch }, label + '를 저장했어요');
    if (body){
      inlineDraftClear();
    } else {
      state.inlineField = field;
      renderView();
    }
  }

  /* ================= login ================= */
  function openLogin(){
    if (state.canEdit) return;
    state.loginOpen = true;
    state.loginError = '';
    state.loginBusy = false;
    var form = document.getElementById('loginForm');
    if (form) form.reset();
    var errEl = document.getElementById('loginErr');
    if (errEl){ errEl.hidden = true; errEl.textContent = ''; }
    var hint = document.getElementById('loginHint');
    if (hint){
      if (state.pinConfigured === false){
        hint.innerHTML = '서버에 관리자 비밀번호가 설정되지 않아 편집이 잠겨 있습니다. Vercel 환경변수 <b>EDIT_PIN</b> 을 설정해 주세요.';
      } else {
        hint.innerHTML = state.pinIsDefault
          ? '처음 설정 그대로면 비밀번호는 <b>0000</b>입니다. 운영 전에 Vercel 환경변수 <b>EDIT_PIN</b>으로 바꿔 주세요.'
          : '비밀번호는 Vercel 환경변수 <b>EDIT_PIN</b>에 설정된 값입니다.';
      }
    }
    var overlay = document.getElementById('loginOverlay');
    if (overlay) overlay.hidden = false;
    document.body.classList.add('modal-open');
    setTimeout(function(){
      var input = document.getElementById('loginForm').elements.pin;
      if (input){ input.focus(); }
    }, 80);
  }

  function closeLogin(){
    var overlay = document.getElementById('loginOverlay');
    if (!overlay || overlay.hidden) return;
    overlay.hidden = true;
    state.loginOpen = false;
    state.loginBusy = false;
    if (isModalClosed()) document.body.classList.remove('modal-open');
    flushPendingRefresh();
  }

  async function submitLogin(form){
    if (state.loginBusy) return;
    var errEl = document.getElementById('loginErr');
    var input = form.elements.pin;
    var pin = String(input.value || '').replace(/\D/g, '').slice(0, 12);

    /* v39.88 — 4~12자리. 서버 EDIT_PIN 을 6자리 이상으로 바꿔도 그대로 들어간다. */
    if (pin.length < 4){
      if (errEl){ errEl.textContent = '비밀번호를 4자리 이상 입력해 주세요.'; errEl.hidden = false; }
      input.focus();
      return;
    }

    state.loginBusy = true;
    var btn = document.getElementById('loginSubmit');
    if (btn){ btn.disabled = true; btn.textContent = '확인 중…'; }
    if (errEl) errEl.hidden = true;

    try {
      var body = await apiPost({ action: 'login', pin: pin });
      state.token = body.token;
      writeToken(body.token);
      state.canEdit = true;
      loadWorkerHidden();
      loadContacts();
      state.loginBusy = false;
      preloadPostcode();
      if (btn){ btn.disabled = false; btn.textContent = '편집 시작'; }
      closeLogin();
      await refreshNow(false, true);
      render();
      refreshPushUI();
      toast(body.pinWeak ? '편집 모드로 들어왔어요 · 보안을 위해 비밀번호를 6자리 이상으로 바꿔 주세요' : '편집 모드로 들어왔어요');
    } catch(err){
      state.loginBusy = false;
      if (btn){ btn.disabled = false; btn.textContent = '편집 시작'; }
      state.loginError = err.message || '비밀번호가 맞지 않습니다.';
      if (errEl){ errEl.textContent = state.loginError; errEl.hidden = false; }
      input.value = '';
      input.focus();
    }
  }

  function logout(){
    clearToken();
    clearAdminMode(); /* 직접 로그아웃했을 때는 다음에 열 때 관리자 화면으로 돌아오지 않는다 */
    state.canEdit = false;
    state.editingTask = null;
    state.confirmDeleteTask = null;
    state.confirmDeleteSite = false;
    state.confirmDeleteDoc = null;
    state.payEditing = false;
    state.tab = 'home';
    state.subTab = 'tasks';
    state.inlineField = null;
    inlineDraftClear();
    resetAsEdit();
    state.finEdit = null;
    state.confirmDelExpense = null;
    closeDocModal();
    render();
    refreshPushUI();
    toast('보기 전용으로 돌아왔어요');
  }

  /* ================= toast ================= */
  var toastTimer = null;
  function toast(message, action, ms){
    var el = document.getElementById('toast');
    if (!el) return;
    var msg = el.querySelector('.toast-msg');
    var btn = el.querySelector('.toast-action');
    msg.textContent = message;

    if (action){
      btn.hidden = false;
      btn.textContent = action.label;
      btn.onclick = function(){ hideToast(); action.fn(); };
    } else {
      btn.hidden = true;
      btn.onclick = null;
    }

    el.hidden = false;
    requestAnimationFrame(function(){ el.classList.add('show'); });
    clearTimeout(toastTimer);
    toastTimer = setTimeout(hideToast, action ? 4200 : (ms || 1900));
  }
  function hideToast(){
    var el = document.getElementById('toast');
    el.classList.remove('show');
    clearTimeout(toastTimer);
    setTimeout(function(){
      if (!el.classList.contains('show')) el.hidden = true;
    }, 220);
  }

  /* ================= export ================= */
  function exportJSON(){
    var data = {
      app: 'hhauz-site-schedule', version: 1, exportedAt: nowIso(),
      sites: state.sites.map(function(s){
        return {
          meta: { id: s.id, name: s.name, pyeong: s.pyeong, start: s.start, end: s.end, sample: s.sample },
          payments: s.payments || null,
          finance: s.finance || null,
          tasks: loadTasks(s.id)
        };
      })
    };
    var blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = (BRAND.app.replace(/\s+/g, '-') || 'ohau') + '-' + todayStr() + '.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function(){ URL.revokeObjectURL(url); }, 4000);
    toast('백업 파일을 내려받았어요');
  }

  /* ================= 현장 백업(ZIP) =================
   * 외부 라이브러리 없이 무압축(ZIP store) ZIP 을 만든다.
   * 파일명은 UTF-8 플래그(bit 11)를 세워 한글 폴더·이름이 윈도우 탐색기·맥에서 그대로 보인다.
   */
  var ZIP_CRC_TABLE = (function(){
    var t = new Uint32Array(256);
    for (var n = 0; n < 256; n++){
      var c = n;
      for (var k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      t[n] = c >>> 0;
    }
    return t;
  })();

  function zipCrc32(bytes){
    var c = 0xFFFFFFFF;
    for (var i = 0; i < bytes.length; i++) c = ZIP_CRC_TABLE[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }

  function zipBytes(str){ return new TextEncoder().encode(String(str)); }
  function zipU16(v){ return [v & 0xFF, (v >>> 8) & 0xFF]; }
  function zipU32(v){ return [v & 0xFF, (v >>> 8) & 0xFF, (v >>> 16) & 0xFF, (v >>> 24) & 0xFF]; }

  function zipDosStamp(d){
    var year = d.getFullYear();
    if (year < 1980) year = 1980;
    return {
      time: ((d.getHours() & 31) << 11) | ((d.getMinutes() & 63) << 5) | ((Math.floor(d.getSeconds() / 2)) & 31),
      date: (((year - 1980) & 127) << 9) | (((d.getMonth() + 1) & 15) << 5) | (d.getDate() & 31)
    };
  }

  /* entries: [{ name, data(Uint8Array), dir? }] → Blob(application/zip) */
  function buildZip(entries){
    var stamp = zipDosStamp(new Date());
    var parts = [];
    var central = [];
    var offset = 0;
    var FLAG = 0x0800; /* UTF-8 파일명 */

    for (var i = 0; i < entries.length; i++){
      var e = entries[i];
      var nameB = zipBytes(e.name);
      var data = e.data || new Uint8Array(0);
      var crc = zipCrc32(data);

      var lh = zipU32(0x04034b50).concat(zipU16(20), zipU16(FLAG), zipU16(0),
        zipU16(stamp.time), zipU16(stamp.date), zipU32(crc), zipU32(data.length), zipU32(data.length),
        zipU16(nameB.length), zipU16(0));
      var header = new Uint8Array(lh.length + nameB.length);
      header.set(lh, 0);
      header.set(nameB, lh.length);

      var cd = zipU32(0x02014b50).concat(zipU16(20), zipU16(20), zipU16(FLAG), zipU16(0),
        zipU16(stamp.time), zipU16(stamp.date), zipU32(crc), zipU32(data.length), zipU32(data.length),
        zipU16(nameB.length), zipU16(0), zipU16(0), zipU16(0), zipU16(0),
        zipU32(e.dir ? 0x10 : 0), zipU32(offset));
      var cdRec = new Uint8Array(cd.length + nameB.length);
      cdRec.set(cd, 0);
      cdRec.set(nameB, cd.length);

      parts.push(header, data);
      central.push(cdRec);
      offset += header.length + data.length;
    }

    var cdSize = 0;
    for (var j = 0; j < central.length; j++) cdSize += central[j].length;
    var end = zipU32(0x06054b50).concat(zipU16(0), zipU16(0), zipU16(entries.length), zipU16(entries.length),
      zipU32(cdSize), zipU32(offset), zipU16(0));

    return new Blob(parts.concat(central, [new Uint8Array(end)]), { type: 'application/zip' });
  }

  function triggerDownload(blob, filename){
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function(){ URL.revokeObjectURL(url); }, 8000);
  }

  /* 파일명·폴더명에 쓸 수 없는 글자만 걸러 낸다(한글·공백은 그대로). */
  var ZIP_BAD = /[\\\/:*?"<>|\u0000-\u001F]/g;
  function zipSafeName(name, fallback){
    var s = String(name == null ? '' : name).replace(ZIP_BAD, ' ').replace(/\s+/g, ' ').trim();
    if (!s) s = fallback || '파일';
    return s.slice(0, 80);
  }
  function zipExtOf(type, name){
    if (/(jpg|jpeg|pdf|png|webp)$/i.test(String(name || ''))) return '';
    if (/pdf/i.test(type || '')) return '.pdf';
    if (/png/i.test(type || '')) return '.png';
    if (/webp/i.test(type || '')) return '.webp';
    return '.jpg';
  }

  function fileCountOf(site){
    var n = { photos: 0, contracts: 0, workOrders: 0, as: 0, signatures: 0, bytes: 0, total: 0 };
    var tasks = loadTasks(site.id);
    for (var i = 0; i < tasks.length; i++){
      n.photos += (tasks[i].photos || []).length;
      var wos = tasks[i].workOrders || [];
      n.workOrders += wos.length;
      for (var w = 0; w < wos.length; w++) n.bytes += Number(wos[w].size) || 0;
    }
    var cs = site.contracts || [];
    n.contracts = cs.length;
    for (var c = 0; c < cs.length; c++) n.bytes += Number(cs[c].size) || 0;
    var asList = asOf(site);
    for (var a = 0; a < asList.length; a++){
      n.as += (asList[a].photos || []).length + (asList[a].donePhotos || []).length;
    }
    n.signatures = changeApprovedCount(site);
    n.total = n.photos + n.contracts + n.workOrders + n.as + n.signatures;
    return n;
  }

  /* 현장 하나의 저장소 현황 + 전체 등록 파일 수 — 현장 헤더 아래 작게 */
  function storageUsageHTML(){
    var st = state.storage;
    if (!st || !(st.limit > 0)) return '';
    var mb = st.bytes / (1024 * 1024);
    var pct = Math.max(0, Math.round((st.bytes / st.limit) * 1000) / 10);
    var cls = pct >= 90 ? ' hot' : (pct >= 75 ? ' warn' : '');
    var mark = pct >= 90 ? '' : (pct >= 75 ? '' : '');
    return '<span class="sep">|</span>'
      + '<span class="usage' + cls + '">' + mark + '약 ' + mb.toFixed(1) + ' MB / 250 MB · ' + pct + '%</span>';
  }
  function storageWarnHTML(){
    var st = state.storage;
    if (!st || !(st.limit > 0)) return '';
    var pct = Math.round((st.bytes / st.limit) * 1000) / 10;
    if (pct < 75) return '';
    return '<div class="usage-warn' + (pct >= 90 ? ' hot' : '') + '">'
      + (pct >= 90 ? '' : '') + ' 저장 공간이 ' + pct + '% 찼어요 — 완료된 현장은 <b>ZIP 백업 후 삭제</b>를 권장합니다.'
      + '</div>';
  }
  function storageHTML(site){
    var n = fileCountOf(site);
    var all = { total: 0 };
    for (var i = 0; i < state.sites.length; i++) all.total += fileCountOf(state.sites[i]).total;
    return '<div class="storage">'
      + '<span>이 현장 <b class="cnt">' + n.total + '</b>건</span>'
      + '<span class="sep">·</span>'
      + '<span>사진 <b class="cnt">' + n.photos + '</b></span>'
      + '<span>계약서 <b class="cnt">' + n.contracts + '</b></span>'
      + '<span>지시서 <b class="cnt">' + n.workOrders + '</b></span>'
      + '<span>AS <b class="cnt">' + n.as + '</b></span>'
      + '<span>서명 <b class="cnt">' + n.signatures + '</b></span>'
      + '<span class="sep">|</span>'
      + '<span>저장소 전체 <b class="cnt">' + all.total + '</b>건</span>'
      + storageUsageHTML()
      + '</div>'
      + storageWarnHTML();
  }

  /* 00_현장요약_공정일정.txt */
  function siteSummaryText(site, tasks){
    var L = [];
    var p = sitePayments(site);
    var fin = financeOf(site);
    var line = '';
    var money = function(v){ return moneyText(v) + '원'; };

    L.push(BRAND.app + ' — 현장 백업');
    L.push('백업 일시: ' + fmtFull(todayStr()) + ' ' + fmtClock(nowIso()));
    L.push('');
    L.push('[현장 정보]');
    L.push('현장명: ' + (site.name || ''));
    if (site.pyeong) L.push('평형: ' + site.pyeong);
    if (site.address) L.push('현장 주소: ' + site.address);
    L.push('공사 기간: ' + (site.start ? fmtFull(site.start) : '미정') + ' ~ ' + (site.end ? fmtFull(site.end) : '미정'));
    if (site.viewPin) L.push('동·호수: ' + site.viewPin);
    if (site.lobbyPin) L.push('공동현관 비밀번호: ' + site.lobbyPin);
    if (site.doorPin) L.push('세대현관 비밀번호: ' + site.doorPin);
    if (site.managerPhone || site.managerName){
      var mgr = [managerNameOf(site), site.managerTitle, site.managerPhone].filter(Boolean).join(' ');
      if (mgr) L.push('담당자: ' + mgr);
    }
    L.push('');

    L.push('[정산]');
    var zipRows = payRows(p);
    for (var i = 0; i < zipRows.length; i++){
      var it = zipRows[i].item || {};
      var line = zipRows[i].label + ': ' + (it.amount ? money(it.amount) : '미입력');
      if (it.date) line += ' · ' + it.date;
      line += it.paid ? ' · 입금 완료' : (it.amount ? ' · 미입금' : '');
      if (it.memo) line += ' · ' + it.memo;
      L.push(line);
    }
    L.push('합계(가계약금+착수금+중도금+잔금): ' + money(fin.payTotal));
    L.push('기본 계약매출: ' + money(fin.baseRevenue) + (fin.revenueAuto ? ' (가계약금+착수금+중도금+잔금 자동)' : ' (직접 입력)'));
    L.push('추가공사 합의: ' + money(fin.changeTotal) + ' (' + fin.changeCount + '건)');
    L.push('계약 총액(손익 기준): ' + money(fin.revenue));
    L.push('지출(세전): ' + money(fin.spend) + ' · 부가세 ' + money(fin.vat) + ' · 원천세 ' + money(fin.withholdingTax) + ' · 실지출 ' + money(fin.netPaid));
    L.push('순이익: ' + money(fin.profit) + ' · 마진율: ' + pctText(fin.margin));
    L.push('지출 건수: ' + fin.expenses.length + '건 (상세는 01_손익정산.csv)');
    L.push('');

    L.push('[추가공사·변경] ' + changesOf(site).length + '건 — 서명 이미지는 06_추가공사 폴더');
    var chgList = changesOf(site);
    if (!chgList.length) L.push('등록된 추가공사·변경이 없습니다.');
    for (var c = 0; c < chgList.length; c++){
      var ch = chgList[c];
      L.push((c + 1) + '. ' + ch.title + '  ' + money(ch.amount)
        + (ch.vatIncluded !== false ? ' (부가세 포함)' : ' (부가세 별도)') + '  ' + (ch.date || '')
        + (ch.approved ? '  [합의 완료 · ' + (ch.approvedBy || '고객') + ' · ' + fmtStamp(ch.approvedAt) + ']' : '  [고객 확인 대기]'));
      if (ch.detail) L.push('   내용: ' + String(ch.detail).replace(/\r?\n/g, ' / '));
    }
    L.push('추가공사 합계(합의 완료): ' + money(fin.changeTotal));
    L.push('');

    L.push('[AS·하자 접수] ' + asOf(site).length + '건 — 사진은 05_AS접수 폴더');
    var asList = asOf(site);
    if (!asList.length) L.push('접수된 AS·하자가 없습니다.');
    for (var a = 0; a < asList.length; a++){
      var ar = asList[a];
      L.push((a + 1) + '. [' + (AS_STATUS_LABEL[ar.status] || ar.status) + '] ' + (ar.location || '위치 미기재')
        + '  접수 ' + fmtStamp(ar.createdAt) + (ar.doneAt ? '  완료 ' + fmtStamp(ar.doneAt) : ''));
      if (ar.symptom) L.push('   증상: ' + String(ar.symptom).replace(/\r?\n/g, ' / '));
      L.push('   사진: 접수 ' + (ar.photos || []).length + '장 · 완료 ' + (ar.donePhotos || []).length + '장');
    }
    L.push('');

    L.push('[공정 일정]');
    if (!tasks.length) L.push('등록된 공정이 없습니다.');
    for (var t = 0; t < tasks.length; t++){
      var task = tasks[t];
      var st1 = task.done ? '완료' : taskStatus(task).label;
      L.push((t + 1) + '. ' + task.name + '  ' + (task.start || '—') + ' ~ ' + (task.end || '—') + '  [' + st1 + ']'
        + (task.assignee ? '  담당: ' + task.assignee : ''));
      if (task.memo) L.push('   메모: ' + String(task.memo).replace(/\r?\n/g, ' / '));
      if (task.workOrderMemo) L.push('   작업지시서 메모: ' + String(task.workOrderMemo).replace(/\r?\n/g, ' / '));
      var pc = (task.photos || []).length;
      var wc = (task.workOrders || []).length;
      if (pc || wc) L.push('   파일: 마감사진 ' + pc + '장 · 작업지시서 ' + wc + '건');
    }
    L.push('');
    L.push('[계약서] ' + (site.contracts || []).length + '건 — 02_계약서 폴더');
    L.push('※ 사진은 04_마감사진, 작업지시서는 03_작업지시서 폴더에 공정별로 들어 있습니다.');
    return L.join('\r\n') + '\r\n';
  }
