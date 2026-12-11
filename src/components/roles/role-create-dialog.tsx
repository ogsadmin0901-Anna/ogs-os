"use client";

import { useId, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { createRole } from "@/actions/roles";
import { BTN_PRIMARY, BTN_SECONDARY, GoalModal, MODAL_INPUT, ModalField } from "@/components/goals/goal-modal";
import { actionErrorMessage } from "@/lib/action-error";
import { useTranslations } from "next-intl";

const NAME_MAX = 100;
const KEY_MAX = 50;

interface RoleCreateDialogProps {
  onClose: () => void;
  onCreated: () => void;
}

/** Popup tạo role toàn app: tên + key (tự sinh từ tên nếu trống). Quyền tick ở ma trận sau khi tạo. */
export function RoleCreateDialog({ onClose, onCreated }: RoleCreateDialogProps) {
  const t = useTranslations("components.roles.roleCreateDialog");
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
      toast.success(t("daTaoRole", { trimmed }));
      onCreated();
    } catch (err) {
      toast.error(actionErrorMessage(err, t("taoRoleThatBai")));
    } finally {
      setSaving(false);
    }
  }

  return (
    <GoalModal
      open
      title={t("roleMoi")}
      subtitle={t("vdReleaseManagerKeToan")}
      onClose={saving ? () => {} : onClose}
      footer={
        <>
          <div className="flex-1" />
          <button type="button" onClick={onClose} disabled={saving} className={BTN_SECONDARY}>
            {t("huy")}
          </button>
          <button type="submit" form={`${uid}-form`} disabled={!trimmed || saving} className={BTN_PRIMARY}>
            {saving ? t("dangTao") : t("taoRole")}
          </button>
        </>
      }
    >
      <form id={`${uid}-form`} onSubmit={handleSubmit} className="space-y-4">
        <ModalField label={t("tenRole")} htmlFor={`${uid}-name`} required>
          <input
            id={`${uid}-name`}
            autoFocus
            value={name}
            maxLength={NAME_MAX}
            onChange={(e) => setName(e.target.value)}
            placeholder={t("vdReleaseManager")}
            className={MODAL_INPUT}
          />
        </ModalField>
        <ModalField label={t("key")} htmlFor={`${uid}-key`} hint={t("maDinhDanhKhongDau")}>
          <input
            id={`${uid}-key`}
            value={key}
            maxLength={KEY_MAX}
            onChange={(e) => setKey(e.target.value)}
            placeholder={t("releaseManager")}
            className={`${MODAL_INPUT} font-mono text-[12px]`}
          />
        </ModalField>
      </form>
    </GoalModal>
  );
}
