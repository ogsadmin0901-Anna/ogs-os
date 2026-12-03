"use client";

import { Fragment } from "react";
import { cn } from "@/lib/utils";
import { elapsedLabel } from "@/lib/agent/live-model";
import {
  MODE_LABEL,
  canInsertAfter,
  isModeStep,
  stepDoerText,
  stepTitleOf,
  type WorkflowStepEntry,
} from "@/lib/agent/workflow-model";
import type { WorkflowBoardView, WorkflowStepLive } from "@/lib/agent/workflow-view";
import { FOCUS } from "@/components/agent-training/training-ui";

// Sơ đồ ngang các bước của 1 quy trình (theo thứ tự đã lưu — gồm bước tự thêm): thẻ bước (tên, ai làm, bật / tắt, số việc đang ở bước +
// agent đang làm, thời gian trung bình), mũi tên giữa các bước, chữ nhỏ đầu 3 khúc (Chuẩn bị · Kiểm & duyệt · Sau khi gộp), dải "trả về
// Dev" dưới khúc kiểm, ô "Cần người". Bấm thẻ → panel sửa; bấm số việc → danh sách việc. Cờ WORKFLOW_FLEX_UI bật → nút "+ Thêm bước"
// giữa các thẻ chỗ được thêm (docs/superpowers/specs/2026-11-20-workflow-flexible-steps-design.md mục 2).

/** Thẻ đang chọn: id bước, hoặc ô "Cần người". */
export type DiagramSelection = string;
export const NEEDS_HUMAN_SELECTION = "needs-human";

/** "2 giờ 5 phút" từ số mili giây. */
export function durationLabel(ms: number): string {
  const label = elapsedLabel(new Date(0), new Date(ms));
  return label === "vừa xong" ? "dưới 1 phút" : label;
}

/** Chữ trạng thái bước: Đang bật / Đã tắt / Để agent chọn / Luôn chạy. */
export function stepStatusText(step: WorkflowStepEntry): string {
  if (!step.enabled) return "Đã tắt";
  if (step.mode && step.kind === undefined && isModeStep(step.id)) return MODE_LABEL[step.mode];
  return "Đang bật";
}

const EMPTY_LIVE: WorkflowStepLive = { items: [], count: 0, agents: [], avgMs: null, samples: 0 };
/** Thẻ w-44 (11rem) + mũi tên w-6 (1.5rem). */
const SLOT_REM = 12.5;

interface WorkflowDiagramProps {
  board: WorkflowBoardView;
  selected: DiagramSelection | null;
  onEdit: (id: string) => void;
  onShowItems: (key: DiagramSelection) => void;
  /** Thêm bước ngay sau bước thứ `index` (chỉ khi bật cờ + sửa được). */
  onAdd?: (index: number) => void;
}

export function WorkflowDiagram({ board, selected, onEdit, onShowItems, onAdd }: WorkflowDiagramProps) {
  const list = board.steps.list;
  const codeAt = list.findIndex((e) => e.kind === undefined && e.id === "code");
  const mergeAt = list.findIndex((e) => e.kind === undefined && e.id === "merge");
  const adding = board.flexUi && board.canEdit && onAdd !== undefined;
  return (
    <div className="rounded-xl border border-slate-200 bg-white">
      <div className="overflow-x-auto px-4 pb-3 pt-3">
        <SegmentLabels count={list.length} codeAt={codeAt} mergeAt={mergeAt} />
        <ol className="flex min-w-max items-stretch gap-0" aria-label="Các bước agent làm">
          {list.map((step, i) => (
            <Fragment key={step.id}>
              {i > 0 && <Arrow dimmed={!step.enabled} addHere={adding && canInsertAfter(board.steps, i - 1) ? () => onAdd?.(i - 1) : undefined} />}
              <StepCard
                index={i}
                step={step}
                doer={stepDoerText(step, board.doers.names)}
                unavailable={[step.doer?.botId, step.doer?.personId].some((id) => !!id && board.doers.unavailable.includes(id))}
                live={board.live[step.id] ?? EMPTY_LIVE}
                canEdit={board.canEdit}
                listOpen={selected === step.id}
                onEdit={() => onEdit(step.id)}
                onShowItems={() => onShowItems(step.id)}
              />
            </Fragment>
          ))}
          <Arrow dimmed={false} addHere={adding && canInsertAfter(board.steps, list.length - 1) ? () => onAdd?.(list.length - 1) : undefined} />
          <li className="flex w-24 shrink-0 flex-col items-center justify-center rounded-lg border border-emerald-200 bg-emerald-50/60 px-2 text-center">
            <span className="text-[13px] font-semibold text-emerald-800">Xong</span>
            <span className="text-[11px] text-emerald-700">việc đóng lại</span>
          </li>
        </ol>
        <ReturnRail count={list.length} codeAt={codeAt} mergeAt={mergeAt} />
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-slate-100 px-4 py-2.5 text-[12px] text-slate-600">
        <button
          type="button"
          onClick={() => onShowItems(NEEDS_HUMAN_SELECTION)}
          aria-pressed={selected === NEEDS_HUMAN_SELECTION}
          className={cn(
            "inline-flex items-center gap-1.5 rounded-md border px-2 py-1 font-medium transition-colors",
            FOCUS,
            board.needsHuman.count > 0 ? "border-red-200 bg-red-50 text-red-700 hover:bg-red-100" : "border-slate-200 text-slate-600 hover:bg-slate-50",
          )}
        >
          <span aria-hidden className={cn("size-1.5 rounded-full", board.needsHuman.count > 0 ? "bg-red-500" : "bg-slate-300")} />
          Cần người: <span className="tabular-nums">{board.needsHuman.count}</span> việc
        </button>
        <span>Bước nào agent bị kẹt cũng chuyển sang “Cần người” — người bình luận gỡ vướng thì agent làm tiếp.</span>
      </div>
    </div>
  );
}

/** Chữ nhỏ đầu 3 khúc: Chuẩn bị (Viết yêu cầu, Code) · Kiểm & duyệt · Sau khi gộp (Gộp code + bước người sau gộp). */
function SegmentLabels({ count, codeAt, mergeAt }: { count: number; codeAt: number; mergeAt: number }) {
  const segments = [
    { label: "Chuẩn bị", from: 0, to: codeAt },
    { label: "Kiểm & duyệt", from: codeAt + 1, to: mergeAt - 1 },
    { label: "Sau khi gộp", from: mergeAt, to: count - 1 },
  ].filter((s) => s.to >= s.from);
  return (
    <div className="relative mb-1.5 h-4" style={{ width: `${count * SLOT_REM + 6}rem` }} aria-hidden>
      {segments.map((s) => (
        <span
          key={s.label}
          className="absolute top-0 text-[10px] font-semibold uppercase tracking-wider text-slate-400"
          style={{ left: `${s.from * SLOT_REM}rem` }}
        >
          {s.label}
        </span>
      ))}
    </div>
  );
}

function Arrow({ dimmed, addHere }: { dimmed: boolean; addHere?: () => void }) {
  return (
    <li className="flex w-6 shrink-0 flex-col items-center justify-center gap-1">
      <svg aria-hidden width="18" height="12" viewBox="0 0 18 12" className={dimmed ? "text-slate-300" : "text-slate-400"}>
        <path d="M0 6h15m-4-4 4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      {addHere && (
        <button
          type="button"
          onClick={addHere}
          title="Thêm bước ở đây"
          aria-label="Thêm bước ở đây"
          className={cn("flex size-5 items-center justify-center rounded-full border border-blue-200 bg-white text-[13px] font-semibold leading-none text-blue-700 hover:bg-blue-50", FOCUS)}
        >
          +
        </button>
      )}
    </li>
  );
}

/** Dải dưới khúc Kiểm & duyệt: từ giữa thẻ "Code" tới giữa thẻ cuối trước "Gộp code" — chưa đạt thì trả về Dev. */
function ReturnRail({ count, codeAt, mergeAt }: { count: number; codeAt: number; mergeAt: number }) {
  const left = codeAt * SLOT_REM + 5.5;
  const width = Math.max(mergeAt - 1 - codeAt, 1) * SLOT_REM;
  return (
    <div className="relative mt-2 h-7" style={{ width: `${count * SLOT_REM + 6}rem` }} aria-label="Chưa đạt thì trả về Dev">
      <div className="absolute top-0 h-3.5 rounded-b-lg border-x border-b border-dashed border-amber-400" style={{ left: `${left}rem`, width: `${width}rem` }} />
      <span className="absolute top-2.5 rounded bg-white px-1.5 text-[11px] font-medium text-amber-700" style={{ left: `${left + 8}rem` }}>
        ↩ Các bước kiểm, người duyệt chưa đạt → trả về Dev sửa
      </span>
    </div>
  );
}

interface StepCardProps {
  index: number;
  step: WorkflowStepEntry;
  doer: string;
  /** Bot / người được chọn đã tắt / khoá → cảnh báo đỏ. */
  unavailable: boolean;
  live: WorkflowStepLive;
  canEdit: boolean;
  listOpen: boolean;
  onEdit: () => void;
  onShowItems: () => void;
}

function StepCard({ index, step, doer, unavailable, live, canEdit, listOpen, onEdit, onShowItems }: StepCardProps) {
  const title = stepTitleOf(step);
  const on = step.enabled;
  return (
    <li
      className={cn(
        "flex w-44 shrink-0 flex-col rounded-lg border transition-shadow",
        on ? "border-slate-200 bg-white hover:shadow-sm" : "border-dashed border-slate-300 bg-slate-50",
        step.kind !== undefined && on && "border-blue-200",
      )}
    >
      <button
        type="button"
        onClick={onEdit}
        className={cn("flex flex-1 flex-col items-start gap-1 rounded-t-lg px-3 pb-2 pt-2.5 text-left", FOCUS)}
        aria-label={`${canEdit ? "Sửa" : "Xem"} bước ${title}`}
      >
        <span className="flex w-full items-center justify-between gap-2">
          <span className={cn("text-[11px] font-semibold tabular-nums", on ? "text-slate-400" : "text-slate-400/80")}>
            Bước {index + 1}
            {step.kind !== undefined && <span className="ml-1 font-medium text-blue-600">· tự thêm</span>}
          </span>
          <StatusChip step={step} />
        </span>
        <span className={cn("text-[14px] font-semibold leading-snug", on ? "text-slate-900" : "text-slate-500 line-through decoration-slate-300")}>
          {title}
        </span>
        <span className={cn("text-[12px]", unavailable ? "font-medium text-red-600" : "text-slate-500")}>
          {doer}
          {unavailable && " (đã khoá / đang tắt)"}
        </span>
        {step.instructions && <span className="text-[11px] font-medium text-blue-700">Có hướng dẫn riêng</span>}
      </button>
      <div className="flex items-center justify-between gap-2 border-t border-slate-100 px-3 py-1.5">
        <button
          type="button"
          onClick={onShowItems}
          aria-pressed={listOpen}
          disabled={live.count === 0}
          className={cn(
            "rounded text-[12px] font-semibold tabular-nums",
            FOCUS,
            live.count > 0 ? "text-blue-700 hover:underline" : "cursor-default text-slate-400",
            listOpen && "underline",
          )}
        >
          {live.count} việc
        </button>
        <span className="text-[11px] tabular-nums text-slate-500" title={live.samples > 0 ? `Trung bình ${live.samples} lượt trong 30 ngày` : undefined}>
          {live.avgMs !== null ? `TB ${durationLabel(live.avgMs)}` : "—"}
        </span>
      </div>
      {live.agents.length > 0 && (
        <p className="truncate border-t border-slate-100 px-3 py-1 text-[11px] text-emerald-700" title={live.agents.join(", ")}>
          ● {live.agents.join(", ")}
        </p>
      )}
    </li>
  );
}

function StatusChip({ step }: { step: WorkflowStepEntry }) {
  const text = stepStatusText(step);
  const tone = !step.enabled
    ? "border-slate-200 bg-white text-slate-500"
    : step.mode === "on"
      ? "border-blue-200 bg-blue-50 text-blue-700"
      : step.mode === "po"
        ? "border-slate-200 bg-slate-50 text-slate-600"
        : "border-emerald-200 bg-emerald-50 text-emerald-700";
  return <span className={cn("whitespace-nowrap rounded-full border px-1.5 py-px text-[10px] font-semibold", tone)}>{text}</span>;
}
