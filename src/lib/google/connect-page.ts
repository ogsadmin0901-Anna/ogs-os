// Trang kết quả của /api/google/callback (THUẦN — test: secrets.test.ts). Mở trong popup → báo cho form sự kiện
// (postMessage cùng origin) rồi tự đóng; mở cả trang (popup bị chặn) → quay về `returnTo` kèm ?google=connected|error.

export const GOOGLE_NONCE_COOKIE = "arena_google_nonce";
export const GOOGLE_STATE_TTL_MS = 10 * 60_000;
/** `type` của postMessage popup → form (src/components/spaces/calendar/google-meet-field.tsx). */
export const GOOGLE_CONNECT_MESSAGE = "arena-google-connect";

export type GoogleConnectResult = { ok: true; email: string } | { ok: false; error: string };

/** JSON nhúng an toàn vào <script> (không thoát được thẻ bằng "</script>" hay "<!--"). */
function scriptJson(value: unknown): string {
  return JSON.stringify(value).replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);
}

export function connectResultPage(result: GoogleConnectResult, origin: string, returnTo: string): string {
  const back = `${returnTo}${returnTo.includes("?") ? "&" : "?"}google=${result.ok ? "connected" : "error"}`;
  const text = result.ok ? `Đã kết nối Google: ${result.email}` : `Chưa kết nối được Google: ${result.error}`;
  const message = { type: GOOGLE_CONNECT_MESSAGE, ...result };
  return `<!doctype html>
<html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Kết nối Google</title>
<style>body{font:14px/1.5 system-ui,sans-serif;margin:0;display:grid;place-items:center;min-height:100vh;background:#f1f3f5;color:#0f172a}
main{background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:24px 28px;max-width:360px;text-align:center}
a{color:#1d4ed8}</style></head>
<body><main><p>${escapeHtml(text)}</p><p><a href="${escapeHtml(back)}">Quay lại Ogs OS</a></p></main>
<script>
(function () {
  var message = ${scriptJson(message)};
  if (window.opener && !window.opener.closed) {
    window.opener.postMessage(message, ${scriptJson(origin)});
    window.close();
  } else {
    window.location.replace(${scriptJson(back)});
  }
})();
</script></body></html>`;
}
