"use client";

import { Plus } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { QUICK_EMOJIS } from "@/components/chat/reaction-bar";
import { emojiLabel } from "@/components/chat/emoji-data";
import { cn } from "@/lib/utils";

// Hàng emoji nhanh trên tin (nút 😊 của thanh thao tác) + nút "+" mở bộ emoji đầy đủ. Dùng chung cho dòng tin kênh (message-row.tsx)
// và bong bóng chat riêng (dm-message-bubble.tsx); vị trí do nơi dùng đặt qua className.

export const messageActionButton =
  "flex size-6 items-center justify-center rounded text-slate-400 hover:bg-slate-100 hover:text-slate-600";

export function QuickReactionRow({
  className,
  onPick,
  onMore,
}: {
  className?: string;
  onPick: (emoji: string) => void;
  onMore: () => void;
}) {
  const locale = useLocale();
  const t = useTranslations("components.chat.messageRow");
  return (
    <div className={cn("flex items-center gap-0.5 rounded-md border border-slate-200 bg-white px-1 py-1 shadow-lg", className)}>
      {QUICK_EMOJIS.map((e) => (
        <button
          key={e}
          onClick={() => onPick(e)}
          aria-label={emojiLabel(e, locale)}
          title={emojiLabel(e, locale)}
          className="flex size-7 items-center justify-center rounded text-[16px] hover:bg-slate-100"
        >
          {e}
        </button>
      ))}
      <span className="mx-0.5 h-5 w-px bg-slate-200" aria-hidden />
      <button
        type="button"
        onClick={onMore}
        aria-label={t("themCamXucKhac")}
        title={t("themCamXucKhac")}
        className="flex size-7 items-center justify-center rounded text-slate-400 hover:bg-slate-100 hover:text-slate-600"
      >
        <Plus className="size-4" />
      </button>
    </div>
  );
}
