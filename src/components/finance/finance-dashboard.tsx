"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { ScreenEmpty } from "@/components/screen-state";
import { useFinFmt } from "@/components/finance/finance-ui";
import { V4Table, type V4Column } from "@/components/finance/fin-v4-ui";
import { CapitalCard } from "@/components/finance/capital-card";
import { finMessages, type FinLocale } from "@/lib/finance/pnl-i18n";
import { periodLabel, rowLabel } from "@/lib/finance/pnl-model";
import {
  DASH_ALERT_TONE,
  QUICK_PNL_KEYS,
  type DashAlert,
  type DashAlertTarget,
  type DashboardView,
  type QuickPnlKey,
} from "@/lib/finance/finance-dashboard-model";
import { monthSlash } from "@/lib/finance/finance-year-period";
import { cn } from "@/lib/utils";

// Tab Tổng quan của /finance — FIN Studio V4 (OGS-401). Cách tính: finance-dashboard-model.ts. Bố cục theo mockup V4: tiêu đề kỳ → 4 KPI
// (Doanh thu ghi nhận · Số dư NH · Phải thu · Phải trả) → Thu / Chi thực tế / Dòng tiền ròng → biểu đồ thu – chi + P&L nhanh → Việc cần xử lý
// → callout đối chiếu. Tiền đủ chữ số, căn phải (không viết tắt "tr" / "tỷ"); chưa có số → "Chưa có dữ liệu" / N/A, không hiện 0 giả.
// Điện thoại: KPI 2 cột, bảng cuộn ngang với cột tên dính trái (V4Table). Đang tải: khung (finance-frame.tsx); lỗi: page.tsx (Thử lại).
// OGS-449: thêm hàng 4 ô tiền tại ngày cuối kỳ (Tài khoản thanh toán · Tiền gửi có kỳ hạn · CCTG · Tổng tiền — như app ngân hàng) và 2 ô
// "Chuyển vào tiền gửi" / "Tất toán tiền gửi" ở Dòng tiền; Thu / Chi thực tế, biểu đồ đã bỏ 2 loại này (finance-dashboard-model.ts).
// OGS-449 (bổ sung 02/01 19:13): hàng "Số dư đầu kỳ" (cùng 4 ô tại ngày trước ngày đầu kỳ — TK thanh toán = cuối kỳ trước trên OS) + ô Vốn
// góp (lũy kế tới cuối kỳ, phát sinh trong kỳ; bấm → các đợt) ở hàng cuối kỳ; ô "Góp vốn" ở Dòng tiền (Thu thực tế đã bỏ góp vốn).
// OGS-434: kỳ "Cả năm YYYY" → tiêu đề "Cả năm 2026", biểu đồ 12 cột (nhãn ngắn "01…12" để đọc được ở 390px; tháng chưa có dữ liệu / chưa
// tới để trống), ghi chú "Chưa có dữ liệu: 12/2026" dưới đúng thẻ số (ngân hàng / doanh thu / chi phí).

const TAG_CLASS = { red: "bg-red-50 text-red-700", amber: "bg-amber-50 text-amber-800" } as const;
const NA = "N/A";

function Card({ label, value, hint, dark, muted }: { label: string; value: string; hint?: ReactNode; dark?: boolean; muted?: boolean }) {
  return (
    <article className={cn("min-w-0 rounded-xl border px-3 py-2.5 sm:px-4 sm:py-3", dark ? "border-os-accent bg-os-accent text-white" : "border-os-line bg-os-surface")}>
      <p className={cn("text-[11px] font-semibold sm:text-[12px]", dark ? "text-white/80" : "text-slate-500")}>{label}</p>
      <p
        className={cn(
          "mt-1 break-words font-bold tabular-nums tracking-tight",
          muted ? "text-[13px] font-semibold sm:text-[14px]" : "text-[17px] sm:text-[22px]",
          dark ? "text-white" : muted ? "text-slate-500" : "text-os-ink",
        )}
      >
        {value}
      </p>
      {hint && <div className={cn("mt-0.5 text-[11px] leading-snug sm:text-[12px]", dark ? "text-white/80" : "text-slate-500")}>{hint}</div>}
    </article>
  );
}

function Panel({ title, action, children, className }: { title: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn("min-w-0 rounded-xl border border-os-line bg-white p-3 sm:p-4", className)}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-[14px] font-semibold text-os-ink sm:text-[15px]">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

export function FinanceDashboard({
  view,
  locale,
  links,
  pnlHref,
  depositsHref,
}: {
  view: DashboardView;
  locale: FinLocale;
  /** Link nút "Xử lý" theo nơi đến; null = người xem không có quyền mở nơi đó → ẩn nút. */
  links: Record<DashAlertTarget, string | null>;
  /** Tab P&L cùng kỳ, cùng bộ lọc. */
  pnlHref: string;
  /** OGS-449: sub-tab Tiền gửi & CCTG của tab Ngân hàng (cùng kỳ). */
  depositsHref?: string;
}) {
  const t = useTranslations("components.finance.dashboard");
  const f = useFinFmt();
  const pt = finMessages(locale);
  const money = (n: number) => f.vnd(n);
  const { range, bank } = view;
  const monthText = (m: string) => periodLabel(m, locale, pt);
  const periodText = view.year
    ? t("caNam", { year: view.year })
    : range.fromMonth === range.toMonth
      ? t("thang", { month: monthText(range.fromMonth) })
      : t("nhieuThang", { from: monthText(range.fromMonth), to: monthText(range.toMonth) });
  // OGS-434: tháng thiếu dữ liệu (chỉ kỳ năm) — ghi chú dưới thẻ số, không hiện số 0.
  const missingNote = (months: readonly string[], key: "thieuDuLieu" | "thieuDoanhThu" | "thieuChiPhi" = "thieuDuLieu") =>
    months.length > 0 ? <span className="mt-0.5 block font-medium text-amber-700">{t(key, { months: months.map(monthSlash).join(", ") })}</span> : null;
  const bankMissing = missingNote(view.missing.bank);
  const pct = (r: number) => new Intl.NumberFormat(locale === "en" ? "en-US" : "vi-VN", { style: "percent", minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(r);
  const scopedNote = view.scoped ? <span className="mt-0.5 block font-medium text-os-warning">{t("khongTheoBoLoc")}</span> : null;

  const header = (
    <div className="mb-3 flex items-start justify-between gap-3">
      <div className="min-w-0">
        <h2 className="text-[17px] font-bold tracking-tight text-os-ink sm:text-[20px]">{t("tieuDe")}</h2>
        <p className="text-[12px] text-slate-500 sm:text-[13px]">{view.scoped ? t("phamViLoc", { period: periodText }) : t("phamVi", { period: periodText })}</p>
      </div>
      {view.current && <span className="shrink-0 whitespace-nowrap rounded-full bg-os-accent-soft px-2.5 py-1 text-[12px] font-semibold text-os-accent-ink">{t("kyDangMo")}</span>}
    </div>
  );

  if (view.empty) {
    return (
      <div className="min-w-0" data-fin-dashboard="empty">
        {header}
        <ScreenEmpty title={t("trongTieuDe")} hint={t("trongGoiY", { period: periodText })} />
      </div>
    );
  }

  const hasCash = bank.hasActivity;
  const { cash, assets, openingAssets } = view;
  const groupTitle = (text: string) => <p className="mb-1.5 text-[12px] font-semibold text-slate-600 sm:text-[13px]">{text}</p>;
  const max = Math.max(0, ...view.chart.flatMap((c) => [c.moneyIn ?? 0, c.totalOut ?? 0]));
  const height = (v: number) => (max > 0 ? `${Math.max(v > 0 ? 2 : 0, Math.round((v / max) * 100))}%` : "0%");
  const lastFlow = view.chart[view.chart.length - 1];
  // Kỳ năm: tháng chưa tới (sau tháng tính công nợ = tháng hiện tại) không vào danh sách dưới biểu đồ (cột vẫn có, để trống).
  const listed = view.year ? view.chart.filter((c) => c.month <= view.asOf.slice(0, 7)) : view.chart;

  type PnlLine = { key: QuickPnlKey | "RATIO"; label: string; value: string };
  const pnlRows: PnlLine[] = [
    ...QUICK_PNL_KEYS.map((key) => ({
      key,
      label: rowLabel(key, pt),
      value: view.pnl.empty || (key === "REVENUE" && view.revenue === null) ? t("chuaCoDuLieu") : money(view.pnl.values[key]),
    })),
    { key: "RATIO" as const, label: t("tyLe"), value: view.pnl.npatRatio === null ? NA : pct(view.pnl.npatRatio) },
  ];
  const pnlColumns: V4Column<PnlLine>[] = [
    { key: "label", header: t("chiTieu"), cell: (r) => <span className={cn(r.key !== "RATIO" && "font-medium text-os-ink")}>{r.label}</span> },
    { key: "value", header: t("thucTe"), num: true, cell: (r) => r.value },
  ];

  const alertColumns: V4Column<DashAlert>[] = [
    { key: "issue", header: t("cotVanDe"), cell: (a) => t(`alert.${a.key}`, { count: a.count }) },
    { key: "amount", header: t("cotSoTien"), num: true, cell: (a) => money(a.amount) },
    {
      key: "status",
      header: t("cotTrangThai"),
      cell: (a) => <span className={cn("inline-block rounded-md px-2 py-0.5 text-[11px] font-semibold", TAG_CLASS[DASH_ALERT_TONE[a.key]])}>{t(`tag.${a.key}`)}</span>,
    },
    {
      key: "action",
      header: t("cotXuLy"),
      cell: (a) => {
        const href = links[a.target];
        return href ? (
          <Link href={href} className="inline-flex h-7 items-center rounded-md border border-os-line bg-white px-2.5 text-[12px] font-semibold text-slate-700 hover:bg-slate-50">
            {t(`nut.${a.target}`)}
          </Link>
        ) : (
          <span className="text-slate-400">—</span>
        );
      },
    },
  ];

  return (
    <div className="min-w-0" data-fin-dashboard="view">
      {header}

      <div role="group" aria-label={t("nhomKpi")} className="mb-2 grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
        <Card
          dark
          label={t("doanhThu")}
          value={view.revenue === null ? t("chuaCoDuLieu") : money(view.revenue)}
          muted={view.revenue === null}
          hint={
            <>
              {t("doanhThuGoiY")}
              {view.missing.revenue.length > 0 && (
                <span className="mt-0.5 block font-semibold text-white">{t("thieuDuLieu", { months: view.missing.revenue.map(monthSlash).join(", ") })}</span>
              )}
            </>
          }
        />
        {bank.closing === null ? (
          <Card
            label={t("soDuNganHang")}
            value={t("chuaCoDauKy")}
            muted
            hint={
              <>
                {t("chuaCoDauKyGoiY", { month: monthText(range.fromMonth) })}
                {bankMissing}
                {scopedNote}
              </>
            }
          />
        ) : (
          <Card
            label={t("soDuNganHang")}
            value={money(bank.closing)}
            hint={
              <>
                {t("soDuGoiY", { opening: money(bank.opening ?? 0), in: money(bank.moneyIn), out: money(bank.totalOut) })}
                {bankMissing}
                {scopedNote}
              </>
            }
          />
        )}
        <Card
          label={t("phaiThu")}
          value={money(view.receivable.total)}
          hint={
            <>
              <span className={cn(view.receivable.overdue > 0 && "font-semibold text-os-danger")}>{t("quaHan", { value: money(view.receivable.overdue) })}</span>
              <span className="block">{t("tinhToi", { date: f.ymd(view.asOf) })}</span>
            </>
          }
        />
        <Card
          label={t("phaiTra")}
          value={money(view.payable.total)}
          hint={
            <>
              <span className={cn(view.payable.overdue > 0 && "font-semibold text-os-danger")}>{t("quaHan", { value: money(view.payable.overdue) })}</span>
              <span className="block">{t("tinhToi", { date: f.ymd(view.asOf) })}</span>
            </>
          }
        />
      </div>

      {groupTitle(t("nhomDauKy", { date: f.ymd(openingAssets.asOf) }))}
      <div role="group" aria-label={t("nhomDauKy", { date: f.ymd(openingAssets.asOf) })} data-fin-opening className="mb-3 grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-5">
        <Card
          label={t("tkThanhToan")}
          value={openingAssets.checking === null ? t("chuaCoDauKy") : money(openingAssets.checking)}
          muted={openingAssets.checking === null}
          hint={
            <>
              {openingAssets.checking === null
                ? t("chuaCoDauKyGoiY", { month: monthText(range.fromMonth) })
                : bank.openingSource === "FO"
                  ? t("dauKyTuFo")
                  : t("dauKyCuoiKyTruoc", { date: f.ymd(openingAssets.asOf) })}
              {scopedNote}
            </>
          }
        />
        <Card label={t("tienGuiKyHan")} value={money(openingAssets.savings)} hint={t("tienGuiGoiY", { count: openingAssets.savingsCount })} />
        <Card
          label={t("cctg")}
          value={money(openingAssets.cd)}
          hint={
            <>
              {t("cctgGoiY", { count: openingAssets.cdCount })}
              {openingAssets.cdMissingFace > 0 && <span className="mt-0.5 block font-semibold text-amber-700">{t("chuaCoMenhGia", { count: openingAssets.cdMissingFace })}</span>}
            </>
          }
        />
        <Card
          label={t("tongTien")}
          value={openingAssets.total === null ? t("chuaCoDuLieu") : money(openingAssets.total)}
          muted={openingAssets.total === null}
          hint={openingAssets.total === null ? t("tongTienThieu") : t("tongTienGoiY")}
        />
        <Card label={t("vonGop")} value={money(view.capital.total - view.capital.inPeriod)} hint={t("vonGopDauKyGoiY", { date: f.ymd(openingAssets.asOf) })} />
      </div>

      {groupTitle(t("nhomCuoiKy", { date: f.ymd(assets.asOf) }))}
      <div role="group" aria-label={t("nhomTaiSan", { date: f.ymd(assets.asOf) })} data-fin-assets className="mb-3 grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-5">
        <Card
          label={t("tkThanhToan")}
          value={assets.checking === null ? t("chuaCoDauKy") : money(assets.checking)}
          muted={assets.checking === null}
          hint={<>{t("tkThanhToanGoiY", { date: f.ymd(assets.asOf) })}{scopedNote}</>}
        />
        <Card label={t("tienGuiKyHan")} value={money(assets.savings)} hint={t("tienGuiGoiY", { count: assets.savingsCount })} />
        <Card
          label={t("cctg")}
          value={money(assets.cd)}
          hint={
            <>
              {t("cctgGoiY", { count: assets.cdCount })}
              {assets.cdMissingFace > 0 && <span className="mt-0.5 block font-semibold text-amber-700">{t("chuaCoMenhGia", { count: assets.cdMissingFace })}</span>}
            </>
          }
        />
        <Card
          label={t("tongTien")}
          value={assets.total === null ? t("chuaCoDuLieu") : money(assets.total)}
          muted={assets.total === null}
          hint={
            <>
              {assets.total === null ? t("tongTienThieu") : t("tongTienGoiY")}
              {depositsHref && (
                <Link href={depositsHref} className="mt-0.5 block font-semibold text-os-accent hover:underline">
                  {t("xemTienGui")}
                </Link>
              )}
            </>
          }
        />
        <CapitalCard summary={view.capital} from={range.from} />
      </div>

      {groupTitle(t("nhomDongTien"))}
      <div role="group" aria-label={t("nhomDongTien")} className="mb-3 grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-3">
        <Card label={t("thuThucTe")} value={hasCash ? money(cash.actualIn) : t("chuaCoDuLieu")} muted={!hasCash} hint={<>{t("thuGoiY")}{bankMissing}</>} />
        <Card label={t("chiThucTe")} value={hasCash ? money(cash.actualOut) : t("chuaCoDuLieu")} muted={!hasCash} hint={<>{t("chiGoiY")}{bankMissing}</>} />
        <Card label={t("dongTienRong")} value={hasCash ? money(cash.net) : t("chuaCoDuLieu")} muted={!hasCash} hint={<>{t("dongTienGoiY")}{bankMissing}</>} />
        <Card label={t("gopVon")} value={hasCash ? money(cash.capital) : t("chuaCoDuLieu")} muted={!hasCash} hint={t("gopVonGoiY", { count: view.capital.periodCount })} />
        <Card label={t("chuyenVaoTienGui")} value={hasCash ? money(cash.toDeposit) : t("chuaCoDuLieu")} muted={!hasCash} hint={t("chuyenVaoGoiY")} />
        <Card label={t("tatToanTienGui")} value={hasCash ? money(cash.fromDeposit) : t("chuaCoDuLieu")} muted={!hasCash} hint={t("tatToanGoiY")} />
      </div>

      <div className="mb-3 grid grid-cols-1 gap-3 lg:grid-cols-[1.25fr_1fr]">
        <Panel title={t("xuHuong")}>
          <div
            role="img"
            aria-label={view.year ? t("bieuDoNamAria", { year: view.year }) : t("bieuDoAria", { count: view.chart.length })}
            data-fin-chart={view.year ? "year" : "months"}
            className={cn("flex h-[170px] items-end border-b border-os-line pt-4", view.year ? "gap-0.5 px-0.5 sm:gap-2 sm:px-1" : "gap-4 px-2")}
          >
            {view.chart.map((c) => (
              <div key={c.month} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1">
                {c.moneyIn === null || c.totalOut === null ? (
                  // Tháng chưa có dữ liệu / chưa tới: để trống, không vẽ cột 0.
                  <div className="h-full w-full" title={`${monthText(c.month)}: ${t("chuaCoDuLieu")}`} />
                ) : (
                  <div className={cn("flex h-full items-end justify-center", view.year ? "w-full gap-px sm:w-3/4 sm:gap-1" : "w-3/4 gap-1.5")}>
                    <i className="block w-2/5 rounded-t-md bg-os-accent" style={{ height: height(c.moneyIn) }} title={`${monthText(c.month)} · ${t("tienVao")}: ${money(c.moneyIn)}`} />
                    <i className="block w-2/5 rounded-t-md bg-lime-200" style={{ height: height(c.totalOut) }} title={`${monthText(c.month)} · ${t("tienRa")}: ${money(c.totalOut)}`} />
                  </div>
                )}
                <span className={cn("whitespace-nowrap text-slate-500", view.year ? "text-[10px] sm:text-[11px]" : "text-[11px]")}>
                  {view.year ? c.month.slice(5, 7) : monthText(c.month)}
                </span>
              </div>
            ))}
          </div>
          <div className="mt-2 flex flex-wrap gap-4 text-[12px] text-slate-500">
            <span className="inline-flex items-center gap-1.5">
              <b className="inline-block size-2.5 rounded-sm bg-os-accent" aria-hidden />
              {t("tienVao")}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <b className="inline-block size-2.5 rounded-sm bg-lime-200" aria-hidden />
              {t("tienRa")}
            </span>
          </div>
          {lastFlow && (
            <ul className="mt-3 space-y-1 text-[12px] text-slate-600">
              {listed.map((c) =>
                c.moneyIn === null || c.totalOut === null ? (
                  <li key={c.month} className="flex flex-wrap items-center justify-between gap-2 text-slate-500">
                    <span>{t("thangChuaCo", { month: monthText(c.month) })}</span>
                  </li>
                ) : (
                  <li key={c.month} className="flex flex-wrap items-center justify-between gap-2 tabular-nums">
                    <span>{t("thangVaoRa", { month: monthText(c.month), in: money(c.moneyIn), out: money(c.totalOut) })}</span>
                    <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-semibold", c.moneyIn - c.totalOut < 0 ? "bg-red-50 text-red-700" : "bg-os-accent-soft text-os-accent-ink")}>
                      {c.moneyIn - c.totalOut > 0 ? "+" : ""}
                      {money(c.moneyIn - c.totalOut)}
                    </span>
                  </li>
                ),
              )}
            </ul>
          )}
        </Panel>

        <Panel title={t("pnlNhanh")}>
          <div className="rounded-lg border border-os-line">
            <V4Table columns={pnlColumns} rows={pnlRows} rowKey={(r) => r.key} ariaLabel={t("pnlNhanh")} minWidth="min-w-[320px]" />
          </div>
          {(view.missing.revenue.length > 0 || view.missing.expense.length > 0) && (
            <p className="mt-2 text-[12px] leading-snug">
              {missingNote(view.missing.revenue, "thieuDoanhThu")}
              {missingNote(view.missing.expense, "thieuChiPhi")}
            </p>
          )}
          <p className="mt-2 text-[12px] text-slate-500">
            <Link href={pnlHref} className="font-semibold text-os-accent hover:underline">
              {t("chiTietPnl")}
            </Link>
          </p>
        </Panel>
      </div>

      <Panel title={t("viecCanXuLy")} className="mb-3">
        {view.alerts.length === 0 ? (
          <p className="py-4 text-center text-[13px] text-slate-500">{t("khongCoViec")}</p>
        ) : (
          <div className="rounded-lg border border-os-line">
            <V4Table columns={alertColumns} rows={view.alerts} rowKey={(a) => a.key} ariaLabel={t("viecCanXuLy")} minWidth="min-w-[560px]" />
          </div>
        )}
      </Panel>

      {bank.closing !== null ? (
        <div role="note" className="flex items-start gap-2.5 rounded-lg border border-lime-200 bg-lime-50 px-3.5 py-3 text-[13px] text-green-900">
          <span aria-hidden>✓</span>
          <p>
            {t("doiChieu", { opening: money(bank.opening ?? 0), in: money(bank.moneyIn), out: money(bank.totalOut), closing: money(bank.closing) })}
            {view.held > 0 && <> {t("tachCoc", { value: money(view.held) })}</>}
          </p>
        </div>
      ) : (
        <div role="note" className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-3 text-[13px] text-amber-900">
          <span aria-hidden>!</span>
          <p>{t("doiChieuThieu", { month: monthText(range.fromMonth) })}</p>
        </div>
      )}
    </div>
  );
}
