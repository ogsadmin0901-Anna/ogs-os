"use client";

import { useId, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { createSpaceRole, renameSpaceRole, type SpaceRoleView } from "@/actions/space-roles";
import { CustomSelect } from "@/components/custom-select";
import { BTN_PRIMARY, BTN_SECONDARY, GoalModal, MODAL_INPUT, ModalField } from "@/components/goals/goal-modal";
import { actionErrorMessage } from "@/lib/action-error";

const NAME_MAX = 60;
/** Giá trị "không sao chép" của ô chọn (CustomSelect cần value khác rỗng để hiện nhãn). */
const NO_COPY = "__none__";

interface RoleNameDialogProps {
  spaceId: string;
  /** null = tạo vai trò mới; có giá trị = đổi tên vai trò tuỳ chỉnh đó. */
  role: SpaceRoleView | null;
  roles: SpaceRoleView[];
  onClose: () => void;
  onSaved: (role: SpaceRoleView) => void;
}

/** Popup tạo vai trò tuỳ chỉnh (tên + "Sao chép quyền từ") hoặc đổi tên vai trò tuỳ chỉnh. */
export function RoleNameDialog({ spaceId, role, roles, onClose, onSaved }: RoleNameDialogProps) {
  const uid = useId();
  const isRename = role !== null;
  const [name, setName] = useState(role?.name ?? "");
  const [copyFrom, setCopyFrom] = useState(NO_COPY);
  const [saving, setSaving] = useState(false);
  const trimmed = name.trim();
  const unchanged = isRename && trimmed === role.name;
  const canSubmit = trimmed !== "" && !unchanged && !saving;

  const copyOptions = [
    { value: NO_COPY, label: "Không sao chép — chỉ quyền xem space" },
    ...roles.map((r) => ({ value: r.key, label: r.name })),
  ];

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!canSubmit) return;
    setSaving(true);
    try {
      const saved = isRename
        ? await renameSpaceRole(spaceId, role.key, trimmed)
        : await createSpaceRole(spaceId, trimmed, copyFrom === NO_COPY ? null : copyFrom);
      toast.success(isRename ? `Đã đổi tên vai trò thành "${saved.name}"` : `Đã tạo vai trò "${saved.name}"`);
      onSaved(saved);
    } catch (err) {
      toast.error(actionErrorMessage(err, isRename ? "Không đổi tên được vai trò" : "Không tạo được vai trò"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <GoalModal
      open
      title={isRename ? "Đổi tên vai trò" : "Vai trò mới"}
      subtitle={isRename ? `Vai trò hiện tại: ${role.name}` : "Vd Kế toán, Thủ kho, Tester — tick quyền ở tab Phân quyền sau khi tạo"}
      onClose={saving ? () => {} : onClose}
      footer={
        <>
          <div className="flex-1" />
          <button type="button" onClick={onClose} disabled={saving} className={BTN_SECONDARY}>
            Huỷ
          </button>
          <button type="submit" form={`${uid}-form`} disabled={!canSubmit} className={BTN_PRIMARY}>
            {saving ? "Đang lưu…" : isRename ? "Lưu tên" : "Tạo vai trò"}
          </button>
        </>
      }
    >
      <form id={`${uid}-form`} onSubmit={handleSubmit} className="space-y-4">
        <ModalField label="Tên vai trò" htmlFor={`${uid}-name`} required hint={`Tối đa ${NAME_MAX} ký tự, không trùng vai trò khác trong space.`}>
          <input
            id={`${uid}-name`}
            autoFocus
            value={name}
            maxLength={NAME_MAX}
            onChange={(e) => setName(e.target.value)}
            placeholder="Vd Kế toán"
            className={MODAL_INPUT}
          />
        </ModalField>
        {!isRename && (
          <ModalField label="Sao chép quyền từ" labelId={`${uid}-copy`} hint="Vai trò mới bắt đầu với đúng bộ quyền của vai trò này (sửa tiếp ở tab Phân quyền).">
            <CustomSelect
              size="sm"
              value={copyFrom}
              onChange={setCopyFrom}
              options={copyOptions}
              aria-labelledby={`${uid}-copy`}
            />
          </ModalField>
        )}
      </form>
    </GoalModal>
  );
}
