"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { listMyMeetings } from "@/actions/meetings";
import { MEETINGS_CHANGED_EVENT } from "@/components/os/shell-events";
import type { Ymd } from "@/lib/calendar-time";
import { monthSpan } from "@/lib/my-work-google-model";
import { meetingsByDay, type MeetingCalendarItem, type MeetingDayItem } from "@/lib/meetings/meeting-model";

// OGS-371 — cuộc họp của người xem (chủ trì / được mời) theo TỪNG THÁNG cho lịch Công việc V3 + khối "Lịch ngày đã chọn" (cùng các tháng
// của họp Google — use-google-months.ts). Đọc lại cả khi `refreshKey` đổi (việc vừa tải lại) hoặc reload() (vừa đổi RSVP / hủy / sửa).
// Lỗi đọc → coi như không có cuộc họp (không chặn màn Công việc).

export function useMeetingMonths(months: readonly Ymd[], opts: { enabled: boolean; refreshKey: string }): {
  byDay: ReadonlyMap<Ymd, MeetingDayItem[]>;
  reload: () => void;
} {
  const [loaded, setLoaded] = useState<ReadonlyMap<Ymd, MeetingCalendarItem[]>>(new Map());
  const [generation, setGeneration] = useState(0);
  const seq = useRef(new Map<Ymd, number>());
  const counter = useRef(0);
  const monthsKey = months.join(",");

  useEffect(() => {
    if (!opts.enabled) return;
    for (const month of monthsKey.split(",").filter(Boolean)) {
      const request = ++counter.current;
      seq.current.set(month, request);
      const span = monthSpan(month);
      listMyMeetings({ from: span.start, to: span.end })
        .catch((): MeetingCalendarItem[] => [])
        .then((items) => {
          if (seq.current.get(month) !== request) return;
          setLoaded((current) => new Map(current).set(month, items));
        });
    }
  }, [opts.enabled, monthsKey, opts.refreshKey, generation]);

  const reload = useCallback(() => setGeneration((g) => g + 1), []);
  // OGS-413: vừa tạo / sửa / hủy cuộc họp ở chỗ khác (nút + Tạo nhanh…) → đọc lại.
  useEffect(() => {
    window.addEventListener(MEETINGS_CHANGED_EVENT, reload);
    return () => window.removeEventListener(MEETINGS_CHANGED_EVENT, reload);
  }, [reload]);
  const byDay = useMemo(() => {
    const list = monthsKey
      .split(",")
      .filter(Boolean)
      .flatMap((m) => loaded.get(m) ?? []);
    const all = monthsKey.split(",").filter(Boolean);
    if (all.length === 0) return new Map<Ymd, MeetingDayItem[]>();
    return meetingsByDay(list, { start: all[0], end: monthSpan(all[all.length - 1]).end });
  }, [loaded, monthsKey]);
  return { byDay, reload };
}
