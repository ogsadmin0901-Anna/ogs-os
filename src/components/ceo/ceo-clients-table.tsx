"use client";

import Link from "next/link";
import { useMemo, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { CustomSelect } from "@/components/custom-select";
import { MoneyText, SectionCard } from "@/components/os/os-ui";
import { cn } from "@/lib/utils";
import type { BizLocale } from "@/lib/ceo/goal-business-i18n";
import { formatBizValue } from "@/lib/ceo/goal-business-model";
import { fmtYmd } from "@/lib/ceo/ceo-ops-model";
import { CLIENT_STATUSES } from "@/lib/crm/client-status-model";
import { RADAR_TIERS } from "@/lib/ceo/radar-model";
import {
  EMPTY_CLIENT_FILTER,
  FILTER_NONE,
  NO_CLIENT_STATUS,
  clientFilterOptions,
  filterClientRows,
  type ClientTableFilter,
  type ClientTableRow,
  type MoneyState,
} from "@/lib/ceo/ceo-clients-model";

// Bảng khách của tab «Danh mục khách hàng» (OGS-341): Client · Brand · PIC · Status · Tier · Revenue · Margin · HĐ hết hạn · Risk. Lọc
// Brand / PIC / Tier / Status ngay trên máy (filterClientRows — mọi điều kiện cùng lúc). Bấm 1 dòng → hồ sơ CRM của khách (tên khách là
// link — bàn phím / mở tab mới). Không lọc → thêm dòng «Chưa gắn khách» + Tổng doanh thu kỳ (= Revenue Actual Tab 1). Chỉ xem.

const ALL = "all";
const money = (v: number, locale: BizLocale) => formatBizValue("VND", v, locale);

type Key = keyof ClientTableFilter;

export function CeoClientsTable({
  rows,
  money: state,
  unassignedRevenue,
  totalRevenue,
  contractsError,
  locale,
}: {
  rows: ClientTableRow[];
  money: MoneyState;
  unassignedRevenue: number | null;
  totalRevenue: number | null;
  contractsError: boolean;
  locale: BizLocale;
}) {
  const t = useTranslations("components.ceo.clientsTab");
  const tStatus = useTranslations("common.clientStatus");
  const router = useRouter();
  const [filter, setFilter] = useState<ClientTableFilter>(EMPTY_CLIENT_FILTER);
  const options = useMemo(() => clientFilterOptions(rows), [rows]);
  const shown = useMemo(() => filterClientRows(rows, filter), [rows, filter]);
  const filtered = Object.values(filter).some((v) => v !== null);
  const hasMoney = state === "ok";

  const set = (key: Key) => (v: string) => setFilter((f) => ({ ...f, [key]: v === ALL ? null : v }));
  const statusLabel = (k: string) => (k === NO_CLIENT_STATUS ? t("chuaCoTrangThai") : tStatus(k));
  const noData = <span className="text-[12px] italic text-os-muted">{t("chuaCoDuLieu")}</span>;
  const moneyCell = (v: number | null): ReactNode =>
    state === "noPermission" ? <span className="text-[12px] italic text-os-muted">{t("canQuyenTien")}</span> : v === null ? noData : <MoneyText value={money(v, locale)} />;

  const selects: { key: Key; label: string; options: { value: string; label: string }[] }[] = [
    {
      key: "brand",
      label: t("table.brand"),
      options: [
        { value: ALL, label: t("table.moiNhan") },
        ...options.brands.map((b) => ({ value: b, label: b })),
        ...(options.noBrand ? [{ value: FILTER_NONE, label: t("table.chuaCoNhan") }] : []),
      ],
    },
    {
      key: "pic",
      label: t("table.pic"),
      options: [
        { value: ALL, label: t("table.moiPic") },
        ...options.pics.map((p) => ({ value: p.id, label: p.name })),
        ...(options.noPic ? [{ value: FILTER_NONE, label: t("table.chuaCoPic") }] : []),
      ],
    },
    ...(hasMoney
      ? [
          {
            key: "tier" as const,
            label: t("table.tier"),
            options: [
              { value: ALL, label: t("table.moiTier") },
              ...RADAR_TIERS.map((x) => ({ value: x, label: x })),
              { value: FILTER_NONE, label: t("table.chuaCoTier") },
            ],
          },
        ]
      : []),
    {
      key: "status",
      label: t("table.status"),
      options: [
        { value: ALL, label: t("table.moiTrangThai") },
        ...[...CLIENT_STATUSES, ...(rows.some((r) => r.status === NO_CLIENT_STATUS) ? [NO_CLIENT_STATUS] : [])].map((s) => ({ value: s, label: statusLabel(s) })),
      ],
    },
  ];

  const showUnassigned = !filtered && hasMoney && (unassignedRevenue ?? 0) !== 0;
  const th = "px-3 py-2 font-medium whitespace-nowrap";

  return (
    <SectionCard
      id="ceo-clients-list"
      title={t("table.tieuDe")}
      subtitle={t("table.phuDe")}
      action={<span className="text-[12px] text-os-muted">{t("table.soDong", { shown: shown.length, total: rows.length })}</span>}
    >
      <div className="mb-3 flex flex-wrap items-end gap-3" data-ceo-clients-filter>
        {selects.map((s) => (
          <div key={s.key} className="flex w-full min-w-0 flex-col gap-1 text-[12px] font-medium text-os-muted sm:w-[200px]">
            <span>{s.label}</span>
            <CustomSelect size="sm" aria-label={s.label} value={filter[s.key] ?? ALL} options={s.options} onChange={set(s.key)} />
          </div>
        ))}
        {filtered && (
          <button type="button" onClick={() => setFilter(EMPTY_CLIENT_FILTER)} className="h-8 rounded-md px-2.5 text-[12px] font-medium text-os-muted hover:bg-os-soft">
            {t("table.xoaLoc")}
          </button>
        )}
      </div>

      {rows.length === 0 && !showUnassigned ? (
        <p className="py-6 text-center text-[13px] text-os-muted" data-screen-state="empty">
          {t("trong")}
        </p>
      ) : shown.length === 0 && !showUnassigned ? (
        <p className="py-6 text-center text-[13px] text-os-muted" data-screen-state="empty">
          {t("table.trongLoc")}
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1080px] border-collapse text-[13px]" data-client-rows={shown.length}>
            <thead>
              <tr className="border-b border-os-line bg-os-soft text-left text-[12px] text-os-muted">
                <th scope="col" className={th}>
                  {t("table.client")}
                </th>
                <th scope="col" className={th}>
                  {t("table.brand")}
                </th>
                <th scope="col" className={th}>
                  {t("table.pic")}
                </th>
                <th scope="col" className={th}>
                  {t("table.status")}
                </th>
                <th scope="col" className={th}>
                  {t("table.tier")}
                </th>
                <th scope="col" className={cn(th, "text-right")}>
                  {t("table.revenue")}
                </th>
                <th scope="col" className={cn(th, "text-right")}>
                  {t("table.margin")}
                </th>
                <th scope="col" className={th}>
                  {t("table.hdHetHan")}
                </th>
                <th scope="col" className={th}>
                  {t("table.risk")}
                </th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr
                  key={r.id}
                  className="cursor-pointer border-b border-os-line align-top last:border-b-0 hover:bg-os-soft"
                  data-client-row={r.id}
                  onClick={(e) => {
                    if ((e.target as HTMLElement).closest("a")) return;
                    router.push(r.href);
                  }}
                >
                  <td className="px-3 py-2 text-os-ink">
                    <Link href={r.href} className="font-medium hover:underline" aria-label={t("table.moHoSo", { name: r.name })}>
                      {r.name}
                    </Link>
                    {r.code && <span className="block text-[11px] text-os-muted">{r.code}</span>}
                  </td>
                  <td className="px-3 py-2 text-os-ink">{r.brands.length ? r.brands.join(", ") : <span className="text-os-muted">—</span>}</td>
                  <td className="px-3 py-2 text-os-ink">{r.picName ?? <span className="text-os-muted">—</span>}</td>
                  <td className="px-3 py-2 whitespace-nowrap text-os-ink">{statusLabel(r.status)}</td>
                  <td className="px-3 py-2 text-os-ink">{state === "noPermission" ? <span className="text-[12px] italic text-os-muted">{t("canQuyenTien")}</span> : (r.tier ?? noData)}</td>
                  <td className="px-3 py-2 text-right text-os-ink">{moneyCell(r.revenue)}</td>
                  <td className={cn("px-3 py-2 text-right", r.margin !== null && r.margin < 0 ? "text-os-danger" : "text-os-ink")}>{moneyCell(r.margin)}</td>
                  <td className="px-3 py-2 whitespace-nowrap text-os-ink">{r.contractEnd ? fmtYmd(r.contractEnd) : noData}</td>
                  <td className="px-3 py-2">
                    {r.risks.length === 0 ? (
                      <span className="text-os-muted">—</span>
                    ) : (
                      <ul className="space-y-0.5" data-client-risk={r.risks.join(",")}>
                        {r.risks.map((k) => (
                          <li key={k} className="whitespace-nowrap text-[12px] font-medium text-os-danger">
                            {t(`table.risks.${k}`)}
                          </li>
                        ))}
                      </ul>
                    )}
                  </td>
                </tr>
              ))}
              {showUnassigned && (
                <tr className="border-b border-os-line last:border-b-0" data-client-row="unassigned">
                  <td className="px-3 py-2 italic text-os-muted" colSpan={5}>
                    {t("chuaGanKhach")} <span className="not-italic">· {t("table.chuaGanKhachGhiChu")}</span>
                  </td>
                  <td className="px-3 py-2 text-right text-os-ink">{moneyCell(unassignedRevenue)}</td>
                  <td colSpan={3} />
                </tr>
              )}
            </tbody>
            {!filtered && hasMoney && totalRevenue !== null && (
              <tfoot>
                <tr className="border-t-2 border-os-line font-semibold text-os-ink">
                  <th scope="row" colSpan={5} className="px-3 py-2 text-left">
                    {t("table.tongDoanhThu")}
                  </th>
                  <td className="px-3 py-2 text-right" data-client-table-total={totalRevenue}>
                    <MoneyText value={money(totalRevenue, locale)} />
                  </td>
                  <td colSpan={3} />
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      )}
      {contractsError && <p className="mt-3 text-[12px] text-os-muted">{t("chuaCoDuLieu")}: {t("table.hdHetHan")}</p>}
    </SectionCard>
  );
}
