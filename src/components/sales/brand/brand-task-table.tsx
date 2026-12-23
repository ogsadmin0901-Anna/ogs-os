"use client";

import { useTranslations } from "next-intl";
import { OsTable, SectionCard, StatusChip, type OsColumn, type StatusTone } from "@/components/os/os-ui";
import { ScreenEmpty } from "@/components/screen-state";
import type { BrandTaskRow } from "@/lib/crm/brand-page-server";

// Tab Việc trước hợp đồng (Việc · Loại · Trạng thái) và Việc triển khai trước ký (Việc · PIC · Trạng thái) của trang Nhãn (OGS-211).
// Dữ liệu đã lọc ở máy chủ (brand-page-server.ts loadBrandTasks — việc người xem được xem). Bấm dòng mở chi tiết việc.
// Điện thoại: bảng tự chuyển thành thẻ (OsTable) — không tràn ngang.

const STATUS_TONE: Record<string, StatusTone> = {
  TODO: "gray",
  IN_PROGRESS: "blue",
  IN_REVIEW: "yellow",
  BLOCKED: "red",
  DONE: "green",
  CANCELLED: "gray",
};

export function BrandTaskTable({ rows, variant, title, note }: { rows: readonly BrandTaskRow[]; variant: "pre-contract" | "pre-sign"; title: string; note?: string }) {
  const t = useTranslations("components.sales.brandPage.tasks");
  const tStatus = useTranslations("common.workStatus");
  const columns: OsColumn<BrandTaskRow>[] = [
    {
      key: "title",
      header: t("viec"),
      mobile: "title",
      cell: (r) => (
        <span className="line-clamp-2 min-w-0 break-words">
          {r.code && <span className="mr-1.5 font-semibold text-os-muted">{r.code}</span>}
          {r.title}
        </span>
      ),
    },
    variant === "pre-contract"
      ? { key: "type", header: t("loai"), cell: (r) => r.type ?? "—" }
      : { key: "pic", header: t("pic"), cell: (r) => r.pic ?? "—" },
    {
      key: "status",
      header: t("trangThai"),
      mobile: "status",
      cell: (r) => <StatusChip label={tStatus(r.status as never)} tone={STATUS_TONE[r.status] ?? "gray"} />,
    },
  ];
  return (
    <SectionCard title={title} subtitle={note}>
      {rows.length === 0 ? (
        <ScreenEmpty title={t("chuaCoViec")} />
      ) : (
        <OsTable
          columns={columns}
          rows={rows}
          rowKey={(r) => r.id}
          openHref={(r) => `/spaces/${r.spaceId}/work-items/${r.id}`}
          openLabel={t("moViec")}
          mobileOpenLabel={t("moViec")}
        />
      )}
    </SectionCard>
  );
}
