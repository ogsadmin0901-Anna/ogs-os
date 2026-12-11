"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { updateCampaignContact, type CampaignContactRow } from "@/actions/crm-campaign";
import { CustomSelect } from "@/components/custom-select";
import { BTN_PRIMARY, BTN_SECONDARY, GoalModal, MODAL_TEXTAREA, ModalField } from "@/components/goals/goal-modal";
import { CONTACT_STATUSES, contactResultError, type ContactStatus } from "@/lib/crm/campaign";
import { actionErrorMessage } from "@/lib/action-error";
import { useTranslations } from "next-intl";

// Popup "Ghi kết quả" 1 khách: kết quả (5 trạng thái), lý do thất bại (bắt buộc khi "Không có nhu cầu"), ghi chú.
// Lưu → server ghi 1 hoạt động lên thẻ khách. "Có nhu cầu" → gợi ý tạo / gắn Deal ngay sau khi lưu.

export function ContactResultDialog({ contact, reasons, onClose, onWantDeal }: {
  contact: CampaignContactRow;
  reasons: { id: string; name: string; active: boolean }[];
  onClose: () => void;
  /** Lưu "Có nhu cầu" mà chưa có deal → mở luôn bước tạo deal. */
  onWantDeal: () => void;
}) {
  const t = useTranslations("components.crm.campaign.contactResultDialog");
  const tlCrm = useTranslations("common.crmLabels");
  const router = useRouter();
  const [status, setStatus] = useState<ContactStatus>(contact.status === "PENDING" ? "CONTACTED" : contact.status);
  const [reasonId, setReasonId] = useState(contact.reason?.id ?? "");
  const [note, setNote] = useState(contact.note ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    if (contactResultError(status, reasonId || null)) return setError(tlCrm("chonLyDoThatBai"));
    setSaving(true);
    setError(null);
    try {
      await updateCampaignContact(contact.id, { status, reasonId: status === "NOT_INTERESTED" ? reasonId : null, note: note.trim() || null });
      toast.success(t("daGhiKetQuaDa"));
      onClose();
      router.refresh();
      if (status === "INTERESTED" && !contact.deal) onWantDeal();
    } catch (e) {
      setError(actionErrorMessage(e, t("khongLuuDuocKetQua")));
    } finally {
      setSaving(false);
    }
  }

  return (
    <GoalModal
      open
      title={t("ghiKetQua")}
      subtitle={`${contact.customer.name}${contact.customer.phone ? ` · ${contact.customer.phone}` : ""}`}
      onClose={onClose}
      width="max-w-lg"
      footer={
        <>
          {error ? <p role="alert" className="min-w-0 flex-1 text-[12px] font-medium text-red-600">{error}</p> : <div className="flex-1" />}
          <button type="button" className={BTN_SECONDARY} onClick={onClose}>{t("huy")}</button>
          <button type="button" className={BTN_PRIMARY} onClick={save} disabled={saving}>
            {saving ? t("dangLuu") : status === "INTERESTED" && !contact.deal ? t("luuTaoDeal") : t("luuKetQua")}
          </button>
        </>
      }
    >
      <div className="space-y-3">
        <fieldset>
          <legend className="mb-1.5 text-[12px] font-medium text-slate-600">{t("ketQua")}</legend>
          <div className="grid gap-1.5 sm:grid-cols-2">
            {CONTACT_STATUSES.filter((s) => s.value !== "PENDING").map((s) => (
              <label
                key={s.value}
                className={`flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-[13px] transition-colors ${
                  status === s.value ? "border-blue-500 bg-blue-50 font-medium text-blue-800" : "border-slate-200 hover:bg-slate-50"
                }`}
              >
                <input type="radio" name="contact-status" value={s.value} checked={status === s.value} onChange={() => setStatus(s.value)} className="accent-blue-600" />
                <span aria-hidden className="h-2 w-2 rounded-full" style={{ background: s.dot }} />
                {tlCrm(`contactStatus.${s.value}`)}
              </label>
            ))}
          </div>
        </fieldset>
        {status === "NOT_INTERESTED" && (
          <ModalField label={t("lyDoThatBai")} labelId="cr-reason" required>
            <CustomSelect
              aria-labelledby="cr-reason"
              value={reasonId}
              onChange={setReasonId}
              options={[
                { value: "", label: t("chonLyDo") },
                ...reasons.filter((r) => r.active || r.id === reasonId).map((r) => ({ value: r.id, label: r.name })),
              ]}
            />
          </ModalField>
        )}
        <ModalField label={t("ghiChu")} htmlFor="cr-note" hint={t("noiDungTraoDoiHen")}>
          <textarea id="cr-note" rows={3} value={note} onChange={(e) => setNote(e.target.value)} maxLength={5000} className={MODAL_TEXTAREA} />
        </ModalField>
      </div>
    </GoalModal>
  );
}
