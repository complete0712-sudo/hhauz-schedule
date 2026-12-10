// v40.71 — `더보기` 시트의 `이미지 렌더링`(act='tab')이 눌러도 화면이 안 바뀌던 버그(#41750).
//
// 원인: 항목 정의(allSheetItems)는 { act:'tab', tab:'samdo' } 를 주는데,
//       그리는 쪽(renderAllSheet)이 it.attrs 만 붙이고 it.tab 을 빠뜨려
//       실제 DOM 에 data-tab 이 없는 <button data-act="tab"> 이 생겼다.
//       → app-events 의 `case 'tab'` 이 읽을 data-tab 이 없어 늘 'schedule' 로 떨어졌다.
//
// 화면 코드는 브라우저 전역 함수라, renderAllSheet 만 가짜 document 위에서 그대로 불러
// 만들어진 HTML 을 본다(정규식으로 소스를 훑지 않고 실제 출력으로 확인).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const RENDER_JS = readFileSync(new URL('../public/js/app-render.js', import.meta.url), 'utf8');
const EVENTS_JS = readFileSync(new URL('../public/js/app-events.js', import.meta.url), 'utf8');

function sandboxFor(allMode, opts) {
  const o = opts || {};
  const nodes = {};
  const mk = (id) => (nodes[id] = {
    id,
    innerHTML: '',
    hidden: true,
    textContent: '',
    classList: { toggle() {}, add() {}, remove() {}, contains() { return false; } }
  });
  const sandbox = {
    console,
    state: { allMode, allOpen: true, tab: 'schedule', subTab: 'tasks', canEdit: true, sites: [] },
    PARTNER_MODE: false,
    CLIENT_MODE: false,
    UI_ICON: { spark: '<svg/>', gear: '<svg/>', print: '<svg/>', send: '<svg/>', worker: '<svg/>' },
    esc: (s) => String(s == null ? '' : s),
    samdoMenuOn: () => o.samdo !== false,
    currentSite: () => null,
    winTitle: () => '',
    document: { getElementById: (id) => nodes[id] || mk(id), addEventListener() {}, removeEventListener() {} },
    MutationObserver: class { observe() {} disconnect() {} },
    window: { addEventListener() {}, removeEventListener() {}, scrollTo() {} },
    history: { pushState() {}, replaceState() {}, back() {}, go() {} },
    localStorage: { getItem() { return null; }, setItem() {} },
    __nodes: nodes
  };
  vm.createContext(sandbox);
  vm.runInContext(RENDER_JS, sandbox);
  return sandbox;
}

/* 만들어진 버튼 HTML 에서 속성만 뽑아 본다. */
function buttons(html) {
  return [...html.matchAll(/<button\b[^>]*>/g)].map((m) => m[0]);
}
function attrOf(btn, name) {
  const m = btn.match(new RegExp('\\b' + name + '="([^"]*)"'));
  return m ? m[1] : null;
}

test('더보기 시트의 이미지 렌더링 버튼에 data-tab="samdo" 가 실제로 붙는다', () => {
  const sb = sandboxFor('more');
  vm.runInContext('renderAllSheet()', sb);
  const html = sb.__nodes.allList.innerHTML;
  const btn = buttons(html).find((b) => attrOf(b, 'data-act') === 'tab');
  assert.ok(btn, '더보기에 act=tab 버튼이 없습니다');
  assert.equal(attrOf(btn, 'data-tab'), 'samdo', 'data-tab 이 빠지면 app-events 의 case tab 이 schedule 로 떨어집니다');
  assert.match(html, /이미지 렌더링/, '버튼 이름이 사라졌습니다');
});

test('더보기 시트에서 메뉴가 꺼져 있으면 이미지 렌더링 버튼이 없다', () => {
  const sb = sandboxFor('more', { samdo: false });
  vm.runInContext('renderAllSheet()', sb);
  const html = sb.__nodes.allList.innerHTML;
  assert.equal(buttons(html).filter((b) => attrOf(b, 'data-act') === 'tab').length, 0);
});

test('다른 화면(창 머리) 시트 항목은 예전처럼 attrs 로 data-tab 을 싣는다(중복 없음)', () => {
  const sb = sandboxFor('screens');
  vm.runInContext('renderAllSheet()', sb);
  const html = sb.__nodes.allList.innerHTML;
  for (const b of buttons(html)) {
    const tabs = b.match(/\bdata-tab=/g) || [];
    assert.ok(tabs.length <= 1, 'data-tab 이 두 번 붙었습니다: ' + b);
  }
  const fin = buttons(html).find((b) => attrOf(b, 'data-tab') === 'finish');
  assert.ok(fin && attrOf(fin, 'data-act') === 'win-screen-go', '마감재 리스트 버튼의 data-tab 이 사라졌습니다');
});

test('app-events 의 case tab 이 samdo 를 허용 목록에 두고 있다', () => {
  assert.match(EVENTS_JS, /wantTab === 'samdo'\)\s*\?\s*wantTab/);
});

/* 더보기에서 들어오면 창 머리 제목이 `홈` 으로 떨어져 있었다(첫 줄이 `홈`). */
test('이미지 렌더링 화면의 창 머리 제목이 `이미지 렌더링` 이다', () => {
  const sb = sandboxFor('');
  sb.state.tab = 'samdo';
  assert.equal(vm.runInContext('winTitle()', sb), '이미지 렌더링');
});
