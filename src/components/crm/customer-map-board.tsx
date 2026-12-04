"use client";

// Kiểu xem Bản đồ của trang Khách hàng (EXC-2219): ghim các khách có vị trí theo tab + bộ lọc Kanban, dòng "x / y khách có
// vị trí". Bấm ghim → mở cùng panel xem nhanh của Kanban (sửa được cả vị trí). Bản đồ: CustomerMap (MapLibre, chỉ nạp ở
// trình duyệt).
import { useMemo, useState, type ReactNode } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import type { CustomerMapData, CustomerMapPin } from "@/actions/crm-customer-stages";
import type { MapPoint } from "@/components/crm/customer-map";
import { CustomerKanbanFilters, type CustomerKanbanFilterValues } from "@/components/crm/customer-kanban-filters";
import { CustomerKanbanPanel } from "@/components/crm/customer-kanban-panel";
import { useUrlParams } from "@/components/crm/use-url-params";
import { MAP_EMPTY, mapCountLabel, shortAddress } from "@/lib/crm/customer-map-model";
import type { KanbanCard } from "@/lib/crm/customer-stage-model";
import type { CrmPerson } from "@/components/crm/crm-page-utils";

const MAP_HEIGHT = "h-[calc(100dvh-20rem)] min-h-[360px]";

const CustomerMap = dynamic(() => import("@/components/crm/customer-map").then((m) => m.CustomerMap), {
  ssr: false,
  loading: () => <div aria-busy="true" aria-label="Đang tải bản đồ" className={`${MAP_HEIGHT} w-full animate-pulse rounded-lg bg-slate-100`} />,
});

/** Thẻ cho panel xem nhanh (panel chỉ đọc tên, số deal đang mở, tương tác gần nhất từ thẻ — còn lại tự nạp). */
const cardOf = (p: CustomerMapPin): KanbanCard => ({
  id: p.id,
  name: p.name,
  code: p.code,
  ownerName: p.ownerName,
  openDeals: p.openDeals,
  lastInteractionAt: p.lastInteractionAt,
  canMove: p.canMove,
  latestComment: null,
  groupName: p.groupName,
  productLines: [],
});

export function CustomerMapBoard({ spaceId, members, data, filters, toolbar }: {
  spaceId: string;
  members: CrmPerson[];
  data: CustomerMapData;
  filters: CustomerKanbanFilterValues;
  /** Nhóm nút kiểu xem, đặt cuối thanh lọc như Kanban. */
  toolbar?: ReactNode;
}) {
  const router = useRouter();
  const { setParams, isPending } = useUrlParams();
  // Giữ bản chép thẻ lúc bấm: xoá vị trí trong panel làm ghim biến mất nhưng panel vẫn mở.
  const [panel, setPanel] = useState<KanbanCard | null>(null);

  const points: MapPoint[] = useMemo(
    () =>
      data.pins.map((p) => ({
        id: p.id,
        lat: p.lat,
        lng: p.lng,
        label: p.name,
        sub: [shortAddress(p.address), p.ownerName].filter(Boolean).join(" · ") || undefined,
        href: `/spaces/${spaceId}/customers/${p.id}`,
        color: p.color,
      })),
    [data.pins, spaceId],
  );

  function openPin(id: string) {
    const pin = data.pins.find((p) => p.id === id);
    if (pin) setPanel(cardOf(pin));
  }

  return (
    <div className="min-w-0 space-y-3">
      <p className="text-[12px] text-slate-500">
        Mỗi ghim là một khách đã đặt vị trí. Bấm ghim để xem nhanh, sửa thông tin và vị trí của khách.
      </p>

      <CustomerKanbanFilters members={members} data={data} filters={filters} setParams={setParams} toolbar={toolbar} />

      <div className={`min-w-0 space-y-2 ${isPending ? "opacity-60" : ""}`} aria-busy={isPending || undefined}>
        <p className="text-[13px] font-medium text-slate-700" aria-live="polite">{mapCountLabel(data.pins.length, data.total)}</p>
        {data.pins.length === 0 ? (
          <p className="rounded-lg border border-slate-200 bg-white px-4 py-10 text-center text-[13px] text-slate-500">{MAP_EMPTY}</p>
        ) : (
          <div className="relative min-w-0">
            <CustomerMap points={points} selectedId={panel?.id ?? null} onSelect={openPin} className={MAP_HEIGHT} />
          </div>
        )}
      </div>

      <CustomerKanbanPanel
        spaceId={spaceId}
        card={panel}
        members={members}
        groups={data.groups}
        productLines={data.productLines}
        stages={data.stages}
        // Bản đồ không chia cột theo stage → chỉ cần làm mới dữ liệu.
        onStageMoved={() => router.refresh()}
        onClose={() => setPanel(null)}
      />
    </div>
  );
}
