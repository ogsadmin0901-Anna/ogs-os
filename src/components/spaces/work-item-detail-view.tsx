"use client";

// Trang chi tiết việc (/spaces/[spaceId]/work-items/[itemId]): panel chi tiết + Interactive Spec. OGS-132: form gọn (Task của staff)
// ẩn luôn Interactive Spec — panel báo form gọn bật / tắt (đổi người làm, Admin bấm "Hiện trường nâng cao") qua onCompactChange.
// `initialCompact` do server tính cùng luật (lib/work-item-compact-form-model.ts) → không nháy khung Spec lúc tải.

import { useState, type ComponentProps } from "react";
import { WorkItemDetailPanel } from "@/components/spaces/work-item-detail-panel";
import { WorkItemSpec } from "@/components/spaces/work-item-spec";

export function WorkItemDetailView({ panel, spec, initialCompact }: {
  panel: Omit<ComponentProps<typeof WorkItemDetailPanel>, "onCompactChange">;
  spec: ComponentProps<typeof WorkItemSpec>;
  initialCompact: boolean;
}) {
  const [compact, setCompact] = useState(initialCompact);
  return (
    <>
      <div className="min-w-0 rounded-xl border border-slate-200 bg-white shadow-sm">
        <WorkItemDetailPanel {...panel} onCompactChange={setCompact} />
      </div>
      {!compact && (
        <div className="min-w-0 rounded-xl border border-slate-200 bg-white p-4 shadow-sm md:p-5">
          <WorkItemSpec {...spec} />
        </div>
      )}
    </>
  );
}
