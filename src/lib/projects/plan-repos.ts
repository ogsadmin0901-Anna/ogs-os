// Repo (mã nguồn) của từng US trong plan dự án. Chủ hệ thống chốt: repo dùng chung cho mọi space, KHÔNG có repo mặc định theo
// space — Agent PO đề xuất repo cho từng US (work_item.repoKeys), người duyệt plan xem / chọn / sửa trước khi duyệt. Việc giao
// Agent mà chưa chọn repo → cảnh báo "Chưa chọn repo" (Agent Dev sẽ hỏi PO trước khi làm). THUẦN — có test
// (src/lib/projects/plan-repos.test.ts).

import { movesToAgentDev, type PlanTaskLike } from "@/lib/projects/plan-coverage";

/** 1 repo hiện trên dòng việc: key + tên (không lộ lệnh / GitHub cho người không phải ADMIN). */
export interface RepoRef {
  key: string;
  name: string;
}

/** Phần cần của 1 việc để biết có thiếu repo không — khớp ProjectTask. */
export interface RepoTaskLike extends PlanTaskLike {
  repos: readonly unknown[];
}

/**
 * Repo đã chọn của việc theo thứ tự chọn, chỉ repo đang dùng (`options` = repo đang bật). Key trùng / đã tắt / đã xoá bị bỏ — như
 * resolveTaskRepos (src/lib/agent/repo-model.ts): Agent Dev cũng bỏ qua chúng.
 */
export function taskRepoRefs(repoKeys: readonly string[], options: readonly RepoRef[]): RepoRef[] {
  const byKey = new Map(options.map((o) => [o.key, o]));
  return [...new Set(repoKeys)].flatMap((k) => {
    const ref = byKey.get(k);
    return ref ? [{ key: ref.key, name: ref.name }] : [];
  });
}

/**
 * Việc giao Agent, chưa xong, chưa chọn repo nào. `hasRepoCatalog` = có repo đang dùng (Users → Agent AI → Repo); chưa có repo
 * nào thì Agent làm repo mặc định như cũ → không cảnh báo.
 */
export function lacksRepo(task: RepoTaskLike, hasRepoCatalog: boolean): boolean {
  return hasRepoCatalog && movesToAgentDev(task) && task.repos.length === 0;
}

/** Số việc giao Agent chưa chọn repo trong cả plan. */
export function countLackingRepo(groups: readonly { tasks: readonly RepoTaskLike[] }[], hasRepoCatalog: boolean): number {
  if (!hasRepoCatalog) return 0;
  return groups.reduce((sum, g) => sum + g.tasks.filter((t) => lacksRepo(t, true)).length, 0);
}

/** Câu thêm vào hộp Duyệt plan khi còn việc giao Agent chưa chọn repo; "" khi không còn. */
export function lackingRepoNote(count: number): string {
  return count > 0 ? `${count} việc giao Agent chưa chọn repo — Agent Dev sẽ hỏi Agent PO chọn repo trước khi làm.` : "";
}
