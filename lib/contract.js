// 오하우 현장공정표 — 계약서 읽기 도우미 (v37.8)
//
// v37.8 — 계약금과 착수금(선금)이 한 문서에 함께 나오면 계약금은 preDeposit, 착수금·선금은
//   deposit 으로 나눈다(예전에는 둘 다 deposit 으로 몰려 한 항목이 사라졌다). 계약금만 있으면
//   예전처럼 deposit. 앞쪽 계약 정보 표의 계약·착공·준공 일정으로 비어 있는 날짜를 채운다.
//
// 계약서 사진·PDF 에서 정산 항목(가계약금·착수금·중도금 1차~N차·잔금)의
//   금액 · 입금 예정일 · 총 계약금액 을 뽑아 화면 미리보기용 결과로 만든다.
//
// 저장은 절대 하지 않는다. 이 파일은 "읽어서 돌려주기"만 한다.
//   - Gemini(무료 키)가 있으면 표·손글씨까지 읽는 고정밀 경로
//   - 키가 없거나 실패하면 PDF 글자층/붙여넣은 글자를 한국어 계약서 정규식으로 읽는 폴백
//
// 반환 결과의 키는 기존 정산 스키마와 그대로 맞춘다.
//   payments.preDeposit(가계약금) · payments.deposit(착수금) · payments.interim(중도금 1차)
//   · payments.extraInterims[](중도금 2차~) · payments.balance(잔금) · finance.contractTotal(총 계약금액)
//   (계약서의 '계약금'은 착수금(deposit) 칸에 넣는다 — 저장 키를 바꾸지 않기 위한 약속.
//    단 계약금과 착수금·선금이 같이 적혀 있으면 계약금은 가계약금(preDeposit) 칸으로 간다 — v37.8)

import { inflateSync, inflateRawSync } from 'node:zlib';

export const PAY_FIELDS = ['preDeposit', 'deposit', 'interim', 'balance'];
export const FIELD_LABEL = {
  preDeposit: '가계약금',
  deposit: '착수금',
  interim: '중도금 1차',
  balance: '잔금'
};
export const CONFIDENCE_LABEL = { high: '높음', medium: '보통', low: '낮음' };
export const NO_TEXT_GUIDE = '계약서에서 글자를 찾지 못했어요. 사진이 흐리거나 스캔본이면 글자 인식이 어려워요.';
export const KEY_GUIDE = '더 정확한 표·손글씨 인식을 위해 설정 ⚙ → AI 연동에 무료 Gemini API 키를 넣을 수 있어요.';

const MAX_EXTRA_ROUNDS = 10;

/* ============================================================ 금액 */

const DIGIT_CHAR = {
  영: 0, 공: 0, 일: 1, 이: 2, 삼: 3, 사: 4, 오: 5, 육: 6, 칠: 7, 팔: 8, 구: 9,
  한: 1, 두: 2, 세: 3, 네: 4, 다섯: 5, 여섯: 6, 일곱: 7, 여덟: 8, 아홉: 9
};
const SMALL_UNIT = { 십: 10, 백: 100, 천: 1000 };
const KOREAN_NUM_CHARS = '영공일이삼사오육칠팔구한두세네다섯여섯일곱여덟아홉십백천만억';

/*
 * '일금 사천만 원정' / '삼억오천만' / '4천만' 처럼 한글·숫자가 섞인 금액을 숫자로.
 * 읽을 수 없으면 null.
 */
export function parseKoreanAmount(input) {
  let s = String(input == null ? '' : input);
  s = s.replace(/\s+/g, '').replace(/[일금정원￦₩,]/g, '').replace(/[()]/g, '');
  if (!s) return null;
  if (/^\d+$/.test(s)) {
    const n = Number(s);
    return Number.isFinite(n) ? n : null;
  }
  let total = 0, section = 0, num = 0, used = false;
  let digits = '';
  const flushNum = () => {
    if (digits) { num = num * 10 + Number(digits); digits = ''; }
  };
  for (const ch of s) {
    if (/[0-9]/.test(ch)) { digits += ch; used = true; continue; }
    flushNum();
    if (Object.prototype.hasOwnProperty.call(DIGIT_CHAR, ch)) {
      num = DIGIT_CHAR[ch];
      used = true;
    } else if (SMALL_UNIT[ch]) {
      section += (num || 1) * SMALL_UNIT[ch];
      num = 0;
      used = true;
    } else if (ch === '만') {
      section += num;
      total += (section || 1) * 10000;
      section = 0; num = 0;
      used = true;
    } else if (ch === '억') {
      section += num;
      total += (section || 1) * 100000000;
      section = 0; num = 0;
      used = true;
    } else {
      return null;   // 금액 문자가 아닌 글자가 섞이면 포기(잘못 읽는 것보다 낫다)
    }
  }
  flushNum();
  total += section + num;
  if (!used || !Number.isFinite(total) || total <= 0) return null;
  return total;
}

/* 한 조각(보통 한 줄)에서 금액 하나를 고른다. total 은 '%' 계산에만 쓴다. */
export function findAmount(fragment, total) {
  const text = String(fragment == null ? '' : fragment);
  /* ① ₩ 40,000,000 · 40,000,000원 — 숫자 금액을 먼저 믿는다 */
  let m = text.match(/(?:[￦₩]|금액\s*[:：]?)\s*([0-9][0-9,.\s]{2,})/);
  if (m) {
    const n = Number(m[1].replace(/[^0-9]/g, ''));
    if (n >= 1000) return { amount: n, kind: 'digits', raw: m[0].trim() };
  }
  m = text.match(/([0-9][0-9,\s]{2,}?)\s*원/);
  if (m) {
    const n = Number(m[1].replace(/[^0-9]/g, ''));
    if (n >= 1000) return { amount: n, kind: 'digits', raw: m[0].trim() };
  }
  /* ② 한글 금액 — '사천만 원정' (맨 숫자보다 먼저 본다: 연도 2026 을 금액으로 읽지 않게) */
  const kr = new RegExp('([' + KOREAN_NUM_CHARS + '\\s]{2,}?)\\s*원');
  m = text.match(kr);
  if (m) {
    const n = parseKoreanAmount(m[1]);
    if (n && n >= 1000) return { amount: n, kind: 'korean', raw: (m[1] + '원').trim() };
  }
  /* ③ 맨 숫자 — 5자리 이상이거나 콤마가 찍힌 금액만 (4자리 연도·차수 오인 방지) */
  m = text.match(/([0-9][0-9,]{4,})(?![0-9])/);
  if (m) {
    const n = Number(m[1].replace(/[^0-9]/g, ''));
    if (n >= 10000) return { amount: n, kind: 'digits', raw: m[0].trim() };
  }
  m = text.match(/([0-9]{1,3}(?:,[0-9]{3})+)(?![0-9])/);
  if (m) {
    const n = Number(m[1].replace(/[^0-9]/g, ''));
    if (n >= 1000) return { amount: n, kind: 'digits', raw: m[0].trim() };
  }
  /* ④ 총액의 20% 처럼 비율로 적힌 경우 */
  m = text.match(/([0-9]{1,2})\s*%\s*(?:에\s*해당|상당)?/);
  if (m && total > 0) {
    const pct = Number(m[1]);
    if (pct > 0 && pct <= 100) {
      return { amount: Math.round(total * pct / 100), kind: 'percent', pct, raw: m[0].trim() };
    }
  }
  return null;
}

/* ============================================================ 날짜 */

function pad2(n) { return String(n).padStart(2, '0'); }

function validYmd(y, m, d) {
  if (!(y >= 1990 && y <= 2100)) return '';
  if (!(m >= 1 && m <= 12)) return '';
  if (!(d >= 1 && d <= 31)) return '';
  return y + '-' + pad2(m) + '-' + pad2(d);
}

/*
 * 날짜 하나를 찾는다. 연도가 없는 표기는 fallbackYear 로 채우고 assumedYear=true 로 알린다.
 */
export function findDate(fragment, fallbackYear) {
  const text = String(fragment == null ? '' : fragment);
  let m = text.match(/(20\d{2})\s*[년.\-/]\s*(\d{1,2})\s*[월.\-/]\s*(\d{1,2})\s*일?/);
  if (m) {
    const s = validYmd(Number(m[1]), Number(m[2]), Number(m[3]));
    if (s) return { date: s, assumedYear: false, raw: m[0].trim() };
  }
  m = text.match(/(20\d{2})\s*년?\s*(\d{1,2})\s*월\s*(\d{1,2})\s*일/);
  if (m) {
    const s = validYmd(Number(m[1]), Number(m[2]), Number(m[3]));
    if (s) return { date: s, assumedYear: false, raw: m[0].trim() };
  }
  m = text.match(/(\d{1,2})\s*월\s*(\d{1,2})\s*일/);
  if (m) {
    const y = fallbackYear || new Date().getFullYear();
    const s = validYmd(y, Number(m[1]), Number(m[2]));
    if (s) return { date: s, assumedYear: true, raw: m[0].trim() };
  }
  m = text.match(/(?<![0-9])(\d{1,2})\s*[\/.]\s*(\d{1,2})(?![0-9])/);
  if (m) {
    const y = fallbackYear || new Date().getFullYear();
    const s = validYmd(y, Number(m[1]), Number(m[2]));
    if (s) return { date: s, assumedYear: true, raw: m[0].trim() };
  }
  return null;
}

function fullYearOf(text) {
  const m = String(text || '').match(/(20\d{2})\s*년/);
  return m ? Number(m[1]) : null;
}

/* ============================================================ 항목 분류 */

const TOTAL_RE = /총\s*(?:공사|계약|도급|공급)?\s*금액|총\s*액|공사\s*대금|도급\s*금액|계약\s*금액|공급\s*가액|총\s*공사비/;

function lineIsPreDeposit(line) {
  return /가\s*계약금|예약\s*금|계약\s*보증금|가계약/.test(line);
}
function lineIsDeposit(line) {
  const l = line.replace(/계약\s*금액/g, ' ').replace(/가\s*계약금/g, ' ').replace(/예약\s*금/g, ' ');
  return /착수\s*금|선\s*수금|선\s*금|계약\s*금|다운\s*페이/.test(l);
}
function lineIsInterim(line) { return /중도\s*금/.test(line); }
function lineIsBalance(line) { return /잔\s*금|잔\s*액|준공\s*금|완공\s*금|최종\s*금/.test(line); }
function lineIsLabel(line) {
  return lineIsPreDeposit(line) || lineIsDeposit(line) || lineIsInterim(line) || lineIsBalance(line) || TOTAL_RE.test(line);
}

function roundOf(line, fallback) {
  let m = line.match(/(\d{1,2})\s*차/);
  if (m) {
    const n = Number(m[1]);
    if (n >= 1 && n <= MAX_EXTRA_ROUNDS + 1) return n;
  }
  const kor = { 첫: 1, 두: 2, 세: 3, 네: 4, 다섯: 5, 여섯: 6 };
  m = line.match(/(첫|두|세|네|다섯|여섯)\s*번째/);
  if (m && kor[m[1]]) return kor[m[1]];
  return fallback;
}

function trimEvidence(s, max) {
  const t = String(s || '').replace(/\s+/g, ' ').trim();
  return t.length > (max || 80) ? t.slice(0, max || 80) + '…' : t;
}

/* 금액·날짜를 한 조각에서 뽑아 신뢰도를 매긴다. */
function readFragment(fragment, opts) {
  const o = opts || {};
  const amount = findAmount(fragment, o.total);
  const date = findDate(fragment, o.year);
  let confidence = 'medium';
  if (amount) {
    if (amount.kind === 'digits' && date && !date.assumedYear) confidence = 'high';
    else if (amount.kind === 'percent') confidence = 'low';
    else if (amount.kind === 'korean') confidence = date && !date.assumedYear ? 'medium' : 'medium';
  } else {
    confidence = 'low';
  }
  if (o.inferred) confidence = 'low';
  if (o.near && confidence === 'high') confidence = 'medium';
  return {
    amount: amount ? amount.amount : 0,
    amountKind: amount ? amount.kind : '',
    amountRaw: amount ? amount.raw : '',
    percent: amount && amount.kind === 'percent' ? amount.pct : 0,
    date: date ? date.date : '',
    dateRaw: date ? date.raw : '',
    assumedYear: !!(date && date.assumedYear),
    confidence
  };
}

/* ============================================================ 한국어 계약서 텍스트 파서 */

export function parseContractText(rawText, opts) {
  const o = opts || {};
  const text = String(rawText == null ? '' : rawText).replace(/\r\n?/g, '\n');
  const lines = text.split('\n').map((l) => l.replace(/\u00a0/g, ' ').replace(/[ \t]+/g, ' ').trim());
  const year = fullYearOf(text) || new Date().getFullYear();

  let total = null;
  const hits = [];
  let interimSeq = 1;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line) continue;

    /* 총 계약금액 — 같은 줄에 항목 이름이 또 있으면 그 항목은 따로 집는다 */
    if (!total && TOTAL_RE.test(line) && !lineIsPreDeposit(line) && !lineIsInterim(line) && !lineIsBalance(line)) {
      const stripped = line.replace(new RegExp(TOTAL_RE.source, 'g'), ' ');
      const got = findAmount(stripped, 0);
      if (got && got.amount >= 10000) {
        total = {
          amount: got.amount,
          confidence: got.kind === 'digits' ? 'high' : 'medium',
          evidence: trimEvidence(line)
        };
        continue;
      }
    }

    let key = '';
    if (lineIsPreDeposit(line)) key = 'preDeposit';
    else if (lineIsDeposit(line)) key = 'deposit';
    else if (lineIsInterim(line)) key = 'interim';
    else if (lineIsBalance(line)) key = 'balance';
    if (!key) continue;

    /* 라벨을 뺀 나머지에서 금액·날짜를 찾는다 — 같은 줄 우선 */
    const stripped = line
      .replace(/가\s*계약금|예약\s*금|계약\s*보증금/g, ' ')
      .replace(/착수\s*금|선\s*수금|선\s*금/g, ' ')
      .replace(/중도\s*금/g, ' ')
      .replace(/잔\s*금|잔\s*액|준공\s*금|완공\s*금|최종\s*금/g, ' ')
      .replace(/(\d{1,2})\s*차/g, ' ')
      .replace(/계약\s*금/g, ' ');

    let frag = stripped;
    let extraLine = '';
    let fromNear = false;
    if (!findAmount(frag, total ? total.amount : 0) || !findDate(frag, year)) {
      /* 표처럼 라벨과 금액·날짜가 줄이 나뉜 계약서 — 다음 2줄까지만 본다 */
      let near = '';
      for (let k = 1; k <= 2 && i + k < lines.length; k++) {
        const nxt = lines[i + k];
        if (!nxt || lineIsLabel(nxt)) continue;
        const hasAmt = !!findAmount(nxt, total ? total.amount : 0);
        const hasDate = !!findDate(nxt, year);
        if (!hasAmt && !hasDate) continue;
        near += ' ' + nxt;
        if (hasAmt && hasDate) break;
      }
      if (near) { frag = stripped + ' ' + near; extraLine = near.trim(); fromNear = true; }
    }

    const read = readFragment(frag, { total: total ? total.amount : 0, year, near: fromNear });
    if (!read.amount && !read.date) continue;

    const item = {
      key,
      round: key === 'interim' ? roundOf(line, interimSeq) : 0,
      value: read,
      evidence: trimEvidence(extraLine ? line + ' / ' + extraLine : line),
      raw: line,
      fromNear
    };
    if (key === 'interim' && !roundOf(line, 0)) interimSeq = item.round + 1;
    hits.push(item);
  }

  /* v37.8 — 계약금과 착수금(선금)이 한 표에 따로 적힌 경우, 둘 다 deposit 으로 묶여
     한 항목이 사라졌다. 가계약금이 없으면 계약금을 preDeposit(가계약금 칸)으로 옮기고
     착수금·선금을 deposit(착수금 칸)으로 둔다. 계약금만 있으면 예전처럼 deposit. */
  const preHit = hits.filter((h) => h.key === 'preDeposit')[0];
  if (!preHit) {
    const contractHit = hits.filter((h) => h.key === 'deposit'
      && /계약\s*금/.test(h.raw) && !/계약\s*금액/.test(h.raw) && !/가\s*계약금|예약\s*금/.test(h.raw))[0];
    const startHit = hits.filter((h) => h.key === 'deposit'
      && /착수\s*금|선\s*수금|선\s*금/.test(h.raw) && h !== contractHit)[0];
    if (contractHit && startHit) contractHit.key = 'preDeposit';
  }

  /* 중도금 차수 정리 — 차수 표기가 없으면 등장 순서대로 1, 2, 3… */
  const interims = hits.filter((h) => h.key === 'interim').sort((a, b) => a.round - b.round);
  const seen = new Set();
  let seq = 0;
  for (const h of interims) {
    seq += 1;
    let r = h.round || seq;
    while (seen.has(r)) r += 1;
    seen.add(r);
    h.round = r;
  }

  const items = [];
  const push = (key, round, read, evidence, note) => {
    const it = {
      key,
      round: round || 0,
      label: key === 'interim'
        ? (round > 1 ? '중도금 ' + round + '차' : '중도금 1차')
        : (key === 'balance' ? FIELD_LABEL.balance : FIELD_LABEL[key]),
      amount: read ? read.amount : 0,
      date: read ? read.date : '',
      paid: false,
      confidence: read ? read.confidence : 'low',
      note: note || '',
      evidence: evidence || '',
      found: !!(read && (read.amount || read.date))
    };
    if (read && read.percent) {
      it.note = (it.note ? it.note + ' · ' : '') + '총액의 ' + read.percent + '%로 계산';
    }
    if (read && read.assumedYear) {
      it.note = (it.note ? it.note + ' · ' : '') + '연도가 없어 ' + year + '년으로 채움';
    }
    if (read && read.amountKind === 'korean') {
      it.note = (it.note ? it.note + ' · ' : '') + '한글 금액(' + read.amountRaw + ')을 숫자로 바꿈';
    }
    items.push(it);
  };

  const byKey = (k) => hits.filter((h) => h.key === k)[0];
  const pre = byKey('preDeposit');
  const dep = byKey('deposit');
  const bal = byKey('balance');

  push('preDeposit', 0, pre && pre.value, pre && pre.evidence);
  push('deposit', 0, dep && dep.value, dep && dep.evidence);
  if (!interims.length) push('interim', 1, null, '');
  for (const h of interims) push('interim', h.round, h.value, h.evidence);
  push('balance', 0, bal && bal.value, bal && bal.evidence);

  /* 잔금 금액이 비었는데 총액과 나머지가 있으면 계산해서 제안한다(낮은 신뢰도). */
  const balItem = items.filter((it) => it.key === 'balance')[0];
  if (total && balItem && !balItem.amount) {
    const others = items.filter((it) => it.key !== 'balance').reduce((a, b) => a + (b.amount || 0), 0);
    if (others > 0 && total.amount > others) {
      balItem.amount = total.amount - others;
      balItem.confidence = 'low';
      balItem.found = true;
      balItem.note = (balItem.note ? balItem.note + ' · ' : '') + '총액에서 남은 금액으로 계산';
    }
  }

  return assemble({
    engine: 'local',
    total,
    items,
    year,
    textChars: text.replace(/\s/g, '').length,
    extra: o.extra || {}
  });
}

/* ============================================================ Gemini 응답 정리 */

const ROLE_MAP = {
  predeposit: 'preDeposit', 'pre-deposit': 'preDeposit', '가계약금': 'preDeposit', '예약금': 'preDeposit',
  deposit: 'deposit', '착수금': 'deposit', '선금': 'deposit', '계약금': 'deposit', 'down': 'deposit',
  interim: 'interim', '중도금': 'interim', 'middle': 'interim',
  balance: 'balance', '잔금': 'balance', '잔액': 'balance'
};

function cleanConfidence(v) {
  const s = String(v || '').toLowerCase();
  if (s === 'high' || s === '높음') return 'high';
  if (s === 'low' || s === '낮음') return 'low';
  return 'medium';
}

function asAmount(v) {
  if (typeof v === 'number' && Number.isFinite(v)) return Math.round(v);
  const s = String(v == null ? '' : v).trim();
  if (!s) return 0;
  const digits = s.replace(/[^0-9]/g, '');
  if (digits) return Number(digits);
  const kr = parseKoreanAmount(s);
  return kr || 0;
}

function asDate(v, year) {
  const s = String(v == null ? '' : v).trim();
  if (!s) return { date: '', assumedYear: false };
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) {
    const ok = validYmd(Number(m[1]), Number(m[2]), Number(m[3]));
    if (ok) return { date: ok, assumedYear: false };
  }
  const got = findDate(s, year);
  return got ? { date: got.date, assumedYear: got.assumedYear } : { date: '', assumedYear: false };
}

/*
 * Gemini 가 돌려준 JSON(문자열 또는 객체)을 화면이 쓰는 결과 모양으로 바꾼다.
 * 모델이 조금 다르게 답해도(불필요한 키·다른 이름) 최대한 살려서 읽는다.
 */
export function normalizeGeminiResult(raw, opts) {
  const o = opts || {};
  const parsed = typeof raw === 'string' ? extractJson(raw) : raw;
  if (!parsed || typeof parsed !== 'object') {
    return assemble({
      engine: 'gemini', total: null, items: [], year: o.year || new Date().getFullYear(),
      textChars: o.textChars || 0, extra: { parseError: true, geminiRaw: String(raw || '').slice(0, 400) }
    });
  }
  const year = Number(String(parsed.contract_date || '').slice(0, 4)) || o.year || new Date().getFullYear();

  const totalRaw = parsed.contract_total != null ? parsed.contract_total
    : (parsed.total != null ? parsed.total : parsed.totalContract);
  let total = null;
  if (totalRaw != null) {
    const amt = asAmount(typeof totalRaw === 'object' ? (totalRaw.amount != null ? totalRaw.amount : totalRaw.value) : totalRaw);
    if (amt > 0) {
      total = {
        amount: amt,
        confidence: cleanConfidence(totalRaw && typeof totalRaw === 'object' ? totalRaw.confidence : 'high'),
        evidence: trimEvidence(totalRaw && typeof totalRaw === 'object' ? (totalRaw.evidence || totalRaw.source || '') : '')
      };
    }
  }

  const list = Array.isArray(parsed.items) ? parsed.items
    : (Array.isArray(parsed.payments) ? parsed.payments : []);

  /* ---- v37.8 1단계: 모델이 준 행을 그대로 모아 두고 라벨로 성격을 가른다 ---- */
  const rows = [];
  let seq = 0;
  for (const it of list) {
    if (!it || typeof it !== 'object') continue;
    const roleRaw = String(it.role || it.key || it.type || '').trim().toLowerCase();
    const labelRaw = String(it.label || it.name || '').replace(/\s/g, '');
    const role = ROLE_MAP[roleRaw] || ROLE_MAP[labelRaw] || '';
    if (!role) continue;
    const amount = asAmount(it.amount != null ? it.amount : it.value);
    const date = asDate(it.date || it.due_date || it.dueDate, year);
    if (!amount && !date.date) continue;
    seq += 1;
    rows.push({
      src: it,
      role,
      labelRaw,
      label: trimEvidence(it.label || '', 40),
      amount,
      date: date.date,
      seq,
      dropped: false
    });
  }

  /* 계약금과 착수금(선금)이 한 표에 같이 있으면 둘 다 deposit 으로 묶여 하나가 사라진다.
     v37.8 — 계약금은 preDeposit(가계약금 칸), 착수금·선금은 deposit(착수금 칸)으로 나눈다.
     계약금만 있고 착수금·선금이 없으면 예전처럼 deposit. */
  const isPreLabel = (r) => /가계약금|예약금|계약보증금/.test(r.labelRaw) || r.role === 'preDeposit';
  const isStartLabel = (r) => /착수금|선금|선수금|다운페이/.test(r.labelRaw);
  const isContractLabel = (r) => /계약금/.test(r.labelRaw) && !/계약금액/.test(r.labelRaw)
    && !isPreLabel(r) && !isStartLabel(r);
  const preRow = rows.filter(isPreLabel)[0] || null;
  const startRow = rows.filter((r) => isStartLabel(r) && r !== preRow)[0] || null;
  const contractRow = rows.filter((r) => isContractLabel(r) && r !== preRow && r !== startRow)[0] || null;
  if (preRow) {
    preRow.role = 'preDeposit';
    if (startRow) startRow.role = 'deposit';
    if (contractRow) {
      if (!startRow) contractRow.role = 'deposit';
      else contractRow.dropped = true;   /* 가계약금·계약금·착수금 세 개 — 칸이 모자라 계약금은 못 담는다 */
    }
  } else if (contractRow && startRow) {
    contractRow.role = 'preDeposit';     /* 계약금 = 가계약금 칸 */
    startRow.role = 'deposit';           /* 착수금·선금 = 착수금 칸 */
  } else if (contractRow) {
    contractRow.role = 'deposit';        /* 계약금 단독 — 예전과 같이 착수금 칸 */
  }

  /* 앞쪽 계약 정보 표의 일정(계약일·착공일·준공일)으로 비어 있는 날짜를 채운다.
     "-"/공란이면 모델이 "" 로 주므로 여기서도 지어내지 않는다. */
  const msRaw = (parsed.milestones && typeof parsed.milestones === 'object') ? parsed.milestones
    : ((parsed.schedule && typeof parsed.schedule === 'object') ? parsed.schedule : {});
  const msDate = (v) => asDate(v, year).date;
  const ms = {
    contract: msDate(msRaw.contract || msRaw.contract_date || msRaw.contractDate),
    start: msDate(msRaw.start || msRaw.start_date || msRaw.startDate || msRaw.commencement),
    completion: msDate(msRaw.completion || msRaw.completion_date || msRaw.completionDate
      || msRaw.finish || msRaw.balance)
  };
  const scheduleDateFor = (role, labelRaw) => {
    if (role === 'preDeposit') return ms.contract;
    if (role === 'deposit') {
      const isContract = /계약금/.test(labelRaw) && !/계약금액/.test(labelRaw)
        && !/착수금|선금|선수금/.test(labelRaw);
      return isContract ? ms.contract : ms.start;
    }
    if (role === 'balance') return ms.completion;
    return '';
  };

  /* ---- v37.8 2단계: 화면이 쓰는 항목으로 ---- */
  const items = [];
  let interimSeq = 0;
  for (const r of rows) {
    if (r.dropped) continue;
    const role = r.role;
    if (role === 'interim') interimSeq += 1;
    const round = role === 'interim'
      ? Math.min(MAX_EXTRA_ROUNDS + 1, Math.max(1, Number(r.src.round) || (Number(String(r.src.label || '').match(/(\d{1,2})\s*차/)?.[1]) || interimSeq)))
      : 0;
    let note = trimEvidence(r.src.note || '', 120);
    let date = r.date;
    if (!date) {
      const want = scheduleDateFor(role, r.labelRaw);
      if (want) {
        date = want;
        note = (note ? note + ' · ' : '') + '문서 일정에서 날짜 연결';
      }
    }
    items.push({
      key: role,
      round,
      label: role === 'interim'
        ? (round > 1 ? '중도금 ' + round + '차' : '중도금 1차')
        : FIELD_LABEL[role],
      amount: r.amount,
      date,
      paid: false,
      confidence: cleanConfidence(r.src.confidence),
      note,
      evidence: trimEvidence(r.src.evidence || r.src.source || ''),
      found: true
    });
  }

  /* 기본 4칸은 항상 만들어 둔다(없는 칸은 화면에서 직접 채울 수 있게) */
  const final = [];
  const pick = (k, r) => items.filter((x) => x.key === k && (k !== 'interim' || x.round === r))[0];
  const pre = pick('preDeposit', 0), dep = pick('deposit', 0), bal = pick('balance', 0);
  const interims = items.filter((x) => x.key === 'interim').sort((a, b) => a.round - b.round);
  final.push(pre || emptyItem('preDeposit', 0));
  final.push(dep || emptyItem('deposit', 0));
  if (!interims.length) final.push(emptyItem('interim', 1));
  for (const it of interims) final.push(it);
  final.push(bal || emptyItem('balance', 0));

  const year2 = year;
  const res = assemble({
    engine: o.engine || 'gemini',
    total,
    items: final,
    year: year2,
    textChars: o.textChars || 0,
    extra: Object.assign({
      title: trimEvidence(parsed.contract_title || parsed.title || ''),
      contractDate: asDate(parsed.contract_date, year).date,
      notes: Array.isArray(parsed.notes) ? parsed.notes.slice(0, 5).map((n) => trimEvidence(n, 160)) : [],
      model: o.model || ''
    }, o.extra || {})
  });
  for (const r of rows) {
    if (!r.dropped) continue;
    res.warnings.push('가계약금 칸이 이미 차 있어 표의 \'' + (r.label || '계약금') + '\' '
      + money(r.amount) + '원을 담지 못했어요. 미리보기에서 확인해 주세요.');
  }
  return res;
}

function emptyItem(key, round) {
  return {
    key,
    round: round || 0,
    label: key === 'interim' ? (round > 1 ? '중도금 ' + round + '차' : '중도금 1차') : FIELD_LABEL[key],
    amount: 0,
    date: '',
    paid: false,
    confidence: 'low',
    note: '',
    evidence: '',
    found: false
  };
}

/* 모델 응답에서 JSON 본문만 꺼낸다(```json 울타리·앞뒤 설명 제거). */
export function extractJson(raw) {
  let s = String(raw == null ? '' : raw).trim();
  s = s.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
  const start = s.indexOf('{');
  if (start < 0) return null;
  let depth = 0, inStr = false, esc = false;
  for (let i = start; i < s.length; i++) {
    const c = s[i];
    if (inStr) {
      if (esc) esc = false;
      else if (c === '\\') esc = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') { inStr = true; continue; }
    if (c === '{') depth++;
    else if (c === '}') {
      depth--;
      if (depth === 0) {
        const body = s.slice(start, i + 1);
        try { return JSON.parse(body); } catch (e) { return null; }
      }
    }
  }
  return null;
}

/* ============================================================ 결과 조립(합계·불일치·안내) */

export function assemble(input) {
  const o = input || {};
  const items = Array.isArray(o.items) ? o.items : [];
  const total = o.total || null;
  const sum = items.reduce((a, b) => a + (Number(b.amount) || 0), 0);
  const totalAmount = total ? total.amount : 0;
  const warnings = [];
  let mismatch = 0;
  if (totalAmount > 0 && sum > 0) {
    mismatch = sum - totalAmount;
    if (Math.abs(mismatch) >= 1000) {
      warnings.push('항목 합계 ' + money(sum) + '원과 총 계약금액 ' + money(totalAmount) + '원이 '
        + money(Math.abs(mismatch)) + '원 ' + (mismatch > 0 ? '많아요' : '적어요') + '. 계약서를 확인해 주세요.');
    }
  }
  const noAmount = items.filter((it) => !it.amount && it.found === false).length;
  if (noAmount > 0) warnings.push('금액을 찾지 못한 칸은 비워 두었어요. 미리보기에서 직접 넣을 수 있습니다.');
  const low = items.filter((it) => it.found && it.confidence === 'low').length;
  if (low > 0) warnings.push('신뢰도 낮음 ' + low + '건은 금액·날짜를 꼭 확인해 주세요.');

  let needsKey = false;
  let guide = '';
  if (o.engine === 'local' && (o.textChars || 0) < 10) {
    needsKey = true;
    guide = NO_TEXT_GUIDE + ' ' + KEY_GUIDE;
  } else if (o.engine === 'local' && (o.textChars || 0) >= 10) {
    guide = KEY_GUIDE;
  }

  return {
    ok: true,
    engine: o.engine,
    needsKey,
    guide,
    title: (o.extra && o.extra.title) || '',
    contractDate: (o.extra && o.extra.contractDate) || '',
    model: (o.extra && o.extra.model) || '',
    notes: (o.extra && o.extra.notes) || [],
    textChars: o.textChars || 0,
    total: totalAmount,
    totalConfidence: total ? total.confidence : '',
    totalEvidence: total ? total.evidence : '',
    items,
    sum,
    mismatch,
    warnings,
    summary: buildSummary(items, totalAmount, o.engine)
  };
}

export function money(n) {
  const v = Math.round(Number(n) || 0);
  return String(v).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

function buildSummary(items, total, engine) {
  const parts = [];
  for (const it of items) {
    if (!it.found) continue;
    parts.push(it.label + ' ' + (it.amount ? money(it.amount) + '원' : '금액 미확인') + (it.date ? ' · ' + it.date : ''));
  }
  if (!parts.length) return '';
  return (total ? '총 ' + money(total) + '원 · ' : '') + parts.join(' / ');
}

/* ============================================================ PDF 글자층 */

const KEEP_TEXT_OPS = new Set(['Tj', 'TJ', "'", '"']);

function decodePdfStringLiteral(src) {
  const out = [];
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (c !== '\\') { out.push(src.charCodeAt(i)); continue; }
    i++;
    const n = src[i];
    if (n === undefined) break;
    if (n === 'n') out.push(10);
    else if (n === 'r') out.push(13);
    else if (n === 't') out.push(9);
    else if (n === 'b') out.push(8);
    else if (n === 'f') out.push(12);
    else if (n === '(' || n === ')' || n === '\\') out.push(n.charCodeAt(0));
    else if (/[0-7]/.test(n)) {
      let oct = n;
      for (let k = 0; k < 2 && /[0-7]/.test(src[i + 1] || ''); k++) { i++; oct += src[i]; }
      out.push(parseInt(oct, 8) & 0xff);
    } else out.push(n.charCodeAt(0));
  }
  return Buffer.from(out);
}

function hexToBytes(hex) {
  const clean = String(hex).replace(/[^0-9A-Fa-f]/g, '');
  if (!clean) return Buffer.alloc(0);
  const even = clean.length % 2 ? clean + '0' : clean;
  return Buffer.from(even, 'hex');
}

/* ToUnicode CMap — bfchar/bfrange 만 읽는다(계약서에 필요한 전부). */
function parseCMap(text) {
  const map = new Map();
  const decodeHex = (h) => {
    const b = hexToBytes(h);
    if (b.length === 2) return String.fromCharCode((b[0] << 8) | b[1]);
    if (b.length === 4) {
      return String.fromCharCode((b[0] << 8) | b[1]) + String.fromCharCode((b[2] << 8) | b[3]);
    }
    return '';
  };
  let m;
  const charRe = /beginbfchar([\s\S]*?)endbfchar/g;
  while ((m = charRe.exec(text))) {
    const body = m[1];
    const pairRe = /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g;
    let p;
    while ((p = pairRe.exec(body))) {
      const code = parseInt(p[1], 16);
      const ch = decodeHex(p[2]);
      if (ch) map.set(code, ch);
    }
  }
  const rangeRe = /beginbfrange([\s\S]*?)endbfrange/g;
  while ((m = rangeRe.exec(text))) {
    const body = m[1];
    const simple = /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g;
    let p;
    while ((p = simple.exec(body))) {
      const from = parseInt(p[1], 16), to = parseInt(p[2], 16);
      const base = hexToBytes(p[3]);
      if (to - from > 65535) continue;
      for (let code = from; code <= to; code++) {
        const ch = base.length === 2
          ? String.fromCharCode(((base[0] << 8) | base[1]) + (code - from))
          : '';
        if (ch) map.set(code, ch);
      }
    }
    const arrRe = /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*\[([\s\S]*?)\]/g;
    while ((p = arrRe.exec(body))) {
      const from = parseInt(p[1], 16);
      const list = p[3].match(/<([0-9A-Fa-f]+)>/g) || [];
      list.forEach((h, i) => {
        const ch = decodeHex(h.replace(/[<>]/g, ''));
        if (ch) map.set(from + i, ch);
      });
    }
  }
  return map;
}

function tryInflate(buf) {
  try { return inflateSync(buf); } catch (e) {
    try { return inflateRawSync(buf); } catch (e2) { return null; }
  }
}

/* PDF 안의 압축 풀린 스트림 목록 */
function pdfStreams(buf) {
  const out = [];
  let i = 0;
  while (i < buf.length) {
    const idx = buf.indexOf('stream', i, 'latin1');
    if (idx < 0) break;
    let start = idx + 6;
    if (buf[start] === 0x0d) start++;
    if (buf[start] === 0x0a) start++;
    const end = buf.indexOf('endstream', start, 'latin1');
    if (end < 0) break;
    const dict = buf.slice(Math.max(0, idx - 2000), idx).toString('latin1');
    const raw = buf.slice(start, end);
    let data = null;
    if (/FlateDecode/.test(dict)) data = tryInflate(raw);
    else if (/ASCIIHexDecode/.test(dict)) {
      const hex = raw.toString('latin1').replace(/>[\s\S]*$/, '');
      data = hexToBytes(hex);
    } else if (!/\/Filter/.test(dict)) data = raw;
    if (data) out.push({ data, dict });
    i = end + 9;
  }
  return out;
}

/* 폰트 이름(/F1) → ToUnicode 표 */
function pdfFontMaps(buf, streams) {
  const cmapByObj = new Map();
  for (const s of streams) {
    const t = s.data.toString('latin1');
    if (t.indexOf('beginbfchar') >= 0 || t.indexOf('beginbfrange') >= 0) {
      cmapByObj.set(-1, cmapByObj.get(-1) || []);
      cmapByObj.get(-1).push(parseCMap(t));
    }
  }
  const text = buf.toString('latin1');
  const objRe = /(\d+)\s+0\s+obj([\s\S]*?)endobj/g;
  const fontToUnicode = new Map();   // 폰트 오브젝트 번호 → ToUnicode 오브젝트 번호
  let m;
  while ((m = objRe.exec(text))) {
    const no = Number(m[1]);
    const body = m[2];
    if (!/\/Type\s*\/Font/.test(body)) continue;
    const tu = body.match(/\/ToUnicode\s+(\d+)\s+0\s+R/);
    if (tu) fontToUnicode.set(no, Number(tu[1]));
  }
  /* ToUnicode 오브젝트 번호 → 그 스트림의 CMap (스트림 순서와 오브젝트 순서를 맞춘다) */
  const cmapByObjNo = new Map();
  objRe.lastIndex = 0;
  const objWithStream = [];
  while ((m = objRe.exec(text))) {
    if (/\/Length/.test(m[2])) objWithStream.push(Number(m[1]));
  }
  for (let k = 0; k < objWithStream.length && k < streams.length; k++) {
    const t = streams[k].data.toString('latin1');
    if (t.indexOf('beginbfchar') >= 0 || t.indexOf('beginbfrange') >= 0) {
      cmapByObjNo.set(objWithStream[k], parseCMap(t));
    }
  }

  /* Resources 의 /Font << /F1 5 0 R >> */
  const nameMap = new Map();
  const resRe = /\/Font\s*<<([\s\S]*?)>>/g;
  while ((m = resRe.exec(text))) {
    const pairRe = /\/([A-Za-z0-9#+.\-]+)\s+(\d+)\s+0\s+R/g;
    let p;
    while ((p = pairRe.exec(m[1]))) {
      const tu = fontToUnicode.get(Number(p[2]));
      if (tu && cmapByObjNo.has(tu)) nameMap.set(p[1], cmapByObjNo.get(tu));
    }
  }
  const merged = new Map();
  for (const [, cm] of cmapByObjNo) for (const [k, v] of cm) if (!merged.has(k)) merged.set(k, v);
  return { nameMap, merged };
}

function seemsUtf16(bytes) {
  if (bytes.length < 4 || bytes.length % 2 !== 0) return false;
  let hangul = 0, other = 0, bad = 0;
  for (let i = 0; i + 1 < bytes.length; i += 2) {
    const c = (bytes[i] << 8) | bytes[i + 1];
    if (c === 0) continue;
    if (c >= 0xac00 && c <= 0xd7a3) hangul++;
    else if (c === 0x20 || (c >= 0x21 && c <= 0x7e)) other++;
    else if (c >= 0x3131 && c <= 0x318e) hangul++;
    else if (c >= 0x4e00 && c <= 0x9fff) other++;
    else bad++;
  }
  const total = hangul + other + bad;
  return total > 0 && hangul > 0 && bad / total <= 0.1;
}

function decodeTextBytes(bytesArr, cmap) {
  const buf = Buffer.isBuffer(bytesArr) ? bytesArr : Buffer.from(bytesArr);
  if (cmap && cmap.size) {
    const twoByte = Array.from(cmap.keys()).some((k) => k > 0xff);
    let out = '';
    if (twoByte) {
      for (let i = 0; i + 1 < buf.length; i += 2) {
        const code = (buf[i] << 8) | buf[i + 1];
        out += cmap.get(code) != null ? cmap.get(code) : '';
      }
      return out;
    }
    for (let i = 0; i < buf.length; i++) out += cmap.get(buf[i]) != null ? cmap.get(buf[i]) : '';
    return out;
  }
  if (seemsUtf16(buf)) {
    let out = '';
    for (let i = 0; i + 1 < buf.length; i += 2) out += String.fromCharCode((buf[i] << 8) | buf[i + 1]);
    return out;
  }
  return buf.toString('latin1');
}

function looksLikeContent(text) {
  return /BT[\s\S]*ET/.test(text) && /\bT[jJf]\b/.test(text);
}

/*
 * PDF 글자층만 뽑는다. 스캔 이미지 PDF 는 글자가 없어 빈 문자열이 된다.
 * 실패해도 예외를 던지지 않는다 — 부른 쪽이 '글자 없음'으로 처리한다.
 */
export function extractPdfText(buffer) {
  try {
    const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
    if (buf.slice(0, 5).toString('latin1') !== '%PDF-') return { text: '', pages: 0 };
    const streams = pdfStreams(buf);
    const { nameMap, merged } = pdfFontMaps(buf, streams);
    const chunks = [];
    let pages = 0;
    for (const s of streams) {
      const content = s.data.toString('latin1');
      if (!looksLikeContent(content)) continue;
      pages++;
      let cur = merged;
      let out = '';
      const tok = /\/([A-Za-z0-9#+.\-]+)\s+[0-9.]+\s+Tf|\((?:\\[\s\S]|[^()\\])*\)|<([0-9A-Fa-f\s]+)>|(?<![A-Za-z])(T\*|Td|TD|Tm|ET)(?![A-Za-z])/g;
      let m;
      let lastWasText = false;
      while ((m = tok.exec(content))) {
        if (m[1]) {
          cur = nameMap.get(m[1]) || merged;
          continue;
        }
        if (m[3]) {
          if (m[3] !== 'Tm' || out.trim()) out += '\n';
          lastWasText = false;
          continue;
        }
        let bytes = null;
        if (m[2] != null) bytes = hexToBytes(m[2]);
        else bytes = decodePdfStringLiteral(m[0].slice(1, -1));
        const piece = decodeTextBytes(bytes, cur);
        if (piece) out += (lastWasText ? '' : '') + piece;
        lastWasText = true;
      }
      const cleaned = out
        .replace(/\u0000/g, '')
        .replace(/[ \t]+\n/g, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
      if (cleaned) chunks.push(cleaned);
    }
    const text = chunks.join('\n\n');
    return { text, pages: Math.max(pages, chunks.length) };
  } catch (e) {
    return { text: '', pages: 0, error: String((e && e.message) || e) };
  }
}
