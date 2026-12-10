#!/usr/bin/env python3
"""v40.78 — 휴대폰 홈 화면 앱 아이콘. 대표님 지시(#42376 · #42387):
  · 앱 이름은 `O:HU` (manifest name·short_name, apple-mobile-web-app-title)
  · 바탕은 웜 아이보리, 글자는 에스프레소, 콜론·밑줄은 모카골드 — 앱 화면과 같은 톤
  · `any` 아이콘(icon-192 · icon-512): 투명 바탕 위 **동그란 테두리** 안에 O:HU
  · `maskable` 아이콘(icon-maskable-192 · icon-maskable-512): 바탕을 꽉 채우고
    로고를 가운데 60~70% 안전 영역에 — 안드로이드가 원형으로 잘라도 글자가 남는다
  · apple-touch-icon(180): iOS는 투명을 검게 채우므로 **불투명** 바탕 유지
실행: python3 scripts/make-app-icon.py
"""
import json
import os
import pathlib

from PIL import Image, ImageDraw, ImageFont

ROOT = pathlib.Path(__file__).resolve().parent.parent
BRAND = json.loads((ROOT / "brand.json").read_text(encoding="utf-8"))
MARK = BRAND["mark"]                      # O:HU

TOP = (250, 247, 241)      # #FAF7F1
BOTTOM = (241, 236, 227)   # #F1ECE3
INK = (43, 35, 23)         # #2B2317 에스프레소
COLON = (169, 139, 110)    # #A98B6E 모카골드
BAR = (201, 176, 140)      # #C9B08C
RING = (226, 214, 196)     # #E2D6C4

FONTS = [
    "/usr/share/fonts/opentype/inter/Inter-Black.otf",
    "/usr/share/fonts/opentype/inter/Inter-ExtraBold.otf",
    "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
    "/usr/share/fonts/pickle-hwp/NotoSansCJKkr-Regular.otf",
]
FONT = next(p for p in FONTS if os.path.exists(p))


def cream(size, opacity=255):
    """위가 살짝 밝은 세로 그라데이션(＋ 버튼과 같은 두 색)."""
    img = Image.new("RGBA", (size, size))
    d = ImageDraw.Draw(img)
    for y in range(size):
        t = y / max(1, size - 1)
        col = tuple(round(TOP[i] + (BOTTOM[i] - TOP[i]) * t) for i in range(3)) + (opacity,)
        d.line([(0, y), (size, y)], fill=col)
    return img


def draw_mark(d, big, target_w, cy, colon=COLON):
    """O:HU 를 target_w 폭에 맞춰 가운데(cy)에 그린다. 콜론만 모카골드."""
    fs = int(big * 0.46)
    while True:
        f = ImageFont.truetype(FONT, fs)
        l, t, r, b = d.textbbox((0, 0), MARK, font=f)
        if r - l <= target_w or fs < 10:
            break
        fs -= 4
    f = ImageFont.truetype(FONT, fs)
    x = (big - (r - l)) / 2 - l
    y = cy - (t + b) / 2
    # 글자별로 색을 달리해 그린다(콜론만 모카골드).
    cx = x
    for ch in MARK:
        cl, ct, cr, cb = d.textbbox((cx, y), ch, font=f)
        d.text((cx, y), ch, font=f, fill=COLON if ch == ":" else INK)
        cx += cr - cl
    return fs


def underline(d, big, width, y, h):
    x0 = (big - width) / 2
    d.rounded_rectangle([x0, y, x0 + width, y + h], radius=h / 2, fill=BAR + (255,))


def icon_any(size):
    """투명 바탕 + 동그란 테두리(런처가 그대로 보여 줄 때 원으로 보이게)."""
    big = size * 4
    img = Image.new("RGBA", (big, big), (0, 0, 0, 0))
    disc = cream(big)
    mask = Image.new("L", (big, big), 0)
    ImageDraw.Draw(mask).ellipse([big * 0.02, big * 0.02, big * 0.98, big * 0.98], fill=255)
    img.paste(disc, (0, 0), mask)
    d = ImageDraw.Draw(img)
    ring = max(2, int(big * 0.018))
    d.ellipse([big * 0.02, big * 0.02, big * 0.98, big * 0.98], outline=RING + (255,), width=ring)
    draw_mark(d, big, big * 0.54, big * 0.495)
    underline(d, big, big * 0.20, big * 0.635, max(2, int(big * 0.012)))
    return img.resize((size, size), Image.LANCZOS)


def icon_opaque(size, mark_ratio, ring=False):
    """불투명 바탕(iOS·maskable). 안전 영역 안에 로고."""
    big = size * 4
    img = cream(big)
    d = ImageDraw.Draw(img)
    if ring:
        r = max(2, int(big * 0.014))
        d.ellipse([big * 0.06, big * 0.06, big * 0.94, big * 0.94], outline=RING + (255,), width=r)
    draw_mark(d, big, big * mark_ratio, big * 0.49)
    underline(d, big, big * mark_ratio * 0.36, big * 0.63, max(2, int(big * 0.011)))
    return img.convert("RGB").resize((size, size), Image.LANCZOS)


def main():
    out = ROOT / "public"
    icon_any(192).save(out / "icon-192.png", "PNG", optimize=True)
    icon_any(512).save(out / "icon-512.png", "PNG", optimize=True)
    icon_opaque(180, 0.56, ring=False).save(out / "apple-touch-icon.png", "PNG", optimize=True)
    icon_opaque(192, 0.46, ring=False).save(out / "icon-maskable-192.png", "PNG", optimize=True)
    icon_opaque(512, 0.46, ring=False).save(out / "icon-maskable-512.png", "PNG", optimize=True)
    for name in ("icon-192.png", "icon-512.png", "apple-touch-icon.png", "icon-maskable-192.png", "icon-maskable-512.png"):
        print("saved public/" + name)


if __name__ == "__main__":
    main()
