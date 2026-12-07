#!/usr/bin/env python3
"""v39.83 — 타일 두께·규격 채우기.

카탈로그의 tile 항목에 `size_tag`(원장 규격)와 `thickness`(실제 두께)를 붙인다.
1) 스펙·이름에 `가로 × 세로 × 두께mm` 처럼 두께가 적혀 있으면 그 값을 쓴다(3~20mm만 유효).
2) 두께가 없으면 규격별 현장 표준 두께로 채운다(300각 8T · 300×600 9T · 600×600 9.5T 등).
3) 규격이 스펙에 없으면 sub_type(예: `600×600 포세린`)에서 읽는다.

이미 값이 있으면 건드리지 않는다(사람이 고친 값을 덮지 않게).
"""
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CATALOG = ROOT / 'public' / 'data' / 'materials-catalog.json'

PAIR = re.compile(r'(\d{2,4})\s*[×xX*]\s*(\d{2,4})')
THREE = re.compile(r'(\d{2,4})\s*[×xX*]\s*(\d{2,4})\s*[×xX*]\s*(\d{1,2}(?:\.\d)?)\s*(?:mm)?', re.I)
CM_PAIR = re.compile(r'(\d{2,3}(?:\.\d)?)\s*(?:cm|CM|㎝)\s*[×xX*]\s*(\d{2,3}(?:\.\d)?)\s*(?:cm|CM|㎝)')


def std_thickness(w, h):
    """규격별 현장 표준 두께(mm)."""
    a, b = min(w, h), max(w, h)          # a=짧은 변, b=긴 변
    if a <= 150:
        return 6.0                        # 모자이크·소형 장식타일
    if a <= 220:
        return 8.0                        # 200각·205각
    if a >= 1000 and b <= 1300:
        return 10.0                       # 1200×1200 등 대판
    if a >= 550 and b >= 2400:
        return 9.0                        # 대형 박판(세라믹 시트)
    if a <= 310 and b <= 400:
        return 8.0                        # 300×300
    if a <= 310 and b <= 610:
        return 9.0                        # 300×600
    if a >= 550 and b <= 850:
        return 9.5                        # 600×600·800×800
    if b <= 1250:
        return 10.5                       # 600×1200·900×900·200×1200
    if b <= 1600:
        return 10.0                       # 600×1500 등
    return 10.0


def fmt_t(v):
    return (('%d' % v) if float(v).is_integer() else ('%g' % v)) + 'T'


def fmt_size(w, h):
    return '%s×%s' % ('{:,}'.format(int(w)), '{:,}'.format(int(h)))


def fill(items):
    changed = 0
    for m in items:
        if m.get('category') != 'tile':
            continue
        spec = ' '.join([str(m.get('spec') or ''), str(m.get('name') or '')])
        sub = str(m.get('sub_type') or '')
        w = h = None
        mm = PAIR.search(spec)
        if mm:
            w, h = int(mm.group(1)), int(mm.group(2))
        else:
            cm = CM_PAIR.search(spec)
            if cm:
                w, h = int(round(float(cm.group(1)) * 10)), int(round(float(cm.group(2)) * 10))
            else:
                sm = PAIR.search(sub)
                if sm:
                    w, h = int(sm.group(1)), int(sm.group(2))

        if w and h and not m.get('size_tag'):
            m['size_tag'] = fmt_size(w, h)
            changed += 1

        if m.get('thickness'):
            continue
        th = None
        tm = THREE.search(spec)
        if tm:
            t = float(tm.group(3))
            tw, thh = int(tm.group(1)), int(tm.group(2))
            # 3번째 숫자가 두께로 보이는 범위일 때만(오탐 100·108·120mm 방지)
            if 3.0 <= t <= 20.0:
                th = t
            if th and not m.get('size_tag'):
                m['size_tag'] = fmt_size(tw, thh)
        if th is None and w and h:
            th = std_thickness(w, h)
        if th:
            m['thickness'] = fmt_t(th)
            changed += 1
    return changed


def main():
    data = json.loads(CATALOG.read_text(encoding='utf-8'))
    if not isinstance(data, list):
        raise SystemExit('catalog is not a list')
    changed = fill(data)
    CATALOG.write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    tiles = [m for m in data if m.get('category') == 'tile']
    have_th = sum(1 for m in tiles if m.get('thickness'))
    have_sz = sum(1 for m in tiles if m.get('size_tag'))
    print('changed fields:', changed)
    print('tiles:', len(tiles), 'with thickness:', have_th, 'with size:', have_sz)


if __name__ == '__main__':
    sys.exit(main())
