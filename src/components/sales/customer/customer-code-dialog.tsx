"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { changeCustomerCode } from "@/actions/crm";
import { BTN_PRIMARY, BTN_SECONDARY, GoalModal, MODAL_INPUT, ModalField } from "@/components/goals/goal-modal";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { actionErrorMessage } from "@/lib/action-error";
import { customerCodeFormatError, normalizeCustomerCodeInput } from "@/lib/crm/customer-code-model";
import { useTranslations } from "next-intl";

// Đổi Mã KH (OGS-93) — chỉ Admin hệ thống thấy nút mở hộp này (server kiểm lại ở changeCustomerCode). Bước 1: nhập mã mới
// (kiểm dạng CUS + 3 chữ số ngay trên máy); bước 2: hộp xác nhận "CUS004 → CUS001". Lỗi từ server (mã đã có khách giữ…)
// → quay lại bước 1, báo dưới ô.

export function CustomerCodeDialog({ customer, onClose }: {
  customer: { id: string; name: string; code: string | null };
  onClose: () => void;
}) {
  const t = useTranslations("components.sales.customer.customerCodeDialog");
  const router = useRouter();
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [saving, setSaving] = useState(false);
  const code = normalizeCustomerCodeInput(value);

  function next(e: FormEvent) {
    e.preventDefault();
    const problem = customerCodeFormatError(code) ? t("saiDang") : code === customer.code ? t("giongMaHienTai") : null;
    if (problem) return setError(problem);
    setConfirming(true);
  }

  async function confirm() {
    if (saving) return;
    setSaving(true);
    try {
      await changeCustomerCode(customer.id, code);
      toast.success(t("daDoi", { code }));
      onClose();
      router.refresh();
    } catch (err) {
      setError(actionErrorMessage(err, t("khongDoiDuoc")));
      setConfirming(false);
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <GoalModal
        open={!confirming}
        title={t("doiMaKH")}
        subtitle={customer.name}
        onClose={onClose}
        footer={
          <>
            <div className="flex-1" />
            <button type="button" className={BTN_SECONDARY} onClick={onClose}>{t("huy")}</button>
            <button type="submit" form="customer-code-form" className={BTN_PRIMARY} disabled={!code}>{t("tiepTuc")}</button>
          </>
        }
      >
        <form id="customer-code-form" onSubmit={next} className="space-y-3" noValidate>
          <ModalField label={t("maHienTai")} htmlFor="cc-code-now">
            <input id="cc-code-now" value={customer.code ?? "—"} readOnly disabled className={`${MODAL_INPUT} cursor-not-allowed font-mono opacity-70`} />
          </ModalField>
          <ModalField label={t("maMoi")} htmlFor="cc-code-new" required hint={error ? undefined : t("maMoiHint")}>
            <input id="cc-code-new" autoFocus value={value} maxLength={10} placeholder="CUS001"
              onChange={(e) => { setValue(e.target.value); setError(null); }}
              aria-invalid={!!error} aria-describedby={error ? "cc-code-error" : undefined}
              className={`${MODAL_INPUT} font-mono ${error ? "border-red-400" : ""}`} />
            {error && <p id="cc-code-error" role="alert" className="text-[12px] text-red-600">{error}</p>}
          </ModalField>
        </form>
      </GoalModal>
      <ConfirmDialog
        open={confirming}
        title={t("xacNhan")}
        description={t("xacNhanMoTa", { name: customer.name, from: customer.code ?? t("chuaCoMa"), to: code })}
        confirmLabel={t("doiMa")}
        cancelLabel={t("quayLai")}
        busy={saving}
        busyLabel={t("dangDoi")}
        onConfirm={confirm}
        onCancel={() => setConfirming(false)}
      />
    </>
  );
}
