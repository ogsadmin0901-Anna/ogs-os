"use client";

import "../clients/clients-work.css";
import "./fin-studio.css";
import { useCallback, useId, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import type { Priority, WorkItemStatus } from "@prisma/client";
import { getFinWork } from "@/actions/fin-work";
import { actionErrorMessage } from "@/lib/action-error";
import type { Ymd } from "@/lib/calendar-time";
import { CLIENT_WORK_STATUS_FILTERS, clientWorkCreatorLabel, groupClientWork, isClientWorkStatusFilter, type ClientWorkCreator } from "@/lib/crm/clients-work-model";
import {
  DEFAULT_FIN_WORK_FILTER,
  FIN_ALL,
  FIN_NONE_VALUE,
  FIN_PRIORITIES,
  FIN_WORK_CARDS,
  FIN_WORK_PREFS_COOKIE,
  finInitials,
  finWorkOptions,
  isFinPriorityFilter,
  isFinWorkFiltered,
  serializeFinWorkPrefs,
  viewFinWork,
  type FinWorkCard,
  type FinWorkFilter,
  type FinWorkPrefs,
} from "@/lib/finance/fin-work-model";
import type { FinWorkEntry, FinWorkLoad } from "@/lib/finance/fin-work-server";
import { isOverdueEntry, planRange, shiftAnchor, type PlanView } from "@/lib/my-work-plan-model";
import { isV3WaitingEntry } from "@/lib/my-work-v3-model";
import { ddmm } from "@/lib/my-work-space-model";
import { MY_WORK_MOBILE_QUERY } from "@/lib/my-work-mobile-model";
import type { MyWorkEntry } from "@/lib/my-work-types";
import { CustomSelect } from "@/components/custom-select";
import { ScreenEmpty, ScreenError, ScreenLoading } from "@/components/screen-state";
import { QuickCreateDialog } from "@/components/quick-create/quick-create-button";
import { useMediaQuery } from "@/components/spaces/calendar/calendar-hooks";
import { useTaskStatusSync } from "@/hooks/use-task-status-sync";
import type { CompleteTaskHandlers } from "@/components/complete-task/use-complete-task";
import type { TaskStatusChange } from "@/components/spaces/calendar/use-task-detail";
import { TaskTick } from "@/components/my-tasks/my-task-tick";
import { MyTaskDrawer } from "@/components/my-tasks/my-task-drawer";
import { MyTaskMobileDetail } from "@/components/my-tasks/my-task-mobile-detail";
import { PeriodToggle, PlanStepper } from "@/components/my-tasks/my-work-plan";
import { V3_STATUS_LABEL, WORK_BLOCK_NEUTRAL, WorkRowsTable, type WorkRowsBlock } from "@/components/my-tasks/work-v3";
import { WorkTabMobileBar } from "@/components/my-tasks/work-tab-mobile";
import { WorkFilterCell } from "@/components/my-tasks/my-tasks-mobile-filters";
import { countChangedFilters } from "@/components/my-tasks/work-table-model";
import { MT_BUTTON_PRIMARY } from "@/components/my-tasks/work-v3-style";
import { getInitials } from "@/lib/initials";
import { entryKey } from "@/components/my-tasks/my-work-cards-model";
import { cn } from "@/lib/utils";

// OGS-396 — FIN Studio V4 · tab "Công việc" của trang Tài chính (/finance?tab=tasks), bố cục + style như tab Công việc của Client Studio V3
// (OGS-360, mockup 1/4 + CSS 3/4, 4/4 Thiên An dán 30/12 — dùng chung clients-work.css trong khung `.cswork`; phần riêng: fin-studio.css).
//  - Thanh kỳ Ngày / Tuần / Tháng (component Công việc V3) · 4 thẻ Cần làm / Đang làm / Hoàn thành / Quá hạn (máy chủ đếm, bấm để lọc) ·
//    panel "Công việc Tài chính" · bộ lọc riêng: ô tìm, Trạng thái, Brand, Ưu tiên, PIC (thanh lọc chung của trang ẩn ở tab này) · thanh
//    Weekly progress mảnh ngay trên bảng (máy chủ đếm, không theo bộ lọc) · bảng nhóm theo PIC (avatar, tên, hoàn thành/tổng, thu gọn từng
//    nhóm, Mở tất cả / Thu gọn tất cả) · ĐÚNG 6 cột Task (ô tick trong cột) | Brand | Status | Priority | Deadline | Task code · thẻ
//    .mobilecard ở điện thoại. Không có dải chip dịch vụ, không cột PIC riêng.
//  - Tick Done: TaskTick của Công việc V3 (cùng TASK ID → Việc của tôi, Lịch, Kanban cùng thấy; giữ hạn gốc, lịch sử, duyệt, nguồn tạo; lỗi →
//    báo + ô về trạng thái đúng). Bấm dòng → drawer chi tiết việc (điện thoại: màn chi tiết gọn).
//  - Người chỉ xem (bot): không ô tick, không "＋ Tạo việc", chi tiết khoá đổi trạng thái.
// OGS-437 — điện thoại (≤ 900px): List = bảng 1 dòng / việc dùng chung với My Work (WorkRowsTable — 7 cột, ô Brand chỉ tên nhãn, bấm cả dòng
// mở chi tiết), thay thẻ .mobilecard; ô tìm + nút "Bộ lọc" (Trạng thái, Brand, Ưu tiên, PIC) + hàng Tạo việc riêng (WorkTabMobileBar) — hết
// cảnh 4 ô lọc chung 1 hàng bị cắt "M...". Nhãn nguồn tạo không hiện trên dòng — màn chi tiết có dòng "Nguồn tạo". Máy tính giữ bảng cũ.

const PRIORITY_CODE: Record<Priority, string> = { CRITICAL: "P0", HIGH: "P1", MEDIUM: "P2", LOW: "P3" };
const ONE_YEAR = 60 * 60 * 24 * 365;

type Load = { status: "ready" } | { status: "loading" } | { status: "error"; message: string };

function writePrefsCookie(p: FinWorkPrefs) {
  document.cookie = `${FIN_WORK_PREFS_COOKIE}=${serializeFinWorkPrefs(p)}; path=/; max-age=${ONE_YEAR}; samesite=lax`;
}

export function FinWorkTab({ initial, canEdit }: { initial: FinWorkLoad; canEdit: boolean }) {
  const t = useTranslations("components.finance.tasks");
  const tWork = useTranslations("components.clients.work");
  const tV3 = useTranslations("components.myTasks.workV3");
  const tFormat = useTranslations("components.myTasks.myWorkFormat");
  const statusLabel = useMemo(() => V3_STATUS_LABEL(tFormat, tV3), [tFormat, tV3]);
  const isMobile = useMediaQuery(MY_WORK_MOBILE_QUERY, false);

  const [view, setView] = useState<PlanView>(initial.view);
  const [anchor, setAnchor] = useState<Ymd>(initial.anchor);
  const [data, setData] = useState(initial);
  const [load, setLoad] = useState<Load>({ status: "ready" });
  const [filter, setFilter] = useState<FinWorkFilter>(DEFAULT_FIN_WORK_FILTER);
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const [overrides, setOverrides] = useState<ReadonlyMap<string, WorkItemStatus>>(new Map());
  const [opened, setOpened] = useState<MyWorkEntry | null>(null);
  const [creating, setCreating] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const filtersId = useId();
  const requestRef = useRef(0);

  const fetchData = useCallback(
    (next: { view: PlanView; anchor: Ymd }, quiet: boolean) => {
      const id = ++requestRef.current;
      if (!quiet) setLoad({ status: "loading" });
      getFinWork({ view: next.view, anchor: next.anchor })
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
  const reload = useCallback((quiet = true) => fetchData({ view, anchor }, quiet), [fetchData, view, anchor]);

  const changeView = (next: PlanView) => {
    setView(next);
    writePrefsCookie({ view: next });
    fetchData({ view: next, anchor }, false);
  };
  const step = (dir: -1 | 1) => {
    const next = shiftAnchor(view, anchor, dir);
    setAnchor(next);
    fetchData({ view, anchor: next }, false);
  };
  const goToday = () => {
    setAnchor(data.today);
    fetchData({ view, anchor: data.today }, false);
  };

  // Việc đổi trạng thái ở máy khác / quay lại tab → tải lại ngầm (như Công việc V3).
  useTaskStatusSync({
    itemIds: [...data.entries.map((e) => e.id), opened?.workItemId],
    reload: () => reload(true),
    enabled: load.status === "ready",
  });

  // ---------- Dữ liệu đang hiện ----------
  const now = useMemo(() => new Date(data.loadedAt), [data.loadedAt]);
  const range = useMemo(() => planRange(data.view, data.anchor), [data.view, data.anchor]);
  const entries = useMemo(
    () => (overrides.size === 0 ? data.entries : data.entries.map((e) => ({ ...e, status: overrides.get(entryKey(e)) ?? e.status }))),
    [data.entries, overrides],
  );
  const shown = useMemo(() => viewFinWork(entries, filter, range, data.today, now), [entries, filter, range, data.today, now]);
  const groups = useMemo(() => groupClientWork(shown, "pic", now), [shown, now]);
  const options = useMemo(() => finWorkOptions(data.entries), [data.entries]);
  const filtered = isFinWorkFiltered(filter);
  const patch = (p: Partial<FinWorkFilter>) => setFilter((cur) => ({ ...cur, ...p }));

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
  const collapseAll = () => setCollapsed(new Set(groups.map((g) => g.key)));

  // ---------- Hiển thị ----------
  const creatorText = (c: ClientWorkCreator) => clientWorkCreatorLabel(c, (key, values) => tWork(`nguonTao.${key}`, values));
  const statusChip = (e: MyWorkEntry) => {
    const waiting = e.kind === "item" && isV3WaitingEntry(e);
    const tone = e.status === "DONE" ? "donechip" : waiting ? "paused" : e.status === "IN_REVIEW" ? "review" : "";
    return <span className={cn("chip", tone)}>{statusLabel[waiting ? "BLOCKED" : e.status]}</span>;
  };
  const priorityChip = (p: Priority) => <span className={cn("chip", PRIORITY_CODE[p])}>{PRIORITY_CODE[p]}</span>;
  const deadlineCell = (e: MyWorkEntry) => {
    if (!e.deadline) return <span className="meta">—</span>;
    const late = isOverdueEntry(e, now);
    return (
      <span className={late ? "red" : undefined} title={late ? t("quaHan") : undefined}>
        {ddmm(e.deadline)}
      </span>
    );
  };
  const tick = (e: MyWorkEntry) => (canEdit ? <TaskTick entry={e} handlers={tickHandlers(e)} /> : null);

  const rowsOf = (rows: readonly FinWorkEntry[]) =>
    rows.map((e) => (
      <tr key={e.id} data-task-id={e.id} data-detail onClick={() => setOpened(e)}>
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
        <td>{e.brand?.name ?? <span className="meta">—</span>}</td>
        <td>{statusChip(e)}</td>
        <td>{priorityChip(e.priority)}</td>
        <td>{deadlineCell(e)}</td>
        <td className="meta">{e.key ?? "—"}</td>
      </tr>
    ));

  // OGS-437: điện thoại — khối của bảng dùng chung (đầu nhóm PIC như My Work, chữ "x/y xong" giữ như tab).
  const mobileBlocks: WorkRowsBlock[] = groups.map((g) => ({
    key: g.key,
    kind: g.kind,
    head: { name: g.name ?? t("chuaGiao"), avatar: g.name ? getInitials(g.name) : "?", color: WORK_BLOCK_NEUTRAL },
    count: t("nhomXong", { done: g.done, total: g.total }),
    rows: g.rows.map((e) => ({ entry: e })),
  }));

  const listBody = (
    <>
      <div data-fin-work-list className="max-[900px]:hidden">
        {groups.map((g) => {
          const isOpen = !collapsed.has(g.key);
          const title = g.name ?? t("chuaGiao");
          return (
            <section key={g.key} data-group="pic">
              <button type="button" className="grouphead" aria-expanded={isOpen} aria-label={tWork("thuNhom", { name: title })} onClick={() => toggleGroup(g.key)}>
                <span className="pichead">
                  <span aria-hidden>{isOpen ? "▾" : "▸"}</span>
                  <span className="avatar" aria-hidden>
                    {g.name ? finInitials(g.name) : "?"}
                  </span>
                  <span>{title}</span>
                </span>
                <span>{t("nhomXong", { done: g.done, total: g.total })}</span>
              </button>
              {isOpen && (
                <div className="tablewrap">
                  <table aria-label={t("bangAria", { name: title })}>
                    <thead>
                      <tr>
                        <th>{t("col.task")}</th>
                        <th>{t("col.brand")}</th>
                        <th>{t("col.status")}</th>
                        <th>{t("col.priority")}</th>
                        <th>{t("col.deadline")}</th>
                        <th>{t("col.code")}</th>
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
      <div className="min-[901px]:hidden" data-fin-work-list-mobile>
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
          tick={canEdit}
          rowOpens
          waitingAsBlocked
          fitHead
        />
      </div>
    </>
  );

  let body;
  if (load.status === "loading") body = <ScreenLoading variant="table" rows={6} className="m-4" />;
  else if (load.status === "error") body = <ScreenError message={load.message} onRetry={() => reload(false)} className="m-4" />;
  else if (shown.dated.length === 0) {
    body = (
      <div className="emptybox">
        <ScreenEmpty
          title={filtered ? t("trongLoc") : t("trong")}
          action={
            filtered ? (
              <button type="button" className="mini" onClick={() => setFilter(DEFAULT_FIN_WORK_FILTER)}>
                {tWork("xoaLoc")}
              </button>
            ) : undefined
          }
        />
      </div>
    );
  } else body = listBody;

  const busy = load.status === "loading";
  const cardHint = (card: FinWorkCard) =>
    card === "done"
      ? t("phanTramXong", { percent: data.counts.total > 0 ? Math.floor((data.counts.done * 100) / data.counts.total) : 0 })
      : card === "overdue"
        ? t("goiYQuaHan")
        : tWork("bamDeLoc");
  const weekly = data.weekly;
  // OGS-437: dòng "Nguồn tạo" ở màn chi tiết điện thoại.
  const openedEntry = opened ? data.entries.find((e) => e.id === opened.id) : undefined;
  const openedCreator = openedEntry?.creator ? creatorText(openedEntry.creator) : null;

  return (
    <div className="cswork finwork" data-fin-work aria-label={t("aria")}>
      <div className="periodbar" aria-label={tWork("kyAria")} role="group">
        <PlanStepper view={view} anchor={anchor} today={data.today} disabled={busy} onStep={step} onToday={goToday} alwaysToday />
        <PeriodToggle value={view} onChange={changeView} disabled={busy} />
      </div>

      <div className="stats" role="group" aria-label={tWork("cardsAria")} aria-busy={busy || undefined}>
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
              <span>{t(`card.${card}`)}</span>
              <strong>{data.counts[card]}</strong>
              <small>{cardHint(card)}</small>
            </button>
          );
        })}
      </div>

      <div className="panel">
        <div className="panelhead">
          <div>
            <h2>{t("tieuDe")}</h2>
            <p className="sub">{t("moTa")}</p>
          </div>
          {groups.length > 0 && load.status === "ready" && (
            <div className="acts">
              <button type="button" className="mini" onClick={expandAll} data-fin-expand-all>
                {t("moTatCa")}
              </button>
              <button type="button" className="mini" onClick={collapseAll} data-fin-collapse-all>
                {t("thuTatCa")}
              </button>
            </div>
          )}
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
                value={filter.brand}
                onChange={(v) => patch({ brand: v || FIN_ALL })}
                options={[
                  { value: FIN_ALL, label: t("locBrand.all") },
                  ...options.brands.map((b) => ({ value: b.id, label: b.name })),
                  ...(options.noBrand ? [{ value: FIN_NONE_VALUE, label: t("locBrand.none") }] : []),
                ]}
                aria-label={t("locBrandAria")}
              />
            </div>
            <div className="fsel">
              <CustomSelect
                value={filter.priority}
                onChange={(v) => patch({ priority: isFinPriorityFilter(v) ? v : FIN_ALL })}
                options={[{ value: FIN_ALL, label: t("locUuTien.all") }, ...FIN_PRIORITIES.map((p) => ({ value: p, label: t(`locUuTien.${p}`) }))]}
                aria-label={t("locUuTienAria")}
              />
            </div>
            <div className="fsel">
              <CustomSelect
                value={filter.pic}
                onChange={(v) => patch({ pic: v || FIN_ALL })}
                options={[
                  { value: FIN_ALL, label: t("locPic.all") },
                  ...options.pics.map((p) => ({ value: p.id, label: p.name })),
                  ...(options.noPic ? [{ value: FIN_NONE_VALUE, label: t("locPic.none") }] : []),
                ]}
                aria-label={t("locPicAria")}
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
            [filter.status, DEFAULT_FIN_WORK_FILTER.status],
            [filter.brand, DEFAULT_FIN_WORK_FILTER.brand],
            [filter.priority, DEFAULT_FIN_WORK_FILTER.priority],
            [filter.pic, DEFAULT_FIN_WORK_FILTER.pic],
          ])}
          onReset={() =>
            patch({ status: DEFAULT_FIN_WORK_FILTER.status, brand: DEFAULT_FIN_WORK_FILTER.brand, priority: DEFAULT_FIN_WORK_FILTER.priority, pic: DEFAULT_FIN_WORK_FILTER.pic })
          }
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
          <WorkFilterCell label={t("locBrandAria")}>
            <CustomSelect
              value={filter.brand}
              onChange={(v) => patch({ brand: v || FIN_ALL })}
              options={[
                { value: FIN_ALL, label: t("locBrand.all") },
                ...options.brands.map((b) => ({ value: b.id, label: b.name })),
                ...(options.noBrand ? [{ value: FIN_NONE_VALUE, label: t("locBrand.none") }] : []),
              ]}
              aria-label={t("locBrandAria")}
            />
          </WorkFilterCell>
          <WorkFilterCell label={t("locUuTienAria")}>
            <CustomSelect
              value={filter.priority}
              onChange={(v) => patch({ priority: isFinPriorityFilter(v) ? v : FIN_ALL })}
              options={[{ value: FIN_ALL, label: t("locUuTien.all") }, ...FIN_PRIORITIES.map((p) => ({ value: p, label: t(`locUuTien.${p}`) }))]}
              aria-label={t("locUuTienAria")}
            />
          </WorkFilterCell>
          <WorkFilterCell label={t("locPicAria")}>
            <CustomSelect
              value={filter.pic}
              onChange={(v) => patch({ pic: v || FIN_ALL })}
              options={[
                { value: FIN_ALL, label: t("locPic.all") },
                ...options.pics.map((p) => ({ value: p.id, label: p.name })),
                ...(options.noPic ? [{ value: FIN_NONE_VALUE, label: t("locPic.none") }] : []),
              ]}
              aria-label={t("locPicAria")}
            />
          </WorkFilterCell>
        </WorkTabMobileBar>

        <div className="weekly" role="group" aria-label={t("tuanAria")} data-fin-weekly>
          <div className="weeklyhead">
            <span>{t("tuanTieuDe", { start: ddmm(weekly.start), end: ddmm(weekly.end) })}</span>
            <b>{t("tuanSo", { done: weekly.done, total: weekly.total, percent: weekly.percent })}</b>
          </div>
          <div
            className="weeklybar"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={weekly.percent}
            aria-label={t("tuanSo", { done: weekly.done, total: weekly.total, percent: weekly.percent })}
          >
            <span style={{ width: `${weekly.percent}%` }} />
          </div>
        </div>

        {body}
        {load.status === "ready" && shown.noDate.length > 0 && (
          <p className="note" data-work-nodate>
            {t("chuaCoNgay", { n: shown.noDate.length })}
          </p>
        )}
        {data.truncated && load.status === "ready" && <p className="note">{tWork("dangHienDau", { n: data.entries.length })}</p>}
        {!canEdit && load.status === "ready" && <p className="note">{t("chiXem")}</p>}
      </div>

      {creating && canEdit && (
        <QuickCreateDialog
          onClose={() => setCreating(false)}
          onCreated={(created) => {
            toast.success(tWork("daTaoViec", { code: created.code }));
            reload(true);
          }}
          onCreatedBatch={() => reload(true)}
          prefill={{ area: "FINANCE" }}
        />
      )}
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
