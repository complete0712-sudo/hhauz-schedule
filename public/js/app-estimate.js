/* 오하우 — v40.46 견적서 (계약 · 정산)
   `견적서 양식.xlsm` 을 앱 안으로 옮긴 순수 견적 장부.
   · 단가DB(공종 대분류 · 품목 · 단위 · 판매단가 · 원가) 기반 산출
   · 공사 순서로 재배열한 품목, 인건비는 각 공종 맨 아래
   · 마루/장판(장판 1.8~5.0T · 헤링본 추가)
   · 계약관리 · 손익관리와 연동하지 않는다(자동 덮어쓰기 · 지출 반영 없음) — 독립 데이터 `estimates`
   화면: 목록 → 작성(품목 · 집계 · 변경·추가 · 고객용) → 인쇄/PDF
   (v40.46b) 견적서를 열면 고른 첫 품목이 바로 보이게 스크롤하고, 저장 표시 폭을 고정했다. */
'use strict';

var EST_DB_URL = '/data/estimate-db.json?v=40.47';
var EST_UNITS = ['평', '㎡', 'm', '식', '개', '세트', '회', '품', '롤', 'BOX', '짝', '개소', 'H', '회로', '구', '1T', '자'];
var EST_CHANGE_KIND = ['추가', '변경', '삭제'];
var EST_CHANGE_STATUS = ['요청', '승인', '완료', '반려'];
var EST_VAT = 0.1;

var EST = {
  db: null, dbLoading: null,
  view: 'list', id: '', tab: 'items',
  open: {}, q: '', selOnly: false,
  add: null, draft: null, saving: false, timer: null, dirty: false, infoOpen: false,
  lastFocus: null, pdfBusy: false
};

/* ================= 공통 ================= */
function estWon(n){
  n = Math.round(Number(n) || 0);
  return n === 0 ? '0' : String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}
function estShortWon(n){
  n = Math.round(Number(n) || 0);
  var neg = n < 0; n = Math.abs(n);
  var s;
  if (n >= 100000000) s = String(Math.round(n / 10000000) / 10).replace(/\.0$/, '') + '억';
  else if (n >= 10000) s = estWon(Math.round(n / 10000)) + '만';
  else s = estWon(n);
  return (neg ? '-' : '') + s;
}
function estNum(v){ var n = Number(v); return isFinite(n) ? n : 0; }
function estPct(v){ return (isFinite(v) ? v : 0).toFixed(1) + '%'; }
/* 이익률 구간 — 기본 단가의 목표는 15~25%. 15% 미만 주의, 0% 미만 경고, 25% 초과는 여유. */
function estMarginState(m){
  m = isFinite(m) ? m : 0;
  if (m < 0) return 'warn';
  if (m < 15) return 'low';
  if (m <= 25) return 'ok';
  return 'high';
}
function estMarginLabel(m){
  var st = estMarginState(m);
  return st === 'warn' ? '경고' : st === 'low' ? '주의' : st === 'ok' ? '적정' : '여유';
}
function estDayAdd(days){
  var d = new Date(); d.setDate(d.getDate() + days);
  return estDateStr(d);
}
function estDateStr(d){
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
function estLineId(){ return 'el' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
function estDbTrade(key){ return (EST.db && EST.db.trades || []).filter(function(t){ return t.key === key; })[0] || null; }
function estTradeName(key){ var t = estDbTrade(key); return t ? t.name : key; }
function estTradeNote(key){ var t = estDbTrade(key); return t ? (t.note || '') : ''; }
function estItemsOf(key){ return (EST.db && EST.db.items || []).filter(function(it){ return it.trade === key; }); }
function estDbItem(id){ return (EST.db && EST.db.items || []).filter(function(it){ return it.id === id; })[0] || null; }
function estList(){
  var list = Array.isArray(state.estimates) ? state.estimates.slice() : [];
  list.sort(function(a, b){ return String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')); });
  return list;
}
function estFind(id){
  if (EST.draft && EST.draft.id === id) return EST.draft;
  return estList().filter(function(e){ return e.id === id; })[0] || null;
}
function estClone(o){ return JSON.parse(JSON.stringify(o)); }

/* ================= 데이터 ================= */
function estLoadDb(){
  if (EST.db) return Promise.resolve(EST.db);
  if (EST.dbLoading) return EST.dbLoading;
  EST.dbLoading = fetch(EST_DB_URL, { cache: 'no-cache' })
    .then(function(r){ if (!r.ok) throw new Error('단가DB를 불러오지 못했어요'); return r.json(); })
    .then(function(db){
      EST.db = db;
      EST.dbLoading = null;
      return db;
    })
    .catch(function(err){ EST.dbLoading = null; throw err; });
  return EST.dbLoading;
}

/* ================= 계산 ================= */
function estLineSupply(line){
  var v = Math.round(estNum(line.qty) * estNum(line.sale));
  if (!v) return 0;
  return Math.ceil(v / 1000) * 1000; /* 엑셀 상세견적과 같은 1,000원 올림 */
}
function estLineCost(line){ return Math.round(estNum(line.qty) * estNum(line.cost)); }
function estCalc(est){
  est = est || EST.draft || {};
  var lines = Array.isArray(est.items) ? est.items : [];
  var by = {}, out = { supply: 0, cost: 0, vat: 0, total: 0, profit: 0, margin: 0, count: 0, flagged: 0, low: 0, negative: 0, comp: { mat: 0, labor: 0, out: 0, trans: 0, exp: 0 } };
  lines.forEach(function(line){
    var s = estLineSupply(line), c = estLineCost(line);
    out.supply += s; out.cost += c; out.count++;
    if (estNum(line.cost) > estNum(line.sale)) out.flagged++;
    var lm = estNum(line.sale) > 0 ? (estNum(line.sale) - estNum(line.cost)) / estNum(line.sale) * 100 : 0;
    if (lm < 0) out.negative++;
    else if (lm < 15) out.low++;
    var t = by[line.trade] || (by[line.trade] = { key: line.trade, name: estTradeName(line.trade), supply: 0, cost: 0, count: 0 });
    t.supply += s; t.cost += c; t.count++;
    /* 원가 구성 — 품목의 재료/노무/외주/운반/경비를 원가 수정 비율만큼 따라간다. */
    var base = estNum(line.mat) + estNum(line.labor) + estNum(line.out) + estNum(line.trans) + estNum(line.exp);
    var k = base > 0 ? (estNum(line.cost) / base) : 0;
    var q = estNum(line.qty);
    if (base > 0){
      out.comp.mat += Math.round(q * estNum(line.mat) * k);
      out.comp.labor += Math.round(q * estNum(line.labor) * k);
      out.comp.out += Math.round(q * estNum(line.out) * k);
      out.comp.trans += Math.round(q * estNum(line.trans) * k);
      out.comp.exp += Math.round(q * estNum(line.exp) * k);
    }
  });
  out.vat = Math.round(out.supply * EST_VAT);
  out.total = out.supply + out.vat;
  out.profit = out.supply - out.cost;
  out.margin = out.supply > 0 ? (out.profit / out.supply * 100) : 0;
  out.trades = Object.keys(by).sort(function(a, b){
    var ta = estDbTrade(a), tb = estDbTrade(b);
    return (ta ? ta.order : 99) - (tb ? tb.order : 99);
  }).map(function(k){ return by[k]; });
  /* 변경·추가공사 — 승인·완료만 최종 금액에 반영 */
  var chg = { sum: 0, wait: 0, count: 0 };
  (est.changes || []).forEach(function(c){
    var amt = estNum(c.amount);
    if (c.status === '승인' || c.status === '완료') chg.sum += amt;
    else if (c.status !== '반려') chg.wait += amt;
    chg.count++;
  });
  chg.vat = Math.round(chg.sum * EST_VAT);
  chg.total = chg.sum + chg.vat;
  out.change = chg;
  out.finalTotal = out.total + chg.total;
  return out;
}

/* ================= 목록 ================= */
function estListHTML(){
  var list = estList();
  var head = '<div class="est-lhead">'
    + '<div><h2>견적서</h2>'
    + '<p>단가DB로 산출하고 고객용 견적서까지 바로 출력합니다. 계약관리 · 손익관리와 연동하지 않는 독립 장부예요.</p></div>'
    + '<button type="button" class="btn primary" data-act="est-new">+ 새 견적서</button>'
    + '</div>';
  if (!list.length){
    return '<div class="est-list">' + head
      + '<div class="est-empty">'
      + '<b>첫 견적서를 만들어 보세요</b>'
      + '<p>현장명 · 평형만 넣고 공종별 품목을 체크하면 공급가 · 부가세 · 원가 · 이익률이 바로 계산됩니다.</p>'
      + '<button type="button" class="btn primary" data-act="est-new">새 견적서 만들기</button>'
      + '</div></div>';
  }
  var cards = list.map(function(e){
    var c = estCalc(e);
    return '<article class="est-card" data-act="est-open" data-id="' + esc(e.id) + '">'
      + '<div class="ec-top"><b>' + esc(e.siteName || '제목 없는 견적서') + '</b>'
      + (e.pyeong ? '<span class="ec-badge">' + esc(e.pyeong) + '</span>' : '') + '</div>'
      + '<div class="ec-meta">' + esc(String(e.quoteDate || '').slice(0, 10) || '—') + ' · 품목 ' + c.count + '개</div>'
      + '<div class="ec-amt"><b>' + estWon(c.total) + '</b><i>원 · VAT 포함</i></div>'
      + '<div class="ec-sub">공급가 ' + estWon(c.supply) + ' · 원가 ' + estWon(c.cost) + ' · 이익률 ' + estPct(c.margin) + '</div>'
      + '<div class="ec-acts">'
      + '<button type="button" data-act="est-open" data-id="' + esc(e.id) + '">열기</button>'
      + '<button type="button" data-act="est-copy" data-id="' + esc(e.id) + '">복사</button>'
      + '<button type="button" data-act="est-del" data-id="' + esc(e.id) + '">삭제</button>'
      + '</div></article>';
  }).join('');
  return '<div class="est-list">' + head + '<div class="est-cards">' + cards + '</div></div>';
}

/* ================= 작성 — 머리 · 기본정보 ================= */
function estInfoFields(e){
  function f(label, key, ph, type){
    return '<label class="est-fi"><span>' + label + '</span><input type="' + (type || 'text') + '" data-est-f="' + key + '" value="' + esc(e[key] || (key === 'pyeong' ? e.pyeong : '')) + '" placeholder="' + ph + '"></label>';
  }
  return '<div class="est-info-grid">'
    + f('현장명', 'siteName', '예: 미사강변 센트럴자이 101동')
    + f('현장 주소', 'address', '공사 현장 주소')
    + f('평형', 'pyeong', '예: 24평')
    + f('고객명', 'clientName', '발주처 성함')
    + f('고객 연락처', 'clientPhone', '010-0000-0000')
    + f('견적일', 'quoteDate', '', 'date')
    + f('유효기간', 'validUntil', '', 'date')
    + f('공사기간', 'period', '예: 약 6주')
    + '<label class="est-fi est-fi-wide"><span>공사 범위</span><input data-est-f="scope" value="' + esc(e.scope || '') + '" placeholder="예: 아파트 전체 리마델링 (철거·설비·전기·목공·타일·도배·바닥·가구)"></label>'
    + '</div>'
    + '<div class="est-info-grid est-info-co">'
    + '<label class="est-fi"><span>상호</span><input data-est-f="company.name" value="' + esc(e.company && e.company.name || '') + '"></label>'
    + '<label class="est-fi"><span>대표</span><input data-est-f="company.ceo" value="' + esc(e.company && e.company.ceo || '') + '"></label>'
    + '<label class="est-fi"><span>연락처</span><input data-est-f="company.phone" value="' + esc(e.company && e.company.phone || '') + '"></label>'
    + '<label class="est-fi"><span>사업자등록번호</span><input data-est-f="company.bizNo" value="' + esc(e.company && e.company.bizNo || '') + '" placeholder="선택"></label>'
    + '<label class="est-fi est-fi-wide"><span>주소</span><input data-est-f="company.address" value="' + esc(e.company && e.company.address || '') + '" placeholder="선택"></label>'
    + '<label class="est-fi"><span>견적 담당</span><input data-est-f="manager.name" value="' + esc(e.manager && e.manager.name || '') + '"></label>'
    + '<label class="est-fi"><span>담당 연락처</span><input data-est-f="manager.phone" value="' + esc(e.manager && e.manager.phone || '') + '"></label>'
    + '</div>';
}

function estSummaryHTML(e){
  var c = estCalc(e);
  function box(k, label, value, extra, cls){
    return '<div class="es-b' + (cls ? ' ' + cls : '') + '" data-est-k="' + k + '"><i>' + label + '</i><b>' + value + '</b>' + (extra || '') + '</div>';
  }
  return '<div class="est-sum-in">'
    + box('supply', '공급가액', estWon(c.supply) + '<u>원</u>')
    + box('vat', '부가세', estWon(c.vat) + '<u>원</u>')
    + box('total', '총액', estWon(c.total) + '<u>원</u>')
    + box('cost', '직접원가', estWon(c.cost) + '<u>원</u>')
    + box('profit', '예상이익', estWon(c.profit) + '<u>원</u>')
    + box('margin', '이익률', estPct(c.margin), '<em class="es-band ' + estMarginState(c.margin) + '">' + estMarginLabel(c.margin) + '</em>', estMarginState(c.margin))
    + '</div>';
}

/* ================= 작성 — 품목 ================= */
function estRowHTML(line){
  var on = !!line;
  if (!on){
    return '';
  }
  var amt = estLineSupply(line);
  var mg = estNum(line.sale) > 0 ? ((estNum(line.sale) - estNum(line.cost)) / estNum(line.sale) * 100) : 0;
  return '<div class="est-row on" data-est-line="' + esc(line.id) + '">'
    + '<button type="button" class="est-ck on" data-act="est-toggle-item" data-id="' + esc(line.id) + '" aria-pressed="true" aria-label="품목 빼기">✓</button>'
    + '<div class="est-n"><b>' + esc(line.name) + '</b>' + (line.spec || line.brand ? '<em>' + esc(line.spec || line.brand) + '</em>' : '') + '</div>'
    + '<span class="est-u">' + esc(line.unit) + '</span>'
    + '<div class="est-fs">'
    + '<label><i>수량</i><input type="number" inputmode="decimal" step="0.1" min="0" data-est-item="' + esc(line.id) + '" data-est-f="qty" value="' + (estNum(line.qty) || '') + '"></label>'
    + '<label><i>판매단가</i><input type="number" inputmode="numeric" step="100" min="0" data-est-item="' + esc(line.id) + '" data-est-f="sale" value="' + (estNum(line.sale) || '') + '"></label>'
    + '<label><i>원가</i><input type="number" inputmode="numeric" step="100" min="0" data-est-item="' + esc(line.id) + '" data-est-f="cost" value="' + (estNum(line.cost) || '') + '"></label>'
    + '</div>'
    + '<span class="est-a" data-est-amt="' + esc(line.id) + '">' + estWon(amt) + '</span>'
    + '<input class="est-memo" data-est-item="' + esc(line.id) + '" data-est-f="note" value="' + esc(line.note || '') + '" placeholder="비고">'
    + '<span class="est-mg ' + estMarginState(mg) + '" data-est-mg="' + esc(line.id) + '" title="이익률 ' + estMarginLabel(mg) + '">' + estPct(mg) + '</span>'
    + '</div>';
}
function estPickRowHTML(item, line){
  var checked = !!line;
  var c = estCalc(EST.draft);
  return '<div class="est-row ' + (checked ? 'on' : 'off') + '" data-est-item-row="' + esc(item.id) + '">'
    + '<button type="button" class="est-ck' + (checked ? ' on' : '') + '" data-act="est-toggle-pick" data-id="' + esc(item.id) + '" aria-pressed="' + (checked ? 'true' : 'false') + '">' + (checked ? '✓' : '') + '</button>'
    + '<div class="est-n"><b>' + esc(item.name) + '</b><em>' + esc(item.spec || item.mid || '') + '</em></div>'
    + '<span class="est-u">' + esc(item.unit) + '</span>'
    + (checked
      ? '<div class="est-fs">'
        + '<label><i>수량</i><input type="number" inputmode="decimal" step="0.1" min="0" data-est-item="' + esc(line.id) + '" data-est-f="qty" value="' + (estNum(line.qty) || '') + '"></label>'
        + '<label><i>판매단가</i><input type="number" inputmode="numeric" step="100" min="0" data-est-item="' + esc(line.id) + '" data-est-f="sale" value="' + (estNum(line.sale) || '') + '"></label>'
        + '<label><i>원가</i><input type="number" inputmode="numeric" step="100" min="0" data-est-item="' + esc(line.id) + '" data-est-f="cost" value="' + (estNum(line.cost) || '') + '"></label>'
        + '</div>'
        + '<span class="est-a" data-est-amt="' + esc(line.id) + '">' + estWon(estLineSupply(line)) + '</span>'
        + '<input class="est-memo" data-est-item="' + esc(line.id) + '" data-est-f="note" value="' + esc(line.note || '') + '" placeholder="비고">'
        + '<span class="est-mg ' + estMarginState(estNum(line.sale) ? (estNum(line.sale) - estNum(line.cost)) / estNum(line.sale) * 100 : 0) + '" data-est-mg="' + esc(line.id) + '">' + estPct(estNum(line.sale) ? (estNum(line.sale) - estNum(line.cost)) / estNum(line.sale) * 100 : 0) + '</span>'
      : '<div class="est-fs est-fs-off"><span class="est-unit-price">' + estWon(item.sale) + '원 / ' + esc(item.unit) + '</span><span class="est-costhint">원가 ' + estWon(item.cost) + (estNum(item.cost) > estNum(item.sale) ? ' · 확인' : '') + '</span></div>'
        + '<span class="est-a est-dim">—</span>'
        + '<span class="est-memo est-dim est-memo-off">선택</span>'
        + '<span class="est-mg"></span>')
    + '</div>';
}

function estTradeSectionHTML(key){
  var trade = estDbTrade(key) || { key: key, name: key };
  var lines = (EST.draft.items || []).filter(function(l){ return l.trade === key; });
  var all = estItemsOf(key);
  var byKey = {};
  lines.forEach(function(l){ byKey[l.id] = l; });
  var dbIds = {};
  all.forEach(function(it){ dbIds[it.id] = true; });
  var custom = lines.filter(function(l){ return !dbIds[l.id]; });
  var opened = EST.open[key] !== undefined ? EST.open[key] : lines.length > 0;
  var sum = lines.reduce(function(a, l){ return a + estLineSupply(l); }, 0);
  var body = '';
  if (opened){
    body = '<div class="est-tb">'
      + '<div class="est-hrow"><span></span><span>품목 / 규격</span><span>단위</span><span>수량</span><span>판매단가</span><span>원가</span><span>금액</span><span>비고</span><span>이익률</span></div>'
      + all.map(function(it){ return estPickRowHTML(it, byKey[it.id]); }).join('')
      + custom.map(function(l){ return estRowHTML(l); }).join('')
      + (EST.add && EST.add.trade === key ? estAddFormHTML(key) : '<button type="button" class="est-addbtn" data-act="est-add-open" data-key="' + esc(key) + '">＋ ' + esc(trade.name) + '에 직접 품목 추가</button>')
      + '</div>';
  }
  return '<section class="est-trade' + (opened ? ' open' : '') + '" data-key="' + esc(key) + '">'
    + '<button type="button" class="est-th" data-act="est-trade" data-key="' + esc(key) + '">'
    + '<span class="est-tn">' + esc(trade.name) + '</span>'
    + '<span class="est-tc">' + lines.length + (all.length ? '/' + all.length : '') + '</span>'
    + '<span class="est-ta">' + (sum ? estWon(sum) : '') + '</span>'
    + '<span class="est-tx" aria-hidden="true">⌄</span>'
    + '</button>' + body + '</section>';
}

function estAddFormHTML(tradeKey){
  return '<div class="est-addform">'
    + '<b>품목 직접 추가 · ' + esc(estTradeName(tradeKey)) + '</b>'
    + '<div class="est-af-grid">'
    + '<label><i>품목명</i><input data-est-add="name" placeholder="예: 헤링본 강마루 시공" autocomplete="off"></label>'
    + '<label><i>규격·브랜드</i><input data-est-add="spec" placeholder="선택"></label>'
    + '<label><i>단위</i><select data-est-add="unit">' + EST_UNITS.map(function(u){ return '<option' + ((EST.add && EST.add.unit === u) ? ' selected' : '') + '>' + u + '</option>'; }).join('') + '</select></label>'
    + '<label><i>수량</i><input type="number" inputmode="decimal" step="0.1" data-est-add="qty" value="1"></label>'
    + '<label><i>판매단가</i><input type="number" inputmode="numeric" step="100" data-est-add="sale" placeholder="0"></label>'
    + '<label><i>원가</i><input type="number" inputmode="numeric" step="100" data-est-add="cost" placeholder="0"></label>'
    + '<label class="est-af-wide"><i>비고</i><input data-est-add="note" placeholder="선택"></label>'
    + '</div>'
    + '<div class="est-af-acts"><button type="button" class="btn sm ghost" data-act="est-add-cancel">취소</button>'
    + '<button type="button" class="btn sm primary" data-act="est-add-save">추가</button></div>'
    + '</div>';
}

function estItemsHTML(){
  var e = EST.draft;
  var c = estCalc(e);
  var q = String(EST.q || '').trim().toLowerCase();
  var tools = '<div class="est-tools">'
    + '<div class="est-q"><input data-est-q value="' + esc(EST.q) + '" placeholder="품목 검색 (강마루·장판·도어락)" autocomplete="off"></div>'
    + '<button type="button" class="est-tool' + (EST.selOnly ? ' on' : '') + '" data-act="est-selonly">선택만</button>'
    + '<button type="button" class="est-tool" data-act="est-openall">전체 펼침</button>'
    + '<button type="button" class="est-tool" data-act="est-closeall">접기</button>'
    + '</div>';

  if (q){
    var hits = (EST.db.items || []).filter(function(it){
      return (it.name + ' ' + it.mid + ' ' + estTradeName(it.trade)).toLowerCase().indexOf(q) >= 0;
    }).slice(0, 80);
    var lines = {};
    (e.items || []).forEach(function(l){ lines[l.id] = l; });
    return tools
      + '<div class="est-hits"><b>' + hits.length + '건</b>' + (hits.length >= 80 ? ' · 검색어를 좁혀 주세요' : '')
      + '<div class="est-tb">' + hits.map(function(it){ return estPickRowHTML(it, lines[it.id]); }).join('') + '</div></div>';
  }

  var sections = (EST.db.trades || []).map(function(t){
    var has = (e.items || []).some(function(l){ return l.trade === t.key; });
    if (EST.selOnly && !has) return '';
    return estTradeSectionHTML(t.key);
  }).join('');
  var selCount = (e.items || []).length;
  var foot = selCount ? '<div class="est-items-foot">선택 ' + selCount + '개 · 공급가 ' + estWon(c.supply) + '원</div>' : '';
  return tools + '<div class="est-trades">' + sections + '</div>' + foot;
}

/* ================= 작성 — 집계 ================= */
function estSummaryHTMLTab(){
  var e = EST.draft;
  var c = estCalc(e);
  if (!c.count){
    return '<div class="est-empty sm"><b>아직 고른 품목이 없어요</b><p>품목 탭에서 공종별로 품목을 체크하면 여기에 공종별 집계가 나옵니다.</p></div>';
  }
  var rows = c.trades.map(function(t){
    var vat = Math.round(t.supply * EST_VAT);
    var profit = t.supply - t.cost;
    var mg = t.supply ? profit / t.supply * 100 : 0;
    return '<tr><td>' + esc(t.name) + '</td><td>' + t.count + '</td>'
      + '<td class="r">' + estWon(t.supply) + '</td><td class="r">' + estWon(vat) + '</td>'
      + '<td class="r">' + estWon(t.supply + vat) + '</td><td class="r">' + estWon(t.cost) + '</td>'
      + '<td class="r' + (profit < 0 ? ' neg' : '') + '">' + estWon(profit) + '</td>'
      + '<td class="r ' + estMarginState(mg) + '">' + estPct(mg) + '</td></tr>';
  }).join('');
  var comp = c.comp;
  var compSum = comp.mat + comp.labor + comp.out + comp.trans + comp.exp;
  var compRows = [
    ['재료비', comp.mat], ['노무비', comp.labor], ['외주·시공', comp.out], ['운반·양중', comp.trans], ['경비·장비', comp.exp]
  ].map(function(r){
    var p = compSum ? Math.round(r[1] / compSum * 100) : 0;
    return '<div class="est-comp"><span>' + r[0] + '</span><b>' + estWon(r[1]) + '</b><i style="width:' + p + '%"></i><em>' + p + '%</em></div>';
  }).join('');
  var cards = c.trades.map(function(t){
    var vat = Math.round(t.supply * EST_VAT);
    var profit = t.supply - t.cost;
    var mg = t.supply ? profit / t.supply * 100 : 0;
    return '<div class="est-srow"><div class="cs-top"><b>' + esc(t.name) + '</b><em>' + t.count + '개</em>'
      + '<strong>' + estWon(t.supply + vat) + '</strong></div>'
      + '<div class="cs-sub">공급 ' + estWon(t.supply) + ' · 원가 ' + estWon(t.cost) + ' · 이익 <i class="' + (profit < 0 ? 'neg' : '') + '">' + estWon(profit) + ' (' + estPct(mg) + ')</i></div></div>';
  }).join('');
  var cardsHTML = '<div class="est-slist">' + cards
    + '<div class="est-srow total"><div class="cs-top"><b>합계</b><em>' + c.count + '개</em><strong>' + estWon(c.total) + '</strong></div>'
    + '<div class="cs-sub">공급 ' + estWon(c.supply) + ' · 부가세 ' + estWon(c.vat) + ' · 원가 ' + estWon(c.cost) + ' · 이익 ' + estWon(c.profit) + ' (' + estPct(c.margin) + ')</div></div></div>';
  return '<div class="est-sumtab">'
    + '<div class="est-sumhead"><b>공종별 집계</b><span>' + c.count + '개 품목 · ' + c.trades.length + '개 공종</span></div>'
    + cardsHTML
    + '<div class="est-tablewrap"><table class="est-table"><thead><tr><th>공종</th><th>품목</th><th>공급가액</th><th>부가세</th><th>합계(VAT)</th><th>원가</th><th>이익</th><th>이익률</th></tr></thead>'
    + '<tbody>' + rows + '</tbody>'
    + '<tfoot><tr><th colspan="2">합계</th><th class="r">' + estWon(c.supply) + '</th><th class="r">' + estWon(c.vat) + '</th><th class="r">' + estWon(c.total) + '</th><th class="r">' + estWon(c.cost) + '</th><th class="r' + (c.profit < 0 ? ' neg' : '') + '">' + estWon(c.profit) + '</th><th class="r">' + estPct(c.margin) + '</th></tr></tfoot></table></div>'
    + '<div class="est-compbox"><b>직접원가 구성</b>' + compRows + '<p>품목 원가를 재료·노무·외주·운반·경비로 나눈 값입니다(원가를 고치면 같은 비율로 따라갑니다).</p></div>'
    + (c.flagged || c.low ? '<div class="est-warnbox' + (c.flagged ? '' : ' low') + '">'
        + (c.flagged ? '원가가 판매단가보다 높은 품목 <b>' + c.flagged + '건</b>' : '')
        + (c.flagged && c.low ? ' · ' : '')
        + (c.low ? '이익률 15% 미만 품목 <b>' + c.low + '건</b>' : '')
        + ' — 단가를 확인해 주세요(기본 목표 15~25%).</div>' : '')
    + '</div>';
}

/* ================= 작성 — 변경·추가공사 ================= */
function estChangesHTML(){
  var e = EST.draft;
  var list = Array.isArray(e.changes) ? e.changes : (e.changes = []);
  var c = estCalc(e);
  var rows = list.map(function(ch, i){
    return '<tr data-est-ch="' + esc(ch.id) + '">'
      + '<td>' + (i + 1) + '</td>'
      + '<td><input type="date" data-est-chf="date" value="' + esc(ch.date || '') + '"></td>'
      + '<td><select data-est-chf="kind">' + EST_CHANGE_KIND.map(function(k){ return '<option' + (ch.kind === k ? ' selected' : '') + '>' + k + '</option>'; }).join('') + '</select></td>'
      + '<td><select data-est-chf="trade">' + (EST.db.trades || []).map(function(t){ return '<option value="' + esc(t.key) + '"' + (ch.trade === t.key ? ' selected' : '') + '>' + esc(t.name) + '</option>'; }).join('') + '</select></td>'
      + '<td><input data-est-chf="content" value="' + esc(ch.content || '') + '" placeholder="변경 내용 · 사유"></td>'
      + '<td><input data-est-chf="spec" value="' + esc(ch.spec || '') + '" placeholder="규격·수량"></td>'
      + '<td><input type="number" inputmode="numeric" step="1000" data-est-chf="amount" value="' + (estNum(ch.amount) || '') + '" placeholder="증감 공급가"></td>'
      + '<td class="r" data-est-chvat="' + esc(ch.id) + '">' + estWon(Math.round(estNum(ch.amount) * EST_VAT)) + '</td>'
      + '<td><select data-est-chf="status">' + EST_CHANGE_STATUS.map(function(s){ return '<option' + (ch.status === s ? ' selected' : '') + '>' + s + '</option>'; }).join('') + '</select></td>'
      + '<td><button type="button" class="est-delbtn" data-act="est-ch-del" data-id="' + esc(ch.id) + '" aria-label="변경 줄 삭제">✕</button></td>'
      + '</tr>';
  }).join('');
  return '<div class="est-chg">'
    + '<div class="est-sumhead"><b>변경 · 추가 · 삭제 공사</b><span>승인·완료된 건만 최종 금액에 반영됩니다</span></div>'
    + '<div class="est-tablewrap"><table class="est-table est-table-ch"><thead><tr><th>No</th><th>요청일</th><th>구분</th><th>공종</th><th>변경 내용 · 사유</th><th>규격·수량</th><th>증감 공급가</th><th>부가세</th><th>승인</th><th></th></tr></thead>'
    + '<tbody>' + rows + '</tbody></table></div>'
    + '<button type="button" class="est-addbtn" data-act="est-ch-add">＋ 변경 · 추가공사 줄 추가</button>'
    + '<div class="est-chsum">'
    + '<div><i>당초 공급가</i><b>' + estWon(c.supply) + '</b></div>'
    + '<div><i>승인 증감(VAT 포함)</i><b>' + estWon(c.change.total) + '</b></div>'
    + '<div><i>대기 중 증감</i><b>' + estWon(c.change.wait) + '</b></div>'
    + '<div class="on"><i>최종 계약금액(VAT 포함)</i><b>' + estWon(c.finalTotal) + '</b></div>'
    + '</div></div>';
}

/* ================= 고객용 견적서 (A4) ================= */
function estDocMeta(e){
  return {
    company: e.company || {},
    manager: e.manager || {}
  };
}
function estDocPages(e){
  var c = estCalc(e);
  var lines = (e.items || []).slice().sort(function(a, b){
    var ta = estDbTrade(a.trade), tb = estDbTrade(b.trade);
    return (ta ? ta.order : 99) - (tb ? tb.order : 99);
  });
  /* 공종 머리 + 품목 줄을 블록으로 만들어 A4 한 장에 담기는 만큼씩 나눈다. */
  var blocks = [];
  var by = {};
  lines.forEach(function(l){ (by[l.trade] = by[l.trade] || []).push(l); });
  Object.keys(by).sort(function(a, b){
    var ta = estDbTrade(a), tb = estDbTrade(b);
    return (ta ? ta.order : 99) - (tb ? tb.order : 99);
  }).forEach(function(key){
    var arr = by[key];
    blocks.push({ type: 'trade', key: key, name: estTradeName(key) });
    arr.forEach(function(l){ blocks.push({ type: 'line', line: l, trade: key }); });
  });
  var first = 15, next = 24, lastMax = 16;
  var pages = [], cur = [], budget = first;
  blocks.forEach(function(b){
    if (cur.length + 1 > budget && cur.length){ pages.push(cur); cur = []; budget = next; }
    cur.push(b);
  });
  if (cur.length) pages.push(cur);
  if (!pages.length) pages.push([]);
  /* 마지막 장에는 합계·조건·서명이 들어가므로 줄을 조금 덜 담는다. */
  /* 공종 제목만 페이지 맨 아래에 남지 않게 다음 장으로 넘긴다. */
  for (var pi = 0; pi < pages.length - 1; pi++){
    var pg = pages[pi];
    while (pg.length > 1 && pg[pg.length - 1].type === 'trade'){
      pages[pi + 1].unshift(pg.pop());
    }
  }
  if (pages.length > 1 && pages[pages.length - 1].length > lastMax){
    var tail = pages[pages.length - 1];
    pages[pages.length - 1] = tail.slice(0, lastMax);
    pages.push(tail.slice(lastMax));
  }
  return { pages: pages, calc: c };
}

function estDocHeaderHTML(e, pageNo, pageCount){
  var co = e.company || {}, mgr = e.manager || {};
  return '<div class="ed-head">'
    + '<div class="ed-co"><b>' + esc(co.name || '하우즈(주)') + '</b>'
    + '<span>' + (co.bizNo ? '사업자등록번호 ' + esc(co.bizNo) + ' · ' : '') + '대표 ' + esc(co.ceo || '') + ' · ' + esc(co.phone || '') + '</span>'
    + (co.address ? '<span>' + esc(co.address) + '</span>' : '')
    + '</div>'
    + '<div class="ed-ttl"><h1>견적서</h1><span>' + (pageCount > 1 ? pageNo + ' / ' + pageCount : 'ESTIMATE') + '</span></div>'
    + '</div>';
}
function estDocInfoHTML(e){
  var mgr = e.manager || {};
  return '<table class="ed-info"><tbody>'
    + '<tr><th>공사명</th><td colspan="3">' + esc(e.siteName || '') + '</td></tr>'
    + '<tr><th>현장 주소</th><td colspan="3">' + esc(e.address || '') + '</td></tr>'
    + '<tr><th>발주처</th><td>' + esc(e.clientName || '') + '</td><th class="w">연락처</th><td>' + esc(e.clientPhone || '') + '</td></tr>'
    + '<tr><th>견적일</th><td>' + esc(String(e.quoteDate || '').slice(0, 10)) + '</td><th class="w">유효기간</th><td>' + esc(String(e.validUntil || '').slice(0, 10)) + '</td></tr>'
    + '<tr><th>공사기간</th><td>' + esc(e.period || '') + '</td><th class="w">견적 담당</th><td>' + esc((mgr.name || '') + (mgr.phone ? ' · ' + mgr.phone : '')) + '</td></tr>'
    + '<tr><th>공사 범위</th><td colspan="3">' + esc(e.scope || '') + '</td></tr>'
    + '</tbody></table>';
}
function estDocTotalsHTML(e){
  var c = estCalc(e);
  return '<div class="ed-tot">'
    + '<div><i>공급가액</i><b>' + estWon(c.supply) + '</b></div>'
    + '<div><i>부가세</i><b>' + estWon(c.vat) + '</b></div>'
    + '<div class="on"><i>총액 (VAT 포함)</i><b>' + estWon(c.total) + '</b></div>'
    + (c.change.total ? '<div><i>승인 변경공사 (VAT 포함)</i><b>' + estWon(c.change.total) + '</b></div>'
      + '<div class="on"><i>최종 계약금액 (VAT 포함)</i><b>' + estWon(c.finalTotal) + '</b></div>' : '')
    + '</div>';
}
function estDocConditionsHTML(){
  var list = (EST.db && EST.db.conditions || []).filter(function(c){ return c.apply !== '별도'; }).slice(0, 12);
  if (!list.length) return '';
  return '<div class="ed-cond"><b>견적 조건 · 유의사항</b><ul>'
    + list.map(function(c){ return '<li><em>' + esc(c.kind) + '</em>' + esc(c.item) + ' — ' + esc(c.text) + (c.memo ? ' (' + esc(c.memo) + ')' : '') + '</li>'; }).join('')
    + '</ul></div>';
}
function estDocPageHTML(e, blocks, pageNo, pageCount, isLast, noStart){
  var no = noStart || 0;
  var rows = blocks.map(function(b){
    if (b.type === 'trade'){
      return '<tr class="ed-tr"><td colspan="7">' + esc(b.name) + '</td></tr>';
    }
    var l = b.line;
    var amt = estLineSupply(l);
    no++;
    return '<tr><td class="c">' + no + '</td><td>' + esc(l.name) + '</td><td>' + esc(l.spec || l.brand || '') + '</td>'
      + '<td class="c">' + esc(l.unit) + '</td><td class="r">' + (estNum(l.qty) || '') + '</td>'
      + '<td class="r">' + estWon(l.sale) + '</td><td class="r">' + estWon(amt) + '</td></tr>';
  }).join('');
  var head = '<div class="ed-tablewrap"><table class="ed-table"><thead><tr><th class="c no">No</th><th>품명 / 시공 내용</th><th>규격 · 브랜드</th><th class="c">단위</th><th class="r">수량</th><th class="r">단가</th><th class="r">금액</th></tr></thead><tbody>'
    + rows + '</tbody></table></div>';
  return '<section class="est-page ed-page">'
    + estDocHeaderHTML(e, pageNo, pageCount)
    + (pageNo === 1 ? estDocInfoHTML(e) : '<div class="ed-cont">' + esc(e.siteName || '') + ' 견적서 계속</div>')
    + head
    + (pageNo === 1 ? '<div class="ed-note">※ 상기 금액은 부가세 별도 기준이며, 총액은 부가세를 포함한 금액입니다.</div>' : '')
    + (isLast ? estDocTotalsHTML(e) + estDocConditionsHTML() + estDocSignHTML() : '')
    + '<div class="ed-foot">' + esc(e.company && e.company.name || '하우즈(주)') + ' · ' + esc(e.siteName || '') + ' · ' + esc(String(e.quoteDate || '').slice(0, 10)) + '</div>'
    + '</section>';
}
function estDocSignHTML(){
  return '<div class="ed-sign">'
    + '<div><i>발주처 확인</i><span>서명 / 인</span></div>'
    + '<div><i>시공사 확인</i><span>' + esc((EST.draft && EST.draft.company && EST.draft.company.name) || '하우즈(주)') + '</span></div>'
    + '</div>'
    + '<p class="ed-terms">위 견적에 동의하며, 변경·추가 공사는 서면 승인 후 진행합니다.</p>';
}
function estDocHTML(e){
  var built = estDocPages(e);
  var pages = built.pages;
  var no = 0;
  var out = pages.map(function(blocks, i){
    var html = estDocPageHTML(e, blocks, i + 1, pages.length, i === pages.length - 1, no);
    no += blocks.filter(function(b){ return b.type === 'line'; }).length;
    return html;
  }).join('');
  return { html: '<div class="est-doc" data-est-doc="1">' + out + '</div>', pages: pages.length };
}

function estDocTabHTML(){
  var e = EST.draft;
  var built = estDocHTML(e);
  return '<div class="est-doctools">'
    + '<span>고객용 견적서 · A4 ' + built.pages + '장</span>'
    + '<div><button type="button" class="btn sm ghost" data-act="est-print">인쇄</button>'
    + '<button type="button" class="btn sm primary" data-act="est-pdf">PDF 저장</button></div>'
    + '</div>'
    + '<div class="est-docview">' + built.html + '</div>';
}

/* ================= 작성 화면 ================= */
function estEditorHTML(){
  var e = EST.draft;
  if (!e) return '';
  var c = estCalc(e);
  var tabs = [
    ['items', '품목', c.count],
    ['sum', '집계', c.trades.length],
    ['changes', '변경·추가', (e.changes || []).length],
    ['doc', '고객용', '']
  ];
  var body = EST.tab === 'sum' ? estSummaryHTMLTab()
    : EST.tab === 'changes' ? estChangesHTML()
      : EST.tab === 'doc' ? estDocTabHTML()
        : estItemsHTML();
  return '<div class="est-ed" data-est-ed="1">'
    + '<div class="est-ehead">'
    + '<button type="button" class="est-back" data-act="est-back" aria-label="견적서 목록">‹</button>'
    + '<input class="est-title" data-est-f="siteName" value="' + esc(e.siteName || '') + '" placeholder="현장명을 입력하세요" autocomplete="off">'
    + '<span class="est-save" id="estSaveState">' + (EST.saving ? '저장 중…' : (EST.dirty ? '저장 대기' : '저장됨')) + '</span>'
    + '</div>'
    + '<button type="button" class="est-infobar" data-act="est-info">'
    + '<span>' + esc(e.pyeong || '평형 미입력') + ' · ' + esc(String(e.quoteDate || '').slice(0, 10)) + (e.validUntil ? ' · 유효 ' + esc(String(e.validUntil).slice(5, 10)) : '') + '</span>'
    + '<b>기본정보 ⌄</b></button>'
    + (EST.infoOpen ? '<div class="est-info" id="estInfo">' + estInfoFields(e) + '</div>' : '')
    + '<div class="est-sum" id="estSum">' + estSummaryHTML(e) + '</div>'
    + '<div class="est-tabs" role="tablist">'
    + tabs.map(function(t){
      return '<button type="button" role="tab" class="' + (EST.tab === t[0] ? 'on' : '') + '" data-act="est-tab" data-tab="' + t[0] + '" aria-selected="' + (EST.tab === t[0]) + '">' + t[1] + (t[2] !== '' ? '<em>' + t[2] + '</em>' : '') + '</button>';
    }).join('')
    + '</div>'
    + '<div class="est-body" id="estBody">' + body + '</div>'
    + '</div>';
}

/* ================= 진입 · 동작 ================= */
function renderEstimateView(view){
  if (PARTNER_MODE || CLIENT_MODE) return;
  document.body.classList.add('est-view');
  var need = !EST.db;
  if (need){
    view.innerHTML = '<div class="est-list"><div class="est-loading"><span class="spinner"></span>견적 단가DB를 불러오는 중…</div></div>';
    estLoadDb().then(function(){ renderEstimateView(view); }).catch(function(err){
      view.innerHTML = '<div class="est-list"><div class="est-empty"><b>단가DB를 불러오지 못했어요</b><p>' + esc(err.message || '') + '</p><button type="button" class="btn primary" data-act="est-reload">다시 시도</button></div></div>';
    });
    return;
  }
  /* 다른 화면에서 돌아오면 목록부터. */
  if (EST.view === 'edit' && !EST.draft) EST.view = 'list';
  if (EST.view === 'edit' && EST.draft){
    /* 폴링·다른 기기 저장으로 화면이 다시 그려질 때 입력 중이면 건드리지 않는다. */
    var focus = document.activeElement;
    if (!EST.force && focus && view.contains(focus) && (focus.tagName === 'INPUT' || focus.tagName === 'SELECT')){
      estRefreshNumbers();
      return;
    }
    EST.force = false;
    var scroll = (document.getElementById('estBody') || {}).scrollTop || 0;
    view.innerHTML = estEditorHTML();
    var b = document.getElementById('estBody');
    if (b && EST.tab === 'doc') b.scrollTop = 0; else if (b) b.scrollTop = scroll;
    estRefreshNumbers();
    return;
  }
  view.innerHTML = estListHTML();
}

function estOpenEditor(id){
  var e = estFind(id);
  if (!e) { toast('견적서를 찾지 못했어요'); return; }
  EST.draft = estClone(e);
  if (!Array.isArray(EST.draft.items)) EST.draft.items = [];
  if (!Array.isArray(EST.draft.changes)) EST.draft.changes = [];
  if (!EST.draft.company) EST.draft.company = {};
  if (!EST.draft.manager) EST.draft.manager = {};
  EST.id = id;
  EST.view = 'edit';
  EST.tab = 'items';
  EST.q = '';
  EST.add = null;
  EST.open = {};
  EST.draft.items.forEach(function(l){ EST.open[l.trade] = true; });
  /* 아직 고른 품목이 없으면 앞 공정 3개(가설·보양 · 철거 · 설비)를 펼쳐 둔다. */
  if (!EST.draft.items.length){
    (EST.db.trades || []).slice(0, 3).forEach(function(t){ EST.open[t.key] = true; });
  }
  EST.dirty = false;
  renderView();
  window.scrollTo({ top: 0 });
  /* 고른 품목이 있으면 그 첫 줄이 바로 보이게 내려 둔다(설계·실측 빈 공종을 지나치지 않게). */
  setTimeout(function(){
    var body = document.getElementById('estBody');
    var first = body ? body.querySelector('.est-row.on') : null;
    if (!body || !first) return;
    var br = first.getBoundingClientRect(), bb = body.getBoundingClientRect();
    body.scrollTop = Math.max(0, body.scrollTop + (br.top - bb.top) - 6);
  }, 120);
}

function estNew(){
  var db = EST.db || {};
  var co = db.company || {};
  var pyeong = '';
  var cur = currentSite();
  var id = 'est_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
  var e = {
    id: id,
    siteName: cur ? (cur.name || '') : '',
    address: cur ? (cur.address || '') : '',
    pyeong: (cur && cur.pyeong) || '',
    clientName: (cur && cur.clientName) || '',
    clientPhone: (cur && cur.clientPhone) || '',
    quoteDate: todayStr(),
    validUntil: estDayAdd(14),
    period: '',
    scope: '아파트 전체 리마델링 (철거·설비·전기·목공·타일·도배·바닥·가구)',
    company: { name: co.name || '하우즈(주)', ceo: co.ceo || '김강민', phone: co.phone || '010-7318-4030', bizNo: co.bizNo || '', address: co.address || '' },
    manager: { name: '김강민', phone: '010-7318-4030' },
    items: [], changes: [],
    createdAt: new Date().toISOString(), updatedAt: new Date().toISOString()
  };
  state.estimates = (state.estimates || []).concat([e]);
  estOpenEditor(id);
  estSave(true);
}

function estCopy(id){
  var e = estFind(id);
  if (!e) return;
  var cp = estClone(e);
  cp.id = 'est_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
  cp.siteName = (e.siteName || '현장') + ' (복사)';
  cp.quoteDate = todayStr();
  cp.createdAt = cp.updatedAt = new Date().toISOString();
  state.estimates = (state.estimates || []).concat([cp]);
  estSaveOne(cp).then(function(){ renderView(); toast('견적서를 복사했어요'); });
}
function estDelete(id){
  var e = estFind(id);
  if (!e) return;
  hhConfirm('이 견적서를 삭제할까요?\n' + (e.siteName || '제목 없는 견적서') + '\n삭제하면 되돌릴 수 없습니다.', function(){
    state.estimates = (state.estimates || []).filter(function(x){ return x.id !== id; });
    if (EST.id === id){ EST.view = 'list'; EST.draft = null; EST.id = ''; }
    apiPost({ action: 'delete-estimate', id: id }).then(function(body){
      if (body && Array.isArray(body.estimates)) state.estimates = body.estimates;
      renderView();
      toast('견적서를 삭제했어요');
    }).catch(function(err){
      toast(err.message || '삭제하지 못했어요');
      renderView();
    });
  }, '삭제', '취소');
}

function estSaveOne(est){
  return apiPost({ action: 'save-estimate', estimate: est }).then(function(body){
    if (body && Array.isArray(body.estimates)) state.estimates = body.estimates;
    return body;
  });
}
function estSave(force){
  if (!EST.draft) return Promise.resolve();
  clearTimeout(EST.timer);
  var e = EST.draft;
  e.updatedAt = new Date().toISOString();
  EST.saving = true;
  estSaveState('저장 중…');
  var copy = estClone(e);
  return estSaveOne(copy).then(function(){
    EST.saving = false;
    EST.dirty = false;
    estSaveState('저장됨');
  }).catch(function(err){
    EST.saving = false;
    EST.dirty = true;
    estSaveState('저장 실패 — 다시 시도');
    toast(err.message || '견적서를 저장하지 못했어요');
  });
}
function estQueueSave(){
  EST.dirty = true;
  estSaveState('저장 대기');
  clearTimeout(EST.timer);
  EST.timer = setTimeout(function(){ estSave(); }, 1200);
}
function estSaveState(text){
  var el = document.getElementById('estSaveState');
  if (el) el.textContent = text;
}

/* 숫자만 다시 계산해 화면에 반영 (입력 중 포커스를 잃지 않게) */
function estRefreshNumbers(){
  if (!EST.draft) return;
  var c = estCalc(EST.draft);
  var sum = document.getElementById('estSum');
  if (sum) sum.innerHTML = estSummaryHTML(EST.draft);
  (EST.draft.items || []).forEach(function(l){
    var amt = document.querySelector('[data-est-amt="' + l.id + '"]');
    if (amt) amt.textContent = estWon(estLineSupply(l));
    var mg = document.querySelector('[data-est-mg="' + l.id + '"]');
    if (mg){
      var v = estNum(l.sale) ? (estNum(l.sale) - estNum(l.cost)) / estNum(l.sale) * 100 : 0;
      mg.textContent = estPct(v);
      mg.classList.remove('warn', 'low', 'ok', 'high');
      mg.classList.add(estMarginState(v));
    }
  });
  /* 변경 줄 VAT */
  (EST.draft.changes || []).forEach(function(ch){
    var el = document.querySelector('[data-est-chvat="' + ch.id + '"]');
    if (el) el.textContent = estWon(Math.round(estNum(ch.amount) * EST_VAT));
  });
  /* 고객용 탭은 합계가 바뀌면 문서를 다시 그린다(입력 중이 아닐 때만). */
  if (EST.tab === 'doc'){
    var focus = document.activeElement;
    var typing = focus && focus.closest && focus.closest('.est-page, .est-ed') && (focus.tagName === 'INPUT' || focus.tagName === 'SELECT');
    if (!typing){
      var body = document.getElementById('estBody');
      if (body) body.innerHTML = estDocTabHTML();
    }
  }
}

/* 품목 체크 */
function estToggleItem(itemId){
  var e = EST.draft;
  var line = (e.items || []).filter(function(l){ return l.id === itemId || l.id === 'ck_' + itemId; })[0];
  if (line){
    e.items = e.items.filter(function(l){ return l !== line; });
    estQueueSave();
    renderView();
    return;
  }
  var item = estDbItem(itemId);
  if (!item) return;
  var qty = 1;
  if (item.unit === '평'){
    var p = parseFloat(String(e.pyeong || '').replace(/[^0-9.]/g, ''));
    if (isFinite(p) && p > 0) qty = p;
  }
  e.items.push({
    id: item.id, trade: item.trade, mid: item.mid || '', name: item.name,
    spec: item.spec || '', brand: item.brand || '', unit: item.unit,
    qty: qty, sale: estNum(item.sale), cost: estNum(item.cost),
    mat: item.mat, labor: item.labor, out: item.out, trans: item.trans, exp: item.exp,
    note: ''
  });
  estQueueSave();
  renderView();
}

function estAddItem(){
  var f = EST.add;
  if (!f || !EST.draft) return;
  var name = String(f.name || '').trim();
  if (!name){ toast('품목명을 입력해 주세요'); return; }
  var line = {
    id: estLineId(), trade: f.trade, mid: '직접 입력', name: name,
    spec: String(f.spec || ''), brand: '', unit: f.unit || '식',
    qty: estNum(f.qty) || 1, sale: estNum(f.sale), cost: estNum(f.cost),
    mat: 0, labor: 0, out: 0, trans: 0, exp: 0, note: String(f.note || '')
  };
  EST.draft.items.push(line);
  EST.open[f.trade] = true;
  EST.add = null;
  estQueueSave();
  renderView();
  toast('품목을 추가했어요');
}

function estAddChange(){
  var e = EST.draft;
  if (!e) return;
  if (!Array.isArray(e.changes)) e.changes = [];
  e.changes.push({
    id: 'ch' + Date.now().toString(36),
    date: todayStr(), kind: '추가', trade: (EST.db.trades[0] || {}).key || '기타',
    content: '', spec: '', amount: 0, status: '요청'
  });
  estQueueSave();
  renderView();
}

/* 입력 (위임) */
function estSetPath(obj, path, value){
  var parts = path.split('.');
  var o = obj;
  for (var i = 0; i < parts.length - 1; i++){
    o[parts[i]] = o[parts[i]] || {};
    o = o[parts[i]];
  }
  o[parts[parts.length - 1]] = value;
}

function estBindInputs(){
  document.addEventListener('input', function(ev){
    var t = ev.target;
    if (!t || !t.getAttribute) return;
    /* 품목 줄 */
    var lineId = t.getAttribute('data-est-item');
    if (lineId && EST.draft){
      var line = (EST.draft.items || []).filter(function(l){ return l.id === lineId; })[0];
      if (line){
        var f = t.getAttribute('data-est-f');
        if (f === 'qty' || f === 'sale' || f === 'cost') line[f] = estNum(t.value);
        else line[f] = t.value;
        estRefreshNumbers();
        estQueueSave();
      }
      return;
    }
    /* 기본정보 · 회사정보 */
    var infoF = t.getAttribute('data-est-f');
    if (infoF && EST.draft && t.closest && t.closest('.est-ed')){
      if (infoF === 'siteName'){
        EST.draft.siteName = t.value;
        var bar = document.querySelector('.est-infobar span');
        if (bar) bar.textContent = (EST.draft.pyeong || '평형 미입력') + ' · ' + String(EST.draft.quoteDate || '').slice(0, 10);
      } else {
        estSetPath(EST.draft, infoF, t.value);
      }
      estQueueSave();
      if (EST.tab === 'doc') estRefreshNumbers();
      return;
    }
    /* 변경 줄 */
    var chId = t.getAttribute('data-est-chf');
    if (chId && EST.draft && t.closest && t.closest('[data-est-ch]')){
      var row = t.closest('[data-est-ch]');
      var id = row.getAttribute('data-est-ch');
      var ch = (EST.draft.changes || []).filter(function(x){ return x.id === id; })[0];
      if (ch){
        ch[chId] = chId === 'amount' ? estNum(t.value) : t.value;
        estRefreshNumbers();
        estQueueSave();
      }
      return;
    }
    /* 직접 추가 폼 */
    var addF = t.getAttribute('data-est-add');
    if (addF){
      if (!EST.add) EST.add = { trade: (t.closest('.est-trade') || {}).getAttribute ? t.closest('.est-trade').getAttribute('data-key') : '기타' };
      EST.add[addF] = t.value;
    }
    /* 검색 */
    if (t.hasAttribute('data-est-q')){
      EST.q = t.value;
      var body = document.getElementById('estBody');
      if (body){
        var pos = t.selectionStart;
        body.innerHTML = estItemsHTML();
        var q = document.querySelector('[data-est-q]');
        if (q){ q.focus(); try { q.setSelectionRange(pos, pos); } catch(e){} }
      }
    }
  }, true);

  document.addEventListener('change', function(ev){
    var t = ev.target;
    if (!t || !t.getAttribute) return;
    if (t.getAttribute('data-est-chf') && EST.draft && t.closest && t.closest('[data-est-ch]')){
      var id = t.closest('[data-est-ch]').getAttribute('data-est-ch');
      var ch = (EST.draft.changes || []).filter(function(x){ return x.id === id; })[0];
      if (ch){ ch[t.getAttribute('data-est-chf')] = t.value; estQueueSave(); estRefreshNumbers(); }
    }
  }, true);
}

/* 동작 처리 — app-events 의 클릭 위임에서 부른다. */
function estimateAct(act, el){
  /* 사용자가 누른 동작은 입력 중이어도 화면을 다시 그린다(검색창에 커서가 있어도 탭이 바뀌게). */
  EST.force = true;
  var id = el.getAttribute('data-id') || '';
  switch (act){
    case 'est-reload': EST.db = null; renderView(); break;
    case 'est-new': estNew(); break;
    case 'est-open': estOpenEditor(id); break;
    case 'est-copy': estCopy(id); break;
    case 'est-del': estDelete(id); break;
    case 'est-back':
      if (EST.dirty) estSave();
      EST.view = 'list'; EST.draft = null; EST.id = '';
      renderView(); window.scrollTo({ top: 0 });
      break;
    case 'est-info': EST.infoOpen = !EST.infoOpen; renderView(); break;
    case 'est-tab':
      EST.tab = el.getAttribute('data-tab') || 'items';
      renderView();
      break;
    case 'est-trade': {
      var key = el.getAttribute('data-key');
      var now = EST.open[key] !== undefined ? EST.open[key] : (EST.draft.items || []).some(function(l){ return l.trade === key; });
      EST.open[key] = !now;
      EST.add = null;
      renderView();
      break;
    }
    case 'est-openall':
      (EST.db.trades || []).forEach(function(t){ EST.open[t.key] = true; });
      renderView(); break;
    case 'est-closeall':
      EST.open = {};
      (EST.db.trades || []).forEach(function(t){ EST.open[t.key] = false; });
      renderView(); break;
    case 'est-selonly':
      EST.selOnly = !EST.selOnly; renderView(); break;
    case 'est-toggle-pick':
      estToggleItem(el.getAttribute('data-id'));
      break;
    case 'est-add-open':
      EST.add = { trade: el.getAttribute('data-key'), unit: '식', qty: 1, name: '', spec: '', sale: '', cost: '', note: '' };
      EST.open[el.getAttribute('data-key')] = true;
      renderView();
      setTimeout(function(){ var i = document.querySelector('[data-est-add="name"]'); if (i) i.focus(); }, 60);
      break;
    case 'est-add-cancel': EST.add = null; renderView(); break;
    case 'est-add-save': estAddItem(); break;
    case 'est-ch-add': estAddChange(); break;
    case 'est-ch-del': {
      var cid = el.getAttribute('data-id');
      EST.draft.changes = (EST.draft.changes || []).filter(function(c){ return c.id !== cid; });
      estQueueSave(); renderView(); break;
    }
    case 'est-print': estPrint(); break;
    case 'est-pdf': estPdf(); break;
  }
  EST.force = false;
}

/* ================= 인쇄 · PDF ================= */
function estPrint(){
  if (!EST.draft) return;
  var root = document.getElementById('estPrintRoot');
  if (!root) return;
  var built = estDocHTML(EST.draft);
  root.innerHTML = built.html;
  root.hidden = false;
  document.body.classList.add('est-printing');
  var done = function(){
    document.body.classList.remove('est-printing');
    root.hidden = true;
    root.innerHTML = '';
    window.removeEventListener('afterprint', done);
  };
  window.addEventListener('afterprint', done);
  setTimeout(function(){ try { window.print(); } catch(e){} }, 120);
  setTimeout(done, 60000);
}

function estPdf(){
  if (!EST.draft || EST.pdfBusy) return;
  var e = EST.draft;
  EST.pdfBusy = true;
  var host = document.createElement('div');
  host.className = 'est-pdf-host';
  document.body.appendChild(host);
  var built = estDocHTML(e);
  host.innerHTML = built.html;
  var name = (e.siteName || '현장').replace(/[\\/:*?"<>|]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 50) || '현장';
  var file = name + '-견적서-' + (String(e.quoteDate || '').slice(0, 10) || todayStr()) + '.pdf';
  toast('PDF로 저장하는 중…', null, 20000);
  Promise.all([loadPdfScript('html2canvas'), loadPdfScript('jspdf')]).then(function(){
    if (!window.html2canvas || !(window.jspdf && window.jspdf.jsPDF)) throw new Error('PDF 도구를 불러오지 못했어요');
    var pages = Array.prototype.slice.call(host.querySelectorAll('.est-page'));
    if (!pages.length) throw new Error('저장할 견적서가 없어요');
    var pdf = new window.jspdf.jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
    var pageW = 210, pageH = 297;
    var chain = Promise.resolve();
    pages.forEach(function(pg, i){
      chain = chain.then(function(){
        return window.html2canvas(pg, pvCanvasOpts(pg)).then(function(canvas){
          if (i) pdf.addPage();
          var k = Math.min(pageW / canvas.width, pageH / canvas.height);
          var w = canvas.width * k, h = canvas.height * k;
          pdf.addImage(canvas.toDataURL('image/jpeg', 0.95), 'JPEG', (pageW - w) / 2, (pageH - h) / 2, w, h);
        });
      });
    });
    return chain.then(function(){ pdf.save(file); });
  }).then(function(){
    toast('PDF로 저장했어요 · ' + file, null, 4200);
  }).catch(function(err){
    toast((err && err.message ? err.message : 'PDF 저장을 못 했어요') + ' · 인쇄 창으로 열게요', null, 4200);
    setTimeout(function(){ estPrint(); }, 400);
  }).then(function(){
    host.parentNode && host.parentNode.removeChild(host);
    EST.pdfBusy = false;
  });
}

/* 부팅 — 입력 위임은 한 번만 건다. */
(function(){
  if (typeof document === 'undefined') return;
  function boot(){ try { estBindInputs(); } catch(e){} }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
