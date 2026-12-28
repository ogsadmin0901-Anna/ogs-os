"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { OsTable, type OsColumn } from "@/components/os/os-ui";
import type { CeoTaskRowView, CeoTasksTable } from "@/lib/ceo/ceo-tasks-model";
import { cn } from "@/lib/utils";
import { statusBadge } from "@/lib/work-item-status";
import { WORK_STAGE_META, WORK_STAGE_TONE_CLASS } from "@/lib/work-stage-model";

// 3 bảng của tab "Tasks Performance" (OGS-191): Việc của tôi · Việc nhóm · Việc Agent. Client component: cột của OsTable là hàm nên
// không truyền được từ server component — tab (server) chỉ truyền dữ liệu đã định dạng.
// OGS-320: mã + tên việc là link mở chi tiết việc (giống bảng Công việc); trạng thái / giai đoạn là badge nền nhạt như bảng Công
// việc (chỉ ở 3 bảng này); mọi ô 1 hàng (chữ dài cắt "…", rê chuột xem đủ).
// Bề rộng: cột Việc tự co theo chỗ còn lại (td w-full max-w-0 + chữ truncate) — không giữ bề rộng cố định, để cả bảng (kể cả cột ↗)
// vừa khung ở 1280px khi menu bên mở; các cột phụ có trần bề rộng nhỏ, mã / hạn / trạng thái theo bề rộng tự nhiên (w-px).

const DASH = "—";
const ONE_LINE = "whitespace-nowrap";
/** Cột co vừa nội dung (không nhận phần dư). */
const FIT = "w-px whitespace-nowrap";
/** Trần bề rộng của tên người (Người phụ trách / Agent / Người duyệt). */
const NAME_MAX = "max-w-[8rem]";
const BADGE = "inline-flex max-w-full items-center truncate whitespace-nowrap rounded border px-1.5 py-0.5 text-[11px] font-semibold";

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

function TitleCell({ row }: { row: CeoTaskRowView }) {
  const cls = "block truncate font-medium text-os-ink";
  if (!row.href) return <span title={row.title} className={cls}>{row.title}</span>;
  return (
    <Link href={row.href} title={row.title} className={cn(cls, "hover:text-os-accent-ink hover:underline")}>
      {row.title}
    </Link>
  );
}

function TruncCell({ text, max = "max-w-[9rem]" }: { text: string | null; max?: string }) {
  if (!text) return <>{DASH}</>;
  return (
    <span title={text} className={cn("block truncate", max)}>
      {text}
    </span>
  );
}

function Badge({ label, className }: { label: string; className: string }) {
  return (
    <span title={label} className={cn(BADGE, className)}>
      {label}
    </span>
  );
}

export function CeoTasksTableView({ table, rows }: { table: CeoTasksTable; rows: readonly CeoTaskRowView[] }) {
  const t = useTranslations("components.ceo.ceoTasks");
  const tStatus = useTranslations("common.workStatus");
  const tStage = useTranslations("common.workStage");

  const statusBadgeOf = (r: CeoTaskRowView) => <Badge label={tStatus(r.status as never)} className={statusBadge(r.status)} />;

  const code: OsColumn<CeoTaskRowView> = {
    key: "code",
    header: t("cols.ma"),
    className: FIT,
    cell: (r) => <CodeCell row={r} />,
    mobileCell: (r) => r.code,
  };
  const title: OsColumn<CeoTaskRowView> = {
    key: "title",
    header: t("cols.viec"),
    mobile: "title",
    // Nhận hết phần dư rồi co lại khi chật (max-w-0 bỏ bề rộng tối thiểu theo chữ); min-w giữ tối thiểu ~9rem để còn đọc được.
    className: "w-full min-w-[9rem] max-w-0",
    cell: (r) => <TitleCell row={r} />,
    // Thẻ điện thoại đã phủ link cả thẻ → chữ thường.
    mobileCell: (r) => r.title,
  };
  const context: OsColumn<CeoTaskRowView> = {
    key: "context",
    header: t("cols.nguCanh"),
    className: cn("text-os-muted", ONE_LINE),
    cell: (r) => <TruncCell text={r.context} />,
    mobileCell: (r) => r.context ?? DASH,
  };
  const due: OsColumn<CeoTaskRowView> = { key: "due", header: t("cols.hanVn"), className: cn(FIT, "tabular-nums"), cell: (r) => r.due || DASH };
  const status: OsColumn<CeoTaskRowView> = {
    key: "status",
    header: t("cols.trangThai"),
    mobile: "status",
    className: FIT,
    cell: statusBadgeOf,
  };
  const reviewer: OsColumn<CeoTaskRowView> = {
    key: "reviewer",
    header: t("cols.nguoiDuyet"),
    className: ONE_LINE,
    cell: (r) => <TruncCell text={r.reviewerName} max={NAME_MAX} />,
    mobileCell: (r) => r.reviewerName ?? DASH,
  };
  const assignee = (header: string): OsColumn<CeoTaskRowView> => ({
    key: "assignee",
    header,
    className: ONE_LINE,
    cell: (r) => <TruncCell text={r.assigneeName} max={NAME_MAX} />,
    mobileCell: (r) => r.assigneeName ?? DASH,
  });
  const stage: OsColumn<CeoTaskRowView> = {
    key: "stage",
    header: t("cols.giaiDoan"),
    mobile: "status",
    className: FIT,
    cell: (r) =>
      r.stage ? <Badge label={tStage(`${r.stage}.label` as never)} className={WORK_STAGE_TONE_CLASS[WORK_STAGE_META[r.stage].tone]} /> : statusBadgeOf(r),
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
