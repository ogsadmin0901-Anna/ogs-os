import type { CalendarTask } from "@/lib/time-block-types";

// Gom danh sách việc của lịch theo việc cha: subtask cùng cha → 1 nhóm (dòng cha là tiêu đề, không kéo được),
// work item không có subtask trong danh sách → 1 dòng riêng. Giữ thứ tự server (nhóm đứng ở vị trí subtask đầu tiên).

export type CalendarTaskParent = NonNullable<CalendarTask["parent"]>;

export type CalendarTaskGroup =
  | { kind: "task"; task: CalendarTask }
  | { kind: "parent"; parent: CalendarTaskParent; subtasks: CalendarTask[] };

export function groupCalendarTasks(tasks: readonly CalendarTask[]): CalendarTaskGroup[] {
  const subtasksByParent = new Map<string, CalendarTask[]>();
  for (const task of tasks) {
    if (task.kind !== "subtask" || !task.parent) continue;
    subtasksByParent.set(task.parent.id, [...(subtasksByParent.get(task.parent.id) ?? []), task]);
  }
  const placed = new Set<string>();
  return tasks.flatMap((task): CalendarTaskGroup[] => {
    if (task.kind === "subtask" && task.parent) {
      if (placed.has(task.parent.id)) return [];
      placed.add(task.parent.id);
      return [{ kind: "parent", parent: task.parent, subtasks: subtasksByParent.get(task.parent.id) ?? [task] }];
    }
    // Việc cha đã có nhóm subtask → đại diện bằng dòng tiêu đề của nhóm, không lặp thành dòng riêng.
    return subtasksByParent.has(task.id) ? [] : [{ kind: "task", task }];
  });
}

/** Thứ tự phẳng của các dòng chọn được (subtask trong nhóm + việc lẻ) — cho điều hướng bàn phím. */
export function selectableTasks(groups: readonly CalendarTaskGroup[]): CalendarTask[] {
  return groups.flatMap((group) => (group.kind === "task" ? [group.task] : group.subtasks));
}

/** "APP-241 Tên việc cha". */
export function parentLabel(parent: CalendarTaskParent): string {
  return [parent.key, parent.title].filter(Boolean).join(" ");
}
