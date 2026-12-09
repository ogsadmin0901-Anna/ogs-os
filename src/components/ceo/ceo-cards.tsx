import Link from "next/link";
import type { ReactNode } from "react";
import {
  CEO_KIND_LABEL,
  CEO_KIND_SOURCE,
  CEO_NOT_AVAILABLE,
  CEO_REVENUE_REASON,
  ceoListHref,
  periodLabel,
  type CeoListKind,
  type CeoQuery,
} from "@/lib/ceo/ceo-overview-model";
import type { CardSummary, CeoOverview } from "@/lib/ceo/ceo-queries";

// 4 thẻ của tab Điều hành (OGS-36). Mỗi thẻ: tên, số, kỳ, nguồn, "Cập nhật lúc hh:mm". Không có nguồn → "Chưa có" (KHÔNG hiện 0),
// 0 thật vẫn hiện 0. Bấm số → danh sách chung đã lọc (giữ kỳ + bộ lọc trên URL). Thẻ thu chưa có nguồn → không bấm được.

type Filters = Pick<CeoQuery, "from" | "to" | "team" | "customer">;

function Shell({ title, children, footer }: { title: string; children: ReactNode; footer: ReactNode }) {
  return (
    <section className="flex min-h-[176px] flex-col rounded-xl border border-slate-200 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
      <h2 className="text-[13px] font-semibold text-slate-700">{title}</h2>
      <div className="mt-2 flex-1">{children}</div>
      <div className="mt-3 space-y-0.5 border-t border-slate-100 pt-2 text-[11px] text-slate-500">{footer}</div>
    </section>
  );
}

function Value({ kind, summary, q, label }: { kind: CeoListKind; summary: CardSummary; q: Filters; label?: string }) {
  if (!summary.available) {
    return (
      <div>
        {label && <div className="text-[11px] font-medium uppercase tracking-wide text-slate-500">{label}</div>}
        <div className="text-[22px] font-semibold text-slate-400">{CEO_NOT_AVAILABLE}</div>
        <div className="text-[12px] text-slate-500">– {summary.reason}</div>
      </div>
    );
  }
  return (
    <Link
      href={ceoListHref(q, kind)}
      className="group block rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40"
      aria-label={`${CEO_KIND_LABEL[kind]}: ${summary.count} — mở danh sách`}
    >
      {label && <div className="text-[11px] font-medium uppercase tracking-wide text-slate-500">{label}</div>}
      <div className={`text-[30px] font-bold leading-tight tabular-nums group-hover:text-blue-700 ${kind === "overdue" && summary.count > 0 ? "text-red-600" : "text-slate-900"}`}>
        {summary.count.toLocaleString("vi-VN")}
      </div>
      <div className="text-[12px] text-blue-600 group-hover:underline">Xem danh sách →</div>
    </Link>
  );
}

export function CeoCards({ overview, q }: { overview: CeoOverview; q: Filters }) {
  const period = `Kỳ: ${periodLabel(q)}`;
  const updated = `Cập nhật lúc ${overview.updatedAt}`;
  const { cards } = overview;
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <Shell
        title={CEO_KIND_LABEL.deals}
        footer={
          <>
            <div>{period} · Hạn ≤ ngày cuối kỳ (gồm quá hạn)</div>
            <div>Nguồn: {CEO_KIND_SOURCE.deals}</div>
            <div>{updated}</div>
          </>
        }
      >
        <Value kind="deals" summary={cards.deals} q={q} />
      </Shell>
      <Shell
        title={CEO_KIND_LABEL.projects}
        footer={
          <>
            <div>{period}</div>
            <div>Nguồn: {CEO_KIND_SOURCE.projects}</div>
            <div>{updated}</div>
          </>
        }
      >
        <Value kind="projects" summary={cards.projects} q={q} />
      </Shell>
      <Shell
        title="Task quá hạn / chờ duyệt"
        footer={
          <>
            <div>Quá hạn: {period} · Chờ duyệt: tại thời điểm xem</div>
            <div>Nguồn: {CEO_KIND_SOURCE.overdue}</div>
            <div>{updated}</div>
          </>
        }
      >
        <div className="grid grid-cols-2 gap-3">
          <Value kind="overdue" summary={cards.overdue} q={q} label="Quá hạn" />
          <Value kind="review" summary={cards.review} q={q} label="Chờ duyệt" />
        </div>
      </Shell>
      <Shell
        title="Dự kiến thu vs Đã đối soát"
        footer={
          <>
            <div>{period}</div>
            <div>Nguồn: chưa có</div>
            <div>{updated}</div>
          </>
        }
      >
        <div aria-disabled="true">
          <div className="text-[22px] font-semibold text-slate-400">{CEO_NOT_AVAILABLE}</div>
          <div className="text-[12px] text-slate-500">– {CEO_REVENUE_REASON}</div>
        </div>
      </Shell>
    </div>
  );
}
