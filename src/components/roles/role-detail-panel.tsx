"use client";

import { localizeActionText } from "@/lib/action-error";
import { useId, useState } from "react";
import { Check, Lock, Trash2 } from "lucide-react";
import { SidePanel } from "@/components/side-panel";
import { BTN_PRIMARY, BTN_SECONDARY, MODAL_INPUT, MODAL_TEXTAREA, ModalField } from "@/components/goals/goal-modal";
import { PermissionMatrix, type GroupIcon, type MatrixRoleColumn } from "@/components/permissions/permission-matrix";
import type { MatrixGroup, MatrixRules } from "@/components/permissions/matrix-model";
import { ROLE_COLOR_LABELS, ROLE_COLOR_PALETTE } from "@/components/permissions/role-colors";
import { ADMIN_ONLY_ROLE_INFO, ROLE_COLOR_KEYS, roleDeleteBlock, type RoleColorKey, type RoleInfo } from "@/lib/rbac/role-admin-model";
import { useTranslations } from "next-intl";

const NAME_MAX = 100;
const DESCRIPTION_MAX = 500;

export interface RoleDetail {
  id: string;
  key: string;
  name: string;
  description: string | null;
  color: string | null;
  isSystem: boolean;
  isAdmin: boolean;
  userCount: number;
}

interface RoleDetailPanelProps {
  role: RoleDetail;
  column: MatrixRoleColumn;
  groups: MatrixGroup[];
  groupIcons: Readonly<Record<string, GroupIcon>>;
  rules: MatrixRules;
  legend: React.ReactNode;
  current: (roleKey: string) => readonly string[];
  saved: (roleKey: string) => readonly string[];
  /** Ma trận của role này đang có nháp chưa lưu. */
  permsDirty: boolean;
  /** roles.manage — sửa ma trận quyền (giữ như cũ). */
  canManage: boolean;
  /** Admin hệ thống — đổi tên / màu / mô tả, xoá (máy chủ kiểm lại). */
  canEditInfo: boolean;
  saving: boolean;
  onChangePerms: (roleKey: string, next: string[]) => void;
  /** Dòng quyền người xem không sửa được (ô lương chỉ CEO — OGS-168). */
  lockedRows?: { keys: ReadonlySet<string>; reason: string };
  /** Lưu: info = null khi tên / màu / mô tả không đổi (hoặc không có quyền đổi). Trả true khi lưu xong hết → đóng ngăn. */
  onSave: (info: RoleInfo | null) => Promise<boolean>;
  onDelete: () => void;
  onClose: () => void;
}

/**
 * Ngăn chi tiết role ở tab Phân quyền (OGS-127): tên, màu, mô tả (chỉ Admin hệ thống sửa), ma trận quyền của role (như bảng chính,
 * theo roles.manage), nút Lưu, nút Xoá (mở hộp xác nhận ở RolesManager). Role Admin khoá như cũ.
 */
export function RoleDetailPanel(props: RoleDetailPanelProps) {
  const tRoleColors = useTranslations("components.permissions.roleColors");
  const t = useTranslations("components.roles.roleDetailPanel");
  const { role, column, canManage, canEditInfo, saving, permsDirty } = props;
  const uid = useId();
  const [name, setName] = useState(role.name);
  const [description, setDescription] = useState(role.description ?? "");
  const [color, setColor] = useState<string | null>(role.color);

  const locked = role.isAdmin;
  const infoEditable = canEditInfo && !locked;
  const permsEditable = canManage && !locked;
  const trimmedName = name.trim();
  const info: RoleInfo = { name: trimmedName, description: description.trim() || null, color };
  const infoDirty = infoEditable && (info.name !== role.name || info.description !== (role.description ?? null) || info.color !== role.color);
  const canSave = !saving && (infoDirty || (permsEditable && permsDirty)) && trimmedName !== "";
  const deleteBlock = roleDeleteBlock(role);
  const previewColor = color && color in ROLE_COLOR_PALETTE ? ROLE_COLOR_PALETTE[color as RoleColorKey] : column.color;

  return (
    <SidePanel
      open
      onClose={props.onClose}
      width="w-full sm:w-[60vw] sm:min-w-[560px]"
      title={
        <span className="flex items-center gap-2">
          <span aria-hidden className={`h-2.5 w-2.5 shrink-0 rounded-full ${previewColor.dot}`} />
          {locked && <Lock className="h-3.5 w-3.5 shrink-0 text-slate-500" aria-hidden />}
          <span className="truncate">{role.name}</span>
          <span className="shrink-0 text-[12px] font-normal text-slate-500">{t("nguoi", { userCount: role.userCount })}</span>
        </span>
      }
    >
      <div className="space-y-5 px-4 py-4 sm:px-5">
        {locked ? (
          <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[12px] text-slate-600">
            {t("roleAdminLuonCoMoi")}
          </p>
        ) : (
          !canEditInfo && (
            <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] text-amber-800">{localizeActionText(ADMIN_ONLY_ROLE_INFO)}.</p>
          )
        )}

        <section aria-label={t("thongTinRole")} className="space-y-4">
          <ModalField label={t("tenRole")} htmlFor={`${uid}-name`} required>
            <input
              id={`${uid}-name`}
              value={name}
              maxLength={NAME_MAX}
              disabled={!infoEditable || saving}
              onChange={(e) => setName(e.target.value)}
              className={`${MODAL_INPUT} disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-600`}
            />
          </ModalField>

          <fieldset>
            <legend className="mb-1.5 text-[12px] font-medium text-slate-700">{t("mau")}</legend>
            <div className="flex flex-wrap items-center gap-1.5">
              <ColorSwatch
                label={t("tuDongTheoHeThong")}
                selected={color === null}
                disabled={!infoEditable || saving}
                onClick={() => setColor(null)}
                className="border border-dashed border-slate-300 bg-white"
              />
              {ROLE_COLOR_KEYS.map((key) => (
                <ColorSwatch
                  key={key}
                  label={ROLE_COLOR_LABELS(tRoleColors)[key]}
                  selected={color === key}
                  disabled={!infoEditable || saving}
                  onClick={() => setColor(key)}
                  className={ROLE_COLOR_PALETTE[key].dot}
                />
              ))}
            </div>
          </fieldset>

          <ModalField label={t("moTa")} htmlFor={`${uid}-description`}>
            <textarea
              id={`${uid}-description`}
              value={description}
              rows={2}
              maxLength={DESCRIPTION_MAX}
              disabled={!infoEditable || saving}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={t("roleNayDungChoAi")}
              className={`${MODAL_TEXTAREA} disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-600`}
            />
          </ModalField>
        </section>

        <section aria-label={t("quyenCuaRole")} className="space-y-2">
          <h3 className="text-[13px] font-semibold text-slate-800">{t("quyen")}</h3>
          <PermissionMatrix
            caption={t("quyenCuaRoleB", { name: role.name })}
            groups={props.groups}
            groupIcons={props.groupIcons}
            roles={[column]}
            rules={props.rules}
            current={props.current}
            saved={props.saved}
            dirtyRoles={permsDirty ? new Set([role.id]) : new Set()}
            readOnly={!permsEditable}
            busy={saving}
            onChange={props.onChangePerms}
            legend={props.legend}
            lockedRows={props.lockedRows}
          />
        </section>

        <div className="flex flex-wrap items-start gap-2 border-t border-slate-100 pt-4">
          {canEditInfo && (
            <div className="min-w-0 flex-1">
              <button
                type="button"
                onClick={props.onDelete}
                disabled={saving || deleteBlock !== null}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 text-[13px] font-medium text-red-700 transition-colors hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden />
                {t("xoaRole")}
              </button>
              {deleteBlock && <p className="mt-1 text-[12px] text-slate-500">{localizeActionText(deleteBlock)}.</p>}
            </div>
          )}
          <div className="ml-auto flex gap-2">
            <button type="button" onClick={props.onClose} disabled={saving} className={BTN_SECONDARY}>
              {t("dong")}
            </button>
            {(infoEditable || permsEditable) && (
              <button type="button" onClick={() => props.onSave(infoDirty ? info : null)} disabled={!canSave} className={BTN_PRIMARY}>
                {saving ? t("dangLuu") : t("luu")}
              </button>
            )}
          </div>
        </div>
      </div>
    </SidePanel>
  );
}

function ColorSwatch({
  label,
  selected,
  disabled,
  onClick,
  className,
}: {
  label: string;
  selected: boolean;
  disabled: boolean;
  onClick: () => void;
  className: string;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={selected}
      disabled={disabled}
      onClick={onClick}
      className={`flex h-7 w-7 items-center justify-center rounded-full transition-shadow disabled:cursor-not-allowed disabled:opacity-60 ${className} ${
        selected ? "ring-2 ring-blue-500 ring-offset-2" : "hover:ring-2 hover:ring-slate-300 hover:ring-offset-1"
      }`}
    >
      {selected && <Check className={`h-3.5 w-3.5 ${className.includes("bg-white") ? "text-slate-600" : "text-white"}`} aria-hidden />}
    </button>
  );
}
