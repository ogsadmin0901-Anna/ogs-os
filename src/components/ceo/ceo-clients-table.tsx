"use client";

import Link from "next/link";
import { useMemo, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Search, Trash2 } from "lucide-react";
import { CustomSelect } from "@/components/custom-select";
import { MoneyText } from "@/components/os/os-ui";
import { OverflowMenu } from "@/components/os/overflow-menu";
import { CustomerPurgeFlow } from "@/components/clients/client-delete-flow";
import { cn } from "@/lib/utils";
import type { BizLocale } from "@/lib/ceo/goal-business-i18n";
import { formatBizValue } from "@/lib/ceo/goal-business-model";
import { formatOneDecimal } from "@/lib/ceo/ceo-goal-cards-model";
import { fmtYmd } from "@/lib/ceo/ceo-ops-model";
import { CLIENT_STATUSES } from "@/lib/crm/client-status-model";
import { RADAR_TIERS } from "@/lib/ceo/radar-model";
import {
  EMPTY_CLIENT_FILTER,
  FILTER_NONE,
  NO_CLIENT_STATUS,
  clientFilterOptions,
  filterClientRows,
  marginRatioOf,
  riskLevelOf,
  searchClientRows,
  type ClientRisk,
  type ClientRowKey,
  type ClientTableFilter,
  type ClientTableRow,
  type MoneyState,
  type RiskLevel,
} from "@/lib/ceo/ceo-clients-model";

// Bảng «Client portfolio» của tab «Danh mục khách hàng» (OGS-341, dựng theo mockup Anna 28/12): Client · Brand · PIC · Status · Tier · Revenue
// · Margin · HĐ hết hạn · Risk. Đầu thẻ có ô tìm (client / brand / PIC) + lọc Status như mockup, thêm lọc Brand / PIC / Tier theo spec
// (filterClientRows — mọi điều kiện cùng lúc). Status / Risk là pill (Risk Thấp / Vừa / Cao + lý do bên dưới). Bấm 1 dòng → hồ sơ CRM của
// khách (tên khách là link — bàn phím / mở tab mới). Không lọc → thêm dòng «Chưa gắn khách» + Tổng doanh thu kỳ (= Revenue Actual Tab 1).
// OGS-444: `canDelete` (CEO V6.3) → cột cuối có nút ⋯ «Xoá» mỗi dòng: hộp xác nhận hỏi máy chủ rồi liệt kê dữ liệu xoá kèm / mục chặn; xoá xong
// làm mới tab (khách biến mất khỏi bảng và số đếm). Bấm trong ô nút không mở hồ sơ khách.

const ALL = "all";
const money = (v: number, locale: BizLocale) => formatBizValue("VND", v, locale);

type Key = keyof ClientTableFilter;

const PILL = "inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold";
const PILL_TONE = {
  green: "bg-[#e3efe7] text-[#2f6a4f]",
  orange: "bg-[#fbeedc] text-[#a3601a]",
  red: "bg-[#f8e2df] text-[#a6433a]",
  gray: "bg-os-soft text-os-muted",
} as const;
const STATUS_TONE: Record<ClientRowKey, keyof typeof PILL_TONE> = {
  ACTIVE: "green",
  PITCHING: "orange",
  NEGOTIATING: "gray",
  PAUSED: "gray",
  INACTIVE: "gray",
  CANCELLED: "red",
  [NO_CLIENT_STATUS]: "gray",
};
const RISK_TONE: Record<RiskLevel, keyof typeof PILL_TONE> = { low: "green", medium: "orange", high: "red", unknown: "gray" };

export function CeoClientsTable({
  rows,
  money: state,
  unassignedRevenue,
  totalRevenue,
  contractsError,
  riskUnchecked,
  locale,
  canDelete = false,
}: {
  rows: ClientTableRow[];
  money: MoneyState;
  unassignedRevenue: number | null;
  totalRevenue: number | null;
  contractsError: boolean;
  /** Điều Risk chưa xét được (xem ClientPortfolio.riskUnchecked). */
  riskUnchecked: readonly ClientRisk[];
  locale: BizLocale;
  /** OGS-444: CEO V6.3 xoá được khách → cột ⋯ Xoá. Máy chủ kiểm lại mọi lần xoá. */
  canDelete?: boolean;
}) {
  const t = useTranslations("components.ceo.clientsTab");
  const tStatus = useTranslations("common.clientStatus");
  const tDel = useTranslations("components.clients.deleteFlow");
  const router = useRouter();
  const [purgeTarget, setPurgeTarget] = useState<{ id: string; name: string; code: string | null } | null>(null);
  const [filter, setFilter] = useState<ClientTableFilter>(EMPTY_CLIENT_FILTER);
  const [q, setQ] = useState("");
  const options = useMemo(() => clientFilterOptions(rows), [rows]);
  const shown = useMemo(() => searchClientRows(filterClientRows(rows, filter), q), [rows, filter, q]);
  const filtered = Object.values(filter).some((v) => v !== null) || q.trim() !== "";
  const hasMoney = state === "ok";

  const set = (key: Key) => (v: string) => setFilter((f) => ({ ...f, [key]: v === ALL ? null : v }));
  const statusLabel = (k: string) => (k === NO_CLIENT_STATUS ? t("chuaCoTrangThai") : tStatus(k));
  const muted = (text: string) => <span className="text-[12px] italic text-os-muted">{text}</span>;
  const noData = muted(t("chuaCoDuLieu"));
  const moneyCell = (v: number | null): ReactNode => (state === "noPermission" ? muted(t("canQuyenTien")) : v === null ? noData : <MoneyText value={money(v, locale)} />);
  const marginCell = (r: ClientTableRow): ReactNode => {
    if (state === "noPermission") return muted(t("canQuyenTien"));
    if (r.margin === null) return noData;
    const ratio = marginRatioOf(r.revenue, r.margin);
    return (
      <span className={cn("block", r.margin < 0 ? "text-os-danger" : "text-os-ink")}>
        <span className="font-semibold tabular-nums">{ratio === null ? "—" : `${formatOneDecimal(ratio * 100, locale)}%`}</span>
        <span className="block text-[11px] text-os-muted">
          <MoneyText value={money(r.margin, locale)} />
        </span>
      </span>
    );
  };

  const selects: { key: Key; label: string; options: { value: string; label: string }[] }[] = [
    {
      key: "status",
      label: t("table.status"),
      options: [
        { value: ALL, label: t("table.moiTrangThai") },
        ...[...CLIENT_STATUSES, ...(rows.some((r) => r.status === NO_CLIENT_STATUS) ? [NO_CLIENT_STATUS] : [])].map((s) => ({ value: s, label: statusLabel(s) })),
      ],
    },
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
  ];

  const showUnassigned = !filtered && hasMoney && (unassignedRevenue ?? 0) !== 0;
  const th = "px-3 py-2.5 text-[11px] font-semibold uppercase tracking-wide whitespace-nowrap";
  const td = "px-3 py-3";
  // Cột Client cố định khi cuộn ngang (màn hẹp): nền theo dòng để chữ cột khác không lộ qua.
  const stickyCol = "sticky left-0 z-10 bg-os-surface";

  return (
    <section id="ceo-clients-list" className="min-w-0 rounded-xl border border-os-line bg-os-surface p-5">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-[15px] font-semibold text-os-ink">{t("table.tieuDe")}</h3>
          <p className="my-0.5 text-[12px] text-os-muted">{t("table.phuDe")}</p>
          <p className="text-[12px] text-os-muted">{t("table.soDong", { shown: shown.length, total: rows.length })}</p>
        </div>
        <div className="flex w-full flex-wrap items-center gap-2 lg:w-auto lg:justify-end" data-ceo-clients-filter>
          <label className="relative block w-full sm:w-[220px]">
            <span className="sr-only">{t("table.timKiem")}</span>
            <Search size={14} aria-hidden className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-os-muted" />
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={t("table.timKiem")}
              className="h-8 w-full rounded-lg border border-os-line bg-os-surface pl-8 pr-2.5 text-[13px] text-os-ink placeholder:text-os-muted focus:border-os-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-os-accent/40"
            />
          </label>
          {selects.map((s) => (
            <div key={s.key} className="w-full min-w-0 sm:w-[170px]">
              <CustomSelect size="sm" aria-label={s.label} value={filter[s.key] ?? ALL} options={s.options} onChange={set(s.key)} />
            </div>
          ))}
          {filtered && (
            <button
              type="button"
              onClick={() => {
                setFilter(EMPTY_CLIENT_FILTER);
                setQ("");
              }}
              className="h-8 rounded-lg px-2.5 text-[12px] font-medium text-os-muted hover:bg-os-soft"
            >
              {t("table.xoaLoc")}
            </button>
          )}
        </div>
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
              <tr className="border-b border-os-line text-left text-os-muted">
                <th scope="col" className={cn(th, stickyCol)}>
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
                {canDelete && (
                  <th scope="col" className={cn(th, "w-10")}>
                    <span className="sr-only">{tDel("xoa")}</span>
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => {
                const level = riskLevelOf(r.risks, riskUnchecked);
                return (
                  <tr
                    key={r.id}
                    className="group cursor-pointer border-b border-os-line align-top last:border-b-0 hover:bg-os-soft"
                    data-client-row={r.id}
                    onClick={(e) => {
                      if ((e.target as HTMLElement).closest("a")) return;
                      router.push(r.href);
                    }}
                  >
                    <td className={cn(td, stickyCol, "text-os-ink group-hover:bg-os-soft")}>
                      <Link href={r.href} className="font-medium hover:underline" aria-label={t("table.moHoSo", { name: r.name })}>
                        {r.name}
                      </Link>
                      {r.code && <span className="block text-[11px] text-os-muted">{r.code}</span>}
                    </td>
                    <td className={cn(td, "text-os-ink")}>{r.brands.length ? r.brands.join(", ") : <span className="text-os-muted">—</span>}</td>
                    <td className={cn(td, "text-os-ink")}>{r.picName ?? <span className="text-os-muted">—</span>}</td>
                    <td className={td}>
                      <span className={cn(PILL, PILL_TONE[STATUS_TONE[r.status]])}>{statusLabel(r.status)}</span>
                    </td>
                    <td className={cn(td, "font-semibold text-os-ink")}>{state === "noPermission" ? muted(t("canQuyenTien")) : (r.tier ?? noData)}</td>
                    <td className={cn(td, "text-right text-os-ink")}>{moneyCell(r.revenue)}</td>
                    <td className={cn(td, "text-right")}>{marginCell(r)}</td>
                    <td className={cn(td, "whitespace-nowrap text-os-ink")}>{r.contractEnd ? fmtYmd(r.contractEnd) : noData}</td>
                    <td className={td} data-client-risk={r.risks.join(",")} data-client-risk-level={level}>
                      <span className={cn(PILL, PILL_TONE[RISK_TONE[level]])}>{t(`table.riskLevel.${level}`)}</span>
                      {(r.risks.length > 0 || riskUnchecked.length > 0) && (
                        <ul className="mt-1 space-y-0.5">
                          {r.risks.map((k) => (
                            <li key={k} className="whitespace-nowrap text-[11px] text-os-muted">
                              {t(`table.risks.${k}`)}
                            </li>
                          ))}
                          {riskUnchecked.map((k) => (
                            <li key={`unchecked-${k}`} className="whitespace-nowrap text-[11px] italic text-os-muted" data-client-risk-unchecked={k}>
                              {t(`table.riskUnchecked.${k}`)}
                            </li>
                          ))}
                        </ul>
                      )}
                    </td>
                    {canDelete && (
                      // Chặn nổi bọt: bấm nút / mục menu (menu portal nhưng sự kiện React vẫn đi qua dòng) không mở hồ sơ khách.
                      <td className={cn(td, "w-10 py-2 text-right")} onClick={(e) => e.stopPropagation()} data-client-row-actions>
                        <OverflowMenu
                          label={tDel("thaoTacKhach", { name: r.name })}
                          items={[
                            {
                              key: "delete",
                              label: tDel("xoa"),
                              icon: <Trash2 size={15} />,
                              danger: true,
                              onSelect: () => setPurgeTarget({ id: r.id, name: r.name, code: r.code }),
                            },
                          ]}
                        />
                      </td>
                    )}
                  </tr>
                );
              })}
              {showUnassigned && (
                <tr className="border-b border-os-line last:border-b-0" data-client-row="unassigned">
                  <td className={cn(td, "italic text-os-muted")} colSpan={5}>
                    {t("chuaGanKhach")} <span className="not-italic">· {t("table.chuaGanKhachGhiChu")}</span>
                    <span className="block text-[11px] not-italic">{t("table.chuaGanKhachLamTron")}</span>
                  </td>
                  <td className={cn(td, "text-right text-os-ink")}>{moneyCell(unassignedRevenue)}</td>
                  <td colSpan={canDelete ? 4 : 3} />
                </tr>
              )}
            </tbody>
            {!filtered && hasMoney && totalRevenue !== null && (
              <tfoot>
                <tr className="border-t-2 border-os-line font-semibold text-os-ink">
                  <th scope="row" colSpan={5} className="px-3 py-2.5 text-left">
                    {t("table.tongDoanhThu")}
                  </th>
                  <td className="px-3 py-2.5 text-right" data-client-table-total={totalRevenue}>
                    <MoneyText value={money(totalRevenue, locale)} />
                  </td>
                  <td colSpan={canDelete ? 4 : 3} />
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      )}
      {canDelete && (
        <CustomerPurgeFlow
          target={purgeTarget}
          onClose={() => setPurgeTarget(null)}
          onDeleted={() => {
            setPurgeTarget(null);
            router.refresh();
          }}
        />
      )}
      {contractsError && (
        <p className="mt-3 text-[12px] text-os-muted">
          {t("chuaCoDuLieu")}: {t("table.hdHetHan")}
        </p>
      )}
    </section>
  );
}
