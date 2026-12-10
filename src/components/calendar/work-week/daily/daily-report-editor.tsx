"use client";

import { useId, useRef, useState, type ClipboardEvent, type DragEvent, type KeyboardEvent } from "react";
import { toast } from "sonner";
import { ListPlus, LoaderCircle, Paperclip, Send, Undo2 } from "lucide-react";
import { saveDailyReport } from "@/actions/work-week";
import { actionErrorMessage } from "@/lib/action-error";
import { MAX_UPLOAD_BYTES } from "@/lib/upload-guard";
import { DAILY_ATTACHMENT_MAX, REPORT_TEXT_MAX } from "@/lib/work-week/report-rules";
import type { DailyReport } from "@/lib/work-week/types";
import { DailyAttachmentChips } from "./daily-attachments";
import { DailyAutoSummary } from "./daily-auto-summary";
import { appendBullets, draftFromReport, editWindowLabel, summaryToBullets } from "./daily-report-format";
import { useDailyDraft } from "./use-daily-draft";
import { useDailyUploads } from "./use-daily-uploads";
import { useTranslations } from "next-intl";
import { useAppLocale } from "@/components/i18n/use-format";

// Form báo cáo ngày của CHÍNH MÌNH: tự tổng hợp (chỉ xem) + 1 ô "Báo cáo hôm nay" + file đính kèm (nút "Đính kèm",
// dán ảnh vào ô, kéo thả vào form — tải lên ngay). "Chèn từ tự tổng hợp" nối gạch đầu dòng vào ô báo cáo. Nộp / cập nhật
// bằng nút hoặc Ctrl/Cmd+Enter; cần chữ HOẶC ít nhất 1 tệp. Nháp (chữ + file đã tải) giữ trên máy tới khi nộp.
// Báo cáo cũ (3 ô) → chữ "Ngày mai" / "Vướng mắc" được gộp vào ô khi sửa. Component phải được key theo người + ngày.

const FOCUS_RING = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40";
const ACCEPT = ".png,.jpg,.jpeg,.webp,.gif,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.zip";
const MAX_MB = Math.round(MAX_UPLOAD_BYTES / (1024 * 1024));

const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer.types).includes("Files");

export function DailyReportEditor({ report, onSaved }: { report: DailyReport; onSaved: (next: DailyReport) => void }) {
  const tlLibText = useTranslations("common.libText");
  const locale = useAppLocale();
  const tDailyReportFormat = useTranslations("components.calendar.workWeek.daily.dailyReportFormat");
  const t = useTranslations("components.calendar.workWeek.daily.dailyReportEditor");
  const baseId = useId();
  const textId = `${baseId}-report`;
  const hintId = `${baseId}-hint`;
  const textRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [saving, setSaving] = useState(false);
  const [dragging, setDragging] = useState(false);
  const submitted = report.submittedAt !== null;
  const draft = useDailyDraft(report.user.id, report.date, draftFromReport(tDailyReportFormat, report));
  const { form, dirty } = draft;
  const uploads = useDailyUploads(report.date, form.attachments.length, draft.addAttachment);
  const bullets = summaryToBullets(tDailyReportFormat, report.auto);
  const full = form.attachments.length + uploads.pending.length >= DAILY_ATTACHMENT_MAX;

  const insertSummary = () => {
    if (!bullets) return;
    draft.setReport(appendBullets(form.report, bullets));
    textRef.current?.focus();
  };

  const save = async () => {
    if (saving) return;
    if (uploads.uploading) {
      toast.error(t("doiTaiXongTepDinh"));
      return;
    }
    if (!form.report.trim() && form.attachments.length === 0) {
      toast.error(tlLibText("REPORT_EMPTY_ERROR"));
      textRef.current?.focus();
      return;
    }
    setSaving(true);
    try {
      const next = await saveDailyReport({ date: report.date, report: form.report.trim(), attachments: form.attachments });
      draft.markSaved(draftFromReport(tDailyReportFormat, next));
      onSaved(next);
      toast.success(submitted ? t("daCapNhatBaoCao") : t("daNopBaoCaoNgay"));
    } catch (err) {
      toast.error(actionErrorMessage(err, t("khongNopDuocBaoCao")));
    } finally {
      setSaving(false);
    }
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      void save();
    }
  };

  // Dán ảnh chụp màn hình / tệp (clipboard chỉ có file, không có chữ) → tải lên; có chữ thì dán chữ như thường.
  const onPaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    const files = Array.from(e.clipboardData.files);
    if (files.length === 0 || e.clipboardData.getData("text/plain")) return;
    e.preventDefault();
    uploads.upload(files);
  };

  const onDrop = (e: DragEvent<HTMLFormElement>) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    setDragging(false);
    uploads.upload(Array.from(e.dataTransfer.files));
  };

  return (
    <form
      className={`-m-1 space-y-3 rounded-lg p-1 transition-colors ${dragging ? "bg-blue-50 outline-2 outline-dashed outline-blue-400" : ""}`}
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
      onDragOver={(e) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
      }}
      onDrop={onDrop}
    >
      <DailyAutoSummary auto={report.auto} />

      {draft.restored && dirty && (
        <p className="rounded-md bg-blue-50 px-2.5 py-1.5 text-[12px] text-blue-800" role="status">
          {t("daKhoiPhucBanNhap")}
        </p>
      )}

      <div>
        <div className="mb-1 flex items-end justify-between gap-2">
          <label htmlFor={textId} className="text-[12px] font-medium text-slate-600">
            {t("baoCaoHomNay")}
          </label>
          <button
            type="button"
            onClick={insertSummary}
            disabled={!bullets}
            title={bullets ? t("noiDanhSachTuPhan") : t("chuaCoGiDeChen")}
            className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[12px] font-medium text-blue-600 hover:bg-blue-50 disabled:cursor-not-allowed disabled:text-slate-400 disabled:hover:bg-transparent ${FOCUS_RING}`}
          >
            <ListPlus className="h-3.5 w-3.5" aria-hidden />
            {t("chenTuTuTongHop")}
          </button>
        </div>
        <textarea
          id={textId}
          ref={textRef}
          value={form.report}
          onChange={(e) => draft.setReport(e.target.value)}
          onKeyDown={onKeyDown}
          onPaste={onPaste}
          placeholder={t("homNayLamDuocGi")}
          maxLength={REPORT_TEXT_MAX}
          rows={5}
          aria-describedby={hintId}
          className="block min-h-[6rem] w-full resize-y rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-[13px] leading-relaxed text-slate-800 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 [field-sizing:content]"
        />
      </div>

      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            disabled={full}
            className={`inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2 py-1 text-[12px] font-medium text-slate-700 hover:border-blue-400 hover:text-blue-700 disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS_RING}`}
          >
            <Paperclip className="h-3.5 w-3.5" aria-hidden />
            {t("dinhKem")}
          </button>
          <span id={hintId} className="text-[11px] text-slate-500">
            {t("anhPDFWordExcelZip", { DAILY_ATTACHMENT_MAX, MAX_MB })}
          </span>
          <input
            ref={fileRef}
            type="file"
            multiple
            accept={ACCEPT}
            className="hidden"
            aria-label={t("chonTepDinhKem")}
            data-testid="daily-file-input"
            onChange={(e) => {
              uploads.upload(Array.from(e.target.files ?? []));
              e.target.value = "";
            }}
          />
        </div>
        <DailyAttachmentChips files={form.attachments} pending={uploads.pending} onRemove={draft.removeAttachment} />
      </div>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <button
          type="submit"
          disabled={saving || uploads.uploading || (submitted && !dirty)}
          className={`inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-3 py-1.5 text-[13px] font-semibold text-white shadow-sm transition-colors hover:bg-blue-700 active:bg-blue-800 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:shadow-none ${FOCUS_RING} focus-visible:ring-offset-1`}
        >
          {saving ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Send className="h-3.5 w-3.5" aria-hidden />}
          {submitted ? t("capNhat") : t("gui")}
        </button>
        {dirty && submitted && (
          <button
            type="button"
            onClick={draft.discard}
            className={`inline-flex items-center gap-1 rounded px-1.5 py-1 text-[12px] font-medium text-slate-600 hover:bg-slate-100 ${FOCUS_RING}`}
          >
            <Undo2 className="h-3.5 w-3.5" aria-hidden />
            {t("boThayDoi")}
          </button>
        )}
        <span className="text-[12px] text-slate-500">
          <kbd className="rounded border border-slate-200 bg-slate-50 px-1 font-sans text-[11px]">{t("ctrl")}</kbd>+
          <kbd className="rounded border border-slate-200 bg-slate-50 px-1 font-sans text-[11px]">{t("enter")}</kbd>
        </span>
        {dirty && (
          <span className="inline-flex items-center gap-1 text-[12px] font-medium text-amber-700" role="status">
            <span className="h-1.5 w-1.5 rounded-full bg-amber-500" aria-hidden />
            {t("coThayDoiChuaNop")}
          </span>
        )}
      </div>
      <p className="text-[12px] text-slate-500">{editWindowLabel(tDailyReportFormat, report.date, locale)}</p>
    </form>
  );
}
