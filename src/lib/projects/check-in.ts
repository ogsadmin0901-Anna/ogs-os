// Check-in dự án (EXC-1401) — luật THUẦN (không db, không zod), dùng chung server action + giao diện.
// Trạng thái dùng ĐÚNG bộ mã / nhãn / màu của Goal (src/lib/goal-status.ts — GOAL_STATUS_META): PENDING = "Chưa cập nhật"
// (mặc định, cả dự án cũ), check-in chọn 1 trong 6 mã còn lại. Trạng thái dự án = trạng thái check-in mới nhất; không tự đổi.
// Test: src/lib/projects/check-in.test.ts.

import { GOAL_STATUSES, GOAL_UPDATE_MAX_CHARS, type GoalStatus } from "@/lib/goal-status";
import { vnYmd } from "@/lib/calendar-time";
import { KR_METRIC_MAX_DECIMALS, parseKrNumberInput } from "@/lib/kr-metric";

export type ProjectStatus = GoalStatus;

/** Mã trạng thái chưa check-in lần nào (= "Pending" của Goal). */
export const PROJECT_STATUS_NONE: ProjectStatus = "PENDING";

/** Trạng thái chọn được khi check-in (không có "Chưa cập nhật" — không quay về được). */
export const CHECK_IN_STATUSES: readonly ProjectStatus[] = GOAL_STATUSES.filter((s) => s !== PROJECT_STATUS_NONE);

/** Ghi chú check-in tối đa (giống update của Goal). */
export const CHECK_IN_NOTE_MAX = GOAL_UPDATE_MAX_CHARS;

/** Nhãn tiếng Việt của nút chọn trạng thái (viên trạng thái vẫn dùng nhãn Goal). */
export const CHECK_IN_STATUS_HINT: Readonly<Record<ProjectStatus, string>> = {
  PENDING: "Chưa cập nhật",
  ON_TRACK: "Đúng tiến độ",
  AT_RISK: "Có rủi ro",
  OFF_TRACK: "Chệch tiến độ",
  DONE: "Hoàn thành",
  PAUSED: "Tạm dừng",
  CANCELLED: "Đã huỷ",
};

export function isProjectStatus(value: unknown): value is ProjectStatus {
  return typeof value === "string" && (GOAL_STATUSES as readonly string[]).includes(value);
}

export function isCheckInStatus(value: unknown): value is ProjectStatus {
  return isProjectStatus(value) && value !== PROJECT_STATUS_NONE;
}

/** Cột text trong DB → mã trạng thái; giá trị lạ → "Chưa cập nhật". */
export function toProjectStatus(value: string | null | undefined): ProjectStatus {
  return isProjectStatus(value) ? value : PROJECT_STATUS_NONE;
}

/** Cột text trong DB → mã chọn được khi check-in; null / PENDING / giá trị lạ → null (= không chọn). */
export function toCheckInStatus(value: string | null | undefined): ProjectStatus | null {
  return isCheckInStatus(value) ? value : null;
}

// ---------- Trạng thái từng chỉ tiêu (EXC-1828) ----------
// Cùng bộ mã / nhãn của Key Result. Ô chọn ở check-in tuần / Sửa chỉ tiêu có thêm lựa chọn đầu "Chưa chọn" = giữ trạng thái cũ
// (spec mục 7 — không có đường quay về "Chưa cập nhật"). Không tự tính, không tự đổi trạng thái dự án (G2, G5).

/** Giá trị ô chọn "Chưa chọn" (CustomSelect cần value chuỗi). */
export const TARGET_STATUS_UNSET = "";
export const TARGET_STATUS_UNSET_LABEL = "Chưa chọn";

/** Lựa chọn của ô "Trạng thái" chỉ tiêu: "Chưa chọn" rồi 6 trạng thái, nhãn tiếng Việt. */
export const TARGET_STATUS_OPTIONS: readonly { value: string; label: string }[] = [
  { value: TARGET_STATUS_UNSET, label: TARGET_STATUS_UNSET_LABEL },
  ...CHECK_IN_STATUSES.map((s) => ({ value: s, label: CHECK_IN_STATUS_HINT[s] })),
];

/** "Báo cáo 17/11" theo giờ VN; chưa báo cáo tuần → "Chưa báo cáo" (OGS-234: Việt hoá chữ "check-in"). */
export function checkInDateLabel(at: Date | string | null | undefined): string {
  if (!at) return "Chưa báo cáo";
  const date = typeof at === "string" ? new Date(at) : at;
  if (Number.isNaN(date.getTime())) return "Chưa báo cáo";
  const ymd = vnYmd(date);
  return `Báo cáo ${ymd.slice(8, 10)}/${ymd.slice(5, 7)}`;
}

// ---------- Ghi số chỉ tiêu trong 1 lần check-in ----------

/** Trần |số| chỉ tiêu — cùng mức khối "Mục tiêu" lưu được (NUMBER_MAX của src/actions/projects.ts). */
export const CHECK_IN_NUMBER_MAX = 1e13;

/** Câu báo dưới ô "Số mới" khi nhập sai. */
export const CHECK_IN_NUMBER_ERROR = "Nhập số hợp lệ: tối đa 2 số lẻ, không quá 10 nghìn tỷ (VD 1.500, 12,5 hoặc -3)";

/** Số mới hợp lệ: hữu hạn, |số| ≤ CHECK_IN_NUMBER_MAX, tối đa 2 số lẻ (như ô nhập). Dùng chung ô nhập + server action. */
export function isValidCheckInValue(value: number): boolean {
  if (!Number.isFinite(value) || Math.abs(value) > CHECK_IN_NUMBER_MAX) return false;
  return Number(value.toFixed(KR_METRIC_MAX_DECIMALS)) === value;
}

export interface CheckInTargetValue {
  targetId: string;
  value: number;
}

export interface CurrentTarget {
  id: string;
  name: string;
  unit: string;
  actual: number | null;
  sortOrder: number;
}

export interface CheckInTargetRow {
  targetId: string;
  targetName: string;
  /** null khi chỉ tiêu không có đơn vị. */
  unit: string | null;
  valueBefore: number | null;
  valueAfter: number;
  sortOrder: number;
}

export type CheckInTargetPlan = { ok: true; rows: CheckInTargetRow[] } | { ok: false; error: string };

/**
 * Dòng "trước → sau" cho các chỉ tiêu có nhập số mới. `current` = chỉ tiêu của dự án đọc TRONG transaction (đã khoá) → valueBefore
 * đúng số trong DB lúc ghi. Chỉ tiêu không thuộc dự án / đã bị xoá, gửi trùng, hoặc số không hợp lệ → lỗi, không ghi gì.
 * Ghi đủ mọi dòng có nhập (kể cả số bằng số cũ — người dùng xác nhận lại số). Thứ tự theo thứ tự chỉ tiêu.
 */
export function planCheckInTargets(current: readonly CurrentTarget[], inputs: readonly CheckInTargetValue[]): CheckInTargetPlan {
  const byId = new Map(current.map((t) => [t.id, t]));
  const seen = new Set<string>();
  const rows: CheckInTargetRow[] = [];
  for (const input of inputs) {
    if (seen.has(input.targetId)) return { ok: false, error: "Mỗi chỉ tiêu chỉ nhập 1 số mới" };
    seen.add(input.targetId);
    const target = byId.get(input.targetId);
    if (!target) return { ok: false, error: "Có chỉ tiêu vừa bị xoá hoặc không thuộc dự án — tải lại trang rồi check-in lại" };
    if (!isValidCheckInValue(input.value)) return { ok: false, error: `Số mới của "${target.name}" không hợp lệ` };
    rows.push({
      targetId: target.id,
      targetName: target.name,
      unit: target.unit.trim() ? target.unit : null,
      valueBefore: target.actual,
      valueAfter: input.value === 0 ? 0 : input.value,
      sortOrder: target.sortOrder,
    });
  }
  rows.sort((a, b) => a.sortOrder - b.sortOrder);
  return { ok: true, rows };
}

/**
 * Ô "Số mới" của 1 chỉ tiêu: "" = không đổi (null) · số kiểu Việt ("1.500", "12,5", "-3") = số · còn lại (chữ, chỉ có dấu cách,
 * quá 2 số lẻ…) = "invalid" → báo lỗi tại ô, không lưu cả check-in.
 */
export function readCheckInNumber(raw: string): number | null | "invalid" {
  if (raw === "") return null;
  if (raw.trim() === "") return "invalid";
  const value = parseKrNumberInput(raw);
  if (value === null || value === "invalid") return "invalid";
  return isValidCheckInValue(value) ? value : "invalid";
}
