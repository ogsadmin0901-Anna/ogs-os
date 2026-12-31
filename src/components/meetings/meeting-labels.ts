"use client";

import { useTranslations } from "next-intl";
import type { MeetingAreaValue, MeetingModeValue, MeetingRsvpValue, MeetingStatusValue, MeetingSyncBadge } from "@/lib/meetings/meeting-model";
import type { MeetingWarning } from "@/lib/meetings/meeting-types";
import type { MeetingRepeatValue } from "@/lib/meetings/meeting-series-model";

// OGS-371 — chữ hiển thị dùng chung của cuộc họp (trạng thái, RSVP, Không gian, hình thức, cảnh báo sau khi lưu).
// OGS-372 — badge đồng bộ Google 5 trạng thái.

export function useMeetingLabels() {
  const t = useTranslations("components.meetings.labels");
  return {
    status: (s: MeetingStatusValue) => t(`status.${s}`),
    rsvp: (r: MeetingRsvpValue) => t(`rsvp.${r}`),
    area: (a: MeetingAreaValue) => t(`area.${a}`),
    mode: (m: MeetingModeValue) => t(`mode.${m}`),
    warning: (w: MeetingWarning) => t(`warning.${w}`),
    sync: (s: MeetingSyncBadge) => t(`sync.${s}`),
    /** OGS-413: kiểu lặp (Không lặp / Hằng ngày / Hằng tuần / Hằng tháng). */
    repeat: (r: MeetingRepeatValue) => t(`repeat.${r}`),
  };
}

/** Màu badge đồng bộ Google. */
export const SYNC_BADGE: Readonly<Record<MeetingSyncBadge, string>> = {
  NOT_CONNECTED: "bg-slate-100 text-slate-600 ring-slate-200",
  PENDING: "bg-amber-50 text-amber-800 ring-amber-200",
  SYNCED: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  ERROR: "bg-red-50 text-red-700 ring-red-200",
  CONFLICT: "bg-orange-50 text-orange-800 ring-orange-200",
};

/** Chấm màu trên chip lịch (Đã đồng bộ không hiện chấm). */
export const SYNC_DOT: Readonly<Record<MeetingSyncBadge, string | null>> = {
  NOT_CONNECTED: "bg-slate-400",
  PENDING: "bg-amber-500",
  SYNCED: null,
  ERROR: "bg-red-600",
  CONFLICT: "bg-orange-500",
};

/** Màu nhãn trạng thái. */
export const STATUS_BADGE: Readonly<Record<MeetingStatusValue, string>> = {
  SCHEDULED: "bg-blue-50 text-blue-700 ring-blue-200",
  DONE: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  CANCELLED: "bg-slate-100 text-slate-500 ring-slate-200",
};

/** Màu nhãn RSVP. */
export const RSVP_BADGE: Readonly<Record<MeetingRsvpValue, string>> = {
  PENDING: "bg-slate-100 text-slate-600",
  ACCEPTED: "bg-emerald-50 text-emerald-700",
  TENTATIVE: "bg-amber-50 text-amber-700",
  DECLINED: "bg-red-50 text-red-700",
};

/** Nền / chữ chip cuộc họp trên lịch (tím nhạt — khác chip việc xanh lá và chip Google xanh dương). */
export const MEETING_CHIP = "bg-[#efe9fb] text-[#5b3a9c]";
