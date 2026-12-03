"use client";

import { UserAvatar } from "@/components/ui/user-avatar";
import { clockLabel, elapsedLabel, etaView, LANE_STATE_META, type LaneState } from "@/lib/agent/live-model";
import type { BotQueue, LiveLane } from "@/lib/agent/live-types";
import { cn } from "@/lib/utils";
import { effortLabel, modelLabel, runConfigText, runConfigTitle, type AgentRunConfig } from "@/lib/agent/model-label";
import { roleName, TaskCode } from "./live-ui";
import { StageBar } from "./live-stages";
import s from "./live-board.module.css";

// Phần 1: các làn agent chảy vào trung tâm "Ogs OS" (tông sáng của app). Mỗi làn = 1 bản chạy: ai · đang làm gì / vì sao đứng ·
// đường chảy (chỉ chạy khi đang làm). Thứ tự làn từ server (lib/agent/live-board.ts). Bấm làn → panel hàng việc của bot.
// Khung hẹp (điện thoại): trung tâm thành thẻ ngang ở trên, làn xếp dọc, không có đường chảy.

interface LanesProps {
  lanes: LiveLane[];
  queues: Record<string, BotQueue>;
  now: Date;
  working: number;
  onOpen: (lane: LiveLane) => void;
}

const STATE_CLASS: Record<LaneState, string> = {
  working: s.stWorking,
  paused: s.stPaused,
  waiting: s.stWaiting,
  error: s.stError,
  offline: s.stError,
  idle: s.stIdle,
  unknown: s.stUnknown,
};

export function LiveLanes({ lanes, queues, now, working, onOpen }: LanesProps) {
  return (
    <section aria-labelledby="live-lanes-title" className="space-y-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 id="live-lanes-title" className="text-[15px] font-semibold text-slate-900">
          Các agent
        </h2>
        <p className="text-[13px] text-slate-500">Bấm một làn để xem hàng việc của agent</p>
      </div>
      <div className={s.room}>
        <div className={s.grid}>
          <div className={s.lanes}>
            {lanes.length === 0 && <p className={s.empty}>Chưa có agent nào được cấp quyền chạy.</p>}
            {lanes.map((lane) => (
              <Lane key={lane.id} lane={lane} queue={queues[lane.botId]} now={now} onOpen={onOpen} />
            ))}
          </div>
          <div className={s.hubCol}>
            <div className={cn(s.hub, working === 0 && s.hubIdle)}>
              <div className={s.hubRing}>
                <span className={s.hubOrbit} aria-hidden />
                <span className={s.hubName}>
                  Arena
                  <br />
                  OS
                </span>
              </div>
              <p className={s.hubText}>
                <strong>
                  {working}/{lanes.length}
                </strong>{" "}
                agent đang làm việc. Mọi kết quả đổ về OS.
              </p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

function Lane({ lane, queue, now, onOpen }: { lane: LiveLane; queue: BotQueue | undefined; now: Date; onOpen: (lane: LiveLane) => void }) {
  const meta = LANE_STATE_META[lane.state];
  return (
    <div className={cn(s.lane, STATE_CLASS[lane.state])} onClick={() => onOpen(lane)}>
      <button
        type="button"
        className={cn(s.who, s.focus)}
        onClick={(e) => {
          e.stopPropagation();
          onOpen(lane);
        }}
        aria-label={`Xem hàng việc của ${lane.botName}${lane.agentName ? ` (${lane.agentName})` : ""}`}
      >
        <span className={s.whoSide}>
          <UserAvatar name={lane.botName} avatarUrl={lane.avatarUrl} className={s.avatar} />
          <RunConfigStack config={lane.config} now={now} />
        </span>
        <span className={s.whoText}>
          <span className={s.name}>
            {lane.botName}
            {lane.multiInstance && lane.agentName && <span className={s.instance}> · {lane.agentName}</span>}
          </span>
          <span className={s.chips}>
            <span className={s.role}>{roleName(lane.role, lane.agentName)}</span>
            <span className={s.statePill}>
              <span className={s.stateDot} aria-hidden />
              {meta.label}
            </span>
          </span>
          {queue && <QueueCounts queue={queue} />}
        </span>
      </button>
      <LaneJob lane={lane} now={now} />
      <span className={cn(s.flow, lane.state === "working" && s.flowOn)} aria-hidden />
    </div>
  );
}

/** Model · mức suy nghĩ · trần lượt của bản chạy — xếp dọc dưới ảnh đại diện (chỗ trống sẵn có) để làn không cao thêm. */
function RunConfigStack({ config, now }: { config: AgentRunConfig | null; now: Date }) {
  if (!config) return null;
  return (
    <span className={s.config} title={runConfigTitle(config, now)} aria-label={`Model, mức suy nghĩ, trần lượt: ${runConfigText(config)}`}>
      <span className={s.configModel}>{modelLabel(config.model)}</span>
      <span>{effortLabel(config.effort)}</span>
      {config.maxTurns !== null && <span>{config.maxTurns} lượt</span>}
    </span>
  );
}

function QueueCounts({ queue }: { queue: BotQueue }) {
  return (
    <span className={s.counts}>
      <span>
        Đang làm <b>{queue.doing.length}</b>
      </span>
      <span>
        Chưa làm <b>{queue.todo.length}</b>
      </span>
      <span>
        Đang đợi <b>{queue.waiting.length}</b>
      </span>
      {queue.needsHuman > 0 && <span className={s.countsAlert}>Cần người {queue.needsHuman}</span>}
    </span>
  );
}

/** Ước lượng bước đang chạy: "thường ~12 phút · dự kiến xong ~13:35" / quá thường lệ (vàng) / chưa đủ dữ liệu. */
function LaneEta({ lane, now }: { lane: LiveLane; now: Date }) {
  if (!lane.eta || !lane.since) return null;
  const view = etaView(lane.eta, lane.since, now);
  return <p className={cn(s.eta, view.kind === "late" && s.etaLate, view.kind === "none" && s.etaNone)}>{view.text}</p>;
}

/** Ô giữa làn: việc đang làm (bước bằng chữ lớn + đã bao lâu) hoặc vì sao agent đang đứng. */
function LaneJob({ lane, now }: { lane: LiveLane; now: Date }) {
  const since = lane.since ? elapsedLabel(lane.since, now) : null;
  const task = lane.task && (
    <div className={s.jobTop}>
      <TaskCode code={lane.task.code} href={lane.task.href} />
      <span className={cn(s.jobTitle, !lane.task.title && s.jobTitleHidden)} title={lane.task.title ?? undefined}>
        {lane.task.title ?? "Việc ở space bạn không xem được"}
      </span>
    </div>
  );

  switch (lane.state) {
    case "working":
      return (
        <div className={s.job}>
          {task}
          <div className={s.stepRow}>
            <span className={s.step}>{lane.label ?? "Đang xử lý"}</span>
            {since && <span className={s.elapsed}>{since}</span>}
          </div>
          <LaneEta lane={lane} now={now} />
          {lane.task && <StageBar state={lane.task.aiState} size="lg" skipped={lane.task.skipped} />}
        </div>
      );
    case "paused":
      return (
        <div className={s.job}>
          {task}
          <div className={s.stepRow}>
            <span className={s.step}>Tạm nghỉ</span>
            {since && <span className={s.elapsed}>{since}</span>}
          </div>
          <p className={s.note}>
            <span className={s.noteStrong}>{lane.until ? `Chạy lại lúc ${clockLabel(lane.until, now)}` : "Chờ hạn mức mới"}</span>
            {lane.detail && <> — {lane.detail}</>}
          </p>
        </div>
      );
    case "waiting":
      return (
        <div className={s.job}>
          {task}
          <div className={s.stepRow}>
            <span className={s.step}>Đang chờ máy</span>
            {since && <span className={s.elapsed}>{since}</span>}
          </div>
          <p className={s.note}>
            <span className={s.noteStrong}>{lane.detail ?? lane.label ?? "Chờ tài nguyên trống"}</span>
            {lane.until && <> · thử lại lúc {clockLabel(lane.until, now)}</>}
          </p>
        </div>
      );
    case "error":
      return (
        <div className={s.job}>
          {task}
          <span className={cn(s.step, s.stepAlert)}>Vừa gặp lỗi, sẽ thử lại</span>
          {lane.detail && <p className={s.note}>{lane.detail}</p>}
        </div>
      );
    case "offline":
      return (
        <div className={s.job}>
          <span className={cn(s.step, s.stepAlert)}>Mất kết nối</span>
          <p className={s.note}>
            {lane.updatedAt ? `Báo lần cuối lúc ${clockLabel(lane.updatedAt, now)}.` : null} Máy chạy agent có thể đang tắt hoặc mất mạng.
          </p>
        </div>
      );
    case "idle":
      return (
        <div className={s.job}>
          <span className={cn(s.step, s.stepMuted)}>Rảnh, chờ việc mới</span>
          {since && <p className={s.note}>Rảnh được {since}</p>}
        </div>
      );
    default:
      return (
        <div className={s.job}>
          <span className={cn(s.step, s.stepMuted)}>Chưa báo trạng thái</span>
          <p className={s.note}>Agent này chưa gửi trạng thái lần nào.</p>
        </div>
      );
  }
}
