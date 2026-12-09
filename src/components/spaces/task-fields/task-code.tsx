"use client";

import { displayCode, legacyCodeTitle } from "@/lib/work-item-task-code";

/**
 * Mã việc trên màn hình (OGS-35): TASK-#### là mã chính, mã cũ theo space (OGS-35) hiện khi rê chuột.
 * Chưa có TASK (DB chưa đánh số) → hiện mã cũ.
 */
export function TaskCode({ taskCode, legacy, className }: { taskCode?: string | null; legacy: string | null | undefined; className?: string }) {
  const code = displayCode({ taskCode }, legacy);
  if (!code) return null;
  return <span className={className} title={legacyCodeTitle({ taskCode }, legacy)}>{code}</span>;
}
