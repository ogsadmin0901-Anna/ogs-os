"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Plus } from "lucide-react";
import { CustomSelect } from "@/components/custom-select";
import { BTN_PRIMARY, BTN_SECONDARY, GoalModal, ModalField } from "@/components/goals/goal-modal";
import { QuickCreateDialog } from "@/components/quick-create/quick-create-button";
import type { ClientTasksData } from "@/lib/projects/client-project-server";
import type { ClientTaskRow } from "@/lib/projects/client-project-model";
import type { ClientPerson } from "@/lib/projects/client-project-server";
import { STATUS_BADGE, statusLabel } from "@/lib/work-item-status";
import { cn } from "@/lib/utils";
import { TaskTitleLink, useOpenItem } from "../tasks/task-panel";
import { SECONDARY_BUTTON, workItemHref } from "../project-ui";
import { ClientNote, ClientTable, type ClientColumn } from "./client-ui";

// OGS-212 — tab Việc của dự án khách (W26): Mã · Việc · Dịch vụ · PIC · Trạng thái; việc con hiện mã con (vd OGS-201.1) ngay dưới việc cha.
// Bấm dòng → mở chi tiết việc (side panel của trang dự án; việc con → việc cha). "+ Tạo việc" = hộp Tạo việc điền sẵn Clients + Khách + Nhãn +
// PRJ; "+ Việc con" = chọn việc cha rồi mở chi tiết việc cha (form Việc con sẵn có trong đó).

type Row = ClientTaskRow<ClientPerson>;

function StatusBadge({ status }: { status: string }) {
  const tWorkStatus = useTranslations("common.workStatus");
  return (
    <span className={cn("inline-flex max-w-full truncate rounded-full border px-1.5 py-px text-[11px] font-medium", STATUS_BADGE[status as keyof typeof STATUS_BADGE])}>
      {tWorkStatus.has(status) ? tWorkStatus(status) : statusLabel(status)}
    </span>
  );
}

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
  const router = useRouter();
  const openItem = useOpenItem();
  const [creating, setCreating] = useState(false);
  const [pickingParent, setPickingParent] = useState(false);
  const open = (row: Row) => openItem?.(row.openTaskId);

  const columns: ClientColumn<Row>[] = [
    {
      key: "code",
      header: t("ma"),
      cell: (r) => <span className={cn("font-mono text-[12px] text-os-muted", r.child && "pl-3")}>{r.code}</span>,
      className: "w-[16%]",
    },
    {
      key: "title",
      header: t("viec"),
      mobile: "title",
      cell: (r) => (
        <span className={cn("inline-flex min-w-0 flex-col", r.child && "md:pl-3")}>
          <TaskTitleLink
            taskId={r.openTaskId}
            href={r.spaceId ? workItemHref(r.spaceId, r.openTaskId) : "#"}
            className="min-w-0 break-words font-medium text-os-ink hover:text-blue-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60"
          >
            {r.child ? `↳ ${r.title}` : r.title}
          </TaskTitleLink>
        </span>
      ),
    },
    { key: "service", header: t("dichVu"), cell: (r) => r.serviceName ?? "—", className: "w-[18%]" },
    { key: "pic", header: t("pic"), cell: (r) => r.pic?.name ?? t("chuaGiao"), className: "w-[16%]" },
    { key: "status", header: t("trangThai"), cell: (r) => <StatusBadge status={r.status} />, mobile: "status", className: "w-[14%]" },
  ];

  return (
    <div className="space-y-3" data-client-tasks>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <ClientNote>{t("ghiChuViec")}</ClientNote>
        <div className="flex shrink-0 flex-wrap gap-2">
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
      <ClientTable
        columns={columns}
        rows={data.rows}
        rowKey={(r) => r.id}
        ariaLabel={t("bangViec")}
        empty={t("chuaCoViec")}
        onRowClick={openItem ? open : undefined}
        rowClassName={(r) => (r.child ? "bg-slate-50/60" : undefined)}
      />
      {creating && (
        <QuickCreateDialog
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
