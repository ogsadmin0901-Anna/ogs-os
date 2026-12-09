import { ActionError } from "@/lib/action-error";
import { IN_DELIVERY, WORK_ITEM_INTAKES } from "@/lib/intake";

// JQL-lite (tìm work item ở trang Search của space). Hàm thuần: chỉ dựng `where` của Prisma từ chuỗi truy vấn,
// KHÔNG kiểm quyền. Người gọi (runJqlSearch) phải AND thêm phạm vi đọc được (readableWorkItemWhere).
// Discovery: không nhắc `intake` → chỉ việc đã vào Backlog (IN_DELIVERY); `intake = PROPOSED|NEXT|LATER|ACCEPTED|DECLINED`
// (hoặc !=, IN) để xem đề xuất / việc Không làm.

/** Độ dài tối đa của 1 câu JQL / saved query. */
export const JQL_MAX_LENGTH = 2000;

/**
 * JQL-lite parser — supports simple `field op value` joined by AND.
 * Ops: =, !=, >, <, >=, <=, ~ (contains), IN (value is "a,b,c")
 * Fields: status, priority, assignee, reporter, type, points, estimate, title, intake
 * Returns Prisma where clause (luôn có `intake`: mặc định IN_DELIVERY khi câu truy vấn không lọc intake hợp lệ).
 */
export function parseJql(jql: string): Record<string, unknown> {
  const where = parseJqlClauses(jql);
  return "intake" in where ? where : { ...where, ...IN_DELIVERY };
}

const INTAKE_VALUES = new Set<string>(WORK_ITEM_INTAKES);

function parseJqlClauses(jql: string): Record<string, unknown> {
  if (!jql.trim()) return {};
  const parts = jql.split(/\s+AND\s+/i);
  const where: Record<string, unknown> = {};

  for (const part of parts) {
    const m = part.match(/^\s*(\w+)\s*(=|!=|>=|<=|>|<|~|IN)\s*(.+?)\s*$/i);
    if (!m) continue;
    const [, field, op, rawValue] = m;
    const value = rawValue.replace(/^["']|["']$/g, "");
    const fieldKey = field.toLowerCase();

    const fieldMap: Record<string, string> = {
      status: "status", priority: "priority", type: "workItemType",
      assignee: "assigneeId", reporter: "reporterId", title: "title",
      points: "points", estimate: "estimate", intake: "intake",
    };
    const prismaField = fieldMap[fieldKey];
    // Field lạ → ném lỗi rõ ràng (UI có try/catch + toast), tránh đẩy key không tồn tại
    // vào where gây PrismaClientValidationError hoặc trả về sai toàn bộ.
    if (!prismaField) {
      throw new ActionError(`Trường không hợp lệ: ${field}`);
    }

    if (prismaField === "workItemType") {
      where.workItemType = { is: { name: value } };
      continue;
    }

    const isNumeric = prismaField === "points" || prismaField === "estimate";
    const isString = prismaField === "title";
    const enumSets: Record<string, Set<string>> = {
      status: new Set(["TODO", "IN_PROGRESS", "IN_REVIEW", "DONE", "BLOCKED", "CANCELLED"]),
      priority: new Set(["HIGH", "MEDIUM", "LOW", "CRITICAL"]),
      intake: INTAKE_VALUES,
    };
    const enumSet = enumSets[prismaField];
    // Chuẩn hoá giá trị: số → Number; enum → UPPERCASE (undefined nếu không hợp lệ).
    const norm = (v: string): unknown => {
      if (isNumeric) { const n = Number(v); return isNaN(n) ? undefined : n; }
      if (enumSet) { const u = v.toUpperCase(); return enumSet.has(u) ? u : undefined; }
      return v;
    };
    const v0 = norm(value);
    const numVal = Number(value);
    const canCompare = isNumeric && !isNaN(numVal);

    let clause: unknown;
    switch (op.toUpperCase()) {
      case "=": clause = v0; break;
      case "!=": clause = v0 === undefined ? undefined : { not: v0 }; break;
      // So sánh thứ tự chỉ có nghĩa với field số (enum/string gt/lt sẽ ném lỗi).
      case ">":  clause = canCompare ? { gt:  numVal } : undefined; break;
      case "<":  clause = canCompare ? { lt:  numVal } : undefined; break;
      case ">=": clause = canCompare ? { gte: numVal } : undefined; break;
      case "<=": clause = canCompare ? { lte: numVal } : undefined; break;
      // contains/mode chỉ hợp lệ trên cột String (title); field khác → so khớp bằng.
      case "~": clause = isString ? { contains: value, mode: "insensitive" } : v0; break;
      case "IN": {
        // `IN a,b` hoặc `IN ("a", "b")`.
        const arr = value
          .replace(/^\(|\)$/g, "")
          .split(",")
          .map((s) => s.trim().replace(/^["']|["']$/g, ""))
          .filter(Boolean);
        const mapped = isNumeric
          ? arr.map(Number).filter((n) => !isNaN(n))
          : enumSet
            ? arr.map((s) => s.toUpperCase()).filter((s) => enumSet.has(s))
            : arr;
        clause = mapped.length ? { in: mapped } : undefined;
        break;
      }
    }
    if (clause !== undefined) where[prismaField] = clause;
  }
  return where;
}
