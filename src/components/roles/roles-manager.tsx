"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { PanelRightOpen, Plus } from "lucide-react";
import { toast } from "sonner";
import { deleteRole, setRolePermission, updateRole } from "@/actions/roles";
import { BTN_PRIMARY } from "@/components/goals/goal-modal";
import { applyRoleDraft } from "@/lib/space-role-matrix";
import { IconButton } from "@/components/permissions/icon-button";
import { PermissionMatrix, type MatrixRoleColumn } from "@/components/permissions/permission-matrix";
import { RoleSummaryCards } from "@/components/permissions/role-summary-cards";
import { FALLBACK_ROLE_COLOR, globalRoleColors } from "@/components/permissions/role-colors";
import { UnsavedBar } from "@/components/permissions/unsaved-bar";
import { useLeaveGuard } from "@/components/permissions/use-leave-guard";
import { useRoleDrafts } from "@/components/permissions/use-role-drafts";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { actionErrorMessage, localizeActionText } from "@/lib/action-error";
import { EXPLICIT_ONLY_PERMISSIONS } from "@/lib/rbac/catalog";
import { CEO_ONLY_GRANT, CEO_ONLY_PERMISSIONS, keepCeoOnlyPermission, roleDeleteBlock, type RoleInfo } from "@/lib/rbac/role-admin-model";
import { PERMISSION_LABELS_NS } from "@/components/permissions/permission-labels";
import { GLOBAL_MATRIX_LEGEND, GLOBAL_MODULE_ICONS, GLOBAL_SUMMARY_HIGHLIGHTS, globalMatrixGroups, globalMatrixRules, menuCountPhrase } from "./global-matrix-config";
import { RoleCreateDialog } from "./role-create-dialog";
import { ActionMatrix } from "./action-matrix";
import { AuditHistory } from "@/components/audit/audit-history";
import { getRoleAuditHistory } from "@/actions/audit-history";
import { RoleDetailPanel } from "./role-detail-panel";
import { UserRoleAssignment, type AssignableUser } from "./user-role-assignment";
import { useTranslations } from "next-intl";

interface Role {
  id: string;
  key: string;
  name: string;
  description: string | null;
  /** Key màu Admin đã chọn (null = tự tính) — OGS-127. */
  color: string | null;
  isSystem: boolean;
  isAdmin: boolean;
  userCount: number;
  permKeys: string[];
}
interface Perm {
  key: string;
  module: string;
  label: string;
}

interface RolesManagerProps {
  roles: Role[];
  permissions: Perm[];
  users: AssignableUser[];
  /** roles.manage — sửa ma trận + gán role cho user. */
  canManage: boolean;
  /** users.view — mới thấy phần gán role cho user. */
  canViewUsers: boolean;
  currentUserId: string;
  /** Global ADMIN (enum) — người duy nhất gán / gỡ role Admin, đổi role tài khoản Admin hay tự đổi role của mình. */
  isAdmin: boolean;
  /** Admin hệ thống (OGS-127) — đổi tên / màu / mô tả, xoá role ở ngăn chi tiết. */
  canEditRoleInfo: boolean;
  /** OGS-168: CEO — người duy nhất gán / gỡ vai trò CEO và bật / tắt ô quyền cấp lương (máy chủ kiểm lại). */
  isCeo: boolean;
}

/**
 * Trang Roles & phân quyền (quyền toàn app). Cùng ma trận + ngôn ngữ với trang vai trò của space
 * (docs/permissions-ui/DESIGN.md): sửa theo nháp, "Lưu thay đổi" gọi setRolePermission cho TỪNG ô đã đổi (như trước,
 * khi mỗi ô lưu ngay). Admin (isAdmin) luôn full quyền — cột khoá.
 */
export function RolesManager({ roles, permissions, users, canManage, canViewUsers, currentUserId, isAdmin, canEditRoleInfo, isCeo }: RolesManagerProps) {
  const tGlobalMatrixConfig = useTranslations("components.roles.globalMatrixConfig");
  const t = useTranslations("components.roles.rolesManager");
  const router = useRouter();
  const available = useMemo(() => new Set(permissions.map((p) => p.key)), [permissions]);
  const tMatrixModel = useTranslations("components.permissions.matrixModel");
  const tPerm = useTranslations(PERMISSION_LABELS_NS);
  const groups = useMemo(() => globalMatrixGroups(tMatrixModel, tPerm, available), [tMatrixModel, tPerm, available]);
  const rules = useMemo(() => globalMatrixRules(tPerm, available), [tPerm, available]);
  const colors = useMemo(() => globalRoleColors(roles), [roles]);

  // Bản đã lưu = props, cộng phần vừa lưu thành công (chờ router.refresh trả props mới).
  const [overrides, setOverrides] = useState<Readonly<Record<string, string[]>>>({});
  const [prevRoles, setPrevRoles] = useState(roles);
  // Dữ liệu mới từ máy chủ (sau khi lưu) → tải lại khối Lịch sử thay đổi.
  const [historyVersion, setHistoryVersion] = useState(0);
  if (prevRoles !== roles) {
    setPrevRoles(roles);
    setOverrides({});
    setHistoryVersion((v) => v + 1);
  }
  const draftRoles = useMemo(() => roles.map((r) => ({ key: r.id, permissions: overrides[r.id] ?? r.permKeys })), [roles, overrides]);
  const { drafts, setDrafts, dirtyKeys, dirtySet, changeCount, current, saved, setRole: setRoleDraft } = useRoleDrafts(draftRoles, groups);
  // OGS-168: không phải CEO → ô xem lương / cấp lương mờ, không bấm được, di chuột thấy lý do (máy chủ cũng từ chối).
  // keepCeoOnlyPermission chặn thêm ở nháp phòng khi ô bị đổi qua đường khác.
  const ceoLockedRows = useMemo(
    () => (isCeo ? undefined : { keys: new Set(CEO_ONLY_PERMISSIONS), reason: localizeActionText(CEO_ONLY_GRANT) }),
    [isCeo],
  );
  const setRole = (key: string, next: readonly string[]) => setRoleDraft(key, keepCeoOnlyPermission(next, saved(key), isCeo));
  const [saving, setSaving] = useState(false);
  const [creating, setCreating] = useState(false);
  const [delTarget, setDelTarget] = useState<Role | null>(null);
  const [deleting, setDeleting] = useState(false);
  /** Role đang mở ngăn chi tiết (bấm thẻ / nút ở tiêu đề cột). Role bị xoá / không còn → tự đóng. */
  const [openId, setOpenId] = useState<string | null>(null);
  const openRole = roles.find((r) => r.id === openId) ?? null;
  const leaveGuard = useLeaveGuard(dirtyKeys.length > 0);

  const columns: MatrixRoleColumn[] = roles.map((role) => ({
    key: role.id,
    name: role.name,
    locked: role.isAdmin,
    lockedExcludes: role.isAdmin ? EXPLICIT_ONLY_PERMISSIONS : undefined,
    subtitle: t("nguoi", { userCount: role.userCount }),
    color: colors.get(role.id) ?? FALLBACK_ROLE_COLOR,
    badge: role.isSystem ? t("heThong") : undefined,
    actions: (
      <IconButton label={t("moChiTietRole", { name: role.name })} disabled={saving} onClick={() => setOpenId(role.id)}>
        <PanelRightOpen className="h-3.5 w-3.5" aria-hidden />
      </IconButton>
    ),
  }));
  const dirtyNames = roles.filter((r) => dirtySet.has(r.id)).map((r) => r.name);
  const summaryExtra = useMemo(() => menuCountPhrase(tGlobalMatrixConfig, groups), [groups, tGlobalMatrixConfig]);

  /** Lưu nháp ma trận của các role (gọi setRolePermission cho TỪNG ô đã đổi). true = lưu được hết. */
  async function savePerms(roleIds: readonly string[]): Promise<boolean> {
    const applied: Record<string, string[]> = {};
    const intended: Record<string, readonly string[]> = {};
    const savedNames: string[] = [];
    let allOk = true;
    for (const roleId of roleIds) {
      const role = roles.find((r) => r.id === roleId);
      const target = drafts[roleId];
      if (!role || !target) continue;
      intended[roleId] = target;
      const before = saved(roleId);
      const next = new Set(before);
      const changes: [string, boolean][] = [
        ...target.filter((key) => !before.includes(key)).map((key): [string, boolean] => [key, true]),
        ...before.filter((key) => !target.includes(key)).map((key): [string, boolean] => [key, false]),
      ];
      let failed = false;
      for (const [key, granted] of changes) {
        try {
          await setRolePermission(roleId, key, granted);
          if (granted) next.add(key);
          else next.delete(key);
        } catch (err) {
          failed = true;
          toast.error(`${role.name}: ${actionErrorMessage(err, t("loiCapNhatQuyen"))}`);
        }
      }
      applied[roleId] = [...next];
      if (failed) allOk = false;
      else savedNames.push(role.name);
    }
    setOverrides((prev) => ({ ...prev, ...applied }));
    // Ô lưu được hết nháp → bỏ nháp; ô lỗi còn lại trong nháp để thử lại.
    setDrafts((prev) => Object.entries(intended).reduce((acc, [roleId, target]) => applyRoleDraft(acc, roleId, target, applied[roleId]), prev));
    if (savedNames.length > 0) toast.success(t("daLuuQuyenCua", { value: savedNames.join(", ") }));
    return allOk;
  }

  async function save() {
    if (dirtyKeys.length === 0 || saving) return;
    setSaving(true);
    await savePerms(dirtyKeys);
    setSaving(false);
    router.refresh();
  }

  /** Nút Lưu ở ngăn chi tiết: tên / màu / mô tả (Admin hệ thống) rồi quyền của role đó (roles.manage). Lưu được hết → đóng ngăn. */
  async function savePanel(role: Role, info: RoleInfo | null): Promise<boolean> {
    if (saving) return false;
    setSaving(true);
    let ok = true;
    if (info) {
      try {
        await updateRole(role.id, { name: info.name, description: info.description ?? "", color: info.color });
        toast.success(t("daLuuThongTinRole", { name: info.name }));
      } catch (err) {
        ok = false;
        toast.error(actionErrorMessage(err, t("luuThongTinRoleThat")));
      }
    }
    if (ok && canManage && !role.isAdmin && dirtySet.has(role.id)) ok = await savePerms([role.id]);
    setSaving(false);
    router.refresh();
    if (ok) setOpenId(null);
    return ok;
  }

  async function handleDelete() {
    const target = delTarget;
    if (!target || deleting) return;
    setDeleting(true);
    try {
      await deleteRole(target.id);
      setDrafts((prev) => Object.fromEntries(Object.entries(prev).filter(([key]) => key !== target.id)));
      toast.success(t("daXoaRole", { name: target.name }));
      setOpenId(null);
      router.refresh();
    } catch (err) {
      toast.error(actionErrorMessage(err, t("xoaThatBai")));
    } finally {
      setDeleting(false);
      setDelTarget(null);
    }
  }

  return (
    <div className="space-y-5">
      {/* OGS-421: bảng 5 cột Xem / Tạo / Sửa / Duyệt / Xuất — cùng nguồn quyền, chỉ xem; sửa ở ma trận chi tiết bên dưới. */}
      <ActionMatrix roles={roles} permissions={permissions} users={canViewUsers ? users : []} />

      <section aria-labelledby="global-matrix-heading" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 id="global-matrix-heading" className="text-[13px] font-semibold text-slate-800">
              {t("phanQuyenTheoRole")}
            </h2>
            <p className="text-[12px] text-slate-500">
              {t("roleBamVaoTheRole", { length: roles.length, value: canManage ? t("tickQuyenRoiBamLuu") : t("banChiXemDuocCan") })}
            </p>
          </div>
          {canManage && (
            <button type="button" onClick={() => setCreating(true)} disabled={saving} className={`${BTN_PRIMARY} h-8 gap-1.5 px-3 text-[12px]`}>
              <Plus className="h-3.5 w-3.5" aria-hidden />
              {t("roleMoi")}
            </button>
          )}
        </div>

        <RoleSummaryCards
          roles={columns}
          groups={groups}
          rules={rules}
          current={current}
          dirtyRoles={dirtySet}
          highlights={GLOBAL_SUMMARY_HIGHLIGHTS(tGlobalMatrixConfig)}
          noun="goal"
          extra={summaryExtra}
          onSelect={setOpenId}
          selectedKey={openId}
        />

        <PermissionMatrix
          caption={t("phanQuyenToanAppTheo")}
          groups={groups}
          groupIcons={GLOBAL_MODULE_ICONS}
          roles={columns}
          rules={rules}
          current={current}
          saved={saved}
          dirtyRoles={dirtySet}
          readOnly={!canManage}
          busy={saving}
          onChange={setRole}
          legend={GLOBAL_MATRIX_LEGEND(tGlobalMatrixConfig)}
          lockedRows={ceoLockedRows}
        />

        {canManage && <UnsavedBar changeCount={changeCount} roleNames={dirtyNames} saving={saving} onReset={() => setDrafts({})} onSave={save} />}
      </section>

      {canViewUsers && (
        <UserRoleAssignment
          roles={roles}
          users={users}
          colors={colors}
          canManage={canManage}
          currentUserId={currentUserId}
          isAdmin={isAdmin}
          isCeo={isCeo}
        />
      )}

      {/* OGS-421: Lịch sử thay đổi của mục Quyền theo vai trò (sửa ô ma trận, gán vai, tạo / sửa / xoá vai trò) — máy chủ kiểm roles.view. */}
      <AuditHistory key={historyVersion} load={getRoleAuditHistory} showTarget />

      {creating && (
        <RoleCreateDialog
          onClose={() => setCreating(false)}
          onCreated={() => {
            setCreating(false);
            router.refresh();
          }}
        />
      )}

      {openRole && (
        <RoleDetailPanel
          key={openRole.id}
          role={openRole}
          column={{ ...columns.find((c) => c.key === openRole.id)!, actions: undefined }}
          groups={groups}
          groupIcons={GLOBAL_MODULE_ICONS}
          rules={rules}
          legend={GLOBAL_MATRIX_LEGEND(tGlobalMatrixConfig)}
          current={current}
          saved={saved}
          permsDirty={dirtySet.has(openRole.id)}
          canManage={canManage}
          canEditInfo={canEditRoleInfo}
          saving={saving}
          onChangePerms={setRole}
          lockedRows={ceoLockedRows}
          onSave={(info) => savePanel(openRole, info)}
          onDelete={() => setDelTarget(openRole)}
          onClose={() => setOpenId(null)}
        />
      )}

      <ConfirmDialog
        open={delTarget !== null}
        title={delTarget ? t("xoaRole", { name: delTarget.name }) : t("xoaRoleB")}
        description={delTarget ? (localizeActionText(roleDeleteBlock(delTarget) ?? "") || t("roleDangCoNguoiXoa")) : undefined}
        confirmLabel={t("xoaRoleC")}
        cancelLabel={t("huy")}
        variant="danger"
        busy={deleting}
        busyLabel={t("dangXoa")}
        onConfirm={handleDelete}
        onCancel={() => setDelTarget(null)}
      />
      {leaveGuard}
    </div>
  );
}
