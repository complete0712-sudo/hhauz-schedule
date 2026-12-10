// 오하우 현장공정표 — 저장소 어댑터 (Upstash Redis REST)
//
// Vercel Blob 무료(Hobby) 플랜의 'Advanced Operations' 월 한도(2,000)를 넘겨
// 저장소가 통째로 차단(2027-01-02까지)되면서 사이트가 500으로 멈췄다.
// list()/put()/del() 같은 고급 오퍼레이션이 페이지 조회마다 불렸기 때문이다.
//
// 그래서 저장소를 무료 Upstash Redis(월 500,000 명령)로 옮겼다.
//   - 읽기 한 번 = GET 1~2회 (고정 키 하나만 읽는다 — 목록 조회 없음)
//   - 쓰기 한 번 = SET 여러 개를 pipeline 1회로 보낸다(HTTP 왕복 1번)
//   - CDN 캐시가 없으므로 '덮어쓴 직후 옛 내용이 돌아오는' 문제도 사라진다.
//
// 값 형식
//   키 하나에 값이 다 들어가면  "V1:<청크수>:<메타>" 헤더 + "<키>:c0..cN" 청크
//   (Redis REST 요청 본문이 1MB를 넘지 않도록 40만 자 단위로 나눈다)
//
// v17 안정화 (2026-12-03)
//   ① 동시 수정: 헤더를 버전 토큰으로 쓰는 CAS(compare-and-set)로 바꾼다.
//      새 값은 새 세대(g=<gen>) 청크에 먼저 쓰고, 모든 청크를 다시 읽어 검증한 뒤
//      Lua 스크립트로 "헤더가 읽었을 때 그대로일 때만" 원자적으로 교체한다.
//      그 사이 다른 사람이 먼저 저장했으면 교체하지 않고 conflict 를 돌려준다.
//   ② 청크 정리: 교체가 끝나면 이전 세대 청크와, 청크 수가 줄어서 남은 옛 청크를
//      DEL 한다. 저장 실패(검증 실패·CAS 실패) 시에는 새 청크만 지우고 기존 값은 그대로 둔다.
//      예전(v16) 서버가 같은 값을 읽을 수 있도록 legacy 청크(<키>:c<i>)에도 함께 쓴다.
//   ③ 로그인 실패 횟수: 서버 메모리가 아니라 Redis 카운터(hhauz:rl:*)로 센다.

const REST_URL = String(process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || '').replace(/\/+$/, '');
const REST_TOKEN = String(process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || '');
const CHUNK = 400000;
const HEAD = 'V1';
const PREFIX = 'hhauz';
/* 헤더 메타에서 세대·리비전을 구분하는 구분자. legacy 헤더는 메타가 'json' 하나다. */
const META_FLAG = '|';
/* 청크 수가 줄었을 때 지워야 할 수 있는 고아 청크를 넉넉히 훑는 범위. */
const ORPHAN_SWEEP = 12;

export const STATE_KEY = PREFIX + ':state';

export function storageReady() {
  return !!(REST_URL && REST_TOKEN);
}

function assertReady() {
  if (!storageReady()) throw new Error('저장소가 아직 연결되지 않았습니다.');
}

async function request(path, body) {
  assertReady();
  const res = await fetch(REST_URL + path, {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + REST_TOKEN,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(body),
    cache: 'no-store'
  });
  if (!res.ok) throw new Error('저장소 응답 오류 (' + res.status + ')');
  const data = await res.json();
  return data;
}

/* [[명령, 인자...], ...] 를 한 번의 HTTP 요청으로 보내고 결과 배열을 돌려준다. */
async function pipeline(commands) {
  if (!commands.length) return [];
  const rows = await request('/pipeline', commands);
  if (!Array.isArray(rows)) throw new Error('저장소 응답을 이해하지 못했습니다.');
  const out = [];
  for (const row of rows) {
    if (row && row.error) throw new Error('저장소 오류: ' + row.error);
    out.push(row ? row.result : null);
  }
  return out;
}

function chunkKey(key, i) { return key + ':c' + i; }
function genChunkKey(key, gen, i) { return key + ':g' + gen + ':c' + i; }

function newGen() {
  /* 시간 + 무작위 — 같은 밀리초에 두 사람이 저장해도 세대가 겹치지 않는다. */
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

function parseHead(value) {
  if (typeof value !== 'string') return null;
  const parts = value.split(':');
  if (parts.length < 3 || parts[0] !== HEAD) return null;
  const n = Number(parts[1]);
  if (!Number.isFinite(n) || n < 1) return null;
  const meta = parts.slice(2).join(':');
  const out = { chunks: n, meta, gen: '', rev: 0, prevGen: '', prevChunks: 0 };
  if (meta.indexOf(META_FLAG) >= 0) {
    for (const flag of meta.split(META_FLAG)) {
      if (flag.slice(0, 2) === 'g=') out.gen = flag.slice(2);
      else if (flag.slice(0, 3) === 'rv=') out.rev = Number(flag.slice(3)) || 0;
      else if (flag.slice(0, 2) === 'p=') {
        const p = flag.slice(2).split('~');
        out.prevGen = p[0] || '';
        out.prevChunks = Number(p[1]) || 0;
      }
    }
  }
  return out;
}

function buildMeta(format, gen, rev, prev) {
  let meta = String(format || 'json') + META_FLAG + 'g=' + gen + META_FLAG + 'rv=' + (Number(rev) || 0);
  if (prev && prev.gen) meta += META_FLAG + 'p=' + prev.gen + '~' + prev.chunks;
  else if (prev && !prev.gen) meta += META_FLAG + 'p=~' + prev.chunks;
  return meta;
}

/*
 * 값을 읽는다. 헤더를 먼저 읽고 그 헤더가 가리키는 청크만 읽는다.
 * 헤더가 없으면 null. 헤더는 있는데 청크가 하나라도 없으면 null(깨진 값).
 *   { text, meta, head(원문), gen, rev, chunks }
 *
 * v39.88 — 읽는 도중 다른 사람의 저장이 끝나 이전 세대 청크가 정리될 수 있다.
 * 헤더를 읽고 헤더가 가리키던 청크를 읽는 사이에 교체가 일어나면, 방금 지워진 청크를
 * 읽어 "깨진 값"으로 오해한다. 그때는 한 번만 다시 읽는다(진짜 손상이면 두 번째에도 null).
 */
const READ_RETRY = 'retry';

async function readValueOnce(key) {
  const [headRaw] = await pipeline([['GET', key]]);
  if (headRaw == null) return null;
  const head = parseHead(headRaw);
  if (!head) return null;
  const keys = [];
  for (let i = 0; i < head.chunks; i++) {
    keys.push(head.gen ? genChunkKey(key, head.gen, i) : chunkKey(key, i));
  }
  const rows = await pipeline(keys.map((k) => ['GET', k]));
  let text = '';
  for (const row of rows) {
    if (row == null) return READ_RETRY;
    text += row;
  }
  return { text, meta: head.meta, head: headRaw, gen: head.gen, rev: head.rev, chunks: head.chunks };
}

async function readValue(key) {
  const first = await readValueOnce(key);
  if (first !== READ_RETRY) return first;
  await sleep(60);
  const again = await readValueOnce(key);
  return again === READ_RETRY ? null : again;
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

/* 청크 묶음을 지운다(없는 키 DEL 은 무해하다). */
async function delChunks(keys) {
  const uniq = [];
  const seen = new Set();
  for (const k of keys) {
    if (k && !seen.has(k)) { seen.add(k); uniq.push(k); }
  }
  for (let i = 0; i < uniq.length; i += 200) {
    await pipeline(uniq.slice(i, i + 200).map((k) => ['DEL', k]));
  }
}

/*
 * 교체가 끝난 뒤 더 이상 쓰지 않는 청크를 지운다.
 *   - 이전 세대 청크(gen) 전부
 *   - legacy 청크 중 새 청크 수를 넘는 것(청크가 줄어든 경우의 고아)
 *   - 헤더에 적힌 그 이전 세대(p=) 청크 — 중간에 죽은 저장이 남긴 것까지 훑는다
 */
async function cleanupChunks(key, oldHead, newCount) {
  if (!oldHead) return;
  const keys = [];
  if (oldHead.gen) {
    for (let i = 0; i < oldHead.chunks; i++) keys.push(genChunkKey(key, oldHead.gen, i));
  }
  if (oldHead.prevGen) {
    for (let i = 0; i < oldHead.prevChunks + ORPHAN_SWEEP; i++) keys.push(genChunkKey(key, oldHead.prevGen, i));
  }
  /* legacy 청크: 새 청크 수보다 큰 자리는 이제 쓰지 않는다. */
  const legacyFrom = newCount;
  const legacyTo = Math.max(oldHead.chunks, newCount) + ORPHAN_SWEEP;
  for (let i = legacyFrom; i < legacyTo; i++) keys.push(chunkKey(key, i));
  await delChunks(keys);
}

/* CAS — 헤더가 expected 일 때만 newHead 로 바꾼다. Lua 라 원자적이다. */
const CAS_LUA =
  "local cur = redis.call('GET', KEYS[1])\n" +
  "if not cur then cur = '' end\n" +
  "if cur ~= ARGV[1] then return 0 end\n" +
  "redis.call('SET', KEYS[1], ARGV[2])\n" +
  "return 1";

/* 저장소가 원자적 교체를 거부했을 때 — 부른 쪽이 409(충돌)와 구분해 5xx 로 알린다. */
function storageError(err) {
  const e = new Error('저장소가 저장을 확정하지 못했습니다: ' + (err && err.message ? err.message : 'unknown'));
  e.code = 'STORAGE_WRITE_FAILED';
  return e;
}

/*
 * CAS — 헤더가 expected 일 때만 newHead 로 바꾼다. Lua 라 원자적이다.
 *
 * v39.88 — 예전에는 EVAL 이 실패하면 "헤더를 다시 읽어 같으면 SET" 으로 대신했다.
 * 그 경로는 읽기와 쓰기 사이에 다른 사람이 끼어들 수 있어(비원자적) 동시 수정을 덮어썼다.
 * 지금은 대신하지 않는다: 확정하지 못하면 저장을 중단하고 오류를 올린다(기존 값은 그대로).
 *
 * 응답을 받지 못한 경우(네트워크·5xx)는 실제로는 반영됐을 수 있으므로, 헤더를 한 번
 * 다시 읽어 newHead 이면 성공으로 본다. 아니면 확정 실패다(재시도해도 CAS 라 안전하다).
 */
const CAS_TRIES = 2;

/*
 * 청크 구조가 없는 작은 값(거래처 장부 등)을 원자적으로 바꾼다.
 * expected 는 읽어 둔 원문 그대로(없던 키면 null). { ok } — false 면 그 사이 다른 사람이 저장했다.
 */
export async function compareAndSetKey(key, expected, value) {
  const exp = expected == null ? '' : String(expected);
  const next = String(value == null ? '' : value);
  let data = null;
  try {
    data = await request('', ['EVAL', CAS_LUA, '1', key, exp, next]);
  } catch (err) {
    /* 응답을 못 받았다 — 실제로 반영됐을 수 있으니 확인하고, 아니면 확정 실패로 올린다. */
    let cur = null;
    try { const [h] = await pipeline([['GET', key]]); cur = typeof h === 'string' ? h : null; } catch (e) { cur = null; }
    if (cur === next) return { ok: true };
    throw storageError(err);
  }
  if (data && data.error) throw storageError(new Error(String(data.error)));
  return { ok: Number(data && data.result) === 1 };
}

async function compareAndSetHead(key, expectedHead, newHead) {
  const expected = expectedHead == null ? '' : String(expectedHead);
  let lastErr = null;
  for (let attempt = 0; attempt < CAS_TRIES; attempt++) {
    let data = null;
    try {
      data = await request('', ['EVAL', CAS_LUA, '1', key, expected, newHead]);
    } catch (err) {
      /* 확정 여부가 불분명 — 헤더를 다시 읽어 실제 반영 여부부터 확인한다. */
      lastErr = err;
      let cur = null;
      try { const [h] = await pipeline([['GET', key]]); cur = typeof h === 'string' ? h : null; } catch (e) { cur = null; }
      if (cur === newHead) return true;
      if (attempt + 1 < CAS_TRIES) { await sleep(80); continue; }
      break;
    }
    /* 저장소가 명령 자체를 거부(EVAL 미지원 등) — 반영되지 않았다. 재시도해도 같다. */
    if (data && data.error) throw storageError(new Error(String(data.error)));
    const n = Number(data && data.result);
    if (!Number.isFinite(n)) throw storageError(new Error('저장소 응답을 이해하지 못했습니다.'));
    /* n === 0 은 정상적인 충돌(다른 사람이 먼저 저장)이다 — 오류가 아니다. */
    return n === 1;
  }
  throw storageError(lastErr);
}

/*
 * 값 하나를 저장한다.
 *   opts.expectedHead : 이 값이면 교체(CAS). undefined 면 무조건 교체(파일처럼 한 번 쓰는 값).
 *   opts.rev          : 헤더 메타에 남길 리비전(상태 JSON 의 rev).
 *   opts.verify       : 다 쓴 뒤 다시 읽은 문자열을 검사하는 함수(JSON 파싱 등). 실패하면 교체하지 않는다.
 * 돌려주는 값: { ok:true, head, chunks, bytes } 또는 { ok:false, conflict:true, head:현재헤더 }
 */
async function setValue(key, text, meta, opts) {
  const options = opts || {};
  const str = String(text == null ? '' : text);
  const n = Math.max(1, Math.ceil(str.length / CHUNK));
  const gen = newGen();
  let oldHeadRaw = options.expectedHead;
  if (oldHeadRaw === undefined) {
    /* 덮어쓰기(파일) — 지울 이전 청크를 알기 위해 지금 헤더만 읽어 둔다. */
    const [cur] = await pipeline([['GET', key]]);
    oldHeadRaw = typeof cur === 'string' ? cur : null;
  }
  const oldHead = parseHead(oldHeadRaw);
  const newHead = HEAD + ':' + n + ':' + buildMeta(meta, gen, options.rev, oldHead);
  const genKeys = [];

  try {
    /* REST 요청 본문이 너무 커지지 않게 100만 자쯤씩 나눠 보낸다(청크 40만 자 × 왕복). */
    let batch = [];
    let batchSize = 0;
    for (let i = 0; i < n; i++) {
      const part = str.slice(i * CHUNK, (i + 1) * CHUNK);
      const gk = genChunkKey(key, gen, i);
      genKeys.push(gk);
      batch.push(['SET', gk, part]);
      /* v16 서버도 같은 값을 읽을 수 있게 legacy 자리에도 함께 쓴다. */
      batch.push(['SET', chunkKey(key, i), part]);
      batchSize += part.length * 2;
      if (batchSize >= 1000000) {
        await pipeline(batch);
        batch = [];
        batchSize = 0;
      }
    }
    if (batch.length) await pipeline(batch);

    /* 무결성 — 청크 수·총 길이·내용을 다시 읽어 확인한다(JSON 파싱은 verify 가). */
    let joined = '';
    for (let i = 0; i < genKeys.length; i += 2) {
      const slice = genKeys.slice(i, i + 2);
      const back = await pipeline(slice.map((k) => ['GET', k]));
      for (const row of back) {
        if (typeof row !== 'string') throw new Error('저장한 값을 다시 읽지 못했습니다.');
        joined += row;
      }
    }
    if (joined.length !== str.length || joined !== str) {
      throw new Error('저장한 값이 원본과 다릅니다.');
    }
    if (typeof options.verify === 'function') options.verify(joined);
  } catch (err) {
    /* 실패하면 방금 쓴 새 청크만 지운다 — 기존 값·헤더는 손대지 않는다. */
    try { await delChunks(genKeys); } catch (e) {}
    throw err;
  }

  let committed = true;
  try {
    if (options.expectedHead !== undefined) {
      committed = await compareAndSetHead(key, options.expectedHead, newHead);
    } else {
      await pipeline([['SET', key, newHead]]);
    }
  } catch (err) {
    /*
     * 교체를 확정하지 못했다. 응답을 못 받은 경우 실제로 반영됐을 수 있으니 헤더를 확인하고,
     * 아니면 방금 쓴 새 세대 청크만 지운다 — 기존 값·헤더는 손대지 않는다.
     */
    let cur = null;
    try { const [h] = await pipeline([['GET', key]]); cur = typeof h === 'string' ? h : null; } catch (e) { cur = null; }
    if (cur === newHead) return { ok: true, head: newHead, chunks: n, bytes: str.length };
    try { await delChunks(genKeys); } catch (e) {}
    throw err;
  }
  if (!committed) {
    /* 다른 사람이 먼저 저장했다 — 내가 쓴 세대만 지우고 알린다. */
    try { await delChunks(genKeys); } catch (e) {}
    const [cur] = await pipeline([['GET', key]]);
    return { ok: false, conflict: true, head: typeof cur === 'string' ? cur : null };
  }

  try { await cleanupChunks(key, oldHead, n); } catch (e) {}
  return { ok: true, head: newHead, chunks: n, bytes: str.length };
}

/* ---------- 공정표 상태(JSON) ---------- */

/* 상태 원문과 함께 헤더(CAS 토큰)·리비전을 돌려준다. 값이 없으면 text 는 null. */
export async function readStateSnapshot() {
  const got = await readValue(STATE_KEY);
  if (!got) return { text: null, head: null, rev: 0, chunks: 0, meta: '' };
  return { text: got.text, head: got.head, rev: got.rev, chunks: got.chunks, meta: got.meta };
}

export async function readState() {
  const got = await readStateSnapshot();
  return got.text;
}

/*
 * 상태 문서의 리비전만 가볍게 읽는다 — 헤더(GET 1번)만 읽고 청크는 읽지 않는다.
 * 화면이 20초마다 '바뀐 게 있나?'를 물을 때 쓴다(v39.89). 헤더에 리비전(rv=)이 없는
 * 옛 값이거나 읽을 수 없으면 0 — 부른 쪽은 0 이면 '모른다'로 보고 전체를 읽는다.
 */
export async function readStateRev() {
  const [headRaw] = await pipeline([['GET', STATE_KEY]]);
  const head = parseHead(headRaw);
  return head && head.rev > 0 ? head.rev : 0;
}

/*
 * 상태 JSON 을 원자적으로 쓴다.
 * expectedHead 를 주면 그 헤더일 때만 교체하고, 아니면 conflict 를 돌려준다.
 */
export async function writeState(text, opts) {
  const options = opts || {};
  const result = await setValue(STATE_KEY, text, 'json', {
    expectedHead: options.expectedHead,
    rev: options.rev,
    verify: function (value) {
      const parsed = JSON.parse(value);
      if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.sites)) {
        throw new Error('저장할 공정표 형식이 올바르지 않습니다.');
      }
    }
  });
  return result;
}

/* 저장소에 값(헤더)이 있는지만 확인한다 — 파일 존재 검증용. */
export async function valueExists(key) {
  const [head] = await pipeline([['GET', key]]);
  return head != null;
}

/*
 * 여러 키의 존재만 한 번에 확인한다(EXISTS — 값은 읽지 않는다).
 * 백업 검증처럼 수백 개 파일을 확인할 때 GET 을 하나씩 보내면 서버 함수 제한 시간(10초)을 넘긴다.
 */
export async function existingKeys(keys) {
  const list = (Array.isArray(keys) ? keys : []).filter((k) => typeof k === 'string' && k);
  const found = new Set();
  for (let i = 0; i < list.length; i += 100) {
    const slice = list.slice(i, i + 100);
    let rows = null;
    try {
      rows = await pipeline(slice.map((k) => ['EXISTS', k]));
    } catch (e) {
      rows = null;
    }
    if (!rows) {
      /* EXISTS 를 못 쓰는 저장소 — GET 으로 확인한다. */
      for (const k of slice) if (await valueExists(k)) found.add(k);
      continue;
    }
    for (let j = 0; j < slice.length; j++) if (Number(rows[j]) > 0) found.add(slice[j]);
  }
  return found;
}

/* ---------- 파일(마감사진 · 계약서 · 작업지시서 · 서명) ---------- */

export function fileKey(kind, id) {
  const k = kind === 'contract' ? 'contract'
    : (kind === 'workorder' ? 'workorder'
      : (kind === 'signature' ? 'signature'
        : (kind === 'samdo' ? 'samdo' : 'photo')));
  /* SAMDO 는 자기 파일(hhauz:f:samdo:*)만 따로 쓴다 — 마감사진·계약서와 섞이지 않는다. */
  return PREFIX + ':f:' + k + ':' + id;
}

export async function readFile(kind, id) {
  const got = await readValue(fileKey(kind, id));
  if (!got) return null;
  return { base64: got.text, type: String(got.meta || '').split(META_FLAG)[0] || 'application/octet-stream' };
}

export async function writeFile(kind, id, base64, contentType) {
  const text = String(base64 || '');
  /* 크기를 헤더 메타에 남긴다 — 저장소 사용량을 STRLEN 없이도 셀 수 있게(용량이 큰 사진이 대부분). */
  const meta = (contentType || 'application/octet-stream') + '|sz=' + text.length;
  await setValue(fileKey(kind, id), text, meta, {});
}

/* 복구 — 정해진 id 로 파일을 다시 쓴다(관리자 전용 API 에서만 호출). */
export async function restoreFile(kind, id, base64, contentType) {
  const text = String(base64 || '');
  const meta = (contentType || 'application/octet-stream') + '|sz=' + text.length;
  await setValue(fileKey(kind, id), text, meta, {});
}

export async function deleteFile(kind, id) {
  try { await delValue(fileKey(kind, id)); } catch (e) {}
}

async function delValue(key) {
  const [headRaw] = await pipeline([['GET', key]]);
  const head = parseHead(headRaw);
  const commands = [['DEL', key]];
  if (head) {
    for (let i = 0; i < head.chunks; i++) {
      commands.push(['DEL', head.gen ? genChunkKey(key, head.gen, i) : chunkKey(key, i)]);
      if (head.gen) commands.push(['DEL', chunkKey(key, i)]);
    }
  }
  for (let i = 0; i < ORPHAN_SWEEP; i++) commands.push(['DEL', chunkKey(key, i)]);
  await pipeline(commands);
}

/*
 * 파일 여러 개를 한 번에 지운다 — 현장 하나를 통째로 지울 때 파일이 수백 개여도
 * HTTP 왕복을 몇 번으로 줄인다(서버 함수 제한 시간 10초).
 * 지운 뒤 키를 다시 읽어 실제로 비워졌는지까지 확인해서 돌려준다.
 *   { requested, deleted, remaining }
 */
export async function deleteFiles(kind, ids) {
  const keys = [];
  for (const id of ids || []) {
    if (typeof id === 'string' && id) keys.push(fileKey(kind, id));
  }
  if (!keys.length) return { requested: 0, deleted: 0, remaining: 0 };

  const total = keys.length;
  for (let attempt = 0; attempt < 2; attempt++) {
    for (let i = 0; i < keys.length; i += 60) {
      const slice = keys.slice(i, i + 60);
      const heads = await pipeline(slice.map((k) => ['GET', k]));
      const commands = [];
      for (let j = 0; j < slice.length; j++) {
        const head = parseHead(heads[j]);
        commands.push(['DEL', slice[j]]);
        if (head) {
          for (let c = 0; c < head.chunks; c++) {
            commands.push(['DEL', head.gen ? genChunkKey(slice[j], head.gen, c) : chunkKey(slice[j], c)]);
            if (head.gen) commands.push(['DEL', chunkKey(slice[j], c)]);
          }
        }
        /* 청크 수가 줄며 남은 고아 청크까지 훑는다. */
        for (let c = 0; c < ORPHAN_SWEEP; c++) commands.push(['DEL', chunkKey(slice[j], c)]);
      }
      for (let i2 = 0; i2 < commands.length; i2 += 200) {
        await pipeline(commands.slice(i2, i2 + 200));
      }
    }
    let remaining = 0;
    for (let i = 0; i < keys.length; i += 100) {
      const left = await pipeline(keys.slice(i, i + 100).map((k) => ['GET', k]));
      for (const v of left) if (v != null) remaining++;
    }
    if (!remaining) return { requested: total, deleted: total, remaining: 0 };
    if (attempt === 1) return { requested: total, deleted: total - remaining, remaining };
  }
  return { requested: total, deleted: 0, remaining: total };
}

/* ---------- 저장소 사용량 ---------- */

/*
 * Redis 자체가 알려 주는 사용량(INFO memory 의 used_memory).
 * 정보에는 실제로 저장된 값·인덱스·오버헤드가 모두 들어간다.
 * 지원하지 않는 저장소면 null(부른 쪽에서 본문·파일 바이트를 직접 합산한다).
 */
export async function storageUsage() {
  const cmds = [['INFO', 'memory'], ['INFO']];
  for (const c of cmds) {
    try {
      const [info] = await pipeline([c]);
      const text = typeof info === 'string' ? info : (info && typeof info === 'object' ? JSON.stringify(info) : '');
      /* used_memory_lua 같은 다른 필드에 걸리지 않게 줄 시작의 used_memory 만 집는다. */
      const m = text.match(/(?:^|[\r\n"',{ ])used_memory["']?\s*[:=]\s*(\d+)/);
      if (m) return { bytes: Number(m[1]), source: 'redis', raw: text.slice(0, 300) };
      if (text) return { bytes: null, source: 'redis-noparse', raw: text.slice(0, 300) };
    } catch (e) {
      var _last = e;
    }
  }
  return null;
}

/*
 * 파일 키 여러 개가 실제로 차지한 바이트 — 헤더에서 청크 수를 읽고 STRLEN 으로 잰다.
 * INFO 를 못 쓰는 저장소에서 쓰는 fallback. 재지 못하면 null.
 */
export async function measureStoredBytes(keys) {
  const list = Array.isArray(keys) ? keys.filter((k) => typeof k === 'string' && k) : [];
  if (!list.length) return 0;
  let total = 0;
  try {
    for (let i = 0; i < list.length; i += 100) {
      const slice = list.slice(i, i + 100);
      const heads = await pipeline(slice.map((k) => ['GET', k]));
      const targets = [];
      for (let j = 0; j < slice.length; j++) {
        const head = parseHead(heads[j]);
        if (!head) continue;
        total += String(heads[j]).length;
        /* 저장할 때 남긴 크기(sz)가 있으면 그대로 더한다 — STRLEN 없이도 정확하다. */
        const sz = String(head.meta || '').match(/(?:^|\|)sz=(\d+)/);
        if (sz) { total += Number(sz[1]) || 0; continue; }
        for (let c = 0; c < head.chunks; c++) {
          targets.push(head.gen ? genChunkKey(slice[j], head.gen, c) : chunkKey(slice[j], c));
        }
      }
      for (let c = 0; c < targets.length; c += 200) {
        try {
          const lens = await pipeline(targets.slice(c, c + 200).map((k) => ['STRLEN', k]));
          for (const n of lens) total += Number(n) || 0;
        } catch (e) { /* STRLEN 을 못 쓰는 저장소 — 있는 것만 센다 */ }
      }
    }
  } catch (e) {
    return null;
  }
  return total;
}

/* ---------- 로그인 실패 횟수(Redis) ---------- */

/* 카운터를 1 올리고, 처음 만들어질 때만 TTL 을 건다. */
export async function incrCounter(key, ttlSeconds) {
  const [n] = await pipeline([['INCR', key]]);
  const count = Number(n) || 0;
  if (count === 1) {
    try { await pipeline([['EXPIRE', key, String(Math.max(1, Math.round(ttlSeconds)))]]); } catch (e) {}
  }
  return count;
}

export async function getCounter(key) {
  const [v] = await pipeline([['GET', key]]);
  return Number(v) || 0;
}

export async function resetCounter(key) {
  try { await pipeline([['DEL', key]]); } catch (e) {}
}

/* ---------- 작은 값(Web Push 구독 · VAPID 키) ---------- */

/*
 * 청크하지 않는 짧은 문자열 하나를 읽고 쓴다.
 * Web Push 구독 목록·VAPID 키처럼 몇 KB 안쪽인 값에만 쓴다(사진·상태는 위의 readValue/setValue).
 */
export async function readKey(key) {
  const [v] = await pipeline([['GET', key]]);
  if (v == null) return null;
  return typeof v === 'string' ? v : String(v);
}

export async function writeKey(key, value) {
  await pipeline([['SET', key, String(value == null ? '' : value)]]);
}

export async function deleteKey(key) {
  try { await pipeline([['DEL', key]]); } catch (e) {}
}

/*
 * 값이 없을 때만 쓴다(SET NX) — 여러 함수 인스턴스가 동시에 같은 값을 처음 만들 때
 * 마지막에 쓴 값만 살아남는 경쟁을 피한다. 썼으면 true, 이미 있으면 false.
 * NX 를 지원하지 않는 저장소면 false 를 돌려주고, 부른 쪽이 다시 읽어 판단한다.
 */
export async function writeKeyIfAbsent(key, value) {
  const [r] = await pipeline([['SET', key, String(value == null ? '' : value), 'NX']]);
  return r === 'OK';
}

/* 남은 만료 시간(초). 만료가 없으면 -1, 키가 없으면 -2, 잴 수 없으면 -1. */
export async function ttlSeconds(key) {
  try {
    const [v] = await pipeline([['TTL', key]]);
    const n = Number(v);
    return Number.isFinite(n) ? n : -1;
  } catch (e) {
    return -1;
  }
}
