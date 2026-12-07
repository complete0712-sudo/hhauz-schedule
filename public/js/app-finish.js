/* 하우즈 현장공정표 — 마감재 관리 화면 (v38.47 시안 개편)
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

  var FX_BRONZE = '#7A5E42';

  var FX_ICO = {
    back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M19 12H5"/><path d="m11 6-6 6 6 6"/></svg>',
    caret: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9.5 6 6 6-6"/></svg>',
    bell: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M10.27 21a2 2 0 0 0 3.46 0"/><path d="M3.26 15.33A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.67C19.41 13.96 18 12.5 18 8A6 6 0 0 0 6 8c0 4.5-1.41 5.96-2.74 7.33"/></svg>',
    bellOff: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M10.27 21a2 2 0 0 0 3.46 0"/><path d="M3.26 15.33A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.67C19.41 13.96 18 12.5 18 8A6 6 0 0 0 6 8c0 4.5-1.41 5.96-2.74 7.33"/><line x1="3" y1="3" x2="21" y2="21" stroke-width="2"/></svg>',
    dots: '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="5.5" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="18.5" cy="12" r="1.7"/></svg>',
    search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><circle cx="11" cy="11" r="6.6"/><path d="m16 16 4.2 4.2"/></svg>',
    filter: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 7h16M7 12h10M10 17h4"/></svg>',
    plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
    layer: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="m12 3 9 5-9 5-9-5 9-5z"/><path d="m3 13 9 5 9-5"/><path d="m3 17 9 5 9-5"/></svg>',
    pic: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="3.6" y="5" width="16.8" height="14" rx="3.2"/><path d="m6.6 16.2 3.6-3.3 2.5 2.1 2.2-1.8 2.5 2.2"/><circle cx="15.5" cy="9.5" r="1.1"/></svg>',
    check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12.5 4.6 4.6L19 6.6"/></svg>',
    alert: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M12 8v5"/><path d="M12 16.6h.01"/></svg>',
    circle: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><circle cx="12" cy="12" r="7.2"/></svg>',
    chev: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m9.5 5.5 7 6.5-7 6.5"/></svg>',
    pen: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h4l10-10a2.1 2.1 0 0 0-3-3L5 17z"/><path d="m14.5 6.5 3 3"/></svg>'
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
            label: r.label, itemKey: r.k, v: r.v, st: r.st,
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

  /* 대표 사진 — 현장에 넣어 둔 마감사진이 있으면 그 사진, 없으면 기본 웜톤 인테리어. */
  function fxHeroSrc(p){
    /* v38.49 — 현장에 넣어 둔 시공 중 사진 대신, 항상 같은 세련된 웜톤 인테리어 기본 이미지를 쓴다. */
    return '/img/finish-hero.jpg';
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
      + '<button type="button" data-act="fx-scroll" data-to="fxCommon"><span>공통 항목</span><em>여러 공간 함께 적용</em></button>'
      + '<button type="button" data-act="fx-scroll" data-to="fxTail"><span>줄눈 · 추가 항목</span><em>케라폭시 · 자재/제품</em></button>'
      + '<button type="button" data-act="prop-open-finish"><span>고객 제안서</span><em>A4 13장</em></button>'
      + '<button type="button" data-act="fin-print"><span>PDF · 인쇄</span><em>마감재 리스트</em></button>';
    return '<header class="fx-head">'
      + '<button type="button" class="fx-hbtn" data-act="go-home" aria-label="홈으로 돌아가기">' + fxS('back') + '</button>'
      + '<button type="button" class="fx-site" data-act="fx-site" aria-expanded="false" aria-label="현장 전환">'
      +   '<b>' + esc(site.name) + '</b>' + fxS('caret')
      + '</button>'
      + '<div class="fx-hact">'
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
      + '<div class="fx-hero-t"><h1>' + esc(site.name) + '</h1><p>인테리어 마감재 관리</p></div>'
      + '</div>';
  }
  function fxProgressHTML(c){
    var pct = fxPct(c);
    return '<section class="fx-prog">'
      + '<div class="fx-prog-l">'
      +   '<span class="fx-prog-k">마감재 진행률</span>'
      +   '<div class="fx-pctrow">'
      +     '<b class="fx-pct">' + pct + '%</b>'
      +     '<span class="fx-prog-sub">전체 <b>' + c.n + '</b>개 중 <b>' + c.done + '</b>개 진행</span>'
      +   '</div>'
      +   '<div class="fx-pbar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + pct + '"><span style="width:' + pct + '%"></span></div>'
      + '</div>'
      + '<div class="fx-prog-r">'
      +   '<div class="fx-strow"><i class="fx-dot is-done">' + fxS('check') + '</i><span>선택 완료</span><b>' + c.done + '</b></div>'
      +   '<div class="fx-strow"><i class="fx-dot is-empty">' + fxS('circle') + '</i><span>미선택</span><b>' + c.empty + '</b></div>'
      +   (c.todo ? '<div class="fx-strow"><i class="fx-dot is-todo">' + fxS('circle') + '</i><span>미정</span><b>' + c.todo + '</b></div>' : '')
      + '</div>'
      + '</section>';
  }
  function fxChipsHTML(){
    var scope = fxScope();
    var f = state.finStatus || '';
    return '<div class="fx-pills">'
      + '<button type="button" class="fx-pill' + (!scope ? ' on' : '') + '" data-act="fx-scope" data-scope="" aria-pressed="' + (!scope ? 'true' : 'false') + '">전체</button>'
      + '<button type="button" class="fx-pill' + (scope === 'common' ? ' on' : '') + '" data-act="fx-scope" data-scope="common" aria-pressed="' + (scope === 'common' ? 'true' : 'false') + '">공통 적용</button>'
      + '<button type="button" class="fx-pill' + (scope === '__indiv' ? ' on' : '') + '" data-act="fx-scope" data-scope="__indiv" aria-pressed="' + (scope === '__indiv' ? 'true' : 'false') + '">개별 설정</button>'
      + '<button type="button" class="fx-pill-f' + (f ? ' on' : '') + '" data-act="fx-filter" aria-label="상태 필터" aria-pressed="' + (f ? 'true' : 'false') + '">' + fxS('filter') + '</button>'
      + '</div>';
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
      + ((state.finItem || state.finStatus || state.finQ) ? ''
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

  /* ---------- 화면 ---------- */
  function fxLiveHTML(site, p){
    var rows = fxRows(p);
    var c = fxStats(rows);
    var shown = fxFiltered(rows);
    var gs = groutOf(p);
    return '<div class="fx-live">'
      + fxHeaderHTML(site)
      + '<div class="fx-scroll">'
      +   '<div class="fx-top">'
      +     fxHeroHTML(site, p)
      +     fxProgressHTML(c)
      +   '</div>'
      +   fxChipsHTML()
      +   fxTilesHTML(p, rows)
      +   fxBarHTML(rows, shown)
      +   '<div class="fx-cards" id="fxCards">' + fxBelowHTML(p, rows, shown) + '</div>'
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
  function fxAfterPaint(view){
    if (!view) return;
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
      var fel = view.querySelector('.fx-card[data-row="' + flashKey + '"]');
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
