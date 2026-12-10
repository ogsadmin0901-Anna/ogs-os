"use client";

// Hộp thoại "Thêm tương tác" của tab Hoạt động (OGS-65): form tương tác đầy đủ (customer-activity-form.tsx) + follow up thành task chuẩn.
// Lưu = 1 thao tác ở máy chủ (tạo / gắn task + dòng nối khách ↔ task + tương tác trong cùng giao dịch); lỗi → báo trong hộp, không lưu gì.
// createPortal ra document.body (DialogShell), Esc / nút X đóng (không đóng khi đang lưu).

import { useCallback, useId, useState } from "react";
import { LoaderCircle } from "lucide-react";
import { toast } from "sonner";
import { createCustomerActivity, type CustomerActivityItem } from "@/actions/crm-customer-activities";
import { ActivityForm, draftFrom, draftToInput, type ActivityDraft } from "@/components/sales/customer/customer-activity-form";
import { DialogShell } from "@/components/sales/customer/customer-linked-work-dialogs";
import { BTN_OUTLINE, BTN_SOLID } from "@/components/sales/customer/customer-styles";
import { actionErrorMessage } from "@/lib/action-error";
import { cn } from "@/lib/utils";
import { useTranslations } from "next-intl";

export function InteractionDialog({
  spaceId,
  customerId,
  meId,
  members,
  deals,
  onClose,
  onSaved,
}: {
  spaceId: string;
  customerId: string;
  meId: string;
  members: { id: string; name: string; avatarUrl?: string | null }[];
  deals: { id: string; label: string }[];
  onClose: () => void;
  onSaved: (item: CustomerActivityItem) => void;
}) {
  const t = useTranslations("components.sales.customer.customerInteractionDialog");
  const formId = `${useId()}-interaction`;
  const [initial] = useState(() => draftFrom(null, meId, spaceId));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [problem, setProblem] = useState<{ text: string | null; submitted: boolean }>({ text: null, submitted: false });
  const onProblem = useCallback((text: string | null, submitted: boolean) => setProblem({ text, submitted }), []);

  async function save(d: ActivityDraft) {
    setSaving(true);
    setError(null);
    try {
      const item = await createCustomerActivity({ customerId, ...draftToInput(d) });
      toast.success(t("daLuuTuongTac"), { description: item.task?.state === "ok" ? t("taskFollowUp", { value: item.task.code || item.task.title }) : undefined });
      onSaved(item);
    } catch (err) {
      setError(actionErrorMessage(err, t("chuaLuuDuocTuongTac")));
      setSaving(false);
    }
  }

  return (
    <DialogShell
      title={t("themTuongTac")}
      onClose={onClose}
      busy={saving}
      wide
      footer={
        <div className="flex w-full flex-wrap items-center justify-end gap-2">
          {problem.text && (
            <span className={cn("mr-auto text-[12px]", problem.submitted ? "text-red-700" : "text-slate-500")} role={problem.submitted ? "alert" : undefined}>
              {problem.text}
            </span>
          )}
          <button type="button" onClick={onClose} disabled={saving} className={BTN_OUTLINE}>
            {t("huy")}
          </button>
          <button type="submit" form={formId} disabled={saving} className={cn(BTN_SOLID, "min-w-[88px]")}>
            {saving && <LoaderCircle size={14} className="animate-spin" aria-hidden />}
            {saving ? t("dangLuu") : t("luu")}
          </button>
        </div>
      }
    >
      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
        <ActivityForm
          formId={formId}
          spaceId={spaceId}
          customerId={customerId}
          initial={initial}
          deals={deals}
          members={members}
          submitLabel={t("luu")}
          saving={saving}
          onSubmit={save}
          onProblem={onProblem}
          autoFocus
        />
        {error && (
          <p role="alert" className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[13px] text-red-700">
            {error}
          </p>
        )}
      </div>
    </DialogShell>
  );
}
