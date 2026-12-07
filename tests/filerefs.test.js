// 백업·복구·정리에 쓰는 파일 목록(lib/filerefs.js) — 하나라도 빠지면 백업 ZIP 에서 파일이 사라진다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { stateFileRefs, stateFileSets } from '../lib/filerefs.js';

const ID = (c) => (c + '').repeat(20).slice(0, 32);
const P1 = ID('a'), P2 = ID('b'), P3 = ID('c'), P4 = ID('d'), P5 = ID('e'), P6 = ID('f'), P7 = ID('1'), P8 = ID('2'), P9 = ID('3');
const C1 = '11111111-2222-3333-4444-555555555555';
const W1 = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
const S1 = '99999999-8888-7777-6666-555555555555';

const state = {
  homeHeroImage: P9,
  sites: [
    {
      id: 'site_a',
      tasks: [
        { id: 't1', photos: [P1, P2], workOrders: [{ id: W1, name: '지시서.pdf', type: 'application/pdf', size: 1234 }] }
      ],
      contracts: [{ id: C1, name: '계약서.pdf', type: 'application/pdf', size: 99 }],
      asRequests: [{ id: 'as1', photos: [P3], donePhotos: [P4] }],
      finance: { expenses: [{ id: 'e1', receipts: [P5] }] },
      changes: [{ id: 'chg1', sig: S1 }],
      proposal: {
        images: { living: P6, __cover: P7 },
        slots: { 'living.wallpaper': { image: P8, brand: 'x' } },
        extras: { materials: [{ image: P1 }] },
        manual: { living: [{ image: P2 }] }
      }
    }
  ]
};

test('공정 사진·작업지시서·계약서·AS 사진·영수증·서명을 모두 센다', () => {
  const refs = stateFileRefs(state);
  const has = (kind, id) => refs.some((f) => f.kind === kind && f.id === id);
  assert.equal(has('photo', P1), true);
  assert.equal(has('photo', P2), true);
  assert.equal(has('photo', P3), true, 'AS 접수 사진');
  assert.equal(has('photo', P4), true, 'AS 처리 완료 사진');
  assert.equal(has('photo', P5), true, '지출 영수증');
  assert.equal(has('workorder', W1), true);
  assert.equal(has('contract', C1), true);
  assert.equal(has('signature', S1), true);
});

test('제안서 사진(대표·슬롯·추가·수기)과 홈 대표 이미지도 센다 — v39.88 이전 백업에서 빠지던 것', () => {
  const refs = stateFileRefs(state);
  const ids = refs.filter((f) => f.kind === 'photo').map((f) => f.id);
  for (const [name, id] of [['슬롯', P8], ['공간 대표', P6], ['현장 커버', P7], ['홈 대표', P9]]) {
    assert.ok(ids.includes(id), name + ' 사진이 빠졌습니다');
  }
  /* 같은 사진이 여러 자리에서 쓰여도 한 번만 */
  assert.equal(ids.filter((x) => x === P1).length, 1);
});

test('파일 id 가 아닌 값(카탈로그 http 주소 등)은 넣지 않는다', () => {
  const refs = stateFileRefs({ sites: [{ id: 's', tasks: [{ photos: ['https://example.com/a.jpg', '', null, 'short'] }], proposal: { images: { living: 'https://cdn.example.com/b.jpg' } } }] });
  assert.equal(refs.length, 0);
});

test('계약서·작업지시서는 이름·형식·크기를 함께 넘긴다', () => {
  const refs = stateFileRefs(state);
  const c = refs.find((f) => f.kind === 'contract');
  assert.equal(c.name, '계약서.pdf');
  assert.equal(c.type, 'application/pdf');
  assert.equal(c.size, 99);
  const w = refs.find((f) => f.kind === 'workorder');
  assert.equal(w.name, '지시서.pdf');
});

test('종류별 Set(stateFileSets) — 정리(pruneFiles)용', () => {
  const sets = stateFileSets(state);
  assert.equal(sets.photos.has(P1), true);
  assert.equal(sets.docs.has(C1), true);
  assert.equal(sets.workOrders.has(W1), true);
  assert.equal(sets.signatures.has(S1), true);
  assert.equal(sets.photos.has(C1), false);
});

test('빈 값·깨진 값에도 예외 없이 빈 목록', () => {
  for (const bad of [null, undefined, {}, { sites: null }, { sites: [null, 1, 'x'] }]) {
    assert.deepEqual(stateFileRefs(bad), []);
  }
});
