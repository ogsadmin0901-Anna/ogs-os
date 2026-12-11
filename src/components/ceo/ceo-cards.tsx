import Link from "next/link";
import type { ReactNode } from "react";
import {
  ceoListHref,
  customerStatusHref,
  periodLabel,
  type BreakdownRow,
  type CeoListKind,
  type CeoQuery,
  type CustomerStatusRow,
  type CustomerSummary,
} from "@/lib/ceo/ceo-overview-model";
import type { CardSummary, CeoOverview } from "@/lib/ceo/ceo-queries";
import { profileStatusLabelKey } from "@/lib/crm/customer-catalog-model";
import { statusChipColors } from "@/lib/crm/status-color-model";
import { StatusDot } from "@/components/crm/status-chip";
import { useTranslations } from "next-intl";
import { useFormat } from "@/components/i18n/use-format";
import { UNASSIGNED_WORK_HREF } from "@/lib/all-work/all-work-model";

// Tab Điều hành (OGS-36): khối Khách hàng (OGS-135 — đứng đầu, rộng gấp đôi) + 4 thẻ. Mỗi thẻ: tên, số, kỳ, nguồn, "Cập nhật lúc
// hh:mm". Không có nguồn → "Chưa có" (KHÔNG hiện 0), 0 thật vẫn hiện 0. Bấm số → danh sách chung đã lọc (giữ kỳ + bộ lọc trên URL).
// Thẻ thu chưa có nguồn → không bấm được. Mọi chữ lấy từ messages VI / EN (OGS-135).

type Filters = Pick<CeoQuery, "from" | "to" | "team" | "customer">;

function Shell({ title, children, footer, className = "" }: { title: string; children: ReactNode; footer: ReactNode; className?: string }) {
  return (
    <section className={`flex min-h-[176px] flex-col rounded-xl border border-slate-200 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] ${className}`}>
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
        <div className="text-[12px] text-slate-500">– {tlCeo(summary.reasonKey)}</div>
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

/** Tên trạng thái: 7 trạng thái chuẩn hiện theo ngôn ngữ (common.profileStatusName); tên space tự đặt giữ nguyên. */
function useStatusName() {
  const tlStatus = useTranslations("common.profileStatusName");
  const t = useTranslations("components.ceo.ceoCards");
  return (row: CustomerStatusRow): string => {
    if (row.name === null) return t("chuaCoTrangThai");
    const key = profileStatusLabelKey(row.name);
    return key ? tlStatus(key) : row.name;
  };
}

function StatusLine({ row }: { row: CustomerStatusRow }) {
  const t = useTranslations("components.ceo.ceoCards");
  const fmt = useFormat();
  const statusName = useStatusName();
  const name = statusName(row);
  const content = (
    <>
      <span className="flex min-w-0 items-center gap-2">
        <StatusDot color={row.color} className="h-2 w-2" />
        <span className={`truncate ${row.name === null ? "italic text-slate-500" : "text-slate-700"}`}>{name}</span>
      </span>
      <span className="h-1.5 overflow-hidden rounded-full bg-slate-100" aria-hidden>
        <span className="block h-full rounded-full" style={{ width: `${row.percent}%`, backgroundColor: statusChipColors(row.color).dot }} />
      </span>
      <span className="text-right font-semibold tabular-nums text-slate-900">{fmt.number(row.count)}</span>
      <span className="text-right tabular-nums text-slate-500">{row.percent}%</span>
    </>
  );
  const grid = "grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)_2.5rem_2.5rem] items-center gap-2 rounded-md px-1.5 py-1 text-[12px] sm:grid-cols-[minmax(0,11rem)_minmax(0,1fr)_3rem_3rem]";
  if (!row.target) return <li className={grid}>{content}</li>;
  return (
    <li>
      <Link
        href={customerStatusHref(row.target)}
        className={`${grid} transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40`}
        aria-label={t("moDanhSachKhach", { name, count: row.count })}
      >
        {content}
      </Link>
    </li>
  );
}

function Breakdown({ title, rows, noneLabel }: { title: string; rows: readonly BreakdownRow[]; noneLabel: string }) {
  const t = useTranslations("components.ceo.ceoCards");
  const fmt = useFormat();
  return (
    <div className="min-w-0">
      <h3 className="text-[11px] font-medium uppercase tracking-wide text-slate-500">{title}</h3>
      {rows.length === 0 ? (
        <p className="mt-1 text-[12px] text-slate-400">–</p>
      ) : (
        <ul className="mt-1 space-y-0.5 text-[12px]">
          {rows.map((r, i) => (
            <li key={`${r.kind}-${i}`} className="flex items-center justify-between gap-2">
              <span className={`truncate ${r.kind === "item" ? "text-slate-700" : "italic text-slate-500"}`}>
                {r.kind === "item" ? r.label : r.kind === "other" ? t("khac") : noneLabel}
              </span>
              <span className="shrink-0 tabular-nums text-slate-900">{fmt.number(r.count)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Khối Khách hàng (OGS-135): tổng khách hiện có, khách mới trong kỳ, số khách theo trạng thái hồ sơ (bấm → danh sách đã lọc), tách theo PIC / nguồn. */
function CustomerBlock({ summary, period, updated }: { summary: CustomerSummary; period: string; updated: string }) {
  const t = useTranslations("components.ceo.ceoCards");
  const fmt = useFormat();
  return (
    <Shell
      title={t("khachHang")}
      className="sm:col-span-2"
      footer={
        <>
          <div>{t("cachDemKhach", { period })}</div>
          <div>{t("nguonKhach")}</div>
          <div>{updated}</div>
        </>
      }
    >
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1" data-customer-total>
        <span className="text-[30px] font-bold leading-tight tabular-nums text-slate-900" aria-label={t("tongKhachAria", { count: summary.total })}>
          {fmt.number(summary.total)}
        </span>
        <span className="text-[12px] font-medium text-emerald-700">{t("khachMoiTrongKy", { count: fmt.number(summary.newInPeriod) })}</span>
      </div>
      {summary.statuses.length === 0 ? (
        <p className="mt-2 text-[12px] text-slate-500">{t("chuaCoKhach")}</p>
      ) : (
        <ul className="mt-2 space-y-0.5" aria-label={t("theoTrangThai")}>
          {summary.statuses.map((row) => (
            <StatusLine key={row.key} row={row} />
          ))}
        </ul>
      )}
      <div className="mt-3 grid gap-3 border-t border-dashed border-slate-100 pt-2 sm:grid-cols-2">
        <Breakdown title={t("theoPic")} rows={summary.byPic} noneLabel={t("chuaCoPic")} />
        <Breakdown title={t("theoNguon")} rows={summary.bySource} noneLabel={t("chuaCoNguon")} />
      </div>
    </Shell>
  );
}

/** OGS-141: thẻ "Việc chưa gán người: n" — bấm mở Tất cả việc với lối tắt "Chưa gán người" (số dòng = n). Chỉ người có quyền "Xem tất cả việc". */
function UnassignedCard({ count, updated }: { count: number; updated: string }) {
  const t = useTranslations("components.ceo.ceoCards");
  const fmt = useFormat();
  return (
    <Shell
      title={t("viecChuaGanNguoi")}
      footer={
        <>
          <div>{t("cachDemViecChuaGan")}</div>
          <div>{updated}</div>
        </>
      }
    >
      <Link
        href={UNASSIGNED_WORK_HREF}
        className="group block rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40"
        aria-label={t("moViecChuaGan", { count })}
        data-unassigned-card
      >
        <div className={`text-[30px] font-bold leading-tight tabular-nums group-hover:text-blue-700 ${count > 0 ? "text-amber-700" : "text-slate-900"}`}>
          {fmt.number(count)}
        </div>
        <div className="text-[12px] text-blue-600 group-hover:underline">{t("moTatCaViec")}</div>
      </Link>
    </Shell>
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
      <CustomerBlock summary={overview.customers} period={periodLabel(q)} updated={updated} />
      <Shell
        title={tlCeoKind("deals")}
        footer={
          <>
            <div>{period}</div>
            <div data-deal-rule>{t("cachDemDeal")}</div>
            <div>{t("nguon", { deals: tlCeoKindSource("deals") })}</div>
            <div>{updated}</div>
          </>
        }
      >
        <Value kind="deals" summary={cards.deals} q={q} />
        {/* OGS-135: deal đang mở chưa có Hạn — không tính vào số chính, chỉ hiện số. */}
        {overview.dealsWithoutDue !== null && (
          <p className="mt-1 text-[12px] text-slate-600" data-deals-no-due>
            {t("chuaCoNgayChot", { count: fmt.number(overview.dealsWithoutDue) })}
          </p>
        )}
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
      {overview.unassignedTasks !== null && <UnassignedCard count={overview.unassignedTasks} updated={updated} />}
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
