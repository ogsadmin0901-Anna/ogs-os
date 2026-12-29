// OGS-369 — "Nguồn tạo" của việc (work_item.created_via, mapping OGS-366 Anna chốt 28/12): hệ thống tự ghi, form không có ô.
//   staff   — người bấm trên web / app (mọi form tạo việc).
//   agent   — bot gọi API agent (/api/agent/v1), API v1 (/api/v1/tasks), connector MCP (Claude…), bot làm thay người.
//   chatgpt — connector MCP nhận ra là ChatGPT (OGS-348 lib/mcp/connector-app-model.ts connectorAppOf: địa chỉ quay về / tên đăng ký).
//   anna    — kênh trợ lý riêng của Anna: code chưa có cách nhận ra → chưa dùng (để sẵn giá trị).
// Việc cũ + việc hệ thống tự sinh (việc lặp, việc theo luật nghiệp vụ) để trống. Sai bảng này thì chỉ sửa chỗ map ở đây.
// THUẦN — test: created-via-model.test.ts. Phần đọc ngữ cảnh máy chủ: created-via-server.ts.

import { CONNECTOR_APP, type ConnectorApp } from "@/lib/mcp/connector-app-model";

export const CREATED_VIA = ["staff", "agent", "chatgpt", "anna"] as const;
export type CreatedVia = (typeof CREATED_VIA)[number];

export const isCreatedVia = (v: unknown): v is CreatedVia => typeof v === "string" && (CREATED_VIA as readonly string[]).includes(v);

export interface CreatedViaContext {
  /** Đang chạy trong route agent (bot AI). */
  agent: boolean;
  /** Bot làm thay 1 người thật (runAsPerson). */
  person: boolean;
  /** Đang chạy trong route MCP. */
  mcp: boolean;
  /** Ứng dụng của kết nối MCP (OGS-348 connectorAppOf), nếu có. */
  mcpApp?: ConnectorApp | null;
}

/** Nguồn tạo theo ngữ cảnh lần gọi: MCP (ChatGPT → chatgpt, còn lại agent) · bot → agent · còn lại (web / app) → staff. */
export function createdViaOf(ctx: CreatedViaContext): CreatedVia {
  if (ctx.mcp) return ctx.mcpApp === CONNECTOR_APP.chatgpt ? "chatgpt" : "agent";
  if (ctx.agent || ctx.person) return "agent";
  return "staff";
}

/** API v1 (/api/v1/tasks) chỉ do agent / công cụ ngoài gọi (web không gọi): ngữ cảnh web → agent; ngữ cảnh khác giữ nguyên. */
export function apiCreatedVia(via: CreatedVia): CreatedVia {
  return via === "staff" ? "agent" : via;
}
