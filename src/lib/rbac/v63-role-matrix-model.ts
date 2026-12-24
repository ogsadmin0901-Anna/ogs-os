import { V63_ROLE_GRANTS, type PermissionKey } from "@/lib/rbac/catalog";
import { V63_ROLES, v63RoleKey, type V63Role } from "@/lib/rbac/v63-model";

// Bảng "Quyền theo vai trò" (OGS-183 — tab của trang Hệ thống; OGS-186 — bảng Anna chốt 20/12). THUẦN. Hàng = 5 vai trò V6.3, cột = đúng
// 8 phân hệ cố định (V63_MATRIX_COLUMNS). Ô ✓ = vai trò có KHOÁ VÀO PHÂN HỆ của cột (vd Tài chính = finance.view) — KHÔNG tính "có quyền
// bất kỳ trong nhóm" (trước đây contract.value.view nằm nhóm Tài chính làm Manager / Staff hiện ✓ Tài chính sai). Quyền không thuộc 8
// cột (Data Hub công thức, Dự án…) không hiện. Máy chủ truyền quyền thật trong DB (v63-role-matrix-server.ts); mặc định = V63_ROLE_GRANTS
// (dùng cho test). Test: v63-role-matrix-model.test.ts.

export type V63MatrixColumn = "workItems" | "ceo" | "finance" | "datahub" | "companyHub" | "clients" | "people" | "approvals";

/**
 * 8 cột theo thứ tự Anna chốt: Tất cả việc · Tổng quan CEO · Tài chính · Hệ thống · Company Hub · Clients · People · Duyệt việc.
 * Nhãn dịch ở common.permissionCatalog.module.<key>. `anyOf` = khoá vào phân hệ (cùng khoá với menu / luật chặn đường dẫn V6.3).
 */
export const V63_MATRIX_COLUMNS: readonly { key: V63MatrixColumn; anyOf: readonly PermissionKey[] }[] = [
  { key: "workItems", anyOf: ["work_items.view_all"] },
  { key: "ceo", anyOf: ["ceo.overview"] },
  { key: "finance", anyOf: ["finance.view", "finance.manage"] },
  { key: "datahub", anyOf: ["datahub.view"] },
  { key: "companyHub", anyOf: ["companyHub.view", "companyHub.manage"] },
  { key: "clients", anyOf: ["clients.view"] },
  { key: "people", anyOf: ["people.view"] },
  { key: "approvals", anyOf: ["task.approve_submit", "task.approve_final"] },
];

/** Thiếu vai (vd vai gộp chưa tạo trong DB) = không có quyền nào. */
export type V63RoleGrantMap = Readonly<Partial<Record<`v63_${V63Role}`, readonly string[]>>>;

export interface V63RoleMatrix {
  roles: readonly V63Role[];
  /** Key cột — nhãn dịch ở common.permissionCatalog.module.<key>. */
  modules: readonly V63MatrixColumn[];
  /** cells[role][cột] = vai trò có khoá vào phân hệ của cột. */
  cells: Readonly<Record<V63Role, Readonly<Record<V63MatrixColumn, boolean>>>>;
}

export function v63RoleMatrix(grants: V63RoleGrantMap = V63_ROLE_GRANTS): V63RoleMatrix {
  const cells = {} as Record<V63Role, Record<V63MatrixColumn, boolean>>;
  for (const role of V63_ROLES) {
    const keys = new Set<string>(grants[v63RoleKey(role)] ?? []);
    cells[role] = Object.fromEntries(V63_MATRIX_COLUMNS.map((c) => [c.key, c.anyOf.some((k) => keys.has(k))])) as Record<V63MatrixColumn, boolean>;
  }
  return { roles: V63_ROLES, modules: V63_MATRIX_COLUMNS.map((c) => c.key), cells };
}

/** Gom dòng role_permission (khoá vai trò + khoá quyền) thành bảng quyền của 5 vai V6.3; vai chưa có trong DB → không quyền nào. */
export function v63GrantMapOf(rows: readonly { roleKey: string; permissionKey: string }[]): V63RoleGrantMap {
  const out = Object.fromEntries(V63_ROLES.map((r) => [v63RoleKey(r), [] as string[]])) as Record<`v63_${V63Role}`, string[]>;
  for (const row of rows) (out as Record<string, string[] | undefined>)[row.roleKey]?.push(row.permissionKey);
  return out;
}
