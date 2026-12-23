"use client";

import { useTranslations } from "next-intl";
import { useAppLocale } from "@/components/i18n/use-format";
import { formatVnd } from "@/lib/finance/finance-format";
import type { ClientServiceRow } from "@/lib/projects/client-project-server";
import { ClientNote, ClientTable, type ClientColumn } from "./client-ui";

// OGS-212 — tab Dịch vụ của dự án khách (W26): Dịch vụ · PIC · Việc mở · Quá hạn (+ Giá trị với CEO / Finance — máy chủ chỉ gửi khoá `value`
// cho người có quyền xem tiền). Việc mở / Quá hạn đếm theo Dịch vụ của việc trong dự án (việc người xem thấy).

export function ClientServicesTab({ rows, canSeeMoney }: { rows: ClientServiceRow[]; canSeeMoney: boolean }) {
  const t = useTranslations("components.projects.clientProject.services");
  const locale = useAppLocale();
  const columns: ClientColumn<ClientServiceRow>[] = [
    { key: "service", header: t("dichVu"), cell: (r) => r.serviceName, mobile: "title", className: "w-[34%]" },
    { key: "pic", header: t("pic"), cell: (r) => r.pic?.name ?? t("chuaGan") },
    { key: "open", header: t("viecMo"), cell: (r) => <span className="tabular-nums">{r.open}</span>, className: "w-[12%] text-right" },
    {
      key: "overdue",
      header: t("quaHan"),
      cell: (r) => <span className={r.overdue > 0 ? "font-semibold tabular-nums text-os-danger" : "tabular-nums"}>{r.overdue}</span>,
      className: "w-[12%] text-right",
    },
    ...(canSeeMoney
      ? [
          {
            key: "value",
            header: t("giaTri"),
            cell: (r: ClientServiceRow) => (r.value == null ? t("chuaNhap") : <span className="tabular-nums">{`${formatVnd(r.value, locale)} ₫`}</span>),
            className: "w-[20%] text-right",
          },
        ]
      : []),
  ];
  return (
    <div className="space-y-3" data-client-services>
      <ClientTable columns={columns} rows={rows} rowKey={(r) => r.key} ariaLabel={t("bangDichVu")} empty={t("chuaCoDichVu")} />
      <ClientNote>{t("ghiChuGiaTri")}</ClientNote>
    </div>
  );
}
