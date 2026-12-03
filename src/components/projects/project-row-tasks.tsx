"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { Unlink } from "lucide-react";
import { getProjectGroups, unlinkProjectEpic } from "@/actions/projects";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { actionErrorMessage } from "@/lib/action-error";
import { vnToday } from "@/lib/calendar-time";
import { countByType, progressPct } from "@/lib/projects/model";
import { isPlanItemHeld, LEAVE_PROJECT_NOTE } from "@/lib/projects/plan-item";
import type { ProjectEpicGroup, ProjectGroupsData, ProjectPerson } from "@/lib/projects/types";
import { LinkEpicsButton } from "./link-epics-dialog";
import { FOCUS, KeyChip, ProgressBar } from "./project-ui";
import { TaskQuickAdd } from "./plan/task-quick-add";
import { TaskRow } from "./plan/task-row";
import { useProjectAction } from "./use-project-action";

// Danh sách Projects: mở 1 dòng dự án → xem ngay các epic + MỌI US / Task (+ việc con) và tiến độ, không cần vào trang dự án
// (owner 2026-11-05: "đâu thấy chỗ nào mở ra xem hết task"). Sửa PIC / hạn / trạng thái ngay trên dòng như trang dự án (owner:
// "không edit được PIC, ngày giờ"), "Thêm việc" cuối mỗi epic như Backlog, "Thêm epic có sẵn" cuối dòng, "Bỏ khỏi dự án" trên đầu mỗi epic (owner 2026-11-27: "add nhầm thì sao"); bấm tên việc → side panel. Nạp khi mở; sửa trên dòng / đóng side panel → nạp lại
// (TasksReloadContext tăng số).

/** Tăng mỗi lần sửa việc / đóng side panel ở danh sách → dòng đang mở nạp lại việc. */
export const TasksReloadContext = createContext(0);

type LoadState = { kind: "loading" } | { kind: "error"; message: string } | ({ kind: "ready" } & ProjectGroupsData);

interface EpicBlockProps {
  group: ProjectEpicGroup;
  spaceId: string;
  people: readonly ProjectPerson[];
  repoOptions: ProjectGroupsData["repoOptions"];
  /** Có = người xem sửa được dự án: thêm việc (TaskQuickAdd cuối epic) + "Bỏ khỏi dự án". */
  quickAdd: { projectId: string; taskTypes: ProjectGroupsData["taskTypes"] } | null;
  /** Sau khi bỏ epic khỏi dự án → dòng nạp lại việc. */
  onUnlinked: () => void;
}

const UNLINK_BUTTON = `ml-auto inline-flex h-7 shrink-0 items-center gap-1 rounded-md px-2 text-[12px] font-medium text-slate-600 transition-colors hover:bg-rose-50 hover:text-rose-700 active:bg-rose-100 disabled:opacity-50 ${FOCUS}`;

/** Nút "Bỏ khỏi dự án" của 1 epic + hộp xác nhận (cùng câu chữ với trang dự án — plan/group-section.tsx). */
function UnlinkEpicButton({ projectId, group, onUnlinked }: { projectId: string; group: ProjectEpicGroup; onUnlinked: () => void }) {
  const [confirming, setConfirming] = useState(false);
  const { busy, run } = useProjectAction();
  // Epic / việc PO đề xuất chưa duyệt (hoặc đã bỏ) bên trong → nói rõ chuyện gì xảy ra với chúng.
  const hasPoItems = isPlanItemHeld(group.planState) || group.tasks.some((t) => isPlanItemHeld(t.planState));
  const unlink = async () => {
    const ok = await run(() => unlinkProjectEpic({ projectId, epicId: group.id }), {
      ok: `Đã bỏ epic “${group.label}” khỏi dự án`,
      fail: "Không bỏ được epic khỏi dự án",
    });
    if (!ok) return;
    setConfirming(false);
    onUnlinked();
  };
  return (
    <>
      <button
        type="button"
        data-row-epic-unlink={group.id}
        onClick={() => setConfirming(true)}
        disabled={busy}
        aria-label={`Bỏ epic ${group.label} khỏi dự án`}
        className={UNLINK_BUTTON}
      >
        <Unlink size={13} aria-hidden />
        Bỏ khỏi dự án
      </button>
      <ConfirmDialog
        open={confirming}
        variant="danger"
        title={`Bỏ epic “${group.label}” khỏi dự án?`}
        description={`Epic và các việc bên trong vẫn giữ nguyên ở Backlog và Timeline, chỉ không còn hiện trong dự án này.${
          hasPoItems ? ` ${LEAVE_PROJECT_NOTE}` : ""
        }`}
        confirmLabel="Bỏ khỏi dự án"
        cancelLabel="Huỷ"
        busy={busy}
        busyLabel="Đang bỏ…"
        onConfirm={() => void unlink()}
        onCancel={() => setConfirming(false)}
      />
    </>
  );
}

function EpicBlock({ group, spaceId, people, repoOptions, quickAdd, onUnlinked }: EpicBlockProps) {
  const today = vnToday();
  const pct = progressPct(group.done, group.total);
  const types = countByType(group.tasks)
    .map((c) => `${c.count} ${c.label}`)
    .join(" · ");
  return (
    <section data-row-epic={group.id} aria-label={`Epic ${group.label}`} className="overflow-hidden rounded-lg border border-slate-200 bg-white">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-1 bg-slate-50 px-4 py-2">
        <h4 className="min-w-0 break-words text-[13px] font-semibold text-slate-900">{group.label}</h4>
        <KeyChip value={group.key} />
        {group.total === 0 ? (
          <span className="text-[12px] text-slate-500">Chưa có việc</span>
        ) : (
          <span className="flex items-center gap-2 text-[12px] tabular-nums text-slate-700">
            <span>
              <span className="font-semibold text-slate-900">{group.done}</span>/{group.total} xong
            </span>
            <ProgressBar pct={pct} label={`Epic ${group.label}: đã xong ${pct}% việc`} className="w-16" />
            {types && <span className="text-slate-600">{types}</span>}
          </span>
        )}
        {quickAdd && <UnlinkEpicButton projectId={quickAdd.projectId} group={group} onUnlinked={onUnlinked} />}
      </header>
      {group.tasks.length > 0 && (
        <ul className="divide-y divide-slate-100 border-t border-slate-100">
          {group.tasks.map((t) => (
            <TaskRow key={t.id} task={t} spaceId={spaceId} people={people} repoOptions={repoOptions} today={today} />
          ))}
        </ul>
      )}
      {quickAdd && <TaskQuickAdd detail={{ id: quickAdd.projectId, taskTypes: quickAdd.taskTypes, members: [...people] }} group={group} />}
    </section>
  );
}

export function ProjectRowTasks({ id, projectId, spaceId, people }: { id: string; projectId: string; spaceId: string; people: readonly ProjectPerson[] }) {
  const version = useContext(TasksReloadContext);
  // Bỏ epic khỏi dự án ngay trên dòng → chỉ dòng này nạp lại (router.refresh của useProjectAction cập nhật số đếm của dòng).
  const [localVersion, setLocalVersion] = useState(0);
  const reload = useCallback(() => setLocalVersion((v) => v + 1), []);
  const [state, setState] = useState<LoadState>({ kind: "loading" });

  useEffect(() => {
    let alive = true;
    getProjectGroups({ projectId })
      .then((data) => {
        if (alive) setState({ kind: "ready", ...data });
      })
      .catch((err: unknown) => {
        if (alive) setState({ kind: "error", message: actionErrorMessage(err, "Không tải được việc của dự án") });
      });
    return () => {
      alive = false;
    };
  }, [projectId, version, localVersion]);

  return (
    <div id={id} data-project-row-tasks={projectId} className="space-y-2.5">
      {state.kind === "loading" && (
        <p role="status" className="text-[13px] text-slate-500">
          Đang tải việc…
        </p>
      )}
      {state.kind === "error" && (
        <p role="alert" className="text-[13px] font-medium text-rose-700">
          {state.message}
        </p>
      )}
      {state.kind === "ready" && state.groups.length === 0 && <p className="text-[13px] text-slate-500">Dự án chưa có epic nào.</p>}
      {state.kind === "ready" &&
        state.groups.map((g) => (
          <EpicBlock
            key={g.id}
            group={g}
            spaceId={spaceId}
            people={people}
            repoOptions={state.repoOptions}
            quickAdd={state.canEdit ? { projectId, taskTypes: state.taskTypes } : null}
            onUnlinked={reload}
          />
        ))}
      {state.kind === "ready" && state.canEdit && (
        <div className="flex justify-start">
          <LinkEpicsButton projectId={projectId} epics={state.availableEpics} />
        </div>
      )}
    </div>
  );
}
