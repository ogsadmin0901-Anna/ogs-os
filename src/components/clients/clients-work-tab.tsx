"use client";

import "./clients-work.css";
import Link from "next/link";
import { Fragment, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import type { Priority, WorkItemStatus } from "@prisma/client";
import { getClientWork, moveClientWorkTask } from "@/actions/clients-work";
import { actionErrorMessage } from "@/lib/action-error";
import type { Ymd } from "@/lib/calendar-time";
import { GROWTH_SOURCE_LABEL } from "@/lib/crm/growth-source-model";
import { applyTemplateHref, type ClientsActions } from "@/lib/crm/clients-screen-model";
import {
  CLIENT_WORK_CARDS,
  CLIENT_WORK_CHIPS,
  CLIENT_WORK_GROUP_BYS,
  CLIENT_WORK_PREFS_COOKIE,
  CLIENT_WORK_STATUS_FILTERS,
  applySourceOf,
  clientWorkByDay,
  clientWorkCalendarDays,
  clientWorkCreatorLabel,
  clientWorkDonePercent,
  createSourceOf,
  groupClientWork,
  isClientWorkGroupBy,
  isClientWorkNarrowed,
  isClientWorkStatusFilter,
  serializeClientWorkPrefs,
  viewClientWork,
  type ClientWorkCard,
  type ClientWorkChip,
  type ClientWorkCreator,
  type ClientWorkEntry,
  type ClientWorkPrefs,
  type ClientWorkStatusFilter,
} from "@/lib/crm/clients-work-model";
import type { ClientWorkLoad } from "@/lib/crm/clients-work-server";
import { isOverdueEntry, planRange, shiftAnchor, type PlanView } from "@/lib/my-work-plan-model";
import { buildV3Kanban, isV3WaitingEntry, kanbanMoveCheck, type KanbanColumn, type V3Mode } from "@/lib/my-work-v3-model";
import { ddmm } from "@/lib/my-work-space-model";
import { MY_WORK_MOBILE_QUERY } from "@/lib/my-work-mobile-model";
import type { MyWorkEntry } from "@/lib/my-work-types";
import { CustomSelect } from "@/components/custom-select";
import { ScreenEmpty, ScreenError, ScreenLoading } from "@/components/screen-state";
import { QuickCreateDialog } from "@/components/quick-create/quick-create-button";
import { BlockedReasonDialog } from "@/components/spaces/task-fields/blocked-reason-dialog";
import { useMediaQuery } from "@/components/spaces/calendar/calendar-hooks";
import { offerParentClose } from "@/components/parent-close/parent-close-store";
import { useTaskStatusSync } from "@/hooks/use-task-status-sync";
import type { CompleteTaskHandlers } from "@/components/complete-task/use-complete-task";
import type { TaskStatusChange } from "@/components/spaces/calendar/use-task-detail";
import { TaskTick } from "@/components/my-tasks/my-task-tick";
import { WorkKanban } from "@/components/my-tasks/work-v3-kanban";
import { MyTaskDrawer } from "@/components/my-tasks/my-task-drawer";
import { MyTaskMobileDetail } from "@/components/my-tasks/my-task-mobile-detail";
import { PeriodToggle, PlanStepper } from "@/components/my-tasks/my-work-plan";
import { V3_STATUS_LABEL, WORK_BLOCK_NEUTRAL, WorkRowsTable, type WorkRowsBlock } from "@/components/my-tasks/work-v3";
import { WorkTabMobileBar } from "@/components/my-tasks/work-tab-mobile";
import { WorkFilterCell } from "@/components/my-tasks/my-tasks-mobile-filters";
import { countChangedFilters } from "@/components/my-tasks/work-table-model";
import { MT_BUTTON, MT_BUTTON_PRIMARY } from "@/components/my-tasks/work-v3-style";
import { getInitials } from "@/lib/initials";
import { entryKey } from "@/components/my-tasks/my-work-cards-model";
import { useClientsMainAction } from "@/components/clients/clients-nav";
import { LiveScheduleCard } from "@/components/clients/clients-commerce-tab";
import { KpiFitGroup } from "@/components/os/kpi-fit-group";
import { KeepTogether } from "@/components/os/keep-together";
import { cn } from "@/lib/utils";

// OGS-360 — Tab 4 "Công việc" của Client Studio V3 (mockup Tab 4 — Thiên An dán 28/12, bình luận 1/2 HTML + 2/2 CSS; CSS: clients-work.css).
// Màn Công việc V3 thu về 1 khách (khách đang chọn ở ô Phạm vi khách hàng; "Tất cả" = mọi khách trong phạm vi):
//  - Thanh kỳ (Ngày / Tuần / Tháng, ‹ › Hôm nay — component của Công việc V3) · 4 thẻ số · panel "Công việc khách hàng" (List / Kanban / Lịch)
//    · hàng 9 chip dịch vụ · ô tìm + Trạng thái + Nhóm + "＋ Tạo việc" + "Áp mẫu" · List nhóm theo PIC / Brand (đầu nhóm "x/y xong", bấm để
//    thu / mở), bảng 7 cột, thẻ .mobilecard ở điện thoại · Kanban của V3 · Lịch lưới .month · thẻ "Lịch Livestream" ở chip Livestream.
//  - Số trên thẻ / chip = bảng 4×9 máy chủ đếm (clients-work-model.ts); thẻ hiện số theo chip đang chọn, chip theo thẻ đang chọn. Ô tìm / Trạng
//    thái / Nhóm chỉ lọc dòng, không đổi số. Tick / kéo / tạo việc → đổi tại chỗ rồi tải lại số từ máy chủ. List / Kanban / Lịch chỉ hiện việc
//    có ngày trong kỳ (đúng số trên thẻ — AC2); việc chưa có ngày chỉ báo 1 dòng "N việc chưa có ngày · không tính vào số".
//  - Lựa chọn (thẻ, chip, chế độ, nhóm, kỳ) lưu ở cookie riêng của tab (CLIENT_WORK_PREFS_COOKIE) — không đụng lựa chọn của /calendar. Link cũ
//    ?service=S mở chip S (máy chủ đã đọc), rồi bỏ khỏi URL để lần sau theo lựa chọn đã lưu.
//  - Người chỉ xem (can.editWork / createTask = false — hiện chỉ bot; Tài chính được tạo / sửa từ Anna 29/12): không ô tick, không "＋ Tạo việc" / "Áp mẫu", Kanban không kéo, chi tiết việc
//    (drawer / màn điện thoại) khoá đổi trạng thái / hạn và ẩn nút Hoàn thành.
//  - Thẻ "Lịch Livestream" giữ như tab Vận hành cũ: chỉ hiện ở chip Livestream, dưới panel.
// OGS-437 — điện thoại (≤ 900px): List = bảng 1 dòng / việc dùng chung với My Work (WorkRowsTable — 7 cột, ô Brand chỉ tên nhãn, việc con
// thụt vào "↳" ngay dưới việc cha, chỉ bấm tên / mã mới mở chi tiết), thay thẻ .mobilecard; ô tìm + nút "Bộ lọc" (Trạng thái, Nhóm theo) +
// hàng Tạo việc / Áp mẫu riêng (WorkTabMobileBar). Hàng chip dịch vụ giữ nguyên. Nhãn nguồn tạo không hiện trên dòng — màn chi tiết có
// dòng "Nguồn tạo". Máy tính giữ bảng cũ.

const PRIORITY_CODE: Record<Priority, string> = { CRITICAL: "P0", HIGH: "P1", MEDIUM: "P2", LOW: "P3" };
const ONE_YEAR = 60 * 60 * 24 * 365;

type Load = { status: "ready" } | { status: "loading" } | { status: "error"; message: string };

export interface ClientsWorkTabProps {
  spaceId: string;
  /** Khách đang chọn; null = Tất cả khách trong phạm vi. */
  customerId: string | null;
  hasCustomers: boolean;
  initial: ClientWorkLoad;
  prefs: ClientWorkPrefs;
  /** ?service= có trên URL (đã áp vào prefs.chip) → bỏ khỏi URL sau khi mở. */
  fromServiceLink: boolean;
  /** Ô Trạng thái chọn sẵn (OGS-358: link ?status= từ Tiến độ công việc của Client 360); mặc định Mọi trạng thái. */
  initialStatus?: ClientWorkStatusFilter;
  can: Pick<ClientsActions, "createTask" | "applyTemplate" | "editWork">;
}

function writePrefsCookie(p: ClientWorkPrefs) {
  document.cookie = `${CLIENT_WORK_PREFS_COOKIE}=${serializeClientWorkPrefs(p)}; path=/; max-age=${ONE_YEAR}; samesite=lax`;
}

export function ClientsWorkTab({ spaceId, customerId, hasCustomers, initial, prefs: initialPrefs, fromServiceLink, initialStatus = "all", can }: ClientsWorkTabProps) {
  const t = useTranslations("components.clients.work");
  const tStudio = useTranslations("components.clients.studio");
  const tKanban = useTranslations("components.myTasks.workV3.kanban");
  const tV3 = useTranslations("components.myTasks.workV3");
  const tFormat = useTranslations("components.myTasks.myWorkFormat");
  const statusLabel = useMemo(() => V3_STATUS_LABEL(tFormat, tV3), [tFormat, tV3]);
  const isMobile = useMediaQuery(MY_WORK_MOBILE_QUERY, false);

  const [prefs, setPrefs] = useState<ClientWorkPrefs>(initialPrefs);
  const [anchor, setAnchor] = useState<Ymd>(initial.anchor);
  const [data, setData] = useState(initial);
  const [load, setLoad] = useState<Load>({ status: "ready" });
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<ClientWorkStatusFilter>(initialStatus);
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const [overrides, setOverrides] = useState<ReadonlyMap<string, WorkItemStatus>>(new Map());
  const [opened, setOpened] = useState<MyWorkEntry | null>(null);
  const [creating, setCreating] = useState(false);
  const [kanbanBusy, setKanbanBusy] = useState<ReadonlySet<string>>(new Set());
  const [blockedAsk, setBlockedAsk] = useState<MyWorkEntry | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const filtersId = useId();
  const requestRef = useRef(0);

  // Link cũ ?service=S: chip đã chọn ở máy chủ → lưu lại + bỏ ?service khỏi URL (đổi chip sau đó không bị link cũ đè khi tải lại).
  useEffect(() => {
    if (!fromServiceLink) return;
    writePrefsCookie(initialPrefs);
    const url = new URL(window.location.href);
    url.searchParams.delete("service");
    window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
  }, [fromServiceLink, initialPrefs]);

  const updatePrefs = useCallback((patch: Partial<ClientWorkPrefs>) => {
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
      getClientWork({ spaceId, customerId, view: next.view, anchor: next.anchor })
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
    [spaceId, customerId, t],
  );
  const reload = useCallback((quiet = true) => fetchData({ view: prefs.view, anchor }, quiet), [fetchData, prefs.view, anchor]);

  const changeView = (view: PlanView) => {
    updatePrefs({ view });
    fetchData({ view, anchor }, false);
  };
  const step = (dir: -1 | 1) => {
    const next = shiftAnchor(prefs.view, anchor, dir);
    setAnchor(next);
    fetchData({ view: prefs.view, anchor: next }, false);
  };
  const goToday = () => {
    setAnchor(data.today);
    fetchData({ view: prefs.view, anchor: data.today }, false);
  };

  // Việc đổi trạng thái ở máy khác / quay lại tab → tải lại ngầm (như Công việc V3 — OGS-314).
  useTaskStatusSync({
    itemIds: [...data.entries.map((e) => e.id), opened?.workItemId],
    reload: () => reload(true),
    enabled: load.status === "ready",
  });

  const openCreate = useCallback(() => setCreating(true), []);
  useClientsMainAction("createTask", openCreate);

  // ---------- Dữ liệu đang hiện ----------
  const now = useMemo(() => new Date(data.loadedAt), [data.loadedAt]);
  const range = useMemo(() => planRange(data.view, data.anchor), [data.view, data.anchor]);
  const entries = useMemo(
    () =>
      overrides.size === 0
        ? data.entries
        : data.entries.map((e) => {
            const s = overrides.get(entryKey(e));
            const subtasks = e.subtasks.map((sub) => {
              const ss = overrides.get(entryKey(sub));
              return ss ? { ...sub, status: ss } : sub;
            });
            return { ...e, status: s ?? e.status, subtasks };
          }),
    [data.entries, overrides],
  );
  const filter = { card: prefs.card, chip: prefs.chip, search, status: statusFilter };
  const shown = useMemo(
    () => viewClientWork(entries, { card: prefs.card, chip: prefs.chip, search, status: statusFilter }, range, data.today),
    [entries, prefs.card, prefs.chip, search, statusFilter, range, data.today],
  );
  const groups = useMemo(() => groupClientWork(shown, prefs.groupBy, now), [shown, prefs.groupBy, now]);
  // Chỉ việc có ngày trong kỳ (đúng số thẻ × chip); việc chưa có ngày chỉ báo số ở dòng dưới.
  const rowCount = shown.dated.length;
  const narrowed = isClientWorkNarrowed(filter);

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
        const res = await moveClientWorkTask({ spaceId, customerId, kind: entry.kind, id: entry.id, status: to, blockedReason: reason ?? null });
        toast.success(tKanban("daChuyen", { title: entry.title, status: statusLabel[to] }));
        offerParentClose(res.parentReadyToClose);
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
    [spaceId, customerId, override, reload, tKanban, statusLabel],
  );
  const moveKanban = useCallback(
    (entry: MyWorkEntry, to: KanbanColumn) => {
      if (!can.editWork) return;
      const check = kanbanMoveCheck({ kind: entry.kind, status: entry.status, needsApproval: entry.kind === "item" ? entry.needsApproval : false }, to);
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
    [can.editWork, saveMove, tKanban],
  );
  const onDetailChanged = useCallback(
    (entry: MyWorkEntry, change: TaskStatusChange) => {
      if (change.task.kind === entry.kind && change.task.id === entry.id) override(entryKey(entry), change.status);
      reload(true);
    },
    [override, reload],
  );

  const clearFilters = () => {
    setSearch("");
    setStatusFilter("all");
    updatePrefs({ card: "total", chip: "all" });
  };
  const toggleGroup = (key: string) =>
    setCollapsed((cur) => {
      const next = new Set(cur);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  // ---------- Hiển thị ----------
  const chipLabel = (chip: ClientWorkChip) => (chip === "all" || chip === "other" ? t(`chip.${chip}`) : GROWTH_SOURCE_LABEL[chip]);
  const creatorText = (c: ClientWorkCreator) => clientWorkCreatorLabel(c, (key, values) => t(`nguonTao.${key}`, values));
  const statusChip = (e: MyWorkEntry) => {
    const waiting = e.kind === "item" && isV3WaitingEntry(e);
    const tone = e.status === "DONE" ? "donechip" : waiting ? "paused" : e.status === "IN_REVIEW" ? "review" : "";
    return <span className={cn("chip", tone)}>{statusLabel[waiting ? "BLOCKED" : e.status]}</span>;
  };
  const priorityChip = (p: Priority) => <span className={cn("chip", PRIORITY_CODE[p])}>{PRIORITY_CODE[p]}</span>;
  const deadlineCell = (e: MyWorkEntry) => {
    if (!e.deadline) return <span className="meta">—</span>;
    return <span className={isOverdueEntry(e, now) ? "late" : undefined}>{ddmm(e.deadline)}</span>;
  };
  const tick = (e: MyWorkEntry) => (can.editWork ? <TaskTick entry={e} handlers={tickHandlers(e)} /> : null);
  const groupTitle = (name: string | null, kind: string) =>
    name ?? (kind === "pic" ? t("chuaGiao") : kind === "brand" ? t("chuaCoNhan") : t("tatCaViec"));

  const rowsOf = (rows: readonly ClientWorkEntry[]) =>
    rows.map((e) => (
      <Fragment key={e.id}>
        <tr data-task-id={e.id}>
          <td className="tick">{tick(e)}</td>
          <td className="taskname">
            <button type="button" className="open" onClick={() => setOpened(e)} aria-label={t("moChiTiet", { title: e.title })}>
              {e.title}
            </button>
            {e.creator && (
              <>
                <br />
                <span className="chip source">{creatorText(e.creator)}</span>
              </>
            )}
          </td>
          <td>{e.brand?.name ?? <span className="meta">—</span>}</td>
          <td>{statusChip(e)}</td>
          <td>{priorityChip(e.priority)}</td>
          <td>{deadlineCell(e)}</td>
          <td className="meta">{e.key ?? "—"}</td>
        </tr>
        {e.subtasks.map((s) => (
          <tr key={s.id} className="subrow" data-subtask-id={s.id} aria-label={t("viecCon", { title: e.title })}>
            <td className="tick">{tick(s)}</td>
            <td className="taskname">
              <button type="button" className="open" onClick={() => setOpened(s)} aria-label={t("moChiTiet", { title: s.title })}>
                ↳ {s.title}
              </button>
            </td>
            <td />
            <td>{statusChip(s)}</td>
            <td>{priorityChip(s.priority)}</td>
            <td>{deadlineCell(s)}</td>
            <td />
          </tr>
        ))}
      </Fragment>
    ));

  // OGS-437: điện thoại — khối của bảng dùng chung (đầu nhóm như My Work, chữ "x/y xong" giữ như tab); việc con ngay dưới việc cha.
  const mobileBlocks: WorkRowsBlock[] = groups.map((g) => {
    const title = groupTitle(g.name, g.kind);
    return {
      key: g.key,
      kind: g.kind,
      head: g.kind === "none" ? null : { name: title, avatar: g.kind === "pic" ? (g.name ? getInitials(g.name) : "?") : null, color: WORK_BLOCK_NEUTRAL },
      count: t("nhomXong", { done: g.done, total: g.total }),
      rows: g.rows.flatMap((e) => [{ entry: e }, ...e.subtasks.map((s) => ({ entry: s, nested: true }))]),
    };
  });

  const listBody = (
    <>
      <div data-work-list className="max-[900px]:hidden">
        {groups.map((g) => {
          const showHead = g.kind !== "none";
          const isOpen = !collapsed.has(g.key);
          const title = groupTitle(g.name, g.kind);
          return (
            <section key={g.key} data-group={g.kind}>
              {showHead && (
                <button type="button" className="grouphead" aria-expanded={isOpen} aria-label={t("thuNhom", { name: title })} onClick={() => toggleGroup(g.key)}>
                  <span>
                    {isOpen ? "▾" : "▸"} {title}
                  </span>
                  <span>{t("nhomXong", { done: g.done, total: g.total })}</span>
                </button>
              )}
              {isOpen && (
                <div className="tablewrap">
                  <table aria-label={t("bangAria")}>
                    <thead>
                      <tr>
                        <th className="tick">{t("col.tick")}</th>
                        <th>{t("col.ten")}</th>
                        <th>{t("col.brand")}</th>
                        <th>{t("col.status")}</th>
                        <th>{t("col.uuTien")}</th>
                        <th>{t("col.deadline")}</th>
                        <th>{t("col.ma")}</th>
                      </tr>
                    </thead>
                    <tbody>{rowsOf(g.rows)}</tbody>
                  </table>
                </div>
              )}
            </section>
          );
        })}
      </div>
      <div className="min-[901px]:hidden" data-work-list-mobile>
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
          columns={{ brand: "brand" }}
          tick={can.editWork}
          waitingAsBlocked
          fitHead
        />
      </div>
    </>
  );
  const byDay = useMemo(() => clientWorkByDay(shown.dated), [shown.dated]);
  const calDays = useMemo(() => clientWorkCalendarDays(data.view, data.anchor), [data.view, data.anchor]);
  const calendarBody = (
    <div data-work-calendar>
      <div className="calhead">
        <h3>{t("lichTieuDe", { month: data.anchor.slice(5, 7), year: data.anchor.slice(0, 4) })}</h3>
        <span className="meta">{t("lichGoiY")}</span>
      </div>
      <div className="month" role="grid" aria-label={t("lichAria")}>
        {(["1", "2", "3", "4", "5", "6", "7"] as const).map((d) => (
          <div key={d} className="dow" role="columnheader">
            {t(`thu.${d}`)}
          </div>
        ))}
        {calDays.map(({ day, inPeriod }) => (
          <div key={day} role="gridcell" className={cn("day", day === data.today && "today", !inPeriod && "out")} data-day={day}>
            <b>{Number(day.slice(8, 10))}</b>
            {(byDay.get(day) ?? []).map((e) => (
              <button key={e.id} type="button" className={cn(e.status === "DONE" && "done")} onClick={() => setOpened(e)} title={e.title}>
                {e.title}
              </button>
            ))}
          </div>
        ))}
      </div>
    </div>
  );

  const kanbanColumns = useMemo(
    () => buildV3Kanban({ dated: shown.dated.map((d) => d.entry), noDate: [], card: "all" }, now),
    [shown.dated, now],
  );

  let body;
  if (load.status === "loading") body = <ScreenLoading variant="table" rows={6} className="m-4" />;
  else if (load.status === "error") body = <ScreenError message={load.message} onRetry={() => reload(false)} className="m-4" />;
  else if (!hasCustomers) body = <ScreenEmpty title={tStudio("khongCoKhach")} className="m-4" />;
  else if (rowCount === 0) {
    const filtered = narrowed || prefs.card !== "total" || prefs.chip !== "all";
    body = (
      <div className="emptybox">
        <ScreenEmpty
          title={t("trong")}
          action={
            filtered ? (
              <button type="button" className="mini" onClick={clearFilters}>
                {t("xoaLoc")}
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
        doneHidden={prefs.card !== "total" && prefs.card !== "done"}
        onShowAll={() => updatePrefs({ card: "total" })}
        onOpen={setOpened}
        onMove={moveKanban}
        readOnly={!can.editWork}
      />
    );
  else if (prefs.mode === "calendar") body = calendarBody;
  else body = listBody;

  const createSource = createSourceOf(prefs.chip);
  // OGS-437: dòng "Nguồn tạo" ở màn chi tiết điện thoại (việc con không có nhãn nguồn tạo → "—").
  const openedEntry = opened?.kind === "item" ? data.entries.find((e) => e.id === opened.id) : undefined;
  const openedCreator = openedEntry?.creator ? creatorText(openedEntry.creator) : null;
  const busy = load.status === "loading";

  return (
    <div className="cswork" data-clients-work aria-label={t("aria")}>
      <div className="periodbar" aria-label={t("kyAria")} role="group">
        <PlanStepper view={prefs.view} anchor={anchor} today={data.today} disabled={busy} onStep={step} onToday={goToday} alwaysToday />
        <PeriodToggle value={prefs.view} onChange={changeView} disabled={busy} />
      </div>

      <KpiFitGroup className="stats" role="group" aria-label={t("cardsAria")} aria-busy={busy || undefined}>
        {CLIENT_WORK_CARDS.map((card: ClientWorkCard) => {
          const on = prefs.card === card;
          return (
            <button
              key={card}
              type="button"
              className={cn("stat", on && "active")}
              aria-pressed={on}
              data-tstatus={card}
              onClick={() => updatePrefs({ card })}
            >
              <span>{t(`card.${card}`)}</span>
              <strong data-kpi-fit="">{data.matrix[card][prefs.chip]}</strong>
              <small>
                <KeepTogether>{card === "done" ? t("phanTramXong", { percent: clientWorkDonePercent(data.matrix, prefs.chip) }) : t("bamDeLoc")}</KeepTogether>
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
          <div className="seg" role="group" aria-label={t("cheDoXem")}>
            {(["list", "kanban", "calendar"] as const satisfies readonly V3Mode[]).map((mode) => (
              <button key={mode} type="button" className={cn(prefs.mode === mode && "on")} aria-pressed={prefs.mode === mode} onClick={() => updatePrefs({ mode })}>
                {t(`mode.${mode}`)}
              </button>
            ))}
          </div>
        </div>

        <div className="chips" role="group" aria-label={t("chipsAria")}>
          {CLIENT_WORK_CHIPS.map((chip) => {
            const on = prefs.chip === chip;
            return (
              <button key={chip} type="button" className={cn(on && "on")} aria-pressed={on} data-chip={chip} onClick={() => updatePrefs({ chip })}>
                {chipLabel(chip)} <span className="service-count">{t("soViec", { n: data.matrix[prefs.card][chip] })}</span>
              </button>
            );
          })}
        </div>

        {/* Máy tính (≥ 901px): hàng lọc cũ. Điện thoại: WorkTabMobileBar bên dưới. */}
        <div className="max-[900px]:hidden">
          <div className="filters">
            <input
              className="search"
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t("timViec")}
              aria-label={t("timViecAria")}
            />
            <div className="fsel">
              <CustomSelect
                value={statusFilter}
                onChange={(v) => setStatusFilter(isClientWorkStatusFilter(v) ? v : "all")}
                options={CLIENT_WORK_STATUS_FILTERS.map((s) => ({ value: s, label: t(`trangThai.${s}`) }))}
                aria-label={t("trangThaiAria")}
              />
            </div>
            <div className="fsel">
              <CustomSelect
                value={prefs.groupBy}
                onChange={(v) => updatePrefs({ groupBy: isClientWorkGroupBy(v) ? v : "pic" })}
                options={CLIENT_WORK_GROUP_BYS.map((g) => ({ value: g, label: t(`nhom.${g}`) }))}
                aria-label={t("nhomAria")}
              />
            </div>
            {can.createTask && (
              <button type="button" className="mini primary" onClick={openCreate} data-work-create>
                {t("taoViec")}
              </button>
            )}
            {can.applyTemplate && (
              <Link href={applyTemplateHref(spaceId, applySourceOf(prefs.chip))} className="mini" data-work-apply>
                {t("apMau")}
              </Link>
            )}
          </div>
        </div>
        <WorkTabMobileBar
          search={search}
          onSearch={setSearch}
          placeholder={t("timViec")}
          ariaLabel={t("timViecAria")}
          filtersId={filtersId}
          filtersOpen={filtersOpen}
          onFiltersOpen={setFiltersOpen}
          filterCount={countChangedFilters([[statusFilter, "all"]])}
          onReset={() => setStatusFilter("all")}
          actions={
            can.createTask || can.applyTemplate ? (
              <>
                {can.createTask && (
                  <button type="button" onClick={openCreate} aria-haspopup="dialog" className={cn(MT_BUTTON_PRIMARY, "h-11 justify-center text-[14px]")} data-work-create-mobile>
                    {t("taoViec")}
                  </button>
                )}
                {can.applyTemplate && (
                  <Link href={applyTemplateHref(spaceId, applySourceOf(prefs.chip))} className={cn(MT_BUTTON, "h-11 justify-center text-[14px]")} data-work-apply-mobile>
                    {t("apMau")}
                  </Link>
                )}
              </>
            ) : undefined
          }
        >
          <WorkFilterCell label={t("trangThaiAria")}>
            <CustomSelect
              value={statusFilter}
              onChange={(v) => setStatusFilter(isClientWorkStatusFilter(v) ? v : "all")}
              options={CLIENT_WORK_STATUS_FILTERS.map((s) => ({ value: s, label: t(`trangThai.${s}`) }))}
              aria-label={t("trangThaiAria")}
            />
          </WorkFilterCell>
          <WorkFilterCell label={t("nhomAria")}>
            <CustomSelect
              value={prefs.groupBy}
              onChange={(v) => updatePrefs({ groupBy: isClientWorkGroupBy(v) ? v : "pic" })}
              options={CLIENT_WORK_GROUP_BYS.map((g) => ({ value: g, label: t(`nhom.${g}`) }))}
              aria-label={t("nhomAria")}
            />
          </WorkFilterCell>
        </WorkTabMobileBar>

        {body}
        {load.status === "ready" && shown.noDate.length > 0 && (
          <p className="note" data-work-nodate>
            {t("chuaCoNgay", { n: shown.noDate.length })}
          </p>
        )}
        {data.truncated && load.status === "ready" && <p className="note">{t("dangHienDau", { n: data.entries.length })}</p>}
        {!can.editWork && load.status === "ready" && <p className="note">{t("chiXem")}</p>}
      </div>

      {prefs.chip === "livestream" && <LiveScheduleCard shifts={data.liveShifts} />}

      {creating && can.createTask && (
        <QuickCreateDialog
          onClose={() => setCreating(false)}
          onCreated={(created) => {
            toast.success(t("daTaoViec", { code: created.code }));
            reload(true);
          }}
          onCreatedBatch={() => reload(true)}
          prefill={{ area: "CLIENTS", spaceId, customerId: customerId ?? undefined, sourceOfGrowth: createSource ?? undefined }}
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
          complete={can.editWork ? tickHandlers : undefined}
          readOnlyReason={can.editWork ? null : t("chiXem")}
          creator={openedCreator}
        />
      ) : (
        <MyTaskDrawer
          entry={opened}
          today={data.today}
          onClose={() => setOpened(null)}
          onChanged={onDetailChanged}
          onDueChanged={() => reload(true)}
          complete={can.editWork ? tickHandlers : undefined}
          readOnlyReason={can.editWork ? null : t("chiXem")}
        />
      )}
    </div>
  );
}
