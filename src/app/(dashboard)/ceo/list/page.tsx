import { vnToday } from "@/lib/calendar-time";
import { ceoPageAccess } from "@/lib/ceo/ceo-access";
import { ceoListHref, ceoOverviewHref, parseCeoQuery, periodLabel, type RawParams } from "@/lib/ceo/ceo-overview-model";
import { cardListPage, loadFilterOptions, resolveFilters } from "@/lib/ceo/ceo-queries";
import { CeoBreadcrumb, CeoFilterError, CeoNoAccess } from "@/components/ceo/ceo-ui";
import { CeoFilterBar } from "@/components/ceo/ceo-filter-bar";
import { CeoListTable } from "@/components/ceo/ceo-list-table";
import { CeoExportButton } from "@/components/ceo/ceo-export-button";
import Link from "next/link";
import { localizeServerError } from "@/i18n/server-errors.server";
import { getTranslations } from "next-intl/server";

// Danh sách chung nhiều space của 1 thẻ Tổng quan CEO (OGS-36). URL mang thẻ, kỳ, bộ lọc, trang → Quay lại / breadcrumb về đúng chỗ.
// Cùng hàm chọn ID với thẻ (src/lib/ceo/ceo-queries.ts → cardIds) → số dòng = số trên thẻ. Máy chủ kiểm quyền trước khi nạp.

export default async function CeoListPage({ searchParams }: { searchParams: Promise<RawParams> }) {
  const tlCeoKind = await getTranslations("common.ceoKind");
  const tlCeoKindSource = await getTranslations("common.ceoKindSource");
  const tlCeo = await getTranslations("common.ceo");
  const t = await getTranslations("app.dashboard.ceo.list.page");
  const { session, allowed } = await ceoPageAccess();
  if (!allowed) return <CeoNoAccess />;

  const today = vnToday();
  const q = parseCeoQuery(await searchParams, today);
  // Câu lỗi kỳ theo ngôn ngữ người dùng (OGS-130).
  const qError = await localizeServerError(q.error);
  const card = q.card ?? "overdue";
  const [options, list] = await Promise.all([
    loadFilterOptions(session),
    q.error ? null : resolveFilters(q).then((f) => cardListPage(session, card, f, today, q.page)),
  ]);
  const backHref = ceoOverviewHref(q);
  const params: Record<string, string> = { from: q.from, to: q.to, team: q.team, customer: q.customer, card };
  const scope = card === "review" ? t("taiThoiDiemXem") : t("ky", { value: periodLabel(q) });

  return (
    <div className="space-y-5 animate-fade-in">
      <CeoBreadcrumb items={[{ label: t("tongQuanCEO"), href: backHref }, { label: t("danhSach", { value: tlCeoKind(card) }) }]} />
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">{tlCeoKind(card)}</h1>
          <p className="mt-1 text-[13px] text-slate-500">
            {t("nguon", { scope, value: tlCeoKindSource(card), value2: list?.page ? t("banGhi", { total: list.page.total }) : "" })}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Link href={backHref} className="inline-flex h-8 items-center rounded-md px-3 text-[12px] font-medium text-slate-600 hover:bg-slate-100">
            {t("quayLaiTongQuan")}
          </Link>
          <CeoExportButton params={params} disabled={!list?.page || list.page.total === 0} />
        </div>
      </div>
      <CeoFilterBar
        key={`${q.from}|${q.to}`}
        from={q.from}
        to={q.to}
        team={q.team}
        customer={q.customer}
        card={card}
        error={qError}
        today={today}
        options={options}
      />
      {q.error || !list ? (
        <CeoFilterError message={qError ?? t("kyKhongHopLe")} />
      ) : list.page ? (
        <CeoListTable kind={card} data={list.page} pageHref={(p) => ceoListHref(q, card, p)} />
      ) : (
        <div className="rounded-xl border border-dashed border-slate-200 bg-white px-4 py-12 text-center">
          <p className="text-[18px] font-semibold text-slate-400">{tlCeo("CEO_NOT_AVAILABLE")}</p>
          <p className="mt-1 text-[13px] text-slate-500">– {list.result.available ? "" : tlCeo(list.result.reasonKey)}</p>
        </div>
      )}
    </div>
  );
}
