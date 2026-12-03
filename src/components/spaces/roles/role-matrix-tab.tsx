"use client";

import { useEffect, useMemo, useState } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { deleteSpaceRole, updateRolePermissions, type SpacePermissionSettings, type SpaceRoleView } from "@/actions/space-roles";
import { BTN_PRIMARY } from "@/components/goals/goal-modal";
import { IconButton } from "@/components/permissions/icon-button";
import { PermissionMatrix, type MatrixRoleColumn } from "@/components/permissions/permission-matrix";
import { RoleSummaryCards } from "@/components/permissions/role-summary-cards";
import { spaceRoleColors, FALLBACK_ROLE_COLOR } from "@/components/permissions/role-colors";
import { UnsavedBar } from "@/components/permissions/unsaved-bar";
import { useRoleDrafts } from "@/components/permissions/use-role-drafts";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { actionErrorMessage } from "@/lib/action-error";
import type { SpacePermission } from "@/lib/space-permissions";
import { RoleNameDialog } from "./role-name-dialog";
import {
  SPACE_GROUP_ICONS,
  SPACE_MATRIX_LEGEND,
  SPACE_METER_GROUPS,
  SPACE_SUMMARY_HIGHLIGHTS,
  spaceMatrixGroups,
  spaceMatrixRules,
} from "./space-matrix-config";

interface RoleMatrixTabProps {
  spaceId: string;
  settings: SpacePermissionSettings;
  /** Thay vai trò trong state của trang (lưu lạc quan / rollback / kết quả server). */
  patchRoles: (update: (roles: SpaceRoleView[]) => SpaceRoleView[]) => void;
  /** Nạp lại toàn bộ dữ liệu trang (sau tạo / đổi tên / xoá vai trò). */
  reload: () => Promise<void>;
  /** Báo trang có thay đổi chưa lưu (cảnh báo khi rời trang). */
  onDirtyChange: (dirty: boolean) => void;
}

type NameDialog = { mode: "create" } | { mode: "rename"; role: SpaceRoleView } | null;

/**
 * Tab "Phân quyền": thẻ tóm tắt vai trò + ma trận dùng chung (docs/permissions-ui/DESIGN.md). Sửa theo nháp từng vai trò,
 * lưu theo lô bằng updateRolePermissions (toàn bộ danh sách quyền của vai trò); tạo / đổi tên / xoá vai trò tuỳ chỉnh.
 */
export function RoleMatrixTab({ spaceId, settings, patchRoles, reload, onDirtyChange }: RoleMatrixTabProps) {
  const { roles, catalog, lockedPermissions } = settings;
  const groups = useMemo(() => spaceMatrixGroups(catalog), [catalog]);
  const rules = useMemo(() => spaceMatrixRules(lockedPermissions), [lockedPermissions]);
  const colors = useMemo(() => spaceRoleColors(roles), [roles]);
  const { drafts, setDrafts, dirtyKeys, dirtySet, changeCount, current, saved, setRole } = useRoleDrafts(roles, groups);
  const [saving, setSaving] = useState(false);
  const [nameDialog, setNameDialog] = useState<NameDialog>(null);
  const [deleteTarget, setDeleteTarget] = useState<SpaceRoleView | null>(null);
  const [deleting, setDeleting] = useState(false);

  const dirtyNames = roles.filter((r) => dirtySet.has(r.key)).map((r) => r.name);
  const builtInCount = roles.filter((r) => r.builtIn).length;

  useEffect(() => onDirtyChange(dirtyKeys.length > 0), [dirtyKeys.length, onDirtyChange]);

  const columns: MatrixRoleColumn[] = roles.map((role) => ({
    key: role.key,
    name: role.name,
    locked: role.locked,
    subtitle: `${role.memberCount} thành viên`,
    color: colors.get(role.key) ?? FALLBACK_ROLE_COLOR,
    badge: role.custom ? "Tuỳ chỉnh" : undefined,
    actions: role.custom ? (
      <>
        <IconButton label={`Đổi tên vai trò ${role.name}`} disabled={saving} onClick={() => setNameDialog({ mode: "rename", role })}>
          <Pencil className="h-3.5 w-3.5" aria-hidden />
        </IconButton>
        <IconButton label={`Xoá vai trò ${role.name}`} danger disabled={saving} onClick={() => setDeleteTarget(role)}>
          <Trash2 className="h-3.5 w-3.5" aria-hidden />
        </IconButton>
      </>
    ) : undefined,
  }));

  async function save() {
    const keys = dirtyKeys;
    if (keys.length === 0 || saving) return;
    const pending = Object.fromEntries(keys.map((key) => [key, [...drafts[key]]])) as Record<string, string[]>;
    const before = new Map(roles.map((r) => [r.key, r.permissions]));
    setSaving(true);
    // Lạc quan: coi như đã lưu ngay (ô hết tô vàng); lỗi → trả quyền cũ + khôi phục nháp để người dùng thử lại.
    patchRoles((list) => list.map((r) => (pending[r.key] ? { ...r, permissions: pending[r.key] as SpacePermission[] } : r)));
    setDrafts({});
    const results = await Promise.allSettled(keys.map((key) => updateRolePermissions(spaceId, key, pending[key])));
    const savedRoles = new Map<string, SpaceRoleView>();
    const failed: string[] = [];
    results.forEach((result, i) => {
      const key = keys[i];
      if (result.status === "fulfilled") {
        savedRoles.set(key, result.value);
        return;
      }
      failed.push(key);
      const name = roles.find((r) => r.key === key)?.name ?? key;
      toast.error(`${name}: ${actionErrorMessage(result.reason, "Không lưu được quyền")}`);
    });
    patchRoles((list) =>
      list.map((r) => savedRoles.get(r.key) ?? (failed.includes(r.key) ? { ...r, permissions: before.get(r.key) ?? r.permissions } : r)),
    );
    if (failed.length > 0) setDrafts((prev) => ({ ...prev, ...Object.fromEntries(failed.map((key) => [key, pending[key]])) }));
    if (savedRoles.size > 0) toast.success(`Đã lưu quyền của ${[...savedRoles.values()].map((r) => r.name).join(", ")}`);
    setSaving(false);
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const { reassigned } = await deleteSpaceRole(spaceId, deleteTarget.key);
      setDrafts((prev) => Object.fromEntries(Object.entries(prev).filter(([key]) => key !== deleteTarget.key)));
      toast.success(
        reassigned > 0
          ? `Đã xoá vai trò "${deleteTarget.name}" — ${reassigned} thành viên chuyển về Thành viên`
          : `Đã xoá vai trò "${deleteTarget.name}"`,
      );
      setDeleteTarget(null);
      await reload();
    } catch (err) {
      toast.error(actionErrorMessage(err, "Không xoá được vai trò"));
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[12px] text-slate-500">
          {builtInCount} vai trò dựng sẵn · {roles.length - builtInCount} tuỳ chỉnh. Owner luôn có mọi quyền; “Xem space” luôn bật.
        </p>
        <button type="button" onClick={() => setNameDialog({ mode: "create" })} disabled={saving} className={`${BTN_PRIMARY} h-8 gap-1.5 px-3 text-[12px]`}>
          <Plus className="h-3.5 w-3.5" aria-hidden />
          Vai trò mới
        </button>
      </div>

      <RoleSummaryCards
        roles={columns}
        groups={groups}
        rules={rules}
        current={current}
        dirtyRoles={dirtySet}
        highlights={SPACE_SUMMARY_HIGHLIGHTS}
        meterGroups={SPACE_METER_GROUPS}
      />

      <PermissionMatrix
        caption="Phân quyền theo vai trò trong space"
        groups={groups}
        groupIcons={SPACE_GROUP_ICONS}
        roles={columns}
        rules={rules}
        current={current}
        saved={saved}
        dirtyRoles={dirtySet}
        readOnly={false}
        busy={saving}
        onChange={setRole}
        legend={SPACE_MATRIX_LEGEND}
      />

      <UnsavedBar changeCount={changeCount} roleNames={dirtyNames} saving={saving} onReset={() => setDrafts({})} onSave={save} />

      {nameDialog && (
        <RoleNameDialog
          spaceId={spaceId}
          role={nameDialog.mode === "rename" ? nameDialog.role : null}
          roles={roles}
          onClose={() => setNameDialog(null)}
          onSaved={() => {
            setNameDialog(null);
            void reload();
          }}
        />
      )}

      <ConfirmDialog
        open={deleteTarget !== null}
        title={deleteTarget ? `Xoá vai trò "${deleteTarget.name}"?` : "Xoá vai trò?"}
        description={
          deleteTarget
            ? deleteTarget.memberCount > 0
              ? `${deleteTarget.memberCount} thành viên đang giữ vai trò này sẽ chuyển về "Thành viên". Không hoàn tác được.`
              : "Chưa có thành viên nào giữ vai trò này. Không hoàn tác được."
            : undefined
        }
        confirmLabel="Xoá vai trò"
        cancelLabel="Huỷ"
        variant="danger"
        busy={deleting}
        busyLabel="Đang xoá…"
        onConfirm={confirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
