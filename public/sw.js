/* 현장공정표 PWA service worker (network-first, API untouched) — v35
 *
 * v35 주의: 이 워커는 새 버전이 잡혀도 페이지를 자동으로 새로고침(reload)하지 않는다.
 * 새 워커가 바로 활성화(skipWaiting·clients.claim)되더라도 열려 있는 화면은 그대로 두고,
 * 다음에 페이지를 열 때 새 코드가 적용된다. 관리자 화면에서 글을 쓰던 중
 * 업데이트 때문에 입력이 날아가는 일을 막기 위한 규칙이라 함부로 reload 를 넣지 말 것.
 */
const CACHE = 'hhauz-schedule-v35';

self.addEventListener('install', (e) => {
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  if (url.pathname.startsWith('/api/')) return;

  /* 화면(HTML)은 항상 네트워크에서 먼저 받는다. 오프라인일 때만 마지막 사본을 쓴다. */
  e.respondWith(
    fetch(req, { cache: 'no-store' })
      .then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        return res;
      })
      .catch(() => caches.match(req))
  );
});
