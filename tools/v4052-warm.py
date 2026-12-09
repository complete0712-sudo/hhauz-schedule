#!/usr/bin/env python3
"""v40.52 — 쿨 그레이/블루 팔레트를 웜 아이보리·타우프 브라운으로 옮긴다.

색을 그대로 손으로 바꾸면 300가지가 넘어 빠뜨리므로, Lab(밝기 L·채도 C·색상 h)에서
  · 무채색(회색)  → 같은 밝기의 웜 뉴트럴 (a≈+2, b≈+6)
  · 파랑·남색    → 웜 브라운 (h 45, 채도 낮춤)
  · 초록        → 차분한 세이지 (h 145, 채도 낮춤)
  · 빨강        → 차분한 테라코타 (h 32)
  · 주황·노랑    → 그대로
로 옮긴다. 흰색(#FFF)과 순수 검정은 건드리지 않는다.
"""
import re, sys, math

def srgb_to_lin(c):
    c = c / 255.0
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4

def lin_to_srgb(c):
    c = max(0.0, min(1.0, c))
    v = c * 12.92 if c <= 0.0031308 else 1.055 * (c ** (1 / 2.4)) - 0.055
    return int(round(max(0, min(255, v * 255))))

def rgb_to_lab(r, g, b):
    rl, gl, bl = srgb_to_lin(r), srgb_to_lin(g), srgb_to_lin(b)
    x = rl * 0.4124 + gl * 0.3576 + bl * 0.1805
    y = rl * 0.2126 + gl * 0.7152 + bl * 0.0722
    z = rl * 0.0193 + gl * 0.1192 + bl * 0.9505
    xn, yn, zn = 0.95047, 1.0, 1.08883
    def f(t):
        return t ** (1 / 3) if t > 0.008856 else (7.787 * t + 16 / 116)
    fx, fy, fz = f(x / xn), f(y / yn), f(z / zn)
    return (116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz))

def lab_to_rgb(L, a, b):
    fy = (L + 16) / 116
    fx = fy + a / 500
    fz = fy - b / 200
    def finv(t):
        return t ** 3 if t ** 3 > 0.008856 else (t - 16 / 116) / 7.787
    x = 0.95047 * finv(fx)
    y = 1.0 * finv(fy)
    z = 1.08883 * finv(fz)
    rl = x * 3.2406 + y * -1.5372 + z * -0.4986
    gl = x * -0.9689 + y * 1.8758 + z * 0.0415
    bl = x * 0.0557 + y * -0.2040 + z * 1.0570
    return (lin_to_srgb(rl), lin_to_srgb(gl), lin_to_srgb(bl))

def lab_to_lch(L, a, b):
    C = math.hypot(a, b)
    h = math.degrees(math.atan2(b, a)) % 360
    return L, C, h

def lch_to_lab(L, C, h):
    r = math.radians(h)
    return L, C * math.cos(r), C * math.sin(r)

def to_hex(rgb):
    return '#%02X%02X%02X' % rgb

def warm(hexstr):
    h6 = hexstr.lstrip('#')
    if len(h6) == 3:
        h6 = ''.join(c * 2 for c in h6)
    r, g, b = int(h6[0:2], 16), int(h6[2:4], 16), int(h6[4:6], 16)
    if (r, g, b) in ((255, 255, 255), (0, 0, 0)):
        return hexstr.upper()
    L, a, bb = rgb_to_lab(r, g, b)
    L, C, h = lab_to_lch(L, a, bb)
    if 40 <= h <= 110:                         # 주황·노랑·살색은 그대로
        L2, a2, b2 = L, a, bb
    elif 110 <= h < 185 and C >= 2.5:          # 초록(연한 초록 포함) → 세이지
        nC = min(C, 26)
        L2, a2, b2 = lch_to_lab(L, nC, 150)
    elif h < 40 and C >= 3:                    # 빨강(연한 살구빛 포함) → 테라코타
        nC = min(C, 52)
        L2, a2, b2 = lch_to_lab(L, nC, 34)
    elif C < 6:                                # 무채색 → 웜 뉴트럴
        if L >= 94: nC, nh = 3.2, 86
        elif L >= 85: nC, nh = 6.0, 86
        elif L >= 40: nC, nh = 8.0, 80
        else: nC, nh = 5.5, 70
        L2, a2, b2 = lch_to_lab(L, nC, nh)
    elif 185 <= h <= 305:                      # 파랑·남색 → 웜 브라운
        nC = min(C, 20)
        L2, a2, b2 = lch_to_lab(L * 0.97, nC, 68)
    else:
        L2, a2, b2 = L, a, bb
    out = lab_to_rgb(L2, a2, b2)
    return to_hex(out).upper()

if __name__ == '__main__':
    for x in sys.argv[1:]:
        print(x, '->', warm(x))
