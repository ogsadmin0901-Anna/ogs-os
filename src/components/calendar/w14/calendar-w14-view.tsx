"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { disconnectGoogleCalendar, getCalendarW14, getGoogleCalendarEvents } from "@/actions/calendar-w14";
import { actionErrorMessage } from "@/lib/action-error";
import { allWorkItemHref } from "@/lib/all-work/all-work-model";
import { REMOVED_CALENDAR_VIEWS, parseCalendarView } from "@/lib/app-shell/v63-frame-model";
import type { Ymd } from "@/lib/calendar-time";
import type { MyWorkEntry, MyWorkScope } from "@/lib/my-work-types";
import { MY_WORK_MOBILE_QUERY } from "@/lib/my-work-mobile-model";
import {
  CALENDAR_W14_MAX_DAYS,
  assignPersonColors,
  buildEntries,
  hideBotEntries,
  hideBotPeople,
  filterEntries,
  initialWeek,
  legendPeople,
  monthKeyOf,
  monthRange,
  rangeError,
  w14QuickCreateDates,
  type CalendarW14Data,
  type CalendarW14Entry,
  type DayRange,
} from "@/lib/calendar-w14/calendar-w14-model";
import { ScreenError, ScreenLoading } from "@/components/screen-state";
import { useMediaQuery } from "@/components/spaces/calendar/calendar-hooks";
import { QuickCreateDialog } from "@/components/quick-create/quick-create-button";
import { QuickAddSheet } from "@/components/my-tasks/my-task-quick-create";
import { TaskCreateStudio } from "@/components/create-studio/task-create-studio";
import { MyTaskDrawer } from "@/components/my-tasks/my-task-drawer";
import { MyTaskMobileDetail } from "@/components/my-tasks/my-task-mobile-detail";
import type { CompleteTaskHandlers } from "@/components/complete-task/use-complete-task";
import { BTN_OUTLINE, BTN_PRIMARY } from "@/components/spaces/calendar/calendar-modal";
import { useGoogleConnect } from "@/components/calendar/use-google-connect";
import { GoogleCard, type GoogleCardState } from "./google-card";
import { CalendarFilterBar, CalendarLegend } from "./calendar-filter-bar";
import { PersonColorsProvider } from "./calendar-entry";
import { MonthTab } from "./month-tab";
import { WeekTab } from "./week-tab";
import { NoResults } from "./no-results";
import { EventFormDialog } from "./event-form-dialog";
import { MeetingDetailDialog } from "@/components/meetings/meeting-detail-dialog";
import { useOnParentClosed } from "@/components/parent-close/parent-close-store";
import { MEETINGS_CHANGED_EVENT } from "@/components/os/shell-events";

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
// OGS-294: màn này là tab "Lịch" của trang Công việc — chỉ còn Tháng · Tuần (bỏ Board — đã có Dự án > Bảng; bỏ Việc của OGS-280 — trùng
// Việc của tôi), chiếm hết chiều ngang (không có cột bên). Link cũ ?view=board|items mở Tháng và tự bỏ ?view khỏi URL (giữ ?date).

const MOBILE_DETAIL_QUERY = MY_WORK_MOBILE_QUERY;
const NOW_TICK_MS = 60_000;

type Tab = "calendar" | "week";
type LoadState = { status: "ready" } | { status: "loading" } | { status: "error"; message: string };

export interface CalendarW14Props {
  initialData: CalendarW14Data | null;
  initialError: string | null;
  initialRange: DayRange;
  /** Kết nối Google của người xem lúc tải trang (email null = chưa kết nối). */
  google: { configured: boolean; email: string | null };
  /** CEO / Admin — thấy dòng kỹ thuật "máy chủ chưa bật Google". */
  canSeeGoogleSetup: boolean;
  today: Ymd;
}

function tabOf(raw: string | null): Tab {
  return parseCalendarView(raw) === "week" ? "week" : "calendar";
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
  today,
}: CalendarW14Props) {
  const t = useTranslations("components.calendar.w14.view");
  const tFilter = useTranslations("components.calendar.w14.filter");
  const router = useRouter();
  const params = useSearchParams();
  const tab = tabOf(params.get("view"));
  // OGS-294: link cũ của tab Board / Việc (đã bỏ) → URL về tab Lịch (Tháng), giữ ?date và tham số khác. Không gọi lại máy chủ.
  const rawView = params.get("view");
  useEffect(() => {
    if (!rawView || !(REMOVED_CALENDAR_VIEWS as readonly string[]).includes(rawView)) return;
    const url = new URL(window.location.href);
    url.searchParams.delete("view");
    window.history.replaceState(null, "", `${url.pathname}${url.search}`);
  }, [rawView]);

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
  // OGS-413: vừa tạo / sửa / hủy cuộc họp (nút + Tạo nhanh…) → tải lại để cuộc họp hiện ngay.
  useEffect(() => {
    window.addEventListener(MEETINGS_CHANGED_EVENT, reloadCurrent);
    return () => window.removeEventListener(MEETINGS_CHANGED_EVENT, reloadCurrent);
  }, [reloadCurrent]);

  // ---------- Google ----------
  const [google, setGoogle] = useState<GoogleCardState>(() => initialGoogle(initialGoogleStatus));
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

  // Kết nối Google (cửa sổ nhỏ — use-google-connect.ts, dùng chung với trang Công việc V3).
  const { connecting, connect } = useGoogleConnect({
    failText: t("chuaKetNoiDuoc"),
    onConnected: (email) => {
      toast.success(t("daKetNoiGoogle", { email }));
      if (validRange) void loadGoogle(validRange, email);
      else setGoogle({ status: "loading", email });
    },
    // Đóng cửa sổ mà không có tin báo → hỏi lại máy chủ qua lần đọc sự kiện (chưa kết nối → disconnected).
    onPopupClosed: () => {
      if (validRange) {
        void getGoogleCalendarEvents(validRange)
          .then((next) => setGoogle(next))
          .catch(() => undefined);
      }
    },
  });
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
  // Bot (vai Agent): ẩn ở Tháng / Tuần / chú thích, trừ bot đang chọn ở ô PIC.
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

  // ---------- Chi tiết việc / form ----------
  const isMobileDetail = useMediaQuery(MOBILE_DETAIL_QUERY, false);
  const [opened, setOpened] = useState<MyWorkEntry | null>(null);
  const [eventForm, setEventForm] = useState<{ eventId: string | null } | null>(null);
  /** OGS-371: cuộc họp đang mở chi tiết. */
  const [meetingId, setMeetingId] = useState<string | null>(null);
  const [creatingTask, setCreatingTask] = useState(false);
  /** OGS-350: form Tạo việc mở từ ô ngày (tab Tháng) — Ngày làm = ngày này. */
  const [createDay, setCreateDay] = useState<Ymd | null>(null);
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
      // OGS-371: cuộc họp → chi tiết cuộc họp (RSVP, sửa / hủy của người chủ trì) thay cho form sự kiện.
      if (eventById.get(entry.id)?.meeting) setMeetingId(entry.id);
      else if (eventById.has(entry.id)) setEventForm({ eventId: entry.id });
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
        <MonthTab range={filter.range} today={today} entries={calendarShown} onOpen={openEntry} onCreateDay={setCreateDay} />
      </>
    );
  } else {
    body = <WeekTab weekStart={weekStart} range={filter.range} entries={calendarShown} onWeek={setWeekStart} onOpen={openEntry} />;
  }
  const editingEvent = eventForm?.eventId ? (eventById.get(eventForm.eventId) ?? null) : null;
  return (
    <PersonColorsProvider value={colors}>
      <div className="min-w-0 space-y-3" data-calendar-w14={tab}>
        {/* GoogleCard có thể không vẽ gì (máy chủ chưa bật Google, người xem không phải CEO / Admin) → khung rỗng ẩn, không thừa khoảng. */}
        <div className="empty:hidden" data-calendar-google-wrap>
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
        <div data-calendar-filter-wrap>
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
          {data && <CalendarLegend people={legend} pic={pic} colors={colors} className="max-[760px]:order-last" />}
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
        {meetingId && <MeetingDetailDialog key={meetingId} meetingId={meetingId} onClose={() => setMeetingId(null)} onChanged={reloadCurrent} />}
        {createDay && (
          // OGS-350: W14 xếp việc theo Hạn → điền sẵn cả Hạn = ngày đó để lưu xong việc hiện ngay trong ô (w14QuickCreateDates).
          // OGS-369: form Tạo việc chung (Ngày làm = ngày đang chọn); cờ createStudio.task tắt → form gọn cũ.
          <TaskCreateStudio
            context={{ source: "calendar", startDate: w14QuickCreateDates(createDay).workDate, deadline: w14QuickCreateDates(createDay).defaultDate }}
            onClose={() => setCreateDay(null)}
            onCreated={reloadCurrent}
            legacy={() => (
              <QuickAddSheet
                mobile={isMobileDetail}
                hint={{ groupKey: null, spaceId: null, selectedKey: null }}
                {...w14QuickCreateDates(createDay)}
                onClose={() => setCreateDay(null)}
                onCreated={reloadCurrent}
              />
            )}
          />
        )}
        {creatingTask && (
          <QuickCreateDialog
            source="calendar"
            notify
            onClose={() => setCreatingTask(false)}
            onCreated={() => {
              setCreatingTask(false);
              reloadCurrent();
            }}
            onCreatedBatch={reloadCurrent}
          />
        )}
      </div>
    </PersonColorsProvider>
  );
}
