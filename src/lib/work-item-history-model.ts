// OGS-279: nhật ký thay đổi của việc (mục Hoạt động → Lịch sử ở chi tiết việc) — tên trường và giá trị hiện theo ngôn ngữ của tài khoản,
// không hiện tên cột dữ liệu ("assigneeId", "description"…). THUẦN — test: work-item-history-model.test.ts.
// Bảng dưới: tên trường ghi trong TaskActivity.field → khoá chữ trong components.spaces.workItemHistory.field (messages/*.json).
// Trường lạ (chưa có trong bảng) → trả null, màn hình hiện nguyên tên đã lưu.

import { RISK_FLAG_FIELD, RISK_NOTE_FIELD } from "@/lib/work-item-risk-model";

const FIELD_KEYS: Readonly<Record<string, string>> = {
  // Trường thường (src/actions/work-items.ts → TRACKED_FIELDS + các dòng ghi riêng)
  status: "status",
  priority: "priority",
  title: "title",
  description: "description",
  assigneeId: "assignee",
  reporterId: "reporter",
  managerId: "manager",
  parentId: "parent",
  parent: "parent",
  epicId: "epic",
  epic: "epic",
  sprintId: "sprint",
  estimate: "estimate",
  deadline: "deadline",
  deadlineAt: "deadlineAt",
  deliveryDate: "deliveryDate",
  points: "points",
  goal: "goal",
  team: "team",
  teamId: "team",
  stageId: "stage",
  handoverProjectId: "handoverProject",
  // Cờ rủi ro + mô tả rủi ro (lib/work-item-risk-model.ts)
  [RISK_FLAG_FIELD]: "riskFlag",
  [RISK_NOTE_FIELD]: "riskNote",
  // Khám phá (Discovery)
  intake: "intake",
  intakeNote: "intakeNote",
  discoveryProject: "discoveryProject",
  adoptEpic: "adoptEpic",
  // Agent / dây chuyền AI
  aiState: "aiState",
  aiStep: "aiStep",
  runUiux: "runUiux",
  runTester: "runTester",
  workflow: "workflow",
  agentGuide: "agentGuide",
  demoVideo: "demoVideo",
  agentStartAt: "agentStartAt",
  planState: "planState",
  repoKeys: "repoKeys",
  release: "release",
  viaClaude: "viaClaude",
  // OGS-348 — "Nguồn tạo" ghi lúc tạo việc qua kết nối AI (lib/mcp/created-via.ts): Claude / ChatGPT / Kết nối AI.
  createdVia: "createdVia",
  // OGS-311 — "Đang chờ" (lib/work-waiting-model.ts WAITING_HISTORY_FIELDS): giá trị đã là chữ dễ đọc (tên người, dd/MM/yyyy).
  waitingFor: "waitingFor",
  waitingWhat: "waitingWhat",
  waitingFollowUpDate: "waitingFollowUpDate",
  // OGS-375 — người được giao chưa ở space được tự thêm làm Thành viên space khi tạo việc (giá trị = tên người).
  spaceJoin: "spaceJoin",
};

/** Khoá chữ (tương đối trong namespace workItemHistory) của tên trường; null = trường lạ → hiện nguyên tên đã lưu. */
export function historyFieldKey(field: string): string | null {
  return Object.prototype.hasOwnProperty.call(FIELD_KEYS, field) ? `field.${FIELD_KEYS[field]}` : null;
}

/** Loại giá trị để màn hình đổi sang chữ dễ đọc: trạng thái / độ ưu tiên (mã → chữ), người (mã người → tên), nhóm việc (mã → tên). */
export type HistoryValueKind = "status" | "priority" | "person" | "epic" | "plain";

export function historyValueKind(field: string): HistoryValueKind {
  if (field === "status") return "status";
  if (field === "priority") return "priority";
  if (field === "assigneeId" || field === "reporterId" || field === "managerId") return "person";
  if (field === "parentId" || field === "epicId") return "epic";
  return "plain";
}

/** Giá trị lịch sử dễ đọc: tra được (tên người, tên nhóm việc, chữ trạng thái) thì dùng, không thì giữ nguyên giá trị đã lưu. */
export function historyDisplayValue(
  field: string,
  value: string,
  lookup: { status: (v: string) => string | null; priority: (v: string) => string | null; person: (id: string) => string | null; epic: (id: string) => string | null },
): string {
  const kind = historyValueKind(field);
  if (kind === "plain") return value;
  return lookup[kind](value) ?? value;
}
