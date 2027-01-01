// Bảng quyền 5 cột "module × Xem / Tạo / Sửa / Duyệt / Xuất" (OGS-421, G2 — chỉ là CÁCH HIỆN): đọc đúng nguồn quyền đang có (catalog +
// role_permission), không thêm / đổi mã quyền. Mỗi mã quyền rơi vào đúng 1 cột theo đuôi mã (hoặc bảng ngoại lệ bên dưới); mã không
// vào được 5 cột (xoá, cấp lương, CEO Radar…) → nhóm "Khác" của module. Ô module không có mã nào của cột → "—".
// 1 tài khoản nhiều vai → quyền gộp (hợp quyền các vai — TASK-0383). THUẦN — test: action-matrix-model.test.ts.

export const MATRIX_ACTIONS = ["view", "create", "edit", "approve", "export"] as const;
export type MatrixAction = (typeof MATRIX_ACTIONS)[number];
export type MatrixBucket = MatrixAction | "other";

/** Mã quyền không theo luật đuôi (nhãn catalog cho biết việc thật của quyền). */
const ACTION_OVERRIDES: Readonly<Record<string, MatrixBucket>> = {
  "finance.bank.sheet": "export", // Nhập từ Sheet / Xuất Excel file FO
  "ot.report": "export", // Xem báo cáo Chấm công & OT, xuất Excel
  "ot.submit": "create", // Gửi phiếu OT
  "ot.period.lock": "approve", // Khoá kỳ chấm công & OT
  "prj.issue": "create", // Cấp mã PRJ
  "notifications.send": "create", // Gửi thông báo hệ thống
  "users.role": "edit", // Đổi loại tài khoản
  "users.reassign": "edit", // Chọn người nhận việc của người bị khoá
  "users.salary_grant": "other", // Cấp / thu quyền xem lương (chỉ CEO)
  "hr.salary": "other", // Xem / sửa lương
  "ceo.radar": "other", // Xem / sửa CEO Radar
};

const SUFFIX_BUCKET: Readonly<Record<string, MatrixBucket>> = {
  view: "view",
  view_all: "view",
  view_own: "view",
  overview: "view",
  create: "create",
  edit: "edit",
  edit_own: "edit",
  manage: "edit",
  approve: "approve",
  approve_submit: "approve",
  approve_final: "approve",
  export: "export",
};

/** Cột của 1 mã quyền. */
export function permissionBucket(key: string): MatrixBucket {
  const override = ACTION_OVERRIDES[key];
  if (override) return override;
  const last = key.split(".").pop() ?? "";
  return SUFFIX_BUCKET[last] ?? "other";
}

export interface MatrixCell {
  /** Mã quyền của module thuộc cột này (rỗng = ô "—"). */
  keys: string[];
  /** Mã trong `keys` đang có. */
  granted: string[];
}

export type CellState = "na" | "none" | "partial" | "full";

export function cellState(cell: MatrixCell): CellState {
  if (cell.keys.length === 0) return "na";
  if (cell.granted.length === 0) return "none";
  return cell.granted.length === cell.keys.length ? "full" : "partial";
}

export interface ActionMatrixRow {
  module: string;
  cells: Record<MatrixAction, MatrixCell>;
  other: MatrixCell;
}

/**
 * Dựng bảng: 1 dòng / module (theo thứ tự `moduleOrder`, module ngoài danh sách đứng sau, bỏ module không còn mã nào). `permissions` =
 * danh mục quyền máy chủ trả (đúng nguồn của ma trận chi tiết), `granted` = quyền hiệu lực của vai / người đang xem.
 */
export function actionMatrix(
  permissions: readonly { key: string; module: string }[],
  granted: ReadonlySet<string>,
  moduleOrder: readonly string[] = [],
): ActionMatrixRow[] {
  const byModule = new Map<string, ActionMatrixRow>();
  const empty = (): MatrixCell => ({ keys: [], granted: [] });
  for (const p of permissions) {
    let row = byModule.get(p.module);
    if (!row) {
      row = { module: p.module, cells: { view: empty(), create: empty(), edit: empty(), approve: empty(), export: empty() }, other: empty() };
      byModule.set(p.module, row);
    }
    const bucket = permissionBucket(p.key);
    const cell = bucket === "other" ? row.other : row.cells[bucket];
    if (cell.keys.includes(p.key)) continue;
    cell.keys.push(p.key);
    if (granted.has(p.key)) cell.granted.push(p.key);
  }
  const rank = (m: string) => {
    const i = moduleOrder.indexOf(m);
    return i < 0 ? moduleOrder.length : i;
  };
  return [...byModule.values()].sort((a, b) => rank(a.module) - rank(b.module));
}

export interface MatrixRole {
  id: string;
  isAdmin: boolean;
  permKeys: readonly string[];
}

/**
 * Quyền hiệu lực của 1 vai: vai Admin = mọi quyền trong danh mục TRỪ quyền "chỉ gán" (Admin không tự có — cùng luật cột khoá ở ma trận
 * chi tiết); vai khác = đúng các ô đang bật.
 */
export function roleGrantSet(role: MatrixRole, allKeys: readonly string[], explicitOnly: ReadonlySet<string>): Set<string> {
  if (role.isAdmin) return new Set(allKeys.filter((k) => !explicitOnly.has(k)));
  return new Set(role.permKeys);
}

/** 1 tài khoản nhiều vai → hợp quyền các vai đang giữ (TASK-0383). Vai không còn (đã xoá) bỏ qua. */
export function mergedGrantSet(
  roleIds: readonly string[],
  roles: readonly MatrixRole[],
  allKeys: readonly string[],
  explicitOnly: ReadonlySet<string>,
): Set<string> {
  const out = new Set<string>();
  for (const id of roleIds) {
    const role = roles.find((r) => r.id === id);
    if (!role) continue;
    for (const k of roleGrantSet(role, allKeys, explicitOnly)) out.add(k);
  }
  return out;
}

/** Giá trị ô chọn "Xem theo": "role:<id>" / "user:<id>". */
export type MatrixSubject = { kind: "role" | "user"; id: string };

export function parseMatrixSubject(value: string): MatrixSubject | null {
  const m = /^(role|user):(.+)$/.exec(value);
  return m ? { kind: m[1] as "role" | "user", id: m[2] } : null;
}

export const matrixSubjectValue = (s: MatrixSubject): string => `${s.kind}:${s.id}`;
