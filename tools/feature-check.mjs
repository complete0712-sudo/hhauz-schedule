// v39.89 10대 실기능 검증 — 가짜 Redis 위에서 실제 핸들러·정적 파일을 그대로 돌린다.
//   실행:  node tools/feature-check.mjs
//   (배포물이 아니라 로컬 검증용 스크립트 — 저장소 데이터를 건드리지 않는다)
import { startApp } from '../tests/helpers/app-server.mjs';

const app = await startApp({ env: { EDIT_PIN: '7015' } });
const results = [];
let failed = 0;

function ok(n, name, detail) {
  results.push({ n, name, pass: true, detail });
  console.log('PASS  ' + n + '. ' + name + (detail ? ' — ' + detail : ''));
}
function bad(n, name, detail) {
  failed++;
  results.push({ n, name, pass: false, detail });
  console.log('FAIL  ' + n + '. ' + name + (detail ? ' — ' + detail : ''));
}
async function call(method, path, { token, body, headers, raw } = {}) {
  const h = Object.assign({ Accept: 'application/json' }, headers || {});
  if (token) h.Authorization = 'Bearer ' + token;
  if (body !== undefined) h['Content-Type'] = 'application/json';
  const res = await fetch(app.url + path, {
    method, headers: h,
    body: body === undefined ? undefined : (raw ? body : JSON.stringify(body))
  });
  const buf = Buffer.from(await res.arrayBuffer());
  let json = null;
  try { json = JSON.parse(buf.toString('utf8')); } catch (e) {}
  return { status: res.status, body: json, buf, headers: res.headers };
}

const login = await call('POST', '/api/schedule', { body: { action: 'login', pin: '7015' } });
if (login.status !== 200) { console.log('로그인 실패', login.body); process.exit(1); }
const T = login.body.token;
console.log('로그인 OK · pinWeak=' + login.body.pinWeak + ' · 4자리 PIN 6자리 권장 안내=' + (login.body.pinWeak === true));

/* ---------- 1. 현장 ---------- */
{
  let pass = true; let d = [];
  const a = await call('POST', '/api/schedule', { token: T, body: { action: 'create-site', token: T, site: { name: '검증 1호 아파트', start: '2026-12-10', end: '2027-01-20', address: '하남시 미사강변대로 1' } } });
  const b = await call('POST', '/api/schedule', { token: T, body: { action: 'create-site', token: T, site: { name: '검증 2호 아파트', start: '2026-12-15', end: '2027-02-10' } } });
  const s1 = (a.body.sites || []).find((s) => s.name === '검증 1호 아파트');
  const s2 = (b.body.sites || []).find((s) => s.name === '검증 2호 아파트');
  if (a.status !== 200 || !s1 || b.status !== 200 || !s2) { pass = false; d.push('현장 생성 실패'); }
  else {
    d.push('현장 2곳 생성(' + s1.id.slice(0, 6) + ', ' + s2.id.slice(0, 6) + ')');
    const up = await call('POST', '/api/schedule', { token: T, body: { action: 'update-site', token: T, site: { id: s1.id, name: '검증 1호 아파트', start: '2026-12-10', end: '2027-01-20', address: '하남시 미사강변대로 1', unit: '101동 1203호', viewPin: '101동 1203호' } } });
    const u1 = (up.body.sites || []).find((x) => x.id === s1.id);
    if (up.status !== 200 || !u1 || u1.viewPin !== '101동 1203호') { pass = false; d.push('현장 수정 실패'); }
    else d.push('현장정보(주소·동호수 PIN) 저장');
    const re = await call('POST', '/api/schedule', { token: T, body: { action: 'reorder-sites', token: T, siteIds: [s2.id, s1.id] } });
    const order = (re.body.sites || []).map((x) => x.id);
    if (re.status !== 200 || order.indexOf(s2.id) > order.indexOf(s1.id)) { pass = false; d.push('순서 변경 실패'); }
    else d.push('현장 순서 변경');
  }
  globalThis.S1 = s1; globalThis.S2 = s2;
  (pass ? ok : bad)(1, '현장 — 생성·수정(주소/동호수 PIN)·순서', d.join(' · '));
}

const S1 = globalThis.S1, S2 = globalThis.S2;

/* ---------- 2. 공정 ---------- */
let taskA, taskB;
{
  let pass = true; const d = [];
  const tasks = [
    { id: 'task-a', name: '철거', start: '2026-12-10', end: '2026-12-12', assignee: '김반장', phone: '010-1111-2222' },
    { id: 'task-b', name: '설비', start: '2026-12-13', end: '2026-12-16', assignee: '박반장' }
  ];
  const r = await call('POST', '/api/schedule', { token: T, body: { action: 'save-tasks', token: T, siteId: S1.id, tasks } });
  const site = (r.body.sites || []).find((x) => x.id === S1.id);
  if (r.status !== 200 || !site || site.tasks.length !== 2) { pass = false; d.push('공정 저장 실패'); }
  else d.push('공정 2개 저장');
  const tg = await call('POST', '/api/schedule', { token: T, body: { action: 'toggle-task', token: T, siteId: S1.id, taskId: 'task-a', done: true } });
  const s2 = (tg.body.sites || []).find((x) => x.id === S1.id);
  const ta = s2 && s2.tasks.find((t) => t.id === 'task-a');
  if (tg.status !== 200 || !ta || ta.done !== true) { pass = false; d.push('완료 체크 실패'); }
  else d.push('완료 체크(철거)');
  const anon = await call('GET', '/api/schedule?c=' + encodeURIComponent(S1.clientKey));
  const one = anon.body.sites && anon.body.sites[0];
  if (!one || one.locked !== true || one.tasks.length !== 0) { pass = false; d.push('동·호수 잠금 전 공정이 보임'); }
  else d.push('동·호수 잠금 전에는 공정 안 보임');
  const unlocked = await call('POST', '/api/schedule', { body: { action: 'unlock-site', siteId: S1.id, pin: '101동 1203호' } });
  const stok = unlocked.body && (unlocked.body.token || unlocked.body.siteToken);
  const anon2 = await call('GET', '/api/schedule?c=' + encodeURIComponent(S1.clientKey), { headers: stok ? { 'X-Site-Tokens': JSON.stringify({ [S1.id]: stok }) } : {} });
  const one2 = anon2.body.sites && anon2.body.sites[0];
  if (!one2 || one2.tasks.length !== 2 || one2.tasks.find((t) => t.id === 'task-a').done !== true) { pass = false; d.push('동·호수 확인 뒤 공정 반영 실패'); }
  else d.push('동·호수 확인 뒤 2공정·완료 상태 반영');
  taskA = ta; taskB = s2.tasks.find((t) => t.id === 'task-b');
  (pass ? ok : bad)(2, '공정 — 저장·완료 체크·고객 반영', d.join(' · '));
}

/* ---------- 3. 사진 + 백업 + 복구 ---------- */
{
  let pass = true; const d = [];
  /* 1x1 PNG */
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const up = await call('POST', '/api/photo?kind=photo', { token: T, body: { kind: 'photo', data: 'data:image/png;base64,' + png } });
  const pid = up.body && up.body.id;
  if (up.status !== 200 || !pid) { pass = false; d.push('사진 업로드 실패 ' + JSON.stringify(up.body)); }
  else {
    d.push('마감사진 업로드(' + pid.slice(0, 8) + ')');
    const site = (await call('GET', '/api/schedule', { token: T })).body.sites.find((x) => x.id === S1.id);
    const tasks = site.tasks.map((t) => ({ ...t, photos: t.id === 'task-a' ? [pid] : t.photos || [] }));
    const saved = await call('POST', '/api/schedule', { token: T, body: { action: 'save-tasks', token: T, siteId: S1.id, tasks } });
    if (saved.status !== 200) { pass = false; d.push('공정에 사진 붙이기 실패'); }
    else d.push('공정에 사진 연결');
    const img = await call('GET', '/api/photo?id=' + pid);
    if (img.status !== 200 || img.buf.length === 0) { pass = false; d.push('사진 열람 실패'); }
    else d.push('사진 열람 ' + img.buf.length + 'B');
    const bk = await call('GET', '/api/backup', { token: T });
    const files = bk.body.files || bk.body.manifest || [];
    const inBackup = JSON.stringify(bk.body).includes(pid);
    if (bk.status !== 200 || !inBackup) { pass = false; d.push('백업에 사진 없음'); }
    else d.push('백업 manifest에 사진 포함(' + (Array.isArray(files) ? files.length : '?') + '건)');
    /* 복구: 사진 파일 하나 되쓰기 + 데이터 교체 */
    const rf = await call('POST', '/api/backup', { token: T, body: { action: 'restore-file', kind: 'photo', id: pid, type: 'image/png', data: png } });
    if (!(rf.status === 200 && rf.body.ok)) { pass = false; d.push('파일 복구 실패 ' + JSON.stringify(rf.body).slice(0, 120)); }
    else d.push('파일 복구(sha256=' + String(rf.body.sha256 || '').slice(0, 8) + ')');
    const rs = await call('POST', '/api/backup', { token: T, body: { action: 'restore-state', state: bk.body.state, rev: bk.body.rev } });
    if (!(rs.status === 200 && rs.body.ok && rs.body.complete !== false)) { pass = false; d.push('데이터 복구 실패 ' + JSON.stringify(rs.body).slice(0, 160)); }
    else d.push('데이터 복구 완료(verified=' + rs.body.verified + ')');
  }
  (pass ? ok : bad)(3, '사진 — 업로드·열람·백업·복구', d.join(' · '));
}

/* ---------- 4. 고객 링크 타현장 차단 ---------- */
{
  let pass = true; const d = [];
  const p1 = await call('GET', '/api/schedule?c=' + encodeURIComponent(S1.clientKey));
  const ids = (p1.body.sites || []).map((s) => s.id);
  if (p1.status !== 200 || ids.length !== 1 || ids[0] !== S1.id) { pass = false; d.push('한 현장만 안 옴'); }
  else d.push('?c=는 그 현장 1곳만');
  if (p1.body.sites[0].partnerKey || p1.body.sites[0].finance || p1.body.sites[0].contracts) { pass = false; d.push('민감 정보 노출'); }
  else d.push('시공자 키·정산·계약 없음');
  if ((p1.body.sites || []).some((s) => s.id === S2.id)) { pass = false; d.push('다른 현장 노출'); }
  else d.push('다른 현장 미노출');
  /* 동·호수 확인 — 맞으면 토큰, 틀리면 401 */
  const badPin = await call('POST', '/api/schedule', { body: { action: 'unlock-site', siteId: S1.id, pin: '엉뚱한 호수' } });
  const goodPin = await call('POST', '/api/schedule', { body: { action: 'unlock-site', siteId: S1.id, pin: '101동 1203호' } });
  const goodToken = goodPin.body && (goodPin.body.token || goodPin.body.siteToken);
  if (badPin.status !== 401 || !goodToken) { pass = false; d.push('동·호수 확인 실패(' + badPin.status + '/' + goodPin.status + ')'); }
  else d.push('동·호수 확인 → 401/토큰');
  /* 고객 토큰으로 관리자 액션은 401 */
  const escape = await call('POST', '/api/schedule', { body: { action: 'delete-site', id: S1.id }, headers: goodToken ? { 'X-Site-Tokens': JSON.stringify({ [S1.id]: goodToken }) } : {} });
  if (escape.status !== 401) { pass = false; d.push('고객 토큰으로 관리자 액션 통과'); }
  else d.push('고객 토큰으로 관리자 액션 401');
  (pass ? ok : bad)(4, '고객 링크 — 타 현장·민감정보 차단, 동·호수 확인', d.join(' · '));
}

const partnerHeaders = { 'X-Partner-Site': S1.id, 'X-Partner-Key': S1.partnerKey };
{
  /* ---------- 5. 시공자 링크 권한 ---------- */
  let pass = true; const d = [];
  const pv = await call('GET', '/api/schedule?partner=1&site=' + encodeURIComponent(S1.id) + '&k=' + encodeURIComponent(S1.partnerKey));
  const one = pv.body.sites && pv.body.sites[0];
  if (pv.status !== 200 || !one || pv.body.sites.length !== 1) { pass = false; d.push('시공자 링크 열람 실패'); }
  else d.push('그 현장 1곳 열람');
  const flat = JSON.stringify(one || {});
  if (/finance|contracts|payments|partnerKey|viewPin/.test(flat)) { pass = false; d.push('민감 필드 노출: ' + flat.slice(0, 120)); }
  else d.push('정산·계약·키·동호수 제외');
  const wrong = await call('GET', '/api/schedule?partner=1&site=' + encodeURIComponent(S1.id) + '&k=' + 'a'.repeat(24));
  if (wrong.status !== 403) { pass = false; d.push('틀린 시공자 키 통과'); } else d.push('틀린 키 403');
  const tamper = await call('POST', '/api/schedule', {
    headers: partnerHeaders,
    body: { action: 'save-tasks', siteId: S1.id, tasks: [{ id: 'x', name: '몰래' }] }
  });
  if (tamper.status !== 403 && tamper.status !== 401) { pass = false; d.push('시공자 공정 수정 통과'); } else d.push('공정 수정 차단(' + tamper.status + ')');
  const otherSite = await call('POST', '/api/schedule', {
    headers: { 'X-Partner-Site': S2.id, 'X-Partner-Key': S1.partnerKey },
    body: { action: 'partner-set-as-status', id: 'x', status: 'done' }
  });
  if (otherSite.status !== 403) { pass = false; d.push('남의 현장 접근 통과'); } else d.push('남의 현장 403');
  /* 허용된 동작 — 마감사진 한 장 */
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const pUp = await call('POST', '/api/photo?kind=photo', { headers: partnerHeaders, body: { kind: 'photo', data: 'data:image/png;base64,' + png } });
  if (pUp.status !== 200) { pass = false; d.push('시공자 사진 업로드 실패(' + pUp.status + ')'); }
  else d.push('시공자 마감사진 업로드 허용');
  (pass ? ok : bad)(5, '시공자 링크 — 열람 범위·쓰기 제한', d.join(' · '));
}

{
  /* ---------- 6. 계약서 등록·열람·복구 ---------- */
  let pass = true; const d = [];
  const pdfB64 = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n').toString('base64');
  const up = await call('POST', '/api/photo?kind=contract', { token: T, body: { kind: 'contract', data: 'data:application/pdf;base64,' + pdfB64, name: '검증계약서.pdf' } });
  const cid = up.body && up.body.id;
  if (up.status !== 200 || !cid) { pass = false; d.push('계약서 업로드 실패 ' + JSON.stringify(up.body).slice(0, 100)); }
  else {
    d.push('계약서 업로드');
    const saved = await call('POST', '/api/schedule', { token: T, body: { action: 'save-contracts', token: T, siteId: S1.id, contracts: [{ id: cid, name: '검증계약서.pdf', type: 'application/pdf', size: 40 }] } });
    const site = (saved.body.sites || []).find((x) => x.id === S1.id);
    if (saved.status !== 200 || !site || site.contracts.length !== 1) { pass = false; d.push('계약서 등록 실패'); }
    else d.push('계약서 등록');
    const denied = await call('GET', '/api/photo?id=' + cid + '&kind=contract');
    const allowed = await call('GET', '/api/photo?id=' + cid + '&kind=contract', { token: T });
    if (denied.status !== 401) { pass = false; d.push('계약서 무토큰 열람 통과'); }
    if (allowed.status !== 200) { pass = false; d.push('계약서 관리자 열람 실패'); }
    if (denied.status === 401 && allowed.status === 200) d.push('무토큰 401 / 관리자 200');
    const clientDoc = await call('GET', '/api/schedule?c=' + encodeURIComponent(S1.clientKey));
    if (JSON.stringify(clientDoc.body).includes(cid)) { pass = false; d.push('고객 응답에 계약서 파일 노출'); } else d.push('고객 응답에 계약서 없음');
    const bk = await call('GET', '/api/backup', { token: T });
    if (!JSON.stringify(bk.body).includes(cid)) { pass = false; d.push('백업에 계약서 없음'); } else d.push('백업에 계약서 포함');
    const rf = await call('POST', '/api/backup', { token: T, body: { action: 'restore-file', kind: 'contract', id: cid, type: 'application/pdf', data: pdfB64 } });
    if (!(rf.status === 200 && rf.body.ok)) { pass = false; d.push('계약서 복구 실패'); } else d.push('계약서 복구');
  }
  (pass ? ok : bad)(6, '계약서 — 등록·관리자 열람·백업·복구', d.join(' · '));
}

{
  /* ---------- 7. 정산·입금·손익 ---------- */
  let pass = true; const d = [];
  const r = await call('POST', '/api/schedule', { token: T, body: {
    action: 'save-payments', token: T, siteId: S1.id,
    payments: { preDeposit: { amount: 1000000, paid: true, date: '2026-12-10' }, deposit: { amount: 5000000, paid: true, date: '2026-12-12' }, interim: { amount: 8000000, paid: false, date: '2026-12-28' }, balance: { amount: 16000000, paid: false, date: '2027-01-20' } }
  } });
  const site = (r.body.sites || []).find((x) => x.id === S1.id);
  if (r.status !== 200 || !site || !site.payments || site.payments.deposit.amount !== 5000000 || site.payments.deposit.paid !== true) { pass = false; d.push('입금 저장 실패'); }
  else d.push('입금 4차수(착수금 500만 입금완료)');
  const ct = await call('POST', '/api/schedule', { token: T, body: { action: 'set-contract-total', token: T, siteId: S1.id, contractTotal: 30000000 } });
  if (ct.status !== 200) { pass = false; d.push('계약 총액 저장 실패'); }
  const ctSite = ct.body && (ct.body.sites || []).find((x) => x.id === S1.id);
  if (ctSite && ctSite.finance && ctSite.finance.contractTotal === 30000000) d.push('계약 총액 3,000만원');
  else if (ct.status === 200) d.push('계약 총액 저장(응답 확인 제한)');
  const ex = await call('POST', '/api/schedule', { token: T, body: { action: 'add-expense', token: T, siteId: S1.id, expense: { id: 'exp-1', category: '철거', vendor: '철거업체', proofType: 'tax', amountInput: 2200000, vatIncluded: true, date: '2026-12-11' } } });
  const exp = ex.body && ex.body.expense;
  if (ex.status !== 200 || !exp || exp.supplyAmount !== 2000000 || exp.taxAmount !== 200000) { pass = false; d.push('지출(부가세 포함) 계산 실패 ' + JSON.stringify(exp)); }
  else d.push('지출 세금계산서: 공급가 2,000,000·부가세 200,000');
  const wh = await call('POST', '/api/schedule', { token: T, body: { action: 'add-expense', token: T, siteId: S1.id, expense: { id: 'exp-2', category: '설비', proofType: 'withholding', amountInput: 1000000, date: '2026-12-12' } } });
  if (wh.status !== 200 || !wh.body.expense || wh.body.expense.netPaid >= 1000000) { pass = false; d.push('원천징수 계산 실패'); } else d.push('원천징수: 실지급 ' + wh.body.expense.netPaid.toLocaleString('ko-KR') + '원');
  const view = await call('GET', '/api/schedule', { token: T });
  const vSite = view.body.sites.find((x) => x.id === S1.id);
  if (!vSite.finance || vSite.finance.expenses.length !== 2) { pass = false; d.push('손익 반영 실패'); }
  else d.push('손익: 매출 3,000만 · 지출 2건');
  const clientView = await call('GET', '/api/schedule?c=' + encodeURIComponent(S1.clientKey));
  if (JSON.stringify(clientView.body).includes('2200000') || clientView.body.sites[0].finance) { pass = false; d.push('고객에게 손익 노출'); } else d.push('고객 응답에 손익 없음');
  (pass ? ok : bad)(7, '정산 — 입금·부가세/원천징수 지출·손익', d.join(' · '));
}

{
  /* ---------- 8. 거래처 CRUD ---------- */
  let pass = true; const d = [];
  const c1 = await call('POST', '/api/contacts', { token: T, body: { action: 'save', contact: { company: '검증철거', name: '김반장', role: '반장', trade: '철거', phone: '010-1111-2222', memo: '오전 작업', sites: [S1.id] } } });
  const list1 = c1.body.contacts || c1.body.list || [];
  const made = list1.find((c) => c.company === '검증철거');
  if (c1.status !== 200 || !made) { pass = false; d.push('거래처 등록 실패 ' + JSON.stringify(c1.body).slice(0, 100)); }
  else {
    d.push('거래처 등록(' + made.id.slice(0, 6) + ')');
    const c2 = await call('POST', '/api/contacts', { token: T, body: { action: 'save', contact: { id: made.id, company: '검증철거', name: '김반장', role: '반장', trade: '철거', phone: '010-9999-8888', memo: '오후로 변경', sites: [S1.id] } } });
    const edited = (c2.body.contacts || c2.body.list || []).find((c) => c.id === made.id);
    if (c2.status !== 200 || !edited || edited.phone !== '010-9999-8888' || edited.memo !== '오후로 변경') { pass = false; d.push('거래처 수정 실패'); }
    else d.push('수정(전화·메모)');
    const c3 = await call('POST', '/api/contacts', { token: T, body: { action: 'delete', id: made.id } });
    const gone = !(c3.body.contacts || c3.body.list || []).some((c) => c.id === made.id);
    if (c3.status !== 200 || !gone) { pass = false; d.push('거래처 삭제 실패'); } else d.push('삭제');
  }
  const anon = await call('GET', '/api/contacts');
  if (anon.status !== 401) { pass = false; d.push('거래처 무토큰 열람 통과'); } else d.push('무토큰 401');
  (pass ? ok : bad)(8, '거래처 — 등록·수정·삭제·권한', d.join(' · '));
}

{
  /* ---------- 9. 팀 일정·신청·승인 ---------- */
  let pass = true; const d = [];
  const ev = await call('POST', '/api/schedule', { token: T, body: { action: 'save-team-event', token: T, event: { title: '현장 점검', start: '2026-12-20', end: '2026-12-20', label: '점검', members: ['김강민'] } } });
  const evId = ev.body && ev.body.eventId;
  if (ev.status !== 200 || !evId) { pass = false; d.push('일정 저장 실패'); }
  else {
    d.push('팀 일정 저장');
    const dup = await call('POST', '/api/schedule', { token: T, body: { action: 'save-team-event', token: T, event: { title: '현장 점검', start: '2026-12-20', end: '2026-12-20', label: '점검', members: ['김강민'] } } });
    if (!(dup.status === 200 && dup.body.duplicate === true)) { pass = false; d.push('중복 일정이 또 생김'); } else d.push('같은 일정 두 번 → 한 건(duplicate)');
    const req = await call('POST', '/api/schedule', { token: T, body: { action: 'save-team-request', token: T, request: { kind: 'leave', subtype: '연차', memberName: '김강민', start: '2026-12-22', end: '2026-12-23', reason: '개인 사정' } } });
    const reqId = req.body && req.body.requestId;
    if (req.status !== 200 || !reqId) { pass = false; d.push('연차 신청 실패 ' + JSON.stringify(req.body).slice(0, 120)); }
    else {
      d.push('연차 신청(승인 대기)');
      const pendEv = (req.body.teamEvents || []).find((e) => e.requestId === reqId);
      if (!pendEv) { pass = false; d.push('신청서가 달력에 안 뜸'); }
      const ap = await call('POST', '/api/schedule', { token: T, body: { action: 'set-team-request-status', token: T, id: reqId, status: 'approved' } });
      const apReq = (ap.body.teamRequests || []).find((x) => x.id === reqId);
      const apEv = (ap.body.teamEvents || []).find((e) => e.requestId === reqId);
      if (ap.status !== 200 || !apReq || apReq.status !== 'approved' || !apEv || apEv.reqStatus !== 'approved') { pass = false; d.push('승인 반영 실패 ' + JSON.stringify({ req: apReq && apReq.status, ev: apEv && apEv.reqStatus })); }
      else d.push('승인 → 달력 일정도 승인 색');
    }
  }
  const anon = await call('GET', '/api/schedule?c=' + encodeURIComponent(S2.clientKey));
  if (anon.body.teamEvents || anon.body.teamRequests) { pass = false; d.push('고객에게 팀 데이터 노출'); } else d.push('고객 응답에 팀 데이터 없음');
  (pass ? ok : bad)(9, '팀 — 일정·연차 신청·승인 반영', d.join(' · '));
}

{
  /* ---------- 10. 보안 헤더·폴링·정적 화면 ---------- */
  let pass = true; const d = [];
  const page = await call('GET', '/');
  const csp = page.headers.get('content-security-policy') || '';
  const ro = page.headers.get('content-security-policy-report-only') || '';
  const html = page.buf.toString('utf8');
  if (!csp.includes("frame-ancestors 'none'") || /script-src[^;]*'unsafe-inline'/.test(csp)) { pass = false; d.push('CSP 미흡'); }
  else d.push('CSP: 인라인 스크립트 불허·frame-ancestors none');
  if (page.headers.get('x-frame-options') !== 'DENY') { pass = false; d.push('XFO 없음'); } else d.push('X-Frame-Options DENY');
  if (!page.headers.get('strict-transport-security')) { pass = false; d.push('HSTS 없음'); } else d.push('HSTS');
  if (!(ro && ro.includes("script-src 'self'"))) { pass = false; d.push('Report-Only 없음'); } else d.push('CSP-Report-Only');
  if (/<script(?![^>]*\bsrc=)[^>]*>/.test(html)) { pass = false; d.push('HTML 인라인 스크립트 남음'); } else d.push('HTML 인라인 스크립트 0');
  if (/\son[a-z]+\s*=/.test(html)) { pass = false; d.push('on*= 속성 남음'); } else d.push('on*= 속성 0');
  for (const f of ['/js/boot.js', '/js/img-fallback.js']) {
    const r = await call('GET', f);
    if (r.status !== 200) { pass = false; d.push(f + ' 없음'); }
  }
  if (!d.some((x) => x.includes('없음'))) d.push('boot.js·img-fallback.js 200');
  const full = await call('GET', '/api/schedule');
  const lite = await call('GET', '/api/schedule?since=' + full.body.rev);
  if (!(lite.body.unchanged === true && lite.body.rev === full.body.rev && !lite.body.sites)) { pass = false; d.push('since 폴링 미동작'); }
  else d.push('since 폴링 unchanged');
  (pass ? ok : bad)(10, '보안 헤더·인라인 제거·폴링·정적 자원', d.join(' · '));
}

/* 테스트 데이터 정리 — 가짜 저장소이므로 프로세스와 함께 사라진다. */
console.log('\n' + (failed ? '실패 ' + failed + '건' : '10개 항목 모두 통과') + ' / ' + results.length + '항목');
await app.close();
process.exit(failed ? 1 : 0);
