// 저장소에 실제로 들어 있는 파일(마감사진·계약서·작업지시서·서명) 목록 — 한 곳에서만 센다.
//
// 이 목록을 쓰는 곳이 셋이라 서로 어긋나면 데이터가 조용히 사라진다.
//   ① 백업(GET /api/backup) — 이 목록의 파일을 ZIP 에 담는다
//   ② 복구 검증(verify)      — 이 목록의 파일이 저장소에 있는지 확인한다
//   ③ 정리(pruneFiles)       — 문서에서 빠진 파일을 Redis 에서 지운다
// ②③ 은 api/schedule.js, ① 은 api/backup.js 가 부른다.
//
// v39.88 — 예전 backup.js 의 목록에는 제안서 대표·슬롯·수기·추가 항목의 사진과
// 홈 대표 이미지(homeHeroImage)가 빠져 있었다. 화면에는 보이는데 백업 ZIP 에는 파일이
// 들어가지 않아, 그 ZIP 으로 복구하면 대표 이미지·제안서 사진이 깨졌다.
// 이제 세 곳이 같은 함수를 쓰므로 그런 누락이 다시 생기지 않는다.
//
// 돌려주는 모양: [{ kind:'photo'|'contract'|'workorder'|'signature', id, name?, type?, size? }]
// id 가 이 앱이 만든 파일 id(20~64자 hex/uuid)가 아니면(카탈로그 http 주소 등) 넣지 않는다.

const ID_RE = /^[0-9a-f-]{20,64}$/i;

function isFileId(v) {
  return typeof v === 'string' && ID_RE.test(v);
}

function pushFile(out, seen, kind, id, extra) {
  if (!isFileId(id)) return;
  const key = kind + ':' + id;
  if (seen.has(key)) return;
  seen.add(key);
  const row = { kind, id };
  if (extra && extra.name) row.name = String(extra.name).slice(0, 90);
  if (extra && extra.type) row.type = String(extra.type).slice(0, 60);
  if (extra && Number.isFinite(Number(extra.size)) && Number(extra.size) > 0) row.size = Number(extra.size);
  out.push(row);
}

/* 제안서 안에서 사진 id 를 가리키는 모든 자리. */
function pushProposalFiles(out, seen, proposal) {
  if (!proposal || typeof proposal !== 'object') return;
  const images = (proposal.images && typeof proposal.images === 'object') ? proposal.images : {};
  for (const k of Object.keys(images)) pushFile(out, seen, 'photo', images[k]);
  const slots = (proposal.slots && typeof proposal.slots === 'object') ? proposal.slots : {};
  for (const k of Object.keys(slots)) {
    const s = slots[k];
    if (s && typeof s === 'object') pushFile(out, seen, 'photo', s.image);
  }
  const extras = (proposal.extras && typeof proposal.extras === 'object') ? proposal.extras : {};
  for (const listKey of ['materials', 'products', 'appliances']) {
    for (const e of Array.isArray(extras[listKey]) ? extras[listKey] : []) {
      if (e && typeof e === 'object') pushFile(out, seen, 'photo', e.image);
    }
  }
  const manual = (proposal.manual && typeof proposal.manual === 'object') ? proposal.manual : {};
  for (const k of Object.keys(manual)) {
    for (const e of Array.isArray(manual[k]) ? manual[k] : []) {
      if (e && typeof e === 'object') pushFile(out, seen, 'photo', e.image);
    }
  }
}

/*
 * state(정규화 전·후 모두)에서 저장소 파일 목록을 만든다.
 * state 는 { sites:[…], homeHeroImage } 모양의 JSON 객체.
 */
export function stateFileRefs(state) {
  const out = [];
  const seen = new Set();
  if (!state || typeof state !== 'object') return out;
  pushFile(out, seen, 'photo', state.homeHeroImage);
  for (const s of Array.isArray(state.sites) ? state.sites : []) {
    if (!s || typeof s !== 'object') continue;
    for (const t of Array.isArray(s.tasks) ? s.tasks : []) {
      if (!t || typeof t !== 'object') continue;
      for (const id of Array.isArray(t.photos) ? t.photos : []) pushFile(out, seen, 'photo', id);
      for (const w of Array.isArray(t.workOrders) ? t.workOrders : []) {
        if (w && typeof w === 'object') pushFile(out, seen, 'workorder', w.id, w);
      }
    }
    for (const c of Array.isArray(s.contracts) ? s.contracts : []) {
      if (c && typeof c === 'object') pushFile(out, seen, 'contract', c.id, c);
    }
    /* AS 접수 사진·처리 완료 사진 — 일반 마감사진과 같은 photo 종류. */
    for (const a of Array.isArray(s.asRequests) ? s.asRequests : []) {
      if (!a || typeof a !== 'object') continue;
      for (const id of Array.isArray(a.photos) ? a.photos : []) pushFile(out, seen, 'photo', id);
      for (const id of Array.isArray(a.donePhotos) ? a.donePhotos : []) pushFile(out, seen, 'photo', id);
    }
    /* 지출 영수증 사진. */
    const expenses = (s.finance && Array.isArray(s.finance.expenses)) ? s.finance.expenses : [];
    for (const e of expenses) {
      for (const id of (e && Array.isArray(e.receipts)) ? e.receipts : []) pushFile(out, seen, 'photo', id);
    }
    /* 제안서 — 대표 이미지(__cover 포함)·슬롯·수기·추가 항목 사진. */
    pushProposalFiles(out, seen, s.proposal);
    /* 추가공사·변경 고객 서명. */
    for (const c of Array.isArray(s.changes) ? s.changes : []) {
      if (c && typeof c === 'object' && c.sig) pushFile(out, seen, 'signature', c.sig, { type: 'image/png' });
    }
  }
  return out;
}

/* 위 목록을 종류별 Set 으로 — 정리(pruneFiles)·용량 계산이 쓰는 모양. */
export function stateFileSets(state) {
  const sets = { photos: new Set(), docs: new Set(), workOrders: new Set(), signatures: new Set() };
  for (const f of stateFileRefs(state)) {
    if (f.kind === 'photo') sets.photos.add(f.id);
    else if (f.kind === 'contract') sets.docs.add(f.id);
    else if (f.kind === 'workorder') sets.workOrders.add(f.id);
    else if (f.kind === 'signature') sets.signatures.add(f.id);
  }
  return sets;
}
