"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { CalendarClock } from "lucide-react";
import { OsTabs, type OsTab } from "@/components/os/os-ui";
import type { ProjectDetail } from "@/lib/projects/types";
import type { ClientProjectTab } from "@/lib/projects/project-tabs";
import type {
  ClientAnnexFilesData,
  ClientOverviewData,
  ClientProjectHead,
  ClientServiceRow,
  ClientTasksData,
} from "@/lib/projects/client-project-server";
import { ProjectEditDialog, type EditFocus } from "../project-edit-dialog";
import { ProjectHeader } from "../project-header";
import { TaskPanelProvider } from "../tasks/task-panel";
import { SECONDARY_BUTTON } from "../project-ui";
import { ClientOverviewTab } from "./client-overview-tab";
import { ClientServicesTab } from "./client-services-tab";
import { ClientTasksTab } from "./client-tasks-tab";
import { ClientAnnexFilesTab } from "./client-annex-files-tab";
import { ProjectLifecycleDialog } from "./project-lifecycle-dialog";

// Trang Dự án khách (OGS-216 khung 4 tab + OGS-212 nội dung — W26): đầu trang "{Tên} · {PRJ}" + "{Khách} → {Nhãn} → {PRJ}"; 4 tab Tổng quan ·
// Dịch vụ · Việc · Phụ lục & file (tab cuối chỉ CEO / Finance — máy chủ tính tab được thấy + chỉ nạp dữ liệu của tab đang mở; đổi tab qua link
// ?tab=). Cuối trang: nút "Đóng / gia hạn" (W21) chỉ người có quyền Cấp PRJ (CEO / Finance) thấy.

export interface ClientProjectViewProps {
  detail: ProjectDetail;
  head: ClientProjectHead;
  tabs: OsTab[];
  active: ClientProjectTab;
  overview: ClientOverviewData | null;
  services: ClientServiceRow[] | null;
  tasks: ClientTasksData | null;
  annexFiles: ClientAnnexFilesData | null;
}

export function ClientProjectView({ detail, head, tabs, active, overview, services, tasks, annexFiles }: ClientProjectViewProps) {
  const tr = useTranslations("components.projects.projectDetailView");
  const t = useTranslations("components.projects.clientProject.lifecycle");
  const [editFocus, setEditFocus] = useState<EditFocus | null>(null);
  const [lifecycleOpen, setLifecycleOpen] = useState(false);
  return (
    <TaskPanelProvider>
      <div data-project-detail={detail.id} data-client-project={detail.issuedFrom ?? undefined} data-project-tab={active} className="min-w-0 space-y-5">
        <ProjectHeader detail={detail} onEdit={setEditFocus} clientLine={{ customer: head.customer?.name ?? null, brand: head.brand?.name ?? null }} />
        <OsTabs ariaLabel={tr("noiDungDuAn")} active={active} tabs={tabs} className="mb-0" />
        <div id={`project-panel-${active}`} className="min-w-0">
          {active === "overview" && overview && <ClientOverviewTab detail={detail} head={head} data={overview} />}
          {active === "services" && services && <ClientServicesTab rows={services} canSeeMoney={head.canSeeMoney} />}
          {active === "tasks" && tasks && <ClientTasksTab data={tasks} />}
          {active === "annex-files" && annexFiles && <ClientAnnexFilesTab data={annexFiles} />}
        </div>
        {head.canManage && (
          <div className="flex justify-end border-t border-os-line pt-4">
            <button type="button" data-project-lifecycle-open onClick={() => setLifecycleOpen(true)} aria-haspopup="dialog" className={SECONDARY_BUTTON}>
              <CalendarClock size={14} aria-hidden />
              {t("dongGiaHan")}
            </button>
          </div>
        )}
      </div>
      {editFocus && <ProjectEditDialog detail={detail} focus={editFocus} onClose={() => setEditFocus(null)} />}
      {lifecycleOpen && <ProjectLifecycleDialog projectId={detail.id} onClose={() => setLifecycleOpen(false)} />}
    </TaskPanelProvider>
  );
}
