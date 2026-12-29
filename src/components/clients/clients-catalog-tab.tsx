"use client";

import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { ScreenEmpty, ScreenNoResults } from "@/components/screen-state";
import { WorkFilterBar, WorkList } from "@/components/clients/clients-work-tree";
import {
  EMPTY_TREE_FILTER,
  buildWorkList,
  countMatched,
  filterTreeTasks,
  isTreeFiltered,
  treePeople,
  type WorkTreeData,
  type WorkTreeFilter,
} from "@/lib/crm/clients-work-tree-model";
import type { Ymd } from "@/lib/calendar-time";
import type { WorkStatus } from "@/lib/work-item-status";

// Tab "Danh mục việc" (OGS-247 → gọn ở OGS-277): hàng ô tìm + nút Lọc + "+ Tạo việc" (không có với Finance — chỉ xem), chip bộ lọc đang bật,
// rồi danh sách phẳng xếp theo hạn (trễ hạn → hạn gần → không có hạn). Ô Khách hàng (dùng chung với Tổng quan, theo URL ?customer=) nằm trong
// tấm lọc; Xóa lọc không đụng ô Khách hàng (bỏ bằng × trên chip). Mặc định ẩn việc Hoàn thành / Đã hủy.
// Bộ lọc chạy ở trình duyệt trên dữ liệu máy chủ đã cắt theo phạm vi vai.
// OGS-356: nay là chế độ "Danh mục việc" của tab Công việc. Ô chọn khách nằm ở khung chung (Phạm vi khách hàng); "+ Tạo việc" là nút chính đầu
// màn; máy chủ chỉ đưa việc thuộc khối việc của vai (CEO mọi khối, Quản lý / Staff khối Client, Tài chính khối FIN).
// OGS-358: ?status= (bấm dòng trạng thái ở Tiến độ công việc của Client 360) chọn sẵn ô Trạng thái; đang lọc Trạng thái thì hiện dòng
// "n việc · <trạng thái>" (cùng số với Client 360) và mở sẵn việc con khớp.

export function ClientsCatalogTab({
  spaceId,
  hasCustomers,
  data,
  today,
  initialStatus = null,
}: {
  spaceId: string;
  hasCustomers: boolean;
  data: WorkTreeData;
  /** Hôm nay (giờ VN) — tô đỏ / xếp việc trễ hạn. */
  today: Ymd;
  /** ?status= trên URL — ô Trạng thái chọn sẵn. */
  initialStatus?: WorkStatus | null;
}) {
  const t = useTranslations("components.clients.tree");
  const [filter, setFilter] = useState<WorkTreeFilter>(() => (initialStatus ? { ...EMPTY_TREE_FILTER, status: initialStatus } : EMPTY_TREE_FILTER));
  const shown = useMemo(() => filterTreeTasks(data, filter), [data, filter]);
  const rows = useMemo(() => buildWorkList(data, shown, today), [data, shown, today]);
  const people = useMemo(() => treePeople(data.tasks), [data.tasks]);

  if (!hasCustomers) return <ScreenEmpty title={t("khongCoKhach")} />;

  const reset = () => setFilter(EMPTY_TREE_FILTER);

  return (
    <div className="space-y-3">
      <WorkFilterBar
        value={filter}
        onChange={setFilter}
        onReset={reset}
        people={people}
        resultCount={rows.length}
        // OGS-304: bỏ ô lọc Nguồn tăng trưởng (trùng Dịch vụ) — nguồn chỉ còn dùng ở tab Vận hành thương mại.
        fields={{}}
      />
      {filter.status && data.tasks.length > 0 && (
        <p data-work-status-count className="text-[13px] text-os-muted">
          {t("soViecTheoTrangThai", { n: countMatched(shown), status: t(`status.${filter.status}`) })}
        </p>
      )}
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
        <WorkList
          spaceId={spaceId}
          rows={rows}
          showSource={false}
          sourceLinks={false}
          data={data}
          showArchived={filter.showArchived}
          expandSubtasks={!!filter.status}
        />
      )}
      {data.truncated && <p className="text-[12px] text-os-muted">{t("quaNhieuViec")}</p>}
    </div>
  );
}
