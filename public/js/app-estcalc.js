/* 오하우 — v41.4 견적서 창호·타일 계산기
   대표님 지시 `"앱 견적서 창호·타일을 견적내기 쉽게 바꾸자"` (시안 승인: 둘 다 진행 · 타일 인건비 품 기본/㎡ 전환 · 창호 최소면적 없음)
   · 창호: 창마다 위치·종류·가로×세로(mm)·개수만 넣으면 ㎡·금액 자동 → [견적에 반영] 으로 창호 품목 수량을 채운다.
           KCC / LX하우시스 전환, 철거·사춤·양중·방충망(짝 = 창 수) 함께.
   · 타일: 공간(욕실은 가로×세로×높이, 벽·바닥은 ㎡)과 타일 규격·등급만 고르면 시공 면적·박스 수(할증 포함)·
           부자재·인건비(품 또는 ㎡ 단가)를 계산 → [견적에 반영].
   · 반영한 줄은 `line.calc`(win|tile) 로 표시하고, 자동 물량(qa)·「수량 다시 채우기」가 덮어쓰지 않는다.
   · 기존 품목 목록은 그대로 아래에 남는다(기능을 빼지 않는다).
   데이터: 견적서 `calc` = { win:{ brand, rows[], demo, mortar, lift, screen }, tile:{ labor, spaces[] }, f:{ 공종코드:{ 칸:값 } } }
   v41.4 — 계산기 8개 추가(철거·전기·목공·욕실·필름·도장·도배·마루) + 모든 계산기 공통 개선:
     머리에 상태(입력 전·미반영·변경 N줄·반영됨), 바뀌는 줄 미리보기(새로·수량·빼기), 반영 버튼에 줄 수·금액 차이,
     [되돌리기], 품목 표 위 「수량 계산기」 바로가기 줄. */
'use strict';

var EC_WIN_TYPES = {
  bdbl: { label: '발코니 이중창', KCC: 'e142', LX: 'e147' },
  bsgl: { label: '발코니 단창', KCC: 'e141', LX: 'e146' },
  idbl: { label: '실내 이중창', KCC: 'e144', LX: 'e149' },
  isgl: { label: '실내 단창', KCC: 'e143', LX: 'e148' }
};
var EC_WIN_EXTRAS = [
  { k: 'demo', id: 'e152', label: '기존 창 철거·폐기' },
  { k: 'mortar', id: 'e151', label: '사춤·미장' },
  { k: 'lift', id: 'e153', label: '양중비' },
  { k: 'screen', id: 'e140', label: '방충망' }
];
var EC_WIN_PLACES = ['거실 발코니', '안방 발코니', '작은방', '주방 다용도실', '거실 ↔ 발코니', '안방 ↔ 발코니', '드레스룸', '욕실'];

/* 타일 규격·등급 → 단가DB 품목 */
var EC_TILES = {
  '300×300|국산': 'e232', '300×600|국산': 'e239', '300×600|수입': 'e240',
  '600×600|국산': 'e233', '600×600|수입': 'e234', '600×1200|국산': 'e235', '600×1200|수입': 'e236',
  '900×900|국산': 'e241', '900×900|수입': 'e242', '1200×1200|중국산': 'e237', '1200×1200|수입': 'e238'
};
/* 계산기가 맡는 타일 줄 — 반영할 때 겹치는 기본 가이드 줄(욕실 타일 박스 · 자재 포함 ㎡ 줄)은 계산기 값으로 바뀐다. */
var EC_TILE_OVERLAP = ['e530', 'e531', 'e532', 'e533', 'e534', 'e535', 'e217', 'e220'];
var EC_TILE_SQM = { bathWall: 'e219', bathFloor: 'e227', wall: 'e216', floor: 'e231' };
var EC_TILE_PUM = { tech: 'e244', semi: 'e245' };
var EC_TILE_SUPPLY = 'e243';
var EC_PUM_PER_DAY = 8;      /* 기술자 1품당 시공 ㎡ — 34평 기본(43㎡ → 6품)과 맞춘 값 */

var EC = { open: {}, undo: {} };   /* open: 계산기 펼침(창호·타일은 처음부터 펼침) · undo: 공종별 마지막 반영 전 줄 */

function ecR(v, d){ var p = Math.pow(10, d == null ? 2 : d); return Math.round((Number(v) || 0) * p) / p; }
function ecNum(v){ var n = parseFloat(String(v == null ? '' : v).replace(/,/g, '')); return isFinite(n) ? n : 0; }
function ecPrice(id){ var it = estDbItem(id); return it ? estNum(it.sale) : 0; }
function ecWaste(){ return typeof qaWaste === 'function' ? qaWaste('타일', 0.08) : 0.08; }
function ecBox(size){ var b = (typeof QA_TILE_BOX !== 'undefined' && QA_TILE_BOX[size]) || null; return b ? b[0] : 1.44; }

/* ---------------------------------------------------------------- 상태 */
function ecState(){
  var e = EST.draft;
  if (!e) return null;
  e.calc = e.calc && typeof e.calc === 'object' ? e.calc : {};
  if (!e.calc.win) e.calc.win = { brand: 'KCC', rows: [], demo: 1, mortar: 1, lift: 1, screen: 1 };
  if (!e.calc.tile) e.calc.tile = { labor: 'pum', spaces: [] };
  if (!e.calc.f || typeof e.calc.f !== 'object') e.calc.f = {};   /* v41.4 — 일반 계산기 입력값 { demo:{…}, elec:{…} … } */
  return e.calc;
}

/* 평형 기본값 — 34평(방3·욕실2) 기준 크기를 평형에 맞춰 살짝 늘리고 줄인다. */
function ecPresetWin(){
  var b = qaBase(EST.draft);
  var f = b.py ? Math.max(0.8, Math.min(1.25, Math.sqrt(b.py / 34))) : 1;
  var W = function(mm){ return Math.round(mm * f / 100) * 100; };
  var rows = [
    { place: '거실 발코니', type: 'bdbl', w: W(3600), h: 2300, n: 1 },
    { place: '안방 발코니', type: 'bdbl', w: W(2400), h: 2300, n: 1 }
  ];
  var small = [[1800, 1500], [1500, 1500], [1500, 1500], [1500, 1500]];
  var rooms = Math.max(0, (b.rooms || 3) - 1);
  for (var i = 0; i < rooms && i < small.length; i++) rows.push({ place: '작은방 ' + (i + 1), type: 'bdbl', w: W(small[i][0]), h: small[i][1], n: 1 });
  rows.push({ place: '주방 다용도실', type: 'bsgl', w: W(1200), h: 1100, n: 1 });
  rows.push({ place: '거실 ↔ 발코니', type: 'idbl', w: W(3000), h: 2300, n: 1 });
  return rows;
}
function ecPresetTile(){
  var b = qaBase(EST.draft);
  var baths = b.baths || 2;
  var sp = [];
  var dims = [[1.6, 2.2, '거실욕실', '600×1200|국산', '600×600|국산'], [1.4, 2.0, '안방욕실', '300×600|국산', '300×300|국산']];
  for (var i = 0; i < baths; i++){
    var d = dims[Math.min(i, 1)];
    sp.push({ name: i < 2 ? d[2] : '욕실 ' + (i + 1), kind: 'bath', w: d[0], d: d[1], h: 2.3, door: 1, tub: 0, wallT: d[3], floorT: d[4] });
  }
  sp.push({ name: '주방 벽', kind: 'wall', area: b.kitchenWall || 4, wallT: '300×600|국산' });
  sp.push({ name: '현관 바닥', kind: 'floor', area: b.entryFloor || 2.5, floorT: '600×600|국산' });
  return sp;
}

/* ---------------------------------------------------------------- 계산 */
function ecWinCalc(c){
  var win = c.win;
  var brand = win.brand === 'LX' ? 'LX' : 'KCC';
  var rows = (win.rows || []).map(function(r){
    var t = EC_WIN_TYPES[r.type] || EC_WIN_TYPES.bdbl;
    var n = Math.max(0, Math.round(ecNum(r.n) || 0));
    var area = ecR(ecNum(r.w) / 1000 * ecNum(r.h) / 1000 * n);
    var id = t[brand];
    return { id: id, area: area, n: n, amount: Math.round(area * ecPrice(id)), label: t.label };
  });
  var byId = {};
  rows.forEach(function(r){ if (r.area > 0) byId[r.id] = ecR((byId[r.id] || 0) + r.area); });
  var count = rows.reduce(function(a, r){ return a + (r.area > 0 ? r.n : 0); }, 0);
  var area = ecR(rows.reduce(function(a, r){ return a + r.area; }, 0));
  var body = rows.reduce(function(a, r){ return a + r.amount; }, 0);
  var extras = EC_WIN_EXTRAS.map(function(x){
    var on = !!win[x.k] && count > 0;
    var q = x.k === 'screen' ? count : 1;
    return { k: x.k, id: x.id, label: x.label, on: on, qty: on ? q : 0, amount: on ? q * ecPrice(x.id) : 0 };
  });
  var extra = extras.reduce(function(a, x){ return a + x.amount; }, 0);
  return { brand: brand, rows: rows, byId: byId, count: count, area: area, body: body, extras: extras, extra: extra, total: body + extra };
}

function ecSpaceArea(s){
  if (s.kind === 'bath'){
    var w = ecNum(s.w), d = ecNum(s.d), h = ecNum(s.h) || 2.3;
    var tub = s.tub ? 1 : 0;
    var wall = Math.max(0, 2 * (w + d) * h - (ecNum(s.door) || 0) * 0.7 * 2.1 - tub * 1.21);
    var floor = Math.max(0, w * d - tub * 1.05);
    return { wall: ecR(wall, 1), floor: ecR(floor, 1) };
  }
  if (s.kind === 'wall') return { wall: ecR(ecNum(s.area), 1), floor: 0 };
  return { wall: 0, floor: ecR(ecNum(s.area), 1) };
}

function ecTileCalc(c){
  var tile = c.tile;
  var waste = ecWaste();
  var boxes = {};      /* 품목 id → 박스 */
  var sqm = { bathWall: 0, bathFloor: 0, wall: 0, floor: 0 };
  var total = 0;
  var spaces = (tile.spaces || []).map(function(s){
    var a = ecSpaceArea(s);
    var parts = [];
    [['wall', s.wallT], ['floor', s.floorT]].forEach(function(p){
      var area = a[p[0]];
      if (!area || !p[1]) return;
      var id = EC_TILES[p[1]];
      var size = String(p[1]).split('|')[0];
      var bx = Math.ceil(area * (1 + waste) / ecBox(size) - 1e-9);
      if (id) boxes[id] = (boxes[id] || 0) + bx;
      parts.push({ side: p[0], key: p[1], id: id, area: area, boxes: bx, amount: bx * ecPrice(id) });
      total += area;
      if (s.kind === 'bath') sqm[p[0] === 'wall' ? 'bathWall' : 'bathFloor'] += area;
      else sqm[p[0]] += area;
    });
    return { area: a, parts: parts };
  });
  total = ecR(total, 1);
  var withWaste = ecR(total * (1 + waste), 1);
  var mat = Object.keys(boxes).reduce(function(a, id){ return a + boxes[id] * ecPrice(id); }, 0);
  var nBox = Object.keys(boxes).reduce(function(a, id){ return a + boxes[id]; }, 0);
  var supplyQ = total ? Math.ceil(withWaste - 1e-9) : 0;
  var supply = supplyQ * ecPrice(EC_TILE_SUPPLY);
  var labor = [];
  if (total){
    if (tile.labor === 'sqm'){
      Object.keys(EC_TILE_SQM).forEach(function(k){
        var q = ecR(sqm[k], 1);
        if (q > 0) labor.push({ id: EC_TILE_SQM[k], qty: q, amount: Math.round(q * ecPrice(EC_TILE_SQM[k])) });
      });
    } else {
      var tech = Math.ceil(total / EC_PUM_PER_DAY - 1e-9);
      var semi = Math.ceil(tech / 3 - 1e-9);
      labor.push({ id: EC_TILE_PUM.tech, qty: tech, amount: tech * ecPrice(EC_TILE_PUM.tech) });
      labor.push({ id: EC_TILE_PUM.semi, qty: semi, amount: semi * ecPrice(EC_TILE_PUM.semi) });
    }
  }
  var laborSum = labor.reduce(function(a, l){ return a + l.amount; }, 0);
  return {
    spaces: spaces, boxes: boxes, nBox: nBox, total: total, withWaste: withWaste, waste: waste,
    mat: mat, supplyQ: supplyQ, supply: supply, labor: labor, laborSum: laborSum,
    glue: Math.ceil(withWaste * 4 / 20 - 1e-9), grout: Math.ceil(withWaste * 0.5 - 1e-9),
    sum: mat + supply + laborSum
  };
}

/* ================================================================ v41.4 수량 계산기 (공종별)
   대표님 지시: "수량산출계산기가 필요한 것들 찾아서 적용할것. 수량산출기 기시성·사용성·편의성 개선할것."
   견적서 76(→73)개 품목 중 수량을 손으로 세던 공종을 골랐다:
     철거(평·욕실·문·붙박이 자·몰딩 m·폐기물 대수) · 전기(조명 개수·간접 m) · 목공(몰딩·걸레받이 본·문 세트)
     욕실(욕실 수 × 도기·수전·액세서리 등급) · 필름(문짝·문틀·현관문·샷시 ㎡) · 도장(탄성코트 곳수·벽 도장)
     도배(평·롤·품) · 마루(전용평 + 할증)
   34평(방3·욕실2) 기본값은 대표님 34평 견적서 수량과 같게 맞췄다(테스트가 지킨다).
   계산기마다 [평형 기본값] · 바뀌는 줄 미리보기 · [견적에 반영] · [되돌리기] · 머리 상태(미반영·변경 N줄·반영됨)가 같다. */
var EC_CODE = { '창호': 'win', '타일': 'tile', '철거': 'demo', '전기': 'elec', '목공': 'wood', '욕실': 'bath', '필름': 'film', '도장': 'paint', '도배': 'paper', '마루': 'floor' };
var EC_ORDER = ['철거', '전기', '창호', '목공', '타일', '욕실', '필름', '도장', '도배', '마루'];
function ecPyS(b){ return (b.py || QA_GUIDE_PY) / QA_GUIDE_PY; }
/* alt: 같은 자리에서 하나만 고르는 품목 묶음 — 고르지 않은 쪽은 반영할 때 뺀다. */
function ecAlt(sel, ids, qty, why){
  return ids.map(function(id){ return { id: id, qty: id === sel ? qty : 0, why: why, own: true }; });
}
var EC_DEFS = {
  '철거': {
    title: '철거 계산기', sub: '평형 · 욕실 · 문 개수로 철거 물량과 폐기물 차량을 한 번에',
    fields: [
      { k: 'scope', label: '철거 범위', t: 'seg', opts: [['all', '전체 철거'], ['part', '부분 철거']], def: function(){ return 'all'; } },
      { k: 'py', label: '바닥 철거 면적', t: 'num', unit: '평', step: 1, def: function(b){ return b.py || QA_GUIDE_PY; } },
      { k: 'floor', label: '기존 바닥', t: 'seg', opts: [['maru', '마루'], ['jang', '장판'], ['none', '철거 안 함']], def: function(){ return 'maru'; } },
      { k: 'baths', label: '욕실 철거', t: 'cnt', unit: '곳', def: function(b){ return b.baths; } },
      { k: 'doors', label: '방문·문틀', t: 'cnt', unit: '세트', def: function(b){ return b.doors; } },
      { k: 'closet', label: '붙박이·신발장', t: 'num', unit: '자', step: 1, def: function(b){ return Math.round(13 * ecPyS(b)); } },
      { k: 'mold', label: '몰딩·걸레받이', t: 'num', unit: 'm', step: 1, def: function(b){ return Math.round(68 * ecPyS(b)); } },
      { k: 'kitchen', label: '주방가구', t: 'seg', opts: [['1', '철거'], ['0', '안 함']], def: function(){ return '1'; } }
    ],
    out: function(v){
      var all = v.scope !== 'part';
      var trucks = Math.max(1, Math.round(ecNum(v.py) / 17 * (all ? 1 : 0.5)));
      var fl = v.floor === 'jang' ? 'e023' : (v.floor === 'none' ? '' : 'e022');
      return ecAlt(fl, ['e022', 'e023'], ecNum(v.py), '바닥 ' + ecNum(v.py) + '평')
        .concat([
          { id: 'e540', qty: ecNum(v.baths), why: '욕실 ' + ecNum(v.baths) + '곳', own: true },
          { id: 'e026', qty: ecNum(v.doors), why: '방문 ' + ecNum(v.doors) + '세트', own: true },
          { id: 'e047', qty: ecNum(v.closet), why: '붙박이·신발장 ' + ecNum(v.closet) + '자' },
          { id: 'e027', qty: ecNum(v.mold), why: '몰딩·걸레받이 ' + ecNum(v.mold) + 'm' },
          { id: 'e020', qty: v.kitchen === '0' ? 0 : 1, why: '주방가구 1식', own: true },
          { id: 'e541', qty: all ? 1 : 0, why: '전체 철거 1식', own: true },
          { id: 'e019', qty: trucks, why: ecNum(v.py) + '평 ÷ 17평/대' + (all ? '' : ' × 부분 ½') + ' → 1톤 ' + trucks + '대' }
        ]);
    }
  },
  '전기': {
    title: '조명·콘센트 계산기', sub: '공간별 조명 개수만 세면 타공 수량 · 간접 길이 · SMPS 까지',
    fields: [
      { k: 'living', label: '거실 다운라이트', t: 'cnt', unit: '개', def: function(b){ return Math.round(10 * Math.sqrt(ecPyS(b))); } },
      { k: 'kitchen', label: '주방 다운라이트', t: 'cnt', unit: '개', def: function(){ return 6; } },
      { k: 'rooms', label: '방 개수', t: 'cnt', unit: '개', def: function(b){ return b.rooms; } },
      { k: 'perRoom', label: '방 1개당', t: 'cnt', unit: '개', def: function(){ return 4; } },
      { k: 'etc', label: '복도·현관', t: 'cnt', unit: '개', def: function(){ return 5; } },
      { k: 't5', label: 'T5 간접조명', t: 'num', unit: 'm', step: 1, def: function(b){ return Math.round(18 * ecPyS(b)); } },
      { k: 'line', label: '라인조명(매립)', t: 'num', unit: 'm', step: 0.5, def: function(){ return 0; } },
      { k: 'mag', label: '마그네틱', t: 'num', unit: 'm', step: 0.5, def: function(){ return 0; } },
      { k: 'outlet', label: '콘센트 신설', t: 'cnt', unit: '개', def: function(){ return 0; } },
      { k: 'ded', label: '전용회로 콘센트', t: 'cnt', unit: '개', def: function(){ return 0; } }
    ],
    out: function(v){
      var dl = ecNum(v.living) + ecNum(v.kitchen) + ecNum(v.rooms) * ecNum(v.perRoom) + ecNum(v.etc);
      return [
        { id: 'e118', qty: dl, why: '거실 ' + ecNum(v.living) + ' · 주방 ' + ecNum(v.kitchen) + ' · 방 ' + ecNum(v.rooms) + '×' + ecNum(v.perRoom) + ' · 복도 ' + ecNum(v.etc) },
        { id: 'e507', qty: ecNum(v.t5), why: '간접조명 ' + ecNum(v.t5) + 'm' },
        { id: 'e120', qty: ecNum(v.line), why: '라인조명 ' + ecNum(v.line) + 'm' },
        { id: 'e121', qty: ecNum(v.mag), why: '마그네틱 ' + ecNum(v.mag) + 'm' },
        { id: 'e110', qty: ecNum(v.outlet), why: '콘센트 ' + ecNum(v.outlet) + '개' },
        { id: 'e111', qty: ecNum(v.ded), why: '전용회로 ' + ecNum(v.ded) + '개' }
      ];
    }
  },
  '목공': {
    title: '몰딩·문 계산기', sub: '몰딩·걸레받이 길이(m)를 2.4m 본 수로, 문 개수와 종류로 문 세트를',
    fields: [
      { k: 'mold', label: '천장 몰딩 길이', t: 'num', unit: 'm', step: 1, def: function(b){ return ecR(64.8 * ecPyS(b), 1); } },
      { k: 'moldT', label: '몰딩 종류', t: 'seg', opts: [['e188', '일반 몰딩 (본)'], ['e166', '마이너스·무몰딩 (m)']], def: function(){ return 'e188'; } },
      { k: 'base', label: '걸레받이 길이', t: 'num', unit: 'm', step: 1, def: function(b){ return ecR(64.8 * ecPyS(b), 1); } },
      { k: 'doors', label: '방문 개수', t: 'cnt', unit: '세트', def: function(b){ return b.doors; } },
      { k: 'doorT', label: '문 종류', t: 'sel', opts: [['e184', '문틀+문짝 일반 기성'], ['e185', '9mm 슬림'], ['e186', '인뎁스'], ['e187', '히든도어'], ['e171', '문틀·문짝 리폼'], ['e170', '문짝만 교체'], ['', '문 공사 없음']], def: function(){ return 'e184'; } },
      { k: 'handle', label: '방문 손잡이', t: 'seg', opts: [['1', '문 수만큼'], ['0', '없음']], def: function(){ return '1'; } }
    ],
    out: function(v){
      var mold = ecNum(v.mold), base = ecNum(v.base), d = ecNum(v.doors);
      var mb = Math.ceil(mold / 2.4 - 1e-9), bb = Math.ceil(base / 2.4 - 1e-9);
      var mq = v.moldT === 'e166' ? mold : mb;
      return ecAlt(v.moldT === 'e166' ? 'e166' : 'e188', ['e188', 'e166'], mq, v.moldT === 'e166' ? '몰딩 ' + mold + 'm' : '몰딩 ' + mold + 'm ÷ 2.4m = ' + mb + '본')
        .concat([{ id: 'e189', qty: bb, why: '걸레받이 ' + base + 'm ÷ 2.4m = ' + bb + '본', own: true }])
        .concat(ecAlt(v.doorT || '', ['e184', 'e185', 'e186', 'e187', 'e171', 'e170'], d, '방문 ' + d + '세트'))
        .concat([{ id: 'e516', qty: v.handle === '0' || !v.doorT ? 0 : d, why: '손잡이 ' + d + '개', own: true }]);
    }
  },
  '욕실': {
    title: '욕실 세트 계산기', sub: '욕실 수와 등급만 고르면 도기 · 수전 · 액세서리 · 천장재가 한 번에',
    fields: [
      { k: 'baths', label: '욕실 수', t: 'cnt', unit: '곳', def: function(b){ return b.baths; } },
      { k: 'grade', label: '도기·수전 등급', t: 'seg', opts: [['basic', '보급형'], ['brand', '브랜드']], def: function(){ return 'basic'; } },
      { k: 'wc', label: '양변기', t: 'seg', opts: [['std', '일반'], ['bidet', '비데 일체형']], def: function(){ return 'std'; } },
      { k: 'ceil', label: '천장재', t: 'sel', opts: [['e292', 'SMC'], ['e293', '이노솔·미러솔·바리솔'], ['e294', '도장 마감'], ['', '안 함']], def: function(){ return 'e292'; } },
      { k: 'cab', label: '욕실장', t: 'sel', opts: [['e276', '상부장 1200 기성'], ['e277', '플랩 주문제작'], ['e280', '분리형 600'], ['e278', '조명 거울 800'], ['e279', '조명 거울 1200'], ['', '안 함']], def: function(){ return 'e276'; } },
      { k: 'fan', label: '환풍기', t: 'sel', opts: [['e283', '휴젠뜨'], ['e284', '팔레뜨'], ['', '안 함']], def: function(){ return 'e283'; } },
      { k: 'part', label: '샤워 파티션', t: 'cnt', unit: '세트', def: function(){ return 1; } }
    ],
    out: function(v){
      var n = ecNum(v.baths), br = v.grade === 'brand';
      var w = '욕실 ' + n + '곳';
      return [{ id: 'e253', qty: n, why: w, own: true }]
        .concat(ecAlt(br ? 'e269' : 'e268', ['e268', 'e269'], n, w))
        .concat(ecAlt(v.wc === 'bidet' ? 'e518' : (br ? 'e271' : 'e270'), ['e270', 'e271', 'e518'], n, w))
        .concat(ecAlt(br ? 'e273' : 'e272', ['e272', 'e273'], n, w))
        .concat(ecAlt(br ? 'e275' : 'e274', ['e274', 'e275'], n, w))
        .concat(ecAlt(br ? 'e282' : 'e281', ['e281', 'e282'], n, w))
        .concat(ecAlt(v.ceil || '', ['e292', 'e293', 'e294'], n, w))
        .concat(ecAlt(v.cab || '', ['e276', 'e277', 'e280', 'e278', 'e279'], n, w))
        .concat(ecAlt(v.fan || '', ['e283', 'e284'], n, w))
        .concat([{ id: 'e267', qty: n, why: w, own: true }, { id: 'e290', qty: ecNum(v.part), why: '파티션 ' + ecNum(v.part) + '세트', own: true }]);
    }
  },
  '필름': {
    title: '필름 계산기', sub: '문짝 · 문틀 · 현관문 · 샷시 면적으로 필름 수량을',
    fields: [
      { k: 'door', label: '방문 문짝 (양면)', t: 'cnt', unit: '짝', def: function(){ return 0; } },
      { k: 'frame', label: '문틀·문선', t: 'cnt', unit: '세트', def: function(){ return 0; } },
      { k: 'entry', label: '현관문 (방화문)', t: 'cnt', unit: '개소', def: function(){ return 1; } },
      { k: 'win', label: '샷시 면적', t: 'num', unit: '㎡', step: 0.5, def: function(){ return 0; } },
      { k: 'furn', label: '가구 도어', t: 'cnt', unit: '짝', def: function(){ return 0; } },
      { k: 'mold', label: '몰딩·걸레받이 필름', t: 'seg', opts: [['0', '안 함'], ['1', '공급평 전체']], def: function(){ return '0'; } }
    ],
    out: function(v, b){
      var py = b.py || QA_GUIDE_PY, m = v.mold === '1';
      /* v41.10 — 필름 총 발주량(m): 문짝 4.4m · 문틀 2.5m · 샷시 ㎡÷1.22 · 몰딩 둘레, 재단 손실 15% 포함 */
      var totalM = ecNum(v.door) * 4.4 * 1.15 + ecNum(v.frame) * 2.5 * 1.15 + ecNum(v.win) * 1.15 / 1.22 + (m ? (b.perim || 0) * 1.15 : 0);
      var tot = totalM > 0 ? ' · 필름 총 약 ' + qaUp(totalM) + 'm' : '';
      var rows = [
        { id: 'e328', qty: ecNum(v.door), why: '문짝 ' + ecNum(v.door) + '짝' },
        { id: 'e318', qty: ecNum(v.frame), why: '문틀 ' + ecNum(v.frame) + '세트' },
        { id: 'e330', qty: ecNum(v.entry), why: '현관문 ' + ecNum(v.entry) + '개소' },
        { id: 'e326', qty: ecNum(v.win), why: '샷시 ' + ecNum(v.win) + '㎡ (재단 손실 15%는 단가에 포함)' },
        { id: 'e336', qty: ecNum(v.furn), why: '가구 도어 ' + ecNum(v.furn) + '짝' },
        { id: 'e334', qty: m ? py : 0, why: '공급 ' + py + '평', own: true },
        { id: 'e335', qty: m ? py : 0, why: '공급 ' + py + '평', own: true }
      ];
      /* 총량은 대표 줄 하나에만 붙인다(문짝 → 문틀 → 샷시 → 몰딩 순) */
      var host = ecNum(v.door) > 0 ? 'e328' : (ecNum(v.frame) > 0 ? 'e318' : (ecNum(v.win) > 0 ? 'e326' : (m ? 'e334' : '')));
      rows.forEach(function(r){ if (r.id === host) r.why += tot; });
      return rows;
    }
  },
  '도장': {
    title: '도장 계산기', sub: '발코니 곳 수로 탄성코트(첫 곳·추가 곳 단가)를, 벽·천장 도장은 평으로',
    fields: [
      { k: 'balc', label: '발코니 탄성코트', t: 'cnt', unit: '곳', def: function(){ return 3; } },
      { k: 'paint', label: '벽·천장 도장', t: 'sel', opts: [['', '안 함 (도배)'], ['e302', '수성'], ['e313', '벤자민무어·던에드워드'], ['e314', '발페인트']], def: function(){ return ''; } },
      { k: 'py', label: '도장 면적', t: 'num', unit: '평', step: 1, def: function(b){ return b.py || QA_GUIDE_PY; } }
    ],
    out: function(v, b){
      var n = ecNum(v.balc), py = ecNum(v.py);
      var lit = ((b.wall + b.ceilA) * py / (b.py || QA_GUIDE_PY)) * 0.25;
      return [
        { id: 'e311', qty: n > 0 ? 1 : 0, why: '탄성코트 첫 1곳', own: true },
        { id: 'e312', qty: Math.max(0, n - 1), why: '탄성코트 추가 ' + Math.max(0, n - 1) + '곳 (총 ' + n + '곳)', own: true }
      ].concat(ecAlt(v.paint || '', ['e302', 'e313', 'e314'], py, '도장 ' + py + '평 · 페인트 18L 약 ' + qaUp(lit / 18) + '통'));
    }
  },
  '도배': {
    title: '도배 계산기', sub: '벽지 종류와 공급평만 고르면 평 · 롤 수 · 도배 품까지',
    fields: [
      { k: 'type', label: '벽지', t: 'seg', opts: [['e369', '합지'], ['e368', '실크 (국산)'], ['e373', '실크 (디아망·포티스)']], def: function(){ return 'e368'; } },
      { k: 'py', label: '도배 면적 (공급평)', t: 'num', unit: '평', step: 1, def: function(b){ return b.py || QA_GUIDE_PY; } },
      { k: 'pum', label: '도배 기술자', t: 'seg', opts: [['1', '품 넣기 (5평/품)'], ['0', '단가에 포함']], def: function(){ return '1'; } }
    ],
    out: function(v, b){
      var py = ecNum(v.py);
      var rolls = qaUp((b.wall + b.ceilA) * (py / (b.py || QA_GUIDE_PY)) * 1.1 / 16.5);
      var pum = Math.ceil(py / 5 - 1e-9);
      return ecAlt(v.type || 'e368', ['e369', 'e368', 'e373'], py, '공급 ' + py + '평 · 벽지 약 ' + rolls + '롤 (16.5㎡)')
        .concat([{ id: 'e378', qty: v.pum === '0' ? 0 : pum, why: py + '평 ÷ 5평/품 = ' + pum + '품', own: true }]);
    }
  },
  '마루': {
    title: '바닥재 계산기', sub: '바닥재를 고르고 시공 면적(전용평)만 넣으면 할증 포함 평 수를',
    fields: [
      { k: 'mat', label: '바닥재', t: 'sel', opts: function(){ return ecFloorOpts(); }, def: function(){ return 'e351'; } },
      { k: 'area', label: '시공 면적 (전용)', t: 'num', unit: '평', step: 0.5, def: function(b){ return ecR(b.epy || 27, 1); } },
      { k: 'waste', label: '할증', t: 'num', unit: '%', step: 1, def: function(){ return Math.round(qaWaste('마루', 0.07) * 100); } },
      { k: 'cush', label: '단열·소음 완충재', t: 'seg', opts: [['0', '안 함'], ['1', '시공 면적만큼']], def: function(){ return '0'; } },
      { k: 'prot', label: '시공 후 보양', t: 'seg', opts: [['0', '안 함'], ['1', '시공 면적만큼']], def: function(){ return '0'; } }
    ],
    out: function(v){
      var a = ecNum(v.area), w = ecNum(v.waste) / 100;
      var q = qaUp(a * (1 + w), 0.5);
      var ids = ecFloorOpts().map(function(o){ return o[0]; });
      var a5 = qaUp(a, 0.5);
      /* v41.10 — 자재 발주 수량도 함께: 마루는 박스 수, 장판은 길이(m) */
      var mit = estDbItem(v.mat), fa = q * 3.3058;
      var matWhy = mit && /장판/.test(mit.name || '') ? '장판 약 ' + qaUp(fa / 1.8) + 'm (폭 1.8m)' : '약 ' + qaUp(fa / 3) + '박스 (1박스≈3㎡)';
      return ecAlt(v.mat, ids, q, '전용 ' + a + '평 + ' + Math.round(w * 100) + '% = ' + q + '평 · ' + matWhy)
        .concat([
          { id: 'e522', qty: v.cush === '1' ? a5 : 0, why: '전용 ' + a + '평', own: true },
          { id: 'e362', qty: v.prot === '1' ? a5 : 0, why: '전용 ' + a + '평', own: true }
        ]);
    }
  }
};
function ecFloorOpts(){
  return (EST.db && EST.db.items || []).filter(function(it){
    return it.trade === '마루' && !it.hide && it.unit === '평' && /마루|장판/.test(it.name) && !/보수|보양|완충|철거/.test(it.name);
  }).map(function(it){ return [it.id, it.name]; });
}

/* ================================================================ 공통: 계산 결과 → 견적 줄 */
function ecFState(key){
  var c = ecState();
  var code = EC_CODE[key], d = EC_DEFS[key];
  if (!c || !d) return null;
  c.f = c.f && typeof c.f === 'object' ? c.f : {};
  var v = c.f[code] && typeof c.f[code] === 'object' ? c.f[code] : (c.f[code] = {});
  var b = qaBase(EST.draft);
  d.fields.forEach(function(f){ if (v[f.k] === undefined || v[f.k] === null) v[f.k] = f.def(b); });
  return v;
}
function ecFReset(key){
  var c = ecState(), d = EC_DEFS[key];
  if (!c || !d) return;
  c.f = c.f || {};
  c.f[EC_CODE[key]] = {};
  ecFState(key);
}
/* 계산기 하나가 내는 줄 목록 — { id, qty, why, own } (own: 0 이면 그 줄을 뺀다) */
function ecOutputs(key){
  var c = ecState();
  if (!c) return [];
  var code = EC_CODE[key];
  if (key === '창호'){
    var r = ecWinCalc(c);
    if (!r.count) return [];
    var out = [];
    Object.keys(EC_WIN_TYPES).forEach(function(t){
      ['KCC', 'LX'].forEach(function(br){
        var id = EC_WIN_TYPES[t][br];
        var places = (c.win.rows || []).filter(function(row, i){ return r.rows[i].id === id && r.rows[i].area > 0; }).map(function(row){ return row.place || '창'; });
        out.push({ id: id, qty: r.byId[id] || 0, why: places.length ? '창호 계산기 · ' + places.join(', ') : '', own: true });
      });
    });
    r.extras.forEach(function(x){ out.push({ id: x.id, qty: x.qty, why: x.qty ? '창호 계산기 · ' + (x.k === 'screen' ? '창 ' + r.count + '개' : '창 ' + r.count + '개 1식') : '', own: true }); });
    return out;
  }
  if (key === '타일'){
    var t = ecTileCalc(c);
    if (!t.total) return [];
    var o2 = EC_TILE_OVERLAP.map(function(id){ return { id: id, qty: 0, why: '', own: true }; });
    Object.keys(EC_TILES).forEach(function(k){ o2.push({ id: EC_TILES[k], qty: t.boxes[EC_TILES[k]] || 0, why: '타일 계산기 · ' + k.replace('|', ' '), own: true }); });
    o2.push({ id: EC_TILE_SUPPLY, qty: t.supplyQ, why: '타일 계산기 · 시공 ' + t.withWaste.toFixed(1) + '㎡', own: true });
    var labIds = {};
    t.labor.forEach(function(l){ labIds[l.id] = l.qty; });
    Object.keys(EC_TILE_SQM).map(function(k){ return EC_TILE_SQM[k]; }).concat([EC_TILE_PUM.tech, EC_TILE_PUM.semi]).forEach(function(id){
      o2.push({ id: id, qty: labIds[id] || 0, why: c.tile.labor === 'sqm' ? '타일 계산기 · ㎡ 시공단가' : '타일 계산기 · 시공 ' + t.total.toFixed(1) + '㎡ ÷ ' + EC_PUM_PER_DAY + '㎡/품', own: true });
    });
    return o2;
  }
  var d = EC_DEFS[key];
  if (!d) return [];
  var v = ecFState(key);
  return d.out(v, qaBase(EST.draft)).map(function(r){ return { id: r.id, qty: ecR(Math.max(0, ecNum(r.qty))), why: d.title.replace(' 계산기', '') + ' · ' + (r.why || ''), own: !!r.own }; })
    .filter(function(r){ return !!estDbItem(r.id); });
}
function ecLineOf(id){ return ((EST.draft && EST.draft.items) || []).filter(function(l){ return l.id === id; })[0] || null; }
/* 반영하면 바뀌는 줄 — add(새로 담김) · set(수량 바뀜) · del(빠짐) · same(그대로) */
function ecDiff(key){
  var code = EC_CODE[key];
  var rows = [];
  var seen = {};
  ecOutputs(key).forEach(function(r){
    if (seen[r.id]) return;
    seen[r.id] = 1;
    var l = ecLineOf(r.id), it = estDbItem(r.id);
    var price = l ? estNum(l.sale) : (it ? estNum(it.sale) : 0);
    var name = l ? l.name : (it ? it.name : r.id), unit = l ? l.unit : (it ? it.unit : '');
    var now = l ? estNum(l.qty) : 0;
    var op;
    if (r.qty > 0) op = !l ? 'add' : (Math.abs(now - r.qty) > 1e-9 ? 'set' : (l.calc === code ? 'same' : 'mark'));
    else if (l && (r.own || l.calc === code)) op = 'del';
    else return;
    rows.push({ id: r.id, name: name, unit: unit, now: now, qty: r.qty, why: r.why, op: op, price: price,
      delta: (op === 'del' ? -estLineSupply(l) : (estLineSupply({ qty: r.qty, sale: price }) - (l ? estLineSupply(l) : 0))) });
  });
  var chg = rows.filter(function(x){ return x.op === 'add' || x.op === 'set' || x.op === 'del'; });
  var sum = rows.filter(function(x){ return x.op !== 'del'; }).reduce(function(a, x){ return a + estLineSupply({ qty: x.qty, sale: x.price }); }, 0);
  return { rows: rows, chg: chg, delta: rows.reduce(function(a, x){ return a + x.delta; }, 0), sum: sum,
    applied: ((EST.draft && EST.draft.items) || []).some(function(l){ return l.calc === code; }) };
}
function ecStatus(key){
  var df = ecDiff(key);
  if (!df.rows.length) return { cls: 'none', text: '입력 전', df: df };
  if (!df.applied) return { cls: 'todo', text: '미반영', df: df };
  if (df.chg.length) return { cls: 'diff', text: '변경 ' + df.chg.length + '줄', df: df };
  return { cls: 'done', text: '반영됨', df: df };
}

function ecSetLine(id, qty, why, kind){
  var e = EST.draft;
  var line = (e.items || []).filter(function(l){ return l.id === id; })[0];
  if (!(qty > 0)){
    if (line) e.items = e.items.filter(function(l){ return l !== line; });
    return;
  }
  if (!line){
    var item = estDbItem(id);
    if (!item) return;
    line = estLineFromDb(item);
    e.items.push(line);
  }
  line.qty = ecR(qty);
  line.qa = 0;
  line.calc = kind;
  line.calcWhy = String(why || '').slice(0, 100);
}

function ecApply(key){
  var e = EST.draft;
  var code = EC_CODE[key];
  var df = ecDiff(key);
  if (!df.rows.length){ toast(key === '창호' ? '창 크기를 먼저 넣어 주세요' : (key === '타일' ? '타일 공간 크기를 먼저 넣어 주세요' : '수량을 먼저 넣어 주세요')); return; }
  /* 되돌리기용 — 반영 전 줄을 그대로 적어 둔다(이 화면에서만). */
  var snap = df.rows.map(function(x){
    var l = ecLineOf(x.id);
    return { id: x.id, line: l ? estClone(l) : null, at: l ? e.items.indexOf(l) : -1 };
  });
  df.rows.forEach(function(x){
    if (x.op === 'del') ecSetLine(x.id, 0);
    else ecSetLine(x.id, x.qty, x.why, code);
  });
  EC.undo[key] = { snap: snap, at: Date.now() };
  if (key === '전기' && typeof qaSyncSmps === 'function') qaSyncSmps(e, false);
  EST.open[key] = true;
  toast(ecTitle(key) + ' — ' + (df.chg.length ? df.chg.length + '줄 반영했어요 (' + (df.delta >= 0 ? '+' : '−') + ecW(Math.abs(df.delta)) + '원)' : '수량은 그대로 · 계산기 줄로 표시했어요'));
  estQueueSave();
  if (typeof estDropFocus === 'function') estDropFocus();   /* 입력칸에 커서가 남아 있어도 화면을 다시 그린다 */
  renderView();
}
function ecUndo(key){
  var u = EC.undo[key];
  var e = EST.draft;
  if (!u || !e) return;
  u.snap.forEach(function(s){
    var cur = ecLineOf(s.id);
    if (!s.line){ if (cur) e.items = e.items.filter(function(l){ return l !== cur; }); return; }
    if (cur){ e.items[e.items.indexOf(cur)] = s.line; return; }
    var at = s.at >= 0 && s.at <= e.items.length ? s.at : e.items.length;
    e.items.splice(at, 0, s.line);
  });
  delete EC.undo[key];
  if (key === '전기' && typeof qaSyncSmps === 'function') qaSyncSmps(e, false);
  toast(ecTitle(key) + ' 반영을 되돌렸어요');
  estQueueSave();
  if (typeof estDropFocus === 'function') estDropFocus();   /* 입력칸에 커서가 남아 있어도 화면을 다시 그린다 */
  renderView();
}

/* ================================================================ 화면 */
function ecW(v){ return estWon(Math.round(v || 0)); }
function ecIn(path, v, cls, step, label){
  return '<input class="ec-in' + (cls ? ' ' + cls : '') + '" type="number" inputmode="decimal" step="' + (step || 'any') + '" min="0" data-ecalc="' + path + '" value="' + (v === '' || v == null ? '' : esc(String(v))) + '" aria-label="' + esc(label || '') + '">';
}
function ecTitle(key){ return key === '창호' ? '창호 계산기' : (key === '타일' ? '타일 계산기' : (EC_DEFS[key] ? EC_DEFS[key].title : key + ' 계산기')); }
function ecSub(key){ return key === '창호' ? '창 크기(mm)로 ㎡ · 금액' : (key === '타일' ? '공간 크기로 박스 · 부자재 · 인건비' : (EC_DEFS[key] ? EC_DEFS[key].sub : '')); }
function ecChipHTML(st){ return '<i class="ec-st ' + st.cls + '" data-ec-st>' + esc(st.text) + '</i>'; }

function estCalcHTML(key){
  if (!EST.draft || !EST.db || !EC_CODE[key]) return '';
  var c = ecState();
  var open = EC.open[key] === undefined ? (key === '창호' || key === '타일') : !!EC.open[key];
  var st = ecStatus(key);
  var head = '<button type="button" class="ec-head" data-act="est-calc-toggle" data-key="' + esc(key) + '" aria-expanded="' + (open ? 'true' : 'false') + '">'
    + '<span class="ec-ic">' + estIcon('ruler') + '</span>'
    + '<span class="ec-ht"><b>' + esc(ecTitle(key)) + '</b><small>' + esc(ecSub(key)) + '</small></span>'
    + ecChipHTML(st)
    + '<span class="ec-tx" aria-hidden="true">' + estIcon('chevron') + '</span></button>';
  if (!open) return '<div class="ec ec-closed" data-ec="' + esc(key) + '">' + head + '</div>';
  var body = key === '창호' ? ecWinHTML(c) : (key === '타일' ? ecTileHTML(c) : ecGenHTML(key));
  return '<div class="ec open" data-ec="' + esc(key) + '">' + head + body + ecFootHTML(key, st) + '</div>';
}

/* 바뀌는 줄 미리보기 + 반영 · 되돌리기 */
function ecPrevHTML(key, st){
  var df = st.df;
  if (!df.rows.length) return '<p class="ec-empty">위 칸을 채우면 견적에 들어갈 줄이 여기에 미리 보입니다.</p>';
  var OP = { add: '새로', set: '수량', del: '빼기', same: '그대로', mark: '그대로' };
  var rows = df.rows.map(function(x){
    var chg = x.op === 'add' || x.op === 'set' || x.op === 'del';
    var q = x.op === 'del' ? '<s>' + ecR(x.now) + '</s>'
      : (x.op === 'set' ? '<s>' + ecR(x.now) + '</s> → <b>' + ecR(x.qty) + '</b>' : '<b>' + ecR(x.qty) + '</b>');
    return '<li class="' + x.op + (chg ? ' is-chg' : '') + '"><em>' + OP[x.op] + '</em><span class="n">' + esc(x.name) + '<small>' + esc(String(x.why || '').replace(/^[^·]*· /, '')) + '</small></span>'
      + '<span class="q">' + q + '<u>' + esc(x.unit) + '</u></span></li>';
  }).join('');
  return '<div class="ec-pv-h"><b>견적에 들어갈 줄</b><span>' + df.rows.length + '줄 · ' + ecW(df.sum) + '원</span></div>'
    + '<ul class="ec-pv">' + rows + '</ul>';
}
function ecGoText(key, st){
  var df = st.df;
  if (!df.rows.length) return '견적에 반영';
  if (st.cls === 'done') return '반영됨 · 바뀐 것 없음';
  var d = df.delta;
  return '견적에 반영 · ' + (df.chg.length || df.rows.length) + '줄' + (d ? ' (' + (d > 0 ? '+' : '−') + ecW(Math.abs(d)) + '원)' : '');
}
function ecFootHTML(key, st){
  var u = EC.undo[key];
  return '<div class="ec-prev" data-ec-prev>' + ecPrevHTML(key, st) + '</div>'
    + '<div class="ecx-acts">'
    + (u ? '<button type="button" class="ec-undo" data-act="est-calc-undo" data-key="' + esc(key) + '">되돌리기</button>' : '')
    + '<button type="button" class="ec-go" data-act="est-calc-apply" data-key="' + esc(key) + '"' + (st.df.rows.length && st.cls !== 'done' ? '' : ' disabled') + '>' + esc(ecGoText(key, st)) + '</button></div>'
    + '<p class="ec-note">반영한 줄은 <b>계산기</b> 표시가 붙고 자동 물량·「수량 다시 채우기」가 덮어쓰지 않습니다. 수량을 직접 고치면 그 값이 우선입니다.</p>';
}

/* 일반 계산기 — 칸 하나 = 이름 | 값 */
function ecGenHTML(key){
  var d = EC_DEFS[key], v = ecFState(key), code = EC_CODE[key];
  var rows = d.fields.map(function(f){
    var path = code + '.' + f.k, ctl;
    if (f.t === 'cnt'){
      ctl = '<span class="ec-stp"><button type="button" data-act="est-calc-step" data-key="' + esc(key) + '" data-f="' + f.k + '" data-d="-1" aria-label="' + esc(f.label) + ' 하나 빼기">−</button>'
        + '<input class="ec-in cnt" type="number" inputmode="numeric" step="1" min="0" data-ecf="' + path + '" value="' + esc(String(v[f.k])) + '" aria-label="' + esc(f.label) + '">'
        + '<button type="button" data-act="est-calc-step" data-key="' + esc(key) + '" data-f="' + f.k + '" data-d="1" aria-label="' + esc(f.label) + ' 하나 더">＋</button></span><i>' + esc(f.unit || '') + '</i>';
    } else if (f.t === 'num'){
      ctl = '<input class="ec-in" type="number" inputmode="decimal" step="' + (f.step || 'any') + '" min="0" data-ecf="' + path + '" value="' + esc(String(v[f.k])) + '" aria-label="' + esc(f.label) + '"><i>' + esc(f.unit || '') + '</i>';
    } else {
      var opts = typeof f.opts === 'function' ? f.opts() : f.opts;
      if (f.t === 'seg' && opts.length <= 3){
        ctl = '<span class="ec-seg">' + opts.map(function(o){
          var on = String(v[f.k]) === String(o[0]);
          return '<button type="button" class="' + (on ? 'on' : '') + '" data-act="est-calc-seg" data-key="' + esc(key) + '" data-f="' + f.k + '" data-v="' + esc(o[0]) + '" aria-pressed="' + (on ? 'true' : 'false') + '">' + esc(o[1]) + '</button>';
        }).join('') + '</span>';
      } else {
        ctl = '<select data-ecf-sel="' + path + '" aria-label="' + esc(f.label) + '">' + opts.map(function(o){
          return '<option value="' + esc(o[0]) + '"' + (String(v[f.k]) === String(o[0]) ? ' selected' : '') + '>' + esc(o[1]) + '</option>';
        }).join('') + '</select>';
      }
    }
    return '<div class="ec-f ec-f-' + f.t + '"><label>' + esc(f.label) + '</label><div class="ec-fc">' + ctl + '</div></div>';
  }).join('');
  return '<div class="ec-tg ec-tg-r"><button type="button" class="pre" data-act="est-calc-reset" data-key="' + esc(key) + '">' + esc(EST.draft.pyeong ? String(EST.draft.pyeong).split('/')[0] : '34평') + ' 기본값으로</button></div>'
    + '<div class="ec-fs">' + rows + '</div>';
}

/* 창호 · 타일 — v41.4 화면(합계 표) 그대로, 반영·미리보기는 공통 아래칸으로 */
function ecWinHTML(c){
  var r = ecWinCalc(c);
  var win = c.win;
  var types = Object.keys(EC_WIN_TYPES);
  var rows = (win.rows || []).map(function(row, i){
    var cr = r.rows[i];
    return '<div class="ec-row">'
      + '<div class="ec-rt"><input class="ec-place" list="ecPlaces" data-ecalc="win.rows.' + i + '.place" value="' + esc(row.place || '') + '" placeholder="위치" aria-label="창 위치">'
      + '<select data-ecalc-sel="win.rows.' + i + '.type" aria-label="창 종류">' + types.map(function(t){ return '<option value="' + t + '"' + (row.type === t ? ' selected' : '') + '>' + EC_WIN_TYPES[t].label + '</option>'; }).join('') + '</select>'
      + '<button type="button" class="ec-x" data-act="est-calc-del" data-key="창호" data-i="' + i + '" aria-label="이 창 빼기">×</button></div>'
      + '<div class="ec-rd">' + ecIn('win.rows.' + i + '.w', row.w, 'mm', 10, '가로 mm') + '<i>×</i>' + ecIn('win.rows.' + i + '.h', row.h, 'mm', 10, '세로 mm') + '<i>mm ·</i>'
      + ecIn('win.rows.' + i + '.n', row.n, 'cnt', 1, '개수') + '<i>개</i>'
      + '<s data-ec-out="win.' + i + '.area">' + cr.area.toFixed(2) + '㎡</s></div>'
      + '<div class="ec-ra" data-ec-out="win.' + i + '.amt">' + ecW(cr.amount) + '원</div>'
      + '</div>';
  }).join('');
  var empty = !(win.rows || []).length;
  return '<div class="ec-tg">'
    +   '<button type="button" class="' + (r.brand === 'KCC' ? 'on' : '') + '" data-act="est-calc-brand" data-v="KCC">KCC</button>'
    +   '<button type="button" class="' + (r.brand === 'LX' ? 'on' : '') + '" data-act="est-calc-brand" data-v="LX">LX하우시스</button>'
    +   '<button type="button" class="pre" data-act="est-calc-preset" data-key="창호">' + esc((EST.draft.pyeong ? String(EST.draft.pyeong).split('/')[0] : '34평')) + ' 기본 창</button>'
    + '</div>'
    + (empty ? '<p class="ec-empty">아직 창이 없습니다. [기본 창] 또는 [창 추가]로 시작하세요.</p>' : rows)
    + '<datalist id="ecPlaces">' + EC_WIN_PLACES.map(function(p){ return '<option value="' + esc(p) + '">'; }).join('') + '</datalist>'
    + '<button type="button" class="ec-add" data-act="est-calc-add" data-key="창호">＋ 창 추가 (위치 · 종류 · 크기)</button>'
    + '<div class="ec-ck">' + r.extras.map(function(x){
        var lab = x.k === 'screen' ? '방충망 ' + (r.count || 0) + '짝' : x.label;
        return '<button type="button" class="' + (win[x.k] ? 'on' : '') + '" data-act="est-calc-extra" data-k="' + x.k + '" aria-pressed="' + (win[x.k] ? 'true' : 'false') + '">' + esc(lab) + '</button>';
      }).join('') + '</div>'
    + '<div class="ec-sum" data-ec-out="win.sum">' + ecWinSumHTML(r) + '</div>';
}
function ecWinSumHTML(r){
  return '<span>창 ' + r.count + '개 · 합계 면적</span><b>' + r.area.toFixed(2) + '㎡</b>'
    + '<span>창호 본체 (' + (r.brand === 'LX' ? 'LX하우시스' : 'KCC') + ')</span><b>' + ecW(r.body) + '</b>'
    + '<span>철거 · 사춤 · 양중 · 방충망</span><b>' + ecW(r.extra) + '</b>'
    + '<span class="tot">창호 합계</span><b class="tot">' + ecW(r.total) + '원</b>';
}

function ecTileOptions(sel){
  return Object.keys(EC_TILES).map(function(k){
    var p = k.split('|');
    return '<option value="' + esc(k) + '"' + (sel === k ? ' selected' : '') + '>' + esc(p[0] + ' ' + p[1]) + '</option>';
  }).join('');
}
function ecTileHTML(c){
  var r = ecTileCalc(c);
  var tile = c.tile;
  var sp = (tile.spaces || []).map(function(s, i){
    var cs = r.spaces[i];
    var head = '<div class="ec-sh"><input class="ec-place" data-ecalc="tile.spaces.' + i + '.name" value="' + esc(s.name || '') + '" aria-label="공간 이름">'
      + '<s data-ec-out="tile.' + i + '.area">' + ecTileAreaText(s, cs) + '</s>'
      + '<button type="button" class="ec-x" data-act="est-calc-del" data-key="타일" data-i="' + i + '" aria-label="이 공간 빼기">×</button></div>';
    var dim = s.kind === 'bath'
      ? '<div class="ec-rd">' + ecIn('tile.spaces.' + i + '.w', s.w, 'm', 0.1, '가로 m') + '<i>×</i>' + ecIn('tile.spaces.' + i + '.d', s.d, 'm', 0.1, '세로 m') + '<i>×</i>'
        + ecIn('tile.spaces.' + i + '.h', s.h, 'm', 0.1, '높이 m') + '<i>m · 문</i>' + ecIn('tile.spaces.' + i + '.door', s.door, 'cnt', 1, '문 개수')
        + '<select class="ec-tub" data-ecalc-sel="tile.spaces.' + i + '.tub" aria-label="욕조"><option value="0"' + (s.tub ? '' : ' selected') + '>욕조 없음</option><option value="1"' + (s.tub ? ' selected' : '') + '>욕조 있음</option></select></div>'
      : '<div class="ec-rd">' + ecIn('tile.spaces.' + i + '.area', s.area, 'm', 0.1, '면적 ㎡') + '<i>㎡</i>'
        + '<select class="ec-tub" data-ecalc-sel="tile.spaces.' + i + '.kind" aria-label="벽 또는 바닥"><option value="wall"' + (s.kind === 'wall' ? ' selected' : '') + '>벽</option><option value="floor"' + (s.kind === 'floor' ? ' selected' : '') + '>바닥</option></select></div>';
    var parts = [];
    if (s.kind === 'bath' || s.kind === 'wall') parts.push(['wall', '벽', s.wallT]);
    if (s.kind === 'bath' || s.kind === 'floor') parts.push(['floor', '바닥', s.floorT]);
    var lines = parts.map(function(p){
      var cp = cs.parts.filter(function(x){ return x.side === p[0]; })[0];
      return '<div class="ec-tl"><em>' + p[1] + '</em><select data-ecalc-sel="tile.spaces.' + i + '.' + p[0] + 'T" aria-label="' + p[1] + ' 타일">' + ecTileOptions(p[2]) + '</select>'
        + '<b data-ec-out="tile.' + i + '.' + p[0] + '">' + (cp ? cp.boxes + '박스 <small>' + ecW(cp.amount) + '</small>' : '—') + '</b></div>';
    }).join('');
    return '<div class="ec-sp">' + head + dim + lines + '</div>';
  }).join('');
  var empty = !(tile.spaces || []).length;
  return '<div class="ec-tg">'
    +   '<button type="button" class="' + (tile.labor !== 'sqm' ? 'on' : '') + '" data-act="est-calc-labor" data-v="pum">인건비: 품(일당)</button>'
    +   '<button type="button" class="' + (tile.labor === 'sqm' ? 'on' : '') + '" data-act="est-calc-labor" data-v="sqm">㎡ 시공단가</button>'
    +   '<button type="button" class="pre" data-act="est-calc-preset" data-key="타일">' + esc((EST.draft.pyeong ? String(EST.draft.pyeong).split('/')[0] : '34평')) + ' 기본</button>'
    + '</div>'
    + (empty ? '<p class="ec-empty">아직 공간이 없습니다. [기본] 또는 아래 버튼으로 공간을 넣으세요.</p>' : sp)
    + '<div class="ec-adds">'
    +   '<button type="button" class="ec-add" data-act="est-calc-add" data-key="타일" data-kind="bath">＋ 욕실</button>'
    +   '<button type="button" class="ec-add" data-act="est-calc-add" data-key="타일" data-kind="wall">＋ 벽 (주방·아트월)</button>'
    +   '<button type="button" class="ec-add" data-act="est-calc-add" data-key="타일" data-kind="floor">＋ 바닥 (현관·발코니)</button>'
    + '</div>'
    + '<div class="ec-sum" data-ec-out="tile.sum">' + ecTileSumHTML(r, tile) + '</div>';
}
function ecTileAreaText(s, cs){
  if (s.kind === 'bath') return '벽 ' + cs.area.wall.toFixed(1) + '㎡ · 바닥 ' + cs.area.floor.toFixed(1) + '㎡';
  return (s.kind === 'wall' ? cs.area.wall : cs.area.floor).toFixed(1) + '㎡';
}
function ecTileSumHTML(r, tile){
  var lab = tile.labor === 'sqm'
    ? '㎡ 시공비 ' + r.labor.map(function(l){ return l.qty + '㎡'; }).join(' · ')
    : r.labor.length ? '기술자 ' + r.labor[0].qty + '품 · 준기술자 ' + r.labor[1].qty + '품' : '인건비';
  return '<span>시공 면적 (할증 포함)</span><b>' + r.total.toFixed(1) + '㎡ (' + r.withWaste.toFixed(1) + '㎡)</b>'
    + '<span>타일 ' + r.nBox + '박스</span><b>' + ecW(r.mat) + '</b>'
    + '<span>부자재 · 접착제 ' + r.glue + '포 · 줄눈 ' + r.grout + 'kg</span><b>' + ecW(r.supply) + '</b>'
    + '<span>' + esc(lab) + '</span><b>' + ecW(r.laborSum) + '</b>'
    + '<span class="tot">타일 합계</span><b class="tot">' + ecW(r.sum) + '원</b>';
}

/* 계산기 바로가기 — 품목 표 위 한 줄. 누르면 그 공종 계산기를 펼쳐 보여 준다. */
function ecNavHTML(){
  if (!EST.draft || !EST.db) return '';
  return '<div class="ec-nav"><b>' + estIcon('ruler') + '수량 계산기<small><i class="todo"></i>반영 전 <i class="done"></i>반영됨</small></b><div class="ec-nav-s">' + EC_ORDER.map(function(k){
    var st = ecStatus(k);
    return '<button type="button" class="' + st.cls + '" data-act="est-calc-jump" data-key="' + esc(k) + '" title="' + esc(ecTitle(k) + ' · ' + st.text) + '">' + esc(estTradeName(k).split('/')[0].split('·')[0]) + '<i></i></button>';
  }).join('') + '</div></div>';
}

/* 숫자만 바꿨을 때 — 다시 그리지 않고 결과 칸만 바꾼다(입력 중 커서 유지). */
function ecRefreshFoot(key){
  var root = document.querySelector('.ec[data-ec="' + key + '"]');
  if (!root) return;
  var st = ecStatus(key);
  var chip = root.querySelector('[data-ec-st]');
  if (chip){ chip.className = 'ec-st ' + st.cls; chip.textContent = st.text; }
  var pv = root.querySelector('[data-ec-prev]'); if (pv) pv.innerHTML = ecPrevHTML(key, st);
  var g = root.querySelector('.ec-go');
  if (g){ g.disabled = !(st.df.rows.length && st.cls !== 'done'); g.textContent = ecGoText(key, st); }
  var nav = document.querySelector('.ec-nav [data-key="' + key + '"]'); if (nav) nav.className = st.cls;
}
function ecRefreshOut(){
  var c = ecState();
  if (!c) return;
  var root = document.querySelector('.ec.open[data-ec="창호"]');
  if (root){
    var r = ecWinCalc(c);
    r.rows.forEach(function(x, i){
      var a = root.querySelector('[data-ec-out="win.' + i + '.area"]'); if (a) a.textContent = x.area.toFixed(2) + '㎡';
      var m = root.querySelector('[data-ec-out="win.' + i + '.amt"]'); if (m) m.textContent = ecW(x.amount) + '원';
    });
    var s = root.querySelector('[data-ec-out="win.sum"]'); if (s) s.innerHTML = ecWinSumHTML(r);
    var sc = root.querySelector('[data-act="est-calc-extra"][data-k="screen"]'); if (sc) sc.textContent = '방충망 ' + r.count + '짝';
    ecRefreshFoot('창호');
  }
  var troot = document.querySelector('.ec.open[data-ec="타일"]');
  if (troot){
    var t = ecTileCalc(c);
    (c.tile.spaces || []).forEach(function(sp, i){
      var cs = t.spaces[i];
      var a2 = troot.querySelector('[data-ec-out="tile.' + i + '.area"]'); if (a2) a2.textContent = ecTileAreaText(sp, cs);
      ['wall', 'floor'].forEach(function(side){
        var el = troot.querySelector('[data-ec-out="tile.' + i + '.' + side + '"]');
        var cp = cs.parts.filter(function(x){ return x.side === side; })[0];
        if (el) el.innerHTML = cp ? cp.boxes + '박스 <small>' + ecW(cp.amount) + '</small>' : '—';
      });
    });
    var s2 = troot.querySelector('[data-ec-out="tile.sum"]'); if (s2) s2.innerHTML = ecTileSumHTML(t, c.tile);
    ecRefreshFoot('타일');
  }
}

function ecSet(path, value){
  var c = ecState();
  var parts = path.split('.');
  var o = c;
  for (var i = 0; i < parts.length - 1; i++){
    var k = /^\d+$/.test(parts[i]) ? Number(parts[i]) : parts[i];
    if (o[k] == null) return;
    o = o[k];
  }
  o[parts[parts.length - 1]] = value;
}
function ecKeyOfCode(code){ return Object.keys(EC_CODE).filter(function(k){ return EC_CODE[k] === code; })[0] || ''; }

/* ---------------------------------------------------------------- 동작 · 입력 */
function estCalcAct(act, el){
  var key = el.getAttribute('data-key') || '';
  var c = ecState();
  if (!c) return;
  switch (act){
    case 'est-calc-toggle': {
      var cur = EC.open[key] === undefined ? (key === '창호' || key === '타일') : !!EC.open[key];
      EC.open[key] = !cur;
      break;
    }
    case 'est-calc-jump': {
      EC.open[key] = true;
      EST.open[key] = true;
      EST.space = ''; EST.q = ''; EST.selOnly = false;
      if (typeof estDropFocus === 'function') estDropFocus();
      renderView();
      setTimeout(function(){
        var t = document.querySelector('.ec[data-ec="' + key + '"]');
        if (t && t.scrollIntoView) t.scrollIntoView({ block: 'start', behavior: 'smooth' });
      }, 30);
      return;
    }
    case 'est-calc-brand': c.win.brand = el.getAttribute('data-v') === 'LX' ? 'LX' : 'KCC'; break;
    case 'est-calc-labor': c.tile.labor = el.getAttribute('data-v') === 'sqm' ? 'sqm' : 'pum'; break;
    case 'est-calc-extra': { var k = el.getAttribute('data-k'); c.win[k] = c.win[k] ? 0 : 1; break; }
    case 'est-calc-preset':
      if (key === '창호') c.win.rows = ecPresetWin(); else c.tile.spaces = ecPresetTile();
      toast((EST.draft.pyeong || '34평') + ' 기본값을 넣었어요 — 실측 크기로 고쳐 주세요');
      break;
    case 'est-calc-reset':
      ecFReset(key);
      toast(ecTitle(key) + ' — 평형 기본값으로 바꿨어요');
      break;
    case 'est-calc-step': {
      var v = ecFState(key), f = el.getAttribute('data-f');
      v[f] = Math.max(0, Math.round(ecNum(v[f]) + Number(el.getAttribute('data-d') || 0)));
      var inp = document.querySelector('[data-ecf="' + EC_CODE[key] + '.' + f + '"]');
      if (inp){ inp.value = v[f]; ecRefreshFoot(key); estQueueSave(); return; }
      break;
    }
    case 'est-calc-seg': {
      var v2 = ecFState(key);
      v2[el.getAttribute('data-f')] = el.getAttribute('data-v');
      break;
    }
    case 'est-calc-add':
      if (key === '창호') c.win.rows.push({ place: '', type: 'bdbl', w: '', h: '', n: 1 });
      else {
        var kind = el.getAttribute('data-kind') || 'bath';
        c.tile.spaces.push(kind === 'bath'
          ? { name: '욕실 ' + (c.tile.spaces.filter(function(s){ return s.kind === 'bath'; }).length + 1), kind: 'bath', w: '', d: '', h: 2.3, door: 1, tub: 0, wallT: '300×600|국산', floorT: '300×300|국산' }
          : (kind === 'wall' ? { name: '벽', kind: 'wall', area: '', wallT: '300×600|국산' } : { name: '바닥', kind: 'floor', area: '', floorT: '600×600|국산' }));
      }
      break;
    case 'est-calc-del': {
      var i = Number(el.getAttribute('data-i'));
      if (key === '창호') c.win.rows.splice(i, 1); else c.tile.spaces.splice(i, 1);
      break;
    }
    case 'est-calc-apply': ecApply(key); return;
    case 'est-calc-undo': ecUndo(key); return;
    default: return;
  }
  estQueueSave();
  if (!estRebuildItemsBody()) renderView();
}

(function(){
  document.addEventListener('input', function(ev){
    var t = ev.target;
    if (!t || !t.getAttribute || !EST.draft) return;
    var fp = t.getAttribute('data-ecf');
    if (fp){
      var parts = fp.split('.'), key = ecKeyOfCode(parts[0]);
      var v = ecFState(key);
      if (!v) return;
      v[parts[1]] = t.value === '' ? 0 : Math.max(0, ecNum(t.value));
      ecRefreshFoot(key);
      estQueueSave();
      return;
    }
    var path = t.getAttribute('data-ecalc');
    if (!path) return;
    var isText = /\.(place|name)$/.test(path);
    ecSet(path, isText ? String(t.value).slice(0, 30) : (t.value === '' ? '' : ecNum(t.value)));
    ecRefreshOut();
    estQueueSave();
  });
  document.addEventListener('change', function(ev){
    var t = ev.target;
    if (!t || !t.getAttribute || !EST.draft) return;
    var fs = t.getAttribute('data-ecf-sel');
    if (fs){
      var p2 = fs.split('.'), key2 = ecKeyOfCode(p2[0]);
      var v2 = ecFState(key2);
      if (!v2) return;
      v2[p2[1]] = String(t.value).slice(0, 20);
      ecRefreshFoot(key2);
      estQueueSave();
      return;
    }
    var path = t.getAttribute('data-ecalc-sel');
    if (!path) return;
    var v = t.value;
    if (/\.tub$/.test(path)) v = v === '1' ? 1 : 0;
    ecSet(path, v);
    if (/\.kind$/.test(path)){
      var i = Number(path.split('.')[2]);
      var s = ecState().tile.spaces[i];
      if (s.kind === 'wall' && !s.wallT) s.wallT = '300×600|국산';
      if (s.kind === 'floor' && !s.floorT) s.floorT = '600×600|국산';
    }
    estQueueSave();
    if (!estRebuildItemsBody()) renderView();
  });
})();
