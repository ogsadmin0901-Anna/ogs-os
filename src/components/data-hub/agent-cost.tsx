"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Bot, Pause, Play, Receipt, Settings2 } from "lucide-react";
import { KpiCard, KpiGrid, OS_ACTION_CLASS, OsTable, SectionCard, StatusChip } from "@/components/os/os-ui";
import { ScreenEmpty } from "@/components/screen-state";
import { UserAvatar } from "@/components/ui/user-avatar";
import { FinModal, MoneyField, TextAreaField, TextField, useFinanceAction } from "@/components/finance/finance-ui";
import { useAppLocale } from "@/components/i18n/use-format";
import { useDataHubT } from "@/components/data-hub/data-hub-locale";
import { BTN_DANGER, BTN_GHOST, DhModalFooter, Hint, TaskRefText } from "@/components/data-hub/data-hub-ui";
import { controlAgent, getAgentCostLog, saveAgentCostCaps, saveUsdVndRate } from "@/actions/data-hub-agents";
import { actionErrorMessage } from "@/lib/action-error";
import { costNearCap, vnMonthOf } from "@/lib/agent/control-model";
import { formatVnd } from "@/lib/finance/finance-format";
import { formatDateTime } from "@/lib/data-hub/data-hub-i18n";
import type { AgentCostLogView, AgentCostView, AgentListRow, AgentOverviewView, UsdVndRateView } from "@/lib/data-hub/data-hub-types";
import { cn } from "@/lib/utils";

// Tab Điều khiển Agent (OGS-206, Mockup V6.3 màn W12): 4 thẻ số · tỷ giá USD→₫ · thẻ từng agent (mô tả, Đọc, Quyền ghi, Lịch, Agent owner,
// Trần mỗi việc, Chi phí tháng / Trần tháng, Dừng / Bật Agent, Nhật ký chi phí) · Nhật ký chạy gần nhất · quy tắc chung. Ô sửa trần / tỷ
// giá chỉ hiện với CEO (datahub.ceo.manage); máy chủ kiểm lại (actions/data-hub-agents.ts). Bật agent chưa có owner: nút khoá + gợi ý.

const agentHref = (id: string) => `/data-hub?tab=agents&bot=${encodeURIComponent(id)}`;

function useMoney() {
  const t = useTranslations("components.dataHub.agents");
  const locale = useAppLocale();
  return {
    vnd: (n: number | null) => (n === null ? "—" : t("vndValue", { value: formatVnd(n, locale) })),
    usd: (n: number) => t("usdValue", { value: n.toLocaleString(locale === "vi" ? "vi-VN" : "en-US", { minimumFractionDigits: 2, maximumFractionDigits: 4 }) }),
  };
}

/** Chip trạng thái theo Mockup: Đang bật · Tạm dừng (· chạm trần tháng) · Chờ duyệt. */
export function AgentStateChip({ stopped, cost, waiting }: { stopped: boolean; cost: AgentCostView; waiting: number }) {
  const t = useTranslations("components.dataHub.agents");
  if (stopped) return <StatusChip label={cost.pauseReason === "MONTHLY_CAP" ? t("statusPausedCap") : t("statusPaused")} tone="red" />;
  if (waiting > 0) return <StatusChip label={t("statusWaiting")} tone="yellow" />;
  return <StatusChip label={t("statusOn")} tone="green" />;
}

// ---------- Trang danh sách ----------

export function AgentOverviewPanel({
  overview,
  rows,
  canManage,
  canManageCeo,
}: {
  overview: AgentOverviewView;
  rows: readonly AgentListRow[];
  canManage: boolean;
  canManageCeo: boolean;
}) {
  const t = useTranslations("components.dataHub.agents");
  const { locale } = useDataHubT();
  return (
    <div className="min-w-0" data-agent-overview>
      <KpiGrid cols={4} className="mb-[var(--os-block-gap)]">
        <KpiCard label={t("statEnabled")} value={t("statEnabledValue", { n: overview.enabled, total: overview.total })} />
        <KpiCard label={t("statRunsToday")} value={String(overview.runsToday)} />
        <KpiCard label={t("statApprovals")} value={String(overview.approvalsWaiting)} />
        <KpiCard label={t("statErrors")} value={String(overview.errors7d)} danger={overview.errors7d > 0} />
      </KpiGrid>
      <RateCard rate={overview.rate} canManageCeo={canManageCeo} />
      {rows.length === 0 ? (
        <ScreenEmpty icon={<Bot size={22} />} title={t("emptyTitle")} hint={t("emptyHint")} />
      ) : (
        <div className="mb-[var(--os-block-gap)] grid grid-cols-1 gap-4 xl:grid-cols-2" data-agent-cards>
          {rows.map((r) => (
            <AgentCard key={r.id} row={r} canManage={canManage} canManageCeo={canManageCeo} />
          ))}
        </div>
      )}
      <SectionCard title={t("recentTitle")}>
        <OsTable
          columns={[
            { key: "at", header: t("recentTime"), mobile: "title", cell: (r) => formatDateTime(r.at, locale) },
            {
              key: "agent",
              header: t("recentAgent"),
              cell: (r) => (
                <span className="min-w-0">
                  <span className="font-medium text-os-ink">{r.botName}</span>
                  <span className="ml-1 text-[11px] text-slate-500">{r.agentName}</span>
                  {r.task && (
                    <span className="ml-2 text-[12px]">
                      <TaskRefText task={r.task} />
                    </span>
                  )}
                </span>
              ),
            },
            {
              key: "result",
              header: t("recentResult"),
              mobile: "status",
              cell: (r) => (
                <span title={r.error ?? undefined}>
                  <StatusChip label={r.ok ? t("recentOk") : t("recentFail")} tone={r.ok ? "green" : "red"} />
                </span>
              ),
            },
          ]}
          rows={overview.recentRuns}
          rowKey={(r) => r.id}
          empty={<Hint className="py-3">{t("recentEmpty")}</Hint>}
        />
      </SectionCard>
      <p role="note" className="mt-2 text-[12px] text-slate-500" data-agent-foot-note>
        {t("footNote")}
      </p>
    </div>
  );
}

function Line({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <p className="min-w-0 text-[12px] text-slate-600">
      <span className="text-slate-500">{label}</span> <span className="break-words text-slate-800">{children}</span>
    </p>
  );
}

function AgentCard({ row, canManage, canManageCeo }: { row: AgentListRow; canManage: boolean; canManageCeo: boolean }) {
  const t = useTranslations("components.dataHub.agents");
  const { locale } = useDataHubT();
  const money = useMoney();
  const { cost } = row;
  const near = costNearCap(cost.monthCostVnd, cost.capMonthlyVnd);
  return (
    <section className="flex min-w-0 flex-col gap-3 rounded-xl border border-os-line bg-os-surface p-4" data-agent-card={row.id}>
      <header className="flex min-w-0 items-start gap-3">
        <UserAvatar name={row.name} avatarUrl={row.avatarUrl} className="h-9 w-9 rounded-full text-[12px]" />
        <div className="min-w-0 flex-1">
          <Link href={agentHref(row.id)} className="block truncate text-[15px] font-semibold text-os-ink hover:underline">
            {row.name}
          </Link>
          {row.goal ? <p className="line-clamp-2 text-[12px] text-slate-600">{row.goal}</p> : <p className="text-[12px] text-slate-400">@{row.username}</p>}
        </div>
        <AgentStateChip stopped={row.stopped} cost={cost} waiting={row.waitingApprovals} />
      </header>
      <div className="space-y-1">
        <Line label={t("read")}>{row.dataAllowed ?? t("none")}</Line>
        <Line label={t("write")}>{row.readOnly ? t("writeReadOnly") : (row.scope ?? t("none"))}</Line>
        <Line label={t("schedule")}>
          {t("scheduleValue", { schedule: row.schedule ?? t("none"), last: row.lastRunAt ? formatDateTime(row.lastRunAt, locale) : t("never") })}
        </Line>
      </div>
      <dl className="grid grid-cols-1 gap-2 rounded-lg bg-os-input/60 p-3 text-[12px] sm:grid-cols-3">
        <div className="min-w-0">
          <dt className="text-slate-500">{t("owner")}</dt>
          <dd className={cn("truncate font-medium", row.pic ? "text-os-ink" : "text-amber-700")}>{row.pic?.name ?? t("noOwner")}</dd>
        </div>
        <div className="min-w-0">
          <dt className="text-slate-500">{t("capPerTask")}</dt>
          <dd className="font-medium tabular-nums text-os-ink">{cost.capPerTaskVnd === null ? <span className="text-slate-400">{t("notSet")}</span> : money.vnd(cost.capPerTaskVnd)}</dd>
        </div>
        <div className="min-w-0">
          <dt className="text-slate-500">{t("monthCost")}</dt>
          <dd className={cn("font-medium tabular-nums", near ? "text-os-danger" : "text-os-ink")} data-month-cost-warn={near || undefined}>
            {money.vnd(cost.monthCostVnd)} / {cost.capMonthlyVnd === null ? <span className="text-slate-400">{t("notSet")}</span> : money.vnd(cost.capMonthlyVnd)}
          </dd>
        </div>
      </dl>
      <div className="flex flex-wrap items-center gap-2">
        {canManage && <AgentPowerButton botId={row.id} name={row.name} stopped={row.stopped} ownerActive={cost.ownerActive} />}
        <CostLogButton botId={row.id} name={row.name} />
        {canManageCeo && <CostCapsButton botId={row.id} name={row.name} cost={cost} />}
        <Link href={agentHref(row.id)} className={BTN_GHOST}>
          {t("open")}
        </Link>
      </div>
    </section>
  );
}

// ---------- Dừng / Bật ----------

export function AgentPowerButton({ botId, name, stopped, ownerActive }: { botId: string; name: string; stopped: boolean; ownerActive: boolean }) {
  const t = useTranslations("components.dataHub.agents");
  const { run, busy } = useFinanceAction();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const blocked = stopped && !ownerActive;
  async function confirm() {
    const ok = await run(() => controlAgent(botId, { kind: stopped ? "RESUME" : "STOP", reason }), stopped ? t("started") : t("stopped"));
    if (ok !== null) setOpen(false);
  }
  return (
    <span className="inline-flex flex-col">
      <button
        type="button"
        onClick={() => {
          setReason("");
          setOpen(true);
        }}
        disabled={blocked}
        title={blocked ? t("startNeedsOwner") : undefined}
        className={cn(stopped ? OS_ACTION_CLASS : BTN_DANGER, "disabled:cursor-not-allowed disabled:opacity-50")}
        data-agent-power={stopped ? "start" : "stop"}
      >
        {stopped ? <Play size={12} aria-hidden /> : <Pause size={12} aria-hidden />} {stopped ? t("start") : t("stop")}
      </button>
      {blocked && <span className="mt-0.5 text-[11px] text-amber-700" data-agent-needs-owner>{t("startNeedsOwner")}</span>}
      <FinModal
        open={open}
        title={stopped ? t("startTitle", { name }) : t("stopTitle", { name })}
        onClose={() => setOpen(false)}
        busy={busy}
        width={520}
        footer={
          <DhModalFooter busy={busy} onClose={() => setOpen(false)} onSave={confirm} danger={!stopped} disabled={!reason.trim()} saveLabel={stopped ? t("start") : t("stop")} />
        }
      >
        <p className="mb-3 text-[13px] text-slate-700">{stopped ? t("startBody") : t("stopBody")}</p>
        <TextAreaField label={t("reason")} value={reason} onChange={setReason} />
      </FinModal>
    </span>
  );
}

// ---------- Tỷ giá ----------

function RateCard({ rate, canManageCeo }: { rate: UsdVndRateView; canManageCeo: boolean }) {
  const t = useTranslations("components.dataHub.agents");
  const { locale } = useDataHubT();
  const appLocale = useAppLocale();
  const { run, busy } = useFinanceAction();
  const [value, setValue] = useState(rate.value ?? "");
  const shown = rate.value ? t("rateValue", { rate: formatVnd(Number(rate.value), appLocale) }) : null;
  return (
    <SectionCard title={t("rateTitle")} subtitle={t("rateHint")} className="!p-4" id="usd-vnd-rate">
      {!rate.value && canManageCeo && (
        <p role="alert" className="mb-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] font-medium text-amber-900" data-rate-missing>
          {t("rateNotSetHint")}
        </p>
      )}
      {canManageCeo ? (
        <div className="flex flex-wrap items-end gap-2">
          <TextField label={t("rateLabel")} value={value} onChange={setValue} className="w-48" />
          <button
            type="button"
            disabled={busy || !value.trim()}
            onClick={() => run(() => saveUsdVndRate({ rate: value }), t("rateSaved"))}
            className={OS_ACTION_CLASS}
            data-save-rate
          >
            {busy ? t("saving") : t("rateSave")}
          </button>
          {rate.updatedAt && <Hint className="pb-2">{t("rateUpdated", { time: formatDateTime(rate.updatedAt, locale) })}</Hint>}
        </div>
      ) : (
        <p className="text-[13px] font-medium text-os-ink">
          {shown ?? <span className="text-slate-400">{t("rateNotSet")}</span>}
          {rate.updatedAt && <span className="ml-2 text-[11px] font-normal text-slate-500">{t("rateUpdated", { time: formatDateTime(rate.updatedAt, locale) })}</span>}
        </p>
      )}
      {!canManageCeo && <Hint className="mt-1">{t("viewOnlyCaps")}</Hint>}
    </SectionCard>
  );
}

// ---------- Trần chi phí (CEO) ----------

export function CostCapsButton({ botId, name, cost }: { botId: string; name: string; cost: AgentCostView }) {
  const t = useTranslations("components.dataHub.agents");
  const { run, busy } = useFinanceAction();
  const [open, setOpen] = useState(false);
  const [perTask, setPerTask] = useState<number | null>(cost.capPerTaskVnd);
  const [monthly, setMonthly] = useState<number | null>(cost.capMonthlyVnd);
  async function save() {
    const r = await run(
      () => saveAgentCostCaps(botId, { perTask, monthly }),
      (res) => (res.resumed ? t("capsResumed") : res.changed ? t("capsSaved") : t("capsNoChange")),
    );
    if (r !== null) setOpen(false);
  }
  return (
    <>
      <button
        type="button"
        className={BTN_GHOST}
        onClick={() => {
          setPerTask(cost.capPerTaskVnd);
          setMonthly(cost.capMonthlyVnd);
          setOpen(true);
        }}
        data-edit-caps
      >
        <Settings2 size={12} aria-hidden /> {t("editCaps")}
      </button>
      <FinModal
        open={open}
        title={t("capsTitle", { name })}
        onClose={() => setOpen(false)}
        busy={busy}
        width={520}
        footer={<DhModalFooter busy={busy} onClose={() => setOpen(false)} onSave={save} />}
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <MoneyField label={t("capPerTask")} value={perTask} onChange={setPerTask} />
          <MoneyField label={t("capMonthly")} value={monthly} onChange={setMonthly} />
        </div>
        <Hint className="mt-2">{t("capsHint")}</Hint>
      </FinModal>
    </>
  );
}

// ---------- Nhật ký chi phí ----------

export function CostLogButton({ botId, name }: { botId: string; name: string }) {
  const t = useTranslations("components.dataHub.agents");
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={BTN_GHOST} onClick={() => setOpen(true)} data-cost-log>
        <Receipt size={12} aria-hidden /> {t("costLog")}
      </button>
      {open && <CostLogModal botId={botId} name={name} onClose={() => setOpen(false)} />}
    </>
  );
}

function CostLogModal({ botId, name, onClose }: { botId: string; name: string; onClose: () => void }) {
  const t = useTranslations("components.dataHub.agents");
  const { locale } = useDataHubT();
  const money = useMoney();
  const [month, setMonth] = useState(() => vnMonthOf(new Date()));
  const [page, setPage] = useState(1);
  const [data, setData] = useState<AgentCostLogView | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (m: string, p: number) => {
    setLoading(true);
    setError(null);
    try {
      setData(await getAgentCostLog(botId, m, p));
    } catch (err) {
      setError(actionErrorMessage(err, t("loadError")));
    } finally {
      setLoading(false);
    }
  }, [botId, t]);

  useEffect(() => {
    void load(month, page);
  }, [load, month, page]);

  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  return (
    <FinModal
      open
      title={t("costLogTitle", { name })}
      onClose={onClose}
      width={760}
      footer={
        <button type="button" className={BTN_GHOST} onClick={onClose}>
          {t("close")}
        </button>
      }
    >
      <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
        <label className="flex flex-col gap-1 text-[12px] font-medium text-slate-600">
          {t("month")}
          <input
            type="month"
            value={month}
            onChange={(e) => {
              if (!e.target.value) return;
              setMonth(e.target.value);
              setPage(1);
            }}
            className="h-8 rounded-md border border-os-line bg-white px-2 text-[13px] text-os-ink"
            data-cost-log-month
          />
        </label>
        {data && data.rate === null && <StatusChip label={t("rateNotSet")} tone="yellow" />}
      </div>
      {loading ? (
        <p className="py-6 text-center text-[13px] text-slate-500" role="status" data-cost-log-loading>
          {t("loading")}
        </p>
      ) : error ? (
        <p role="alert" className="py-6 text-center text-[13px] text-os-danger">
          {error}
        </p>
      ) : !data || data.rows.length === 0 ? (
        <Hint className="py-6 text-center">{t("logEmpty")}</Hint>
      ) : (
        <>
          <OsTable
            columns={[
              { key: "at", header: t("logTime"), mobile: "title", cell: (r) => formatDateTime(r.at, locale) },
              { key: "task", header: t("logTask"), cell: (r) => <TaskRefText task={r.task} /> },
              {
                key: "usd",
                header: t("logUsd"),
                cell: (r) => (
                  <span className="tabular-nums">
                    {money.usd(r.costUsd)}
                    {r.missingCost && <span className="ml-1 block text-[10px] text-amber-700" data-missing-cost>{t("missingCost")}</span>}
                  </span>
                ),
              },
              { key: "vnd", header: t("logVnd"), mobile: "status", cell: (r) => <span className="tabular-nums">{money.vnd(r.costVnd)}</span> },
            ]}
            rows={data.rows}
            rowKey={(r) => r.id}
          />
          <div className="mt-3 flex items-center justify-between gap-2 text-[12px] text-slate-600">
            <button type="button" className={BTN_GHOST} disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
              {t("prev")}
            </button>
            <span>{t("pageInfo", { page: data.page, pages, total: data.total })}</span>
            <button type="button" className={BTN_GHOST} disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>
              {t("next")}
            </button>
          </div>
        </>
      )}
    </FinModal>
  );
}

/** Khối "Chi phí agent" ở trang chi tiết 1 agent: owner, 2 trần, chi phí tháng, nút sửa trần (CEO) + nhật ký chi phí. */
export function AgentCostCard({ botId, name, ownerName, cost, canManageCeo }: { botId: string; name: string; ownerName: string | null; cost: AgentCostView; canManageCeo: boolean }) {
  const t = useTranslations("components.dataHub.agents");
  const money = useMoney();
  const near = costNearCap(cost.monthCostVnd, cost.capMonthlyVnd);
  return (
    <SectionCard
      title={t("costSection")}
      action={
        <>
          <CostLogButton botId={botId} name={name} />
          {canManageCeo && <CostCapsButton botId={botId} name={name} cost={cost} />}
        </>
      }
    >
      <dl className="grid grid-cols-1 gap-3 text-[13px] sm:grid-cols-3">
        <div>
          <dt className="text-[12px] text-slate-500">{t("owner")}</dt>
          <dd className={cn("font-medium", ownerName ? "text-os-ink" : "text-amber-700")}>{ownerName ?? t("noOwner")}</dd>
        </div>
        <div>
          <dt className="text-[12px] text-slate-500">{t("capPerTask")}</dt>
          <dd className="font-medium tabular-nums">{cost.capPerTaskVnd === null ? <span className="text-slate-400">{t("notSet")}</span> : money.vnd(cost.capPerTaskVnd)}</dd>
        </div>
        <div>
          <dt className="text-[12px] text-slate-500">{t("monthCost")}</dt>
          <dd className={cn("font-medium tabular-nums", near && "text-os-danger")}>
            {money.vnd(cost.monthCostVnd)} / {cost.capMonthlyVnd === null ? <span className="text-slate-400">{t("notSet")}</span> : money.vnd(cost.capMonthlyVnd)}
          </dd>
          {cost.pauseReason === "MONTHLY_CAP" && (
            <span className="mt-1 inline-block">
              <StatusChip label={t("statusPausedCap")} tone="red" />
            </span>
          )}
        </div>
      </dl>
      {!canManageCeo && <Hint className="mt-2">{t("viewOnlyCaps")}</Hint>}
    </SectionCard>
  );
}
