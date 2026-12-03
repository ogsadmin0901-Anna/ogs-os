// Danh sách sprint 1 việc đã đi qua (bảng work_item_sprint, ghi bằng trigger DB). THUẦN — có test.

export type SprintHistoryStatus = "PLANNING" | "ACTIVE" | "COMPLETED";

export interface SprintHistoryEntry {
  sprintId: string;
  name: string;
  status: SprintHistoryStatus;
  /** "YYYY-MM-DD" | null */
  startDate: string | null;
  endDate: string | null;
  /** ISO — lúc việc vào sprint. */
  addedAt: string;
  /** Sprint hiện tại của việc (work_item.sprintId). */
  current: boolean;
}

const STATUS_LABEL: Record<SprintHistoryStatus, string> = {
  PLANNING: "Sắp tới",
  ACTIVE: "Đang chạy",
  COMPLETED: "Đã xong",
};

export function sprintStatusLabel(status: SprintHistoryStatus): string {
  return STATUS_LABEL[status];
}

/** Cũ → mới: theo ngày bắt đầu sprint (chưa có → lúc việc vào sprint), rồi lúc vào sprint. */
export function orderSprintHistory(entries: readonly SprintHistoryEntry[]): SprintHistoryEntry[] {
  const key = (entry: SprintHistoryEntry) => entry.startDate ?? entry.addedAt.slice(0, 10);
  return [...entries].sort((a, b) => key(a).localeCompare(key(b)) || a.addedAt.localeCompare(b.addedAt));
}

/** "26/10 – 02/11" · thiếu 1 đầu → chỉ đầu còn lại · thiếu cả hai → "". */
export function sprintRangeLabel(startDate: string | null, endDate: string | null): string {
  const dm = (ymd: string) => `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}`;
  if (startDate && endDate) return `${dm(startDate)} – ${dm(endDate)}`;
  return startDate ? `từ ${dm(startDate)}` : endDate ? `đến ${dm(endDate)}` : "";
}

// ── Ô chọn sprint trong mục Sprint (EXC-1789) ──

/** Sprint chọn được cho việc: chỉ đang chạy / sắp tới — hệ thống chặn đưa việc vào sprint đã xong (moveToSprint). */
export interface SprintChoice {
  id: string;
  name: string;
  status: Exclude<SprintHistoryStatus, "COMPLETED">;
  /** "YYYY-MM-DD" | null */
  startDate: string | null;
}

/** Giá trị của lựa chọn "Backlog" trong ô chọn (không trùng id sprint). */
export const BACKLOG_CHOICE = "__backlog__";

/** Bỏ sprint đã xong; đang chạy trước, rồi sắp tới theo ngày bắt đầu (chưa có ngày → cuối), cùng hạng giữ thứ tự vào. */
export function orderSprintChoices(
  rows: readonly { id: string; name: string; status: SprintHistoryStatus; startDate: string | null }[],
): SprintChoice[] {
  const rank = (status: SprintHistoryStatus) => (status === "ACTIVE" ? 0 : 1);
  return rows
    .filter((row): row is SprintChoice => row.status !== "COMPLETED")
    .map((row, index) => ({ row, index }))
    .sort((a, b) =>
      rank(a.row.status) - rank(b.row.status)
      || (a.row.startDate ?? "9999").localeCompare(b.row.startDate ?? "9999")
      || a.index - b.index)
    .map(({ row }) => ({ id: row.id, name: row.name, status: row.status, startDate: row.startDate }));
}

/**
 * Đổi sprint X → Y (hoặc về Backlog) bằng ô chọn: sprint cũ nào phải bỏ khỏi danh sách đã đi qua.
 * owner 2026-11-27 (EXC-1789 G3): X chưa xong = chọn nhầm → bỏ; X đã xong → giữ vì việc đã thật sự đi qua X.
 */
export function sprintToDropOnChange(
  previous: { sprintId: string; status: SprintHistoryStatus } | null,
  targetSprintId: string | null,
): string | null {
  if (!previous || previous.sprintId === targetSprintId) return null;
  return previous.status === "COMPLETED" ? null : previous.sprintId;
}
