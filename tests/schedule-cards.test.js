// v40.04 — 공정표(일정표 보기) 카드 목록: 화면 코드에서 함수만 떼어 node 에서 확인
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const photos = readFileSync(join(ROOT, 'public/js/app-photos.js'), 'utf8');
const events = readFileSync(join(ROOT, 'public/js/app-events.js'), 'utf8');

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
function block(name) { // var NAME = ... ; (배열·객체)
  const at = photos.indexOf('var ' + name + ' = ');
  assert.ok(at >= 0, name);
  const open = photos.indexOf(name === 'PT_IC' ? '{' : '[', at);
  let i = open, depth = 0;
  for (; i < photos.length; i++) {
    const c = photos[i];
    if (c === '{' || c === '[') depth++;
    else if ((c === '}' || c === ']') && --depth === 0) break;
  }
  return photos.slice(at, i + 1) + ';';
}

function make(stateExtra, today) {
  const src = block('PT_IC') + block('PT_TRADE') + fnSource(photos, 'ptTradeIcon') + fnSource(photos, 'ptPillInfo') + fnSource(photos, 'ptRowHTML') + fnSource(photos, 'taskTableHTML')
    + '; return { row: ptRowHTML, table: taskTableHTML, icon: ptTradeIcon };';
  const state = Object.assign({ canEdit: true }, stateExtra);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const deps = {
    state, esc, PARTNER_MODE: false, CLIENT_MODE: false, window: {},
    todayStr: () => today || '2026-12-08',
    taskGroupOf: (t) => t.done ? 'done' : (t.start && t.start <= (today || '2026-12-08') ? 'doing' : 'plan'),
    taskPct: (t) => t.done ? 100 : 40,
    telHref: (p) => 'tel:' + p,
    ptDateW: (v) => v ? v.slice(5).replace('-', '.') : '—',
    durDays: (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5) + 1,
    pad2: (n) => (n < 10 ? '0' : '') + n,
  };
  const fn = new Function(...Object.keys(deps), src);
  return fn(...Object.values(deps));
}

const T = (o) => Object.assign({ id: 't1', name: '목공', start: '2026-12-03', end: '2026-12-09', photos: [] }, o);

test('카드 한 줄: 수정·완료표시·마감사진·공정메뉴가 그대로 있다', () => {
  const { row } = make();
  const h = row({}, T({ workerName: '김목공', workerPhone: '01012345678', photos: [1, 2] }), 3, 11);
  assert.match(h, /class="pt-row pt-card doing"/);
  assert.match(h, /data-act="edit" data-id="t1"/);
  // v40.07 — 상태 알약은 상태 선택 팝업을 연다(완료 표시는 팝업 안 `완료`)
  assert.match(h, /data-act="task-st" data-id="t1"/);
  assert.match(h, /data-act="photos" data-id="t1"[^>]*>.*<b>2<\/b>/);
  assert.match(h, /data-act="task-menu" data-id="t1"/);
  assert.match(h, /<span class="ptc-no">04<\/span>/);
  assert.match(h, /href="tel:01012345678"/);
  assert.match(h, /진행중 <em>40%<\/em>/);
  assert.match(h, /12\.03 ~ 12\.09 · 7일/);
});

test('끝난 날이 지난 진행 공정은 지연(빨강)으로', () => {
  const { row } = make({}, '2026-12-12');
  const h = row({}, T({}), 0, 11);
  assert.match(h, /ptc-st late/);
  assert.match(h, /지연 <em>/);
});

test('담당이 없으면 `담당 미지정`(휴대폰에서는 `미지정`)', () => {
  const { row } = make();
  const h = row({}, T({ start: '2026-12-20', end: '2026-12-22' }), 0, 11);
  assert.match(h, /<i class="ptc-lbl">담당 <\/i>미지정/);
  assert.match(h, /ptc-st plan/);
});

test('순서 변경 모드: › 대신 위·아래 버튼, 처음·끝은 막힘, 줄 누름(수정)은 꺼짐', () => {
  const { row } = make({ ptReorder: true });
  const first = row({}, T({}), 0, 3), last = row({}, T({ id: 't3' }), 2, 3);
  assert.doesNotMatch(first, /data-act="edit"/);
  assert.doesNotMatch(first, /task-menu/);
  assert.match(first, /data-act="task-up"[^>]* disabled/);
  assert.match(last, /data-act="task-down"[^>]* disabled/);
});

test('목록 아래 `공정 추가 · 공정 순서 변경` 버튼(편집 가능할 때만)', () => {
  const rows = [{ t: T({}), i: 0 }];
  assert.match(make().table({}, rows, 1), /data-act="add-task"[\s\S]*data-act="pt-reorder"/);
  assert.doesNotMatch(make({ canEdit: false }).table({}, rows, 1), /pt-reorder/);
  assert.match(events, /case 'pt-reorder':/);
});

test('공종 아이콘: 이름으로 고르고, 모르는 이름은 공구 아이콘', () => {
  const { icon } = make();
  assert.notEqual(icon('철거'), icon('전기·조명'));
  assert.equal(icon('도배·도장'), icon('도장'));
  assert.equal(icon('알 수 없는 공정'), icon('기타'));
});
