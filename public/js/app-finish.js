/* 오하우 현장공정표 — 마감재 관리 화면 (v39.71 공간별 시안 전면 개편)
   (public/index.html 한 파일에서 분리 · 원래 실행 순서 그대로)
   index.html > app-core > app-finish > app-render > ... 순서로 실행된다.

   이 파일은 `마감재 리스트`(state.tab === 'finish') 한 화면만 새로 그린다.
     · 상단: 뒤로 · 현장명(전환) · 알림 · 메뉴
     · 히어로: 현장 대표 마감사진 + 현장명 / 인테리어 마감재 관리
     · 진행률 카드: 선택 완료 · 확인 필요 · 미선택
     · 전체 / 공통 / 개별 알약 + 품목 썸네일 타일 + 검색·필터·항목 추가
     · 항목 카드: 썸네일 · 품목 태그 · 제품명 · 브랜드/모델/색 · 상태 배지
   데이터·저장 구조는 하나도 바꾸지 않는다 — app-core.js 의 제안서(site.proposal)를
   그대로 읽고, 누르는 동작은 기존 data-act(mat-open · slot-menu · fin-group …)를 쓴다. */

  var FX_BRONZE = '#252422';

  var FX_ICO = {
    back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M19 12H5"/><path d="m11 6-6 6 6 6"/></svg>',
    caret: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9.5 6 6 6-6"/></svg>',
    bell: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M10.27 21a2 2 0 0 0 3.46 0"/><path d="M3.26 15.33A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.67C19.41 13.96 18 12.5 18 8A6 6 0 0 0 6 8c0 4.5-1.41 5.96-2.74 7.33"/></svg>',
    bellOff: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M10.27 21a2 2 0 0 0 3.46 0"/><path d="M3.26 15.33A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.67C19.41 13.96 18 12.5 18 8A6 6 0 0 0 6 8c0 4.5-1.41 5.96-2.74 7.33"/><line x1="3" y1="3" x2="21" y2="21" stroke-width="2"/></svg>',
    dots: '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="5.5" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="18.5" cy="12" r="1.7"/></svg>',
    search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><circle cx="11" cy="11" r="6.6"/><path d="m16 16 4.2 4.2"/></svg>',
    /* v40.42 — 검색어 지우기 ✕ */
    x: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    filter: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 7h16M7 12h10M10 17h4"/></svg>',
    plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
    layer: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="m12 3 9 5-9 5-9-5 9-5z"/><path d="m3 13 9 5 9-5"/><path d="m3 17 9 5 9-5"/></svg>',
    pic: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="3.6" y="5" width="16.8" height="14" rx="3.2"/><path d="m6.6 16.2 3.6-3.3 2.5 2.1 2.2-1.8 2.5 2.2"/><circle cx="15.5" cy="9.5" r="1.1"/></svg>',
    check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12.5 4.6 4.6L19 6.6"/></svg>',
    alert: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M12 8v5"/><path d="M12 16.6h.01"/></svg>',
    circle: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><circle cx="12" cy="12" r="7.2"/></svg>',
    chev: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m9.5 5.5 7 6.5-7 6.5"/></svg>',
    pen: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h4l10-10a2.1 2.1 0 0 0-3-3L5 17z"/><path d="m14.5 6.5 3 3"/></svg>',
    /* v39.71 — 5개 보기 탭 아이콘(1.5px 라인) */
    home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M4 10.4 12 4l8 6.4V19a1.4 1.4 0 0 1-1.4 1.4h-3.2v-6h-6.8v6H5.4A1.4 1.4 0 0 1 4 19z"/></svg>',
    list: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="M9 6.5h11M9 12h11M9 17.5h11"/><path d="M4.6 6.5h.01M4.6 12h.01M4.6 17.5h.01" stroke-width="2.1"/></svg>',
    checkCircle: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="7.6"/><path d="m8.8 12.2 2.3 2.3 4.1-4.5"/></svg>',
    scale: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14M7.5 19h9M5 8.4h14"/><path d="m5 8.4-2 4.2h4z"/><path d="m19 8.4-2 4.2h4z"/></svg>',
    camera: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="3.2" y="7.2" width="17.6" height="12.4" rx="2.6"/><circle cx="12" cy="13.4" r="3.3"/><path d="M9 7.2 10.2 4.6h3.6L15 7.2"/></svg>',
    /* v39.74 — 공간 상세: 공간 성격 아이콘(현관=문 · 욕실=욕조 · 주방=주방가구 · 거실=소파 · 방=침대 · 발코니=창) */
    door: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M5.5 21V4.2c0-.7.5-1.2 1.2-1.2h10.6c.7 0 1.2.5 1.2 1.2V21"/><path d="M2.8 21h18.4"/><path d="M9.6 12.4h.01" stroke-width="2.2"/></svg>',
    tub: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M2.8 12.4h18.4v2.9a4 4 0 0 1-4 4H6.8a4 4 0 0 1-4-4z"/><path d="M6.6 12.4V6.2a2.4 2.4 0 0 1 4.2-1.6"/><path d="M8 3.6v1.2"/><path d="M7 19.3v1.6M17 19.3v1.6"/></svg>',
    sofa: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M5.2 11.4V8.2a2.4 2.4 0 0 1 2.4-2.4h8.8a2.4 2.4 0 0 1 2.4 2.4v3.2"/><path d="M3.2 13.2a1.9 1.9 0 0 1 3.8 0V17h10v-3.8a1.9 1.9 0 0 1 3.8 0v4.6a2.2 2.2 0 0 1-2.2 2.2H5.4a2.2 2.2 0 0 1-2.2-2.2z"/><path d="M6 17v2.4M18 17v2.4"/></svg>',
    kitchen: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="3.4" y="3.6" width="17.2" height="16.8" rx="2"/><path d="M3.4 10.2h17.2"/><path d="M8.4 6.9h.01" stroke-width="2.2"/><path d="M8.4 13.8h.01" stroke-width="2.2"/><path d="M12 13.8h5.2"/></svg>',
    bed: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 19.6V6.4"/><path d="M3 14.4h18v5.2"/><path d="M21 14.4v-2.6a2.6 2.6 0 0 0-2.6-2.6H8.2"/><rect x="4.4" y="9.4" width="4.4" height="3.2" rx="1"/></svg>',
    window: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="3.2" y="4.6" width="17.6" height="12.8" rx="1.8"/><path d="M12 4.6v12.8M3.2 17.4h17.6"/><path d="M6.4 20.6h11.2"/><path d="M7 8.2h.01" stroke-width="2.2"/></svg>',
    layout: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="3.4" y="3.6" width="17.2" height="16.8" rx="2.2"/><path d="M3.4 9.4h17.2M10 9.4v11"/></svg>',
    /* v39.74 — 세부 카테고리 아이콘 */
    cabinet: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="4.4" y="3.2" width="15.2" height="17.6" rx="1.8"/><path d="M12 3.2v17.6"/><path d="M9.4 10.6h1.1M13.5 10.6h1.1"/></svg>',
    counter: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M2.8 9.4h18.4"/><path d="M4.8 9.4V20"/><path d="M19.2 9.4V20"/><path d="M4.8 13.6h14.4v6.4H4.8z"/><path d="M12 13.6V20"/></svg>',
    tile: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="3.2" y="3.2" width="17.6" height="17.6" rx="1.6"/><path d="M3.2 9.2h17.6M3.2 14.8h17.6M9.2 3.2v17.6M14.8 3.2v17.6"/></svg>',
    roller: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="3.6" y="3.6" width="11.2" height="5.2" rx="1.3"/><path d="M14.8 6.2h3.6v3.8h-6.6v2.6"/><rect x="10.6" y="12.4" width="2.6" height="7.4" rx="1.3"/></svg>',
    bulb: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3.2a5.6 5.6 0 0 0-3.2 10.2c.6.4.9 1 .9 1.7v.5h4.6v-.5c0-.7.3-1.3.9-1.7A5.6 5.6 0 0 0 12 3.2z"/><path d="M9.8 18.4h4.4M10.6 20.8h2.8"/></svg>',
    faucet: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3.4c3.2 3.8 5.2 6.2 5.2 8.8a5.2 5.2 0 0 1-10.4 0c0-2.6 2-5 5.2-8.8z"/><path d="M12 10.6v3"/></svg>',
    washer: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="4.4" y="3" width="15.2" height="18" rx="2.4"/><circle cx="12" cy="13.6" r="4.2"/><path d="M8 6.4h.01M10.8 6.4h.01"/></svg>',
    fan: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="2.2"/><path d="M12 9.8c0-3 .6-6.6 3.4-6.6 2.6 0 3.3 4.3-1.2 6.2"/><path d="M14.2 12c3 0 6.6.6 6.6 3.4 0 2.6-4.3 3.3-6.2-1.2"/><path d="M9.8 12c-3 0-6.6-.6-6.6-3.4 0-2.6 4.3-3.3 6.2 1.2"/><path d="M12 14.2c0 3 .6 6.6-3.4 6.6-2.6 0-3.3-4.3 1.2-6.2"/></svg>',
    undo: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3.6 9.4h9.6a5.2 5.2 0 0 1 0 10.4H7.4"/><path d="m7.4 5.4-3.8 4 3.8 4"/></svg>',
    /* v39.78 — 자재 분류 아이콘(1.5px 라인): 마루 · 필름 · 가구표면 · 손잡이 · 줄눈 (v40.14 도료 아이콘 삭제) */
    plank: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="3.2" y="4.2" width="17.6" height="4.6" rx="1.1"/><rect x="3.2" y="10.4" width="17.6" height="4.6" rx="1.1"/><rect x="3.2" y="16.6" width="17.6" height="3.2" rx="1.1"/></svg>',
    film: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="3.4" y="6.2" width="11.8" height="14.2" rx="1.6"/><path d="M7.2 6.2V3.4h13.4v14.2h-3.4"/><path d="M3.4 17.4c1.4 1.8 3.6 1.8 5 0"/></svg>',
    panel: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="3.6" y="3.6" width="16.8" height="16.8" rx="2.1"/><path d="m7.4 16.6 6.2-9.2M11.4 17.4l5.2-7.6"/></svg>',
    handle: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M4.4 8.2h12.2"/><circle cx="4.4" cy="8.2" r="1.7"/><path d="M16.6 8.2v6.6a3.6 3.6 0 0 1-3.6 3.6H9.4"/><circle cx="8.6" cy="18.4" r="1.5"/></svg>',
    grout: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="3.4" y="3.4" width="7.2" height="7.2" rx="1.1"/><rect x="13.4" y="3.4" width="7.2" height="7.2" rx="1.1"/><rect x="3.4" y="13.4" width="7.2" height="7.2" rx="1.1"/><rect x="13.4" y="13.4" width="7.2" height="7.2" rx="1.1"/></svg>',
    /* v40.20 — 스위치 · 콘센트를 조명에서 떼어 낸 분류 아이콘 */
    switch: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="4.2" y="3.2" width="15.6" height="17.6" rx="2.2"/><rect x="9.2" y="7.4" width="5.6" height="9.2" rx="1.4"/><path d="M12 16.6v1.4"/></svg>',
    outlet: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="4.2" y="3.2" width="15.6" height="17.6" rx="2.2"/><circle cx="9.4" cy="9.2" r="1.05"/><circle cx="14.6" cy="9.2" r="1.05"/><path d="M12 13.4v3.2"/></svg>',
    /* v40.34 — 고객 제안서(A4 문서) 아이콘 */
    doc: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M6.6 3.4h7L18.8 8.6v12H6.6z"/><path d="M13.4 3.6v5.2h5.2"/><path d="M9.4 13.2h6M9.4 16.4h4.2"/></svg>',
    /* v39.82 — 자재 찾기 시트 `색상` 탭 */
    palette: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3.4a8.6 8.6 0 0 0 0 17.2c1.2 0 1.9-.8 1.9-1.8 0-.6-.3-1-.6-1.4-.3-.4-.6-.8-.6-1.3 0-1 .8-1.8 1.9-1.8h1.6a4.4 4.4 0 0 0 4.4-4.4c0-3.7-3.9-6.5-8.6-6.5z"/><circle cx="8.2" cy="10.2" r="1.05" fill="currentColor" stroke="none"/><circle cx="12.2" cy="7.4" r="1.05" fill="currentColor" stroke="none"/><circle cx="16.4" cy="9.6" r="1.05" fill="currentColor" stroke="none"/></svg>'
  };
  function fxIco(k, cls){ return '<i class="fxi' + (cls ? ' ' + cls : '') + '" aria-hidden="true">' + (FX_ICO[k] || '') + '</i>'; }
  function fxS(k){ return '<i class="fxi" aria-hidden="true">' + (FX_ICO[k] || '') + '</i>'; }

  /* 지금 고른 구역 범위 — '' 전체 · 'common' 공통 · '__indiv' 개별(공통 제외) */
  function fxScope(){
    var s = state.finSpace;
    if (s === 'common' || s === '__indiv') return s;
    return '';
  }
  function fxScopeName(){
    var s = fxScope();
    return s === 'common' ? '공통' : (s === '__indiv' ? '개별' : '전체');
  }
  function fxStatusOf(x){
    if (x.manual) return 'fixed';
    return x.st;
  }
  /* 이 현장의 모든 항목을 한 줄 목록으로 — 구역 → 그룹 → 항목 순서(저장된 순서 그대로). */
  function fxRows(p){
    var out = [];
    spacesOf(p).forEach(function(sp){
      finSpaceGroups(p, sp).forEach(function(g){
        g.rows.forEach(function(r){
          out.push({
            space: sp, spaceKey: sp.key, spaceKo: sp.ko, group: g.name,
            label: r.label, itemKey: r.k, v: r.v, st: r.st, custom: !!r.custom,
            info: (r.st === 'fixed' && finInfoNeed(r.v)), manual: null
          });
        });
      });
      manualOf(p, sp.key).forEach(function(m){
        out.push({
          space: sp, spaceKey: sp.key, spaceKo: sp.ko, group: '직접 입력',
          label: m.label || '수기 항목', itemKey: m.id, v: m,
          st: m.status === 'todo' ? 'todo' : 'fixed', info: false, manual: m
        });
      });
    });
    return out;
  }
  function fxStats(rows){
    var c = { n: 0, done: 0, info: 0, empty: 0, todo: 0, manual: 0 };
    rows.forEach(function(x){
      c.n++;
      if (x.manual) c.manual++;
      var st = fxStatusOf(x);
      if (st === 'fixed') c.done++;
      else if (st === 'info'){ c.done++; c.info++; }
      else if (st === 'todo') c.todo++;
      else c.empty++;
    });
    return c;
  }
  /* 화면에 보일 줄 — 구역 범위 · 품목 타일 · 상태 필터 · 검색어를 모두 통과한 것만. */
  function fxFiltered(rows){
    var scope = fxScope();
    var item = state.finItem || '';
    var stt = state.finStatus || '';
    var q = String(state.finQ || '').trim().toLowerCase();
    return rows.filter(function(x){
      if (scope === 'common' && x.spaceKey !== 'common') return false;
      if (scope === '__indiv' && x.spaceKey === 'common') return false;
      if (item && x.label !== item) return false;
      var st = fxStatusOf(x);
      if (stt === 'empty' && st !== 'empty' && st !== 'todo') return false;
      if (stt === 'fixed' && st !== 'fixed') return false;
      if (stt === 'info' && st !== 'info') return false;
      if (q){
        var hay = [x.label, x.spaceKo, x.group,
          x.v && finMatName(x.v), x.v && x.v.brand, x.v && x.v.model,
          x.v && x.v.spec, x.v && x.v.colorName, x.v && x.v.categoryLabel
        ].filter(Boolean).join(' ').toLowerCase();
        if (hay.indexOf(q) < 0) return false;
      }
      return true;
    });
  }
  function fxPct(c){ return c.n ? Math.round((c.done / c.n) * 100) : 0; }

  /* 대표 사진 — v39.71 부터 시안용 가로 배너(크림·오크 하이엔드 톤) 한 장을 쓴다. */
  function fxHeroSrc(p){
    return '/img/spaces/hero-banner.jpg';
  }
  /* 공간 카드 사진 — 현장에서 올린 사진이 있으면 그 사진, 없으면 그 공간에 맞는 기본 인테리어. */
  var FX_SPACE_IMG = {
    entry: 'entrance', lbath: 'living-bath', bath: 'living-bath',
    entrance: 'front-room', middle: 'middle-room', small: 'middle-room',
    living: 'living', kitchen: 'kitchen', master: 'master',
    lbalcony: 'living-balcony', mbalcony: 'living-balcony', balcony: 'living-balcony', kbalcony: 'kitchen-balcony'
  };
  function fxSpacePhoto(p, sp){
    var id = (p && p.images) ? p.images[sp.key] : '';
    var custom = id ? matImageSrc(id) : '';
    if (custom) return { src: custom, custom: true };
    var name = FX_SPACE_IMG[sp.key];
    if (!name){
      var t = finKindOfSpace(sp);
      name = t === 'bath' ? 'living-bath' : (t === 'balcony' ? 'living-balcony' : (t === 'room' ? 'front-room' : 'living'));
    }
    return { src: '/img/spaces/' + name + '.jpg', custom: false };
  }
  /* 타일 그림 — 고른 자재 사진 → (이미 받아 둔 카탈로그의) 그 품목 첫 사진 → 빈칸 아이콘. */
  function fxItemThumb(p, rows, label){
    for (var i = 0; i < rows.length; i++){
      var x = rows[i];
      if (x.label !== label || !x.v) continue;
      var s = matImageSrc(x.v.image);
      if (s) return '<img src="' + esc(s) + '" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">';
      if (x.v.color && /^#[0-9a-fA-F]{3,8}$/.test(x.v.color)){
        return '<span class="fx-tc" style="background:' + esc(x.v.color) + '"></span>';
      }
    }
    /* 아직 안 고른 품목 — 분류에 맞는 카탈로그 첫 사진(카탈로그가 이미 메모리에 있을 때만). */
    var base = Array.isArray(state.matBase) ? state.matBase : [];
    if (base.length){
      for (var j = 0; j < rows.length; j++){
        var y = rows[j];
        if (y.label !== label || y.manual) continue;
        var f = finFiltersOf(y.space, y.itemKey).f[0];
        if (!f) break;
        for (var t = 0; t < base.length && t < 6000; t++){
          var m = base[t];
          if (m.category !== f.cat || !m.image) continue;
          if (f.sub && m.subType !== f.sub) continue;
          var src2 = matImageSrc(m.image);
          if (src2) return '<img src="' + esc(src2) + '" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">';
        }
        break;
      }
    }
    return '<span class="fx-tph" aria-hidden="true">' + fxS('pic') + '</span>';
  }
  /* 품목 타일 목록 — 이 현장에 실제로 있는 품목 이름(중복 없이, 나온 순서대로). */
  function fxTileLabels(rows){
    var seen = {}, out = [];
    rows.forEach(function(x){
      if (x.manual) return;
      if (/^제품\s*\d+$/.test(x.label)) return;
      if (seen[x.label]) return;
      seen[x.label] = 1;
      out.push(x.label);
    });
    return out;
  }

  /* ---------- 조각 ---------- */
  function fxHeaderHTML(site){
    var sites = state.sites || [];
    var rows = sites.map(function(s){
      return '<button type="button" class="fx-srow' + (s.id === site.id ? ' on' : '') + '"'
        + ' data-act="fx-pick-site" data-id="' + esc(s.id) + '">'
        + '<b>' + esc(s.name) + '</b><em>' + esc(s.pyeong || '') + '</em>'
        + (s.id === site.id ? '<span class="fx-srow-ck">' + fxS('check') + '</span>' : '')
        + '</button>';
    }).join('');
    var menu = ''
      + '<button type="button" data-act="fin-admin"><span>항목 관리</span><em>공간별 품목 구성</em></button>'
      + '<button type="button" data-act="space-add"><span>공간 추가</span><em>욕실 · 방 · 발코니</em></button>'
      + '<button type="button" data-act="fxv-go" data-to="fxCommon"><span>공통 항목</span><em>여러 공간 함께 적용</em></button>'
      + '<button type="button" data-act="fxv-go" data-to="fxTail"><span>줄눈 · 추가 항목</span><em>케라폭시 · 자재/제품</em></button>'
      + '<button type="button" data-act="prop-open-finish"><span>고객 제안서</span><em>A4 13장</em></button>'
      + '<button type="button" data-act="fin-print"><span>PDF · 인쇄</span><em>마감재 리스트</em></button>';
    return '<header class="fx-head">'
      + '<button type="button" class="fx-hbtn" data-act="go-home" aria-label="홈으로 돌아가기">' + fxS('back') + '</button>'
      + '<button type="button" class="fx-site" data-act="fx-site" aria-expanded="false" aria-label="현장 전환">'
      +   '<b>' + esc(site.name) + '</b>' + fxS('caret')
      + '</button>'
      + '<div class="fx-hact">'
      +   '<button type="button" class="fx-hbtn fx-hbtn-t" data-act="prop-open-finish" aria-label="고객 제안서 보기" title="고객 제안서 보기">'
      +     fxS('doc') + '<b>제안서</b></button>'
      +   '<button type="button" class="fx-hbtn" data-act="push-toggle" aria-label="알림">' + fxS(typeof pushUI !== 'undefined' && pushUI.state === 'on' ? 'bell' : 'bellOff') + '</button>'
      +   '<button type="button" class="fx-hbtn" data-act="fx-menu" aria-label="메뉴">' + fxS('dots') + '</button>'
      + '</div>'
      + '<div class="fx-panel fx-panel-site" id="fxSitePanel" hidden><div class="fx-panel-t">현장 전환</div>' + rows + '</div>'
      + '<div class="fx-panel fx-panel-menu" id="fxMenuPanel" hidden>' + menu + '</div>'
      + '</header>';
  }
  function fxHeroHTML(site, p){
    return '<div class="fx-hero">'
      + '<img src="' + esc(fxHeroSrc(p)) + '" alt="" decoding="async" referrerpolicy="no-referrer">'
      + '<div class="fx-hero-shade" aria-hidden="true"></div>'
      + '<div class="fx-hero-t">'
      +   '<span class="fx-hero-badge">' + esc(site.name) + '</span>'
      +   '<h1>마감재 리스트</h1><p>공간별 자재 선정 · 관리</p>'
      + '</div>'
      + '</div>';
  }
  /* 진행률 — 원형 도넛 + 선택 완료 / 미선택 */
  function fxDonutHTML(pct){
    var r = 15.4, len = 2 * Math.PI * r, left = len * (1 - Math.min(100, Math.max(0, pct)) / 100);
    return '<div class="fx-donut" aria-hidden="true">'
      + '<svg viewBox="0 0 40 40">'
      +   '<circle class="bg" cx="20" cy="20" r="' + r + '"/>'
      +   '<circle class="fg" cx="20" cy="20" r="' + r + '" stroke-dasharray="' + len.toFixed(1) + '" stroke-dashoffset="' + left.toFixed(1) + '" transform="rotate(-90 20 20)"/>'
      + '</svg>'
      + '<b>' + pct + '%</b>'
      + '</div>';
  }
  function fxProgressHTML(c){
    var pct = fxPct(c);
    var left = Math.max(0, c.n - c.done);
    return '<section class="fx-prog">'
      + fxDonutHTML(pct)
      + '<div class="fx-prog-l">'
      +   '<span class="fx-prog-k">마감재 진행률</span>'
      +   '<span class="fx-prog-sub"><b>' + c.done + '</b> / ' + c.n + '개 선택완료</span>'
      + '</div>'
      + '<div class="fx-prog-r">'
      +   '<div class="fx-strow"><i class="fx-dot is-done">' + fxS('check') + '</i><span>선택 완료</span><b>' + c.done + '</b></div>'
      +   '<div class="fx-strow"><i class="fx-dot is-empty">' + fxS('circle') + '</i><span>미선택</span><b>' + left + '</b></div>'
      + '</div>'
      + '</section>';
  }
  /* ---------- 3개 보기 탭 (v40.26 — 자재 선택 · 자재 목록 · 선택 현황. 비교담기 탭은 없앴다) ---------- */
  function fxView(){
    var v = state.finView;
    if (v === 'list' || v === 'all' || v === 'mat') return 'list';
    if (v === 'status') return v;
    return 'pick';
  }
  var FX_TABS = [
    ['pick', '자재 선택', 'layer'],
    ['list', '자재 목록', 'list'],
    ['status', '선택 현황', 'checkCircle']
  ];
  /* v40.36 — 탭 줄 맨 뒤에 `고객제안서` 버튼(대표 지시 #37603). 탭이 아니라 그 현장의 제안서 화면을 여는 버튼이다. */
  function fxTabsHTML(){
    var cur = fxView();
    return '<nav class="fx-tabs" role="group" aria-label="마감재 보기">'
      + FX_TABS.map(function(d){
          var on = cur === d[0];
          return '<button type="button" class="fx-tab' + (on ? ' on' : '') + '"'
            + ' data-act="fxv-tab" data-view="' + d[0] + '" aria-pressed="' + (on ? 'true' : 'false') + '">'
            + '<i class="fxi" aria-hidden="true">' + (FX_ICO[d[2]] || '') + '</i><em>' + d[1] + '</em></button>';
        }).join('')
      + '<button type="button" class="fx-tab fx-tab-doc" data-act="prop-open-finish" aria-label="고객 제안서 열기">'
      +   '<i class="fxi" aria-hidden="true">' + (FX_ICO.doc || '') + '</i><em>고객제안서</em></button>'
      + '</nav>';
  }
  function fxTilesHTML(p, rows){
    var labels = fxTileLabels(rows);
    var cur = state.finItem || '';
    var html = '<div class="fx-tiles" role="group" aria-label="품목">'
      + '<button type="button" class="fx-tile' + (!cur ? ' on' : '') + '" data-act="fx-item" data-item="">'
      +   '<span class="fx-tsq all">' + fxS('layer') + '</span><em>전체</em></button>';
    labels.forEach(function(lb){
      html += '<button type="button" class="fx-tile' + (cur === lb ? ' on' : '') + '" data-act="fx-item" data-item="' + esc(lb) + '">'
        + '<span class="fx-tsq">' + fxItemThumb(p, rows, lb) + '</span><em>' + esc(lb) + '</em></button>';
    });
    return html + '</div>';
  }
  function fxStatusRowHTML(){
    if (!state.finFilterOpen) return '';
    var cur = state.finStatus || '';
    var defs = [['', '전체'], ['empty', '미선택'], ['fixed', '선택 완료']];
    return '<div class="fx-frow" role="group" aria-label="상태 필터">'
      + defs.map(function(d){
          return '<button type="button" class="fx-fchip' + (cur === d[0] ? ' on' : '') + '" data-act="fx-st" data-st="' + d[0] + '">' + d[1] + '</button>';
        }).join('')
      + '</div>';
  }
  function fxSearchRowHTML(){
    if (!state.finSearch) return '';
    return '<div class="fx-srow-wrap"><label class="fx-search">'
      + '<i aria-hidden="true">' + fxS('search') + '</i>'
      + '<input id="fxQ" type="search" data-act="fin-q" value="' + esc(state.finQ || '') + '"'
      + ' placeholder="제품명 · 브랜드 · 모델로 찾기" autocomplete="off" enterkeyhint="search" aria-label="마감재 검색">'
      + (state.finQ ? '<button type="button" class="fx-sx" data-act="fx-q-clear" aria-label="검색어 지우기" title="검색어 지우기">' + fxS('x') + '</button>' : '')
      + '</label></div>';
  }
  function fxChip(st){
    if (st === 'fixed') return '<span class="fx-chip is-done">' + fxS('check') + '선택 완료</span>';
    if (st === 'todo') return '<span class="fx-chip is-todo">' + fxS('circle') + '미정</span>';
    return '<span class="fx-chip is-empty">' + fxS('circle') + '미선택</span>';
  }
  function fxCommonChip(p, spaceKey, itemKey){
    var item = commonLinkedItem(p, spaceKey, itemKey);
    if (!item || item.active === false) return '';
    var st = commonSlotState(p, item, spaceKey);
    if (st === 'linked') return '<span class="fx-chip is-common">공통 적용</span>';
    if (st === 'custom') return '<span class="fx-chip is-own">개별</span>';
    return '';
  }
  function fxCardHTML(x, p){
    var v = x.v, sp = x.space;
    var st = fxStatusOf(x);
    var spaceChip = (x.spaceKey !== 'common') ? '<span class="fx-tag sp">' + esc(x.spaceKo) + '</span>' : '';
    if (x.manual){
      var m = x.manual;
      var mTitle = manualTitle(m) || x.label;
      var mMeta = [m.model, m.spec, m.memo].filter(Boolean).join(' · ') || '직접 입력';
      var mThumb = (m.image || m.color) ? matSwatchHTML(m, 'fx-sw') : '<span class="fx-sw fx-sw-ph">' + fxS('pen') + '</span>';
      var mOpen = state.fxMMenu === m.id;
      return '<div class="fx-cwrap' + (mOpen ? ' open' : '') + '">'
        + '<button type="button" class="fx-card" data-act="manual-open" data-space="' + esc(x.spaceKey) + '" data-id="' + esc(m.id) + '">'
        +   mThumb
        +   '<span class="fx-cb">'
        +     '<span class="fx-ctop"><span class="fx-tag">' + esc(x.label) + '</span>' + spaceChip + '</span>'
        +     '<b class="fx-title">' + esc(mTitle) + '</b>'
        +     '<small class="fx-meta">' + esc(specShort(mMeta)) + '</small>'
        +     '<span class="fx-chips"><span class="fx-chip is-manual">' + fxS('pen') + '직접 입력</span></span>'
        +   '</span>'
        + '</button>'
        + '<button type="button" class="fx-more' + (mOpen ? ' on' : '') + '" data-act="fx-mmenu" data-id="' + esc(m.id) + '"'
        +   ' aria-label="' + esc(x.label) + ' 수기 항목 편집" aria-expanded="' + (mOpen ? 'true' : 'false') + '">⋯</button>'
        + (mOpen
            ? '<div class="fx-m2">'
              + '<button type="button" data-act="manual-open" data-space="' + esc(x.spaceKey) + '" data-id="' + esc(m.id) + '">수정하기</button>'
              + '<button type="button" class="del" data-act="manual-del-row" data-space="' + esc(x.spaceKey) + '" data-id="' + esc(m.id) + '">삭제</button>'
              + '</div>'
            : '')
        + '</div>';
    }
    var title = v ? (finMatName(v) || v.model || x.label) : x.label;
    var metaParts = v
      ? [v.model, v.colorName, v.spec].filter(Boolean).map(function(s){ return String(s); })
      : [];
    if (v && !metaParts.length && v.brand) metaParts = [v.brand, v.categoryLabel].filter(Boolean);
    if (v){
      /* 제품명에 이미 들어 있는 말(모델명 = 제품명)은 한 번만 보여 준다. */
      metaParts = metaParts.filter(function(t){ return String(title).toLowerCase().indexOf(String(t).toLowerCase()) < 0; });
    }
    var meta = v
      ? (metaParts.slice(0, 2).join(' · ') || [v.categoryLabel, v.spec ? specShort(v.spec) : ''].filter(Boolean).join(' · ') || v.brand || '선택됨')
      : '아직 고르지 않았어요';
    var thumb = v
      ? matSwatchHTML(v, 'fx-sw')
      : '<span class="fx-sw fx-sw-ph">' + fxS('pic') + '</span>';
    var key = x.spaceKey + '.' + x.itemKey;
    var open = state.slotMenu === key;
    var menu = open
      ? '<div class="fx-m2">'
        + '<button type="button" data-act="slot-rename" data-space="' + esc(x.spaceKey) + '" data-item="' + esc(x.itemKey) + '">이름 바꾸기</button>'
        + (v ? '<button type="button" data-act="fin-multi" data-space="' + esc(x.spaceKey) + '" data-item="' + esc(x.itemKey) + '">다른 항목에도 넣기</button>' : '')
        + '<button type="button" class="del" data-act="slot-del" data-space="' + esc(x.spaceKey) + '" data-item="' + esc(x.itemKey) + '">이 항목 숨기기</button>'
        + '</div>'
      : '';
    return '<div class="fx-cwrap' + (open ? ' open' : '') + '">'
      + '<button type="button" class="fx-card' + (!v ? ' is-empty' : '') + '" data-row="' + esc(key) + '"'
      +   ' data-act="mat-open" data-space="' + esc(x.spaceKey) + '" data-item="' + esc(x.itemKey) + '">'
      +   thumb
      +   '<span class="fx-cb">'
      +     '<span class="fx-ctop">' + ((x.label !== title) ? '<span class="fx-tag">' + esc(x.label) + '</span>' : '') + spaceChip + '</span>'
      +     '<b class="fx-title' + (!v ? ' dim' : '') + '">' + esc(title) + '</b>'
      +     '<small class="fx-meta">' + esc(specShort(meta)) + '</small>'
      +     '<span class="fx-chips">' + fxChip(fxStatusOf(x)) + fxCommonChip(p, x.spaceKey, x.itemKey) + '</span>'
      +   '</span>'
      + '</button>'
      + '<button type="button" class="fx-more' + (open ? ' on' : '') + '" data-act="slot-menu" data-space="' + esc(x.spaceKey) + '" data-item="' + esc(x.itemKey) + '"'
      +   ' aria-label="' + esc(x.label) + ' 항목 편집" aria-expanded="' + (open ? 'true' : 'false') + '">⋯</button>'
      + menu
      + '</div>';
  }
  /* 목록 본문 — 구역(공통 → 현장 순서) 안에서 그룹별로 접고 펼친다. */
  function fxListHTML(p, rows, shown){
    var scope = fxScope();
    var html = '';
    var totalShown = shown.length;
    spacesOf(p).forEach(function(sp){
      if (state.finDetail && sp.key !== state.finDetail) return;
      if (scope === 'common' && sp.key !== 'common') return;
      if (scope === '__indiv' && sp.key === 'common') return;
      var groups = finSpaceGroups(p, sp);
      var blocks = '';
      groups.forEach(function(g){
        var list = shown.filter(function(x){ return !x.manual && x.spaceKey === sp.key && x.group === g.name; });
        if (!list.length) return;
        var gk = sp.key + '|' + g.name;
        var open = state.finClosed[gk] !== true;
        var gname = (sp.key === 'common') ? g.name : (sp.ko + ' · ' + g.name);
        var cards = list.map(function(x){ return fxCardHTML(x, p); }).join('');
        /* 한 줄짜리 묶음은 머리 없이 카드만 — 접었다 펼 것이 없어 머리만 늘어놓으면 목록이 길어지기만 한다. */
        if (list.length < 2){ blocks += cards; return; }
        blocks += '<div class="fx-grp' + (open ? '' : ' closed') + '">'
          + '<button type="button" class="fx-grp-h" data-act="fin-group" data-space="' + esc(sp.key) + '" data-group="' + esc(g.name) + '" aria-expanded="' + (open ? 'true' : 'false') + '">'
          +   '<span class="fx-grp-n">' + esc(gname) + '</span>'
          +   '<span class="fx-grp-s">선택 <b>' + g.done + '</b> / ' + g.n
          +     (g.todo ? ' · <em class="t">미정 ' + g.todo + '</em>' : '')
          +     (g.empty ? ' · <em class="e">미선택 ' + g.empty + '</em>' : '') + '</span>'
          +   '<i class="fx-grp-c" aria-hidden="true">' + fxS('chev') + '</i>'
          + '</button>'
          + '<div class="fx-grp-b">' + cards + '</div>'
          + '</div>';
      });
      var manuals = shown.filter(function(x){ return x.manual && x.spaceKey === sp.key; });
      if (manuals.length === 1){
        blocks += fxCardHTML(manuals[0], p);
      } else if (manuals.length){
        var mk = sp.key + '|직접 입력';
        var mopen = state.finClosed[mk] !== true;
        blocks += '<div class="fx-grp' + (mopen ? '' : ' closed') + '">'
          + '<button type="button" class="fx-grp-h" data-act="fin-group" data-space="' + esc(sp.key) + '" data-group="직접 입력" aria-expanded="' + (mopen ? 'true' : 'false') + '">'
          +   '<span class="fx-grp-n">' + (sp.key === 'common' ? '직접 입력' : esc(sp.ko) + ' · 직접 입력') + '</span><span class="fx-grp-s">' + manuals.length + '개</span>'
          +   '<i class="fx-grp-c" aria-hidden="true">' + fxS('chev') + '</i>'
          + '</button>'
          + '<div class="fx-grp-b">' + manuals.map(function(x){ return fxCardHTML(x, p); }).join('') + '</div>'
          + '</div>';
      }
      if (!blocks) return;
      html += '<section class="fx-space" id="fx-' + esc(sp.key) + '">' + blocks + '</section>';
    });
    if (!totalShown) html = '<p class="fx-none">조건에 맞는 항목이 없어요.</p>';
    return html;
  }
  /* 목록 + 그 아래 관리 도구 — 검색·필터 때는 목록만, 전체 볼 때는 도구까지 함께 그린다. */
  function fxBelowHTML(p, rows, shown){
    var gs = groutOf(p);
    return fxListHTML(p, rows, shown)
      + ((state.finItem || state.finStatus || state.finQ || state.finDetail) ? ''
          : ('<div id="fxCommon">' + commonCardHTML(p) + '</div>' + fxSpaceToolsHTML(p, rows) + fxTailHTML(p, gs)));
  }
  function fxBarHTML(rows, shown){
    var scope = fxScope();
    var item = state.finItem || '';
    var label = item || fxScopeName();
    var space = fxAddSpaceKey();
    return '<div class="fx-bar">'
      + '<span class="fx-bar-t"><b>' + esc(label) + '</b><span class="fx-bar-n"><em>' + shown.length + '</em>개</span></span>'
      + '<span class="fx-bar-a">'
      +   (rows.length !== shown.length ? '<span class="fx-bar-all">전체 ' + rows.length + '</span>' : '')
      +   '<button type="button" class="fx-ib' + (state.finSearch ? ' on' : '') + '" data-act="fx-search" aria-label="검색" aria-pressed="' + (state.finSearch ? 'true' : 'false') + '">' + fxS('search') + '</button>'
      +   '<button type="button" class="fx-ib' + (state.finStatus ? ' on' : '') + '" data-act="fx-filter" aria-label="상태 필터" aria-pressed="' + (state.finStatus ? 'true' : 'false') + '">' + fxS('filter') + '</button>'
      +   '<button type="button" class="fx-mini' + (state.finByMat === true ? ' on' : '') + '" data-act="fxp-bymat" aria-pressed="' + (state.finByMat === true ? 'true' : 'false') + '">자재별</button>'
      +   '<button type="button" class="fx-mini" data-act="space-add">+ 공간 추가</button>'
      +   '<button type="button" class="fx-add" data-act="fin-add-slot" data-space="' + esc(space) + '">' + fxS('plus') + '항목 추가</button>'
      + '</span>'
      + '</div>'
      + fxSearchRowHTML()
      + '<div id="fxStatusRowSlot">' + fxStatusRowHTML() + '</div>';
  }
  /* `+ 항목 추가`가 들어갈 공간 — 지금 범위에서 첫 공간(공통이 먼저). */
  function fxAddSpaceKey(){
    var p = proposalOf(currentSite());
    var scope = fxScope();
    var spaces = spacesOf(p);
    for (var i = 0; i < spaces.length; i++){
      if (scope === '__indiv' && spaces[i].key === 'common') continue;
      return spaces[i].key;
    }
    return spaces[0] ? spaces[0].key : 'common';
  }

  /* ---------- 아래쪽: 공간 관리 · 공통 항목 · 줄눈 · 추가 항목 ---------- */
  function fxSpaceToolsHTML(p, rows){
    var open = state.finTailOpen === true;
    var spaces = spacesOf(p);
    var body = spaces.map(function(sp){
      var img = p.images[sp.key] ? matImageSrc(p.images[sp.key]) : '';
      var s = finSpaceStat(p, sp);
      return '<div class="fx-sprow' + (sp.key === 'common' ? ' common' : '') + '">'
        + '<span class="fx-spn"><b>' + esc(sp.ko) + '</b><em>' + s.done + '/' + s.n + '</em></span>'
        + '<span class="fx-spacts">'
        +   (sp.key === 'common' ? '' :
              '<button type="button" class="fx-mini" data-act="prop-img" data-space="' + esc(sp.key) + '">' + (img ? '대표사진 변경' : '대표사진') + '</button>')
        +   '<button type="button" class="fx-mini" data-act="fin-add-slot" data-space="' + esc(sp.key) + '">+ 항목</button>'
        +   '<button type="button" class="fx-mini" data-act="manual-open" data-space="' + esc(sp.key) + '">수기</button>'
        +   '<button type="button" class="fx-mini" data-act="fin-collapse" data-space="' + esc(sp.key) + '">접기</button>'
        +   (Array.isArray(p.layout[sp.key]) && p.layout[sp.key].length
              ? '<button type="button" class="fx-mini" data-act="fin-restore" data-space="' + esc(sp.key) + '">복원</button>' : '')
        +   '<button type="button" class="fx-mini fx-mini-more" data-act="space-menu" data-space="' + esc(sp.key) + '" aria-label="' + esc(sp.ko) + ' 구역 편집">⋯</button>'
        +   (img ? '<button type="button" class="fx-mini fx-mini-x" data-act="prop-img-clear" data-space="' + esc(sp.key) + '">사진 지우기</button>' : '')
        + '</span>'
        + (state.spaceMenu === sp.key
            ? '<span class="fx-spmenu">'
              + '<button type="button" data-act="space-rename" data-space="' + esc(sp.key) + '">이름 바꾸기</button>'
              + '<button type="button" data-act="space-up" data-space="' + esc(sp.key) + '">위로</button>'
              + '<button type="button" data-act="space-down" data-space="' + esc(sp.key) + '">아래로</button>'
              + (p && p._undoSpace && p._undoSpace.entry ? '<button type="button" data-act="space-undo" data-space="' + esc(sp.key) + '">삭제한 공간 되돌리기</button>' : '')
              + '<button type="button" class="del" data-act="space-del" data-space="' + esc(sp.key) + '">공간 삭제</button>'
              + '</span>' : '')
        + '</div>';
    }).join('');
    return '<section class="fx-tail" id="fxSpaceTools">'
      + '<button type="button" class="fx-tail-h" data-act="fx-tail" aria-expanded="' + (open ? 'true' : 'false') + '">'
      +   '<span>공간 관리</span><em>' + spaces.length + '곳</em>'
      +   '<i class="fx-grp-c" aria-hidden="true">' + fxS('chev') + '</i>'
      + '</button>'
      + (open ? '<div class="fx-tail-b"><div style="margin-bottom:8px;display:flex;justify-content:flex-end"><button type="button" class="fx-mini" data-act="space-add">+ 공간 추가</button></div>' + body + '</div>' : '')
      + '</section>';
  }
  function fxTailHTML(p, gs){
    var open = state.finTailOpen === true;
    var lists = ['materials', 'products', 'appliances'].map(function(listKey){
      var label = listKey === 'materials' ? '자재' : (listKey === 'products' ? '제품' : '가전');
      var ex = (p.extras && p.extras[listKey]) ? p.extras[listKey] : [];
      return '<div class="fx-ex">'
        + '<div class="fx-ex-h"><b>' + label + '</b><em>' + ex.length + '개</em>'
        +   '<button type="button" class="fx-mini" data-act="mat-extra" data-list="' + listKey + '">+ ' + label + ' 추가</button></div>'
        + (ex.length ? ex.map(function(e){
            return '<div class="fx-exrow">'
              + matSwatchHTML(e, 'fx-sw2')
              + '<span class="fx-exb"><b>' + esc(matTitle(e) || e.model) + '</b>'
              +   '<small>' + esc([e.model, specShort(e.spec)].filter(Boolean).join(' · ') || e.place || '') + '</small></span>'
              + '<button type="button" class="fx-mini" data-act="mat-extra-del" data-list="' + listKey + '" data-id="' + esc(e.id) + '">삭제</button>'
              + '</div>';
          }).join('') : '<p class="fx-ex-none">제안서 뒤쪽 리스트에만 넣을 항목을 여기서 더할 수 있어요.</p>')
        + '</div>';
    }).join('');
    var grout = (gs && gs.length)
      ? gs.map(function(g){
          return '<div class="fx-exrow">'
            + (g.material ? matSwatchHTML(g.material, 'fx-sw2') : '<span class="fx-sw2 fx-sw-ph">' + fxS('circle') + '</span>')
            + '<span class="fx-exb"><b>' + esc(g.place || '적용 위치 미정') + '</b>'
            +   '<small>' + esc(g.material ? (matTitle(g.material) || g.material.model) : (g.criteria || '눌러서 색·자재 고르기')) + '</small></span>'
            + '<button type="button" class="fx-mini" data-act="mat-open" data-mode="grout" data-grout="' + esc(g.id) + '">고르기</button>'
            + '<button type="button" class="fx-mini" data-act="grout-del" data-id="' + esc(g.id) + '">삭제</button>'
            + '</div>';
        }).join('')
      : '<p class="fx-ex-none">아직 줄눈 항목이 없어요. 적용 위치와 색을 적어 두세요.</p>';
    return '<section class="fx-tail" id="fxTail">'
      + '<button type="button" class="fx-tail-h" data-act="fx-tail" aria-expanded="' + (open ? 'true' : 'false') + '">'
      +   '<span>줄눈 · 추가 항목</span><em>줄눈 ' + ((gs || []).length) + ' · 항목 ' + fxExtraCount(p) + '</em>'
      +   '<i class="fx-grp-c" aria-hidden="true">' + fxS('chev') + '</i>'
      + '</button>'
      + (open
          ? '<div class="fx-tail-b">'
            + '<div class="fx-ex"><div class="fx-ex-h"><b>줄눈 · 케라폭시</b><em>' + (gs || []).length + '곳</em>'
            +   '<button type="button" class="fx-mini" data-act="grout-add">+ 줄눈 항목</button></div>' + grout + '</div>'
            + lists
            + '</div>'
          : '')
      + '</section>';
  }
  function fxExtraCount(p){
    var n = 0;
    ['materials', 'products', 'appliances'].forEach(function(k){
      n += (p.extras && Array.isArray(p.extras[k])) ? p.extras[k].length : 0;
    });
    return n;
  }
  function specShort(s){
    s = String(s || '');
    return s.length > 26 ? s.slice(0, 25) + '…' : s;
  }

  /* ================= v39.71 — 공간별 시안 ================= */

  /* ---------- 최근 선택한 마감재 (이 기기 기준) ---------- */
  var FX_RECENT_KEY = 'hhauz:finish:recent:';
  function fxRecentStore(){
    try {
      var a = JSON.parse(localStorage.getItem(FX_RECENT_KEY + (state.currentId || '')) || '[]');
      return Array.isArray(a) ? a.filter(function(x){ return typeof x === 'string'; }) : [];
    } catch(e){ return []; }
  }
  function fxRecentPush(spaceKey, itemKey){
    var key = spaceKey + '.' + itemKey;
    var list = fxRecentStore().filter(function(x){ return x !== key; });
    list.unshift(key);
    try { localStorage.setItem(FX_RECENT_KEY + (state.currentId || ''), JSON.stringify(list.slice(0, 12))); } catch(e){}
  }
  function fxRecentRows(p, rows, max){
    var byKey = {};
    rows.forEach(function(x){ byKey[x.spaceKey + '.' + x.itemKey] = x; });
    var out = [], seen = {};
    fxRecentStore().forEach(function(k){
      var x = byKey[k];
      if (x && x.v && !seen[k]){ seen[k] = 1; out.push(x); }
    });
    /* 이 기기에 기록이 없으면 — 슬롯에 담긴 순서의 뒤쪽(최근)부터 채운다. */
    for (var i = rows.length - 1; i >= 0; i--){
      var x = rows[i], k2 = x.spaceKey + '.' + x.itemKey;
      if (!x.v || seen[k2]) continue;
      seen[k2] = 1; out.push(x);
    }
    return out.slice(0, max || 10);
  }
  function fxRecentHTML(p, rows){
    var list = fxRecentRows(p, rows, 10);
    if (!list.length) return '';
    var cards = list.map(function(x){
      var v = x.v;
      var title = finMatName(v) || v.model || x.label;
      return '<button type="button" class="fx-rc" data-act="mat-open" data-space="' + esc(x.spaceKey) + '" data-item="' + esc(x.itemKey) + '">'
        + '<span class="fx-rc-ph">' + matSwatchHTML(v, 'fx-thumb') + '</span>'
        + '<span class="fx-rc-b"><b>' + esc(specShort(title)) + '</b>'
        + '<em>' + esc(x.label) + ' · ' + esc(x.spaceKo) + '</em></span>'
        + '</button>';
    }).join('');
    return '<section class="fx-recent">'
      + '<div class="fx-recent-h"><b>최근 선택한 마감재</b>'
      +   '<button type="button" class="fx-recent-more" data-act="fxv-tab" data-view="list">더보기' + fxS('chev') + '</button></div>'
      + '<div class="fx-recent-r">' + cards + '</div>'
      + '</section>';
  }

  /* ---------- 공간별 3열 카드 ---------- */
  function fxSpaceCardHTML(p, sp){
    var s = finSpaceStat(p, sp);
    var pct = s.n ? Math.round((s.done / s.n) * 100) : 0;
    var ph = fxSpacePhoto(p, sp);
    /* v39.80 — 카드를 350~400ms 꾹 누르면 끌어서 공간 순서를 바꾼다(data-space 가 그 카드의 키). */
    return '<div class="fx-spc" data-space="' + esc(sp.key) + '">'
      + '<button type="button" class="fx-spc-main" data-act="fxv-open" data-space="' + esc(sp.key) + '">'
      +   '<span class="fx-spc-ph"><img src="' + esc(ph.src) + '" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer"></span>'
      +   '<span class="fx-spc-b">'
      +     '<span class="fx-spc-t"><b>' + esc(sp.ko) + '</b><i class="fx-spc-go" aria-hidden="true">' + fxS('chev') + '</i></span>'
      +     '<span class="fx-spc-c">' + s.done + ' / ' + s.n + '개</span>'
      +     '<span class="fx-spc-bot"><span class="fx-spc-bar"><span style="width:' + pct + '%"></span></span><em>' + pct + '%</em></span>'
      +   '</span>'
      + '</button>'
      + (typeof sdmCardBtnHTML === 'function' ? sdmCardBtnHTML(currentSite(), sp) : '')
      + '<button type="button" class="fx-spc-cam" data-act="prop-img" data-space="' + esc(sp.key) + '" aria-label="' + esc(sp.ko) + ' 공간 사진 바꾸기">' + fxS('camera') + '</button>'
      + '</div>';
  }
  /* v39.80 — 공간 카드를 끌어 놓은 순서를 그대로 저장한다.
     순서는 제안서·마감재 목록·공간 상세 스트립이 함께 쓰는 p.spaces 배열 순서다. */
  function fxReorderSpaces(keys){
    var site = currentSite();
    if (!site || !state.canEdit || !Array.isArray(keys) || !keys.length) return;
    var p = proposalOf(site);
    var list = materializeSpaces(p).slice();
    var by = {};
    for (var i = 0; i < list.length; i++) by[list[i].k] = list[i];
    var next = [];
    keys.forEach(function(k){ if (by[k]){ next.push(by[k]); delete by[k]; } });
    Object.keys(by).forEach(function(k){ next.push(by[k]); });
    if (next.length !== list.length) return;
    p.spaces = next;
    saveProposal(p, '공간 순서를 저장했어요');
    render();
  }

  function fxSpaceGridHTML(p){
    var spaces = spacesOf(p);
    var off = state.finProgOn === false;
    return '<section class="fx-sec">'
      + '<h2 class="fx-sec-t">공간별 마감재 <em>(총 ' + spaces.length + '개 공간)</em></h2>'
      + '<div class="fx-sec-a">'
      +   '<button type="button" class="fx-progt' + (off ? '' : ' on') + '" data-act="fxv-prog" aria-pressed="' + (off ? 'false' : 'true') + '"><span>진행률 보기</span><i aria-hidden="true"></i></button>'
      +   '<button type="button" class="fx-sec-add" data-act="space-add">+ 공간 추가</button>'
      + '</div>'
      + '</section>'
      + '<div class="fx-grid9' + (off ? ' no-prog' : '') + '">'
      +   spaces.map(function(sp){ return fxSpaceCardHTML(p, sp); }).join('')
      + '</div>';
  }

  /* ================= v39.74 — 공간 상세 2단 시안 =================
     시안: 탭 아래 공간 가로 썸네일 스트립 → 공간 히어로(대표 사진 + 그라데이션) →
     왼쪽 세부 카테고리 + 선택 현황 도넛 / 오른쪽 자재 스펙 카드.
     카테고리는 그 공간의 실제 그룹(finSpaceGroups)에서 나오므로 현관·주방·욕실·방마다
     이름·개수·아이콘이 그 공간에 맞게 바뀐다. 아이콘은 전부 1.5px 라인 SVG. */

  /* 공간 성격에 맞는 아이콘 — 현관=문 · 욕실=욕조 · 주방=주방가구 · 거실=소파 ·
     방(안방·입구방·중간방)=침대 · 발코니=창. 추가한 공간은 템플릿 종류를 따른다. */
  var FX_KIND_ICO = { entry: 'door', bath: 'tub', kitchen: 'kitchen', living: 'sofa',
    master: 'bed', room: 'bed', balcony: 'window', blank: 'layout', common: 'layout' };
  var FX_KEY_ICO = { entry: 'door', lbath: 'tub', bath: 'tub', mbath: 'tub',
    living: 'sofa', kitchen: 'kitchen', master: 'bed', entrance: 'bed', middle: 'bed', small: 'bed',
    lbalcony: 'window', kbalcony: 'window', mbalcony: 'window', balcony: 'window' };
  function fxSpaceIcoKey(sp){
    if (!sp) return 'layout';
    if (sp.key === 'common') return 'layout';
    if (sp.template && FX_KIND_ICO[FIN_TEMPLATE_KIND[sp.template]]) return FX_KIND_ICO[FIN_TEMPLATE_KIND[sp.template]] || 'layout';
    if (FX_KEY_ICO[sp.key]) return FX_KEY_ICO[sp.key];
    var k = FX_KIND_ICO[finKindOfSpace(sp)];
    return k || 'layout';
  }
  function fxSpaceIco(sp, cls){
    return '<i class="fxi' + (cls ? ' ' + cls : '') + '" aria-hidden="true">' + (FX_ICO[fxSpaceIcoKey(sp)] || '') + '</i>';
  }
  /* 세부 카테고리 아이콘 — 이름의 낱말로 고른다(가구·상판·타일·벽마감·문·조명·설비·가전). */
  var FX_CAT_RULES = [
    /* v40.43 — `필름`(시트지)은 `도배` 롤러와 다른 아이콘으로. 이름에 `필름`이 있으면 먼저 잡는다. */
    [/필름/, 'film'],
    /* v40.35 — 도어락·인터폰 · 몰딩·데코몰딩은 다른 낱말(장·도어)보다 먼저 잡는다. */
    [/도어락|인터폰/, 'door'],
    [/몰딩|걸레받이|데코/, 'plank'],
    [/가구|수납|붙박이|드레스|화장|책상|책장|시스템|키큰|싱크대|도어|장/, 'cabinet'],
    [/^유리·거울$/, 'panel'],
    [/상판|대리석|칸스톤|세라믹/, 'counter'],
    [/타일|바닥|마루/, 'tile'],
    [/벽|도배|벽지|필름|마감|도장|페인트|탄성|천장/, 'roller'],
    [/문|창호|중문|문틀|문짝|손잡이|보안/, 'door'],
    [/조명|전기|스위치|콘센트|간접/, 'bulb'],
    [/환기|배수|환풍|배관/, 'fan'],
    [/도기|수전|설비|양변기|세면|샤워|욕조|거울|파티션|액세서리/, 'faucet'],
    [/가전|제품|후드|인덕션|건조대|에어컨/, 'washer'],
    [/직접/, 'pen']
  ];
  function fxCatIco(name, cls){
    var key = 'layout';
    var s = String(name || '');
    for (var i = 0; i < FX_CAT_RULES.length; i++){ if (FX_CAT_RULES[i][0].test(s)){ key = FX_CAT_RULES[i][1]; break; } }
    return '<i class="fxi' + (cls ? ' ' + cls : '') + '" aria-hidden="true">' + (FX_ICO[key] || '') + '</i>';
  }
  function fxNum(i){ return i < 12 ? '①②③④⑤⑥⑦⑧⑨⑩⑪⑫'.charAt(i) : String(i + 1); }

  /* 공간 안의 세부 카테고리 — 그 공간의 실제 그룹 + 수기 항목 묶음. */
  function fxCatGroups(p, sp){
    var out = finSpaceGroups(p, sp).map(function(g){
      return { name: g.name, rows: g.rows, n: g.n, done: g.done, todo: g.todo, empty: g.empty, manual: false };
    });
    var ms = manualOf(p, sp.key);
    if (ms.length) out.push({ name: '직접 입력', rows: [], n: ms.length, done: ms.length, todo: 0, empty: 0, manual: true, list: ms });
    return out;
  }
  function fxCatOf(p, sp, groups){
    var want = state.finCat || '';
    for (var i = 0; i < groups.length; i++) if (groups[i].name === want) return i;
    return 0;
  }

  /* 상단 공간 전환 스트립 — 각 공간의 대표 사진(올린 사진 → 기본 이미지)을 그대로 쓴다. */
  function fxStripHTML(p, curKey){
    var spaces = spacesOf(p);
    var tiles = spaces.map(function(sp){
      var ph = fxSpacePhoto(p, sp);
      return '<button type="button" class="fx-st' + (sp.key === curKey ? ' on' : '') + '"'
        + ' data-act="fxv-open" data-space="' + esc(sp.key) + '" aria-pressed="' + (sp.key === curKey ? 'true' : 'false') + '"'
        + ' aria-label="' + esc(sp.ko) + ' 공간 열기">'
        + '<span class="fx-st-ph"><img src="' + esc(ph.src) + '" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer"><i>' + esc(sp.ko) + '</i></span>'
        + '</button>';
    }).join('');
    return '<div class="fx-strip" id="fxStrip" role="group" aria-label="공간 전환">' + tiles
      + '<button type="button" class="fx-st fx-st-add" data-act="space-add" aria-label="공간 추가">'
      +   '<span class="fx-st-ph is-add">' + fxS('plus') + '<b>공간 추가</b></span></button>'
      + '</div>';
  }

  /* 히어로 — 그 공간의 대표 사진 + 다크 그라데이션 + 아이콘·제목·설명·진행률. */
  function fxHero2HTML(p, sp, s, pct, ph){
    return '<div class="fx-sdh">'
      + '<img src="' + esc(ph.src) + '" alt="" decoding="async" referrerpolicy="no-referrer">'
      + '<span class="fx-sdh-sh" aria-hidden="true"></span>'
      + '<div class="fx-sdh-acts">'
      +   (typeof sdmHeroBtnHTML === 'function' ? sdmHeroBtnHTML(currentSite(), sp) : '')
      +   '<button type="button" data-act="prop-img" data-space="' + esc(sp.key) + '" aria-label="' + esc(sp.ko) + ' 대표 사진 바꾸기">' + fxS('camera') + (ph.custom ? '사진 변경' : '공간 사진') + '</button>'
      +   (ph.custom ? '<button type="button" data-act="prop-img-clear" data-space="' + esc(sp.key) + '" aria-label="기본 사진으로">' + fxS('undo') + '기본으로</button>' : '')
      +   '<button type="button" class="fx-sdh-dots" data-act="space-menu" data-space="' + esc(sp.key) + '" aria-label="공간 이름·삭제" aria-expanded="' + (state.spaceMenu === sp.key ? 'true' : 'false') + '">' + fxS('dots') + '</button>'
      + '</div>'
      + (state.spaceMenu === sp.key
          ? '<div class="fx-sdh-menu">'
            + '<button type="button" data-act="space-rename" data-space="' + esc(sp.key) + '">이름 바꾸기</button>'
            + '<button type="button" class="del" data-act="space-del" data-space="' + esc(sp.key) + '">공간 삭제</button>'
            + '</div>' : '')
      + '<div class="fx-sdh-t">'
      +   '<span class="fx-sdh-ic">' + fxSpaceIco(sp) + '</span>'
      +   '<b>' + esc(sp.ko) + ' 마감재 관리</b>'
      +   '<p>' + esc(sp.ko) + ' 공간의 모든 마감재를 선택하고 관리합니다.</p>'
      +   '<span class="fx-sdh-n">전체 ' + s.n + '개 항목 중 <b>' + s.done + '</b>개 선택 완료</span>'
      +   (typeof sdmStaleNoteHTML === 'function' ? sdmStaleNoteHTML(currentSite(), sp) : '')
      +   '<div class="fx-sdh-bar"><i><span style="width:' + pct + '%"></span></i><em>' + pct + '%</em></div>'
      + '</div>'
      + '</div>';
  }

  /* 왼쪽 — 세부 카테고리 카드 + 선택 현황 도넛. */
  function fxCatListHTML(p, sp, groups, active){
    var edit = state.fxCatEdit === true;
    var cards = groups.map(function(g, i){
      var on = i === active;
      var pct = g.n ? Math.round((g.done / g.n) * 100) : 0;
      var sub = g.manual
        ? g.list.map(function(m){ return manualTitle(m) || m.label; }).filter(Boolean).join(' · ')
        : (g.rows || []).map(function(r){ return r.label; }).filter(Boolean).join(' · ');
      var main = '<button type="button" class="fx-cat-main" data-act="fxv-cat" data-cat="' + esc(g.name) + '"'
        + ' aria-pressed="' + (on ? 'true' : 'false') + '">'
        + '<span class="fx-cat-ic">' + fxCatIco(g.name) + '</span>'
        + '<span class="fx-cat-b">'
        +   '<b class="fx-cat-t">' + fxNum(i) + ' ' + esc(g.name) + '</b>'
        +   '<em class="fx-cat-s">' + esc(specShort(sub || '항목 없음')) + '</em>'
        +   '<span class="fx-cat-c"><i><span style="width:' + pct + '%"></span></i>' + g.done + ' / ' + g.n + ' 완료</span>'
        + '</span>'
      + '</button>';
      if (!edit) return '<div class="fx-cat' + (on ? ' on' : '') + '">' + main + '</div>';
      /* 현장에서 직접 더한 항목 묶음(직접 추가)·수기 항목은 카테고리 자체를 바꿀 수 없다. */
      if (g.name === '직접 추가' || g.name === '직접 입력'){
        return '<div class="fx-cat' + (on ? ' on' : '') + '">' + main + '</div>';
      }
      return '<div class="fx-cat' + (on ? ' on' : '') + ' is-edit">' + main
        + '<span class="fx-cat-ed">'
        +   '<button type="button" data-act="fxv-cat-rename" data-cat="' + esc(g.name) + '">이름</button>'
        +   '<button type="button" class="del" data-act="fxv-cat-del" data-cat="' + esc(g.name) + '" data-n="' + g.n + '">삭제</button>'
        + '</span></div>';
    }).join('');
    if (!groups.length){
      cards += '<p class="fx-cat-none">아직 세부 카테고리가 없어요.<br>오른쪽 위 <b>+ 항목</b>으로 시작하세요.</p>';
    }
    return '<div class="fx-cats">' + cards + '</div>'
      + '<div class="fx-catbar">'
      /* v39.77 — `+ 카테고리`를 `+ 공간 추가`로. 누르면 공간 추가 모달이 바로 열려 새 공간을 만든다. */
      +   '<button type="button" class="fx-catadd" data-act="space-add">' + fxS('plus') + '공간 추가</button>'
      +   '<button type="button" class="fx-catedit' + (edit ? ' on' : '') + '" data-act="fxv-cat-edit" aria-pressed="' + (edit ? 'true' : 'false') + '">' + (edit ? '완료' : '편집') + '</button>'
      + '</div>';
  }
  function fxSumHTML(sp, s, pct){
    function row(cls, ico, label, n){
      return '<span class="fx-sum-r"><i class="' + cls + '">' + ico + '</i><em>' + label + '</em><b>' + n + '</b></span>';
    }
    return '<section class="fx-sum">'
      + '<div class="fx-sum-h"><b>' + esc(sp.ko) + ' 선택 현황</b></div>'
      + '<div class="fx-sum-b">'
      +   fxDonutHTML(pct)
      +   '<div class="fx-sum-rows">'
      +     row('is-done', fxS('check'), '선택 완료', s.done)
      +     row('is-off', '', '미선택', Math.max(0, s.n - s.done))
      +     row('is-all', '', '전체 항목', s.n)
      +   '</div>'
      + '</div>'
      + '</section>';
  }

  /* 오른쪽 — 선택한 카테고리의 자재 스펙 카드. */
  function fxColorText(v){
    if (!v) return '';
    var c = String(v.color || '');
    if (c && !/^#[0-9a-fA-F]{3,8}$/.test(c)) return c;
    if (v.colorName) return v.colorName;
    var full = v.materialId ? matById(v.materialId) : null;
    if (full && full.colorName) return full.colorName;
    return c;                                  /* 16진수는 그대로 보여 준다 */
  }
  function fxSpecRows(x){
    var v = x.v;
    if (!v) return [['브랜드', ''], ['모델', ''], ['색상', ''], ['재질·규격', '']];
    return [
      ['브랜드', String(v.brand || '')],
      ['모델', String(v.model || '')],
      ['색상', String(fxColorText(v) || '')],
      ['재질·규격', String(v.spec || v.categoryLabel || '')]
    ];
  }
  function fxSpecKey(x){ return x.spaceKey + '.' + x.itemKey; }
  function fxSpecFormHTML(x){
    var v = x.v || {};
    function f(name, label, val, ph){
      return '<label class="fx-spec-f"><span>' + label + '</span>'
        + '<input name="' + name + '" value="' + esc(val || '') + '" placeholder="' + esc(ph || '') + '" maxlength="60" autocomplete="off"></label>';
    }
    return '<div class="fx-spec-form" data-key="' + esc(fxSpecKey(x)) + '">'
      + '<b class="fx-spec-ft">' + esc(x.label) + ' 스펙 <em>이 현장에만 저장됩니다</em></b>'
      + f('brand', '브랜드', v.brand, '예: LX하우시스')
      + f('model', '모델', v.model, '예: 베니프 클래식')
      + f('color', '색상', fxColorText(v), '예: 메트 아이보리')
      + f('spec', '재질·규격', v.spec, '예: PET 무광 · 18T')
      + '<div class="fx-spec-fa">'
      +   '<button type="button" class="primary" data-act="fxv-spec-save" data-space="' + esc(x.spaceKey) + '" data-item="' + esc(x.itemKey) + '">저장</button>'
      +   '<button type="button" data-act="fxv-spec" data-space="' + esc(x.spaceKey) + '" data-item="' + esc(x.itemKey) + '">취소</button>'
      + '</div></div>';
  }
  function fxSpecCardHTML(x, p){
    var key = fxSpecKey(x);
    if (state.fxSpec === key) return '<div class="fx-specw">' + fxSpecFormHTML(x) + '</div>';
    var v = x.v;
    var st = fxStatusOf(x);
    var badge = st === 'fixed'
      ? '<span class="fx-bd on">' + fxS('check') + '선택 완료</span>'
      : (st === 'todo' ? '<span class="fx-bd">' + fxS('circle') + '미정</span>' : '<span class="fx-bd">' + fxS('circle') + '미선택</span>');
    /* 시안대로 카드 제목은 `항목명`(신발장·현관 수납장 …). 제품명·브랜드는 아래 스펙 줄이 보여 준다. */
    var title = x.label;
    var thumb = v
      ? matSwatchHTML(v, 'fx-sp2-ph')
      : '<span class="fx-sp2-ph fx-sp2-empty">' + fxS('pic') + '</span>';
    var rows = fxSpecRows(x).map(function(r){
      var dot = (r[0] === '색상' && /^#[0-9a-fA-F]{3,8}$/.test(String(r[1] || '')))
        ? '<i class="fx-col" style="background:' + esc(r[1]) + '"></i>' : '';
      return '<span class="fx-spec-r"><i>' + r[0] + '</i><em>' + dot + esc(r[1] || '—') + '</em></span>';
    }).join('');
    var common = fxCommonChip(p, x.spaceKey, x.itemKey);
    return '<div class="fx-specw">'
      + '<button type="button" class="fx-sp2' + (v ? '' : ' is-empty') + '" data-row="' + esc(key) + '"'
      +   ' data-act="mat-open" data-space="' + esc(x.spaceKey) + '" data-item="' + esc(x.itemKey) + '">'
      +   thumb
      +   '<span class="fx-sp2-b">'
      +     '<span class="fx-sp2-t"><b>' + esc(title) + '</b>' + badge + '</span>'
      +     '<span class="fx-sp2-tb">' + rows + '</span>'
      /* v40.01 — 아직 안 고른 항목은 빈 스펙 네 줄(—) 대신 한 줄 안내(CSS 가 빈 줄을 숨김). */
      +     (v ? '' : '<span class="fx-sp2-hint">아직 고르지 않았어요 · 눌러서 고르기</span>')
      +     (common ? '<span class="fx-sp2-common">' + common + '</span>' : '')
      +   '</span>'
      +   '<span class="fx-sp2-go" aria-hidden="true">' + fxS('chev') + '</span>'
      + '</button>'
      + '<button type="button" class="fx-more" data-act="slot-menu" data-space="' + esc(x.spaceKey) + '" data-item="' + esc(x.itemKey) + '"'
      +   ' aria-label="' + esc(x.label) + ' 항목 편집" aria-expanded="' + (state.slotMenu === key ? 'true' : 'false') + '">⋯</button>'
      + (state.slotMenu === key
          ? '<div class="fx-m2">'
            + '<button type="button" data-act="slot-rename" data-space="' + esc(x.spaceKey) + '" data-item="' + esc(x.itemKey) + '">이름 바꾸기</button>'
            + '<button type="button" data-act="fxv-spec" data-space="' + esc(x.spaceKey) + '" data-item="' + esc(x.itemKey) + '">스펙 수정</button>'
            + (v ? '<button type="button" data-act="fin-multi" data-space="' + esc(x.spaceKey) + '" data-item="' + esc(x.itemKey) + '">다른 항목에도 넣기</button>' : '')
            + '<button type="button" class="del" data-act="slot-del" data-space="' + esc(x.spaceKey) + '" data-item="' + esc(x.itemKey) + '">이 항목 숨기기</button>'
            + '</div>'
          : '')
      + '</div>';
  }
  function fxManualCardHTML(m, spaceKey){
    var title = manualTitle(m) || m.label || '수기 항목';
    var rows = [['브랜드', m.brand], ['모델', m.model], ['색상', m.color], ['재질·규격', m.spec || m.memo]].map(function(r){
      var dot = (r[0] === '색상' && /^#[0-9a-fA-F]{3,8}$/.test(String(r[1] || '')))
        ? '<i class="fx-col" style="background:' + esc(r[1]) + '"></i>' : '';
      return '<span class="fx-spec-r"><i>' + r[0] + '</i><em>' + dot + esc(r[1] || '—') + '</em></span>';
    }).join('');
    return '<div class="fx-specw">'
      + '<button type="button" class="fx-sp2" data-act="manual-open" data-space="' + esc(spaceKey) + '" data-id="' + esc(m.id) + '">'
      +   ((m.image || m.color) ? matSwatchHTML(m, 'fx-sp2-ph') : '<span class="fx-sp2-ph fx-sp2-empty">' + fxS('pen') + '</span>')
      +   '<span class="fx-sp2-b">'
      +     '<span class="fx-sp2-t"><b>' + esc(title) + '</b><span class="fx-bd manual">' + fxS('pen') + '직접 입력</span></span>'
      +     '<span class="fx-sp2-tb">' + rows + '</span>'
      +   '</span>'
      +   '<span class="fx-sp2-go" aria-hidden="true">' + fxS('chev') + '</span>'
      + '</button>'
      + '<button type="button" class="fx-more" data-act="manual-open" data-space="' + esc(spaceKey) + '" data-id="' + esc(m.id) + '" aria-label="' + esc(title) + ' 수정">⋯</button>'
      + '</div>';
  }
  function fxCatItemsHTML(p, sp, groups, active){
    var g = groups[active];
    var n = g ? g.n : 0;
    var head = '<div class="fx-sdrh">'
      + '<b>' + (g ? fxNum(active) + ' ' + esc(g.name) : '세부 카테고리') + '</b>'
      + '<em>' + n + '개 항목</em>'
      + '<span class="fx-sdrh-a">'
      +   '<button type="button" class="fx-sdmini" data-act="manual-open" data-space="' + esc(sp.key) + '">수기</button>'
      +   '<button type="button" class="fx-sdadd" data-act="fin-add-slot" data-space="' + esc(sp.key) + '">' + fxS('plus') + '항목</button>'
      + '</span></div>';
    var cards = '';
    if (!g){
      cards = '<p class="fx-cat-none">이 공간에는 아직 세부 카테고리가 없어요.<br>오른쪽 위 <b>+ 항목</b>으로 하나 만들어 주세요.</p>';
    } else if (g.manual){
      cards = g.list.map(function(m){ return fxManualCardHTML(m, sp.key); }).join('');
    } else if (!g.rows.length){
      cards = '<p class="fx-cat-none">이 카테고리에 아직 항목이 없어요.<br>오른쪽 위 <b>+ 항목</b>으로 더해 주세요.</p>';
    } else {
      cards = g.rows.map(function(r){
        return fxSpecCardHTML({ space: sp, spaceKey: sp.key, spaceKo: sp.ko, group: g.name,
          label: r.label, itemKey: r.k, v: r.v, st: r.st, manual: null }, p);
      }).join('');
    }
    return head + '<div class="fx-sdcards">' + cards + '</div>';
  }

  /* ---------- 공간 하나 — 스트립 · 히어로 · 2단(카테고리 | 자재 카드) ---------- */
  function fxSpaceDetailHTML(p){
    var spaces = spacesOf(p), sp = null;
    for (var i = 0; i < spaces.length; i++) if (spaces[i].key === state.finDetail) sp = spaces[i];
    if (!sp) return fxSpaceGridHTML(p);
    var s = finSpaceStat(p, sp);
    var pct = s.n ? Math.round((s.done / s.n) * 100) : 0;
    var ph = fxSpacePhoto(p, sp);
    var groups = fxCatGroups(p, sp);
    var active = fxCatOf(p, sp, groups);
    return '<div class="fx-sd">'
      + '<button type="button" class="fxp-back" data-act="fxv-back"><span aria-hidden="true">←</span> 자재 선택으로</button>'
      + fxStripHTML(p, sp.key)
      + fxHero2HTML(p, sp, s, pct, ph)
      + '<div class="fx-sdbody">'
      +   '<aside class="fx-sdleft">' + fxCatListHTML(p, sp, groups, active) + fxSumHTML(sp, s, pct) + '</aside>'
      +   '<section class="fx-sdright" id="fxCards">' + fxCatItemsHTML(p, sp, groups, active) + '</section>'
      + '</div>'
      + '</div>';
  }

  /* ---------- v39.74 — 상세 안에서 세부 카테고리·스펙 고치기 ----------
     카테고리 = 그 공간(종류)의 항목 묶음이라 이름 변경·추가는 기존 항목 구성 API
     (Redis hhauz:finish-items, `항목 관리`와 같은 곳)로 저장한다. 자료·카탈로그 파일은 건드리지 않는다.
     삭제는 이 현장에서만 숨긴다(itemOff) — 고른 마감재는 그대로 남고 `기본 항목 복원`으로 돌아온다. */
  function fxDetailSpace(){
    var site = currentSite();
    if (!site) return null;
    var list = spacesOf(proposalOf(site));
    for (var i = 0; i < list.length; i++) if (list[i].key === state.finDetail) return list[i];
    return null;
  }
  function fxCatKindNote(sp){
    /* v40.35 — 종류·카테고리 변경은 그 공간에만 적는다(대표 지시: 공간을 통으로 연동시키지 말 것). */
    return sp.ko + ' 공간에서만 바뀝니다. 같은 종류의 다른 공간은 그대로 남습니다.';
  }
  /* 이 공간에만 종류(항목 묶음)를 더한다 — 현장 저장값(layout)에 직접 추가한다. */
  function fxAddKindToSpace(sp, cat){
    var site = currentSite();
    if (!site || !state.canEdit || !sp || !cat) return false;
    var p = proposalOf(site);
    var exist = fxCatGroups(p, sp).some(function(g){ return g.name === cat; });
    if (exist){ toast('같은 이름의 종류가 이미 있어요'); return false; }
    var lay = ensureLayout(p, sp);
    var k = 'kc' + Date.now().toString(36) + Math.random().toString(36).slice(2, 4);
    lay.push({ k: k, label: cat, g: cat, kind: 'palette', custom: true, f: finAutoFilters(cat, cat, sp.key) });
    p.layout[sp.key] = lay;
    state.finCat = cat;
    saveProposal(p);
    return true;
  }
  function fxAddCategory(){
    /* v39.77 — 왼쪽 `+ 카테고리`가 `+ 공간 추가`로 바뀌면서 이 경로는 화면에서 쓰지 않는다.
       (예전에는 카테고리 이름 → 첫 항목 이름 팝업이 연달아 떴다.) 남겨 두면 다시 쓰일 수 있으니
       첫 항목 이름을 따로 묻지 않고, 카테고리 이름을 그대로 첫 항목 이름으로 쓴다.
       v40.35 — 이 공간에만 더한다(같은 종류의 다른 공간은 그대로). */
    var sp = fxDetailSpace();
    if (!sp || !state.canEdit) return;
    if (finKindOfSpace(sp) === 'common'){ toast('공통 구역에는 카테고리를 더할 수 없어요'); return; }
    openAsk({ title: '카테고리 추가', note: fxCatKindNote(sp), value: '', max: 16 }).then(function(r1){
      if (!r1 || !r1.value) return;
      if (!fxAddKindToSpace(sp, r1.value)) return;
      if (state.tab === 'finish') render();
      toast('카테고리를 추가했어요');
    });
  }
  function fxRenameCategory(name){
    var sp = fxDetailSpace();
    if (!sp || !name || !state.canEdit) return;
    if (name === '직접 입력'){ toast('수기 항목은 항목마다 수정해 주세요'); return; }
    openAsk({ title: '카테고리 이름', note: fxCatKindNote(sp), value: name, max: 16 }).then(function(r){
      if (!r || !r.value || r.value === name) return;
      var next = r.value;
      var p = proposalOf(currentSite());
      var groups = fxCatGroups(p, sp);
      if (groups.some(function(g){ return g.name === next; })){ toast('같은 이름의 카테고리가 이미 있어요'); return; }
      var g = null;
      for (var i = 0; i < groups.length; i++) if (groups[i].name === name) g = groups[i];
      if (!g || !g.rows.length){ toast('이 카테고리에 바꿀 항목이 없어요'); return; }
      var keys = g.rows.map(function(r){ return r.k; });
      var lay = ensureLayout(p, sp);
      for (var j = 0; j < lay.length; j++) if (keys.indexOf(lay[j].k) >= 0) lay[j].g = next;
      p.layout[sp.key] = lay;
      state.finCat = next;
      saveProposal(p, '카테고리 이름을 바꿨어요');
      if (state.tab === 'finish') render();
    });
  }
  function fxDeleteCategory(name){
    var sp = fxDetailSpace();
    if (!sp || !name || !state.canEdit) return;
    if (name === '직접 입력'){ toast('수기 항목은 항목마다 지워 주세요'); return; }
    var groups = fxCatGroups(proposalOf(currentSite()), sp);
    var g = null;
    for (var i = 0; i < groups.length; i++) if (groups[i].name === name) g = groups[i];
    if (!g || !g.rows.length) return;
    var keys = g.rows.map(function(r){ return r.k; });
    hhConfirm('「' + name + '」 카테고리와 그 안 항목 ' + keys.length + '개를 이 현장 목록에서 숨길까요?\n고른 마감재는 지워지지 않고, `기본 항목으로 되돌리기`로 언제든 다시 보입니다.', function(){
      var p = proposalOf(currentSite());
      var lay = ensureLayout(p, sp);
      p.layout[sp.key] = lay.filter(function(x){ return keys.indexOf(x.k) < 0; });
      if (!p.itemOff || typeof p.itemOff !== 'object') p.itemOff = {};
      var off = Array.isArray(p.itemOff[sp.key]) ? p.itemOff[sp.key].slice() : [];
      keys.forEach(function(k){ if (off.indexOf(k) < 0) off.push(k); });
      p.itemOff[sp.key] = off.slice(0, 24);
      state.finCat = ''; state.fxCatEdit = false;
      saveProposal(p, '카테고리를 숨겼어요');
      render();
    });
  }
  function fxSaveSpec(spaceKey, itemKey){
    var site = currentSite();
    if (!site || !spaceKey || !itemKey || !state.canEdit) return;
    var form = document.querySelector('.fx-spec-form[data-key="' + spaceKey + '.' + itemKey + '"]');
    if (!form) return;
    function val(n){
      var el = form.querySelector('[name="' + n + '"]');
      return el ? String(el.value || '').replace(/\s+/g, ' ').trim() : '';
    }
    var brand = val('brand'), model = val('model'), color = val('color'), spec = val('spec');
    if (!brand && !model && !color && !spec){ toast('스펙을 하나 이상 적어 주세요'); return; }
    var p = proposalOf(site);
    var key = spaceKey + '.' + itemKey;
    var cur = p.slots[key] || {};
    p.slots[key] = Object.assign({}, cur, {
      brand: brand.slice(0, 40), model: model.slice(0, 40),
      color: color.slice(0, 40), spec: spec.slice(0, 80), status: 'fixed'
    });
    state.fxSpec = '';
    saveProposal(p, '스펙을 저장했어요');
    render();
  }

  /* ---------- 자재별 — 같은 품목을 공간끼리 모아 본다 ---------- */
  function fxMatGroupsHTML(p, rows, shown){
    var labels = [], map = {};
    shown.forEach(function(x){
      if (x.manual) return;
      if (!map[x.label]){ map[x.label] = []; labels.push(x.label); }
      map[x.label].push(x);
    });
    var manuals = shown.filter(function(x){ return x.manual; });
    var html = labels.map(function(lb){
      var list = map[lb];
      var gk = 'mat|' + lb;
      var done = list.filter(function(x){ return !!x.v; }).length;
      /* v39.71 — 자재별은 기본적으로 '고른 것이 있는 품목'만 펼침. 나머지는 머리만 보이고 눌러서 연다. */
      var flag = state.finClosed[gk];
      var open = (flag === undefined) ? done > 0 : flag !== true;
      var cards = list.map(function(x){ return fxCardHTML(x, p); }).join('');
      /* 한 공간에만 있는 품목은 머리 없이 카드만 — 머리만 늘어놓으면 목록만 길어진다. */
      if (list.length < 2) return cards;
      return '<div class="fx-grp' + (open ? '' : ' closed') + '">'
        + '<button type="button" class="fx-grp-h" data-act="fxv-mgroup" data-group="' + esc(lb) + '" aria-expanded="' + (open ? 'true' : 'false') + '">'
        +   '<span class="fx-grp-n">' + esc(lb) + '</span>'
        +   '<span class="fx-grp-s">선택 <b>' + done + '</b> / ' + list.length + '</span>'
        +   '<i class="fx-grp-c" aria-hidden="true">' + fxS('chev') + '</i>'
        + '</button>'
        + '<div class="fx-grp-b">' + cards + '</div>'
        + '</div>';
    }).join('');
    if (manuals.length) html += manuals.map(function(x){ return fxCardHTML(x, p); }).join('');
    return html || '<p class="fx-none">조건에 맞는 항목이 없어요.</p>';
  }

  /* ---------- 선택현황 ---------- */
  function fxStatusHTML(p, rows, c){
    var spaces = spacesOf(p);
    var srows = spaces.map(function(sp){
      var s = finSpaceStat(p, sp), pct = s.n ? Math.round((s.done / s.n) * 100) : 0;
      return '<button type="button" class="fx-srow2" data-act="fxv-open" data-space="' + esc(sp.key) + '">'
        + '<span class="fx-srow2-n">' + esc(sp.ko) + '</span>'
        + '<span class="fx-srow2-bar"><span style="width:' + pct + '%"></span></span>'
        + '<em>' + s.done + ' / ' + s.n + '</em><b>' + pct + '%</b>'
        + '<i class="fx-srow2-go" aria-hidden="true">' + fxS('chev') + '</i></button>';
    }).join('');
    var miss = rows.filter(function(x){ var st = fxStatusOf(x); return st === 'empty' || st === 'todo'; });
    var mrows = miss.slice(0, 60).map(function(x){
      return '<div class="fx-mrow">'
        + '<span class="fx-mrow-s">' + esc(x.spaceKo) + '</span>'
        + '<b>' + esc(x.label) + '</b>'
        + '<button type="button" class="fx-mrow-b" data-act="mat-open" data-space="' + esc(x.spaceKey) + '" data-item="' + esc(x.itemKey) + '">고르기</button>'
        + '</div>';
    }).join('');
    var info = rows.filter(function(x){ return x.info; });
    var irows = info.map(function(x){
      return '<div class="fx-mrow is-info">'
        + '<span class="fx-mrow-s">' + esc(x.spaceKo) + '</span>'
        + '<b>' + esc(x.label) + '</b>'
        + '<button type="button" class="fx-mrow-b" data-act="mat-open" data-space="' + esc(x.spaceKey) + '" data-item="' + esc(x.itemKey) + '">확인</button>'
        + '</div>';
    }).join('');
    return '<section class="fx-sec"><h2 class="fx-sec-t">공간별 진행률 <em>' + spaces.length + '곳</em></h2></section>'
      + '<div class="fx-srows">' + srows + '</div>'
      + (info.length ? '<section class="fx-sec"><h2 class="fx-sec-t">확인 필요 <em>' + info.length + '개</em></h2></section><div class="fx-mrows">' + irows + '</div>' : '')
      + '<section class="fx-sec"><h2 class="fx-sec-t">미선택 항목 <em>' + miss.length + '개</em></h2></section>'
      + (miss.length
          ? '<div class="fx-mrows">' + mrows + '</div>'
              + (miss.length > 60 ? '<p class="fx-none">' + (miss.length - 60) + '개는 공간별에서 하나씩 고르면 됩니다.</p>' : '')
          : '<p class="fx-none">모든 항목을 골랐어요.</p>');
  }

  /* ---------- 화면 ---------- */
  function fxLiveHTML(site, p){
    var rows = fxRows(p);
    var c = fxStats(rows);
    var shown = fxFiltered(rows);
    var v = fxView();
    var body;
    if (v === 'list'){
      body = fxBarHTML(rows, shown)
        + (state.finByMat === true ? fxTilesHTML(p, rows) : '')
        + '<div class="fx-cards" id="fxCards">'
        +   (state.finByMat === true ? fxMatGroupsHTML(p, rows, shown) : fxBelowHTML(p, rows, shown))
        + '</div>';
    } else if (v === 'status'){
      body = fxStatusHTML(p, rows, c);
    } else {
      body = state.finDetail ? fxSpaceDetailHTML(p) : fxpViewHTML(site, p, rows, c);
    }
    /* v40.19 — 시안처럼 배너 없이 탭·단계·자재가 한 화면에 바로 보이게 한다. */
    return '<div class="fx-live fx-v-' + v + '">'
      + fxHeaderHTML(site)
      + '<div class="fx-scroll">'
      +   fxTabsHTML()
      +   '<div class="fx-view">' + body + '</div>'
      + '</div>'
      + '</div>';
  }
  function fxRenderFinish(view){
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
    commonSeed(p);
    if (!state.finOverLoaded) loadFinishOver().then(function(){ if (state.tab === 'finish') render(); });
    paintView(view, fxLiveHTML(site, p) + finishPaperHTML(site, p));
    fxAfterPaint(view);
  }
  /* 검색·필터만 바뀔 때 — 목록만 다시 그려 입력 커서를 잃지 않는다. */
  function fxPaintList(){
    var site = currentSite();
    if (!site) return;
    /* v39.74 — 공간 상세(2단)는 카테고리별 카드 목록이라 부분 다시 그리기를 하지 않는다. */
    if (state.finDetail) return;
    var p = proposalOf(site);
    var rows = fxRows(p);
    var shown = fxFiltered(rows);
    var cards = document.getElementById('fxCards');
    if (cards) cards.innerHTML = fxBelowHTML(p, rows, shown);
    var bar = document.querySelector('.fx-bar-t em');
    if (bar) bar.textContent = String(shown.length);
    var strow = document.getElementById('fxStatusRowSlot');
    if (strow) strow.innerHTML = fxStatusRowHTML();
    fxAfterPaint(document.getElementById('view'));
  }
  var fxPanelBound = false;
  /* v39.71 — 5개 탭 · 공간 카드 · 비교담기 동작. (다른 화면 동작과 섞이지 않게 fxAfterPaint 한 곳에서만 붙인다) */
  var fxvBound = false;
  function fxBindView(){
    if (fxvBound) return;
    fxvBound = true;
    document.addEventListener('click', function(e){
      var el = e.target && e.target.closest ? e.target.closest('[data-act]') : null;
      if (!el) return;
      var act = el.getAttribute('data-act') || '';
      if (act.indexOf('fxv-') !== 0 && act.indexOf('fxp-') !== 0) return;
      if (act === 'fxp-space'){
        state.finPick = el.getAttribute('data-space') || '';
        state.finCat = ''; state.finDetail = '';
        fxpEditReset();
        render();
        fxScrollTop();
      } else if (act === 'fxp-kind'){
        state.finCat = el.getAttribute('data-kind') || '';
        state.fxpPicked = {};
        render();
      } else if (act === 'fxp-edit'){
        /* 편집 ↔ 완료. 나가면 체크를 모두 푼다. */
        if (state.fxpEdit === true) fxpEditReset();
        else { state.fxpEdit = true; state.fxpPicked = {}; }
        render();
      } else if (act === 'fxp-pick'){
        fxpTogglePick(el.getAttribute('data-space') || '', el.getAttribute('data-id') || '');
      } else if (act === 'fxp-detail'){
        fxpOpenPickedDetail();
      } else if (act === 'fxp-clear'){
        fxpClearPicked();
      } else if (act === 'fxp-unpick'){
        fxpUnpickPicked();
      } else if (act === 'fxp-applyall'){
        fxpApplyAllPicked();
      } else if (act === 'fxp-reset'){
        fxpResetSpace();
      } else if (act === 'fxp-cancel'){
        fxpEditReset();
        render();
      } else if (act === 'fxp-filter'){
        var fv = el.getAttribute('data-f') || '';
        state.finStatus = (fv && state.finStatus !== fv) ? fv : '';
        render();
      } else if (act === 'fxp-open'){
        /* 진행률 줄의 `>` — 그 공간의 상세(2단)로 들어간다. */
        var oks = el.getAttribute('data-space') || '';
        state.finPick = oks; state.finView = 'pick'; state.finDetail = oks;
        state.finCat = ''; state.fxCatEdit = false; state.fxSpec = '';
        render();
        fxScrollTop();
      } else if (act === 'fxp-kind-add'){
        fxpAddKind();
      } else if (act === 'fxp-kind-del'){
        fxpDeleteKind(el.getAttribute('data-kind') || '');
      } else if (act === 'fxp-bymat'){
        state.finByMat = state.finByMat !== true;
        state.finDetail = ''; state.finItem = '';
        render();
      } else if (act === 'fxv-tab'){
        var v = el.getAttribute('data-view') || 'pick';
        state.finView = v;
        state.finDetail = '';
        fxpEditReset();
        if (v !== 'list'){ state.finItem = ''; state.finSearch = false; state.finQ = ''; }
        render();
        fxScrollTop();
      } else if (act === 'fxv-open'){
        var opKey = el.getAttribute('data-space') || '';
        fxpEditReset();
        if (state.finDetail !== opKey){
          state.finCat = ''; state.fxCatEdit = false; state.fxSpec = '';
          state.slotMenu = null; state.spaceMenu = null;
        }
        state.finView = 'space';
        state.finDetail = opKey;
        render();
        fxScrollTop();
      } else if (act === 'fxv-back'){
        state.finDetail = '';
        state.finCat = ''; state.fxCatEdit = false; state.fxSpec = '';
        fxpEditReset();
        render();
        fxScrollTop();
      } else if (act === 'fxv-cat'){
        state.finCat = el.getAttribute('data-cat') || '';
        state.fxSpec = ''; state.slotMenu = null;
        render();
      } else if (act === 'fxv-cat-edit'){
        state.fxCatEdit = state.fxCatEdit !== true;
        state.slotMenu = null;
        render();
      } else if (act === 'fxv-cat-add'){
        fxAddCategory(el);
      } else if (act === 'fxv-cat-rename'){
        fxRenameCategory(el.getAttribute('data-cat') || '');
      } else if (act === 'fxv-cat-del'){
        fxDeleteCategory(el.getAttribute('data-cat') || '');
      } else if (act === 'fxv-spec'){
        var spk = (el.getAttribute('data-space') || '') + '.' + (el.getAttribute('data-item') || '');
        state.fxSpec = state.fxSpec === spk ? '' : spk;
        state.slotMenu = null;
        render();
        if (state.fxSpec) setTimeout(function(){
          var inp = document.querySelector('.fx-spec-form input');
          if (inp) { try { inp.focus(); } catch(e){} }
        }, 40);
      } else if (act === 'fxv-spec-save'){
        fxSaveSpec(el.getAttribute('data-space') || '', el.getAttribute('data-item') || '');
      } else if (act === 'fxv-prog'){
        state.finProgOn = state.finProgOn === false;
        render();
      } else if (act === 'fxv-mgroup'){
        var gname = 'mat|' + (el.getAttribute('data-group') || '');
        state.finClosed[gname] = state.finClosed[gname] !== true;
        render();
      } else if (act === 'fxv-go'){
        var to = el.getAttribute('data-to') || '';
        state.finView = 'list';
        state.finDetail = '';
        render();
        if (to) setTimeout(function(){
          var el2 = document.getElementById(to);
          if (el2 && el2.scrollIntoView){ try { el2.scrollIntoView({ block: 'start' }); } catch(e){} }
        }, 30);
      }
    });
  }
  function fxScrollTop(){
    setTimeout(function(){
      try {
        var el = document.querySelector('.fx-live');
        while (el){ if (el.scrollTop) el.scrollTop = 0; el = el.parentElement; }
        if (document.scrollingElement) document.scrollingElement.scrollTop = 0;
        window.scrollTo(0, 0);
      } catch(e){}
    }, 0);
  }
  var fxStripFor = '';
  /* 상세를 열거나 스트립에서 공간을 바꿀 때만 — 지금 공간 썸네일이 가운데 오도록 가로 스크롤을 맞춘다. */
  function fxStripCenter(){
    if (!state.finDetail){ fxStripFor = ''; return; }
    if (fxStripFor === state.finDetail) return;
    fxStripFor = state.finDetail;
    var strip = document.getElementById('fxStrip');
    if (!strip) return;
    var act = strip.querySelector('.fx-st.on');
    if (!act) return;
    var left = act.offsetLeft - (strip.clientWidth - act.clientWidth) / 2;
    try { strip.scrollLeft = Math.max(0, left); } catch(e){}
  }
  /* v40.35 — 2 종류 선택 스트립에서 지금 고른 종류 칩이 가운데 오게 한다.
     (현관의 문짝·문틀처럼 뒤쪽 종류를 열면 칩이 화면 밖에 있어 선택이 안 보이는 일을 막는다) */
  function fxpKindCenter(){
    var strip = document.querySelector('.fxp-kstrip');
    if (!strip) return;
    var act = strip.querySelector('.fxp-kb.on');
    if (!act) return;
    var ar = act.getBoundingClientRect(), sr = strip.getBoundingClientRect();
    var delta = (ar.left + ar.width / 2) - (sr.left + sr.width / 2);
    try { strip.scrollLeft = Math.max(0, Math.round(strip.scrollLeft + delta)); } catch(e){}
  }
  function fxAfterPaint(view){
    if (!view) return;
    fxBindView();
    fxStripCenter();
    fxpKindCenter();
    if (!fxPanelBound){
      fxPanelBound = true;
      /* 메뉴·현장 패널은 바깥을 누르거나 항목을 고르면 닫는다. */
      document.addEventListener('click', function(e){
        var t = e.target;
        if (!t || !t.closest) return;
        if (t.closest('.fx-panel')){ setTimeout(fxClosePanels, 0); return; }
        if (!t.closest('.fx-head')) fxClosePanels();
      });
    }
    /* 자재를 고르고 돌아온 줄을 잠깐 강조한다(예전 finrow 와 같은 표시). */
    var flashKey = (typeof state.finFocus === 'string') ? state.finFocus : '';
    if (!flashKey && state.finFlashKey && Date.now() - (state.finFlashAt || 0) < 2600) flashKey = state.finFlashKey;
    if (flashKey){
      var fel = view.querySelector('.fx-card[data-row="' + flashKey + '"], .fx-sp2[data-row="' + flashKey + '"]');
      if (fel){
        if (state.finFocus){ try { fel.scrollIntoView({ block: 'center' }); } catch(e){} }
        fel.classList.add('fx-flash');
        state.finFlashKey = flashKey;
        state.finFlashAt = Date.now();
        if (!state.finFlashTimer){
          state.finFlashTimer = setTimeout(function(){
            state.finFlashKey = ''; state.finFlashAt = 0; state.finFlashTimer = null;
            var on = document.querySelectorAll('.fx-flash');
            for (var i = 0; i < on.length; i++) on[i].classList.remove('fx-flash');
          }, 2600);
        }
      }
      state.finFocus = '';
    }
    var q = document.getElementById('fxQ');
    if (q && state.finSearch && document.activeElement !== q){
      try { q.focus({ preventScroll: true }); } catch(e){}
    }
  }
  /* 헤더의 현장 전환 · 메뉴 — 화면을 다시 그리지 않고 패널만 연다(스크롤·커서 유지). */
  function fxTogglePanel(name){
    var site = document.getElementById('fxSitePanel');
    var menu = document.getElementById('fxMenuPanel');
    var btnS = document.querySelector('[data-act="fx-site"]');
    var btnM = document.querySelector('[data-act="fx-menu"]');
    var openS = name === 'site' && site && site.hidden;
    var openM = name === 'menu' && menu && menu.hidden;
    if (site) site.hidden = !openS;
    if (menu) menu.hidden = !openM;
    if (btnS) btnS.setAttribute('aria-expanded', openS ? 'true' : 'false');
    if (btnM) btnM.setAttribute('aria-expanded', openM ? 'true' : 'false');
  }
  function fxClosePanels(){
    var site = document.getElementById('fxSitePanel');
    var menu = document.getElementById('fxMenuPanel');
    if (site) site.hidden = true;
    if (menu) menu.hidden = true;
  }

  /* ================= v40.19 — 3단 자재 선택 (대표님 시안) =================
     ① 공간 선택 → ② 종류 선택 → 진행률 → ③ 자재 선택.
     저장 구조(site.proposal)와 누르는 동작(data-act)은 하나도 바꾸지 않고 화면만 새로 짠다. */
  function fxpSpaces(p){
    return spacesOf(p).filter(function(sp){ return sp.key !== 'common'; });
  }
  function fxpSpace(p){
    var list = fxpSpaces(p);
    if (!list.length) return null;
    var want = state.finPick || '';
    for (var i = 0; i < list.length; i++) if (list[i].key === want) return list[i];
    for (var j = 0; j < list.length; j++) if (list[j].key === state.finSpace) return list[j];
    return list[0];
  }
  function fxpGroups(p, sp){ return sp ? fxCatGroups(p, sp) : []; }
  function fxpKind(groups){
    var want = state.finCat || '';
    for (var i = 0; i < groups.length; i++) if (groups[i].name === want) return groups[i].name;
    return groups.length ? groups[0].name : '';
  }
  function fxpFilter(){
    return (state.finStatus === 'fixed' || state.finStatus === 'empty') ? state.finStatus : '';
  }
  /* ① 공간 선택 — 가로 카드 칩. 고른 공간에만 ×(삭제)가 붙는다. */
  function fxpSpaceChipsHTML(p){
    var cur = fxpSpace(p);
    var chips = fxpSpaces(p).map(function(sp){
      var on = !!(cur && cur.key === sp.key);
      var s = finSpaceStat(p, sp);
      return '<span class="fxp-spb' + (on ? ' on' : '') + '">'
        + '<button type="button" class="fxp-sp" data-act="fxp-space" data-space="' + esc(sp.key) + '" aria-pressed="' + (on ? 'true' : 'false') + '">'
        +   '<span class="fxp-ic" aria-hidden="true">' + fxSpaceIco(sp) + '</span>'
        +   '<b>' + esc(sp.ko) + '</b><em>' + s.done + '/' + s.n + '</em>'
        + '</button>'
        + (on ? '<button type="button" class="fxp-spx" data-act="space-del" data-space="' + esc(sp.key) + '" aria-label="' + esc(sp.ko) + ' 공간 삭제">×</button>' : '')
        + '</span>';
    }).join('');
    return '<div class="fxp-strip" role="group" aria-label="공간 선택">' + chips
      + '<button type="button" class="fxp-spadd" data-act="space-add"><span aria-hidden="true">' + fxS('plus') + '</span><b>추가</b></button>'
      + '</div>';
  }
  /* ② 종류 선택 — 그 공간의 세부 종류. 고른 종류에만 ×(삭제)가 붙는다. */
  function fxpKindChipsHTML(p, sp, groups){
    if (!groups.length) return '';
    var cur = fxpKind(groups);
    var chips = groups.map(function(g){
      var on = g.name === cur;
      var fixed = (g.name === '직접 입력' || g.name === '직접 추가');
      return '<span class="fxp-kb' + (on ? ' on' : '') + '">'
        + '<button type="button" class="fxp-k" data-act="fxp-kind" data-kind="' + esc(g.name) + '" aria-pressed="' + (on ? 'true' : 'false') + '">'
        +   '<span class="fxp-ic" aria-hidden="true">' + fxCatIco(g.name) + '</span>'
        +   '<b>' + esc(g.name) + '</b><em>' + g.done + '/' + g.n + '</em>'
        + '</button>'
        + ((on && !fixed) ? '<button type="button" class="fxp-kx" data-act="fxp-kind-del" data-kind="' + esc(g.name) + '" aria-label="' + esc(g.name) + ' 종류 삭제">×</button>' : '')
        + '</span>';
    }).join('');
    return '<div class="fxp-strip fxp-kstrip" role="group" aria-label="종류 선택">' + chips
      + '<button type="button" class="fxp-spadd" data-act="fxp-kind-add" data-space="' + esc(sp.key) + '"><span aria-hidden="true">' + fxS('plus') + '</span><b>추가</b></button>'
      + '</div>';
  }
  /* 진행률 — `현관 진행률 [───] 50% (5 / 10) ›` (누르면 그 공간 상세) */
  function fxpProgHTML(p, sp){
    var s = finSpaceStat(p, sp);
    var pct = s.n ? Math.round((s.done / s.n) * 100) : 0;
    return '<button type="button" class="fxp-prog" data-act="fxp-open" data-space="' + esc(sp.key) + '" aria-label="' + esc(sp.ko) + ' 진행률 ' + pct + '% · 공간 상세 열기">'
      + '<b>' + esc(sp.ko) + ' 진행률</b>'
      + '<span class="fxp-bar"><i style="width:' + pct + '%"></i></span>'
      + '<em class="fxp-pct">' + pct + '%</em><em class="fxp-n">(' + s.done + ' / ' + s.n + ')</em>'
      + '<i class="fxp-go" aria-hidden="true">' + fxS('chev') + '</i></button>';
  }
  /* ③ 자재 카드 — 항목명 · 선택 배지 · 브랜드 / 색상 / 규격
     v40.35 — 편집 모드: 카드를 누르면 체크가 토글되고 고른 자재를 한꺼번에 비우거나 상세를 본다. */
  function fxpCardHTML(x, p){
    var v = x.v, st = fxStatusOf(x);
    var edit = state.fxpEdit === true;
    var pkey = x.spaceKey + '.' + x.itemKey;
    var picked = !!(edit && state.fxpPicked && state.fxpPicked[pkey]);
    var dot = (v && /^#[0-9a-fA-F]{3,8}$/.test(String(v.color || ''))) ? '<i class="fxp-dot" style="background:' + esc(v.color) + '"></i>' : '';
    var rows = [
      ['브랜드', (v && v.brand) || '—'],
      ['색상', (v ? fxColorText(v) : '') || '—'],
      ['규격', (v && (v.spec || v.model)) || '—']
    ].map(function(r){
      return '<span class="fxp-r"><i>' + r[0] + '</i><em>' + (r[0] === '색상' ? dot : '') + esc(specShort(String(r[1]))) + '</em></span>';
    }).join('');
    var badge = edit
      ? '<span class="fxp-bd chk' + (picked ? ' on' : '') + '" aria-hidden="true">' + fxS(picked ? 'check' : 'circle') + '</span>'
      : (st === 'fixed'
        ? '<span class="fxp-bd on" aria-label="선택완료">' + fxS('check') + '</span>'
        : (st === 'todo' ? '<span class="fxp-bd todo" aria-label="미정">' + fxS('circle') + '</span>' : ''));
    var thumb = v ? matSwatchHTML(v, 'fxp-th')
      : '<span class="fxp-th is-ph" aria-hidden="true">' + fxS(x.manual ? 'pen' : 'pic') + '</span>';
    var act = edit
      ? 'data-act="fxp-pick" data-space="' + esc(x.spaceKey) + '" data-id="' + esc(x.itemKey) + '" aria-pressed="' + (picked ? 'true' : 'false') + '"'
      : (x.manual
        ? 'data-act="manual-open" data-space="' + esc(x.spaceKey) + '" data-id="' + esc(x.itemKey) + '"'
        : 'data-act="mat-open" data-space="' + esc(x.spaceKey) + '" data-item="' + esc(x.itemKey) + '"');
    return '<button type="button" class="fxp-card' + (v ? '' : ' is-empty') + (edit ? ' is-edit' : '') + (picked ? ' on' : '') + '" ' + act
      + ' aria-label="' + esc(x.label) + (edit ? ' 체크' : ' 마감재 ' + (v ? '바꾸기' : '고르기')) + '">'
      + '<span class="fxp-thw">' + thumb + badge + '</span>'
      + '<span class="fxp-cb"><span class="fxp-ct"><b>' + esc(x.label) + '</b></span>'
      +   rows + '</span></button>';
  }
  /* 편집 모드에서 체크한 항목 — 지금 공간·종류의 카드만 센다. */
  function fxpPickedRows(p){
    var sp = fxpSpace(p);
    if (!sp) return [];
    var kind = fxpKind(fxpGroups(p, sp));
    var picked = state.fxpPicked || {};
    return fxRows(p).filter(function(x){
      return x.spaceKey === sp.key && x.group === kind && !!picked[x.spaceKey + '.' + x.itemKey];
    });
  }
  function fxpEditBarHTML(p){
    var picked = fxpPickedRows(p);
    var hasVal = picked.some(function(x){ return !!x.v && !x.manual; });
    /* v40.40 — 수기 항목도 전체적용할 수 있으니, 값(브랜드·품명)이 있는 항목이면 버튼을 살린다. */
    var canAll = picked.some(function(x){ return !!fxApplyValue(x); });
    return '<div class="fxp-ebar">'
      + '<b>' + picked.length + '개 선택</b>'
      + '<button type="button" data-act="fxp-detail"' + ((picked.length && hasVal) ? '' : ' disabled') + '>상세정보</button>'
      /* v40.36 — 고른 자재만 비우는 `자재 선택 취소`(대표 지시 #37603). 항목·이름은 그대로 남는다. */
      + '<button type="button" class="pick" data-act="fxp-unpick"' + (hasVal ? '' : ' disabled') + '>자재 선택 취소</button>'
      /* v40.36 — 체크한 항목의 자재를 다른 공간의 같은 품목에 한 번에 넣는 `전체적용`(대표 지시). */
      + '<button type="button" class="all" data-act="fxp-applyall"' + (canAll ? '' : ' disabled') + '>전체적용</button>'
      + '<button type="button" class="del" data-act="fxp-clear"' + (picked.length ? '' : ' disabled') + '>삭제</button>'
      + '<button type="button" class="ghost" data-act="fxp-cancel">취소</button></div>';
  }
  function fxpEditReset(){
    state.fxpEdit = false;
    state.fxpPicked = {};
  }
  function fxpTogglePick(spaceKey, itemKey){
    if (!state.fxpPicked || typeof state.fxpPicked !== 'object') state.fxpPicked = {};
    var key = spaceKey + '.' + itemKey;
    var on = !state.fxpPicked[key];
    if (on) state.fxpPicked[key] = 1;
    else delete state.fxpPicked[key];
    /* 화면 전체를 다시 그리지 않는다 — 카드 하나만 바꿔야 스크롤이 튀지 않고 연속으로 누를 수 있다. */
    var card = document.querySelector('.fxp-card[data-act="fxp-pick"][data-space="' + spaceKey + '"][data-id="' + itemKey + '"]');
    if (card){
      if (on) card.classList.add('on'); else card.classList.remove('on');
      card.setAttribute('aria-pressed', on ? 'true' : 'false');
      var bd = card.querySelector('.fxp-bd.chk');
      if (bd){
        if (on) bd.classList.add('on'); else bd.classList.remove('on');
        bd.innerHTML = fxS(on ? 'check' : 'circle');
      }
    }
    var bar = document.querySelector('.fxp-ebar');
    var p = proposalOf(currentSite());
    if (bar && p) bar.outerHTML = fxpEditBarHTML(p);
  }
  /* 편집 모드 — 상세정보: 체크한 항목 중 고른 제품이 있는 첫 항목의 제품 상세를 바로 연다. */
  function fxpOpenPickedDetail(){
    var site = currentSite();
    if (!site) return;
    var rows = fxpPickedRows(proposalOf(site));
    var hit = null;
    for (var i = 0; i < rows.length; i++){
      var v = rows[i].v;
      if (v && v.materialId && matById(String(v.materialId))){ hit = v; break; }
    }
    if (!hit){ toast('고른 제품이 있는 항목을 체크해 주세요'); return; }
    var id = String(hit.materialId);
    if (mat4IsWide()){
      state.matSel = id;
      mat4Panel('mat');
      if (typeof matPushRecent === 'function') matPushRecent(id);
    } else {
      openMatDetail(id, 'mat');
    }
  }
  /* 편집 모드 — 삭제: 체크한 항목의 고른 자재를 비우고, 직접 추가한 항목은 목록에서 숨긴다.
     지우기 전에 항상 화면 가운데 예/아니오 확인을 받는다(브라우저 confirm 은 쓰지 않는다). */
  function fxpClearPicked(){
    var site = currentSite();
    if (!site || !state.canEdit) return;
    var p = proposalOf(site);
    var rows = fxpPickedRows(p);
    if (!rows.length) return;
    var customs = rows.filter(function(x){ return !!x.custom; });
    var msg = '체크한 ' + rows.length + '개 항목의 고른 자재를 비울까요?';
    if (customs.length) msg += '\n직접 추가한 항목 ' + customs.length + '개는 목록에서도 숨깁니다.';
    msg += '\n항목과 이름은 그대로 남습니다.';
    hhConfirm(msg, function(){
      var sp = propSpaceOf(rows[0].spaceKey);
      var lay = sp ? ensureLayout(p, sp) : null;
      var cut = {};
      rows.forEach(function(x){
        var key = x.spaceKey + '.' + x.itemKey;
        if (p.slots && p.slots[key]) delete p.slots[key];
        if (x.custom) cut[x.itemKey] = 1;
      });
      if (sp && lay){
        if (Object.keys(cut).length){
          p.layout[sp.key] = lay.filter(function(y){ return !cut[y.k]; });
          if (!p.itemOff || typeof p.itemOff !== 'object') p.itemOff = {};
          var off = Array.isArray(p.itemOff[sp.key]) ? p.itemOff[sp.key].slice() : [];
          Object.keys(cut).forEach(function(k){ if (off.indexOf(k) < 0) off.push(k); });
          p.itemOff[sp.key] = off.slice(0, 24);
        }
      }
      state.fxpPicked = {};
      saveProposal(p, '골라 둔 자재를 비웠어요');
      render();
    });
  }
  /* 편집 모드 — 자재 선택 취소(v40.36 · 대표 지시 #37603): 체크한 항목 중 자재가 골라진 것만
     선택 값을 비운다. 항목·이름은 그대로 두고 직접 더한 항목도 숨기지 않는다(그건 `삭제`).
     늘 화면 가운데 예/아니오 확인을 받는다(브라우저 confirm 은 쓰지 않는다). */
  function fxpUnpickPicked(){
    var site = currentSite();
    if (!site || !state.canEdit) return;
    var p = proposalOf(site);
    var rows = fxpPickedRows(p).filter(function(x){ return !!x.v && !x.manual; });
    if (!rows.length){ toast('자재가 골라진 항목을 체크해 주세요'); return; }
    hhConfirm('체크한 ' + rows.length + '개 항목의 자재 선택을 취소할까요?\n항목과 이름은 그대로 남고, 골라 둔 자재만 비웁니다.', function(){
      rows.forEach(function(x){
        var key = x.spaceKey + '.' + x.itemKey;
        if (p.slots && p.slots[key]) delete p.slots[key];
      });
      state.fxpPicked = {};
      saveProposal(p, '자재 선택을 취소했어요');
      render();
    });
  }
  /* 전체적용(v40.36 · 대표 지시) — 체크한 항목의 자재를 이 현장의 다른 공간 중 같은 품목
     (같은 항목 키 · 같은 품목 이름)에 한 번에 넣는다. `방문하드웨어`·`문짝`·`문틀`·`걸레받이`·
     `도배`처럼 공간마다 있는 품목이 대상이다. 어느 공간 몇 개 항목인지 먼저 보여 주고
     늘 화면 가운데 예/아니오 확인을 받는다(브라우저 confirm 은 쓰지 않는다). */
  var FX_NOUN_SPACE = /^(거실|안방|방별|주방|현관|중간방|입구방|작은방|공통)\s+/;
  /* 공간마다 다르게 부르는 같은 품목 — 도배 = 벽지, 마루 = 바닥재 */
  var FX_NOUN_SYN = { '도배': '벽지', '마루': '바닥재' };
  function fxItemNoun(label){
    var s = String(label || '').split('/')[0].replace(/\s+/g, ' ').trim();
    s = s.replace(FX_NOUN_SPACE, '');
    return FX_NOUN_SYN[s] || s;
  }
  function fxSameItemName(a, b){
    if (!a || !b) return false;
    /* v40.40 — 같은 항목 자리(키)면 이름이 `제품 1` 같은 빈 자리여도 같은 품목으로 본다.
       (예전에는 `제품 N` 을 먼저 걸러 다른 공간의 같은 자리에도 적용되지 않았다) */
    if (a.itemKey && a.itemKey === b.itemKey) return true;
    /* `제품 1` 같은 빈 자리 이름은 품목이 아니다 — 이름만 같다고 다른 공간에 복사하지 않는다. */
    if (/^제품\s*\d+$/.test(String(a.label || '')) || /^제품\s*\d+$/.test(String(b.label || ''))) return false;
    var na = fxItemNoun(a.label);
    return !!na && na === fxItemNoun(b.label);
  }
  /* 같은 품목이 있는 다른 공간의 칸 — 그 칸의 연결 분류가 이 자재를 받을 수 있어야 한다.
     v40.40 — 조건이 좁은 칸(예: 욕실 `벽타일` 처럼 세부분류로 좁힌 칸)에서 같은 품목인데도
     건너뛰지 않게, 큰 분류(대분류)만 맞으면 함께 적용한다. 다른 분류(타일↔벽지)는 그대로 막는다. */
  function fxFilterAccept(mat, fs){
    if (!fs || !fs.length || !mat) return true;
    if (typeof matLinkMatch !== 'function') return true;
    if (fs.some(function(f){ return matLinkMatch(mat, f); })) return true;
    var mc = (typeof matCatKey === 'function') ? matCatKey(mat.category || '') : String(mat.category || '');
    return fs.some(function(f){
      return f && (f.cat === 'all' || (typeof matCatKey === 'function' && matCatKey(f.cat) === mc));
    });
  }
  function fxApplyTargets(p, src, mat){
    var out = [];
    fxRows(p).forEach(function(x){
      if (x.manual || x.spaceKey === src.spaceKey) return;
      if (!fxSameItemName(src, x)) return;
      if (x.v && String(x.v.materialId || '') === String(src.v && src.v.materialId || '')) return;
      var ff = finFiltersOf(x.space, x.itemKey);
      if (!fxFilterAccept(mat, (ff && ff.f) || [])) return;
      out.push(x);
    });
    return out;
  }
  /* v40.40 — 전체적용에 실을 값. 수기 항목(직접 입력)도 카탈로그 자재와 같은 모양으로 옮길 수 있다. */
  function fxApplyValue(x){
    var v = x.v;
    if (!v) return null;
    if (!x.manual) return Object.assign({}, v, { memo: '', status: 'fixed' });
    var out = {
      materialId: '', category: '', categoryLabel: v.label || '',
      brand: v.brand || '', name: v.name || '', model: v.model || '', spec: v.spec || '',
      image: v.image || '', color: v.color || '', memo: '', status: 'fixed'
    };
    /* 브랜드·품명·모델·규격이 하나도 없으면 옮길 내용이 없다. */
    if (!out.brand && !out.name && !out.model && !out.spec) return null;
    return out;
  }
  function fxpApplyAllPicked(){
    var site = currentSite();
    if (!site || !state.canEdit) return;
    var p = proposalOf(site);
    /* v40.40 — 수기 항목(직접 입력)도 전체적용 대상이다(예전에는 자재를 고른 칸만 됐다). */
    var rows = fxpPickedRows(p).filter(function(x){ return !!fxApplyValue(x); });
    if (!rows.length){ toast('자재나 수기 내용이 있는 항목을 체크해 주세요'); return; }
    var plan = [], seen = {};
    rows.forEach(function(src){
      var mat = src.v.materialId ? matById(String(src.v.materialId)) : null;
      fxApplyTargets(p, src, mat).forEach(function(t){
        var key = t.spaceKey + '.' + t.itemKey;
        if (seen[key]) return;
        seen[key] = 1;
        plan.push({ src: src, t: t });
      });
    });
    if (!plan.length){ toast('다른 공간에 같은 품목이 없어요'); return; }
    var order = [], count = {};
    plan.forEach(function(x){
      var ko = x.t.spaceKo || x.t.spaceKey;
      if (!has(count, ko)){ count[ko] = 0; order.push(ko); }
      count[ko]++;
    });
    var msg = (rows.length === 1
      ? '\u2018' + rows[0].label + '\u2019 자재를 '
      : '체크한 ' + rows.length + '개 항목의 자재를 ')
      + '다른 공간 ' + plan.length + '개 항목에 전체 적용할까요?';
    msg += '\n' + order.map(function(ko){ return ko + ' ' + count[ko] + '개'; }).join(' · ');
    var replace = plan.filter(function(x){ return !!(x.t.v && x.t.v.materialId); }).length;
    if (replace) msg += '\n이미 고른 ' + replace + '개 항목은 이 자재로 바뀝니다.';
    hhConfirm(msg, function(){
      plan.forEach(function(x){
        var v = fxApplyValue(x.src);
        if (!v) return;
        p.slots[x.t.spaceKey + '.' + x.t.itemKey] = v;
      });
      state.fxpPicked = {};
      saveProposal(p, '같은 품목 ' + plan.length + '개 항목에 적용했어요');
      render();
    });
  }
  /* 초기화(v40.36 · 대표 지시 #37603) — 지금 공간의 2 종류 선택 · 3 자재 선택을 기본으로 되돌린다.
     고른 자재(p.slots)를 비우고, 현장에서 직접 더한 종류·숨긴 종류를 기본 구성으로 돌린다.
     직접 입력한 수기 항목(p.manual)은 사람이 적은 값이라 건드리지 않고, 확인 문구에 그렇게 적는다. */
  function fxpResetSpace(){
    var site = currentSite();
    if (!site || !state.canEdit) return;
    var p = proposalOf(site);
    var sp = fxpSpace(p);
    if (!sp) return;
    var nSlot = 0;
    Object.keys(p.slots || {}).forEach(function(k){ if (k.indexOf(sp.key + '.') === 0) nSlot++; });
    var kept = manualOf(p, sp.key).length;
    var msg = '현재 공간의 종류·자재 선택을 초기화하시겠습니까?\n'
      + sp.ko + ' · 고른 자재 ' + nSlot + '개와 종류 구성을 기본으로 되돌립니다.'
      + (kept ? '\n직접 입력한 항목 ' + kept + '개는 그대로 남습니다.' : '');
    hhConfirm(msg, function(){
      Object.keys(p.slots || {}).forEach(function(k){ if (k.indexOf(sp.key + '.') === 0) delete p.slots[k]; });
      /* 현장에서 바꾼 종류 구성(이름·직접 더한 종류)과 숨긴 항목을 기본으로 되돌린다. */
      if (p.layout && p.layout[sp.key]) delete p.layout[sp.key];
      if (p.itemOff && p.itemOff[sp.key]) delete p.itemOff[sp.key];
      state.finCat = '';
      state.finStatus = '';
      state.slotMenu = null;
      fxpEditReset();
      saveProposal(p, sp.ko + ' 선택을 초기화했어요');
      render();
    });
  }
  /* v40.44 — PC 표형은 필터·검색으로 다시 그릴 때 표만 바꾼다(스크롤 유지). render()가 부르는 함수. */
  function fxPcTableWrap(p, sp, kind, all, shown, actHTML){
    if (typeof pcFinTableHTML !== 'function') return '';
    return pcFinTableHTML(p, sp, kind, all, shown, actHTML || '');
  }
  function fxpViewHTML(site, p, rows, c){
    var sp = fxpSpace(p);
    var total = c || fxStats(rows || fxRows(p));
    var allPct = fxPct(total);
    var top = '<div class="fxp-all"><b>전체 마감재</b><span class="fxp-bar"><i style="width:' + allPct + '%"></i></span>'
      + '<em>' + allPct + '%</em><span class="fxp-n">' + total.done + ' / ' + total.n + '</span></div>';
    if (!sp){
      return '<section class="fxp">' + top
        + '<p class="fxp-none">아직 공간이 없어요.<br><b>+ 추가</b>로 공간을 먼저 만들어 주세요.</p></section>';
    }
    var groups = fxpGroups(p, sp);
    var kind = fxpKind(groups);
    var g = null;
    for (var i = 0; i < groups.length; i++) if (groups[i].name === kind) g = groups[i];
    var all = (rows || fxRows(p)).filter(function(x){ return x.spaceKey === sp.key && x.group === kind; });
    var f = fxpFilter();
    var edit = state.fxpEdit === true;
    var shown = all.filter(function(x){
      var st = fxStatusOf(x);
      if (f === 'fixed') return st === 'fixed';
      if (f === 'empty') return st !== 'fixed';
      return true;
    });
    var fchip = function(v, label, n){
      var on = f === v;
      return '<button type="button" class="fxp-f' + (on ? ' on' : '') + '" data-act="fxp-filter" data-f="' + v + '" aria-pressed="' + (on ? 'true' : 'false') + '">'
        + (v === 'fixed' ? fxS('check') : (v === 'empty' ? fxS('circle') : '')) + label + ' <b>' + n + '</b></button>';
    };
    var cards = shown.map(function(x){ return fxpCardHTML(x, p); }).join('')
      + '<button type="button" class="fxp-card fxp-add" data-act="fin-add-slot" data-space="' + esc(sp.key) + '">'
      +   '<span class="fxp-add-ic" aria-hidden="true">' + fxS('plus') + '</span><b>항목 추가</b></button>';
    /* v40.44 — PC에서는 시안(#38859)대로 3단계를 표(테이블)형으로도 본다. 카드형 ↔ 표형 토글. */
    var pcTbl = (typeof pcFinTableOn === 'function') && pcFinTableOn();
    var editBtn = '<button type="button" class="fxp-ebtn' + (edit ? ' on' : '') + '" data-act="fxp-edit"'
      + ' aria-pressed="' + (edit ? 'true' : 'false') + '">' + (edit ? '완료' : '편집') + '</button>';
    var viewToggle = (typeof pcFinViewToggleHTML === 'function') ? pcFinViewToggleHTML() : '';
    var chipsRow = pcTbl
      ? ''
      : '<div class="fxp-fchips">' + fchip('', '전체', g ? g.n : 0) + fchip('fixed', '선택', g ? g.done : 0) + fchip('empty', '미선택', g ? (g.n - g.done) : 0)
        + editBtn + viewToggle + '</div>';
    return '<section class="fxp">' + top
      + '<div class="fxp-sh"><i class="fxp-no">1</i><b>공간 선택</b></div>' +fxpSpaceChipsHTML(p)
      + '<div class="fxp-sh"><i class="fxp-no">2</i><b>종류 선택</b>'
      /* v40.36 — 이 공간의 종류·자재 선택을 한 번에 초기화(대표 지시 #37603). */
      +   '<button type="button" class="fxp-reset" data-act="fxp-reset" aria-label="' + esc(sp.ko) + ' 종류·자재 선택 초기화">' + fxS('undo') + '초기화</button></div>'
      +   (groups.length ? fxpKindChipsHTML(p, sp, groups)
            : '<p class="fxp-none">이 공간에는 아직 종류가 없어요. <b>+ 추가</b>로 만들어 주세요.</p>')
      + fxpProgHTML(p, sp)
      + '<div class="fxp-sh fxp-sh3"><i class="fxp-no">3</i><b>자재 선택</b>'
      +   (kind ? '<em>' + esc(kind) + ' · ' + (g ? g.n : 0) + '개 항목</em>' : '')
      + '</div>'
      + chipsRow
      + (edit ? fxpEditBarHTML(p) : '')
      + (shown.length ? '' : '<p class="fxp-none">조건에 맞는 항목이 없어요.</p>')
      + '<div class="fxp-grid"' + (pcTbl ? ' hidden' : '') + '>' + cards + '</div>'
      + (pcTbl ? fxPcTableWrap(p, sp, kind, all, shown, editBtn) : '')
      + '</section>';
  }
  /* ② 종류 추가 — 지금 고른 공간(종류)에 새 항목 묶음을 더한다(저장은 `항목 관리`와 같은 곳). */
  function fxpAddKind(){
    var site = currentSite();
    if (!site || !state.canEdit) return;
    var p = proposalOf(site);
    var sp = fxpSpace(p);
    if (!sp) return;
    if (finKindOfSpace(sp) === 'common'){ toast('공통 구역에는 종류를 더할 수 없어요'); return; }
    openAsk({ title: '종류 추가', note: sp.ko + ' 공간에만 새 종류(항목 묶음)를 더합니다.', value: '', max: 16 }).then(function(r){
      if (!r || !r.value) return;
      if (!fxAddKindToSpace(sp, r.value)) return;
      if (state.tab === 'finish') render();
      toast('종류를 추가했어요');
    });
  }
  /* ② 종류 삭제 — 이 현장 목록에서만 숨긴다(고른 자재는 남고 `기본 항목 복원`으로 돌아온다). */
  function fxpDeleteKind(name){
    var site = currentSite();
    if (!site || !name || !state.canEdit) return;
    var p = proposalOf(site);
    var sp = fxpSpace(p);
    if (!sp) return;
    var groups = fxCatGroups(p, sp);
    var g = null;
    for (var i = 0; i < groups.length; i++) if (groups[i].name === name) g = groups[i];
    if (!g) return;
    if (!g.rows.length){ toast('이 종류에는 항목이 없어요'); return; }
    var keys = g.rows.map(function(r){ return r.k; });
    hhConfirm('「' + name + '」 종류와 그 안 항목 ' + keys.length + '개를 이 현장 목록에서 숨길까요?\n고른 마감재는 지워지지 않고, `공간 관리 → 복원`으로 언제든 다시 보입니다.', function(){
      var lay = ensureLayout(p, sp);
      p.layout[sp.key] = lay.filter(function(x){ return keys.indexOf(x.k) < 0; });
      if (!p.itemOff || typeof p.itemOff !== 'object') p.itemOff = {};
      var off = Array.isArray(p.itemOff[sp.key]) ? p.itemOff[sp.key].slice() : [];
      keys.forEach(function(k){ if (off.indexOf(k) < 0) off.push(k); });
      p.itemOff[sp.key] = off.slice(0, 24);
      state.finCat = '';
      saveProposal(p, '종류를 숨겼어요');
      render();
    });
  }
