"use client";

import "../clients/clients-work.css";
import "../finance/fin-studio.css";
import "./people-work.css";
import { useCallback, useId, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import type { Priority, WorkItemStatus } from "@prisma/client";
import { getPeopleWork, movePeopleWorkTask } from "@/actions/people-work";
import { actionErrorMessage } from "@/lib/action-error";
import type { Ymd } from "@/lib/calendar-time";
import { addMonths, monthStart } from "@/lib/calendar-month";
import { CLIENT_WORK_STATUS_FILTERS, clientWorkByDay, clientWorkCalendarDays, clientWorkCreatorLabel, isClientWorkStatusFilter, type ClientWorkCreator, type ClientWorkGroup } from "@/lib/crm/clients-work-model";
import { FIN_ALL, FIN_PRIORITIES, FIN_WORK_CARDS, finInitials, isFinPriorityFilter, type FinWorkCard } from "@/lib/finance/fin-work-model";
import {
  DEFAULT_PEOPLE_WORK_FILTER,
  PEOPLE_BACKLOG_KEY,
  PEOPLE_WORK_MODES,
  PEOPLE_WORK_PREFS_COOKIE,
  groupPeopleWork,
  isPeopleWorkFiltered,
  isPeopleWorkOverdue,
  peopleWorkMarkedDays,
  serializePeopleWorkPrefs,
  viewPeopleWork,
  withStatusOverrides,
  type PeopleWorkFilter,
  type PeopleWorkPrefs,
} from "@/lib/hr/people-work-model";
import type { PeopleWorkEntry, PeopleWorkLoad } from "@/lib/hr/people-work-server";
import { planRange, shiftAnchor, type PlanView } from "@/lib/my-work-plan-model";
import { buildV3Kanban, isV3WaitingEntry, kanbanMoveCheck, type KanbanColumn } from "@/lib/my-work-v3-model";
import { ddmm } from "@/lib/my-work-space-model";
import { MY_WORK_MOBILE_QUERY } from "@/lib/my-work-mobile-model";
import type { MyWorkEntry } from "@/lib/my-work-types";
import { CustomSelect } from "@/components/custom-select";
import { ScreenEmpty, ScreenError, ScreenLoading } from "@/components/screen-state";
import { QuickCreateDialog } from "@/components/quick-create/quick-create-button";
import { BlockedReasonDialog } from "@/components/spaces/task-fields/blocked-reason-dialog";
import { useMediaQuery } from "@/components/spaces/calendar/calendar-hooks";
import { useTaskStatusSync } from "@/hooks/use-task-status-sync";
import type { CompleteTaskHandlers } from "@/components/complete-task/use-complete-task";
import type { TaskStatusChange } from "@/components/spaces/calendar/use-task-detail";
import { TaskTick } from "@/components/my-tasks/my-task-tick";
import { WorkKanban } from "@/components/my-tasks/work-v3-kanban";
import { MyTaskDrawer } from "@/components/my-tasks/my-task-drawer";
import { MyTaskMobileDetail } from "@/components/my-tasks/my-task-mobile-detail";
import { PeriodToggle, PlanStepper } from "@/components/my-tasks/my-work-plan";
import { MiniMonthCalendar } from "@/components/my-tasks/my-work-spaces";
import { V3_STATUS_LABEL, WORK_BLOCK_NEUTRAL, WorkRowsTable, type WorkRowsBlock } from "@/components/my-tasks/work-v3";
import { WorkTabMobileBar } from "@/components/my-tasks/work-tab-mobile";
import { WorkFilterCell } from "@/components/my-tasks/my-tasks-mobile-filters";
import { countChangedFilters } from "@/components/my-tasks/work-table-model";
import { MT_BUTTON_PRIMARY } from "@/components/my-tasks/work-v3-style";
import { getInitials } from "@/lib/initials";
import { entryKey } from "@/components/my-tasks/my-work-cards-model";
import { KpiFitGroup } from "@/components/os/kpi-fit-group";
import { KeepTogether } from "@/components/os/keep-together";
import { cn } from "@/lib/utils";

// OGS-418 — People Studio V1 · tab 2 "Công việc" (/hr/work). Dựng theo mẫu tab Công việc của FIN (fin-work-tab.tsx, OGS-396) — cùng khung
// `.cswork finwork` (clients-work.css + fin-studio.css, KHÔNG sửa 2 file đó), phần riêng ở people-work.css:
//  - Lịch nhỏ bên trái (MiniMonthCalendar của Công việc V3; ≤ 900px lịch lên trên) · thanh kỳ Ngày / Tuần / Tháng · 4 thẻ Cần làm / Đang làm /
//    Hoàn thành / Quá hạn (máy chủ đếm, bấm để lọc) · panel "Công việc Nhân sự" với List / Kanban / Lịch · lọc: ô tìm, Trạng thái, Ưu tiên ·
//    thanh tiến độ tổng của kỳ đang chọn (máy chủ đếm, không theo bộ lọc).
//  - List: nhóm theo PIC như FIN (avatar, tên, hoàn thành/tổng, Mở tất cả / Thu gọn tất cả) · ĐÚNG 5 cột Task (ô tick trong cột) | Status |
//    Priority | Deadline | Task code — KHÔNG cột Brand (Anna chốt 01/01/2027) · nhóm "Backlog – chưa có ngày" ở cuối, không tính vào thẻ số ·
//    hạn quá tô đỏ · thẻ .mobilecard ở điện thoại.
//  - Tick Done: TaskTick của Công việc V3 (cùng TASK ID → Việc của tôi, Lịch, Kanban cùng thấy; giữ ID, lịch sử, file, PIC, hạn gốc). Kanban:
//    WorkKanban của V3, lưu qua movePeopleWorkTask (máy chủ kiểm quyền sửa việc). Bấm dòng → drawer chi tiết (điện thoại: màn chi tiết gọn).
//  - Tạo việc: hộp Tạo việc chung (Create Studio) gắn sẵn Không gian Nhân sự; nguồn tạo (Anna / ChatGPT / Agent) hiện dưới tên việc.
//  - Người chỉ xem (bot): không ô tick, không "＋ Tạo việc", Kanban không kéo, chi tiết khoá đổi trạng thái.
// OGS-437 — điện thoại (≤ 900px): List = bảng 1 dòng / việc dùng chung với My Work (WorkRowsTable — 6 cột, KHÔNG Brand, bấm cả dòng mở chi
// tiết, nhóm Backlog vẫn ở cuối), thay thẻ .mobilecard; ô tìm + nút "Bộ lọc" (Trạng thái, Ưu tiên) + hàng Tạo việc riêng
// (WorkTabMobileBar). Nhãn nguồn tạo không hiện trên dòng — màn chi tiết có dòng "Nguồn tạo". Máy tính giữ bảng cũ.

const PRIORITY_CODE: Record<Priority, string> = { CRITICAL: "P0", HIGH: "P1", MEDIUM: "P2", LOW: "P3" };
const ONE_YEAR = 60 * 60 * 24 * 365;
const DOW = ["1", "2", "3", "4", "5", "6", "7"] as const;

type Load = { status: "ready" } | { status: "loading" } | { status: "error"; message: string };

function writePrefsCookie(p: PeopleWorkPrefs) {
  document.cookie = `${PEOPLE_WORK_PREFS_COOKIE}=${serializePeopleWorkPrefs(p)}; path=/; max-age=${ONE_YEAR}; samesite=lax`;
}

export function PeopleWorkTab({ initial, prefs: initialPrefs, canEdit }: { initial: PeopleWorkLoad; prefs: PeopleWorkPrefs; canEdit: boolean }) {
  const t = useTranslations("components.hr.peopleWork");
  const tFin = useTranslations("components.finance.tasks");
  const tWork = useTranslations("components.clients.work");
  const tKanban = useTranslations("components.myTasks.workV3.kanban");
  const tV3 = useTranslations("components.myTasks.workV3");
  const tFormat = useTranslations("components.myTasks.myWorkFormat");
  const statusLabel = useMemo(() => V3_STATUS_LABEL(tFormat, tV3), [tFormat, tV3]);
  const isMobile = useMediaQuery(MY_WORK_MOBILE_QUERY, false);

  const [prefs, setPrefs] = useState<PeopleWorkPrefs>(initialPrefs);
  const [anchor, setAnchor] = useState<Ymd>(initial.anchor);
  const [calMonth, setCalMonth] = useState<Ymd>(monthStart(initial.anchor));
  const [data, setData] = useState(initial);
  const [load, setLoad] = useState<Load>({ status: "ready" });
  const [filter, setFilter] = useState<PeopleWorkFilter>(DEFAULT_PEOPLE_WORK_FILTER);
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const [overrides, setOverrides] = useState<ReadonlyMap<string, WorkItemStatus>>(new Map());
  const [opened, setOpened] = useState<MyWorkEntry | null>(null);
  const [creating, setCreating] = useState(false);
  const [kanbanBusy, setKanbanBusy] = useState<ReadonlySet<string>>(new Set());
  const [blockedAsk, setBlockedAsk] = useState<MyWorkEntry | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const filtersId = useId();
  const requestRef = useRef(0);

  const updatePrefs = useCallback((patch: Partial<PeopleWorkPrefs>) => {
    setPrefs((cur) => {
      const next = { ...cur, ...patch };
      writePrefsCookie(next);
      return next;
    });
  }, []);

  const fetchData = useCallback(
    (next: { view: PlanView; anchor: Ymd }, quiet: boolean) => {
      const id = ++requestRef.current;
      if (!quiet) setLoad({ status: "loading" });
      getPeopleWork({ view: next.view, anchor: next.anchor })
        .then((res) => {
          if (id !== requestRef.current) return;
          setData(res);
          setOverrides(new Map());
          setLoad({ status: "ready" });
        })
        .catch((err: unknown) => {
          if (id !== requestRef.current) return;
          if (quiet) toast.error(actionErrorMessage(err, t("khongTaiDuoc")));
          else setLoad({ status: "error", message: actionErrorMessage(err, t("khongTaiDuoc")) });
        });
    },
    [t],
  );
  const reload = useCallback((quiet = true) => fetchData({ view: prefs.view, anchor }, quiet), [fetchData, prefs.view, anchor]);

  const goTo = (next: Ymd) => {
    setAnchor(next);
    setCalMonth(monthStart(next));
    fetchData({ view: prefs.view, anchor: next }, false);
  };
  const changeView = (view: PlanView) => {
    updatePrefs({ view });
    fetchData({ view, anchor }, false);
  };
  const step = (dir: -1 | 1) => goTo(shiftAnchor(prefs.view, anchor, dir));
  const goToday = () => goTo(data.today);
  const stepCalMonth = useCallback((dir: -1 | 1) => setCalMonth((m) => addMonths(m, dir)), []);

  // Việc đổi trạng thái ở máy khác / quay lại tab → tải lại ngầm (như Công việc V3).
  useTaskStatusSync({
    itemIds: [...data.entries.map((e) => e.id), opened?.workItemId],
    reload: () => reload(true),
    enabled: load.status === "ready",
  });

  // ---------- Dữ liệu đang hiện ----------
  const now = useMemo(() => new Date(data.loadedAt), [data.loadedAt]);
  const range = useMemo(() => planRange(data.view, data.anchor), [data.view, data.anchor]);
  const entries = useMemo(() => withStatusOverrides(data.entries, entryKey, overrides), [data.entries, overrides]);
  const shown = useMemo(() => viewPeopleWork(entries, filter, range, data.today, now), [entries, filter, range, data.today, now]);
  const groups = useMemo(() => groupPeopleWork(shown, data.today, now), [shown, data.today, now]);
  const allGroups = useMemo(() => (groups.backlog ? [...groups.pic, groups.backlog] : groups.pic), [groups]);
  const marked = useMemo(() => peopleWorkMarkedDays(viewPeopleWork(entries, DEFAULT_PEOPLE_WORK_FILTER, range, data.today, now).dated), [entries, range, data.today, now]);
  const filtered = isPeopleWorkFiltered(filter);
  const patch = (p: Partial<PeopleWorkFilter>) => setFilter((cur) => ({ ...cur, ...p }));

  // ---------- Đổi trạng thái ----------
  const override = useCallback((key: string, status: WorkItemStatus | null) => {
    setOverrides((cur) => {
      const next = new Map(cur);
      if (status) next.set(key, status);
      else next.delete(key);
      return next;
    });
  }, []);
  const tickHandlers = useCallback(
    (entry: MyWorkEntry): CompleteTaskHandlers => ({
      onCompleted: (change) => {
        override(entryKey(entry), change.to);
        reload(true);
      },
      onUndone: (change) => {
        override(entryKey(entry), change.to);
        reload(true);
      },
      onEvidence: () => setOpened(entry),
    }),
    [override, reload],
  );
  const saveMove = useCallback(
    async (entry: MyWorkEntry, to: KanbanColumn, reason?: string) => {
      const key = entryKey(entry);
      setKanbanBusy((cur) => new Set(cur).add(key));
      override(key, to);
      try {
        await movePeopleWorkTask({ id: entry.id, status: to, blockedReason: reason ?? null });
        toast.success(tKanban("daChuyen", { title: entry.title, status: statusLabel[to] }));
        reload(true);
      } catch (err) {
        override(key, null);
        toast.error(actionErrorMessage(err, tKanban("chuaDoiDuoc")));
      } finally {
        setKanbanBusy((cur) => {
          const next = new Set(cur);
          next.delete(key);
          return next;
        });
      }
    },
    [override, reload, tKanban, statusLabel],
  );
  const moveKanban = useCallback(
    (entry: MyWorkEntry, to: KanbanColumn) => {
      if (!canEdit || entry.kind !== "item") return;
      const check = kanbanMoveCheck({ kind: entry.kind, status: entry.status, needsApproval: entry.needsApproval ?? false }, to);
      if (check.kind === "same") return;
      if (check.kind === "denied") {
        toast.error(check.reason === "needsApproval" ? tKanban("canDuyet") : tKanban("viecConTrangThai"));
        return;
      }
      if (check.kind === "reason") {
        setBlockedAsk(entry);
        return;
      }
      void saveMove(entry, to);
    },
    [canEdit, saveMove, tKanban],
  );
  const onDetailChanged = useCallback(
    (entry: MyWorkEntry, change: TaskStatusChange) => {
      if (change.task.kind === entry.kind && change.task.id === entry.id) override(entryKey(entry), change.status);
      reload(true);
    },
    [override, reload],
  );

  const toggleGroup = (key: string) =>
    setCollapsed((cur) => {
      const next = new Set(cur);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  const expandAll = () => setCollapsed(new Set());
  const collapseAll = () => setCollapsed(new Set(allGroups.map((g) => g.key)));

  // ---------- Hiển thị (badge như FIN) ----------
  const creatorText = (c: ClientWorkCreator) => clientWorkCreatorLabel(c, (key, values) => tWork(`nguonTao.${key}`, values));
  const statusChip = (e: MyWorkEntry) => {
    const waiting = e.kind === "item" && isV3WaitingEntry(e);
    const tone = e.status === "DONE" ? "donechip" : waiting ? "paused" : e.status === "IN_REVIEW" ? "review" : "";
    return <span className={cn("chip", tone)}>{statusLabel[waiting ? "BLOCKED" : e.status]}</span>;
  };
  const priorityChip = (p: Priority) => <span className={cn("chip", PRIORITY_CODE[p])}>{PRIORITY_CODE[p]}</span>;
  const lateOf = (e: MyWorkEntry) => isPeopleWorkOverdue(e, now);
  const deadlineCell = (e: MyWorkEntry) => {
    if (!e.deadline) return <span className="meta">—</span>;
    const late = lateOf(e);
    return (
      <span className={late ? "red" : undefined} title={late ? tFin("quaHan") : undefined}>
        {ddmm(e.deadline)}
      </span>
    );
  };
  const tick = (e: MyWorkEntry) => (canEdit ? <TaskTick entry={e} handlers={tickHandlers(e)} /> : null);

  const rowsOf = (rows: readonly PeopleWorkEntry[]) =>
    rows.map((e) => (
      <tr key={e.id} data-task-id={e.id} data-detail data-late={lateOf(e) || undefined} onClick={() => setOpened(e)}>
        <td className="taskcell">
          <div className="taskline">
            {tick(e)}
            <div className="taskname">
              <button
                type="button"
                className="open"
                onClick={(ev) => {
                  ev.stopPropagation();
                  setOpened(e);
                }}
                aria-label={tWork("moChiTiet", { title: e.title })}
              >
                {e.title}
              </button>
              {e.creator && (
                <>
                  <br />
                  <span className="chip source">{creatorText(e.creator)}</span>
                </>
              )}
            </div>
          </div>
        </td>
        <td>{statusChip(e)}</td>
        <td>{priorityChip(e.priority)}</td>
        <td>{deadlineCell(e)}</td>
        <td className="meta">{e.key ?? "—"}</td>
      </tr>
    ));

  const groupSection = (g: ClientWorkGroup<PeopleWorkEntry>) => {
    const isOpen = !collapsed.has(g.key);
    const isBacklog = g.key === PEOPLE_BACKLOG_KEY;
    const title = isBacklog ? t("backlog") : (g.name ?? tFin("chuaGiao"));
    return (
      <section key={g.key} data-group={isBacklog ? "backlog" : "pic"} className={cn(isBacklog && "backloggroup")}>
        <button type="button" className="grouphead" aria-expanded={isOpen} aria-label={tWork("thuNhom", { name: title })} onClick={() => toggleGroup(g.key)}>
          <span className="pichead">
            <span aria-hidden>{isOpen ? "▾" : "▸"}</span>
            {!isBacklog && (
              <span className="avatar" aria-hidden>
                {g.name ? finInitials(g.name) : "?"}
              </span>
            )}
            <span>{title}</span>
            {isBacklog && <span className="meta backloghint">{t("backlogGoiY")}</span>}
          </span>
          <span>{tFin("nhomXong", { done: g.done, total: g.total })}</span>
        </button>
        {isOpen && (
          <div className="tablewrap">
            <table aria-label={tFin("bangAria", { name: title })}>
              <thead>
                <tr>
                  <th>{tFin("col.task")}</th>
                  <th>{tFin("col.status")}</th>
                  <th>{tFin("col.priority")}</th>
                  <th>{tFin("col.deadline")}</th>
                  <th>{tFin("col.code")}</th>
                </tr>
              </thead>
              <tbody>{rowsOf(g.rows)}</tbody>
            </table>
          </div>
        )}
      </section>
    );
  };

  // OGS-437: điện thoại — khối của bảng dùng chung (đầu nhóm PIC như My Work, chữ "x/y xong" giữ như tab); nhóm Backlog ở cuối.
  const mobileBlocks: WorkRowsBlock[] = allGroups.map((g) => {
    const isBacklog = g.key === PEOPLE_BACKLOG_KEY;
    return {
      key: g.key,
      kind: isBacklog ? "backlog" : "pic",
      head: isBacklog
        ? { name: t("backlog"), avatar: null, color: WORK_BLOCK_NEUTRAL, hint: t("backlogGoiY") }
        : { name: g.name ?? tFin("chuaGiao"), avatar: g.name ? getInitials(g.name) : "?", color: WORK_BLOCK_NEUTRAL },
      count: tFin("nhomXong", { done: g.done, total: g.total }),
      rows: g.rows.map((e) => ({ entry: e })),
    };
  });

  const listBody = (
    <>
      <div data-people-work-list className="max-[900px]:hidden">
        {allGroups.map(groupSection)}
      </div>
      <div className="min-[901px]:hidden" data-people-work-list-mobile>
        <WorkRowsTable
          blocks={mobileBlocks}
          collapsed={collapsed}
          onToggle={toggleGroup}
          today={data.today}
          now={now}
          activeKey={opened ? entryKey(opened) : null}
          onOpen={setOpened}
          complete={tickHandlers}
          touch
          columns={{ brand: null }}
          tick={canEdit}
          rowOpens
          waitingAsBlocked
          overdueOf={isPeopleWorkOverdue}
          fitHead
        />
      </div>
    </>
  );

  const byDay = useMemo(() => clientWorkByDay(shown.dated), [shown.dated]);
  const calDays = useMemo(() => clientWorkCalendarDays(data.view, data.anchor), [data.view, data.anchor]);
  const calendarBody = (
    <div data-people-work-calendar>
      <div className="calhead">
        <h3>{tWork("lichTieuDe", { month: data.anchor.slice(5, 7), year: data.anchor.slice(0, 4) })}</h3>
        <span className="meta">{tWork("lichGoiY")}</span>
      </div>
      <div className="month" role="grid" aria-label={tWork("lichAria")}>
        {DOW.map((d) => (
          <div key={d} className="dow" role="columnheader">
            {tWork(`thu.${d}`)}
          </div>
        ))}
        {calDays.map(({ day, inPeriod }) => (
          <div key={day} role="gridcell" className={cn("day", day === data.today && "today", !inPeriod && "out")} data-day={day}>
            <b>{Number(day.slice(8, 10))}</b>
            {(byDay.get(day) ?? []).map((e) => (
              <button key={e.id} type="button" className={cn(e.status === "DONE" && "done", lateOf(e) && "red")} onClick={() => setOpened(e)} title={e.title}>
                {e.title}
              </button>
            ))}
          </div>
        ))}
      </div>
    </div>
  );

  const kanbanColumns = useMemo(() => buildV3Kanban({ dated: shown.dated.map((d) => d.entry), noDate: [], card: "all" }, now), [shown.dated, now]);

  let body;
  if (load.status === "loading") body = <ScreenLoading variant="table" rows={6} className="m-4" />;
  else if (load.status === "error") body = <ScreenError message={load.message} onRetry={() => reload(false)} className="m-4" />;
  else if (shown.dated.length === 0 && shown.backlog.length === 0) {
    body = (
      <div className="emptybox">
        <ScreenEmpty
          title={filtered ? t("trongLoc") : t("trong")}
          action={
            filtered ? (
              <button type="button" className="mini" onClick={() => setFilter(DEFAULT_PEOPLE_WORK_FILTER)}>
                {tWork("xoaLoc")}
              </button>
            ) : undefined
          }
        />
      </div>
    );
  } else if (prefs.mode === "kanban")
    body = (
      <WorkKanban
        columns={kanbanColumns}
        today={data.today}
        now={now}
        activeKey={opened ? entryKey(opened) : null}
        busyKeys={kanbanBusy}
        doneHidden={filter.card !== "all" && filter.card !== "done"}
        onShowAll={() => patch({ card: "all" })}
        onOpen={setOpened}
        onMove={moveKanban}
        readOnly={!canEdit}
      />
    );
  else if (prefs.mode === "calendar") body = calendarBody;
  else body = listBody;

  const busy = load.status === "loading";
  const cardHint = (card: FinWorkCard) =>
    card === "done" ? tFin("phanTramXong", { percent: data.progress.percent }) : card === "overdue" ? tFin("goiYQuaHan") : tWork("bamDeLoc");
  const progress = data.progress;
  const progressText = t("tienDoSo", { done: progress.done, total: progress.total, percent: progress.percent });
  // OGS-437: dòng "Nguồn tạo" ở màn chi tiết điện thoại.
  const openedEntry = opened ? data.entries.find((e) => e.id === opened.id) : undefined;
  const openedCreator = openedEntry?.creator ? creatorText(openedEntry.creator) : null;

  return (
    <div className="cswork finwork peoplework" data-people-work aria-label={t("aria")}>
      <div className="periodbar" aria-label={tWork("kyAria")} role="group">
        <PlanStepper view={prefs.view} anchor={anchor} today={data.today} disabled={busy} onStep={step} onToday={goToday} alwaysToday />
        <PeriodToggle value={prefs.view} onChange={changeView} disabled={busy} />
      </div>

      <div className="pwlayout">
        <aside className="pwside" aria-label={t("lichNhoAria")} data-people-work-side>
          <MiniMonthCalendar
            month={calMonth}
            today={data.today}
            selected={anchor}
            range={range}
            marked={marked}
            load={busy ? "loading" : load.status === "error" ? "error" : "ready"}
            onMonth={stepCalMonth}
            onPick={goTo}
          />
        </aside>

        <div className="pwmain">
          <KpiFitGroup className="stats" role="group" aria-label={tWork("cardsAria")} aria-busy={busy || undefined}>
            {FIN_WORK_CARDS.map((card) => {
              const on = filter.card === card;
              return (
                <button
                  key={card}
                  type="button"
                  className={cn("stat", on && "active", card === "overdue" && data.counts.overdue > 0 && "warn")}
                  aria-pressed={on}
                  data-tstatus={card}
                  onClick={() => patch({ card: on ? "all" : card })}
                >
                  <span>{tFin(`card.${card}`)}</span>
                  <strong data-kpi-fit="">{data.counts[card]}</strong>
                  <small>
                    <KeepTogether>{cardHint(card)}</KeepTogether>
                  </small>
                </button>
              );
            })}
          </KpiFitGroup>

          <div className="panel">
            <div className="panelhead">
              <div>
                <h2>{t("tieuDe")}</h2>
                <p className="sub">{t("moTa")}</p>
              </div>
              <div className="acts">
                {prefs.mode === "list" && allGroups.length > 0 && load.status === "ready" && (
                  <>
                    <button type="button" className="mini" onClick={expandAll} data-people-expand-all>
                      {tFin("moTatCa")}
                    </button>
                    <button type="button" className="mini" onClick={collapseAll} data-people-collapse-all>
                      {tFin("thuTatCa")}
                    </button>
                  </>
                )}
                <div className="seg" role="group" aria-label={tWork("cheDoXem")}>
                  {PEOPLE_WORK_MODES.map((mode) => (
                    <button key={mode} type="button" className={cn(prefs.mode === mode && "on")} aria-pressed={prefs.mode === mode} onClick={() => updatePrefs({ mode })}>
                      {tWork(`mode.${mode}`)}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Máy tính (≥ 901px): hàng lọc cũ. Điện thoại: WorkTabMobileBar bên dưới. */}
            <div className="max-[900px]:hidden">
              <div className="filters">
                <input
                  className="search"
                  type="search"
                  value={filter.search}
                  onChange={(e) => patch({ search: e.target.value })}
                  placeholder={tWork("timViec")}
                  aria-label={tWork("timViecAria")}
                />
                <div className="fsel">
                  <CustomSelect
                    value={filter.status}
                    onChange={(v) => patch({ status: isClientWorkStatusFilter(v) ? v : "all" })}
                    options={CLIENT_WORK_STATUS_FILTERS.map((s) => ({ value: s, label: tWork(`trangThai.${s}`) }))}
                    aria-label={tWork("trangThaiAria")}
                  />
                </div>
                <div className="fsel">
                  <CustomSelect
                    value={filter.priority}
                    onChange={(v) => patch({ priority: isFinPriorityFilter(v) ? v : FIN_ALL })}
                    options={[{ value: FIN_ALL, label: tFin("locUuTien.all") }, ...FIN_PRIORITIES.map((p) => ({ value: p, label: tFin(`locUuTien.${p}`) }))]}
                    aria-label={tFin("locUuTienAria")}
                  />
                </div>
                {canEdit && (
                  <button type="button" className="mini primary" onClick={() => setCreating(true)} data-work-create>
                    {tWork("taoViec")}
                  </button>
                )}
              </div>
            </div>
            <WorkTabMobileBar
              search={filter.search}
              onSearch={(search) => patch({ search })}
              placeholder={tWork("timViec")}
              ariaLabel={tWork("timViecAria")}
              filtersId={filtersId}
              filtersOpen={filtersOpen}
              onFiltersOpen={setFiltersOpen}
              filterCount={countChangedFilters([
                [filter.status, DEFAULT_PEOPLE_WORK_FILTER.status],
                [filter.priority, DEFAULT_PEOPLE_WORK_FILTER.priority],
              ])}
              onReset={() => patch({ status: DEFAULT_PEOPLE_WORK_FILTER.status, priority: DEFAULT_PEOPLE_WORK_FILTER.priority })}
              actions={
                canEdit ? (
                  <button type="button" onClick={() => setCreating(true)} aria-haspopup="dialog" className={cn(MT_BUTTON_PRIMARY, "h-11 justify-center text-[14px]")} data-work-create-mobile>
                    {tWork("taoViec")}
                  </button>
                ) : undefined
              }
            >
              <WorkFilterCell label={tWork("trangThaiAria")}>
                <CustomSelect
                  value={filter.status}
                  onChange={(v) => patch({ status: isClientWorkStatusFilter(v) ? v : "all" })}
                  options={CLIENT_WORK_STATUS_FILTERS.map((s) => ({ value: s, label: tWork(`trangThai.${s}`) }))}
                  aria-label={tWork("trangThaiAria")}
                />
              </WorkFilterCell>
              <WorkFilterCell label={tFin("locUuTienAria")}>
                <CustomSelect
                  value={filter.priority}
                  onChange={(v) => patch({ priority: isFinPriorityFilter(v) ? v : FIN_ALL })}
                  options={[{ value: FIN_ALL, label: tFin("locUuTien.all") }, ...FIN_PRIORITIES.map((p) => ({ value: p, label: tFin(`locUuTien.${p}`) }))]}
                  aria-label={tFin("locUuTienAria")}
                />
              </WorkFilterCell>
            </WorkTabMobileBar>

            <div className="weekly" role="group" aria-label={t("tienDoAria")} data-people-progress>
              <div className="weeklyhead">
                <span>{t("tienDoTieuDe", { start: ddmm(range.start), end: ddmm(range.end) })}</span>
                <b>{progressText}</b>
              </div>
              <div className="weeklybar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress.percent} aria-label={progressText}>
                <span style={{ width: `${progress.percent}%` }} />
              </div>
            </div>

            {body}
            {load.status === "ready" && prefs.mode !== "list" && shown.backlog.length > 0 && (
              <p className="note" data-work-nodate>
                {t("backlogNgoaiDanhSach", { n: shown.backlog.length })}
              </p>
            )}
            {data.truncated && load.status === "ready" && <p className="note">{tWork("dangHienDau", { n: data.entries.length })}</p>}
            {!canEdit && load.status === "ready" && <p className="note">{t("chiXem")}</p>}
          </div>
        </div>
      </div>

      {creating && canEdit && (
        <QuickCreateDialog
          onClose={() => setCreating(false)}
          onCreated={(created) => {
            toast.success(tWork("daTaoViec", { code: created.code }));
            reload(true);
          }}
          onCreatedBatch={() => reload(true)}
          prefill={{ area: "PEOPLE" }}
        />
      )}
      <BlockedReasonDialog
        open={blockedAsk !== null}
        title={tV3("chuyenSangDangCho")}
        reasonLabel={tV3("lyDoDangCho")}
        onCancel={() => setBlockedAsk(null)}
        onConfirm={(reason) => {
          const entry = blockedAsk;
          setBlockedAsk(null);
          if (entry) void saveMove(entry, "BLOCKED", reason);
        }}
      />
      {isMobile && opened ? (
        <MyTaskMobileDetail
          key={entryKey(opened)}
          entry={opened}
          today={data.today}
          onClose={() => setOpened(null)}
          onChanged={onDetailChanged}
          onDueChanged={() => reload(true)}
          complete={canEdit ? tickHandlers : undefined}
          readOnlyReason={canEdit ? null : t("chiXem")}
          creator={openedCreator}
        />
      ) : (
        <MyTaskDrawer
          entry={opened}
          today={data.today}
          onClose={() => setOpened(null)}
          onChanged={onDetailChanged}
          onDueChanged={() => reload(true)}
          complete={canEdit ? tickHandlers : undefined}
          readOnlyReason={canEdit ? null : t("chiXem")}
        />
      )}
    </div>
  );
}
