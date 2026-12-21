import type { WorkViewScope } from "@/lib/tasks/work-view-model";
import type { MyWorkAiEntry, MyWorkAiGroup } from "@/lib/my-work-types";

// Tab của "Việc của tôi" (OGS-151, OGS-187) — luật THUẦN, test: my-work-sections-model.test.ts.
//  - Việc của tôi: task của người (không gồm Deal).
//  - AI cần tôi xử lý: chỉ CEO (role ceo / v63_ceo) và Admin hệ thống — đúng nhóm việc agent trang "Chờ tôi" tính cho người xem
//    (src/lib/waiting/waiting-load.ts). Vai trò khác chỉ có tab Việc của tôi.
//  - OGS-187: bỏ tab "Deal tôi phụ trách" ở mọi vai trò (V6.3 đã bỏ Deal).
// "Chờ tôi duyệt": việc có Người duyệt = tôi và đang Chờ duyệt (IN_REVIEW) — không tính việc agent.

export type MyWorkSection = "tasks" | "ai";

/** Tên loại việc của Deal (WorkItemType.name — như CRM). */
export const DEAL_TYPE_NAME = "Deal";

/** Tab người xem thấy: CEO / Admin có thêm tab AI. Tab mặc định = "tasks" (đầu danh sách). */
export function availableSections(hasAi: boolean): MyWorkSection[] {
  return hasAi ? ["tasks", "ai"] : ["tasks"];
}

/**
 * Người xem có tab "AI cần tôi xử lý" không: CEO (ceo / v63_ceo) hoặc Admin hệ thống (enum ADMIN / role isAdmin) — đúng nhóm "ceo" của
 * phạm vi xem OGS-174 (workScope.kind = "all"). Bot (enum SYSTEM) cũng có phạm vi "all" nhưng không có tab.
 */
export function hasAiSection(user: { role?: string | null; workScope: Pick<WorkViewScope, "kind"> }): boolean {
  return user.workScope.kind === "all" && user.role !== "SYSTEM";
}

/** Tab đang chọn còn được thấy không — không thì về "Việc của tôi". */
export function sectionOrDefault(section: MyWorkSection, allowed: readonly MyWorkSection[]): MyWorkSection {
  return allowed.includes(section) ? section : "tasks";
}

/** Thẻ "Chờ tôi duyệt": Người duyệt = tôi và đang Chờ duyệt. */
export function isWaitingForReviewer(row: { status: string; reviewerId: string | null }, viewerId: string): boolean {
  return row.status === "IN_REVIEW" && row.reviewerId === viewerId;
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
