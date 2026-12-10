"use client";

import { useState } from "react";
import { BTN_PRIMARY, BTN_SECONDARY, GoalModal, MODAL_TEXTAREA, ModalField } from "@/components/goals/goal-modal";
import { LOSS_REASON_MAX } from "@/lib/crm/deal-model";
import { useTranslations } from "next-intl";

// Hộp thoại lý do mất (OGS-60): kéo deal sang Cancel trên kanban → bắt buộc nhập lý do. Huỷ → deal giữ stage cũ.

export function DealLossDialog({
  dealTitle,
  stageName,
  initialReason,
  saving,
  onCancel,
  onConfirm,
}: {
  dealTitle: string;
  stageName: string;
  initialReason?: string | null;
  saving: boolean;
  onCancel: () => void;
  onConfirm: (reason: string) => void;
}) {
  const t = useTranslations("components.crm.deals.dealLossDialog");
  const [reason, setReason] = useState(initialReason ?? "");
  const [touched, setTouched] = useState(false);
  const empty = reason.trim().length === 0;

  function submit() {
    setTouched(true);
    if (!empty) onConfirm(reason.trim());
  }

  return (
    <GoalModal
      open
      title={t("chuyenDealSang", { stageName })}
      subtitle={dealTitle}
      onClose={onCancel}
      footer={
        <>
          <div className="flex-1" />
          <button type="button" className={BTN_SECONDARY} onClick={onCancel} disabled={saving}>{t("huy")}</button>
          <button type="button" className={BTN_PRIMARY} onClick={submit} disabled={saving}>{saving ? t("dangLuu") : t("xacNhan")}</button>
        </>
      }
    >
      <ModalField
        label={t("lyDoMatTamDung")}
        htmlFor="deal-loss-reason"
        required
        hint={touched && empty ? <span className="text-red-600">{t("nhapLyDoTruocKhi", { stageName })}</span> : t("toiDaKyTu", { LOSS_REASON_MAX })}
      >
        <textarea
          id="deal-loss-reason"
          autoFocus
          rows={4}
          maxLength={LOSS_REASON_MAX}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          aria-invalid={touched && empty}
          className={MODAL_TEXTAREA}
          placeholder={t("vDKhachChonDoiTac")}
        />
      </ModalField>
    </GoalModal>
  );
}
