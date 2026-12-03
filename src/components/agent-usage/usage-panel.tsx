"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { SidePanel } from "@/components/side-panel";
import { PanelSection } from "@/components/panel/panel-kit";
import { getUsageDetail, type UsageDetail } from "@/actions/agent-usage";
import { actionErrorMessage } from "@/lib/action-error";
import { compactNumber, formatUsd, PROMPT_SECTION_LABEL, PROMPT_SECTIONS, USAGE_RANGE_LABEL, type PromptSection, type UsageRange } from "@/lib/agent/usage-model";
import type { UsageStepContext } from "@/lib/agent/usage-view";
import { FOCUS } from "@/components/agent-training/training-ui";
import { formatUsageDay } from "@/components/agent-usage/usage-format";
import type { UsageSelection } from "@/components/agent-usage/usage-table";

// Panel 1 dòng của tab Mức dùng (panel-kit phẳng): bảng theo ngày trong kỳ (thanh mảnh = token so với ngày nhiều nhất) + 10 việc tốn nhiều
// token nhất (mã task → trang việc) + ngữ cảnh đầu vào theo bước (trung bình ký tự từng phần / lượt — phần nào làm prompt phình).
// Nạp khi mở (getUsageDetail — chỉ đọc).

interface UsagePanelProps {
  /** null = đóng. */
  selection: UsageSelection | null;
  range: UsageRange;
  onClose: () => void;
}

export function UsagePanel({ selection, range, onClose }: UsagePanelProps) {
  return (
    <SidePanel
      open={selection !== null}
      onClose={onClose}
      title={selection ? `Mức dùng · ${selection.title}` : "Mức dùng"}
      headerExtra={<span className="text-[12px] text-slate-500">{USAGE_RANGE_LABEL[range]}</span>}
      width="w-full sm:w-[640px]"
    >
      {selection && <DetailBody key={`${selection.userId}/${selection.agentName ?? ""}/${range}`} selection={selection} range={range} />}
    </SidePanel>
  );
}

function DetailBody({ selection, range }: { selection: UsageSelection; range: UsageRange }) {
  const [detail, setDetail] = useState<UsageDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    getUsageDetail({ userId: selection.userId, agentName: selection.agentName, range }).then(
      (d) => !cancelled && setDetail(d),
      (err: unknown) => !cancelled && setError(actionErrorMessage(err, "Không tải được mức dùng, thử lại")),
    );
    return () => {
      cancelled = true;
    };
  }, [selection.userId, selection.agentName, range]);

  if (error) {
    return (
      <p role="alert" className="px-1 py-6 text-center text-[13px] text-red-600">
        {error}
      </p>
    );
  }
  if (!detail) {
    return (
      <div className="space-y-3 px-1 py-2" aria-busy="true" aria-label="Đang tải">
        {Array.from({ length: 2 }).map((_, i) => (
          <div key={i} className="h-28 animate-pulse rounded-lg bg-slate-100" />
        ))}
      </div>
    );
  }
  return (
    <div className="pb-4">
      {detail.truncated && <p className="px-1 pb-2 text-[12px] text-amber-700">Quá nhiều lượt chạy — số dưới đây chỉ tính phần mới nhất.</p>}
      <PanelSection title="Theo ngày">
        <DayTable detail={detail} />
      </PanelSection>
      <PanelSection title="Việc tốn nhiều token nhất">
        <TaskList detail={detail} />
      </PanelSection>
      <PanelSection title="Ngữ cảnh đầu vào">
        <StepContext steps={detail.context} />
      </PanelSection>
    </div>
  );
}

function DayTable({ detail }: { detail: UsageDetail }) {
  const max = Math.max(1, ...detail.days.map((d) => d.inputTokens + d.outputTokens));
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[480px] text-[13px]">
        <thead>
          <tr className="text-[12px] text-slate-500">
            <th scope="col" className="px-1 py-1.5 text-left font-medium">Ngày</th>
            <th scope="col" className="px-1 py-1.5 text-right font-medium">Request</th>
            <th scope="col" className="w-[38%] px-1 py-1.5 text-left font-medium">Token vào + ra</th>
            <th scope="col" className="px-1 py-1.5 text-right font-medium">Tiền</th>
          </tr>
        </thead>
        <tbody>
          {[...detail.days].reverse().map((d) => {
            const tokens = d.inputTokens + d.outputTokens;
            return (
              <tr key={d.day} className="border-t border-slate-100">
                <th scope="row" className="px-1 py-1.5 text-left font-normal text-slate-600">{formatUsageDay(d.day)}</th>
                <td className="px-1 py-1.5 text-right tabular-nums">
                  {compactNumber(d.runs)}
                  {d.errors > 0 && <span className="ml-1 text-[11px] text-red-600">· {d.errors} lỗi</span>}
                </td>
                <td className="px-1 py-1.5">
                  <span className="flex items-center gap-2">
                    <span aria-hidden className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100">
                      <span className="block h-full origin-left rounded-full bg-blue-500" style={{ transform: `scaleX(${tokens / max})` }} />
                    </span>
                    <span className="w-14 shrink-0 text-right tabular-nums" title={`${compactNumber(d.inputTokens)} vào · ${compactNumber(d.outputTokens)} ra`}>
                      {compactNumber(tokens)}
                    </span>
                  </span>
                </td>
                <td className="px-1 py-1.5 text-right tabular-nums">{formatUsd(d.costUsd)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function TaskList({ detail }: { detail: UsageDetail }) {
  if (detail.tasks.length === 0) return <p className="px-1 py-2 text-[13px] text-slate-500">Chưa có lượt chạy nào gắn việc trong kỳ này.</p>;
  return (
    <ol className="divide-y divide-slate-100">
      {detail.tasks.map((t) => (
        <li key={t.taskCode} className="flex items-center gap-3 px-1 py-1.5 text-[13px]">
          {t.href ? (
            <Link href={t.href} className={`shrink-0 font-semibold text-blue-700 hover:underline ${FOCUS} rounded`}>
              {t.taskCode}
            </Link>
          ) : (
            <span className="shrink-0 font-semibold text-slate-700">{t.taskCode}</span>
          )}
          <span className="min-w-0 flex-1 truncate text-slate-600">{t.title ?? "Không còn trên OS"}</span>
          <span className="shrink-0 tabular-nums text-slate-500">{compactNumber(t.runs)} lượt</span>
          <span className="w-16 shrink-0 text-right font-medium tabular-nums text-slate-900">{compactNumber(t.tokens)}</span>
        </li>
      ))}
    </ol>
  );
}

/** Màu từng phần (cùng thứ tự PROMPT_SECTIONS) — thanh xếp chồng + chấm chú thích. */
const SECTION_COLOR: Readonly<Record<PromptSection, string>> = {
  role: "bg-indigo-500",
  step: "bg-sky-500",
  task: "bg-emerald-500",
  comments: "bg-amber-500",
  knowledge: "bg-violet-500",
  memory: "bg-rose-500",
  diff: "bg-teal-600",
  other: "bg-slate-400",
};

function StepContext({ steps }: { steps: UsageStepContext[] }) {
  if (steps.length === 0) {
    return <p className="px-1 py-2 text-[13px] text-slate-500">Chưa có số đo trong kỳ này — bộ chạy bản mới gửi kèm khi báo mức dùng.</p>;
  }
  return (
    <div className="space-y-3 px-1">
      <p className="text-[12px] text-slate-500">Trung bình mỗi lượt chạy, tính bằng ký tự: phần nào dài nhất là phần làm tốn token nhất.</p>
      <ul className="space-y-3">
        {steps.map((s) => {
          const shown = PROMPT_SECTIONS.filter((k) => s.avg[k] > 0).sort((a, b) => s.avg[b] - s.avg[a]);
          return (
            <li key={s.step} className="text-[13px]">
              <div className="flex items-baseline justify-between gap-3">
                <span className="min-w-0 truncate font-semibold text-slate-800">{s.step}</span>
                <span className="shrink-0 tabular-nums text-slate-500">
                  {compactNumber(s.runs)} lượt · <span className="font-medium text-slate-900">{compactNumber(s.avgTotal)}</span> ký tự / lượt
                </span>
              </div>
              <div
                role="img"
                aria-label={shown.map((k) => `${PROMPT_SECTION_LABEL[k]} ${compactNumber(s.avg[k])}`).join(", ")}
                className="mt-1.5 flex h-2 overflow-hidden rounded-full bg-slate-100"
              >
                {PROMPT_SECTIONS.map((k) =>
                  s.avg[k] > 0 ? <span key={k} className={SECTION_COLOR[k]} style={{ width: `${(s.avg[k] / Math.max(1, s.avgTotal)) * 100}%` }} /> : null,
                )}
              </div>
              <p className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-[12px] text-slate-600">
                {shown.map((k) => (
                  <span key={k} className="inline-flex items-center gap-1.5">
                    <span aria-hidden className={`size-2 rounded-full ${SECTION_COLOR[k]}`} />
                    {PROMPT_SECTION_LABEL[k]} <span className="tabular-nums text-slate-900">{compactNumber(s.avg[k])}</span>
                  </span>
                ))}
              </p>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
