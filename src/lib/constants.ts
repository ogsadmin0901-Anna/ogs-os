// Status
export const BUG_STATUS_DOT: Record<string, string> = {
  NEW: "bg-blue-500",
  IN_PROGRESS: "bg-amber-500",
  RESOLVED: "bg-green-500",
};
export const BUG_STATUS_BADGE: Record<string, string> = {
  NEW: "bg-blue-50 text-blue-700",
  IN_PROGRESS: "bg-amber-50 text-amber-700",
  RESOLVED: "bg-green-50 text-green-700",
};

// Severity
export const SEVERITY_DOT: Record<string, string> = {
  CRITICAL: "bg-red-500",
  MAJOR: "bg-orange-500",
  MINOR: "bg-slate-400",
};
export const SEVERITY_BADGE: Record<string, string> = {
  CRITICAL: "bg-red-50 text-red-700",
  MAJOR: "bg-orange-50 text-orange-700",
  MINOR: "bg-slate-100 text-slate-600",
};

// Environment
export const ENV_DOT: Record<string, string> = {
  PRODUCTION: "bg-red-500",
  BETA: "bg-amber-500",
};
export const ENV_BADGE: Record<string, string> = {
  PRODUCTION: "bg-red-50 text-red-700",
  BETA: "bg-amber-50 text-amber-700",
};

// Test Case Status
export const TC_STATUS_DOT: Record<string, string> = {
  PENDING: "bg-amber-500",
  ROLLBACK: "bg-red-500",
  DONE: "bg-green-500",
};
export const TC_STATUS_BADGE: Record<string, string> = {
  PENDING: "bg-amber-50 text-amber-700",
  ROLLBACK: "bg-red-50 text-red-700",
  DONE: "bg-green-50 text-green-700",
};

// Test Result
export const RESULT_DOT: Record<string, string> = {
  PASS: "bg-green-500",
  FAIL: "bg-red-500",
  NOT_TESTED: "bg-slate-400",
};
export const RESULT_BADGE: Record<string, string> = {
  PASS: "bg-green-50 text-green-700",
  FAIL: "bg-red-50 text-red-700",
  NOT_TESTED: "bg-slate-100 text-slate-600",
};

// Goal — trạng thái/nhãn/màu nằm ở src/lib/goal-status.ts

// Epic Status
export const EPIC_STATUS_BADGE: Record<string, string> = {
  TODO: "bg-slate-100 text-slate-600 border-slate-200",
  IN_PROGRESS: "bg-blue-50 text-blue-700 border-blue-200",
  DONE: "bg-green-50 text-green-700 border-green-200",
  CANCELLED: "bg-red-50 text-red-700 border-red-200",
};

// Story/Subtask Status
export const WORK_ITEM_STATUS_BADGE: Record<string, string> = {
  TODO: "bg-slate-100 text-slate-600 border-slate-200",
  IN_PROGRESS: "bg-blue-50 text-blue-700 border-blue-200",
  IN_REVIEW: "bg-violet-50 text-violet-700 border-violet-200",
  DONE: "bg-green-50 text-green-700 border-green-200",
  BLOCKED: "bg-red-50 text-red-700 border-red-200",
  CANCELLED: "bg-slate-50 text-slate-500 border-slate-200 line-through",
};

// Sprint Status
export const SPRINT_STATUS_BADGE: Record<string, string> = {
  PLANNING: "bg-slate-100 text-slate-600 border-slate-200",
  ACTIVE: "bg-blue-50 text-blue-700 border-blue-200",
  COMPLETED: "bg-green-50 text-green-700 border-green-200",
};

// Priority
export const PRIORITY_BADGE: Record<string, string> = {
  CRITICAL: "bg-red-600 text-white border-red-600",
  HIGH: "bg-red-50 text-red-700 border-red-200",
  MEDIUM: "bg-amber-50 text-amber-700 border-amber-200",
  LOW: "bg-slate-100 text-slate-500 border-slate-200",
};

export const PRIORITY_DOT: Record<string, string> = {
  HIGH: "bg-red-500",
  MEDIUM: "bg-amber-500",
  LOW: "bg-slate-400",
};

// Roles
export const ROLE_COLOR: Record<string, string> = {
  ADMIN: "bg-violet-100 text-violet-700",
  QA: "bg-blue-100 text-blue-700",
  DEV: "bg-green-100 text-green-700",
};
