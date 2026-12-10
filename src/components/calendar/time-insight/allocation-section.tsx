"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import { TIME_KINDS, type Allocation, type MonthWeek, type TimeKind } from "@/lib/time-insight/types";
import { ProgressBar } from "@/components/calendar/product-week/product-week-ui";
import { KIND_META, fmtHours, fmtPercent, share, weekLabel } from "./time-insight-format";
import { FormulaHint, Panel, Section, Swatch, ViewToggle, type ViewMode } from "./time-insight-ui";
import { useTranslations } from "next-intl";

// Mục 1 — "Thời gian dành cho việc gì": giờ theo tuần (xếp chồng theo loại) + chú thích kèm tổng từng loại · theo sản phẩm
// (thanh xếp hạng 1 màu) · việc tốn nhiều giờ nhất (giờ + tiến độ).

const chartLoading = () => <div className="h-full animate-pulse rounded-md bg-slate-50 motion-reduce:animate-none" />;
const AllocationWeekChart = dynamic(() => import("./allocation-week-chart").then((m) => m.AllocationWeekChart), { ssr: false, loading: chartLoading });

const RANK_COLOR = "#2a78d6";

function KindLegend({ allocation, kinds }: { allocation: Allocation; kinds: readonly TimeKind[] }) {
  const tTimeInsightFormat = useTranslations("components.calendar.timeInsight.timeInsightFormat");
  const tr = useTranslations("components.calendar.timeInsight.allocationSection");
  return (
    <ul aria-label={tr("gioTheoLoai")} className="grid grid-cols-1 content-start gap-x-4 gap-y-1.5 min-[420px]:grid-cols-2 sm:grid-cols-3 lg:grid-cols-1 lg:self-center">
      {kinds.map((k) => (
        <li key={k} className="flex min-w-0 items-center gap-2 text-[12px]" data-time-kind={k}>
          <Swatch color={KIND_META(tTimeInsightFormat)[k].color} />
          <span className="min-w-0 truncate text-slate-600">{KIND_META(tTimeInsightFormat)[k].label}</span>
          <span className="ml-auto whitespace-nowrap font-semibold tabular-nums text-slate-900">{fmtHours(allocation.byKind[k])}</span>
          <span className="w-9 text-right text-[11px] tabular-nums text-slate-500">{fmtPercent(share(allocation.byKind[k], allocation.totalMinutes))}</span>
        </li>
      ))}
    </ul>
  );
}

function WeekTable({ allocation, weeks, kinds }: { allocation: Allocation; weeks: readonly MonthWeek[]; kinds: readonly TimeKind[] }) {
  const tTimeInsightFormat = useTranslations("components.calendar.timeInsight.timeInsightFormat");
  const tr = useTranslations("components.calendar.timeInsight.allocationSection");
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[420px] text-[12px]">
        <caption className="sr-only">{tr("gioTheoTuanVaLoai")}</caption>
        <thead>
          <tr className="border-b border-slate-200 text-left text-slate-500">
            <th scope="col" className="py-1.5 pr-2 font-medium">{tr("tuan")}</th>
            {kinds.map((k) => (
              <th key={k} scope="col" className="px-1.5 py-1.5 text-right font-medium">{KIND_META(tTimeInsightFormat)[k].short}</th>
            ))}
            <th scope="col" className="py-1.5 pl-1.5 text-right font-semibold text-slate-700">{tr("tong")}</th>
          </tr>
        </thead>
        <tbody>
          {weeks.map((week, i) => (
            <tr key={week.key} className="border-b border-slate-100 last:border-0">
              <th scope="row" className="whitespace-nowrap py-1.5 pr-2 text-left font-normal text-slate-700">{weekLabel(tTimeInsightFormat, week)}</th>
              {kinds.map((k) => (
                <td key={k} className="px-1.5 py-1.5 text-right tabular-nums text-slate-700">{allocation.byWeek[i]?.byKind[k] ? fmtHours(allocation.byWeek[i].byKind[k]) : "—"}</td>
              ))}
              <td className="py-1.5 pl-1.5 text-right font-semibold tabular-nums text-slate-900">{fmtHours(allocation.byWeek[i]?.totalMinutes ?? 0)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function ByWeekPanel({ allocation, weeks }: { allocation: Allocation; weeks: readonly MonthWeek[] }) {
  const tr = useTranslations("components.calendar.timeInsight.allocationSection");
  const [mode, setMode] = useState<ViewMode>("chart");
  // Chỉ loại có giờ trong tháng (thứ tự + màu vẫn theo TIME_KINDS → lọc không đổi màu loại còn lại).
  const kinds = TIME_KINDS.filter((k) => allocation.byKind[k] > 0);
  return (
    <Panel
      title={tr("theoTuanVaLoaiViec")}
      hint={
        <FormulaHint title={tr("gioTheoLoaiViec")}>
          <p>{tr("moiSuKienTrenLich")}</p>
          <p>{tr("loaiLoaiCuaViecGan")}</p>
        </FormulaHint>
      }
      action={<ViewToggle value={mode} onChange={setMode} label={tr("kieuHienThiGioTheo")} />}
      data-time-panel="weeks"
    >
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_220px]">
        <div className="min-w-0">
          {mode === "chart" ? (
            <div className="h-[220px]" role="img" aria-label={tr("bieuDoGioTheoTuan")}>
              <AllocationWeekChart allocation={allocation} weeks={weeks} kinds={kinds} />
            </div>
          ) : (
            <WeekTable allocation={allocation} weeks={weeks} kinds={kinds} />
          )}
        </div>
        <KindLegend allocation={allocation} kinds={kinds} />
      </div>
    </Panel>
  );
}

function RankRow({ label, minutes, total, muted }: { label: string; minutes: number; total: number; muted?: boolean }) {
  const ratio = share(minutes, total);
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 text-[12px]" title={`${label}: ${fmtHours(minutes)} (${fmtPercent(ratio)})`}>
      <span className={`min-w-0 truncate ${muted ? "italic text-slate-500" : "text-slate-700"}`}>{label}</span>
      <span className="whitespace-nowrap tabular-nums">
        <span className="font-semibold text-slate-900">{fmtHours(minutes)}</span>
        <span className="ml-1.5 inline-block w-9 text-right text-[11px] text-slate-500">{fmtPercent(ratio)}</span>
      </span>
      <span aria-hidden className="col-span-2 h-1.5 overflow-hidden rounded-full bg-slate-100">
        <span className="block h-full origin-left rounded-full" style={{ transform: `scaleX(${ratio})`, backgroundColor: muted ? "#a8a29e" : RANK_COLOR }} />
      </span>
    </li>
  );
}

function ByProductPanel({ allocation }: { allocation: Allocation }) {
  const tr = useTranslations("components.calendar.timeInsight.allocationSection");
  return (
    <Panel
      title={tr("theoSanPham")}
      hint={
        <FormulaHint title={tr("gioTheoSanPham")}>
          <p>{tr("suKienGanViecSan")}</p>
        </FormulaHint>
      }
      data-time-panel="products"
    >
      {allocation.byProduct.length === 0 ? (
        <p className="text-[12px] text-slate-500">{tr("chuaCoSuKienNao")}</p>
      ) : (
        <ul className="space-y-2.5">
          {allocation.byProduct.map((p) => (
            <RankRow key={`${p.id ?? "none"}-${p.busy ? "busy" : ""}`} label={p.name} minutes={p.minutes} total={allocation.totalMinutes} muted={p.id === null} />
          ))}
        </ul>
      )}
    </Panel>
  );
}

function TopTasksPanel({ allocation }: { allocation: Allocation }) {
  const tTimeInsightFormat = useTranslations("components.calendar.timeInsight.timeInsightFormat");
  const tr = useTranslations("components.calendar.timeInsight.allocationSection");
  const rest = allocation.taskCount - allocation.topTasks.length;
  return (
    <Panel title={tr("viecTonNhieuGioNhat")} data-time-panel="tasks">
      {allocation.topTasks.length === 0 ? (
        <p className="text-[12px] text-slate-500">{tr("chuaCoSuKienNao2")}</p>
      ) : (
        <ol className="divide-y divide-slate-100">
          {allocation.topTasks.map((t) => (
            <li key={`${t.kind}:${t.id}`} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 py-2 first:pt-0 last:pb-0" data-time-task={`${t.kind}:${t.id}`}>
              <span className="flex min-w-0 items-center gap-1.5 text-[12px]">
                <Swatch color={KIND_META(tTimeInsightFormat)[t.timeKind].color} />
                <span className="sr-only">{KIND_META(tTimeInsightFormat)[t.timeKind].label}:</span>
                {t.key && <span className="shrink-0 font-medium tabular-nums text-slate-500">{t.key}</span>}
                <span className="min-w-0 truncate text-slate-800" title={t.title}>{t.title}</span>
              </span>
              <span className="whitespace-nowrap text-[12px] font-semibold tabular-nums text-slate-900">{fmtHours(t.minutes)}</span>
              <span className="col-span-2 flex items-center gap-2">
                <ProgressBar value={t.progress} label={tr("tienDo", { title: t.title })} tone={t.status === "DONE" ? "done" : "active"} className="h-1 flex-1" />
                <span className="w-9 text-right text-[11px] tabular-nums text-slate-500">{t.progress}%</span>
              </span>
            </li>
          ))}
        </ol>
      )}
      {rest > 0 && <p className="mt-2 text-[11px] text-slate-500">{tr("viecKhac", { rest })}</p>}
    </Panel>
  );
}

export function AllocationSection({ allocation, weeks }: { allocation: Allocation; weeks: readonly MonthWeek[] }) {
  const tr = useTranslations("components.calendar.timeInsight.allocationSection");
  return (
    <Section
      title={tr("thoiGianDanhChoViec")}
      description={tr("trenLichSuKienViec", { value: fmtHours(allocation.totalMinutes), blockCount: allocation.blockCount, taskCount: allocation.taskCount })}
      id="time-allocation"
    >
      <ByWeekPanel allocation={allocation} weeks={weeks} />
      <div className="grid gap-3 lg:grid-cols-2">
        <ByProductPanel allocation={allocation} />
        <TopTasksPanel allocation={allocation} />
      </div>
    </Section>
  );
}
