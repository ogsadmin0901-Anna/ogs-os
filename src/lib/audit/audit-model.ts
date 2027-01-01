// Nhật ký thay đổi quyền / tài khoản (OGS-421 — bảng audit_log có từ OGS-166). THUẦN — test: audit-model.test.ts.
// Mọi chỗ ghi quyền / tài khoản gọi 1 hàm ghi chung (src/lib/audit/audit-log.ts → writeAuditLog) để không sót chỗ nào:
//  - Tài khoản (src/actions/users.ts): tạo / xoá, khoá / mở khoá, đổi loại tài khoản, đổi tên đăng nhập / mật khẩu (chỉ ghi "có đổi"),
//    đặt lại mật khẩu, bật / tắt quyền xem lương riêng.
//  - Vai trò (src/actions/roles.ts): tạo / sửa / xoá vai trò, bật / tắt ô ma trận, gán vai trò cho người.
//  - V6.3 (src/lib/rbac/v63-admin.ts): vai V6.3, team, quyền riêng (đã ghi từ OGS-166 — nay đi qua hàm chung).
//  - Lần bị chặn vì không có quyền (gọi thẳng API để tự nâng quyền, gán CEO, bật quyền xem lương…) → "access.denied".
//  - Kết nối AI (OGS-435, src/actions/mcp-oauth.ts): CEO ngắt kết nối AI của người khác — chỉ CEO thấy (lib/mcp/ai-connections-model.ts).
//  - Phiên đăng nhập (OGS-436, src/actions/login-sessions.ts): CEO đăng xuất 1 phiên của người khác — chỉ CEO thấy (lib/users/login-session-model.ts).
// Giá trị trước / sau CHỈ là mã vai / mã quyền / cờ / trạng thái — không số lương, mật khẩu, token (sanitizeAuditValue lọc thêm lần nữa).

export const AUDIT_ACTIONS = {
  // OGS-166 (giữ nguyên chuỗi đã ghi trong DB)
  v63RoleSet: "user.v63_role.set",
  teamSet: "user.team.set",
  permissionGrant: "user_permission.grant",
  permissionRevoke: "user_permission.revoke",
  teamCreate: "team.create",
  teamArchive: "team.archive",
  // OGS-421 — tài khoản
  userCreate: "user.create",
  userDelete: "user.delete",
  userLock: "user.lock",
  userUnlock: "user.unlock",
  userRoleSet: "user.role.set",
  userLoginSet: "user.login.set",
  userPasswordReset: "user.password.reset",
  userSalaryAccessSet: "user.salary_access.set",
  userRolesSet: "user.roles.set",
  // OGS-421 — vai trò / ma trận
  roleCreate: "role.create",
  roleUpdate: "role.update",
  roleDelete: "role.delete",
  rolePermissionGrant: "role_permission.grant",
  rolePermissionRevoke: "role_permission.revoke",
  // OGS-421 — lần bị từ chối vì không có quyền
  accessDenied: "access.denied",
  // OGS-435 — CEO ngắt kết nối AI của 1 người (entity = người bị ngắt; after.app = tên AI). Chỉ CEO thấy dòng này.
  mcpGrantRevoke: "mcp.grant.revoke",
  // OGS-436 — CEO đăng xuất 1 phiên đăng nhập của 1 người (entity = chủ phiên; after = thiết bị + lúc đăng nhập). Chỉ CEO thấy dòng này.
  loginSessionRevoke: "login_session.revoke",
} as const;
export type AuditActionValue = (typeof AUDIT_ACTIONS)[keyof typeof AUDIT_ACTIONS];

export const AUDIT_ENTITY = { user: "user", role: "role", team: "team" } as const;
export type AuditEntityType = (typeof AUDIT_ENTITY)[keyof typeof AUDIT_ENTITY];

const KNOWN_ACTIONS: ReadonlySet<string> = new Set(Object.values(AUDIT_ACTIONS));
export const isKnownAuditAction = (action: string): action is AuditActionValue => KNOWN_ACTIONS.has(action);

/** Khoá dịch tên hành động: "user.v63_role.set" → "user_v63_role_set" (next-intl coi "." là cấp lồng). */
export const auditActionMessageId = (action: string): string => action.replace(/[^a-zA-Z0-9]+/g, "_");

// ---------- Lọc giá trị nhạy cảm ----------

/** Tên trường KHÔNG BAO GIỜ được ghi / trả: mật khẩu, token, khoá bí mật, số lương / số tiền. */
const SENSITIVE_KEY = /(password|passwd|hash|token|secret|api_?key|salary(?!_?access)|amount|luong|wage|bank_?account)/i;

/**
 * Bản sạch của giá trị trước / sau: bỏ mọi trường có tên nhạy cảm (kể cả lồng trong mảng / object), giữ chuỗi ≤ 200 ký tự, tối đa 100
 * phần tử mỗi mảng, sâu tối đa 4 cấp. null / undefined → null.
 */
export function sanitizeAuditValue(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return null;
  if (typeof value === "string") return value.length > 200 ? `${value.slice(0, 200)}…` : value;
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (value instanceof Date) return value.toISOString();
  if (depth >= 4) return null;
  if (Array.isArray(value)) return value.slice(0, 100).map((v) => sanitizeAuditValue(v, depth + 1));
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY.test(k)) continue;
      out[k] = sanitizeAuditValue(v, depth + 1);
    }
    return out;
  }
  return null;
}

// ---------- Khối "Lịch sử thay đổi" ----------

/** Hành động hiện ở khối Lịch sử thay đổi của mục Quyền theo vai trò (sửa ô ma trận, gán vai, tạo / sửa / xoá vai trò). */
export const ROLE_HISTORY_ACTIONS: readonly AuditActionValue[] = [
  AUDIT_ACTIONS.rolePermissionGrant,
  AUDIT_ACTIONS.rolePermissionRevoke,
  AUDIT_ACTIONS.roleCreate,
  AUDIT_ACTIONS.roleUpdate,
  AUDIT_ACTIONS.roleDelete,
  AUDIT_ACTIONS.userRolesSet,
  AUDIT_ACTIONS.v63RoleSet,
];

/**
 * Hành động trên đối tượng "user" cũng hiện ở khối Lịch sử của mục Quyền theo vai trò: gán vai, và xoá tài khoản
 * (xoá là thu hết vai của người đó; người đã xoá không còn khung chi tiết nên đây là chỗ duy nhất xem được bản ghi xoá).
 */
export const ROLE_HISTORY_USER_ACTIONS: readonly AuditActionValue[] = [
  AUDIT_ACTIONS.userRolesSet,
  AUDIT_ACTIONS.v63RoleSet,
  AUDIT_ACTIONS.userDelete,
];

/** Số dòng tối đa mỗi lần tải khối Lịch sử thay đổi. */
export const AUDIT_HISTORY_LIMIT = 50;

/** 1 dòng "đổi gì": trường + giá trị trước / sau (mã thô — màn hình tự dịch mã vai / mã quyền / cờ). */
export interface AuditChange {
  field: string;
  before: string | null;
  after: string | null;
}

const asRecord = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

function text(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  if (Array.isArray(v)) return v.length ? v.map((x) => String(x)).join(", ") : "";
  if (typeof v === "object") return JSON.stringify(v);
  return String(v);
}

/** Trường chỉ mang chi tiết kỹ thuật (mã dòng, thời điểm) — không hiện ở danh sách "đổi gì". */
const HIDDEN_FIELDS: ReadonlySet<string> = new Set(["userPermissionId", "grantedAt", "revokedAt", "id"]);

/**
 * Danh sách "đổi gì" của 1 dòng nhật ký: mọi trường có ở trước hoặc sau, giá trị khác nhau (trường chỉ có ở 1 phía vẫn hiện — vd tạo /
 * xoá). Thứ tự: theo thứ tự trường ở "sau", rồi trường chỉ có ở "trước".
 */
export function auditChanges(before: unknown, after: unknown): AuditChange[] {
  const b = asRecord(sanitizeAuditValue(before));
  const a = asRecord(sanitizeAuditValue(after));
  const fields = [...Object.keys(a), ...Object.keys(b).filter((k) => !(k in a))];
  const out: AuditChange[] = [];
  for (const field of fields) {
    if (HIDDEN_FIELDS.has(field)) continue;
    const from = field in b ? text(b[field]) : null;
    const to = field in a ? text(a[field]) : null;
    if (from === to && field in a && field in b) {
      // Giữ trường nhận diện (quyền / vai đang nói tới) dù không đổi — vd bật ô: { permission } ở cả 2 phía.
      if (field === "permission" || field === "roleKey") out.push({ field, before: null, after: to });
      continue;
    }
    out.push({ field, before: from, after: to });
  }
  return out;
}

/** Dòng nhật ký thô (đọc DB) → đối tượng (user / role) được nhắc trong khối Lịch sử của vai trò: id người / vai cần tra tên. */
export function auditTargetIds(rows: readonly { entityType: string; entityId: string; actorId: string | null }[]): {
  userIds: string[];
  roleIds: string[];
} {
  const users = new Set<string>();
  const roles = new Set<string>();
  for (const r of rows) {
    if (r.actorId) users.add(r.actorId);
    if (r.entityType === AUDIT_ENTITY.user) users.add(r.entityId);
    if (r.entityType === AUDIT_ENTITY.role) roles.add(r.entityId);
  }
  return { userIds: [...users], roleIds: [...roles] };
}

// ---------- Lần bị từ chối ----------

/**
 * Câu lỗi nào là "không có quyền" (ghi "access.denied" khi gặp ở các đường ghi quyền). Nhận danh sách câu cấm từ nơi gọi để file này
 * không phụ thuộc các model khác; câu bắt đầu bằng "Permission denied" (requirePermission) luôn tính.
 */
export function isDenialMessage(message: string, denials: ReadonlySet<string>): boolean {
  return message.startsWith("Permission denied") || denials.has(message);
}
