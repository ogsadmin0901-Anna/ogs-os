"use client";

import { useCallback, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { SectionCard } from "@/components/os/os-ui";
import { ScreenEmpty } from "@/components/screen-state";
import { TaskListRow, TaskRowList } from "@/components/task-row/task-list-row";
import { ShowArchivedSwitch } from "@/components/task-row/show-archived-switch";
import { useTaskRowActions, useTaskRowClock } from "@/components/task-row/use-task-row-actions";
import type { TaskRowItem } from "@/lib/task-row/task-row-model";
import type { BrandTaskRow } from "@/lib/crm/brand-page-server";

// Tab Việc trước hợp đồng và Việc triển khai trước ký của trang Nhãn (OGS-211). Dữ liệu đã lọc ở máy chủ (brand-page-server.ts loadBrandTasks —
// việc người xem được xem). OGS-306: bỏ bảng / thẻ to "Loại: Task" — mỗi việc 1 dòng dùng chung với Việc của tôi (src/components/task-row):
// ô tick · tên · dòng phụ PIC + mã việc · hạn + chấm ưu tiên; trượt trái (điện thoại) / ⋯ (máy tính) → Sửa / Lưu trữ / Xoá. Bấm dòng mở chi
// tiết việc. Mặc định ẩn việc người xem đã lưu trữ — công tắc "Hiện việc đã lưu trữ".

const openHref = (r: Pick<TaskRowItem, "spaceId" | "id">) => `/spaces/${r.spaceId}/work-items/${r.id}`;

export function BrandTaskTable({ rows, title, note }: { rows: readonly BrandTaskRow[]; title: string; note?: string }) {
  const t = useTranslations("components.sales.brandPage.tasks");
  const tRow = useTranslations("components.taskRow");
  const router = useRouter();
  const { now, today } = useTaskRowClock();
  const [showArchived, setShowArchived] = useState(false);
  const onOpen = useCallback((r: TaskRowItem) => router.push(openHref(r)), [router]);
  const actions = useTaskRowActions({ data: rows, onOpen, watchIds: rows.map((r) => r.id) });
  const items = useMemo(() => rows.map((r): TaskRowItem => ({ ...r, subtitle: r.pic ?? tRow("chuaGiao") })), [rows, tRow]);
  const shown = items.filter((r) => actions.shown(r, showArchived)).map(actions.view);
  return (
    <SectionCard title={title} subtitle={note}>
      {rows.length > 0 && (
        <div className="mb-2 flex justify-end">
          <ShowArchivedSwitch checked={showArchived} onChange={setShowArchived} />
        </div>
      )}
      {shown.length === 0 ? (
        <ScreenEmpty title={t("chuaCoViec")} />
      ) : (
        <TaskRowList label={title}>
          {shown.map((r) => (
            <TaskListRow key={r.id} row={r} today={today} now={now} href={openHref(r)} complete={actions.complete(r)} controls={actions.controls} />
          ))}
        </TaskRowList>
      )}
      {actions.dialogs}
    </SectionCard>
  );
}
