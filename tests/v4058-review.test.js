// v40.58 — v40.48 배포 검토에서 나온 문제와 직원별 홈 설정을 지킨다.
//   ① 저장이 겹쳐도(서버가 두 저장을 합칠 때) 홈 카테고리 설정이 사라지지 않는다
//   ② 공개 저장소의 스크립트에 관리자 비밀번호를 적지 않는다
//   ③ 견적서를 열기만 해서는 수량·금액이 바뀌지 않는다
//   ④ 홈 설정 저장 응답이 늦게 와도, 그사이 바꾼 값을 옛 값으로 덮지 않는다
//   ⑥ 직원마다 홈 설정을 따로 저장하고, 다른 직원·회사 공통 설정은 건드리지 않는다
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

test('⑤ 앱 설치 색(theme_color)이 지금 로딩창 바탕색과 같다', () => {
  const man = JSON.parse(readFileSync(new URL('../public/manifest.json', import.meta.url), 'utf8'));
  const css = readFileSync(new URL('../public/css/app.css', import.meta.url), 'utf8');
  const sp = [...css.matchAll(/html body #hhauzSplash\{background:(#[0-9A-Fa-f]{6})\}/g)].map((m) => m[1]).pop();
  assert.ok(sp, '로딩창 바탕색');
  assert.equal(man.theme_color.toUpperCase(), sp.toUpperCase());
  assert.equal(man.background_color.toUpperCase(), sp.toUpperCase());
  const idx = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  assert.match(idx, new RegExp('<meta name="theme-color" content="' + sp + '">', 'i'));
});

/* ---------- ⑥ 직원별 홈 ---------- */
async function addMember(name) {
  const r = await call('POST', '/api/schedule', { token, body: { action: 'save-team-member', token, member: { name } } });
  assert.equal(r.status, 200, r.text);
  return r.body.memberId;
}
const lay = (title) => ({ v: 1, cats: [{ id: 'site', title, icon: 'schedule', hidden: false, tiles: ['공정표'] }] });
const saveFor = (memberId, homeLayout) => call('POST', '/api/schedule', { token, body: { action: 'save-home-layout', token, memberId, homeLayout } });

test('⑥ 직원 A 의 홈을 바꿔도 직원 B · 회사 공통 홈은 그대로', async () => {
  const A = await addMember('홈시험 김');
  const B = await addMember('홈시험 이');
  assert.ok(A && B && A !== B);
  const common = await call('GET', '/api/schedule', { token });
  const commonBefore = JSON.stringify(common.body.homeLayout);

  let r = await saveFor(A, lay('김 현장'));
  assert.equal(r.status, 200, r.text);
  r = await saveFor(B, lay('이 현장'));
  assert.equal(r.status, 200, r.text);

  const full = await call('GET', '/api/schedule', { token });
  assert.equal(full.body.homeLayouts[A].cats[0].title, '김 현장');
  assert.equal(full.body.homeLayouts[B].cats[0].title, '이 현장');
  assert.equal(JSON.stringify(full.body.homeLayout), commonBefore, '회사 공통 홈은 그대로');

  /* A 를 처음 상태로(null) — B 는 그대로 */
  r = await saveFor(A, null);
  assert.equal(r.status, 200, r.text);
  const after = await call('GET', '/api/schedule', { token });
  assert.equal(after.body.homeLayouts[A], undefined);
  assert.equal(after.body.homeLayouts[B].cats[0].title, '이 현장');
});

test('⑥ 두 직원이 동시에 저장해도 둘 다 남는다(사람 단위로 합친다)', async () => {
  const C = await addMember('홈시험 박');
  const D = await addMember('홈시험 최');
  const rs = await Promise.all([
    saveFor(C, lay('박 동시')),
    saveFor(D, lay('최 동시')),
    call('POST', '/api/schedule', { token, body: { action: 'create-site', token, site: { name: '직원 동시 저장', start: '2026-12-01', end: '2027-01-31' } } })
  ]);
  rs.forEach((r) => assert.equal(r.status, 200, r.text));
  const full = await call('GET', '/api/schedule', { token });
  assert.equal(full.body.homeLayouts[C].cats[0].title, '박 동시');
  assert.equal(full.body.homeLayouts[D].cats[0].title, '최 동시');
});

test('⑥ 직원 목록에 없는 사람 · 이상한 값은 저장하지 않는다', async () => {
  const r1 = await saveFor('tmem_없는사람', lay('x'));
  assert.equal(r1.status, 400);
  const r2 = await saveFor('tmem_nobody', lay('x'));
  assert.equal(r2.status, 404);
});

test('⑥ 직원을 지우면 그 직원의 홈 설정도 지운다', async () => {
  const E = await addMember('홈시험 정');
  await saveFor(E, lay('정 홈'));
  const del = await call('POST', '/api/schedule', { token, body: { action: 'delete-team-member', token, id: E } });
  assert.equal(del.status, 200, del.text);
  const full = await call('GET', '/api/schedule', { token });
  assert.equal(full.body.homeLayouts[E], undefined);
});

test('⑥ 고객 · 시공자 응답에는 홈 설정이 실리지 않는다', async () => {
  const pub = await call('GET', '/api/schedule');
  assert.equal(pub.body.homeLayouts, undefined);
  assert.equal(pub.body.homeLayout, undefined);
});

test('⑥ 화면: 이 기기 사용자를 기억하고, 저장할 때 그 직원 id 를 보낸다', () => {
  for (const fn of ['homeMeId', 'homeMeSet', 'homeMeAsked', 'homeLayoutCurrent']) assert.match(photos, new RegExp('function ' + fn + '\\('), fn);
  const fl = photos.slice(photos.indexOf('function homeLayoutFlush'), photos.indexOf('function homeLayoutEdit'));
  assert.match(fl, /memberId: me/);
  const home = readFileSync(new URL('../public/js/app-home.js', import.meta.url), 'utf8');
  assert.match(home, /누구의 홈인가요\?/);
  assert.match(home, /case 'hc-me':/);
  const core = readFileSync(new URL('../public/js/app-core.js', import.meta.url), 'utf8');
  assert.match(core, /state\.homeLayouts = body\.homeLayouts \|\| \{\}/);
});

test('PC 사이드바 로고 글자는 brand.json(mark) 값을 쓴다', () => {
  const pc = readFileSync(new URL('../public/js/app-pc.js', import.meta.url), 'utf8');
  assert.doesNotMatch(pc, /data-brand="mark">O:HAU</);
  assert.match(pc, /data-brand="mark">' \+ esc\(BRAND\.mark\)/);
});
