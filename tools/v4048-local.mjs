/* v40.48 로컬 검증 서버 — public/ 을 그대로 서빙하고 API 는 실제 서버로 넘긴다.
   `save-home-layout` 만 이 프로세스가 기억해(라이브에 아직 없는 액션) 저장·새로고침 유지를 확인한다. */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import https from 'node:https';

const ROOT = '/workspace/repo-hhauz/public';
const LIVE = 'hhauz-schedule.vercel.app';
/* v40.49 — 이 서버는 저장(POST)까지 실제 사이트(운영 데이터)로 넘긴다. HHAUZ_LIVE=1 일 때만 돈다.
   시험은 tests/helpers/app-server.mjs 처럼 가짜 저장소로 하는 것이 원칙이다. */
if (process.env.HHAUZ_LIVE !== '1') { console.error('실제 사이트로 저장이 넘어가는 서버입니다. HHAUZ_LIVE=1 을 함께 주어야 실행됩니다.'); process.exit(1); }

const PORT = Number(process.env.PORT || 8808);
let store = null;
let estStore = null;
let storeRaw = 'null';
try { storeRaw = fs.readFileSync('/tmp/v4048-layout.json', 'utf8'); store = JSON.parse(storeRaw); } catch (e) {}

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg',
  '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json' };

function proxy(req, res, body) {
  const headers = Object.assign({}, req.headers);
  delete headers.host; delete headers.connection;
  delete headers['accept-encoding'];   /* 압축 바디가 그대로 오면 화면이 파싱을 못 한다 */
  headers.host = LIVE;
  const r = https.request({ host: LIVE, path: req.url, method: req.method, headers }, (up) => {
    const chunks = [];
    up.on('data', (c) => chunks.push(c));
    up.on('end', () => {
      let buf = Buffer.concat(chunks);
      let ct = up.headers['content-type'] || '';
      if (ct.includes('application/json') && store) {
        try {
          const j = JSON.parse(buf.toString('utf8'));
          if (Array.isArray(j.sites)) {
            j.homeLayout = store;
            if (estStore) j.estimates = estStore;
            buf = Buffer.from(JSON.stringify(j));
          }
        } catch (e) {}
      }
      console.log('[proxy]', req.method, req.url, up.statusCode, (up.headers['content-type']||'').slice(0,30), buf.length);
      const h = Object.assign({}, up.headers);
      delete h['content-encoding'];
      delete h['content-encoding']; delete h['transfer-encoding']; delete h['content-length'];
      h['content-length'] = String(buf.length);
      res.writeHead(up.statusCode || 502, h);
      res.end(buf);
    });
  });
  r.on('error', (e) => { res.writeHead(502, { 'content-type': 'application/json' }); res.end(JSON.stringify({ ok: false, error: 'proxy: ' + e.message })); });
  if (body && body.length) r.write(body);
  r.end();
}

http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const body = Buffer.concat(chunks);
    const u = req.url.split('?')[0];
    if (u === '/api/schedule') {
      if (req.method === 'POST' && body.length) {
        let j = null;
        try { j = JSON.parse(body.toString('utf8')); } catch (e) {}
        if (j && j.action === 'save-home-layout') {
          store = j.homeLayout || null;
          try { fs.writeFileSync('/tmp/v4048-layout.json', JSON.stringify(store)); } catch (e) {}
          res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
          return res.end(JSON.stringify({ ok: true, homeLayout: store }));
        }
        /* 견적서 저장은 라이브 데이터를 건드리지 않도록 이 프로세스가 기억한다(검증용). */
        if (j && (j.action === 'save-estimate' || j.action === 'delete-estimate')) {
          if (!estStore) estStore = [];
          if (j.action === 'save-estimate' && j.estimate) {
            const i = estStore.findIndex((e) => e.id === j.estimate.id);
            if (i >= 0) estStore[i] = j.estimate; else estStore.push(j.estimate);
          } else if (j.action === 'delete-estimate') {
            estStore = estStore.filter((e) => e.id !== j.id);
          }
          res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
          return res.end(JSON.stringify({ ok: true, estimates: estStore }));
        }
      }
      return proxy(req, res, body);
    }
    let p = u;
    if (u === '/' || u === '') p = '/index.html';
    else if (u === '/admin' || u === '/admin/') p = '/admin.html';
    else if (u === '/partner') p = '/partner.html';
    else if (!path.extname(u)) p = '/index.html';
    const file = path.join(ROOT, decodeURIComponent(p));
    if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end('no'); }
    fs.readFile(file, (err, buf) => {
      if (err) { res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }); return res.end('not found'); }
      res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
      res.end(buf);
    });
  });
}).listen(PORT, '127.0.0.1', () => console.log('local test server http://127.0.0.1:' + PORT));
