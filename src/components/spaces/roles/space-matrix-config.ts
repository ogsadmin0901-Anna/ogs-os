import { Contact, ListChecks, Settings2, ShoppingCart } from "lucide-react";
import type { GroupIcon } from "@/components/permissions/permission-matrix";
import { buildRows, type MatrixGroup, type MatrixRules, type SummaryHighlight } from "@/components/permissions/matrix-model";
import { OWN_PERMISSION, permissionImpliedBy, spacePermissionLabel, type SpacePermission, type SpacePermissionGroup } from "@/lib/space-permissions";
import type { Translate } from "@/i18n/translate";

/** Nhãn nhóm trên ma trận (catalog dùng nhãn ngắn "CRM" / "Bán hàng"). */
export const SPACE_GROUP_LABELS = (t: Translate): Readonly<Record<string, string>> => ({
  general: t("chung"),
  work: t("congViec"),
  crm: t("khachHangCRM"),
  sales: t("banHangCRM"),
});

export const SPACE_GROUP_ICONS: Readonly<Record<string, GroupIcon>> = {
  general: Settings2,
  work: ListChecks,
  crm: Contact,
  sales: ShoppingCart,
};

/** Quyền then chốt nêu trong thẻ tóm tắt vai trò. */
export const SPACE_SUMMARY_HIGHLIGHTS = (t: Translate): readonly SummaryHighlight[] => ([
  { key: "space.manage", on: t("quanTriSpace"), off: t("khongQuanTriSpace") },
]);

/** Nhóm hiện thanh đếm trong thẻ tóm tắt ("Chung" đã nằm trong câu "Quản trị space"). */
export const SPACE_METER_GROUPS: readonly string[] = ["work", "crm", "sales"];

/** Chú thích dưới thanh công cụ ma trận. */
export const SPACE_MATRIX_LEGEND = (t: Translate) => (t("cuaMinhViecKhachHang"));

const ownOf = (key: string): string | undefined => OWN_PERMISSION[key as SpacePermission];

/** Catalog theo nhóm của loại space → nhóm ma trận (cặp của mình / người khác gộp 1 dòng). */
export function spaceMatrixGroups(t: Translate, tMatrix: Translate, catalog: readonly SpacePermissionGroup[]): MatrixGroup[] {
  const labels = SPACE_GROUP_LABELS(t);
  return catalog.map((group) => ({
    key: group.key,
    label: labels[group.key] ?? group.label,
    shortLabel: group.label,
    rows: buildRows(tMatrix, group.permissions, ownOf),
  }));
}

/** `labelOf` mặc định = nhãn tiếng Việt của catalog; màn ma trận truyền nhãn đã dịch (permission-labels). */
export function spaceMatrixRules(lockedPermissions: readonly string[], labelOf: (key: string) => string = spacePermissionLabel): MatrixRules {
  return { alwaysOn: lockedPermissions, impliedBy: permissionImpliedBy, labelOf };
}
