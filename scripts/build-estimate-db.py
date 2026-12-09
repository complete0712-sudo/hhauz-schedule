#!/usr/bin/env python3
"""견적서 양식.xlsm → public/data/estimate-db.json (v40.47)

대표님이 주신 `견적서 양식.xlsm`(14시트)의 실제 값을 앱이 바로 쓸 수 있는 JSON 으로 뽑는다.

뽑는 것
  · 상세견적  : 공종 대분류 · 중분류 · 품목 · 단위 · 판매단가 · 원가(재료/노무/외주/운반/경비)
  · 단가DB    : 참고 단가표(품목 검색에서 함께 보여 준다)
  · 물량기준DB: 공종별 할증·소요계수 (품목 줄의 참고 문구)
  · 견적조건_산출근거 : 고객용 견적서의 조건·제외 범위

규칙 (대표님 지시 #38906, #39218)
  1) 각 공종 대분류의 품목을 실제 공사 순서대로 재배열한다 (선행 → 후행).
  2) 인건비 품목(기술자·품 단위 인력)은 항상 그 공종의 맨 아래로 내린다.
  3) `마루` → `마루/장판` 으로 바꾸고 장판(1.8T·2.2T·3.2T·4.5T·5.0T)과 헤링본을 더한다.
  4) v40.47 — 주거(아파트·빌라·주택) 리모델링 기준 누락 공정·품목을 보강하고,
     모든 품목의 기본 판매단가/원가를 이익률 15~25%(원가 = 판매단가의 75~85%)로 정렬한다.

사용:  python3 scripts/build-estimate-db.py "/path/견적서 양식.xlsm"
"""
import json
import os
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

# ---------------------------------------------------------------- v40.47 단가 정비
# 대표님 지시: "이익률은 늘 15~25% 가능해야" — 원가/판매단가 역전(111건)을 포함해
# 기본 단가의 이익률이 15~25%를 벗어난 품목을 원가 기준 20% 선으로 정렬한다.
TARGET_COST_RATIO = 0.80  # 원가 = 판매단가 × 0.80 → 이익률 20%

# 손대지 않고 값 자체를 고정하는 품목 (원본 시트 오기·중복 품목과의 단가 불일치)
#   id: (판매단가, 원가)
V4047_FIX = {
    'e285': (30000, 24000),      # 청소건(스틸) — 원가 400,000 오기
    'e286': (40000, 32000),      # 청소건(주름) — 원가 548,000 오기
    'e257': (55000, 44000),      # 욕실 ACC 세트 — 원가 105,000 오기
    'e281': (50000, 40000),      # ACC 세트(중국산/브랜드) — 원가 174,000 오기
    'e315': (80000, 64000),      # 문·문틀 필름(m) — 판매단가 273,000 오기 (㎡/m 혼동)
    'e316': (80000, 64000),      # 문틀 필름(㎡) — 판매단가 319,000 오기
    'e397': (680000, 544000),    # 싱크대 하부장(여닫이) — e395와 같은 단가로
    'e399': (467000, 374000),    # 싱크대 상부장(여닫이) — e398과 같은 단가로
    'e403': (867000, 694000),    # 붙박이장 — e402와 같은 단가로
    'e429': (867000, 694000),    # 냉장고장 — e400과 같은 단가로
    'e405': (667000, 534000),    # 현관 수납장 — e404와 같은 단가로
    'e406': (800000, 640000),    # 홈바·수납장 — e407과 같은 선으로
    'e432': (446000, 357000),    # 인조대리석 상판 — e446과 같은 단가로
    'e436': (550000, 440000),    # 신발장 키큰장 — 판매단가 214,000 오기
    'e430': (600000, 480000),    # 신발장(하프장) — 시세 45~60만/m
    'e001': (60000, 48000),      # 설계 — 평당 3~10만 시세, 원가 110,000/평은 과다
    'e002': (75000, 60000),      # 상세도면 — 위와 같은 기준
    'e478': (17500, 14000),      # 입주청소 — e459와 같은 단가로
}

# v40.52 — 같은 작업이 단위만 다르게 들어가 단가가 어긋난 품목 정리(대표님 승인).
#   기준: 앱 안의 같은 작업 단가를 단위만 환산(1평 = 3.3㎡). 원가 = 판매단가 × 0.8.
V4052_FIX = {
    'e344': (9400, 7520),        # 기존 마루 철거 ㎡ 29,000 — e022 평 31,000 ÷ 3.3
    'e341': (34000, 27200),      # 강마루·원목마루 시공 ㎡ 59,000 — 강마루 기본 평 112,000 ÷ 3.3
    'e342': (34000, 27200),      # 강마루 자재 및 시공 ㎡ 63,000 — 위와 같음
    'e348': (40000, 32000),      # 강마루 자재 및 시공(브랜드 지정) ㎡ 90,000 — 중급 평 132,000 ÷ 3.3
    'e347': (20000, 16000),      # 마루 걸레받이 설치 m 63,000 — e180 PVC·MDF 걸레받이 m 20,000
    'e343': (20000, 16000),      # 걸레받이·마루 부자재 m 63,000 — 위와 같음
    'e224': (20000, 16000),      # 타일 걸레받이 m 140,000 — 위와 같음
    'e322': (6500, 5200),        # 걸레받이 필름 m 85,000 — e335 평 18,800 을 둘레(m)로 환산
    'e165': (31000, 24800),      # 문선·천장몰딩 설치 m 107,000 — e164 문선·몰딩 m 31,000
    'e223': (48000, 38400),      # 타일 철거 ㎡ 173,000 — e498 타일 올철거(미장 포함) ㎡ 48,000
    'e461': (10000, 8000),       # 중간 공정 청소 평 151,000 — e460 공정 중 청소 평 10,000
}
# v40.60 — 대표 지시(#40284 · #40373)
#   e027 몰딩·걸레받이 철거 m 5,000 → 1,500원(원가 1,200 · 이익률 20%)
#   e025 천장 석고보드·틀 철거 18,000 → 13,000원(원가 10,400)
#   e211 욕실 방수 → 단위 `식`, 300,000원(원가 240,000)
V4060_FIX = {
    'e027': (1500, 1200),
    'e025': (13000, 10400),
    'e211': (300000, 240000),
}
# v40.60 — 단위·이름·설명만 고치는 품목
V4060_META = {
    'e123': {'unit': '개소'},                                   # 실링팬 단독배선
    'e188': {'unit': '본'},                                     # 천장 몰딩 (34평 14본)
    'e189': {'unit': '본'},                                     # 걸레받이 (34평 14본)
    'e509': {'spec': '목재 보강 포함 · 실링팬 포함'},            # 실링팬 설치
    'e516': {'name': '방문 손잡이'},                              # DND 표기 삭제
}
# v40.60 — 욕실 타일 기본 품목(거실욕실 20박스 · 안방욕실 17박스). (id, 이름, 판매단가, 원가)
V4060_TILE = [
    ('e530', '거실욕실 타일 600×600', 44000, 35200),
    ('e531', '거실욕실 타일 300×600', 17000, 13600),
    ('e532', '거실욕실 타일 600×1200', 60000, 48000),
    ('e533', '안방욕실 타일 600×600', 44000, 35200),
    ('e534', '안방욕실 타일 300×600', 17000, 13600),
    ('e535', '안방욕실 타일 600×1200', 60000, 48000),
]
# 단위만 고치는 품목 (금액 그대로)
V4052_UNIT = {
    'e363': '식',                # 부분마루보수 706,000 — 평당이 아니라 1건
}
# 이름이 같아 헷갈리던 품목 구분
V4052_NAME = {
    'e348': '강마루 자재 및 시공 (중급·브랜드 지정)',
    'e137': '미세방충망 제작·설치 (프레임·철거 포함)',
}

# 판매단가를 유지하고 원가를 판매단가의 80%로 내리는 품목.
# 원본 시트의 원가가 최소 인력·일괄 배분으로 과다 계상된 소액 품목(철거·부자재·감리 등).
V4047_COST_ANCHOR = {
    'e006', 'e023', 'e024', 'e025', 'e027', 'e029', 'e030', 'e031', 'e032',
    'e035', 'e041', 'e045', 'e047', 'e048', 'e049', 'e051', 'e052', 'e053',
    'e054', 'e118', 'e212', 'e214', 'e308', 'e360', 'e361', 'e362', 'e377',
    'e455', 'e468', 'e477', 'e479',
}


def nice_price(n):
    """견적서에 쓰기 좋은 단가로 반올림 (10만↑ 1,000원, 2만↑ 500원, 그 아래 100원)."""
    n = int(round(n))
    if n >= 100000:
        return int(round(n / 1000.0)) * 1000
    if n >= 20000:
        return int(round(n / 500.0)) * 500
    return int(round(n / 100.0)) * 100


def set_cost(it, cost):
    """원가를 바꾸면 재료·노무·외주·운반·경비도 같은 비율로 따라가게 한다(합계 = 원가)."""
    cost = int(round(cost))
    it['cost'] = cost
    base = it['mat'] + it['labor'] + it['out'] + it['trans'] + it['exp']
    if base <= 0:
        it['mat'] = int(round(cost * 0.55 / 100)) * 100
        it['labor'] = int(round(cost * 0.20 / 100)) * 100
        it['out'] = int(round(cost * 0.15 / 100)) * 100
        it['trans'] = int(round(cost * 0.05 / 100)) * 100
        it['exp'] = cost - (it['mat'] + it['labor'] + it['out'] + it['trans'])
        if it['exp'] < 0:
            it['mat'] += it['exp']
            it['exp'] = 0
        return
    k = float(cost) / base
    mat = int(round(it['mat'] * k / 100)) * 100
    lab = int(round(it['labor'] * k / 100)) * 100
    out = int(round(it['out'] * k / 100)) * 100
    trn = int(round(it['trans'] * k / 100)) * 100
    exp = cost - (mat + lab + out + trn)
    if exp < 0:
        mat += exp
        exp = 0
    it['mat'], it['labor'], it['out'], it['trans'], it['exp'] = mat, lab, out, trn, exp


# v40.53 — 견적 단가DB 정리(대표님 지시): 중복·과분할 품목 삭제, 이름·규격 정리, 시세 맞춤 단가.
#   남길 품목과 바꿀 값은 scripts/estimate-curation-v4053.json 한 곳에 있다.
#   {id: [이름, 규격, 단위, 판매단가]} — null 은 원본 그대로. 목록에 없는 품목은 뺀다.
#   판매단가를 바꾼 품목은 원가 = 판매단가 × 0.8(이익률 20%).
CURATION_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'estimate-curation-v4053.json')
UNIT_FIX = {'H': '㎡', 'M': 'm', '1T': '대', '2.5T': '대', '5T': '대'}
SPEC_JUNK = ('브랜드·규격·패턴', '도어·바디 재질', '자재 두께·틀 간격', '배관 재질·구경', '필름 브랜드·색상',
             '도료 종류', '철거 대상·면적', '제품 브랜드·모델', '벽지 브랜드·품번', '표준 인테리어', '표준 단가',
             '필수 항목', '원문 실행금액', '시공 면적·벽체 높이', '브랜드·품번·면적', '브랜드·프레임 폭')
BRAND_JUNK = '표준사양 / 브랜드 모델 별도 지정'


def clean_spec(it):
    sp = str(it.get('spec') or '').split('|')[0].strip()
    if sp in ('㎡', 'm', 'M', '개', '식', '회', '세트', 'H', '평', '개소', 'kg', it['name']):
        sp = ''
    if any(j in sp for j in SPEC_JUNK):
        sp = ''
    # 이름을 되풀이하는 규격(예: '세면대 (보급형)' · '세면대 제품')은 지운다.
    nm = re.sub(r'\s', '', it['name'])
    core = re.sub(r'\s|제품|기존|공사|비용|설치|시공', '', sp)
    if sp and (not core or core in nm or re.sub(r'\s', '', sp) in nm):
        sp = ''
    if it.get('kind') == 'labor':
        sp = '1일 기준'
    return sp


def curate_v4053(items):
    """v40.53 — 남길 품목만 두고 이름·규격·단위·단가를 정리한다."""
    if not os.path.exists(CURATION_FILE):
        return items
    with open(CURATION_FILE, encoding='utf-8') as f:
        cur = json.load(f)
    out = []
    for it in items:
        c = cur.get(it['id'])
        if c is None:
            continue
        name, spec, unit, sale = c
        if name:
            it['name'] = name
        it['unit'] = unit or UNIT_FIX.get(it['unit'], it['unit'])
        it['spec'] = spec if spec is not None else clean_spec(it)
        if not it['spec'] and it.get('kind') == 'labor':
            it['spec'] = '1일 기준'
        if it.get('brand') == BRAND_JUNK:
            it['brand'] = ''
        if not it['spec']:
            it['mid'] = ''
        if sale is not None and sale != it['sale']:
            it['sale'] = int(sale)
            set_cost(it, round(sale * TARGET_COST_RATIO))
        out.append(it)
    return out


def revise_v4047(items):
    """v40.47 — 이익률 15~25% 정렬 (역전 0건)."""
    for it in items:
        fix = V4047_FIX.get(it['id'])
        if fix:
            it['sale'], cost = fix
            set_cost(it, cost)
        sale, cost = it['sale'], it['cost']
        if sale <= 0:
            continue
        # v40.57 — 설계는 이윤 80%(대표 지시 #40064). 15~25% 정렬 대상에서 빼고 아래에서 한 번에 맞춘다.
        if it.get('trade') == '설계':
            continue
        m = (sale - cost) * 100.0 / sale
        if 15.0 <= m <= 25.0:
            continue
        if m > 25.0:
            # 판매단가는 그대로 두고 원가를 판매단가의 80%로 올린다 (원가 누락·과소 품목).
            set_cost(it, sale * TARGET_COST_RATIO)
        elif it['id'] in V4047_COST_ANCHOR:
            # 소액·부자재·인력 최소단위 — 시세 판매단가를 유지하고 원가를 재산정한다.
            set_cost(it, sale * TARGET_COST_RATIO)
        else:
            # 원가는 실제 지출이므로 유지하고 판매단가를 원가의 1.25배로 올린다.
            it['sale'] = nice_price(cost / TARGET_COST_RATIO)
        # 반올림으로 15~25%를 벗어나면 한 칸 조정한다.
        s, c = it['sale'], it['cost']
        guard = 0
        while s > 0 and not (15.0 <= (s - c) * 100.0 / s <= 25.0) and guard < 6:
            step = 1000 if s >= 100000 else (500 if s >= 20000 else 100)
            s += step if (s - c) * 100.0 / s < 15.0 else -step
            guard += 1
        it['sale'] = s
    # v40.52 — 단위 환산 어긋남 정리
    for it in items:
        fix = V4052_FIX.get(it['id'])
        if fix:
            it['sale'], cost = fix
            set_cost(it, cost)
        if it['id'] in V4052_UNIT:
            it['unit'] = V4052_UNIT[it['id']]
        if it['id'] in V4052_NAME:
            it['name'] = V4052_NAME[it['id']]
    # v40.60 — 대표 지시(#40284 · #40373): 단가·단위·이름 정리
    for it in items:
        fix60 = V4060_FIX.get(it['id'])
        if fix60:
            it['sale'], cost60 = fix60
            set_cost(it, cost60)
        meta60 = V4060_META.get(it['id'])
        if meta60:
            it.update(meta60)
    # v40.57 — 설계는 이윤 80%: 원가 = 판매단가 × 0.2 (대표 지시 #40064).
    for it in items:
        if it.get('trade') == '설계' and it['sale'] > 0:
            set_cost(it, int(round(it['sale'] * 0.2)))
    # v40.60 — 욕실 타일 기본 품목 6개를 더한다(이미 있으면 건너뛴다).
    have = {it['id'] for it in items}
    for tid, tname, tsale, tcost in V4060_TILE:
        if tid in have:
            continue
        mat = round(tcost * 0.60 / 100) * 100
        lab = round(tcost * 0.20 / 100) * 100
        out = round(tcost * 0.12 / 100) * 100
        trn = round(tcost * 0.04 / 100) * 100
        items.append({
            'id': tid, 'trade': '타일', 'mid': '욕실 타일', 'name': tname, 'brand': '',
            'spec': '자재만 · 박스 단위', 'unit': 'box', 'sale': tsale, 'cost': tcost,
            'mat': mat, 'labor': lab, 'out': out, 'trans': trn,
            'exp': tcost - (mat + lab + out + trn), 'kind': 'work', 'note': '',
        })
    # 원가 구성(재료·노무·외주·운반·경비) 합계를 원가와 일치시킨다.
    for it in items:
        set_cost(it, it['cost'])


def revise_ref(rows):
    """단가DB 참고 줄도 같은 이익률(15~25%) 기준으로 맞춘다."""
    for r in rows:
        sale, cost = r['sale'], r['cost']
        if sale <= 0:
            continue
        m = (sale - cost) * 100.0 / sale
        if 15.0 <= m <= 25.0:
            continue
        if m > 25.0:
            set_cost(r, sale * TARGET_COST_RATIO)
        else:
            r['sale'] = nice_price(cost / TARGET_COST_RATIO)
            set_cost(r, cost)
        s, c = r['sale'], r['cost']
        guard = 0
        while s > 0 and not (15.0 <= (s - c) * 100.0 / s <= 25.0) and guard < 6:
            step = 1000 if s >= 100000 else (500 if s >= 20000 else 100)
            s += step if (s - c) * 100.0 / s < 15.0 else -step
            guard += 1
        r['sale'] = s
    for r in rows:
        set_cost(r, r['cost'])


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
            out_ratio=0.12, trn_ratio=0.03, rank=None, spec='', added='v40.46'):
        nonlocal seq
        seq += 1
        mat = round(cost * mat_ratio / 100) * 100
        lab = round(cost * labor_ratio / 100) * 100
        out = round(cost * out_ratio / 100) * 100
        trn = round(cost * trn_ratio / 100) * 100
        exp = cost - (mat + lab + out + trn)
        items.append({
            'id': 'e%03d' % seq, 'trade': trade, 'mid': mid, 'name': name,
            'brand': '', 'spec': spec, 'unit': unit, 'sale': sale, 'cost': cost,
            'mat': mat, 'labor': lab, 'out': out, 'trans': trn, 'exp': exp,
            'kind': 'labor' if unit == '품' else 'work',
            'note': note, 'added': added,
            'order': (10000 if unit == '품' else (rank if rank is not None else rank_for(trade, name)), seq),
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

    # ---------------- v40.47 주거공사 기준 누락 공정·품목 보강 (#39218)
    # 참고: 박목수의 열린 견적서(24평 아파트 상세견적 — 폐기물·인건비·식대 별도 계상,
    #       도기/타일/수전/가구/전기/조명/도배/철거 코드 분류), 오늘의집 리모델링 가이드·
    #       비용 가이드(철거·설비·목공·전기·바닥·도배·필름 9단계, 기업이윤 10~20%),
    #       집닥 견적계산기(지역·자재등급·손실률·기업이윤 단계 적용), 폐기물 차량 단가표
    #       (1톤 25~55만 / 2.5톤 40~125만 / 5톤 집게차 150~250만), 입주청소 평당 1.0~1.5만.
    # 모든 품목 기본 이익률 20% (원가 = 판매단가×0.8), 인건비는 해당 공종 맨 아래.
    RES = '주거공사 기준 · 자재+시공 포함(VAT 별도)'
    MAT = dict(mat_ratio=0.60, labor_ratio=0.18, out_ratio=0.14, trn_ratio=0.04)
    LAB = dict(mat_ratio=0.30, labor_ratio=0.45, out_ratio=0.15, trn_ratio=0.05)
    add('가설', '현장사전준비', '행위허가·구조변경 신고 대행', '식', 380000, 304000, RES, rank=12, added='v40.47', **MAT)
    add('가설', '엘리베이터 보양', '공사 안내문·엘리베이터 게시', '식', 60000, 48000, RES, rank=22, added='v40.47', **MAT)
    add('가설', '창호·가구 보양', '방진막·비닐 먼지막이', '식', 140000, 112000, RES, rank=47, added='v40.47', **MAT)
    add('철거', '철거', '비내력벽 철거 (행위허가 연계)', '㎡', 85000, 68000, RES, rank=31, added='v40.47', **LAB)
    add('철거', '철거', '우물천장·간접등박스 철거', '평', 26000, 21000, RES, rank=46, added='v40.47', **LAB)
    add('철거', '타일 철거', '기존 타일 올철거 (바탕 미장 포함)', '㎡', 48000, 38000, RES, rank=51, added='v40.47', **LAB)
    add('철거', '철거', '폐기물 반출 (2.5톤 트럭)', '2.5T', 850000, 680000, RES, rank=82, added='v40.47', **MAT)
    add('철거', '철거', '폐기물 반출 (5톤 집게차)', '5T', 1900000, 1520000, RES, rank=84, added='v40.47', **MAT)
    add('설비', '급수 배관 신설·이설', '발코니·세탁실 급수·배수 이설', '개소', 450000, 360000, RES, rank=21, added='v40.47', **MAT)
    add('설비', '배수 배관 신설·이설', '도시가스 배관 이설', '개소', 330000, 264000, RES, rank=27, added='v40.47', **MAT)
    add('설비', '난방·온수 배관', '온수분배기 교체 (4~8구)', '식', 550000, 440000, RES, rank=31, added='v40.47', **MAT)
    add('전기', '분전반 회로 정리', '분전반 교체 (12~24회로)', '식', 700000, 560000, RES, rank=14, added='v40.47', **MAT)
    add('전기', '차단기', '누전차단기 교체 (2P 30A)', '개', 45000, 36000, RES, rank=16, added='v40.47', **MAT)
    add('전기', '통신 배선', '통신·TV 콘센트 신설 (르그랑/나노)', '개', 45000, 36000, RES, rank=30, added='v40.47', **MAT)
    add('전기', '간접조명 LED 설치', 'T5 간접조명 (커튼박스·우물천장)', 'm', 32000, 26000, RES, rank=39, added='v40.47', **MAT)
    add('전기', '간접조명 LED 설치', '하부장 LED 조명 (센서형)', 'm', 45000, 36000, RES, rank=41, added='v40.47', **MAT)
    add('전기', '조명기구 설치', '실링팬 설치 (목재 보강 포함)', '개', 550000, 440000, RES, rank=47, added='v40.47', **MAT)
    add('창호', '창호 사춤·코킹', '창호 사춤·외부 실리콘 코킹', 'm', 12000, 9600, RES, rank=22, added='v40.47', **LAB)
    add('창호', '창호 단열', '발코니 확장 단열 (열반사+아이소핑크)', '㎡', 65000, 52000, RES, rank=25, added='v40.47', **MAT)
    add('창호', '창호 단열', '결로방지 바이오세라믹 (발코니 벽체)', '㎡', 42000, 34000, RES, rank=26, added='v40.47', **MAT)
    add('창호', '방범창', '방범창 설치 (스텐)', '개', 180000, 144000, RES, rank=42, added='v40.47', **MAT)
    add('목공', '벽체마감', '템바보드·우드슬랫 마감', '㎡', 120000, 96000, RES, rank=32, added='v40.47', **MAT)
    add('목공', '문틀·문짝 교체', 'ABS 도어 (욕실·방문)', '개', 280000, 224000, RES, rank=41, added='v40.47', **MAT)
    add('목공', '목공 제작·설치', '방문손잡이 (도무스·DND)', '개', 45000, 36000, RES, rank=46, added='v40.47', **MAT)
    add('타일', '줄눈 시공', '타일 줄눈 케라폭시 (욕실·현관)', '㎡', 55000, 44000, RES, rank=41, added='v40.47', **MAT)
    add('욕실', '도기세팅', '비데 일체형 양변기', '개', 650000, 520000, RES, rank=22, added='v40.47', **MAT)
    add('중문', '3연동 중문', '원슬라이딩 중문 (초슬림)', '세트', 950000, 760000, RES, rank=22, added='v40.47', **MAT)
    add('필름', '가구 필름', '싱크대 상하부장 필름 랩핑', 'm', 120000, 96000, RES, rank=27, added='v40.47', **MAT)
    add('도배', '도배', '도배 바탕 퍼티·곰팡이 처리', '㎡', 12000, 9600, RES, rank=26, added='v40.47', **LAB)
    add('마루', '바닥재 시공', '바닥 단열·소음 완충재', '평', 6000, 4800, RES, rank=17, added='v40.47', **MAT)
    add('가구', '붙박이장', '드레스룸 시스템 행거', '개소', 480000, 384000, RES, rank=26, added='v40.47', **MAT)
    add('청소', '청소', '피톤치드·새집증후군 시공', '평', 25000, 20000, RES, rank=30, added='v40.47', **MAT)
    add('청소', '청소', '줄눈·실리콘 후속 클리닝', '식', 120000, 96000, RES, rank=32, added='v40.47', **LAB)

    # ---------------- v40.47 단가 정비 (이익률 15~25%)
    revise_v4047(items)
    items = curate_v4053(items)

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

    revise_ref(price_ref)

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
        ('version', 'v40.53'),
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
