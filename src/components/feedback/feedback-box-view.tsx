"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { ArrowLeft, ExternalLink, Inbox, SearchX } from "lucide-react";
import { toast } from "sonner";
import { markFeedbackSeen } from "@/actions/feedback";
import { actionErrorMessage } from "@/lib/action-error";
import { StatusChip, type StatusTone } from "@/components/os/os-ui";
import { ScreenEmpty } from "@/components/screen-state";
import { RichTextEditor } from "@/components/rich-text-editor";
import { UserAvatar } from "@/components/ui/user-avatar";
import { useFormat } from "@/components/i18n/use-format";
import { feedbackDescriptionHtml } from "@/lib/feedback-description";
import { feedbackBoxCounts, FEEDBACK_BOX_STATUSES, type FeedbackBoxStatus } from "@/lib/feedback-box-model";
import type { FeedbackBoxItem } from "@/lib/feedback-box";
import { FeedbackThread } from "./feedback-thread";
import { cn } from "@/lib/utils";

// Tab "Góp ý của tôi" (mode mine — chỉ góp ý của mình) và "Hộp góp ý" (mode inbox — CEO/Admin) của trang /feedback (OGS-265). Danh sách mới
// nhất trước + lọc 4 trạng thái hộp; bấm 1 góp ý → chi tiết ngay trong tab (?selected=<id>). Hộp góp ý: mở góp ý chưa xem → đánh dấu đã
// xem (chung cho mọi CEO/Admin) rồi tải lại số chưa xem. Điện thoại: chọn góp ý thì chi tiết thay danh sách, có nút Quay lại.
// OGS-326: dưới chi tiết có luồng trả lời (feedback-thread.tsx).

type Filter = FeedbackBoxStatus | "all";

const TONE: Record<FeedbackBoxStatus, StatusTone> = { new: "blue", in_progress: "yellow", done: "green", rejected: "gray" };

export function FeedbackBoxView({ mode, items, selectedId }: { mode: "mine" | "inbox"; items: FeedbackBoxItem[]; selectedId: string | null }) {
  const t = useTranslations("components.feedback.feedbackBox");
  const fmt = useFormat();
  const router = useRouter();
  const [filter, setFilter] = useState<Filter>("all");
  const [selected, setSelected] = useState<string | null>(selectedId);
  // Link mới (?selected=) khi đang ở trang — vd bấm thông báo khác → mở góp ý đó.
  const [prevSelectedId, setPrevSelectedId] = useState(selectedId);
  if (selectedId !== prevSelectedId) {
    setPrevSelectedId(selectedId);
    setSelected(selectedId);
  }
  /** Đã đánh dấu xem trong phiên này (hiện ngay, không chờ tải lại). */
  const [seenLocal, setSeenLocal] = useState<ReadonlySet<string>>(new Set());
  const marking = useRef(new Set<string>());

  const rows = useMemo(
    () => items.map((it) => (it.seenAt || !seenLocal.has(it.id) ? it : { ...it, seenAt: new Date().toISOString() })),
    [items, seenLocal],
  );
  const counts = feedbackBoxCounts(rows);
  const visible = filter === "all" ? rows : rows.filter((it) => it.box === filter);
  const current = selected ? (rows.find((it) => it.id === selected) ?? null) : null;
  const base = `/feedback?tab=${mode}`;
  const statusLabel = (s: FeedbackBoxStatus) => t(`status.${s}`);

  // Hộp góp ý: mở góp ý chưa xem (bấm, hoặc link thông báo ?selected=) → đánh dấu đã xem 1 lần.
  const currentId = current?.id ?? null;
  const currentUnseen = !!current && !current.seenAt;
  useEffect(() => {
    if (mode !== "inbox" || !currentId || !currentUnseen || marking.current.has(currentId)) return;
    marking.current.add(currentId);
    markFeedbackSeen(currentId)
      .then(() => {
        setSeenLocal((prev) => new Set(prev).add(currentId));
        router.refresh();
      })
      .catch((err) => {
        marking.current.delete(currentId);
        toast.error(actionErrorMessage(err, t("markSeenFailed")));
      });
  }, [mode, currentId, currentUnseen, router, t]);

  function open(id: string | null) {
    setSelected(id);
    // Chỉ đổi địa chỉ (giữ link chia sẻ được) — không tải lại cả hộp từ máy chủ mỗi lần bấm.
    window.history.replaceState(null, "", id ? `${base}&selected=${encodeURIComponent(id)}` : base);
  }

  if (items.length === 0 && !selected) {
    return (
      <ScreenEmpty
        icon={<Inbox size={22} aria-hidden />}
        title={mode === "mine" ? t("emptyMineTitle") : t("emptyInboxTitle")}
        hint={mode === "mine" ? t("emptyMineHint") : t("emptyInboxHint")}
        action={
          mode === "mine" ? (
            <Link href="/feedback" className="inline-flex h-8 items-center rounded-lg bg-blue-600 px-3 text-[13px] font-medium text-white hover:bg-blue-700">
              {t("sendFirst")}
            </Link>
          ) : undefined
        }
      />
    );
  }

  const filters: Filter[] = ["all", ...FEEDBACK_BOX_STATUSES];
  return (
    <div data-feedback-box={mode} className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <div role="group" aria-label={t("filterLabel")} className="flex flex-wrap gap-1.5">
          {filters.map((f) => (
            <button
              key={f}
              type="button"
              aria-pressed={filter === f}
              data-box-filter={f}
              onClick={() => setFilter(f)}
              className={cn(
                "inline-flex h-8 items-center gap-1.5 rounded-lg border px-3 text-[13px] font-medium transition-colors",
                filter === f ? "border-os-accent bg-os-accent/5 text-os-ink" : "border-os-line text-os-muted hover:text-os-ink",
              )}
            >
              {f === "all" ? t("statusAll") : statusLabel(f)}
              <span className="text-[12px] text-os-muted">{counts[f]}</span>
            </button>
          ))}
        </div>
        {mode === "inbox" && (
          <span data-unseen-count={counts.unseen} className="ml-auto text-[13px] font-medium text-os-muted">
            {t("unseenCount", { count: counts.unseen })}
          </span>
        )}
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <section aria-label={t("listLabel")} className={cn("min-w-0", selected && "hidden lg:block")}>
          {visible.length === 0 ? (
            <p className="rounded-xl border border-dashed border-os-line px-4 py-8 text-center text-[13px] text-os-muted">{t("noResults")}</p>
          ) : (
            <ul className="divide-y divide-os-line overflow-hidden rounded-xl border border-os-line bg-os-surface">
              {visible.map((it) => {
                const on = it.id === selected;
                const unseen = mode === "inbox" && !it.seenAt;
                return (
                  <li key={it.id}>
                    <button
                      type="button"
                      data-feedback-id={it.id}
                      aria-current={on ? "true" : undefined}
                      onClick={() => open(it.id)}
                      className={cn("flex w-full items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-os-page", on && "bg-os-page")}
                    >
                      <span
                        aria-hidden
                        className={cn("mt-1.5 h-2 w-2 shrink-0 rounded-full", unseen ? "bg-blue-600" : "bg-transparent")}
                      />
                      <span className="min-w-0 flex-1">
                        <span className={cn("block truncate text-[14px] text-os-ink", unseen ? "font-semibold" : "font-medium")}>
                          {it.title}
                          {unseen && <span className="sr-only"> ({t("unseen")})</span>}
                        </span>
                        <span className="mt-0.5 block truncate text-[12px] text-os-muted">
                          {mode === "inbox" ? `${it.sender.name ?? "—"} · ${fmt.dateTime(it.createdAt)}` : fmt.dateTime(it.createdAt)}
                        </span>
                      </span>
                      <span className="shrink-0">
                        <StatusChip label={statusLabel(it.box)} tone={TONE[it.box]} />
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section className={cn("min-w-0", !selected && "hidden lg:block")}>
          {selected && (
            <button
              type="button"
              onClick={() => open(null)}
              className="mb-2 inline-flex items-center gap-1.5 text-[13px] font-medium text-os-muted hover:text-os-ink lg:hidden"
            >
              <ArrowLeft size={14} aria-hidden />
              {t("back")}
            </button>
          )}
          {current ? (
            <FeedbackBoxDetail item={current} mode={mode} statusLabel={statusLabel} />
          ) : selected ? (
            <div data-screen-state="not-found" className="flex flex-col items-center rounded-xl border border-dashed border-os-line px-4 py-10 text-center">
              <SearchX size={22} aria-hidden className="mb-2 text-os-muted" />
              <p className="text-[14px] font-semibold text-os-ink">{t("notFound")}</p>
              <p className="mt-1 text-[13px] text-os-muted">{t("notFoundHint")}</p>
            </div>
          ) : (
            <p className="rounded-xl border border-dashed border-os-line px-4 py-10 text-center text-[13px] text-os-muted">{t("selectHint")}</p>
          )}
        </section>
      </div>
    </div>
  );
}

function FeedbackBoxDetail({ item, mode, statusLabel }: { item: FeedbackBoxItem; mode: "mine" | "inbox"; statusLabel: (s: FeedbackBoxStatus) => string }) {
  const t = useTranslations("components.feedback.feedbackBox");
  const fmt = useFormat();
  const kind = item.kind === "BUG" || item.kind === "IDEA" ? item.kind : "US";
  return (
    <article data-feedback-detail={item.id} className="rounded-xl border border-os-line bg-os-surface p-5">
      <div className="flex items-start justify-between gap-3">
        <h2 className="min-w-0 break-words text-[18px] font-semibold leading-snug text-os-ink">{item.title}</h2>
        <StatusChip label={statusLabel(item.box)} tone={TONE[item.box]} />
      </div>

      <dl className="mt-4 grid grid-cols-[120px_minmax(0,1fr)] gap-x-4 gap-y-2 text-[13px]">
        {mode === "inbox" && (
          <>
            <dt className="text-os-muted">{t("sentBy")}</dt>
            <dd className="flex min-w-0 items-center gap-2 text-os-ink">
              <UserAvatar name={item.sender.name ?? "?"} avatarUrl={item.sender.avatarUrl} className="h-5 w-5 rounded-full bg-slate-200 text-[10px]" />
              <span className="truncate">{item.sender.name ?? "—"}</span>
            </dd>
          </>
        )}
        <dt className="text-os-muted">{t("sentAt")}</dt>
        <dd className="text-os-ink">{fmt.dateTime(item.createdAt)}</dd>
        <dt className="text-os-muted">{t("kind")}</dt>
        <dd className="text-os-ink">{t(`kinds.${kind}`)}</dd>
        {mode === "inbox" && item.seenAt && (
          <>
            <dt className="text-os-muted">{t("seenAt")}</dt>
            <dd className="text-os-ink">{fmt.dateTime(item.seenAt)}</dd>
          </>
        )}
        {item.workItem && (
          <>
            <dt className="text-os-muted">{t("workItem")}</dt>
            <dd>
              <Link href={item.workItem.href} className="font-medium text-blue-700 hover:underline">
                {item.workItem.code}
              </Link>
            </dd>
          </>
        )}
      </dl>

      <section className="mt-5 border-t border-os-line pt-4">
        {item.description ? (
          <div key={item.id} className="break-words text-os-ink">
            <RichTextEditor value={feedbackDescriptionHtml(item.description)} readOnly />
          </div>
        ) : (
          <p className="text-[13px] italic text-os-muted">{t("noDescription")}</p>
        )}
      </section>

      {item.boardHref && (
        <Link href={item.boardHref} className="mt-5 inline-flex items-center gap-1.5 text-[13px] font-medium text-blue-700 hover:underline">
          <ExternalLink size={14} aria-hidden />
          {t("openOnBoard")}
        </Link>
      )}

      {/* OGS-326: luồng trả lời giữa người gửi và CEO/Admin (cả 2 tab), kèm dòng hệ thống khi góp ý đổi trạng thái. */}
      <FeedbackThread key={item.id} feedbackId={item.id} senderId={item.sender.id} title={item.title} mode={mode} />
    </article>
  );
}
