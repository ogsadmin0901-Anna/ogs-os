/* Service worker của Ogs OS (OGS-74 / UX-05).
 *
 * CHỈ lưu "khung app" công khai: trang "Không có kết nối" (offline.html), icon PWA và file JS / CSS đã băm tên của Next
 * (/_next/static — giống nhau với mọi tài khoản, không chứa dữ liệu). KHÔNG lưu trang HTML, dữ liệu RSC, /api hay file tải lên:
 * đó là dữ liệu theo quyền → lưu lại sẽ lộ giữa các tài khoản dùng chung máy.
 *
 * Mở trang khi mất mạng → hiện offline.html (nút "Thử lại"). Có bản mới → cache cũ bị xoá khi kích hoạt.
 *
 * OGS-266: nhận thông báo đẩy Web Push (máy chủ: src/lib/push/web-push.ts — dữ liệu { title, body, url, tag, icon, renotify }) và mở đúng
 * trang khi bấm vào. Tab Ogs OS đang mở và đang xem → không hiện thêm (app tự báo bằng chuông / desktop-notify), trừ iPhone: Safari đòi
 * mỗi lần push phải hiện thông báo, không thì tự huỷ đăng ký.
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

// ---------- Thông báo đẩy (OGS-266) ----------

const PUSH_ICON = "/pwa-192.png";

/** Chỉ đường dẫn nội bộ ("/…", không phải "//host" hay "/\host"); còn lại → trang Thông báo. */
function safePath(value) {
  return typeof value === "string" && /^\/(?![/\\])/.test(value) ? value : "/notifications";
}

function isIosWorker() {
  const ua = (self.navigator && self.navigator.userAgent) || "";
  return /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && /Mobile\//.test(ua));
}

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: event.data ? event.data.text() : "" };
  }
  const title = typeof data.title === "string" && data.title ? data.title : "Ogs OS";
  const tag = typeof data.tag === "string" && data.tag ? data.tag : undefined;
  const options = {
    body: typeof data.body === "string" ? data.body : "",
    icon: typeof data.icon === "string" && data.icon.startsWith("/") ? data.icon : PUSH_ICON,
    badge: PUSH_ICON,
    tag,
    renotify: Boolean(tag && data.renotify),
    data: { url: safePath(data.url) },
  };
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      const watching = list.some((c) => c.visibilityState === "visible" && c.focused);
      if (watching && !isIosWorker()) return undefined;
      return self.registration.showNotification(title, options);
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL(safePath(event.notification.data && event.notification.data.url), self.location.origin).href;
  event.waitUntil(
    (async () => {
      const list = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const client of list) {
        if (new URL(client.url).origin !== self.location.origin) continue;
        try {
          const navigated = "navigate" in client ? await client.navigate(target) : null;
          await (navigated || client).focus();
          return;
        } catch {
          // Tab chưa do service worker quản lý → không điều hướng được, mở cửa sổ mới bên dưới.
        }
      }
      if (self.clients.openWindow) await self.clients.openWindow(target);
    })(),
  );
});
