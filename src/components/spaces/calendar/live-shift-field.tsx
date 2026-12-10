"use client";

import { useId } from "react";
import { Radio } from "lucide-react";
import { CHECK_IN_LEAD_MINUTES } from "@/lib/live-shift/live-shift-model";
import { useTranslations } from "next-intl";

// Ô "Ca live" trong form sự kiện (OGS-64): đánh dấu sự kiện là ca live — người làm của sự kiện check-in trên điện thoại
// (Calendar → Ca live). Chỉ bật được khi sự kiện gắn công việc (dự án lấy theo việc) — chưa gắn thì ô mờ + gợi ý.

interface LiveShiftFieldProps {
  hasTask: boolean;
  checked: boolean;
  onChange: (checked: boolean) => void;
}

export function LiveShiftField({ hasTask, checked, onChange }: LiveShiftFieldProps) {
  const t = useTranslations("components.spaces.calendar.liveShiftField");
  const inputId = useId();
  const hintId = useId();
  return (
    <div className="space-y-1.5" data-live-shift-field>
      <label
        htmlFor={inputId}
        className={`flex items-center gap-3 rounded-lg border border-slate-200 bg-slate-50/60 px-3 py-2.5 ${hasTask ? "cursor-pointer" : "cursor-not-allowed opacity-60"}`}
      >
        <Radio size={16} aria-hidden className={checked ? "text-rose-600" : "text-slate-400"} />
        <span className="flex-1 text-[13px] font-medium text-slate-800">{t("caLive")}</span>
        <input
          id={inputId}
          type="checkbox"
          checked={checked}
          disabled={!hasTask}
          aria-describedby={hintId}
          onChange={(e) => onChange(e.target.checked)}
          className="h-4 w-4 rounded border-slate-300 text-blue-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 disabled:cursor-not-allowed"
        />
      </label>
      <p id={hintId} className="text-[12px] text-slate-500">
        {hasTask
          ? t("hint", { minutes: CHECK_IN_LEAD_MINUTES })
          : t("canGanViec")}
      </p>
    </div>
  );
}
