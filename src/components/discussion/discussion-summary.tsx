"use client";

import { PanelSection } from "@/components/panel/panel-kit";
import { MemoryMarkdown } from "@/components/corp-memory/memory-markdown";
import { useTranslations } from "next-intl";

/** Tóm tắt cuộc trao đổi (Markdown) — gập sẵn, bấm tiêu đề để mở. Không có tóm tắt → không hiện. */
export function DiscussionSummary({ summaryMd }: { summaryMd: string }) {
  const t = useTranslations("components.discussion.discussionSummary");
  if (!summaryMd.trim()) return null;
  return (
    <div className="px-4">
      <PanelSection title={t("tomTatCuocTraoDoi")} defaultOpen={false}>
        <div className="px-1 text-[13px] text-slate-700">
          <MemoryMarkdown content={summaryMd} />
        </div>
      </PanelSection>
    </div>
  );
}
