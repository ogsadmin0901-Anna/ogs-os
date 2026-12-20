"use client";

import { useState } from "react";
import { Check, Search } from "lucide-react";
import { toast } from "sonner";
import { assignUserRoles } from "@/actions/roles";
import { normalizeSearch } from "@/components/permissions/matrix-model";
import { FALLBACK_ROLE_COLOR, type RoleColor } from "@/components/permissions/role-colors";
import { UserAvatar } from "@/components/ui/user-avatar";
import { UserCardTrigger } from "@/components/users/user-card/user-card-trigger";
import { actionErrorMessage } from "@/lib/action-error";
import { isCeoOnlyRole } from "@/lib/rbac/role-admin-model";
import { useTranslations } from "next-intl";

export interface AssignableRole {
  id: string;
  key: string;
  name: string;
  isAdmin: boolean;
  permKeys: readonly string[];
}

export interface AssignableUser {
  id: string;
  name: string;
  username: string;
  avatarUrl?: string | null;
  enumRole: string;
  roleIds: string[];
}

interface UserRoleAssignmentProps {
  roles: AssignableRole[];
  users: AssignableUser[];
  colors: ReadonlyMap<string, RoleColor>;
  canManage: boolean;
  currentUserId: string;
  isAdmin: boolean;
  /** OGS-168: CEO — người duy nhất gán / gỡ vai trò CEO và vai trò có quyền cấp lương. */
  isCeo: boolean;
}

const AVATAR = "h-7 w-7 rounded-full bg-gradient-to-br from-blue-500 to-blue-700 text-[11px] font-bold text-white";
const ALL = "__all__";
const NONE = "__none__";

/**
 * Gán role cho user (mỗi user nhiều role, quyền = hợp các role). Bấm chip role để gán / gỡ — lưu ngay bằng
 * assignUserRoles (đặt lại cả danh sách). Tìm theo tên, lọc theo role. Luật chống leo thang khớp actions/roles.ts.
 */
export function UserRoleAssignment({ roles, users, colors, canManage, currentUserId, isAdmin, isCeo }: UserRoleAssignmentProps) {
  const t = useTranslations("components.roles.userRoleAssignment");
  const [userRoles, setUserRoles] = useState<ReadonlyMap<string, ReadonlySet<string>>>(() => new Map(users.map((u) => [u.id, new Set(u.roleIds)])));
  const [prevUsers, setPrevUsers] = useState(users);
  const [query, setQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState(ALL);
  if (prevUsers !== users) {
    // Dữ liệu server mới (router.refresh) → đồng bộ lại.
    setPrevUsers(users);
    setUserRoles(new Map(users.map((u) => [u.id, new Set(u.roleIds)])));
  }

  const adminRoleIds = new Set(roles.filter((r) => r.isAdmin).map((r) => r.id));
  const ceoOnlyRoleIds = new Set(roles.filter((r) => isCeoOnlyRole(r)).map((r) => r.id));
  /** Vai trò người đang xem không gán / gỡ được: Admin (chỉ Admin), CEO / có quyền cấp lương (chỉ CEO). */
  const roleLockReason = (roleId: string): "admin" | "ceo" | null =>
    adminRoleIds.has(roleId) && !isAdmin ? "admin" : ceoOnlyRoleIds.has(roleId) && !isCeo ? "ceo" : null;
  const canAssignTo = (user: AssignableUser) =>
    canManage && (isAdmin || (user.id !== currentUserId && user.enumRole !== "ADMIN" && !user.roleIds.some((id) => adminRoleIds.has(id))));

  async function toggleUserRole(user: AssignableUser, roleId: string) {
    if (!canAssignTo(user) || roleLockReason(roleId)) return;
    const cur = userRoles.get(user.id) ?? new Set<string>();
    const next = new Set(cur);
    if (next.has(roleId)) next.delete(roleId);
    else next.add(roleId);
    setUserRoles((prev) => new Map(prev).set(user.id, next));
    try {
      await assignUserRoles(user.id, [...next]);
    } catch (err) {
      setUserRoles((prev) => new Map(prev).set(user.id, cur));
      toast.error(actionErrorMessage(err, t("ganRoleThatBai")));
    }
  }

  const assigned = (userId: string) => userRoles.get(userId) ?? new Set<string>();
  const q = normalizeSearch(query);
  const shown = users.filter((u) => {
    const set = assigned(u.id);
    if (roleFilter === NONE ? set.size > 0 : roleFilter !== ALL && !set.has(roleFilter)) return false;
    return !q || normalizeSearch(`${u.name} ${u.username}`).includes(q);
  });
  const chips = [
    { key: ALL, label: t("tatCa"), count: users.length, color: null as RoleColor | null },
    ...roles.map((r) => ({
      key: r.id,
      label: r.name,
      count: users.filter((u) => assigned(u.id).has(r.id)).length,
      color: colors.get(r.id) ?? FALLBACK_ROLE_COLOR,
    })),
    { key: NONE, label: t("chuaCoRole"), count: users.filter((u) => assigned(u.id).size === 0).length, color: null },
  ];

  return (
    <section aria-labelledby="assign-roles-heading" className="rounded-lg border border-slate-200 bg-white">
      <div className="border-b border-slate-100 px-4 py-3">
        <h2 id="assign-roles-heading" className="text-[13px] font-semibold text-slate-800">
          {t("ganRoleChoUser")}
        </h2>
        <p className="mt-0.5 text-[12px] text-slate-500">
          {t("moiUserCoTheGiu")}
        </p>
        <div className="mt-2.5 flex flex-wrap items-center gap-2">
          <div className="relative w-full sm:w-60">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" aria-hidden />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t("timUser")}
              aria-label={t("timUserB")}
              className="h-8 w-full rounded-md border border-slate-200 bg-white pl-8 pr-2 text-[13px] text-slate-800 outline-none transition-colors placeholder:text-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15"
            />
          </div>
          <div role="group" aria-label={t("locTheoRole")} className="-mx-1 flex max-w-full gap-1.5 overflow-x-auto px-1 py-0.5">
            {chips.map((chip) => {
              const active = roleFilter === chip.key;
              return (
                <button
                  key={chip.key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setRoleFilter(chip.key)}
                  className={`inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full border px-2.5 text-[12px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-500 ${
                    active ? "border-slate-800 bg-slate-800 text-white" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                  }`}
                >
                  {chip.color && <span aria-hidden className={`h-2 w-2 rounded-full ${chip.color.dot}`} />}
                  {chip.label}
                  <span className={`tabular-nums ${active ? "text-slate-200" : "text-slate-500"}`}>{chip.count}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <ul className="divide-y divide-slate-100">
        {shown.map((u) => {
          const set = assigned(u.id);
          const rowLocked = !canAssignTo(u);
          return (
            <li key={u.id}>
              <div className="flex flex-col gap-2 px-4 py-2.5 sm:flex-row sm:items-center sm:gap-3">
                <div className="flex min-w-0 items-center gap-2.5 sm:w-64 sm:shrink-0">
                  {/* Avatar / tên → thẻ hồ sơ */}
                  <UserCardTrigger userId={u.id} name={u.name} className="shrink-0">
                    <UserAvatar name={u.name} avatarUrl={u.avatarUrl} className={AVATAR} />
                  </UserCardTrigger>
                  <div className="min-w-0">
                    <p className="flex items-center gap-1.5 truncate text-[13px] font-medium text-slate-800">
                      <UserCardTrigger userId={u.id} name={u.name} className="rounded">
                        <span className="truncate hover:underline">{u.name}</span>
                      </UserCardTrigger>
                      {u.id === currentUserId && (
                        <span className="shrink-0 rounded-full border border-slate-200 bg-slate-50 px-1.5 text-[10px] font-semibold text-slate-600">{t("ban")}</span>
                      )}
                    </p>
                    <p className="truncate text-[12px] text-slate-500">@{u.username}</p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5" role="group" aria-label={t("roleCua", { name: u.name })}>
                  {roles.map((r) => {
                    const on = set.has(r.id);
                    const lockReason = roleLockReason(r.id);
                    const locked = rowLocked || lockReason !== null;
                    const color = colors.get(r.id) ?? FALLBACK_ROLE_COLOR;
                    return (
                      <button
                        key={r.id}
                        type="button"
                        aria-pressed={on}
                        disabled={locked}
                        onClick={() => toggleUserRole(u, r.id)}
                        title={locked ? (!canManage ? t("canQuyenQuanLyRole") : !rowLocked && lockReason === "ceo" ? t("chiCeoGanDuocRole") : t("chiAdminDoiDuocRole")) : on ? t("goRole", { name: r.name }) : t("ganRole", { name: r.name })}
                        className={`inline-flex h-7 items-center gap-1 rounded-full border px-2.5 text-[12px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-500 ${
                          on ? color.solid : "border-dashed border-slate-300 bg-white text-slate-500"
                        } ${locked ? "cursor-not-allowed opacity-60" : on ? "hover:opacity-90" : "hover:border-slate-400 hover:bg-slate-50 hover:text-slate-700"}`}
                      >
                        {on && <Check className="h-3 w-3" strokeWidth={3} aria-hidden />}
                        {r.name}
                      </button>
                    );
                  })}
                </div>
              </div>
            </li>
          );
        })}
        {shown.length === 0 && <li className="px-4 py-8 text-center text-[13px] text-slate-500">{t("khongCoUserNaoKhop")}</li>}
      </ul>
    </section>
  );
}
