#!/usr/bin/env python3
"""v40.52 — CSS 의 모든 색(#hex · rgb() · rgba())을 웜 팔레트로 옮긴다.

  python3 tools/v4052-warm-apply.py            # 적용(원본은 *.pre-v4052 로 백업)
  python3 tools/v4052-warm-apply.py --dry      # 바뀔 색만 보기
"""
import re, sys, os, shutil
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import importlib.util
spec = importlib.util.spec_from_file_location('w', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'v4052-warm.py'))
w = importlib.util.module_from_spec(spec); spec.loader.exec_module(w)

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
FILES = ['public/css/app.css', 'public/css/estimate.css', 'public/css/pc.css']
DRY = '--dry' in sys.argv

HEX = re.compile(r'#([0-9a-fA-F]{6})\b')
RGBA = re.compile(r'rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*(,[^)]*)?\)')

changed = 0
for rel in FILES:
    p = os.path.join(ROOT, rel)
    src = open(p, encoding='utf-8').read()
    out = []

    def hex_repl(m):
        return w.warm('#' + m.group(1))

    def rgba_repl(m):
        r, g, b = int(m.group(1)), int(m.group(2)), int(m.group(3))
        if (r, g, b) in ((255, 255, 255), (0, 0, 0)):
            return m.group(0)
        nr, ng, nb = [int(w.warm('#%02X%02X%02X' % (r, g, b))[i:i + 2], 16) for i in (1, 3, 5)]
        tail = m.group(4) or ''
        return 'rgba(%d,%d,%d%s)' % (nr, ng, nb, tail)

    lines = src.split('\n')
    for line in lines:
        if 'data:image/svg' in line:
            out.append(line)
            continue
        new = HEX.sub(hex_repl, line)
        new = RGBA.sub(rgba_repl, new)
        if new != line:
            changed += 1
        out.append(new)
    dst = '\n'.join(out)
    if DRY:
        continue
    bak = p + '.pre-v4052'
    if not os.path.exists(bak):
        shutil.copy2(p, bak)
    open(p, 'w', encoding='utf-8').write(dst)

print('changed lines:', changed)
