"use client";

import { PanelSection } from "@/components/panel/panel-kit";
import { MemoryMarkdown } from "@/components/corp-memory/memory-markdown";

/** Tóm tắt cuộc trao đổi (Markdown) — gập sẵn, bấm tiêu đề để mở. Không có tóm tắt → không hiện. */
export function DiscussionSummary({ summaryMd }: { summaryMd: string }) {
  if (!summaryMd.trim()) return null;
  return (
    <div className="px-4">
      <PanelSection title="Tóm tắt cuộc trao đổi" defaultOpen={false}>
        <div className="px-1 text-[13px] text-slate-700">
          <MemoryMarkdown content={summaryMd} />
        </div>
      </PanelSection>
    </div>
  );
}
