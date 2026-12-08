#!/usr/bin/env python3
"""v40.18 — 휴대폰 홈 화면 앱 아이콘(icon-192 · icon-512 · apple-touch-icon)을 만든다.
대표님 그림: 웜 아이보리(#F7F4EE) 바탕에 딥차콜 굵은 글자 `O:HU`(brand.json 의 mark).
글자는 아이콘 안전 영역(가운데 80%) 안에 들어가게 맞춘다. 실행: python3 scripts/make-app-icon.py
"""
import json
import os
import pathlib

from PIL import Image, ImageDraw, ImageFont

ROOT = pathlib.Path(__file__).resolve().parent.parent
MARK = json.loads((ROOT / "brand.json").read_text(encoding="utf-8"))["mark"]
TOP = (250, 247, 241)    # #FAF7F1
BOTTOM = (241, 236, 227)  # #F1ECE3
FONTS = ["/usr/share/fonts/opentype/inter/Inter-Black.otf", "/usr/share/fonts/opentype/inter/Inter-ExtraBold.otf",
         "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", "/usr/share/fonts/pickle-hwp/NotoSansCJKkr-Regular.otf"]
FONT = next(p for p in FONTS if os.path.exists(p))


def icon(size):
    big = size * 4  # 크게 그린 뒤 줄여서 글자 가장자리를 매끄럽게
    img = Image.new("RGB", (big, big), BOTTOM)
    d = ImageDraw.Draw(img)
    for y in range(big):  # 위가 살짝 밝은 세로 그라데이션(＋ 버튼과 같은 두 색)
        t = y / (big - 1)
        d.line([(0, y), (big, y)], fill=tuple(round(TOP[i] + (BOTTOM[i] - TOP[i]) * t) for i in range(3)))
    target = big * 0.62
    fs = int(big * 0.4)
    while True:
        f = ImageFont.truetype(FONT, fs)
        l, t, r, b = d.textbbox((0, 0), MARK, font=f)
        if r - l <= target or fs < 10:
            break
        fs -= 4
    x = (big - (r - l)) / 2 - l
    y = (big - (b - t)) / 2 - t
    d.text((x, y), MARK, font=f, fill=(34, 32, 30))
    return img.resize((size, size), Image.LANCZOS)


for name, size in (("icon-192.png", 192), ("icon-512.png", 512), ("apple-touch-icon.png", 180)):
    icon(size).save(ROOT / "public" / name, "PNG", optimize=True)
    print("saved public/" + name, size)
