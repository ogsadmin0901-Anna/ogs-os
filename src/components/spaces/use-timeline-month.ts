"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { diffDays, pctOf, type TimelineScale } from "@/lib/timeline-scale";
import {
  MONTH_PARAM,
  ZOOM_PARAM,
  busyMonthKeys,
  currentMonthKey,
  defaultTimelineMonth,
  epicSpan,
  itemSpan,
  monthEndDate,
  monthScrollAnchor,
  monthStartDate,
  parseMonthParam,
  parseZoomParam,
  rangeInScale,
  shiftMonth,
  spanIntersects,
  timelineMonthSearch,
  type DateSpan,
  type MonthKey,
  type TimelineZoom,
} from "@/lib/timeline-month";

// Trạng thái "tháng đang xem" của Timeline space: đọc từ URL (?month= / ?scale=), ghi bằng history.replaceState
// (Next đồng bộ useSearchParams, không tải lại dữ liệu; không thêm bước lịch sử cho mỗi lần bấm ‹ ›), cuộn lưới để
// tháng nằm ở mép trái vùng thời gian, và bộ lọc "Chỉ việc trong tháng".

type DateLike = Date | string | null | undefined;

export interface TimelineMonthNav {
  month: MonthKey;
  currentMonth: MonthKey;
  /** URL có ?month= (chọn tay / link chia sẻ) còn hiệu lực với goal đang xem. */
  explicit: boolean;
  zoom: TimelineZoom;
  /** [ngày 1 của tháng, ngày 1 tháng sau) — giờ máy, ổn định theo tháng. */
  range: { from: Date; to: Date };
  /** Mép trái vùng thời gian sau khi cuộn. */
  anchor: Date;
  onlyInMonth: boolean;
  /** Lần điều hướng gần nhất (chọn tháng, ‹ ›, Hôm nay): tới `month` từ `from` — cuộn lại cả khi chọn lại đúng tháng đang xem. */
  request: { tick: number; month: MonthKey; from: MonthKey };
  goTo: (month: MonthKey) => void;
  step: (delta: number) => void;
  goToday: () => void;
  setZoom: (zoom: TimelineZoom) => void;
  setOnlyInMonth: (value: boolean) => void;
}

function replaceSearch(nextSearch: string) {
  const { pathname, search, hash } = window.location;
  if (nextSearch !== search) window.history.replaceState(null, "", `${pathname}${nextSearch}${hash}`);
}

/** `focusGoal` = goal đang lọc (null = không lọc) → tháng mặc định là tháng của goal khi hôm nay nằm ngoài goal. */
export function useTimelineMonth(focusGoal: { id?: string; startDate: DateLike; endDate: DateLike } | null | undefined): TimelineMonthNav {
  const params = useSearchParams();
  const rawUrlMonth = parseMonthParam(params.get(MONTH_PARAM));
  const zoom = parseZoomParam(params.get(ZOOM_PARAM));
  const goalId = focusGoal?.id ?? null;
  const currentMonth = useMemo(() => currentMonthKey(), []);
  const fallback = defaultTimelineMonth(focusGoal, currentMonth);
  // ?month= kèm goal đang xem lúc tháng đó có hiệu lực: lúc mở trang (link chia sẻ / tải lại) hoặc lúc thanh điều hướng ghi.
  // Chọn sang goal KHÁC mà URL vẫn mang tháng đó (bộ chọn goal giữ mọi tham số khác) → tháng cũ hết hiệu lực, goal mới mở ở
  // tháng mặc định của nó. Back-Forward về đúng goal đó / bỏ lọc goal → giữ tháng trên URL.
  const [written, setWritten] = useState<{ month: MonthKey; goalId: string | null } | null>(() =>
    rawUrlMonth ? { month: rawUrlMonth, goalId } : null,
  );
  const staleMonth = rawUrlMonth !== null && goalId !== null && written?.month === rawUrlMonth && written.goalId !== goalId;
  const urlMonth = staleMonth ? null : rawUrlMonth;
  const month = urlMonth ?? fallback;
  const [request, setRequest] = useState({ tick: 0, month, from: month });
  const [onlyInMonth, setOnlyInMonth] = useState(false);

  const range = useMemo(() => ({ from: monthStartDate(month), to: monthEndDate(month) }), [month]);
  const anchor = useMemo(() => monthScrollAnchor(month, zoom, currentMonth), [month, zoom, currentMonth]);

  // Tháng cũ của goal trước → bỏ khỏi URL luôn (tải lại / chia sẻ link mở đúng tháng mặc định của goal đang xem).
  useEffect(() => {
    if (staleMonth) replaceSearch(timelineMonthSearch(window.location.search, { month: null }));
  }, [staleMonth]);

  // Chọn tháng = ghi ?month= (link chia sẻ mở đúng tháng); về đúng tháng mặc định thì bỏ hẳn tham số.
  const navigate = useCallback((next: MonthKey, keepParam: boolean) => {
    setRequest((r) => ({ tick: r.tick + 1, month: next, from: month }));
    setWritten(keepParam ? { month: next, goalId } : null);
    replaceSearch(timelineMonthSearch(window.location.search, { month: keepParam ? next : null }));
  }, [month, goalId]);
  const goTo = useCallback((next: MonthKey) => navigate(next, true), [navigate]);
  const step = useCallback((delta: number) => navigate(shiftMonth(month, delta), true), [navigate, month]);
  const goToday = useCallback(() => navigate(currentMonth, currentMonth !== fallback), [navigate, currentMonth, fallback]);
  const setZoom = useCallback((next: TimelineZoom) => {
    replaceSearch(timelineMonthSearch(window.location.search, { zoom: next }));
  }, []);

  return { month, currentMonth, explicit: urlMonth !== null, zoom, range, anchor, onlyInMonth, request, goTo, step, goToday, setZoom, setOnlyInMonth };
}

interface ScrollToMonthInput {
  nav: TimelineMonthNav;
  scale: TimelineScale;
  leftW: number;
  /** Bề rộng tối thiểu lưới — đổi (thu phóng, cột Work, khung) → cuộn lại cho tháng giữ ở mép trái. */
  minW: number;
  /** Đã đo được bề rộng khung (chưa đo → lưới chưa đúng bề rộng thật, chưa cuộn). */
  measured: boolean;
}

/**
 * Cuộn ngang (nhảy ngay, không cuộn mượt — cuộn mượt dở dang sẽ cộng dồn lệch vào lần cuộn sau) để mốc của tháng đang
 * xem nằm sát mép trái vùng thời gian (ngay sau cột Work dính trái): khi mở trang, bấm điều hướng, đổi thu phóng / bộ
 * lọc goal, đổi bề rộng khung / cột Work. Dữ liệu tải lại (router.refresh) mà thang không đổi → KHÔNG cuộn.
 * Bề rộng lưới tính từ `minW` (không đọc scrollWidth): khi bật giảm chuyển động, globals.css cho MỌI phần tử transition
 * 0.01ms → min-width mới chưa kịp áp vào layout lúc effect chạy (lưới cũng đặt transition-none cho chắc).
 */
export function useScrollToMonth(scrollRef: RefObject<HTMLDivElement | null>, input: ScrollToMonthInput) {
  const { nav, scale, leftW, minW, measured } = input;
  const handledTick = useRef(0);
  // Chỉ phụ thuộc MỐC (số), không phụ thuộc object thang → dữ liệu tải lại mà thang không đổi thì không cuộn.
  const anchorTime = nav.anchor.getTime();
  const startTime = scale.timelineStart.getTime();
  const endTime = scale.timelineEnd.getTime();
  const fromTime = nav.range.from.getTime();
  const toTime = nav.range.to.getTime();
  const { request, month } = nav;

  useEffect(() => {
    const el = scrollRef.current;
    if (!measured || !el) return;
    // Vừa bấm điều hướng mà URL (useSearchParams, cập nhật trong transition) chưa kịp đổi → đợi lần render sau.
    if (request.tick !== handledTick.current && request.month !== month && month === request.from) return;
    handledTick.current = request.tick;
    const view = { timelineStart: new Date(startTime), timelineEnd: new Date(endTime), months: [], totalDays: diffDays(new Date(startTime), new Date(endTime)) };
    if (!rangeInScale(new Date(fromTime), new Date(toTime), view)) return;
    // Lưới = max(minW, khung) (giãn ra lấp khung khi minW nhỏ hơn).
    const area = Math.max(minW, el.clientWidth) - leftW;
    el.scrollTo({ left: Math.max(0, Math.round((pctOf(new Date(anchorTime), view) / 100) * area)), behavior: "instant" });
  }, [scrollRef, measured, request, month, anchorTime, startTime, endTime, fromTime, toTime, leftW, minW]);
}

interface MonthScopeEpic {
  id: string;
  startDate: DateLike;
  endDate: DateLike;
}

interface MonthScopeItem {
  id: string;
  parentId: string | null;
  deadline: DateLike;
  sprintId: string | null;
  createdAt: DateLike;
}

interface MonthScopeInput<E extends MonthScopeEpic, I extends MonthScopeItem> {
  /** Epic / việc đã qua các bộ lọc khác (goal, tìm kiếm, người…). */
  epics: E[];
  items: I[];
  sprintById: ReadonlyMap<string, { startDate: DateLike; endDate: DateLike }>;
  /** Đang xem theo goal → việc chỉ có hạn là mốc 1 ngày, việc chưa lên lịch không có thanh. */
  plan: boolean;
  nav: Pick<TimelineMonthNav, "range" | "onlyInMonth">;
  /** Luôn giữ (vd epic / việc vừa tạo, chưa có ngày) dù không giao tháng đang xem. */
  keepIds?: ReadonlySet<string>;
}

/**
 * Bật "Chỉ việc trong tháng": chỉ giữ việc có thanh giao tháng đang xem, và epic có thanh giao tháng HOẶC còn việc con
 * giao tháng. Kèm các tháng có kế hoạch (chấm trong bộ chọn tháng) tính trên các dòng trước khi lọc theo tháng.
 */
export function useMonthScope<E extends MonthScopeEpic, I extends MonthScopeItem>(input: MonthScopeInput<E, I>) {
  const { epics, items, sprintById, plan, nav, keepIds } = input;
  const { range, onlyInMonth } = nav;
  const spans = useMemo(() => {
    const epicSpans = new Map<string, DateSpan | null>(epics.map((e) => [e.id, epicSpan(e)]));
    const itemSpans = new Map<string, DateSpan | null>(items.map((it) => [it.id, itemSpan(it, sprintById, plan)]));
    return { epicSpans, itemSpans };
  }, [epics, items, sprintById, plan]);

  const busyMonths = useMemo(
    () => busyMonthKeys([...spans.epicSpans.values(), ...spans.itemSpans.values()]),
    [spans],
  );

  const scoped = useMemo(() => {
    if (!onlyInMonth) return { epics, items };
    const inMonth = (span: DateSpan | null | undefined) => spanIntersects(span ?? null, range.from, range.to);
    const shownItems = items.filter((it) => inMonth(spans.itemSpans.get(it.id)) || !!keepIds?.has(it.id));
    const parentsInMonth = new Set(shownItems.map((it) => it.parentId).filter((id): id is string => !!id));
    const shownEpics = epics.filter((e) => parentsInMonth.has(e.id) || inMonth(spans.epicSpans.get(e.id)) || !!keepIds?.has(e.id));
    // Việc con CHƯA lên lịch (không có thanh) của epic đang hiện vẫn giữ — vd US vừa tạo dưới epic (chưa ngày / sprint)
    // không được biến mất; dòng của nó hiện gợi ý đặt lịch.
    const shownEpicIds = new Set(shownEpics.map((e) => e.id));
    const keep = (it: I) => !!keepIds?.has(it.id) || inMonth(spans.itemSpans.get(it.id)) || (!spans.itemSpans.get(it.id) && !!it.parentId && shownEpicIds.has(it.parentId));
    return { epics: shownEpics, items: items.filter(keep) };
  }, [onlyInMonth, epics, items, spans, range, keepIds]);

  return { epics: scoped.epics, items: scoped.items, busyMonths };
}

/** Tiêu đề tháng theo ngôn ngữ ("Tháng 10/2026" / EN "Oct 2026") — thay monthTitle cứng tiếng Việt trên Timeline (OGS-116). */
export function useMonthTitle(): (key: MonthKey) => string {
  const t = useTranslations("components.spaces.timelineMonth");
  return useCallback(
    (key: MonthKey) => {
      const [year, month] = key.split("-").map(Number);
      return t("thangNam", { m: month, y: year });
    },
    [t],
  );
}
