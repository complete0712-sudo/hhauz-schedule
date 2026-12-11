/* 오하우 — v40.46 견적서 (계약 · 정산)
   `견적서 양식.xlsm` 을 앱 안으로 옮긴 순수 견적 장부.
   · 단가DB(공종 대분류 · 품목 · 단위 · 판매단가 · 원가) 기반 산출
   · 공사 순서로 재배열한 품목, 인건비는 각 공종 맨 아래
   · 마루/장판(장판 1.8~5.0T · 헤링본 추가)
   · 계약관리 · 손익관리와 연동하지 않는다(자동 덮어쓰기 · 지출 반영 없음) — 독립 데이터 `estimates`
   화면: 목록 → 작성(품목 · 집계 · 변경·추가 · 고객용) → 인쇄/PDF
   (v40.46b) 견적서를 열면 고른 첫 품목이 바로 보이게 스크롤하고, 저장 표시 폭을 고정했다. */
'use strict';

var EST_DB_URL = '/data/estimate-db.json?v=40.70';
var EST_UNITS = ['평', '㎡', 'm', '식', '개', '세트', '회', '품', '롤', 'BOX', '짝', '개소', 'H', '회로', '구', '1T', '자'];
var EST_CHANGE_KIND = ['추가', '변경', '삭제'];
var EST_CHANGE_STATUS = ['요청', '승인', '완료', '반려'];
var EST_VAT = 0.1;

var EST = {
  db: null, dbLoading: null,
  view: 'list', id: '', tab: 'items',
  open: {}, q: '', selOnly: false, space: '', menu: '', filter: false,
  chgTab: 'edit', chgFilter: '', chgMenu: '', chgAdd: null, chgPick: false,
  add: null, draft: null, saving: false, timer: null, dirty: false, infoOpen: false,
  lastFocus: null, pdfBusy: false, siteGate: true
};

/* ================= 아이콘 (선 스타일 · 현재 팔레트의 색을 그대로 쓴다) ================= */
var EST_ICON_PATHS = {
  layers: '<path d="M12 3 3 7.6l9 4.6 9-4.6L12 3Z"/><path d="m3 12.2 9 4.6 9-4.6"/><path d="m3 16.8 9 4.6 9-4.6"/>',
  chart: '<path d="M4 20V10.5M10 20V4.5M16 20v-6.5M21 20H3"/>',
  plus: '<circle cx="12" cy="12" r="8.6"/><path d="M12 8.2v7.6M8.2 12h7.6"/>',
  user: '<circle cx="12" cy="8.2" r="3.6"/><path d="M5.2 20c0-3.6 3-6.2 6.8-6.2s6.8 2.6 6.8 6.2"/>',
  search: '<circle cx="11" cy="11" r="6.4"/><path d="m15.8 15.8 4.2 4.2"/>',
  filter: '<path d="M4 6.5h16M7 12h10M10 17.5h4"/>',
  file: '<path d="M7 3.2h7l4 4v13.6H7z"/><path d="M14 3.2v4h4"/>',
  printer: '<path d="M7.5 9V4h9v5"/><rect x="4" y="9" width="16" height="7" rx="1.6"/><path d="M7.5 16h9v4.5h-9z"/>',
  box: '<path d="M4 8.2 12 4l8 4.2v7.6L12 20l-8-4.2z"/><path d="M4 8.2 12 12.4l8-4.2M12 12.4V20"/>',
  hammer: '<path d="m13.6 3.8 6.6 6.6-3 3-6.6-6.6z"/><path d="m10.8 7 4.4 4.4"/><path d="M9.4 9.6 4 15l3.4 3.4 5.4-5.4"/>',
  tile: '<rect x="3.6" y="3.6" width="7.4" height="7.4" rx="1"/><rect x="13" y="3.6" width="7.4" height="7.4" rx="1"/><rect x="3.6" y="13" width="7.4" height="7.4" rx="1"/><rect x="13" y="13" width="7.4" height="7.4" rx="1"/>',
  film: '<rect x="3.2" y="5" width="17.6" height="14" rx="2"/><path d="M7.4 5v14M16.6 5v14M3.2 9.4h4.2M3.2 14.6h4.2M16.6 9.4h4.2M16.6 14.6h4.2"/>',
  cabinet: '<rect x="4.2" y="3.4" width="15.6" height="17.2" rx="1.8"/><path d="M12 3.4v17.2M7.6 10.4h1.2M15.2 10.4h1.2"/>',
  roller: '<rect x="3.4" y="4.6" width="11.4" height="4.8" rx="1.2"/><path d="M9.1 9.4v4.2h6.1v5.6"/>',
  bolt: '<path d="M13.2 2.6 5.6 13.2h5.6l-1 8.2 7.6-10.6h-5.6z"/>',
  window: '<rect x="4" y="4" width="16" height="16" rx="1.6"/><path d="M12 4v16M4 12h16"/>',
  drop: '<path d="M12 3c4 5 6 7.6 6 10.2a6 6 0 0 1-12 0C6 10.6 8 8 12 3Z"/>',
  truck: '<path d="M3.2 6.6h10.6v8.6H3.2z"/><path d="M13.8 10h3.6l3.4 3.4v1.8h-7z"/><circle cx="7.2" cy="17.4" r="1.9"/><circle cx="17.2" cy="17.4" r="1.9"/>',
  check: '<path d="m4.4 12.4 4.8 4.8L19.6 6.8"/>',
  wrench: '<path d="M14.2 3.4a5 5 0 0 0-3.8 8.2L4.6 17.4l2.4 2.4 5.8-5.8a5 5 0 0 0 8-4.4l-3 3-2.8-2.8 3-3a5 5 0 0 0-3.8-3.4Z"/>',
  ruler: '<path d="m3.6 15.4 11.8-11.8 4.6 4.6L8.2 20z"/><path d="m7.4 11.6 2 2M10.2 8.8l2 2M13 6l2 2"/>',
  eye: '<path d="M2.6 12S6 5.8 12 5.8 21.4 12 21.4 12 18 18.2 12 18.2 2.6 12 2.6 12Z"/><circle cx="12" cy="12" r="2.6"/>',
  dot: '<circle cx="12" cy="12" r="8.4"/><path d="M12 8.4v.2M12 12v3.6"/>',
  chevron: '<path d="m6.4 9.4 5.6 5.4 5.6-5.4"/>',
  dots: '<circle cx="12" cy="5.6" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="12" cy="18.4" r="1.4"/>',
  minus: '<path d="M6 12h12"/>',
  plusline: '<path d="M12 6v12M6 12h12"/>',
  trash: '<path d="M4.6 7h14.8M9.4 7V4.6h5.2V7M7 7l.9 13h8.2L17 7"/>',
  calendar: '<rect x="3.6" y="5.4" width="16.8" height="15" rx="2"/><path d="M3.6 10h16.8M8.2 3.4v3.6M15.8 3.4v3.6"/>',
  history: '<circle cx="12" cy="12" r="8.4"/><path d="M12 7.4V12l3.2 2"/>',
  compare: '<path d="M4 19V9M9.4 19V5M14.8 19v-6.6M20.2 19v-9.4"/>',
  copy: '<rect x="8.6" y="8.6" width="11" height="11" rx="2"/><path d="M15.4 8.6V6.4a2 2 0 0 0-2-2H6.4a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h2.2"/>',
  change: '<path d="M4.4 9.2a7.6 7.6 0 0 1 13-2.6l2.4 2.2"/><path d="M19.6 4.4v4.6h-4.6"/><path d="M19.6 14.8a7.6 7.6 0 0 1-13 2.6L4.2 15.2"/><path d="M4.4 19.6v-4.6h4.6"/>',
  save: '<path d="M5 4.4h11l3.4 3.4v11.8H5z"/><path d="M8.4 4.4v5.2h7V4.4M8.4 19.6v-6h7.2v6"/>'
};
function estIcon(k, cls){
  var p = EST_ICON_PATHS[k] || EST_ICON_PATHS.dot;
  return '<svg class="ei' + (cls ? ' ' + cls : '') + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + p + '</svg>';
}
var EST_TRADE_ICON = {
  '설계': 'ruler', '실측': 'ruler', '가설': 'box', '철거': 'box', '설비': 'drop',
  '방수': 'drop', '에어컨': 'bolt', '전기': 'bolt', '창호': 'window', '금속': 'wrench',
  '목공': 'hammer', '유리': 'window', '타일': 'tile', '욕실': 'drop', '중문': 'cabinet',
  '필름': 'film', '도장': 'roller', '도배': 'roller', '마루': 'tile', '가구': 'cabinet',
  '실리콘': 'drop', '청소': 'eye', '준공': 'check', '운반': 'truck', '감리': 'eye',
  'A/S': 'wrench', '기타': 'dot'
};
function estTradeIcon(key){ return estIcon(EST_TRADE_ICON[key] || 'box'); }
function estDotDate(v){
  var t = String(v || '').slice(0, 10);
  return t ? t.replace(/-/g, '.') : '';
}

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
/* v40.60 — 작성·저장 완료 시각 표시 (#40263). 예: `12.10 00:53 완료` / `2026.12.10 00:53` */
function estStamp(iso){
  if (!iso) return '';
  var d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  return (d.getMonth() + 1) + '.' + pad2(d.getDate()) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
}
function estStampFull(iso){
  if (!iso) return '';
  var d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  return d.getFullYear() + '.' + pad2(d.getMonth() + 1) + '.' + pad2(d.getDate()) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
}
function estStampLine(e){
  if (!e) return '';
  var made = estStamp(e.createdAt), saved = estStamp(e.updatedAt);
  return '<span class="est-stamp" id="estStamp">'
    + (made ? '작성 ' + esc(made) : '')
    + (saved ? (made ? ' · ' : '') + '저장 ' + esc(saved) + ' 완료' : '')
    + '</span>';
}
function estDayAdd(days){
  var d = new Date(); d.setDate(d.getDate() + days);
  return estDateStr(d);
}
function estDateStr(d){
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
function estLineId(){ return 'el' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
function estTradeKey(key){ return EST_TRADE_MERGE[key] || key; }
function estDbTrade(key){ key = estTradeKey(key); return (EST.db && EST.db.trades || []).filter(function(t){ return t.key === key; })[0] || null; }
function estTradeName(key){ var t = estDbTrade(key); return t ? t.name : key; }
function estTradeNote(key){ var t = estDbTrade(key); return t ? (t.note || '') : ''; }
function estItemsOf(key){ return (EST.db && EST.db.items || []).filter(function(it){ return it.trade === key && !it.hide; }); }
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
      estDbMerge(db);
      EST.db = db;
      EST.dbLoading = null;
      return db;
    })
    .catch(function(err){ EST.dbLoading = null; throw err; });
  return EST.dbLoading;
}

/* ================= v41.4 견적 항목 정리 =================
   대표님 지시: "견적서의 공종별 세부 분리된 항목이 인터넷 보편적 견적서보다 너무 분리되어 있다면 병합/변경.
   단 너무 합쳐서 기시성이 떨어질 항목은 진행하지 말 것."
   · 단가DB 파일(견적서 엑셀에서 만드는 estimate-db.json)은 그대로 두고, 불러온 뒤 여기서 한 번 정리한다
     → 엑셀로 단가DB 를 다시 만들어도 정리가 그대로 따라간다.
   · 공종 27개 → 22개: 품목 1~2개짜리 작은 공종을 보편 견적서처럼 옆 공종에 붙인다.
   · 같은 일을 두 줄로 나눈 품목은 한 줄로(금액 합은 그대로), 같은 일을 단위만 달리 둔 중복 품목은 목록에서 숨긴다.
   · 예전 견적서에 저장된 옛 품목·옛 공종 줄은 그대로 열리고 금액도 그대로다(숨긴 품목은 직접 추가 품목처럼 보인다).
   · 합치지 않은 것(기시성): 인건비 기술자/준기술자/보조, 도기·수전 보급형/브랜드, 마루 등급, 창호 브랜드·종류,
     에어컨 대수, 탄성코트 1곳/추가(단가가 다름), 욕실별 타일 박스. */
var EST_TRADE_MERGE = { '실측': '설계', '운반': '가설', '준공': '감리', 'A/S': '감리', '실리콘': '청소' };
var EST_TRADE_RENAME = {
  '설계': ['설계·실측', '도면·실측·먹매김'],
  '가설': ['가설·보양·양중', '보양·동의·자재 양중'],
  '감리': ['감리·준공·A/S', '감리·준공 점검·하자 보수'],
  '청소': ['실리콘·청소', '코킹 마감·공정·입주 청소']
};
/* 두 줄 → 한 줄 (욕실 1곳·1식 기준 단가를 더한다) */
var EST_ITEM_MERGE = [
  { id: 'e540', from: ['e021', 'e037'], trade: '철거', mid: '욕실 철거', name: '욕실 철거 (타일·도기·천장재)', spec: '욕실 1곳 · 폐기물 반출 별도', unit: '개소' },
  { id: 'e541', from: ['e036', 'e051'], trade: '철거', mid: '전기·잡철물 철거', name: '전기·액세서리 철거 (전등·콘센트·인터폰·도어락)', spec: '세대 1식', unit: '식' }
];
/* 작은 부속을 세트에 넣는다 — 청소건은 보편 견적서에서 욕실 액세서리 세트에 들어간다. */
var EST_ITEM_FOLD = [{ id: 'e286', into: ['e281', 'e282'], label: '청소건 포함' }];
/* 같은 일 · 다른 단위 중복 — 34평 기본 견적이 쓰는 쪽(본)만 목록에 남긴다. */
var EST_ITEM_HIDE = { e164: 'e188', e180: 'e189' };
/* 공종 자리 바꿈 — 욕실 타일 일괄(개소) 두 줄은 타일 일이라 타일 공종으로. */
var EST_ITEM_MOVE = { e295: { trade: '타일', mid: '욕실 타일 일괄' }, e296: { trade: '타일', mid: '욕실 타일 일괄' } };
var EST_MONEY_F = ['sale', 'cost', 'mat', 'labor', 'out', 'trans', 'exp'];

function estDbMerge(db){
  if (!db || db.merged) return db;
  var items = Array.isArray(db.items) ? db.items : [];
  var byId = {};
  items.forEach(function(it){ byId[it.id] = it; });
  db.trades = (db.trades || []).filter(function(t){ return !EST_TRADE_MERGE[t.key]; }).map(function(t){
    var r = EST_TRADE_RENAME[t.key];
    return r ? Object.assign({}, t, { name: r[0], note: r[1] }) : t;
  });
  items.forEach(function(it){
    if (EST_TRADE_MERGE[it.trade]){ if (!it.mid) it.mid = it.trade; it.trade = EST_TRADE_MERGE[it.trade]; }
    var mv = EST_ITEM_MOVE[it.id];
    if (mv){ it.trade = mv.trade; it.mid = mv.mid; }
    if (EST_ITEM_HIDE[it.id]){ it.hide = true; it.into = EST_ITEM_HIDE[it.id]; }
  });
  EST_ITEM_MERGE.forEach(function(m){
    if (byId[m.id]) return;
    var src = m.from.map(function(id){ return byId[id]; }).filter(Boolean);
    if (src.length !== m.from.length) return;
    var it = { id: m.id, trade: m.trade, mid: m.mid, name: m.name, brand: '', spec: m.spec, unit: m.unit, kind: 'work',
      note: '병합: ' + src.map(function(x){ return x.name; }).join(' + '), merged: m.from.slice() };
    EST_MONEY_F.forEach(function(f){ it[f] = src.reduce(function(a, x){ return a + estNum(x[f]); }, 0); });
    var at = items.indexOf(src[0]);
    items.splice(at < 0 ? items.length : at, 0, it);
    byId[m.id] = it;
    src.forEach(function(x){ x.hide = true; x.into = m.id; });
  });
  EST_ITEM_FOLD.forEach(function(f){
    var part = byId[f.id];
    if (!part || part.hide) return;
    f.into.forEach(function(id){
      var it = byId[id];
      if (!it) return;
      EST_MONEY_F.forEach(function(k){ it[k] = estNum(it[k]) + estNum(part[k]); });
      it.name = String(it.name).replace(/\)$/, ' · ' + f.label + ')');
      if (it.name.indexOf(f.label) < 0) it.name += ' (' + f.label + ')';
    });
    part.hide = true; part.into = f.into[0];
  });
  db.items = items;
  db.merged = 1;
  return db;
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
    var tk = estTradeKey(line.trade);
    var t = by[tk] || (by[tk] = { key: tk, name: estTradeName(tk), supply: 0, cost: 0, count: 0 });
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
  var chg = { sum: 0, wait: 0, count: 0, all: 0 };
  (est.changes || []).forEach(function(c){
    if (c.inc === false) return;
    var amt = estChgAmount(c);
    if (c.status === '승인' || c.status === '완료') chg.sum += amt;
    else if (c.status !== '반려') chg.wait += amt;
    if (c.status !== '반려') chg.all += amt;
    chg.count++;
  });
  chg.vat = Math.round(chg.sum * EST_VAT);
  chg.total = chg.sum + chg.vat;
  chg.allVat = Math.round(chg.all * EST_VAT);
  chg.allTotal = chg.all + chg.allVat;
  out.change = chg;
  out.finalTotal = out.total + chg.total;
  return out;
}

/* ================= 변경·추가견적 ================= */
function estChgAmount(ch){
  if (ch.qty !== undefined && ch.qty !== null && ch.sale !== undefined && ch.sale !== null){
    return (ch.kind === '삭제' ? -1 : 1) * Math.round(estNum(ch.qty) * estNum(ch.sale));
  }
  return estNum(ch.amount);
}
function estChgNorm(ch){
  if (!ch || typeof ch !== 'object') return ch;
  if (!ch.id) ch.id = 'ch' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
  if (!ch.kind) ch.kind = '추가';
  if (ch.qty === undefined || ch.qty === null) ch.qty = 1;
  if (ch.sale === undefined || ch.sale === null) ch.sale = Math.abs(estNum(ch.amount));
  if (!ch.unit) ch.unit = '식';
  if (ch.name === undefined || ch.name === null) ch.name = ch.content || '';
  if (!ch.content) ch.content = ch.name || '';
  if (ch.inc === undefined) ch.inc = true;
  ch.amount = estChgAmount(ch);
  return ch;
}
function estChgList(){
  var arr = (EST.draft && EST.draft.changes) || [];
  return arr.map(estChgNorm);
}
function estChgCounts(){
  var o = { '': 0, '추가': 0, '변경': 0, '삭제': 0 };
  estChgList().forEach(function(c){ o['']++; o[c.kind] = (o[c.kind] || 0) + 1; });
  return o;
}
function estChangeSummaryHTML(e){
  var c = estCalc(e);
  var allT = c.change.allTotal || 0;
  return '<div class="hr"><span>기존 견적금액 <u class="hr-note">VAT 포함</u></span><b>' + estWon(c.total) + '<u>원</u></b></div>'
    + '<div class="hr"><span>추가·변경금액 <u class="hr-note">VAT 포함</u></span><b class="' + (allT < 0 ? 'neg' : 'pos') + '">' + (allT > 0 ? '+' : '') + estWon(allT) + '<u>원</u></b></div>'
    + '<div class="hr total"><span>변경 후 총액</span><b>' + estWon(c.total + allT) + '<u>원</u></b></div>'
    + '<div class="hr-sub"><span>공급가 ' + estWon(c.supply + c.change.all) + ' · 부가세 ' + estWon(c.total + allT - c.supply - c.change.all) + '</span>'
    + '<em class="es-band ' + (c.change.wait ? 'low' : 'ok') + '">' + (c.change.wait ? '대기 ' + estWon(c.change.wait) : '확정 반영') + '</em></div>';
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
      + '<div class="ec-meta">' + esc(String(e.quoteDate || '').slice(0, 10) || '—') + ' · 품목 ' + c.count + '개'
      +   (e.updatedAt ? '<b class="ec-stamp">' + esc(estStamp(e.updatedAt)) + ' 저장 완료</b>' : '')
      + '</div>'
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
  var st = estMarginState(c.margin);
  return '<div class="hr"><span>공급가액</span><b>' + estWon(c.supply) + '<u>원</u></b></div>'
    + '<div class="hr"><span>부가세(10%)</span><b>' + estWon(c.vat) + '<u>원</u></b></div>'
    + '<div class="hr total"><span>총 견적금액</span><b>' + estWon(c.total) + '<u>원</u></b></div>'
    + '<div class="hr-sub"><span>원가 ' + estWon(c.cost) + ' · 이익 ' + estWon(c.profit) + '</span>'
    + (c.count ? '<em class="es-band ' + st + '">이익률 ' + estPct(c.margin) + ' ' + estMarginLabel(c.margin) + '</em>'
      : '<em class="es-band">품목을 고르면 이익률이 나옵니다</em>') + '</div>';
}

/* 수량 칸 — − / 값 / + . 값을 눌러 직접 입력할 수도 있다(v40.48 표 구성). */
function estQtyStep(line){
  var q = estNum(line.qty);
  return '<div class="est-step' + (line.qa ? ' qa' : '') + '">'
    + '<button type="button" data-act="est-step" data-id="' + esc(line.id) + '" data-step="-1" aria-label="수량 줄이기">' + estIcon('minus') + '</button>'
    + '<input type="number" inputmode="decimal" step="1" min="1" data-est-item="' + esc(line.id) + '" data-est-f="qty" value="' + (q ? (Math.round(q * 100) / 100) : '') + '" aria-label="수량">'
    + '<button type="button" data-act="est-step" data-id="' + esc(line.id) + '" data-step="1" aria-label="수량 늘리기">' + estIcon('plusline') + '</button>'
    + '</div>';
}
/* 한 줄 — [체크] 품목명/규격 · 단위 · 수량 · 단가(판) · 금액 · ⋮ (시안 #39470 표) */
function estLineRowHTML(line){
  var mg = estNum(line.sale) > 0 ? ((estNum(line.sale) - estNum(line.cost)) / estNum(line.sale) * 100) : 0;
  var open = EST.menu === line.id;
  var row = '<div class="est-row on' + (open ? ' menu' : '') + '" data-est-line="' + esc(line.id) + '" data-est-item-row="' + esc(line.id) + '">'
    + '<button type="button" class="est-ck on" data-act="est-toggle-item" data-id="' + esc(line.id) + '" aria-pressed="true" aria-label="품목 빼기">' + estIcon('check') + '</button>'
    + '<div class="est-n"><b>' + esc(line.name) + '</b>' + (line.spec || line.brand ? '<em>' + esc(line.spec || line.brand) + '</em>' : '') + qaLineNoteHTML(line) + '</div>'
    + '<span class="est-u">' + esc(line.unit) + '</span>'
    + estQtyStep(line)
    + '<input class="est-p" type="number" inputmode="numeric" step="100" min="0" data-est-item="' + esc(line.id) + '" data-est-f="sale" value="' + (estNum(line.sale) || '') + '" aria-label="판매단가">'
    + '<span class="est-a ' + estMarginState(mg) + '" data-est-amt="' + esc(line.id) + '">' + estWon(estLineSupply(line)) + '<u>원</u></span>'
    + '<button type="button" class="est-more' + (open ? ' on' : '') + '" data-act="est-menu" data-id="' + esc(line.id) + '" aria-label="상세 편집" aria-expanded="' + (open ? 'true' : 'false') + '">' + estIcon('dots') + '</button>'
    + '</div>';
  if (open){
    row += '<div class="est-det" data-est-det="' + esc(line.id) + '">'
      + '<label><i>판매단가</i><input type="number" inputmode="numeric" step="100" min="0" data-est-item="' + esc(line.id) + '" data-est-f="sale" value="' + (estNum(line.sale) || '') + '"></label>'
      + '<label><i>원가</i><input type="number" inputmode="numeric" step="100" min="0" data-est-item="' + esc(line.id) + '" data-est-f="cost" value="' + (estNum(line.cost) || '') + '"></label>'
      + '<label class="est-det-note"><i>비고</i><input data-est-item="' + esc(line.id) + '" data-est-f="note" value="' + esc(line.note || '') + '" placeholder="예: 자재 등급 · 현장 조건"></label>'
      + '<div class="est-det-foot"><span class="est-mg ' + estMarginState(mg) + '" data-est-mg="' + esc(line.id) + '">이익률 ' + estPct(mg) + ' · ' + estMarginLabel(mg) + '</span>'
      + '<button type="button" class="est-del" data-act="est-del-line" data-id="' + esc(line.id) + '">' + estIcon('trash') + '품목 삭제</button></div>'
      + '</div>';
  }
  return row;
}

/* 고르지 않은(체크 전) 품목 줄 — 같은 표 열에 흐리게 */
function estPickRowHTML(item, line){
  if (line) return estLineRowHTML(line);
  return '<div class="est-row off" data-est-item-row="' + esc(item.id) + '">'
    + '<button type="button" class="est-ck" data-act="est-toggle-pick" data-id="' + esc(item.id) + '" aria-pressed="false" aria-label="품목 담기"></button>'
    + '<div class="est-n"><b>' + esc(item.name) + '</b><em>' + esc(item.spec || item.mid || '') + '</em></div>'
    + '<span class="est-u">' + esc(item.unit) + '</span>'
    + '<span class="est-qtyoff">—</span>'
    + '<span class="est-p est-p-off">' + estWon(item.sale) + '</span>'
    + '<span class="est-a est-dim">—</span>'
    + '<span class="est-more"></span>'
    + '</div>';
}

/* 직접 추가한 품목 줄 (단가DB에 없는 것) — 같은 표 구성 + ⋮ 에서 삭제 */
function estRowHTML(line){ return estLineRowHTML(line); }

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
  var totalN = all.length + custom.length;
  var allSel = totalN > 0 && lines.length >= totalN;
  var body = '';
  if (opened){
    body = '<div class="est-tb">'
      /* v41.4 — 창호·타일 계산기(app-estcalc.js): 크기만 넣으면 수량·금액 자동, [견적에 반영]으로 아래 품목을 채운다.
         v41.4 — 철거·전기·목공·욕실·필름·도장·도배·마루 계산기도 같은 자리에. */
      + (typeof estCalcHTML === 'function' ? estCalcHTML(key) : '')
      + '<div class="est-hrow">'
      +   '<button type="button" class="est-ck est-ckall' + (allSel && lines.length ? ' on' : '') + '" data-act="est-trade-all" data-key="' + esc(key) + '"'
      +     ' aria-pressed="' + (allSel && lines.length ? 'true' : 'false') + '" aria-label="' + esc(trade.name) + ' 전체 선택">' + (allSel && lines.length ? estIcon('check') : '') + '</button>'
      +   '<span>품목명 / 규격</span><span>단위</span><span>수량</span><span>단가(판)</span><span class="r">금액</span><span></span></div>'
      + all.map(function(it){ return estPickRowHTML(it, byKey[it.id]); }).join('')
      + custom.map(function(l){ return estRowHTML(l); }).join('')
      + '<div class="est-tfoot" data-est-tfoot="' + esc(key) + '">'
      +   '<span>선택 <b>' + lines.length + '</b>개 / 전체 <b>' + totalN + '</b>개</span>'
      +   '<span>소계(선택) <b>' + estWon(sum) + '</b>원</span></div>'
      + (EST.add && EST.add.trade === key ? estAddFormHTML(key) : '<button type="button" class="est-addbtn" data-act="est-add-open" data-key="' + esc(key) + '">' + estIcon('plusline') + esc(trade.name) + '에 직접 품목 추가</button>')
      + '</div>';
  }
  return '<section class="est-trade' + (opened ? ' open' : '') + '" data-key="' + esc(key) + '">'
    + '<button type="button" class="est-th" data-act="est-trade" data-key="' + esc(key) + '" aria-expanded="' + (opened ? 'true' : 'false') + '">'
    + '<span class="est-tic">' + estTradeIcon(key) + '</span>'
    + '<span class="est-tn">' + esc(trade.name) + '</span>'
    + '<span class="est-tc">' + (lines.length ? lines.length + ' / ' + totalN + '개' : totalN + '개') + '</span>'
    + '<span class="est-ta">' + (sum ? estWon(sum) + '<u>원</u>' : '') + '</span>'
    + '<span class="est-tx" aria-hidden="true">' + estIcon('chevron') + '</span>'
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
  var space = EST.space || '';
  var trades = (EST.db.trades || []);
  var tools = '<div class="est-tools">'
    + '<label class="est-space"><select data-est-space aria-label="공종 선택"><option value="">전체 공종</option>'
    + trades.map(function(t){ return '<option value="' + esc(t.key) + '"' + (space === t.key ? ' selected' : '') + '>' + esc(t.name) + '</option>'; }).join('')
    + '</select>' + estIcon('chevron') + '</label>'
    + '<div class="est-q">' + estIcon('search') + '<input data-est-q value="' + esc(EST.q) + '" placeholder="품목명, 규격, 자재명 검색" autocomplete="off"></div>'
    + '<button type="button" class="est-tool' + (EST.selOnly ? ' on' : '') + '" data-act="est-filter" aria-label="필터">' + estIcon('filter') + '</button>'
    + '</div>'
    + (EST.filter ? '<div class="est-filterbar">'
        + '<button type="button" data-act="est-selonly" class="' + (EST.selOnly ? 'on' : '') + '">선택한 품목만</button>'
        + '<button type="button" data-act="est-openall">전체 펼치기</button>'
        + '<button type="button" data-act="est-closeall">전체 접기</button>'
        + '</div>' : '');

  if (q){
    var hits = (EST.db.items || []).filter(function(it){
      if (space && it.trade !== space) return false;
      if (it.hide) return false;
      return (it.name + ' ' + it.mid + ' ' + estTradeName(it.trade)).toLowerCase().indexOf(q) >= 0;
    }).slice(0, 80);
    var lines = {};
    (e.items || []).forEach(function(l){ lines[l.id] = l; });
    return tools
      + '<div class="est-hits"><b>' + hits.length + '건</b>' + (hits.length >= 80 ? ' · 검색어를 좁혀 주세요' : '')
      + '<div class="est-tb"><div class="est-hrow"><span></span><span>품목 / 상세내용</span><span>단위</span><span>단가</span><span>수량</span><span>금액</span><span></span></div>'
      + hits.map(function(it){ return estPickRowHTML(it, lines[it.id]); }).join('') + '</div></div>';
  }

  var sections = trades.map(function(t){
    if (space && t.key !== space) return '';
    var has = (e.items || []).some(function(l){ return l.trade === t.key; });
    if (EST.selOnly && !has) return '';
    return estTradeSectionHTML(t.key);
  }).join('');
  return qaBarHTML() + (typeof ecNavHTML === 'function' ? ecNavHTML() : '') + tools + '<div class="est-trades">' + sections + '</div>';
}

function estSummaryHTMLTab(){
  var e = EST.draft;
  var c = estCalc(e);
  if (!c.count){
    return '<div class="est-empty sm"><b>아직 고른 품목이 없어요</b><p>품목 탭에서 공종별로 품목을 체크하면 여기에 공종별 집계가 나옵니다.</p></div>';
  }
  /* v40.69 — 집계 한 페이지 맞춤(#41445)
     · PC: 공종 표(왼쪽) + 직접원가 구성·단가 경고(오른쪽) 2열. 표 행을 콤팩트하게 줄여 15~20공종이 한 화면에.
     · 폰: 공종마다 2줄 카드를 쌓지 않고, 한 줄짜리 초슬림 칸을 2열로 깔아 세로 길이를 절반으로.
     숫자는 estCalc 결과 그대로 — 계산식은 바꾸지 않았다. */
  var rows = c.trades.map(function(t){
    var vat = Math.round(t.supply * EST_VAT);
    var profit = t.supply - t.cost;
    var mg = t.supply ? profit / t.supply * 100 : 0;
    return '<tr><td>' + esc(t.name) + '</td><td class="r">' + t.count + '</td>'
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
    var pc = compSum ? Math.round(r[1] / compSum * 100) : 0;
    return '<div class="est-comp"><span>' + r[0] + '</span><b>' + estWon(r[1]) + '</b><i style="width:' + pc + '%"></i><em>' + pc + '%</em></div>';
  }).join('');

  /* 폰용 — 한 줄 칸: 공종(건수) · 합계(VAT) · 이익률 */
  var cards = c.trades.map(function(t){
    var vat = Math.round(t.supply * EST_VAT);
    var profit = t.supply - t.cost;
    var mg = t.supply ? profit / t.supply * 100 : 0;
    return '<div class="est-srow"><b><span>' + esc(t.name) + '</span><em>' + t.count + '</em></b>'
      + '<strong' + (profit < 0 ? ' class="neg"' : '') + '>' + estWon(t.supply + vat) + '</strong>'
      + '<i class="' + estMarginState(mg) + '">' + estPct(mg) + '</i></div>';
  }).join('');

  var warn = (c.flagged || c.low) ? '<div class="est-warnbox' + (c.flagged ? '' : ' low') + '">'
    + (c.flagged ? '원가가 판매단가보다 높은 품목 <b>' + c.flagged + '건</b>' : '')
    + (c.flagged && c.low ? ' · ' : '')
    + (c.low ? '이익률 15% 미만 품목 <b>' + c.low + '건</b>' : '')
    + ' — 단가를 확인해 주세요(기본 목표 15~25%).</div>' : '';

  return '<div class="est-sumtab">'
    + '<div class="est-sumhead"><b>공종별 집계</b><span>' + c.count + '개 품목 · ' + c.trades.length + '개 공종</span></div>'
    + '<div class="est-slist">' + cards
    +   '<div class="est-srow total"><b><span>합계</span><em>' + c.count + '</em></b>'
    +     '<strong>' + estWon(c.total) + '</strong><i class="' + estMarginState(c.margin) + '">' + estPct(c.margin) + '</i></div>'
    + '</div>'
    + '<div class="est-slead">공급 ' + estWon(c.supply) + ' · 부가세 ' + estWon(c.vat) + ' · 원가 ' + estWon(c.cost) + ' · 이익 ' + estWon(c.profit) + ' (' + estPct(c.margin) + ')</div>'
    + '<div class="est-sumgrid">'
    +   '<div class="est-tablewrap"><table class="est-table"><thead><tr><th>공종</th><th class="r">품목</th><th class="r">공급가액</th><th class="r">부가세</th><th class="r">합계(VAT)</th><th class="r">원가</th><th class="r">이익</th><th class="r">이익률</th></tr></thead>'
    +   '<tbody>' + rows + '</tbody>'
    +   '<tfoot><tr><th colspan="2">합계</th><th class="r">' + estWon(c.supply) + '</th><th class="r">' + estWon(c.vat) + '</th><th class="r">' + estWon(c.total) + '</th><th class="r">' + estWon(c.cost) + '</th><th class="r' + (c.profit < 0 ? ' neg' : '') + '">' + estWon(c.profit) + '</th><th class="r">' + estPct(c.margin) + '</th></tr></tfoot></table></div>'
    +   '<div class="est-side">'
    +     '<div class="est-compbox"><b>직접원가 구성</b><div class="est-complist">' + compRows + '</div><p>품목 원가를 재료·노무·외주·운반·경비로 나눈 값입니다(원가를 고치면 같은 비율로 따라갑니다).</p></div>'
    +     warn
    +   '</div>'
    + '</div>'
    + '</div>';
}

/* ================= 작성 — 변경·추가공사 ================= */
function estChgRowHTML(ch){
  var open = EST.chgMenu === ch.id;
  var amt = estChgAmount(ch);
  var badge = ch.kind === '추가' ? 'add' : ch.kind === '삭제' ? 'del' : 'mod';
  var row = '<div class="chg-row' + (ch.inc === false ? ' off' : '') + (open ? ' menu' : '') + '" data-est-ch="' + esc(ch.id) + '">'
    + '<button type="button" class="est-ck' + (ch.inc !== false ? ' on' : '') + '" data-act="est-ch-inc" data-id="' + esc(ch.id) + '" aria-pressed="' + (ch.inc !== false) + '" aria-label="합계 포함">' + (ch.inc !== false ? estIcon('check') : '') + '</button>'
    + '<div class="chg-n"><b>' + esc(ch.name || '변경 항목') + '</b>' + (ch.spec ? '<em>' + esc(ch.spec) + '</em>' : '') + '</div>'
    + '<span class="chg-badge ' + badge + '">' + esc(ch.kind) + '</span>'
    + '<div class="est-r2"><span class="est-u">' + esc(ch.unit || '식') + '</span>'
    + '<div class="est-step">'
    + '<button type="button" data-act="est-ch-step" data-id="' + esc(ch.id) + '" data-step="-1" aria-label="수량 줄이기">' + estIcon('minus') + '</button>'
    + '<input class="no-box" type="number" inputmode="decimal" step="1" min="0" data-est-chf="qty" data-ch="' + esc(ch.id) + '" value="' + (estNum(ch.qty) || '') + '" aria-label="수량">'
    + '<button type="button" data-act="est-ch-step" data-id="' + esc(ch.id) + '" data-step="1" aria-label="수량 늘리기">' + estIcon('plusline') + '</button>'
    + '</div>'
    + '<input class="est-p no-box" type="number" inputmode="numeric" step="100" min="0" data-est-chf="sale" data-ch="' + esc(ch.id) + '" value="' + (estNum(ch.sale) || '') + '" aria-label="단가">'
    + '<span class="chg-a' + (amt < 0 ? ' neg' : '') + '">' + (amt < 0 ? '-' : '') + estWon(Math.abs(amt)) + '<u>원</u></span></div>'
    + '<button type="button" class="est-more' + (open ? ' on' : '') + '" data-act="est-ch-menu" data-id="' + esc(ch.id) + '" aria-label="상세 편집" aria-expanded="' + open + '">' + estIcon('dots') + '</button>'
    + '</div>';
  if (open){
    row += '<div class="chg-det" data-ch-det="' + esc(ch.id) + '">'
      + '<label class="cd-wide"><i>품목명</i><input class="no-box" data-est-chf="name" data-ch="' + esc(ch.id) + '" value="' + esc(ch.name || '') + '" placeholder="예: 주방 상판 변경"></label>'
      + '<label class="cd-wide"><i>상세내용</i><input class="no-box" data-est-chf="spec" data-ch="' + esc(ch.id) + '" value="' + esc(ch.spec || '') + '" placeholder="예: 인조대리석 → 세라믹 상판"></label>'
      + '<label><i>구분</i><select class="no-box" data-est-chf="kind" data-ch="' + esc(ch.id) + '">' + EST_CHANGE_KIND.map(function(k){ return '<option' + (ch.kind === k ? ' selected' : '') + '>' + k + '</option>'; }).join('') + '</select></label>'
      + '<label><i>공종</i><select class="no-box" data-est-chf="trade" data-ch="' + esc(ch.id) + '">' + (EST.db.trades || []).map(function(t){ return '<option value="' + esc(t.key) + '"' + (ch.trade === t.key ? ' selected' : '') + '>' + esc(t.name) + '</option>'; }).join('') + '</select></label>'
      + '<label><i>단위</i><input class="no-box" data-est-chf="unit" data-ch="' + esc(ch.id) + '" value="' + esc(ch.unit || '식') + '"></label>'
      + '<label><i>단가</i><input class="no-box" type="number" inputmode="numeric" step="100" data-est-chf="sale" data-ch="' + esc(ch.id) + '" value="' + (estNum(ch.sale) || '') + '"></label>'
      + '<label class="cd-wide"><i>비고</i><input class="no-box" data-est-chf="note" data-ch="' + esc(ch.id) + '" value="' + esc(ch.note || '') + '" placeholder="선택"></label>'
      + '<label><i>요청일</i><input class="no-box" type="date" data-est-chf="date" data-ch="' + esc(ch.id) + '" value="' + esc(ch.date || '') + '"></label>'
      + '<label><i>상태</i><select class="no-box" data-est-chf="status" data-ch="' + esc(ch.id) + '">' + EST_CHANGE_STATUS.map(function(st){ return '<option' + (ch.status === st ? ' selected' : '') + '>' + st + '</option>'; }).join('') + '</select></label>'
      + '<div class="cd-foot"><span>이익률은 품목 탭에서 관리합니다 · 금액은 공급가 기준</span>'
      + '<button type="button" class="est-del" data-act="est-ch-del" data-id="' + esc(ch.id) + '">' + estIcon('trash') + '줄 삭제</button></div>'
      + '</div>';
  }
  return row;
}

function estChgHistoryHTML(){
  var list = estChgList().slice().sort(function(a, b){ return String(b.date || '').localeCompare(String(a.date || '')); });
  if (!list.length) return '<div class="est-empty sm"><b>변경 이력이 없어요</b><p>추가·변경견적에서 줄을 만들면 요청일 순으로 여기에 쌓입니다.</p></div>';
  var rows = list.map(function(ch){
    var amt = estChgAmount(ch);
    var stc = ch.status === '승인' || ch.status === '완료' ? 'ok' : ch.status === '반려' ? 'no' : 'wait';
    return '<div class="chg-hrow" data-est-ch="' + esc(ch.id) + '">'
      + '<span class="chg-hdate">' + esc(estDotDate(ch.date) || '—') + '</span>'
      + '<span class="chg-badge ' + (ch.kind === '추가' ? 'add' : ch.kind === '삭제' ? 'del' : 'mod') + '">' + esc(ch.kind) + '</span>'
      + '<div class="chg-hn"><b>' + esc(ch.name || '변경 항목') + '</b><em>' + esc(estTradeName(ch.trade)) + (ch.spec ? ' · ' + esc(ch.spec) : '') + '</em></div>'
      + '<span class="chg-ha' + (amt < 0 ? ' neg' : '') + '">' + (amt > 0 ? '+' : '') + estWon(amt) + '원</span>'
      + '<span class="chg-hst ' + stc + '">' + esc(ch.status || '요청') + '</span>'
      + '</div>';
  }).join('');
  var c = estCalc(EST.draft);
  return '<div class="chg-hist"><div class="chg-hhead"><b>변경 이력</b><span>' + list.length + '건 · 승인분만 최종금액에 반영</span></div>'
    + rows
    + '<div class="chg-htot"><span>승인 ' + estWon(c.change.sum) + '원 · 대기 ' + estWon(c.change.wait) + '원</span><b>최종 ' + estWon(c.finalTotal) + '원</b></div></div>';
}

function estChgCompareHTML(){
  var c = estCalc(EST.draft);
  var base = {};
  (c.trades || []).forEach(function(t){ base[t.key] = t.supply; });
  var add = {}, seen = {};
  estChgList().forEach(function(ch){
    if (ch.inc === false) return;
    var k = ch.trade || '기타';
    add[k] = (add[k] || 0) + estChgAmount(ch);
    seen[k] = true;
  });
  var keys = Object.keys(base).concat(Object.keys(add).filter(function(k){ return !base[k] && !seen['b' + k]; }));
  var uniq = [];
  keys.forEach(function(k){ if (uniq.indexOf(k) < 0) uniq.push(k); });
  uniq.sort(function(a, b){
    var ta = estDbTrade(a), tb = estDbTrade(b);
    return (ta ? ta.order : 99) - (tb ? tb.order : 99);
  });
  var rows = uniq.map(function(k){
    var b = base[k] || 0, d = add[k] || 0;
    return '<tr><td>' + esc(estTradeName(k)) + '</td><td class="r">' + estWon(b) + '</td>'
      + '<td class="r ' + (d < 0 ? 'neg' : d > 0 ? 'pos' : '') + '">' + (d > 0 ? '+' : '') + estWon(d) + '</td>'
      + '<td class="r">' + estWon(b + d) + '</td></tr>';
  }).join('');
  return '<div class="chg-compare">'
    + '<div class="chg-hhead"><b>최종금액 비교</b><span>당초 견적 + 승인·대기 변경 = 최종（공급가 기준）</span></div>'
    + '<div class="est-tablewrap"><table class="est-table"><thead><tr><th>공종</th><th class="r">당초</th><th class="r">증감</th><th class="r">최종</th></tr></thead>'
    + '<tbody>' + (rows || '<tr><td colspan="4" class="chg-none">아직 변경 줄이 없습니다</td></tr>') + '</tbody>'
    + '<tfoot><tr><th>합계</th><th class="r">' + estWon(c.supply) + '</th><th class="r">' + (c.change.sum > 0 ? '+' : '') + estWon(c.change.sum) + '</th><th class="r">' + estWon(c.supply + c.change.sum) + '</th></tr></tfoot></table></div>'
    + '<div class="chg-cmp2">'
    + '<div><i>당초 총액(VAT 포함)</i><b>' + estWon(c.total) + '원</b></div>'
    + '<div><i>증감(VAT 포함)</i><b class="' + (c.change.total < 0 ? 'neg' : 'pos') + '">' + (c.change.total > 0 ? '+' : '') + estWon(c.change.total) + '원</b></div>'
    + '<div class="on"><i>변경 후 총액</i><b>' + estWon(c.finalTotal) + '원</b></div>'
    + '</div></div>';
}

function estChgPickHTML(){
  var items = EST.draft.items || [];
  if (!items.length) return '<div class="chg-pick"><div class="chg-pickh"><b>기존견적 불러오기</b><button type="button" data-act="est-ch-pick" aria-label="닫기">✕</button></div><p class="chg-none">이 견적서에 고른 품목이 없습니다. 품목 탭에서 먼저 담아 주세요.</p></div>';
  var rows = items.map(function(l){
    return '<div class="chg-prow" data-est-pickitem="' + esc(l.id) + '">'
      + '<div class="chg-pn"><b>' + esc(l.name) + '</b><em>' + esc(estTradeName(l.trade)) + ' · ' + estWon(l.sale) + '원 / ' + esc(l.unit) + '</em></div>'
      + '<button type="button" data-act="est-ch-pick-add" data-id="' + esc(l.id) + '" data-kind="변경">변경</button>'
      + '<button type="button" data-act="est-ch-pick-add" data-id="' + esc(l.id) + '" data-kind="삭제">삭제</button>'
      + '</div>';
  }).join('');
  return '<div class="chg-pick"><div class="chg-pickh"><b>기존견적 불러오기</b><button type="button" data-act="est-ch-pick" aria-label="닫기">✕</button></div>'
    + '<p class="chg-pickp">현재 견적서 품목을 변경 또는 삭제 줄로 가져옵니다. 금액은 기존 단가·수량 그대로 들어갑니다.</p>'
    + rows + '</div>';
}

function estChgAddFormHTML(){
  var a = EST.chgAdd || { name: '', spec: '', unit: '식', qty: 1, sale: '', kind: '추가', trade: (EST.db.trades[0] || {}).key };
  return '<div class="chg-addform">'
    + '<div class="chg-af-grid">'
    + '<label class="af-wide"><i>품목명</i><input class="no-box" data-chadd="name" value="' + esc(a.name) + '" placeholder="예: 주방 상판 변경"></label>'
    + '<label class="af-wide"><i>상세내용</i><input class="no-box" data-chadd="spec" value="' + esc(a.spec) + '" placeholder="예: 인조대리석 → 세라믹"></label>'
    + '<label><i>구분</i><select class="no-box" data-chadd="kind">' + EST_CHANGE_KIND.map(function(k){ return '<option' + (a.kind === k ? ' selected' : '') + '>' + k + '</option>'; }).join('') + '</select></label>'
    + '<label><i>공종</i><select class="no-box" data-chadd="trade">' + (EST.db.trades || []).map(function(t){ return '<option value="' + esc(t.key) + '"' + (a.trade === t.key ? ' selected' : '') + '>' + esc(t.name) + '</option>'; }).join('') + '</select></label>'
    + '<label><i>단위</i><input class="no-box" data-chadd="unit" value="' + esc(a.unit) + '"></label>'
    + '<label><i>수량</i><input class="no-box" type="number" inputmode="decimal" step="1" data-chadd="qty" value="' + (estNum(a.qty) || 1) + '"></label>'
    + '<label><i>단가</i><input class="no-box" type="number" inputmode="numeric" step="100" data-chadd="sale" value="' + (estNum(a.sale) || '') + '" placeholder="0"></label>'
    + '</div>'
    + '<div class="chg-af-acts"><button type="button" class="btn sm ghost" data-act="est-ch-add-cancel">취소</button>'
    + '<button type="button" class="btn sm primary" data-act="est-ch-add-save">추가</button></div>'
    + '</div>';
}

function estChangesHTML(){
  var e = EST.draft;
  if (!Array.isArray(e.changes)) e.changes = [];
  var c = estCalc(e);
  var sub = EST.chgTab || 'edit';
  var subs = [['edit', '추가·변경견적', 'plus'], ['history', '변경이력', 'history'], ['compare', '최종금액 비교', 'compare']];
  var head = '<div class="chg-refnote">이 화면은 견적서 안의 참고 증감입니다. 실제 계약·서명 반영은 계약관리 > 추가견적에서 합니다.</div>'
    + '<div class="chg-subtabs">'
    + subs.map(function(t){
      return '<button type="button" class="chg-sub' + (sub === t[0] ? ' on' : '') + '" data-act="est-ch-sub" data-sub="' + t[0] + '">' + estIcon(t[2]) + '<span>' + t[1] + '</span></button>';
    }).join('')
    + '</div>';
  if (sub === 'history') return '<div class="chg">' + head + estChgHistoryHTML() + '</div>';
  if (sub === 'compare') return '<div class="chg">' + head + estChgCompareHTML() + '</div>';

  var counts = estChgCounts();
  var f = EST.chgFilter || '';
  var chips = [['', '전체', 'dot'], ['추가', '추가', 'plus'], ['변경', '변경', 'change'], ['삭제', '삭제', 'minus']]
    .map(function(k){
      return '<button type="button" class="chg-chip' + (f === k[0] ? ' on' : '') + '" data-act="est-ch-filter" data-f="' + k[0] + '">' + estIcon(k[2]) + '<span>' + k[1] + '</span><em>' + (counts[k[0]] || 0) + '</em></button>';
    }).join('');
  var list = estChgList().filter(function(ch){ return !f || ch.kind === f; });
  var table = '<div class="chg-table"><div class="chg-hrow2"><span></span><span>품목 / 상세내용</span><span>구분</span><span>단위</span><span>수량</span><span>단가</span><span>금액</span><span></span></div>'
    + list.map(estChgRowHTML).join('')
    + (list.length ? '' : '<div class="chg-none">' + (f ? esc(f) + ' 줄이 없습니다' : '추가·변경할 품목을 넣어 보세요') + '</div>')
    + '</div>';
  var acts = '<div class="chg-acts">'
    + '<button type="button" class="chg-a-add" data-act="est-ch-add">' + estIcon('plusline') + '품목 추가</button>'
    + '<button type="button" class="chg-a-copy" data-act="est-ch-copy">' + estIcon('copy') + '복사 추가</button>'
    + '<button type="button" class="chg-a-pick' + (EST.chgPick ? ' on' : '') + '" data-act="est-ch-pick">' + estIcon('file') + '기존견적 불러오기</button>'
    + '</div>';
  var memo = '<label class="chg-memo"><span>변경 사유 / 메모</span>'
    + '<textarea class="no-box" data-est-chmemo rows="2" placeholder="추가·변경 사유를 입력하세요.">' + esc(e.changeMemo || '') + '</textarea></label>';

  var addTotal = c.supply + c.change.all;
  var envVat = (c.total + (c.change.allTotal || 0)) - addTotal;
  var sum2 = '<div class="chg-sum2">'
    + '<div class="cs2"><div class="r"><span>기존 견적금액</span><b>' + estWon(c.total) + '원</b></div>'
    + '<div class="r"><span>추가·변경금액</span><b class="' + ((c.change.allTotal || 0) < 0 ? 'neg' : 'pos') + '">' + ((c.change.allTotal || 0) > 0 ? '+' : '') + estWon(c.change.allTotal || 0) + '원</b></div>'
    + '<div class="r total"><span>변경 후 총 계약금액</span><b>' + estWon(c.total + (c.change.allTotal || 0)) + '원</b></div></div>'
    + '<div class="cs2"><div class="r"><span>공급가액</span><b>' + estWon(addTotal) + '원</b></div>'
    + '<div class="r"><span>부가세(10%)</span><b>' + estWon(envVat) + '원</b></div>'
    + '<div class="r total"><span>총액</span><b>' + estWon(addTotal + envVat) + '원</b></div></div>'
    + '</div>';

  return '<div class="chg">' + head + '<div class="chg-chips">' + chips + '</div>' + table
    + acts + (EST.chgAdd ? estChgAddFormHTML() : '') + (EST.chgPick ? estChgPickHTML() : '')
    + memo + sum2 + '</div>';
}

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
  lines.forEach(function(l){ var tk = estTradeKey(l.trade); (by[tk] = by[tk] || []).push(l); });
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
function estBbarHTML(){
  var e = EST.draft;
  if (!e) return '';
  var c = estCalc(e);
  return '<div class="bb-line">'
    + '<span>선택 <b>' + c.count + '</b>개 품목</span>'
    + '<span class="bb-s">공급가액 <b>' + estWon(c.supply) + '</b></span>'
    + '<span class="bb-s">부가세 <b>' + estWon(c.vat) + '</b></span>'
    + '<span class="bb-total">총 견적금액 <b>' + estWon(c.total) + '</b><u>원</u></span>'
    + '</div>'
    + '<div class="bb-acts">'
    + '<button type="button" class="bb-add" data-act="est-add-top">' + estIcon('plusline') + '품목 추가</button>'
    + '<button type="button" class="bb-prev" data-act="est-preview">' + estIcon('file') + '견적서 미리보기 (고객용)</button>'
    + '</div>';
}

function estChgBbarHTML(){
  var c = estCalc(EST.draft);
  var wait = estChgList().filter(function(ch){ return ch.inc !== false && ch.status !== '승인' && ch.status !== '완료' && ch.status !== '반려'; });
  return '<div class="bb-line"><span>변경 <b>' + c.change.count + '</b>건</span>'
    + '<span class="bb-s">승인 ' + estWon(c.change.sum) + '원</span>'
    + '<span class="bb-total">최종 <b>' + estWon(c.finalTotal) + '</b><u>원</u></span></div>'
    + '<div class="bb-acts two">'
    + '<button type="button" class="bb-add" data-act="est-save-draft">' + estIcon('save') + '임시저장</button>'
    + '<button type="button" class="bb-prev" data-act="est-ch-confirm">' + estIcon('check') + (wait.length ? '추가견적 확정' : '확정됨') + '</button>'
    + '</div>';
}

function estEditorHTML(){
  var e = EST.draft;
  if (!e) return '';
  var c = estCalc(e);
  var tabs = [
    ['items', '품목', 'layers', c.count],
    ['sum', '집계', 'chart', c.trades.length],
    ['changes', '변경·추가', 'plus', (e.changes || []).length],
    ['doc', '고객용', 'user', '']
  ];
  var body = EST.tab === 'sum' ? estSummaryHTMLTab()
    : EST.tab === 'changes' ? estChangesHTML()
      : EST.tab === 'doc' ? estDocTabHTML()
        : estItemsHTML();
  var scope = String(e.scope || '').split('(')[0].trim();
  var meta = (e.pyeong || '평형 미입력') + (scope ? ' · ' + scope.slice(0, 18) : '');
  var dates = e.quoteDate ? (estDotDate(e.quoteDate) + (e.validUntil ? ' ~ ' + estDotDate(e.validUntil) : '')) : '견적일 미입력';
  return '<div class="est-ed" data-est-ed="1">'
    + '<div class="est-ehead">'
    + '<button type="button" class="est-back" data-act="est-back" aria-label="견적서 목록">‹</button>'
    + '<div class="est-eh-ttl"><b>견적서</b><span class="est-save" id="estSaveState">' + (EST.saving ? '저장 중…' : (EST.dirty ? '저장 대기' : '저장됨')) + '</span>'
    +   (EST.saving || EST.dirty ? '' : estStampLine(e))
    + '</div>'
    + '<div class="est-eh-acts">'
    + '<button type="button" class="est-reset" data-act="est-reset" aria-label="견적서 초기화" title="품목·수량·계산기 초기화">' + estIcon('change') + '<span>초기화</span></button>'
    + '<button type="button" data-act="est-pdf" aria-label="PDF 저장" title="PDF 저장">' + estIcon('file') + '</button>'
    + '<button type="button" data-act="est-print" aria-label="인쇄" title="인쇄">' + estIcon('printer') + '</button>'
    + '<button type="button" data-act="est-info" aria-label="기본정보" title="기본정보">' + estIcon('dots') + '</button>'
    + '</div></div>'
    /* v40.69 — 집계 탭은 한 페이지에 담아야 해서 머리 카드를 한 줄 띠로 접는다(#41445).
       현장명·평형·견적일·총액은 그대로 보이고, 수정은 품목 탭에서 한다. */
    + (EST.tab === 'sum'
      ? '<div class="est-hero-mini"><div class="ehm-l"><b>' + esc(e.siteName || '현장명 없음') + '</b>'
        + '<span>' + esc(meta) + (dates ? ' · ' + esc(dates) : '') + '</span></div>'
        + '<div class="ehm-r"><span>공급 <b>' + estWon(c.supply) + '</b></span>'
        + '<span class="ehm-total">총 <b>' + estWon(c.total) + '</b>원</span></div></div>'
      : '<div class="est-hero">'
        + '<div class="est-hero-l">'
        + '<div class="est-hero-top"><input class="est-title" data-est-f="siteName" value="' + esc(e.siteName || '') + '" placeholder="현장명을 입력하세요" autocomplete="off">'
        + '<span class="est-pill">견적 작성 중</span></div>'
        + '<div class="est-hero-meta"><span class="hm-line">' + esc(meta) + '</span>'
        + '<span class="hm-date">' + estIcon('calendar') + esc(dates) + '</span></div>'
        + '<button type="button" class="est-hero-info" data-act="est-info" aria-expanded="' + (EST.infoOpen ? 'true' : 'false') + '">기본정보 <b>' + (EST.infoOpen ? '닫기' : '열기') + '</b></button>'
        + '</div>'
        + '<div class="est-hero-r" id="estSum">' + (EST.tab === 'changes' ? estChangeSummaryHTML(e) : estSummaryHTML(e)) + '</div>'
        + '</div>'
        + (EST.infoOpen ? '<div class="est-info" id="estInfo">' + estInfoFields(e) + '</div>' : ''))
    + '<div class="est-tabs" role="tablist">'
    + tabs.map(function(t){
      return '<button type="button" role="tab" class="est-tab' + (EST.tab === t[0] ? ' on' : '') + '" data-act="est-tab" data-tab="' + t[0] + '" aria-selected="' + (EST.tab === t[0]) + '">'
        + estIcon(t[2]) + '<span>' + t[1] + '</span>' + (t[3] !== '' ? '<em>' + t[3] + '</em>' : '') + '</button>';
    }).join('')
    + '</div>'
    + '<div class="est-body" id="estBody">' + body + '</div>'
    + (EST.tab === 'items' ? '<div class="est-bbar" id="estBbar">' + estBbarHTML() + '</div>'
      : EST.tab === 'changes' ? '<div class="est-bbar" id="estBbar">' + estChgBbarHTML() + '</div>' : '')
    + '</div>';
}

function estMarkInputs(root){
  if (!root || !root.querySelectorAll) return;
  var list = root.querySelectorAll('input:not(.no-box), select:not(.no-box), textarea:not(.no-box)');
  for (var i = 0; i < list.length; i++) list[i].classList.add('no-box');
}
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
    /* v40.48 — 서버 응답·폴링·다른 기기 저장으로 화면이 다시 그려질 때, 사용자가 입력 중인 칸이
       있으면 force 여부와 상관없이 전체 재렌더를 하지 않는다(입력값이 옛 값으로 덮이던 문제). */
    if (focus && view.contains(focus) && (focus.tagName === 'INPUT' || focus.tagName === 'SELECT' || focus.tagName === 'TEXTAREA')){
      EST.force = false;
      estRefreshNumbers();
      return;
    }
    EST.force = false;
    var scroll = (document.getElementById('estBody') || {}).scrollTop || 0;
    var winY = window.scrollY || 0;
    view.innerHTML = estEditorHTML();
    estMarkInputs(view);
    var b = document.getElementById('estBody');
    if (b && EST.tab === 'doc') b.scrollTop = 0; else if (b) b.scrollTop = scroll;
    /* v40.56 — 휴대폰은 화면 전체가 내려가므로 창 위치를 지킨다. */
    if (estPageScroll() && EST.tab !== 'doc') window.scrollTo(0, winY);
    estRefreshNumbers();
    return;
  }
  view.innerHTML = estListHTML();
  estMarkInputs(view);
  /* v41.5 — 견적 화면에 들어오면 먼저 현장선택 팝업을 띄운다(한 번 고르거나 닫으면 이 진입에서는 다시 안 띄움) */
  if (EST.siteGate) estSitePickOpen();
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
  EST.space = '';
  EST.menu = '';
  EST.filter = false;
  EST.chgTab = 'edit'; EST.chgFilter = ''; EST.chgMenu = ''; EST.chgAdd = null; EST.chgPick = false;
  EST.add = null;
  EST.open = {};
  EST.draft.changes.forEach(estChgNorm);
  /* v40.48 — 예전에 수량 0 으로 저장된 줄은 열자마자 1(평 단위면 평형)로 채운다. */
  var qtyFixed = false;
  EST.draft.items.forEach(function(l){
    l.trade = estTradeKey(l.trade);          /* v41.4 — 합친 공종(실측·운반·준공·A/S·실리콘)의 옛 줄 */
    EST.open[l.trade] = true;
    if (!(estNum(l.qty) > 0)){ l.qty = estDefaultQty(l, EST.draft); qtyFixed = true; }
  });
  /* 아직 고른 품목이 없으면 앞 공정 3개(가설·보양 · 철거 · 설비)를 펼쳐 둔다. */
  if (!EST.draft.items.length){
    (EST.db.trades || []).slice(0, 3).forEach(function(t){ EST.open[t.key] = true; });
  }
  EST.dirty = qtyFixed;
  renderView();
  if (qtyFixed) estQueueSave();
  window.scrollTo({ top: 0 });
  /* 고른 품목이 있으면 그 첫 줄이 바로 보이게 내려 둔다(설계·실측 빈 공종을 지나치지 않게). */
  setTimeout(function(){
    var body = document.getElementById('estBody');
    var first = body ? body.querySelector('.est-row.on') : null;
    if (!body || !first) return;
    /* v40.48 — 고른 품목으로 내리되, 공종 머리(제목·소계)는 위에 남겨 둔다(표 머리줄까지 보이게). */
    var anchor = first.closest ? (first.closest('.est-trade') || first) : first;
    var br = anchor.getBoundingClientRect(), bb = body.getBoundingClientRect();
    if (estPageScroll()){
      /* 위에 붙은 머리줄·탭 높이만큼 남기고 창을 내린다. */
      var tabs = document.querySelector('.est-tabs');
      var off = tabs ? tabs.getBoundingClientRect().height + 61 : 110;
      window.scrollTo({ top: Math.max(0, window.scrollY + br.top - off - 6) });
      return;
    }
    body.scrollTop = Math.max(0, body.scrollTop + (br.top - bb.top) - 4);
  }, 120);
}

/* ================= v41.5 — 진입 시 현장선택 팝업 =================
   현장 목록의 출처는 일정·현장 데이터(state.sites) — estNew가 지금 현장에서 기본값을
   가져오는 것과 같은 데이터다. 견적서에는 현장 id가 저장돼 있지 않아(서버 정리 때도
   siteName만 남는다) 현장 ↔ 견적서 연결은 현장명(siteName) 일치가 유일한 기준이다.
   이미 그 이름의 견적서가 있으면 그걸 열고(여럿이면 가장 최근에 고친 것),
   없으면 현장 정보가 채워진 새 견적서를 만든다. 목록 전체가 필요하면
   「전체 견적서 목록 보기」로 기존 목록 화면에 그대로 접근할 수 있다. */
function estSiteGateReset(){ EST.siteGate = true; }
function estSiteById(id){
  var list = (typeof state !== 'undefined' && state && state.sites) || [];
  for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
  return null;
}
function estForSite(site){
  if (!site) return null;
  var name = String(site.name || '').trim();
  if (!name) return null;
  var best = null;
  ((typeof state !== 'undefined' && state && state.estimates) || []).forEach(function(e){
    if (String(e.siteName || '').trim() !== name) return;
    if (!best || String(e.updatedAt || '') > String(best.updatedAt || '')) best = e;
  });
  return best;
}
function estSitePickOpen(){
  var ov = document.getElementById('estSitePickOverlay');
  if (!ov){
    ov = document.createElement('div');
    ov.id = 'estSitePickOverlay';
    ov.className = 'overlay';
    ov.hidden = true;
    document.body.appendChild(ov);
    ov.addEventListener('click', function(ev){ if (ev.target === ov) estSitePickClose(); });
  }
  var sites = (typeof state !== 'undefined' && state && state.sites) || [];
  var rows = sites.map(function(s){
    var found = estForSite(s);
    var sub = String(s.unit || s.pyeong || s.address || '').trim();
    return '<button type="button" class="esp-row" data-act="est-site-pick" data-id="' + esc(s.id) + '">'
      + '<span class="esp-main"><b>' + esc(s.name || '현장명 없음') + '</b>'
      + (found ? '<em class="esp-badge">견적서 있음</em>' : '<em class="esp-badge new">새 견적서</em>')
      + '</span>'
      + (sub ? '<span class="esp-sub">' + esc(sub) + '</span>' : '')
      + '</button>';
  }).join('');
  if (!rows) rows = '<p class="esp-empty">등록된 현장이 없어요.<br>현장 등록은 일정 화면에서 먼저 해 주세요.</p>';
  ov.innerHTML = '<div class="sheet esp-sheet" role="dialog" aria-modal="true" aria-label="현장 선택">'
    + '<div class="sh-head"><h3>현장 선택</h3>'
    + '<button type="button" class="x" data-act="est-site-all" aria-label="닫기">×</button></div>'
    + '<div class="sh-body esp-body">'
    + '<p class="esp-sub2">견적서를 작성할 현장을 선택해 주세요.</p>'
    + rows
    + '<button type="button" class="esp-all" data-act="est-site-all">전체 견적서 목록 보기</button>'
    + '</div></div>';
  ov.hidden = false;
}
function estSitePickClose(){
  var ov = document.getElementById('estSitePickOverlay');
  if (ov) ov.hidden = true;
  EST.siteGate = false;
}

function estNew(site){
  var db = EST.db || {};
  var co = db.company || {};
  var pyeong = '';
  var cur = site || currentSite();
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

/* v41.5 — 견적서 초기화: 품목·수량·계산기 입력만 비우고 현장 정보는 그대로 둔다.
   · items — 고른 품목·직접 추가·계산기로 채운 줄 전부 제거
   · calc — 계산기 입력을 지운다(계산기를 다시 열면 ecState()가 기본값으로 새로 만든다)
   · qa — 새 견적서를 저장한 상태와 같은 빈 객체로. 사용자 입력값(area·rooms·baths)과 정지(off)를 함께 푼다
   · changes — 결정이 끝난 줄(승인·완료·반려, 확정 시각이 찍힌 줄)은 이력이라 남기고, 아직 요청 중인 줄만 지운다
     (확정 판정 필드는 status·confirmedAt — estCalc도 승인·완료만 최종 금액에 반영한다) */
function estReset(){
  var e = EST.draft;
  if (!e) return;
  hhConfirm('품목·수량·계산기 입력을 전부 비울까요?\n현장 정보는 그대로 유지됩니다.\n되돌릴 수 없습니다.', function(){
    e.items = [];
    delete e.calc;
    e.qa = {};
    e.changes = (e.changes || []).filter(function(ch){
      return ch.status === '승인' || ch.status === '완료' || ch.status === '반려' || !!ch.confirmedAt;
    });
    /* 편집 상태 정리 — 열려 있던 추가 폼·메뉴·검색과 계산기 되돌리기 스냅샷이 옛 줄을 되살리지 않게 */
    EST.add = null; EST.menu = ''; EST.chgAdd = null; EST.chgPick = false; EST.chgMenu = '';
    EST.open = {}; EST.selOnly = false; EST.qaOpen = false; EST.q = ''; EST.space = '';
    if (typeof EC !== 'undefined'){ EC.open = {}; EC.undo = {}; }
    estSave(true).then(function(){
      renderView();
      if (!EST.dirty) toast('초기화했어요');
    });
  }, '초기화', '취소');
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
    var stp = document.getElementById('estStamp');
    if (stp) stp.outerHTML = estStampLine(EST.draft);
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
  /* v40.48 — 서버 저장은 조금 더 빨리(500ms). 화면 숫자는 이미 그 자리에서 바뀐다. */
  EST.timer = setTimeout(function(){ estSave(); }, 500);
}
function estSaveState(text){
  var el = document.getElementById('estSaveState');
  if (el) el.textContent = text;
}

/* 숫자만 다시 계산해 화면에 반영 (입력 중 포커스를 잃지 않게)
   v40.48 — `+`/`-` 스텝퍼는 수량 state 만 바꾸고 입력칸 value 는 그대로 두어
   화면 숫자(수량 · 줄 금액 · 공종 소계 · 상단/하단 합계)가 서로 어긋났다.
   이제 한 줄을 바꾸면 그 줄 입력칸 · 줄 금액 · 공종 소계 · 요약 · 하단 바를 한 번에 맞춘다. */
function estInputShown(field, val){
  var n = estNum(val);
  if (!n) return '';
  return String(Math.round(n * 100) / 100);
}
function estSyncLineInputs(l){
  if (!l) return;
  var act = document.activeElement;
  var inputs = document.querySelectorAll('[data-est-item="' + l.id + '"]');
  for (var i = 0; i < inputs.length; i++){
    var el = inputs[i];
    if (el === act) continue;              /* 지금 타이핑 중인 칸은 건드리지 않는다 */
    var f = el.getAttribute('data-est-f');
    if (f !== 'qty' && f !== 'sale' && f !== 'cost') continue;
    var want = estInputShown(f, l[f]);
    if (String(el.value) !== want) el.value = want;
  }
}
function estSyncLineAmount(l){
  if (!l) return;
  var amt = document.querySelector('[data-est-amt="' + l.id + '"]');
  if (amt){
    amt.innerHTML = estWon(estLineSupply(l)) + '<u>원</u>';
    var mgv = estNum(l.sale) > 0 ? (estNum(l.sale) - estNum(l.cost)) / estNum(l.sale) * 100 : 0;
    amt.classList.remove('warn', 'low', 'ok', 'high');
    amt.classList.add(estMarginState(mgv));
  }
  var mg = document.querySelector('[data-est-mg="' + l.id + '"]');
  if (mg){
    var v = estNum(l.sale) ? (estNum(l.sale) - estNum(l.cost)) / estNum(l.sale) * 100 : 0;
    mg.textContent = '이익률 ' + estPct(v) + ' · ' + estMarginLabel(v);
    mg.classList.remove('warn', 'low', 'ok', 'high');
    mg.classList.add(estMarginState(v));
  }
}
/* 공종(공정) 헤더의 `n개 품목 · 소계` 를 지금 값으로 다시 쓴다. */
function estSyncTradeHeads(){
  var secs = document.querySelectorAll('.est-trade');
  for (var i = 0; i < secs.length; i++){
    var key = secs[i].getAttribute('data-key');
    var lines = (EST.draft.items || []).filter(function(l){ return l.trade === key; });
    var sum = lines.reduce(function(a, l){ return a + estLineSupply(l); }, 0);
    var ta = secs[i].querySelector('.est-ta');
    if (ta) ta.innerHTML = sum ? estWon(sum) + '<u>원</u>' : '';
    var n = secs[i].querySelectorAll('.est-row').length;
    if (!n) continue;                       /* 접힌 카테고리는 그대로 둔다 */
    var tc = secs[i].querySelector('.est-tc');
    if (tc) tc.textContent = lines.length ? lines.length + ' / ' + n + '개' : n + '개';
    var tf = secs[i].querySelector('[data-est-tfoot]');
    if (tf){
      var b = tf.querySelectorAll('b');
      if (b.length >= 2){
        b[0].textContent = lines.length;
        b[1].textContent = n;
        if (b[2]) b[2].textContent = estWon(sum);
      }
    }
  }
}
function estRefreshNumbers(){
  if (!EST.draft) return;
  var c = estCalc(EST.draft);
  var sum = document.getElementById('estSum');
  if (sum) sum.innerHTML = EST.tab === 'changes' ? estChangeSummaryHTML(EST.draft) : estSummaryHTML(EST.draft);
  var bb = document.getElementById('estBbar');
  if (bb) bb.innerHTML = EST.tab === 'changes' ? estChgBbarHTML() : estBbarHTML();
  (EST.draft.items || []).forEach(function(l){
    estSyncLineInputs(l);
    estSyncLineAmount(l);
  });
  if (EST.tab === 'items') estSyncTradeHeads();
  /* 탭의 품목 수 배지도 함께 */
  var cnt = document.querySelector('[data-act="est-tab"][data-tab="items"] em');
  if (cnt) cnt.textContent = c.count;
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
/* 목록을 다시 그리는 동작(체크·전체 선택·탭 이동) 앞에서 입력 포커스를 푼다.
   입력칸에 커서가 남아 있으면 renderView 가 '입력 중'으로 보고 화면을 그리지 않아,
   숫자는 바뀌었는데 줄·소계가 그대로인 화면이 남는다. */
function estDropFocus(){
  try {
    var a = document.activeElement;
    if (a && a !== document.body && a.blur) a.blur();
  } catch(e){}
}

/* 체크된 품목의 기본 수량 — 평 단위면 현장 평형, 아니면 1. 0 이 되지 않게 한다. */
function estDefaultQty(line, est){
  var p = parseFloat(String((est || EST.draft || {}).pyeong || '').replace(/[^0-9.]/g, ''));
  if (line && line.unit === '평' && isFinite(p) && p > 0) return p;
  return 1;
}

/* 카테고리(공종) 전체 선택 — 하나도 안 골랐으면 전부 담고, 다 골랐으면 전부 뺀다. */
function estTradeToggleAll(key){
  if (!EST.draft || !key) return;
  var e = EST.draft;
  var all = estItemsOf(key);
  var lines = (e.items || []).filter(function(l){ return l.trade === key; });
  var dbIds = {};
  all.forEach(function(it){ dbIds[it.id] = true; });
  var custom = lines.filter(function(l){ return !dbIds[l.id]; });
  var totalN = all.length + custom.length;
  if (!totalN) return;
  estDropFocus();
  if (lines.length >= totalN){
    e.items = (e.items || []).filter(function(l){ return l.trade !== key; });
  } else {
    var have = {};
    lines.forEach(function(l){ have[l.id] = true; });
    all.forEach(function(item){
      if (have[item.id]) return;
      e.items.push({
        id: item.id, trade: item.trade, mid: item.mid || '', name: item.name,
        spec: item.spec || '', brand: item.brand || '', unit: item.unit,
        qty: estDefaultQty(item, e), sale: estNum(item.sale), cost: estNum(item.cost),
        mat: item.mat, labor: item.labor, out: item.out, trans: item.trans, exp: item.exp, note: ''
      });
      qaInitLine(e.items[e.items.length - 1], e);
    });
  }
  estSmpsFollow();
  estQueueSave();
  renderView();
  toast(lines.length >= totalN ? '이 카테고리를 모두 뺐어요' : '이 카테고리 품목을 모두 담았어요');
}

function estToggleItem(itemId){
  var e = EST.draft;
  estDropFocus();
  var line = (e.items || []).filter(function(l){ return l.id === itemId || l.id === 'ck_' + itemId; })[0];
  if (line){
    /* v40.66 — SMPS 를 손으로 빼면 다시 자동으로 담지 않는다(`수량 다시 채우기`로만 복구). */
    if (line.id === 'e107') e.smpsOff = 1;
    e.items = e.items.filter(function(l){ return l !== line; });
    estSmpsFollow();               /* 라인·마그네틱을 뺐으면 SMPS 도 함께 정리 */
    estQueueSave();
    renderView();
    return;
  }
  var item = estDbItem(itemId);
  if (!item) return;
  if (item.id === 'e107') e.smpsOff = 0;   /* 손으로 다시 담으면 자동 규칙으로 돌아간다 */
  e.items.push(estLineFromDb(item));
  qaInitLine(e.items[e.items.length - 1], e);
  /* 타일을 새로 담으면 이미 담긴 자동 박스·부자재 수량도 시공 면적에 맞춘다. */
  if (QA_TILE_AREA[item.id]) qaRefill();
  /* v40.66 — 라인조명·마그네틱을 담으면 조명 전원장치(SMPS)를 길이 합 ÷ 2 로 즉시 맞춘다. */
  estSmpsFollow();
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
  estSmpsFollow();              /* 직접 추가한 줄이 라인조명·마그네틱이면 SMPS 도 따라간다 */
  estQueueSave();
  renderView();
  toast('품목을 추가했어요');
}

function estAddChange(){
  EST.chgAdd = { name: '', spec: '', unit: '식', qty: 1, sale: '', kind: '추가', trade: (EST.db.trades[0] || {}).key };
  EST.chgTab = 'edit';
  renderView();
  setTimeout(function(){ var i = document.querySelector('[data-chadd="name"]'); if (i) i.focus(); }, 60);
}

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
        if (f === 'qty') qaMarkManual(line);
        /* v41.4 — 계산기로 채운 줄을 손으로 고치면 그때부터 직접 입력한 줄 */
        if (f === 'qty' && line.calc){ delete line.calc; delete line.calcWhy; var tg = document.querySelector('[data-est-line="' + line.id + '"] .ec-tag'); if (tg && tg.parentNode) tg.parentNode.removeChild(tg); }
        /* v40.66(#40883) — 라인조명·마그네틱 수량을 직접 치면 SMPS 도 그 자리에서 따라간다.
           전체를 다시 그리지 않고 e107 줄만 고치므로 입력 포커스·커서는 그대로다. */
        if (f === 'qty') estSmpsFollow();
        estRefreshNumbers();
        estQueueSave();
      }
      return;
    }
    /* v40.54 — 물량 산출 기준(전용면적·방·욕실·천장고) */
    var qaF = t.getAttribute('data-qa-f');
    if (qaF && EST.draft){
      EST.draft.qa = EST.draft.qa || {};
      if (t.value === '') delete EST.draft.qa[qaF]; else EST.draft.qa[qaF] = estNum(t.value);
      estQueueSave();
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
    /* 변경 줄 (상세 패널 포함) */
    var chAttr = t.getAttribute('data-ch');
    if (chAttr && EST.draft){
      var ch0 = estChgList().filter(function(x){ return x.id === chAttr; })[0];
      if (ch0){
        var f0 = t.getAttribute('data-est-chf');
        if (f0 === 'qty' || f0 === 'sale') ch0[f0] = estNum(t.value);
        else if (f0) ch0[f0] = t.value;
        if (f0 === 'name') ch0.content = t.value;
        ch0.amount = estChgAmount(ch0);
        EST.draft.changes = estChgList();
        estRefreshNumbers();
        estQueueSave();
      }
      return;
    }
    /* 추가 폼 */
    var caF = t.getAttribute('data-chadd');
    if (caF){
      if (!EST.chgAdd) EST.chgAdd = { unit: '식', qty: 1, kind: '추가' };
      EST.chgAdd[caF] = (caF === 'qty' || caF === 'sale') ? estNum(t.value) : t.value;
      return;
    }
    /* 변경 사유 메모 */
    if (t.hasAttribute && t.hasAttribute('data-est-chmemo')){
      EST.draft.changeMemo = t.value;
      estQueueSave();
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
        estMarkInputs(body);
        var q = document.querySelector('[data-est-q]');
        if (q){ q.focus(); try { q.setSelectionRange(pos, pos); } catch(e){} }
      }
    }
  }, true);

  document.addEventListener('change', function(ev){
    var t = ev.target;
    if (!t || !t.getAttribute) return;
    /* v40.48 — 수량 칸을 비우거나 0 으로 두고 나가면 체크된 품목이 0원이 된다.
       빠져나올 때 최소 1(평 단위면 평형)로 되돌려 화면·저장값을 맞춘다. */
    if ((t.getAttribute('data-qa-f') || t.getAttribute('data-est-f') === 'pyeong') && EST.draft){
      /* 기준이 바뀌면 자동 줄 수량을 다시 맞춘다(직접 고친 줄은 그대로). */
      if (qaRefill()){ estQueueSave(); }
      if (t.getAttribute('data-qa-f')){
        renderView();
        /* v40.68 — 기준 수정에서 방·욕실을 직접 쳤을 때도 스텝퍼 숫자·기준 칩은 바로 맞춘다
           (입력칸에 커서가 남아 있으면 renderView 가 화면을 통째로 그리지 않는다). */
        if (t.getAttribute('data-qa-f') === 'rooms' || t.getAttribute('data-qa-f') === 'baths') qaCountSync();
      } else estRefreshNumbers();
      return;
    }
    var lineChk = t.getAttribute('data-est-item');
    if (lineChk && t.getAttribute('data-est-f') === 'qty' && EST.draft){
      var ln0 = (EST.draft.items || []).filter(function(l){ return l.id === lineChk; })[0];
      if (ln0 && !(estNum(ln0.qty) > 0)){
        ln0.qty = estDefaultQty(ln0, EST.draft);
        t.value = estInputShown('qty', ln0.qty);
        estSmpsFollow();
        estRefreshNumbers(); estQueueSave();
      }
      return;
    }
    var chSel = t.getAttribute('data-ch');
    if (chSel && EST.draft){
      var cc0 = estChgList().filter(function(x){ return x.id === chSel; })[0];
      if (cc0){
        var ff = t.getAttribute('data-est-chf');
        if (ff){ cc0[ff] = t.value; cc0.amount = estChgAmount(cc0); EST.draft.changes = estChgList(); estQueueSave(); estRefreshNumbers(); }
      }
      return;
    }
    if (t.getAttribute('data-chadd')){ if (EST.chgAdd) EST.chgAdd[t.getAttribute('data-chadd')] = t.value; return; }
    if (t.hasAttribute && t.hasAttribute('data-est-space')){
      EST.space = t.value || '';
      var bd = document.getElementById('estBody');
      if (bd){ bd.innerHTML = estItemsHTML(); estMarkInputs(bd); }
      return;
    }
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
  /* v41.4 — 창호·타일 계산기 */
  if (act.indexOf('est-calc-') === 0){ if (typeof estCalcAct === 'function') estCalcAct(act, el); return; }
  switch (act){
    case 'est-reload': EST.db = null; renderView(); break;
    case 'est-new': estNew(); break;
    /* v41.5 — 진입 팝업에서 현장을 고르면 그 현장 견적서를 열거나(있으면) 새로 만든다 */
    case 'est-site-pick': {
      var pickedSite = estSiteById(id);
      estSitePickClose();
      if (!pickedSite) break;
      var siteEst = estForSite(pickedSite);
      if (siteEst) estOpenEditor(siteEst.id);
      else estNew(pickedSite);
      break;
    }
    case 'est-site-all':
      estSitePickClose();
      renderView();
      break;
    case 'est-open': estOpenEditor(id); break;
    case 'est-copy': estCopy(id); break;
    case 'est-del': estDelete(id); break;
    case 'est-back':
      if (EST.dirty) estSave();
      EST.view = 'list'; EST.draft = null; EST.id = '';
      renderView(); window.scrollTo({ top: 0 });
      break;
    case 'est-info': EST.infoOpen = !EST.infoOpen; renderView(); break;
    case 'est-reset': estReset(); break;
    case 'est-tab':
      EST.tab = el.getAttribute('data-tab') || 'items';
      estDropFocus();
      renderView();
      break;
    case 'est-trade': {
      estDropFocus();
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
    case 'est-filter':
      EST.filter = !EST.filter; renderView(); break;
    case 'est-qa-edit':
      EST.qaOpen = !EST.qaOpen; renderView(); break;
    /* v40.67 — 24평 · 34평 · 38평 · 42평 원클릭 반영: 평형·수량·단가를 그 자리에서 바꾸고 저장한다. */
    case 'est-py': {
      var pv = Math.round(Number(el.getAttribute('data-py')) || 0);
      var pr = qaApplyPreset(pv);
      if (!pr){ toast('평형을 찾지 못했어요'); break; }
      toast(pr.py + '평 기본 ' + pr.count + '개 품목 반영 · 합계 ' + estWon(pr.total) + '원(VAT 포함)');
      break;
    }
    /* v40.68 — 방·욕실 개수 스텝퍼: 누르는 자리에서 e.qa.rooms / e.qa.baths 와 품목 수량·합계·저장을 맞춘다. */
    case 'est-cnt': {
      var cr = qaSetCount(el.getAttribute('data-k'), Number(el.getAttribute('data-d')) || 0);
      if (!cr) break;
      if (cr.atLimit) toast((cr.key === 'rooms' ? '방' : '욕실') + '은 ' + cr.to + (cr.key === 'rooms' ? '개' : '곳') + '까지예요');
      else if (!cr.changed) toast((cr.key === 'rooms' ? '방' : '욕실') + ' ' + cr.to + (cr.key === 'rooms' ? '개' : '곳') + ' — 담긴 품목 수량은 이미 그 수에 맞춰져 있어요');
      break;
    }
    case 'est-qa-guide': {
      var gn = qaGuideAdd();
      toast(gn ? '34평 기본 가이드 ' + gn + '개 품목을 담았어요' : '기본 가이드 품목이 이미 다 담겨 있어요');
      break;
    }
    case 'est-qa-toggle': {
      if (!EST.draft) break;
      var qOn = el.getAttribute('data-on') !== '0';
      EST.draft.qa = EST.draft.qa || {};
      if (qOn) delete EST.draft.qa.off;
      else EST.draft.qa.off = true;
      estQueueSave(); renderView();
      toast(qOn ? '물량 자동 산출을 켰어요' : '물량 자동 산출을 정지했어요 — 직접 입력한 수량만 씁니다');
      break;
    }
    case 'est-qa-fill': {
      var nq = qaRefill(true);
      estQueueSave(); renderView();
      toast(nq ? '수량 ' + nq + '줄을 다시 채웠어요' : '수량이 이미 기준과 같아요');
      break;
    }
    case 'est-step': {
      var stp = (EST.draft.items || []).filter(function(l){ return l.id === id; })[0];
      if (stp){
        var d = Number(el.getAttribute('data-step')) || 0;
        /* v40.48 — 스텝퍼는 서버 저장·재렌더를 기다리지 않고 그 자리에서 숫자를 바꾼다.
           수량은 최소 1(체크된 품목이 0원이 되지 않게), 입력칸 value 도 함께 맞춘다. */
        stp.qty = Math.max(1, Math.round((estNum(stp.qty) + d) * 100) / 100);
        qaMarkManual(stp);
        /* v40.66 — 스텝퍼로 라인조명·마그네틱 수량을 바꿔도 SMPS 가 그 자리에서 따라간다. */
        estSmpsFollow();
        estRefreshNumbers();
        estQueueSave();
      }
      break;
    }
    case 'est-menu':
      EST.menu = EST.menu === id ? '' : id;
      estDropFocus();
      renderView(); break;
    case 'est-del-line': {
      var dl = (EST.draft.items || []).filter(function(l){ return l.id === id; })[0];
      if (dl && dl.id === 'e107') EST.draft.smpsOff = 1;   /* SMPS 를 직접 지우면 자동으로 다시 담지 않는다 */
      EST.draft.items = (EST.draft.items || []).filter(function(l){ return l.id !== id; });
      estSmpsFollow();             /* 라인조명·마그네틱을 지웠으면 SMPS 도 함께 정리 */
      if (EST.menu === id) EST.menu = '';
      estQueueSave(); renderView(); break;
    }
    case 'est-add-top':
      EST.tab = 'items'; EST.q = ''; EST.space = ''; EST.selOnly = false; EST.filter = false;
      renderView();
      setTimeout(function(){ var q = document.querySelector('[data-est-q]'); if (q) q.focus(); }, 80);
      break;
    case 'est-preview':
      EST.tab = 'doc'; renderView(); break;
    case 'est-toggle-pick':
      estToggleItem(el.getAttribute('data-id'));
      break;
    /* v40.57 — 이미 담은 품목 줄의 체크표시(✓)를 눌러 빼기.
       40.46 에서 줄을 그릴 때 `data-act="est-toggle-item"` 을 달아 두고 이 자리 처리를 빠뜨려,
       눌러도 아무 일이 없었다(빈 체크로 담기는 되는데 뺴기는 먹통). */
    case 'est-toggle-item': {
      var tiLine = (EST.draft.items || []).filter(function(l){ return l.id === id; })[0];
      if (!tiLine) break;
      estToggleItem(id);
      toast(String(tiLine.name || '품목') + ' 뺐어요');
      break;
    }
    /* v40.48 — 카테고리(공종) 전체 선택 / 전체 해제 */
    case 'est-trade-all':
      estTradeToggleAll(el.getAttribute('data-key'));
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
    case 'est-ch-add-cancel': EST.chgAdd = null; renderView(); break;
    case 'est-ch-add-save': {
      var a = EST.chgAdd || {};
      if (!String(a.name || '').trim() || !estNum(a.sale)){
        toast('품목명과 단가를 넣어 주세요');
        break;
      }
      EST.draft.changes.push(estChgNorm({
        id: 'ch' + Date.now().toString(36) + Math.random().toString(36).slice(2, 4),
        date: todayStr(), kind: a.kind || '추가', trade: a.trade || '기타',
        name: a.name, content: a.name, spec: a.spec, unit: a.unit || '식',
        qty: estNum(a.qty) || 1, sale: estNum(a.sale), note: '',
        status: '요청', inc: true
      }));
      EST.chgAdd = null; estQueueSave(); renderView(); break;
    }
    case 'est-ch-sub': EST.chgTab = el.getAttribute('data-sub') || 'edit'; EST.chgMenu = ''; renderView(); break;
    case 'est-ch-filter': EST.chgFilter = el.getAttribute('data-f') || ''; renderView(); break;
    case 'est-ch-menu':
      EST.chgMenu = EST.chgMenu === id ? '' : id; renderView(); break;
    case 'est-ch-inc': {
      var ci = estChgList().filter(function(c){ return c.id === id; })[0];
      if (ci){ ci.inc = ci.inc === false; EST.draft.changes = estChgList(); estQueueSave(); renderView(); }
      break;
    }
    case 'est-ch-step': {
      var cs = estChgList().filter(function(c){ return c.id === id; })[0];
      if (cs){
        var d2 = Number(el.getAttribute('data-step')) || 0;
        cs.qty = Math.max(0, Math.round((estNum(cs.qty) + d2) * 100) / 100);
        EST.draft.changes = estChgList(); estQueueSave(); renderView();
      }
      break;
    }
    case 'est-ch-copy': {
      var src = estChgList().filter(function(c){ return c.id === EST.chgMenu; })[0]
        || estChgList().filter(function(c){ return c.inc !== false; }).slice(-1)[0];
      if (!src){ toast('복사할 줄을 먼저 골라 주세요'); break; }
      var cp = JSON.parse(JSON.stringify(src));
      cp.id = 'ch' + Date.now().toString(36) + Math.random().toString(36).slice(2, 4);
      cp.name = (src.name || '변경 항목') + ' (복사)';
      cp.content = cp.name; cp.status = '요청'; cp.inc = true;
      EST.draft.changes.push(estChgNorm(cp)); EST.chgMenu = cp.id; estQueueSave(); renderView(); break;
    }
    case 'est-ch-pick': EST.chgPick = !EST.chgPick; renderView(); break;
    case 'est-ch-pick-add': {
      var pid = el.getAttribute('data-id');
      var kind = el.getAttribute('data-kind') || '변경';
      var ln = (EST.draft.items || []).filter(function(l){ return l.id === pid; })[0];
      if (!ln) break;
      EST.draft.changes.push(estChgNorm({
        id: 'ch' + Date.now().toString(36) + Math.random().toString(36).slice(2, 4),
        date: todayStr(), kind: kind, trade: ln.trade,
        name: ln.name, content: ln.name, spec: ln.spec || '', unit: ln.unit,
        qty: estNum(ln.qty) || 1, sale: estNum(ln.sale), note: '기존견적에서 불러옴',
        status: '요청', inc: true
      }));
      estQueueSave(); renderView(); break;
    }
    case 'est-save-draft':
      estSave(true);
      toast('임시저장했습니다');
      break;
    case 'est-ch-confirm': {
      var list = estChgList();
      var n = 0;
      list.forEach(function(c){
        if (c.inc !== false && c.status !== '반려' && c.status !== '승인' && c.status !== '완료') n++;
        if (c.inc !== false && c.status !== '반려'){ c.status = '승인'; c.confirmedAt = new Date().toISOString(); }
      });
      EST.draft.changes = list;
      estQueueSave();
      renderView();
      var cc = estCalc(EST.draft);
      toast(n ? n + '건 확정 · 최종 ' + estWon(cc.finalTotal) + '원' : '이미 확정된 추가견적입니다');
      break;
    }
    case 'est-ch-del': {
      var cid = el.getAttribute('data-id');
      EST.draft.changes = (EST.draft.changes || []).filter(function(c){ return c.id !== cid; });
      if (EST.chgMenu === cid) EST.chgMenu = '';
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

/* ================= v40.54 — 물량 자동 산출 · 발주 수량 안내 =================
   평형·전용면적·방·욕실·천장고로 품목 수량을 채우고, 타일 박스·벽지 롤·필름 m 같은 발주 수량을 함께 보여 준다.
   · 할증률은 단가DB 의 qtyBasis(견적서 엑셀 기준)를 쓴다 — 없으면 기본값.
   · 자동으로 채운 줄은 line.qa = 1. 수량을 직접 고치면 0 이 되고, 「수량 다시 채우기」도 그 줄은 건드리지 않는다.
   · 면적 추정(전용 = 공급평 × 2.48㎡, 둘레 = 전용 × 1.15m, 욕실 1곳 바닥 3.5㎡·벽 17㎡ 등)은 참고값이다. */
var QA_TILE_BOX = { '300×300': [0.99, 11], '300×600': [1.44, 8], '600×600': [1.44, 4], '600×1200': [1.44, 2], '900×900': [1.62, 2], '1200×1200': [1.44, 1] };
var QA_TILE_AREA = { e219: 'bathWall', e220: 'bathWall', e227: 'bathFloor', e216: 'kitchenWall', e217: 'kitchenWall', e231: 'entryFloor' };
var QA_TILE_SIZE = { bathWall: '300×600', bathFloor: '300×300', kitchenWall: '300×600', entryFloor: '600×600' };
var QA_PER_BATH = ['e540', 'e295', 'e296', 'e037', 'e253', 'e021', 'e268', 'e269', 'e270', 'e271', 'e518', 'e272', 'e273', 'e274', 'e275',
  'e292', 'e293', 'e294', 'e281', 'e282', 'e283', 'e284', 'e076', 'e267', 'e287', 'e276', 'e277', 'e280', 'e278', 'e279', 'e515'];
var QA_PER_DOOR = ['e184', 'e185', 'e186', 'e187', 'e026', 'e516', 'e328', 'e318'];
var QA_WALLPAPER = { e368: '실크', e373: '실크', e369: '합지' };
var QA_PAINT = ['e302', 'e313', 'e314'];

function qaWaste(trade, fallback){
  var rows = (EST.db && EST.db.qtyBasis) || [];
  for (var i = 0; i < rows.length; i++){ if (rows[i].trade === trade && rows[i].factor === 1) return estNum(rows[i].waste); }
  return fallback;
}
function qaUp(n, step){ step = step || 1; return Math.ceil(n / step - 1e-9) * step; }
function qaR1(n){ return Math.round(n * 10) / 10; }
function qaWon(n){ return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }

// v40.60 — 34평 기본 가이드 (#40373) 수량표·면적 기준·부속 연동
// v40.67 — 기본값을 대표님이 2026-12-10 직접 작성한 34평 견적서(est_mxgtgxkb129 · 두산알프하임, 76개 품목)로
//   그대로 바꿨다. 품목·수량·단가(sale/cost)를 이 표에서 그대로 쓰므로 `34평` 버튼을 누르면 그 견적서와
//   76개 품목·수량·단가가 100% 같게 담긴다. (단가DB public/data/estimate-db.json 은 건드리지 않는다 —
//   이 표가 34평 기본 단가이고, 표에 없는 다른 품목은 지금처럼 단가DB 값을 쓴다.)
//   v41.4 — 항목 정리(욕실 철거 2줄→1 · 전기·액세서리 철거 2줄→1 · 청소건→액세서리 세트)로 73줄, 금액 합은 그대로.
var QA_EPY_RATIO = 27 / 34;          /* 공급 34평 = 전용 27평 */
var QA_GUIDE_PY = 34;                /* 아래 수치의 기준 평형 */
/* k — 수량 규칙
   lin  : 면적·길이·물량 비례(평·㎡·m·자·본·box·품·회·대) → round(34평 수량 × 평수/34)
   fix  : 평형과 무관한 개소·세트·식(분전반·실링팬·중문·욕조·도어락 등) → 그대로
   bath : 욕실 수 비례 (34평 기준 2곳) → round(수량/2 × 욕실 수)
   door : 방+욕실 수 비례 (34평 기준 방3+욕실2=5) → round(수량/5 × (방+욕실)) */
var QA_T34 = [
  { id: 'e211', trade: '방수', mid: '욕실 방수', name: '욕실 방수 (바닥·벽 도막 2회)', unit: '식', q: 2, k: 'bath', s: 300000, c: 240000, why: '욕실 2곳 방수' },
  { id: 'e114', trade: '전기', mid: '입배선', name: '전체 입배선 교체 (4.0SQ)', unit: '평', q: 3, k: 'lin', s: 73000, c: 60000, why: '입배선 4SQ 3평' },
  { id: 'e505', trade: '전기', mid: '', name: '누전차단기 교체', unit: '개', q: 6, k: 'fix', s: 45000, c: 36000, why: '누전차단기 6개' },
  { id: 'e123', trade: '전기', mid: '', name: '실링팬 단독배선', unit: '개소', q: 2, k: 'fix', s: 65000, c: 52000, why: '실링팬 2개소' },
  { id: 'e141', trade: '창호', mid: '창호', name: '발코니 단창 (KCC)', unit: '㎡', q: 27, k: 'lin', s: 242000, c: 155000, why: '발코니 단창 27㎡' },
  { id: 'e144', trade: '창호', mid: '창호', name: '실내 이중창 (KCC)', unit: '㎡', q: 27, k: 'lin', s: 152000, c: 210000, why: '실내 이중창 27㎡' },
  { id: 'e188', trade: '목공', mid: '목공', name: '천장 몰딩', unit: '본', q: 27, k: 'lin', s: 20000, c: 16000, why: '천장 몰딩 27본' },
  { id: 'e189', trade: '목공', mid: '목공', name: '걸레받이', unit: '본', q: 27, k: 'lin', s: 15000, c: 12000, why: '걸레받이 27본' },
  { id: 'e530', trade: '타일', mid: '욕실 타일', name: '거실욕실 타일 600×600', unit: 'box', q: 20, k: 'bath', s: 44000, c: 35200, why: '거실욕실 20박스' },
  { id: 'e533', trade: '타일', mid: '욕실 타일', name: '안방욕실 타일 600×600', unit: 'box', q: 17, k: 'bath', s: 44000, c: 35200, why: '안방욕실 17박스' },
  { id: 'e001', trade: '설계', mid: '실시설계·도면', name: '설계·도면 (평면·입면·상세)', unit: '평', q: 34, k: 'lin', s: 60000, c: 12000, why: '설계·도면 34평' },
  { id: 'e013', trade: '가설', mid: '현장사전준비', name: '입주민 동의서 대행', unit: '식', q: 1, k: 'fix', s: 150000, c: 120000, why: '입주민 동의서 1식' },
  { id: 'e007', trade: '가설', mid: '엘리베이터 보양', name: '엘리베이터 보양', unit: '식', q: 1, k: 'fix', s: 250000, c: 200000, why: '엘리베이터 보양 1식' },
  { id: 'e020', trade: '철거', mid: '', name: '주방가구 철거 (상·하부장·상판)', unit: '식', q: 1, k: 'fix', s: 150000, c: 75000, why: '주방가구 철거 1식' },
  { id: 'e047', trade: '철거', mid: '철거', name: '붙박이장·신발장 철거', unit: '자', q: 13, k: 'lin', s: 11000, c: 5500, why: '붙박이·신발장 13자' },
  { id: 'e026', trade: '철거', mid: '문틀·문짝 철거', name: '방문·문틀 철거', unit: '세트', q: 5, k: 'door', s: 56000, c: 28000, why: '방문·문틀 5세트' },
  { id: 'e027', trade: '철거', mid: '몰딩 철거', name: '몰딩·걸레받이 철거', unit: 'm', q: 68, k: 'lin', s: 1500, c: 750, why: '몰딩·걸레받이 철거 68m' },
  { id: 'e022', trade: '철거', mid: '', name: '마루 철거', unit: '평', q: 34, k: 'lin', s: 31000, c: 15500, why: '마루 철거 34평' },
  /* v41.4 — 욕실 도기·천장재 철거(e021) + 욕실 타일 철거(e037) → 욕실 철거 한 줄, 전등·콘센트(e036) + 인터폰·도어락(e051) → 한 줄 (금액 합 그대로) */
  { id: 'e540', trade: '철거', mid: '욕실 철거', name: '욕실 철거 (타일·도기·천장재)', unit: '개소', q: 2, k: 'bath', s: 514000, c: 257000, why: '욕실 철거 2개소' },
  { id: 'e541', trade: '철거', mid: '전기·잡철물 철거', name: '전기·액세서리 철거 (전등·콘센트·인터폰·도어락)', unit: '식', q: 1, k: 'fix', s: 241000, c: 120500, why: '전기·액세서리 철거 1식' },
  { id: 'e019', trade: '철거', mid: '폐기물 상차·운반', name: '폐기물 반출 (1톤 트럭)', unit: '대', q: 2, k: 'lin', s: 455000, c: 227500, why: '폐기물 반출 2대' },
  { id: 'e054', trade: '철거', mid: '', name: '폐기물 상하차·현장 정리', unit: '식', q: 1, k: 'fix', s: 137000, c: 68500, why: '상하차·현장 정리 1식' },
  { id: 'e113', trade: '전기', mid: '입배선', name: '전체 입배선 교체 (2.5SQ)', unit: '평', q: 34, k: 'lin', s: 51000, c: 40000, why: '입배선 2.5SQ 34평' },
  { id: 'e118', trade: '전기', mid: '조명 타공', name: '다운라이트 타공·설치', unit: '개', q: 33, k: 'lin', s: 15000, c: 12000, why: '다운라이트 33개' },
  { id: 'e507', trade: '전기', mid: '간접조명 LED 설치', name: 'T5 간접조명', unit: 'm', q: 18, k: 'lin', s: 12000, c: 26000, why: 'T5 간접조명 18m' },
  { id: 'e124', trade: '전기', mid: '전기 인력', name: '전기 기술자', unit: '품', q: 1, k: 'lin', s: 344000, c: 275000, why: '전기 기술자 1품' },
  { id: 'e125', trade: '전기', mid: '전기 인력', name: '전기 보조 기술자', unit: '품', q: 1, k: 'lin', s: 288000, c: 230000, why: '전기 보조 1품' },
  { id: 'e152', trade: '창호', mid: '', name: '기존 창호 철거·폐기', unit: '식', q: 1, k: 'fix', s: 546000, c: 411000, why: '기존 창호 철거 1식' },
  { id: 'e151', trade: '창호', mid: '', name: '창호 사춤·미장', unit: '식', q: 1, k: 'fix', s: 182000, c: 145600, why: '창호 사춤·미장 1식' },
  { id: 'e184', trade: '목공', mid: '', name: '문틀+문짝 (일반 기성)', unit: '세트', q: 5, k: 'door', s: 549000, c: 439000, why: '문틀+문짝 5세트' },
  { id: 'e207', trade: '목공', mid: '목공', name: '목공 기술자', unit: '품', q: 2, k: 'lin', s: 458000, c: 366000, why: '목공 기술자 2품' },
  { id: 'e208', trade: '목공', mid: '목공', name: '목공 준기술자', unit: '품', q: 1, k: 'lin', s: 345000, c: 276000, why: '목공 준기술자 1품' },
  { id: 'e516', trade: '목공', mid: '', name: '방문 손잡이', unit: '개', q: 5, k: 'door', s: 45000, c: 36000, why: '방문 손잡이 5개' },
  { id: 'e243', trade: '타일', mid: '타일', name: '타일 부자재 (접착제·줄눈)', unit: '㎡', q: 8, k: 'lin', s: 8000, c: 6400, why: '타일 부자재 8㎡' },
  { id: 'e244', trade: '타일', mid: '타일', name: '타일 기술자', unit: '품', q: 6, k: 'lin', s: 435000, c: 348000, why: '타일 기술자 6품' },
  { id: 'e245', trade: '타일', mid: '타일', name: '타일 준기술자', unit: '품', q: 2, k: 'lin', s: 366000, c: 293000, why: '타일 준기술자 2품' },
  { id: 'e250', trade: '타일', mid: '', name: '일반 욕조 (측면 타일)', unit: '개소', q: 1, k: 'fix', s: 344000, c: 275000, why: '욕조 1개소' },
  { id: 'e217', trade: '타일', mid: '주방 벽타일', name: '주방 벽타일 (자재 포함)', unit: '㎡', q: 5, k: 'lin', s: 80000, c: 64000, why: '주방 벽타일 5㎡' },
  { id: 'e231', trade: '타일', mid: '현관 타일', name: '현관·발코니 바닥타일 시공', unit: '㎡', q: 8, k: 'lin', s: 50000, c: 40000, why: '현관·발코니 타일 8㎡' },
  { id: 'e253', trade: '욕실', mid: '도기·수전 일괄 설치', name: '도기·수전 설치비', unit: '식', q: 2, k: 'bath', s: 233000, c: 186400, why: '도기·수전 설치 2식' },
  { id: 'e268', trade: '욕실', mid: '', name: '세면대 (보급형)', unit: '개', q: 2, k: 'bath', s: 146000, c: 116800, why: '세면대 2개' },
  { id: 'e270', trade: '욕실', mid: '', name: '양변기 (보급형)', unit: '개', q: 2, k: 'bath', s: 146000, c: 116800, why: '양변기 2개' },
  { id: 'e272', trade: '욕실', mid: '', name: '세면 수전 (보급형)', unit: '개', q: 2, k: 'bath', s: 62500, c: 50000, why: '세면 수전 2개' },
  { id: 'e274', trade: '욕실', mid: '', name: '샤워 수전 (보급형)', unit: '개', q: 2, k: 'bath', s: 100000, c: 80000, why: '샤워 수전 2개' },
  { id: 'e276', trade: '욕실', mid: '', name: '욕실 상부장 (플랩·슬라이딩 1200 기성)', unit: '개', q: 2, k: 'bath', s: 250000, c: 200000, why: '욕실 상부장 2개' },
  { id: 'e292', trade: '욕실', mid: '도기세팅', name: '욕실 천장재 SMC', unit: '세트', q: 2, k: 'bath', s: 250000, c: 200000, why: '욕실 천장재 2세트' },
  { id: 'e290', trade: '욕실', mid: '도기세팅', name: '샤워 파티션 (강화유리)', unit: '세트', q: 1, k: 'fix', s: 280000, c: 224000, why: '샤워 파티션 1세트' },
  { id: 'e281', trade: '욕실', mid: '', name: '욕실 액세서리 세트 (보급형 · 청소건 포함)', unit: '세트', q: 2, k: 'bath', s: 90000, c: 72000, why: '욕실 액세서리 2세트' },
  { id: 'e283', trade: '욕실', mid: '도기세팅', name: '환풍기 (힘펠 휴젠뜨)', unit: '개', q: 2, k: 'bath', s: 220000, c: 176000, why: '환풍기 2개' },
  { id: 'e267', trade: '욕실', mid: '', name: '육가·트렌치 유가', unit: '개', q: 2, k: 'bath', s: 108000, c: 86000, why: '육가·트렌치 2개' },
  { id: 'e519', trade: '중문', mid: '3연동 중문', name: '원슬라이딩 중문', unit: '세트', q: 1, k: 'fix', s: 800000, c: 640000, why: '원슬라이딩 중문 1세트' },
  { id: 'e330', trade: '필름', mid: '', name: '현관문 필름 (방화문)', unit: '개소', q: 1, k: 'fix', s: 220000, c: 176000, why: '현관문 필름 1개소' },
  { id: 'e312', trade: '도장', mid: '도장', name: '발코니 탄성코트 (추가 1곳)', unit: '개소', q: 2, k: 'lin', s: 162000, c: 130000, why: '발코니 탄성코트 추가 2곳' },
  { id: 'e311', trade: '도장', mid: '도장', name: '발코니 탄성코트 (1곳)', unit: '개소', q: 1, k: 'fix', s: 410000, c: 348000, why: '발코니 탄성코트 1곳' },
  { id: 'e368', trade: '도배', mid: '실크벽지', name: '실크벽지 도배 (신한·개나리·LX)', unit: '평', q: 34, k: 'lin', s: 80000, c: 64000, why: '실크벽지 34평' },
  { id: 'e378', trade: '도배', mid: '도배', name: '도배 기술자', unit: '품', q: 7, k: 'lin', s: 321000, c: 257000, why: '도배 기술자 7품' },
  { id: 'e351', trade: '마루', mid: '', name: '강마루 기본 (한솔·스타·노바)', unit: '평', q: 29, k: 'lin', s: 112000, c: 90000, why: '강마루 29평' },
  { id: 'e432', trade: '가구', mid: '가구 상판', name: '상판 인조대리석 (LX하이막스·오로라)', unit: 'm', q: 3, k: 'lin', s: 200000, c: 160000, why: '상판 3m' },
  { id: 'e395', trade: '가구', mid: '주방 하부장', name: '싱크대 하부장 (여닫이)', unit: 'm', q: 2, k: 'lin', s: 450000, c: 360000, why: '하부장 여닫이 2m' },
  { id: 'e437', trade: '가구', mid: '', name: '싱크대 하부장 (서랍)', unit: 'm', q: 1, k: 'lin', s: 500000, c: 400000, why: '하부장 서랍 1m' },
  { id: 'e398', trade: '가구', mid: '주방 상부장', name: '싱크대 상부장 (여닫이)', unit: 'm', q: 3, k: 'lin', s: 300000, c: 240000, why: '상부장 3m' },
  { id: 'e400', trade: '가구', mid: '', name: '키큰장·냉장고장', unit: 'm', q: 1, k: 'lin', s: 650000, c: 520000, why: '키큰장·냉장고장 1m' },
  { id: 'e402', trade: '가구', mid: '', name: '붙박이장·드레스룸장', unit: 'm', q: 3, k: 'lin', s: 650000, c: 520000, why: '붙박이장·드레스룸 3m' },
  { id: 'elmxgu3bu97449', trade: '가구', mid: '직접 입력', name: '신발장', unit: 'm', q: 1.2, k: 'lin', s: 520000, c: 360000, why: '신발장 1.2m' },
  { id: 'e454', trade: '청소', mid: '실리콘 코킹', name: '실리콘 마감 (전체)', unit: '평', q: 34, k: 'lin', s: 10000, c: 8000, why: '실리콘 34평' },
  { id: 'e460', trade: '청소', mid: '공사 청소', name: '공정 중 분진 청소', unit: '평', q: 34, k: 'lin', s: 10000, c: 8000, why: '분진 청소 34평' },
  { id: 'e464', trade: '감리', mid: '', name: '준공 점검·펀치리스트', unit: '식', q: 1, k: 'fix', s: 20000, c: 15000, why: '준공 점검 1식' },
  { id: 'e463', trade: '가설', mid: '', name: '자재 양중', unit: '회', q: 2, k: 'lin', s: 225000, c: 180000, why: '자재 양중 2회' },
  { id: 'e479', trade: '감리', mid: '', name: '현장 감리', unit: '평', q: 34, k: 'lin', s: 20000, c: 16000, why: '현장 감리 34평' },
  { id: 'e481', trade: '감리', mid: '', name: '품질 점검 (방문 1회)', unit: '회', q: 1, k: 'fix', s: 226000, c: 181000, why: '품질 점검 1회' },
  { id: 'e468', trade: '기타', mid: '', name: '현장 경비·소모품', unit: '평', q: 34, k: 'lin', s: 8000, c: 6400, why: '현장 경비 34평' },
  { id: 'e471', trade: '기타', mid: '', name: '도어락 (일반)', unit: '개', q: 1, k: 'fix', s: 314000, c: 251000, why: '도어락 1개' },
  { id: 'e476', trade: '기타', mid: '', name: '컨실러·보수재·리터치', unit: '평', q: 34, k: 'lin', s: 6200, c: 5000, why: '컨실러 34평' },
];

/* id 로 바로 찾는 표 */
var QA34 = {};
QA_T34.forEach(function(r){ QA34[r.id] = r; });
/* 예전 34평 가이드에만 있던 품목 — 새 기본 76개에는 없지만, 낱개로 담을 때 자동 수량은 그대로 준다. */
var QA_LEGACY = {
  e034: { q: 3, k: 'lin', why: '가벽 3㎡' },
  e025: { q: 104, k: 'lin', why: '천장 석고보드·틀 104㎡' },
  e050: { q: 5, k: 'lin', why: '곰팡이 제거 5평' },
  e213: { q: 4, k: 'lin', why: '발코니 바닥 4㎡' },
  e171: { q: 5, k: 'fix', why: '문틀·문짝 5세트' },
  e191: { q: 7, k: 'fix', why: 'TV 반매립 7㎡' },
  e164: { q: 34, k: 'lin', why: '몰딩 34m(14본)' },
  e180: { q: 34, k: 'lin', why: '걸레받이 34m(14본)' }
};
/* 기본 76개에 없는 다른 타일(같은 면적·다른 디자인)을 골랐을 때의 박스 수 */
var QA_TILE_GUIDE = { e531: 20, e532: 20, e534: 17, e535: 17 };
/* 평형별 기본값 — 욕실은 네 평형 모두 2곳(대표님 34평 견적과 같은 구성), 방은 38평부터 4개.
   이미 넣어 둔 방·욕실 수가 있으면 그 값을 지키고, 없을 때만 이 기본값을 넣는다. */
var QA_PRESETS = {
  24: { py: 24, rooms: 3, baths: 2 },
  34: { py: 34, rooms: 3, baths: 2 },
  38: { py: 38, rooms: 4, baths: 2 },
  42: { py: 42, rooms: 4, baths: 2 }
};
/* v40.68(#41240) — 방·욕실 스텝퍼가 움직일 수 있는 범위. 방 1~8개 · 욕실 1~5곳. */
var QA_CNT = { rooms: [1, 8], baths: [1, 5] };
function qaGuideMeta(id){ return QA34[id] || QA_LEGACY[id] || null; }
/* 34평 기준 수량 q 를 targetPy 평에 맞춘다(34평이면 그대로). 1.2m 같은 소수 수량은 소수 한 자리로. */
function qaScaleQty(q, targetPy){
  var py = targetPy > 0 ? targetPy : QA_GUIDE_PY;
  var raw = q * py / QA_GUIDE_PY;
  if (!(raw > 0)) return 1;
  if (Math.abs(q - Math.round(q)) > 1e-9) return Math.max(0.1, Math.round(raw * 10) / 10);
  return Math.max(1, Math.round(raw));
}
/* 기본 표 한 줄의 수량 — 평수·방·욕실 수를 넣으면 k 규칙대로 계산한다. */
function qaTmplQty(row, py, rooms, baths){
  if (!row) return null;
  if (row.k === 'fix') return row.q;
  if (row.k === 'bath') return Math.max(1, Math.round(row.q / 2 * (baths || 2)));
  if (row.k === 'door') return Math.max(1, Math.round(row.q / 5 * ((rooms || 3) + (baths || 2))));
  return qaScaleQty(row.q, py);
}
function qaGuideQty(id, e){
  var g = qaGuideMeta(id);
  if (!g) return null;
  var b = qaBase(e);
  return qaTmplQty(g, b.py || QA_GUIDE_PY, b.rooms, b.baths);
}
function qaGuideWhy(id, e){
  var g = qaGuideMeta(id);
  if (!g) return '';
  var b = qaBase(e);
  if (g.k === 'lin' && b.py && b.py !== QA_GUIDE_PY) return g.why + ' · ' + b.py + '평 비례';
  if (g.k === 'bath' && b.baths && b.baths !== 2) return g.why + ' · 욕실 ' + b.baths + '곳';
  if (g.k === 'door' && b.rooms && (b.rooms + b.baths) !== 5) return g.why + ' · 방 ' + b.rooms + '·욕실 ' + b.baths;
  return g.why;
}

function qaBase(e){
  e = e || EST.draft || {};
  var q = e.qa || {};
  var py = parseFloat(String(e.pyeong || '').replace(/[^0-9.]/g, '')) || 0;
  /* v40.60 — 대표 지시(#40373): 공급 34평 = 전용 27평. 다른 평형도 같은 비율로 계산한다. */
  var area = estNum(q.area) || (py ? Math.round(py * QA_EPY_RATIO * 3.3058) : 0);
  /* v40.67 — 방·욕실 기본값: 방은 35평부터 4개(그 아래 3개, 15평 미만 1개), 욕실은 15평 미만만 1곳·
     그 밖은 2곳. 대표님 34평 견적서가 방3·욕실2 구성이라 24평형도 욕실 2곳을 기본으로 본다. */
  var rooms = (q.rooms === undefined || q.rooms === '') ? (py && py >= 35 ? 4 : (py && py < 15 ? 1 : 3)) : estNum(q.rooms);
  var baths = (q.baths === undefined || q.baths === '') ? (py && py < 15 ? 1 : 2) : estNum(q.baths);
  var ceil = estNum(q.ceil) || 2.3;
  var perim = area * 1.15;
  var wall = perim * ceil * 0.85;
  return {
    py: py, area: area, epy: area / 3.3058, rooms: rooms, baths: baths, ceil: ceil,
    perim: perim, wall: wall, ceilA: area, doors: rooms + baths,
    bathWall: baths * 17, bathFloor: baths * 3.5, kitchenWall: 4, entryFloor: 2.5,
    ok: py > 0 && area > 0
  };
}

/* 타일 시공 면적 합(지금 담긴 줄 기준, 없으면 추정 면적). */
function qaTileArea(e, b){
  var sum = 0;
  (e.items || []).forEach(function(l){ if (QA_TILE_AREA[l.id]) sum += estNum(l.qty); });
  if (!sum) sum = qaUp((b.bathWall + b.bathFloor + b.kitchenWall + b.entryFloor) * (1 + qaWaste('타일', 0.08)));
  return sum;
}
function qaTileSize(name){
  var m = String(name || '').match(/(\d{3,4})×(\d{3,4})/);
  return m ? m[1] + '×' + m[2] : '';
}

/* 품목 하나의 자동 수량 · 근거 · 발주 안내. 규칙이 없으면 null. */
/* v40.60 — `사용 / 정지` 토글. 정지면 자동 계산·참고값·자동 덮어쓰기를 모두 멈추고
   사용자가 직접 넣은 수량만 쓴다(견적서에 저장된다). */
function qaOn(e){
  e = e || EST.draft || {};
  return !(e.qa && e.qa.off);
}
function qaRule(line, e){
  e = e || EST.draft || {};
  if (!qaOn(e)) return null;
  var b = qaBase(e);
  if (!b.ok || !line) return null;
  /* v41.4 — 창호·타일 계산기로 채운 줄은 자동 물량이 건드리지 않는다. */
  if (line.calc) return null;
  var id = line.id, unit = line.unit;
  var wT = qaWaste('타일', 0.08), wM = qaWaste('마루', 0.07), wW = qaWaste('도배', 0.10), wF = 0.15, wB = 0.05;
  var r = null;
  /* v40.60 — 34평 기본 가이드(#40373)가 있는 품목은 그 수량을 먼저 쓴다. */
  if (qaGuideMeta(id)){
    var gq = qaGuideQty(id, e);
    return { qty: gq, why: qaGuideWhy(id, e) };
  }
  if (QA_TILE_GUIDE[id] != null){
    /* v40.68 — 기본 76개에 없는 다른 타일 디자인도 욕실 수에 맞춰 박스 수가 따라간다(34평 기준 2곳). */
    var tg = Math.max(1, Math.round(QA_TILE_GUIDE[id] / 2 * (b.baths || 2)));
    return { qty: tg, why: (/안방/.test(line.name) ? '안방욕실 ' : '거실욕실 ') + QA_TILE_GUIDE[id] + '박스' + ((b.baths || 2) !== 2 ? ' · 욕실 ' + b.baths + '곳' : '') };
  }
  /* 조명 전원장치(SMPS) — 라인조명 + 마그네틱 길이 합 ÷ 2 (올림) */
  if (id === 'e107'){
    var mLight = 0;
    (e.items || []).forEach(function(l2){
      if (l2 === line) return;
      if (/라인조명|마그네틱/.test(String(l2.name || ''))) mLight += estNum(l2.qty);
    });
    if (!mLight) return { qty: null, why: '' };
    return { qty: Math.ceil(mLight / 2), why: '라인·마그네틱 ' + mLight + 'm ÷ 2' };
  }
  if (QA_TILE_AREA[id]){
    var key = QA_TILE_AREA[id], base = b[key], qty = qaUp(base * (1 + wT));
    var sz = QA_TILE_SIZE[key], bx = QA_TILE_BOX[sz];
    var why = key === 'bathWall' || key === 'bathFloor' ? '욕실 ' + b.baths + '곳 ' + qaR1(base) + '㎡+' + Math.round(wT * 100) + '%'
      : (key === 'kitchenWall' ? '주방 벽 ' : '현관 ') + base + '㎡+' + Math.round(wT * 100) + '%';
    r = { qty: qty, why: why, order: sz + ' 약 ' + qaUp(qty / bx[0]) + '박스' };
  } else if (unit === 'BOX' && line.trade === '타일'){
    var s2 = qaTileSize(line.name), bx2 = QA_TILE_BOX[s2];
    if (!bx2) return null;
    var ta = qaTileArea(e, b);
    r = { qty: qaUp(ta / bx2[0]), why: '시공 ' + qaR1(ta) + '㎡ ÷ 1박스 ' + bx2[0] + '㎡' };
  } else if (id === 'e243'){
    var ta2 = qaTileArea(e, b);
    r = { qty: qaUp(ta2), why: '타일 시공 ' + qaR1(ta2) + '㎡', order: '접착제 ' + qaUp(ta2 * 4 / 20) + '포(20kg) · 줄눈 ' + qaUp(ta2 * 0.5) + 'kg' };
  } else if (id === 'e211'){
    var per = 3.5 + 7.4 * 1.2, wa = b.baths * per;
    var q2 = qaUp(wa * 1.1);
    r = { qty: q2, why: '욕실 ' + b.baths + '곳 ' + qaR1(wa) + '㎡+10%', order: '방수재 약 ' + qaUp(q2 * 1.8) + 'kg' };
  } else if (QA_WALLPAPER[id]){
    var wa2 = (b.wall + b.ceilA) * (1 + wW);
    r = { qty: b.py, why: '공급 ' + b.py + '평', order: QA_WALLPAPER[id] + ' 약 ' + qaUp(wa2 / 16.5) + '롤 (1롤 16.5㎡)' };
  } else if (QA_PAINT.indexOf(id) >= 0){
    var lit = (b.wall + b.ceilA) * 0.25;
    r = { qty: b.py, why: '공급 ' + b.py + '평', order: '페인트 18L ' + qaUp(lit / 18) + '통 (2회)' };
  } else if (line.trade === '마루' && unit === '평' && line.kind !== 'labor' && /마루|장판/.test(line.name) && !/보수|보양/.test(line.name)){
    var fa = b.area * (1 + wM);
    var o = /장판/.test(line.name) ? '장판 약 ' + qaUp(fa / 1.8) + 'm (폭 1.8m)' : '약 ' + qaUp(fa / 3) + '박스 (1박스≈3㎡)';
    r = { qty: qaUp(b.epy * (1 + wM), 0.5), why: '전용 ' + qaR1(b.epy) + '평+' + Math.round(wM * 100) + '%', order: o };
  } else if (id === 'e522' || id === 'e362'){
    r = { qty: qaUp(b.epy, 0.5), why: '전용 ' + qaR1(b.epy) + '평' };
  } else if (id === 'e188' || id === 'e189'){
    r = { qty: b.py, why: '공급 ' + b.py + '평', order: '약 ' + qaUp(b.perim * (1 + wB) / 2.4) + '본 (2.4m)' };
  } else if (id === 'e164' || id === 'e180'){
    var len = qaUp(b.perim * (1 + wB));
    r = { qty: len, why: '둘레 ' + Math.round(b.perim) + 'm+' + Math.round(wB * 100) + '%', order: '약 ' + qaUp(len / 2.4) + '본 (2.4m)' };
  } else if (id === 'e027'){
    var m27 = Math.round(28 * (b.py || QA_GUIDE_PY) / QA_GUIDE_PY) * 2.4;
    r = { qty: qaUp(m27), why: '몰딩·걸레받이 28본 × 2.4m (34평 기준)' };
  } else if (id === 'e334' || id === 'e335'){
    r = { qty: b.py, why: '공급 ' + b.py + '평', order: '필름 약 ' + qaUp(b.perim * (1 + wF)) + 'm' };
  } else if (QA_PER_DOOR.indexOf(id) >= 0){
    var fo = '';
    if (id === 'e328'){ var fm = qaUp(b.doors * 4.4 * (1 + wF)); fo = '필름 약 ' + fm + 'm (50m 롤 ' + qaUp(fm / 50) + '개)'; }
    if (id === 'e318'){ fo = '문틀 필름 약 ' + qaUp(b.doors * 2.5 * (1 + wF)) + 'm'; }
    r = { qty: b.doors, why: '방 ' + b.rooms + '+욕실 ' + b.baths, order: fo };
  } else if (id === 'e319' || id === 'e326'){
    var a3 = estNum(line.qty);
    if (a3 > 0) return { qty: null, why: '', order: '필름 약 ' + qaUp(a3 * (1 + wF) / 1.22) + 'm' };
    return null;
  } else if (QA_PER_BATH.indexOf(id) >= 0){
    r = { qty: id === 'e515' ? b.baths : b.baths, why: '욕실 ' + b.baths + '곳' };
  } else if (unit === '평' && line.kind !== 'labor'){
    r = { qty: b.py, why: '공급 ' + b.py + '평' };
  }
  return r;
}

/* 새로 담는 줄에 자동 수량을 넣는다. */
function qaInitLine(line, e){
  var r = qaRule(line, e);
  if (r && r.qty){ line.qty = r.qty; line.qa = 1; }
  return line;
}
/* 「수량 다시 채우기」 — 자동 줄만 다시 계산(직접 고친 줄은 그대로). 타일 박스·부자재는 시공 면적 다음에. */
function qaRefill(all){
  var e = EST.draft;
  if (!e || !qaOn(e)) return 0;
  var n = 0;
  /* v40.66 — `수량 다시 채우기`(all)는 손으로 뺐던 SMPS 도 다시 담는다. */
  var sm = qaSyncSmps(e, !!all);
  if (sm && sm.changed) n++;
  [false, true].forEach(function(second){
    (e.items || []).forEach(function(l){
      var dep = l.unit === 'BOX' || l.id === 'e243';
      if (dep !== second) return;
      if (l.calc) return;            /* v41.4 — 계산기로 채운 줄은 「수량 다시 채우기」도 그대로 둔다 */
      if (!l.qa && !all) return;
      var r = qaRule(l, e);
      if (r && r.qty){ if (l.qty !== r.qty) n++; l.qty = r.qty; l.qa = 1; }
    });
  });
  return n;
}
/* DB 품목 하나로 견적 줄을 만든다(담기·가이드·부속 자동 담기가 같은 모양을 쓴다). */
function estLineFromDb(item){
  var e = EST.draft || {};
  var qty = 1;
  if (item.unit === '평'){
    var p = parseFloat(String(e.pyeong || '').replace(/[^0-9.]/g, ''));
    if (isFinite(p) && p > 0) qty = p;
  }
  return {
    id: item.id, trade: item.trade, mid: item.mid || '', name: item.name,
    spec: item.spec || '', brand: item.brand || '', unit: item.unit,
    qty: qty, sale: estNum(item.sale), cost: estNum(item.cost),
    mat: item.mat, labor: item.labor, out: item.out, trans: item.trans, exp: item.exp,
    note: ''
  };
}

/* v40.60 — 조명 전원장치(SMPS): 라인조명 + 마그네틱 길이 합 ÷ 2(올림)로 자동 체크·수량 반영.
   v40.66(#40883) — 체크할 때만 맞추던 것을 수량이 바뀌는 모든 경로(체크·해제·스텝퍼·직접 입력·
   줄 삭제·공종 전체 선택·직접 추가 품목)에서 그 자리에서 맞추도록 고쳤다. */
/* SMPS 수량에 영향을 주는 줄 — 라인조명·마그네틱(직접 추가한 줄도 이름으로 잡는다). */
function estSmpsSrc(l){
  if (!l || l.id === 'e107') return false;
  if (l.id === 'e120' || l.id === 'e121') return true;
  return /라인조명|마그네틱/.test(String(l.name || ''));
}
/* 라인조명 + 마그네틱 길이 합(m). */
function qaSmpsLen(e){
  var m = 0;
  ((e || {}).items || []).forEach(function(l){ if (estSmpsSrc(l)) m += estNum(l.qty); });
  return Math.round(m * 100) / 100;
}
/*
  SMPS(e107) 줄을 지금 라인·마그네틱 길이에 맞춘다.
  돌려주는 값 { changed, added, removed, qty, m } 로 화면(줄·소계·합계)을 그 자리에서 맞춘다.
  · 물량 자동 산출을 정지해도 이 줄은 라인·마그네틱에 딸린 부속이라 함께 맞춘다
    (정지 상태에서 안 맞추면 '수량을 바꿔도 반응이 없다'가 그대로 남는다).
  · 손으로 e107 수량을 고친 뒤에는, 라인·마그네틱 길이가 그대로면 손 값을 지킨다.
  · 라인·마그네틱이 0m 가 되면 자동으로 담아 둔 SMPS 는 함께 뺀다.
  · 손으로 뺀 SMPS(e.smpsOff)는 다시 담아 주지 않는다 — `수량 다시 채우기`(force)로만 복구.
*/
function qaSyncSmps(e, force){
  e = e || EST.draft;
  var out = { changed: false, added: false, removed: false, qty: 0, m: 0, id: 'e107' };
  if (!e) return out;
  var m = qaSmpsLen(e);
  var q = m > 0 ? Math.ceil(m / 2) : 0;
  out.m = m; out.qty = q;
  var idx = -1;
  (e.items || []).forEach(function(l, i){ if (l && l.id === 'e107') idx = i; });
  var line = idx >= 0 ? e.items[idx] : null;
  if (!q){
    if (line && (line.smpsAuto || line.qa)){
      e.items.splice(idx, 1);
      out.changed = true; out.removed = true;
    }
    return out;
  }
  if (!line){
    if (e.smpsOff && !force) return out;
    var it = estDbItem('e107');
    if (!it) return out;
    line = estLineFromDb(it);
    line.qty = q; line.qa = 1; line.smpsAuto = 1; line.smpsM = m;
    e.items.push(line);
    e.smpsOff = 0;
    out.changed = true; out.added = true;
    return out;
  }
  var wasAuto = !!line.qa;
  /* 손으로 고친 수량은 라인·마그네틱 길이가 그대로일 때만 지킨다. */
  if (!wasAuto && !force && line.smpsM === m) return out;
  var before = estNum(line.qty);
  line.qty = q; line.qa = 1; line.smpsAuto = 1; line.smpsM = m;
  out.changed = before !== q || !wasAuto;
  return out;
}

/* v40.67 — `24평 · 34평 · 38평 · 42평` 원클릭 반영.
   · 견적서 평형(e.pyeong)과 산출 기준(전용면적)을 그 평형으로 맞추고(방·욕실은 이미 넣은 값이 있으면 그대로),
   · 34평 기본 76개 품목(QA_T34)을 평수에 맞춘 수량과 대표님 견적서 단가로 채운다.
   · 이미 담긴 줄은 수량·단가만 다시 맞춘다 — 24평 → 38평 → 42평으로 눌러도 줄이 겹쳐 늘지 않는다.
   · 기본 76개에 없는 줄(대표님이 직접 더한 품목)은 건드리지 않는다.
   · 라인조명·마그네틱이 있으면 조명 전원장치(SMPS)도 규칙대로 함께 맞춘다(qaSyncSmps). */
function qaApplyPreset(py){
  var e = EST.draft;
  var P = QA_PRESETS[py];
  if (!e || !P) return null;
  /* 평형 글자는 뒷부분(`/전체인테리어`)을 살려 `24평/전체인테리어` 처럼 바꾼다. */
  var old = String(e.pyeong || '');
  var tail = old.indexOf('/') >= 0 ? old.slice(old.indexOf('/')) : '';
  e.pyeong = P.py + '평' + tail;
  e.qa = e.qa || {};
  var wasOff = !!e.qa.off;
  delete e.qa.off;                       /* 평형을 새로 반영하면 물량 자동 산출을 다시 켠다 */
  e.qa.area = Math.round(P.py * QA_EPY_RATIO * 3.3058);
  /* 방·욕실도 그 평형 기본값으로 되돌린다 — 24평(방3·욕실2) → 38평(방4·욕실2)처럼
     버튼을 바꿔 눌렀을 때 늘 그 평형의 기본 구성이 나오게.
     v40.68(#41240) — 다만 지금 이미 그 평형인데 다시 누를 때는 방·욕실 스텝퍼로 맞춰 둔
     개수를 그대로 두고 수량만 다시 채운다(같은 버튼을 누르면 설정이 풀려 버리면 안 되니까). */
  var keepCnt = Math.round(parseFloat(String(old).replace(/[^0-9.]/g, '')) || 0) === P.py;
  var keepRooms = keepCnt && e.qa.rooms !== undefined && e.qa.rooms !== '' ? estNum(e.qa.rooms) : 0;
  var keepBaths = keepCnt && e.qa.baths !== undefined && e.qa.baths !== '' ? estNum(e.qa.baths) : 0;
  e.qa.rooms = keepRooms > 0 ? Math.max(QA_CNT.rooms[0], Math.round(keepRooms)) : P.rooms;
  e.qa.baths = keepBaths > 0 ? Math.max(QA_CNT.baths[0], Math.round(keepBaths)) : P.baths;
  e.smpsOff = 0;                         /* 기본 반영은 SMPS 도 다시 담는다 */
  if (e.calc && e.calc.f) e.calc.f = {};   /* v41.4 — 일반 계산기 입력값도 새 평형 기본값으로 */
  if (!Array.isArray(e.items)) e.items = [];
  var rooms = estNum(e.qa.rooms) || P.rooms, baths = estNum(e.qa.baths) || P.baths;
  var add = 0, up = 0;
  QA_T34.forEach(function(r){
    var qty = qaTmplQty(r, P.py, rooms, baths);
    var line = e.items.filter(function(l){ return l && l.id === r.id; })[0];
    if (!line){
      var it = estDbItem(r.id);
      line = it ? estLineFromDb(it)
        : { id: r.id, trade: r.trade, mid: r.mid, name: r.name, spec: '', brand: '', unit: r.unit, note: '' };
      e.items.push(line);
      add++;
    } else if (estNum(line.qty) !== qty || estNum(line.sale) !== r.s || estNum(line.cost) !== r.c){
      up++;
    }
    line.trade = r.trade;
    if (!line.mid && r.mid) line.mid = r.mid;
    line.qty = qty; line.sale = r.s; line.cost = r.c;
    line.qa = 1; line.tmpl = 1;
    delete line.calc; delete line.calcWhy;   /* v41.4 — 평형 기본을 다시 담으면 계산기 표시도 푼다 */
  });
  qaSyncSmps(e, true);
  /* 담긴 공종은 펼쳐서 바로 보이게 */
  QA_T34.forEach(function(r){ EST.open[r.trade] = true; });
  estQueueSave();
  /* 수량 칸에 커서가 남아 있으면 화면이 통째로 다시 그려지지 않아 옛 수량·옛 평형 표시가 남는다.
     버튼으로 평형을 바꾼 것이니 커서를 놓고 전체를 다시 그린다. */
  estDropFocus();
  renderView();
  var c = estCalc(e);
  return { py: P.py, count: QA_T34.length, added: add, updated: up, wasOff: wasOff, total: c.total, supply: c.supply };
}
/* 예전 `34평 기본 가이드 담기` — 이제 평형 버튼(qaApplyPreset)이 같은 일을 한다(견적서 평형을 따른다). */
function qaGuideAdd(){
  var e = EST.draft;
  if (!e) return 0;
  var py = Math.round(parseFloat(String(e.pyeong || '').replace(/[^0-9.]/g, '')) || 0);
  var r = qaApplyPreset(QA_PRESETS[py] ? py : QA_GUIDE_PY);
  return r ? r.added : 0;
}

/* v40.68(#41240) — 방·욕실 개수를 바꾸면 담겨 있는 품목 수량을 그 자리에서 다시 계산한다.
   · 34평 기본 76개(QA_T34)는 지금 평형·방·욕실 수로 qaTmplQty 를 다시 돌린다
     → door(방+욕실) 품목(방문·문틀 철거, 문틀+문짝, 방문 손잡이)과 bath(욕실) 품목
       (욕실 방수·타일 철거·도기·수전·세면대·양변기·상부장·SMC·액세서리·환풍기·육가·청소건·
       거실/안방욕실 타일 박스)이 방·욕실 수에 맞춰 늘고 준다.
   · 기본 표에 없는 줄도 `자동`(qa)으로 담긴 줄이면 각자 규칙(qaRule)대로 맞춘다 — 직접 고친 줄은 그대로.
   · 총 수량·줄 금액·공종 소계·상단/하단 합계·자동 태그까지 한 번에 맞춘다(qaCountSync). */
function qaCountApply(e){
  e = e || EST.draft;
  if (!e) return { changed: 0 };
  var b = qaBase(e);
  var py = b.py || QA_GUIDE_PY, rooms = Math.round(estNum(b.rooms)), baths = Math.round(estNum(b.baths));
  var n = 0, touched = [];
  (e.items || []).forEach(function(l){
    if (!l) return;
    var r = QA34[l.id];
    if (!r) return;
    if (l.calc) return;      /* v41.4 — 계산기로 채운 줄은 방·욕실 수가 바뀌어도 그대로(계산기에서 다시 반영) */
    var qty = qaTmplQty(r, py, rooms, baths);
    if (estNum(l.qty) !== qty){ l.qty = qty; n++; touched.push(l); }
    l.qa = 1; l.tmpl = 1;
  });
  (e.items || []).forEach(function(l){
    if (!l || QA34[l.id] || !l.qa) return;
    var r = qaRule(l, e);
    if (r && r.qty && estNum(l.qty) !== r.qty){ l.qty = r.qty; n++; touched.push(l); }
  });
  return { changed: n, touched: touched, py: py, rooms: rooms, baths: baths };
}
/* 방·욕실 숫자·기준 칩·자동 태그를 지금 값으로 다시 쓴다(전체를 다시 그리지 않아 스크롤이 안 튄다). */
function qaCountSync(){
  var e = EST.draft;
  if (!e) return;
  var b = qaBase(e);
  ['rooms', 'baths'].forEach(function(k){
    var v = Math.round(estNum(b[k])), lim = QA_CNT[k];
    var num = document.querySelector('[data-qa-cnt="' + k + '"]');
    if (num) num.textContent = v;
    var minus = document.querySelector('[data-act="est-cnt"][data-k="' + k + '"][data-d="-1"]');
    var plus = document.querySelector('[data-act="est-cnt"][data-k="' + k + '"][data-d="1"]');
    if (minus) minus.disabled = v <= lim[0];
    if (plus) plus.disabled = v >= lim[1];
  });
  var chip = document.querySelector('.qa-chips span');
  if (chip) chip.textContent = b.py + '평 · 전용 약 ' + Math.round(b.area) + '㎡ · 방 ' + Math.round(estNum(b.rooms)) + ' · 욕실 ' + Math.round(estNum(b.baths));
  (e.items || []).forEach(function(l){ estSyncQaTag(l); });
  estRefreshNumbers();
}
/* `-` / `+` 한 번 — 방·욕실 개수를 바꾸고 품목·합계·저장을 바로 맞춘다. */
function qaSetCount(key, d){
  var e = EST.draft;
  if (!e || !QA_CNT[key]) return null;
  e.qa = e.qa || {};
  var b = qaBase(e), lim = QA_CNT[key];
  var cur = Math.round(estNum(b[key])), v = Math.max(lim[0], Math.min(lim[1], cur + (Math.round(d) || 0)));
  var out = { key: key, from: cur, to: v, changed: 0, atLimit: v === cur };
  if (v === cur) return out;
  e.qa[key] = v;
  var r = qaCountApply(e);
  out.changed = r.changed;
  out.total = estCalc(e).total;
  estQueueSave();
  qaCountSync();
  return out;
}

function qaLineNoteHTML(line){
  /* v41.4 — 계산기로 채운 줄: 어디서 왔는지 보여 준다 */
  if (line && line.calc) return '<span class="qa-tag ec-tag">' + esc(line.calcWhy || (line.calc === 'win' ? '창호 계산기' : (line.calc === 'tile' ? '타일 계산기' : '계산기'))) + '</span>';
  var r = qaRule(line);
  if (!r) return '';
  var out = '';
  if (line.qa && r.why) out += '<span class="qa-tag" data-qa-tag="' + esc(line.id) + '">자동 · ' + esc(r.why) + '</span>';
  if (r.order) out += '<span class="qa-order">발주 · ' + esc(r.order) + '</span>';
  return out;
}
/* v40.60 — `사용 / 정지` 토글 버튼 한 쌍. 정지 상태는 견적서(e.qa.off)에 저장된다. */
function qaToggleHTML(){
  var on = qaOn(EST.draft);
  return '<span class="qa-sw" role="group" aria-label="물량 자동 산출">'
    + '<button type="button" class="' + (on ? 'on' : '') + '" data-act="est-qa-toggle" data-on="1" aria-pressed="' + (on ? 'true' : 'false') + '">사용</button>'
    + '<button type="button" class="' + (on ? '' : 'on') + '" data-act="est-qa-toggle" data-on="0" aria-pressed="' + (on ? 'false' : 'true') + '">정지</button>'
    + '</span>';
}
/* v40.67 — 평형 원클릭 반영 줄 (24평 · 34평 · 38평 · 42평). 지금 평형은 칠해 두고,
   누르면 그 평형 수량·단가로 바로 채운다(qaApplyPreset). 물량 자동 산출을 정지해도 이 줄은 그대로 보인다.
   v40.68(#41240) — 같은 줄에 방·욕실 개수 스텝퍼(`- N +`)를 붙였다. `기준 수정 ›`을 열지 않아도
   바로 방·욕실을 늘리고 줄일 수 있고, 누르는 즉시 품목 수량·합계·저장까지 따라간다(qaSetCount). */
function qaPresetRowHTML(){
  var e = EST.draft || {};
  var cur = Math.round(parseFloat(String(e.pyeong || '').replace(/[^0-9.]/g, '')) || 0);
  var list = [24, 34, 38, 42];
  var b = qaBase(e);
  var cnt = ['rooms', 'baths'].map(function(k){
    var lim = QA_CNT[k], v = Math.round(estNum(b[k])), name = k === 'rooms' ? '방' : '욕실', unit = k === 'rooms' ? '개' : '곳';
    function st(d, sign){
      var off = d < 0 ? v <= lim[0] : v >= lim[1];
      return '<button type="button" data-act="est-cnt" data-k="' + k + '" data-d="' + d + '"'
        + ' aria-label="' + name + ' ' + (d < 0 ? '줄이기' : '늘리기') + '"' + (off ? ' disabled' : '') + '>' + sign + '</button>';
    }
    return '<span class="qa-cnt"><i>' + name + '</i>' + st(-1, '−')
      + '<b data-qa-cnt="' + k + '">' + v + '</b>' + st(1, '+')
      + '<u>' + unit + '</u></span>';
  }).join('');
  return '<div class="qa-pys"><b>평형 반영</b><div class="qa-pyrow" role="group" aria-label="평형 자동 반영">'
    + list.map(function(p){
        var on = cur === p;
        return '<button type="button" class="qa-py' + (on ? ' on' : '') + '" data-act="est-py" data-py="' + p + '"'
          + ' aria-pressed="' + (on ? 'true' : 'false') + '">' + p + '평</button>';
      }).join('')
    + '</div><div class="qa-cnts" role="group" aria-label="방·욕실 개수">' + cnt + '</div></div>';
}
function qaBarHTML(){
  var e = EST.draft;
  if (!e) return '';
  var on = qaOn(e);
  var b = qaBase(e);
  var pys = qaPresetRowHTML();
  if (!on){
    return '<div class="qa-bar paused">' + pys + '<div class="qa-top"><b>물량 자동 산출</b>' + qaToggleHTML() + '</div>'
      + '<p class="qa-note">자동 산출을 정지했어요. 품목 수량은 직접 입력한 값만 씁니다(발주 참고값도 표시하지 않아요). 평형 버튼과 방·욕실 개수는 그대로 쓸 수 있어요.</p></div>';
  }
  if (!b.py){
    return '<div class="qa-bar off">' + pys + '<div class="qa-top"><b>물량 자동 산출</b>' + qaToggleHTML() + '</div>'
      + '<p class="qa-note">위에서 평형(24 · 34 · 38 · 42평)을 누르면 34평 기본 73개 품목이 그 평수 수량으로 담겨요. 기본정보에 평형을 직접 넣어도 됩니다.</p></div>';
  }
  var auto = (e.items || []).filter(function(l){ return l.qa; }).length;
  var q = e.qa || {};
  var form = EST.qaOpen ? '<div class="qa-form">'
    + '<label><i>전용면적(㎡)</i><input type="number" inputmode="decimal" step="1" data-qa-f="area" value="' + esc(q.area || '') + '" placeholder="' + Math.round(b.py * 2.48) + '"></label>'
    + '<label><i>방</i><input type="number" inputmode="numeric" step="1" min="0" data-qa-f="rooms" value="' + esc(q.rooms === undefined ? '' : q.rooms) + '" placeholder="' + b.rooms + '"></label>'
    + '<label><i>욕실</i><input type="number" inputmode="numeric" step="1" min="0" data-qa-f="baths" value="' + esc(q.baths === undefined ? '' : q.baths) + '" placeholder="' + b.baths + '"></label>'
    + '<label><i>천장고(m)</i><input type="number" inputmode="decimal" step="0.1" data-qa-f="ceil" value="' + esc(q.ceil || '') + '" placeholder="2.3"></label>'
    + '</div>' : '';
  return '<div class="qa-bar">'
    + pys
    + '<div class="qa-top"><b>물량 자동 산출</b>' + qaToggleHTML()
    +   '<button type="button" class="qa-fill" data-act="est-qa-fill">수량 다시 채우기</button></div>'
    + '<div class="qa-chips"><span>' + b.py + '평 · 전용 약 ' + Math.round(b.area) + '㎡ · 방 ' + b.rooms + ' · 욕실 ' + b.baths + '</span>'
    + '<button type="button" class="qa-edit' + (EST.qaOpen ? ' on' : '') + '" data-act="est-qa-edit">' + (EST.qaOpen ? '닫기' : '기준 수정 ›') + '</button></div>'
    + form
    + '<p class="qa-note">평형 버튼 = 34평 기본 73개 품목을 그 평수로 담기 · 방·욕실 개수를 바꾸면 문·욕실 품목 수량이 바로 바뀝니다 · 갈색 수량 = 자동 참고값' + (auto ? ' (' + auto + '줄)' : '') + ' · 직접 고치면 그 값이 우선 · 발주 수량은 할증 포함 추정치예요</p>'
    + '</div>';
}
function qaMarkManual(line){
  if (!line || !line.qa) return;
  line.qa = 0;
  var tag = document.querySelector('[data-qa-tag="' + line.id + '"]');
  if (tag && tag.parentNode) tag.parentNode.removeChild(tag);
  var st = document.querySelector('[data-est-line="' + line.id + '"] .est-step');
  if (st) st.classList.remove('qa');
}

/* v40.66(#40883) — SMPS 줄 하나의 `자동 · 라인·마그네틱 Nm ÷ 2` 태그·갈색 수량 표시를 그 자리에서 맞춘다. */
function estSyncQaTag(line){
  if (!line) return;
  var row = document.querySelector('[data-est-line="' + line.id + '"]');
  if (!row) return;
  var n = row.querySelector('.est-n');
  if (!n) return;
  var old = n.querySelector('.qa-tag');
  var r = qaRule(line);
  var step = row.querySelector('.est-step');
  if (line.qa && r && r.why){
    if (!old){
      old = document.createElement('span');
      old.className = 'qa-tag';
      old.setAttribute('data-qa-tag', line.id);
      n.appendChild(old);
    }
    old.textContent = '자동 · ' + r.why;
    if (step) step.classList.add('qa');
  } else {
    if (old && old.parentNode) old.parentNode.removeChild(old);
    if (step) step.classList.remove('qa');
  }
}
/* 품목 탭 본문만 다시 그리고, 입력 중이던 칸의 포커스·커서는 되돌린다. */
function estRebuildItemsBody(){
  var body = document.getElementById('estBody');
  if (!body || EST.tab !== 'items') return false;
  var act = document.activeElement;
  var keep = null;
  if (act && act.getAttribute && body.contains(act)){
    keep = {
      item: act.getAttribute('data-est-item') || '',
      f: act.getAttribute('data-est-f') || '',
      q: act.hasAttribute('data-est-q'),
      sel: null
    };
    try { keep.sel = act.selectionStart; } catch(e){}
  }
  body.innerHTML = estItemsHTML();
  estMarkInputs(body);
  if (keep){
    var sel = keep.item ? '[data-est-item="' + keep.item + '"][data-est-f="' + keep.f + '"]' : (keep.q ? '[data-est-q]' : '');
    var el = sel ? body.querySelector(sel) : null;
    if (el){
      try { el.focus(); if (keep.sel != null && el.setSelectionRange) el.setSelectionRange(keep.sel, keep.sel); } catch(e){}
    }
  }
  return true;
}
/* SMPS 줄을 화면에서도 그 자리에서 맞춘다 — 입력 중에는 전체를 다시 그리지 않고 줄만 바꿔 끼운다. */
function estSmpsPlace(info){
  if (!info || EST.tab !== 'items') return;
  var row = document.querySelector('[data-est-line="e107"]');
  if (info.added){
    if (row) return;                              /* 이미 있으면 estRefreshNumbers 가 값만 맞춘다 */
    var line = ((EST.draft || {}).items || []).filter(function(l){ return l.id === 'e107'; })[0];
    if (!line) return;
    var off = document.querySelector('[data-est-item-row="e107"]');
    if (off) off.outerHTML = estLineRowHTML(line);  /* 체크 전 줄을 담은 줄로 바꿔 끼운다 */
    else if (!String(EST.q || '').trim()) estRebuildItemsBody();  /* 접힌 공종으로 줄이 없으면 그 자리에서 다시 그린다 */
    return;
  }
  if (info.removed && !row){
    /* 지우고 나면 체크 전(흐린) 줄로 돌아간다 */
    var off2 = document.querySelector('[data-est-item-row="e107"]');
    if (off2){
      var it = estDbItem('e107');
      if (it) off2.outerHTML = estPickRowHTML(it, null);
    }
    return;
  }
}
/* SMPS 를 지금 라인·마그네틱 길이에 맞추고(모델), 줄 태그·줄 위치까지 화면에 반영한다.
   소계·합계는 부르는 쪽의 estRefreshNumbers() 가 이어서 맞춘다(값을 먼저 맞춰 두어야 한다). */
function estSmpsFollow(force){
  var info = qaSyncSmps(EST.draft, force);
  if (!info || !info.changed) return info;
  var items = (EST.draft || {}).items || [];
  if (info.added){
    var added = items.filter(function(l){ return l.id === 'e107'; })[0];
    if (added && added.trade) EST.open[added.trade] = true;   /* 새로 담기면 그 공종을 펼쳐 보여 준다 */
  }
  estSmpsPlace(info);
  var line = items.filter(function(l){ return l.id === 'e107'; })[0];
  if (line) estSyncQaTag(line);
  return info;
}

/* v40.56 — 900px 이하에서는 견적서 품목을 화면 전체 스크롤로 본다(estimate.css 와 같은 기준). */
function estPageScroll(){
  try { return !!(window.matchMedia && window.matchMedia('(max-width: 900px)').matches); } catch (e) { return false; }
}
