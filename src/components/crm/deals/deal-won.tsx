"use client";

import { useCallback, useId, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { updateCustomer } from "@/actions/crm";
import { getDealWonResult, type DealWonResult } from "@/actions/crm-deals";
import { CustomSelect } from "@/components/custom-select";
import { EmptyOptionAvatar, personOption, type PersonOptionSource } from "@/components/ui/person-option";
import { BTN_PRIMARY, BTN_SECONDARY, GoalModal, MODAL_INPUT, ModalField } from "@/components/goals/goal-modal";
import { actionErrorMessage } from "@/lib/action-error";
import { profileStatusLabelKey } from "@/lib/crm/customer-catalog-model";
import { useTranslations } from "next-intl";

// OGS-142 — deal vào nhóm Thắng tự tạo Dự án (OGS-368: không cấp mã PRJ; server: lib/crm/deal-server.ts). File này: ô "PIC dự án" + "Ngày bắt đầu" (form
// deal + hộp khi kéo thẻ sang Thắng), và việc sau khi Thắng: báo "Đã tạo dự án …" + hộp hỏi chuyển khách sang trạng thái đang phục
// vụ (Active). "Để sau" = không đổi gì; "Đồng ý" = updateCustomer (server kiểm điều kiện Active như cũ — thiếu thì hiện lỗi trong hộp).

/** Giá trị gửi kèm khi chuyển Thắng (moveWorkItemToStage / updateWorkItem `wonProject`). */
export interface WonProjectValues {
  ownerId: string | null;
  startDate: string;
}

/** 2 ô của dự án sẽ tạo: PIC (mặc định người phụ trách khách) + Ngày bắt đầu (mặc định hôm nay). */
export function WonProjectFields({
  members,
  value,
  onChange,
}: {
  members: PersonOptionSource[];
  value: WonProjectValues;
  onChange: (next: WonProjectValues) => void;
}) {
  const t = useTranslations("components.crm.deals.dealWon");
  const uid = useId();
  return (
    <>
      <ModalField label={t("picDuAn")} labelId={`${uid}-owner`} hint={t("macDinhNguoiPhuTrachKhach")}>
        <CustomSelect
          value={value.ownerId ?? ""}
          onChange={(v) => onChange({ ...value, ownerId: v || null })}
          options={[{ value: "", label: t("chuaGan"), leading: <EmptyOptionAvatar /> }, ...members.map((m) => personOption(m))]}
          aria-labelledby={`${uid}-owner`}
        />
      </ModalField>
      <ModalField label={t("ngayBatDau")} htmlFor={`${uid}-start`} required>
        <input
          id={`${uid}-start`}
          type="date"
          value={value.startDate}
          onChange={(e) => onChange({ ...value, startDate: e.target.value })}
          className={MODAL_INPUT}
        />
      </ModalField>
    </>
  );
}

/** Hộp khi kéo thẻ deal sang stage nhóm Thắng: hỏi PIC + Ngày bắt đầu của dự án sẽ tạo. Huỷ → thẻ về cột cũ. */
export function WonProjectDialog({
  dealTitle,
  stageName,
  members,
  defaultOwnerId,
  today,
  saving,
  onCancel,
  onConfirm,
}: {
  dealTitle: string;
  stageName: string;
  members: PersonOptionSource[];
  defaultOwnerId: string | null;
  today: string;
  saving: boolean;
  onCancel: () => void;
  onConfirm: (values: WonProjectValues) => void;
}) {
  const t = useTranslations("components.crm.deals.dealWon");
  const [values, setValues] = useState<WonProjectValues>(() => ({
    ownerId: defaultOwnerId && members.some((m) => m.id === defaultOwnerId) ? defaultOwnerId : null,
    startDate: today,
  }));
  const [touched, setTouched] = useState(false);
  const missingDate = !values.startDate;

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
          <button
            type="button"
            className={BTN_PRIMARY}
            disabled={saving}
            onClick={() => {
              setTouched(true);
              if (!missingDate) onConfirm(values);
            }}
          >
            {saving ? t("dangLuu") : t("chuyenVaTaoDuAn")}
          </button>
        </>
      }
    >
      <p className="mb-3 text-[13px] text-slate-600">{t("heThongTuTaoDuAn")}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <WonProjectFields members={members} value={values} onChange={setValues} />
      </div>
      {touched && missingDate && <p role="alert" className="mt-2 text-[12px] text-red-600">{t("chonNgayBatDau")}</p>}
    </GoalModal>
  );
}

/** Lựa chọn mặc định của 2 ô: người phụ trách khách (nếu có trong danh sách người) + hôm nay. */
export function defaultWonProject(members: readonly { id: string }[], customerOwnerId: string | null | undefined, today: string): WonProjectValues {
  return { ownerId: customerOwnerId && members.some((m) => m.id === customerOwnerId) ? customerOwnerId : null, startDate: today };
}

/**
 * Sau khi deal vào Thắng: đọc dự án của deal → toast "Đã tạo dự án …" (chỉ khi dự án vừa được tạo), rồi mở hộp hỏi đổi trạng thái
 * khách nếu cần. Trả `node` để gắn vào cây giao diện + `afterWon(dealId)`.
 */
export function useDealWonFollowUp() {
  const t = useTranslations("components.crm.deals.dealWon");
  const [prompt, setPrompt] = useState<NonNullable<DealWonResult["customerPrompt"]> | null>(null);
  const afterWon = useCallback(
    async (dealId: string) => {
      try {
        const result = await getDealWonResult(dealId);
        if (result.project?.justCreated) toast.success(t("daTaoDuAn", { code: result.project.code ?? result.project.name }));
        if (result.customerPrompt) setPrompt(result.customerPrompt);
      } catch {
        // Không đọc được kết quả → deal đã lưu Thắng; bỏ qua lời nhắc (không báo lỗi giả).
      }
    },
    [t],
  );
  const node = prompt ? <CustomerServingDialog prompt={prompt} onClose={() => setPrompt(null)} /> : null;
  return { afterWon, node };
}

/** Hộp "Chuyển khách sang trạng thái đang phục vụ?" — Đồng ý / Để sau. */
export function CustomerServingDialog({ prompt, onClose }: { prompt: NonNullable<DealWonResult["customerPrompt"]>; onClose: () => void }) {
  const t = useTranslations("components.crm.deals.dealWon");
  const tlProfileStatus = useTranslations("common.profileStatusName");
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const key = profileStatusLabelKey(prompt.statusName);
  const statusLabel = key ? tlProfileStatus(key) : prompt.statusName;

  async function accept() {
    setSaving(true);
    setError(null);
    try {
      await updateCustomer(prompt.customerId, { profileStatusId: prompt.statusId });
      toast.success(t("daChuyenKhach", { name: prompt.customerName, status: statusLabel }));
      onClose();
      router.refresh();
    } catch (err) {
      setError(actionErrorMessage(err, t("khongDoiDuocTrangThai")));
    } finally {
      setSaving(false);
    }
  }

  return (
    <GoalModal
      open
      title={t("chuyenKhachSangDangPhucVu")}
      subtitle={prompt.customerName}
      onClose={onClose}
      footer={
        <>
          <div className="flex-1" />
          <button type="button" className={BTN_SECONDARY} onClick={onClose} disabled={saving}>{t("deSau")}</button>
          <button type="button" className={BTN_PRIMARY} onClick={() => void accept()} disabled={saving}>{saving ? t("dangLuu") : t("dongY")}</button>
        </>
      }
    >
      <p className="text-[13px] text-slate-700">{t("dealVuaThang", { name: prompt.customerName, status: statusLabel })}</p>
      {error && (
        <p role="alert" className="mt-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-[13px] text-red-700">
          {error}
        </p>
      )}
    </GoalModal>
  );
}
