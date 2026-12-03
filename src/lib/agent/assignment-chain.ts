// "Ai đã giao việc" khi bot Dev rảnh nhận thay việc của bot Dev đang bận (takeover — lib/agent/dev-takeover.ts). Lần nhận thay là 1
// dòng lịch sử đổi người làm (field "assigneeId") do chính bot Dev ghi, từ 1 bot Dev khác sang chính nó — KHÔNG phải "bot giao việc".
// Người giao thật = người đã giao việc cho bot trước đó (lặp lại qua nhiều lần nhận thay). THUẦN — có test (assignment-chain.test.ts).

/** 1 dòng lịch sử đổi người làm (task_activity / subtask_activity field "assigneeId"). */
export interface AssignmentRow {
  /** Id người làm mới. */
  newValue: string | null;
  /** Id người làm cũ. Không có (dữ liệu cũ / test) → không nhận ra lần nhận thay. */
  oldValue?: string | null;
  /** Id người ghi dòng này. */
  userId?: string;
  user: { username: string; name: string; isBot: boolean };
}

/**
 * Dòng là lần bot Dev nhận thay: người ghi là bot Dev, tự đặt mình làm người làm, người làm cũ là 1 bot Dev KHÁC.
 * `devBotIds` = id các tài khoản bot có hồ sơ vai mới nhất là dev.
 */
export function isTakeoverRow(row: AssignmentRow, devBotIds: ReadonlySet<string>): boolean {
  const { userId, oldValue, newValue } = row;
  if (!userId || !oldValue || oldValue === userId || newValue !== userId) return false;
  return devBotIds.has(userId) && devBotIds.has(oldValue);
}

/**
 * Lần giao "thật" cho `assigneeId`, mới → cũ: gặp lần nhận thay thì lần theo người làm cũ (bot Dev trước) ở các dòng cũ hơn, lặp lại
 * qua nhiều lần nhận thay. `accept` lọc thêm (vd chỉ người thật); dòng không qua thì tìm tiếp dòng cũ hơn cho cùng người làm.
 */
export function followAssignment(
  newestFirst: readonly AssignmentRow[],
  assigneeId: string | null,
  devBotIds: ReadonlySet<string>,
  accept: (row: AssignmentRow) => boolean = () => true,
): AssignmentRow | null {
  let target = assigneeId;
  if (!target) return null;
  for (const row of newestFirst) {
    if (row.newValue !== target) continue;
    if (isTakeoverRow(row, devBotIds)) {
      target = row.oldValue ?? null;
      if (!target) return null;
      continue;
    }
    if (accept(row)) return row;
  }
  return null;
}

/** Ai giao việc cho bot: người / bot / không rõ (lib/agent/direct-assign.ts Assigner). */
export type AssignerKind = "human" | "bot" | "missing";

/**
 * Người giao việc cho `botId` (luật nhận thẳng): lần giao gần nhất (bỏ qua các lần bot Dev nhận thay), không có dòng nào → người tạo
 * việc (`reporter`, null = không có).
 */
export function assignerOf(
  newestFirst: readonly AssignmentRow[],
  botId: string,
  devBotIds: ReadonlySet<string>,
  reporter: { isBot: boolean } | null,
): AssignerKind {
  const hit = followAssignment(newestFirst, botId, devBotIds);
  const by = hit ? hit.user : reporter;
  if (!by) return "missing";
  return by.isBot ? "bot" : "human";
}
