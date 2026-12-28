"use client";

import { useId, useState } from "react";
import { CustomSelect } from "@/components/custom-select";
import { PeopleMultiField } from "@/components/spaces/task-fields/people-multi-field";
import { LinksField } from "@/components/spaces/task-fields/links-field";
import { STATUS_DOT, STATUS_OPTIONS } from "@/lib/work-item-status";
import { BLOCKED_REASON_MAX } from "@/lib/work-item-status-model";
import type { QuickCreateExtra } from "@/lib/quick-create-extra";
import { cn } from "@/lib/utils";
import { useTranslations } from "next-intl";
import type { Translate } from "@/i18n/translate";

// Mục "Thêm thông tin" của hộp Tạo nhanh (OGS-35): trạng thái (Bị chặn → ô lý do bắt buộc), ưu tiên, hạn, giờ công dự kiến,
// người phối hợp, người duyệt, link đầu vào / kết quả, nhắc ai / lúc nào (GMT+7). Máy chủ kiểm lại mọi điều kiện (createWorkItem).

export { EMPTY_QUICK_CREATE_EXTRA, quickCreateExtraBlocked, type QuickCreateExtra } from "@/lib/quick-create-extra";

const PRIORITY_OPTIONS = (t: Translate) => ([
  { value: "CRITICAL", label: t("khanCap") },
  { value: "HIGH", label: t("cao") },
  { value: "MEDIUM", label: t("trungBinh") },
  { value: "LOW", label: t("thap") },
]);

const INPUT =
  "h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-800 placeholder:text-slate-400 focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100 disabled:opacity-60";
const LABEL = "mb-1.5 block text-[13px] font-semibold text-slate-900";

export function QuickCreateExtraFields({ value, onChange, members, disabled, hideDeadline = false, hideEstimate = false, withDeadlineTime = false }: {
  value: QuickCreateExtra;
  onChange: (next: QuickCreateExtra) => void;
  members: readonly { id: string; name: string; avatarUrl?: string | null }[];
  disabled: boolean;
  /** Form đã có ô "Hạn (ngày giờ)" riêng (Tạo task ở CRM) → ẩn ô Hạn (ngày). */
  hideDeadline?: boolean;
  /** OGS-132: form gọn (Task của staff / space CRM) → ẩn ô "Giờ công dự kiến". */
  hideEstimate?: boolean;
  /** OGS-354 (hộp Tạo việc): ô Giờ (tuỳ chọn) cạnh ô Hạn — chỉ dùng được khi đã chọn ngày; có giờ → giờ hạn (lên Google 30 phút). */
  withDeadlineTime?: boolean;
}) {
  const tlWorkStatus = useTranslations("common.workStatus");
  const t = useTranslations("components.quickCreate.quickCreateExtraFields");
  const ids = { status: useId(), priority: useId(), deadline: useId(), deadlineTime: useId(), estimate: useId(), reviewer: useId(), reason: useId(), remindAt: useId() };
  const set = <K extends keyof QuickCreateExtra>(key: K, v: QuickCreateExtra[K]) => onChange({ ...value, [key]: v });
  const needsPic = value.status === "IN_PROGRESS" || value.status === "IN_REVIEW" || value.status === "DONE";

  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="min-w-0">
          <span id={ids.status} className={LABEL}>{t("trangThai")}</span>
          <CustomSelect value={value.status} onChange={(v) => set("status", v)} aria-labelledby={ids.status} disabled={disabled}
            options={STATUS_OPTIONS.map((o) => ({ ...o, label: tlWorkStatus(o.value || "none") })).map((o) => ({ ...o, label: tlWorkStatus(o.value || "none") })).map((o) => ({ ...o, leading: <span className={cn("h-2 w-2 shrink-0 rounded-full", STATUS_DOT[o.value])} /> }))} />
          {needsPic && <p className="mt-1 text-[11px] text-slate-500">{t("trangThaiNayCanChon")}</p>}
        </div>
        <div className="min-w-0">
          <span id={ids.priority} className={LABEL}>{t("uuTien")}</span>
          <CustomSelect value={value.priority} onChange={(v) => set("priority", v)} aria-labelledby={ids.priority} disabled={disabled} options={PRIORITY_OPTIONS(t)} />
        </div>
      </div>

      {value.status === "BLOCKED" && (
        <div>
          <label htmlFor={ids.reason} className={LABEL}>{t("lyDoBiChan")} <span className="text-red-600">*</span></label>
          <textarea id={ids.reason} value={value.blockedReason} onChange={(e) => set("blockedReason", e.target.value)} disabled={disabled}
            maxLength={BLOCKED_REASON_MAX} rows={2} required placeholder={t("vdChoKhachGuiFile")}
            className="w-full resize-y rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100" />
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        {!hideDeadline && (
          <div className="min-w-0">
            <label htmlFor={ids.deadline} className={LABEL}>{t("han")}</label>
            {withDeadlineTime ? (
              <div className="flex gap-2" data-quick-create-deadline>
                <input id={ids.deadline} type="date" value={value.deadline} disabled={disabled} className={cn(INPUT, "os-date-input min-w-0 flex-1")}
                  // Xoá ngày → xoá luôn giờ (giờ chỉ có nghĩa khi có ngày).
                  onChange={(e) => onChange({ ...value, deadline: e.target.value, deadlineTime: e.target.value ? value.deadlineTime : "" })} />
                <label htmlFor={ids.deadlineTime} className="sr-only">{t("gioHan")}</label>
                <input id={ids.deadlineTime} type="time" value={value.deadlineTime} onChange={(e) => set("deadlineTime", e.target.value)}
                  disabled={disabled || !value.deadline} title={value.deadline ? t("gioHan") : t("chonNgayHanTruoc")}
                  className={cn(INPUT, "os-date-input w-[116px] shrink-0")} data-quick-create-deadline-time />
              </div>
            ) : (
              <input id={ids.deadline} type="date" value={value.deadline} onChange={(e) => set("deadline", e.target.value)} disabled={disabled} className={cn(INPUT, "os-date-input")} />
            )}
            {withDeadlineTime && <p className="mt-1 text-[11px] text-slate-500">{value.deadline ? t("gioHanGoiY") : t("chonNgayHanTruoc")}</p>}
          </div>
        )}
        {!hideEstimate && (
          <div className="min-w-0">
            <label htmlFor={ids.estimate} className={LABEL}>{t("gioCongDuKien")}</label>
            <input id={ids.estimate} type="number" min={0} step={0.5} inputMode="decimal" value={value.estimate}
              onChange={(e) => set("estimate", e.target.value)} disabled={disabled} placeholder={t("gio")} className={INPUT} />
          </div>
        )}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="min-w-0">
          <span className={LABEL}>{t("nguoiPhoiHop")}</span>
          <PeopleMultiField label={t("nguoiPhoiHop")} value={value.collaboratorIds} members={members} disabled={disabled}
            freelancerIds={value.freelancerIds}
            onSave={(ids, freelancerIds) => onChange({ ...value, collaboratorIds: ids, freelancerIds })} />
        </div>
        <div className="min-w-0">
          <span id={ids.reviewer} className={LABEL}>{t("nguoiDuyet")}</span>
          <CustomSelect value={value.reviewerId} onChange={(v) => set("reviewerId", v)} aria-labelledby={ids.reviewer} disabled={disabled}
            placeholder={t("chuaChon")} alwaysSearchable
            options={[{ value: "", label: t("chuaChon") }, ...members.map((m) => ({ value: m.id, label: m.name }))]} />
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="min-w-0">
          <span className={LABEL}>{t("linkDauVao")}</span>
          <LinksField label={t("linkDauVao")} value={value.inputLinks} disabled={disabled} onSave={(v) => set("inputLinks", v)} />
        </div>
        <div className="min-w-0">
          <span className={LABEL}>{t("linkKetQua")}</span>
          <LinksField label={t("linkKetQua")} value={value.resultLinks} disabled={disabled} onSave={(v) => set("resultLinks", v)} />
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="min-w-0">
          <span className={LABEL}>{t("nhacAi")}</span>
          <PeopleMultiField label={t("nhacAi")} value={value.remindUserIds} members={members} disabled={disabled}
            onSave={(v) => set("remindUserIds", v)} />
        </div>
        <div className="min-w-0">
          <label htmlFor={ids.remindAt} className={LABEL}>{t("nhacLucGMT7")}</label>
          <input id={ids.remindAt} type="datetime-local" value={value.remindAt} onChange={(e) => set("remindAt", e.target.value)} disabled={disabled} className={cn(INPUT, "os-date-input")} />
        </div>
      </div>
    </div>
  );
}

/**
 * Khối gập "Thêm thông tin" (OGS-84) cho ô tạo nhanh ở Backlog / dự án — cùng các ô với hộp Tạo nhanh. Mặc định đóng để ô tạo nhanh
 * vẫn gọn; mở ra thì nhập được trạng thái, người duyệt, link, hạn, giờ công… ngay lúc tạo.
 */
export function QuickCreateExtraSection({ className, ...fields }: Parameters<typeof QuickCreateExtraFields>[0] & { className?: string }) {
  const t = useTranslations("components.quickCreate.quickCreateExtraFields");
  const [open, setOpen] = useState(false);
  const bodyId = useId();
  return (
    <div className={cn("rounded-lg border border-slate-200 bg-white", className)}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-controls={bodyId}
        className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-[13px] font-semibold text-slate-700 hover:bg-slate-50"
      >
        <span>{fields.hideDeadline ? t("themThongTinKhongHan") : t("themThongTin")}</span>
        <span aria-hidden className="text-slate-400">{open ? "−" : "+"}</span>
      </button>
      {open && (
        <div id={bodyId} className="border-t border-slate-100 px-3 py-3">
          <QuickCreateExtraFields {...fields} />
        </div>
      )}
    </div>
  );
}
