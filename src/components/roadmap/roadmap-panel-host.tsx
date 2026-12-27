"use client";

import { useCallback, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { toast } from "sonner";
import { SidePanel } from "@/components/side-panel";
import { WorkItemTypeIcon } from "@/components/spaces/work-item-type-icon";
import { getRoadmapPanelData } from "@/actions/product-roadmap";
import { actionErrorMessage } from "@/lib/action-error";
import type { RiskFlagChange } from "@/lib/work-item-risk-model";
import { useTranslations } from "next-intl";

// Side panel của Roadmap: epic → EpicDetailPanel (Start / End), việc khác → WorkItemDetailPanel kèm sprint / version của
// ĐÚNG space chứa việc. Không bao giờ mở epic bằng WorkItemDetailPanel (ô "Due Date" của nó ghi deadline — timeline không đọc).

const PanelSkeleton = () => (
  <div className="space-y-4 p-5">
    <div className="h-6 w-2/3 animate-pulse rounded bg-slate-100" />
    <div className="h-32 animate-pulse rounded-lg bg-slate-100" />
  </div>
);
const EpicDetailPanel = dynamic(() => import("@/components/spaces/epic-detail-panel").then((m) => m.EpicDetailPanel), { ssr: false, loading: PanelSkeleton });
const WorkItemDetailPanel = dynamic(() => import("@/components/spaces/work-item-detail-panel").then((m) => m.WorkItemDetailPanel), { ssr: false, loading: PanelSkeleton });

type PanelData = Awaited<ReturnType<typeof getRoadmapPanelData>>;
type EpicPanelProps = Parameters<typeof import("@/components/spaces/epic-detail-panel").EpicDetailPanel>[0];
type ItemPanelProps = Parameters<typeof import("@/components/spaces/work-item-detail-panel").WorkItemDetailPanel>[0];

function PanelTitle({ data }: { data: PanelData }) {
  if (data.kind === "epic") {
    // OGS-331: chỉ TASK-#### (không khoá KEY-n); chưa có → tên.
    const key = (data.epic as { taskCode?: string | null }).taskCode ?? null;
    return (
      <div className="flex items-center gap-1.5 text-[12px]">
        <WorkItemTypeIcon type={{ id: "", name: "Epic", icon: "", color: "#8b5cf6" }} size={13} />
        {key ? <span className="font-mono font-semibold text-blue-600">{key}</span> : <span className="max-w-[240px] truncate font-semibold">{data.epic.title}</span>}
      </div>
    );
  }
  const item = data.item as unknown as { taskNumber: number | null; taskCode?: string | null; title: string; workItemType: { id: string; name: string; icon: string; color: string } | null };
  const key = item.taskCode ?? null;
  return (
    <div className="flex items-center gap-1.5 text-[12px]">
      <WorkItemTypeIcon type={item.workItemType} size={13} />
      {key ? <span className="font-mono font-semibold text-blue-600">{key}</span> : <span className="max-w-[240px] truncate font-semibold">{item.title}</span>}
    </div>
  );
}

export function useRoadmapPanel({ onClose, onRiskFlagChange }: {
  onClose?: () => void;
  /** Cờ rủi ro vừa lưu trong panel → danh sách bên dưới vá dòng ngay, không đợi đóng panel (EXC-1885). */
  onRiskFlagChange?: (change: RiskFlagChange) => void;
} = {}) {
  const t = useTranslations("components.roadmap.roadmapPanelHost");
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<PanelData | null>(null);
  const requestRef = useRef(0);

  const close = useCallback(() => {
    requestRef.current++;
    setOpen(false);
    setData(null);
    onClose?.();
  }, [onClose]);

  const openItem = useCallback(async (id: string) => {
    const request = ++requestRef.current;
    setOpen(true);
    setData(null);
    try {
      const next = await getRoadmapPanelData(id);
      if (request === requestRef.current) setData(next);
    } catch (err) {
      if (request !== requestRef.current) return;
      toast.error(actionErrorMessage(err, t("khongMoDuocMucNay")));
      setOpen(false);
    }
  }, [t]);

  const element = (
    <SidePanel open={open} onClose={close} title={data ? <PanelTitle data={data} /> : t("dangTai")}>
      {!data ? (
        <PanelSkeleton />
      ) : data.kind === "epic" ? (
        <EpicDetailPanel epic={data.epic as unknown as EpicPanelProps["epic"]} members={data.members} products={data.products}
          spaceId={data.spaceId} projectEditor={data.projectEditor} onOpenItem={openItem} onDeleted={close} />
      ) : (
        <WorkItemDetailPanel item={data.item as unknown as ItemPanelProps["item"]} members={data.members}
          epics={data.epics.map((e) => ({ id: e.id, title: e.title }))} workItemTypes={data.workItemTypes}
          sprints={data.sprints.map((s) => ({ id: s.id, name: s.name }))} releases={data.releases.map((r) => ({ id: r.id, name: r.name }))}
          spaceId={data.spaceId} spaceKey={data.spaceKey} projectEditor={data.projectEditor} onOpenItem={openItem} onDeleted={close} onRiskFlagChange={onRiskFlagChange} />
      )}
    </SidePanel>
  );

  return { openItem, element };
}
