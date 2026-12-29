"use client";

import { useTranslations } from "next-intl";
import type { MeetingAreaValue, MeetingModeValue, MeetingRsvpValue, MeetingStatusValue } from "@/lib/meetings/meeting-model";
import type { MeetingWarning } from "@/lib/meetings/meeting-types";

// OGS-371 — chữ hiển thị dùng chung của cuộc họp (trạng thái, RSVP, Không gian, hình thức, cảnh báo sau khi lưu).

export function useMeetingLabels() {
  const t = useTranslations("components.meetings.labels");
  return {
    status: (s: MeetingStatusValue) => t(`status.${s}`),
    rsvp: (r: MeetingRsvpValue) => t(`rsvp.${r}`),
    area: (a: MeetingAreaValue) => t(`area.${a}`),
    mode: (m: MeetingModeValue) => t(`mode.${m}`),
    warning: (w: MeetingWarning) => t(`warning.${w}`),
  };
}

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
