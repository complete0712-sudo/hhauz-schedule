// v40.44 — 로컬 미리보기 서버: public/ 정적 파일은 로컬에서, /api/* 는 라이브(운영)로 넘긴다.
//   실행: node tools/v4044-dev.mjs   →  http://127.0.0.1:8899/admin
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const UP = 'https://hhauz-schedule.vercel.app';
/* v40.49 — 이 서버는 저장(POST)까지 실제 사이트(운영 데이터)로 넘긴다. HHAUZ_LIVE=1 일 때만 돈다.
   시험은 tests/helpers/app-server.mjs 처럼 가짜 저장소로 하는 것이 원칙이다. */
if (process.env.HHAUZ_LIVE !== '1') { console.error('실제 사이트로 저장이 넘어가는 서버입니다. HHAUZ_LIVE=1 을 함께 주어야 실행됩니다.'); process.exit(1); }

const PORT = Number(process.env.PORT || 8899);
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8',
  '.mp4': 'video/mp4', '.pdf': 'application/pdf'
};

http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname.startsWith('/api/')) {
    const target = UP + u.pathname + u.search;
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', async () => {
      try {
        const r = await fetch(target, {
          method: req.method,
          headers: { 'content-type': req.headers['content-type'] || 'application/json', 'authorization': req.headers['authorization'] || '' },
          body: req.method === 'GET' || req.method === 'HEAD' ? undefined : Buffer.concat(chunks)
        });
        res.writeHead(r.status, { 'content-type': r.headers.get('content-type') || 'application/json' });
        res.end(Buffer.from(await r.arrayBuffer()));
      } catch (e) { res.writeHead(502); res.end(JSON.stringify({ ok: false, error: String(e) })); }
    });
    return;
  }
  let p = decodeURIComponent(u.pathname);
  if (p === '/' || p === '/admin' || p === '/admin/' || p === '/index.html') {
    p = p.startsWith('/admin') ? '/admin.html' : '/index.html';
  }
  if (p === '/partner') p = '/partner.html';
  const file = path.join(ROOT, p);
  if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(404, { 'content-type': 'text/plain' }); res.end('not found'); return;
  }
  res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
  fs.createReadStream(file).pipe(res);
}).listen(PORT, '127.0.0.1', () => console.log('dev http://127.0.0.1:' + PORT));
