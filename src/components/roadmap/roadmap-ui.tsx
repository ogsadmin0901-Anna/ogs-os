import type { WorkItemStatus } from "@prisma/client";
import type { RoadmapProgress, RoadmapStage } from "@/lib/product-roadmap-types";
import { cn } from "@/lib/utils";

// Primitive của bảng Roadmap (không state): lozenge trạng thái, glyph epic, thanh tiến độ, màu cột, định dạng ngày.

export const FOCUS_RING = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60 focus-visible:ring-offset-1";

/** Cột "Đã xong" (chỉ hiện khi bật "Hiện việc đã xong") — không phải RoadmapStage, không thả vào được. */
export const DONE_COLUMN = "DONE" as const;
export type BoardColumn = RoadmapStage | typeof DONE_COLUMN;

/** Màu nhận diện cột: Đang làm xanh dương, Tiếp theo tím, Sau này xám, Chưa lên lịch hổ phách (cần xếp), Đã xong xanh lá. */
export const COLUMN_TONE: Record<BoardColumn, { bar: string; count: string }> = {
  NOW: { bar: "border-t-blue-600", count: "bg-blue-50 text-blue-700" },
  NEXT: { bar: "border-t-violet-600", count: "bg-violet-50 text-violet-700" },
  LATER: { bar: "border-t-slate-400", count: "bg-slate-100 text-slate-700" },
  UNSCHEDULED: { bar: "border-t-amber-500", count: "bg-amber-50 text-amber-800" },
  DONE: { bar: "border-t-green-600", count: "bg-green-50 text-green-700" },
};

const STATUS_META: Record<WorkItemStatus, { label: string; tone: string }> = {
  TODO: { label: "Cần làm", tone: "bg-slate-100 text-slate-700" },
  IN_PROGRESS: { label: "Đang thực hiện", tone: "bg-blue-100 text-blue-800" },
  DONE: { label: "Xong", tone: "bg-green-100 text-green-800" },
  IN_REVIEW: { label: "Chờ duyệt", tone: "bg-violet-100 text-violet-800" },
  BLOCKED: { label: "Bị chặn", tone: "bg-red-100 text-red-800" },
  CANCELLED: { label: "Hủy", tone: "bg-slate-100 text-slate-500" },
};

export function StatusLozenge({ status, className }: { status: WorkItemStatus; className?: string }) {
  const meta = STATUS_META[status] ?? STATUS_META.TODO;
  return (
    <span className={cn("inline-flex shrink-0 items-center whitespace-nowrap rounded-[3px] px-1.5 text-[11px] font-semibold leading-[18px]", meta.tone, className)}>
      {meta.label}
    </span>
  );
}

export function EpicGlyph({ size = 16 }: { size?: number }) {
  return (
    <span title="Epic" className="flex shrink-0 items-center justify-center rounded-[4px] bg-violet-600" style={{ width: size, height: size }}>
      <svg width={size * 0.58} height={size * 0.58} viewBox="0 0 24 24" fill="white" aria-hidden><path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z" /></svg>
    </span>
  );
}

/** Thanh tiến độ 2 đoạn: xong (xanh lá) + đang thực hiện (xanh dương) trên nền xám. Chỉ dùng khi total > 0. */
export function ProgressBar({ progress }: { progress: RoadmapProgress }) {
  const { total, done, inProgress } = progress;
  const pct = (n: number) => `${(n / Math.max(1, total)) * 100}%`;
  const label = `${done}/${total} việc xong${inProgress > 0 ? `, ${inProgress} đang thực hiện` : ""}`;
  return (
    <div className="flex items-center gap-2">
      <div role="img" aria-label={label} title={label} className="flex h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-slate-200">
        <span className="h-full bg-green-600" style={{ width: pct(done) }} />
        <span className="h-full bg-blue-500" style={{ width: pct(inProgress) }} />
      </div>
      <span className="shrink-0 text-[12px] tabular-nums text-slate-600">{done}/{total} xong</span>
    </div>
  );
}

const DATE_FORMAT = new Intl.DateTimeFormat("vi-VN", { timeZone: "UTC", day: "2-digit", month: "2-digit", year: "numeric" });

/** Ngày lịch (cột @db.Date = UTC 00:00) → "30/11/2026". */
export const formatPlanDate = (d: Date): string => DATE_FORMAT.format(d);

export function Chevron({ open, className }: { open: boolean; className?: string }) {
  return (
    <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden
      className={cn("shrink-0 transition-transform duration-150 motion-reduce:transition-none", open && "rotate-90", className)}>
      <path d="M6 4L10 8L6 12" />
    </svg>
  );
}

export interface SegmentOption<T extends string> {
  value: T;
  label: string;
  title?: string;
  icon?: React.ReactNode;
}

/** Công tắc phân đoạn có chữ (kiểu xem / nhóm / thu phóng): nhãn nhỏ bên trái + các nút aria-pressed. */
export function SegmentedSwitch<T extends string>({ label, value, options, onChange, strong = false }: {
  label: string;
  value: T;
  options: readonly SegmentOption<T>[];
  onChange: (value: T) => void;
  /** Bản nổi bật (đổi kiểu xem): nền đậm hơn, chữ to hơn. */
  strong?: boolean;
}) {
  return (
    <div role="group" aria-label={label} className="flex items-center gap-1.5">
      {!strong && <span className="text-[12px] font-medium text-slate-500">{label}</span>}
      <div className={cn("flex rounded-md p-0.5", strong ? "bg-slate-200/70" : "bg-slate-100")}>
        {options.map((o) => (
          <button key={o.value} type="button" aria-pressed={value === o.value} title={o.title} onClick={() => onChange(o.value)}
            className={cn("inline-flex items-center gap-1.5 rounded px-2.5 font-medium transition-colors", strong ? "h-7 text-[13px]" : "h-7 text-[12px]", FOCUS_RING,
              value === o.value ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900")}>
            {o.icon}
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}
