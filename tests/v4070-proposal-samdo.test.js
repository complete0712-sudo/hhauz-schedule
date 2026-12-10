// v40.70 — 이미지 렌더링 메뉴명 · 고객제안서 공간별 [메테리얼 적용하기] · 공정표 공정명 · 홈 카테고리 편집
//
// ① 화면 코드는 브라우저 전역 함수라, 필요한 함수만 가짜 전역(vm)으로 세워 그대로 부른다.
// ② 서버 저장(cleanProposal)은 실제 핸들러로 확인한다 — render 기록이 저장·재조회에서 살아남는지.
// ③ 주간·월간표 막대의 `지연` 글자 제거와 월간표 공정명 배치는 화면 코드 규칙으로 확인한다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { startApp } from './helpers/app-server.mjs';

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const SAMDO_JS = read('public/js/app-samdo.js');
const PHOTOS_JS = read('public/js/app-photos.js');
const HOME_JS = read('public/js/app-home.js');
const FINISH_JS = read('public/js/app-finish.js');

/* 화면 코드(app-samdo.js)를 가짜 전역 위에서 실행 — DOM 없이 계산 함수만 쓴다. */
function samdoSandbox(site) {
  const sandbox = {
    console,
    state: { canEdit: true },
    PARTNER_MODE: false,
    CLIENT_MODE: false,
    esc: (s) => String(s == null ? '' : s),
    matImageSrc: (v) => (v ? '/api/photo?id=' + v : ''),
    currentSite: () => site,
    proposalOf: (s) => (s && s.proposal) || {},
    spacesOf: () => [],
    nowIso: () => '2026-12-10T00:00:00.000Z',
    toast: () => {}
  };
  vm.createContext(sandbox);
  vm.runInContext(SAMDO_JS, sandbox);
  return sandbox;
}

const PROPOSAL = {
  images: { living: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' },
  slots: {
    'living.wallpaper': { brand: 'LX하우시스', name: '베니프 클래식', model: 'LXZ-1234', spec: '실크 18T', color: '메트 아이보리', category: 'wallpaper', categoryLabel: '벽지', status: 'fixed' },
    'living.flooring': { brand: '구정마루', name: '강마루 오크', model: 'GJ-9', spec: '9.5T', color: '내추럴 오크', category: 'flooring', categoryLabel: '마루', status: 'fixed' },
    'living.aircon': { brand: '삼성', name: '무풍에어컨', model: 'AF-1', category: 'appliance', categoryLabel: '가전', status: 'fixed' },
    'living.tile': { brand: '예림', name: '아직 미정', category: 'tile', categoryLabel: '타일', status: 'todo' },
    'kitchen.counter': { brand: 'LX하우시스', name: '칸스톤', model: 'CS-1', color: '스노우 화이트', category: 'countertop', categoryLabel: '상판', status: 'fixed' }
  },
  layout: {
    living: [{ k: 'wallpaper', label: '벽지', kind: 'palette' }, { k: 'flooring', label: '바닥', kind: 'palette' },
      { k: 'aircon', label: '에어컨', kind: 'product' }, { k: 'tile', label: '타일', kind: 'palette' }],
    kitchen: [{ k: 'counter', label: '상판', kind: 'palette' }]
  },
  manual: { living: [{ id: 'm1', label: '걸레받이', brand: '한솔', name: '화이트', spec: '60mm', status: 'fixed' }] }
};
const SITE = { id: 'site1', proposal: PROPOSAL };
const SP = { key: 'living', ko: '거실', en: 'LIVING', foot: '' };

/* ============================================================ ① 메뉴명 */

test('메뉴·화면 제목이 `이미지 렌더링` 이고 옛 이름이 남아 있지 않다', () => {
  const pc = read('public/js/app-pc.js');
  const render = read('public/js/app-render.js');
  assert.match(pc, /label: '이미지 렌더링'/, 'PC 사이드바 메뉴명');
  assert.match(render, /<span>이미지 렌더링<\/span>/, '모바일 전체 메뉴');
  assert.match(SAMDO_JS, /<h2>이미지 렌더링<\/h2>/, '화면 제목');
  for (const f of [pc, render, SAMDO_JS]) assert.doesNotMatch(f, /SAMDO AI 렌더링/, '사용자에게 보이는 옛 이름이 남아 있다');
  /* 내부 경로·키는 그대로 — 기존 작업·파일과 호환 */
  assert.match(SAMDO_JS, /'\/api\/samdo'/, 'API 경로 유지');
});

/* ============================================================ ② 자재 자동 인식 */

test('공간에 고른 마감재만 모은다 — 제품(가전)·미정은 빼고 수기는 넣는다', () => {
  const sb = samdoSandbox(SITE);
  const list = sb.sdmMaterials(SITE, 'living');
  assert.equal(list.map((x) => x.label).join('|'), '벽지|바닥|걸레받이');
  assert.ok(!list.some((x) => /에어컨/.test(x.label)), '제품(가전)은 구조 보존 대상이라 뺀다');
  assert.ok(!list.some((x) => /타일/.test(x.label)), '미정(todo) 자재는 넣지 않는다');
  assert.equal(list[0].brand, 'LX하우시스');
  assert.equal(list[0].color, '메트 아이보리');
  assert.equal(list[0].surface, '벽과 천장');
  assert.equal(list[1].surface, '바닥');
  assert.equal(sb.sdmMaterials(SITE, 'kitchen').length, 1, '주방은 주방 자재만');
  assert.equal(sb.sdmMaterials(SITE, 'bath').length, 0, '고른 자재가 없는 공간은 0');
});

test('프롬프트 필드 — 공간·자재·브랜드·색·적용 면이 SAMDO 작업 지시로 조립된다', () => {
  const sb = samdoSandbox(SITE);
  const list = sb.sdmMaterials(SITE, 'living');
  const f = sb.sdmFields(SITE, SP, list);
  assert.equal(f.space, '거실');
  assert.match(f.materials, /LX하우시스 베니프 클래식/);
  assert.match(f.materials, /LXZ-1234/);
  assert.match(f.materials, /메트 아이보리/);
  assert.match(f.brand, /LX하우시스/);
  assert.match(f.color, /메트 아이보리/);
  assert.match(f.targets, /거실 공간에서/);
  assert.match(f.targets, /벽과 천장/);
  assert.match(f.keepOut, /문짝|창호|콘센트/);
  assert.ok(f.materials.length <= 400 && f.brand.length <= 80 && f.color.length <= 120);
  assert.ok(f.targets.length <= 300 && f.extra.length <= 600, '서버 필드 한도 안');
});

test('자재 구성 해시 — 같은 구성은 같고, 자재를 바꾸면 달라진다(변경 감지)', () => {
  const sb = samdoSandbox(SITE);
  const a = sb.sdmMatHash(sb.sdmMaterials(SITE, 'living'));
  const b = sb.sdmMatHash(sb.sdmMaterials(SITE, 'living'));
  assert.equal(a, b, '같은 구성은 같은 해시');
  const changed = JSON.parse(JSON.stringify(PROPOSAL));
  changed.slots['living.wallpaper'].name = '베니프 프리미엄';
  changed.slots['living.wallpaper'].color = '그레이지';
  const site2 = { id: 'site1', proposal: changed };
  const sb2 = samdoSandbox(site2);
  const c = sb2.sdmMatHash(sb2.sdmMaterials(site2, 'living'));
  assert.notEqual(a, c, '자재가 바뀌면 해시가 달라진다');

  const st0 = sb.sdmState({ id: 's', proposal: Object.assign({}, PROPOSAL, { render: { living: { hash: a } } }) }, 'living');
  assert.equal(st0.stale, false, '적용 뒤 그대로면 변경 아님');
  const st1 = sb.sdmState({ id: 's', proposal: Object.assign({}, changed, { render: { living: { hash: a } } }) }, 'living');
  assert.equal(st1.stale, true, '자재를 바꾸면 `자재 변경됨`');
  assert.equal(sb.sdmState(SITE, 'living').stale, false, '적용 기록이 없으면 변경 표시를 하지 않는다');
});

/* ============================================================ ③ 서버 저장 */

test('render 기록·자동 실사화 토글이 저장되고 다시 읽힌다(cleanProposal)', async () => {
  const app = await startApp({ env: { EDIT_PIN: '7015' } });
  try {
    const login = await (await fetch(app.url + '/api/schedule', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'login', pin: '7015' }) })).json();
    const token = login.token;
    const made = await (await fetch(app.url + '/api/schedule', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify({ action: 'create-site', site: { name: '저장검증', start: '2026-12-01', end: '2026-12-20' } })
    })).json();
    const siteId = made.sites.filter((s) => s.name === '저장검증')[0].id;
    const saved = await (await fetch(app.url + '/api/schedule', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify({
        action: 'save-proposal', siteId,
        proposal: {
          images: { living: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' },
          renderAuto: true,
          render: { living: { hash: 'abc123', jobId: 'job-1', resultFileId: 'file-1', photoId: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', prevImage: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', origImage: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', count: 3, at: '2026-12-10T01:00:00.000Z' } }
        }
      })
    })).json();
    const site = saved.sites.filter((s) => s.id === siteId)[0];
    assert.equal(site.proposal.renderAuto, true, '자동 실사화 토글 저장');
    assert.ok(site.proposal.render && site.proposal.render.living, '공간별 render 기록 저장');
    assert.equal(site.proposal.render.living.hash, 'abc123');
    assert.equal(site.proposal.render.living.jobId, 'job-1');
    assert.equal(site.proposal.render.living.origImage, 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
    assert.equal(site.proposal.render.living.count, 3);
    /* 다음 저장에 render 를 싣지 않으면(옛 화면) 지워지는 것이 맞다 — 화면은 proposalOf 가 늘 함께 보낸다. */
    const again = await (await fetch(app.url + '/api/schedule', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify({ action: 'save-proposal', siteId, proposal: { images: { living: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' } } })
    })).json();
    assert.equal(again.sites.filter((s) => s.id === siteId)[0].proposal.render, undefined, '빈 저장은 비운다');
  } finally {
    await app.close();
  }
});

/* ============================================================ ④ 공정표 주간·월간 */

test('간트 막대는 `지연`·`진행 %` 글자를 쓰지 않고 공정명만 적는다', () => {
  const fn = PHOTOS_JS.slice(PHOTOS_JS.indexOf('function ptxBarHTML'), PHOTOS_JS.indexOf('function ptxRowHTML'));
  assert.ok(fn.length > 500, 'ptxBarHTML 을 찾지 못했습니다');
  /* 주석은 뺀다 — 남는 것은 실제로 그리는 글자다 */
  const body = fn.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  assert.doesNotMatch(body, /지연/, '막대에 지연 글자가 남아 있다');
  assert.doesNotMatch(body, /진행 ' \+ pi\.pct/, '막대에 진행 % 가 남아 있다');
  assert.doesNotMatch(body, /▲/, '상태 기호를 쓰지 않는다');
  assert.match(fn, /labIn = nm/, '막대 안 공정명');
  assert.match(fn, /side = 'right'/, '안 들어가면 막대 오른쪽');
  assert.match(fn, /side = 'left'/, '오른쪽이 좁으면 왼쪽');
  assert.match(fn, /ptx-bl side/, '막대 밖 공정명 라벨');
  /* 글씨체 규칙은 손대지 않는다(대표 지시 #41607) */
  assert.doesNotMatch(fn, /font-family|fontWeight\s*=|letterSpacing\s*=/, '글씨체·굵기를 바꾸지 않는다');
});

test('월간표에서도 공정명이 보이도록 막대 밖 라벨 규칙이 있다', () => {
  const css = read('public/css/app.css');
  assert.match(css, /\.ptx-bl\.side\{[^}]*overflow:visible/, '막대 밖 공정명이 잘리지 않는다');
  assert.match(css, /\.ptx-bl\.side\.lft\{text-align:right\}/, '왼쪽 배치');
});

/* ============================================================ ⑤ 홈 카테고리 */

test('홈 카테고리에 `편집` 알약이 없고, 이름·아이콘을 누르면 인라인 편집이 뜬다', () => {
  assert.doesNotMatch(PHOTOS_JS, /class="hm2-cedit"/, '편집 알약 마크업이 남아 있다');
  assert.match(PHOTOS_JS, /hcHeaderHTML\(c\)/, '카테고리 머리는 hcHeaderHTML 을 쓴다');
  assert.match(HOME_JS, /function hcHeaderHTML/, '인라인 편집 머리');
  assert.match(HOME_JS, /id="hm2Ren"/, '이름 입력칸');
  assert.match(HOME_JS, /hm2-cin-ic/, '아이콘 고르기');
  assert.match(HOME_JS, /hc-icon-inline/, '아이콘 즉시 반영');
  assert.match(HOME_JS, /data-act="hc-hide"/, '숨김도 같은 자리에서');
  assert.match(HOME_JS, /case 'hc-inline'/, '이름·아이콘 클릭 → 편집');
});

/* ============================================================ ⑥ 진입 버튼 */

test('PC 사이드바 `이미지 렌더링 > 렌더링 시작` — 다른 화면에서 눌러도 열린다', () => {
  /* 하위 메뉴는 data-sdact=sub 만 갖는다(탭 이동 없이 화면을 바꾸는 자리) */
  assert.match(read('public/js/app-pc.js'), /sdact: 'sub', sdsub: 'start'/, '사이드바 하위 메뉴');
  /* 예전에는 state.tab==='samdo' 일 때만 반응했다 — 이제 sub 는 화면 밖에서도 받는다 */
  assert.match(SAMDO_JS, /if \(!sdOn\(\) && act !== 'sub'\) return;/, 'sub 는 탭 밖에서도 받는다');
  assert.match(SAMDO_JS, /DOMContentLoaded[\s\S]{0,120}sdBind\(\)/, '모듈을 읽을 때 클릭을 붙인다');
});

test('렌더링 시작 — 막는 이유를 화면에 남기고 진행 화면으로 넘어간다', () => {
  assert.match(SAMDO_JS, /function sdStartProblem/, '이유 판단');
  for (const k of ['site', 'source', 'key', 'disabled']) assert.match(SAMDO_JS, new RegExp("code: '" + k + "'"), k + ' 이유');
  assert.match(SAMDO_JS, /sd-start-err/, '인라인 안내');
  assert.match(SAMDO_JS, /data-sdact="start-fix"/, '고칠 자리로 가는 버튼');
  assert.match(SAMDO_JS, /SAMDO\.sub = 'progress'/, '정상 시작 → 진행 화면');
  assert.match(SAMDO_JS, /window\.scrollTo\(\{ top: 0 \}\)/, '진행 화면이 바로 보이게');
  /* 실제 생성 결과 적용은 blob: fetch 가 CSP(connect-src 'self')에 막힌다 — 서버 파일 경로로 받는다 */
  assert.match(SAMDO_JS, /fetch\('\/api\/samdo\/files\?id='/, 'CSP 안에서 결과 이미지를 받는다');
});
