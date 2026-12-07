#!/usr/bin/env python3
"""public/admin.html · public/partner.html 생성 스크립트 — public/index.html에서 파생.

index.html(고객 링크 + ?edit=1), admin.html(/admin), partner.html(/partner)은
같은 코드 베이스다. 화면 코드는 `public/js/app-*.js`, 스타일은 `public/css/app.css` 로
빠져 있고 세 파일이 그것을 그대로 함께 쓴다. 따라서 이 스크립트가 바꾸는 것은
<head>의 제목·OG/Twitter 메타태그뿐이다. (관리자 로그인 창은 app-events.js 가
경로(/admin)로 판단해 띄우므로 페이지별 코드 치환이 필요 없다.)
시공자용 화면은 같은 HTML을 /partner?site=…&k=… 로 열고, 화면 안에서
PARTNER_MODE 로 보기 전용 UI만 그린다.

이 스크립트로만 두 파일을 만들어 index.html과 어긋나지 않게 한다.

실행: python3 scripts/make-admin.py
결과: public/admin.html, public/partner.html
"""
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC = ROOT / "public" / "index.html"
BASE_URL = "https://hhauz-schedule.vercel.app"

ADMIN_REPLACEMENTS = [
    ('<h2 id="loginTitle">관리자 비밀번호</h2>', '<h2 id="loginTitle">오하우 업무지원</h2>'),
    ("<title>현장공정표 · 오하우</title>", "<title>오하우 업무지원</title>"),
    (
        '<meta name="description" content="우리 집 공사 일정과 마감사진을 실시간으로 확인하세요.">',
        '<meta name="description" content="전체 현장 일정 등록 · 수정 · 정산·계약서 관리 (관리자 전용)">',
    ),
    (
        '<meta property="og:site_name" content="오하우 현장공정표">',
        '<meta property="og:site_name" content="오하우 업무지원">',
    ),
    (
        '<meta property="og:title" content="오하우 현장공정표">',
        '<meta property="og:title" content="오하우 업무지원">',
    ),
    (
        '<meta property="og:description" content="우리 집 공사 일정과 마감사진을 실시간으로 확인하세요.">',
        '<meta property="og:description" content="전체 현장 일정 등록 · 수정 · 정산·계약서 관리 (관리자 전용)">',
    ),
    (
        '<meta property="og:url" content="https://hhauz-schedule.vercel.app/">',
        '<meta property="og:url" content="https://hhauz-schedule.vercel.app/admin">',
    ),
    (
        '<meta property="og:image" content="https://hhauz-schedule.vercel.app/og-card-client.png">',
        '<meta property="og:image" content="https://hhauz-schedule.vercel.app/og-card-admin.png">',
    ),
    (
        '<meta property="og:image:secure_url" content="https://hhauz-schedule.vercel.app/og-card-client.png">',
        '<meta property="og:image:secure_url" content="https://hhauz-schedule.vercel.app/og-card-admin.png">',
    ),
    (
        '<meta property="og:image:alt" content="오하우 현장공정표 — 우리 집 공사 일정 · 마감사진 실시간 확인">',
        '<meta property="og:image:alt" content="오하우 현장공정표 — 관리자용 — 전체 현장 일정 등록 · 수정 · 마감사진 관리">',
    ),
    (
        '<meta name="twitter:title" content="오하우 현장공정표">',
        '<meta name="twitter:title" content="오하우 업무지원">',
    ),
    (
        '<meta name="twitter:description" content="우리 집 공사 일정과 마감사진을 실시간으로 확인하세요.">',
        '<meta name="twitter:description" content="전체 현장 일정 등록 · 수정 · 정산·계약서 관리 (관리자 전용)">',
    ),
    (
        '<meta name="twitter:image" content="https://hhauz-schedule.vercel.app/og-card-client.png">',
        '<meta name="twitter:image" content="https://hhauz-schedule.vercel.app/og-card-admin.png">',
    ),
    (
        '<meta name="apple-mobile-web-app-title" content="현장공정표">',
        '<meta name="apple-mobile-web-app-title" content="오하우 업무지원">',
    ),
]

PARTNER_REPLACEMENTS = [
    ("<title>현장공정표 · 오하우</title>", "<title>현장공정표 (시공자용) · 오하우</title>"),
    (
        '<meta name="description" content="우리 집 공사 일정과 마감사진을 실시간으로 확인하세요.">',
        '<meta name="description" content="현장 일정 · 작업지시서 · 마감사진 · 하자 처리 (시공자용)">',
    ),
    (
        '<meta property="og:site_name" content="오하우 현장공정표">',
        '<meta property="og:site_name" content="오하우 현장공정표 (시공자용)">',
    ),
    (
        '<meta property="og:title" content="오하우 현장공정표">',
        '<meta property="og:title" content="오하우 현장공정표 (시공자용)">',
    ),
    (
        '<meta property="og:description" content="우리 집 공사 일정과 마감사진을 실시간으로 확인하세요.">',
        '<meta property="og:description" content="현장 일정 · 작업지시서 · 마감사진을 확인하고, 마감사진 업로드·하자 처리 완료까지 (시공자용)">',
    ),
    (
        '<meta property="og:url" content="https://hhauz-schedule.vercel.app/">',
        '<meta property="og:url" content="https://hhauz-schedule.vercel.app/partner">',
    ),
    (
        '<meta property="og:image" content="https://hhauz-schedule.vercel.app/og-card-client.png">',
        '<meta property="og:image" content="https://hhauz-schedule.vercel.app/og-card-partner.png">',
    ),
    (
        '<meta property="og:image:secure_url" content="https://hhauz-schedule.vercel.app/og-card-client.png">',
        '<meta property="og:image:secure_url" content="https://hhauz-schedule.vercel.app/og-card-partner.png">',
    ),
    (
        '<meta property="og:image:alt" content="오하우 현장공정표 — 우리 집 공사 일정 · 마감사진 실시간 확인">',
        '<meta property="og:image:alt" content="오하우 현장공정표 — 시공자용 — 현장 일정 · 작업지시서 · 사진">',
    ),
    (
        '<meta name="twitter:title" content="오하우 현장공정표">',
        '<meta name="twitter:title" content="오하우 현장공정표 (시공자용)">',
    ),
    (
        '<meta name="twitter:description" content="우리 집 공사 일정과 마감사진을 실시간으로 확인하세요.">',
        '<meta name="twitter:description" content="현장 일정 · 작업지시서 · 마감사진을 확인하고, 마감사진 업로드·하자 처리 완료까지 (시공자용)">',
    ),
    (
        '<meta name="twitter:image" content="https://hhauz-schedule.vercel.app/og-card-client.png">',
        '<meta name="twitter:image" content="https://hhauz-schedule.vercel.app/og-card-partner.png">',
    ),
    (
        '<meta name="apple-mobile-web-app-title" content="현장공정표">',
        '<meta name="apple-mobile-web-app-title" content="현장공정표(시공자용)">',
    ),
]


def build(dst: pathlib.Path, replacements) -> int:
    html = SRC.read_text(encoding="utf-8")
    out = html
    for old, new in replacements:
        if old not in out:
            print(f"missing source snippet: {old[:70]}", file=sys.stderr)
            return 1
        out = out.replace(old, new, 1)
    dst.write_text(out, encoding="utf-8")
    print(f"wrote {dst.relative_to(ROOT)} ({len(out.splitlines())} lines)")
    return 0


def main() -> int:
    for name, replacements in (("admin.html", ADMIN_REPLACEMENTS), ("partner.html", PARTNER_REPLACEMENTS)):
        code = build(ROOT / "public" / name, replacements)
        if code:
            return code
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
