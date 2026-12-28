"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { ArrowLeft, ChevronLeft, ChevronRight } from "lucide-react";
import { useTranslations } from "next-intl";
import { getMyWorkload, getMyWorkloadList } from "@/actions/my-workload";
import { actionErrorMessage } from "@/lib/action-error";
import type { Ymd } from "@/lib/calendar-time";
import { cn } from "@/lib/utils";
import { ScreenEmpty, ScreenError, ScreenLoading } from "@/components/screen-state";
import { UserAvatar } from "@/components/ui/user-avatar";
import {
  WORKLOAD_METRICS,
  isWorkloadMetric,
  type WorkloadData,
  type WorkloadList,
  type WorkloadMetric,
  type WorkloadRow,
  type WorkloadScope,
  type WorkloadTaskRow,
} from "@/lib/workload-model";
import {
  WORKLOAD_PERIOD_KINDS,
  shiftWorkloadPeriod,
  switchWorkloadPeriodKind,
  workloadPeriodFromParams,
  workloadPeriodLabel,
  writeWorkloadPeriodParams,
  type WorkloadPeriod,
  type WorkloadPeriodKind,
} from "@/lib/workload-period-model";

// OGS-316 — chế độ "Workload" của Việc của tôi (phạm vi Team / Toàn công ty; nút cạnh "Nhóm theo PIC" — my-work-blocks.tsx). Thanh trên:
// Tuần / Tháng + ‹ › + nhãn kỳ. Máy tính: bảng PIC · Đang mở · Quá hạn (đỏ khi > 0) · Chờ duyệt · % đúng hạn, xếp Đang mở giảm dần.
// Điện thoại: mỗi PIC 1 thẻ, 4 ô số trong 1 hàng (không kéo ngang). Bấm 1 số → danh sách việc của PIC đó đúng luật số đó (server lọc bằng
// cùng hàm với số đếm — src/lib/workload-model.ts); danh sách % đánh dấu việc trễ. Kỳ + số đang mở lưu trên URL (?wlp=&wld=&wlu=&wlm=).

const FOCUS_RING = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40";
const STEP_BUTTON = `inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-50 disabled:opacity-50 ${FOCUS_RING}`;

type Load<T> = { status: "loading" } | { status: "error"; message: string } | { status: "ready"; data: T };
interface Drill {
  picId: string;
  metric: WorkloadMetric;
}

/** Ghi URL không tải lại trang. Truyền `null` (không phải window.history.state) để router của Next nhận URL mới. */
function replaceUrl(url: URL) {
  if (url.href !== window.location.href) window.history.replaceState(null, "", url);
}

function writeUrl(period: WorkloadPeriod, drill: Drill | null, today: Ymd) {
  const url = new URL(window.location.href);
  const params = writeWorkloadPeriodParams(url.searchParams, period, today);
  if (drill) {
    params.set("wlu", drill.picId);
    params.set("wlm", drill.metric);
  } else {
    params.delete("wlu");
    params.delete("wlm");
  }
  url.search = params.toString();
  replaceUrl(url);
}

/** Bỏ khoá Workload khỏi URL (thoát chế độ Workload). */
export function clearWorkloadUrl() {
  const url = new URL(window.location.href);
  for (const key of ["wlp", "wld", "wlu", "wlm"]) url.searchParams.delete(key);
  replaceUrl(url);
}

const dmy = (ymd: Ymd) => `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}/${ymd.slice(0, 4)}`;

function usePeriodText(): (period: WorkloadPeriod) => string {
  const t = useTranslations("components.myTasks.myWorkWorkload");
  return (period) => {
    const label = workloadPeriodLabel(period);
    return label.kind === "week" ? label.text : t("nhanThang", { month: label.month, year: label.year });
  };
}

function PeriodBar({
  period,
  disabled,
  onKind,
  onStep,
}: {
  period: WorkloadPeriod;
  disabled: boolean;
  onKind: (kind: WorkloadPeriodKind) => void;
  onStep: (dir: -1 | 1) => void;
}) {
  const t = useTranslations("components.myTasks.myWorkWorkload");
  const periodText = usePeriodText();
  return (
    <div className="flex flex-wrap items-center gap-2" data-workload-period>
      <div role="radiogroup" aria-label={t("chonKy")} className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5">
        {WORKLOAD_PERIOD_KINDS.map((kind) => {
          const selected = kind === period.kind;
          return (
            <button
              key={kind}
              type="button"
              role="radio"
              aria-checked={selected}
              data-workload-kind={kind}
              disabled={disabled && !selected}
              onClick={() => !selected && onKind(kind)}
              className={cn(
                "inline-flex h-8 items-center justify-center rounded-md px-3.5 text-[13px] font-semibold transition-colors disabled:opacity-60",
                FOCUS_RING,
                selected ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900",
              )}
            >
              {t(`ky.${kind}`)}
            </button>
          );
        })}
      </div>
      <div className="flex min-w-0 items-center gap-1.5">
        <button type="button" aria-label={t("kyTruoc")} title={t("kyTruoc")} disabled={disabled} onClick={() => onStep(-1)} className={STEP_BUTTON} data-workload-prev>
          <ChevronLeft size={16} aria-hidden />
        </button>
        <button type="button" aria-label={t("kySau")} title={t("kySau")} disabled={disabled} onClick={() => onStep(1)} className={STEP_BUTTON} data-workload-next>
          <ChevronRight size={16} aria-hidden />
        </button>
        <p className="min-w-0 truncate px-1 text-[14px] font-semibold text-slate-800" aria-live="polite" data-workload-label>
          {periodText(period)}
        </p>
      </div>
    </div>
  );
}

/** Ô số bấm được (0 / "—" thì chỉ là chữ). */
function MetricValue({
  row,
  metric,
  onOpen,
  compact,
}: {
  row: WorkloadRow;
  metric: WorkloadMetric;
  onOpen: (drill: Drill) => void;
  compact: boolean;
}) {
  const t = useTranslations("components.myTasks.myWorkWorkload");
  const count = metric === "onTime" ? row.onTimeTotal : row[metric];
  const red = metric === "overdue" && count > 0;
  let body: ReactNode;
  if (metric === "onTime") {
    body =
      row.onTimePct === null ? (
        "—"
      ) : compact ? (
        <span className="flex flex-col items-center leading-tight">
          <span>{row.onTimePct}%</span>
          <span className="text-[11px] font-medium text-slate-500">
            ({row.onTimeDone}/{row.onTimeTotal})
          </span>
        </span>
      ) : (
        <>
          {row.onTimePct}% <span className="font-medium text-slate-500">({row.onTimeDone}/{row.onTimeTotal})</span>
        </>
      );
  } else body = count;
  const cls = cn("tabular-nums font-semibold", red ? "text-red-600" : count === 0 ? "text-slate-500" : "text-slate-900", compact ? "text-[15px]" : "text-[13px]");
  if (count === 0) {
    return (
      <span className={cls} data-workload-value={metric}>
        {body}
      </span>
    );
  }
  return (
    <button
      type="button"
      onClick={() => onOpen({ picId: row.userId, metric })}
      aria-label={t("moDanhSach", { count, metric: t(`so.${metric}`), name: row.name })}
      title={t("moDanhSach", { count, metric: t(`so.${metric}`), name: row.name })}
      className={cn(cls, "rounded-md underline-offset-2 hover:underline", compact ? "min-h-11 w-full px-1" : "px-1.5 py-0.5", FOCUS_RING)}
      data-workload-value={metric}
    >
      {body}
    </button>
  );
}

function PersonName({ row, viewerId, compact }: { row: WorkloadRow; viewerId: string | undefined; compact: boolean }) {
  const t = useTranslations("components.myTasks.myWorkWorkload");
  return (
    <span className="flex min-w-0 items-center gap-2">
      <UserAvatar
        name={row.name}
        avatarUrl={row.avatarUrl}
        className={cn("rounded-full bg-gradient-to-br from-blue-500 to-blue-700 font-bold text-white", compact ? "h-8 w-8 text-[11px]" : "h-7 w-7 text-[10px]")}
      />
      <span className={cn("min-w-0 truncate font-semibold text-slate-800", compact ? "text-[14px]" : "text-[13px]")}>
        {row.userId === viewerId ? t("tenBan", { name: row.name }) : row.name}
      </span>
    </span>
  );
}

function WorkloadTable({ rows, viewerId, onOpen }: { rows: readonly WorkloadRow[]; viewerId: string | undefined; onOpen: (drill: Drill) => void }) {
  const t = useTranslations("components.myTasks.myWorkWorkload");
  return (
    <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white" data-workload-table>
      <table className="w-full min-w-[640px] border-collapse text-left">
        <thead>
          <tr className="border-b border-slate-200 bg-slate-50 text-[12px] font-semibold text-slate-600">
            <th scope="col" className="px-3 py-2.5">
              {t("cot.pic")}
            </th>
            {WORKLOAD_METRICS.map((metric) => (
              <th key={metric} scope="col" className={cn("px-3 py-2.5 text-center", metric === "open" && "text-slate-900")} aria-sort={metric === "open" ? "descending" : undefined}>
                {t(`so.${metric}`)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.userId} className="border-b border-slate-100 last:border-0 hover:bg-slate-50/60" data-workload-row={row.userId}>
              <th scope="row" className="max-w-[280px] px-3 py-2 font-normal">
                <PersonName row={row} viewerId={viewerId} compact={false} />
              </th>
              {WORKLOAD_METRICS.map((metric) => (
                <td key={metric} className="px-3 py-2 text-center">
                  <MetricValue row={row} metric={metric} onOpen={onOpen} compact={false} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function WorkloadCards({ rows, viewerId, onOpen }: { rows: readonly WorkloadRow[]; viewerId: string | undefined; onOpen: (drill: Drill) => void }) {
  const t = useTranslations("components.myTasks.myWorkWorkload");
  return (
    <ul className="space-y-2" data-workload-cards>
      {rows.map((row) => (
        <li key={row.userId} className="min-w-0 rounded-xl border border-slate-200 bg-white p-3" data-workload-card={row.userId}>
          <PersonName row={row} viewerId={viewerId} compact />
          <dl className="mt-2 grid grid-cols-4 gap-1">
            {WORKLOAD_METRICS.map((metric) => (
              <div key={metric} className="flex min-w-0 flex-col items-center rounded-lg bg-slate-50 px-1 py-1.5 text-center">
                <dt className="w-full truncate text-[11px] font-medium text-slate-500">{t(`soNgan.${metric}`)}</dt>
                <dd className="m-0 flex min-h-11 w-full items-center justify-center">
                  <MetricValue row={row} metric={metric} onOpen={onOpen} compact />
                </dd>
              </div>
            ))}
          </dl>
        </li>
      ))}
    </ul>
  );
}

function TaskLine({ task, metric }: { task: WorkloadTaskRow; metric: WorkloadMetric }) {
  const t = useTranslations("components.myTasks.myWorkWorkload");
  const tStatus = useTranslations("common.workStatus");
  const due = task.deadline ? `${dmy(task.deadline)}${task.deadlineTime ? ` ${task.deadlineTime}` : ""}` : null;
  const body = (
    <>
      <span className="flex min-w-0 items-baseline gap-2">
        <span className="shrink-0 font-mono text-[11px] text-slate-500">{task.code}</span>
        <span className="min-w-0 flex-1 truncate text-[14px] font-medium text-slate-900">{task.title}</span>
        {task.late !== null && (
          <span
            className={cn(
              "inline-flex h-5 shrink-0 items-center rounded-full px-2 text-[11px] font-semibold",
              task.late ? "bg-red-50 text-red-600" : "bg-emerald-50 text-emerald-700",
            )}
            data-workload-late={task.late ? "1" : "0"}
          >
            {task.late ? t("tre") : t("dungHan")}
          </span>
        )}
      </span>
      <span className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[12px] text-slate-500">
        <span>{tStatus(task.status as never)}</span>
        {metric === "onTime" ? (
          task.originalDueDate && <span>{t("deadlineGoc", { date: dmy(task.originalDueDate) })}</span>
        ) : (
          <span className={cn(metric === "overdue" && "font-semibold text-red-600")}>{due ? t("han", { date: due }) : t("chuaCoHan")}</span>
        )}
        {task.spaceName && <span className="min-w-0 truncate">{task.spaceName}</span>}
      </span>
    </>
  );
  const cls = "block min-w-0 px-3 py-2.5";
  return (
    <li className="border-b border-slate-100 last:border-0" data-workload-task={task.id}>
      {task.href ? (
        <Link href={task.href} className={cn(cls, "hover:bg-slate-50", FOCUS_RING)}>
          {body}
        </Link>
      ) : (
        <div className={cls}>{body}</div>
      )}
    </li>
  );
}

function DrillView({
  drill,
  load,
  periodText,
  onBack,
  onRetry,
}: {
  drill: Drill;
  load: Load<WorkloadList>;
  periodText: string;
  onBack: () => void;
  onRetry: () => void;
}) {
  const t = useTranslations("components.myTasks.myWorkWorkload");
  const metricName = t(`so.${drill.metric}`);
  const list = load.status === "ready" ? load.data : null;
  const late = list ? list.tasks.filter((x) => x.late).length : 0;
  return (
    <section className="space-y-3" data-workload-drill={drill.metric}>
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={onBack}
          className={cn("inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-[13px] font-semibold text-slate-700 hover:bg-slate-50", FOCUS_RING)}
          data-workload-back
        >
          <ArrowLeft size={15} aria-hidden />
          {t("quayLai")}
        </button>
        <h3 className="m-0 min-w-0 truncate text-[15px] font-semibold text-slate-900">
          {list ? t("tieuDeDanhSach", { metric: metricName, name: list.pic.name }) : metricName}
        </h3>
      </div>
      {list && (
        <p className="text-[13px] text-slate-600" data-workload-drill-count={list.tasks.length}>
          {drill.metric === "onTime"
            ? t("moTaDanhSachPhanTram", { count: list.tasks.length, late, period: periodText })
            : t("soViec", { count: list.tasks.length })}
        </p>
      )}
      {load.status === "loading" && <ScreenLoading variant="list" rows={4} label={t("dangTai")} />}
      {load.status === "error" && <ScreenError title={t("khongTaiDuocDanhSach")} message={load.message} onRetry={onRetry} />}
      {list && list.tasks.length === 0 && <ScreenEmpty title={t("khongCoViec")} />}
      {list && list.tasks.length > 0 && (
        <ul className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          {list.tasks.map((task) => (
            <TaskLine key={task.id} task={task} metric={drill.metric} />
          ))}
        </ul>
      )}
      {list?.capped && <p className="text-[12px] text-slate-500">{t("coRatNhieu")}</p>}
    </section>
  );
}

/**
 * Chế độ Workload. `scope` = phạm vi đang chọn (Team / Toàn công ty — màn cha chỉ dựng khi có quyền; server kiểm lại). `mobile` = thẻ
 * thay bảng. Dựng 1 lần mỗi màn (màn cha chọn khung máy tính hoặc điện thoại) để không tải 2 lần.
 */
export function MyWorkWorkload({ scope, today, viewerId, mobile }: { scope: WorkloadScope; today: Ymd; viewerId: string | undefined; mobile: boolean }) {
  const t = useTranslations("components.myTasks.myWorkWorkload");
  const periodText = usePeriodText();
  // Kỳ + số đang mở đọc từ URL 1 lần lúc dựng (link chia sẻ / quay lại giữ nguyên).
  const [period, setPeriod] = useState<WorkloadPeriod>(() =>
    typeof window === "undefined"
      ? workloadPeriodFromParams(() => null, today)
      : workloadPeriodFromParams((name) => new URLSearchParams(window.location.search).get(name), today),
  );
  // Số đang mở gắn với phạm vi lúc bấm — đổi phạm vi thì về bảng (người đang mở có thể không thuộc phạm vi mới).
  const [drillState, setDrillState] = useState<(Drill & { scope: WorkloadScope }) | null>(() => {
    if (typeof window === "undefined") return null;
    const sp = new URLSearchParams(window.location.search);
    const picId = sp.get("wlu");
    const metric = sp.get("wlm");
    return picId && isWorkloadMetric(metric) ? { picId, metric, scope } : null;
  });
  const drill = useMemo<Drill | null>(
    () => (drillState && drillState.scope === scope ? { picId: drillState.picId, metric: drillState.metric } : null),
    [drillState, scope],
  );
  const setDrill = useCallback((next: Drill | null) => setDrillState(next ? { ...next, scope } : null), [scope]);
  const [load, setLoad] = useState<Load<WorkloadData>>({ status: "loading" });
  const [listLoad, setListLoad] = useState<Load<WorkloadList>>({ status: "loading" });
  const requestRef = useRef(0);
  const listRequestRef = useRef(0);

  const fetchTable = useCallback(() => {
    const request = ++requestRef.current;
    setLoad({ status: "loading" });
    getMyWorkload({ scope, kind: period.kind, date: period.start })
      .then((data) => request === requestRef.current && setLoad({ status: "ready", data }))
      .catch((err: unknown) => request === requestRef.current && setLoad({ status: "error", message: actionErrorMessage(err, t("khongTaiDuoc")) }));
  }, [scope, period, t]);

  const fetchList = useCallback(() => {
    if (!drill) return;
    const request = ++listRequestRef.current;
    setListLoad({ status: "loading" });
    getMyWorkloadList({ scope, kind: period.kind, date: period.start, picId: drill.picId, metric: drill.metric })
      .then((data) => request === listRequestRef.current && setListLoad({ status: "ready", data }))
      .catch(
        (err: unknown) => request === listRequestRef.current && setListLoad({ status: "error", message: actionErrorMessage(err, t("khongTaiDuocDanhSach")) }),
      );
  }, [scope, period, drill, t]);

  useEffect(() => {
    if (drill) fetchList();
    else fetchTable();
  }, [drill, fetchList, fetchTable]);

  useEffect(() => {
    writeUrl(period, drill, today);
  }, [period, drill, today]);

  const changeKind = (kind: WorkloadPeriodKind) => setPeriod((p) => switchWorkloadPeriodKind(p, kind, today));
  const step = (dir: -1 | 1) => setPeriod((p) => shiftWorkloadPeriod(p, dir));
  const busy = drill ? listLoad.status === "loading" : load.status === "loading";

  let body: ReactNode;
  if (drill) {
    body = <DrillView drill={drill} load={listLoad} periodText={periodText(period)} onBack={() => setDrill(null)} onRetry={fetchList} />;
  } else if (load.status === "loading") {
    body = <ScreenLoading variant={mobile ? "cards" : "table"} rows={6} label={t("dangTai")} />;
  } else if (load.status === "error") {
    body = <ScreenError title={t("khongTaiDuoc")} message={load.message} onRetry={fetchTable} />;
  } else if (load.data.rows.length === 0) {
    body = <ScreenEmpty title={t("trong")} />;
  } else {
    body = mobile ? (
      <WorkloadCards rows={load.data.rows} viewerId={viewerId} onOpen={setDrill} />
    ) : (
      <WorkloadTable rows={load.data.rows} viewerId={viewerId} onOpen={setDrill} />
    );
  }

  return (
    <div className="min-w-0 space-y-3" data-my-work-workload={scope}>
      <PeriodBar period={period} disabled={busy} onKind={changeKind} onStep={step} />
      {!drill && <p className="text-[12px] text-slate-500">{t("ghiChu")}</p>}
      {body}
      {!drill && load.status === "ready" && load.data.capped && <p className="text-[12px] text-slate-500">{t("coRatNhieu")}</p>}
    </div>
  );
}
