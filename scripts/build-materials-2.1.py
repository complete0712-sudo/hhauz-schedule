#!/usr/bin/env python3
"""HAUZ 마감재 DB 2.1 — 엑셀 정비본 → public/data/materials-catalog.json

입력: attachments/.../HAUZ_마감재_DB_2.1_데이터품질개선-....xlsx
      · `정비_마스터`  (13,277행 · 제품 1행 = 1제품)
      · `검색키_중복후보` (624행 · 검토용 후보. 행을 지우지 않고 dup 메타만 붙인다)

원칙
  · 제품 ID 100% 보존 — 삭제·병합하지 않는다.
  · 확인되지 않은 제품명·규격·URL 을 만들지 않는다. 엑셀에 있는 값만 쓴다.
  · 엑셀에 없는 기존 부가 정보(다나와 인기순위·리뷰 수, sub_type_prev)는 ID 로 이어 붙여 보존한다.

출력: public/data/materials-catalog.json
"""
import json
import pathlib
import sys
import openpyxl

ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC_XLSX = pathlib.Path('/workspace/attachments/2026-12-06/HAUZ_마감재_DB_2.1_데이터품질개선-dbfa03b4345f40eb89e6f874600d9de1.xlsx')
OUT = ROOT / 'public' / 'data' / 'materials-catalog.json'

# 정비_마스터 열
C = {k: i for i, k in enumerate([
    'no', 'category', 'category_label', 'sub_type', 'brand', 'series', 'name',
    'color_name', 'color_hex', 'model', 'spec', 'note', 'spaces', 'id',
    'source_url', 'image_url', 'source', 'review_status', 'dup_status',
    'img_status', 'source_status', 'spec_status', 'review_note',
    'search_brand', 'search_name', 'search_code', 'completeness'
])}


def s(v):
    return '' if v is None else str(v).strip()


def main():
    if not SRC_XLSX.exists():
        print('missing xlsx: %s' % SRC_XLSX, file=sys.stderr)
        return 1
    old = {}
    if OUT.exists():
        for it in json.loads(OUT.read_text(encoding='utf-8')):
            old[it.get('id')] = it

    wb = openpyxl.load_workbook(SRC_XLSX, read_only=True)
    ws = wb['정비_마스터']
    it = ws.iter_rows(values_only=True)
    head = next(it)
    if [s(h) for h in head][:27] != ['연번','대분류','대분류명','중분류','브랜드','시리즈','제품명','색상명','색상코드','제품 코드','규격','재질·비고','적용 공간','원본 데이터 ID','공식 출처 URL','이미지 URL','데이터 출처','검수상태','중복검토','이미지상태','출처상태','규격상태','검수메모','브랜드검색키','제품명검색키','제품코드검색키','필수정보완성률']:
        print('unexpected header: %r' % (head,), file=sys.stderr)
        return 1

    rows = [r for r in it]
    if len(rows) != 13277:
        print('row count %d != 13277' % len(rows), file=sys.stderr)
        return 1

    # 검색키_중복후보 — 원본 데이터 ID 별 dup 메타
    dup = {}
    ws2 = wb['검색키_중복후보']
    it2 = ws2.iter_rows(values_only=True)
    next(it2)
    for r in it2:
        key, pid = s(r[1]), s(r[2])
        if not pid:
            continue
        d = dup.setdefault(pid, {'keys': [], 'types': [], 'notes': []})
        if key not in d['keys']:
            d['keys'].append(key)
        if s(r[0]) not in d['types']:
            d['types'].append(s(r[0]))
        if s(r[10]) not in d['notes']:
            d['notes'].append(s(r[10]))

    group_size = {}
    for d in dup.values():
        for k in d['keys']:
            group_size[k] = group_size.get(k, 0) + 1

    out = []
    seen = set()
    for r in rows:
        pid = s(r[C['id']])
        if not pid or pid in seen:
            print('bad/dup id: %r' % pid, file=sys.stderr)
            return 1
        seen.add(pid)
        prev = old.get(pid) or {}
        spaces = [x.strip() for x in s(r[C['spaces']]).split(',') if x.strip()]
        completeness = r[C['completeness']]
        try:
            completeness = round(float(completeness), 3)
        except (TypeError, ValueError):
            completeness = 0
        d = dup.get(pid)
        item = {
            'id': pid,
            'category': s(r[C['category']]),
            'category_label': s(r[C['category_label']]),
            'sub_type': s(r[C['sub_type']]),
            'brand': s(r[C['brand']]),
            'name': s(r[C['name']]),
            'model': s(r[C['model']]),
            'spec': s(r[C['spec']]),
        }
        color_hex = s(r[C['color_hex']])
        color_name = s(r[C['color_name']])
        if color_hex:
            item['color_hex'] = color_hex
        if color_name:
            item['color_name'] = color_name
        item['series'] = s(r[C['series']])
        item['spaces'] = spaces
        item['note'] = s(r[C['note']])
        item['source_url'] = s(r[C['source_url']])
        image_url = s(r[C['image_url']])
        if image_url:
            item['image_url'] = image_url
        item['source'] = s(r[C['source']])
        # 기존 부가 정보 보존 (엑셀에 없는 값)
        for k in ('pop_rank', 'review_count', 'pop_source', 'sub_type_prev'):
            if prev.get(k) not in (None, ''):
                item[k] = prev[k]
        # 2.1 품질·검수 필드
        item['review_status'] = s(r[C['review_status']]) or '검수대기'
        item['dup_status'] = '중복후보' if d else '후보 없음'
        item['img_status'] = s(r[C['img_status']]) or ('보유' if image_url else '누락')
        item['source_status'] = s(r[C['source_status']]) or ('보유' if item['source_url'] else '누락')
        item['spec_status'] = s(r[C['spec_status']]) or ('보유' if item['spec'] else '누락')
        item['code_status'] = '보유' if item['model'] else '누락'
        item['series_status'] = '보유' if item['series'] else '누락'
        item['review_note'] = s(r[C['review_note']])
        if d:
            item['dup_key'] = ' | '.join(d['keys'])
            item['dup_type'] = ' | '.join(d['types'])
            item['dup_note'] = ' | '.join(d['notes'])
            item['dup_group_size'] = max(group_size.get(k, 0) for k in d['keys'])
        item['search_brand'] = s(r[C['search_brand']])
        item['search_name'] = s(r[C['search_name']])
        item['search_code'] = s(r[C['search_code']])
        item['completeness'] = completeness
        out.append(item)

    # 검증 — ID 집합이 원본과 완전히 같은가
    if set(old) != seen:
        print('ID mismatch: old-only=%d new-only=%d' % (len(set(old) - seen), len(seen - set(old))), file=sys.stderr)
        return 1

    OUT.write_text(json.dumps(out, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    dup_rows = sum(1 for x in out if x['dup_status'] == '중복후보')
    print('wrote %s — %d items · dup candidates %d · img missing %d · spec missing %d · size %.1fMB' % (
        OUT.relative_to(ROOT), len(out), dup_rows,
        sum(1 for x in out if x['img_status'] == '누락'),
        sum(1 for x in out if x['spec_status'] == '누락'),
        OUT.stat().st_size / 1048576))
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
