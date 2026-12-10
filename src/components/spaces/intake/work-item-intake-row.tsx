"use client";

import { useState } from "react";
import { GripVertical } from "lucide-react";
import { WorkItemTypeIcon } from "@/components/spaces/work-item-type-icon";
import { WorkItemActionsMenu } from "@/components/spaces/work-item-actions-menu";
import { UserCardTrigger } from "@/components/users/user-card/user-card-trigger";
import { intakeItemKey, RANKED_SECTIONS, type IntakeAction, type IntakeDecision } from "@/lib/intake";
import { WorkItemIntakeMenu, intakeActionsFor } from "./work-item-intake-menu";
import { DiscoveryCompactLine, DiscoveryScoreCell, itemWaitReason, WaitNote } from "./discovery-score-parts";
import {
  AssigneeAvatar, CommentCount, ContextCell, DecidedMeta, EpicChip, PointsPill, PriorityGlyph, WorkStatusBadge, ageLabel,
} from "./work-item-intake-row-parts";
import type { DiscoverySection, IntakeEpic, IntakeItem } from "./types";
import { useTranslations } from "next-intl";

/** Kéo thả xếp hạng (mục Cần quyết định / Tiếp theo / Để sau, người có quyền sửa). */
export interface IntakeRowDrag {
  dragging: boolean;
  dropPosition: "above" | "below" | null;
  onDragStart: (e: React.DragEvent, id: string) => void;
  onDragEnd: () => void;
  onDragOver: (e: React.DragEvent, id: string) => void;
  onDrop: (e: React.DragEvent, id: string) => void;
  /** Bàn phím: Alt + ↑ / ↓ trên tay nắm. */
  onMove: (id: string, delta: -1 | 1) => void;
}

interface WorkItemIntakeRowProps {
  item: IntakeItem;
  section: DiscoverySection;
  spaceId: string;
  spaceKey: string;
  spaceType: string;
  epics: IntakeEpic[];
  /** Quyết định được ("issue.decide"). */
  canEdit: boolean;
  /**
   * Kéo xếp hạng / đổi Epic được CHÍNH việc này ("issue.edit", hoặc "issue.edit_own" khi là việc của mình). false → dòng
   * vẫn nhận thả (`drag`) nhưng không kéo được.
   */
  canRank: boolean;
  busy: boolean;
  /** Dòng tạm (đang gửi đề xuất) — chỉ hiện, chưa thao tác được. */
  draft: boolean;
  selected: boolean;
  /** Không truyền → không có ô chọn (mục "Đã vào Backlog"). */
  onSelect?: (id: string) => void;
  drag?: IntakeRowDrag;
  onOpen: (id: string) => void;
  onDecide: (decision: IntakeDecision, item: IntakeItem) => void;
  onChangeEpic: (item: IntakeItem, epicId: string | null) => void;
  onDeleted: () => void;
}

const DROP_LINE = "pointer-events-none absolute inset-x-2 z-10 h-[3px] rounded-full bg-blue-500 shadow-[0_0_6px_color-mix(in_oklab,var(--brand-500)_50%,transparent)]";
/** Nút nhanh cuối dòng: chữ ngắn (cột 112px); tên đầy đủ ở tooltip. */
const QUICK_LABEL: Partial<Record<IntakeDecision, string>> = { ACCEPT: "Làm ngay" };
const QUICK_BUTTON = "inline-flex h-6 items-center whitespace-nowrap rounded-md px-2 text-[11px] font-semibold transition-[opacity,background-color,border-color] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-50";

/** Dòng phụ dưới tiêu đề: lý do / ai quyết định — và (màn hẹp) thông tin của cột ngữ cảnh đang bị ẩn. */
function SubLine({ item, section }: { item: IntakeItem; section: DiscoverySection }) {
  const tWorkItemIntakeRowParts = useTranslations("components.spaces.intake.workItemIntakeRowParts");
  if (section === "declined") {
    return (
      <p className="truncate text-[12px] text-slate-500" title={item.intakeNote ?? undefined}>
        <span className="font-medium text-slate-600">Lý do:</span> {item.intakeNote ?? "—"}
        <span className="md:hidden"> · <DecidedMeta item={item} /></span>
      </p>
    );
  }
  if (section === "acceptedRecent") {
    const wait = itemWaitReason(item);
    return (
      <p className="truncate text-[12px] text-slate-500" title={item.intakeNote ?? undefined}>
        {/* "Chờ plan dự án được duyệt" / "Dự án chưa có Agent lên plan" — mục chưa vào hàng của Agent PO. */}
        {wait && wait !== "need-project" && <><WaitNote reason={wait} /> · </>}
        Làm ngay <DecidedMeta item={item} />{item.intakeNote ? ` · ${item.intakeNote}` : ""}
        <span className="md:hidden"> · {item.sprint?.name ?? "Backlog"}</span>
      </p>
    );
  }
  if ((section === "next" || section === "later") && item.intakeDecidedAt) {
    return (
      <p className="truncate text-[11px] text-slate-500 md:hidden">
        {section === "next" ? "Tiếp theo" : "Để sau"} <DecidedMeta item={item} />
      </p>
    );
  }
  return (
    <p className="truncate text-[11px] text-slate-500 md:hidden" suppressHydrationWarning>
      {item.reporter?.name ?? "Không rõ"} · {ageLabel(tWorkItemIntakeRowParts, item.createdAt)}
    </p>
  );
}

/**
 * 1 dòng tab Discovery, cùng lưới với dòng Backlog: chọn · tay nắm · loại · mã · tiêu đề · bình luận · Epic · trạng thái
 * Discovery (menu quyết định) · ngữ cảnh · điểm · ưu tiên · người phụ trách · thao tác nhanh · •••.
 * Cột nào cũng có bề rộng cố định ở mọi mục → 5 mục thẳng hàng nhau.
 */
export function WorkItemIntakeRow({
  item, section, spaceId, spaceKey, spaceType, epics, canEdit, canRank, busy, draft, selected, onSelect, drag,
  onOpen, onDecide, onChangeEpic, onDeleted,
}: WorkItemIntakeRowProps) {
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number } | null>(null);
  const key = intakeItemKey(spaceKey, item.taskNumber);
  const label = key ?? item.title;
  const locked = busy || draft;
  const draggable = !!drag && canRank && !locked;
  const actions = intakeActionsFor(item, spaceType, canEdit);
  const primary: IntakeAction | null = actions.find((a) => (a.decision === "ACCEPT" || a.decision === "REOPEN") && a.enabled) ?? null;
  const pending = RANKED_SECTIONS.has(section);
  const open = () => { if (!draft) onOpen(item.id); };

  return (
    <div className="group/item relative" aria-busy={locked || undefined}>
      {drag?.dropPosition === "above" && <div className={`${DROP_LINE} -top-px`} />}
      {drag?.dropPosition === "below" && <div className={`${DROP_LINE} -bottom-px`} />}
      <div
        draggable={draggable}
        onDragStart={drag && draggable ? (e) => drag.onDragStart(e, item.id) : undefined}
        onDragEnd={drag?.onDragEnd}
        onDragOver={drag ? (e) => drag.onDragOver(e, item.id) : undefined}
        onDrop={drag ? (e) => drag.onDrop(e, item.id) : undefined}
        onContextMenu={(e) => {
          if (draft || (e.target as HTMLElement).closest("input, textarea")) return;
          e.preventDefault();
          setCtxMenu({ x: e.clientX, y: e.clientY });
        }}
        data-testid="intake-row"
        className={`group/row flex min-h-[41px] items-center gap-1.5 border-b border-slate-100 px-2 py-2 transition-[opacity,background-color] group-last/item:rounded-b-xl group-last/item:border-b-0 sm:gap-2 sm:px-3 ${draggable ? "cursor-grab active:cursor-grabbing" : ""} ${drag?.dragging ? "opacity-25" : locked ? "opacity-60" : ""} ${selected ? "bg-blue-50/60" : "hover:bg-slate-50/80"}`}>
        <span className={`w-4 shrink-0 items-center justify-center ${onSelect ? "flex" : "hidden sm:flex"}`}>
          {onSelect && (
            <input type="checkbox" checked={selected} disabled={locked} onChange={() => onSelect(item.id)}
              aria-label={`Chọn ${label}`}
              className="h-4 w-4 cursor-pointer rounded border-slate-300 text-blue-600 focus:ring-blue-500 focus:ring-offset-0" />
          )}
        </span>

        <span className="hidden w-4 shrink-0 items-center justify-center sm:flex">
          {drag && canRank && (
            <button type="button" disabled={locked} data-intake-grip={item.id} aria-label={`Xếp hạng ${label} — kéo, hoặc Alt + ↑/↓`}
              title="Kéo để xếp hạng (Alt + ↑/↓)"
              onKeyDown={(e) => {
                if (!e.altKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
                e.preventDefault();
                drag.onMove(item.id, e.key === "ArrowUp" ? -1 : 1);
              }}
              className="flex h-5 w-4 items-center justify-center rounded text-slate-300 transition-colors hover:text-slate-600 focus-visible:text-slate-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 group-hover/row:text-slate-400">
              <GripVertical size={14} strokeWidth={2} aria-hidden />
            </button>
          )}
        </span>

        <span className="shrink-0"><WorkItemTypeIcon type={item.workItemType} /></span>
        {key && (
          <button type="button" onClick={open} tabIndex={-1}
            className="hidden shrink-0 rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-medium text-blue-600 hover:text-blue-700 sm:inline">
            {key}
          </button>
        )}

        <div className="flex min-w-0 flex-1 flex-col">
          <button type="button" onClick={open} disabled={draft}
            className={`min-w-0 text-left text-[13px] font-medium hover:text-blue-600 focus-visible:underline focus-visible:outline-none max-sm:line-clamp-2 sm:truncate ${section === "declined" ? "text-slate-500" : "text-slate-800"}`}>
            {item.title}
          </button>
          <SubLine item={item} section={section} />
          <DiscoveryCompactLine item={item} />
        </div>

        <CommentCount count={item._count.comments} />
        <DiscoveryScoreCell item={item} />
        <EpicChip item={item} epics={epics} editable={pending && canRank && !locked}
          onChange={(epicId) => onChangeEpic(item, epicId)} />

        <div className="shrink-0 sm:w-[116px]">
          <WorkItemIntakeMenu item={item} spaceType={spaceType} canEdit={canEdit && !draft} busy={locked} itemLabel={label}
            onPick={(decision) => onDecide(decision, item)} />
        </div>

        <ContextCell item={item} section={section} />
        <PointsPill points={item.points} />
        <PriorityGlyph priority={item.priority} />
        {/* Bấm avatar người phụ trách → thẻ hồ sơ (không mở dòng). */}
        <UserCardTrigger userId={item.assignee?.id} name={item.assignee?.name} className="hidden shrink-0 sm:inline-flex">
          <AssigneeAvatar person={item.assignee} />
        </UserCardTrigger>

        <div className="hidden w-[112px] shrink-0 justify-end sm:flex">
          {section === "acceptedRecent" ? <WorkStatusBadge status={item.status} /> : primary && (
            <button type="button" disabled={locked} onClick={() => onDecide(primary.decision, item)} title={primary.label}
              className={primary.tone === "primary"
                ? `${QUICK_BUTTON} bg-blue-600 text-white opacity-0 hover:bg-blue-700 active:bg-blue-800 focus-visible:opacity-100 group-hover/row:opacity-100 group-focus-within/row:opacity-100 pointer-coarse:opacity-100`
                : `${QUICK_BUTTON} border border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50 active:bg-slate-100`}>
              {QUICK_LABEL[primary.decision] ?? primary.label}
            </button>
          )}
        </div>

        <div className={`shrink-0 transition-opacity ${ctxMenu ? "opacity-100" : "opacity-0 group-hover/row:opacity-100 focus-within:opacity-100 has-[[aria-expanded=true]]:opacity-100 pointer-coarse:opacity-100"} ${draft ? "invisible" : ""}`}>
          <WorkItemActionsMenu workItemId={item.id} spaceId={spaceId} onDeleted={onDeleted}
            contextPoint={ctxMenu} onContextClose={() => setCtxMenu(null)}
            label={`Thao tác khác cho ${label}`}
            triggerClassName="flex h-6 w-6 items-center justify-center rounded text-slate-500 transition-colors hover:bg-slate-200/70 hover:text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 aria-expanded:bg-slate-200/70 aria-expanded:text-slate-800" />
        </div>
      </div>
    </div>
  );
}
