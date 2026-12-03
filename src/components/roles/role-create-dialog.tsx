"use client";

import { useId, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { createRole } from "@/actions/roles";
import { BTN_PRIMARY, BTN_SECONDARY, GoalModal, MODAL_INPUT, ModalField } from "@/components/goals/goal-modal";
import { actionErrorMessage } from "@/lib/action-error";

const NAME_MAX = 100;
const KEY_MAX = 50;

interface RoleCreateDialogProps {
  onClose: () => void;
  onCreated: () => void;
}

/** Popup tạo role toàn app: tên + key (tự sinh từ tên nếu trống). Quyền tick ở ma trận sau khi tạo. */
export function RoleCreateDialog({ onClose, onCreated }: RoleCreateDialogProps) {
  const uid = useId();
  const [name, setName] = useState("");
  const [key, setKey] = useState("");
  const [saving, setSaving] = useState(false);
  const trimmed = name.trim();

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!trimmed || saving) return;
    setSaving(true);
    try {
      await createRole({ key: key.trim() || trimmed, name: trimmed });
      toast.success(`Đã tạo role "${trimmed}"`);
      onCreated();
    } catch (err) {
      toast.error(actionErrorMessage(err, "Tạo role thất bại"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <GoalModal
      open
      title="Role mới"
      subtitle="Vd Release Manager, Kế toán — tick quyền ở ma trận sau khi tạo"
      onClose={saving ? () => {} : onClose}
      footer={
        <>
          <div className="flex-1" />
          <button type="button" onClick={onClose} disabled={saving} className={BTN_SECONDARY}>
            Huỷ
          </button>
          <button type="submit" form={`${uid}-form`} disabled={!trimmed || saving} className={BTN_PRIMARY}>
            {saving ? "Đang tạo…" : "Tạo role"}
          </button>
        </>
      }
    >
      <form id={`${uid}-form`} onSubmit={handleSubmit} className="space-y-4">
        <ModalField label="Tên role" htmlFor={`${uid}-name`} required>
          <input
            id={`${uid}-name`}
            autoFocus
            value={name}
            maxLength={NAME_MAX}
            onChange={(e) => setName(e.target.value)}
            placeholder="Vd Release Manager"
            className={MODAL_INPUT}
          />
        </ModalField>
        <ModalField label="Key" htmlFor={`${uid}-key`} hint="Mã định danh không dấu (a-z, 0-9, _). Để trống thì tự sinh từ tên.">
          <input
            id={`${uid}-key`}
            value={key}
            maxLength={KEY_MAX}
            onChange={(e) => setKey(e.target.value)}
            placeholder="release_manager"
            className={`${MODAL_INPUT} font-mono text-[12px]`}
          />
        </ModalField>
      </form>
    </GoalModal>
  );
}
