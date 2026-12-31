"use client";

import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import { meetingStruck, type MeetingDayItem } from "@/lib/meetings/meeting-model";
import { MEETING_CHIP, SYNC_DOT, useMeetingLabels } from "./meeting-labels";

// OGS-371 — chip cuộc họp trên lịch Công việc V3 (Ngày / Tuần / Tháng) và khối "Lịch ngày đã chọn": nhãn "Họp" + "09:00–10:00 · tên".
// Đã hủy → gạch ngang; mình đã Từ chối → mờ. Bấm → chi tiết cuộc họp. Không phải việc → không vào 4 thẻ số / Workload / KPI.
// OGS-372: chấm màu badge đồng bộ Google (Chưa kết nối / Chờ đồng bộ / Lỗi / Xung đột; Đã đồng bộ không chấm) — chữ đầy đủ trong nhãn đọc.
// OGS-413 (UI/UX OGS-371): chế độ Tuần cột hẹp → variant "week": tên cuộc họp lên dòng đầu (rút gọn có dấu …), giờ nhỏ dòng dưới; rê chuột /
// nhãn đọc có đủ tên.

const FOCUS_RING = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-os-primary/40";

export function MeetingChip({
  meeting,
  onOpen,
  className,
  variant = "chip",
}: {
  meeting: MeetingDayItem;
  onOpen: (id: string) => void;
  className?: string;
  /** "agenda" = 2 dòng (giờ nhỏ ở trên) như mục họp Google của khối "Lịch ngày đã chọn". "week" = cột hẹp: tên trên, giờ dưới. */
  variant?: "chip" | "agenda" | "week";
}) {
  const t = useTranslations("components.meetings.chip");
  const labels = useMeetingLabels();
  const time = `${meeting.time}–${meeting.endTime}`;
  const struck = meetingStruck(meeting.status);
  const declined = meeting.myRsvp === "DECLINED";
  const extra = meeting.status !== "SCHEDULED" ? labels.status(meeting.status) : declined ? labels.rsvp("DECLINED") : null;
  const dot = meeting.sync ? SYNC_DOT[meeting.sync] : null;
  const syncText = meeting.sync && dot ? ` · ${labels.sync(meeting.sync)}` : "";
  const hint = t("moCuocHop", { title: `${time} · ${meeting.title}${extra ? ` (${extra})` : ""}${syncText}` });
  const syncDot = dot ? <span aria-hidden className={cn("ml-1 inline-block h-1.5 w-1.5 shrink-0 rounded-full align-middle", dot)} data-meeting-sync-dot={meeting.sync} /> : null;
  const badge = (
    <span aria-hidden className="mr-1 inline-block rounded-sm bg-white/70 px-1 text-[9.5px] font-bold uppercase leading-[14px] tracking-wide">
      {t("hop")}
    </span>
  );
  const title = <span className={cn(struck && "line-through decoration-current/60")}>{meeting.title}</span>;
  return (
    <button
      type="button"
      onClick={() => onOpen(meeting.id)}
      aria-haspopup="dialog"
      aria-label={hint}
      title={hint}
      className={cn(
        "w-full min-w-0 rounded-md text-left hover:brightness-95",
        MEETING_CHIP,
        variant === "agenda"
          ? "block rounded-lg px-2.5 py-1.5"
          : variant === "week"
            ? "block px-1.5 py-1 leading-4"
            : "block truncate px-1.5 py-0.5 text-[11px] font-medium leading-4",
        (struck || declined) && "opacity-60",
        FOCUS_RING,
        className,
      )}
      data-meeting-chip={meeting.id}
      data-meeting-status={meeting.status}
    >
      {variant === "week" ? (
        <>
          <b className="block truncate text-[11.5px] font-semibold" data-meeting-chip-title>
            {title}
            {syncDot}
          </b>
          <small className="block truncate text-[10.5px] font-medium tabular-nums opacity-80">
            {badge}
            {time}
          </small>
        </>
      ) : variant === "agenda" ? (
        <>
          <small className="block text-[11px] font-semibold tabular-nums opacity-80">
            {badge}
            {time}
          </small>
          <b className="block truncate text-[12px] font-semibold">
            {title}
            {syncDot}
          </b>
        </>
      ) : (
        <>
          {badge}
          {time} · {title}
          {syncDot}
        </>
      )}
    </button>
  );
}
