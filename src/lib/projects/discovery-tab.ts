// Tab Discovery của trang dự án (EXC-1401, chỉ đọc): các mục Discovery đang gắn dự án (WorkItem.discoveryProjectId). Luật THUẦN.
// Test: src/lib/projects/check-in.test.ts (phần "AC13").

export interface DiscoverySortable {
  /** WorkItem.intake: PROPOSED (Cần quyết định) | NEXT | LATER | ACCEPTED | DECLINED. */
  intake: string;
  /** Ưu tiên PO = Impact × Reach ÷ Effort (null = chưa chấm). */
  priority: number | null;
  /** ISO. */
  createdAt: string;
}

/** "Cần quyết định" lên trước → ưu tiên giảm dần (chưa chấm cuối) → ngày tạo mới nhất trước. */
export function compareDiscoveryRows(a: DiscoverySortable, b: DiscoverySortable): number {
  const pa = a.intake === "PROPOSED" ? 0 : 1;
  const pb = b.intake === "PROPOSED" ? 0 : 1;
  if (pa !== pb) return pa - pb;
  if (a.priority !== b.priority) {
    if (a.priority === null) return 1;
    if (b.priority === null) return -1;
    return b.priority - a.priority;
  }
  return a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0;
}
