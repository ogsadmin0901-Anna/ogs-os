// Máy chạy bot trợ lý (scripts/tro-ly/runner.ts): làm sạch số liệu trước khi đưa cho AI. THUẦN — có test.
// Luật của anh Thắng (2026-11-05): người khác hỏi anh đã / đang làm gì → không trả lời (riêng tư). Chặn bằng CODE, không chỉ dặn AI:
// bỏ hẳn việc của anh, dòng tải việc / KPI của anh, bình luận anh viết, deal anh phụ trách, câu trả lời anh bấm chọn khi người hỏi
// không phải anh. Nhận ra anh bằng USERNAME (tên hiển thị đổi được nên không dùng tên).

export interface OwnerRef {
  username: string;
}

const PRIVATE_NOTE = "Việc riêng của anh Thắng";

type JsonObject = { [key: string]: unknown };

const isObject = (v: unknown): v is JsonObject => typeof v === "object" && v !== null && !Array.isArray(v);

/** Trường username nói "dòng này là của ai": việc được giao, người (tải việc / KPI), bình luận, deal phụ trách. */
const OWNER_FIELDS = ["assigneeUsername", "username", "authorUsername", "ownerUsername"] as const;
/** Trường tên đi kèm username của chủ — xoá luôn khi chỉ ẩn (không bỏ cả dòng). */
const PAIRED_NAME: Record<string, string> = { reporterUsername: "reporter", answeredByUsername: "answeredBy" };

const isOwnerRow = (row: JsonObject, owner: OwnerRef): boolean => OWNER_FIELDS.some((f) => row[f] === owner.username);

/** Câu hỏi của AI mà chủ đã bấm trả lời → bỏ câu trả lời (chỉ còn câu hỏi). */
function redactAnswered(row: JsonObject, owner: OwnerRef): JsonObject {
  if (row.answeredByUsername !== owner.username) return row;
  return { ...row, answers: null, answeredAt: null, answeredBy: null, answeredByUsername: null };
}

/**
 * Bản sao `value` đã bỏ phần của chủ (không sửa object gốc).
 * - Mảng: bỏ phần tử là dòng của chủ, bỏ chuỗi đúng bằng username / tên chủ (vd spaceOwnerUsernames).
 * - `{ count, items }`: bớt `count` đúng số dòng đã bỏ (không lộ "chủ có N việc" qua hiệu số).
 * - Object gốc là việc của chủ (chi tiết 1 việc) → chỉ còn mã + ghi chú riêng tư.
 */
export function redactOwner<T>(value: T, owner: OwnerRef, ownerName?: string): T {
  const isOwnerString = (s: unknown) => s === owner.username || (ownerName !== undefined && s === ownerName);
  const walk = (v: unknown, top: boolean): unknown => {
    if (Array.isArray(v)) {
      return v.filter((el) => !(isObject(el) && isOwnerRow(el, owner)) && !isOwnerString(el)).map((el) => walk(el, false));
    }
    if (!isObject(v)) return v;
    if (top && v.assigneeUsername === owner.username) return { code: v.code ?? null, private: PRIVATE_NOTE };
    const row = redactAnswered(v, owner);
    const entries = Object.entries(row).map(([key, field]) => {
      const pairedName = PAIRED_NAME[key];
      if (pairedName && field === owner.username) return [key, null];
      if (Object.entries(PAIRED_NAME).some(([u, n]) => n === key && row[u] === owner.username)) return [key, null];
      return [key, walk(field, false)];
    });
    const out = Object.fromEntries(entries) as JsonObject;
    if (typeof row.count === "number" && Array.isArray(row.items) && Array.isArray(out.items)) {
      const removed = row.items.length - out.items.length;
      return { ...out, count: Math.max(0, row.count - removed) };
    }
    return out;
  };
  return walk(value, true) as T;
}

const TASK_CODE = /\b([A-Za-z][A-Za-z0-9]{0,9})-(\d{1,6})\b/g;
const MAX_TASK_CODES = 3;

/** Mã việc ("EXC-12") nhắc trong câu hỏi — để lấy thêm chi tiết việc đó. Viết hoa, không trùng, tối đa 3. */
export function extractTaskCodes(text: string): string[] {
  const codes = [...text.matchAll(TASK_CODE)].map((m) => `${m[1].toUpperCase()}-${Number(m[2])}`);
  return [...new Set(codes)].slice(0, MAX_TASK_CODES);
}
