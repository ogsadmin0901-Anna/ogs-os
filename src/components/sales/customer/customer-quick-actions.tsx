"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { createWorkItem } from "@/actions/work-items";
import { CustomSelect } from "@/components/custom-select";
import { EmptyOptionAvatar, personOption, type PersonOptionSource } from "@/components/ui/person-option";
import { BTN_PRIMARY, BTN_SECONDARY, GoalModal, MODAL_INPUT, ModalField } from "@/components/goals/goal-modal";
import { MoneyInput } from "@/components/sales/customer/customer-inputs";
import { PlusIcon } from "@/components/sales/customer/customer-format";
import { actionErrorMessage } from "@/lib/action-error";
import { useTranslations } from "next-intl";

// Tạo deal gắn sẵn khách (đầu thẻ khách hàng + tab Deal + chiến dịch). Giá trị deal là doanh thu dự kiến.

interface Option {
  id: string;
  name: string;
}

export interface CreateDealDialogProps {
  spaceId: string;
  customerId: string;
  customerName: string;
  dealTypeId: string;
  stages: Option[];
  members: PersonOptionSource[];
  meId: string;
  onClose: () => void;
  /** Tên deal gợi ý sẵn. */
  defaultTitle?: string;
  /** Người phụ trách deal mặc định (mặc định = người đang dùng). */
  defaultAssigneeId?: string;
  /** Có → gọi sau khi tạo (vd gắn deal vào chiến dịch) thay vì chuyển sang tab Deal của khách. */
  onCreated?: (dealId: string) => Promise<void> | void;
}

/** Nút "Tạo deal" + popup (dùng ở tab Deal). Không có loại Deal trong space → không hiện. */
export function CreateDealButton({ className, label: labelProp, ...props }: Omit<CreateDealDialogProps, "dealTypeId" | "onClose"> & { dealTypeId: string | null; className: string; label?: string }) {
  const t = useTranslations("components.sales.customer.customerQuickActions");
  const label = labelProp ?? t("taoDeal");
  const [open, setOpen] = useState(false);
  if (!props.dealTypeId) return null;
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)}>
        <PlusIcon /> {label}
      </button>
      {open && <CreateDealDialog {...props} dealTypeId={props.dealTypeId} onClose={() => setOpen(false)} />}
    </>
  );
}

export function CreateDealDialog({
  spaceId,
  customerId,
  customerName,
  dealTypeId,
  stages,
  members,
  meId,
  onClose,
  defaultTitle,
  defaultAssigneeId,
  onCreated,
}: CreateDealDialogProps) {
  const t = useTranslations("components.sales.customer.customerQuickActions");
  const router = useRouter();
  const [title, setTitle] = useState(defaultTitle ?? "");
  const [value, setValue] = useState(0);
  const [stageId, setStageId] = useState(stages[0]?.id ?? "");
  const [assigneeId, setAssigneeId] = useState(defaultAssigneeId ?? meId);
  const [saving, setSaving] = useState(false);

  async function submit() {
    if (!title.trim()) return;
    setSaving(true);
    try {
      const deal = await createWorkItem({
        title: title.trim(),
        typeId: dealTypeId,
        spaceId,
        customerId,
        stageId: stageId || undefined,
        assigneeId: assigneeId || undefined,
        dealValue: value || undefined,
        currency: "VND",
      });
      toast.success(t("daTaoDeal"));
      if (onCreated) {
        await onCreated(deal.id);
        onClose();
        router.refresh();
        return;
      }
      onClose();
      router.push(`/spaces/${spaceId}/customers/${customerId}?tab=deals`, { scroll: false });
      router.refresh();
    } catch (err) {
      toast.error(actionErrorMessage(err, t("khongTaoDuocDeal")));
    } finally {
      setSaving(false);
    }
  }

  return (
    <GoalModal
      open
      title={t("taoDeal")}
      subtitle={t("khachHang", { customerName })}
      onClose={onClose}
      footer={
        <>
          <div className="flex-1" />
          <button type="button" className={BTN_SECONDARY} onClick={onClose}>{t("huy")}</button>
          <button type="button" className={BTN_PRIMARY} onClick={submit} disabled={saving || !title.trim()}>{saving ? t("dangTao") : t("taoDeal")}</button>
        </>
      }
    >
      <div className="space-y-3">
        <ModalField label={t("tenDeal")} htmlFor="cd-title" required>
          <input id="cd-title" autoFocus value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} className={MODAL_INPUT} placeholder={t("vDGoiTrienKhai2027")} />
        </ModalField>
        <ModalField label={t("giaTriDuKien")} htmlFor="cd-value">
          <MoneyInput id="cd-value" value={value} onChange={setValue} className={MODAL_INPUT} />
        </ModalField>
        <div className="grid gap-3 sm:grid-cols-2">
          {stages.length > 0 && (
            <ModalField label={t("giaiDoan")}>
              <CustomSelect value={stageId} onChange={setStageId} options={stages.map((s) => ({ value: s.id, label: s.name }))} aria-label={t("giaiDoan")} />
            </ModalField>
          )}
          <ModalField label={t("nguoiPhuTrach")}>
            <CustomSelect
              value={assigneeId}
              onChange={setAssigneeId}
              options={[{ value: "", label: t("chuaGan"), leading: <EmptyOptionAvatar /> }, ...members.map((m) => personOption(m))]}
              aria-label={t("nguoiPhuTrachDeal")}
            />
          </ModalField>
        </div>
      </div>
    </GoalModal>
  );
}
