"use client";

import { useEffect, useState } from "react";
import { SidePanel } from "@/components/side-panel";
import { PanelSection } from "@/components/panel/panel-kit";
import { UserAvatar } from "@/components/ui/user-avatar";
import { getAgentRecent } from "@/actions/agent-live";
import { actionErrorMessage } from "@/lib/action-error";
import { clockLabel, type OutcomeKind, type Tone } from "@/lib/agent/live-model";
import type { AgentOutcomeView, BotQueue, LiveLane, QueueItem } from "@/lib/agent/live-types";
import { cn } from "@/lib/utils";
import { FOCUS, RoleChip, RunConfigChip, StateChip, TONE_CHIP } from "./live-ui";
import { RUN_CONFIG_CHIP } from "@/components/agents/run-config-chip";
import { LaneJob, laneElapsed } from "./live-now";

// Panel khi bấm 1 dòng agent (SidePanel phẳng của app, portal ra body): hàng việc của bot — Đang làm · Chưa làm (xếp hàng) · Đang đợi
// (kèm lý do) · Xong gần đây (10 kết quả mới nhất trong bình luận của bot). Chỉ xem, không điều khiển agent.

interface PanelProps {
  /** null = đóng. */
  lane: LiveLane | null;
  queue: BotQueue | undefined;
  now: Date;
  onClose: () => void;
}

const OUTCOME_TONE: Record<OutcomeKind, Tone> = { done: "good", passed: "good", returned: "wait", "needs-human": "alert", error: "alert" };

export function LiveAgentPanel({ lane, queue, now, onClose }: PanelProps) {
  return (
    <SidePanel
      open={lane !== null}
      onClose={onClose}
      width="w-full sm:w-[560px]"
      title={
        lane && (
          <span className="flex min-w-0 items-center gap-2.5">
            <UserAvatar name={lane.botName} avatarUrl={lane.avatarUrl} className="size-7 shrink-0 rounded-full bg-slate-200 text-[10px] font-semibold text-slate-600" />
            <span className="truncate">
              {lane.botName}
              {lane.multiInstance && lane.agentName && <span className="font-normal text-slate-500"> · {lane.agentName}</span>}
            </span>
            <RoleChip role={lane.role} agentName={lane.agentName} />
            <RunConfigChip config={lane.config} now={now} className={cn(RUN_CONFIG_CHIP, "hidden shrink-0 sm:inline-flex")} />
          </span>
        )
      }
      headerExtra={lane && <StateChip state={lane.state} />}
    >
      {lane && <PanelBody key={lane.botId} lane={lane} queue={queue} now={now} />}
    </SidePanel>
  );
}

function PanelBody({ lane, queue, now }: { lane: LiveLane; queue: BotQueue | undefined; now: Date }) {
  const [recent, setRecent] = useState<AgentOutcomeView[] | null>(null);
  const [recentError, setRecentError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    getAgentRecent(lane.botId).then(
      (rows) => alive && setRecent(rows),
      (err: unknown) => alive && setRecentError(actionErrorMessage(err, "Không tải được việc gần đây")),
    );
    return () => {
      alive = false;
    };
  }, [lane.botId]);

  return (
    <div className="px-4 pb-6 pt-1">
      {lane.config && (
        <p className="px-1 pt-2 sm:hidden">
          <RunConfigChip config={lane.config} now={now} />
        </p>
      )}
      <PanelSection title="Lúc này" action={laneElapsed(lane, now)}>
        <div className="px-1 py-1 text-[13px]">
          <LaneJob lane={lane} now={now} wrap />
        </div>
      </PanelSection>
      <p className="px-1 pb-1 pt-3 text-[12px] text-slate-500">Hàng việc dưới đây chỉ tính việc ở space bạn xem được.</p>
      <Group title="Đang làm" items={queue?.doing ?? []} empty="Không làm việc nào lúc này" />
      <Group title="Chưa làm (xếp hàng)" items={queue?.todo ?? []} empty="Không có việc đang chờ agent nhận" />
      <Group title="Đang đợi" items={queue?.waiting ?? []} empty="Không có việc đang đợi" />
      <PanelSection title="Xong gần đây" action={recent ? String(recent.length) : undefined}>
        {recentError && (
          <p role="alert" className="px-1 py-2 text-[13px] text-red-600">
            {recentError}
          </p>
        )}
        {!recent && !recentError && <p className="px-1 py-2 text-[13px] text-slate-500">Đang tải…</p>}
        {recent && recent.length === 0 && <p className="px-1 py-2 text-[13px] text-slate-500">Chưa có kết quả nào.</p>}
        {recent && recent.length > 0 && (
          <ul className="divide-y divide-slate-100">
            {recent.map((r) => (
              <li key={r.id}>
                <RowLink href={r.href}>
                  <span className="flex min-w-0 items-center gap-2">
                    {r.code && <span className="shrink-0 font-semibold text-blue-700">{r.code}</span>}
                    <ReasonChip tone={OUTCOME_TONE[r.kind]}>{r.label}</ReasonChip>
                    <span className="ml-auto shrink-0 text-[12px] tabular-nums text-slate-500">{clockLabel(r.at, now)}</span>
                  </span>
                  {r.title && <span className="mt-0.5 block truncate text-slate-700">{r.title}</span>}
                </RowLink>
              </li>
            ))}
          </ul>
        )}
      </PanelSection>
    </div>
  );
}

function Group({ title, items, empty }: { title: string; items: QueueItem[]; empty: string }) {
  return (
    <PanelSection title={title} action={String(items.length)}>
      {items.length === 0 ? (
        <p className="px-1 py-2 text-[13px] text-slate-500">{empty}</p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {items.map((it) => (
            <li key={it.key}>
              <RowLink href={it.href}>
                <span className="flex min-w-0 items-center gap-2">
                  <span className="shrink-0 font-semibold text-blue-700">{it.code}</span>
                  <span className="min-w-0 truncate font-medium text-slate-900">{it.title}</span>
                  {it.reason && (
                    <span className="ml-auto shrink-0">
                      <ReasonChip tone={it.tone ?? "calm"}>{it.reason}</ReasonChip>
                    </span>
                  )}
                </span>
                <span className="mt-0.5 block truncate text-[12px] text-slate-500">{it.plain}</span>
              </RowLink>
            </li>
          ))}
        </ul>
      )}
    </PanelSection>
  );
}

function ReasonChip({ tone, children }: { tone: Tone; children: React.ReactNode }) {
  return <span className={cn("inline-flex shrink-0 rounded-full border px-2 py-px text-[11px] font-semibold", TONE_CHIP[tone])}>{children}</span>;
}

function RowLink({ href, children }: { href: string | null; children: React.ReactNode }) {
  const cls = "block rounded-md px-1 py-2 text-[13px]";
  return href ? (
    <a href={href} className={cn(cls, "hover:bg-slate-50", FOCUS)}>
      {children}
    </a>
  ) : (
    <div className={cls}>{children}</div>
  );
}
