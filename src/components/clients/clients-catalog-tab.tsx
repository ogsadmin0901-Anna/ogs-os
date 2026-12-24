"use client";

import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { ScreenEmpty, ScreenNoResults } from "@/components/screen-state";
import { CustomerPicker } from "@/components/clients/customer-picker";
import { ClientsCreateTaskButton } from "@/components/clients/clients-create-task";
import { WorkFilterCard, WorkTree } from "@/components/clients/clients-work-tree";
import {
  EMPTY_TREE_FILTER,
  buildWorkTree,
  filterTreeTasks,
  isTreeFiltered,
  treePeople,
  type WorkTreeData,
  type WorkTreeFilter,
} from "@/lib/crm/clients-work-tree-model";

// Tab "Danh mục việc" (OGS-247, Mockup Phần 4): nút "+ Tạo việc" (không có với Finance — chỉ xem), thẻ bộ lọc (Khách hàng dùng chung với Tổng
// quan · Tìm việc · PIC · Trạng thái · Nguồn tăng trưởng · Xóa lọc — Xóa lọc không đụng ô Khách hàng), cây Nhãn → Dự án → Việc → Việc con.
// Bộ lọc chạy ở trình duyệt trên dữ liệu máy chủ đã cắt theo phạm vi vai.

export function ClientsCatalogTab({
  spaceId,
  customers,
  customerId,
  data,
  canCreateTask,
  sourceLinks,
}: {
  spaceId: string;
  customers: readonly { id: string; name: string; code: string | null }[];
  customerId: string | null;
  data: WorkTreeData;
  /** "+ Tạo việc": CEO, Manager, Staff (Finance chỉ xem). */
  canCreateTask: boolean;
  /** Tag nguồn mở tab Vận hành thương mại (Finance không có tab đó). */
  sourceLinks: boolean;
}) {
  const t = useTranslations("components.clients.tree");
  const [filter, setFilter] = useState<WorkTreeFilter>(EMPTY_TREE_FILTER);
  const shown = useMemo(() => filterTreeTasks(data, filter), [data, filter]);
  const tree = useMemo(() => buildWorkTree(data, shown), [data, shown]);
  const people = useMemo(() => treePeople(data.tasks), [data.tasks]);

  if (customers.length === 0) return <ScreenEmpty title={t("khongCoKhach")} />;

  return (
    <div className="space-y-[var(--os-block-gap)]">
      {canCreateTask && (
        <div className="flex flex-wrap gap-2">
          <ClientsCreateTaskButton spaceId={spaceId} customerId={customerId} />
        </div>
      )}
      <WorkFilterCard
        value={filter}
        onChange={setFilter}
        onReset={() => setFilter(EMPTY_TREE_FILTER)}
        people={people}
        fields={{ customer: <CustomerPicker spaceId={spaceId} tab="catalog" customers={customers} value={customerId} />, source: true }}
      />
      {data.tasks.length === 0 ? (
        <ScreenEmpty title={t("chuaCoViec")} hint={t("chuaCoViecGoiY")} />
      ) : tree.length === 0 && isTreeFiltered(filter) ? (
        <ScreenNoResults title={t("khongCoKetQua")} onClear={() => setFilter(EMPTY_TREE_FILTER)} />
      ) : (
        <WorkTree spaceId={spaceId} tree={tree} showSource sourceLinks={sourceLinks} />
      )}
      {data.truncated && <p className="text-[12px] text-os-muted">{t("quaNhieuViec")}</p>}
      <p className="text-[12px] text-os-muted">{t("ghiChuDanhMuc")}</p>
    </div>
  );
}
