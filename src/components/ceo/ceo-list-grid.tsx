"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { DataTable, type DataColumn } from "@/components/os/data-table";
import { StatusChip } from "@/components/os/os-ui";
import { fmtYmd, type CeoListRow } from "@/lib/ceo/ceo-overview-model";

// Bảng danh sách của 1 thẻ Tổng quan CEO (OGS-36) trên khung DataTable (OGS-74): sắp xếp trong trang đang xem, header + cột Mã cố
// định, chọn cột, ↑ ↓ + Enter mở bản ghi gốc. Điện thoại: thẻ (tên đậm · space · PIC · hạn · chip trạng thái), bấm thẻ mở.

export function CeoListGrid({ rows, dueLabel }: { rows: readonly CeoListRow[]; dueLabel: string }) {
  const t = useTranslations("components.ceo.ceoListTable");
  const columns: DataColumn<CeoListRow>[] = [
    {
      key: "code",
      header: t("ma"),
      mobile: "hide",
      className: "whitespace-nowrap font-mono text-[12px] text-slate-600",
      sortValue: (r) => r.code,
      cell: (r) => (
        <Link href={r.href} className="hover:text-blue-700 hover:underline">
          {r.code ?? "—"}
        </Link>
      ),
    },
    {
      key: "title",
      header: t("ten"),
      mobile: "title",
      className: "max-w-[360px]",
      sortValue: (r) => r.title,
      cell: (r) => (
        <Link href={r.href} className="line-clamp-2 font-medium text-slate-800 hover:text-blue-700 hover:underline">
          {r.title}
        </Link>
      ),
      mobileCell: (r) => (
        <>
          {r.code && <span className="mr-1.5 font-mono text-[13px] font-semibold text-slate-600">{r.code}</span>}
          {r.title}
        </>
      ),
    },
    { key: "space", header: t("space"), className: "whitespace-nowrap text-slate-600", sortValue: (r) => r.spaceName, cell: (r) => r.spaceName },
    {
      key: "pic",
      header: "PIC",
      className: "whitespace-nowrap text-slate-600",
      sortValue: (r) => r.picName,
      cell: (r) => r.picName ?? <span className="text-slate-400">{t("chuaCo")}</span>,
      mobileCell: (r) => (r.picName ? t("picValue", { value: r.picName }) : t("chuaCoPic")),
    },
    {
      key: "due",
      header: dueLabel,
      className: "whitespace-nowrap tabular-nums text-slate-600",
      sortValue: (r) => r.due,
      cell: (r) => (r.due ? fmtYmd(r.due) : <span className="text-slate-400">—</span>),
      mobileCell: (r) => (r.due ? t("dueValue", { label: dueLabel, value: fmtYmd(r.due) }) : null),
    },
    {
      key: "status",
      header: t("trangThai"),
      mobile: "status",
      className: "whitespace-nowrap text-slate-600",
      sortValue: (r) => r.status,
      cell: (r) => r.status,
      mobileCell: (r) => <StatusChip label={r.status} />,
    },
  ];
  return (
    <DataTable
      id="ceo-list"
      ariaLabel={t("danhSachBanGhi")}
      columns={columns}
      rows={rows}
      rowKey={(r) => r.id}
      rowHref={(r) => r.href}
      keyboard
      columnPicker
      minWidth="min-w-[720px]"
    />
  );
}
