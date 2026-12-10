/* 오하우 현장공정표 — 이벤트 · 전체일정 · 정산 화면 · 자재 화면 · 관리자 · 시작
   (public/index.html 한 파일에서 분리 · 원래 실행 순서 그대로)
   index.html > app-core > app-render > app-photos > app-settle > app-actions > app-events 순서로 실행된다. */
'use strict';

  /* 05_AS접수/AS접수요약.txt */
  function asSummaryText(site){
    var L = [];
    L.push(BRAND.app + ' — AS·하자 접수');
    L.push('현장: ' + (site.name || ''));
    if (site.address) L.push('주소: ' + site.address);
    L.push('내보낸 시각: ' + fmtStamp(nowIso()));
    L.push('');
    var list = asOf(site);
    if (!list.length) L.push('접수된 AS·하자가 없습니다.');
    for (var i = 0; i < list.length; i++){
      var a = list[i];
      L.push((i + 1) + '. [' + (AS_STATUS_LABEL[a.status] || a.status) + '] ' + (a.location || '위치 미기재'));
      L.push('   접수: ' + fmtStamp(a.createdAt) + (a.doneAt ? ' · 완료: ' + fmtStamp(a.doneAt) : ''));
      if (a.symptom) L.push('   증상: ' + String(a.symptom).replace(/\r?\n/g, ' / '));
      L.push('   사진: 접수 ' + (a.photos || []).length + '장 · 완료 ' + (a.donePhotos || []).length + '장 (05_AS접수 폴더)');
    }
    return L.join('\r\n') + '\r\n';
  }

  /* 06_추가공사/추가공사_내역.txt */
  function changeSummaryText(site){
    var L = [];
    L.push(BRAND.app + ' — 추가공사·변경 내역 (고객 확인 서명)');
    L.push('현장: ' + (site.name || ''));
    if (site.address) L.push('주소: ' + site.address);
    L.push('내보낸 시각: ' + fmtStamp(nowIso()));
    L.push('');
    var list = changesOf(site);
    if (!list.length) L.push('등록된 추가공사·변경이 없습니다.');
    for (var i = 0; i < list.length; i++){
      var c = list[i];
      L.push((i + 1) + '. ' + c.title + '  ' + moneyText(c.amount) + '원'
        + (c.vatIncluded !== false ? ' (부가세 포함)' : ' (부가세 별도)') + '  등록 ' + (c.date || ''));
      if (c.detail) L.push('   내용: ' + String(c.detail).replace(/\r?\n/g, ' / '));
      if (c.approved) L.push('   합의 완료: ' + (c.approvedBy || '고객') + ' · ' + fmtStamp(c.approvedAt) + ' (서명 이미지 06_추가공사 폴더)');
      else L.push('   고객 확인 대기');
    }
    L.push('');
    L.push('추가공사 합계(합의 완료): ' + moneyText(changeTotalOf(site)) + '원 / ' + changeApprovedCount(site) + '건');
    return L.join('\r\n') + '\r\n';
  }

  function zipSetNote(text, cls){
    var el = document.getElementById('zipNote');
    if (!el) return;
    el.className = 'zipnote' + (cls ? ' ' + cls : '');
    el.textContent = text;
  }
  function zipSetBar(pct){
    var el = document.getElementById('zipBar');
    if (el) el.style.width = clamp(Math.round(pct), 0, 100) + '%';
  }

  function zipOpen(){
    var ov = document.getElementById('zipOverlay');
    if (!ov) return;
    var desc = document.getElementById('zipDesc');
    var close = document.getElementById('zipClose');
    if (desc) desc.textContent = '사진·계약서·작업지시서·AS 접수·추가공사 서명을 모아 ZIP 파일 하나로 묶는 중이에요. 잠시만 기다려 주세요.';
    if (close) close.disabled = true;
    zipSetBar(0);
    zipSetNote('');
    ov.hidden = false;
    document.body.classList.add('modal-open');
  }

  function zipClose(){
    if (state.zipBusy) return;
    var ov = document.getElementById('zipOverlay');
    if (ov) ov.hidden = true;
    if (isModalClosed()) document.body.classList.remove('modal-open');
  }

  async function fetchZipPart(item){
    var opt = { cache: 'no-store' };
    if (item.kind === 'contract') opt.headers = { 'Authorization': 'Bearer ' + state.token };
    var res = await fetch(item.url, opt);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    var type = res.headers.get('content-type') || '';
    if (/json|text\/html/i.test(type)) throw new Error('파일 대신 오류 응답을 받았어요');
    var bytes = new Uint8Array(await res.arrayBuffer());
    if (!bytes.length) throw new Error('빈 파일이에요');
    return { bytes: bytes, type: type };
  }

  async function backupSiteZip(){
    var site = currentSite();
    if (!site || !state.canEdit || state.zipBusy) return;
    var tasks = loadTasks(site.id);
    state.zipBusy = true;
    state.zipResult = null;
    zipSetTitle('현장 백업(ZIP)');
    zipOpen();

    var entries = [];
    var missing = [];
    var files = [];
    try {
      var plan = [];
      (site.contracts || []).forEach(function(c, i){
        plan.push({
          folder: '02_계약서/',
          name: zipSafeName(c.name || ('계약서_' + (i + 1)), '계약서') + zipExtOf(c.type, c.name),
          url: '/api/photo?kind=contract&id=' + encodeURIComponent(c.id),
          kind: 'contract'
        });
      });
      tasks.forEach(function(t){
        var fname = zipSafeName(t.name, '공정');
        (t.workOrders || []).forEach(function(w, i){
          plan.push({
            folder: '03_작업지시서/' + fname + '/',
            name: zipSafeName(w.name || ('작업지시서_' + (i + 1)), '작업지시서') + zipExtOf(w.type, w.name),
            url: '/api/photo?kind=workorder&id=' + encodeURIComponent(w.id),
            kind: 'workorder'
          });
        });
        (t.photos || []).forEach(function(pid, i){
          plan.push({
            folder: '04_마감사진/' + fname + '/',
            name: fname + '_' + pad2(i + 1) + '.jpg',
            url: '/api/photo?id=' + encodeURIComponent(pid),
            kind: 'photo'
          });
        });
      });
      /* AS·하자 접수 사진 + 추가공사 서명 이미지 */
      asOf(site).forEach(function(a, ai){
        var label = 'AS' + (ai + 1);
        (a.photos || []).forEach(function(pid, i){
          plan.push({ folder: '05_AS접수/', name: label + '_접수_' + pad2(i + 1) + '.jpg', url: '/api/photo?id=' + encodeURIComponent(pid), kind: 'photo' });
        });
        (a.donePhotos || []).forEach(function(pid, i){
          plan.push({ folder: '05_AS접수/', name: label + '_완료_' + pad2(i + 1) + '.jpg', url: '/api/photo?id=' + encodeURIComponent(pid), kind: 'photo' });
        });
      });
      changesOf(site).forEach(function(c){
        if (c.approved && c.sig){
          plan.push({
            folder: '06_추가공사/',
            name: '서명_' + zipSafeName(c.title, '추가공사') + '.png',
            url: '/api/photo?kind=signature&id=' + encodeURIComponent(c.sig),
            kind: 'signature'
          });
        }
      });

      var total = plan.length;
      zipSetNote(total ? ('파일 ' + total + '개를 받는 중…') : '담을 파일이 없어 요약·손익 자료만 묶어요');

      /* 네 개씩 동시에 받는다 — 모바일에서도 오래 걸리지 않게. */
      for (var i = 0; i < plan.length; i += 4){
        var chunk = plan.slice(i, i + 4);
        var got = await Promise.all(chunk.map(function(item){
          return fetchZipPart(item)
            .then(function(r){ return { item: item, ok: true, r: r }; })
            .catch(function(err){ return { item: item, ok: false, err: err }; });
        }));
        for (var j = 0; j < got.length; j++){
          var g = got[j];
          if (g.ok) files.push({ folder: g.item.folder, name: g.item.name, kind: g.item.kind, bytes: g.r.bytes, type: g.r.type });
          else missing.push({ path: g.item.folder + g.item.name, reason: (g.err && g.err.message) || '받지 못함' });
        }
        zipSetBar(total ? (i + chunk.length) / total * 82 : 82);
        zipSetNote('파일 ' + Math.min(i + chunk.length, total) + ' / ' + total + ' 받는 중…');
      }

      /* 폴더 항목 → 파일 항목 순서로 ZIP 에 넣는다(탐색기에서 폴더가 먼저 보이게). */
      var dirs = {};
      var usedByFolder = {};
      var outFiles = [];
      files.forEach(function(f){
        var name = f.name;
        if (f.kind === 'photo'){
          if (/png/i.test(f.type)) name = name.replace(/\.jpg$/i, '.png');
          else if (/webp/i.test(f.type)) name = name.replace(/\.jpg$/i, '.webp');
        }
        if (!usedByFolder[f.folder]) usedByFolder[f.folder] = {};
        var used = usedByFolder[f.folder];
        if (used[name]){
          var dot = name.lastIndexOf('.');
          var stem = dot > 0 ? name.slice(0, dot) : name;
          var ext = dot > 0 ? name.slice(dot) : '';
          var n = 2;
          while (used[stem + '(' + n + ')' + ext]) n++;
          name = stem + '(' + n + ')' + ext;
        }
        used[name] = true;
        outFiles.push({ path: f.folder + name, bytes: f.bytes });
        var segs = f.folder.split('/');
        var acc = '';
        for (var s = 0; s < segs.length; s++){
          if (!segs[s]) continue;
          acc += segs[s] + '/';
          dirs[acc] = true;
        }
      });
      var headEntries = [
        { name: '00_현장요약_공정일정.txt', data: zipBytes(siteSummaryText(site, tasks)) },
        { name: '01_손익정산.csv', data: zipBytes(financeCsvText(site)) },
        { name: '05_AS접수/AS접수요약.txt', data: zipBytes(asSummaryText(site)) },
        { name: '06_추가공사/추가공사_내역.txt', data: zipBytes(changeSummaryText(site)) }
      ];
      var dirEntries = Object.keys(dirs).sort().map(function(d){
        return { name: d, data: new Uint8Array(0), dir: true };
      });
      var fileEntries = outFiles.map(function(f){ return { name: f.path, data: f.bytes }; });
      entries = headEntries.concat(dirEntries, fileEntries);

      if (missing.length){
        var mt = ['아래 파일은 받지 못해 ZIP 에 들어가지 않았습니다.',
          '(원본은 앱에서 계속 볼 수 있어요. 잠시 뒤 다시 백업해 보세요.)', ''];
        missing.forEach(function(m){ mt.push('- ' + m.path + '  —  ' + m.reason); });
        entries.push({ name: '누락파일안내.txt', data: zipBytes(mt.join('\r\n') + '\r\n') });
      }

      zipSetBar(92);
      zipSetNote('ZIP 파일로 묶는 중…');
      var blob = buildZip(entries);
      var filename = zipSafeName(site.name, '현장') + '_백업_' + todayStr() + '.zip';
      triggerDownload(blob, filename);
      zipSetBar(100);
      state.zipResult = { ok: true, filename: filename, size: blob.size, files: outFiles.length, missing: missing.length };
      zipSetNote(filename + ' (' + fmtBytes(blob.size) + ') · 파일 ' + outFiles.length + '개'
        + (missing.length ? ' · 누락 ' + missing.length + '건(누락파일안내.txt)' : ''), missing.length ? 'warn' : 'done');
      var desc2 = document.getElementById('zipDesc');
      if (desc2) desc2.textContent = missing.length
        ? '백업은 끝났어요. 받지 못한 파일은 누락파일안내.txt 에 적어 두었습니다.'
        : '백업이 끝났어요. 내려받은 ZIP 파일을 확인해 보세요.';
      toast(missing.length ? ('백업 완료 · 누락 ' + missing.length + '건') : '백업 파일을 내려받았어요');
      if (state.zipFromDelete){
        toast('백업 완료 · 이제 삭제해도 돼요', { label: '완전 삭제', fn: function(){ openDelSite(); } }, 8000);
      }
    } catch(err){
      state.zipResult = { ok: false, message: (err && err.message) || '백업하지 못했어요' };
      zipSetBar(100);
      zipSetNote('백업하지 못했어요: ' + ((err && err.message) || '알 수 없는 오류'), 'warn');
      var desc3 = document.getElementById('zipDesc');
      if (desc3) desc3.textContent = '잠시 뒤 다시 시도해 주세요.';
      toast('백업하지 못했어요');
    } finally {
      state.zipBusy = false;
      var close = document.getElementById('zipClose');
      if (close) close.disabled = false;
    }
  }

  /* ================= 전체 백업(ZIP) · 복구 =================
     데이터 JSON + 저장소에 든 사진·계약서·작업지시서·서명을 한 ZIP 으로 묶는다.
     복구는 그 ZIP 을 그 자리에서 풀어 파일을 하나씩 되돌려 쓴 뒤 데이터를 한 번에 교체한다.
     기존 현장별 현장 백업(ZIP) 은 그대로 둔다. */
  async function backupApiGet(){
    var res = await fetch('/api/backup', {
      method: 'GET',
      headers: { 'Accept': 'application/json', 'Authorization': 'Bearer ' + state.token },
      cache: 'no-store'
    });
    var body = null;
    try { body = await res.json(); } catch(e){ body = null; }
    if (!res.ok || !body || body.ok !== true) {
      throw new Error((body && body.error) || '백업 데이터를 불러오지 못했어요');
    }
    return body;
  }

  async function backupApiPost(payload){
    var res = await fetch('/api/backup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + state.token },
      body: JSON.stringify(payload)
    });
    var body = null;
    try { body = await res.json(); } catch(e){ body = null; }
    if (!res.ok || !body || body.ok !== true) {
      var msg = (body && body.error) || '백업 서버 요청을 처리하지 못했어요';
      var err = new Error(msg);
      err.code = res.status === 409 ? 'conflict' : (res.status === 401 ? 'unauthorized' : 'failed');
      throw err;
    }
    return body;
  }

  function backupFileExt(type){
    if (/pdf/i.test(type || '')) return '.pdf';
    if (/png/i.test(type || '')) return '.png';
    if (/webp/i.test(type || '')) return '.webp';
    return '.jpg';
  }

  function bytesToBase64(bytes){
    var out = '';
    var STEP = 0x8000;
    for (var i = 0; i < bytes.length; i += STEP){
      out += String.fromCharCode.apply(null, bytes.subarray(i, i + STEP));
    }
    return btoa(out);
  }

  function zipSetTitle(text){
    var el = document.getElementById('zipTitle');
    if (el) el.textContent = text;
  }

  async function backupAllZip(){
    if (!state.canEdit || state.zipBusy) return;
    state.zipBusy = true;
    state.zipResult = null;
    zipSetTitle('전체 백업(ZIP)');
    zipOpen();
    zipSetBar(2);
    try {
      zipSetNote('현장 데이터와 파일 목록을 불러오는 중…');
      var data = await backupApiGet();
      var files = Array.isArray(data.files) ? data.files : [];
      var got = [];
      var missing = [];
      var total = files.length;
      zipSetBar(8);
      for (var i = 0; i < total; i += 4){
        var chunk = files.slice(i, i + 4);
        var res = await Promise.all(chunk.map(function(item){
          var url = '/api/photo?kind=' + encodeURIComponent(item.kind) + '&id=' + encodeURIComponent(item.id);
          return fetchZipPart({ url: url, kind: item.kind })
            .then(function(r){ return { item: item, ok: true, r: r }; })
            .catch(function(err){ return { item: item, ok: false, err: err }; });
        }));
        for (var j = 0; j < res.length; j++){
          var g = res[j];
          if (g.ok) got.push({ item: g.item, bytes: g.r.bytes, type: g.r.type || g.item.type || '' });
          else missing.push({ path: g.item.kind + '/' + g.item.id, reason: (g.err && g.err.message) || '받지 못함' });
        }
        zipSetBar(total ? 8 + (i + chunk.length) / total * 82 : 90);
        zipSetNote('파일 ' + Math.min(i + chunk.length, total) + ' / ' + total + ' 받는 중…');
      }

      var entries = [
        { name: 'state.json', data: zipBytes(JSON.stringify(data.state, null, 2)) },
        { name: '00_백업요약.txt', data: zipBytes(
            BRAND.app + ' — 전체 백업\r\n'
            + '백업 시각: ' + fmtFull(todayStr()) + ' ' + fmtClock(nowIso()) + '\r\n'
            + '데이터 리비전: ' + (data.rev || 0) + '\r\n'
            + '현장: ' + ((data.state && data.state.sites) ? data.state.sites.length : 0) + '개\r\n'
            + '파일: ' + got.length + '개' + (missing.length ? ' (누락 ' + missing.length + '개 — 누락파일안내.txt)' : '') + '\r\n\r\n'
            + 'state.json 과 files/ 폴더를 그대로 두고, 관리자 화면의 [백업으로 복구]에서 이 ZIP 을 고르면 됩니다.\r\n') }
      ];
      var dirs = {};
      got.forEach(function(f){
        var segs = ['files', f.item.kind, '' ];
        var name = 'files/' + f.item.kind + '/' + f.item.id + backupFileExt(f.type);
        var acc = '';
        var parts = name.split('/');
        for (var s = 0; s < parts.length - 1; s++){ acc += parts[s] + '/'; dirs[acc] = true; }
        entries.push({ name: name, data: f.bytes });
      });
      Object.keys(dirs).sort().forEach(function(d){
        entries.push({ name: d, data: new Uint8Array(0), dir: true });
      });
      if (missing.length){
        var mt = ['아래 파일은 받지 못해 ZIP 에 들어가지 않았습니다.', '']; 
        missing.forEach(function(m){ mt.push('- ' + m.path + '  —  ' + m.reason); });
        entries.push({ name: '누락파일안내.txt', data: zipBytes(mt.join('\r\n') + '\r\n') });
      }

      zipSetBar(94);
      zipSetNote('ZIP 파일로 묶는 중…');
      var blob = buildZip(entries);
      var filename = BRAND.name + '_전체백업_' + todayStr() + '.zip';
      triggerDownload(blob, filename);
      zipSetBar(100);
      zipSetNote(filename + ' (' + fmtBytes(blob.size) + ') · 현장 '
        + ((data.state && data.state.sites) ? data.state.sites.length : 0) + '개 · 파일 ' + got.length + '개'
        + (missing.length ? ' · 누락 ' + missing.length + '건' : ''), missing.length ? 'warn' : 'done');
      toast(missing.length ? ('전체 백업 완료 · 누락 ' + missing.length + '건') : '전체 백업 파일을 내려받았어요');
    } catch(err){
      zipSetBar(100);
      zipSetNote('전체 백업하지 못했어요: ' + ((err && err.message) || '알 수 없는 오류'), 'warn');
      toast('전체 백업하지 못했어요');
    } finally {
      state.zipBusy = false;
      var close = document.getElementById('zipClose');
      if (close) close.disabled = false;
    }
  }

  /* 무압축(store) ZIP 읽기 — 이 앱이 만든 백업만 풀 수 있으면 된다. */
  function unzipStore(buffer){
    var bytes = new Uint8Array(buffer);
    var dv = new DataView(buffer);
    var eocd = -1;
    var floor = Math.max(0, bytes.length - 65558);
    for (var i = bytes.length - 22; i >= floor; i--){
      if (dv.getUint32(i, true) === 0x06054b50){ eocd = i; break; }
    }
    if (eocd < 0) throw new Error('ZIP 파일을 읽지 못했어요');
    var count = dv.getUint16(eocd + 10, true);
    var p = dv.getUint32(eocd + 16, true);
    var out = [];
    var dec = new TextDecoder('utf-8');
    for (var n = 0; n < count; n++){
      if (dv.getUint32(p, true) !== 0x02014b50) throw new Error('ZIP 목록이 손상되었습니다');
      var method = dv.getUint16(p + 10, true);
      var csize = dv.getUint32(p + 20, true);
      var nameLen = dv.getUint16(p + 28, true);
      var extraLen = dv.getUint16(p + 30, true);
      var cmtLen = dv.getUint16(p + 32, true);
      var locOff = dv.getUint32(p + 42, true);
      var name = dec.decode(bytes.subarray(p + 46, p + 46 + nameLen));
      p += 46 + nameLen + extraLen + cmtLen;
      if (name.slice(-1) === '/') continue;
      if (method !== 0) throw new Error('압축된 ZIP 은 복구할 수 없어요. 이 앱에서 받은 ZIP 을 골라 주세요.');
      if (dv.getUint32(locOff, true) !== 0x04034b50) throw new Error('ZIP 항목이 손상되었습니다');
      var lnameLen = dv.getUint16(locOff + 26, true);
      var lextraLen = dv.getUint16(locOff + 28, true);
      var start = locOff + 30 + lnameLen + lextraLen;
      out.push({ name: name, bytes: bytes.subarray(start, start + csize) });
    }
    return out;
  }

  async function restoreFromBackupFile(file){
    if (!file || !state.canEdit || state.zipBusy) return;
    hhConfirm('백업 파일로 전체 데이터를 되돌립니다.\n지금 서버에 저장된 현장·공정·손익·사진이 백업 시점으로 바뀝니다.\n복구할까요?', function(){ return restoreFromBackupFileNow(file); });
  }
  async function restoreFromBackupFileNow(file){
    if (!file || !state.canEdit || state.zipBusy) return;
    state.zipBusy = true;
    state.zipResult = null;
    zipSetTitle('백업으로 복구');
    zipOpen();
    zipSetBar(2);
    try {
      zipSetNote('ZIP 파일을 읽는 중…');
      var entries = unzipStore(await file.arrayBuffer());
      var stateEntry = null;
      var fileEntries = [];
      for (var i = 0; i < entries.length; i++){
        var e = entries[i];
        if (e.name === 'state.json') stateEntry = e;
        else if (e.name.indexOf('files/') === 0) fileEntries.push(e);
      }
      if (!stateEntry) throw new Error('이 ZIP 에는 state.json 이 없어요. 전체 백업(ZIP)으로 받은 파일인지 확인해 주세요.');
      var backupState = JSON.parse(new TextDecoder('utf-8').decode(stateEntry.bytes));
      if (!backupState || !Array.isArray(backupState.sites)) throw new Error('백업 데이터가 손상되었습니다.');

      var uploaded = 0;
      var skipped = [];
      zipSetBar(5);
      for (var f = 0; f < fileEntries.length; f++){
        var fe = fileEntries[f];
        var segs = fe.name.split('/');
        var kind = segs[1] || '';
        var base = (segs[2] || '').replace(/\.[a-z0-9]+$/i, '');
        if (!kind || !base){ skipped.push(fe.name); continue; }
        if (fe.bytes.length > 3.2 * 1024 * 1024){
          skipped.push(fe.name + ' (한 파일 3.2MB 초과)');
          continue;
        }
        await backupApiPost({
          action: 'restore-file',
          kind: kind,
          id: base,
          type: (/pdf$/i.test(fe.name) ? 'application/pdf' : (/png$/i.test(fe.name) ? 'image/png' : (/webp$/i.test(fe.name) ? 'image/webp' : 'image/jpeg'))),
          data: 'data:' + (/pdf$/i.test(fe.name) ? 'application/pdf' : (/png$/i.test(fe.name) ? 'image/png' : (/webp$/i.test(fe.name) ? 'image/webp' : 'image/jpeg'))) + ';base64,' + bytesToBase64(fe.bytes)
        });
        uploaded++;
        zipSetBar(fileEntries.length ? 5 + uploaded / fileEntries.length * 80 : 85);
        zipSetNote('파일 ' + uploaded + ' / ' + fileEntries.length + ' 되돌리는 중…');
      }

      zipSetNote('현장 데이터를 교체하는 중…');
      var res = await backupApiPost({ action: 'restore-state', state: backupState });
      zipSetBar(96);
      var verify = await backupApiPost({ action: 'verify' });
      zipSetBar(100);
      zipSetNote('복구 완료 · 현장 ' + res.sites + '개 · 파일 ' + uploaded + '개'
        + (skipped.length ? ' · 건너뜀 ' + skipped.length + '개' : '')
        + (res.verified ? ' · 데이터 검증 통과' : ' · 검증 실패')
        + ((verify.missing && verify.missing.length) ? ' · 저장소 누락 ' + verify.missing.length + '건' : ''),
        res.verified && !(verify.missing && verify.missing.length) ? 'done' : 'warn');
      await resync();
      toast('백업으로 복구했어요 · 현장 ' + res.sites + '개');
    } catch(err){
      zipSetBar(100);
      zipSetNote('복구하지 못했어요: ' + ((err && err.message) || '알 수 없는 오류'), 'warn');
      toast('복구하지 못했어요');
    } finally {
      state.zipBusy = false;
      var close = document.getElementById('zipClose');
      if (close) close.disabled = false;
    }
  }

  /* 삭제 확인 — 백업을 먼저 받게 안내한다. */
  function openDelSite(){
    var site = currentSite();
    if (!site || !state.canEdit) return;
    var n = fileCountOf(site);
    var desc = document.getElementById('delDesc');
    var box = document.getElementById('delFiles');
    if (desc) desc.textContent = '「' + site.name + '」 현장을 삭제합니다. 되돌릴 수 없어요.';
    if (box){
      box.innerHTML = n.total
        ? '함께 지워지는 파일 <b class="n">' + n.total + '건</b>'
          + ' <span style="color:var(--faint)">(사진 <span class="n">' + n.photos + '</span> · 계약서 <span class="n">' + n.contracts + '</span> · 지시서 <span class="n">' + n.workOrders + '</span> · AS <span class="n">' + n.as + '</span> · 서명 <span class="n">' + n.signatures + '</span>)</span>'
          + '<br>저장소에서도 함께 지워져 용량이 비워져요.'
        : '이 현장에는 붙은 파일이 없어요. 일정과 손익 기록만 지워져요.';
    }
    var ov = document.getElementById('delOverlay');
    if (ov){ ov.hidden = false; document.body.classList.add('modal-open'); }
  }

  function closeDelSite(){
    var ov = document.getElementById('delOverlay');
    if (ov) ov.hidden = true;
    if (isModalClosed()) document.body.classList.remove('modal-open');
  }

  /* v39.69 — 홈 헤더 새로고침.
     아이콘을 잠간 돌리고(회전 피드백) 서버를 다시 읽으며, 서비스 워커가 새 판을 받아 왔는지도 확인한다. */
  var homeRefreshBusy = false;
  async function refreshHome(el){
    if (homeRefreshBusy) return;
    homeRefreshBusy = true;
    if (el && el.classList) el.classList.add('spinning');
    var swUpdate = null;
    try {
      if (navigator.serviceWorker && navigator.serviceWorker.getRegistration){
        swUpdate = navigator.serviceWorker.getRegistration().then(function(reg){
          return (reg && reg.update) ? reg.update() : null;
        }).catch(function(){ return null; });
      }
    } catch(e){}
    /* 회전이 눈에 보이게 잠간 기다린 뒤 서버를 다시 읽는다(화면이 다시 그려져도 동작은 끝까지 간다). */
    await new Promise(function(r){ setTimeout(r, 420); });
    var ok = false;
    try { ok = await refreshNow(false); } catch(e){}
    if (typeof toast === 'function'){
      toast(ok ? '최신 상태로 새로고침했어요' : '작성 중인 내용이 지워지지 않게 잠시 미뤘어요');
    }
    try { if (swUpdate) await swUpdate; } catch(e){}
    homeRefreshBusy = false;
  }

  /* 헤더 바로가기 — 해당 섹션으로 부드럽게 이동하고 잠깐 강조한다. */
  var secFlashTimer = null;
  /* v39.69 — 그 공정 카드로 이동해 잠깐 테두리를 강조한다(수정은 카드를 한 번 누르면 된다). */
  var taskFlashTimer = null;
  /* v39.87 — 화면을 막 그린 직후(창이 닫히며 한 번 더 그려질 때)에는 카드가 아직 없거나
     곧 갈아 끼워져 강조가 사라진다. 잠깐 동안 몇 번 더 시도해 실제로 그 카드에 닿게 한다. */
  function focusTaskCardSoon(taskId, tries){
    if (!taskId) return;
    tries = tries || 0;
    if (!document.querySelector('.task-flash')) focusTaskCard(taskId);
    if (tries < 6) setTimeout(function(){ focusTaskCardSoon(taskId, tries + 1); }, 200);
  }
  function focusTaskCard(taskId){
    if (!taskId) return false;
    var sel = '';
    try {
      sel = '#view .task[data-id="' + (window.CSS && CSS.escape ? CSS.escape(String(taskId)) : String(taskId).replace(/["\\]/g, '')) + '"], #view .pt-row[data-id="' + (window.CSS && CSS.escape ? CSS.escape(String(taskId)) : String(taskId).replace(/["\\]/g, '')) + '"]';
    } catch(e){ sel = ''; }
    var el = sel ? document.querySelector(sel) : null;
    if (!el) return false;
    if (taskFlashTimer){ clearTimeout(taskFlashTimer); taskFlashTimer = null; }
    var prev = document.querySelector('.task-flash');
    if (prev) prev.classList.remove('task-flash');
    try { el.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch(e){ try { el.scrollIntoView(); } catch(e2){} }
    void el.offsetWidth;
    el.classList.add('task-flash');
    taskFlashTimer = setTimeout(function(){ el.classList.remove('task-flash'); taskFlashTimer = null; }, 2600);
    return true;
  }
  function jumpToSection(target){
    var el = target ? document.getElementById(target) : null;
    if (!el){ toast('해당 항목을 찾지 못했어요', 'err'); return; }
    if (secFlashTimer){ clearTimeout(secFlashTimer); secFlashTimer = null; }
    var prev = document.querySelector('.sec-flash');
    if (prev) prev.classList.remove('sec-flash');
    el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    void el.offsetWidth;
    el.classList.add('sec-flash');
    secFlashTimer = setTimeout(function(){ el.classList.remove('sec-flash'); secFlashTimer = null; }, 1700);
  }

  /* ================= 계약서로 정산 채우기 (v37.5) =================
   * 계약서 사진·PDF → 서버가 읽음 → 미리보기(금액·날짜·신뢰도·주의)
   * → [적용] 은 화면 칸에 값만 채운다(저장 안 함)
   * → 대표님이 숫자를 확인하고 [정산 저장] 을 눌러야 서버에 저장된다.
   */
  var CF_MAX_FILES = 3;
  var CF_MAX_PDF_BYTES = 3 * 1024 * 1024;
  var CF_MAX_IMG_BYTES = 3 * 1024 * 1024;   /* v37.6 — 이미 올린 사진도 3MB 를 넘으면 1800px JPEG 로 줄여 보낸다 */
  var CF_CONF = { high: '높음', medium: '보통', low: '낮음' };

  function cfState(){
    if (!state.cf) state.cf = { stage: 'idle', result: null, busy: false, error: '' };
    return state.cf;
  }

  function cfKeyHTML(){
    var k = state.aiKey;
    if (!k || k.loading) return '<div class="cf-key"><span class="dot"></span>AI 키 상태 확인 중…</div>';
    if (k.configured){
      return '<div class="cf-key on"><span class="dot"></span>AI(Gemini) 인식 켜짐'
        + (k.masked ? ' · <b>' + esc(k.masked) + '</b>' : '')
        + ' <button type="button" class="linkbtn" data-act="cf-open-settings">설정</button></div>';
    }
    return '<div class="cf-key"><span class="dot"></span>AI 키 없음 — 글자 있는 PDF만 간단히 읽습니다.'
      + ' <button type="button" class="linkbtn" data-act="cf-open-settings">무료 키 넣기</button></div>';
  }

  function aiKeySectionHTML(){
    var k = state.aiKey;
    var status;
    if (!k || k.loading) status = '<span class="cf-key"><span class="dot"></span>키 상태 확인 중…</span>';
    else if (k.configured){
      status = '<span class="cf-key on"><span class="dot"></span>연결됨 · <b>' + esc(k.masked || '')
        + '</b>' + (k.source === 'env' ? ' (서버 환경변수)' : '') + '</span>';
    } else status = '<span class="cf-key"><span class="dot"></span>아직 없음 — 글자 있는 PDF·사진만 간단히 읽습니다</span>';
    var html = '<div class="set-sec"><b>AI 계약서 인식 (Gemini 무료 키)</b>'
      + '<p>계약서 사진·PDF에서 가계약금·착수금·중도금·잔금 금액과 날짜를 읽어 정산 칸에 채웁니다. 키는 이 앱 저장소에만 보관되고 화면에는 가려서 보입니다.</p>'
      + '<div id="aiKeyBox">' + status + '</div>';
    if (!k || !k.loading){
      html += '<label class="field" style="margin-top:8px"><span>API 키 <em>무료 · aistudio.google.com/apikey</em></span>'
        + '<input id="aiKeyInput" type="password" autocomplete="off" spellcheck="false" placeholder="'
        + (k && k.configured ? '새 키로 바꾸려면 여기에 붙여넣기' : 'AIza… 로 시작하는 키') + '"></label>'
        + '<div class="set-row">'
        +   '<button type="button" class="btn sm primary" data-act="cf-save-key">키 저장</button>'
        +   ((k && k.configured) ? '<button type="button" class="btn sm danger" data-act="cf-clear-key">키 삭제</button>' : '')
        + '</div>'
        + '<p class="hint">구글 AI Studio 에서 무료로 받아 붙여넣으면 됩니다. 키가 없어도 PDF 글자는 읽고, 사진 계약서는 키가 있어야 정확합니다.</p>';
    }
    return html + '</div>';
  }

  function recentContractDocs(){
    var site = currentSite();
    if (!site || !state.cfRecent || state.cfRecent.siteId !== site.id) return [];
    var docs = Array.isArray(site.contracts) ? site.contracts : [];
    var out = [];
    var ids = state.cfRecent.ids || [];
    for (var i = 0; i < ids.length; i++){
      for (var j = 0; j < docs.length; j++){
        if (docs[j].id === ids[i]){ out.push(docs[j]); break; }
      }
    }
    return out;
  }

  function cfIdleHTML(){
    var recent = recentContractDocs();
    var html = '<p class="cf-lead">계약서 사진이나 PDF를 올리면 <b>가계약금 · 착수금 · 중도금 · 잔금</b>의 금액과 입금 예정일을 읽어 정산 칸에 채워 드려요. 채운 뒤에도 <b>[정산 저장]</b>을 눌러야 저장됩니다.</p>'
      + '<div class="cf-pick">';
    if (recent.length){
      html += '<button type="button" class="btn primary" data-act="cf-recent">방금 올린 계약서 '
        + (recent.length > 1 ? recent.length + '개' : '') + '로 인식</button>';
    }
    html += '<button type="button" class="btn' + (recent.length ? '' : ' primary') + '" data-act="cf-pick">계약서 사진 · PDF 고르기</button>'
      + '</div>'
      + '<p class="cf-note">사진은 자동으로 줄여 올립니다. PDF는 3MB까지, 한 번에 3개까지 읽어요.</p>'
      + cfKeyHTML();
    return html;
  }

  function cfRowHTML(it){
    var conf = it.confidence || 'low';
    if (!CF_CONF[conf]) conf = 'medium';
    var key = it.key === 'interim' ? (Number(it.round) >= 2 ? 'extra' : 'interim') : String(it.key || '');
    var round = Number(it.round) || 0;
    var missing = !it.amount && it.found !== true;
    return '<div class="cfrow" data-key="' + esc(key) + '" data-round="' + round + '">'
      + '<div class="cfrow-head"><b>' + esc(it.label || '') + '</b>'
      +   '<span class="cfconf ' + conf + '">' + CF_CONF[conf] + '</span>'
      +   (missing ? '<span class="cfmiss">인식 안 됨</span>' : '')
      + '</div>'
      + '<div class="paygrid">'
      +   '<label class="payfield"><span>금액</span><span class="moneywrap">'
      +     '<input class="cf-amount" inputmode="numeric" autocomplete="off" value="'
      +       (it.amount ? esc(moneyText(it.amount)) : '') + '" placeholder="0"><em>원</em></span></label>'
      +   '<label class="payfield"><span>입금 예정일</span><input class="cf-date" type="date" value="'
      +     esc(it.date || '') + '"></label>'
      + '</div>'
      + (it.evidence ? '<p class="cfrow-ev">계약서: “' + esc(it.evidence) + '”</p>' : '')
      + (it.note ? '<p class="cfrow-ev">' + esc(it.note) + '</p>' : '')
      + '</div>';
  }

  function cfPreviewHTML(){
    var r = cfState().result || {};
    var gemini = r.engine === 'gemini';
    var items = Array.isArray(r.items) ? r.items : [];
    var anyFound = false;
    for (var i = 0; i < items.length; i++) if (items[i].amount || items[i].date) anyFound = true;
    var html = '<div class="cf-headline"><span class="cf-engine' + (gemini ? '' : ' local') + '">'
      + (gemini ? 'AI 인식 · Gemini' : '글자 인식') + '</span>'
      + (r.files ? '<span class="cfconf">파일 ' + r.files + '개</span>' : '')
      + (r.total ? '<span class="cfconf ' + (CF_CONF[r.totalConfidence] ? r.totalConfidence : 'medium') + '">총액 신뢰도 '
          + (CF_CONF[r.totalConfidence] || '보통') + '</span>' : '')
      + '</div>';
    if (r.title) html += '<p class="cf-lead"><b>' + esc(r.title) + '</b></p>';
    html += '<div class="cf-total"><span>총 계약금액</span><b>'
      + (r.total ? moneyText(r.total) + '<i>원</i>' : '확인 안 됨') + '</b></div>';
    if (r.warnings && r.warnings.length){
      html += '<div class="cf-warns"><b>확인해 주세요</b><ul>';
      for (var w = 0; w < r.warnings.length; w++) html += '<li>' + esc(r.warnings[w]) + '</li>';
      html += '</ul></div>';
    }
    html += '<div class="cf-list">';
    for (var j = 0; j < items.length; j++) html += cfRowHTML(items[j]);
    html += '</div>';
    if (anyFound){
      html += '<div class="sheet-actions"><button type="button" class="btn ghost" data-act="cf-close">취소</button>'
        + '<button type="button" class="btn primary" data-act="cf-apply">정산 칸에 적용</button></div>'
        + '<p class="cf-note">[적용]은 화면에만 채웁니다. 금액·날짜를 확인한 뒤 <b>[정산 저장]</b>을 눌러야 저장돼요.</p>';
    } else {
      html += '<div class="sheet-actions"><button type="button" class="btn ghost" data-act="cf-close">닫기</button>'
        + '<button type="button" class="btn primary" data-act="cf-retry">다른 파일로 다시</button></div>';
    }
    if (r.guide) html += '<p class="cf-note">' + esc(r.guide) + '</p>';
    return html;
  }

  function renderContractFill(){
    var body = document.getElementById('cfBody');
    if (!body) return;
    var cf = cfState();
    if (cf.stage === 'busy'){
      body.innerHTML = '<div class="cf-lead"><span class="cfspin"></span><b>계약서를 읽는 중…</b><br>사진이면 10~30초 걸려요. 창을 닫지 말아 주세요.</div>';
      return;
    }
    if (cf.stage === 'preview' && cf.result){ body.innerHTML = cfPreviewHTML(); return; }
    if (cf.stage === 'error'){
      body.innerHTML = '<p class="cf-lead cf-note warn"><b>읽지 못했어요</b><br>' + esc(cf.error || '') + '</p>'
        + '<div class="sheet-actions"><button type="button" class="btn ghost" data-act="cf-close">닫기</button>'
        + '<button type="button" class="btn primary" data-act="cf-retry">다시 고르기</button></div>'
        + cfKeyHTML();
      return;
    }
    body.innerHTML = cfIdleHTML();
  }

  function openContractFill(){
    if (!state.canEdit || PARTNER_MODE || CLIENT_MODE) return;
    var cf = cfState();
    cf.stage = 'idle'; cf.result = null; cf.error = ''; cf.busy = false;
    var ov = document.getElementById('cfOverlay');
    if (!ov) return;
    ov.hidden = false;
    document.body.classList.add('modal-open');
    renderContractFill();
    loadAiKey(true);
  }

  function closeContractFill(){
    var ov = document.getElementById('cfOverlay');
    if (!ov || ov.hidden) return;
    ov.hidden = true;
    cfState().busy = false;
    if (isModalClosed()) document.body.classList.remove('modal-open');
  }

  function cfPickFiles(){
    var input = document.getElementById('cfFileInput');
    if (!input) return;
    input.value = '';
    input.click();
  }

  function blobToDataUrl(blob){
    return new Promise(function(resolve, reject){
      try {
        var r = new FileReader();
        r.onload = function(){ resolve(String(r.result || '')); };
        r.onerror = function(){ reject(apiError('파일을 읽지 못했어요')); };
        r.readAsDataURL(blob);
      } catch(e){ reject(apiError('파일을 읽지 못했어요')); }
    });
  }

  async function onCfFilesPicked(input){
    var files = [];
    var picked = input.files || [];
    for (var i = 0; i < picked.length; i++) files.push(picked[i]);
    input.value = '';
    if (!files.length) return;
    var payload = [];
    try {
      for (var j = 0; j < files.length && payload.length < CF_MAX_FILES; j++){
        var f = files[j];
        if (isPdfFile(f)){
          if (f.size > CF_MAX_PDF_BYTES) throw apiError((f.name || 'PDF') + ' · PDF는 3MB까지 읽을 수 있어요');
          payload.push({ name: f.name || '계약서', type: 'application/pdf', data: await readAsDataUrl(f) });
        } else if (isImageFile(f)){
          var imgUrl = await compressImage(f, 1800, 0.86);
          payload.push({ name: f.name || '계약서 사진', type: 'image/jpeg', data: imgUrl });
        } else {
          throw apiError((f.name || '파일') + ' · 사진(JPG·PNG)과 PDF만 읽을 수 있어요');
        }
      }
    } catch(err){
      var cf = cfState();
      cf.stage = 'error'; cf.busy = false; cf.error = err.message || '파일을 읽지 못했어요';
      renderContractFill();
      return;
    }
    cfSend(payload);
  }

  async function cfParseRecent(){
    var docs = recentContractDocs();
    if (!docs.length){ toast('방금 올린 계약서를 찾지 못했어요. 파일을 다시 골라 주세요'); return; }
    var ov = document.getElementById('cfOverlay');
    if (ov && ov.hidden){ ov.hidden = false; document.body.classList.add('modal-open'); }
    var cf = cfState();
    cf.stage = 'busy'; cf.busy = true; cf.result = null; cf.error = '';
    renderContractFill();
    var payload = [];
    try {
      for (var i = 0; i < docs.length && i < CF_MAX_FILES; i++){
        var d = docs[i];
        var headers = state.token ? { 'Authorization': 'Bearer ' + state.token } : {};
        var res = await fetch('/api/photo?kind=contract&id=' + encodeURIComponent(d.id), { headers: headers, cache: 'no-store' });
        if (!res.ok) throw apiError(res.status === 401 ? '로그인이 만료됐어요. 다시 로그인해 주세요' : '계약서 파일을 열지 못했어요');
        var blob = await res.blob();
        var type = (blob && blob.type) || d.type || '';
        if (!/^image\//.test(type) && type !== 'application/pdf'){
          type = /\.pdf$/i.test(d.name || '') ? 'application/pdf' : 'image/jpeg';
        }
        if (type === 'application/pdf'){
          if (blob.size > CF_MAX_PDF_BYTES) throw apiError((d.name || 'PDF') + ' · PDF는 3MB까지 읽을 수 있어요');
          payload.push({ name: d.name || '계약서', type: 'application/pdf', data: await blobToDataUrl(blob) });
        } else {
          /* blobToDataUrl 은 원본 그대로라 3MB 사진이면 요청이 4.5MB(Vercel 한도)를 넘길 수 있다. */
          var imgData = '';
          var shrunk = false;
          if (blob.size > CF_MAX_IMG_BYTES){
            try { imgData = await compressImage(blob, 1800, 0.86); shrunk = !!imgData; } catch(errCr){ imgData = ''; }
          }
          if (!imgData) imgData = await blobToDataUrl(blob);
          payload.push({ name: d.name || '계약서 사진', type: shrunk ? 'image/jpeg' : (type || 'image/jpeg'), data: imgData });
        }
      }
    } catch(err){
      cf.busy = false; cf.stage = 'error'; cf.error = err.message || '계약서 파일을 열지 못했어요';
      renderContractFill();
      return;
    }
    cfSend(payload);
  }

  async function cfSend(payload){
    var cf = cfState();
    cf.stage = 'busy'; cf.busy = true; cf.result = null; cf.error = '';
    renderContractFill();
    try {
      var site = currentSite();
      var res = await apiPost({ action: 'parse', siteId: site ? site.id : '', files: payload }, '/api/contract-parse');
      cf.busy = false;
      cf.result = res;
      cf.stage = 'preview';
      if (res.keyConfigured === true && state.aiKey) state.aiKey.configured = true;
      renderContractFill();
    } catch(err){
      cf.busy = false;
      cf.stage = 'error';
      cf.error = err.code === 'unauthorized'
        ? '로그인이 만료됐어요. 비밀번호를 다시 넣고 시도해 주세요'
        : (err.message || '계약서를 읽지 못했어요');
      renderContractFill();
    }
  }

  function cfReadRows(){
    var out = [];
    var rows = document.querySelectorAll('#cfBody .cfrow');
    for (var i = 0; i < rows.length; i++){
      var row = rows[i];
      var amt = row.querySelector('.cf-amount');
      var dt = row.querySelector('.cf-date');
      out.push({
        key: row.getAttribute('data-key') || '',
        round: Number(row.getAttribute('data-round')) || 0,
        amount: amt ? moneyValue(amt.value) : 0,
        date: dt ? String(dt.value || '') : ''
      });
    }
    return out;
  }

  /* [적용] — 미리보기 값을 정산 입력칸에 넣기만 한다. 서버 저장은 절대 하지 않는다. */
  function cfApply(){
    if (!state.canEdit) return;
    var rows = cfReadRows().filter(function(r){ return r.amount > 0 || r.date; });
    if (!rows.length){ toast('채울 금액이 없어요. 미리보기에서 직접 입력해 주세요'); return; }
    closeContractFill();
    var form = document.querySelector('form[data-form="payments"]');
    if (!form){
      state.tab = 'schedule';
      state.subTab = 'payment';
      state.payEditing = true;
      render();
      form = document.querySelector('form[data-form="payments"]');
    }
    if (!form){ toast('정산 칸을 찾지 못했어요. 입금일정 탭에서 다시 시도해 주세요'); return; }
    state.payEditing = true;
    /* 중도금 2차~ 줄이 모자라면 먼저 만든다(이때 저장 요청은 보내지 않는다). */
    var extras = rows.filter(function(r){ return r.key === 'extra'; }).sort(function(a, b){ return a.round - b.round; });
    var have = form.querySelectorAll('.payrow[data-extra="1"]');
    for (var i = have.length; i < extras.length; i++){
      var box = document.createElement('div');
      box.innerHTML = payRowHTML({ key: 'extra' + i, label: '중도금 ' + (i + 2) + '차', item: {}, extra: true, idx: i, id: '' }, null, 3 + i);
      var newRow = box.firstChild;
      var bal = form.querySelector('.payrow[data-key="balance"]');
      if (bal) form.insertBefore(newRow, bal); else form.appendChild(newRow);
    }
    var filled = 0;
    for (var j = 0; j < rows.length; j++){
      var r = rows[j];
      var target = r.key;
      if (r.key === 'extra'){
        var list = form.querySelectorAll('.payrow[data-extra="1"]');
        var rowEl = list[r.round - 2];
        target = rowEl ? (rowEl.getAttribute('data-key') || '') : '';
      }
      if (!target) continue;
      var amtEl = form.elements[target + '.amount'];
      var dtEl = form.elements[target + '.date'];
      if (amtEl && r.amount > 0) amtEl.value = moneyText(r.amount);
      if (dtEl && r.date) dtEl.value = r.date;
      filled++;
    }
    updatePaySummary(form, readPaymentsForm(form));
    setPayStatus('계약서에서 ' + filled + '칸 채움 · 확인 후 [정산 저장]', false);
    toast('정산 칸에 채웠어요. 숫자를 확인하고 [정산 저장]을 눌러 주세요', null, 6000);
  }

  async function loadAiKey(redraw){
    if (!state.canEdit) return;
    if (state.aiKey && state.aiKey.loading) return;
    state.aiKey = { loading: true, configured: false, masked: '', source: '' };
    if (redraw){ renderContractFill(); refreshAiKeyBox(); }
    var info = { loading: false, configured: false, masked: '', source: '' };
    try {
      var res = await fetch('/api/contract-parse', {
        method: 'GET',
        headers: state.token ? { 'Authorization': 'Bearer ' + state.token } : {},
        cache: 'no-store'
      });
      var body = null;
      try { body = await res.json(); } catch(e){}
      if (res.ok && body && body.ok){
        info = { loading: false, configured: !!body.configured, masked: body.masked || '', source: body.source || '', model: body.model || '' };
      }
    } catch(e){}
    state.aiKey = info;
    if (redraw){ renderContractFill(); refreshAiKeyBox(); }
  }

  function refreshAiKeyBox(){
    var box = document.getElementById('aiKeyBox');
    if (!box) return;
    var sec = box.closest ? box.closest('.set-sec') : null;
    if (sec) sec.outerHTML = aiKeySectionHTML();
  }

  async function saveAiKey(){
    var input = document.getElementById('aiKeyInput');
    if (!input) return;
    var key = String(input.value || '').trim();
    if (!key){ toast('키를 붙여넣어 주세요'); input.focus(); return; }
    var btn = document.querySelector('[data-act="cf-save-key"]');
    if (btn){ btn.disabled = true; btn.textContent = '확인 중…'; }
    try {
      var body = await apiPost({ action: 'save-key', key: key }, '/api/contract-parse');
      state.aiKey = { loading: false, configured: true, masked: body.masked || '', source: body.source || 'redis' };
      toast(body.warning ? body.warning : 'AI 키를 저장했어요', null, body.warning ? 6000 : 3200);
      refreshAiKeyBox();
    } catch(err){
      toast(err.message || '키를 저장하지 못했어요', null, 5200);
      if (btn){ btn.disabled = false; btn.textContent = '키 저장'; }
      input.focus();
    }
  }

  async function clearAiKey(){
    hhConfirm('저장한 Gemini 키를 삭제하시겠습니까? 계약서 인식이 글자 인식으로만 바뀝니다.', async function(){
      try {
      var body = await apiPost({ action: 'clear-key' }, '/api/contract-parse');
      state.aiKey = { loading: false, configured: !!body.configured, masked: body.masked || '', source: body.source || '' };
      toast(body.note || '키를 지웠어요', null, 4400);
      refreshAiKeyBox();
      } catch(err){
      toast(err.message || '키를 지우지 못했어요');
      }
    });
  }

  /* ================= events ================= */
  function handleClick(e){
    /* 전화 걸기 · 문자 링크는 그대로 기기 앱으로 보낸다(감싸고 있는 카드 동작보다 우선). */
    if (e.target.closest && e.target.closest('a[href^="tel:"]')) return;
    if (e.target.closest && e.target.closest('a[href^="sms:"]')) return;
    if (e.target && e.target.id === 'settingsOverlay'){ closeSettings(); return; }
    if (e.target && e.target.id === 'expSheetOverlay'){
      if (typeof closeExpenseSheet === 'function') closeExpenseSheet();
      return;
    }
    if (e.target && e.target.id === 'pushOverlay'){
      if (typeof closePushSheet === 'function') closePushSheet();
      return;
    }
    if (e.target && e.target.id === 'allSheet'){ closeAllSheet(); return; }
    /* v39.81 — 정렬 메뉴는 바깥을 누르면 접는다. */
    if (state.cxSortOpen && !(e.target.closest && e.target.closest('.cx-sortwrap'))){
      state.cxSortOpen = false;
      var cxs = document.querySelector('.cx-sortmenu');
      if (cxs) cxs.classList.remove('on');
    }
    var el = e.target.closest ? e.target.closest('[data-act]') : null;
    if (!el) return;
    if (navigator.vibrate) try { navigator.vibrate(10); } catch(_){}

    var act = el.getAttribute('data-act');
    var id = el.getAttribute('data-id');

    /* v38.62 — 공정·현장 / 고객관리 / 계약·정산 타일은 먼저 대표 이미지 현장 선택 창을 띄운다. */
    /* v39.94 — 현장이 1곳뿐이면 고르는 창 없이 그 현장으로 바로 연다. */
    if (el.getAttribute('data-pick-site') === '1' && state.sites && state.sites.length === 1){
      pendingHomePickTile = el;
      pickerCtx = null;
      applyHomePick(state.sites[0].id);
      return;
    }
    if (el.getAttribute('data-pick-site') === '1' && state.sites && state.sites.length > 0){
      if (typeof closeModalForNav === 'function') closeModalForNav('homeGroupOverlay');
      else closeHomeGroupModal();
      openHomeSitePicker(el);
      return;
    }
    if (el.closest && el.closest('#homeGroupOverlay') && act !== 'home-subgrp-close' && act !== 'home-subgrp'){
      if (typeof closeModalForNav === 'function') closeModalForNav('homeGroupOverlay');
      else closeHomeGroupModal();
    }

    /* v38.13 — 스크롤하던 손가락이 삭제·복사 같은 버튼을 눌러 버리는 일 방지. */
    if (tapGuardBlocked() && ['task-del', 'task-menu-del', 'confirm-del-task', 'task-copy', 'ask-del-task'].indexOf(act) >= 0) return;

    /* 추가옵션 메뉴에서 하나를 고르면 메뉴는 바로 접힌다. */
    if (state.optOpen && act !== 'opt-toggle' && act !== 'opt-close' && el.closest && el.closest('.optfab-menu')) closeOptFab();
    /* 화면 메뉴에서 하나를 고르면 메뉴는 바로 접힌다. */
    if (state.menuOpen && act !== 'menu-toggle' && act !== 'opt-close' && el.closest && el.closest('.menufab-menu')) closeMenuFab();
    /* `전체` 시트에서 하나를 고르면 시트는 바로 접힌다.
       이때 시트의 히스토리 칸은 지우지 않고, 이어서 열리는 화면·창이 그 칸을 물려받는다
       (replaceState) — 골랐더니 뒤로가기가 홈으로 튀는 일이 없다. */
    if (state.allOpen && act !== 'all-close' && el.closest && el.closest('#allSheet')){
      histReplacePending = true;
      closeAllSheet();
      setTimeout(function(){
        if (!histReplacePending) return;
        histReplacePending = false;
        histGuard();
        try { history.back(); } catch(e){}
      }, 200);
    }
    /* 공정 `⋮` 메뉴에서 하나를 고르면 시트는 접힌다(삭제 확인 단계는 시트 안에서). */
    if (act !== 'task-menu-close' && act !== 'task-menu-del' && act !== 'tst-days' && el.closest && el.closest('#taskMenuOverlay')) closeTaskMenu();

    /* v40.46 — 견적서(계약 · 정산) 화면의 동작은 app-estimate.js 가 맡는다. */
    if (act.indexOf('est-') === 0){
      if (typeof estimateAct === 'function') estimateAct(act, el);
      return;
    }
    /* v40.48 — 홈 카테고리 개인화(이름·아이콘·순서·숨김·추가·초기화)는 app-home.js 가 맡는다. */
    if (act.indexOf('hc-') === 0){
      if (typeof homeCatAct === 'function' && homeCatAct(act, el)) return;
    }

    switch (act){
      case 'refresh': refreshNow(true); break;
      /* v39.69 — 홈 헤더 새로고침: 서버 재조회 + 서비스워커 업데이트 확인 + 회전 피드백 */
      case 'refresh-home': refreshHome(el); break;
      case 'push-toggle': onPushToggle(); break;
      case 'push-test': sendPushTest(); break;
      /* v39.76 — 헤더 종 아이콘: 알림 팝업(켜기/끄기·확인할 소식) */
      case 'push-sheet': if (typeof openPushSheet === 'function') openPushSheet(); break;
      case 'push-close': if (typeof closePushSheet === 'function') closePushSheet(); break;
      case 'push-sheet-toggle': onPushToggle(); break;
      case 'push-refresh':
        if (typeof refreshPushUI === 'function') refreshPushUI();
        toast('알림 상태를 다시 확인했어요');
        break;
      case 'push-go': {
        var goKind = el.getAttribute('data-go') || '';
        if (typeof closePushSheet === 'function') closePushSheet();
        if (el.getAttribute('data-zero') === '1') break;
        if (goKind === 'check'){
          if (typeof openHomeStat === 'function') openHomeStat('check');
        } else if (goKind === 'as'){
          state.tab = 'schedule';
          state.subTab = 'as';
          state.asFilter = 'open';
          state.asForm = false;
          state.asOpenId = null;
          render();
          window.scrollTo({ top: 0 });
        } else if (goKind === 'changes'){
          if (!state.currentId) break;
          state.tab = 'schedule';
          state.subTab = 'changes';
          render();
          window.scrollTo({ top: 0 });
        }
        break;
      }
      /* v39.76 — 하단 바 `지출관리` 팝업 · v39.77 현장 선택 팝업 */
      case 'exp-sheet-open': if (typeof openExpenseSheet === 'function') openExpenseSheet(); break;
      case 'exp-sheet-close': if (typeof closeExpenseSheet === 'function') closeExpenseSheet(); break;
      case 'exp-site': if (typeof expenseSheetPickSite === 'function') expenseSheetPickSite(el.getAttribute('data-id') || ''); break;
      /* v39.77 — 지출관리 현장 선택 팝업(하단 바 → 현장 고르기, 장부 안 `현장 변경`) */
      case 'exp-pick-open': if (typeof openExpPickSheet === 'function') openExpPickSheet(); break;
      case 'exp-pick-close': if (typeof closeExpPickSheet === 'function') closeExpPickSheet(); break;
      case 'exp-pick-site': if (typeof expPickChooseSite === 'function') expPickChooseSite(el.getAttribute('data-id') || ''); break;
      /* v39.80 — 카드를 누르면 체크, 체크된 카드를 한 번 더 누르거나 `선택 완료`를 누르면 바로 장부가 열린다. */
      case 'exp-pick-card': {
        var epId = el.getAttribute('data-id') || '';
        if (!epId) break;
        if (spkSel('exp') === epId){ if (typeof expPickChooseSite === 'function') expPickChooseSite(epId); break; }
        spkSetSel('exp', epId);
        if (typeof renderExpPickSheet === 'function') renderExpPickSheet();
        var epGo = document.querySelector('#expPickOverlay .spk-go');
        if (epGo) epGo.disabled = false;
        break;
      }
      case 'exp-pick-go': {
        var epPick = spkSel('exp') || state.currentId || '';
        if (epPick && typeof expPickChooseSite === 'function') expPickChooseSite(epPick);
        break;
      }
      case 'exp-pick-new': {
        spkSetSel('exp', '');
        if (typeof closeExpPickSheet === 'function') closeExpPickSheet();
        openSiteModal(null);
        break;
      }
      case 'pick-worker': {
        var wkForm = el.closest ? el.closest('form[data-form="task"], form[data-form="partner"]') : null;
        if (!wkForm) break;
        var wkName = el.getAttribute('data-name') || '';
        var wkTitle = el.getAttribute('data-title') || '';
        var wkPhone = el.getAttribute('data-phone') || '';
        if (wkName && wkForm.elements.workerName) wkForm.elements.workerName.value = wkName;
        if (wkTitle && wkForm.elements.workerTitle) wkForm.elements.workerTitle.value = wkTitle;
        if (wkPhone && wkForm.elements.workerPhone) wkForm.elements.workerPhone.value = wkPhone;
        break;
      }
      case 'site-filter': {
        var want = el.getAttribute('data-filter');
        state.siteFilter = (want === 'active' || want === 'done') ? want : 'all';
        renderChips();
        renderSidebar();
        break;
      }
      case 'sort-deadline':
        applyDeadlineOrder(true);
        toast('마감 임박한 현장부터 다시 정리했어요');
        break;
      case 'tabbar':
        navTabBar(el.getAttribute('data-nav') || 'home');
        break;
      /* v40.42 — PC 창 머리의 `← 뒤로`: 창 → 화면 → 홈 순서로 한 칸씩 되돌린다. */
      case 'win-back':
        navBack();
        break;
      /* 홈에서 연 화면을 닫고 홈으로 — X 버튼 · 하위 화면 `홈으로 돌아가기` */
      case 'go-home':
        /* v39.72 — 마감재 공간 상세가 열려 있으면 홈이 아니라 공간 목록으로 돌아온다. */
        if (state.tab === 'finish' && state.finDetail){
          if (fxDetailClose()) render();
          if (typeof fxScrollTop === 'function') fxScrollTop();
          break;
        }
        goHome();
        break;
      /* 전체 미수금 · AS 현황에서 그 현장의 입금일정 · 하자접수로 바로 이동 */
      case 'goto-site-sub': {
        var gid = el.getAttribute('data-id') || '';
        var gsub = normSubTab(el.getAttribute('data-sub'));
        if (!gid || !state.sites.some(function(s){ return s.id === gid; })) break;
        if (!state.canEdit || PARTNER_MODE || CLIENT_MODE) break;
        selectSite(gid);
        state.subTab = gsub;
        render();
        break;
      }
      /* ---- 거래처 · 담당자 관리 ---- */
      case 'contact-new':
        state.contactEdit = 'new';
        state.contactConfirmDel = null;
        render();
        var ctNew = document.querySelector('#view form[data-form="contact"] input[name="company"]');
        if (ctNew) setTimeout(function(){ try { ctNew.focus(); } catch(e){} }, 60);
        break;
      case 'contact-view':
        if (typeof window.openContactInfoModal === 'function') window.openContactInfoModal(id);
        break;
      case 'contact-edit':
        var cp0 = document.getElementById('contactInfoPortal');
        if (cp0) cp0.remove();
        state.contactEdit = id || null;
        state.contactConfirmDel = null;
        render();
        break;
      case 'contact-cancel':
        state.contactEdit = null;
        state.contactConfirmDel = null;
        render();
        break;
      case 'contact-del-ask':
        deleteContact(id);
        break;
      case 'contact-filter':
        state.contactFilter = id || 'all';
        render();
        break;
      case 'contact-kind':
        state.contactKind = (state.contactKind === id) ? 'all' : (id || 'all');
        render();
        break;
      /* v39.81 — 거래처 · 담당자: 탭 · 검색 · 정렬 · 필터 · 즐겨찾기 */
      case 'contact-tab':
        state.contactTab = (id === 'book' || id === 'fav') ? id : 'vendors';
        state.cxSortOpen = false;
        render();
        window.scrollTo({ top: 0 });
        break;
      case 'cx-filter-toggle':
        state.contactFiltersOpen = !state.contactFiltersOpen;
        render();
        break;
      case 'cx-sort-toggle': {
        state.cxSortOpen = !state.cxSortOpen;
        var sm = document.querySelector('.cx-sortmenu');
        var sb = document.querySelector('[data-act="cx-sort-toggle"]');
        if (sm) sm.classList.toggle('on', state.cxSortOpen);
        if (sb) sb.setAttribute('aria-expanded', state.cxSortOpen ? 'true' : 'false');
        break;
      }
      case 'cx-sort-set':
        state.contactSort = (id === 'name' || id === 'site') ? id : 'recent';
        state.cxSortOpen = false;
        render();
        break;
      case 'cx-query-clear':
        state.contactQuery = '';
        render();
        break;
      case 'contact-star':
        if (typeof toggleContactFav === 'function') toggleContactFav(id);
        break;
      /* 공정 입력(시공담당자정보)에서 거래처 칩을 누르면 업체명·성함·연락처를 채운다. */
      case 'pick-contact': {
        var cForm = el.closest ? el.closest('form[data-form="partner"]') : null;
        var ct = contactById(id);
        if (!cForm || !ct) break;
        var fill = function(n, v){ if (cForm.elements[n] && v) cForm.elements[n].value = v; };
        fill('workerName', ct.company || ct.name);
        fill('workerTitle', ct.name || ct.role);
        fill('workerPhone', ct.phone);
        break;
      }
      /* 홈의 `현장일정`(이 현장만) · `전체일정`(모든 현장) — 같은 달력, 보는 범위만 다르다. */
      case 'home-agenda': {
        if (!state.canEdit || PARTNER_MODE || CLIENT_MODE) break;
        var scope = el.getAttribute('data-scope') === 'all' ? 'all' : 'site';
        state.tab = 'agenda';
        state.calSite = scope === 'all' ? 'all' : (state.currentId || 'all');
        state.calMonth = null;
        render();
        window.scrollTo({ top: 0 });
        break;
      }
      /* ---- v39.85 — 사내일정: 팀 캘린더 · 연차신청서 · 병가 · 경조사 ---- */
      case 'team-open': teamOpen(); break;
      case 'team-req-open': teamOpenRequestPage(el.getAttribute('data-req') || 'leave'); break;
      case 'team-nav': teamNavMonth(Number(el.getAttribute('data-dir')) || 0); break;
      case 'team-today': teamToday(); break;
      case 'team-view':
        state.teamView = el.getAttribute('data-view') === 'list' ? 'list' : 'month';
        renderView();
        break;
      case 'team-filter-member':
        state.teamMemberFilter = el.getAttribute('data-name') || 'all';
        renderView();
        break;
      case 'team-filter-label':
        state.teamLabelFilter = el.getAttribute('data-label') || 'all';
        renderView();
        break;
      case 'team-day': {
        var tmDate = el.getAttribute('data-date') || todayStr();
        state.teamSel = tmDate;
        renderView();
        teamOpenDay(tmDate);
        break;
      }
      case 'team-event': teamOpenEvent(el.getAttribute('data-id') || '', null); break;
      case 'team-site': openAgendaTarget(el.getAttribute('data-site') || '', el.getAttribute('data-task') || ''); break;
      case 'team-toggle-sites':
        state.teamShowSites = !state.teamShowSites;
        renderView();
        break;
      case 'team-event-new': teamOpenEvent('', el.getAttribute('data-date') || ''); break;
      case 'team-members-open': teamOpenMembers(); break;
      case 'team-member-add': teamAddMemberRow(); break;
      case 'team-member-edit': teamMemberEditStart(el.getAttribute('data-id') || ''); break;
      case 'team-member-edit-cancel': teamMemberEditCancel(); break;
      case 'team-member-save': teamMemberSaveEdit(el.getAttribute('data-id') || ''); break;
      case 'team-member-del': teamDeleteMember(el.getAttribute('data-id') || ''); break;
      case 'team-sheet-close': closeTeamSheet(); break;
      case 'team-sheet-label':
        teamSheetSync();
        if (state.teamSheet) state.teamSheet.draft.label = el.getAttribute('data-label') || '기타';
        paintTeamSheet();
        break;
      case 'team-sheet-addlabel': teamAddLabel(); break;
      case 'team-sheet-newlabel': {
        teamSheetSync();
        if (state.teamSheet) state.teamSheet.newLabelOpen = !state.teamSheet.newLabelOpen;
        paintTeamSheet();
        break;
      }
      case 'team-sheet-allday':
        teamSheetSync();
        if (state.teamSheet) state.teamSheet.draft.allDay = state.teamSheet.draft.allDay === false;
        paintTeamSheet();
        break;
      case 'team-sheet-member': {
        teamSheetSync();
        var tmSheet = state.teamSheet;
        if (tmSheet){
          var tmName = el.getAttribute('data-name') || '';
          var tmArr = tmSheet.draft.members || [];
          var tmAt = tmArr.indexOf(tmName);
          if (tmAt >= 0) tmArr.splice(tmAt, 1);
          else if (tmName) tmArr.push(tmName);
          tmSheet.draft.members = tmArr;
        }
        paintTeamSheet();
        break;
      }
      case 'team-sheet-addmember': teamAddMemberToEvent(); break;
      case 'team-sheet-addtodo': teamAddTodo(); break;
      case 'team-sheet-todo': teamToggleTodo(el.getAttribute('data-id') || ''); break;
      case 'team-sheet-todo-del': teamDeleteTodo(el.getAttribute('data-id') || ''); break;
      case 'team-sheet-save': teamSaveEvent(); break;
      case 'team-sheet-del': teamDeleteEvent(); break;
      case 'team-sheet-open-request': {
        var tmRk = el.getAttribute('data-kind') || 'leave';
        var tmRid = el.getAttribute('data-id') || '';
        closeTeamSheet();
        teamOpenRequestPage(tmRk);
        if (tmRid) setTimeout(function(){ teamOpenRequestSheet(tmRk, tmRid); }, 80);
        break;
      }
      case 'team-req-new': teamOpenRequestSheet(el.getAttribute('data-req') || 'leave', ''); break;
      case 'team-req-edit': teamOpenRequestSheet(state.teamReqKind || 'leave', el.getAttribute('data-id') || ''); break;
      case 'team-req-del': {
        var tmDid = el.getAttribute('data-id') || '';
        teamConfirmRequestDelete(tmDid);
        break;
      }
      case 'team-req-status':
        teamSetRequestStatus(el.getAttribute('data-id') || '', el.getAttribute('data-status') || 'waiting');
        break;
      case 'team-req-filter':
        state.teamReqStatusFilter = el.getAttribute('data-status') || 'all';
        renderView();
        break;
      case 'team-req-member':
        teamSheetSync();
        if (state.teamSheet) state.teamSheet.draft.memberName = el.getAttribute('data-name') || '';
        paintTeamSheet();
        break;
      case 'team-req-subtype':
        teamSheetSync();
        if (state.teamSheet) state.teamSheet.draft.subtype = el.getAttribute('data-sub') || '';
        paintTeamSheet();
        break;
      case 'team-req-subject':
        teamSheetSync();
        if (state.teamSheet) state.teamSheet.draft.subject = el.getAttribute('data-sub') || '본인';
        paintTeamSheet();
        break;
      case 'team-req-addmember': teamAddMemberToRequest(); break;
      case 'team-req-save': teamSaveRequest(); break;
      case 'team-req-sheet-del': teamDeleteRequestSheet(); break;

      /* ---- v38.7 — 자재 라이브러리 · 마감재 · 제안서 ---- */
      /* v38.17 — 카드 → 제품 상세 · 즐겨찾기 · 비교 · 품질/검수 */
      case 'mat-detail': {
        var dk = el.getAttribute('data-kind') === 'lib' ? 'lib' : 'mat';
        var did = el.getAttribute('data-id') || '';
        if (mat4IsWide()){
          state.matSel = did;
          mat4Panel(dk);
          if (did) matPushRecent(did);
        } else {
          openMatDetail(did, dk);
        }
        break;
      }
      case 'mat-detail-close':
        closeMatDetail();
        break;
      case 'mat-detail-apply': {
        var dm = matById(el.getAttribute('data-id') || '');
        if (dm && state.matPick){ applyPickedMaterial(dm); }
        closeMatDetail();
        break;
      }
      case 'mat-detail-slot': {
        var ds = matById(el.getAttribute('data-id') || '');
        var sel = document.getElementById('matDetailSlot');
        if (ds && sel && sel.value){
          var sp0 = sel.value.split('|');
          applySlotMaterial(sp0[0], sp0[1], ds);
          closeMatDetail();
          toast('슬롯에 넣었어요');
        }
        break;
      }
      case 'mat-fav': {
        var added = matToggleFav(el.getAttribute('data-id') || '');
        toast(added ? '즐겨찾기에 담았어요' : '즐겨찾기에서 뺐어요');
        matAfterChange();
        break;
      }
      case 'mat-home': {
        var hk = el.getAttribute('data-kind') === 'lib' ? 'lib' : 'mat';
        matModeState(hk, 'home', el.getAttribute('data-home') || 'all');
        mat4Paint(hk, { toTop: true });
        break;
      }
      case 'mat-search-clear': {
        var sk = el.getAttribute('data-kind') === 'lib' ? 'lib' : 'mat';
        if (sk === 'lib') state.libQuery = ''; else state.matQuery = '';
        matShowMore(sk, MAT_PAGE);
        mat4Paint(sk, { toTop: true });
        break;
      }
      case 'mat-compare-add': {
        var cid = el.getAttribute('data-id') || '';
        var inNow = matCompareToggle(cid);
        if (inNow !== null) toast(inNow ? '비교에 담았어요 (' + matCompareList().length + '/' + MAT_COMPARE_MAX + ')' : '비교에서 뺐어요');
        matAfterChange();
        break;
      }
      case 'mat-compare-open':
        openMatCompare();
        break;
      case 'mat-compare-close':
        closeMatCompare();
        break;
      case 'mat-compare-del': {
        state.matCompare = matCompareList().filter(function(x){ return x !== (el.getAttribute('data-id') || ''); });
        if (state.matCompare.length < 2){ closeMatCompare(); }
        matAfterChange();
        break;
      }
      case 'mat-compare-clear':
        state.matCompare = [];
        closeMatCompare();
        matAfterChange();
        break;
      case 'mat-compare-apply': {
        var cm = matById(el.getAttribute('data-id') || '');
        if (cm && state.matPick){ applyPickedMaterial(cm); closeMatCompare(); closeMatDetail(); }
        break;
      }
      case 'lib-admin':
        state.libAdmin = !state.libAdmin;
        if (!state.libAdmin) state.libFilter = '';
        state.libEditBase = null;
        closeMatFilter();
        mat4Paint('lib');
        break;
      case 'lib-filter':
        state.libFilter = el.getAttribute('data-filter') || '';
        state.libShown = MAT_PAGE;
        mat4Paint('lib');
        break;
      case 'lib-board':
        state.libBoard = !state.libBoard;
        mat4Paint('lib');
        break;
      case 'mat-board-slot':
        openMatPicker({ mode: 'slot', space: el.getAttribute('data-space') || '', item: el.getAttribute('data-item') || '' });
        break;
      case 'lib-override':
        state.libEditBase = el.getAttribute('data-id') || '';
        state.matCustomForm = null;
        closeMatDetail();
        if (state.tab !== 'materials'){ state.tab = 'materials'; }
        render();
        break;
      case 'lib-ovr-cancel':
        state.libEditBase = null;
        if (state.tab === 'materials') mat4Paint('lib'); else render();
        break;
      case 'lib-ovr-reset':
        matClearOverride(el.getAttribute('data-id') || state.libEditBase || '');
        break;
      case 'lib-ovr-field': {
        /* 한 필드만 원본 값으로 되돌린다 — API 허용 필드 안에서만, 폼은 그대로 둔다. */
        var fid0 = el.getAttribute('data-id') || '';
        var ff0 = el.getAttribute('data-field') || '';
        var raw0 = matRawOf(fid0);
        if (!fid0 || !ff0 || !raw0) break;
        var p0 = {};
        p0[ff0] = (ff0 === 'disabled') ? !!raw0.disabled : String(raw0[ff0] == null ? '' : raw0[ff0]);
        matSaveOverride(fid0, p0, '이 항목을 원본 값으로 되돌렸어요', { keepForm: true });
        break;
      }
      /* ---- v38.18 — 공통 항목 (관리자 전용) ---- */
      case 'ci-open':
        openCommonSheet(el.getAttribute('data-id') || '');
        break;
      case 'ci-close':
        closeCommonSheet();
        break;
      case 'ci-item':
        state.ci.id = el.getAttribute('data-id') || '';
        renderCommonSheet();
        break;
      case 'ci-new': {
        var cip = commonProposal();
        if (!cip) break;
        var cid = 'common-c' + Date.now().toString(36).slice(-5);
        cip.common.items.push({ id: cid, label: '새 항목', slot: 'ci' + Date.now().toString(36).slice(-5),
          kind: 'palette', active: true, order: cip.common.items.length, value: null, spaces: [], updatedAt: nowIso() });
        state.ci.id = cid;
        saveProposal(cip, '공통 항목을 만들었어요');
        renderCommonSheet();
        break;
      }
      case 'ci-rename': {
        var rp = commonProposal();
        var ri = commonItemOf(rp, el.getAttribute('data-id') || '');
        if (!ri) break;
        openAsk({ title: '공통 항목 이름', note: '모든 공간에 같은 이름으로 보입니다.', value: ri.label, max: 20 }).then(function(rn){
          if (!rn) return;
          if (!rn.value){ toast('이름을 비울 수 없어요'); return; }
          ri.label = rn.value.slice(0, 20);
          ri.updatedAt = nowIso();
          saveProposal(rp, '이름을 바꿨어요');
          renderCommonSheet();
        });
        break;
      }
      case 'ci-active': {
        var ap0 = commonProposal();
        var ai0 = commonItemOf(ap0, el.getAttribute('data-id') || '');
        if (!ai0) break;
        ai0.active = ai0.active === false;
        ai0.updatedAt = nowIso();
        saveProposal(ap0, ai0.active ? '다시 사용합니다' : '사용을 중지했어요');
        renderCommonSheet();
        break;
      }
      case 'ci-value': {
        var vi = commonItemOf(commonProposal(), el.getAttribute('data-id') || '');
        if (!vi) break;
        openMatPicker({ mode: 'common', itemId: vi.id });
        break;
      }
      case 'ci-value-clear': {
        var vp = commonProposal();
        var vci = commonItemOf(vp, el.getAttribute('data-id') || '');
        if (!vci) break;
        hhConfirm('공통 값을 비울까요?\n공간에 들어가 있는 자재는 그대로 두고, 공통 값만 지웁니다.', function(){
          var vb = commonSnap(vci.value);
          vci.value = null;
          vci.updatedAt = nowIso();
          commonHistoryAdd(vp, { scope: 'value', itemId: vci.id, itemLabel: vci.label, spaces: [], rows: [], valueBefore: vb, valueAfter: null, valueChanged: true });
          saveProposal(vp, '공통 값을 비웠어요');
          renderCommonSheet();
        });
        break;
      }
      case 'ci-space-add': {
        var asp2 = commonProposal();
        var asi = commonItemOf(asp2, el.getAttribute('data-id') || '');
        var selEl = document.getElementById('ciSpaceSel');
        var sk = selEl ? selEl.value : '';
        if (!asi || !sk) break;
        var spDef = propSpaceOf(sk);
        if (!spDef) break;
        var akey = sk + '.' + asi.slot;
        if (asp2.common.links[akey] && asp2.common.links[akey] !== asi.id){ toast('그 자리는 다른 공통 항목과 연결돼 있어요'); break; }
        var alay2 = ensureLayout(asp2, spDef);
        var hasK = false;
        for (var ai = 0; ai < alay2.length; ai++) if (alay2[ai].k === asi.slot) hasK = true;
        if (!hasK){
          if (alay2.length >= 24){ toast('구역마다 항목은 24개까지예요'); break; }
          alay2.push({ k: asi.slot, label: asi.label, kind: asi.kind === 'product' ? 'product' : 'palette', custom: true });
          asp2.layout[sk] = alay2;
        }
        var spBeforeAdd = asi.spaces.slice();
        if (asi.spaces.indexOf(sk) < 0) asi.spaces.push(sk);
        asp2.common.links[akey] = asi.id;
        asi.updatedAt = nowIso();
        commonHistoryAdd(asp2, { scope: 'spaces', itemId: asi.id, itemLabel: asi.label, spaces: [sk], rows: [],
          spacesBefore: spBeforeAdd, valueBefore: null, valueAfter: null });
        saveProposal(asp2, commonSpaceName(asp2, sk) + '에 적용했어요');
        renderCommonSheet();
        break;
      }
      case 'ci-space-del': {
        var dpp = commonProposal();
        var dmi = commonItemOf(dpp, el.getAttribute('data-id') || '');
        var dk3 = el.getAttribute('data-space') || '';
        if (!dmi || !dk3) break;
        var spBeforeDel = dmi.spaces.slice();
        dmi.spaces = dmi.spaces.filter(function(k){ return k !== dk3; });
        var dkk = dk3 + '.' + dmi.slot;
        delete dpp.common.links[dkk];
        delete dpp.common.overrides[dkk];
        dmi.updatedAt = nowIso();
        commonHistoryAdd(dpp, { scope: 'spaces', itemId: dmi.id, itemLabel: dmi.label, spaces: [dk3], rows: [],
          spacesBefore: spBeforeDel, valueBefore: null, valueAfter: null, note: 'exclude' });
        saveProposal(dpp, '적용 공간에서 뺐어요 · 자재는 그대로 남아 있어요');
        renderCommonSheet();
        break;
      }
      case 'ci-space-up':
      case 'ci-space-down': {
        var mpp = commonProposal();
        var mmi = commonItemOf(mpp, el.getAttribute('data-id') || '');
        var mk = el.getAttribute('data-space') || '';
        if (!mmi) break;
        var at0 = mmi.spaces.indexOf(mk);
        var to0 = act === 'ci-space-up' ? at0 - 1 : at0 + 1;
        if (at0 < 0 || to0 < 0 || to0 >= mmi.spaces.length) break;
        var spBeforeOrder = mmi.spaces.slice();
        mmi.spaces[at0] = mmi.spaces[to0];
        mmi.spaces[to0] = mk;
        commonHistoryAdd(mpp, { scope: 'spaces', itemId: mmi.id, itemLabel: mmi.label, spaces: [], rows: [],
          spacesBefore: spBeforeOrder, valueBefore: null, valueAfter: null, note: 'order' });
        saveProposal(mpp);
        renderCommonSheet();
        break;
      }
      case 'ci-restore':
        commonRestore(el.getAttribute('data-id') || '');
        break;
      case 'ci-sc-choice':
        if (!state.commonScope) break;
        state.commonScope.choice = el.getAttribute('data-choice') === 'all' ? 'all' : 'space';
        renderCommonScope();
        break;
      case 'ci-sc-target': {
        var scs = state.commonScope;
        var tkk = el.getAttribute('data-space') || '';
        if (!scs || !tkk) break;
        scs.targets[tkk] = !scs.targets[tkk];
        renderCommonScope();
        break;
      }
      case 'ci-sc-conflict':
        if (!state.commonScope) break;
        state.commonScope.conflict = el.getAttribute('data-mode') === 'overwrite' ? 'overwrite' : 'keep';
        renderCommonScope();
        break;
      case 'ci-sc-apply':
        commonScopeApply();
        break;
      case 'ci-sc-close':
        closeCommonScope();
        break;
      /* ---- v40 워크스페이스 전용 ---- */
      case 'm4-fold': {
        var fcat = el.getAttribute('data-cat') || '';
        state.m4open = (state.m4open === fcat) ? '' : fcat;
        var froot0 = el.closest ? el.closest('.mat4') : null;
        var fkind = froot0 && froot0.getAttribute('data-kind') === 'mat' ? 'mat' : 'lib';
        var froot = mat4Root(fkind);
        var fnav = froot ? froot.querySelector('.m4-nav') : null;
        if (fnav) fnav.innerHTML = mat4Tree(fkind);
        break;
      }
      case 'm4-brand-all':
        state.m4brandAll = !state.m4brandAll;
        var bk0 = el.closest ? el.closest('.mat4') : null;
        var bk = bk0 && bk0.getAttribute('data-kind') === 'mat' ? 'mat' : 'lib';
        var broot = mat4Root(bk);
        var bnav = broot ? broot.querySelector('.m4-nav') : null;
        if (bnav) bnav.innerHTML = mat4Tree(bk);
        break;
      case 'm4-sel-close':
        state.matSel = '';
        var ck0 = el.closest ? el.closest('.mat4') : null;
        var ck = ck0 && ck0.getAttribute('data-kind') === 'mat' ? 'mat' : 'lib';
        mat4Panel(ck);
        break;
      /* v38.31 — 조건 칩 하나만 빼기(전체 해제 포함) */
      case 'm4-fclear': {
        var ffk = el.getAttribute('data-kind') === 'lib' ? 'lib' : 'mat';
        var which = el.getAttribute('data-f') || 'all';
        var wipe = which === 'all';
        if (ffk === 'lib'){
          if (wipe || which === 'q') state.libQuery = '';
          if (wipe || which === 'cat'){ state.libCat = 'all'; state.libSub = ''; state.m4open = ''; }
          if (which === 'sub') state.libSub = '';
          if (wipe || which === 'brand') state.libBrand = '';
          if (wipe || which === 'home') state.libHome = 'all';
          if (wipe || which === 'quality') state.libFilter = '';
        } else {
          if (wipe || which === 'q') state.matQuery = '';
          var wv = el.getAttribute('data-v') || '';
          if (wipe || which === 'cat'){
            if (wv){
              state.matCat = mpDrop(mpCats(state.matCat).join('|'), wv) || 'all';
              if (wv === 'furniture_film' || state.matCat === 'all') state.matSplit = '';
            } else {
              state.matCat = 'all'; state.matSub = ''; state.matSubs = null; state.matSubExact = false; state.m4open = '';
              state.matSplit = '';
              if (state.matScope === 'cat') state.matScope = 'all';
            }
          }
          if (which === 'split') state.matSplit = wv ? mpDrop(state.matSplit, wv) : '';
          if (which === 'sub'){
            state.matSub = wv ? mpDrop(state.matSub, wv) : '';
            state.matSubs = null; state.matSubExact = false;
          }
          if (wipe || which === 'brand') state.matBrand = wv ? mpDrop(state.matBrand, wv) : '';
          if (wipe || which === 'series') state.matSeries = wv ? mpDrop(state.matSeries, wv) : '';
          if (wipe || which === 'finish') state.matFinish = wv ? mpDrop(state.matFinish, wv) : '';
          if (wipe || which === 'color') state.matColor = wv ? mpDrop(state.matColor, wv) : '';
          if (wipe || which === 'size') state.matSize = wv ? mpDrop(state.matSize, wv) : '';
          if (wipe || which === 'thick') state.matThick = wv ? mpDrop(state.matThick, wv) : '';
          if (wipe || which === 'home') state.matHome = 'all';
          if (wipe || which === 'link'){
            /* v40.33 — 연결 분류가 여럿이면 누른 분류 하나만 뺀다. 남은 것이 하나면 그 분류로 좁힌다. */
            if (!wipe && wv && (state.matLink || []).length > 1){
              state.matLink = state.matLink.filter(function(f){ return f.cat !== wv; });
              if (state.matLink.length === 1){
                var onlyL = state.matLink[0];
                state.matScope = (onlyL.kw || onlyL.nkw || onlyL.note) ? 'link' : 'cat';
                state.matCat = onlyL.cat || 'all';
                state.matSub = onlyL.sub || '';
                state.matSubs = Array.isArray(onlyL.subs) ? onlyL.subs.slice() : null;
                state.matSubExact = !!onlyL.exact;
              }
            } else {
              state.matScope = 'all'; state.matLink = []; state.matCat = 'all';
              state.matSub = ''; state.matSubs = null; state.matSubExact = false;
            }
          }
        }
        matShowMore(ffk, MAT_PAGE);
        mat4Paint(ffk, { toTop: true });
        break;
      }
      /* 지금 지정 배너의 `상세` — 넓은 화면은 우측 패널, 좁은 화면은 전체 상세 창 */
      case 'mat-banner-detail': {
        var bmid = el.getAttribute('data-id') || '';
        if (!bmid) break;
        if (mat4IsWide()){ state.matSel = bmid; mat4Panel('mat'); matPushRecent(bmid); }
        else openMatDetail(bmid, 'mat');
        break;
      }
      case 'm4-search-toggle': {
        var sroot = el.closest ? el.closest('.mat4') : null;
        if (sroot){
          /* v39.83 — 검색창이 늘 떠 있으니, 돋보기는 그 칸으로 초점만 옮긴다. */
          if (sroot.classList.contains('mp-pick')){
            state.mpSearchOpen = !state.mpSearchOpen;
            mpPaint({ toTop: true });
            if (state.mpSearchOpen){
              setTimeout(function(){ try { var q = document.getElementById('matQuery'); if (q) q.focus(); } catch(e){} }, 60);
            }
            break;
          }
          var sin = sroot.querySelector('.mp-searchbar input') || sroot.querySelector('.m4-search input');
          if (sin) setTimeout(function(){ try { sin.focus(); } catch(e){} }, 30);
        }
        break;
      }
      case 'mat-filter-open':
        openMatFilter(el.getAttribute('data-kind') === 'lib' ? 'lib' : 'mat');
        break;
      /* v39.78 — 가구 필름·도어를 `가구 도어` · `가구 필름` 으로 나눠 고른다. 같은 칩을 다시 누르면 둘 다. */
      case 'mp-split': {
        var spv = el.getAttribute('data-split') === 'door' ? 'door' : 'film';
        state.matScope = 'cat';
        state.matCat = 'furniture_film';
        state.matSub = ''; state.matSubs = null; state.matSubExact = false;
        state.matSplit = mpToggle(state.matSplit, spv);
        state.matShown = MAT_PAGE;
        state.mpExist = null;
        mat4Paint('mat', { toTop: true });
        break;
      }
      /* v39.82 — 목록 정렬은 시트의 `자재 수 많은 순`과 따로다. 누를 때마다 추천 → 이름 → 완성률 순으로 돈다. */
      case 'mp-sort-cycle': {
        var sck = el.getAttribute('data-kind') === 'lib' ? 'lib' : (el.getAttribute('data-kind') === 'mat' ? 'mat' : MPK);
        var curS0 = matKindState(sck).sort;
        var nxtS = (curS0 === 'name') ? 'comp' : (curS0 === 'comp' ? 'pop' : 'name');
        if (sck === 'lib') state.libSort = nxtS; else state.matSort = nxtS;
        state.mpExist = null;
        matShowMore(sck, MAT_PAGE);
        mat4Paint(sck, { toTop: true });
        break;
      }
      case 'mp-brand-pick': {
        var pb = el.getAttribute('data-brand') || '';
        var wasOn = mpArr(state.matBrand).indexOf(pb) >= 0;
        state.matBrand = wasOn ? '' : pb;
        state.matSub = ''; state.matSubs = null; state.matSubExact = false; state.matSeries = '';
        state.mpEmptyNote = '';
        state.mpExist = null;
        state.matShown = MAT_PAGE;
        /* v40.60 — 대표 지시(#40463): 브랜드를 누르면 팝업(시트)을 띄우지 않고
           바로 아래 시리즈·색상 줄과 카드만 갱신한다. 같은 브랜드를 다시 누르면 해제. */
        mat4Paint('mat', { toTop: true });
        break;
      }
      case 'mp-facet':
        mpOpenFacet(el.getAttribute('data-facet') || 'cat');
        break;
      case 'mp-facet-tab':
        state.mpFacet = el.getAttribute('data-tab') || 'brand';
        state.mpDraftTab = state.mpFacet;
        state.mpDraftQ = '';
        mpRefreshFacet();
        break;
      case 'mp-draft-set':
        mpf2Set(el.getAttribute('data-tab') || 'brand', el.getAttribute('data-v') || '', el.getAttribute('data-split') === '1');
        break;
      case 'mp-draft-unset':
        mpf2Unset(el.getAttribute('data-f') || '', el.getAttribute('data-v') || '');
        break;
      case 'mp-draft-clear-tab':
        mpf2ClearTab();
        break;
      case 'mp-draft-all':
        mpf2ClearAll();
        break;
      case 'mp-draft-apply':
        mpf2Apply();
        break;
      case 'mp-opt-sort':
        state.mpOptSort = state.mpOptSort === 'name' ? 'cnt' : 'name';
        mpRefreshFacet();
        break;
      case 'mp-set':
        mpSetFacet(el.getAttribute('data-f') || '', el.getAttribute('data-v') || '');
        break;
      case 'mp-current': {
        var curM = mpCur();
        var curMid = curM ? String(curM.materialId || '') : '';
        if (curMid && matById(curMid)) openMatDetail(curMid, 'mat');
        else toast(curM ? '지금 지정한 자재예요' : '아직 자재를 고르지 않았어요');
        break;
      }
      /* ---- v40.34 시안: 카드 선택(초안) → 하단 선택 바 → 선택적용 ---- */
      case 'mp-card': {
        var kcm = matById(el.getAttribute('data-id') || '');
        if (!kcm) break;
        if (mpIsStaged(kcm)){ state.mpStage = ''; mpList(); break; }
        if (kcm.proposalOk === false){ toast('검수 완료 자재만 제안서에 넣을 수 있어요'); break; }
        state.mpStage = String(kcm.id);
        mpList();
        break;
      }
      case 'mp-unstage':
        state.mpStage = '';
        mpList();
        break;
      case 'mp-sel-detail': {
        var ksm = mpStaged();
        if (ksm) openMatDetail(ksm.id, 'mat');
        break;
      }
      case 'mp-apply': {
        var kap = mpStaged();
        if (kap) applyPickedMaterial(kap);
        else closeMatPicker();
        break;
      }
      /* 같은 항목을 다른 공간에서 이어 고른다 — 그 공간에 같은 항목(키 또는 이름)이 있을 때만. */
      case 'mp-space': {
        var ksp = el.getAttribute('data-space') || '';
        var kpk = state.matPick || {};
        if (!ksp || kpk.mode !== 'slot' || ksp === kpk.space) break;
        var ktgt = propSpaceOf(ksp);
        var kitems = ktgt ? slotsOf(proposalOf(currentSite()), ktgt) : [];
        var kfound = '', ki;
        for (ki = 0; ki < kitems.length; ki++){ if (kitems[ki][0] === kpk.item){ kfound = kitems[ki][0]; break; } }
        if (!kfound){
          var kdef = propSlotDef(kpk.space, kpk.item);
          var klab = kdef ? String(kdef.label || '') : '';
          for (ki = 0; ki < kitems.length; ki++){
            var kd2 = propSlotDef(ksp, kitems[ki][0]);
            if (kd2 && klab && String(kd2.label || '') === klab){ kfound = kitems[ki][0]; break; }
          }
        }
        if (!kfound){ toast('그 공간에는 같은 항목이 없어요'); break; }
        openMatPicker({ mode: 'slot', space: ksp, item: kfound });
        break;
      }
      case 'mat-brand-open':
        openMatFilter(el.getAttribute('data-kind') === 'lib' ? 'lib' : 'mat', 'brand');
        break;
      case 'mat-filter-close':
        closeMatFilter();
        break;
      case 'mat-img-retry': {
        /* 사진을 한 번 다시 불러온다 — 3상태(있음/미등록/실패)를 화면에서만 구분한다. */
        state.matImgNonce = (state.matImgNonce || 0) + 1;
        var rk = el.getAttribute('data-kind') === 'lib' ? 'lib' : 'mat';
        mat4List(rk);
        mat4Panel(rk);
        if (state.matDetail) renderMatDetail();
        break;
      }
      /* ---- 화면 안 인라인 입력 ---- */
      case 'ask-kind':
        askKind(el.getAttribute('data-kind') || 'palette');
        break;
      case 'ask-ok':
        closeAsk(true);
        break;
      case 'ask-cancel':
        closeAsk(false);
        break;
      case 'mat-open': {
        var mo = el.getAttribute('data-mode') || 'slot';
        if (mo === 'grout'){
          openMatPicker({ mode: 'grout', groutId: el.getAttribute('data-grout') || '' });
        } else {
          openMatPicker({ mode: 'slot', space: el.getAttribute('data-space') || '', item: el.getAttribute('data-item') || '' });
        }
        break;
      }
      case 'mat-close':
        closeMatPicker();
        break;
      case 'mat-scope': {
        var sc0 = el.getAttribute('data-scope') === 'all' ? 'all' : 'link';
        state.matScope = sc0;
        if (sc0 === 'all') state.matCat = 'all';
        state.matSub = ''; state.matSubs = null; state.matSubExact = false;
        state.matSeries = ''; state.matShown = MAT_PAGE;
        state.m4open = '';
        mat4Paint('mat');
        closeMatFilter();
        break;
      }
      case 'mat-cat':
        state.matScope = 'cat';
        state.matCat = el.getAttribute('data-cat') || 'all';
        state.matSub = '';
        state.matSubs = null;
        state.matSplit = '';
        state.matBrand = '';
        state.matSeries = '';
        state.matFinish = '';
        state.matColor = '';
        state.matSize = '';
        state.matThick = '';
        state.mpExist = null;
        state.matShown = MAT_PAGE;
        state.m4open = (state.matCat === 'all' || !state.matCat) ? '' : state.matCat;
        mat4Paint('mat');
        closeMatFilter();
        break;
      case 'mat-sub':
        state.matSub = el.getAttribute('data-sub') || '';
        state.matSubs = null;
        state.matSubExact = false;
        state.matBrand = '';
        state.matSeries = '';
        state.matShown = MAT_PAGE;
        mat4Paint('mat');
        break;
      case 'mat-sort': {
        var sortKind = el.getAttribute('data-kind') === 'lib' ? 'lib' : 'mat';
        var sortRaw = el.getAttribute('data-sort') || '';
        var sortVal = sortRaw === 'name' ? 'name' : (sortRaw === 'comp' ? 'comp' : 'pop');
        if (sortKind === 'lib') state.libSort = sortVal;
        else state.matSort = sortVal;
        matShowMore(sortKind, MAT_PAGE);
        mat4Paint(sortKind, { toTop: true });
        break;
      }
      case 'mat-view': {
        var viewKind = el.getAttribute('data-kind') === 'lib' ? 'lib' : 'mat';
        var viewVal = el.getAttribute('data-view') === 'list' ? 'list' : 'grid';
        if (viewKind === 'lib') state.libView = viewVal;
        else state.matView = viewVal;
        matShowMore(viewKind, MAT_PAGE);
        mat4Paint(viewKind);
        break;
      }
      case 'mat-brand': {
        var bKind = el.getAttribute('data-kind') === 'lib' ? 'lib' : 'mat';
        var bVal = el.getAttribute('data-brand') || '';
        if (bKind === 'lib'){ state.libBrand = bVal; state.libSeries = ''; }
        else { state.matBrand = bVal; state.matSeries = ''; }
        matShowMore(bKind, MAT_PAGE);
        mat4Paint(bKind, { toTop: true });
        break;
      }
      case 'mat-series': {
        var srKind = el.getAttribute('data-kind') === 'lib' ? 'lib' : 'mat';
        var srVal = el.getAttribute('data-series') || '';
        if (srKind === 'lib') state.libSeries = srVal;
        else state.matSeries = srVal;
        matShowMore(srKind, MAT_PAGE);
        mat4Paint(srKind, { toTop: true });
        break;
      }
      case 'mat-preview':
        openMaterialPreview(el.getAttribute('data-id') || '');
        break;
      case 'mat-preview-close':
        closeMaterialPreview();
        break;
      case 'mat-more':
        state.matShown = (state.matShown || MAT_PAGE) + MAT_PAGE * 2;
        mat4List('mat');
        break;
      case 'lib-more':
        state.libShown = (state.libShown || MAT_PAGE) + MAT_PAGE * 2;
        mat4List('lib');
        break;
      /* v40.44 — PC 페이지 이동 */
      case 'mat-page': {
        var pgKind = el.getAttribute('data-kind') === 'lib' ? 'lib' : 'mat';
        var pgNo = Math.max(0, Number(el.getAttribute('data-page')) || 0);
        if (pgKind === 'lib') state.libShown = (pgNo + 1) * MAT_PAGE;
        else state.matShown = (pgNo + 1) * MAT_PAGE;
        mat4List(pgKind);
        var pgRoot = mat4Scroll(pgKind);
        if (pgRoot) pgRoot.scrollTop = 0;
        break;
      }
      case 'lib-sub':
        state.libSub = el.getAttribute('data-sub') || '';
        state.libShown = MAT_PAGE;
        mat4Paint('lib', { toTop: true });
        break;
      case 'lib-brand': {
        var lbv = el.getAttribute('data-brand') || '';
        state.libBrand = (state.libBrand === lbv) ? '' : lbv;
        state.libSeries = '';
        state.libShown = MAT_PAGE;
        mat4Paint('lib', { toTop: true });
        break;
      }
      case 'lib-series':
        state.libSeries = el.getAttribute('data-series') || '';
        state.libShown = MAT_PAGE;
        mat4Paint('lib', { toTop: true });
        break;
      case 'mat-subgroup': {
        /* `마루만` 칩 — 슬롯 기본 묶음(강마루·원목마루·강화·온돌마루)으로 되돌린다. */
        var gDef = state.matPick ? (SLOT_FILTER[state.matPick.item] || {}) : {};
        state.matSub = '';
        state.matSubs = gDef.subs ? gDef.subs.slice() : null;
        state.matSubExact = !!gDef.exact;
        state.matBrand = '';
        state.matShown = MAT_PAGE;
        mat4Paint('mat');
        break;
      }
      case 'lib-cat':
        state.libCat = el.getAttribute('data-cat') || 'all';
        state.libSub = '';
        state.libBrand = '';
        state.libSeries = '';
        state.libShown = MAT_PAGE;
        state.m4open = state.libCat === 'all' ? '' : state.libCat;
        mat4Paint('lib', { toTop: true });
        closeMatFilter();
        break;
      case 'mat-pick':
        applyPickedMaterial(matById(el.getAttribute('data-id') || ''));
        break;
      case 'mat-gate-toggle':
        state.matShowAll = !state.matShowAll;
        mat4Paint('mat', {});
        break;
      case 'mat-clear': {
        var pick = state.matPick;
        if (!pick) break;
        if (pick.mode === 'slot'){
          var clItem = commonLinkedItem(commonProposal(), pick.space, pick.item);
          closeMatPicker();
          if (clItem && clItem.active !== false) openCommonScope({ mode: 'slot', itemId: clItem.id, space: pick.space, mat: null });
          else clearSlot(pick.space, pick.item);
        }
        else if (pick.mode === 'common'){
          var cci = commonItemOf(commonProposal(), pick.itemId);
          closeMatPicker();
          if (cci) openCommonScope({ mode: 'master', itemId: cci.id, mat: null });
        }
        else if (pick.mode === 'grout'){
          var gs = groutOf(proposalOf(currentSite()));
          for (var gi = 0; gi < gs.length; gi++) if (gs[gi].id === pick.groutId){ updateGroutRow(pick.groutId, { material: null, status: 'todo' }); break; }
          closeMatPicker();
        }
        break;
      }
      case 'mat-todo': {
        var pk = state.matPick;
        if (!pk || pk.mode !== 'slot') break;
        var cur = propSlotOf(proposalOf(currentSite()), pk.space, pk.item);
        closeMatPicker();
        if (cur) setSlotStatus(pk.space, pk.item, cur.status === 'todo' ? 'fixed' : 'todo');
        break;
      }
      case 'mat-custom-new':
        state.matCustomForm = 'pick';
        state.matEditDraft = {};
        renderMatSheet();
        break;
      case 'mat-custom-cancel':
        state.matCustomForm = null;
        state.matEditDraft = null;
        if (state.tab === 'materials' || state.tab === 'finish' || state.tab === 'proposal') render();
        else if (state.matPick) renderMatSheet();
        break;
      case 'lib-new':
        state.matCustomForm = 'lib';
        state.matEditDraft = {};
        closeMatFilter();
        if (state.tab === 'materials') mat4Paint('lib');
        else render();
        break;
      case 'lib-edit': {
        var lm = matById(el.getAttribute('data-id') || '');
        if (!lm) break;
        if (!lm.custom){
          state.libEditBase = lm.id;
          state.matCustomForm = null;
          render();
          break;
        }
        state.matCustomForm = 'lib';
        state.libEditBase = null;
        state.matEditDraft = lm;
        render();
        break;
      }
      case 'lib-del':
        deleteLibraryMaterial(el.getAttribute('data-id') || '');
        break;
      case 'grout-add':
        addGroutRow();
        break;
      case 'grout-del':
        deleteGroutRow(el.getAttribute('data-id') || '');
        break;
      case 'mat-extra': {
        var listKey = el.getAttribute('data-list') || 'materials';
        openMatPicker({ mode: 'extra', listKey: listKey });
        break;
      }
      case 'mat-extra-del':
      case 'prop-extra-del': {
        var id = el.getAttribute('data-id') || '';
        var lk = el.getAttribute('data-list') || 'materials';
        if (id) deleteExtraItem(lk, id);
        break;
      }
      case 'prop-img':
        openProposalImageSheet(el.getAttribute('data-space') || '');
        break;
      case 'site-cover-edit': {
        var scid = el.getAttribute('data-id') || '';
        if (scid && scid !== state.currentId) state.currentId = scid;
        openProposalImageSheet('__cover');
        break;
      }
      case 'home-hero-edit':
        openProposalImageSheet('__home_hero');
        break;
      case 'prop-img-upload': {
        var upSpace = state.matPick ? state.matPick.space : '';
        pickProposalImage(upSpace);
        closeMatPicker();
        break;
      }
      case 'prop-img-pick': {
        var imgSpace = state.matPick ? state.matPick.space : '';
        var imgId = el.getAttribute('data-id') || '';
        closeMatPicker();
        if (imgSpace && imgId){
          var pickP = setSpaceImage(imgSpace, imgId);
          /* v40.75 — 이미지 렌더링 설정에서 사진을 고르러 온 공간이면 저장된 뒤 설정 화면으로 */
          if (pickP && pickP.then) pickP.then(function(ok){ pprAfterPhoto(imgSpace, ok); });
        }
        break;
      }
      case 'prop-img-clear': {
        var clSpace = el.getAttribute('data-space') || (state.matPick ? state.matPick.space : '');
        closeMatPicker();
        setSpaceImage(clSpace, null);
        break;
      }
      /* ---- v38.9 구역별 수기 항목 ---- */
      case 'manual-open':
        openManualForm(el.getAttribute('data-space') || '', el.getAttribute('data-id') || '');
        break;
      case 'manual-close':
        closeManualForm();
        break;
      case 'manual-del':
        if (state.manualEdit && state.manualEdit.id){
          manualDelete(state.manualEdit.space, state.manualEdit.id);
          closeManualForm();
        }
        break;
      case 'manual-del-row':
        manualDelete(el.getAttribute('data-space') || '', el.getAttribute('data-id') || '');
        break;
      case 'manual-from-catalog':
        if (state.manualEdit){
          openMatPicker({ mode: 'manual', space: state.manualEdit.space });
        }
        break;
      case 'manual-unpick':
        if (state.manualDraft){
          state.manualDraft.brand = ''; state.manualDraft.name = '';
          state.manualDraft.model = ''; state.manualDraft.spec = '';
          state.manualDraft.color = ''; state.manualDraft.image = '';
          renderManualForm();
        }
        break;
      case 'prop-print':
        openPrintPreview({ mode: 'proposal' });
        break;
      /* ---- v40.72 — 고객 제안서 새 화면(공간 카드 · 자재 변경 · 렌더링 · 비교) ---- */
      case 'ppp-space': {
        var ppk = el.getAttribute('data-space') || '';
        if (!ppk) break;
        state.ppSpace = ppk;
        state.ppMatMore = false;
        render();
        break;
      }
      case 'ppp-more':
        state.ppMatMore = !state.ppMatMore;
        render();
        break;
      /* v40.75 — 이미지 렌더링 설정(시안 #42109): 사진 · 작업 지시 · 화질 → 3D 렌더링 실행 */
      case 'ppr-open':
        pprOpen(el.getAttribute('data-space') || '');
        break;
      case 'ppr-close':
        pprClose();
        break;
      case 'ppr-result':
        /* 이미 적용된 결과의 확인·되돌리기 — 예전 비교 창 그대로 */
        var rvk = el.getAttribute('data-space') || state.pprSpace || '';
        pprClose();
        if (rvk && typeof sdmOpen === 'function') sdmOpen(rvk);
        break;
      case 'ppr-photo': {
        /* 설정 화면의 사진 등록/교체 — 사진이 실제로 저장되면 설정 화면으로 돌아온다. */
        var pk = el.getAttribute('data-space') || state.pprSpace || '';
        state.pprAfterPhoto = pk;
        if (typeof openProposalImageSheet === 'function') openProposalImageSheet(pk);
        break;
      }
      case 'ppr-run': {
        /* 3D 렌더링 실행 — 체크된 작업 지시 + 자재 + 화질을 모아 기존 SAMDO(sdmExecute)로 넘긴다. */
        var rk = state.pprSpace || '';
        var rSite = currentSite();
        if (!rSite || !rk) break;
        if (typeof sdmExecute !== 'function'){ toast('이 화면에서는 렌더링을 실행할 수 없습니다', null, 3600); break; }
        if (typeof sdmAllow === 'function' && !sdmAllow()){ toast('관리자만 렌더링할 수 있습니다', null, 3600); break; }
        if (!pppPhotoSrc(proposalOf(rSite), rk)){
          toast('사진을 먼저 등록해 주세요', null, 3200);
          state.pprAfterPhoto = rk;
          if (typeof openProposalImageSheet === 'function') openProposalImageSheet(rk);
          break;
        }
        var rD = pprDraft(rk);
        var rOpts = { extra: pprFieldsOf(rD, {}), quality: rD.quality };
        pprClose();
        pppCompareClose();
        sdmExecute(rk, rOpts);
        break;
      }
      case 'ppp-run': {
        /* 렌더링 실행 — v40.75 부터는 곧장 돌리지 않고 `이미지 렌더링 설정`을 먼저 연다. */
        var prk = el.getAttribute('data-space') || '';
        var prSite = currentSite();
        if (!prSite || !prk) break;
        if (typeof sdmAllow === 'function' && !sdmAllow()){ toast('관리자만 렌더링할 수 있습니다', null, 3600); break; }
        pppCompareClose();
        pprOpen(prk);
        break;
      }
      case 'ppp-relearn':
        /* 다시 인식 — 서버에서 마감재·현장을 다시 받아 `인식된 자재`를 지금 값으로 맞춘다. */
        toast('자재를 다시 읽었습니다');
        refreshNow(true);
        break;
      case 'ppp-compare':
        pppCompareOpen(el.getAttribute('data-space') || pppSelKey(currentSite()));
        break;
      case 'ppp-cmp-close':
        pppCompareClose();
        break;
      /* ---- v38.47 마감재 화면(시안 개편): 현장 전환 · 메뉴 · 알약/타일/상태 필터 · 검색 ---- */
      case 'fx-site':
        /* v39.80 — 헤더의 현장명 드롭다운 패널 대신, 다른 현장 선택과 같은 가운데 3열 창을 연다. */
        openHomeSitePicker(null, {
          title: '현장 선택',
          sub: '마감재 리스트 · 마감재를 볼 현장을 선택해 주세요.',
          onPick: function(){
            state.tab = 'finish';
            state.finFocus = ''; state.finQ = ''; state.finItem = ''; state.finStatus = '';
            state.finSpace = ''; state.finDetail = ''; state.finCat = ''; state.fxCatEdit = false; state.fxSpec = '';
            render();
            window.scrollTo({ top: 0 });
          }
        });
        break;
      case 'fx-menu': fxTogglePanel('menu'); break;
      case 'fx-pick-site': {
        var fxId = el.getAttribute('data-id') || '';
        if (fxId){
          selectSite(fxId);
          state.tab = 'finish';
          state.finFocus = '';
          state.finQ = '';
          state.finItem = '';
          state.finStatus = '';
          state.finSpace = '';
          state.finDetail = ''; state.finCat = ''; state.fxCatEdit = false; state.fxSpec = '';
        }
        fxClosePanels();
        render();
        window.scrollTo({ top: 0 });
        break;
      }
      case 'fx-scope': {
        var fxSc = el.getAttribute('data-scope');
        state.finSpace = (fxSc === 'common' || fxSc === '__indiv') ? fxSc : '';
        state.finItem = '';
        render();
        window.scrollTo({ top: 0 });
        break;
      }
      case 'fx-item':
        state.finItem = el.getAttribute('data-item') || '';
        render();
        window.scrollTo({ top: 0 });
        break;
      /* 수기 항목 ⋯ 메뉴 — 수정 · 삭제 */
      case 'fx-mmenu': {
        var fxm = el.getAttribute('data-id') || '';
        state.fxMMenu = state.fxMMenu === fxm ? '' : fxm;
        state.slotMenu = null;
        render();
        break;
      }
      case 'fx-filter':
        state.finFilterOpen = !state.finFilterOpen;
        render();
        break;
      case 'fx-st':
        state.finStatus = el.getAttribute('data-st') || '';
        render();
        break;
      case 'fx-search':
        state.finSearch = !state.finSearch;
        if (!state.finSearch) state.finQ = '';
        render();
        break;
      /* v40.42 — 마감재 검색어 한 번에 지우기(PC 마우스) */
      case 'fx-q-clear':
        state.finQ = '';
        render();
        try { var fq = document.getElementById('fxQ'); if (fq) fq.focus(); } catch(e){}
        break;
      case 'fx-tail':
        state.finTailOpen = state.finTailOpen === false;
        render();
        break;
      case 'fx-common':
        /* v38.49 — 마감재 리스트의 공통 항목 접기/펼치기(기본은 접힘). */
        state.finCommonOpen = state.finCommonOpen !== true;
        render();
        break;
      case 'fx-scroll': {
        var fxTo = el.getAttribute('data-to') || '';
        fxClosePanels();
        /* 공통 항목으로 바로 내려갈 때는 접혀 있어도 펼쳐서 보여 준다. */
        if (fxTo === 'fxCommon' && state.finCommonOpen !== true){ state.finCommonOpen = true; render(); }
        var fxEl = document.getElementById(fxTo);
        if (fxEl){ try { fxEl.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch(e){ fxEl.scrollIntoView(); } }
        break;
      }
      case 'fin-print':
        openPrintPreview({ mode: 'finish' });
        break;
      case 'prop-zoom':
        setProposalZoom(el.getAttribute('data-z') || 'fit');
        break;
      case 'fin-space': {
        var fsp = el.getAttribute('data-space') || '';
        state.finSpace = (fsp && fsp === finSpaceCurrent()) ? '' : fsp;
        render();
        window.scrollTo({ top: 0 });
        break;
      }
      case 'unpaid-focus':
        state.unpaidFocus = el.getAttribute('data-focus') === 'as' ? 'as' : 'due';
        render();
        window.scrollTo({ top: 0 });
        break;
      case 'fin-todo':
        state.finTodoOnly = !state.finTodoOnly;
        if (state.finTodoOnly) state.finEmptyOnly = false;
        render();
        window.scrollTo({ top: 0 });
        break;
      /* v38.31 — 미선택만: 아직 자재를 안 고른 항목만 전 공간에서 모아 본다.
         켜는 순간 공간을 `전체`로 풀어, 빠진 항목이 한 화면에 이어지게 한다. */
      case 'fin-empty':
        state.finEmptyOnly = !state.finEmptyOnly;
        if (state.finEmptyOnly){ state.finTodoOnly = false; state.finSpace = ''; state.slotMenu = null; }
        render();
        window.scrollTo({ top: 0 });
        break;
      /* ---- v38.19 마감재 리스트: 공간 넘기기 · 그룹 접기 · 항목 관리 · 여러 항목에 넣기 ---- */
      case 'fin-step': {
        var dir = parseInt(el.getAttribute('data-step'), 10) || 1;
        var spList0 = spacesOf(proposalOf(currentSite()));
        var at0 = -1, si0;
        for (si0 = 0; si0 < spList0.length; si0++) if (spList0[si0].key === finSpaceCurrent()) at0 = si0;
        if (!spList0.length) break;
        /* 전체 보기에서 누르면 첫 공간(뒤로면 마지막 공간)으로 들어간다. */
        var to0 = at0 < 0 ? (dir > 0 ? 0 : spList0.length - 1) : Math.max(0, Math.min(spList0.length - 1, at0 + dir));
        if (to0 === at0) break;
        state.finSpace = spList0[to0].key;
        state.slotMenu = null;
        render();
        window.scrollTo({ top: 0 });
        break;
      }
      case 'fin-group': {
        var gsp0 = el.getAttribute('data-space') || '';
        var gname0 = el.getAttribute('data-group') || '';
        var gk0 = gsp0 + '|' + gname0;
        state.finClosed[gk0] = !state.finClosed[gk0];
        render();
        break;
      }
      case 'fin-collapse': {
        var csp0 = el.getAttribute('data-space') || '';
        var csd0 = propSpaceOf(csp0);
        if (!csd0) break;
        var names0 = finSpaceGroups(proposalOf(currentSite()), csd0).map(function(g){ return g.name; });
        if (manualOf(proposalOf(currentSite()), csp0).length) names0.push('직접 입력');
        var allClosed0 = names0.length > 0 && names0.every(function(nm){ return state.finClosed[csp0 + '|' + nm]; });
        names0.forEach(function(nm){ state.finClosed[csp0 + '|' + nm] = !allClosed0; });
        render();
        break;
      }
      case 'fin-admin':
        openFinAdmin(el.getAttribute('data-kind') || '');
        break;
      case 'fin-adm-close':
        closeFinAdmin();
        break;
      case 'fin-multi':
        openFinMulti(el.getAttribute('data-space') || '', el.getAttribute('data-item') || '');
        break;
      case 'fin-multi-toggle': {
        if (!state.finMulti) break;
        var fmk0 = el.getAttribute('data-key') || '';
        if (!fmk0) break;
        if (state.finMulti.pick[fmk0]) delete state.finMulti.pick[fmk0];
        else state.finMulti.pick[fmk0] = 1;
        renderFinMulti();
        break;
      }
      case 'fin-multi-apply':
        applyFinMulti();
        break;
      case 'fin-multi-close':
        closeFinMulti();
        break;
      case 'fa-kind':
        state.faKind = el.getAttribute('data-kind') || 'common';
        state.faCat = null;
        state.faAdd = null;
        renderFinAdmin();
        break;
      case 'fa-up':
      case 'fa-down': {
        var listA = finCatalog(state.faKind);
        var kA = el.getAttribute('data-k') || '';
        var atA = -1, iA;
        for (iA = 0; iA < listA.length; iA++) if (listA[iA].k === kA) atA = iA;
        var toA = act === 'fa-up' ? atA - 1 : atA + 1;
        if (atA < 0 || toA < 0 || toA >= listA.length) break;
        var aItem = listA[atA], bItem = listA[toA];
        var ao = aItem.order, bo = bItem.order;
        if (ao === bo){ ao = atA * 10; bo = toA * 10; }
        finFaBusy(true);
        saveFinishOver('patch', { key: state.faKind + '.' + aItem.k, patch: { order: bo } })
          .then(function(){ return saveFinishOver('patch', { key: state.faKind + '.' + bItem.k, patch: { order: ao } }); })
          .then(function(){ finFaBusy(false); renderFinAdmin(); if (state.tab === 'finish') render(); })
          .catch(function(err){ finFaBusy(false); toast((err && err.message) || '저장하지 못했어요'); renderFinAdmin(); });
        break;
      }
      case 'fa-rename': {
        var kR = el.getAttribute('data-k') || '';
        var itR = null, iR;
        var listR = finCatalog(state.faKind);
        for (iR = 0; iR < listR.length; iR++) if (listR[iR].k === kR) itR = listR[iR];
        if (!itR) break;
        openAsk({ title: '항목 이름', note: '이 공간 종류의 모든 현장에 함께 적용됩니다.', value: itR.label, max: 24 }).then(function(nmR){
          if (!nmR) return;
          if (!nmR.value){ toast('이름을 비울 수 없어요'); return; }
          finFaPatch(state.faKind + '.' + kR, { label: nmR.value.slice(0, 24) }, '이름을 바꿨어요');
        });
        break;
      }
      case 'fa-group': {
        var kG = el.getAttribute('data-k') || '';
        var itG = null, iG;
        var listG = finCatalog(state.faKind);
        for (iG = 0; iG < listG.length; iG++) if (listG[iG].k === kG) itG = listG[iG];
        if (!itG) break;
        openAsk({ title: '그룹 이름', note: '같은 그룹끼리 마감재 리스트에서 묶여 보입니다.', value: itG.g || '', max: 16 }).then(function(nmG){
          if (!nmG) return;
          if (!nmG.value){ toast('그룹 이름을 넣어 주세요'); return; }
          finFaPatch(state.faKind + '.' + kG, { g: nmG.value.slice(0, 16) }, '그룹을 바꿨어요');
        });
        break;
      }
      case 'fa-cat': {
        var kC = el.getAttribute('data-k') || '';
        state.faCat = (state.faCat && state.faCat.k === kC) ? null : { k: kC };
        state.faAdd = null;
        renderFinAdmin();
        break;
      }
      case 'fa-cat-cancel':
        state.faCat = null;
        renderFinAdmin();
        break;
      case 'fa-cat-save': {
        var kS = el.getAttribute('data-k') || '';
        var boxesS = document.querySelectorAll('#finAdmBody input[name="faCat"]');
        var catsS = [];
        for (var bi0 = 0; bi0 < boxesS.length; bi0++) if (boxesS[bi0].checked) catsS.push(boxesS[bi0].value);
        var itS = null, iS;
        var listS = finCatalog(state.faKind);
        for (iS = 0; iS < listS.length; iS++) if (listS[iS].k === kS) itS = listS[iS];
        var subEl0 = document.getElementById('faSubs');
        var kwEl0 = document.getElementById('faKw');
        var subTxt = subEl0 ? String(subEl0.value || '').trim() : '';
        var kwTxt = kwEl0 ? String(kwEl0.value || '').replace(/\s+/g, ' ').trim() : '';
        var fS = [];
        if (catsS.length === 1){
          var oldF = (itS && itS.f && itS.f.length === 1 && itS.f[0].cat === catsS[0]) ? itS.f[0] : null;
          var one = { cat: catsS[0] };
          if (subTxt){
            var parts = subTxt.split(',').map(function(x){ return x.trim(); }).filter(Boolean);
            if (parts.length === 1) one.sub = parts[0];
            else one.subs = parts.slice(0, 8);
            if (oldF && oldF.exact) one.exact = true;
          }
          if (kwTxt) one.kw = kwTxt;
          fS = [one];
        } else {
          catsS.forEach(function(c){ fS.push({ cat: c }); });
        }
        state.faCat = null;
        finFaPatch(state.faKind + '.' + kS, { f: fS }, fS.length ? '분류를 연결했어요' : '분류 연결을 비웠어요');
        break;
      }
      case 'fa-toggle': {
        var kT = el.getAttribute('data-k') || '';
        var itT = null, iT;
        var listT = finCatalog(state.faKind);
        for (iT = 0; iT < listT.length; iT++) if (listT[iT].k === kT) itT = listT[iT];
        if (!itT) break;
        finFaPatch(state.faKind + '.' + kT, { on: itT.on === false }, itT.on === false ? '다시 보이게 했어요' : '목록에서 숨겼어요');
        break;
      }
      case 'fa-del': {
        var kD = el.getAttribute('data-k') || '';
        hhConfirm('이 항목을 항목 관리 목록에서 삭제하시겠습니까?\n이미 고른 자재 값은 현장에 그대로 남습니다.', function(){
          finFaBusy(true);
          saveFinishOver('del', { key: state.faKind + '.' + kD }).then(function(){
          finFaBusy(false); renderFinAdmin();
          if (state.tab === 'finish') render();
          toast('항목을 지웠어요');
          }).catch(function(err){ finFaBusy(false); toast((err && err.message) || '지우지 못했어요'); renderFinAdmin(); });
        });
        break;
      }
      case 'fa-link':
      case 'fa-unlink': {
        var kL = el.getAttribute('data-k') || '';
        var kindL = state.faKind;
        var siteL = currentSite();
        if (!siteL) break;
        var pL = proposalOf(siteL);
        var spsL = spacesOf(pL);
        var spL = null, iL;
        for (iL = 0; iL < spsL.length; iL++) if (finKindOfSpace(spsL[iL]) === kindL){ spL = spsL[iL]; break; }
        if (!spL){ toast('이 현장에는 ' + (FIN_KIND_LABEL[kindL] || '') + ' 공간이 없어요. 먼저 공간을 추가해 주세요'); break; }
        if (act === 'fa-unlink'){
          hhConfirm('이 항목의 제품 연결을 해제할까요?\n다른 공간의 같은 항목은 그대로 둡니다.', function(){
            var lkU = commonLinkedItem(pL, spL.key, kL);
            closeFinAdmin();
            state.finSpace = spL.key;
            state.finFocus = spL.key + '.' + kL;
            render();
            if (lkU && lkU.active !== false) openCommonScope({ mode: 'slot', itemId: lkU.id, space: spL.key, mat: null });
            else clearSlot(spL.key, kL);
          });
          break;
        }
        closeFinAdmin();
        state.finSpace = spL.key;
        state.finFocus = spL.key + '.' + kL;
        render();
        openMatPicker({ mode: 'slot', space: spL.key, item: kL });
        break;
      }
      case 'fa-add-new':
        state.faAdd = true;
        state.faCat = null;
        renderFinAdmin();
        break;
      case 'fa-add-cancel':
        state.faAdd = null;
        renderFinAdmin();
        break;
      case 'fa-add-save': {
        var lb = document.getElementById('faLabel');
        var gp = document.getElementById('faGroup');
        var mkEl = document.getElementById('faMk');
        var kwEl = document.getElementById('faNewKw');
        var label0 = lb ? String(lb.value || '').replace(/\s+/g, ' ').trim().slice(0, 24) : '';
        if (!label0){ toast('항목 이름을 넣어 주세요'); break; }
        var gName0 = gp ? String(gp.value || '').replace(/\s+/g, ' ').trim().slice(0, 16) : '';
        var boxesN = document.querySelectorAll('#finAdmBody input[name="faNewCat"]');
        var fN = [];
        for (var bn = 0; bn < boxesN.length; bn++){
          if (!boxesN[bn].checked) continue;
          var oneN = { cat: boxesN[bn].value };
          var kwN = kwEl ? String(kwEl.value || '').replace(/\s+/g, ' ').trim() : '';
          if (kwN) oneN.kw = kwN;
          fN.push(oneN);
        }
        /* v40.33 — 분류를 하나도 안 골랐으면 이름·그룹으로 `적용 조건`을 자동으로 만든다. */
        if (!fN.length) fN = finAutoFilters(label0, gName0, '');
        var orderN = 900 + (finCatalog(state.faKind).length * 10);
        finFaBusy(true);
        saveFinishOver('add', { item: {
          kind: state.faKind, label: label0,
          g: gName0,
          mk: mkEl && mkEl.value === 'product' ? 'product' : 'palette',
          f: fN, order: orderN
        } }).then(function(){
          state.faAdd = null;
          finFaBusy(false);
          renderFinAdmin();
          if (state.tab === 'finish') render();
          toast('항목을 추가했어요');
        }).catch(function(err){ finFaBusy(false); toast((err && err.message) || '추가하지 못했어요'); renderFinAdmin(); });
        break;
      }
      /* v38.11 — 구역 슬롯 구성: ⋯ 메뉴 · 이름 바꾸기 · 삭제 · 추가 · 기본 복원 */
      case 'slot-menu': {
        var mk = (el.getAttribute('data-space') || '') + '.' + (el.getAttribute('data-item') || '');
        state.slotMenu = state.slotMenu === mk ? null : mk;
        state.fxMMenu = '';
        render();
        break;
      }
      case 'slot-rename': {
        var rsp = el.getAttribute('data-space') || '';
        var rit = el.getAttribute('data-item') || '';
        var rspDef = propSpaceOf(rsp);
        if (!rspDef || !state.canEdit) break;
        var pp = proposalOf(currentSite());
        var lay = ensureLayout(pp, rspDef);
        var cur = '';
        for (var li = 0; li < lay.length; li++) if (lay[li].k === rit) cur = lay[li].label;
        state.slotMenu = null;
        render();
        openAsk({ title: '항목 이름', note: '이 현장에서만 쓰는 이름입니다.', value: cur, max: 30 }).then(function(next){
          if (!next) return;
          if (!next.value){ toast('이름을 비울 수 없어요'); return; }
          for (var lj = 0; lj < lay.length; lj++) if (lay[lj].k === rit){ lay[lj].label = next.value.slice(0, 30); lay[lj].renamed = true; }
          pp.layout[rsp] = lay;
          saveProposal(pp, '이름을 바꿨어요');
          render();
        });
        break;
      }
      case 'slot-del': {
        var dsp = el.getAttribute('data-space') || '';
        var dit = el.getAttribute('data-item') || '';
        var dspDef = propSpaceOf(dsp);
        if (!dspDef || !state.canEdit) break;
        hhConfirm('이 항목을 목록에서 숨길까요?\n고른 자재와 공통 항목 연결은 그대로 남고, `기본 항목 복원`으로 다시 보입니다.', function(){
          var dp = proposalOf(currentSite());
          var dlay = ensureLayout(dp, dspDef);
          dp.layout[dsp] = dlay.filter(function(x){ return x.k !== dit; });
          /* v38.19 — 값은 지우지 않는다. 숨김 목록(itemOff)에만 적어 두었다가 복원 때 되돌린다. */
          if (!dp.itemOff || typeof dp.itemOff !== 'object') dp.itemOff = {};
          var offList = Array.isArray(dp.itemOff[dsp]) ? dp.itemOff[dsp].slice() : [];
          if (offList.indexOf(dit) < 0) offList.push(dit);
          dp.itemOff[dsp] = offList.slice(0, 24);
          state.slotMenu = null;
          saveProposal(dp, '항목을 숨겼어요 · 기본 항목 복원으로 되돌릴 수 있어요');
          render();
        });
        break;
      }
      case 'fin-add-slot': {
        var asp = el.getAttribute('data-space') || '';
        var aspDef = propSpaceOf(asp);
        if (!aspDef || !state.canEdit) break;
        var ap = proposalOf(currentSite());
        var alay = ensureLayout(ap, aspDef);
        if (alay.length >= 24){ toast('구역마다 항목은 24개까지예요'); break; }
        openAsk({ title: '항목 추가', note: '이 공간에만 들어가는 항목입니다. 종류도 함께 골라 주세요.', value: '', max: 30, kinds: true, type: 'palette' }).then(function(r){
          if (!r) return;
          if (!r.value){ toast('항목 이름을 넣어 주세요'); return; }
          var nk = 'cs' + Date.now().toString(36) + Math.floor(Math.random() * 100).toString(36);
          /* v40.33 — 지금 고른 종류(그룹)를 그대로 쓰고, 이름·종류로 연관 `적용 조건`을 자동으로 만든다.
             예: `몰딩/걸레받이` 종류에서 `기둥몰딩` 을 더하면 적용 조건 `몰딩` 이 걸린 채로 자재 고르기가 열린다. */
          var grp0 = String(state.finCat || '').replace(/\s+/g, ' ').trim();
          if (!grp0){
            var gs0 = finSpaceGroups(ap, aspDef);
            grp0 = gs0.length ? String(gs0[0].name || '').replace(/\s+/g, ' ').trim() : '';
          }
          if (grp0 === '직접 추가' || grp0 === '직접 입력') grp0 = '';
          var label0 = r.value.slice(0, 30);
          var autoF = finAutoFilters(label0, grp0, asp);
          var entry0 = { k: nk, label: label0, kind: r.type === 'product' ? 'product' : 'palette', custom: true };
          if (grp0) entry0.g = grp0;
          if (autoF.length) entry0.f = autoF;
          alay.push(entry0);
          ap.layout[asp] = alay;
          saveProposal(ap);
          state.finFocus = asp + '.' + nk;
          /* v39.75 — 공간 상세에서 더한 항목도 그 종류 묶음 안에 바로 보이게. */
          state.finCat = grp0 || '직접 추가';
          render();
          if (autoF.length) toast('적용 조건 ' + finLinkText(autoF) + '을 자동으로 걸었어요');
          openMatPicker({ mode: 'slot', space: asp, item: nk });
        });
        break;
      }
      case 'space-add': {
        if (!state.canEdit) break;
        var sao = document.getElementById('spaceAddOverlay');
        if (sao){ sao.hidden = false; document.body.classList.add('modal-open'); }
        break;
      }
      case 'space-add-close': {
        var sac = document.getElementById('spaceAddOverlay');
        if (sac){ sac.hidden = true; if (isModalClosed()) document.body.classList.remove('modal-open'); }
        break;
      }
      case 'space-add-tpl': {
        var tpl = el.getAttribute('data-tpl') || 'empty';
        var tplDef = SPACE_TEMPLATES[tpl] || SPACE_TEMPLATES.empty;
        var sa = document.getElementById('spaceAddOverlay');
        if (sa){ sa.hidden = true; if (isModalClosed()) document.body.classList.remove('modal-open'); }
        openAsk({ title: '공간 이름', note: '예: 신발장 · 폐기물 처리 · 다용도실', value: tplDef.ko, max: 20 }).then(function(nm){
          if (!nm) return;
          if (!nm.value){ toast('공간 이름을 넣어 주세요'); return; }
          var ap2 = proposalOf(currentSite());
          var sl = materializeSpaces(ap2);
          if (sl.length >= 16){ toast('공간은 16개까지예요'); return; }
          var nk2 = 'sp' + Date.now().toString(36) + Math.floor(Math.random() * 100).toString(36);
          sl.push({ k: nk2, ko: nm.value.slice(0, 20), en: tplDef.en, foot: tplDef.foot, template: tpl });
          ap2.spaces = sl;
          state.finSpace = nk2;
          /* v40.19 — 자재 선택 화면에서 추가했으면 그 새 공간을 바로 골라 둔다. */
          state.finPick = nk2;
          /* v39.74 — 공간 상세에서 추가했으면 그 새 공간을 바로 열어 준다. */
          if (state.finDetail){
            state.finDetail = nk2;
            state.finCat = ''; state.fxCatEdit = false; state.fxSpec = '';
          }
          saveProposal(ap2, '공간을 추가했어요');
          render();
        });
        break;
      }
      case 'space-menu': {
        var smk = el.getAttribute('data-space') || '';
        state.spaceMenu = state.spaceMenu === smk ? null : smk;
        state.slotMenu = null;
        render();
        break;
      }
      case 'space-up':
      case 'space-down': {
        var mvk = el.getAttribute('data-space') || '';
        var mvDir = el.getAttribute('data-act') === 'space-up' ? -1 : 1;
        var mp2 = proposalOf(currentSite());
        var ml2 = materializeSpaces(mp2).slice();
        var mi2 = -1;
        for (var mj = 0; mj < ml2.length; mj++) if (ml2[mj].k === mvk) mi2 = mj;
        if (mi2 < 0 || mi2 + mvDir < 0 || mi2 + mvDir >= ml2.length) break;
        var swap = ml2[mi2]; ml2[mi2] = ml2[mi2 + mvDir]; ml2[mi2 + mvDir] = swap;
        mp2.spaces = ml2;
        state.spaceMenu = null;
        saveProposal(mp2, '공간 순서를 바꿨어요');
        render();
        break;
      }
      case 'space-undo': {
        var up2 = proposalOf(currentSite());
        if (!up2._undoSpace || !up2._undoSpace.entry) { toast('되돌릴 공간이 없어요'); break; }
        var ul2 = materializeSpaces(up2).slice();
        ul2.push(up2._undoSpace.entry);
        up2.spaces = ul2;
        var us = up2._undoSpace.slots || {};
        up2.slots = up2.slots || {};
        for (var uk in us) if (has(us, uk)) up2.slots[uk] = us[uk];
        if (up2._undoSpace.layout) up2.layout[up2._undoSpace.entry.k] = up2._undoSpace.layout;
        if (up2._undoSpace.image) up2.images[up2._undoSpace.entry.k] = up2._undoSpace.image;
        if (up2._undoSpace.manual) up2.manual[up2._undoSpace.entry.k] = up2._undoSpace.manual;
        delete up2._undoSpace;
        state.spaceMenu = null;
        saveProposal(up2, '공간을 되돌렸어요');
        render();
        break;
      }
      case 'space-rename': {
        var rk = el.getAttribute('data-space') || '';
        var rp = proposalOf(currentSite());
        var rl = materializeSpaces(rp);
        var curKo = '';
        for (var ri = 0; ri < rl.length; ri++) if (rl[ri].k === rk) curKo = rl[ri].ko;
        state.spaceMenu = null;
        render();
        openAsk({ title: '공간 이름', value: curKo, max: 20 }).then(function(newKo){
          if (!newKo) return;
          if (!newKo.value){ toast('이름을 비울 수 없어요'); return; }
          for (var rj = 0; rj < rl.length; rj++) if (rl[rj].k === rk) rl[rj].ko = newKo.value.slice(0, 20);
          rp.spaces = rl;
          saveProposal(rp, '공간 이름을 바꿨어요');
          render();
        });
        break;
      }
      case 'space-del': {
        var dk = el.getAttribute('data-space') || '';
        var dsp2 = propSpaceOf(dk);
        if (!dsp2) break;
        var dp0 = proposalOf(currentSite());
        var nSel = 0;
        for (var sk0 in dp0.slots) if (dp0.slots[sk0] && String(sk0).indexOf(dk + '.') === 0) nSel++;
        hhConfirm('「' + dsp2.ko + '」 공간을 삭제하시겠습니까?\n' + (nSel ? '자재 ' + nSel + '개가 선택돼 있어요. 함께 지워집니다.\n' : '') + '지운 뒤 「삭제한 공간 되돌리기」로 한 번은 되살릴 수 있어요.', function(){
          var dp2 = proposalOf(currentSite());
          var dl2 = materializeSpaces(dp2);
          if (dl2.length <= 1){ toast('공간은 하나 이상 남겨 주세요'); return; }
          var keepEntry = null, keepSlots = {}, keepLayout = null, keepImage = null, keepManual = null;
          dl2.forEach(function(x){ if (x.k === dk) keepEntry = x; });
          for (var dk3 in dp2.slots) if (has(dp2.slots, dk3) && dk3.indexOf(dk + '.') === 0) keepSlots[dk3] = dp2.slots[dk3];
          if (dp2.layout && dp2.layout[dk]) keepLayout = dp2.layout[dk];
          if (dp2.images && dp2.images[dk]) keepImage = dp2.images[dk];
          if (dp2.manual && dp2.manual[dk]) keepManual = dp2.manual[dk];
          dp2._undoSpace = { entry: keepEntry, slots: keepSlots, layout: keepLayout, image: keepImage, manual: keepManual, at: Date.now() };
          dp2.spaces = dl2.filter(function(x){ return x.k !== dk; });
          for (var dk2 in dp2.slots) if (has(dp2.slots, dk2) && dk2.indexOf(dk + '.') === 0) delete dp2.slots[dk2];
          /* v38.18 — 지운 공간은 공통 항목의 적용 공간·연결에서도 뺀다. */
          if (dp2.common){
          if (Array.isArray(dp2.common.items)) dp2.common.items.forEach(function(it){
          if (Array.isArray(it.spaces)) it.spaces = it.spaces.filter(function(k){ return k !== dk; });
          });
          ['links', 'overrides'].forEach(function(mk2){
          if (!dp2.common[mk2]) return;
          for (var lk2 in dp2.common[mk2]) if (has(dp2.common[mk2], lk2) && lk2.indexOf(dk + '.') === 0) delete dp2.common[mk2][lk2];
          });
          }
          delete dp2.layout[dk];
          delete dp2.images[dk];
          delete dp2.manual[dk];
          if (state.finSpace === dk) state.finSpace = 'common';
          if (state.finPick === dk) state.finPick = '';
          if (typeof fxDetailClose === 'function') fxDetailClose();
          state.spaceMenu = null;
          saveProposal(dp2, '공간을 지웠어요');
          render();
        });
        break;
      }
      case 'fin-restore': {
        var gsp = el.getAttribute('data-space') || '';
        var gspDef = propSpaceOf(gsp);
        if (!gspDef || !state.canEdit) break;
        hhConfirm('이 구역을 기본 항목으로 되돌릴까요?\n추가·이름 변경한 항목 구성이 사라집니다(고른 자재는 남습니다).', function(){
          var gp = proposalOf(currentSite());
          delete gp.layout[gsp];
          /* v38.19 — 숨긴 항목도 함께 되돌린다. 고른 자재 값과 공통 연결은 건드리지 않는다. */
          if (gp.itemOff && gp.itemOff[gsp]) delete gp.itemOff[gsp];
          state.slotMenu = null;
          saveProposal(gp, '기본 항목으로 되돌렸어요');
          render();
        });
        break;
      }
      case 'prop-open-finish':
        state.tab = 'proposal';
        render();
        window.scrollTo({ top: 0 });
        break;
      case 'finish-open':
        state.tab = 'finish';
        render();
        window.scrollTo({ top: 0 });
        break;
      case 'all-close':
        closeAllSheet();
        break;
      case 'all-open':
        openAllSheet();
        break;
      case 'tab': {
        var wantTab = el.getAttribute('data-tab');
        var nextTab = (wantTab === 'finance' || wantTab === 'agenda' || wantTab === 'home' || wantTab === 'company'
          || wantTab === 'contacts' || wantTab === 'unpaid' || wantTab === 'materials' || wantTab === 'finish'
          || wantTab === 'proposal' || wantTab === 'team' || wantTab === 'sites' || wantTab === 'clients'
          || wantTab === 'send' || wantTab === 'estimate' || wantTab === 'samdo') ? wantTab : 'schedule';
        if (!state.canEdit || PARTNER_MODE || CLIENT_MODE) nextTab = 'schedule';
        var backToTasks = nextTab === 'schedule' && normSubTab(state.subTab) !== 'tasks';
        var wantFocus = el.getAttribute('data-focus') || '';
        if (nextTab === 'unpaid' && wantFocus) state.unpaidFocus = wantFocus === 'as' ? 'as' : 'due';
        if (state.tab !== nextTab || backToTasks || (nextTab === 'unpaid' && wantFocus)){
          state.tab = nextTab;
          if (nextTab === 'schedule') state.subTab = 'tasks';
          if (nextTab === 'team') state.teamReqKind = '';
          state.finEdit = null;
          state.confirmDelExpense = null;
          render();
          window.scrollTo({ top: 0 });
        }
        break;
      }
      /* ---- 전체일정 탭 ---- */
      case 'cal-nav': calNav(Number(el.getAttribute('data-dir')) || 0); break;
      case 'cal-today':
        state.calMonth = null;
        state.calSel = todayStr();
        renderView();
        break;
      case 'cal-view':
        state.calView = el.getAttribute('data-view') === 'week' ? 'week' : 'month';
        renderView();
        break;
      case 'cal-day': {
        var pickedDate = el.getAttribute('data-date');
        if (!pickedDate) break;
        state.calSel = pickedDate;
        renderView();
        break;
      }
      case 'agenda-site-chip': {
        var pick = el.getAttribute('data-site') || 'all';
        state.calSite = (pick === 'all' || state.sites.some(function(x){ return x.id === pick; })) ? pick : 'all';
        state.calSel = null;
        renderView();
        break;
      }
      case 'agenda-filter': {
        var agFilter = el.getAttribute('data-filter');
        state.siteFilter = (agFilter === 'active' || agFilter === 'done') ? agFilter : 'all';
        render();
        break;
      }
      case 'agenda-go':
        openAgendaTarget(el.getAttribute('data-site'), el.getAttribute('data-id'));
        break;
      case 'inline-edit': {
        if (!state.canEdit || PARTNER_MODE || CLIENT_MODE) break;
        var fld = el.getAttribute('data-field');
        if (['address', 'lobbyPin', 'doorPin', 'viewPin', 'manager'].indexOf(fld) < 0) break;
        state.inlineField = fld;
        inlineDraftClear();
        renderView();
        var fInput = document.querySelector('#view form[data-form="site-field"] input[name="value"], #view form[data-form="site-field"] input[name="managerName"]');
        if (fInput){
          try { fInput.focus(); fInput.setSelectionRange(fInput.value.length, fInput.value.length); } catch(e){}
        }
        break;
      }
      case 'inline-cancel':
        if (!state.inlineField) break;
        state.inlineField = null;
        inlineDraftClear();
        renderView();
        break;
      case 'addr-search':
        openAddrSearch(el);
        break;
      case 'addr-close':
        closeAddrSearch();
        break;
      case 'view-toggle':
        setViewMode(viewModeIsPc() ? 'mobile' : 'pc');
        break;
      case 'set-view':
        setViewMode(el.getAttribute('data-view'));
        break;
      case 'settings-open':
        openSettings();
        break;
      case 'settings-close':
        closeSettings();
        break;
      case 'mail-open':
        openMailSheet();
        break;
      case 'mail-close':
        closeMailSheet();
        break;
      case 'home-tile-reset':
        if (typeof clearHomeTileOrder === 'function') clearHomeTileOrder();
        break;
      /* v39.80 — 자주 보낸 사람 칩: 탭하면 받는 사람 칸에 채우고, × 로 목록에서 지운다. */
      case 'mail-frec': {
        var mfEm = el.getAttribute('data-mail') || '';
        var mfIn = document.getElementById('mailTo');
        if (mfIn && mfEm){ mfIn.value = mfEm; try { mfIn.focus(); } catch(e){} }
        break;
      }
      case 'mail-frec-del': {
        if (typeof mailFrecForget === 'function') mailFrecForget(el.getAttribute('data-mail') || '');
        break;
      }
      case 'mail-kind':
        state.mailKind = el.getAttribute('data-kind') || 'schedule';
        renderMailSheet();
        break;
      case 'mail-copy':
        copyMailBody();
        break;
      case 'mail-go':
        openMailApp();
        break;
      case 'open-materials-from-settings':
        if (typeof closeModalForNav === 'function') closeModalForNav('settingsOverlay');
        closeSettings();
        state.tab = 'materials';
        render();
        window.scrollTo({ top: 0 });
        break;
      case 'open-worker-contacts':
        openWorkerContactsPicker(el);
        break;
      case 'pick-contact-worker':
        applyContactWorker(el);
        break;
      case 'open-supplier-contacts':
        openWorkerContactsPicker(el, 'material');
        break;
      case 'pick-contact-supplier':
        applySupplierContact(el);
        break;
      case 'company-period':
        state.companyPeriod = el.getAttribute('data-period') || 'all';
        render();
        break;
      case 'company-year':
        state.companyYear = (state.companyYear || new Date().getFullYear()) + Number(el.getAttribute('data-dir') || 0);
        if (state.companyPeriod === 'all') state.companyPeriod = 'year';
        render();
        break;
      case 'company-toggle-all': {
        var curYear = state.companyYear || new Date().getFullYear();
        var curPeriod = state.companyPeriod || 'all';
        var range = typeof companyPeriodRange === 'function' ? companyPeriodRange(curYear, curPeriod) : null;
        var pSites = state.sites.filter(function(s){ return typeof siteMatchesPeriod === 'function' ? siteMatchesPeriod(s, range) : true; });
        if (!state.companyUnchecked) state.companyUnchecked = {};
        var allOn = pSites.length > 0 && pSites.every(function(s){ return !state.companyUnchecked[s.id]; });
        for (var ci = 0; ci < pSites.length; ci++){
          if (allOn) state.companyUnchecked[pSites[ci].id] = 1;
          else delete state.companyUnchecked[pSites[ci].id];
        }
        render();
        break;
      }
      case 'tabbar-print-open':
        if (typeof promptPrintSite === 'function') promptPrintSite();
        else if (typeof openTabPrintPrompt === 'function') openTabPrintPrompt();
        break;
      case 'tabbar-print-close':
        var tpv = document.getElementById('tabPrintOverlay');
        if (tpv) tpv.hidden = true;
        break;
      case 'worker-contacts-close':
        var wcv = document.getElementById('workerContactsOverlay');
        if (wcv) wcv.hidden = true;
        break;
      case 'tabbar-do-pdf':
        if (typeof closeModalForNav === 'function') closeModalForNav('tabPrintOverlay');
        else { var tpv1 = document.getElementById('tabPrintOverlay'); if (tpv1) tpv1.hidden = true; }
        if (!homeLeaveToSchedule()) break;
        savePagePdf();
        break;
      case 'tabbar-do-print':
        if (typeof closeModalForNav === 'function') closeModalForNav('tabPrintOverlay');
        else { var tpv2 = document.getElementById('tabPrintOverlay'); if (tpv2) tpv2.hidden = true; }
        if (!homeLeaveToSchedule()) break;
        openPrintPreview();
        break;
      case 'print':
        closeOptFab();
        if (!homeLeaveToSchedule()) break;
        openPrintPreview();
        break;
      case 'print-2m':
        closeOptFab();
        if (!homeLeaveToSchedule()) break;
        openPrintPreview({ months: 2 });
        break;
      case 'pdf-save':
        closeOptFab();
        if (!homeLeaveToSchedule()) break;
        savePagePdf();
        break;
      case 'opt-toggle':
        toggleOptFab();
        break;
      case 'opt-close':
        closeOptFab();
        closeMenuFab();
        break;
      case 'menu-toggle':
        toggleMenuFab();
        break;
      case 'menu-close':
        closeMenuFab();
        break;
      case 'pv-close':
        closePrintPreview();
        break;
      case 'pv-months':
        pvSetMonths(Number(el.getAttribute('data-months')));
        break;
      case 'pv-zoom':
        pvZoomStep(el.getAttribute('data-step'));
        break;
      case 'pv-pdf':
        pvSavePdf();
        break;
      case 'pv-print':
        pvDoPrint();
        break;
      case 'subtab':
        if (!state.canEdit || PARTNER_MODE) break;
        var nextSub = normSubTab(el.getAttribute('data-sub'));
        /* 추가공사는 현장마다 따로다 — 바로 들어가지 않고 현장을 먼저 고르게 한다. */
        if (nextSub === 'changes' && openSitePick()) break;
        if (state.tab !== 'schedule' || state.subTab !== nextSub){
          state.tab = 'schedule';
          state.subTab = nextSub;
          if (nextSub !== 'as') state.asForm = false;
          state.confirmDeleteDoc = null;
          state.finEdit = null;
          state.confirmDelExpense = null;
          render();
          window.scrollTo({ top: 0 });
        }
        break;
      /* 고객 화면 — 공정표 · 입금일정 · 하자접수 */
      case 'site-pick': {
        var spId = el.getAttribute('data-id') || '';
        if (!spId) break;
        selectSite(spId);
        state.tab = 'schedule';
        state.subTab = 'changes';
        closeSitePick();
        render();
        window.scrollTo({ top: 0 });
        break;
      }
      /* v39.80 — 카드를 누르면 체크, 체크된 카드를 한 번 더 누르거나 `선택 완료`를 누르면 바로 들어간다. */
      case 'site-pick-card': {
        var spCardId = el.getAttribute('data-id') || '';
        if (!spCardId) break;
        if (spkSel('site') === spCardId){
          selectSite(spCardId);
          state.tab = 'schedule';
          state.subTab = 'changes';
          closeSitePick();
          render();
          window.scrollTo({ top: 0 });
          break;
        }
        spkSetSel('site', spCardId);
        var spBox = document.getElementById('sitePickList');
        if (spBox) spBox.innerHTML = sitePickHTML();
        var spGo = document.querySelector('#sitePickOverlay .spk-go');
        if (spGo) spGo.disabled = false;
        break;
      }
      case 'site-pick-go': {
        var spGoId = spkSel('site') || state.currentId || '';
        if (!spGoId) break;
        selectSite(spGoId);
        state.tab = 'schedule';
        state.subTab = 'changes';
        closeSitePick();
        render();
        window.scrollTo({ top: 0 });
        break;
      }
      case 'site-pick-new': {
        spkSetSel('site', '');
        closeSitePick();
        openSiteModal(null);
        break;
      }
      case 'site-pick-close':
        closeSitePick();
        break;
      case 'ctab': {
        if (state.canEdit || PARTNER_MODE) break;
        var wantC = el.getAttribute('data-ctab');
        var nextC = (wantC === 'pay' || wantC === 'as') ? wantC : 'tasks';
        if (state.clientTab !== nextC){
          state.clientTab = nextC;
          /* 탭 독(#modetabs)의 선택 표시도 함께 바뀌어야 한다. */
          renderTabs();
          renderView();
        }
        break;
      }
      /* 현장 공통정보 접기/펼치기 (관리자) */
      case 'si-toggle': {
        state.siOpen = !state.siOpen;
        var card = document.querySelector('#view .sicard');
        if (card){
          card.classList.toggle('collapsed', !state.siOpen);
          el.setAttribute('aria-expanded', state.siOpen ? 'true' : 'false');
          var label = el.querySelector('.t');
          if (label) label.innerHTML = (state.siOpen ? '접기' : '펼치기') + '<span class="cv" aria-hidden="true">▾</span>';
        }
        break;
      }
      case 'pick-vendor': {
        var vForm = el.closest ? el.closest('form[data-form="partner"]') : null;
        if (!vForm) break;
        var vName = el.getAttribute('data-name') || '';
        if (vName && vForm.elements.workerName) vForm.elements.workerName.value = vName;
        break;
      }
      case 'task-cols':
        setTaskCols(el.getAttribute('data-cols'));
        break;
      /* v39.84 — 공정표 보기 전환: 간트보기(카드·막대) ↔ 일정표(테이블) */
      case 'task-view':
        setTaskViewMode(el.getAttribute('data-view') || 'table');
        break;
      case 'task-same-day':
        applySameDayTask(el);
        break;
      /* v40.19 — 공정표 한 화면의 기간표 전환: 주간표(2주) ↔ 월간표(이번 달) */
      case 'ptx-mode':
        state.ptxMode = el.getAttribute('data-mode') === 'month' ? 'month' : 'week';
        state.ptxShift = 0;
        render();
        break;
      /* v40.57 — 달력 이동: ‹ 이전 · 오늘 · 다음 › — 창을 다시 그리지 않고 달력만 옆으로 넘긴다. */
      case 'ptx-shift': {
        var pdir = Number(el.getAttribute('data-dir')) || 0;
        var psc = document.querySelector('.ptx-tlscroll');
        var px = document.querySelector('.ptx-x');
        if (!psc || !px) break;
        var pcw = parseFloat(getComputedStyle(px).getPropertyValue('--colw')) || 34;
        if (pdir === 0){
          var pt = Number(px.getAttribute('data-today-idx'));
          if (!(pt >= 0)) break;
          psc.scrollTo({ left: Math.max(0, pt * pcw - psc.clientWidth / 3), behavior: 'smooth' });
        } else {
          psc.scrollBy({ left: pdir * pcw * 14, behavior: 'smooth' });
        }
        break;
      }
      case 'ed-dur':
        edSetDuration(el, el.getAttribute('data-days'));
        break;
      case 'pick-task-name': {
        var tnForm = el.closest ? el.closest('form[data-form="task"]') : null;
        if (!tnForm || !tnForm.elements.name) break;
        tnForm.elements.name.value = el.getAttribute('data-name') || '';
        var tnChips = tnForm.querySelectorAll('.ed-chip[data-act="pick-task-name"]');
        for (var tc = 0; tc < tnChips.length; tc++) tnChips[tc].classList.toggle('on', tnChips[tc] === el);
        break;
      }
      case 'task-copy': copyTask(id, false); break;
      case 'reschedule-today': rescheduleTask(id); break;
      case 'task-quick-add': quickAddTask(el.getAttribute('data-name')); break;
      case 'edcal-day':
        edCalPick(el);
        break;
      case 'edcal-nav':
        edCalNav(el);
        break;
      case 'worker-restore-all':
        restoreWorkerPresets();
        break;
      case 'cf-open':
        openContractFill();
        break;
      case 'cf-close':
        closeContractFill();
        break;
      case 'cf-pick':
        cfPickFiles();
        break;
      case 'cf-recent':
        cfParseRecent();
        break;
      case 'cf-retry': {
        var cfRetry = cfState();
        cfRetry.stage = 'idle'; cfRetry.result = null; cfRetry.error = ''; cfRetry.busy = false;
        renderContractFill();
        break;
      }
      case 'cf-apply':
        cfApply();
        break;
      case 'cf-open-settings':
        closeContractFill();
        openSettings();
        break;
      case 'cf-save-key':
        saveAiKey();
        break;
      case 'cf-clear-key':
        clearAiKey();
        break;
      case 'pay-extra-add': {
        if (!state.canEdit) break;
        var addForm = document.querySelector('form[data-form="payments"]');
        var addSite = currentSite();
        if (!addForm || !addSite) break;
        var payNow = readPaymentsForm(addForm);
        if (payNow.extraInterims.length >= MAX_EXTRA_INTERIMS){ toast('중도금은 최대 ' + (MAX_EXTRA_INTERIMS + 1) + '차까지 넣을 수 있어요'); break; }
        payNow.extraInterims.push({ id: '', amount: 0, date: '', paid: false, memo: '' });
        addSite.payments = payNow;
        renderView();
        var addNew = document.querySelector('form[data-form="payments"]');
        if (addNew) savePaymentsForm(addNew, false);
        break;
      }
      case 'pay-extra-del': {
        if (!state.canEdit) break;
        var delForm = document.querySelector('form[data-form="payments"]');
        var delSite = currentSite();
        if (!delForm || !delSite) break;
        var idx = Number(el.getAttribute('data-idx'));
        if (!isFinite(idx) || idx < 0) break;
        var pay2 = readPaymentsForm(delForm);
        pay2.extraInterims.splice(idx, 1);
        delSite.payments = pay2;
        renderView();
        var delNew = document.querySelector('form[data-form="payments"]');
        if (delNew) savePaymentsForm(delNew, false);
        toast('중도금 차수를 지웠어요');
        break;
      }
      /* v39.69 — 입금 안내: 카톡(Web Share, 없으면 복사) · 문자(sms:) */
      case 'pay-kakao': {
        var pkSite = currentSite();
        if (!state.canEdit || !pkSite) break;
        var pkKey = el.getAttribute('data-key') || '';
        var pkRow = typeof payRowOf === 'function' ? payRowOf(pkSite, pkKey) : null;
        if (!pkRow) break;
        if (!(Number(pkRow.item && pkRow.item.amount) > 0)){ toast('먼저 금액을 입력해 주세요'); break; }
        var pkText = payGuideText(pkSite, pkKey);
        if (!pkText) break;
        var pkTitle = '[' + BRAND.name + '] ' + (pkSite.name || '') + ' ' + pkRow.label;
        if (!state.companyBank || !bankLineText(state.companyBank)) toast('회사 입금 계좌가 비어 있어요 · 설정에서 넣으면 자동으로 들어갑니다', null, 4200);
        var pkCopied = function(){ toast('안내 문구를 복사했어요 · 카톡 대화방에 붙여넣어 주세요', null, 4600); };
        if (navigator.share){
          navigator.share({ title: pkTitle, text: pkText }).catch(function(err){
            if (err && err.name === 'AbortError') return;
            if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(pkText).then(pkCopied).catch(function(){ openShareSheet(pkText, pkTitle); });
            else openShareSheet(pkText, pkTitle);
          });
        } else if (navigator.clipboard && navigator.clipboard.writeText){
          navigator.clipboard.writeText(pkText).then(pkCopied).catch(function(){ openShareSheet(pkText, pkTitle); });
        } else {
          openShareSheet(pkText, pkTitle);
        }
        break;
      }
      case 'pay-sms': {
        var psSite = currentSite();
        if (!state.canEdit || !psSite) break;
        var psKey = el.getAttribute('data-key') || '';
        var psRow = typeof payRowOf === 'function' ? payRowOf(psSite, psKey) : null;
        if (!psRow) break;
        if (!(Number(psRow.item && psRow.item.amount) > 0)){ toast('먼저 금액을 입력해 주세요'); break; }
        var psText = payGuideText(psSite, psKey);
        var psDigits = String(psSite.clientPhone || '').replace(/[^0-9]/g, '');
        var psGo = function(digits){ window.location.href = smsHref([digits], psText); };
        if (psDigits.length >= 9){ psGo(psDigits); break; }
        openAsk({ title: '문자 보낼 번호', note: '고객 연락처가 비어 있어요. 입력한 번호로 이번 안내 문자만 갑니다.', value: '', max: 20 }).then(function(r){
          var d = r && r.value ? String(r.value).replace(/[^0-9]/g, '') : '';
          if (!d) return;
          if (d.length < 9){ toast('번호를 확인해 주세요', 'err'); return; }
          psGo(d);
        });
        break;
      }
      case 'exp-add':
        if (!state.canEdit) break;
        state.finEdit = 'new';
        state.finProof = PROOF_ORDER.indexOf(el.getAttribute('data-proof')) >= 0 ? el.getAttribute('data-proof') : 'tax';
        clearExpFiles();
        state.expReceipts = [];
        state.confirmDelExpense = null;
        state.expFocus = true;
        render();
        if (state.expSheetOpen && typeof scrollExpenseFormIntoView === 'function') scrollExpenseFormIntoView();
        break;
      case 'exp-edit':
        if (!state.canEdit || !id) break;
        state.finEdit = id;
        state.finProof = null;
        clearExpFiles();
        var expEditSite = currentSite();
        var expEditList = (expEditSite && expEditSite.finance && expEditSite.finance.expenses) || [];
        var expEdited = null;
        for (var ee = 0; ee < expEditList.length; ee++) if (expEditList[ee].id === id){ expEdited = expEditList[ee]; break; }
        state.expReceipts = expEdited && Array.isArray(expEdited.receipts) ? expEdited.receipts.slice(0, 5) : [];
        state.confirmDelExpense = null;
        state.expFocus = true;
        render();
        if (state.expSheetOpen && typeof scrollExpenseFormIntoView === 'function') scrollExpenseFormIntoView();
        break;
      case 'exp-cancel':
        state.finEdit = null;
        state.finProof = null;
        clearExpFiles();
        state.expReceipts = [];
        render();
        break;
      case 'exp-receipt-pick': {
        var erIn = document.getElementById('expReceiptInput');
        if (erIn){ erIn.value = ''; erIn.click(); }
        break;
      }
      case 'exp-receipt-del': {
        var erIdx = Number(el.getAttribute('data-i'));
        if (isFinite(erIdx) && erIdx >= 0) state.expReceipts.splice(erIdx, 1);
        refreshExpReceipts();
        break;
      }
      case 'exp-file-del': {
        var efIdx = Number(el.getAttribute('data-i'));
        if (isFinite(efIdx) && efIdx >= 0 && state.expFiles[efIdx]){
          try { URL.revokeObjectURL(state.expFiles[efIdx].url); } catch(e){}
          state.expFiles.splice(efIdx, 1);
        }
        refreshExpReceipts();
        break;
      }
      case 'exp-receipt-view':
        openAsPhoto(el.getAttribute('data-photo'), el.getAttribute('data-name') || '영수증');
        break;
      case 'exp-del-ask':
        state.confirmDelExpense = id;
        render();
        break;
      case 'exp-del-cancel':
        state.confirmDelExpense = null;
        render();
        break;
      case 'exp-del-confirm': deleteExpense(id); break;
      /* v39.69 — 세금계산서 수취 확인 ↔ 미수취 한 번에 */
      case 'exp-tax-toggle': {
        if (!state.canEdit || !id) break;
        var txSite = currentSite();
        var txList = (txSite && txSite.finance && txSite.finance.expenses) || [];
        var txE = null;
        for (var txI = 0; txI < txList.length; txI++) if (txList[txI].id === id){ txE = txList[txI]; break; }
        if (!txE || txE.proofType !== 'tax') break;
        var txNext = txE.taxStatus === 'received' ? 'pending' : 'received';
        apiPost({ action: 'update-expense', siteId: txSite.id, expense: {
          id: txE.id, date: txE.date, category: txE.category, vendor: txE.vendor,
          proofType: txE.proofType, amountInput: txE.amountInput, vatIncluded: txE.vatIncluded === true,
          memo: txE.memo, receipts: txE.receipts || [], taxStatus: txNext, asRequestId: txE.asRequestId || ''
        } }).then(function(body){
          if (!body || body.ok === false) throw new Error((body && body.error) || '바꾸지 못했어요');
          applyServerState(body);
          render();
          toast(txNext === 'received' ? '세금계산서 수취 확인으로 바꿨어요' : '미수취로 돌렸어요');
        }).catch(function(err){ toast((err && err.message) || '바꾸지 못했어요', 'err', 4000); });
        break;
      }
      /* v39.69 — AS 보수 비용 저장 → 그 현장 손익 지출에 [AS 보수]로 반영 */
      case 'as-cost-save': {
        if (!state.canEdit || state.asCostBusy) break;
        var cSite = currentSite();
        if (!cSite) break;
        var portal = document.getElementById('asNotifyPortal');
        var cIn = portal ? portal.querySelector('.as-cost-in') : null;
        var cVendor = portal ? portal.querySelector('.as-cost-vendor') : null;
        var cMemo = portal ? portal.querySelector('.as-cost-memo') : null;
        var cCost = cIn ? moneyValue(cIn.value) : 0;
        var cBtn = el, cPrev = cBtn.textContent;
        state.asCostBusy = true;
        cBtn.disabled = true;
        cBtn.textContent = '저장 중…';
        apiPost({ action: 'update-as-request', siteId: cSite.id, requestId: id,
          repairCost: cCost, repairVendor: cVendor ? cVendor.value.trim().slice(0, 40) : '',
          repairMemo: cMemo ? cMemo.value.trim().slice(0, 200) : ''
        }).then(function(body){
          if (!body || body.ok === false) throw new Error((body && body.error) || '저장하지 못했어요');
          applyServerState(body);
          render();
          toast(cCost > 0 ? '보수 비용 ' + moneyText(cCost) + '원을 저장했어요 · 손익 지출에 [AS 보수]로 들어갑니다'
            : '보수 비용을 비웠어요 · 손익 지출에서도 뺐습니다');
        }).catch(function(err){
          toast((err && err.message) || '보수 비용을 저장하지 못했어요', 'err', 4200);
        }).then(function(){
          state.asCostBusy = false;
          if (cBtn.isConnected){ cBtn.disabled = false; cBtn.textContent = cPrev; }
        });
        break;
      }
      /* v39.70 — AS 항목 지출의 `AS 상세` → AS 탭을 열고 그 접수 창을 띄운다
         (보수 비용 수정·0원 처리는 AS 상세에서). */
      case 'fin-as-open': {
        var faId = el.getAttribute('data-as') || '';
        if (!currentSite()) break;
        /* v39.76 — 지출관리 팝업에서 누른 경우 창을 먼저 닫고 AS 탭으로 간다. */
        if (state.expSheetOpen && typeof closeExpenseSheet === 'function') closeExpenseSheet();
        state.tab = 'schedule';
        state.subTab = 'as';
        state.asFilter = 'all';
        state.asOpenId = faId || null;
        state.finEdit = null;
        state.confirmDelExpense = null;
        render();
        window.scrollTo({ top: 0 });
        break;
      }
      case 'fin-csv': exportFinanceCsv(); break;
      case 'contract-reset': saveContractTotal(''); break;
      case 'login': openLogin(); break;
      case 'logout': logout(); break;
      case 'new-site': openSiteModal(null); break;
      case 'site-wiz-prev': {
        var f0 = document.getElementById('siteForm');
        var cur0 = Number(f0 && f0.getAttribute('data-wiz-step') || 1);
        if (typeof setSiteWizStep === 'function') setSiteWizStep(Math.max(1, cur0 - 1));
        break;
      }
      case 'site-wiz-next': {
        var f1 = document.getElementById('siteForm');
        var cur1 = Number(f1 && f1.getAttribute('data-wiz-step') || 1);
        if (cur1 === 1 && f1 && !String(f1.elements.name.value || '').trim()){
          var se = document.getElementById('siteErr');
          if (se){ se.textContent = '아파트 · 건물명을 먼저 입력해 주세요.'; se.hidden = false; }
          f1.elements.name.focus();
          break;
        }
        if (typeof setSiteWizStep === 'function') setSiteWizStep(Math.min(4, cur1 + 1));
        break;
      }
      case 'site-cover-pick': {
        var sf = document.getElementById('siteForm');
        var sid = sf && sf.elements.id ? sf.elements.id.value : '';
        state.coverTargetSiteId = sid || '__new__';
        if (typeof openProposalImageSheet === 'function') openProposalImageSheet('__home_hero');
        break;
      }
      case 'pick-site-cover': {
        e.stopPropagation();
        state.coverTargetSiteId = id || '';
        if (typeof openProposalImageSheet === 'function') openProposalImageSheet('__home_hero');
        break;
      }
      case 'contact-cert-pick': {
        var cinp = document.getElementById('contactCertInput');
        if (cinp){ cinp.value = ''; cinp.click(); }
        break;
      }
      case 'contact-cert-clear': {
        state.contactDraftCert = null;
        render();
        break;
      }
      case 'contact-cert-preview': {
        if (state.contactDraftCert && state.contactDraftCert.id && typeof openContractDocById === 'function'){
          openContractDocById(state.contactDraftCert);
        }
        break;
      }
      case 'contact-cert-open': {
        var ct = typeof contactById === 'function' ? contactById(id) : null;
        if (ct && ct.bizCert && ct.bizCert.id && typeof openContractDocById === 'function'){
          openContractDocById(ct.bizCert);
        }
        break;
      }
      case 'submit-site': submitSite(document.getElementById('siteForm')); break;
      case 'hm-open-site':
        /* v38.49 — 홈의 프로젝트 카드/현장 칩: 그 현장을 골라 공정표 첫 화면으로 바로 들어간다. */
        if (id && state.sites.some(function(x){ return x.id === id; })){
          selectSite(id);
          state.tab = 'schedule';
          state.subTab = 'tasks';
          render();
          window.scrollTo({ top: 0 });
        }
        break;
      case 'open-site':
        if (id){
          /* 전체일정에서 현장을 고르면 그 현장의 공정표로, 회사 관리에서는 그 현장 손익정산으로. */
          if (state.tab === 'agenda') state.tab = 'schedule';
          else if (state.tab === 'company') state.tab = 'finance';
          selectSite(id);
        }
        break;
      case 'home-subgrp':
        openHomeGroupModal(el.getAttribute('data-grp') || '');
        break;
      case 'home-subgrp-close':
        closeHomeGroupModal();
        break;
      case 'home-notice':
        openHomeNotice();
        break;
      case 'home-notice-close':
        closeHomeNotice();
        break;
      /* v39.68 — 공지 창의 `오늘 시작/마감`·`최근 변경` 줄 → 그 현장 공정표로.
         (지연·미수금·AS는 `확인 필요`·`AS 접수` 지표 칸이 맡는다) */
      case 'home-notice-task': {
        var npSite = el.getAttribute('data-site') || '';
        var npTask = el.getAttribute('data-task') || '';
        if (typeof closeModalForNav === 'function') closeModalForNav('homeNoticeOverlay');
        else closeHomeNotice();
        if (npSite){
          selectSite(npSite);
          state.tab = 'schedule';
          state.subTab = 'tasks';
          if (npTask) state.filter = 'all';
          render();
          /* v39.69 — 공정 줄이면 그 공정 카드로 부드럽게 내려가 잠깐 강조한다. */
          if (npTask && typeof focusTaskCardSoon === 'function') setTimeout(function(){ focusTaskCardSoon(npTask); }, 60);
          else window.scrollTo({ top: 0 });
        }
        break;
      }
      /* v39.67 — `오늘의 업무 현황` 4지표 → 각자 팝업 · 항목 이동 · 하단 버튼. */
      case 'home-stat':
        openHomeStat(el.getAttribute('data-kind') || '');
        break;
      case 'home-stat-close':
        closeHomeStat();
        break;
      /* v39.84 — 진행 현황 상태 칩(전체/진행 중/완료/예정) — 카드만 다시 그린다. */
      case 'hp-chip':
        state.hpFilter = el.getAttribute('data-f') || 'all';
        renderHpBody();
        break;
      case 'home-stat-row': {
        var hsKind = el.getAttribute('data-kind') || '';
        var hsSite = el.getAttribute('data-site') || '';
        var hsAs = el.getAttribute('data-as') || '';
        var hsTask = el.getAttribute('data-task') || '';
        if (hsSite) selectSite(hsSite);
        if (hsKind === 'as' && hsAs){
          state.tab = 'schedule';
          state.subTab = 'as';
          state.asFilter = 'open';
          state.asForm = false;
          state.asAskPrompt = false;
          state.asOpenId = hsAs;
        } else if (hsSite){
          state.tab = 'schedule';
          /* v39.68 — 확인 필요의 미수금 줄은 그 현장 입금일정으로 바로 간다. */
          state.subTab = (hsKind === 'check' && el.getAttribute('data-pay') === '1') ? 'payment' : 'tasks';
          /* v39.69 — 공정 줄은 목록 필터를 풀어 그 공정이 반드시 보이게 한다. */
          if (hsTask) state.filter = 'all';
        }
        if (typeof closeModalForNav === 'function') closeModalForNav('homeStatOverlay');
        else closeHomeStat();
        render();
        /* v39.69 — 그 공정 카드로 부드럽게 내려가 잠깐 테두리를 강조한다. */
        if (hsTask && typeof focusTaskCardSoon === 'function') setTimeout(function(){ focusTaskCardSoon(hsTask); }, 60);
        else window.scrollTo({ top: 0 });
        break;
      }
      case 'home-stat-go':
        if (typeof closeModalForNav === 'function') closeModalForNav('homeStatOverlay');
        else closeHomeStat();
        homeStatGo(el.getAttribute('data-kind') || '');
        break;
      case 'home-site-pick-sel': {
        var hsId = el.getAttribute('data-id') || '';
        if (!hsId) break;
        /* v39.99 — 카드를 한 번 누르면 바로 그 현장으로 들어간다(예전: 체크 → `선택 완료` 두 번).
           `선택 완료` 버튼은 미리 체크된 현장(지금 현장)으로 바로 가는 용도로 남겨 둔다. */
        applyHomePick(hsId);
        break;
      }
      case 'home-site-pick-go': {
        applyHomePick(el.getAttribute('data-id') || spkSel('home') || state.currentId || '');
        break;
      }
      case 'home-site-pick-close':
        closeHomeSitePicker();
        break;
      /* v39.95 — 하단 ＋ (빠른 추가) · 더보기 메뉴 */
      case 'quick-expense': openExpPickSheet(); break;
      case 'quick-as': quickPick({ 'data-act': 'subtab', 'data-sub': 'as', 'data-as-form': '1' }, 'AS 접수'); break;
      case 'quick-task':
        if (state.sites.length === 1){ selectSite(state.sites[0].id); addTask(); break; }
        if (state.sites.length > 1){ openHomeSitePicker(null, { onPick: function(){ addTask(); } }); break; }
        openSiteModal(null);
        break;
      case 'quick-team':
        teamOpen();
        setTimeout(function(){ teamOpenEvent('', todayStr()); }, 60);
        break;
      case 'quick-newsite': openSiteModal(null); break;
      /* v40.07 — ＋ 큰 버튼 팝업: 지금 현장으로 바로(현장이 없으면 예전처럼 고르기) */
      case 'qk-site':
        if (state.sites && state.sites.length && typeof openHomeSitePicker === 'function'){
          openHomeSitePicker(null, { title: '현장 선택', sub: '추가할 현장을 골라 주세요.', onPick: function(){ setTimeout(function(){ openAllSheet('quick'); }, 60); } });
        } else openSiteModal(null);
        break;
      case 'qk-task': {
        var qcs = currentSite();
        if (qcs){ addTask(); break; }
        if (state.sites.length === 1){ selectSite(state.sites[0].id); addTask(); break; }
        if (state.sites.length > 1){ openHomeSitePicker(null, { onPick: function(){ addTask(); } }); break; }
        openSiteModal(null);
        break;
      }
      case 'qk-go': {
        var qgs = currentSite();
        var qattrs = { 'data-act': el.getAttribute('data-go') || '' };
        ['data-sub', 'data-tab', 'data-scope', 'data-as-form'].forEach(function(k){ var v = el.getAttribute(k); if (v) qattrs[k] = v; });
        if (!qgs){ quickPick(qattrs, el.textContent.trim()); break; }
        var qg = document.createElement('button');
        for (var qk in qattrs) qg.setAttribute(qk, qattrs[qk]);
        pendingHomePickTile = qg;
        pickerCtx = null;
        applyHomePick(qgs.id);
        break;
      }
      case 'quick-print': promptPrintSite(); break;
      case 'quick-share': quickPick({ 'data-act': 'share-site' }, '고객발송'); break;
      case 'quick-partner': quickPick({ 'data-act': 'copy-partner-link' }, '시공자발송'); break;
      case 'win-screen-pick': openAllSheet('screens'); break;
      case 'win-screen-go': {
        /* v39.99 — 지금 현장 그대로, 홈 메뉴 타일과 같은 길(applyHomePick)로 그 화면을 연다. */
        var wgId = state.currentId || (currentSite() || {}).id || '';
        if (!wgId) break;
        var wg = document.createElement('button');
        wg.setAttribute('data-act', el.getAttribute('data-go') || '');
        ['data-sub', 'data-tab', 'data-scope'].forEach(function(k){ var v = el.getAttribute(k); if (v) wg.setAttribute(k, v); });
        pendingHomePickTile = wg;
        pickerCtx = null;
        applyHomePick(wgId);
        break;
      }
      case 'win-site-pick': {
        /* 창 머리의 현장 이름 — 지금 화면(공정표의 AS·입금 같은 하위 화면 포함)은 그대로 두고 현장만 바꾼다. */
        var wsTab = state.tab, wsSub = state.subTab;
        openHomeSitePicker(null, { onPick: function(){
          state.tab = wsTab;
          state.subTab = wsSub;
          render();
          window.scrollTo({ top: 0 });
        } });
        break;
      }
      case 'home-site-pick-new':
        pendingHomePickTile = null;
        spkSetSel('home', '');
        if (typeof closeModalForNav === 'function') closeModalForNav('homeSitePickOverlay');
        else closeHomeSitePicker();
        openSiteModal(null);
        break;
      case 'edit-site': openSiteModal(currentSite() || state.sites[0] || null); break;
      case 'pick-site-in-modal': {
        var pid = el.getAttribute('data-id') || '';
        if (pid){
          selectSite(pid);
          openSiteModal(currentSite());
        }
        break;
      }
      case 'ask-del-site': {
        state.editingTask = null;
        state.confirmDeleteTask = null;
        /* `현장정보`(수정) 창에서 눌렀으면 그 창을 닫고 삭제 확인만 띄운다. */
        var siteOv = document.getElementById('overlay');
        if (siteOv && !siteOv.hidden) closeModal();
        openDelSite();
        break;
      }
      case 'cancel-del-site': closeDelSite(); break;
      case 'confirm-del-site': deleteSite(); break;
      case 'zip-backup':
        state.zipFromDelete = !(document.getElementById('delOverlay') || { hidden: true }).hidden;
        closeDelSite();
        backupSiteZip();
        break;
      case 'jump-sec': jumpToSection(el.getAttribute('data-target')); break;
      case 'backup-all': backupAllZip(); break;
      case 'restore-backup':
        var rf = document.getElementById('restoreFile');
        if (rf){ rf.value = ''; rf.click(); }
        break;
      case 'chg-add':
        if (!state.canEdit || PARTNER_MODE || CLIENT_MODE) break;
        state.changeEdit = 'new';
        state.chgPrefill = state.chgMemo ? { detail: state.chgMemo } : null;
        state.confirmDelChange = null;
        render();
        break;
      /* v40.47 — 추가견적 화면(양식) 동작. 저장·서명은 기존 로직 그대로 쓴다. */
      case 'chg-sub': chgSetSub(el.getAttribute('data-sub')); break;
      case 'chg-filter': chgSetFilter(el.getAttribute('data-f')); break;
      case 'chg-inc': chgToggleInc(id); break;
      case 'chg-open': chgToggleOpen(id); break;
      case 'chg-qty': chgStepQty(id, el.getAttribute('data-step')); break;
      case 'chg-copy': chgCopy(id); break;
      case 'chg-save-draft': chgSaveDraft(); break;
      case 'chg-confirm': chgConfirm(); break;
      case 'chg-edit':
        if (!state.canEdit || PARTNER_MODE || CLIENT_MODE || !id) break;
        state.changeEdit = id;
        state.confirmDelChange = null;
        render();
        break;
      case 'chg-cancel':
        state.changeEdit = null;
        render();
        break;
      /* 추가공사 수정·삭제는 관리자 화면에서만 — 고객·시공자 화면에는 버튼도 없고 동작도 막는다. */
      case 'chg-del-ask':
        if (!state.canEdit || PARTNER_MODE || CLIENT_MODE) break;
        state.confirmDelChange = id;
        render();
        break;
      case 'chg-del-cancel':
        if (!state.canEdit) break;
        state.confirmDelChange = null;
        render();
        break;
      case 'chg-del-confirm':
        if (!state.canEdit || PARTNER_MODE || CLIENT_MODE) break;
        deleteChange(id);
        break;
      /* v38.27 — 합의된 추가공사의 입금 확인(미수금에서 빼기/되돌리기). */
      case 'chg-paid':
        if (!state.canEdit || PARTNER_MODE || CLIENT_MODE) break;
        setChangePaid(id, el.getAttribute('data-paid') === '1');
        break;
      case 'chg-paid-quick':
        if (!state.canEdit || PARTNER_MODE || CLIENT_MODE) break;
        setChangePaid(id, true, el.getAttribute('data-site') || '');
        break;
      case 'sign-open': openSign(id); break;
      case 'sig-cancel': closeSign(); break;
      case 'sig-clear': clearSignPad(); break;
      case 'sig-submit': submitSign(); break;
      case 'as-open':
        state.asForm = true;
        state.asFiles = [];
        asDraftClear();
        render();
        break;
      case 'as-cancel':
        state.asForm = false;
        clearAsFiles();
        asDraftClear();
        render();
        break;
      case 'as-more':
        state.asMore = (state.asMore === id) ? null : id;
        render();
        break;
      case 'as-edit': {
        var editId = el.getAttribute('data-id');
        var editReq = null;
        var elist = asOf(currentSite());
        for (var ei = 0; ei < elist.length; ei++){ if (elist[ei].id === editId) editReq = elist[ei]; }
        if (!editReq || !state.canEdit) break;
        state.asForm = false;
        state.confirmDelAs = null;
        asDraftClear();
        clearAsFiles();
        state.asEdit = editId;
        state.asEditDraft = {};
        state.asEditPhotos = (editReq.photos || []).slice(0, 5);
        render();
        break;
      }
      case 'as-edit-cancel':
        if (!state.asEdit) break;
        resetAsEdit();
        render();
        break;
      case 'as-edit-photo-del': {
        var delPhoto = el.getAttribute('data-photo');
        state.asEditPhotos = (state.asEditPhotos || []).filter(function(x){ return x !== delPhoto; });
        refreshAsEditPhotos();
        render();
        break;
      }
      case 'as-pick':
        var asInput = document.getElementById('asPhotoInput');
        if (asInput){ asInput.value = ''; asInput.click(); }
        break;
      case 'as-thumb-remove':
        var ti = Number(el.getAttribute('data-i'));
        if (state.asFiles[ti]){
          try { URL.revokeObjectURL(state.asFiles[ti].url); } catch(e){}
          state.asFiles.splice(ti, 1);
          refreshAsThumbs();
        }
        break;
      case 'as-photo': openAsPhoto(el.getAttribute('data-photo'), el.getAttribute('data-name')); break;
      case 'as-status': setAsStatus(id, el.getAttribute('data-status')); break;
      case 'as-sms-send': {
        var curS = currentSite();
        var curAs = curS && typeof asOf === 'function' ? asOf(curS).filter(function(x){ return x.id === id; })[0] : null;
        if (curAs){
          if (curAs.status === 'received' && typeof setAsStatus === 'function') setAsStatus(id, 'assigned');
          else if (curAs.hold && typeof window.setAsHold === 'function') window.setAsHold(id, false);
        }
        state.asNotifyId = null;
        state.asNotifyStep = null;
        break;
      }
      case 'as-sms-direct': {
        var box = el.closest ? el.closest('.as-sms-direct') : null;
        var inp = box ? box.querySelector('.as-sms-tel') : null;
        var rawVal = String((inp && inp.value) || '').trim();
        var digits = rawVal.replace(/[^0-9]/g, '');
        if (digits.length < 9){
          toast('전화번호를 정확히 입력해 주세요', 'err');
          if (inp) inp.focus();
          break;
        }
        var curS2 = currentSite();
        var curAs2 = curS2 && typeof asOf === 'function' ? asOf(curS2).filter(function(x){ return x.id === id; })[0] : null;
        if (!curAs2) break;
        var bodyTxt = typeof asSmsBody === 'function' ? asSmsBody(curS2, curAs2, null) : '';
        var href2 = smsHref([digits], bodyTxt);
        if (typeof window.saveAsDirectPhone === 'function'){
          window.saveAsDirectPhone(id, rawVal, curAs2.status === 'received');
        } else if (curAs2.status === 'received' && typeof setAsStatus === 'function'){
          setAsStatus(id, 'assigned');
        }
        state.asNotifyId = null;
        state.asNotifyStep = null;
        window.location.href = href2;
        break;
      }
      case 'as-del-ask': state.confirmDelAs = id; render(); break;
      case 'as-del-cancel': state.confirmDelAs = null; render(); break;
      case 'as-del-confirm': deleteAsRequest(id); break;
      case 'unpaid-as-edit': {
        var usid = el.getAttribute('data-site') || '';
        if (usid) selectSite(usid);
        state.tab = 'schedule';
        state.subTab = 'as';
        state.asEdit = id;
        state.asEditDraft = {};
        state.asEditPhotos = [];
        render();
        window.scrollTo({ top: 0 });
        break;
      }
      case 'unpaid-as-del-confirm': {
        var dsid = el.getAttribute('data-site') || '';
        if (dsid) selectSite(dsid);
        deleteAsRequest(id);
        break;
      }
      case 'as-done-add': pickAsDonePhotos(id); break;
      case 'as-done-remove': removeAsDonePhoto(id, el.getAttribute('data-photo')); break;
      case 'close-zip': zipClose(); break;
      case 'toggle': toggleTask(id); break;
      /* v40.07 — 공정 팝업 · 상태 선택 팝업 */
      case 'task-st': openTaskStatus(id); break;
      /* v40.08 — 상태 변경 팝업: 날짜 칩은 `날짜 미루기`를 함께 고르고, 적용하기에서 한 번에 */
      case 'tst-days': {
        var tdBox = el.closest('#taskMenuList');
        if (!tdBox) break;
        tdBox.querySelectorAll('.tst-day').forEach(function(b){ b.classList.toggle('on', b === el); });
        var tdShift = tdBox.querySelector('input[name="tstSel"][value="shift"]');
        if (tdShift) tdShift.checked = true;
        break;
      }
      case 'tst-apply': {
        var taBox = document.getElementById('taskMenuList');
        var taSel = taBox ? taBox.querySelector('input[name="tstSel"]:checked') : null;
        var taV = taSel ? taSel.value : '';
        if (taV === 'done' || taV === 'undone') toggleTask(id);
        else if (taV === 'restart') rescheduleTask(id);
        else if (taV === 'shift'){
          var taDay = taBox.querySelector('.tst-day.on');
          shiftTask(id, taDay ? taDay.getAttribute('data-days') : 1);
        }
        break;
      }
      case 'tsh-name': {
        var tnIn = document.querySelector('#taskSheet input[name="name"]');
        if (tnIn){ tnIn.focus(); try { tnIn.select(); } catch(_){} }
        break;
      }
      case 'tdone-ok': state.taskDone = null; render(); break;
      case 'tdone-more': state.taskDone = null; addTask(); break;
      case 'task-shift': shiftTask(id, el.getAttribute('data-days')); break;
      case 'tsh-done': closeEditor(); toggleTask(id); break;
      case 'tsh-photos': closeEditor(); openPhotos(id); break;
      case 'tsh-resched': closeEditor(); rescheduleTask(id); break;
      case 'edit':
        if (!state.canEdit) break;
        if (state.suppressTaskClick){ state.suppressTaskClick = false; break; }
        state.editingTask = id;
        state.confirmDeleteTask = null;
        state.confirmDeleteSite = false;
        /* v40.07 — 카드 보기의 공정 팝업은 자판을 바로 띄우지 않는다(큰 버튼이 먼저 보이게) */
        state.focusEditor = !(typeof taskSheetMode === 'function' && taskSheetMode());
        render();
        break;
      case 'partner': openPartner(id); break;
      case 'close-partner': closePartner(); break;
      case 'photos': openPhotos(id); break;
      case 'close-photos': closePhotos(); break;
      case 'cancel-edit': closeEditor(); break;
      case 'ask-del-task':
        state.confirmDeleteTask = id;
        render();
        break;
      case 'cancel-del-task': state.confirmDeleteTask = null; render(); break;
      case 'confirm-del-task': deleteTask(id); break;
      case 'move-up': moveTask(id, -1); break;
      case 'move-down': moveTask(id, 1); break;
      case 'pt-reorder': state.ptReorder = !state.ptReorder; render(); break;
      case 'task-up': moveTaskQuick(id, -1); break;
      case 'task-down': moveTaskQuick(id, 1); break;
      case 'task-insert': insertTaskAfter(id); break;
      case 'task-del':
        if (!state.canEdit || !id) break;
        if (state.quickDel === id){ state.quickDel = null; deleteTask(id); }
        else { state.quickDel = id; render(); }
        break;
      case 'add-task': addTask(); break;
      case 'filter': filterBy(el.getAttribute('data-filter')); break;
      case 'jump-task': {
        var js = currentSite();
        if (!js || !id) break;
        if (state.canEdit && !PARTNER_MODE) openAgendaTarget(js.id, id);
        else jumpInView(id);
        break;
      }
      case 'sort-date': sortTasks(); break;
      case 'close-modal': closeModal(); break;
      case 'close-login': closeLogin(); break;
      case 'export': exportJSON(); break;
      case 'photo': openLightbox(id, el.getAttribute('data-index')); break;
      case 'task-menu': openTaskMenu(id); break;
      case 'task-menu-close': closeTaskMenu(); break;
      case 'task-menu-del':
        if (!state.canEdit || !id) break;
        if (state.taskMenuDel === id){ state.taskMenuDel = null; closeTaskMenu(); deleteTask(id); }
        else { state.taskMenuDel = id; renderTaskMenu(); }
        break;
      case 'photo-add': pickPhoto(id); break;
      case 'photo-link-retry': {
        var ps = currentSite();
        if (ps) retryPendingPhotos(ps.id, id);
        break;
      }
      case 'photo-upload-retry': retryTaskPhotoUpload(id); break;
      case 'partner-photo-add': partnerPickPhoto(id); break;
      case 'partner-as-status': partnerSetAsStatus(id, el.getAttribute('data-status')); break;
      case 'partner-as-trade':
        state.partnerAsTrade = el.getAttribute('data-trade') || 'all';
        renderView();
        break;
      case 'target-margin-step': {
        var boxM = el.closest('.fin-target-wrap');
        if (!boxM) break;
        var inpM = boxM.querySelector('.ft-pct-in');
        var curP = inpM && inpM.value !== '' ? Number(inpM.value) : 20;
        if (isNaN(curP)) curP = 20;
        var delta = Number(el.getAttribute('data-delta') || 0);
        var nextP = Math.max(0, Math.min(99, Math.round((curP + delta) * 10) / 10));
        var scopeM = boxM.getAttribute('data-target-scope') || 'site';
        var siteIdM = boxM.getAttribute('data-target-site') || '';
        if (typeof setMarginPct === 'function') nextP = setMarginPct(scopeM, siteIdM, nextP);
        if (inpM) inpM.value = nextP;
        if (typeof window.refreshTargetMarginBox === 'function') window.refreshTargetMarginBox(boxM, nextP);
        break;
      }
      case 'as-notify-yes': {
        var ns = currentSite();
        var na2 = ns && typeof asOf === 'function' ? asOf(ns).filter(function(x){ return x.id === id; })[0] : null;
        var contacts2 = (na2 && typeof asNotifyContacts === 'function') ? asNotifyContacts(ns, na2.process) : [];
        if (contacts2.length === 1 && contacts2[0].phone){
          var digits3 = String(contacts2[0].phone).replace(/[^0-9]/g, '');
          var body3 = typeof asSmsBody === 'function' ? asSmsBody(ns, na2, contacts2[0]) : '';
          var href3 = smsHref([digits3], body3);
          state.asNotifyId = null;
          state.asNotifyStep = null;
          if (na2.status === 'received' && typeof setAsStatus === 'function') setAsStatus(id, 'assigned');
          window.location.href = href3;
        } else {
          state.asNotifyStep = 'yes';
          render();
        }
        break;
      }
      case 'as-notify-no':
        state.asNotifyStep = 'manual';
        render();
        break;
      case 'as-toggle':
        state.asOpenId = (state.asOpenId === id) ? null : id;
        render();
        break;
      case 'as-filter':
        state.asFilter = el.getAttribute('data-val') || 'all';
        render();
        break;
      case 'as-detail-close':
        state.asOpenId = null;
        render();
        break;
      case 'as-modal-noop':
        break;
      case 'client-info': {
        openClientInfoModal(currentSite() || state.sites[0] || null);
        break;
      }
      case 'client-info-close': {
        var cp0 = document.getElementById('asNotifyPortal');
        if (cp0) cp0.innerHTML = '';
        break;
      }
      case 'client-info-save': {
        var cp1 = document.getElementById('asNotifyPortal');
        if (!cp1) break;
        var csid = el.getAttribute('data-id') || '';
        var csite = (state.sites || []).filter(function(x){ return x.id === csid; })[0];
        if (!csite) break;
        var gv = function(n){ var inp = cp1.querySelector('[name="' + n + '"]'); return inp ? String(inp.value || '').trim() : ''; };
        /* v39.70 — 동·호수도 이 창에서 고친다. 비우면 기존 값을 그대로 둔다(입장 잠금 해제는 현장 수정에서). */
        var curUnit = String(csite.viewPin || csite.unit || '').trim();
        var newUnit = gv('unit').slice(0, 20);
        var nextUnit = newUnit || curUnit;
        var patchSite = {
          id: csite.id,
          name: csite.name || '',
          pyeong: csite.pyeong || '',
          address: gv('address'),
          start: csite.start || '',
          end: csite.end || '',
          viewPin: nextUnit,
          lobbyPin: csite.lobbyPin || '',
          doorPin: csite.doorPin || '',
          managerPhone: csite.managerPhone || '',
          managerName: csite.managerName || '',
          managerTitle: csite.managerTitle || '',
          clientName: gv('clientName'),
          clientPhone: gv('clientPhone'),
          clientMoveIn: gv('clientMoveIn'),
          clientFamily: gv('clientFamily'),
          clientMemo: gv('clientMemo')
        };
        el.disabled = true;
        mutate({ action: 'update-site', site: patchSite }, '고객정보를 저장했어요').then(function(ok){
          el.disabled = false;
          if (ok){
            if (nextUnit && nextUnit !== curUnit) rememberSitePin(csite.id, nextUnit);
            if (cp1) cp1.innerHTML = '';
          }
        });
        break;
      }
      case 'as-proc-sheet': {
        var ps = currentSite();
        var inp = document.getElementById('asProcInput');
        var cur = inp ? inp.value : '';
        var entries = typeof asProcessEntries === 'function' ? asProcessEntries(ps) : [];
        var p0 = document.getElementById('asNotifyPortal');
        var hadPortal = !!(p0 && p0.innerHTML && p0.innerHTML.trim());
        if (!p0){ p0 = document.createElement('div'); p0.id = 'asNotifyPortal'; document.body.appendChild(p0); }
        var cards = entries.map(function(it){
          var on = cur === it.name;
          return '<button type="button" class="h-trade-card' + (on ? ' on' : '') + '" data-act="as-proc-pick" data-val="' + esc(it.name) + '" data-worker="' + esc(it.workerName || '') + '">'
            + '<span class="h-trade-nm">' + esc(it.name) + '</span>'
            + '<span class="h-trade-wk">' + esc(it.workerName || '담당자 미배정') + '</span>'
            + '</button>';
        }).join('');
        p0.innerHTML = '<div class="as-notify-ov h-sheet-ov" data-act="as-proc-sheet-close">'
          + '<div class="h-trade-sheet" data-act="as-modal-noop" role="dialog" aria-modal="true">'
          +   '<div class="h-trade-head">'
          +     '<div><span class="h-trade-eyebrow">' + esc(BRAND.mark) + ' · SELECT TRADE</span><b>공종 선택</b></div>'
          +     '<button type="button" class="h-trade-x" data-act="as-proc-sheet-close" aria-label="닫기">×</button>'
          +   '</div>'
          +   '<div class="h-trade-grid">'
          +     '<button type="button" class="h-trade-card muted' + (!cur ? ' on' : '') + '" data-act="as-proc-pick" data-val="" data-worker="">'
          +       '<span class="h-trade-nm">선택 안 함</span><span class="h-trade-wk">공종 미지정</span>'
          +     '</button>'
          +     cards
          +   '</div>'
          + '</div></div>';
        if (!hadPortal){
          try {
            var curSt0 = history.state || {};
            if (!curSt0.hhauzPortal) history.pushState(Object.assign({}, curSt0, { hhauzPortal: 'trade' }), '', location.href);
          } catch(e){}
        }
        break;
      }
      case 'as-proc-sheet-close': {
        var p1 = document.getElementById('asNotifyPortal');
        if (p1) p1.innerHTML = '';
        break;
      }
      case 'as-proc-pick': {
        var valPicked = el.getAttribute('data-val') || '';
        var wkPicked = el.getAttribute('data-worker') || '';
        var inp2 = document.getElementById('asProcInput');
        if (inp2) inp2.value = valPicked;
        var trig = document.querySelector('#asProcTrigger .h-select-val');
        if (trig){
          trig.innerHTML = valPicked
            ? ('<b>' + esc(valPicked) + '</b>' + (wkPicked ? '<em>' + esc(wkPicked) + '</em>' : ''))
            : '<span class="ph">공종 선택</span>';
        }
        var hintBox = document.getElementById('asProcHint');
        if (hintBox && typeof asProcessHintHTML === 'function'){
          hintBox.innerHTML = asProcessHintHTML(currentSite(), valPicked);
        }
        var p2 = document.getElementById('asNotifyPortal');
        if (p2) p2.innerHTML = '';
        break;
      }
      case 'as-row-sms': {
        var rs = currentSite();
        var ra = rs && typeof asOf === 'function' ? asOf(rs).filter(function(x){ return x.id === id; })[0] : null;
        if (!ra) break;
        var rc = typeof asNotifyContacts === 'function' ? asNotifyContacts(rs, ra.process) : [];
        var rPhone = (rc.length && rc[0].phone) ? rc[0].phone : (ra.directPhone || '');
        var rDigits = String(rPhone).replace(/[^0-9]/g, '');
        if (rDigits.length >= 9){
          var rBody = typeof asSmsBody === 'function' ? asSmsBody(rs, ra, rc[0] || null) : '';
          var rHref = smsHref([rDigits], rBody);
          if (ra.status === 'received' && typeof setAsStatus === 'function') setAsStatus(id, 'assigned');
          window.location.href = rHref;
        } else {
          state.asOpenId = id;
          render();
          setTimeout(function(){
            var inp = document.querySelector('#asNotifyPortal .as-sms-tel');
            if (inp) inp.focus();
          }, 40);
        }
        break;
      }
      case 'as-kakao-share': {
        var ks = currentSite();
        var ka = ks && typeof asOf === 'function' ? asOf(ks).filter(function(x){ return x.id === id; })[0] : null;
        if (!ka) break;
        var kc = typeof asNotifyContacts === 'function' ? asNotifyContacts(ks, ka.process) : [];
        var kBody = typeof asSmsBody === 'function' ? asSmsBody(ks, ka, kc[0] || null) : '';
        if (!kBody) break;
        var markAssigned = function(){
          state.asNotifyId = null;
          state.asNotifyStep = null;
          if (ka.status === 'received' && typeof setAsStatus === 'function') setAsStatus(id, 'assigned');
          else render();
        };
        if (navigator.share){
          navigator.share({
            title: '[' + BRAND.name + ' AS] ' + (ks && ks.name ? ks.name : ''),
            text: kBody
          }).then(function(){
            markAssigned();
          }).catch(function(err){
            if (err && err.name === 'AbortError') return;
            if (navigator.clipboard && navigator.clipboard.writeText){
              navigator.clipboard.writeText(kBody).then(function(){
                toast('내용을 복사했어요. 카톡 대화방에 붙여넣어 주세요');
                markAssigned();
              }).catch(function(){ toast('공유를 열지 못했어요'); });
            }
          });
        } else if (navigator.clipboard && navigator.clipboard.writeText){
          navigator.clipboard.writeText(kBody).then(function(){
            toast('내용을 복사했어요. 카톡 대화방에 붙여넣어 주세요');
            markAssigned();
          }).catch(function(){ toast('복사하지 못했어요'); });
        } else {
          toast('이 브라우저에서는 공유 기능을 지원하지 않아요');
        }
        break;
      }
      case 'as-ask-yes':
        state.asAskPrompt = false;
        state.asForm = true;
        state.asEdit = null;
        state.asMore = null;
        if (typeof asDraftClear === 'function') asDraftClear();
        if (typeof clearAsFiles === 'function') clearAsFiles();
        render();
        setTimeout(function(){ if (typeof syncWinHistory === 'function') syncWinHistory(); }, 120);
        break;
      case 'as-ask-no': {
        state.asAskPrompt = false;
        state.tab = 'home';
        var p0 = document.getElementById('asNotifyPortal');
        if (p0) p0.remove();
        render();
        window.scrollTo({ top: 0 });
        break;
      }
      case 'as-notify-hold':
        if (id && typeof window.setAsHold === 'function') window.setAsHold(id, true);
        state.asNotifyId = null;
        state.asNotifyStep = null;
        render();
        break;
      case 'as-notify-close':
        state.asNotifyId = null;
        state.asNotifyStep = null;
        render();
        break;
      case 'photo-remove': removePhoto(id, el.getAttribute('data-photo')); break;
      case 'wo-open': openWorkOrderViewer(id, el.getAttribute('data-file')); break;
      case 'wo-add': pickWorkOrder(id); break;
      case 'wo-memo-more':
        var memoBox = el.parentNode ? el.parentNode.querySelector('.womemo-text') : null;
        if (memoBox){
          memoBox.classList.toggle('open');
          el.textContent = memoBox.classList.contains('open') ? '접기' : '더보기';
        }
        break;
      case 'wo-remove': removeWorkOrder(id, el.getAttribute('data-file')); break;
      case 'tag-preset': addTag(el.getAttribute('data-text')); break;
      case 'tag-del': deleteTag(el.getAttribute('data-tag')); break;
      case 'lb-close': closeLightbox(); break;
      case 'lb-prev': stepLightbox(-1); break;
      case 'lb-next': stepLightbox(1); break;
      case 'lb-draw': openDraw('pen'); break;
      case 'lb-draw-text': openDraw('text'); break;
      case 'draw-color': setDrawColor(el.getAttribute('data-color')); break;
      case 'draw-text-color': setTextColor(el.getAttribute('data-color')); break;
      case 'draw-text-size': setTextSize(el.getAttribute('data-size')); break;
      case 'draw-width': setDrawWidth(el.getAttribute('data-width')); break;
      case 'draw-pen': setDrawMode('pen'); break;
      case 'draw-text': setDrawMode('text'); break;
      case 'draw-eraser': setDrawMode('erase'); break;
      case 'draw-text-add': commitText(); break;
      case 'draw-text-cancel': cancelText(); break;
      case 'draw-undo': undoStroke(); break;
      case 'draw-clear': clearStrokes(); break;
      case 'draw-clear-customer': clearCustomerAnnotations(); break;
      case 'draw-cancel': closeDraw(); break;
      case 'draw-save': saveDrawing(); break;
      case 'reset-customer-view':
        try { localStorage.removeItem(SITE_TOKENS_KEY); } catch(e){}
        state.currentId = null;
        refreshNow(false, true);
        break;
      case 'share-site': shareSite(); break;
      case 'copy-partner-link': openPartnerShare(); break;
      case 'ps-close': closePartnerShare(); break;
      case 'ps-sms': sendPartnerSms(psCheckedPhones()); break;
      case 'ps-sms-one': sendPartnerSms([el.getAttribute('data-phone') || '']); break;
      case 'ps-kakao': sharePartnerKakao(); break;
      case 'ps-copy': copyPartnerShareText(); break;
      case 'rotate-partner': rotateShareLink('partner', el.getAttribute('data-id')); break;
      case 'rotate-client': rotateShareLink('client', el.getAttribute('data-id')); break;
      case 'revoke-tokens': revokeAllDevices(); break;
      case 'copy-info': copyInfoValue(el); break;
      case 'copy-site-info': copySiteInfo(); break;
      case 'contract-add': pickContract(); break;
      case 'contract-open': openContract(id); break;
      case 'contract-del':
        state.confirmDeleteDoc = id;
        render();
        break;
      case 'contract-del-cancel': state.confirmDeleteDoc = null; render(); break;
      case 'contract-del-confirm': deleteContract(id); break;
      case 'doc-close': closeDocModal(); break;
      case 'install': doInstall(); break;
      case 'install-help': openInstallHelp(installMode()); break;
      case 'dismiss-install': installBannerOff(); break;
      case 'open-external': openExternalBrowser(); break;
      case 'dismiss-inapp': dismissInApp(); break;
      case 'close-install': closeInstallHelp(); break;
      case 'close-share': closeShareSheet(); break;
      case 'copy-link': copyLink(); break;
      case 'copy-share': copyShareText(); break;
      default: break;
    }
  }

  function closeEditor(){
    state.editingTask = null;
    state.newTaskId = null;
    state.confirmDeleteTask = null;
    var flushed = false;
    try { flushed = flushPendingRefresh(); } catch(e){ flushed = false; }
    /* v40.52 — 보류분을 반영했더라도 공정 팝업이 화면에 남아 있으면 반드시 다시 그린다.
       flush 가 `서버에 바뀐 것 없음` 으로 끝나면 render() 가 불리지 않아,
       아래로 당겨 닫은 팝업이 화면 밖(translateY 105%)에 유령으로 남아 화면을 막던 문제. */
    if (!flushed || document.querySelector('.tsh:not([hidden])')) render();
  }

  function handleSubmit(e){
    var form = e.target;
    if (!form || !form.getAttribute) return;
    if (form.id === 'siteForm'){
      e.preventDefault();
      submitSite(form);
      return;
    }
    if (form.id === 'loginForm'){
      e.preventDefault();
      submitLogin(form);
      return;
    }
    if (form.getAttribute('data-form') === 'site-field'){
      e.preventDefault();
      saveSiteFieldForm(form);
      return;
    }
    if (form.getAttribute('data-form') === 'payments'){
      e.preventDefault();
      clearTimeout(payTimer);
      payTimer = null;
      savePaymentsForm(form, true);
      return;
    }
    if (form.getAttribute('data-form') === 'company-bank'){
      e.preventDefault();
      saveCompanyBank(form);
      return;
    }
    if (form.getAttribute('data-form') === 'expense'){
      e.preventDefault();
      saveExpense(form);
      return;
    }
    if (form.getAttribute('data-form') === 'contract'){
      e.preventDefault();
      saveContractTotal(form.elements.contractTotal ? form.elements.contractTotal.value : '');
      return;
    }
    if (form.getAttribute('data-form') === 'task'){
      e.preventDefault();
      saveTaskFromForm(form);
      return;
    }
    if (form.getAttribute('data-form') === 'partner'){
      e.preventDefault();
      savePartnerForm(form);
      return;
    }
    if (form.getAttribute('data-form') === 'change'){
      e.preventDefault();
      saveChangeForm(form);
      return;
    }
    if (form.getAttribute('data-form') === 'as'){
      e.preventDefault();
      submitAsRequest(form);
      return;
    }
    if (form.getAttribute('data-form') === 'as-edit'){
      e.preventDefault();
      saveAsEditForm(form);
      return;
    }
    if (form.getAttribute('data-form') === 'unlock-site'){
      e.preventDefault();
      unlockSite(form);
      return;
    }
    if (form.getAttribute('data-form') === 'lookup-site'){
      e.preventDefault();
      lookupSite(form);
      return;
    }
    if (form.getAttribute('data-form') === 'contact'){
      e.preventDefault();
      submitContactForm(form);
      return;
    }
    if (form.getAttribute('data-form') === 'mat-ovr'){
      e.preventDefault();
      submitMatOverride(form);
      return;
    }
    if (form.getAttribute('data-form') === 'material'){
      e.preventDefault();
      if (form.getAttribute('data-lib') === '1') saveLibraryMaterial(form);
      else submitCustomMaterial(form);
      return;
    }
    if (form.getAttribute('data-form') === 'manual'){
      e.preventDefault();
      submitManualForm(form);
      return;
    }
    if (form.getAttribute('data-form') === 'tag'){
      e.preventDefault();
      var textEl = form.elements.text;
      addTag(textEl ? textEl.value : '');
    }
  }

  async function lookupSite(form){
    var siteName = form.elements.siteName ? form.elements.siteName.value.trim() : '';
    var pin = form.elements.pin ? form.elements.pin.value.trim() : '';
    if (!siteName){
      toast('아파트명을 입력해 주세요', 'err');
      return;
    }
    try {
      var res = await apiPost({ action: 'unlock-site', siteName: siteName, pin: pin });
      if (res && res.siteToken && res.site && res.site.id){
        writeSiteToken(res.site.id, res.siteToken);
        state.currentId = res.site.id;
      }
      await refreshNow(false, true);
      toast('현장이 열렸어요');
    } catch(err){
      toast(err.message || '아파트명 또는 동·호수를 확인해 주세요.', 'err');
    }
  }

  async function unlockSite(form){
    var siteId = form.getAttribute('data-site-id');
    var pin = form.elements.pin ? form.elements.pin.value.trim() : '';
    if (!siteId || !pin){
      toast('비밀번호를 입력해 주세요', 'err');
      return;
    }
    try {
      var res = await apiPost({ action: 'unlock-site', siteId: siteId, pin: pin });
      if (res && res.siteToken) writeSiteToken(siteId, res.siteToken);
      await refreshNow(false, true);
      toast('현장이 열렸어요');
    } catch(err){
      toast(err.message || '비밀번호가 맞지 않습니다.', 'err');
    }
  }

  function init(){
    /* 카톡 등 인앱 브라우저에서 열렸으면 외부(크롬)로 한 번 넘겨본다 */
    if (isInApp() && isAndroid() && !isInstalled() && !extTried()){
      markExtTried();
      setTimeout(openExternalBrowser, 300);
    }

    var savedSite = null;
    try { savedSite = sessionStorage.getItem(SS_SITE); } catch(e){}
    state.currentId = savedSite || null;
    /* 필터는 화면을 열 때 항상 `전체` — 앞서 보던 필터 때문에 공정이 가려지지 않게. */
    state.filter = 'all';
    try { sessionStorage.setItem(SS_FILTER, 'all'); } catch(e){}

    if (PARTNER_MODE){
      state.currentId = PARTNER ? PARTNER.site : null;
      state.canEdit = false;
      document.body.classList.add('partner-mode');
      var ttl = document.querySelector('.brandline .title');
      if (ttl) ttl.textContent = BRAND.app + ' · 시공자용';
    }

    try {
      var params = new URLSearchParams(location.search);
      /* 관리자 화면(/admin · /admin.html)은 경로만으로 로그인 창을 띄운다(ADMIN_ENTRY).
         화면 세 장이 같은 js 를 쓰므로 페이지별 코드 치환 대신 경로로 판단한다. */
      if (params.get('edit') === '1' || ADMIN_ENTRY) state.wantLogin = true;
    } catch(e){}

    /* 화면 보기 모드 — 이 기기에 저장된 선택을 먼저 적용한다. */
    try {
      var vm = localStorage.getItem(VIEW_KEY);
      state.pcView = vm === 'pc' ? true : (vm === 'mobile' ? false : null);
    } catch(e){}
    applyViewMode();

    document.addEventListener('click', handleClick);
    document.addEventListener('submit', handleSubmit);
    /* 모든 창에 뒤로가기·아래로 당겨 닫기 (v37.7) */
    initModalChrome();
    /* 홈에서 연 화면도 같은 방식으로 닫기 — 손잡이 당기기 (v38.6) */
    initWinChrome();

    /* 현장 순서 — 끌어서 바꾸기(데스크톱 마우스 즉시 · 손가락은 길게 누른 뒤) */
    state.orderManual = readOrderManual();
    var orderBoxes = [document.getElementById('chips'), document.getElementById('siteList')];
    for (var ob = 0; ob < orderBoxes.length; ob++){
      if (!orderBoxes[ob]) continue;
      orderBoxes[ob].addEventListener('pointerdown', orderDown);
      orderBoxes[ob].addEventListener('contextmenu', function(e){ if (orderPress || orderDrag) e.preventDefault(); });
      orderBoxes[ob].addEventListener('touchstart', orderTouchStart, { passive: true });
      orderBoxes[ob].addEventListener('touchmove', orderTouchMove, { passive: false });
      orderBoxes[ob].addEventListener('touchend', orderTouchEnd);
      orderBoxes[ob].addEventListener('touchcancel', orderTouchEnd);
    }
    /* v39.80 — 마감재 공간 카드 · 홈 메뉴 타일도 같은 끌어서 바꾸기(화면이 다시 그려지므로 위임). */
    var orderView = document.getElementById('view');
    if (orderView){
      orderView.addEventListener('pointerdown', orderDown);
      orderView.addEventListener('touchstart', orderTouchStart, { passive: true });
      orderView.addEventListener('touchmove', orderTouchMove, { passive: false });
      orderView.addEventListener('touchend', orderTouchEnd);
      orderView.addEventListener('touchcancel', orderTouchEnd);
      orderView.addEventListener('contextmenu', function(e){ if (orderPress || orderDrag) e.preventDefault(); });
    }
    /* v40.19 — `작업 추가하기` 팝업의 한 줄 목록도 꾹 눌러 순서를 바꾼다(모바일 터치 · PC 마우스). */
    var qkBox = document.getElementById('allList');
    if (qkBox){
      qkBox.addEventListener('pointerdown', orderDown);
      qkBox.addEventListener('touchstart', orderTouchStart, { passive: true });
      qkBox.addEventListener('touchmove', orderTouchMove, { passive: false });
      qkBox.addEventListener('touchend', orderTouchEnd);
      qkBox.addEventListener('touchcancel', orderTouchEnd);
      qkBox.addEventListener('contextmenu', function(e){ if (orderPress || orderDrag) e.preventDefault(); });
    }
    document.addEventListener('pointermove', orderMove);
    document.addEventListener('pointerup', orderUp);
    document.addEventListener('pointercancel', orderCancel);
    document.addEventListener('touchmove', function(e){ if (orderDrag) e.preventDefault(); }, { passive: false });

    /* 공정 순서 — 카드를 350ms 꾹 누른 뒤 끌어서 옮긴다 */
    var viewBox = document.getElementById('view');
    if (viewBox){
      viewBox.addEventListener('pointerdown', taskPressDown);
      viewBox.addEventListener('touchstart', taskTouchStart, { passive: true });
      viewBox.addEventListener('touchmove', taskTouchMove, { passive: false });
      viewBox.addEventListener('touchend', taskTouchEnd);
      viewBox.addEventListener('touchcancel', taskTouchCancel);
      viewBox.addEventListener('contextmenu', function(e){ if (state.taskDrag) e.preventDefault(); });
    }
    document.addEventListener('pointermove', taskPressMove, { passive: false });
    document.addEventListener('pointerup', taskPressUp);
    document.addEventListener('pointercancel', function(){ if (state.taskDrag && state.taskDrag.touch) return; clearTaskPress(); state.taskDrag = null; });
    document.addEventListener('touchmove', function(e){ if (state.taskDrag && e.cancelable) e.preventDefault(); }, { passive: false });

    /* 작업지시서 메모 — 입력이 멈추면 자동 저장 */
    document.addEventListener('input', function(e){
      var el = e.target;
      if (!el || !el.getAttribute) return;
      if (el.getAttribute('data-act') === 'wo-memo') scheduleMemoSave(el);
      /* v39.82 — `자재 찾기` 시트 검색: 카드만 거른다(입력 커서 유지) */
      if (el.getAttribute('data-act') === 'mpf2-q'){ state.mpDraftQ = el.value; mpf2FilterList(); }
      /* v38.47 — 마감재 검색은 목록만 다시 그린다(입력 커서·글자를 잃지 않게). */
      if (el.getAttribute('data-act') === 'fin-q'){ state.finQ = el.value; syncClearBtn(el, 'fx-sx', 'fx-q-clear'); if (typeof fxPaintList === 'function') fxPaintList(); }
    });
    document.addEventListener('focusout', function(e){
      var el = e.target;
      if (!el || !el.getAttribute || el.getAttribute('data-act') !== 'wo-memo') return;
      if (!woMemoTimer || !woMemoPending) return;
      var p = woMemoPending;
      cancelMemoSave();
      saveWorkOrderMemo(p.taskId, el.value, el);
    });

    var overlay = document.getElementById('overlay');
    if (overlay) overlay.addEventListener('click', function(e){ if (e.target === overlay) closeModal(); });

    /* v38.22 풀스크린 게임형 인트로 / 로그인 */
    (function initSplash(){
      var sp = document.getElementById('hhauzSplash');
      if (!sp) return;
      /*
       * v39.88 — 시공자·고객(1현장) 링크 화면에는 인트로를 쓰지 않는다.
       * v38.48 에서 로딩창 깜박임을 없애려고 HTML 의 hidden 을 뗐는데, 여기서는 그냥 return 해 버려
       * 고객 링크(?c=) 화면이 시작 화면에 영원히 가려졌다(그 현장 화면이 안 보임).
       * 두 화면에서는 시작 화면을 바로 감춘다.
       */
      if (PARTNER_MODE || CLIENT_MODE) { sp.hidden = true; return; }
      sp.hidden = false;
      var spDone = false;
      var spStart = Date.now();
      function closeSplash(){
        if (spDone) return;
        spDone = true;
        try { sessionStorage.setItem('hhauz:splash-seen', '1'); } catch(e){}
        sp.classList.add('out');
        setTimeout(function(){ sp.hidden = true; sp.classList.remove('out'); }, 460);
      }
      function checkSplash(){
        if (spDone) return;
        if (!state.loaded){ setTimeout(checkSplash, 120); return; }
        /* v40.08 — 캐릭터 인트로를 걷어내 기다리는 시간을 3.85초 → 1.2초로(불러오기가 끝나면 바로) */
        var wait = Math.max(0, 1200 - (Date.now() - spStart));
        if (state.canEdit){
          setTimeout(closeSplash, wait);
        } else if (!ADMIN_ENTRY){
          /* v38.28 — 고객 주소(/)에서는 인트로만 잠깐 보여 주고 닫는다.
             고객에게 관리자 4자리 비밀번호를 묻는 화면이 뜨면 안 된다(시공자·1현장 링크는 위에서 제외). */
          setTimeout(closeSplash, wait);
        } else {
          setTimeout(function(){
            if (spDone || state.canEdit){ closeSplash(); return; }
            var prog = document.getElementById('spProg');
            var stEl = document.getElementById('spStatus');
            var lf = document.getElementById('spLoginForm');
            if (prog) prog.hidden = true;
            if (stEl) stEl.hidden = true;
            if (lf){
              lf.hidden = false;
              var inp = document.getElementById('spPin');
              if (inp) setTimeout(function(){ inp.focus(); }, 60);
            }
          }, wait);
        }
      }
      sp.addEventListener('click', function(e){
        if (state.loaded && state.canEdit && !e.target.closest('#spLoginForm')) closeSplash();
      });
      var spForm = document.getElementById('spLoginForm');
      if (spForm){
        spForm.addEventListener('submit', async function(e){
          e.preventDefault();
          var inp = document.getElementById('spPin');
          var errEl = document.getElementById('spErr');
          var btn = document.getElementById('spSubmit');
          var pin = String(inp ? inp.value : '').replace(/\D/g, '').slice(0, 12);
          if (pin.length < 4){
            if (errEl){ errEl.textContent = '비밀번호를 4자리 이상 입력해 주세요.'; errEl.hidden = false; }
            if (inp) inp.focus();
            return;
          }
          if (btn){ btn.disabled = true; btn.textContent = '접속 중…'; }
          if (errEl) errEl.hidden = true;
          try {
            var body = await apiPost({ action: 'login', pin: pin });
            state.token = body.token;
            writeToken(body.token);
            state.canEdit = true;
            loadWorkerHidden();
            loadContacts();
            preloadPostcode();
            closeLogin();
            await refreshNow(false, true);
            render();
            refreshPushUI();
            closeSplash();
            if (body.pinWeak) toast('보안을 위해 관리자 비밀번호를 6자리 이상으로 바꿔 주세요');
          } catch(err){
            if (btn){ btn.disabled = false; btn.textContent = '입장하기'; }
            if (errEl){ errEl.textContent = (err && err.message) || '비밀번호가 맞지 않습니다.'; errEl.hidden = false; }
            if (inp){ inp.value = ''; inp.focus(); }
          }
        });
      }
      checkSplash();
    })();
    var loginOverlay = document.getElementById('loginOverlay');
    if (loginOverlay) loginOverlay.addEventListener('click', function(e){ if (e.target === loginOverlay) closeLogin(); });
    var installOverlay = document.getElementById('installOverlay');
    if (installOverlay) installOverlay.addEventListener('click', function(e){ if (e.target === installOverlay) closeInstallHelp(); });
    var shareOverlay = document.getElementById('shareOverlay');
    if (shareOverlay) shareOverlay.addEventListener('click', function(e){ if (e.target === shareOverlay) closeShareSheet(); });
    var addrOverlay = document.getElementById('addrOverlay');
    if (addrOverlay) addrOverlay.addEventListener('click', function(e){ if (e.target === addrOverlay) closeAddrSearch(); });
    var cfOverlayEl = document.getElementById('cfOverlay');
    if (cfOverlayEl) cfOverlayEl.addEventListener('click', function(e){ if (e.target === cfOverlayEl) closeContractFill(); });
    var psOverlayEl = document.getElementById('psOverlay');
    if (psOverlayEl) psOverlayEl.addEventListener('click', function(e){ if (e.target === psOverlayEl) closePartnerShare(); });
    var pvOverlayEl = document.getElementById('pvOverlay');
    if (pvOverlayEl) pvOverlayEl.addEventListener('click', function(e){ if (e.target === pvOverlayEl) closePrintPreview(); });
    pvBindPan();
    var partnerOverlay = document.getElementById('partnerOverlay');
    if (partnerOverlay) partnerOverlay.addEventListener('click', function(e){ if (e.target === partnerOverlay) closePartner(); });
    var docOverlay = document.getElementById('docOverlay');
    if (docOverlay) docOverlay.addEventListener('click', function(e){ if (e.target === docOverlay) closeDocModal(); });
    /* v39.77 — 지출관리 현장 선택 팝업·지출관리 팝업도 바깥을 누르면 닫힌다. */
    var expPickOv = document.getElementById('expPickOverlay');
    if (expPickOv) expPickOv.addEventListener('click', function(e){ if (e.target === expPickOv && typeof closeExpPickSheet === 'function') closeExpPickSheet(); });
    var sitePickOv = document.getElementById('sitePickOverlay');
    if (sitePickOv) sitePickOv.addEventListener('click', function(e){ if (e.target === sitePickOv && typeof closeSitePick === 'function') closeSitePick(); });
    var expSheetOv = document.getElementById('expSheetOverlay');
    if (expSheetOv) expSheetOv.addEventListener('click', function(e){ if (e.target === expSheetOv && typeof closeExpenseSheet === 'function') closeExpenseSheet(); });

    var lightbox = document.getElementById('lightbox');
    if (lightbox) lightbox.addEventListener('click', function(e){
      if (e.target === lightbox) closeLightbox();
    });

    /* 라이트박스: 탭하면 닫기, 좌우로 밀면 이전·다음 (사진마다 태그가 함께 바뀐다) */
    var lbStage = document.getElementById('lbStage');
    if (lbStage){
      lbStage.addEventListener('click', function(){
        if (Date.now() - (state.lbSwipeAt || 0) < 500) return;
        closeLightbox();
      });
      lbStage.addEventListener('touchstart', function(e){
        var t = e.touches && e.touches[0];
        state.lbSwipe = t ? { x: t.clientX, y: t.clientY, moved: false } : null;
      }, { passive: true });
      lbStage.addEventListener('touchmove', function(e){
        var s = state.lbSwipe;
        var t = e.touches && e.touches[0];
        if (!s || !t) return;
        if (Math.abs(t.clientX - s.x) > 12) s.moved = true;
      }, { passive: true });
      lbStage.addEventListener('touchend', function(e){
        var s = state.lbSwipe;
        state.lbSwipe = null;
        if (!s) return;
        var t = (e.changedTouches && e.changedTouches[0]) || null;
        if (!t) return;
        var dx = t.clientX - s.x;
        var dy = t.clientY - s.y;
        if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.3){
          state.lbSwipeAt = Date.now();
          stepLightbox(dx < 0 ? 1 : -1);
          return;
        }
        if (!s.moved && Math.abs(dx) < 12 && Math.abs(dy) < 12) closeLightbox();
      }, { passive: true });
    }

    /* 낙서 캔버스 — 포인터(모바일 터치·PC 마우스) 공통, PointerEvent 없는 환경은 터치·마우스로 대체 */
    var ink = document.getElementById('ldInk');
    if (ink){
      if (window.PointerEvent){
        ink.addEventListener('pointerdown', drawStart);
        ink.addEventListener('pointermove', drawMove);
        ink.addEventListener('pointerup', drawEnd);
        ink.addEventListener('pointercancel', drawEnd);
      } else {
        var touchLike = function(e, t){ return { clientX: t.clientX, clientY: t.clientY, pointerId: 1, pointerType: 'touch', button: 0, preventDefault: function(){ e.preventDefault(); } }; };
        ink.addEventListener('touchstart', function(e){ var t = e.touches && e.touches[0]; if (t) drawStart(touchLike(e, t)); }, { passive: false });
        ink.addEventListener('touchmove', function(e){ var t = e.touches && e.touches[0]; if (t) drawMove(touchLike(e, t)); }, { passive: false });
        ink.addEventListener('touchend', function(){ drawEnd({ pointerId: 1 }); }, { passive: false });
        ink.addEventListener('touchcancel', function(){ drawEnd({ pointerId: 1 }); });
        ink.addEventListener('mousedown', function(e){ drawStart(e); });
        ink.addEventListener('mousemove', function(e){ if (e.buttons) drawMove(e); });
        window.addEventListener('mouseup', function(e){ drawEnd(e); });
      }
    }

    /* v38.15 — 창 크기 변경: 한 프레임에 한 번만 그리고, 썸네일 표시 갱신은 조금 미뤄 한 번만.
       (전에는 resize 이벤트마다 썸네일 전체를 다시 그려 사진 많은 현장에서 창을 끌면 버벅였다) */
    var resizeTick = 0, thumbTimer = null;
    window.addEventListener('resize', function(){
      if (resizeTick) return;
      resizeTick = requestAnimationFrame(function(){
        resizeTick = 0;
        if (state.draw) layoutDraw();
        if (state.sign) layoutSignPad();
        if (state.lightbox) layoutLightboxAnnot();
        clearTimeout(thumbTimer);
        thumbTimer = setTimeout(decorateThumbAnnots, 120);
      });
    });
    window.addEventListener('orientationchange', function(){
      if (state.draw) setTimeout(layoutDraw, 250);
      if (state.lightbox) setTimeout(layoutLightboxAnnot, 300);
    });

    document.addEventListener('keydown', function(e){
      /* v40.42 — PC 검색창: Esc 는 화면을 닫지 않고 검색어만 지운다(비었으면 검색창에서 나온다). */
      var typeTarget = e.target;
      var typing = !!(typeTarget && typeTarget.tagName && /^(INPUT|TEXTAREA|SELECT)$/.test(typeTarget.tagName));
      if (e.key === 'Escape' && typing && typeTarget.type === 'search'){
        if (String(typeTarget.value || '')){
          e.preventDefault();
          typeTarget.value = '';
          typeTarget.dispatchEvent(new Event('input', { bubbles: true }));
          return;
        }
        e.preventDefault();
        try { typeTarget.blur(); } catch(err){}
        return;
      }
      /* v40.42 — `/` 를 누르면 지금 화면의 검색창으로 바로 간다(입력 중이 아닐 때만). */
      if (e.key === '/' && !typing && !e.ctrlKey && !e.metaKey && !e.altKey){
        var sIn = document.querySelector('#view .m4-search input, #view .cx-search input, #view .fx-search input, #view .mp-searchbar input, #view input[type="search"]');
        if (sIn && sIn.offsetParent !== null){
          e.preventDefault();
          try { sIn.focus(); sIn.select(); } catch(err){}
          return;
        }
      }
      /* 달력 칸·공정 줄처럼 역할 버튼으로 그린 요소도 키보드로 열 수 있게. */
      if ((e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar')
        && !state.draw && !(lightbox && !lightbox.hidden)){
        var rb = e.target;
        if (rb && rb.getAttribute && rb.getAttribute('role') === 'button' && rb.getAttribute('data-act')){
          e.preventDefault();
          rb.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
          return;
        }
      }
      /* v38.15 — PC 키보드: Ctrl/⌘+S 로 지금 고치는 폼을 저장(브라우저 저장 창을 막는다),
         메모칸에서 Ctrl/⌘+Enter 로 바로 저장. Esc 닫기는 아래 기존 규칙 그대로. */
      if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === 's' || e.key === 'S')){
        var saveForm = document.querySelector('#view form[data-form]');
        if (saveForm && saveForm.offsetParent !== null){
          e.preventDefault();
          if (saveForm.requestSubmit) saveForm.requestSubmit();
          else saveForm.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
          return;
        }
      }
      if ((e.ctrlKey || e.metaKey) && (e.key === 'Enter' || e.key === 'NumpadEnter')){
        var taEl = e.target;
        var taForm = (taEl && taEl.tagName === 'TEXTAREA' && taEl.closest) ? taEl.closest('#view form[data-form]') : null;
        if (taForm){
          e.preventDefault();
          if (taForm.requestSubmit) taForm.requestSubmit();
          else taForm.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
          return;
        }
      }
      if (state.draw){
        if (state.draw.editing){
          if (e.key === 'Escape'){ e.preventDefault(); cancelText(); return; }
          if (e.key === 'Enter'){ e.preventDefault(); commitText(); return; }
          return;
        }
        if (e.key === 'Escape'){ e.preventDefault(); closeDraw(); return; }
        if ((e.ctrlKey || e.metaKey) && (e.key === 'z' || e.key === 'Z')){ e.preventDefault(); undoStroke(); return; }
        return;
      }
      if (lightbox && !lightbox.hidden){
        if (e.key === 'Escape'){ closeLightbox(); return; }
        if (e.key === 'ArrowLeft'){ stepLightbox(-1); return; }
        if (e.key === 'ArrowRight'){ stepLightbox(1); return; }
      }
      if (e.key !== 'Escape') return;
      var askOv = document.getElementById('askOverlay');
      if (askOv && !askOv.hidden){ closeAsk(false); return; }
      var fOv = document.getElementById('matFilterOverlay');
      if (fOv && !fOv.hidden){ closeMatFilter(); return; }
      var pvOv = document.getElementById('pvOverlay');
      if (pvOv && !pvOv.hidden){ closePrintPreview(); return; }
      if (state.optOpen){ closeOptFab(); return; }
      if (!isDocClosed()){ closeDocModal(); return; }
      var psOv2 = document.getElementById('psOverlay');
      if (psOv2 && !psOv2.hidden){ closePartnerShare(); return; }
      var cfOv2 = document.getElementById('cfOverlay');
      if (cfOv2 && !cfOv2.hidden){ closeContractFill(); return; }
      var so2 = document.getElementById('settingsOverlay');
      if (so2 && !so2.hidden){ closeSettings(); return; }
      var ao = document.getElementById('addrOverlay');
      if (ao && !ao.hidden){ closeAddrSearch(); return; }
      var po = document.getElementById('partnerOverlay');
      if (po && !po.hidden){ closePartner(); return; }
      var io = document.getElementById('installOverlay');
      if (io && !io.hidden){ closeInstallHelp(); return; }
      var so = document.getElementById('shareOverlay');
      if (so && !so.hidden){ closeShareSheet(); return; }
      if (loginOverlay && !loginOverlay.hidden){ closeLogin(); return; }
      var signOv = document.getElementById('signOverlay');
      if (signOv && !signOv.hidden){ closeSign(); return; }
      if (overlay && !overlay.hidden){ closeModal(); return; }
      /* v40.42 — 그 밖의 창(현장 고르기 · 4대 현황 · 공지 · 팀 시트 · 전체 시트 등)도 Esc 한 번에 닫는다. */
      var escOv = escTopModal();
      if (escOv){ modalRequestClose(escOv); return; }
      if (state.editingTask){ closeEditor(); }
    });

    var siteForm = document.getElementById('siteForm');
    if (siteForm) siteForm.addEventListener('input', function(){
      var errEl = document.getElementById('siteErr');
      if (errEl) errEl.hidden = true;
    });

    var loginForm = document.getElementById('loginForm');
    if (loginForm){
      loginForm.addEventListener('input', function(){
        var errEl = document.getElementById('loginErr');
        if (errEl) errEl.hidden = true;
      });
    }

    var photoInput = document.getElementById('photoInput');
    if (photoInput){
      photoInput.addEventListener('change', function(){
        if (PARTNER_MODE) return onPartnerPhotoPicked(photoInput);
        onPhotoPicked(photoInput).catch(function(){ toast('사진을 올리지 못했어요 · 다시 시도해 주세요'); });
      });
    }

    /* v38.7 — 제안서 대표 이미지 · 자재 검색 · 줄눈 입력 · 체크 메모 */
    var propImgInput = document.getElementById('propImgInput');
    if (propImgInput){
      propImgInput.addEventListener('change', function(){ onProposalImagePicked(propImgInput); });
    }
    document.addEventListener('input', function(e){
      var t = e.target;
      if (!t || !t.getAttribute) return;
      if (t.getAttribute('data-act') === 'target-margin-input'){
        var box = t.closest('.fin-target-wrap');
        if (!box) return;
        if (String(t.value || '').trim() === '') return;
        var scope = box.getAttribute('data-target-scope') || 'site';
        var siteId = box.getAttribute('data-target-site') || '';
        var p = typeof setMarginPct === 'function' ? setMarginPct(scope, siteId, t.value) : Math.max(0, Math.min(99, Number(t.value) || 0));
        if (typeof window.refreshTargetMarginBox === 'function') window.refreshTargetMarginBox(box, p);
        return;
      }
      /* v39.81 — 거래처 · 담당자 검색: 목록 칸만 다시 그리고 입력 칸(커서)은 건드리지 않는다. */
      if (t.id === 'cxQuery'){
        state.contactQuery = String(t.value || '');
        if (typeof syncClearBtn === 'function') syncClearBtn(t, 'cx-qx', 'cx-query-clear');
        if (typeof window.cxPaintList === 'function') window.cxPaintList();
        return;
      }
      if (t.id === 'matQuery' || t.id === 'libQuery'){
        /* v40 — 120ms 디바운스: 글자마다 13,277건을 다시 거르지 않는다. */
        var qk = t.id === 'libQuery' ? 'lib' : 'mat';
        if (qk === 'lib') state.libQuery = t.value; else state.matQuery = t.value;
        matShowMore(qk, MAT_PAGE);
        mat4QueueSearch(qk);
        matSyncClear(t);
      } else if (t.getAttribute && t.getAttribute('data-budget')){
        queueBudgetSave(t.getAttribute('data-budget'), t.value);
      } else if (t.getAttribute && t.getAttribute('data-prop') === 'firm'){
        /* v40.40 — 제안서 맨 위 상호명. 칠 때마다 저장하면 느리니 잠시 모아 저장하고,
           화면 속 제안서 로고는 그 자리에서 바로 바꾼다. */
        propSetFirm(t.value);
      } else if (t.getAttribute && t.getAttribute('data-prop') === 'check'){
        var st0 = currentSite();
        if (st0){
          var pp = proposalOf(st0);
          pp.check = String(t.value || '').slice(0, 2000);
          queueProposalSave(pp, 900);
        }
      }
    });
    document.addEventListener('change', function(e){
      var t = e.target;
      if (!t || !t.getAttribute) return;
      if (t.getAttribute('data-act') === 'company-site-toggle'){
        var sid = t.getAttribute('data-id');
        if (!state.companyUnchecked) state.companyUnchecked = {};
        if (t.checked) delete state.companyUnchecked[sid];
        else state.companyUnchecked[sid] = 1;
        render();
        return;
      }
      var field = t.getAttribute('data-grout');
      if (field && t.getAttribute('data-id') && (field === 'place' || field === 'criteria')){
        var patch = {};
        patch[field] = String(t.value || '').slice(0, field === 'place' ? 40 : 120);
        updateGroutRow(t.getAttribute('data-id'), patch);
      }
    });
    window.addEventListener('afterprint', function(){
      document.body.classList.remove('print-proposal', 'print-finish');
    });
    window.addEventListener('resize', function(){
      if (state.tab === 'proposal') fitProposalPages();
    });
    /* 외부 자재 사진 URL 이 막혀 있거나 만료되면 깨진 아이콘 대신 아래 스와치·글자를 보여 준다. */
    document.addEventListener('error', function(e){
      var t = e.target;
      if (!t || t.tagName !== 'IMG') return;
      /* v40 — 카드·상세의 사진 틀은 `불러오지 못함` + 다시 불러오기로, 나머지 작은 스와치는 기존처럼 숨긴다. */
      var box = t.closest ? t.closest('.ph, .d-ph') : null;
      if (box){
        box.classList.add('fail');
        var fb = box.querySelector('.fb span');
        if (fb) fb.textContent = '불러오지 못함';
        return;
      }
      if (t.parentNode && t.parentNode.classList && t.parentNode.classList.contains('imgbox')){
        t.style.display = 'none';
      }
    }, true);

    var expReceiptInput = document.getElementById('expReceiptInput');
    if (expReceiptInput){
      expReceiptInput.addEventListener('change', function(){
        var picked = expReceiptInput.files || [];
        for (var i = 0; i < picked.length && expReceiptTotal() < 5; i++){
          if (!isImageFile(picked[i])) continue;
          try { state.expFiles.push({ file: picked[i], url: URL.createObjectURL(picked[i]) }); } catch(e){}
        }
        expReceiptInput.value = '';
        refreshExpReceipts();
      });
    }

    var contractInput = document.getElementById('contractInput');
    if (contractInput){
      contractInput.addEventListener('change', function(){ onContractPicked(contractInput); });
    }

    /* v37.5 — 계약서 자동 입력: 기기에서 고른 사진·PDF */
    var cfFileInput = document.getElementById('cfFileInput');
    if (cfFileInput){
      cfFileInput.addEventListener('change', function(){ onCfFilesPicked(cfFileInput); });
    }

    /* 자주 쓰는 업체 삭제(빨간 ✕) — 업체명 칸 선택과 섞이지 않게 먼저 잡는다. */
    document.addEventListener('click', function(e){
      var delV = e.target && e.target.closest ? e.target.closest('[data-act="vendor-forget"]') : null;
      if (!delV) return;
      e.preventDefault();
      e.stopPropagation();
      forgetVendor(delV.getAttribute('data-key') || '');
    }, true);
    /* 자주 쓰는 담당 삭제(빨간 ✕) — 칩 선택보다 먼저 잡아 이벤트가 새지 않게 한다. */
    document.addEventListener('click', function(e){
      var del = e.target && e.target.closest ? e.target.closest('[data-act="worker-hide"]') : null;
      if (!del) return;
      e.preventDefault();
      e.stopPropagation();
      hideWorkerPreset(del.getAttribute('data-key') || '');
    }, true);

    var workOrderInput = document.getElementById('workOrderInput');
    if (workOrderInput){
      workOrderInput.addEventListener('change', function(){ onWorkOrderPicked(workOrderInput); });
    }

    /* AS 접수 사진(고객) — 최대 5장, 바로 미리보기 */
    var asPhotoInput = document.getElementById('asPhotoInput');
    if (asPhotoInput){
      asPhotoInput.addEventListener('change', function(){
        var picked = asPhotoInput.files || [];
        var added = 0;
        var room = 5 - ((state.asEdit ? (state.asEditPhotos || []).length : 0) + state.asFiles.length);
        for (var i = 0; i < picked.length && state.asFiles.length < 5 && room > 0; i++){
          if (!isImageFile(picked[i])) continue;
          try {
            state.asFiles.push({ file: picked[i], url: URL.createObjectURL(picked[i]) });
            added++;
            room--;
          } catch(e){}
        }
        asPhotoInput.value = '';
        refreshAsThumbs();
        refreshAsEditPhotos();
        if (!added && picked.length) toast('사진(JPG·PNG)만 첨부할 수 있어요');
        else if (room <= 0) toast('사진은 5장까지 첨부할 수 있어요');
      });
    }

    /* AS 처리 완료 사진(관리자) */
    var asDoneInput = document.getElementById('asDoneInput');
    if (asDoneInput){
      asDoneInput.addEventListener('change', function(){ onAsDonePicked(asDoneInput); });
    }

    /* AS 메모 저장 */
    document.addEventListener('change', function(e){
      var t = e.target;
      if (!t || !t.getAttribute) return;
      var act = t.getAttribute('data-act');
      if (act === 'as-memo') saveAsMemo(t.getAttribute('data-id'), t.value);
      else if (act === 'tag-status') setTagStatus(t.getAttribute('data-tag'), t.value);
      else if (act === 'agenda-site'){ state.calSite = t.value || 'all'; renderView(); }
      else if (act === 'as-process'){ setAsProcess(t.getAttribute('data-id'), t.value); }
      else if (act === 'as-form-process'){
        var box = document.getElementById('asProcHint');
        if (box && typeof asProcessHintHTML === 'function'){
          box.innerHTML = asProcessHintHTML(currentSite(), t.value);
        }
      }
    });

    /* 전체 백업(ZIP) 복구 파일 선택 */
    var restoreInput = document.getElementById('restoreFile');
    if (restoreInput){
      restoreInput.addEventListener('change', function(){
        var picked = restoreInput.files && restoreInput.files[0];
        restoreInput.value = '';
        if (picked) restoreFromBackupFile(picked);
      });
    }

    /* 고객 손가락 서명 캔버스 */
    var sigCv = document.getElementById('sigPad');
    if (sigCv){
      if (window.PointerEvent){
        sigCv.addEventListener('pointerdown', sigDown);
        sigCv.addEventListener('pointermove', sigMove);
        sigCv.addEventListener('pointerup', sigUp);
        sigCv.addEventListener('pointercancel', sigUp);
      } else {
        var sigLike = function(e, t){ return { clientX: t.clientX, clientY: t.clientY, preventDefault: function(){ e.preventDefault(); } }; };
        sigCv.addEventListener('touchstart', function(e){ var t = e.touches && e.touches[0]; if (t) sigDown(sigLike(e, t)); }, { passive: false });
        sigCv.addEventListener('touchmove', function(e){ var t = e.touches && e.touches[0]; if (t) sigMove(sigLike(e, t)); }, { passive: false });
        sigCv.addEventListener('touchend', function(){ sigUp(); });
        sigCv.addEventListener('touchcancel', function(){ sigUp(); });
        sigCv.addEventListener('mousedown', function(e){ sigDown(e); });
        sigCv.addEventListener('mousemove', function(e){ if (e.buttons) sigMove(e); });
        window.addEventListener('mouseup', sigUp);
      }
    }
    var signOverlay = document.getElementById('signOverlay');
    if (signOverlay) signOverlay.addEventListener('click', function(e){ if (e.target === signOverlay) closeSign(); });

    /* 작업지시서 공개 토글 */
    document.addEventListener('change', function(e){
      var t = e.target;
      if (!t || !t.getAttribute || t.getAttribute('data-act') !== 'wo-public') return;
      var row = t.closest ? t.closest('.switchrow') : null;
      var knob = row ? row.querySelector('.sw') : null;
      if (knob) knob.className = 'sw' + (t.checked ? ' on' : '');
      setWorkOrderPublic(t.getAttribute('data-id'), t.checked);
    });

    /* 공정 담당자 이름을 입력하면 자주 쓴 연락처를 함께 채운다. */
    document.addEventListener('change', function(e){
      var t = e.target;
      if (!t || t.name !== 'workerName') return;
      var form = t.closest ? t.closest('form[data-form="task"]') : null;
      if (!form) return;
      var want = String(t.value || '').trim().toLowerCase();
      if (!want) return;
      var dir = workerDirectory();
      for (var i = 0; i < dir.length; i++){
        if ((dir[i].name || '').toLowerCase() !== want) continue;
        if (form.elements.workerPhone && !String(form.elements.workerPhone.value || '').trim() && dir[i].phone){
          form.elements.workerPhone.value = dir[i].phone;
        }
        if (form.elements.workerTitle && !String(form.elements.workerTitle.value || '').trim() && dir[i].title){
          form.elements.workerTitle.value = dir[i].title;
        }
        break;
      }
    });

    /* ---- v39.80 — 모든 원화 금액칸: 타자마다 천 단위 쉼표(2,440,000) ---- */
    document.addEventListener('input', function(e){
      var mt = e.target;
      if (!mt || mt.tagName !== 'INPUT' || mt.type === 'number') return;
      var mcls = (typeof mt.className === 'string') ? mt.className : '';
      var isMoney = mt.getAttribute('data-money') === '1'
        || /amount|cost|total|budget|price|deposit|balance|fee|salary/i.test(mt.name || '')
        || /amount|cost|money|budget/i.test(mcls)
        || !!(mt.parentNode && mt.parentNode.classList && mt.parentNode.classList.contains('moneywrap'));
      if (!isMoney) return;
      if (typeof formatMoneyField === 'function') formatMoneyField(mt);
    });

    /* ---- 정산 · 계약서 ---- */
    document.addEventListener('input', function(e){
      var t = e.target;
      if (!t || !t.name) return;
      var form = t.closest ? t.closest('form[data-form="payments"]') : null;
      if (!form) return;
      if (/^[a-z0-9]+\.amount$/.test(t.name)) formatMoneyField(t);
      queuePaySave(form, 900);
    });

    /* ---- 손익정산: 금액 서식 + 자동 계산 미리보기 ---- */
    document.addEventListener('input', function(e){
      var t = e.target;
      if (!t || !t.name) return;
      var form = t.closest ? t.closest('form[data-form="expense"]') : null;
      if (form){
        if (t.name === 'amountInput') formatMoneyField(t);
        refreshExpenseForm(form);
        return;
      }
      var chgForm = t.closest ? t.closest('form[data-form="change"]') : null;
      if (chgForm){
        if (t.name === 'amount') formatMoneyField(t);
        return;
      }
      if (t.id === 'chgMemo'){ state.chgMemo = t.value; return; }
      var cf = t.closest ? t.closest('form[data-form="contract"]') : null;
      if (cf && t.name === 'contractTotal') formatMoneyField(t);
    });

    document.addEventListener('change', function(e){
      var t = e.target;
      if (!t || !t.name || !t.closest) return;
      var row = t.closest('.switchrow');
      if (!row) return;
      /* 어떤 폼이든 스위치 그림부터 즉시 반영한다 — 폼별 처리가 빠져도 켜짐/꺼짐이 어긋나지 않게. */
      var knob = row.querySelector('.sw');
      if (knob) knob.className = 'sw' + (t.checked ? ' on' : '');
      if (t.name === 'vatIncluded' && t.closest('form[data-form="change"]')){
        var swLabel = row.querySelector('.swtext b');
        if (swLabel) swLabel.textContent = t.checked ? '부가세 포함 금액' : '부가세 별도 금액';
      }
    });

    document.addEventListener('change', function(e){
      var t = e.target;
      if (!t || !t.name) return;
      var form = t.closest ? t.closest('form[data-form="expense"]') : null;
      if (!form) return;
      if (t.name === 'vatIncluded'){
        var sw = t.closest('.switchrow');
        var knob = sw ? sw.querySelector('.sw') : null;
        if (knob) knob.className = 'sw' + (t.checked ? ' on' : '');
      }
      refreshExpenseForm(form);
    });

    document.addEventListener('change', function(e){
      var t = e.target;
      if (!t || !t.name) return;
      var form = t.closest ? t.closest('form[data-form="payments"]') : null;
      if (!form) return;
      if (/\.paid$/.test(t.name)){
        /* v40.06 — 알약 색·글자는 updatePaySummary → payCardsSync 가 맞춘다 */
        var sw = t.closest('.payswitch');
        if (sw) sw.classList.toggle('on', t.checked);
      }
      if (t.name === 'showDatesToClient'){
        var sw2 = t.closest('.switchrow');
        var knob = sw2 ? sw2.querySelector('.sw') : null;
        if (knob) knob.className = 'sw' + (t.checked ? ' on' : '');
      }
      updatePaySummary(form, readPaymentsForm(form));
      queuePaySave(form, 0);
    });

    document.addEventListener('focusin', function(e){
      var form = e.target && e.target.closest ? e.target.closest('form[data-form="payments"]') : null;
      if (form) state.payEditing = true;
    });
    document.addEventListener('focusout', function(e){
      var form = e.target && e.target.closest ? e.target.closest('form[data-form="payments"]') : null;
      if (!form) return;
      setTimeout(function(){
        var active = document.activeElement;
        var still = active && active.closest ? active.closest('form[data-form="payments"]') : null;
        if (!still) state.payEditing = false;
      }, 0);
    });

    /* AS 작성 폼 — 입력·선택할 때마다 state.asDraft 에 적어 두고, 다시 그려져도 값이 살아 있게 한다. */
    var asDraftListen = function(e){
      var el = e.target;
      if (!el || !el.closest) return;
      if (el.closest('form[data-form="as"]')){ asDraftSet(el); return; }
      if (el.closest('form[data-form="as-edit"]')) asEditDraftSet(el);
    };
    document.addEventListener('input', asDraftListen);
    document.addEventListener('change', asDraftListen);

    /* 공통정보 항목별 수정 폼 — 입력·주소 선택할 때마다 state.inlineDraft 에 적어 둔다. */
    var inlineDraftListen = function(e){
      var el = e.target;
      if (!el || !el.closest) return;
      if (!state.inlineField) return;
      if (!el.closest('form[data-form="site-field"]')) return;
      inlineDraftSet(el);
    };
    document.addEventListener('input', inlineDraftListen);
    document.addEventListener('change', inlineDraftListen);

    /* 공정 폼의 날짜를 직접 입력해도 달력의 범위 표시·앞뒤 일정 관계·기간 칩이 따라간다.
       v38.13 — 시작일을 옮기면 종료일도 같은 기간만큼 따라 옮긴다. */
    var edCalListen = function(e){
      var el = e.target;
      if (!el || !el.name || (el.name !== 'start' && el.name !== 'end')) return;
      var form = el.closest ? el.closest('form[data-form="task"]') : null;
      if (!form) return;
      if (e.type === 'change' && el.name === 'start'){
        if (edFitEnd(form, form.getAttribute('data-prev-start') || '')) toast('시작일에 맞춰 종료일도 옮겼어요', null, 2000);
      }
      state.edCalMonth = null;
      edCalRender(form);
      edRelRender(form);
    };
    document.addEventListener('change', edCalListen);
    document.addEventListener('input', edCalListen);
    /* 시작일을 만지기 전 값을 기억해 두고(기간 유지 계산용), 초점이 오면 칸을 화면 가운데로 올린다. */
    document.addEventListener('focusin', function(e){
      var el = e.target;
      if (!el || !el.closest) return;
      var form = el.closest('form[data-form="task"]');
      if (!form) return;
      if (el.name === 'start') form.setAttribute('data-prev-start', el.value || '');
      /* v38.13 — 폰 가상 키보드에 입력칸이 가리지 않게. */
      if (!el.closest('.editor') || !isTypingElement(el)) return;
      setTimeout(function(){
        if (document.activeElement !== el) return;
        try { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch(err){}
      }, 320);
    });
    /* 키보드가 올라오거나 내려가 화면 높이가 바뀌면 지금 치는 칸을 다시 가운데로. */
    if (window.visualViewport){
      window.visualViewport.addEventListener('resize', function(){
        var el = document.activeElement;
        if (!el || !el.closest || !el.closest('.editor')) return;
        try { el.scrollIntoView({ block: 'center' }); } catch(err){}
      });
    }
    /* 스크롤 중 오탭 방지용 — 손가락이 얼마나 움직였는지만 센다. */
    document.addEventListener('touchstart', tapGuardStart, { passive: true });
    document.addEventListener('touchmove', tapGuardMove, { passive: true });

    /* 어떤 폼이든 입력이 생기면 그 폼의 초안을 남긴다 — 페이지가 다시 열려도 살아나게. */
    var draftListen = function(e){
      var el = e.target;
      if (!el || !el.closest) return;
      if (!el.closest('#view form[data-form]')) return;
      queueDraftSave();
    };
    document.addEventListener('input', draftListen);
    document.addEventListener('change', draftListen);

    /* 작성이 끝나면(저장·취소·바깥 누름) 미뤄 둔 최신 상태를 바로 반영한다. */
    document.addEventListener('focusout', function(){
      setTimeout(function(){ flushPendingRefresh(); }, 0);
    }, true);
    document.addEventListener('click', function(){
      setTimeout(function(){ flushPendingRefresh(); }, 0);
    }, true);

    document.addEventListener('visibilitychange', function(){
      /* 다른 앱(카톡·메모장·갤러리)에서 돌아올 때 — 작성 중이면 화면을 새로 그리지 않는다. */
      if (document.hidden) return;
      backgroundRefresh();
    });
    window.addEventListener('focus', function(){ backgroundRefresh(); });
    window.addEventListener('online', function(){ state.pendingRefresh = true; backgroundRefresh(); });
    /* 상단 탭 독이 헤더 밑에 정확히 붙도록(회전·창 크기 변화) */
    window.addEventListener('resize', syncTabDockTop);
    window.addEventListener('orientationchange', function(){ setTimeout(syncTabDockTop, 250); });
    window.addEventListener('storage', function(e){
      if (e.key === TOKEN_KEY && state.loaded) refreshNow(false);
      /* v38.12 — 같은 기기의 다른 창이 저장했다 — 그 창에 맞춰 바로 새로 불러온다. */
      if (e.key === SYNC_KEY && state.loaded) backgroundRefresh();
    });

    try {
      var mq = window.matchMedia('(display-mode: standalone)');
      if (mq && mq.addEventListener) mq.addEventListener('change', function(){ renderNotice(); });
    } catch(e){}

    /* 사진 위 글자 폰트(Pretendard)가 늦게 도착해도 벡터 표시를 다시 그려 준다. */
    if (document.fonts){
      var repaintAnn = function(){
        if (state.draw) redrawInk();
        if (state.lightbox) layoutLightboxAnnot();
        decorateThumbAnnots();
      };
      if (document.fonts.load){
        document.fonts.load(ANN_WEIGHT + ' 20px "Pretendard Variable", Pretendard', '가나다라마바사아 ABC 123').then(repaintAnn).catch(function(){});
      }
      if (document.fonts.ready && document.fonts.ready.then) document.fonts.ready.then(repaintAnn).catch(function(){});
    }

    render();
    loadInitial();
  }

  if (document.readyState === 'loading'){
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  /* ================= v38.17 — 마감재 플랫폼 2.1 =================
     자재 고르기 시트와 자재 라이브러리를 같은 엔진으로 그린다.
       · 홈 탭 — 전체 · 최근 본 · 즐겨찾기 · 인기/추천
       · 통합 검색 — 브랜드·제품명·코드·시리즈·색상·분류·규격 + 2.1 정규화 키
       · 이미지 카드 → 제품 상세(사진·출처·즐겨찾기·비교·슬롯 적용)
       · 2~4개 비교표 · 고객별 자재 보드 · 관리자 품질/검수
     matQuery(고르기)와 libQuery(라이브러리)는 서로 다른 검색어를 쓴다 — 서로 지우지 않는다. */
  var MAT_FAV_KEY = 'hhauz:mat-fav-v1';
  var MAT_RECENT_KEY = 'hhauz:mat-recent-v1';
  var MAT_RECENT_MAX = 24;
  var MAT_COMPARE_MAX = 4;

  function matIdList(key, max){
    try {
      var raw = localStorage.getItem(key);
      var arr = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(arr)) return [];
      var out = [];
      for (var i = 0; i < arr.length && out.length < (max || 200); i++){
        if (typeof arr[i] === 'string' && arr[i] && out.indexOf(arr[i]) < 0) out.push(arr[i]);
      }
      return out;
    } catch(e){ return []; }
  }
  function matWriteIdList(key, arr){
    try { localStorage.setItem(key, JSON.stringify(arr || [])); } catch(e){}
  }
  function matFav(){
    if (!Array.isArray(state.matFav)) state.matFav = matIdList(MAT_FAV_KEY);
    return state.matFav;
  }
  function matRecent(){
    if (!Array.isArray(state.matRecent)) state.matRecent = matIdList(MAT_RECENT_KEY, MAT_RECENT_MAX);
    return state.matRecent;
  }
  function matIsFav(id){ return !!id && matFav().indexOf(id) >= 0; }
  function matToggleFav(id){
    if (!id) return false;
    var list = matFav().slice();
    var at = list.indexOf(id);
    if (at >= 0) list.splice(at, 1); else list.unshift(id);
    state.matFav = list.slice(0, 200);
    matWriteIdList(MAT_FAV_KEY, state.matFav);
    return at < 0;
  }
  function matPushRecent(id){
    if (!id) return;
    var list = matRecent().slice();
    var at = list.indexOf(id);
    if (at >= 0) list.splice(at, 1);
    list.unshift(id);
    state.matRecent = list.slice(0, MAT_RECENT_MAX);
    matWriteIdList(MAT_RECENT_KEY, state.matRecent);
  }
  function matCompareList(){
    if (!Array.isArray(state.matCompare)) state.matCompare = [];
    return state.matCompare;
  }
  function matCompareHas(id){ return matCompareList().indexOf(id) >= 0; }
  /* v39.83 — 비교는 같은 자재군 안에서만. 가구 도어/가구 필름은 나눠서 본다. */
  function matCompareGroupOf(m){
    if (!m) return '';
    var c = String(m.category || '');
    if (c === 'furniture_film') return 'furniture_film:' + (matIsDoorSub(m) ? 'door' : 'film');
    return c;
  }
  function matCompareGroupName(g){
    if (!g) return '자재';
    if (g === 'furniture_film:door') return '가구 도어';
    if (g === 'furniture_film:film') return '가구 필름';
    return matCatLabel(g);
  }
  function matCompareToggle(id){
    if (!id) return false;
    var list = matCompareList().slice();
    var at = list.indexOf(id);
    if (at >= 0){ list.splice(at, 1); state.matCompare = list; return false; }
    var m = matById(id);
    if (!m) return false;
    if (list.length){
      var g0 = matCompareGroupOf(matById(list[0]));
      if (g0 && g0 !== matCompareGroupOf(m)){
        toast('같은 자재군(' + matCompareGroupName(g0) + ')끼리만 비교할 수 있어요');
        return null;
      }
    }
    if (list.length >= MAT_COMPARE_MAX){ toast('비교는 ' + MAT_COMPARE_MAX + '개까지예요'); return false; }
    list.push(id);
    state.matCompare = list;
    return true;
  }
  function matRecentItems(){
    var map = {}, out = [];
    var all = matAll();
    for (var i = 0; i < all.length; i++) map[all[i].id] = all[i];
    var ids = matRecent();
    for (var j = 0; j < ids.length; j++) if (map[ids[j]]) out.push(map[ids[j]]);
    return out;
  }

  /* ---- 상태 키 — mat(고르기)과 lib(라이브러리)를 완전히 분리한다 ---- */
  function matKindState(kind){
    var lib = kind === 'lib';
    return {
      lib: lib,
      q: lib ? (state.libQuery || '') : (state.matQuery || ''),
      cat: (lib ? state.libCat : state.matCat) || 'all',
      brand: (lib ? state.libBrand : state.matBrand) || '',
      sub: (lib ? state.libSub : state.matSub) || '',
      series: (lib ? state.libSeries : state.matSeries) || '',
      sort: (lib ? state.libSort : state.matSort) || 'pop',
      home: (lib ? state.libHome : state.matHome) || 'all'
    };
  }
  function matModeState(kind, key, val){
    var lib = kind === 'lib';
    if (key === 'home'){ if (lib) state.libHome = val; else state.matHome = val; }
    if (key === 'q'){ if (lib) state.libQuery = val; else state.matQuery = val; }
    if (key === 'sort'){ if (lib) state.libSort = val; else state.matSort = val; }
    if (kind === 'lib') state.libShown = MAT_PAGE; else state.matShown = MAT_PAGE;
  }
  function matShownOf(kind){ return (kind === 'lib' ? state.libShown : state.matShown) || MAT_PAGE; }
  function matShowMore(kind, n){ if (kind === 'lib') state.libShown = n; else state.matShown = n; }

  /* v38.19 — 항목에 연결된 분류가 여럿일 때(가구 필름+손잡이, 타일+필름 …) 한 번에 거른다.
     kw/nkw 는 제품명·브랜드·시리즈·비고에서만 찾는다(분류 이름 때문에 엉뚱한 제품이 섞이지 않게). */
  function matLinkMatch(m, f){
    if (!f || !m) return false;
    if (f.cat && f.cat !== 'all' && m.category !== matCatKey(f.cat)) return false;
    if (Array.isArray(f.subs) && f.subs.length){
      if (f.subs.indexOf(m.subType) < 0) return false;
    } else if (f.sub){
      var a = String(m.subType || '').toLowerCase(), b = String(f.sub).toLowerCase();
      if (f.exact ? a !== b : a.indexOf(b) < 0) return false;
    }
    if (f.kw || f.nkw){
      var hy = [m.brand, m.name, m.model, m.spec, m.series, m.note].join(' ').toLowerCase();
      try {
        if (f.kw && !(new RegExp(f.kw, 'i')).test(hy)) return false;
        if (f.nkw && (new RegExp(f.nkw, 'i')).test(hy)) return false;
      } catch(e){}
    }
    /* v40.39 — 포인트타일처럼 규격(가장 긴 변)까지 보는 조건. 큰 판·규격 미상은 뺀다. */
    if (f.maxMm && !matMaxSideOk(m, f.maxMm)) return false;
    return true;
  }
  function matLinkFilter(list, fs, q, brand, sortMode, series){
    var out = [];
    for (var i = 0; i < list.length; i++){
      var m = list[i];
      if (brand && m.brand !== brand) continue;
      if (series && (m.series || '') !== series) continue;
      var hit = false;
      for (var j = 0; j < fs.length; j++){ if (matLinkMatch(m, fs[j])){ hit = true; break; } }
      if (!hit) continue;
      if (!matQueryMatch(m, q)) continue;
      out.push(m);
    }
    return matSortRows(out, sortMode || 'pop');
  }
  /* 자재 고르기를 열 때의 범위 — 연결 분류가 하나면 그 분류로, 여럿이면 `관련 분류`로 시작한다. */
  function finPickLinkScope(ff){
    state.matLink = (ff && ff.f) ? ff.f.slice() : [];
    /* 그 공간에서 먼저 쓰는 분류가 앞에 오게만 정렬한다(라벨 없음). */
    var sp0 = (state.matPick && state.matPick.space) || state.finPick || state.finSpace || '';
    if (state.matLink.length > 1 && sp0){
      state.matLink.sort(function(a, b){ return matCatSpaceRank(sp0, a.cat) - matCatSpaceRank(sp0, b.cat); });
    }
    state.matCat = 'all'; state.matSub = ''; state.matSubs = null; state.matSubExact = false; state.matMaxMm = 0;
    if (state.matLink.length === 1){
      var f = state.matLink[0];
      state.matCat = f.cat || 'all';
      if (f.kw || f.nkw || f.note){
        state.matScope = 'link';
      } else {
        state.matScope = 'cat';
        state.matSub = f.sub || '';
        state.matSubs = Array.isArray(f.subs) ? f.subs.slice() : null;
        state.matSubExact = !!f.exact;
        state.matMaxMm = f.maxMm || 0;
      }
    } else {
      state.matScope = state.matLink.length ? 'link' : 'all';
    }
  }

  /* 필터 한 벌 — picker 는 분류/브랜드/세부/라인까지, 라이브러리는 여기에 검수·누락 필터를 더한다. */
  function matBasePool(kind, opt){
    opt = opt || {};
    var s = matKindState(kind);
    if (!s.lib && !opt.noLink && state.matPick && state.matPick.mode === 'slot'
      && state.matScope === 'link' && state.matLink && state.matLink.length){
      var lk = matLinkFilter(matAll(), state.matLink, opt.noSub ? '' : s.q,
        opt.noBrand ? '' : s.brand, 'none', opt.noSeries ? '' : s.series);
      var lout = [];
      var lgate = matProposalGateOn(kind);
      for (var li = 0; li < lk.length; li++){
        if (lk[li].disabled) continue;
        if (lgate && !lk[li].proposalOk) continue;
        if (!opt.noSplit && !matSplitMatch(lk[li])) continue;
        if (opt.noFacet !== true && !matFacetMatch(lk[li], typeof opt.noFacet === 'string' ? opt.noFacet : '')) continue;
        lout.push(lk[li]);
      }
      return lout;
    }
    var subs = (!s.lib && !opt.noSub && !s.sub && Array.isArray(state.matSubs)) ? state.matSubs.slice() : null;
    var exact = !s.lib && !opt.noSub && !!state.matSubExact;
    var list = matFilter(matAll(), s.q, s.cat, opt.noBrand ? '' : s.brand,
      opt.noSub ? '' : s.sub, exact, subs, 'none', opt.noSeries ? '' : s.series);
    var out = [];
    var gate = matProposalGateOn(kind);
    for (var i = 0; i < list.length; i++){
      var m = list[i];
      if (m.disabled && !(s.lib && state.libFilter === 'off')) continue;
      if (gate && !m.proposalOk) continue;
      if (!opt.noSplit && !matSplitMatch(m)) continue;
      if (opt.noFacet !== true && !matFacetMatch(m, typeof opt.noFacet === 'string' ? opt.noFacet : '')) continue;
      out.push(m);
    }
    return out;
  }

  /* 화면에 그릴 최종 목록 — 홈 탭 · 누락/검수 필터 · 정렬 */
  function matRows(kind){
    var s = matKindState(kind);
    /* v40 — 같은 조건이면 다시 거르지 않는다(입력마다 정렬 2회 → 1회, 결과는 서명으로 재사용). */
    var sig = [kind, s.home, s.q, s.cat, s.brand, s.sub, s.series, s.sort,
      state.matFinish || '', state.matColor || '', state.matSize || '', state.matThick || '', state.matSplit || '',
      s.lib ? (state.libFilter || '') : ((state.matPick && state.matPick.mode) || ''),
      state.matShowAll ? 1 : 0,   /* v39.90 — `전체 보기` 를 켜고 끄면 목록을 다시 거른다 */
      (state.matSubs || []).join('|'), state.matSubExact ? 1 : 0, state.matMaxMm || 0,
      state.matScope || '', (state.matLink || []).length,
      matAll().length, (state.matDataVer || 0), (state.matOverrides ? Object.keys(state.matOverrides).length : 0),
      matFav().join(','), matRecent().join(',')].join('~');
    var memo = state.matRowsMemo;
    if (memo && memo[kind] && memo[kind].sig === sig) return memo[kind].rows;
    var out;
    /* 즐겨찾기·최근 본은 슬롯의 분류 필터를 따르지 않는다 — 스크랩해 둔 자재는 어느 슬롯에서든 보여야 한다. */
    if (s.home === 'fav' || s.home === 'recent'){
      var pick = s.home === 'recent' ? matRecentItems() : matAll();
      out = [];
      for (var i0 = 0; i0 < pick.length; i0++){
        var mm = pick[i0];
        if (mm.disabled) continue;
        if (s.home === 'fav' && !matIsFav(mm.id)) continue;
        if (!matQueryMatch(mm, s.q)) continue;
        out.push(mm);
      }
    } else {
      var list = matBasePool(kind, {});
      if (s.home === 'pop') list = list.filter(function(m){ return m.pop > 0 || m.reviews >= 10; });
      if (s.lib && state.libFilter){
        var f = state.libFilter;
        list = list.filter(function(m){
          if (f === 'img') return m.imgStatus === '누락';
          if (f === 'spec') return m.specStatus === '누락';
          if (f === 'code') return m.codeStatus === '누락';
          if (f === 'series') return m.seriesStatus === '누락';
          if (f === 'src') return m.sourceStatus === '누락';
          if (f === 'dup') return m.dupStatus === '중복후보';
          if (f === 'todo') return m.reviewStatus === '검수대기';
          if (f === 'done') return m.reviewStatus === '확인완료';
          if (f === 'fix') return m.reviewStatus === '수정필요';
          if (f === 'off') return m.disabled;
          return true;
        });
      }
      if (s.sort === 'comp'){
        list.sort(function(a, b){
          var d = (b.completeness || 0) - (a.completeness || 0);
          if (d) return d;
          return matTier(a) - matTier(b) || matNameCmp(a, b);
        });
        out = list;
      } else {
        out = matSortRows(list, s.sort || 'pop');
      }
    }
    if (!state.matRowsMemo) state.matRowsMemo = {};
    state.matRowsMemo[kind] = { sig: sig, rows: out };
    return out;
  }

  /* ---- 홈 탭 · 검색 · 도구 줄 ---- */
  /* 분류(11) · 세부(중분류) · 브랜드 · 라인 칩. 고른 홈 탭·검수 필터 안에서 센다. */
  function matChipsHTML(kind){
    var s = matKindState(kind);
    var catCount = {};
    if (kind === 'lib' && s.cat === 'all'){
      var cpool = matBasePool(kind, { noSub: true });
      for (var c = 0; c < cpool.length; c++) catCount[cpool[c].category] = (catCount[cpool[c].category] || 0) + 1;
    }
    /* v38.19 — 연결 분류가 있는 항목은 `관련 분류`(연결된 분류 전체) · `전체 자재` · 분류별로 고른다. */
    var linkMode = (!s.lib && !!(state.matPick && state.matPick.mode === 'slot' && state.matLink && state.matLink.length));
    var scope = linkMode ? (state.matScope || 'link') : 'cat';
    var html = '<div class="cfilter">';
    if (linkMode){
      html += '<button type="button" class="' + (scope === 'link' ? 'on' : '') + '" data-act="mat-scope" data-scope="link">관련 분류</button>';
      html += '<button type="button" class="' + (scope === 'all' ? 'on' : '') + '" data-act="mat-scope" data-scope="all">전체 자재</button>';
    } else {
      html += '<button type="button" class="' + (s.cat === 'all' ? 'on' : '') + '" data-act="' + (kind === 'lib' ? 'lib-cat' : 'mat-cat') + '" data-cat="all">' + (kind === 'lib' ? '전체 ' + (matBasePool(kind, { noSub: true }).length) : '전체') + '</button>';
    }
    for (var i = 0; i < MAT_CATS.length; i++){
      var key = MAT_CATS[i][0];
      html += '<button type="button" class="' + (scope === 'cat' && s.cat === key ? 'on' : '') + '" data-act="' + (kind === 'lib' ? 'lib-cat' : 'mat-cat') + '" data-cat="' + key + '">' + esc(MAT_CATS[i][1])
        + (kind === 'lib' && s.cat === 'all' && catCount[key] ? ' ' + catCount[key] : '') + '</button>';
    }
    html += '</div>';
    /* 세부분류 — 대분류(또는 연결 분류가 하나)일 때만 */
    var order = (scope === 'cat') ? SUB_TYPE_ORDER[s.cat] : null;
    if (order && order.length){
      var subPool = matBasePool(kind, { noSub: true, noSeries: true });
      var cnt = {};
      for (var j = 0; j < subPool.length; j++) cnt[subPool[j].subType] = (cnt[subPool[j].subType] || 0) + 1;
      var cur = s.sub;
      var grouped = !s.lib && !cur && Array.isArray(state.matSubs) && state.matSubs.length;
      var subHtml = '<button type="button" class="' + (!cur && !grouped ? 'on' : '') + '" data-act="' + (kind === 'lib' ? 'lib-sub' : 'mat-sub') + '" data-sub="">분류 전체</button>';
      if (grouped){
        subHtml += '<button type="button" class="on" data-act="mat-subgroup" data-kind="' + kind + '">마루만</button>';
      }
      for (var v = 0; v < order.length; v++){
        var sub = order[v];
        var on = grouped ? false : (!!cur && (sub === cur || sub.indexOf(cur) >= 0 || cur.indexOf(sub) >= 0));
        subHtml += '<button type="button" class="' + (on ? 'on' : '') + '" data-act="' + (kind === 'lib' ? 'lib-sub' : 'mat-sub') + '" data-sub="' + esc(sub) + '">'
          + esc(sub) + (cnt[sub] ? ' ' + cnt[sub] : '') + '</button>';
      }
      html += '<div class="cfilter subrow">' + subHtml + '</div>';
    }
    /* 브랜드 — 지금 걸러진 목록에서 많은 순, 세라믹 4사는 앞에 */
    var brandPool = matBasePool(kind, { noBrand: true, noSeries: true });
    var brands = brandsWithPriority(brandPool, s.sub || '', 8);
    if (s.brand && brands.indexOf(s.brand) < 0) brands.unshift(s.brand);
    if (brands.length){
      var brow = '<button type="button" class="' + (!s.brand ? 'on' : '') + '" data-act="' + (kind === 'lib' ? 'lib-brand' : 'mat-brand') + '" data-brand="">전체 브랜드</button>';
      for (var b = 0; b < brands.length; b++){
        brow += '<button type="button" class="' + (s.brand === brands[b] ? 'on' : '') + '" data-act="' + (kind === 'lib' ? 'lib-brand' : 'mat-brand') + '" data-brand="' + esc(brands[b]) + '">' + esc(brands[b]) + '</button>';
      }
      html += '<div class="cfilter brandrow">' + brow + '</div>';
    }
    /* 라인(시리즈) — 브랜드를 골랐을 때만 */
    if (s.brand){
      var seriesPool = matBasePool(kind, { noSeries: true });
      var count = {}, seq = [];
      for (var q = 0; q < seriesPool.length; q++){
        var ser = seriesPool[q].series || '';
        if (!ser) continue;
        if (!has(count, ser)){ count[ser] = 0; seq.push(ser); }
        count[ser]++;
      }
      if (seq.length){
        seq.sort(function(a, b){ return count[b] - count[a] || a.localeCompare(b, 'ko'); });
        var curS = s.series || '';
        var sHtml = '<button type="button" class="' + (!curS ? 'on' : '') + '" data-act="' + (kind === 'lib' ? 'lib-series' : 'mat-series') + '" data-series="">전체 라인</button>';
        for (var z = 0; z < seq.length && z < 20; z++){
          sHtml += '<button type="button" class="' + (curS === seq[z] ? 'on' : '') + '" data-act="' + (kind === 'lib' ? 'lib-series' : 'mat-series') + '" data-series="' + esc(seq[z]) + '">'
            + esc(seq[z]) + (count[seq[z]] > 1 ? ' ' + count[seq[z]] : '') + '</button>';
        }
        html += '<div class="cfilter seriesrow">' + sHtml + '</div>';
      }
    }
    return html;
  }

  /* ---- 카드 · 목록 ---- */
  function matStarHTML(m){
    return '<button type="button" class="mstar' + (matIsFav(m.id) ? ' on' : '') + '" data-act="mat-fav" data-id="' + esc(m.id) + '" aria-label="즐겨찾기" aria-pressed="' + (matIsFav(m.id) ? 'true' : 'false') + '">'
      + '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="M12 3.4l2.65 5.4 5.95.85-4.3 4.2 1.02 5.93L12 16.98l-5.32 2.8 1.02-5.93-4.3-4.2 5.95-.85z"/></svg>'
      + '</button>';
  }
  function matCard2HTML(m, kind, opts){
    opts = opts || {};
    return mat4Card(m, kind, !!opts.on);
  }
  function matRowHTML(m, kind){
    var p = matNameParts(m);
    var src = mat4ImgSrc(m);
    var hex = (m.color && /^#[0-9a-fA-F]{3,8}$/.test(m.color)) ? m.color : '';
    return '<div class="mat-row" data-act="mat-detail" data-id="' + esc(m.id) + '" data-kind="' + kind + '" role="button" tabindex="0">'
      + '<span class="mat-sw mat-sw-lg imgbox' + (src ? '' : ' noimg') + '"' + (hex ? ' style="background:' + esc(hex) + '"' : '') + '>'
      +   '<span class="sw-fb">' + esc((m.categoryLabel || '제품').slice(0, 2)) + '</span>'
      +   (src ? '<img src="' + esc(src) + '" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">' : '')
      + '</span>'
      + '<span class="mat-main">'
      +   (p.brand || m.popularRank ? '<span class="m4-brand">' + (m.popularRank ? matPopBadge(m) : '') + esc(p.brand) + (m.series ? ' · ' + esc(m.series) : '') + '</span>' : '')
      +   '<span class="m4-name" style="min-height:0;-webkit-line-clamp:1">' + esc(p.name) + '</span>'
      +   '<span class="m4-spec" style="-webkit-line-clamp:1">' + esc([m.model, m.spec].filter(Boolean).join(' · ') || m.subType || m.categoryLabel || '') + '</span>'
      + '</span>'
      + '<span class="m4-cchips">' + mat4CardChip(m) + '</span>'
      + '<button type="button" class="mstar" style="position:static;background:none" data-act="mat-fav" data-id="' + esc(m.id) + '" aria-label="즐겨찾기">'
      +   '<svg viewBox="0 0 24 24" fill="' + (matIsFav(m.id) ? 'currentColor' : 'none') + '" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="M12 3.4l2.65 5.4 5.95.85-4.3 4.2 1.02 5.93L12 16.98l-5.32 2.8 1.02-5.93-4.3-4.2 5.95-.85z"/></svg>'
      + '</button>'
      + (kind === 'mat'
          ? (m.proposalOk
          ? '<button type="button" class="btn sm primary" style="flex:0 0 auto;height:32px;padding:0 10px;font-size:11px" data-act="mat-pick" data-id="' + esc(m.id) + '">넣기</button>'
          : '<button type="button" class="btn sm" style="flex:0 0 auto;height:32px;padding:0 10px;font-size:11px" disabled title="' + (m.inspectionStatus === '검수완료' ? '전구·부속은 제안서에 넣지 않습니다' : '검수 완료 자재만 제안서에 넣을 수 있어요') + '">' + (m.inspectionStatus === '검수완료' ? '부속' : '검수 전') + '</button>')
          : '')
      + '</div>';
  }
  function matEmptyHTML(kind){
    var s = matKindState(kind);
    if (!state.matLoaded && !matAll().length) return '<div class="m4-empty"><b>자재 목록을 불러오는 중…</b>자재 카탈로그를 한 번만 받습니다.</div>';
    if (s.home === 'fav') return '<div class="m4-empty"><b>아직 즐겨찾기가 없어요</b>카드 오른쪽 위 <b>별</b>을 눌러 담아 두면 여기 모입니다.</div>';
    if (s.home === 'recent') return '<div class="m4-empty"><b>최근에 본 제품이 없어요</b>제품을 눌러 상세를 보면 여기에 쌓입니다.</div>';
    if (s.home === 'pop') return '<div class="m4-empty"><b>이 조건의 인기·추천 자재가 없어요</b>전체에서 다시 찾아보세요.</div>';
    if (matProposalGateOn(kind)) return '<div class="m4-empty"><b>검수 완료 자재가 없어요</b>고객 제안서에는 검수 완료 자재만 넣을 수 있어요. 위 <b>전체 보기</b>로 검수 전 자재를 확인하거나 직접 입력으로 넣어 주세요.'
      + ((s.cat && s.cat !== 'all') ? '<br><button type="button" class="btn sm ghost" data-act="' + (kind === 'lib' ? 'lib-cat' : 'mat-cat') + '" data-cat="all">전체 분류에서 찾기</button>' : '')
      + (s.q ? '<br><button type="button" class="btn sm ghost" data-act="mat-search-clear" data-kind="' + kind + '">검색어 지우기</button>' : '')
      + '<br><button type="button" class="btn sm ghost" data-act="mat-gate-toggle">전체 보기</button></div>';
    return '<div class="m4-empty"><b>찾는 자재가 없어요</b>브랜드·제품명·코드로 다시 검색하거나 '
      + (s.lib ? '제품 관리' : '직접 입력') + '으로 넣을 수 있어요.'
      + (s.cat && s.cat !== 'all' ? '<br><button type="button" class="btn sm ghost" data-act="' + (kind === 'lib' ? 'lib-cat' : 'mat-cat') + '" data-cat="all">전체 분류에서 찾기</button>' : '')
      + (s.q ? '<br><button type="button" class="btn sm ghost" data-act="mat-search-clear" data-kind="' + kind + '">검색어 지우기</button>' : '') + '</div>';
  }
  function matDupGroupsHTML(rows){
    var map = {}, order = [];
    for (var i = 0; i < rows.length; i++){
      var k = rows[i].dupKey || '(키 없음)';
      if (!has(map, k)){ map[k] = []; order.push(k); }
      map[k].push(rows[i]);
    }
    order.sort(function(a, b){ return map[b].length - map[a].length || a.localeCompare(b, 'ko'); });
    var html = '';
    for (var j = 0; j < order.length; j++){
      var grp = map[order[j]];
      html += '<div class="mgroup-h"><b>' + esc(order[j]) + '</b><span>' + grp.length + '종 · 동일성 판정 필요</span></div>'
        + '<div class="m4-grid" style="margin-bottom:14px">' + grp.map(function(m){ return mat4Card(m, 'lib', state.matSel === m.id); }).join('') + '</div>';
    }
    return html;
  }
  function matListHTMLWith(kind, rows){
    if (!rows.length) return matEmptyHTML(kind);
    var limit = matShownOf(kind);
    var shown = rows.slice(0, limit);
    var mode = (kind === 'lib' ? state.libView : state.matView) || 'grid';
    var sel = state.matSel || '';
    var html;
    if (kind === 'lib' && state.libFilter === 'dup'){
      html = matDupGroupsHTML(shown);
    } else if (mode === 'list'){
      html = '<div class="m4-list">' + shown.map(function(m){ return matRowHTML(m, kind); }).join('') + '</div>';
    } else {
      html = '<div class="m4-grid">' + shown.map(function(m){
        return mat4Card(m, kind, sel === m.id);
      }).join('') + '</div>';
    }
    /* v40.44 — PC는 `더 보기` 대신 페이지 번호로 넘긴다(한 페이지 48종). 폰은 기존 더 보기 그대로. */
    if (rows.length > MAT_PAGE && typeof mat4IsWide === 'function' && mat4IsWide()){
      var totalP = Math.ceil(rows.length / MAT_PAGE);
      var curP = Math.min(totalP - 1, Math.floor((limit - 1) / MAT_PAGE));
      var from = Math.max(0, Math.min(curP - 2, totalP - 5));
      var pages = '';
      for (var pi = from; pi < Math.min(totalP, from + 5); pi++){
        pages += '<button type="button" class="m4-pg' + (pi === curP ? ' on' : '') + '" data-act="mat-page" data-kind="' + kind + '" data-page="' + pi + '"'
          + (pi === curP ? ' aria-current="page"' : '') + '>' + (pi + 1) + '</button>';
      }
      html += '<div class="m4-pager">'
        + '<button type="button" class="m4-pg prev" data-act="mat-page" data-kind="' + kind + '" data-page="' + Math.max(0, curP - 1) + '"' + (curP === 0 ? ' disabled' : '') + ' aria-label="이전 페이지">‹</button>'
        + pages
        + '<button type="button" class="m4-pg next" data-act="mat-page" data-kind="' + kind + '" data-page="' + Math.min(totalP - 1, curP + 1) + '"' + (curP >= totalP - 1 ? ' disabled' : '') + ' aria-label="다음 페이지">›</button>'
        + '<p>' + rows.length.toLocaleString('ko-KR') + '종 · ' + (curP + 1) + ' / ' + totalP + ' 페이지</p></div>';
    } else if (rows.length > shown.length){
      html += '<div class="m4-more"><button type="button" data-act="' + (kind === 'lib' ? 'lib-more' : 'mat-more') + '">더 보기 · 남은 ' + (rows.length - shown.length).toLocaleString('ko-KR') + '종</button>'
        + '<p>' + rows.length.toLocaleString('ko-KR') + '종 중 ' + shown.length + '종 표시</p></div>';
    } else if (rows.length > MAT_PAGE){
      html += '<div class="m4-more"><p>' + rows.length.toLocaleString('ko-KR') + '종 모두 보이는 중</p></div>';
    }
    return html;
  }

  /* ---- 자재 고르기 시트 (v38.17) ---- */
  function openMatPicker(cfg){
    if (!state.canEdit || PARTNER_MODE || CLIENT_MODE) return;
    state.matPick = cfg;
    state.matShowAll = false;   /* v39.90 — 제안서 자재 고르기는 검수 완료만 보여 주고 시작한다 */
    state.mpStage = '';
    state.matQuery = '';
    state.matSeries = '';          /* 이전에 고른 라인·브랜드가 남아 목록이 비던 문제 */
    state.matBrand = '';
    state.matSub = '';
    state.matSubs = null;
    state.matSubExact = false;
    state.matMaxMm = 0;   /* v40.39 — 포인트타일 규격 상한은 항목을 열 때마다 초기화한다 */
    state.matHome = 'all';
    state.matLink = null;
    state.matScope = 'cat';
    state.matSplit = '';
    state.matFinish = '';
    state.matColor = '';
    state.matSize = '';
    state.matThick = '';
    state.mpExist = null;
    state.mpFacet = '';
    state.matSel = '';
    state.m4open = '';
    state.matRowsMemo = null;
    if (cfg.mode === 'slot'){
      var sp0 = propSpaceOf(cfg.space);
      var ffStart = sp0 ? finFiltersOf(sp0, cfg.item) : { f: [], noLink: true };
      finPickLinkScope(ffStart);
      state.matSplit = mpSplitFromLink(ffStart);
      mpFallbackCheck();
    } else {
      var slotFilter = cfg.mode === 'common'
        ? slotDefaultFilter('common', ((commonItemOf(commonProposal(), cfg.itemId) || {}).slot) || '')
        : { cat: (cfg.mode === 'grout' ? 'grout' : 'all') };
      state.matCat = slotFilter.cat || 'all';
      state.matSub = slotFilter.sub || '';
      state.matSubs = Array.isArray(slotFilter.subs) ? slotFilter.subs.slice() : null;
      state.matSubExact = !!slotFilter.exact;
      state.matScope = (state.matCat && state.matCat !== 'all') ? 'cat' : 'all';
    }
    state.matShown = MAT_PAGE;
    state.matCustomForm = null;
    var ov = document.getElementById('matOverlay');
    if (!ov) return;
    var sheet = ov.querySelector('.sheet');
    if (sheet) sheet.classList.add('m4-sheet');
    mpFallbackCheck();
    renderMatSheet();
    ov.hidden = false;
    document.body.classList.add('modal-open');
    if (!state.matLoaded) loadMaterials().then(function(){ if (state.matPick){ mpFallbackCheck(); renderMatSheet(); } });
  }
  function renderMatSheet(){
    var body = document.getElementById('matSheetBody');
    if (!body || !state.matPick) return;
    var sheet = body.closest ? body.closest('.sheet') : null;
    var titleEl = document.getElementById('matSheetTitle');
    var subEl = document.getElementById('matSheetSub');
    if (state.matPick.mode === 'img'){
      if (sheet) sheet.classList.remove('m4-sheet');
      if (titleEl) titleEl.textContent = '대표 이미지';
      if (subEl) subEl.textContent = state.matPick.title || '';
      var coverTargetSite = (state.matPick.space === '__cover' || state.matPick.space === '__home_hero')
        ? (state.coverTargetSiteId && state.coverTargetSiteId !== '__new__' ? siteById(state.coverTargetSiteId) : currentSite())
        : currentSite();
      var photos = (state.coverTargetSiteId === '__new__' || !coverTargetSite) ? [] : sitePhotos(coverTargetSite);
      var cur0 = (state.matPick.space === '__cover' || state.matPick.space === '__home_hero')
        ? (state.coverTargetSiteId === '__new__'
            ? (state.newSiteCoverId || '')
            : (coverTargetSite ? (proposalOf(coverTargetSite).images.__cover || '') : (state.homeHeroImage || '')))
        : (coverTargetSite ? (proposalOf(coverTargetSite).images[state.matPick.space] || '') : '');
      body.innerHTML = (photos.length
        ? '<p class="mat-note" style="margin:0 0 8px">이 현장에 올린 사진에서 고르거나, 기기에서 새로 올릴 수 있어요.</p>'
          + '<div class="pimg-grid">' + photos.slice(0, 40).map(function(ph){
              return '<button type="button" class="pimg' + (cur0 === ph.id ? ' on' : '') + '" data-act="prop-img-pick" data-id="' + esc(ph.id) + '">'
                + '<img src="/api/photo?id=' + esc(ph.id) + '" alt="" loading="lazy" decoding="async"></button>';
            }).join('') + '</div>'
        : '<p class="mat-note" style="margin:0 0 8px">' + (state.matPick.space === '__home_hero' ? '기기에서 새 배너 이미지를 올리거나 기본 이미지로 되돌릴 수 있어요.' : '아직 이 현장에 올린 사진이 없어요. 기기에서 이미지를 올려 주세요.') + '</p>')
        + '<div class="ms-acts">'
        +   '<button type="button" class="btn sm primary" data-act="prop-img-upload">기기에서 사진 올리기</button>'
        +   (cur0 ? '<button type="button" class="btn sm ghost" data-act="prop-img-clear" data-space="' + esc(state.matPick.space) + '">이미지 지우기</button>' : '')
        + '</div>';
      return;
    }
    if (sheet) sheet.classList.add('m4-sheet');
    if (titleEl) titleEl.textContent = '자재 고르기';
    if (subEl) subEl.textContent = pickTitle();
    /* 이 자리에 이미 정해 둔 자재가 있으면 상세 패널에 먼저 보여 준다. */
    if (!state.matSel){
      var cur = pickSlotMaterial();
      if (cur){
        var cid = String(cur.materialId || cur.id || '');
        if (cid && matById(cid)) state.matSel = cid;
      }
    }
    body.innerHTML = mat4HTML('mat');
    if (!state.matLoaded) loadMaterials().then(function(){ if (state.matPick) renderMatSheet(); });
  }

  /* ---- 제품 상세 ---- */
  function openMatDetail(id, kind){
    var m = matById(id);
    if (!m) return;
    state.matDetail = { id: id, kind: kind === 'lib' ? 'lib' : 'mat' };
    state.matDetailSlot = '';
    matPushRecent(id);
    renderMatDetail();
    var ov = document.getElementById('matDetailOverlay');
    if (ov) ov.hidden = false;
    document.body.classList.add('modal-open');
  }
  function closeMatDetail(){
    var ov = document.getElementById('matDetailOverlay');
    if (ov) ov.hidden = true;
    state.matDetail = null;
    if (!document.querySelector('.overlay:not([hidden]), .pv-overlay:not([hidden]), .sheetwrap:not([hidden])')) document.body.classList.remove('modal-open');
  }
  function matSlotOptionsHTML(m){
    var site = currentSite();
    if (!site) return '';
    var p = proposalOf(site);
    var list = spacesOf(p);
    var rows = [], best = '', bestScore = 0;
    for (var i = 0; i < list.length; i++){
      var sp = list[i];
      var slots = slotsOf(p, sp);
      for (var j = 0; j < slots.length; j++){
        var v = propSlotOf(p, sp.key, slots[j][0]);
        var val = sp.key + '|' + slots[j][0];
        /* 같은 분류면 2점, 세부분류까지 맞으면 3점 — 가장 잘 맞는 칸을 먼저 골라 둔다. */
        if (m && m.category){
          var ff0 = finFiltersOf(sp, slots[j][0]);
          var sc0 = 0;
          (ff0 && ff0.f ? ff0.f : []).forEach(function(f0){
            if (matCatKey(f0.cat) !== m.category) return;
            sc0 = Math.max(sc0, 2);
            if (m.subType && ((Array.isArray(f0.subs) && f0.subs.indexOf(m.subType) >= 0)
              || (f0.sub && (m.subType.indexOf(f0.sub) >= 0 || f0.sub.indexOf(m.subType) >= 0)))) sc0 = 3;
          });
          if (sc0 > bestScore){ bestScore = sc0; best = val; }
        }
        rows.push({ val: val, txt: sp.ko + ' · ' + slots[j][1] + (v ? ' — ' + (v.brand || v.name || v.model || '') : '') });
      }
    }
    var html = (rows.length && !best && !state.matDetailSlot) ? '<option value="" selected>— 적용할 항목 선택 —</option>' : '';
    for (var k = 0; k < rows.length; k++){
      var sel = state.matDetailSlot ? (state.matDetailSlot === rows[k].val) : (best === rows[k].val);
      html += '<option value="' + esc(rows[k].val) + '"' + (sel ? ' selected' : '') + '>' + esc(rows[k].txt) + '</option>';
    }
    return html;
  }
  function renderMatDetail(){
    var body = document.getElementById('matDetailBody');
    var d = state.matDetail;
    if (!body || !d) return;
    var m = matById(d.id);
    if (!m){ body.innerHTML = '<div class="m4-empty">제품을 찾지 못했어요.</div>'; return; }
    var titleEl = document.getElementById('matDetailTitle');
    var subEl = document.getElementById('matDetailSub');
    if (titleEl) titleEl.textContent = m.categoryLabel || '제품 상세';
    if (subEl) subEl.textContent = m.brand || '';
    state.matSel = m.id;
    body.innerHTML = matDetailHTML(m, d.kind, 'modal');
  }

  /* ---- 비교 ---- */
  function openMatCompare(){
    if (!matCompareList().length){ toast('카드 왼쪽 위 비교 버튼으로 담아 주세요'); return; }
    renderMatCompare();
    var ov = document.getElementById('matCompareOverlay');
    if (ov) ov.hidden = false;
    document.body.classList.add('modal-open');
  }
  function closeMatCompare(){
    var ov = document.getElementById('matCompareOverlay');
    if (ov) ov.hidden = true;
    if (!document.querySelector('.overlay:not([hidden]), .pv-overlay:not([hidden]), .sheetwrap:not([hidden])')) document.body.classList.remove('modal-open');
  }
  function renderMatCompare(){
    var body = document.getElementById('matCompareBody');
    if (!body) return;
    var ids = matCompareList();
    var list = [];
    for (var i = 0; i < ids.length; i++){ var mm = matById(ids[i]); if (mm) list.push(mm); }
    var subEl = document.getElementById('matCompareSub');
    if (subEl) subEl.textContent = list.length + '개';
    if (!list.length){ body.innerHTML = '<div class="mempty">비교할 제품을 카드의 <b>비교</b> 버튼으로 담아 주세요.<br>한 번에 2~4개까지 나란히 볼 수 있어요.</div>'; return; }
    var pick = state.matPick;
    var canPick = !!(pick && (pick.mode === 'slot' || pick.mode === 'grout' || pick.mode === 'extra' || pick.mode === 'manual'));
    var cell = function(m, fn){ return fn(m) || '<span style="color:#C6C1BA">—</span>'; };
    var head = '<tr><th></th>' + list.map(function(m){
      var src = matImageSrc(m.image);
      var hex = (m.color && /^#[0-9a-fA-F]{3,8}$/.test(m.color)) ? m.color : '';
      return '<th><div class="cimg"' + (hex ? ' style="background:' + esc(hex) + '"' : '') + '>'
        + (src ? '<img src="' + esc(src) + '" alt="" loading="lazy" referrerpolicy="no-referrer">' : '<span class="sw-fb">' + esc((m.categoryLabel || '').slice(0, 2)) + '</span>')
        + '</div><div class="cnm">' + esc(m.name || m.model) + '</div><div class="cbr">' + (m.brand ? esc(m.brand) : '&nbsp;') + '</div>'
        + '<button type="button" class="cdel" data-act="mat-compare-del" data-id="' + esc(m.id) + '">빼기</button>'
        + (canPick ? '<button type="button" class="capply" data-act="mat-compare-apply" data-id="' + esc(m.id) + '">선택하기</button>' : '')
        + '</th>';
    }).join('') + '</tr>';
    /* 내부 수집 메모·완성률·검수 상태는 비교표에 내보내지 않는다(대표 지시). */
    var rows = [
      ['제품 코드', function(m){ return m.model; }],
      ['시리즈', function(m){ return m.series; }],
      ['색상', function(m){ return [m.colorName || mpColorFamily(m), m.colorName ? mpColorFamily(m) : ''].filter(function(x, i, a){ return x && a.indexOf(x) === i; }).join(' · '); }],
      ['사이즈', function(m){ return matDimTag(m); }],
      ['두께', function(m){ return matThickTag(m); }],
      ['규격', function(m){ return m.spec; }],
      ['분류', function(m){ return [m.categoryLabel, m.subType].filter(Boolean).join(' · '); }],
      ['사진', function(m){ return m.imgStatus === '누락' ? '없음' : '있음'; }]
    ];
    var tbody = rows.map(function(r){
      return '<tr><th>' + r[0] + '</th>' + list.map(function(m){ return '<td>' + cell(m, r[1]) + '</td>'; }).join('') + '</tr>';
    }).join('');
    body.innerHTML = '<div class="mcmpwrap"><table class="mcmp"><thead>' + head + '</thead><tbody>' + tbody + '</tbody></table></div>'
      + '<div class="ms-acts"><button type="button" class="btn sm ghost" data-act="mat-compare-clear">비교 비우기</button>'
      + '<button type="button" class="btn sm" data-act="mat-compare-close">닫기</button></div>';
  }

  /* ---- 자재 라이브러리 (v38.17) ---- */
  function renderMaterialsView(view){
    if (!state.canEdit || PARTNER_MODE || CLIENT_MODE){
      view.innerHTML = '<div class="empty"><h2>관리자만 볼 수 있어요</h2></div>';
      return;
    }
    /* v40 — 라이브러리는 3단 작업 공간으로 그린다(좌 분류 · 중 목록 · 우 상세). */
    if (!state.matSel) state.matSel = '';
    paintView(view, mat4HTML('lib'));
    if (!state.matLoaded) loadMaterials().then(function(){ if (state.tab === 'materials') render(); });
  }

  /* 고객 자재 보드 — 현재 현장의 모든 슬롯과 고른 자재. 누르면 그 슬롯의 자재 고르기가 열린다. */
  function matBoardSectionHTML(site){
    var p = proposalOf(site);
    var spList = spacesOf(p);
    var i, j;
    var total = 0, done = 0;
    for (i = 0; i < spList.length; i++){
      var slots0 = slotsOf(p, spList[i]);
      for (j = 0; j < slots0.length; j++){ total++; if (propSlotOf(p, spList[i].key, slots0[j][0])) done++; }
    }
    var head = '<div class="msec-h"><b>고객 자재 보드</b><span>' + esc(site.name || '현장') + ' · ' + done + '/' + total + ' 선택</span>'
      + '<button type="button" class="btn sm ghost msec-prop" data-act="prop-open-finish">고객 제안서</button>'
      + '<button type="button" class="btn sm ghost" data-act="lib-board">' + (state.libBoard ? '접기' : '펼치기') + '</button></div>';
    if (!state.libBoard) return head;
    var html = head + '<div class="mboard-grid">';
    for (i = 0; i < spList.length; i++){
      var sp = spList[i];
      var slots = slotsOf(p, sp);
      var rows = '';
      var n = 0;
      for (j = 0; j < slots.length; j++){
        var v = propSlotOf(p, sp.key, slots[j][0]);
        if (v) n++;
        rows += '<button type="button" class="mboard-row' + (v ? ' on' : '') + '" data-act="mat-board-slot" data-space="' + esc(sp.key) + '" data-item="' + esc(slots[j][0]) + '">'
          + '<span class="kb">' + esc(slots[j][1]) + '</span>'
          + (v ? matSwatchHTML(v, 'sw') : '<span class="sw imgbox noimg" style="background:#F8F8F7"><span class="sw-fb" style="font-size:9px">—</span></span>')
          + '<span class="bv"><b>' + esc(v ? matTitle(v) : '선택하기') + '</b>'
          +   '<small>' + esc(v ? ([v.model, v.spec].filter(Boolean).join(' · ') || v.categoryLabel || '') : (v && v.status === 'todo' ? '미정' : '아직 고르지 않음')) + '</small></span>'
          + (v && v.status === 'todo' ? '<span class="chip st-todo">미정</span>' : '')
          + '<span class="bg">' + (v ? '›' : '+') + '</span>'
          + '</button>';
      }
      if (!rows) continue;
      html += '<div class="mboard-grp"><div class="mgroup-h"><b>' + esc(sp.ko) + '</b><span>' + n + '/' + slots.length + '</span></div><div class="mboard">' + rows + '</div></div>';
    }
    return html + '</div>';
  }

  /* 데이터 품질 대시보드 — 13,277종 기준을 그대로 센다. */
  function matQualityHTML(all){
    var i;
    var total = all.length;
    var img = 0, spec = 0, code = 0, series = 0, src = 0, dup = 0, todo = 0, done = 0, fix = 0, off = 0, sum = 0;
    var vok = 0, vrt = 0, vrest = 0;
    var groups = {};
    for (i = 0; i < total; i++){
      var m = all[i];
      if (m.imgStatus === '누락') img++;
      if (m.specStatus === '누락') spec++;
      if (m.codeStatus === '누락') code++;
      if (m.seriesStatus === '누락') series++;
      if (m.sourceStatus === '누락') src++;
      if (m.dupStatus === '중복후보'){ dup++; groups[m.dupKey || '-'] = 1; }
      if (m.reviewStatus === '확인완료') done++;
      else if (m.reviewStatus === '수정필요') fix++;
      else if (m.reviewStatus === '검수대기') todo++;
      if (m.disabled) off++;
      /* v38.32 — DB 3.0 자료 확인 축(검증 완료 / 유통 확인 / 그 외). 수동 검수 표시와는 다른 축이라 함께 보여 준다. */
      if (m.verifyStatus === '검증 완료') vok++;
      else if (m.verifyStatus === '유통 확인') vrt++;
      else if (m.verifyStatus) vrest++;
      sum += (m.completeness || 0);
    }
    var avg = total ? Math.round((sum / total) * 1000) / 10 : 0;
    var box = function(n, label, cls){ return '<div class="mqbox' + (cls ? ' ' + cls : '') + '"><b>' + n.toLocaleString('ko-KR') + '</b><span>' + esc(label) + '</span></div>'; };
    var mineN = (state.matOverrides && typeof state.matOverrides === 'object') ? Object.keys(state.matOverrides).length : 0;
    var html = '<div class="msec-h"><b>데이터 품질</b><span>3.0 정비본 · 완성률 ' + avg + '% · 중복 후보 ' + Object.keys(groups).length + '그룹 · 내가 고친 제품 ' + mineN + '</span></div>'
      + '<div class="mq">'
      +   box(total, '전체 제품')
      +   box(img, '이미지 누락', img ? 'warn' : 'good')
      +   box(spec, '규격 누락', spec ? 'warn' : 'good')
      +   box(code, '제품 코드 누락')
      +   box(series, '시리즈 누락')
      +   box(src, '출처 누락')
      +   box(dup, '중복 후보', dup ? 'warn' : 'good')
      +   box(todo, '검수대기')
      +   box(done, '확인완료', 'good')
      +   box(fix, '수정필요', fix ? 'warn' : '')
      +   box(off, '비활성')
      +   box((state.matOverrides && typeof state.matOverrides === 'object' ? Object.keys(state.matOverrides).length : 0), '내가 고친 제품')
      + '</div>'
      + '<p class="mat-note" style="margin:6px 0 0">자료 확인 — 검증 완료 <b>' + vok.toLocaleString('ko-KR') + '</b> · 유통 확인 <b>' + vrt.toLocaleString('ko-KR') + '</b> · 그 외 ' + vrest.toLocaleString('ko-KR') + '</p>';
    /* v40 — 검수 5상태 + 누락 5종을 한 벌로. (중복 후보는 API 로 고칠 수 없어 읽기 전용) */
    var filters = [['', '전체'], ['todo', '검수대기 ' + todo], ['done', '확인완료 ' + done], ['fix', '수정필요 ' + fix],
      ['off', '비활성 ' + off], ['dup', '중복 후보 ' + dup]];
    var gaps = [['img', '사진 없음 ' + img], ['spec', '규격 없음 ' + spec], ['code', '코드 없음 ' + code],
      ['series', '시리즈 없음 ' + series], ['src', '출처 없음 ' + src]];
    html += '<div class="mgroup-h"><b>검수 상태</b><span>5가지 · 중복 후보는 읽기 전용</span></div><div class="mqfilter">';
    for (i = 0; i < filters.length; i++){
      html += '<button type="button" class="' + (state.libFilter === filters[i][0] ? 'on' : '') + '" data-act="lib-filter" data-filter="' + filters[i][0] + '">' + esc(filters[i][1]) + '</button>';
    }
    html += '</div><div class="mgroup-h"><b>누락 항목</b><span>5가지</span></div><div class="mqfilter">';
    for (i = 0; i < gaps.length; i++){
      html += '<button type="button" class="' + (state.libFilter === gaps[i][0] ? 'on' : '') + '" data-act="lib-filter" data-filter="' + gaps[i][0] + '">' + esc(gaps[i][1]) + '</button>';
    }
    html += '</div>';
    if (state.libFilter){
      var allF = filters.concat(gaps);
      html += '<p class="mat-note" style="margin-top:-4px">' + esc((function(){ for (var k = 0; k < allF.length; k++) if (allF[k][0] === state.libFilter) return allF[k][1]; return '전체'; })()) + '만 보고 있어요. “전체”를 누르면 전체 목록으로 돌아갑니다.</p>';
    }
    /* 브랜드별 관리 — 제품 수·사진/규격 누락을 보고 그 브랜드만 걸러 본다. */
    var bcount = {}, bmiss = {}, border = [];
    for (i = 0; i < total; i++){
      var bm = all[i];
      var bn = bm.brand || '(브랜드 없음)';
      if (!has(bcount, bn)){ bcount[bn] = 0; bmiss[bn] = 0; border.push(bn); }
      bcount[bn]++;
      if (bm.imgStatus === '누락' || bm.specStatus === '누락') bmiss[bn]++;
    }
    border.sort(function(a, b){ return bcount[b] - bcount[a] || a.localeCompare(b, 'ko'); });
    html += '<div class="mgroup-h"><b>브랜드별</b><span>' + border.length + '개 브랜드 · 제품 수 순</span></div><div class="mqfilter">';
    for (i = 0; i < border.length && i < 18; i++){
      var bn2 = border[i];
      html += '<button type="button" class="' + (state.libBrand === bn2 ? 'on' : '') + '" data-act="lib-brand" data-brand="' + esc(bn2) + '">'
        + esc(bn2) + ' ' + bcount[bn2] + (bmiss[bn2] ? ' · 누락 ' + bmiss[bn2] : '') + '</button>';
    }
    html += '</div>';
    return html;
  }

  /* 관리자 — 기본 카탈로그 제품 수정/검수 (오버라이드) */
  function matOverrideFormHTML(m){
    if (!m || !m.id) return '';
    var raw = matRawOf(m.id);
    var cats = MAT_CATS.map(function(c){
      return '<option value="' + c[0] + '"' + ((m.category || '') === c[0] ? ' selected' : '') + '>' + esc(c[1]) + '</option>';
    }).join('');
    var st = m.reviewStatus || '검수대기';
    var stOpt = ['검수대기', '확인완료', '수정필요'].map(function(v){
      return '<option value="' + v + '"' + (st === v ? ' selected' : '') + '>' + v + '</option>';
    }).join('');
    /* 이 필드가 원본과 다를 때만 `원본: … · 되돌리기` 한 줄을 붙인다(허용 필드 안에서만). */
    var orig = function(f, label){
      if (!raw || !matFieldDiff(m, raw, f)) return '';
      var v = matRawVal(raw, f);
      if (f === 'disabled') v = v ? '비활성' : '사용 중';
      return '<div class="ovr-orig"><span>원본 <b>' + esc(v || '(비어 있음)') + '</b></span>'
        + '<button type="button" data-act="lib-ovr-field" data-id="' + esc(m.id) + '" data-field="' + f + '">이 항목 되돌리기</button></div>';
    };
    var nDiff = 0;
    ['brand','series','name','model','category','sub_type','review_status','disabled','spec','color_hex','color_name','image_url','source_url','note','review_note'].forEach(function(f){
      if (raw && matFieldDiff(m, raw, f)) nDiff++;
    });
    return '<div class="cform mat-form m4-ovrform">'
      + '<div class="ms-head" style="margin-bottom:6px"><b>' + esc(m.name || m.model) + '</b><span>' + esc(m.id) + (m.override ? ' · 수정 ' + nDiff + '개 항목' : ' · 원본 그대로') + '</span></div>'
      + '<form data-form="mat-ovr" data-id="' + esc(m.id) + '" novalidate>'
      +   '<div class="ovr-grp"><h3>① 기본 정보</h3>'
      +     '<div class="two">'
      +       '<label class="field"><span>브랜드</span><input name="brand" maxlength="40" value="' + esc(m.brand) + '">' + orig('brand','브랜드') + '</label>'
      +       '<label class="field"><span>시리즈</span><input name="series" maxlength="40" value="' + esc(m.series) + '">' + orig('series','시리즈') + '</label>'
      +     '</div>'
      +     '<label class="field"><span>제품명</span><input name="name" maxlength="60" value="' + esc(m.name) + '">' + orig('name','제품명') + '</label>'
      +     '<label class="field"><span>제품 코드</span><input name="model" maxlength="40" value="' + esc(m.model) + '">' + orig('model','제품 코드') + '</label>'
      +   '</div>'
      +   '<div class="ovr-grp"><h3>② 분류 · 검증</h3>'
      +     '<div class="two">'
      +       '<label class="field"><span>분류</span><select name="category">' + cats + '</select>' + orig('category','분류') + '</label>'
      +       '<label class="field"><span>세부분류</span><input name="sub_type" maxlength="40" value="' + esc(m.subType) + '">' + orig('sub_type','세부분류') + '</label>'
      +     '</div>'
      +     '<div class="two">'
      +       '<label class="field"><span>검수상태</span><select name="review_status">' + stOpt + '</select>' + orig('review_status','검수상태') + '</label>'
      +       '<label class="checkrow" style="display:flex;align-items:center;gap:8px;margin:22px 0 2px;font-size:12px;font-weight:750">'
      +         '<input type="checkbox" name="disabled"' + (m.disabled ? ' checked' : '') + ' style="width:18px;height:18px"> 비활성(고르기 목록에서 숨김)'
      +       '</label>'
      +     '</div>'
      +     orig('disabled','비활성')
      +   '</div>'
      +   '<div class="ovr-grp"><h3>③ 규격 · 색상</h3>'
      +     '<label class="field"><span>규격</span><input name="spec" maxlength="80" value="' + esc(m.spec) + '">' + orig('spec','규격') + '</label>'
      +     '<div class="two">'
      +       '<label class="field"><span>색상 코드</span><input name="color_hex" maxlength="16" value="' + esc(m.color) + '" placeholder="#RRGGBB">' + orig('color_hex','색상 코드') + '</label>'
      +       '<label class="field"><span>색상명</span><input name="color_name" maxlength="16" value="' + esc(m.colorName) + '">' + orig('color_name','색상명') + '</label>'
      +     '</div>'
      +   '</div>'
      +   '<div class="ovr-grp"><h3>④ 사진 · 출처 · 메모</h3>'
      +     '<label class="field"><span>이미지 URL</span><input name="image_url" maxlength="320" value="' + esc(m.image) + '" placeholder="https://…">' + orig('image_url','이미지 URL') + '</label>'
      +     '<label class="field"><span>공식 출처 URL</span><input name="source_url" maxlength="300" value="' + esc(m.source) + '" placeholder="https://…">' + orig('source_url','공식 출처') + '</label>'
      +     '<label class="field"><span>설명 · 비고</span><input name="note" maxlength="160" value="' + esc(m.note) + '">' + orig('note','설명') + '</label>'
      +     '<label class="field"><span>검수 메모</span><input name="review_note" maxlength="200" value="' + esc(m.reviewNote) + '">' + orig('review_note','검수 메모') + '</label>'
      +   '</div>'
      +   '<p class="err" hidden></p>'
      +   '<div class="cform-actions">'
      +     '<button type="submit" class="btn primary sm">저장</button>'
      +     '<button type="button" class="btn ghost sm" data-act="lib-ovr-cancel">취소</button>'
      +     (m.override ? '<button type="button" class="btn ghost sm" data-act="lib-ovr-reset" data-id="' + esc(m.id) + '">원본으로</button>' : '')
      +   '</div>'
      + '</form></div>';
  }
  async function submitMatOverride(form){
    var id = form.getAttribute('data-id') || '';
    var m = matById(id);
    if (!m) return;
    var v = function(n){ var el = form.elements[n]; return el ? String(el.value || '').replace(/\s+/g, ' ').trim() : ''; };
    var raw = null;
    var rb = Array.isArray(state.matRawBase) ? state.matRawBase : [];
    for (var i = 0; i < rb.length; i++) if (rb[i].id === id){ raw = rb[i]; break; }
    var patch = {
      brand: v('brand'), name: v('name'), model: v('model'), spec: v('spec'), series: v('series'),
      sub_type: v('sub_type'), color_hex: v('color_hex'), color_name: v('color_name'),
      image_url: v('image_url'), source_url: v('source_url'), note: v('note'),
      review_note: v('review_note'), category: v('category'),
      review_status: v('review_status') || '검수대기',
      inspection_status: ({ '확인완료': '검수완료', '수정필요': '검수보류' })[v('review_status')] || '검수대기',
      disabled: !!(form.elements.disabled && form.elements.disabled.checked)
    };
    var out = {};
    if (raw){
      var pairs = [['brand', 'brand'], ['name', 'name'], ['model', 'model'], ['spec', 'spec'], ['series', 'series'],
        ['sub_type', 'sub_type'], ['color_hex', 'color_hex'], ['color_name', 'color_name'],
        ['image_url', 'image_url'], ['source_url', 'source_url'], ['note', 'note'], ['category', 'category']];
      for (var k = 0; k < pairs.length; k++){
        var f = pairs[k][0];
        if (String(patch[f] || '') !== String(raw[pairs[k][1]] || '')) out[f] = patch[f];
      }
      if (patch.review_status !== (raw.review_status || '검수대기')) out.review_status = patch.review_status;
      if (patch.inspection_status !== (raw.inspection_status || '검수대기')) out.inspection_status = patch.inspection_status;
      if (patch.review_note !== (raw.review_note || '')) out.review_note = patch.review_note;
      if (patch.disabled) out.disabled = true;
    } else {
      out = patch;
    }
    if (!out.name && !out.brand && !out.model && !out.spec && !Object.keys(out).length){
      toast('바뀐 내용이 없어요');
      return;
    }
    await matSaveOverride(id, out, '제품 정보를 저장했어요');
  }
  /* 즐겨찾기·비교처럼 목록만 바뀌는 변경 뒤에 화면을 맞춘다(스크롤·누른 자리를 잃지 않는다). */
  function matAfterChange(){
    if (state.matDetail) renderMatDetail();
    if (state.matPick){
      mat4Paint('mat');
    } else if (state.tab === 'materials' && !PARTNER_MODE && !CLIENT_MODE){
      mat4Paint('lib');
    }
    var cmp = document.getElementById('matCompareOverlay');
    if (cmp && !cmp.hidden) renderMatCompare();
  }

  /* 검색 입력 중에만 나타나는 × (검색어 초기화). */
  function matSyncClear(input){
    if (!input || !input.parentNode) return;
    var wrap = input.parentNode;
    var x = wrap.querySelector ? wrap.querySelector('.msearch-x') : null;
    if (input.value && !x){
      x = document.createElement('button');
      x.type = 'button';
      x.className = 'msearch-x';
      x.setAttribute('data-act', 'mat-search-clear');
      x.setAttribute('data-kind', input.id === 'libQuery' ? 'lib' : 'mat');
      x.setAttribute('aria-label', '검색어 지우기');
      x.textContent = '×';
      wrap.appendChild(x);
    } else if (!input.value && x){
      x.parentNode.removeChild(x);
    }
  }
  /* v40.42 — 거래처·마감재 검색도 글자를 치는 즉시 ✕(지우기)가 붙고 사라지게. */
  function syncClearBtn(input, cls, act){
    if (!input || !input.parentNode){ return; }
    var wrap = input.parentNode;
    var x = wrap.querySelector ? wrap.querySelector('.' + cls) : null;
    if (input.value && !x){
      x = document.createElement('button');
      x.type = 'button';
      x.className = cls;
      x.setAttribute('data-act', act);
      x.setAttribute('aria-label', '검색어 지우기');
      x.setAttribute('title', '검색어 지우기');
      x.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>';
      wrap.appendChild(x);
    } else if (!input.value && x){
      x.parentNode.removeChild(x);
    }
  }

  async function matSaveOverride(id, patch, okMsg, opts){
    opts = opts || {};
    if (state.matBusy) return;
    state.matBusy = true;
    var errEl = document.querySelector('form[data-form="mat-ovr"] .err');
    try {
      var body = await apiPost({ action: 'override', id: id, patch: patch }, '/api/materials');
      if (body && body.overrides && typeof body.overrides === 'object'){
        state.matOverrides = body.overrides;
        matApplyOneOverride(id);
      }
      if (!opts.keepForm) state.libEditBase = null;
      toast(okMsg || '저장했어요');
      if (state.tab === 'materials') mat4Paint('lib');
      else render();
      if (state.matDetail) renderMatDetail();
    } catch(err){
      if (errEl){ errEl.textContent = err.message || '저장하지 못했어요'; errEl.hidden = false; }
      else toast(err.message || '저장하지 못했어요');
    }
    state.matBusy = false;
  }
  async function matClearOverride(id){
    if (!id || state.matBusy) return;
    hhConfirm('이 제품의 수정·검수 내용을 지우고 원본으로 되돌릴까요?', async function(){
      state.matBusy = true;
      try {
      var body = await apiPost({ action: 'override-clear', id: id }, '/api/materials');
      if (body && body.overrides && typeof body.overrides === 'object'){
      state.matOverrides = body.overrides;
      matApplyOneOverride(id);
      }
      state.libEditBase = null;
      toast('원본으로 되돌렸어요');
      if (state.tab === 'materials') mat4Paint('lib'); else render();
      if (state.matDetail) renderMatDetail();
      } catch(err){ toast(err.message || '되돌리지 못했어요'); }
      state.matBusy = false;
    });
  }


  /* ============================================================================
     v40 — 자재 라이브러리 워크스페이스 (MATERIAL EXPERIENCE 4.0 · 3~6단계)
     · 같은 엔진으로 두 화면을 그린다: 라이브러리(페이지) · 자재 고르기(창).
     · 카드/트리/상세/필터는 모두 이 블록의 함수가 만든다. 데이터는 읽기만 한다.
     ============================================================================ */
  var M4_PATTERN_CATS = { wallpaper: 1, flooring: 1, film: 1, furniture_film: 1, tile: 1, grout: 1 };

  /* 브랜드가 제품명 앞에 그대로 또 들어간 이름(5,435건)은 화면에서만 한 번만 쓴다. */
  function matNameParts(m){
    var brand = String((m && m.brand) || '').trim();
    var name = String((m && (m.name || m.model)) || '').trim();
    if (brand && name){
      var head = name.slice(0, brand.length);
      if (head.toLowerCase() === brand.toLowerCase()){
        var rest = name.slice(brand.length).replace(/^[\s\-–—:|·,\/]+/, '').trim();
        if (rest) name = rest;
      }
    }
    if (!name) name = String((m && (m.model || m.categoryLabel)) || '제품');
    return { brand: brand, name: name };
  }
  function matRatioClass(m){ return M4_PATTERN_CATS[(m && m.category) || ''] ? 'r-sq' : 'r43'; }
  function mat4ImgSrc(m){
    var src = matImageSrc(m && m.image);
    if (!src || !state.matImgNonce) return src;
    return src + (src.indexOf('?') >= 0 ? '&' : '?') + '_r=' + state.matImgNonce;
  }
  /* v38.32 — DB 3.0 검증 상태. 카드·상세에 같은 이름을 쓰고, 톤은 홈 화면의 브론즈·그레이 계열로 눌러 둔다. */
  var MAT_VERIFY = {
    '검증 완료': ['vok', '검증 완료'],
    '부분 검증': ['info', '부분 검증'],
    '유통 확인': ['vrt', '유통 확인'],
    '수정 필요': ['fix', '수정 필요'],
    '출처 확인 필요': ['todo', '출처 확인 필요'],
    '정보 보완 필요': ['info', '정보 보완'],
    '중복 검토 필요': ['dup', '중복 검토'],
    '이미지 오류': ['fix', '이미지 오류']
  };
  function mat4VerifyChip(m){
    var v = m && m.verifyStatus ? MAT_VERIFY[m.verifyStatus] : null;
    return v ? '<span class="m4-chip ' + v[0] + '">' + v[1] + '</span>' : '';
  }
  /* 공식 출처 버튼은 실제 제품 페이지로 이어질 때만 — 공용 목록·광고 링크·사이트 첫 화면은 숨긴다. */
  function mat4SrcOK(m){
    if (!m || !m.source || m.srcBad) return false;
    try {
      var p = (new URL(m.source).pathname || '').replace(/\/+$/, '');
      return !(p === '' || p === '/index.html' || p === '/index.php' || p === '/main');
    } catch (e) { return false; }
  }
  function mat4ReviewChip(m){
    var st = (m && m.reviewStatus) || '검수대기';
    if (st === '확인완료') return '<span class="m4-chip ok">검수 완료</span>';
    if (st === '수정필요') return '<span class="m4-chip fix">수정 필요</span>';
    return '<span class="m4-chip todo">검수 전</span>';
  }
  /* 카드에는 상태 하나만 — 비활성·중복처럼 바로 판단할 것이 먼저, 그다음 검증 완료/유통 확인.
     v38.32 부터 검수 전(2.1 표기)은 띄우지 않는다 — 13,277종 전부 `검수 전`이 되어 아무 정보도 아니었다. */
  function mat4CardChip(m){
    if (m.disabled) return '<span class="m4-chip off">비활성</span>';
    if (m.dupStatus === '중복후보') return '<span class="m4-chip dup">중복 후보</span>';
    if (m.verifyStatus === '수정 필요') return '<span class="m4-chip fix">수정 필요</span>';
    if (m.verifyStatus === '이미지 오류') return '<span class="m4-chip fix">이미지 오류</span>';
    if (m.verifyStatus === '검증 완료') return '<span class="m4-chip vok">검증 완료</span>';
    if (m.verifyStatus === '유통 확인') return '<span class="m4-chip vrt">유통 확인</span>';
    if (m.override) return '<span class="m4-chip own">수정됨</span>';
    return '';
  }
  function mat4CountText(kind, rows){
    var s = matKindState(kind);
    var label = s.home === 'recent' ? '최근 본' : (s.home === 'fav' ? '즐겨찾기' : (s.home === 'pop' ? '인기·추천' : ''));
    if (!label) label = (s.cat && s.cat !== 'all') ? (s.sub || mat4CatName(s.cat)) : '검수 완료 자재';
    if (kind === 'mat' && matProposalGateOn()) label += ' · 검수 완료만';
    return '<b>' + rows.length.toLocaleString('ko-KR') + '</b>종 · ' + esc(label);
  }
  function mat4CatName(key){
    if (!key || key === 'all') return '전체 분류';
    return matCatLabel(key);
  }
  function mat4HomeLabel(home){
    if (home === 'fav') return '즐겨찾기';
    if (home === 'recent') return '최근 본';
    if (home === 'pop') return '인기';
    return '';
  }
  /* v38.31 — 지금 걸려 있는 조건을 한 줄 칩으로. × 하나면 그 조건만 풀린다.
     목록 바로 위에 두어, 세부 분류·브랜드·검색어 중 무엇 때문에 목록이 좁아졌는지 바로 보이게. */
  function mat4FSumHTML(kind){
    var s = matKindState(kind);
    var chips = [];
    var homeName = mat4HomeLabel(s.home);
    if (homeName) chips.push({ f: 'home', label: homeName });
    if (s.q) chips.push({ f: 'q', label: '“' + s.q + '”' });
    if (!s.lib && state.matScope === 'link' && state.matLink && state.matLink.length){
      chips.push({ f: 'link', label: '관련 분류만' });
    } else {
      if (s.cat && s.cat !== 'all') chips.push({ f: 'cat', label: mat4CatName(s.cat) });
      if (s.sub) chips.push({ f: 'sub', label: s.sub });
    }
    if (s.brand) chips.push({ f: 'brand', label: s.brand });
    if (s.lib && state.libFilter){
      var qName = { img: '사진 없음', spec: '규격 미기재', code: '코드 없음', series: '시리즈 없음', src: '출처 없음', dup: '중복 후보', off: '비활성' }[state.libFilter];
      if (qName) chips.push({ f: 'quality', label: qName });
    }
    if (!chips.length) return '';
    var x = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/></svg>';
    return '<div class="m4-fsum" aria-label="적용 중인 조건">'
      + '<span class="m4-fsum-t">조건</span>'
      + chips.map(function(c){
          return '<button type="button" class="m4-fchip" data-act="m4-fclear" data-f="' + c.f + '" title="이 조건 빼기">'
            + '<span>' + esc(c.label) + '</span>' + x + '</button>';
        }).join('')
      + (chips.length > 1 ? '<button type="button" class="m4-fsum-all" data-act="m4-fclear" data-f="all">전체 해제</button>' : '')
      + '</div>';
  }
  /* v38.31 — 고르기 시트에서 지금 정해 둔 자재를 목록 위에 띄운다.
     상세를 보거나 바로 해제할 수 있고, 목록은 그대로 남아 다른 후보를 볼 수 있다. */
  function mat4PickBannerHTML(kind){
    if (kind !== 'mat' || !state.matPick) return '';
    var cur = pickSlotMaterial();
    if (!cur) return '';
    var t = finMatName(cur) || matTitle(cur) || cur.model || '';
    var sub = [cur.model, cur.spec].filter(Boolean).join(' · ') || cur.categoryLabel || '';
    var lib = cur.materialId ? matById(String(cur.materialId)) : null;
    return '<div class="m4-cur">'
      + matSwatchHTML(cur, 'fr-sw')
      + '<span class="m4-cur-t">'
      +   '<span class="m4-cur-k">지금 지정' + (cur.status === 'todo' ? ' · 미정' : '') + '</span>'
      +   '<b>' + esc(t) + '</b>'
      +   '<small>' + esc(sub) + '</small>'
      + '</span>'
      + '<span class="m4-cur-acts">'
      +   (lib ? '<button type="button" data-act="mat-banner-detail" data-id="' + esc(lib.id) + '">상세</button>' : '')
      +   '<button type="button" class="ghost" data-act="mat-clear">선택 해제</button>'
      + '</span>'
      + '</div>';
  }

  /* ---- 좌측 분류 트리 (264px) ---- */
  /* 트리 숫자는 검색·브랜드 조건 안에서 센다. 분류·세부 조건은 무시해 11개가 한눈에 보이게. */
  function mat4Base(kind, opt){
    opt = opt || {};
    var s = matKindState(kind);
    var linkMode = (!s.lib && state.matPick && state.matPick.mode === 'slot'
      && state.matScope === 'link' && state.matLink && state.matLink.length);
    var favSet = null, recentSet = null;
    if (s.home === 'fav'){ favSet = {}; var fl = matFav(); for (var fi = 0; fi < fl.length; fi++) favSet[fl[fi]] = 1; }
    if (s.home === 'recent'){ recentSet = {}; var rl = matRecent(); for (var rj = 0; rj < rl.length; rj++) recentSet[rl[rj]] = 1; }
    var all = matAll();
    var out = [];
    var qt = s.q ? matQueryTokens(s.q) : null;
    for (var i = 0; i < all.length; i++){
      var m = all[i];
      if (m.disabled) continue;
      if (favSet && !favSet[m.id]) continue;
      if (recentSet && !recentSet[m.id]) continue;
      if (linkMode){
        var hit = false;
        for (var j = 0; j < state.matLink.length; j++){ if (matLinkMatch(m, state.matLink[j])){ hit = true; break; } }
        if (!hit) continue;
      }
      if (s.home === 'pop' && !(m.pop > 0 || m.reviews >= 10)) continue;
      if (!opt.noBrand && s.brand && m.brand !== s.brand) continue;
      if (!opt.noSplit && !matSplitMatch(m)) continue;
      if (opt.noFacet !== true && !matFacetMatch(m, typeof opt.noFacet === 'string' ? opt.noFacet : '')) continue;
      if (qt){
        var okq = true;
        for (var qi = 0; qi < qt.length; qi++){
          if ((m._hay || '').indexOf(qt[qi].t) >= 0) continue;
          if (qt[qi].z && (m._hayz || '').indexOf(qt[qi].z) >= 0) continue;
          okq = false; break;
        }
        if (!okq) continue;
      }
      out.push(m);
    }
    return out;
  }
  function mat4Tree(kind){
    var s = matKindState(kind);
    var linkMode = (!s.lib && state.matPick && state.matPick.mode === 'slot'
      && state.matLink && state.matLink.length);
    var pool = mat4Base(kind);
    var catN = {}, subN = {}, brandN = {}, brandOrder = [];
    for (var i = 0; i < pool.length; i++){
      var m = pool[i];
      catN[m.category] = (catN[m.category] || 0) + 1;
      var sk = m.category + '\u0001' + m.subType;
      subN[sk] = (subN[sk] || 0) + 1;
    }
    /* 브랜드 목록은 브랜드 조건을 빼고 세어야 고른 브랜드에서 다른 브랜드로 옮겨 갈 수 있다.
       브랜드를 고르지 않았으면 같은 결과라 다시 세지 않는다. */
    var bpool = s.brand ? mat4Base(kind, { noBrand: true }) : pool;
    for (var bi0 = 0; bi0 < bpool.length; bi0++){
      var bm0 = bpool[bi0];
      var b0 = bm0.brand || '(브랜드 없음)';
      if (!has(brandN, b0)){ brandN[b0] = 0; brandOrder.push(b0); }
      brandN[b0]++;
    }
    brandOrder.sort(function(a, b){ return brandN[b] - brandN[a] || a.localeCompare(b, 'ko'); });
    var html = '';
    if (linkMode){
      html += '<div class="m4-nav-h">범위</div><div class="m4-scope">'
        + '<button type="button" class="' + ((state.matScope || 'link') === 'link' ? 'on' : '') + '" data-act="mat-scope" data-scope="link">관련 분류</button>'
        + '<button type="button" class="' + (state.matScope === 'all' ? 'on' : '') + '" data-act="mat-scope" data-scope="all">전체 자재</button>'
        + '</div>';
    }
    html += '<div class="m4-nav-h">대분류 <span class="cnt">' + pool.length.toLocaleString('ko-KR') + '종</span></div>';
    /* 전체 */
    var allOn = (s.cat === 'all' || !s.cat);
    html += '<div class="m4-crow' + (allOn ? ' on' : '') + '">'
      + '<span class="m4-fold" aria-hidden="true"></span>'
      + '<button type="button" class="m4-cat" data-act="' + (s.lib ? 'lib-cat' : 'mat-cat') + '" data-cat="all">전체 자재<span class="n">' + pool.length.toLocaleString('ko-KR') + '</span></button>'
      + '</div>';
    for (var c = 0; c < MAT_CATS.length; c++){
      var key = MAT_CATS[c][0];
      var on = (s.cat === key);
      /* v40.32 — 카탈로그에 한 종도 없는 분류(주방 액세서리 등)는 트리에 세우지 않는다(눌러도 0건). */
      if (!(catN[key] > 0) && !on) continue;
      var open = (state.m4open === key) || on;
      var order = SUB_TYPE_ORDER[key] || [];
      html += '<div class="m4-crow' + (on ? ' on' : '') + (open ? ' open' : '') + '">'
        + '<button type="button" class="m4-fold" data-act="m4-fold" data-cat="' + key + '" aria-label="' + esc(MAT_CATS[c][1]) + ' 펼치기" aria-expanded="' + (open ? 'true' : 'false') + '">'
        +   '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m9.5 5.5 7 6.5-7 6.5"/></svg>'
        + '</button>'
        + '<button type="button" class="m4-cat" data-act="' + (s.lib ? 'lib-cat' : 'mat-cat') + '" data-cat="' + key + '">' + esc(MAT_CATS[c][1])
        +   '<span class="n">' + (catN[key] || 0) + '</span></button>'
        + '</div>';
      if (open && order.length){
        var subHtml = '';
        for (var v = 0; v < order.length; v++){
          var sub = order[v];
          var sn = subN[key + '\u0001' + sub] || 0;
          if (!sn) continue;
          var sOn = (s.sub === sub) || (!!s.sub && (sub.indexOf(s.sub) >= 0 || s.sub.indexOf(sub) >= 0));
          subHtml += '<button type="button" class="m4-sub' + (sOn ? ' on' : '') + '" data-act="' + (s.lib ? 'lib-sub' : 'mat-sub') + '" data-sub="' + esc(sub) + '">'
            + esc(sub) + '<span class="n">' + sn + '</span></button>';
        }
        if (!s.lib && state.matPick && state.matPick.mode === 'slot'){
          var gDef = SLOT_FILTER[state.matPick.item] || {};
          if (gDef.subs && gDef.subs.length && !s.sub){
            subHtml += '<button type="button" class="m4-sub on" data-act="mat-subgroup">' + esc(gDef.subLabel || '기본') + '만</button>';
          }
        }
        if (subHtml) html += subHtml;
      }
    }
    html += '<div class="m4-nav-h">브랜드<span class="cnt">' + brandOrder.length + '개</span>'
      + (brandOrder.length > 12 ? '<button type="button" class="m4-all" data-act="m4-brand-all">' + (state.m4brandAll ? '접기' : '전체') + '</button>' : '')
      + '</div>';
    html += '<button type="button" class="m4-sub' + (!s.brand ? ' on' : '') + '" data-act="' + (s.lib ? 'lib-brand' : 'mat-brand') + '" data-brand="">전체 브랜드<span class="n">' + pool.length + '</span></button>';
    var bLimit = state.m4brandAll ? brandOrder.length : 12;
    if (s.brand && brandOrder.indexOf(s.brand) >= bLimit){
      html += '<button type="button" class="m4-sub on" data-act="' + (s.lib ? 'lib-brand' : 'mat-brand') + '" data-brand="' + esc(s.brand) + '">'
        + esc(s.brand) + '<span class="n">' + (brandN[s.brand] || 0) + '</span></button>';
    }
    for (var b2 = 0; b2 < brandOrder.length && b2 < bLimit; b2++){
      var bn = brandOrder[b2];
      var bOn = (s.brand === bn);
      html += '<button type="button" class="m4-sub' + (bOn ? ' on' : '') + '" data-act="' + (s.lib ? 'lib-brand' : 'mat-brand') + '" data-brand="' + esc(bn) + '" title="' + esc(bn) + '">'
        + esc(bn) + '<span class="n">' + brandN[bn] + '</span></button>';
    }
    if (!pool.length) html += '<p class="m4-nav-empty">조건에 맞는 자재가 없어요.</p>';
    return html;
  }

  /* ---- 카드 ---- */
  /* v40.12 — 카탈로그의 `origin`(수입/국산)을 브랜드 앞에 작게. 전기·스위치처럼 가려야 하는 분류에만 값이 있다. */
  function matOriginChip(m){
    var o = (m && m.origin) || '';
    if (o !== '수입' && o !== '국산') return '';
    return '<span class="m4-origin ' + (o === '수입' ? 'imp' : 'dom') + '">' + o + '</span>';
  }
  /* v40.14 — 사진이 없어도 공식 색상값이 있으면(줄눈 색상 등) `사진 없음` 대신 `색상`으로 적는다. */
  function matNoImgLabel(src, hex){ return src ? '' : (hex ? '색상' : '사진 없음'); }
  /* v40.32 — 네이버 쇼핑 리뷰 많은 순 인기 1·2·3위 배지(대표 지시). 값이 없으면 아무것도 그리지 않는다. */
  function matPopBadge(m, cls){
    var r = m && m.popularRank ? Number(m.popularRank) : 0;
    if (!(r >= 1 && r <= 3)) return '';
    var tip = m.popularReviews ? ('네이버 쇼핑 리뷰 ' + Number(m.popularReviews).toLocaleString('ko-KR') + '건 기준 인기 ' + r + '위') : ('네이버 쇼핑 인기 ' + r + '위');
    return '<span class="pop-rank p' + r + (cls ? ' ' + cls : '') + '" title="' + esc(tip) + '">인기 ' + r + '위</span>';
  }
  function mat4Card(m, kind, sel){
    if (!m) return '';
    var p = matNameParts(m);
    var src = mat4ImgSrc(m);
    var hex = (m.color && /^#[0-9a-fA-F]{3,8}$/.test(m.color)) ? m.color : '';
    var ratio = matRatioClass(m);
    var title = [p.brand, p.name].filter(Boolean).join(' ');
    var badge = '';
    if (m.disabled) badge = '<span class="m4-badge">비활성</span>';
    else if (m.dupStatus === '중복후보') badge = '<span class="m4-badge warn">중복 후보</span>';
    var inPicker = kind === 'mat';
    if (inPicker && !m.proposalOk) badge = '<span class="m4-badge warn">' + (m.inspectionStatus === '검수완료' ? '부속' : '미검수') + '</span>';
    return '<article class="m4-card' + (ratio === 'r43' ? ' r43' : '') + (sel ? ' on' : '') + '"'
      + ' data-act="mat-detail" data-id="' + esc(m.id) + '" data-kind="' + kind + '" role="button" tabindex="0"'
      + ' aria-label="' + esc(title || m.model || '제품') + '">'
      + '<div class="ph' + (src ? '' : ' noimg') + '"' + (hex ? ' style="background:' + esc(hex) + '"' : '') + '>'
      +   '<span class="fb"><i>' + esc((m.categoryLabel || '제품').slice(0, 1)) + '</i><span>' + matNoImgLabel(src, hex) + '</span></span>'
      +   (src ? '<img src="' + esc(src) + '" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">' : '')
      +   '<span class="m4-pccat">' + esc(m.categoryLabel || '제품') + '</span>'
      +   badge
      +   matPopBadge(m)
      +   matStarHTML(m)
      +   '<button type="button" class="retry" data-act="mat-img-retry" data-id="' + esc(m.id) + '" data-kind="' + kind + '">다시 불러오기</button>'
      + '</div>'
      + '<div class="mmeta">'
      +   '<div class="m4-text">'
      +     (p.brand || m.subMat ? '<span class="m4-brand">' + (m.subMat ? '<i class="m4-subtag">부자재</i>' : '') + matOriginChip(m) + esc(p.brand) + '</span>' : '')
      +     '<b class="m4-name" title="' + esc(title) + '">' + esc(p.name) + '</b>'
      +     (m.model && m.model.toLowerCase() !== p.name.toLowerCase() ? '<span class="m4-model" title="' + esc(m.model) + '">' + esc(m.model) + '</span>' : '')
      +     (m.spec ? '<span class="m4-spec" title="' + esc(m.spec) + '">' + esc(m.spec) + '</span>'
                : (m.subType ? '<span class="m4-spec">' + esc(m.subType) + '</span>' : ''))
      +   '</div>'
      +   /* v40.44 — PC 카드: 시안처럼 코드 · 색상 · 규격 · 두께를 라운드 스펙 행으로 */
          '<div class="m4-pcspec">'
      +     '<span><i>코드</i><b>' + esc(m.model || '—') + '</b></span>'
      +     '<span><i>색상</i><b>' + (hex ? '<em class="m4-pcdot" style="background:' + esc(hex) + '"></em>' : '') + esc(m.colorName || '—') + '</b></span>'
      +     '<span><i>규격</i><b>' + esc(m.spec || '—') + '</b></span>'
      +     (typeof matThickTag === 'function' && matThickTag(m) ? '<span><i>두께</i><b>' + esc(matThickTag(m)) + '</b></span>' : '')
      +   '</div>'
      +   '<div class="m4-cchips">' + mat4CardChip(m) + '</div>'
      + '</div>'
      + '<div class="m4-quick">'
      +   (inPicker ? (m.proposalOk
            ? '<button type="button" class="primary" data-act="mat-pick" data-id="' + esc(m.id) + '"><span class="m4-qshort">넣기</span><span class="m4-qlong">자재 넣기</span></button>'
            : '<button type="button" class="primary" disabled title="' + (m.inspectionStatus === '검수완료' ? '전구·부속은 제안서에 넣지 않습니다' : '검수 완료 자재만 제안서에 넣을 수 있어요') + '">' + (m.inspectionStatus === '검수완료' ? '부속' : '검수 전') + '</button>') : '')
      + '</div>'
      /* v40.44 — PC 카드 전용 동작 줄(자재 넣기 / 상세 보기) */
      + '<div class="m4-pcact">'
      +   (inPicker ? (m.proposalOk
            ? '<button type="button" class="primary" data-act="mat-pick" data-id="' + esc(m.id) + '">자재 넣기</button>'
            : '<button type="button" class="primary" disabled>' + (m.inspectionStatus === '검수완료' ? '부속' : '검수 전') + '</button>')
          : '<button type="button" data-act="mat-detail" data-id="' + esc(m.id) + '" data-kind="' + kind + '">상세 보기</button>')
      + '</div>'
      + '</article>';
  }
  /* 상세 안 사진도 같은 3상태(있음/미등록/실패)를 쓴다. */
  function mat4HeroHTML(m, kind, cls){
    var src = mat4ImgSrc(m);
    var hex = (m.color && /^#[0-9a-fA-F]{3,8}$/.test(m.color)) ? m.color : '';
    return '<div class="' + (cls || 'd-ph') + (matRatioClass(m) === 'r43' ? ' r43' : '') + (src ? '' : ' noimg') + '"'
      + (hex ? ' style="background:' + esc(hex) + '"' : '') + '>'
      + '<span class="fb"><i style="font-style:normal;font-size:18px;color:#AFB2B8">' + esc((m.categoryLabel || '제품').slice(0, 1)) + '</i><span>' + matNoImgLabel(src, hex) + '</span></span>'
      + (src ? '<img src="' + esc(src) + '" alt="" decoding="async" referrerpolicy="no-referrer">' : '')
      + '<button type="button" class="retry" data-act="mat-img-retry" data-id="' + esc(m.id) + '" data-kind="' + kind + '">다시 불러오기</button>'
      + '</div>';
  }

  /* ---- 제품 상세 (우측 패널 · 모바일 전체 패널 공용) ---- */
  function matDetailHTML(m, kind, mode){
    if (!m) return '';
    var p = matNameParts(m);
    var pick = state.matPick;
    var canPick = !!(pick && (kind === 'mat') && (pick.mode === 'slot' || pick.mode === 'grout' || pick.mode === 'extra' || pick.mode === 'manual'));
    var fav = matIsFav(m.id);
    var chips = '';
    chips += mat4VerifyChip(m);
    /* v39.90 — 검증과 별도로 제안서 노출 승인 상태를 보여 준다. */
    if (m.inspectionStatus) chips += '<span class="m4-chip ' + (m.inspectionStatus === '검수완료' ? 'ok' : (m.inspectionStatus === '검수보류' ? 'fix' : 'todo')) + '">'
      + (m.inspectionStatus === '검수완료' ? (m.proposalOk ? '검수 완료 · 제안서 사용' : '검수 완료 · 부속(제안서 제외)') : '미검수 · 제안서 사용 불가') + '</span>';
    if (m.override && m.reviewStatus === '확인완료' && m.inspectionStatus !== '검수완료') chips += '<span class="m4-chip ok">검수 완료</span>';
    if (m.subMat) chips += '<span class="m4-chip sub">부자재</span>';
    if (m.override) chips += '<span class="m4-chip own">수정됨</span>';
    /* 광고·로고 이미지로 걸러 낸 항목은 사진이 있어도 화면에는 스와치를 보여 준다 — 칩도 같이 맞춘다. */
    chips += (m.imgStatus === '누락' || !m.image) ? '<span class="m4-chip info">사진 없음</span>' : '<span class="m4-chip off">사진 있음</span>';
    if (m.specStatus === '누락') chips += '<span class="m4-chip info">규격 미기재</span>';
    if (m.sourceStatus === '누락') chips += '<span class="m4-chip info">출처 없음</span>';
    if (m.dupStatus === '중복후보') chips += '<span class="m4-chip dup">중복 후보' + (m.dupGroup > 1 ? ' · ' + m.dupGroup + '종' : '') + '</span>';
    if (m.disabled) chips += '<span class="m4-chip off">비활성</span>';
    var rows = '';
    var addRow = function(k, v){
      rows += '<dt>' + esc(k) + '</dt><dd' + (v ? '' : ' class="muted"') + '>' + (v ? esc(v) : '미기재') + '</dd>';
    };
    addRow('시리즈', m.series);
    if (m.thickness) addRow('두께', m.thickness);
    if (m.fireRating || m.flameRetardant) addRow('방염 여부', m.fireRating || m.flameRetardant);
    if (m.origin) addRow('수입/국산', m.origin + (m.country ? ' · ' + m.country : ''));
    addRow('색상', [m.colorName, m.color].filter(Boolean).join(' '));
    addRow('분류', [m.categoryLabel, m.subType].filter(Boolean).join(' · '));
    /* v38.32 — 2.1의 `검수대기`(13,277건 전부) 대신 DB 3.0의 실제 확인 상태를 보여 준다. */
    if (m.verifyStatus) addRow('자료 확인', m.verifyStatus);
    if (m.verifyReason) addRow('확인 근거', m.verifyReason);
    if (m.inspectionStatus) addRow('검수 상태', m.inspectionStatus + (m.inspectionBasis ? ' · ' + m.inspectionBasis : ''));
    if (m.reviewNote) addRow('검수 메모', m.reviewNote);
    var spaces = Array.isArray(m.spaces) ? m.spaces : [];
    var gal = (Array.isArray(m.images) && m.images.length > 1) ? m.images
      : (Array.isArray(m.gallery) && m.gallery.length > 1 ? m.gallery : []);
    var html = '<div class="m4-detail">'
      + mat4HeroHTML(m, kind, 'd-ph')
      + (gal.length ? '<div class="m4-gallery">' + gal.slice(0, 8).map(function(g, gi){
          var gu = (typeof g === 'string') ? g : (g && (g.url || g.src)) || '';
          return gu ? '<button type="button" class="' + (gi === 0 ? ' on' : '') + '" data-act="mat-gal" data-src="' + esc(gu) + '"><img src="' + esc(gu) + '" alt="" referrerpolicy="no-referrer"></button>' : '';
        }).join('') + '</div>' : '')
      + (p.brand ? '<div class="d-brand">' + esc(p.brand) + '</div>' : '')
      + '<h2 class="d-name">' + esc(p.name) + '</h2>'
      + '<div class="d-line">'
      +   (m.model ? '<span class="d-code">' + esc(m.model) + '</span>' : '')
      +   (m.spec ? '<span class="d-spec">' + esc(m.spec) + '</span>' : '')
      + '</div>'
      + '<div class="d-chips">' + chips + '</div>'
      + (spaces.length ? '<div class="d-sec"><h3>적용 공간</h3><div class="d-spaces">' + spaces.map(function(x){ return '<span>' + esc(x) + '</span>'; }).join('') + '</div></div>' : '')
      + (m.note ? '<div class="d-sec"><h3>설명</h3><p class="d-desc">' + esc(m.note) + '</p></div>' : '')
      + (rows ? '<dl class="d-rows">' + rows + '</dl>' : '')
      + '<div class="d-acts">'
      +   '<button type="button" class="btn sm' + (fav ? ' primary' : '') + '" data-act="mat-fav" data-id="' + esc(m.id) + '">' + (fav ? '★ 즐겨찾기' : '☆ 즐겨찾기') + '</button>'
      +   (mat4SrcOK(m) ? '<a class="btn sm ghost" href="' + esc(m.source) + '" target="_blank" rel="noopener noreferrer">공식 출처</a>' : '')
      + '</div>';
    if (canPick){
      var label = pick.mode === 'slot' ? ((propSlotDef(pick.space, pick.item) || {}).label || '') : '';
      html += '<div class="d-apply"><button type="button" class="btn primary" data-act="mat-detail-apply" data-id="' + esc(m.id) + '">'
        + (label ? '“' + esc(label) + '”에 넣기' : '이 자재로 정하기') + '</button></div>'
        + '<div class="d-foot"><button type="button" class="btn sm ghost" data-act="mat-custom-new">목록에 없는 자재 직접 입력</button></div>'
        + mat4PickActionsHTML();
    } else if (kind === 'lib' && currentSite() && state.canEdit){
      var opts = matSlotOptionsHTML(m);
      if (opts) html += '<div class="d-slot"><select id="matDetailSlot" aria-label="적용할 항목">' + opts + '</select>'
        + '<button type="button" class="btn sm primary" data-act="mat-detail-slot" data-id="' + esc(m.id) + '">넣기</button></div>';
    }
    if (state.canEdit){
      html += '<div class="d-foot">'
        + (m.custom
            ? '<button type="button" class="btn sm ghost" data-act="lib-edit" data-id="' + esc(m.id) + '">수정</button>'
            : '<button type="button" class="btn sm ghost" data-act="lib-override" data-id="' + esc(m.id) + '">검수·수정</button>')
        + '</div>';
    }
    return html + '</div>';
  }

  /* 자재 고르기에서는 지금 고른 값(미정/해제)도 패널에서 바로 다룬다. */
  function mat4PickActionsHTML(){
    var pick = state.matPick;
    if (!pick) return '';
    var cur = pickSlotMaterial();
    var acts = '';
    if (pick.mode === 'slot' && cur){
      acts += '<button type="button" class="btn sm" data-act="mat-todo">' + (cur.status === 'todo' ? '확정으로' : '미정으로') + '</button>'
        + '<button type="button" class="btn sm ghost" data-act="mat-clear">선택 해제</button>';
    } else if (pick.mode === 'grout' && cur){
      acts += '<button type="button" class="btn sm ghost" data-act="mat-clear">선택 해제</button>';
    } else if (pick.mode === 'common' && cur){
      acts += '<button type="button" class="btn sm ghost" data-act="mat-clear">공통 값 비우기</button>';
    }
    return acts ? '<div class="d-foot">' + acts + '</div>' : '';
  }

  function mat4PanelHTML(kind){
    var head = '<div class="m4-ph"><b>제품 상세</b><button type="button" data-act="m4-sel-close" aria-label="상세 닫기">×</button></div>';
    var m = state.matSel ? matById(state.matSel) : null;
    if (!m){
      var hint = '<div class="m4-hint"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><circle cx="9" cy="10" r="1.6"/><path d="m4.5 17 5-4.6 4 3.4 3-2.4 3 2.6"/></svg>'
        + '<b>제품을 눌러 보세요</b>사진·전체 사양·적용 공간·공식 출처를 이 자리에서 바로 봅니다.<br>목록은 그대로 남아 있어요.</div>';
      if (kind === 'mat'){
        var cur = pickSlotMaterial();
        var manualBtn = '<div class="d-foot"><button type="button" class="btn sm ghost" data-act="mat-custom-new">목록에 없는 자재 직접 입력</button></div>';
        if (cur){
          hint = '<div class="m4-hint"><b>지금 정해 둔 자재</b>'
            + '<div style="display:flex;gap:9px;align-items:center;text-align:left;margin-top:8px">'
            + matSwatchHTML(cur, 'fr-sw')
            + '<div style="min-width:0"><div style="font-size:13px;font-weight:850;color:#1D1C1B">' + esc(matTitle(cur) || cur.model || '') + '</div>'
            + '<div style="font-size:11px;font-weight:650;color:#393631">' + esc([cur.model, cur.spec].filter(Boolean).join(' · ') || '') + '</div></div></div>'
            + mat4PickActionsHTML() + '</div>' + manualBtn;
        } else {
          hint += manualBtn;
        }
      }
      return head + hint;
    }
    return head + matDetailHTML(m, kind, 'panel');
  }

  /* ---- 조각들 ---- */
  function mat4TabsHTML(kind){
    var s = matKindState(kind);
    var defs = [['all', '전체'], ['recent', '최근 본', matRecent().length], ['fav', '즐겨찾기', matFav().length], ['pop', '인기']];
    var html = '<div class="mtabs" data-kind="' + kind + '">';
    for (var i = 0; i < defs.length; i++){
      var d = defs[i];
      html += '<button type="button" class="' + (s.home === d[0] ? 'on' : '') + '" data-act="mat-home" data-kind="' + kind + '" data-home="' + d[0] + '">'
        + esc(d[1]) + (d[2] ? '<em>' + d[2] + '</em>' : '') + '</button>';
    }
    return html + '</div>';
  }
  function mat4SortHTML(kind){
    var s = matKindState(kind);
    var mode = (kind === 'lib' ? state.libView : state.matView) || 'grid';
    return '<span class="m4-seg">'
      + '<button type="button" class="' + (s.sort === 'pop' ? 'on' : '') + '" data-act="mat-sort" data-kind="' + kind + '" data-sort="pop">인기순</button>'
      + '<button type="button" class="' + (s.sort === 'name' ? 'on' : '') + '" data-act="mat-sort" data-kind="' + kind + '" data-sort="name">이름순</button>'
      + '<button type="button" class="' + (s.sort === 'comp' ? 'on' : '') + '" data-act="mat-sort" data-kind="' + kind + '" data-sort="comp">완성률</button>'
      + '</span>'
      + '<button type="button" class="m4-iconbtn' + (mode === 'grid' ? ' on' : '') + '" data-act="mat-view" data-kind="' + kind + '" data-view="grid" aria-label="그리드로 보기">'
      +   '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><rect x="3.5" y="3.5" width="7" height="7" rx="1.2"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.2"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.2"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.2"/></svg>'
      + '</button>'
      + '<button type="button" class="m4-iconbtn' + (mode === 'list' ? ' on' : '') + '" data-act="mat-view" data-kind="' + kind + '" data-view="list" aria-label="리스트로 보기">'
      +   '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><path d="M4 6h16M4 12h16M4 18h16"/></svg>'
      + '</button>';
  }
  function mat4FStrip(kind){
    var s = matKindState(kind);
    var defs = [['all', '전체'], ['recent', '최근'], ['fav', '즐겨찾기'], ['pop', '인기']];
    var html = '<div class="m4-fstrip">';
    html += '<button type="button" class="m4-fbtn' + (s.cat !== 'all' || s.sub ? ' on' : '') + '" data-act="mat-filter-open" data-kind="' + kind + '">'
      + '분류 · ' + esc(s.sub || mat4CatName(s.cat))
      + '<svg class="car" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg></button>';
    html += '<button type="button" class="m4-fbtn' + (s.brand ? ' on' : '') + '" data-act="mat-brand-open" data-kind="' + kind + '">'
      + '브랜드 · ' + esc(s.brand || '전체')
      + '<svg class="car" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg></button>';
    for (var i = 0; i < defs.length; i++){
      html += '<button type="button" class="m4-fbtn' + (s.home === defs[i][0] ? ' on' : '') + '" data-act="mat-home" data-kind="' + kind + '" data-home="' + defs[i][0] + '">' + defs[i][1]
        + (defs[i][0] === 'fav' && matFav().length ? '<em>' + matFav().length + '</em>' : '') + '</button>';
    }
    return html + '</div>';
  }
  function mat4TopHTML(kind){
    var s = matKindState(kind);
    var lib = kind === 'lib';
    var cur = lib ? null : pickSlotMaterial();
    var title = lib ? '자재 라이브러리' : pickTitle();
    var sub;
    if (lib){
      var n = matAll().length;
      sub = (n ? n.toLocaleString('ko-KR') + '종' : '불러오는 중…')
        + ' · ' + (s.cat && s.cat !== 'all' ? mat4CatName(s.cat) + (s.sub ? ' › ' + s.sub : '') : '전체 분류')
        + (s.brand ? ' · ' + s.brand : '');
    } else {
      sub = cur ? '현재 · ' + (matTitle(cur) || cur.model || '') : '아직 정하지 않았어요';
      if (state.matPick && state.matPick.mode === 'slot' && state.matScope !== 'all'){
        var spN = propSpaceOf(state.matPick.space);
        var ffN = spN ? finFiltersOf(spN, state.matPick.item) : null;
        if (ffN && ffN.noLink) sub += ' · 연결 분류 없음';
        else if (ffN && ffN.f && ffN.f.length) sub += ' · ' + finLinkText(ffN.f);
      }
    }
    var q = s.q || '';
    var qid = lib ? 'libQuery' : 'matQuery';
    var acts = '';
    acts += '<button type="button" class="m4-act m4-search-toggle" data-act="m4-search-toggle" aria-label="검색">'
      + '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.6-3.6"/></svg></button>';
    acts += '<button type="button" class="m4-act' + (s.home === 'fav' ? ' on' : '') + '" data-act="mat-home" data-kind="' + kind + '" data-home="fav" aria-label="즐겨찾기">'
      + '<svg viewBox="0 0 24 24" fill="' + (s.home === 'fav' ? 'currentColor' : 'none') + '" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M12 3.4l2.65 5.4 5.95.85-4.3 4.2 1.02 5.93L12 16.98l-5.32 2.8 1.02-5.93-4.3-4.2 5.95-.85z"/></svg>'
      + '<span class="lbl">즐겨찾기</span><em>' + matFav().length + '</em></button>';
    acts += '<button type="button" class="m4-act pc-only' + (s.home === 'recent' ? ' on' : '') + '" data-act="mat-home" data-kind="' + kind + '" data-home="recent">최근 본</button>';
    acts += '<button type="button" class="m4-act pc-only' + (s.home === 'pop' ? ' on' : '') + '" data-act="mat-home" data-kind="' + kind + '" data-home="pop">인기</button>';
    if (lib){
      acts += '<button type="button" class="m4-act pc-only' + (state.libAdmin ? ' on' : '') + '" data-act="lib-admin">' + (state.libAdmin ? '품질 닫기' : '품질·검수') + '</button>';
      if (currentSite()) acts += '<button type="button" class="m4-act" data-act="prop-open-finish">고객 제안서</button>';
      acts += '<button type="button" class="m4-act primary" data-act="' + (state.matCustomForm === 'lib' ? 'mat-custom-cancel' : 'lib-new') + '">' + (state.matCustomForm === 'lib' ? '닫기' : '+ 자재') + '</button>';
    } else {
      if (state.matPick && /^(slot|common|grout|extra)$/.test(String(state.matPick.mode || ''))){
        acts += '<button type="button" class="m4-act' + (state.matShowAll ? ' on' : '') + '" data-act="mat-gate-toggle" title="검수 전 자재까지 보기">'
          + (state.matShowAll ? '검수 완료만' : '전체 보기') + '</button>';
      }
      acts += '<button type="button" class="m4-act primary pc-only" data-act="mat-custom-new">직접 입력</button>';
    }
    return '<div class="m4-top">'
      + '<button type="button" class="m4-back" data-act="' + (lib ? 'go-home' : 'mat-close') + '" aria-label="' + (lib ? '홈으로 돌아가기' : '자재 고르기 닫기') + '">'
      +   '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="m14.5 5.5-7 6.5 7 6.5"/></svg></button>'
      + '<div class="m4-ttl"><b>' + esc(title) + '</b><span>' + esc(sub) + '</span></div>'
      + '<div class="m4-search">'
      +   '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.6-3.6"/></svg>'
      +   '<input id="' + qid + '" type="search" autocomplete="off" enterkeyhint="search" placeholder="브랜드 · 제품명 · 코드 · 규격 검색" value="' + esc(q) + '">'
      +   (q ? '<button type="button" class="sx" data-act="mat-search-clear" data-kind="' + kind + '" aria-label="검색어 지우기">×</button>' : '')
      + '</div>'
      + '<div class="m4-acts">' + acts + '</div>'
      + '</div>';
  }

  /* ---- 워크스페이스 전체 ---- */
  function mat4HTML(kind){
    /* v40.34 — 휴대폰에서는 자재 고르기·자재 라이브러리 모두 같은 시안 화면(좌 자재분류 레일)을 쓴다.
       넓은 화면은 기존 3단 작업 창 그대로. */
    if (!mat4IsWide()){ MPK = (kind === 'lib' ? 'lib' : 'mat'); return mpHTML(); }
    var s = matKindState(kind);
    var rows = matRows(kind);
    var sel = state.matSel || '';
    var lib = kind === 'lib';
    var html = '<div class="mat4' + (sel ? ' drawer' : '') + (kind === 'mat' ? ' search-on' : '') + '" data-kind="' + kind + '">'
      + mat4TopHTML(kind)
      + mat4FStrip(kind)
      + '<div class="m4-body">'
      +   '<aside class="m4-nav" aria-label="분류">' + mat4Tree(kind) + '</aside>'
      +   '<section class="m4-main">'
      +     '<div class="m4-tools">'
      +       mat4TabsHTML(kind)
      +       '<span class="m4-count">' + mat4CountText(kind, rows) + '</span>'
      +       mat4SortHTML(kind)
      +     '</div>'
      +     '<div class="m4-scroll">'
      +       (lib && s.cat === 'all' && !s.sub && s.q && s.home === 'all'
              ? '<div class="m4-statusbar">“' + esc(s.q) + '”로 8개 항목(브랜드·제품명·코드·시리즈·색상·분류·규격·설명)을 찾습니다.</div>' : '')
      +       (lib && state.matCustomForm === 'lib' && !state.libEditBase ? '<div class="m4-formwrap">' + materialCustomFormHTML() + '</div>' : '')
      +       (!lib && state.matCustomForm ? '<div class="m4-formwrap">' + materialCustomFormHTML() + '</div>' : '')
      +       (lib && state.libEditBase ? '<div class="m4-formwrap">' + matOverrideFormHTML(matById(state.libEditBase) || {}) + '</div>' : '')
      +       (lib && state.libAdmin ? '<div class="m4-admin">' + matQualityHTML(matAll()) + '</div>' : '')
      +       (lib && currentSite() ? matBoardSectionHTML(currentSite()) : '')
      +       '<div class="m4-listbox">' + mat4PickBannerHTML(kind) + mat4FSumHTML(kind) + matListHTMLWith(kind, rows) + '</div>'
      +     '</div>'
      +   '</section>'
      +   '<aside class="m4-panel" aria-label="제품 상세">' + mat4PanelHTML(kind) + '</aside>'
      + '</div></div>';
    return html;
  }
  function mat4Root(kind){
    return kind === 'lib'
      ? document.querySelector('#view .mat4')
      : document.querySelector('#matSheetBody .mat4');
  }
  function mat4Scroll(kind){
    var root = mat4Root(kind);
    if (!root) return null;
    return root.querySelector('.mp-scroll') || root.querySelector('.m4-scroll');
  }
  function mat4Paint(kind, opts){
    opts = opts || {};
    if (!mat4IsWide()){ MPK = (kind === 'lib' ? 'lib' : 'mat'); mpPaint(opts); return; }
    MPK = (kind === 'lib' ? 'lib' : 'mat');
    var sc = mat4Scroll(kind);
    var top = sc ? sc.scrollTop : 0;
    if (kind === 'lib'){
      var view = document.getElementById('view');
      if (view && state.tab === 'materials') paintView(view, mat4HTML('lib'));
    } else {
      var body = document.getElementById('matSheetBody');
      if (body && state.matPick) body.innerHTML = mat4HTML('mat');
    }
    var next = mat4Scroll(kind);
    if (next && opts.toTop) next.scrollTop = 0;
    else if (next) next.scrollTop = top;
    var nr = mat4Root(kind);
    if (nr) nr.classList.toggle('drawer', !!state.matSel);
  }
  /* 목록·개수·탭만 다시 — 검색어를 치는 동안 초점과 스크롤을 잃지 않는다. */
  function mat4List(kind){
    if (!mat4IsWide()){ MPK = (kind === 'lib' ? 'lib' : 'mat'); mpList(); return; }
    var root = mat4Root(kind);
    if (!root) return;
    var sc = root.querySelector('.m4-scroll');
    var top = sc ? sc.scrollTop : 0;
    var rows = matRows(kind);
    var box = root.querySelector('.m4-listbox');
    if (box) box.innerHTML = mat4PickBannerHTML(kind) + mat4FSumHTML(kind) + matListHTMLWith(kind, rows);
    var cnt = root.querySelector('.m4-count');
    if (cnt) cnt.innerHTML = mat4CountText(kind, rows);
    var tabs = root.querySelector('.m4-tools .mtabs');
    if (tabs) tabs.outerHTML = mat4TabsHTML(kind);
    var strip = root.querySelector('.m4-fstrip');
    if (strip) strip.outerHTML = mat4FStrip(kind);
    var nav = root.querySelector('.m4-nav');
    if (nav) nav.innerHTML = mat4Tree(kind);
    if (sc) sc.scrollTop = top;
  }
  function mat4Panel(kind){
    var root = mat4Root(kind);
    if (!root) return;
    var panel = root.querySelector('.m4-panel');
    if (panel) panel.innerHTML = mat4PanelHTML(kind);
    root.classList.toggle('drawer', !!state.matSel);
  }
  /* 검색 입력 120ms 디바운스 — 키를 칠 때마다 13,277건을 다시 거르지 않는다. */
  var m4QueryTimer = { lib: null, mat: null };
  function mat4QueueSearch(kind){
    if (m4QueryTimer[kind]) clearTimeout(m4QueryTimer[kind]);
    m4QueryTimer[kind] = setTimeout(function(){
      m4QueryTimer[kind] = null;
      mat4List(kind);
    }, 120);
  }
  function mat4IsWide(){ try { return window.matchMedia('(min-width: 1000px)').matches; } catch(e){ return true; } }

  /* ============================================================================
     v39.78 — 자재 선택 창 시안 개편 (휴대폰)
       상단 바(뒤로 · 현장명 · 검색 · 비교 · 찜 · 선택 현황)
       → 공간 히어로 배너(공간 사진 + 그라데이션)
       → 가로 분류 아이콘 칩(실제 카탈로그 건수가 있는 묶음만, 품목 관련 순서)
       → 세부 필터 칩(브랜드 · 시리즈 · 마감/재질 · 색상 · 두께/규격)
       → 적용 조건 · 총 개수 · 정렬 · 2열/리스트 → 2열 자재 카드
       카드: 사진 · 찜 · 브랜드 → 제품명 → 모델/규격 → 스펙 칩 · [제품상세][선택하기]
     데이터·저장·뒤로가기는 기존 엔진(mat-pick · mat-detail · mat-compare-add ·
     mat-fav · m4-fclear · popstate)을 그대로 쓴다. 이모지 없이 1.5px 라인 아이콘만.
     ============================================================================ */
  var MP_CAT_ICO = {
    all: 'layout', wallpaper: 'roller', flooring: 'plank', film: 'film',
    furniture_film: 'panel', furniture_door: 'door', furniture_panel: 'panel',
    hardware: 'handle', window: 'window', tile: 'tile', bath: 'tub', kitchen: 'kitchen',
    lighting: 'bulb', appliance: 'washer', grout: 'grout', switch: 'switch', outlet: 'outlet',
    /* v40.26 — 몰딩·걸레받이·유리·거울, v40.35 — 데코몰딩 */
    molding: 'plank', deco_molding: 'plank', baseboard: 'plank', glass_mirror: 'panel'
  };
  function mpIco(key, cls){
    return '<i class="fxi' + (cls ? ' ' + cls : '') + '" aria-hidden="true">' + (FX_ICO[MP_CAT_ICO[key] || 'layout'] || '') + '</i>';
  }
  /* 가구 필름·도어(furniture_film)는 화면에서 `가구 도어` · `가구 필름` 두 묶음으로 나눈다.
     카탈로그 category 는 그대로 두고 sub_type 의 `도어` 글자로만 가른다. */
  /* v39.83 — 한 조건에 여러 값을 담는다(OR). 값은 `|` 로 잇고, 배열도 받는다. */
  function mpArr(v){
    if (Array.isArray(v)) return v.filter(Boolean).map(String);
    return String(v == null ? '' : v).split('|').filter(function(x){ return x; });
  }
  function mpJoin(a){
    var out = [];
    for (var i = 0; i < (a || []).length; i++){ var v = String(a[i]); if (v && out.indexOf(v) < 0) out.push(v); }
    return out.join('|');
  }
  function mpHas(v, val){ return mpArr(v).indexOf(String(val)) >= 0; }
  function mpToggle(v, val){
    var arr = mpArr(v), s = String(val), i = arr.indexOf(s);
    if (i >= 0) arr.splice(i, 1); else arr.push(s);
    return mpJoin(arr);
  }
  function mpDrop(v, val){ var arr = mpArr(v), i = arr.indexOf(String(val)); if (i >= 0) arr.splice(i, 1); return mpJoin(arr); }
  /* 분류는 빈 값 대신 `all` 을 쓰는 자리가 많다 — 목록에서는 `all` 을 빼고 본다.
     v40.26 — 예전 타일 키(tile_porcelain …)가 상태·저장값에 남아 있어도 `tile` 로 읽는다. */
  function mpCats(v){ return mpArr(v).filter(function(x){ return x && x !== 'all'; }).map(matCatKey); }
  function matIsDoorSub(m){ return /도어/.test(String((m && m.subType) || '')); }
  function matSplitMatch(m, k){
    if (k === undefined) k = state.matSplit;
    var ks = mpArr(k);
    if (!ks.length || !m) return true;
    if (m.category !== 'furniture_film') return true;
    for (var i = 0; i < ks.length; i++){
      if (ks[i] === 'door' && matIsDoorSub(m)) return true;
      if (ks[i] === 'film' && !matIsDoorSub(m)) return true;
    }
    return false;
  }

  /* ---- 스펙 파싱 — 마감/재질 · 색상 계열 · 두께/규격 ---- */
  var MP_FINISH = [
    ['PET', /(^|[^a-z])pet([^a-z]|$)/], ['PP', /(^|[^a-z])pp([^a-z]|$)/], ['LPM', /lpm/],
    ['HPL', /hpl/], ['SPC', /spc/], ['PVC', /pvc/], ['세라믹', /세라믹/], ['포세린', /포세린|자기질/],
    ['인조대리석', /인조대리석/], ['칸스톤', /칸스톤/], ['실크', /실크/], ['합지', /합지/],
    ['강마루', /강마루/], ['원목', /원목/], ['데코타일', /데코타일/],
    ['스테인리스', /스테인리스|sts/], ['알루미늄', /알루미늄/], ['무광', /무광/], ['유광', /유광/]
  ];
  function matFinishTags(m){
    if (!m) return [];
    if (m._mpFin) return m._mpFin;
    var hay = [m.name, m.subType, m.spec, m.note, m.series].join(' ').toLowerCase();
    var out = [];
    for (var i = 0; i < MP_FINISH.length; i++) if (MP_FINISH[i][1].test(hay)) out.push(MP_FINISH[i][0]);
    m._mpFin = out;
    return out;
  }
  var MP_COLORS = [
    ['화이트', /화이트|백색|순백|설화|오프화이트/],
    ['아이보리', /아이보리|크림|밀키|바닐라|엔틱화이트/],
    ['베이지', /베이지|샌드|오트|링클|살구|라떼|모래/],
    ['그레이', /그레이|회색|실버|메탈|스톤|콘크리트|그레이지|시멘트/],
    ['차콜', /차콜|숯|흑회|다크그레이/],
    ['블랙', /블랙|흑색|먹색|오닉스/],
    ['우드', /우드|오크|월넛|호두|애쉬|자작|티크|참죽|원목|메이플|체리/],
    ['브라운', /브라운|갈색|초콜릿|모카|커피|카멜|토프/],
    ['그린', /그린|녹색|올리브|세이지|카키|민트/],
    ['블루', /블루|청색|네이비|인디고|스카이/],
    ['레드', /레드|적색|버건디|와인|테라코타|코랄/],
    ['핑크', /핑크|로즈|살몬/],
    ['옐로', /옐로|황색|머스터드|레몬/]
  ];
  function mpHexFamily(hex){
    var h = String(hex || '').replace('#', '');
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    if (!/^[0-9a-fA-F]{6}$/.test(h)) return '';
    var r = parseInt(h.slice(0, 2), 16), g = parseInt(h.slice(2, 4), 16), b = parseInt(h.slice(4, 6), 16);
    var mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn, v = mx / 255;
    var hue = 0;
    if (d){
      if (mx === r) hue = 60 * (((g - b) / d) % 6);
      else if (mx === g) hue = 60 * ((b - r) / d + 2);
      else hue = 60 * ((r - g) / d + 4);
      if (hue < 0) hue += 360;
    }
    if (v > 0.9 && d < 10) return '화이트';
    if (v < 0.1) return '블랙';
    if (v < 0.26 && d < 16) return '차콜';
    if (d < 10) return v > 0.45 ? '그레이' : '차콜';
    if (hue >= 32 && hue < 68 && v > 0.74 && d <= 34) return '아이보리';
    if (hue < 18 || hue >= 340) return '레드';
    if (hue < 40) return (v < 0.55 ? '브라운' : '베이지');
    if (hue < 70) return '옐로';
    if (hue < 165) return '그린';
    if (hue < 250) return '블루';
    return '핑크';
  }
  function mpColorFamily(m){
    if (!m) return '';
    if (m._mpCol !== undefined) return m._mpCol;
    var txt = String(m.colorName || '') + ' ' + String(m.name || '');
    var out = '';
    for (var i = 0; i < MP_COLORS.length; i++){ if (MP_COLORS[i][1].test(txt)){ out = MP_COLORS[i][0]; break; } }
    var byHex = mpHexFamily(m.color);
    /* 글자와 실제 색(hex)이 크게 어긋나면 실제 색을 따른다(화이트라고 적혀 있는 검은 판 등). */
    if (out && byHex){
      var darkTxt = /블랙|차콜/.test(out), lightTxt = /화이트|아이보리/.test(out);
      if (lightTxt && /블랙|차콜/.test(byHex)) out = byHex;
      else if (darkTxt && /화이트|아이보리/.test(byHex)) out = byHex;
    }
    if (!out) out = byHex;
    m._mpCol = out;
    return out;
  }
  /* 슬롯에 연결된 분류가 도어뿐이면 `가구 도어`, 필름뿐이면 `가구 필름`, 섞여 있으면 둘 다. */
  function mpSplitFromLink(ff){
    var fs = (ff && ff.f) ? ff.f : [];
    var door = 0, film = 0;
    for (var i = 0; i < fs.length; i++){
      var f = fs[i];
      if (!f || f.cat !== 'furniture_film') continue;
      if (Array.isArray(f.subs) && f.subs.length){
        for (var j = 0; j < f.subs.length; j++){ if (/도어/.test(f.subs[j])) door++; else film++; }
      } else if (f.sub){
        if (/도어/.test(f.sub)) door++; else film++;
      }
    }
    if (door && !film) return 'door';
    if (film && !door) return 'film';
    return '';
  }
  function matSizeTag(m){
    if (!m) return '';
    var d = matDimTag(m);
    if (d) return d;
    var t = matThickTag(m);
    return t ? '두께 ' + t : '';
  }
  function mpFmtNum(n){
    return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }
  function mpToMm(v, unit){
    var n = parseFloat(String(v || '').replace(',', '.'));
    if (!isFinite(n) || !n) return 0;
    var u = String(unit || 'mm').toLowerCase();
    if (u === 'cm' || u === '㎝') return Math.round(n * 10);
    if (u === 'm') return Math.round(n * 1000);
    return Math.round(n);
  }
  /* 사이즈(원장 규격) — 타일·세라믹·벽지·필름처럼 규격을 알 수 있는 제품군만.
     데이터에 size_tag 가 있으면 그대로, 없으면 스펙 글자에서 읽는다. 롤 제품은 (롤)을 붙인다. */
  var MP_DIM_CATS = { tile: 1, wallpaper: 1, film: 1, furniture_film: 1, kitchen: 1, flooring: 1 };
  function matDimTag(m){
    if (!m) return '';
    if (m._mpDim !== undefined) return m._mpDim;
    var out = '';
    if (MP_DIM_CATS[m.category]){
      out = String(m.sizeTag || '');
      if (!out){
        var spec = String(m.spec || '') + ' ' + String(m.name || '');
        var roll = /롤|\broll\b/i.test(spec);
        /* 1,220 × 50,000 · 1,220mm × 50m · 1,220W × 2,440L 처럼 쉼표·단위·W/L 표기가 섞여도 읽는다. */
        var numRe = '(\\d{1,3}(?:,\\d{3})+|\\d{2,4}(?:\\.\\d+)?)';
        var unRe = '(mm|cm|㎜|㎝|m|W|L|H)?';
        var pr = new RegExp(numRe + '\\s*' + unRe + '\\s*[×xX*]\\s*' + numRe + '\\s*' + unRe, 'i');
        var r = spec.match(pr);
        if (r){
          var u1 = (r[2] || '').toLowerCase(), u2 = (r[4] || '').toLowerCase();
          /* `152x50cm` 처럼 뒤에만 단위가 있으면 두 값 모두 그 단위로 본다. */
          if (!u1 && u2) u1 = u2;
          var w = mpToMm(r[1].replace(/,/g, ''), u1 || 'mm');
          var h = mpToMm(r[3].replace(/,/g, ''), u2 || 'mm');
          /* 단위가 없는데 값이 작으면(122×100 같은 상품 표기) 규격으로 쓰지 않는다. */
          if (!u1 && !u2 && (w < 200 || h < 200)) w = h = 0;
          if (w && h){
            out = mpFmtNum(w) + '×' + mpFmtNum(h) + (roll || (h >= 10000 && w < 5000) ? '(롤)' : '');
          }
        } else {
          var p2 = spec.match(/(\d{2,4})\s*[×xX*]\s*(\d{2,4})/);
          if (p2) out = mpFmtNum(p2[1]) + '×' + mpFmtNum(p2[2]);
        }
      }
    }
    m._mpDim = out;
    return out;
  }
  /* 두께 — 0T·0mm 같은 무의미한 값은 빈 값으로 본다(탭·칩 숨김 판단에 쓰인다).
     두께가 뜻 있는 자재군(타일·바닥재·가구 필름/도어·필름)만 본다 — 가전 `50L`, 싱크볼 깊이 200mm 같은
     치수가 두께로 새어 들어오지 않게. */
  var MP_THK_CATS = { tile: 1, flooring: 1, furniture_film: 1, film: 1 };
  function matThickTag(m){
    if (!m) return '';
    if (m._mpThk !== undefined) return m._mpThk;
    var out = '';
    if (!MP_THK_CATS[m.category]){ m._mpThk = ''; return ''; }
    var t = String(m.thickness || '').trim();
    if (t){
      if (/^0(?:\.0+)?\s*(?:T|mm)$/i.test(t)) t = '';
      else if (/^\d+(?:\.\d+)?$/.test(t)) t += 'T';
    }
    out = t;
    if (!out){
      var spec = [m.spec, m.name, m.model].join(' ');
      var three = spec.match(/(\d{2,4})\s*[×xX*]\s*(\d{2,4})\s*[×xX*]\s*(\d{1,2}(?:\.\d)?)\s*mm/i);
      if (three && +three[3] >= 1 && +three[3] <= 30) out = three[3] + 'T';
      else {
        var tt = spec.match(/(\d{1,2}(?:\.\d)?)\s*[Tt](?![A-Za-z])/);
        if (tt && +tt[1] > 0 && +tt[1] <= 60) out = tt[1] + 'T';
      }
    }
    m._mpThk = out;
    return out;
  }
  function matFacetMatch(m, skip, s){
    var f = s ? (s._finish || '') : state.matFinish;
    var c = s ? (s._color || '') : state.matColor;
    var z = s ? (s._size || '') : state.matSize;
    var k = s ? (s._thick || '') : state.matThick;
    if (f && skip !== 'finish'){
      var fl = mpArr(f), hit = false, tags = matFinishTags(m);
      for (var fi = 0; fi < fl.length; fi++) if (tags.indexOf(fl[fi]) >= 0){ hit = true; break; }
      if (!hit) return false;
    }
    if (c && skip !== 'color'){ if (mpArr(c).indexOf(mpColorFamily(m)) < 0) return false; }
    if (z && skip !== 'size'){ if (mpArr(z).indexOf(matDimTag(m)) < 0) return false; }
    if (k && skip !== 'thick'){ if (mpArr(k).indexOf(matThickTag(m)) < 0) return false; }
    return true;
  }

  /* ---- 고르기 목록 한 벌 — 검색 · 분류/세부 · 브랜드 · 시리즈 · 마감 · 색상 · 규격 ---- */
  function mpPool(opt){
    opt = opt || {};
    /* opt.s 를 주면 그 조건(시트 초안)으로 목록을 센다 — 화면 state 는 건드리지 않는다. */
    var s = opt.s || mpState();
    var scope = opt.s ? (s._scope || 'all') : state.matScope;
    var all = matAll();
    var qt = s.q ? matQueryTokens(s.q) : null;
    var home = s.home || 'all';
    var favSet = null, recentSet = null;
    if (home === 'fav'){
      favSet = {};
      var fl = matFav();
      for (var fi = 0; fi < fl.length; fi++) favSet[fl[fi]] = 1;
    }
    if (home === 'recent'){
      recentSet = {};
      var rl = matRecent();
      for (var rj = 0; rj < rl.length; rj++) recentSet[rl[rj]] = 1;
    }
    var out = [];
    var gate = mpLib() ? false : matProposalGateOn('mat');
    for (var i = 0; i < all.length; i++){
      var m = all[i];
      if (m.disabled) continue;
      if (gate && !m.proposalOk) continue;
      if (favSet && !favSet[m.id]) continue;
      if (recentSet && !recentSet[m.id]) continue;
      if (home === 'pop' && !(m.pop > 0 || m.reviews >= 10)) continue;
      if (!opt.noCat && s.cat && s.cat !== 'all' && mpCats(s.cat).length && mpCats(s.cat).indexOf(m.category) < 0) continue;
      /* 키워드로 연결된 항목(거울·환풍기·배수 …)은 연결 범위 안에서만 보여 준다. */
      if (!mpLib() && !opt.noLink && scope === 'link' && state.matLink && state.matLink.length){
        var lhit = false;
        for (var lk = 0; lk < state.matLink.length; lk++){ if (matLinkMatch(m, state.matLink[lk])){ lhit = true; break; } }
        if (!lhit) continue;
      }
      if (!opt.noSplit && !matSplitMatch(m, opt.s ? s._split : undefined)) continue;
      if (!opt.noSub){
        var dsubs = opt.s ? s._subs : state.matSubs;
        var dexact = opt.s ? s._subExact : state.matSubExact;
        var subSel = mpArr(s.sub);
        if (subSel.length){
          var subHit = false;
          for (var sb = 0; sb < subSel.length; sb++){
            var subv = String(m.subType || '');
            if (dexact ? subv === subSel[sb] : subv.indexOf(subSel[sb]) >= 0){ subHit = true; break; }
          }
          if (!subHit) continue;
        }
        if (!subSel.length && Array.isArray(dsubs) && dsubs.length
          && dsubs.indexOf(m.subType) < 0) continue;
      }
      if (!opt.noBrand && s.brand && mpArr(s.brand).length && mpArr(s.brand).indexOf(m.brand) < 0) continue;
      /* v40.39 — 포인트타일은 규격(가장 긴 변 400mm)까지 본다 — 큰 판·규격 미상은 뺀다. */
      if (!mpLib() && !opt.noSub && state.matMaxMm && !matMaxSideOk(m, state.matMaxMm)) continue;
      if (!opt.noSeries && s.series && mpArr(s.series).length && mpArr(s.series).indexOf(m.series || '') < 0) continue;
      if (opt.noFacet !== true && !matFacetMatch(m, typeof opt.noFacet === 'string' ? opt.noFacet : '', opt.s || null)) continue;
      if (qt){
        var okq = true;
        for (var qi = 0; qi < qt.length; qi++){
          if ((m._hay || '').indexOf(qt[qi].t) >= 0) continue;
          if (qt[qi].z && (m._hayz || '').indexOf(qt[qi].z) >= 0) continue;
          okq = false; break;
        }
        if (!okq) continue;
      }
      out.push(m);
    }
    return out;
  }
  function mpRows(opt){
    var list = mpPool(opt);
    var sort = mpState().sort || 'pop';
    if (sort === 'comp'){
      list.sort(function(a, b){
        var d = (b.completeness || 0) - (a.completeness || 0);
        if (d) return d;
        if (!!a.subMat !== !!b.subMat) return a.subMat ? 1 : -1;
        return matNameCmp(a, b);
      });
      return list;
    }
    return matSortRows(list, sort);
  }
  function mpState(){ return matKindState(MPK); }
  /* v40.32 — 슬롯에 연결된 자재가 카탈로그에 아직 없으면(도어락·배수 등) `총 0개`로 막히지 않게
     같은 대분류 → 전체 자재 순으로 넓혀서 보여 준다. 넓혔다는 사실은 목록 위 한 줄로 알린다. */
  function mpFallbackCheck(){
    state.mpEmptyNote = '';
    if (!state.matPick || state.matPick.mode !== 'slot' || !state.matLoaded) return;
    var s = mpState();
    if (s.q || mpArr(s.sub).length || mpArr(s.brand).length || mpArr(s.series).length
      || mpArr(state.matFinish).length || mpArr(state.matColor).length
      || mpArr(state.matSize).length || mpArr(state.matThick).length) return;
    if (mpPool().length) return;
    var cat0 = (state.matLink[0] && state.matLink[0].cat) || state.matCat || 'all';
    state.matScope = 'all'; state.matLink = [];
    state.matSub = ''; state.matSubs = null; state.matSubExact = false;
    state.matCat = cat0;
    if (!mpPool().length) state.matCat = 'all';
    if (!mpPool().length) return;
    state.mpEmptyNote = '이 항목에 연결된 자재가 아직 없어 ' + (state.matCat === 'all' ? '전체 자재' : matCatLabel(state.matCat)) + '에서 골라 주세요.';
  }
  function mpTitleText(){ return String(pickTitle() || '자재 고르기').replace(/\s*·\s*공통 연결$/, ''); }
  function mpSiteText(){ var st = currentSite(); return st ? String(st.name || '현장') : '자재 고르기'; }
  function mpCur(){ try { return pickSlotMaterial(); } catch(e){ return null; } }
  function mpCurId(){ var c = mpCur(); return c ? String(c.materialId || c.id || '') : ''; }
  function mpSelected(m){
    if (!m) return false;
    var id = mpCurId();
    if (id && String(m.id) === id) return true;
    var c = mpCur();
    return !!(c && c.model && m.model && String(c.model) === String(m.model)
      && String(c.brand || '') === String(m.brand || ''));
  }
  function mpSpaceKey(){
    var p = state.matPick;
    return (p && (p.mode === 'slot' || p.mode === 'common')) ? String(p.space || '') : '';
  }
  function mpHeroSrc(){
    var site = currentSite();
    var p = site ? proposalOf(site) : null;
    var sp = mpSpaceKey() ? propSpaceOf(mpSpaceKey()) : null;
    var src = '';
    if (p && sp){ try { src = fxSpacePhoto(p, sp).src; } catch(e){} }
    if (!src && p){
      var list = spacesOf(p), pickSp = null;
      for (var i = 0; i < list.length; i++){ if (list[i].key === 'living'){ pickSp = list[i]; break; } }
      if (!pickSp && list.length) pickSp = list[0];
      if (pickSp){ try { src = fxSpacePhoto(p, pickSp).src; } catch(e){} }
    }
    return src || '/img/spaces/living.jpg';
  }
  /* 이 공간에서 실제로 쓰는 분류 — 공간 안 모든 항목의 연결 분류에서 모은다(품목에 맞는 칩 순서). */
  function mpSpaceCats(){
    var key = mpSpaceKey(), site = currentSite();
    if (!key || !site) return [];
    var sp = propSpaceOf(key);
    if (!sp) return [];
    var p = proposalOf(site);
    var items = slotsOf(p, sp);
    var out = [];
    for (var i = 0; i < items.length; i++){
      var ff = finFiltersOf(sp, items[i][0]);
      var fs = (ff && ff.f) ? ff.f : [];
      for (var j = 0; j < fs.length; j++){
        var cat = fs[j].cat;
        if (cat && cat !== 'all' && out.indexOf(cat) < 0) out.push(cat);
      }
    }
    return out;
  }

  /* ================= v40.34 — 자재 선택 · 마감재 리스트 시안(좌측 자재분류 레일) =================
     시안(390px): 상단 바(뒤로 · 제목 · 검색 · 찜 · 적용하기) → 공간 탭
     → 좌측 `자재분류` 세로 레일 | 우측 검색·조건 칩·2열 카드 → 아래 고정 선택 바.
     같은 뼈대를 `자재 고르기`(mat)와 `자재 라이브러리`(lib)가 함께 쓴다(MPK). */
  var MPK = 'mat';
  function mpLib(){ return MPK === 'lib'; }

  /* ---- 선택(초안) — 카드에서 고르면 아래 바에 담기고, `선택적용`에서 슬롯에 넣는다 ---- */
  function mpStageId(){ return state.mpStage ? String(state.mpStage) : ''; }
  function mpStaged(){ var id = mpStageId(); return id ? matById(id) : null; }
  function mpIsStaged(m){ return !!(m && mpStageId() && String(m.id) === mpStageId()); }

  /* ---- 상단 바 ---- */
  function mpTitleMain(){ return mpLib() ? '자재 라이브러리' : '마감재 리스트'; }
  function mpTopSub(){
    if (mpLib()){
      var s0 = mpState(), all = matAll().length;
      var catTxt = (s0.cat && s0.cat !== 'all') ? matCatLabel(s0.cat) + (s0.sub ? ' › ' + s0.sub : '') : '전체 분류';
      return (all ? all.toLocaleString('ko-KR') + '종' : '불러오는 중…') + ' · ' + catTxt + (s0.brand ? ' · ' + s0.brand : '');
    }
    var base = String(pickTitle() || '자재 고르기').replace(/\s*·\s*공통 연결$/, '');
    var cur = mpCur();
    if (cur){
      var nm = (typeof finMatName === 'function' ? finMatName(cur) : '') || matTitle(cur) || cur.model || '';
      if (cur.status === 'todo') nm += ' · 미정';
      return base + ' · 지금 ' + nm;
    }
    return base;
  }
  function mpActsHTML(){
    var s = mpState(), lib = mpLib();
    var favOn = s.home === 'fav';
    var html = '<button type="button" class="mp-a" data-act="m4-search-toggle" aria-label="검색">' + fxIco('search') + '</button>'
      + '<button type="button" class="mp-a' + (favOn ? ' on' : '') + '" data-act="mat-home" data-kind="' + MPK + '" data-home="' + (favOn ? 'all' : 'fav') + '" aria-label="찜한 자재" aria-pressed="' + (favOn ? 'true' : 'false') + '">'
      + heartSvg(favOn) + (matFav().length ? '<em>' + matFav().length + '</em>' : '') + '</button>';
    if (lib){
      html += '<button type="button" class="mp-a' + (state.libAdmin ? ' on' : '') + '" data-act="lib-admin" aria-label="품질 검수" aria-pressed="' + (state.libAdmin ? 'true' : 'false') + '">' + fxIco('scale') + '</button>'
        + '<button type="button" class="mp-a" data-act="lib-new" aria-label="자재 추가">' + fxIco('plus') + '</button>';
    } else {
      html += '<button type="button" class="mp-applytop" data-act="mp-apply" aria-label="적용하기"><i class="fxi" aria-hidden="true">' + (FX_ICO.check || '') + '</i><span>적용하기</span></button>';
    }
    return html;
  }
  function heartSvg(on){
    return '<svg viewBox="0 0 24 24" fill="' + (on ? 'currentColor' : 'none') + '" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round">'
      + '<path d="M12 20.2s-7.3-4.4-7.3-9.3A4.15 4.15 0 0 1 12 8.2a4.15 4.15 0 0 1 7.3 2.7c0 4.9-7.3 9.3-7.3 9.3z"/></svg>';
  }
  function mpTopHTML(){
    var lib = mpLib();
    var head = lib
      ? '<div class="mp-ttl"><b>' + esc(mpTitleMain()) + '</b><span>' + esc(mpTopSub()) + '</span></div>'
      : '<button type="button" class="mp-ttl" data-act="mp-current" aria-label="지금 지정한 자재 보기">'
        + '<b>' + esc(mpTitleMain()) + '</b><span>' + esc(mpTopSub()) + '</span></button>';
    return '<div class="mp-top">'
      + '<button type="button" class="mp-back" data-act="' + (lib ? 'go-home' : 'mat-close') + '" aria-label="' + (lib ? '홈으로 돌아가기' : '마감재 리스트 닫기') + '">' + fxIco('back') + '</button>'
      + head
      + '<div class="mp-acts">' + mpActsHTML() + '</div>'
      + '</div>';
  }

  /* ---- 공간 탭(자재 고르기) / 보기 탭(라이브러리) ---- */
  function mpSpacesHTML(){
    if (mpLib()){
      var s = mpState();
      var defs = [['all', '전체'], ['recent', '최근 본'], ['pop', '인기']];
      return '<div class="mp-spaces" role="tablist" aria-label="보기">'
        + defs.map(function(d){
            var on = s.home === d[0];
            return '<button type="button" class="mp-sp' + (on ? ' on' : '') + '" role="tab" aria-selected="' + (on ? 'true' : 'false') + '"'
              + ' data-act="mat-home" data-kind="lib" data-home="' + d[0] + '">' + d[1] + '</button>';
          }).join('')
        + '</div>';
    }
    var pick = state.matPick || {};
    if (pick.mode !== 'slot' || !currentSite()) return '';
    var spaces = spacesOf(proposalOf(currentSite()));
    if (spaces.length < 2) return '';
    var curKey = String(pick.space || '');
    return '<div class="mp-spaces" role="tablist" aria-label="공간">'
      + spaces.map(function(sp){
          var on = sp.key === curKey;
          return '<button type="button" class="mp-sp' + (on ? ' on' : '') + '" role="tab" aria-selected="' + (on ? 'true' : 'false') + '"'
            + ' data-act="mp-space" data-space="' + esc(sp.key) + '">' + esc(sp.ko) + '</button>';
        }).join('')
      + '</div>';
  }

  /* ---- 좌측 세로 레일(자재분류) ---- */
  var MP_RAIL_LABEL = {
    wallpaper: '벽지', flooring: '마루', tile: '타일', film: '필름',
    furniture_door: '가구도어', furniture_film: '가구필름', door: '문짝',
    molding: '몰딩', deco_molding: '데코몰딩', baseboard: '걸레받이', glass_mirror: '유리거울',
    handle: '방문하드웨어', hardware: '도어락/인터폰', window: '창호', bath: '욕실',
    countertop: '상판', sink: '싱크', hood: '후드', kitchen_acc: '주방용품',
    smallappliance: '조리기기', switch: '스위치', outlet: '콘센트',
    lighting: '조명', appliance: '가전', electronics: '전자기기', grout: '줄눈'
  };
  function mpRailLabel(key){ return MP_RAIL_LABEL[key] || matCatLabel(key); }
  function mpRailItems(){
    var s = mpState();
    var pool = mpPool({ noCat: true, noSplit: true, noFacet: true });
    var n = {}, nDoor = 0, nFilm = 0;
    for (var i = 0; i < pool.length; i++){
      var m = pool[i];
      n[m.category] = (n[m.category] || 0) + 1;
      if (m.category === 'furniture_film'){ if (matIsDoorSub(m)) nDoor++; else nFilm++; }
    }
    var order = [];
    var add = function(k){ if (k && k !== 'all' && order.indexOf(k) < 0) order.push(k); };
    if (!mpLib()){
      (state.matLink || []).forEach(function(f){ add(f.cat); });
      mpSpaceCats().forEach(add);
    }
    var rest = [];
    for (var c = 0; c < MAT_CATS.length; c++){ var k = MAT_CATS[c][0]; if (order.indexOf(k) < 0 && n[k]) rest.push(k); }
    rest.sort(function(a, b){ return (n[b] || 0) - (n[a] || 0); });
    rest.forEach(add);
    var items = [{ key: 'all', label: '전체', ico: 'all', act: 'cat', val: 'all', on: (!s.cat || s.cat === 'all') }];
    for (var j = 0; j < order.length; j++){
      var key = order[j];
      if (!n[key]) continue;
      if (key === 'furniture_film' && !mpLib()){
        var unionOn = s.cat === 'furniture_film' && !state.matSplit;
        if (nDoor) items.push({ key: 'door', label: '가구도어', ico: 'furniture_door', act: 'split', val: 'door', on: s.cat === 'furniture_film' && state.matSplit === 'door', half: unionOn });
        if (nFilm) items.push({ key: 'film', label: '가구필름', ico: 'furniture_panel', act: 'split', val: 'film', on: s.cat === 'furniture_film' && state.matSplit === 'film', half: unionOn });
        continue;
      }
      items.push({ key: key, label: mpRailLabel(key), ico: key, act: 'cat', val: key, on: s.cat === key && !state.matSplit });
    }
    return items;
  }
  function mpRailHTML(){
    var items = mpRailItems();
    var catAct = mpLib() ? 'lib-cat' : 'mat-cat';
    return '<aside class="mp-rail" aria-label="자재분류">'
      + '<b class="mp-rail-h">자재분류</b>'
      + items.map(function(it){
          var attrs = it.act === 'split'
            ? 'data-act="mp-split" data-split="' + it.val + '"'
            : 'data-act="' + catAct + '" data-cat="' + esc(it.val) + '"';
          return '<button type="button" class="mp-rcat' + (it.on ? ' on' : (it.half ? ' half' : '')) + '" ' + attrs + ' aria-pressed="' + (it.on ? 'true' : 'false') + '">'
            + mpIco(it.ico) + '<em>' + esc(it.label) + '</em></button>';
        }).join('')
      + '</aside>';
  }

  /* ---- 검색 · 보기 전환 ---- */
  function mpSearchBarHTML(){
    var q = mpState().q || '';
    var lib = mpLib();
    var view = (lib ? state.libView : state.matView) || 'grid';
    return '<div class="mp-headrow">'
      + '<div class="mp-searchbar" role="search">'
      +   '<i class="fxi" aria-hidden="true">' + (FX_ICO.search || '') + '</i>'
      +   '<input id="' + (lib ? 'libQuery' : 'matQuery') + '" class="no-box" type="search" autocomplete="off" enterkeyhint="search" placeholder="자재명 · 모델명 · 브랜드" value="' + esc(q) + '">'
      +   (q ? '<button type="button" class="sx" data-act="mat-search-clear" data-kind="' + MPK + '" aria-label="검색어 지우기">×</button>' : '')
      + '</div>'
      + '<div class="mp-view" role="group" aria-label="보기 방식">'
      +   '<button type="button" class="' + (view === 'grid' ? 'on' : '') + '" data-act="mat-view" data-kind="' + MPK + '" data-view="grid" aria-label="2열로 보기">'
      +     '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><rect x="3.6" y="3.6" width="7.2" height="7.2" rx="1.3"/><rect x="13.2" y="3.6" width="7.2" height="7.2" rx="1.3"/><rect x="3.6" y="13.2" width="7.2" height="7.2" rx="1.3"/><rect x="13.2" y="13.2" width="7.2" height="7.2" rx="1.3"/></svg></button>'
      +   '<button type="button" class="' + (view === 'list' ? 'on' : '') + '" data-act="mat-view" data-kind="' + MPK + '" data-view="list" aria-label="리스트로 보기">'
      +     '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M4 7h16M4 12h16M4 17h16"/></svg></button>'
      + '</div>'
      + '</div>';
  }

  /* ---- 조건 드롭다운 칩 (브랜드 · 시리즈 · 종류 · 색상 · 재질) ---- */
  function mpFdropsHTML(){
    var s = mpState(), lib = mpLib();
    var defs = lib
      ? [['brand', '브랜드'], ['series', '시리즈'], ['sub', '종류']]
      : [['brand', '브랜드'], ['series', '시리즈'], ['sub', '종류'], ['color', '색상'], ['finish', '재질']];
    var out = defs.map(function(d){
      var n = d[0] === 'color' ? mpArr(state.matColor).length
        : d[0] === 'finish' ? mpArr(state.matFinish).length
        : mpArr(s[d[0]]).length;
      return '<button type="button" class="mp-fdrop' + (n ? ' on' : '') + '" data-act="mp-facet" data-facet="' + d[0] + '">'
        + '<span>' + d[1] + '</span>' + (n ? '<em>' + n + '</em>' : '')
        + '<i class="car" aria-hidden="true">' + (FX_ICO.caret || '') + '</i></button>';
    }).join('');
    return '<div class="mp-fdrops" role="group" aria-label="조건">' + out
      + '<button type="button" class="mp-fall" data-act="mp-facet" data-facet="cat" aria-label="모든 조건 보기">' + fxIco('filter') + '</button>'
      + '</div>';
  }

  function mpSortLabel(v){ return v === 'name' ? '이름순' : (v === 'comp' ? '완성률순' : '추천순'); }
  function mpCondChips(){
    var s = mpState();
    var out = [];
    if (s.home === 'fav') out.push({ f: 'home', t: '찜한 자재' });
    if (s.home === 'recent') out.push({ f: 'home', t: '최근 본' });
    if (s.q) out.push({ f: 'q', t: '“' + s.q + '”' });
    var cats = mpCats(s.cat);
    for (var ci = 0; ci < cats.length; ci++){
      if (cats[ci] === 'furniture_film' && mpArr(s._split || state.matSplit).length){
        var sps = mpArr(s._split || state.matSplit);
        for (var si = 0; si < sps.length; si++) out.push({ f: 'split', v: sps[si], t: sps[si] === 'door' ? '가구 도어' : '가구 필름' });
      } else {
        out.push({ f: 'cat', v: cats[ci], t: matCatLabel(cats[ci]) });
      }
    }
    var addAll = function(v, f){ mpArr(v).forEach(function(x){ out.push({ f: f, v: x, t: x }); }); };
    addAll(s.sub, 'sub');
    /* v40.33 — 연결 분류가 여럿이면(예: 조명·스위치·콘센트) 걸린 분류를 하나씩 칩으로 보여 준다.
       × 를 누르면 그 분류만 빠진다. */
    if (!mpLib() && state.matScope === 'link' && (state.matLink || []).length){
      var catSel = mpCats(s.cat);
      (state.matLink || []).forEach(function(f){
        var lc = f && f.cat;
        if (!lc || lc === 'all' || catSel.indexOf(lc) >= 0) return;
        if (out.some(function(x){ return x.f === 'link' && x.v === lc; })) return;
        out.push({ f: 'link', v: lc, t: matCatLabel(lc) });
      });
    }
    addAll(s.brand, 'brand');
    addAll(s.series, 'series');
    if (!mpLib()){
      addAll(state.matFinish, 'finish');
      addAll(state.matColor, 'color');
      addAll(state.matSize, 'size');
      addAll(state.matThick, 'thick');
    }
    if (mpLib() && state.libFilter){
      var qName = { img: '사진 없음', spec: '규격 미기재', code: '코드 없음', series: '시리즈 없음', src: '출처 없음', dup: '중복 후보', off: '비활성' }[state.libFilter];
      if (qName) out.push({ f: 'quality', t: qName });
    }
    return out;
  }
  function mpFSumHTML(){
    var chips = mpCondChips();
    if (!chips.length) return '';
    var x = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/></svg>';
    return '<div class="mp-fsum" aria-label="선택 필터">'
      + '<span class="mp-fsum-t">선택필터 <b>' + chips.length + '</b></span>'
      + chips.map(function(c){
          return '<button type="button" class="m4-fchip" data-act="m4-fclear" data-f="' + c.f + '" data-v="' + esc(c.v || '') + '" data-kind="' + MPK + '" title="이 조건 빼기">'
            + '<span>' + esc(c.t) + '</span>' + x + '</button>';
        }).join('')
      + '<button type="button" class="mp-reset" data-act="m4-fclear" data-f="all" data-kind="' + MPK + '">'
      +   '<i class="fxi" aria-hidden="true">' + (FX_ICO.undo || '') + '</i><span>초기화</span></button>'
      + '</div>';
  }
  function mpBarHTML(rows){
    var s = mpState();
    return '<div class="mp-bar">'
      + '<span class="mp-count">총 <b>' + rows.length.toLocaleString('ko-KR') + '</b>개</span>'
      + '<button type="button" class="mp-sort" data-act="mp-sort-cycle" data-kind="' + MPK + '" aria-label="목록 정렬 바꾸기">'
      +   esc(mpSortLabel(s.sort)) + '<i class="car" aria-hidden="true">' + (FX_ICO.caret || '') + '</i></button>'
      + '</div>';
  }
  function mpGateHTML(){
    if (mpLib() || !state.matPick || !/^(slot|common|grout|extra)$/.test(String(state.matPick.mode || ''))) return '';
    return '';
  }

  /* ---- 카드 ---- */
  function mpSpecChips(m){
    var out = [];
    var sub = String(m.subType || '');
    if (sub){
      var parts = sub.split('·').map(function(x){ return x.trim(); }).filter(Boolean);
      for (var i = 0; i < parts.length && out.length < 2; i++) if (out.indexOf(parts[i]) < 0) out.push(parts[i]);
    } else if (m.categoryLabel){
      out.push(m.categoryLabel);
    }
    var fin = matFinishTags(m);
    for (var j = 0; j < fin.length && out.length < 2; j++){
      var dup = false;
      for (var k = 0; k < out.length; k++) if (out[k].toLowerCase().indexOf(fin[j].toLowerCase()) >= 0) dup = true;
      if (!dup) out.push(fin[j]);
    }
    return out.slice(0, 2);
  }
  function mpCardHTML(m){
    var p = matNameParts(m);
    var src = mat4ImgSrc(m);
    var hex = (m.color && /^#[0-9a-fA-F]{3,8}$/.test(m.color)) ? m.color : '';
    var lib = mpLib();
    var staged = !lib && mpIsStaged(m);
    var cur = !lib && mpSelected(m);
    var fav = matIsFav(m.id);
    var chips = mpSpecChips(m);
    var noPick = !m.proposalOk && !lib;
    var title = [p.brand, p.name].filter(Boolean).join(' ');
    return '<article class="mp-card' + (staged ? ' on' : '') + (cur ? ' cur' : '') + '" data-act="' + (lib ? 'mat-detail' : 'mp-card') + '" data-id="' + esc(m.id) + '" data-kind="' + MPK + '" role="button" tabindex="0" aria-label="' + esc(title || m.model || '제품') + '">'
      + '<div class="mp-ph' + (src ? '' : ' noimg') + '"' + (hex ? ' style="background:' + esc(hex) + '"' : '') + '>'
      +   '<span class="fb"><i>' + esc((m.categoryLabel || '제품').slice(0, 1)) + '</i><span>' + matNoImgLabel(src, hex) + '</span></span>'
      +   (src ? '<img src="' + esc(src) + '" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">' : '')
      +   matPopBadge(m, 'on-ph')
      +   (cur ? '<span class="mp-tag sel">지정됨</span>' : (noPick ? '<span class="mp-tag no">' + (m.inspectionStatus === '검수완료' ? '부속' : '미검수') + '</span>' : ''))
      +   '<button type="button" class="mp-fav' + (fav ? ' on' : '') + '" data-act="mat-fav" data-id="' + esc(m.id) + '" aria-label="찜" aria-pressed="' + (fav ? 'true' : 'false') + '">' + heartSvg(fav) + '</button>'
      + '</div>'
      + '<div class="mp-b">'
      +   '<span class="mp-brand">' + esc([p.brand, m.series].filter(Boolean).join(' · ') || matCatLabel(m.category)) + '</span>'
      +   '<b class="mp-name">' + esc(p.name) + '</b>'
      +   '<span class="mp-model">' + esc([m.model, m.spec].filter(Boolean).join(' · ') || m.subType || '') + '</span>'
      +   '<div class="mp-chips">' + chips.map(function(c){ return '<span>' + esc(c) + '</span>'; }).join('') + '</div>'
      + '</div>'
      + '</article>';
  }
  function mpRowHTML(m){
    var p = matNameParts(m);
    var src = mat4ImgSrc(m);
    var hex = (m.color && /^#[0-9a-fA-F]{3,8}$/.test(m.color)) ? m.color : '';
    var lib = mpLib();
    var staged = !lib && mpIsStaged(m);
    var cur = !lib && mpSelected(m);
    var fav = matIsFav(m.id);
    var chips = mpSpecChips(m);
    return '<article class="mp-row' + (staged ? ' on' : '') + (cur ? ' cur' : '') + '" data-act="' + (lib ? 'mat-detail' : 'mp-card') + '" data-id="' + esc(m.id) + '" data-kind="' + MPK + '" role="button" tabindex="0">'
      + '<div class="mp-row-ph' + (src ? '' : ' noimg') + '"' + (hex ? ' style="background:' + esc(hex) + '"' : '') + '>'
      +   '<span class="fb">' + esc((m.categoryLabel || '제품').slice(0, 1)) + '</span>'
      +   (src ? '<img src="' + esc(src) + '" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">' : '')
      + '</div>'
      + '<div class="mp-row-m">'
      +   '<span class="mp-brand">' + (m.popularRank ? matPopBadge(m) : '') + esc([p.brand, m.series].filter(Boolean).join(' · ') || matCatLabel(m.category)) + '</span>'
      +   '<b class="mp-name">' + esc(p.name) + '</b>'
      +   '<span class="mp-model">' + esc([m.model, m.spec].filter(Boolean).join(' · ') || m.subType || '') + '</span>'
      +   '<div class="mp-chips">' + chips.map(function(c){ return '<span>' + esc(c) + '</span>'; }).join('') + '</div>'
      + '</div>'
      + '<button type="button" class="mp-fav' + (fav ? ' on' : '') + '" data-act="mat-fav" data-id="' + esc(m.id) + '" aria-label="찜">' + heartSvg(fav) + '</button>'
      + '</article>';
  }
  function mpEmptyHTML(){
    if (!state.matLoaded && !matAll().length) return '<div class="m4-empty"><b>자재 목록을 불러오는 중…</b>카탈로그를 한 번만 받습니다.</div>';
    var s = mpState();
    if (s.home === 'fav') return '<div class="m4-empty"><b>아직 찜한 자재가 없어요</b>카드 오른쪽 위 하트를 눌러 담아 두면 여기 모입니다.</div>';
    if (s.home === 'recent') return '<div class="m4-empty"><b>최근에 본 제품이 없어요</b>제품을 눌러 상세를 보면 여기에 쌓입니다.</div>';
    if (!mpLib() && matProposalGateOn('mat')) return '<div class="m4-empty"><b>검수 완료 자재가 없어요</b>고객 제안서에는 검수 완료 자재만 넣을 수 있어요.'
      + '<br><button type="button" class="btn sm ghost" data-act="mat-gate-toggle">전체 보기</button></div>';
    return '<div class="m4-empty"><b>찾는 자재가 없어요</b>브랜드·제품명·코드로 다시 찾거나 조건을 풀어 보세요.'
      + (s.q ? '<br><button type="button" class="btn sm ghost" data-act="mat-search-clear" data-kind="' + MPK + '">검색어 지우기</button>' : '')
      + '</div>';
  }
  function mpCardsHTML(rows, view){
    if (!rows.length) return mpEmptyHTML();
    var limit = matShownOf(MPK) || MAT_PAGE;
    var shown = rows.slice(0, limit);
    var html = view === 'list'
      ? '<div class="mp-list">' + shown.map(mpRowHTML).join('') + '</div>'
      : '<div class="mp-grid">' + shown.map(mpCardHTML).join('') + '</div>';
    if (rows.length > shown.length){
      html += '<div class="m4-more"><button type="button" data-act="' + (mpLib() ? 'lib-more' : 'mat-more') + '">더 보기 · 남은 '
        + (rows.length - shown.length).toLocaleString('ko-KR') + '개</button></div>';
    }
    return html;
  }

  /* ---- 하단 선택 바 (자재 고르기) ---- */
  function mpSelBarHTML(){
    if (mpLib() || !state.matPick) return '';
    var m = mpStaged();
    if (!m) return '';
    var p = matNameParts(m);
    var src = mat4ImgSrc(m);
    var hex = (m.color && /^#[0-9a-fA-F]{3,8}$/.test(m.color)) ? m.color : '';
    return '<div class="mp-selbar" role="region" aria-label="선택한 자재">'
      + '<span class="mp-sel-n">선택한 자재 <b>1</b>개</span>'
      + '<div class="mp-sel-item">'
      +   '<button type="button" class="mp-sel-open" data-act="mp-sel-detail" aria-label="제품 상세 보기">'
      +     '<span class="mp-sel-sw' + (src ? '' : ' noimg') + '"' + (hex ? ' style="background:' + esc(hex) + '"' : '') + '>' + (src ? '<img src="' + esc(src) + '" alt="">' : '') + '</span>'
      +     '<span class="mp-sel-t"><b>' + esc(p.name) + '</b><small>' + esc([p.brand, m.model].filter(Boolean).join(' · ')) + '</small></span>'
      +   '</button>'
      +   '<button type="button" class="mp-sel-x" data-act="mp-unstage" aria-label="선택 빼기">×</button>'
      + '</div>'
      + '<button type="button" class="mp-apply" data-act="mp-apply"><i class="fxi" aria-hidden="true">' + (FX_ICO.check || '') + '</i><span>선택적용</span></button>'
      + '</div>';
  }

  /* v40.32 — 검수 안내 바가 있던 자리에 `지금 목록에 있는 브랜드`를 로고·이름 카드로 깐다.
     누르면 그 브랜드로 걸러 바로 `종류` 선택으로 넘어간다(대표 지시). */
  function mpBrandLogoHTML(brand, first){
    var logos = (typeof window !== 'undefined' && window.MPB_LOGOS) || {};
    var base = String(brand || '').replace(/\s*[\(\[].*$/, '').trim();
    var official = (typeof window !== 'undefined' && window.MPB_OFFICIAL && window.MPB_OFFICIAL.get) ? window.MPB_OFFICIAL.get(brand) : null;
    var resolved = logos[brand] ? brand : (logos[base] ? base : '');
    if (!resolved && base === '계림') resolved = '계림요업';
    if (!resolved && brand && /베니프/.test(brand)) resolved = 'LX하우시스 베니프';
    if (official) return '<span class="mp-blogo is-logo">' + window.mpBrandLogo(brand) + '</span>';
    if (resolved) return '<span class="mp-blogo is-logo">' + window.mpBrandLogo(resolved) + '</span>';
    var src = first ? mat4ImgSrc(first) : '';
    if (src) return '<span class="mp-blogo"><img src="' + esc(src) + '" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer"></span>';
    return '<span class="mp-blogo is-mark">' + esc(String(brand || '?').replace(/[\(\[].*$/, '').slice(0, 2)) + '</span>';
  }
  function mpBrandStripHTML(){
    var pool;
    try { pool = mpPool({ noBrand: true }); } catch(e){ return ''; }
    if (!pool.length) return '';
    var cnt = {}, first = {}, order = [];
    for (var i = 0; i < pool.length; i++){
      var b = String(pool[i].brand || '').trim();
      /* v40.39 — 브랜드가 하나뿐이어도 보여 준다(예: 방문하드웨어 = カ와준).
         브랜드 없는 `공통` 자재만 있는 칸에는 브랜드 줄을 두지 않는다. */
      if (!b || b === '공통') continue;
      if (!has(cnt, b)){ cnt[b] = 0; first[b] = pool[i]; order.push(b); }
      cnt[b]++;
    }
    if (!order.length) return '';
    order.sort(function(a, c){ return cnt[c] - cnt[a] || a.localeCompare(c, 'ko'); });
    var sel = mpArr(mpState().brand);
    var top = order.slice(0, 14);
    var act = mpLib() ? 'lib-brand' : 'mp-brand-pick';
    return '<div class="mp-brands" role="group" aria-label="브랜드별 보기">'
      + '<span class="mp-brands-t">브랜드</span>'
      + top.map(function(b){
          var on = sel.indexOf(b) >= 0;
          return '<button type="button" class="mp-bcard' + (on ? ' on' : '') + '" data-act="' + act + '" data-brand="' + esc(b) + '"'
            + ' aria-pressed="' + (on ? 'true' : 'false') + '">'
            + mpBrandLogoHTML(b, first[b])
            + '<b>' + esc(b.replace(/[\(\[].*$/, '').trim()) + '</b>'
            + '<em>' + cnt[b] + '</em>'
            + '</button>';
        }).join('')
      + '</div>';
  }

  /* ---- 화면 전체 ---- */
  function mpExtraHTML(){
    if (!mpLib()) return state.matCustomForm ? '<div class="m4-formwrap">' + materialCustomFormHTML() + '</div>' : '';
    var html = '';
    if (state.matCustomForm === 'lib' && !state.libEditBase) html += '<div class="m4-formwrap">' + materialCustomFormHTML() + '</div>';
    if (state.libEditBase) html += '<div class="m4-formwrap">' + matOverrideFormHTML(matById(state.libEditBase) || {}) + '</div>';
    if (state.libAdmin) html += '<div class="m4-admin">' + matQualityHTML(matAll()) + '</div>';
    if (currentSite()) html += matBoardSectionHTML(currentSite());
    return html;
  }
  /* v40.60 — 대표 시안(#40220): 앞 화면에서 공간+분류를 이미 골랐으므로
     자재 고르기 창은 `브랜드 로고 줄 → 시리즈/종류/색상 줄 → 전체 N개·보기·정렬 → 2열 카드`만 남긴다.
     (좌측 분류 레일·공간 탭·늘 떠 있던 검색창은 이 화면에서 뺀다. 검색은 상단 돋보기로 연다.) */
  function mpPickFacetPool(f){
    try {
      if (f === 'series') return mpPool({ noSeries: true });
      if (f === 'sub') return mpPool({ noSub: true, noSplit: true });
      return mpPool({ noFacet: 'color' });
    } catch(e){ return []; }
  }
  function mpPickChipRow(label, f, items, selArr){
    if (!items || items.length < 2) return '';
    var on = function(v){ return mpArr(selArr).indexOf(String(v)) >= 0; };
    return '<div class="mp-frow"><span class="mp-frow-t">' + label + '</span>'
      + '<div class="mp-frow-v" role="group" aria-label="' + label + '">'
      + '<button type="button" class="mp-fc' + (!mpArr(selArr).length ? ' on' : '') + '"'
      +   ' data-act="m4-fclear" data-f="' + f + '" data-kind="mat">전체</button>'
      + items.map(function(it){
          return '<button type="button" class="mp-fc' + (on(it.v) ? ' on' : '') + '"'
            + ' data-act="mp-set" data-f="' + f + '" data-v="' + esc(it.v) + '"'
            + ' aria-pressed="' + (on(it.v) ? 'true' : 'false') + '">' + esc(it.label) + '</button>';
        }).join('')
      + '</div></div>';
  }
  function mpPickFacetHTML(){
    var s = mpState();
    var seriesItems = [], seen = {};
    mpPickFacetPool('series').forEach(function(m){
      var v = String(m.series || '').trim();
      if (!v || seen[v]) return;
      seen[v] = 1; seriesItems.push({ v: v, label: v });
    });
    var subItems = [], seenSub = {};
    mpPickFacetPool('sub').forEach(function(m){
      var v = String(m.subType || '').trim();
      if (!v || seenSub[v]) return;
      seenSub[v] = 1; subItems.push({ v: v, label: v });
    });
    /* 색상 — 실제 색(hex)이 있는 자재만 계열로 묶는다. */
    var famN = {}, famOrder = [];
    mpPickFacetPool('color').forEach(function(m){
      var fam = mpColorFamily(m);
      if (!fam) return;
      if (!has(famN, fam)){ famN[fam] = 0; famOrder.push(fam); }
      famN[fam]++;
    });
    famOrder.sort(function(a, b){ return famN[b] - famN[a]; });
    var colorSel = mpArr(state.matColor);
    var colorRow = famOrder.length >= 2
      ? '<div class="mp-frow"><span class="mp-frow-t">색상</span>'
        + '<div class="mp-frow-v mp-frow-colors" role="group" aria-label="색상">'
        + '<button type="button" class="mp-fc' + (!colorSel.length ? ' on' : '') + '" data-act="m4-fclear" data-f="color" data-kind="mat">전체</button>'
        + famOrder.slice(0, 9).map(function(fam){
            var on = colorSel.indexOf(fam) >= 0;
            return '<button type="button" class="mp-csw' + (on ? ' on' : '') + '" data-act="mp-set" data-f="color" data-v="' + esc(fam) + '"'
              + ' style="--sw:' + mpf2Hex(fam) + '" title="' + esc(fam) + '" aria-label="' + esc(fam) + '" aria-pressed="' + (on ? 'true' : 'false') + '"></button>';
          }).join('')
        + '<button type="button" class="mp-cfilter" data-act="mp-facet" data-facet="color" aria-label="색상 조건 자세히">'
        +   fxIco('filter') + '</button>'
        + '</div></div>'
      : '';
    var html = mpPickChipRow('시리즈', 'series', seriesItems, mpArr(s.series))
      + (subItems.length >= 2 ? mpPickChipRow('종류', 'sub', subItems, mpArr(s.sub)) : '')
      + colorRow;
    return html ? '<div class="mp-frows">' + html + '</div>' : '';
  }
  function mpPickBarHTML(rows, view){
    var s = mpState();
    return '<div class="mp-pbar">'
      + '<span class="mp-pcount">전체 <b>' + rows.length.toLocaleString('ko-KR') + '</b>개</span>'
      + '<div class="mp-view" role="group" aria-label="보기 방식">'
      +   '<button type="button" class="' + (view === 'grid' ? 'on' : '') + '" data-act="mat-view" data-kind="mat" data-view="grid" aria-label="2열로 보기">'
      +     '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><rect x="3.6" y="3.6" width="7.2" height="7.2" rx="1.3"/><rect x="13.2" y="3.6" width="7.2" height="7.2" rx="1.3"/><rect x="3.6" y="13.2" width="7.2" height="7.2" rx="1.3"/><rect x="13.2" y="13.2" width="7.2" height="7.2" rx="1.3"/></svg></button>'
      +   '<button type="button" class="' + (view === 'list' ? 'on' : '') + '" data-act="mat-view" data-kind="mat" data-view="list" aria-label="리스트로 보기">'
      +     '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M4 7h16M4 12h16M4 17h16"/></svg></button>'
      + '</div>'
      + '<button type="button" class="mp-psort" data-act="mp-sort-cycle" data-kind="mat" aria-label="목록 정렬 바꾸기">'
      +   esc(mpSortLabel(s.sort)) + '<i class="car" aria-hidden="true">' + (FX_ICO.caret || '') + '</i></button>'
      + '</div>';
  }
  function mpPickHTML(){
    var rows = mpRows();
    var view = state.matView || 'grid';
    return '<div class="mat4 mp mp-pick" data-kind="mat">'
      + mpTopHTML()
      + '<div class="mp-body mp-body-pick">'
      +   '<section class="mp-main">'
      +     '<div class="mp-scroll">'
      +       (state.mpSearchOpen ? mpSearchBarHTML() : '')
      +       (state.mpEmptyNote ? '<p class="mp-note">' + esc(state.mpEmptyNote) + '</p>' : '')
      +       mpBrandStripHTML()
      +       mpPickFacetHTML()
      +       mpFSumHTML()
      +       mpPickBarHTML(rows, view)
      +       '<div class="mp-cards">' + mpCardsHTML(rows, view) + '</div>'
      +       mpExtraHTML()
      +     '</div>'
      +   '</section>'
      + '</div>'
      + mpSelBarHTML()
      + '</div>';
  }

  function mpHTML(){
    var rows = mpRows();
    var view = (mpLib() ? state.libView : state.matView) || 'grid';
    if (!mpLib()) return mpPickHTML();
    return '<div class="mat4 mp' + (mpLib() ? ' mp-page' : '') + '" data-kind="' + MPK + '">'
      + mpTopHTML()
      + mpSpacesHTML()
      + '<div class="mp-body">'
      +   mpRailHTML()
      +   '<section class="mp-main">'
      +     mpSearchBarHTML()
      +     '<div class="mp-scroll">'
      +       (state.mpEmptyNote && !mpLib() ? '<p class="mp-note">' + esc(state.mpEmptyNote) + '</p>' : '')
      +       mpFdropsHTML()
      +       mpBrandStripHTML()
      +       mpFSumHTML()
      +       mpBarHTML(rows)
      +       '<div class="mp-cards">' + mpCardsHTML(rows, view) + '</div>'
      +       mpExtraHTML()
      +     '</div>'
      +   '</section>'
      + '</div>'
      + mpSelBarHTML()
      + '</div>';
  }
  function mpScrollEl(){
    return mpLib()
      ? document.querySelector('#view .mp-scroll')
      : document.querySelector('#matSheetBody .mp-scroll');
  }
  function mpPaint(opts){
    if (mpLib()){
      var view = document.getElementById('view');
      if (!view || state.tab !== 'materials') return;
      var scl0 = mpScrollEl();
      var top0 = scl0 ? window.scrollY : 0;
      paintView(view, mpHTML());
      if (opts && opts.toTop) window.scrollTo({ top: 0 });
      else if (top0) window.scrollTo({ top: top0 });
      return;
    }
    var body = document.getElementById('matSheetBody');
    if (!body || !state.matPick) return;
    var sc = mpScrollEl();
    var top = sc ? sc.scrollTop : 0;
    body.innerHTML = mpHTML();
    var next = mpScrollEl();
    if (next) next.scrollTop = (opts && opts.toTop) ? 0 : top;
    mpRefreshFacet();
  }
  function mpList(){
    var root = mpLib()
      ? document.querySelector('#view .mat4.mp')
      : document.querySelector('#matSheetBody .mat4.mp');
    if (!root) return;
    var sc = root.querySelector('.mp-scroll');
    var top = sc ? sc.scrollTop : 0;
    var rows = mpRows();
    var view = (mpLib() ? state.libView : state.matView) || 'grid';
    var cards = root.querySelector('.mp-cards');
    if (cards) cards.innerHTML = mpCardsHTML(rows, view);
    var bar = root.querySelector('.mp-bar');
    if (bar) bar.outerHTML = mpBarHTML(rows);
    var sum = root.querySelector('.mp-fsum');
    var sumHtml = mpFSumHTML();
    if (sum && sumHtml) sum.outerHTML = sumHtml;
    else if (sum && !sumHtml && sum.parentNode) sum.parentNode.removeChild(sum);
    else if (!sum && sumHtml){
      var tgt = root.querySelector('.mp-bar');
      if (tgt) tgt.insertAdjacentHTML('beforebegin', sumHtml);
    }
    var rail = root.querySelector('.mp-rail');
    if (rail) rail.outerHTML = mpRailHTML();
    var drops = root.querySelector('.mp-fdrops');
    if (drops) drops.outerHTML = mpFdropsHTML();
    var bds = root.querySelector('.mp-brands');
    var bdHtml = mpBrandStripHTML();
    if (bds && bdHtml) bds.outerHTML = bdHtml;
    else if (bds && !bdHtml && bds.parentNode) bds.parentNode.removeChild(bds);
    else if (!bds && bdHtml){
      var bdTgt = root.querySelector('.mp-fsum') || root.querySelector('.mp-bar');
      if (bdTgt) bdTgt.insertAdjacentHTML('beforebegin', bdHtml);
    }
    var acts = root.querySelector('.mp-acts');
    if (acts) acts.innerHTML = mpActsHTML();
    var ttl = root.querySelector('.mp-ttl span');
    if (ttl) ttl.textContent = mpTopSub();
    var sel = root.querySelector('.mp-selbar');
    var selHtml = mpSelBarHTML();
    if (sel && selHtml) sel.outerHTML = selHtml;
    else if (sel && !selHtml && sel.parentNode) sel.parentNode.removeChild(sel);
    else if (!sel && selHtml){
      var bodyEl = root.querySelector('.mp-body');
      if (bodyEl) bodyEl.insertAdjacentHTML('afterend', selHtml);
    }
    if (sc) sc.scrollTop = top;
  }

  /* ---- 조건 시트(분류 · 세부 · 브랜드 · 시리즈 · 마감 · 색상 · 두께 · 정렬) ---- */
  var MP_FACET_TABS = [
    ['cat', '분류'], ['sub', '세부'], ['brand', '브랜드'], ['series', '시리즈'],
    ['finish', '마감·재질'], ['color', '색상'], ['thick', '두께'], ['sort', '정렬']
  ];
  function mpCountBy(pool, fn){
    var map = {}, order = [];
    for (var i = 0; i < pool.length; i++){
      var v = fn(pool[i]);
      if (!v) continue;
      if (!has(map, v)){ map[v] = 0; order.push(v); }
      map[v]++;
    }
    order.sort(function(a, b){ return map[b] - map[a] || String(a).localeCompare(String(b), 'ko'); });
    return { map: map, order: order };
  }
  function mpVal(label, n, on, f, v){
    return '<button type="button" class="mpf-v' + (on ? ' on' : '') + '" data-act="mp-set" data-f="' + f + '" data-v="' + esc(v) + '">'
      + esc(label) + (n ? '<em>' + n.toLocaleString('ko-KR') + '</em>' : '') + '</button>';
  }
  /* ===== v39.83 — `자재 찾기` 2단 필터 시트 =====
     왼쪽 세로 탭(자재리스트·브랜드·종류·시리즈·마감·재질·색상·사이즈·두께) + 오른쪽 3열 카드.
     시트에서 고른 값은 '초안(draft)'에만 담고, `조건 적용하기`를 눌러야 목록에 반영한다.
     v39.83 — 모든 탭에서 여러 값을 동시에 체크(OR)한다. 값은 `|` 로 잇는다. */
  /* v40.26 — `사이즈` 탭은 없앴다(대표 지시). 규격은 `두께` 탭과 검색어로 찾는다. */
  var MPF2_TABS = [
    ['cat', '자재리스트', 'grout'],
    ['brand', '브랜드', 'layer'],
    ['sub', '종류', 'list'],
    ['series', '시리즈', 'filter'],
    ['finish', '마감·재질', 'panel'],
    ['color', '색상', 'palette'],
    ['thick', '두께', 'plank']
  ];
  var MPF2_PH = {
    cat: '자재 분류 검색', brand: '브랜드 검색 (예: 한솔, LX, 영림)', sub: '종류 검색',
    series: '시리즈 검색', finish: '마감·재질 검색', color: '색상 검색',
    thick: '두께 검색 (예: 9.5)'
  };
  var MPF2_SW = {
    '화이트': '#EBECED', '아이보리': '#DDDEE0', '베이지': '#C4BEB6', '그레이': '#9C9C98',
    '차콜': '#23211F', '블랙': '#23211F', '우드': '#252422', '브라운': '#252422',
    '그린': '#6E7C5B', '블루': '#322F2B', '레드': '#9B4B3E', '핑크': '#D8A7A1', '옐로': '#D7B85F'
  };
  function mpf2TabKo(tab){
    for (var i = 0; i < MPF2_TABS.length; i++) if (MPF2_TABS[i][0] === tab) return MPF2_TABS[i][1];
    return '브랜드';
  }
  /* 색상 카드의 동그라미 — 그 계열 자재들의 실제 색(hex) 가운데값을 쓴다. */
  function mpf2Hex(fam){
    var m = state.mpSwHex || (state.mpSwHex = {});
    if (m[fam]) return m[fam];
    var all = matAll(), rs = [], gs = [], bs = [], n = 0;
    for (var i = 0; i < all.length; i++){
      var c = all[i] && all[i].color;
      if (typeof c === 'string' && /^#[0-9a-fA-F]{6}$/.test(c) && mpColorFamily(all[i]) === fam){
        rs.push(parseInt(c.slice(1, 3), 16)); gs.push(parseInt(c.slice(3, 5), 16)); bs.push(parseInt(c.slice(5, 7), 16));
        if (++n >= 800) break;
      }
    }
    var out = MPF2_SW[fam] || '#D4D0CB';
    if (n){
      var mid = function(a){ a.sort(function(x, y){ return x - y; }); return a[Math.floor(a.length / 2)]; };
      out = '#' + [mid(rs), mid(gs), mid(bs)].map(function(v){ var s = v.toString(16); return s.length < 2 ? '0' + s : s; }).join('');
    }
    m[fam] = out;
    return out;
  }
  function mpf2DraftInit(){
    var s = mpState();
    var tab = state.mpFacet || 'brand';
    if (tab === 'sort' || tab === 'size') tab = 'brand';
    state.mpDraftTab = tab;
    state.mpDraft = {
      cat: mpCats(s.cat).join('|'), split: mpArr(state.matSplit).join('|'), sub: mpArr(s.sub).join('|'),
      brand: mpArr(s.brand).join('|'), series: mpArr(s.series).join('|'),
      finish: mpArr(state.matFinish).join('|'), color: mpArr(state.matColor).join('|'),
      size: mpArr(state.matSize).join('|'), thick: mpArr(state.matThick).join('|')
    };
    state.mpDraftBase = JSON.stringify(state.mpDraft);
    state.mpDraftQ = '';
    if (!state.mpOptSort) state.mpOptSort = 'cnt';
  }
  function mpf2D(){
    if (!state.mpDraft) mpf2DraftInit();
    return state.mpDraft;
  }
  /* 초안 조건으로 목록을 거른 것과 같은 상태 — mpPool 에 넘겨 건수를 미리 센다. */
  function mpf2View(){
    var d = mpf2D(), s = mpState();
    var cats = mpCats(d.cat);
    var subChanged = mpArr(d.sub).join('|') !== mpArr(s.sub).join('|');
    return {
      q: s.q, home: s.home, sort: s.sort, lib: mpLib(), _lib: mpLib(),
      cat: cats.join('|'), sub: d.sub || '', brand: d.brand || '', series: d.series || '',
      _split: (!mpLib() && cats.length) ? (d.split || '') : '',
      _finish: mpLib() ? '' : (d.finish || ''), _color: mpLib() ? '' : (d.color || ''),
      _size: mpLib() ? '' : (d.size || ''), _thick: mpLib() ? '' : (d.thick || ''),
      _subs: (mpLib() || subChanged) ? null : state.matSubs,
      _subExact: mpLib() ? false : (subChanged ? false : !!state.matSubExact),
      _scope: mpLib() ? 'all' : (cats.join('|') !== mpCats(s.cat).join('|') ? (cats.length ? 'cat' : 'all') : state.matScope)
    };
  }
  function mpf2Count(){
    try { return mpPool({ s: mpf2View() }).length; } catch(e){ return 0; }
  }
  /* 이 조건 풀에 사이즈/두께 값이 하나라도 있는지 — 없으면 그 탭·칩을 감춘다. */
  function mpf2FacetExist(tab){
    var v = mpf2View();
    var key = [tab, v.cat, v.sub, v.brand, v.series, v._finish, v._color, v._size, v._thick, state.matSplit || '',
      (state.matSubs || []).join('|'), matAll().length, state.matDataVer || 0].join('~');
    var cache = state.mpf2Ex || (state.mpf2Ex = {});
    if (cache[key] !== undefined) return cache[key];
    var pool = mpPool({ s: v, noFacet: tab === 'thick' ? 'thick' : (tab === 'size' ? 'size' : true) });
    var out = false;
    for (var i = 0; i < pool.length; i++){
      if ((tab === 'thick' ? matThickTag(pool[i]) : matDimTag(pool[i]))){ out = true; break; }
    }
    cache[key] = out;
    return out;
  }
  function mpf2Tabs(){
    var hasSize = mpf2FacetExist('size'), hasThick = mpf2FacetExist('thick'), out = [];
    for (var i = 0; i < MPF2_TABS.length; i++){
      var t = MPF2_TABS[i];
      /* 자재 라이브러리는 마감·색상·두께 조건을 쓰지 않는다(분류·브랜드·종류·시리즈만). */
      if (mpLib() && ['cat', 'brand', 'sub', 'series'].indexOf(t[0]) < 0) continue;
      if (t[0] === 'size' && !hasSize) continue;
      if (t[0] === 'thick' && !hasThick) continue;
      out.push(t);
    }
    return out;
  }
  /* v40.25 — 시트 3열 카드에서만 이름이 길어 줄이 넘치는 분류는 짧게 적는다(카탈로그 이름은 그대로). */
  var MPF2_SHORT = { appliance: '빌트인 가전' };
  function mpf2CatLabel(k){ return MPF2_SHORT[k] || matCatLabel(k); }
  function mpf2RowLabel(tab, v){
    if (tab === 'cat') return v === 'door' ? '가구 도어' : (v === 'film' ? '가구 필름' : mpf2CatLabel(v));
    return String(v || '');
  }
  function mpf2CondList(){
    var d = mpf2D(), out = [];
    mpCats(d.cat).forEach(function(c){
      if (c === 'furniture_film' && mpArr(d.split).length){
        mpArr(d.split).forEach(function(v){ out.push({ f: 'split', v: v, t: v === 'door' ? '가구 도어' : '가구 필름' }); });
      } else {
        out.push({ f: 'cat', v: c, t: matCatLabel(c) });
      }
    });
    mpArr(d.sub).forEach(function(v){ out.push({ f: 'sub', v: v, t: v }); });
    mpArr(d.brand).forEach(function(v){ out.push({ f: 'brand', v: v, t: v }); });
    mpArr(d.series).forEach(function(v){ out.push({ f: 'series', v: v, t: v }); });
    mpArr(d.finish).forEach(function(v){ out.push({ f: 'finish', v: v, t: v }); });
    mpArr(d.color).forEach(function(v){ out.push({ f: 'color', v: v, t: v }); });
    mpArr(d.size).forEach(function(v){ out.push({ f: 'size', v: v, t: v }); });
    mpArr(d.thick).forEach(function(v){ out.push({ f: 'thick', v: v, t: v }); });
    return out;
  }
  function mpf2SortRows(rows){
    var byName = state.mpOptSort === 'name';
    rows.sort(function(a, b){
      if (!byName){
        var dd = (b.n || 0) - (a.n || 0);
        if (dd) return dd;
      }
      return String(a.label).localeCompare(String(b.label), 'ko');
    });
    return rows;
  }
  function mpf2Rows(tab){
    var v = mpf2View(), rows = [];
    if (tab === 'cat'){
      var pool = mpPool({ s: v, noCat: true, noSplit: true, noFacet: true });
      var n = {}, nDoor = 0, nFilm = 0, extra = [];
      for (var i = 0; i < pool.length; i++){
        var m = pool[i];
        if (!has(n, m.category)){ n[m.category] = 0; extra.push(m.category); }
        n[m.category]++;
        if (m.category === 'furniture_film'){ if (matIsDoorSub(m)) nDoor++; else nFilm++; }
      }
      for (var ci = 0; ci < MAT_CATS.length; ci++){
        var k = MAT_CATS[ci][0];
        if (k === 'furniture_film'){
          if (nDoor) rows.push({ v: 'door', label: '가구 도어', n: nDoor, ico: 'door', split: true });
          if (nFilm) rows.push({ v: 'film', label: '가구 필름', n: nFilm, ico: 'panel', split: true });
          continue;
        }
        if (n[k]) rows.push({ v: k, label: mpf2CatLabel(k), n: n[k], ico: k });
      }
      for (var xi = 0; xi < extra.length; xi++){
        var kx = extra[xi], known = false;
        for (var cj = 0; cj < MAT_CATS.length; cj++) if (MAT_CATS[cj][0] === kx) known = true;
        if (!known) rows.push({ v: kx, label: mpf2CatLabel(kx), n: n[kx], ico: kx });
      }
    } else if (tab === 'sub'){
      if (mpCats(v.cat).length){
        var spool = mpPool({ s: v, noSub: true, noFacet: true });
        var sc = mpCountBy(spool, function(m){ return m.subType || ''; });
        for (var si = 0; si < sc.order.length; si++) rows.push({ v: sc.order[si], label: sc.order[si], n: sc.map[sc.order[si]] });
      }
    } else if (tab === 'brand'){
      var bpool = mpPool({ s: v, noBrand: true });
      var bc = mpCountBy(bpool, function(m){ return m.brand || ''; });
      for (var bi = 0; bi < bc.order.length; bi++) rows.push({ v: bc.order[bi], label: bc.order[bi], n: bc.map[bc.order[bi]] });
    } else if (tab === 'series'){
      var rpool = mpPool({ s: v, noSeries: true });
      var rc = mpCountBy(rpool, function(m){ return m.series || ''; });
      for (var ri = 0; ri < rc.order.length; ri++) rows.push({ v: rc.order[ri], label: rc.order[ri], n: rc.map[rc.order[ri]] });
    } else if (tab === 'finish'){
      var fpool = mpPool({ s: v, noFacet: 'finish' });
      var fm = {}, fo = [];
      for (var fi2 = 0; fi2 < fpool.length; fi2++){
        var fts = matFinishTags(fpool[fi2]);
        for (var fj = 0; fj < fts.length; fj++){
          if (!has(fm, fts[fj])){ fm[fts[fj]] = 0; fo.push(fts[fj]); }
          fm[fts[fj]]++;
        }
      }
      for (var fk = 0; fk < fo.length; fk++) rows.push({ v: fo[fk], label: fo[fk], n: fm[fo[fk]] });
    } else {
      var epool = mpPool({ s: v, noFacet: tab });
      var ec = mpCountBy(epool, function(m){
        if (tab === 'color') return mpColorFamily(m);
        if (tab === 'size') return matDimTag(m);
        return matThickTag(m);
      });
      for (var ei = 0; ei < ec.order.length; ei++){
        var er = { v: ec.order[ei], label: ec.order[ei], n: ec.map[ec.order[ei]] };
        if (tab === 'color') er.hex = mpf2Hex(ec.order[ei]);
        rows.push(er);
      }

    }
    rows = mpf2SortRows(rows);
    /* v39.83 — 색상은 건수순이 아니라 눈으로 보기 좋은 순서(화이트 → 아이보리 → 베이지 → 그레이 → 차콜 → 블랙 →
       우드 → 브라운 → 포인트 컬러)로 세운다. `이름순`을 고르면 그때만 가나다순. */
    if (tab === 'color' && state.mpOptSort !== 'name'){
      var ord = {};
      for (var oi = 0; oi < MP_COLORS.length; oi++) ord[MP_COLORS[oi][0]] = oi;
      rows.sort(function(a, b){
        var ia = ord[a.v] === undefined ? 99 : ord[a.v], ib = ord[b.v] === undefined ? 99 : ord[b.v];
        return ia - ib;
      });
    }
    /* 고른 값이 지금 조건 안에 없으면(0종) 맨 위에 그대로 세워 둔다 — 어디서 풀지 보이게. */
    var sel = mpArr(mpf2D()[tab]);
    for (var sv = 0; sv < sel.length; sv++){
      var found = false;
      for (var ri2 = 0; ri2 < rows.length; ri2++) if (String(rows[ri2].v) === String(sel[sv])) found = true;
      if (!found){
        var miss = { v: sel[sv], label: mpf2RowLabel(tab, sel[sv]), n: 0 };
        if (tab === 'cat'){ miss.ico = sel[sv] === 'door' ? 'door' : (sel[sv] === 'film' ? 'panel' : sel[sv]); miss.split = sel[sv] === 'door' || sel[sv] === 'film'; }
        if (tab === 'color') miss.hex = mpf2Hex(sel[sv]);
        rows.unshift(miss);
      }
    }
    return rows;
  }
  function mpf2On(tab, r){
    var d = mpf2D();
    if (tab === 'cat'){
      if (r.split) return mpHas(d.split, r.v) && mpHas(d.cat, 'furniture_film');
      return mpHas(d.cat, r.v);
    }
    return mpHas(d[tab], r.v);
  }
  function mpf2Card(tab, r){
    var on = mpf2On(tab, r);
    var top = '';
    if (tab === 'color') top = '<span class="mpf2-sw" style="background:' + esc(r.hex || '#D4D0CB') + '"></span>';
    else if (tab === 'brand') top = '<span class="mpf2-logo" aria-hidden="true">' + (typeof window.mpBrandLogo === 'function' ? window.mpBrandLogo(r.label) : '') + '</span>';
    else if (tab === 'cat') top = '<i class="fxi" aria-hidden="true">' + (FX_ICO[MP_CAT_ICO[r.ico || r.v] || 'layout'] || '') + '</i>';
    var cls = 'mpf2-card' + (on ? ' on' : '') + (tab === 'brand' ? ' brand' : '') + (tab === 'size' || tab === 'thick' ? ' val' : '');
    var lab = esc(r.label);
    var roll = false;
    if (tab === 'size'){
      /* `1,220×2,440` 을 두 줄(가로 / ×세로)로 나눠 카드 안에서 잘리지 않게. 롤은 아래 줄에 붙인다. */
      roll = /\(롤\)$/.test(String(r.label));
      var parts = String(r.label).replace(/\(롤\)$/, '').split('×');
      if (parts.length === 2) lab = '<b>' + esc(parts[0]) + '</b><b>× ' + esc(parts[1]) + '</b>';
    }
    return '<button type="button" class="' + cls + '" data-act="mp-draft-set" data-tab="' + tab
      + '" data-v="' + esc(r.v) + '"' + (r.split ? ' data-split="1"' : '')
      + ' aria-pressed="' + (on ? 'true' : 'false') + '" data-name="' + esc(String(r.label).toLowerCase()) + '">'
      + top
      + '<span class="mpf2-t">' + lab + '</span>'
      + '<span class="mpf2-n">' + r.n.toLocaleString('ko-KR') + '종' + (roll ? ' · 롤' : '') + '</span>'
      + (on ? '<i class="mpf2-ck" aria-hidden="true">' + (FX_ICO.check || '') + '</i>' : '')
      + '</button>';
  }
  function mpFacetHTML(){
    var d = mpf2D();
    var tabs = mpf2Tabs();
    var tab = state.mpDraftTab || 'brand';
    var tabOk = false;
    for (var ti = 0; ti < tabs.length; ti++) if (tabs[ti][0] === tab) tabOk = true;
    if (!tabOk){
      tab = tabs.length ? tabs[0][0] : 'brand';
      state.mpDraftTab = tab;
    }
    var rows = mpf2Rows(tab);
    var conds = mpf2CondList();
    var cnt = mpf2Count();
    var tabKo = mpf2TabKo(tab);
    var head = '';
    for (var i = 0; i < tabs.length; i++){
      var t = tabs[i];
      head += '<button type="button" class="mpf2-tab' + (t[0] === tab ? ' on' : '') + '" data-act="mp-facet-tab" data-tab="' + t[0] + '">'
        + fxIco(t[2]) + '<span>' + t[1] + '</span></button>';
    }
    var xIco = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/></svg>';
    var chips = '';
    if (conds.length){
      for (var ci = 0; ci < conds.length; ci++){
        chips += '<button type="button" class="mpf2-chip" data-act="mp-draft-unset" data-f="' + conds[ci].f + '" data-v="' + esc(conds[ci].v)
          + '" title="이 조건 빼기"><span>' + esc(conds[ci].t) + '</span>' + xIco + '</button>';
      }
    } else {
      chips = '<span class="mpf2-nochip">조건 없음 · 전체 ' + cnt.toLocaleString('ko-KR') + '종</span>';
    }
    var body = '';
    if (tab === 'sub' && !mpCats(d.cat).length){
      body = '<p class="mpf2-empty">자재리스트에서 분류를 먼저 고르면 종류가 나와요.</p>';
    } else if (!rows.length){
      body = '<p class="mpf2-empty">' + esc(tabKo) + ' 정보가 아직 없어요.</p>';
    } else {
      for (var ri = 0; ri < rows.length; ri++) body += mpf2Card(tab, rows[ri]);
    }
    return '<div class="mpf2">'
      + '<div class="mpf2-head">'
      +   '<h2>자재 찾기</h2>'
      +   '<span class="mpf2-badge" aria-live="polite">선택된 조건 <b>' + conds.length + '</b>개</span>'
      +   '<button type="button" class="mpf2-x" data-act="mat-filter-close" aria-label="닫기">'
      +     '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>'
      +   '</button>'
      + '</div>'
      + '<div class="mpf2-body">'
      +   '<nav class="mpf2-tabs" aria-label="자재 조건">' + head + '</nav>'
      +   '<section class="mpf2-main">'
      +     '<div class="mpf2-search"><i class="fxi" aria-hidden="true">' + (FX_ICO.search || '') + '</i>'
      +       '<input id="mpf2q" type="search" autocomplete="off" enterkeyhint="search" data-act="mpf2-q" placeholder="' + esc(MPF2_PH[tab] || '검색')
      +       '" value="' + esc(state.mpDraftQ || '') + '"></div>'
      +     '<div class="mpf2-cond">' + chips
      +       '<button type="button" class="mpf2-reset" data-act="mp-draft-clear-tab" title="' + esc(tabKo) + ' 조건 되돌리기">' + fxIco('undo') + '<span>초기화</span></button>'
      +     '</div>'
      +     '<div class="mpf2-hdr"><b>' + esc(tabKo) + ' <em>(' + rows.length + '개)</em></b>'
      +       '<button type="button" class="mpf2-sort" data-act="mp-opt-sort">' + (state.mpOptSort === 'name' ? '이름순' : '자재 수 많은 순') + fxIco('caret') + '</button>'
      +     '</div>'
      +     '<div class="mpf2-grid" id="mpf2grid">' + body + '</div>'
      +   '</section>'
      + '</div>'
      + '<div class="mpf2-foot">'
      +   '<button type="button" class="mpf2-all" data-act="mp-draft-all">' + fxIco('undo') + '<span>전체 초기화</span></button>'
      +   '<button type="button" class="mpf2-apply" data-act="mp-draft-apply"' + (cnt ? '' : ' disabled') + '>'
      +     fxIco('check') + '<span>조건 적용하기</span><b>(' + cnt.toLocaleString('ko-KR') + '종)</b></button>'
      + '</div>'
      + '</div>';
  }
  /* 검색어는 카드만 숨긴다 — 입력 커서와 글자를 잃지 않게 다시 그리지 않는다. */
  function mpf2FilterList(){
    var grid = document.getElementById('mpf2grid');
    if (!grid) return;
    var q = String(state.mpDraftQ || '').replace(/\s+/g, '').toLowerCase();
    var cards = grid.querySelectorAll('.mpf2-card');
    var shown = 0;
    for (var i = 0; i < cards.length; i++){
      var nm = String(cards[i].getAttribute('data-name') || '').replace(/\s+/g, '').toLowerCase();
      var hit = !q || nm.indexOf(q) >= 0;
      cards[i].hidden = !hit;
      if (hit) shown++;
    }
    var note = grid.querySelector('.mpf2-empty');
    if (!note){
      note = document.createElement('p');
      note.className = 'mpf2-empty';
      grid.appendChild(note);
    }
    if (q && !shown){ note.textContent = '검색 결과가 없어요.'; note.hidden = false; }
    else note.hidden = true;
  }
  function mpf2Set(tab, v, isSplit){
    var d = mpf2D();
    if (tab === 'cat'){
      if (isSplit){
        var cats = mpCats(d.cat);
        if (cats.indexOf('furniture_film') < 0) cats.push('furniture_film');
        d.cat = mpJoin(cats);
        d.split = mpToggle(d.split, v);
        d.sub = '';
      } else {
        var arr = mpCats(d.cat), at = arr.indexOf(v);
        if (at >= 0){ arr.splice(at, 1); if (v === 'furniture_film') d.split = ''; }
        else arr.push(v);
        d.cat = mpJoin(arr);
        d.sub = '';
      }
    } else if (tab === 'sub'){
      d.sub = mpToggle(d.sub, v);
    } else if (tab === 'brand'){
      d.brand = mpToggle(d.brand, v);
      d.series = '';
    } else if (tab === 'series'){
      d.series = mpToggle(d.series, v);
    } else if (tab === 'color'){
      /* v40.60 — 색상은 단일 선택(#40477) */
      d.color = (mpArr(d.color).indexOf(String(v)) >= 0) ? '' : String(v);
    } else if (d[tab] !== undefined){
      d[tab] = mpToggle(d[tab], v);
    }
    mpRefreshFacet();
  }
  function mpf2Unset(f, v){
    var d = mpf2D();
    if (f === 'cat'){ d.cat = v ? mpDrop(d.cat, v) : ''; if (v === 'furniture_film' || !d.cat) d.split = ''; if (v) d.sub = ''; }
    else if (f === 'split'){
      d.split = mpDrop(d.split, v);
      if (!d.split) d.cat = mpDrop(d.cat, 'furniture_film');
    }
    else if (d[f] !== undefined) d[f] = v ? mpDrop(d[f], v) : '';
    mpRefreshFacet();
  }
  function mpf2ClearTab(){
    var tab = state.mpDraftTab || 'brand', d = mpf2D();
    if (tab === 'cat'){ d.cat = ''; d.split = ''; d.sub = ''; }
    else if (d[tab] !== undefined) d[tab] = '';
    state.mpDraftQ = '';
    mpRefreshFacet();
  }
  function mpf2ClearAll(){
    var d = mpf2D();
    d.cat = ''; d.split = ''; d.sub = ''; d.brand = ''; d.series = '';
    d.finish = ''; d.color = ''; d.size = ''; d.thick = '';
    state.mpDraftQ = '';
    mpRefreshFacet();
  }
  function mpf2Apply(){
    var d = mpf2D();
    var changed = JSON.stringify(d) !== String(state.mpDraftBase || '');
    if (!changed){ closeMatFilter(); return; }
    if (mpLib()){
      var lcats = mpCats(d.cat);
      state.libCat = lcats.length ? lcats.join('|') : 'all';
      state.libSub = d.sub || '';
      state.libBrand = d.brand || '';
      state.libSeries = d.series || '';
      state.libShown = MAT_PAGE;
      state.mpf2Ex = null;
      closeMatFilter();
      mat4Paint('lib', { toTop: true });
      var ln = 0;
      try { ln = matRows('lib').length; } catch(e){}
      mpf2Toast('조건 적용 완료 · ' + ln.toLocaleString('ko-KR') + '종');
      return;
    }
    var prevCat = mpCats(state.matCat).join('|');
    var cats = mpCats(d.cat);
    state.matCat = cats.length ? cats.join('|') : 'all';
    state.matSplit = cats.indexOf('furniture_film') >= 0 ? (d.split || '') : '';
    state.matSub = d.sub || '';
    state.matSubs = null; state.matSubExact = false;
    state.matBrand = d.brand || '';
    state.matSeries = d.series || '';
    state.matFinish = d.finish || '';
    state.matColor = d.color || '';
    state.matSize = d.size || '';
    state.matThick = d.thick || '';
    if (mpCats(state.matCat).join('|') !== prevCat) state.matScope = cats.length ? 'cat' : 'all';
    state.matShown = MAT_PAGE;
    state.mpExist = null;
    state.mpf2Ex = null;
    closeMatFilter();
    mat4Paint('mat', { toTop: true });
    var n = 0;
    try { n = matRows('mat').length; } catch(e){}
    mpf2Toast('조건 적용 완료 · ' + n.toLocaleString('ko-KR') + '종');
  }
  /* 적용을 누른 뒤 목록 위에 잠깐 뜨는 한 줄 — 시트(z 130)보다 위에 둔다. */
  var mpf2Timer = null;
  function mpf2Toast(text){
    var el = document.getElementById('mpf2Toast');
    if (!el){
      el = document.createElement('div');
      el.id = 'mpf2Toast';
      el.setAttribute('role', 'status');
      el.setAttribute('aria-live', 'polite');
      document.body.appendChild(el);
    }
    el.innerHTML = '<i aria-hidden="true">' + (FX_ICO.check || '') + '</i><span>' + esc(text) + '</span>';
    el.hidden = false;
    void el.offsetWidth;
    el.classList.add('show');
    if (mpf2Timer) clearTimeout(mpf2Timer);
    mpf2Timer = setTimeout(function(){
      el.classList.remove('show');
      setTimeout(function(){ if (!el.classList.contains('show')) el.hidden = true; }, 220);
    }, 1600);
  }
  function mpRefreshFacet(){
    if (!state.mpFacet) return;
    var body = document.getElementById('matFilterBody');
    var ov = document.getElementById('matFilterOverlay');
    if (!body || !ov || ov.hidden) return;
    /* 카드를 누를 때마다 다시 그리므로, 보고 있던 스크롤 자리는 그대로 둔다. */
    var g0 = document.getElementById('mpf2grid');
    var top = g0 ? g0.scrollTop : 0;
    body.innerHTML = mpFacetHTML();
    var g1 = document.getElementById('mpf2grid');
    if (g1) g1.scrollTop = top;
    mpf2FilterList();
  }
  function mpOpenFacet(facet){
    state.matFilterFor = MPK;
    state.mpFacet = (facet && facet !== 'sort') ? facet : 'brand';
    state.mpDraft = null;
    state.mpf2Ex = null;
    mpf2DraftInit();
    var t = document.getElementById('matFilterTitle');
    if (t) t.textContent = '자재 찾기';
    renderMatFilter();
    var ov = document.getElementById('matFilterOverlay');
    if (ov){
      ov.hidden = false;
      ov.classList.add('mp-sheet');
      document.body.classList.add('modal-open');
    }
  }
  /* v39.81 — 자재 조건 시트에서 칩을 누를 때마다 "적용 완료 · N개"를 잠깐 띄운다.
     시트(z-index 130)보다 위(420)에서, 화면 위쪽에 뜨기 때문에 시트에 가려지지 않는다. */
  var mpFlashTimer = null;
  function mpFlash(text, tone){
    var el = document.getElementById('mpFlash');
    if (!el){
      el = document.createElement('div');
      el.id = 'mpFlash';
      el.setAttribute('role', 'status');
      el.setAttribute('aria-live', 'polite');
      document.body.appendChild(el);
    }
    var okIco = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.4 4.4L19 7.5"/></svg>';
    var offIco = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4.2 10.4a8 8 0 1 1 2 8.2"/><path d="M3.4 5.4v5h5"/></svg>';
    el.className = 'mp-flash' + (tone === 'off' ? ' off' : '');
    el.innerHTML = '<span class="mp-flash-ic" aria-hidden="true">' + (tone === 'off' ? offIco : okIco) + '</span><span>' + esc(text) + '</span>';
    el.hidden = false;
    /* 시트의 머리글을 가리지 않게 — 시트 위쪽 경계 바로 밖에 띄운다. */
    try {
      var sheet = document.querySelector('#matFilterOverlay .sheet');
      el.style.top = '';
      if (sheet){
        var r = sheet.getBoundingClientRect();
        var top = Math.round(r.top - 52);
        el.style.top = (top >= 10 ? top : Math.round(r.top + 54)) + 'px';
      }
    } catch(e){}
    void el.offsetWidth;
    el.classList.add('show');
    if (mpFlashTimer) clearTimeout(mpFlashTimer);
    mpFlashTimer = setTimeout(function(){
      el.classList.remove('show');
      setTimeout(function(){ if (!el.classList.contains('show')) el.hidden = true; }, 220);
    }, 1350);
  }
  function mpFacetLabel(f, v){
    if (f === 'cat') return (v === 'all' || !v) ? '전체 분류' : matCatLabel(v);
    if (f === 'thick') return v ? ('두께 ' + v) : '전체 두께';
    if (f === 'size') return v ? ('사이즈 ' + v) : '전체 사이즈';
    if (f === 'split') return v === 'door' ? '가구 도어' : '가구 필름';
    if (f === 'sort') return { pop: '추천순', name: '이름순', comp: '완성률순' }[v] || '추천순';
    return String(v || '');
  }
  function mpFlashFacet(f, v){
    var n = 0;
    try { n = matRows('mat').length; } catch(e){}
    var cnt = n.toLocaleString('ko-KR') + '개';
    var cleared = (v === '' || v == null || (f === 'cat' && v === 'all'));
    if (f === 'sort'){ mpFlash(mpFacetLabel(f, v) + ' 정렬 · ' + cnt, 'on'); return; }
    if (cleared){ mpFlash('전체 보기로 변경 · ' + cnt, 'off'); return; }
    mpFlash(mpFacetLabel(f, v) + ' 적용 완료 · ' + cnt, 'on');
  }
  function mpSetFacet(f, v){
    if (f === 'cat'){
      state.matCat = v || 'all';
      if (state.matCat !== 'furniture_film') state.matSplit = '';
      state.matSub = ''; state.matSubs = null; state.matSubExact = false;
      state.matScope = state.matCat === 'all' ? 'all' : 'cat';
    } else if (f === 'split'){
      state.matCat = 'furniture_film';
      state.matSub = ''; state.matSubs = null; state.matSubExact = false;
      state.matSplit = (state.matSplit === v) ? '' : v;
    } else if (f === 'sub'){
      state.matSub = mpToggle(state.matSub, v);
      state.matSubs = null; state.matSubExact = false;
    } else if (f === 'brand'){
      state.matBrand = mpToggle(state.matBrand, v);
      state.matSeries = '';
    } else if (f === 'series'){
      state.matSeries = mpToggle(state.matSeries, v);
    } else if (f === 'finish'){
      state.matFinish = mpToggle(state.matFinish, v);
    } else if (f === 'color'){
      /* v40.60 — 대표 지시(#40477): 색상은 하나만. 다른 색을 누르면 그 색으로 바뀌고,
         이미 고른 색을 다시 누르면 해제한다. */
      state.matColor = (mpArr(state.matColor).indexOf(String(v)) >= 0) ? '' : String(v);
    } else if (f === 'size'){
      state.matSize = mpToggle(state.matSize, v);
    } else if (f === 'thick'){
      state.matThick = mpToggle(state.matThick, v);
    } else if (f === 'sort'){
      state.matSort = (v === 'name' || v === 'comp') ? v : 'pop';
    }
    state.matShown = MAT_PAGE;
    state.mpExist = null;
    mat4Paint('mat', { toTop: true });
    mpFlashFacet(f, v);
  }

  /* ---- 모바일 분류·필터 시트 ---- */
  function renderMatFilter(){
    var body = document.getElementById('matFilterBody');
    if (!body || !state.matPick && !state.tab) return;
    var kind = state.matFilterFor || (state.matPick ? 'mat' : 'lib');
    state.matFilterFor = kind;
    if (state.mpFacet && (kind === 'mat' || kind === 'lib')){ body.innerHTML = mpFacetHTML(); return; }
    var s = matKindState(kind);
    var html = '<div class="m4-filter">'
      + '<h3 class="m4-fh">분류</h3>'
      + matChipsHTML(kind)
      + '<h3 class="m4-fh">정렬 · 보기</h3>'
      + '<div class="m4-frow">'
      +   '<button type="button" class="' + (s.sort === 'pop' ? 'on' : '') + '" data-act="mat-sort" data-kind="' + kind + '" data-sort="pop">인기순</button>'
      +   '<button type="button" class="' + (s.sort === 'name' ? 'on' : '') + '" data-act="mat-sort" data-kind="' + kind + '" data-sort="name">이름순</button>'
      +   '<button type="button" class="' + (s.sort === 'comp' ? 'on' : '') + '" data-act="mat-sort" data-kind="' + kind + '" data-sort="comp">완성률순</button>'
      + '</div>'
      + '<div class="m4-frow">'
      +   '<button type="button" class="' + (((kind === 'lib' ? state.libView : state.matView) || 'grid') === 'grid' ? 'on' : '') + '" data-act="mat-view" data-kind="' + kind + '" data-view="grid">그리드</button>'
      +   '<button type="button" class="' + (((kind === 'lib' ? state.libView : state.matView) || 'grid') === 'list' ? 'on' : '') + '" data-act="mat-view" data-kind="' + kind + '" data-view="list">리스트</button>'
      + '</div>'
      + (kind === 'lib' ? '<h3 class="m4-fh">관리</h3><div class="m4-frow">'
          + '<button type="button" data-act="lib-admin">' + (state.libAdmin ? '품질·검수 닫기' : '품질·검수 열기') + '</button>'
          + '<button type="button" data-act="lib-new">+ 자재 추가</button></div>' : '')
      + '<div class="m4-facts"><button type="button" class="btn primary" data-act="mat-filter-close">보기</button></div>'
      + '</div>';
    body.innerHTML = html;
  }
  function openMatFilter(kind, focus){
    state.matFilterFor = kind;
    state.matFilterOpen = true;
    state.mpFacet = '';
    /* v39.82 — 자재 고르기의 조건 창은 새 `자재 찾기` 시트 하나로 통일한다(넓은 화면 포함).
       라이브러리(lib)는 예전 분류·필터 창 그대로. */
    if (kind === 'mat'){ mpOpenFacet(focus === 'brand' ? 'brand' : 'cat'); return; }
    var ov0 = document.getElementById('matFilterOverlay');
    if (ov0) ov0.classList.remove('mp-sheet');
    renderMatFilter();
    var ov = document.getElementById('matFilterOverlay');
    if (ov){
      ov.hidden = false;
      document.body.classList.add('modal-open');
      if (focus === 'brand'){
        var br = ov.querySelector('.m4-brands');
        if (br && br.scrollIntoView) setTimeout(function(){ br.scrollIntoView({ block: 'start' }); }, 30);
      }
    }
  }
  function closeMatFilter(){
    state.matFilterOpen = false;
    state.mpFacet = '';
    state.mpDraft = null;
    state.mpDraftBase = null;
    state.mpDraftQ = '';
    var ov = document.getElementById('matFilterOverlay');
    if (ov){ ov.hidden = true; ov.classList.remove('mp-sheet'); }
    if (!document.querySelector('.overlay:not([hidden]), .pv-overlay:not([hidden]), .sheetwrap:not([hidden])')) document.body.classList.remove('modal-open');
  }

  /* ---- 화면 안 인라인 입력 (window.prompt 대체) ---- */
  function openAsk(opts){
    opts = opts || {};
    var ov = document.getElementById('askOverlay');
    var input = document.getElementById('askInput');
    var title = document.getElementById('askTitle');
    var note = document.getElementById('askNote');
    var kinds = document.getElementById('askKinds');
    if (!ov || !input) return Promise.resolve(null);
    state.ask = { kinds: !!opts.kinds, type: opts.type || 'palette', resolve: null };
    if (title) title.textContent = opts.title || '이름 바꾸기';
    if (note){ note.textContent = opts.note || ''; note.hidden = !opts.note; }
    input.maxLength = opts.max || 40;
    input.value = opts.value || '';
    if (kinds) kinds.hidden = !opts.kinds;
    var btns = ov.querySelectorAll('#askKinds button');
    for (var i = 0; i < btns.length; i++) btns[i].className = (btns[i].getAttribute('data-kind') === state.ask.type ? 'on' : '');
    ov.hidden = false;
    document.body.classList.add('modal-open');
    setTimeout(function(){
      try { input.focus(); input.select(); } catch(e){}
    }, 60);
    return new Promise(function(res){
      state.ask.resolve = res;
    });
  }
  function closeAsk(ok){
    var a = state.ask;
    var ov = document.getElementById('askOverlay');
    var input = document.getElementById('askInput');
    if (!a){
      if (ov) ov.hidden = true;
      return null;
    }
    var out = null;
    if (ok){
      var v = input ? String(input.value || '').replace(/\s+/g, ' ').trim() : '';
      out = { value: v, type: a.type };
    }
    state.ask = null;
    if (ov) ov.hidden = true;
    if (!document.querySelector('.overlay:not([hidden]), .pv-overlay:not([hidden]), .sheetwrap:not([hidden])')) document.body.classList.remove('modal-open');
    if (a.resolve) a.resolve(out);
    return out;
  }
  /* 바깥을 누르면 닫기 · 입력칸에서 Enter 로 확인 */
  document.addEventListener('click', function(e){
    if (e.target && e.target.id === 'askOverlay'){ closeAsk(false); return; }
    if (e.target && e.target.id === 'matFilterOverlay'){ closeMatFilter(); }
  }, true);
  document.addEventListener('keydown', function(e){
    if (e.key !== 'Enter') return;
    var el = document.activeElement;
    if (el && el.id === 'askInput'){ e.preventDefault(); closeAsk(true); }
  }, true);

  function askKind(kind){
    if (!state.ask) return;
    state.ask.type = kind === 'product' ? 'product' : 'palette';
    var ov = document.getElementById('askOverlay');
    var btns = ov ? ov.querySelectorAll('#askKinds button') : [];
    for (var i = 0; i < btns.length; i++) btns[i].className = (btns[i].getAttribute('data-kind') === state.ask.type ? 'on' : '');
  }

  /* ---- 관리자 오버라이드: 필드 단위 원본 비교·되돌리기 ---- */
  function matRawOf(id){
    var arr = Array.isArray(state.matRawBase) ? state.matRawBase : [];
    for (var i = 0; i < arr.length; i++) if (arr[i].id === id) return arr[i];
    return null;
  }
  function matFieldVal(m, f){
    if (f === 'color_hex') return String((m && m.color) || '');
    if (f === 'image_url') return String((m && m.image) || '');
    if (f === 'source_url') return String((m && m.source) || '');
    if (f === 'sub_type') return String((m && m.subType) || '');
    if (f === 'color_name') return String((m && m.colorName) || '');
    if (f === 'review_note') return String((m && m.reviewNote) || '');
    if (f === 'review_status') return String((m && m.reviewStatus) || '검수대기');
    if (f === 'disabled') return !!(m && m.disabled);
    return String((m && m[f]) || '');
  }
  function matRawVal(raw, f){
    if (!raw) return '';
    if (f === 'review_status') return String(raw.review_status || '검수대기');
    if (f === 'disabled') return !!raw.disabled;
    var v = raw[f];
    return v == null ? '' : String(v);
  }
  function matFieldDiff(m, raw, f){
    if (!raw) return false;
    var a = matFieldVal(m, f), b = matRawVal(raw, f);
    if (f === 'disabled') return a !== b;
    return String(a) !== String(b);
  }
  function matApplyOneOverride(id){
    var arr = Array.isArray(state.matRawBase) ? state.matRawBase : [];
    var base = Array.isArray(state.matBase) ? state.matBase : null;
    if (!base) return;
    var ovr = (state.matOverrides && typeof state.matOverrides === 'object') ? state.matOverrides : {};
    for (var i = 0; i < arr.length; i++){
      if (arr[i].id !== id) continue;
      var o = ovr[id];
      base[i] = normMat(o ? Object.assign({}, arr[i], o, { _override: true }) : arr[i], false);
      break;
    }
    state.matAllCache = null;
    state.matRowsMemo = null;
    state.matDataVer = (state.matDataVer || 0) + 1;
  }
  function closeHomeGroupModal(){
    var ov = document.getElementById('homeGroupOverlay');
    if (ov) ov.hidden = true;
  }

  /* v39.66 — 홈 `공지` 한 줄 → 공지 · 알림 창. 목록은 모두 실제 데이터(AS · 지연 · 입금 · 최근 변경)에서 온다. */
  function closeHomeNotice(){
    var ov = document.getElementById('homeNoticeOverlay');
    if (ov) ov.hidden = true;
  }
  function openHomeNotice(){
    var st = (typeof homeStatusData === 'function') ? homeStatusData() : null;
    var notice = (st && typeof homeNoticeData === 'function') ? homeNoticeData(st) : { rows: [] };
    var ov = document.getElementById('homeNoticeOverlay');
    if (!ov){
      ov = document.createElement('div');
      ov.id = 'homeNoticeOverlay';
      ov.className = 'overlay';
      ov.hidden = true;
      ov.innerHTML = '<div class="sheet hm2-note-sheet" role="dialog" aria-modal="true" aria-labelledby="hm2NoteTitle">'
        + '<div class="grab"></div>'
        + '<div class="hm2-note-h"><h2 id="hm2NoteTitle">공지 · 알림</h2>'
        + '<button type="button" class="addr-close" data-act="home-notice-close" aria-label="닫기">'
        + '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>'
        + '<p class="hm2-note-sub">상단 지표와 같은 항목은 빼고, 새 소식만 모았어요</p>'
        + '<div class="hm2-note-list" id="hm2NoteList"></div>'
        + '</div>';
      ov.addEventListener('click', function(ev){ if (ev.target === ov) closeHomeNotice(); });
      document.body.appendChild(ov);
    }
    var list = document.getElementById('hm2NoteList');
    if (list){
      list.innerHTML = (notice.rows || []).map(function(r){
        var inner = '<span class="hm2-note-k">' + esc(r.k) + '</span>'
          + '<span class="hm2-note-t">' + esc(r.t) + '</span>';
        var cls = 'hm2-note-row' + (r.tone === 'hot' ? ' hot' : '') + (r.act ? ' link' : '');
        /* v39.67 — 미수금 건별 줄은 눌러서 그 현장 입금일정으로 갈 수 있다. */
        if (r.act){
          return '<button type="button" class="' + cls + '" data-act="' + esc(r.act) + '" data-site="' + esc(r.siteId || '') + '"'
            + (r.taskId ? ' data-task="' + esc(r.taskId) + '"' : '') + '>'
            + inner + '<i class="hm2-note-go" aria-hidden="true">›</i></button>';
        }
        return '<div class="' + cls + '">' + inner + '</div>';
      }).join('') || '<p class="hm2-note-empty">새로 알릴 소식이 없어요</p>';
    }
    ov.hidden = false;
  }
  /* ================= v39.84 — 진행 현황 시안 =================
     홈 `오늘의 업무 현황 · 진행 현장` 칸을 누르면 열린다.
     월 선택 · 도넛 요약(진행 현장 / 완료 / 진행 중 / 예정) · 상태 칩 · 현장 카드(대표 사진·기간·진행률) ·
     하단 `이번 달 전체 일정 확인하기`. 모든 숫자는 실제 현장·공정 데이터에서만 센다. */
  function hpCurMonth(){ return todayStr().slice(0, 7); }
  function hpMonth(){
    var v = state.hpMonth;
    return (/^\d{4}-\d{2}$/.test(String(v || ''))) ? String(v) : hpCurMonth();
  }
  function hpFilter(){
    var f = state.hpFilter;
    return ['all', 'doing', 'done', 'plan'].indexOf(f) >= 0 ? f : 'all';
  }
  function hpMonthLabel(ym, cur){
    var m = Number(String(ym).slice(5, 7));
    var y = Number(String(ym).slice(0, 4));
    var curD = toDate(cur + '-01'), d = toDate(ym + '-01');
    var diff = (d.getFullYear() - curD.getFullYear()) * 12 + (d.getMonth() - curD.getMonth());
    if (diff === 0) return '이번 달 (' + m + '월)';
    if (diff === -1) return '지난 달 (' + m + '월)';
    if (diff === 1) return '다음 달 (' + m + '월)';
    return (y !== curD.getFullYear() ? y + '년 ' : '') + m + '월';
  }
  function hpMonthShort(ym, cur){
    return ym === cur ? '이번 달' : (Number(String(ym).slice(5, 7)) + '월');
  }
  /* 월 선택지 — 이번 달 중심 앞뒤 2개월 + 현장·공정이 걸치는 달. */
  function hpMonthList(){
    var cur = hpCurMonth();
    var seen = {}, out = [];
    var add = function(ym){
      if (!/^\d{4}-\d{2}$/.test(String(ym || ''))) return;
      if (seen[ym]) return;
      seen[ym] = 1; out.push(ym);
    };
    var base = toDate(cur + '-01');
    for (var k = -2; k <= 2; k++){
      var d = new Date(base.getFullYear(), base.getMonth() + k, 1);
      add(fmtDate(d).slice(0, 7));
    }
    for (var i = 0; i < (state.sites || []).length; i++){
      var s = state.sites[i] || {};
      var tasks = loadTasks(s.id) || [];
      var stamp = function(v){
        var t = String(v || '').slice(0, 7);
        if (/^\d{4}-\d{2}$/.test(t)) add(t);
      };
      stamp(s.start); stamp(s.end);
      for (var j = 0; j < tasks.length; j++){ stamp(tasks[j] && tasks[j].start); stamp(tasks[j] && tasks[j].end); }
    }
    out.sort();
    return out;
  }

  /* 진행 현황 데이터 — 선택한 달에 걸치는 현장만 세고, 카드의 전체/완료/진행은 그 현장 공정 전체 기준이다.
     도넛·요약은 그 달에 걸치는 공정(task) 기준으로 센다(완료+진행 중+예정 = 전체). */
  function hpData(ym){
    var out = { rows: [], agg: { total: 0, done: 0, doing: 0, plan: 0 }, counts: { all: 0, doing: 0, done: 0, plan: 0 } };
    var today = todayStr();
    var from = ym + '-01';
    var lastD = new Date(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)), 0);
    var to = fmtDate(lastD);
    for (var i = 0; i < (state.sites || []).length; i++){
      var s = state.sites[i] || {};
      var tasks = loadTasks(s.id) || [];
      var inMonth = [];
      for (var j = 0; j < tasks.length; j++){
        var t = tasks[j] || {};
        var ts = String(t.start || '').slice(0, 10) || String(t.end || '').slice(0, 10);
        var te = String(t.end || '').slice(0, 10) || ts;
        if (!ts) continue;
        if (te < from || ts > to) continue;
        inMonth.push(t);
      }
      var siteStart = String(s.start || '').slice(0, 10), siteEnd = String(s.end || '').slice(0, 10);
      var siteInMonth = !!(siteStart && siteEnd) ? !(siteEnd < from || siteStart > to) : inMonth.length > 0;
      if (!inMonth.length && !siteInMonth) continue;
      var g = schedGroups(tasks);
      var gm = schedGroups(inMonth);
      var done = siteIsDone(s);
      var status = done ? 'done' : ((siteStart && siteStart > today) ? 'plan' : 'doing');
      var pct = g.total ? Math.round(g.done / g.total * 100) : 0;
      out.rows.push({ site: s, g: g, gm: gm, pct: pct, status: status });
      out.agg.total += gm.total; out.agg.done += gm.done; out.agg.doing += gm.doing; out.agg.plan += gm.plan;
      out.counts.all++;
      out.counts[status]++;
    }
    /* 진행 중 → 예정 → 완료 순, 같은 무리는 시작일이 이른 현장부터. */
    var rank = { doing: 0, plan: 1, done: 2 };
    out.rows.sort(function(a, b){
      if (rank[a.status] !== rank[b.status]) return rank[a.status] - rank[b.status];
      var sa = String(a.site.start || '9999'), sb = String(b.site.start || '9999');
      return sa < sb ? -1 : (sa > sb ? 1 : 0);
    });
    return out;
  }

  function hpSiteCardHTML(r){
    var s = r.site || {};
    var status = r.status;
    var label = status === 'done' ? '완료' : (status === 'plan' ? '예정' : '진행 중');
    var a = String(s.start || '').slice(0, 10), b = String(s.end || '').slice(0, 10);
    var period = '';
    if (a && b) period = fmtShort(a) + ' ~ ' + fmtShort(b) + ' (' + durDays(a, b) + '일)';
    else if (a || b) period = fmtShort(a || b) + ' (기간 미정)';
    return '<button type="button" class="hp-card" data-act="home-stat-row" data-kind="active" data-site="' + esc(s.id) + '"'
      + ' aria-label="' + esc(s.name || '현장') + ' 공정표 열기">'
      + '<span class="hp-ph"><img src="' + esc(siteCoverSrc(s)) + '" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer"></span>'
      + '<span class="hp-b">'
      +   '<span class="hp-r1"><b>' + esc(s.name || '현장') + '</b>'
      +     '<span class="hp-nbadge ' + status + '">' + label + '</span>'
      +     '<i class="hp-go">' + PT_IC.chev + '</i></span>'
      +   (period ? '<span class="hp-dt">' + PT_IC.cal + period + '</span>' : '')
      +   '<span class="hp-pg"><span class="hp-pb"><i style="width:' + r.pct + '%"></i></span><em>' + r.pct + '%</em></span>'
      +   '<span class="hp-ft">'
      +     '<span>' + PT_IC.layers + '전체 ' + r.g.total + '</span>'
      +     '<span class="d">' + PT_IC.done + '완료 ' + r.g.done + '</span>'
      +     '<span class="n">' + PT_IC.doing + '진행 ' + (r.g.total - r.g.done) + '</span>'
      +   '</span>'
      + '</span>'
      + '</button>';
  }

  function hpBodyHTML(){
    var ym = hpMonth();
    var d = hpData(ym);
    var pct = d.agg.total ? Math.round(d.agg.done / d.agg.total * 100) : 0;
    var C = 2 * Math.PI * 41;
    var off = C * (1 - pct / 100);
    var f = hpFilter();
    var chip = function(key, label, num, icon){
      var on = f === key;
      return '<button type="button" class="hp-chip' + (on ? ' on' : '') + '" data-act="hp-chip" data-f="' + key + '"'
        + ' aria-pressed="' + (on ? 'true' : 'false') + '">' + (icon || '') + label + ' <b>' + num + '</b></button>';
    };
    var list = d.rows.filter(function(r){ return f === 'all' || r.status === f; });
    return '<div class="hp-sum">'
      + '<div class="pt-donut" role="img" aria-label="전체 진행률 ' + pct + '%">'
      +   '<svg viewBox="0 0 100 100" aria-hidden="true">'
      +     '<circle class="bg" cx="50" cy="50" r="41"></circle>'
      +     '<circle class="fg" cx="50" cy="50" r="41" stroke-dasharray="' + C.toFixed(1) + '" stroke-dashoffset="' + off.toFixed(1) + '"></circle>'
      +   '</svg>'
      +   '<span class="pt-dc"><b>' + pct + '<i>%</i></b><em>전체 진행률</em></span>'
      + '</div>'
      + '<div class="hp-facts">'
      +   '<span class="hp-fact lead"><span class="hp-fl">진행 현장</span><b>' + d.counts.all + '<i>건</i></b></span>'
      +   '<span class="hp-fact done"><span class="hp-fl">' + PT_IC.done + '완료</span><b>' + d.counts.done + '<i>건</i></b></span>'
      +   '<span class="hp-fact doing"><span class="hp-fl">' + PT_IC.doing + '진행 중</span><b>' + d.counts.doing + '<i>건</i></b></span>'
      +   '<span class="hp-fact plan"><span class="hp-fl">' + PT_IC.plan + '예정</span><b>' + d.counts.plan + '<i>건</i></b></span>'
      + '</div>'
      + '</div>'
      + '<div class="hp-chips" role="group" aria-label="현장 상태별 보기">'
      +   chip('all', '전체', d.counts.all)
      +   chip('doing', '진행 중', d.counts.doing, PT_IC.doing)
      +   chip('done', '완료', d.counts.done, PT_IC.done)
      +   chip('plan', '예정', d.counts.plan, PT_IC.plan)
      + '</div>'
      + (list.length
          ? '<div class="hp-list">' + list.map(hpSiteCardHTML).join('') + '</div>'
          : '<p class="hp-empty"><b>' + (d.counts.all ? '이 조건의 현장이 없어요' : '이 달에 걸치는 현장이 없어요') + '</b>'
            + (d.counts.all ? '다른 상태를 눌러 보세요.' : '월을 바꿔 보면 그 달 공정이 있는 현장을 볼 수 있어요.') + '</p>');
  }

  function renderHpBody(){
    var body = document.getElementById('hpBody');
    if (body) body.innerHTML = hpBodyHTML();
    var tx = document.getElementById('hpFootTx');
    if (tx) tx.textContent = hpMonthShort(hpMonth(), hpCurMonth()) + ' 전체 일정 확인하기';
  }

  function openHpSheet(){
    var cur = hpCurMonth();
    /* 열 때마다 이번 달 · 전체로 시작 — 지난번에 보던 달·상태가 남아 헷갈리지 않게. */
    state.hpMonth = cur;
    state.hpFilter = 'all';
    var ym = hpMonth();
    if (!/^\d{4}-\d{2}$/.test(ym)) state.hpMonth = cur;
    var ov = document.getElementById('homeStatOverlay');
    if (!ov){
      ov = document.createElement('div');
      ov.id = 'homeStatOverlay';
      ov.className = 'overlay';
      ov.hidden = true;
      ov.addEventListener('click', function(ev){ if (ev.target === ov) closeHomeStat(); });
      document.body.appendChild(ov);
    }
    ov.setAttribute('data-mode', 'hp');
    var opts = hpMonthList().map(function(m){
      return '<option value="' + m + '"' + (m === hpMonth() ? ' selected' : '') + '>' + esc(hpMonthLabel(m, cur)) + '</option>';
    }).join('');
    ov.innerHTML = '<div class="sheet hp-sheet" role="dialog" aria-modal="true" aria-labelledby="hpTitle">'
      + '<div class="grab"></div>'
      + '<div class="hp-head">'
      +   '<div class="hp-ht"><span class="hp-hic" aria-hidden="true">' + PT_IC.layers + '</span><h2 id="hpTitle">진행 현황</h2></div>'
      +   '<button type="button" class="hp-close" data-act="home-stat-close" aria-label="닫기">'
      +     '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg></button>'
      + '</div>'
      + '<p class="hp-sub">진행 중인 현장과 이번 달 공정을 한눈에 확인하세요.</p>'
      + '<label class="hp-mo"><select id="hpMonthSel" aria-label="기준 월 선택">' + opts + '</select>'
      +   '<i class="hp-mc" aria-hidden="true">' + PT_IC.chev + '</i></label>'
      + '<div class="hp-body" id="hpBody"></div>'
      + '<button type="button" class="hp-foot" data-act="home-stat-go" data-kind="active">'
      +   PT_IC.cal + '<span id="hpFootTx"></span><i class="hp-fgo" aria-hidden="true">' + PT_IC.chev + '</i></button>'
      + '</div>';
    var sel = document.getElementById('hpMonthSel');
    if (sel){
      sel.addEventListener('change', function(){
        state.hpMonth = sel.value;
        state.hpFilter = 'all';
        renderHpBody();
      });
    }
    renderHpBody();
    delete ov.__hhauzSoft;
    ov.hidden = false;
  }

  /* ================= v39.67 — 오늘의 업무 현황 4지표 팝업 =================
     지표를 누르면 그 숫자를 만든 목록 그대로 한 창에 보여 준다(건수 100% 일치).
     창은 .overlay 이므로 뒤로가기·바깥 클릭·당겨 닫기·× 가 모두 같은 규칙을 따른다.
     v39.68 — 첫 칸 `오늘 업무` → `확인 필요`(지연·미배정·미수금), `완료(이번달)`은 완공 현장 단위. */
  var HS_META = {
    check: { title: '확인 필요', sub: '지연 · 7일 안 미배정 · 미수금을 한 번에 봐요', foot: '전체일정 열기', footKind: 'agenda',
      empty: '확인할 것이 없어요 — 지연 공정도, 7일 안에 시작하는 미배정 공정도, 지난 미수금도 없습니다' },
    active: { title: '진행 현장', sub: '끝나지 않은 현장과 이번 달 공정이에요', foot: '이번달 전체일정확인 열기', footKind: 'agenda',
      empty: '진행 중인 현장이 없어요' },
    as: { title: 'AS 접수', sub: '아직 처리되지 않은 AS 접수예요', foot: 'AS 접수 관리 열기', footKind: 'as',
      empty: '미처리 AS 접수가 없어요' },
    done: { title: '완료(이번달)', sub: '이번 달에 공사가 통째로 끝난 현장이에요', foot: '전체일정 열기', footKind: 'agenda',
      empty: '이번 달에 완공한 현장이 없어요' }
  };
  function hsRange(a, b){
    if (!a && !b) return '';
    if (!a || !b || a === b) return fmtShort(a || b);
    return fmtShort(a) + ' ~ ' + fmtShort(b);
  }
  function hsRowHTML(kind, name, siteId, extraAttrs, badgeCls, badgeTxt, r2, r3){
    return '<button type="button" class="hs-row" data-act="home-stat-row" data-kind="' + kind + '"'
      + (siteId ? ' data-site="' + esc(siteId) + '"' : '') + (extraAttrs || '') + '>'
      + '<span class="hs-r1"><b>' + esc(name || '') + '</b>'
      +   (badgeTxt ? '<span class="hs-badge ' + badgeCls + '">' + esc(badgeTxt) + '</span>' : '')
      + '</span>'
      + (r2 ? '<span class="hs-r2">' + esc(r2) + '</span>' : '')
      + (r3 ? '<span class="hs-r3">' + esc(r3) + '</span>' : '')
      + '</button>';
  }
  function homeStatRowsHTML(kind, st){
    var today = todayStr();
    var rows = [];
    /* v39.68 — 확인 필요: 지연·미배정 공정 → 미수금 순. 배지로 무엇인지 바로 보이게. */
    if (kind === 'check'){
      for (var i = 0; i < st.checkRows.length; i++){
        var r = st.checkRows[i];
        if (r.kind === 'pay'){
          rows.push(hsRowHTML('check', r.site.name || '현장', r.site.id, ' data-pay="1"',
            r.badgeCls, r.badge,
            (r.label || '입금') + ' · ' + homeMoneyShort(r.amount),
            '예정 ' + fmtShort(r.dueDate) + ' · ' + Math.max(1, daysBetween(toDate(r.dueDate), toDate(today))) + '일 지남'));
        } else {
          var t = r.task || {};
          var who = [String(t.workerName || t.assignee || '').trim(), String(t.workerTitle || '').trim()].filter(Boolean).join(' ');
          var late = r.badgeCls === 'late';
          var r2 = (t.name || '공정') + (who ? ' · ' + who : ' · 담당 미지정');
          var r3 = late
            ? ('예정 ' + fmtShort(r.date) + ' · ' + Math.max(1, daysBetween(toDate(r.date), toDate(today))) + '일 지남')
            : hsRange(t.start, t.end);
          rows.push(hsRowHTML('check', r.site.name || '현장', r.site.id, (t.id ? ' data-task="' + esc(t.id) + '"' : ''), r.badgeCls, r.badge, r2, r3));
        }
      }
      return rows.join('');
    }
    if (kind === 'active'){
      for (var j = 0; j < st.activeRows.length; j++){
        var ar = st.activeRows[j], s = ar.site || {};
        var ms = homeMonthTaskSummary(ar.tasks);
        var badge = { c: 'now', l: '진행 중' };
        if (s.end && s.end < today) badge = { c: 'late', l: '공기 지남' };
        else if (s.end && daysBetween(toDate(today), toDate(s.end)) <= 3) badge = { c: 'late', l: '마감 임박' };
        var r2 = '이번 달 공정 ' + ms.total + '건' + (ms.total ? ' · 완료 ' + ms.done + ' · 진행 ' + ms.open : '');
        var r3 = ms.total ? (hsRange(ms.start, ms.end) + ' · 전체 ' + hsRange(s.start, s.end)) : ('전체 ' + hsRange(s.start, s.end));
        rows.push(hsRowHTML('active', s.name || '현장', s.id, '', badge.c, badge.l, r2, r3));
      }
      return rows.join('');
    }
    if (kind === 'as'){
      for (var k = 0; k < st.asRows.length; k++){
        var row = st.asRows[k], a = row.as || {};
        var stt = a.status === 'assigned' ? { c: 'go', l: '시공자 전달' } : { c: 'now', l: '접수됨' };
        if (a.hold) stt = { c: 'late', l: '보류' };
        var body = [a.process ? normProcName(a.process) : '공종미정', a.symptom || a.location || '내용 없음'].join(' · ');
        rows.push(hsRowHTML('as', row.site.name || '현장', row.site.id, ' data-as="' + esc(a.id) + '"',
          stt.c, stt.l, body, '접수 ' + fmtShort(homeLocalDay(a.createdAt))));
      }
      return rows.join('');
    }
    /* v39.68 — 완료(이번달): 공정 낱개가 아니라 공사가 통째로 끝난 현장. */
    for (var m = 0; m < st.doneSiteRows.length; m++){
      var dr = st.doneSiteRows[m], ds = dr.site || {};
      rows.push(hsRowHTML('done', ds.name || '현장', ds.id, '',
        'done', '완공',
        (ds.pyeong ? ds.pyeong + ' · ' : '') + '공정 ' + dr.total + '건 모두 완료',
        '최종 완료 ' + fmtShort(dr.lastDay)));
    }
    return rows.join('');
  }
  function closeHomeStat(){
    var ov = document.getElementById('homeStatOverlay');
    if (ov) ov.hidden = true;
  }
  function openHomeStat(kind){
    if (!state.canEdit || PARTNER_MODE || CLIENT_MODE) return;
    var meta = HS_META[kind];
    if (!meta) return;
    /* v39.84 — `진행 현장` 칸은 새 `진행 현황` 시트(도넛·월 선택·현장 카드)로 연다. */
    if (kind === 'active'){ openHpSheet(); return; }
    var st = (typeof homeStatusData === 'function') ? homeStatusData() : null;
    if (!st) return;
    var ov = document.getElementById('homeStatOverlay');
    if (!ov){
      ov = document.createElement('div');
      ov.id = 'homeStatOverlay';
      ov.className = 'overlay';
      ov.hidden = true;
      ov.addEventListener('click', function(ev){ if (ev.target === ov) closeHomeStat(); });
      document.body.appendChild(ov);
    }
    /* v39.84 — `진행 현황` 구성이 남아 있으면 기본(지표 목록) 구성으로 되돌린 뒤 채운다. */
    ov.removeAttribute('data-mode');
    ov.innerHTML = '<div class="sheet hs-sheet" role="dialog" aria-modal="true" aria-labelledby="hsTitle">'
      + '<div class="grab"></div>'
      + '<div class="hs-h"><h2 id="hsTitle">확인 필요</h2><span class="hs-cnt" id="hsCnt">0건</span>'
      +   '<button type="button" class="addr-close" data-act="home-stat-close" aria-label="닫기">'
      +     '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>'
      + '<p class="hs-sub" id="hsSub"></p>'
      + '<div class="hs-list" id="hsList"></div>'
      + '<button type="button" class="btn primary hs-foot" data-act="home-stat-go" data-kind="' + esc(kind) + '" id="hsFoot">전체일정 열기</button>'
      + '</div>';
    var n = kind === 'check' ? st.checks : (kind === 'as' ? st.asOpen : st.monthDone);
    var titleEl = document.getElementById('hsTitle');
    if (titleEl) titleEl.textContent = meta.title;
    var cntEl = document.getElementById('hsCnt');
    if (cntEl) cntEl.textContent = n + '건';
    var subEl = document.getElementById('hsSub');
    if (subEl){
      var sub = meta.sub;
      /* v39.68 — 확인 필요는 종류별 건수까지 같이 보여 준다(합계는 지표 숫자와 같다). */
      if (kind === 'check' && n){
        var bits = [];
        if (st.checkLate) bits.push('지연 ' + st.checkLate);
        if (st.checkMiss) bits.push('미배정 ' + st.checkMiss);
        if (st.checkPay) bits.push('미수금 ' + st.checkPay + (st.checkPayAmount ? ' · ' + homeMoneyShort(st.checkPayAmount) : ''));
        sub = bits.join(' · ');
      }
      subEl.textContent = sub;
    }
    var listEl = document.getElementById('hsList');
    if (listEl){
      listEl.innerHTML = n ? homeStatRowsHTML(kind, st) : '<p class="hs-empty">' + esc(meta.empty) + '</p>';
    }
    var footEl = document.getElementById('hsFoot');
    if (footEl){
      footEl.textContent = meta.foot;
      footEl.setAttribute('data-kind', kind);
    }
    delete ov.__hhauzSoft;
    ov.hidden = false;
  }
  function homeStatGo(kind){
    var st = (typeof homeStatusData === 'function') ? homeStatusData() : null;
    if (kind === 'as'){
      var first = st && st.asRows.length ? st.asRows[0].site.id : '';
      if (first) selectSite(first);
      state.tab = 'schedule';
      state.subTab = 'as';
      state.asFilter = 'open';
      state.asForm = false;
      state.asAskPrompt = false;
      render();
      window.scrollTo({ top: 0 });
      return;
    }
    state.tab = 'agenda';
    state.calSite = 'all';
    /* v39.84 — 진행 현황에서 고른 달의 달력을 바로 연다. */
    state.calMonth = (kind === 'active') ? hpMonth() : null;
    render();
    window.scrollTo({ top: 0 });
  }

  function openHomeGroupModal(grpKey){
    var groups = window.__hhauzCompanyGroups || {};
    var grp = groups[grpKey];
    var tileFn = window.__hhauzHomeTileHTML;
    if (!grp || !tileFn) return;
    var hasSite = !!(state.sites && state.sites.length > 0);
    var ov = document.getElementById('homeGroupOverlay');
    if (!ov){
      ov = document.createElement('div');
      ov.id = 'homeGroupOverlay';
      ov.className = 'overlay';
      ov.innerHTML = '<div class="sheet hgp-sheet" role="dialog" aria-modal="true" aria-labelledby="hgpTitle">'
        + '<div class="grab"></div>'
        + '<div class="hsp-head"><h2 id="hgpTitle"></h2>'
        + '<button type="button" class="addr-close" data-act="home-subgrp-close" aria-label="닫기">'
        + '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>'
        + '<div class="hgrid compact hgp-grid" id="hgpGrid"></div>'
        + '</div>';
      ov.addEventListener('click', function(ev){ if (ev.target === ov) closeHomeGroupModal(); });
      document.body.appendChild(ov);
    }
    var titleEl = document.getElementById('hgpTitle');
    if (titleEl) titleEl.textContent = grp.title;
    var grid = document.getElementById('hgpGrid');
    if (grid){
      grid.innerHTML = grp.items.map(function(t){ return tileFn(t, !hasSite && t.site); }).join('');
    }
    ov.hidden = false;
  }

  var pendingHomePickTile = null;
  /* v39.80 — 현장 선택 창을 메뉴 타일 말고 다른 진입점(마감재 헤더·인쇄/PDF)에서도 쓴다.
     { title, sub, onPick(pickedId) } 를 담아 두고, 고르면 그 동작을 실행한다. */
  var pickerCtx = null;
  function openClientInfoModal(site){
    if (!site){ toast('먼저 현장을 선택해 주세요'); return; }
    var p0 = document.getElementById('asNotifyPortal');
    var had = !!(p0 && p0.innerHTML && p0.innerHTML.trim());
    if (!p0){ p0 = document.createElement('div'); p0.id = 'asNotifyPortal'; document.body.appendChild(p0); }
    var cPhone = String(site.clientPhone || '').trim();
    var cDigits = cPhone.replace(/[^0-9]/g, '');
    /* v39.70 — 현장에 저장된 동·호수(= 고객 링크 입장 확인 값)를 그대로 불러와 고친다. */
    var unitNow = String(site.viewPin || site.unit || '').trim();
    p0.innerHTML = '<div class="as-notify-ov" data-act="client-info-close">'
      + '<div class="as-notify-modal as-detail-modal hd-modal" data-act="as-modal-noop" role="dialog" aria-modal="true">'
      +   '<div class="hd-wrap">'
      +     '<div class="hd-head">'
      +       '<h2>고객정보 입력</h2>'
      +       '<button type="button" class="hd-x" data-act="client-info-close" aria-label="닫기">×</button>'
      +     '</div>'
      +     '<div class="hd-sub">'
      +       '<span>현장명 : <b>' + esc(site.name || '') + '</b>' + (site.pyeong ? ' · ' + esc(site.pyeong) : '') + (unitNow ? ' · ' + esc(unitNow) : '') + '</span>'
      +       '<span>자동 연동</span>'
      +     '</div>'
      +     '<div class="as-form" style="margin-top:4px">'
      +       '<label class="field"><span>현장 주소 <em>현장 정보 자동 불러오기</em></span>'
      +         '<input name="address" maxlength="120" value="' + esc(site.address || '') + '" placeholder="예: 하남시 망월동 1234-5 101동 1203호"></label>'
      +       '<label class="field"><span>동·호수 <em>현장 정보와 함께 바뀝니다</em></span>'
      +         '<input name="unit" maxlength="20" autocomplete="off" value="' + esc(unitNow) + '" placeholder="예: 101동 1204호"></label>'
      +       '<div class="two">'
      +         '<label class="field"><span>고객 성함</span>'
      +           '<input name="clientName" maxlength="40" value="' + esc(site.clientName || '') + '" placeholder="예: 홍길동"></label>'
      +         '<label class="field"><span>입주 예정일</span>'
      +           '<input type="date" name="clientMoveIn" value="' + esc(site.clientMoveIn || '') + '"></label>'
      +       '</div>'
      +       '<div class="field"><span>고객 연락처</span>'
      +         '<div style="display:flex;gap:6px;align-items:center">'
      +           '<input type="tel" inputmode="tel" name="clientPhone" maxlength="32" value="' + esc(cPhone) + '" placeholder="010-0000-0000" style="flex:1">'
      +           (cDigits.length >= 9 ? '<a class="hd-btn-call" href="tel:' + esc(cDigits) + '">전화</a><a class="hd-btn-sms" href="sms:' + esc(cDigits) + '">문자</a>' : '')
      +         '</div>'
      +       '</div>'
      +       '<label class="field"><span>가족 · 거주 형태</span>'
      +         '<input name="clientFamily" maxlength="80" value="' + esc(site.clientFamily || '') + '" placeholder="예: 부부 + 초등학생 2명 / 반려견 1마리"></label>'
      +       '<label class="field"><span>상담 · 특이 메모</span>'
      +         '<textarea name="clientMemo" rows="3" maxlength="500" placeholder="예: 주방 대면형 희망, 우드톤 선호, 주말 오후 미팅 가능">' + esc(site.clientMemo || '') + '</textarea></label>'
      +     '</div>'
      +     '<div class="hd-foot" style="margin-top:6px">'
      +       '<button type="button" class="hd-foot-done" data-act="client-info-save" data-id="' + esc(site.id) + '">저장하기</button>'
      +       '<button type="button" class="btn ghost" style="height:42px;border-radius:11px" data-act="client-info-close">닫기</button>'
      +     '</div>'
      +   '</div>'
      + '</div></div>';
    if (!had){
      try {
        var curSt = history.state || {};
        if (!curSt.hhauzPortal) history.pushState(Object.assign({}, curSt, { hhauzPortal: 'client' }), '', location.href);
      } catch(e){}
    }
  }
  function closeHomeSitePicker(){
    pendingHomePickTile = null;
    pickerCtx = null;
    var ov = document.getElementById('homeSitePickOverlay');
    if (ov) ov.hidden = true;
  }

  async function openWorkerContactsPicker(btn, targetKind){
    var form = btn && btn.closest ? btn.closest('form[data-form="task"]') : document.querySelector('form[data-form="task"]');
    if (!form) return;
    window.__hhauzWorkerTargetForm = form;
    var isMat = targetKind === 'material';
    var taskName = String((form.elements.name && form.elements.name.value) || '').trim();
    if (!Array.isArray(state.contacts) || !state.contacts.length){
      try { await loadContacts(); } catch(e){}
    }
    var all = (typeof contactsList === 'function' ? contactsList() : (state.contacts || []))
      .filter(function(c){ return c && (isMat ? c.kind === 'material' : c.kind !== 'material'); });
    var tradeMatch = function(trade, tName){
      var a = String(trade || '').replace(/\s+/g, '').toLowerCase();
      var b = String(tName || '').replace(/\s+/g, '').toLowerCase();
      if (!a || !b) return false;
      if (b.indexOf(a) >= 0 || a.indexOf(b) >= 0) return true;
      var keys = ['철거','설비','창호','샷시','목공','전기','조명','방수','타일','도장','탄성','필름','도배','마루','장판','가구','싱크','중문','청소','에어컨'];
      for (var i = 0; i < keys.length; i++){
        if (a.indexOf(keys[i]) >= 0 && b.indexOf(keys[i]) >= 0) return true;
      }
      return false;
    };
    var matched = [], others = [];
    for (var i = 0; i < all.length; i++){
      if (tradeMatch(all[i].trade, taskName)) matched.push(all[i]);
      else others.push(all[i]);
    }
    var ov = document.getElementById('workerContactsOverlay');
    if (!ov){
      ov = document.createElement('div');
      ov.id = 'workerContactsOverlay';
      ov.className = 'overlay';
      ov.hidden = true;
      document.body.appendChild(ov);
    }
    var pickAct = isMat ? 'pick-contact-supplier' : 'pick-contact-worker';
    var kindLabel = isMat ? '자재납품업체' : '시공협력업체';
    var rowHTML = function(c, isMatch){
      var co = String(c.company || '').trim();
      var nm = String(c.name || '').trim();
      var ph = String(c.phone || '').trim();
      var tr = String(c.trade || '').trim();
      var mainName = co || nm || '거래처';
      return '<button type="button" class="wc-row' + (isMatch ? ' match' : '') + '" data-act="' + pickAct + '"'
        + ' data-wname="' + esc(co || nm) + '" data-wtitle="' + esc(co ? nm : '') + '" data-wphone="' + esc(ph) + '">'
        + '<div class="wc-top"><b>' + esc(mainName) + '</b>'
        + (tr ? '<span class="wc-tr">' + esc(tr) + '</span>' : '') + '</div>'
        + '<div class="wc-sub">' + esc([co ? nm : '', ph].filter(Boolean).join(' · ') || '연락처 미등록') + '</div>'
        + '</button>';
    };
    var bodyHTML = '';
    if (!all.length){
      bodyHTML = '<p style="margin:8px 0;font-size:13px;color:var(--ink-3);text-align:center">등록된 ' + kindLabel + '가 없어요.<br>회사 관리 → 거래처 관리에서 먼저 등록하거나 직접 입력해 주세요.</p>';
    } else if (taskName){
      if (matched.length){
        bodyHTML = '<div class="wc-grp">' + esc(taskName) + ' · ' + kindLabel + ' (' + matched.length + ')</div>'
          + matched.map(function(c){ return rowHTML(c, true); }).join('');
      } else {
        bodyHTML = '<p style="margin:12px 0;font-size:13px;color:var(--ink-3);text-align:center">‘<b>' + esc(taskName) + '</b>’ 공종에 등록된 ' + kindLabel + '가 없어요.<br>거래처 관리에서 공종을 맞추거나 직접 입력해 주세요.</p>';
      }
    } else {
      bodyHTML = all.map(function(c){ return rowHTML(c, false); }).join('');
    }
    ov.innerHTML = '<div class="sheet hsp-sheet" style="max-width:400px">'
      + '<div class="sh-head"><h3>' + (isMat ? '자재 납품업체 불러오기' : '시공 담당 불러오기') + (taskName ? ' · ' + esc(taskName) : '') + '</h3>'
      + '<button type="button" class="x" data-act="worker-contacts-close" aria-label="닫기">×</button></div>'
      + '<div class="sh-body" style="padding:10px 16px 18px;max-height:70vh;overflow-y:auto">' + bodyHTML + '</div>'
      + '</div>';
    ov.hidden = false;
  }

  function applySupplierContact(el){
    var form = window.__hhauzWorkerTargetForm || document.querySelector('form[data-form="task"]');
    if (form && form.elements){
      var wname = el.getAttribute('data-wname') || '';
      var wtitle = el.getAttribute('data-wtitle') || '';
      var wphone = el.getAttribute('data-wphone') || '';
      if (form.elements.supplierName) form.elements.supplierName.value = wname;
      if (form.elements.supplierTitle) form.elements.supplierTitle.value = wtitle;
      if (form.elements.supplierPhone) form.elements.supplierPhone.value = wphone;
      var fold = form.querySelector('.ed-fold-supplier summary em');
      if (fold) fold.textContent = [wname, wtitle].filter(Boolean).join(' ') || '선택';
    }
    var wcv = document.getElementById('workerContactsOverlay');
    if (wcv) wcv.hidden = true;
  }

  function applyContactWorker(el){
    var form = window.__hhauzWorkerTargetForm || document.querySelector('form[data-form="task"]');
    if (form && form.elements){
      var wname = el.getAttribute('data-wname') || '';
      var wtitle = el.getAttribute('data-wtitle') || '';
      var wphone = el.getAttribute('data-wphone') || '';
      if (form.elements.workerName) form.elements.workerName.value = wname;
      if (form.elements.workerTitle) form.elements.workerTitle.value = wtitle;
      if (form.elements.workerPhone) form.elements.workerPhone.value = wphone;
      var fold = form.querySelector('.ed-fold summary em');
      if (fold) fold.textContent = [wname, wtitle].filter(Boolean).join(' ') || '선택';
    }
    var wcv = document.getElementById('workerContactsOverlay');
    if (wcv) wcv.hidden = true;
  }
  /* v39.80 — 고른 현장으로 메뉴 동작을 실행한다. `내용을 확인하시겠습니까?` 같은 중간 확인 창은 없다. */
  function applyHomePick(pickedId){
    if (!pickedId) return;
    var pending = pendingHomePickTile;
    var pAct = pending ? pending.getAttribute('data-act') : '';
    var pSub = pending ? pending.getAttribute('data-sub') : '';
    var pTab = pending ? pending.getAttribute('data-tab') : '';
    var pScope = pending ? pending.getAttribute('data-scope') : '';
    var pAsForm = pending ? pending.getAttribute('data-as-form') === '1' : false;
    var ctx = pickerCtx;
    pendingHomePickTile = null;
    pickerCtx = null;
    spkSetSel('home', '');
    if (typeof closeModalForNav === 'function') closeModalForNav('homeSitePickOverlay');
    else closeHomeSitePicker();
    selectSite(pickedId);
    /* 마감재 헤더·인쇄/PDF 처럼 그 자리에서 할 일이 따로 있으면 그것만 한다. */
    if (ctx && ctx.onPick){ ctx.onPick(pickedId); return; }
    if (pAct === 'subtab' && pSub){
      if (state.tab !== 'schedule') state.tab = 'schedule';
      state.subTab = pSub;
      if (pSub === 'as' && pAsForm && state.canEdit && !CLIENT_MODE && !PARTNER_MODE){
        /* A/S 접수는 `A/S 접수하시겠습니까?` 없이 접수 작성창을 바로 연다. */
        state.asForm = true;
        state.asAskPrompt = false;
        state.asEdit = null;
        state.asMore = null;
      } else if (pSub !== 'as'){
        state.asForm = false;
        state.asAskPrompt = false;
      }
      render();
      window.scrollTo({ top: 0 });
    } else if (pAct === 'home-agenda'){
      state.tab = 'agenda';
      state.calSite = pScope === 'all' ? 'all' : (state.currentId || 'all');
      state.calMonth = null;
      render();
      window.scrollTo({ top: 0 });
    } else if (pAct === 'edit-site'){
      openSiteModal(currentSite() || state.sites[0] || null);
    } else if (pAct === 'share-site'){
      shareSite();
    } else if (pAct === 'copy-partner-link'){
      openPartnerShare();
    } else if (pAct === 'mail-open'){
      if (typeof openMailSheet === 'function') openMailSheet();
    } else if (pAct === 'tab' && pTab){
      state.tab = pTab;
      render();
      window.scrollTo({ top: 0 });
    } else if (pAct === 'client-info'){
      if (typeof openClientInfoModal === 'function') openClientInfoModal(currentSite() || state.sites[0] || null);
    } else {
      render();
      window.scrollTo({ top: 0 });
    }
  }

  /* v38.62 — 메뉴 타일을 누르면 먼저 현장을 고른다.
     v39.80 — 화면 가운데 3열 카드 창. 카드를 누르면 체크, `선택 완료`(또는 체크된 카드를 한 번 더)로
     확인 창 없이 그 화면이 바로 열린다. 카드 왼쪽 위 카메라 버튼은 대표 이미지 변경. */
  /* v39.95 — 하단 메뉴에서 현장이 필요한 일을 고르면, 홈 메뉴 타일과 같은 길(현장 고르기 → 그 화면)로 보낸다.
     현장이 1곳이면 고르는 창 없이 바로 간다. */
  function quickPick(attrs, label){
    var t = document.createElement('button');
    for (var k in attrs) if (Object.prototype.hasOwnProperty.call(attrs, k)) t.setAttribute(k, attrs[k]);
    var hl = document.createElement('b');
    hl.className = 'hl';
    hl.textContent = label || '';
    t.appendChild(hl);
    if (!state.sites || !state.sites.length){ openSiteModal(null); return; }
    if (state.sites.length === 1){
      pendingHomePickTile = t;
      pickerCtx = null;
      applyHomePick(state.sites[0].id);
      return;
    }
    openHomeSitePicker(t);
  }
  function openHomeSitePicker(tileEl, opts){
    opts = opts || {};
    pendingHomePickTile = tileEl || null;
    pickerCtx = { onPick: opts.onPick || null };
    var label = (tileEl && tileEl.querySelector && tileEl.querySelector('.hl') ? tileEl.querySelector('.hl').textContent : '') || '메뉴';
    var ov = document.getElementById('homeSitePickOverlay');
    if (!ov){
      ov = document.createElement('div');
      ov.id = 'homeSitePickOverlay';
      ov.className = 'overlay spk-ov';
      ov.innerHTML = '<div class="spk-modal" role="dialog" aria-modal="true" aria-labelledby="hspTitle">'
        + '<div class="spk-head"><span class="spk-ic" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21.2s7.2-6.3 7.2-11.6a7.2 7.2 0 1 0-14.4 0C4.8 14.9 12 21.2 12 21.2z"/><circle cx="12" cy="9.4" r="2.6"/></svg></span>'
        +   '<h2 id="hspTitle"></h2>'
        + '<button type="button" class="spk-x" data-act="home-site-pick-close" aria-label="닫기">'
        + '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>'
        + '<p class="spk-sub2"></p>'
        + '<div class="spk-grid" id="hspGrid"></div>'
        + '<div class="spk-foot"><button type="button" class="spk-new" data-act="home-site-pick-new">+ 새 현장 추가</button>'
        + '<button type="button" class="spk-go" data-act="home-site-pick-go">' + SPK_CHK_ICON + ' 선택 완료</button></div>'
        + '</div>';
      ov.addEventListener('click', function(ev){ if (ev.target === ov) closeHomeSitePicker(); });
      document.body.appendChild(ov);
    }
    var titleEl = document.getElementById('hspTitle');
    if (titleEl) titleEl.textContent = opts.title || '현장 선택';
    var subEl = ov.querySelector('.spk-sub2');
    if (subEl) subEl.textContent = opts.sub || (label + ' · 작업할 현장을 선택해 주세요.');
    var sel = spkSel('home');
    if (!sel && state.currentId) sel = state.currentId;
    if (sel && !spkSel('home')) spkSetSel('home', sel);
    var grid = document.getElementById('hspGrid');
    if (grid){
      var html = '';
      for (var i = 0; i < state.sites.length; i++){
        var s = state.sites[i];
        /* v40.18 — 한 줄 목록: 이름 아래에는 현장을 가르는 한 가지(동·호수 → 평형)만 짧게. */
        var sub = String(s.unit || s.viewPin || s.pyeong || '').trim();
        html += spkCardHTML({
          act: 'home-site-pick-sel', id: s.id, name: s.name, sub: sub || '주소 미등록',
          period: spkPeriodText(s), on: s.id === sel
        });
      }
      if (!html) html = '<p class="spk-empty">등록된 현장이 없어요.<br>아래 <b>새 현장 추가</b>로 먼저 만들어 주세요.</p>';
      grid.innerHTML = html;
    }
    var goBtn = ov.querySelector('.spk-go');
    if (goBtn) goBtn.disabled = !sel;
    ov.hidden = false;
  }

  function refreshHomeSitePickerThumbs(){
    var grid = document.getElementById('hspGrid');
    if (!grid) return;
    var imgs = grid.querySelectorAll('img[data-site-cover]');
    for (var i = 0; i < imgs.length; i++){
      var sid = imgs[i].getAttribute('data-site-cover');
      var s = siteById(sid);
      if (s) imgs[i].src = siteCoverSrc(s);
    }
  }

  async function openContractDocById(doc){
    if (!doc || !doc.id) return;
    var headers = state.token ? { 'Authorization': 'Bearer ' + state.token } : {};
    try {
      toast('사업자등록증 불러오는 중…', null, 8000);
      var res = await fetch('/api/photo?kind=contract&id=' + encodeURIComponent(doc.id), { headers: headers, cache: 'no-store' });
      if (!res.ok) throw apiError('파일을 열지 못했어요');
      if (typeof showDocModal === 'function') showDocModal(doc, await res.blob());
    } catch(err){
      toast(err.message || '파일을 열지 못했어요');
    }
  }

  (function initV3911Bindings(){
    var sf = document.getElementById('siteForm');
    if (sf){
      sf.addEventListener('keydown', function(e){
        if (e.key !== 'Enter') return;
        var tgt = e.target;
        if (!tgt || tgt.tagName !== 'INPUT') return;
        e.preventDefault();
        var wiz = sf.classList.contains('wiz-mode');
        var scope = wiz ? (sf.querySelector('.sg-sec:not([hidden])') || sf) : sf;
        var inputs = [];
        var allIn = scope.querySelectorAll('input:not([type="hidden"]):not([type="checkbox"]):not([disabled])');
        for (var i = 0; i < allIn.length; i++) inputs.push(allIn[i]);
        var idx = inputs.indexOf(tgt);
        if (idx >= 0 && idx + 1 < inputs.length){
          inputs[idx + 1].focus();
          return;
        }
        if (wiz){
          var curStep = Number(sf.getAttribute('data-wiz-step') || 1);
          if (curStep < 4){
            var nBtn = document.getElementById('siteNextBtn');
            if (nBtn) nBtn.click();
          } else {
            var sBtn = document.getElementById('siteSubmit');
            if (sBtn) sBtn.click();
          }
        }
      });
    }
    var cinp = document.getElementById('contactCertInput');
    if (cinp){
      cinp.addEventListener('change', async function(){
        var file = cinp.files && cinp.files[0];
        cinp.value = '';
        if (!file) return;
        if (file.size > 4 * 1024 * 1024){
          toast('4MB 이하 파일만 올릴 수 있어요', 'err');
          return;
        }
        try {
          toast('사업자등록증 올리는 중…', null, 8000);
          var dataUrl = await new Promise(function(resolve, reject){
            var r = new FileReader();
            r.onload = function(){ resolve(String(r.result || '')); };
            r.onerror = function(){ reject(new Error('파일을 읽지 못했어요')); };
            r.readAsDataURL(file);
          });
          var body = await apiPost({ kind: 'contract', name: file.name || '사업자등록증', data: dataUrl }, '/api/photo');
          if (!body || !body.id) throw new Error('업로드 실패');
          state.contactDraftCert = { id: body.id, name: file.name || '사업자등록증', type: file.type || 'image/jpeg', size: file.size || 0 };
          render();
          toast('사업자등록증을 첨부했어요');
        } catch(err){
          toast((err && err.message) || '업로드하지 못했어요', 'err');
        }
      });
    }
  })();

  if ('serviceWorker' in navigator){
    window.addEventListener('load', function(){
      /* 화면을 자동으로 새로고침하지 않는다 — 새 워커는 다음에 열 때 적용된다.
         (작성 중인 글이 업데이트 때문에 날아가지 않게 하는 규칙) */
      navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).catch(function(){});
    });
  }
