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
import { UserCardTrigger } from "@/components/users/user-card/user-card-trigger";
import { actionErrorMessage } from "@/lib/action-error";
import { MEMBER_ROLE_KEY, OWNER_ROLE_KEY } from "@/lib/space-permissions";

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

const OWNER_ONLY_HINT = "Chỉ Owner của space hoặc Admin mới gán / gỡ vai trò Owner";
const LAST_OWNER_HINT = "Space phải còn ít nhất 1 Owner";
const SELF_HINT = "Đổi vai trò của chính bạn ở ô chọn trên hàng";
const AVATAR_SM = "h-5 w-5 rounded-full bg-gradient-to-br from-blue-500 to-indigo-600 text-[9px] font-bold text-white";
const AVATAR_MD = "h-7 w-7 sm:h-8 sm:w-8 rounded-full bg-gradient-to-br from-blue-500 to-indigo-600 text-[11px] font-bold text-white";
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
    return { locked: lastOwner || ownerLocked, ownerLocked, hint: ownerLocked ? OWNER_ONLY_HINT : lastOwner ? LAST_OWNER_HINT : undefined };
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
      toast.error(actionErrorMessage(err, "Không đổi được vai trò"));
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
      toast.success(`Đã gỡ ${member.name} khỏi space`);
    } catch (err) {
      toast.error(actionErrorMessage(err, "Không gỡ được thành viên"));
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
      toast.success(`Đã thêm ${added.name} (${added.roleName})`);
      setNewUserId("");
      await reload();
    } catch (err) {
      toast.error(actionErrorMessage(err, "Không thêm được thành viên"));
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
      toast.info(`Những người đã chọn đều đang là ${role.name}`);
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
        errors.push(`${member.name}: ${actionErrorMessage(err, "Không đổi được vai trò")}`);
      }
    }
    if (ok > 0) toast.success(`Đã đổi ${ok} người sang ${role.name}`);
    for (const message of errors) toast.error(message);
    setSelected(new Set());
    setBulkBusy(false);
    await reload();
  }

  const confirmText = pendingText(pending, roleByKey, losesManage);
  const filterChips = [
    { key: ALL, label: "Tất cả", count: members.length, color: null as RoleColor | null },
    ...roles.map((r) => ({ key: r.key, label: r.name, count: countByRole.get(r.key) ?? 0, color: colorOf(r.key) })),
  ];

  return (
    <div className="space-y-4">
      <section aria-labelledby="add-member-heading" className="rounded-lg border border-slate-200 bg-white px-4 py-3">
        <h2 id="add-member-heading" className="text-[13px] font-semibold text-slate-800">Thêm thành viên</h2>
        <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="min-w-0 sm:w-72">
            <CustomSelect
              size="sm"
              value={newUserId}
              onChange={setNewUserId}
              options={userOptions}
              placeholder={userOptions.length ? "Chọn người dùng…" : "Mọi người dùng đã ở trong space"}
              disabled={userOptions.length === 0 || adding}
              aria-label="Người dùng cần thêm"
            />
          </div>
          <div className="min-w-0 sm:w-48">
            <CustomSelect size="sm" value={newRoleKey} onChange={setNewRoleKey} options={roleOptions(assignableRoles)} disabled={adding} aria-label="Vai trò của thành viên mới" />
          </div>
          <button type="button" onClick={handleAdd} disabled={!newUserId || adding} className={`${BTN_PRIMARY} h-8 px-4 text-[12px]`}>
            {adding ? "Đang thêm…" : "Thêm"}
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
              placeholder="Tìm thành viên…"
              aria-label="Tìm thành viên"
              className="h-8 w-full rounded-md border border-slate-200 bg-white pl-8 pr-2 text-[13px] text-slate-800 outline-none transition-colors placeholder:text-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15"
            />
          </div>
          <div role="group" aria-label="Lọc theo vai trò" className="-mx-1 flex max-w-full gap-1.5 overflow-x-auto px-1 py-0.5">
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
            aria-label="Đổi vai trò hàng loạt"
            className="flex flex-wrap items-center gap-2 rounded-lg border border-blue-200 bg-blue-50/70 px-3 py-2"
          >
            <span className="text-[13px] font-semibold text-blue-900">Đã chọn {selected.size} người</span>
            <span className="text-[13px] text-blue-900">→</span>
            <div className="w-44">
              <CustomSelect
                size="sm"
                value={bulkRoleKey}
                onChange={setBulkRoleKey}
                options={roleOptions(assignableRoles)}
                disabled={bulkBusy}
                aria-label="Vai trò mới cho người đã chọn"
              />
            </div>
            <button type="button" onClick={applyBulk} disabled={bulkBusy} className={`${BTN_PRIMARY} h-8 px-3 text-[12px]`}>
              {bulkBusy ? "Đang đổi…" : "Đổi vai trò"}
            </button>
            <button type="button" onClick={() => setSelected(new Set())} disabled={bulkBusy} className={`${BTN_SECONDARY} h-8 gap-1 text-[12px] hover:bg-blue-100`}>
              <X className="h-3.5 w-3.5" aria-hidden />
              Bỏ chọn
            </button>
          </div>
        )}

        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
          <table className="w-full text-[13px]">
            <caption className="sr-only">Thành viên của space và vai trò</caption>
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50">
                <th scope="col" className="w-9 py-2.5 pl-3 pr-1 text-left sm:pl-4">
                  <input
                    type="checkbox"
                    aria-label="Chọn mọi thành viên đang hiện"
                    checked={allShownSelected}
                    disabled={shownSelectable.length === 0 || bulkBusy}
                    onChange={toggleAllShown}
                    className="h-4 w-4 cursor-pointer rounded border-slate-300 accent-blue-600 disabled:cursor-not-allowed disabled:opacity-40"
                  />
                </th>
                <th scope="col" className="px-2 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  Thành viên <span className="font-medium normal-case tracking-normal">({shown.length}{shown.length !== members.length ? `/${members.length}` : ""})</span>
                </th>
                <th scope="col" className="px-2 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-500">Vai trò</th>
                <th scope="col" className="w-10 px-2 py-2.5"><span className="sr-only">Thao tác</span></th>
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
                        aria-label={`Chọn ${member.name}`}
                        title={lock.hint ?? (isSelf ? SELF_HINT : undefined)}
                        checked={selected.has(member.userId)}
                        disabled={!selectable(member) || bulkBusy}
                        onChange={() => toggleSelected(member.userId)}
                        className="h-4 w-4 cursor-pointer rounded border-slate-300 accent-blue-600 disabled:cursor-not-allowed disabled:opacity-30"
                      />
                    </td>
                    <td className="max-w-0 px-2 py-2.5">
                      <div className="flex min-w-0 items-center gap-2 sm:gap-2.5">
                        <UserCardTrigger userId={member.userId} name={member.name} className="shrink-0">
                          <UserAvatar name={member.name} avatarUrl={member.avatarUrl} className={AVATAR_MD} />
                        </UserCardTrigger>
                        <div className="min-w-0">
                          <p className="flex flex-wrap items-center gap-x-1.5 font-medium text-slate-800">
                            <UserCardTrigger userId={member.userId} name={member.name}>
                              <span className="line-clamp-2 break-words hover:underline">{member.name}</span>
                            </UserCardTrigger>
                            {isSelf && (
                              <span className="shrink-0 rounded-full border border-slate-200 bg-slate-50 px-1.5 text-[10px] font-semibold text-slate-600">Bạn</span>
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
                          aria-label={`Vai trò của ${member.name}`}
                        />
                      </div>
                      {lock.hint ? (
                        <p className="mt-1 text-[11px] text-slate-500">{lock.ownerLocked ? "Chỉ Owner / Admin đổi được" : "Owner cuối cùng"}</p>
                      ) : !member.assigned ? (
                        <p className="mt-1 text-[11px] text-amber-700" title="Thành viên chưa được gán vai trò — đang theo loại thành viên cũ (Owner / Thành viên). Chọn vai trò để gán.">
                          Chưa gán (theo {member.roleName})
                        </p>
                      ) : null}
                    </td>
                    <td className="px-2 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => setPending({ kind: "remove", member })}
                        disabled={lock.locked || bulkBusy}
                        aria-label={`Gỡ ${member.name} khỏi space`}
                        title={lock.hint ?? `Gỡ ${member.name} khỏi space`}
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
                    Không có thành viên nào khớp bộ lọc.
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
        cancelLabel="Huỷ"
        variant="danger"
        busy={busy}
        busyLabel="Đang xử lý…"
        onConfirm={confirmPending}
        onCancel={() => setPending(null)}
      />
    </div>
  );
}

function pendingText(
  pending: Pending | null,
  roleByKey: Map<string, SpaceRoleView>,
  losesManage: (member: SpaceRoleMemberView, nextRoleKey: string | null) => boolean,
): { title: string; description?: string; confirm: string } {
  if (!pending) return { title: "", confirm: "Xác nhận" };
  if (pending.kind === "role") {
    const name = roleByKey.get(pending.roleKey)?.name ?? pending.roleKey;
    return {
      title: `Đổi vai trò của bạn sang "${name}"?`,
      description: `Vai trò "${name}" không có quyền "Quản trị space" — bạn sẽ không vào lại được trang này.`,
      confirm: "Đổi vai trò",
    };
  }
  const self = losesManage(pending.member, null);
  return {
    title: self ? "Rời khỏi space?" : `Gỡ ${pending.member.name} khỏi space?`,
    description: self
      ? "Bạn sẽ mất quyền truy cập space này."
      : `${pending.member.name} sẽ mất quyền truy cập space này (việc đã giao vẫn giữ nguyên).`,
    confirm: self ? "Rời space" : "Gỡ thành viên",
  };
}
