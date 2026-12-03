import {
  ALL_SALES_PERMISSIONS,
  BUILT_IN_SPACE_ROLES,
  defaultRolePermissions,
  LEGACY_SCHEME_KEYS,
  MEMBER_ROLE_KEY,
  normalizeRolePermissions,
  spacePermissionKind,
  type BuiltInSpaceRoleKey,
  type LegacySchemeKey,
  type SpacePermission,
} from "./space-permissions";

// Chuyển quyền KIỂU CŨ sang ma trận vai trò của space (docs/SPACE-ROLES.md). Hàm thuần (không DB) — dùng chung cho
// ensureSpaceRoles (src/lib/space-roles.ts, tạo vai trò dựng sẵn lần đầu) và prisma/migrate-space-roles.ts.
// Import tương đối (không "@/…") để script tsx chạy được không cần map alias.
//
// Mô hình cũ:
//  - PermissionScheme.permissions = JSON { create_issue: ["role:owner", "role:member", "user:<id>"], … }. Space có ít nhất
//    1 scheme liệt kê key → theo danh sách đó (scheme nào cho là được); không liệt kê → mặc định: MEMBER được create /
//    edit, delete chỉ OWNER. OWNER luôn được hết.
//  - "create" (create_issue) còn gác tạo sprint / release / sheet / nhãn; "edit" (edit_issue) gác sửa / bắt đầu / hoàn
//    thành sprint, sửa release / sheet, quyết định Discovery; "delete" (delete_issue) gác xoá sprint / release / sheet.
//  - Bán hàng: quyền `sales.*` toàn app (trang Roles) + là thành viên space CRM.

/** Key scheme MEMBER có khi scheme không liệt kê key đó. */
const LEGACY_MEMBER_DEFAULT: ReadonlySet<LegacySchemeKey> = new Set(["create_issue", "edit_issue", "create_customer", "edit_customer"]);

/** Grant theo key scheme (đã chuẩn hoá: `role:` viết thường). Key không scheme nào liệt kê thì không có trong map. */
export type SchemeGrants = ReadonlyMap<LegacySchemeKey, ReadonlySet<string>>;

function normalizeGrant(grant: string): string {
  const trimmed = grant.trim();
  return trimmed.toLowerCase().startsWith("role:") ? trimmed.toLowerCase() : trimmed;
}

/** Gộp JSON permissions của mọi scheme của 1 space (JSON hỏng / không phải object bị bỏ qua, như engine cũ). */
export function parseSchemeGrants(schemes: readonly string[]): SchemeGrants {
  const grants = new Map<LegacySchemeKey, Set<string>>();
  for (const raw of schemes) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      continue;
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) continue;
    for (const key of LEGACY_SCHEME_KEYS) {
      if (!Object.hasOwn(parsed, key)) continue;
      const set = grants.get(key) ?? new Set<string>();
      const value: unknown = (parsed as Record<string, unknown>)[key];
      for (const grant of Array.isArray(value) ? value : [value]) {
        if (typeof grant === "string") set.add(normalizeGrant(grant));
      }
      grants.set(key, set);
    }
  }
  return grants;
}

/**
 * Key scheme mà 1 MEMBER (không phải OWNER) có theo mô hình cũ. Không truyền userId = mức VAI TRÒ (chỉ `role:member`),
 * truyền userId = mức NGƯỜI (thêm `user:<id>`).
 */
export function legacyMemberAllowed(grants: SchemeGrants, userId?: string): Set<LegacySchemeKey> {
  const allowed = new Set<LegacySchemeKey>();
  for (const key of LEGACY_SCHEME_KEYS) {
    const listed = grants.get(key);
    const ok = listed
      ? listed.has(`role:${MEMBER_ROLE_KEY}`) || (userId !== undefined && listed.has(`user:${userId}`))
      : LEGACY_MEMBER_DEFAULT.has(key);
    if (ok) allowed.add(key);
  }
  return allowed;
}

/**
 * Key mới có giá trị suy ra từ key scheme cũ (phần còn lại của ma trận Thành viên giữ mặc định).
 * Quyền gộp (sprint / release / sheet .manage = tạo + sửa) chỉ bật khi CẢ HAI key cũ đều có → không ai được thêm quyền.
 * Từ 2026-10-23 (owner chốt) Thành viên sửa / xoá CHỈ việc / khách CỦA MÌNH: "edit_issue" / "edit_customer" cũ ⇒ cặp
 * "của mình" (sửa + xoá của mình), KHÔNG ra "issue.edit" / "customer.edit" ("của người khác"). "delete_*" cũ (scheme
 * cố ý cho Thành viên xoá) vẫn ra quyền xoá "của người khác".
 */
const DERIVED_FROM_LEGACY: Readonly<Record<string, (allowed: ReadonlySet<LegacySchemeKey>) => boolean>> = {
  "issue.create": (a) => a.has("create_issue"),
  "issue.edit_own": (a) => a.has("edit_issue"),
  "issue.delete_own": (a) => a.has("edit_issue"),
  "issue.decide": (a) => a.has("edit_issue"),
  "issue.delete": (a) => a.has("delete_issue"),
  "sprint.manage": (a) => a.has("create_issue") && a.has("edit_issue"),
  "sprint.delete": (a) => a.has("delete_issue"),
  "release.manage": (a) => a.has("create_issue") && a.has("edit_issue"),
  "release.delete": (a) => a.has("delete_issue"),
  "sheet.manage": (a) => a.has("create_issue") && a.has("edit_issue"),
  "sheet.delete": (a) => a.has("delete_issue"),
  "customer.create": (a) => a.has("create_customer"),
  "customer.edit_own": (a) => a.has("edit_customer"),
  "customer.delete_own": (a) => a.has("edit_customer"),
  "customer.delete": (a) => a.has("delete_customer"),
};
export const LEGACY_DERIVED_PERMISSIONS: readonly SpacePermission[] = Object.keys(DERIVED_FROM_LEGACY) as SpacePermission[];

/** Key scheme cũ → key quyền mới tương ứng (chỉ các key trong LEGACY_DERIVED_PERMISSIONS). */
export function legacyToSpacePermissions(allowed: ReadonlySet<LegacySchemeKey>): SpacePermission[] {
  return LEGACY_DERIVED_PERMISSIONS.filter((key) => DERIVED_FROM_LEGACY[key](allowed));
}

const SALES_SET: ReadonlySet<string> = new Set(ALL_SALES_PERMISSIONS);
const DERIVED_SET: ReadonlySet<string> = new Set(LEGACY_DERIVED_PERMISSIONS);

// ---------- Tách "sales.view" (2026-10-22): xem Kho thành quyền riêng ----------

/** Trước 2026-10-22, "sales.view" gồm cả xem Kho hàng; nay xem Kho = "sales.inventory.view". */
export const LEGACY_SALES_VIEW = "sales.view";
export const INVENTORY_VIEW = "sales.inventory.view";

/** Bộ quyền có "sales.view" nhưng chưa có "sales.inventory.view" → cần thêm để người giữ không mất tab Kho. */
export function needsInventoryView(keys: readonly string[]): boolean {
  return keys.includes(LEGACY_SALES_VIEW) && !keys.includes(INVENTORY_VIEW);
}

/** Bộ quyền KIỂU CŨ (sales.view gồm kho) → bộ mới tương đương: có "sales.view" thì thêm "sales.inventory.view". Mảng mới. */
export function splitLegacySalesView(keys: readonly string[]): string[] {
  return needsInventoryView(keys) ? [...keys, INVENTORY_VIEW] : [...keys];
}

/** Bộ "Sale" cũ — người bán (DEFAULT_SALES_GRANTS.sale trước 2026-10-22). */
const LEGACY_SELLER_PROFILE: ReadonlySet<string> = new Set([
  "sales.view",
  "sales.orders.manage",
  "sales.debts.manage",
  "sales.cash.view",
  "sales.cash.manage",
]);

/**
 * Quyền sales.* toàn app KIỂU CŨ → key của space (mảng mới, chỉ key sales.*): như splitLegacySalesView; thêm (2026-10-23)
 * người chỉ có bộ người bán (không quyền bán hàng nào ngoài bộ "Sale" cũ) là Thành viên → "sales.orders.manage" thành
 * "sales.orders.manage_own" (đơn của mình). Có thêm quyền khác (quản lý bán hàng) → giữ "sales.orders.manage" (mọi đơn).
 */
export function legacySalesToSpace(keys: readonly string[]): string[] {
  const sales = keys.filter((key) => SALES_SET.has(key));
  const split = splitLegacySalesView(sales);
  if (!sales.every((key) => LEGACY_SELLER_PROFILE.has(key))) return split;
  return split.map((key) => (key === "sales.orders.manage" ? "sales.orders.manage_own" : key));
}

/**
 * Ma trận của 1 thành viên (không phải Owner): phần công việc / CRM theo scheme (mức vai trò, hoặc mức người khi có
 * `userId`), phần còn lại theo `base` (mặc định Thành viên), phần Bán hàng = `sales` nếu truyền (null = giữ của `base`).
 */
export function memberMatrix(
  spaceType: string | null | undefined,
  grants: SchemeGrants,
  opts: { userId?: string; sales?: readonly string[] | null; base?: readonly SpacePermission[] } = {},
): SpacePermission[] {
  const base = opts.base ?? defaultRolePermissions(MEMBER_ROLE_KEY, spaceType);
  const keep = base.filter((key) => !DERIVED_SET.has(key) && (opts.sales == null || !SALES_SET.has(key)));
  // Quyền sales.* toàn app là quyền KIỂU CŨ ("sales.view" gồm cả xem kho; người bán = đơn của mình).
  const sales = opts.sales == null ? [] : legacySalesToSpace(opts.sales);
  return normalizeRolePermissions([...keep, ...legacyToSpacePermissions(legacyMemberAllowed(grants, opts.userId)), ...sales], spaceType);
}

export interface BuiltInRoleSeed {
  key: BuiltInSpaceRoleKey;
  name: string;
  builtIn: true;
  sortOrder: number;
  permissions: SpacePermission[];
}

/**
 * 4 vai trò dựng sẵn cho 1 space: mặc định theo loại space; riêng "Thành viên" lấy phần công việc / CRM từ permission
 * scheme cũ của space (nếu có) — để space đã khoá quyền bằng scheme không bị mở rộng quyền khi chuyển sang vai trò.
 */
export function builtInRoleSeeds(spaceType: string | null | undefined, schemes: readonly string[] = []): BuiltInRoleSeed[] {
  const grants = parseSchemeGrants(schemes);
  return BUILT_IN_SPACE_ROLES.map((role) => ({
    key: role.key,
    name: role.name,
    builtIn: true as const,
    sortOrder: role.sortOrder,
    permissions: role.key === MEMBER_ROLE_KEY ? memberMatrix(spaceType, grants) : defaultRolePermissions(role.key, spaceType),
  }));
}

// ---------- Kế hoạch gán vai trò cho thành viên đang có (migration) ----------

export interface LegacyMemberInput {
  userId: string;
  /** Enum SpaceMember.role cũ. */
  enumRole: "OWNER" | "MEMBER";
  /** Global ADMIN (enum) hoặc role RBAC isAdmin — bỏ qua mọi kiểm tra, không cần vai trò riêng. */
  isAdmin: boolean;
  /** Quyền sales.* hiệu lực từ role toàn app (RBAC) — chỉ dùng cho space CRM. */
  globalSales: readonly string[];
}

export type MemberRolePlan =
  | { kind: "owner" }
  | { kind: "member" }
  | { kind: "custom"; permissions: SpacePermission[]; salesChanged: boolean; workChanged: boolean };

export function samePermissions(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  const set = new Set(a);
  return b.every((key) => set.has(key));
}

/**
 * Vai trò cần gán để thành viên GIỮ ĐÚNG quyền hiệu lực đang có:
 *  - OWNER → owner (Owner có mọi quyền; ở space CRM có thể được THÊM quyền bán hàng — migration báo cáo).
 *  - Admin → member (bypass toàn cục, không cần vai trò riêng).
 *  - Còn lại: ma trận mong muốn = scheme mức người (user:<id>) + quyền bán hàng toàn app (space CRM). Trùng ma trận
 *    Thành viên của space → member; khác → vai trò tuỳ chỉnh mang đúng ma trận đó.
 */
export function planMemberRole(
  spaceType: string | null | undefined,
  grants: SchemeGrants,
  memberRolePermissions: readonly SpacePermission[],
  input: LegacyMemberInput,
): MemberRolePlan {
  if (input.enumRole === "OWNER") return { kind: "owner" };
  if (input.isAdmin) return { kind: "member" };
  const isCrm = spacePermissionKind(spaceType) === "CRM";
  const desired = memberMatrix(spaceType, grants, {
    userId: input.userId,
    sales: isCrm ? input.globalSales : null,
    base: memberRolePermissions,
  });
  if (samePermissions(desired, memberRolePermissions)) return { kind: "member" };
  const pick = (keys: readonly string[], set: ReadonlySet<string>) => keys.filter((key) => set.has(key));
  return {
    kind: "custom",
    permissions: desired,
    salesChanged: !samePermissions(pick(desired, SALES_SET), pick(memberRolePermissions, SALES_SET)),
    workChanged: !samePermissions(pick(desired, DERIVED_SET), pick(memberRolePermissions, DERIVED_SET)),
  };
}
