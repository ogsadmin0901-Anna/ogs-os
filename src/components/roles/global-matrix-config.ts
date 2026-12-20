import { Activity, Award, Bell, Briefcase, CalendarCheck, ChartLine, ClipboardList, Gauge, LayoutGrid, MessageSquare, Network, Package, ShieldCheck, Target, Users, Wallet } from "lucide-react";
import { buildRows, type MatrixGroup, type MatrixRules, type SummaryHighlight } from "@/components/permissions/matrix-model";
import type { GroupIcon } from "@/components/permissions/permission-matrix";
import { PERMISSION_MODULES, PERMISSIONS } from "@/lib/rbac/catalog";
import type { Translate } from "@/i18n/translate";
import { globalModuleLabel, globalPermissionLabel } from "@/components/permissions/permission-labels";

export const GLOBAL_MODULE_ICONS: Readonly<Record<string, GroupIcon>> = {
  goals: Target,
  kpi: Gauge,
  quality: Award,
  attendance: CalendarCheck,
  budgets: Wallet,
  reviews: ClipboardList,
  org: Network,
  plans: ChartLine,
  activity: Activity,
  users: Users,
  roles: ShieldCheck,
  products: Package,
  notifications: Bell,
  chat: MessageSquare,
  spaces: LayoutGrid,
  hr: Briefcase,
  // OGS-186: nhóm Nhân sự gộp vào People.
  people: Briefcase,
};

export const GLOBAL_SUMMARY_HIGHLIGHTS = (t: Translate): readonly SummaryHighlight[] => ([{ key: "roles.manage", on: t("chinhPhanQuyen") }]);

export const GLOBAL_MATRIX_LEGEND = (t: Translate) => (t("cuaMinhGoalMinhLa"));

const OWN_SUFFIX = "_own";

/**
 * Nhóm ma trận theo module (thứ tự + nhãn theo catalog — DB có thể còn nhãn cũ), chỉ gồm quyền server trả về (đã sync vào
 * bảng Permission; setRolePermission từ chối key chưa có). Cặp "X_own" / "X" gộp 1 dòng.
 */
export function globalMatrixGroups(tMatrix: Translate, tPerm: Translate, available: ReadonlySet<string>): MatrixGroup[] {
  const ownOf = (key: string) => (available.has(`${key}${OWN_SUFFIX}`) ? `${key}${OWN_SUFFIX}` : undefined);
  return PERMISSION_MODULES.map((mod) => ({
    key: mod.key,
    label: globalModuleLabel(tPerm, mod.key),
    rows: buildRows(
      tMatrix,
      PERMISSIONS.filter((p) => p.module === mod.key && available.has(p.key)).map((p) => ({ key: p.key, label: globalPermissionLabel(tPerm, p.key) })),
      ownOf,
    ),
  })).filter((group) => group.rows.length > 0);
}

/** Quyền ngầm toàn app: chỉ cặp — có quyền "của người khác" thì có quyền "của mình". */
export function globalMatrixRules(tPerm: Translate, available: ReadonlySet<string>): MatrixRules {
  return {
    alwaysOn: [],
    impliedBy: (key) => {
      if (!key.endsWith(OWN_SUFFIX)) return [];
      const others = key.slice(0, -OWN_SUFFIX.length);
      return available.has(others) ? [others] : [];
    },
    labelOf: (key) => (PERMISSIONS.some((p) => p.key === key) ? globalPermissionLabel(tPerm, key) : key),
  };
}

/** "Thấy 7/12 menu" — số quyền xem menu (key `*.view`) đang có. */
export function menuCountPhrase(t: Translate, groups: readonly MatrixGroup[]): (effective: ReadonlySet<string>) => string[] {
  const viewKeys = groups.flatMap((group) => group.rows.flatMap((row) => (row.kind === "single" && row.key.endsWith(".view") ? [row.key] : [])));
  return (effective) => (viewKeys.length ? [t("thayMenu", { length: viewKeys.filter((key) => effective.has(key)).length, length2: viewKeys.length })] : []);
}
