// Tab "Dự án & Việc" của hồ sơ khách (OGS-61) — luật THUẦN (không db), dùng chung server action, giao diện và test
// (customer-work-model.test.ts). Mọi mốc ngày / giờ tính theo GMT+7 (không phụ thuộc múi giờ của server / trình duyệt).
//  - Hạn của task: ô "Hạn (ngày giờ)" (WorkItem.deadlineAt) nếu có; không thì ô Hạn (ngày) cũ (WorkItem.deadline) lúc 23:59 GMT+7.
//  - Lưu "Hạn (ngày giờ)" → ghi luôn ô ngày cũ bằng ngày GMT+7 của nó; xoá → xoá cả hai.
//  - Bộ lọc: Hôm nay · Đến hạn (7 ngày, OGS-58) · Quá hạn · Chưa giao · Đã xong — nằm trên URL (?due=), xem customerWorkFilterCodec.

import { firstParam, type UrlCodec } from "@/lib/url-state-model";

import { isClosedStatus, type WorkStatus } from "@/lib/work-item-status";

const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
/** 23:59 — giờ coi là hạn của task chỉ có ngày. */
const END_OF_DAY_MS = (23 * 60 + 59) * 60 * 1000;

/** 6 trạng thái việc (OGS-35). */
export type CustomerWorkStatus = WorkStatus;

// ---------- Hạn ----------

/** Ngày lịch GMT+7 của 1 thời điểm → Date UTC-midnight (cách cột @db.Date đang lưu). */
export function vnDateOf(instant: Date): Date {
  const shifted = instant.getTime() + VN_OFFSET_MS;
  return new Date(shifted - (((shifted % DAY_MS) + DAY_MS) % DAY_MS));
}

/** "YYYY-MM-DD" (ngày GMT+7) của 1 thời điểm. */
export function vnYmdOf(instant: Date): string {
  return vnDateOf(instant).toISOString().slice(0, 10);
}

const toDate = (value: Date | string | null | undefined): Date | null => {
  if (value == null) return null;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
};

/**
 * Hạn thật của task: "Hạn (ngày giờ)" nếu có; không thì ô ngày cũ (UTC-midnight của ngày GMT+7) lúc 23:59 GMT+7. null = không có hạn.
 */
export function effectiveDeadline(task: { deadline?: Date | string | null; deadlineAt?: Date | string | null }): Date | null {
  const at = toDate(task.deadlineAt);
  if (at) return at;
  const day = toDate(task.deadline);
  if (!day) return null;
  // Cột @db.Date đọc ra UTC-midnight của ngày lịch → 23:59 GMT+7 cùng ngày = +23:59 − 7h.
  return new Date(vnDateOf(new Date(day.getTime() + VN_OFFSET_MS)).getTime() - VN_OFFSET_MS + END_OF_DAY_MS);
}

/**
 * Ô ngày cũ + ô ngày giờ cần ghi khi sửa task (updateWorkItem / createWorkItem). `undefined` = không đụng.
 *  - Gửi "Hạn (ngày giờ)": ghi luôn ô ngày = ngày GMT+7 của nó; gửi null → xoá cả hai — trừ khi gửi kèm ngày (OGS-152: ô Hạn xoá
 *    giờ, giữ ngày) → chỉ còn ngày, hạn tính 23:59.
 *  - Chỉ sửa ô ngày cũ (Backlog, panel việc…) mà task đang có giờ: giữ giờ, dời sang ngày mới (cùng ngày thì không đổi); xoá ngày →
 *    xoá luôn giờ. Như vậy hai ô không bao giờ lệch ngày.
 */
export function deadlineWrite(
  current: { deadlineAt: Date | null } | null,
  patch: { deadline?: Date | null; deadlineAt?: Date | null },
): { deadline?: Date | null; deadlineAt?: Date | null } {
  // OGS-152: xoá giờ nhưng giữ ngày (ô Hạn để trống giờ) → chỉ còn ngày, hạn tính 23:59.
  if (patch.deadlineAt === null && patch.deadline) return { deadlineAt: null, deadline: patch.deadline };
  if (patch.deadlineAt !== undefined) {
    return { deadlineAt: patch.deadlineAt, deadline: patch.deadlineAt ? vnDateOf(patch.deadlineAt) : null };
  }
  if (patch.deadline === undefined) return {};
  const at = current?.deadlineAt ?? null;
  if (!at) return { deadline: patch.deadline };
  if (!patch.deadline) return { deadline: null, deadlineAt: null };
  const oldDay = vnDateOf(at).getTime();
  const newDay = vnDateOf(new Date(patch.deadline.getTime() + VN_OFFSET_MS)).getTime();
  if (oldDay === newDay) return { deadline: patch.deadline };
  return { deadline: patch.deadline, deadlineAt: new Date(at.getTime() + (newDay - oldDay)) };
}

const pad = (n: number) => String(n).padStart(2, "0");

/** "dd/MM HH:mm" theo GMT+7 (bảng task). null → "". */
export function formatDeadline(instant: Date | string | null | undefined): string {
  const d = toDate(instant);
  if (!d) return "";
  const vn = new Date(d.getTime() + VN_OFFSET_MS);
  return `${pad(vn.getUTCDate())}/${pad(vn.getUTCMonth() + 1)} ${pad(vn.getUTCHours())}:${pad(vn.getUTCMinutes())}`;
}

/** "dd/MM/yyyy HH:mm" theo GMT+7 (lịch sử task). null → "". */
export function formatDeadlineFull(instant: Date | string | null | undefined): string {
  const d = toDate(instant);
  if (!d) return "";
  const vn = new Date(d.getTime() + VN_OFFSET_MS);
  return `${pad(vn.getUTCDate())}/${pad(vn.getUTCMonth() + 1)}/${vn.getUTCFullYear()} ${pad(vn.getUTCHours())}:${pad(vn.getUTCMinutes())}`;
}

/** Giá trị cho <input type="datetime-local"> ("YYYY-MM-DDTHH:mm") theo GMT+7. null → "". */
export function toVnDateTimeInput(instant: Date | string | null | undefined): string {
  const d = toDate(instant);
  if (!d) return "";
  return new Date(d.getTime() + VN_OFFSET_MS).toISOString().slice(0, 16);
}

const DATETIME_INPUT = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;

/** "YYYY-MM-DDTHH:mm" người nhập (hiểu là giờ GMT+7) → thời điểm thật. "" → null; sai dạng / ngày không có thật → undefined. */
export function parseVnDateTimeInput(value: string): Date | null | undefined {
  const text = value.trim();
  if (!text) return null;
  const m = DATETIME_INPUT.exec(text);
  if (!m) return undefined;
  const [y, mo, d, h, mi] = m.slice(1).map(Number);
  if (h > 23 || mi > 59) return undefined;
  const utc = Date.UTC(y, mo - 1, d, h, mi);
  const check = new Date(utc);
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d) return undefined;
  return new Date(utc - VN_OFFSET_MS);
}

// ---------- Bộ lọc ----------

/** "Đến hạn" (OGS-58) = hạn trong 7 ngày tới, tính cả hôm nay (GMT+7), chưa quá hạn. Đổi số ngày: chỉ sửa hằng số này. */
export const DUE_SOON_DAYS = 7;

export const CUSTOMER_WORK_FILTERS = [
  { key: "all", label: "Tất cả" },
  { key: "today", label: "Hôm nay" },
  { key: "soon", label: `Đến hạn ${DUE_SOON_DAYS} ngày` },
  { key: "overdue", label: "Quá hạn" },
  { key: "unassigned", label: "Chưa giao" },
  { key: "done", label: "Đã xong" },
] as const;

export type CustomerWorkFilter = (typeof CUSTOMER_WORK_FILTERS)[number]["key"];

export interface CustomerWorkTaskFacts {
  status: string;
  assigneeId: string | null;
  deadline?: Date | string | null;
  deadlineAt?: Date | string | null;
}

/**
 * Task có khớp bộ lọc không (GMT+7):
 *  - Hôm nay = hạn rơi vào ngày hôm nay; Quá hạn = hạn đã qua mà chưa đóng (Xong / Hủy); Chưa giao = chưa có người làm; Đã xong = trạng thái DONE.
 *  - Đến hạn = chưa đóng, hạn chưa qua và rơi vào hôm nay … hôm nay + (DUE_SOON_DAYS − 1). Không trùng Quá hạn.
 */
export function matchesCustomerWorkFilter(task: CustomerWorkTaskFacts, filter: CustomerWorkFilter, now: Date = new Date()): boolean {
  switch (filter) {
    case "all":
      return true;
    case "done":
      return task.status === "DONE";
    case "unassigned":
      return !task.assigneeId;
    case "today": {
      const due = effectiveDeadline(task);
      return !!due && vnYmdOf(due) === vnYmdOf(now);
    }
    case "soon": {
      const due = effectiveDeadline(task);
      return !!due && !isClosedStatus(task.status) && due.getTime() >= now.getTime() && vnYmdOf(due) <= vnYmdOf(new Date(now.getTime() + (DUE_SOON_DAYS - 1) * DAY_MS));
    }
    case "overdue": {
      const due = effectiveDeadline(task);
      return !!due && !isClosedStatus(task.status) && due.getTime() < now.getTime();
    }
  }
}

export function countCustomerWorkFilters(tasks: readonly CustomerWorkTaskFacts[], now: Date = new Date()): Record<CustomerWorkFilter, number> {
  const out = { all: 0, today: 0, soon: 0, overdue: 0, unassigned: 0, done: 0 } as Record<CustomerWorkFilter, number>;
  for (const t of tasks) for (const f of CUSTOMER_WORK_FILTERS) if (matchesCustomerWorkFilter(t, f.key, now)) out[f.key] += 1;
  return out;
}

export const isCustomerWorkFilter = (value: unknown): value is CustomerWorkFilter =>
  typeof value === "string" && CUSTOMER_WORK_FILTERS.some((f) => f.key === value);

/** Bộ lọc task trên URL (?due=…; "Tất cả" = không có tham số) — thẻ Tổng quan dẫn tới ?tab=work&due=soon|overdue (OGS-58). */
export const customerWorkFilterCodec: UrlCodec<CustomerWorkFilter> = {
  keys: ["due"],
  parse: (params) => {
    const raw = firstParam(params, "due");
    return isCustomerWorkFilter(raw) ? raw : "all";
  },
  write: (filter) => new URLSearchParams(filter === "all" ? {} : { due: filter }),
};

/** Hạn gần nhất của dự án = hạn sớm nhất trong các task CHƯA ĐÓNG (chưa Xong / Hủy) (null = không task nào có hạn). */
export function nearestOpenDeadline(tasks: readonly CustomerWorkTaskFacts[]): Date | null {
  let best: Date | null = null;
  for (const t of tasks) {
    if (isClosedStatus(t.status)) continue;
    const due = effectiveDeadline(t);
    if (due && (!best || due.getTime() < best.getTime())) best = due;
  }
  return best;
}

// ---------- Tìm task theo mã ----------

/** "OGS-55", "ogs 55", "#OGS-55" → { key: "OGS", number: 55 }; chữ khác → null (tìm theo tiêu đề). */
export function parseTaskCode(raw: string): { key: string; number: number } | null {
  const m = /^#?\s*([a-z][a-z0-9_]{0,19})\s*[-\s]\s*(\d{1,9})$/i.exec(raw.trim());
  if (!m) return null;
  const number = Number(m[2]);
  return number > 0 ? { key: m[1].toUpperCase(), number } : null;
}

/** Mã hiển thị của task: "OGS-55"; thiếu số → "". */
export function taskCode(spaceKey: string | null | undefined, taskNumber: number | null | undefined): string {
  return spaceKey && taskNumber ? `${spaceKey}-${taskNumber}` : "";
}

// ---------- Câu báo ----------

export const ALREADY_LINKED = "Đã gắn";
export const LINK_NOT_FOUND = "Không tìm thấy";
