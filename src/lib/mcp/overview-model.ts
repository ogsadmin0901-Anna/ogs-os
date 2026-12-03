// Công cụ "nhìn tổng quan" của connector MCP (docs/MCP.md, đợt 4 — 2026-11-28): tiến độ tuần, dự án, mục tiêu.
// File THUẦN (không db / next) — khai công cụ + gọt dữ liệu, có test (overview-model.test.ts). Xử lý: tools-overview.ts.
// Chỉ ĐỌC; riêng create_task / update_task thêm ô `project` (Epic trong dự án) khai ở tool-defs.ts.

import type { ToolDef } from "@/lib/mcp/tool-defs";
import type { WeekBrief } from "@/lib/agent/week";
import type { GoalListNode } from "@/lib/goal-types";
import { GOAL_STATUS_META, GOAL_STATUSES, isClosedGoalStatus, type GoalStatus } from "@/lib/goal-status";

const READ = { readOnlyHint: true, destructiveHint: false, openWorldHint: false } as const;
const str = (description: string) => ({ type: "string", description });
const obj = (properties: Record<string, unknown>, required: string[] = []): ToolDef["inputSchema"] => ({
  type: "object",
  properties,
  ...(required.length > 0 && { required }),
  additionalProperties: false,
});

/** Số mục tiêu tối đa trả về 1 lần. */
export const GOALS_MAX = 60;
/** Số dự án tối đa trả về 1 lần. */
export const PROJECTS_MAX = 50;

export const OVERVIEW_TOOL_DEFS: readonly ToolDef[] = [
  {
    name: "week_progress",
    title: "Tiến độ tuần",
    description:
      "Tiến độ tuần này, đúng số màn Calendar → Toàn đội / Theo sản phẩm: từng người (% đã xong, so nhịp, On track / Rủi ro / Off track, " +
      "số việc, xong, quá hạn) và từng sản phẩm (% tiến độ, việc, xong, quá hạn, goal sprint). Dùng khi hỏi \"tuần này team / " +
      "sản phẩm X tới đâu\", \"ai đang trễ\", \"tôi tuần này thế nào\". Lọc product (tên sản phẩm) hoặc person (username). Chỉ gồm phần " +
      "người dùng xem được.",
    inputSchema: obj({
      product: str("Tên sản phẩm cần xem (chứa chữ này), bỏ trống = mọi sản phẩm"),
      person: str("Username 1 người (xem list_members), bỏ trống = cả đội"),
    }),
    annotations: READ,
  },
  {
    name: "list_projects",
    title: "Danh sách dự án",
    description:
      "Các dự án (tab Dự án của space) người dùng xem được, mới nhất trước: tên, space, sản phẩm, PIC, ngày, số Epic, trạng thái plan, link. " +
      "Lọc space, q (chữ trong tên), mine = chỉ dự án tôi là PIC hoặc tham gia. Chi tiết Epic / việc / chỉ tiêu: get_project; tình hình: get_context.",
    inputSchema: obj({
      space: str("Mã space, vd EXC"),
      q: str("Chữ trong tên dự án"),
      mine: { type: "boolean", description: "Chỉ dự án tôi là PIC hoặc người tham gia" },
    }),
    annotations: READ,
  },
  {
    name: "get_project",
    title: "Chi tiết dự án",
    description:
      "1 dự án theo tên hoặc id: mục tiêu, ngày, sản phẩm, PIC, trạng thái plan, chỉ tiêu (mục tiêu / thực tế) và các Epic theo thứ tự " +
      "(mã, tiêu đề, trạng thái) kèm US / Task con (mã, trạng thái, người làm, sprint). Muốn tạo việc trong dự án: create_task với parent = " +
      "mã Epic lấy ở đây; tạo Epic mới cho dự án: create_task với project.",
    inputSchema: obj({ project: str("Tên dự án (hoặc id)") }, ["project"]),
    annotations: READ,
  },
  {
    name: "list_goals",
    title: "Mục tiêu (Goals)",
    description:
      "Mục tiêu của công ty (trang Goals) người dùng xem được: tiêu đề, trạng thái, điểm 0–10, PIC, sản phẩm, ngày, lần cập nhật gần nhất, " +
      "goal cha, và các Key Result (trạng thái, điểm, số đạt / mục tiêu, PIC). Mặc định bỏ goal đã xong / huỷ (include_closed = có). Lọc " +
      "q (chữ trong tiêu đề), product (tên sản phẩm), status.",
    inputSchema: obj({
      q: str("Chữ trong tiêu đề goal / KR"),
      product: str("Tên sản phẩm"),
      status: { type: "string", enum: GOAL_STATUSES, description: "Trạng thái goal" },
      include_closed: { type: "boolean", description: "Kèm goal đã xong / huỷ" },
    }),
    annotations: READ,
  },
];

// ---------- Chữ ----------

/** So chữ không phân biệt hoa thường, bỏ dấu tiếng Việt (gõ "thai nguyen" vẫn ra "Thái Nguyên"). */
export function fold(text: string): string {
  return text.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D").toLowerCase().trim();
}

export const includesFolded = (text: string | null | undefined, q: string): boolean => fold(text ?? "").includes(fold(q));

// ---------- Tiến độ tuần ----------

/** Lọc bản tin tuần theo sản phẩm / người. Phần lỗi ({ error }) giữ nguyên để model báo lại. THUẦN. */
export function filterWeek(week: WeekBrief, opts: { product?: string; person?: string }): WeekBrief {
  const person = opts.person?.replace(/^@/, "").trim().toLowerCase();
  const team =
    "error" in week.team || !person
      ? week.team
      : { ...week.team, people: week.team.people.filter((p) => p.username?.toLowerCase() === person), noWork: [] };
  const products =
    "error" in week.products || !opts.product ? week.products : week.products.filter((p) => includesFolded(p.name, opts.product!));
  return { ...week, team, products };
}

// ---------- Dự án ----------

export const PLAN_STATUS_VI: Record<string, string> = {
  "dang-len-plan": "Đang lên plan",
  "cho-duyet": "Plan chờ duyệt",
  "can-sua": "Plan cần sửa",
  "da-duyet": "Plan đã duyệt",
};

export const planStatusLabel = (status: string | null | undefined): string => (status ? (PLAN_STATUS_VI[status] ?? status) : "Chưa lên plan");

// ---------- Mục tiêu ----------

export interface GoalRow {
  title: string;
  status: string;
  score: number | null;
  pic: string | null;
  product: string | null;
  parent: string | null;
  start: string | null;
  end: string | null;
  last_update: string | null;
  epics: number;
  key_results: { title: string; status: string; score: number | null; current: number | null; target: number | null; pic: string | null }[];
  url: string;
}

const ymd = (d: Date | null): string | null => (d ? d.toISOString().slice(0, 10) : null);
const goalStatusLabel = (s: GoalStatus): string => `${GOAL_STATUS_META[s].label} (${GOAL_STATUS_META[s].hint})`;

/**
 * Cây goal → danh sách phẳng (goal cha trước goal con), lọc q (tiêu đề goal hoặc KR), sản phẩm, trạng thái; mặc định bỏ goal đã xong /
 * huỷ. Tối đa GOALS_MAX dòng. THUẦN.
 */
export function goalRows(
  roots: readonly GoalListNode[],
  opts: { q?: string; product?: string; status?: GoalStatus; includeClosed?: boolean },
  urlOf: (id: string) => string,
): { total: number; goals: GoalRow[] } {
  const out: GoalRow[] = [];
  const walk = (node: GoalListNode, parent: string | null, depth: number) => {
    if (depth > 12) return;
    const keep =
      (opts.includeClosed || opts.status !== undefined || !isClosedGoalStatus(node.status)) &&
      (opts.status === undefined || node.status === opts.status) &&
      (!opts.product || includesFolded(node.product?.name, opts.product)) &&
      (!opts.q || includesFolded(node.title, opts.q) || node.keyResults.some((kr) => includesFolded(kr.title, opts.q!)));
    if (keep) {
      out.push({
        title: node.title,
        status: goalStatusLabel(node.status),
        score: node.score,
        pic: node.owner?.name ?? null,
        product: node.product?.name ?? null,
        parent,
        start: ymd(node.startDate),
        end: ymd(node.endDate),
        last_update: ymd(node.lastUpdateAt),
        epics: node.epicCount,
        key_results: node.keyResults.map((kr) => ({
          title: kr.title,
          status: goalStatusLabel(kr.status),
          score: kr.score,
          current: kr.currentValue,
          target: kr.targetValue,
          pic: kr.owner?.name ?? null,
        })),
        url: urlOf(node.id),
      });
    }
    for (const child of node.children) walk(child, node.title, depth + 1);
  };
  for (const root of roots) walk(root, null, 0);
  return { total: out.length, goals: out.slice(0, GOALS_MAX) };
}
