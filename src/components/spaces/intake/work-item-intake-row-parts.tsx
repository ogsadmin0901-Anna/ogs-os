"use client";

import { useEffect, useRef, useState } from "react";
import { MessageSquare } from "lucide-react";
import { FilterAvatar } from "@/components/filters/assignee-avatar-filter";
import { EpicPickerMenu } from "@/components/spaces/epic-picker-menu";
import { WORK_ITEM_STATUS_BADGE } from "@/lib/constants";
import type { DiscoverySection, IntakeEpic, IntakeItem } from "./types";

// Ô của 1 dòng tab Discovery (work-item-intake-row.tsx). Bề rộng cột cố định, khớp lưới dòng Backlog (backlog-row.tsx):
// epic 162px · trạng thái · ngữ cảnh 120px · điểm 26px · ưu tiên · người phụ trách 24px · thao tác nhanh 112px · •••.

const DAY_MS = 24 * 60 * 60 * 1000;
const STATUS_LABEL: Record<string, string> = { TODO: "TO DO", IN_PROGRESS: "IN PROCESS", DONE: "DONE" };

/** Ký hiệu + màu + nhãn của mức ưu tiên (dòng Discovery). */
const PRIORITY_ICON: Record<string, { icon: string; color: string; label: string }> = {
  CRITICAL: { icon: "⇈", color: "text-red-600", label: "Khẩn cấp" },
  HIGH: { icon: "↑", color: "text-red-500", label: "Cao" },
  MEDIUM: { icon: "=", color: "text-amber-500", label: "Trung bình" },
  LOW: { icon: "↓", color: "text-blue-500", label: "Thấp" },
};

/** "hôm nay" / "5 ngày" — tuổi của đề xuất. */
export function ageLabel(date: Date | string, now: number = Date.now()): string {
  const days = Math.floor((now - new Date(date).getTime()) / DAY_MS);
  return days <= 0 ? "hôm nay" : `${days} ngày`;
}

/** "12/10" (ngày/tháng). */
export function shortDate(date: Date | string): string {
  const d = new Date(date);
  return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}`;
}

export function PriorityGlyph({ priority }: { priority: string }) {
  const p = PRIORITY_ICON[priority];
  if (!p) return <span className="w-4 shrink-0 text-center text-[12px] text-slate-400" aria-hidden>—</span>;
  return (
    <span className={`w-4 shrink-0 text-center text-[14px] font-bold leading-none ${p.color}`} title={`Ưu tiên: ${p.label}`}>
      <span aria-hidden>{p.icon}</span>
      <span className="sr-only">Ưu tiên {p.label}</span>
    </span>
  );
}

/** Số bình luận (cột 28px như "x/y" subtask của Backlog); 0 → trống. */
export function CommentCount({ count }: { count: number }) {
  return (
    <span className="hidden w-[28px] shrink-0 items-center justify-end gap-0.5 text-[11px] text-slate-500 sm:inline-flex"
      title={count > 0 ? `${count} bình luận` : undefined}>
      {count > 0 && (
        <>
          <MessageSquare size={11} strokeWidth={2} aria-hidden />
          <span className="tabular-nums">{count}</span>
          <span className="sr-only">bình luận</span>
        </>
      )}
    </span>
  );
}

/** Điểm (story point) — ước lượng thô, cùng dáng ô điểm của Backlog. */
export function PointsPill({ points }: { points: number }) {
  return (
    <span title="Điểm — ước lượng thô"
      className="hidden h-[22px] min-w-[26px] shrink-0 items-center justify-center rounded-full bg-slate-100 px-1.5 text-[11px] font-bold tabular-nums text-slate-600 sm:inline-flex">
      {points || "—"}
    </span>
  );
}

/** Người phụ trách (chỉ xem — giao việc ở panel). */
export function AssigneeAvatar({ person }: { person: IntakeItem["assignee"] }) {
  return (
    <span className="hidden h-6 w-6 shrink-0 sm:block" title={person ? `Phụ trách: ${person.name}` : "Chưa giao"}>
      {person ? <FilterAvatar person={person} size={24} /> : (
        <span className="block h-6 w-6 rounded-full border border-dashed border-slate-300" aria-hidden />
      )}
      <span className="sr-only">{person ? `Phụ trách ${person.name}` : "Chưa giao"}</span>
    </span>
  );
}

/** Lozenge trạng thái việc (TO DO / IN PROCESS / DONE) — mục "Đã vào Backlog". */
export function WorkStatusBadge({ status }: { status: string }) {
  return (
    <span className={`inline-flex w-[90px] justify-center whitespace-nowrap rounded-full border px-1.5 py-0.5 text-[9px] font-semibold ${WORK_ITEM_STATUS_BADGE[status] ?? ""}`}>
      {STATUS_LABEL[status] ?? status}
    </span>
  );
}

/** "bởi A · 12/10" — ai quyết định, lúc nào. */
export function DecidedMeta({ item }: { item: IntakeItem }) {
  if (!item.intakeDecidedAt) return null;
  return (
    <span suppressHydrationWarning>
      bởi {item.intakeDecidedBy?.name ?? "—"} · {shortDate(item.intakeDecidedAt)}
    </span>
  );
}

/** Chữ đầu tooltip cột ngữ cảnh của mục có người quyết định (Tiếp theo / Để sau / Không làm). */
const DECIDED_PREFIX: Partial<Record<DiscoverySection, string>> = {
  next: "Xếp Tiếp theo",
  later: "Để sau",
  declined: "Không làm",
};

/**
 * Cột ngữ cảnh (≥ md, 120px): Cần quyết định → người đề xuất + tuổi; Tiếp theo / Để sau / Không làm → người quyết định
 * + ngày; Đã vào Backlog → sprint / "Backlog".
 */
export function ContextCell({ item, section }: { item: IntakeItem; section: DiscoverySection }) {
  const cell = "hidden w-[120px] shrink-0 items-center gap-1.5 md:flex";
  if (section === "acceptedRecent") {
    return (
      <span className={cell} title={item.sprint ? `Sprint: ${item.sprint.name}` : "Đang ở Backlog (chưa vào sprint)"}>
        <span className={`truncate text-[12px] font-medium ${item.sprint ? "text-slate-700" : "text-slate-500"}`}>{item.sprint?.name ?? "Backlog"}</span>
      </span>
    );
  }
  // Mục có người quyết định nhưng dòng chưa có dấu (dữ liệu cũ) → hiện như đề xuất.
  const decided = section !== "proposed" && item.intakeDecidedAt !== null;
  const person = decided ? item.intakeDecidedBy : item.reporter;
  const when = decided ? item.intakeDecidedAt : item.createdAt;
  const title = decided
    ? `${DECIDED_PREFIX[section] ?? "Quyết định"} bởi ${person?.name ?? "không rõ"}${when ? ` · ${shortDate(when)}` : ""}`
    : `Đề xuất bởi ${person?.name ?? "không rõ"} · ${shortDate(item.createdAt)}`;
  return (
    <span className={cell} title={title}>
      <FilterAvatar person={person} size={18} />
      <span className="truncate text-[12px] tabular-nums text-slate-500" suppressHydrationWarning>
        {when ? (decided ? shortDate(when) : ageLabel(when)) : "—"}
      </span>
    </span>
  );
}

interface EpicChipProps {
  item: IntakeItem;
  epics: IntakeEpic[];
  editable: boolean;
  onChange?: (epicId: string | null) => void;
}

const CHIP = "inline-block max-w-[156px] truncate rounded px-1.5 py-0.5 align-middle text-[10px] font-semibold bg-violet-100 text-violet-700";

/** Chip epic (tooltip = goal của epic), cột 162px như Backlog; sửa được → bấm mở ô chọn epic, chưa có → "+ Epic" khi rê. */
export function EpicChip({ item, epics, editable, onChange }: EpicChipProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const parent = item.parent;
  const goal = parent?.goal?.title ?? epics.find((e) => e.id === parent?.id)?.goal?.title ?? null;
  const tooltip = parent ? `Epic: ${parent.title}${goal ? ` · Mục tiêu: ${goal}` : ""}` : "Chưa gắn Epic";

  useEffect(() => {
    if (!open) return;
    function onPointerDown(e: MouseEvent) {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [open]);

  if (!editable || !onChange) {
    return (
      <div className="hidden w-[162px] shrink-0 sm:block" title={tooltip}>
        {parent && <span className={CHIP}>{parent.title}</span>}
      </div>
    );
  }
  return (
    <div ref={rootRef} className="relative hidden w-[162px] shrink-0 sm:block">
      <button type="button" title={tooltip} aria-haspopup="listbox" aria-expanded={open}
        aria-label={parent ? `Epic ${parent.title} — đổi epic` : "Gắn Epic"}
        onClick={(e) => { e.stopPropagation(); setOpen((v) => !v); }}
        className={parent
          ? `${CHIP} transition-colors hover:bg-violet-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500`
          : `inline-flex items-center gap-0.5 rounded border border-dashed border-transparent px-1.5 py-0.5 text-[10px] font-medium text-slate-500 opacity-0 transition-[opacity,color,border-color] hover:border-slate-300 hover:text-slate-700 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 group-hover/row:opacity-100 aria-expanded:opacity-100 pointer-coarse:opacity-100`}>
        {parent ? parent.title : (
          <>
            <svg width="10" height="10" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><path d="M8 3v10M3 8h10" /></svg>
            Epic
          </>
        )}
      </button>
      {open && (
        <div className="absolute left-0 top-full z-30 mt-1 w-[220px] overflow-hidden rounded-lg border border-slate-200 bg-white shadow-lg"
          onClick={(e) => e.stopPropagation()}>
          <EpicPickerMenu epics={epics} currentId={parent?.id ?? null} includeNoEpic
            onPick={(id) => { setOpen(false); if (id !== (parent?.id ?? null)) onChange(id); }}
            onClose={() => setOpen(false)} />
        </div>
      )}
    </div>
  );
}
