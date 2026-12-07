// 실제 핸들러 통합 점검 — 인증 경계 · 고객/시공자 권한 · 백업·복구 최소 흐름.
// 가짜 Upstash REST(tests/helpers) 위에서 api/*.js 를 Vercel 과 같은 모양으로 호출한다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startApp } from './helpers/app-server.mjs';

const app = await startApp({ env: { EDIT_PIN: '7015' } });

async function call(method, path, { token, body, headers } = {}) {
  const h = Object.assign({}, headers || {});
  if (token) h.Authorization = 'Bearer ' + token;
  if (body !== undefined) h['Content-Type'] = 'application/json';
  const res = await fetch(app.url + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
  const ab = await res.arrayBuffer();
  let json = null;
  try { json = JSON.parse(Buffer.from(ab).toString('utf8')); } catch (e) { json = null; }
  return { status: res.status, body: json, buf: Buffer.from(ab), headers: res.headers };
}

const token = (await call('POST', '/api/schedule', { body: { action: 'login', pin: '7015' } })).body.token;
const created = await call('POST', '/api/schedule', { token, body: { action: 'create-site', site: { name: '통합검증', start: '2026-12-10', end: '2026-12-20' } } });
const site = created.body.sites.find((s) => s.name === '통합검증');

test('관리자 토큰 없이는 데이터를 바꿀 수 없다', async () => {
  for (const body of [
    { action: 'create-site', site: { name: '몰래' } },
    { action: 'save-tasks', siteId: site.id, tasks: [] },
    { action: 'delete-site', id: site.id },
    { action: 'save-team-event', event: { title: 'x', start: '2026-12-11' } },
    { action: 'revoke-tokens' }
  ]) {
    const r = await call('POST', '/api/schedule', { body });
    assert.equal(r.status, 401, body.action);
  }
});

test('백업·거래처·자재·프리셋·계약서 AI·파일 쓰기는 토큰 없이 401', async () => {
  const paths = [['GET', '/api/backup'], ['POST', '/api/backup'], ['GET', '/api/contacts'],
    ['GET', '/api/materials'], ['GET', '/api/worker-presets'], ['GET', '/api/finish-items'],
    ['POST', '/api/contract-parse'], ['POST', '/api/photo'], ['DELETE', '/api/photo?id=aaaaaaaaaaaaaaaaaaaaaaaa']];
  for (const [method, path] of paths) {
    const r = await call(method, path, { body: method === 'GET' ? undefined : {} });
    assert.ok(r.status === 401 || r.status === 403, method + ' ' + path + ' → ' + r.status);
  }
});

test('익명 응답에는 현장 목록·팀 데이터가 없다', async () => {
  const r = await call('GET', '/api/schedule');
  assert.equal(r.status, 200);
  assert.equal(r.body.sites.length, 0);
  assert.equal(r.body.teamEvents, undefined);
});

test('고객 링크는 그 현장 하나만 — 금액·계약서·시공자 키 없음', async () => {
  const link = await call('POST', '/api/schedule', { token, body: { action: 'client-link', siteId: site.id } });
  const page = await call('GET', '/api/schedule?c=' + encodeURIComponent(link.body.clientKey));
  assert.equal(page.body.sites.length, 1);
  assert.equal(page.body.sites[0].id, site.id);
  const one = page.body.sites[0];
  assert.equal(one.partnerKey, undefined);
  assert.equal(one.contracts, undefined);
  assert.equal(one.finance, undefined);
  assert.equal(page.body.teamRequests, undefined);
});

test('시공자 링크는 그 현장 하나만 — 정산·계약·팀 없음, 남의 현장 수정 403', async () => {
  const full = (await call('GET', '/api/schedule', { token })).body;
  const me = full.sites.find((s) => s.id === site.id);
  const page = await call('GET', '/api/schedule?partner=1&site=' + site.id + '&k=' + me.partnerKey);
  assert.equal(page.body.sites.length, 1);
  const one = page.body.sites[0];
  assert.equal(one.payments, undefined);
  assert.equal(one.contracts, undefined);
  assert.equal(one.clientPhone, undefined);
  const hdr = { 'X-Partner-Site': site.id, 'X-Partner-Key': me.partnerKey };
  const upd = await call('POST', '/api/schedule', { headers: hdr, body: { action: 'update-site', site: { id: site.id, name: '반장수정' } } });
  assert.equal(upd.status, 403);
});

test('다른 현장의 동·호수 토큰으로는 그 현장 밖의 일을 못 한다', async () => {
  const other = await call('POST', '/api/schedule', { token, body: { action: 'create-site', site: { name: '통합검증2', start: '2026-12-10', end: '2026-12-20' } } });
  const s2 = other.body.sites.find((s) => s.name === '통합검증2');
  await call('POST', '/api/schedule', { token, body: { action: 'update-site', site: { id: site.id, name: site.name, start: '2026-12-10', end: '2026-12-20', viewPin: '101동 1001호' } } });
  const u = await call('POST', '/api/schedule', { body: { action: 'unlock-site', siteId: site.id, pin: '101동 1001호' } });
  assert.equal(u.status, 200);
  const hdr = { 'X-Site-Tokens': JSON.stringify({ [site.id]: u.body.siteToken }) };
  const r = await call('POST', '/api/schedule', { headers: hdr, body: { action: 'save-tasks', siteId: s2.id, tasks: [] } });
  assert.equal(r.status, 401);
});

test('백업 → 저장소 비우기 → 복구: 데이터·파일이 그대로 돌아온다', async () => {
  /* 사진 한 장을 공정에 붙인다 */
  const img = Buffer.concat([Buffer.from([0xFF, 0xD8, 0xFF, 0xE0]), Buffer.alloc(1200, 7), Buffer.from([0xFF, 0xD9])]);
  const up = await call('POST', '/api/photo', { token, body: { kind: 'photo', data: 'data:image/jpeg;base64,' + img.toString('base64') } });
  const photoId = up.body.id;
  const cur = (await call('GET', '/api/schedule', { token })).body.sites.find((s) => s.id === site.id);
  const tasks = cur.tasks.map((t, i) => (i === 0 ? Object.assign({}, t, { photos: [photoId] }) : t));
  await call('POST', '/api/schedule', { token, body: { action: 'save-tasks', siteId: site.id, tasks } });

  const bk = (await call('GET', '/api/backup', { token })).body;
  assert.equal(bk.format, 'hhauz-full-backup');
  assert.ok(bk.files.some((f) => f.kind === 'photo' && f.id === photoId), '백업 파일 목록에 사진이 있어야 합니다');

  /* 저장소를 비우기 전에 파일 바이트를 모두 받아 둔다(복구는 이 바이트로 다시 올린다). */
  const files = bk.files;
  const kept = new Map();
  for (const f of files) {
    const r = await fetch(app.url + '/api/photo?kind=' + f.kind + '&id=' + f.id, { headers: { Authorization: 'Bearer ' + token } });
    assert.equal(r.status, 200, '백업 파일 내려받기 ' + f.kind);
    kept.set(f.kind + ':' + f.id, Buffer.from(await r.arrayBuffer()));
  }
  for (const k of app.redis.keys()) app.redis.del(k);
  for (const f of files) {
    const src = kept.get(f.kind + ':' + f.id);
    const mime = f.kind === 'contract' || f.kind === 'workorder' ? 'application/pdf' : (f.kind === 'signature' ? 'image/png' : 'image/jpeg');
    const r = await call('POST', '/api/backup', { token, body: { action: 'restore-file', kind: f.kind, id: f.id, type: mime, data: 'data:' + mime + ';base64,' + src.toString('base64') } });
    assert.equal(r.body.ok, true, f.kind + ':' + f.id);
  }
  const rs = await call('POST', '/api/backup', { token, body: { action: 'restore-state', state: bk.state } });
  assert.equal(rs.status, 200);
  assert.equal(rs.body.verified, true, JSON.stringify(rs.body.error));
  assert.equal(rs.body.complete, true, 'missing=' + JSON.stringify(rs.body.missing));

  const after = (await call('GET', '/api/schedule', { token })).body;
  const back = after.sites.find((s) => s.id === site.id);
  assert.equal(back.tasks[0].photos[0], photoId);
  const photoBack = await call('GET', '/api/photo?id=' + photoId);
  assert.equal(photoBack.status, 200);
  assert.ok(photoBack.buf.equals(img), '사진 바이트가 같아야 합니다');
});

test('v39.92 — 전체 백업으로 복구해도 팀 캘린더·신청서·회사 계좌가 지워지지 않는다', async () => {
  const ev = await call('POST', '/api/schedule', { token, body: { action: 'save-team-event', event: { title: '복구검증 일정', start: '2026-12-21', end: '2026-12-21', label: '점검' } } });
  assert.equal(ev.status, 200);
  const rq = await call('POST', '/api/schedule', { token, body: { action: 'save-team-request', request: { kind: 'leave', subtype: '연차', memberName: '복구검증', start: '2026-12-23', end: '2026-12-23', reason: '검증' } } });
  assert.equal(rq.status, 200);
  const bk = (await call('GET', '/api/backup', { token })).body;
  assert.ok(Array.isArray(bk.state.teamEvents) && bk.state.teamEvents.length > 0, '백업에 팀 일정이 있어야 합니다');
  const rs = await call('POST', '/api/backup', { token, body: { action: 'restore-state', state: bk.state } });
  assert.equal(rs.status, 200);
  assert.equal(rs.body.verified, true);
  const after = (await call('GET', '/api/backup', { token })).body.state;
  for (const k of Object.keys(bk.state)) {
    if (k === 'rev' || k === 'updatedAt') continue;
    assert.deepEqual(after[k], bk.state[k], k + ' 값이 복구 후에도 같아야 합니다');
  }
  /* 팀 기능이 생기기 전 ZIP(최상위에 sites 만) — 지금 팀 데이터는 그대로 둔다. */
  const old = { version: 1, rev: 1, sites: bk.state.sites };
  const rs2 = await call('POST', '/api/backup', { token, body: { action: 'restore-state', state: old } });
  assert.equal(rs2.status, 200);
  const after2 = (await call('GET', '/api/backup', { token })).body.state;
  assert.deepEqual(after2.teamEvents, bk.state.teamEvents, '옛 백업 복구 뒤에도 팀 일정이 남아야 합니다');
  assert.deepEqual(after2.teamRequests, bk.state.teamRequests);
});

test('v39.92 — 같은 현장 만들기를 두 번 보내도(두 번 탭·재전송) 현장은 하나만 생긴다', async () => {
  const s = { id: 'site_dupcheck1', name: '중복방지검증', start: '2026-12-01', end: '2026-12-31' };
  await Promise.all([
    call('POST', '/api/schedule', { token, body: { action: 'create-site', site: s } }),
    call('POST', '/api/schedule', { token, body: { action: 'create-site', site: s } })
  ]);
  const again = await call('POST', '/api/schedule', { token, body: { action: 'create-site', site: s } });
  assert.equal(again.status, 200);
  const st = (await call('GET', '/api/schedule', { token })).body;
  assert.equal(st.sites.filter((x) => x.name === '중복방지검증').length, 1);
});

test('v39.92 — 달력에 없는 공정 날짜(2/31·13월)는 빈 날짜로 저장된다', async () => {
  const r = await call('POST', '/api/schedule', { token, body: { action: 'save-tasks', siteId: site.id,
    tasks: [{ id: 'bad-day', name: '이상날짜', start: '2026-02-31', end: '2026-13-01' }, { id: 'ok-day', name: '정상', start: '2026-12-10', end: '2026-12-12' }] } });
  assert.equal(r.status, 200);
  const s = r.body.sites.find((x) => x.id === site.id);
  const bad = s.tasks.find((t) => t.id === 'bad-day');
  const ok = s.tasks.find((t) => t.id === 'ok-day');
  assert.equal(bad.start, ''); assert.equal(bad.end, '');
  assert.equal(ok.start, '2026-12-10'); assert.equal(ok.end, '2026-12-12');
});

test('거래처 — 두 기기가 동시에 다른 거래처를 저장해도 둘 다 남는다', async () => {
  const [a, b] = await Promise.all([
    call('POST', '/api/contacts', { token, body: { action: 'save', contact: { company: '동시상회A', phone: '010-1' } } }),
    call('POST', '/api/contacts', { token, body: { action: 'save', contact: { company: '동시상회B', phone: '010-2' } } })
  ]);
  assert.equal(a.status, 200);
  assert.equal(b.status, 200);
  const list = (await call('GET', '/api/contacts', { token })).body.contacts;
  assert.ok(list.some((c) => c.company === '동시상회A'));
  assert.ok(list.some((c) => c.company === '동시상회B'));
});

test('팀 일정 — 같은 내용을 동시에 두 번 저장해도 한 건만', async () => {
  const ev = { title: '통합 회의', label: '회의', start: '2026-12-15', end: '2026-12-15', members: [] };
  await Promise.all([
    call('POST', '/api/schedule', { token, body: { action: 'save-team-event', event: Object.assign({}, ev) } }),
    call('POST', '/api/schedule', { token, body: { action: 'save-team-event', event: Object.assign({}, ev) } })
  ]);
  const after = (await call('GET', '/api/schedule', { token })).body;
  assert.equal(after.teamEvents.filter((e) => e.title === '통합 회의').length, 1);
});

test('보안 헤더 — CSP·HSTS·nosniff 가 실제 응답에 붙는다', async () => {
  const r = await call('GET', '/');
  const csp = r.headers.get('content-security-policy') || '';
  assert.match(csp, /default-src 'self'/);
  assert.match(csp, /object-src 'none'/);
  assert.match(csp, /https:\/\/cdn\.jsdelivr\.net/);
  assert.ok(r.headers.get('strict-transport-security'));
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
});

test.after(async () => {
  await app.close();
});
