#!/usr/bin/env python3
"""오하우 현장공정표 OG 카드(1200x630) 생성 스크립트.

브랜드 톤(v40.18): 웜 아이보리 바탕(#F7F4EE), 모카골드 포인트(#AE8B57), 딥차콜 글자(#22201E).
v40.31 — 링크 미리보기 그림을 다시 그렸다. 오른쪽의 민짜 아치 하나 대신
  종이 도면 같은 미세 그리드 · 이중 아치(문틀) · 바닥선 · 치수 눈금 · 모서리 표시를 겹쳐
  건축·인테리어 무드를 내고, 금색 포인트(짧은 선 + 작은 사각 점)를 두었다.
  관리자용·고객용(og-card.png · og-card-client.png)·시공자용 세 장을 모두 여기서 만든다.
실행: python3 scripts/make-og-card.py
결과: public/og-card.png, public/og-card-client.png, public/og-card-admin.png, public/og-card-partner.png
"""
import json
import math
import os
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
GOLD = (176, 141, 88)
DARK = (28, 26, 24)

FONT_REG = next((p for p in [
    "/usr/share/fonts/pickle-hwp/NotoSansCJKkr-Regular.otf",
    "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc",
    "/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc",
] if os.path.exists(p)), None)
FONT_SERIF = next((p for p in [
    "/usr/share/fonts/pickle-hwp/NotoSerifCJKkr-Regular.otf",
] if os.path.exists(p)), FONT_REG)


def font(size, serif=False):
    return ImageFont.truetype(FONT_SERIF if serif else FONT_REG, size)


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


def paper_grain(img, seed=7, amount=26000, spread=3):
    """아주 옅은 종이 질감."""
    random.seed(seed)
    px = img.load()
    for _ in range(amount):
        x = random.randrange(W)
        y = random.randrange(H)
        r, g, b = px[x, y]
        n = random.choice(tuple(range(-spread, 0)) + tuple(range(1, spread + 1)))
        px[x, y] = (max(0, min(255, r + n)), max(0, min(255, g + n)), max(0, min(255, b + n)))


def soft_glow(img, cx, cy, rx, ry, color, alpha=0.10, steps=26):
    """아치 뒤에 깔리는 아주 옅은 모카골드 빛무리(위에서 아래로 옅어짐)."""
    overlay = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    od = ImageDraw.Draw(overlay)
    for i in range(steps, 0, -1):
        k = i / steps
        a = int(255 * alpha * (1 - k) ** 1.4)
        if a <= 0:
            continue
        od.ellipse([cx - rx * k, cy - ry * k, cx + rx * k, cy + ry * k], fill=color + (a,))
    img.paste(Image.alpha_composite(img.convert("RGBA"), overlay).convert("RGB"), (0, 0))


def blueprint_grid(d, box, step, color, major_every=0, major_color=None):
    """도면 같은 미세 그리드 — 상자 안에만 긋는다."""
    x0, y0, x1, y1 = box
    n = 0
    x = x0
    while x <= x1 + 0.5:
        c = major_color if (major_every and n % major_every == 0 and major_color) else color
        d.line([(x, y0), (x, y1)], fill=c, width=1)
        x += step
        n += 1
    n = 0
    y = y0
    while y <= y1 + 0.5:
        c = major_color if (major_every and n % major_every == 0 and major_color) else color
        d.line([(x0, y), (x1, y)], fill=c, width=1)
        y += step
        n += 1


def arch(d, cx, base_y, width, height, color, w=3):
    """브랜드 아이콘의 아치/하우스 라인 심볼."""
    r = width / 2.0
    top_y = base_y - height + r
    d.arc([cx - r, top_y - r, cx + r, top_y + r], 180, 360, fill=color, width=w)
    d.line([(cx - r, top_y), (cx - r, base_y)], fill=color, width=w)
    d.line([(cx + r, top_y), (cx + r, base_y)], fill=color, width=w)


def dashed_v(d, x, y0, y1, color, dash=7, gap=7, w=1):
    y = y0
    while y < y1:
        d.line([(x, y), (x, min(y + dash, y1))], fill=color, width=w)
        y += dash + gap


def tick_row(d, x0, x1, y, color, step=64, h=6):
    x = x0
    while x <= x1 + 0.5:
        d.line([(x, y), (x, y + h)], fill=color, width=1)
        x += step


def frame(d, box, color, w=1, corner=18, corner_color=None):
    """포스터 같은 얇은 액자 + 모서리 표시."""
    x0, y0, x1, y1 = box
    d.rectangle([x0, y0, x1, y1], outline=color, width=w)
    cc = corner_color or color
    for (cx, cy, dx, dy) in ((x0, y0, 1, 1), (x1, y0, -1, 1), (x0, y1, 1, -1), (x1, y1, -1, -1)):
        d.line([(cx, cy), (cx + dx * corner, cy)], fill=cc, width=2)
        d.line([(cx, cy), (cx, cy + dy * corner)], fill=cc, width=2)


def floor_tint(img, box, base_y, color, alpha=0.10, steps=18):
    """바닥선 아래를 아주 옅게 깔아 아치가 서 있는 느낌을 준다."""
    x0, y0, x1, y1 = box
    overlay = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    od = ImageDraw.Draw(overlay)
    span = max(1.0, y1 - base_y)
    for i in range(steps):
        y = base_y + span * i / steps
        a = int(255 * alpha * (1 - i / steps) ** 0.7)
        if a > 0:
            od.rectangle([x0 + 1, y, x1 - 1, y + span / steps + 1], fill=color + (a,))
    img.paste(Image.alpha_composite(img.convert("RGBA"), overlay).convert("RGB"), (0, 0))


def draw_scene(d, box, palette, img=None):
    """오른쪽 그림 — 액자 안 도면 그리드 + 이중 아치(문틀) + 바닥선 + 치수 눈금."""
    grid, grid_major, line_soft, line_mid, line_strong, accent = palette
    x0, y0, x1, y1 = box
    blueprint_grid(d, box, 32, grid, 4, grid_major)
    cx = (x0 + x1) / 2 - 6
    base_y = y1 - 62
    if img is not None:
        floor_tint(img, box, base_y, (174, 139, 87), 0.13)
        d = ImageDraw.Draw(img)
    # 액자 — 바깥 테두리와 안쪽 매트(8px 들어간 얇은 선)
    frame(d, box, line_soft, 1, 20, line_mid)
    d.rectangle([x0 + 8, y0 + 8, x1 - 8, y1 - 8], outline=grid_major, width=1)
    # 바닥선 — 액자 밖까지 조금 나간다(도면의 기준선처럼)
    d.line([(x0 - 24, base_y), (x1 + 24, base_y)], fill=line_mid, width=2)
    # 이중 아치(문틀)
    arch(d, cx, base_y, 292, 300, line_soft, 2)
    arch(d, cx, base_y, 218, 244, line_mid, 2)
    # 문틀 가운데 세로 점선
    dashed_v(d, cx, base_y - 300, base_y, line_soft, 6, 9, 1)
    # 치수 눈금
    tick_row(d, x0 + 26, x1 - 26, base_y + 10, line_soft, 60, 6)
    # 금색 포인트 — 바닥선 왼쪽 끝 짧은 선 + 작은 사각 점
    d.line([(x0 + 26, base_y - 26), (x0 + 26, base_y)], fill=accent, width=3)
    d.rectangle([x0 + 22, base_y - 46, x0 + 30, base_y - 38], fill=accent)
    # 액자 안 우측 상단 — 얇은 라벨 눈금
    d.line([(x1 - 82, y0 + 24), (x1 - 24, y0 + 24)], fill=line_mid, width=1)
    d.line([(x1 - 24, y0 + 24), (x1 - 24, y0 + 82)], fill=line_mid, width=1)
    d.line([(x1 - 82, y0 + 24), (x1 - 82, y0 + 56)], fill=line_strong, width=1)


def footer(d, left, right_text, line_color, url_color, mark_color, path_txt, rule_w=1008):
    d.line([(left, 512), (left + rule_w, 512)], fill=line_color, width=1)
    text(d, (left, 540), path_txt, font(21), url_color, spacing=1.2)
    tw = d.textlength(right_text, font=font(18))
    text(d, (left + 1008 - tw - len(right_text) * 1.1, 542), right_text, font(18), mark_color, spacing=2.2)


def make_partner_card(out_path):
    """시공자용 — 어두운 스튜디오 톤 + 금색 도면, 상단 `협력업체용` 배지."""
    img = Image.new("RGB", (W, H), DARK)
    d = ImageDraw.Draw(img)
    paper_grain(img, seed=11, amount=24000, spread=2)

    dark_grid = (36, 33, 29)
    dark_grid_major = (44, 40, 35)
    line_soft = (86, 70, 46)
    line_mid = (146, 116, 74)
    accent = (198, 160, 104)
    box = (700, 96, 1112, 496)
    draw_scene(d, box, (dark_grid, dark_grid_major, line_soft, line_mid, (170, 138, 92), accent), img)

    left = 96
    w_brand = text(d, (left, 132), B_NAME, font(30), (216, 196, 166), spacing=9)

    bx = left + w_brand + 14
    by = 128
    label = "협력업체용"
    bw, bh = 190, 46
    tw_b = d.textlength(label, font=font(24))
    d.rounded_rectangle([bx, by, bx + bw, by + bh], radius=23, fill=BRONZE)
    text(d, (bx + (bw - tw_b) / 2, by + 5), label, font(24), (255, 255, 255), stroke=1)

    text(d, (left - 3, 186), B_APPNAME, font(100), CREAM, stroke=2, spacing=-1)

    d.line([(left, 336), (left + 64, 336)], fill=accent, width=3)
    d.rectangle([left + 76, 334, left + 84, 342], fill=accent)
    text(d, (left, 372), "현장 일정 · 작업지시서 · 마감사진", font(34), (186, 174, 158), spacing=-0.5)

    footer(d, left, f"{B_MARK}  ·  PARTNER", (56, 48, 40), (146, 136, 122), (216, 196, 166),
           f"{B_HOST}/partner", rule_w=572)

    img.save(out_path, "PNG", optimize=True)
    print("saved", out_path, img.size)


def make_card(out_path, is_admin=False):
    img = Image.new("RGB", (W, H), CREAM)
    d = ImageDraw.Draw(img)
    paper_grain(img, seed=7)

    box = (700, 96, 1112, 496)
    soft_glow(img, 904, 400, 240, 250, BRONZE, alpha=0.18)
    d = ImageDraw.Draw(img)
    draw_scene(d, box, ((238, 231, 219), (228, 218, 201), (216, 202, 180), (190, 170, 140), (212, 196, 170), GOLD), img)
    # 액자 안쪽만 남기고 바깥 그리드가 보이지 않게 — draw_scene 이 상자 안에만 그린다.

    left = 96
    w_brand = text(d, (left, 132), B_NAME, font(30), BRONZE, stroke=0, spacing=9)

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

    # 금색 구분선 + 작은 사각 점
    d.line([(left, 336), (left + 64, 336)], fill=GOLD, width=3)
    d.rectangle([left + 76, 334, left + 83, 341], fill=GOLD)

    if is_admin:
        text(d, (left, 366), "전체 현장 일정 등록 · 수정 · 마감사진 관리", font(32), SUB, spacing=-0.5)
        text(d, (left, 414), "정산 · 계약서 · 자재 라이브러리 · 현장 공유", font(28), FAINT, spacing=-0.3)
    else:
        text(d, (left, 372), "우리 집 공사 일정 · 마감사진 실시간 확인", font(34), SUB, stroke=0, spacing=-0.5)

    footer(d, left, f"{B_MARK}  ·  ADMIN" if is_admin else f"{B_MARK}  ·  INTERIOR",
           (237, 231, 220), FAINT, BRONZE, f"{B_HOST}/admin" if is_admin else B_HOST, rule_w=572)

    img.save(out_path, "PNG", optimize=True)
    print("saved", out_path, img.size)


def main():
    make_card("public/og-card.png", is_admin=False)
    make_card("public/og-card-client.png", is_admin=False)
    make_card("public/og-card-admin.png", is_admin=True)
    make_partner_card("public/og-card-partner.png")


if __name__ == "__main__":
    main()
