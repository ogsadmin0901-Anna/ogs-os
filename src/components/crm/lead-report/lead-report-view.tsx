"use client";

import { useEffect, useId, useMemo, useState, type ReactNode } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { ChartColumn, Download, Table2, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import { getLeadSegmentDeals, type LeadDealItem, type LeadServiceOption } from "@/actions/crm-lead-report";
import type { LeadOptions } from "@/actions/crm-leads";
import { CustomSelect, type CustomSelectOption } from "@/components/custom-select";
import { MultiSelectFilter } from "@/components/filters/multi-select-filter";
import { FilterButton, FilterPanel } from "@/components/os/filter-panel";
import { OverflowMenu } from "@/components/os/overflow-menu";
import { SidePanel } from "@/components/side-panel";
import { SectionCard, TableScroll, TD, TD_RIGHT, TH, TH_RIGHT, THEAD_ROW, TBODY_ROW } from "@/components/sales/reports/report-ui";
import { downloadCsv, toCsv } from "@/components/sales/reports/report-csv";
import { formatAxisMoney, formatBucketTitle, formatCount, formatPct, formatPeriod, formatYmd } from "@/components/sales/reports/report-format";
import { useReportsNav } from "@/components/sales/reports/reports-frame";
import { ReportEmpty, SeriesKeyMark } from "@/components/sales/reports/report-ui";
import { actionErrorMessage } from "@/lib/action-error";
import { vnToday } from "@/lib/calendar-time";
import { LEAD_PHASE_COLOR, LEAD_PHASE_STACK, type LeadPhase } from "@/lib/crm/lead-phase";
import {
  activeLeadFilterCount,
  customLeadRange,
  LEAD_MONTHS,
  LEAD_QUARTERS,
  leadRange,
  leadReportRange,
  NONE_KEY,
  OTHER_KEY,
  type LeadReport,
  type LeadReportFilters,
  type LeadTopBlock,
} from "@/lib/crm/lead-report";
import { formatVnd } from "@/lib/sales/money";
import type { ReportPerson } from "@/components/sales/reports/reports-frame";
import type { Translate } from "@/i18n/translate";
import { cn } from "@/lib/utils";
import { HelpPopover, type TileHelp } from "@/components/crm/lead-report/help-popover";
import { StatusChip } from "@/components/crm/status-chip";
import { EmptyOptionAvatar, personOption } from "@/components/ui/person-option";
import { useTranslations } from "next-intl";
import { COMPANY_START_DATE } from "@/lib/company-start";

// Bảng tổng quan khách hàng (dashboard Lead) — docs/specs/CRM-lead-dashboard.md 7.5; OGS-100 làm gọn: 1 ô "Kỳ" (Năm / Quý / Tháng /
// Tùy chọn) + 1 nút "Bộ lọc" (ngăn: Dịch vụ, Nguồn lead, Người khai thác, chia cột theo Tuần / Tháng) + menu "⋯" (Tải CSV). Thẻ số có
// câu phụ tiếng Việt ngắn, cách tính trong nút "?". Thẻ "Số lượng Lead": 1 lead = 1 deal, kèm dòng "N khách chưa có deal". Bộ lọc
// trên URL (l*).

const LeadStackedChart = dynamic(() => import("@/components/crm/lead-report/lead-stacked-chart").then((m) => m.LeadStackedChart), {
  ssr: false,
  loading: () => <div className="h-full animate-pulse rounded-md bg-slate-50 motion-reduce:animate-none" />,
});

type Report = LeadReport & { years: number[]; customersWithoutDeal: number; services: LeadServiceOption[] };
type Segment = { bucket: string; kind: "phase" | "source" | "person"; key: string; title: string; part?: "won" | "open" | "all" };

const listParam = (ids: string[]) => (ids.length ? ids.join(",") : null);

/** Nhãn của nhóm gộp trong Top nguồn / người ("Chưa gán", "Khác") theo ngôn ngữ. */
function localizeBlock(block: LeadTopBlock, t: Translate): LeadTopBlock {
  const label = (key: string, fallback: string) => (key === NONE_KEY ? t("chuaGan") : key === OTHER_KEY ? t("khac") : fallback);
  return {
    series: block.series.map((s) => ({ ...s, label: label(s.key, s.label) })),
    points: block.points,
    ranking: block.ranking.map((r) => ({ ...r, label: label(r.key, r.label) })),
  };
}

export function LeadReportView({
  spaceId,
  report,
  filters,
  options,
  members,
}: {
  spaceId: string;
  report: Report;
  filters: LeadReportFilters;
  options: LeadOptions;
  members: ReportPerson[];
}) {
  const tReportFormat = useTranslations("components.sales.reports.reportFormat");
  const t = useTranslations("components.crm.leadReport.view");
  const tPhase = useTranslations("common.leadPhase");
  const { navigate, spaceName } = useReportsNav();
  const [showLost, setShowLost] = useState(true);
  const [segment, setSegment] = useState<Segment | null>(null);
  const range = { from: report.from, to: report.to };
  const title = (bucket: string) => formatBucketTitle(tReportFormat, bucket, report.granularity, range);
  const labelOf = useMemo(() => new Map(report.buckets.map((b) => [b.bucket, b.label])), [report.buckets]);
  const stageName = useMemo(() => new Map(report.stages.map((s) => [s.id, s.name])), [report.stages]);
  const sources = useMemo(() => localizeBlock(report.sources, t), [report.sources, t]);
  const people = useMemo(() => localizeBlock(report.people, t), [report.people, t]);
  const phaseLabel = (p: LeadPhase) => tPhase(p);

  const phaseSeries = LEAD_PHASE_STACK.filter((p) => showLost || p !== "LOST").map((p) => ({ key: p, label: phaseLabel(p), color: LEAD_PHASE_COLOR[p] }));
  const countData = report.buckets.map((b) => ({ bucket: b.bucket, label: b.label, values: b.counts }));
  const gpData = report.buckets.map((b) => ({ bucket: b.bucket, label: b.label, values: b.gp }));
  const bucketOf = (bucket: string) => report.buckets.find((b) => b.bucket === bucket);
  const phaseExtra = (bucket: string) => {
    const b = bucketOf(bucket);
    if (!b) return null;
    const stages = Object.entries(b.stages).sort((x, y) => y[1] - x[1]);
    return (
      <>
        <p>{t("tyLeTrongCot", { q: formatPct(b.qLeadRate), win: formatPct(b.winRate) })}</p>
        {stages.length > 0 && <p className="mt-0.5">{stages.map(([id, n]) => `${id === NONE_KEY ? t("chuaCoGiaiDoan") : stageName.get(id) ?? "?"}: ${n}`).join(" · ")}</p>}
      </>
    );
  };
  const empty = report.summary.leads === 0;
  const pct1 = (v: number | null) => (v == null ? null : Math.round(v * 10) / 10);

  function exportCsv() {
    const rows: (string | number | null)[][] = [
      [t("csv.tieuDe"), spaceName],
      [t("csv.ky"), formatPeriod(report.from, report.to), t("csv.chiaTheo"), report.granularity === "week" ? t("tuan") : t("thang")],
      [],
      [
        t("csv.ky"),
        ...LEAD_PHASE_STACK.map((p) => t("csv.soLeadPhase", { phase: phaseLabel(p) })),
        ...LEAD_PHASE_STACK.map((p) => t("csv.laiGopPhase", { phase: phaseLabel(p) })),
        t("csv.tyLeDuDieuKien"),
        t("csv.tyLeThang"),
      ],
      ...report.buckets.map((b) => [title(b.bucket), ...LEAD_PHASE_STACK.map((p) => b.counts[p]), ...LEAD_PHASE_STACK.map((p) => b.gp[p]), pct1(b.qLeadRate), pct1(b.winRate)]),
      [],
      [t("nguonLead"), t("csv.soLead"), t("laiGopChuaChot"), t("laiGopDaChot"), t("csv.tyLeThang")],
      ...sources.ranking.map((r) => [r.label, r.leads, r.gpOpen, r.gpWon, pct1(r.winRate)]),
      [],
      [t("nguoiKhaiThac"), t("csv.soLead"), t("laiGopChuaChot"), t("laiGopDaChot"), t("csv.tyLeThang")],
      ...people.ranking.map((r) => [r.label, r.leads, r.gpOpen, r.gpWon, pct1(r.winRate)]),
    ];
    downloadCsv(`tong-quan-khach-hang_${report.from}_${report.to}.csv`, toCsv(rows));
  }

  const segmentTitle = (label: string, part: "won" | "open" | "all") =>
    t("doanCaKy", { label, part: part === "won" ? t("laiGopDaChot") : part === "open" ? t("laiGopChuaChot") : t("tatCaLead") });

  return (
    <div className="space-y-4" data-testid="lead-report">
      <LeadFilterBar
        filters={filters}
        years={report.years}
        report={report}
        options={options}
        services={report.services}
        members={members}
        navigate={navigate}
        onCsv={exportCsv}
        canCsv={!empty}
      />

      {(report.warnings.noWonStage || report.warnings.noLostStage) && (
        <p className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] text-amber-800">
          <TriangleAlert size={14} className="mt-px shrink-0" aria-hidden />
          <span>
            {report.warnings.noWonStage && report.warnings.noLostStage ? t("chuaDanhDauCaHai") : report.warnings.noWonStage ? t("chuaDanhDauThang") : t("chuaDanhDauThua")}{" "}
            <Link href={`/spaces/${spaceId}/settings/pipeline-stages`} className="font-semibold underline">
              {t("moCaiDatGiaiDoan")}
            </Link>
          </span>
        </p>
      )}

      <SummaryTiles report={report} />

      {empty ? (
        <SectionCard title={t("tongQuanKhachHang")}>
          <ReportEmpty title={t("chuaCoLeadTrongKy")} hint={t("thuDoiKy")} />
        </SectionCard>
      ) : (
        <div className="grid gap-4 xl:grid-cols-2">
          <TopCard
            heading={t("topNguon")}
            entityLabel={t("nguon")}
            block={sources}
            onSelect={(key, part, label) => setSegment({ bucket: "", kind: "source", key, part, title: segmentTitle(label, part) })}
          />
          <TopCard
            heading={t("topNguoi")}
            entityLabel={t("nguoi")}
            block={people}
            onSelect={(key, part, label) => setSegment({ bucket: "", kind: "person", key, part, title: segmentTitle(label, part) })}
          />
          <ChartCard
            title={t("soLeadTheoGiaiDoan")}
            legend={phaseSeries}
            actions={<LostToggle on={showLost} onChange={setShowLost} />}
            chart={<LeadStackedChart data={countData} series={phaseSeries} formatValue={formatCount} formatAxis={formatCount} title={title} extra={phaseExtra}
              onSelect={(bucket, key) => setSegment({ bucket, kind: "phase", key, title: `${phaseLabel(key as LeadPhase)} · ${title(bucket)}` })} />}
            table={<PhaseTable report={report} field="counts" title={title} format={formatCount} />}
          />
          <ChartCard
            title={t("laiGopTheoGiaiDoan")}
            meta={t("laiGopNhapTrenDeal")}
            legend={phaseSeries}
            actions={<LostToggle on={showLost} onChange={setShowLost} />}
            chart={<LeadStackedChart data={gpData} series={phaseSeries} formatValue={formatVnd} formatAxis={(v) => formatAxisMoney(tReportFormat, v)} title={title} extra={phaseExtra}
              onSelect={(bucket, key) => setSegment({ bucket, kind: "phase", key, title: `${phaseLabel(key as LeadPhase)} · ${title(bucket)}` })} />}
            table={<PhaseTable report={report} field="gp" title={title} format={formatVnd} />}
          />
        </div>
      )}

      <SegmentPanel spaceId={spaceId} filters={filters} segment={segment} onClose={() => setSegment(null)} labelOf={labelOf} />
    </div>
  );
}

// ========== Bộ lọc ==========

function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: { value: T; label: string; disabled?: boolean }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex h-11 items-center rounded-md border border-[var(--os-line)] bg-white p-0.5 md:h-8">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          disabled={o.disabled}
          onClick={() => value !== o.value && onChange(o.value)}
          className={cn(
            "h-full rounded px-3 text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--os-accent)]/40 disabled:cursor-not-allowed disabled:opacity-40 md:text-[12px]",
            value === o.value ? "bg-[var(--os-primary)] text-white" : "text-slate-600 hover:bg-[var(--os-input)]",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

const YEAR_PREFIX = "y:";

/** Giá trị ô "Kỳ" của bộ lọc hiện tại. */
function periodValue(f: LeadReportFilters): string {
  return f.period === "year" ? `${YEAR_PREFIX}${f.year}` : f.period;
}

function LeadFilterBar({
  filters,
  years,
  report,
  options,
  services,
  members,
  navigate,
  onCsv,
  canCsv,
}: {
  filters: LeadReportFilters;
  years: number[];
  report: Report;
  options: LeadOptions;
  services: LeadServiceOption[];
  members: ReportPerson[];
  navigate: (patch: Record<string, string | null | undefined>) => void;
  onCsv: () => void;
  canCsv: boolean;
}) {
  const t = useTranslations("components.crm.leadReport.view");
  const today = vnToday();
  const thisYear = Number(today.slice(0, 4));
  const panelId = useId();
  const [open, setOpen] = useState(false);
  const [customOpen, setCustomOpen] = useState(filters.period === "custom");
  const count = activeLeadFilterCount(filters);
  const y = filters.year;

  const periodOptions: CustomSelectOption[] = [
    ...years.map((yr) => ({ value: `${YEAR_PREFIX}${yr}`, label: yr === thisYear ? t("namNay") : t("namSo", { year: yr }), group: t("nhomNam") })),
    ...LEAD_QUARTERS.filter((q) => leadRange(y, q.key, today) !== null).map((q) => ({
      value: q.key,
      label: t("quySo", { n: Number(q.key.slice(1)), year: y }),
      group: t("nhomQuy"),
    })),
    ...LEAD_MONTHS.filter((m) => leadRange(y, m.key, today) !== null).map((m) => ({
      value: m.key,
      label: t("thangSo", { n: Number(m.key.slice(1)), year: y }),
      group: t("nhomThang"),
    })),
    {
      value: "custom",
      label: filters.period === "custom" ? formatPeriod(report.from, report.to) : t("tuyChon"),
      group: t("nhomKhac"),
    },
  ];

  const onPeriod = (v: string) => {
    if (v === "custom") {
      setCustomOpen(true);
      return;
    }
    setCustomOpen(false);
    if (v.startsWith(YEAR_PREFIX)) {
      const yr = v.slice(YEAR_PREFIX.length);
      navigate({ ly: Number(yr) === thisYear ? null : yr, lp: null, lfrom: null, lto: null });
    } else navigate({ lp: v, lfrom: null, lto: null });
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="min-w-0 max-w-full">
          <CustomSelect
            variant="filter"
            label={t("ky")}
            allValue="__all"
            aria-label={t("ky")}
            value={customOpen && filters.period !== "custom" ? "custom" : periodValue(filters)}
            onChange={onPeriod}
            options={periodOptions}
            menuMinWidth={220}
          />
        </span>
        <FilterButton open={open} count={count} onToggle={() => setOpen((v) => !v)} controls={panelId} />
        <span className="ml-auto">
          <OverflowMenu
            items={[{ key: "csv", label: t("taiCsv"), icon: <Download size={15} />, onSelect: onCsv, disabled: !canCsv }]}
          />
        </span>
      </div>
      {customOpen && (
        <CustomRange
          key={`${report.from}-${report.to}`}
          from={filters.period === "custom" ? report.from : leadReportRange(filters, today)?.from ?? `${thisYear}-01-01`}
          to={filters.period === "custom" ? report.to : today}
          today={today}
          onApply={(from, to) => navigate({ lp: "custom", lfrom: from, lto: to, ly: null })}
          onCancel={filters.period === "custom" ? undefined : () => setCustomOpen(false)}
        />
      )}
      <FilterPanel
        id={panelId}
        open={open}
        count={count}
        onClose={() => setOpen(false)}
        onClear={() => navigate({ lsvc: null, lsrc: null, lby: null })}
      >
        <MultiSelectFilter
          label={t("dichVu")}
          selected={filters.serviceIds}
          onChange={(v) => navigate({ lsvc: listParam(v) })}
          searchPlaceholder={t("timDichVu")}
          options={[
            ...services.map((s) => ({ value: s.id, label: s.active ? s.name : t("ngungDung", { name: s.name }) })),
            { value: NONE_KEY, label: t("chuaChonDichVu") },
          ]}
        />
        <MultiSelectFilter
          label={t("nguonLead")}
          selected={filters.sourceIds}
          onChange={(v) => navigate({ lsrc: listParam(v) })}
          options={[...options.sources.map((s) => ({ value: s.id, label: s.active ? s.name : t("ngungDung", { name: s.name }) })), { value: NONE_KEY, label: t("chuaGan") }]}
        />
        <MultiSelectFilter
          label={t("nguoiKhaiThac")}
          selected={filters.leadByIds}
          onChange={(v) => navigate({ lby: listParam(v) })}
          searchPlaceholder={t("timNguoi")}
          options={[...members.map((m) => personOption(m)), { value: NONE_KEY, label: t("chuaGan"), leading: <EmptyOptionAvatar /> }]}
        />
        <span className="inline-flex items-center gap-2">
          <span className="text-[12px] font-medium text-slate-600">{t("chiaCotTheo")}</span>
          <Segmented
            label={t("chiaCotTheo")}
            value={filters.granularity}
            onChange={(v) => navigate({ lg: v === "month" ? null : v })}
            options={[
              { value: "week", label: t("tuan") },
              { value: "month", label: t("thang") },
            ]}
          />
        </span>
      </FilterPanel>
    </div>
  );
}

/** Kỳ "Tùy chọn": 2 ô ngày + Áp dụng (chỉ đổi URL khi khoảng ngày hợp lệ). */
function CustomRange({ from, to, today, onApply, onCancel }: { from: string; to: string; today: string; onApply: (from: string, to: string) => void; onCancel?: () => void }) {
  const t = useTranslations("components.crm.leadReport.view");
  const uid = useId();
  const [a, setA] = useState(from);
  const [b, setB] = useState(to);
  const valid = customLeadRange(a, b, today) !== null;
  const input =
    "h-11 w-full min-w-0 rounded-md border border-[var(--os-line)] bg-white px-2.5 text-[16px] text-slate-800 focus:border-[var(--os-accent)] focus:outline-none md:h-8 md:w-auto md:text-[12px]";
  return (
    <div className="grid grid-cols-2 items-end gap-2 rounded-[var(--os-radius-lg)] border border-[var(--os-line)] bg-white p-3 sm:flex sm:flex-wrap">
      <label htmlFor={`${uid}-from`} className="min-w-0 text-[12px] font-medium text-slate-600">
        {t("tuNgay")}
        <input id={`${uid}-from`} type="date" value={a} min={COMPANY_START_DATE} max={today} onChange={(e) => setA(e.target.value)} className={cn(input, "mt-1 block")} />
      </label>
      <label htmlFor={`${uid}-to`} className="min-w-0 text-[12px] font-medium text-slate-600">
        {t("denNgay")}
        <input id={`${uid}-to`} type="date" value={b} min={a || COMPANY_START_DATE} max={today} onChange={(e) => setB(e.target.value)} className={cn(input, "mt-1 block")} />
      </label>
      <div className="col-span-2 flex items-center gap-2 sm:col-span-1">
        <button type="button" disabled={!valid} onClick={() => onApply(a, b)} className="os-btn os-btn-sm os-btn-primary">
          {t("apDung")}
        </button>
        {onCancel && (
          <button type="button" onClick={onCancel} className="os-btn os-btn-sm os-btn-ghost">
            {t("huy")}
          </button>
        )}
        {!valid && a && b && <span className="text-[12px] text-red-600">{t("khoangNgayKhongHopLe")}</span>}
      </div>
    </div>
  );
}

// ========== Thẻ số ==========

function Tile({ label, value, sub, extra, help, align }: { label: string; value: ReactNode; sub?: ReactNode; extra?: ReactNode; help: TileHelp; align?: "left" | "right" }) {
  return (
    <div className="min-w-0 rounded-[var(--os-radius-lg)] border border-[var(--os-line)] bg-white px-4 py-3">
      <p className="flex items-center gap-1 text-[12px] font-medium text-slate-600">
        <span className="min-w-0 truncate">{label}</span>
        <HelpPopover label={label} help={help} align={align} />
      </p>
      <p className="mt-0.5 truncate text-[20px] font-bold tabular-nums text-[var(--os-ink)]">{value}</p>
      {sub && <p className="text-[12px] leading-snug text-slate-500">{sub}</p>}
      {extra}
    </div>
  );
}

function SummaryTiles({ report }: { report: Report }) {
  const t = useTranslations("components.crm.leadReport.view");
  const s = report.summary;
  const n = report.customersWithoutDeal;
  return (
    <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2 lg:grid-cols-4">
      <Tile
        label={t("soLuongLead")}
        value={formatCount(s.leads)}
        sub={t("soLuongLeadPhu", { qualified: formatCount(s.qualified), won: formatCount(s.won), lost: formatCount(s.lost) })}
        extra={
          n > 0 ? (
            <p data-customers-without-deal className="mt-1 text-[12px] font-medium text-amber-700">
              {t("khachChuaCoDeal", { count: n })}
            </p>
          ) : null
        }
        help={{
          what: t("help.leads.what"),
          formula: t("help.leads.formula"),
          notes: [t("help.leads.note1"), t("help.leads.note2"), t("help.leads.note3")],
          example: t("help.leads.example", { leads: formatCount(s.leads), qualified: formatCount(s.qualified), won: formatCount(s.won), lost: formatCount(s.lost) }),
        }}
      />
      <Tile
        label={t("tyLeThang")}
        value={formatPct(s.winRate)}
        sub={t("tyLeThangPhu", { pct: formatPct(s.winRateClosed) })}
        help={{
          what: t("help.win.what"),
          formula: t("help.win.formula"),
          notes: [t("help.win.note1"), t("help.win.note2")],
          example: t("help.win.example", {
            won: formatCount(s.won),
            leads: formatCount(s.leads),
            lost: formatCount(s.lost),
            rate: formatPct(s.winRate),
            closed: formatPct(s.winRateClosed),
          }),
        }}
      />
      <Tile
        label={t("laiGopChuaChot")}
        value={formatVnd(s.gpOpen)}
        sub={t("laiGopChuaChotPhu", { count: formatCount(s.open) })}
        help={{
          what: t("help.open.what"),
          formula: t("help.open.formula"),
          notes: [t("help.open.note1"), t("help.gpRule1"), t("help.gpRule2"), t("help.open.note2")],
          example: t("help.open.example", { count: formatCount(s.open), gp: formatVnd(s.gpOpen), total: formatVnd(s.grossProfit) }),
        }}
      />
      <Tile
        label={t("laiGopDaChot")}
        value={formatVnd(s.gpWon)}
        sub={t("laiGopDaChotPhu", { count: formatCount(s.won) })}
        align="right"
        help={{
          what: t("help.won.what"),
          formula: t("help.won.formula"),
          notes: [t("help.gpRule1"), t("help.gpRule2"), t("help.won.note1")],
          example: t("help.won.example", { count: formatCount(s.won), gp: formatVnd(s.gpWon) }),
        }}
      />
    </div>
  );
}

// ========== Card biểu đồ ==========

type Mode = "chart" | "table";

function ModeToggle({ mode, onChange }: { mode: Mode; onChange: (m: Mode) => void }) {
  const t = useTranslations("components.crm.leadReport.view");
  const modes = [
    { value: "chart" as const, label: t("bieuDo"), Icon: ChartColumn },
    { value: "table" as const, label: t("bang"), Icon: Table2 },
  ];
  return (
    <div role="radiogroup" aria-label={t("cachHienThi")} className="inline-flex h-9 items-center rounded-md border border-[var(--os-line)] bg-white p-0.5 md:h-7">
      {modes.map(({ value, label, Icon }) => (
        <button key={value} type="button" role="radio" aria-checked={mode === value} onClick={() => onChange(value)}
          className={cn("inline-flex h-full items-center gap-1 rounded px-2 text-[12px] font-medium", mode === value ? "bg-[var(--os-soft)] text-[var(--os-ink)]" : "text-slate-500 hover:text-slate-800")}>
          <Icon size={13} aria-hidden />
          {label}
        </button>
      ))}
    </div>
  );
}

function LostToggle({ on, onChange }: { on: boolean; onChange: (v: boolean) => void }) {
  const t = useTranslations("components.crm.leadReport.view");
  return (
    <label className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 text-[12px] text-slate-600 md:min-h-0">
      <input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked)} className="h-4 w-4 rounded border-slate-300" />
      {t("hienThua")}
    </label>
  );
}

function Legend({ series }: { series: { key: string; label: string; color: string }[] }) {
  const t = useTranslations("components.crm.leadReport.view");
  return (
    <ul className="flex flex-wrap gap-x-3 gap-y-1 px-4 pt-3 text-[12px] text-slate-600" aria-label={t("chuGiai")}>
      {series.map((s) => (
        <li key={s.key} className="inline-flex items-center gap-1.5">
          <SeriesKeyMark color={s.color} shape="bar" />
          {s.label}
        </li>
      ))}
    </ul>
  );
}

function ChartCard({ title, meta, legend, actions, chart, table, side }: {
  title: string; meta?: string; legend: { key: string; label: string; color: string }[]; actions?: ReactNode; chart: ReactNode; table: ReactNode; side?: ReactNode;
}) {
  const [mode, setMode] = useState<Mode>("chart");
  return (
    <SectionCard title={title} meta={meta} actions={<>{actions}<ModeToggle mode={mode} onChange={setMode} /></>}>
      {mode === "chart" ? (
        <>
          <Legend series={legend} />
          <div className="h-[260px] px-2 pb-3 pt-2 sm:h-[280px]">{chart}</div>
          {side}
        </>
      ) : table}
    </SectionCard>
  );
}

function PhaseTable({ report, field, title, format }: { report: Report; field: "counts" | "gp"; title: (b: string) => string; format: (v: number) => string }) {
  const t = useTranslations("components.crm.leadReport.view");
  const tPhase = useTranslations("common.leadPhase");
  return (
    <TableScroll>
      <table className="w-full min-w-[560px]">
        <thead><tr className={THEAD_ROW}>
          <th className={TH}>{t("csv.ky")}</th>
          {LEAD_PHASE_STACK.map((p) => <th key={p} className={TH_RIGHT}>{tPhase(p)}</th>)}
          <th className={TH_RIGHT}>{t("duDieuKienNgan")}</th><th className={TH_RIGHT}>{t("thangNgan")}</th>
        </tr></thead>
        <tbody>
          {report.buckets.map((b) => (
            <tr key={b.bucket} className={TBODY_ROW}>
              <td className={TD}>{title(b.bucket)}</td>
              {LEAD_PHASE_STACK.map((p) => <td key={p} className={cn(TD_RIGHT, "tabular-nums")}>{format(b[field][p])}</td>)}
              <td className={cn(TD_RIGHT, "tabular-nums")}>{formatPct(b.qLeadRate)}</td>
              <td className={cn(TD_RIGHT, "tabular-nums")}>{formatPct(b.winRate)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableScroll>
  );
}

const TOP_BARS = 12;

/** Top nguồn / người: mỗi nguồn (người) 1 cột Số lead + 1 cột lãi gộp cả kỳ (đã chốt dưới + chưa chốt trên); bảng xếp hạng đủ. */
function TopCard({ heading, entityLabel, block, onSelect }: {
  heading: string;
  entityLabel: string;
  block: LeadTopBlock;
  onSelect: (key: string, part: "won" | "open" | "all", label: string) => void;
}) {
  const tReportFormat = useTranslations("components.sales.reports.reportFormat");
  const t = useTranslations("components.crm.leadReport.view");
  const gpParts = [
    { key: "won", label: t("laiGopDaChot"), color: LEAD_PHASE_COLOR.WON },
    { key: "open", label: t("laiGopChuaChot"), color: LEAD_PHASE_COLOR.QUALIFIED },
  ];
  /** Cột "Số lead" cạnh cột lãi gộp (trục phải) — gồm cả lead thua, khớp cột Lead của bảng. */
  const leadCount = { key: "leads", label: t("csv.soLead"), color: LEAD_PHASE_COLOR.LEAD, format: formatCount };
  const bars = block.ranking.filter((r) => r.leads > 0 || r.gpWon !== 0 || r.gpOpen !== 0).slice(0, TOP_BARS);
  const short = (v: string) => (v.length > 16 ? `${v.slice(0, 15)}…` : v);
  const data = bars.map((r) => ({ bucket: r.key, label: short(r.label), values: { won: r.gpWon, open: r.gpOpen, leads: r.leads } }));
  const labelOf = new Map(block.ranking.map((r) => [r.key, r.label]));
  const maxGp = Math.max(0, ...block.ranking.map((r) => r.gpWon + r.gpOpen));
  const ranking = (
    <TableScroll className="border-t border-slate-100">
      <table className="w-full min-w-[520px]">
        <thead><tr className={THEAD_ROW}>
          <th className={TH}>{entityLabel}</th><th className={TH_RIGHT}>{t("csv.soLead")}</th><th className={TH_RIGHT}>{t("laiGopChuaChot")}</th><th className={TH_RIGHT}>{t("laiGopDaChot")}</th><th className={TH_RIGHT}>{t("tyLeThang")}</th>
        </tr></thead>
        <tbody>
          {block.ranking.map((r) => (
            <tr key={r.key} className={TBODY_ROW}>
              <td className={TD}>
                {r.label}
                <div className="mt-1 h-1 w-full max-w-[180px] rounded-full bg-slate-100" aria-hidden>
                  {maxGp > 0 && r.gpWon + r.gpOpen > 0 && <div className="h-full rounded-full bg-slate-400" style={{ width: `${Math.max(2, ((r.gpWon + r.gpOpen) / maxGp) * 100)}%` }} />}
                </div>
              </td>
              <td className={cn(TD_RIGHT, "tabular-nums")}>{formatCount(r.leads)}</td>
              <td className={cn(TD_RIGHT, "tabular-nums")}>{formatVnd(r.gpOpen)}</td>
              <td className={cn(TD_RIGHT, "tabular-nums font-medium text-slate-900")}>{formatVnd(r.gpWon)}</td>
              <td className={cn(TD_RIGHT, "tabular-nums")}>{formatPct(r.winRate)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableScroll>
  );
  return (
    <ChartCard
      title={heading}
      meta={block.ranking.length > TOP_BARS ? t("caKyTop", { n: TOP_BARS }) : t("caKy")}
      legend={[...gpParts, leadCount]}
      chart={bars.length === 0
        ? <ReportEmpty title={t("chuaCoLeadTrongKy")} />
        : <LeadStackedChart data={data} series={gpParts} count={leadCount} formatValue={formatVnd} formatAxis={(v) => formatAxisMoney(tReportFormat, v)}
            title={(key) => labelOf.get(key) ?? key}
            extra={(key) => { const r = block.ranking.find((x) => x.key === key); return r ? <p>{t("leadVaTyLe", { leads: formatCount(r.leads), rate: formatPct(r.winRate) })}</p> : null; }}
            onSelect={(key, part) => onSelect(key, part === leadCount.key ? "all" : (part as "won" | "open"), labelOf.get(key) ?? key)} />}
      table={ranking}
      side={ranking}
    />
  );
}

// ========== Danh sách deal của 1 đoạn cột ==========

function SegmentPanel({ spaceId, filters, segment, onClose, labelOf }: {
  spaceId: string;
  filters: LeadReportFilters;
  segment: Segment | null;
  onClose: () => void;
  labelOf: Map<string, string>;
}) {
  const t = useTranslations("components.crm.leadReport.view");
  const [state, setState] = useState<{ key: string; items: LeadDealItem[] } | null>(null);
  const key = segment ? `${segment.kind}:${segment.key}:${segment.bucket}:${segment.part ?? ""}` : "";
  const loadError = t("khongTaiDuocDanhSach");
  useEffect(() => {
    if (!segment) return;
    let alive = true;
    getLeadSegmentDeals(spaceId, filters, { bucket: segment.bucket, kind: segment.kind, key: segment.key, part: segment.part })
      .then((items) => { if (alive) setState({ key, items }); })
      .catch((err) => { if (alive) { toast.error(actionErrorMessage(err, loadError)); setState({ key, items: [] }); } });
    return () => { alive = false; };
  }, [spaceId, filters, segment, key, loadError]);
  const items = state?.key === key ? state.items : null;
  return (
    <SidePanel open={!!segment} onClose={onClose} title={segment?.title ?? t("danhSachDeal")}>
      <div className="p-4">
        {items === null ? (
          <p className="py-8 text-center text-[13px] text-slate-500">{t("dangTai")}</p>
        ) : items.length === 0 ? (
          <ReportEmpty title={t("khongCoDeal")} />
        ) : (
          <>
            <p className="mb-2 text-[12px] text-slate-500">
              {segment?.bucket
                ? t("soDealTrongCot", { count: formatCount(items.length), bucket: labelOf.get(segment.bucket) ?? "" })
                : t("soDealCaKy", { count: formatCount(items.length) })}
            </p>
            <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
              {items.map((d) => (
                <li key={d.id} className="px-3 py-2">
                  <Link href={`/spaces/${spaceId}/work-items/${d.id}`} className="block text-[13px] font-semibold text-slate-800 hover:text-[var(--os-primary)] hover:underline">
                    {d.key && <span className="mr-1.5 font-mono text-[11px] font-normal text-slate-400">{d.key}</span>}
                    {d.title}
                  </Link>
                  <p className="mt-0.5 flex flex-wrap gap-x-2 text-[12px] text-slate-500">
                    {d.stage ? <StatusChip color={d.stageColor} size="sm">{d.stage}</StatusChip> : (
                      <span className="inline-flex items-center gap-1"><SeriesKeyMark color={LEAD_PHASE_COLOR[d.phase]} shape="bar" />{t("chuaCoGiaiDoan")}</span>
                    )}
                    {d.customer && <span>· {d.customer}</span>}
                    {d.source && <span>· {d.source}</span>}
                    {d.leadBy && <span>· {d.leadBy}</span>}
                    <span>· {t("nhanNgay", { date: formatYmd(d.leadDate) })}</span>
                    <span className="ml-auto font-semibold tabular-nums text-slate-800">
                      {d.profit == null ? t("chuaCoLaiGop") : formatVnd(d.profit)}
                    </span>
                  </p>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </SidePanel>
  );
}
