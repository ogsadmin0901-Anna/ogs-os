"use client";

import type { ReactNode } from "react";
import { AlertTriangle, CheckCircle2, CircleDashed, Eye, Info } from "lucide-react";
import { formatDayMonth } from "@/lib/calendar-time";
import {
  COMPLETION_GOOD,
  ESTIMATE_TOLERANCE,
  GAIN_GOOD,
  MIN_TASK_MINUTES,
  TASK_SHARE_GOOD,
  TASK_SHARE_LOW,
  type EfficiencyReport,
  type VerdictLevel,
  type VerdictReason,
} from "@/lib/time-insight/efficiency";
import { DAILY_OK_MAX_MINUTES, DAILY_OK_MIN_MINUTES, MIN_JUDGED_DAYS, type DailyLoadReport } from "@/lib/time-insight/daily-load";
import { VERDICT_TONE, fmtHours, fmtPercent } from "./time-insight-format";
import { FormulaHint, Panel, Section } from "./time-insight-ui";
import { useTranslations } from "next-intl";

// Mục 2 — "Hiệu quả": 1 dòng kết luận (mức + lý do) + 6 chỉ số, mỗi chỉ số có nút ⓘ hiện công thức. Luật kết luận nằm ở
// src/lib/time-insight/efficiency.ts (có test); UI chỉ hiển thị.

const LEVEL_STYLE: Record<VerdictLevel, { box: string; icon: ReactNode }> = {
  good: { box: "border-emerald-200 bg-emerald-50 text-emerald-900", icon: <CheckCircle2 size={18} aria-hidden className="text-emerald-600" /> },
  watch: { box: "border-amber-200 bg-amber-50 text-amber-900", icon: <Eye size={18} aria-hidden className="text-amber-600" /> },
  attention: { box: "border-rose-200 bg-rose-50 text-rose-900", icon: <AlertTriangle size={18} aria-hidden className="text-rose-600" /> },
  insufficient: { box: "border-slate-200 bg-slate-50 text-slate-800", icon: <CircleDashed size={18} aria-hidden className="text-slate-500" /> },
};

const REASON_ICON: Record<VerdictReason["tone"], ReactNode> = {
  good: <CheckCircle2 size={13} aria-hidden className="mt-0.5 shrink-0 text-emerald-600" />,
  warn: <AlertTriangle size={13} aria-hidden className="mt-0.5 shrink-0 text-rose-600" />,
  info: <Info size={13} aria-hidden className="mt-0.5 shrink-0 text-slate-500" />,
};

const REASON_PREFIX: Record<VerdictReason["tone"], string> = { good: "Tốt: ", warn: "Cần chú ý: ", info: "Ghi chú: " };

function VerdictBanner({ verdict }: { verdict: EfficiencyReport["verdict"] }) {
  const style = LEVEL_STYLE[verdict.level];
  return (
    <div className={`rounded-xl border px-3.5 py-3 ${style.box}`} data-time-verdict={verdict.level}>
      <p className="flex items-center gap-2 text-[14px] font-semibold">
        {style.icon}
        <span className={`rounded-full px-2.5 py-0.5 text-[12px] font-semibold ${VERDICT_TONE[verdict.level].pill}`}>{verdict.label}</span>
        <FormulaHint title="Cách kết luận">
          <p>Chưa đủ dữ liệu: chưa qua ngày làm việc nào (tính từ ngày bắt đầu dùng lịch), dưới {fmtHours(MIN_TASK_MINUTES)} xếp lịch cho việc, hoặc chưa xếp lịch việc nào.</p>
          <p>
            Cần chú ý: từ 2 cảnh báo. Đang hiệu quả: không cảnh báo VÀ có kết quả tốt (≥ 3 việc xếp lịch, hoàn thành ≥ {fmtPercent(COMPLETION_GOOD)} hoặc tiến độ TB
            tăng ≥ {GAIN_GOOD} điểm). Còn lại: Cần theo dõi.
          </p>
          <p>Cảnh báo: có việc quá hạn · hoàn thành &lt; 30% hoặc tiến độ tăng ≤ 5 điểm (chỉ xét khi đã qua ≥ nửa giờ làm của tháng) · việc chiếm &lt; {fmtPercent(TASK_SHARE_LOW)} thời gian · nhiều việc vượt ước tính · TB giờ làm mỗi ngày dưới mục tiêu.</p>
          <p>Ghi nhận tốt (tính là kết quả): có ngày làm nhiều hơn mục tiêu (ngày đủ trên {fmtHours(DAILY_OK_MAX_MINUTES)}) hoặc làm ngoài giờ làm công ty / ngày nghỉ.</p>
        </FormulaHint>
      </p>
      {verdict.reasons.length > 0 && (
        <ul className="mt-1.5 space-y-1">
          {verdict.reasons.map((r) => (
            <li key={r.text} className="flex items-start gap-1.5 text-[12px] leading-snug" data-time-reason={r.how.title}>
              {REASON_ICON[r.tone]}
              <span>
                <span className="sr-only">{REASON_PREFIX[r.tone]}</span>
                {r.text}
              </span>
              <span className="-my-0.5">
                <FormulaHint title={r.how.title}>
                  <p>{r.how.body}</p>
                </FormulaHint>
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

interface MetricProps {
  label: string;
  value: string;
  sub: ReactNode;
  formula: ReactNode;
  tone?: "neutral" | "good" | "warn";
  testId: string;
}

const TONE_VALUE = { neutral: "text-slate-900", good: "text-emerald-700", warn: "text-rose-700" } as const;

function Metric({ label, value, sub, formula, tone = "neutral", testId }: MetricProps) {
  return (
    <li className="flex min-w-0 flex-col rounded-xl border border-slate-200 bg-white px-3 py-2.5" data-time-metric={testId}>
      <span className="flex items-center gap-1 text-[12px] font-medium text-slate-500">
        <span className="min-w-0 truncate">{label}</span>
        <FormulaHint title={label}>{formula}</FormulaHint>
      </span>
      <span className={`mt-0.5 text-[20px] font-semibold leading-tight tabular-nums ${TONE_VALUE[tone]}`}>{value}</span>
      <span className="mt-0.5 text-[11px] leading-snug text-slate-500">{sub}</span>
    </li>
  );
}

function dailyTone(daily: DailyLoadReport): MetricProps["tone"] {
  if (daily.avgMinutes === null || daily.judgedDays < MIN_JUDGED_DAYS) return "neutral";
  return daily.avgTarget && daily.avgMinutes < daily.avgTarget.minMinutes ? "warn" : "good";
}

function dailySub(daily: DailyLoadReport): string {
  if (daily.fromDay === null) return "Chưa có sự kiện nào trên lịch";
  if (daily.judgedDays === 0) return "Chưa qua ngày làm việc nào";
  const parts = [`Từ ${formatDayMonth(daily.fromDay)}`, `${daily.okDays} ngày đủ giờ`, `${daily.highDays} ngày làm nhiều`, `${daily.lowDays} ngày thiếu`];
  if (daily.overtimeMinutes > 0) parts.push(`ngoài giờ ${fmtHours(daily.overtimeMinutes)}`);
  return parts.join(" · ");
}

function Metrics({ report }: { report: EfficiencyReport }) {
  const { completion, progress, estimate, share, overdue, daily } = report;
  return (
    <ul aria-label="Chỉ số hiệu quả" className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6">
      <Metric
        testId="daily"
        label="Giờ làm mỗi ngày"
        value={daily.avgMinutes === null ? "—" : fmtHours(daily.avgMinutes)}
        sub={dailySub(daily)}
        tone={dailyTone(daily)}
        formula={
          <>
            <p>= trung bình giờ có sự kiện trên lịch (việc, việc tự log, họp, “Bận”; chồng giờ không cộng 2 lần) của các ngày làm việc đã qua trong tháng, chỉ tính từ ngày bắt đầu dùng lịch (công ty dùng chính thức từ 26/10/2026, hoặc từ sự kiện đầu tiên của người này nếu muộn hơn).</p>
            <p>
              Ngày làm đủ: {fmtHours(DAILY_OK_MIN_MINUTES)}–{fmtHours(DAILY_OK_MAX_MINUTES)} là đủ giờ · dưới là thiếu · trên là làm nhiều. Ngày làm ngắn hơn (vd T7) quy đổi theo tỉ lệ giờ làm.
              Làm nhiều hoặc làm ngoài giờ làm công ty / ngày nghỉ được ghi nhận tốt.
            </p>
          </>
        }
      />
      <Metric
        testId="completion"
        label="Hoàn thành"
        value={completion.scheduled ? `${completion.done}/${completion.scheduled}` : "—"}
        sub={completion.rate === null ? "Chưa xếp lịch việc nào" : `${fmtPercent(completion.rate)} việc đã xếp lịch`}
        tone={completion.rate !== null && completion.rate >= COMPLETION_GOOD ? "good" : "neutral"}
        formula={
          <>
            <p>= việc xếp lịch trong tháng đã chuyển Xong trong tháng ÷ việc xếp lịch trong tháng.</p>
            <p>Việc xếp lịch = việc / subtask gắn sự kiện trên lịch của chính người này. Bỏ việc đã Xong từ trước tháng; subtask có việc cha cũng trong danh sách không tính lại.</p>
          </>
        }
      />
      <Metric
        testId="progress"
        label="Tiến độ tăng"
        value={progress.avgGain === null ? "—" : `${progress.avgGain > 0 ? "+" : ""}${progress.avgGain} điểm`}
        sub={progress.units ? `${progress.measured}/${progress.units} việc có số liệu` : "Chưa có việc"}
        tone={progress.avgGain !== null && progress.avgGain >= GAIN_GOOD ? "good" : "neutral"}
        formula={
          <>
            <p>= trung bình (% cuối tháng − % đầu tháng) của các việc đã xếp lịch. Tháng đang chạy: % cuối = % hiện tại.</p>
            <p>% đầu tháng = số tiến độ ghi nhận gần nhất trước ngày 1 (Công việc tuần); việc tạo trong tháng tính từ 0%. Việc không có số không được tính.</p>
          </>
        }
      />
      <Metric
        testId="estimate"
        label="Lịch so với ước tính"
        value={estimate.withEstimate ? `${estimate.over} vượt` : "—"}
        sub={estimate.withEstimate ? `${estimate.withEstimate} việc có ước tính · ${estimate.noEstimate} chưa ước tính` : "Chưa việc nào có ước tính"}
        tone={estimate.over > 0 ? "warn" : "neutral"}
        formula={
          <p>
            = tổng giờ đã xếp lịch cho việc (mọi tháng, mọi người) ÷ ước tính của việc. Lớn hơn {fmtPercent(1 + ESTIMATE_TOLERANCE)} là vượt ước tính.
          </p>
        }
      />
      <Metric
        testId="share"
        label="Thời gian cho việc"
        value={fmtPercent(share.rate)}
        sub={`${fmtHours(share.taskMinutes)} làm việc · ${fmtHours(share.eventMinutes)} họp`}
        tone={share.rate === null ? "neutral" : share.rate >= TASK_SHARE_GOOD ? "good" : share.rate < TASK_SHARE_LOW ? "warn" : "neutral"}
        formula={<p>= giờ làm việc ÷ (giờ làm việc + giờ họp). Giờ làm việc = sự kiện gắn việc + việc tự log (sự kiện không gắn việc, không mời ai). Họp = sự kiện không gắn việc có người tham gia. Khối “Bận” (không xem được) không tính.</p>}
      />
      <Metric
        testId="overdue"
        label="Quá hạn"
        value={String(overdue.count)}
        sub={overdue.dueInMonth ? `${overdue.doneOfDue}/${overdue.dueInMonth} việc hạn trong tháng đã xong` : "Không có việc hạn trong tháng"}
        tone={overdue.count > 0 ? "warn" : "neutral"}
        formula={<p>= việc / subtask giao cho người này, hạn chót trong tháng và trước hôm nay, chưa Xong.</p>}
      />
    </ul>
  );
}

function TaskLine({ code, title, right }: { code: string | null; title: string; right: ReactNode }) {
  return (
    <li className="flex min-w-0 items-center gap-2 py-1.5 text-[12px]">
      {code && <span className="shrink-0 font-medium tabular-nums text-slate-500">{code}</span>}
      <span className="min-w-0 flex-1 truncate text-slate-800" title={title}>{title}</span>
      <span className="shrink-0 whitespace-nowrap tabular-nums">{right}</span>
    </li>
  );
}

function StandoutDays({ daily }: { daily: DailyLoadReport }) {
  return (
    <Panel title="Ngày làm nhiều / ngoài giờ" data-time-panel="standout-days">
      <ul className="divide-y divide-slate-100">
        {daily.standout.map((d) => (
          <li key={d.day} className="flex items-center gap-2 py-1.5 text-[12px]" data-time-standout-day={d.day}>
            <span className="min-w-0 flex-1 text-slate-800">
              {formatDayMonth(d.day)}
              {!d.working && <span className="ml-1.5 text-slate-500">(ngày nghỉ)</span>}
            </span>
            <span className="whitespace-nowrap font-semibold tabular-nums text-emerald-700">{fmtHours(d.minutes)}</span>
            {d.outsideMinutes > 0 && <span className="whitespace-nowrap tabular-nums text-slate-500">ngoài giờ {fmtHours(d.outsideMinutes)}</span>}
          </li>
        ))}
      </ul>
    </Panel>
  );
}

function Details({ report }: { report: EfficiencyReport }) {
  const over = report.estimate.rows.filter((r) => r.over);
  if (over.length === 0 && report.overdue.rows.length === 0 && report.daily.standout.length === 0) return null;
  return (
    <div className="grid gap-3 lg:grid-cols-2">
      {report.daily.standout.length > 0 && <StandoutDays daily={report.daily} />}
      {report.overdue.rows.length > 0 && (
        <Panel title={`Việc quá hạn (${report.overdue.count})`} data-time-panel="overdue">
          <ul className="divide-y divide-slate-100">
            {report.overdue.rows.map((r) => (
              <TaskLine
                key={`${r.kind}:${r.id}`}
                code={r.key}
                title={r.title}
                right={
                  <>
                    <span className="font-semibold text-rose-700">hạn {formatDayMonth(r.deadline)}</span>
                    <span className="ml-2 text-slate-500">{r.progress}%</span>
                  </>
                }
              />
            ))}
          </ul>
        </Panel>
      )}
      {over.length > 0 && (
        <Panel title={`Vượt ước tính (${report.estimate.over})`} data-time-panel="over-estimate">
          <ul className="divide-y divide-slate-100">
            {over.map((r) => (
              <TaskLine
                key={`${r.kind}:${r.id}`}
                code={r.key}
                title={r.title}
                right={
                  <>
                    <span className="font-semibold text-slate-900">{fmtHours(r.scheduledTotalMinutes)}</span>
                    <span className="text-slate-500"> / {fmtHours(r.estimateMinutes)}</span>
                    <span className="ml-2 font-semibold text-rose-700">{fmtPercent(r.ratio)}</span>
                  </>
                }
              />
            ))}
          </ul>
        </Panel>
      )}
    </div>
  );
}

export function EfficiencySection({ report }: { report: EfficiencyReport }) {
  return (
    <Section title="Hiệu quả" description="Số liệu từ lịch + tiến độ việc trong tháng — bấm ⓘ để xem cách tính" id="time-efficiency">
      <VerdictBanner verdict={report.verdict} />
      <Metrics report={report} />
      <Details report={report} />
    </Section>
  );
}
