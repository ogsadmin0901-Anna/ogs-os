"use client";

import { useState, type KeyboardEvent } from "react";
import { toast } from "sonner";
import { Flag, Loader2, Pencil, Plus } from "lucide-react";
import { setSprintProductGoal } from "@/actions/sprints";
import { rangeLabel } from "@/lib/calendar-periods";
import { SPRINT_PRODUCT_GOAL_MAX_LENGTH } from "@/lib/sprint-product-goals";
import { toastActionError } from "@/lib/toast-helpers";
import type { ProductWeekSprintGoal } from "@/lib/product-week/types";

// Đầu tab "Theo sản phẩm" (owner 2026-10-28: "goal của từng sản phẩm sẽ mang qua tab theo sản phẩm … hiện theo tuần đó"):
// goal sprint của SẢN PHẨM đang xem, mọi sprint có ngày trùng tuần (vd sprint 2 tuần, hoặc 2 space cùng làm sản phẩm).
// Sửa / thêm ngay tại chỗ (owner 2026-11-03: "cho edit luôn cho tiện") — người có quyền quản lý sprint của space đó;
// cũng sửa được ở Backlog → Edit Sprint → "Goal theo sản phẩm". Không phụ thuộc lọc người — goal là của sản phẩm.

const STATUS_META: Record<string, { label: string; className: string }> = {
  ACTIVE: { label: "Đang chạy", className: "border-blue-200 bg-blue-50 text-blue-700" },
  PLANNING: { label: "Sắp tới", className: "border-slate-200 bg-slate-50 text-slate-600" },
  COMPLETED: { label: "Đã xong", className: "border-emerald-200 bg-emerald-50 text-emerald-700" },
};

const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50";

interface Props {
  goals: readonly ProductWeekSprintGoal[];
  productId: string;
  productName: string;
}

export function ProductWeekSprintGoals({ goals, productId, productName }: Props) {
  // Goal vừa lưu (sprintId → goal, "" = đã bỏ) — hiện ngay, không chờ tải lại tuần.
  const [saved, setSaved] = useState<Record<string, string>>({});
  const rows = goals
    .map((g) => ({ ...g, goal: saved[g.sprintId] ?? g.goal }))
    // Sprint chưa có goal chỉ hiện cho người thêm được.
    .filter((g) => g.goal || g.canEdit);

  return (
    <section aria-labelledby="product-week-sprint-goals-heading" className="rounded-lg border border-slate-200 bg-white p-3" data-product-sprint-goals>
      <div className="mb-2 flex items-center gap-2">
        <Flag size={15} aria-hidden className="text-blue-600" />
        <h3 id="product-week-sprint-goals-heading" className="min-w-0 truncate text-[13px] font-semibold text-slate-800">
          Goal sprint <span className="font-normal text-slate-500">của {productName}</span>
        </h3>
      </div>
      {rows.length === 0 ? (
        <p className="text-[12px] text-slate-500" data-product-sprint-goals-empty>
          Tuần này chưa có sprint nào đặt goal cho sản phẩm. Thêm ở Backlog → Edit Sprint → Goal theo sản phẩm.
        </p>
      ) : (
        <ul className={`grid gap-3 ${rows.length > 1 ? "md:grid-cols-2" : ""}`}>
          {rows.map((g) => (
            <SprintGoalItem
              key={g.sprintId}
              goal={g}
              productId={productId}
              onSaved={(value) => setSaved((prev) => ({ ...prev, [g.sprintId]: value }))}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

interface ItemProps {
  goal: ProductWeekSprintGoal;
  productId: string;
  onSaved: (goal: string) => void;
}

function SprintGoalItem({ goal: g, productId, onSaved }: ItemProps) {
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const status = STATUS_META[g.status] ?? STATUS_META.PLANNING;
  const editing = draft !== null;

  async function save() {
    if (draft === null) return;
    if (draft.trim() === g.goal.trim()) {
      setDraft(null);
      return;
    }
    setSaving(true);
    try {
      const result = await setSprintProductGoal({ sprintId: g.sprintId, productId, goal: draft });
      onSaved(result.goal ?? "");
      toast.success(result.goal ? `Đã lưu goal ${g.sprintName}` : `Đã bỏ goal ${g.sprintName}`);
      setDraft(null);
    } catch (err) {
      toastActionError(err, "Không lưu được goal");
    } finally {
      setSaving(false);
    }
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      if (!saving) setDraft(null);
    } else if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      void save();
    }
  }

  return (
    <li className="group min-w-0" data-product-sprint-goal={g.sprintId}>
      <p className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[12px]">
        <span className="font-semibold text-slate-800">{g.sprintName}</span>
        <span className="text-slate-500">· {g.spaceName} · {rangeLabel(g.startDate, g.endDate)}</span>
        <span className={`rounded-full border px-1.5 text-[11px] font-medium leading-[18px] ${status.className}`}>{status.label}</span>
        {g.canEdit && !editing && g.goal && (
          <button
            type="button"
            onClick={() => setDraft(g.goal)}
            aria-label={`Sửa goal ${g.sprintName}`}
            className={`ml-auto inline-flex h-7 items-center gap-1 rounded-md px-2 text-[12px] font-medium text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800 active:bg-slate-200 ${FOCUS}`}
          >
            <Pencil size={12} aria-hidden />
            Sửa
          </button>
        )}
      </p>
      {editing ? (
        <div className="mt-1.5">
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={onKeyDown}
            autoFocus
            rows={Math.min(8, Math.max(3, draft.split("\n").length + 1))}
            maxLength={SPRINT_PRODUCT_GOAL_MAX_LENGTH}
            disabled={saving}
            aria-label={`Goal ${g.sprintName} cho sản phẩm`}
            placeholder={"- Mục tiêu 1\n- Mục tiêu 2"}
            className="w-full resize-y rounded-md border border-slate-300 bg-white px-2.5 py-2 text-[13px] leading-relaxed text-slate-800 shadow-sm placeholder:text-slate-400 focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-500/30 disabled:bg-slate-50"
          />
          <div className="mt-1.5 flex items-center gap-2">
            <button
              type="button"
              onClick={() => void save()}
              disabled={saving}
              className={`inline-flex h-8 items-center gap-1.5 rounded-md bg-blue-600 px-3 text-[12px] font-semibold text-white transition-colors hover:bg-blue-700 active:bg-blue-800 disabled:opacity-70 ${FOCUS}`}
            >
              {saving && <Loader2 size={12} aria-hidden className="animate-spin motion-reduce:animate-none" />}
              Lưu
            </button>
            <button
              type="button"
              onClick={() => setDraft(null)}
              disabled={saving}
              className={`h-8 rounded-md px-3 text-[12px] font-medium text-slate-600 transition-colors hover:bg-slate-100 active:bg-slate-200 ${FOCUS}`}
            >
              Huỷ
            </button>
            <span className="ml-auto hidden text-[11px] text-slate-400 sm:inline">Ctrl/⌘ + Enter để lưu · Esc để huỷ · để trống = bỏ goal</span>
          </div>
        </div>
      ) : g.goal ? (
        <p className="mt-1 whitespace-pre-line break-words text-[13px] leading-relaxed text-slate-700 [overflow-wrap:anywhere]">{g.goal}</p>
      ) : (
        <button
          type="button"
          onClick={() => setDraft("")}
          className={`mt-1 inline-flex h-8 items-center gap-1.5 rounded-md border border-dashed border-slate-300 px-2.5 text-[12px] font-medium text-slate-500 transition-colors hover:border-blue-300 hover:bg-blue-50/50 hover:text-blue-700 active:bg-blue-50 ${FOCUS}`}
        >
          <Plus size={13} aria-hidden />
          Thêm goal cho sprint này
        </button>
      )}
    </li>
  );
}
