"use client";

import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { X } from "lucide-react";
import { CUSTOM_SELECT_MENU_SELECTOR } from "@/components/custom-select";
import { PersonAvatar } from "@/components/goals/goal-ui";
import { WorkItemTypeIcon } from "@/components/spaces/work-item-type-icon";
import { UserCardTrigger } from "@/components/users/user-card/user-card-trigger";
import { RoadmapScheduleEditor, scheduleSourceText } from "@/components/roadmap/roadmap-schedule-editor";
import { HealthPill } from "@/components/roadmap/roadmap-timeline-ui";
import { EpicGlyph, FOCUS_RING, ProgressBar, StatusLozenge } from "@/components/roadmap/roadmap-ui";
import { useDropdownPosition } from "@/hooks/use-dropdown-position";
import { discoveryPath } from "@/lib/intake";
import { isDoneStatus } from "@/lib/product-roadmap";
import type { RoadmapCard } from "@/lib/product-roadmap-types";
import { monthRangeLabel, type MonthIndex, type RoadmapAxis } from "@/lib/roadmap-months";
import type { EpicSchedule, HealthInfo } from "@/lib/roadmap-timeline";
import { cn } from "@/lib/utils";

// Tóm tắt 1 epic khi bấm thanh / chip trên Dòng thời gian (portal ra body, bám theo thanh, không tràn màn hình):
// trạng thái + sức khoẻ, lịch, sản phẩm / goal, người phụ trách, tiến độ, danh sách việc (bấm → side panel), "+N trong
// Discovery", đổi lịch bằng menu, "Chi tiết epic" (side panel của epic). Esc / bấm ra ngoài → đóng, trả focus về thanh.

const MAX_ROWS = 8;

export interface PopoverTarget {
  card: RoadmapCard;
  schedule: EpicSchedule | null;
  health: HealthInfo | null;
  laneTitle: string;
}

interface RoadmapEpicPopoverProps {
  target: PopoverTarget;
  anchor: HTMLElement;
  axis: RoadmapAxis;
  busy: boolean;
  showDone: boolean;
  laneLabel: string;
  onClose: () => void;
  onOpenItem: (id: string) => void;
  onSave: (start: MonthIndex, end: MonthIndex) => void;
  onClear: () => void;
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-3 py-1">
      <span className="w-24 shrink-0 text-[12px] font-medium text-slate-500">{label}</span>
      <div className="min-w-0 flex-1 text-[13px] text-slate-700">{children}</div>
    </div>
  );
}

function useDismiss(menuRef: React.RefObject<HTMLElement | null>, anchor: HTMLElement, onClose: () => void) {
  useEffect(() => {
    const onPointer = (e: PointerEvent) => {
      const t = e.target as Element | null;
      // Bấm trong thẻ hồ sơ (mở từ dòng "Phụ trách") → giữ popover.
      if (!t || menuRef.current?.contains(t) || anchor.contains(t) || t.closest(CUSTOM_SELECT_MENU_SELECTOR) || t.closest("[data-user-card]")) return;
      onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !document.querySelector(CUSTOM_SELECT_MENU_SELECTOR)) onClose();
    };
    document.addEventListener("pointerdown", onPointer, true);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer, true);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuRef, anchor, onClose]);
}

export function RoadmapEpicPopover(props: RoadmapEpicPopoverProps) {
  const { target, anchor, axis, busy, showDone, onClose, onOpenItem } = props;
  const { card, schedule, health } = target;
  const { epic, progress } = card;
  const anchorRef = useRef<HTMLElement | null>(anchor);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const { style } = useDropdownPosition(true, anchorRef, menuRef);
  useDismiss(menuRef, anchor, onClose);
  useEffect(() => {
    menuRef.current?.focus();
    return () => {
      if (anchor.isConnected) anchor.focus({ preventScroll: true });
    };
  }, [anchor]);

  const visible = showDone ? card.children : card.children.filter((c) => !isDoneStatus(c.status));
  const shown = visible.slice(0, MAX_ROWS);
  const more = visible.length - shown.length;
  const hiddenDone = card.children.length - visible.length;
  const open = (id: string) => {
    onClose();
    onOpenItem(id);
  };
  const source = schedule ? scheduleSourceText(schedule) : null;

  return createPortal(
    <div ref={menuRef} role="dialog" aria-label={`Epic ${epic.title}`} tabIndex={-1} data-rm-popover={epic.id} style={style}
      className="flex w-[min(380px,calc(100vw-16px))] flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-[0_16px_40px_-12px_rgba(15,23,42,0.35)] outline-none">
      <div className="flex items-center gap-1.5 border-b border-slate-100 px-4 pb-2 pt-3">
        <EpicGlyph />
        {epic.key && <span className="font-mono text-[11px] text-slate-600">{epic.key}</span>}
        <StatusLozenge status={epic.status} />
        <button type="button" onClick={onClose} className={cn("ml-auto inline-flex h-7 items-center gap-1 rounded-md px-2 text-[12px] font-medium text-slate-600 hover:bg-slate-100", FOCUS_RING)}>
          <X size={14} aria-hidden /> Đóng
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-3 pt-2.5">
        <h2 className="text-[15px] font-semibold leading-snug text-slate-900">{epic.title}</h2>
        {health && (
          <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1">
            <HealthPill health={health.health} />
            <span className="text-[12px] text-slate-600">{health.reason}</span>
          </div>
        )}

        <div className="mt-2.5 border-t border-slate-100 pt-1.5">
          <Row label="Lịch">
            {schedule ? (
              <>
                <span className="font-semibold tabular-nums text-slate-900">{monthRangeLabel(schedule.start, schedule.end)}</span>
                {source && <span className="block text-[12px] text-slate-500">{source}</span>}
              </>
            ) : <span className="text-slate-500">Chưa lên lịch</span>}
          </Row>
          <Row label={props.laneLabel}>{target.laneTitle}</Row>
          {epic.product && props.laneLabel !== "Sản phẩm" && <Row label="Sản phẩm">{epic.product.name}</Row>}
          <Row label="Phụ trách">
            <UserCardTrigger userId={epic.assignee?.id} name={epic.assignee?.name} className="group/user inline-flex items-center gap-1.5">
              <PersonAvatar person={epic.assignee} size={20} />
              {epic.assignee ? <span className="group-hover/user:underline">{epic.assignee.name}</span> : <span className="text-slate-500">Chưa gán</span>}
            </UserCardTrigger>
          </Row>
          <Row label="Tiến độ">
            {progress.total > 0 ? <ProgressBar progress={progress} /> : <span className="text-slate-500">Chưa có việc</span>}
          </Row>
        </div>

        <div className="mt-1.5 border-t border-slate-100 pt-2">
          <div className="flex items-baseline gap-2">
            <h3 className="text-[13px] font-semibold text-slate-800">Việc <span className="tabular-nums text-slate-500">({progress.total})</span></h3>
            {progress.pending > 0 && (
              <Link href={discoveryPath(epic.spaceId, { epicId: epic.id })} title="Việc chưa quyết định — xem và quyết định ở tab Discovery"
                className={cn("ml-auto rounded-sm text-[12px] font-medium text-violet-800 hover:underline", FOCUS_RING)}>
                +{progress.pending} trong Discovery
              </Link>
            )}
          </div>
          {shown.length === 0 ? (
            <p className="py-1 text-[12px] text-slate-500">{card.children.length === 0 ? "Epic chưa có việc nào." : "Mọi việc của epic đã xong."}</p>
          ) : (
            <ul aria-label={`Việc của epic ${epic.title}`} className="-mx-1 mt-1 space-y-px">
              {shown.map((child) => (
                <li key={child.id}>
                  <button type="button" onClick={() => open(child.id)}
                    className={cn("group flex w-full items-center gap-2 rounded px-1 py-1 text-left hover:bg-slate-50", FOCUS_RING)}>
                    <WorkItemTypeIcon type={child.type ? { id: "", ...child.type } : null} size={14} />
                    <span className={cn("min-w-0 flex-1 truncate text-[12px] font-medium group-hover:text-blue-700", isDoneStatus(child.status) ? "text-slate-500 line-through decoration-slate-300" : "text-slate-800")}>
                      {child.title}
                    </span>
                    <StatusLozenge status={child.status} />
                  </button>
                </li>
              ))}
            </ul>
          )}
          {(more > 0 || hiddenDone > 0) && (
            <p className="mt-1 text-[12px] text-slate-500">
              {more > 0 && `+${more} việc nữa trong chi tiết epic. `}
              {hiddenDone > 0 && `${hiddenDone} việc đã xong đang ẩn.`}
            </p>
          )}
        </div>

        <div className="mt-2 border-t border-slate-100 pt-2.5">
          <h3 className="mb-1.5 text-[13px] font-semibold text-slate-800">{schedule ? "Đổi lịch" : "Xếp lịch"}</h3>
          <RoadmapScheduleEditor schedule={schedule} axis={axis} busy={busy} onSave={props.onSave} onClear={props.onClear} />
        </div>
      </div>
      <div className="flex justify-end border-t border-slate-100 bg-slate-50/70 px-4 py-2">
        <button type="button" onClick={() => open(epic.id)}
          className={cn("h-8 rounded-md border border-slate-200 bg-white px-3 text-[13px] font-medium text-slate-700 hover:bg-slate-50", FOCUS_RING)}>
          Chi tiết epic
        </button>
      </div>
    </div>,
    document.body,
  );
}
