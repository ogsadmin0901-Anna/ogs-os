import { clockLabel, elapsedLabel, etaView } from "@/lib/agent/live-model";
import type { LiveLane } from "@/lib/agent/live-types";
import { cn } from "@/lib/utils";
import { TaskCode } from "./live-ui";
import { StageBar } from "./live-stages";

// Tóm tắt gọn "agent đang làm gì lúc này" (chữ thường, thanh bước nhỏ) — dùng ở mục "Lúc này" của panel agent.

/** Đã ở trạng thái này bao lâu; mất kết nối → tính từ lần báo cuối. */
export function laneElapsed(lane: LiveLane, now: Date): string {
  if (lane.state === "offline") return lane.updatedAt ? elapsedLabel(lane.updatedAt, now) : "—";
  return lane.since ? elapsedLabel(lane.since, now) : "—";
}

/**
 * Mục "Lúc này" của panel: dòng 1 = mã + tiêu đề việc; dòng 2 = bước đang làm / vì sao agent đang đứng. `wrap` = hiện đủ chữ (lý do
 * lỗi, lý do nghỉ); không có thì cắt 1 dòng.
 */
export function LaneJob({ lane, now, wrap = false }: { lane: LiveLane; now: Date; wrap?: boolean }) {
  const task = lane.task;
  const cut = wrap ? "break-words" : "truncate";
  return (
    <div className="min-w-0 flex-1">
      {task && (
        <div className="flex min-w-0 items-baseline gap-1.5">
          <TaskCode code={task.code} href={task.href} />
          <span className={cn(cut, task.title ? "text-slate-700" : "italic text-slate-400")} title={task.title ?? undefined}>
            {task.title ?? "Việc ở space bạn không xem được"}
          </span>
        </div>
      )}
      <StepLine lane={lane} now={now} cut={cut} />
    </div>
  );
}

/** Ước lượng bước đang chạy (chỉ bước hiện tại, không phải cả việc). */
function EtaLine({ lane, now }: { lane: LiveLane; now: Date }) {
  if (!lane.eta || !lane.since) return null;
  const view = etaView(lane.eta, lane.since, now);
  return (
    <p className={cn("mt-1 text-[13px] tabular-nums", view.kind === "late" ? "font-semibold text-amber-700" : view.kind === "none" ? "text-slate-500" : "text-slate-600")}>
      {view.text}
    </p>
  );
}

function StepLine({ lane, now, cut }: { lane: LiveLane; now: Date; cut: string }) {
  const strong = cn(cut, "min-w-0 font-medium text-slate-900");
  const muted = cn(cut, "min-w-0 text-slate-500");
  const row = (main: React.ReactNode, extra?: React.ReactNode) => (
    <div className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
      {main}
      {extra}
    </div>
  );
  switch (lane.state) {
    case "working":
      return (
        <>
          {row(<span className={strong}>{lane.label ?? "Đang xử lý"}</span>, lane.task && <StageBar state={lane.task.aiState} skipped={lane.task.skipped} />)}
          <EtaLine lane={lane} now={now} />
        </>
      );
    case "paused":
      return row(
        <span className={strong} title={lane.detail ?? undefined}>
          {lane.until ? `Chạy lại lúc ${clockLabel(lane.until, now)}` : "Chờ hạn mức mới"}
          {lane.detail && <span className="font-normal text-slate-500"> · {lane.detail}</span>}
        </span>,
      );
    case "waiting":
      return row(
        <span className={strong} title={lane.detail ?? undefined}>
          {lane.detail ?? lane.label ?? "Chờ máy trống"}
          {lane.until && <span className="font-normal text-slate-500"> · thử lại lúc {clockLabel(lane.until, now)}</span>}
        </span>,
      );
    case "error":
      return row(
        <span className={cn(strong, "text-red-700")} title={lane.detail ?? undefined}>
          Vừa gặp lỗi, sẽ thử lại
          {lane.detail && <span className="font-normal text-slate-500"> · {lane.detail}</span>}
        </span>,
      );
    case "offline":
      return row(
        <span className={cn(strong, "text-red-700")}>
          {lane.updatedAt ? `Báo lần cuối lúc ${clockLabel(lane.updatedAt, now)}` : "Không còn báo"}
          <span className="font-normal text-slate-500"> · máy chạy agent có thể đang tắt</span>
        </span>,
      );
    case "idle":
      return row(<span className={muted}>Rảnh, chờ việc mới</span>);
    default:
      return row(<span className={muted}>Chưa gửi trạng thái lần nào</span>);
  }
}
