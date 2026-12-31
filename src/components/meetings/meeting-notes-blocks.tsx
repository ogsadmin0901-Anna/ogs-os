"use client";

import { useEffect, useId, useState, type ReactNode } from "react";
import { ExternalLink, FileText, ListChecks, LoaderCircle, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { CustomSelect } from "@/components/custom-select";
import { BTN_OUTLINE, BTN_PRIMARY, BTN_SECONDARY, INPUT_CLASS, TEXTAREA_CLASS } from "@/components/spaces/calendar/calendar-modal";
import {
  addMeetingActionItem,
  addMeetingPrepDoc,
  createTaskFromActionItem,
  listMeetingActionAssignees,
  removeMeetingActionItem,
  removeMeetingPrepDoc,
  saveMeetingMinutes,
} from "@/actions/meeting-notes";
import { actionErrorMessage } from "@/lib/action-error";
import { cn } from "@/lib/utils";
import {
  MEETING_ACTION_CONTENT_MAX,
  MEETING_DOC_TITLE_MAX,
  MEETING_DOC_URL_MAX,
  MEETING_MINUTES_MAX,
} from "@/lib/meetings/meeting-series-model";
import type { MeetingDetail, MeetingPerson } from "@/lib/meetings/meeting-types";

// OGS-413 — 2 khối của chi tiết cuộc họp:
//  - "Tài liệu chuẩn bị": link có tên. Chủ trì thêm / xoá; người tham dự xem. Trống → "Chưa có tài liệu".
//  - "Biên bản & việc cần làm": 1 ô biên bản + danh sách việc cần làm (Nội dung, Người nhận bắt buộc; Hạn không bắt buộc). Chủ trì ghi / thêm
//    / xoá, bấm "Tạo Task" → nút đổi thành link mở Task (bấm 2 lần không ra 2 Task — máy chủ chặn). Người khác chỉ xem. Trống → "Chưa có
//    biên bản". Nút đang chạy hiện "Đang xử lý…" và khoá; lỗi hiện ngay dưới ô / dòng bị lỗi.

const BLOCK = "space-y-2.5 rounded-lg border border-slate-200 px-3 py-3";
const BLOCK_TITLE = "flex items-center gap-1.5 text-[13px] font-semibold text-slate-800";
const FIELD_ERROR = "mt-1 text-[12px] font-medium text-red-600";
const INPUT = cn(INPUT_CLASS, "min-w-0 max-w-full");
const isHttp = (v: string) => /^https?:\/\/\S+$/i.test(v);
const dmy = (ymd: string) => `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}/${ymd.slice(0, 4)}`;

function Spinner() {
  return <LoaderCircle size={13} aria-hidden className="animate-spin motion-reduce:animate-none" />;
}

function Field({ label, htmlFor, error, children }: { label: string; htmlFor: string; error?: string | null; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <label htmlFor={htmlFor} className="mb-1 block text-[12px] font-medium text-slate-500">
        {label}
      </label>
      {children}
      {error && (
        <p role="alert" className={FIELD_ERROR}>
          {error}
        </p>
      )}
    </div>
  );
}

// ---------- Tài liệu chuẩn bị ----------

export function MeetingPrepDocsBlock({ meeting, onChange }: { meeting: MeetingDetail; onChange: (next: MeetingDetail) => void }) {
  const t = useTranslations("components.meetings.notes");
  const uid = useId();
  const canEdit = meeting.me.canEditNotes;
  const [title, setTitle] = useState("");
  const [url, setUrl] = useState("");
  const [errors, setErrors] = useState<{ title?: string; url?: string; server?: string }>({});
  const [busy, setBusy] = useState<string | null>(null);

  const add = async () => {
    const next: typeof errors = {};
    if (!title.trim()) next.title = t("loiTenTaiLieu");
    if (!isHttp(url.trim())) next.url = t("loiLink");
    setErrors(next);
    if (Object.keys(next).length) return;
    setBusy("add");
    try {
      onChange(await addMeetingPrepDoc(meeting.id, { title: title.trim(), url: url.trim() }));
      setTitle("");
      setUrl("");
    } catch (err) {
      setErrors({ server: actionErrorMessage(err, t("khongLuuDuoc")) });
    } finally {
      setBusy(null);
    }
  };
  const remove = async (docId: string) => {
    setBusy(docId);
    setErrors({});
    try {
      onChange(await removeMeetingPrepDoc(meeting.id, docId));
    } catch (err) {
      setErrors({ server: actionErrorMessage(err, t("khongLuuDuoc")) });
    } finally {
      setBusy(null);
    }
  };

  return (
    <section className={BLOCK} aria-labelledby={`${uid}-h`} data-meeting-prep-docs>
      <h3 id={`${uid}-h`} className={BLOCK_TITLE}>
        <FileText size={14} aria-hidden className="text-slate-400" />
        {t("taiLieuChuanBi")}
      </h3>
      {meeting.prepDocs.length === 0 ? (
        <p className="text-[12.5px] text-slate-500" data-empty>
          {t("chuaCoTaiLieu")}
        </p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {meeting.prepDocs.map((d) => (
            <li key={d.id} className="flex min-w-0 items-center gap-2 py-1.5" data-prep-doc={d.id}>
              <a
                href={d.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-w-0 flex-1 items-center gap-1 text-[13px] text-blue-700 underline-offset-2 hover:underline"
                title={d.url}
              >
                <span className="min-w-0 truncate">{d.title}</span>
                <ExternalLink size={12} aria-hidden className="shrink-0" />
              </a>
              {canEdit && (
                <button
                  type="button"
                  onClick={() => void remove(d.id)}
                  disabled={busy !== null}
                  className={cn(BTN_SECONDARY, "h-8 shrink-0 px-2 text-red-700 hover:bg-red-50")}
                  aria-label={t("xoaTaiLieuTen", { title: d.title })}
                >
                  {busy === d.id ? <Spinner /> : <Trash2 size={13} aria-hidden />}
                  <span className="max-sm:sr-only">{busy === d.id ? t("dangXuLy") : t("xoa")}</span>
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {canEdit && (
        <div className="grid grid-cols-1 gap-2 border-t border-slate-100 pt-2.5 sm:grid-cols-[1fr_1.3fr_auto] sm:items-end" data-prep-doc-form>
          <Field label={t("tenTaiLieu")} htmlFor={`${uid}-t`} error={errors.title}>
            <input id={`${uid}-t`} value={title} maxLength={MEETING_DOC_TITLE_MAX} onChange={(e) => setTitle(e.target.value)} className={INPUT} placeholder={t("tenTaiLieuGoiY")} />
          </Field>
          <Field label={t("linkTaiLieu")} htmlFor={`${uid}-u`} error={errors.url}>
            <input
              id={`${uid}-u`}
              value={url}
              maxLength={MEETING_DOC_URL_MAX}
              inputMode="url"
              onChange={(e) => setUrl(e.target.value)}
              className={INPUT}
              placeholder="https://" // i18n-ignore — ví dụ link
            />
          </Field>
          <button type="button" onClick={() => void add()} disabled={busy !== null} className={cn(BTN_OUTLINE, "justify-self-start")} data-prep-doc-add>
            {busy === "add" ? <Spinner /> : <Plus size={14} aria-hidden />}
            {busy === "add" ? t("dangXuLy") : t("themTaiLieu")}
          </button>
        </div>
      )}
      {errors.server && (
        <p role="alert" className={FIELD_ERROR}>
          {errors.server}
        </p>
      )}
    </section>
  );
}

// ---------- Biên bản & việc cần làm ----------

export function MeetingMinutesBlock({ meeting, onChange }: { meeting: MeetingDetail; onChange: (next: MeetingDetail) => void }) {
  const t = useTranslations("components.meetings.notes");
  const uid = useId();
  const canEdit = meeting.me.canEditNotes;
  const [minutes, setMinutes] = useState(meeting.minutes ?? "");
  const [busy, setBusy] = useState<string | null>(null);
  const [minutesError, setMinutesError] = useState<string | null>(null);
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({});
  const [content, setContent] = useState("");
  const [assigneeId, setAssigneeId] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [formErrors, setFormErrors] = useState<{ content?: string; assignee?: string; server?: string }>({});
  const [people, setPeople] = useState<MeetingPerson[] | null>(null);
  const [peopleError, setPeopleError] = useState<string | null>(null);

  // Người nhận chọn được = thành viên space nhận Task — chỉ Chủ trì cần.
  useEffect(() => {
    if (!canEdit) return;
    let alive = true;
    listMeetingActionAssignees(meeting.id)
      .then((list) => alive && setPeople(list))
      .catch((err: unknown) => alive && setPeopleError(actionErrorMessage(err, t("khongTaiNguoiNhan"))));
    return () => {
      alive = false;
    };
  }, [canEdit, meeting.id, t]);

  const minutesChanged = (meeting.minutes ?? "") !== minutes;
  const saveMinutes = async () => {
    setBusy("minutes");
    setMinutesError(null);
    try {
      const next = await saveMeetingMinutes(meeting.id, minutes);
      onChange(next);
      setMinutes(next.minutes ?? "");
      toast.success(t("daLuuBienBan"));
    } catch (err) {
      setMinutesError(actionErrorMessage(err, t("khongLuuDuoc")));
    } finally {
      setBusy(null);
    }
  };

  const addItem = async () => {
    const next: typeof formErrors = {};
    if (!content.trim()) next.content = t("loiNoiDung");
    if (!assigneeId) next.assignee = t("loiNguoiNhan");
    setFormErrors(next);
    if (Object.keys(next).length) return;
    setBusy("add");
    try {
      onChange(await addMeetingActionItem(meeting.id, { content: content.trim(), assigneeId, dueDate: dueDate || null }));
      setContent("");
      setAssigneeId("");
      setDueDate("");
    } catch (err) {
      setFormErrors({ server: actionErrorMessage(err, t("khongLuuDuoc")) });
    } finally {
      setBusy(null);
    }
  };

  const rowRun = async (itemId: string, kind: "task" | "remove") => {
    setBusy(`${kind}:${itemId}`);
    setRowErrors((e) => ({ ...e, [itemId]: "" }));
    try {
      if (kind === "task") {
        const { detail, created } = await createTaskFromActionItem(meeting.id, itemId);
        onChange(detail);
        const code = detail.actionItems.find((a) => a.id === itemId)?.task?.code ?? "";
        if (created) toast.success(t("daTaoTask", { code }));
        else toast.info(t("taskDaCo"));
      } else onChange(await removeMeetingActionItem(meeting.id, itemId));
    } catch (err) {
      setRowErrors((e) => ({ ...e, [itemId]: actionErrorMessage(err, t("khongLuuDuoc")) }));
    } finally {
      setBusy(null);
    }
  };

  const options = (people ?? []).map((p) => ({ value: p.id, label: p.name }));
  const empty = !meeting.minutes && meeting.actionItems.length === 0;

  return (
    <section className={BLOCK} aria-labelledby={`${uid}-h`} data-meeting-minutes>
      <h3 id={`${uid}-h`} className={BLOCK_TITLE}>
        <ListChecks size={14} aria-hidden className="text-slate-400" />
        {t("bienBanVaViec")}
      </h3>

      {!canEdit && empty && (
        <p className="text-[12.5px] text-slate-500" data-empty>
          {t("chuaCoBienBan")}
        </p>
      )}

      {canEdit ? (
        <div>
          <label htmlFor={`${uid}-m`} className="mb-1 block text-[12px] font-medium text-slate-500">
            {t("bienBan")}
          </label>
          <textarea
            id={`${uid}-m`}
            value={minutes}
            onChange={(e) => setMinutes(e.target.value)}
            maxLength={MEETING_MINUTES_MAX}
            rows={4}
            placeholder={t("bienBanGoiY")}
            className={TEXTAREA_CLASS}
            data-minutes-input
          />
          {minutesError && (
            <p role="alert" className={FIELD_ERROR}>
              {minutesError}
            </p>
          )}
          <div className="mt-1.5 flex justify-end">
            <button type="button" onClick={() => void saveMinutes()} disabled={busy !== null || !minutesChanged} className={BTN_OUTLINE} data-minutes-save>
              {busy === "minutes" && <Spinner />}
              {busy === "minutes" ? t("dangXuLy") : t("luuBienBan")}
            </button>
          </div>
        </div>
      ) : (
        meeting.minutes && <p className="whitespace-pre-wrap break-words text-[13px] text-slate-800" data-minutes-text>{meeting.minutes}</p>
      )}

      {(canEdit || meeting.actionItems.length > 0) && (
        <div className="space-y-2">
          <p className="text-[12px] font-medium text-slate-500">{t("viecCanLam")}</p>
          {meeting.actionItems.length === 0 ? (
            <p className="text-[12.5px] text-slate-500">{t("chuaCoViec")}</p>
          ) : (
            <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200" data-action-items>
              {meeting.actionItems.map((a) => (
                <li key={a.id} className="space-y-1 px-3 py-2" data-action-item={a.id} data-action-state={a.task ? "created" : "notCreated"}>
                  <div className="flex min-w-0 flex-wrap items-start gap-x-3 gap-y-1.5">
                    <div className="min-w-0 flex-1">
                      <p className="break-words text-[13px] text-slate-800">{a.content}</p>
                      <p className="text-[12px] text-slate-500">
                        {a.assignee.name} · {a.dueDate ? t("hanLa", { date: dmy(a.dueDate) }) : t("khongHan")}
                      </p>
                    </div>
                    <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                      {a.task ? (
                        <a href={a.task.href} className="inline-flex items-center gap-1 text-[12.5px] font-semibold text-blue-700 underline-offset-2 hover:underline" data-action-task-link>
                          {t("moTask", { code: a.task.code })}
                          <ExternalLink size={12} aria-hidden />
                        </a>
                      ) : (
                        canEdit && (
                          <>
                            <button
                              type="button"
                              onClick={() => void rowRun(a.id, "task")}
                              disabled={busy !== null}
                              aria-busy={busy === `task:${a.id}` || undefined}
                              className={cn(BTN_PRIMARY, "h-8 px-3")}
                              data-action-create-task
                            >
                              {busy === `task:${a.id}` && <Spinner />}
                              {busy === `task:${a.id}` ? t("dangXuLy") : t("taoTask")}
                            </button>
                            <button
                              type="button"
                              onClick={() => void rowRun(a.id, "remove")}
                              disabled={busy !== null}
                              className={cn(BTN_SECONDARY, "h-8 px-2 text-red-700 hover:bg-red-50")}
                              aria-label={t("xoaViecTen", { content: a.content.slice(0, 60) })}
                            >
                              {busy === `remove:${a.id}` ? <Spinner /> : <Trash2 size={13} aria-hidden />}
                            </button>
                          </>
                        )
                      )}
                    </div>
                  </div>
                  {rowErrors[a.id] && (
                    <p role="alert" className={FIELD_ERROR} data-action-error>
                      {rowErrors[a.id]}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          )}

          {canEdit && (
            <div className="grid grid-cols-1 gap-2 rounded-lg bg-slate-50 p-2.5 sm:grid-cols-2" data-action-form>
              <div className="sm:col-span-2">
                <Field label={t("noiDung")} htmlFor={`${uid}-c`} error={formErrors.content}>
                  <input
                    id={`${uid}-c`}
                    value={content}
                    maxLength={MEETING_ACTION_CONTENT_MAX}
                    onChange={(e) => setContent(e.target.value)}
                    placeholder={t("noiDungGoiY")}
                    className={INPUT}
                  />
                </Field>
              </div>
              <div className="min-w-0">
                <p id={`${uid}-a`} className="mb-1 block text-[12px] font-medium text-slate-500">
                  {t("nguoiNhan")}
                </p>
                <CustomSelect
                  aria-labelledby={`${uid}-a`}
                  value={assigneeId}
                  onChange={setAssigneeId}
                  options={options}
                  placeholder={people === null && !peopleError ? t("dangTai") : t("chonNguoiNhan")}
                  disabled={people === null}
                  alwaysSearchable={options.length > 5}
                />
                {(formErrors.assignee || peopleError) && (
                  <p role="alert" className={FIELD_ERROR}>
                    {formErrors.assignee ?? peopleError}
                  </p>
                )}
              </div>
              <Field label={t("han")} htmlFor={`${uid}-d`}>
                <input id={`${uid}-d`} type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} className={INPUT} />
              </Field>
              <div className="sm:col-span-2">
                <button type="button" onClick={() => void addItem()} disabled={busy !== null} className={BTN_OUTLINE} data-action-add>
                  {busy === "add" ? <Spinner /> : <Plus size={14} aria-hidden />}
                  {busy === "add" ? t("dangXuLy") : t("themViec")}
                </button>
                {formErrors.server && (
                  <p role="alert" className={FIELD_ERROR}>
                    {formErrors.server}
                  </p>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
