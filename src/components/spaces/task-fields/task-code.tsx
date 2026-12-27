"use client";

import { displayCode } from "@/lib/work-item-task-code";

/**
 * Mã việc trên màn hình: TASK-#### (OGS-35). OGS-331: không hiện khoá KEY-n theo space (kể cả khi rê chuột); chưa có TASK → không hiện gì.
 */
export function TaskCode({ taskCode, className }: { taskCode?: string | null; className?: string }) {
  const code = displayCode({ taskCode });
  if (!code) return null;
  return <span className={className}>{code}</span>;
}
