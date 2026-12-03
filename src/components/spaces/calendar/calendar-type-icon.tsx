import { WorkItemTypeIcon } from "@/components/spaces/work-item-type-icon";
import type { CalendarWorkItemType } from "@/lib/time-block-types";

/** Icon loại work item (Story / Task / Bug…) cho dữ liệu lịch (không có id loại). */
export function CalendarTypeIcon({ type, size = 14 }: { type: CalendarWorkItemType | null; size?: number }) {
  return <WorkItemTypeIcon type={type ? { id: type.name, ...type } : null} size={size} />;
}

/** Icon subtask — hình thoi xanh như danh sách subtask ở backlog (xong → xanh lá). */
export function SubtaskIcon({ size = 14, done = false }: { size?: number; done?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden className="shrink-0">
      <rect x="3" y="3" width="10" height="10" rx="2" transform="rotate(45 8 8)" fill={done ? "#22c55e" : "#3b82f6"} />
    </svg>
  );
}

/** Icon cho 1 dòng việc của lịch: subtask → hình thoi, work item → icon loại. */
export function CalendarItemIcon({
  kind,
  type,
  size = 14,
}: {
  kind: "item" | "subtask" | undefined;
  type: CalendarWorkItemType | null;
  size?: number;
}) {
  return kind === "subtask" ? <SubtaskIcon size={size} /> : <CalendarTypeIcon type={type} size={size} />;
}
