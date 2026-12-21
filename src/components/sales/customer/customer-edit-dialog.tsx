"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { updateCustomer } from "@/actions/crm";
import type { Customer360 } from "@/actions/crm-customer-360";
import { CustomSelect } from "@/components/custom-select";
import { EmptyOptionAvatar, personOption } from "@/components/ui/person-option";
import { BTN_PRIMARY, BTN_SECONDARY, GoalModal, MODAL_INPUT, MODAL_TEXTAREA, ModalField } from "@/components/goals/goal-modal";
import { actionErrorMessage, actionErrorSource } from "@/lib/action-error";
import { getLeadOptions, type LeadOptions } from "@/actions/crm-leads";
import { catalogSelectOptions } from "@/lib/crm/customer-catalog-model";
import { withStatusDots } from "@/components/crm/status-chip";
import { isActiveBlockedMessage } from "@/lib/crm/customer-info-model";
import { useTranslations } from "next-intl";
import { CancelReasonField } from "@/components/crm/cancel-reason-field";
import { CLIENT_STATUS_MSG, legacyFormCancelReason } from "@/lib/crm/client-status-model";

// Popup "Sửa thông tin" (menu •••): sửa mọi trường cơ bản cùng lúc — tiện trên mobile khi khối thông tin đang gập.
// Chỉ gửi các trường đã đổi → updateCustomer ghi lịch sử thay đổi đúng từng trường.
// OGS-57: mã khách chỉ xem (Admin hệ thống đổi ở hồ sơ khách — OGS-93); sửa được Trạng thái hồ sơ, Ngành (Mã cũ bỏ — OGS-93). Tên trùng khách khác → báo dưới ô Tên, không lưu.

type Draft = {
  name: string; phone: string; email: string; company: string; address: string; tags: string; notes: string; ownerId: string;
  industryId: string; profileStatusId: string;
};

export function CustomerEditDialog({ spaceId, customer, members, canReassign, onClose }: {
  spaceId: string;
  customer: Customer360["customer"];
  members: { id: string; name: string; avatarUrl?: string | null }[];
  /** Đổi người phụ trách ("Sửa khách hàng của người khác") — không có thì ô bị khoá. */
  canReassign: boolean;
  onClose: () => void;
}) {
  const t = useTranslations("components.sales.customer.customerEditDialog");
  const router = useRouter();
  const initial: Draft = {
    name: customer.name,
    phone: customer.phone ?? "",
    email: customer.email ?? "",
    company: customer.company ?? "",
    address: customer.address ?? "",
    tags: customer.tags ?? "",
    notes: customer.notes ?? "",
    ownerId: customer.owner?.id ?? "",
    industryId: customer.industry?.id ?? "",
    profileStatusId: customer.profileStatus?.id ?? "",
  };
  const [d, setD] = useState<Draft>(initial);
  const [saving, setSaving] = useState(false);
  const [nameError, setNameError] = useState<string | null>(null);
  // OGS-59: chặn chuyển Active → báo ngay dưới ô Trạng thái hồ sơ.
  const [statusError, setStatusError] = useState<string | null>(null);
  // OGS-169: chọn Cancel (Đã hủy) → ô Lý do hủy, bắt buộc khi khách chưa ở Đã hủy.
  const [cancelReason, setCancelReason] = useState(customer.cancelReason ?? "");
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [catalogs, setCatalogs] = useState<Pick<LeadOptions, "industries" | "profileStatuses"> | null>(null);
  useEffect(() => {
    let alive = true;
    getLeadOptions(spaceId)
      .then((o) => { if (alive) setCatalogs({ industries: o.industries, profileStatuses: o.profileStatuses }); })
      .catch(() => { if (alive) setCatalogs({ industries: [], profileStatuses: [] }); });
    return () => { alive = false; };
  }, [spaceId]);
  const set = (patch: Partial<Draft>) => setD((p) => ({ ...p, ...patch }));
  const ownerOptions = [
    { value: "", label: t("chuaGan"), leading: <EmptyOptionAvatar /> },
    ...(customer.owner && !members.some((m) => m.id === customer.owner!.id) ? [customer.owner] : []).map((m) => personOption(m)),
    ...members.map((m) => personOption(m)),
  ];

  const cancel = legacyFormCancelReason({
    currentStatus: customer.status,
    chosenName: catalogs?.profileStatuses.find((s) => s.id === d.profileStatusId)?.name ?? null,
    reason: cancelReason,
  });

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!d.name.trim()) return;
    if (cancel.missing) return setCancelError(t("nhapLyDoHuy"));
    const patch: Record<string, string | null> = {};
    for (const key of Object.keys(d) as (keyof Draft)[]) {
      const next = d[key].trim();
      if (next !== initial[key].trim()) patch[key] = next || null;
    }
    const reasonChanged = cancelReason.trim() !== (customer.cancelReason ?? "").trim();
    if (cancel.value !== undefined && ("profileStatusId" in patch || reasonChanged)) patch.cancelReason = cancel.value;
    if (Object.keys(patch).length === 0) return onClose();
    setSaving(true);
    try {
      await updateCustomer(customer.id, patch);
      toast.success(t("daLuuThongTinKhach"));
      onClose();
      router.refresh();
    } catch (err) {
      const source = actionErrorSource(err);
      const msg = actionErrorMessage(err, t("khongLuuDuocThongTin"));
      if (source.startsWith("Đã có khách tên này")) setNameError(msg);
      else if (isActiveBlockedMessage(source)) setStatusError(msg);
      else if (source === CLIENT_STATUS_MSG.cancelReasonRequired || source === CLIENT_STATUS_MSG.cancelReasonTooLong) setCancelError(msg);
      else toast.error(msg);
    } finally {
      setSaving(false);
    }
  }

  return (
    <GoalModal
      open
      title={t("suaThongTinKhachHang")}
      subtitle={customer.name}
      onClose={onClose}
      width="max-w-xl"
      footer={
        <>
          <div className="flex-1" />
          <button type="button" className={BTN_SECONDARY} onClick={onClose}>{t("huy")}</button>
          <button type="submit" form="customer-edit-form" className={BTN_PRIMARY} disabled={saving || !d.name.trim()}>
            {saving ? t("dangLuu") : t("luuThayDoi")}
          </button>
        </>
      }
    >
      <form id="customer-edit-form" onSubmit={submit} className="space-y-3">
        <ModalField label={t("tenKhachHang")} htmlFor="ce-name" required>
          <input id="ce-name" autoFocus value={d.name} onChange={(e) => { set({ name: e.target.value }); setNameError(null); }} maxLength={200} className={MODAL_INPUT}
            aria-invalid={!!nameError} aria-describedby={nameError ? "ce-name-error" : undefined} />
          {nameError && <p id="ce-name-error" role="alert" className="mt-1 text-[12px] text-red-600">{nameError}</p>}
        </ModalField>
        <div className="grid gap-3 sm:grid-cols-2">
          <ModalField label={t("maKhachHang")} htmlFor="ce-code">
            <input id="ce-code" value={customer.code ?? "—"} readOnly disabled title={t("maDoHeThongCap")} className={`${MODAL_INPUT} cursor-not-allowed font-mono opacity-70`} />
          </ModalField>
          <ModalField label={t("trangThaiHoSo")}>
            <CustomSelect value={d.profileStatusId} onChange={(v) => { set({ profileStatusId: v }); setStatusError(null); setCancelError(null); }} aria-label={t("trangThaiHoSo")} disabled={!catalogs}
              placeholder={catalogs ? t("chuaCo") : t("dangTai")}
              options={withStatusDots(catalogSelectOptions(catalogs?.profileStatuses ?? [], customer.profileStatus?.id, customer.profileStatus ? null : t("chuaCo")), catalogs?.profileStatuses ?? [])} />
            {statusError && <p role="alert" className="text-[12px] text-red-600">{statusError}</p>}
          </ModalField>
          <ModalField label={t("nganh")}>
            <CustomSelect value={d.industryId} onChange={(v) => set({ industryId: v })} aria-label={t("nganh")} disabled={!catalogs}
              placeholder={catalogs ? t("chuaChon") : t("dangTai")}
              options={catalogSelectOptions(catalogs?.industries ?? [], customer.industry?.id, t("chuaChon"))} />
          </ModalField>
        </div>
        {cancel.show && (
          <CancelReasonField id="ce-cancel-reason" value={cancelReason} onChange={(v) => { setCancelReason(v); setCancelError(null); }} error={cancelError} className={MODAL_TEXTAREA} />
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <ModalField label={t("soDienThoai")} htmlFor="ce-phone">
            <input id="ce-phone" type="tel" inputMode="tel" value={d.phone} onChange={(e) => set({ phone: e.target.value })} maxLength={50} className={MODAL_INPUT} />
          </ModalField>
          <ModalField label={t("email")} htmlFor="ce-email">
            <input id="ce-email" type="email" value={d.email} onChange={(e) => set({ email: e.target.value })} maxLength={200} className={MODAL_INPUT} />
          </ModalField>
          <ModalField label={t("congTy")} htmlFor="ce-company">
            <input id="ce-company" value={d.company} onChange={(e) => set({ company: e.target.value })} maxLength={200} className={MODAL_INPUT} />
          </ModalField>
          <ModalField label={t("nguoiPhuTrach")}>
            <CustomSelect value={d.ownerId} onChange={(v) => set({ ownerId: v })} options={ownerOptions} aria-label={t("nguoiPhuTrach")} disabled={!canReassign} />
          </ModalField>
        </div>
        <ModalField label={t("diaChi")} htmlFor="ce-address">
          <input id="ce-address" value={d.address} onChange={(e) => set({ address: e.target.value })} maxLength={1000} className={MODAL_INPUT} />
        </ModalField>
        <ModalField label={t("tags")} htmlFor="ce-tags" hint={t("phanCachBangDauPhay")}>
          <input id="ce-tags" value={d.tags} onChange={(e) => set({ tags: e.target.value })} maxLength={500} className={MODAL_INPUT} />
        </ModalField>
        <ModalField label={t("ghiChu")} htmlFor="ce-notes">
          <textarea id="ce-notes" rows={3} value={d.notes} onChange={(e) => set({ notes: e.target.value })} maxLength={5000} className={MODAL_TEXTAREA} />
        </ModalField>
      </form>
    </GoalModal>
  );
}
