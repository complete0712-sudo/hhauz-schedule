#!/usr/bin/env python3
"""오하우 현장공정표 OG 카드(1200x630) 생성 스크립트.

브랜드 톤(v40.18): 웜 아이보리 바탕(#F7F4EE), 모카골드 포인트(#AE8B57), 얇은 선의 아치 심볼.
시공자용은 어두운 스튜디오 톤 + 브론즈 라인.
실행: python3 scripts/make-og-card.py
결과: public/og-card.png, public/og-card-admin.png, public/og-card-partner.png
"""
import json
import pathlib
import random

# v39.92 — 회사 이름·로고 글자·주소는 brand.json 에서 읽는다.
_BRAND = json.loads((pathlib.Path(__file__).resolve().parent.parent / "brand.json").read_text(encoding="utf-8"))
B_NAME = _BRAND["name"]
B_MARK = _BRAND["mark"]
B_ADMIN = f"{_BRAND['name']} {_BRAND['adminName']}"
B_APPNAME = _BRAND["appName"]
B_HOST = _BRAND["baseUrl"].split("://", 1)[-1].rstrip("/")

from PIL import Image, ImageDraw, ImageFont

W, H = 1200, 630
CREAM = (247, 244, 238)
INK = (34, 32, 30)
SUB = (107, 100, 89)
FAINT = (154, 145, 134)
BRONZE = (174, 139, 87)
DARK = (28, 26, 24)
BRONZE_LIGHT = (216, 196, 166)

import os
FONT_PATH = next((p for p in ["/usr/share/fonts/pickle-hwp/NotoSansCJKkr-Regular.otf", "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc", "/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc"] if os.path.exists(p)), None)


def font(size):
    return ImageFont.truetype(FONT_PATH, size)


def text(d, xy, s, f, fill, stroke=0, spacing=0):
    """글자 간격(spacing)과 외곽선 굵기(stroke)를 지원하는 텍스트 그리기."""
    x, y = xy
    if spacing == 0:
        d.text((x, y), s, font=f, fill=fill, stroke_width=stroke, stroke_fill=fill)
        return d.textlength(s, font=f)
    for ch in s:
        d.text((x, y), ch, font=f, fill=fill, stroke_width=stroke, stroke_fill=fill)
        x += d.textlength(ch, font=f) + spacing
    return x - xy[0]


def arch(d, cx, base_y, width, height, color, w=3):
    """브랜드 아이콘의 아치/하우스 라인 심볼."""
    r = width / 2.0
    top_y = base_y - height + r
    d.arc([cx - r, top_y - r, cx + r, top_y + r], 180, 360, fill=color, width=w)
    d.line([(cx - r, top_y), (cx - r, base_y)], fill=color, width=w)
    d.line([(cx + r, top_y), (cx + r, base_y)], fill=color, width=w)


def make_partner_card(out_path):
    """시공자용 — 어두운 스튜디오 톤, 상단 `협력업체용` 배지, 하단 OHAU! · PARTNER."""
    img = Image.new("RGB", (W, H), DARK)
    d = ImageDraw.Draw(img)

    # 아주 옅은 필름 그레인
    random.seed(11)
    px = img.load()
    for _ in range(24000):
        x = random.randrange(W)
        y = random.randrange(H)
        r, g, b = px[x, y]
        n = random.choice((-2, -1, 1, 2))
        px[x, y] = (max(0, min(255, r + n)), max(0, min(255, g + n)), max(0, min(255, b + n)))

    # 오른쪽 아래 큰 아치 라인(브론즈, 옅게)
    arch_color = (72, 56, 120)
    arch(d, 952, 500, 330, 420, arch_color, w=3)
    d.line([(742, 500), (1162, 500)], fill=arch_color, width=3)

    left = 96
    w_brand = text(d, (left, 132), B_NAME, font(30), BRONZE_LIGHT, spacing=9)

    # 상단 배지 — 협력업체용 (브론즈 채움)
    bx = left + w_brand + 14
    by = 128
    label = "협력업체용"
    bw = 186
    bh = 46
    tw_b = d.textlength(label, font=font(24))
    d.rounded_rectangle([bx, by, bx + bw, by + bh], radius=23, fill=BRONZE)
    text(d, (bx + (bw - tw_b) / 2, by + 5), label, font(24), (255, 255, 255), stroke=1)

    text(d, (left - 3, 186), B_APPNAME, font(104), CREAM, stroke=2, spacing=-1)

    d.line([(left, 336), (left + 64, 336)], fill=BRONZE_LIGHT, width=3)
    text(d, (left, 372), "현장 일정 · 작업지시서 · 현장사진", font(34), (156, 146, 132), spacing=-0.5)

    d.line([(left, 512), (left + 1008, 512)], fill=(56, 48, 90), width=1)
    text(d, (left, 540), f"{B_HOST}/partner", font(21), (146, 136, 122), spacing=1.2)
    right_txt = f"{B_MARK}  ·  PARTNER"
    tw = d.textlength(right_txt, font=font(18))
    text(d, (left + 1008 - tw - len(right_txt) * 1.1, 542), right_txt, font(18), BRONZE_LIGHT, spacing=2.2)

    img.save(out_path, "PNG", optimize=True)
    print("saved", out_path, img.size)


def make_card(out_path, is_admin=False):
    img = Image.new("RGB", (W, H), CREAM)
    d = ImageDraw.Draw(img)

    # 아주 옅은 종이 질감 (아이콘과 같은 톤)
    random.seed(7)
    px = img.load()
    for _ in range(26000):
        x = random.randrange(W)
        y = random.randrange(H)
        r, g, b = px[x, y]
        n = random.choice((-3, -2, -1, 1, 2, 3))
        px[x, y] = (max(0, min(255, r + n)), max(0, min(255, g + n)), max(0, min(255, b + n)))

    # 우측 브랜드 아치 심볼 (옅은 브론즈)
    arch_color = (226, 214, 194)
    arch(d, 930, 486, 300, 360, arch_color, w=3)
    d.line([(730, 486), (1130, 486)], fill=arch_color, width=3)

    # 좌측 텍스트 블록
    left = 96
    w_brand = text(d, (left, 132), B_NAME, font(30), BRONZE, stroke=0, spacing=9)

    # 배지 — 관리자용: 진한 브론즈 / 고객용: 아이보리 바탕 + 브론즈 테두리
    bx = left + w_brand + 14
    by = 128
    bw, bh = 148, 46
    label = "관리자용" if is_admin else "고객용"
    tw_b = d.textlength(label, font=font(24))
    if is_admin:
        d.rounded_rectangle([bx, by, bx + bw, by + bh], radius=23, fill=BRONZE)
        text(d, (bx + (bw - tw_b) / 2, by + 5), label, font(24), (255, 255, 255), stroke=1)
    else:
        d.rounded_rectangle([bx, by, bx + bw, by + bh], radius=23, fill=(245, 241, 232), outline=BRONZE, width=2)
        text(d, (bx + (bw - tw_b) / 2, by + 5), label, font(24), (140, 107, 60), stroke=1)

    title_txt = B_ADMIN if is_admin else B_APPNAME
    text(d, (left - 3, 186), title_txt, font(96 if is_admin else 104), INK, stroke=2, spacing=-1)

    # 얇은 브론즈 구분선
    d.line([(left, 336), (left + 64, 336)], fill=BRONZE, width=3)

    sub_txt = "전체 현장 일정 등록 · 수정 · 마감사진 관리" if is_admin else "우리 집 공사 일정 · 마감사진 실시간 확인"
    text(d, (left, 372), sub_txt, font(34), SUB, stroke=0, spacing=-0.5)

    # 하단 푸터
    d.line([(left, 512), (left + 1008, 512)], fill=(237, 231, 220), width=1)
    url_txt = f"{B_HOST}/admin" if is_admin else B_HOST
    text(d, (left, 540), url_txt, font(21), FAINT, spacing=1.2)
    right_txt = f"{B_MARK}  ·  ADMIN" if is_admin else f"{B_MARK}  ·  INTERIOR"
    tw = d.textlength(right_txt, font=font(18))
    text(d, (left + 1008 - tw - len(right_txt) * 1.1, 542), right_txt, font(18), BRONZE, spacing=2.2)

    img.save(out_path, "PNG", optimize=True)
    print("saved", out_path, img.size)


def main():
    make_card("public/og-card.png", is_admin=False)
    make_card("public/og-card-admin.png", is_admin=True)
    make_partner_card("public/og-card-partner.png")


if __name__ == "__main__":
    main()
