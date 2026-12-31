import { humanUserWhere } from "@/lib/system-users";
import { EMPLOYEE_STATUS_LABEL, parseYmd, type EmployeeStatusValue } from "@/lib/hr/hr-model";

// OGS-419 — People · tab Nhân viên: Nghỉ việc + checklist nghỉ việc (offboarding) + tách hồ sơ gắn tài khoản hệ thống / Bot. THUẦN —
// test: offboarding-model.test.ts. Ghi ở src/actions/hr-employees.ts (resignEmployee, setOffboardingItem), đọc ở src/lib/hr/queries.ts.
//  - Chỉ Thử việc / Đang làm → Nghỉ việc; bắt buộc ngày nghỉ, lý do tuỳ chọn; không xoá hồ sơ, không tự khoá tài khoản (G4).
//  - Checklist 5 mục cố định (G1); thêm mục = thêm mã ở OFFBOARDING_ITEMS, không đổi bảng.

/** Mã mục checklist nghỉ việc, đúng thứ tự hiển thị. */
export const OFFBOARDING_ITEMS = ["HANDOVER", "ASSETS", "ACCOUNT_LOCK", "PAYROLL_SI", "LEAVE_CHAT"] as const;
export type OffboardingItemCode = (typeof OFFBOARDING_ITEMS)[number];

/** Tên mục (tiếng Việt) — ghi vào lịch sử thay đổi. Màn hình dùng khoá i18n theo mã. */
export const OFFBOARDING_ITEM_LABEL: Record<OffboardingItemCode, string> = {
  HANDOVER: "Bàn giao việc",
  ASSETS: "Thu hồi tài sản",
  ACCOUNT_LOCK: "Khoá tài khoản",
  PAYROLL_SI: "Chốt lương / BHXH",
  LEAVE_CHAT: "Rời nhóm chat",
};

export const isOffboardingItem = (value: unknown): value is OffboardingItemCode =>
  typeof value === "string" && (OFFBOARDING_ITEMS as readonly string[]).includes(value);

export const RESIGN_REASON_MAX = 500;

/** Tên trường trong lịch sử thay đổi (dữ liệu, tiếng Việt như các dòng lịch sử khác). */
export const RESIGN_HISTORY_FIELD = {
  resignedAt: "Ngày nghỉ việc",
  resignReason: "Lý do nghỉ việc",
  checklistPrefix: "Checklist nghỉ việc",
} as const;
export const CHECKLIST_DONE_TEXT = "Đã xong";
export const CHECKLIST_TODO_TEXT = "Chưa xong";

// i18n-ignore — câu lỗi gốc server (dịch qua src/i18n/server-error-sources.ts)
export const OFFBOARD_MSG = {
  notResignable: "Chỉ cho nghỉ việc nhân viên đang Thử việc hoặc Đang làm",
  dateRequired: "Nhập ngày nghỉ việc",
  dateInvalid: "Ngày nghỉ việc không hợp lệ",
  dateBeforeStart: "Ngày nghỉ việc không được trước ngày vào làm",
  reasonTooLong: "Lý do nghỉ việc tối đa 500 ký tự",
  itemInvalid: "Mục việc cần làm khi nghỉ việc không hợp lệ",
  notResigned: "Nhân viên chưa nghỉ việc — chưa có danh sách việc khi nghỉ",
  useResignButton: "Cho nghỉ việc bằng nút Nghỉ việc trong danh sách nhân viên (cần nhập ngày nghỉ)",
} as const;

/** Được bấm "Nghỉ việc": chỉ hồ sơ đang Thử việc / Đang làm. */
export function canResign(status: EmployeeStatusValue): boolean {
  return status === "PROBATION" || status === "ACTIVE";
}

/**
 * Form lưu hồ sơ (wizard /hr/employees/…/edit, /new) không được tự chuyển sang Nghỉ việc — phải qua nút "Nghỉ việc" để có ngày nghỉ +
 * checklist. Hồ sơ ĐÃ nghỉ việc lưu lại vẫn giữ trạng thái đó.
 */
export function blocksDirectResign(current: EmployeeStatusValue | null, next: EmployeeStatusValue): boolean {
  return next === "RESIGNED" && current !== "RESIGNED";
}

export type ResignParse = { ok: true; resignedAt: Date; reason: string | null } | { ok: false; error: string };

/** Kiểm form Nghỉ việc: ngày "YYYY-MM-DD" bắt buộc, không trước ngày vào làm; lý do bỏ khoảng trắng, rỗng = null, tối đa 500 ký tự. */
export function parseResignInput(input: { resignedOn?: unknown; reason?: unknown }, startDate: Date | null): ResignParse {
  const raw = typeof input.resignedOn === "string" ? input.resignedOn.trim() : "";
  if (!raw) return { ok: false, error: OFFBOARD_MSG.dateRequired };
  const resignedAt = parseYmd(raw);
  if (!resignedAt) return { ok: false, error: OFFBOARD_MSG.dateInvalid };
  if (startDate && resignedAt.getTime() < startDate.getTime()) return { ok: false, error: OFFBOARD_MSG.dateBeforeStart };
  const reason = typeof input.reason === "string" ? input.reason.trim() : "";
  if (reason.length > RESIGN_REASON_MAX) return { ok: false, error: OFFBOARD_MSG.reasonTooLong };
  return { ok: true, resignedAt, reason: reason || null };
}

export const RESIGNED_STATUS_TEXT = EMPLOYEE_STATUS_LABEL.RESIGNED;

export interface OffboardingItemView {
  code: OffboardingItemCode;
  done: boolean;
  doneByName: string | null;
  /** ISO — lúc tick. */
  doneAt: string | null;
}

/** Dòng DB → đủ 5 mục đúng thứ tự (mục thiếu dòng = chưa xong; mã lạ bị bỏ). */
export function offboardingChecklist(
  rows: readonly { itemCode: string; done: boolean; doneByName: string | null; doneAt: Date | null }[],
): OffboardingItemView[] {
  const byCode = new Map(rows.map((r) => [r.itemCode, r]));
  return OFFBOARDING_ITEMS.map((code) => {
    const r = byCode.get(code);
    return r?.done
      ? { code, done: true, doneByName: r.doneByName, doneAt: r.doneAt ? r.doneAt.toISOString() : null }
      : { code, done: false, doneByName: null, doneAt: null };
  });
}

export function offboardingProgress(items: readonly { done: boolean }[]): { done: number; total: number } {
  return { done: items.filter((i) => i.done).length, total: items.length };
}

/**
 * Điều kiện Prisma trên Employee: chỉ hồ sơ nhân viên thật — chưa gắn tài khoản, hoặc gắn tài khoản người thật (bỏ tài khoản hệ thống:
 * username trong SYSTEM_USERNAMES + Bot role SYSTEM). Dùng chung cho danh sách, tìm kiếm, xuất Excel và drawer (OGS-419). Hồ sơ cũ gắn Bot
 * chỉ bị ẩn, không xoá.
 */
export function realEmployeeWhere(): { OR: [{ userId: null }, { user: { is: ReturnType<typeof humanUserWhere> } }] } {
  return { OR: [{ userId: null }, { user: { is: humanUserWhere() } }] };
}
