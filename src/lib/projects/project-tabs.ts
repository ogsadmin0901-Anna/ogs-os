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

// ---------- Dự án khách (OGS-216 — W26, Mockup V6.3) ----------
// Dự án khách = PRJ cấp từ phụ lục (annex_id / annexes.project_id) HOẶC cấp thẳng từ hợp đồng (contract_id) — Anna chốt 23/12. Bộ 4 tab
// riêng đúng thứ tự; dự án nội bộ / dự án tạo theo cách cũ giữ PROJECT_TABS. Tab "Phụ lục & file" chỉ CEO (phạm vi "all") và Finance —
// người khác không thấy tab, mở link ?tab=annex-files → Tổng quan (trang tính ở máy chủ, không gửi nội dung tab).

export const CLIENT_PROJECT_TABS = ["overview", "services", "tasks", "annex-files"] as const;
export type ClientProjectTab = (typeof CLIENT_PROJECT_TABS)[number];

/** Nguồn cấp PRJ: phụ lục / hợp đồng / null = không phải dự án khách. */
export type ProjectIssuedFrom = "annex" | "contract" | null;

export function projectIssuedFrom(row: { annexId: string | null; contractId: string | null; issuedAnnexId?: string | null }): ProjectIssuedFrom {
  if (row.annexId || row.issuedAnnexId) return "annex";
  if (row.contractId) return "contract";
  return null;
}

/** Người xem (phạm vi xem OGS-174): kind "all" = CEO / Quản trị; groups gồm "finance" = vai Finance. */
type ScopeLike = { kind: "all" } | { kind: "limited"; groups: readonly string[] };

export function clientProjectTabAllowed(tab: ClientProjectTab, scope: ScopeLike | undefined): boolean {
  if (tab !== "annex-files") return true;
  if (!scope) return false;
  return scope.kind === "all" || scope.groups.includes("finance");
}

export function visibleClientProjectTabs(scope: ScopeLike | undefined): ClientProjectTab[] {
  return CLIENT_PROJECT_TABS.filter((t) => clientProjectTabAllowed(t, scope));
}

/** ?tab= → tab của dự án khách. Sai / không được thấy → Tổng quan. */
export function parseClientProjectTab(raw: string | readonly string[] | undefined, visible: readonly ClientProjectTab[]): ClientProjectTab {
  const value = Array.isArray(raw) ? raw[0] : raw;
  return visible.find((t) => t === value) ?? "overview";
}

/** Đường dẫn 1 tab của dự án khách (Tổng quan = không ?tab). */
export function clientProjectTabHref(spaceId: string, projectId: string, tab: ClientProjectTab): string {
  const base = `/spaces/${spaceId}/projects/${projectId}`;
  return tab === "overview" ? base : `${base}?tab=${tab}`;
}
