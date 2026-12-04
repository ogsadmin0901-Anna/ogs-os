"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { ChartColumn, Download, Table2, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import { getLeadSegmentDeals, type LeadDealItem } from "@/actions/crm-lead-report";
import type { LeadOptions } from "@/actions/crm-leads";
import { CustomSelect } from "@/components/custom-select";
import { MultiSelectFilter } from "@/components/filters/multi-select-filter";
import { SidePanel } from "@/components/side-panel";
import { SectionCard, TableScroll, TD, TD_RIGHT, TH, TH_RIGHT, THEAD_ROW, TBODY_ROW } from "@/components/sales/reports/report-ui";
import { downloadCsv, toCsv } from "@/components/sales/reports/report-csv";
import { formatAxisMoney, formatBucketTitle, formatCount, formatPct, formatPeriod, formatYmd } from "@/components/sales/reports/report-format";
import { useReportsNav } from "@/components/sales/reports/reports-frame";
import { ReportEmpty, SeriesKeyMark } from "@/components/sales/reports/report-ui";
import { actionErrorMessage } from "@/lib/action-error";
import { vnToday } from "@/lib/calendar-time";
import { LEAD_PHASE_COLOR, LEAD_PHASE_LABEL, LEAD_PHASE_STACK, type LeadPhase } from "@/lib/crm/lead-phase";
import { LEAD_MONTHS, LEAD_QUARTERS, leadRange, NONE_KEY, type LeadReport, type LeadReportFilters, type LeadTopBlock } from "@/lib/crm/lead-report";
import { formatVnd } from "@/lib/sales/money";
import type { ReportPerson } from "@/components/sales/reports/reports-frame";
import { cn } from "@/lib/utils";
import { HelpPopover, type TileHelp } from "@/components/crm/lead-report/help-popover";
import { EmptyOptionAvatar, personOption } from "@/components/ui/person-option";

// Dashboard Khai thác khách hàng (Lead) — docs/specs/CRM-lead-dashboard.md 7.5. Câu hỏi: khai thác khách từ các kênh
// và người mang lead về đang thế nào. Tuần / Tháng đổi TOÀN BỘ dữ liệu bên dưới; bộ lọc trên URL (l*).

const LeadStackedChart = dynamic(() => import("@/components/crm/lead-report/lead-stacked-chart").then((m) => m.LeadStackedChart), {
  ssr: false,
  loading: () => <div className="h-full animate-pulse rounded-md bg-slate-50 motion-reduce:animate-none" />,
});

type Report = LeadReport & { years: number[] };
type Segment = { bucket: string; kind: "phase" | "source" | "person"; key: string; title: string; part?: "won" | "open" | "all" };

const listParam = (ids: string[]) => (ids.length ? ids.join(",") : null);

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
  const { navigate, spaceName } = useReportsNav();
  const [showLost, setShowLost] = useState(true);
  const [segment, setSegment] = useState<Segment | null>(null);
  const range = { from: report.from, to: report.to };
  const title = (bucket: string) => formatBucketTitle(bucket, report.granularity, range);
  const labelOf = useMemo(() => new Map(report.buckets.map((b) => [b.bucket, b.label])), [report.buckets]);
  const stageName = useMemo(() => new Map(report.stages.map((s) => [s.id, s.name])), [report.stages]);

  const phaseSeries = LEAD_PHASE_STACK.filter((p) => showLost || p !== "LOST").map((p) => ({ key: p, label: LEAD_PHASE_LABEL[p], color: LEAD_PHASE_COLOR[p] }));
  const countData = report.buckets.map((b) => ({ bucket: b.bucket, label: b.label, values: b.counts }));
  const gpData = report.buckets.map((b) => ({ bucket: b.bucket, label: b.label, values: b.gp }));
  const bucketOf = (bucket: string) => report.buckets.find((b) => b.bucket === bucket);
  const phaseExtra = (bucket: string) => {
    const b = bucketOf(bucket);
    if (!b) return null;
    const stages = Object.entries(b.stages).sort((x, y) => y[1] - x[1]);
    return (
      <>
        <p>Q-lead rate {formatPct(b.qLeadRate)} · Win rate {formatPct(b.winRate)}</p>
        {stages.length > 0 && <p className="mt-0.5">{stages.map(([id, n]) => `${id === NONE_KEY ? "Chưa có stage" : stageName.get(id) ?? "?"}: ${n}`).join(" · ")}</p>}
      </>
    );
  };
  const empty = report.summary.leads === 0;

  function exportCsv() {
    const rows: (string | number | null)[][] = [
      ["Dashboard Khai thác khách hàng", spaceName],
      ["Kỳ", formatPeriod(report.from, report.to), "Theo", report.granularity === "week" ? "Tuần" : "Tháng"],
      [],
      ["Kỳ", ...LEAD_PHASE_STACK.map((p) => `Số lead ${LEAD_PHASE_LABEL[p]}`), ...LEAD_PHASE_STACK.map((p) => `GP ${LEAD_PHASE_LABEL[p]}`), "Q-lead rate %", "Win rate %"],
      ...report.buckets.map((b) => [
        title(b.bucket),
        ...LEAD_PHASE_STACK.map((p) => b.counts[p]),
        ...LEAD_PHASE_STACK.map((p) => b.gp[p]),
        b.qLeadRate == null ? null : Math.round(b.qLeadRate * 10) / 10,
        b.winRate == null ? null : Math.round(b.winRate * 10) / 10,
      ]),
      [],
      ["Nguồn lead", "Số lead", "GP chưa chốt", "GP đã chốt (Won)", "Win rate %"],
      ...report.sources.ranking.map((r) => [r.label, r.leads, r.gpOpen, r.gpWon, r.winRate == null ? null : Math.round(r.winRate * 10) / 10]),
      [],
      ["Người mang lead về", "Số lead", "GP chưa chốt", "GP đã chốt (Won)", "Win rate %"],
      ...report.people.ranking.map((r) => [r.label, r.leads, r.gpOpen, r.gpWon, r.winRate == null ? null : Math.round(r.winRate * 10) / 10]),
    ];
    downloadCsv(`khai-thac-kh_${report.from}_${report.to}.csv`, toCsv(rows));
  }

  return (
    <div className="space-y-4" data-testid="lead-report">
      <LeadFilterBar filters={filters} years={report.years} options={options} members={members} navigate={navigate} onCsv={exportCsv} canCsv={!empty} />

      {(report.warnings.noWonStage || report.warnings.noLostStage) && (
        <p className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] text-amber-800">
          <TriangleAlert size={14} className="mt-px shrink-0" aria-hidden />
          <span>
            Chưa đánh dấu stage {[report.warnings.noWonStage && "Won", report.warnings.noLostStage && "Lost"].filter(Boolean).join(" / ")} — vào{" "}
            <Link href={`/spaces/${spaceId}/settings/pipeline-stages`} className="font-semibold underline">Settings → Pipeline stages</Link> để Win rate tính đúng.
          </span>
        </p>
      )}

      <p className="text-[12px] text-slate-500">
        Kỳ <b className="font-semibold text-slate-700">{formatPeriod(report.from, report.to)}</b> · lead xếp theo Ngày nhận lead · phase theo stage hiện tại
      </p>

      <SummaryTiles report={report} />

      {empty ? (
        <SectionCard title="Khai thác khách hàng">
          <ReportEmpty title="Chưa có lead trong kỳ này" hint="Thử đổi thời gian hoặc bỏ bớt bộ lọc." />
        </SectionCard>
      ) : (
        <div className="grid gap-4 xl:grid-cols-2">
          <TopCard
            heading="Top nguồn lead theo Gross Profit"
            entityLabel="Nguồn"
            block={report.sources}
            onSelect={(key, part, label) => setSegment({ bucket: "", kind: "source", key, part, title: `${label} · ${part === "won" ? "GP đã chốt" : part === "open" ? "GP chưa chốt" : "Tất cả lead"} · cả kỳ` })}
          />
          <TopCard
            heading="Top người mang lead về theo Gross Profit"
            entityLabel="Người"
            block={report.people}
            onSelect={(key, part, label) => setSegment({ bucket: "", kind: "person", key, part, title: `${label} · ${part === "won" ? "GP đã chốt" : part === "open" ? "GP chưa chốt" : "Tất cả lead"} · cả kỳ` })}
          />
          <ChartCard
            title="Số lượng Lead theo phase"
            meta="Won dưới cùng"
            legend={phaseSeries}
            actions={<LostToggle on={showLost} onChange={setShowLost} />}
            chart={<LeadStackedChart data={countData} series={phaseSeries} formatValue={formatCount} formatAxis={formatCount} title={title} extra={phaseExtra}
              onSelect={(bucket, key) => setSegment({ bucket, kind: "phase", key, title: `${LEAD_PHASE_LABEL[key as LeadPhase]} · ${title(bucket)}` })} />}
            table={<PhaseTable report={report} field="counts" title={title} format={formatCount} />}
          />
          <ChartCard
            title="Gross Profit theo phase"
            meta="Won dưới cùng · GP nhập trên deal"
            legend={phaseSeries}
            actions={<LostToggle on={showLost} onChange={setShowLost} />}
            chart={<LeadStackedChart data={gpData} series={phaseSeries} formatValue={formatVnd} formatAxis={formatAxisMoney} title={title} extra={phaseExtra}
              onSelect={(bucket, key) => setSegment({ bucket, kind: "phase", key, title: `${LEAD_PHASE_LABEL[key as LeadPhase]} · ${title(bucket)}` })} />}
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
    <div role="radiogroup" aria-label={label} className="inline-flex h-8 items-center rounded-md border border-slate-200 bg-white p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          disabled={o.disabled}
          onClick={() => value !== o.value && onChange(o.value)}
          className={cn(
            "h-[26px] rounded px-2.5 text-[12px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 disabled:cursor-not-allowed disabled:opacity-40",
            value === o.value ? "bg-blue-600 text-white" : "text-slate-600 hover:bg-slate-100",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function LeadFilterBar({
  filters,
  years,
  options,
  members,
  navigate,
  onCsv,
  canCsv,
}: {
  filters: LeadReportFilters;
  years: number[];
  options: LeadOptions;
  members: ReportPerson[];
  navigate: (patch: Record<string, string | null | undefined>) => void;
  onCsv: () => void;
  canCsv: boolean;
}) {
  const today = vnToday();
  const active = filters.productIds.length + filters.sourceIds.length + filters.leadByIds.length > 0;
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2">
      <Segmented label="Break by" value={filters.granularity} onChange={(v) => navigate({ lg: v === "month" ? null : v })}
        options={[{ value: "week", label: "Tuần" }, { value: "month", label: "Tháng" }]} />
      <span className="mx-0.5 h-5 w-px bg-slate-200" aria-hidden />
      <CustomSelect variant="filter" label="Năm" allValue="" value={String(filters.year)} onChange={(v) => navigate({ ly: v === String(years[0]) ? null : v, lp: null })}
        options={years.map((y) => ({ value: String(y), label: String(y) }))} />
      <Segmented label="Thời gian" value={filters.period.startsWith("q") || filters.period === "year" ? filters.period : ""} onChange={(v) => navigate({ lp: v === "year" ? null : v })}
        options={[
          { value: "year", label: filters.year === Number(today.slice(0, 4)) ? "Năm nay" : "Cả năm" },
          ...LEAD_QUARTERS.map((q) => ({ value: q.key, label: q.label, disabled: leadRange(filters.year, q.key, today) === null })),
        ]} />
      <CustomSelect variant="filter" label="Tháng" allValue="" value={filters.period.startsWith("m") ? filters.period : ""} onChange={(v) => navigate({ lp: v || null })}
        options={[{ value: "", label: "Tất cả" }, ...LEAD_MONTHS.filter((m) => leadRange(filters.year, m.key, today) !== null).map((m) => ({ value: m.key, label: m.label }))]} />
      <span className="mx-0.5 h-5 w-px bg-slate-200" aria-hidden />
      <MultiSelectFilter label="Product line" selected={filters.productIds} onChange={(v) => navigate({ lprod: listParam(v) })} searchPlaceholder="Tìm sản phẩm…"
        options={[...options.products.map((p) => ({ value: p.id, label: p.name })), { value: NONE_KEY, label: "Chưa chọn sản phẩm" }]} />
      <MultiSelectFilter label="Nguồn lead" selected={filters.sourceIds} onChange={(v) => navigate({ lsrc: listParam(v) })}
        options={[...options.sources.map((s) => ({ value: s.id, label: s.active ? s.name : `${s.name} (ngừng dùng)` })), { value: NONE_KEY, label: "Chưa gán" }]} />
      <MultiSelectFilter label="Người khai thác" selected={filters.leadByIds} onChange={(v) => navigate({ lby: listParam(v) })} searchPlaceholder="Tìm người…"
        options={[...members.map((m) => personOption(m)), { value: NONE_KEY, label: "Chưa gán", leading: <EmptyOptionAvatar /> }]} />
      {active && (
        <button type="button" onClick={() => navigate({ lprod: null, lsrc: null, lby: null })} className="h-8 rounded-md px-2 text-[12px] font-medium text-blue-600 hover:bg-blue-50">
          Xoá lọc
        </button>
      )}
      <button type="button" onClick={onCsv} disabled={!canCsv}
        className="ml-auto inline-flex h-8 items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 text-[12px] font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40">
        <Download size={13} aria-hidden /> Tải CSV
      </button>
    </div>
  );
}

// ========== Thẻ số ==========

function Tile({ label, value, sub, help, align }: { label: string; value: ReactNode; sub?: ReactNode; help: TileHelp; align?: "left" | "right" }) {
  return (
    <div className="min-w-0 rounded-lg border border-slate-200 bg-white px-4 py-3">
      <p className="flex items-center gap-1 text-[12px] font-medium text-slate-500">
        {label}
        <HelpPopover label={label} help={help} align={align} />
      </p>
      <p className="mt-0.5 truncate text-[20px] font-bold tabular-nums text-slate-900">{value}</p>
      {sub && <p className="text-[11px] leading-snug text-slate-500">{sub}</p>}
    </div>
  );
}

function SummaryTiles({ report }: { report: Report }) {
  const s = report.summary;
  const gpRule = [
    "GP của mỗi lead = Gross Profit (dự kiến) nhập trên deal.",
    "Khi lọc Product line: chỉ tính deal gắn Product line đã chọn.",
  ];
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <Tile label="Số lượng Lead" value={formatCount(s.leads)} sub={`${formatCount(s.qualified)} qualified · ${formatCount(s.won)} won · ${formatCount(s.lost)} lost`}
        help={{
          what: "Có bao nhiêu lead (deal) được nhận trong kỳ đang xem.",
          formula: "Đếm deal có Ngày nhận lead nằm trong kỳ",
          notes: [
            "Deal chưa nhập Ngày nhận lead → dùng ngày tạo deal.",
            "Chỉ tính deal thoả các bộ lọc đang chọn (nguồn, người khai thác, sản phẩm…) và bạn có quyền xem.",
            "Qualified / Won / Lost theo stage HIỆN TẠI của deal (Settings → Pipeline stages → cột Phase).",
          ],
          example: `Kỳ này: ${formatCount(s.leads)} lead — ${formatCount(s.qualified)} đã qualified, ${formatCount(s.won)} đang Won, ${formatCount(s.lost)} Lost.`,
        }} />
      <Tile label="Win rate" value={formatPct(s.winRate)} sub={`Won ÷ (Won + Lost): ${formatPct(s.winRateClosed)}`}
        help={{
          what: "Tỷ lệ lead chốt được (Won) trên tổng lead nhận trong kỳ.",
          formula: "Win rate = Số lead đang Won ÷ Số lượng Lead × 100%",
          notes: [
            "Won = deal đang ở stage phase Won (mặc định: từ Deposit / đã cọc trở đi).",
            "Dòng phụ \"Won ÷ (Won + Lost)\" = tỷ lệ thắng trên các lead đã có kết quả (bỏ lead còn đang theo).",
          ],
          example: `${formatCount(s.won)} ÷ ${formatCount(s.leads)} = ${formatPct(s.winRate)} · ${formatCount(s.won)} ÷ (${formatCount(s.won)} + ${formatCount(s.lost)}) = ${formatPct(s.winRateClosed)}`,
        }} />
      <Tile label="GP chưa chốt" value={formatVnd(s.gpOpen)}
        sub={`${formatCount(s.open)} lead đang theo (Lead + Qualified)`}
        help={{
          what: "Gross Profit của các lead CHƯA CHỐT — phần lãi còn có thể mang về nếu chốt được.",
          formula: "GP chưa chốt = Σ GP của các lead đang ở phase Lead hoặc Qualified",
          notes: [
            "Không gồm lead Won (xem ô GP đã chốt) và lead Lost (đã mất, không còn lãi).",
            ...gpRule,
            "Lead chưa có số GP nào → tính 0.",
          ],
          example: `${formatCount(s.open)} lead chưa chốt → ${formatVnd(s.gpOpen)}. Tổng mọi lead (kể cả Won, Lost) = ${formatVnd(s.grossProfit)}.`,
        }} />
      <Tile label="GP đã chốt (Won)" value={formatVnd(s.gpWon)} sub={`${formatCount(s.won)} lead Won`} align="right"
        help={{
          what: "Gross Profit của các lead ĐÃ CHỐT (Won) — phần lãi gần như chắc chắn.",
          formula: "GP đã chốt = Σ GP của các lead đang ở phase Won",
          notes: [...gpRule, "Lead chưa chốt xem ô GP chưa chốt; lead Lost không tính ở cả hai ô."],
          example: `${formatCount(s.won)} lead Won → ${formatVnd(s.gpWon)}.`,
        }} />
    </div>
  );
}

// ========== Card biểu đồ ==========

type Mode = "chart" | "table";

function ModeToggle({ mode, onChange }: { mode: Mode; onChange: (m: Mode) => void }) {
  return (
    <div role="radiogroup" aria-label="Cách hiển thị" className="inline-flex h-7 items-center rounded-md border border-slate-200 bg-white p-0.5">
      {([["chart", "Biểu đồ", ChartColumn], ["table", "Bảng", Table2]] as const).map(([value, label, Icon]) => (
        <button key={value} type="button" role="radio" aria-checked={mode === value} onClick={() => onChange(value)}
          className={cn("inline-flex h-[22px] items-center gap-1 rounded px-1.5 text-[12px] font-medium", mode === value ? "bg-slate-100 text-slate-900" : "text-slate-500 hover:text-slate-800")}>
          <Icon size={13} aria-hidden />
          {label}
        </button>
      ))}
    </div>
  );
}

function LostToggle({ on, onChange }: { on: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="inline-flex cursor-pointer items-center gap-1.5 text-[12px] text-slate-600">
      <input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked)} className="h-3.5 w-3.5 rounded border-slate-300" />
      Hiện Lost
    </label>
  );
}

function Legend({ series }: { series: { key: string; label: string; color: string }[] }) {
  return (
    <ul className="flex flex-wrap gap-x-3 gap-y-1 px-4 pt-3 text-[12px] text-slate-600" aria-label="Chú giải">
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
  return (
    <TableScroll>
      <table className="w-full min-w-[560px]">
        <thead><tr className={THEAD_ROW}>
          <th className={TH}>Kỳ</th>
          {LEAD_PHASE_STACK.map((p) => <th key={p} className={TH_RIGHT}>{LEAD_PHASE_LABEL[p]}</th>)}
          <th className={TH_RIGHT}>Q-lead</th><th className={TH_RIGHT}>Win</th>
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
const GP_PARTS = [
  { key: "won", label: "GP đã chốt (Won)", color: LEAD_PHASE_COLOR.WON },
  { key: "open", label: "GP chưa chốt", color: LEAD_PHASE_COLOR.QUALIFIED },
] as const;
/** Cột "Số lead" cạnh cột GP (trục phải) — gồm cả lead Lost, khớp cột Lead của bảng. */
const LEAD_COUNT = { key: "leads", label: "Số lead", color: LEAD_PHASE_COLOR.LEAD, format: formatCount };

/** Top nguồn / người: mỗi nguồn (người) 1 cột Số lead + 1 cột GP cả kỳ (chồng GP đã chốt dưới + GP chưa chốt); bảng xếp hạng đủ. */
function TopCard({ heading, entityLabel, block, onSelect }: {
  heading: string;
  entityLabel: string;
  block: LeadTopBlock;
  onSelect: (key: string, part: "won" | "open" | "all", label: string) => void;
}) {
  const bars = block.ranking.filter((r) => r.leads > 0 || r.gpWon !== 0 || r.gpOpen !== 0).slice(0, TOP_BARS);
  const short = (v: string) => (v.length > 16 ? `${v.slice(0, 15)}…` : v);
  const data = bars.map((r) => ({ bucket: r.key, label: short(r.label), values: { won: r.gpWon, open: r.gpOpen, leads: r.leads } }));
  const labelOf = new Map(block.ranking.map((r) => [r.key, r.label]));
  const maxGp = Math.max(0, ...block.ranking.map((r) => r.gpWon + r.gpOpen));
  const ranking = (
    <TableScroll className="border-t border-slate-100">
      <table className="w-full min-w-[520px]">
        <thead><tr className={THEAD_ROW}>
          <th className={TH}>{entityLabel}</th><th className={TH_RIGHT}>Lead</th><th className={TH_RIGHT}>GP chưa chốt</th><th className={TH_RIGHT}>GP đã chốt (Won)</th><th className={TH_RIGHT}>Win rate</th>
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
      meta={`Tổng cả kỳ · mỗi ${entityLabel.toLowerCase()} 1 cột${block.ranking.length > TOP_BARS ? ` · top ${TOP_BARS}` : ""} · không gồm Lost`}
      legend={[...GP_PARTS, LEAD_COUNT]}
      chart={bars.length === 0
        ? <ReportEmpty title="Chưa có lead trong kỳ" />
        : <LeadStackedChart data={data} series={[...GP_PARTS]} count={LEAD_COUNT} formatValue={formatVnd} formatAxis={formatAxisMoney}
            title={(key) => labelOf.get(key) ?? key}
            extra={(key) => { const r = block.ranking.find((x) => x.key === key); return r ? <p>{formatCount(r.leads)} lead · Win rate {formatPct(r.winRate)}</p> : null; }}
            onSelect={(key, part) => onSelect(key, part === LEAD_COUNT.key ? "all" : (part as "won" | "open"), labelOf.get(key) ?? key)} />}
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
  const [state, setState] = useState<{ key: string; items: LeadDealItem[] } | null>(null);
  const key = segment ? `${segment.kind}:${segment.key}:${segment.bucket}:${segment.part ?? ""}` : "";
  useEffect(() => {
    if (!segment) return;
    let alive = true;
    getLeadSegmentDeals(spaceId, filters, { bucket: segment.bucket, kind: segment.kind, key: segment.key, part: segment.part })
      .then((items) => { if (alive) setState({ key, items }); })
      .catch((err) => { if (alive) { toast.error(actionErrorMessage(err, "Không tải được danh sách deal")); setState({ key, items: [] }); } });
    return () => { alive = false; };
  }, [spaceId, filters, segment, key]);
  const items = state?.key === key ? state.items : null;
  return (
    <SidePanel open={!!segment} onClose={onClose} title={segment?.title ?? "Deal"}>
      <div className="p-4">
        {items === null ? (
          <p className="py-8 text-center text-[13px] text-slate-500">Đang tải…</p>
        ) : items.length === 0 ? (
          <ReportEmpty title="Không có deal" />
        ) : (
          <>
            <p className="mb-2 text-[12px] text-slate-500">{formatCount(items.length)} deal{segment?.bucket ? ` · ${labelOf.get(segment.bucket) ?? ""}` : " · cả kỳ"}</p>
            <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
              {items.map((d) => (
                <li key={d.id} className="px-3 py-2">
                  <Link href={`/spaces/${spaceId}/work-items/${d.id}`} className="block text-[13px] font-semibold text-slate-800 hover:text-blue-700 hover:underline">
                    {d.key && <span className="mr-1.5 font-mono text-[11px] font-normal text-slate-400">{d.key}</span>}
                    {d.title}
                  </Link>
                  <p className="mt-0.5 flex flex-wrap gap-x-2 text-[12px] text-slate-500">
                    <span className="inline-flex items-center gap-1"><SeriesKeyMark color={LEAD_PHASE_COLOR[d.phase]} shape="bar" />{d.stage ?? "Chưa có stage"}</span>
                    {d.customer && <span>· {d.customer}</span>}
                    {d.source && <span>· {d.source}</span>}
                    {d.leadBy && <span>· {d.leadBy}</span>}
                    <span>· nhận {formatYmd(d.leadDate)}</span>
                    <span className="ml-auto font-semibold tabular-nums text-slate-800">
                      {d.profit == null ? "chưa có GP" : formatVnd(d.profit)}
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
