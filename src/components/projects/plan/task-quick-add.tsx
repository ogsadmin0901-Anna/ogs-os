"use client";

import { useContext, useRef, useState } from "react";
import { Plus } from "lucide-react";
import { addProjectTask } from "@/actions/projects";
import { CustomSelect } from "@/components/custom-select";
import { WorkItemTypeIcon } from "@/components/spaces/work-item-type-icon";
import { defaultTaskTypeId } from "@/lib/projects/model";
import type { ProjectDetail, ProjectEpicGroup } from "@/lib/projects/types";
import { TaskEditedContext } from "./task-row";
import { cn } from "@/lib/utils";
import { WORK_ITEM_TITLE_MAX } from "@/lib/work-item-title";
import { QuickCreateExtraSection } from "@/components/quick-create/quick-create-extra-fields";
import { EMPTY_QUICK_CREATE_EXTRA, quickCreateExtraBlocked, quickCreateExtraInput, type QuickCreateExtra } from "@/lib/quick-create-extra";
import { EMPTY_RECURRENCE, recurrenceDraftBlocked, recurrenceInputOf, type RecurrenceDraft } from "@/components/quick-create/quick-create-recurrence-fields";
import { QuickRecurrenceChip } from "@/components/quick-create/quick-recurrence-picker";
import { NO_VALUE, PersonSelect } from "../project-fields";
import { FOCUS, INPUT, SECONDARY_BUTTON, SUBMIT_BUTTON } from "../project-ui";
import { useProjectAction } from "../use-project-action";
import { useTranslations } from "next-intl";
import { StudioLegacySwitch, TaskCreateStudio } from "@/components/create-studio/task-create-studio";

// Dòng "Thêm việc" cuối mỗi epic: tên, loại, người làm, hạn (+ mục "Thêm thông tin" như hộp Tạo nhanh — OGS-84) → việc mới là con của epic này, gắn sản phẩm của dự án. Dùng ở trang
// dự án và ở dòng dự án đang mở trên danh sách Projects (TaskEditedContext → nạp lại việc của dòng).
// OGS-335: nút "Lặp lại" cạnh ô Hạn (cùng nút của Quick Add) — có lặp mà chưa chọn hạn → máy chủ đặt hạn hôm nay 17:00.
// OGS-369: "Thêm việc" mở form Tạo việc chung (tự điền khách / nhãn / dự án / dịch vụ theo dự án, việc vào đúng nhóm việc này); cờ
// createStudio.task tắt → dòng nhập cũ bên dưới.

/** Đủ để thêm việc: id dự án, loại việc chọn được, người giao được. */
export type QuickAddSource = Pick<ProjectDetail, "id" | "taskTypes" | "members">;

/** `defaultOpen`: mở sẵn ô nhập (vd vừa tạo nhóm việc đầu tiên ở danh sách Dự án — OGS-274). */
export function TaskQuickAdd({ detail, group, defaultOpen = false }: { detail: QuickAddSource; group: ProjectEpicGroup; defaultOpen?: boolean }) {
  const tr = useTranslations("components.projects.plan.taskQuickAdd");
  const types = detail.taskTypes;
  const onAdded = useContext(TaskEditedContext);
  const titleRef = useRef<HTMLInputElement>(null);
  const { busy, run } = useProjectAction();
  const [studio, setStudio] = useState(defaultOpen);
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [typeId, setTypeId] = useState(() => defaultTaskTypeId(types) ?? NO_VALUE);
  const [assigneeId, setAssigneeId] = useState(NO_VALUE);
  const [deadline, setDeadline] = useState("");
  const [extra, setExtra] = useState<QuickCreateExtra>(EMPTY_QUICK_CREATE_EXTRA);
  const [recurrence, setRecurrence] = useState<RecurrenceDraft>(EMPTY_RECURRENCE);
  const blocked = quickCreateExtraBlocked(extra) || recurrenceDraftBlocked(recurrence);

  if (!open) {
    return (
      <>
      <button
        type="button"
        data-task-add-open
        onClick={() => setStudio(true)}
        className={cn(
          "flex w-full items-center gap-1.5 border-t border-slate-100 px-4 py-2.5 text-left text-[13px] font-medium text-blue-700 hover:bg-blue-50/60",
          FOCUS,
          "focus-visible:ring-offset-0 focus-visible:ring-inset",
        )}
      >
        <Plus size={14} aria-hidden />
        {tr("themViec")}
      </button>
      {studio && (
        <TaskCreateStudio
          context={{ source: "project", projectId: detail.id, epicId: group.id, placeLabel: group.label }}
          projectId={detail.id}
          notify
          onClose={() => setStudio(false)}
          onCreated={() => onAdded()}
          legacy={() => <StudioLegacySwitch run={() => { setOpen(true); setStudio(false); }} />}
        />
      )}
      </>
    );
  }

  const add = async () => {
    const name = title.trim();
    if (!name || busy || blocked) return;
    const recurrenceInput = recurrenceInputOf(recurrence);
    const ok = await run(
      () =>
        addProjectTask({
          projectId: detail.id,
          epicId: group.id,
          title: name,
          typeId: typeId || null,
          assigneeId: assigneeId || null,
          deadline: deadline || null,
          // Dòng đã có ô Hạn riêng → mục Thêm thông tin ẩn ô Hạn.
          ...quickCreateExtraInput(extra, { withDeadline: false }),
          ...(recurrenceInput ? { recurrence: recurrenceInput, remindBefore: recurrence.remindBefore } : {}),
        }),
      { ok: tr("daThemViec"), fail: tr("khongThemDuocViec") },
    );
    if (ok) {
      onAdded();
      // Giữ loại / người làm / hạn để thêm liền nhiều việc giống nhau; thông tin thêm (link, người duyệt…) là của từng việc → xoá.
      setTitle("");
      setExtra(EMPTY_QUICK_CREATE_EXTRA);
      setRecurrence(EMPTY_RECURRENCE);
      titleRef.current?.focus();
    }
  };

  return (
    <form
      data-task-add
      aria-label={tr("themViecVaoEpic", { label: group.label })}
      className="flex flex-wrap items-center gap-2 border-t border-slate-100 bg-slate-50/70 px-4 py-2.5"
      onSubmit={(e) => {
        e.preventDefault();
        void add();
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape" && !e.defaultPrevented && !busy) {
          e.preventDefault();
          setOpen(false);
        }
      }}
    >
      <input
        ref={titleRef}
        autoFocus
        aria-label={tr("tenViec")}
        maxLength={WORK_ITEM_TITLE_MAX}
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        placeholder={tr("tenViecVDDatIn")}
        className={cn(INPUT, "basis-full sm:min-w-[220px] sm:flex-1 sm:basis-auto")}
      />
      {types.length > 1 && (
        <div className="w-[calc(50%-4px)] sm:w-36">
          <CustomSelect
            size="sm"
            aria-label={tr("loaiViec")}
            value={typeId}
            onChange={setTypeId}
            options={types.map((t) => ({ value: t.id, label: t.name, leading: <WorkItemTypeIcon type={t} size={14} /> }))}
          />
        </div>
      )}
      <div className="w-[calc(50%-4px)] sm:w-44">
        <PersonSelect aria-label={tr("nguoiLam")} members={detail.members} value={assigneeId} onChange={setAssigneeId} />
      </div>
      <input
        type="date"
        aria-label={tr("hanChot")}
        value={deadline}
        onChange={(e) => setDeadline(e.target.value)}
        className={cn(INPUT, "w-[calc(50%-4px)] tabular-nums sm:w-36")}
      />
      <QuickRecurrenceChip
        value={recurrence}
        onChange={setRecurrence}
        disabled={busy}
        className="inline-flex h-9 max-w-[200px] shrink-0 items-center gap-1.5 rounded-md border px-2.5 text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 disabled:cursor-not-allowed disabled:opacity-60"
        idleClassName="border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
        activeClassName="border-blue-200 bg-blue-50 text-blue-800 hover:bg-blue-100"
      />
      <div className="ml-auto flex gap-2">
        <button type="button" onClick={() => setOpen(false)} disabled={busy} className={cn(SECONDARY_BUTTON, "h-8 px-3")}>
          {tr("huy")}
        </button>
        <button type="submit" disabled={busy || !title.trim() || blocked} className={cn(SUBMIT_BUTTON, "h-8 px-3.5")}>
          {busy ? tr("dangThem") : tr("them")}
        </button>
      </div>
      <QuickCreateExtraSection className="basis-full" value={extra} onChange={setExtra} members={detail.members} disabled={busy} hideDeadline />
    </form>
  );
}
