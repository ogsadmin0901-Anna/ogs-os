// Tab của trang 1 dự án (EXC-1401): ?tab=overview|progress (Tiến độ — OGS-66)|checkins|learnings|discovery|chat|memory|files (chat: nhóm chat của dự án — EXC-1561;
// files: link Google Sheet của dự án — EXC-2061) — thiếu / sai → Tổng quan. File thuần (server page +
// client view dùng chung).

export const PROJECT_TABS = ["overview", "progress", "checkins", "learnings", "discovery", "chat", "memory", "files"] as const;
export type ProjectTab = (typeof PROJECT_TABS)[number];

export function isProjectTab(value: unknown): value is ProjectTab {
  return typeof value === "string" && (PROJECT_TABS as readonly string[]).includes(value);
}

/** Giá trị ?tab= của URL (chuỗi hoặc mảng) → tab; sai → "overview". */
export function parseProjectTab(raw: string | readonly string[] | undefined): ProjectTab {
  const value = Array.isArray(raw) ? raw[0] : raw;
  return isProjectTab(value) ? value : "overview";
}
