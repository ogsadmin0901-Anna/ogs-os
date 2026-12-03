// Ô chọn sprint để GÁN việc vào sprint (Timeline space + Timeline dự án — owner 2026-11-18): chỉ sprint chưa hoàn thành (đang chạy +
// sắp tới), xếp theo ngày bắt đầu (chưa có ngày cuối). Việc đang ở sprint đã hoàn thành → vẫn có sprint đó để thấy giá trị đang chọn.
// THUẦN (test: sprint-options.test.ts). Bộ lọc theo sprint KHÔNG dùng hàm này (vẫn cần sprint cũ).

type DateLike = Date | string | null | undefined;

interface SprintLike {
  id: string;
  status: string;
  startDate: DateLike;
}

const COMPLETED = "COMPLETED";

const startTime = (value: DateLike): number => {
  if (!value) return Number.POSITIVE_INFINITY;
  const t = (typeof value === "string" ? new Date(value) : value).getTime();
  return Number.isNaN(t) ? Number.POSITIVE_INFINITY : t;
};

/** Sprint chọn được cho 1 việc đang ở `currentSprintId` (null = chưa vào sprint). Không sửa mảng gốc. */
export function pickableSprints<T extends SprintLike>(sprints: readonly T[], currentSprintId: string | null | undefined): T[] {
  return sprints
    .map((sprint, index) => ({ sprint, index, start: startTime(sprint.startDate) }))
    .filter(({ sprint }) => sprint.status !== COMPLETED || sprint.id === currentSprintId)
    .sort((a, b) => (a.start === b.start ? a.index - b.index : a.start < b.start ? -1 : 1))
    .map(({ sprint }) => sprint);
}
