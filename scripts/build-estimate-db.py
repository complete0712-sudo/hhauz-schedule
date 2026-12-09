#!/usr/bin/env python3
"""견적서 양식.xlsm → public/data/estimate-db.json (v40.46)

대표님이 주신 `견적서 양식.xlsm`(14시트)의 실제 값을 앱이 바로 쓸 수 있는 JSON 으로 뽑는다.

뽑는 것
  · 상세견적  : 공종 대분류 · 중분류 · 품목 · 단위 · 판매단가 · 원가(재료/노무/외주/운반/경비)
  · 단가DB    : 참고 단가표(품목 검색에서 함께 보여 준다)
  · 물량기준DB: 공종별 할증·소요계수 (품목 줄의 참고 문구)
  · 견적조건_산출근거 : 고객용 견적서의 조건·제외 범위

규칙 (대표님 지시 #38906)
  1) 각 공종 대분류의 품목을 실제 공사 순서대로 재배열한다 (선행 → 후행).
  2) 인건비 품목(기술자·품 단위 인력)은 항상 그 공종의 맨 아래로 내린다.
  3) `마루` → `마루/장판` 으로 바꾸고 장판(1.8T·2.2T·3.2T·4.5T·5.0T)과 헤링본을 더한다.

사용:  python3 scripts/build-estimate-db.py "/path/견적서 양식.xlsm"
"""
import json
import re
import sys
from collections import OrderedDict
from datetime import datetime, timezone, timedelta

import openpyxl

SRC = sys.argv[1] if len(sys.argv) > 1 else '견적서 양식.xlsm'
OUT = sys.argv[2] if len(sys.argv) > 2 else 'public/data/estimate-db.json'

# ---------------------------------------------------------------- 공종 순서
# 실제 공정 흐름: 설계 → 실측 → 보양 → 철거 → 설비 → 방수 → 에어컨 → 전기/통신 →
#                창호 → 금속 → 목공/도어 → 유리 → 타일 → 욕실 → 중문 →
#                필름 → 도장 → 도배 → 마루/장판 → 가구/싱크 → 실리콘 → 청소 →
#                준공 → 운반 → 감리 → A/S → 기타
TRADES = [
    ('설계', '설계', '도면·상세설계'),
    ('실측', '실측', '현장 실측·먹매김'),
    ('가설', '가설·보양', '보양·폐기물 동선 준비'),
    ('철거', '철거', '기존 마감·가구 철거'),
    ('설비', '설비', '급배수·난방·확장'),
    ('방수', '방수', '욕실·발코니 방수'),
    ('에어컨', '에어컨', '시스템에어컨·배관'),
    ('전기', '전기·통신', '배선·콘센트·조명'),
    ('창호', '창호', '샷시·창호 교체'),
    ('금속', '금속', '금속 프레임·보강'),
    ('목공', '목공·도어', '천장·가벽·문·몰딩'),
    ('유리', '유리', '강화유리·거울'),
    ('타일', '타일', '벽·바닥 타일'),
    ('욕실', '욕실', '도기·수전·파티션'),
    ('중문', '중문', '현관·3연동 중문'),
    ('필름', '필름', '문·가구·창호 필름'),
    ('도장', '도장', '퍼티·수성페인트'),
    ('도배', '도배', '실크·합지 도배'),
    ('마루', '마루/장판', '강마루·원목마루·장판'),
    ('가구', '가구/싱크', '주방·붙박이·상판'),
    ('실리콘', '실리콘', '코킹 마감'),
    ('청소', '청소', '공정·입주 청소'),
    ('준공', '준공', '준공 검수'),
    ('운반', '운반', '자재 양중·폐기물'),
    ('감리', '감리', '현장 감리·품질'),
    ('A/S', 'A/S', '하자 보수'),
    ('기타', '기타', '경비·단품공사'),
]
TRADE_ORDER = {k: i for i, (k, _, _) in enumerate(TRADES)}
TRADE_NAME = {k: n for k, n, _ in TRADES}
TRADE_NOTE = {k: note for k, _, note in TRADES}

# ---------------------------------------------------------------- 품목 순서
# (정규식, 순번) — 위에 있는 규칙이 먼저 온다. 규칙에 안 걸리면 500(원본 순서 유지).
ORDER = {
    '설계': [
        (r'레이아웃', 10), (r'평면|입면|상세 도면', 20), (r'가구.*상세|상세도', 30),
    ],
    '실측': [(r'실측', 10)],
    '가설': [
        (r'입주민|동의서', 10), (r'확장신고|신고 대행', 15),
        (r'엘리베이터', 20), (r'공용부|로비', 30), (r'복도|동선', 35),
        (r'바닥 보양', 40), (r'창호|가구 보양', 45), (r'내부 보양', 50),
        (r'철거|정리', 60),
    ],
    '철거': [
        (r'싱크대|주방가구|상판', 10), (r'가구|붙박이|신발장|발코니장|벽박이', 15),
        (r'방문|문틀|문짝', 20), (r'몰딩|걸레받이', 25), (r'가벽', 30),
        (r'마루|장판|바닥재', 35), (r'벽지', 40), (r'천장', 45),
        (r'타일', 50), (r'가스관', 55), (r'전등|콘센트|스위치', 60),
        (r'인터폰|도어락|ACC', 65), (r'곰팡이', 70),
        (r'잔재|폐기물|반출|상하차|정리', 80),
    ],
    '설비': [
        (r'확장', 10), (r'파쇄', 15),
        (r'급수|냉수|온수', 20), (r'배수|우수관|트랩|육가', 25),
        (r'난방|보일러|온수분배기|윈도우시트', 30),
        (r'수도', 35), (r'미장', 40),
        (r'방수', 45), (r'환기|환풍기|덕트', 50),
        (r'수전|샤워기', 55), (r'조적|벽돌|젠다이|파티션|욕조', 60),
    ],
    '전기': [
        (r'입배선|전선관|배선', 10), (r'분전반|차단기', 15),
        (r'콘센트', 20), (r'스위치', 25), (r'전용 배선|단독배선', 28),
        (r'통신|인터폰', 30), (r'조명 회로', 32), (r'타공', 35),
        (r'라인조명|마그네틱', 38), (r'간접조명|LED|전원장치', 40),
        (r'방등|직부등|다운라이트|도트|조명', 45),
    ],
    '에어컨': [(r'배관|전기|단독배선', 10), (r'설치', 20)],
    '창호': [
        (r'철거', 10), (r'사춤|미장', 20), (r'단창|이중창|통바|샷시|창호', 30),
        (r'방충망', 40), (r'양중', 50),
    ],
    '금속': [(r'프레임', 10), (r'보강', 20), (r'제작|도장', 30)],
    '목공': [
        (r'천장틀|천장 목공|경량틀|평탄', 10), (r'단내림|간접등|우물천장|점검구', 15),
        (r'석고보드', 20), (r'가벽|가벽체', 25), (r'벽체 보강|보강', 28),
        (r'벽체마감|벽체 알판|단열|창호마감', 30),
        (r'문선|몰딩|걸레받이', 35), (r'문틀|문짝|방문|도어', 40),
        (r'하드웨어|히든푸쉬', 45), (r'커튼박스', 50), (r'합판|MDF', 55),
    ],
    '방수': [(r'발코니', 10), (r'욕실', 20)],
    '타일': [
        (r'바탕면|미장|레벨링', 10), (r'철거', 15),
        (r'타일 \(', 20), (r'BOX|자재', 22),
        (r'주방', 30), (r'욕실 벽', 32), (r'욕실 바닥', 34), (r'현관|발코니', 36),
        (r'줄눈|메지', 40), (r'졸리컷|코너', 42), (r'걸레받이', 44),
        (r'선반|욕조|세면대|조적', 46), (r'부자재', 48), (r'시공', 50),
    ],
    '욕실': [
        (r'철거', 10), (r'도기|양변기|세면대|수전|샤워기', 20),
        (r'상부장|거울|장', 30), (r'파티션|샤워부스|강화유리', 35),
        (r'천장|환풍기', 40), (r'액세서리|ACC|선반|휴지', 45),
        (r'육가|트렌치', 50), (r'타일 시공비', 55),
    ],
    '유리': [(r'브론즈|강화유리|파티션', 10), (r'거울', 20)],
    '중문': [(r'레일|고정형', 10), (r'3연동|슬림', 20), (r'자동', 30), (r'중문', 40)],
    '필름': [
        (r'방문|문짝|도어', 10), (r'문틀|문선', 15), (r'몰딩|걸레받이', 20),
        (r'가구|수납|냉장고|키큰|선반|도어류', 25), (r'창호|샷시', 30),
        (r'벽체', 35), (r'중문', 40),
    ],
    '도장': [
        (r'퍼티|샌딩|면처리', 10), (r'프라이머|하도', 15),
        (r'천장', 20), (r'벽체|실내', 25), (r'발코니|탄성', 30), (r'철부|난간', 35),
    ],
    '도배': [
        (r'부자재|풀', 10), (r'천장', 20), (r'바탕|정리', 25),
        (r'합지', 30), (r'실크|디아망', 35), (r'벽체', 40),
    ],
    '마루': [
        (r'철거', 5), (r'샌딩|레벨링|보수', 10),
        (r'문턱|재료분리대', 15), (r'본드', 18), (r'보양', 19),
        (r'헤링본', 20), (r'강마루|원목마루|타일형', 25),
        (r'장판', 40), (r'걸레받이|부자재', 50),
    ],
    '가구': [
        (r'상판|싱크볼', 5), (r'싱크대 하부|주방 하부', 10), (r'싱크대 상부|주방 상부', 15),
        (r'키큰|냉장고장|전자기기장', 20), (r'붙박이|드레스룸|선반', 25),
        (r'현관|신발장', 30), (r'아일랜드|홈바', 35), (r'팬트리|수납', 38),
        (r'주문가구|식기세척기|후드|렌지|내부 구성|조명', 40),
        (r'도어|마감재|바디|유리', 45), (r'서랍|경첩|하드웨어', 50),
        (r'운반|운임|양중|사다리', 60), (r'설치|조정', 65), (r'A/S', 70),
    ],
    '실리콘': [(r'주방', 10), (r'욕실', 20), (r'창호|코킹', 30)],
    '청소': [(r'공정|중간', 10), (r'준공|입주', 20)],
    '준공': [(r'점검|검수', 10)],
    '운반': [(r'양중|반입', 10), (r'폐기물|반출', 20)],
    '감리': [(r'품질|디테일', 10), (r'공정|관리', 20)],
    'A/S': [(r'하자', 10), (r'점검', 20)],
    '기타': [
        (r'관리사무소', 10), (r'경비|소모품|잡자재', 20),
        (r'도어락|인터폰', 30), (r'실리콘|컨실러|보수', 40),
        (r'청소', 50), (r'별도|추가', 60),
    ],
}

LABOR_RE = re.compile(r'기술자|인력|도배기술|마감전기')


def clean(v):
    if v is None:
        return ''
    if isinstance(v, str):
        return re.sub(r'\s+', ' ', v).strip()
    return v


def num(v):
    try:
        n = float(v)
        return int(round(n))
    except (TypeError, ValueError):
        return 0


def unit_of(ws, r):
    return str(clean(ws.cell(r, 7).value))


def rank_for(trade, name):
    rules = ORDER.get(trade, [])
    for i, (pat, r) in enumerate(rules):
        if re.search(pat, name):
            return r
    return 500


def main():
    wb = openpyxl.load_workbook(SRC, data_only=True, keep_vba=False)

    # ---------------- 상세견적
    ws = wb['상세견적']
    items = []
    group = None
    seq = 0
    for r in range(6, ws.max_row + 1):
        a, b, d = ws.cell(r, 1).value, ws.cell(r, 2).value, ws.cell(r, 4).value
        if a and not b and not d:
            group = str(a).strip()
            continue
        if not d or group not in TRADE_ORDER:
            continue
        name = clean(d)
        if not name:
            continue
        # 시트 맨 끝의 안내 줄(공급가액(자동) 등)은 품목이 아니다.
        if '공급가액' in unit_of(ws, r) or name in ('비용 분류', '거래처 / 인력'):
            continue
        # v40.46 — `재료분리대 / 장판2.2t` 로 잘못 들어간 줄은 아래 정식 장판 세트로 대체한다.
        if group == '마루' and name.replace(' ', '').lower() in ('장판2.2t', '장판2.2T'.lower()):
            continue
        mid = clean(ws.cell(r, 3).value)
        unit = clean(ws.cell(r, 7).value)
        sale = num(ws.cell(r, 10).value)
        cost = num(ws.cell(r, 14).value)
        mat = num(ws.cell(r, 19).value)
        lab = num(ws.cell(r, 20).value)
        out = num(ws.cell(r, 21).value)
        trn = num(ws.cell(r, 22).value)
        exp = num(ws.cell(r, 23).value)
        comp_sum = mat + lab + out + trn + exp
        if not cost:
            cost = comp_sum or num(ws.cell(r, 25).value)
        if not comp_sum and cost:
            # 세부 원가가 비어 있는 줄(일괄단가)은 원가를 5개 항목으로 나눠 둔다.
            mat, lab, out, trn, exp = (round(cost * 0.6), round(cost * 0.2),
                                       round(cost * 0.12), round(cost * 0.04),
                                       round(cost * 0.04))
            trn = cost - (mat + lab + out + exp)
        is_labor = bool(LABOR_RE.search(name)) or unit == '품'
        seq += 1
        items.append({
            'id': 'e%03d' % seq,
            'trade': group,
            'mid': mid,
            'name': name,
            'brand': clean(ws.cell(r, 5).value),
            'spec': clean(ws.cell(r, 6).value),
            'unit': unit or '식',
            'sale': sale,
            'cost': cost,
            'mat': mat, 'labor': lab, 'out': out, 'trans': trn, 'exp': exp,
            'kind': 'labor' if is_labor else 'work',
            'note': '',
            'order': (10000 if is_labor else rank_for(group, name), seq),
        })

    # ---------------- 마루/장판 추가 (대표님 지시 #38906)
    # 판매단가는 원/평(VAT 별도). 2.2T 는 기존 양식의 40,000/평을 그대로 기준으로 잡았다.
    def add(trade, mid, name, unit, sale, cost, note='', mat_ratio=0.62, labor_ratio=0.20,
            out_ratio=0.12, trn_ratio=0.03):
        nonlocal seq
        seq += 1
        mat = round(cost * mat_ratio / 100) * 100
        lab = round(cost * labor_ratio / 100) * 100
        out = round(cost * out_ratio / 100) * 100
        trn = round(cost * trn_ratio / 100) * 100
        exp = cost - (mat + lab + out + trn)
        items.append({
            'id': 'e%03d' % seq, 'trade': trade, 'mid': mid, 'name': name,
            'brand': '', 'spec': '', 'unit': unit, 'sale': sale, 'cost': cost,
            'mat': mat, 'labor': lab, 'out': out, 'trans': trn, 'exp': exp,
            'kind': 'labor' if unit == '품' else 'work',
            'note': note, 'added': 'v40.46',
            'order': (10000 if unit == '품' else rank_for(trade, name), seq),
        })

    FLOOR_NOTE = '실무 기준단가 · 자재+시공 포함(VAT 별도)'
    add('마루', '장판', '장판 1.8T (자재+시공)', '평', 34000, 26000, FLOOR_NOTE)
    add('마루', '장판', '장판 2.2T (자재+시공)', '평', 40000, 31000, FLOOR_NOTE)
    add('마루', '장판', '장판 3.2T (자재+시공)', '평', 52000, 41000, FLOOR_NOTE)
    add('마루', '장판', '장판 4.5T (자재+시공)', '평', 64000, 51000, FLOOR_NOTE)
    add('마루', '장판', '장판 5.0T (자재+시공)', '평', 74000, 59000, FLOOR_NOTE)
    add('마루', '장판', '장판 본드·부자재', '평', 3000, 4000, '장판 시공 부자재')
    add('마루', '헤링본', '헤링본 강마루 기본 (한솔/스타)', '평', 120000, 106000, FLOOR_NOTE)
    add('마루', '헤링본', '헤링본 강마루 중급 (동화)', '평', 138000, 122000, FLOOR_NOTE)
    add('마루', '헤링본', '헤링본 원목마루 (구정)', '평', 285000, 262000, FLOOR_NOTE)
    add('마루', '장판 인력', '장판기술자', '품', 220000, 222000, '장판 시공 인력 1품')
    add('마루', '장판 인력', '장판보조기술자', '품', 160000, 163000, '장판 시공 보조 1품')

    items.sort(key=lambda it: (TRADE_ORDER[it['trade']], it['order'][0], it['order'][1]))
    for it in items:
        del it['order']

    # ---------------- 단가DB (참고)
    price_ref = []
    ws = wb['단가DB']
    for r in range(5, ws.max_row + 1):
        trade = clean(ws.cell(r, 1).value)
        if not trade:
            continue
        name = clean(ws.cell(r, 3).value)
        if not name:
            continue
        price_ref.append({
            'trade': trade,
            'mid': clean(ws.cell(r, 2).value),
            'name': name,
            'unit': clean(ws.cell(r, 4).value),
            'sale': num(ws.cell(r, 11).value),
            'cost': num(ws.cell(r, 10).value),
            'mat': num(ws.cell(r, 5).value), 'labor': num(ws.cell(r, 6).value),
            'out': num(ws.cell(r, 7).value), 'trans': num(ws.cell(r, 8).value),
            'exp': num(ws.cell(r, 9).value),
            'src': clean(ws.cell(r, 15).value),
        })

    # ---------------- 물량기준DB
    qty = []
    ws = wb['물량기준DB']
    for r in range(5, ws.max_row + 1):
        trade = clean(ws.cell(r, 1).value)
        if not trade:
            continue
        qty.append({
            'trade': trade, 'item': clean(ws.cell(r, 2).value),
            'unit': clean(ws.cell(r, 3).value),
            'waste': ws.cell(r, 4).value, 'factor': ws.cell(r, 5).value,
            'factorUnit': clean(ws.cell(r, 6).value),
            'memo': clean(ws.cell(r, 7).value), 'caution': clean(ws.cell(r, 8).value),
        })

    # ---------------- 견적조건
    cond = []
    ws = wb['견적조건_산출근거']
    for r in range(5, ws.max_row + 1):
        gubun = clean(ws.cell(r, 1).value)
        if not gubun:
            continue
        cond.append({
            'kind': gubun, 'item': clean(ws.cell(r, 2).value),
            'text': clean(ws.cell(r, 3).value), 'apply': clean(ws.cell(r, 4).value),
            'value': ws.cell(r, 5).value, 'memo': clean(ws.cell(r, 6).value),
        })

    kst = timezone(timedelta(hours=9))
    db = OrderedDict([
        ('version', 'v40.46'),
        ('source', '견적서 양식.xlsm'),
        ('builtAt', datetime.now(kst).strftime('%Y-%m-%d %H:%M')),
        ('company', {
            'name': '하우즈(주)', 'ceo': '김강민', 'phone': '010-7318-4030',
            'bizNo': '', 'address': '', 'email': '',
        }),
        ('trades', [
            {'key': k, 'name': TRADE_NAME[k], 'note': TRADE_NOTE[k], 'order': i}
            for i, (k, _, _) in enumerate(TRADES)
        ]),
        ('items', items),
        ('priceRef', price_ref),
        ('qtyBasis', qty),
        ('conditions', cond),
    ])
    with open(OUT, 'w', encoding='utf-8') as f:
        json.dump(db, f, ensure_ascii=False, separators=(',', ':'))
    print('items', len(items), 'priceRef', len(price_ref), 'qty', len(qty), 'cond', len(cond))
    for k, n, _ in TRADES:
        cnt = sum(1 for it in items if it['trade'] == k)
        lab = sum(1 for it in items if it['trade'] == k and it['kind'] == 'labor')
        print(' ', n, cnt, '(labor %d)' % lab)


if __name__ == '__main__':
    main()
