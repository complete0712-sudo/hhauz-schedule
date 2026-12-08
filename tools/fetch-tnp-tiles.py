#!/usr/bin/env python3
"""티앤피세라믹 458종 이미지 로컬 반입 (일시 사용 스크립트).

- public/data/materials-catalog.json 에서 brand == '티앤피세라믹' 항목의 image_url 을
  public/data/tnp-tile/{id}.{ext} 로 순차 다운로드 (요청 사이 0.2~0.5초, 동시 요청 없음)
- 유효 이미지 확인: 파일 크기 > 0, 매직 바이트(jpg/png/gif/webp)
- 이미 유효한 파일은 건너뜀(재실행 가능)
- --rewrite 로 카탈로그 image_url 을 /data/tnp-tile/... 로 교체
"""
import json
import os
import random
import re
import sys
import time
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CATALOG = os.path.join(ROOT, 'public', 'data', 'materials-catalog.json')
OUTDIR = os.path.join(ROOT, 'public', 'data', 'tnp-tile')

MAGIC = [
    (b'\xff\xd8\xff', 'jpg'),
    (b'\x89PNG\r\n\x1a\n', 'png'),
    (b'GIF87a', 'gif'),
    (b'GIF89a', 'gif'),
]


def sniff(path):
    with open(path, 'rb') as f:
        head = f.read(16)
    for sig, ext in MAGIC:
        if head.startswith(sig):
            return ext
    if head[:4] == b'RIFF' and head[8:12] == b'WEBP':
        return 'webp'
    return None


def valid(path):
    try:
        return os.path.getsize(path) > 0 and sniff(path) is not None
    except OSError:
        return False


def main():
    limit = None
    for a in sys.argv[1:]:
        if a.startswith('--limit='):
            limit = int(a.split('=', 1)[1])
    catalog = json.load(open(CATALOG, encoding='utf-8'))
    items = [x for x in catalog if x.get('brand') == '티앤피세라믹']
    os.makedirs(OUTDIR, exist_ok=True)

    done = 0
    fetched = 0
    failed = []
    for it in items:
        src_ext = os.path.splitext(it['image_url'].split('?')[0])[1].lower().lstrip('.') or 'jpg'
        target = os.path.join(OUTDIR, '%s.%s' % (it['id'], src_ext))
        if valid(target):
            done += 1
            continue
        if limit is not None and fetched >= limit:
            break
        req = urllib.request.Request(it['image_url'], headers={
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36',
            'Referer': 'http://www.tileplan.co.kr/',
            'Accept': 'image/avif,image/webp,image/*,*/*;q=0.8',
        })
        ok = False
        for attempt in range(2):
            try:
                with urllib.request.urlopen(req, timeout=25) as r:
                    data = r.read()
                if data:
                    tmp = target + '.part'
                    with open(tmp, 'wb') as f:
                        f.write(data)
                    if valid(tmp):
                        actual = sniff(tmp)
                        real_target = os.path.join(OUTDIR, '%s.%s' % (it['id'], actual))
                        os.replace(tmp, real_target)
                        if real_target != target:
                            print('EXT-FIX', it['id'], src_ext, '->', actual)
                        ok = True
                        break
                    else:
                        os.remove(tmp)
                        print('BAD-MAGIC', it['id'], it['image_url'])
            except Exception as e:  # noqa: BLE001
                print('ERR', it['id'], attempt, type(e).__name__, e)
                time.sleep(1.0)
        if ok:
            fetched += 1
            done += 1
        else:
            failed.append(it['id'])
        time.sleep(random.uniform(0.2, 0.5))

    print('PROGRESS done=%d fetched=%d failed=%d total=%d' % (done, fetched, len(failed), len(items)))
    if failed:
        print('FAILED_IDS', ' '.join(failed))


if __name__ == '__main__':
    main()
