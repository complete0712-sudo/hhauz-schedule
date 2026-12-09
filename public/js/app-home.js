/* 오하우 — v40.48 홈 카테고리 개인화 UI
   · 카테고리 헤더 오른쪽 `편집` 알약 → 이름 · 아이콘 · 순서 · 숨김 · 삭제를 한 자리에서
   · 제목을 누르면 그 자리에서 이름 수정(Enter 저장 · ESC 취소)
   · `카테고리 관리` 시트 — 숨긴 카테고리 다시 보이기 · 새 카테고리 추가 · 초기화
   저장은 app-photos.js 의 homeLayout 계열 함수가 서버(homeLayout) + 이 기기에 함께 한다. */
'use strict';

var HC = { view: '', id: '' };

function hcOverlay(){
  var ov = document.getElementById('homeCatOverlay');
  if (ov) return ov;
  ov = document.createElement('div');
  ov.id = 'homeCatOverlay';
  ov.className = 'overlay';
  ov.hidden = true;
  ov.addEventListener('click', function(ev){ if (ev.target === ov) hcClose(); });
  document.body.appendChild(ov);
  return ov;
}
function hcClose(){
  var ov = document.getElementById('homeCatOverlay');
  if (ov) ov.hidden = true;
  HC.view = ''; HC.id = '';
}
function hcCats(){ return (typeof homeCatsResolved === 'function') ? homeCatsResolved() : []; }
function hcCat(id){
  var cats = hcCats();
  for (var i = 0; i < cats.length; i++) if (cats[i].id === id) return cats[i];
  return null;
}
function hcIndexOf(id){
  var cats = hcCats();
  for (var i = 0; i < cats.length; i++) if (cats[i].id === id) return i;
  return -1;
}
/* 지금 목록을 고쳐 저장한다(화면은 부르는 쪽이 다시 그린다). */
function hcApply(mut){
  var cats = hcCats();
  mut(cats);
  if (typeof homeLayoutWrite === 'function' && typeof homeLayoutSnapshot === 'function'){
    homeLayoutWrite(homeLayoutSnapshot(cats));
  }
}
/* 이름만 바꿀 때 — 시트·홈의 제목 글자만 그 자리에서 바꾼다(입력 커서 유지). */
function hcPatchTitle(id, title){
  var els = document.querySelectorAll('[data-cat-id="' + id + '"] .hm2-ct');
  for (var i = 0; i < els.length; i++) els[i].textContent = title;
}
function hcSetTitle(id, title){
  var t = homeLayoutCleanTitle(title);
  hcApply(function(cats){
    for (var i = 0; i < cats.length; i++) if (cats[i].id === id) cats[i].title = t;
  });
  hcPatchTitle(id, t);
  return t;
}
function hcSetIcon(id, icon){
  if (typeof UI_ICON === 'undefined' || !UI_ICON[icon]) return;
  hcApply(function(cats){
    for (var i = 0; i < cats.length; i++) if (cats[i].id === id) cats[i].icon = icon;
  });
  render();
  hcRender();
}
function hcMove(id, dir){
  var idx = hcIndexOf(id);
  if (idx < 0) return;
  var to = idx + (Number(dir) || 0);
  if (to < 0 || to >= hcCats().length) return;
  hcApply(function(cats){
    var it = cats.splice(idx, 1)[0];
    cats.splice(to, 0, it);
  });
  render();
  hcRender();
  toast('순서를 바꿨어요');
}
function hcToggleHidden(id){
  var c = hcCat(id);
  if (!c) return;
  var next = !c.hidden;
  hcApply(function(cats){
    for (var i = 0; i < cats.length; i++) if (cats[i].id === id) cats[i].hidden = next;
  });
  render();
  hcRender();
  toast(next ? '카테고리를 숨겼어요 · 여기서 언제든 다시 표시할 수 있어요' : '카테고리를 다시 표시했어요');
}
function hcAdd(){
  var list = hcCats();
  var id = 'u' + Date.now().toString(36);
  var n = 1;
  while (hcCat('u' + n)) n++;
  hcApply(function(cats){
    /* 편집 중인 목록(cats)에 그대로 넣는다 — 따로 읽은 목록에 넣으면 저장본에 반영되지 않는다. */
    cats.push({ id: id, title: '새 카테고리', icon: 'taskadd', g: '', hidden: false, items: [], custom: true, cols: 3 });
  });
  HC.view = 'cat'; HC.id = id;
  render();
  hcRender();
  setTimeout(function(){ var i = document.getElementById('hcName'); if (i){ i.focus(); i.select(); } }, 80);
}
function hcDelete(id){
  var c = hcCat(id);
  if (!c) return;
  if (!c.custom){ toast('기본 카테고리는 삭제할 수 없어요 · 숨김으로 감출 수 있습니다', null, 3200); return; }
  if (c.items.length){
    toast('타일 ' + c.items.length + '개가 있어 삭제할 수 없어요 · 타일을 다른 카테고리로 먼저 옮겨 주세요', null, 4200);
    return;
  }
  hhConfirm('`' + c.title + '` 카테고리를 삭제할까요?\n업무 데이터는 지워지지 않습니다(빈 카테고리만 사라집니다).', function(){
    hcApply(function(cats){
      for (var i = 0; i < cats.length; i++) if (cats[i].id === id) { cats.splice(i, 1); break; }
    });
    HC.view = 'list'; HC.id = '';
    render();
    hcRender();
    toast('카테고리를 삭제했어요');
  }, '삭제', '취소');
}
function hcResetAsk(){
  hhConfirm('홈 카테고리의 순서 · 이름 · 아이콘 · 숨김을 처음 상태로 되돌릴까요?\n공정·계약·현장 같은 업무 데이터는 그대로 남습니다.', function(){
    if (typeof homeLayoutReset === 'function') homeLayoutReset();
    HC.view = 'list'; HC.id = '';
    hcClose();   /* 초기화 뒤에는 창도 닫아 홈을 바로 보여 준다 */
  }, '되돌리기', '취소');
}

/* ---------- 시트 ---------- */
function hcOpen(id){
  if (!state.canEdit || PARTNER_MODE || CLIENT_MODE) return;
  HC.view = id ? 'cat' : 'list';
  HC.id = id || '';
  /* v40.58 — 이 기기 사용자를 아직 고르지 않았고 직원이 등록돼 있으면, 먼저 '누구의 홈인지' 고른다. */
  if (hcMembers().length && typeof homeMeAsked === 'function' && !homeMeAsked()){
    HC.after = { view: HC.view, id: HC.id };
    HC.view = 'me';
  }
  hcRender();
  var ov = hcOverlay();
  ov.hidden = false;
}
function hcHeadHTML(title, sub){
  return '<div class="hc-h"><div><h2 id="hcTitle">' + esc(title) + '</h2>'
    + (sub ? '<p class="hc-sub">' + esc(sub) + '</p>' : '') + '</div>'
    + '<button type="button" class="addr-close" data-act="hc-close" aria-label="닫기">'
    + '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>'
    + '</button></div>';
}
/* ---------- v40.58 직원별 홈: 이 기기를 쓰는 사람 ---------- */
function hcMembers(){
  return (Array.isArray(state.teamMembers) ? state.teamMembers : []).filter(function(m){ return m && m.id && m.name; });
}
function hcMeBarHTML(){
  var list = hcMembers();
  if (!list.length){
    return '<div class="hc-me"><span class="hc-me-l">누구의 홈</span><b>회사 공통</b>'
      + '<button type="button" class="hc-me-ch" data-act="hc-members">직원등록</button></div>';
  }
  var nm = (typeof homeMeName === 'function' && homeMeName()) || '';
  return '<div class="hc-me"><span class="hc-me-l">누구의 홈</span><b>' + (nm ? esc(nm) + ' 님' : '회사 공통') + '</b>'
    + '<button type="button" class="hc-me-ch" data-act="hc-me-pick">바꾸기</button></div>';
}
function hcMeHTML(){
  var me = (typeof homeMeId === 'function') ? homeMeId() : '';
  var btns = hcMembers().map(function(m){
    return '<button type="button" class="hc-me-opt' + (m.id === me ? ' on' : '') + '" data-act="hc-me" data-id="' + esc(m.id) + '"'
      + ' aria-pressed="' + (m.id === me) + '">' + esc(m.name) + (m.role ? '<small>' + esc(m.role) + '</small>' : '') + '</button>';
  }).join('');
  return hcHeadHTML('누구의 홈인가요?', '이름을 고르면 홈 구성이 그 직원에게만 저장돼요')
    + '<div class="hc-body">'
    +   '<div class="hc-me-list">' + btns + '</div>'
    +   '<button type="button" class="hc-me-opt hc-me-common' + (me ? '' : ' on') + '" data-act="hc-me" data-id="">회사 공통 홈(이름 안 고름)</button>'
    +   '<p class="hc-note">이 기기에 한 번만 고르면 됩니다. 같은 이름을 고른 휴대폰·PC는 같은 홈이 보이고, 다른 직원의 홈은 바뀌지 않아요. '
    +   '처음 고르면 지금 보던 홈 구성을 그대로 가져가서 시작합니다.</p>'
    + '</div>';
}
function hcMeChoose(id){
  if (typeof homeMeSet === 'function') homeMeSet(id);
  var nm = (typeof homeMeName === 'function' && homeMeName()) || '';
  toast(id && nm ? nm + ' 님의 홈으로 바꿨어요' : '회사 공통 홈을 고쳐요');
  var nx = HC.after || { view: 'list', id: '' };
  HC.after = null;
  HC.view = nx.view === 'cat' && hcCat(nx.id) ? 'cat' : 'list';
  HC.id = HC.view === 'cat' ? nx.id : '';
  hcRender();
}

function hcListHTML(){
  var cats = hcCats();
  var rows = cats.map(function(c, i){
    var lid = 'hc-row-' + c.id;
    var ic = (UI_ICON[c.icon] || UI_ICON.menu || '');
    return '<li class="hc-row' + (c.hidden ? ' off' : '') + '">'
      + '<button type="button" class="hc-pick" data-act="hc-cat" data-id="' + esc(c.id) + '">'
      +   '<i class="hc-ic" aria-hidden="true">' + ic + '</i>'
      +   '<span class="hc-nm">' + esc(c.title) + '</span>'
      +   (c.hidden ? '<em class="hc-badge">숨김</em>' : '')
      +   '<span class="hc-ct">타일 ' + (c.items || []).length + '</span>'
      + '</button>'
      + '<div class="hc-rows" role="group" aria-label="순서 이동">'
      +   '<button type="button" data-act="hc-move" data-id="' + esc(c.id) + '" data-dir="-1" aria-label="위로"' + (i === 0 ? ' disabled' : '') + '>↑</button>'
      +   '<button type="button" data-act="hc-move" data-id="' + esc(c.id) + '" data-dir="1" aria-label="아래로"' + (i === cats.length - 1 ? ' disabled' : '') + '>↓</button>'
      + '</div></li>';
  }).join('');
  return hcHeadHTML('카테고리 관리', '순서 · 이름 · 숨김을 바꾸거나 새 카테고리를 만들 수 있어요')
    + hcMeBarHTML()
    + '<ul class="hc-list">' + rows + '</ul>'
    + '<div class="hc-foot">'
    +   '<button type="button" class="btn sm" data-act="hc-add">+ 카테고리 추가</button>'
    +   '<button type="button" class="btn sm ghost" data-act="hc-reset">초기화</button>'
    + '</div>'
    + '<p class="hc-note">홈에서 카테고리 제목을 350ms 꾹 누르면 순서를, 타일을 꾹 누르면 다른 카테고리로 옮길 수 있어요. 숨긴 카테고리는 업무 데이터와 기능을 그대로 둔 채 홈에서만 가립니다.</p>';
}
function hcCatHTML(){
  var c = hcCat(HC.id);
  if (!c) return hcListHTML();
  var icons = (typeof HOME_LAYOUT_ICONS !== 'undefined' ? HOME_LAYOUT_ICONS : []).map(function(k){
    if (!UI_ICON[k]) return '';
    return '<button type="button" class="hc-iconic' + (c.icon === k ? ' on' : '') + '" data-act="hc-icon" data-icon="' + k + '"'
      + ' aria-label="' + k + '" aria-pressed="' + (c.icon === k) + '"><i aria-hidden="true">' + UI_ICON[k] + '</i></button>';
  }).join('');
  var idx = hcIndexOf(c.id), n = hcCats().length;
  return hcHeadHTML('카테고리 편집', '이름 · 아이콘 · 순서 · 표시를 바꿉니다')
    + '<div class="hc-body">'
    +   '<button type="button" class="hc-back" data-act="hc-list">‹ 카테고리 관리</button>'
    +   '<label class="hc-f"><span>이름</span>'
    +     '<input id="hcName" maxlength="20" value="' + esc(c.title) + '" placeholder="카테고리 이름" autocomplete="off"></label>'
    +   '<div class="hc-f"><span>아이콘</span><div class="hc-icons">' + icons + '</div></div>'
    +   '<div class="hc-f"><span>순서</span><div class="hc-order">'
    +     '<button type="button" class="btn sm ghost" data-act="hc-move" data-id="' + esc(c.id) + '" data-dir="-1"' + (idx === 0 ? ' disabled' : '') + '>↑ 위로</button>'
    +     '<button type="button" class="btn sm ghost" data-act="hc-move" data-id="' + esc(c.id) + '" data-dir="1"' + (idx === n - 1 ? ' disabled' : '') + '>↓ 아래로</button>'
    +   '</div></div>'
    +   '<div class="hc-f"><span>표시</span>'
    +     '<button type="button" class="btn sm' + (c.hidden ? '' : ' ghost') + ' hc-hide" data-act="hc-hide" data-id="' + esc(c.id) + '">'
    +     (c.hidden ? '홈에 다시 표시' : '홈에서 숨기기') + '</button></div>'
    +   (c.custom ? '<div class="hc-f"><span>삭제</span>'
    +     '<button type="button" class="btn sm ghost hc-del" data-act="hc-del" data-id="' + esc(c.id) + '">카테고리 삭제</button></div>' : '')
    +   '<p class="hc-note">' + (c.custom
        ? '타일이 남아 있으면 삭제되지 않아요 — 타일을 다른 카테고리로 옮긴 뒤 삭제해 주세요.'
        : '기본 카테고리는 삭제되지 않아요 · 숨김으로 홈에서만 감출 수 있습니다.') + '</p>'
    + '</div>';
}
function hcRender(){
  if (!HC.view) return;
  var ov = hcOverlay();
  var inner = HC.view === 'me' ? hcMeHTML() : HC.view === 'cat' ? hcCatHTML() : hcListHTML();
  ov.innerHTML = '<div class="sheet hc-sheet" role="dialog" aria-modal="true" aria-labelledby="hcTitle">'
    + '<div class="grab"></div>' + inner + '</div>';
  delete ov.__hhauzSoft;
}

/* ---------- 홈 제목 눌러 바로 수정 ---------- */
function homeCatRenameStart(id){
  var list = document.querySelectorAll('[data-cat-id="' + id + '"] .hm2-ct');
  var host = null;
  for (var i = 0; i < list.length; i++){
    if (list[i].getClientRects().length){ host = list[i]; break; }
  }
  if (!host) host = list[0] || null;
  if (!host || host.querySelector('input')) return;
  var cur = host.textContent || '';
  host.innerHTML = '<input class="hm2-renin" maxlength="20" value="' + esc(cur) + '" aria-label="카테고리 이름">';
  var inp = host.querySelector('input');
  var done = false;
  function commit(ok){
    if (done) return;
    done = true;
    var v = ok ? homeLayoutCleanTitle(inp.value, cur) : cur;
    if (v !== cur){
      hcSetTitle(id, v);
      toast('카테고리 이름을 바꿨어요');
    }
    render();
  }
  inp.addEventListener('keydown', function(e){
    if (e.key === 'Enter'){ e.preventDefault(); commit(true); }
    else if (e.key === 'Escape' || e.key === 'Esc'){ e.preventDefault(); commit(false); }
  });
  inp.addEventListener('blur', function(){ commit(true); });
  try { inp.focus(); inp.select(); } catch(e){}
}

/* ---------- 시트 안 입력(이름) ---------- */
function hcBind(){
  document.addEventListener('input', function(ev){
    var t = ev.target;
    if (!t || !t.id || t.id !== 'hcName') return;
    var id = HC.id;
    if (!id) return;
    var t2 = homeLayoutCleanTitle(t.value, '카테고리');
    hcApply(function(cats){
      for (var i = 0; i < cats.length; i++) if (cats[i].id === id) cats[i].title = t2;
    });
    hcPatchTitle(id, t2);
  }, true);
  document.addEventListener('focusout', function(ev){
    var t = ev.target;
    if (!t || !t.id || t.id !== 'hcName') return;
    var v = homeLayoutCleanTitle(t.value, '카테고리');
    t.value = v;
    hcPatchTitle(HC.id, v);
    render();
  }, true);
}

/* ---------- 클릭 동작 ---------- */
function homeCatAct(act, el){
  var id = el.getAttribute('data-id') || '';
  switch (act){
    case 'hc-open': hcOpen(id); return true;
    case 'hc-manage': hcOpen(''); return true;
    case 'hc-cat': HC.view = 'cat'; HC.id = id; hcRender(); return true;
    case 'hc-list': HC.view = 'list'; HC.id = ''; hcRender(); return true;
    case 'hc-close': hcClose(); return true;
    case 'hc-move': hcMove(id || HC.id, el.getAttribute('data-dir')); return true;
    case 'hc-icon': hcSetIcon(HC.id, el.getAttribute('data-icon')); return true;
    case 'hc-hide': hcToggleHidden(id || HC.id); return true;
    case 'hc-del': hcDelete(id || HC.id); return true;
    case 'hc-add': hcAdd(); return true;
    case 'hc-reset': hcResetAsk(); return true;
    case 'hc-rename': homeCatRenameStart(id); return true;
    case 'hc-me-pick': HC.after = { view: 'list', id: '' }; HC.view = 'me'; hcRender(); return true;
    case 'hc-me': hcMeChoose(id); return true;
    case 'hc-members': hcClose(); if (typeof teamOpenMembers === 'function') teamOpenMembers(); return true;
  }
  return false;
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', hcBind);
else hcBind();
