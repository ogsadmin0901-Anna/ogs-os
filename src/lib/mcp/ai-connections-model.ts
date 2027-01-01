import { AUDIT_ACTIONS } from "@/lib/audit/audit-model";
import { connectorAppOf, type ConnectorApp } from "@/lib/mcp/connector-app-model";

// OGS-435: CEO xem / ngắt kết nối AI (connector MCP) của từng người ở /hr/accounts → Người dùng. THUẦN — test: ai-connections-model.test.ts.
// Không nhập gì của máy chủ (dùng được cả ở giao diện). Dữ liệu trả ra CHỈ có: mã kết nối (để bấm Ngắt), tên AI (connectorAppOf), ngày
// kết nối, lần dùng gần nhất — không token, không client_id, không nội dung người đó hỏi AI.
//
// Luật quyền (spec mục 8): chỉ CEO V6.3 (1 hàm dùng chung — src/lib/mcp/ai-connections-server.ts canManageAiConnections). Dòng nhật ký ngắt
// kết nối AI + lần bị từ chối của 2 action này chỉ trả cho CEO (lọc ở máy chủ — aiAuditHiddenWhere + isAiConnectionAuditRow).

/** Câu báo (máy chủ ném / màn hình so) — bản dịch: messages serverErrors (i18n/server-error-sources.ts). */
export const AI_CONNECTION_MSG = {
  ceoOnly: "Chỉ CEO xem và ngắt được kết nối AI của người khác",
  notActive: "Kết nối không còn hoạt động",
  invalid: "Kết nối AI không hợp lệ",
} as const;

/** "Định làm" ghi ở dòng access.denied của 2 action CEO. Tiền tố chung để lọc dòng AI khỏi vai khác. */
export const AI_AUDIT_ATTEMPT = { list: "mcp.grant.list", revoke: AUDIT_ACTIONS.mcpGrantRevoke } as const;
export const AI_AUDIT_ATTEMPT_PREFIX = "mcp.";

/** Mã kết nối (mcp_grant.id — cuid2). */
export const GRANT_ID_PATTERN = /^[a-z0-9]{10,30}$/;

export interface AiConnectionView {
  /** Mã kết nối — chỉ để gửi lại khi bấm Ngắt, không hiện. */
  id: string;
  app: ConnectorApp;
  /** ISO. */
  connectedAt: string;
  /** ISO; null = chưa dùng lần nào. */
  lastUsedAt: string | null;
}

/** userId → kết nối đang nối (mới nhất trước). Người không có trong map = chưa kết nối. */
export type AiConnectionsByUser = Record<string, AiConnectionView[]>;

export interface ActiveGrantRow {
  id: string;
  userId: string;
  createdAt: Date;
  lastUsedAt: Date | null;
  client: { name: string | null; redirectUris: readonly string[] } | null;
}

/** Kết nối đang nối (đọc bằng điều kiện chung activeGrantWhere) → nhóm theo người, mới nhất trước. */
export function groupAiConnections(rows: readonly ActiveGrantRow[]): AiConnectionsByUser {
  const out: AiConnectionsByUser = {};
  const sorted = [...rows].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  for (const r of sorted) {
    (out[r.userId] ??= []).push({
      id: r.id,
      app: connectorAppOf(r.client),
      connectedAt: r.createdAt.toISOString(),
      lastUsedAt: r.lastUsedAt?.toISOString() ?? null,
    });
  }
  return out;
}

export const AI_CONNECTION_FILTERS = ["all", "connected", "notConnected"] as const;
export type AiConnectionFilter = (typeof AI_CONNECTION_FILTERS)[number];

/** Bộ lọc Tất cả / Đã kết nối / Chưa kết nối. */
export function matchesAiConnectionFilter(connections: readonly AiConnectionView[] | undefined, filter: AiConnectionFilter): boolean {
  const connected = (connections?.length ?? 0) > 0;
  if (filter === "connected") return connected;
  if (filter === "notConnected") return !connected;
  return true;
}

/** Bỏ 1 kết nối khỏi danh sách (vừa ngắt xong) — người hết kết nối thì bỏ khỏi map (= Chưa kết nối). */
export function withoutAiConnection(map: AiConnectionsByUser, userId: string, grantId: string): AiConnectionsByUser {
  const rest = (map[userId] ?? []).filter((c) => c.id !== grantId);
  const next = { ...map };
  if (rest.length) next[userId] = rest;
  else delete next[userId];
  return next;
}

// ---------- Nhật ký: dòng AI chỉ CEO thấy ----------

const asRecord = (v: unknown): Record<string, unknown> | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null);

/** Dòng nhật ký nói về kết nối AI: ngắt kết nối AI, hoặc bị từ chối khi gọi action xem / ngắt kết nối AI. */
export function isAiConnectionAuditRow(row: { action: string; after: unknown }): boolean {
  if (row.action === AUDIT_ACTIONS.mcpGrantRevoke) return true;
  if (row.action !== AUDIT_ACTIONS.accessDenied) return false;
  const attempted = asRecord(row.after)?.attempted;
  return typeof attempted === "string" && attempted.startsWith(AI_AUDIT_ATTEMPT_PREFIX);
}

/**
 * Điều kiện truy vấn (Prisma where của audit_log) bỏ dòng AI — cho người xem không phải CEO. Dòng access.denied luôn có "attempted"
 * (writeDeniedAudit), nên điều kiện JSON không làm rơi dòng khác. Nơi đọc lọc thêm lần nữa bằng isAiConnectionAuditRow.
 */
export function aiAuditHiddenWhere() {
  return {
    AND: [
      { action: { not: AUDIT_ACTIONS.mcpGrantRevoke } },
      { NOT: { action: AUDIT_ACTIONS.accessDenied, after: { path: ["attempted"], string_starts_with: AI_AUDIT_ATTEMPT_PREFIX } } },
    ],
  };
}

// ---------- Thông báo cho người bị ngắt ----------

/** Thông báo trong OS (nhóm system — luôn bật). Bấm vào mở Hồ sơ → Ứng dụng đã kết nối để tự kết nối lại. */
export function aiDisconnectNotice(app: ConnectorApp): { title: string; message: string; link: string } {
  return {
    title: "Kết nối AI đã bị ngắt",
    message: `CEO đã ngắt ${app} khỏi tài khoản của bạn trên Ogs OS — ${app} không còn vào được OS. Cần dùng lại thì kết nối lại (Hồ sơ cá nhân → Ứng dụng đã kết nối).`,
    link: "/profile#ung-dung-da-ket-noi",
  };
}
