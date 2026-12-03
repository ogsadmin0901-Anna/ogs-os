import { PROMPT_SECTIONS, type PromptParts } from "./usage-model";

// Tab "Mức dùng" (Users → Agent AI): gom số liệu đã tổng hợp theo bản chạy thành danh sách nhóm theo bot + sắp xếp. THUẦN — có test
// (usage-view.test.ts). Request đếm theo TOKEN (bot), không theo bản chạy → chỉ hiện ở dòng bản chạy khi bot có đúng 1 bản chạy.

export interface UsageBot {
  id: string;
  name: string;
  username: string;
  avatarUrl: string | null;
}

/** 1 nhóm (userId, agentName, role) đã cộng dồn từ agent_usage_run trong kỳ. */
export interface UsageRunGroup {
  userId: string;
  agentName: string;
  role: string;
  runs: number;
  errors: number;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  /** ISO — lượt chạy gần nhất. */
  lastAt: string | null;
  /** Số task khác nhau có lượt chạy của bản chạy này. */
  tasks: number;
}

export interface UsageBotFacts {
  /** Request trong kỳ (cộng mọi token của bot). */
  requests: number;
  /** Số task khác nhau có lượt chạy của bot (mọi bản chạy). */
  tasks: number;
  /** ISO — lần token được dùng gần nhất (agent_token.lastUsedAt). */
  lastUsedAt: string | null;
}

export interface UsageRow {
  /** Khoá dòng: userId (dòng bot) hoặc userId/agentName. */
  key: string;
  userId: string;
  /** null = dòng tổng của bot (hoặc bot chưa có lượt chạy nào). */
  agentName: string | null;
  role: string | null;
  /** null = không chia được theo bản chạy (bot nhiều bản chạy — xem dòng tổng). */
  requests: number | null;
  tasks: number;
  runs: number;
  errors: number;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  lastAt: string | null;
}

export interface UsageGroup {
  bot: UsageBot;
  /** Dòng tổng của bot. Bot 1 bản chạy: chỉ hiện dòng bản chạy (instances[0]) — UI tự gộp. */
  total: UsageRow;
  instances: UsageRow[];
}

export interface UsageTotals {
  requests: number;
  runs: number;
  errors: number;
  tokens: number;
  costUsd: number;
}

const laterIso = (a: string | null, b: string | null): string | null => (!a ? b : !b ? a : a > b ? a : b);

/** Gộp các nhóm cùng (userId, agentName) khác vai (bản chạy đổi vai giữa kỳ): cộng số, vai = vai của lượt mới nhất. */
function mergeInstances(groups: readonly UsageRunGroup[]): UsageRunGroup[] {
  const byKey = new Map<string, UsageRunGroup>();
  for (const g of groups) {
    const key = `${g.userId}/${g.agentName}`;
    const prev = byKey.get(key);
    if (!prev) {
      byKey.set(key, { ...g });
      continue;
    }
    const newer = (g.lastAt ?? "") > (prev.lastAt ?? "");
    byKey.set(key, {
      ...prev,
      role: newer ? g.role : prev.role,
      runs: prev.runs + g.runs,
      errors: prev.errors + g.errors,
      inputTokens: prev.inputTokens + g.inputTokens,
      outputTokens: prev.outputTokens + g.outputTokens,
      costUsd: prev.costUsd + g.costUsd,
      lastAt: laterIso(prev.lastAt, g.lastAt),
      // Cùng 1 task có thể có lượt ở cả 2 vai → lấy số lớn hơn (không đếm trùng; số đúng ở dòng tổng của bot).
      tasks: Math.max(prev.tasks, g.tasks),
    });
  }
  return [...byKey.values()];
}

/**
 * Danh sách nhóm theo bot: bot có lượt chạy hoặc có request trong kỳ. Dòng tổng = cộng các bản chạy + request / task của bot.
 */
export function buildUsageGroups(
  bots: readonly UsageBot[],
  runGroups: readonly UsageRunGroup[],
  facts: ReadonlyMap<string, UsageBotFacts>,
): UsageGroup[] {
  const instances = mergeInstances(runGroups);
  const out: UsageGroup[] = [];
  for (const bot of bots) {
    const mine = instances.filter((g) => g.userId === bot.id);
    const f = facts.get(bot.id) ?? { requests: 0, tasks: 0, lastUsedAt: null };
    if (mine.length === 0 && f.requests === 0) continue;
    const rows: UsageRow[] = mine.map((g) => ({
      key: `${bot.id}/${g.agentName}`,
      userId: bot.id,
      agentName: g.agentName,
      role: g.role,
      requests: mine.length === 1 ? f.requests : null,
      tasks: g.tasks,
      runs: g.runs,
      errors: g.errors,
      inputTokens: g.inputTokens,
      outputTokens: g.outputTokens,
      costUsd: g.costUsd,
      lastAt: laterIso(g.lastAt, mine.length === 1 ? f.lastUsedAt : null),
    }));
    const sum = (pick: (r: UsageRow) => number) => rows.reduce((acc, r) => acc + pick(r), 0);
    const roles = [...new Set(rows.map((r) => r.role))];
    out.push({
      bot,
      total: {
        key: bot.id,
        userId: bot.id,
        agentName: null,
        role: roles.length === 1 ? roles[0] : null,
        requests: f.requests,
        tasks: f.tasks,
        runs: sum((r) => r.runs),
        errors: sum((r) => r.errors),
        inputTokens: sum((r) => r.inputTokens),
        outputTokens: sum((r) => r.outputTokens),
        costUsd: sum((r) => r.costUsd),
        lastAt: rows.reduce<string | null>((acc, r) => laterIso(acc, r.lastAt), f.lastUsedAt),
      },
      instances: rows,
    });
  }
  return out;
}

export function usageTotals(groups: readonly UsageGroup[]): UsageTotals {
  return groups.reduce<UsageTotals>(
    (acc, g) => ({
      requests: acc.requests + (g.total.requests ?? 0),
      runs: acc.runs + g.total.runs,
      errors: acc.errors + g.total.errors,
      tokens: acc.tokens + g.total.inputTokens + g.total.outputTokens,
      costUsd: acc.costUsd + g.total.costUsd,
    }),
    { requests: 0, runs: 0, errors: 0, tokens: 0, costUsd: 0 },
  );
}

export const USAGE_SORT_KEYS = ["name", "role", "requests", "tasks", "runs", "input", "output", "tokens", "cost", "lastAt"] as const;
export type UsageSortKey = (typeof USAGE_SORT_KEYS)[number];
export interface UsageSort {
  key: UsageSortKey;
  dir: "asc" | "desc";
}
/** Mặc định: token (vào + ra) giảm dần. */
export const DEFAULT_USAGE_SORT: UsageSort = { key: "tokens", dir: "desc" };

function sortValue(row: UsageRow, name: string, key: UsageSortKey): number | string {
  switch (key) {
    case "name":
      return `${name}\u0000${row.agentName ?? ""}`.toLocaleLowerCase("vi");
    case "role":
      return row.role ?? "";
    case "requests":
      return row.requests ?? -1;
    case "tasks":
      return row.tasks;
    case "runs":
      return row.runs;
    case "input":
      return row.inputTokens;
    case "output":
      return row.outputTokens;
    case "tokens":
      return row.inputTokens + row.outputTokens;
    case "cost":
      return row.costUsd;
    case "lastAt":
      return row.lastAt ?? "";
  }
}

function compare(a: number | string, b: number | string, dir: UsageSort["dir"]): number {
  const c = typeof a === "number" && typeof b === "number" ? a - b : String(a).localeCompare(String(b), "vi");
  return dir === "asc" ? c : -c;
}

/** Sắp nhóm theo dòng tổng của bot, bản chạy trong nhóm theo cùng cột. Không đổi mảng gốc. */
export function sortUsageGroups(groups: readonly UsageGroup[], sort: UsageSort): UsageGroup[] {
  const byRow = (name: string) => (a: UsageRow, b: UsageRow) => compare(sortValue(a, name, sort.key), sortValue(b, name, sort.key), sort.dir);
  return [...groups]
    .map((g) => ({ ...g, instances: [...g.instances].sort(byRow(g.bot.name)) }))
    .sort((a, b) => compare(sortValue(a.total, a.bot.name, sort.key), sortValue(b.total, b.bot.name, sort.key), sort.dir));
}

/** Bấm cùng cột → đảo chiều; cột khác → chữ tăng dần, số giảm dần (thứ hay xem nhất). */
export function nextUsageSort(current: UsageSort, key: UsageSortKey): UsageSort {
  if (current.key === key) return { key, dir: current.dir === "asc" ? "desc" : "asc" };
  return { key, dir: key === "name" || key === "role" ? "asc" : "desc" };
}

// ---------- Panel 1 dòng: theo ngày + việc tốn nhiều token nhất ----------

/** 1 lượt chạy (chỉ các cột panel cần). `day` = ngày giờ VN "YYYY-MM-DD" (usage-model.vnDayKey). */
export interface UsageRunLite {
  day: string;
  taskCode: string | null;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  ok: boolean;
}

export interface UsageDay {
  day: string;
  /** null = không chia được theo bản chạy (panel của 1 bản chạy khi bot nhiều bản chạy). */
  requests: number | null;
  runs: number;
  errors: number;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
}

/** Mỗi ngày trong kỳ 1 dòng (ngày không có gì vẫn có dòng số 0), cũ → mới. */
export function buildUsageDays(days: readonly string[], runs: readonly UsageRunLite[], requestsByDay: ReadonlyMap<string, number> | null): UsageDay[] {
  return days.map((day) => {
    const mine = runs.filter((r) => r.day === day);
    return {
      day,
      requests: requestsByDay ? (requestsByDay.get(day) ?? 0) : null,
      runs: mine.length,
      errors: mine.filter((r) => !r.ok).length,
      inputTokens: mine.reduce((a, r) => a + r.inputTokens, 0),
      outputTokens: mine.reduce((a, r) => a + r.outputTokens, 0),
      costUsd: mine.reduce((a, r) => a + r.costUsd, 0),
    };
  });
}

export interface UsageTaskTotal {
  taskCode: string;
  runs: number;
  tokens: number;
  costUsd: number;
}

/** `limit` việc tốn nhiều token (vào + ra) nhất; lượt không gắn task bỏ qua. Bằng token → nhiều lượt hơn trước, rồi theo mã. */
export function topUsageTasks(runs: readonly UsageRunLite[], limit = 10): UsageTaskTotal[] {
  const byCode = new Map<string, UsageTaskTotal>();
  for (const r of runs) {
    if (!r.taskCode) continue;
    const prev = byCode.get(r.taskCode) ?? { taskCode: r.taskCode, runs: 0, tokens: 0, costUsd: 0 };
    byCode.set(r.taskCode, {
      taskCode: r.taskCode,
      runs: prev.runs + 1,
      tokens: prev.tokens + r.inputTokens + r.outputTokens,
      costUsd: prev.costUsd + r.costUsd,
    });
  }
  return [...byCode.values()]
    .sort((a, b) => b.tokens - a.tokens || b.runs - a.runs || a.taskCode.localeCompare(b.taskCode))
    .slice(0, limit);
}

// ---------- Panel 1 dòng: ngữ cảnh đầu vào theo bước ----------

export interface UsageStepContext {
  step: string;
  /** Số lượt có số đo (bộ chạy gửi promptParts). */
  runs: number;
  /** Trung bình ký tự từng phần / lượt (làm tròn). */
  avg: PromptParts;
  /** Tổng trung bình / lượt. */
  avgTotal: number;
}

/** Mỗi bước 1 dòng: trung bình ký tự từng phần ngữ cảnh / lượt, chỉ tính lượt có số đo; bước nặng nhất trước. */
export function buildStepContext(runs: readonly { step: string; promptParts: PromptParts | null }[]): UsageStepContext[] {
  const byStep = new Map<string, PromptParts[]>();
  for (const r of runs) {
    if (r.promptParts) byStep.set(r.step, [...(byStep.get(r.step) ?? []), r.promptParts]);
  }
  return [...byStep.entries()]
    .map(([step, list]) => {
      const avg = Object.fromEntries(
        PROMPT_SECTIONS.map((k) => [k, Math.round(list.reduce((acc, p) => acc + p[k], 0) / list.length)]),
      ) as PromptParts;
      return { step, runs: list.length, avg, avgTotal: PROMPT_SECTIONS.reduce((acc, k) => acc + avg[k], 0) };
    })
    .sort((a, b) => b.avgTotal - a.avgTotal || b.runs - a.runs || a.step.localeCompare(b.step));
}
