/* Service worker của Ogs OS (OGS-74 / UX-05).
 *
 * CHỈ lưu "khung app" công khai: trang "Không có kết nối" (offline.html), icon PWA và file JS / CSS đã băm tên của Next
 * (/_next/static — giống nhau với mọi tài khoản, không chứa dữ liệu). KHÔNG lưu trang HTML, dữ liệu RSC, /api hay file tải lên:
 * đó là dữ liệu theo quyền → lưu lại sẽ lộ giữa các tài khoản dùng chung máy.
 *
 * Mở trang khi mất mạng → hiện offline.html (nút "Thử lại"). Có bản mới → cache cũ bị xoá khi kích hoạt.
 */
const VERSION = "ogs-shell-v1";
const SHELL = ["/offline.html", "/pwa-192.png", "/pwa-512.png", "/pwa-maskable-512.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(VERSION)
      .then((cache) => cache.addAll(SHELL))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// Giữ tối đa chừng này file trong cache (mỗi lần phát hành có file JS / CSS mới — xoá bớt file cũ nhất).
const MAX_ENTRIES = 400;
function trim(cache) {
  return cache.keys().then((keys) => {
    if (keys.length <= MAX_ENTRIES) return;
    return Promise.all(keys.slice(0, keys.length - MAX_ENTRIES).filter((k) => !SHELL.includes(new URL(k.url).pathname)).map((k) => cache.delete(k)));
  });
}

function isShellAsset(url) {
  return url.pathname.startsWith("/_next/static/") || SHELL.includes(url.pathname);
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Trang: luôn lấy từ mạng (không lưu) — mất mạng thì trả trang "Không có kết nối".
  if (req.mode === "navigate") {
    event.respondWith(fetch(req).catch(() => caches.match("/offline.html").then((res) => res || Response.error())));
    return;
  }

  // File tĩnh đã băm tên: lấy từ cache trước, chưa có thì tải và lưu.
  if (isShellAsset(url)) {
    event.respondWith(
      caches.match(req).then(
        (hit) =>
          hit ||
          fetch(req).then((res) => {
            if (res.ok && res.type === "basic") {
              const copy = res.clone();
              caches.open(VERSION).then((cache) => cache.put(req, copy).then(() => trim(cache)));
            }
            return res;
          }),
      ),
    );
  }
  // Còn lại (API, dữ liệu trang, ảnh tải lên…): để trình duyệt tự xử lý, không lưu.
});
