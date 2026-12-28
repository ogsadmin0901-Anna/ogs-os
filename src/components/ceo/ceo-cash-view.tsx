import Link from "next/link";
import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import { KpiCard, MoneyText, SectionCard } from "@/components/os/os-ui";
import { cn } from "@/lib/utils";
import type { BizLocale } from "@/lib/ceo/goal-business-i18n";
import { formatBizValue } from "@/lib/ceo/goal-business-model";
import { fmtYmd } from "@/lib/ceo/ceo-ops-model";
import type { CashTopRow } from "@/lib/ceo/ceo-cash-model";
import type { CashView } from "@/lib/ceo/ceo-cash-server";

// Phần mới của tab Dòng tiền & Công nợ (OGS-340) — HIỂN THỊ thuần (trang /ceo nạp dữ liệu): 6 KPI (gồm VAT) + dòng so với khối E Tab 1,
// bảng Top 5 khoản cần thu / cần chi (bấm dòng → bản ghi gốc). 4 biểu đồ: ceo-cash-charts-panel.tsx. Mỗi khối: lỗi (nguồn null) → câu báo
// lỗi; trống → "Chưa có dữ liệu". Không có nút sửa nào.

type Tr = ReturnType<typeof useTranslations>;

const money = (v: number, locale: BizLocale) => formatBizValue("VND", v, locale);
const monthText = (m: string) => `${m.slice(5, 7)}/${m.slice(0, 4)}`;

function Missing({ text }: { text: string }) {
  return <span className="text-[18px] font-medium text-os-muted">{text}</span>;
}

function BlockError({ t }: { t: Tr }) {
  return (
    <p role="alert" data-screen-state="error" className="rounded-xl border border-os-line bg-os-surface px-4 py-6 text-center text-[13px] text-os-danger">
      {t("loiKhoi")}
    </p>
  );
}

/** 6 KPI: Tiền thực thu · Tiền thực chi · Dòng tiền thuần · Số dư tiền · Công nợ phải thu · Quá hạn. */
export function CeoCashKpis({ view, locale }: { view: CashView; locale: BizLocale }) {
  const t = useTranslations("components.ceo.cash");
  const k = view.cash?.kpis ?? null;
  const d = view.debt;
  const err = <Missing text={t("loiNgan")} />;
  const balance = k?.balance;
  return (
    <section aria-label={t("kpi.aria")} className="space-y-2" data-ceo-cash-kpis>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-[16px] font-semibold text-os-ink">{t("kpi.tieuDe")}</h2>
        <span className="text-[12px] text-os-muted">{t("gomVat")}</span>
      </div>
      <div className="grid grid-cols-1 gap-4 min-[560px]:grid-cols-2 min-[900px]:grid-cols-3 min-[1280px]:grid-cols-6">
        <KpiCard
          label={t("kpi.thucThu")}
          value={k ? money(k.inflow, locale) : err}
          hint={k ? t("kpi.trongDoCoc", { amount: money(k.depositCollection, locale) }) : t("loiKhoi")}
        />
        <KpiCard label={t("kpi.thucChi")} value={k ? money(k.outflow, locale) : err} hint={k ? t("kpi.thucChiHint") : t("loiKhoi")} />
        <KpiCard
          label={t("kpi.thuan")}
          value={k ? money(k.net, locale) : err}
          danger={!!k && k.net < 0}
          hint={k ? t("kpi.thuanHint") : t("loiKhoi")}
        />
        <KpiCard
          label={t("kpi.soDu")}
          value={!balance ? err : balance.kind === "value" ? money(balance.amount, locale) : <Missing text={t("chuaCoDuLieu")} />}
          hint={
            !balance
              ? t("loiKhoi")
              : balance.month
                ? t(balance.kind === "value" ? "kpi.soDuHint" : "kpi.soDuChuaNhap", { month: monthText(balance.month) })
                : t("kpi.soDuKyChuaToi")
          }
        />
        <KpiCard
          label={t("kpi.phaiThu")}
          value={d ? money(d.receivable, locale) : err}
          hint={d ? t("kpi.denHomNay", { date: fmtYmd(d.asOf) }) : t("loiKhoi")}
        />
        <KpiCard
          label={t("kpi.quaHan")}
          value={d ? money(d.overdue, locale) : err}
          danger={!!d && d.overdue > 0}
          hint={d ? t("kpi.quaHanHint", { count: d.overdueCount }) : t("loiKhoi")}
        />
      </div>
      <p className="text-[12px] text-os-muted" data-ceo-cash-service>
        {view.service ? (
          <>
            {t("dichVu.nhan")} <MoneyText value={money(view.service.received, locale)} className="font-medium text-os-ink" /> · {t("dichVu.duThu")}{" "}
            <MoneyText value={money(view.service.expected, locale)} className="font-medium text-os-ink" />. {t("dichVu.giaiThich")}
          </>
        ) : (
          t("dichVu.loi")
        )}
      </p>
    </section>
  );
}

// ---------- Top 5 ----------

function TopTable({ rows, empty, locale, t }: { rows: readonly CashTopRow[]; empty: string; locale: BizLocale; t: Tr }) {
  if (rows.length === 0)
    return (
      <p data-screen-state="empty" className="py-6 text-center text-[13px] text-os-muted">
        {empty}
      </p>
    );
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[520px] border-collapse text-[13px]">
        <thead>
          <tr className="border-b border-os-line bg-os-soft text-left text-[12px] font-medium text-os-muted">
            <th scope="col" className="px-3 py-2 font-medium">
              {t("top.chungTu")}
            </th>
            <th scope="col" className="px-3 py-2 font-medium">
              {t("top.han")}
            </th>
            <th scope="col" className="px-3 py-2 text-right font-medium">
              {t("top.soTien")}
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const main: ReactNode = (
              <>
                <span className="block font-medium text-os-ink">
                  <span className="mr-1.5 rounded border border-os-line px-1 py-px text-[10px] font-medium text-os-muted">{t(`top.loai.${r.kind}`)}</span>
                  {r.code}
                </span>
                {r.label && <span className="block truncate text-[12px] text-os-muted">{r.label}</span>}
              </>
            );
            return (
              <tr key={`${r.kind}-${r.id}`} className="border-b border-os-line last:border-b-0 hover:bg-os-soft" data-ceo-cash-top-row={r.kind}>
                <td className="max-w-[320px] px-3 py-2 align-top">
                  {r.href ? (
                    <Link href={r.href} className="block hover:underline" title={t("top.moGoc")}>
                      {main}
                    </Link>
                  ) : (
                    main
                  )}
                </td>
                <td className={cn("px-3 py-2 align-top whitespace-nowrap", r.overdue ? "font-medium text-os-danger" : "text-os-ink")}>
                  {r.dueYmd ? fmtYmd(r.dueYmd) : t("top.chuaCoHan")}
                  {r.overdue ? ` · ${t("top.quaHanNgay", { days: r.daysOverdue })}` : ""}
                </td>
                <td className="px-3 py-2 text-right align-top font-medium text-os-ink">
                  <MoneyText value={money(r.amount, locale)} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** Bảng Top 5 khoản cần thu + Top 5 khoản cần chi (có ít hơn 5 khoản → hiện đúng số đang có). */
export function CeoCashTop({ view, locale }: { view: CashView; locale: BizLocale }) {
  const t = useTranslations("components.ceo.cash");
  const d = view.debt;
  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-2" data-ceo-cash-top>
      <SectionCard id="ceo-cash-top-in" title={t("top.canThu")} subtitle={t("top.canThuPhuDe")} className="mb-0">
        {d ? <TopTable rows={d.topCollect} empty={t("chuaCoDuLieu")} locale={locale} t={t} /> : <BlockError t={t} />}
      </SectionCard>
      <SectionCard id="ceo-cash-top-out" title={t("top.canChi")} subtitle={t("top.canChiPhuDe")} className="mb-0">
        {d ? <TopTable rows={d.topPay} empty={t("chuaCoDuLieu")} locale={locale} t={t} /> : <BlockError t={t} />}
      </SectionCard>
    </div>
  );
}

/** Đang tải (Suspense): khung 5 thẻ, 6 KPI, 4 biểu đồ, 2 bảng — không có số. */
export function CeoCashSkeleton({ label }: { label: string }) {
  const box = "animate-pulse rounded-xl border border-os-line bg-os-soft";
  return (
    <div role="status" aria-busy="true" aria-label={label} className="space-y-5" data-screen-state="loading">
      <span className="sr-only">{label}</span>
      <div className="grid grid-cols-1 gap-4 min-[560px]:grid-cols-2 min-[1180px]:grid-cols-5">
        {Array.from({ length: 5 }, (_, i) => (
          <div key={i} className={cn(box, "h-28")} />
        ))}
      </div>
      <div className="grid grid-cols-1 gap-4 min-[560px]:grid-cols-2 min-[900px]:grid-cols-3 min-[1280px]:grid-cols-6">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className={cn(box, "h-28")} />
        ))}
      </div>
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className={cn(box, "h-80")} />
        ))}
      </div>
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        {Array.from({ length: 2 }, (_, i) => (
          <div key={i} className={cn(box, "h-56")} />
        ))}
      </div>
    </div>
  );
}
