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

v39.92 — 회사 고유값(회사명·로고 글자·슬로건·주소)은 저장소 맨 위 `brand.json` 한 곳에만 둔다.
이 스크립트가 그 값으로 다음을 만든다(직접 고치지 않는다):
  · public/js/brand.js   — 화면 코드가 읽는 `BRAND` 값
  · public/index.html    — <head> 제목·OG 메타, 본문 `data-brand="…"` 자리(시작 화면·상단 로고)
  · public/admin.html · public/partner.html — index.html 에서 파생(위와 같음)
  · public/manifest.json — 홈 화면에 추가할 때의 앱 이름

실행:  python3 scripts/make-admin.py           → 위 파일들을 다시 만듦
점검:  python3 scripts/make-admin.py --check   → 파일을 쓰지 않고, 어긋나 있으면 종료 코드 1
"""
import html
import json
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC = ROOT / "public" / "index.html"
BRAND_JSON = ROOT / "brand.json"
BRAND_JS = ROOT / "public" / "js" / "brand.js"
MANIFEST = ROOT / "public" / "manifest.json"

BRAND = {k: v for k, v in json.loads(BRAND_JSON.read_text(encoding="utf-8")).items() if not k.startswith("_")}
# v40.32 — 화면에 보이는 앱 이름(`오하우 앱`) 한 곳. 회사명 + 앱 이름으로 만든 값을 data-brand="app" 자리에 넣는다.
BRAND["app"] = f"{BRAND['name']} {BRAND['appName']}"
BASE_URL = BRAND["baseUrl"].rstrip("/")
# v40.31 — 카카오톡·메신저는 og:image 주소가 같으면 예전 그림을 계속 보여 준다.
# 카드 주소 뒤에 판 번호를 붙여, 그림을 다시 그릴 때 미리보기가 바로 바뀌게 한다.
CARD_V = "41.24"
APP = f"{BRAND['name']} {BRAND['appName']}"          # 오하우 현장공정표
# v40.78 — 대표님 #42376: 홈 화면(앱으로 설치)에 보이는 이름은 `O:HU`.
PWA_NAME = BRAND.get("pwaName") or BRAND["title"]
ADMIN_NAME = f"{BRAND['name']} {BRAND['adminName']}"  # 오하우 업무지원


def page(title, desc, site_name, og_title, og_desc, path, card, image_alt,
         tw_title, tw_desc, apple_title=None, login_title=None, app_name=None):
    """한 화면(client / admin / partner)의 head 값 묶음."""
    return {
        "title": title,
        "meta_name": {
            "description": desc,
            "twitter:title": tw_title,
            "twitter:description": tw_desc,
            "twitter:image": f"{BASE_URL}/{card}?v={CARD_V}",
            **({"apple-mobile-web-app-title": apple_title} if apple_title else {}),
            **({"application-name": app_name} if app_name else {}),
        },
        "meta_prop": {
            "og:site_name": site_name,
            "og:title": og_title,
            "og:description": og_desc,
            "og:url": f"{BASE_URL}{path}",
            "og:image": f"{BASE_URL}/{card}?v={CARD_V}",
            "og:image:secure_url": f"{BASE_URL}/{card}?v={CARD_V}",
            "og:image:alt": image_alt,
        },
        "login_title": login_title,
    }


CLIENT_DESC = "우리 집 공사 일정과 마감사진을 실시간으로 확인하세요."
CLIENT = page(
    title=BRAND["title"],
    desc=CLIENT_DESC,
    site_name=APP,
    og_title=APP,
    og_desc=CLIENT_DESC,
    path="/",
    card="og-card-client.png",
    image_alt=f"{APP} — 우리 집 공사 일정 · 마감사진 실시간 확인",
    tw_title=APP,
    tw_desc=CLIENT_DESC,
    apple_title=PWA_NAME,
    app_name=PWA_NAME,
)

ADMIN = page(
    title=f"{BRAND['title']} {BRAND['adminName']}",
    desc="전체 현장 일정 등록 · 수정 · 정산·계약서 관리 (관리자 전용)",
    site_name=ADMIN_NAME,
    og_title=ADMIN_NAME,
    og_desc="전체 현장 일정 등록 · 수정 · 정산·계약서 관리 (관리자 전용)",
    path="/admin",
    card="og-card-admin.png",
    image_alt=f"{ADMIN_NAME} — 전체 현장 일정 등록 · 수정 · 마감사진 관리",
    tw_title=ADMIN_NAME,
    tw_desc="전체 현장 일정 등록 · 수정 · 정산·계약서 관리 (관리자 전용)",
    login_title=ADMIN_NAME,
)

PARTNER = page(
    title=f"{BRAND['title']} (시공자용)",
    desc="현장 일정 · 작업지시서 · 마감사진 · 하자 처리 (시공자용)",
    site_name=f"{APP} (시공자용)",
    og_title=f"{APP} (시공자용)",
    og_desc="현장 일정 · 작업지시서 · 마감사진을 확인하고, 마감사진 업로드·하자 처리 완료까지 (시공자용)",
    path="/partner",
    card="og-card-partner.png",
    image_alt=f"{APP} — 시공자용 — 현장 일정 · 작업지시서 · 사진",
    tw_title=f"{APP} (시공자용)",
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


def apply_body(text):
    """본문의 data-brand="키" 자리(시작 화면·상단 로고)에 brand.json 값을 넣는다."""
    out = text
    for key in ("mark", "name", "slogan", "tagline", "category", "app"):
        pat = r'(<(\w+)\b[^>]*\bdata-brand="' + key + r'"[^>]*>)[^<]*(</\2>)'
        val = html.escape(BRAND[key], quote=False)
        out, n = re.subn(pat, lambda m: m.group(1) + val + m.group(3), out)
        if n == 0:
            raise MissingTag(f'data-brand="{key}"')
    out = _sub_once(r'(<div id="hhauzSplash" aria-label=")[^"]*( 시작 화면")',
                    lambda m: m.group(1) + html.escape(BRAND["mark"], quote=True) + m.group(2),
                    out, 'hhauzSplash aria-label')
    return out


def brand_js():
    body = json.dumps(BRAND, ensure_ascii=False, indent=2)
    return ("/* 자동 생성 — 직접 고치지 마세요. brand.json 을 고친 뒤 python3 scripts/make-admin.py */\n"
            "var BRAND = " + body + ";\n"
            "BRAND.app = BRAND.name + ' ' + BRAND.appName;\n"
            "BRAND.admin = BRAND.name + ' ' + BRAND.adminName;\n"
            "BRAND.host = BRAND.baseUrl.replace(/^https?:\\/\\//, '').replace(/\\/+$/, '');\n")


def manifest_json():
    data = json.loads(MANIFEST.read_text(encoding="utf-8"))
    data["name"] = PWA_NAME
    data["short_name"] = PWA_NAME
    data["description"] = f"{BRAND['name']} 실시간 현장별 공사 공정표 및 마감사진 관리"
    # v40.40 — 아이콘 주소에 판 번호를 붙여, 홈 화면 설치·업데이트 때 새 아이콘을 받게 한다.
    for icon in data.get("icons", []):
        if isinstance(icon, dict) and isinstance(icon.get("src"), str):
            icon["src"] = icon["src"].split("?")[0] + f"?v={CARD_V}"
    return json.dumps(data, ensure_ascii=False, indent=2) + "\n"


def main(argv):
    check = "--check" in argv
    try:
        index = render(apply_body(SRC.read_text(encoding="utf-8")), CLIENT)
        outputs = [(SRC, index), (BRAND_JS, brand_js()), (MANIFEST, manifest_json())]
        for name, spec in TARGETS:
            outputs.append((ROOT / "public" / name, render(index, spec)))
    except MissingTag as e:
        print(f"index.html 에서 자리를 찾지 못했습니다: {e}", file=sys.stderr)
        return 1
    bad = 0
    for dst, out in outputs:
        rel = dst.relative_to(ROOT)
        if check:
            same = dst.exists() and dst.read_text(encoding="utf-8") == out
            print(("ok     " if same else "DIFFER ") + str(rel))
            bad += 0 if same else 1
        else:
            if not dst.exists() or dst.read_text(encoding="utf-8") != out:
                dst.write_text(out, encoding="utf-8")
                print(f"wrote {rel}")
            else:
                print(f"same  {rel}")
    if check and bad:
        print("어긋났습니다: python3 scripts/make-admin.py 를 실행해 다시 만드세요.", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
