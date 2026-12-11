import { dealOutcome } from "@/lib/crm/deal-outcome";
import type { MyWorkAiEntry, MyWorkAiGroup } from "@/lib/my-work-types";

// "Việc của tôi" tách 3 tab (OGS-151) — luật THUẦN, test: my-work-sections-model.test.ts.
//  - Việc của tôi: task của người (không gồm Deal) — thẻ Hôm nay / Quá hạn / Chờ tôi duyệt chỉ tính ở đây.
//  - Deal tôi phụ trách: Deal có Người phụ trách = tôi (chưa có Người phụ trách thì theo Người được giao), chỉ Deal còn mở.
//  - AI cần tôi xử lý: chỉ Admin hệ thống — đúng nhóm việc agent trang "Chờ tôi" tính cho người xem (src/lib/waiting/waiting-load.ts).
// "Chờ tôi duyệt": việc có Người duyệt = tôi và đang Chờ duyệt (IN_REVIEW) — không tính việc agent.

export type MyWorkSection = "tasks" | "deals" | "ai";

/** Tên loại việc của Deal (WorkItemType.name — như CRM). */
export const DEAL_TYPE_NAME = "Deal";

/** Tab người xem thấy: Admin hệ thống có thêm tab AI. Tab mặc định = "tasks" (đầu danh sách). */
export function availableSections(hasAi: boolean): MyWorkSection[] {
  return hasAi ? ["tasks", "deals", "ai"] : ["tasks", "deals"];
}

/** Tab đang chọn còn được thấy không — không thì về "Việc của tôi". */
export function sectionOrDefault(section: MyWorkSection, allowed: readonly MyWorkSection[]): MyWorkSection {
  return allowed.includes(section) ? section : "tasks";
}

/** Thẻ "Chờ tôi duyệt": Người duyệt = tôi và đang Chờ duyệt. */
export function isWaitingForReviewer(row: { status: string; reviewerId: string | null }, viewerId: string): boolean {
  return row.status === "IN_REVIEW" && row.reviewerId === viewerId;
}

/** Deal tôi phụ trách: Người phụ trách = tôi; Deal chưa có Người phụ trách thì theo Người được giao. */
export function isMyDeal(row: { ownerId: string | null; assigneeId: string | null }, viewerId: string): boolean {
  return row.ownerId ? row.ownerId === viewerId : row.assigneeId === viewerId;
}

/** Deal còn mở (chưa Thắng / Thua) — cùng luật Deal Status của CRM (deal-outcome.ts). */
export function isOpenDeal(row: { status: string; stage: { name: string; phase: string | null } | null }): boolean {
  return dealOutcome(row.status, row.stage?.name, row.stage?.phase) === "OPEN";
}

// ---------- Tab AI ----------

/** 1 dòng của trang "Chờ tôi" (WaitingRow) — chỉ phần tab AI dùng. */
export interface AiSourceRow {
  key: string;
  code: string;
  title: string;
  spaceName: string;
  href: string;
  since: Date;
  isSubtask: boolean;
  stepTitle?: string;
}

/** 1 nhóm việc PO đề xuất của trang "Chờ tôi" (ProposalGroup) — chỉ phần tab AI dùng. */
export interface AiSourceProposal {
  projectId: string;
  projectName: string;
  spaceName: string;
  count: number;
  since: Date;
  mine: boolean;
  href: string;
}

export interface AiSource {
  codeReview: readonly AiSourceRow[];
  humanSteps: readonly AiSourceRow[];
  needsHuman: readonly AiSourceRow[];
  proposals: readonly AiSourceProposal[];
}

function rowEntry(group: MyWorkAiGroup, row: AiSourceRow): MyWorkAiEntry {
  return {
    key: `${group}:${row.key}`,
    group,
    code: row.code,
    title: row.title,
    spaceName: row.spaceName,
    stepTitle: row.stepTitle ?? null,
    count: null,
    isSubtask: row.isSubtask,
    since: row.since.toISOString(),
    href: row.href,
  };
}

/**
 * Dòng tab "AI cần tôi xử lý" từ dữ liệu trang "Chờ tôi" của chính người xem: chờ duyệt code · bước người · Cần người · việc PO đề
 * xuất trong dự án người xem phụ trách (Admin xem dự án người khác không tính — như số "Chờ tôi"). Chờ lâu nhất trước.
 */
export function aiEntriesOf(source: AiSource): MyWorkAiEntry[] {
  const entries: MyWorkAiEntry[] = [
    ...source.codeReview.map((row) => rowEntry("codeReview", row)),
    ...source.humanSteps.map((row) => rowEntry("humanStep", row)),
    ...source.needsHuman.map((row) => rowEntry("needsHuman", row)),
    ...source.proposals
      .filter((g) => g.mine)
      .map((g): MyWorkAiEntry => ({
        key: `planProposal:${g.projectId}`,
        group: "planProposal",
        code: null,
        title: g.projectName,
        spaceName: g.spaceName,
        stepTitle: null,
        count: g.count,
        isSubtask: false,
        since: g.since.toISOString(),
        href: g.href,
      })),
  ];
  return entries.sort((a, b) => (a.since === b.since ? 0 : a.since < b.since ? -1 : 1));
}
