// 테스트용 가짜 Upstash Redis REST 서버.
//
// lib/store.js 가 쓰는 REST 표면만 그대로 흉내 낸다.
//   POST /           body: ["GET","k"]            → { result }
//   POST /pipeline   body: [["GET","k"],["SET",..]] → [{result}|{error}, ...]
//
// 명령: GET · SET(…, NX) · DEL · EXISTS · INCR · EXPIRE · TTL · STRLEN · INFO · EVAL
// EVAL 은 lib/store.js 의 CAS 스크립트를 실제로 해석해 원자적으로 실행한다(진짜 Redis 처럼).
//
// 장애 주입(테스트용):
//   redis.fault = { eval: 'error', get: 'http500', latencyMs: 5, ... }
//   redis.failKeys = Set<string>  — 그 키에 대한 GET/SET 을 http500 으로 실패시킨다.
//   redis.log = []                — 실행된 명령 기록(순서 확인용)

import http from 'node:http';

function ok(value) { return { result: value == null ? null : String(value) }; }

/* lib/store.js 의 CAS 스크립트를 해석한다.
   "local cur = redis.call('GET', KEYS[1]) … if cur ~= ARGV[1] then return 0 … SET KEYS[1] ARGV[2] … return 1" */
function runEval(script, keys, args, store) {
  const cas = /redis\.call\('GET',\s*KEYS\[1\]\)/.test(script)
    && /redis\.call\('SET',\s*KEYS\[1\],\s*ARGV\[2\]\)/.test(script)
    && /if\s+cur\s*~=\s*ARGV\[1\]\s+then\s+return\s+0/.test(script);
  if (!cas) {
    return { error: 'ERR fake-redis: 해석할 수 없는 스크립트입니다.' };
  }
  const key = String(keys[0]);
  const expected = String(args[0] == null ? '' : args[0]);
  const next = String(args[1] == null ? '' : args[1]);
  const cur = store.has(key) ? store.get(key) : '';
  if (cur !== expected) return { result: 0 };
  store.set(key, next);
  return { result: 1 };
}

function runCommand(cmd, store, redis) {
  const name = String(cmd[0] || '').toUpperCase();
  switch (name) {
    case 'GET': {
      const key = String(cmd[1]);
      return store.has(key) ? { result: store.get(key) } : { result: null };
    }
    case 'SET': {
      const key = String(cmd[1]);
      const value = String(cmd[2] == null ? '' : cmd[2]);
      const opts = cmd.slice(3).map((o) => String(o).toUpperCase());
      if (opts.indexOf('NX') >= 0 && store.has(key)) return { result: null };
      if (opts.indexOf('XX') >= 0 && !store.has(key)) return { result: null };
      store.set(key, value);
      return { result: 'OK' };
    }
    case 'DEL': {
      let n = 0;
      for (const k of cmd.slice(1)) if (store.delete(String(k))) n++;
      return { result: n };
    }
    case 'EXISTS': {
      let n = 0;
      for (const k of cmd.slice(1)) if (store.has(String(k))) n++;
      return { result: n };
    }
    case 'INCR': {
      const key = String(cmd[1]);
      const cur = Number(store.get(key) || 0) || 0;
      const next = cur + 1;
      store.set(key, String(next));
      return { result: next };
    }
    case 'EXPIRE': {
      const key = String(cmd[1]);
      const sec = Number(cmd[2]) || 0;
      redis.ttl.set(key, { at: Date.now() + sec * 1000 });
      return { result: store.has(key) ? 1 : 0 };
    }
    case 'TTL': {
      const key = String(cmd[1]);
      if (!store.has(key)) return { result: -2 };
      const row = redis.ttl.get(key);
      if (!row) return { result: -1 };
      return { result: Math.max(0, Math.round((row.at - Date.now()) / 1000)) };
    }
    case 'STRLEN': {
      const key = String(cmd[1]);
      return { result: store.has(key) ? String(store.get(key)).length : 0 };
    }
    case 'INFO': {
      const bytes = [...store.entries()].reduce((n, [k, v]) => n + k.length + String(v).length + 32, 0);
      return { result: '# Memory\r\nused_memory:' + bytes + '\r\nused_memory_human:1M\r\n' };
    }
    case 'EVAL': {
      const script = String(cmd[1]);
      const numKeys = Number(cmd[2]) || 0;
      const keys = cmd.slice(3, 3 + numKeys);
      const args = cmd.slice(3 + numKeys);
      return runEval(script, keys, args, store);
    }
    case 'PING':
      return { result: 'PONG' };
    default:
      return { error: 'ERR unknown command \'' + name + '\'' };
  }
}

export function createFakeRedis() {
  const store = new Map();
  const redis = { ttl: new Map(), log: [], fault: {}, failKeys: new Set() };
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const raw = Buffer.concat(chunks).toString('utf8');
    let body = null;
    try { body = raw ? JSON.parse(raw) : null; } catch (e) { body = null; }

    const fault = redis.fault || {};
    if (fault.down) {
      res.statusCode = 503;
      res.end('down');
      return;
    }
    if (fault.latencyMs) await new Promise((r) => setTimeout(r, fault.latencyMs));

    const isPipeline = req.url && req.url.split('?')[0].replace(/\/+$/, '').endsWith('/pipeline');
    const isEval = !isPipeline && Array.isArray(body) && String(body[0]).toUpperCase() === 'EVAL';

    if (isEval && fault.eval) {
      if (fault.eval === 'http500') {
        res.statusCode = 500;
        res.end('boom');
        return;
      }
      if (fault.eval === 'apply500') {
        /* 실제로는 교체됐는데 응답만 실패한 경우(네트워크 끊김) — 서버가 스스로 확인해야 한다. */
        runCommand(body, store, redis);
        res.statusCode = 500;
        res.end('boom-after-apply');
        return;
      }
      res.statusCode = 200;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ error: 'ERR unknown command EVAL' }));
      return;
    }

    const one = (cmd) => {
      redis.log.push(cmd);
      const key = cmd && cmd.length > 1 ? String(cmd[1]) : '';
      if (redis.failKeys.has(key)) return { error: 'ERR injected failure for ' + key };
      return runCommand(cmd, store, redis);
    };

    let out;
    if (isPipeline) {
      const rows = Array.isArray(body) ? body : [];
      out = rows.map((cmd) => {
        if (redis.fault.get === 'error') return { error: 'ERR injected GET failure' };
        return one(cmd);
      });
    } else if (Array.isArray(body) && Array.isArray(body[0])) {
      out = body.map(one);
    } else if (Array.isArray(body)) {
      out = one(body);
    } else {
      res.statusCode = 400;
      res.end('bad request');
      return;
    }
    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(out));
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port;
      resolve({
        url: 'http://127.0.0.1:' + port,
        store,
        log: redis.log,
        fault: redis.fault,
        failKeys: redis.failKeys,
        ttlMap: redis.ttl,
        close: () => new Promise((r) => server.close(() => r())),
        set: (k, v) => store.set(k, String(v)),
        get: (k) => (store.has(k) ? store.get(k) : null),
        del: (k) => store.delete(k),
        keys: () => [...store.keys()]
      });
    });
  });
}
