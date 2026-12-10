"""O:HU ComfyUI 문지기 (ohu_guard.py)

ComfyUI 에는 로그인이 없어서, 터널 주소만 알면 누구나 PC 의 GPU 를 쓰거나
ComfyUI-Manager 로 노드를 설치할 수 있다. 이 문지기는 터널과 ComfyUI 사이에 서서
비밀 키가 맞는 요청만, 렌더링에 필요한 길로만 들여보낸다.

키를 넣는 방법 (둘 중 하나)
  1) 주소 안에:  https://xxxx.trycloudflare.com/k/<키>/prompt   ← 앱 수정 없이 바로 사용
  2) 헤더로:     X-OHU-Key: <키>   또는   Authorization: Bearer <키>

파이썬 표준 라이브러리만 쓴다(설치할 것 없음). 웹소켓(/ws)도 그대로 통과한다.

실행
  python ohu_guard.py --init-key ohu_key.txt          키 파일이 없으면 만들고 키를 출력
  python ohu_guard.py --upstream 8188 --listen 8189 --key-file ohu_key.txt
"""
import argparse
import asyncio
import hmac
import os
import re
import secrets
import sys
import time

ALLOWED = (
    "prompt", "history", "view", "upload/image", "system_stats", "object_info",
    "queue", "interrupt", "ws", "embeddings", "features",
)
DROP_HEADERS = {
    "host", "connection", "keep-alive", "proxy-connection", "proxy-authorization",
    "x-ohu-key", "authorization", "origin", "referer", "upgrade",
}
MAX_HEAD = 64 * 1024
FAIL_LIMIT = 20          # 10분 동안 키 틀림 20번이면
FAIL_WINDOW = 600        # 그 IP 를 10분 차단
_fails = {}


def log(msg):
    print(time.strftime("%H:%M:%S"), msg, flush=True)


def init_key(path):
    if os.path.exists(path):
        key = open(path, encoding="utf-8").read().strip()
        if len(key) >= 16:
            return key
    key = secrets.token_urlsafe(18).replace("-", "x").replace("_", "y")
    with open(path, "w", encoding="utf-8") as f:
        f.write(key)
    return key


def blocked(ip):
    now = time.time()
    hits = [t for t in _fails.get(ip, []) if now - t < FAIL_WINDOW]
    _fails[ip] = hits
    return len(hits) >= FAIL_LIMIT


def note_fail(ip):
    _fails.setdefault(ip, []).append(time.time())


def path_allowed(path):
    p = path.lstrip("/")
    if p.startswith("api/"):
        p = p[4:]
    if ".." in p or "\\" in p or "%2e" in p.lower() or "%5c" in p.lower():
        return False
    return any(p == a or p.startswith(a + "/") for a in ALLOWED)


async def respond(writer, code, text):
    body = text.encode("utf-8")
    reason = {200: "OK", 400: "Bad Request", 401: "Unauthorized", 403: "Forbidden",
              429: "Too Many Requests", 502: "Bad Gateway"}.get(code, "Error")
    writer.write(
        f"HTTP/1.1 {code} {reason}\r\nContent-Type: text/plain; charset=utf-8\r\n"
        f"Content-Length: {len(body)}\r\nConnection: close\r\n\r\n".encode() + body)
    try:
        await writer.drain()
    finally:
        writer.close()


async def pipe(reader, writer):
    try:
        while True:
            data = await reader.read(65536)
            if not data:
                break
            writer.write(data)
            await writer.drain()
    except (ConnectionError, asyncio.CancelledError, OSError):
        pass
    finally:
        try:
            writer.close()
        except Exception:
            pass


def make_handler(key, upstream_port):
    key_b = key.encode()
    prefix = re.compile(r"^/k/([A-Za-z0-9]+)(/.*)?$")

    async def handle(creader, cwriter):
        peer = (cwriter.get_extra_info("peername") or ("?",))[0]
        try:
            head = await asyncio.wait_for(creader.readuntil(b"\r\n\r\n"), timeout=30)
        except Exception:
            cwriter.close()
            return
        if len(head) > MAX_HEAD:
            return await respond(cwriter, 400, "header too large")

        lines = head.decode("latin-1").split("\r\n")
        try:
            method, target, version = lines[0].split(" ", 2)
        except ValueError:
            return await respond(cwriter, 400, "bad request")
        headers = []
        for line in lines[1:]:
            if not line:
                continue
            name, _, value = line.partition(":")
            headers.append((name.strip(), value.strip()))
        hmap = {n.lower(): v for n, v in headers}
        ip = hmap.get("cf-connecting-ip", peer)

        if blocked(ip):
            return await respond(cwriter, 429, "too many wrong keys - wait 10 minutes")

        path, sep, query = target.partition("?")
        given = None
        m = prefix.match(path)
        if m:
            given, path = m.group(1), (m.group(2) or "/")
        elif "x-ohu-key" in hmap:
            given = hmap["x-ohu-key"]
        elif hmap.get("authorization", "").lower().startswith("bearer "):
            given = hmap["authorization"][7:].strip()

        if not given or not hmac.compare_digest(given.encode(), key_b):
            note_fail(ip)
            log(f"거절(키 없음/틀림) {ip} {method} {path}")
            return await respond(cwriter, 401, "O:HU key required")

        if path in ("/", ""):
            return await respond(cwriter, 200, "O:HU ComfyUI guard OK")
        if not path_allowed(path):
            log(f"차단(허용 안 된 길) {ip} {method} {path}")
            return await respond(cwriter, 403, "path not allowed")

        is_ws = hmap.get("upgrade", "").lower() == "websocket"
        out = [f"{method} {path}{sep}{query} {version}",
               f"Host: 127.0.0.1:{upstream_port}"]
        out += [f"{n}: {v}" for n, v in headers if n.lower() not in DROP_HEADERS]
        if is_ws:
            out += ["Upgrade: websocket", "Connection: Upgrade"]
        else:
            out.append("Connection: close")   # 요청 하나마다 연결을 닫아 검사를 건너뛸 수 없게
        try:
            ureader, uwriter = await asyncio.open_connection("127.0.0.1", upstream_port)
        except OSError:
            return await respond(cwriter, 502, "ComfyUI is not running")
        uwriter.write(("\r\n".join(out) + "\r\n\r\n").encode("latin-1"))
        await uwriter.drain()
        log(f"통과 {ip} {method} {path}")
        await asyncio.gather(pipe(creader, uwriter), pipe(ureader, cwriter))

    return handle


async def serve(key, upstream, listen):
    server = await asyncio.start_server(make_handler(key, upstream), "127.0.0.1", listen,
                                        limit=MAX_HEAD + 1024)
    log(f"O:HU 문지기 실행 중: 127.0.0.1:{listen} -> ComfyUI 127.0.0.1:{upstream}")
    log("이 창을 닫으면 렌더링이 멈춥니다.")
    async with server:
        await server.serve_forever()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--init-key")
    ap.add_argument("--key-file")
    ap.add_argument("--upstream", type=int, default=8188)
    ap.add_argument("--listen", type=int, default=8189)
    a = ap.parse_args()
    if a.init_key:
        print(init_key(a.init_key))
        return
    if not a.key_file:
        sys.exit("--key-file 이 필요합니다")
    key = init_key(a.key_file)
    try:
        asyncio.run(serve(key, a.upstream, a.listen))
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
