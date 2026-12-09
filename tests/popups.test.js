// v40.07 — 팝업 3가지: ① 공정 팝업 ② 상태 선택 팝업 ③ ＋ 큰 버튼 팝업
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(ROOT, p), 'utf8');
const photos = read('public/js/app-photos.js');
const render = read('public/js/app-render.js');
const actions = read('public/js/app-actions.js');
const events = read('public/js/app-events.js');
const css = read('public/css/app.css');

function fnSource(src, name) {
  const at = src.indexOf('function ' + name + '(');
  assert.ok(at >= 0, name + ' 함수가 없다');
  let i = src.indexOf('{', at), depth = 0;
  for (; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}' && --depth === 0) break;
  }
  return src.slice(at, i + 1);
}

test('① 카드 보기에서는 수정 폼을 목록에 펼치지 않고 공정 팝업에 담는다(예전 폼 그대로)', () => {
  assert.match(photos, /var tableMode = leanSchedule && taskViewMode\(\) === 'table';/);
  assert.match(photos, /if \(state\.canEdit && state\.editingTask\) html \+= taskSheetHTML\(site, tasks\);/);
  const sh = fnSource(photos, 'taskSheetHTML');
  for (const a of ['tsh-done', 'tsh-photos', 'tsh-resched', 'cancel-edit']) assert.ok(sh.includes(a), a);
  assert.match(sh, /editorHTML\(t, idx, tasks\.length\)/);
  for (const c of ["case 'tsh-done': closeEditor(); toggleTask(id)", "case 'tsh-photos': closeEditor(); openPhotos(id)", "case 'tsh-resched': closeEditor(); rescheduleTask(id)"]) assert.ok(events.includes(c), c);
  // 화면 칸(#view)의 will-change:transform 에 갇히지 않게
  assert.match(css, /#view:has\(\.tsh\)\{will-change:auto!important;transform:none!important\}/);
});

test('② 상태 알약 → 상태 선택 팝업(완료 · 오늘부터 다시 · 미루기 1일/3일/1주)', () => {
  assert.match(fnSource(photos, 'ptRowHTML'), /data-act="task-st"/);
  assert.ok(events.includes("case 'task-st': openTaskStatus(id)"));
  const rows = fnSource(photos, 'taskStatusRowsHTML');
  for (const s of ['name="tstSel"', "opt('restart'", "opt('shift'", 'data-act="tst-apply"', 'data-act="tst-days" data-days="1"', 'data-days="3"', 'data-days="7"', '상태 변경', '적용하기']) assert.ok(rows.includes(s), s);
  assert.match(fnSource(photos, 'closeTaskMenu'), /state\.taskMenuMode = '';/);
});

test('날짜 미루기: 시작·종료일을 함께 N일 뒤로, 날짜가 없으면 오늘 기준', async () => {
  const calls = [];
  const env = {
    currentSite: () => ({ id: 's' }), state: { canEdit: true },
    loadTasks: () => [{ id: 'a', name: '목공', start: '2026-12-03', end: '2026-12-09' }, { id: 'b', name: '청소' }],
    findTask: (ts, id) => ts.findIndex(t => t.id === id),
    todayStr: () => '2026-12-08',
    addDays: (d, n) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); },
    mutate: async (p) => { calls.push(p); return {}; }, render: () => {}, jumpInView: () => {}, toast: () => {}
  };
  const fn = new Function(...Object.keys(env), 'async ' + fnSource(actions, 'shiftTask') + '; return shiftTask;')(...Object.values(env));
  await fn('a', '3');
  assert.deepEqual([calls[0].tasks[0].start, calls[0].tasks[0].end], ['2026-12-06', '2026-12-12']);
  await fn('b', 7);
  assert.deepEqual([calls[1].tasks[1].start, calls[1].tasks[1].end], ['2026-12-15', '2026-12-15']);
  assert.equal(calls[0].action, 'save-tasks');
});

test('③ ＋ 큰 버튼 팝업: 예전 빠른 추가 항목이 모두 있고 지금 현장으로 바로 간다', () => {
  const g = fnSource(render, 'quickGridHTML');
  for (const a of ['qk-task', 'quick-expense', 'quick-team', 'quick-newsite', 'qk-site', 'data-sub="as" data-as-form="1"', 'data-sub="payment"', 'data-sub="changes"', 'data-tab="finish"', '자재 입력', '작업 추가하기']) assert.ok(g.includes(a), a);
  assert.ok(events.includes("case 'qk-go':"));
  assert.match(events, /if \(!qgs\)\{ quickPick\(qattrs/);
});

test('v40.08 완료 팝업 · 공정 팝업 탭 · 색 바꾸기 도구 · 로딩창', async () => {
  const { execFileSync } = await import('node:child_process');
  assert.ok(fnSource(photos, 'taskDonePopHTML').includes('공정이 등록되었습니다.'));
  for (const a of ['tdone-ok', 'tdone-more']) assert.ok(fnSource(photos, 'taskDonePopHTML').includes(a), a);
  const sh = fnSource(photos, 'taskSheetHTML');
  for (const a of ['tsh-tabs', 'tsh-photos', 'tsh-resched', '신규 공정 등록']) assert.ok(sh.includes(a), a);
  for (const c of ["case 'tst-apply':", "case 'tst-days':", "case 'tdone-ok':", "case 'tdone-more':"]) assert.ok(events.includes(c), c);
  /* v40.58 — 색 바꾸기 도구(theme-warm) 점검은 뺐다: 이후 판(v40.44 쿨 → v40.52 웜 브라운)에서 색을 손으로 정했고,
     팀 캘린더 라벨 색(연차 하늘색 등)까지 바꾸려 들어 맞지 않는다. 지금 색은 아래 v40.18 점검에서 본다. */
  const idx = readFileSync(join(ROOT, 'public/index.html'), 'utf8');
  for (const a of ['sp-ko', 'O:HU', 'sp-ring', '불러오는 중입니다...', '잠시만 기다려주세요.']) assert.ok(idx.includes(a), a);
});

test('v40.10 모든 팝업이 그림 모양 · 간트보기도 공정 팝업', () => {
  const css = read('public/css/app.css');
  const at = css.indexOf('v40.10 — 앱의 모든 팝업');
  assert.ok(at > 0, 'v40.10 묶음');
  const blk = css.slice(at, css.indexOf('/* ==== v40.03 가독성', at));
  assert.match(blk, /border-radius:28px/);
  assert.match(blk, /margin:0 auto var\(--pop-bottom\)/);
  assert.match(blk, /:not\(#photoOverlay\)/, '사진 보기 같은 큰 창은 제외');
  assert.match(fnSource(photos, 'taskSheetMode'), /!PARTNER_MODE && !CLIENT_MODE/);
  const body = photos.slice(photos.indexOf("if (!leanSchedule && !isClientView) html += colsBarHTML();"));
  assert.ok(body.slice(0, 900).includes('if (leanSchedule && state.canEdit && state.editingTask) html += taskSheetHTML(site, tasks);'), '간트보기 공정 팝업');
  assert.ok(events.includes("state.focusEditor = !(typeof taskSheetMode === 'function' && taskSheetMode());"));
});

test('v40.15 새 그림: 보라 색 · 로고 O:HU · 저장 이름 ohu-schedule', async () => {
  const { execFileSync } = await import('node:child_process');
  /* v40.58 — 색 바꾸기 도구(theme-warm) 점검은 뺐다: 이후 판(v40.44 쿨 → v40.52 웜 브라운)에서 색을 손으로 정했고,
     팀 캘린더 라벨 색(연차 하늘색 등)까지 바꾸려 들어 맞지 않는다. 지금 색은 아래 v40.18 점검에서 본다. */
  const brand = JSON.parse(read('brand.json'));
  assert.equal(brand.mark, 'O:HU');
  assert.match(read('public/sw.js'), /const CACHE = 'ohu-schedule-v[\d.]+'/);
  assert.match(read('public/sw.js'), /keys\.filter\(\(k\) => k !== CACHE\)/, '예전 이름의 저장분도 지운다');
  assert.equal(JSON.parse(read('package.json')).name, 'ohu-schedule');
  const css = read('public/css/app.css');
  assert.match(css, /--bronze-ink:#2B231D/);
  assert.ok(css.includes('html body .hm-brand-ic{display:none}'));
  assert.ok(!/OHAU!/.test(read('public/index.html').replace(/<!--[\s\S]*?-->/g, '')), '화면 글자에 OHAU! 가 남지 않는다');
});

test('v40.16 다크 모드에서도 하단 ＋ 는 동그라미', () => {
  const css = read('public/css/app.css');
  assert.match(css, /@media \(prefers-color-scheme: dark\)\{\s*html body \.tbtn\.mid\{padding-bottom:0\}\s*html body \.tbtn\.mid \.ti\{width:50px;height:50px;border-radius:50%/);
  assert.ok(css.includes('--bg:#F6F2EB'));  /* v40.53 웜 아이보리 */
});

test('v40.17 스크롤을 끝까지 올린 뒤 계속 당겨도 팝업·창이 내려가지 않는다', () => {
  const css = read('public/css/app.css');
  /* 팝업 안 스크롤이 바탕 화면으로 넘어가지 않는다(스크롤 체이닝·바운스 차단) */
  const at = css.indexOf('v40.17 — 팝업·시트를 스크롤해도');
  assert.ok(at > 0, 'v40.17 묶음');
  const blk = css.slice(at, css.indexOf('/* ==== v40.03 가독성', at));
  assert.match(blk, /html body \.tsh-sheet,[^{]*\{overscroll-behavior:contain/);
  assert.match(blk, /html:has\(\.tsh\)\{overflow:hidden;overscroll-behavior:none\}/);
  /* v40.28 — 당겨 닫기는 모든 팝업·시트에서 되살렸다. 대신 `한 번에 내릴 때`만 막는다:
     손잡이 바·머리에서 시작하면 언제나 닫히고, 본문은 시작할 때 맨 위(0)일 때만 닫힌다. */
  const win = fnSource(render, 'winDragStart');
  assert.match(win, /if \(!tgt\.closest\('\.winbar, \.fx-head'\)\) return;/, '창은 머리에서만 당긴다');
  assert.match(win, /document\.querySelector\('\.tsh, \.overlay:not\(\[hidden\]\), \.sheetwrap:not\(\[hidden\]\)'\)/, '팝업이 떠 있으면 창을 당기지 않는다');
  const swipe = fnSource(render, 'modalSwipeStart');
  assert.match(render, /var SWIPE_HEADER = '\.grab, \.pop-head/, '머리·손잡이에서 당겨 닫기');
  assert.match(swipe, /if \(!header && \(scrolled > 0 \|\| justHitTop\(sheet, tgt\)\)\) return;/, '본문은 맨 위에서 시작할 때만');
  const move = fnSource(render, 'modalSwipeMove');
  assert.match(move, /if \(!s\.header && sheetScrolled\(s\.sheet, s\.target\) > 0\)/, '스크롤 중에는 닫지 않는다');
  /* 홈 `발송 · 공유` 묶음만 회색이던 것 — 다른 묶음과 같은 보라 */
  assert.match(css, /body\.home-view \.hm2-cat\.g-send\{--g:#29231D;--gb:#F2ECE2\}/);
  assert.ok(!css.includes('--g:#5C6470'), '회색 묶음 색이 남지 않는다');
});

test('v40.18 → v40.53 웜 아이보리 · 브라운 색 · 현장 선택 팝업 한 줄 목록', () => {
  const css = read('public/css/app.css');
  /* 바탕·카드·글자·포인트 색(대표님 2026-12-08 둘째·셋째 그림) */
  /* v40.18 웜 아이보리 → v40.44 쿨 뉴트럴 → v40.52·53 웜 아이보리·브라운(시안값) */
  assert.match(css, /--bg:#F6F2EB/);
  assert.match(css, /--ink:#2B231D/);
  assert.match(css, /--bronze:#7B5D45/);
  assert.match(css, /--sage:#8A6D53/);
  /* 현장 선택 팝업: 카드 3열 → 한 줄 목록, 고른 줄은 연한 베이지, 선택 완료는 모카골드 */
  assert.match(css, /\.spk-row\{/);
  assert.match(css, /\.spk-row\.on\{background:#[0-9A-Fa-f]{6}\}/);
  assert.match(css, /\.spk-rdo\{/);
  assert.match(css, /html body \.spk-go\{background:#8A6E54/);
  const core = read('public/js/app-core.js');
  for (const a of ['spk-bld', 'spk-rdo', 'spk-sep', 'spk-sub2']) assert.ok(core.includes(a) || read('public/index.html').includes(a), a);
  /* 로딩창·앱 아이콘·매니페스트도 같은 색감 */
  assert.match(read('public/manifest.json'), /"theme_color": "#F6F2EB"/);
  assert.match(read('public/manifest.json'), /"background_color": "#F6F2EB"/);
  assert.match(read('public/js/img-fallback.js'), /fill="#F1ECE3"/);
  assert.match(css, /html body #hhauzSplash\{background:#F6F2EB\}/);
});
