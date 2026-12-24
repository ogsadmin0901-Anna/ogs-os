"use client";

import { useTranslations } from "next-intl";
import { OsTable, type OsColumn } from "@/components/os/os-ui";
import { ScreenEmpty } from "@/components/screen-state";
import type { SystemSpaceRow } from "@/lib/spaces/space-config-model";

// Tab "Không gian" của trang Hệ thống (OGS-238): mọi space (tên VI · mã · số thành viên). Bấm dòng / nút Cài đặt → trang cài đặt của space
// (thông tin chung, vai trò & phân quyền, loại việc, trường, bố cục, menu… + thành viên). Chỉ CEO / Admin — trang Hệ thống đã chặn.

export function SystemSpacesPanel({ rows }: { rows: SystemSpaceRow[] }) {
  const t = useTranslations("components.dataHub.spaces");
  const columns: OsColumn<SystemSpaceRow>[] = [
    {
      key: "name",
      header: t("ten"),
      mobile: "title",
      sortValue: (r) => r.name,
      cell: (r) => (
        <span className="flex min-w-0 flex-col">
          <span className="font-semibold text-os-ink">{r.name}</span>
          {r.storedName && <span className="text-[11px] text-slate-500">{t("tenDat", { name: r.storedName })}</span>}
        </span>
      ),
      mobileCell: (r) => r.name,
    },
    {
      key: "key",
      header: t("ma"),
      mobile: "status",
      sortValue: (r) => r.key,
      cell: (r) => <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] font-medium text-slate-700">{r.key}</span>,
      mobileCell: (r) => r.key,
    },
    {
      key: "members",
      header: t("thanhVien"),
      className: "text-right tabular-nums",
      sortValue: (r) => r.memberCount ?? -1,
      cell: (r) => (r.memberCount === null ? "—" : r.memberCount),
      mobileCell: (r) => (r.memberCount === null ? null : `${t("thanhVien")}: ${r.memberCount}`),
    },
  ];
  return (
    <section data-system-spaces className="min-w-0 space-y-3">
      <p className="text-[13px] text-os-muted">{t("note")}</p>
      <OsTable
        columns={columns}
        rows={rows}
        rowKey={(r) => r.id}
        openHref={(r) => r.href}
        openLabel={t("caiDat")}
        mobileOpenLabel={t("moCaiDat")}
        empty={<ScreenEmpty title={t("trong")} hint={t("trongGoiY")} />}
      />
    </section>
  );
}
