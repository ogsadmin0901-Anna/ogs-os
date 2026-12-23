"use client";

import { useState } from "react";
import { ChevronDown, ChevronUp, Pin, PinOff } from "lucide-react";
import { useTranslations } from "next-intl";
import { useAppLocale } from "@/components/i18n/use-format";
import { formatDateTime } from "@/lib/locale-format";
import { pinSnippet, type PinnedMessageView } from "@/lib/chat/chat-pin-model";

// Thanh "Tin đã ghim" dưới đầu kênh (OGS-225 — Anna chốt: tin ghim ở thanh đầu kênh). Thu gọn: tin ghim mới nhất (bấm → nhảy tới tin) +
// nút "Xem tất cả (n)". Mở ra: mọi tin ghim (tối đa 10), mỗi tin có người gửi, giờ, đoạn trích, nút Bỏ ghim. Không có tin ghim → ẩn.

export function PinnedMessagesBar({
  pins,
  onJump,
  onUnpin,
}: {
  pins: PinnedMessageView[];
  onJump: (messageId: string) => void;
  onUnpin: (messageId: string) => void;
}) {
  const t = useTranslations("components.chat.pinBar");
  const locale = useAppLocale();
  const [open, setOpen] = useState(false);
  if (pins.length === 0) return null;
  const latest = pins[0];

  const textOf = (p: PinnedMessageView, max?: number) => pinSnippet(p.content, max) || t("files", { count: p.fileCount });

  return (
    <div data-pinned-bar className="shrink-0 border-b border-slate-100 bg-os-page text-[12px]">
      <div className="flex items-center gap-2 px-3 py-1.5 sm:px-5">
        <Pin className="size-3.5 shrink-0 text-amber-600" aria-hidden />
        <button
          type="button"
          onClick={() => onJump(latest.id)}
          className="min-w-0 flex-1 truncate text-left text-slate-600 hover:text-os-ink"
          title={textOf(latest, 300)}
        >
          <span className="font-semibold text-slate-700">{t("title")}</span>
          <span className="mx-1 text-slate-400">·</span>
          <span className="font-medium text-slate-700">{latest.authorName ?? t("unknown")}:</span> {textOf(latest, 160)}
        </button>
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          className="inline-flex shrink-0 items-center gap-0.5 rounded px-1.5 py-0.5 text-[11px] font-medium text-slate-500 hover:bg-white hover:text-os-ink"
        >
          {open ? t("collapse") : t("showAll", { count: pins.length })}
          {open ? <ChevronUp className="size-3" aria-hidden /> : <ChevronDown className="size-3" aria-hidden />}
        </button>
      </div>
      {open && (
        <ul className="max-h-64 overflow-y-auto border-t border-slate-100 px-2 py-1 sm:px-4">
          {pins.map((p) => (
            <li key={p.id} className="group flex items-start gap-2 rounded-md px-1 py-1.5 hover:bg-white">
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  onJump(p.id);
                }}
                className="min-w-0 flex-1 text-left"
              >
                <span className="flex flex-wrap items-baseline gap-x-1.5 text-[11px] text-slate-500">
                  <span className="font-semibold text-slate-700">{p.authorName ?? t("unknown")}</span>
                  <span suppressHydrationWarning>{formatDateTime(p.createdAt, locale)}</span>
                  {p.pinnedByName && <span className="text-slate-400">· {t("pinnedBy", { name: p.pinnedByName })}</span>}
                </span>
                <span className="mt-0.5 line-clamp-2 break-words text-[12px] text-slate-700 [overflow-wrap:anywhere]">
                  {textOf(p, 300)}
                </span>
              </button>
              <button
                type="button"
                onClick={() => onUnpin(p.id)}
                title={t("unpin")}
                aria-label={t("unpin")}
                className="flex size-6 shrink-0 items-center justify-center rounded text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              >
                <PinOff className="size-3" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
