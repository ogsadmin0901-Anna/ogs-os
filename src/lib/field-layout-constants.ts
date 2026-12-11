// System fields matching WorkItemDetailPanel exactly
// "key" is what we store in DB, "section" is the default placement
// "width" = "full" means 100% row, "half" means inline row
// "appliesTo" = list of type names this field shows for; undefined = all types
export const SYSTEM_FIELDS = [
  // ===== Description section (all types) =====
  { key: "sys:summary", name: "Summary", type: "Text", section: "description", icon: "Aa", width: "full" as const },
  { key: "sys:description", name: "Description", type: "Text Area", section: "description", icon: "T", width: "full" as const },

  // ===== Details — common to all types =====
  { key: "sys:status", name: "Status", type: "Select", section: "details", icon: "S", width: "half" as const },
  { key: "sys:priority", name: "Priority", type: "Select", section: "details", icon: "P", width: "half" as const },
  { key: "sys:assignee", name: "Assignee", type: "User", section: "details", icon: "U", width: "half" as const },
  { key: "sys:reporter", name: "Reporter", type: "User", section: "details", icon: "U", width: "half" as const },
  { key: "sys:startDate", name: "Start Date", type: "Date", section: "details", icon: "D", width: "half" as const },
  { key: "sys:deadline", name: "Due Date", type: "Date", section: "details", icon: "D", width: "half" as const },

  // ===== Details — non-Epic (Story, Task, Subtask, Bug) =====
  { key: "sys:epic", name: "Epic", type: "Select", section: "details", icon: "E", width: "half" as const, appliesTo: ["Story", "Task", "Subtask", "Bug"] },
  { key: "sys:estimate", name: "Estimate (hours)", type: "Number", section: "details", icon: "#", width: "half" as const, appliesTo: ["Story", "Task", "Subtask", "Bug"] },
  { key: "sys:points", name: "Story Points", type: "Number", section: "details", icon: "#", width: "half" as const, appliesTo: ["Story", "Task", "Subtask"] },
  { key: "sys:release", name: "Fix Versions", type: "Select", section: "details", icon: "V", width: "half" as const, appliesTo: ["Story", "Task", "Bug"] },
  { key: "sys:affectsVersion", name: "Affects Version", type: "Select", section: "details", icon: "V", width: "half" as const, appliesTo: ["Bug"] },

  // ===== Details — Epic only =====
  { key: "sys:endDate", name: "End Date", type: "Date", section: "details", icon: "D", width: "half" as const, appliesTo: ["Epic"] },
  // Goal v2: chỉ Epic gắn goal (WorkItem.goalId, lưu qua setEpicGoal).
  { key: "sys:goal", name: "Goal", type: "Select", section: "details", icon: "G", width: "half" as const, appliesTo: ["Epic"] },
  { key: "sys:product", name: "Product", type: "Select", section: "details", icon: "P", width: "half" as const, appliesTo: ["Epic"] },

  // ===== Details — Deal/CRM only =====
  // T.10-03: Deal bỏ Số lượng / Currency / Ngày thanh toán / Sản phẩm / Ngày nhận lead / Mốc lead (appliesTo: [] = không loại
  // nào; giữ key để layout đã lưu vẫn hợp lệ). Ngày của Deal chỉ còn Start Date, Ngày cọc, Ngày lắp đặt.
  { key: "sys:dealValue", name: "Giá trị dự kiến", type: "Number", section: "details", icon: "$", width: "half" as const, appliesTo: ["Deal"] },
  { key: "sys:quantity", name: "Số lượng", type: "Number", section: "details", icon: "#", width: "half" as const, appliesTo: [] as string[] },
  { key: "sys:currency", name: "Currency", type: "Select", section: "details", icon: "$", width: "half" as const, appliesTo: [] as string[] },
  { key: "sys:probability", name: "Win %", type: "Number", section: "details", icon: "%", width: "half" as const, appliesTo: ["Deal"] },
  { key: "sys:stage", name: "Stage", type: "Select", section: "details", icon: "S", width: "half" as const, appliesTo: ["Deal"] },
  { key: "sys:customer", name: "Customer", type: "Select", section: "details", icon: "C", width: "half" as const, appliesTo: ["Deal"] },
  { key: "sys:paymentDate", name: "Ngày thanh toán", type: "Date", section: "details", icon: "$", width: "half" as const, appliesTo: [] as string[] },
  { key: "sys:depositDate", name: "Ngày cọc", type: "Date", section: "details", icon: "D", width: "half" as const, appliesTo: ["Deal"] },
  { key: "sys:installDate", name: "Ngày lắp đặt", type: "Date", section: "details", icon: "S", width: "half" as const, appliesTo: ["Deal"] },
  // Khai thác lead (docs/specs/CRM-lead-dashboard.md) — render ở src/components/crm/deal-lead-fields.tsx
  { key: "sys:dealItems", name: "Dòng hàng", type: "Text", section: "details", icon: "P", width: "full" as const, appliesTo: ["Deal"] },
  { key: "sys:sku", name: "Sản phẩm", type: "Select", section: "details", icon: "P", width: "half" as const, appliesTo: [] as string[] },
  { key: "sys:profit", name: "Gross Profit (dự kiến)", type: "Number", section: "details", icon: "$", width: "half" as const, appliesTo: ["Deal"] },
  { key: "sys:leadSource", name: "Nguồn lead", type: "Select", section: "details", icon: "N", width: "half" as const, appliesTo: ["Deal"] },
  { key: "sys:leadBy", name: "Người mang lead về", type: "User", section: "details", icon: "U", width: "half" as const, appliesTo: ["Deal"] },
  { key: "sys:referrerName", name: "Đối tác", type: "Text", section: "details", icon: "Aa", width: "half" as const, appliesTo: ["Deal"] },
  { key: "sys:leadDate", name: "Ngày nhận lead", type: "Date", section: "details", icon: "D", width: "half" as const, appliesTo: [] as string[] },
  { key: "sys:leadMilestones", name: "Mốc lead (Qualified / Won / Lost)", type: "Text", section: "details", icon: "D", width: "full" as const, appliesTo: [] as string[] },

  // ===== Details — Bug only =====
  { key: "sys:environment", name: "Environment", type: "Select", section: "details", icon: "E", width: "half" as const, appliesTo: ["Bug"] },
  { key: "sys:severity", name: "Severity", type: "Select", section: "details", icon: "S", width: "half" as const, appliesTo: ["Bug"] },
  { key: "sys:expectedSolveDate", name: "Expected Solve Date", type: "Date", section: "details", icon: "D", width: "half" as const, appliesTo: ["Bug"] },
  { key: "sys:resolvedAt", name: "Resolved At", type: "Date", section: "details", icon: "D", width: "half" as const, appliesTo: ["Bug"] },
  { key: "sys:resolvedBy", name: "Resolved By", type: "User", section: "details", icon: "U", width: "half" as const, appliesTo: ["Bug"] },
  { key: "sys:stepsToReproduce", name: "Steps to Reproduce", type: "Text Area", section: "details", icon: "T", width: "full" as const, appliesTo: ["Bug"] },
  { key: "sys:rootCause", name: "Root Cause", type: "Text Area", section: "details", icon: "T", width: "full" as const, appliesTo: ["Bug"] },
  { key: "sys:solution", name: "Solution", type: "Text Area", section: "details", icon: "T", width: "full" as const, appliesTo: ["Bug"] },

  // ===== Hidden — managed elsewhere (backlog drag, type picker, etc.) =====
  { key: "sys:sprint", name: "Sprint", type: "Select", section: "hidden", icon: "R", width: "half" as const, appliesTo: ["Story", "Task", "Subtask", "Bug"] },
  { key: "sys:type", name: "Type", type: "Select", section: "hidden", icon: "W", width: "half" as const },
  { key: "sys:labels", name: "Labels", type: "Multi Select", section: "hidden", icon: "L", width: "half" as const, appliesTo: ["Story", "Task", "Subtask", "Bug"] },
  // Time Tracking has its own fixed card in the panel — hidden from Details in settings
  { key: "sys:timeSpent", name: "Time Tracking", type: "Number", section: "hidden", icon: "#", width: "full" as const, appliesTo: ["Story", "Task", "Subtask", "Bug"] },
] as const;

/** Field chung KHÔNG hiện cho Deal (T.10-03: ngày của Deal chỉ còn Start Date, Ngày cọc, Ngày lắp đặt). */
export const DEAL_HIDDEN_COMMON_FIELDS: ReadonlySet<string> = new Set(["sys:deadline"]);

/** Ngày của Deal — luôn đứng cạnh nhau theo thứ tự này. */
export const DEAL_DATE_FIELDS = ["sys:startDate", "sys:depositDate", "sys:installDate"] as const;

/**
 * Khoá i18n (messages: common.systemFields.<khoá>) cho tên ô hệ thống — `name` ở SYSTEM_FIELDS chỉ là tên gốc / dự phòng (OGS-132:
 * nhãn hiển thị phải qua i18n, có tiếng Việt). Ô tuỳ chỉnh / khoá lạ → null (dùng tên đã lưu).
 */
export function systemFieldMessageKey(fieldKey: string): string | null {
  return fieldKey.startsWith("sys:") && SYSTEM_FIELDS.some((f) => f.key === fieldKey) ? fieldKey.slice(4) : null;
}

export type FieldWidth = "full" | "half";

export interface FieldLayoutItem {
  fieldKey: string;
  name: string;
  type: string;
  section: string;
  sortOrder: number;
  icon: string;
  isCustom: boolean;
  width: FieldWidth;
  customFieldId?: string;
  options?: string[];
}
