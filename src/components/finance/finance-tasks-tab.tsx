"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { OsTable, SectionCard, StatusChip, type OsColumn, type StatusTone } from "@/components/os/os-ui";
import { ScreenEmpty } from "@/components/screen-state";
import { useFinFmt } from "@/components/finance/finance-ui";
import type { FinTaskRow } from "@/lib/finance/finance-v63-queries";

// Tab Tasks của /finance V6.3 (OGS-201): việc thuộc Không gian Finance — CÙNG bản ghi với màn Công việc (không sao chép). Bấm dòng → màn
// chi tiết việc của màn Công việc (sửa / duyệt ở đó; CEO duyệt việc FIN bằng nút Duyệt có sẵn — OGS-172).

const STATUS_TONE: Record<string, StatusTone> = {
  TODO: "gray",
  IN_PROGRESS: "blue",
  IN_REVIEW: "yellow",
  DONE: "green",
  BLOCKED: "red",
  CANCELLED: "gray",
};

export function FinanceTasksTab({ rows, total }: { rows: FinTaskRow[]; total: number }) {
  const t = useTranslations("components.finance.tasks");
  const tStatus = useTranslations("common.workStatusHrFin");
  const f = useFinFmt();
  if (rows.length === 0) return <ScreenEmpty title={t("chuaCoDuLieu")} hint={t("chuaCoDuLieuGoiY")} />;
  const columns: OsColumn<FinTaskRow>[] = [
    {
      key: "code",
      header: t("ma"),
      cell: (r) =>
        r.href ? (
          <Link href={r.href} className="font-semibold text-os-ink hover:underline">
            {r.code ?? "—"}
          </Link>
        ) : (
          <span className="font-semibold text-os-ink">{r.code ?? "—"}</span>
        ),
      mobileCell: (r) => r.code ?? "—",
    },
    { key: "title", header: t("ten"), mobile: "title", cell: (r) => <span className="line-clamp-2">{r.title}</span> },
    { key: "assignee", header: t("nguoiLam"), cell: (r) => r.assigneeName ?? t("chuaGan") },
    { key: "deadline", header: t("han"), cell: (r) => (r.deadline ? f.ymd(r.deadline) : <span className="text-slate-500">{t("chuaCoHan")}</span>) },
    { key: "status", header: t("trangThai"), mobile: "status", cell: (r) => <StatusChip label={tStatus(r.status)} tone={STATUS_TONE[r.status] ?? "gray"} /> },
  ];
  return (
    <SectionCard title={t("tieuDe")} subtitle={t("goiY", { shown: rows.length, total })}>
      <OsTable columns={columns} rows={rows} rowKey={(r) => r.id} openHref={(r) => r.href} mobileOpenLabel={t("moViec")} />
      <p className="mt-2 text-[11px] text-slate-500">{t("ghiChuHan")}</p>
      {total > rows.length && <p className="mt-1 text-[11px] text-slate-500">{t("conNua", { n: total - rows.length })}</p>}
    </SectionCard>
  );
}
