// v40.60 검증용 로컬 목 서버 — 실제 public/ 파일을 그대로 서빙하고 API만 흉내 낸다.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = '/workspace/repo-hhauz/public';
const PORT = Number(process.env.PORT || 8899);
const TOKEN = 'test-token-1234';

function iso(y, m, d) { return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`; }
function task(id, name, s, e, done, pct) {
  return { id, name, start: s, end: e, done: !!done, pct: pct == null ? (done ? 100 : 40) : pct, assignee: '', memo: '', photos: [] };
}
function site(i, name, pyeong) {
  return {
    id: 's' + i, name, pyeong: pyeong || '34평', address: '하남시 미사동 ' + (100 + i), start: '2026-11-20', end: '2027-01-30',
    viewPin: '', partnerKey: 'k'.repeat(20) + i, clientKey: 'c'.repeat(20) + i, sample: false,
    createdAt: '2026-11-20T01:00:00.000Z', updatedAt: new Date().toISOString(),
    payments: {}, finance: { contractTotal: 0, expenses: [] }, changes: [], asRequests: [], contracts: [],
    tasks: [], proposal: { updatedAt: new Date().toISOString(), images: {}, slots: {}, spaces: [], layout: {}, grout: [], extras: { materials: [], products: [], appliances: [] }, manual: {}, check: '' }
  };
}
const flow = ['철거', '설비·방수', '전기', '목공', '타일', '도배', '마루', '가구·중문', '입주청소'];
const sites = [];
for (let i = 1; i <= 6; i++) sites.push(site(i, ['두산알프하임 101동', '미사리버뷰 203동', '하남감일 105동', '구리수택 302동', '평택통복 101동', '위례자이 210동'][i - 1], (i === 1 ? '24평' : '34평')));
// ① 현장 1 / 공정 8
sites[0].tasks = [
  task('t1', '철거', '2026-12-02', '2026-12-04', true),
  task('t2', '설비', '2026-12-03', '2026-12-05', true),
  task('t3', '전기', '2026-12-04', '2026-12-04', true),
  task('t4', '타일', '2026-12-07', '2026-12-11', false, 60),
  task('t5', '새 공정', '2026-12-08', '2026-12-09', false, 95),
  task('t6', '도배', '2026-12-14', '2026-12-18'),
  task('t7', '마루', '2026-12-16', '2026-12-19'),
  task('t8', '입주청소', '2026-12-24', '2026-12-24')
];
// ②~⑤ 나머지 현장: 날짜가 겹치고(④ 장기 공정 12일) 공정 8~9개씩 → 합계 48+
let n = 20;
for (let i = 2; i <= 6; i++) {
  let day = 1 + (i % 3);
  for (let k = 0; k < 9; k++) {
    const len = k === 4 ? 12 : (k % 3) + 1;
    const s = `2026-12-${String(Math.min(day, 28)).padStart(2, '0')}`;
    const e = `2026-12-${String(Math.min(day + len - 1, 31)).padStart(2, '0')}`;
    sites[i - 1].tasks.push(task('t' + (++n), flow[k], s, e, (i + k) % 4 === 0, (i * 13 + k * 7) % 100));
    day += 2;
    if (day > 26) day = 2;
  }
}
// ③ 하루 5개 겹침 (12/10) — s0 에 3개 더
sites[0].tasks.push(task('t90', '목공', '2026-12-10', '2026-12-14', false, 30));
sites[0].tasks.push(task('t91', '전기', '2026-12-10', '2026-12-10', false, 10));
sites[0].tasks.push(task('t92', '도배', '2026-12-10', '2026-12-16'));
// 2027-01 일정(월 변경 확인)
sites[1].tasks.push(task('t93', '도배·도장', '2027-01-04', '2027-01-09'));
sites[1].tasks.push(task('t94', '가구·중문', '2027-01-11', '2027-01-15'));

const now = Date.now();
const estimates = [
  {
    id: 'est_demo1', siteName: '미사리버뷰 203동 24평 리모델링', pyeong: '24평', quoteDate: '2026-12-09',
    createdAt: new Date(now - 26 * 3600e3).toISOString(), updatedAt: new Date(now - 26 * 3600e3 + 7 * 60e3).toISOString(),
    items: [
      { id: 'e027', trade: '철거', name: '몰딩·걸레받이 철거', unit: 'm', qty: 60, sale: 1500, cost: 1200, kind: 'work', qa: 0 },
      { id: 'e368', trade: '도배', name: '실크벽지 시공', unit: '평', qty: 24, sale: 55000, cost: 44000, kind: 'work', qa: 1 }
    ],
    qa: { area: 79, rooms: 3, baths: 2, ceil: 2.3 }, company: { name: '하우즈(주)' }, manager: {}
  },
  {
    id: 'est_demo2', siteName: '두산알프하임 101동 34평', pyeong: '34평', quoteDate: '2026-12-10',
    createdAt: new Date(now - 3600e3).toISOString(), updatedAt: new Date(now - 8 * 60e3).toISOString(),
    items: [{ id: 'e027', trade: '철거', name: '몰딩·걸레받이 철거', unit: 'm', qty: 80, sale: 1500, cost: 1200, kind: 'work', qa: 1 }],
    qa: { area: 84, rooms: 3, baths: 2, ceil: 2.3 }, company: { name: '하우즈(주)' }, manager: {}
  }
];

const doc = {
  ok: true, rev: 500, updatedAt: new Date().toISOString(), pinIsDefault: false, pinConfigured: true,
  sites, estimates, storage: { bytes: 1200000, limit: 262144000, percent: 0.5 }
};

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const p = url.pathname;
  if (p === '/api/schedule') {
    const auth = String(req.headers.authorization || '');
    const isEditor = auth === 'Bearer ' + TOKEN;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    if (req.method === 'GET') {
      return res.end(JSON.stringify({ ok: true, rev: doc.rev, updatedAt: doc.updatedAt, pinIsDefault: false, pinConfigured: true,
        sites: isEditor ? doc.sites : [], estimates: isEditor ? doc.estimates : undefined, storage: doc.storage }));
    }
    let raw = '';
    for await (const ch of req) raw += ch;
    let body = {};
    try { body = JSON.parse(raw || '{}'); } catch (e) {}
    const action = body.action || '';
    if (action === 'login') {
      if (String(body.pin) === '7015') return res.end(JSON.stringify({ ok: true, token: TOKEN, pinIsDefault: false, pinConfigured: true, ttlDays: 30 }));
      res.statusCode = 401;
      return res.end(JSON.stringify({ ok: false, error: '비밀번호가 맞지 않습니다.' }));
    }
    if (action === 'session') return res.end(JSON.stringify({ ok: true, valid: true }));
    if (!isEditor && body.token !== TOKEN) { res.statusCode = 401; return res.end(JSON.stringify({ ok: false, error: '권한이 없습니다.' })); }
    if (action === 'save-estimate' && body.estimate) {
      const i = doc.estimates.findIndex((e) => e.id === body.estimate.id);
      if (i >= 0) doc.estimates[i] = body.estimate; else doc.estimates.unshift(body.estimate);
      doc.rev += 1;
      return res.end(JSON.stringify({ ok: true, rev: doc.rev, updatedAt: new Date().toISOString(), pinConfigured: true, sites: doc.sites, estimates: doc.estimates, storage: doc.storage }));
    }
    doc.rev += 1;
    return res.end(JSON.stringify({ ok: true, rev: doc.rev, updatedAt: new Date().toISOString(), pinConfigured: true, sites: doc.sites, estimates: doc.estimates, storage: doc.storage }));
  }
  if (p === '/api/materials' || p === '/api/worker-presets') {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    return res.end(JSON.stringify({ ok: true, materials: [], overrides: [], presets: [], workers: [] }));
  }
  if (p === '/api/contacts') {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    return res.end(JSON.stringify({ ok: true, contacts: [] }));
  }
  let file = null;
  if (p === '/') file = path.join(ROOT, 'index.html');
  else if (p === '/admin' || p === '/admin/') file = path.join(ROOT, 'admin.html');
  else if (p === '/partner' || p === '/partner/') file = path.join(ROOT, 'partner.html');
  else file = path.join(ROOT, decodeURIComponent(p));
  if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.statusCode = 404;
    return res.end('not found');
  }
  const ext = path.extname(file);
  const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
    '.png': 'image/png', '.css': 'text/css; charset=utf-8', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml' };
  res.setHeader('Content-Type', types[ext] || 'application/octet-stream');
  res.setHeader('Cache-Control', 'no-store');
  fs.createReadStream(file).pipe(res);
});
server.listen(PORT, () => console.log('mock on', PORT));
