// Nhãn quyền theo ngôn ngữ giao diện (OGS-130). Catalog (src/lib/rbac/catalog.ts, src/lib/space-permissions.ts) giữ nhãn tiếng
// Việt để đồng bộ bảng Permission; màn ma trận dịch theo key ở messages `common.permissionCatalog`. Dấu "." trong key quyền
// đổi thành "_" (next-intl coi "." là cấp lồng). Test permission-labels.test.ts kiểm mọi quyền đều có nhãn ở cả vi và en.

import type { Translate } from "@/i18n/translate";
import type { SpacePermissionGroup } from "@/lib/space-permissions";

/** Namespace messages của nhãn quyền — component lấy `useTranslations(PERMISSION_LABELS_NS)` rồi truyền vào các hàm dưới. */
export const PERMISSION_LABELS_NS = "common.permissionCatalog";

export const permissionMessageId = (key: string): string => key.replaceAll(".", "_");

/** Nhãn quyền toàn app (Vai trò & phân quyền ở Nhân sự). */
export function globalPermissionLabel(t: Translate, key: string): string {
  return t(`global.${permissionMessageId(key)}`);
}

/** Tên module quyền toàn app. */
export function globalModuleLabel(t: Translate, moduleKey: string): string {
  return t(`module.${moduleKey}`);
}

/** Nhãn quyền trong không gian. */
export function spacePermissionText(t: Translate, key: string): string {
  return t(`space.${permissionMessageId(key)}.label`);
}

/** Catalog quyền không gian theo nhóm → bản đã dịch nhãn nhóm, nhãn + gợi ý từng quyền. */
export function localizeSpaceCatalog(t: Translate, catalog: readonly SpacePermissionGroup[]): SpacePermissionGroup[] {
  return catalog.map((group) => ({
    ...group,
    label: t(`spaceGroup.${group.key}`),
    permissions: group.permissions.map((def) => ({
      ...def,
      label: spacePermissionText(t, def.key),
      hint: def.hint ? t(`space.${permissionMessageId(def.key)}.hint`) : undefined,
    })),
  }));
}
