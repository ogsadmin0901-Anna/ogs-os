"use client";

import { useMemo } from "react";
import { ChevronRight, Zap } from "lucide-react";
import { ScreenEmpty } from "@/components/screen-state";
import { timelineEpicListRows, type TimelineEpicListInput } from "@/lib/timeline-epic-list-model";
import { cn } from "@/lib/utils";
import { useTranslations } from "next-intl";

// Timeline trên điện thoại (OGS-116, < md): thay lưới Gantt (chữ chồng nhau ở 390px) bằng danh sách epic dễ đọc — mỗi dòng tên · % xong ·
// ngày bắt đầu – kết thúc · thanh tiến độ; bấm dòng mở epic (cùng ngăn bên như lưới). Lưới Gantt chỉ hiện từ md (space-timeline.tsx).

const BAR_COLOR: Record<string, string> = {
  TODO: "bg-slate-400",
  IN_PROGRESS: "bg-blue-500",
  DONE: "bg-green-500",
};

export function TimelineEpicList({
  epics,
  onOpen,
  className,
}: {
  epics: readonly TimelineEpicListInput[];
  onOpen: (epicId: string) => void;
  className?: string;
}) {
  const t = useTranslations("components.spaces.timelineEpicList");
  const rows = useMemo(() => timelineEpicListRows(epics), [epics]);
  if (rows.length === 0) {
    return (
      <div data-timeline-epic-list className={className}>
        <ScreenEmpty icon={<Zap size={22} />} title={t("chuaCoEpic")} />
      </div>
    );
  }
  return (
    <ul data-timeline-epic-list aria-label={t("danhSachEpic")} className={cn("divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200 bg-white", className)}>
      {rows.map((r) => (
        <li key={r.id}>
          <button
            type="button"
            onClick={() => onOpen(r.id)}
            aria-haspopup="dialog"
            className="flex min-h-11 w-full items-center gap-3 px-3 py-3 text-left transition-colors hover:bg-slate-50 active:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500/50"
          >
            <span className="min-w-0 flex-1">
              <span className="flex items-start gap-2">
                <span className="min-w-0 flex-1 break-words text-[14px] font-semibold leading-snug text-slate-900">{r.title}</span>
                <span className="shrink-0 text-[13px] font-semibold tabular-nums text-slate-700">{t("phanTramXong", { pct: r.pct })}</span>
              </span>
              <span className="mt-1 block text-[12px] tabular-nums text-slate-500">{r.dateText}</span>
              <span
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={r.pct}
                aria-label={t("tienDo")}
                className="mt-2 block h-1.5 overflow-hidden rounded-full bg-slate-100"
              >
                <span className={cn("block h-full rounded-full", BAR_COLOR[r.status] ?? BAR_COLOR.TODO)} style={{ width: `${r.pct}%` }} />
              </span>
            </span>
            <ChevronRight size={16} aria-hidden className="shrink-0 text-slate-400" />
          </button>
        </li>
      ))}
    </ul>
  );
}
