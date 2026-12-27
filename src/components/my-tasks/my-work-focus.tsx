"use client";

import { useId, useState, type ReactNode } from "react";
import { CheckCircle2, ChevronDown } from "lucide-react";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import { ScreenEmpty } from "@/components/screen-state";
import { focusTodayHint, visibleFocusGroups, type FocusGroup, type FocusResult } from "@/lib/my-work-focus-model";

// OGS-310 — chế độ "Focus" (Daily Focus) của Việc của tôi, máy tính + điện thoại: các nhóm Hôm nay · Quá hạn · Chờ người khác · Sắp đến hạn ·
// Backlog (nhóm trống ẩn, Hôm nay luôn hiện) — tiêu đề "Tên (n)", bấm để thu gọn / mở (mặc định mở, không lưu) · Hôm nay trống mà còn việc
// mở → dòng gợi ý số Quá hạn / Backlog (không hiện "0 việc") · hết việc mở → "Bạn không còn việc mở" · dòng "Đã xong hôm nay (n)" ở cuối,
// mặc định thu gọn, bấm mở danh sách tại chỗ (ẩn khi 0). Luật chia nhóm: src/lib/my-work-focus-model.ts. Danh sách việc của mỗi nhóm do
// màn cha vẽ (`renderList` — dòng máy tính / dòng điện thoại có ô tick) nên tick Done ở đây đi đúng đường của màn Việc của tôi.

const FOCUS_RING = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40";

const GROUP_LABEL_KEY: Readonly<Record<FocusGroup, string>> = {
  today: "nhomToday",
  overdue: "nhomOverdue",
  waiting: "nhomWaiting",
  upcoming: "nhomUpcoming",
  backlog: "nhomBacklog",
};

/** Màu viền trái của nhóm. */
const GROUP_COLOR: Readonly<Record<FocusGroup, string>> = {
  today: "#2563EB",
  overdue: "#DC2626",
  waiting: "#7C3AED",
  upcoming: "#D97706",
  backlog: "#94A3B8",
};

function FocusSection({
  id,
  title,
  ariaName,
  color,
  open,
  onToggle,
  compact,
  children,
  data,
}: {
  id: string;
  title: string;
  ariaName: string;
  color: string;
  open: boolean;
  onToggle: () => void;
  compact: boolean;
  children: ReactNode;
  data: Record<string, string>;
}) {
  const t = useTranslations("components.myTasks.myWorkFocus");
  return (
    <section aria-label={ariaName} className="min-w-0 overflow-hidden rounded-xl border border-l-4 border-slate-200 bg-white" style={{ borderLeftColor: color }} {...data}>
      <h3 className="m-0">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={id}
          onClick={onToggle}
          title={open ? t("thuGon", { name: ariaName }) : t("moRong", { name: ariaName })}
          className={cn(
            "flex w-full min-w-0 items-center gap-2 px-3 py-2 text-left hover:bg-slate-50",
            compact ? "min-h-11" : "min-h-10",
            open && "border-b border-slate-100",
            FOCUS_RING,
          )}
          data-focus-toggle
        >
          <ChevronDown size={15} aria-hidden className={cn("shrink-0 text-slate-500 transition-transform", open ? "" : "-rotate-90")} />
          <span className={cn("min-w-0 flex-1 truncate font-semibold text-slate-800", compact ? "text-[14px]" : "text-[13px]")}>{title}</span>
        </button>
      </h3>
      {open && (
        <div id={id} className="min-w-0">
          {children}
        </div>
      )}
    </section>
  );
}

export function MyWorkFocus<E>({
  result,
  renderList,
  compact = false,
}: {
  result: FocusResult<E>;
  /** Vẽ danh sách việc của 1 nhóm (đã xếp). */
  renderList: (entries: readonly E[]) => ReactNode;
  /** Điện thoại: tiêu đề cao 44px, chữ to hơn. */
  compact?: boolean;
}) {
  const t = useTranslations("components.myTasks.myWorkFocus");
  const idPrefix = useId();
  const [collapsed, setCollapsed] = useState<ReadonlySet<FocusGroup>>(new Set());
  const [doneOpen, setDoneOpen] = useState(false);
  const toggle = (group: FocusGroup) =>
    setCollapsed((current) => {
      const next = new Set(current);
      if (next.has(group)) next.delete(group);
      else next.add(group);
      return next;
    });
  const hint = focusTodayHint(result);
  const doneCount = result.doneToday.length;

  return (
    <div className={compact ? "space-y-2" : "space-y-3"} aria-label={t("nhomViec")} role="region" data-my-work-focus>
      {result.openTotal === 0 ? (
        <ScreenEmpty icon={<CheckCircle2 size={22} className="text-emerald-600" />} title={t("hetViecMo")} hint={t("hetViecMoGoiY")} />
      ) : (
        visibleFocusGroups(result.counts).map((group) => {
          const name = t(GROUP_LABEL_KEY[group]);
          const count = result.counts[group];
          const todayEmpty = group === "today" && count === 0;
          return (
            <FocusSection
              key={group}
              id={`${idPrefix}-${group}`}
              // Hôm nay trống: chỉ ghi tên nhóm (không "(0)") — dòng gợi ý ngay dưới nói còn bao nhiêu việc.
              title={todayEmpty ? name : t("tieuDeNhom", { name, count })}
              ariaName={name}
              color={GROUP_COLOR[group]}
              open={!collapsed.has(group)}
              onToggle={() => toggle(group)}
              compact={compact}
              data={{ "data-focus-group": group, "data-focus-count": String(count) }}
            >
              {todayEmpty ? (
                hint && (
                  <p className="break-words px-3 py-2.5 text-[13px] text-slate-600" data-focus-today-hint>
                    {t("goiYHomNay", hint)}
                  </p>
                )
              ) : (
                renderList(result.groups[group])
              )}
            </FocusSection>
          );
        })
      )}
      {doneCount > 0 && (
        <FocusSection
          id={`${idPrefix}-done`}
          title={t("daXongHomNay", { count: doneCount })}
          ariaName={t("daXongHomNay", { count: doneCount })}
          color="#059669"
          open={doneOpen}
          onToggle={() => setDoneOpen((v) => !v)}
          compact={compact}
          data={{ "data-focus-done": String(doneCount) }}
        >
          {renderList(result.doneToday)}
        </FocusSection>
      )}
    </div>
  );
}
