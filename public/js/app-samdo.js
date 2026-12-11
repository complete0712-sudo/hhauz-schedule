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
  configLoading: false,
  /* v40.79 — ComfyUI(대표님 PC) 엔진 연결 화면 상태 */
  comfy: { url: '', busy: false, saving: false, result: null, error: '', guide: false, urlTouched: false },
  /* v40.85 — 다른 각도로 보기 · 조명색/밝기 · 천장 다운라이트 */
  viewAngle: 'top',
  lightTempK: 3500,
  lightBrightness: 1.0,
  downlight: true,
  /* v40.89 — 카메라 후처리(기본 켬 · 약하게) */
  cameraFinish: true,
  cameraFinishLevel: 'low',
  /* v41.12 — 조명 다시 입히기(Qwen 전용 · 기본 끔 — 2509용 LoRA의 2511 적용은 검증 전) */
  relight: false
};

/* v40.85 — 각도·조명 컨트롤(렌더링 시작 화면과 같은 값을 쓴다) */
var SD_VIEW_ANGLES = [
  ['top', '탑뷰'], ['eye', '눈높이'], ['left', '왼쪽에서'], ['right', '오른쪽에서'], ['door', '문 앞']
];
var SD_LIGHT_PRESETS = [
  [2700, '전구색 2700K'], [3500, '온백색 3500K'], [4000, '주백색 4000K'], [5000, '주광색 5000K']
];
function sdViewLightHTML() {
  var viewOpts = SD_VIEW_ANGLES.map(function (o) {
    return '<option value="' + o[0] + '"' + (SAMDO.viewAngle === o[0] ? ' selected' : '') + '>' + esc(o[1]) + '</option>';
  }).join('');
  var presetOpts = SD_LIGHT_PRESETS.map(function (o) {
    return '<option value="' + o[0] + '"' + (Number(SAMDO.lightTempK) === o[0] ? ' selected' : '') + '>' + esc(o[1]) + '</option>';
  }).join('');
  return '<section class="sd-card">'
    +   '<div class="sd-ch"><b>5. 각도 · 조명</b><span>다른 각도로 보거나 조명색·밝기를 바꿉니다</span></div>'
    +   '<div class="sd-fields">'
    +     '<label class="sd-field"><span>보기 각도</span><select data-sdinput="view-angle">' + viewOpts + '</select></label>'
    +     '<label class="sd-field"><span>조명색 프리셋</span><select data-sdinput="light-preset">' + presetOpts + '</select></label>'
    +     '<label class="sd-field"><span>조명색 <b data-sdval="light-temp">' + esc(String(SAMDO.lightTempK)) + 'K</b></span>'
    +       '<input type="range" min="2700" max="6500" step="50" data-sdinput="light-temp" value="' + esc(String(SAMDO.lightTempK)) + '"></label>'
    +     '<label class="sd-field"><span>조명 밝기 <b data-sdval="light-bright">' + esc(Number(SAMDO.lightBrightness).toFixed(2)) + '</b></span>'
    +       '<input type="range" min="0.5" max="1.8" step="0.05" data-sdinput="light-bright" value="' + esc(String(SAMDO.lightBrightness)) + '"></label>'
    +     '<label class="sd-field"><span>천장조명</span><span class="sd-toggle"><label><input type="checkbox" data-sdinput="downlight"' + (SAMDO.downlight ? ' checked' : '') + '><span>천장 표시 위치 그대로 다운라이트</span></label></span></label>'
    +     '<label class="sd-field"><span>카메라 후처리</span><span class="sd-toggle"><label><input type="checkbox" data-sdinput="camera-finish"' + (SAMDO.cameraFinish ? ' checked' : '') + '><span>그레인·비네트·색수차로 사진처럼 마무리</span></label></span></label>'
    +     '<label class="sd-field"><span>조명 다시 입히기</span><span class="sd-toggle"><label><input type="checkbox" data-sdinput="relight"' + (SAMDO.relight ? ' checked' : '') + '><span>고화질 엔진 전용 · 빛만 새로 입힘 (실험 — PC에 전용 LoRA가 있을 때만)</span></label></span></label>'
    +     '<label class="sd-field"><span>후처리 강도</span><select data-sdinput="camera-level">'
    +       [['low', '약하게'], ['medium', '보통'], ['high', '강하게']].map(function (o) {
            return '<option value="' + o[0] + '"' + (SAMDO.cameraFinishLevel === o[0] ? ' selected' : '') + '>' + o[1] + '</option>';
          }).join('')
    +     '</select></label>'
    +   '</div>'
    + '</section>';
}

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

function sdEngineIsComfy() {
  var st = SAMDO.status || {};
  var p = String(st.imageProvider || 'auto');
  if (p === 'comfyui') return true;
  return p === 'auto' && !!((st.comfyui || {}).configured);
}

function sdHeadHTML() {
  var st = SAMDO.status || {};
  var chips = [];
  if (SAMDO.error) chips.push('<em class="sd-chip bad">연결 오류</em>');
  else if (!st.enabled) chips.push('<em class="sd-chip mute">모듈 꺼짐</em>');
  else if (sdEngineIsComfy()) chips.push('<em class="sd-chip ' + ((st.comfyui || {}).configured ? 'ok' : 'warn') + '">ComfyUI 엔진</em>');
  else if (!st.engineReady) chips.push('<em class="sd-chip warn">엔진 미설정</em>');
  else chips.push('<em class="sd-chip ok">엔진 v' + esc(st.engineVersion || '1.1.0') + '</em>');
  var run = Number(st.running || 0);
  if (run) chips.push('<em class="sd-chip run">진행 ' + run + '건</em>');
  return '<header class="sd-head">'
    + '<div class="sd-hl"><h2>이미지 렌더링</h2>'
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

/* ============================================================ ComfyUI 엔진 연결 (v40.79)
   대표님 #42561 · #42494 — `연결로직들도 실제 너가실행해보는 화면 넣어줘`.
   주소를 저장하고 [연결 테스트]를 누르면 서버가 실제로 ComfyUI 의 /system_stats · /object_info 를 찔러
   온라인 여부 · GPU · 모델/노드 설치 상태를 돌려준다. 이 화면은 그 결과를 그대로 보여 줄 뿐,
   없는 것을 "설치됨"으로 바꾸지 않는다. */

var SD_COMFY_KIT = '/dl/OHU-comfyui-pc-kit.zip';

function sdComfyChip() {
  var st = SAMDO.status || {};
  var saved = (st.comfyui && st.comfyui.url) || '';
  var r = SAMDO.comfy.result;
  if (SAMDO.comfy.busy) return '<em class="sd-chip run">확인 중…</em>';
  if (r && r.online === true) {
    if (r.ready) return '<em class="sd-chip ok">연결됨</em>';
    return '<em class="sd-chip warn">설치 확인 필요</em>';
  }
  if (r && r.online !== true) return '<em class="sd-chip bad">오프라인</em>';
  if (saved) return '<em class="sd-chip mute">주소만 저장됨</em>';
  return '<em class="sd-chip warn">연결 안 됨</em>';
}

function sdComfyResultHTML() {
  var r = SAMDO.comfy.result;
  if (SAMDO.comfy.error) {
    return '<div class="sd-note bad"><b>연결 테스트를 하지 못했습니다</b><span>' + esc(SAMDO.comfy.error) + '</span></div>';
  }
  if (!r) return '';
  if (r.online !== true) {
    /* v41.1 — 실패 원인 분류(서버 꺼짐/프록시/주소 오류)를 함께 보여 준다 */
    return '<div class="sd-note bad"><b>ComfyUI 에 연결하지 못했습니다' + (r.code ? ' · ' + esc(r.code) : '') + '</b>'
      + '<span>' + esc(r.message || '주소와 PC 상태를 확인해 주세요.') + '</span>'
      + (r.diagnosis && r.diagnosis.message ? '<span>' + esc(r.diagnosis.message) + '</span>' : '')
      + '</div>';
  }
  var gpu = r.gpu || {};
  var vram = gpu.vramTotalMb ? (Math.round(gpu.vramTotalMb / 1024 * 10) / 10) + 'GB' : '—';
  var free = gpu.vramFreeMb ? ' (여유 ' + (Math.round(gpu.vramFreeMb / 1024 * 10) / 10) + 'GB)' : '';
  var models = r.models || [];
  var nodes = r.nodes || [];
  var okNodes = nodes.filter(function (n) { return n.ok; }).length;
  var missNodePacks = [];
  (r.missingNodes || []).forEach(function (n) { if (n.pack && missNodePacks.indexOf(n.pack) < 0) missNodePacks.push(n.pack); });
  var rows = models.map(function (m) {
    var cls = m.ok ? 'ok' : (m.unknown ? 'mute' : 'bad');
    var label = m.ok ? '설치됨' : (m.unknown ? '확인 불가' : '없음');
    return '<li class="' + cls + '"><em>' + esc(m.label) + '</em><span>' + esc(m.file) + '</span><b>' + label + '</b></li>';
  }).join('');
  /* v40.87 — 노드 파라미터 기본값 대조(다운라이트 반경) */
  var paramRows = (r.paramChecks || []).map(function (p) {
    var cls = p.ok ? 'ok' : (p.unknown ? 'mute' : 'bad');
    var label = p.ok ? '일치' : (p.unknown ? '확인 불가' : '불일치');
    var val = p.unknown ? '기대 ' + p.expected : '노드 ' + p.actual + ' · 기대 ' + p.expected;
    return '<li class="' + cls + '"><em>' + esc(p.label) + '</em><span>' + esc(val) + '</span><b>' + label + '</b></li>';
  }).join('');
  /* v40.88 — SAM 정밀 경계 노드가 있으면 영역 마스크에 우선 쓴다 */
  if (r.sam) {
    paramRows += r.sam.available
      ? '<li class="ok"><em>SAM 정밀 경계</em><span>' + esc(r.sam.node || '') + '</span><b>우선 사용</b></li>'
      : '<li class="mute"><em>SAM 정밀 경계</em><span>없으면 OneFormer 사용</span><b>선택 사항</b></li>';
  }
  /* v41.12 — 프로 단계 노드팩(키트 5번): 감지된 것만 자동으로 켜진다 */
  if (r.pro) {
    var pro = r.pro;
    paramRows += pro.groundingModel
      ? '<li class="ok"><em>텍스트 검출+SAM2</em><span>' + esc(pro.groundingModel) + '</span><b>영역 마스크 최우선</b></li>'
      : '<li class="mute"><em>텍스트 검출+SAM2</em><span>키트 5번 실행 시 켜짐</span><b>선택 사항</b></li>';
    paramRows += pro.da3Model
      ? '<li class="ok"><em>깊이 DA3</em><span>' + esc(pro.da3Model) + '</span><b>사용</b></li>'
      : '<li class="mute"><em>깊이 DA3</em><span>키트 5번 실행 시 켜짐</span><b>선택 사항</b></li>';
    paramRows += pro.colorMatch
      ? '<li class="ok"><em>원본 톤 맞춤</em><span>ColorMatchV2</span><b>사용</b></li>'
      : '<li class="mute"><em>원본 톤 맞춤</em><span>키트 5번 실행 시 켜짐</span><b>선택 사항</b></li>';
  }
  /* v41.1 — VRAM 으로 가능한 화질 단계(추정치) */
  if (r.vramGuide && Array.isArray(r.vramGuide.rows)) {
    paramRows += r.vramGuide.rows.map(function (g) {
      var cls = g.ok ? 'ok' : (g.unknown ? 'mute' : 'bad');
      var label = g.ok ? '가능' : (g.unknown ? '확인 불가' : 'VRAM 부족');
      return '<li class="' + cls + '"><em>' + esc(g.label) + ' 화질</em><span>필요 VRAM 약 ' + Math.round(g.needMb / 1024) + 'GB (추정)</span><b>' + label + '</b></li>';
    }).join('');
  }
  var paramBad = (r.paramChecks || []).filter(function (p) { return p.ok === false; });
  var fix = [];
  if ((r.missingModels || []).length) {
    fix.push('모델 ' + r.missingModels.length + '개가 없습니다 — PC 에서 <b>1_install_models.bat</b> 을 한 번 실행하면 내려받습니다.');
  }
  if (missNodePacks.length) {
    fix.push('노드 팩이 없습니다: <b>' + esc(missNodePacks.join(' · ')) + '</b> — 1번 파일이 함께 설치합니다.');
  }
  var wfIssues = (r.workflow && r.workflow.issues) || [];
  if (wfIssues.length) {
    fix.push('워크플로우 점검에서 막혔습니다: <b>' + esc(wfIssues.slice(0, 3).map(function (i) { return i.node + '(' + i.missing + ')'; }).join(' · ')) + '</b> — ComfyUI 본체·노드 팩을 최신으로 올려 주세요.');
  }
  if (paramBad.length) {
    fix.push('노드 설정값이 앱과 다릅니다: <b>' + esc(paramBad.map(function (p) { return p.label + ' — 노드 ' + p.actual + ' ≠ 앱 ' + p.expected; }).join(' · ')) + '</b> — PC 키트 1번 파일을 다시 실행하면 앱과 같은 값으로 맞춰집니다.');
  }
  return '<div class="sd-comfy-res' + (r.ready ? ' ok' : '') + '">'
    + '<div class="sd-comfy-kv">'
    +   '<div><em>GPU</em><b>' + esc(gpu.name || '알 수 없음') + '</b></div>'
    +   '<div><em>VRAM</em><b>' + vram + esc(free) + '</b></div>'
    +   '<div><em>ComfyUI</em><b>' + esc(r.system && r.system.comfyui ? 'v' + r.system.comfyui : '—') + '</b></div>'
    +   '<div><em>노드</em><b>' + okNodes + '/' + nodes.length + '</b></div>'
    + '</div>'
    + (r.guarded ? '<p class="sd-hintline">문지기 주소(비밀 키 포함)로 연결됐습니다 — 키가 맞는 요청만 PC 로 들어갑니다.</p>' : '')
    + '<ul class="sd-comfy-models">' + rows + paramRows + '</ul>'
    + (fix.length ? '<div class="sd-note warn"><b>설치가 더 필요합니다</b><span>' + fix.join('</span><span>') + '</span></div>'
      : '<p class="sd-comfy-good">모델·노드가 모두 준비되었습니다 — 바로 렌더링할 수 있습니다.</p>')
    + sdComfyQwenHTML(r.qwen, gpu)
    + '</div>';
}

/* v40.83 — 고화질 엔진(Qwen) 준비 상태. VRAM 에 맞는 설치 선택지를 함께 알려 준다. · 이름 v40.84 */
function sdComfyQwenHTML(qw, gpu) {
  if (!qw || qw.unknown) return '';
  if (qw.ready) {
    /* v41.2 — 울트라 실사 단계 4개: 깔린 것만 자동으로 켜진다 */
    var stg = qw.stages || {};
    var names = [['realLora', '① 실사 LoRA'], ['zimage', '② Z-Image 사진 질감'], ['seedvr2', '③ SeedVR2 확대'], ['finish', '④ 카메라 마감']];
    var on = names.filter(function (x) { return stg[x[0]]; }).length;
    var rows = names.map(function (x) {
      return '<li class="' + (stg[x[0]] ? 'ok' : '') + '"><em>' + esc(x[1]) + '</em><b>' + (stg[x[0]] ? '켜짐' : '설치 전') + '</b></li>';
    }).join('');
    /* v41.12 — ⑤ 조명 다시 입히기 LoRA(키트 5번). 켜는 것은 렌더 화면의 토글 */
    rows += '<li class="' + (stg.relight ? 'ok' : '') + '"><em>⑤ 조명 다시 입히기 LoRA</em><b>' + (stg.relight ? '설치됨 · 화면에서 켜기' : '설치 전') + '</b></li>';
    return '<p class="sd-comfy-good">고화질 엔진(Qwen-Image-Edit 2511 · ' + (qw.variant === 'fp8' ? 'FP8' : 'GGUF') + ')도 준비되었습니다 — 엔진이 [자동]이면 이 엔진으로 그립니다.</p>'
      + '<ul class="sd-comfy-models sd-ultra">' + rows + '</ul>'
      + (on < 4 ? '<p class="sd-hintline">울트라 실사 단계 ' + on + '/4 — PC 에서 <b>4_install_ultra_real.bat</b> 을 실행하면 나머지가 켜집니다(약 25GB). 깔린 단계만 씁니다.</p>'
        : '<p class="sd-hintline">울트라 실사 단계 4/4 — 실제 사진에 가장 가깝게 그립니다.</p>');
  }
  var gb = gpu && gpu.vramTotalMb ? gpu.vramTotalMb / 1024 : 0;
  var pick = !gb ? '' : (gb >= 22 ? ' 이 PC 는 VRAM ' + Math.round(gb) + 'GB — <b>2번(FP8)</b> 을 고르세요.'
    : (gb >= 11 ? ' 이 PC 는 VRAM ' + Math.round(gb) + 'GB — <b>1번(GGUF)</b> 을 고르세요.'
      : ' 이 PC 는 VRAM ' + Math.round(gb) + 'GB 라 고화질 엔진은 느리거나 메모리가 부족할 수 있습니다(12GB 이상 권장).'));
  return '<div class="sd-note"><b>고화질 엔진(Qwen) — 아직 설치 전</b>'
    + '<span>PC 에서 <b>3_install_qwen_engine.bat</b> 을 실행하면 설치됩니다(약 25~35GB).' + pick + '</span>'
    + ((qw.missing || []).length ? '<span>없는 것: ' + esc(qw.missing.slice(0, 4).join(' · ')) + '</span>' : '')
    + '</div>';
}

function sdComfyGuideHTML() {
  if (!SAMDO.comfy.guide) return '';
  var models = ((SAMDO.status || {}).comfyui || {}).models || {};
  return '<div class="sd-comfy-guide">'
    + '<ol>'
    +   '<li><b>내려받기</b> — <a href="' + SD_COMFY_KIT + '" download>OHU-comfyui-pc-kit.zip</a> 을 PC 에 받아 압축을 풉니다(파일명이 모두 영문이라 Windows 에서 깨지지 않습니다).</li>'
    +   '<li><b>1_install_models.bat</b> — ComfyUI 폴더에서 한 번 실행하면 ControlNet·IP-Adapter 노드와 OneFormer·Depth·Union 모델을 자동으로 내려받습니다. ComfyUI 는 최신판(0.3.30 이상)이어야 합니다.</li>'
    +   '<li><b>3_install_qwen_engine.bat</b> (선택 · 고화질) — VRAM 12~16GB 는 1번(GGUF), 24GB 이상은 2번(FP8). 설치 후 엔진이 [자동]이면 알아서 이 엔진을 씁니다.</li>'
    +   '<li><b>4_install_ultra_real.bat</b> (선택 · 울트라 실사) — 3번 다음에. 실사 LoRA · Z-Image 사진 질감 · SeedVR2 확대 · 카메라 마감, 깔린 단계만 자동으로 씁니다.</li>'
    +   '<li><b>5_install_pro_pack.bat</b> (선택 · 프로 단계) — 텍스트 검출+SAM2 영역 마스크 · 깊이 DA3 · 원본 톤 맞춤 · 조명 다시 입히기 LoRA. 깔린 것만 자동으로 씁니다.</li>'
    +   '<li><b>2_start_OHU_comfyui.bat</b> — ComfyUI·문지기·터널을 함께 켜고 비밀 키가 붙은 주소(<b>/k/키</b>)를 콘솔에 크게 보여 줍니다. 그 주소를 그대로 위 칸에 넣고 [저장] → [연결 테스트].</li>'
    + '</ol>'
    + '<ul class="sd-comfy-files">'
    +   [['checkpoint', '체크포인트'], ['controlnetUnion', 'ControlNet Union ProMax'], ['depthAnything', 'Depth Anything V2'],
          ['oneFormer', 'OneFormer ADE20K'], ['ipadapter', 'IP-Adapter'], ['clipVision', 'CLIP Vision'], ['upscaler', '업스케일러 4x']].map(function (k) {
      return '<li><span>' + esc(k[1]) + '</span><b>' + esc(models[k[0]] || '') + '</b></li>';
    }).join('')
    + '</ul>'
    + '<p class="sd-hintline">PC 를 끄면 자동으로 OpenAI 로 이어서 만들 수 있습니다(키가 있을 때). 주소는 서버(Redis 설정)에만 저장됩니다.</p>'
    + '</div>';
}

function sdComfyCardHTML() {
  var st = SAMDO.status || {};
  var saved = (st.comfyui && st.comfyui.url) || '';
  if (!SAMDO.comfy.urlTouched) SAMDO.comfy.url = saved;
  var val = SAMDO.comfy.url || '';
  var busy = SAMDO.comfy.busy || SAMDO.comfy.saving;
  return '<section class="sd-card sd-comfy" data-comfy="1">'
    + '<div class="sd-ch"><b>ComfyUI 엔진</b>' + sdComfyChip()
    +   '<button type="button" class="sd-link" data-sdact="comfy-guide">' + (SAMDO.comfy.guide ? '설치 안내 닫기' : 'PC 설치 안내') + '</button></div>'
    + '<div class="sd-comfy-row">'
    +   '<label class="sd-field"><span>ComfyUI 서버 주소</span>'
    +   '<input type="url" inputmode="url" autocomplete="off" spellcheck="false" data-sdinput="comfy-url" value="' + esc(val) + '" placeholder="https://xxxx.trycloudflare.com/k/비밀키"></label>'
    +   '<button type="button" class="btn' + (val && val !== saved ? ' primary' : '') + ' sm" data-sdact="comfy-save"' + (busy ? ' disabled' : '') + '>' + (SAMDO.comfy.saving ? '저장 중…' : '저장') + '</button>'
    +   '<button type="button" class="btn sm" data-sdact="comfy-test"' + (busy ? ' disabled' : '') + '>' + (SAMDO.comfy.busy ? '확인 중…' : '연결 테스트') + '</button>'
    + '</div>'
    + (val && saved && val !== saved ? '<p class="sd-hintline">저장된 주소와 다릅니다 — [저장]을 눌러야 렌더링에 쓰입니다.</p>' : '')
    + sdComfyEngineHTML()
    + sdComfyResultHTML()
    + sdComfyGuideHTML()
    + '</section>';
}

/* v40.83 — 렌더링 엔진(자동 · 고화질 Qwen · 일반화질 SDXL) + 공간 사진 자동 인식 안내 · 이름 v40.84 */
function sdComfyEngineHTML() {
  var c = (SAMDO.status || {}).comfyui || {};
  var cur = c.engine || 'auto';
  var labels = c.engines || { auto: '자동(설치된 최고 엔진)', qwen: '고화질 (Qwen)', sdxl: '일반화질 (SDXL)' };
  var opts = ['auto', 'qwen', 'sdxl'].map(function (k) {
    return '<option value="' + k + '"' + (cur === k ? ' selected' : '') + '>' + esc(labels[k] || k) + '</option>';
  }).join('');
  var scene = c.sceneAnalysis === false ? '사진 자동 인식 꺼짐'
    : (c.sceneReady ? '사진 자동 인식 켜짐 — 렌더링 전에 공간·시점·물체·도면 표시를 먼저 읽습니다'
      : '사진 자동 인식은 서버에 Gemini 또는 OpenAI 키가 있어야 동작합니다');
  return '<div class="sd-comfy-row sd-comfy-engine">'
    + '<label class="sd-field"><span>렌더링 엔진</span><select data-sdinput="comfy-engine"' + (SAMDO.comfy.saving ? ' disabled' : '') + '>' + opts + '</select></label>'
    + '</div>'
    + '<p class="sd-hintline">' + esc(scene) + '</p>';
}

async function sdComfyEngineSave(value) {
  SAMDO.comfy.saving = true;
  renderSamdoView(document.getElementById('view'));
  try {
    var r = await sdApi('POST', '/config', { comfyEngine: value }, 20000);
    if (!r || !r.ok) toast(sdErrText(r));
    else {
      SAMDO.config = r.config;
      SAMDO.loaded = false;
      await sdLoadStatus(true);
      toast('렌더링 엔진: ' + ((((SAMDO.status || {}).comfyui || {}).engines || {})[value] || value));
    }
  } catch (e) { toast('엔진 설정을 저장하지 못했습니다'); }
  SAMDO.comfy.saving = false;
  if (sdOn()) renderSamdoView(document.getElementById('view'));
}

async function sdComfySave() {
  var url = String(SAMDO.comfy.url || '').trim();
  SAMDO.comfy.saving = true;
  SAMDO.comfy.error = '';
  renderSamdoView(document.getElementById('view'));
  try {
    var r = await sdApi('POST', '/config', { comfyuiUrl: url }, 20000);
    if (!r || !r.ok) { SAMDO.comfy.error = sdErrText(r); }
    else {
      SAMDO.config = r.config;
      SAMDO.comfy.urlTouched = false;
      SAMDO.loaded = false;
      await sdLoadStatus(true);
      SAMDO.comfy.url = ((SAMDO.status || {}).comfyui || {}).url || '';
      toast(url ? 'ComfyUI 주소를 저장했습니다' : 'ComfyUI 주소를 지웠습니다');
    }
  } catch (e) {
    SAMDO.comfy.error = '주소를 저장하지 못했습니다. 연결을 확인해 주세요.';
  }
  SAMDO.comfy.saving = false;
  if (sdOn()) renderSamdoView(document.getElementById('view'));
}

async function sdComfyTest() {
  if (SAMDO.comfy.busy) return;
  var typed = String(SAMDO.comfy.url || '').trim();
  SAMDO.comfy.busy = true;
  SAMDO.comfy.error = '';
  SAMDO.comfy.result = null;
  renderSamdoView(document.getElementById('view'));
  try {
    var r = await sdApi('POST', '/comfy_test', typed ? { url: typed } : {}, 45000);
    if (!r) { SAMDO.comfy.error = '서버 응답을 읽지 못했습니다.'; }
    else {
      SAMDO.comfy.result = r;
      if (r.savedNow) SAMDO.comfy.urlTouched = false;
      if (r.online === true && r.ready) toast('ComfyUI 연결됨 — ' + ((r.gpu || {}).name || 'GPU') + ' 에서 바로 렌더링합니다');
      else if (r.online === true) toast('ComfyUI 는 켜져 있지만 설치가 더 필요합니다');
      else toast('ComfyUI 에 연결하지 못했습니다', null, 4200);
    }
  } catch (e) {
    SAMDO.comfy.error = '연결 테스트를 하지 못했습니다 — ' + String((e && e.message) || e);
  }
  SAMDO.comfy.busy = false;
  if (sdOn()) renderSamdoView(document.getElementById('view'));
}

async function sdComfyEnable() {
  var r = await sdApi('POST', '/config', { enabled: true }, 20000);
  if (!r || !r.ok) { toast(sdErrText(r)); return; }
  SAMDO.config = r.config;
  SAMDO.loaded = false;
  await sdLoadStatus(true);
  toast('이미지 렌더링을 켰습니다');
  if (sdOn()) renderSamdoView(document.getElementById('view'));
}

function sdStartHTML() {
  var st = SAMDO.status || {};
  var comfyCard = sdComfyCardHTML();
  if (!st.enabled) {
    /* v40.79 — 꺼져 있어도 ComfyUI 연결·테스트는 그 자리에서 할 수 있게 둔다(다시 켜는 곳이 여기다). */
    return '<div class="sd-start">' + comfyCard
      + '<section class="sd-card sd-empty"><b>이미지 렌더링이 꺼져 있습니다</b>'
      + '<p>위 ComfyUI 연결은 그대로 확인할 수 있습니다. 렌더링을 다시 켜면 공정표·마감재·정산은 평소대로입니다.</p>'
      + '<button type="button" class="btn primary" data-sdact="comfy-enable">이미지 렌더링 켜기</button></section></div>';
  }
  var keyWarn = !st.engineReady
    ? '<div class="sd-note warn"><b>렌더링 엔진이 아직 없습니다</b><span>아래 ComfyUI 칸에 PC 주소를 저장하거나, 서버에 OPENAI_API_KEY 를 넣으면 바로 렌더링됩니다.</span></div>'
    : '';
  /* v40.70 — 버튼을 눌렀을 때 무엇이 막고 있는지 화면에 남긴다(잠깐 사라지는 toast 만 쓰지 않는다). */
  var errBox = SAMDO.startError
    ? '<div class="sd-note bad sd-start-err" role="alert"><b>' + esc(SAMDO.startError.title || '렌더링을 시작할 수 없습니다') + '</b>'
      + '<span>' + esc(SAMDO.startError.text || '') + '</span>'
      + (SAMDO.startError.act
        ? '<button type="button" class="btn sm sd-start-fix" data-sdact="start-fix" data-fix="' + esc(SAMDO.startError.act) + '">' + esc(SAMDO.startError.actLabel || '고치기') + '</button>'
        : '')
      + '</div>'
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
    + errBox
    + comfyCard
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
    + sdViewLightHTML()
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
    var cInfo = job.comfy || {};
    var cLine = sdmAreaLine(cInfo.materials);
    compare = '<section class="sd-card">'
      + '<div class="sd-ch"><b>원본 · 결과</b><span>' + (job.resultWidth ? job.resultWidth + '×' + job.resultHeight : '') + '</span></div>'
      + '<div class="sd-compare">'
      +   '<figure class="sd-fig"><div class="sd-ph" data-sdimg data-job="' + esc(job.id) + '" data-file="' + esc(job.sourceFileId) + '" data-alt="원본"><span>원본</span></div><figcaption>원본</figcaption></figure>'
      +   '<figure class="sd-fig"><div class="sd-ph" data-sdimg data-job="' + esc(job.id) + '" data-file="' + esc(job.resultFileId) + '" data-alt="결과"><span>결과</span></div><figcaption>AI 렌더링 결과</figcaption></figure>'
      + '</div>'
      + ((cLine || cInfo.modeLabel) ? '<div class="sd-areas">'
        + (cInfo.modeLabel ? '<em class="sd-chip mute">' + esc(cInfo.modeLabel) + '</em>' : '')
        + (cLine ? '<p><b>자재가 들어간 자리</b><span>' + esc(cLine) + '</span></p>' : '') + '</div>' : '')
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
    +   '<div class="sd-toggle"><label><input type="checkbox" data-sdinput="cfg-enabled"' + (cfg.enabled ? ' checked' : '') + '><span>이미지 렌더링 사용</span></label>'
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
    +       [['auto', '자동 (ComfyUI → OpenAI)'], ['comfyui', 'ComfyUI (내 PC)'], ['openai', 'OpenAI'], ['gemini', 'Gemini']].map(function (p) {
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
    /* v40.70 — PC 사이드바 `이미지 렌더링 > 렌더링 시작`은 화면 밖에서도 눌린다.
       예전에는 state.tab==='samdo' 일 때만 반응해서, 다른 화면에서 누르면 아무 일도 없었다(대표 지시 #41619). */
    if (!(state.canEdit && !PARTNER_MODE && !CLIENT_MODE)) return;
    var act = el.getAttribute('data-sdact') || '';
    if (!sdOn() && act !== 'sub') return;
    if (act === 'start-fix') {
      var fix = el.getAttribute('data-fix') || '';
      if (fix === 'file') sdPickOpen();
      else if (fix === 'settings') { SAMDO.sub = 'settings'; renderSamdoView(document.getElementById('view')); }
      else {
        var se = document.querySelector('[data-sdinput="site"]');
        if (se) { try { se.focus(); se.scrollIntoView({ block: 'center' }); } catch (er) {} }
      }
      return;
    }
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
      SAMDO.startError = null;
      var input = document.querySelector('[data-sdinput="file"]');
      if (input) input.value = '';
      renderSamdoView(document.getElementById('view'));
      return;
    }
    if (act === 'pick-file') { sdPickOpen(); return; }
    if (act === 'comfy-save') { sdComfySave(); return; }
    if (act === 'comfy-test') { sdComfyTest(); return; }
    if (act === 'comfy-guide') { SAMDO.comfy.guide = !SAMDO.comfy.guide; renderSamdoView(document.getElementById('view')); return; }
    if (act === 'comfy-enable') { sdComfyEnable(); return; }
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
    if (kind === 'site') { SAMDO.siteId = t.value; SAMDO.startError = null; return; }
    if (kind === 'comfy-url') { SAMDO.comfy.url = t.value; SAMDO.comfy.urlTouched = true; return; }
    if (kind === 'comfy-engine') { sdComfyEngineSave(t.value); return; }
    if (kind === 'engine') { SAMDO.engineVersion = t.value; return; }
    /* v40.85 — 각도·조명 */
    if (kind === 'view-angle') { SAMDO.viewAngle = t.value; return; }
    if (kind === 'light-preset') {
      SAMDO.lightTempK = Number(t.value) || 3500;
      var slider = document.querySelector('[data-sdinput="light-temp"]');
      if (slider) slider.value = String(SAMDO.lightTempK);
      var lab = document.querySelector('[data-sdval="light-temp"]');
      if (lab) lab.textContent = SAMDO.lightTempK + 'K';
      return;
    }
    if (kind === 'downlight') { SAMDO.downlight = !!t.checked; return; }
    /* v40.89 — 카메라 후처리 */
    if (kind === 'camera-finish') { SAMDO.cameraFinish = !!t.checked; return; }
    if (kind === 'relight') { SAMDO.relight = !!t.checked; return; }
    if (kind === 'camera-level') { SAMDO.cameraFinishLevel = ['low', 'medium', 'high'].indexOf(t.value) >= 0 ? t.value : 'low'; return; }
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
    /* 주소 칸은 입력하는 동안 저장하지 않는다 — 저장 버튼과 헷갈리지 않게 값만 들고 있는다. */
    if (kind === 'comfy-url') { SAMDO.comfy.url = t.value; SAMDO.comfy.urlTouched = true; }
    /* v40.85 — 조명 슬라이더는 움직이는 동안 값만 갱신한다(화면 전체를 다시 그리지 않는다) */
    if (kind === 'light-temp') {
      SAMDO.lightTempK = Number(t.value) || 3500;
      var lab2 = document.querySelector('[data-sdval="light-temp"]');
      if (lab2) lab2.textContent = SAMDO.lightTempK + 'K';
    }
    if (kind === 'light-bright') {
      SAMDO.lightBrightness = Number(t.value) || 1;
      var lab3 = document.querySelector('[data-sdval="light-bright"]');
      if (lab3) lab3.textContent = Number(SAMDO.lightBrightness).toFixed(2);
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
    SAMDO.startError = null;
  } catch (e) {
    toast('원본을 올리지 못했어요. 잠시 뒤 다시 시도해 주세요.');
  }
  SAMDO.uploading = false;
  if (sdOn()) renderSamdoView(document.getElementById('view'));
}

/* ---------- 시작 ---------- */

/* v40.70 — 시작을 막는 이유를 한 곳에서 만든다. 버튼을 누르면 이 이유를 화면에 남기고,
   고칠 수 있는 자리(원본 고르기 · 현장 고르기 · 엔진 설정)로 바로 데려간다. */
function sdStartProblem() {
  var st = SAMDO.status || {};
  if (st.enabled === false) {
    return { code: 'disabled', title: '이미지 렌더링이 꺼져 있습니다', text: '엔진 설정에서 모듈을 켜면 바로 렌더링할 수 있습니다. 꺼져 있는 동안에도 공정표·마감재·정산은 평소대로 동작합니다.', act: 'settings', actLabel: '엔진 설정 열기' };
  }
  if (!SAMDO.siteId) {
    return { code: 'site', title: '현장을 먼저 골라 주세요', text: '작업 이력이 현장에 쌓입니다. 위 1번 칸에서 현장을 고르면 이어서 진행됩니다.', act: 'site', actLabel: '현장 고르기' };
  }
  if (!SAMDO.source) {
    return { code: 'source', title: '원본 이미지가 없습니다', text: '공간 사진이나 스케치업 화면을 먼저 등록해 주세요. JPG · PNG · WEBP, 3MB 이하이면 됩니다.', act: 'file', actLabel: '원본 이미지 고르기' };
  }
  if (!st.engineReady) {
    return { code: 'key', title: '렌더링 엔진이 아직 없습니다', text: '아래 ComfyUI 칸에 PC 주소를 저장하거나, 서버에 OPENAI_API_KEY 를 넣으면 바로 렌더링됩니다.', act: 'settings', actLabel: '엔진 설정 열기' };
  }
  return null;
}

function sdPickOpen() {
  var input = document.querySelector('[data-sdinput="file"]');
  if (input) { try { input.click(); } catch (e) {} return true; }
  return false;
}

async function sdStart() {
  if (SAMDO.starting) return;
  var problem = sdStartProblem();
  if (problem) {
    SAMDO.startError = problem;
    if (sdOn()) renderSamdoView(document.getElementById('view'));
    if (problem.act === 'file') setTimeout(function () { sdPickOpen(); }, 60);
    return;
  }
  SAMDO.startError = null;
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
      /* v40.85 — 각도·조명 · v40.89 — 카메라 후처리 */
      viewAngle: SAMDO.viewAngle || 'top',
      lightTempK: Number(SAMDO.lightTempK) || 3500,
      lightBrightness: Number(SAMDO.lightBrightness) || 1,
      downlight: SAMDO.downlight !== false,
      cameraFinish: SAMDO.cameraFinish !== false,
      cameraFinishLevel: ['low', 'medium', 'high'].indexOf(SAMDO.cameraFinishLevel) >= 0 ? SAMDO.cameraFinishLevel : 'low',
      /* v41.12 — 조명 다시 입히기 */
      relight: SAMDO.relight === true,
      engineVersion: SAMDO.engineVersion || st0().engineVersion,
      idempotencyKey: idem
    });
    if (!r || !r.ok) {
      SAMDO.starting = false;
      SAMDO.startError = {
        code: r && r.code ? r.code : 'failed',
        title: '렌더링 작업을 만들지 못했습니다',
        text: sdErrText(r) + (r && r.code === 'SAMDO_KEY_MISSING' ? ' — 엔진 설정에서 키 상태를 확인해 주세요.' : ''),
        act: (r && r.code === 'SAMDO_KEY_MISSING') ? 'settings' : '',
        actLabel: (r && r.code === 'SAMDO_KEY_MISSING') ? '엔진 설정 열기' : ''
      };
      if (sdOn()) renderSamdoView(document.getElementById('view'));
      return;
    }
    SAMDO.jobId = r.job.id;
    SAMDO.job = r.job;
    SAMDO.sub = 'progress';
    SAMDO.source = null;
    SAMDO.starting = false;
    SAMDO.fields = {};
    renderSamdoView(document.getElementById('view'));
    window.scrollTo({ top: 0 });
    sdRunChain(r.job.id);
  } catch (e) {
    SAMDO.starting = false;
    SAMDO.startError = { code: 'network', title: '서버에 연결하지 못했습니다', text: '연결을 확인하고 다시 시도해 주세요. 작업은 만들어지지 않았습니다.', act: '', actLabel: '' };
    if (sdOn()) renderSamdoView(document.getElementById('view'));
  }
}

function st0() { return SAMDO.status || {}; }

/*
 * ComfyUI 작업은 /prompt 를 받은 뒤 대표님 PC 가 그린다 — 결과는 서버의 /comfy_status 로 받아온다.
 * 화면은 2초 간격으로 물어보고, 끝나면(완료·실패·취소) 돌아온다. Vercel 함수는 매번 짧게 끝난다.
 */
async function sdComfyWait(jobId) {
  var until = Date.now() + 16 * 60 * 1000;
  while (Date.now() < until) {
    await new Promise(function (r) { setTimeout(r, 2000); });
    var r2 = null;
    try { r2 = await sdApi('POST', '/comfy_status', { jobId: jobId }, 30000); } catch (e) { continue; }
    if (!r2) continue;
    if (r2.job) sdSetJob(r2.job);
    if (r2.state === 'done' || r2.state === 'cancelled') return r2;
    if (r2.ok === false) return r2;
  }
  return { ok: false, state: 'timeout', error: 'ComfyUI 응답이 너무 오래 걸립니다. PC 의 ComfyUI 창을 확인해 주세요.' };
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
    /* v40.79 — ComfyUI 는 결과가 바로 오지 않는다(대표님 PC 가 그림). 끝날 때까지 폴링한다. */
    if (run.next === 'comfy_poll') {
      var cw = await sdComfyWait(jobId);
      if (!cw || cw.state !== 'done') { sdRefreshJob(jobId); return; }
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

/* ============================================================
   v40.70 — 고객제안서 · 공간별 [메테리얼 적용하기]
   대표 지시 #41496 · #41507
     · 고객제안서·마감재 리스트의 공간마다 버튼 하나. 누르면 그 공간에 고른 마감재를
       SAMDO 작업 지시(material)로 자동 조립해 원본 사진을 실사 이미지로 바꾼다.
     · 원본 사진은 덮어쓰지 않는다 — 새 사진을 만들어 제안서 이미지 자리에 넣고,
       되돌리면 처음 사진으로 돌아간다.
     · 마감재를 바꾸면 그 공간의 버튼이 `자재 변경됨 · 재적용` 으로 바로 바뀐다.
       `자재 변경 시 자동 실사화` 를 켜 두면 1.5초 뒤 한 번만 다시 만든다(비용 보호).
   화면은 관리자 편집 모드에서만 보이고, 고객·시공자 링크에는 아무것도 그리지 않는다.
   ============================================================ */

var SDM = {
  open: false, siteId: '', spaceKey: '', spaceKo: '', stage: '', error: '', errorCode: '',
  jobId: '', job: null, list: [], hash: '', photoSrc: '', resultSrc: '', applied: false,
  busy: false, poll: null, timer: 0, upCache: {}, noticeAt: 0, bound: false, auto: false
};

function sdmAllow() {
  try { return !!(state.canEdit && !PARTNER_MODE && !CLIENT_MODE); } catch (e) { return false; }
}
function sdmSite() {
  try { return currentSite(); } catch (e) { return null; }
}
function sdmSpaceOf(site, key) {
  if (!site) return null;
  var list = spacesOf(proposalOf(site));
  for (var i = 0; i < list.length; i++) if (list[i].key === key) return list[i];
  return null;
}
function sdmLabelOf(lay, item) {
  for (var i = 0; i < (lay || []).length; i++) if (lay[i] && lay[i].k === item) return String(lay[i].label || item);
  return String(item || '');
}
function sdmIsProduct(lay, item) {
  for (var i = 0; i < (lay || []).length; i++) if (lay[i] && lay[i].k === item) return lay[i].kind === 'product';
  return false;
}
function sdmColorText(v) {
  if (!v) return '';
  var c = String(v.color || '').trim();
  if (!c) return String(v.colorName || '');
  if (/^#[0-9a-fA-F]{3,8}$/.test(c)) return String(v.colorName || '');
  return c;
}
/* 마감재가 실제로 붙는 면 — 프롬프트의 `targets` 로 쓴다. */
function sdmSurfaceOf(v, label) {
  var t = [v && v.category, v && v.categoryLabel, label].filter(Boolean).join(' ');
  if (/wallpaper|벽지|도배|실크|합지/.test(t)) return '벽과 천장';
  if (/flooring|마루|강마루|원목|바닥/.test(t)) return '바닥';
  if (/tile|타일|줄눈/.test(t)) return '벽·바닥 타일 면';
  if (/furniture_door|가구도어|문짝|도어/.test(t)) return '가구 문짝과 서랍 앞면';
  if (/film|필름|시트|래핑/.test(t)) return '필름을 입히는 면';
  if (/molding|몰딩|걸레받이|데코/.test(t)) return '몰딩·걸레받이';
  if (/counter|상판/.test(t)) return '상판';
  if (/glass|유리|거울/.test(t)) return '유리·거울 면';
  if (/window|창호/.test(t)) return '창호';
  return '해당 마감면';
}
/* 그 공간에 지금 골라 둔 마감재(palette) 목록 — 제품(가전·조명)은 구조 보존 대상이라 뺀다. */
function sdmMaterials(site, key) {
  var out = [];
  if (!site || !key) return out;
  var p = proposalOf(site);
  var lay = (p.layout && Array.isArray(p.layout[key])) ? p.layout[key] : [];
  var order = {};
  lay.forEach(function (x, i) { if (x && x.k) order[x.k] = i; });
  var rows = [];
  Object.keys(p.slots || {}).forEach(function (full) {
    if (full.indexOf(key + '.') !== 0) return;
    var v = p.slots[full];
    if (!v || typeof v !== 'object') return;
    if (v.status === 'todo') return;
    if (!(v.brand || v.name || v.model || v.spec || v.materialId)) return;
    var item = full.slice(key.length + 1);
    if (sdmIsProduct(lay, item)) return;
    rows.push({ item: item, label: sdmLabelOf(lay, item), v: v });
  });
  rows.sort(function (a, b) {
    var ia = order[a.item] == null ? 999 : order[a.item];
    var ib = order[b.item] == null ? 999 : order[b.item];
    return ia - ib;
  });
  rows.forEach(function (r) {
    var v = r.v;
    out.push({
      item: r.item, label: r.label,
      category: String(v.categoryLabel || v.category || ''),
      brand: String(v.brand || ''), name: String(v.name || ''),
      model: String(v.model || ''), spec: String(v.spec || ''),
      color: sdmColorText(v),
      surface: sdmSurfaceOf(v, r.label),
      /* v40.79 — 이 자재 사진을 ComfyUI IP-Adapter 로 넘긴다(있을 때만). */
      image: String(v.image || '')
    });
  });
  var man = (p.manual && Array.isArray(p.manual[key])) ? p.manual[key] : [];
  man.forEach(function (m) {
    if (!m || m.status === 'todo') return;
    if (!(m.brand || m.name || m.model || m.spec || m.label)) return;
    out.push({
      item: String(m.id || ''), label: String(m.label || '직접 입력'), category: '직접 입력',
      brand: String(m.brand || ''), name: String(m.name || ''), model: String(m.model || ''),
      spec: String(m.spec || ''), color: String(m.color || ''), surface: '해당 마감면',
      image: String(m.image || '')
    });
  });
  return out;
}
function sdmMatHash(list) {
  var s = (list || []).map(function (x) {
    return [x.label, x.category, x.brand, x.name, x.model, x.color, x.spec].join('|');
  }).join('\n');
  var h = 5381;
  for (var i = 0; i < s.length; i++) h = (((h * 33) ^ s.charCodeAt(i)) >>> 0);
  return h.toString(36);
}
function sdmMaterialPayload(list) {
  var images = [];
  var meta = [];
  (list || []).forEach(function (x) {
    if (!x || !x.image) return;
    var src = '';
    try { src = (typeof matImageSrc === 'function') ? matImageSrc(x.image) : ''; } catch (e) { src = ''; }
    if (!src) return;
    if (/^data:image\/(jpeg|png|webp);base64,/.test(src)) { if (src.length > 500000) return; }
    else if (!/^https?:\/\//i.test(src) && !/^\/api\/photo\?id=/.test(src)) return;
    images.push(src);
    meta.push({
      title: [x.brand, x.name || x.model].filter(Boolean).join(' '),
      label: String(x.label || ''),
      category: String(x.category || ''),
      region: ''
    });
  });
  return { images: images.slice(0, 6), meta: meta.slice(0, 6) };
}
function sdmState(site, key) {
  var list = sdmMaterials(site, key);
  var p = site ? proposalOf(site) : null;
  var rec = (p && p.render && p.render[key]) ? p.render[key] : null;
  var hash = sdmMatHash(list);
  return {
    list: list, hash: hash, rec: rec,
    applied: !!rec,
    stale: !!(rec && rec.hash && rec.hash !== hash)
  };
}
function sdmClip(s, max) {
  var t = String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
  if (t.length <= max) return t;
  return t.slice(0, Math.max(1, max - 1)).replace(/[ ,·:;]+$/, '') + '…';
}
function sdmUniq(arr) {
  var seen = {}, out = [];
  (arr || []).forEach(function (v) {
    var s = String(v || '').trim();
    if (!s || seen[s]) return;
    seen[s] = 1; out.push(s);
  });
  return out;
}
function sdmFields(site, sp, list) {
  var mats = (list || []).map(function (x) {
    var title = [x.brand, x.name || x.model].filter(Boolean).join(' ');
    var detail = [x.name && x.model ? x.model : '', x.color, x.spec].filter(Boolean).join(', ');
    return x.label + ': ' + (title || x.spec || x.model || x.label) + (detail ? ' (' + detail + ')' : '');
  });
  var surfaces = sdmUniq((list || []).map(function (x) { return x.surface; }));
  var brands = sdmUniq((list || []).map(function (x) { return x.brand; }));
  var colors = sdmUniq((list || []).map(function (x) { return x.color; }));
  return {
    space: String(sp && sp.ko || ''),
    materials: sdmClip(mats.join(' · '), 400),
    brand: sdmClip(brands.join(' / '), 80),
    color: sdmClip(colors.join(' / '), 120),
    targets: sdmClip((sp && sp.ko ? sp.ko + ' 공간에서 ' : '') + surfaces.join(' · ')
      + ' — 이 면에만 고른 마감재를 입히고 경계·줄무늬·분할은 원본 그대로 둔다', 300),
    keepOut: '가구 배치와 문짝·서랍 개수, 창호·문 위치, 콘센트·스위치·조명·수전 위치, 벽·천장·바닥 구조와 카메라 구도',
    extra: sdmClip(mats.join(' / ') + '. 질감·광택·색을 실제 제품 사진처럼 표현하고, 고르지 않은 면은 원래 마감 그대로 둔다.', 600)
  };
}
function sdmPhotoSrc(site, key) {
  try {
    var p = proposalOf(site);
    var id = p.images ? p.images[key] : '';
    return id ? matImageSrc(id) : '';
  } catch (e) { return ''; }
}

/* ---------- 화면에 붙는 버튼 ---------- */

function sdmCardBtnHTML(site, sp) {
  if (!sdmAllow() || !site || !sp || sp.key === 'common') return '';
  var st = sdmState(site, sp.key);
  if (!st.list.length && !st.applied) {
    return '<button type="button" class="fx-spc-mat is-empty" data-act="sd-mat" data-space="' + esc(sp.key) + '">메테리얼 적용하기</button>';
  }
  var cls = 'fx-spc-mat' + (st.stale ? ' is-stale' : (st.applied ? ' is-done' : ''));
  var label = st.stale ? '자재 변경됨 · 재적용' : (st.applied ? '메테리얼 적용됨 · 다시' : '메테리얼 적용하기');
  return '<button type="button" class="' + cls + '" data-act="sd-mat" data-space="' + esc(sp.key) + '">' + label + '</button>';
}
function sdmHeroBtnHTML(site, sp) {
  if (!sdmAllow() || !site || !sp || sp.key === 'common') return '';
  var st = sdmState(site, sp.key);
  var cls = 'sdm-hero-btn' + (st.stale ? ' is-stale' : (st.rec ? ' is-done' : ''));
  var label = st.stale ? '자재 변경됨 · 재적용' : (st.rec ? '메테리얼 적용됨 · 다시' : '메테리얼 적용');
  return '<button type="button" class="' + cls + '" data-act="sd-mat" data-space="' + esc(sp.key) + '">' + label + '</button>';
}
function sdmStaleNoteHTML(site, sp) {
  if (!sdmAllow() || !site || !sp) return '';
  var st = sdmState(site, sp.key);
  if (!st.stale) return '';
  return '<span class="sdm-stale-note">마감재가 바뀌었습니다 — <b>재적용</b>하면 제안서 사진이 새 자재로 바뀝니다.</span>';
}
/* ---------- 상태 바뀜 → 자동 실사화 ---------- */

function sdmAfterSave(site) {
  try {
    if (!site || !sdmAllow()) return;
    var p = proposalOf(site);
    if (!p || !p.renderAuto) return;
    var keys = [];
    spacesOf(p).forEach(function (sp) {
      var st = sdmState(site, sp.key);
      if (st.rec && st.stale) keys.push(sp.key);
    });
    if (!keys.length) return;
    clearTimeout(SDM.timer);
    SDM.timer = setTimeout(function () { sdmAutoFire(keys); }, 1500);
  } catch (e) {}
}
async function sdmAutoFire(keys) {
  if (!sdmAllow() || SDM.busy) return;
  if (!SAMDO.loaded) { try { await sdLoadStatus(true); } catch (e) {} }
  var st = SAMDO.status || {};
  if (st.enabled === false || !st.keyReady) {
    var now = Date.now();
    if (now - SDM.noticeAt > 600000) {
      SDM.noticeAt = now;
      toast('이미지 렌더링 키가 없어 자동 실사화를 건너뛰었습니다. 엔진 설정에서 키를 넣어 주세요.', {
        label: '엔진 설정',
        fn: function () { state.tab = 'samdo'; SAMDO.sub = 'settings'; render(); }
      }, 5200);
    }
    return;
  }
  for (var i = 0; i < keys.length; i++) {
    if (SDM.busy) break;
    await sdmExecute(keys[i], { auto: true });
  }
}

/* ---------- 창 ---------- */

function sdmEnsure() {
  if (typeof document === 'undefined') return null;
  var ov = document.getElementById('sdMatOverlay');
  if (ov) return ov;
  ov = document.createElement('div');
  ov.id = 'sdMatOverlay';
  ov.className = 'sdm-ov';
  ov.hidden = true;
  document.body.appendChild(ov);
  ov.addEventListener('click', function (e) {
    var t = e.target;
    if (t === ov) { sdmClose(); return; }
    var el = t && t.closest ? t.closest('[data-sdmat]') : null;
    if (!el) return;
    var act = el.getAttribute('data-sdmat') || '';
    if (act === 'close') sdmClose();
    else if (act === 'run') sdmExecute(SDM.spaceKey, {});
    else if (act === 'run-full') sdmExecute(SDM.spaceKey, { forceFull: true });
    else if (act === 'apply') sdmApply(false);
    else if (act === 'revert') sdmRevert();
    else if (act === 'photo') { sdmClose(); if (typeof openProposalImageSheet === 'function') openProposalImageSheet(SDM.spaceKey); }
    else if (act === 'settings') { sdmClose(); state.tab = 'samdo'; SAMDO.sub = 'settings'; render(); }
    else if (act === 'cancel') sdmCancel();
  });
  if (!SDM.bound && typeof document !== 'undefined') {
    SDM.bound = true;
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && SDM.open) sdmClose();
    });
  }
  return ov;
}
function sdmOpen(key) {
  if (!sdmAllow()) return;
  var site = sdmSite();
  var sp = sdmSpaceOf(site, key);
  if (!site || !sp) return;
  var st = sdmState(site, key);
  SDM.open = true;
  SDM.siteId = site.id;
  SDM.spaceKey = key;
  SDM.spaceKo = sp.ko;
  SDM.stage = '';
  SDM.error = '';
  SDM.errorCode = '';
  SDM.job = null;
  SDM.jobId = '';
  SDM.resultSrc = ''; SDM.structureScore = null; SDM._structFor = '';
  SDM.applied = !!st.rec;
  SDM.list = st.list;
  SDM.hash = st.hash;
  SDM.photoSrc = sdmPhotoSrc(site, key);
  var last = st.rec;
  if (last && last.jobId && last.resultFileId) {
    SDM.jobId = last.jobId;
    sdBlobUrl(last.jobId, last.resultFileId).then(function (u) {
      if (u && SDM.open && SDM.spaceKey === key) { SDM.resultSrc = u; sdmPaint(); }
    });
  }
  var ov = sdmEnsure();
  if (ov) { ov.hidden = false; document.body.classList.add('modal-open'); }
  sdmPaint();
}
function sdmClose() {
  var ov = document.getElementById('sdMatOverlay');
  if (ov) ov.hidden = true;
  SDM.open = false;
  sdmPollStop();
  if (typeof isModalClosed === 'function' ? isModalClosed() : !document.querySelector('.overlay:not([hidden]), .pv-overlay:not([hidden]), .sheetwrap:not([hidden])')) {
    document.body.classList.remove('modal-open');
  }
}
function sdmPaintIfOpen() { if (SDM.open) sdmPaint(); }

/* v40.81 — 어느 자재가 어느 영역에 들어갔는지: `바닥 ← 오크 강마루 · 벽 ← 실크벽지` */
var SD_REGION_LABEL = { floor: '바닥', wall: '벽', ceiling: '천장', cabinet: '가구·수납', door: '문', counter: '상판', curtain: '커튼' };
function sdmAreaLine(materials) {
  var list = Array.isArray(materials) ? materials : [];
  var parts = [];
  list.forEach(function (m) {
    if (!m) return;
    var label = m.region ? (SD_REGION_LABEL[m.region] || m.region) : '전체';
    if (parts.indexOf(label) >= 0) return;
    var names = list.filter(function (x) {
      var l = x && x.region ? (SD_REGION_LABEL[x.region] || x.region) : '전체';
      return l === label;
    }).map(function (x) { return String(x.name || '자재'); });
    parts.push(label + ' ← ' + names.join(', '));
  });
  return parts.join(' · ');
}
/* v40.87 — 이번 렌더에 실제로 들어간 각도·조명 적용값 한 줄 */
function sdmAppliedLine(c) {
  if (!c || !c.promptId) return '';
  var bits = [];
  bits.push('각도 ' + (c.viewLabel || '탑뷰'));
  bits.push((c.lightTempK || 3500) + 'K');
  bits.push('밝기 ' + (c.lightBrightness == null ? 1 : c.lightBrightness));
  if (c.downlight !== false) bits.push('다운라이트 반경 ' + (c.downlightRadius == null ? 0.13 : c.downlightRadius));
  if (c.daylightNote) bits.push(String(c.daylightNote));
  if (c.scaleNote) bits.push(String(c.scaleNote));
  /* v40.88 — 기존 조명 추정 · 원본 톤 맞춤 · 마스크 소스 */
  if (c.lightNote) bits.push(String(c.lightNote));
  if (c.toneNote) bits.push(String(c.toneNote));
  if (c.maskSource === 'sam') bits.push('SAM 정밀 경계');
  if (c.maskSource === 'grounded') bits.push('텍스트 검출+SAM2 마스크');
  /* v41.12 — DA3 깊이 · 원본 톤 맞춤 */
  if (c.depthV3) bits.push('깊이 DA3');
  if (c.colorMatch) bits.push('원본 톤 맞춤');
  /* v40.89 — 카메라 후처리 강도 · 3차 미세 디테일 · 후처리 생략 안내 */
  bits.push(c.cameraFinish === false ? '카메라 후처리 끔' : '카메라 후처리 ' + ({ low: '약하게', medium: '보통', high: '강하게' }[c.cameraFinishLevel] || '약하게'));
  if (c.detailPass) bits.push('3차 미세 디테일');
  if (c.finishNote) bits.push(String(c.finishNote));
  return bits.join(' · ');
}
function sdmAreasHTML() {
  var job = SDM.job || {};
  var c = job.comfy || {};
  var line = sdmAreaLine(c.materials);
  /* v40.82 — 자재대로 한 번 더 그린 자리(영역별 인페인팅) */
  var redo = (Array.isArray(c.inpainted) ? c.inpainted : []).map(function (r) { return SD_REGION_LABEL[r] || r; }).join(' · ');
  /* v40.83 — 쓴 엔진 · 사진 자동 인식 결과 */
  var eng = c.engineLabel ? String(c.engineLabel) + (c.variant ? ' · ' + (c.variant === 'fp8' ? 'FP8' : 'GGUF') : '') : '';
  /* v41.2 — 울트라 실사 단계 */
  if (eng && Array.isArray(c.ultraStageLabels) && c.ultraStageLabels.length) eng += ' → ' + c.ultraStageLabels.join(' → ');
  var scene = String(c.sceneLine || '');
  /* v40.87 — 적용값 · 영역 % · 구조 일치율 */
  var applied = sdmAppliedLine(c);
  var cov = String(c.coverageLine || '');
  var struct = (SDM.structureScore == null) ? '' : '구조 일치 ' + SDM.structureScore + '%';
  /* v41.1 — 서버 검수 기록(재시도 전후·경고) · 성능 기록 · 합성 검사 */
  var stRec = c.structure || null;
  if (!struct && stRec && stRec.score != null) struct = '구조 일치 ' + (stRec.afterScore != null ? stRec.afterScore : stRec.score) + '%';
  var structNote = (stRec && stRec.beforeScore != null && stRec.afterScore != null)
    ? '재시도 전 ' + stRec.beforeScore + '% → 후 ' + stRec.afterScore + '%' : '';
  var structWarn = (stRec && stRec.warning) ? String(stRec.warning) : '';
  var perfTxt = '';
  if (c.perf) {
    var pf = [];
    if (c.perf.ms != null) { var secs = Math.round(c.perf.ms / 1000); pf.push('소요 ' + (secs >= 60 ? Math.floor(secs / 60) + '분 ' + (secs % 60) + '초' : secs + '초')); }
    if (c.perf.vramUsedMb != null && c.perf.vramTotalMb) pf.push('VRAM ' + (Math.round(c.perf.vramUsedMb / 102.4) / 10) + '/' + (Math.round(c.perf.vramTotalMb / 102.4) / 10) + 'GB(완료 시점)');
    if (c.perf.gpu) pf.push(String(c.perf.gpu).replace(/^NVIDIA\s+/i, ''));
    perfTxt = pf.join(' · ');
  }
  var guardTxt = String(c.guardLine || c.guardNote || '');
  if (!line && !c.modeLabel && !eng && !scene && !applied && !cov && !struct && !perfTxt && !guardTxt) return '';
  return '<div class="sdm-areas">'
    + (c.modeLabel ? '<em class="sdm-area-mode">' + esc(c.modeLabel) + '</em>' : '')
    + (line ? '<p><b>자재가 들어간 자리</b><span>' + esc(line) + '</span></p>' : '')
    + (redo ? '<p><b>자재대로 다시 그린 자리</b><span>' + esc(redo) + '</span></p>' : '')
    + (eng ? '<p><b>엔진</b><span>' + esc(eng) + '</span></p>' : '')
    + (scene ? '<p><b>사진 자동 인식</b><span>' + esc(scene) + '</span></p>' : '')
    + (applied ? '<p><b>적용값</b><span>' + esc(applied) + '</span></p>' : '')
    + (cov ? '<p><b>영역 비율</b><span>' + esc(cov) + '</span></p>' : '')
    + (struct ? '<p><b>자동 검수</b><span>' + esc(struct) + (structNote ? ' · ' + esc(structNote) : ' (원본과 결과의 윤곽 비교)') + '</span></p>' : '')
    + (structWarn ? '<p><b>구조 경고</b><span style="color:#b3261e">' + esc(structWarn) + '</span></p>' : '')
    + (perfTxt ? '<p><b>성능</b><span>' + esc(perfTxt) + '</span></p>' : '')
    + (guardTxt ? '<p><b>합성 검사</b><span>' + esc(guardTxt) + '</span></p>' : '')
    + '</div>';
}

/*
 * v40.87 — 구조 일치율(브라우저 검수). lib/samdo/structure.js 와 같은 방식:
 * 두 이미지를 작은 캔버스로 줄여 그레이스케일로 만들고, Sobel 엣지 맵의 겹침(Σmin/Σmax)을 잰다.
 * 읽지 못하면 조용히 포기한다 — 검수가 렌더 완료를 막지 않는다.
 */
function sdmGrayOf(src, W, H) {
  return new Promise(function (resolve) {
    var img = new Image();
    img.onload = function () {
      try {
        var w = W || 96;
        var h = H || Math.max(3, Math.round(w * img.naturalHeight / Math.max(1, img.naturalWidth)));
        var cv = document.createElement('canvas');
        cv.width = w; cv.height = h;
        var ctx = cv.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(img, 0, 0, w, h);
        var d = ctx.getImageData(0, 0, w, h).data;
        var g = new Float32Array(w * h);
        for (var i = 0; i < w * h; i++) g[i] = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
        resolve({ g: g, w: w, h: h });
      } catch (e) { resolve(null); }
    };
    img.onerror = function () { resolve(null); };
    img.src = src;
  });
}
function sdmEdgeScore(a, b, w, h) {
  var edge = function (g) {
    var out = new Float32Array(w * h);
    for (var y = 1; y < h - 1; y++) for (var x = 1; x < w - 1; x++) {
      var i = y * w + x;
      var gx = -g[i - w - 1] - 2 * g[i - 1] - g[i + w - 1] + g[i - w + 1] + 2 * g[i + 1] + g[i + w + 1];
      var gy = -g[i - w - 1] - 2 * g[i - w] - g[i - w + 1] + g[i + w - 1] + 2 * g[i + w] + g[i + w + 1];
      out[i] = Math.sqrt(gx * gx + gy * gy);
    }
    return out;
  };
  var ea = edge(a), eb = edge(b), mn = 0, mx = 0;
  for (var i = 0; i < w * h; i++) { mn += Math.min(ea[i], eb[i]); mx += Math.max(ea[i], eb[i]); }
  return mx <= 0 ? 100 : Math.round(mn / mx * 100);
}
/*
 * v40.88 — 원본 톤·기존 조명 샘플링(브라우저). lib/samdo/light-estimate.js 와 같은 방식:
 * 밝은 픽셀의 R/B 비율로 색온도를, 밝기 기울기로 빛 방향을, 평균·분위수로 톤을 잰다.
 * 못 재면 null — 서버는 추정 없이 기존 값으로 렌더한다.
 */
var SDM_KELVIN_ANCHORS = [[0.8, 6500], [1, 6500], [1.15, 5600], [1.3, 4700], [1.5, 3900], [1.75, 3200], [2.05, 2700], [2.4, 2700]];
function sdmKelvinFromRatio(r) {
  if (!isFinite(r) || r <= 0) return null;
  var A = SDM_KELVIN_ANCHORS;
  if (r <= A[0][0]) return A[0][1];
  for (var i = 1; i < A.length; i++) {
    if (r <= A[i][0]) {
      var k = A[i - 1][1] + (A[i][1] - A[i - 1][1]) * ((r - A[i - 1][0]) / (A[i][0] - A[i - 1][0]));
      return Math.round(Math.min(6500, Math.max(2700, k)) / 50) * 50;
    }
  }
  return A[A.length - 1][1];
}
function sdmSampleTone(src) {
  return new Promise(function (resolve) {
    var img = new Image();
    img.onload = function () {
      try {
        var w = 128;
        var h = Math.max(2, Math.round(w * img.naturalHeight / Math.max(1, img.naturalWidth)));
        var cv = document.createElement('canvas');
        cv.width = w; cv.height = h;
        var ctx = cv.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(img, 0, 0, w, h);
        var d = ctx.getImageData(0, 0, w, h).data;
        var n = w * h, hist = new Array(256).fill(0), sum = 0;
        var lum = new Float32Array(n);
        for (var i = 0; i < n; i++) {
          var L = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
          lum[i] = L; sum += L; hist[Math.min(255, Math.round(L))]++;
        }
        var acc = 0, thr = 255;
        for (var v = 255; v >= 0; v--) { acc += hist[v]; if (acc >= n * 0.25) { thr = v; break; } }
        var sr = 0, sb = 0, bc = 0, lf = 0, rt = 0, tp = 0, bt = 0, lc = 0, rc = 0, tc = 0, bcc = 0;
        for (var j = 0; j < n; j++) {
          var x = j % w, y = Math.floor(j / w), L2 = lum[j];
          if (L2 >= thr) { sr += d[j * 4]; sb += d[j * 4 + 2]; bc++; }
          if (x < w / 2) { lf += L2; lc++; } else { rt += L2; rc++; }
          if (y < h / 2) { tp += L2; tc++; } else { bt += L2; bcc++; }
        }
        var avg = sum / n;
        var ratio = bc && sb > 0 ? (sr / bc) / (sb / bc) : 0;
        var gx = avg > 0 ? (rt / Math.max(1, rc) - lf / Math.max(1, lc)) / avg : 0;
        var gy = avg > 0 ? (bt / Math.max(1, bcc) - tp / Math.max(1, tc)) / avg : 0;
        var from = 'even';
        if (Math.max(Math.abs(gx), Math.abs(gy)) >= 0.04) {
          from = Math.abs(gx) >= Math.abs(gy) ? (gx > 0 ? 'right' : 'left') : (gy > 0 ? 'bottom' : 'top');
        }
        var pct = function (p) {
          var a = 0, t = n * p;
          for (var q = 0; q < 256; q++) { a += hist[q]; if (a >= t) return q; }
          return 255;
        };
        resolve({
          kelvin: sdmKelvinFromRatio(ratio),
          direction: from,
          meanLuma: Math.round(avg / 255 * 1000) / 1000,
          contrast: Math.round((pct(0.95) - pct(0.05)) / 255 * 1000) / 1000
        });
      } catch (e) { resolve(null); }
    };
    img.onerror = function () { resolve(null); };
    img.src = src;
  });
}
async function sdmMeasureStructure() {
  var key = SDM.resultSrc;
  if (!key || SDM._structFor === key) return;
  SDM._structFor = key;
  try {
    var a = await sdmGrayOf(SDM.photoSrc, 96);
    if (SDM.resultSrc !== key || !a) return;
    /* 결과는 원본과 같은 격자로 샘플링해 격자를 맞춘다 */
    var b = await sdmGrayOf(SDM.resultSrc, a.w, a.h);
    if (SDM.resultSrc !== key || !b) return;
    SDM.structureScore = sdmEdgeScore(a.g, b.g, a.w, a.h);
    if (SDM.open) sdmPaint();
    /* v41.1 — 서버에 보고한다. 기준 미달이면 서버가 구조 강도를 올려 자동 1회 재시도한다. */
    sdmReportStructure(SDM.structureScore);
  } catch (e) { /* 검수 실패는 조용히 넘긴다 */ }
}

/*
 * v41.1 — 구조 일치율 보고. 결과 파일마다 한 번만 보낸다.
 * 서버가 재시도를 시작하면(retry) 새 결과를 기다리고 검수까지 이어서 진행한다 —
 * 새 결과는 다시 측정·보고되지만 서버는 재시도 결과를 기록만 하고 다시 재시도하지 않는다.
 */
async function sdmReportStructure(score) {
  try {
    var job = SDM.job;
    if (!job || !job.id || !job.resultFileId) return;
    var rid = job.resultFileId;
    if (SDM._structReportedFor === rid) return;
    SDM._structReportedFor = rid;
    var r = await sdApi('POST', '/jobs/' + encodeURIComponent(job.id) + '/structure', { score: score }, 30000);
    if (!r || !r.ok) return;
    if (!r.retry) { await sdmRefresh(); sdmPaintIfOpen(); return; }
    if (r.job) sdmSetJob(r.job);
    SDM.stage = 'running';
    SDM.busy = true;
    sdmPaintIfOpen();
    sdmPollStart();
    var cw = await sdComfyWait(job.id);
    if (cw && cw.state === 'done') {
      var rev = await sdApi('POST', '/jobs/' + encodeURIComponent(job.id) + '/review', {}, 50000);
      if (rev && rev.job) sdmSetJob(rev.job);
      await sdmRefresh();
      var j2 = SDM.job || {};
      if (j2.status === 'completed' && j2.resultFileId) {
        SDM.stage = 'done';
        SDM.structureScore = null;
        SDM._structFor = '';
        try { SDM.resultSrc = await sdBlobUrl(j2.id, j2.resultFileId); } catch (e) {}
      } else {
        SDM.stage = 'failed';
        SDM.error = j2.errorMessage || '구조 자동 재시도 렌더링이 끝나지 않았습니다.';
        SDM.errorCode = j2.errorCode || '';
      }
    } else {
      SDM.stage = 'failed';
      SDM.error = (cw && cw.error) || '구조 자동 재시도 결과를 확인하지 못했습니다.';
    }
    SDM.busy = false;
    sdmPollStop();
    sdmPaintIfOpen();
  } catch (e) { /* 보고 실패는 조용히 — 결과 표시는 그대로 둔다 */ }
}

function sdmChipsHTML() {
  if (!SDM.list.length) {
    return '<div class="sdm-none"><b>선택된 마감재가 없습니다</b><span>마감재 리스트에서 이 공간의 벽지·바닥·타일·필름 등을 먼저 고르면 그 자재가 자동으로 반영됩니다. 자재 없이 사진만 실사화할 수도 있습니다.</span></div>';
  }
  return '<div class="sdm-chips">' + SDM.list.map(function (x) {
    return '<span class="sdm-chip"><em>' + esc(x.label) + '</em><b>' + esc([x.brand, x.name || x.model].filter(Boolean).join(' ') || x.spec || '-') + '</b>'
      + (x.color ? '<i>' + esc(x.color) + '</i>' : '') + '</span>';
  }).join('') + '</div>';
}
function sdmStatusHTML() {
  var st = SDM.stage;
  var job = SDM.job || {};
  var line = '';
  if (st === 'preparing') line = '공간 사진과 마감재를 준비하는 중…';
  else if (st === 'uploading') line = '원본 사진을 올리는 중…';
  else if (st === 'queued') line = '작업을 만드는 중…';
  else if (st === 'running') line = '실사 이미지를 만드는 중… ' + esc(sdStatusLabel(job.status || 'generating'));
  else if (st === 'done') line = '완료 — 결과를 확인하고 제안서 이미지로 적용하세요.';
  else if (st === 'failed') line = '';
  else line = SDM.applied ? '이 공간은 이미 메테리얼이 적용되어 있습니다.' : '준비됨 — 렌더링을 시작하면 원본은 그대로 두고 새 이미지를 만듭니다.';
  var err = '';
  if (st === 'failed' && SDM.error) {
    var help = '다시 시도하거나 엔진 설정에서 키·크레딧을 확인해 주세요.';
    if (SDM.errorCode === 'SAMDO_KEY_MISSING' || /credit|quota|billing|insufficient|결제|크레딧/i.test(SDM.error)) {
      help = 'OpenAI 크레딧이 부족하거나 키가 없습니다. 크레딧을 채운 뒤 다시 시도하면 바로 만들어집니다.';
    } else if (SDM.errorCode === 'SAMDO_DAILY_LIMIT' || SDM.errorCode === 'SAMDO_COST_LIMIT') {
      help = '오늘 작업 한도 또는 월 비용 한도에 닿았습니다. 엔진 설정에서 한도를 올릴 수 있습니다.';
    }
    err = '<div class="sdm-err"><b>렌더링하지 못했습니다' + (SDM.errorCode ? ' · ' + esc(SDM.errorCode) : '') + '</b><span>' + esc(SDM.error) + '</span><span>' + help + '</span></div>';
  }
  var stale = '';
  if (st === '' && SDM.pendingStale) stale = '<div class="sdm-warn">마감재가 바뀌었습니다 — 다시 적용하면 제안서 사진이 새 자재로 바뀝니다.</div>';
  var busy = (st === 'preparing' || st === 'uploading' || st === 'queued' || st === 'running');
  return '<div class="sdm-state' + (st === 'failed' ? ' bad' : '') + (busy ? ' run' : '') + '">'
    + (busy ? '<span class="spinner"></span>' : '')
    + '<b>' + line + '</b>'
    + (job.status === 'completed' && st === 'done' ? '<em class="sdm-ok">' + esc(sdStatusLabel(job.status)) + '</em>' : '')
    + '</div>' + stale + err;
}
function sdmFootHTML() {
  var st = SDM.stage;
  var busy = (st === 'preparing' || st === 'uploading' || st === 'queued' || st === 'running');
  var b = [];
  if (busy) {
    b.push('<button type="button" class="btn sm" data-sdmat="cancel">취소</button>');
  } else if (st === 'done') {
    b.push('<button type="button" class="btn primary" data-sdmat="apply">제안서 이미지로 적용</button>');
    b.push('<button type="button" class="btn sm" data-sdmat="run">다시 렌더링</button>');
  } else if (st === 'failed') {
    b.push('<button type="button" class="btn primary" data-sdmat="run">다시 시도</button>');
    b.push('<button type="button" class="btn sm" data-sdmat="settings">엔진 설정</button>');
  } else {
    if (!SDM.photoSrc) {
      b.push('<button type="button" class="btn primary" data-sdmat="photo">공간 사진 넣기</button>');
    } else if (!SDM.list.length) {
      b.push('<button type="button" class="btn primary" data-sdmat="run-full">일반 공간 실사화로 진행</button>');
      b.push('<button type="button" class="btn sm" data-sdmat="run">그래도 렌더링</button>');
    } else {
      b.push('<button type="button" class="btn primary" data-sdmat="run">메테리얼 렌더링 시작</button>');
    }
  }
  if (SDM.applied && !busy) b.push('<button type="button" class="btn sm ghost" data-sdmat="revert">원본 사진으로 되돌리기</button>');
  b.push('<button type="button" class="btn sm ghost" data-sdmat="close">닫기</button>');
  return '<div class="sdm-f">' + b.join('') + '</div>';
}
function sdmPaint() {
  var ov = sdmEnsure();
  if (!ov) return;
  var st = sdmState(sdmSite(), SDM.spaceKey);
  SDM.pendingStale = !!(st.rec && st.stale);
  if (st.rec && !SDM.applied) SDM.applied = true;
  var photo = SDM.photoSrc
    ? '<img src="' + esc(SDM.photoSrc) + '" alt="원본 공간 사진">'
    : '<span class="sdm-ph-empty">공간 사진 없음</span>';
  var result = SDM.resultSrc
    ? '<img src="' + esc(SDM.resultSrc) + '" alt="메테리얼 적용 결과">'
    : '<span class="sdm-ph-empty">' + (SDM.stage === 'done' ? '결과를 불러오는 중…' : '결과 없음') + '</span>';
  ov.innerHTML = '<div class="sdm" role="dialog" aria-modal="true" aria-label="메테리얼 적용">'
    + '<header class="sdm-h"><div><b>' + esc(SDM.spaceKo || '공간') + ' · 메테리얼 적용</b>'
    +   '<span>' + (SDM.list.length ? '고른 마감재 ' + SDM.list.length + '종을 공간 사진에 입혀 봅니다' : '마감재 없이 공간 사진만 실사화합니다') + '</span></div>'
    +   '<button type="button" class="sdm-x" data-sdmat="close">닫기</button></header>'
    + '<div class="sdm-b">'
    +   '<div class="sdm-compare">'
    +     '<figure><div class="sdm-img">' + photo + '</div><figcaption>원본 공간 사진</figcaption></figure>'
    +     '<figure><div class="sdm-img' + (SDM.resultSrc ? ' has' : '') + '">' + result + '</div><figcaption>메테리얼 적용 결과</figcaption></figure>'
    +   '</div>'
    +   sdmChipsHTML()
    +   sdmStatusHTML()
    +   sdmAreasHTML()
    +   '<p class="sdm-legal">AI가 만든 이미지이며 실제 시공 사진이 아닙니다. 구조·가구 위치는 원본을 기준으로 유지하도록 지시하지만 100% 보장하지 않습니다.</p>'
    + '</div>'
    + sdmFootHTML()
    + '</div>';
  /* v40.87 — 결과가 있으면 구조 일치율을 뒤에서 재어 다시 그린다(실패해도 조용히 넘김) */
  if (SDM.stage === 'done' && SDM.photoSrc && SDM.resultSrc) sdmMeasureStructure();
}

/* ---------- 실행 ---------- */

function sdmFail(code, title, message) {
  var e = new Error(message || title || '렌더링하지 못했습니다.');
  e.code = code || '';
  e.title = title || '';
  return e;
}
function sdmCancel() {
  if (!SDM.jobId) { SDM.stage = ''; SDM.busy = false; sdmPollStop(); sdmPaint(); return; }
  sdApi('POST', '/jobs/' + encodeURIComponent(SDM.jobId) + '/cancel', {}, 15000).then(function (r) {
    SDM.busy = false;
    sdmPollStop();
    SDM.stage = '';
    SDM.job = (r && r.job) ? r.job : SDM.job;
    sdmPaint();
    toast('렌더링을 취소했습니다');
  });
}
async function sdmExecute(key, opts) {
  opts = opts || {};
  if (!sdmAllow()) return;
  if (SDM.busy) { if (!opts.auto) toast('이미 다른 공간을 렌더링하고 있습니다'); return; }
  var site = sdmSite();
  var sp = sdmSpaceOf(site, key);
  if (!site || !sp) return;
  if (!opts.auto && !SAMDO.loaded) { try { await sdLoadStatus(true); } catch (e) {} }
  var st = sdmState(site, key);
  SDM.busy = true;
  SDM.siteId = site.id;
  SDM.spaceKey = key;
  SDM.spaceKo = sp.ko;
  SDM.list = st.list;
  SDM.hash = st.hash;
  SDM.auto = !!opts.auto;
  SDM.job = null;
  SDM.jobId = '';
  SDM.resultSrc = ''; SDM.structureScore = null; SDM._structFor = '';
  SDM.error = '';
  SDM.errorCode = '';
  if (!opts.auto && !SDM.open) { SDM.open = true; var ov = sdmEnsure(); if (ov) { ov.hidden = false; document.body.classList.add('modal-open'); } }
  SDM.stage = 'preparing';
  sdmPaintIfOpen();
  try {
    var src = sdmPhotoSrc(site, key);
    if (!src) throw sdmFail('SDM_NO_PHOTO', '공간 사진 없음', '이 공간에 제안서 사진이 아직 없습니다. 공간 사진을 먼저 넣어 주세요.');
    SDM.photoSrc = src;
    sdmPaintIfOpen();
    var got = await sdmFetchDataUrl(src);
    var dataUrl = got.dataUrl;
    if (!dataUrl) throw sdmFail('SDM_NO_IMAGE', '사진을 읽지 못했습니다', '공간 사진을 불러오지 못했습니다. 사진을 다시 넣어 주세요.');
    if (got.bytes > 2.6 * 1024 * 1024) {
      var shr = await sdShrink(dataUrl, 2400, 0.9);
      if (shr && shr.dataUrl) dataUrl = shr.dataUrl;
    }
    SDM.stage = 'uploading';
    sdmPaintIfOpen();
    var up = SDM.upCache[src];
    if (!up || !up.fileId) {
      up = await sdApi('POST', '/upload', { data: dataUrl, name: sp.ko + '-원본.jpg' }, 60000);
      if (!up || !up.ok) throw sdmFail((up && up.code) || 'SDM_UPLOAD', '원본을 올리지 못했습니다', sdErrText(up));
      SDM.upCache[src] = up;
    }
    SDM.stage = 'queued';
    sdmPaintIfOpen();
    var list = opts.forceFull ? [] : SDM.list;
    var taskType = list.length ? 'material' : 'full';
    var payload = sdmMaterialPayload(list);
    var fields = list.length ? sdmFields(site, sp, list) : {
      space: sp.ko,
      extra: (sp.ko || '이 공간') + ' 전체를 실제 촬영한 듯한 실사 사진으로. 구조와 가구 위치는 원본 그대로.'
    };
    /* v40.75 — 이미지 렌더링 설정의 `작업 지시`(조명·분위기 · 색상 · 제거·교체 · 추가 요청)를 그대로 얹는다. */
    if (opts.extra && typeof opts.extra === 'object'){
      var ex = opts.extra;
      if (ex.lighting) fields.lighting = String(ex.lighting);
      if (ex.color) fields.color = [fields.color, String(ex.color)].filter(Boolean).join(' → ');
      if (ex.extra) fields.extra = [fields.extra, String(ex.extra)].filter(Boolean).join(' · ');
      if (ex.materials) fields.materials = fields.materials || String(ex.materials);
    }
    /* v40.88 — 원본 사진의 기존 조명·톤을 재어 함께 보낸다(못 재면 안 보냄) */
    var tone = await sdmSampleTone(dataUrl).catch(function () { return null; });
    var jr = await sdApi('POST', '/jobs', {
      siteId: site.id,
      sourceFileId: up.fileId,
      sourceName: sp.ko + '-원본.jpg',
      taskType: taskType,
      fields: fields,
      quality: opts.quality || '',
      lightEstimate: tone && tone.kelvin ? { kelvin: tone.kelvin, direction: tone.direction } : undefined,
      toneSample: tone ? { meanLuma: tone.meanLuma, contrast: tone.contrast, kelvin: tone.kelvin } : undefined,
      /* v40.81 — 구조 우선(기본) / 실사 우선 */
      mode: opts.mode === 'photo' ? 'photo' : 'structure',
      /* v40.85 — 다른 각도로 보기 · 조명색/밝기 · 천장 다운라이트 · v40.89 — 카메라 후처리 */
      viewAngle: ['eye', 'left', 'right', 'door'].indexOf(opts.viewAngle) >= 0 ? opts.viewAngle : 'top',
      lightTempK: Math.min(6500, Math.max(2700, Math.round(Number(opts.lightTempK) || 3500))),
      lightBrightness: Math.min(2, Math.max(0.4, Number(opts.lightBrightness) || 1)),
      downlight: opts.downlight !== false,
      cameraFinish: opts.cameraFinish !== false,
      cameraFinishLevel: ['low', 'medium', 'high'].indexOf(opts.cameraFinishLevel) >= 0 ? opts.cameraFinishLevel : 'low',
      /* v40.79 — 이 공간에 고른 마감재 사진을 ComfyUI IP-Adapter 로 같이 넘긴다.
         v40.81 — 사진마다 이름·분류·자리를 함께 넘겨 영역별로 입힌다. */
      materialImages: payload.images,
      materialMeta: payload.meta,
      engineVersion: SAMDO.engineVersion || (SAMDO.status || {}).engineVersion,
      idempotencyKey: 'sdm-' + key + '-' + SDM.hash + '-' + (opts.quality || '') + '-' + (opts.mode === 'photo' ? 'photo' : 'structure')
        + '-' + (opts.viewAngle || 'top') + '-' + (Number(opts.lightTempK) || 3500) + '-' + (Number(opts.lightBrightness) || 1) + '-' + (opts.downlight === false ? 'nodl' : 'dl')
        + '-' + (opts.cameraFinish === false ? 'nofin' : 'fin' + (opts.cameraFinishLevel || 'low'))
        + '-' + Date.now().toString(36)
    }, 30000);
    if (!jr || !jr.ok) throw sdmFail((jr && jr.code) || 'SDM_JOB', '작업을 만들지 못했습니다', sdErrText(jr));
    SDM.jobId = jr.job.id;
    SDM.job = jr.job;
    SDM.stage = 'running';
    sdmPaintIfOpen();
    sdmPollStart();
    var run = await sdApi('POST', '/jobs/' + encodeURIComponent(SDM.jobId) + '/run', {}, 75000);
    if (run && run.job) sdmSetJob(run.job);
    var readyForReview = !!(run && run.ok);
    /* v40.79 — ComfyUI 는 대표님 PC 가 그린다 — 끝날 때까지 /comfy_status 로 물어본다. */
    if (readyForReview && run.next === 'comfy_poll') {
      var cw = await sdComfyWait(SDM.jobId);
      readyForReview = !!(cw && cw.state === 'done');
      if (!readyForReview && cw && cw.error) SDM.error = cw.error;
      if (cw && cw.state === 'cancelled') throw sdmFail('SAMDO_CANCELLED', '렌더링을 취소했습니다', '렌더링을 취소했습니다.');
    }
    if (readyForReview) {
      var rev = await sdApi('POST', '/jobs/' + encodeURIComponent(SDM.jobId) + '/review', {}, 50000);
      if (rev && rev.job) sdmSetJob(rev.job);
    }
    await sdmRefresh();
  } catch (e) {
    SDM.busy = false;
    sdmPollStop();
    SDM.stage = 'failed';
    SDM.error = String((e && (e.message || e.title)) || '렌더링하지 못했습니다.');
    SDM.errorCode = String((e && e.code) || '');
    sdmPaintIfOpen();
    if (opts.auto) toast(sp.ko + ' 자동 실사화를 하지 못했습니다: ' + SDM.error, null, 5200);
    return;
  }
  SDM.busy = false;
  sdmPollStop();
  var job = SDM.job || {};
  if (job.status === 'completed' && job.resultFileId) {
    SDM.stage = 'done';
    try { SDM.resultSrc = await sdBlobUrl(job.id, job.resultFileId); } catch (e) {}
    if (opts.auto) await sdmApply(true);
    else sdmPaintIfOpen();
  } else {
    SDM.stage = 'failed';
    SDM.error = job.errorMessage || ('렌더링이 ' + sdStatusLabel(job.status || 'failed') + ' 상태로 끝났습니다.');
    SDM.errorCode = job.errorCode || '';
    sdmPaintIfOpen();
    if (opts.auto) toast(sp.ko + ' 자동 실사화를 하지 못했습니다: ' + SDM.error, null, 5200);
  }
}
function sdmFetchDataUrl(src) {
  return fetch(src, { cache: 'no-store' }).then(function (res) {
    if (!res.ok) throw sdmFail('SDM_PHOTO', '사진을 불러오지 못했습니다', '공간 사진을 불러오지 못했습니다(' + res.status + '). 사진을 다시 넣어 주세요.');
    return res.blob();
  }).then(function (blob) {
    return new Promise(function (resolve, reject) {
      var fr = new FileReader();
      fr.onload = function () { resolve({ dataUrl: String(fr.result || ''), bytes: blob.size || 0 }); };
      fr.onerror = function () { reject(sdmFail('SDM_PHOTO', '사진을 읽지 못했습니다', '공간 사진을 읽지 못했습니다.')); };
      fr.readAsDataURL(blob);
    });
  });
}
function sdmSetJob(job) {
  if (!job || String(job.id) !== String(SDM.jobId)) return;
  SDM.job = job;
  if (['completed', 'failed', 'cancelled'].indexOf(job.status) >= 0) sdmPollStop();
  sdmPaintIfOpen();
}
async function sdmRefresh() {
  if (!SDM.jobId) return;
  try {
    var r = await sdApi('GET', '/jobs/' + encodeURIComponent(SDM.jobId));
    if (r && r.ok) sdmSetJob(r.job);
  } catch (e) {}
}
function sdmPollStart() {
  if (SDM.poll) return;
  SDM.poll = setInterval(function () {
    if (!SDM.jobId || (!SDM.open && !SDM.busy)) { sdmPollStop(); return; }
    sdmRefresh();
  }, 2500);
}
function sdmPollStop() {
  if (SDM.poll) { clearInterval(SDM.poll); SDM.poll = null; }
}
async function sdmApply(silent, jobIn) {
  var site = sdmSite();
  var job = jobIn || SDM.job;
  if (!site || !job || !job.resultFileId) { if (!silent) toast('적용할 결과가 없습니다'); return false; }
  var key = SDM.spaceKey;
  try {
    /* CSP(connect-src 'self') 는 blob: 주소 fetch 를 막는다 — 결과 파일은 서버에서 바로 받는다. */
    var res = await fetch('/api/samdo/files?id=' + encodeURIComponent(job.resultFileId) + '&job=' + encodeURIComponent(job.id), {
      headers: state.token ? { Authorization: 'Bearer ' + state.token } : {},
      cache: 'no-store'
    });
    if (!res.ok) throw sdmFail('SDM_RESULT', '결과를 불러오지 못했습니다', '결과 이미지를 불러오지 못했습니다(' + res.status + ').');
    var blob = await res.blob();
    var dataUrl = await new Promise(function (resolve, reject) {
      var fr = new FileReader();
      fr.onload = function () { resolve(String(fr.result || '')); };
      fr.onerror = function () { reject(sdmFail('SDM_RESULT', '결과를 읽지 못했습니다', '결과 이미지를 읽지 못했습니다.')); };
      fr.readAsDataURL(blob);
    });
    var shr = await sdShrink(dataUrl, 1600, 0.88);
    if (shr && shr.dataUrl) dataUrl = shr.dataUrl;
    var up = await apiPost({ action: 'upload', data: dataUrl }, '/api/photo');
    if (!up || !up.id) throw sdmFail('SDM_SAVE', '사진을 저장하지 못했습니다', '결과 이미지를 저장하지 못했습니다.');
    var p = proposalOf(site);
    p.images = p.images || {};
    p.render = p.render || {};
    var prev = p.images[key] || '';
    var rec0 = p.render[key] || null;
    var orig = (rec0 && rec0.origImage) ? rec0.origImage : prev;
    p.render[key] = {
      hash: SDM.hash, jobId: job.id, resultFileId: job.resultFileId, photoId: up.id,
      prevImage: prev, origImage: orig, count: SDM.list.length, at: nowIso()
    };
    p.images[key] = up.id;
    await saveProposal(p, silent ? '' : '제안서 이미지로 적용했어요');
    SDM.applied = true;
    SDM.stage = 'done';
    if (SDM.open) sdmPaint();
    if (silent) {
      toast(SDM.spaceKo + ' 메테리얼을 자동으로 반영했어요', {
        label: '되돌리기',
        fn: function () { sdmRevert(); }
      }, 5200);
    }
    return true;
  } catch (e) {
    var site2 = sdmSite();
    if (!silent) toast(String((e && e.message) || '적용하지 못했습니다'), null, 4200);
    else toast(SDM.spaceKo + ' 자동 반영을 하지 못했습니다: ' + String((e && e.message) || ''), null, 5200);
    if (SDM.open) sdmPaint();
    return false;
  }
}
async function sdmRevert() {
  var site = sdmSite();
  if (!site) return;
  var key = SDM.spaceKey;
  var p = proposalOf(site);
  var rec = (p.render && p.render[key]) ? p.render[key] : null;
  if (!rec) { toast('되돌릴 렌더링이 없습니다'); return; }
  if (rec.origImage) p.images[key] = rec.origImage; else delete p.images[key];
  delete p.render[key];
  await saveProposal(p, '원본 사진으로 되돌렸어요');
  SDM.applied = false;
  SDM.resultSrc = ''; SDM.structureScore = null; SDM._structFor = '';
  SDM.stage = '';
  if (SDM.open) sdmPaint();
}

/* ---------- 버튼 연결 ---------- */

(function sdmBindOnce() {
  if (typeof document === 'undefined') return;
  if (document.__sdmBound) return;
  document.__sdmBound = true;
  document.addEventListener('click', function (e) {
    var t = e.target;
    if (!t || !t.closest) return;
    var b = t.closest('[data-act="sd-mat"]');
    if (b) {
      if (!sdmAllow()) return;
      var key = b.getAttribute('data-space') || '';
      /* v40.75 — 메테리얼 적용도 `이미지 렌더링 설정`(사진 · 작업 지시 · 화질)으로 들어간다.
         이미 적용된 결과의 확인·되돌리기는 설정 화면의 `적용된 결과 보기`가 연다. */
      if (key) {
        e.preventDefault();
        if (typeof pprOpen === 'function') pprOpen(key);
        else sdmOpen(key);
      }
      return;
    }
  }, true);
})();

/* v40.70 — 화면을 그리기 전에 눌린 버튼(PC 사이드바 `이미지 렌더링 > 렌더링 시작`)도 받도록
   모듈을 읽을 때 한 번 붙인다. 예전에는 SAMDO 화면을 한 번 그린 뒤에야 붙어서,
   다른 화면에서 사이드바로 들어오면 아무 반응이 없었다(대표 지시 #41619). */
if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () { try { sdBind(); } catch (e) {} });
  } else {
    try { sdBind(); } catch (e) {}
  }
}
