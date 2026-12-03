"use client";

import { CustomSelect } from "@/components/custom-select";
import { PersonAvatar } from "@/components/goals/goal-ui";
import { WorkItemTypeIcon } from "@/components/spaces/work-item-type-icon";
import { StatusLozenge, FOCUS_RING } from "@/components/roadmap/roadmap-ui";
import { deriveRoadmapStage, isDoneStatus } from "@/lib/product-roadmap";
import {
  ROADMAP_REASON_LABEL,
  ROADMAP_STAGE_LABEL,
  ROADMAP_STAGES,
  type RoadmapCard,
  type RoadmapStage,
} from "@/lib/product-roadmap-types";
import { cn } from "@/lib/utils";

// Phần mở rộng của thẻ epic: danh sách US / Task / Bug (mã, tên, trạng thái, người làm — bấm mở side panel), chọn cột
// bằng menu (thay cho kéo thả: bàn phím, điện thoại), "Chi tiết epic" mở side panel của epic.

const AUTO = "AUTO";
const MAX_ROWS = 12;

interface RoadmapCardDetailsProps {
  id: string;
  card: RoadmapCard;
  showDone: boolean;
  busy: boolean;
  onOpen: (id: string) => void;
  onStageChange: (card: RoadmapCard, stage: RoadmapStage | null) => void;
}

export function RoadmapCardDetails({ id, card, showDone, busy, onOpen, onStageChange }: RoadmapCardDetailsProps) {
  const visible = showDone ? card.children : card.children.filter((c) => !isDoneStatus(c.status));
  const hiddenDone = card.children.length - visible.length;
  const shown = visible.slice(0, MAX_ROWS);
  const more = visible.length - shown.length;
  const derived = deriveRoadmapStage(card.epic, card.children).stage;
  const stageOptions = [
    { value: AUTO, label: `Tự xếp (${ROADMAP_STAGE_LABEL[derived]})` },
    ...ROADMAP_STAGES.map((s) => ({ value: s, label: ROADMAP_STAGE_LABEL[s] })),
  ];

  return (
    <div id={id} data-card-details className="mt-2.5 cursor-default border-t border-slate-100 pt-2">
      {visible.length === 0 ? (
        <p className="px-1 py-1 text-[12px] text-slate-500">
          {card.children.length === 0 ? "Epic chưa có việc nào." : "Mọi việc của epic đã xong."}
        </p>
      ) : (
        <ul aria-label={`Việc của epic ${card.epic.title}`} className="-mx-1 space-y-px">
          {shown.map((child) => (
            <li key={child.id} data-child-row={child.id}>
              <button type="button" onClick={() => onOpen(child.id)} draggable={false}
                className={cn("group flex w-full items-start gap-2 rounded px-1 py-1 text-left hover:bg-slate-50", FOCUS_RING)}>
                <span className="mt-px"><WorkItemTypeIcon type={child.type ? { id: "", ...child.type } : null} size={14} /></span>
                <span className="min-w-0 flex-1">
                  <span className={cn("block truncate text-[12px] font-medium group-hover:text-blue-700", isDoneStatus(child.status) ? "text-slate-500 line-through decoration-slate-300" : "text-slate-800")}>
                    {child.title}
                  </span>
                  <span className="mt-0.5 flex items-center gap-1.5">
                    {child.key && <span className="font-mono text-[11px] text-slate-600">{child.key}</span>}
                    <StatusLozenge status={child.status} />
                  </span>
                </span>
                <PersonAvatar person={child.assignee} size={18} className="mt-0.5" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {(more > 0 || hiddenDone > 0) && (
        <p className="mt-1 px-1 text-[12px] text-slate-500">
          {more > 0 && `+${more} việc nữa trong chi tiết epic. `}
          {hiddenDone > 0 && `${hiddenDone} việc đã xong đang ẩn.`}
        </p>
      )}

      <div className="mt-2 space-y-1.5 border-t border-slate-100 pt-2">
        {!card.done && (
          <div className="flex items-center gap-2">
            <span aria-hidden className="shrink-0 text-[12px] font-medium text-slate-500">Cột</span>
            <div className="min-w-0 flex-1">
              <CustomSelect size="sm" aria-label={`Cột của epic ${card.epic.title}`} disabled={busy}
                value={card.epic.roadmapStage ?? AUTO} options={stageOptions}
                onChange={(v) => onStageChange(card, v === AUTO ? null : (v as RoadmapStage))} />
            </div>
          </div>
        )}
        <div className="flex items-center gap-2">
          <p className="min-w-0 flex-1 text-[12px] text-slate-500">
            {card.done ? "Epic đã xong — không xếp cột." : ROADMAP_REASON_LABEL[card.reason]}
          </p>
          <button type="button" onClick={() => onOpen(card.epic.id)}
            className={cn("h-7 shrink-0 rounded-md border border-slate-200 bg-white px-2 text-[12px] font-medium text-slate-700 hover:bg-slate-50", FOCUS_RING)}>
            Chi tiết epic
          </button>
        </div>
      </div>
    </div>
  );
}
