import { Contact, ListChecks, Settings2, ShoppingCart } from "lucide-react";
import type { GroupIcon } from "@/components/permissions/permission-matrix";
import { buildRows, type MatrixGroup, type MatrixRules, type SummaryHighlight } from "@/components/permissions/matrix-model";
import { OWN_PERMISSION, permissionImpliedBy, spacePermissionLabel, type SpacePermission, type SpacePermissionGroup } from "@/lib/space-permissions";

/** Nhãn nhóm trên ma trận (catalog dùng nhãn ngắn "CRM" / "Bán hàng"). */
export const SPACE_GROUP_LABELS: Readonly<Record<string, string>> = {
  general: "Chung",
  work: "Công việc",
  crm: "Khách hàng (CRM)",
  sales: "Bán hàng (CRM)",
};

export const SPACE_GROUP_ICONS: Readonly<Record<string, GroupIcon>> = {
  general: Settings2,
  work: ListChecks,
  crm: Contact,
  sales: ShoppingCart,
};

/** Quyền then chốt nêu trong thẻ tóm tắt vai trò. */
export const SPACE_SUMMARY_HIGHLIGHTS: readonly SummaryHighlight[] = [
  { key: "space.manage", on: "Quản trị space", off: "Không quản trị space" },
];

/** Nhóm hiện thanh đếm trong thẻ tóm tắt ("Chung" đã nằm trong câu "Quản trị space"). */
export const SPACE_METER_GROUPS: readonly string[] = ["work", "crm", "sales"];

/** Chú thích dưới thanh công cụ ma trận. */
export const SPACE_MATRIX_LEGEND =
  "“Của mình” = việc / khách hàng / đơn hàng mình tạo, được giao hoặc phụ trách · “Tất cả” = cả của người khác · “tự có” = có sẵn nhờ quyền khác của vai trò.";

const ownOf = (key: string): string | undefined => OWN_PERMISSION[key as SpacePermission];

/** Catalog theo nhóm của loại space → nhóm ma trận (cặp của mình / người khác gộp 1 dòng). */
export function spaceMatrixGroups(catalog: readonly SpacePermissionGroup[]): MatrixGroup[] {
  return catalog.map((group) => ({
    key: group.key,
    label: SPACE_GROUP_LABELS[group.key] ?? group.label,
    shortLabel: group.label,
    rows: buildRows(group.permissions, ownOf),
  }));
}

export function spaceMatrixRules(lockedPermissions: readonly string[]): MatrixRules {
  return { alwaysOn: lockedPermissions, impliedBy: permissionImpliedBy, labelOf: spacePermissionLabel };
}
