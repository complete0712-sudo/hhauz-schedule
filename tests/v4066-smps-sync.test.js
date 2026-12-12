// v40.66(#40883) — 견적서 라인조명·마그네틱 수량이 바뀌면 조명 전원장치(SMPS, e107)가
// 그 자리에서 따라오는지. 화면 동작은 tools/v4066-smps.mjs(헤드리스 크롬)로 확인하고,
// 여기서는 수량·체크가 바뀌는 모든 경로가 SMPS 동기화를 거치는지 소스로 지킨다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const est = readFileSync(new URL('../public/js/app-estimate.js', import.meta.url), 'utf8');
const sw = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');
const html = (p) => readFileSync(new URL('../public/' + p, import.meta.url), 'utf8');

const fn = (name) => {
  const i = est.indexOf('function ' + name + '(');
  assert.ok(i >= 0, name + ' 함수가 없습니다');
  const j = est.indexOf('\nfunction ', i + 1);
  return est.slice(i, j < 0 ? est.length : j);
};

test('SMPS 는 라인조명·마그네틱 길이 합 ÷ 2(올림)로 맞춘다', () => {
  const src = fn('qaSyncSmps');
  assert.match(src, /Math\.ceil\(m \/ 2\)/, '수량은 길이 합 ÷ 2 올림이어야 합니다');
  assert.match(src, /qaSmpsLen\(e\)/, '길이 합은 라인조명·마그네틱 줄을 모두 더해야 합니다');
  assert.match(fn('estSmpsSrc'), /라인조명\|마그네틱/, '직접 추가한 라인조명·마그네틱 줄도 이름으로 잡아야 합니다');
  assert.match(src, /splice\(idx, 1\)/, '0m 가 되면 자동으로 담아 둔 SMPS 는 함께 빠져야 합니다');
  assert.match(src, /smpsOff/, '손으로 뺀 SMPS 는 다시 담지 않아야 합니다');
});

test('수량이 바뀌는 모든 경로가 SMPS 동기화를 부른다', () => {
  /* 체크·해제(담기/빼기) */
  assert.match(fn('estToggleItem'), /estSmpsFollow\(\)/, '품목 체크·해제 경로');
  /* 스텝퍼(-/+) */
  const step = est.slice(est.indexOf("case 'est-step'"), est.indexOf("case 'est-menu'"));
  assert.match(step, /estSmpsFollow\(\)/, '스텝퍼 경로');
  /* 수량 직접 입력 · 비우고 나갈 때 */
  const qtyInput = est.slice(est.indexOf("if (f === 'qty') qaMarkManual(line);"), est.indexOf("estRefreshNumbers();", est.indexOf("if (f === 'qty') qaMarkManual(line);")));
  assert.match(qtyInput, /estSmpsFollow\(\)/, '수량 입력칸 경로');
  /* 줄 삭제 · 공종 전체 선택 · 직접 추가 */
  assert.match(est.slice(est.indexOf("case 'est-del-line'"), est.indexOf("case 'est-add-top'")), /estSmpsFollow\(\)/, '줄 삭제 경로');
  assert.match(fn('estTradeToggleAll'), /estSmpsFollow\(\)/, '공종 전체 선택 경로');
  assert.match(fn('estAddItem'), /estSmpsFollow\(\)/, '직접 추가 경로');
  /* 수량 다시 채우기 */
  assert.match(fn('qaRefill'), /qaSyncSmps\(e, !!all\)/, '수량 다시 채우기 경로');
});

test('입력 중에는 전체를 다시 그리지 않고 SMPS 줄만 고친다', () => {
  const place = fn('estSmpsPlace');
  assert.match(place, /outerHTML = estLineRowHTML\(line\)/, '체크 전 줄을 담은 줄로 바꿔 끼워야 합니다');
  assert.match(place, /estRebuildItemsBody\(\)/, '줄이 아예 없을 때만 다시 그려야 합니다');
  const rebuild = fn('estRebuildItemsBody');
  assert.match(rebuild, /keep\.sel/, '다시 그려도 커서 위치를 되돌려야 합니다(입력 중 끊김 방지)');
});

test('판 번호 v41.18 — 화면·서비스워커·매니페스트가 같다', () => {
  assert.match(sw, /const CACHE = 'ohu-schedule-v41\.18'/);
  for (const p of ['admin.html', 'index.html', 'partner.html']) {
    const vs = [...html(p).matchAll(/\/(?:js|css)\/[\w.-]+\?v=([\w.-]+)/g)].map((m) => m[1]);
    assert.ok(vs.length >= 10);
    assert.equal(new Set(vs).size, 1, p + ' 의 ?v= 판이 서로 다릅니다: ' + [...new Set(vs)].join(', '));
    assert.equal(vs[0], '41.18', p + ' 판 번호가 41.18 가 아닙니다');
  }
});
