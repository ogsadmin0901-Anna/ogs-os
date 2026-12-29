// OGS-242: màn chi tiết việc GỌN cho người làm (/my-work/<id việc>) — luật THUẦN dùng chung máy chủ + giao diện, test:
// my-work-item-model.test.ts.
//  - Màn gọn chỉ cho Task (và việc con / checklist của Task — mở việc cha) KHÔNG giao Agent AI. Story / Bug / Epic / việc của Agent AI
//    vẫn mở trang việc trong không gian (/spaces/<space>/work-items/<id>) — trang gọn tự chuyển sang đó khi mở thẳng URL.
//  - Đường dẫn dùng id việc (không dùng mã TASK-…): thông báo cũ của việc Riêng tư được ẩn theo id có trong link (private-work-model).
//  - Dòng ngữ cảnh: Khách → Nhãn → loại việc; không có khách / Nhãn → Dự án → loại việc; không có Dự án → tên không gian → loại việc.
//  - Ngày trên màn gọn hiện + nhập dạng dd/mm/yyyy (không dùng ô ngày gốc của trình duyệt — nó hiện mm/dd/yyyy).

import { isFinanceSpaceKey } from "@/lib/spaces/space-frame-model";

/** Gốc đường dẫn màn gọn. */
export const MY_WORK_ITEM_BASE = "/my-work";

const TASK_TYPE = /^task$/i;
const ID = /^[a-z0-9]{1,40}$/i;

/** Đường dẫn màn gọn của 1 việc. */
export function myWorkItemHref(workItemId: string): string {
  return `${MY_WORK_ITEM_BASE}/${encodeURIComponent(workItemId)}`;
}

/** Đường dẫn trang việc trong không gian (trang cũ, PM / PO dùng). */
export function spaceWorkItemHref(spaceId: string, workItemId: string): string {
  return `/spaces/${spaceId}/work-items/${workItemId}`;
}

/** Id việc trong đường dẫn màn gọn ("/my-work/<id>…"); null khi không phải màn gọn. */
export function myWorkItemIdOfPath(path: string | null | undefined): string | null {
  if (!path) return null;
  const m = /^\/my-work\/([^/?#]+)(?:[/?#]|$)/.exec(path);
  if (!m) return null;
  const id = decodeURIComponent(m[1]);
  return ID.test(id) ? id : null;
}

export function isTaskTypeName(typeName: string | null | undefined): boolean {
  return !!typeName && TASK_TYPE.test(typeName.trim());
}

/** Việc mở được ở màn gọn: loại Task và người làm không phải Agent AI (chưa giao ai cũng được). */
export function isWorkerDetailItem(input: { typeName: string | null | undefined; assigneeIsAgent: boolean }): boolean {
  return isTaskTypeName(input.typeName) && !input.assigneeIsAgent;
}

/**
 * Link "mở việc" cho người làm (Việc của tôi, Lịch, thông báo trong Ogs OS). Biết chắc không phải Task (typeName có giá trị khác Task)
 * hoặc người làm là Agent AI → trang việc trong không gian; còn lại (Task, hoặc chưa biết loại — vd việc cha của checklist) → màn gọn,
 * màn gọn tự chuyển về trang cũ nếu việc không hợp.
 * OGS-381: việc của space Tài chính (mã FIN — space-frame-model.ts) luôn mở trang việc trong space → nằm trong khung "Báo cáo & Tài chính"
 * (trang đó tự hiện form gọn cho staff — isCompactWorkItem). Nơi không biết mã space → màn gọn tự chuyển sang đó (loadMyWorkItem).
 */
export function workItemOpenHref(input: {
  spaceId: string;
  workItemId: string;
  /** undefined = không biết loại việc. */
  typeName?: string | null;
  assigneeIsAgent?: boolean | null;
  /** Mã space (undefined = không biết — màn gọn tự xử lý). */
  spaceKey?: string | null;
}): string {
  const knownNotTask = input.typeName !== undefined && !isTaskTypeName(input.typeName);
  if (knownNotTask || input.assigneeIsAgent || isFinanceSpaceKey(input.spaceKey)) {
    return spaceWorkItemHref(input.spaceId, input.workItemId);
  }
  return myWorkItemHref(input.workItemId);
}

// ---------- Dòng ngữ cảnh ----------

export interface ContextInput {
  customer: string | null | undefined;
  brand: string | null | undefined;
  project: string | null | undefined;
  space: string | null | undefined;
  /** Loại việc (Dịch vụ / nhóm việc / tên loại). */
  kind: string | null | undefined;
}

const clean = (v: string | null | undefined) => (v ?? "").trim();

/** Các cấp của dòng ngữ cảnh (đã bỏ cấp trống), hiện nối bằng "→". */
export function contextTrail(input: ContextInput): string[] {
  const head = [clean(input.customer), clean(input.brand)].filter(Boolean);
  const lead = head.length > 0 ? head : [clean(input.project) || clean(input.space)].filter(Boolean);
  return [...lead, clean(input.kind)].filter(Boolean);
}

/** Loại việc trên dòng ngữ cảnh: Dịch vụ → nhóm việc → tên loại việc. */
export function workKindLabel(input: { service?: string | null; taskGroup?: string | null; typeName?: string | null }): string | null {
  return clean(input.service) || clean(input.taskGroup) || clean(input.typeName) || null;
}

// ---------- Ngày dd/mm/yyyy ----------

const YMD = /^(\d{4})-(\d{2})-(\d{2})$/;
const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
const pad = (n: number) => String(n).padStart(2, "0");

function validYmd(y: number, m: number, d: number): boolean {
  if (y < 1900 || y > 2999 || m < 1 || m > 12 || d < 1) return false;
  return d <= new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** "2026-12-24" → "24/12/2026"; trống / sai dạng → "". */
export function dmyOf(ymd: string | null | undefined): string {
  const m = YMD.exec(ymd ?? "");
  return m ? `${m[3]}/${m[2]}/${m[1]}` : "";
}

/**
 * Chữ người nhập → "YYYY-MM-DD". Nhận d/m/yyyy với dấu / . - hoặc 8 chữ số liền (24122026). "" → "" (xoá ngày). null = sai dạng /
 * ngày không có thật.
 */
export function parseDmy(text: string): string | null {
  const raw = text.trim();
  if (!raw) return "";
  const m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(raw) ?? /^(\d{2})(\d{2})(\d{4})$/.exec(raw);
  if (!m) return null;
  const [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
  return validYmd(y, mo, d) ? `${y}-${pad(mo)}-${pad(d)}` : null;
}

/** Tự chèn "/" khi gõ số (ô ngày dd/mm/yyyy): "2412" → "24/12", "24122026" → "24/12/2026". Chữ có sẵn dấu phân cách giữ nguyên. */
export function maskDmyInput(raw: string): string {
  if (/[/.-]/.test(raw)) return raw.slice(0, 10);
  const digits = raw.replace(/\D/g, "").slice(0, 8);
  if (digits.length <= 2) return digits;
  if (digits.length <= 4) return `${digits.slice(0, 2)}/${digits.slice(2)}`;
  return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
}

/** Giờ "HH:mm" người nhập ("9:5" không nhận; "9:05" → "09:05"). "" → "". null = sai. */
export function parseHm(text: string): string | null {
  const raw = text.trim();
  if (!raw) return "";
  const m = /^(\d{1,2})[:h.](\d{2})$/.exec(raw);
  if (!m) return null;
  const [h, mi] = [Number(m[1]), Number(m[2])];
  return h <= 23 && mi <= 59 ? `${pad(h)}:${pad(mi)}` : null;
}

function toDate(value: Date | string | null | undefined): Date | null {
  if (!value) return null;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Ngày giờ (GMT+7) → "dd/mm/yyyy HH:mm"; trống → "". */
export function formatDmyTime(value: Date | string | null | undefined): string {
  const d = toDate(value);
  if (!d) return "";
  const vn = new Date(d.getTime() + VN_OFFSET_MS);
  return `${pad(vn.getUTCDate())}/${pad(vn.getUTCMonth() + 1)}/${vn.getUTCFullYear()} ${pad(vn.getUTCHours())}:${pad(vn.getUTCMinutes())}`;
}

/** Ngày giờ (GMT+7) → "dd/mm/yyyy"; trống → "". */
export function formatDmy(value: Date | string | null | undefined): string {
  return formatDmyTime(value).slice(0, 10);
}

/** Ô ngày (cột @db.Date đọc ra UTC 0h, hoặc chuỗi "YYYY-MM-DD") → "YYYY-MM-DD"; trống → "". */
export function ymdOfDateOnly(value: Date | string | null | undefined): string {
  if (typeof value === "string" && YMD.test(value)) return value;
  const d = toDate(value);
  return d ? d.toISOString().slice(0, 10) : "";
}

// ---------- Duyệt ----------

/** Người duyệt hiện tại (dòng bảng Thông tin): người duyệt cấp 1, hoặc CEO khi đang chờ cấp 2 / việc HR & FIN; null = "—". */
export type CurrentReviewer = { kind: "person"; id: string | null; name: string } | { kind: "ceo" } | null;

export function currentReviewerOf(input: {
  status: string;
  /** Cấp đang chờ khi Chờ duyệt (1 = Quản lý, 2 = CEO). */
  pendingLevel: number | null;
  reviewer: { id: string; name: string } | null;
  /** Việc HR & FIN: trình thẳng CEO. */
  hrFin: boolean;
}): CurrentReviewer {
  if (input.status === "IN_REVIEW" && input.pendingLevel === 2) return { kind: "ceo" };
  if (input.reviewer) return { kind: "person", id: input.reviewer.id, name: input.reviewer.name };
  if (input.hrFin) return { kind: "ceo" };
  return null;
}

/** Việc cần duyệt (hiện khối Duyệt hai cấp): theo luồng Trình (có Người duyệt / HR & FIN) hoặc đang Chờ duyệt. */
export function needsApproval(input: { reviewFlow: boolean; status: string }): boolean {
  return input.reviewFlow || input.status === "IN_REVIEW";
}

export type ApprovalChainState = "waiting" | "pending" | "done" | "skipped";

/** 3 bước của khối Duyệt hai cấp khi CHƯA trình (Quản lý rà → CEO duyệt cuối → Mở bước sau): Hoàn thành → cả 3 xong. */
export function approvalChain(input: { status: string; hrFin: boolean }): [ApprovalChainState, ApprovalChainState, ApprovalChainState] {
  const done = input.status === "DONE";
  const manager: ApprovalChainState = input.hrFin ? "skipped" : done ? "done" : "waiting";
  return [manager, done ? "done" : "waiting", done ? "done" : "waiting"];
}
