#!/usr/bin/env python3
"""public/admin.html · public/partner.html 생성 스크립트 — public/index.html에서 파생.

index.html(고객 링크 + ?edit=1), admin.html(/admin), partner.html(/partner)은
같은 코드 베이스다. 화면 코드는 `public/js/app-*.js`, 스타일은 `public/css/app.css` 로
빠져 있고 세 파일이 그것을 그대로 함께 쓴다. 이 스크립트가 바꾸는 것은
<head>의 제목·설명·OG/Twitter 메타태그와 관리자 로그인 창 제목뿐이다.

v39.87 — 예전에는 '원문 문자열이 정확히 있어야' 바꿀 수 있어서, index.html 의 제목이
바뀌자(`현장공정표 · 오하우` → `오:하우!`) 스크립트가 통째로 실패했다.
이제는 태그의 **자리**(title · meta name/property)를 찾아 content 만 바꾼다.
index.html 의 문구가 바뀌어도 깨지지 않고, 태그가 아예 없을 때만 실패한다.

실행:  python3 scripts/make-admin.py           → public/admin.html, public/partner.html 다시 만듦
점검:  python3 scripts/make-admin.py --check   → 파일을 쓰지 않고, 어긋나 있으면 종료 코드 1
"""
import html
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC = ROOT / "public" / "index.html"
BASE_URL = "https://hhauz-schedule.vercel.app"


def page(title, desc, site_name, og_title, og_desc, path, card, image_alt,
         tw_title, tw_desc, apple_title=None, login_title=None):
    """한 화면(admin / partner)의 head 값 묶음."""
    return {
        "title": title,
        "meta_name": {
            "description": desc,
            "twitter:title": tw_title,
            "twitter:description": tw_desc,
            "twitter:image": f"{BASE_URL}/{card}",
            **({"apple-mobile-web-app-title": apple_title} if apple_title else {}),
        },
        "meta_prop": {
            "og:site_name": site_name,
            "og:title": og_title,
            "og:description": og_desc,
            "og:url": f"{BASE_URL}{path}",
            "og:image": f"{BASE_URL}/{card}",
            "og:image:secure_url": f"{BASE_URL}/{card}",
            "og:image:alt": image_alt,
        },
        "login_title": login_title,
    }


ADMIN = page(
    title="오:하우! 업무지원",
    desc="전체 현장 일정 등록 · 수정 · 정산·계약서 관리 (관리자 전용)",
    site_name="오하우 업무지원",
    og_title="오하우 업무지원",
    og_desc="전체 현장 일정 등록 · 수정 · 정산·계약서 관리 (관리자 전용)",
    path="/admin",
    card="og-card-admin.png",
    image_alt="오하우 현장공정표 — 관리자용 — 전체 현장 일정 등록 · 수정 · 마감사진 관리",
    tw_title="오하우 업무지원",
    tw_desc="전체 현장 일정 등록 · 수정 · 정산·계약서 관리 (관리자 전용)",
    login_title="오하우 업무지원",
)

PARTNER = page(
    title="오:하우! (시공자용)",
    desc="현장 일정 · 작업지시서 · 마감사진 · 하자 처리 (시공자용)",
    site_name="오하우 현장공정표 (시공자용)",
    og_title="오하우 현장공정표 (시공자용)",
    og_desc="현장 일정 · 작업지시서 · 마감사진을 확인하고, 마감사진 업로드·하자 처리 완료까지 (시공자용)",
    path="/partner",
    card="og-card-partner.png",
    image_alt="오하우 현장공정표 — 시공자용 — 현장 일정 · 작업지시서 · 사진",
    tw_title="오하우 현장공정표 (시공자용)",
    tw_desc="현장 일정 · 작업지시서 · 마감사진을 확인하고, 마감사진 업로드·하자 처리 완료까지 (시공자용)",
)

TARGETS = (("admin.html", ADMIN), ("partner.html", PARTNER))


class MissingTag(Exception):
    pass


def _sub_once(pattern, repl, text, label):
    new, n = re.subn(pattern, repl, text, count=1, flags=re.S)
    if n != 1:
        raise MissingTag(label)
    return new


def _meta(text, attr, key, value):
    """<meta {attr}="{key}" content="..."> 의 content 만 바꾼다(속성 순서 무관)."""
    k = re.escape(key)
    pat = (r'(<meta\b[^>]*?\b' + attr + r'="' + k + r'"[^>]*?\bcontent=")[^"]*(")')
    pat2 = (r'(<meta\b[^>]*?\bcontent=")[^"]*("[^>]*?\b' + attr + r'="' + k + r'")')
    safe = html.escape(value, quote=True).replace("&#x27;", "'")
    if re.search(pat, text, flags=re.S):
        return _sub_once(pat, lambda m: m.group(1) + safe + m.group(2), text, f'meta {attr}="{key}"')
    return _sub_once(pat2, lambda m: m.group(1) + safe + m.group(2), text, f'meta {attr}="{key}"')


def render(src_html, spec):
    out = _sub_once(r"(<title>)[^<]*(</title>)",
                    lambda m: m.group(1) + html.escape(spec["title"], quote=False) + m.group(2),
                    src_html, "<title>")
    for key, val in spec["meta_name"].items():
        out = _meta(out, "name", key, val)
    for key, val in spec["meta_prop"].items():
        out = _meta(out, "property", key, val)
    if spec.get("login_title"):
        out = _sub_once(r'(<h2 id="loginTitle">)[^<]*(</h2>)',
                        lambda m: m.group(1) + spec["login_title"] + m.group(2),
                        out, 'id="loginTitle"')
    return out


def main(argv):
    check = "--check" in argv
    src = SRC.read_text(encoding="utf-8")
    bad = 0
    for name, spec in TARGETS:
        dst = ROOT / "public" / name
        try:
            out = render(src, spec)
        except MissingTag as e:
            print(f"index.html 에서 태그를 찾지 못했습니다: {e}", file=sys.stderr)
            return 1
        if check:
            same = dst.exists() and dst.read_text(encoding="utf-8") == out
            print(("ok     " if same else "DIFFER ") + str(dst.relative_to(ROOT)))
            bad += 0 if same else 1
        else:
            dst.write_text(out, encoding="utf-8")
            print(f"wrote {dst.relative_to(ROOT)} ({len(out.splitlines())} lines)")
    if check and bad:
        print("어긋났습니다: python3 scripts/make-admin.py 를 실행해 다시 만드세요.", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
