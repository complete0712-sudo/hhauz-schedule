/* SAMDO BOOTING ENGINE v1.1.0 — AI 렌더링 화면 (독립 모듈)
 *
 * 이 파일 하나가 SAMDO 의 화면 전부를 맡는다. 기존 앱(공정표·마감재·정산·계약)은 건드리지 않고,
 * app-render/app-photos 의 화면 고르는 곳에서 state.tab === 'samdo' 일 때 renderSamdoView 만 부른다.
 *
 * 하위 화면 5개: 렌더링 시작 · 작업 진행 현황 · 생성 이미지 보관함 · 현장별 렌더링 이력 · 엔진 설정
 * 서버: /api/samdo (api/samdo.js). 이미지 생성 키는 서버에만 있고 여기로 오지 않는다.
 *
 * 화면 규칙 — 기존 앱의 웜 아이보리·브라운 카드형 콤팩트 UI 를 따른다. AI 일러스트·원색·이모지는 쓰지 않는다.
 */
'use strict';

var SAMDO_SUBS = [
  { key: 'start', label: '렌더링 시작' },
  { key: 'progress', label: '작업 진행 현황' },
  { key: 'gallery', label: '생성 이미지 보관함' },
  { key: 'history', label: '현장별 이력' },
  { key: 'settings', label: '엔진 설정' }
];

var SAMDO_STAGES = [
  { key: 'queued', label: '대기' },
  { key: 'analyzing', label: '이미지 분석' },
  { key: 'preparing', label: '프롬프트 구성' },
  { key: 'generating', label: '렌더링 진행' },
  { key: 'saving', label: '결과 저장' },
  { key: 'reviewing', label: '결과 검수' },
  { key: 'completed', label: '완료' }
];

var SAMDO_TASK_HINT = {
  space: { label: '공간 종류', ph: '예: 주방, 거실, 안방, 욕실' },
  materials: { label: '적용할 자재', ph: '예: 상부장 무광 화이트 필름, 하부장 오크 원목' },
  brand: { label: '적용 브랜드', ph: '예: 한솔, LX하우시스, 예림' },
  color: { label: '색상 · 마감', ph: '예: 크림 화이트 무광, 월넛 우드' },
  targets: { label: '수정 대상', ph: '예: 주방 상부장 전체, 거실 좌측 벽' },
  keepOut: { label: '변경 금지 대상', ph: '예: 상판, 후드 위치, 창호' },
  lighting: { label: '조명 · 분위기', ph: '예: 오후 자연광, 은은한 간접조명' },
  extra: { label: '추가 요청', ph: '예: 바닥은 그대로 두고 벽지만 바꿔 주세요' }
};

var SAMDO = {
  sub: 'start',
  loaded: false,
  loading: false,
  error: '',
  status: null,
  config: null,
  stats: null,
  siteId: '',
  taskType: 'full',
  fields: {},
  engineVersion: '',
  source: null,
  uploading: false,
  starting: false,
  jobId: '',
  job: null,
  jobs: [],
  filters: { siteId: '', from: '', to: '', status: '' },
  poll: null,
  chain: 0,
  blobs: {},
  configLoaded: false,
  configLoading: false
};

/* ============================================================ 공통 */

function sdOn() { return state.tab === 'samdo' && !!state.canEdit && !PARTNER_MODE && !CLIENT_MODE; }

/* 메뉴에 SAMDO 를 보일지 — 관리자에게만 보인다(고객·시공자 링크에는 없음).
   모듈을 꺼도 메뉴는 남긴다. 다시 켜는 곳(엔진 설정)이 이 안에 있어야 복구가 된다. */
function samdoMenuOn() {
  try { return !!state.canEdit && !PARTNER_MODE && !CLIENT_MODE; } catch (e) { return false; }
}

function sdMoney(n) {
  var v = Number(n) || 0;
  return '$' + (v >= 0.01 ? v.toFixed(3) : v.toFixed(4));
}

function sdBytes(n) {
  var v = Number(n) || 0;
  if (v >= 1024 * 1024) return (v / 1024 / 1024).toFixed(1) + 'MB';
  if (v >= 1024) return Math.round(v / 1024) + 'KB';
  return v + 'B';
}

function sdWhen(iso) {
  var s = String(iso || '');
  if (!s) return '';
  var d = new Date(s);
  if (isNaN(d.getTime())) return s.slice(0, 16).replace('T', ' ');
  return (d.getMonth() + 1) + '월 ' + d.getDate() + '일 ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
}

function sdStatusLabel(status) {
  var map = {
    queued: '대기', uploading: '원본 업로드', analyzing: '이미지 분석', preparing: '프롬프트 구성',
    generating: '렌더링 진행', reviewing: '결과 검수', saving: '결과 저장',
    completed: '완료', failed: '실패', cancelled: '취소'
  };
  return map[status] || status || '대기';
}

function sdStatusTone(status) {
  if (status === 'completed') return 'ok';
  if (status === 'failed') return 'bad';
  if (status === 'cancelled') return 'mute';
  return 'run';
}

function sdSiteName(id) {
  var s = (state.sites || []).filter(function (x) { return x.id === id; })[0];
  return s ? String(s.name || '') : '';
}

/* 서버 호출 — 관리자 토큰은 헤더로. 이미지 생성·검수는 오래 걸리므로 따로 시간을 준다. */
async function sdApi(method, path, body, timeoutMs) {
  var headers = {};
  if (state.token) headers.Authorization = 'Bearer ' + state.token;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  var ctl = null, timer = null;
  var opts = { method: method, headers: headers, cache: 'no-store' };
  if (body !== undefined) opts.body = JSON.stringify(body);
  if (typeof AbortController === 'function') {
    ctl = new AbortController();
    opts.signal = ctl.signal;
    timer = setTimeout(function () { try { ctl.abort(); } catch (e) {} }, timeoutMs || 25000);
  }
  try {
    var res = await fetch('/api/samdo' + path, opts);
    var json = null;
    try { json = await res.json(); } catch (e) { json = null; }
    if (!json) throw new Error('서버 응답을 읽지 못했습니다.');
    json._status = res.status;
    return json;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function sdErrText(r) {
  if (!r) return '알 수 없는 오류';
  return String(r.error || r.message || r.code || '요청을 처리하지 못했습니다.');
}

/* 파일은 <img> 로 바로 부를 수 없다(토큰 헤더 필요) — 한 번 받아 objectURL 로 보여 준다. */
async function sdBlobUrl(jobId, fileId) {
  var key = jobId + ':' + fileId;
  if (SAMDO.blobs[key]) return SAMDO.blobs[key];
  try {
    var res = await fetch('/api/samdo/files?id=' + encodeURIComponent(fileId) + '&job=' + encodeURIComponent(jobId), {
      headers: state.token ? { Authorization: 'Bearer ' + state.token } : {},
      cache: 'no-store'
    });
    if (!res.ok) return '';
    var blob = await res.blob();
    var url = URL.createObjectURL(blob);
    SAMDO.blobs[key] = url;
    return url;
  } catch (e) {
    return '';
  }
}

async function sdFillImages(root) {
  var nodes = (root || document).querySelectorAll('[data-sdimg]');
  for (var i = 0; i < nodes.length; i++) {
    var el = nodes[i];
    if (el.getAttribute('data-loaded') === '1') continue;
    var jobId = el.getAttribute('data-job') || '';
    var fileId = el.getAttribute('data-file') || '';
    if (!jobId || !fileId) continue;
    var url = await sdBlobUrl(jobId, fileId);
    if (!url) continue;
    var img = document.createElement('img');
    img.src = url;
    img.alt = el.getAttribute('data-alt') || 'SAMDO 이미지';
    el.innerHTML = '';
    el.appendChild(img);
    el.setAttribute('data-loaded', '1');
  }
}

async function sdDownload(jobId, fileId, name) {
  var url = await sdBlobUrl(jobId, fileId);
  if (!url) { toast('파일을 불러오지 못했어요'); return; }
  var a = document.createElement('a');
  a.href = url;
  a.download = name || ('samdo-' + jobId + '.png');
  document.body.appendChild(a);
  a.click();
  a.remove();
}

/* ============================================================ 상태 불러오기 */

async function sdLoadStatus(force) {
  if (SAMDO.loaded && !force) return;
  try {
    var r = await sdApi('GET', '/status');
    if (r && r.ok) {
      SAMDO.status = r;
      SAMDO.loaded = true;
      SAMDO.error = '';
      if (!SAMDO.engineVersion) SAMDO.engineVersion = r.engineVersion || '';
      if (!SAMDO.siteId) {
        var cs = currentSite();
        if (cs) SAMDO.siteId = cs.id;
        else if ((state.sites || []).length) SAMDO.siteId = state.sites[0].id;
      }
    } else {
      SAMDO.error = sdErrText(r);
    }
  } catch (e) {
    SAMDO.error = 'SAMDO 서버에 연결하지 못했습니다.';
  }
}

async function sdLoadJobs() {
  try {
    var qs = [];
    if (SAMDO.filters.siteId) qs.push('siteId=' + encodeURIComponent(SAMDO.filters.siteId));
    if (SAMDO.filters.status) qs.push('status=' + encodeURIComponent(SAMDO.filters.status));
    if (SAMDO.filters.from) qs.push('from=' + encodeURIComponent(SAMDO.filters.from));
    if (SAMDO.filters.to) qs.push('to=' + encodeURIComponent(SAMDO.filters.to));
    qs.push('limit=80');
    var r = await sdApi('GET', '/jobs?' + qs.join('&'));
    if (r && r.ok) SAMDO.jobs = r.items || [];
  } catch (e) {}
}

async function sdLoadStats() {
  try {
    var r = await sdApi('GET', '/stats');
    if (r && r.ok) SAMDO.stats = r;
  } catch (e) {}
}

/* ============================================================ 렌더 진입점 */

function renderSamdoView(view) {
  if (!view) return;
  paintView(view, sdShellHTML());
  sdAfterRender();
  /* 상태는 처음 한 번만 받아 온다(받는 동안은 기본값으로 그린 화면을 보여 준다). */
  if (!SAMDO.loaded && !SAMDO.loading) {
    SAMDO.loading = true;
    sdLoadStatus(true).then(function () {
      SAMDO.loading = false;
      if (!sdOn()) return;
      if (SAMDO.sub === 'gallery' || SAMDO.sub === 'history') return sdLoadJobs().then(function () { if (sdOn()) renderView(); });
      if (SAMDO.sub === 'settings') return sdLoadStats().then(function () { if (sdOn()) renderView(); });
      renderView();
    });
  }
}

function sdAfterRender() {
  sdBind();
  sdFillImages(document.getElementById('view'));
  if (SAMDO.sub === 'progress' && SAMDO.jobId) sdPollStart();
}

/* ============================================================ 화면 틀 */

function sdShellHTML() {
  return '<div class="sd">' + sdHeadHTML() + sdSubNavHTML() + sdBodyHTML() + '</div>';
}

function sdHeadHTML() {
  var st = SAMDO.status || {};
  var chips = [];
  if (SAMDO.error) chips.push('<em class="sd-chip bad">연결 오류</em>');
  else if (!st.enabled) chips.push('<em class="sd-chip mute">모듈 꺼짐</em>');
  else if (!st.keyReady) chips.push('<em class="sd-chip warn">API 키 미등록</em>');
  else chips.push('<em class="sd-chip ok">엔진 v' + esc(st.engineVersion || '1.1.0') + '</em>');
  var run = Number(st.running || 0);
  if (run) chips.push('<em class="sd-chip run">진행 ' + run + '건</em>');
  return '<header class="sd-head">'
    + '<div class="sd-hl"><h2>SAMDO AI 렌더링</h2>'
    +   '<p>스케치업·현장 사진을 구조 그대로 실사 이미지로. 렌더링 · 검수 · 현장 이력까지 한 곳에서.</p></div>'
    + '<div class="sd-hr">' + chips.join('') + '</div>'
    + '</header>';
}

function sdSubNavHTML() {
  var st = SAMDO.status || {};
  return '<nav class="sd-tabs" aria-label="SAMDO 화면">' + SAMDO_SUBS.map(function (s) {
    if (s.key === 'settings' && st && st.enabled === false && !state.canEdit) return '';
    return '<button type="button" class="sd-tab' + (SAMDO.sub === s.key ? ' on' : '') + '" data-sdact="sub" data-sub="' + s.key + '"'
      + ' aria-current="' + (SAMDO.sub === s.key ? 'true' : 'false') + '">' + esc(s.label) + '</button>';
  }).join('') + '</nav>';
}

function sdBodyHTML() {
  if (SAMDO.error && !SAMDO.status) {
    return '<section class="sd-card sd-empty"><b>서버에 연결하지 못했습니다</b><p>' + esc(SAMDO.error) + '</p>'
      + '<button type="button" class="btn primary" data-sdact="reload">다시 시도</button></section>';
  }
  if (SAMDO.sub === 'progress') return sdProgressHTML();
  if (SAMDO.sub === 'gallery') return sdGalleryHTML();
  if (SAMDO.sub === 'history') return sdHistoryHTML();
  if (SAMDO.sub === 'settings') return sdSettingsHTML();
  return sdStartHTML();
}

/* ============================================================ ① 렌더링 시작 */

function sdTaskTypes() {
  var st = SAMDO.status || {};
  var list = (st.taskTypes && st.taskTypes.length) ? st.taskTypes : null;
  if (list) return list;
  return [
    { key: 'full', label: '전체 공간 실사화', fields: ['space', 'materials', 'brand', 'color', 'lighting', 'extra'] },
    { key: 'material', label: '지정 자재·제품 적용', fields: ['space', 'materials', 'brand', 'color', 'targets', 'keepOut', 'extra'] },
    { key: 'recolor', label: '특정 부위 색상·재질 변경', fields: ['space', 'targets', 'color', 'materials', 'brand', 'keepOut', 'extra'] },
    { key: 'object', label: '특정 객체 제거·교체', fields: ['space', 'targets', 'materials', 'brand', 'color', 'extra'] },
    { key: 'lighting', label: '조명·분위기 수정', fields: ['space', 'lighting', 'extra'] }
  ];
}

function sdCurrentTask() {
  var list = sdTaskTypes();
  for (var i = 0; i < list.length; i++) if (list[i].key === SAMDO.taskType) return list[i];
  return list[0];
}

function sdStartHTML() {
  var st = SAMDO.status || {};
  if (!st.enabled) {
    return '<section class="sd-card sd-empty"><b>SAMDO 모듈이 꺼져 있습니다</b>'
      + '<p>엔진 설정에서 다시 켤 수 있습니다. 꺼져 있는 동안에는 기존 공정표·마감재·정산 화면은 평소대로 동작합니다.</p>'
      + '<button type="button" class="btn" data-sdact="sub" data-sub="settings">엔진 설정 열기</button></section>';
  }
  var keyWarn = !st.keyReady
    ? '<div class="sd-note warn"><b>이미지 생성 API 키가 아직 없습니다</b><span>서버에 OPENAI_API_KEY 또는 GEMINI_API_KEY 가 등록되면 바로 렌더링됩니다. 지금은 작업을 만들 수 없습니다.</span></div>'
    : '';

  var sites = (state.sites || []).map(function (s) {
    return '<option value="' + esc(s.id) + '"' + (s.id === SAMDO.siteId ? ' selected' : '') + '>'
      + esc(String(s.name || '현장')) + (s.pyeong ? ' · ' + esc(String(s.pyeong)) : '') + '</option>';
  }).join('');

  var src = SAMDO.source;
  var srcBox = src
    ? '<div class="sd-src">'
      + '<div class="sd-src-ph">' + (src.preview ? '<img src="' + esc(src.preview) + '" alt="원본 미리보기">' : '<span>미리보기</span>') + '</div>'
      + '<div class="sd-src-meta">'
      +   '<b>' + esc(src.name || '원본') + '</b>'
      +   '<span>' + esc(String(src.type || '').replace('image/', '').toUpperCase()) + ' · ' + sdBytes(src.bytes)
      +   (src.width ? ' · ' + src.width + '×' + src.height : '') + (src.resized ? ' · 전송용으로 축소' : '') + '</span>'
      +   (src.resized ? '<em class="sd-hintline">원본 ' + sdBytes(src.origBytes) + ' → 서버 한도에 맞춰 줄여 올렸습니다. 구도·비율은 그대로입니다.</em>' : '')
      + '</div>'
      + '<button type="button" class="sd-x" data-sdact="src-clear" aria-label="원본 다시 고르기">바꾸기</button>'
      + '</div>'
    : '<label class="sd-drop">'
      + '<input type="file" accept="image/jpeg,image/png,image/webp" data-sdinput="file" hidden>'
      + '<b>원본 이미지 등록</b>'
      + '<span>JPG · PNG · WEBP · 3MB 이하 (휴대폰 촬영 · 갤러리 · PC 파일)</span>'
      + '</label>';

  var task = sdCurrentTask();
  var fields = (task.fields || []).map(function (k) {
    var h = SAMDO_TASK_HINT[k] || { label: k, ph: '' };
    var val = SAMDO.fields[k] || '';
    var big = (k === 'materials' || k === 'targets' || k === 'keepOut' || k === 'extra');
    return '<label class="sd-field' + (big ? ' wide' : '') + '"><span>' + esc(h.label) + '</span>'
      + (big
        ? '<textarea rows="2" data-sdinput="field" data-key="' + k + '" placeholder="' + esc(h.ph) + '">' + esc(val) + '</textarea>'
        : '<input type="text" data-sdinput="field" data-key="' + k + '" value="' + esc(val) + '" placeholder="' + esc(h.ph) + '">')
      + '</label>';
  }).join('');

  var engines = (st.engines || []).map(function (e) {
    return '<option value="' + esc(e.version) + '"' + (String(SAMDO.engineVersion || st.engineVersion) === e.version ? ' selected' : '') + '>SAMDO v' + esc(e.version) + '</option>';
  }).join('');

  var busy = SAMDO.uploading ? '원본 올리는 중…' : (SAMDO.starting ? '시작하는 중…' : '렌더링 시작');

  return '<div class="sd-start">'
    + keyWarn
    + '<section class="sd-card">'
    +   '<div class="sd-ch"><b>1. 현장</b><span>작업 이력이 이 현장에 쌓입니다</span></div>'
    +   '<div class="sd-row">'
    +     '<label class="sd-field"><span>현장 선택</span><select data-sdinput="site">' + (sites || '<option value="">현장 없음</option>') + '</select></label>'
    +   '</div>'
    + '</section>'
    + '<section class="sd-card">'
    +   '<div class="sd-ch"><b>2. 원본 이미지</b><span>원본은 덮어쓰지 않고 따로 보관합니다</span></div>'
    +   srcBox
    + '</section>'
    + '<section class="sd-card">'
    +   '<div class="sd-ch"><b>3. 작업 유형</b><span>이미지와 지시가 분명하면 더 묻지 않고 바로 작업합니다</span></div>'
    +   '<div class="sd-tasks">' + sdTaskTypes().map(function (t) {
      return '<button type="button" class="sd-task' + (SAMDO.taskType === t.key ? ' on' : '') + '" data-sdact="task" data-key="' + t.key + '">'
        + '<b>' + esc(t.label) + '</b><i>' + esc(t.help || '') + '</i></button>';
    }).join('') + '</div>'
    + '</section>'
    + '<section class="sd-card">'
    +   '<div class="sd-ch"><b>4. 작업 지시</b><span>바꾸고 싶은 것만 적으면 됩니다</span></div>'
    +   '<div class="sd-fields">' + fields + '</div>'
    + '</section>'
    + '<section class="sd-card sd-go">'
    +   '<label class="sd-field sm"><span>엔진 버전</span><select data-sdinput="engine">' + engines + '</select></label>'
    +   '<div class="sd-go-r"><em>' + esc(st.settings ? (st.settings.size + ' · ' + st.settings.quality) : '') + '</em>'
    +   '<button type="button" class="btn primary sd-run" data-sdact="start"' + (SAMDO.starting || SAMDO.uploading ? ' disabled' : '') + '>' + esc(busy) + '</button></div>'
    + '</section>'
    + '<p class="sd-legal">결과는 AI 가 만든 이미지이며 실제 시공 사진이 아닙니다. 구조 보존은 AI 시각 검수로 확인하며 100% 보장하지 않습니다.</p>'
    + '</div>';
}

/* ============================================================ ② 진행 현황 */

function sdStepperHTML(status, failedStage) {
  var at = (status === 'failed' && failedStage) ? failedStage : status;
  var idx = 0;
  for (var i = 0; i < SAMDO_STAGES.length; i++) if (SAMDO_STAGES[i].key === at) idx = i;
  if (at === 'reviewing') idx = 5;
  if (at === 'completed') idx = 6;
  return '<ol class="sd-steps">' + SAMDO_STAGES.map(function (s, i2) {
    var cls = i2 < idx ? 'done' : (i2 === idx ? 'now' : '');
    if (status === 'failed' && i2 === idx) cls = 'bad';
    if (status === 'cancelled') cls = i2 < idx ? 'done' : '';
    return '<li class="' + cls + '"><i></i><span>' + esc(s.label) + '</span></li>';
  }).join('') + '</ol>';
}

function sdReviewHTML(review) {
  if (!review) return '';
  var rows = [
    ['A', '카메라 및 구도'], ['B', '벽체와 개구부'], ['C', '가구 위치와 외곽선'], ['D', '문짝 및 서랍 분할'],
    ['E', '가전 및 설비 위치'], ['F', '격자 및 패턴'], ['G', '상판과 벽체 마감 경계'], ['H', '바닥 타일과 줄눈'],
    ['I', '객체 추가·제거'], ['J', '재질 표현'], ['K', '조명 표현'], ['L', '사진 노출·색감']
  ];
  var scores = review.scores || {};
  var fails = review.structureFail || [];
  var verdict = review.verdict || '';
  var badge = verdict === 'pass' ? '<em class="sd-chip ok">구조 검수 통과</em>'
    : verdict === 'structural_fail' ? '<em class="sd-chip bad">구조 검수 실패</em>'
      : verdict === 'incomplete' ? '<em class="sd-chip warn">검수 미완료</em>'
        : '<em class="sd-chip mute">검수 안 함</em>';
  var body = rows.map(function (r) {
    var v = scores[r[0]];
    var isFail = fails.indexOf(r[0]) >= 0;
    return '<li class="' + (isFail ? 'bad' : '') + '"><b>' + r[0] + '</b><span>' + esc(r[1]) + '</span>'
      + '<i class="sd-bar"><em style="width:' + (v == null ? 0 : (v / 5) * 100) + '%"></em></i>'
      + '<strong>' + (v == null ? '—' : v) + '</strong></li>';
  }).join('');
  return '<section class="sd-card sd-review">'
    + '<div class="sd-ch"><b>자동 검수</b>' + badge + '</div>'
    + (review.summary ? '<p class="sd-sum">' + esc(review.summary) + '</p>' : '')
    + '<ul class="sd-scores">' + body + '</ul>'
    + (fails.length ? '<p class="sd-fail">실패 항목: ' + fails.join(', ') + ' — 이 항목은 원본과 다릅니다. 재작업으로 보존 지시를 강화해 다시 만들 수 있습니다.</p>' : '')
    + (review.added && review.added.length ? '<p class="sd-fail">추가된 객체: ' + esc(review.added.join(', ')) + '</p>' : '')
    + (review.removed && review.removed.length ? '<p class="sd-fail">사라진 객체: ' + esc(review.removed.join(', ')) + '</p>' : '')
    + '<p class="sd-legal">' + esc(review.disclaimer || 'AI 시각 평가입니다. 실제 픽셀·기하 측정이 아닙니다.') + '</p>'
    + '</section>';
}

function sdProgressHTML() {
  var job = SAMDO.job;
  if (!job && !SAMDO.jobId) {
    return '<section class="sd-card sd-empty"><b>진행 중인 작업이 없습니다</b>'
      + '<p>렌더링을 시작하면 단계별 진행 상황과 결과가 여기에 나타납니다.</p>'
      + '<button type="button" class="btn primary" data-sdact="sub" data-sub="start">렌더링 시작</button></section>';
  }
  if (!job) {
    return '<section class="sd-card sd-empty"><span class="spinner"></span><p>작업 상태를 불러오는 중…</p></section>';
  }
  var running = ['queued', 'analyzing', 'preparing', 'generating', 'saving', 'reviewing'].indexOf(job.status) >= 0;
  var head = '<section class="sd-card sd-job-head">'
    + '<div class="sd-jh"><div><b>' + esc(job.siteName || sdSiteName(job.projectId) || '현장') + '</b>'
    +   '<span>' + esc(job.taskLabel || '') + ' · ' + esc(sdWhen(job.createdAt)) + '</span></div>'
    +   '<em class="sd-chip ' + sdStatusTone(job.status) + '">' + esc(sdStatusLabel(job.status)) + '</em></div>'
    + sdStepperHTML(job.status, job.failedStage)
    + (running ? '<div class="sd-runbar"><span class="spinner"></span><b>' + esc(sdStatusLabel(job.status)) + ' 중…</b>'
        + '<button type="button" class="btn sm" data-sdact="cancel">취소</button></div>' : '')
    + (job.status === 'failed' ? '<div class="sd-note bad"><b>실패' + (job.errorCode ? ' · ' + esc(job.errorCode) : '') + '</b><span>'
        + esc(job.errorMessage || '렌더링에 실패했습니다.') + '</span></div>'
        + '<div class="sd-acts"><button type="button" class="btn sm" data-sdact="retry">다시 시도</button></div>' : '')
    + (job.status === 'cancelled' ? '<div class="sd-note mute"><b>취소됨</b><span>결과를 저장하지 않았습니다.</span></div>' : '')
    + '</section>';

  var compare = '';
  if (job.resultFileId) {
    compare = '<section class="sd-card">'
      + '<div class="sd-ch"><b>원본 · 결과</b><span>' + (job.resultWidth ? job.resultWidth + '×' + job.resultHeight : '') + '</span></div>'
      + '<div class="sd-compare">'
      +   '<figure class="sd-fig"><div class="sd-ph" data-sdimg data-job="' + esc(job.id) + '" data-file="' + esc(job.sourceFileId) + '" data-alt="원본"><span>원본</span></div><figcaption>원본</figcaption></figure>'
      +   '<figure class="sd-fig"><div class="sd-ph" data-sdimg data-job="' + esc(job.id) + '" data-file="' + esc(job.resultFileId) + '" data-alt="결과"><span>결과</span></div><figcaption>AI 렌더링 결과</figcaption></figure>'
      + '</div>'
      + '<div class="sd-acts">'
      +   '<button type="button" class="btn sm" data-sdact="download" data-file="' + esc(job.resultFileId) + '">결과 다운로드</button>'
      +   '<button type="button" class="btn sm" data-sdact="save">현장 이력에 저장' + (job.savedAt ? '됨' : '') + '</button>'
      +   '<button type="button" class="btn sm" data-sdact="retry">재작업</button>'
      +   '<button type="button" class="btn sm" data-sdact="download" data-file="' + esc(job.sourceFileId) + '">원본 내려받기</button>'
      + '</div>'
      + '</section>'
      + sdReviewHTML(job.review);
  }

  var meta = '<section class="sd-card sd-meta">'
    + '<div class="sd-ch"><b>작업 정보</b><span>' + esc(job.engineVersion ? 'SAMDO v' + job.engineVersion : '') + '</span></div>'
    + '<dl class="sd-dl">'
    +   '<div><dt>작업 ID</dt><dd>' + esc(job.id) + '</dd></div>'
    +   '<div><dt>작업 유형</dt><dd>' + esc(job.taskLabel || '') + '</dd></div>'
    +   '<div><dt>재시도</dt><dd>' + (Number(job.retryCount) || 0) + '회 / 최대 ' + (Number(job.maxRetries) || 0) + '회</dd></div>'
    +   '<div><dt>비용</dt><dd>' + sdMoney(job.costUsd) + ' (예상 ' + sdMoney(job.estimatedCostUsd) + ')</dd></div>'
    +   (job.attempts && job.attempts.length ? '<div><dt>호출</dt><dd>' + job.attempts.map(function (a) {
      return esc(a.provider + '/' + (a.model || '') + ' ' + (a.ok ? '성공' : '실패') + ' ' + Math.round((a.ms || 0) / 1000) + '초');
    }).join(' · ') + '</dd></div>' : '')
    + '</dl>'
    + (job.finalPrompt ? '<details class="sd-prompt"><summary>최종 프롬프트 보기</summary><pre>' + esc(job.finalPrompt) + '</pre></details>' : '')
    + '</section>';

  return head + compare + meta;
}

/* ============================================================ ③ 보관함 */

function sdGalleryHTML() {
  var done = (SAMDO.jobs || []).filter(function (j) { return j.resultFileId; });
  if (!done.length) {
    return '<section class="sd-card sd-empty"><b>아직 생성된 이미지가 없습니다</b>'
      + '<p>렌더링이 끝난 결과가 현장별로 모입니다.</p>'
      + '<button type="button" class="btn primary" data-sdact="sub" data-sub="start">렌더링 시작</button></section>';
  }
  return '<section class="sd-card">'
    + '<div class="sd-ch"><b>생성 이미지 보관함</b><span>' + done.length + '건</span>'
    +   '<button type="button" class="sd-link" data-sdact="reload">새로고침</button></div>'
    + '<div class="sd-grid">' + done.map(function (j) {
      return '<figure class="sd-tile" data-sdact="open" data-id="' + esc(j.id) + '">'
        + '<div class="sd-tile-ph" data-sdimg data-job="' + esc(j.id) + '" data-file="' + esc(j.resultFileId) + '" data-alt="결과"><span>결과</span></div>'
        + '<figcaption><b>' + esc(j.siteName || sdSiteName(j.siteId) || '현장') + '</b>'
        +   '<span>' + esc(j.taskType ? (j.taskLabel || '') : '') + ' · ' + esc(sdWhen(j.createdAt)) + '</span>'
        +   '<em class="sd-chip ' + (j.verdict === 'pass' ? 'ok' : j.verdict === 'structural_fail' ? 'bad' : 'mute') + '">'
        +   (j.verdict === 'pass' ? '검수 통과' : j.verdict === 'structural_fail' ? '구조 실패' : '검수 미완료') + '</em>'
        + '</figcaption></figure>';
    }).join('') + '</div></section>';
}

/* ============================================================ ④ 현장별 이력 */

function sdHistoryHTML() {
  var sites = (state.sites || []).map(function (s) {
    return '<option value="' + esc(s.id) + '"' + (SAMDO.filters.siteId === s.id ? ' selected' : '') + '>'
      + esc(String(s.name || '현장')) + '</option>';
  }).join('');
  var list = SAMDO.jobs || [];
  var rows = list.map(function (j) {
    return '<button type="button" class="sd-hrow" data-sdact="open" data-id="' + esc(j.id) + '">'
      + '<span class="sd-hs"><b>' + esc(j.siteName || sdSiteName(j.siteId) || '현장') + '</b><small>' + esc(sdWhen(j.createdAt)) + '</small></span>'
      + '<span class="sd-ht">' + esc(j.taskLabel || j.taskType || '') + '</span>'
      + '<span class="sd-hc"><em class="sd-chip ' + sdStatusTone(j.status) + '">' + esc(sdStatusLabel(j.status)) + '</em></span>'
      + '<span class="sd-hv">' + (j.verdict === 'pass' ? '검수 통과' : j.verdict === 'structural_fail' ? '구조 실패' : '—') + '</span>'
      + '<span class="sd-hm">' + sdMoney(j.costUsd) + '</span>'
      + '</button>';
  }).join('');
  return '<section class="sd-card">'
    + '<div class="sd-ch"><b>현장별 렌더링 이력</b><span>' + list.length + '건</span></div>'
    + '<div class="sd-filters">'
    +   '<label class="sd-field sm"><span>현장</span><select data-sdinput="flt-site"><option value="">전체 현장</option>' + sites + '</select></label>'
    +   '<label class="sd-field sm"><span>시작일</span><input type="date" data-sdinput="flt-from" value="' + esc(SAMDO.filters.from) + '"></label>'
    +   '<label class="sd-field sm"><span>종료일</span><input type="date" data-sdinput="flt-to" value="' + esc(SAMDO.filters.to) + '"></label>'
    +   '<label class="sd-field sm"><span>상태</span><select data-sdinput="flt-status">'
    +     ['', 'queued', 'generating', 'completed', 'failed', 'cancelled'].map(function (v) {
      return '<option value="' + v + '"' + (SAMDO.filters.status === v ? ' selected' : '') + '>' + (v ? sdStatusLabel(v) : '전체') + '</option>';
    }).join('') + '</select></label>'
    +   '<button type="button" class="btn sm" data-sdact="apply-filter">적용</button>'
    + '</div>'
    + (rows ? '<div class="sd-hlist">' + rows + '</div>' : '<p class="sd-none">조건에 맞는 이력이 없습니다.</p>')
    + '</section>';
}

/* ============================================================ ⑤ 엔진 설정 */

function sdSettingsHTML() {
  var st = SAMDO.status || {};
  var cfg = SAMDO.config || {};
  var stats = SAMDO.stats || null;
  var month = stats && stats.stats ? stats.stats : (st.month || {});
  var providers = st.providers || {};

  if (!SAMDO.configLoaded) {
    sdLoadConfig();
    return '<section class="sd-card sd-empty"><span class="spinner"></span><p>엔진 설정을 불러오는 중…</p></section>';
  }

  var sizeOpts = ['1024x1024', '1536x1024', '1024x1536'].map(function (s) {
    return '<option value="' + s + '"' + (cfg.size === s ? ' selected' : '') + '>' + s + '</option>';
  }).join('');
  var qOpts = ['low', 'medium', 'high', 'xhigh'].map(function (s) {
    return '<option value="' + s + '"' + (cfg.quality === s ? ' selected' : '') + '>' + s + '</option>';
  }).join('');

  return '<div class="sd-settings">'
    + '<section class="sd-card">'
    +   '<div class="sd-ch"><b>모듈 상태</b><span>문제가 생기면 여기서 SAMDO 만 끌 수 있습니다</span></div>'
    +   '<div class="sd-toggle"><label><input type="checkbox" data-sdinput="cfg-enabled"' + (cfg.enabled ? ' checked' : '') + '><span>SAMDO AI 렌더링 사용</span></label>'
    +     '<label><input type="checkbox" data-sdinput="cfg-retry"' + (cfg.autoRetryOnStructuralFail ? ' checked' : '') + '><span>구조 검수 실패 시 1회 자동 재작업</span></label>'
    +     '<label><input type="checkbox" data-sdinput="cfg-share"' + (cfg.allowClientShare ? ' checked' : '') + '><span>고객 공유 링크에 결과 노출 (기본 꺼짐)</span></label>'
    +   '</div>'
    +   '<div class="sd-prov">'
    +     '<em class="' + (providers.openai ? 'ok' : 'bad') + '">OPENAI_API_KEY ' + (providers.openai ? '등록됨' : '없음') + '</em>'
    +     '<em class="' + (providers.gemini ? 'ok' : 'bad') + '">GEMINI_API_KEY ' + (providers.gemini ? '등록됨' : '없음') + '</em>'
    +     '<em class="mute">이미지 공급자 ' + esc(providers.defaultImageProvider || '없음') + '</em>'
    +   '</div>'
    + '</section>'
    + '<section class="sd-card">'
    +   '<div class="sd-ch"><b>모델 · 화질</b><span>키는 서버에만 있습니다</span></div>'
    +   '<div class="sd-fields">'
    +     '<label class="sd-field"><span>이미지 공급자</span><select data-sdinput="cfg-provider">'
    +       [['auto', '자동'], ['openai', 'OpenAI'], ['gemini', 'Gemini']].map(function (p) {
      return '<option value="' + p[0] + '"' + (cfg.imageProvider === p[0] ? ' selected' : '') + '>' + p[1] + '</option>';
    }).join('') + '</select></label>'
    +     '<label class="sd-field"><span>이미지 모델 (비우면 엔진 기본)</span><input type="text" data-sdinput="cfg-model" value="' + esc(cfg.imageModel || '') + '" placeholder="gpt-image-2.6-sunburst"></label>'
    +     '<label class="sd-field sm"><span>비율·해상도</span><select data-sdinput="cfg-size">' + sizeOpts + '</select></label>'
    +     '<label class="sd-field sm"><span>화질</span><select data-sdinput="cfg-quality">' + qOpts + '</select></label>'
    +     '<label class="sd-field sm"><span>검수 공급자</span><select data-sdinput="cfg-review-provider">'
    +       [['auto', '자동'], ['gemini', 'Gemini'], ['openai', 'OpenAI'], ['off', '검수 안 함']].map(function (p) {
      return '<option value="' + p[0] + '"' + (cfg.reviewProvider === p[0] ? ' selected' : '') + '>' + p[1] + '</option>';
    }).join('') + '</select></label>'
    +   '</div></section>'
    + '<section class="sd-card">'
    +   '<div class="sd-ch"><b>한도</b><span>비용이 새지 않게 막습니다</span></div>'
    +   '<div class="sd-fields">'
    +     '<label class="sd-field sm"><span>하루 작업 한도</span><input type="number" min="1" max="200" data-sdinput="cfg-daily" value="' + esc(String(cfg.dailyJobsLimit || 20)) + '"></label>'
    +     '<label class="sd-field sm"><span>월 비용 한도 (USD)</span><input type="number" min="0" max="1000" step="1" data-sdinput="cfg-cost" value="' + esc(String(cfg.monthlyCostLimitUsd || 0)) + '"></label>'
    +     '<label class="sd-field sm"><span>재시도 최대</span><select data-sdinput="cfg-retries">'
    +       [0, 1, 2].map(function (n) { return '<option value="' + n + '"' + (Number(cfg.maxRetries) === n ? ' selected' : '') + '>' + n + '회</option>'; }).join('')
    +     + '</select></label>'
    +   '</div>'
    +   '<div class="sd-acts"><button type="button" class="btn primary" data-sdact="save-config">설정 저장</button></div>'
    + '</section>'
    + '<section class="sd-card">'
    +   '<div class="sd-ch"><b>이번 달 사용량</b><span>' + esc(month.ym || '') + '</span></div>'
    +   '<div class="sd-kpis">'
    +     '<div><em>작업</em><b>' + (Number(month.jobs) || 0) + '</b><i>건</i></div>'
    +     '<div><em>호출</em><b>' + (Number(month.calls) || 0) + '</b><i>회</i></div>'
    +     '<div><em>완료</em><b>' + (Number(month.completed) || 0) + '</b><i>건</i></div>'
    +     '<div><em>비용</em><b>' + sdMoney(month.costUsd) + '</b><i>한도 ' + sdMoney(cfg.monthlyCostLimitUsd || 0) + '</i></div>'
    +   '</div>'
    +   (month.byModel && Object.keys(month.byModel).length
      ? '<ul class="sd-models">' + Object.keys(month.byModel).map(function (m) {
        return '<li><span>' + esc(m) + '</span><b>' + month.byModel[m] + '회</b></li>';
      }).join('') + '</ul>' : '')
    + '</section>'
    + '<section class="sd-card">'
    +   '<div class="sd-ch"><b>엔진 버전</b><span>프롬프트·검수 기준은 버전별로 관리합니다</span></div>'
    +   '<div class="sd-engines">' + (st.engines || []).map(function (e) {
      var on = String(st.engineVersion) === String(e.version);
      return '<div class="sd-engine' + (on ? ' on' : '') + '"><div><b>v' + esc(e.version) + '</b><span>' + esc(e.notes || '') + '</span>'
        + '<em>' + esc(e.releasedAt || '') + '</em></div>'
        + (on ? '<em class="sd-chip ok">사용 중</em>' : '<button type="button" class="btn sm" data-sdact="activate" data-version="' + esc(e.version) + '">이 버전 사용</button>')
        + '</div>';
    }).join('') + '</div>'
    + '</section>'
    + '<p class="sd-legal">프롬프트 원문은 서버의 엔진 설정 파일(lib/samdo/engine.js)에 있고, 일반 화면에는 내보내지 않습니다. '
    + 'AI 검수는 시각 평가이며 실제 픽셀·기하 측정이 아닙니다.</p>'
    + '</div>';
}

async function sdLoadConfig(force) {
  if (SAMDO.configLoaded && !force) return;
  if (SAMDO.configLoading) return;
  SAMDO.configLoading = true;
  try {
    var r = await sdApi('GET', '/config');
    if (r && r.ok) {
      SAMDO.config = r.config || {};
      SAMDO.configLoaded = true;
      if (r.engines && SAMDO.status) SAMDO.status.engines = r.engines;
    }
  } catch (e) {
    SAMDO.configLoaded = true;
  } finally {
    SAMDO.configLoading = false;
  }
  if (sdOn() && SAMDO.sub === 'settings') renderView();
}

/* ============================================================ 동작 */

var sdBound = false;

function sdBind() {
  if (sdBound) return;
  sdBound = true;

  document.addEventListener('click', function (e) {
    var el = e.target && e.target.closest ? e.target.closest('[data-sdact]') : null;
    if (!el) return;
    if (!sdOn()) return;
    var act = el.getAttribute('data-sdact') || '';
    if (act === 'sub') {
      var sub = el.getAttribute('data-sub') || 'start';
      SAMDO.sub = sub;
      if (sub !== 'progress') { sdPollStop(); }
      if (state.tab !== 'samdo') {
        state.tab = 'samdo';
        render();
        window.scrollTo({ top: 0 });
        if (sub === 'gallery' || sub === 'history') sdLoadJobs().then(function () { if (sdOn()) renderView(); });
        if (sub === 'settings') sdLoadStats().then(function () { if (sdOn()) renderView(); });
        return;
      }
      if (sub === 'gallery' || sub === 'history') sdLoadJobs().then(function () { if (sdOn()) renderView(); });
      if (sub === 'settings') { sdLoadStats().then(function () { if (sdOn()) renderView(); }); }
      renderSamdoView(document.getElementById('view'));
      window.scrollTo({ top: 0 });
      return;
    }
    if (act === 'reload') {
      SAMDO.loaded = false;
      sdLoadStatus(true).then(function () { if (sdOn()) { renderSamdoView(document.getElementById('view')); sdLoadJobs(); } });
      return;
    }
    if (act === 'task') {
      SAMDO.taskType = el.getAttribute('data-key') || 'full';
      SAMDO.fields = {};
      renderSamdoView(document.getElementById('view'));
      return;
    }
    if (act === 'src-clear') {
      SAMDO.source = null;
      var input = document.querySelector('[data-sdinput="file"]');
      if (input) input.value = '';
      renderSamdoView(document.getElementById('view'));
      return;
    }
    if (act === 'start') { sdStart(); return; }
    if (act === 'cancel') { sdCancel(); return; }
    if (act === 'retry') { sdRetry(); return; }
    if (act === 'save') { sdSaveToSite(); return; }
    if (act === 'download') {
      var fid = el.getAttribute('data-file') || '';
      if (SAMDO.job && fid) sdDownload(SAMDO.job.id, fid, 'samdo-' + SAMDO.job.id + '.png');
      return;
    }
    if (act === 'open') {
      var jid = el.getAttribute('data-id') || '';
      if (jid) sdOpenJob(jid);
      return;
    }
    if (act === 'apply-filter') {
      sdLoadJobs().then(function () { if (sdOn()) renderView(); });
      return;
    }
    if (act === 'save-config') { sdSaveConfig(); return; }
    if (act === 'activate') { sdActivate(el.getAttribute('data-version')); return; }
  });

  document.addEventListener('change', function (e) {
    var t = e.target;
    if (!t || !t.getAttribute) return;
    if (t.getAttribute('data-sdinput') === 'file') { sdPickFile(t); return; }
    if (!sdOn()) return;
    var kind = t.getAttribute('data-sdinput');
    if (kind === 'site') { SAMDO.siteId = t.value; return; }
    if (kind === 'engine') { SAMDO.engineVersion = t.value; return; }
    if (kind === 'flt-site') { SAMDO.filters.siteId = t.value; return; }
    if (kind === 'flt-from') { SAMDO.filters.from = t.value; return; }
    if (kind === 'flt-to') { SAMDO.filters.to = t.value; return; }
    if (kind === 'flt-status') { SAMDO.filters.status = t.value; return; }
  });

  document.addEventListener('input', function (e) {
    var t = e.target;
    if (!t || !t.getAttribute) return;
    if (!sdOn()) return;
    var kind = t.getAttribute('data-sdinput');
    if (kind === 'field') {
      var key = t.getAttribute('data-key') || '';
      if (key) SAMDO.fields[key] = t.value;
    }
  });
}

/* ---------- 원본 등록 ---------- */

function sdReadFile(file) {
  return new Promise(function (resolve, reject) {
    var fr = new FileReader();
    fr.onload = function () { resolve(String(fr.result || '')); };
    fr.onerror = function () { reject(new Error('파일을 읽지 못했습니다.')); };
    fr.readAsDataURL(file);
  });
}

/* 긴 변 2400px 을 넘거나 3MB 를 넘으면 전송용으로 줄인다(구도·비율 유지, JPEG). */
function sdShrink(dataUrl, maxSide, quality) {
  return new Promise(function (resolve) {
    var img = new Image();
    img.onload = function () {
      try {
        var w = img.naturalWidth, h = img.naturalHeight;
        var scale = Math.min(1, (maxSide || 2400) / Math.max(w, h));
        var cw = Math.max(1, Math.round(w * scale));
        var chh = Math.max(1, Math.round(h * scale));
        var cv = document.createElement('canvas');
        cv.width = cw; cv.height = chh;
        var ctx = cv.getContext('2d');
        ctx.drawImage(img, 0, 0, cw, chh);
        resolve({ dataUrl: cv.toDataURL('image/jpeg', quality || 0.92), width: cw, height: chh, origWidth: w, origHeight: h });
      } catch (e) {
        resolve({ dataUrl: dataUrl, width: img.naturalWidth, height: img.naturalHeight, origWidth: img.naturalWidth, origHeight: img.naturalHeight });
      }
    };
    img.onerror = function () { resolve({ dataUrl: dataUrl, width: 0, height: 0, origWidth: 0, origHeight: 0 }); };
    img.src = dataUrl;
  });
}

async function sdPickFile(input) {
  var file = input.files && input.files[0];
  if (!file) return;
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) {
    toast('JPG · PNG · WEBP 이미지만 올릴 수 있어요');
    return;
  }
  SAMDO.uploading = true;
  renderSamdoView(document.getElementById('view'));
  try {
    var dataUrl = await sdReadFile(file);
    var bytes = file.size;
    var out = dataUrl;
    var shrunk = null;
    /* 3MB 를 넘으면 전송용으로 줄인다. 줄이지 않고는 서버 본문 한도에 걸린다. */
    if (bytes > 2.6 * 1024 * 1024) {
      shrunk = await sdShrink(dataUrl, 2400, 0.9);
      out = shrunk.dataUrl;
    }
    var r = await sdApi('POST', '/upload', { data: out, name: file.name }, 60000);
    if (!r || !r.ok) {
      toast(sdErrText(r));
      SAMDO.uploading = false;
      renderSamdoView(document.getElementById('view'));
      return;
    }
    SAMDO.source = {
      fileId: r.fileId,
      type: r.type,
      bytes: r.bytes,
      width: r.width,
      height: r.height,
      name: file.name,
      preview: out,
      resized: !!shrunk,
      origBytes: bytes
    };
    SAMDO.error = '';
  } catch (e) {
    toast('원본을 올리지 못했어요. 잠시 뒤 다시 시도해 주세요.');
  }
  SAMDO.uploading = false;
  if (sdOn()) renderSamdoView(document.getElementById('view'));
}

/* ---------- 시작 ---------- */

async function sdStart() {
  if (SAMDO.starting) return;
  if (!SAMDO.siteId) { toast('현장을 먼저 선택해 주세요'); return; }
  if (!SAMDO.source) { toast('원본 이미지를 먼저 등록해 주세요'); return; }
  var st = SAMDO.status || {};
  if (st.enabled === false) { toast('SAMDO 모듈이 꺼져 있습니다'); return; }
  if (!st.keyReady) {
    toast('이미지 생성 API 키가 아직 등록되지 않았습니다');
    return;
  }
  SAMDO.starting = true;
  renderSamdoView(document.getElementById('view'));
  try {
    /* 같은 입력으로 두 번 눌러도 두 건이 만들어지지 않게 멱등 키를 붙인다. */
    var idem = 'ui-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
    var r = await sdApi('POST', '/jobs', {
      siteId: SAMDO.siteId,
      sourceFileId: SAMDO.source.fileId,
      sourceName: SAMDO.source.name,
      taskType: SAMDO.taskType,
      fields: SAMDO.fields,
      engineVersion: SAMDO.engineVersion || st.engineVersion,
      idempotencyKey: idem
    });
    if (!r || !r.ok) {
      toast(sdErrText(r));
      SAMDO.starting = false;
      renderSamdoView(document.getElementById('view'));
      return;
    }
    SAMDO.jobId = r.job.id;
    SAMDO.job = r.job;
    SAMDO.sub = 'progress';
    SAMDO.source = null;
    SAMDO.starting = false;
    SAMDO.fields = {};
    renderSamdoView(document.getElementById('view'));
    sdRunChain(r.job.id);
  } catch (e) {
    SAMDO.starting = false;
    toast('작업을 만들지 못했어요. 연결을 확인해 주세요.');
    if (sdOn()) renderSamdoView(document.getElementById('view'));
  }
}

/*
 * 생성 → 검수 → (구조 실패 시 자동 재작업) 을 서버에 순서대로 요청한다.
 * 화면은 2.5초마다 상태를 조회해 단계를 보여 준다(앱을 닫아도 서버에 상태가 남는다).
 */
async function sdRunChain(jobId, depth) {
  var n = Number(depth) || 0;
  sdPollStart();
  try {
    var run = await sdApi('POST', '/jobs/' + encodeURIComponent(jobId) + '/run', {}, 75000);
    if (run && run.job) sdSetJob(run.job);
    if (!run || !run.ok) {
      if (run && run.code === 'SAMDO_CANCELLED') { sdRefreshJob(jobId); return; }
      sdRefreshJob(jobId);
      return;
    }
    var rev = await sdApi('POST', '/jobs/' + encodeURIComponent(jobId) + '/review', {}, 50000);
    if (rev && rev.job) sdSetJob(rev.job);
    if (rev && rev.autoRetry && n < 2) {
      sdRunChain(jobId, n + 1);
      return;
    }
  } catch (e) {
    /* 요청이 끊겨도 서버에는 상태가 남는다 — 다음 조회가 실제 상태를 보여 준다. */
    sdRefreshJob(jobId);
  }
}

function sdSetJob(job) {
  if (!job) return;
  if (String(job.id) !== String(SAMDO.jobId)) return;
  SAMDO.job = job;
  if (['completed', 'failed', 'cancelled'].indexOf(job.status) >= 0) sdPollStop();
  if (sdOn() && SAMDO.sub === 'progress') renderSamdoView(document.getElementById('view'));
}

async function sdRefreshJob(jobId) {
  try {
    var r = await sdApi('GET', '/jobs/' + encodeURIComponent(jobId || SAMDO.jobId));
    if (r && r.ok) sdSetJob(r.job);
  } catch (e) {}
}

function sdPollStart() {
  if (SAMDO.poll) return;
  SAMDO.poll = setInterval(function () {
    if (!samdoTabAlive()) { sdPollStop(); return; }
    if (SAMDO.sub === 'progress' && SAMDO.jobId) sdRefreshJob(SAMDO.jobId);
  }, 2500);
}

function sdPollStop() {
  if (SAMDO.poll) { clearInterval(SAMDO.poll); SAMDO.poll = null; }
}

function samdoTabAlive() { return !!state.tab && state.tab === 'samdo'; }

async function sdOpenJob(jobId) {
  SAMDO.jobId = jobId;
  SAMDO.job = null;
  SAMDO.sub = 'progress';
  renderSamdoView(document.getElementById('view'));
  await sdRefreshJob(jobId);
  if (!SAMDO.job) {
    var found = (SAMDO.jobs || []).filter(function (j) { return j.id === jobId; })[0];
    if (found) {
      /* 목록 요약만 있어도 화면은 뜨게 — 상세는 서버에서 다시 받는다. */
      SAMDO.job = null;
    }
  }
}

async function sdCancel() {
  if (!SAMDO.jobId) return;
  var r = await sdApi('POST', '/jobs/' + encodeURIComponent(SAMDO.jobId) + '/cancel', {}, 15000);
  if (r && r.ok) {
    SAMDO.job = r.job;
    sdPollStop();
    toast('작업을 취소했습니다');
    if (sdOn()) renderSamdoView(document.getElementById('view'));
  } else {
    toast(sdErrText(r));
  }
}

async function sdRetry() {
  if (!SAMDO.jobId) return;
  var r = await sdApi('POST', '/jobs/' + encodeURIComponent(SAMDO.jobId) + '/retry', {}, 15000);
  if (!r || !r.ok) { toast(sdErrText(r)); return; }
  SAMDO.job = r.job;
  SAMDO.blobs = {};
  renderSamdoView(document.getElementById('view'));
  sdRunChain(SAMDO.jobId, 0);
}

async function sdSaveToSite() {
  if (!SAMDO.jobId) return;
  var r = await sdApi('POST', '/jobs/' + encodeURIComponent(SAMDO.jobId) + '/save', {}, 15000);
  if (r && r.ok) {
    SAMDO.job = r.job;
    toast('현장 이력에 저장했습니다');
    if (sdOn()) renderSamdoView(document.getElementById('view'));
  } else {
    toast(sdErrText(r));
  }
}

/* ---------- 설정 ---------- */

async function sdSaveConfig() {
  var cfg = SAMDO.config || {};
  var pick = function (sel, val) { var el = document.querySelector(sel); return el ? val(el) : undefined; };
  var body = {
    enabled: pick('[data-sdinput="cfg-enabled"]', function (e) { return e.checked; }),
    autoRetryOnStructuralFail: pick('[data-sdinput="cfg-retry"]', function (e) { return e.checked; }),
    allowClientShare: pick('[data-sdinput="cfg-share"]', function (e) { return e.checked; }),
    imageProvider: pick('[data-sdinput="cfg-provider"]', function (e) { return e.value; }),
    imageModel: pick('[data-sdinput="cfg-model"]', function (e) { return e.value; }),
    size: pick('[data-sdinput="cfg-size"]', function (e) { return e.value; }),
    quality: pick('[data-sdinput="cfg-quality"]', function (e) { return e.value; }),
    reviewProvider: pick('[data-sdinput="cfg-review-provider"]', function (e) { return e.value; }),
    dailyJobsLimit: pick('[data-sdinput="cfg-daily"]', function (e) { return Number(e.value); }),
    monthlyCostLimitUsd: pick('[data-sdinput="cfg-cost"]', function (e) { return Number(e.value); }),
    maxRetries: pick('[data-sdinput="cfg-retries"]', function (e) { return Number(e.value); })
  };
  Object.keys(body).forEach(function (k) { if (body[k] === undefined) delete body[k]; });
  var r = await sdApi('POST', '/config', body, 20000);
  if (!r || !r.ok) { toast(sdErrText(r)); return; }
  SAMDO.config = r.config;
  SAMDO.loaded = false;
  await sdLoadStatus(true);
  toast('설정을 저장했습니다');
  if (sdOn()) renderSamdoView(document.getElementById('view'));
}

async function sdActivate(version) {
  if (!version) return;
  var r = await sdApi('POST', '/engines/' + encodeURIComponent(version) + '/activate', {}, 15000);
  if (!r || !r.ok) { toast(sdErrText(r)); return; }
  SAMDO.loaded = false;
  await sdLoadStatus(true);
  toast('엔진 v' + version + ' 사용으로 바꿨습니다');
  if (sdOn()) renderSamdoView(document.getElementById('view'));
}
