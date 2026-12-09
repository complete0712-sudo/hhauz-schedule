// v40.06 — 하단 메뉴 6칸 · AS/입금일정/추가견적 공정표 카드 모양
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(ROOT, p), 'utf8');
const render = read('public/js/app-render.js');
const settle = read('public/js/app-settle.js');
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

test('하단 메뉴: 홈 · 공정표 · 현장관리 · ＋ · 일정 · 자재 · 더보기 순서', () => {
  const m = render.match(/var TABBAR_DEFS = \[([\s\S]*?)\];/);
  assert.ok(m);
  const labels = [...m[1].matchAll(/label: '([^']+)'/g)].map(x => x[1]);
  assert.deepEqual(labels, ['홈', '공정표', '현장관리', '추가', '일정', '자재', '더보기']);
  // 현장관리 · 자재는 홈 타일과 같은 동작(현장 고르기 → 현장정보 창 / 마감재 리스트)
  assert.match(m[1], /nav: 'site'[^}]*act: 'edit-site'/);
  assert.match(m[1], /nav: 'mat'[^}]*act: 'tab', tab: 'finish'/);
  assert.match(fnSource(render, 'renderTabBar'), /data-pick-site="1"/);
  assert.match(fnSource(render, 'tabBarActive'), /state\.tab === 'finish'\) return 'mat'/);
  assert.match(css, /\.tabbar-in\{display:grid;grid-template-columns:repeat\(7,minmax\(0,1fr\)\)/);
});

test('입금 상태 알약: 완료 · 지연(예정일 지남) · 예정', () => {
  const todayStr = () => '2026-12-08';
  const payStateOf = new Function('todayStr', fnSource(settle, 'payStateOf') + '; return payStateOf;')(todayStr);
  assert.equal(payStateOf({ paid: true, date: '2026-01-01', amount: 1 }).cls, 'done');
  assert.equal(payStateOf({ date: '2026-11-20', amount: 1000 }).cls, 'late');
  assert.equal(payStateOf({ date: '2027-01-10', amount: 1000 }).cls, 'plan');
  assert.equal(payStateOf({ date: '2026-11-20', amount: 0 }).cls, 'plan');
  assert.equal(payStateOf({}).cls, 'plan');
});

test('세 화면이 공정표 카드(.pt-card · .ptc-*)와 요약 카드를 쓰고, 예전 동작 이름은 그대로', () => {
  const as = fnSource(render, 'asAdminItemHTML');
  assert.match(as, /uc-card pt-card/);
  for (const act of ['as-toggle', 'as-kakao-share', 'as-row-sms', 'as-del-ask']) assert.ok(as.includes(act), act);
  const asList = fnSource(render, 'asAdminHTML');
  assert.match(asList, /ucSumHTML\(/);
  for (const v of ["'all'", "'open'", "'done'", "'hold'"]) assert.ok(asList.includes("asChip(" + v), v);
  /* v40.47 — 추가견적 화면은 시안(#39288) 양식(요약·3서브탭·필터칩·수량 스텝퍼)으로 바뀌었고,
     저장·서명·입금 확인 같은 예전 동작 이름은 그대로 쓴다. */
  const chg = fnSource(render, 'changesAdminHTML');
  assert.match(chg, /cg-hero/);
  assert.match(chg, /cg-subtabs/);
  assert.match(chg, /cg-chips/);
  for (const act of ['chg-add', 'chg-confirm', 'chg-save-draft', 'chg-copy']) assert.ok(chg.includes(act), act);
  const chgRow = fnSource(render, 'chgRowHTML');
  for (const act of ['sign-open', 'chg-edit', 'chg-del-ask', 'chg-del-confirm', 'chg-paid']) assert.ok(chgRow.includes(act), act);
  const row = fnSource(settle, 'payRowHTML');
  assert.match(row, /payrow uc-card pt-card/);
  for (const k of ['.paid', '.amount', '.date', '.memo', 'pay-kakao', 'pay-sms', 'pay-extra-del']) assert.ok(row.includes(k), k);
  assert.match(fnSource(settle, 'paymentsCardHTML'), /paySumTopHTML\(p\)/);
  assert.match(fnSource(settle, 'updatePaySummary'), /payCardsSync\(form, p\)/);
  // 입금 스위치를 바꿀 때 알약 클래스를 지우지 않는다
  assert.doesNotMatch(events, /sw\.className = 'payswitch' \+/);
});

test('마감재 리스트 · 제안서에는 새 카드 클래스를 쓰지 않는다', () => {
  for (const f of ['public/js/app-finish.js']) assert.doesNotMatch(read(f), /uc-card|ucSumHTML/);
  assert.doesNotMatch(fnSource(render, 'changesCardHTML'), /uc-card/);
});
