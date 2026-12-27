"use client";

// Trang chi tiết việc (/spaces/[spaceId]/work-items/[itemId]): panel chi tiết + Interactive Spec. OGS-132: form gọn (Task của staff)
// ẩn luôn Interactive Spec — panel báo form gọn bật / tắt (đổi người làm, Admin bấm "Hiện trường nâng cao") qua onCompactChange.
// `initialCompact` do server tính cùng luật (lib/work-item-compact-form-model.ts) → không nháy khung Spec lúc tải.

import { useState, type ComponentProps } from "react";
import { useRouter } from "next/navigation";
import { WorkItemDetailPanel } from "@/components/spaces/work-item-detail-panel";
import { WorkItemSpec } from "@/components/spaces/work-item-spec";
import { useTaskStatusSync } from "@/hooks/use-task-status-sync";

export function WorkItemDetailView({ panel, spec, initialCompact }: {
  panel: Omit<ComponentProps<typeof WorkItemDetailPanel>, "onCompactChange">;
  spec: ComponentProps<typeof WorkItemSpec>;
  initialCompact: boolean;
}) {
  const [compact, setCompact] = useState(initialCompact);
  const router = useRouter();
  // OGS-314: việc (hoặc việc con của nó) đổi trạng thái ở máy khác / quay lại tab → tải lại trang ngầm (gom chung với danh sách cùng trang).
  useTaskStatusSync({ itemIds: [panel.item.id], reload: router.refresh, shareKey: "router-refresh" });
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
