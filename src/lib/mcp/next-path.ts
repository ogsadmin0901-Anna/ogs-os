// `?next=` của trang đăng nhập khi đang kết nối Claude (connector MCP — docs/MCP.md). THUẦN, không nhập gì của Node: trang đăng nhập
// (client) dùng được. Có test (oauth-model.test.ts).

const NEXT_MAX = 2_000;

/** CHỈ nhận đường dẫn nội bộ tới trang Cho phép (không mở chuyển hướng tuỳ ý). Sai → null. */
export function safeNextPath(raw: string | null | undefined): string | null {
  if (!raw || raw.length > NEXT_MAX) return null;
  if (!raw.startsWith("/oauth/authorize?") || raw.includes("\\") || /[\u0000-\u001f]/.test(raw)) return null;
  return raw;
}
