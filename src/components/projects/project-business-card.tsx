"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { Pencil } from "lucide-react";
import { ClampText } from "@/components/ui/clamp-text";
import { EMPTY_VALUE, formatAmount, formatRange } from "@/lib/projects/format";
import type { ProjectDetail } from "@/lib/projects/types";
import { cn } from "@/lib/utils";
import type { EditFocus } from "./project-edit-dialog";
import { CHANNEL_LABEL } from "./project-business-fields";
import { ProjectCustomerText, ProjectNextMilestone, ProjectTaskCounts, ProjectTaskProgress } from "./project-prj-facts";
import { BLOCK_TITLE, CARD, FOCUS, SMALL_BUTTON, workItemHref } from "./project-ui";

// Khối "Thông tin dự án" đầu tab Tổng quan (OGS-35 PRJ-01): khách / Nội bộ, deal nguồn, dịch vụ / kênh, mục tiêu / KPI, NMV target,
// ngân sách đã duyệt, kỳ đo (có deal → lấy từ deal lúc bàn giao; không có deal → nhập trực tiếp ở hộp Sửa), tiến độ ghi rõ "theo task",
// số việc mở / xong / quá hạn, mốc tiếp theo.

function Fact({ label, children, wide = false }: { label: string; children: ReactNode; wide?: boolean }) {
  return (
    <div className={cn("min-w-0", wide && "sm:col-span-2")}>
      <dt className="text-[12px] font-medium text-slate-500">{label}</dt>
      <dd className="mt-0.5 min-w-0 text-[13px] text-slate-800">{children}</dd>
    </div>
  );
}

const empty = <span className="text-slate-500">{EMPTY_VALUE}</span>;

function money(value: number | null, currency: string | null): ReactNode {
  if (value === null) return empty;
  return <span className="tabular-nums">{formatAmount(value, !currency || currency === "VND" ? "đ" : currency)}</span>;
}

export function ProjectBusinessCard({ detail, onEdit }: { detail: ProjectDetail; onEdit: (focus: EditFocus) => void }) {
  const b = detail.business;
  const deal = b.sourceDeal;
  const period = formatRange(b.measureFrom, b.measureTo);
  const fromDeal = deal ? <span className="text-slate-500"> · từ deal</span> : null;
  return (
    <section data-project-business aria-labelledby="project-business-title" className={cn(CARD, "p-4 sm:p-5")}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id="project-business-title" className={BLOCK_TITLE}>
          Thông tin dự án
        </h3>
        {detail.canEdit && (
          <button type="button" data-project-business-edit onClick={() => onEdit("business")} className={cn(SMALL_BUTTON, "-my-1")}>
            <Pencil size={14} aria-hidden />
            Sửa
          </button>
        )}
      </div>
      <dl className="mt-3 grid gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-4">
        <Fact label="Khách hàng">
          <ProjectCustomerText p={detail} />
        </Fact>
        <Fact label="Deal nguồn">
          {deal ? (
            <Link href={workItemHref(deal.spaceId, deal.id)} className={cn("rounded text-blue-700 hover:underline", FOCUS)} data-project-source-deal={deal.id}>
              {deal.code && <span className="font-mono text-[12px] font-semibold">{deal.code} </span>}
              {deal.title}
            </Link>
          ) : (
            <span className="text-slate-500">Không có — nhập số trực tiếp</span>
          )}
        </Fact>
        <Fact label="Dịch vụ">{b.serviceCategory?.name ?? empty}</Fact>
        <Fact label="Kênh">{b.channel ? CHANNEL_LABEL[b.channel] : empty}</Fact>
        <Fact label="NMV target">
          {money(b.nmvTarget, "VND")}
          {b.nmvTarget !== null && fromDeal}
        </Fact>
        <Fact label="Ngân sách đã duyệt">
          {money(b.approvedBudget, b.budgetCurrency)}
          {b.approvedBudget !== null && fromDeal}
        </Fact>
        <Fact label="Kỳ đo">
          {period ? <span className="tabular-nums">{period}</span> : empty}
          {period && fromDeal}
        </Fact>
        <Fact label="Mốc tiếp theo">
          <ProjectNextMilestone p={detail} />
        </Fact>
        <Fact label="Tiến độ" wide>
          <span className="flex flex-wrap gap-x-3 gap-y-1">
            <ProjectTaskProgress p={detail} />
            <span className="text-slate-600">
              <ProjectTaskCounts p={detail} />
            </span>
          </span>
        </Fact>
        <Fact label="Mục tiêu / KPI" wide>
          {b.goalKpi ? <ClampText text={b.goalKpi} lines={4} className="text-[13px] leading-relaxed text-slate-800" /> : empty}
        </Fact>
      </dl>
    </section>
  );
}
