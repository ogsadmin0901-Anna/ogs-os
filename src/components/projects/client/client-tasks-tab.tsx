"use client";

import { useCallback, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Plus } from "lucide-react";
import type { WorkItemStatus } from "@prisma/client";
import { CustomSelect } from "@/components/custom-select";
import { BTN_PRIMARY, BTN_SECONDARY, GoalModal, ModalField } from "@/components/goals/goal-modal";
import { QuickCreateDialog } from "@/components/quick-create/quick-create-button";
import { ScreenEmpty } from "@/components/screen-state";
import { TaskListRow, TaskRowList } from "@/components/task-row/task-list-row";
import { ShowArchivedSwitch } from "@/components/task-row/show-archived-switch";
import { useTaskRowActions, useTaskRowClock } from "@/components/task-row/use-task-row-actions";
import type { ClientTaskItem, ClientTasksData } from "@/lib/projects/client-project-server";
import type { TaskRowItem } from "@/lib/task-row/task-row-model";
import { useOpenItem } from "../tasks/task-panel";
import { SECONDARY_BUTTON, workItemHref } from "../project-ui";
import { ClientNote } from "./client-ui";

// OGS-212 — tab Việc của dự án khách (W26); việc con (mã con, vd OGS-201.1) ngay dưới việc cha. Bấm dòng → mở chi tiết việc (side panel của
// trang dự án; việc con → việc cha). "+ Tạo việc" = hộp Tạo việc điền sẵn Clients + Khách + Nhãn + PRJ; "+ Việc con" = chọn việc cha rồi mở
// chi tiết việc cha (form Việc con sẵn có trong đó).
// OGS-306: bỏ bảng nhiều cột — mỗi việc 1 dòng dùng chung với Việc của tôi (src/components/task-row): ô tick · tên · dòng phụ PIC · Dịch vụ +
// mã · hạn + chấm ưu tiên; trượt trái (điện thoại) / ⋯ (máy tính) → Sửa / Lưu trữ / Xoá. Mặc định ẩn việc người xem đã lưu trữ (công tắc).

type Row = ClientTaskItem;

/** Dòng việc dùng chung của 1 dòng bảng Việc (việc con: mở việc cha). */
const itemOf = (r: Row, unassigned: string): TaskRowItem => ({
  kind: r.kind,
  id: r.id,
  workItemId: r.openTaskId,
  spaceId: r.spaceId ?? "",
  key: r.code || null,
  title: r.title,
  status: r.status as WorkItemStatus,
  priority: r.priority,
  deadline: r.deadline,
  deadlineTime: r.deadlineTime,
  deadlineFromParent: r.deadlineFromParent,
  subtitle: [r.pic?.name ?? unassigned, r.serviceName].filter(Boolean).join(" · "),
  typeName: r.typeName,
  archived: r.archived,
  canDelete: r.canDelete,
  rolloverCount: r.rolloverCount,
  waiting: r.waiting,
});

function SubtaskParentDialog({ rows, onClose, onPick }: { rows: Row[]; onClose: () => void; onPick: (taskId: string) => void }) {
  const t = useTranslations("components.projects.clientProject.tasks");
  const [parentId, setParentId] = useState("");
  const parents = rows.filter((r) => !r.child);
  return (
    <GoalModal
      open
      title={t("chonViecCha")}
      subtitle={t("chonViecChaSub")}
      onClose={onClose}
      footer={
        <>
          <div className="flex-1" />
          <button type="button" className={BTN_SECONDARY} onClick={onClose}>
            {t("huy")}
          </button>
          <button type="button" className={BTN_PRIMARY} disabled={!parentId} onClick={() => onPick(parentId)}>
            {t("moViec")}
          </button>
        </>
      }
    >
      <ModalField label={t("viecCha")} labelId="client-subtask-parent-label" required>
        <CustomSelect
          value={parentId}
          onChange={setParentId}
          options={parents.map((r) => ({ value: r.id, label: `${r.code} · ${r.title}` }))}
          placeholder={parents.length === 0 ? t("chuaCoViecDeThemCon") : t("chonViec")}
          aria-labelledby="client-subtask-parent-label"
          alwaysSearchable
          disabled={parents.length === 0}
        />
      </ModalField>
    </GoalModal>
  );
}

export function ClientTasksTab({ data }: { data: ClientTasksData }) {
  const t = useTranslations("components.projects.clientProject.tasks");
  const tRow = useTranslations("components.taskRow");
  const router = useRouter();
  const openItem = useOpenItem();
  const [creating, setCreating] = useState(false);
  const [pickingParent, setPickingParent] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const { now, today } = useTaskRowClock();
  const onOpen = useCallback(
    (r: TaskRowItem) => {
      if (openItem) openItem(r.workItemId);
      else if (r.spaceId) router.push(workItemHref(r.spaceId, r.workItemId));
    },
    [openItem, router],
  );
  const items = useMemo(() => data.rows.map((r) => itemOf(r, tRow("chuaGiao"))), [data.rows, tRow]);
  const actions = useTaskRowActions({ data: data.rows, onOpen, watchIds: items.map((r) => r.id) });
  // Việc cha đang ẩn (đã lưu trữ / vừa xoá) → ẩn luôn việc con của nó (như Danh mục việc).
  const hiddenParents = new Set(items.filter((r) => r.kind === "item" && !actions.shown(r, showArchived)).map((r) => r.id));
  const shown = items.filter((r) => actions.shown(r, showArchived) && !(r.kind === "subtask" && hiddenParents.has(r.workItemId))).map(actions.view);

  return (
    <div className="space-y-3" data-client-tasks>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <ClientNote>{t("ghiChuViec")}</ClientNote>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {data.rows.length > 0 && <ShowArchivedSwitch checked={showArchived} onChange={setShowArchived} className="mr-1" />}
          <button type="button" data-client-task-create onClick={() => setCreating(true)} className={SECONDARY_BUTTON}>
            <Plus size={14} aria-hidden />
            {t("taoViec")}
          </button>
          <button type="button" data-client-subtask-create onClick={() => setPickingParent(true)} className={SECONDARY_BUTTON}>
            <Plus size={14} aria-hidden />
            {t("viecCon")}
          </button>
        </div>
      </div>
      {shown.length === 0 ? (
        <ScreenEmpty title={t("chuaCoViec")} />
      ) : (
        <TaskRowList label={t("bangViec")}>
          {shown.map((r) => (
            <TaskListRow
              key={`${r.kind}:${r.id}`}
              row={r}
              today={today}
              now={now}
              href={openItem || !r.spaceId ? undefined : workItemHref(r.spaceId, r.workItemId)}
              onOpen={onOpen}
              complete={actions.complete(r)}
              controls={actions.controls}
              nested={r.kind === "subtask"}
            />
          ))}
        </TaskRowList>
      )}
      {actions.dialogs}
      {creating && (
        <QuickCreateDialog
          source="project"
          onClose={() => setCreating(false)}
          prefill={
            data.prefill
              ? {
                  area: "CLIENTS",
                  spaceId: data.prefill.spaceId,
                  customerId: data.prefill.customerId,
                  brandId: data.prefill.brandId ?? undefined,
                  projectId: data.prefill.projectId,
                }
              : null
          }
          onCreated={(created) => {
            setCreating(false);
            toast.success(t("daTaoViec", { code: created.code }));
            router.refresh();
          }}
          onCreatedBatch={() => router.refresh()}
        />
      )}
      {pickingParent && (
        <SubtaskParentDialog
          rows={data.rows}
          onClose={() => setPickingParent(false)}
          onPick={(taskId) => {
            setPickingParent(false);
            openItem?.(taskId);
          }}
        />
      )}
    </div>
  );
}
