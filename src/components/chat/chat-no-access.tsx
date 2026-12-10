"use client";

import Link from "next/link";
import { Lock } from "lucide-react";
import { useChatT } from "@/components/chat/chat-locale";

/** Mở thẳng link kênh không có quyền (OGS-37 — kênh dự án của dự án mình không xem được). Không lộ tên kênh / dự án. */
export function ChatNoAccess() {
  const t = useChatT();
  return (
    <div role="alert" className="flex flex-1 items-center justify-center p-6" data-chat-no-access>
      <div className="max-w-sm text-center">
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-50 text-amber-700">
          <Lock className="size-6" aria-hidden />
        </div>
        <h2 className="text-[16px] font-semibold text-slate-800">{t("noAccess.title")}</h2>
        <p className="mt-1 text-[13px] text-slate-500">{t("noAccess.body")}</p>
        <Link
          href="/chat"
          className="mt-4 inline-flex items-center rounded-md border border-slate-200 px-3 py-1.5 text-[13px] font-medium text-slate-700 hover:bg-slate-50"
        >
          {t("noAccess.back")}
        </Link>
      </div>
    </div>
  );
}
