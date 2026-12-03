import type { LaneState, Tone } from "@/lib/agent/live-model";
import { instanceRoleLabel } from "@/lib/agent-training/types";
import { cn } from "@/lib/utils";
import { FOCUS } from "@/components/agent-training/training-ui";

// Mảnh dùng chung của màn Agent Control (tông trắng của app): chip trạng thái, chip lý do theo tông, mã việc có link, chip vai. Thanh bước:
// live-stages.tsx. Làn agent + trung tâm "Ogs OS" vẽ bằng live-board.module.css (live-lanes.tsx).

export { FOCUS };
export { RunConfigChip } from "@/components/agents/run-config-chip";

/** Chip lý do / kết quả theo tông: good xanh lá · calm xám · hold vàng · wait cam · alert đỏ. */
export const TONE_CHIP: Record<Tone, string> = {
  good: "border-emerald-200 bg-emerald-50 text-emerald-700",
  calm: "border-slate-200 bg-slate-50 text-slate-600",
  hold: "border-amber-200 bg-amber-50 text-amber-800",
  wait: "border-orange-200 bg-orange-50 text-orange-700",
  alert: "border-red-200 bg-red-50 text-red-700",
};

interface StateStyle {
  label: string;
  chip: string;
  dot: string;
}

/** Chip trạng thái của agent — chữ ngắn cho bảng (câu dài nằm ở cột Đang làm). */
const STATE_STYLE: Record<LaneState, StateStyle> = {
  working: { label: "Đang làm", chip: TONE_CHIP.good, dot: "bg-emerald-500" },
  paused: { label: "Tạm nghỉ", chip: TONE_CHIP.hold, dot: "bg-amber-500" },
  waiting: { label: "Chờ máy", chip: TONE_CHIP.wait, dot: "bg-orange-500" },
  error: { label: "Lỗi", chip: TONE_CHIP.alert, dot: "bg-red-500" },
  offline: { label: "Mất kết nối", chip: TONE_CHIP.alert, dot: "bg-red-500" },
  idle: { label: "Rảnh", chip: "border-slate-200 bg-slate-100 text-slate-700", dot: "bg-slate-400" },
  unknown: { label: "Chưa báo", chip: "border-slate-200 bg-white text-slate-500", dot: "bg-slate-300" },
};

/** Chip trạng thái; `suffix` = phần thêm sau nhãn ("đến 12:51"). */
export function StateChip({ state, suffix }: { state: LaneState; suffix?: string | null }) {
  const st = STATE_STYLE[state];
  return (
    <span className={cn("inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2 py-0.5 text-[12px] font-semibold", st.chip)}>
      <span aria-hidden className={cn("size-1.5 rounded-full", st.dot, state === "working" && "motion-safe:animate-pulse")} />
      {st.label}
      {suffix && <span className="font-medium">{suffix}</span>}
    </span>
  );
}

/** Tên vai cho người xem (PO, Dev, Review…, bản chạy Sales Admin → Sales); không rõ → "Agent". */
export const roleName = (role: string | null, agentName?: string | null): string => (role ? instanceRoleLabel(role, agentName) : "Agent");

export function RoleChip({ role, agentName }: { role: string | null; agentName?: string | null }) {
  return (
    <span className="inline-flex items-center rounded border border-slate-200 bg-slate-50 px-1.5 py-px text-[11px] font-semibold text-slate-600">
      {roleName(role, agentName)}
    </span>
  );
}

/** Mã việc: link sang trang việc khi xem được; bấm không mở panel của làn. */
export function TaskCode({ code, href }: { code: string; href: string | null }) {
  if (!href) return <span className="shrink-0 font-semibold text-slate-700">{code}</span>;
  return (
    <a href={href} onClick={(e) => e.stopPropagation()} className={cn("shrink-0 rounded font-semibold text-blue-700 hover:underline", FOCUS)}>
      {code}
    </a>
  );
}
