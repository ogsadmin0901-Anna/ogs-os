"use client";

import { useId, useState } from "react";
import { CustomSelect } from "@/components/custom-select";
import { PeopleMultiField } from "@/components/spaces/task-fields/people-multi-field";
import { LinksField } from "@/components/spaces/task-fields/links-field";
import { STATUS_DOT, STATUS_OPTIONS } from "@/lib/work-item-status";
import { BLOCKED_REASON_MAX } from "@/lib/work-item-status-model";
import type { QuickCreateExtra } from "@/lib/quick-create-extra";
import { cn } from "@/lib/utils";

// Mục "Thêm thông tin" của hộp Tạo nhanh (OGS-35): trạng thái (Bị chặn → ô lý do bắt buộc), ưu tiên, hạn, giờ công dự kiến,
// người phối hợp, người duyệt, link đầu vào / kết quả, nhắc ai / lúc nào (GMT+7). Máy chủ kiểm lại mọi điều kiện (createWorkItem).

export { EMPTY_QUICK_CREATE_EXTRA, quickCreateExtraBlocked, type QuickCreateExtra } from "@/lib/quick-create-extra";

const PRIORITY_OPTIONS = [
  { value: "CRITICAL", label: "Khẩn cấp" },
  { value: "HIGH", label: "Cao" },
  { value: "MEDIUM", label: "Trung bình" },
  { value: "LOW", label: "Thấp" },
];

const INPUT =
  "h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-800 placeholder:text-slate-400 focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100 disabled:opacity-60";
const LABEL = "mb-1.5 block text-[13px] font-semibold text-slate-900";

export function QuickCreateExtraFields({ value, onChange, members, disabled, hideDeadline = false }: {
  value: QuickCreateExtra;
  onChange: (next: QuickCreateExtra) => void;
  members: readonly { id: string; name: string; avatarUrl?: string | null }[];
  disabled: boolean;
  /** Form đã có ô "Hạn (ngày giờ)" riêng (Tạo task ở CRM) → ẩn ô Hạn (ngày). */
  hideDeadline?: boolean;
}) {
  const ids = { status: useId(), priority: useId(), deadline: useId(), estimate: useId(), reviewer: useId(), reason: useId(), remindAt: useId() };
  const set = <K extends keyof QuickCreateExtra>(key: K, v: QuickCreateExtra[K]) => onChange({ ...value, [key]: v });
  const needsPic = value.status === "IN_PROGRESS" || value.status === "IN_REVIEW" || value.status === "DONE";

  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="min-w-0">
          <span id={ids.status} className={LABEL}>Trạng thái</span>
          <CustomSelect value={value.status} onChange={(v) => set("status", v)} aria-labelledby={ids.status} disabled={disabled}
            options={STATUS_OPTIONS.map((o) => ({ ...o, leading: <span className={cn("h-2 w-2 shrink-0 rounded-full", STATUS_DOT[o.value])} /> }))} />
          {needsPic && <p className="mt-1 text-[11px] text-slate-500">Trạng thái này cần chọn Người làm (PIC).</p>}
        </div>
        <div className="min-w-0">
          <span id={ids.priority} className={LABEL}>Ưu tiên</span>
          <CustomSelect value={value.priority} onChange={(v) => set("priority", v)} aria-labelledby={ids.priority} disabled={disabled} options={PRIORITY_OPTIONS} />
        </div>
      </div>

      {value.status === "BLOCKED" && (
        <div>
          <label htmlFor={ids.reason} className={LABEL}>Lý do bị chặn <span className="text-red-600">*</span></label>
          <textarea id={ids.reason} value={value.blockedReason} onChange={(e) => set("blockedReason", e.target.value)} disabled={disabled}
            maxLength={BLOCKED_REASON_MAX} rows={2} required placeholder="Vd: Chờ khách gửi file thiết kế"
            className="w-full resize-y rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100" />
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        {!hideDeadline && (
          <div className="min-w-0">
            <label htmlFor={ids.deadline} className={LABEL}>Hạn</label>
            <input id={ids.deadline} type="date" value={value.deadline} onChange={(e) => set("deadline", e.target.value)} disabled={disabled} className={INPUT} />
          </div>
        )}
        <div className="min-w-0">
          <label htmlFor={ids.estimate} className={LABEL}>Giờ công dự kiến</label>
          <input id={ids.estimate} type="number" min={0} step={0.5} inputMode="decimal" value={value.estimate}
            onChange={(e) => set("estimate", e.target.value)} disabled={disabled} placeholder="Giờ" className={INPUT} />
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="min-w-0">
          <span className={LABEL}>Người phối hợp</span>
          <PeopleMultiField label="Người phối hợp" value={value.collaboratorIds} members={members} disabled={disabled}
            onSave={(v) => set("collaboratorIds", v)} />
        </div>
        <div className="min-w-0">
          <span id={ids.reviewer} className={LABEL}>Người duyệt</span>
          <CustomSelect value={value.reviewerId} onChange={(v) => set("reviewerId", v)} aria-labelledby={ids.reviewer} disabled={disabled}
            placeholder="Chưa chọn" alwaysSearchable
            options={[{ value: "", label: "Chưa chọn" }, ...members.map((m) => ({ value: m.id, label: m.name }))]} />
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="min-w-0">
          <span className={LABEL}>Link đầu vào</span>
          <LinksField label="Link đầu vào" value={value.inputLinks} disabled={disabled} onSave={(v) => set("inputLinks", v)} />
        </div>
        <div className="min-w-0">
          <span className={LABEL}>Link kết quả</span>
          <LinksField label="Link kết quả" value={value.resultLinks} disabled={disabled} onSave={(v) => set("resultLinks", v)} />
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="min-w-0">
          <span className={LABEL}>Nhắc ai</span>
          <PeopleMultiField label="Nhắc ai" value={value.remindUserIds} members={members} disabled={disabled}
            onSave={(v) => set("remindUserIds", v)} />
        </div>
        <div className="min-w-0">
          <label htmlFor={ids.remindAt} className={LABEL}>Nhắc lúc (GMT+7)</label>
          <input id={ids.remindAt} type="datetime-local" value={value.remindAt} onChange={(e) => set("remindAt", e.target.value)} disabled={disabled} className={INPUT} />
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
        <span>Thêm thông tin (trạng thái, ưu tiên, {fields.hideDeadline ? "" : "hạn, "}người duyệt, link, nhắc việc)</span>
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
