#!/usr/bin/env python3
"""v40.68 경량 코드+DB ZIP — 대용량 자재 사진(public/data/*/ 하위 이미지)만 빼고
   코드·스크립트·테스트·도구·JSON/MD 자료를 담는다(v40.65 ZIP 과 같은 구성).

   python3 tools/make-code-db-zip.py [출력경로]
"""
import os
import sys
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = sys.argv[1] if len(sys.argv) > 1 else '/workspace/downloads/hhauz-schedule-v40.68-code-db.zip'

ROOT_FILES = ['.gitignore', 'README.md', 'brand.json', 'package-lock.json', 'package.json', 'vercel.json']
PUBLIC_FILES = ['admin.html', 'index.html', 'partner.html', 'robots.txt', 'manifest.json', 'sw.js']


def add(z, rel):
    p = os.path.join(ROOT, rel)
    if os.path.isfile(p):
        z.write(p, rel)
        return 1
    return 0


count = 0
size = 0
with zipfile.ZipFile(OUT, 'w', zipfile.ZIP_DEFLATED, compresslevel=9) as z:
    for f in ROOT_FILES:
        count += add(z, f)
    for sub, pats in [('scripts', ('.mjs', '.py', '.json')), ('api', ('.js',)), ('lib', ('.js',))]:
        for name in sorted(os.listdir(os.path.join(ROOT, sub))):
            if name.endswith(pats) and os.path.isfile(os.path.join(ROOT, sub, name)):
                count += add(z, sub + '/' + name)
    for name in sorted(os.listdir(os.path.join(ROOT, 'data'))):
        if os.path.isfile(os.path.join(ROOT, 'data', name)):
            count += add(z, 'data/' + name)
    for f in PUBLIC_FILES:
        count += add(z, 'public/' + f)
    for name in sorted(os.listdir(os.path.join(ROOT, 'public', 'data'))):
        if name.endswith('.json') and os.path.isfile(os.path.join(ROOT, 'public', 'data', name)):
            count += add(z, 'public/data/' + name)
    for sub, pats in [('public/css', ('.css',)), ('public/js', ('.js',))]:
        for name in sorted(os.listdir(os.path.join(ROOT, sub))):
            if name.endswith(pats) and os.path.isfile(os.path.join(ROOT, sub, name)):
                count += add(z, sub + '/' + name)
    for name in sorted(os.listdir(os.path.join(ROOT, 'tests'))):
        if name.endswith('.js'):
            count += add(z, 'tests/' + name)
    for name in sorted(os.listdir(os.path.join(ROOT, 'tests', 'helpers'))):
        if name.endswith(('.mjs', '.js')):
            count += add(z, 'tests/helpers/' + name)
    for name in sorted(os.listdir(os.path.join(ROOT, 'tools'))):
        if name.endswith(('.mjs', '.py')) and os.path.isfile(os.path.join(ROOT, 'tools', name)):
            count += add(z, 'tools/' + name)

size = os.path.getsize(OUT)
with zipfile.ZipFile(OUT) as z:
    raw = sum(i.file_size for i in z.infolist())
print(f'{OUT} · {count}개 파일 · 압축 {size/1024/1024:.1f}MB · 원본 {raw/1024/1024:.1f}MB')
