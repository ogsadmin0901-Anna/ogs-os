"use client";

import { useCallback, useEffect, useState, type ReactNode, type SetStateAction } from "react";
import type { CustomerActivityType } from "@prisma/client";
import type { CustomerActivityItem } from "@/actions/crm-customer-activities";
import { getCustomerContacts } from "@/actions/crm-customer-info";
import { getCustomerWork } from "@/actions/crm-customer-work";
import { CustomSelect } from "@/components/custom-select";
import { personOption } from "@/components/ui/person-option";
import { BTN_PRIMARY, BTN_SECONDARY } from "@/components/goals/goal-modal";
import { Field } from "@/components/sales/customer/customer-inputs";
import { FIELD_INPUT, SELECT_WRAP } from "@/components/sales/customer/customer-inputs";
import {
  DocumentsEditor,
  FollowUpTaskSection,
  documentFieldError,
  isBlankDocument,
  newDocumentDraft,
  ParticipantPicker,
  type DocumentDraft,
  type FollowUpMode,
  type ParticipantDraft,
  type PickedTask,
} from "@/components/sales/customer/customer-activity-inputs";
import {
  customerTaskDraftProblem,
  customerTaskDraftToInput,
  emptyCustomerTaskDraft,
  type CustomerTaskDraft,
  type CustomerTaskProject,
} from "@/components/sales/customer/customer-task-fields";
import { activityTypeLabel, formActivityTypes } from "@/lib/crm/customer-activity-model";
import { useTranslations } from "next-intl";
import type { Translate } from "@/i18n/translate";

// Form ghi / sửa tương tác với khách (OGS-65): loại (Họp / Gọi / Email / Ghi chú — tương tác cũ giữ loại cũ), tiêu đề, ngày giờ, người
// tham gia, tóm tắt, cam kết, link tài liệu (cờ "Hạn chế"), deal liên quan, follow up = task chuẩn của OS (tạo mới — bắt buộc PIC và Hạn —
// hoặc gắn task có sẵn). Tương tác cũ có "Việc tiếp theo" kiểu cũ vẫn sửa được khối đó (không chuyển sang task).

export const ACTIVITY_TYPES: { value: CustomerActivityType; label: string; icon: ReactNode }[] = [
  { value: "MEETING", label: activityTypeLabel("MEETING"), icon: <><circle cx="9" cy="7" r="4" /><path d="M3 21v-2a4 4 0 014-4h4a4 4 0 014 4v2M16 3.1a4 4 0 010 7.8M21 21v-2a4 4 0 00-3-3.9" /></> },
  { value: "CALL", label: activityTypeLabel("CALL"), icon: <path d="M22 16.9v3a2 2 0 01-2.2 2 19.8 19.8 0 01-8.6-3.1 19.5 19.5 0 01-6-6A19.8 19.8 0 012.1 4.2 2 2 0 014.1 2h3a2 2 0 012 1.7c.1.9.4 1.8.7 2.7a2 2 0 01-.5 2.1L8 9.8a16 16 0 006 6l1.3-1.3a2 2 0 012.1-.4c.9.3 1.8.6 2.7.7a2 2 0 011.7 2z" /> },
  { value: "EMAIL", label: activityTypeLabel("EMAIL"), icon: <><rect x="2" y="4" width="20" height="16" rx="2" /><path d="M22 7l-10 6L2 7" /></> },
  { value: "NOTE", label: activityTypeLabel("NOTE"), icon: <><path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z" /><path d="M14 2v6h6M16 13H8M16 17H8" /></> },
  { value: "MESSAGE", label: activityTypeLabel("MESSAGE"), icon: <path d="M21 15a2 2 0 01-2 2H7l-4 4V5a2 2 0 012-2h14a2 2 0 012 2z" /> },
  { value: "VISIT", label: activityTypeLabel("VISIT"), icon: <><path d="M21 10c0 7-9 13-9 13S3 17 3 10a9 9 0 0118 0z" /><circle cx="12" cy="10" r="3" /></> },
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
  participants: ParticipantDraft[];
  commitment: string;
  documents: DocumentDraft[];
  /** Số tài liệu hạn chế người xem không thấy — > 0 thì không sửa / không gửi danh sách tài liệu (tránh xoá mất). */
  hiddenDocuments: number;
  followUpMode: FollowUpMode;
  task: CustomerTaskDraft;
  linkTask: PickedTask | null;
}

function localInputValue(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** Task follow up luôn lưu vào space Clients của khách (OGS-150 — máy chủ quyết, form không chọn space). */
export function draftFrom(item: CustomerActivityItem | null, meId: string): ActivityDraft {
  return {
    type: item?.type ?? "MEETING",
    title: item?.title ?? "",
    note: item?.note ?? "",
    // Hoạt động mới: để trống ở lần render đầu (SSR / client khác múi giờ) → ActivityForm điền "bây giờ" sau khi mount.
    occurredAt: item ? localInputValue(new Date(item.occurredAt)) : "",
    dealId: item?.dealId ?? "",
    followUpAt: item?.followUpAt ?? "",
    followUpNote: item?.followUpNote ?? "",
    followUpById: item?.followUpBy?.id ?? meId,
    participants: (item?.participants ?? []).map((p) => ({ kind: p.kind, id: p.id, name: p.name })),
    commitment: item?.commitment ?? "",
    documents: (item?.documents ?? []).map((d) => newDocumentDraft(d)),
    hiddenDocuments: item?.hiddenDocuments ?? 0,
    followUpMode: "none",
    task: emptyCustomerTaskDraft(),
    linkTask: null,
  };
}

/** Draft → input của createCustomerActivity / updateCustomerActivity. */
export function draftToInput(d: ActivityDraft) {
  const followUpTask =
    d.followUpMode === "create"
      ? { mode: "create" as const, task: customerTaskDraftToInput(d.task) }
      : d.followUpMode === "link" && d.linkTask
        ? { mode: "link" as const, workItemId: d.linkTask.id }
        : null;
  return {
    type: d.type,
    title: d.title.trim() || null,
    note: d.note.trim() || null,
    occurredAt: d.occurredAt ? new Date(d.occurredAt).toISOString() : undefined,
    dealId: d.dealId || null,
    followUpAt: d.followUpAt || null,
    followUpNote: d.followUpAt ? d.followUpNote.trim() || null : null,
    followUpById: d.followUpAt ? d.followUpById || null : null,
    participants: d.participants.map((p) => (p.kind === "text" ? { kind: "text" as const, name: p.name } : { kind: p.kind, id: p.id ?? "" })),
    commitment: d.commitment.trim() || null,
    ...(d.hiddenDocuments > 0
      ? {}
      : {
          documents: d.documents
            .filter((x) => !isBlankDocument(x))
            .map((x) => ({ kind: x.kind, name: x.name.trim(), url: x.url.trim(), restricted: x.restricted })),
        }),
    ...(followUpTask ? { followUpTask } : {}),
  };
}

/** Lý do chưa lưu được (null = đủ) — nút Lưu tắt + hiện lý do. */
export function activityDraftProblem(tr: Translate, d: ActivityDraft, tTask: Translate): string | null {
  if (!d.title.trim() && !d.note.trim()) return tr("nhapTieuDeHoacTom");
  if (d.hiddenDocuments === 0 && d.documents.some((x) => documentFieldError(x, true))) return tr("suaLinkTaiLieuChua");
  if (d.followUpMode === "create") {
    const p = customerTaskDraftProblem(tTask, d.task, { assignee: true, deadline: true });
    if (p) return tr("loiViecTiepTheo", { problem: `${p.charAt(0).toLowerCase()}${p.slice(1)}` });
  }
  if (d.followUpMode === "link" && !d.linkTask) return tr("chonTaskCoSanDe");
  return null;
}

interface ActivityFormProps {
  spaceId: string;
  customerId: string;
  initial: ActivityDraft;
  deals: { id: string; label: string }[];
  members: { id: string; name: string; avatarUrl?: string | null }[];
  submitLabel: string;
  saving: boolean;
  onSubmit: (draft: ActivityDraft) => void;
  onCancel?: () => void;
  autoFocus?: boolean;
  /** Sửa tương tác đã có task follow up → không thêm task nữa. */
  hasTask?: boolean;
  /** id cho <form> (nút Lưu nằm ở chân hộp thoại). Có → không vẽ hàng nút trong form. */
  formId?: string;
  /** Báo lý do chưa lưu được + đã bấm Lưu chưa (nút ở chân hộp thoại). */
  onProblem?: (problem: string | null, submitted: boolean) => void;
}

export function ActivityForm({ spaceId, customerId, initial, deals, members, submitLabel, saving, onSubmit, onCancel, autoFocus, hasTask, formId, onProblem }: ActivityFormProps) {
  const tlActivityType = useTranslations("common.activityType");
  const tr = useTranslations("components.sales.customer.customerActivityForm");
  const tlCrm = useTranslations("common.crmLabels");
  const tCustomerTaskFields = useTranslations("components.sales.customer.customerTaskFields");
  const [d, setD] = useState(initial);
  const [submitted, setSubmitted] = useState(false);
  const [contacts, setContacts] = useState<{ id: string; name: string; title?: string | null }[] | null>(null);
  const [projects, setProjects] = useState<CustomerTaskProject[] | null>(null);
  const showLegacyFollowUp = !!initial.followUpAt;
  const set = (patch: Partial<ActivityDraft>) => setD((prev) => ({ ...prev, ...patch }));
  const setTask = useCallback(
    (u: SetStateAction<CustomerTaskDraft>) => setD((prev) => ({ ...prev, task: typeof u === "function" ? u(prev.task) : u })),
    [],
  );
  const setDocuments = useCallback(
    (u: SetStateAction<DocumentDraft[]>) => setD((prev) => ({ ...prev, documents: typeof u === "function" ? u(prev.documents) : u })),
    [],
  );

  useEffect(() => {
    setD((prev) => (prev.occurredAt ? prev : { ...prev, occurredAt: localInputValue(new Date()) }));
  }, []);
  // Đầu mối của khách (OGS-59) cho ô Người tham gia — lỗi tải thì vẫn chọn được nhân viên / gõ tên.
  useEffect(() => {
    let alive = true;
    getCustomerContacts(spaceId, customerId)
      .then((list) => alive && setContacts(list.map((c) => ({ id: c.id, name: c.fullName, title: c.title }))))
      .catch(() => alive && setContacts([]));
    return () => {
      alive = false;
    };
  }, [spaceId, customerId]);
  // Dự án đã gắn khách — chỉ nạp khi chọn "Tạo task mới".
  const wantProjects = d.followUpMode === "create";
  useEffect(() => {
    if (!wantProjects || projects !== null) return;
    let alive = true;
    getCustomerWork(spaceId, customerId)
      .then((w) => alive && setProjects(w.projects.map((p) => ({ id: p.id, name: p.name, spaceId: p.spaceId, spaceName: p.spaceName }))))
      .catch(() => alive && setProjects([]));
    return () => {
      alive = false;
    };
  }, [wantProjects, projects, spaceId, customerId]);

  const problem = activityDraftProblem(tr, d, tCustomerTaskFields);
  useEffect(() => onProblem?.(problem, submitted), [problem, submitted, onProblem]);
  const types = formActivityTypes(initial.type);

  // Bố cục theo bề rộng KHUNG chứa (container query) — form nằm trong cột phải hẹp lẫn tab rộng / hộp thoại.
  return (
    <form
      id={formId}
      onSubmit={(e) => {
        e.preventDefault();
        setSubmitted(true);
        if (!problem && !saving) onSubmit(showLegacyFollowUp ? d : { ...d, followUpAt: "", followUpNote: "" });
      }}
      className="@container space-y-3"
      aria-label={tr("ghiTuongTac")}
    >
      <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={tr("loaiTuongTac")}>
        {ACTIVITY_TYPES.filter((t) => types.includes(t.value)).map((t) => {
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
              {tlActivityType(t.value)}
            </button>
          );
        })}
      </div>
      <div className="grid gap-3 @lg:grid-cols-[minmax(0,1fr)_190px]">
        <Field label={tr("tieuDe")} htmlFor="act-title">
          <input id="act-title" autoFocus={autoFocus} value={d.title} onChange={(e) => set({ title: e.target.value })} maxLength={200} className={FIELD_INPUT} placeholder={tr("vDHopChotPhamVi")} />
        </Field>
        <Field label={tr("ngayGio")} htmlFor="act-at">
          <input id="act-at" type="datetime-local" value={d.occurredAt} onChange={(e) => set({ occurredAt: e.target.value })} className={FIELD_INPUT} />
        </Field>
      </div>
      <Field label={tr("nguoiThamGia")} htmlFor="act-participants">
        <ParticipantPicker value={d.participants} onChange={(participants) => set({ participants })} members={members} contacts={contacts} disabled={saving} />
      </Field>
      <Field label={tr("tomTat")} htmlFor="act-note">
        <textarea id="act-note" value={d.note} onChange={(e) => set({ note: e.target.value })} rows={3} maxLength={5000} className={`${FIELD_INPUT} h-auto py-2`} placeholder={tr("khachNoiGiCanGi")} />
      </Field>
      <Field label={tr("camKet")} htmlFor="act-commitment">
        <textarea id="act-commitment" value={d.commitment} onChange={(e) => set({ commitment: e.target.value })} rows={2} maxLength={2000} className={`${FIELD_INPUT} h-auto py-2`} placeholder={tr("haiBenDaThongNhat")} />
      </Field>
      <div>
        <p className="mb-1.5 text-[12px] font-medium text-slate-600">{tr("taiLieuBienBanBrief")}</p>
        {d.hiddenDocuments > 0 ? (
          <p className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-[12px] text-slate-600">
            {tr("coBanKhongXemDuoc", { value: tlCrm("taiLieuHanChe", { count: d.hiddenDocuments }) })}
          </p>
        ) : (
          <DocumentsEditor value={d.documents} onChange={setDocuments} submitted={submitted} disabled={saving} />
        )}
      </div>
      {deals.length > 0 && (
        <Field label={tr("dealLienQuan")} htmlFor="act-deal">
          <div className={SELECT_WRAP}><CustomSelect id="act-deal" value={d.dealId} onChange={(v) => set({ dealId: v })} options={[{ value: "", label: tr("khongGanDeal") }, ...deals.map((x) => ({ value: x.id, label: x.label }))]} aria-label={tr("dealLienQuan")} /></div>
        </Field>
      )}
      {showLegacyFollowUp && (
        <fieldset className="rounded-lg border border-slate-200 bg-slate-50/50 p-3">
          <legend className="px-1 text-[12px] font-medium text-slate-600">{tr("viecTiepTheoKieuCu")}</legend>
          <div className="grid gap-3 @xl:grid-cols-[150px_minmax(0,1fr)_170px]">
            <Field label={tr("ngay")} htmlFor="act-fu-date">
              <input id="act-fu-date" type="date" value={d.followUpAt} onChange={(e) => set({ followUpAt: e.target.value })} className={FIELD_INPUT} />
            </Field>
            <Field label={tr("viecCanLam")} htmlFor="act-fu-note">
              <input id="act-fu-note" value={d.followUpNote} onChange={(e) => set({ followUpNote: e.target.value })} maxLength={500} className={FIELD_INPUT} placeholder={tr("vDGuiBaoGia")} />
            </Field>
            <Field label={tr("nguoiLam")} htmlFor="act-fu-by">
              <div className={SELECT_WRAP}><CustomSelect id="act-fu-by" value={d.followUpById} onChange={(v) => set({ followUpById: v })} options={members.map((m) => personOption(m))} aria-label={tr("nguoiLamViecTiepTheo")} /></div>
            </Field>
          </div>
        </fieldset>
      )}
      {!hasTask && (
        <FollowUpTaskSection
          spaceId={spaceId}
          customerId={customerId}
          mode={d.followUpMode}
          onMode={(followUpMode) => set({ followUpMode })}
          task={d.task}
          setTask={setTask}
          picked={d.linkTask}
          onPick={(linkTask) => set({ linkTask })}
          projects={projects}
          disabled={saving}
        />
      )}
      {!formId && (
        <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
          <button type="submit" className={BTN_PRIMARY} disabled={saving}>{saving ? tr("dangLuu") : submitLabel}</button>
          {onCancel && <button type="button" className={BTN_SECONDARY} onClick={onCancel}>{tr("huy")}</button>}
          {problem && <span className={`text-[12px] ${submitted ? "text-red-700" : "text-slate-500"}`} role={submitted ? "alert" : undefined}>{problem}</span>}
        </div>
      )}
    </form>
  );
}
