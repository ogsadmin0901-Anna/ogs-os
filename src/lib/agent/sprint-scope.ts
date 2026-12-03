// "Sprint tuần này" cho agent: máy chạy agent chỉ nhận US nằm trong sprint đang chạy (ACTIVE) hoặc sprint có khoảng ngày chứa
// hôm nay (sprint lên kế hoạch cho tuần này nhưng chưa bấm Start), bỏ sprint đã đóng. THUẦN — có test.

/** Ngày hôm nay theo giờ Việt Nam, dạng Date 00:00 UTC — so được với cột @db.Date (startDate / endDate của sprint). */
export function vnToday(now: Date = new Date()): Date {
  const vn = new Date(now.getTime() + 7 * 3_600_000);
  return new Date(Date.UTC(vn.getUTCFullYear(), vn.getUTCMonth(), vn.getUTCDate()));
}

/** Sprint có tính là "tuần này" không (cùng luật với currentSprintWhere trong tasks.ts). */
export function isCurrentSprint(
  sprint: { status: string; startDate: Date | null; endDate: Date | null },
  now: Date = new Date(),
): boolean {
  if (sprint.status === "COMPLETED") return false;
  if (sprint.status === "ACTIVE") return true;
  const today = vnToday(now).getTime();
  return !!sprint.startDate && !!sprint.endDate && sprint.startDate.getTime() <= today && sprint.endDate.getTime() >= today;
}

/** `?sprint=current` → true. */
export function parseSprintScope(raw: string | null | undefined): boolean {
  return raw?.trim().toLowerCase() === "current";
}

/** Giới hạn số username trong `?mine=` (bot + chủ bot, dư cho vài tài khoản cũ). */
export const MINE_MAX_USERNAMES = 5;

/**
 * `?mine=ai-quyen,quyennguyen` → ["ai-quyen", "quyennguyen"]: chỉ tính task trong dây chuyền (nhãn ai:*) được giao cho một trong các
 * người này — nhiều bot cùng ở 1 space không nhận / nhắc việc của nhau. Trống / không gửi → null (không lọc, như bản cũ).
 */
export function parseMine(raw: string | null | undefined): string[] | null {
  const names = [...new Set((raw ?? "").split(",").map((s) => s.trim()).filter(Boolean))].slice(0, MINE_MAX_USERNAMES);
  return names.length > 0 ? names : null;
}
