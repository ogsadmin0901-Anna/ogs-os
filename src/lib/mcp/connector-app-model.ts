// OGS-348: ứng dụng AI nào đang gọi qua kết nối MCP (Claude / ChatGPT / không rõ) — để ghi "Nguồn tạo" của việc. THUẦN — test:
// connector-app-model.test.ts. Không nhập gì (dùng được cả ở máy chủ lẫn giao diện).
//
// Chỉ để HIỂN THỊ, không dùng phân quyền: tên ứng dụng do chính ứng dụng tự khai lúc đăng ký. Ưu tiên địa chỉ quay về (chỉ nhận đúng các
// địa chỉ được cấu hình — oauth-model.ts isAllowedRedirectUri), rồi mới tới tên. Tên lạ → "Kết nối AI", không hiện nguyên tên tự khai.

/** Giá trị lưu ở dòng lịch sử "Nguồn tạo" (task_activity.newValue, spec OGS-348 mục 6). */
export const CONNECTOR_APP = { claude: "Claude", chatgpt: "ChatGPT", unknown: "Kết nối AI" } as const;
export type ConnectorApp = (typeof CONNECTOR_APP)[keyof typeof CONNECTOR_APP];

const CLAUDE_HOSTS = ["claude.ai", "claude.com"];
const CHATGPT_HOSTS = ["chatgpt.com", "openai.com"];

const onHost = (hostname: string, hosts: readonly string[]): boolean => hosts.some((h) => hostname === h || hostname.endsWith(`.${h}`));

function httpsHost(uri: string): string | null {
  try {
    const url = new URL(uri);
    return url.protocol === "https:" ? url.hostname.toLowerCase() : null;
  } catch {
    return null;
  }
}

/** ChatGPT theo tên ứng dụng đăng ký: có chữ "ChatGPT" hoặc "OpenAI" đứng riêng (không phân biệt hoa thường). */
const CHATGPT_NAME = /(^|[^a-z0-9])(chatgpt|openai)([^a-z0-9]|$)/i;

/**
 * Ứng dụng của 1 kết nối: địa chỉ quay về thuộc claude.ai / claude.com → Claude; thuộc chatgpt.com / openai.com → ChatGPT; tên đăng ký
 * là ChatGPT / OpenAI → ChatGPT; còn lại → "Kết nối AI". Địa chỉ quay về chỉ ra 2 ứng dụng khác nhau → "Kết nối AI" (không đoán).
 */
export function connectorAppOf(client: { name: string | null | undefined; redirectUris: readonly string[] } | null | undefined): ConnectorApp {
  if (!client) return CONNECTOR_APP.unknown;
  const hosts = client.redirectUris.map(httpsHost).filter((h): h is string => !!h);
  const claude = hosts.some((h) => onHost(h, CLAUDE_HOSTS));
  const chatgpt = hosts.some((h) => onHost(h, CHATGPT_HOSTS));
  if (claude && chatgpt) return CONNECTOR_APP.unknown;
  if (claude) return CONNECTOR_APP.claude;
  if (chatgpt) return CONNECTOR_APP.chatgpt;
  if (client.name && CHATGPT_NAME.test(client.name)) return CONNECTOR_APP.chatgpt;
  return CONNECTOR_APP.unknown;
}

/** Giá trị đã lưu → ứng dụng (giá trị lạ / trống → null). */
export function parseConnectorApp(value: string | null | undefined): ConnectorApp | null {
  const all: readonly string[] = Object.values(CONNECTOR_APP);
  return value && all.includes(value) ? (value as ConnectorApp) : null;
}
