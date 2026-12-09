// v40.49 — v40.48 배포 검토에서 나온 문제들이 다시 생기지 않게 지킨다.
//   ① 저장이 겹쳐도(서버가 두 저장을 합칠 때) 홈 카테고리 설정이 사라지지 않는다
//   ② 공개 저장소의 스크립트에 관리자 비밀번호를 적지 않는다
//   ③ 견적서를 열기만 해서는 수량·금액이 바뀌지 않는다
//   ④ 홈 설정 저장 응답이 늦게 와도, 그사이 바꾼 값을 옛 값으로 덮지 않는다
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { startApp } from './helpers/app-server.mjs';

const app = await startApp({ env: { EDIT_PIN: '482913' } });
after(() => app.close());

async function call(method, path, { token, body } = {}) {
  const h = { Accept: 'application/json' };
  if (token) h.Authorization = 'Bearer ' + token;
  if (body !== undefined) h['Content-Type'] = 'application/json';
  const res = await fetch(app.url + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch (e) { json = null; }
  return { status: res.status, body: json, text };
}

const login = await call('POST', '/api/schedule', { body: { action: 'login', pin: '482913' } });
assert.equal(login.status, 200, login.text);
const token = login.body.token;

const LAYOUT = { v: 1, cats: [
  { id: 'site', title: '우리 현장', icon: 'schedule', hidden: false, tiles: ['공정표'] },
  { id: 'u1', title: '자주 쓰는 것', icon: 'menu', hidden: true, tiles: [] }
] };

test('① 다른 저장과 동시에 일어나도 홈 카테고리 설정이 남는다', async () => {
  const s = await call('POST', '/api/schedule', { token, body: { action: 'save-home-layout', token, homeLayout: LAYOUT } });
  assert.equal(s.status, 200, s.text);
  assert.equal(s.body.homeLayout.cats[0].title, '우리 현장');

  /* 현장 만들기 8건을 한꺼번에 — 서로 부딪혀 서버가 합치기(mergeDoc)를 여러 번 한다. */
  const made = await Promise.all(Array.from({ length: 8 }, (_, i) => call('POST', '/api/schedule', {
    token, body: { action: 'create-site', token, site: { name: '동시저장 ' + i, start: '2026-12-01', end: '2027-01-31' } }
  })));
  made.forEach((r) => assert.equal(r.status, 200, r.text));

  const full = await call('GET', '/api/schedule', { token });
  const names = full.body.sites.map((x) => x.name);
  for (let i = 0; i < 8; i++) assert.ok(names.includes('동시저장 ' + i), '현장 ' + i + ' 저장');
  assert.ok(full.body.homeLayout, '홈 설정이 사라지면 안 된다');
  assert.deepEqual(full.body.homeLayout.cats.map((c) => c.id + ':' + c.title + ':' + c.hidden),
    ['site:우리 현장:false', 'u1:자주 쓰는 것:true']);
});

test('① 홈 설정 저장과 현장 저장이 겹쳐도 둘 다 남는다', async () => {
  const next = { v: 1, cats: [{ id: 'site', title: '바뀐 이름', icon: 'schedule', hidden: false, tiles: [] }] };
  const rs = await Promise.all([
    call('POST', '/api/schedule', { token, body: { action: 'create-site', token, site: { name: '겹침 A', start: '2026-12-01', end: '2027-01-31' } } }),
    call('POST', '/api/schedule', { token, body: { action: 'save-home-layout', token, homeLayout: next } }),
    call('POST', '/api/schedule', { token, body: { action: 'create-site', token, site: { name: '겹침 B', start: '2026-12-01', end: '2027-01-31' } } })
  ]);
  rs.forEach((r) => assert.equal(r.status, 200, r.text));
  const full = await call('GET', '/api/schedule', { token });
  assert.equal(full.body.homeLayout && full.body.homeLayout.cats[0].title, '바뀐 이름');
  const names = full.body.sites.map((x) => x.name);
  assert.ok(names.includes('겹침 A') && names.includes('겹침 B'));
});

test('② tools/ · scripts/ 스크립트에 비밀번호 숫자를 직접 적지 않는다', () => {
  const bad = [];
  for (const dir of ['tools', 'scripts']) {
    for (const f of readdirSync(new URL('../' + dir + '/', import.meta.url))) {
      if (!/\.(mjs|cjs|js|py)$/.test(f)) continue;
      const s = readFileSync(new URL('../' + dir + '/' + f, import.meta.url), 'utf8');
      const m = s.match(/(?:pin\s*:\s*|PIN\s*=\s*|spPin[\s\S]{0,160}?value\s*=\s*)['"]\d{6,}['"]/);
      if (m) bad.push(dir + '/' + f + ' → ' + m[0]);
    }
  }
  assert.deepEqual(bad, [], '실행할 때 HHAUZ_PIN 환경변수로 넣어 주세요');
});

test('② 실제 사이트를 건드리는 스크립트는 HHAUZ_LIVE=1 없이는 멈춘다', () => {
  for (const f of readdirSync(new URL('../tools/', import.meta.url))) {
    if (!/\.mjs$/.test(f)) continue;
    const s = readFileSync(new URL('../tools/' + f, import.meta.url), 'utf8');
    if (!/hhauz-schedule\.vercel\.app/.test(s)) continue;
    assert.match(s, /HHAUZ_LIVE/, f);
  }
});

const est = readFileSync(new URL('../public/js/app-estimate.js', import.meta.url), 'utf8');

test('③ 견적서를 열 때 수량을 몰래 고쳐 저장하지 않는다', () => {
  const m = est.match(/var qtyFixed[\s\S]{0,600}/);
  assert.equal(m, null, '열기만 해도 수량 0 을 1·평수로 바꾸던 코드');
  assert.doesNotMatch(est, /EST\.dirty = qtyFixed/);
});

const photos = readFileSync(new URL('../public/js/app-photos.js', import.meta.url), 'utf8');

test('④ 홈 설정 저장 응답은 그사이 바뀐 값이 없을 때만 받아들인다', () => {
  const fl = photos.slice(photos.indexOf('function homeLayoutFlush'), photos.indexOf('function homeLayoutEdit'));
  assert.match(fl, /homeSaveSeq/, '보낸 판 번호를 기억한다');
  assert.match(fl, /sentSeq === homeSaveSeq/, '응답을 받을 때 판 번호를 비교한다');
  const wr = photos.slice(photos.indexOf('function homeLayoutWrite'), photos.indexOf('function homeLayoutSaveSoon'));
  assert.match(wr, /homeSaveSeq\+\+/, '바꿀 때마다 판 번호를 올린다');
});

test('⑤ 앱 설치 색(theme_color)이 지금 앱 색과 같다', () => {
  const man = JSON.parse(readFileSync(new URL('../public/manifest.json', import.meta.url), 'utf8'));
  assert.notEqual(man.theme_color.toUpperCase(), '#F7F4EE', '예전 베이지');
});
