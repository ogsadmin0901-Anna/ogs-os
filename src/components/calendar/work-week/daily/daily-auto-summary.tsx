"use client";

import { useState, type ReactNode } from "react";
import { CheckCircle2, Clock, TrendingUp } from "lucide-react";
import type { DailyAutoSummary as Summary } from "@/lib/work-week/types";
import { formatHours, hasAutoContent } from "./daily-report-format";
import { useTranslations } from "next-intl";

// Phần TỰ TỔNG HỢP của báo cáo ngày (chỉ xem, gọn): tổng giờ · khối thời gian · việc có tiến độ đổi · checklist xong.

const BLOCK_PREVIEW = 4;

function Group({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <h4 className="flex items-center gap-1.5 text-[12px] font-medium text-slate-500">
        {icon}
        {title}
      </h4>
      <ul className="mt-1 space-y-0.5">{children}</ul>
    </div>
  );
}

export function DailyAutoSummary({ auto, title: titleProp }: { auto: Summary; title?: string }) {
  const t = useTranslations("components.calendar.workWeek.daily.dailyAutoSummary");
  const title = titleProp ?? t("tuTongHop");
  const [showAllBlocks, setShowAllBlocks] = useState(false);
  const blocks = showAllBlocks ? auto.blocks : auto.blocks.slice(0, BLOCK_PREVIEW);
  const hidden = auto.blocks.length - blocks.length;

  return (
    <section aria-label={title} className="rounded-md border border-slate-200 bg-slate-50/70 px-3 py-2.5">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="text-[12px] font-semibold uppercase tracking-wide text-slate-500">{title}</h3>
        <span className="text-[13px] text-slate-700">
          {t("daLam")} <strong className="font-semibold tabular-nums text-slate-900">{formatHours(auto.totalMinutes)}</strong>
        </span>
      </div>

      {!hasAutoContent(auto) ? (
        <p className="mt-1.5 text-[12px] text-slate-500">{t("chuaCoKhoiThoiGian")}</p>
      ) : (
        <div className="mt-2 space-y-2.5">
          {auto.blocks.length > 0 && (
            <Group icon={<Clock className="h-3.5 w-3.5" aria-hidden />} title={t("khoiThoiGian", { length: auto.blocks.length })}>
              {blocks.map((b, i) => (
                <li key={`${b.title}-${i}`} className="flex items-baseline gap-2 text-[13px] text-slate-700">
                  <span className="min-w-0 flex-1 truncate" title={b.title}>
                    {b.taskKey && <span className="mr-1 font-mono text-[12px] text-slate-500">{b.taskKey}</span>}
                    {b.title}
                  </span>
                  <span className="shrink-0 tabular-nums text-slate-600">{formatHours(b.minutes)}</span>
                </li>
              ))}
              {hidden > 0 && (
                <li>
                  <button
                    type="button"
                    onClick={() => setShowAllBlocks(true)}
                    className="rounded text-[12px] font-medium text-blue-600 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40"
                  >
                    {t("khoiNua", { hidden })}
                  </button>
                </li>
              )}
            </Group>
          )}

          {auto.progressed.length > 0 && (
            <Group icon={<TrendingUp className="h-3.5 w-3.5" aria-hidden />} title={t("tienDoThayDoi")}>
              {auto.progressed.map((p) => (
                <li key={p.key} className="flex items-baseline gap-2 text-[13px] text-slate-700">
                  <span className="min-w-0 flex-1 truncate" title={p.title}>
                    <span className="mr-1 font-mono text-[12px] text-slate-500">{p.key}</span>
                    {p.title}
                  </span>
                  <span className="shrink-0 tabular-nums">
                    {p.from !== null && <span className="text-slate-500">{p.from}% → </span>}
                    <strong className="font-semibold text-blue-700">{p.to}%</strong>
                  </span>
                </li>
              ))}
            </Group>
          )}

          {auto.checklistDone.length > 0 && (
            <Group icon={<CheckCircle2 className="h-3.5 w-3.5" aria-hidden />} title={t("checklistXong")}>
              {auto.checklistDone.map((c) => (
                <li key={c.key + c.title} className="truncate text-[13px] text-slate-700" title={c.title}>
                  <span className="mr-1 font-mono text-[12px] text-slate-500">{c.key}</span>
                  {c.title}
                </li>
              ))}
            </Group>
          )}
        </div>
      )}
    </section>
  );
}
