// Mã TASK-#### (OGS-35) — mã hiển thị chính của việc, 1 dãy toàn hệ thống (sequence + trigger ở prisma/sql/bootstrap.sql).
// Khoá KEY-n theo space (vd OGS-35) giữ nguyên làm khoá hệ thống (URL / API / MCP / agent / nhánh git) — OGS-331: KHÔNG hiện ra giao
// diện người dùng nữa (bỏ cả dòng "Mã cũ" khi rê chuột). Người dùng chỉ thấy TASK-####; việc con (subtask — không có TASK riêng) hiện
// "TASK-<cha> › <tên việc con>"; không có mã TASK nào → chỉ hiện tên việc.

export const TASK_CODE_PREFIX = "TASK-";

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

/** Mã hiện trên màn hình: TASK-#### khi có; chưa đánh số → "" (OGS-331: không bao giờ hiện khoá cũ KEY-n — nơi gọi hiện tên việc). */
export function displayCode(item: { taskCode?: string | null }): string {
  return item.taskCode || "";
}

/** Phần hiện cho người dùng của 1 việc: mã TASK (của việc, hoặc của việc cha khi là việc con) + tên. */
export interface UserTaskParts {
  /** TASK-#### của việc (việc con: của việc cha). null = không có mã TASK nào → chỉ hiện tên. */
  code: string | null;
  /** Tên việc (việc con: tên việc con). */
  name: string;
  /** Là việc con (subtask). */
  sub: boolean;
}

/**
 * OGS-331: mã + tên hiện cho người dùng. `item` = việc (work item; khi có `sub` thì là việc cha), `sub` = việc con (subtask) nếu có.
 * Không bao giờ dùng khoá KEY-n.
 */
export function userTaskParts(item: { taskCode?: string | null; title: string }, sub?: { title: string } | null): UserTaskParts {
  return { code: item.taskCode || null, name: (sub ? sub.title : item.title).trim(), sub: !!sub };
}

/** "TASK-0360 <tên>" · việc con "TASK-0360 › <tên việc con>" · không có mã → "<tên>". */
export function userTaskLabel(p: UserTaskParts): string {
  if (!p.code) return p.name;
  if (p.sub) return `${p.code} › ${p.name}`;
  return p.name ? `${p.code} ${p.name}` : p.code;
}

/** Ô mã của 1 dòng (không kèm tên việc thường): "TASK-0360" · việc con "TASK-0360 › <tên việc con>" · không có mã → "<tên>". */
export function userTaskCode(p: UserTaskParts): string {
  return p.code && !p.sub ? p.code : userTaskLabel(p);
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
