"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { ScreenEmpty, ScreenNoResults } from "@/components/screen-state";
import { personColor } from "@/components/spaces/calendar/calendar-colors";
import { ClientsTabsBar } from "@/components/clients/clients-nav";
import { ClientsCard, ClientsTable, type ClientsColumn } from "@/components/clients/clients-ui";
import { WorkFilterBar, WorkList } from "@/components/clients/clients-work-tree";
import { applyTemplateHref, commerceTabHref } from "@/lib/crm/clients-screen-model";
import { GROWTH_SOURCES, GROWTH_SOURCE_LABEL, defaultGrowthSource, type GrowthSource } from "@/lib/crm/growth-source-model";
import {
  EMPTY_TREE_FILTER,
  buildWorkList,
  countBySource,
  filterTreeTasks,
  isTreeFiltered,
  treePeople,
  type WorkTreeData,
  type WorkTreeFilter,
} from "@/lib/crm/clients-work-tree-model";
import type { LiveShiftRow } from "@/lib/crm/clients-work-tree-server";
import type { Ymd } from "@/lib/calendar-time";
import { cn } from "@/lib/utils";

// Tab "Vận hành thương mại" (OGS-247, Mockup Phần 5 — chỉ CEO, Commercial Manager, Commercial Staff; Finance không có tab, máy chủ không dựng).
//  - Tab con "Tất cả · n" + 7 nguồn "E-commerce · n"… (?source= trên URL); n = việc chính + việc con của nguồn trong phạm vi khách của vai.
//  - "+ Tạo việc" chọn sẵn nguồn đang xem (Tất cả → E-commerce); "Áp mẫu việc" (CEO, Manager) mở màn W08 cho nguồn đang xem.
//  - Tab Livestream: thẻ "Lịch Livestream" (ca live gắn việc Livestream); OGS-299: điện thoại là bảng gọn 3 cột.
//  - Bộ lọc: Nhãn hàng · Từ ngày / Đến ngày (mặc định tháng hiện tại, theo hạn việc) · Tìm việc · PIC · Trạng thái · Nguồn (chỉ tab Tất cả).
//    Không có ô chọn Khách hàng. OGS-277: thanh lọc gọn (ô tìm + nút Lọc mở tấm lọc, chip) và danh sách phẳng xếp theo hạn như Danh mục
//    việc; mặc định ẩn việc Hoàn thành / Đã hủy. Tab Tất cả chỉ việc đã gắn nguồn, tab nguồn ẩn chip Nguồn tăng trưởng.
// OGS-356: nay là chế độ "Vận hành thương mại" của tab Công việc (?tab=work&service=all|<nguồn>), theo khách đang chọn ở khung chung và khối việc
// của vai (Tài chính xem được — chỉ khối FIN, không Áp mẫu). "+ Tạo việc" là nút chính đầu màn (chọn sẵn nguồn đang xem).

const ddmmyyyy = (ymd: string) => `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}/${ymd.slice(0, 4)}`;

export function ClientsCommerceTab({
  spaceId,
  customerId,
  source,
  data,
  liveShifts,
  monthDefaults,
  today,
  canManage,
  hasCustomers,
}: {
  spaceId: string;
  /** Khách đang chọn ở khung chung (giữ khi đổi nguồn); null = Tất cả. */
  customerId: string | null;
  /** Tab con đang xem (null = Tất cả). */
  source: GrowthSource | null;
  data: WorkTreeData;
  liveShifts: readonly LiveShiftRow[];
  /** Ngày đầu / cuối tháng hiện tại (giờ VN) — mặc định Từ ngày / Đến ngày. */
  monthDefaults: { from: Ymd; to: Ymd };
  /** Hôm nay (giờ VN) — tô đỏ / xếp việc trễ hạn. */
  today: Ymd;
  /** Áp mẫu việc: CEO, Commercial Manager. */
  canManage: boolean;
  hasCustomers: boolean;
}) {
  const t = useTranslations("components.clients.commerce");
  const tTree = useTranslations("components.clients.tree");
  const defaults: WorkTreeFilter = useMemo(() => ({ ...EMPTY_TREE_FILTER, from: monthDefaults.from, to: monthDefaults.to }), [monthDefaults.from, monthDefaults.to]);
  const [filter, setFilter] = useState<WorkTreeFilter>(defaults);
  const counts = useMemo(() => countBySource(data.tasks), [data.tasks]);
  const effective = useMemo<WorkTreeFilter>(() => (source ? { ...filter, source } : filter), [filter, source]);
  const shown = useMemo(() => filterTreeTasks(data, effective, true), [data, effective]);
  const rows = useMemo(() => buildWorkList(data, shown, today), [data, shown, today]);
  const scoped = useMemo(() => data.tasks.filter((task) => (source ? task.source === source : task.source !== null)), [data.tasks, source]);
  const people = useMemo(() => treePeople(scoped), [scoped]);
  const brandOptions = useMemo(
    () =>
      [...data.brands]
        .sort((a, b) => a.name.localeCompare(b.name, "vi"))
        .map((b) => ({ id: b.id, label: `${b.name} · ${b.customerName}` })),
    [data.brands],
  );
  const target = defaultGrowthSource(source);
  const subTabs = [
    { key: "all" as const, href: commerceTabHref(spaceId, null, customerId), label: t("tabTatCa", { n: counts.all }) },
    ...GROWTH_SOURCES.map((s) => ({ key: s, href: commerceTabHref(spaceId, s, customerId), label: `${GROWTH_SOURCE_LABEL[s]} · ${counts[s]}` })),
  ];
  const live = source === "livestream" ? liveShifts.filter((l) => (!filter.from || l.day >= filter.from) && (!filter.to || l.day <= filter.to)) : [];

  return (
    <div className="space-y-[var(--os-block-gap)]">
      <ClientsTabsBar ariaLabel={t("cacNguon")} active={source ?? "all"} tabs={subTabs} small />

      {canManage && (
        <div className="flex flex-wrap gap-2">
          <Link
            href={applyTemplateHref(spaceId, target)}
            className="inline-flex h-9 items-center rounded-lg border border-os-line bg-os-surface px-3 text-[13px] font-medium text-os-ink hover:bg-os-page"
          >
            {t("apMauViec")}
          </Link>
        </div>
      )}

      {source === "livestream" && <LiveScheduleCard shifts={live} />}

      <WorkFilterBar
        value={filter}
        onChange={setFilter}
        onReset={() => setFilter(defaults)}
        people={people}
        resultCount={rows.length}
        fields={{ brands: brandOptions, dates: true, source: source === null }}
      />

      {!hasCustomers ? (
        <ScreenEmpty title={tTree("khongCoKhach")} />
      ) : scoped.length === 0 ? (
        <ScreenEmpty title={t("chuaCoViecNguon")} />
      ) : rows.length === 0 ? (
        <ScreenNoResults title={tTree("khongCoViecPhuHop")} hint={isTreeFiltered(filter, defaults) ? undefined : t("ngoaiKhoangNgay")} onClear={() => setFilter({ ...defaults, from: "", to: "" })} />
      ) : (
        <WorkList spaceId={spaceId} rows={rows} showSource={source === null} sourceLinks data={data} showArchived={filter.showArchived} />
      )}
      {data.truncated && <p className="text-[12px] text-os-muted">{tTree("quaNhieuViec")}</p>}
      <div className="space-y-1 text-[12px] text-os-muted">
        <p>{t("ghiChu1")}</p>
        <p>{t("ghiChu2")}</p>
      </div>
    </div>
  );
}

/**
 * Thẻ "Lịch Livestream" (OGS-247): ca live gắn việc nguồn Livestream — bảng Ngày · Giờ · Kênh · Nhãn hàng · PIC · Loại; điện thoại (OGS-299)
 * bảng gọn 3 cột. OGS-360: dùng lại ở Tab 4 Công việc (chip Livestream), nơi gọi đã lọc ca theo kỳ.
 */
export function LiveScheduleCard({ shifts }: { shifts: readonly LiveShiftRow[] }) {
  const t = useTranslations("components.clients.commerce");
  const picCell = (l: LiveShiftRow, max?: string) =>
    l.pic ? (
      <span className={cn("inline-flex max-w-full items-center gap-1.5", max)}>
        <span aria-hidden className={cn("inline-block size-2 shrink-0 rounded-full", personColor(l.pic.id).dot)} />
        <span className="min-w-0 truncate">{l.pic.name}</span>
      </span>
    ) : (
      <span className="text-os-muted">—</span>
    );
  const liveColumns: ClientsColumn<LiveShiftRow>[] = [
    { key: "day", header: t("ngay"), cell: (l) => ddmmyyyy(l.day) },
    { key: "time", header: t("gio"), cell: (l) => l.time },
    // Ca live chưa có trường kênh / loại live — hiện "—" (xem báo cáo OGS-247).
    { key: "channel", header: t("kenh"), cell: () => <span className="text-os-muted">—</span> },
    { key: "brand", header: t("nhanHang"), cell: (l) => l.brandName ?? <span className="text-os-muted">—</span> },
    { key: "pic", header: t("pic"), cell: (l) => picCell(l) },
    { key: "type", header: t("loai"), cell: () => <span className="text-os-muted">—</span> },
  ];
  // OGS-299 — điện thoại: bảng gọn 3 cột Ngày (giờ nhỏ xám dưới) · Nhãn hàng · PIC; bấm dòng mở phần xem đủ ngay dưới.
  const liveCompactColumns: ClientsColumn<LiveShiftRow>[] = [
    {
      key: "day",
      header: t("ngay"),
      cell: (l) => (
        <span className="block leading-tight">
          <span className="block font-semibold tabular-nums text-os-ink">{ddmmyyyy(l.day)}</span>
          <span className="mt-0.5 block truncate text-[12px] tabular-nums text-os-muted">{l.time}</span>
        </span>
      ),
    },
    {
      key: "brand",
      header: t("nhanHang"),
      cell: (l) =>
        l.brandName ? (
          <span className="block max-w-[110px] truncate" title={l.brandName}>
            {l.brandName}
          </span>
        ) : (
          <span className="text-os-muted">—</span>
        ),
    },
    { key: "pic", header: t("pic"), cell: (l) => picCell(l, "max-w-[96px]") },
  ];
  return (
    <ClientsCard title={t("lichLivestream")}>
      {shifts.length === 0 ? (
        <p data-screen-state="empty" className="py-3 text-[13px] text-os-muted">
          {t("chuaCoCaLive")}
        </p>
      ) : (
        <ClientsTable
          ariaLabel={t("lichLivestream")}
          rows={[...shifts]}
          rowKey={(l) => l.id}
          columns={liveColumns}
          compact={{ columns: liveCompactColumns }}
        />
      )}
      <p className="mt-3 text-[12px] text-os-muted">{t("ghiChuLive")}</p>
    </ClientsCard>
  );
}
