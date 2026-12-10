// 테스트용 앱 서버 — Vercel 배포 형태(정적 public/ + api/*.js)를 그대로 흉내 낸다.
// vercel.json 의 rewrites·headers 도 적용해서, 로컬에서도 실제 배포와 같은 응답을 본다.
//
//   const app = await startApp({ env: { EDIT_PIN: '7015' } });
//   await fetch(app.url + '/api/schedule')
//   await app.close();

import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { join, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createFakeRedis } from './fake-redis.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
/* 테스트에서 압축 빌드 결과(public 사본)를 보고 싶을 때만 바꾼다 — 기본은 저장소의 public/. */
const PUBLIC = process.env.HHAUZ_PUBLIC || join(ROOT, 'public');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json'
};

/* vercel.json 의 headers 규칙을 단순화해 적용한다(source → {key,value}). */
function loadVercelHeaders() {
  try {
    const v = JSON.parse(readFileSync(join(ROOT, 'vercel.json'), 'utf8'));
    return Array.isArray(v.headers) ? v.headers : [];
  } catch (e) {
    return [];
  }
}

function applyHeaders(pathname, res, rules) {
  for (const rule of rules) {
    const src = String(rule.source || '');
    let hit = false;
    if (src === '/(.*)') hit = true;
    else if (src === pathname) hit = true;
    else if (src.endsWith('/(.*)')) hit = pathname.startsWith(src.slice(0, -4));
    if (!hit) continue;
    for (const h of rule.headers || []) res.setHeader(h.key, h.value);
  }
}

const API = ['schedule', 'photo', 'backup', 'contacts', 'contract-parse', 'finish-items', 'materials', 'push', 'worker-presets', 'samdo'];

export async function startApp(opts) {
  const options = opts || {};
  const redis = options.redis || await createFakeRedis();
  const env = Object.assign({}, options.env || {});
  process.env.KV_REST_API_URL = redis.url;
  process.env.KV_REST_API_TOKEN = 'fake-token';
  process.env.KV_REST_API_READ_ONLY_TOKEN = '';
  for (const k of Object.keys(env)) process.env[k] = String(env[k]);
  if (!process.env.EDIT_PIN) process.env.EDIT_PIN = '7015';
  if (!process.env.EDIT_SECRET) process.env.EDIT_SECRET = 'test-secret-39-88';

  const rules = loadVercelHeaders();
  const handlers = new Map();
  for (const name of API) {
    try {
      const mod = await import('../../api/' + name + '.js');
      if (mod && typeof mod.default === 'function') handlers.set(name, mod.default);
    } catch (e) {
      /* 선택 API 가 없으면 넘어간다 */
    }
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    const pathname = url.pathname;

    if (pathname.startsWith('/api/')) {
      const name = pathname.slice(5).replace(/\.js$/, '').split('/')[0];
      applyHeaders(pathname, res, rules);
      res.setHeader('Cache-Control', 'no-store, max-age=0');
      const handler = handlers.get(name);
      if (!handler) {
        res.statusCode = 404;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.end(JSON.stringify({ ok: false, error: 'not found' }));
        return;
      }
      req.query = {};
      url.searchParams.forEach((v, k) => { req.query[k] = v; });
      try {
        await handler(req, res);
      } catch (e) {
        if (!res.headersSent) {
          res.statusCode = 500;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(JSON.stringify({ ok: false, error: 'unhandled: ' + (e && e.message) }));
        } else {
          try { res.end(); } catch (err) {}
        }
      }
      return;
    }

    /* rewrites */
    let file = pathname;
    if (pathname === '/' || pathname === '') file = '/index.html';
    if (pathname === '/admin' || pathname === '/admin/') file = '/admin.html';
    if (pathname === '/partner' || pathname === '/partner/') file = '/partner.html';
    if (pathname === '/index.html' && url.searchParams.get('edit') === '1') file = '/admin.html';

    /* 테스트 전용 — 관리자 화면을 열기 전에 토큰을 localStorage 에 넣는 페이지(배포물 아님). */
    if (pathname === '/__probe') {
      const tok = url.searchParams.get('token') || '';
      const target = url.searchParams.get('to') || '/admin';
      applyHeaders(pathname, res, rules);
      res.statusCode = 200;
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.end('<!doctype html><meta charset="utf-8"><title>probe</title><script>'
        + 'try{localStorage.setItem("hhauz:edit-token",' + JSON.stringify(tok) + ');}catch(e){}'
        + 'location.replace(' + JSON.stringify(target) + ');</script>');
      return;
    }

    try {
      const body = await readFile(join(PUBLIC, file));
      applyHeaders(pathname, res, rules);
      res.statusCode = 200;
      res.setHeader('Content-Type', MIME[extname(file)] || 'application/octet-stream');
      res.end(body);
    } catch (e) {
      res.statusCode = 404;
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.end('not found');
    }
  });

  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  return {
    url: 'http://127.0.0.1:' + port,
    redis,
    port,
    async close() {
      await new Promise((r) => server.close(() => r()));
      if (!options.redis) await redis.close();
    }
  };
}
