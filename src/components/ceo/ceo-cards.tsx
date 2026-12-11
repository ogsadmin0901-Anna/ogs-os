import Link from "next/link";
import type { ReactNode } from "react";
import { CEO_NOT_AVAILABLE, ceoListHref, periodLabel, type CeoListKind, type CeoQuery } from "@/lib/ceo/ceo-overview-model";
import type { CardSummary, CeoOverview } from "@/lib/ceo/ceo-queries";
import { useTranslations } from "next-intl";
import { useFormat } from "@/components/i18n/use-format";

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
  const tlCeo = useTranslations("common.ceo");
  const tlCeoKind = useTranslations("common.ceoKind");
  const t = useTranslations("components.ceo.ceoCards");
  const fmt = useFormat();
  if (!summary.available) {
    return (
      <div>
        {label && <div className="text-[11px] font-medium uppercase tracking-wide text-slate-500">{label}</div>}
        <div className="text-[22px] font-semibold text-slate-400">{tlCeo("CEO_NOT_AVAILABLE")}</div>
        <div className="text-[12px] text-slate-500">– {summary.reason}</div>
      </div>
    );
  }
  return (
    <Link
      href={ceoListHref(q, kind)}
      className="group block rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40"
      aria-label={t("moDanhSach", { value: tlCeoKind(kind), count: summary.count })}
    >
      {label && <div className="text-[11px] font-medium uppercase tracking-wide text-slate-500">{label}</div>}
      <div className={`text-[30px] font-bold leading-tight tabular-nums group-hover:text-blue-700 ${kind === "overdue" && summary.count > 0 ? "text-red-600" : "text-slate-900"}`}>
        {fmt.number(summary.count)}
      </div>
      <div className="text-[12px] text-blue-600 group-hover:underline">{t("xemDanhSach")}</div>
    </Link>
  );
}

export function CeoCards({ overview, q }: { overview: CeoOverview; q: Filters }) {
  const tlCeoKind = useTranslations("common.ceoKind");
  const tlCeoKindSource = useTranslations("common.ceoKindSource");
  const tlCeo = useTranslations("common.ceo");
  const t = useTranslations("components.ceo.ceoCards");
  const fmt = useFormat();
  const period = t("ky", { value: periodLabel(q) });
  const updated = t("capNhatLuc", { updatedAt: overview.updatedAt });
  const { cards } = overview;
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <Shell
        title={tlCeoKind("deals")}
        footer={
          <>
            <div>{t("hanNgayCuoiKyGom", { period })}</div>
            <div>{t("nguon", { deals: tlCeoKindSource("deals") })}</div>
            <div>{updated}</div>
          </>
        }
      >
        <Value kind="deals" summary={cards.deals} q={q} />
      </Shell>
      <Shell
        title={tlCeoKind("projects")}
        footer={
          <>
            <div>{period}</div>
            <div>{t("nguon2", { projects: tlCeoKindSource("projects") })}</div>
            <div>{updated}</div>
          </>
        }
      >
        <Value kind="projects" summary={cards.projects} q={q} />
      </Shell>
      <Shell
        title={t("taskQuaHanChoDuyet")}
        footer={
          <>
            <div>{t("quaHanChoDuyetTai", { period })}</div>
            <div>{t("nguon3", { overdue: tlCeoKindSource("overdue") })}</div>
            <div>{updated}</div>
          </>
        }
      >
        <div className="grid grid-cols-2 gap-3">
          <Value kind="overdue" summary={cards.overdue} q={q} label={t("quaHan")} />
          <Value kind="review" summary={cards.review} q={q} label={t("choDuyet")} />
        </div>
        {/* OGS-118: số trên thẻ chỉ tính việc của Người; Admin có thêm dòng phụ việc của Agent AI. */}
        {overview.agentTasks && (
          <p className="mt-2 text-[11px] text-violet-700" data-agent-stats>
            {t("agentAiTask", { overdue: fmt.number(overview.agentTasks.overdue), review: overview.agentTasks.review === null ? "–" : fmt.number(overview.agentTasks.review) })}
          </p>
        )}
      </Shell>
      <Shell
        title={t("duKienThuVsDa")}
        footer={
          <>
            <div>{period}</div>
            <div>{t("nguonChuaCo")}</div>
            <div>{updated}</div>
          </>
        }
      >
        <div aria-disabled="true">
          <div className="text-[22px] font-semibold text-slate-400">{tlCeo("CEO_NOT_AVAILABLE")}</div>
          <div className="text-[12px] text-slate-500">– {tlCeo("CEO_REVENUE_REASON")}</div>
        </div>
      </Shell>
    </div>
  );
}
