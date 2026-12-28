import { Suspense, type ReactNode } from "react";
import { redirect } from "next/navigation";
import { CalendarX2 } from "lucide-react";
import { auth } from "@/lib/auth";
import { requireAuth } from "@/lib/require-auth";
import { myWorkScopes } from "@/lib/my-work-scope";
import { loadTaskPlanData } from "@/lib/tasks/task-plan";
import type { MyWorkScope } from "@/lib/my-work-types";
import { DEFAULT_PLAN_FILTERS, hasPlanState, planLoadOf, planStateFromParams } from "@/lib/my-work-plan-model";
import { getCalendarContext, getCalendarRange } from "@/actions/time-blocks";
import { getWorkWeek } from "@/actions/work-week";
import { actionErrorMessage } from "@/lib/action-error";
import { calendarWeekStart, vnToday } from "@/lib/calendar-time";
import { weekRange } from "@/lib/calendar-month";
import { PersonalCalendar } from "@/components/spaces/calendar/personal-calendar";
import { parseCalendarParams, type CalendarSearchParams } from "@/components/spaces/calendar/calendar-url";
import { CalendarViewTabs, type CalendarPageView } from "@/components/calendar/work-week/calendar-view-tabs";
import { loadWaiting } from "@/lib/waiting/waiting-load";
import { WaitingSections } from "@/components/waiting/waiting-sections";
import { WorkWeekBoard } from "@/components/calendar/work-week/work-week-board";
import { MyTasksView } from "@/components/my-tasks/my-tasks-view";
import { getWorkKindContext } from "@/lib/work-kind/work-kind-server";
import { canViewAllWorkItems } from "@/lib/all-work/all-work-access";
import { isSystemAdmin } from "@/lib/authz";
import { ScreenErrorRefresh, ScreenLoading } from "@/components/screen-state";
import { getProductWeek } from "@/actions/product-week";
import { ProductWeekBoard } from "@/components/calendar/product-week/product-week-board";
import { getTeamWeek } from "@/actions/team-week";
import { TeamWeekBoard } from "@/components/calendar/team-week/team-week-board";
import { parseTeamGroup } from "@/lib/team-week/model";
import { useTranslations } from "next-intl";
import { getTranslations } from "next-intl/server";
import type { Translate } from "@/i18n/translate";
import { listMyLiveShifts } from "@/actions/live-shifts";
import { LiveShiftView } from "@/components/live-shift/live-shift-view";
import { isWorkCalendarView, parseCalendarView } from "@/lib/app-shell/v63-frame-model";
import { requireCalendarAccess } from "@/lib/time-block-access";
import { loadCalendarW14 } from "@/lib/calendar-w14/calendar-w14-server";
import { monthRange } from "@/lib/calendar-w14/calendar-w14-model";
import { clampStartDate } from "@/lib/company-start";
import { googleConfig } from "@/lib/google/config";
import { googleAccountEmail } from "@/lib/google/account";
import { CalendarW14View } from "@/components/calendar/w14/calendar-w14-view";
import { availableSections, hasAiSection, parseMyWorkSection } from "@/lib/my-work-sections-model";
import { MyWorkSectionTabs } from "@/components/my-tasks/my-work-sections";
import { v3StateFromParams } from "@/lib/my-work-v3-model";
import { workCalendarHref } from "@/lib/my-work-google-model";
import { DesktopCalendarRedirect } from "@/components/calendar/desktop-calendar-redirect";
import { parseCeoLink, type CeoLinkView } from "@/lib/ceo/ceo-tasks-model";
import { loadCeoLinkedWork } from "@/lib/tasks/ceo-link-work";

// Calendar cá nhân (menu trái, QMSDEV-1/7) — 1 lịch cho mọi space, mỗi người thấy lịch của chính mình:
// sự kiện của mình + được mời (QMSDEV-13) + hạn chót việc giao cho mình. ?date=YYYY-MM-DD = tuần đang xem,
// ?person=<userId> = lịch người khác (cùng space / Admin xem được; Admin / OWNER xếp lịch hộ — như tab Calendar cũ).
// ?view=work-week (trước OGS-208 là ?view=week) → "Tuần làm việc" (docs/calendar/WORK-WEEK.md): tiến độ việc + Daily Report.
// ?view=tasks → tab "My Tasks" (trang /my-tasks cũ gộp vào, /my-tasks chuyển hướng tới đây): 3 thẻ Hôm nay / Quá hạn / Chờ tôi
// duyệt + danh sách việc có lọc + cột phải; phạm vi Của tôi / Team / Toàn công ty theo tài khoản (OGS-56). OGS-151: 3 tab Việc của tôi ·
// Deal tôi phụ trách · AI cần tôi xử lý (OGS-187: Deal bỏ, AI theo CEO / Admin — xem dưới). Dữ liệu: src/lib/my-work.ts,
// my-work-scope.ts, my-work-side.ts · UI: src/components/my-tasks. OGS-173: tab Việc của tôi = kế hoạch Ngày / Tuần / Tháng (?plan=
// &date=&status=&priority=&ws=&scope=) — tải theo khoảng ngày qua src/lib/tasks/task-plan.ts (cùng hàm với GET /api/v1/tasks).
// OGS-187: bỏ tab Deal tôi phụ trách; tab AI cần tôi xử lý chỉ CEO (ceo / v63_ceo) + Admin hệ thống (loader quyết — hasAiSection,
// src/lib/my-work-sections-model.ts); vai trò khác chỉ có tab Việc của tôi. ?ws= nhận thêm "client:<id khách>" (lọc 1 khách).
// ?view=team → tab "Toàn đội": công việc tuần của mọi người mình xem được, mỗi người 1 dòng (On track / Rủi ro / Off track);
// &group=project = mỗi dự án 1 dòng (EXC-1840).
// ?view=live → "Ca live của tôi" (OGS-64, dùng trên điện thoại): ca live giao cho mình + Check-in (src/components/live-shift/).
// ?view=time (tab "Phân bổ thời gian" cũ, bỏ 2026-10-30) → Công việc tuần — biểu đồ giờ theo loại việc nằm ở đó.
// OGS-214 (khung V6.3): thanh tab Tháng (lịch) · Tuần (?view=week) · Board (?view=board) · Việc (?view=items). team / tasks / product /
// waiting / live bỏ khỏi thanh tab, đường dẫn vẫn mở được.
// OGS-208 (Mockup V6.3 màn W14): 4 tab là 1 màn client (src/components/calendar/w14) — thẻ Google Calendar, lọc Tháng · Từ · Đến · PIC,
// chú thích màu, Tháng / Tuần (bảng) / Board / Việc, đọc cùng dữ liệu màn Công việc. ?date= → tháng mở đầu. Màn cũ giữ đường dẫn, không
// nằm trên thanh tab: lưới giờ theo tuần ở ?view=hours, "Công việc tuần" (Mục tiêu tuần, tiến độ, Daily Report) ở ?view=work-week.
// OGS-229: 4 tab trên điện thoại (≤ 760px) ẩn tiêu đề + mô tả trong trang (thanh trên đã ghi "Lịch"), thanh tab 1 hàng vuốt ngang; dòng
// "máy chủ chưa bật Google" chỉ CEO / Admin (cùng nhóm tab AI của Việc của tôi — hasAiSection).
// OGS-278: Việc của tôi (?view=tasks) trên điện thoại (≤ 900px — ngưỡng của màn đó) cũng ẩn mô tả, thanh tab 1 hàng; điện thoại bỏ qua ?plan=.
// OGS-280: tab Việc (?view=items) trên điện thoại (≤ 900px) — chip Chờ tôi duyệt theo cùng luật OGS-179 (approvalViewerOfSession).
// OGS-318 (Master Prompt V3): ?view=tasks trên máy tính = trang Công việc V3 — 2 tab Công việc · Hộp xử lý, 4 thẻ số, bảng 1 dòng / việc,
// Nhóm theo PIC (src/components/my-tasks/work-v3.tsx; luật src/lib/my-work-v3-model.ts). ?card= / ?mode= = thẻ đang lọc / Danh sách · Lịch.
// OGS-294 (Anna 26/12): Lịch gộp vào Công việc. Trang này là trang Công việc với thanh tab Việc của tôi · AI cần tôi xử lý · Lịch
// (MyWorkSectionTabs). Tab "Lịch" = /calendar (Tháng) · ?view=week (Tuần) — màn W14 chiếm hết chiều ngang, thanh Tháng · Tuần bên phải
// thanh tab. Bỏ Board (?view=board) và Việc (?view=items): link cũ mở Tháng (giữ ?date). /spaces/:id/calendar chuyển về /calendar
// (next.config.ts). Màn cũ chỉ mở bằng link (lưới giờ, Công việc tuần, Toàn đội, Theo sản phẩm, Chờ tôi, Ca live) để nguyên, thanh tab
// không sáng tab nào. Mọi trang /calendar sáng mục Công việc (v63-nav-model.ts / app-nav-model.ts).
// OGS-350: máy tính (> 900px) bỏ tab Lịch riêng — tab Lịch (Tháng · Tuần, gồm link cũ ?date= / ?view=week / ?view=board|items) chuyển sang
// trang Công việc chế độ Lịch, giữ ngày + Tháng / Tuần (DesktopCalendarRedirect, đổi ở trình duyệt). Điện thoại giữ tab Lịch W14.
// OGS-342: ?view=tasks kèm tham số CEO (?from=&to=&pic=&client=&project=&done=&overdue=&next7=&state= — link từ Tab 5 Hiệu suất công việc
// của /ceo) → đúng danh sách tạo nên số trên tab (cùng hàm lọc chung — src/lib/tasks/ceo-link-work.ts) + chip «Lọc từ CEO · Xoá lọc».

/** Tab của trang (KPI tuần đã bỏ cùng module KPI). */
type PageView = CalendarPageView;

type CalendarPageParams = CalendarSearchParams & {
  group?: string | string[];
  product?: string | string[];
  month?: string | string[];
  // OGS-173 — kế hoạch Việc của tôi: chế độ · ô lọc · ưu tiên · Không gian · phạm vi (ngày mốc dùng chung ?date=).
  plan?: string | string[];
  status?: string | string[];
  priority?: string | string[];
  ws?: string | string[];
  scope?: string | string[];
  /** OGS-294: tab mở đầu của Việc của tôi (ai — bấm "AI cần tôi xử lý" từ tab Lịch). */
  section?: string | string[];
  /** OGS-318: thẻ số đang lọc + Danh sách / Lịch của trang Công việc V3. */
  card?: string | string[];
  mode?: string | string[];
};

const UNAVAILABLE_COPY = (t: Translate) => ({
  calendar: { title: t("khongTaiDuocLich"), body: t("daCoLoiKhiTai") },
} as const);

function CalendarUnavailable({ kind = "calendar" }: { kind?: keyof ReturnType<typeof UNAVAILABLE_COPY> }) {
  const t = useTranslations("app.dashboard.calendar.page");
  const copy = UNAVAILABLE_COPY(t)[kind];
  return (
    <div className="flex flex-col items-center rounded-xl border border-dashed border-slate-200 bg-white px-6 py-14 text-center">
      <span className="flex h-11 w-11 items-center justify-center rounded-full bg-slate-100 text-slate-500">
        <CalendarX2 size={22} aria-hidden />
      </span>
      <h2 className="mt-3 text-[15px] font-semibold text-slate-800">{copy.title}</h2>
      <p className="mt-1 max-w-md text-[13px] leading-relaxed text-slate-500">{copy.body}</p>
    </div>
  );
}

function pageView(params: CalendarSearchParams): PageView {
  return parseCalendarView(params.view);
}

const VIEW_DESCRIPTION = (t: Translate): Record<PageView, string> => ({
  calendar: t("moTaTabLich"),
  week: t("moTaTabLich"),
  hours: t("lichCuaBanSuKien"),
  "work-week": t("capNhatTienDoCong"),
  team: t("tienDoTuanCuaCa"),
  tasks: t("viecHanHomNayViec"),
  product: t("tongQuan1SanPham"),
  waiting: t("viecAgentDaLamXong"),
  live: t("caLiveDuocGiaoCho"),
});

/**
 * Tab "Lịch" của Công việc (W14 — OGS-208; OGS-294 chỉ còn Tháng · Tuần) — tải dữ liệu OS của tháng chứa ?date (mặc định tháng này) trên server; Google đọc ở client (không chặn trang).
 * Lỗi tải → màn client tự hiện lỗi + Thử lại.
 */
async function CalendarW14Tab({ date, today }: { date: string; today: string }) {
  const t = await getTranslations("app.dashboard.calendar.page");
  // OGS-286: link cũ trỏ tháng trước 01/2026 → mở tháng 01/2026.
  const range = monthRange(clampStartDate(date));
  const session = await requireAuth();
  const [loaded, email] = await Promise.all([
    requireCalendarAccess()
      .then((access) => loadCalendarW14(session, access, range.from, range.to))
      .then((data) => ({ data, error: null }))
      .catch((err: unknown) => {
        console.error("[calendar] tải Lịch W14 thất bại:", err);
        return { data: null, error: actionErrorMessage(err, t("khongTaiDuocLich")) };
      }),
    googleConfig() ? googleAccountEmail(session.user.id).catch(() => null) : Promise.resolve(null),
  ]);
  return (
    <CalendarW14View
      initialData={loaded.data}
      initialError={loaded.error}
      initialRange={range}
      google={{ configured: googleConfig() !== null, email }}
      canSeeGoogleSetup={hasAiSection(session.user)}
      today={today}
    />
  );
}

/** Lưới giờ theo tuần cũ (?view=hours) — như cũ. */
async function CalendarTab({ date, requested, today }: { date: string; requested: string | null; today: string }) {
  const range = weekRange(date);
  // ?person= (lịch người khác): chỉ người xem được (cùng space / Admin) — lạ / không có quyền → lịch của tôi.
  const loaded = await getCalendarContext()
    .then(async (context) => {
      const person = context.viewable.some((p) => p.id === requested) && requested ? requested : context.me.id;
      return { context, person, data: await getCalendarRange({ ...range, person }) };
    })
    .catch((err: unknown) => {
      console.error("[calendar] tải lịch thất bại:", err);
      return null;
    });
  if (!loaded) return <CalendarUnavailable />;
  return (
    <PersonalCalendar context={loaded.context} initialDate={date} initialPerson={loaded.person} initialData={loaded.data} initialToday={today} />
  );
}

/** "Công việc tuần" cũ (?view=work-week) — tải tuần đầu tiên trên server; lỗi tuần → board tự hiện lỗi + thử lại. */
async function WorkWeekTab({ date, requested, today }: { date: string; requested: string | null; today: string }) {
  const t = await getTranslations("app.dashboard.calendar.page");
  const weekStart = calendarWeekStart(date);
  const loaded = await getCalendarContext()
    .then(async (context) => {
      const person = context.viewable.some((p) => p.id === requested) && requested ? requested : context.me.id;
      const week = await getWorkWeek({ person, weekStart })
        .then((view) => ({ view, error: null }))
        .catch((err: unknown) => ({ view: null, error: actionErrorMessage(err, t("khongTaiDuocTuanLam")) }));
      return { context, person, ...week };
    })
    .catch((err: unknown) => {
      console.error("[calendar] tải tuần làm việc thất bại:", err);
      return null;
    });
  if (!loaded) return <CalendarUnavailable />;
  return (
    <WorkWeekBoard
      context={loaded.context}
      initialPerson={loaded.person}
      initialWeekStart={weekStart}
      initialView={loaded.view}
      initialError={loaded.error}
      initialToday={today}
    />
  );
}

/** Tab "Toàn đội" — tải tuần đầu tiên trên server; lỗi → board tự hiện lỗi + thử lại. */
async function TeamWeekTab({ date, today, group }: { date: string; today: string; group: CalendarPageParams["group"] }) {
  const t = await getTranslations("app.dashboard.calendar.page");
  const weekStart = calendarWeekStart(date);
  const [loaded, workKind] = await Promise.all([
    getTeamWeek({ weekStart })
      .then((view) => ({ view, error: null }))
      .catch((err: unknown) => ({ view: null, error: actionErrorMessage(err, t("khongTaiDuocCongViec")) })),
    requireAuth().then((session) => getWorkKindContext(session)),
  ]);
  return (
    <TeamWeekBoard initialView={loaded.view} initialError={loaded.error} initialWeekStart={weekStart} initialGroup={parseTeamGroup(group)} today={today} workKind={workKind} />
  );
}

/**
 * Tab "My Tasks" — phải đăng nhập (requireAuth đọc lại user từ DB, user khoá → chặn). OGS-173: server tải kế hoạch theo URL (?plan=
 * &date=&scope=; phạm vi không được phép → Của tôi); URL chưa ghi gì thì client lấy lựa chọn đã lưu và tải lại qua getMyTasks.
 */
async function MyTasksTab({ today, params, intro }: { today: string; params: CalendarPageParams; intro?: ReactNode }) {
  const t = await getTranslations("app.dashboard.calendar.page");
  if (!(await auth())?.user) redirect("/login");
  const session = await requireAuth();
  const url = planStateFromParams((name) => params[name as keyof CalendarPageParams]);
  // OGS-351: màn này không còn cột phải / "Lịch hôm nay" và tab Hộp xử lý ai cũng thấy (server lọc danh sách chờ duyệt) — không tải
  // loadMyWorkSide / approvalViewerOfSession nữa.
  const scopes = await myWorkScopes(session).catch((err: unknown): MyWorkScope[] => {
    console.error("[calendar] tải phạm vi My Tasks thất bại:", err);
    return ["mine"];
  });
  const view = url.view ?? "day";
  const date = url.date ?? today;
  // OGS-342: link "Lọc từ CEO" (tham số sai → trang thường).
  const ceoFilter = parseCeoLink((name) => (params as Record<string, string | string[] | undefined>)[name]);
  const linked = ceoFilter
    ? await loadCeoLinkedWork(session, ceoFilter).catch((err: unknown) => {
        console.error("[calendar] tải Công việc lọc từ CEO thất bại:", err);
        return null;
      })
    : null;
  const ceoLink: CeoLinkView | null = linked ? { filter: linked.filter, names: linked.names, total: linked.total, capped: linked.capped } : null;
  // OGS-351: ?plan=focus cũ đã đọc thành Ngày (planStateFromParams); máy tính / điện thoại tải như nhau.
  const data = ceoFilter
    ? (linked?.data ?? null)
    : await loadTaskPlanData(session, planLoadOf({ view, date, scope: url.scope && scopes.includes(url.scope) ? url.scope : "mine" })).catch(
        (err: unknown) => {
          console.error("[calendar] tải My Tasks thất bại:", err);
          return null;
        },
      );
  const [workKind, viewAll] = await Promise.all([getWorkKindContext(session), canViewAllWorkItems(session)]);
  if (!data)
    return (
      <div className="space-y-3">
        {intro}
        <ScreenErrorRefresh title={t("khongTaiDuocViecCua")} message={t("daCoLoiKhiTai2")} />
      </div>
    );
  // OGS-141: Admin / CEO — link "Mở Tất cả việc" ở Toàn công ty; người không phải Admin hệ thống mở việc bằng trang chỉ xem.
  const allWork = viewAll ? { readOnlyOpen: !isSystemAdmin(session) } : null;
  const initialPlan = {
    view,
    date,
    scope: data.scope,
    fromUrl: hasPlanState(url),
    // OGS-309: "Nhóm theo" trên URL (?groupBy=) — thiếu thì client lấy lựa chọn đã lưu.
    groupBy: url.groupBy,
    filters: {
      status: url.status ?? DEFAULT_PLAN_FILTERS.status,
      priorities: url.priorities ?? [],
      workspace: url.workspace ?? null,
    },
  };
  return (
    <MyTasksView
      initialData={data}
      scopes={scopes}
      workKind={workKind}
      allWork={allWork}
      initialPlan={initialPlan}
      initialSection={parseMyWorkSection(params.section)}
      initialV3={v3StateFromParams((name) => {
        const v = params[name as "card" | "mode"];
        return Array.isArray(v) ? v[0] : v;
      })}
      intro={intro}
      ceoLink={ceoLink}
    />
  );
}

/** Tab "Theo sản phẩm" — tải tuần đầu tiên trên server; lỗi → board tự hiện lỗi + thử lại. */
async function ProductWeekTab({ date, product, person }: { date: string; product: string | null; person: string | null }) {
  const t = await getTranslations("app.dashboard.calendar.page");
  const weekStart = calendarWeekStart(date);
  const loaded = await getProductWeek({ productId: product, weekStart })
    .then((view) => ({ view, error: null }))
    .catch((err: unknown) => ({ view: null, error: actionErrorMessage(err, t("khongTaiDuocTuanCua")) }));
  return (
    <ProductWeekBoard
      initialView={loaded.view}
      initialError={loaded.error}
      initialProductId={product}
      initialWeekStart={weekStart}
      initialPerson={person}
    />
  );
}

/** Tab "Chờ tôi" (src/lib/waiting): duyệt code, Cần người, việc PO đề xuất chờ duyệt. */
async function WaitingTab() {
  const session = await requireAuth();
  return <WaitingSections data={await loadWaiting(session)} now={new Date()} />;
}

/** Tab "Ca live của tôi" (OGS-64) — tải trên server; lỗi → màn tự hiện lỗi + Thử lại. */
async function LiveShiftTab() {
  const t = await getTranslations("app.dashboard.calendar.page");
  const loaded = await listMyLiveShifts()
    .then((list) => ({ list, error: null }))
    .catch((err: unknown) => ({ list: null, error: actionErrorMessage(err, t("khongTaiDuocCaLive")) }));
  return <LiveShiftView initial={loaded.list} initialError={loaded.error} />;
}

async function CalendarTabContent({ view, params, today }: { view: PageView; params: CalendarPageParams; today: string }) {
  if (view === "tasks") return <MyTasksTab today={today} params={params} />;
  if (view === "live") return <LiveShiftTab />;
  if (view === "waiting") return <WaitingTab />;
  const state = parseCalendarParams(params, today);
  if (view === "product") {
    const product = Array.isArray(params.product) ? params.product[0] : params.product;
    // ?person= ở tab này = lọc theo người (chỉ lọc ở client trên dữ liệu đã kiểm quyền).
    const person = Array.isArray(params.person) ? params.person[0] : params.person;
    return <ProductWeekTab date={state.date} product={product ?? null} person={person && person.length <= 40 ? person : null} />;
  }
  if (view === "team") return <TeamWeekTab date={state.date} today={today} group={params.group} />;
  if (view === "work-week") return <WorkWeekTab date={state.date} requested={state.person} today={today} />;
  if (view === "hours") return <CalendarTab date={state.date} requested={state.person} today={today} />;
  return <CalendarW14Tab date={state.date} today={today} />;
}

export default async function CalendarPage({ searchParams }: { searchParams: Promise<CalendarPageParams> }) {
  const t = await getTranslations("app.dashboard.calendar.page");
  const today = vnToday();
  const params = await searchParams;
  const view = pageView(params);
  const tasks = view === "tasks";
  const description = (
    // Điện thoại (≤ 900px — ngưỡng của Việc của tôi, OGS-278): ẩn mô tả, chỉ còn thanh tab (thanh trên đã ghi tên trang).
    <p data-page-subtitle className="text-[13px] text-slate-500 max-[900px]:hidden">
      {VIEW_DESCRIPTION(t)[view]}
    </p>
  );

  // OGS-231: tiêu đề trang do khung chung in (main-content → RouteBanner) — trang không in lại thẻ h1.
  // Việc của tôi: thanh tab Việc của tôi · AI · Lịch do MyTasksView vẽ (Việc ↔ AI đổi tại chỗ).
  if (tasks) {
    // OGS-364: máy tính — dòng mô tả nằm trong hàng đầu trang của Công việc V3 (cạnh nút Việc mới, theo mockup); điện thoại vẫn ẩn.
    return (
      <div className="min-w-0">
        <MyTasksTab today={today} params={params} intro={<p data-page-subtitle className="m-0 text-[15px] text-[#657168] max-[900px]:hidden">{VIEW_DESCRIPTION(t).tasks}</p>} />
      </div>
    );
  }
  // OGS-294: tab Lịch (Tháng · Tuần) và màn cũ chỉ mở bằng link — cùng thanh tab của Công việc (link), tab AI theo cùng luật Việc của tôi.
  const session = await requireAuth();
  const sections = availableSections(hasAiSection(session.user));
  const calendarTab = isWorkCalendarView(view);
  const content = (
    <div className="min-w-0 space-y-3">
      {description}
      <div className="flex min-w-0 flex-wrap items-end justify-between gap-x-4 gap-y-2" data-work-calendar-tabs>
        <MyWorkSectionTabs sections={sections} value={calendarTab ? "calendar" : null} />
        {calendarTab && (
          <div className="min-w-0 max-w-full max-[900px]:w-full">
            <CalendarViewTabs view={view} />
          </div>
        )}
      </div>
      {calendarTab ? (
        // OGS-350: máy chủ không biết cỡ màn → tab Lịch W14 vẫn được dựng, nhưng phần tải dữ liệu (việc + Google) nằm sau Suspense: khung
        // trang + DesktopCalendarRedirect gửi về ngay, máy tính chuyển sang Công việc chế độ Lịch mà không chờ dữ liệu W14.
        <Suspense fallback={<ScreenLoading variant="page" />}>
          <CalendarTabContent view={view} params={params} today={today} />
        </Suspense>
      ) : (
        <CalendarTabContent view={view} params={params} today={today} />
      )}
    </div>
  );
  if (!calendarTab) return content;
  const href = workCalendarHref({ view: view === "week" ? "week" : "calendar", date: parseCalendarParams(params, today).date, today });
  return <DesktopCalendarRedirect href={href}>{content}</DesktopCalendarRedirect>;
}
