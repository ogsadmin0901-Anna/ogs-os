"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowRight, CheckCircle2, Plus } from "lucide-react";
import { ALL_WORK_PATH, allWorkItemHref } from "@/lib/all-work/all-work-model";
import { getMyTasks } from "@/actions/my-tasks";
import { actionErrorMessage } from "@/lib/action-error";
import { MY_WORK_OPEN_CAP, type MyWorkData, type MyWorkEntry, type MyWorkScope, type MyWorkSide } from "@/lib/my-work-types";
import type { TaskStatusChange } from "@/components/spaces/calendar/use-task-detail";
import { QuickCreateDialog } from "@/components/quick-create/quick-create-button";
import { STATUS_LABEL } from "./my-work-format";
import {
  entryKey,
  DEFAULT_FILTERS,
  MY_TASKS_PREFS_KEY,
  cardCounts,
  isFiltered,
  parseMyTasksPrefs,
  upcomingDeadlines,
  visibleEntries,
  type MyTasksPrefs,
  type MyWorkCard,
  type MyWorkFilters,
} from "./my-work-cards-model";
import { MyTaskDrawer } from "./my-task-drawer";
import { MyTaskMobileDetail } from "./my-task-mobile-detail";
import { MyTasksMobile } from "./my-tasks-mobile";
import { MyTasksFilters } from "./my-tasks-filters";
import { MyTasksHeader } from "./my-tasks-header";
import { MyTasksSide } from "./my-tasks-side";
import { MyTasksTable } from "./my-tasks-table";
import { RecentlyCompleted } from "./recently-completed";
import { MyAiList, MyDealsList, MyWorkSectionTabs } from "./my-work-sections";
import { availableSections, sectionOrDefault, type MyWorkSection } from "@/lib/my-work-sections-model";
import { ScreenEmpty, ScreenError, ScreenLoading, ScreenNoResults } from "@/components/screen-state";
import { useTranslations } from "next-intl";
import { AssigneeKindSwitch, WorkKindEmpty } from "@/components/work-kind/assignee-kind-switch";
import { AgentIdsProvider } from "@/components/work-kind/agent-ids-context";
import { useWorkKind } from "@/components/work-kind/use-assignee-kind";
import { countByWorkKind, filterByAssigneeKind, type WorkKindContext } from "@/lib/work-kind/work-kind-model";
import { useMediaQuery } from "@/components/spaces/calendar/calendar-hooks";
import { PULL_REFRESH_EVENT } from "@/lib/app-shell/shell-ux-model";
import { isClosedStatus } from "@/lib/work-item-status";
import type { CompleteTaskHandlers } from "@/components/complete-task/use-complete-task";

// Tab "My Tasks" của Calendar (?view=tasks, client — OGS-56): 3 thẻ đếm (bấm = lọc, bấm lại = bỏ lọc) · phạm vi xem (Của tôi / Team /
// Toàn công ty — theo tài khoản, server kiểm quyền) · bộ lọc Hạn / Dự án / Khách hàng / Trạng thái · bảng việc xếp theo hạn · cột phải
// (lịch hôm nay, hạn 7 ngày tới, thông báo mới) · drawer chi tiết. Phạm vi + bộ lọc lưu trong trình duyệt (localStorage).
// Dữ liệu: src/lib/my-work.ts (+ my-work-scope.ts, my-work-side.ts) · đổi phạm vi: getMyTasks (src/actions/my-tasks.ts).
// Điện thoại (< md, OGS-64): MyTasksMobile — 3 tab, mỗi lần 1 tab, thẻ việc + "Mở việc" → Chi tiết việc toàn khung
// (MyTaskMobileDetail) thay cho drawer. Bản máy tính ẩn ở khung hẹp (và ngược lại) — chung dữ liệu / tải lại / phạm vi.
// Nút "Hoàn thành" 1 chạm (OGS-136) trên thẻ / dòng / chi tiết: Xong → thẻ biến ngay khỏi danh sách (ẩn tại chỗ rồi tải lại);
// Hoàn tác → hiện lại; thiếu minh chứng → mở chi tiết việc.
// OGS-151: 3 tab (máy tính + điện thoại) — Việc của tôi (task của người, không gồm Deal; thẻ đếm, phạm vi, bộ chuyển Người / Agent, bộ
// lọc chỉ ở tab này) · Deal tôi phụ trách (bấm = mở Deal ở hồ sơ khách) · AI cần tôi xử lý (chỉ Admin hệ thống — data.ai khác null).
// Tab mặc định: Việc của tôi (không lưu).

const MOBILE_QUERY = "(max-width: 767px)";

const FOCUS_RING = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40";
const PRIMARY_BUTTON = `inline-flex h-9 items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 text-[13px] font-semibold text-white shadow-sm transition-colors hover:bg-blue-700 ${FOCUS_RING}`;

type LoadState = { status: "ready" } | { status: "loading" } | { status: "error"; message: string };

function readPrefs(scopes: readonly MyWorkScope[]): MyTasksPrefs {
  try {
    return parseMyTasksPrefs(JSON.parse(window.localStorage.getItem(MY_TASKS_PREFS_KEY) ?? "null"), scopes);
  } catch {
    return parseMyTasksPrefs(null, scopes);
  }
}

function writePrefs(prefs: MyTasksPrefs) {
  try {
    window.localStorage.setItem(MY_TASKS_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Chặn lưu (chế độ riêng tư…) → chỉ nhớ trong lần mở trang này.
  }
}

function EmptyState({ onCreate }: { onCreate: () => void }) {
  const t = useTranslations("components.myTasks.myTasksView");
  return (
    <ScreenEmpty
      icon={<CheckCircle2 size={22} className="text-emerald-600" />}
      title={t("chuaCoViecNao")}
      hint={t("viecDuocGiaoChoBan")}
      action={
        <button type="button" onClick={onCreate} aria-haspopup="dialog" className={PRIMARY_BUTTON}>
          <Plus size={15} aria-hidden />
          {t("taoViec")}
        </button>
      }
    />
  );
}

interface MyTasksViewProps {
  initialData: MyWorkData;
  /** Phạm vi tài khoản được xem (server tính — Nhân viên chỉ "mine"). */
  scopes: readonly MyWorkScope[];
  side: MyWorkSide;
  /** OGS-118: bộ chuyển Người / Agent AI / Tất cả. */
  workKind?: WorkKindContext | null;
  /**
   * OGS-141: người xem có quyền "Xem tất cả việc" (Admin / CEO) — phạm vi Toàn công ty có link "Mở Tất cả việc". `readOnlyOpen` = mở việc
   * ở phạm vi Toàn công ty bằng trang chỉ xem (/all-work/<id>) thay cho panel (người xem không là thành viên mọi space).
   */
  allWork?: { readOnlyOpen: boolean } | null;
}

/** Người làm của việc — phân loại Người / Agent AI (OGS-118). */
const entryAssigneeId = (e: MyWorkEntry) => e.assignee?.id;

/** Link "Mở Tất cả việc" ở phạm vi Toàn công ty (OGS-141). */
function AllWorkLink({ className }: { className?: string }) {
  const t = useTranslations("components.myTasks.myTasksView");
  return (
    <Link href={ALL_WORK_PATH} className={className} data-open-all-work>
      {t("moTatCaViec")}
      <ArrowRight size={14} aria-hidden />
    </Link>
  );
}

export function MyTasksView({ initialData, scopes, side, workKind = null, allWork = null }: MyTasksViewProps) {
  const tMyWorkFormat = useTranslations("components.myTasks.myWorkFormat");
  const t = useTranslations("components.myTasks.myTasksView");
  const [data, setData] = useState<MyWorkData>(initialData);
  const [scope, setScope] = useState<MyWorkScope>(initialData.scope);
  const [filters, setFilters] = useState<MyWorkFilters>(DEFAULT_FILTERS);
  const [card, setCard] = useState<MyWorkCard | null>(null);
  const [load, setLoad] = useState<LoadState>({ status: "ready" });
  const [opened, setOpened] = useState<MyWorkEntry | null>(null);
  /** Mở từ thao tác vuốt trái (điện thoại) → panel cuộn tới phần đổi trạng thái. */
  const [focusStatus, setFocusStatus] = useState(false);
  // Máy tính: panel chi tiết gắn bên phải (2 cột) → tạm ẩn cột phải (lịch hôm nay / hạn 7 ngày) cho bảng đủ rộng.
  const wide = useMediaQuery("(min-width: 1024px)", false);
  const [creating, setCreating] = useState(false);
  const [section, setSection] = useState<MyWorkSection>("tasks");
  /** Việc vừa bấm Hoàn thành — ẩn ngay trong lúc chờ tải lại (entryKey). */
  const [completedKeys, setCompletedKeys] = useState<ReadonlySet<string>>(new Set());
  const requestRef = useRef(0);

  /** Tải phạm vi `next`. quiet = giữ danh sách đang hiện trong lúc tải (sau khi đổi trạng thái / tạo việc). */
  const fetchScope = useCallback((next: MyWorkScope, quiet = false) => {
    const request = ++requestRef.current;
    if (!quiet) setLoad({ status: "loading" });
    getMyTasks({ scope: next })
      .then((loaded) => {
        if (request !== requestRef.current) return;
        setData(loaded);
        setLoad({ status: "ready" });
      })
      .catch((err: unknown) => {
        if (request !== requestRef.current) return;
        const message = actionErrorMessage(err, t("daCoLoiKhiTai"));
        if (quiet) toast.error(message);
        else setLoad({ status: "error", message });
      });
  }, [t]);

  // Đọc lựa chọn đã lưu sau khi gắn vào trang (server không có localStorage → tránh lệch HTML lúc hydrate). Phạm vi đã lưu khác
  // "Của tôi" (và còn được phép) → tải lại theo phạm vi đó. CHỈ 1 lần: đổi VI | EN (router.refresh) đổi `t` / `scopes` — chạy lại sẽ đè
  // bộ lọc + thẻ đang chọn và tải lại cả danh sách (OGS-167).
  const prefsLoadedRef = useRef(false);
  useEffect(() => {
    if (prefsLoadedRef.current) return;
    prefsLoadedRef.current = true;
    const prefs = readPrefs(scopes);
    setFilters(prefs.filters);
    if (prefs.scope !== initialData.scope) {
      setScope(prefs.scope);
      fetchScope(prefs.scope);
    }
  }, [scopes, initialData.scope, fetchScope]);

  const changeScope = useCallback(
    (next: MyWorkScope) => {
      setScope(next);
      writePrefs({ scope: next, filters });
      fetchScope(next);
    },
    [filters, fetchScope],
  );

  const changeFilters = useCallback(
    (next: MyWorkFilters) => {
      setFilters(next);
      writePrefs({ scope, filters: next });
    },
    [scope],
  );

  const toggleCard = useCallback((next: MyWorkCard) => setCard((current) => (current === next ? null : next)), []);

  const clearAll = useCallback(() => {
    setCard(null);
    changeFilters(DEFAULT_FILTERS);
  }, [changeFilters]);

  // OGS-118: bộ chuyển lọc trước mọi thẻ đếm / bộ lọc (Của tôi thường chỉ có việc của người; việc agent tới từ phạm vi Team / Toàn
  // công ty — việc agent chờ tôi xử lý ở tab AI, OGS-151).
  const wk = useWorkKind(workKind, "my-tasks", null, data.entries, entryAssigneeId);
  const kindCounts = useMemo(() => countByWorkKind(data.entries, wk.kindOf), [data.entries, wk.kindOf]);
  const entries = useMemo(
    () => filterByAssigneeKind(data.entries, wk.kind, wk.kindOf).filter((e) => !completedKeys.has(entryKey(e))),
    [data.entries, wk.kind, wk.kindOf, completedKeys],
  );
  const counts = useMemo(() => cardCounts(entries, data.today), [entries, data.today]);
  const rows = useMemo(() => visibleEntries(entries, { card, filters }, data.today), [entries, card, filters, data.today]);
  const upcoming = useMemo(() => upcomingDeadlines(entries, data.today), [entries, data.today]);
  const kindSwitch = wk.enabled && wk.switchVisible ? <AssigneeKindSwitch value={wk.kind} onChange={wk.setKind} counts={kindCounts} /> : null;

  const closeDrawer = useCallback(() => setOpened(null), []);
  const sections = useMemo(() => availableSections(data.ai !== null), [data.ai]);
  const activeSection = sectionOrDefault(section, sections);
  const changeSection = useCallback((next: MyWorkSection) => {
    setSection(next);
    setOpened(null);
  }, []);
  const isMobile = useMediaQuery(MOBILE_QUERY, false);
  const router = useRouter();
  // OGS-141: Toàn công ty của người xem không là thành viên mọi space → mở trang chỉ xem (panel cần quyền của space).
  const readOnlyOpen = scope === "company" && data.scope === "company" && allWork?.readOnlyOpen === true;
  const openEntry = useCallback((entry: MyWorkEntry) => {
    if (readOnlyOpen) {
      router.push(allWorkItemHref(entry.workItemId));
      return;
    }
    setFocusStatus(false);
    setOpened(entry);
  }, [readOnlyOpen, router]);
  const openStatus = useCallback((entry: MyWorkEntry) => {
    if (readOnlyOpen) {
      router.push(allWorkItemHref(entry.workItemId));
      return;
    }
    setFocusStatus(true);
    setOpened(entry);
  }, [readOnlyOpen, router]);

  // Kéo xuống để làm mới (điện thoại — OGS-74): tải lại danh sách, giữ danh sách đang hiện trong lúc tải.
  useEffect(() => {
    const onPull = () => fetchScope(scope, true);
    window.addEventListener(PULL_REFRESH_EVENT, onPull);
    return () => window.removeEventListener(PULL_REFRESH_EVENT, onPull);
  }, [fetchScope, scope]);

  const onChanged = useCallback(
    (entry: MyWorkEntry, change: TaskStatusChange) => {
      if (change.task.kind === entry.kind && change.task.id === entry.id) toast.success(`${entry.title}: ${STATUS_LABEL(tMyWorkFormat)[change.status]}`);
      fetchScope(scope, true);
    },
    [fetchScope, scope, tMyWorkFormat],
  );

  // OGS-152: đổi hạn (ngày + giờ) trong chi tiết → tải lại danh sách (cột Hạn hiện giờ mới).
  const onDueChanged = useCallback(() => fetchScope(scope, true), [fetchScope, scope]);

  const markCompleted = useCallback((key: string, hidden: boolean) => {
    setCompletedKeys((current) => {
      const next = new Set(current);
      if (hidden) next.add(key);
      else next.delete(key);
      return next;
    });
  }, []);

  /** Nút Hoàn thành của 1 việc (thẻ điện thoại, dòng bảng, chi tiết). */
  const completeHandlers = useCallback(
    (entry: MyWorkEntry): CompleteTaskHandlers => ({
      onCompleted: (change) => {
        if (isClosedStatus(change.to)) markCompleted(entryKey(entry), true);
        fetchScope(scope, true);
      },
      onUndone: () => {
        markCompleted(entryKey(entry), false);
        fetchScope(scope, true);
      },
      onEvidence: () => openEntry(entry),
    }),
    [fetchScope, markCompleted, openEntry, scope],
  );

  const onCreated = useCallback(() => {
    toast.success(t("daTaoViec"));
    fetchScope(scope, true);
  }, [fetchScope, scope, t]);

  let list;
  if (load.status === "loading") list = <ScreenLoading variant="list" rows={6} label={t("dangTaiDanhSachViec")} />;
  else if (load.status === "error") list = <ScreenError title={t("khongTaiDuocDanhSach")} message={load.message} onRetry={() => fetchScope(scope)} />;
  else if (data.entries.length === 0) list = <EmptyState onCreate={() => setCreating(true)} />;
  else if (entries.length === 0) list = <WorkKindEmpty kind={wk.kind} className="rounded-xl border border-dashed border-slate-200 bg-white" />;
  else if (rows.length === 0) list = <ScreenNoResults hint={t("khongCoViecNaoKhop")} onClear={clearAll} />;
  else
    list = (
      <MyTasksTable
        entries={rows}
        today={data.today}
        showAssignee={data.scope !== "mine"}
        onOpen={openEntry}
        onStatus={openStatus}
        activeKey={opened ? entryKey(opened) : null}
        complete={completeHandlers}
      />
    );
  const docked = wide && opened !== null;
  const listError = load.status === "error" ? load.message : null;
  // Tab Deal / AI: cùng danh sách cho máy tính và điện thoại.
  const sectionList =
    activeSection === "deals" ? (
      <MyDealsList deals={data.deals} load={load.status} errorMessage={listError} onRetry={() => fetchScope(scope)} />
    ) : activeSection === "ai" ? (
      <MyAiList entries={data.ai ?? []} load={load.status} errorMessage={listError} onRetry={() => fetchScope(scope)} />
    ) : null;

  const mobileTasks = (
    <>
      {scope !== "mine" && (
        <p className="mb-3 flex flex-wrap items-center gap-x-2 rounded-lg bg-amber-50 px-3 py-2 text-[13px] text-amber-800">
          {scope === "team" ? t("dangXemViecCaTeam") : t("dangXemViecToanCongTy")}
          <button type="button" onClick={() => changeScope("mine")} className="inline-flex h-11 items-center font-semibold underline">
            {t("chiViecCuaToi")}
          </button>
          {scope === "company" && allWork && <AllWorkLink className="inline-flex h-11 items-center gap-1 font-semibold underline" />}
        </p>
      )}
      {kindSwitch && <div className="mb-3">{kindSwitch}</div>}
      <MyTasksMobile
        entries={entries}
        today={data.today}
        counts={counts}
        load={load.status}
        errorMessage={listError}
        onRetry={() => fetchScope(scope)}
        onOpen={openEntry}
        complete={completeHandlers}
      />
    </>
  );

  const desktopTasks = (
    <>
      {scope === "company" && allWork && (
        <p className="flex flex-wrap items-center gap-x-2 rounded-lg bg-blue-50 px-3 py-2 text-[13px] text-blue-900" data-company-scope-note>
          {t("dangXemViecToanCongTy")}
          <AllWorkLink className="inline-flex items-center gap-1 font-semibold text-blue-700 underline hover:text-blue-800" />
        </p>
      )}
      {kindSwitch}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <MyTasksFilters entries={entries} filters={filters} onChange={changeFilters} />
        {load.status === "ready" && data.entries.length > 0 && (
          <p className="text-[12px] tabular-nums text-slate-500" aria-live="polite">
            {t("viec", { length: rows.length })}
          </p>
        )}
      </div>
      {list}
      {load.status === "ready" && data.capped && (
        <p role="note" className="text-[12px] text-slate-500">
          {t("coRatNhieuViecDang", { MY_WORK_OPEN_CAP })}
        </p>
      )}
      {load.status === "ready" && data.scope === "mine" && data.recentlyDone.length > 0 && !isFiltered(filters) && card === null && (
        <RecentlyCompleted tasks={data.recentlyDone} />
      )}
    </>
  );

  return (
    <AgentIdsProvider ids={workKind?.agentIds}>
      <div className="md:hidden">
        <MyWorkSectionTabs sections={sections} value={activeSection} onChange={changeSection} className="mb-3 w-full" />
        {activeSection === "tasks" ? mobileTasks : sectionList}
      </div>
      <div className="hidden space-y-5 animate-fade-in md:block">
        <MyWorkSectionTabs sections={sections} value={activeSection} onChange={changeSection} />
        {activeSection === "tasks" && (
          <MyTasksHeader
            today={data.today}
            scopes={scopes}
            scope={scope}
            onScopeChange={changeScope}
            counts={counts}
            card={card}
            onCardToggle={toggleCard}
            load={load.status}
          />
        )}

        <div className={docked ? "grid grid-cols-1 gap-5" : "grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_300px] xl:grid-cols-[minmax(0,1fr)_320px]"}>
          <div className="min-w-0 space-y-3">{activeSection === "tasks" ? desktopTasks : sectionList}</div>
          {!docked && <MyTasksSide side={side} today={data.today} upcoming={upcoming} load={load.status} onOpen={openEntry} />}
        </div>

        {creating && <QuickCreateDialog onClose={() => setCreating(false)} onCreated={onCreated} />}
      </div>
      {isMobile && opened ? (
        <MyTaskMobileDetail key={`${opened.kind}-${opened.id}`} entry={opened} today={data.today} onClose={closeDrawer} onChanged={onChanged} onDueChanged={onDueChanged} complete={completeHandlers} />
      ) : (
        <MyTaskDrawer entry={opened} today={data.today} onClose={closeDrawer} onChanged={onChanged} onDueChanged={onDueChanged} focusStatus={focusStatus} complete={completeHandlers} />
      )}
    </AgentIdsProvider>
  );
}
