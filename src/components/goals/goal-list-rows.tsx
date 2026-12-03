"use client";

import type { CSSProperties, ReactNode } from "react";
import Link from "next/link";
import { GoalIcon, GoalStatusLozenge, KeyResultIcon, PersonAvatar } from "@/components/goals/goal-ui";
import { KrProgress } from "@/components/goals/kr-progress";
import { fmtDateVN, fmtRelativeVi } from "@/lib/date-range";
import type { FilteredGoalNode } from "@/lib/goal-tree-filter";
import type { GoalKrItem, GoalListNode } from "@/lib/goal-types";

// Dòng goal / KR của trang /goals. ≥md: 1 dòng thẳng cột; <md: tên 1 dòng riêng, thông tin xuống dòng 2.

// Chặn đệ quy vô hạn nếu dữ liệu lỗi (cycle) — updateGoal đã chặn tạo cycle.
const MAX_DEPTH = 12;

/** Goal đang mở popup KR — `canEdit` = cờ sửa goal của người xem (getGoalTree). */
export type GoalRef = { id: string; title: string; canEdit: boolean };

export interface RowActions {
  isOpen: (id: string) => boolean;
  toggle: (id: string) => void;
  canCreate: boolean;
  onAddChild: (parentId: string) => void;
  onAddKr: (goal: GoalRef) => void;
  onOpenKr: (goal: GoalRef, kr: GoalKrItem) => void;
}

// Thụt lề theo độ sâu: hẹp trên mobile, rộng trên desktop (biến CSS --depth).
const INDENT_NAME = "pl-[calc(var(--depth)*12px)] md:pl-[calc(var(--depth)*22px)]";
const INDENT_CELLS = "pl-[calc(var(--depth)*12px_+_28px)] md:pl-0";
const ROW = "group border-b border-slate-100 px-3 py-2 transition-colors md:flex md:items-center md:gap-3 md:px-4";

export function GoalRow({ node, depth, actions }: { node: FilteredGoalNode; depth: number; actions: RowActions }) {
  const hasKids = node.children.length > 0 || node.visibleKrs.length > 0;
  const isOpen = hasKids && actions.isOpen(node.id);
  const goalRef: GoalRef = { id: node.id, title: node.title, canEdit: node.canEdit };
  const depthStyle = { "--depth": depth } as CSSProperties;

  return (
    <>
      <div role="listitem" aria-level={depth + 1} style={depthStyle} className={`${ROW} hover:bg-slate-50 ${node.matched ? "" : "bg-slate-50/40"}`}>
        <div className={`flex min-w-0 flex-1 items-center gap-1.5 ${INDENT_NAME}`}>
          <button
            type="button"
            onClick={() => hasKids && actions.toggle(node.id)}
            aria-label={isOpen ? "Thu gọn" : "Mở rộng"}
            aria-expanded={hasKids ? isOpen : undefined}
            tabIndex={hasKids ? 0 : -1}
            className={`flex h-5 w-5 shrink-0 items-center justify-center rounded text-slate-500 transition-colors hover:bg-slate-200/60 hover:text-slate-800 ${hasKids ? "" : "invisible"}`}
          >
            <svg width="10" height="10" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" className={`transition-transform ${isOpen ? "rotate-90" : ""}`}><path d="M6 4l4 4-4 4" /></svg>
          </button>
          <GoalIcon isParent={node.children.length > 0} />
          <div className="min-w-0 flex-1">
            <Link
              href={`/goals/${node.id}`}
              className={`line-clamp-2 text-[13px] font-medium transition-colors hover:text-blue-600 hover:underline md:block md:truncate ${node.matched ? "text-slate-800" : "text-slate-500"}`}
            >
              {node.title}
            </Link>
            {node.product && depth === 0 && (
              <span className="mt-0.5 block truncate text-[11px] text-slate-500">{node.product.name}</span>
            )}
          </div>
          {/* Thao tác nhanh: chỉ desktop (hover). Mobile dùng trang chi tiết. */}
          <div className="hidden shrink-0 items-center gap-0.5 opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100 md:flex">
            {node.canEdit && (
              <IconButton label="Thêm Key Result" onClick={() => actions.onAddKr(goalRef)}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 17l6-6 4 4 8-8" /><path d="M17 7h4v4" /></svg>
              </IconButton>
            )}
            {actions.canCreate && (
              <IconButton label="Thêm goal con" onClick={() => actions.onAddChild(node.id)}>
                <PlusIcon />
              </IconButton>
            )}
          </div>
        </div>
        <div className={`mt-1.5 flex items-center gap-3 md:mt-0 ${INDENT_CELLS}`}>
          <RowCells status={node.status} score={node.score} endDate={node.endDate} owner={node.owner} epicCount={node.epicCount} lastUpdateAt={node.lastUpdateAt} />
        </div>
      </div>

      {isOpen && depth < MAX_DEPTH && (
        <>
          {node.visibleKrs.map((kr) => (
            <div key={kr.id} role="listitem" aria-level={depth + 2} style={{ "--depth": depth + 1 } as CSSProperties} className={`${ROW} hover:bg-amber-50/40`}>
              <div className={`flex min-w-0 flex-1 items-center gap-1.5 ${INDENT_NAME}`}>
                <span className="h-5 w-5 shrink-0" aria-hidden />
                <KeyResultIcon status={kr.status} />
                <div className="min-w-0 flex-1">
                  <button
                    type="button"
                    onClick={() => actions.onOpenKr(goalRef, kr)}
                    className="line-clamp-2 max-w-full text-left text-[13px] text-slate-700 transition-colors hover:text-amber-700 hover:underline md:block md:truncate"
                  >
                    {kr.title}
                  </button>
                  <KrProgress current={kr.currentValue} target={kr.targetValue} className="mt-0.5 flex max-w-full" />
                </div>
                <span className="shrink-0 rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-amber-700">KR</span>
              </div>
              <div className={`mt-1.5 flex items-center gap-3 md:mt-0 ${INDENT_CELLS}`}>
                <RowCells status={kr.status} score={kr.score} endDate={kr.endDate} owner={kr.owner} lastUpdateAt={kr.lastUpdateAt} />
              </div>
            </div>
          ))}
          {node.children.map((c) => (
            <GoalRow key={c.id} node={c} depth={depth + 1} actions={actions} />
          ))}
        </>
      )}
    </>
  );
}

function RowCells({
  status,
  score,
  endDate,
  owner,
  epicCount,
  lastUpdateAt,
}: {
  status: GoalListNode["status"];
  score: number | null;
  endDate: Date | null;
  owner: GoalListNode["owner"];
  epicCount?: number;
  lastUpdateAt: Date | null;
}) {
  const due = fmtDateVN(endDate);
  return (
    <>
      <div className="shrink-0 md:w-[136px]">
        <GoalStatusLozenge status={status} score={score} />
      </div>
      <div className="shrink-0 text-[12px] tabular-nums text-slate-600 md:w-[92px]">
        {due ?? <span className="text-slate-400" aria-label="Chưa đặt ngày mục tiêu">—</span>}
      </div>
      <div className="ml-auto flex shrink-0 justify-center md:ml-0 md:w-[64px]">
        <PersonAvatar person={owner} size={24} />
      </div>
      <div className="hidden w-[48px] shrink-0 text-center text-[12px] tabular-nums text-slate-600 lg:block">
        {epicCount == null ? null : epicCount > 0 ? epicCount : <span className="text-slate-400" aria-label="Không có">—</span>}
      </div>
      <div className="hidden w-[92px] shrink-0 text-[12px] text-slate-500 xl:block" suppressHydrationWarning>
        {lastUpdateAt ? fmtRelativeVi(lastUpdateAt) : "Chưa cập nhật"}
      </div>
    </>
  );
}

function IconButton({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={label}
      aria-label={label}
      className="flex h-6 w-6 items-center justify-center rounded text-slate-500 transition-colors hover:bg-blue-50 hover:text-blue-600"
    >
      {children}
    </button>
  );
}

export function PlusIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><path d="M8 3v10M3 8h10" /></svg>
  );
}

export function EmptyState({ filtering, canCreate, onCreate, onClear }: { filtering: boolean; canCreate: boolean; onCreate: () => void; onClear: () => void }) {
  if (filtering) {
    return (
      <div className="px-4 py-12 text-center">
        <p className="text-[13px] text-slate-600">Không có goal nào khớp bộ lọc.</p>
        <button type="button" onClick={onClear} className="mt-2 text-[13px] font-medium text-blue-600 hover:underline">Xoá lọc</button>
      </div>
    );
  }
  return (
    <div className="px-4 py-14 text-center">
      <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-orange-50">
        <GoalIcon isParent size={20} />
      </div>
      <p className="mt-3 text-[14px] font-semibold text-slate-800">Chưa có goal nào</p>
      <p className="mt-1 text-[13px] text-slate-500">Tạo goal đầu tiên, thêm Key Result rồi gắn các Epic để theo dõi.</p>
      {canCreate && (
        <button type="button" onClick={onCreate} className="mt-4 inline-flex h-9 items-center gap-1.5 rounded-md bg-blue-600 px-4 text-[13px] font-semibold text-white hover:bg-blue-700">
          <PlusIcon />
          Tạo goal
        </button>
      )}
    </div>
  );
}
