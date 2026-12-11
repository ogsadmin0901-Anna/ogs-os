"use client";

import { createContext, useContext, useId, useState } from "react";
import { CalendarDays, ChevronDown, ChevronRight, CircleCheck, Circle, CircleDot } from "lucide-react";
import { CustomSelect } from "@/components/custom-select";
import { WorkItemTypeIcon } from "@/components/spaces/work-item-type-icon";
import { RiskFlagBadge } from "@/components/spaces/risk-flag-badge";
import type { Ymd } from "@/lib/calendar-time";
import { formatYmd } from "@/lib/projects/format";
import { progressPct } from "@/lib/projects/model";
import { LIB_FORMAT_NS, taskTypeText } from "@/components/i18n/lib-format";
import type { RepoRef } from "@/lib/projects/plan-repos";
import type { ProjectPerson, ProjectSubtask, ProjectTask } from "@/lib/projects/types";
import { cn } from "@/lib/utils";
import { TaskAssigneePicker } from "../tasks/task-assignee-picker";
import { TaskDeadlineEditor } from "../tasks/task-deadline-editor";
import { assignEdit, deadlineEdit, statusEdit, type TaskEdit } from "../tasks/task-edits";
import { TaskTitleLink } from "../tasks/task-panel";
import { FOCUS, isOverdue, isTaskStatus, ProgressBar, TASK_STATUS_DOT, TASK_STATUSES, taskStatusLabel, taskStatusTone, workItemHref } from "../project-ui";
import { useProjectAction } from "../use-project-action";
import { PlanItemActions, PlanItemChips, PlanSelectBox } from "./plan-review-controls";
import { TaskRepos } from "./task-repos";
import { BlockedReasonDialog } from "@/components/spaces/task-fields/blocked-reason-dialog";
import { TaskCode } from "@/components/spaces/task-fields/task-code";
import { useTranslations } from "next-intl";
import { useAppLocale } from "@/components/i18n/use-format";

// 1 việc trong nhóm: loại (US / Task…), mã, tên (bấm → side panel chi tiết), tiến độ việc con "x/y" (bấm để mở danh sách việc
// con — owner 2026-11-05: "list US, task ra hết để xem process"), người làm + hạn (quá hạn tô đỏ) + trạng thái sửa ngay trên
// dòng. Không có quyền sửa việc (task.canEdit) → chỉ hiện chữ. Việc con chỉ xem ở đây — sửa trong side panel. Dưới dòng: repo của việc
// (TaskRepos — chip + "Chưa chọn repo" cho việc giao Agent, người duyệt chọn / sửa tại chỗ). Việc PO đề xuất: chip "PO đề xuất" + trạng
// thái duyệt; người duyệt có ô tick + Duyệt · Góp ý · Bỏ (plan-review-controls.tsx).

/** "Hiện việc con" của cả danh sách (nút trên thanh công cụ Kế hoạch); từng dòng vẫn mở / đóng riêng được. */
export const SubtasksOpenContext = createContext(false);

/**
 * Gọi sau mỗi lần sửa được PIC / hạn / trạng thái trên dòng — danh sách Projects dùng để nạp lại việc của dòng dự án đang mở
 * (trang dự án tự cập nhật qua router.refresh, không cần).
 */
export const TaskEditedContext = createContext<() => void>(() => {});

/** Lưu 1 thay đổi trên dòng (báo + tải lại trang dự án). Trả true khi lưu được. */
function useTaskEdit(): (edit: TaskEdit) => Promise<boolean> {
  const { run } = useProjectAction();
  const onEdited = useContext(TaskEditedContext);
  return async (edit: TaskEdit) => {
    const ok = await run(edit.run, edit);
    if (ok) onEdited();
    return ok;
  };
}

function TaskStatusControl({ task, onSave }: { task: ProjectTask; onSave: (edit: TaskEdit) => Promise<boolean> }) {
  const tWorkStatus = useTranslations("common.workStatus");
  const tTaskEdits = useTranslations("components.projects.tasks.taskEdits");
  const t = useTranslations("components.projects.plan.taskRow");
  const [status, setStatus] = useState(task.status);
  const [busy, setBusy] = useState(false);
  // Bị chặn (OGS-35) → hỏi lý do trước khi lưu.
  const [askBlocked, setAskBlocked] = useState(false);
  const pill = (
    <span
      className={cn(
        "inline-flex h-6 w-[96px] items-center justify-center gap-1 whitespace-nowrap rounded-full border px-2 text-[11px] font-semibold",
        taskStatusTone(status),
      )}
    >
      {taskStatusLabel(tWorkStatus, status)}
      {task.canEdit && <ChevronDown size={12} aria-hidden className="opacity-70" />}
    </span>
  );
  if (!task.canEdit) return pill;
  const change = async (value: string, blockedReason?: string) => {
    if (value === status || !isTaskStatus(value)) return;
    if (value === "BLOCKED" && blockedReason === undefined) { setAskBlocked(true); return; }
    setStatus(value);
    setBusy(true);
    const ok = await onSave(statusEdit(tTaskEdits, tWorkStatus, task.id, value, blockedReason));
    setBusy(false);
    if (!ok) setStatus(task.status);
  };
  return (
    <>
    <BlockedReasonDialog open={askBlocked} onCancel={() => setAskBlocked(false)}
      onConfirm={(reason) => { setAskBlocked(false); void change("BLOCKED", reason); }} />
    <CustomSelect
      value={status}
      onChange={(v) => void change(v)}
      disabled={busy}
      aria-label={t("trangThai", { title: task.title, value: taskStatusLabel(tWorkStatus, status) })}
      menuMinWidth={150}
      options={TASK_STATUSES.map((s) => ({ value: s, label: taskStatusLabel(tWorkStatus, s), leading: <span className={cn("h-2 w-2 shrink-0 rounded-full", TASK_STATUS_DOT[s])} /> }))}
      triggerClassName={cn("inline-flex rounded-md", FOCUS)}
      triggerContent={pill}
    />
    </>
  );
}

function Deadline({ deadline, overdue, today }: { deadline: Ymd | null; overdue: boolean; today: Ymd }) {
  const locale = useAppLocale();
  const t = useTranslations("components.projects.plan.taskRow");
  if (!deadline) return <span className="whitespace-nowrap text-[12px] text-slate-500">{t("chuaCoHan")}</span>;
  return (
    <span
      data-task-deadline={overdue ? "overdue" : "ok"}
      title={overdue ? t("quaHan") : t("hanChot")}
      className={cn("inline-flex items-center gap-1 whitespace-nowrap text-[12px] tabular-nums", overdue ? "font-semibold text-rose-700" : "text-slate-600")}
    >
      <CalendarDays size={13} aria-hidden />
      {formatYmd(deadline, deadline.slice(0, 4) !== today.slice(0, 4), locale)}
      {overdue && <span className="sr-only">{t("quaHan2")}</span>}
    </span>
  );
}

function TypeTag({ task }: { task: ProjectTask }) {
  const tLib = useTranslations(LIB_FORMAT_NS);
  return (
    <span className="inline-flex shrink-0 items-center gap-1">
      <WorkItemTypeIcon type={task.type} />
      <span className="inline-flex h-5 min-w-[38px] shrink-0 items-center justify-center rounded bg-slate-100 px-1.5 text-[11px] font-semibold text-slate-600">
        {taskTypeText(tLib, task.type?.name)}
      </span>
    </span>
  );
}

function SubtaskToggle({ task, open, controls, onToggle }: { task: ProjectTask; open: boolean; controls: string; onToggle: () => void }) {
  const t = useTranslations("components.projects.plan.taskRow");
  const total = task.subtasks.length;
  const done = task.subtasks.filter((s) => s.status === "DONE").length;
  const pct = progressPct(done, total);
  return (
    <button
      type="button"
      data-subtask-toggle
      aria-expanded={open}
      aria-controls={controls}
      aria-label={t("viecConCuaXong", { value: open ? t("an") : t("hien"), total, title: task.title, done })}
      onClick={onToggle}
      className={cn("inline-flex h-6 shrink-0 items-center gap-1.5 rounded-md px-1.5 text-[12px] tabular-nums text-slate-600 transition-colors hover:bg-slate-100", FOCUS)}
    >
      <ChevronRight size={13} aria-hidden className={cn("transition-transform duration-150 motion-reduce:transition-none", open && "rotate-90")} />
      <span>
        <span className="font-semibold text-slate-900">{done}</span>/{total}
      </span>
      <span aria-hidden className="block w-10">
        <ProgressBar pct={pct} tone="goal" label="" className="h-1" />
      </span>
    </button>
  );
}

function SubtaskIcon({ status }: { status: string }) {
  if (status === "DONE") return <CircleCheck size={14} aria-hidden className="shrink-0 text-emerald-600" />;
  if (status === "TODO") return <Circle size={14} aria-hidden className="shrink-0 text-slate-400" />;
  return <CircleDot size={14} aria-hidden className="shrink-0 text-blue-600" />;
}

function SubtaskList({ id, subtasks, today }: { id: string; subtasks: readonly ProjectSubtask[]; today: Ymd }) {
  const locale = useAppLocale();
  const tWorkStatus = useTranslations("common.workStatus");
  return (
    <ul id={id} data-subtask-list className="mt-1.5 space-y-0.5 border-l-2 border-slate-100 pl-3 sm:ml-[68px]">
      {subtasks.map((s) => {
        const done = s.status === "DONE";
        return (
          <li key={s.id} data-subtask-row={s.id} className="flex min-w-0 items-center gap-2 py-0.5 text-[13px]">
            <SubtaskIcon status={s.status} />
            <span className="sr-only">{taskStatusLabel(tWorkStatus, s.status)}:</span>
            {s.key && <span className="shrink-0 font-mono text-[11px] text-slate-500">{s.key}</span>}
            <span className={cn("min-w-0 flex-1 truncate", done ? "text-slate-500 line-through" : "text-slate-700")} title={s.title}>
              {s.title}
            </span>
            {s.assignee && <span className="hidden max-w-[140px] shrink-0 truncate text-[12px] text-slate-500 sm:inline">{s.assignee.name}</span>}
            {s.deadline && (
              <span className={cn("shrink-0 text-[12px] tabular-nums", !done && s.deadline < today ? "font-semibold text-rose-700" : "text-slate-500")}>
                {formatYmd(s.deadline, s.deadline.slice(0, 4) !== today.slice(0, 4), locale)}
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function TaskRow({
  task,
  spaceId,
  people,
  repoOptions,
  today,
  parentPlanState = null,
}: {
  task: ProjectTask;
  spaceId: string;
  /** Người giao được việc (thành viên space). */
  people: readonly ProjectPerson[];
  /** Repo đang dùng chọn được cho việc ([] = chưa có repo nào → ẩn dòng repo). */
  repoOptions: readonly RepoRef[];
  today: Ymd;
  /** plan_state của Epic chứa việc — Duyệt việc khi Epic còn chờ duyệt bị khoá. */
  parentPlanState?: ProjectTask["planState"];
}) {
  const tTaskEdits = useTranslations("components.projects.tasks.taskEdits");
  const t = useTranslations("components.projects.plan.taskRow");
  const locale = useAppLocale();
  const save = useTaskEdit();
  const allOpen = useContext(SubtasksOpenContext);
  const [open, setOpen] = useState(allOpen);
  const listId = useId();
  const done = task.status === "DONE";
  const hasSubtasks = task.subtasks.length > 0;
  const planItem = {
    id: task.id,
    label: task.key,
    state: task.planState,
    started: task.started,
    isEpic: false,
    parentState: parentPlanState,
  };
  return (
    <li data-task-row={task.id} className="px-4 py-2.5">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 sm:flex-nowrap">
        <div className="flex min-w-0 basis-full items-center gap-2 sm:flex-1 sm:basis-auto">
          <PlanSelectBox item={planItem} />
          <TypeTag task={task} />
          <TaskCode taskCode={task.taskCode} legacy={task.key || null} className="shrink-0 font-mono text-[12px] text-slate-500" />
          <RiskFlagBadge item={task} typeName={task.type?.name} />
          <TaskTitleLink
            taskId={task.id}
            href={workItemHref(spaceId, task.id)}
            className={cn(
              "min-w-0 truncate rounded text-[14px] hover:text-blue-700 hover:underline",
              FOCUS,
              done ? "text-slate-500 line-through" : "text-slate-800",
            )}
          >
            {task.title}
          </TaskTitleLink>
          {task.needsHuman && !done && (
            <span
              title={t("agentKhongLamViecNay")}
              className="shrink-0 rounded-full bg-red-50 px-2 py-0.5 text-[11px] font-semibold text-red-700 ring-1 ring-inset ring-red-200"
            >
              {t("canNguoi")}
            </span>
          )}
          <PlanItemChips state={task.planState} note={task.planNote} />
          {hasSubtasks && <SubtaskToggle task={task} open={open} controls={listId} onToggle={() => setOpen((v) => !v)} />}
        </div>
        <PlanItemActions item={planItem} />
        <div className="ml-6 flex shrink-0 items-center gap-3 sm:ml-0">
          <TaskAssigneePicker
            key={`assignee:${task.assignee?.id ?? ""}`}
            taskTitle={task.title}
            assignee={task.assignee}
            manager={task.manager ?? null}
            people={people}
            canEdit={task.canEdit}
            onSave={(person) => save(assignEdit(tTaskEdits, task.id, person))}
            className="w-32 lg:w-40"
          />
          <TaskDeadlineEditor
            key={`deadline:${task.deadline ?? ""}`}
            taskTitle={task.title}
            deadline={task.deadline}
            canEdit={task.canEdit}
            onSave={(deadline) => save(deadlineEdit(tTaskEdits, task.id, deadline, locale))}
            className="w-[84px]"
          >
            {(deadline) => <Deadline deadline={deadline} overdue={isOverdue({ status: task.status, deadline }, today)} today={today} />}
          </TaskDeadlineEditor>
          <span className="flex w-[96px] justify-end">
            <TaskStatusControl key={task.status} task={task} onSave={save} />
          </span>
        </div>
      </div>
      <TaskRepos key={`repos:${task.repos.map((r) => r.key).join(",")}`} task={task} options={repoOptions} onSave={save} />
      {hasSubtasks && open && <SubtaskList id={listId} subtasks={task.subtasks} today={today} />}
    </li>
  );
}
