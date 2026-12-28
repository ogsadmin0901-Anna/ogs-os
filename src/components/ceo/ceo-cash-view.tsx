import Link from "next/link";
import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import { MoneyText } from "@/components/os/os-ui";
import { cn } from "@/lib/utils";
import type { BizLocale } from "@/lib/ceo/goal-business-i18n";
import { formatBizValue } from "@/lib/ceo/goal-business-model";
import { fmtYmd } from "@/lib/ceo/ceo-ops-model";
import { arapHref, type CashBalance, type CashPendingRow, type CashTopRow } from "@/lib/ceo/ceo-cash-model";
import type { CashView } from "@/lib/ceo/ceo-cash-server";
import { CeoPeriodBar } from "@/components/ceo/ceo-period-bar";
import { CeoCashRefresh } from "@/components/ceo/ceo-cash-refresh";
import { CASH_MOCK, FitMoney, MockBlockError, MockCard, MockEmpty, MockMissing, MockPill, MockStat, mockButton, mockRow, mockTable } from "@/components/ceo/ceo-cash-ui";

// Tab Dòng tiền & Công nợ (OGS-340 → OGS-361 dựng lại theo mockup Anna 28/12) — phần HIỂN THỊ thuần (trang /ceo nạp dữ liệu). Thứ tự:
// đầu tab (eyebrow + tiêu đề + dòng phụ; phải: Kỳ báo cáo + Làm mới) → banner Cash control (Dòng tiền thuần) → 4 thẻ số → [Cashflow theo
// tháng | AR Aging] → [Ngân sách & dự báo | Chờ xử lý] → Công nợ theo khách → phần giữ của OS (lọc Trạng thái HĐ, 5 thẻ, Chờ CEO duyệt,
// Top 5 cần chi). Tiền luôn đủ chữ số (số dài thì giảm cỡ chữ, không cắt, không rút gọn). Ô không có nguồn → «Chưa có dữ liệu», không ghi 0.

type Tr = ReturnType<typeof useTranslations>;

const money = (v: number, locale: BizLocale) => formatBizValue("VND", v, locale);

// ---------- Đầu tab ----------

/** Đầu tab (vẽ ngay, ngoài Suspense): eyebrow 13px #3b795e, tiêu đề 26–39px, dòng phụ 15px; bên phải chọn Kỳ báo cáo + Làm mới. */
export function CeoCashHero({ period, today }: { period: string; today: string }) {
  const t = useTranslations("components.ceo.cash.hero");
  return (
    <section className="flex flex-wrap items-end justify-between gap-4 text-[#172b25]" data-ceo-cash-hero>
      <div className="min-w-0">
        <span className="text-[13px] font-[750] uppercase tracking-[1.2px] text-[#3b795e]">{t("eyebrow")}</span>
        <h2 className="mt-1 text-[clamp(26px,4vw,39px)] font-semibold leading-[1.1] tracking-[-1.4px]">{t("tieuDe")}</h2>
        <p className="mt-1.5 text-[15px] text-[#667a70]">{t("moTa")}</p>
      </div>
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <CeoPeriodBar value={period} today={today} linked label={t("kyBaoCao")} />
        <CeoCashRefresh />
      </div>
    </section>
  );
}

// ---------- Banner ----------

export function CeoCashBanner({ view, locale }: { view: CashView; locale: BizLocale }) {
  const t = useTranslations("components.ceo.cash.banner");
  const tc = useTranslations("components.ceo.cash");
  const k = view.cash?.kpis ?? null;
  return (
    <section
      className="@container flex items-center justify-between gap-6 rounded-[18px] bg-[linear-gradient(120deg,#1d4638,#315f45_60%,#6b8c54)] px-6 py-[22px] text-[#f5ffec] max-[700px]:flex-col max-[700px]:items-start max-[700px]:px-[18px]"
      data-ceo-cash-banner
    >
      <div className="min-w-0">
        <div className="text-[12px] font-semibold uppercase tracking-[1.2px] text-[#cee8a7]">{t("eyebrow")}</div>
        <h2 className="mt-1 text-[24px] font-[650] leading-tight">
          <span className="mr-2">{t("tieuDe")}</span>
          {k ? (
            <span className="inline-block max-w-full align-baseline" data-ceo-cash-net={k.net}>
              <FitMoney value={money(k.net, locale)} max={24} min={16} />
            </span>
          ) : (
            <span className="text-[18px] font-medium text-[#dceaca]">{tc("loiNgan")}</span>
          )}
        </h2>
        <p className="mt-1.5 text-[14px] text-[#dceaca]">{t("moTa")}</p>
      </div>
      {/* Vòng tròn OGS trang trí của mockup — ẩn trên điện thoại. */}
      <div className="relative flex h-[104px] w-[104px] shrink-0 items-center justify-center rounded-full border border-white/25 max-[700px]:hidden" aria-hidden>
        <i className="absolute inset-3 rounded-full border border-white/20" />
        <i className="absolute inset-7 rounded-full border border-white/15" />
        <strong className="relative text-[15px] font-bold tracking-[0.14em]">OGS</strong>
      </div>
    </section>
  );
}

// ---------- 4 thẻ số ----------

function balanceSmall(b: CashBalance, t: Tr, tc: Tr, locale: BizLocale): ReactNode {
  return b.kind === "value" ? (
    <>
      {t("kpi.soDuDauKy")} <MoneyText value={money(b.amount, locale)} />
    </>
  ) : (
    <>
      {t("kpi.soDuDauKy")} <span data-ceo-cash-opening-missing>{tc("chuaCoDuLieu")}</span>
    </>
  );
}

/** 4 thẻ số (lưới 4 cột, ≤1100px 2 cột) + 1 dòng chữ nhỏ: gồm VAT · Đã thu / Dự thu dịch vụ khớp khối E. */
export function CeoCashKpis({ view, locale }: { view: CashView; locale: BizLocale }) {
  const t = useTranslations("components.ceo.cash");
  const k = view.cash?.kpis ?? null;
  const d = view.debt;
  const err = <MockMissing big>{t("loiNgan")}</MockMissing>;
  const balance = k?.balance;
  return (
    <section aria-label={t("kpi.aria")} className="space-y-2" data-ceo-cash-kpis>
      <div className="grid grid-cols-2 gap-3 min-[1101px]:grid-cols-4">
        <MockStat
          label={t("kpi.thucThu")}
          value={k ? money(k.inflow, locale) : err}
          small={k ? t("kpi.trongDoCoc", { amount: money(k.depositCollection, locale) }) : t("loiKhoi")}
          attrs={{ "data-kpi": "inflow" }}
        />
        <MockStat
          label={t("kpi.thucChi")}
          value={k ? money(k.outflow, locale) : err}
          small={k ? t("kpi.thucChiHint") : t("loiKhoi")}
          attrs={{ "data-kpi": "outflow" }}
        />
        <MockStat
          label={t("kpi.phaiThu")}
          value={d ? money(d.receivable, locale) : err}
          color={d ? CASH_MOCK.receivable : undefined}
          small={d ? t("kpi.quaHanNho", { amount: money(d.overdue, locale), count: d.overdueCount }) : t("loiKhoi")}
          attrs={{ "data-kpi": "receivable" }}
        />
        <MockStat
          label={t("kpi.soDu")}
          value={!balance ? err : balance.kind === "value" ? money(balance.amount, locale) : <MockMissing big>{t("chuaCoDuLieu")}</MockMissing>}
          color={balance?.kind === "value" ? CASH_MOCK.balance : undefined}
          small={k ? balanceSmall(k.opening, t, t, locale) : t("loiKhoi")}
          attrs={{ "data-kpi": "balance" }}
        />
      </div>
      <p className="text-[12px] text-[#667a70]" data-ceo-cash-service>
        {t("gomVat")}
        {d ? ` · ${t("kpi.denHomNay", { date: fmtYmd(d.asOf) })}` : ""}
        {" · "}
        {view.service ? (
          <>
            {t("dichVu.nhan")} <MoneyText value={money(view.service.received, locale)} className="font-medium text-[#172b25]" /> · {t("dichVu.duThu")}{" "}
            <MoneyText value={money(view.service.expected, locale)} className="font-medium text-[#172b25]" />
          </>
        ) : (
          t("dichVu.loi")
        )}
      </p>
    </section>
  );
}

// ---------- Chờ xử lý ----------

function pendingWhen(r: CashPendingRow, t: Tr): string {
  if (r.tone === "overdue") return t("cho.quaHan", { days: r.days });
  if (r.days === 0) return t("cho.homNay");
  return t("cho.conNgay", { days: r.days, date: r.dueYmd ? fmtYmd(r.dueYmd) : "" });
}

export function CeoCashPending({ view, locale }: { view: CashView; locale: BizLocale }) {
  const t = useTranslations("components.ceo.cash");
  const d = view.debt;
  let body: ReactNode;
  if (!d) body = <MockBlockError text={t("loiKhoi")} />;
  else if (d.pending.length === 0) body = <MockEmpty text={t("cho.trong")} />;
  else
    body = (
      <ul className="divide-y divide-[#e8eee6]" data-ceo-cash-pending-list>
        {d.pending.map((r) => (
          <li key={`${r.kind}-${r.id}`} className="flex items-start gap-3 py-3 first:pt-0 last:pb-0" data-pending={r.tone}>
            <i
              className="mt-[5px] h-[10px] w-[10px] shrink-0 rounded-full"
              style={{ background: r.tone === "overdue" ? CASH_MOCK.red : CASH_MOCK.orange }}
              aria-label={r.tone === "overdue" ? t("cho.chamDo") : t("cho.chamVang")}
              role="img"
            />
            <div className="min-w-0 flex-1">
              <div className="text-[14px] font-semibold text-[#172b25]">
                {t(`cho.loai.${r.kind}`)} {r.code}
              </div>
              <div className="text-[13px] text-[#667a70]">
                <MoneyText value={money(r.amount, locale)} className="whitespace-nowrap font-medium text-[#172b25]" />
                {" · "}
                <span className={r.tone === "overdue" ? "text-[#a84839]" : undefined}>{pendingWhen(r, t)}</span>
                {r.label ? <span className="break-words"> · {r.label}</span> : null}
              </div>
            </div>
            <Link href={r.href} className={cn(mockButton, "h-7 px-2.5 text-[12px]")} aria-label={t("cho.xemAria", { code: r.code })}>
              {t("cho.xem")}
            </Link>
          </li>
        ))}
      </ul>
    );
  return (
    <MockCard id="ceo-cash-pending" title={t("cho.tieuDe")} sub={t("cho.phuDe")} attrs={{ "data-ceo-cash-pending": "" }}>
      {body}
    </MockCard>
  );
}

// ---------- Công nợ theo khách ----------

export function CeoCashClients({ view, locale }: { view: CashView; locale: BizLocale }) {
  const t = useTranslations("components.ceo.cash");
  const d = view.debt;
  const c = d?.clients;
  const cell = (href: string, children: ReactNode, className?: string, first?: boolean) => (
    <td className={cn(mockTable.td, "p-0", className)}>
      <Link href={href} className="block p-3" tabIndex={first ? undefined : -1} aria-hidden={first ? undefined : true}>
        {children}
      </Link>
    </td>
  );
  let body: ReactNode;
  if (!d || !c) body = <MockBlockError text={t("loiKhoi")} />;
  else if (c.rows.length === 0) body = <MockEmpty text={t("chuaCoDuLieu")} />;
  else
    body = (
      <div className="overflow-x-auto rounded-[10px] border border-[#e8eee6]">
        <table className={cn(mockTable.table, "min-w-[640px]")} data-ceo-cash-clients-table={c.rows.length}>
          <thead>
            <tr>
              <th scope="col" className={mockTable.th}>
                {t("khach.cotKhach")}
              </th>
              <th scope="col" className={cn(mockTable.th, "text-right")}>
                {t("khach.cotDaThu")}
              </th>
              <th scope="col" className={cn(mockTable.th, "text-right")}>
                {t("khach.cotConPhaiThu")}
              </th>
              <th scope="col" className={cn(mockTable.th, "text-right")}>
                {t("khach.cotQuaHan")}
              </th>
              <th scope="col" className={mockTable.th}>
                {t("khach.cotTrangThai")}
              </th>
            </tr>
          </thead>
          <tbody>
            {c.rows.map((r) => (
              <tr key={r.customerId} className={cn(mockTable.tr, "cursor-pointer")} data-client-debt={r.status}>
                {cell(r.href, <span className="font-semibold">{r.name}</span>, "min-w-[180px]", true)}
                {cell(r.href, r.received === null ? <MockMissing>{t("chuaCoDuLieu")}</MockMissing> : <MoneyText value={money(r.received, locale)} />, mockTable.num)}
                {cell(r.href, <MoneyText value={money(r.receivable, locale)} className="font-semibold" />, mockTable.num)}
                {cell(r.href, <MoneyText value={money(r.overdue, locale)} className={r.overdue > 0 ? "text-[#a84839]" : undefined} />, mockTable.num)}
                {cell(r.href, <MockPill tone={r.status === "REVIEW" ? "review" : "watch"}>{t(`khach.trangThai.${r.status}`)}</MockPill>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  return (
    <MockCard
      id="ceo-cash-clients"
      title={t("khach.tieuDe")}
      sub={t("khach.phuDe")}
      action={
        <Link href={arapHref()} className={mockButton}>
          {t("khach.nguon")}
        </Link>
      }
      attrs={{ "data-ceo-cash-clients": "" }}
    >
      {body}
      <p className="mt-3 text-[12px] text-[#667a70]">
        {t("khach.ghiChu")}
        {c && c.unassigned > 0 ? ` · ${t("khach.chuaGanKhach", { amount: money(c.unassigned, locale) })}` : ""}
      </p>
    </MockCard>
  );
}

// ---------- Top 5 khoản cần chi (phần giữ của OS) ----------

function TopTable({ rows, empty, locale, t }: { rows: readonly CashTopRow[]; empty: string; locale: BizLocale; t: Tr }) {
  if (rows.length === 0) return <MockEmpty text={empty} />;
  return (
    <div className="overflow-x-auto rounded-[10px] border border-[#e8eee6]">
      <table className={cn(mockTable.table, "min-w-[520px]")}>
        <thead>
          <tr>
            <th scope="col" className={mockTable.th}>
              {t("top.chungTu")}
            </th>
            <th scope="col" className={mockTable.th}>
              {t("top.han")}
            </th>
            <th scope="col" className={cn(mockTable.th, "text-right")}>
              {t("top.soTien")}
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const main: ReactNode = (
              <>
                <span className="block font-semibold">
                  <span className="mr-1.5 rounded border border-[#dce5dc] px-1 py-px text-[10px] font-medium text-[#667a70]">{t(`top.loai.${r.kind}`)}</span>
                  {r.code}
                </span>
                {r.label && <span className="block break-words text-[12px] text-[#667a70]">{r.label}</span>}
              </>
            );
            return (
              <tr key={`${r.kind}-${r.id}`} className={mockTable.tr} data-ceo-cash-top-row={r.kind}>
                <td className={cn(mockTable.td, "max-w-[320px] align-top")}>
                  {r.href ? (
                    <Link href={r.href} className="block hover:underline" title={t("top.moGoc")}>
                      {main}
                    </Link>
                  ) : (
                    main
                  )}
                </td>
                <td className={cn(mockTable.td, "whitespace-nowrap align-top", r.overdue ? "font-medium text-[#a84839]" : undefined)}>
                  {r.dueYmd ? fmtYmd(r.dueYmd) : t("top.chuaCoHan")}
                  {r.overdue ? ` · ${t("top.quaHanNgay", { days: r.daysOverdue })}` : ""}
                </td>
                <td className={cn(mockTable.td, mockTable.num, "align-top font-semibold")}>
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

/** Top 5 khoản cần chi (có ít hơn 5 khoản → hiện đúng số đang có). */
export function CeoCashTopPay({ view, locale }: { view: CashView; locale: BizLocale }) {
  const t = useTranslations("components.ceo.cash");
  const d = view.debt;
  return (
    <MockCard id="ceo-cash-top-out" title={t("top.canChi")} sub={t("top.canChiPhuDe")} attrs={{ "data-ceo-cash-top": "" }}>
      {d ? <TopTable rows={d.topPay} empty={t("chuaCoDuLieu")} locale={locale} t={t} /> : <MockBlockError text={t("loiKhoi")} />}
    </MockCard>
  );
}

/** Đang tải (Suspense): khung đúng bố cục mới — banner, 4 thẻ, 2 hàng thẻ đôi, bảng theo khách, phần giữ của OS. Không có số. */
export function CeoCashSkeleton({ label }: { label: string }) {
  const box = "animate-pulse rounded-[16px] border border-[#dce5dc] bg-[#f6f8f5]";
  return (
    <div role="status" aria-busy="true" aria-label={label} className="space-y-[14px]" data-screen-state="loading">
      <span className="sr-only">{label}</span>
      <div className={cn(box, "h-[130px] rounded-[18px]")} />
      <div className="grid grid-cols-2 gap-3 min-[1101px]:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className={cn(box, "h-[110px] rounded-[14px]")} />
        ))}
      </div>
      <div className={mockRow}>
        <div className={cn(box, "h-80")} />
        <div className={cn(box, "h-80")} />
      </div>
      <div className={mockRow}>
        <div className={cn(box, "h-80")} />
        <div className={cn(box, "h-80")} />
      </div>
      <div className={cn(box, "h-72")} />
      <div className={cn(box, "h-16")} />
      <div className="grid grid-cols-2 gap-3 min-[1180px]:grid-cols-5">
        {Array.from({ length: 5 }, (_, i) => (
          <div key={i} className={cn(box, "h-[110px] rounded-[14px]")} />
        ))}
      </div>
    </div>
  );
}
