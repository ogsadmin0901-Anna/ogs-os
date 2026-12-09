// GET /api/agent/v1/tasks?all=1 — duyệt MỌI việc bot xem được (không chỉ việc có nhãn ai:*): trợ lý của sếp hỏi "space X tuần này có
// gì", "việc của Huy đang làm", "tìm US có chữ QR". Quyền xem như người thật (readableWorkItemWhere): bot toàn quyền (ADMIN) thấy mọi
// space, bot khác chỉ space mình là thành viên. THUẦN — có test (task-browse.test.ts).

export const BROWSE_STATUSES = ["TODO", "IN_PROGRESS", "IN_REVIEW", "DONE", "BLOCKED", "CANCELLED"] as const;
export type BrowseStatus = (typeof BROWSE_STATUSES)[number];

export const BROWSE_LIMIT_DEFAULT = 20;
export const BROWSE_LIMIT_MAX = 50;

export interface BrowseQuery {
  spaceKey?: string;
  /** Rỗng = mọi trạng thái. */
  statuses: BrowseStatus[];
  /** Username người được giao; "none" = chưa giao ai. */
  assignee?: string;
  /** Tìm trong tiêu đề (không phân biệt hoa thường), hoặc đúng mã KEY-12. */
  q?: string;
  currentSprint: boolean;
  limit: number;
}

export class BrowseQueryError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BrowseQueryError";
  }
}

/** Đọc query string của chế độ duyệt. Sai giá trị → BrowseQueryError (route trả 400). */
export function parseBrowseQuery(get: (name: string) => string | null): BrowseQuery {
  const text = (name: string, max: number) => {
    const v = get(name)?.trim();
    if (!v) return undefined;
    if (v.length > max) throw new BrowseQueryError(`"${name}" dài quá ${max} ký tự`);
    return v;
  };
  const statuses: BrowseStatus[] = [];
  for (const raw of (get("status") ?? "").split(",")) {
    const s = raw.trim().toUpperCase();
    if (!s) continue;
    if (!(BROWSE_STATUSES as readonly string[]).includes(s)) {
      throw new BrowseQueryError(`Trạng thái "${raw.trim()}" không hợp lệ — dùng ${BROWSE_STATUSES.join(", ")}`);
    }
    if (!statuses.includes(s as BrowseStatus)) statuses.push(s as BrowseStatus);
  }
  const sprint = get("sprint")?.trim();
  if (sprint && sprint !== "current" && sprint !== "all") throw new BrowseQueryError(`sprint chỉ nhận "current" hoặc "all"`);
  const n = Number(get("limit"));
  const limit = Number.isFinite(n) && n > 0 ? Math.min(Math.floor(n), BROWSE_LIMIT_MAX) : BROWSE_LIMIT_DEFAULT;
  return {
    spaceKey: text("space", 20)?.toUpperCase(),
    statuses,
    assignee: text("assignee", 50),
    q: text("q", 200),
    currentSprint: sprint === "current",
    limit,
  };
}
