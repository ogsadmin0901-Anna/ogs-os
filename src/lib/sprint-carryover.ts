// Đóng sprint: việc chưa xong sang SPRINT KẾ TIẾP (owner 2026-11-23: "Completed sprint công việc chưa xong sao không tự qua sprint
// sau" — trước đây luôn về Backlog). Sprint kế = sprint chưa hoàn thành cùng space, bắt đầu từ ngày bắt đầu của sprint đang đóng trở đi,
// sớm nhất trước (cùng ngày → tạo trước). Không có → null (về Backlog). THUẦN.

export interface CarrySprint {
  id: string;
  status: string;
  startDate: Date | null;
  createdAt: Date;
}

const time = (d: Date | null): number => (d ? d.getTime() : Number.POSITIVE_INFINITY);

export function nextSprintFor(current: CarrySprint, sprints: readonly CarrySprint[]): CarrySprint | null {
  const from = current.startDate ? current.startDate.getTime() : current.createdAt.getTime();
  const candidates = sprints
    .filter((s) => s.id !== current.id && s.status !== "COMPLETED")
    .filter((s) => (s.startDate ? s.startDate.getTime() >= from : s.createdAt.getTime() >= current.createdAt.getTime()))
    .sort((a, b) => time(a.startDate) - time(b.startDate) || a.createdAt.getTime() - b.createdAt.getTime());
  return candidates[0] ?? null;
}
