import { Check, Lock } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

// Trang Nhãn hàng (OGS-211): danh sách bước có dấu ✓ — dọc (thẻ Luồng ra tiền ở Tổng quan) hoặc ngang tự xuống dòng (4 bước duyệt báo giá /
// phụ lục). Không dùng hook → dùng được ở server lẫn client component. Chữ do nơi gọi dịch sẵn.

export interface BrandStepItem {
  key: string;
  label: string;
  done: boolean;
  /** Bước đang chờ (bước đầu tiên chưa xong). */
  current?: boolean;
  /** Chữ phụ đọc cho trình đọc màn hình (Đã xong / Đang chờ / Chưa mở). */
  stateLabel: string;
}

function Marker({ done, current, index }: { done: boolean; current?: boolean; index: number }) {
  return (
    <span
      aria-hidden
      className={cn(
        "inline-flex size-6 shrink-0 items-center justify-center rounded-full border text-[11px] font-semibold tabular-nums",
        done ? "border-os-accent bg-os-accent text-white" : current ? "border-os-accent text-os-accent-ink" : "border-os-line text-os-muted",
      )}
    >
      {done ? <Check size={13} strokeWidth={3} /> : index + 1}
    </span>
  );
}

export function BrandStepList({ steps, ariaLabel, direction = "vertical" }: { steps: readonly BrandStepItem[]; ariaLabel: string; direction?: "vertical" | "horizontal" }) {
  const vertical = direction === "vertical";
  return (
    <ol aria-label={ariaLabel} className={vertical ? "space-y-2" : "flex flex-wrap gap-x-4 gap-y-2"} data-brand-steps={direction}>
      {steps.map((s, i) => (
        <li key={s.key} data-step={s.key} data-step-done={s.done ? "1" : "0"} className="flex min-w-0 items-center gap-2" aria-current={s.current ? "step" : undefined}>
          <Marker done={s.done} current={s.current} index={i} />
          <span className={cn("min-w-0 break-words text-[13px]", s.done ? "font-medium text-os-ink" : s.current ? "font-semibold text-os-ink" : "text-os-muted")}>
            {s.label}
            <span className="sr-only"> — {s.stateLabel}</span>
          </span>
        </li>
      ))}
    </ol>
  );
}

/** Dòng khoá / dòng chờ (biểu tượng khoá + chữ). */
export function BrandLockLine({ children, tone = "muted" }: { children: ReactNode; tone?: "muted" | "warning" }) {
  return (
    <p className={cn("flex min-w-0 items-start gap-1.5 text-[12px]", tone === "warning" ? "text-amber-800" : "text-os-muted")} data-brand-lock>
      <Lock size={13} aria-hidden className="mt-0.5 shrink-0" />
      <span className="min-w-0 break-words">{children}</span>
    </p>
  );
}
