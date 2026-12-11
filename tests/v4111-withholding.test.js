// v41.11 — 원천세 3.3% 세법 절사 방식 (대표 결정 2026-12-11: 앞으로 저장되는 지출만 적용)
//   ① 계산: 절사(floor) = 소득세 3%에서 10원 미만 절사 + 지방세는 그 소득세의 10%에서 절사.
//      화면 미리보기와 서버가 모든 금액에서 같다. 기존 방식(반올림)은 taxMode 없는 지출에 그대로.
//   ② 저장: 새 지출에 taxMode 'floor'가 남고 다시 읽어도 금액이 같다.
//      기존 지출은 수정해도 방식이 바뀌지 않는다(과거 금액 불변).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { startApp } from './helpers/app-server.mjs';

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
function grab(src, name) {
  const at = src.indexOf('function ' + name + '(');
  assert.ok(at >= 0, name + ' 를 찾지 못했습니다');
  let depth = 0, i = src.indexOf('{', at);
  for (; i < src.length; i++) { if (src[i] === '{') depth++; else if (src[i] === '}' && --depth === 0) break; }
  return src.slice(at, i + 1);
}
const ctx = { WITHHOLDING_RATE: 0.033, MAX_AMOUNT: 99999999999 };
vm.createContext(ctx);
vm.runInContext(grab(read('api/schedule.js'), 'cleanExpenseAmount') + '\n'
  + grab(read('api/schedule.js'), 'computeExpense') + '\n'
  + grab(read('public/js/app-settle.js'), 'calcExpense'), ctx);

test('계산 — 절사 방식: 1,234,567원 → 40,730원 · 3,333,333원 → 109,980원 (기존 반올림과 다름)', () => {
  assert.equal(ctx.computeExpense('withholding', 1234567, false, 'floor').taxAmount, 40730);
  assert.equal(ctx.computeExpense('withholding', 3333333, false, 'floor').taxAmount, 109980);
  assert.equal(ctx.computeExpense('withholding', 1234567, false).taxAmount, 40741, '방식이 없으면 기존 반올림');
  assert.equal(ctx.computeExpense('withholding', 1234567, false, '').taxAmount, 40741);
  assert.equal(ctx.computeExpense('withholding', 1234567, false, 'floor').netPaid, 1234567 - 40730);
});

test('계산 — 절사 방식도 화면 미리보기와 서버가 모든 금액에서 같다', () => {
  let seed = 11;
  const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const amounts = [1, 9, 10, 99, 100, 333, 1000, 12345, 99999, 1234567, 3333333, 49999999];
  for (let i = 0; i < 2000; i++) amounts.push(Math.floor(rnd() * 50000000) + 1);
  for (const a of amounts) {
    const s = ctx.computeExpense('withholding', a, false, 'floor');
    const c = ctx.calcExpense('withholding', a, false, 'floor');
    assert.deepEqual({ ...c }, { ...s }, a + '원');
    assert.equal(s.taxAmount % 10, 0, '절사 방식 원천세는 10원 단위');
    assert.ok(s.taxAmount <= Math.round(a * 0.033), '절사는 반올림보다 크지 않다');
  }
});

test('저장 — 새 지출만 절사, 기존 지출은 수정해도 금액 불변', async () => {
  const app = await startApp({ env: { EDIT_PIN: '7015' } });
  const H = { 'Content-Type': 'application/json' };
  const post = async (body, token) => (await fetch(app.url + '/api/schedule', { method: 'POST', headers: Object.assign({}, H, token ? { Authorization: 'Bearer ' + token } : {}), body: JSON.stringify(body) })).json();
  try {
    const token = (await post({ action: 'login', pin: '7015' })).token;
    const doc = await (await fetch(app.url + '/api/schedule', { headers: { Authorization: 'Bearer ' + token } })).json();
    const siteId = doc.sites[0].id;
    const base = { action: 'add-expense', siteId, expense: { date: '2026-12-11', category: '인건비', vendor: '테스트', proofType: 'withholding', amountInput: 1234567 } };
    const legacy = (await post(base, token)).expense;
    assert.equal(legacy.taxAmount, 40741, '방식 없이 저장한 기존 지출은 반올림');
    assert.ok(!legacy.taxMode, '기존 지출에는 방식 표시가 없다');
    const floored = (await post({ ...base, expense: { ...base.expense, taxMode: 'floor' } }, token)).expense;
    assert.equal(floored.taxAmount, 40730, '새 지출은 절사');
    assert.equal(floored.taxMode, 'floor');
    /* 다시 읽어도(서버가 다시 계산해도) 둘 다 그대로 */
    const doc2 = await (await fetch(app.url + '/api/schedule', { headers: { Authorization: 'Bearer ' + token } })).json();
    const exps = doc2.sites[0].finance.expenses;
    assert.equal(exps.filter((e) => e.id === legacy.id)[0].taxAmount, 40741, '다시 읽어도 기존 지출 불변');
    assert.equal(exps.filter((e) => e.id === floored.id)[0].taxAmount, 40730, '다시 읽어도 새 지출 불변');
    /* 기존 지출을 절사로 보내며 수정해도 방식이 바뀌지 않는다 */
    const upd = await post({ action: 'update-expense', siteId, expense: { ...legacy, memo: '수정', taxMode: 'floor' } }, token);
    assert.ok(upd.ok !== false, JSON.stringify(upd).slice(0, 200));
    const doc3 = await (await fetch(app.url + '/api/schedule', { headers: { Authorization: 'Bearer ' + token } })).json();
    const after = doc3.sites[0].finance.expenses.filter((e) => e.id === legacy.id)[0];
    assert.equal(after.taxAmount, 40741, '기존 지출은 수정해도 반올림 유지');
    assert.ok(!after.taxMode);
    /* 새 지출을 방식 없이 수정해도 절사 유지 */
    await post({ action: 'update-expense', siteId, expense: { id: floored.id, date: '2026-12-11', category: '인건비', vendor: '테스트', proofType: 'withholding', amountInput: 1234567, memo: '수정2' } }, token);
    const doc4 = await (await fetch(app.url + '/api/schedule', { headers: { Authorization: 'Bearer ' + token } })).json();
    const after2 = doc4.sites[0].finance.expenses.filter((e) => e.id === floored.id)[0];
    assert.equal(after2.taxAmount, 40730, '새 지출은 수정해도 절사 유지');
    assert.equal(after2.taxMode, 'floor');
  } finally {
    await app.close();
  }
});
