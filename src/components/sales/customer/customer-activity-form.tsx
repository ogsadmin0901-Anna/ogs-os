"use client";

import { useEffect, useState, type ReactNode } from "react";
import type { CustomerActivityType } from "@prisma/client";
import type { CustomerActivityItem } from "@/actions/crm-customer-activities";
import { CustomSelect } from "@/components/custom-select";
import { personOption } from "@/components/ui/person-option";
import { BTN_PRIMARY, BTN_SECONDARY } from "@/components/goals/goal-modal";
import { Field } from "@/components/sales/customer/customer-inputs";
import { FIELD_INPUT, SELECT_WRAP } from "@/components/sales/customer/customer-inputs";

// Form ghi / sửa hoạt động chăm sóc khách: loại (chip có icon), tiêu đề, nội dung, thời điểm, deal liên quan,
// việc tiếp theo (ngày + nội dung + người làm).

export const ACTIVITY_TYPES: { value: CustomerActivityType; label: string; icon: ReactNode }[] = [
  { value: "CALL", label: "Gọi điện", icon: <path d="M22 16.9v3a2 2 0 01-2.2 2 19.8 19.8 0 01-8.6-3.1 19.5 19.5 0 01-6-6A19.8 19.8 0 012.1 4.2 2 2 0 014.1 2h3a2 2 0 012 1.7c.1.9.4 1.8.7 2.7a2 2 0 01-.5 2.1L8 9.8a16 16 0 006 6l1.3-1.3a2 2 0 012.1-.4c.9.3 1.8.6 2.7.7a2 2 0 011.7 2z" /> },
  { value: "MEETING", label: "Gặp mặt", icon: <><circle cx="9" cy="7" r="4" /><path d="M3 21v-2a4 4 0 014-4h4a4 4 0 014 4v2M16 3.1a4 4 0 010 7.8M21 21v-2a4 4 0 00-3-3.9" /></> },
  { value: "EMAIL", label: "Email", icon: <><rect x="2" y="4" width="20" height="16" rx="2" /><path d="M22 7l-10 6L2 7" /></> },
  { value: "MESSAGE", label: "Nhắn tin", icon: <path d="M21 15a2 2 0 01-2 2H7l-4 4V5a2 2 0 012-2h14a2 2 0 012 2z" /> },
  { value: "VISIT", label: "Ghé thăm", icon: <><path d="M21 10c0 7-9 13-9 13S3 17 3 10a9 9 0 0118 0z" /><circle cx="12" cy="10" r="3" /></> },
  { value: "NOTE", label: "Ghi chú", icon: <><path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z" /><path d="M14 2v6h6M16 13H8M16 17H8" /></> },
];

export function ActivityIcon({ type, size = 14 }: { type: CustomerActivityType; size?: number }) {
  const meta = ACTIVITY_TYPES.find((t) => t.value === type);
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {meta?.icon}
    </svg>
  );
}

export interface ActivityDraft {
  type: CustomerActivityType;
  title: string;
  note: string;
  /** "YYYY-MM-DDTHH:mm" giờ máy người dùng */
  occurredAt: string;
  dealId: string;
  followUpAt: string;
  followUpNote: string;
  followUpById: string;
}

function localInputValue(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function draftFrom(item: CustomerActivityItem | null, meId: string): ActivityDraft {
  return {
    type: item?.type ?? "CALL",
    title: item?.title ?? "",
    note: item?.note ?? "",
    // Hoạt động mới: để trống ở lần render đầu (SSR / client khác múi giờ) → ActivityForm điền "bây giờ" sau khi mount.
    occurredAt: item ? localInputValue(new Date(item.occurredAt)) : "",
    dealId: item?.dealId ?? "",
    followUpAt: item?.followUpAt ?? "",
    followUpNote: item?.followUpNote ?? "",
    followUpById: item?.followUpBy?.id ?? meId,
  };
}

/** Draft → input của createCustomerActivity / updateCustomerActivity. */
export function draftToInput(d: ActivityDraft) {
  return {
    type: d.type,
    title: d.title.trim() || null,
    note: d.note.trim() || null,
    occurredAt: d.occurredAt ? new Date(d.occurredAt).toISOString() : undefined,
    dealId: d.dealId || null,
    followUpAt: d.followUpAt || null,
    followUpNote: d.followUpAt ? d.followUpNote.trim() || null : null,
    followUpById: d.followUpAt ? d.followUpById || null : null,
  };
}

interface ActivityFormProps {
  initial: ActivityDraft;
  deals: { id: string; label: string }[];
  members: { id: string; name: string; avatarUrl?: string | null }[];
  submitLabel: string;
  saving: boolean;
  onSubmit: (draft: ActivityDraft) => void;
  onCancel?: () => void;
  autoFocus?: boolean;
}

export function ActivityForm({ initial, deals, members, submitLabel, saving, onSubmit, onCancel, autoFocus }: ActivityFormProps) {
  const [d, setD] = useState(initial);
  const [showFollowUp, setShowFollowUp] = useState(!!initial.followUpAt);
  const set = (patch: Partial<ActivityDraft>) => setD((prev) => ({ ...prev, ...patch }));
  useEffect(() => {
    setD((prev) => (prev.occurredAt ? prev : { ...prev, occurredAt: localInputValue(new Date()) }));
  }, []);
  const canSave = !!(d.title.trim() || d.note.trim());

  // Bố cục theo bề rộng KHUNG chứa (container query) — form nằm trong cột phải hẹp lẫn tab rộng.
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (canSave) onSubmit(showFollowUp ? d : { ...d, followUpAt: "", followUpNote: "" });
      }}
      className="@container space-y-3"
      aria-label="Ghi hoạt động"
    >
      <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Loại hoạt động">
        {ACTIVITY_TYPES.map((t) => {
          const active = d.type === t.value;
          return (
            <button
              key={t.value}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => set({ type: t.value })}
              className={`inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[12px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 ${
                active ? "border-blue-300 bg-blue-50 text-blue-700 shadow-[inset_0_0_0_1px_rgba(59,130,246,0.25)]" : "border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50"
              }`}
            >
              <ActivityIcon type={t.value} size={13} />
              {t.label}
            </button>
          );
        })}
      </div>
      <div className="grid gap-3 @lg:grid-cols-[minmax(0,1fr)_190px]">
        <Field label="Tiêu đề" htmlFor="act-title">
          <input id="act-title" autoFocus={autoFocus} value={d.title} onChange={(e) => set({ title: e.target.value })} maxLength={200} className={FIELD_INPUT} placeholder="VD: Gọi tư vấn sản phẩm" />
        </Field>
        <Field label="Thời điểm" htmlFor="act-at">
          <input id="act-at" type="datetime-local" value={d.occurredAt} onChange={(e) => set({ occurredAt: e.target.value })} className={FIELD_INPUT} />
        </Field>
      </div>
      <Field label="Nội dung" htmlFor="act-note">
        <textarea id="act-note" value={d.note} onChange={(e) => set({ note: e.target.value })} rows={3} maxLength={5000} className={`${FIELD_INPUT} h-auto py-2`} placeholder="Khách nói gì, cần gì, đã thống nhất gì…" />
      </Field>
      {deals.length > 0 && (
        <Field label="Deal liên quan" htmlFor="act-deal">
          <div className={SELECT_WRAP}><CustomSelect id="act-deal" value={d.dealId} onChange={(v) => set({ dealId: v })} options={[{ value: "", label: "— Không gắn deal —" }, ...deals.map((x) => ({ value: x.id, label: x.label }))]} aria-label="Deal liên quan" /></div>
        </Field>
      )}
      {showFollowUp ? (
        <fieldset className="rounded-lg border border-slate-200 bg-slate-50/50 p-3">
          <legend className="flex items-center gap-2 px-1 text-[12px] font-medium text-slate-600">
            Việc tiếp theo
            <button type="button" onClick={() => setShowFollowUp(false)} className="rounded px-1 text-[12px] font-medium text-slate-500 hover:text-red-600">Bỏ</button>
          </legend>
          <div className="grid gap-3 @xl:grid-cols-[150px_minmax(0,1fr)_170px]">
            <Field label="Ngày" htmlFor="act-fu-date">
              <input id="act-fu-date" type="date" value={d.followUpAt} onChange={(e) => set({ followUpAt: e.target.value })} className={FIELD_INPUT} />
            </Field>
            <Field label="Việc cần làm" htmlFor="act-fu-note">
              <input id="act-fu-note" value={d.followUpNote} onChange={(e) => set({ followUpNote: e.target.value })} maxLength={500} className={FIELD_INPUT} placeholder="VD: Gửi báo giá" />
            </Field>
            <Field label="Người làm" htmlFor="act-fu-by">
              <div className={SELECT_WRAP}><CustomSelect id="act-fu-by" value={d.followUpById} onChange={(v) => set({ followUpById: v })} options={members.map((m) => personOption(m))} aria-label="Người làm việc tiếp theo" /></div>
            </Field>
          </div>
          {!d.followUpAt && <p className="mt-2 text-[12px] text-slate-500">Chọn ngày để hẹn việc tiếp theo.</p>}
        </fieldset>
      ) : (
        <button type="button" onClick={() => setShowFollowUp(true)} className="inline-flex items-center gap-1.5 rounded-md px-1 text-[12px] font-semibold text-blue-700 hover:text-blue-800 hover:underline">
          <span aria-hidden>+</span> Hẹn việc tiếp theo
        </button>
      )}
      <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
        <button type="submit" className={BTN_PRIMARY} disabled={saving || !canSave}>{saving ? "Đang lưu…" : submitLabel}</button>
        {onCancel && <button type="button" className={BTN_SECONDARY} onClick={onCancel}>Huỷ</button>}
        {!canSave && <span className="text-[12px] text-slate-500">Nhập tiêu đề hoặc nội dung</span>}
      </div>
    </form>
  );
}
