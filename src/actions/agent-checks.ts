"use server";

import { db } from "@/lib/db";
import { requireAuth } from "@/lib/require-auth";
import { ActionError } from "@/lib/action-error";
import { lockRef, logActivity } from "@/lib/agent/task-ref";
import type { TaskRef } from "@/lib/agent/task-ref-model";
import { refOfTarget, type AgentItemTarget } from "@/lib/agent/item-target";
import { CHECK_ACTIVITY_FIELD, readRunChecks, writeRunChecks } from "@/lib/agent/run-checks";
import {
  CHECK_FIELDS,
  CHECK_KEYS,
  activityText,
  checkChoiceOf,
  checkDisplay,
  checkValueOf,
  choiceToValue,
  parseCheckChoice,
  type CheckChoice,
  type CheckKey,
  type RunChecks,
} from "@/lib/agent/run-checks-model";

// Ô "Agent UI/UX" / "Agent Tester" trên panel việc + panel subtask (components/spaces/agent-checks-field.tsx). Xem được việc → thấy;
// sửa = quyền sửa việc như các ô khác (assertWorkItemAccess / assertSubtaskAccess "edit"). Người chọn Chạy / Bỏ qua → khoá (agent không
// đổi nữa); "Để agent chọn" → trống + mở khoá. Luật: lib/agent/run-checks-model.ts.

export type AgentChecksTarget = AgentItemTarget;

export interface AgentCheckView {
  choice: CheckChoice;
  /** Chữ hiện trên ô — vd "Bỏ qua · Agent PO chọn". */
  display: string;
}

export type AgentChecksView = Record<CheckKey, AgentCheckView>;

const refOf = refOfTarget;

/** Tên người đổi ô gần nhất (lịch sử việc) — để hiện "· <tên> chọn" khi agent đã chọn. */
async function lastChangedBy(ref: TaskRef, key: CheckKey): Promise<string | null> {
  const field = CHECK_ACTIVITY_FIELD[key];
  const select = { user: { select: { name: true } } } as const;
  const orderBy = { createdAt: "desc" } as const;
  const row =
    ref.kind === "subtask"
      ? await db.subtaskActivity.findFirst({ where: { subtaskId: ref.id, field }, orderBy, select })
      : await db.taskActivity.findFirst({ where: { workItemId: ref.id, field }, orderBy, select });
  return row?.user.name ?? null;
}

async function viewOf(ref: TaskRef, checks: RunChecks): Promise<AgentChecksView> {
  const entries = await Promise.all(
    CHECK_KEYS.map(async (key): Promise<[CheckKey, AgentCheckView]> => {
      const { value, locked } = checkValueOf(checks, key);
      const chosenBy = !locked && value !== null ? await lastChangedBy(ref, key) : null;
      return [key, { choice: checkChoiceOf(value, locked), display: checkDisplay(value, locked, chosenBy) }];
    }),
  );
  return Object.fromEntries(entries) as AgentChecksView;
}

export async function getAgentChecks(target: AgentChecksTarget): Promise<AgentChecksView> {
  const session = await requireAuth();
  const ref = await refOf(session, target, "read");
  return viewOf(ref, await readRunChecks(db, ref));
}

/** Người chọn 1 ô: "auto" (Để agent chọn) | "run" (Chạy) | "skip" (Bỏ qua). Có đổi → ghi lịch sử việc. */
export async function setAgentCheck(target: AgentChecksTarget, key: unknown, choice: unknown): Promise<AgentChecksView> {
  const session = await requireAuth();
  if (key !== "uiux" && key !== "tester") throw new ActionError("Ô không hợp lệ");
  const picked = parseCheckChoice(choice);
  if (!picked) throw new ActionError("Lựa chọn không hợp lệ");
  const ref = await refOf(session, target, "edit");
  const { value, locked } = choiceToValue(picked);
  const field = CHECK_FIELDS[key];

  const saved = await db.$transaction(async (tx) => {
    await lockRef(tx, ref);
    const current = await readRunChecks(tx, ref);
    const before = checkValueOf(current, key);
    if (before.value === value && before.locked === locked) return current;
    const next: RunChecks = { ...current, [field.value]: value, [field.locked]: locked };
    await writeRunChecks(tx, ref, next);
    await logActivity(tx, ref, session.user.id, CHECK_ACTIVITY_FIELD[key], activityText(before.value, before.locked), activityText(value, locked));
    return next;
  });
  return viewOf(ref, saved);
}
