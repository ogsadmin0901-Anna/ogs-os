"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { ScreenEmpty, ScreenNoResults } from "@/components/screen-state";
import { CustomerPicker } from "@/components/clients/customer-picker";
import { ClientsCreateTaskButton } from "@/components/clients/clients-create-task";
import { WorkFilterBar, WorkList } from "@/components/clients/clients-work-tree";
import { clientsTabHref } from "@/lib/crm/clients-screen-model";
import {
  EMPTY_TREE_FILTER,
  buildWorkList,
  filterTreeTasks,
  isTreeFiltered,
  treePeople,
  type WorkTreeData,
  type WorkTreeFilter,
} from "@/lib/crm/clients-work-tree-model";
import type { Ymd } from "@/lib/calendar-time";

// Tab "Danh mục việc" (OGS-247 → gọn ở OGS-277): hàng ô tìm + nút Lọc + "+ Tạo việc" (không có với Finance — chỉ xem), chip bộ lọc đang bật,
// rồi danh sách phẳng xếp theo hạn (trễ hạn → hạn gần → không có hạn). Ô Khách hàng (dùng chung với Tổng quan, theo URL ?customer=) nằm trong
// tấm lọc; Xóa lọc không đụng ô Khách hàng (bỏ bằng × trên chip). Mặc định ẩn việc Hoàn thành / Đã hủy.
// Bộ lọc chạy ở trình duyệt trên dữ liệu máy chủ đã cắt theo phạm vi vai.

export function ClientsCatalogTab({
  spaceId,
  customers,
  customerId,
  data,
  today,
  canCreateTask,
  sourceLinks,
}: {
  spaceId: string;
  customers: readonly { id: string; name: string; code: string | null }[];
  customerId: string | null;
  data: WorkTreeData;
  /** Hôm nay (giờ VN) — tô đỏ / xếp việc trễ hạn. */
  today: Ymd;
  /** "+ Tạo việc": CEO, Manager, Staff (Finance chỉ xem). */
  canCreateTask: boolean;
  /** Chip nguồn mở tab Vận hành thương mại (Finance không có tab đó). */
  sourceLinks: boolean;
}) {
  const t = useTranslations("components.clients.tree");
  const router = useRouter();
  const [, startNav] = useTransition();
  const [filter, setFilter] = useState<WorkTreeFilter>(EMPTY_TREE_FILTER);
  const shown = useMemo(() => filterTreeTasks(data, filter), [data, filter]);
  const rows = useMemo(() => buildWorkList(data, shown, today), [data, shown, today]);
  const people = useMemo(() => treePeople(data.tasks), [data.tasks]);

  if (customers.length === 0) return <ScreenEmpty title={t("khongCoKhach")} />;

  const selected = customerId ? customers.find((c) => c.id === customerId) : undefined;
  const reset = () => setFilter(EMPTY_TREE_FILTER);

  return (
    <div className="space-y-3">
      <WorkFilterBar
        value={filter}
        onChange={setFilter}
        onReset={reset}
        people={people}
        resultCount={rows.length}
        action={canCreateTask ? <ClientsCreateTaskButton spaceId={spaceId} customerId={customerId} /> : undefined}
        fields={{
          customer: {
            picker: <CustomerPicker spaceId={spaceId} tab="catalog" customers={customers} value={customerId} />,
            selected: selected ? selected.name : null,
            onClear: () => startNav(() => router.push(clientsTabHref(spaceId, "catalog", null))),
          },
          source: true,
        }}
      />
      {data.tasks.length === 0 ? (
        <ScreenEmpty title={t("chuaCoViec")} hint={t("chuaCoViecGoiY")} />
      ) : rows.length === 0 && isTreeFiltered(filter) ? (
        <ScreenNoResults title={t("khongCoViecPhuHop")} onClear={reset} />
      ) : rows.length === 0 ? (
        <ScreenEmpty
          title={t("khongConViecCanLam")}
          hint={t("khongConViecCanLamGoiY")}
          action={
            <button
              type="button"
              onClick={() => setFilter({ ...filter, showClosed: true })}
              className="inline-flex h-9 items-center rounded-lg border border-os-line bg-os-surface px-3 text-[13px] font-medium text-os-ink hover:bg-os-page"
            >
              {t("hienDaXong")}
            </button>
          }
        />
      ) : (
        <WorkList spaceId={spaceId} rows={rows} showSource sourceLinks={sourceLinks} data={data} showArchived={filter.showArchived} />
      )}
      {data.truncated && <p className="text-[12px] text-os-muted">{t("quaNhieuViec")}</p>}
    </div>
  );
}
