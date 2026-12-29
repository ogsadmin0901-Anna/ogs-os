import type { SalesPermission } from "@/lib/sales/permissions";
import { spaceFrameOf } from "@/lib/spaces/space-frame-model";

// Mục (tab) của space CRM + menu CRM của app (EXC-1468). THUẦN — test: crm-tabs.test.ts.
// Một nguồn cho cả Web (layout space ẩn tab trên thanh tab) và API app: mục nào Web ẩn thì app cũng ẩn. Đường dẫn (suffix)
// khớp src/components/spaces/space-tab-nav.tsx (test kiểm). Bản arena còn tab Bán hàng (đơn hàng, công nợ, thu chi, hạch
// toán, kho, nhà cung cấp, đối tác retail, Clubs, Agent Sales, Báo cáo) — đã bỏ cùng phần Bán hàng.

/** Suffix tab bị ẩn khi vai trò thiếu quyền. CRM lõi không có tab nào cần quyền riêng (mọi thành viên space CRM thấy hết). */
export function hiddenSalesTabs(permissions: readonly SalesPermission[] | null): string[] {
  void permissions;
  return [];
}

/**
 * Tab CRM chỉ có trên Web, không vào menu app. Kanban khách hàng (EXC-1953) đã bỏ (OGS-16).
 * "/board" — Board 6 cột trạng thái việc (OGS-35), app chưa có màn này. "/projects" — Dự án khách (OGS-131): app đã có tab Dự án riêng.
 */
export const WEB_ONLY_CRM_TABS: readonly string[] = ["/board", "/projects"];

// ---------- Menu CRM của app (tên tiếng Việt + nhóm chỉ dùng trên app; Web giữ nguyên thanh tab) ----------

export const CRM_MENU_GROUPS = [
  { key: "customers", label: "Khách hàng" },
  { key: "sales", label: "Bán hàng" },
  { key: "other", label: "Khác" },
] as const;

export type CrmMenuGroupKey = (typeof CRM_MENU_GROUPS)[number]["key"];

export interface CrmMenuItem {
  key: string;
  label: string;
  group: CrmMenuGroupKey;
  /** Suffix sau /spaces/<id> trên Web ("" = Backlog), vd "/debts". */
  webPath: string;
  /** true = app có màn xem riêng; false = app mở trang Web trong trình duyệt. */
  native: boolean;
}

export interface CrmMenuGroup {
  key: CrmMenuGroupKey;
  label: string;
  items: CrmMenuItem[];
}

/** Mục CRM theo nhóm và thứ tự hiển thị trên app (spec EXC-1468 mục 6; EXC-1564 thêm Dashboard). */
export const CRM_MENU_ITEMS: readonly CrmMenuItem[] = [
  { key: "customers", label: "Khách hàng", group: "customers", webPath: "/customers", native: true },
  // OGS-237: bỏ mục Chiến dịch (khớp thanh tab Web).
  { key: "timeline", label: "Timeline", group: "customers", webPath: "/timeline", native: false },
  // OGS-276: tên hiển thị "Tình trạng KH" (đường dẫn /pipeline giữ nguyên).
  { key: "pipeline", label: "Tình trạng KH", group: "sales", webPath: "/pipeline", native: true },
  { key: "sheets", label: "Sheets", group: "sales", webPath: "/sheets", native: false },
  { key: "backlog", label: "Backlog", group: "other", webPath: "", native: false },
  // Dashboard = Khai thác KH (dashboard lead) + biểu đồ công việc.
  { key: "dashboard", label: "Dashboard", group: "other", webPath: "/dashboard", native: false },
  { key: "search", label: "Tìm kiếm", group: "other", webPath: "/search", native: false },
  // OGS-238: bỏ mục Cài đặt (khớp thanh tab Web — cài đặt space mở từ Hệ thống → Không gian).
];

/**
 * Menu theo nhóm sau khi bỏ mục bị ẩn theo quyền (cùng luật với Web); nhóm không còn mục nào bị bỏ.
 * OGS-381: truyền `space` → chỉ space Clients có menu CRM (cùng luật thanh tab Web — space-frame-model.ts): space FIN và space loại CRM khác
 * Clients trả [] (không có tab Khách hàng / CRM — khách hàng xem ở Khách hàng Studio của space Clients).
 * Lưu ý (29/12): hiện chưa có route nào gọi hàm này — app lấy menu qua GET /me (v63Menu + bottomTabs; link Khách hàng tính bằng
 * spaceEntryHref / spacesFor, đã chỉ mở space Clients). Luật ở đây để API menu CRM sau này dùng đúng khung.
 */
export function crmMenu(
  permissions: readonly SalesPermission[] | null,
  space?: { type?: string | null; key?: string | null } | null,
): CrmMenuGroup[] {
  if (space !== undefined && spaceFrameOf(space) !== "clients") return [];
  const hidden = new Set(hiddenSalesTabs(permissions));
  const visible = CRM_MENU_ITEMS.filter((item) => !hidden.has(item.webPath));
  return CRM_MENU_GROUPS.map((g) => ({ key: g.key, label: g.label, items: visible.filter((i) => i.group === g.key) })).filter(
    (g) => g.items.length > 0,
  );
}
