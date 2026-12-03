"use client";

import Link from "next/link";
import { Bell, Bot, Library, type LucideIcon } from "lucide-react";
import { overviewHref, SETTINGS_PATH, type HubOverview } from "@/lib/agent-training/hub";
import { cn } from "@/lib/utils";
import { FOCUS } from "@/components/agent-training/training-ui";

// 3 ô tổng quan đầu trang Kiến thức — bấm được: Chờ bạn duyệt (→ lọc Chờ duyệt, mọi agent), Kho kiến thức (→ lọc Đang dùng),
// N agent · M đang chạy (→ Cài đặt). Điện thoại: xếp dọc.

interface Cell {
  key: string;
  href: string;
  icon: LucideIcon;
  label: string;
  value: string;
  hint: string;
  /** Có việc đang chờ người → nhấn mạnh nhẹ (chữ số màu hổ phách, không tô nền). */
  attention: boolean;
}

export function HubOverviewCells({ overview }: { overview: HubOverview }) {
  const { counts, agents } = overview;
  const running = agents.filter((a) => a.running).length;
  const cells: Cell[] = [
    {
      key: "draft",
      href: overviewHref("DRAFT"),
      icon: Bell,
      label: "Chờ bạn duyệt",
      value: String(counts.draft),
      hint: counts.draft > 0 ? "Bài học agent tự ghi, duyệt rồi mới dùng" : "Không có gì chờ duyệt",
      attention: counts.draft > 0,
    },
    {
      key: "active",
      href: overviewHref("ACTIVE"),
      icon: Library,
      label: "Kho kiến thức",
      value: `${counts.active} mục`,
      hint: counts.files > 0 ? `${counts.files} ảnh / tệp đính kèm` : "Đang dùng cho agent",
      attention: false,
    },
    {
      key: "agents",
      href: SETTINGS_PATH,
      icon: Bot,
      label: `${agents.length} agent`,
      value: `${running} đang chạy`,
      hint: agents.length > running ? `${agents.length - running} đang dừng · quản lý ở Cài đặt` : "Quản lý agent ở Cài đặt",
      attention: false,
    },
  ];

  return (
    <ul className="grid grid-cols-1 gap-2 sm:grid-cols-3 sm:gap-3">
      {cells.map((cell) => (
        <li key={cell.key}>
          <Link
            href={cell.href}
            className={cn(
              "group flex h-full items-start gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 transition-[border-color,box-shadow] hover:border-slate-300 hover:shadow-sm active:bg-slate-50",
              FOCUS,
            )}
          >
            <cell.icon aria-hidden className="mt-0.5 size-4 shrink-0 text-slate-400 group-hover:text-slate-600" strokeWidth={2.2} />
            <span className="min-w-0">
              <span className="block text-[12px] font-medium text-slate-500">{cell.label}</span>
              <span className={cn("block text-[20px] font-semibold leading-tight tabular-nums", cell.attention ? "text-amber-700" : "text-slate-900")}>
                {cell.value}
              </span>
              <span className="mt-0.5 block truncate text-[12px] text-slate-500">{cell.hint}</span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
