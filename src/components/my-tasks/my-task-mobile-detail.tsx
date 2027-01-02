"use client";

import { useCallback, useId, useState, type FormEvent, type ReactNode } from "react";
import { toast } from "sonner";
import { Check, FilePlus2, LoaderCircle, RefreshCw } from "lucide-react";
import type { WorkItemStatus } from "@prisma/client";
import { addWorkEvidence } from "@/actions/work-evidence";
import { actionErrorMessage, isActionError } from "@/lib/action-error";
import { hasDescription } from "@/lib/calendar-discussion";
import type { Ymd } from "@/lib/calendar-time";
import type { MyWorkEntry } from "@/lib/my-work-types";
import {
  EVIDENCE_LINK_MAX,
  EVIDENCE_NOTE_MAX,
  evidenceErrors,
  hasEvidenceErrors,
  type EvidenceErrors,
} from "@/lib/work-evidence-model";
import { SUBTASK_STATUSES, WORK_ITEM_STATUSES, isClosedStatus } from "@/lib/work-item-status";
import { BlockedReasonDialog } from "@/components/spaces/task-fields/blocked-reason-dialog";
import { RichTextView } from "@/components/spaces/calendar/calendar-discussion-comments";
import { useCalendarDiscussion } from "@/components/spaces/calendar/use-calendar-discussion";
import { useTaskDetail, type TaskStatusChange } from "@/components/spaces/calendar/use-task-detail";
import { M_BTN_PRIMARY, M_BTN_SECONDARY, M_INPUT, M_TEXTAREA, MobileScreen, MobileSheet } from "@/components/mobile/mobile-ui";
import { STATUS_CHIP, STATUS_LABEL, deadlineRelative, deadlineText } from "./my-work-format";
import { useTranslations } from "next-intl";
import { useAppLocale } from "@/components/i18n/use-format";
import { CompleteTaskButton } from "@/components/complete-task/complete-task-button";
import type { CompleteTaskHandlers } from "@/components/complete-task/use-complete-task";
import { TaskDueField } from "@/components/spaces/task-fields/task-due-field";
import { TaskDetailReview } from "@/components/task-review/task-detail-review";
import { TaskBatchProgress } from "@/components/task-batch/task-batch-progress";

// Chi tiết việc trên điện thoại (OGS-64) — màn toàn khung mở từ nút "Mở việc" của thẻ việc: tên, mã, khách · dự án, hạn (giờ VN),
// trạng thái, người được giao, nội dung cần làm. Nút "Đánh dấu hoàn thành" / "Gửi duyệt" ở đầu (OGS-136). Thanh đáy:
//  - "Đổi trạng thái" (chỉ khi có quyền — setCalendarTaskStatus: "Sửa việc" của space, như drawer máy tính; không quyền → ẩn nút).
//    Việc: 6 trạng thái (OGS-35 — "Bị chặn" hỏi lý do); subtask: 3 trạng thái gốc.
//  - "Thêm bằng chứng" (ghi chú hoặc link → bình luận có nhãn "Bằng chứng"; chỉ khi bình luận được trên việc). Link còn ghi thêm vào
//    "Link kết quả" của việc khi người dùng sửa được việc (src/actions/work-evidence.ts).
// Màn này KHÔNG có thao tác tạo / sửa / xoá lịch.

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex gap-3 py-2.5">
      <dt className="w-24 shrink-0 text-[13px] text-slate-500">{label}</dt>
      <dd className="min-w-0 flex-1 break-words text-[15px] text-slate-800">{children}</dd>
    </div>
  );
}

function StatusSheet({ current, kind, onPick, onClose }: {
  current: WorkItemStatus;
  kind: "item" | "subtask";
  onPick: (status: WorkItemStatus, blockedReason?: string) => Promise<void>;
  onClose: () => void;
}) {
  const t = useTranslations("components.myTasks.myTaskMobileDetail");
  const tFormat = useTranslations("components.myTasks.myWorkFormat");
  const [sending, setSending] = useState<WorkItemStatus | null>(null);
  const [askBlocked, setAskBlocked] = useState(false);
  const statuses: readonly WorkItemStatus[] = kind === "subtask" ? SUBTASK_STATUSES : WORK_ITEM_STATUSES;
  const send = async (status: WorkItemStatus, blockedReason?: string) => {
    setSending(status);
    await onPick(status, blockedReason);
    setSending(null);
    onClose();
  };
  const pick = (status: WorkItemStatus) => {
    if (sending) return;
    if (status === current) return onClose();
    if (status === "BLOCKED") return setAskBlocked(true);
    void send(status);
  };
  return (
    <MobileSheet title={t("doiTrangThai")} onClose={onClose} busy={sending !== null}>
      <BlockedReasonDialog
        open={askBlocked}
        onCancel={() => setAskBlocked(false)}
        onConfirm={(reason) => {
          setAskBlocked(false);
          void send("BLOCKED", reason);
        }}
      />
      <ul className="space-y-2 pb-1" role="list">
        {statuses.map((status) => {
          const active = status === current;
          return (
            <li key={status}>
              <button
                type="button"
                onClick={() => pick(status)}
                disabled={sending !== null}
                aria-pressed={active}
                data-status-option={status}
                className={`flex h-12 w-full items-center gap-3 rounded-lg border px-3 text-left text-[15px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 disabled:opacity-70 ${
                  active ? "border-blue-300 bg-blue-50 text-blue-800" : "border-slate-200 bg-white text-slate-800 hover:bg-slate-50"
                }`}
              >
                <span className={`rounded-full px-2 py-0.5 text-[12px] font-semibold ${STATUS_CHIP[status]}`}>{STATUS_LABEL(tFormat)[status]}</span>
                <span className="flex-1" />
                {sending === status ? (
                  <LoaderCircle size={18} aria-hidden className="animate-spin text-blue-600" />
                ) : (
                  active && <Check size={18} aria-hidden className="text-blue-600" />
                )}
                {active && <span className="sr-only">{t("dangChon")}</span>}
              </button>
            </li>
          );
        })}
      </ul>
    </MobileSheet>
  );
}

function EvidenceSheet({ entry, onClose, onSaved }: { entry: MyWorkEntry; onClose: () => void; onSaved: () => void }) {
  const t = useTranslations("components.myTasks.myTaskMobileDetail");
  const ids = { note: useId(), link: useId(), noteErr: useId(), linkErr: useId() };
  const [note, setNote] = useState("");
  const [link, setLink] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const rawErrors: EvidenceErrors = submitted ? evidenceErrors({ note, link }) : {};
  // Câu lỗi theo ngôn ngữ người xem (model trả câu tiếng Việt cho server).
  const errors: EvidenceErrors = {
    ...(rawErrors.form ? { form: t("nhapGhiChuHoacLink") } : {}),
    ...(rawErrors.note ? { note: t("ghiChuToiDa", { max: EVIDENCE_NOTE_MAX }) } : {}),
    ...(rawErrors.link
      ? { link: link.trim().length > EVIDENCE_LINK_MAX ? t("linkToiDa", { max: EVIDENCE_LINK_MAX }) : t("linkKhongHopLe") }
      : {}),
  };

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setSubmitted(true);
    if (saving || hasEvidenceErrors(evidenceErrors({ note, link }))) return;
    setSaving(true);
    setSendError(null);
    try {
      const saved = await addWorkEvidence({ task: { kind: entry.kind, id: entry.id }, note, link });
      toast.success(saved.resultLinkSaved ? t("daThemBangChungVaLink") : t("daThemBangChung"));
      onSaved();
    } catch (err) {
      // Lỗi mạng / lỗi lạ → giữ nội dung để gửi lại; server từ chối → câu của server.
      setSendError(isActionError(err) ? actionErrorMessage(err) : t("chuaGuiDuoc"));
      setSaving(false);
    }
  };

  return (
    <MobileSheet title={t("themBangChung")} onClose={onClose} busy={saving}>
      <form onSubmit={submit} noValidate className="space-y-3 pb-1">
        <p className="text-[13px] text-slate-600">{t("bangChungHint")}</p>
        <div>
          <label htmlFor={ids.note} className="mb-1 block text-[13px] font-medium text-slate-700">
            {t("ghiChu")}
          </label>
          <textarea
            id={ids.note}
            rows={4}
            value={note}
            maxLength={EVIDENCE_NOTE_MAX}
            onChange={(e) => setNote(e.target.value)}
            placeholder={t("ghiChuPlaceholder")}
            aria-invalid={errors.note ? true : undefined}
            aria-describedby={errors.note ? ids.noteErr : undefined}
            className={M_TEXTAREA}
          />
          {errors.note && <p id={ids.noteErr} className="mt-1 text-[13px] text-red-600">{errors.note}</p>}
        </div>
        <div>
          <label htmlFor={ids.link} className="mb-1 block text-[13px] font-medium text-slate-700">
            {t("link")}
          </label>
          <input
            id={ids.link}
            type="url"
            inputMode="url"
            autoCapitalize="off"
            autoCorrect="off"
            value={link}
            maxLength={EVIDENCE_LINK_MAX}
            onChange={(e) => setLink(e.target.value)}
            placeholder={t("linkPlaceholder")}
            aria-invalid={errors.link ? true : undefined}
            aria-describedby={errors.link ? ids.linkErr : undefined}
            className={M_INPUT}
          />
          {errors.link && <p id={ids.linkErr} className="mt-1 text-[13px] text-red-600">{errors.link}</p>}
        </div>
        {(errors.form || sendError) && (
          <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-[13px] font-medium text-red-700">
            {errors.form ?? sendError}
          </p>
        )}
        <div className="grid grid-cols-2 gap-2 pt-1">
          <button type="button" onClick={onClose} disabled={saving} className={M_BTN_SECONDARY}>
            {t("huy")}
          </button>
          <button type="submit" disabled={saving} className={M_BTN_PRIMARY}>
            {saving && <LoaderCircle size={16} aria-hidden className="animate-spin" />}
            {saving ? t("dangLuu") : t("luu")}
          </button>
        </div>
      </form>
    </MobileSheet>
  );
}

function Content({ discussion }: { discussion: ReturnType<typeof useCalendarDiscussion> }) {
  const t = useTranslations("components.myTasks.myTaskMobileDetail");
  if (discussion.error) {
    return (
      <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-[13px] text-red-700">
        <p>{discussion.error}</p>
        <button type="button" onClick={discussion.retry} className="mt-1 inline-flex h-11 items-center gap-1.5 font-semibold">
          <RefreshCw size={14} aria-hidden /> {t("thuLai")}
        </button>
      </div>
    );
  }
  if (!discussion.data) {
    return (
      <div aria-busy className="space-y-2">
        <span className="sr-only">{t("dangTaiNoiDung")}</span>
        <div className="h-3.5 w-3/4 animate-pulse rounded bg-slate-100" />
        <div className="h-3.5 w-1/2 animate-pulse rounded bg-slate-100" />
      </div>
    );
  }
  const description = discussion.data.kind === "work" ? discussion.data.work.description : null;
  if (!hasDescription(description, "html")) return <p className="text-[15px] text-slate-500">{t("chuaCoNoiDung")}</p>;
  return (
    <div className="min-w-0 break-words text-[15px] text-slate-700">
      <RichTextView value={description} />
    </div>
  );
}

interface MyTaskMobileDetailProps {
  entry: MyWorkEntry;
  today: Ymd;
  onClose: () => void;
  onChanged: (entry: MyWorkEntry, change: TaskStatusChange) => void;
  /** Nút Hoàn thành 1 chạm (OGS-136) — báo danh sách bỏ / hiện lại thẻ. */
  complete?: (entry: MyWorkEntry) => CompleteTaskHandlers;
  /** Đã đổi hạn (ngày + giờ — OGS-152) → tải lại danh sách. */
  onDueChanged?: () => void;
  /** OGS-360: màn chỉ xem (Tài chính ở tab Công việc Client Studio) — không đổi trạng thái / hạn, ẩn nút Hoàn thành, hiện câu này. */
  readOnlyReason?: string | null;
  /**
   * OGS-437: dòng "Nguồn tạo" (vd "Anna tạo", "Agent tạo") — tab Công việc Khách hàng / FIN / People không còn hiện nhãn này trên dòng ở
   * điện thoại. null = chưa có dữ liệu ("—"). Không truyền (My Work) = không có dòng.
   */
  creator?: string | null;
}

export function MyTaskMobileDetail({ entry, today, onClose, onChanged, onDueChanged, complete, readOnlyReason, creator }: MyTaskMobileDetailProps) {
  const t = useTranslations("components.myTasks.myTaskMobileDetail");
  const tFormat = useTranslations("components.myTasks.myWorkFormat");
  const locale = useAppLocale();
  const changed = useCallback((change: TaskStatusChange) => onChanged(entry, change), [entry, onChanged]);
  const { detail, error, retry, changeStatus } = useTaskDetail({ kind: entry.kind, id: entry.id }, changed);
  // Nội dung cần làm + quyền bình luận (= quyền thêm bằng chứng) — 1 lần tải.
  const discussion = useCalendarDiscussion({ task: { kind: entry.kind, id: entry.id } });
  const canComment = discussion.data?.kind === "work" && discussion.data.thread.canComment;
  const [sheet, setSheet] = useState<"status" | "evidence" | null>(null);
  const closeSheet = useCallback(() => setSheet(null), []);

  const status = detail?.status ?? entry.status;
  const overdue = entry.deadline !== null && entry.deadline < today && !isClosedStatus(status);
  const kindLabel = entry.kind === "subtask" ? t("viecCon") : (entry.type?.name ?? t("congViec"));
  const canEdit = !readOnlyReason && detail?.canEdit === true;
  // Hoàn thành từ nút ở đầu → tải lại chi tiết + báo danh sách. Thiếu minh chứng → mở ô thêm bằng chứng (đang ở chi tiết việc).
  const base = complete?.(entry);
  const completeHandlers: CompleteTaskHandlers = {
    onCompleted: (change) => {
      retry();
      base?.onCompleted?.(change);
    },
    onUndone: (change) => {
      retry();
      base?.onUndone?.(change);
    },
    onEvidence: () => {
      if (canComment) setSheet("evidence");
    },
  };

  const footer =
    canEdit || canComment ? (
      <div className={`grid gap-2 ${canEdit && canComment ? "grid-cols-2" : "grid-cols-1"}`}>
        {canEdit && (
          <button type="button" onClick={() => setSheet("status")} aria-haspopup="dialog" className={M_BTN_SECONDARY} data-mobile-change-status>
            {t("doiTrangThai")}
          </button>
        )}
        {canComment && (
          <button type="button" onClick={() => setSheet("evidence")} aria-haspopup="dialog" className={M_BTN_PRIMARY} data-mobile-add-evidence>
            <FilePlus2 size={16} aria-hidden />
            {t("themBangChung")}
          </button>
        )}
      </div>
    ) : undefined;

  return (
    <MobileScreen
      onClose={onClose}
      footer={footer}
      title={
        <span>
          {entry.key && <span className="font-mono">{entry.key}</span>}
          {entry.key ? " · " : ""}
          {kindLabel}
          <span className="sr-only">: {entry.title}</span>
        </span>
      }
    >
      <div className="space-y-4 px-4 py-4" data-my-task-mobile-detail>
        <section className="rounded-xl border border-slate-200 bg-white px-4 py-3">
          {entry.kind === "subtask" && (
            <p className="mb-1 break-words text-[13px] text-slate-500">
              {t("subtaskThuoc")} {entry.parent.key && <span className="font-mono">{entry.parent.key}</span>} {entry.parent.title}
            </p>
          )}
          {/* OGS-279: tên việc to nhất màn (20px) — H1 trong mô tả chỉ 18px. */}
          <h2 className="break-words text-[20px] font-bold leading-snug text-slate-900">{entry.title}</h2>
          {readOnlyReason ? (
            <p className="mt-2 text-[13px] text-slate-500" data-mobile-read-only>
              {readOnlyReason}
            </p>
          ) : (
            <CompleteTaskButton
              task={{ kind: entry.kind, id: entry.id, title: entry.title, status }}
              variant="primary"
              className="mt-3 w-full"
              {...completeHandlers}
            />
          )}
          <dl className="mt-1 divide-y divide-slate-100">
            <Field label={t("ma")}>{entry.key ? <span className="font-mono">{entry.key}</span> : "—"}</Field>
            <Field label={t("khachDuAn")}>
              {entry.customer?.name ?? t("chuaCoKhach")} · {entry.project?.name ?? t("khongThuocDuAn")}
            </Field>
            <Field label={t("han")}>
              {entry.kind === "item" && detail ? (
                // OGS-152: work item — sửa ngày + giờ bằng chạm (ô gốc của trình duyệt); subtask chỉ có ngày.
                <div className="space-y-1">
                  <TaskDueField workItemId={entry.id} deadline={detail.deadline} deadlineTime={detail.deadlineTime ?? null}
                    disabled={!canEdit} onSaved={() => { retry(); onDueChanged?.(); }} className="w-full" inputClassName="h-11 text-[15px]" />
                  {detail.deadline && (
                    <p className={`text-[13px] ${detail.deadline < today && !isClosedStatus(status) ? "font-semibold text-red-600" : "text-slate-500"}`}>
                      {deadlineRelative(tFormat, detail.deadline, today)}
                    </p>
                  )}
                </div>
              ) : entry.deadline ? (
                <span className={overdue ? "font-semibold text-red-600" : ""}>
                  {deadlineText(tFormat, entry.deadline, today, locale, entry.deadlineTime)} · {deadlineRelative(tFormat, entry.deadline, today)}
                  {entry.deadlineFromParent && <span className="font-normal text-slate-500"> · {t("theoViecCha")}</span>}
                </span>
              ) : (
                <span className="text-slate-500">{t("chuaCoHan")}</span>
              )}
            </Field>
            <Field label={t("trangThai")}>
              <span className={`rounded-full px-2 py-0.5 text-[12px] font-semibold ${STATUS_CHIP[status]}`} data-mobile-status={status}>
                {STATUS_LABEL(tFormat)[status]}
              </span>
            </Field>
            <Field label={t("giaoCho")}>{detail ? (detail.assignee?.name ?? t("chuaGiao")) : (entry.assignee?.name ?? "—")}</Field>
            {creator !== undefined && <Field label={t("nguonTao")}>{creator ?? "—"}</Field>}
          </dl>
          {error && (
            <div role="alert" className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-[13px] text-red-700">
              {error}
              <button type="button" onClick={retry} className="ml-2 inline-flex h-11 items-center gap-1 font-semibold">
                <RefreshCw size={14} aria-hidden /> {t("thuLai")}
              </button>
            </div>
          )}
        </section>
        {/* OGS-382: việc Chờ duyệt → khối Duyệt / Trả sửa (người có quyền duyệt) ngay dưới Trạng thái; không có gì để hiện → ẩn. */}
        {detail && (
          <div className="empty:hidden" data-mobile-review>
            <TaskDetailReview task={detail.ref} status={status} typeName={detail.type?.name}
              onDecided={(change) => { retry(); changed(change); }} />
          </div>
        )}
        {/* OGS-370: việc thuộc đợt Giao đồng loạt → "Đợt giao: x/y xong"; không thuộc đợt → ẩn. */}
        {detail && detail.ref.kind === "item" && (
          <div className="empty:hidden" data-mobile-batch>
            <TaskBatchProgress key={`batch:${detail.ref.id}`} workItemId={detail.ref.id} refreshKey={status} />
          </div>
        )}
        <section className="rounded-xl border border-slate-200 bg-white px-4 py-3">
          <h3 className="mb-2 text-[13px] font-semibold uppercase tracking-wide text-slate-500">{t("noiDungCanLam")}</h3>
          <Content discussion={discussion} />
        </section>
      </div>
      {sheet === "status" && detail && canEdit && (
        <StatusSheet
          current={status}
          kind={detail.ref.kind}
          onClose={closeSheet}
          onPick={(next, blockedReason) => changeStatus({ task: detail.ref, status: next, blockedReason })}
        />
      )}
      {sheet === "evidence" && <EvidenceSheet entry={entry} onClose={closeSheet} onSaved={closeSheet} />}
    </MobileScreen>
  );
}
