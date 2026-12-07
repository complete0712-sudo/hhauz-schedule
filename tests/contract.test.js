// 계약서 텍스트 파서 — 금액·날짜·JSON 추출 회귀 테스트
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseKoreanAmount, findAmount, findDate, parseContractText, extractJson, money
} from '../lib/contract.js';

test('parseKoreanAmount: 한글·숫자 혼합 금액', () => {
  assert.equal(parseKoreanAmount('일금 사천만 원정'), 40000000);
  assert.equal(parseKoreanAmount('삼억오천만'), 350000000);
  assert.equal(parseKoreanAmount('4천만'), 40000000);
  assert.equal(parseKoreanAmount('12,345'), 12345);
});

test('parseKoreanAmount: 읽을 수 없으면 null', () => {
  assert.equal(parseKoreanAmount('abc'), null);
  assert.equal(parseKoreanAmount(''), null);
  assert.equal(parseKoreanAmount(null), null);
});

test('findAmount: 숫자 금액과 한글 금액', () => {
  const a = findAmount('계약금 ₩ 40,000,000 원');
  assert.equal(a.amount, 40000000);
  assert.equal(a.kind, 'digits');
  const b = findAmount('사천만 원정');
  assert.equal(b.amount, 40000000);
  assert.equal(b.kind, 'korean');
});

test('findAmount: 연도(2026)를 금액으로 읽지 않는다', () => {
  assert.equal(findAmount('2026년 착공'), null);
});

test('findDate: 연도 유무와 assumedYear', () => {
  assert.deepEqual(
    (({ date, assumedYear }) => ({ date, assumedYear }))(findDate('2026년 3월 5일', 2026)),
    { date: '2026-03-05', assumedYear: false }
  );
  const noYear = findDate('3월 5일', 2026);
  assert.equal(noYear.date, '2026-03-05');
  assert.equal(noYear.assumedYear, true);
});

test('findDate: 없는 날짜·날짜 없음은 null', () => {
  assert.equal(findDate('2026.13.40', 2026), null);
  assert.equal(findDate('없음', 2026), null);
});

test('extractJson: 코드 울타리·문자열 속 중괄호 처리', () => {
  const raw = '설명 ```json\n{"a":{"b":"}"}}\n``` 끝';
  assert.deepEqual(extractJson(raw), { a: { b: '}' } });
  assert.equal(extractJson('json 없음'), null);
  assert.equal(extractJson('{깨진'), null);
});

test('money: 천 단위 콤마', () => {
  assert.equal(money(1234567), '1,234,567');
  assert.equal(money(0), '0');
  assert.equal(money('x'), '0');
});

test('parseContractText: 총액·착수금·잔금을 항목별로 집는다', () => {
  const r = parseContractText(
    '총 계약금액: 80,000,000원\n계약금 8,000,000원 2026년 3월 5일\n잔금 40,000,000원 2026-06-30'
  );
  assert.equal(r.total, 80000000);
  const by = Object.fromEntries(r.items.map((i) => [i.key, i]));
  assert.equal(by.deposit.amount, 8000000);
  assert.equal(by.deposit.date, '2026-03-05');
  assert.equal(by.balance.amount, 40000000);
  assert.equal(by.balance.date, '2026-06-30');
  assert.equal(by.preDeposit.found, false);
});
