// Trạng thái tài khoản + luật khóa / mở khóa / quyền lương (OGS-168) — THUẦN, test ở account-status-model.test.ts.
// Đọc / ghi DB ở src/actions/users.ts và src/lib/auth-credentials.ts.
//
//   Chờ kích hoạt (PENDING) ──đăng nhập lần đầu thành công──▶ Đang hoạt động (ACTIVE)
//   PENDING / ACTIVE ──khóa──▶ Đã khóa (LOCKED) ──mở khóa──▶ ACTIVE
//
// Đã khóa: chặn đăng nhập, cắt phiên đang mở (mọi request đọc lại trạng thái từ DB — src/lib/require-auth.ts).

export const ACCOUNT_STATUSES = ["PENDING", "ACTIVE", "LOCKED"] as const;
export type AccountStatusValue = (typeof ACCOUNT_STATUSES)[number];

/** Tài khoản bị chặn đăng nhập / mọi request (chỉ Đã khóa — Chờ kích hoạt vẫn đăng nhập được để kích hoạt). */
export const isLockedStatus = (status: string | null | undefined): boolean => status === "LOCKED";

/** Trạng thái sau 1 lần đăng nhập thành công: Chờ kích hoạt → Đang hoạt động; còn lại giữ nguyên. */
export function statusAfterLogin(status: AccountStatusValue): AccountStatusValue {
  return status === "PENDING" ? "ACTIVE" : status;
}

/** Cặp ghi DB cho 1 trạng thái: cột "locked" luôn là bản sao của LOCKED (trigger ở bootstrap.sql cũng giữ, code ghi cả 2 cho rõ). */
export function statusWrite(status: AccountStatusValue): { accountStatus: AccountStatusValue; locked: boolean } {
  return { accountStatus: status, locked: status === "LOCKED" };
}

// Câu lỗi (tiếng Việt) — có bản dịch ở src/i18n/server-error-sources.ts + messages serverErrors.
export const ACCOUNT_MSG = {
  lockSelf: "Không tự khóa chính mình",
  lastAdmin: "Không thể khoá, xoá hoặc hạ quyền Admin đang hoạt động cuối cùng",
  lastCeo: "Không thể khóa hoặc xoá CEO đang hoạt động cuối cùng",
  lastCeoRole: "Không thể gỡ vai trò CEO của CEO đang hoạt động cuối cùng",
  salaryDenied: "Chỉ CEO được cấp / thu quyền xem lương",
  salarySystem: "Tài khoản hệ thống không được cấp quyền xem lương",
  reassignDenied: "Cần quyền xử lý hàng chờ phân công lại",
  adminOnlyRole: "Chỉ Admin mới được cấp quyền Admin",
  adminOnlyTarget: "Chỉ Admin mới được sửa, khoá hoặc xoá tài khoản Admin",
  roleChangeDenied: "Cần quyền đổi vai trò để đổi vai trò của người dùng",
  /** Người tạo không có quyền đổi vai trò chỉ tạo được vai trò mặc định DEV (src/actions/users.ts). */
  createRoleDenied: "Cần quyền đổi vai trò để tạo người dùng với vai trò khác DEV",
  selfRoleDenied: "Không tự đổi role của chính mình — nhờ Admin hoặc người quản lý role khác",
  /** People / người có users.edit đổi mật khẩu / tên đăng nhập của tài khoản CEO hoặc có quyền lương (chống chiếm tài khoản). */
  sensitiveLoginDenied: "Chỉ CEO hoặc Admin được đổi mật khẩu, tên đăng nhập của tài khoản CEO hoặc có quyền xem lương",
  /** OGS-421: xoá người còn lịch sử chấm công / OT (khoá ngoại xoá theo) → chặn, gợi ý Khoá tài khoản. */
  deleteHasHistory: "Không xoá được vì người này còn lịch sử chấm công hoặc OT — dùng Khoá tài khoản để chặn đăng nhập mà vẫn giữ lịch sử",
} as const;

/**
 * OGS-421: xoá tài khoản kéo theo xoá chấm công + phiếu OT của người đó (khoá ngoại ON DELETE CASCADE — giữ nguyên ở DB). Còn ít nhất 1
 * lượt chấm công hoặc 1 phiếu OT → câu lỗi (gợi ý Khoá tài khoản); không còn → null.
 */
export function deleteHistoryBlocker(history: { attendanceLogs: number; otRequests: number }): string | null {
  return history.attendanceLogs > 0 || history.otRequests > 0 ? ACCOUNT_MSG.deleteHasHistory : null;
}

/**
 * Quyền mà ai chiếm được tài khoản đang giữ thì xem / cấp được lương: xem lương, cấp quyền lương, sửa ma trận quyền (tự thêm quyền
 * lương cho vai trò của mình).
 */
export const SALARY_SENSITIVE_KEYS = ["hr.salary", "users.salary_grant", "roles.manage"] as const;

export interface LoginTarget {
  /** Đang giữ vai trò RBAC CEO. */
  isCeo: boolean;
  /** Key quyền theo vai trò của tài khoản đích (chỉ cần các key trong SALARY_SENSITIVE_KEYS). */
  roleKeys: Iterable<string>;
  /** CEO đã bật quyền xem lương riêng. */
  salaryAccess: boolean;
}

/** Tài khoản đích "nhạy cảm lương": CEO, có quyền lương / cấp quyền lương / sửa ma trận quyền, hoặc được bật xem lương riêng. */
export function isSalarySensitive(target: LoginTarget): boolean {
  if (target.isCeo || target.salaryAccess) return true;
  const sensitive: ReadonlySet<string> = new Set(SALARY_SENSITIVE_KEYS);
  for (const k of target.roleKeys) if (sensitive.has(k)) return true;
  return false;
}

export interface LoginChangeCheck {
  /** Lần sửa này đổi mật khẩu hoặc tên đăng nhập. */
  changesLogin: boolean;
  /** Người sửa là Admin hệ thống hoặc có quyền cấp lương (CEO). */
  actorTrusted: boolean;
  target: LoginTarget;
}

/**
 * Đổi mật khẩu / tên đăng nhập được không (OGS-168): null = được. People (v63_ppl) và người có users.edit không được đổi của tài khoản
 * nhạy cảm lương — nếu không, đặt lại mật khẩu CEO / HR rồi đăng nhập là tự cấp / xem được lương. Admin, CEO thì được.
 */
export function loginChangeBlocker(check: LoginChangeCheck): string | null {
  if (!check.changesLogin || check.actorTrusted) return null;
  return isSalarySensitive(check.target) ? ACCOUNT_MSG.sensitiveLoginDenied : null;
}

export interface LockCheck {
  actorId: string;
  targetId: string;
  /** Đích là Admin (enum ADMIN) chưa khóa và không còn Admin chưa khóa nào khác. */
  lastActiveAdmin: boolean;
  /** Đích giữ vai trò CEO, chưa khóa và không còn ai khác giữ CEO chưa khóa. */
  lastActiveCeo: boolean;
}

/** Khóa được không: null = được; còn lại = câu lỗi. Không tự khóa mình; không khóa Admin / CEO đang hoạt động cuối cùng. */
export function lockBlocker(check: LockCheck): string | null {
  if (check.actorId === check.targetId) return ACCOUNT_MSG.lockSelf;
  if (check.lastActiveAdmin) return ACCOUNT_MSG.lastAdmin;
  if (check.lastActiveCeo) return ACCOUNT_MSG.lastCeo;
  return null;
}

/** Nhãn trạng thái (khoá i18n trong components.users.userManagement) + màu chấm. */
export const STATUS_BADGE: Record<AccountStatusValue, { key: "statusPending" | "statusActive" | "statusLocked"; tone: "amber" | "green" | "red" }> = {
  PENDING: { key: "statusPending", tone: "amber" },
  ACTIVE: { key: "statusActive", tone: "green" },
  LOCKED: { key: "statusLocked", tone: "red" },
};
