"use client";

import { useTranslations } from "next-intl";
import { useId, useState } from "react";
import { Info } from "lucide-react";
import type { GoalStatus } from "@prisma/client";
import { GOAL_STATUS_META } from "@/lib/goal-status";
import { cn } from "@/lib/utils";

// Icon (i) cạnh nhãn "Trạng thái": hiện giải thích cách chấm khi rê chuột / focus / chạm. Esc để tắt.
// Tooltip định vị theo phần tử cha `relative` gần nhất (hàng nhãn) → không tràn ngang trên điện thoại.

const SCORE_BANDS: { range: string; status: GoalStatus }[] = [
  { range: "0.1–0.3", status: "OFF_TRACK" },
  { range: "0.4–0.6", status: "AT_RISK" },
  { range: "0.7–1.0", status: "ON_TRACK" },
];

export function GoalUpdateInfoTip() {
  const tStatus = useTranslations("common.goalStatus");
  const [open, setOpen] = useState(false);
  const tipId = useId();

  return (
    <>
      <button
        type="button"
        aria-label="Cách chấm trạng thái"
        aria-describedby={tipId}
        onMouseEnter={() => setOpen(true)}
        onMouseLeave={() => setOpen(false)}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onClick={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === "Escape" && open) {
            e.preventDefault(); // chỉ tắt tooltip, không đóng popup chứa nó
            setOpen(false);
          }
        }}
        className="flex h-5 w-5 items-center justify-center rounded-full text-slate-500 transition-colors hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
      >
        <Info size={14} aria-hidden />
      </button>
      <span
        role="tooltip"
        id={tipId}
        hidden={!open}
        className="absolute left-0 top-full z-30 mt-1.5 w-72 max-w-[calc(100vw-5rem)] rounded-md bg-slate-800 px-3 py-2 text-[12px] font-normal leading-relaxed text-white shadow-lg"
      >
        <span className="block font-semibold">Chấm điểm 0.1–1.0 bằng 10 chấm</span>
        {SCORE_BANDS.map((band) => (
          <span key={band.status} className="flex items-center gap-1.5">
            <span aria-hidden className={cn("h-2 w-2 shrink-0 rounded-full", GOAL_STATUS_META[band.status].dot)} />
            <span className="tabular-nums">{band.range}</span> {tStatus(`${band.status}.label`)}
          </span>
        ))}
        <span className="mt-1 block">
          Bấm ••• để chọn Done, Paused, Cancelled hoặc bỏ chấm điểm (Pending). Trạng thái chỉ đổi khi đăng cập nhật.
        </span>
      </span>
    </>
  );
}
