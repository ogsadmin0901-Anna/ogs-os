"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { GoalIcon, GoalStatusLozenge, KeyResultIcon, PersonAvatar } from "@/components/goals/goal-ui";
import { KrProgress } from "@/components/goals/kr-progress";
import { fmtDateVN } from "@/lib/date-range";
import type { GoalChildItem, GoalKrItem } from "@/lib/goal-types";

// Nội dung các tab ở trang chi tiết goal (Key Results, Goal con, chỗ giữ cho phần sau).

const ROW =
  "flex items-center gap-3 border-b border-slate-100 px-3 py-2.5 last:border-b-0 transition-colors hover:bg-slate-50";

function DueDate({ date }: { date: Date | null }) {
  const label = fmtDateVN(date);
  return (
    <span className="hidden w-[84px] shrink-0 text-[12px] tabular-nums text-slate-600 sm:block">
      {label ?? <span className="text-slate-400">—</span>}
    </span>
  );
}

function AddRow({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full items-center gap-2 border-t border-dashed border-slate-200 px-3 py-2.5 text-[13px] font-medium text-slate-500 transition-colors hover:bg-blue-50/40 hover:text-blue-600"
    >
      <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><path d="M8 3v10M3 8h10" /></svg>
      {label}
    </button>
  );
}

function TabEmpty({ title, text, children }: { title: string; text: string; children?: ReactNode }) {
  return (
    <div className="px-4 py-10 text-center">
      <p className="text-[13px] font-semibold text-slate-800">{title}</p>
      <p className="mx-auto mt-1 max-w-md text-[13px] text-slate-500">{text}</p>
      {children}
    </div>
  );
}

export function KeyResultsTab({
  keyResults,
  canAdd,
  onAdd,
  onOpen,
}: {
  keyResults: GoalKrItem[];
  canAdd: boolean;
  onAdd: () => void;
  onOpen: (kr: GoalKrItem) => void;
}) {
  return (
    <div>
      {keyResults.length === 0 ? (
        <TabEmpty
          title="Chưa có Key Result"
          text="Chia goal thành vài kết quả đo được (VD: “Đạt 500 khách trả phí”). Mỗi KR có người phụ trách và tự cập nhật trạng thái."
        />
      ) : (
        keyResults.map((kr) => (
          <div key={kr.id} className={ROW}>
            <KeyResultIcon status={kr.status} />
            <div className="min-w-0 flex-1">
              <button
                type="button"
                onClick={() => onOpen(kr)}
                className="block max-w-full truncate text-left text-[13px] text-slate-800 transition-colors hover:text-amber-700 hover:underline"
              >
                {kr.title}
              </button>
              <KrProgress current={kr.currentValue} target={kr.targetValue} className="mt-0.5 flex max-w-full" />
            </div>
            <GoalStatusLozenge status={kr.status} score={kr.score} />
            <DueDate date={kr.endDate} />
            <PersonAvatar person={kr.owner} size={22} />
          </div>
        ))
      )}
      {canAdd && <AddRow label="Thêm Key Result" onClick={onAdd} />}
    </div>
  );
}

export function ChildGoalsTab({
  goals,
  canAdd,
  onAdd,
  compact = false,
}: {
  goals: GoalChildItem[];
  canAdd: boolean;
  onAdd: () => void;
  /** Bản gọn cho cột phải: chỉ tên + trạng thái. */
  compact?: boolean;
}) {
  return (
    <div>
      {goals.length === 0 ? (
        compact ? (
          <p className="px-4 pb-3 text-[12px] text-slate-500">Chưa có goal con. Mỗi goal con tự cập nhật — không cộng dồn lên goal cha.</p>
        ) : (
          <TabEmpty
            title="Chưa có goal con"
            text="Goal lớn có thể chia thành các goal con cho từng nhóm. Mỗi goal con tự cập nhật — không cộng dồn lên goal cha."
          />
        )
      ) : (
        goals.map((g) => (
          <div key={g.id} className={ROW}>
            <GoalIcon />
            <Link
              href={`/goals/${g.id}`}
              className="min-w-0 flex-1 truncate text-[13px] font-medium text-slate-800 transition-colors hover:text-blue-600 hover:underline"
            >
              {g.title}
            </Link>
            <GoalStatusLozenge status={g.status} score={g.score} />
            {!compact && <DueDate date={g.endDate} />}
            {!compact && <PersonAvatar person={g.owner} size={22} />}
          </div>
        ))
      )}
      {canAdd && <AddRow label="Tạo goal con" onClick={onAdd} />}
    </div>
  );
}
