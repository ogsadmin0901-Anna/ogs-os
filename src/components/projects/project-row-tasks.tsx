"use client";

import { createContext, useCallback, useContext, useState } from "react";
import { Unlink } from "lucide-react";
import { getProjectGroups, unlinkProjectEpic } from "@/actions/projects";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { vnToday } from "@/lib/calendar-time";
import { countByType, progressPct } from "@/lib/projects/model";
import { isPlanItemHeld } from "@/lib/projects/plan-item";
import type { ProjectEpicGroup, ProjectGroupsData, ProjectPerson } from "@/lib/projects/types";
import { LinkEpicsButton } from "./link-epics-dialog";
import { FOCUS, KeyChip, ProgressBar } from "./project-ui";
import { TaskQuickAdd } from "./plan/task-quick-add";
import { TaskRow } from "./plan/task-row";
import { useProjectAction } from "./use-project-action";
import { ScreenError, ScreenForbidden, ScreenLoading, StaleDataNotice } from "@/components/screen-state";
import { useSessionSync } from "@/hooks/use-session-sync";
import { useTranslations } from "next-intl";

// Danh sách Projects: mở 1 dòng dự án → xem ngay các epic + MỌI US / Task (+ việc con) và tiến độ, không cần vào trang dự án
// (owner 2026-11-05: "đâu thấy chỗ nào mở ra xem hết task"). Sửa PIC / hạn / trạng thái ngay trên dòng như trang dự án (owner:
// "không edit được PIC, ngày giờ"), "Thêm việc" cuối mỗi epic như Backlog, "Thêm epic có sẵn" cuối dòng, "Bỏ khỏi dự án" trên đầu mỗi epic (owner 2026-11-27: "add nhầm thì sao"); bấm tên việc → side panel. Nạp khi mở; sửa trên dòng / đóng side panel → nạp lại
// (TasksReloadContext tăng số).

/** Tăng mỗi lần sửa việc / đóng side panel ở danh sách → dòng đang mở nạp lại việc. */
export const TasksReloadContext = createContext(0);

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
  const tlLibText = useTranslations("common.libText");
  const tr = useTranslations("components.projects.projectRowTasks");
  const [confirming, setConfirming] = useState(false);
  const { busy, run } = useProjectAction();
  // Epic / việc PO đề xuất chưa duyệt (hoặc đã bỏ) bên trong → nói rõ chuyện gì xảy ra với chúng.
  const hasPoItems = isPlanItemHeld(group.planState) || group.tasks.some((t) => isPlanItemHeld(t.planState));
  const unlink = async () => {
    const ok = await run(() => unlinkProjectEpic({ projectId, epicId: group.id }), {
      ok: tr("daBoEpicKhoiDu", { label: group.label }),
      fail: tr("khongBoDuocEpicKhoi"),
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
        aria-label={tr("boEpicKhoiDuAn", { label: group.label })}
        className={UNLINK_BUTTON}
      >
        <Unlink size={13} aria-hidden />
        {tr("boKhoiDuAn")}
      </button>
      <ConfirmDialog
        open={confirming}
        variant="danger"
        title={tr("boEpicKhoiDuAn2", { label: group.label })}
        description={tr("epicVaCacViecBen", { value: hasPoItems ? ` ${tlLibText("LEAVE_PROJECT_NOTE")}` : "" })}
        confirmLabel={tr("boKhoiDuAn")}
        cancelLabel={tr("huy")}
        busy={busy}
        busyLabel={tr("dangBo")}
        onConfirm={() => void unlink()}
        onCancel={() => setConfirming(false)}
      />
    </>
  );
}

function EpicBlock({ group, spaceId, people, repoOptions, quickAdd, onUnlinked }: EpicBlockProps) {
  const tr = useTranslations("components.projects.projectRowTasks");
  const today = vnToday();
  const pct = progressPct(group.done, group.total);
  const types = countByType(group.tasks)
    .map((c) => `${c.count} ${c.label}`)
    .join(" · ");
  return (
    <section data-row-epic={group.id} aria-label={tr("epic", { label: group.label })} className="overflow-hidden rounded-lg border border-slate-200 bg-white">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-1 bg-slate-50 px-4 py-2">
        <h4 className="min-w-0 break-words text-[13px] font-semibold text-slate-900">{group.label}</h4>
        <KeyChip value={group.key} />
        {group.total === 0 ? (
          <span className="text-[12px] text-slate-500">{tr("chuaCoViec")}</span>
        ) : (
          <span className="flex items-center gap-2 text-[12px] tabular-nums text-slate-700">
            <span>
              <span className="font-semibold text-slate-900">{group.done}</span>{tr("xong", { total: group.total })}
            </span>
            <ProgressBar pct={pct} label={tr("epicDaXongViec", { label: group.label, pct })} className="w-16" />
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
  const tr = useTranslations("components.projects.projectRowTasks");
  const version = useContext(TasksReloadContext);
  // Bỏ epic khỏi dự án ngay trên dòng → chỉ dòng này nạp lại (router.refresh của useProjectAction cập nhật số đếm của dòng).
  const [localVersion, setLocalVersion] = useState(0);
  const reload = useCallback(() => setLocalVersion((v) => v + 1), []);
  // Lỗi tải lại khi đã có việc → giữ danh sách cũ + cờ "Số liệu cũ" (OGS-63, chỉ trong phiên); máy chủ từ chối → không hiện việc.
  const sync = useSessionSync(() => getProjectGroups({ projectId }), [projectId, version, localVersion], tr("khongTaiDuocViecCua"));
  const data = sync.data;
  return (
    <div id={id} data-project-row-tasks={projectId} className="space-y-2.5">
      {sync.forbidden !== null && <ScreenForbidden title={tr("khongXemDuocViecCua")} message={sync.forbidden} />}
      {!data && sync.forbidden === null && (sync.failed && !sync.loading ? (
        <ScreenError title={tr("khongTaiDuocViecCua")} message={sync.errorMessage ?? undefined} onRetry={sync.retry} />
      ) : (
        <ScreenLoading rows={2} label={tr("dangTaiViec")} />
      ))}
      {data && sync.failed && sync.lastSuccessAt !== null && (
        <StaleDataNotice updatedAt={sync.lastSuccessAt} onRetry={sync.retry} retrying={sync.loading} />
      )}
      {data && data.groups.length === 0 && <p className="text-[13px] text-slate-500">{tr("duAnChuaCoEpic")}</p>}
      {data &&
        data.groups.map((g) => (
          <EpicBlock
            key={g.id}
            group={g}
            spaceId={spaceId}
            people={people}
            repoOptions={data.repoOptions}
            quickAdd={data.canEdit ? { projectId, taskTypes: data.taskTypes } : null}
            onUnlinked={reload}
          />
        ))}
      {data && data.canEdit && (
        <div className="flex justify-start">
          <LinkEpicsButton projectId={projectId} epics={data.availableEpics} />
        </div>
      )}
    </div>
  );
}
