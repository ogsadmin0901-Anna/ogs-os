// Mã gửi lại (client_request_id) của form Nhập Thu / Nhập Chi — OGS-203 AC2. THUẦN, chạy được ở trình duyệt lẫn test.
// crypto.randomUUID chỉ có ở trang https / localhost → trang http (mạng nội bộ) dùng getRandomValues; không có crypto (rất cũ) → Math.random
// (vẫn đủ khác nhau giữa 2 lần mở form; trùng chỉ khiến lần sau nhận lại bản ghi cũ, không mất dữ liệu).

const HEX = "0123456789abcdef";

/** Chuỗi 32 ký tự hex — khớp luật máy chủ /^[A-Za-z0-9_-]{8,64}$/. */
export function newRequestId(): string {
  const c = (globalThis as { crypto?: Crypto }).crypto;
  if (c && typeof c.randomUUID === "function") return c.randomUUID().replace(/-/g, "");
  const bytes = new Uint8Array(16);
  if (c && typeof c.getRandomValues === "function") c.getRandomValues(bytes);
  else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  return Array.from(bytes, (b) => HEX[b >> 4] + HEX[b & 15]).join("");
}
