// Mã TASK-#### (OGS-35) — mã hiển thị chính của việc, 1 dãy toàn hệ thống (sequence + trigger ở prisma/sql/bootstrap.sql).
// Khoá KEY-n theo space (vd OGS-35) giữ nguyên làm khoá hệ thống (URL / API / agent) và hiện với nhãn "Mã cũ".

export const TASK_CODE_PREFIX = "TASK-";
export const LEGACY_CODE_LABEL = "Mã cũ";

/** Số → "TASK-0007"; ≥ 10000 thì dài thêm ("TASK-12345"). Giống hàm SQL work_item_task_code_format. */
export function formatTaskCode(n: number): string {
  const digits = String(Math.trunc(n));
  return TASK_CODE_PREFIX + (n < 10000 ? digits.padStart(4, "0") : digits);
}

/** "task-7" / "TASK-0007" / "TASK 7" → "TASK-0007"; không phải mã TASK → null. */
export function normalizeTaskCode(input: string): string | null {
  const m = /^\s*task[-\s]?0*(\d{1,12})\s*$/i.exec(input);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isSafeInteger(n) && n > 0 ? formatTaskCode(n) : null;
}

/** Khoá cũ theo space "OGS-35" (null khi thiếu space / số). */
export function legacyCode(spaceKey: string | null | undefined, taskNumber: number | null | undefined): string | null {
  return spaceKey && taskNumber != null ? `${spaceKey}-${taskNumber}` : null;
}

/** Mã hiện trên màn hình: TASK-#### khi có, chưa đánh số (DB chưa chạy bootstrap) → khoá cũ. */
export function displayCode(item: { taskCode?: string | null }, legacy: string | null | undefined): string {
  return item.taskCode || legacy || "";
}

/** Chữ rê chuột: "Mã cũ: OGS-35" khi đang hiện TASK-####. */
export function legacyCodeTitle(item: { taskCode?: string | null }, legacy: string | null | undefined): string | undefined {
  return item.taskCode && legacy ? `${LEGACY_CODE_LABEL}: ${legacy}` : undefined;
}

/** Ô tìm kiếm: khớp tiêu đề, mã TASK hoặc mã cũ (không phân biệt hoa thường; "task-7" khớp "TASK-0007"). */
export function matchesWorkItemQuery(
  item: { title: string; taskCode?: string | null },
  legacy: string | null | undefined,
  query: string,
): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  if (item.title.toLowerCase().includes(q)) return true;
  if (legacy?.toLowerCase().includes(q)) return true;
  const code = item.taskCode?.toLowerCase();
  if (!code) return false;
  if (code.includes(q)) return true;
  const normalized = normalizeTaskCode(query);
  return normalized !== null && normalized.toLowerCase() === code;
}
