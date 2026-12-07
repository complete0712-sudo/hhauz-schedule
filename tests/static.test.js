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
  for (const f of ['lib/auth.js', 'lib/store.js', 'lib/contract.js']) {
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
  });
}

test('세 HTML 은 <head> 밖(본문)이 서로 같다 — make-admin.py 로만 만든다', () => {
  const body = (p) => {
    const h = read('public/' + p);
    return h.slice(h.indexOf('<body'));
  };
  const idx = body('index.html');
  assert.equal(body('admin.html'), idx.replace('관리자 비밀번호', '오하우 업무지원'),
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
  for (const k of ['X-Robots-Tag', 'X-Content-Type-Options', 'Referrer-Policy']) {
    assert.ok(all.includes(k), k);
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
