#!/usr/bin/env python3
"""v40.44 — 쿨 뉴트럴 팔레트 + 타이포그래피 (PC·모바일 공통)
   app.css 를 깨끗한 상태(git)에서 이 스크립트로 한 번에 바꾼다.
   1) :root / dark :root 토큰 교체
   2) body 글씨 스택·자간·스무딩
   3) 웜톤 하드코딩 색 → 쿨 뉴트럴(역할별)
   rgba() 는 알파를 그대로 보존한다.
"""
import re, colorsys, pathlib

PATH = pathlib.Path(__file__).resolve().parents[1] / 'public/css/app.css'

ROOT_OLD = """:root{
    color-scheme: light;
    --bg:#F7F4EE; --bg-2:#F1ECE3; --card:#FFFFFF;
    --ink:#22201E; --sub:#6B6459; --faint:#8A8275;
    --line:rgba(34,32,30,.09); --line-strong:rgba(34,32,30,.16);
    --bronze:#22201E; --bronze-soft:#F5F1E8; --bronze-ink:#1D1B19;
    --sage:#AE8B57; --sage-soft:#F4EBDC;
    --danger:#C0392F; --danger-soft:#FBEEEB;
    --sun:#C8382F; --sat:#3A6FA8;
    --on-strong:#FFFFFF;
    --glass:rgba(247,244,238,.88);
    --toast-bg:#22201E; --toast-ink:#F7F4EE; --toast-accent:#C9A46B;
    --shadow:0 1px 2px rgba(33,31,29,.03), 0 10px 28px -14px rgba(33,31,29,.14);
    --shadow-lift:0 18px 44px -20px rgba(33,31,29,.24), 0 2px 6px rgba(33,31,29,.05);
    --r:20px; --r-sm:14px;
  }"""
ROOT_NEW = """:root{
    color-scheme: light;
    /* v40.44 — 쿨 뉴트럴 팔레트(자재 시안): 배경 #F6F7F9 · 카드 #FFF · 슬레이트 글자 · 포인트 블루 */
    --bg:#F6F7F9; --bg-2:#F2F4F7; --card:#FFFFFF;
    --ink:#181C24; --sub:#6B7280; --faint:#9CA3AF;
    --line:rgba(24,28,36,.09); --line-strong:rgba(24,28,36,.16);
    --bronze:#1E293B; --bronze-soft:#F2F4F7; --bronze-ink:#20242B;
    --sage:#3978C8; --sage-soft:#EAF2FC;
    --danger:#D9534F; --danger-soft:#FBEBEA;
    --sun:#D9534F; --sat:#3978C8;
    --on-strong:#FFFFFF;
    --glass:rgba(246,247,249,.88);
    --toast-bg:#1E293B; --toast-ink:#F6F7F9; --toast-accent:#3978C8;
    --shadow:0 1px 2px rgba(24,28,36,.03), 0 10px 28px -14px rgba(24,28,36,.14);
    --shadow-lift:0 18px 44px -20px rgba(24,28,36,.24), 0 2px 6px rgba(24,28,36,.05);
    --r:16px; --r-sm:12px;
    /* v40.44 — 글씨 느낌 통일(PC·모바일 공통) */
    --font-sans:"Pretendard Variable",Pretendard,-apple-system,BlinkMacSystemFont,"Apple SD Gothic Neo","Malgun Gothic","Segoe UI",Roboto,sans-serif;
    --ls:-.015em; --w-title:700; --w-label:600; --w-body:400;
  }"""
DARK_OLD = """      --bg:#141210; --bg-2:#1B1815; --card:#201D19;
      --ink:#EFEAE1; --sub:#A69D8F; --faint:#7C7468;
      --line:rgba(239,234,225,.10); --line-strong:rgba(239,234,225,.20);
      --bronze:#E6E0D6; --bronze-soft:#26221C; --bronze-ink:#D9C6A4;
      --sage:#C9A46B; --sage-soft:#2A2418;
      --danger:#E58A86; --danger-soft:#2A1D1C;
      --sun:#EF8F85; --sat:#8AA6CC;
      --on-strong:#181716;
      --glass:rgba(20,18,16,.90);
      --toast-bg:#EFEAE1; --toast-ink:#141210; --toast-accent:#C9A46B;"""
DARK_NEW = """      /* v40.44 — 다크 모드도 같은 쿨 슬레이트 계열 */
      --bg:#11151C; --bg-2:#171C25; --card:#1C222C;
      --ink:#E9EDF3; --sub:#A5AEBC; --faint:#7C8592;
      --line:rgba(233,237,243,.10); --line-strong:rgba(233,237,243,.20);
      --bronze:#E9EDF3; --bronze-soft:#232A35; --bronze-ink:#CFD8E6;
      --sage:#6BA2E8; --sage-soft:#1B2837;
      --danger:#E58A86; --danger-soft:#2C1D1E;
      --sun:#EF8F85; --sat:#8AA6CC;
      --on-strong:#11151C;
      --glass:rgba(17,21,28,.90);
      --toast-bg:#E9EDF3; --toast-ink:#11151C; --toast-accent:#6BA2E8;"""
BODY_OLD = """    font-family:Pretendard,-apple-system,BlinkMacSystemFont,"Apple SD Gothic Neo","Malgun Gothic","Segoe UI",Roboto,sans-serif;
    font-size:15px; line-height:1.5; letter-spacing:-.014em;
    font-feature-settings:"tnum" 1, "ss01" 1; -webkit-text-size-adjust:100%;
    -webkit-font-smoothing:antialiased; -webkit-tap-highlight-color:transparent;"""
BODY_NEW = """    font-family:var(--font-sans);
    font-size:15px; line-height:1.5; letter-spacing:var(--ls);
    font-feature-settings:"tnum" 1; -webkit-text-size-adjust:100%;
    -webkit-font-smoothing:antialiased; -moz-osx-font-smoothing:grayscale; text-rendering:optimizeLegibility;
    -webkit-tap-highlight-color:transparent;"""

PROTECTED = {
    '#d69a36', '#d9534f', '#39865a', '#3978c8', '#e6e9ed', '#eaf2fc', '#fbebea',
    '#fbf3e3', '#f6f7f9', '#f2f4f7', '#20242b', '#181c24', '#6b7280', '#9ca3af',
    '#1e293b', '#ffffff', '#f8f9fb', '#f4f6f9', '#eef1f5', '#e5e7eb', '#e8f4ec',
    '#fcfcfd', '#9a6a18',
}
D = {
    '#252422': '#20242B', '#22201e': '#181C24', '#1b1a19': '#181C24', '#181716': '#181C24',
    '#1c1b19': '#20242B', '#1c1b1a': '#20242B', '#201f1d': '#20242B', '#201e1c': '#20242B',
    '#23211f': '#20242B', '#1d1b19': '#20242B', '#1f1d1a': '#20242B', '#1a1917': '#20242B',
    '#1b1a18': '#20242B', '#33302b': '#20242B', '#2c2721': '#20242B', '#252220': '#20242B',
    '#6b6459': '#6B7280', '#8a8275': '#9CA3AF', '#3c3933': '#3A4150', '#34312c': '#3A4150',
    '#2f2c28': '#3A4150', '#36332e': '#333A44', '#383530': '#333A44', '#3e3a35': '#3A4150',
    '#3c3833': '#3A4150', '#3f3b35': '#525A66', '#393631': '#3A4150', '#3b3832': '#3A4150',
    '#3b372f': '#3A4150', '#2c2a26': '#2A303A', '#2d2a26': '#2A303A', '#2d2b27': '#2A303A',
    '#4a443b': '#525A66', '#4c4842': '#525A66', '#5e6269': '#5B6472', '#6e6a64': '#6B7280',
    '#6f6d68': '#6B7280', '#6f6c67': '#6B7280', '#98938b': '#8A94A3', '#8b8781': '#8A94A3',
    '#aba49a': '#9CA3AF', '#b7b1a8': '#9CA3AF', '#b7b0a6': '#9CA3AF', '#aeaaa3': '#9CA3AF',
    '#afaba4': '#9CA3AF', '#c9c1b4': '#9CA3AF', '#c9c4bc': '#9CA3AF', '#cecac3': '#9CA3AF',
    '#cfcbc5': '#B7BEC9', '#c6c3be': '#B7BEC9', '#c6c1ba': '#B7BEC9', '#c7c2ba': '#9CA3AF',
    '#f7f4ee': '#F6F7F9', '#f6f3ee': '#F6F7F9', '#faf7f1': '#F6F7F9', '#f9f8f4': '#F6F7F9',
    '#f1ece3': '#F2F4F7', '#f2efe9': '#F2F4F7', '#f3ede3': '#F2F4F7',
    '#f5f4f2': '#F4F6F9', '#f6f3ef': '#F4F6F9', '#f4f3f1': '#F4F6F9', '#f4f3f2': '#F4F6F9',
    '#f2f0ee': '#F2F4F7', '#f2f1f0': '#F2F4F7', '#f2f1ef': '#F2F4F7', '#f2f0ed': '#F2F4F7',
    '#f0efee': '#F2F4F7', '#f1f0ef': '#F2F4F7', '#ebeae8': '#F2F4F7', '#eae9e7': '#F2F4F7',
    '#e8e7e5': '#EEF1F5', '#e9e8e6': '#EEF1F5', '#efeae1': '#EEF1F5', '#ede7dc': '#EEF1F5',
    '#e8e6e2': '#EEF1F5', '#e8e5e0': '#EEF1F5', '#e5e2dd': '#EEF1F5', '#e3e1df': '#E5E7EB',
    '#e3e0db': '#E5E7EB', '#e7e5e1': '#EEF1F5', '#e9e3d8': '#E5E7EB', '#e5e6e7': '#EEF1F5',
    '#fbf6ec': '#F4F6F9', '#fbf3e7': '#F4F6F9', '#fbf3e5': '#F4F6F9', '#fbf5ea': '#F4F6F9',
    '#fbf4e8': '#F4F6F9', '#fbf6eb': '#F4F6F9', '#f5f5f6': '#F4F6F9', '#fafafa': '#F8F9FB',
    '#e2e0de': '#E5E7EB', '#e1dfdd': '#E5E7EB', '#dedbd7': '#E5E7EB', '#dcd9d4': '#E5E7EB',
    '#dad7d2': '#E5E7EB', '#dad6d1': '#E5E7EB', '#d7d3ce': '#E5E7EB', '#d8d4cf': '#E5E7EB',
    '#d9d6d1': '#E5E7EB', '#dbd8d4': '#E5E7EB', '#dfdcd7': '#E5E7EB', '#dbd9d5': '#E5E7EB',
    '#e2dccf': '#E5E7EB', '#e9e1d5': '#E5E7EB', '#e1ddd7': '#E5E7EB', '#ece8e1': '#E5E7EB',
    '#d5d1cc': '#E5E7EB', '#ded9d3': '#E5E7EB', '#e4e0da': '#E5E7EB',
    '#ae8b57': '#3978C8', '#c29d65': '#3978C8', '#c9a46b': '#3978C8', '#b4762a': '#3978C8',
    '#936022': '#2F6BBE', '#8c6b3c': '#2F6BBE', '#b8894a': '#3978C8',
    '#f5f1e8': '#EAF2FC', '#f4ebdc': '#EAF2FC', '#f1ece4': '#EAF2FC', '#efeade': '#EAF2FC',
    '#8a5a17': '#9A6A18', '#8a5a12': '#9A6A18', '#7a4a00': '#8A5A12', '#b45309': '#B4741F',
    '#fbf1df': '#FBF3E3', '#fff4e0': '#FBF3E3', '#fff0dc': '#FBF3E3', '#fbf0da': '#FBF3E3',
    '#a2452f': '#D9534F', '#c2372b': '#D9534F', '#c0312a': '#D9534F', '#be3f2c': '#D9534F',
    '#c0392f': '#D9534F', '#b91c1c': '#D9534F', '#a83a2a': '#D9534F', '#b4463e': '#D9534F',
    '#fbeeee': '#FBEBEA', '#fbe7e4': '#FBEBEA', '#f8e3da': '#FBEBEA', '#fdf0ee': '#FBEBEA',
    '#fbeeeb': '#FBEBEA', '#fbeae7': '#FBEBEA', '#fdecea': '#FBEBEA',
    '#277046': '#39865A', '#2f6b43': '#39865A', '#2c6b41': '#39865A', '#3f6b4f': '#39865A',
    '#e6f3ea': '#E8F4EC', '#e9f0e8': '#E8F4EC', '#e9f0e7': '#E8F4EC', '#eef7f0': '#E8F4EC',
}


def rgb_of(h):
    h = h.lstrip('#')
    if len(h) != 6:
        return None
    try:
        return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))
    except ValueError:
        return None


def fallback(hx):
    rgb = rgb_of(hx)
    if not rgb:
        return hx
    r, g, b = rgb
    h, l, s = colorsys.rgb_to_hls(r / 255, g / 255, b / 255)
    deg = h * 360
    chroma = max(rgb) - min(rgb)
    if chroma < 6:
        return hx
    if not (deg < 70 or deg > 335):
        return hx
    if s >= 0.25 and chroma >= 25:
        if 18 <= deg <= 65:
            if l >= 0.86:
                return '#EAF2FC'
            if l < 0.45:
                return '#2F6BBE'
            return '#3978C8'
        if deg < 18 or deg > 335:
            return '#FBEBEA' if l >= 0.86 else '#D9534F'
    if l >= 0.975:
        return '#FCFCFD'
    if l >= 0.945:
        return '#F8F9FB'
    if l >= 0.905:
        return '#F4F6F9'
    if l >= 0.85:
        return '#EEF1F5'
    if l >= 0.76:
        return '#E5E7EB'
    if l >= 0.68:
        return '#9CA3AF'
    if l >= 0.58:
        return '#8A94A3'
    if l >= 0.47:
        return '#6B7280'
    if l >= 0.38:
        return '#525A66'
    if l >= 0.28:
        return '#3F4650'
    if l >= 0.20:
        return '#333A44'
    if l >= 0.14:
        return '#2A303A'
    return '#20242B'


def cool(hx):
    key = hx.lower()
    if key in PROTECTED:
        return hx
    return D.get(key, fallback(key))


def main():
    src = PATH.read_text(encoding='utf-8')
    for old, new in ((ROOT_OLD, ROOT_NEW), (DARK_OLD, DARK_NEW), (BODY_OLD, BODY_NEW)):
        if old not in src:
            raise SystemExit('anchor not found: ' + old[:40])
        src = src.replace(old, new, 1)
    src = src.replace('font-family:Pretendard,-apple-system,BlinkMacSystemFont,"Apple SD Gothic Neo","Malgun Gothic","Segoe UI",Roboto,sans-serif;',
                      'font-family:var(--font-sans);')

    cache = {}

    def sub_hex(m):
        raw = m.group(0)
        key = raw.lower()
        if key not in cache:
            cache[key] = cool(key)
        return cache[key].upper() if raw.isupper() else cache[key]

    src = re.sub(r'#[0-9a-fA-F]{6}\b', sub_hex, src)

    def sub_rgba(m):
        r, g, b = int(m.group(1)), int(m.group(2)), int(m.group(3))
        alpha = m.group(4)
        if (r, g, b) in ((255, 255, 255), (0, 0, 0)):
            return m.group(0)
        new = cool('#%02x%02x%02x' % (r, g, b)).lstrip('#')
        nr, ng, nb = int(new[0:2], 16), int(new[2:4], 16), int(new[4:6], 16)
        head = 'rgba' if m.group(0).startswith('rgba') else 'rgb'
        return '%s(%d,%d,%d%s)' % (head, nr, ng, nb, (',' + alpha) if alpha else '')

    src = re.sub(r'rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*(?:,\s*([^)]*?))?\)', sub_rgba, src)
    PATH.write_text(src, encoding='utf-8')
    print('ok — changed hex:', sum(1 for k, v in cache.items() if k != v.lower()))


if __name__ == '__main__':
    main()
