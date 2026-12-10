"use client";

import { useContext, useState } from "react";
import { moveProjectGroup, unlinkProjectEpic } from "@/actions/projects";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import type { Ymd } from "@/lib/calendar-time";
import { countByType, progressPct } from "@/lib/projects/model";
import { isPlanItemHeld } from "@/lib/projects/plan-item";
import type { ProjectDetail, ProjectEpicGroup } from "@/lib/projects/types";
import { cn } from "@/lib/utils";
import { CollapsibleSection } from "../collapsible";
import { isOverdue, KeyChip, ProgressBar } from "../project-ui";
import { useOpenItem } from "../tasks/task-panel";
import { useProjectAction } from "../use-project-action";
import { GroupMenu } from "./group-menu";
import { PlanItemActions, PlanItemChips, PlanSelectBox } from "./plan-review-controls";
import { TaskQuickAdd } from "./task-quick-add";
import { SubtasksOpenContext, TaskRow } from "./task-row";
import { useTranslations } from "next-intl";

// 1 epic (nhóm việc) trong Kế hoạch dạng danh sách: tên + mã, "x/y xong" + thanh nhỏ + số US / Task, menu epic; MỌI US / Task
// của epic (owner 2026-11-05: "list US, task ra hết để xem process" — không cắt "Xem thêm"); "Thêm việc" cuối epic. Thu gọn /
// mở được, trình duyệt nhớ.

function GroupCounts({ group, today }: { group: ProjectEpicGroup; today: Ymd }) {
  const tr = useTranslations("components.projects.plan.groupSection");
  const overdue = group.tasks.filter((t) => isOverdue(t, today)).length;
  if (group.total === 0) return <span className="text-[12px] text-slate-500">{tr("chuaCoViec")}</span>;
  const pct = progressPct(group.done, group.total);
  return (
    <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
      <span className="text-[12px] tabular-nums text-slate-700">
        <span className="font-semibold text-slate-900">{group.done}</span>{tr("xong", { total: group.total })}
      </span>
      <ProgressBar pct={pct} label={tr("epicDaXongViec", { label: group.label, pct })} className="w-20" />
      <span data-group-type-counts className="text-[12px] tabular-nums text-slate-600">
        {countByType(group.tasks)
          .map((c) => `${c.count} ${c.label}`)
          .join(" · ")}
      </span>
      {overdue > 0 && <span className="text-[12px] font-semibold text-rose-700">{tr("quaHan", { overdue })}</span>}
    </span>
  );
}

export function GroupSection({
  group,
  detail,
  today,
  isFirst,
  isLast,
}: {
  group: ProjectEpicGroup;
  detail: ProjectDetail;
  today: Ymd;
  isFirst: boolean;
  isLast: boolean;
}) {
  const tlLibText = useTranslations("common.libText");
  const tr = useTranslations("components.projects.plan.groupSection");
  const [confirming, setConfirming] = useState(false);
  const { busy, run } = useProjectAction();
  const openItem = useOpenItem();
  const subtasksOpen = useContext(SubtasksOpenContext);
  const headingId = `project-group-${group.id}`;

  const move = (direction: "up" | "down") =>
    void run(() => moveProjectGroup({ projectId: detail.id, epicId: group.id, direction }), {
      fail: tr("khongDoiDuocThuTu"),
    });
  const unlink = async () => {
    const ok = await run(() => unlinkProjectEpic({ projectId: detail.id, epicId: group.id }), {
      ok: tr("daBoEpicKhoiDu", { label: group.label }),
      fail: tr("khongBoDuocEpicKhoi"),
    });
    if (ok) setConfirming(false);
  };

  const rows = group.tasks.map((t) => (
    <TaskRow
      key={`${t.id}:${subtasksOpen}`}
      task={t}
      spaceId={detail.spaceId}
      people={detail.assignees}
      repoOptions={detail.repoOptions}
      today={today}
      parentPlanState={group.planState}
    />
  ));
  const planItem = { id: group.id, label: group.key, state: group.planState, started: false, isEpic: true };
  // Epic / việc PO đề xuất chưa duyệt (hoặc đã bỏ) bên trong → hộp "Bỏ khỏi dự án" nói rõ chuyện gì xảy ra với chúng.
  const hasPoItems = isPlanItemHeld(group.planState) || group.tasks.some((t) => isPlanItemHeld(t.planState));
  const header = (
    <div className="flex items-start justify-between gap-2">
      <div className="min-w-0">
        <h4 id={headingId} className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[14px] font-semibold leading-snug text-slate-900">
          <PlanSelectBox item={planItem} />
          <span className="min-w-0 break-words">{group.label}</span>
          <KeyChip value={group.key} />
          <PlanItemChips state={group.planState} note={group.planNote} />
        </h4>
        <div className="mt-1">
          <GroupCounts group={group} today={today} />
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-1">
        <PlanItemActions item={planItem} />
        <GroupMenu
          label={group.label}
          canEdit={detail.canEdit}
          isFirst={isFirst}
          isLast={isLast}
          busy={busy}
          onOpenDetail={openItem ? () => openItem(group.id) : null}
          onMove={move}
          onUnlink={() => setConfirming(true)}
        />
      </div>
    </div>
  );

  return (
    <div data-project-group={group.id} className={cn("rounded-xl border border-slate-200 bg-white", busy && "opacity-80")}>
      <CollapsibleSection
        id={group.id}
        label={tr("epic", { label: group.label })}
        labelledBy={headingId}
        header={header}
        headerClassName="rounded-t-xl bg-slate-50/80 px-4 py-3 [[data-collapsed]>&]:rounded-b-xl"
        rows={rows}
        limit={Number.POSITIVE_INFINITY}
        listClassName="divide-y divide-slate-100 border-t border-slate-100"
        empty={<p className="border-t border-slate-100 px-4 py-3 text-[13px] text-slate-500">{tr("chuaCoViecNaoTrong")}</p>}
        footer={detail.canEdit && <TaskQuickAdd detail={detail} group={group} />}
      />
      <ConfirmDialog
        open={confirming}
        variant="danger"
        title={tr("boEpicKhoiDuAn", { label: group.label })}
        description={tr("epicVaCacViecBen", { value: hasPoItems ? ` ${tlLibText("LEAVE_PROJECT_NOTE")}` : "" })}
        confirmLabel={tr("boKhoiDuAn")}
        cancelLabel={tr("huy")}
        busy={busy}
        busyLabel={tr("dangBo")}
        onConfirm={() => void unlink()}
        onCancel={() => setConfirming(false)}
      />
    </div>
  );
}
