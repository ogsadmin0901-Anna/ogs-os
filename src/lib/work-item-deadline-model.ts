// OGS-152: ô Hạn = ngày + giờ (HH:mm, GMT+7) trên mọi màn (chi tiết việc, Việc của tôi, Lịch). Luật THUẦN, test:
// work-item-deadline-model.test.ts. Dữ liệu dùng lại 2 cột của OGS-61: `deadline` (ngày) + `deadlineAt` (ngày giờ, tuỳ chọn).
//  - Có giờ → lưu `deadlineAt` (server ghi luôn `deadline` = ngày GMT+7 của nó) → hiện "dd/MM HH:mm".
//  - Để trống giờ → chỉ lưu ngày, xoá `deadlineAt` → hạn tính 23:59 (luật cũ — effectiveDeadline) và chỉ hiện ngày.
//  - Xoá ngày → xoá cả hai.

const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
const YMD = /^\d{4}-\d{2}-\d{2}$/;
const HM = /^([01]\d|2[0-3]):([0-5]\d)$/;

const toDate = (value: Date | string | null | undefined): Date | null => {
  if (value == null || value === "") return null;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
};

/** "YYYY-MM-DDTHH:mm" theo GMT+7 của 1 thời điểm; null → "". */
function vnLocal(instant: Date | string | null | undefined): string {
  const d = toDate(instant);
  return d ? new Date(d.getTime() + VN_OFFSET_MS).toISOString().slice(0, 16) : "";
}

/** Giờ "HH:mm" (GMT+7) của hạn có giờ; không có giờ → null. */
export function dueTimeOf(deadlineAt: Date | string | null | undefined): string | null {
  const local = vnLocal(deadlineAt);
  return local ? local.slice(11, 16) : null;
}

export interface DueValue {
  /** "YYYY-MM-DD" hoặc "" (chưa có hạn). */
  date: string;
  /** "HH:mm" hoặc "" (không giờ → hạn 23:59). */
  time: string;
}

/** Giá trị 2 ô Ngày + Giờ từ dữ liệu việc. Có `deadlineAt` → theo nó (GMT+7); không thì ô ngày cũ, giờ trống. */
export function dueValueOf(item: { deadline?: Date | string | null; deadlineAt?: Date | string | null }): DueValue {
  const local = vnLocal(item.deadlineAt);
  if (local) return { date: local.slice(0, 10), time: local.slice(11, 16) };
  const day = toDate(item.deadline);
  // Cột @db.Date đọc ra UTC-midnight của ngày lịch; chuỗi "YYYY-MM-DD" giữ nguyên.
  if (typeof item.deadline === "string" && YMD.test(item.deadline)) return { date: item.deadline, time: "" };
  return { date: day ? day.toISOString().slice(0, 10) : "", time: "" };
}

/** Patch gửi updateWorkItem. `undefined` = giá trị sai dạng (không lưu). */
export interface DuePatch {
  deadline: string | null;
  deadlineAt: string | null;
}

/**
 * 2 ô Ngày + Giờ → patch cho updateWorkItem (luôn gửi cả 2 trường để server ghi đúng — deadlineWrite):
 *  - ngày trống → xoá hạn; giờ trống → chỉ ngày (hạn 23:59); đủ → ngày giờ GMT+7 ("…T14:00:00+07:00").
 */
export function duePatchOf(value: DueValue): DuePatch | undefined {
  const date = value.date.trim();
  const time = value.time.trim();
  if (!date) return { deadline: null, deadlineAt: null };
  if (!YMD.test(date) || Number.isNaN(new Date(`${date}T00:00:00Z`).getTime())) return undefined;
  if (!time) return { deadline: date, deadlineAt: null };
  if (!HM.test(time)) return undefined;
  return { deadline: date, deadlineAt: `${date}T${time}:00+07:00` };
}

/** Hai giá trị ô Hạn có khác nhau không (để khỏi lưu khi không đổi). */
export function sameDue(a: DueValue, b: DueValue): boolean {
  return a.date === b.date && a.time === b.time;
}

/** Thêm giờ vào chữ hạn đã định dạng ("12/12" → "12/12 14:00"); không giờ → giữ nguyên (chỉ ngày). */
export function withDueTime(text: string, time: string | null | undefined): string {
  return time ? `${text} ${time}` : text;
}
