// OGS-369 — "Nguồn tạo" của việc (work_item.created_via, mapping OGS-366 Anna chốt 28/12): hệ thống tự ghi, form không có ô.
//   staff   — người bấm trên web / app (mọi form tạo việc).
//   agent   — bot gọi API agent (/api/agent/v1), API v1 (/api/v1/tasks), connector MCP (Claude…), bot làm thay người.
//   chatgpt — connector MCP mà ứng dụng đã đăng ký tên có "ChatGPT" / "OpenAI".
//   anna    — kênh trợ lý riêng của Anna: code chưa có cách nhận ra → chưa dùng (để sẵn giá trị).
// Việc cũ + việc hệ thống tự sinh (việc lặp, việc theo luật nghiệp vụ) để trống. Sai bảng này thì chỉ sửa chỗ map ở đây.
// THUẦN — test: created-via-model.test.ts. Phần đọc ngữ cảnh máy chủ: created-via-server.ts.

export const CREATED_VIA = ["staff", "agent", "chatgpt", "anna"] as const;
export type CreatedVia = (typeof CREATED_VIA)[number];

export const isCreatedVia = (v: unknown): v is CreatedVia => typeof v === "string" && (CREATED_VIA as readonly string[]).includes(v);

/** Tên ứng dụng MCP (client_name lúc đăng ký OAuth) là ChatGPT / OpenAI. */
export function isChatGptClient(name: string | null | undefined): boolean {
  return /chat\s*gpt|openai/i.test(name ?? "");
}

export interface CreatedViaContext {
  /** Đang chạy trong route agent (bot AI). */
  agent: boolean;
  /** Bot làm thay 1 người thật (runAsPerson). */
  person: boolean;
  /** Đang chạy trong route MCP. */
  mcp: boolean;
  /** Tên ứng dụng MCP (nếu có). */
  mcpClientName?: string | null;
}

/** Nguồn tạo theo ngữ cảnh lần gọi: MCP (ChatGPT → chatgpt, còn lại agent) · bot → agent · còn lại (web / app) → staff. */
export function createdViaOf(ctx: CreatedViaContext): CreatedVia {
  if (ctx.mcp) return isChatGptClient(ctx.mcpClientName) ? "chatgpt" : "agent";
  if (ctx.agent || ctx.person) return "agent";
  return "staff";
}

/** API v1 (/api/v1/tasks) chỉ do agent / công cụ ngoài gọi (web không gọi): ngữ cảnh web → agent; ngữ cảnh khác giữ nguyên. */
export function apiCreatedVia(via: CreatedVia): CreatedVia {
  return via === "staff" ? "agent" : via;
}
