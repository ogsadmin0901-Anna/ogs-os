"use client";

import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { LoaderCircle, Paperclip, Send, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { CUSTOM_SELECT_MENU_SELECTOR, CustomSelect } from "@/components/custom-select";
import { useFocusTrap } from "@/hooks/use-focus-trap";
import { getSubmitReviewForm, submitTaskForReview, type SubmitReviewForm } from "@/actions/task-review";
import { actionErrorMessage } from "@/lib/action-error";
import { MAX_UPLOAD_BYTES } from "@/lib/upload-guard";
import { UPLOAD_FAILED_MESSAGE, uploadEntityFile, type UploadedFile } from "@/lib/upload-client";
import { EVIDENCE_LINK_MAX, EVIDENCE_NOTE_MAX } from "@/lib/work-evidence-model";
import { REVIEW_FILES_MAX, reviewResultErrors } from "@/lib/task-review-model";

// Hộp "Trình duyệt" (OGS-153 → OGS-172): Kết quả bắt buộc (ít nhất 1 trong link / file / ghi chú — đã "Lưu kết quả" trước thì không bắt
// nhập thêm) + Người duyệt cấp 1 (Manager) điền sẵn, cho đổi; việc HR & FIN trình thẳng CEO nên không có ô Người duyệt. File tải lên ngay
// khi chọn (route /api/upload-work-item), gắn vào việc khi bấm Gửi. Lỗi máy chủ hiện trong hộp, hộp không đóng. Dùng ở nút "Trình duyệt"
// (đầu chi tiết việc + thẻ việc — CompleteTaskButton mode "submit", TaskSubmitButton).

const MAX_UPLOAD_MB = Math.round(MAX_UPLOAD_BYTES / (1024 * 1024));

export function SubmitReviewDialog({ open, workItemId, title, onCancel, onSubmitted }: {
  open: boolean;
  workItemId: string;
  title?: string;
  onCancel: () => void;
  /** Đã gửi — việc đổi từ `from` sang Chờ duyệt. */
  onSubmitted: (change: { from: string; to: "IN_REVIEW" }) => void;
}) {
  if (!open || typeof document === "undefined") return null;
  return createPortal(<DialogBody workItemId={workItemId} title={title} onCancel={onCancel} onSubmitted={onSubmitted} />, document.body);
}

const INPUT = "w-full rounded-md border border-slate-200 px-3 text-[14px] sm:text-[13px] focus:outline-none focus:ring-1 focus:ring-blue-400";

function DialogBody({ workItemId, title, onCancel, onSubmitted }: {
  workItemId: string;
  title?: string;
  onCancel: () => void;
  onSubmitted: (change: { from: string; to: "IN_REVIEW" }) => void;
}) {
  const t = useTranslations("components.taskReview.submitDialog");
  const titleId = useId();
  const linkId = useId();
  const noteId = useId();
  const reviewerLabelId = useId();
  const linkRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const panelRef = useFocusTrap<HTMLDivElement>({ active: true, initialFocusRef: linkRef });
  const [form, setForm] = useState<SubmitReviewForm | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [link, setLink] = useState("");
  const [note, setNote] = useState("");
  const [files, setFiles] = useState<UploadedFile[]>([]);
  const [uploading, setUploading] = useState(0);
  const [reviewerId, setReviewerId] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busy = sending || uploading > 0;

  useEffect(() => {
    let alive = true;
    getSubmitReviewForm(workItemId)
      .then((data) => {
        if (!alive) return;
        setForm(data);
        setReviewerId(data.reviewerId);
      })
      .catch((err: unknown) => alive && setLoadError(actionErrorMessage(err, t("khongTaiDuoc"))));
    return () => {
      alive = false;
    };
  }, [workItemId, t]);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      // Esc khi menu Người duyệt đang mở → chỉ đóng menu.
      if (e.key !== "Escape" || document.querySelector(CUSTOM_SELECT_MENU_SELECTOR)) return;
      e.preventDefault();
      if (!sending) onCancel();
    };
    window.addEventListener("keydown", handler, true);
    return () => window.removeEventListener("keydown", handler, true);
  }, [onCancel, sending]);

  const errors = reviewResultErrors({ link, note, files });
  // Đã có kết quả lưu trước (nút Lưu kết quả / Link kết quả) → không bắt nhập thêm.
  const missingResult = !!errors.form && !form?.hasResult;
  const needReviewer = !!form && !form.hrFin;
  const canSend = !!form && !busy && !missingResult && !errors.link && !errors.note && (!needReviewer || !!reviewerId);

  async function pickFiles(list: FileList | null) {
    const picked = Array.from(list ?? []);
    if (fileRef.current) fileRef.current.value = "";
    if (picked.length === 0) return;
    setError(null);
    const room = REVIEW_FILES_MAX - files.length;
    if (picked.length > room) setError(t("toiDaFile", { max: REVIEW_FILES_MAX }));
    for (const file of picked.slice(0, Math.max(0, room))) {
      if (file.size > MAX_UPLOAD_BYTES) {
        setError(t("fileQuaLon", { name: file.name, max: MAX_UPLOAD_MB }));
        continue;
      }
      setUploading((n) => n + 1);
      try {
        const uploaded = await uploadEntityFile("workItem", workItemId, file);
        setFiles((prev) => [...prev, uploaded]);
      } catch (err) {
        setError(actionErrorMessage(err, UPLOAD_FAILED_MESSAGE));
      } finally {
        setUploading((n) => n - 1);
      }
    }
  }

  async function send() {
    if (!canSend) return;
    setSending(true);
    setError(null);
    try {
      const result = await submitTaskForReview({
        workItemId,
        reviewerId: reviewerId || null,
        link: link.trim() || null,
        note: note.trim() || null,
        files: files.map(({ fileName, fileUrl, fileSize, mimeType }) => ({ fileName, fileUrl, fileSize, mimeType })),
      });
      onSubmitted(result);
    } catch (err) {
      setError(actionErrorMessage(err, t("khongGuiDuoc")));
      setSending(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center sm:items-center" 
      // Hộp mở từ thẻ việc bấm được (portal vẫn nổi sự kiện React lên thẻ) → không để thẻ mở / kéo.
      onClick={(e) => e.stopPropagation()} onPointerDown={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
      <div className="absolute inset-0 bg-black/30 backdrop-blur-[1px]" onClick={sending ? undefined : onCancel} />
      <div ref={panelRef} role="dialog" aria-modal="true" aria-labelledby={titleId}
        className="relative flex max-h-[92vh] w-full flex-col rounded-t-2xl border border-slate-200 bg-white shadow-2xl sm:w-[min(94vw,480px)] sm:rounded-xl">
        <div className="flex items-start gap-2 border-b border-slate-100 px-5 py-4">
          <div className="min-w-0 flex-1">
            <h3 id={titleId} className="text-[16px] font-semibold text-slate-900">{t("trinhDuyet")}</h3>
            {title && <p className="mt-0.5 truncate text-[12px] text-slate-500">{title}</p>}
          </div>
          <button type="button" onClick={onCancel} disabled={sending} aria-label={t("dong")}
            className="-mr-2 -mt-1 inline-flex h-9 w-9 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-600 disabled:opacity-50">
            <X size={18} aria-hidden />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {loadError ? (
            <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-[13px] text-red-700">{loadError}</p>
          ) : !form ? (
            <p className="flex items-center gap-2 text-[13px] text-slate-500"><LoaderCircle size={15} className="animate-spin" aria-hidden />{t("dangTai")}</p>
          ) : (
            <>
              <section className="space-y-3">
                <div>
                  <h4 className="text-[13px] font-semibold text-slate-800">{t("ketQua")} {!form.hasResult && <span className="text-red-500">*</span>}</h4>
                  <p className="text-[12px] text-slate-500">{form.hasResult ? t("daCoKetQua") : t("ketQuaGoiY")}</p>
                </div>
                <div>
                  <label htmlFor={linkId} className="block text-[12px] font-medium text-slate-600">{t("link")}</label>
                  <input id={linkId} ref={linkRef} type="url" inputMode="url" value={link} maxLength={EVIDENCE_LINK_MAX}
                    onChange={(e) => setLink(e.target.value)} placeholder={t("linkGoiY")} disabled={sending}
                    aria-invalid={!!(link.trim() && errors.link)}
                    className={`mt-1 h-11 sm:h-9 ${INPUT}`} />
                  {link.trim() && errors.link && <p className="mt-1 text-[11px] text-red-600">{t("linkKhongHopLe")}</p>}
                </div>
                <div>
                  <input ref={fileRef} type="file" multiple className="hidden" onChange={(e) => void pickFiles(e.target.files)} />
                  <button type="button" onClick={() => fileRef.current?.click()} disabled={sending || files.length >= REVIEW_FILES_MAX}
                    className="inline-flex h-11 items-center gap-1.5 rounded-md border border-dashed border-slate-300 px-3 text-[13px] font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-50 sm:h-9">
                    {uploading > 0 ? <LoaderCircle size={15} className="animate-spin" aria-hidden /> : <Paperclip size={15} aria-hidden />}
                    {uploading > 0 ? t("dangTaiFile") : t("dinhKemFile")}
                  </button>
                  {files.length > 0 && (
                    <ul className="mt-2 space-y-1">
                      {files.map((file) => (
                        <li key={file.fileUrl} className="flex items-center gap-2 rounded-md bg-slate-50 px-2.5 py-1.5 text-[12px] text-slate-700">
                          <Paperclip size={13} className="shrink-0 text-slate-400" aria-hidden />
                          <span className="min-w-0 flex-1 truncate">{file.fileName}</span>
                          <button type="button" disabled={sending} onClick={() => setFiles((prev) => prev.filter((f) => f.fileUrl !== file.fileUrl))}
                            aria-label={t("boFile", { name: file.fileName })}
                            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded text-slate-400 hover:bg-slate-200 hover:text-slate-600">
                            <X size={14} aria-hidden />
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                <div>
                  <label htmlFor={noteId} className="block text-[12px] font-medium text-slate-600">{t("ghiChu")}</label>
                  <textarea id={noteId} value={note} maxLength={EVIDENCE_NOTE_MAX} rows={3} disabled={sending}
                    onChange={(e) => setNote(e.target.value)} placeholder={t("ghiChuGoiY")}
                    className={`mt-1 resize-y py-2 ${INPUT}`} />
                </div>
              </section>

              {form.hrFin ? (
                <p className="rounded-md border border-violet-200 bg-violet-50 px-3 py-2 text-[12px] text-violet-800">{t("trinhThangCeo")}</p>
              ) : (
                <section>
                  <span id={reviewerLabelId} className="block text-[13px] font-semibold text-slate-800">{t("nguoiDuyetCapMot")} <span className="text-red-500">*</span></span>
                  <div className="mt-1">
                    <CustomSelect value={reviewerId} onChange={setReviewerId} disabled={sending} placeholder={t("chonNguoiDuyet")}
                      aria-labelledby={reviewerLabelId}
                      options={form.candidates.map((c) => ({ value: c.id, label: c.name }))} />
                  </div>
                  <p className="mt-1 text-[11px] text-slate-500">{t("haiCapGoiY")}</p>
                </section>
              )}

              {form.openChildren > 0 && (
                <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] text-amber-800">{t("conViecCon", { count: form.openChildren })}</p>
              )}
              {error && <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-[13px] text-red-700">{error}</p>}
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 px-5 py-3">
          {form && missingResult && <p className="mr-auto text-[12px] font-medium text-amber-700">{t("canThemKetQua")}</p>}
          <Button variant="ghost" onClick={onCancel} disabled={sending} className="h-11 sm:h-9">{t("huy")}</Button>
          <Button onClick={() => void send()} disabled={!canSend} aria-busy={sending} className="h-11 gap-1.5 bg-emerald-600 hover:bg-emerald-700 sm:h-9">
            {sending ? <LoaderCircle size={15} className="animate-spin" aria-hidden /> : <Send size={15} aria-hidden />}
            {sending ? t("dangGui") : t("gui")}
          </Button>
        </div>
      </div>
    </div>
  );
}
