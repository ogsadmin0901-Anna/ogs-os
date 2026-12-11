"use client";

import { useId, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { createProjectForCustomer } from "@/actions/crm-customer-work";
import { CustomSelect } from "@/components/custom-select";
import { EmptyOptionAvatar, personOption, type PersonOptionSource } from "@/components/ui/person-option";
import { BTN_PRIMARY, BTN_SECONDARY, GoalModal, MODAL_INPUT, ModalField } from "@/components/goals/goal-modal";
import { actionErrorMessage } from "@/lib/action-error";
import { vnToday } from "@/lib/calendar-time";
import { useTranslations } from "next-intl";

// OGS-142 — nút "Tạo dự án" ở đầu hồ sơ khách tạo Dự án (bản ghi Project mã PRJ). Form: Tên dự án (bắt buộc), PIC
// (mặc định người phụ trách khách), Ngày bắt đầu (mặc định hôm nay). Lưu → dự án trong không gian của khách, gắn khách, mã PRJ kế tiếp
// (server: createProjectForCustomer). Lỗi máy chủ: báo lỗi, form giữ dữ liệu.

const NAME_MAX = 160;

export function CreateCustomerProjectDialog({
  spaceId,
  customerId,
  customerName,
  ownerId,
  members,
  onClose,
}: {
  spaceId: string;
  customerId: string;
  customerName: string;
  /** Người phụ trách khách — PIC mặc định. */
  ownerId: string | null;
  members: PersonOptionSource[];
  onClose: () => void;
}) {
  const t = useTranslations("components.sales.customer.customerProjectDialog");
  const router = useRouter();
  const uid = useId();
  const [name, setName] = useState("");
  const [pic, setPic] = useState(ownerId && members.some((m) => m.id === ownerId) ? ownerId : "");
  const [startDate, setStartDate] = useState(() => vnToday());
  const [saving, setSaving] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const nameError = name.trim() ? null : t("nhapTenDuAn");

  async function submit() {
    setSubmitted(true);
    if (nameError) return;
    setSaving(true);
    try {
      const created = await createProjectForCustomer(spaceId, customerId, { name: name.trim(), ownerId: pic || null, startDate: startDate || null });
      toast.success(t("daTaoDuAn", { code: created.code ?? created.name }));
      onClose();
      router.refresh();
    } catch (err) {
      toast.error(actionErrorMessage(err, t("khongTaoDuocDuAn")));
    } finally {
      setSaving(false);
    }
  }

  return (
    <GoalModal
      open
      title={t("taoDuAn")}
      subtitle={t("khachHang", { customerName })}
      onClose={onClose}
      footer={
        <>
          <div className="flex-1" />
          <button type="button" className={BTN_SECONDARY} onClick={onClose} disabled={saving}>{t("huy")}</button>
          <button type="button" className={BTN_PRIMARY} onClick={() => void submit()} disabled={saving}>{saving ? t("dangTao") : t("taoDuAn")}</button>
        </>
      }
    >
      <form
        className="grid gap-3 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <div className="col-span-full">
          <ModalField label={t("tenDuAn")} htmlFor={`${uid}-name`} required hint={submitted && nameError ? <span className="text-red-600">{nameError}</span> : t("maPrjTuCap")}>
            <input
              id={`${uid}-name`}
              autoFocus
              value={name}
              maxLength={NAME_MAX}
              onChange={(e) => setName(e.target.value)}
              aria-invalid={submitted && !!nameError}
              className={MODAL_INPUT}
            />
          </ModalField>
        </div>
        <ModalField label={t("pic")} labelId={`${uid}-pic`} hint={t("macDinhNguoiPhuTrachKhach")}>
          <CustomSelect
            value={pic}
            onChange={setPic}
            options={[{ value: "", label: t("chuaGan"), leading: <EmptyOptionAvatar /> }, ...members.map((m) => personOption(m))]}
            aria-labelledby={`${uid}-pic`}
          />
        </ModalField>
        <ModalField label={t("ngayBatDau")} htmlFor={`${uid}-start`}>
          <input id={`${uid}-start`} type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className={MODAL_INPUT} />
        </ModalField>
      </form>
    </GoalModal>
  );
}
