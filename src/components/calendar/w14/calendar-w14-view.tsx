"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import type { WorkItemStatus } from "@prisma/client";
import { disconnectGoogleCalendar, getCalendarW14, getGoogleCalendarEvents } from "@/actions/calendar-w14";
import { setCalendarTaskStatus } from "@/actions/calendar-tasks";
import { actionErrorMessage } from "@/lib/action-error";
import { allWorkItemHref } from "@/lib/all-work/all-work-model";
import { parseCalendarView } from "@/lib/app-shell/v63-frame-model";
import { GOOGLE_CONNECT_MESSAGE } from "@/lib/google/connect-page";
import type { Ymd } from "@/lib/calendar-time";
import type { MyWorkEntry, MyWorkScope } from "@/lib/my-work-types";
import { MY_WORK_MOBILE_QUERY } from "@/lib/my-work-mobile-model";
import { cn } from "@/lib/utils";
import {
  CALENDAR_W14_MAX_DAYS,
  assignPersonColors,
  buildEntries,
  formatCalendarDay,
  hideBotEntries,
  hideBotPeople,
  filterEntries,
  filterTasks,
  initialWeek,
  legendPeople,
  monthKeyOf,
  monthRange,
  rangeError,
  taskKeyOf,
  type CalendarW14Data,
  type CalendarW14Entry,
  type DayRange,
} from "@/lib/calendar-w14/calendar-w14-model";
import { ScreenError, ScreenLoading } from "@/components/screen-state";
import { useMediaQuery } from "@/components/spaces/calendar/calendar-hooks";
import { BlockedReasonDialog } from "@/components/spaces/task-fields/blocked-reason-dialog";
import { QuickCreateDialog } from "@/components/quick-create/quick-create-button";
import { MyTaskDrawer } from "@/components/my-tasks/my-task-drawer";
import { MyTaskMobileDetail } from "@/components/my-tasks/my-task-mobile-detail";
import { PlanTaskList } from "@/components/my-tasks/my-work-spaces";
import type { CompleteTaskHandlers } from "@/components/complete-task/use-complete-task";
import { BTN_OUTLINE, BTN_PRIMARY } from "@/components/spaces/calendar/calendar-modal";
import { useAppLocale } from "@/components/i18n/use-format";
import { GoogleCard, type GoogleCardState } from "./google-card";
import { CalendarFilterBar, CalendarLegend } from "./calendar-filter-bar";
import { PersonColorsProvider } from "./calendar-entry";
import { MonthTab } from "./month-tab";
import { WeekTab } from "./week-tab";
import { BoardTab } from "./board-tab";
import { NoResults } from "./no-results";
import { CalendarItemsMobile } from "./calendar-items-mobile";
import { EventFormDialog } from "./event-form-dialog";
import { offerParentClose, useOnParentClosed } from "@/components/parent-close/parent-close-store";

// OGS-208 — trang Lịch V6.3 (W14), client: thẻ Google Calendar · thanh lọc (Tháng · Từ · Đến · PIC) · chú thích màu · nội dung 4 tab
// (Tháng · Tuần · Board · Việc — tab đang xem đọc từ ?view=, đổi tab không tải lại trang nên bộ lọc giữ nguyên) · nút "+ Sự kiện" (form W30)
// và "+ Việc" (form Tạo việc đang có) cuối trang. Bộ lọc chỉ sống trong trang: rời trang rồi quay lại → về mặc định.
// Dữ liệu OS: getCalendarW14 (cùng bản ghi màn Công việc); Google: getGoogleCalendarEvents (chỉ đọc, lịch của chính mình). Đổi trạng thái
// trên Board: setCalendarTaskStatus (máy chủ kiểm quyền sửa) — bị từ chối thì thẻ về cột cũ + báo lỗi.
// OGS-229 (điện thoại gọn): Google 1 dòng (dòng "máy chủ chưa bật" chỉ CEO / Admin) · hàng lọc Năm · Tháng · PIC · Tuỳ chọn (Từ / Đến) — tháng
// đang xem ghi lên URL (?date=YYYY-MM-01, như ?date cũ) · màu cấp theo danh sách PIC (assignPersonColors) · bot ẩn ở Tháng / Tuần / chú thích
// trừ khi PIC chọn bot · điện thoại: chú thích nằm dưới lưới.
// OGS-239: mở mặc định phạm vi "Của tôi" (cùng luật Việc của tôi); ô phạm vi Của tôi / Team / Toàn công ty (khi có hơn 1 phạm vi) tải lại từ
// máy chủ. Đổi trạng thái việc con cuối cùng trên Board → hỏi "Đóng luôn việc cha?" (việc cha không tự đóng).
// OGS-280: tab Việc trên điện thoại (≤ 900px — cùng ngưỡng Việc của tôi OGS-278) dùng kiểu 1 dòng của Việc của tôi (CalendarItemsMobile):
// ẩn khối Google, hàng lọc, chú thích màu — Phạm vi / Năm / Tháng / PIC vào tấm Lọc (vẫn là state chung của 4 tab, tháng vẫn ghi ?date=).
// Ẩn / hiện bằng CSS (không nháy bố cục khi tải trang). Tháng / Tuần / Board và cả 4 tab trên máy tính giữ nguyên.

const MOBILE_DETAIL_QUERY = MY_WORK_MOBILE_QUERY;
const POPUP_FEATURES = "popup,width=520,height=680";
const POPUP_POLL_MS = 600;
const NOW_TICK_MS = 60_000;

type Tab = "calendar" | "week" | "board" | "items";
type LoadState = { status: "ready" } | { status: "loading" } | { status: "error"; message: string };

export interface CalendarW14Props {
  initialData: CalendarW14Data | null;
  initialError: string | null;
  initialRange: DayRange;
  /** Kết nối Google của người xem lúc tải trang (email null = chưa kết nối). */
  google: { configured: boolean; email: string | null };
  /** CEO / Admin — thấy dòng kỹ thuật "máy chủ chưa bật Google". */
  canSeeGoogleSetup: boolean;
  /** CEO / Quản trị / Manager — chip "Chờ tôi duyệt" ở tab Việc trên điện thoại (OGS-280). */
  canApprove?: boolean;
  today: Ymd;
}

function tabOf(raw: string | null): Tab {
  const view = parseCalendarView(raw);
  return view === "week" || view === "board" || view === "items" ? view : "calendar";
}

function initialGoogle(google: CalendarW14Props["google"]): GoogleCardState {
  if (!google.configured) return { status: "not-configured" };
  if (!google.email) return { status: "disconnected" };
  return { status: "loading", email: google.email };
}

const sameRange = (a: DayRange, b: DayRange) => a.from === b.from && a.to === b.to;

export function CalendarW14View({
  initialData,
  initialError,
  initialRange,
  google: initialGoogleStatus,
  canSeeGoogleSetup,
  canApprove = false,
  today,
}: CalendarW14Props) {
  const t = useTranslations("components.calendar.w14.view");
  const tFilter = useTranslations("components.calendar.w14.filter");
  const tBoard = useTranslations("components.calendar.w14.board");
  const locale = useAppLocale();
  const router = useRouter();
  const params = useSearchParams();
  const tab = tabOf(params.get("view"));

  // ---------- Bộ lọc ----------
  const [range, setRange] = useState<DayRange>(initialRange);
  const month = monthKeyOf(range.from);
  const customRange = !sameRange(monthRange(range.from), range);
  const [pic, setPic] = useState<string | null>(null);
  const [weekStart, setWeekStart] = useState<Ymd>(() => initialWeek(initialRange, today));
  const error = rangeError(range);
  const rangeMessage =
    error === "order" ? tFilter("loiThuTu") : error === "tooLong" ? tFilter("loiQuaDai", { days: CALENDAR_W14_MAX_DAYS }) : error ? tFilter("loiNgay") : null;
  const validRange = error === null ? range : null;

  const pickMonth = (value: string) => {
    const next = monthRange(`${value}-01`);
    setRange(next);
    setWeekStart(initialWeek(next, today));
    // Tháng đang xem lên URL (?date= — trang mở lại đúng tháng, thanh tab giữ ?date khi đổi tab). Không gọi lại máy chủ.
    const url = new URL(window.location.href);
    url.searchParams.set("date", next.from);
    window.history.replaceState(null, "", `${url.pathname}${url.search}`);
  };
  const editRange = (next: DayRange) => {
    setRange(next);
    if (rangeError(next) === null) setWeekStart(initialWeek(next, today));
  };

  // ---------- Dữ liệu OS ----------
  const [data, setData] = useState<CalendarW14Data | null>(initialData);
  const [load, setLoad] = useState<LoadState>(initialError ? { status: "error", message: initialError } : { status: "ready" });
  // Phạm vi đang chọn (OGS-239 — mặc định Của tôi); máy chủ trả phạm vi thật đã áp (không được phép → Của tôi).
  const [scope, setScope] = useState<MyWorkScope>(initialData?.scope ?? "mine");
  const requestRef = useRef(0);
  const reload = useCallback(
    async (target: DayRange, nextScope: MyWorkScope) => {
      const id = ++requestRef.current;
      setLoad({ status: "loading" });
      try {
        const next = await getCalendarW14({ ...target, scope: nextScope });
        if (id !== requestRef.current) return;
        setData(next);
        setLoad({ status: "ready" });
      } catch (err) {
        if (id !== requestRef.current) return;
        setLoad({ status: "error", message: actionErrorMessage(err, t("khongTaiDuoc")) });
      }
    },
    [t],
  );
  const dataRange = data ? { from: data.from, to: data.to } : null;
  useEffect(() => {
    if (!validRange) return;
    if (dataRange && sameRange(dataRange, validRange)) return;
    void reload(validRange, scope);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- chỉ tải lại khi khoảng hợp lệ đổi
  }, [validRange?.from, validRange?.to]);
  const reloadCurrent = useCallback(() => {
    if (validRange) void reload(validRange, scope);
  }, [reload, validRange, scope]);
  const changeScope = useCallback(
    (next: MyWorkScope) => {
      setScope(next);
      setPic(null);
      if (validRange) void reload(validRange, next);
    },
    [reload, validRange],
  );
  // OGS-239: người vừa bấm Có ở hộp "Đóng luôn việc cha?" → tải lại (việc cha đổi trạng thái).
  useOnParentClosed(reloadCurrent);

  // ---------- Google ----------
  const [google, setGoogle] = useState<GoogleCardState>(() => initialGoogle(initialGoogleStatus));
  const [connecting, setConnecting] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const googleRequest = useRef(0);
  const googleEmail = google.status === "ok" || google.status === "loading" || google.status === "error" ? google.email : null;
  const loadGoogle = useCallback(
    async (target: DayRange, email: string) => {
      const id = ++googleRequest.current;
      setGoogle({ status: "loading", email });
      try {
        const next = await getGoogleCalendarEvents(target);
        if (id === googleRequest.current) setGoogle(next);
      } catch (err) {
        if (id === googleRequest.current) setGoogle({ status: "error", email, message: actionErrorMessage(err, t("loiGoogle")) });
      }
    },
    [t],
  );
  useEffect(() => {
    if (validRange && googleEmail) void loadGoogle(validRange, googleEmail);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- đọc lại khi khoảng hợp lệ / tài khoản đổi
  }, [validRange?.from, validRange?.to, googleEmail]);

  const pollRef = useRef<number | null>(null);
  const stopPolling = useCallback(() => {
    if (pollRef.current !== null) window.clearInterval(pollRef.current);
    pollRef.current = null;
  }, []);
  const afterConnect = useCallback(
    (email: string | null) => {
      setConnecting(false);
      if (email) {
        toast.success(t("daKetNoiGoogle", { email }));
        if (validRange) void loadGoogle(validRange, email);
        else setGoogle({ status: "loading", email });
      }
    },
    [loadGoogle, t, validRange],
  );
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      const msg = event.data as { type?: unknown; ok?: unknown; email?: unknown; error?: unknown } | null;
      if (msg?.type !== GOOGLE_CONNECT_MESSAGE) return;
      stopPolling();
      if (msg.ok === true && typeof msg.email === "string") afterConnect(msg.email);
      else {
        setConnecting(false);
        toast.error(typeof msg.error === "string" ? msg.error : t("chuaKetNoiDuoc"));
      }
    };
    window.addEventListener("message", onMessage);
    return () => {
      window.removeEventListener("message", onMessage);
      stopPolling();
    };
  }, [afterConnect, stopPolling, t]);
  const connect = () => {
    const returnTo = `${window.location.pathname}${window.location.search}`;
    const url = `/api/google/connect?returnTo=${encodeURIComponent(returnTo)}`;
    const popup = window.open(url, "arena-google-connect", POPUP_FEATURES);
    if (!popup) {
      // Popup bị chặn → mở cả trang; xong quay lại trang Lịch.
      window.location.assign(url);
      return;
    }
    setConnecting(true);
    stopPolling();
    pollRef.current = window.setInterval(() => {
      if (!popup.closed) return;
      stopPolling();
      // Đóng popup mà không có postMessage → hỏi lại máy chủ qua lần đọc sự kiện (chưa kết nối → disconnected).
      setConnecting(false);
      if (validRange) {
        void getGoogleCalendarEvents(validRange)
          .then((next) => setGoogle(next))
          .catch(() => undefined);
      }
    }, POPUP_POLL_MS);
  };
  const disconnect = async () => {
    setDisconnecting(true);
    try {
      const result = await disconnectGoogleCalendar();
      googleRequest.current++;
      setGoogle(result.configured ? { status: "disconnected" } : { status: "not-configured" });
      toast.success(t("daNgatGoogle"));
    } catch (err) {
      toast.error(actionErrorMessage(err, t("khongNgatDuoc")));
    } finally {
      setDisconnecting(false);
    }
  };

  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), NOW_TICK_MS);
    return () => window.clearInterval(id);
  }, []);

  // ---------- Mục lịch ----------
  const entries = useMemo(() => (data ? buildEntries(data, google.status === "ok" ? google.events : []) : []), [data, google]);
  const filter = useMemo(() => ({ range: validRange ?? range, pic }), [validRange, range, pic]);
  const shown = useMemo(() => filterEntries(entries, filter), [entries, filter]);
  const tasks = useMemo(() => (data ? filterTasks(data.tasks, filter) : []), [data, filter]);
  // Bot (vai Agent): ẩn ở Tháng / Tuần / chú thích, trừ bot đang chọn ở ô PIC (Board / Việc vẫn hiện việc của bot).
  const botIds = useMemo(() => new Set(data?.botIds ?? []), [data]);
  const calendarShown = useMemo(() => hideBotEntries(shown, botIds, pic), [shown, botIds, pic]);
  const legend = useMemo(
    () => (data ? hideBotPeople(legendPeople(entries, data.people, filter.range, pic), botIds, pic) : []),
    [data, entries, filter.range, pic, botIds],
  );
  // Màu theo danh sách PIC (không theo người đang hiện) → đổi tháng không đổi màu; người có mục ngoài danh sách nhận màu dãy riêng.
  const colors = useMemo(() => {
    const people = data?.people ?? [];
    const known = new Set(people.map((p) => p.id));
    const extra = entries.flatMap((e) => (e.source === "os" && e.pic && !known.has(e.pic.id) ? [e.pic.id] : []));
    return assignPersonColors(
      people.map((p) => ({ ...p, isBot: p.isBot || botIds.has(p.id) })),
      extra,
    );
  }, [data, entries, botIds]);
  const taskByEntryKey = useMemo(() => {
    const map = new Map<string, MyWorkEntry>();
    for (const task of data?.tasks ?? []) map.set(`${task.kind === "item" ? "task" : "subtask"}:${task.id}`, task);
    return map;
  }, [data]);
  const eventById = useMemo(() => new Map((data?.events ?? []).map((e) => [e.id, e])), [data]);
  const editableKeys = useMemo(() => new Set(data?.editableKeys ?? []), [data]);

  // ---------- Chi tiết việc / form ----------
  const isMobileDetail = useMediaQuery(MOBILE_DETAIL_QUERY, false);
  const [opened, setOpened] = useState<MyWorkEntry | null>(null);
  const [eventForm, setEventForm] = useState<{ eventId: string | null } | null>(null);
  const [creatingTask, setCreatingTask] = useState(false);
  const openTask = useCallback(
    (task: MyWorkEntry) => {
      if (data?.readOnlyOpen) {
        router.push(allWorkItemHref(task.workItemId));
        return;
      }
      setOpened(task);
    },
    [data?.readOnlyOpen, router],
  );
  const openEntry = useCallback(
    (entry: CalendarW14Entry) => {
      if (entry.source === "google") return;
      if (entry.kind === "task" || entry.kind === "subtask") {
        const task = taskByEntryKey.get(entry.key);
        if (task) openTask(task);
        return;
      }
      if (eventById.has(entry.id)) setEventForm({ eventId: entry.id });
    },
    [eventById, openTask, taskByEntryKey],
  );
  const complete = useCallback(
    (entry: MyWorkEntry): CompleteTaskHandlers => ({
      onCompleted: () => reloadCurrent(),
      onUndone: () => reloadCurrent(),
      onEvidence: () => openTask(entry),
    }),
    [openTask, reloadCurrent],
  );

  // ---------- Board: đổi trạng thái ----------
  const [override, setOverride] = useState<Map<string, WorkItemStatus>>(new Map());
  const [pending, setPending] = useState<Set<string>>(new Set());
  const [askBlocked, setAskBlocked] = useState<MyWorkEntry | null>(null);
  const writeStatus = useCallback(
    async (task: MyWorkEntry, status: WorkItemStatus, blockedReason?: string) => {
      const key = taskKeyOf(task);
      setOverride((cur) => new Map(cur).set(key, status));
      setPending((cur) => new Set(cur).add(key));
      try {
        const saved = await setCalendarTaskStatus({ task: { kind: task.kind, id: task.id }, status, blockedReason });
        // Máy chủ đã nhận → ghi trạng thái mới vào dữ liệu đang có (tải lại lỗi mạng thì thẻ vẫn đúng cột), rồi tải lại.
        setData((cur) => cur && { ...cur, tasks: cur.tasks.map((t) => (taskKeyOf(t) === key ? { ...t, status } : t)) });
        offerParentClose(saved.parentReadyToClose);
        if (validRange) await reload(validRange, scope);
      } catch (err) {
        toast.error(actionErrorMessage(err, tBoard("khongDoiDuoc")));
      } finally {
        // Thành công: dữ liệu mới đã có trạng thái mới; lỗi: bỏ đổi tại chỗ → thẻ về cột cũ.
        setOverride((cur) => {
          const next = new Map(cur);
          next.delete(key);
          return next;
        });
        setPending((cur) => {
          const next = new Set(cur);
          next.delete(key);
          return next;
        });
      }
    },
    [reload, tBoard, validRange, scope],
  );
  const changeStatus = useCallback(
    (task: MyWorkEntry, status: WorkItemStatus) => {
      // Việc sang Tạm hoãn cần lý do (luật trạng thái hiện có) — hỏi trước khi gửi.
      if (status === "BLOCKED" && task.kind === "item") {
        setAskBlocked(task);
        return;
      }
      void writeStatus(task, status);
    },
    [writeStatus],
  );

  // ---------- Hiển thị ----------
  let body: ReactNode;
  if (!data) {
    body =
      load.status === "error" ? (
        <ScreenError title={t("khongTaiDuoc")} message={load.message} onRetry={reloadCurrent} />
      ) : (
        <ScreenLoading variant="page" label={t("dangTai")} />
      );
  } else if (tab === "calendar") {
    body = (
      <>
        {/* OGS-290: điện thoại (≤ 900px) bỏ khung báo trống — lưới lịch trống tự nói đủ. Máy tính giữ như cũ. */}
        {calendarShown.length === 0 && (
          <div className="max-[900px]:hidden">
            <NoResults />
          </div>
        )}
        <MonthTab range={filter.range} today={today} entries={calendarShown} onOpen={openEntry} />
      </>
    );
  } else if (tab === "week") {
    body = <WeekTab weekStart={weekStart} range={filter.range} entries={calendarShown} onWeek={setWeekStart} onOpen={openEntry} />;
  } else if (tab === "board") {
    body = <BoardTab tasks={tasks} override={override} editableKeys={editableKeys} pendingKeys={pending} onOpen={openTask} onStatus={changeStatus} />;
  } else {
    body = (
      <>
        {/* Máy tính (> 900px): danh sách như cũ. */}
        <div className="max-[900px]:hidden">
          {tasks.length === 0 ? (
            <NoResults />
          ) : (
            <div className="overflow-hidden rounded-xl border border-slate-200 bg-white" data-calendar-items>
              <PlanTaskList
                entries={tasks}
                today={today}
                now={new Date(now)}
                shownDay={today}
                showAssignee
                activeKey={opened ? `${opened.kind}:${opened.id}` : null}
                onOpen={openTask}
                complete={complete}
                formatDay={(day) => formatCalendarDay(day, locale)}
              />
            </div>
          )}
        </div>
        {/* Điện thoại (≤ 900px — OGS-280): chip + tìm + Lọc, danh sách 1 dòng. */}
        <div className="min-[901px]:hidden">
          <CalendarItemsMobile
            tasks={tasks}
            loading={load.status === "loading"}
            today={today}
            now={new Date(now)}
            canApprove={canApprove}
            active={isMobileDetail}
            month={month}
            range={range}
            onMonth={pickMonth}
            pic={pic}
            people={data.people}
            onPic={setPic}
            scopes={data.scopes ?? ["mine"]}
            scope={scope}
            onScope={changeScope}
            onOpen={openTask}
            complete={complete}
          />
        </div>
      </>
    );
  }
  /** OGS-280: tab Việc trên điện thoại — khối Google, hàng lọc, chú thích màu ẩn (lọc nằm trong tấm Lọc). */
  const hideOnItemsMobile = tab === "items" ? "max-[900px]:hidden" : undefined;

  const editingEvent = eventForm?.eventId ? (eventById.get(eventForm.eventId) ?? null) : null;
  return (
    <PersonColorsProvider value={colors}>
      <div className="min-w-0 space-y-3" data-calendar-w14={tab}>
        {/* GoogleCard có thể không vẽ gì (máy chủ chưa bật Google, người xem không phải CEO / Admin) → khung rỗng ẩn, không thừa khoảng. */}
        <div className={cn("empty:hidden", hideOnItemsMobile)} data-calendar-google-wrap>
          <GoogleCard
            state={google}
            now={now}
            canSeeSetup={canSeeGoogleSetup}
            connecting={connecting}
            disconnecting={disconnecting}
            onConnect={connect}
            onDisconnect={() => void disconnect()}
            onRetry={() => googleEmail && validRange && void loadGoogle(validRange, googleEmail)}
          />
        </div>
        <div className={hideOnItemsMobile} data-calendar-filter-wrap>
          <CalendarFilterBar
            month={month}
            customRange={customRange}
            range={range}
            pic={pic}
            people={data?.people ?? []}
            rangeMessage={rangeMessage}
            loading={load.status === "loading" && data !== null}
            today={today}
            onMonth={pickMonth}
            onRange={editRange}
            onPic={setPic}
            scopes={data?.scopes ?? ["mine"]}
            scope={scope}
            onScope={changeScope}
          />
        </div>
        {/* Máy tính: chú thích trên lưới (như cũ); điện thoại (≤ 760px): dưới lưới. */}
        <div className="flex min-w-0 flex-col gap-3">
          {data && <CalendarLegend people={legend} pic={pic} colors={colors} className={cn("max-[760px]:order-last", hideOnItemsMobile)} />}
          {data && load.status === "error" && (
            <p role="alert" className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[13px] text-amber-800">
              {load.message}{" "}
              <button type="button" onClick={reloadCurrent} className="font-semibold underline-offset-2 hover:underline">
                {t("thuLai")}
              </button>
            </p>
          )}
          {data?.capped && <p className="text-[12px] text-amber-700">{t("vuotTran")}</p>}
          <div className="min-w-0 space-y-3">{body}</div>
        </div>
        <div className="flex flex-wrap justify-end gap-2 border-t border-slate-200 pt-3" data-calendar-actions>
          <button type="button" className={BTN_OUTLINE} onClick={() => setEventForm({ eventId: null })} aria-haspopup="dialog" disabled={!data} data-add-event>
            <Plus size={15} aria-hidden />
            {t("themSuKien")}
          </button>
          <button type="button" className={BTN_PRIMARY} onClick={() => setCreatingTask(true)} aria-haspopup="dialog" data-add-task>
            <Plus size={15} aria-hidden />
            {t("themViec")}
          </button>
        </div>

        {opened &&
          (isMobileDetail ? (
            <MyTaskMobileDetail
              key={`${opened.kind}-${opened.id}`}
              entry={opened}
              today={today}
              onClose={() => setOpened(null)}
              onChanged={() => reloadCurrent()}
              onDueChanged={reloadCurrent}
              complete={complete}
            />
          ) : (
            <MyTaskDrawer entry={opened} today={today} onClose={() => setOpened(null)} onChanged={() => reloadCurrent()} onDueChanged={reloadCurrent} complete={complete} />
          ))}
        {eventForm && data && (
          <EventFormDialog
            key={eventForm.eventId ?? "new"}
            event={editingEvent}
            defaultDate={validRange && today >= validRange.from && today <= validRange.to ? today : (validRange?.from ?? today)}
            me={data.me}
            people={data.attendeeOptions}
            onClose={() => setEventForm(null)}
            onSaved={reloadCurrent}
          />
        )}
        {creatingTask && (
          <QuickCreateDialog
            onClose={() => setCreatingTask(false)}
            onCreated={() => {
              setCreatingTask(false);
              reloadCurrent();
            }}
          />
        )}
        <BlockedReasonDialog
          open={askBlocked !== null}
          onCancel={() => setAskBlocked(null)}
          onConfirm={(reason) => {
            const task = askBlocked;
            setAskBlocked(null);
            if (task) void writeStatus(task, "BLOCKED", reason);
          }}
        />
      </div>
    </PersonColorsProvider>
  );
}
