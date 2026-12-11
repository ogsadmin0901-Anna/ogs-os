// Màu nhận diện vai trò — dùng chung cho tiêu đề cột ma trận, thẻ tóm tắt, chip lọc và badge ở tab Thành viên.
// Class viết nguyên chuỗi (Tailwind v4 quét chuỗi tĩnh).

import { isRoleColorKey, type RoleColorKey } from "@/lib/rbac/role-admin-model";
import type { Translate } from "@/i18n/translate";

export interface RoleColor {
  /** Chấm tròn đặc. */
  dot: string;
  /** Badge / chip: nền nhạt + viền + chữ. */
  badge: string;
  /** Chip đang chọn (nền đậm). */
  solid: string;
}

const VIOLET: RoleColor = {
  dot: "bg-violet-500",
  badge: "border-violet-200 bg-violet-50 text-violet-700",
  solid: "border-violet-600 bg-violet-600 text-white",
};
const BLUE: RoleColor = {
  dot: "bg-azure-500",
  badge: "border-azure-200 bg-azure-50 text-azure-700",
  solid: "border-azure-600 bg-azure-600 text-white",
};
const EMERALD: RoleColor = {
  dot: "bg-emerald-500",
  badge: "border-emerald-200 bg-emerald-50 text-emerald-700",
  solid: "border-emerald-600 bg-emerald-600 text-white",
};
const SLATE: RoleColor = {
  dot: "bg-slate-400",
  badge: "border-slate-200 bg-slate-50 text-slate-600",
  solid: "border-slate-600 bg-slate-600 text-white",
};
const AMBER: RoleColor = {
  dot: "bg-amber-500",
  badge: "border-amber-200 bg-amber-50 text-amber-800",
  solid: "border-amber-600 bg-amber-600 text-white",
};
const CYAN: RoleColor = {
  dot: "bg-cyan-500",
  badge: "border-cyan-200 bg-cyan-50 text-cyan-800",
  solid: "border-cyan-700 bg-cyan-700 text-white",
};
const ROSE: RoleColor = {
  dot: "bg-rose-500",
  badge: "border-rose-200 bg-rose-50 text-rose-700",
  solid: "border-rose-600 bg-rose-600 text-white",
};
const TEAL: RoleColor = {
  dot: "bg-teal-500",
  badge: "border-teal-200 bg-teal-50 text-teal-800",
  solid: "border-teal-700 bg-teal-700 text-white",
};

const CUSTOM_CYCLE: readonly RoleColor[] = [AMBER, CYAN, ROSE, TEAL];

/** Bảng màu chọn được ở ngăn chi tiết role (OGS-127) — key lưu ở cột role.color (ROLE_COLOR_KEYS). */
export const ROLE_COLOR_PALETTE: Readonly<Record<RoleColorKey, RoleColor>> = {
  violet: VIOLET,
  azure: BLUE,
  emerald: EMERALD,
  cyan: CYAN,
  amber: AMBER,
  teal: TEAL,
  rose: ROSE,
  slate: SLATE,
};

export const ROLE_COLOR_LABELS = (t: Translate): Readonly<Record<RoleColorKey, string>> => ({
  violet: t("tim"),
  azure: t("xanhDuong"),
  emerald: t("xanhLa"),
  cyan: t("xanhNgoc"),
  amber: t("vangCam"),
  teal: t("xanhMongKet"),
  rose: t("hongDo"),
  slate: t("xam"),
});

const SPACE_BUILT_IN: Readonly<Record<string, RoleColor>> = { owner: VIOLET, manager: BLUE, member: EMERALD, viewer: SLATE };
const GLOBAL_SYSTEM: Readonly<Record<string, RoleColor>> = { admin: VIOLET, qa: CYAN, dev: BLUE, sale: EMERALD, operation: AMBER };

/** Màu theo key vai trò: vai trò dựng sẵn cố định, vai trò tuỳ chỉnh xoay vòng theo thứ tự (`customIndex`). */
function pick(map: Readonly<Record<string, RoleColor>>, key: string, customIndex: number): RoleColor {
  return map[key] ?? CUSTOM_CYCLE[((customIndex % CUSTOM_CYCLE.length) + CUSTOM_CYCLE.length) % CUSTOM_CYCLE.length];
}

/** Map key → màu cho danh sách vai trò của 1 space (thứ tự = thứ tự hiển thị). */
export function spaceRoleColors(roles: readonly { key: string }[]): Map<string, RoleColor> {
  let custom = 0;
  return new Map(roles.map((role) => [role.key, SPACE_BUILT_IN[role.key] ?? pick(SPACE_BUILT_IN, role.key, custom++)]));
}

/** Màu tự tính (chưa chọn màu): Admin tím, system role theo key, role tự tạo xoay vòng. */
function autoGlobalColor(role: { key: string; isAdmin?: boolean }, customIndex: () => number): RoleColor {
  return role.isAdmin ? VIOLET : (GLOBAL_SYSTEM[role.key] ?? pick({}, role.key, customIndex()));
}

/**
 * Map id → màu cho role toàn app. Màu Admin đã chọn (cột color, OGS-127) thắng; chưa chọn → tự tính như trước (system role theo
 * key, role tự tạo xoay vòng — thứ tự xoay chỉ tính role chưa chọn màu và không phải system role).
 */
export function globalRoleColors(
  roles: readonly { id: string; key: string; isAdmin?: boolean; color?: string | null }[],
): Map<string, RoleColor> {
  let custom = 0;
  return new Map(
    roles.map((role) => [role.id, isRoleColorKey(role.color) ? ROLE_COLOR_PALETTE[role.color] : autoGlobalColor(role, () => custom++ + 1)]),
  );
}

export const FALLBACK_ROLE_COLOR = SLATE;
