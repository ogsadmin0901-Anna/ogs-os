"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import type { WorkItemStatus } from "@prisma/client";
import { useFormat } from "@/components/i18n/use-format";
import { AiChip } from "@/components/work-kind/assignee-kind-switch";
import { cn } from "@/lib/utils";
import { allWorkItemHref, type AllWorkGroup, type AllWorkRow, type AllWorkSection } from "@/lib/all-work/all-work-model";
import type { Ymd } from "@/lib/calendar-time";

// Danh sách "Tất cả việc" (OGS-141): máy tính (≥ md) = bảng, điện thoại = thẻ. Bấm 1 việc → trang chi tiết chỉ xem (/all-work/<id>).
// Mỗi dòng: mã, tiêu đề, không gian, khách hàng, dự án, người làm ("Chưa gán" nếu trống), trạng thái, hạn.

export const STATUS_CHIP: Record<WorkItemStatus, string> = {
  TODO: "bg-slate-100 text-slate-700",
  IN_PROGRESS: "bg-blue-50 text-blue-700",
  DONE: "bg-emerald-50 text-emerald-700",
  IN_REVIEW: "bg-violet-50 text-violet-700",
  BLOCKED: "bg-red-50 text-red-700",
  CANCELLED: "bg-slate-50 text-slate-500 line-through",
};

const OPEN_STATUSES = new Set<WorkItemStatus>(["TODO", "IN_PROGRESS", "IN_REVIEW", "BLOCKED"]);
const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40";

export function StatusChip({ status }: { status: WorkItemStatus }) {
  const tStatus = useTranslations("common.workStatus");
  return <span className={cn("inline-flex whitespace-nowrap rounded px-1.5 py-0.5 text-[11px] font-semibold", STATUS_CHIP[status])}>{tStatus(status)}</span>;
}

function Deadline({ row, today }: { row: AllWorkRow; today: Ymd }) {
  const fmt = useFormat();
  if (!row.deadline) return <span className="text-slate-400">—</span>;
  const late = row.deadline < today && OPEN_STATUSES.has(row.status);
  const isToday = row.deadline === today && OPEN_STATUSES.has(row.status);
  return (
    <span className={cn("whitespace-nowrap tabular-nums", late ? "font-semibold text-red-600" : isToday ? "font-semibold text-amber-700" : "text-slate-700")}>
      {fmt.date(row.deadline)}
    </span>
  );
}

function Assignee({ row, agentIds }: { row: AllWorkRow; agentIds: ReadonlySet<string> }) {
  const t = useTranslations("components.allWork.allWorkList");
  if (!row.assignee) return <span className="font-medium italic text-amber-700">{t("chuaGan")}</span>;
  return (
    <span className="inline-flex min-w-0 items-center gap-1">
      <span className="truncate">{row.assignee.name}</span>
      {agentIds.has(row.assignee.id) && <AiChip />}
    </span>
  );
}

const dash = (v: { name: string } | null) => v?.name ?? "—";

function SectionHeader({ section, group }: { section: AllWorkSection; group: AllWorkGroup }) {
  const t = useTranslations("components.allWork.allWorkList");
  if (group === "none") return null;
  const name = section.name ?? (group === "assignee" ? t("chuaGan") : t("khongCoKhachHang"));
  return (
    <h3 className="flex items-center gap-2 px-1 pb-1 pt-3 text-[13px] font-semibold text-slate-800" data-all-work-group>
      <span className={cn("truncate", section.name === null && "italic text-slate-600")}>{name}</span>
      <span className="rounded-full bg-slate-100 px-2 text-[11px] font-semibold tabular-nums text-slate-600">{section.total}</span>
    </h3>
  );
}

function DesktopTable({ rows, today, agentIds }: { rows: readonly AllWorkRow[]; today: Ymd; agentIds: ReadonlySet<string> }) {
  const t = useTranslations("components.allWork.allWorkList");
  return (
    <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
      <table className="w-full min-w-[960px] table-fixed text-left text-[13px]">
        <colgroup>
          <col className="w-[96px]" />
          <col />
          <col className="w-[130px]" />
          <col className="w-[140px]" />
          <col className="w-[140px]" />
          <col className="w-[140px]" />
          <col className="w-[104px]" />
          <col className="w-[96px]" />
        </colgroup>
        <thead className="bg-slate-50/80 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
          <tr>
            <th scope="col" className="px-3 py-2">{t("ma")}</th>
            <th scope="col" className="px-3 py-2">{t("tieuDe")}</th>
            <th scope="col" className="px-3 py-2">{t("khongGian")}</th>
            <th scope="col" className="px-3 py-2">{t("khachHang")}</th>
            <th scope="col" className="px-3 py-2">{t("duAn")}</th>
            <th scope="col" className="px-3 py-2">{t("nguoiLam")}</th>
            <th scope="col" className="px-3 py-2">{t("trangThai")}</th>
            <th scope="col" className="px-3 py-2">{t("han")}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map((row) => (
            <tr key={row.id} className="hover:bg-slate-50" data-all-work-row={row.key ?? row.id}>
              <td className="truncate px-3 py-2 font-mono text-[12px] font-semibold text-slate-500">{row.key ?? "—"}</td>
              <td className="px-3 py-2">
                <Link href={allWorkItemHref(row.id)} className={cn("line-clamp-2 font-medium text-slate-900 hover:text-blue-700 hover:underline", FOCUS)}>
                  {row.title}
                </Link>
              </td>
              <td className="truncate px-3 py-2 text-slate-600">{row.space.name}</td>
              <td className="truncate px-3 py-2 text-slate-600">{dash(row.customer)}</td>
              <td className="truncate px-3 py-2 text-slate-600">{dash(row.project)}</td>
              <td className="px-3 py-2 text-slate-700">
                <Assignee row={row} agentIds={agentIds} />
              </td>
              <td className="px-3 py-2">
                <StatusChip status={row.status} />
              </td>
              <td className="px-3 py-2">
                <Deadline row={row} today={today} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function MobileCards({ rows, today, agentIds }: { rows: readonly AllWorkRow[]; today: Ymd; agentIds: ReadonlySet<string> }) {
  const t = useTranslations("components.allWork.allWorkList");
  return (
    <ul className="space-y-2">
      {rows.map((row) => (
        <li key={row.id} data-all-work-row={row.key ?? row.id}>
          <Link
            href={allWorkItemHref(row.id)}
            className={cn("block rounded-xl border border-slate-200 bg-white p-3 active:bg-slate-50", FOCUS)}
          >
            <div className="flex items-center justify-between gap-2 text-[12px]">
              <span className="truncate font-mono font-semibold text-slate-500">{row.key ?? "—"}</span>
              <span className="truncate text-slate-500">{row.space.name}</span>
            </div>
            <p className="mt-1 line-clamp-2 text-[15px] font-medium text-slate-900">{row.title}</p>
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px]">
              <StatusChip status={row.status} />
              <span className="inline-flex items-center gap-1 text-slate-500">
                {t("han")}: <Deadline row={row} today={today} />
              </span>
            </div>
            <dl className="mt-2 grid grid-cols-[auto_minmax(0,1fr)] gap-x-2 gap-y-0.5 text-[13px]">
              <dt className="text-slate-500">{t("nguoiLam")}</dt>
              <dd className="min-w-0 text-slate-700">
                <Assignee row={row} agentIds={agentIds} />
              </dd>
              <dt className="text-slate-500">{t("khachHang")}</dt>
              <dd className="truncate text-slate-700">{dash(row.customer)}</dd>
              <dt className="text-slate-500">{t("duAn")}</dt>
              <dd className="truncate text-slate-700">{dash(row.project)}</dd>
            </dl>
          </Link>
        </li>
      ))}
    </ul>
  );
}

export function AllWorkList({
  sections,
  group,
  today,
  agentIds,
}: {
  sections: readonly AllWorkSection[];
  group: AllWorkGroup;
  today: Ymd;
  agentIds: ReadonlySet<string>;
}) {
  return (
    <div className="space-y-1">
      {sections.map((section) => (
        <section key={section.key ?? "__none"} aria-label={section.name ?? undefined}>
          <SectionHeader section={section} group={group} />
          <div className="hidden md:block">
            <DesktopTable rows={section.rows} today={today} agentIds={agentIds} />
          </div>
          <div className="md:hidden">
            <MobileCards rows={section.rows} today={today} agentIds={agentIds} />
          </div>
        </section>
      ))}
    </div>
  );
}
