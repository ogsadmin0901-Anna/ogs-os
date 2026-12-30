import type { WorkViewScope } from "@/lib/tasks/work-view-model";
import type { MyWorkAiEntry, MyWorkAiGroup } from "@/lib/my-work-types";
import { CALENDAR_HREF, MY_WORK_HREF } from "@/lib/app-shell/app-nav-model";

// Tab của "Việc của tôi" (OGS-151, OGS-187) — luật THUẦN, test: my-work-sections-model.test.ts.
//  - Việc của tôi: task của người (không gồm Deal).
//  - AI cần tôi xử lý: chỉ CEO (role ceo / v63_ceo) và Admin hệ thống — đúng nhóm việc agent trang "Chờ tôi" tính cho người xem
//    (src/lib/waiting/waiting-load.ts). Vai trò khác chỉ có tab Việc của tôi.
//  - OGS-187: bỏ tab "Deal tôi phụ trách" ở mọi vai trò (V6.3 đã bỏ Deal).
// OGS-179: "Chờ tôi duyệt" không còn trộn trong danh sách — chỉ ở nút "Chờ tôi duyệt" (src/lib/approvals).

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

// ---------- OGS-294: tab "Lịch" của trang Công việc ----------

/**
 * Tab của trang Công việc: Việc của tôi · AI cần tôi xử lý (CEO / Admin) · Lịch. Lịch là trang riêng trên máy chủ (/calendar — màn W14:
 * Tháng · Tuần, việc có hạn, sự kiện, họp, campaign, live) nên đổi sang / từ tab Lịch là chuyển trang; Việc của tôi ↔ AI đổi tại chỗ.
 */
export type WorkPageTab = MyWorkSection | "calendar";

/** Tham số URL mở thẳng 1 tab của Việc của tôi (từ tab Lịch bấm "AI cần tôi xử lý"). */
export const MY_WORK_SECTION_PARAM = "section";

export function workPageTabs(hasAi: boolean): WorkPageTab[] {
  return [...availableSections(hasAi), "calendar"];
}

/** Link của 1 tab (dùng khi tab không đổi tại chỗ được). */
export function workPageTabHref(tab: WorkPageTab): string {
  if (tab === "calendar") return CALENDAR_HREF;
  return tab === "ai" ? `${MY_WORK_HREF}&${MY_WORK_SECTION_PARAM}=ai` : MY_WORK_HREF;
}

/** ?section= → tab mở đầu của Việc của tôi. Lạ / trống → "tasks" (người không có tab AI cũng về "tasks" qua sectionOrDefault). */
export function parseMyWorkSection(raw: string | string[] | null | undefined): MyWorkSection {
  const v = Array.isArray(raw) ? raw[0] : raw;
  return v === "ai" ? "ai" : "tasks";
}

/** Chỗ mở đầu của trang Công việc: tab Việc của tôi / AI cần tôi xử lý, hoặc (OGS-380) Hộp xử lý lọc sẵn «Chờ duyệt». */
export type MyWorkStart = MyWorkSection | "approvals";

/**
 * OGS-380: link «Chờ tôi duyệt» từ Tổng quan CEO (cảnh báo «Chờ duyệt» tab Quản trị bằng AI, «Việc cần CEO xử lý» tab CEO Radar) → trang
 * Công việc mở thẳng Hộp xử lý, lọc «Chờ duyệt» — đúng danh sách «Chờ tôi duyệt» (cùng nguồn /api/v1/approvals/mine), không có chỗ thứ 2.
 */
export const MY_WORK_APPROVALS_HREF = `${MY_WORK_HREF}&${MY_WORK_SECTION_PARAM}=approvals`;

/** ?section= → chỗ mở đầu: "ai" · "approvals" · còn lại "tasks". */
export function parseMyWorkStart(raw: string | string[] | null | undefined): MyWorkStart {
  const v = Array.isArray(raw) ? raw[0] : raw;
  return v === "approvals" ? "approvals" : parseMyWorkSection(v);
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

// ---------- OGS-318: thẻ trong Hộp xử lý ----------

/**
 * Việc / việc con của 1 dòng tab AI (khoá "<nhóm>:w:<id>" / "<nhóm>:s:<id>") — để Duyệt / Trả sửa bước người ngay trên thẻ
 * (actions/human-step.ts). Nhóm PO đề xuất (khoá theo dự án) / khoá lạ → null.
 */
export function aiEntryTarget(entry: Pick<MyWorkAiEntry, "key" | "group">): { workItemId: string } | { subtaskId: string } | null {
  if (entry.group === "planProposal") return null;
  const m = /^[A-Za-z]+:([ws]):([A-Za-z0-9_-]+)$/.exec(entry.key);
  if (!m) return null;
  return m[1] === "w" ? { workItemId: m[2] } : { subtaskId: m[2] };
}

/** Thẻ có nút Duyệt / Trả sửa trên Hộp xử lý: bước người tự thêm của quy trình (Duyệt kế hoạch, Duyệt DB…). */
export const aiEntryHasStepActions = (entry: Pick<MyWorkAiEntry, "key" | "group">): boolean =>
  entry.group === "humanStep" && aiEntryTarget(entry) !== null;

/**
 * Bỏ dòng "chờ duyệt mã" của tab AI đã có thẻ Duyệt mã ở phần Chờ duyệt (cùng việc — `codeAiKeys` = khoá tab AI của các thẻ Duyệt mã):
 * Hộp xử lý không hiện / đếm 1 việc 2 lần. Danh sách chờ duyệt chưa tải được → truyền null, giữ nguyên.
 */
export function withoutApprovalDuplicates(entries: readonly MyWorkAiEntry[], codeAiKeys: ReadonlySet<string> | null): MyWorkAiEntry[] {
  if (!codeAiKeys || codeAiKeys.size === 0) return [...entries];
  return entries.filter((e) => !(e.group === "codeReview" && codeAiKeys.has(e.key)));
}
