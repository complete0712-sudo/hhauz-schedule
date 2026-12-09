// v39.99 — 전체일정 달력·현장 화면 이동 (화면 코드에서 함수만 떼어 node 에서 확인)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const photos = readFileSync(join(ROOT, 'public/js/app-photos.js'), 'utf8');
const render = readFileSync(join(ROOT, 'public/js/app-render.js'), 'utf8');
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
function shortNames(names) {
  const state = { sites: names.map((n, i) => ({ id: 's' + i, name: n })) };
  const fn = new Function('state', fnSource(photos, 'calShortNames') + '; return calShortNames();');
  const out = fn(state);
  return names.map((_, i) => out['s' + i]);
}

test('달력 막대 짧은 현장 이름: 첫 단어, 겹치면 다음 단어로 구분', () => {
  assert.deepEqual(
    shortNames(['미사강변 센트럴자이 101동', '미사강변 푸르지오 101동', '위례 자이 305동']),
    ['센트럴자이', '푸르지오', '위례']);
  assert.deepEqual(
    shortNames(['미사강변 푸르지오 101동', '미사강변 푸르지오 102동']),
    ['푸르지오 101동', '푸르지오 102동']);
  assert.deepEqual(shortNames(['한남더힐', '한남더힐']), ['한남더힐', '한남더힐']);
  assert.deepEqual(shortNames(['', '송파 헬리오시티']), ['현장', '송파']);
});

test('달력 막대는 칸마다 이름을 반복하지 않고 한 번만 쓴다 · 선택한 날 목록에 시간 칸이 없다', () => {
  /* v40.60 — 막대 하나가 그 공정 이름을 한 번만 쓴다(주 단위로 잘려도 이름은 막대 안 한 곳). */
  const month = fnSource(photos, 'calMonthHTML');
  assert.ok(month.includes('c60-nm') && month.includes('calBarNameHTML'), '막대 이름은 c60-nm 한 번');
  assert.ok(!month.includes('is-cont'), '이어지는 칸마다 이름을 반복하지 않는다');
  assert.ok(month.includes('c60-more') && month.includes('hiddenByDate'), '넘치는 일정은 +N 으로 접는다');
  assert.ok(month.includes('cont-l') && month.includes('cont-r'), '주 경계에서 막대를 자른다');
  const row = fnSource(photos, 'dayRowHTML');
  assert.ok(!/time|시간/.test(row), '목록 줄에 시간 칸이 생겼다');
  assert.ok(row.includes('telHref'), '담당자 전화 걸기는 그대로');
});

test('창 머리 제목으로 같은 현장의 다른 화면 이동 · 현장 카드는 한 번에 들어간다', () => {
  assert.ok(render.includes("data-act=\"win-screen-pick\""), '제목 버튼');
  assert.ok(render.includes("state.allMode === 'screens'"), '화면 목록');
  const go = events.slice(events.indexOf("case 'win-screen-go'"), events.indexOf("case 'win-site-pick'"));
  assert.ok(go.includes('applyHomePick('), '홈 타일과 같은 길로 연다');
  const sel = events.slice(events.indexOf("case 'home-site-pick-sel'"), events.indexOf("case 'home-site-pick-go'"));
  assert.ok(sel.includes('applyHomePick(hsId)') && !sel.includes('spkSetSel'), '카드 한 번에 들어간다');
});

test('v40.00 버튼·카드 통일 묶음: 채운 버튼 한 색 · 칩 32px · 카드 18px', () => {
  const css = readFileSync(join(ROOT, 'public/css/app.css'), 'utf8');
  const at = css.indexOf('v40.00 — 버튼·카드 모양 통일');
  assert.ok(at > 0, 'v40.00 묶음이 없다');
  const blk = css.slice(at);
  assert.ok(/--act:#[0-9A-F]{6}/.test(blk), '채운 버튼 색(v40.08 남색 계열로 바뀜)');
  assert.ok(/\.ag-sitechip,\.pt-chip,\.tm-fchip,\.cx-chip,\.cx-sortbtn\{height:32px;border-radius:999px/.test(blk), '칩 32px 알약');
  assert.ok(blk.includes('.admincard{border-radius:18px}'), '카드 18px');
  assert.ok(/prefers-color-scheme: light\)\{[\s\S]*\.btn\.primary/.test(blk), '색은 밝은 화면에서만');
});

test('v40.01 마감재: 안 고른 항목은 한 줄 안내, 휴대폰은 카테고리 칩 줄', () => {
  const fin = readFileSync(join(ROOT, 'public/js/app-finish.js'), 'utf8');
  const card = fnSource(fin, 'fxSpecCardHTML');
  assert.ok(card.includes("(v ? '' : '<span class=\"fx-sp2-hint\">"), '안 고른 항목 안내');
  const css = readFileSync(join(ROOT, 'public/css/app.css'), 'utf8');
  const blk = css.slice(css.indexOf('v40.01 — 마감재 공간 상세'));
  assert.ok(blk.includes('.fx-sp2.is-empty .fx-sp2-tb{display:none}'), '빈 스펙 줄 숨김');
  assert.ok(/max-width:600px\)\{[\s\S]*\.fx-sdleft\{display:contents\}[\s\S]*\.fx-cats\{order:1/.test(blk), '휴대폰 칩 줄');
});

test('v40.02 마감재 휴대폰 글자: 공간 카드·자재 카드가 10px 아래로 내려가지 않는다', () => {
  const css = readFileSync(join(ROOT, 'public/css/app.css'), 'utf8');
  const blk = css.slice(css.indexOf('v40.02 — 마감재(4단계 이어서)'));
  for (const sel of ['.fx-spc-c', '.mp-brand', '.mp-model', '.mp-chips span']) {
    const m = blk.match(new RegExp(sel.replace(/[.]/g, '\\.') + '\\{[^}]*font-size:([\\d.]+)px'));
    assert.ok(m && +m[1] >= 10.5, sel + ' 글자 크기');
  }
  assert.ok(/\.mp-cat em\{[^}]*-webkit-line-clamp:2/.test(blk), '분류 칩 이름 두 줄');
});
