"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { scheduleRoadmapEpic } from "@/actions/product-roadmap";
import { actionErrorMessage } from "@/lib/action-error";
import type { RoadmapEpic } from "@/lib/product-roadmap-types";
import { firstDayDate, firstDayYmd, lastDayDate, lastDayYmd, monthRangeLabel, type MonthIndex } from "@/lib/roadmap-months";

// Xếp lịch epic trên dòng thời gian — LẠC QUAN: đổi ngày ngay trên máy, gọi scheduleRoadmapEpic; lỗi → trả thanh về
// chỗ cũ + toast. Ngày gửi server là ngày lịch "YYYY-MM-DD" (ngày 1 của tháng đầu → ngày cuối của tháng cuối).
// Dữ liệu mới từ server (revalidatePath) → bỏ mọi bản vá tạm. Mỗi lúc chỉ 1 lần lưu.

type SchedulePatch = Pick<RoadmapEpic, "startDate" | "endDate">;

export interface RoadmapScheduleRequest {
  epic: RoadmapEpic;
  /** null + null = bỏ lịch. */
  start: MonthIndex | null;
  end: MonthIndex | null;
  /** Câu thêm vào toast thành công (vd gợi ý kéo mép phải). */
  hint?: string;
}

export interface RoadmapSchedule {
  /** Epic sau khi áp các lần xếp lịch đang chờ server. */
  epics: RoadmapEpic[];
  busyId: string | null;
  schedule: (request: RoadmapScheduleRequest) => Promise<void>;
}

export function useRoadmapSchedule(sourceEpics: RoadmapEpic[]): RoadmapSchedule {
  const [synced, setSynced] = useState(sourceEpics);
  const [patches, setPatches] = useState<ReadonlyMap<string, SchedulePatch>>(() => new Map());
  const [busyId, setBusyId] = useState<string | null>(null);
  const busyRef = useRef(false);
  if (synced !== sourceEpics) {
    setSynced(sourceEpics);
    setPatches(new Map());
  }

  const epics = useMemo(
    () => (patches.size === 0 ? sourceEpics : sourceEpics.map((e) => (patches.has(e.id) ? { ...e, ...patches.get(e.id) } : e))),
    [sourceEpics, patches],
  );

  const schedule = useCallback(async ({ epic, start, end, hint }: RoadmapScheduleRequest) => {
    if (busyRef.current) {
      toast.info("Đang lưu lần đổi lịch trước — thử lại sau giây lát");
      return;
    }
    const clear = start === null || end === null;
    const [from, to] = clear ? [null, null] : start <= end ? [start, end] : [end, start];
    busyRef.current = true;
    const patch: SchedulePatch = from === null || to === null
      ? { startDate: null, endDate: null }
      : { startDate: firstDayDate(from), endDate: lastDayDate(to) };
    setPatches((prev) => new Map(prev).set(epic.id, patch));
    setBusyId(epic.id);
    try {
      await scheduleRoadmapEpic({
        epicId: epic.id,
        start: from === null ? null : firstDayYmd(from),
        end: to === null ? null : lastDayYmd(to),
      });
      if (from === null || to === null) toast.success(`Đã bỏ lịch "${epic.title}"`);
      else toast.success(`Đã xếp "${epic.title}" vào ${monthRangeLabel(from, to)}`, hint ? { description: hint } : undefined);
    } catch (err) {
      setPatches((prev) => {
        const next = new Map(prev);
        next.delete(epic.id);
        return next;
      });
      toast.error(actionErrorMessage(err, "Không lưu được lịch epic"), { description: "Epic đã về lịch cũ." });
    } finally {
      busyRef.current = false;
      setBusyId(null);
    }
  }, []);

  return { epics, busyId, schedule };
}
