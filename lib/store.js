// 하우즈 현장공정표 — 저장소 어댑터 (Upstash Redis REST)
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

const REST_URL = String(process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || '').replace(/\/+$/, '');
const REST_TOKEN = String(process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || '');
const CHUNK = 400000;
const HEAD = 'V1';
const PREFIX = 'hhauz';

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

function parseHead(value) {
  if (typeof value !== 'string') return null;
  const parts = value.split(':');
  if (parts.length < 3 || parts[0] !== HEAD) return null;
  const n = Number(parts[1]);
  if (!Number.isFinite(n) || n < 1) return null;
  return { chunks: n, meta: parts.slice(2).join(':') };
}

/* 값 하나를 저장한다. meta 는 헤더에 함께 넣는 짧은 문자열(파일 형식 등). */
async function setValue(key, text, meta) {
  const str = String(text == null ? '' : text);
  const n = Math.max(1, Math.ceil(str.length / CHUNK));
  const commands = [['SET', key, HEAD + ':' + n + ':' + (meta || '')]];
  for (let i = 0; i < n; i++) {
    commands.push(['SET', chunkKey(key, i), str.slice(i * CHUNK, (i + 1) * CHUNK)]);
  }
  await pipeline(commands);
  return { key, bytes: str.length, chunks: n };
}

/* 값 하나를 읽는다. 없으면 null. */
async function getValue(key) {
  const [headRaw] = await pipeline([['GET', key]]);
  if (headRaw == null) return null;
  const head = parseHead(headRaw);
  if (!head) return null;
  const rows = await pipeline(head.chunks === 1
    ? [['GET', chunkKey(key, 0)]]
    : Array.from({ length: head.chunks }, (_, i) => ['GET', chunkKey(key, i)]));
  let text = '';
  for (const row of rows) {
    if (row == null) return null;
    text += row;
  }
  return { text, meta: head.meta };
}

async function delValue(key) {
  const [headRaw] = await pipeline([['GET', key]]);
  const head = parseHead(headRaw);
  const commands = [['DEL', key]];
  if (head) {
    for (let i = 0; i < head.chunks; i++) commands.push(['DEL', chunkKey(key, i)]);
  }
  await pipeline(commands);
}

/* ---------- 공정표 상태(JSON) ---------- */

export async function readState() {
  const got = await getValue(STATE_KEY);
  return got ? got.text : null;
}

export async function writeState(text) {
  await setValue(STATE_KEY, text, 'json');
}

/* ---------- 파일(마감사진 · 계약서 · 작업지시서) ---------- */

export function fileKey(kind, id) {
  const k = kind === 'contract' ? 'contract'
    : (kind === 'workorder' ? 'workorder'
      : (kind === 'signature' ? 'signature' : 'photo'));
  return PREFIX + ':f:' + k + ':' + id;
}

export async function readFile(kind, id) {
  const got = await getValue(fileKey(kind, id));
  if (!got) return null;
  return { base64: got.text, type: got.meta || 'application/octet-stream' };
}

export async function writeFile(kind, id, base64, contentType) {
  await setValue(fileKey(kind, id), base64, contentType || 'application/octet-stream');
}

export async function deleteFile(kind, id) {
  try { await delValue(fileKey(kind, id)); } catch (e) {}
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
          for (let c = 0; c < head.chunks; c++) commands.push(['DEL', chunkKey(slice[j], c)]);
        }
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
