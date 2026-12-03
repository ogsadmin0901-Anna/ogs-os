// Chia việc của tab Backlog (space Scrum) thành các mục: mỗi sprint chưa hoàn thành (đang chạy + sắp tới, theo thứ tự getSprints)
// rồi mục Backlog (việc chưa vào sprint). Việc trong mỗi mục giữ đúng thứ tự đầu vào (getWorkItems: backlogOrder). Việc nằm trong
// sprint đã hoàn thành không thuộc mục nào. Dùng chung cho Web (components/spaces/space-backlog.tsx) và API app
// (lib/mobile/spaces.ts — EXC-1466) để 2 bên luôn khớp. THUẦN (không import db) — test: backlog-sections.test.ts.

/** Sprint còn hiện ở Backlog = chưa hoàn thành (ACTIVE / PLANNING). */
export function isOpenSprint(sprint: { status: string }): boolean {
  return sprint.status !== "COMPLETED";
}

/** Các sprint vẽ thành mục ở Backlog, giữ thứ tự đầu vào. */
export function openSprints<S extends { status: string }>(sprints: readonly S[]): S[] {
  return sprints.filter(isOpenSprint);
}

/** Epic là khung chứa — không hiện thành dòng ở Backlog (khớp getWorkItems({ excludeEpics }): đúng tên "Epic"). */
export function isEpicItem(item: { workItemType?: { name: string } | null }): boolean {
  return item.workItemType?.name === "Epic";
}

export interface BacklogSection<S, I> {
  /** null = mục Backlog (việc chưa vào sprint). */
  sprint: S | null;
  items: I[];
}

/** Các mục của Backlog: sprint chưa hoàn thành (thứ tự đầu vào) rồi Backlog. Bỏ Epic. */
export function buildBacklogSections<
  S extends { id: string; status: string },
  I extends { sprintId: string | null; workItemType?: { name: string } | null },
>(sprints: readonly S[], items: readonly I[]): BacklogSection<S, I>[] {
  const rows = items.filter((item) => !isEpicItem(item));
  return [
    ...openSprints(sprints).map((sprint) => ({ sprint, items: rows.filter((item) => item.sprintId === sprint.id) })),
    { sprint: null, items: rows.filter((item) => !item.sprintId) },
  ];
}
