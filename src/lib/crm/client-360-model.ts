// OGS-358 — tab Client 360 (Client Studio V3 · US2): phần tính số của 1 khách. THUẦN (server + trình duyệt + test) — test:
// client-360-model.test.ts. Lớp DB: client-360-server.ts. Giao diện: src/components/clients/clients-overview-tab.tsx.
//  - 4 ô số (spec mục 6, Q3): Nhãn hàng = tên các Brand (nối dấu phẩy) · Dự án = dự án người xem mở được, kể cả đã kết thúc · Hợp đồng đã
//    ký = HĐ chính (kind CONTRACT) ở trạng thái "Đã ký" trở đi, không tính Hủy, chờ ký / review và phụ lục · Working link = link Active.
//  - Tiến độ công việc (Q4): cùng dữ liệu với tab Công việc (cây việc đã cắt theo khối việc của vai + quyền đọc việc). Mỗi việc / việc con
//    tính theo trạng thái của chính nó; bỏ việc Hủy và việc người xem đã lưu trữ (tab Công việc mặc định ẩn — số khớp danh sách).
//    5 dòng: Cần làm (TODO) · Đang làm (IN_PROGRESS) · Đang chờ (BLOCKED — như cột Waiting của Kanban V3) · Chờ duyệt (IN_REVIEW) · Xong (DONE).
//    % = Xong ÷ tổng (làm tròn, tổng 0 → 0%). Ô nhỏ: Việc mở = tổng − Xong · Chờ xử lý = Đang chờ + Chờ duyệt (G6) · Quá hạn = chưa Xong,
//    hạn < hôm nay.
//  - Việc cần chú ý (Q5): việc chính chưa Xong / chưa Hủy (bấm mở đúng bản ghi việc), tối đa 5. Xếp: quá hạn trước → P0 / P1 → hạn gần nhất
//    (không hạn cuối) → mã việc.
//  - Working link đang dùng: 5 link Active mới nhất + đếm "x Active · y Closed" (link không ở Closed = Active, như bảng Working link).

import type { Priority } from "@prisma/client";
import type { Ymd } from "@/lib/calendar-time";
import type { ClientStatusValue } from "@/lib/crm/client-status-model";
import type { ClientFinance } from "@/lib/crm/clients-overview-model";
import type { TreeTask } from "@/lib/crm/clients-work-tree-model";
import { columnByKey, optionByKey, type WorkingLinkColumn } from "@/lib/crm/customer-working-link-column-model";
import type { WorkingLinkCell } from "@/lib/crm/customer-working-link-model";

// ---------- Dải trạng thái khách (OGS-394: bấm đổi được — client-status-strip.tsx) ----------

/** 5 bước của dải trạng thái theo mockup (cùng thứ tự STATUS_STRIP_CELLS của client-status-model.ts). */
export const CLIENT_STAGES = ["pitching", "negotiating", "active", "paused", "ended"] as const;
export type ClientStage = (typeof CLIENT_STAGES)[number];

/** Trạng thái khách → bước đang tô. Ngưng hoạt động / Đã hủy → "Đã kết thúc". */
export function clientStageOf(status: ClientStatusValue): ClientStage {
  switch (status) {
    case "PITCHING":
      return "pitching";
    case "NEGOTIATING":
      return "negotiating";
    case "ACTIVE":
      return "active";
    case "PAUSED":
      return "paused";
    default:
      return "ended";
  }
}

// ---------- Hợp đồng đã ký ----------

/** Trạng thái HĐ tính là "đã ký trở đi" (finance-catalog CONTRACT_STATUSES, cả chữ cũ "Tạm dừng"). */
export const SIGNED_CONTRACT_STATUSES: ReadonlySet<string> = new Set(["Đã ký", "Đang thực hiện", "Đang nghiệm thu", "Hoàn thành", "Đã thanh lý", "Tạm dừng"]);

/** HĐ chính đã ký: kind CONTRACT (không phụ lục) và trạng thái đã ký trở đi (không Hủy, không Đang review / Chờ ký). */
export function isSignedMainContract(c: { kind: string; status: string }): boolean {
  return c.kind === "CONTRACT" && SIGNED_CONTRACT_STATUSES.has(c.status);
}

// ---------- Tiến độ công việc ----------

/** 5 dòng trạng thái theo thứ tự mockup. */
export const PROGRESS_STATUSES = ["TODO", "IN_PROGRESS", "BLOCKED", "IN_REVIEW", "DONE"] as const;
export type ProgressStatus = (typeof PROGRESS_STATUSES)[number];
const isProgressStatus = (s: string): s is ProgressStatus => (PROGRESS_STATUSES as readonly string[]).includes(s);

export interface WorkProgress {
  /** Tổng việc + việc con (bỏ Hủy, bỏ việc đã lưu trữ). */
  total: number;
  done: number;
  /** Xong ÷ tổng, làm tròn; tổng 0 → 0. */
  percent: number;
  /** Việc mở = chưa Xong. */
  open: number;
  /** Chờ xử lý = Đang chờ + Chờ duyệt. */
  pending: number;
  /** Chưa Xong, hạn < hôm nay. */
  overdue: number;
  lines: { status: ProgressStatus; count: number }[];
}

type ProgressTask = Pick<TreeTask, "status" | "due" | "archived"> & { subtasks: readonly Pick<TreeTask["subtasks"][number], "status" | "due" | "archived">[] };

/** % làm tròn; mẫu 0 → 0 (không chia cho 0). */
export const percentOf = (part: number, whole: number): number => (whole > 0 ? Math.round((part / whole) * 100) : 0);

export function workProgress(tasks: readonly ProgressTask[], today: Ymd): WorkProgress {
  const counts: Record<ProgressStatus, number> = { TODO: 0, IN_PROGRESS: 0, BLOCKED: 0, IN_REVIEW: 0, DONE: 0 };
  let overdue = 0;
  const add = (row: { status: string; due: Ymd | null }) => {
    if (!isProgressStatus(row.status)) return;
    counts[row.status] += 1;
    if (row.status !== "DONE" && row.due && row.due < today) overdue += 1;
  };
  for (const t of tasks) {
    // Việc đã lưu trữ: tab Công việc ẩn cả việc lẫn việc con của nó.
    if (t.archived) continue;
    add(t);
    for (const s of t.subtasks) if (!s.archived) add(s);
  }
  const total = PROGRESS_STATUSES.reduce((s, k) => s + counts[k], 0);
  return {
    total,
    done: counts.DONE,
    percent: percentOf(counts.DONE, total),
    open: total - counts.DONE,
    pending: counts.BLOCKED + counts.IN_REVIEW,
    overdue,
    lines: PROGRESS_STATUSES.map((status) => ({ status, count: counts[status] })),
  };
}

// ---------- Việc cần chú ý ----------

export type PriorityCode = "P0" | "P1" | "P2" | "P3";
const PRIORITY_CODE: Readonly<Record<Priority, PriorityCode>> = { CRITICAL: "P0", HIGH: "P1", MEDIUM: "P2", LOW: "P3" };
export const priorityCode = (p: Priority | null | undefined): PriorityCode => PRIORITY_CODE[p ?? "MEDIUM"] ?? "P2";

export const FOCUS_LIMIT = 5;

export interface FocusTask {
  id: string;
  spaceId: string;
  code: string;
  title: string;
  picName: string | null;
  priority: PriorityCode;
  status: string;
  due: Ymd | null;
  overdue: boolean;
}

type FocusInput = Pick<TreeTask, "id" | "spaceId" | "code" | "title" | "status" | "assignee" | "due" | "priority" | "archived">;

/** Việc chính chưa Xong / chưa Hủy, chưa lưu trữ — quá hạn → P0 / P1 → hạn gần → mã; tối đa `limit`. */
export function focusTasks(tasks: readonly FocusInput[], today: Ymd, limit = FOCUS_LIMIT): FocusTask[] {
  const rows = tasks
    .filter((t) => !t.archived && t.status !== "DONE" && t.status !== "CANCELLED")
    .map(
      (t): FocusTask => ({
        id: t.id,
        spaceId: t.spaceId,
        code: t.code,
        title: t.title,
        picName: t.assignee?.name ?? null,
        priority: priorityCode(t.priority),
        status: t.status,
        due: t.due,
        overdue: !!t.due && t.due < today,
      }),
    );
  const urgent = (p: PriorityCode) => (p === "P0" ? 0 : p === "P1" ? 1 : 2);
  rows.sort(
    (a, b) =>
      Number(b.overdue) - Number(a.overdue) ||
      urgent(a.priority) - urgent(b.priority) ||
      (a.due ?? "\uffff").localeCompare(b.due ?? "\uffff") ||
      a.code.localeCompare(b.code, "vi", { numeric: true }) ||
      a.title.localeCompare(b.title, "vi"),
  );
  return rows.slice(0, limit);
}

// ---------- Working link ----------

export const LINK_LIMIT = 5;
/** Biểu tượng ô vuông đầu dòng link (mockup) — cùng biểu tượng tab Working link. */
export const LINK_ICON = "▣";

export interface Client360Link {
  id: string;
  name: string;
  url: string;
  /** "Brief · Internal": tên lựa chọn cột Type + Source. */
  meta: string;
}

export interface Client360Links {
  active: number;
  closed: number;
  top: Client360Link[];
}

type LinkRowInput = { id: string; name: string; url: string; cells: Record<string, WorkingLinkCell> };

/** Đếm Active / Closed + `limit` link Active đầu tiên (giữ thứ tự đầu vào — mới thêm trước). */
export function workingLinkSummary(columns: readonly WorkingLinkColumn[], rows: readonly LinkRowInput[], limit = LINK_LIMIT): Client360Links {
  const status = columnByKey(columns, "status");
  const closedId = optionByKey(status, "closed")?.id;
  const metaColumns = [columnByKey(columns, "type"), columnByKey(columns, "source")].filter((c): c is WorkingLinkColumn => !!c && !c.hidden);
  const optionNames = (column: WorkingLinkColumn, cell: WorkingLinkCell | undefined): string[] => {
    const ids = Array.isArray(cell) ? cell : typeof cell === "string" ? [cell] : [];
    return ids.flatMap((id) => column.options.find((o) => o.id === id)?.name ?? []);
  };
  let closed = 0;
  const top: Client360Link[] = [];
  for (const r of rows) {
    if (status && closedId && r.cells[status.id] === closedId) {
      closed += 1;
      continue;
    }
    if (top.length < limit) {
      const meta = metaColumns.flatMap((c) => optionNames(c, r.cells[c.id])).join(" · ");
      top.push({ id: r.id, name: r.name, url: r.url, meta });
    }
  }
  return { active: rows.length - closed, closed, top };
}

// ---------- Nhãn hàng ----------

/** Ô "Nhãn hàng": tên các Brand nối dấu phẩy (G5); không có → null. */
export const brandNamesFact = (names: readonly string[]): string | null => (names.length > 0 ? names.join(", ") : null);

export interface Client360Brand {
  id: string;
  name: string;
  /** Dự án người xem mở được của nhãn (kể cả đã kết thúc). */
  projectCount: number;
  /** Có ít nhất 1 dự án của nhãn có HĐ chính đã ký. */
  signed: boolean;
}

export function client360Brands(
  brands: readonly { id: string; name: string; projects: readonly { id: string }[] }[],
  signedProjectIds: ReadonlySet<string>,
): Client360Brand[] {
  return brands.map((b) => ({
    id: b.id,
    name: b.name,
    projectCount: b.projects.length,
    signed: b.projects.some((p) => signedProjectIds.has(p.id)),
  }));
}

// ---------- Dữ liệu cả tab (máy chủ → giao diện) ----------

export interface Client360Data {
  client: { id: string; name: string; code: string | null; status: ClientStatusValue; picName: string | null };
  facts: { brandNames: string | null; projects: number; signedContracts: number; activeLinks: number };
  /** null = người xem không có quyền tiền (không có số tiền nào trong dữ liệu trang). */
  finance: ClientFinance | null;
  progress: WorkProgress;
  focus: FocusTask[];
  links: Client360Links;
  brands: Client360Brand[];
  /** Cây việc chạm giới hạn đọc — số có thể thiếu việc cũ. */
  workTruncated: boolean;
  /** OGS-394: luật chọn tay trên dải — isCeo (chọn mọi ô), legacy (khách cũ: ai xem được cũng chọn cả 5 ô). Máy chủ kiểm lại khi lưu. */
  statusRule: { isCeo: boolean; legacy: boolean };
}

/** Chữ cái đầu của tên (ô tròn). */
export const initialOf = (name: string): string => (name.trim().charAt(0) || "?").toLocaleUpperCase("vi");

/** "YYYY-MM-DD" → "dd/MM". */
export const ddmm = (ymd: Ymd | null): string => (ymd ? `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}` : "");
