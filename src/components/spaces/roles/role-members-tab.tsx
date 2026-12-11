"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Search, UserMinus, X } from "lucide-react";
import { toast } from "sonner";
import { removeSpaceMember } from "@/actions/spaces";
import { addSpaceMemberWithRole, setMemberRole, type SpacePermissionSettings, type SpaceRoleMemberView, type SpaceRoleView } from "@/actions/space-roles";
import { CustomSelect } from "@/components/custom-select";
import { BTN_PRIMARY, BTN_SECONDARY } from "@/components/goals/goal-modal";
import { normalizeSearch } from "@/components/permissions/matrix-model";
import { FALLBACK_ROLE_COLOR, spaceRoleColors, type RoleColor } from "@/components/permissions/role-colors";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { UserAvatar } from "@/components/ui/user-avatar";
import { PresenceDot } from "@/components/users/online-dot";
import { UserCardTrigger } from "@/components/users/user-card/user-card-trigger";
import { actionErrorMessage } from "@/lib/action-error";
import { MEMBER_ROLE_KEY, OWNER_ROLE_KEY } from "@/lib/space-permissions";
import { useTranslations } from "next-intl";
import type { Translate } from "@/i18n/translate";

export interface PickerUser {
  id: string;
  name: string;
  username: string;
  avatarUrl: string | null;
}

interface RoleMembersTabProps {
  spaceId: string;
  settings: SpacePermissionSettings;
  users: PickerUser[];
  patchMembers: (update: (members: SpaceRoleMemberView[]) => SpaceRoleMemberView[]) => void;
  reload: () => Promise<void>;
}

const OWNER_ONLY_HINT = (t: Translate) => (t("chiOwnerCuaSpaceHoac"));
const LAST_OWNER_HINT = (t: Translate) => (t("spacePhaiConItNhat"));
const SELF_HINT = (t: Translate) => (t("doiVaiTroCuaChinh"));
const AVATAR_SM = "h-5 w-5 rounded-full bg-gradient-to-br from-blue-500 to-blue-700 text-[9px] font-bold text-white";
const AVATAR_MD = "h-7 w-7 sm:h-8 sm:w-8 rounded-full bg-gradient-to-br from-blue-500 to-blue-700 text-[11px] font-bold text-white";
const ALL = "__all__";

type Pending = { kind: "role"; member: SpaceRoleMemberView; roleKey: string } | { kind: "remove"; member: SpaceRoleMemberView };

/** Vai trò có quyền quản trị space (đổi sang vai trò không có → người đang tự đổi sẽ mất trang này). */
function canManageWith(role: SpaceRoleView | undefined): boolean {
  return !!role && (role.locked || role.permissions.includes("space.manage"));
}

const dot = (color: RoleColor) => <span aria-hidden className={`h-2 w-2 shrink-0 rounded-full ${color.dot}`} />;

/**
 * Tab "Thành viên": ai trong space, giữ vai trò gì (màu theo vai trò); tìm, lọc theo vai trò, đổi vai trò hàng loạt;
 * thêm / gỡ thành viên. Luật Owner hiện ngay trên hàng (server vẫn kiểm lại).
 */
export function RoleMembersTab({ spaceId, settings, users, patchMembers, reload }: RoleMembersTabProps) {
  const t = useTranslations("components.spaces.roles.roleMembersTab");
  const router = useRouter();
  const { roles, members, viewer } = settings;
  const roleByKey = new Map(roles.map((r) => [r.key, r]));
  const colors = useMemo(() => spaceRoleColors(roles), [roles]);
  const colorOf = (key: string) => colors.get(key) ?? FALLBACK_ROLE_COLOR;
  const ownerCount = members.filter((m) => m.isOwner).length;
  const [newUserId, setNewUserId] = useState("");
  const [newRoleKey, setNewRoleKey] = useState(MEMBER_ROLE_KEY);
  const [adding, setAdding] = useState(false);
  const [pending, setPending] = useState<Pending | null>(null);
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState(ALL);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [bulkRoleKey, setBulkRoleKey] = useState(MEMBER_ROLE_KEY);
  const [bulkBusy, setBulkBusy] = useState(false);

  const memberIds = new Set(members.map((m) => m.userId));
  const userOptions = users
    .filter((u) => !memberIds.has(u.id))
    .map((u) => ({ value: u.id, label: `${u.name} (@${u.username})`, leading: <UserAvatar name={u.name} avatarUrl={u.avatarUrl} className={AVATAR_SM} /> }));
  const assignableRoles = roles.filter((r) => r.key !== OWNER_ROLE_KEY || viewer.canAssignOwner);
  const roleOptions = (list: SpaceRoleView[]) => list.map((r) => ({ value: r.key, label: r.name, leading: dot(colorOf(r.key)) }));

  const lockOf = (member: SpaceRoleMemberView) => {
    const lastOwner = member.isOwner && ownerCount <= 1;
    const ownerLocked = member.isOwner && !viewer.canAssignOwner;
    // Người xem không gán / gỡ được Owner → lý do đó trước (dù đây cũng là Owner cuối cùng).
    return { locked: lastOwner || ownerLocked, ownerLocked, hint: ownerLocked ? OWNER_ONLY_HINT(t) : lastOwner ? LAST_OWNER_HINT(t) : undefined };
  };
  const selectable = (member: SpaceRoleMemberView) => !lockOf(member).locked && member.userId !== viewer.userId;

  const countByRole = new Map<string, number>();
  for (const m of members) countByRole.set(m.roleKey, (countByRole.get(m.roleKey) ?? 0) + 1);
  const q = normalizeSearch(query);
  const shown = members.filter(
    (m) => (roleFilter === ALL || m.roleKey === roleFilter) && (!q || normalizeSearch(`${m.name} ${m.username}`).includes(q)),
  );
  const shownSelectable = shown.filter(selectable);
  const selectedShown = shownSelectable.filter((m) => selected.has(m.userId));
  const allShownSelected = shownSelectable.length > 0 && selectedShown.length === shownSelectable.length;

  /** Người đang xem tự đổi vai trò / tự rời space → mất quyền quản trị (trừ global ADMIN). */
  function losesManage(member: SpaceRoleMemberView, nextRoleKey: string | null): boolean {
    if (member.userId !== viewer.userId || viewer.isAdmin) return false;
    return nextRoleKey === null || !canManageWith(roleByKey.get(nextRoleKey));
  }

  async function changeRole(member: SpaceRoleMemberView, roleKey: string) {
    const role = roleByKey.get(roleKey);
    if (!role || roleKey === member.roleKey) return;
    // Lạc quan: đổi ngay trên hàng; lỗi → trả lại vai trò cũ + báo câu của server.
    patchMembers((list) =>
      list.map((m) => (m.userId === member.userId ? { ...m, roleKey, roleName: role.name, assigned: true, isOwner: roleKey === OWNER_ROLE_KEY } : m)),
    );
    try {
      await setMemberRole(spaceId, member.userId, roleKey);
      toast.success(`${member.name} → ${role.name}`);
    } catch (err) {
      patchMembers((list) => list.map((m) => (m.userId === member.userId ? member : m)));
      toast.error(actionErrorMessage(err, t("khongDoiDuocVaiTro")));
      return;
    }
    await reload();
  }

  function requestRole(member: SpaceRoleMemberView, roleKey: string) {
    if (losesManage(member, roleKey)) setPending({ kind: "role", member, roleKey });
    else void changeRole(member, roleKey);
  }

  async function remove(member: SpaceRoleMemberView) {
    try {
      await removeSpaceMember(spaceId, member.userId);
      toast.success(t("daGoKhoiSpace", { name: member.name }));
    } catch (err) {
      toast.error(actionErrorMessage(err, t("khongGoDuocThanhVien")));
      return;
    }
    // Tự rời space (không phải ADMIN) → không còn xem được space nữa.
    if (losesManage(member, null)) router.push("/spaces");
    else await reload();
  }

  async function confirmPending() {
    if (!pending) return;
    setBusy(true);
    if (pending.kind === "role") await changeRole(pending.member, pending.roleKey);
    else await remove(pending.member);
    setBusy(false);
    setPending(null);
  }

  async function handleAdd() {
    if (!newUserId) return;
    setAdding(true);
    try {
      const added = await addSpaceMemberWithRole(spaceId, newUserId, newRoleKey);
      toast.success(t("daThem", { name: added.name, roleName: added.roleName }));
      setNewUserId("");
      await reload();
    } catch (err) {
      toast.error(actionErrorMessage(err, t("khongThemDuocThanhVien")));
    } finally {
      setAdding(false);
    }
  }

  function toggleSelected(userId: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(userId)) next.delete(userId);
      else next.add(userId);
      return next;
    });
  }

  function toggleAllShown() {
    setSelected((prev) => {
      const next = new Set(prev);
      for (const m of shownSelectable) {
        if (allShownSelected) next.delete(m.userId);
        else next.add(m.userId);
      }
      return next;
    });
  }

  /** Đổi vai trò hàng loạt: gọi setMemberRole lần lượt (server kiểm luật Owner từng người), báo kết quả gộp. */
  async function applyBulk() {
    const role = roleByKey.get(bulkRoleKey);
    const targets = members.filter((m) => selected.has(m.userId) && selectable(m) && m.roleKey !== bulkRoleKey);
    if (!role || bulkBusy) return;
    if (targets.length === 0) {
      toast.info(t("nhungNguoiDaChonDeu", { name: role.name }));
      return;
    }
    setBulkBusy(true);
    let ok = 0;
    const errors: string[] = [];
    for (const member of targets) {
      try {
        await setMemberRole(spaceId, member.userId, bulkRoleKey);
        ok++;
      } catch (err) {
        errors.push(`${member.name}: ${actionErrorMessage(err, t("khongDoiDuocVaiTro"))}`);
      }
    }
    if (ok > 0) toast.success(t("daDoiNguoiSang", { ok, name: role.name }));
    for (const message of errors) toast.error(message);
    setSelected(new Set());
    setBulkBusy(false);
    await reload();
  }

  const confirmText = pendingText(t, pending, roleByKey, losesManage);
  const filterChips = [
    { key: ALL, label: t("tatCa"), count: members.length, color: null as RoleColor | null },
    ...roles.map((r) => ({ key: r.key, label: r.name, count: countByRole.get(r.key) ?? 0, color: colorOf(r.key) })),
  ];

  return (
    <div className="space-y-4">
      <section aria-labelledby="add-member-heading" className="rounded-lg border border-slate-200 bg-white px-4 py-3">
        <h2 id="add-member-heading" className="text-[13px] font-semibold text-slate-800">{t("themThanhVien")}</h2>
        <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="min-w-0 sm:w-72">
            <CustomSelect
              size="sm"
              value={newUserId}
              onChange={setNewUserId}
              options={userOptions}
              placeholder={userOptions.length ? t("chonNguoiDung") : t("moiNguoiDungDaO")}
              disabled={userOptions.length === 0 || adding}
              aria-label={t("nguoiDungCanThem")}
            />
          </div>
          <div className="min-w-0 sm:w-48">
            <CustomSelect size="sm" value={newRoleKey} onChange={setNewRoleKey} options={roleOptions(assignableRoles)} disabled={adding} aria-label={t("vaiTroCuaThanhVien")} />
          </div>
          <button type="button" onClick={handleAdd} disabled={!newUserId || adding} className={`${BTN_PRIMARY} h-8 px-4 text-[12px]`}>
            {adding ? t("dangThem") : t("them")}
          </button>
        </div>
      </section>

      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-full sm:w-60">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" aria-hidden />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t("timThanhVien")}
              aria-label={t("timThanhVienB")}
              className="h-8 w-full rounded-md border border-slate-200 bg-white pl-8 pr-2 text-[13px] text-slate-800 outline-none transition-colors placeholder:text-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15"
            />
          </div>
          <div role="group" aria-label={t("locTheoVaiTro")} className="-mx-1 flex max-w-full gap-1.5 overflow-x-auto px-1 py-0.5">
            {filterChips.map((chip) => {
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
                  {chip.color && dot(chip.color)}
                  {chip.label}
                  <span className={`tabular-nums ${active ? "text-slate-200" : "text-slate-500"}`}>{chip.count}</span>
                </button>
              );
            })}
          </div>
        </div>

        {selected.size > 0 && (
          <div
            role="region"
            aria-label={t("doiVaiTroHangLoat")}
            className="flex flex-wrap items-center gap-2 rounded-lg border border-blue-200 bg-blue-50/70 px-3 py-2"
          >
            <span className="text-[13px] font-semibold text-blue-900">{t("daChonNguoi", { size: selected.size })}</span>
            <span className="text-[13px] text-blue-900">→</span>
            <div className="w-44">
              <CustomSelect
                size="sm"
                value={bulkRoleKey}
                onChange={setBulkRoleKey}
                options={roleOptions(assignableRoles)}
                disabled={bulkBusy}
                aria-label={t("vaiTroMoiChoNguoi")}
              />
            </div>
            <button type="button" onClick={applyBulk} disabled={bulkBusy} className={`${BTN_PRIMARY} h-8 px-3 text-[12px]`}>
              {bulkBusy ? t("dangDoi") : t("doiVaiTro")}
            </button>
            <button type="button" onClick={() => setSelected(new Set())} disabled={bulkBusy} className={`${BTN_SECONDARY} h-8 gap-1 text-[12px] hover:bg-blue-100`}>
              <X className="h-3.5 w-3.5" aria-hidden />
              {t("boChon")}
            </button>
          </div>
        )}

        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
          <table className="w-full text-[13px]">
            <caption className="sr-only">{t("thanhVienCuaSpaceVa")}</caption>
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50">
                <th scope="col" className="w-9 py-2.5 pl-3 pr-1 text-left sm:pl-4">
                  <input
                    type="checkbox"
                    aria-label={t("chonMoiThanhVienDang")}
                    checked={allShownSelected}
                    disabled={shownSelectable.length === 0 || bulkBusy}
                    onChange={toggleAllShown}
                    className="h-4 w-4 cursor-pointer rounded border-slate-300 accent-blue-600 disabled:cursor-not-allowed disabled:opacity-40"
                  />
                </th>
                <th scope="col" className="px-2 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  {t("thanhVien")} <span className="font-medium normal-case tracking-normal">({shown.length}{shown.length !== members.length ? `/${members.length}` : ""})</span>
                </th>
                <th scope="col" className="px-2 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-500">{t("vaiTro")}</th>
                <th scope="col" className="w-10 px-2 py-2.5"><span className="sr-only">{t("thaoTac")}</span></th>
              </tr>
            </thead>
            <tbody>
              {shown.map((member) => {
                const lock = lockOf(member);
                const isSelf = member.userId === viewer.userId;
                const options = roleOptions(member.isOwner ? roles : assignableRoles);
                return (
                  <tr key={member.userId} className={`border-b border-slate-100 last:border-0 ${selected.has(member.userId) ? "bg-blue-50/50" : "hover:bg-slate-50/60"}`}>
                    <td className="py-2.5 pl-3 pr-1 align-middle sm:pl-4">
                      <input
                        type="checkbox"
                        aria-label={t("chon", { name: member.name })}
                        title={lock.hint ?? (isSelf ? SELF_HINT(t) : undefined)}
                        checked={selected.has(member.userId)}
                        disabled={!selectable(member) || bulkBusy}
                        onChange={() => toggleSelected(member.userId)}
                        className="h-4 w-4 cursor-pointer rounded border-slate-300 accent-blue-600 disabled:cursor-not-allowed disabled:opacity-30"
                      />
                    </td>
                    <td className="max-w-0 px-2 py-2.5">
                      <div className="flex min-w-0 items-center gap-2 sm:gap-2.5">
                        <UserCardTrigger userId={member.userId} name={member.name} className="shrink-0">
                          <UserAvatar name={member.name} avatarUrl={member.avatarUrl} className={AVATAR_MD}>
                            <PresenceDot userId={member.userId} />
                          </UserAvatar>
                        </UserCardTrigger>
                        <div className="min-w-0">
                          <p className="flex flex-wrap items-center gap-x-1.5 font-medium text-slate-800">
                            <UserCardTrigger userId={member.userId} name={member.name}>
                              <span className="line-clamp-2 break-words hover:underline">{member.name}</span>
                            </UserCardTrigger>
                            {isSelf && (
                              <span className="shrink-0 rounded-full border border-slate-200 bg-slate-50 px-1.5 text-[10px] font-semibold text-slate-600">{t("ban")}</span>
                            )}
                          </p>
                          <p className="truncate text-[12px] text-slate-500">@{member.username}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-2 py-2.5 align-middle">
                      <div className="w-[136px] sm:w-[220px]" title={lock.hint}>
                        <CustomSelect
                          size="sm"
                          value={member.roleKey}
                          onChange={(key) => requestRole(member, key)}
                          options={options}
                          disabled={lock.locked || bulkBusy}
                          aria-label={t("vaiTroCua", { name: member.name })}
                        />
                      </div>
                      {lock.hint ? (
                        <p className="mt-1 text-[11px] text-slate-500">{lock.ownerLocked ? t("chiOwnerAdminDoiDuoc") : t("ownerCuoiCung")}</p>
                      ) : !member.assigned ? (
                        <p className="mt-1 text-[11px] text-amber-700" title={t("thanhVienChuaDuocGan")}>
                          {t("chuaGanTheo", { roleName: member.roleName })}
                        </p>
                      ) : null}
                    </td>
                    <td className="px-2 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => setPending({ kind: "remove", member })}
                        disabled={lock.locked || bulkBusy}
                        aria-label={t("goKhoiSpace", { name: member.name })}
                        title={lock.hint ?? t("goKhoiSpace", { name: member.name })}
                        className="rounded p-1.5 text-slate-500 transition-colors hover:bg-red-50 hover:text-red-600 disabled:cursor-not-allowed disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-slate-500"
                      >
                        <UserMinus className="h-4 w-4" aria-hidden />
                      </button>
                    </td>
                  </tr>
                );
              })}
              {shown.length === 0 && (
                <tr>
                  <td colSpan={4} className="px-4 py-8 text-center text-[13px] text-slate-500">
                    {t("khongCoThanhVienNao")}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <ConfirmDialog
        open={pending !== null}
        title={confirmText.title}
        description={confirmText.description}
        confirmLabel={confirmText.confirm}
        cancelLabel={t("huy")}
        variant="danger"
        busy={busy}
        busyLabel={t("dangXuLy")}
        onConfirm={confirmPending}
        onCancel={() => setPending(null)}
      />
    </div>
  );
}

function pendingText(t: Translate, 
  pending: Pending | null,
  roleByKey: Map<string, SpaceRoleView>,
  losesManage: (member: SpaceRoleMemberView, nextRoleKey: string | null) => boolean,
): { title: string; description?: string; confirm: string } {
  if (!pending) return { title: "", confirm: t("xacNhan") };
  if (pending.kind === "role") {
    const name = roleByKey.get(pending.roleKey)?.name ?? pending.roleKey;
    return {
      title: t("doiVaiTroCuaBan", { name }),
      description: t("vaiTroKhongCoQuyen", { name }),
      confirm: t("doiVaiTro"),
    };
  }
  const self = losesManage(pending.member, null);
  return {
    title: self ? t("roiKhoiSpace") : t("goKhoiSpaceB", { name: pending.member.name }),
    description: self
      ? t("banSeMatQuyenTruy")
      : t("seMatQuyenTruyCap", { name: pending.member.name }),
    confirm: self ? t("roiSpace") : t("goThanhVien"),
  };
}
