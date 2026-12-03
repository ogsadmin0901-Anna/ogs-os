"use server";

import { db } from "@/lib/db";
import { requireAuth } from "@/lib/require-auth";
import { assertWorkItemAccess } from "@/lib/authz";
import { vnYmd } from "@/lib/calendar-time";

// 3 trường "xử lý bug" (Root Cause / Solution / Expected Solve Date) của 1 work item loại Bug — panel chi tiết việc tự
// đọc (mọi màn mở panel đều dùng được). Lấy của work item, trống thì lấy của Bug liên kết (bên module Bugs / QC).

export interface WorkItemBugFields {
  rootCause: string;
  solution: string;
  /** "YYYY-MM-DD" (giờ VN) hoặc "". */
  expectedSolveDate: string;
  /** Có Bug liên kết chưa RESOLVED → chuyển Done bắt buộc đủ 3 trường. */
  gated: boolean;
}

export async function getWorkItemBugFields(workItemId: string): Promise<WorkItemBugFields> {
  const session = await requireAuth();
  const target = await assertWorkItemAccess(session, workItemId, "read");
  const row = await db.workItem.findUnique({
    where: { id: target.id },
    select: {
      rootCause: true,
      solution: true,
      expectedSolveDate: true,
      linkedBug: { select: { status: true, rootCause: true, solution: true, expectedSolveDate: true } },
    },
  });
  const bug = row?.linkedBug ?? null;
  const date = row?.expectedSolveDate ?? bug?.expectedSolveDate ?? null;
  return {
    rootCause: row?.rootCause || bug?.rootCause || "",
    solution: row?.solution || bug?.solution || "",
    expectedSolveDate: date ? vnYmd(date) : "",
    gated: !!bug && bug.status !== "RESOLVED",
  };
}
