// Nhóm "Agent" trong ô chọn người (owner 2026-11-09, Brief 1 §3.1): ô chọn PIC dự án và ô người làm (assignee) của work item /
// subtask / epic hiện bot AI ở nhóm "Agent" riêng, DƯỚI người thật. Ô chọn người khác (người tạo, người mang lead…) chỉ người
// thật → humansOnly. Server đánh dấu `isAgent` (src/lib/system-users-server.ts withAgentsLast). Thuần — dùng được ở client.

/**
 * Mã space DUY NHẤT được chọn Agent ở ô Người làm / Người phối hợp (OGS-145 — "OGS AI OS"). Space khác (Clients / CRM, space nhân viên…)
 * không có Agent để chọn; Agent đã gán từ trước vẫn hiện và gỡ được (không sửa dữ liệu cũ). Thêm space → sửa hằng số này (hoặc làm cài
 * đặt theo space ở việc sau). Kiểm ở server: src/lib/system-users-server.ts (withAgentsForSpace, assertNoNewAgents).
 */
export const AGENT_SPACE_KEY = "OGS";

/** Space (theo mã) có được chọn Agent không. */
export function spaceAllowsAgents(spaceKey: string | null | undefined): boolean {
  return (spaceKey ?? "").trim().toUpperCase() === AGENT_SPACE_KEY;
}

/** Danh sách chọn người theo space: space cho chọn Agent → giữ nguyên; không → bỏ bot (isAgent). Không sửa mảng gốc. */
export function agentsForSpace<T extends MaybeAgent>(people: readonly T[], allowAgents: boolean): T[] {
  return allowAgents ? [...people] : humansOnly(people);
}

/** Id Agent MỚI trong `next` (chưa có trong `current`) — space không cho Agent thì chặn; Agent đã gán từ trước vẫn giữ được. */
export function newAgentIds(next: readonly string[], current: readonly string[], agentIds: ReadonlySet<string>): string[] {
  const kept = new Set(current);
  return [...new Set(next)].filter((id) => agentIds.has(id) && !kept.has(id));
}

/** Tiêu đề nhóm bot trong ô chọn. */
export const AGENT_GROUP = "Agent";

/** Kiểu dòng tiêu đề nhóm (CustomSelect + dropdown tự dựng — AgentGroupHeader trong src/components/ui/person-option.tsx). */
export const OPTION_GROUP_HEADER_CLASS = "px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500";
/** Thêm khi nhóm đứng sau các lựa chọn khác: vạch ngăn. */
export const OPTION_GROUP_DIVIDER_CLASS = "mt-1 border-t border-slate-100";

export interface MaybeAgent {
  /** Bot AI (có token agent còn hiệu lực). */
  isAgent?: boolean;
}

/** Chỉ người thật (bỏ bot) — ô chọn người không phải người làm / PIC. Giữ thứ tự, không sửa mảng gốc. */
export function humansOnly<T extends MaybeAgent>(people: readonly T[]): T[] {
  return people.filter((person) => !person.isAgent);
}

/** Tách người thật / bot, giữ thứ tự trong từng nhóm. */
export function splitAgents<T extends MaybeAgent>(people: readonly T[]): { humans: T[]; agents: T[] } {
  return { humans: people.filter((person) => !person.isAgent), agents: people.filter((person) => Boolean(person.isAgent)) };
}

/** Người thật trước, bot sau (người chèn thêm cuối danh sách — người đang chọn, ADMIN không là thành viên — vẫn trước bot). */
export function agentsLast<T extends MaybeAgent>(people: readonly T[]): T[] {
  const { humans, agents } = splitAgents(people);
  return [...humans, ...agents];
}

/** Dropdown tự dựng: người thứ `index` (danh sách đã agentsLast) là bot đầu tiên → vẽ tiêu đề nhóm "Agent" ngay trước. */
export function isFirstAgent(people: readonly MaybeAgent[], index: number): boolean {
  return Boolean(people[index]?.isAgent) && !people[index - 1]?.isAgent;
}

/** Lựa chọn ô chọn người làm / PIC: bot xếp cuối, mang `group: "Agent"` (CustomSelect vẽ tiêu đề nhóm). */
export function withAgentGroup<T extends MaybeAgent, O extends object>(people: readonly T[], toOption: (person: T) => O): (O & { group?: string })[] {
  return agentsLast(people).map((person) => (person.isAgent ? { ...toOption(person), group: AGENT_GROUP } : toOption(person)));
}

/** Đánh dấu bot cho danh sách người không kèm cờ (vd người lọc gom từ việc) theo danh sách thành viên đã đánh dấu. */
export function withAgentFlags<T extends { id: string }>(
  people: readonly T[],
  marked: readonly ({ id: string } & MaybeAgent)[],
): (T & { isAgent: boolean })[] {
  const agentIds = new Set(marked.filter((person) => person.isAgent).map((person) => person.id));
  return people.map((person) => ({ ...person, isAgent: agentIds.has(person.id) }));
}

/** 1 đoạn lựa chọn liền nhau cùng nhóm; `index` = vị trí trong danh sách gốc (id option / điều hướng bàn phím). */
export interface OptionRun<T> {
  group: string | undefined;
  items: { item: T; index: number }[];
}

/** Chia danh sách lựa chọn (đã lọc) thành các đoạn liền nhau cùng `group` — nhóm không còn lựa chọn thì không có đoạn. */
export function groupRuns<T extends { group?: string }>(items: readonly T[]): OptionRun<T>[] {
  // Mảng cục bộ dựng mới (O(n) — CustomSelect có thể vài nghìn lựa chọn, gọi mỗi lần render); không đụng mảng gốc.
  const runs: OptionRun<T>[] = [];
  items.forEach((item, index) => {
    const last = runs[runs.length - 1];
    if (last && last.group === item.group) last.items.push({ item, index });
    else runs.push({ group: item.group, items: [{ item, index }] });
  });
  return runs;
}
