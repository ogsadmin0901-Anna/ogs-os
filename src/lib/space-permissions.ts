// Quyền TRONG SPACE (vai trò của từng space — docs/SPACE-ROLES.md). Module thuần, không đụng DB: dùng được cả client lẫn
// server. Server kiểm bằng @/lib/authz (assertSpaceAccess…) / @/lib/sales/access (requireSales); UI dùng catalog ở đây để
// dựng ma trận vai trò × quyền.
//
// Quyền NGOÀI space (Goals, KPI, Users, Roles…) vẫn ở src/lib/rbac/catalog.ts — đó chỉ là quyền chung toàn app.

/** Loại space xét theo quyền: CRM có thêm nhóm CRM + Bán hàng; mọi loại khác (SCRUM, DISCOVERY cũ) dùng bộ Scrum. */
export type SpacePermissionKind = "SCRUM" | "CRM";
/** Quyền áp cho loại space nào: mọi loại / chỉ Scrum (sprint, release, Discovery) / chỉ CRM. */
export type SpacePermissionScope = "all" | "scrum" | "crm";

export const SPACE_PERMISSION_GROUPS = [
  { key: "general", label: "Chung" },
  { key: "work", label: "Công việc" },
  { key: "crm", label: "CRM" },
  { key: "sales", label: "Bán hàng" },
] as const;
export type SpacePermissionGroupKey = (typeof SPACE_PERMISSION_GROUPS)[number]["key"];

/**
 * Danh mục quyền trong space (thứ tự = thứ tự hiển thị). `locked` = luôn bật với mọi vai trò (không tắt được): thành viên
 * nào cũng xem được space. Thêm quyền mới: xem docs/AUTHZ.md mục "Thêm một quyền".
 */
export const SPACE_PERMISSION_DEFS = [
  // ---- Chung
  { key: "space.view", group: "general", scope: "all", locked: true, label: "Xem space", hint: "Backlog, work item, sheet, thành viên… (luôn có với mọi thành viên)" },
  { key: "space.manage", group: "general", scope: "all", label: "Quản trị space", hint: "Cài đặt, thành viên, vai trò & phân quyền, field, mô tả cột Discovery, automation, SLA, security level. Xoá space: chỉ Owner" },
  // ---- Công việc
  { key: "issue.create", group: "work", scope: "all", label: "Tạo work item", hint: "Tạo việc / deal / bug / test case, nhãn, đề xuất và feedback ở Discovery. Import deal từ Excel cần thêm Tạo khách hàng" },
  {
    key: "issue.edit_own",
    group: "work",
    scope: "all",
    label: "Sửa việc của mình",
    hint: "Việc / subtask / bug / test case / feedback mình TẠO hoặc được GIAO: sửa, trạng thái, sprint / release, link, file, log time; xếp lịch Calendar của chính mình",
  },
  {
    key: "issue.edit",
    group: "work",
    scope: "all",
    label: "Sửa việc của người khác",
    hint: "Mọi việc trong space, kể cả việc người khác tạo / được giao: sửa, kéo thả backlog, Roadmap, chấm điểm feedback. Tự có quyền sửa việc của mình",
  },
  {
    key: "issue.delete_own",
    group: "work",
    scope: "all",
    label: "Xoá việc của mình",
    hint: "Việc / test case / feedback mình TẠO hoặc được GIAO",
  },
  {
    key: "issue.delete",
    group: "work",
    scope: "all",
    label: "Xoá việc của người khác",
    hint: "Mọi việc, test case, feedback, nhãn, theme; file đính kèm / log time của người khác. Tự có quyền xoá việc của mình",
  },
  { key: "issue.decide", group: "work", scope: "scrum", label: "Quyết định ở Discovery", hint: "Đề xuất US: Làm ngay / Tiếp theo / Để sau / Không làm · Bảng feedback: duyệt vào Backlog / từ chối" },
  { key: "comment.create", group: "work", scope: "all", label: "Viết bình luận", hint: "Bình luận work item / khách hàng, comment + insight ở Discovery. Tự có khi được tạo / sửa work item hoặc sửa khách hàng" },
  { key: "comment.delete", group: "work", scope: "all", label: "Xoá bình luận của người khác", hint: "Bình luận, insight ở Discovery. Người viết luôn xoá được bình luận của mình. Tự có với Quản trị space" },
  { key: "calendar.manage", group: "work", scope: "scrum", label: "Xếp lịch cho người khác", hint: "Tạo / dời / xoá khối thời gian trên Calendar của thành viên khác (lịch của mình: cần Sửa work item)" },
  { key: "sprint.manage", group: "work", scope: "scrum", label: "Quản lý sprint", hint: "Tạo / sửa / bắt đầu / hoàn thành sprint" },
  { key: "sprint.delete", group: "work", scope: "scrum", label: "Xoá sprint" },
  { key: "release.manage", group: "work", scope: "scrum", label: "Quản lý release", hint: "Tạo / sửa / phát hành release" },
  { key: "release.delete", group: "work", scope: "scrum", label: "Xoá / gộp release" },
  { key: "sheet.manage", group: "work", scope: "all", label: "Tạo / sửa sheet" },
  { key: "sheet.delete", group: "work", scope: "all", label: "Xoá sheet của người khác", hint: "Người tạo luôn xoá được sheet của mình" },
  // ---- CRM
  { key: "customer.create", group: "crm", scope: "crm", label: "Tạo khách hàng" },
  {
    key: "customer.edit_own",
    group: "crm",
    scope: "crm",
    label: "Sửa khách hàng của mình",
    hint: "Khách mình PHỤ TRÁCH: thông tin, trường tuỳ chỉnh; ghi / sửa hoạt động chăm sóc của mình",
  },
  {
    key: "customer.edit",
    group: "crm",
    scope: "crm",
    label: "Sửa khách hàng của người khác",
    hint: "Mọi khách trong space, kể cả đổi người phụ trách. Tự có quyền sửa khách của mình",
  },
  { key: "customer.delete_own", group: "crm", scope: "crm", label: "Xoá khách hàng của mình", hint: "Khách mình phụ trách" },
  { key: "customer.delete", group: "crm", scope: "crm", label: "Xoá khách hàng của người khác", hint: "Tự có quyền xoá khách của mình" },
  {
    key: "customer.export",
    group: "crm",
    scope: "crm",
    label: "Xuất Excel danh sách khách hàng",
    hint: "Import Excel cần Tạo khách hàng (+ Sửa khách hàng khi cập nhật dòng trùng)",
  },
  {
    key: "customer.activity.delete",
    group: "crm",
    scope: "crm",
    label: "Xoá hoạt động / ghi chú thu nợ của người khác",
    hint: "Người tạo luôn sửa / xoá được hoạt động và ghi chú của mình",
  },
  { key: "pipeline.manage", group: "crm", scope: "crm", label: "Cấu hình pipeline", hint: "Thêm / sửa / xoá giai đoạn pipeline, nguồn lead" },
  {
    // OGS-58: tab "Hợp đồng & Thanh toán" ở hồ sơ khách (server chặn cả link ?tab=finance). Mặc định chỉ Owner (Admin space)
    // và vai trò Kế toán (space cũ: prisma/sql/2026-12-08-ogs58-customer-finance-perm.sql).
    key: "customer.finance.view",
    group: "crm",
    scope: "crm",
    label: "Xem hợp đồng & thanh toán khách",
    hint: "Thấy tab Hợp đồng & Thanh toán ở hồ sơ khách. Mặc định: Owner và vai trò Kế toán",
  },
  {
    // OGS-59: MST, tên xuất hoá đơn, địa chỉ thanh toán của khách — server lọc khỏi mọi dữ liệu trả về (trang, action / API
    // cho agent, file xuất) và bỏ qua giá trị gửi lên khi thiếu quyền. TÁCH khỏi customer.finance.view (CEO chốt Q7 = A).
    // Mặc định chỉ Owner + vai trò Kế toán (space cũ: prisma/sql/2026-12-09-ogs59-customer-contacts.sql).
    key: "customer.billing.view",
    group: "crm",
    scope: "crm",
    label: "Xem thông tin hoá đơn khách",
    hint: "Thấy và sửa MST, tên xuất hoá đơn, địa chỉ thanh toán ở hồ sơ khách. Mặc định: Owner và vai trò Kế toán",
  },
  // ---- Bán hàng (docs/crm-sales/DESIGN.md — Quyền). Nhãn giữ như khi còn là quyền toàn app.
  {
    key: "sales.view",
    group: "sales",
    scope: "crm",
    label: "Xem đơn hàng, công nợ (thấy tab)",
    hint: "Kèm báo cáo bán hàng, doanh thu thực của deal, số liệu tiền ở trang khách hàng",
  },
  {
    key: "sales.orders.manage_own",
    group: "sales",
    scope: "crm",
    label: "Tạo / sửa / chốt / xuất kho đơn hàng của mình",
    hint: "Đơn mình TẠO hoặc PHỤ TRÁCH (tạo đơn mới luôn là của mình)",
  },
  {
    key: "sales.orders.manage",
    group: "sales",
    scope: "crm",
    label: "Sửa / chốt / xuất kho đơn hàng của người khác",
    hint: "Mọi đơn trong space. Tự có quyền với đơn của mình",
  },
  { key: "sales.orders.cancel", group: "sales", scope: "crm", label: "Huỷ đơn đã chốt / đã xuất kho, xoá đơn nháp của người khác" },
  { key: "sales.cost.view", group: "sales", scope: "crm", label: "Xem giá vốn, lãi gộp" },
  { key: "sales.debts.manage", group: "sales", scope: "crm", label: "Lập kế hoạch thu nợ, ghi nhật ký thu nợ" },
  { key: "sales.cash.view", group: "sales", scope: "crm", label: "Xem sổ quỹ (thu chi), số dư quỹ" },
  { key: "sales.cash.manage", group: "sales", scope: "crm", label: "Lập phiếu thu" },
  {
    key: "sales.cash.expense",
    group: "sales",
    scope: "crm",
    label: "Lập phiếu chi (chi tiền, trả nhà cung cấp)",
    hint: "Trả tiền phiếu nhập cần thêm quyền xem giá vốn hoặc quản lý kho",
  },
  { key: "sales.cash.cancel", group: "sales", scope: "crm", label: "Huỷ phiếu thu / phiếu chi" },
  { key: "sales.cash.backdate", group: "sales", scope: "crm", label: "Lập phiếu lùi ngày quá 30 ngày" },
  {
    key: "sales.accounting",
    group: "sales",
    scope: "crm",
    label: "Hạch toán kế toán (đánh dấu chứng từ đã đưa lên MISA)",
    hint: "Thấy mọi chứng từ + số tiền ở màn Hạch toán, không cần thêm quyền Sổ quỹ / Kho / Đơn hàng",
  },
  {
    key: "sales.inventory.view",
    group: "sales",
    scope: "crm",
    label: "Xem kho hàng (thấy tab Kho)",
    hint: "Chỉ xem: hàng hoá, tồn kho, thẻ kho, nhập hàng, kiểm kho, nhà cung cấp, kho, kế hoạch nhập. Tự có khi được quản lý / điều chỉnh kho",
  },
  { key: "sales.inventory.manage", group: "sales", scope: "crm", label: "Hàng hoá, nhà cung cấp, nhập hàng, kiểm kho, chuyển kho" },
  { key: "sales.inventory.adjust", group: "sales", scope: "crm", label: "Điều chỉnh tồn, cân bằng kiểm kho, huỷ phiếu nhập" },
  { key: "sales.settings", group: "sales", scope: "crm", label: "Cấu hình kho, quỹ, loại thu chi; ngừng bán / xoá hàng hoá, nhà cung cấp" },
] as const satisfies readonly {
  key: string;
  group: SpacePermissionGroupKey;
  scope: SpacePermissionScope;
  label: string;
  hint?: string;
  locked?: boolean;
}[];

export type SpacePermission = (typeof SPACE_PERMISSION_DEFS)[number]["key"];
export type SalesPermission = Extract<SpacePermission, `sales.${string}`>;

export interface SpacePermissionDef {
  key: SpacePermission;
  group: SpacePermissionGroupKey;
  scope: SpacePermissionScope;
  label: string;
  hint?: string;
  locked?: boolean;
}

const DEFS: readonly SpacePermissionDef[] = SPACE_PERMISSION_DEFS;
const DEF_BY_KEY: ReadonlyMap<string, SpacePermissionDef> = new Map(DEFS.map((def) => [def.key, def]));
const ORDER: ReadonlyMap<string, number> = new Map(DEFS.map((def, i) => [def.key, i]));

export const ALL_SPACE_PERMISSIONS: readonly SpacePermission[] = DEFS.map((def) => def.key);
export const ALL_SALES_PERMISSIONS: readonly SalesPermission[] = DEFS.filter((def) => def.group === "sales").map(
  (def) => def.key as SalesPermission,
);
/** Quyền luôn bật với mọi vai trò (không tắt được trên ma trận). */
export const LOCKED_SPACE_PERMISSIONS: readonly SpacePermission[] = DEFS.filter((def) => def.locked).map((def) => def.key);

export function isSpacePermission(value: unknown): value is SpacePermission {
  return typeof value === "string" && DEF_BY_KEY.has(value);
}

export function isSalesPermission(value: unknown): value is SalesPermission {
  return isSpacePermission(value) && value.startsWith("sales.");
}

export function spacePermissionLabel(key: string): string {
  return DEF_BY_KEY.get(key)?.label ?? key;
}

/** Loại space (enum SpaceType, dạng chuỗi) → bộ quyền dùng. */
export function spacePermissionKind(spaceType: string | null | undefined): SpacePermissionKind {
  return spaceType === "CRM" ? "CRM" : "SCRUM";
}

function inScope(def: SpacePermissionDef, kind: SpacePermissionKind): boolean {
  return def.scope === "all" || (def.scope === "crm") === (kind === "CRM");
}

/** Mọi quyền áp được cho loại space này (thứ tự catalog). */
export function applicableSpacePermissions(spaceType: string | null | undefined): SpacePermission[] {
  const kind = spacePermissionKind(spaceType);
  return DEFS.filter((def) => inScope(def, kind)).map((def) => def.key);
}

export interface SpacePermissionGroup {
  key: SpacePermissionGroupKey;
  label: string;
  permissions: SpacePermissionDef[];
}

/** Catalog theo nhóm cho 1 loại space (nhóm rỗng bị bỏ) — UI ma trận vai trò × quyền. */
export function spacePermissionCatalog(spaceType: string | null | undefined): SpacePermissionGroup[] {
  const kind = spacePermissionKind(spaceType);
  return SPACE_PERMISSION_GROUPS.map((group) => ({
    key: group.key,
    label: group.label,
    permissions: DEFS.filter((def) => def.group === group.key && inScope(def, kind)),
  })).filter((group) => group.permissions.length > 0);
}

/**
 * Chuẩn hoá danh sách quyền của 1 vai trò: bỏ key lạ / key không áp cho loại space, bỏ trùng, luôn thêm quyền `locked`,
 * sắp theo thứ tự catalog. Dùng cả khi ĐỌC (DB có thể còn key cũ) lẫn khi GHI.
 */
export function normalizeRolePermissions(keys: readonly string[], spaceType: string | null | undefined): SpacePermission[] {
  const applicable = new Set<string>(applicableSpacePermissions(spaceType));
  const set = new Set<string>(LOCKED_SPACE_PERMISSIONS);
  for (const key of keys) if (applicable.has(key)) set.add(key);
  return [...set].filter((key) => applicable.has(key)).sort(byCatalogOrder) as SpacePermission[];
}

function byCatalogOrder(a: string, b: string): number {
  return (ORDER.get(a) ?? 0) - (ORDER.get(b) ?? 0);
}

// ---------- Quyền ngầm ----------

/**
 * Quyền NGẦM — nguồn duy nhất: có 1 key ở vế phải là coi như có key ở vế trái (quản lý / điều chỉnh kho thì đương nhiên
 * xem được Kho). Áp khi tính quyền HIỆU LỰC (buildSpaceMembership → requireSales, getSpaceAccess, thanh tab), KHÔNG ghi
 * vào DB: ma trận lưu đúng ô người dùng tick (UI ma trận hiện ô ngầm là đã tick + khoá).
 */
export const IMPLIED_SPACE_PERMISSIONS: Readonly<Partial<Record<SpacePermission, readonly SpacePermission[]>>> = {
  // Ai tạo / sửa được việc (hoặc sửa khách hàng ở CRM) thì bình luận được; chỉ vai trò thuần "xem" mới cần tick riêng.
  "comment.create": ["issue.create", "issue.edit", "issue.edit_own", "customer.edit", "customer.edit_own"],
  // Quyền "của người khác" bao gồm quyền "của mình" (OWN_PERMISSION).
  "issue.edit_own": ["issue.edit"],
  "issue.delete_own": ["issue.delete"],
  "customer.edit_own": ["customer.edit"],
  "customer.delete_own": ["customer.delete"],
  "sales.orders.manage_own": ["sales.orders.manage"],
  // Quản trị space đương nhiên kiểm duyệt được bình luận (giữ đúng hành vi cũ: xoá bình luận người khác = space.manage).
  "comment.delete": ["space.manage"],
  "sales.inventory.view": ["sales.inventory.manage", "sales.inventory.adjust"],
};

/**
 * Cặp quyền "của người khác" → "của mình" (2026-10-23, owner: "phải có xoá, sửa được của người khác không"). "Của mình" =
 * mình TẠO hoặc được GIAO / PHỤ TRÁCH (work item: reporter / assignee / owner; khách: owner; đơn: người tạo / phụ trách).
 * Kiểm theo đối tượng: decideOwnedAccess (space-decision) — có key "người khác" là được; không thì cần key "của mình" VÀ
 * đối tượng là của mình.
 */
export const OWN_PERMISSION: Readonly<Partial<Record<SpacePermission, SpacePermission>>> = {
  "issue.edit": "issue.edit_own",
  "issue.delete": "issue.delete_own",
  "customer.edit": "customer.edit_own",
  "customer.delete": "customer.delete_own",
  "sales.orders.manage": "sales.orders.manage_own",
};

/** Các quyền kéo theo `key` (rỗng nếu `key` không phải quyền ngầm). */
export function permissionImpliedBy(key: string): readonly SpacePermission[] {
  return isSpacePermission(key) ? (IMPLIED_SPACE_PERMISSIONS[key] ?? []) : [];
}

/** Bộ quyền + quyền ngầm của nó (không trùng, theo thứ tự catalog). Trả mảng mới. */
export function withImpliedPermissions(keys: readonly SpacePermission[]): SpacePermission[] {
  const set = new Set<SpacePermission>(keys);
  for (const def of DEFS) {
    if (permissionImpliedBy(def.key).some((source) => set.has(source))) set.add(def.key);
  }
  return [...set].sort(byCatalogOrder);
}

// ---------- Vai trò dựng sẵn ----------

export const OWNER_ROLE_KEY = "owner";
export const MANAGER_ROLE_KEY = "manager";
export const MEMBER_ROLE_KEY = "member";
export const VIEWER_ROLE_KEY = "viewer";

export const BUILT_IN_SPACE_ROLES = [
  { key: OWNER_ROLE_KEY, name: "Owner", sortOrder: 0 },
  { key: MANAGER_ROLE_KEY, name: "Quản lý", sortOrder: 1 },
  { key: MEMBER_ROLE_KEY, name: "Thành viên", sortOrder: 2 },
  { key: VIEWER_ROLE_KEY, name: "Người xem", sortOrder: 3 },
] as const;
export type BuiltInSpaceRoleKey = (typeof BUILT_IN_SPACE_ROLES)[number]["key"];

export function isBuiltInSpaceRoleKey(key: unknown): key is BuiltInSpaceRoleKey {
  return BUILT_IN_SPACE_ROLES.some((role) => role.key === key);
}

export function builtInSpaceRoleName(key: BuiltInSpaceRoleKey): string {
  return BUILT_IN_SPACE_ROLES.find((role) => role.key === key)?.name ?? key;
}

/** Tên vai trò → slug a-z0-9- (bỏ dấu tiếng Việt), tối đa 40 ký tự. */
export function slugifyRoleName(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
}

/** Key cho vai trò tuỳ chỉnh mới: slug của tên, không trùng `taken` và không trùng key dựng sẵn. null = hết số. */
export function uniqueSpaceRoleKey(name: string, taken: ReadonlySet<string>): string | null {
  const base = slugifyRoleName(name) || "vai-tro";
  if (!taken.has(base) && !isBuiltInSpaceRoleKey(base)) return base;
  for (let i = 2; i < 1000; i++) {
    const candidate = `${base}-${i}`;
    if (!taken.has(candidate)) return candidate;
  }
  return null;
}

/**
 * Ma trận mặc định của vai trò dựng sẵn (trước khi lọc theo loại space). Theo chính sách 2026-10-21 (docs/AUTHZ.md):
 *  - Owner: mọi quyền (không sửa được).
 *  - Quản lý: mọi quyền TRỪ "Quản trị space" (xoá, cấu hình pipeline, toàn bộ Bán hàng…), "Xem hợp đồng & thanh toán
 *    khách" (OGS-58) và "Xem thông tin hoá đơn khách" (OGS-59) — 2 quyền này chỉ Owner + Kế toán.
 *  - Thành viên (2026-10-23, owner chốt): sửa / xoá CHỈ đồ CỦA MÌNH (việc, khách hàng, đơn hàng — mình tạo hoặc được
 *    giao / phụ trách); tạo việc, sprint, release, sheet, khách hàng, quyết định Discovery, bình luận; không
 *    cấu hình, không xếp lịch cho người khác, không xoá bình luận / hoạt động của người khác;
 *    Bán hàng = bộ của người bán (như DEFAULT_SALES_GRANTS.sale cũ): xem, đơn hàng, thu nợ, xem sổ quỹ + lập phiếu THU,
 *    xem kho (trước 2026-10-22 "sales.view" gồm cả kho — tách thành "sales.inventory.view", ai có vẫn giữ). Phiếu CHI
 *    tách thành "sales.cash.expense" (2026-10-22): space mới Thành viên không có; vai trò cũ có phiếu thu chi được giữ
 *    (prisma/migrate-space-perms-crm-2026-10-22.ts).
 *  - Người xem: chỉ xem (CRM: thấy tab đơn hàng / công nợ / kho, không thấy giá vốn / sổ quỹ).
 */
/** Quyền Quản lý KHÔNG có mặc định: quản trị space + 2 quyền chỉ Owner / Kế toán (OGS-58, OGS-59). */
const MANAGER_EXCLUDED: ReadonlySet<SpacePermission> = new Set<SpacePermission>(["space.manage", "customer.finance.view", "customer.billing.view"]);

const DEFAULT_ROLE_MATRIX: Record<BuiltInSpaceRoleKey, readonly SpacePermission[]> = {
  owner: ALL_SPACE_PERMISSIONS,
  // OGS-58 / OGS-59: "Xem hợp đồng & thanh toán khách", "Xem thông tin hoá đơn khách" mặc định chỉ Owner + Kế toán — Quản lý không có.
  manager: ALL_SPACE_PERMISSIONS.filter((key) => !MANAGER_EXCLUDED.has(key)),
  member: [
    "space.view",
    "issue.create",
    "issue.edit_own",
    "issue.delete_own",
    "issue.decide",
    "comment.create",
    "sprint.manage",
    "release.manage",
    "sheet.manage",
    "customer.create",
    "customer.edit_own",
    "customer.delete_own",
    "sales.view",
    "sales.orders.manage_own",
    "sales.debts.manage",
    "sales.cash.view",
    "sales.cash.manage",
    "sales.inventory.view",
  ],
  viewer: ["space.view", "sales.view", "sales.inventory.view"],
};

/** Ma trận mặc định của vai trò dựng sẵn cho 1 loại space (đã chuẩn hoá). */
export function defaultRolePermissions(roleKey: BuiltInSpaceRoleKey, spaceType: string | null | undefined): SpacePermission[] {
  return normalizeRolePermissions(DEFAULT_ROLE_MATRIX[roleKey], spaceType);
}

// ---------- Mức truy cập cũ → key mới ----------

/** Mức truy cập cũ (trước 2026-10-22). Mọi call site cũ vẫn chạy: read / create / edit / delete / manage. */
export type SpaceAccessLevel = "read" | "create" | "edit" | "delete" | "manage";
/** Key của permission scheme cũ (bảng PermissionScheme — đã ngừng đọc). Vẫn nhận làm `level`. */
export const LEGACY_SCHEME_KEYS = [
  "create_issue",
  "edit_issue",
  "delete_issue",
  "create_customer",
  "edit_customer",
  "delete_customer",
  "export_customer",
] as const;
export type LegacySchemeKey = (typeof LEGACY_SCHEME_KEYS)[number];
/** Tham số `level` của mọi helper kiểm quyền space: mức cũ, key scheme cũ, hoặc key quyền mới. */
export type AccessLevel = SpaceAccessLevel | LegacySchemeKey | SpacePermission;

const LEVEL_TO_PERMISSION: Readonly<Record<SpaceAccessLevel | LegacySchemeKey, SpacePermission>> = {
  read: "space.view",
  create: "issue.create",
  edit: "issue.edit",
  delete: "issue.delete",
  manage: "space.manage",
  create_issue: "issue.create",
  edit_issue: "issue.edit",
  delete_issue: "issue.delete",
  create_customer: "customer.create",
  edit_customer: "customer.edit",
  delete_customer: "customer.delete",
  export_customer: "customer.export",
};

/** level → key quyền mới. Chuỗi lạ lúc chạy → "space.manage" (chặt nhất sau Owner), không bao giờ mở rộng quyền. */
export function resolveSpacePermission(level: unknown): SpacePermission {
  if (typeof level !== "string") return "space.manage";
  if (Object.hasOwn(LEVEL_TO_PERMISSION, level)) return LEVEL_TO_PERMISSION[level as keyof typeof LEVEL_TO_PERMISSION];
  return isSpacePermission(level) ? level : "space.manage";
}
