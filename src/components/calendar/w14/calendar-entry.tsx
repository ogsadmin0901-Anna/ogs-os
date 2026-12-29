"use client";

import { createContext, useContext, type CSSProperties, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import { entryClosed, entryColor, type CalendarW14Entry, type PersonColors } from "@/lib/calendar-w14/calendar-w14-model";

// OGS-208 — 1 mục trên lịch (tab Tháng / danh sách ngày): viền trái màu PIC, nền nhạt cùng màu, chữ "{giờ} {tiêu đề}", chữ G trước mục
// Google. Rê chuột: "{tiêu đề} · {PIC}". Bấm: Việc → chi tiết việc; Sự kiện OS / Live → form W30; Google → mở trên Google (tab mới).
// OGS-239: Việc / Việc con Hoàn thành hoặc Đã huỷ → tên gạch ngang, mờ nhẹ (CLOSED_TITLE — dùng chung tab Tuần).

/** Màu đã cấp cho từng người (OGS-229 — assignPersonColors) — màn Lịch bọc 1 lần, mục / chấm / chú thích đọc chung. */
const PersonColorsContext = createContext<PersonColors>(new Map());
export const PersonColorsProvider = PersonColorsContext.Provider;
export const usePersonColors = (): PersonColors => useContext(PersonColorsContext);

const FOCUS_RING = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40";
/** Tên việc đã đóng (Hoàn thành / Đã huỷ): gạch ngang + mờ nhẹ. */
export const CLOSED_TITLE = "line-through decoration-slate-400 text-slate-500";

/** OGS-371: nhãn "Họp" trước tên cuộc họp (Tháng / Tuần). */
export function MeetingBadge() {
  const t = useTranslations("components.calendar.w14.entry");
  return (
    <span className="mr-1 inline-flex shrink-0 items-center rounded-sm bg-[#efe9fb] px-1 text-[9.5px] font-bold uppercase leading-[14px] tracking-wide text-[#5b3a9c]" data-meeting-badge>
      {t("hop")}
    </span>
  );
}

export function GoogleBadge() {
  return (
    <span aria-hidden className="mr-1 inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-sm bg-slate-600 text-[9px] font-bold leading-none text-white">
      G
    </span>
  );
}

/** Nhãn đọc được của 1 mục (rê chuột + trình đọc màn hình). */
export function useEntryHint(): (entry: CalendarW14Entry) => string {
  const t = useTranslations("components.calendar.w14.entry");
  return (entry) => {
    const who = entry.pic?.name ?? t("chuaGiao");
    return entry.source === "google" ? t("goiYGoogle", { title: entry.title, pic: who }) : t("goiY", { title: entry.title, pic: who });
  };
}

/** Vỏ bấm được của 1 mục: Google = link tab mới; còn lại = nút. */
export function EntryTrigger({
  entry,
  onOpen,
  className,
  style,
  children,
}: {
  entry: CalendarW14Entry;
  onOpen: (entry: CalendarW14Entry) => void;
  className?: string;
  style?: CSSProperties;
  children: ReactNode;
}) {
  const hint = useEntryHint()(entry);
  if (entry.source === "google") {
    return entry.link ? (
      <a href={entry.link} target="_blank" rel="noopener noreferrer" title={hint} aria-label={hint} className={cn(className, FOCUS_RING)} style={style} data-entry={entry.key}>
        {children}
      </a>
    ) : (
      <span title={hint} className={className} style={style} data-entry={entry.key}>
        {children}
      </span>
    );
  }
  return (
    <button
      type="button"
      onClick={() => onOpen(entry)}
      title={hint}
      aria-label={hint}
      aria-haspopup="dialog"
      className={cn("text-left", className, FOCUS_RING)}
      style={style}
      data-entry={entry.key}
    >
      {children}
    </button>
  );
}

/** Mục đầy đủ (máy tính): viền trái + nền nhạt + "{giờ} {tiêu đề}". */
export function EntryChip({ entry, onOpen }: { entry: CalendarW14Entry; onOpen: (entry: CalendarW14Entry) => void }) {
  const color = entryColor(entry, usePersonColors());
  const closed = entryClosed(entry);
  return (
    <EntryTrigger
      entry={entry}
      onOpen={onOpen}
      className="flex w-full min-w-0 items-center rounded-[4px] border-l-[3px] px-1.5 py-0.5 text-[11.5px] leading-snug text-slate-800 hover:brightness-95"
      style={{ borderLeftColor: color.solid, backgroundColor: color.soft }}
    >
      {entry.source === "google" && <GoogleBadge />}
      {entry.meetingStatus && <MeetingBadge />}
      <span className="min-w-0 truncate">
        {entry.time && <span className="mr-1 font-semibold tabular-nums">{entry.time}</span>}
        <span className={cn(closed && CLOSED_TITLE)} data-entry-closed={closed ? "true" : undefined}>
          {entry.title}
        </span>
      </span>
    </EntryTrigger>
  );
}
