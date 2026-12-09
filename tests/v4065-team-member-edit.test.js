// v40.65 — 직원등록 수정(#40577): 이름·직책·연락처를 id 로 고치고, 이름을 바꾸면
// 달력 일정 참석자 · 사내 신청서 신청자 이름도 함께 바뀌는지 실제 핸들러로 확인한다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startApp } from './helpers/app-server.mjs';

const app = await startApp({ env: { EDIT_PIN: '4030' } });

async function call(method, path, { token, body } = {}) {
  const h = {};
  if (token) h.Authorization = 'Bearer ' + token;
  if (body !== undefined) h['Content-Type'] = 'application/json';
  const res = await fetch(app.url + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
}
const post = (token, body) => call('POST', '/api/schedule', { token, body });

const token = (await post(undefined, { action: 'login', pin: '4030' })).body.token;

test('직원 수정 — id 로 이름·직책·연락처를 고치고 줄은 늘지 않는다', async () => {
  const added = await post(token, { action: 'save-team-member', member: { name: '김철수', role: '사원', phone: '010-1111-2222' } });
  assert.equal(added.status, 200);
  const id = added.body.memberId;
  const before = added.body.teamMembers.find((m) => m.id === id);
  assert.equal(before.phone, '010-1111-2222');

  const edited = await post(token, { action: 'save-team-member', member: { id, name: '김철수', role: '현장실장', phone: '010-3333-4444' } });
  assert.equal(edited.status, 200);
  const same = edited.body.teamMembers.filter((m) => m.name === '김철수');
  assert.equal(same.length, 1, '수정이 새 줄을 만들면 안 된다');
  assert.equal(same[0].id, id);
  assert.equal(same[0].role, '현장실장');
  assert.equal(same[0].phone, '010-3333-4444');
});

test('직원 이름을 바꾸면 달력 참석자 · 신청서 신청자 이름도 함께 바뀐다', async () => {
  const reg = await post(token, { action: 'save-team-member', member: { name: '박영희', role: '대리' } });
  const id = reg.body.memberId;

  const ev = await post(token, { action: 'save-team-event', event: { title: '주간회의', label: '회의', start: '2026-12-11', end: '2026-12-11', members: ['박영희'] } });
  assert.equal(ev.status, 200);
  const req = await post(token, { action: 'save-team-request', request: { kind: 'leave', memberName: '박영희', subtype: '연차', start: '2026-12-15', end: '2026-12-15' } });
  assert.equal(req.status, 200);

  const renamed = await post(token, { action: 'save-team-member', member: { id, name: '박영숙', role: '대리' } });
  assert.equal(renamed.status, 200);
  assert.equal(renamed.body.teamMembers.some((m) => m.name === '박영희'), false);

  const meeting = renamed.body.teamEvents.find((e) => e.title === '주간회의');
  assert.deepEqual(meeting.members, ['박영숙'], '달력 참석자 이름이 함께 바뀌어야 한다');
  const leave = renamed.body.teamRequests.find((r) => r.memberName === '박영숙');
  assert.ok(leave, '신청서 신청자 이름이 함께 바뀌어야 한다');
  assert.equal(leave.start, '2026-12-15');
  /* 신청서가 만든 달력 일정 제목도 새 이름으로 */
  const leaveEvent = renamed.body.teamEvents.find((e) => e.requestId && e.title.indexOf('박영') === 0);
  if (leaveEvent) assert.equal(leaveEvent.title.indexOf('박영숙 ') === 0, true, '신청서 일정 제목도 새 이름이어야 한다');
});

test('같은 이름의 직원은 둘로 저장되지 않는다', async () => {
  const a = await post(token, { action: 'save-team-member', member: { name: '이민수' } });
  const b = await post(token, { action: 'save-team-member', member: { name: '최민수' } });
  const aId = a.body.memberId, bId = b.body.memberId;
  const clash = await post(token, { action: 'save-team-member', member: { id: bId, name: '이민수' } });
  assert.equal(clash.status, 400);
  const list = (await call('GET', '/api/schedule', { token })).body.teamMembers;
  assert.equal(list.find((m) => m.id === aId).name, '이민수');
  assert.equal(list.find((m) => m.id === bId).name, '최민수');
});

test('이름 없이 저장하면 거절한다', async () => {
  const r = await post(token, { action: 'save-team-member', member: { name: '  ', role: '사원' } });
  assert.equal(r.status, 400);
});

test.after(() => app.close());
