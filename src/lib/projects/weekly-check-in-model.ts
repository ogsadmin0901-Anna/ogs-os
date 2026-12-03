// Check-in tuần + plan tuần sau của dự án (EXC-1758) — luật THUẦN (không db, không zod), dùng chung server action + giao diện.
// Spec EXC-1758 §5–§9 + giả định G1–G6: tuần T2–CN giờ VN, 1 check-in / dự án / tuần (sửa được đến hết CN), "Đặt tuần này" = mức tăng
// của plan tuần trước (chưa có plan thì nhập tay), "Đạt" = số thực tế mới − số thực tế lúc check-in tuần trước, mức tăng tuần sau bắt
// buộc cho mọi chỉ tiêu (được nhập 0). EXC-1828: mỗi chỉ tiêu có thêm ô Trạng thái ở bước 1, không bắt buộc — bỏ trống thì dòng tuần để
// null và giữ trạng thái đang có của chỉ tiêu. Test: src/lib/projects/weekly-check-in-model.test.ts.
// EXC-1948: bổ sung / sửa check-in của 4 tuần đã qua gần nhất (không trước tuần tạo dự án); tuần đã qua chỉ đổi số thực tế / trạng thái
// khi là tuần mới nhất đã check-in (G2), không tự chuyển US vào sprint (G3); check-in tạo sau 23:59 CN của tuần đó ghi "Bổ sung ngày …".

import { addDays, calendarWeekStart, DAY_MS, vnInstant, vnYmd, type Ymd } from "@/lib/calendar-time";
import { readCheckInNumber, toCheckInStatus, toProjectStatus, type ProjectStatus } from "@/lib/projects/check-in";
import { GOAL_NOTE_BODY_MAX } from "@/lib/goal-status";
import { isWeekSprint } from "@/lib/work-week/sprint-scope";

// ---------- Chữ trên màn hình (spec mục 7, 9) ----------

export const INCREASE_REQUIRED_ERROR = "Nhập mức tăng (được nhập 0)";
export const NEGATIVE_NUMBER_ERROR = "Nhập số từ 0 trở lên";
export const NUMBER_FORMAT_ERROR = "Nhập số hợp lệ, tối đa 2 số lẻ (VD 1.500 hoặc 12,5)";
export const DIRECTION_REQUIRED_ERROR = "Nhập định hướng tuần sau";
export const NO_NEXT_SPRINT_NOTICE = "Chưa có sprint tuần sau — US sẽ ở Backlog";
export const NO_WEEK_TASKS = "Tuần này dự án chưa có việc trong sprint";
export const WEEK_CHANGED_ERROR = "Đã sang tuần mới — tải lại trang để check-in tuần này";
export const PAST_WEEK_LIMIT_ERROR = "Chỉ bổ sung hoặc sửa được check-in trong 4 tuần gần nhất.";
export const BEFORE_PROJECT_WEEK_ERROR = "Tuần này trước khi tạo dự án — không check-in được";
export const INVALID_WEEK_ERROR = "Tuần không hợp lệ — tải lại trang rồi chọn lại tuần";
export const PAST_WEEK_PLAN_NOTICE = "Tuần đã qua: US chọn ở đây chỉ được lưu lại, không tự chuyển vào sprint.";

export const WEEKLY_DIRECTION_MAX = 2000;
export const WEEKLY_LEARNING_MAX = GOAL_NOTE_BODY_MAX;
/** Tối đa US chọn cho tuần sau trong 1 lần gửi. */
export const WEEKLY_PLAN_ITEMS_MAX = 50;

export const WEEKLY_STEPS = ["Chỉ tiêu tuần này", "Việc trong tuần", "Learning", "Plan tuần sau"] as const;

// ---------- Tuần ----------

export interface WeekRange {
  /** Thứ Hai. */
  weekStart: Ymd;
  /** Chủ nhật. */
  weekEnd: Ymd;
  prevWeekStart: Ymd;
  nextWeekStart: Ymd;
}

/** Tuần T2–CN chứa ngày `today` (ngày lịch VN — lấy bằng vnToday() ở nơi gọi). */
export function weekOf(today: Ymd): WeekRange {
  const weekStart = calendarWeekStart(today);
  return { weekStart, weekEnd: addDays(weekStart, 6), prevWeekStart: addDays(weekStart, -7), nextWeekStart: addDays(weekStart, 7) };
}

/** `weekStart` có phải tuần đang chạy hôm nay không (tuần này gửi thì US tự vào sprint tuần sau). */
export function isWeekEditable(weekStart: Ymd, today: Ymd): boolean {
  return calendarWeekStart(today) === weekStart;
}

/** G1 (EXC-1948): số tuần đã qua được bổ sung / sửa, ngoài tuần đang chạy. */
export const EDITABLE_PAST_WEEKS = 4;

/** `ymd` là Thứ Hai (đầu tuần) hợp lệ. */
export const isWeekStart = (ymd: Ymd): boolean => calendarWeekStart(ymd) === ymd;

/**
 * Các tuần được bổ sung / sửa hôm nay (mới nhất trước): tuần đang chạy + 4 tuần trước, bỏ tuần trước tuần tạo dự án.
 * `projectCreatedOn` = ngày tạo dự án (giờ VN); null = không biết → không cắt.
 */
export function editableWeekStarts(today: Ymd, projectCreatedOn: Ymd | null): Ymd[] {
  const running = calendarWeekStart(today);
  const firstWeek = projectCreatedOn ? calendarWeekStart(projectCreatedOn) : null;
  const out: Ymd[] = [];
  for (let i = 0; i <= EDITABLE_PAST_WEEKS; i++) {
    const w = addDays(running, -7 * i);
    if (firstWeek && w < firstWeek) break;
    out.push(w);
  }
  return out;
}

/** Lý do server không cho ghi check-in tuần `weekStart` (null = ghi được). */
export function weekWriteError(weekStart: Ymd, today: Ymd, projectCreatedOn: Ymd | null): string | null {
  if (!isWeekStart(weekStart) || weekStart > calendarWeekStart(today)) return INVALID_WEEK_ERROR;
  if (editableWeekStarts(today, projectCreatedOn).includes(weekStart)) return null;
  if (projectCreatedOn && weekStart < calendarWeekStart(projectCreatedOn) && weekStart >= addDays(calendarWeekStart(today), -7 * EDITABLE_PAST_WEEKS)) {
    return BEFORE_PROJECT_WEEK_ERROR;
  }
  return PAST_WEEK_LIMIT_ERROR;
}

export type WeekOptionState = "running" | "sent" | "missing";

export interface WeekOption {
  weekStart: Ymd;
  /** running = tuần đang chạy (dù đã gửi hay chưa); sent / missing = tuần đã qua đã / chưa check-in. */
  state: WeekOptionState;
  sent: boolean;
}

/** Lựa chọn của ô "Tuần" (mới nhất trước) — cũng là các tuần được bổ sung / sửa. */
export function weekOptions(today: Ymd, projectCreatedOn: Ymd | null, sentWeeks: ReadonlySet<Ymd>): WeekOption[] {
  const running = calendarWeekStart(today);
  return editableWeekStarts(today, projectCreatedOn).map((weekStart) => {
    const sent = sentWeeks.has(weekStart);
    return { weekStart, sent, state: weekStart === running ? "running" : sent ? "sent" : "missing" };
  });
}

/** Tuần đã qua (trong phạm vi bổ sung) chưa check-in — mới nhất trước. */
export const missingWeekStarts = (options: readonly WeekOption[]): Ymd[] => options.filter((o) => o.state === "missing").map((o) => o.weekStart);

export const WEEK_STATE_LABEL: Record<WeekOptionState, string> = { running: "Đang chạy", sent: "Đã check-in", missing: "Chưa check-in" };

/**
 * Ngày bổ sung (giờ VN) nếu check-in được tạo sau khi tuần đó đã hết (sau 23:59:59 CN giờ VN); gửi trong tuần → null.
 * Dùng ngày tạo (sửa sau đó không tính là bổ sung).
 */
export function supplementedOn(weekStart: Ymd, createdAt: Date): Ymd | null {
  return createdAt.getTime() >= vnInstant(addDays(weekStart, 7), 0).getTime() ? vnYmd(createdAt) : null;
}

/**
 * G2: gửi tuần `weekStart` có đổi số thực tế / trạng thái chỉ tiêu và trạng thái dự án không — chỉ khi chưa có check-in tuần nào mới
 * hơn (`latestWeekStart` = tuần mới nhất đã check-in, có thể là chính tuần đó; null = chưa có).
 */
export const updatesLiveNumbers = (weekStart: Ymd, latestWeekStart: Ymd | null): boolean => latestWeekStart === null || weekStart >= latestWeekStart;

const dm = (ymd: Ymd) => `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}`;

/** "24/11 – 30/11" (ô chọn tuần, câu báo đã lưu). */
export const weekShortLabel = (weekStart: Ymd): string => `${dm(weekStart)} – ${dm(addDays(weekStart, 6))}`;

/** "24/11 – 30/11/2026" (khác năm: ghi năm cả 2 đầu). */
export function weekLabel(weekStart: Ymd): string {
  const end = addDays(weekStart, 6);
  if (weekStart.slice(0, 4) !== end.slice(0, 4)) return `${dm(weekStart)}/${weekStart.slice(0, 4)} – ${dm(end)}/${end.slice(0, 4)}`;
  return `${dm(weekStart)} – ${dm(end)}/${end.slice(0, 4)}`;
}

/** Tiêu đề Learning tạo từ bước 3 (Learning của dự án cần tiêu đề). */
export function weeklyLearningTitle(weekStart: Ymd): string {
  return `Learning tuần ${weekLabel(weekStart)}`;
}

// ---------- Số ----------

/** Bỏ sai số dấu phẩy động (0.1 + 0.2) — số chỉ tiêu tối đa 2 số lẻ. */
const round2 = (v: number) => Math.round(v * 100) / 100 || 0;

/** "Đạt" = số mới − số lúc bắt đầu. Chưa có số mới → null; chưa có số bắt đầu → coi như 0. */
export function achievedOf(before: number | null, after: number | null): number | null {
  if (after === null) return null;
  return round2(after - (before ?? 0));
}

/** Số thực tế dùng để tính "Đạt": số vừa nhập; ô trống = giữ số hiện tại của chỉ tiêu. */
export const effectiveAfter = (entered: number | null, current: number | null): number | null => entered ?? current;

// ---------- Dòng chỉ tiêu của tuần đang check-in ----------

export interface WeeklyTargetSource {
  id: string;
  name: string;
  unit: string;
  target: number;
  actual: number | null;
  sortOrder: number;
  /** Trạng thái hiện tại của chỉ tiêu (cột text, null = "Chưa cập nhật"). */
  status?: string | null;
}

/** Dòng đã lưu của 1 chỉ tiêu trong 1 check-in tuần. */
export interface StoredWeeklyTarget {
  targetId: string | null;
  planned: number | null;
  actualBefore: number | null;
  actualAfter: number | null;
  nextIncrease: number;
  /** Trạng thái chọn ở lần check-in đó (null = không chọn). */
  status?: string | null;
}

export interface StoredWeeklyCheckIn {
  weekStart: Ymd;
  targets: readonly StoredWeeklyTarget[];
}

export interface WeeklyTargetRow {
  targetId: string;
  name: string;
  unit: string;
  target: number;
  /** Số thực tế hiện tại của chỉ tiêu. */
  actual: number | null;
  /** "Đặt tuần này": từ plan tuần trước (plannedFromPlan) hoặc số đã nhập tay khi gửi tuần này; null = chưa có. */
  planned: number | null;
  /** true = lấy từ plan tuần trước → chỉ xem. */
  plannedFromPlan: boolean;
  /** Số lúc bắt đầu tuần — để tính "Đạt". */
  actualBefore: number | null;
  /**
   * Số ghi lại khi ô "Số thực tế mới" để trống: tuần đang chạy = số hiện tại của chỉ tiêu; tuần đã qua = số đã lưu của tuần đó (chưa
   * gửi thì số đầu tuần) — không lấy số hiện tại vì có thể là số của tuần sau.
   */
  fallbackAfter: number | null;
  /** Đã gửi tuần này: số mới / mức tăng đã nhập (null = chưa gửi). */
  actualAfter: number | null;
  nextIncrease: number | null;
  /** Trạng thái hiện tại của chỉ tiêu (PENDING = "Chưa cập nhật"). */
  currentStatus: ProjectStatus;
  /** Đã gửi tuần này: trạng thái đã chọn (điền sẵn khi sửa); null = chưa chọn. */
  status: ProjectStatus | null;
}

/**
 * Dòng chỉ tiêu cho tuần `weekStart`, theo thứ tự chỉ tiêu.
 *  - Đặt tuần này: mức tăng của check-in TUẦN TRƯỚC LIỀN KỀ (plan cho tuần này); chỉ tiêu thêm sau khi lập plan / tuần trước không
 *    check-in → để người dùng tự nhập (giữ số đã nhập nếu tuần này đã gửi).
 *  - Số lúc bắt đầu: đã gửi tuần này thì giữ số đã chụp lúc gửi lần đầu (gửi lại không lệch "Đạt"); chưa thì lấy số mới của check-in
 *    trước gần nhất; không có check-in trước (bổ sung tuần đầu tiên, EXC-1948 mục 9) → số đầu tuần của check-in SAU gần nhất (số ban
 *    đầu của chỉ tiêu); chưa từng check-in chỉ tiêu này → số thực tế hiện tại.
 */
export function buildWeeklyTargetRows(input: {
  weekStart: Ymd;
  targets: readonly WeeklyTargetSource[];
  /** Check-in của chính tuần này (đã gửi) — null = chưa có. */
  current: StoredWeeklyCheckIn | null;
  /** Check-in gần nhất TRƯỚC tuần này (có thể cách vài tuần) — null = chưa có. */
  previous: StoredWeeklyCheckIn | null;
  /** Check-in gần nhất SAU tuần này (chỉ có khi bổ sung / sửa tuần đã qua). */
  next?: StoredWeeklyCheckIn | null;
  /** true = tuần đã qua (EXC-1948). */
  past?: boolean;
}): WeeklyTargetRow[] {
  const prevWeek = addDays(input.weekStart, -7);
  const byTarget = (c: StoredWeeklyCheckIn | null) =>
    new Map((c?.targets ?? []).flatMap((t) => (t.targetId ? [[t.targetId, t] as const] : [])));
  const current = byTarget(input.current);
  const previous = byTarget(input.previous);
  const next = byTarget(input.next ?? null);
  const plan = input.previous?.weekStart === prevWeek ? previous : new Map<string, StoredWeeklyTarget>();
  return [...input.targets]
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((t) => {
      const mine = current.get(t.id);
      const fromPlan = plan.get(t.id);
      const before = mine ? mine.actualBefore : (previous.get(t.id)?.actualAfter ?? next.get(t.id)?.actualBefore ?? t.actual);
      return {
        targetId: t.id,
        name: t.name,
        unit: t.unit,
        target: t.target,
        actual: t.actual,
        planned: fromPlan ? fromPlan.nextIncrease : (mine?.planned ?? null),
        plannedFromPlan: fromPlan !== undefined,
        actualBefore: before,
        fallbackAfter: input.past ? (mine ? mine.actualAfter : before) : t.actual,
        actualAfter: mine ? mine.actualAfter : null,
        nextIncrease: mine ? mine.nextIncrease : null,
        currentStatus: toProjectStatus(t.status),
        status: toCheckInStatus(mine?.status),
      };
    });
}

// ---------- Ô nhập ở màn hình ----------

export interface WeeklyTargetDraft {
  targetId: string;
  /** Ô "Đặt tuần này" (bỏ qua khi plannedFromPlan). */
  planned: string;
  plannedFromPlan: boolean;
  /** Ô "Số thực tế mới" — trống = giữ số hiện tại. */
  actualAfter: string;
  /** Ô "Tuần sau tăng thêm" — bắt buộc. */
  nextIncrease: string;
  /** Ô "Trạng thái" (EXC-1828) — không bắt buộc; null / không có = "Chưa chọn" (giữ trạng thái cũ). */
  status?: ProjectStatus | null;
}

export type WeeklyField = "planned" | "actualAfter" | "nextIncrease";

export interface WeeklyDraftErrors {
  /** Lỗi theo `${targetId}:${field}`. */
  fields: Record<string, string>;
  direction: string | null;
  /** Bước (0–3) có lỗi đầu tiên — để nhảy về; null = không lỗi. */
  firstStep: number | null;
}

export const fieldKey = (targetId: string, field: WeeklyField) => `${targetId}:${field}`;

/** Ô số: "" → null · số ≥ 0 → số · âm → lỗi âm · còn lại → lỗi định dạng. `allowNegative` cho ô số thực tế (chỉ tiêu có thể âm). */
export function readWeeklyNumber(raw: string, allowNegative = false): { value: number | null; error: string | null } {
  const value = readCheckInNumber(raw);
  if (value === "invalid") return { value: null, error: NUMBER_FORMAT_ERROR };
  if (value !== null && value < 0 && !allowNegative) return { value: null, error: NEGATIVE_NUMBER_ERROR };
  return { value, error: null };
}

export interface WeeklyDraftValues {
  /** status chỉ có khi người dùng chọn trạng thái cho chỉ tiêu đó. */
  targets: { targetId: string; planned: number | null; actualAfter: number | null; nextIncrease: number; status?: ProjectStatus }[];
  direction: string;
}

/** Kiểm cả form trước khi Gửi: số sai ở bước 1; mức tăng trống / sai, định hướng trống ở bước 4. */
export function validateWeeklyDraft(
  targets: readonly WeeklyTargetDraft[],
  direction: string,
): { ok: true; values: WeeklyDraftValues } | { ok: false; errors: WeeklyDraftErrors } {
  const fields: Record<string, string> = {};
  const values: WeeklyDraftValues["targets"] = [];
  let step1 = false;
  let step4 = false;
  for (const t of targets) {
    const planned = t.plannedFromPlan ? { value: null, error: null } : readWeeklyNumber(t.planned);
    const after = readWeeklyNumber(t.actualAfter, true);
    const increase = t.nextIncrease.trim() === "" ? { value: null, error: INCREASE_REQUIRED_ERROR } : readWeeklyNumber(t.nextIncrease);
    if (planned.error) fields[fieldKey(t.targetId, "planned")] = planned.error;
    if (after.error) fields[fieldKey(t.targetId, "actualAfter")] = after.error;
    if (increase.error) fields[fieldKey(t.targetId, "nextIncrease")] = increase.error;
    step1 ||= planned.error !== null || after.error !== null;
    step4 ||= increase.error !== null;
    const status = toCheckInStatus(t.status);
    if (increase.value !== null) {
      values.push({ targetId: t.targetId, planned: planned.value, actualAfter: after.value, nextIncrease: increase.value, ...(status ? { status } : {}) });
    }
  }
  const directionError = direction.trim() === "" ? DIRECTION_REQUIRED_ERROR : null;
  step4 ||= directionError !== null;
  if (step1 || step4) return { ok: false, errors: { fields, direction: directionError, firstStep: step1 ? 0 : 3 } };
  return { ok: true, values: { targets: values, direction: direction.trim() } };
}

// ---------- Ghi ở server ----------

export interface WeeklyTargetInput {
  targetId: string;
  planned: number | null;
  actualAfter: number | null;
  nextIncrease: number;
  /** Không gửi / null = không chọn trạng thái. */
  status?: string | null;
}

export interface WeeklyTargetWrite {
  targetId: string;
  targetName: string;
  unit: string | null;
  planned: number | null;
  actualBefore: number | null;
  actualAfter: number | null;
  nextIncrease: number;
  sortOrder: number;
  /** true = ghi số mới vào số thực tế của chỉ tiêu (người dùng có nhập, và tuần này là tuần mới nhất — G2 EXC-1948). */
  writeActual: boolean;
  /** true = ghi trạng thái đã chọn vào chỉ tiêu (có chọn, và tuần này là tuần mới nhất). */
  writeStatus: boolean;
  /** Trạng thái chọn lần này: ghi vào dòng tuần + trạng thái chỉ tiêu; null = dòng tuần null, chỉ tiêu giữ trạng thái cũ (spec mục 6). */
  status: ProjectStatus | null;
}

/**
 * Dòng ghi DB cho lần gửi: đủ MỌI chỉ tiêu hiện có (mức tăng bắt buộc), không nhận chỉ tiêu lạ / trùng. "Đặt" lấy từ plan tuần trước thì
 * dùng số của plan (không tin số client gửi). Ô số thực tế trống → giữ số `fallbackAfter`, không ghi đè chỉ tiêu.
 * `live` = false (tuần đã qua, đã có check-in tuần mới hơn — G2): chỉ lưu vào check-in tuần đó, không đổi số / trạng thái chỉ tiêu.
 */
export function planWeeklyWrite(
  rows: readonly WeeklyTargetRow[],
  targets: readonly WeeklyTargetSource[],
  inputs: readonly WeeklyTargetInput[],
  opts: { live?: boolean } = {},
): { ok: true; rows: WeeklyTargetWrite[] } | { ok: false; error: string } {
  const live = opts.live ?? true;
  const byId = new Map(inputs.map((i) => [i.targetId, i]));
  if (byId.size !== inputs.length) return { ok: false, error: "Mỗi chỉ tiêu chỉ nhập 1 lần" };
  const known = new Set(targets.map((t) => t.id));
  if (inputs.some((i) => !known.has(i.targetId))) return { ok: false, error: "Có chỉ tiêu vừa bị xoá hoặc không thuộc dự án — tải lại trang rồi gửi lại" };
  const source = new Map(targets.map((t) => [t.id, t]));
  const out: WeeklyTargetWrite[] = [];
  for (const row of rows) {
    const input = byId.get(row.targetId);
    if (!input) return { ok: false, error: `Nhập mức tăng tuần sau cho "${row.name}" (được nhập 0)` };
    if (!(input.nextIncrease >= 0)) return { ok: false, error: `Mức tăng tuần sau của "${row.name}" phải từ 0 trở lên` };
    if (!row.plannedFromPlan && input.planned !== null && !(input.planned >= 0)) {
      return { ok: false, error: `Số đặt tuần này của "${row.name}" phải từ 0 trở lên` };
    }
    out.push({
      targetId: row.targetId,
      targetName: row.name,
      unit: row.unit.trim() ? row.unit : null,
      planned: row.plannedFromPlan ? row.planned : input.planned,
      actualBefore: row.actualBefore,
      actualAfter: effectiveAfter(input.actualAfter, row.fallbackAfter),
      nextIncrease: input.nextIncrease === 0 ? 0 : input.nextIncrease,
      sortOrder: source.get(row.targetId)?.sortOrder ?? 0,
      writeActual: live && input.actualAfter !== null,
      writeStatus: live && toCheckInStatus(input.status) !== null,
      status: toCheckInStatus(input.status),
    });
  }
  return { ok: true, rows: out };
}

// ---------- Việc của plan tuần sau ----------

/** Spec mục 7: bước 2 và bước 4 chỉ gồm US / Task (bỏ Bug và loại khác). Server so tên không phân biệt hoa thường. */
export const WEEKLY_TASK_TYPES = ["Story", "User Story", "Task"] as const;

export const PLAN_ITEM_INVALID_ERROR = "Có việc không còn thuộc dự án hoặc bạn không xem được — tải lại trang rồi chọn lại";

/**
 * Danh sách US lưu vào plan khi gửi lại check-in.
 * - Việc mới chọn mà không hợp lệ (không thuộc dự án / không xem được) → lỗi.
 * - Việc đã có sẵn trong plan nhưng nay không còn hợp lệ (đổi Epic, về Discovery…) → lặng lẽ bỏ, để người dùng không bị kẹt cả tuần.
 * - Việc đã có trong plan mà người gửi không xem được (mức bảo mật) → giữ nguyên, vì họ không thấy để bỏ chọn.
 */
export function resolvePlanItemIds(input: {
  requested: readonly string[];
  valid: ReadonlySet<string>;
  existing: readonly string[];
  hidden: ReadonlySet<string>;
}): { ok: true; ids: string[]; validIds: string[] } | { ok: false; error: string } {
  const existing = new Set(input.existing);
  const validIds: string[] = [];
  for (const id of new Set(input.requested)) {
    if (input.valid.has(id)) validIds.push(id);
    else if (!existing.has(id)) return { ok: false, error: PLAN_ITEM_INVALID_ERROR };
  }
  const keep = new Set(validIds);
  const kept = input.existing.filter((id) => input.hidden.has(id) && !keep.has(id));
  return { ok: true, ids: [...validIds, ...new Set(kept)], validIds };
}

// ---------- Sprint của tuần (G1) ----------

export interface SprintLike {
  id: string;
  name: string;
  status: string;
  startDate: Ymd | null;
  endDate: Ymd | null;
}

const dayNumber = (ymd: Ymd) => Date.UTC(Number(ymd.slice(0, 4)), Number(ymd.slice(5, 7)) - 1, Number(ymd.slice(8, 10))) / DAY_MS;

/**
 * Sprint của tuần `weekStart`: sprint có ngày trùng tuần nhiều nhất (bằng nhau → bắt đầu muộn hơn). Sprint thiếu ngày bỏ qua.
 * `openOnly` (tuần sau): bỏ sprint đã hoàn thành. Tuần này không khớp ngày nào → sprint đang chạy (nếu có).
 */
export function sprintForWeek<T extends SprintLike>(sprints: readonly T[], weekStart: Ymd, opts: { openOnly: boolean; fallbackActive: boolean }): T | null {
  const ws = dayNumber(weekStart);
  const we = ws + 6;
  let best: { sprint: T; overlap: number } | null = null;
  for (const s of sprints) {
    if (!s.startDate || !s.endDate) continue;
    if (opts.openOnly && s.status === "COMPLETED") continue;
    const overlap = Math.min(we, dayNumber(s.endDate)) - Math.max(ws, dayNumber(s.startDate)) + 1;
    if (overlap <= 0) continue;
    if (
      !best ||
      overlap > best.overlap ||
      (overlap === best.overlap && (s.startDate > (best.sprint.startDate ?? "") || (s.startDate === best.sprint.startDate && s.id > best.sprint.id)))
    ) {
      best = { sprint: s, overlap };
    }
  }
  if (best) return best.sprint;
  return opts.fallbackActive ? (sprints.find((s) => s.status === "ACTIVE") ?? null) : null;
}

// ---------- Việc trong tuần — bước 2 (EXC-2034) ----------

export interface WeekTaskSource {
  /** Sprint việc đang nằm (null = Backlog). */
  sprint: SprintLike | null;
  /** Mọi sprint việc từng nằm (work_item_sprint — đầy đủ từ 03/11/2026, G3). */
  sprintHistory: readonly { sprint: SprintLike }[];
}

/**
 * Việc của dự án trong tuần = việc từng nằm trong BẤT KỲ sprint nào có ngày trùng tuần (cùng luật Công việc tuần — isWeekSprint),
 * không xét sprint đã kết thúc hay thuộc space nào (owner 2026-11-30: "coi theo sprint", G1). Trả thêm các sprint đó (bắt đầu sớm
 * trước) để ghi tên ở dòng tiêu đề. `started`: tuần đã bắt đầu — check-in chỉ mở tuần đang chạy / đã qua nên thường là true.
 */
export function weekSprintTasks<T extends WeekTaskSource>(
  tasks: readonly T[],
  week: { weekStart: Ymd; nextWeekStart: Ymd; started: boolean },
): { sprints: { id: string; name: string }[]; tasks: T[] } {
  const found = new Map<string, SprintLike>();
  const picked: T[] = [];
  const seenTasks = new Set<T>();
  for (const t of tasks) {
    const all = t.sprint ? [t.sprint, ...t.sprintHistory.map((h) => h.sprint)] : t.sprintHistory.map((h) => h.sprint);
    for (const s of all) {
      if (!isWeekSprint(s, week.weekStart, week.nextWeekStart, week.started)) continue;
      found.set(s.id, s);
      if (!seenTasks.has(t)) {
        seenTasks.add(t);
        picked.push(t);
      }
    }
  }
  const sprints = [...found.values()]
    .sort((a, b) => (a.startDate ?? "").localeCompare(b.startDate ?? "") || a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
    .map((s) => ({ id: s.id, name: s.name }));
  return { sprints, tasks: picked };
}

/** Dòng tiêu đề bước 2: tên các sprint của tuần, cách nhau dấu phẩy ("" = không có sprint). */
export function weekSprintsLabel(sprints: readonly { name: string }[]): string {
  return sprints.map((s) => s.name).join(", ");
}

// ---------- Tên sprint ở ô "Tuần" và "Check-in trước đây" (EXC-2042) ----------

/** Tên sprint dài hơn mức này bị cắt "…" — ô "Tuần" trên màn 375px không tràn ngang (spec EXC-2042 mục 7). */
export const WEEK_SPRINT_LABEL_MAX = 40;

/** Cắt chữ còn tối đa `max` ký tự, thêm "…" ở cuối khi bị cắt. */
export function clipLabel(text: string, max: number = WEEK_SPRINT_LABEL_MAX): string {
  const chars = [...text];
  return chars.length <= max ? text : `${chars.slice(0, max - 1).join("").trimEnd()}…`;
}

/**
 * Tên các sprint trùng từng tuần (`weekStarts` = các T2), "" = tuần không có sprint. Dùng đúng luật bước 2 (weekSprintTasks →
 * isWeekSprint, nguồn = sprint + lịch sử sprint của việc thuộc dự án) để tên ở ô "Tuần" khớp tên ở bước 2 của tuần đó (G1).
 */
export function weekSprintLabels(tasks: readonly WeekTaskSource[], weekStarts: readonly Ymd[], today: Ymd): Map<Ymd, string> {
  const out = new Map<Ymd, string>();
  for (const weekStart of weekStarts) {
    if (out.has(weekStart)) continue;
    const { sprints } = weekSprintTasks(tasks, { weekStart, nextWeekStart: addDays(weekStart, 7), started: weekStart <= today });
    out.set(weekStart, weekSprintsLabel(sprints));
  }
  return out;
}

/**
 * Nhãn 1 dòng ô "Tuần": "T.11-04 · 24/11 – 30/11 · Chưa check-in"; không có sprint thì bỏ phần tên (không để "·" thừa ở đầu, AC3).
 */
export function weekOptionLabel(weekStart: Ymd, state: WeekOptionState, sprintLabel: string): string {
  const name = sprintLabel.trim();
  return [name ? clipLabel(name) : null, weekShortLabel(weekStart), WEEK_STATE_LABEL[state]].filter(Boolean).join(" · ");
}
