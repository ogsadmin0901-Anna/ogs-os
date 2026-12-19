"use client";

import type { CSSProperties, ReactNode } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { GoalIcon, GoalStatusLozenge, KeyResultIcon, PersonAvatar } from "@/components/goals/goal-ui";
import { KrProgress } from "@/components/goals/kr-progress";
import { ScreenEmpty, ScreenNoResults } from "@/components/screen-state";
import { useFormat } from "@/components/i18n/use-format";
import { fmtDateVN } from "@/lib/date-range";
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
  const t = useTranslations("components.goals.goalListRows");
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
            aria-label={isOpen ? t("thuGon") : t("moRong")}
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
              <IconButton label={t("themKeyResult")} onClick={() => actions.onAddKr(goalRef)}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 17l6-6 4 4 8-8" /><path d="M17 7h4v4" /></svg>
              </IconButton>
            )}
            {actions.canCreate && (
              <IconButton label={t("themGoalCon")} onClick={() => actions.onAddChild(node.id)}>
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
  const t = useTranslations("components.goals.goalListRows");
  const fmt = useFormat();
  const due = fmtDateVN(endDate);
  return (
    <>
      <div className="shrink-0 md:w-[136px]">
        <GoalStatusLozenge status={status} score={score} />
      </div>
      <div className="shrink-0 text-[12px] tabular-nums text-slate-600 md:w-[92px]">
        {due ?? <span className="text-slate-400" aria-label={t("chuaDatNgayMucTieu")}>—</span>}
      </div>
      <div className="ml-auto flex shrink-0 justify-center md:ml-0 md:w-[64px]">
        <PersonAvatar person={owner} size={24} />
      </div>
      <div className="hidden w-[48px] shrink-0 text-center text-[12px] tabular-nums text-slate-600 lg:block">
        {epicCount == null ? null : epicCount > 0 ? epicCount : <span className="text-slate-400" aria-label={t("khongCo")}>—</span>}
      </div>
      <div className="hidden w-[92px] shrink-0 text-[12px] text-slate-500 xl:block" suppressHydrationWarning>
        {lastUpdateAt ? fmt.relative(lastUpdateAt) : t("chuaCapNhat")}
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

/**
 * Danh sách mục tiêu rỗng — bộ trạng thái dùng chung (OGS-63 / OGS-167): đang lọc → "Không có kết quả" + Xoá bộ lọc; chưa có mục tiêu
 * nào → "Chưa có dữ liệu" + nút Tạo (chỉ khi người xem có quyền tạo).
 */
export function EmptyState({ filtering, canCreate, onCreate, onClear }: { filtering: boolean; canCreate: boolean; onCreate: () => void; onClear: () => void }) {
  const t = useTranslations("components.goals.goalListRows");
  if (filtering) return <ScreenNoResults hint={t("khongCoGoalKhop")} onClear={onClear} />;
  return (
    <ScreenEmpty
      icon={<GoalIcon isParent size={20} />}
      title={t("chuaCoGoalNao")}
      hint={t("taoGoalDauTien")}
      action={
        canCreate ? (
          <button type="button" onClick={onCreate} className="inline-flex h-9 items-center gap-1.5 rounded-md bg-blue-600 px-4 text-[13px] font-semibold text-white hover:bg-blue-700">
            <PlusIcon />
            {t("taoGoal")}
          </button>
        ) : undefined
      }
    />
  );
}
