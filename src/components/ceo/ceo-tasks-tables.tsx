"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { OsTable, StatusChip, type OsColumn, type StatusTone } from "@/components/os/os-ui";
import type { CeoTaskRowView, CeoTasksTable } from "@/lib/ceo/ceo-tasks-model";
import { WORK_STAGE_META } from "@/lib/work-stage-model";

// 3 bảng của tab "Tasks Performance" (OGS-191): Việc của tôi · Việc nhóm · Việc Agent. Client component: cột của OsTable là hàm nên
// không truyền được từ server component — tab (server) chỉ truyền dữ liệu đã định dạng. Mã việc bấm mở chi tiết việc.

const STATUS_TONE: Record<string, StatusTone> = {
  TODO: "gray",
  IN_PROGRESS: "blue",
  IN_REVIEW: "yellow",
  DONE: "green",
  BLOCKED: "red",
  CANCELLED: "gray",
};

const STAGE_TONE: Record<string, StatusTone> = { gray: "gray", blue: "blue", purple: "yellow", orange: "yellow", red: "red", green: "green" };

const DASH = "—";

function CodeCell({ row }: { row: CeoTaskRowView }) {
  // OGS-331: chưa có mã TASK → gạch ngang (không hiện khoá KEY-n).
  if (!row.code) return <span className="text-[12px] text-os-muted">{DASH}</span>;
  if (!row.href) return <span className="whitespace-nowrap font-mono text-[12px] text-os-ink">{row.code}</span>;
  return (
    <Link href={row.href} className="whitespace-nowrap font-mono text-[12px] font-semibold text-os-accent-ink hover:underline">
      {row.code}
    </Link>
  );
}

export function CeoTasksTableView({ table, rows }: { table: CeoTasksTable; rows: readonly CeoTaskRowView[] }) {
  const t = useTranslations("components.ceo.ceoTasks");
  const tStatus = useTranslations("common.workStatus");
  const tStage = useTranslations("common.workStage");

  const code: OsColumn<CeoTaskRowView> = {
    key: "code",
    header: t("cols.ma"),
    className: "w-[110px]",
    cell: (r) => <CodeCell row={r} />,
    mobileCell: (r) => r.code,
  };
  const title: OsColumn<CeoTaskRowView> = {
    key: "title",
    header: t("cols.viec"),
    mobile: "title",
    className: "min-w-[200px]",
    cell: (r) => <span className="font-medium text-os-ink">{r.title}</span>,
  };
  const context: OsColumn<CeoTaskRowView> = { key: "context", header: t("cols.nguCanh"), className: "min-w-[140px] text-os-muted", cell: (r) => r.context ?? DASH };
  const due: OsColumn<CeoTaskRowView> = { key: "due", header: t("cols.hanVn"), className: "whitespace-nowrap tabular-nums", cell: (r) => r.due || DASH };
  const status: OsColumn<CeoTaskRowView> = {
    key: "status",
    header: t("cols.trangThai"),
    mobile: "status",
    cell: (r) => <StatusChip label={tStatus(r.status as never)} tone={STATUS_TONE[r.status] ?? "gray"} />,
  };
  const reviewer: OsColumn<CeoTaskRowView> = { key: "reviewer", header: t("cols.nguoiDuyet"), cell: (r) => r.reviewerName ?? DASH };
  const assignee = (header: string): OsColumn<CeoTaskRowView> => ({ key: "assignee", header, cell: (r) => r.assigneeName ?? DASH });
  const stage: OsColumn<CeoTaskRowView> = {
    key: "stage",
    header: t("cols.giaiDoan"),
    mobile: "status",
    cell: (r) =>
      r.stage ? (
        <StatusChip label={tStage(`${r.stage}.label` as never)} tone={STAGE_TONE[WORK_STAGE_META[r.stage].tone] ?? "gray"} />
      ) : (
        <StatusChip label={tStatus(r.status as never)} tone={STATUS_TONE[r.status] ?? "gray"} />
      ),
  };

  const columns: OsColumn<CeoTaskRowView>[] =
    table === "mine"
      ? [code, title, context, due, status, reviewer]
      : table === "team"
        ? [code, title, assignee(t("cols.nguoiPhuTrach")), context, due, status, reviewer]
        : [code, title, assignee(t("cols.agent")), stage];

  return (
    <OsTable
      id={`ceo-tasks-${table}`}
      columns={columns}
      rows={rows}
      rowKey={(r) => r.id}
      openHref={(r) => r.href}
      empty={<p className="py-6 text-center text-[13px] text-os-muted">{t("empty")}</p>}
    />
  );
}
