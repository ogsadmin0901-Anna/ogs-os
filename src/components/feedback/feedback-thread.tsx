"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { CheckCircle2, CircleSlash, Hammer, RotateCcw } from "lucide-react";
import { getFeedbackThread, replyFeedback } from "@/actions/feedback";
import { actionErrorMessage } from "@/lib/action-error";
import { FEEDBACK_UPLOAD_TARGET, hasRichContent } from "@/lib/rich-media";
import type { FeedbackThreadEntryView } from "@/lib/feedback-thread";
import { InlineLoadError, ScreenLoading } from "@/components/screen-state";
import { RichTextEditor } from "@/components/rich-text-editor";
import { UserAvatar } from "@/components/ui/user-avatar";
import { useFormat } from "@/components/i18n/use-format";
import { cn } from "@/lib/utils";

// Luồng trả lời góp ý (OGS-326) dưới chi tiết góp ý — Hộp góp ý (CEO/Admin) và Góp ý của tôi (người gửi). Cũ ở trên, mới ở dưới; dòng hệ
// thống (Không làm / Đã nhận / Đã xong / Việc mở lại) trình bày khác dòng trả lời. Khung soạn chữ + ảnh (ảnh tải qua đường của form gửi
// góp ý — người gửi không cần là thành viên space). Gửi lỗi → giữ nội dung đã soạn, báo lỗi ngay dưới khung.

const SYSTEM_ICON = { rejected: CircleSlash, approved: Hammer, done: CheckCircle2, reopened: RotateCcw } as const;

export function FeedbackThread({ feedbackId, senderId, title, mode }: { feedbackId: string; senderId: string; title: string; mode: "mine" | "inbox" }) {
  const t = useTranslations("components.feedback.feedbackThread");
  const fmt = useFormat();
  const [entries, setEntries] = useState<FeedbackThreadEntryView[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloading, setReloading] = useState(false);
  const [draft, setDraft] = useState("");
  const [uploading, setUploading] = useState(false);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  /** Lần tải mới nhất — bỏ kết quả của lần tải cũ về muộn. */
  const loadSeq = useRef(0);

  const load = useCallback(async () => {
    const seq = ++loadSeq.current;
    setReloading(true);
    try {
      const rows = await getFeedbackThread(feedbackId);
      if (seq !== loadSeq.current) return;
      setEntries(rows);
      setLoadError(null);
    } catch (err) {
      if (seq !== loadSeq.current) return;
      setLoadError(actionErrorMessage(err, t("loadFailed")));
    } finally {
      if (seq === loadSeq.current) setReloading(false);
    }
  }, [feedbackId, t]);

  useEffect(() => {
    void load();
  }, [load]);

  const canSend = hasRichContent(draft) && !uploading && !sending;

  async function send() {
    if (!canSend) return;
    setSending(true);
    setSendError(null);
    try {
      const entry = await replyFeedback(feedbackId, draft);
      setEntries((prev) => [...(prev ?? []), entry]);
      setDraft("");
    } catch (err) {
      // Giữ nguyên nội dung đã soạn để gửi lại.
      setSendError(actionErrorMessage(err, t("sendFailed")));
    } finally {
      setSending(false);
    }
  }

  function systemText(e: FeedbackThreadEntryView): string {
    const code = e.body?.trim() || "";
    switch (e.event) {
      case "rejected":
        return t("system.rejected", { title, reason: code });
      case "approved":
        return code ? t("system.approved", { code }) : t("system.approvedNoCode");
      case "done":
        return code ? t("system.done", { code }) : t("system.doneNoCode");
      case "reopened":
        return t("system.reopened");
      default:
        return code;
    }
  }

  return (
    <section data-feedback-thread={feedbackId} aria-labelledby={`feedback-thread-${feedbackId}`} className="mt-5 border-t border-os-line pt-4">
      <h3 id={`feedback-thread-${feedbackId}`} className="text-[14px] font-semibold text-os-ink">
        {mode === "mine" ? t("headingMine") : t("heading")}
      </h3>

      <div className="mt-3">
        {entries === null && !loadError ? (
          <ScreenLoading rows={2} label={t("loading")} />
        ) : loadError && entries === null ? (
          <InlineLoadError message={loadError} onRetry={() => void load()} retrying={reloading} />
        ) : entries && entries.length === 0 ? (
          <p data-screen-state="empty" className="rounded-lg border border-dashed border-os-line px-3 py-4 text-center text-[13px] text-os-muted">
            {t("empty")}
          </p>
        ) : (
          <ol className="flex flex-col gap-3">
            {(entries ?? []).map((e) => {
              if (e.kind === "SYSTEM") {
                const Icon = e.event ? SYSTEM_ICON[e.event] : CheckCircle2;
                return (
                  <li
                    key={e.id}
                    data-thread-entry="system"
                    data-thread-event={e.event ?? undefined}
                    className="flex items-start gap-2 rounded-lg bg-os-page px-3 py-2 text-[13px] text-os-muted"
                  >
                    <Icon size={15} aria-hidden className={cn("mt-0.5 shrink-0", e.event === "done" && "text-os-accent", e.event === "rejected" && "text-os-danger")} />
                    <span className="min-w-0 flex-1 break-words">
                      <span className="sr-only">{t("systemLabel")}: </span>
                      <span className="text-os-ink">{systemText(e)}</span>
                      <span className="ml-2 whitespace-nowrap text-[12px]">{fmt.dateTime(e.createdAt)}</span>
                    </span>
                  </li>
                );
              }
              const isSender = e.author?.id === senderId;
              return (
                <li key={e.id} data-thread-entry="reply" className="flex gap-3">
                  <UserAvatar
                    name={e.author?.name ?? "?"}
                    avatarUrl={e.author?.avatarUrl ?? null}
                    className="h-7 w-7 shrink-0 rounded-full bg-slate-200 text-[11px]"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[13px]">
                      <span className="font-semibold text-os-ink">{e.author?.name ?? t("unknownAuthor")}</span>
                      <span className="rounded border border-os-line px-1.5 text-[11px] text-os-muted">{isSender ? t("roleSender") : t("roleAdmin")}</span>
                      <span className="text-[12px] text-os-muted">{fmt.dateTime(e.createdAt)}</span>
                    </div>
                    <div className="mt-1 break-words text-[14px] text-os-ink">
                      <RichTextEditor value={e.body ?? ""} readOnly />
                    </div>
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </div>

      <div className="mt-4 flex flex-col gap-2" data-feedback-reply>
        <label className="sr-only" htmlFor={`feedback-reply-${feedbackId}`}>
          {t("composerLabel")}
        </label>
        <div id={`feedback-reply-${feedbackId}`}>
          <RichTextEditor value={draft} onChange={setDraft} placeholder={t("placeholder")} upload={FEEDBACK_UPLOAD_TARGET} onUploadingChange={setUploading} />
        </div>
        {sendError && (
          <p role="alert" className="text-[12px] text-os-danger">
            {sendError}
          </p>
        )}
        <div className="flex justify-end">
          <button
            type="button"
            onClick={() => void send()}
            disabled={!canSend}
            title={uploading ? t("waitUpload") : !hasRichContent(draft) ? t("emptyHint") : undefined}
            className="inline-flex h-8 items-center rounded-lg bg-blue-600 px-4 text-[13px] font-semibold text-white transition-colors hover:bg-blue-700 disabled:opacity-50"
          >
            {sending ? t("sending") : uploading ? t("uploading") : t("send")}
          </button>
        </div>
      </div>
    </section>
  );
}
