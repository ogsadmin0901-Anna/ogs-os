"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { changeCustomerCode } from "@/actions/crm";
import { BTN_PRIMARY, BTN_SECONDARY, GoalModal, MODAL_INPUT, ModalField } from "@/components/goals/goal-modal";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { actionErrorMessage } from "@/lib/action-error";
import { CUSTOMER_CODE_SAME, customerCodeFormatError, normalizeCustomerCodeInput } from "@/lib/crm/customer-code-model";

// Đổi Mã KH (OGS-93) — chỉ Admin hệ thống thấy nút mở hộp này (server kiểm lại ở changeCustomerCode). Bước 1: nhập mã mới
// (kiểm dạng CUS + 3 chữ số ngay trên máy); bước 2: hộp xác nhận "CUS004 → CUS001". Lỗi từ server (mã đã có khách giữ…)
// → quay lại bước 1, báo dưới ô.

export function CustomerCodeDialog({ customer, onClose }: {
  customer: { id: string; name: string; code: string | null };
  onClose: () => void;
}) {
  const router = useRouter();
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [saving, setSaving] = useState(false);
  const code = normalizeCustomerCodeInput(value);

  function next(e: FormEvent) {
    e.preventDefault();
    const problem = customerCodeFormatError(code) ?? (code === customer.code ? CUSTOMER_CODE_SAME : null);
    if (problem) return setError(problem);
    setConfirming(true);
  }

  async function confirm() {
    if (saving) return;
    setSaving(true);
    try {
      await changeCustomerCode(customer.id, code);
      toast.success(`Đã đổi Mã KH thành ${code}`);
      onClose();
      router.refresh();
    } catch (err) {
      setError(actionErrorMessage(err, "Không đổi được Mã KH"));
      setConfirming(false);
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <GoalModal
        open={!confirming}
        title="Đổi Mã KH"
        subtitle={customer.name}
        onClose={onClose}
        footer={
          <>
            <div className="flex-1" />
            <button type="button" className={BTN_SECONDARY} onClick={onClose}>Huỷ</button>
            <button type="submit" form="customer-code-form" className={BTN_PRIMARY} disabled={!code}>Tiếp tục</button>
          </>
        }
      >
        <form id="customer-code-form" onSubmit={next} className="space-y-3" noValidate>
          <ModalField label="Mã hiện tại" htmlFor="cc-code-now">
            <input id="cc-code-now" value={customer.code ?? "—"} readOnly disabled className={`${MODAL_INPUT} cursor-not-allowed font-mono opacity-70`} />
          </ModalField>
          <ModalField label="Mã mới" htmlFor="cc-code-new" required hint={error ? undefined : "Dạng CUS + 3 chữ số, VD CUS001. Không trùng mã của khách khác."}>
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
        title="Xác nhận đổi Mã KH"
        description={`Khách "${customer.name}": ${customer.code ?? "(chưa có mã)"} → ${code}.\nDeal, dự án, việc và hoạt động vẫn gắn với khách này. Lịch sử thay đổi sẽ ghi lại lần đổi.`}
        confirmLabel="Đổi mã"
        cancelLabel="Quay lại"
        busy={saving}
        busyLabel="Đang đổi…"
        onConfirm={confirm}
        onCancel={() => setConfirming(false)}
      />
    </>
  );
}
