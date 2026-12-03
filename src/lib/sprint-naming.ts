// Gợi ý sprint kế tiếp cho form "Tạo sprint" (chỉ điền sẵn — người dùng sửa được hết) + tiện ích ngày của sprint.
// Ngày sprint là cột @db.Date lưu UTC-midnight của ngày lịch (date-only.ts) → đọc lại bằng toISOString().slice(0, 10)
// như form sửa sprint. Module thuần (client, server, node:test).

import { addDays, dayOfWeek, DAY_MS, isYmd, type Ymd } from "@/lib/calendar-time";

export interface SprintLike {
  name: string;
  startDate: Date | string | null;
  endDate: Date | string | null;
  createdAt?: Date | string | null;
}

export interface SprintSuggestion {
  name: string;
  /** null khi không đoán được (chưa có sprint nào đủ ngày bắt đầu + kết thúc). */
  startDate: Ymd | null;
  endDate: Ymd | null;
}

/** Số lần tăng tiếp tối đa khi tên gợi ý trùng tên sprint đã có. */
const MAX_NAME_SKIPS = 50;
/** Mốc nhỏ nhất của Date — sprint không có ngày nào xếp đầu. */
const MIN_TIME = -8.64e15;

/** Ngày của sprint (Date / chuỗi ISO) → "YYYY-MM-DD"; không có / hỏng → null. */
export function sprintYmd(value: Date | string | null | undefined): Ymd | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString().slice(0, 10);
}

/** Số ngày từ `from` tới `to` (to − from, âm nếu to trước from). */
export function daysBetween(from: Ymd, to: Ymd): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);
}

/** "09" → "10", "99" → "100", "007" → "008": giữ độ rộng số 0 đứng đầu, số dài không mất chính xác. */
function incrementDigits(digits: string): string {
  const carryFrom = digits.search(/9*$/);
  if (carryFrom === 0) return `1${"0".repeat(digits.length)}`;
  const bumped = String(Number(digits[carryFrom - 1]) + 1);
  return digits.slice(0, carryFrom - 1) + bumped + "0".repeat(digits.length - carryFrom);
}

/**
 * Tăng SỐ CUỐI CÙNG trong tên, giữ số 0 đứng đầu: "T.12-01" → "T.12-02", "T.12-4" → "T.12-5", "Sprint 9" → "Sprint 10".
 * Không có số → thêm " 2" ("Sprint" → "Sprint 2"). Tên rỗng → "".
 */
export function incrementSprintName(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return "";
  const match = /(\d+)(\D*)$/.exec(trimmed);
  if (!match) return `${trimmed} 2`;
  return trimmed.slice(0, match.index) + incrementDigits(match[1]) + match[2];
}

function timeOf(value: Date | string | null | undefined): number {
  if (!value) return MIN_TIME;
  const time = (value instanceof Date ? value : new Date(value)).getTime();
  return Number.isNaN(time) ? MIN_TIME : time;
}

/** Sprint mới nhất: ngày bắt đầu muộn nhất; sprint chưa có ngày bắt đầu xét theo createdAt; hoà → sprint đứng sau. */
export function latestSprint<T extends SprintLike>(sprints: readonly T[]): T | null {
  const keyOf = (s: T) => timeOf(s.startDate ?? s.createdAt);
  return sprints.reduce<T | null>((best, s) => {
    if (!best) return s;
    const diff = keyOf(s) - keyOf(best) || timeOf(s.createdAt) - timeOf(best.createdAt);
    return diff >= 0 ? s : best;
  }, null);
}

/** Sprint kế: bắt đầu cùng thứ với sprint cuối, vào ngày đầu tiên SAU ngày kết thúc của nó; giữ nguyên số ngày. */
export function nextSprintDates(lastStart: Ymd, lastEnd: Ymd): { startDate: Ymd; endDate: Ymd } {
  const span = Math.max(0, daysBetween(lastStart, lastEnd));
  const afterEnd = addDays(span > 0 ? lastEnd : lastStart, 1);
  const startDate = addDays(afterEnd, (dayOfWeek(lastStart) - dayOfWeek(afterEnd) + 7) % 7);
  return { startDate, endDate: addDays(startDate, span) };
}

/** Sprint có đủ ngày bắt đầu + kết thúc → cặp "YYYY-MM-DD"; thiếu → null. */
export function sprintRange(sprint: SprintLike): { startDate: Ymd; endDate: Ymd } | null {
  const startDate = sprintYmd(sprint.startDate);
  const endDate = sprintYmd(sprint.endDate);
  return startDate && endDate ? { startDate, endDate } : null;
}

/** Sprint mới nhất có đủ 2 ngày (để suy ra nhịp sprint). */
export function latestDatedSprint<T extends SprintLike>(sprints: readonly T[]): T | null {
  return latestSprint(sprints.filter((s) => sprintRange(s) !== null));
}

const nameKey = (name: string) => name.trim().toLocaleLowerCase("vi");

/**
 * Gợi ý cho form tạo 1 sprint, dựa vào sprint cuối của space. Không có sprint → null (giữ form trống).
 * Tên = tên sprint cuối tăng số cuối (bỏ qua tên đã có). Ngày = sprint kế của sprint cuối có đủ ngày.
 */
export function suggestNextSprint(sprints: readonly SprintLike[]): SprintSuggestion | null {
  const latest = latestSprint(sprints);
  if (!latest) return null;

  const taken = new Set(sprints.map((s) => nameKey(s.name)));
  let name = incrementSprintName(latest.name);
  for (let i = 0; i < MAX_NAME_SKIPS && name && taken.has(nameKey(name)); i++) name = incrementSprintName(name);

  const dated = latestDatedSprint(sprints);
  const range = dated ? sprintRange(dated) : null;
  const next = range ? nextSprintDates(range.startDate, range.endDate) : null;
  return { name, startDate: next?.startDate ?? null, endDate: next?.endDate ?? null };
}

/** Đổi ngày bắt đầu → dời ngày kết thúc theo, giữ số ngày của sprint (chỉ khi cả 3 ngày đều hợp lệ). */
export function shiftEndDate(prevStart: string, prevEnd: string, nextStart: string): string {
  if (!isYmd(prevStart) || !isYmd(prevEnd) || !isYmd(nextStart)) return prevEnd;
  const span = daysBetween(prevStart, prevEnd);
  return span < 0 ? prevEnd : addDays(nextStart, span);
}

/**
 * "Start sprint" như Jira: chỉ sprint PLANNING đầu tiên (thứ tự hiển thị) được bắt đầu; đang có sprint ACTIVE → nút tắt
 * (server cũng chỉ cho 1 sprint ACTIVE mỗi space).
 */
export function sprintStartState<T extends { status: string }>(sprints: readonly T[]): { next: T | null; running: T | null } {
  return {
    next: sprints.find((s) => s.status === "PLANNING") ?? null,
    running: sprints.find((s) => s.status === "ACTIVE") ?? null,
  };
}
