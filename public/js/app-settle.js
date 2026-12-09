/* 오하우 현장공정표 — 입금 · 계약서 (payments · contracts)
   (public/index.html 한 파일에서 분리 · 원래 실행 순서 그대로)
   index.html > app-core > app-render > app-photos > app-settle > app-actions > app-events 순서로 실행된다. */
'use strict';

  /* 탭한 곳에 닿은 표시를 위에 그려진 것부터 찾는다. */
  function annHit(list, p, W, H, g){
    if (!list || !list.length) return null;
    var px = p.x * W, py = p.y * H;
    var thr = Math.max(14, W * 0.04);
    for (var i = list.length - 1; i >= 0; i--){
      var a = list[i];
      if (a.type === 'text'){
        var box = annTextBox(g, W, H, a);
        if (px >= box.x - 8 && px <= box.x + box.w + 8 && py >= box.y - 6 && py <= box.y + box.lines.length * box.lh + 6) return a;
      } else {
        var pts = a.pts || [];
        var n = Math.floor(pts.length / 2);
        if (!n) continue;
        if (n === 1){
          if (Math.sqrt((px - pts[0] * W) * (px - pts[0] * W) + (py - pts[1] * H) * (py - pts[1] * H)) <= thr) return a;
          continue;
        }
        for (var k = 0; k + 3 < pts.length; k += 2){
          if (distToSeg(px, py, pts[k] * W, pts[k + 1] * H, pts[k + 2] * W, pts[k + 3] * H) <= thr) return a;
        }
      }
    }
    return null;
  }

  /* 글자만 골라 내는 히트 — 글자 모드에서 글자를 잡아 끌면 옮겨진다. */
  function annTextHit(list, p, W, H, g){
    if (!list || !list.length) return null;
    var px = p.x * W, py = p.y * H;
    /* 손가락으로도 한 번에 잡히도록 화면 기준 16px 여유를 둔다. */
    var pad = Math.max(7, W * 0.012, 16 * dragScale(W));
    for (var i = list.length - 1; i >= 0; i--){
      var a = list[i];
      if (!a || a.type !== 'text') continue;
      var box = annTextBox(g, W, H, a);
      if (!box.lines.length) continue;
      var hgt = box.lines.length * box.lh;
      if (px >= box.x - pad && px <= box.x + box.w + pad && py >= box.y - pad && py <= box.y + hgt + pad) return a;
    }
    return null;
  }

  /* 드래그 프리뷰용 배율 — 캔버스 px / 화면(CSS) px. 선·여백을 화면 기준으로 맞춘다. */
  function dragScale(W){
    var cv = inkCanvas();
    return (cv && cv.clientWidth) ? (W / cv.clientWidth) : 1;
  }

  /* 드래그 중 글자 상자(테두리 여백 포함)를 캔버스 좌표로 돌려준다. 드롭 후 그려지는 자리와 같은 계산. */
  function dragRect(g, W, H, a){
    var box = annTextBox(g, W, H, a);
    var k = dragScale(W);
    var pad = Math.max(6 * k, W * 0.009);
    return {
      box: box, k: k, pad: pad,
      x: box.x - pad, y: box.y - pad,
      w: box.w + pad * 2, h: box.lines.length * box.lh + pad * 2
    };
  }

  function annRoundRectPath(g, x, y, w, h, r){
    r = Math.max(0, Math.min(r, w / 2, h / 2));
    g.beginPath();
    g.moveTo(x + r, y);
    g.lineTo(x + w - r, y);
    g.quadraticCurveTo(x + w, y, x + w, y + r);
    g.lineTo(x + w, y + h - r);
    g.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    g.lineTo(x + r, y + h);
    g.quadraticCurveTo(x, y + h, x, y + h - r);
    g.lineTo(x, y + r);
    g.quadraticCurveTo(x, y, x + r, y);
    g.closePath();
  }

  /* 끌고 있는 글자 아래 — 은은한 판과 그림자로 살짝 들린 느낌, 사진 전체로 뻗는 십자 가이드선. */
  function paintDragLift(g, W, H, dr){
    var r = dragRect(g, W, H, dr.ann);
    var k = r.k;
    var box = r.box;
    var cx = box.x + box.w / 2;
    var cy = box.y + box.lines.length * box.lh / 2;

    g.save();
    annRoundRectPath(g, r.x, r.y, r.w, r.h, 5 * k);
    g.fillStyle = 'rgba(24,23,22,.26)';
    g.shadowColor = 'rgba(0,0,0,.62)';
    g.shadowBlur = 18 * k;
    g.shadowOffsetY = 7 * k;
    g.fill();
    g.restore();

    /* 가로·세로 정렬 보조선 — 사진 끝까지. 중앙에 붙으면 밝고 길게 강조. */
    g.save();
    g.setLineDash([5 * k, 4 * k]);
    g.lineWidth = Math.max(1, 1 * k);
    g.strokeStyle = 'rgba(255,255,255,.45)';
    if (dr.snapX){
      g.setLineDash([9 * k, 3 * k]);
      g.lineWidth = Math.max(1, 1.6 * k);
      g.strokeStyle = 'rgba(255,255,255,.86)';
      g.shadowColor = 'rgba(255,255,255,.5)';
      g.shadowBlur = 6 * k;
    }
    g.beginPath(); g.moveTo(cx, 0); g.lineTo(cx, H); g.stroke();
    g.setLineDash([5 * k, 4 * k]);
    g.lineWidth = Math.max(1, 1 * k);
    g.strokeStyle = 'rgba(255,255,255,.45)';
    g.shadowColor = 'transparent';
    g.shadowBlur = 0;
    if (dr.snapY){
      g.setLineDash([9 * k, 3 * k]);
      g.lineWidth = Math.max(1, 1.6 * k);
      g.strokeStyle = 'rgba(255,255,255,.86)';
      g.shadowColor = 'rgba(255,255,255,.5)';
      g.shadowBlur = 6 * k;
    }
    g.beginPath(); g.moveTo(0, cy); g.lineTo(W, cy); g.stroke();
    g.restore();
  }

  /* 놓일 자리의 1.5px 실선 테두리 + 네 모서리 핸들. */
  function paintDragFrame(g, W, H, dr){
    var r = dragRect(g, W, H, dr.ann);
    var k = r.k;
    g.save();
    g.lineWidth = Math.max(1, 1.5 * k);
    g.strokeStyle = 'rgba(255,255,255,.96)';
    g.shadowColor = 'rgba(0,0,0,.6)';
    g.shadowBlur = 4 * k;
    g.strokeRect(r.x, r.y, r.w, r.h);
    g.shadowBlur = 0;
    g.shadowColor = 'transparent';
    var s = Math.max(4, 7 * k);
    g.fillStyle = 'rgba(255,255,255,.98)';
    g.strokeStyle = 'rgba(0,0,0,.38)';
    g.lineWidth = Math.max(1, 1 * k);
    var cs = [[r.x, r.y], [r.x + r.w, r.y], [r.x, r.y + r.h], [r.x + r.w, r.y + r.h]];
    for (var i = 0; i < 4; i++){
      var hx = cs[i][0] - s / 2, hy = cs[i][1] - s / 2;
      g.fillRect(hx, hy, s, s);
      g.strokeRect(hx, hy, s, s);
    }
    g.restore();
  }

  function startTextDrag(a, isBase, p, e, cv){
    var d = state.draw;
    if (!d) return;
    if (isBase && !state.canEdit){
      toast('저장된 글자는 관리자만 수정·이동할 수 있어요');
      return;
    }
    var g = cv.getContext('2d');
    var W = cv.width, H = cv.height;
    var box = annTextBox(g, W, H, a);
    /* 화면에 보이던(경계 안으로 보정된) 자리에서 그대로 잡히게 기준을 맞춘다. */
    a.x = annRound(box.x / W, 4);
    a.y = annRound(box.y / H, 4);
    d.pointer = pointerId(e);
    d.drag = {
      ann: a, base: !!isBase, moved: false,
      sx: p.x * W, sy: p.y * H,
      ax: a.x, ay: a.y, ox: a.x, oy: a.y,
      cx: (e && e.clientX != null) ? e.clientX : null,
      cy: (e && e.clientY != null) ? e.clientY : null,
      bw: Math.max(1, box.w), bh: Math.max(1, box.lines.length * box.lh),
      snapX: false, snapY: false
    };
    try { if (cv.setPointerCapture && e.pointerId != null) cv.setPointerCapture(e.pointerId); } catch(err){}
    var boxEl = drawEl('ldBox');
    if (boxEl) boxEl.classList.add('is-dragging');
    redrawInk();
    syncDrawUI();
  }

  function dragText(p, cv){
    var d = state.draw;
    var dr = d && d.drag;
    if (!dr || !cv) return false;
    var W = cv.width, H = cv.height;
    var dx = p.x * W - dr.sx, dy = p.y * H - dr.sy;
    /* 글자를 그릴 때와 같은 여백(가로 1.5%, 세로 1%) 안으로 좌표를 맞춘다. */
    var mx = W * 0.015, my = H * 0.01;
    var maxX = Math.max(mx, W - dr.bw - mx);
    var maxY = Math.max(my, H - dr.bh - my);
    var nx = Math.max(mx / W, Math.min(dr.ax + dx / W, maxX / W));
    var ny = Math.max(my / H, Math.min(dr.ay + dy / H, maxY / H));
    /* 사진 한가운데 50% 근처로 오면 살짝 붙는다 — 손끝이 가려도 놓일 자리가 바로 보인다. */
    var k = dragScale(W);
    var tol = 10 * k;
    dr.snapX = false;
    dr.snapY = false;
    if (Math.abs(nx * W + dr.bw / 2 - W / 2) <= tol){
      nx = Math.max(mx / W, Math.min((W / 2 - dr.bw / 2) / W, maxX / W));
      dr.snapX = true;
    }
    if (Math.abs(ny * H + dr.bh / 2 - H / 2) <= tol){
      ny = Math.max(my / H, Math.min((H / 2 - dr.bh / 2) / H, maxY / H));
      dr.snapY = true;
    }
    dr.ann.x = annRound(nx, 4);
    dr.ann.y = annRound(ny, 4);
    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) dr.moved = true;
    /* 어디에 놓이는지 숫자로도 바로 보이게 — 중앙에 붙으면 그 사실을 적는다. */
    var cnt = drawEl('ldCount');
    if (cnt){
      cnt.textContent = (dr.snapX && dr.snapY) ? '옮기는 중 · 가운데'
        : dr.snapX ? '옮기는 중 · 가로 가운데'
        : dr.snapY ? '옮기는 중 · 세로 가운데'
        : '옮기는 중 · ' + Math.round(nx * 100) + '%, ' + Math.round(ny * 100) + '%';
    }
    redrawInk();
    return true;
  }

  async function endTextDrag(){
    var d = state.draw;
    var dr = d && d.drag;
    if (!dr) return false;
    d.drag = null;
    d.pointer = null;
    var boxEl = drawEl('ldBox');
    if (boxEl) boxEl.classList.remove('is-dragging');
    redrawInk();
    syncDrawUI();
    if (!dr.moved){
      /* 드래그 없이 탭 — 그 글자를 바로 고칠 수 있게 편집창을 연다. */
      if (!dr.base || state.canEdit) openTextEdit(dr.ann, dr.base, { clientX: dr.cx, clientY: dr.cy });
      return true;
    }
    if (dr.base && dr.moved) await persistMovedText(dr.ann, dr.ox, dr.oy);
    return true;
  }

  /* 관리자가 저장된 글자를 옮겼을 때 — 새 좌표만 서버에 남긴다. */
  async function persistMovedText(ann, ox, oy){
    var d = state.draw;
    if (!d || !state.canEdit) return;
    d.busy = true;
    state.saving++;
    renderSync();
    syncDrawUI();
    try {
      var body = await apiPost(withToken({
        action: 'move-photo-annotation',
        siteId: d.siteId, taskId: d.taskId, fileId: d.fileId,
        annotationId: ann.id, x: ann.x, y: ann.y
      }));
      applyServerState(body);
      var list = loadTasks(d.siteId);
      var idx = findTask(list, d.taskId);
      d.base = idx >= 0 ? annotationsOf(list[idx], d.fileId).slice() : [];
      redrawInk();
      toast('글자 위치를 저장했어요');
    } catch(err){
      ann.x = ox;
      ann.y = oy;
      redrawInk();
      toast((err && err.message) || '글자 위치를 저장하지 못했어요', 'err', 4200);
    }
    d.busy = false;
    state.saving--;
    renderSync();
    syncDrawUI();
  }

  function drawStart(e){
    var d = state.draw, cv = inkCanvas();
    if (!d || d.busy || !cv || d.editing) return;
    if (d.pointer != null) return;
    if (e.pointerType === 'mouse' && e.button != null && e.button !== 0) return;
    if (e.preventDefault) e.preventDefault();
    var p = drawPoint(e, cv);
    if (!p) return;

    if (d.mode === 'text'){
      var hitG = cv.getContext('2d');
      var own = annTextHit(d.items, p, cv.width, cv.height, hitG);
      if (own){ startTextDrag(own, false, p, e, cv); return; }
      var saved = annTextHit(d.base, p, cv.width, cv.height, hitG);
      if (saved){ startTextDrag(saved, true, p, e, cv); return; }
      openTextEditor(p, e);
      return;
    }
    if (d.mode === 'erase'){ eraseAt(p, cv); return; }

    d.pointer = pointerId(e);
    try { if (cv.setPointerCapture && e.pointerId != null) cv.setPointerCapture(e.pointerId); } catch(err){}
    var item = {
      id: annNewId(),
      type: 'stroke',
      color: d.color,
      w: DRAW_WIDTHS[d.width] || DRAW_WIDTHS.normal,
      pts: [annRound(p.x, 3), annRound(p.y, 3)]
    };
    d.items.push(item);
    paintAnnIncrement(cv.getContext('2d'), cv.width, cv.height, item);
    syncDrawUI();
  }

  function drawMove(e){
    var d = state.draw, cv = inkCanvas();
    if (!d || !cv || d.pointer == null || d.editing) return;
    if (pointerId(e) !== d.pointer) return;
    if (e.preventDefault) e.preventDefault();
    if (d.drag){
      var dp = drawPoint(e, cv);
      if (dp) dragText(dp, cv);
      return;
    }
    var item = d.items[d.items.length - 1];
    if (!item || item.type !== 'stroke') return;
    var n = item.pts.length / 2;
    if (n >= ANN_MAX_POINTS) return;
    var p = drawPoint(e, cv);
    if (!p) return;
    var lx = item.pts[(n - 1) * 2] * cv.width, ly = item.pts[(n - 1) * 2 + 1] * cv.height;
    if (Math.abs(p.x * cv.width - lx) < 1.2 && Math.abs(p.y * cv.height - ly) < 1.2) return;
    item.pts.push(annRound(p.x, 3), annRound(p.y, 3));
    paintAnnIncrement(cv.getContext('2d'), cv.width, cv.height, item);
  }

  function drawEnd(e){
    var d = state.draw;
    if (!d) return;
    if (e && e.pointerId != null && d.pointer != null && e.pointerId !== d.pointer) return;
    if (d.drag){ endTextDrag(); return; }
    if (d.pointer == null) return;
    d.pointer = null;
    redrawInk();
    syncDrawUI();
  }

  function setDrawColor(color){
    var d = state.draw;
    if (!d || ANN_COLORS.indexOf(color) < 0) return;
    d.color = color;
    if (d.mode === 'erase') d.mode = 'pen';
    syncDrawUI();
  }

  function setDrawWidth(w){
    var d = state.draw;
    if (!d || !DRAW_WIDTHS[w]) return;
    d.width = w;
    syncDrawUI();
  }

  function setDrawMode(mode){
    var d = state.draw;
    if (!d) return;
    if (d.drag) return;
    if (d.editing) cancelText();
    d.mode = (mode === 'text' || mode === 'erase') ? mode : 'pen';
    syncDrawUI();
  }

  /* ---------- 글자 입력 ---------- */

  function placeTextEditor(cx, cy){
    var box = drawEl('ldTextEdit');
    if (!box || box.hidden) return;
    var vv = window.visualViewport;
    var vw = (vv && vv.width) || window.innerWidth;
    var vh = (vv && vv.height) || window.innerHeight;
    var ox = (vv && vv.offsetLeft) || 0;
    var oy = (vv && vv.offsetTop) || 0;
    var w = box.offsetWidth || Math.min(300, vw - 24);
    var h = box.offsetHeight || 96;
    var left = Math.max(ox + 8, Math.min(cx + 10, ox + vw - w - 8));
    var top = Math.max(oy + 8, Math.min(cy + 12, oy + vh - h - 8));
    box.style.left = Math.round(left) + 'px';
    box.style.top = Math.round(top) + 'px';
    box.__cx = cx;
    box.__cy = cy;
  }

  function onTextEditorViewport(){
    var box = drawEl('ldTextEdit');
    if (!box || box.hidden) return;
    placeTextEditor(box.__cx == null ? window.innerWidth / 2 : box.__cx, box.__cy == null ? window.innerHeight / 2 : box.__cy);
  }

  function openTextEditor(p, e){
    var d = state.draw;
    if (!d || d.editing) return;
    var box = drawEl('ldTextEdit'), input = drawEl('ldTextInput');
    if (!box || !input) return;
    d.editing = { x: p.x, y: p.y };
    input.value = '';
    box.hidden = false;
    var opts = drawEl('ldTextOpts');
    if (opts) opts.hidden = true;
    var submit = drawEl('ldTextSubmit');
    if (submit) submit.textContent = '넣기';
    input.placeholder = '넣을 글자';
    var cx = (e && e.clientX != null) ? e.clientX : window.innerWidth / 2;
    var cy = (e && e.clientY != null) ? e.clientY : window.innerHeight / 2;
    box.__cx = cx; box.__cy = cy;
    placeTextEditor(cx, cy);
    bindTextEditorViewport(d);
    setTimeout(function(){ try { input.focus(); } catch(err){} }, 40);
  }

  function bindTextEditorViewport(d){
    if (window.visualViewport && !d.vvBound){
      d.vvBound = true;
      window.visualViewport.addEventListener('resize', onTextEditorViewport);
      window.visualViewport.addEventListener('scroll', onTextEditorViewport);
    }
  }

  /* 저장된 글자를 탭해 열면 내용·색·크기를 고칠 수 있다. */
  function textSizeKey(fs){
    var best = 'normal', bd = 1e9;
    for (var k in TEXT_SIZES){
      var dd = Math.abs(TEXT_SIZES[k] - (fs || TEXT_SIZES.normal));
      if (dd < bd){ bd = dd; best = k; }
    }
    return best;
  }

  function ensureTextColorSwatches(){
    var wrap = drawEl('ldTextColors');
    if (!wrap || wrap.childNodes.length) return;
    wrap.innerHTML = ANN_COLORS.map(function(c){
      return '<button type="button" class="ld-sw" data-act="draw-text-color" data-color="' + c + '" style="--c:' + c + '" aria-label="글자 색 ' + c + '" aria-pressed="false"></button>';
    }).join('');
  }

  function syncTextOpts(){
    var d = state.draw, box = drawEl('ldTextOpts');
    var ed = d && d.editing;
    if (!box || box.hidden || !ed || !ed.ann) return;
    var sws = box.querySelectorAll('[data-act="draw-text-color"]');
    for (var i = 0; i < sws.length; i++){
      var on = sws[i].getAttribute('data-color') === ed.color;
      sws[i].classList.toggle('on', on);
      sws[i].setAttribute('aria-pressed', on ? 'true' : 'false');
    }
    var szs = box.querySelectorAll('[data-act="draw-text-size"]');
    for (var j = 0; j < szs.length; j++){
      var won = szs[j].getAttribute('data-size') === ed.size;
      szs[j].classList.toggle('on', won);
      szs[j].setAttribute('aria-pressed', won ? 'true' : 'false');
    }
  }

  function openTextEdit(ann, isBase, e){
    var d = state.draw;
    if (!d || d.editing || !ann) return;
    var box = drawEl('ldTextEdit'), input = drawEl('ldTextInput');
    if (!box || !input) return;
    ensureTextColorSwatches();
    d.editing = {
      x: ann.x, y: ann.y, ann: ann, base: !!isBase,
      color: ann.color || '#FF3B30',
      size: textSizeKey(ann.fs),
      orig: { text: ann.text || '', color: ann.color || '#FF3B30', fs: ann.fs || TEXT_SIZES.normal }
    };
    input.value = ann.text || '';
    input.placeholder = '글자 수정';
    box.hidden = false;
    var opts = drawEl('ldTextOpts');
    if (opts) opts.hidden = false;
    var submit = drawEl('ldTextSubmit');
    if (submit) submit.textContent = '저장';
    syncTextOpts();
    var cx = (e && e.clientX != null) ? e.clientX : window.innerWidth / 2;
    var cy = (e && e.clientY != null) ? e.clientY : window.innerHeight / 2;
    box.__cx = cx; box.__cy = cy;
    placeTextEditor(cx, cy);
    bindTextEditorViewport(d);
    setTimeout(function(){ try { input.focus(); input.select(); } catch(err){} }, 40);
  }

  function setTextColor(color){
    var d = state.draw, ed = d && d.editing;
    if (!ed || !ed.ann || ANN_COLORS.indexOf(color) < 0) return;
    ed.color = color;
    ed.ann.color = color;
    redrawInk();
    syncTextOpts();
  }

  function setTextSize(key){
    var d = state.draw, ed = d && d.editing;
    if (!ed || !ed.ann || !TEXT_SIZES[key]) return;
    ed.size = key;
    ed.ann.fs = TEXT_SIZES[key];
    redrawInk();
    syncTextOpts();
  }

  function cancelText(){
    var d = state.draw;
    var box = drawEl('ldTextEdit'), input = drawEl('ldTextInput'), opts = drawEl('ldTextOpts');
    /* 수정 중이던 글자는 보던 값으로 돌려 놓는다(취소·모드 전환). */
    if (d && d.editing && d.editing.ann && d.editing.orig){
      d.editing.ann.text = d.editing.orig.text;
      d.editing.ann.color = d.editing.orig.color;
      d.editing.ann.fs = d.editing.orig.fs;
    }
    if (box) box.hidden = true;
    if (opts) opts.hidden = true;
    if (input){ input.value = ''; input.placeholder = '넣을 글자'; }
    var submit = drawEl('ldTextSubmit');
    if (submit) submit.textContent = '넣기';
    if (d) d.editing = null;
    if (d) redrawInk();
  }

  function commitText(){
    var d = state.draw;
    if (!d || !d.editing) return;
    var input = drawEl('ldTextInput');
    var text = input ? String(input.value || '').replace(/\s+/g, ' ').trim().slice(0, 120) : '';
    var ed = d.editing;

    /* 이미 있는 글자를 고치는 경우 */
    if (ed.ann){
      if (!text){ cancelText(); return; }
      var ann = ed.ann;
      var vals = { text: text, color: ed.color, fs: TEXT_SIZES[ed.size] || TEXT_SIZES.normal };
      var wasBase = !!ed.base;
      var orig = ed.orig;
      if (input) input.value = '';
      if (drawEl('ldTextEdit')) drawEl('ldTextEdit').hidden = true;
      if (drawEl('ldTextOpts')) drawEl('ldTextOpts').hidden = true;
      var sub = drawEl('ldTextSubmit'); if (sub) sub.textContent = '넣기';
      d.editing = null;
      if (!wasBase){
        ann.text = vals.text; ann.color = vals.color; ann.fs = vals.fs;
        clampTextToBounds(ann);
        redrawInk();
        syncDrawUI();
        return;
      }
      ann.text = vals.text; ann.color = vals.color; ann.fs = vals.fs;
      clampTextToBounds(ann);
      redrawInk();
      persistEditedText(ann, vals, orig);
      return;
    }

    /* 새 글자 넣기 */
    var at = { x: ed.x, y: ed.y };
    cancelText();
    if (!text) return;
    if (d.items.length + d.base.length >= ANN_MAX_ITEMS){
      toast('이 사진에는 표시를 ' + ANN_MAX_ITEMS + '개까지 남길 수 있어요', 'err', 3600);
      return;
    }
    var item = {
      id: annNewId(),
      type: 'text',
      text: text,
      x: annRound(at.x, 4),
      y: annRound(at.y, 4),
      color: d.color,
      fs: TEXT_SIZES[d.width] || TEXT_SIZES.normal
    };
    d.items.push(item);
    clampTextToBounds(item);
    redrawInk();
    syncDrawUI();
  }

  /* 관리자가 저장된 글자의 내용·색·크기를 고친 뒤 — 서버에도 반영한다(위치는 그대로). */
  async function persistEditedText(ann, vals, orig){
    var d = state.draw;
    if (!d || !state.canEdit) return;
    d.busy = true;
    state.saving++;
    renderSync();
    syncDrawUI();
    try {
      var body = await apiPost(withToken({
        action: 'update-photo-annotation',
        siteId: d.siteId, taskId: d.taskId, fileId: d.fileId,
        annotationId: ann.id, text: vals.text, color: vals.color, fs: vals.fs
      }));
      applyServerState(body);
      var list = loadTasks(d.siteId);
      var idx = findTask(list, d.taskId);
      d.base = idx >= 0 ? annotationsOf(list[idx], d.fileId).slice() : [];
      redrawInk();
      toast('글자를 수정했어요');
    } catch(err){
      ann.text = orig.text;
      ann.color = orig.color;
      ann.fs = orig.fs;
      redrawInk();
      toast((err && err.message) || '글자를 수정하지 못했어요', 'err', 4200);
    }
    d.busy = false;
    state.saving--;
    renderSync();
    syncDrawUI();
  }

  /* 글자가 사진 밖으로 나가지 않게 정규화 좌표를 경계 안으로 보정. */
  function clampTextToBounds(a){
    var cv = inkCanvas();
    if (!a || !cv || !cv.width) return;
    var g = cv.getContext('2d');
    var box = annTextBox(g, cv.width, cv.height, a);
    if (!box.lines.length) return;
    a.x = annRound(box.x / cv.width, 4);
    a.y = annRound(box.y / cv.height, 4);
  }

  /* ---------- 지우개(획·글자 단위) ---------- */

  function eraseAt(p, cv){
    var d = state.draw;
    if (!d || d.busy) return;
    var g = cv.getContext('2d');
    var W = cv.width, H = cv.height;
    var mine = annHit(d.items, p, W, H, g);
    if (mine){
      d.items = d.items.filter(function(a){ return a !== mine; });
      redrawInk();
      syncDrawUI();
      return;
    }
    var saved = annHit(d.base, p, W, H, g);
    if (!saved) return;
    if (!state.canEdit){
      toast('이미 저장된 표시는 관리자만 지울 수 있어요');
      return;
    }
    deleteAnnotation(saved);
  }

  async function deleteAnnotation(ann){
    var d = state.draw;
    if (!d || d.busy || !ann || !state.canEdit) return;
    d.busy = true;
    state.saving++;
    renderSync();
    syncDrawUI();
    try {
      var body = await apiPost(withToken({
        action: 'delete-photo-annotation',
        siteId: d.siteId, taskId: d.taskId, fileId: d.fileId, annotationId: ann.id
      }));
      applyServerState(body);
      var list = loadTasks(d.siteId);
      var idx = findTask(list, d.taskId);
      d.base = idx >= 0 ? annotationsOf(list[idx], d.fileId).slice() : [];
      redrawInk();
      toast('표시를 지웠어요');
    } catch(err){
      toast((err && err.message) || '표시를 지우지 못했어요', 'err', 4000);
    }
    d.busy = false;
    state.saving--;
    renderSync();
    syncDrawUI();
  }

  async function clearCustomerAnnotations(){
    var d = state.draw;
    if (!d || d.busy || !state.canEdit) return;
    var n = 0;
    for (var i = 0; i < d.base.length; i++) if (d.base[i].by === '고객') n++;
    if (!n){ toast('지울 고객 표시가 없어요'); return; }
    hhConfirm('고객이 남긴 표시 ' + n + '개를 모두 삭제하시겠습니까?\n원본 사진은 그대로 남고, 고객 표시만 사라집니다.', async function(){
      d.busy = true;
      state.saving++;
      renderSync();
      syncDrawUI();
      try {
      var body = await apiPost(withToken({
      action: 'clear-customer-annotations',
      siteId: d.siteId, taskId: d.taskId, fileId: d.fileId
      }));
      applyServerState(body);
      var list = loadTasks(d.siteId);
      var idx = findTask(list, d.taskId);
      d.base = idx >= 0 ? annotationsOf(list[idx], d.fileId).slice() : [];
      redrawInk();
      toast('고객 표시 ' + (body.removed || n) + '개를 지웠어요');
      } catch(err){
      toast((err && err.message) || '고객 표시를 지우지 못했어요', 'err', 4000);
      }
      d.busy = false;
      state.saving--;
      renderSync();
      syncDrawUI();
    });
  }

  /* ---------- 되돌리기 · 모두 지우기(이번에 새로 그린 것) ---------- */

  function undoStroke(){
    var d = state.draw;
    if (!d || d.busy || !d.items.length) return;
    d.items.pop();
    redrawInk();
    syncDrawUI();
  }

  function clearStrokes(){
    var d = state.draw;
    if (!d || d.busy || !d.items.length) return;
    var snap = d.items.slice();
    d.items = [];
    redrawInk();
    syncDrawUI();
    toast('새로 그린 표시를 모두 지웠어요', {
      label: '되돌리기',
      fn: function(){
        var cur = state.draw;
        if (!cur) return;
        cur.items = snap;
        redrawInk();
        syncDrawUI();
      }
    });
  }

  /* ---------- 저장(서버에 벡터로 쌓기 · 원본 무수정) ---------- */

  async function saveDrawing(){
    var d = state.draw;
    if (!d || d.busy) return;
    if (!canAnnotate()){ toast('표시를 남길 권한이 없어요'); return; }
    if (!d.items.length){ toast('먼저 표시할 부분을 그리거나 글자를 넣어 주세요'); return; }
    d.busy = true;
    state.saving++;
    renderSync();
    syncDrawUI();
    toast('표시 저장 중…', null, 20000);
    try {
      var payload = {
        action: 'add-photo-annotations',
        siteId: d.siteId, taskId: d.taskId, fileId: d.fileId,
        annotations: d.items
      };
      if (state.token) payload.token = state.token;
      var body = await apiPost(payload);
      applyServerState(body);
      state.saving--;
      closeDraw();
      render();
      showLightbox();
      toast('표시를 저장했어요 · 원본 사진은 그대로예요');
    } catch(err){
      state.saving--;
      d.busy = false;
      renderSync();
      syncDrawUI();
      if (err && err.code === 'unauthorized' && state.canEdit){
        state.loginError = '편집 권한이 만료됐어요. 비밀번호를 다시 넣어 주세요.';
        clearToken();
        state.canEdit = false;
        closeDraw();
        render();
        openLogin();
        return;
      }
      toast((err && err.message) || '표시를 저장하지 못했어요', 'err', 4200);
    }
  }

  function syncDrawUI(){
    var d = state.draw;
    var el = drawEl('lbDraw');
    if (el) el.hidden = !d;
    var cta = drawEl('lbDrawCta');
    if (cta) cta.hidden = !(state.lightbox && !d && canAnnotate() && lightboxDrawable());
    if (!d) return;
    var pen = drawEl('ldPen'), txt = drawEl('ldText'), er = drawEl('ldEraser');
    if (pen){ pen.classList.toggle('on', d.mode === 'pen'); pen.setAttribute('aria-pressed', d.mode === 'pen' ? 'true' : 'false'); }
    if (txt){ txt.classList.toggle('on', d.mode === 'text'); txt.setAttribute('aria-pressed', d.mode === 'text' ? 'true' : 'false'); }
    if (er){ er.classList.toggle('on', d.mode === 'erase'); er.setAttribute('aria-pressed', d.mode === 'erase' ? 'true' : 'false'); }
    var box = drawEl('ldBox');
    if (box) box.classList.toggle('mode-text', d.mode === 'text');
    var sws = el.querySelectorAll('[data-act="draw-color"]');
    for (var i = 0; i < sws.length; i++){
      var on = sws[i].getAttribute('data-color') === d.color;
      sws[i].classList.toggle('on', on);
      sws[i].setAttribute('aria-pressed', on ? 'true' : 'false');
    }
    var wds = el.querySelectorAll('[data-act="draw-width"]');
    for (var j = 0; j < wds.length; j++){
      var won = wds[j].getAttribute('data-width') === d.width;
      wds[j].classList.toggle('on', won);
      wds[j].setAttribute('aria-pressed', won ? 'true' : 'false');
      var wk = wds[j].getAttribute('data-width');
      wds[j].setAttribute('aria-label', d.mode === 'text'
        ? ({ thin: '작게', normal: '보통', thick: '크게' }[wk] || '보통')
        : ({ thin: '얇게', normal: '보통', thick: '굵게' }[wk] || '보통'));
    }
    var wlbl = drawEl('ldWidthLbl');
    if (wlbl) wlbl.textContent = d.mode === 'text' ? '크기' : '굵기';
    var any = d.items.length > 0;
    var undo = drawEl('ldUndo');
    if (undo) undo.disabled = d.busy || !any;
    var clr = drawEl('ldClear');
    if (clr) clr.disabled = d.busy || !any;
    var save = drawEl('ldSave');
    if (save){ save.disabled = d.busy || !any; save.textContent = d.busy ? '저장 중…' : '저장'; }
    var del = drawEl('ldClearCustomer');
    if (del){
      var cn = 0;
      for (var k = 0; k < d.base.length; k++) if (d.base[k].by === '고객') cn++;
      del.hidden = !(state.canEdit && cn > 0 && !d.busy);
      var delLbl = drawEl('ldClearCustomerLbl');
      if (delLbl) delLbl.textContent = '고객 표시 ' + cn + '개';
      del.setAttribute('aria-label', '고객이 남긴 표시 ' + cn + '개 지우기');
    }
    var cnt = drawEl('ldCount');
    if (cnt){
      if (d.editing && d.editing.ann) cnt.textContent = '글자 수정 중 · 저장하면 반영';
      else if (d.drag) cnt.textContent = '옮기는 중 · ' + Math.round(d.drag.ann.x * 100) + '%, ' + Math.round(d.drag.ann.y * 100) + '%';
      else if (any) cnt.textContent = d.items.length + '개 · ' + (d.mode === 'text' ? '글자 · 끌어서 이동' : (d.mode === 'erase' ? '지우개' : '펜'));
      else if (d.mode === 'text') cnt.textContent = '빈 곳은 새 글자 · 글자를 끌면 이동';
      else if (d.mode === 'erase') cnt.textContent = '지울 표시를 탭하세요';
      else cnt.textContent = d.base.length ? ('저장된 표시 ' + d.base.length + '개') : '손가락으로 표시';
    }
  }

  /* ---------- 라이트박스·썸네일 위에 겹쳐 보여주기 ---------- */

  function lightboxDrawable(){
    var ctx = lbContext();
    if (!ctx) return false;
    if (ctx.lb.kind === 'workorder' && ctx.wo && ctx.wo.type === 'application/pdf') return false;
    return true;
  }

  function layoutLightboxAnnot(){
    var lb = state.lightbox;
    var img = drawEl('lbImg'), cv = drawEl('lbAnnot');
    if (!lb || !img || !cv) return;
    if (state.draw){ cv.style.display = 'none'; return; }
    var ctx = lbContext();
    var list = ctx ? annotationsOf(ctx.task, ctx.fileId) : [];
    if (!list.length){ cv.style.display = 'none'; return; }
    var r = img.getBoundingClientRect();
    if (!r.width || !r.height){ cv.style.display = 'none'; return; }
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    cv.style.left = r.left + 'px';
    cv.style.top = r.top + 'px';
    cv.style.width = r.width + 'px';
    cv.style.height = r.height + 'px';
    var bw = Math.max(1, Math.round(r.width * dpr));
    var bh = Math.max(1, Math.round(r.height * dpr));
    if (cv.width !== bw || cv.height !== bh){ cv.width = bw; cv.height = bh; }
    cv.style.display = 'block';
    var g = cv.getContext('2d');
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, bw, bh);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    paintAnnList(g, r.width, r.height, list);
  }

  function paintThumbAnnot(cv, img, list){
    var cell = cv.parentNode;
    var W = cell ? cell.clientWidth : 0, H = cell ? cell.clientHeight : 0;
    var nw = img.naturalWidth || 0, nh = img.naturalHeight || 0;
    if (!W || !H || !nw || !nh) return;
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var bw = Math.max(1, Math.round(W * dpr));
    var bh = Math.max(1, Math.round(H * dpr));
    if (cv.width !== bw || cv.height !== bh){ cv.width = bw; cv.height = bh; }
    var g = cv.getContext('2d');
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, bw, bh);
    /* 썸네일은 정사각형에 꽉 채워 자르므로(object-fit:cover) 같은 방식으로 좌표를 맞춘다. */
    var scale = Math.max(W / nw, H / nh);
    var ox = (W - nw * scale) / 2, oy = (H - nh * scale) / 2;
    g.setTransform(dpr * scale, 0, 0, dpr * scale, dpr * ox, dpr * oy);
    paintAnnList(g, nw, nh, list);
  }

  function decorateThumbAnnots(){
    var site = currentSite();
    if (!site) return;
    var tasks = loadTasks(site.id);
    var cells = document.querySelectorAll('.photo[data-id]');
    for (var i = 0; i < cells.length; i++){
      var cell = cells[i];
      var taskId = cell.getAttribute('data-id');
      var idx = Number(cell.getAttribute('data-index')) || 0;
      var idx2 = findTask(tasks, taskId);
      if (idx2 < 0) continue;
      var task = tasks[idx2];
      var pid = (task.photos || [])[idx];
      var list = annotationsOf(task, pid);
      var img = cell.querySelector('img');
      if (!img || !list.length) continue;
      var cv = cell.querySelector('canvas.ann-sq');
      if (!cv){
        cv = document.createElement('canvas');
        cv.className = 'ann-sq';
        cell.appendChild(cv);
      }
      if (img.complete && img.naturalWidth){
        paintThumbAnnot(cv, img, list);
      } else {
        img.onload = (function(cvv, im, ls){
          return function(){ paintThumbAnnot(cvv, im, ls); };
        })(cv, img, list);
      }
    }
  }

  async function addTag(text){
    if (state.tagBusy || PARTNER_MODE) return;
    var ctx = lbContext();
    var site = currentSite();
    if (!ctx || !site || !ctx.fileId) return;
    var clean = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 40);
    if (!clean){
      var input0 = document.getElementById('lbTagText');
      if (input0) input0.focus();
      return;
    }

    state.tagBusy = true;
    state.saving++;
    renderSync();
    var btn = document.getElementById('lbTagSubmit');
    if (btn) btn.disabled = true;
    try {
      var payload = {
        action: 'add-photo-tag', siteId: site.id, taskId: ctx.lb.taskId, fileId: ctx.fileId,
        text: clean
      };
      if (state.token) payload.token = state.token;
      var body = await apiPost(payload);
      applyServerState(body);
      render();
      showLightbox();
      var input = document.getElementById('lbTagText');
      if (input) input.value = '';
      toast('태그를 남겼어요');
    } catch(err){
      toast(err.message || '태그를 남기지 못했어요', null, 3800);
    }
    state.tagBusy = false;
    state.saving--;
    var b2 = document.getElementById('lbTagSubmit');
    if (b2) b2.disabled = false;
    renderSync();
  }

  async function deleteTag(tagId){
    if (!state.canEdit || state.tagBusy || !tagId) return;
    var ctx = lbContext();
    var site = currentSite();
    if (!ctx || !site) return;
    state.tagBusy = true;
    state.saving++;
    renderSync();
    try {
      var payload = { action: 'delete-photo-tag', siteId: site.id, taskId: ctx.lb.taskId, fileId: ctx.fileId, tagId: tagId };
      var body = await apiPost(withToken(payload));
      applyServerState(body);
      render();
      showLightbox();
      toast('태그를 삭제했어요');
    } catch(err){
      toast(err.message || '태그를 삭제하지 못했어요');
    }
    state.tagBusy = false;
    state.saving--;
    renderSync();
  }

  async function setTagStatus(tagId, status){
    if (!state.canEdit || state.tagBusy || !tagId) return;
    var ctx = lbContext();
    var site = currentSite();
    if (!ctx || !site) return;
    if (TAG_STATUS.map(function(s){ return s.key; }).indexOf(status) < 0) return;
    state.tagBusy = true;
    state.saving++;
    renderSync();
    try {
      var payload = { action: 'set-tag-status', siteId: site.id, taskId: ctx.lb.taskId, fileId: ctx.fileId, tagId: tagId, status: status };
      var body = await apiPost(withToken(payload));
      applyServerState(body);
      render();
      showLightbox();
      toast('처리 상태를 ' + tagStatusLabel(status) + '(으)로 바꿨어요');
    } catch(err){
      toast(err.message || '처리 상태를 바꾸지 못했어요');
      renderLbTags();
    }
    state.tagBusy = false;
    state.saving--;
    renderSync();
  }

  /* ================= payments · contracts (관리자 전용) ================= */
  function moneyValue(v){
    var n = Number(String(v == null ? '' : v).replace(/[^\d]/g, ''));
    return isFinite(n) ? n : 0;
  }
  function moneyText(n){
    n = Math.round(Number(n) || 0);
    var neg = n < 0;
    var s = String(Math.abs(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return (neg ? '-' : '') + s;
  }
  function fmtBytes(n){
    n = Number(n) || 0;
    if (!n) return '용량 미상';
    if (n < 1024) return n + 'B';
    if (n < 1024 * 1024) return Math.round(n / 1024) + 'KB';
    return (Math.round(n / 1024 / 1024 * 10) / 10 + '').replace(/\.0$/, '') + 'MB';
  }
  function siteById(id){
    for (var i = 0; i < state.sites.length; i++){
      if (state.sites[i].id === id) return state.sites[i];
    }
    return null;
  }
  function payItem(p, k){
    var it = (p && p[k]) || {};
    return {
      amount: Number(it.amount) || 0,
      date: typeof it.date === 'string' ? it.date : '',
      paid: it.paid === true,
      memo: typeof it.memo === 'string' ? it.memo : ''
    };
  }
  /* 중도금 2차부터의 추가 차수 — id·금액·입금 예정일·입금 여부·메모. */
  function payExtraList(p){
    var list = Array.isArray(p && p.extraInterims) ? p.extraInterims : [];
    var out = [];
    for (var i = 0; i < list.length && i < MAX_EXTRA_INTERIMS; i++){
      var it = list[i] || {};
      out.push({
        id: typeof it.id === 'string' ? it.id : '',
        amount: Number(it.amount) || 0,
        date: typeof it.date === 'string' ? it.date : '',
        paid: it.paid === true,
        memo: typeof it.memo === 'string' ? it.memo : ''
      });
    }
    return out;
  }
  function sitePayments(site){
    var p = (site && site.payments) || {};
    var out = { showDatesToClient: p.showDatesToClient === true, extraInterims: payExtraList(p) };
    for (var i = 0; i < PAY_KEYS.length; i++) out[PAY_KEYS[i]] = payItem(p, PAY_KEYS[i]);
    return out;
  }
  /* 화면에 놓을 순서 그대로 — 가계약금 · 착수금 · 중도금(1차) · 추가 중도금(2차~) · 잔금. */
  function payRows(p){
    var extras = (p && Array.isArray(p.extraInterims)) ? p.extraInterims : [];
    var rows = [{ key: 'preDeposit', label: PAY_LABEL.preDeposit, item: (p && p.preDeposit) || {} }];
    rows.push({ key: 'deposit', label: PAY_LABEL.deposit, item: (p && p.deposit) || {} });
    rows.push({ key: 'interim', label: extras.length ? '중도금 1차' : '중도금', item: (p && p.interim) || {} });
    for (var i = 0; i < extras.length; i++){
      rows.push({
        key: 'extra' + i, label: '중도금 ' + (i + 2) + '차', item: extras[i] || {},
        extra: true, idx: i, id: (extras[i] && extras[i].id) || ''
      });
    }
    rows.push({ key: 'balance', label: PAY_LABEL.balance, item: (p && p.balance) || {} });
    return rows;
  }
  function paySumInner(p){
    var rows = payRows(p);
    var total = 0, paid = 0;
    for (var i = 0; i < rows.length; i++){
      var it = rows[i].item || {};
      var amt = Number(it.amount) || 0;
      total += amt;
      if (it.paid) paid += amt;
    }
    var left = Math.max(0, total - paid);
    return '<div><span>계약 합계</span><b>' + moneyText(total) + '<i>원</i></b></div>'
      + '<div class="paid"><span>입금 완료</span><b>' + moneyText(paid) + '<i>원</i></b></div>'
      + '<div class="left"><span>미수금</span><b>' + moneyText(left) + '<i>원</i></b></div>';
  }

  /* ===== v39.69 — 입금 안내(카톡·문자) =====
     고객정보 입력(clientName · clientPhone)과 설정의 회사 입금 계좌(companyBank)를 그대로 쓴다.
     계좌가 비어 있으면 계좌 줄만 빠지고 나머지는 그대로 나간다. */
  function bankLineText(bank){
    bank = bank || {};
    var b = String(bank.bankName || '').trim();
    var a = String(bank.accountNo || '').trim();
    var h = String(bank.accountHolder || '').trim();
    if (!b && !a) return '';
    var line = (b ? b + ' ' : '') + a;
    if (h) line += ' (예금주 ' + h + ')';
    return line.replace(/\s+\(/, ' (').trim();
  }
  function payDateText(s){
    var d = toDate(s);
    if (!d) return '';
    var wd = ['일', '월', '화', '수', '목', '금', '토'][d.getDay()];
    return d.getFullYear() + '년 ' + (d.getMonth() + 1) + '월 ' + d.getDate() + '일 (' + wd + ')';
  }
  function payRowOf(site, key){
    var rows = payRows(sitePayments(site));
    for (var i = 0; i < rows.length; i++) if (rows[i].key === key) return rows[i];
    return null;
  }
  /* 안내 문구 한 통 — 카톡 공유·문자 본문이 같은 문장을 쓴다. */
  function payGuideText(site, key){
    var row = payRowOf(site, key);
    if (!row) return '';
    var it = row.item || {};
    var lines = ['[' + BRAND.name + '] ' + ((site && site.name) ? site.name : '현장') + ' ' + row.label + ' 안내드립니다.'];
    if (site && site.clientName) lines.push(site.clientName + ' 고객님,');
    lines.push('금액: ' + moneyText(it.amount) + '원');
    lines.push('예정일: ' + (payDateText(it.date) || '미정'));
    var bank = bankLineText(state.companyBank);
    if (bank) lines.push('입금계좌: ' + bank);
    return lines.join('\n');
  }

  /* v40.06 — 입금 줄 상태(공정표 알약 색): 입금 완료=완료색 · 예정일이 지났는데 미입금=지연색 · 그 밖=예정색 */
  function payStateOf(it){
    it = it || {};
    if (it.paid) return { cls: 'done', label: '입금 완료' };
    if (it.date && Number(it.amount) > 0 && String(it.date) < todayStr()) return { cls: 'late', label: '입금 지연' };
    return { cls: 'plan', label: '입금 예정' };
  }
  function payDtText(it){
    it = it || {};
    var d = it.date ? fmtFull(it.date) : '예정일 미정';
    return d + (Number(it.amount) ? ' · ' + moneyText(it.amount) + '원' : '');
  }
  function paySwitchSync(sw, it){
    if (!sw) return;
    var ps = payStateOf(it);
    sw.className = 'payswitch ptc-st ' + ps.cls + (it && it.paid ? ' on' : '');
    var ic = sw.querySelector('.uc-pic');
    if (ic) ic.innerHTML = PT_IC[ps.cls] || '';
    var tx = sw.querySelector('.uc-ptx');
    if (tx) tx.textContent = ps.label;
  }
  /* 입력하는 동안 카드 윗줄(예정일·금액 · 상태 알약)과 위 요약 카드를 바로 맞춘다. */
  function payCardsSync(form, p){
    var rows = payRows(p);
    for (var i = 0; i < rows.length; i++){
      var el = form.querySelector('.payrow[data-key="' + rows[i].key + '"]');
      if (!el) continue;
      var dt = el.querySelector('.uc-pdt');
      if (dt) dt.textContent = payDtText(rows[i].item);
      paySwitchSync(el.querySelector('.payswitch'), rows[i].item);
    }
    var top = document.getElementById('paySumTop');
    if (top) top.outerHTML = paySumTopHTML(p);
  }
  function paySumTopHTML(p){
    var rows = payRows(p);
    var total = 0, paid = 0, nDone = 0, nLate = 0, nPlan = 0;
    for (var i = 0; i < rows.length; i++){
      var it = rows[i].item || {};
      var amt = Number(it.amount) || 0;
      total += amt;
      if (it.paid) paid += amt;
      var ps = payStateOf(it).cls;
      if (ps === 'done') nDone++; else if (ps === 'late') nLate++; else nPlan++;
    }
    var items = [{ cls: 'done', label: '완료', num: nDone }, { cls: 'plan', label: '예정', num: nPlan }];
    if (nLate) items.push({ cls: 'late', label: '지연', num: nLate });
    return ucSumHTML({ id: 'paySumTop', pct: total ? paid / total * 100 : 0, cap: '입금률',
      title: '계약 합계 <b>' + moneyText(total) + '</b>원', items: items });
  }

  function payRowHTML(row, site, n){
    var k = row.key, it = row.item || {};
    var ps = payStateOf(it);
    /* v40.06 — 공정표와 같은 카드: 번호 · 지갑 아이콘 · 이름/예정일·금액 · 입금 알약(누르면 입금 완료 켜고 끄기) · 카톡·문자 · (추가 중도금) 삭제.
       금액·예정일·메모 칸은 카드 아래에 그대로. */
    var head = '<span class="ptc-no">' + pad2((n || 0) + 1) + '</span>'
      + '<span class="ptc-ic">' + UI_ICON.wallet + '</span>'
      + '<span class="ptc-main"><b class="ptc-nm">' + row.label + '</b>'
      +   '<span class="ptc-dt">' + PT_IC.cal + '<span class="uc-pdt">' + esc(payDtText(it)) + '</span></span></span>'
      + '<span class="ptc-meta">'
      +   '<label class="payswitch ptc-st ' + ps.cls + (it.paid ? ' on' : '') + '"><input type="checkbox" name="' + k + '.paid"' + (it.paid ? ' checked' : '') + '>'
      +     '<i class="uc-pic">' + (PT_IC[ps.cls] || '') + '</i><span class="uc-ptx">' + ps.label + '</span></label>'
      /* v39.69 — 카톡(앞) · 문자(뒤) 안내 — AS 접수 카드와 같은 무색 테두리 아이콘. */
      +   '<span class="pay-guide">'
      +     '<button type="button" class="as-row-ico pay-ico" data-act="pay-kakao" data-key="' + esc(k) + '" aria-label="카톡으로 안내" title="카톡으로 안내">'
      +       '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3C6.48 3 2 6.58 2 11c0 2.83 1.84 5.31 4.62 6.74-.2.74-.73 2.68-.84 3.1-.13.52.19.51.4.37.17-.11 2.63-1.78 3.69-2.5.69.1 1.4.15 2.13.15 5.52 0 10-3.58 10-8s-4.48-8-10-8z"/></svg>'
      +     '</button>'
      +     '<button type="button" class="as-row-ico pay-ico" data-act="pay-sms" data-key="' + esc(k) + '" aria-label="문자로 안내" title="문자로 안내">'
      +       '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><polyline points="3 7 12 13 21 7"/></svg>'
      +     '</button>'
      +   '</span>'
      + (row.extra
          ? '<button type="button" class="btn ghost sm paydel" data-act="pay-extra-del" data-idx="' + row.idx + '">삭제</button>'
          : '')
      + '</span>';
    return '<div class="payrow uc-card pt-card" data-key="' + k + '"' + (row.extra ? ' data-extra="1" data-id="' + esc(row.id) + '"' : '') + '>'
      + head
      + '<div class="paygrid uc-ext">'
      +   '<label class="payfield"><span>금액</span><span class="moneywrap"><input class="pay-amount" name="' + k + '.amount" inputmode="numeric" autocomplete="off" value="' + (it.amount ? esc(moneyText(it.amount)) : '') + '" placeholder="0"><em>원</em></span></label>'
      +   '<label class="payfield"><span>입금 예정일</span><input type="date" name="' + k + '.date" value="' + esc(it.date || '') + '"></label>'
      +   '<input class="pay-memo" name="' + k + '.memo" maxlength="120" autocomplete="off" placeholder="메모 · 관리자만 보입니다" value="' + esc(it.memo || '') + '">'
      + '</div></div>';
  }

  function paymentsCardHTML(site){
    var p = sitePayments(site);
    var html = '<section class="admincard uc-page" id="sec-payment" data-site="' + esc(site.id) + '">'
      + '<div class="ac-head"><b>계약 · 중도 · 잔금 정산</b><span class="tag">관리자 전용</span>'
      +   '<button type="button" class="btn ghost sm cf-open" data-act="cf-open">계약서로 자동 입력</button>'
      +   '<span class="ac-status" id="payStatus"></span></div>'
      + paySumTopHTML(p)
      + '<form data-form="payments" data-site-id="' + esc(site.id) + '" novalidate>';

    var rows = payRows(p);
    for (var i = 0; i < rows.length; i++){
      /* 잔금 앞에 `+ 중도금 추가` — 누르면 중도금 차수가 하나 늘어난다. */
      if (rows[i].key === 'balance' && p.extraInterims.length < MAX_EXTRA_INTERIMS){
        html += '<button type="button" class="btn ghost sm payadd" data-act="pay-extra-add">+ 중도금 추가</button>';
      }
      html += payRowHTML(rows[i], site, i);
    }

    html += '<div class="paysum">' + paySumInner(p) + '</div>';
    /* 추가공사 몫은 입금일정 줄을 만들지 않는다 — 미수금에만 함께 보여 주고, 확정은 추가공사 카드에서. */
    var chgU = changeUnpaidOf(site);
    if (chgU.count){
      html += '<div class="paychg"><b>추가공사 미입금 ' + chgU.count + '건 · ' + moneyText(chgU.due) + '원</b>'
        + '<span>추가공사 카드의 <em>입금 확인</em>을 누르면 이 금액이 미수금에서 빠집니다. 계약·중도·잔금 금액은 그대로입니다.</span></div>';
    }
    html += '<label class="switchrow">'
      +   '<span class="sw' + (p.showDatesToClient ? ' on' : '') + '"><input type="checkbox" name="showDatesToClient"' + (p.showDatesToClient ? ' checked' : '') + '><i></i></span>'
      +   '<span class="swtext"><b>고객 화면에 입금 예정일 표시</b><em>날짜와 입금 여부만 보입니다. 금액·메모는 고객 화면에 절대 표시되지 않습니다.</em></span>'
      + '</label>'
      + '<div class="ed-actions" style="margin-top:11px">'
      +   '<button type="submit" class="btn primary sm">정산 저장</button>'
      +   '<span class="grow"></span><span class="ac-note">직접 입력하면 자동 저장돼요 · 계약서로 채운 값은 확인 후 눌러 주세요</span>'
      + '</div>'
      + '</form>';

    html += '<div class="adminsub"><button type="button" class="linkbtn" data-act="subtab" data-sub="contract">계약서 첨부 보기 →</button></div>';
    html += '</section>';
    return html;
  }

  /* 계약서 첨부 — 상단 ‘계약서’ 탭에서만 그린다 */
  function contractCardHTML(site){
    var cfRecentDocs = recentContractDocs();
    return '<section class="admincard" id="sec-contract">'
      + (cfRecentDocs.length
          ? '<button type="button" class="cf-banner" data-act="cf-recent"><span class="cfb-t">방금 올린 계약서'
            + (cfRecentDocs.length > 1 ? ' ' + cfRecentDocs.length + '개' : '') + '로 정산 채우기</span><span class="cfb-go">→</span></button>'
          : '')
      + docsHTML(site)
      + '<div class="adminsub"><button type="button" class="linkbtn" data-act="subtab" data-sub="payment">계약·중도·잔금 정산 보기 →</button></div>'
      + '</section>';
  }

  function docsHTML(site){
    var docs = Array.isArray(site.contracts) ? site.contracts : [];
    var html = '<div class="docs" id="docsList"><div class="docs-head"><b>계약서 첨부</b>'
      + '<span>PDF · 사진 · ' + docs.length + '/' + MAX_CONTRACTS + ' · 파일당 4MB</span></div>';

    if (docs.length){
      html += '<div class="doclist">' + docs.map(function(d){
        var isPdf = d.type === 'application/pdf';
        var confirming = state.confirmDeleteDoc === d.id;
        return '<div class="docrow" data-doc="' + esc(d.id) + '">'
          + '<span class="docico' + (isPdf ? ' pdf' : '') + '">' + (isPdf ? 'PDF' : 'IMG') + '</span>'
          + '<div class="docmeta"><b>' + esc(d.name || '계약서') + '</b>'
          +   '<span>' + fmtBytes(d.size) + ' · ' + fmtFull(String(d.uploadedAt || '').slice(0, 10)) + '</span></div>'
          + (confirming
              ? '<span class="docconfirm">'
                + '<button type="button" class="btn danger sm" data-act="contract-del-confirm" data-id="' + esc(d.id) + '">삭제</button>'
                + '<button type="button" class="btn ghost sm" data-act="contract-del-cancel">취소</button></span>'
              : '<button type="button" class="btn sm" data-act="contract-open" data-id="' + esc(d.id) + '">보기</button>'
                + '<button type="button" class="icon-btn sm" data-act="contract-del" data-id="' + esc(d.id) + '" aria-label="계약서 삭제">×</button>')
          + '</div>';
      }).join('') + '</div>';
    } else {
      html += '<p class="docs-empty">아직 첨부된 계약서가 없어요.</p>';
    }

    if (docs.length < MAX_CONTRACTS){
      html += '<button type="button" class="addcard" data-act="contract-add">+ 계약서 파일 올리기</button>';
    }
    if (docs.length){
      html += '<div class="doc-previews">'
        + '<div class="doc-pv-title">계약서 실시간 미리보기</div>'
        + docs.map(function(d){
            var isPdf = d.type === 'application/pdf' || /\.pdf$/i.test(d.name || '');
            var cached = state.docPreviewCache && state.docPreviewCache[d.id];
            var body = cached
              ? (isPdf
                  ? '<iframe class="doc-pv-frame" src="' + cached + '" title="' + esc(d.name || '계약서 PDF') + '"></iframe>'
                  : '<img class="doc-pv-img" src="' + cached + '" alt="' + esc(d.name || '계약서 이미지') + '">')
              : '<div class="doc-pv-loading">미리보기 불러오는 중…</div>';
            return '<div class="doc-pv-card" data-pv-doc="' + esc(d.id) + '" data-pv-pdf="' + (isPdf ? '1' : '0') + '">'
              + '<div class="doc-pv-head"><b>' + esc(d.name || '계약서') + '</b>'
              +   '<button type="button" class="btn ghost sm" data-act="contract-open" data-id="' + esc(d.id) + '">크게 보기</button></div>'
              + '<div class="doc-pv-body">' + body + '</div>'
              + '</div>';
          }).join('')
        + '</div>';
      setTimeout(hydrateDocPreviews, 0);
    }
    html += '</div>';
    return html;
  }

  function hydrateDocPreviews(){
    var cards = document.querySelectorAll('.doc-pv-card[data-pv-doc]');
    if (!cards.length) return;
    if (!state.docPreviewCache) state.docPreviewCache = {};
    var headers = state.token ? { 'Authorization': 'Bearer ' + state.token } : {};
    for (var i = 0; i < cards.length; i++){
      (function(card){
        var id = card.getAttribute('data-pv-doc');
        var isPdf = card.getAttribute('data-pv-pdf') === '1';
        var bodyEl = card.querySelector('.doc-pv-body');
        if (!id || !bodyEl || state.docPreviewCache[id] || card.getAttribute('data-pv-loading') === '1') return;
        card.setAttribute('data-pv-loading', '1');
        fetch('/api/photo?kind=contract&id=' + encodeURIComponent(id), { headers: headers, cache: 'no-store' })
          .then(function(res){
            if (!res.ok) throw new Error('load failed');
            return res.blob();
          })
          .then(function(blob){
            var url = URL.createObjectURL(blob);
            state.docPreviewCache[id] = url;
            var cur = document.querySelector('.doc-pv-card[data-pv-doc="' + id + '"] .doc-pv-body');
            if (!cur) return;
            var pdf = isPdf || blob.type === 'application/pdf';
            cur.innerHTML = pdf
              ? '<iframe class="doc-pv-frame" src="' + url + '" title="계약서 PDF"></iframe>'
              : '<img class="doc-pv-img" src="' + url + '" alt="계약서 이미지">';
          })
          .catch(function(){
            var cur = document.querySelector('.doc-pv-card[data-pv-doc="' + id + '"] .doc-pv-body');
            if (cur) cur.innerHTML = '<div class="doc-pv-loading">미리보기를 불러오지 못했어요 (위 보기 버튼으로 확인)</div>';
          });
      })(cards[i]);
    }
  }

  function clientPaymentsHTML(pay){
    if (!pay) return '';
    var rows = '';
    var list = payRows(pay);
    for (var i = 0; i < list.length; i++){
      var it = list[i].item || {};
      if (!it.date) continue;
      rows += '<li><span>' + list[i].label + '</span><b>' + fmtFull(it.date) + '</b>'
        + '<em class="' + (it.paid ? 'done' : '') + '">' + (it.paid ? '입금 완료' : '입금 예정') + '</em></li>';
    }
    if (!rows) return '';
    return '<section class="payclient"><div class="pc-head">입금 일정</div><ul>' + rows + '</ul></section>';
  }

  function readPayRow(form, k){
    var amt = form.elements[k + '.amount'];
    var dt = form.elements[k + '.date'];
    var pd = form.elements[k + '.paid'];
    var mm = form.elements[k + '.memo'];
    return {
      amount: amt ? moneyValue(amt.value) : 0,
      date: dt ? (dt.value || '') : '',
      paid: !!(pd && pd.checked),
      memo: mm ? String(mm.value || '').trim().slice(0, 120) : ''
    };
  }

  function readPaymentsForm(form){
    var p = { showDatesToClient: !!(form.elements['showDatesToClient'] && form.elements['showDatesToClient'].checked), extraInterims: [] };
    for (var i = 0; i < PAY_KEYS.length; i++) p[PAY_KEYS[i]] = readPayRow(form, PAY_KEYS[i]);
    var extraRows = form.querySelectorAll('.payrow[data-extra="1"]');
    for (var j = 0; j < extraRows.length; j++){
      var item = readPayRow(form, extraRows[j].getAttribute('data-key'));
      item.id = extraRows[j].getAttribute('data-id') || '';
      p.extraInterims.push(item);
    }
    return p;
  }

  function formatMoneyField(input){
    var raw = input.value;
    var caret = input.selectionStart;
    var digitsBefore = raw.slice(0, caret == null ? raw.length : caret).replace(/[^\d]/g, '').length;
    var digits = raw.replace(/[^\d]/g, '').slice(0, 12);
    var text = digits ? moneyText(Number(digits)) : '';
    if (text === raw) return;
    input.value = text;
    if (caret == null) return;
    var pos = 0, seen = 0;
    while (pos < text.length && seen < digitsBefore){
      if (/\d/.test(text.charAt(pos))) seen++;
      pos++;
    }
    try { input.setSelectionRange(pos, pos); } catch(e){}
  }

  function setPayStatus(text, busy){
    var el = document.getElementById('payStatus');
    if (!el) return;
    el.textContent = text || '';
    el.className = 'ac-status' + (busy ? ' busy' : '');
  }

  function updatePaySummary(form, p){
    if (!form) return;
    var box = form.querySelector('.paysum');
    if (box) box.innerHTML = paySumInner(p);
    payCardsSync(form, p);
  }

  var payTimer = null;
  function queuePaySave(form, delay){
    if (!form || !state.canEdit) return;
    setPayStatus('입력 중…', true);
    clearTimeout(payTimer);
    payTimer = setTimeout(function(){ payTimer = null; savePaymentsForm(form, false); }, delay || 900);
  }

  async function savePaymentsForm(form, okToast){
    if (!form || !state.canEdit) return;
    var site = currentSite();
    var siteId = form.getAttribute('data-site-id');
    if (!site || siteId !== site.id) return;
    if (state.paySaving){
      state.payQueued = true;
      return;
    }
    var payload = readPaymentsForm(form);
    state.paySaving = true;
    state.saving++;
    setPayStatus('저장 중…', true);
    renderSync();
    var failed = false;
    try {
      var body = await apiPost(withToken({ action: 'save-payments', siteId: siteId, payments: payload }));
      var target = siteById(siteId);
      if (target){ target.payments = payload; target.sample = false; }
      state.updatedAt = body.updatedAt || nowIso();
      if (typeof body.pinIsDefault === 'boolean') state.pinIsDefault = body.pinIsDefault;
      setPayStatus('저장됨 ' + fmtClock(state.updatedAt), false);
      updatePaySummary(form, payload);
      if (okToast) toast('정산 정보를 저장했어요');
    } catch(err){
      failed = true;
      if (err.code === 'notfound' && (form.__retries || 0) < 3){
        /* 현장을 막 만들었거나 직전 저장이 반영되기 전에는 잠깐 404가 날 수 있다 — 몇 번 더 시도. */
        form.__retries = (form.__retries || 0) + 1;
        setPayStatus('잠시 후 다시 저장…', true);
        setTimeout(function(){ savePaymentsForm(form, okToast); }, 1800);
        return;
      }
      setPayStatus('저장 실패', false);
      if (err.code === 'unauthorized'){
        clearToken();
        state.canEdit = false;
        state.loginError = '편집 권한이 만료됐어요. 비밀번호를 다시 넣어 주세요.';
        render();
        openLogin();
      } else {
        toast(err.message || '정산 정보를 저장하지 못했어요');
      }
    } finally {
      state.paySaving = false;
      state.saving--;
      renderSync();
      if (state.payQueued && !failed){
        state.payQueued = false;
        savePaymentsForm(document.querySelector('form[data-form="payments"]'), false);
      }
    }
  }

  /* --- 계약서 파일 --- */
  function isPdfFile(f){ return !!(f && (f.type === 'application/pdf' || /\.pdf$/i.test(f.name || ''))); }
  function isImageFile(f){
    if (!f) return false;
    var t = String(f.type || '').toLowerCase();
    if (t.indexOf('image/') === 0) return true;
    var n = String(f.name || '').toLowerCase();
    if (/\.(jpe?g|png|webp|heic|heif|gif|bmp|avif)$/i.test(n)) return true;
    return !t && (f.size || 0) > 0;
  }
  function readAsDataUrl(file){
    return new Promise(function(resolve, reject){
      try {
        var r = new FileReader();
        r.onload = function(){ resolve(String(r.result || '')); };
        r.onerror = function(){ reject(apiError('파일을 읽지 못했어요')); };
        r.readAsDataURL(file);
      } catch(e){ reject(apiError('파일을 읽지 못했어요')); }
    });
  }

  function pickContract(){
    if (!state.canEdit || state.contractBusy) return;
    var input = document.getElementById('contractInput');
    if (!input) return;
    input.value = '';
    input.click();
  }

  async function onContractPicked(input){
    if (!state.canEdit || state.contractBusy) return;
    var site = currentSite();
    if (!site) return;
    var files = [];
    var picked = input.files || [];
    for (var i = 0; i < picked.length; i++) files.push(picked[i]);
    input.value = '';
    if (!files.length) return;

    var have = (Array.isArray(site.contracts) ? site.contracts : []).length;
    var room = MAX_CONTRACTS - have;
    if (room <= 0){ toast('계약서는 최대 ' + MAX_CONTRACTS + '개까지 첨부할 수 있어요'); return; }
    var list = files.slice(0, room);
    if (files.length > room) toast('계약서는 ' + MAX_CONTRACTS + '개까지라 앞의 ' + room + '개만 올렸어요');

    state.contractBusy = true;
    state.saving++;
    renderSync();
    var added = [];
    var failed = 0;
    try {
      for (var k = 0; k < list.length; k++){
        var file = list[k];
        toast('계약서 올리는 중… ' + (k + 1) + '/' + list.length, null, 20000);
        var dataUrl = '';
        if (isPdfFile(file)){
          if (file.size > MAX_CONTRACT_BYTES) throw apiError((file.name || 'PDF') + ' · PDF는 4MB까지 올릴 수 있어요');
          dataUrl = await readAsDataUrl(file);
        } else if (isImageFile(file)){
          dataUrl = await compressImage(file, 1600, 0.85);
        } else {
          throw apiError((file.name || '파일') + ' · PDF나 사진(JPG·PNG)만 올릴 수 있어요');
        }
        var res = await apiPost({ action: 'upload', kind: 'contract', name: file.name || '계약서', data: dataUrl }, '/api/photo');
        if (res && res.id){
          added.push({
            id: res.id,
            name: res.name || file.name || '계약서',
            type: res.type || (isPdfFile(file) ? 'application/pdf' : 'image/jpeg'),
            size: res.size || file.size || 0,
            uploadedAt: res.uploadedAt || nowIso()
          });
        }
      }
    } catch(err){
      failed = list.length - added.length;
      toast(err.message || '계약서를 올리지 못했어요', null, 4600);
    }
    state.saving--;
    state.contractBusy = false;

    if (added.length){
      var fresh = currentSite();
      var base = fresh && Array.isArray(fresh.contracts) ? fresh.contracts.slice() : [];
      var body = await mutate({ action: 'save-contracts', siteId: (fresh || site).id, contracts: base.concat(added).slice(0, MAX_CONTRACTS) }, null);
      if (body){
        /* 방금 올린 계약서를 기억해 두었다가 '계약서 → 정산 채우기' 로 바로 이어 준다. */
        state.cfRecent = {
          siteId: (fresh || site).id,
          ids: added.map(function(a){ return a.id; }),
          at: Date.now()
        };
        toast(added.length + '개 계약서를 첨부했어요' + (failed ? ' · ' + failed + '개 실패' : ''));
        render();
      } else {
        /* 목록 저장이 실패하면 올라간 파일만 남으므로 지운다. */
        for (var d = 0; d < added.length; d++){
          try { await apiDelete('/api/photo?kind=contract&id=' + encodeURIComponent(added[d].id)); } catch(e){}
        }
      }
      return;
    }
    render();
  }

  async function openContract(id){
    var site = currentSite();
    if (!site) return;
    var docs = Array.isArray(site.contracts) ? site.contracts : [];
    var doc = null;
    for (var i = 0; i < docs.length; i++) if (docs[i].id === id) doc = docs[i];
    if (!doc) return;
    var headers = state.token ? { 'Authorization': 'Bearer ' + state.token } : {};
    try {
      toast('계약서 불러오는 중…', null, 8000);
      var res = await fetch('/api/photo?kind=contract&id=' + encodeURIComponent(id), { headers: headers, cache: 'no-store' });
      if (!res.ok) throw apiError(res.status === 401 ? '로그인이 만료됐어요. 다시 로그인해 주세요.' : '계약서를 열지 못했어요');
      showDocModal(doc, await res.blob());
    } catch(err){
      toast(err.message || '계약서를 열지 못했어요');
    }
  }

  function revokeDocUrls(){
    if (!state.docUrls) return;
    try { URL.revokeObjectURL(state.docUrls.main); } catch(e){}
    state.docUrls = null;
  }

  function showDocModal(doc, blob){
    var overlay = document.getElementById('docOverlay');
    var img = document.getElementById('docImg');
    var frame = document.getElementById('docFrame');
    if (!overlay || !img || !frame) return;
    hideToast();
    revokeDocUrls();
    state.docUrls = { main: URL.createObjectURL(blob) };
    var isImg = /^image\//.test((blob && blob.type) || doc.type || '');
    if (isImg){
      img.src = state.docUrls.main;
      img.hidden = false;
      frame.hidden = true;
      frame.removeAttribute('src');
    } else {
      frame.src = state.docUrls.main;
      frame.hidden = false;
      img.hidden = true;
      img.removeAttribute('src');
    }
    var nameEl = document.getElementById('docName');
    if (nameEl) nameEl.textContent = doc.name || '계약서';
    if (frame) frame.title = (doc.name || '파일') + ' 미리보기';
    img.alt = (doc.name || '파일') + ' 미리보기';
    var open = document.getElementById('docOpen');
    if (open){ open.href = state.docUrls.main; open.hidden = isImg; }
    var save = document.getElementById('docSave');
    if (save){ save.href = state.docUrls.main; save.download = doc.name || '계약서'; }
    overlay.hidden = false;
    document.body.classList.add('modal-open');
  }

  function closeDocModal(){
    var overlay = document.getElementById('docOverlay');
    if (!overlay || overlay.hidden) return;
    overlay.hidden = true;
    var img = document.getElementById('docImg');
    if (img){ img.removeAttribute('src'); img.hidden = true; }
    var frame = document.getElementById('docFrame');
    if (frame){ frame.removeAttribute('src'); frame.hidden = true; }
    revokeDocUrls();
    if (isModalClosed()) document.body.classList.remove('modal-open');
  }

  async function deleteContract(id){
    var site = currentSite();
    if (!site || !state.canEdit) return;
    var list = (Array.isArray(site.contracts) ? site.contracts : []).filter(function(c){ return c.id !== id; });
    var body = await mutate({ action: 'save-contracts', siteId: site.id, contracts: list }, null);
    if (!body) return;
    try { await apiDelete('/api/photo?kind=contract&id=' + encodeURIComponent(id)); } catch(e){}
    state.confirmDeleteDoc = null;
    render();
    toast('계약서를 삭제했어요');
  }

  /* ================= 손익정산 (관리자 전용) =================
   * 매출 = 계약 총액(직접 입력) 또는 가계약금+착수금+중도금+잔금 합계.
   * 지출 = 지출 한 건의 세전 금액(supplyAmount) 합계 — 부가세·원천세는 따로 쌓아 보여준다.
   */
  function pctText(v){
    var n = Number(v);
    if (!isFinite(n)) n = 0;
    return (Math.round(n * 10) / 10).toFixed(1) + '%';
  }

  /* 서버(api/schedule.js computeExpense)와 같은 계산 — 화면 미리보기용 */
  function calcExpense(proofType, amount, vatIncluded){
    var a = Math.round(Number(amount) || 0);
    if (proofType === 'tax'){
      if (vatIncluded){
        var supply = Math.round(a / 1.1);
        return { supplyAmount: supply, taxAmount: a - supply, netPaid: a };
      }
      var tvat = Math.round(a * 0.1);
      return { supplyAmount: a, taxAmount: tvat, netPaid: a + tvat };
    }
    if (proofType === 'withholding'){
      var w = Math.round(a * 0.033);
      return { supplyAmount: a, taxAmount: w, netPaid: a - w };
    }
    return { supplyAmount: a, taxAmount: 0, netPaid: a };
  }

  /* v39.70 — AS 보수 비용에서 생긴 지출인지. 표시(isAs) · AS 연결(asRequestId) ·
     옛 데이터의 `[AS 보수]` 접두사 중 하나라도 있으면 AS 항목 지출이다. */
  function isAsExpense(e){
    if (!e) return false;
    if (e.isAs === true) return true;
    if (e.asRequestId) return true;
    return String(e.category || '').indexOf('[AS 보수]') === 0;
  }

  function financeOf(site){
    var f = (site && site.finance) || {};
    var list = Array.isArray(f.expenses) ? f.expenses.slice() : [];
    var contractTotal = Number(f.contractTotal) || 0;
    var pay = sitePayments(site);
    var payTotal = 0;
    var payList = payRows(pay);
    for (var i = 0; i < payList.length; i++) payTotal += Number(payList[i].item.amount) || 0;
    /* 매출 = 기본 계약(직접 입력 또는 가계약금+착수금+중도금(전차수)+잔금) + 고객이 서명한 추가공사 합계 */
    var baseRevenue = contractTotal > 0 ? contractTotal : payTotal;
    var changeTotal = changeTotalOf(site);
    var changeCount = changeApprovedCount(site);
    var pending = changePendingOf(site);
    var revenue = baseRevenue + changeTotal;
    var by = {};
    for (var p = 0; p < PROOF_ORDER.length; p++){
      by[PROOF_ORDER[p]] = { count: 0, supply: 0, tax: 0, net: 0 };
    }
    var spend = 0, netPaid = 0;
    var taxCount = 0, taxDone = 0, taxPending = 0;
    /* v39.70 — 일반 공사 지출과 AS 항목 지출을 따로 쌓는다(합계는 둘을 더한 값). */
    var gen = { count: 0, spend: 0, net: 0, vat: 0, wh: 0, taxCount: 0, taxDone: 0, taxPending: 0 };
    var asg = { count: 0, spend: 0, net: 0, vat: 0, wh: 0, taxCount: 0, taxDone: 0, taxPending: 0 };
    for (var j = 0; j < list.length; j++){
      var e = list[j] || {};
      var supply = Number(e.supplyAmount) || 0;
      var tax = Number(e.taxAmount) || 0;
      var net = Number(e.netPaid) || 0;
      var g = by[e.proofType] || by.simple;
      spend += supply; netPaid += net;
      g.count++; g.supply += supply; g.tax += tax; g.net += net;
      var bucket = isAsExpense(e) ? asg : gen;
      bucket.count++; bucket.spend += supply; bucket.net += net;
      if (e.proofType === 'tax') bucket.vat += tax;
      else if (e.proofType === 'withholding') bucket.wh += tax;
      /* v39.69 — 세금계산서 수취 확인 건수 */
      if (e.proofType === 'tax'){
        taxCount++;
        if (e.taxStatus === 'received') taxDone++; else taxPending++;
        bucket.taxCount++;
        if (e.taxStatus === 'received') bucket.taxDone++; else bucket.taxPending++;
      }
    }
    list.sort(function(a, b){
      var da = String(a.date || ''), db = String(b.date || '');
      if (da !== db) return da < db ? 1 : -1;
      return String(a.createdAt || '') < String(b.createdAt || '') ? 1 : -1;
    });
    var genList = [], asList = [];
    for (var si = 0; si < list.length; si++){
      if (isAsExpense(list[si])) asList.push(list[si]); else genList.push(list[si]);
    }
    var profit = revenue - spend;
    /* AS를 빼고 본 공사 순수익 — AS 비용이 공사 수익을 얼마나 깎았는지 한눈에 보이게. */
    var profitExAs = revenue - gen.spend;
    /* 목표 마진 20% — 목표 이익과, 그만큼 남기려면 써야 할 지출 한도(80%). */
    var targetMargin = Math.round(revenue * TARGET_MARGIN);
    var spendLimit = Math.round(revenue * TARGET_SPEND_RATIO);
    return {
      expenses: list,
      contractTotal: contractTotal,
      budgetByTask: (f.budgetByTask && typeof f.budgetByTask === 'object') ? f.budgetByTask : {},
      revenueAuto: !(contractTotal > 0),
      payTotal: payTotal,
      baseRevenue: baseRevenue,
      changeTotal: changeTotal,
      changeCount: changeCount,
      changePendingTotal: pending.total,
      changePendingCount: pending.count,
      expectedRevenue: revenue + pending.total,
      revenue: revenue,
      spend: spend,
      netPaid: netPaid,
      vat: by.tax.tax,
      withholdingTax: by.withholding.tax,
      taxCount: taxCount,
      taxDone: taxDone,
      taxPending: taxPending,
      profit: profit,
      margin: revenue > 0 ? profit / revenue * 100 : 0,
      targetMargin: targetMargin,
      spendLimit: spendLimit,
      spendRoom: spendLimit - spend,
      by: by,
      /* v39.70 — 일반 공사 지출 / AS 항목 지출 분리 */
      genExpenses: genList,
      asExpenses: asList,
      genCount: gen.count,
      asCount: asg.count,
      genSpend: gen.spend,
      asSpend: asg.spend,
      genNetPaid: gen.net,
      asNetPaid: asg.net,
      genVat: gen.vat,
      asVat: asg.vat,
      genWithholdingTax: gen.wh,
      asWithholdingTax: asg.wh,
      genTaxCount: gen.taxCount,
      genTaxDone: gen.taxDone,
      genTaxPending: gen.taxPending,
      asTaxCount: asg.taxCount,
      asTaxDone: asg.taxDone,
      asTaxPending: asg.taxPending,
      profitExAs: profitExAs
    };
  }

  function financeTotals(){
    var t = { revenue: 0, spend: 0, netPaid: 0, vat: 0, withholdingTax: 0, profit: 0, margin: 0, count: 0, changeTotal: 0, changePendingTotal: 0, changePendingCount: 0, baseRevenue: 0, changeCount: 0 };
    for (var i = 0; i < state.sites.length; i++){
      var f = financeOf(state.sites[i]);
      t.baseRevenue += f.baseRevenue;
      t.changeCount += f.changeCount;
      t.revenue += f.revenue;
      t.spend += f.spend;
      t.netPaid += f.netPaid;
      t.vat += f.vat;
      t.withholdingTax += f.withholdingTax;
      t.changeTotal += f.changeTotal;
      t.changePendingTotal += f.changePendingTotal || 0;
      t.changePendingCount += f.changePendingCount || 0;
      t.count += f.expenses.length;
    }
    t.expectedRevenue = t.revenue + t.changePendingTotal;
    t.profit = t.revenue - t.spend;
    t.margin = t.revenue > 0 ? t.profit / t.revenue * 100 : 0;
    t.targetMargin = Math.round(t.revenue * TARGET_MARGIN);
    t.spendLimit = Math.round(t.revenue * TARGET_SPEND_RATIO);
    t.spendRoom = t.spendLimit - t.spend;
    return t;
  }

  /* 목표 마진 %(기본 20%) · 목표 지출 한도 · 한도 대비 여유(또는 초과) — % 직접 수정 가능 */
  /* v39.76 — 현장별 이윤율은 서버(site.targetMargin)에 저장한다.
     저장값이 있으면 그것을, 없으면 이 기기에 예전에 저장한 값을, 그것도 없으면 20%. */
  function siteMarginPct(siteId){
    var id = siteId || state.currentId;
    var site = id ? siteById(id) : null;
    if (site && site.targetMargin !== null && site.targetMargin !== undefined && site.targetMargin !== '' && !isNaN(Number(site.targetMargin))){
      return Math.max(0, Math.min(99, Number(site.targetMargin)));
    }
    return null;
  }
  var siteMarginTimers = {};
  function queueSiteMarginSave(siteId, pct){
    if (!state.canEdit || !siteId || CLIENT_MODE || PARTNER_MODE) return;
    var key = String(siteId);
    if (siteMarginTimers[key]) clearTimeout(siteMarginTimers[key]);
    siteMarginTimers[key] = setTimeout(function(){
      delete siteMarginTimers[key];
      apiPost({ action: 'set-target-margin', siteId: siteId, targetMargin: pct })
        .then(function(body){ if (body) applyServerState(body); })
        .catch(function(err){ toast((err && err.message) || '이윤율을 저장하지 못했어요', 'err', 4200); });
    }, 650);
  }
  function getMarginPct(scope, siteId){
    var key = scope === 'company' ? 'hhauz:margin-pct:company' : ('hhauz:margin-pct:site:' + (siteId || 'default'));
    if (scope !== 'company'){
      var saved = siteMarginPct(siteId);
      if (saved !== null) return saved;
    }
    try {
      var v = localStorage.getItem(key);
      if (v !== null && v !== '' && !isNaN(Number(v))) return Math.max(0, Math.min(99, Number(v)));
    } catch(e){}
    return 20;
  }
  function setMarginPct(scope, siteId, pct){
    var n = Math.max(0, Math.min(99, Number(pct)));
    if (isNaN(n)) n = 20;
    /* 0.5 단위 입력을 그대로 살린다. */
    n = Math.round(n * 10) / 10;
    var key = scope === 'company' ? 'hhauz:margin-pct:company' : ('hhauz:margin-pct:site:' + (siteId || 'default'));
    try { localStorage.setItem(key, String(n)); } catch(e){}
    if (scope !== 'company'){
      var id = siteId || state.currentId;
      var site = id ? siteById(id) : null;
      if (site) site.targetMargin = n;
      queueSiteMarginSave(id, n);
    }
    return n;
  }
  window.refreshTargetMarginBox = function(box, p){
    if (!box) return;
    var rev = Number(box.getAttribute('data-target-rev') || 0);
    var spend = Number(box.getAttribute('data-target-spend') || 0);
    var goal = Math.round(rev * (p / 100));
    var limitPct = Math.round((100 - p) * 10) / 10;
    var limit = Math.round(rev * ((100 - p) / 100));
    var room = limit - spend;
    var over = room < 0;
    var plEl = box.querySelector('.ft-pct-lbl');
    var gEl = box.querySelector('.ft-goal');
    var llEl = box.querySelector('.ft-lim-lbl');
    var lEl = box.querySelector('.ft-lim');
    var rbEl = box.querySelector('.ft-room-box');
    var rlEl = box.querySelector('.ft-room-lbl');
    var rEl = box.querySelector('.ft-room');
    if (plEl) plEl.textContent = '목표 마진(' + p + '%)';
    if (gEl) gEl.innerHTML = moneyText(goal) + '<i>원</i>';
    if (llEl) llEl.textContent = '지출 한도(' + limitPct + '%)';
    if (lEl) lEl.innerHTML = moneyText(limit) + '<i>원</i>';
    if (rbEl){ rbEl.classList.toggle('over', over); rbEl.classList.toggle('room', !over); }
    if (rlEl) rlEl.textContent = over ? '한도 초과' : '지출 여유';
    if (rEl) rEl.innerHTML = (over ? '-' : '') + moneyText(Math.abs(room)) + '<i>원</i>';
  };
  function targetHTML(revenue, spend, pct, scope, siteId){
    var p = (pct != null && !isNaN(Number(pct))) ? Math.max(0, Math.min(99, Number(pct))) : getMarginPct(scope || 'site', siteId);
    var rev = Math.max(0, Number(revenue) || 0);
    var goal = Math.round(rev * (p / 100));
    var limitPct = Math.round((100 - p) * 10) / 10;
    var limit = Math.round(rev * ((100 - p) / 100));
    var room = limit - (Number(spend) || 0);
    var over = room < 0;
    return '<div class="fin-target-wrap" data-target-rev="' + rev + '" data-target-spend="' + (Number(spend) || 0) + '" data-target-scope="' + esc(scope || 'site') + '" data-target-site="' + esc(siteId || '') + '">'
      + '<div class="ft-ctrl-bar">'
      +   '<span class="ft-ctrl-lbl">목표 마진율 설정</span>'
      +   '<div class="ft-ctrl-grp">'
      +     '<button type="button" class="ft-step-btn" data-act="target-margin-step" data-delta="-1" aria-label="목표 마진 1% 내리기">−</button>'
      +     '<label class="ft-pct-box"><input type="number" inputmode="decimal" class="ft-pct-in no-box" data-act="target-margin-input" min="0" max="99" step="0.5" value="' + p + '" aria-label="목표 이윤율"><span>%</span></label>'
      +     '<button type="button" class="ft-step-btn" data-act="target-margin-step" data-delta="1" aria-label="목표 마진 1% 올리기">+</button>'
      +   '</div>'
      + '</div>'
      + '<div class="fin-target">'
      +   '<div><span class="ft-pct-lbl">목표 마진(' + p + '%)</span><b class="ft-goal">' + moneyText(goal) + '<i>원</i></b></div>'
      +   '<div><span class="ft-lim-lbl">지출 한도(' + limitPct + '%)</span><b class="ft-lim">' + moneyText(limit) + '<i>원</i></b></div>'
      +   '<div class="ft-room-box ' + (over ? 'over' : 'room') + '"><span class="ft-room-lbl">' + (over ? '한도 초과' : '지출 여유') + '</span><b class="ft-room">'
      +   (over ? '-' : '') + moneyText(Math.abs(room)) + '<i>원</i></b></div>'
      + '</div>'
      + '</div>';
  }

  /* 합의(서명)된 추가공사 항목 — 매출 내역 박스에 항목명·금액으로 보여 준다. */
  function approvedChangeItems(site){
    var list = changesOf(site), out = [];
    for (var i = 0; i < list.length; i++){
      var c = list[i];
      if (!c || !c.approved) continue;
      out.push({ title: c.title || '추가공사', amount: Number(c.amount) || 0, siteName: site.name || '' });
    }
    return out;
  }
  function allApprovedChangeItems(){
    var out = [];
    for (var i = 0; i < state.sites.length; i++) out = out.concat(approvedChangeItems(state.sites[i]));
    return out;
  }

  /* 매출 내역 박스 — 기본 계약 + 합의 추가공사 = 총 매출을 한눈에. 서명 대기는 그 아래에 따로. */
  function revenueBoxHTML(o){
    var base = Number(o.base) || 0, add = Number(o.changeTotal) || 0, rev = Number(o.revenue) || 0;
    var n = Number(o.changeCount) || 0;
    var items = o.items || [];
    var html = '<div class="revbox">'
      + '<div class="revline base"><span class="rev-k">기본 계약</span>'
      +   '<b class="rev-v">' + moneyText(base) + '<i>원</i></b></div>'
      + '<div class="revline add"><span class="rev-k"><em class="rev-op">+</em>합의 추가공사'
      +   '<em class="rev-n' + (n ? '' : ' zero') + '">' + n + '건</em></span>'
      +   '<b class="rev-v">' + (add ? '+' : '') + moneyText(add) + '<i>원</i></b></div>';
    if (items.length){
      html += '<div class="rev-items">';
      for (var i = 0; i < Math.min(4, items.length); i++){
        var it = items[i];
        html += '<span class="rev-item">'
          + (o.withSite && it.siteName ? '<em class="rev-site">' + esc(it.siteName) + '</em>' : '')
          + '<b>' + esc(it.title || '추가공사') + '</b>'
          + '<em class="rev-amt">+' + moneyText(it.amount) + '원</em></span>';
      }
      if (items.length > 4) html += '<span class="rev-item more">+' + (items.length - 4) + '건</span>';
      html += '</div>';
    }
    html += '<div class="revline total"><span class="rev-k"><em class="rev-op">=</em>총 매출</span>'
      + '<b class="rev-v">' + moneyText(rev) + '<i>원</i></b></div>';
    if (o.pendingCount){
      html += '<div class="revpending"><b>서명 대기 ' + o.pendingCount + '건 +' + moneyText(o.pendingTotal) + '원</b>'
        + '<span>합의 시 예상 매출 <b>' + moneyText(o.expected) + '원</b></span></div>';
    }
    return html + '</div>';
  }

  function fstatHTML(kind, label, value, extra){
    return '<div class="fstat' + (kind ? ' ' + kind : '') + '"><span>' + esc(label) + '</span>'
      + '<b>' + value + '</b>'
      + (extra ? '<span class="mini">' + esc(extra) + '</span>' : '')
      + '</div>';
  }

  /* v39.69 — 세금계산서 수취 현황 한 줄(지출 요약 바로 아래).
     v39.70 — 일반 공사 지출과 AS 항목 지출을 나눠서도 보여 준다. */
  function taxGroupHTML(label, cls, n, done, pend){
    return '<div class="tx-grp' + (cls ? ' ' + cls : '') + '">'
      + '<span>' + esc(label) + '<em>' + (Number(n) || 0) + '건</em></span>'
      + '<b>수취 ' + (Number(done) || 0) + ' · 미수취 ' + (Number(pend) || 0) + '</b></div>';
  }
  function taxSummaryHTML(fin){
    var total = fin.taxCount || 0, done = fin.taxDone || 0, pend = fin.taxPending || 0;
    var pct = total ? Math.round((done / total) * 100) : 0;
    return '<div class="taxsum' + (pend ? ' has-pend' : '') + '">'
      + '<div class="tx-s"><span>세금계산서</span><b>' + total + '<i>건</i></b></div>'
      + '<div class="tx-s ok"><span>수취 확인</span><b>' + done + '<i>건</i></b></div>'
      + '<div class="tx-s' + (pend ? ' warn' : '') + '"><span>미수취 · 미확인</span><b>' + pend + '<i>건</i></b></div>'
      + '<div class="tx-bar" aria-hidden="true"><i style="width:' + pct + '%"></i></div>'
      + (total
          ? taxGroupHTML('일반 공사 지출', '', fin.genTaxCount, fin.genTaxDone, fin.genTaxPending)
            + taxGroupHTML('AS 항목 지출', 'as', fin.asTaxCount, fin.asTaxDone, fin.asTaxPending)
          : '')
      + '</div>';
  }

  function proofCardsHTML(fin){
    var out = '';
    for (var i = 0; i < PROOF_ORDER.length; i++){
      var k = PROOF_ORDER[i];
      var g = fin.by[k] || { count: 0, supply: 0, tax: 0, net: 0 };
      var lines;
      if (k === 'tax') lines = '공급가 ' + moneyText(g.supply) + ' · 부가세 ' + moneyText(g.tax) + ' · 지급 ' + moneyText(g.net);
      else if (k === 'withholding') lines = '총액 ' + moneyText(g.supply) + ' · 공제 ' + moneyText(g.tax) + ' · 실지급 ' + moneyText(g.net);
      else lines = '실지출 ' + moneyText(g.supply) + '원';
      out += '<div class="pcard"><span class="pc-k">' + esc(PROOF_LABEL[k]) + '<em>' + g.count + '건</em></span>'
        + '<div class="pc-v">' + moneyText(g.supply) + '원</div>'
        + '<div class="pc-s">' + esc(lines) + '</div></div>';
    }
    return out;
  }

  function expensePreviewHTML(pt, amount, vat){
    var c = calcExpense(pt, amount, vat);
    if (pt === 'tax'){
      return '<div class="pl"><span>공급가</span><b>' + moneyText(c.supplyAmount) + '원</b></div>'
        + '<div class="pl"><span>부가세 10%</span><b>' + moneyText(c.taxAmount) + '원</b></div>'
        + '<div class="pl pt"><span>합계 · 실지출</span><b>' + moneyText(c.netPaid) + '원</b></div>'
        + '<div class="pnote">' + (vat ? '총액에서 공급가·부가세를 역산' : '공급가 기준 10%') + '</div>';
    }
    if (pt === 'withholding'){
      return '<div class="pl"><span>총 인건비 (세전)</span><b>' + moneyText(c.supplyAmount) + '원</b></div>'
        + '<div class="pl"><span>원천세 3.3% (소득3%+지방0.3%)</span><b>-' + moneyText(c.taxAmount) + '원</b></div>'
        + '<div class="pl pt"><span>실지급액</span><b>' + moneyText(c.netPaid) + '원</b></div>';
    }
    return '<div class="pl pt"><span>실지출</span><b>' + moneyText(c.netPaid) + '원</b></div>';
  }

  /* v39.69 — 지출 입력의 `업체`에 등록 거래처를 자동완성으로 붙인다(직접 입력도 그대로 가능). */
  function expVendorOptionsHTML(){
    var list = (typeof contactsList === 'function') ? contactsList() : [];
    var seen = {}, out = [];
    for (var i = 0; i < list.length && out.length < 200; i++){
      var c = list[i] || {};
      var co = String(c.company || '').trim();
      var nm = String(c.name || '').trim();
      var value = co || nm;
      if (!value || seen[value]) continue;
      seen[value] = 1;
      var hint = [co && nm ? nm : '', c.trade || ''].filter(Boolean).join(' · ');
      out.push('<option value="' + esc(value) + '"' + (hint ? ' label="' + esc(hint) + '"' : '') + '></option>');
    }
    return '<datalist id="expVendorList">' + out.join('') + '</datalist>';
  }

  function expenseFormHTML(site, exp){
    var e = exp || {};
    var pt = PROOF_ORDER.indexOf(e.proofType) >= 0 ? e.proofType : (state.finProof || 'tax');
    if (PROOF_ORDER.indexOf(pt) < 0) pt = 'tax';
    var vat = pt === 'tax' && e.vatIncluded === true;
    var amtLabel = pt === 'withholding' ? '총 인건비 (세전)' : (pt === 'tax' ? (vat ? '총액 (부가세 포함)' : '공급가액 (세전)') : '금액');
    var opts = '';
    for (var i = 0; i < PROOF_ORDER.length; i++){
      var k = PROOF_ORDER[i];
      opts += '<option value="' + k + '"' + (k === pt ? ' selected' : '') + '>' + esc(PROOF_LABEL[k]) + '</option>';
    }
    var amount = Number(e.amountInput) || 0;
    return '<form class="expform" data-form="expense" data-site-id="' + esc(site.id) + '" data-id="' + esc(e.id || '') + '" data-proof="' + esc(pt) + '" novalidate>'
      + '<div class="etitle">' + (exp ? '지출 수정' : (esc(PROOF_LABEL[pt]) + ' 지출 추가')) + '<span class="tag">관리자 전용</span></div>'
      + '<div class="two">'
      +   '<label class="field"><span>날짜</span><input type="date" name="date" value="' + esc(e.date || todayStr()) + '"></label>'
      +   (exp
            ? '<label class="field"><span>증빙구분</span><select class="finsel" name="proofType">' + opts + '</select></label>'
            : '<div class="field"><span>증빙구분</span><div class="pf-fixed"><span class="pf ' + pt + '">' + esc(PROOF_LABEL[pt]) + '</span></div></div>')
      + '</div>'
      + '<div class="two">'
      +   '<label class="field"><span>공종 · 항목</span><input name="category" maxlength="40" autocomplete="off" placeholder="예: 목공" value="' + esc(e.category || '') + '"></label>'
      +   '<label class="field"><span>업체 · 작업자 <em>선택</em></span><input name="vendor" maxlength="40" autocomplete="off" list="expVendorList" placeholder="예: ○○목공" value="' + esc(e.vendor || '') + '"></label>'
      + '</div>'
      + expVendorOptionsHTML()
      + '<label class="field"><span class="exp-amt-label">' + esc(amtLabel) + '</span>'
      +   '<span class="moneywrap"><input class="exp-amount" name="amountInput" inputmode="numeric" autocomplete="off" placeholder="0" value="' + (amount ? esc(moneyText(amount)) : '') + '"><em>원</em></span></label>'
      + '<label class="switchrow exp-vat"' + (pt === 'tax' ? '' : ' hidden') + '>'
      +   '<span class="sw' + (vat ? ' on' : '') + '"><input type="checkbox" name="vatIncluded"' + (vat ? ' checked' : '') + '><i></i></span>'
      +   '<span class="swtext"><b>부가세 포함 금액으로 입력</b><em>켜면 총액에서 공급가·부가세를 역산합니다.</em></span>'
      + '</label>'
      /* v39.69 — 세금계산서 수취 확인(증빙구분이 세금계산서일 때만) */
      + '<label class="field exp-taxf"' + (pt === 'tax' ? '' : ' hidden') + '><span>세금계산서 수취 <em>거래처에서 받았는지</em></span>'
      +   '<select class="finsel" name="taxStatus">'
      +     '<option value="pending"' + (e.taxStatus === 'received' ? '' : ' selected') + '>미수취 · 아직 못 받음</option>'
      +     '<option value="received"' + (e.taxStatus === 'received' ? ' selected' : '') + '>수취 확인</option>'
      +   '</select></label>'
      + '<div class="exp-preview">' + expensePreviewHTML(pt, amount, vat) + '</div>'
      + '<label class="field"><span>메모 <em>선택</em></span><input name="memo" maxlength="200" autocomplete="off" placeholder="예: 3차 목공 잔금" value="' + esc(e.memo || '') + '"></label>'
      + expReceiptsHTML()
      + '<div class="ed-actions">'
      +   '<button type="submit" class="btn primary sm">' + (exp ? '수정 저장' : '지출 기록') + '</button>'
      +   '<button type="button" class="btn ghost sm" data-act="exp-cancel">취소</button>'
      + '</div>'
      + '</form>';
  }

  /* 지출 영수증 — 선택 사항. 기존 사진과 새로 고른 사진을 함께 보여 준다. */
  function expReceiptCellsHTML(){
    var cells = '';
    var old = state.expReceipts || [], fresh = state.expFiles || [];
    for (var i = 0; i < old.length; i++){
      cells += '<span class="as-thumb"><button type="button" class="rthumb" data-act="exp-receipt-view" data-photo="' + esc(old[i]) + '" data-name="영수증 ' + (i + 1) + '" aria-label="영수증 ' + (i + 1) + ' 보기">'
        + '<img src="' + photoUrl(old[i]) + '" alt="영수증 ' + (i + 1) + '" loading="lazy" decoding="async"></button>'
        + '<button type="button" data-act="exp-receipt-del" data-i="' + i + '" aria-label="영수증 빼기">×</button></span>';
    }
    for (var j = 0; j < fresh.length; j++){
      cells += '<span class="as-thumb"><img src="' + fresh[j].url + '" alt="새 영수증 ' + (j + 1) + '" loading="lazy" decoding="async">'
        + '<button type="button" data-act="exp-file-del" data-i="' + j + '" aria-label="사진 빼기">×</button></span>';
    }
    return cells;
  }

  function expReceiptTotal(){ return (state.expReceipts || []).length + (state.expFiles || []).length; }

  function expReceiptsHTML(){
    var total = expReceiptTotal();
    return '<div class="field" style="gap:6px"><span>영수증 사진 <em>선택 · 최대 5장</em></span>'
      + '<div class="chg-acts" style="margin-top:0"><button type="button" class="btn sm" data-act="exp-receipt-pick"' + (total >= 5 ? ' disabled' : '') + '>영수증 첨부</button>'
      +   '<span class="as-tip exp-receipt-count">' + (total ? total + '장 첨부됨' : '없어도 저장할 수 있어요') + '</span></div>'
      + '<div class="as-thumbs exp-receipts">' + expReceiptCellsHTML() + '</div></div>';
  }

  function refreshExpReceipts(){
    var form = document.querySelector('#view form[data-form="expense"]');
    if (!form) return;
    var box = form.querySelector('.exp-receipts');
    if (box) box.innerHTML = expReceiptCellsHTML();
    var cnt = form.querySelector('.exp-receipt-count');
    if (cnt) cnt.textContent = expReceiptTotal() ? expReceiptTotal() + '장 첨부됨' : '없어도 저장할 수 있어요';
    var btn = form.querySelector('[data-act="exp-receipt-pick"]');
    if (btn) btn.disabled = expReceiptTotal() >= 5;
  }

  function clearExpFiles(){
    for (var i = 0; i < (state.expFiles || []).length; i++){
      try { URL.revokeObjectURL(state.expFiles[i].url); } catch(e){}
    }
    state.expFiles = [];
  }

  function refreshExpenseForm(form){
    if (!form || !form.elements) return;
    var pt = form.elements.proofType ? form.elements.proofType.value : (form.getAttribute('data-proof') || state.finProof || 'tax');
    if (PROOF_ORDER.indexOf(pt) < 0) pt = 'simple';
    var vatOn = !!(form.elements.vatIncluded && form.elements.vatIncluded.checked);
    var useVat = pt === 'tax' && vatOn;
    var vatBox = form.querySelector('.exp-vat');
    if (vatBox) vatBox.hidden = pt !== 'tax';
    var taxBox = form.querySelector('.exp-taxf');
    if (taxBox) taxBox.hidden = pt !== 'tax';
    var lbl = form.querySelector('.exp-amt-label');
    if (lbl) lbl.textContent = pt === 'withholding' ? '총 인건비 (세전)' : (pt === 'tax' ? (useVat ? '총액 (부가세 포함)' : '공급가액 (세전)') : '금액');
    var amount = form.elements.amountInput ? moneyValue(form.elements.amountInput.value) : 0;
    var box = form.querySelector('.exp-preview');
    if (box) box.innerHTML = expensePreviewHTML(pt, amount, useVat);
  }

  function readExpenseForm(form){
    var pt = form.elements.proofType ? form.elements.proofType.value : (form.getAttribute('data-proof') || state.finProof || 'tax');
    if (PROOF_ORDER.indexOf(pt) < 0) pt = 'simple';
    var vat = pt === 'tax' && !!(form.elements.vatIncluded && form.elements.vatIncluded.checked);
    var amount = form.elements.amountInput ? moneyValue(form.elements.amountInput.value) : 0;
    return {
      id: form.getAttribute('data-id') || '',
      date: form.elements.date ? (form.elements.date.value || todayStr()) : todayStr(),
      category: form.elements.category ? String(form.elements.category.value || '').trim().slice(0, 40) : '',
      vendor: form.elements.vendor ? String(form.elements.vendor.value || '').trim().slice(0, 40) : '',
      proofType: pt,
      /* v39.69 — 세금계산서 수취 확인 상태 */
      taxStatus: pt === 'tax' ? (form.elements.taxStatus && form.elements.taxStatus.value === 'received' ? 'received' : 'pending') : '',
      amountInput: amount,
      vatIncluded: vat,
      memo: form.elements.memo ? String(form.elements.memo.value || '').trim().slice(0, 200) : ''
    };
  }

  function expenseRowHTML(e, readOnly){
    var confirming = !readOnly && state.confirmDelExpense === e.id;
    var detail;
    if (e.proofType === 'tax') detail = '공급가 ' + moneyText(e.supplyAmount) + ' · 부가세 ' + moneyText(e.taxAmount) + (e.vatIncluded ? ' (포함 입력)' : '');
    else if (e.proofType === 'withholding') detail = '총액 ' + moneyText(e.supplyAmount) + ' · 원천세 ' + moneyText(e.taxAmount) + ' · 실지급 ' + moneyText(e.netPaid);
    else detail = '실지출 ' + moneyText(e.netPaid) + '원';
    var name = e.category ? esc(e.category) : '지출';
    if (e.vendor) name += ' <span style="font-weight:600;color:var(--faint)">· ' + esc(e.vendor) + '</span>';
    /* v39.76 — 세금계산서 수취 표시. 읽기 전용(손익정산)에서는 누를 수 있는 칩 대신 상태만 보여 준다. */
    var taxChip = '';
    if (e.proofType === 'tax'){
      var taxOn = e.taxStatus === 'received';
      taxChip = readOnly
        ? '<span class="taxchip static' + (taxOn ? ' on' : '') + '">' + (taxOn ? '수취 확인' : '미수취') + '</span>'
        : '<button type="button" class="taxchip' + (taxOn ? ' on' : '') + '" data-act="exp-tax-toggle" data-id="' + esc(e.id) + '" aria-pressed="' + (taxOn ? 'true' : 'false') + '" title="눌러서 수취 확인 / 미수취 바꾸기">'
          + (taxOn ? '수취 확인' : '미수취') + '</button>';
    }
    return '<div class="exp' + (state.finEdit === e.id ? ' on' : '') + '">'
      + '<div class="ex-top"><span class="ex-b">' + name + '</span>'
      +   '<span class="ex-amt">' + moneyText(e.supplyAmount) + '<i>원</i></span></div>'
      + '<div class="ex-meta"><span class="pf ' + esc(e.proofType) + '">' + esc(PROOF_LABEL[e.proofType] || e.proofType) + '</span>'
      +   taxChip
      +   '<span>' + esc(fmtFull(e.date)) + '</span><span class="em">' + esc(detail) + '</span></div>'
      + (e.memo ? '<div class="ex-meta"><span class="em">' + esc(e.memo) + '</span></div>' : '')
      + expRowReceiptsHTML(e)
      + (readOnly ? '' : '<div class="ex-acts">'
      +   (confirming
          ? '<button type="button" class="btn danger sm" data-act="exp-del-confirm" data-id="' + esc(e.id) + '">삭제</button>'
            + '<button type="button" class="btn ghost sm" data-act="exp-del-cancel">취소</button>'
          : '<button type="button" class="btn sm" data-act="exp-edit" data-id="' + esc(e.id) + '">수정</button>'
            + '<button type="button" class="icon-btn sm" data-act="exp-del-ask" data-id="' + esc(e.id) + '" aria-label="지출 삭제">' + ICON_TRASH + '</button>')
      + '</div>')
      + '</div>';
  }

  function expRowReceiptsHTML(e){
    var list = Array.isArray(e.receipts) ? e.receipts : [];
    if (!list.length) return '';
    var cells = '';
    for (var i = 0; i < list.length; i++){
      cells += '<button type="button" class="ex-receipt" data-act="exp-receipt-view" data-photo="' + esc(list[i]) + '" data-name="' + esc((e.category || '지출') + ' 영수증 ' + (i + 1)) + '" aria-label="영수증 ' + (i + 1) + ' 크게 보기">'
        + '<img src="' + photoUrl(list[i]) + '" alt="영수증 ' + (i + 1) + '" loading="lazy" decoding="async"></button>';
    }
    return '<div class="ex-receipts">' + cells + '</div>';
  }

  /* ===== v39.70 — 일반 공사 지출 / AS 항목 지출 비용 분리 =====
     AS 보수 비용(AS 상세의 보수 비용)은 일반 공사 지출과 섞지 않고 따로 모은다.
     합계·순수익 계산에는 그대로 넣는다(실제로 나간 돈이다). */
  function spendSplitHTML(fin){
    var gen = Number(fin.genSpend) || 0;
    var as = Number(fin.asSpend) || 0;
    var tot = Number(fin.spend) || 0;
    var ex = Number(fin.profitExAs) || 0;
    return '<div class="finsplit">'
      + '<div class="fsr"><span>일반 공사 지출<em>' + (fin.genCount || 0) + '건</em></span>'
      +   '<b>' + moneyText(gen) + '<i>원</i></b></div>'
      + '<div class="fsr as"><span>AS 항목 지출 비용<em>' + (fin.asCount || 0) + '건</em></span>'
      +   '<b>' + moneyText(as) + '<i>원</i></b></div>'
      + '<div class="fsr tot"><span>총 지출 <em>세전</em></span>'
      +   '<b>' + moneyText(tot) + '<i>원</i></b></div>'
      + '<div class="fsr sep"><span>공사 순수익 <em>AS 제외</em></span>'
      +   '<b>' + moneyText(ex) + '<i>원</i></b></div>'
      + '</div>';
  }

  /* AS 지출 한 건에 이어진 AS 접수 내용 — 삭제·이름 변경에 대비해 매번 새로 찾는다. */
  function asExpenseSource(site, e){
    if (!e || !e.asRequestId || typeof asOf !== 'function') return null;
    var list = asOf(site) || [];
    for (var i = 0; i < list.length; i++) if (list[i].id === e.asRequestId) return list[i];
    return null;
  }

  function asExpenseRowHTML(site, e){
    var a = asExpenseSource(site, e);
    var cat = String(e.category || '').replace(/^\[AS 보수\]\s*/, '');
    var proc = (a && a.process) ? normProcName(a.process) : (cat || 'AS');
    var where = a ? (a.location || a.symptom || '') : '';
    var vendor = (a && a.repairVendor) || e.vendor || '';
    var memo = (a && a.repairMemo) || '';
    var st = a ? (a.hold ? '보류' : (a.status === 'done' ? '처리 완료' : (a.status === 'assigned' ? '시공자 전달' : '접수됨'))) : '';
    var detail = e.proofType === 'tax'
      ? ('공급가 ' + moneyText(e.supplyAmount) + ' · 부가세 ' + moneyText(e.taxAmount))
      : (e.proofType === 'withholding'
        ? ('총액 ' + moneyText(e.supplyAmount) + ' · 원천세 ' + moneyText(e.taxAmount) + ' · 실지급 ' + moneyText(e.netPaid))
        : ('실지출 ' + moneyText(e.netPaid)));
    return '<div class="exp asexp">'
      + '<div class="ex-top"><span class="ex-b">' + esc(proc)
      +   (where ? ' <span class="asx-where">' + esc(where) + '</span>' : '')
      +   '</span><span class="ex-amt">' + moneyText(e.supplyAmount) + '<i>원</i></span></div>'
      + '<div class="ex-meta"><span class="pf ' + esc(e.proofType) + '">' + esc(PROOF_LABEL[e.proofType] || e.proofType) + '</span>'
      +   (e.proofType === 'tax'
            ? '<button type="button" class="taxchip' + (e.taxStatus === 'received' ? ' on' : '') + '" data-act="exp-tax-toggle" data-id="' + esc(e.id) + '" aria-pressed="' + (e.taxStatus === 'received' ? 'true' : 'false') + '" title="눌러서 수취 확인 / 미수취 바꾸기">'
              + (e.taxStatus === 'received' ? '수취 확인' : '미수취') + '</button>'
            : '')
      +   '<span>' + esc(fmtFull(e.date)) + '</span>'
      +   (vendor ? '<span class="em">' + esc(vendor) + '</span>' : '')
      +   (st ? '<span class="asx-st">' + esc(st) + '</span>' : '')
      + '</div>'
      + '<div class="ex-meta"><span class="em">' + esc(detail + ' · ' + (memo || 'AS 보수')) + '</span></div>'
      + expRowReceiptsHTML(e)
      + '<div class="ex-acts">'
      +   (e.asRequestId ? '<button type="button" class="btn sm" data-act="fin-as-open" data-as="' + esc(e.asRequestId) + '">AS 상세</button>' : '')
      + '</div></div>';
  }

  /* AS 항목 지출 비용 카드 — 일반 지출 목록 바로 아래. 0건이면 단정한 한 줄만. */
  function asExpenseCardHTML(site, fin){
    var list = fin.asExpenses || [];
    var html = '<section class="fincard" id="finAsCard">'
      + '<div class="fin-head"><b>AS 항목 지출 비용</b>'
      +   '<span class="asx-count">' + list.length + '건</span>'
      +   '<span class="asx-sum">' + moneyText(fin.asSpend) + '원</span></div>';
    if (!list.length){
      return html + '<p class="fin-empty">등록된 AS 지출 비용이 없어요</p></section>';
    }
    for (var i = 0; i < list.length; i++) html += asExpenseRowHTML(site, list[i]);
    html += '<div class="fin-tbl">'
      + '<span class="fin-total">AS 합계 <b>' + moneyText(fin.asSpend) + '원</b> (세전)'
      +   (fin.asVat ? ' · 부가세 <b>' + moneyText(fin.asVat) + '원</b>' : '')
      +   ' · 실지출 <b>' + moneyText(fin.asNetPaid) + '원</b></span></div>'
      + '<p class="fin-note">AS 보수 비용은 <b>AS 상세 → 보수 비용</b>에서 고칩니다. 금액을 비우면 이 지출도 함께 빠집니다.</p>'
      + '</section>';
    return html;
  }

  /* ===== v39.77 — `지출관리` 앞에 먼저 뜨는 현장 선택 창 =====
     하단 바 `지출관리`를 누르면 장부를 바로 열지 않고, 먼저 이 창에서 현장을 고른다.
     v39.80 — 화면 가운데 모달에 3열 카드로 띡띡. 카드를 체크하고 `선택 완료`(또는 체크된 카드를 한 번 더)로
     확인 창 없이 바로 그 현장 장부가 열린다.
     손익정산의 `지출관리 열기`는 이미 그 현장을 보고 있으므로 이 창을 거치지 않는다. */
  function expPickBodyHTML(){
    var html = '', n = 0;
    var sel = spkSel('exp');
    for (var i = 0; i < state.sites.length; i++){
      var s = state.sites[i];
      if (!s || s.locked) continue;
      var f = financeOf(s);
      n++;
      var sub = f.expenses.length ? (moneyText(f.spend) + '원 · ' + f.expenses.length + '건') : '지출 없음';
      html += spkCardHTML({
        act: 'exp-pick-card', id: s.id, name: s.name, sub: sub,
        period: spkPeriodText(s), img: siteCoverSrc(s), on: s.id === sel
      });
    }
    if (!n){
      return '<p class="spk-empty">등록된 현장이 없어요.<br>아래 <b>새 현장 추가</b>로 먼저 만들어 주세요.</p>';
    }
    return html;
  }
  function renderExpPickSheet(){
    if (!state.expPickOpen) return;
    var ov = document.getElementById('expPickOverlay');
    var body = document.getElementById('expPickBody');
    if (!ov || !body || ov.hidden) return;
    var top = body.scrollTop;
    body.innerHTML = expPickBodyHTML();
    body.scrollTop = top;
  }
  function openExpPickSheet(){
    if (PARTNER_MODE || CLIENT_MODE || !state.canEdit) return;
    var ov = document.getElementById('expPickOverlay');
    var body = document.getElementById('expPickBody');
    if (!ov || !body) return;
    state.expPickOpen = true;
    body.scrollTop = 0;
    if (!spkSel('exp') && state.currentId) spkSetSel('exp', state.currentId);
    body.innerHTML = expPickBodyHTML();
    var goBtn = ov.querySelector('.spk-go');
    if (goBtn) goBtn.disabled = !spkSel('exp');
    ov.hidden = false;
    document.body.classList.add('modal-open');
    renderTabBar();
  }
  function closeExpPickSheet(){
    var ov = document.getElementById('expPickOverlay');
    if (!ov) return;
    state.expPickOpen = false;
    ov.hidden = true;
    if (isModalClosed()) document.body.classList.remove('modal-open');
    renderTabBar();
  }
  /* 현장을 골랐을 때 — 하단 바에서 왔으면 장부 팝업을 이어서 열고,
     장부 안 `현장 변경`으로 왔으면 장부는 그대로 둔 채 현장만 바꾼다. */
  function expPickChooseSite(id){
    if (!id || !state.sites.some(function(s){ return s.id === id; })) return;
    var inSheet = !!state.expSheetOpen;
    state.currentId = id;
    state.finEdit = null;
    state.finProof = null;
    state.confirmDelExpense = null;
    clearExpFiles();
    state.expReceipts = [];
    try { sessionStorage.setItem(SS_SITE, id); } catch(e){}
    if (inSheet){
      closeExpPickSheet();          /* 창 닫기는 히스토리 한 칸을 스스로 걷어 낸다 */
      render();
      return;
    }
    /* 하단 바에서 연 경우 — 현장 선택 팝업의 히스토리 칸을 장부 팝업이 물려받는다.
       그래서 뒤로가기 한 번이면 장부가 닫히고 홈으로 돌아간다(현장 선택 팝업이 다시 뜨지 않는다). */
    state.expPickOpen = false;
    if (typeof closeModalForNav === 'function') closeModalForNav('expPickOverlay');
    else closeExpPickSheet();
    openExpenseSheet();
    render();
  }

  /* ===== v39.76 — 하단 바 `지출관리` 팝업 =====
     현장을 고르고 그 자리에서 지출을 작성·수정·삭제한다. 손익정산과 같은 데이터(financeOf)를
     그대로 쓰므로 적는 즉시 지출 합계·AS 지출·순이익·마진율·CSV/정산서에 반영된다. */
  function expenseSheetSite(){
    var site = state.currentId ? siteById(state.currentId) : null;
    if (!site && state.sites && state.sites.length) site = state.sites[0];
    return site || null;
  }
  function expenseSheetSiteBarHTML(site){
    var out = '';
    for (var i = 0; i < state.sites.length; i++){
      var s = state.sites[i];
      if (!s || s.locked) continue;
      var f = financeOf(s);
      out += '<button type="button" class="exps-site' + (s.id === site.id ? ' on' : '') + '"'
        + ' data-act="exp-site" data-id="' + esc(s.id) + '" aria-pressed="' + (s.id === site.id ? 'true' : 'false') + '">'
        + '<b>' + esc(s.name) + '</b><em>' + moneyText(f.spend) + '원</em></button>';
    }
    return '<div class="exps-sites" role="tablist" aria-label="지출을 적을 현장 선택">' + out + '</div>';
  }
  function expenseSheetBodyHTML(){
    var site = expenseSheetSite();
    if (!site) return '<p class="fin-empty">등록된 현장이 없어요. 먼저 현장을 만들어 주세요.</p>';
    var fin = financeOf(site);
    var html = expenseSheetSiteBarHTML(site);
    html += '<div class="exps-sum">'
      + '<div><span>총 지출 <em>세전</em></span><b>' + moneyText(fin.spend) + '<i>원</i></b></div>'
      + '<div><span>부가세 포함 실지출</span><b>' + moneyText(fin.netPaid) + '<i>원</i></b></div>'
      + '<div><span>AS 항목 지출</span><b>' + moneyText(fin.asSpend) + '<i>원</i></b></div>'
      + '</div>';
    html += '<div class="exps-ctx"><b>' + esc(site.name) + '</b>'
      + '<span>지출 ' + fin.expenses.length + '건 · 일반 ' + fin.genCount + ' · AS ' + fin.asCount + '</span>'
      + '<button type="button" class="exps-change" data-act="exp-pick-open">현장 변경</button></div>';
    html += '<div class="expadds top exps-adds">'
      + '<button type="button" class="btn primary sm" data-act="exp-add" data-proof="tax">+ ' + esc(PROOF_LABEL.tax) + '</button>'
      + '<button type="button" class="btn sm" data-act="exp-add" data-proof="withholding">+ ' + esc(PROOF_LABEL.withholding) + '</button>'
      + '<button type="button" class="btn sm" data-act="exp-add" data-proof="simple">+ ' + esc(PROOF_LABEL.simple) + '</button>'
      + '<button type="button" class="btn sm" data-act="exp-add" data-proof="card">+ ' + esc(PROOF_LABEL.card) + '</button>'
      + '</div>';
    if (state.finEdit){
      var editing = null;
      if (state.finEdit !== 'new'){
        for (var q = 0; q < fin.expenses.length; q++){
          if (fin.expenses[q].id === state.finEdit){ editing = fin.expenses[q]; break; }
        }
      }
      html += expenseFormHTML(site, editing);
    }
    html += '<div class="exps-list">';
    if (!fin.genExpenses.length){
      html += '<p class="fin-empty">아직 기록한 일반 지출이 없어요. 위 버튼으로 첫 장을 남겨 보세요.</p>';
    } else {
      for (var r = 0; r < fin.genExpenses.length; r++) html += expenseRowHTML(fin.genExpenses[r]);
    }
    html += '<div class="fin-tbl"><span class="fin-total">일반 합계 <b>' + moneyText(fin.genSpend) + '원</b> (세전) · 실지출 <b>' + moneyText(fin.genNetPaid) + '원</b></span></div>';
    html += '</div>';
    /* AS 항목 지출은 AS 상세의 보수 비용에서 생긴다. 여기서는 그대로 보여 주고 AS 상세로 보낸다. */
    html += asExpenseCardHTML(site, fin);
    html += '<p class="fin-note exps-note">여기서 적은 지출은 <b>손익정산</b>의 지출 합계 · AS 항목 지출 · 순이익 · 마진율 · CSV/정산서에 그대로 반영됩니다.</p>';
    return html;
  }
  function renderExpenseSheet(){
    if (!state.expSheetOpen) return;
    var ov = document.getElementById('expSheetOverlay');
    var body = document.getElementById('expSheetBody');
    if (!ov || !body || ov.hidden) return;
    /* 지출 금액·메모를 입력하는 중이면 화면을 갈아 끼우지 않는다(초점·입력값 보존). */
    var act = document.activeElement;
    if (act && act.closest && act.closest('#expSheetOverlay') && typeof isTypingElement === 'function' && isTypingElement(act)) return;
    var top = body.scrollTop;
    body.innerHTML = expenseSheetBodyHTML();
    body.scrollTop = top;
  }
  /* 방금 연 입력 폼이 화면 가운데에 오도록 본문만 스크롤한다(창 자체는 움직이지 않는다). */
  function scrollExpenseFormIntoView(){
    if (!state.expSheetOpen) return;
    var body = document.getElementById('expSheetBody');
    var fm = body ? body.querySelector('.expform') : null;
    if (fm && fm.scrollIntoView) fm.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }
  function openExpenseSheet(){
    if (PARTNER_MODE || CLIENT_MODE || !state.canEdit) return;
    var ov = document.getElementById('expSheetOverlay');
    var body = document.getElementById('expSheetBody');
    if (!ov || !body) return;
    state.expSheetOpen = true;
    state.finEdit = null;
    state.finProof = null;
    state.confirmDelExpense = null;
    state.expFocus = false;
    clearExpFiles();
    state.expReceipts = [];
    body.scrollTop = 0;
    body.innerHTML = expenseSheetBodyHTML();
    ov.hidden = false;
    document.body.classList.add('modal-open');
    renderTabBar();
  }
  function closeExpenseSheet(){
    var ov = document.getElementById('expSheetOverlay');
    if (!ov) return;
    state.expSheetOpen = false;
    state.finEdit = null;
    state.finProof = null;
    state.confirmDelExpense = null;
    state.expFocus = false;
    clearExpFiles();
    state.expReceipts = [];
    ov.hidden = true;
    if (isModalClosed()) document.body.classList.remove('modal-open');
    renderTabBar();
  }
  /* 팝업 안에서 현장을 바꾼다 — 그 현장이 앱 전체의 현재 현장도 된다(닫으면 홈이 그 현장으로). */
  function expenseSheetPickSite(id){
    if (!id || !state.sites.some(function(s){ return s.id === id; })) return;
    if (id === state.currentId) return;
    state.currentId = id;
    state.finEdit = null;
    state.finProof = null;
    state.confirmDelExpense = null;
    clearExpFiles();
    state.expReceipts = [];
    try { sessionStorage.setItem(SS_SITE, id); } catch(e){}
    render();
  }

  /* ===== 사업 전체 손익 (v37.5) — 손익정산 탭 맨 아래 요약 =====
     state.sites 의 finance/payments 는 관리자 응답에만 실린다(고객·시공자 응답에는 없음).
     그래도 화면 코드에서 한 번 더 관리자만으로 막는다. */
  function businessSummaryHTML(){
    if (!state.canEdit || PARTNER_MODE || CLIENT_MODE) return '';
    var t = financeTotals();
    var expectedProfit = t.expectedRevenue - t.spend;
    var expectedMargin = t.expectedRevenue > 0 ? expectedProfit / t.expectedRevenue * 100 : 0;
    var html = '<section class="fincard bizcard" id="sec-biz">'
      + '<div class="fin-head"><b>사업 전체 손익</b><span class="tag">관리자 전용</span>'
      +   '<span class="ac-status">' + state.sites.length + '개 현장 · 지출 ' + t.count + '건</span></div>'
      + '<div class="bizgrid">'
      +   fstatHTML('rev', '전체 총 매출', moneyText(t.revenue) + '<i>원</i>')
      +   fstatHTML('', '전체 총 실지출 (세전)', moneyText(t.spend) + '<i>원</i>')
      +   fstatHTML(expectedProfit >= 0 ? 'profit' : 'loss', '전체 예상 순이익', moneyText(expectedProfit) + '<i>원</i>')
      +   fstatHTML(expectedMargin >= 0 ? 'profit' : 'loss', '전체 마진율', pctText(expectedMargin))
      + '</div>'
      + '<p class="fin-note">매출 <b>' + moneyText(t.revenue) + '원</b> = 계약(또는 입금 합계) <b>' + moneyText(t.baseRevenue) + '원</b>'
      +   ' + 서명 완료 추가공사 <b>' + moneyText(t.changeTotal) + '원</b>(' + t.changeCount + '건)'
      +   (t.changePendingCount ? ' · 서명 대기 <b>' + t.changePendingCount + '건 ' + moneyText(t.changePendingTotal) + '원</b>은 예상에만 반영' : '')
      +   '<br>지출은 세전 <b>' + moneyText(t.spend) + '원</b> 기준 — 부가세 매입 <b>' + moneyText(t.vat) + '원</b> · '
      +   '원천세 <b>' + moneyText(t.withholdingTax) + '원</b> · 부가세 포함 실지출 <b>' + moneyText(t.netPaid) + '원</b>'
      +   '<br>확정 순이익 <b>' + moneyText(t.profit) + '원</b> (마진 ' + pctText(t.margin) + ')</p>';

    if (!state.sites.length){
      html += '<p class="fin-empty">아직 등록된 현장이 없어요.</p>';
    } else {
      html += '<div class="bizlist">';
      for (var i = 0; i < state.sites.length; i++){
        var s = state.sites[i];
        var f = financeOf(s);
        html += '<button type="button" class="bizrow2" data-act="open-site" data-id="' + esc(s.id) + '">'
          + '<span class="bz-n">' + esc(s.name) + '</span>'
          + '<span class="bz-m">매출 ' + moneyText(f.revenue) + ' · 지출 ' + moneyText(f.spend) + '</span>'
          + '<span class="bz-v ' + (f.profit >= 0 ? 'profit' : 'loss') + '">' + (f.profit >= 0 ? '+' : '-') + moneyText(Math.abs(f.profit)) + '원</span>'
          + '<span class="bz-p">' + pctText(f.margin) + '</span>'
          + '</button>';
      }
      html += '</div>';
    }
    return html + '</section>';
  }

  /* 현장 입금 예정(미수금) — 아직 입금 체크가 안 된 금액.
     v38.27 — 서명까지 끝난 추가공사 금액 중 `입금 확인`이 안 된 몫도 미수금에 함께 잡는다.
     추가공사는 매출(revenueBox)에서 이미 `합의 추가공사`로 따로 잡히고, 입금일정 줄을 만들지 않으므로
     같은 돈이 두 번 계산되는 일이 없다. */
  function changeUnpaidOf(site){
    var list = (site && Array.isArray(site.changes)) ? site.changes : [];
    var due = 0, count = 0, items = [];
    for (var i = 0; i < list.length; i++){
      var c = list[i] || {};
      if (c.approved !== true || c.paid === true) continue;
      var amt = Number(c.amount) || 0;
      if (amt <= 0) continue;
      due += amt; count++;
      items.push({ id: c.id, title: c.title || '추가공사', amount: amt });
    }
    return { due: due, count: count, items: items };
  }
  function unpaidOf(site){
    var rows = payRows(sitePayments(site));
    var due = 0, paid = 0;
    for (var i = 0; i < rows.length; i++){
      var a = Number(rows[i].item && rows[i].item.amount) || 0;
      if (rows[i].item && rows[i].item.paid) paid += a; else due += a;
    }
    var chg = changeUnpaidOf(site);
    return { due: due + chg.due, paid: paid, total: due + paid + chg.due, chgDue: chg.due, chgCount: chg.count };
  }
  function unpaidTotals(){
    var t = { due: 0, paid: 0, total: 0, sites: 0, dueSites: 0, chgDue: 0, chgCount: 0 };
    for (var i = 0; i < state.sites.length; i++){
      var u = unpaidOf(state.sites[i]);
      t.due += u.due; t.paid += u.paid; t.total += u.total;
      t.chgDue += u.chgDue || 0; t.chgCount += u.chgCount || 0;
      t.sites++;
      if (u.due > 0) t.dueSites++;
    }
    return t;
  }

  /* ================= 이메일 보내기 (v38.3) =================
     서버·유료 API 없이, 고른 내용을 제목·본문으로 만들어 `mailto:`(지메일·네이버메일 등 기기 메일 앱)로
     열거나 클립보드로 복사한다. 세무사·회계에 그대로 넘길 수 있는 3가지 문서를 만든다. */
  var MAIL_KINDS = [
    { key: 'schedule', label: '공정표 요약' },
    { key: 'money', label: '추가견적 · 입금' },
    { key: 'finance', label: '지출 · 손익 정산서' }
  ];
  function mailKind(){
    return (state.mailKind === 'money' || state.mailKind === 'finance') ? state.mailKind : 'schedule';
  }
  function mailKindLabel(kind){
    for (var i = 0; i < MAIL_KINDS.length; i++) if (MAIL_KINDS[i].key === kind) return MAIL_KINDS[i].label;
    return MAIL_KINDS[0].label;
  }
  function mailSubjectText(site, kind){
    var base = site ? site.name : BRAND.name;
    if (kind === 'money') return '[' + BRAND.name + '] ' + base + ' 추가견적 · 입금 내역';
    if (kind === 'finance') return '[' + BRAND.name + '] ' + base + ' 지출 · 손익 정산서';
    return '[' + BRAND.name + '] ' + base + ' 공정표 요약';
  }
