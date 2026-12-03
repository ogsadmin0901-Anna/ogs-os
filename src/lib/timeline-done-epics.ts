// Timeline (space + dự án), Tùy chọn "Hiện đã hoàn thành" + "Dải tháng" (kiểu Jira): Epic đã xong hiện hay không. THUẦN
// (test: timeline-done-epics.test.ts), dùng ở src/components/spaces/space-timeline.tsx.
// Lỗi cũ (owner 2026-11-18 — "chọn hiện đã hoàn thành thì không hiện Epic đó"): Epic xong mà CHƯA có ngày kết thúc bị ẩn ở mọi dải tháng
// trừ "Tất cả" (dải mặc định 12 tháng) — Epic dự án / Epic PO đề xuất thường không có ngày. Nay: xét ngày kết thúc, chưa có thì lần cập
// nhật cuối (lúc chuyển xong); không có ngày nào → vẫn hiện.

/** Dải tháng của Epic đã xong (ô "Dải tháng" trong Tùy chọn). */
export type DisplayMonths = "3" | "6" | "12" | "all";

type DateLike = Date | string | null | undefined;

const toTime = (value: DateLike): number | null => {
  if (!value) return null;
  const t = (typeof value === "string" ? new Date(value) : value).getTime();
  return Number.isNaN(t) ? null : t;
};

/** Mốc sớm nhất của dải: hôm nay lùi N tháng (giờ máy); "Tất cả" → null (không giới hạn). */
export function completedCutoff(months: DisplayMonths, now: Date = new Date()): Date | null {
  if (months === "all") return null;
  const d = new Date(now);
  d.setMonth(d.getMonth() - Number(months));
  return d;
}

/** Epic ĐÃ XONG có hiện không: chỉ khi bật "Hiện đã hoàn thành" và (không giới hạn dải | không có ngày nào | ngày ≥ mốc dải). */
export function showsDoneEpic(
  epic: { endDate: DateLike; updatedAt?: DateLike },
  opts: { showCompleted: boolean; cutoff: Date | null },
): boolean {
  if (!opts.showCompleted) return false;
  if (!opts.cutoff) return true;
  const ref = toTime(epic.endDate) ?? toTime(epic.updatedAt);
  return ref === null || ref >= opts.cutoff.getTime();
}
