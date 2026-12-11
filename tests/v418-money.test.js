// v41.8 — 5단계 계산 검증: 지출(세금계산서 · 원천징수 3.3% · 간이 · 카드) 금액 계산이
//   화면 미리보기(app-settle.js calcExpense)와 서버 저장값(api/schedule.js computeExpense)에서 1원도 다르지 않은지,
//   그리고 금액 규칙(공급가 + 세액 = 실지급, 부가세 포함 금액 = 공급가 + 부가세)이 모든 금액에서 맞는지.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
function grab(src, name) {
  const at = src.indexOf('function ' + name + '(');
  assert.ok(at >= 0, name + ' 를 찾지 못했습니다');
  let depth = 0, i = src.indexOf('{', at);
  for (; i < src.length; i++) { if (src[i] === '{') depth++; else if (src[i] === '}' && --depth === 0) break; }
  return src.slice(at, i + 1);
}
const server = read('api/schedule.js');
const ctx = { WITHHOLDING_RATE: 0.033, MAX_AMOUNT: 99999999999 };
vm.createContext(ctx);
vm.runInContext(grab(server, 'cleanExpenseAmount') + '\n' + grab(server, 'computeExpense') + '\n' + grab(read('public/js/app-settle.js'), 'calcExpense'), ctx);

test('지출 계산 — 화면 미리보기와 서버 저장값이 모든 금액에서 같다', () => {
  let seed = 7;
  const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const amounts = [1, 9, 10, 11, 99, 100, 101, 999, 1000, 1001, 12345, 99999, 1100000, 1234567, 33333333];
  for (let i = 0; i < 3000; i++) amounts.push(Math.floor(rnd() * 50000000) + 1);
  let n = 0;
  for (const a of amounts) {
    for (const [pt, vi] of [['tax', true], ['tax', false], ['withholding', false], ['simple', false], ['card', false]]) {
      const s = ctx.computeExpense(pt, a, vi);
      const c = ctx.calcExpense(pt, a, vi);
      assert.deepEqual({ ...c }, { ...s }, pt + (vi ? '(포함)' : '') + ' ' + a + '원');
      if (pt === 'tax' && vi) assert.equal(s.supplyAmount + s.taxAmount, a, '부가세 포함: 공급가 + 부가세 = 입력 금액');
      if (pt === 'tax' && !vi) assert.equal(s.netPaid, s.supplyAmount + s.taxAmount);
      if (pt === 'withholding') { assert.equal(s.netPaid, a - s.taxAmount); assert.ok(Math.abs(s.taxAmount - a * 0.033) <= 0.5); }
      n++;
    }
  }
  assert.ok(n > 15000);
});
