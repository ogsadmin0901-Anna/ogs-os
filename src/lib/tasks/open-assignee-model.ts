import { CEO_ROLE_KEYS, MANAGER_ROLE_KEYS, type AreaActor } from "@/lib/tasks/task-area-model";

// OGS-375 — CEO và Quản lý (vai công ty V6.3 "mgr") giao việc cho người cả công ty. Luật THUẦN dùng chung server + test
// (open-assignee-model.test.ts):
//   - Ô người nhận của form Tạo việc (Tạo nhanh, Việc của tôi, hồ sơ khách): CEO / mgr thấy mọi người dùng chưa khoá, không phải tài khoản
//     hệ thống (bot giữ như cũ — chỉ bot là thành viên space OGS). Vai khác: thành viên space như trước.
//   - Lúc lưu (hàm tạo lõi): người được giao chưa ở space → space thường: thêm họ làm Thành viên space cùng giao dịch + ghi lịch sử việc;
//     space HR & FIN: chặn, báo tên người. Các ô khác (Người phối hợp, Người duyệt, Người được nhắc…) giữ luật thành viên.
//   - Không áp cho agent / MCP (nơi gọi loại) và không đổi quyền của vai khác.

/** Có vai CEO hoặc Quản lý (mgr) V6.3 — vai gộp có "mgr" cũng tính (v63RoleKeysWith). */
export function assignsAnyone(actor: Pick<AreaActor, "roleKeys">): boolean {
  return actor.roleKeys.some((k) => CEO_ROLE_KEYS.includes(k) || MANAGER_ROLE_KEYS.includes(k));
}

// i18n-ignore — câu lỗi gốc (dịch qua src/i18n/server-error-sources.ts)
export const OPEN_ASSIGNEE_MSG = {
  notInHrFin: (name: string) => `${name} chưa ở space này — thêm vào space trước`,
} as const;

/** Tên trường ghi lịch sử việc (TaskActivity.field) khi tự thêm người được giao vào space. */
export const SPACE_JOIN_HISTORY_FIELD = "spaceJoin";

export interface OpenAssigneeFacts {
  /** Đã là thành viên space (hoặc Admin hệ thống — luật cũ nhận Admin ở mọi space). */
  accepted: boolean;
  /** Người dùng còn trong Ogs OS: có, chưa khoá, không phải tài khoản hệ thống / bot. null = không có / không chọn được. */
  user: { name: string } | null;
  /** Loại space của việc. */
  spaceType: string | null;
}

export type OpenAssigneeDecision =
  | { kind: "ok" }
  | { kind: "join" }
  | { kind: "error"; message: string | null };

/**
 * Người được giao khi người tạo là CEO / mgr: thành viên → giữ; không có / đã khoá / tài khoản hệ thống → lỗi như luật cũ (message null =
 * nơi gọi dùng câu "không phải thành viên" cũ); space HR & FIN → chặn kèm tên; còn lại → thêm vào space khi lưu.
 */
export function decideOpenAssignee(facts: OpenAssigneeFacts): OpenAssigneeDecision {
  if (facts.accepted) return { kind: "ok" };
  if (!facts.user) return { kind: "error", message: null };
  if (facts.spaceType === "HR_FIN") return { kind: "error", message: OPEN_ASSIGNEE_MSG.notInHrFin(facts.user.name) };
  return { kind: "join" };
}

/** Ô người nhận: danh sách gộp (người cả công ty + thành viên space), bỏ trùng, xếp theo tên (tiếng Việt). */
export function mergeAssignees<T extends { id: string; name: string }>(company: readonly T[], members: readonly T[]): T[] {
  const byId = new Map<string, T>();
  for (const p of [...members, ...company]) if (!byId.has(p.id)) byId.set(p.id, p);
  return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name, "vi") || a.id.localeCompare(b.id));
}
