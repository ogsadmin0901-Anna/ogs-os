"use client";

import Link from "next/link";
import { useState } from "react";
import { Bot, Pause, Play, ShieldAlert } from "lucide-react";
import { FormGrid, OsTable, OS_ACTION_CLASS, SectionCard, StatusChip, type OsColumn, type StatusTone } from "@/components/os/os-ui";
import { ScreenEmpty } from "@/components/screen-state";
import { Switch } from "@/components/ui/switch";
import { UserAvatar } from "@/components/ui/user-avatar";
import { FinModal, InfoGrid, SelectField, TextAreaField, TextField, useFinanceAction } from "@/components/finance/finance-ui";
import { useDataHubT } from "@/components/data-hub/data-hub-locale";
import { BTN_DANGER, BTN_GHOST, DhModalFooter, Hint, MultilineText, TaskRefText } from "@/components/data-hub/data-hub-ui";
import { controlAgent, saveAgentProfile } from "@/actions/data-hub-agents";
import { PROFILE_FIELDS, type AgentProfileInput } from "@/lib/agent/control-model";
import { formatDateTime, formatDuration, isDataHubMsgKey, type DataHubMsgKey } from "@/lib/data-hub/data-hub-i18n";
import type { AgentDetailView, AgentListRow, LiveStateKey, PersonRef } from "@/lib/data-hub/data-hub-types";
import { cn } from "@/lib/utils";

// Tab Agent Control của Data Hub (OGS-83 · 07.3): danh sách bot (?tab=agents) + chi tiết 1 bot (?tab=agents&bot=<id>): hồ sơ vận hành,
// Dừng / Chạy lại (hỏi xác nhận + lý do), công tắc Chỉ đọc, run log, nguồn đã đọc, trạng thái duyệt, nhật ký điều khiển. Nút sửa chỉ
// hiện khi có quyền (máy chủ kiểm lại — actions/data-hub-agents.ts).

const agentHref = (id: string) => `/data-hub?tab=agents&bot=${encodeURIComponent(id)}`;

/** Dòng quy tắc cố định (spec 07.3). */
export function AgentRuleBanner() {
  const { t } = useDataHubT();
  return (
    <div role="note" data-agent-rule className="mb-4 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2">
      <ShieldAlert size={16} aria-hidden className="mt-0.5 shrink-0 text-amber-700" />
      <div className="min-w-0">
        <p className="text-[12px] font-semibold text-amber-900">{t("ag.rule")}</p>
        <p className="text-[11px] text-amber-800">{t("ag.ruleHint")}</p>
      </div>
    </div>
  );
}

function RunStatusChip({ stopped }: { stopped: boolean }) {
  const { t } = useDataHubT();
  return <StatusChip label={t(stopped ? "ag.status.stopped" : "ag.status.running")} tone={stopped ? "red" : "green"} />;
}

function ReadOnlyChip({ on }: { on: boolean }) {
  const { t } = useDataHubT();
  return <StatusChip label={on ? `${t("ag.readOnly")}: ${t("ag.readOnly.on")}` : `${t("ag.readOnly")}: ${t("ag.readOnly.off")}`} tone={on ? "yellow" : "gray"} />;
}

// ---------- Danh sách ----------

export function AgentListPanel({ rows }: { rows: readonly AgentListRow[] }) {
  const { t, locale } = useDataHubT();
  const columns: OsColumn<AgentListRow>[] = [
    {
      key: "name",
      header: t("ag.col.name"),
      mobile: "title",
      cell: (r) => (
        <span className="flex min-w-0 items-center gap-2">
          <UserAvatar name={r.name} avatarUrl={r.avatarUrl} className="h-6 w-6 rounded-full text-[10px]" />
          <span className="min-w-0">
            <span className="block truncate font-semibold text-[#1A2B20]">{r.name}</span>
            <span className="block truncate text-[10px] text-slate-500">@{r.username}</span>
          </span>
        </span>
      ),
    },
    { key: "status", header: t("ag.col.status"), mobile: "status", cell: (r) => <RunStatusChip stopped={r.stopped} /> },
    {
      key: "readOnly",
      header: t("ag.col.readOnly"),
      cell: (r) => <StatusChip label={t(r.readOnly ? "ag.readOnly.on" : "ag.readOnly.off")} tone={r.readOnly ? "yellow" : "gray"} />,
    },
    { key: "pic", header: t("ag.col.pic"), cell: (r) => r.pic?.name ?? <span className="text-slate-400">—</span> },
    {
      key: "lastRun",
      header: t("ag.col.lastRun"),
      cell: (r) => (r.lastRunAt ? formatDateTime(r.lastRunAt, locale) : <span className="text-slate-400">{t("ag.never")}</span>),
    },
  ];
  return (
    <SectionCard num="07.3" title={t("ag.listTitle")} subtitle={t("ag.listSubtitle")}>
      <OsTable
        columns={columns}
        rows={rows}
        rowKey={(r) => r.id}
        openHref={(r) => agentHref(r.id)}
        openLabel={`${t("common.open")} →`}
        mobileOpenLabel={t("ag.openMobile")}
        empty={<ScreenEmpty icon={<Bot size={22} />} title={t("ag.emptyTitle")} hint={t("ag.emptyHint")} />}
      />
    </SectionCard>
  );
}

export function AgentNotFound() {
  const { t } = useDataHubT();
  return (
    <ScreenEmpty
      icon={<Bot size={22} />}
      title={t("ag.notFoundTitle")}
      hint={t("ag.notFoundHint")}
      action={
        <Link href="/data-hub?tab=agents" className={BTN_GHOST}>
          {t("ag.back")}
        </Link>
      }
    />
  );
}

// ---------- Chi tiết ----------

export function AgentDetailPanel({ detail, people, canManage }: { detail: AgentDetailView; people: readonly PersonRef[]; canManage: boolean }) {
  const { t } = useDataHubT();
  const { bot } = detail;
  return (
    <div className="min-w-0" data-agent-detail={bot.id}>
      <Link href="/data-hub?tab=agents" className="mb-3 inline-flex text-[12px] font-medium text-[#377301] hover:underline">
        {t("ag.back")}
      </Link>
      <div className="mb-4 flex flex-wrap items-center gap-3 rounded-[10px] bg-white p-4 shadow-[0_1px_2px_rgba(16,40,24,0.06)]">
        <UserAvatar name={bot.name} avatarUrl={bot.avatarUrl} className="h-10 w-10 rounded-full text-[13px]" />
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-[16px] font-bold text-[#1A2B20]">{bot.name}</h2>
          <p className="truncate text-[11px] text-slate-500">@{bot.username}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <RunStatusChip stopped={detail.stopped} />
          <ReadOnlyChip on={detail.readOnly} />
        </div>
      </div>
      {!canManage && <Hint className="mb-3">{t("common.viewOnly")}</Hint>}
      <div className="grid grid-cols-1 gap-x-4 lg:grid-cols-3">
        <div className="min-w-0 lg:col-span-2">
          <ProfileCard detail={detail} people={people} canManage={canManage} />
        </div>
        <div className="min-w-0">
          <ControlCard detail={detail} canManage={canManage} />
        </div>
      </div>
      <RunLogCard detail={detail} />
      <SourcesCard detail={detail} />
      <ApprovalCard detail={detail} />
      <ControlLogCard detail={detail} />
    </div>
  );
}

const LONG_FIELDS = new Set(["goal", "scope", "dataAllowed", "approvalNeeded"]);

function emptyProfile(detail: AgentDetailView): Record<(typeof PROFILE_FIELDS)[number], string> {
  const p = detail.profile;
  return {
    goal: p?.goal ?? "",
    scope: p?.scope ?? "",
    dataAllowed: p?.dataAllowed ?? "",
    approvalNeeded: p?.approvalNeeded ?? "",
    picUserId: p?.picUserId ?? "",
    schedule: p?.schedule ?? "",
    stopCondition: p?.stopCondition ?? "",
  };
}

function ProfileCard({ detail, people, canManage }: { detail: AgentDetailView; people: readonly PersonRef[]; canManage: boolean }) {
  const { t, locale } = useDataHubT();
  const { run, busy } = useFinanceAction();
  const [f, setF] = useState(() => emptyProfile(detail));
  const set = (k: keyof typeof f, v: string) => setF((p) => ({ ...p, [k]: v }));
  const p = detail.profile;
  const subtitle = p ? t("ag.profileUpdated", { time: formatDateTime(p.updatedAt, locale), name: p.updatedBy ?? "—" }) : t("ag.profileNever");
  const picName = (id: string | null | undefined) => (id ? (people.find((x) => x.id === id)?.name ?? "—") : null);

  if (!canManage) {
    return (
      <SectionCard title={t("ag.profileTitle")} subtitle={subtitle}>
        <InfoGrid
          items={PROFILE_FIELDS.map((k) => ({
            label: t(`ag.f.${k}`),
            value: k === "picUserId" ? picName(p?.picUserId) : <MultilineText text={p?.[k] ?? null} />,
          }))}
        />
      </SectionCard>
    );
  }

  async function save() {
    const payload: AgentProfileInput = { ...f, picUserId: f.picUserId || null };
    await run(() => saveAgentProfile(detail.bot.id, payload), (r) => (r.changed ? t("ag.savedProfile") : t("ag.noChange")));
  }

  return (
    <SectionCard
      title={t("ag.profileTitle")}
      subtitle={subtitle}
      action={
        <button type="button" onClick={save} disabled={busy} className={OS_ACTION_CLASS} data-save-profile>
          {busy ? t("common.saving") : t("ag.saveProfile")}
        </button>
      }
    >
      <FormGrid className="lg:grid-cols-2">
        {PROFILE_FIELDS.filter((k) => LONG_FIELDS.has(k)).map((k) => (
          <TextAreaField key={k} label={t(`ag.f.${k}`)} value={f[k]} onChange={(v) => set(k, v)} />
        ))}
        <SelectField
          label={t("ag.f.picUserId")}
          value={f.picUserId}
          onChange={(v) => set("picUserId", v)}
          options={[{ value: "", label: t("ag.f.noPic") }, ...people.map((x) => ({ value: x.id, label: x.name }))]}
          placeholder={t("ag.f.noPic")}
        />
        <TextField label={t("ag.f.schedule")} value={f.schedule} onChange={(v) => set("schedule", v)} placeholder={t("ag.f.schedulePh")} />
        <TextField
          label={t("ag.f.stopCondition")}
          value={f.stopCondition}
          onChange={(v) => set("stopCondition", v)}
          placeholder={t("ag.f.stopConditionPh")}
          className="lg:col-span-2"
        />
      </FormGrid>
    </SectionCard>
  );
}

type Pending = "STOP" | "RESUME" | "READONLY_ON" | "READONLY_OFF";

function ControlCard({ detail, canManage }: { detail: AgentDetailView; canManage: boolean }) {
  const { t } = useDataHubT();
  const { run, busy } = useFinanceAction();
  const [pending, setPending] = useState<Pending | null>(null);
  const [reason, setReason] = useState("");
  const name = detail.bot.name;
  const open = (p: Pending) => {
    setReason("");
    setPending(p);
  };
  const needsReason = pending === "STOP" || pending === "RESUME";
  const titles: Record<Pending, string> = {
    STOP: t("ag.confirmStopTitle", { name }),
    RESUME: t("ag.confirmResumeTitle", { name }),
    READONLY_ON: t("ag.confirmReadOnlyOnTitle", { name }),
    READONLY_OFF: t("ag.confirmReadOnlyOffTitle", { name }),
  };
  const bodies: Record<Pending, string> = {
    STOP: t("ag.confirmStopBody"),
    RESUME: t("ag.confirmResumeBody"),
    READONLY_ON: t("ag.confirmReadOnlyOnBody"),
    READONLY_OFF: t("ag.confirmReadOnlyOffBody"),
  };
  const done: Record<Pending, string> = {
    STOP: t("ag.doneStop"),
    RESUME: t("ag.doneResume"),
    READONLY_ON: t("ag.doneReadOnlyOn"),
    READONLY_OFF: t("ag.doneReadOnlyOff"),
  };
  async function confirm() {
    if (!pending) return;
    const cmd =
      pending === "STOP" || pending === "RESUME" ? { kind: pending, reason } : { kind: "READONLY" as const, on: pending === "READONLY_ON", reason };
    const ok = await run(() => controlAgent(detail.bot.id, cmd), done[pending]);
    if (ok !== null) setPending(null);
  }

  return (
    <SectionCard title={t("ag.ctrlTitle")}>
      <div className="space-y-4">
        <div>
          <div className="mb-1 flex items-center justify-between gap-2">
            <RunStatusChip stopped={detail.stopped} />
            {canManage &&
              (detail.stopped ? (
                <button type="button" onClick={() => open("RESUME")} className={OS_ACTION_CLASS} data-agent-resume>
                  <Play size={12} aria-hidden /> {t("ag.resume")}
                </button>
              ) : (
                <button type="button" onClick={() => open("STOP")} className={BTN_DANGER} data-agent-stop>
                  <Pause size={12} aria-hidden /> {t("ag.stop")}
                </button>
              ))}
          </div>
          <Hint>{t("ag.stopHint")}</Hint>
        </div>
        <div className="border-t border-[#EEF2EF] pt-3">
          <div className="mb-1 flex items-center justify-between gap-2">
            <span id={`ro-${detail.bot.id}`} className="text-[12px] font-semibold text-[#1A2B20]">
              {t("ag.readOnly")}
            </span>
            <Switch
              checked={detail.readOnly}
              disabled={!canManage}
              onChange={(on) => open(on ? "READONLY_ON" : "READONLY_OFF")}
              aria-labelledby={`ro-${detail.bot.id}`}
            />
          </div>
          <Hint>{t("ag.readOnlyHint")}</Hint>
        </div>
      </div>
      <FinModal
        open={pending !== null}
        title={pending ? titles[pending] : ""}
        onClose={() => setPending(null)}
        busy={busy}
        width={520}
        footer={
          <DhModalFooter
            busy={busy}
            onClose={() => setPending(null)}
            onSave={confirm}
            danger={pending === "STOP"}
            disabled={needsReason && !reason.trim()}
            saveLabel={pending === "STOP" ? t("ag.stop") : pending === "RESUME" ? t("ag.resume") : t("common.save")}
          />
        }
      >
        {pending && <p className="mb-3 text-[13px] text-slate-700">{bodies[pending]}</p>}
        <TextAreaField label={needsReason ? t("ag.reasonRequired") : t("ag.reason")} value={reason} onChange={setReason} />
        {needsReason && <Hint className="mt-1">{t("ag.reasonPh")}</Hint>}
      </FinModal>
    </SectionCard>
  );
}

const LIVE_TONE: Record<LiveStateKey, StatusTone> = {
  working: "green",
  idle: "gray",
  paused: "yellow",
  waiting: "yellow",
  error: "red",
  offline: "red",
  unknown: "gray",
};

function liveKey(state: LiveStateKey): DataHubMsgKey {
  const key = `ag.live.${state}`;
  return isDataHubMsgKey(key) ? key : "ag.live.empty";
}

function RunLogCard({ detail }: { detail: AgentDetailView }) {
  const { t, locale } = useDataHubT();
  return (
    <SectionCard title={t("ag.runsTitle")} subtitle={t("ag.runsSubtitle")}>
      <h3 className="mb-2 text-[12px] font-bold text-[#1A2B20]">{t("ag.liveTitle")}</h3>
      {detail.live.length === 0 ? (
        <Hint className="mb-3">{t("ag.live.empty")}</Hint>
      ) : (
        <ul className="mb-4 space-y-1.5">
          {detail.live.map((l) => (
            <li key={l.agentName} className="flex flex-wrap items-center gap-2 text-[12px]">
              <span className="font-semibold text-slate-800">{l.agentName}</span>
              <StatusChip label={t(liveKey(l.state))} tone={LIVE_TONE[l.state]} />
              {l.label && <span className="text-slate-600">{l.label}</span>}
              {l.task && <TaskRefText task={l.task} />}
              <span className="text-[11px] text-slate-400">{t("ag.live.updated", { time: formatDateTime(l.updatedAt, locale) })}</span>
            </li>
          ))}
        </ul>
      )}
      <OsTable
        columns={[
          { key: "at", header: t("ag.runs.time"), mobile: "title", cell: (r) => formatDateTime(r.at, locale) },
          { key: "instance", header: t("ag.runs.instance"), cell: (r) => r.agentName },
          { key: "role", header: t("ag.runs.role"), cell: (r) => r.role },
          { key: "task", header: t("ag.runs.task"), cell: (r) => <TaskRefText task={r.task} /> },
          { key: "step", header: t("ag.runs.step"), cell: (r) => r.step },
          {
            key: "result",
            header: t("ag.runs.result"),
            mobile: "status",
            cell: (r) => (
              <span title={r.error ?? undefined}>
                <StatusChip label={t(r.ok ? "ag.runs.ok" : "ag.runs.fail")} tone={r.ok ? "green" : "red"} />
              </span>
            ),
          },
          { key: "duration", header: t("ag.runs.duration"), cell: (r) => formatDuration(r.durationMs, locale) },
        ]}
        rows={detail.runs}
        rowKey={(r) => r.id}
        empty={<Hint className="py-3">{t("ag.runs.empty")}</Hint>}
      />
    </SectionCard>
  );
}

function SourcesCard({ detail }: { detail: AgentDetailView }) {
  const { t, locale } = useDataHubT();
  return (
    <SectionCard title={t("ag.sourcesTitle")} subtitle={t("ag.sourcesSubtitle")}>
      <h3 className="mb-2 text-[12px] font-bold text-[#1A2B20]">{t("ag.sources.tasks")}</h3>
      {detail.sourceTasks.length === 0 ? (
        <Hint className="mb-3">{t("ag.sources.emptyTasks")}</Hint>
      ) : (
        <ul className="mb-4 flex flex-wrap gap-x-4 gap-y-1 text-[12px]">
          {detail.sourceTasks.map((task) => (
            <li key={task.code} className="min-w-0">
              <TaskRefText task={task} />
            </li>
          ))}
        </ul>
      )}
      <h3 className="mb-2 text-[12px] font-bold text-[#1A2B20]">{t("ag.sources.memory")}</h3>
      <OsTable
        columns={[
          { key: "at", header: t("ag.runs.time"), cell: (m) => formatDateTime(m.at, locale) },
          {
            key: "query",
            header: t("ag.sources.query"),
            mobile: "title",
            cell: (m) => (m.query === null ? <span className="text-slate-400">{t("kpi.hiddenFormula")}</span> : <span className="break-words">{m.query}</span>),
          },
          { key: "task", header: t("ag.runs.task"), cell: (m) => <TaskRefText task={m.task} /> },
          { key: "results", header: t("ag.sources.results"), cell: (m) => m.results },
          { key: "used", header: t("ag.sources.used"), cell: (m) => m.used },
        ]}
        rows={detail.memorySearches}
        rowKey={(m) => m.id}
        empty={<Hint className="py-3">{t("ag.sources.emptyMemory")}</Hint>}
      />
    </SectionCard>
  );
}

const WAIT_KEYS: Record<string, DataHubMsgKey> = {
  "ai:cho-lam-ro": "ag.wait.clarify",
  "ai:cho-duyet-spec": "ag.wait.specReview",
  "ai:dev-cho-tra-loi": "ag.wait.devBlocked",
  "ai:cho-duyet-code": "ag.wait.codeReview",
  "ai:cho-test": "ag.wait.testing",
  "ai:cho-nguoi": "ag.wait.humanStep",
  "ai:can-nguoi": "ag.wait.needsHuman",
};

function ApprovalCard({ detail }: { detail: AgentDetailView }) {
  const { t, locale } = useDataHubT();
  return (
    <SectionCard
      title={t("ag.approvalTitle")}
      subtitle={t("ag.approvalSubtitle")}
      action={detail.pendingQuestions > 0 ? <StatusChip label={t("ag.approval.questions", { count: detail.pendingQuestions })} tone="yellow" /> : undefined}
    >
      <OsTable
        columns={[
          { key: "task", header: t("ag.approval.task"), mobile: "title", cell: (a) => <TaskRefText task={a.task} /> },
          {
            key: "state",
            header: t("ag.approval.state"),
            mobile: "status",
            cell: (a) => <StatusChip label={WAIT_KEYS[a.state] ? t(WAIT_KEYS[a.state]) : a.state} tone="yellow" />,
          },
          { key: "updated", header: t("ag.approval.updated"), cell: (a) => formatDateTime(a.updatedAt, locale) },
        ]}
        rows={detail.approvals}
        rowKey={(a) => a.task.code}
        empty={<Hint className="py-3">{t("ag.approval.empty")}</Hint>}
      />
    </SectionCard>
  );
}

const ACTION_TONE: Record<string, StatusTone> = {
  PROFILE: "blue",
  STOP: "red",
  RESUME: "green",
  READONLY_ON: "yellow",
  READONLY_OFF: "gray",
  WRITE_BLOCKED: "red",
};

function ControlLogCard({ detail }: { detail: AgentDetailView }) {
  const { t, locale } = useDataHubT();
  return (
    <SectionCard title={t("ag.logTitle")}>
      <OsTable
        columns={[
          { key: "at", header: t("ag.log.time"), mobile: "title", cell: (l) => formatDateTime(l.at, locale) },
          { key: "actor", header: t("ag.log.actor"), cell: (l) => l.actor ?? <span className="text-slate-500">{t("ag.log.system")}</span> },
          {
            key: "action",
            header: t("ag.log.action"),
            mobile: "status",
            cell: (l) => <StatusChip label={t(`ag.action.${l.action}`)} tone={ACTION_TONE[l.action]} />,
          },
          { key: "reason", header: t("ag.log.reason"), cell: (l) => <MultilineText text={l.reason} /> },
          { key: "detail", header: t("ag.log.detail"), cell: (l) => <span className={cn("break-words text-slate-600", l.action === "WRITE_BLOCKED" && "font-mono text-[11px]")}>{l.detail ?? "—"}</span> },
        ]}
        rows={detail.logs}
        rowKey={(l) => l.id}
        empty={<Hint className="py-3">{t("ag.log.empty")}</Hint>}
      />
    </SectionCard>
  );
}
