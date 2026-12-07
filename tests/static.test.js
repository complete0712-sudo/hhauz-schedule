// 정적 점검 — 번들러가 없는 전역 스크립트 구조가 깨지지 않았는지 지킨다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { Script } from 'node:vm';
import { spawnSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(ROOT, p), 'utf8');

const EXPECTED_ORDER = [
  'app-core.js', 'app-render.js', 'app-photos.js',
  'app-settle.js', 'app-actions.js', 'app-team.js', 'app-events.js'
];

test('public/js/*.js 전부 문법 오류가 없다', () => {
  const files = readdirSync(join(ROOT, 'public/js')).filter((f) => f.endsWith('.js'));
  assert.ok(files.length >= EXPECTED_ORDER.length);
  for (const f of files) {
    assert.doesNotThrow(() => new Script(read('public/js/' + f), { filename: f }), f);
  }
});

test('서버 js 파일도 문법 오류가 없다(ESM은 import 로 확인)', async () => {
  for (const f of ['lib/auth.js', 'lib/store.js', 'lib/contract.js', 'lib/brand.js']) {
    await assert.doesNotReject(import('../' + f), f);
  }
});

for (const page of ['index.html', 'admin.html', 'partner.html']) {
  test(`${page}: 스크립트 로드 순서가 README 의 실행 순서와 같다`, () => {
    const html = read('public/' + page);
    const srcs = [...html.matchAll(/<script[^>]*\bsrc="\/js\/([^"?]+)/g)].map((m) => m[1]);
    const app = srcs.filter((s) => EXPECTED_ORDER.includes(s));
    assert.deepEqual(app, EXPECTED_ORDER);
    assert.ok(srcs.indexOf('app-core.js') < srcs.indexOf('app-events.js'));
    /* v39.92 — 화면 코드가 BRAND 를 읽으므로 brand.js 가 앱 코드보다 먼저 실행돼야 한다. */
    assert.ok(srcs.includes('brand.js'), page + ' 에 brand.js 가 없습니다');
    assert.ok(srcs.indexOf('brand.js') < srcs.indexOf('app-core.js'), page + ': brand.js 가 app-core.js 보다 먼저 와야 합니다');
  });
}

test('세 HTML 은 <head> 밖(본문)이 서로 같다 — make-admin.py 로만 만든다', () => {
  const body = (p) => {
    const h = read('public/' + p);
    return h.slice(h.indexOf('<body'));
  };
  const idx = body('index.html');
  const brand = JSON.parse(read('brand.json'));
  assert.equal(body('admin.html'), idx.replace('<h2 id="loginTitle">관리자 비밀번호</h2>', '<h2 id="loginTitle">' + brand.name + ' ' + brand.adminName + '</h2>'),
    'admin.html 본문이 index.html 과 어긋났습니다. python3 scripts/make-admin.py 를 다시 실행하세요.');
  assert.equal(body('partner.html'), idx, 'partner.html 본문이 index.html 과 어긋났습니다.');
});

test('서비스워커 캐시 판이 있고 정해진 형식이다', () => {
  const m = read('public/sw.js').match(/const CACHE = '([^']+)'/);
  assert.ok(m, 'CACHE 상수를 찾지 못했습니다');
  assert.match(m[1], /^hhauz-schedule-v\d+\.\d+$/);
});

test('vercel.json 에 보안 헤더가 들어 있다', () => {
  const v = JSON.parse(read('vercel.json'));
  const all = v.headers.find((h) => h.source === '/(.*)').headers.map((h) => h.key);
  for (const k of ['X-Robots-Tag', 'X-Content-Type-Options', 'Referrer-Policy', 'Strict-Transport-Security']) {
    assert.ok(all.includes(k), k);
  }
});

test('HTML 에 인라인 스크립트·인라인 이벤트 속성이 없다(CSP 준비)', () => {
  for (const p of ['index.html', 'admin.html', 'partner.html']) {
    const h = read('public/' + p);
    assert.equal((h.match(/<script(?![^>]*\bsrc=)[^>]*>/g) || []).length, 0, p + ' 인라인 <script>');
    assert.equal((h.match(/\son[a-z]+\s*=/g) || []).length, 0, p + ' on*= 속성');
  }
  for (const f of readdirSync(join(ROOT, 'public/js')).filter((x) => x.endsWith('.js'))) {
    const s = read('public/js/' + f);
    assert.equal((s.match(/\son(click|change|input|load|error|submit|focus|blur|key\w+|mouse\w+)\s*=\s*\\?["']/g) || []).length, 0, f + ' 문자열 속 on*= 속성');
  }
});

test('vercel.json: 막는 헤더(프레임·object·base) + CSP 시험 운영(Report-Only)', () => {
  const v = JSON.parse(read('vercel.json'));
  const all = Object.fromEntries(v.headers.find((h) => h.source === '/(.*)').headers.map((h) => [h.key, h.value]));
  assert.equal(all['X-Frame-Options'], 'DENY');
  assert.ok(all['Permissions-Policy'] && all['Permissions-Policy'].includes('geolocation=()'), 'Permissions-Policy');
  for (const d of ["object-src 'none'", "base-uri 'self'", "frame-ancestors 'none'"]) {
    assert.ok(all['Content-Security-Policy'].includes(d), d);
  }
  assert.equal(/script-src[^;]*'unsafe-inline'/.test(all['Content-Security-Policy']), false, '인라인 스크립트 허용이 남아 있다');
  const ro = all['Content-Security-Policy-Report-Only'];
  assert.ok(ro && ro.includes("script-src 'self'") && !/script-src[^;]*'unsafe-inline'/.test(ro), 'Report-Only 스크립트 정책');
});

test('서비스워커·HTML 판(?v=)이 서로 같다', () => {
  const cache = read('public/sw.js').match(/const CACHE = 'hhauz-schedule-v([^']+)'/)[1];
  for (const p of ['index.html', 'admin.html', 'partner.html']) {
    const vs = new Set([...read('public/' + p).matchAll(/\?v=([0-9.]+)/g)].map((m) => m[1]));
    assert.deepEqual([...vs], [cache], p);
  }
});

test('삭제한 Netlify 흔적이 남지 않았다', () => {
  const pk = JSON.parse(read('package.json'));
  assert.equal(Object.keys(pk.dependencies).some((d) => d.startsWith('@netlify')), false);
});

test('AS 안내창(as-notify-modal)은 안쪽을 눌러도 닫히지 않게 모달에 noop 이 붙어 있다', () => {
  const js = read('public/js/app-render.js');
  const modals = [...js.matchAll(/<div class="as-notify-modal[^"]*"([^>]*)>/g)].map((m) => m[1]);
  assert.ok(modals.length >= 3, 'AS 안내창을 찾지 못했습니다');
  for (const attrs of modals) assert.match(attrs, /data-act="as-modal-noop"/);
});

test('순서 끌기 시작은 data-id 뿐 아니라 data-space·data-tile 키도 읽는다', () => {
  const js = read('public/js/app-render.js');
  const body = js.slice(js.indexOf('function orderDown(e){'));
  assert.match(body.slice(0, 1600), /orderKeyOf\(el\)/, 'orderDown 이 data-id 만 보고 있다');
});

test('make-admin.py --check: admin/partner.html 이 index.html 에서 만든 결과와 같다', (t) => {
  const r = spawnSync('python3', ['scripts/make-admin.py', '--check'], { cwd: ROOT, encoding: 'utf8' });
  if (r.error) return t.skip('python3 를 실행할 수 없어 건너뜀');
  assert.equal(r.status, 0, (r.stdout || '') + (r.stderr || ''));
});

/* v39.92 — 회사 고유값은 brand.json 한 곳에만 둔다(README 개발 원칙 1).
   화면 코드·서버 코드에 회사 이름·로고 글자·앱 주소를 직접 쓰면 여기서 잡는다(주석 줄은 뺀다). */
test('회사 고유값은 brand.json 한 곳에만 — 화면·서버 코드에 회사 이름을 직접 쓰지 않는다', () => {
  const brand = JSON.parse(read('brand.json'));
  const words = [brand.name, brand.mark, brand.title, brand.baseUrl.replace(/^https?:\/\//, '')];
  const files = ['public/sw.js', 'lib/push.js']
    .concat(readdirSync(join(ROOT, 'public/js')).filter((f) => /^app-.*\.js$/.test(f)).map((f) => 'public/js/' + f));
  const hits = [];
  for (const f of files) {
    read(f).split('\n').forEach((line, i) => {
      const t = line.trim();
      if (t.startsWith('//') || t.startsWith('*') || t.startsWith('/*')) return;
      for (const w of words) if (w && line.includes(w)) hits.push(f + ':' + (i + 1) + ' ' + w);
    });
  }
  assert.deepEqual(hits, [], '회사 이름은 BRAND 값으로 읽어 주세요(README 개발 원칙 1)');
});
