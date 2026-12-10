"use client";

import { useId, useState } from "react";
import { ChevronRight } from "lucide-react";
import type { Ymd } from "@/lib/calendar-time";
import { droppedEpicCounts } from "@/lib/projects/plan-list-filter";
import type { ProjectDetail, ProjectEpicGroup, ProjectTask } from "@/lib/projects/types";
import { cn } from "@/lib/utils";
import { FOCUS, KeyChip } from "../project-ui";
import { PlanItemActions, PlanItemChips } from "./plan-review-controls";
import { TaskRow } from "./task-row";
import { useTranslations } from "next-intl";
import type { Translate } from "@/i18n/translate";

// Mục "Đã bỏ" cuối danh sách Kế hoạch: Epic / việc PO đề xuất mà người duyệt đã "Bỏ" — không xoá, không đổi tên; mở ra xem lại và
// "Khôi phục" (về chờ duyệt). Thu gọn mặc định. Epic đã bỏ chỉ dừng việc PO đề xuất chưa làm: việc người tạo / việc đang làm của nó vẫn
// hiện ở danh sách phía trên (filterPlanGroups) — dòng Epic ở đây ghi rõ bao nhiêu việc không chạy, bao nhiêu vẫn chạy.

function droppedEpicNote(tr: Translate, g: ProjectEpicGroup): string {
  const { stopped, running } = droppedEpicCounts(g);
  return tr("epicViecKhongChay", { stopped, value: running > 0 ? tr("viecVanChayODanh", { running }) : "" });
}

export function DroppedSection({
  detail,
  epics,
  tasks,
  today,
}: {
  detail: ProjectDetail;
  epics: readonly ProjectEpicGroup[];
  tasks: readonly ProjectTask[];
  today: Ymd;
}) {
  const tr = useTranslations("components.projects.plan.droppedSection");
  const [open, setOpen] = useState(false);
  const listId = useId();
  const count = epics.length + tasks.length;
  if (count === 0) return null;
  return (
    <section data-plan-dropped aria-label={tr("daBo")} className="rounded-xl border border-dashed border-slate-300">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen((v) => !v)}
        className={cn("flex w-full items-center gap-2 rounded-xl px-4 py-2.5 text-left text-[13px] font-medium text-slate-600 hover:bg-slate-50", FOCUS)}
      >
        <ChevronRight size={14} aria-hidden className={cn("transition-transform duration-150 motion-reduce:transition-none", open && "rotate-90")} />
        {tr("daBo")}
        <span className="tabular-nums text-slate-500">({count})</span>
      </button>
      {open && (
        <ul id={listId} className="divide-y divide-slate-100 border-t border-slate-100">
          {epics.map((g) => (
            <li key={g.id} data-dropped-epic={g.id} className="flex flex-wrap items-center gap-2 px-4 py-2.5">
              <span className="min-w-0 truncate text-[14px] font-semibold text-slate-600">{g.label}</span>
              <KeyChip value={g.key} />
              <PlanItemChips state={g.planState} note={g.planNote} />
              <span className="text-[12px] text-slate-500">{droppedEpicNote(tr, g)}</span>
              <span className="ml-auto">
                <PlanItemActions item={{ id: g.id, label: g.key, state: g.planState, started: false, isEpic: true }} />
              </span>
            </li>
          ))}
          {tasks.map((t) => (
            <TaskRow key={t.id} task={t} spaceId={detail.spaceId} people={detail.assignees} repoOptions={detail.repoOptions} today={today} />
          ))}
        </ul>
      )}
    </section>
  );
}
