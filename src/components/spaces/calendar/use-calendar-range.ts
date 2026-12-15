"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { getCalendarRange } from "@/actions/time-blocks";
import { inRange, rangeContains, type DayRange } from "@/lib/calendar-month";
import type { CalendarRangeData, TimeBlockItem } from "@/lib/time-block-types";
import { errorMessage, placeBlock } from "./calendar-constants";
import { useTranslations } from "next-intl";

// Dữ liệu lịch của 1 người trong 1 khoảng ngày (getCalendarRange). `shown` = dữ liệu đã tải, có thể RỘNG hơn tuần
// đang xem → quay lại tuần đã nằm trong khoảng thì lọc ngay ở client. Đổi người / sang khoảng mới mới tải lại;
// phản hồi cũ bị bỏ (chỉ nhận phản hồi của yêu cầu mới nhất).

export interface ShownRange {
  range: DayRange;
  /** Lịch của ai. */
  person: string;
  data: CalendarRangeData;
}

export interface RangeRequest {
  range: DayRange;
  person: string;
}

type BlocksUpdater = (blocks: TimeBlockItem[]) => TimeBlockItem[];

function covers(shown: ShownRange, request: RangeRequest): boolean {
  return shown.person === request.person && rangeContains(shown.range, request.range);
}

export function useCalendarRange({ initial, request }: { initial: ShownRange; request: RangeRequest }) {
  const t = useTranslations("components.spaces.calendar.useCalendarRange");
  const [shown, setShown] = useState<ShownRange>(initial);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retryKey, setRetryKey] = useState(0);
  const requestRef = useRef(0);
  // reload(): tải lại tuần đang xem kể cả khi đã có dữ liệu (vd đổi hạn việc trong popup — OGS-152).
  const forceRef = useRef(false);
  const shownRef = useRef(shown);
  useEffect(() => {
    shownRef.current = shown;
  }, [shown]);

  const { from, to } = request.range;
  const { person } = request;

  // Đồng bộ dữ liệu với thứ đang xem (đổi tuần / người).
  useEffect(() => {
    const requestId = ++requestRef.current;
    const force = forceRef.current;
    forceRef.current = false;
    if (!force && covers(shownRef.current, { range: { from, to }, person })) {
      setLoading(false);
      setError(null);
      return;
    }
    setLoading(true);
    getCalendarRange({ from, to, person })
      .then((data) => {
        if (requestId !== requestRef.current) return;
        setShown({ range: { from, to }, person, data });
        setError(null);
      })
      .catch((err: unknown) => {
        if (requestId !== requestRef.current) return;
        setError(errorMessage(err, t("khongTaiDuocLich")));
      })
      .finally(() => {
        if (requestId === requestRef.current) setLoading(false);
      });
  }, [from, to, person, retryKey, t]);

  const retry = useCallback(() => setRetryKey((key) => key + 1), []);
  const reload = useCallback(() => {
    forceRef.current = true;
    setRetryKey((key) => key + 1);
  }, []);

  const updateBlocks = useCallback((update: BlocksUpdater) => {
    setShown((current) => ({ ...current, data: { ...current.data, blocks: update(current.data.blocks) } }));
  }, []);

  /** Thêm / thay 1 block từ server — bỏ khỏi dữ liệu nếu không còn thuộc người / khoảng đã tải. */
  const upsertBlock = useCallback((item: TimeBlockItem, replaceOnly?: TimeBlockItem) => {
    setShown((current) => {
      const blocks = current.data.blocks;
      // replaceOnly: chỉ thay khi block trên lưới vẫn là bản lạc quan này (chưa bị kéo tiếp).
      if (replaceOnly && !blocks.includes(replaceOnly)) return current;
      // Lịch đang xem: người đó là chủ hoặc được mời.
      const onCalendar = item.user.id === current.person || item.attendees.some((a) => a.id === current.person);
      const keep = onCalendar && inRange(placeBlock(item).day, current.range);
      const others = blocks.filter((block) => block.id !== item.id);
      return { ...current, data: { ...current.data, blocks: keep ? [...others, item] : others } };
    });
  }, []);

  const removeBlock = useCallback(
    (id: string) => updateBlocks((blocks) => blocks.filter((block) => block.id !== id)),
    [updateBlocks],
  );

  return { shown, loading, error, retry, reload, updateBlocks, upsertBlock, removeBlock };
}
