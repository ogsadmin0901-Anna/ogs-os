// Deal của CRM (OGS-60 · CRM-04) — luật THUẦN dùng chung server + client + test (deal-model.test.ts):
// 7 Pipeline Stage ("Inactive/ Closed" là 1 stage) → Deal Status cố định, mã DEAL###, lý do mất bắt buộc khi Lost,
// kỳ đo, tuổi deal, chuẩn hoá tên dự án khi bàn giao, các trường chép sang dự án.

import { vnYmd } from "@/lib/calendar-time";
import { STANDARD_STATUS_COLORS as C } from "./status-color-model";

export type DealStatus = "OPEN" | "WON" | "LOST";
export type DealStagePhase = "LEAD" | "QUALIFIED" | "WON" | "LOST";

export const DEAL_STATUS_LABEL: Record<DealStatus, string> = { OPEN: "Open", WON: "Won", LOST: "Lost" };

/** Nhãn màu Deal Status (chỉ đọc). */
export const DEAL_STATUS_BADGE: Record<DealStatus, string> = {
  OPEN: "border-blue-200 bg-blue-50 text-blue-700",
  WON: "border-emerald-200 bg-emerald-50 text-emerald-700",
  LOST: "border-red-200 bg-red-50 text-red-700",
};

export interface DealStageDef {
  name: string;
  status: DealStatus;
  /** Phase lưu ở crm_pipeline_stage (báo cáo lead / mốc Won / Lost đọc phase). */
  phase: DealStagePhase;
  color: string;
}

/**
 * Pipeline Stage của deal — 7 cột kanban riêng (không gộp "Pending/ Cancel"), thứ tự theo đặc tả 10.3 (OGS-84):
 * Pitching · Dealing contract · Sign off · Active · Inactive/ Closed · Pending · Cancel. Pending → Open, Cancel → Lost.
 * Cùng tên / nhóm với prisma/sql/2026-12-09-ogs60-crm-deal.sql (file đó đã chạy, giữ nguyên — thứ tự cột hồ sơ khách sắp
 * lại bằng sortDealStages) và space CRM mới (src/actions/spaces.ts).
 * Màu (OGS-124): cùng màu với 7 Trạng thái hồ sơ chuẩn (status-color-model.ts); stage cũ còn màu mặc định cũ đổi bằng
 * prisma/sql/2026-12-11-ogs124-status-colors.sql, màu admin tự chọn giữ nguyên.
 */
export const DEAL_PIPELINE_STAGES: readonly DealStageDef[] = [
  { name: "Pitching", status: "OPEN", phase: "LEAD", color: C.pitching },
  { name: "Dealing contract", status: "OPEN", phase: "QUALIFIED", color: C.dealingContract },
  { name: "Sign off", status: "WON", phase: "WON", color: C.signOff },
  { name: "Active", status: "WON", phase: "WON", color: C.active },
  { name: "Inactive/ Closed", status: "WON", phase: "WON", color: C.inactiveClosed },
  { name: "Pending", status: "OPEN", phase: "QUALIFIED", color: C.pending },
  { name: "Cancel", status: "LOST", phase: "LOST", color: C.cancel },
];

/** Tên stage để so: thường, gộp khoảng trắng, bỏ khoảng trắng quanh "/" ("Inactive/ Closed" = "inactive/closed"). */
export function stageKey(name: string): string {
  return name.normalize("NFC").trim().toLowerCase().replace(/\s*\/\s*/g, "/").replace(/\s+/g, " ");
}

const CANONICAL = new Map(DEAL_PIPELINE_STAGES.map((s) => [stageKey(s.name), s]));

/** Stage có trong bảng ánh xạ cố định (theo tên) → định nghĩa; stage tự thêm → null. */
export function canonicalDealStage(name: string | null | undefined): DealStageDef | null {
  return name ? CANONICAL.get(stageKey(name)) ?? null : null;
}

/**
 * Sắp cột kanban deal: 7 stage cố định theo thứ tự DEAL_PIPELINE_STAGES (dù thứ tự lưu trong DB cũ khác), stage tự thêm xếp
 * sau theo thứ tự đang có. Không đổi mảng gốc.
 */
export function sortDealStages<T extends { name: string }>(stages: readonly T[]): T[] {
  const rank = (s: T) => {
    const def = canonicalDealStage(s.name);
    return def ? DEAL_PIPELINE_STAGES.indexOf(def) : DEAL_PIPELINE_STAGES.length;
  };
  return stages.map((s, i) => ({ s, i, r: rank(s) })).sort((a, b) => a.r - b.r || a.i - b.i).map((x) => x.s);
}

/** Nhóm Status của 1 phase (LEAD / QUALIFIED = Open). */
export function statusOfPhase(phase: string | null | undefined): DealStatus | null {
  if (phase === "WON" || phase === "LOST") return phase;
  if (phase === "LEAD" || phase === "QUALIFIED") return "OPEN";
  return null;
}

/**
 * Stage có tên trong bảng cố định phải có phase cùng nhóm (vd "Cancel" chỉ được phase Lost) — Cài đặt Pipeline Stages dùng
 * để chặn sửa sai. Trả câu báo lỗi, hợp lệ → null.
 */
export function stagePhaseError(name: string, phase: string): string | null {
  const def = canonicalDealStage(name);
  if (!def || statusOfPhase(phase) === def.status) return null;
  return `Stage “${def.name}” thuộc nhóm Deal Status ${DEAL_STATUS_LABEL[def.status]} — chọn phase ${def.status === "OPEN" ? "Lead hoặc Qualified" : DEAL_STATUS_LABEL[def.status]}`;
}

// ---------- Mã DEAL ----------

export const DEAL_CODE_KEY = "DEAL";
const DEAL_CODE_DIGITS = 3;

/** DEAL001 … DEAL999, rồi DEAL1000 (tối thiểu 3 chữ số). */
export function formatDealCode(value: number): string {
  return `${DEAL_CODE_KEY}${String(value).padStart(DEAL_CODE_DIGITS, "0")}`;
}

// ---------- Kênh ----------

export const DEAL_CHANNELS = ["DIRECT", "PMAX"] as const;
export type DealChannel = (typeof DEAL_CHANNELS)[number];
export const DEAL_CHANNEL_LABEL: Record<DealChannel, string> = { DIRECT: "Direct", PMAX: "PMAX" };

// ---------- Giới hạn + kiểm ----------

export const NEXT_ACTION_MAX = 500;
export const QUOTE_VERSION_MAX = 50;
export const QUOTE_URL_MAX = 2000;
export const LOSS_REASON_MAX = 1000;
export const DEAL_CURRENCIES = ["VND", "USD", "EUR"] as const;

export const LOSS_REASON_REQUIRED = "Nhập lý do mất / tạm dừng trước khi chuyển deal sang Cancel (Lost)";
export const MEASURE_RANGE_ERROR = "Kỳ đo: ngày “Đến” phải cùng ngày hoặc sau ngày “Từ”";
export const QUOTE_URL_ERROR = "Link báo giá phải là địa chỉ web bắt đầu bằng http:// hoặc https://";

/** Lý do sau khi cắt khoảng trắng (rỗng → null). */
export function cleanText(value: string | null | undefined): string | null {
  const v = value?.trim();
  return v ? v : null;
}

/** Deal vào / đang ở nhóm Lost mà lý do trống → câu báo lỗi; còn lại null. */
export function lossReasonError(status: DealStatus | null, reason: string | null | undefined): string | null {
  return status === "LOST" && !cleanText(reason) ? LOSS_REASON_REQUIRED : null;
}

/** Kỳ đo: cả hai ngày có thì "Đến" ≥ "Từ" ("YYYY-MM-DD" hoặc Date UTC-midnight). */
export function measureRangeError(from: string | Date | null | undefined, to: string | Date | null | undefined): string | null {
  if (!from || !to) return null;
  const f = typeof from === "string" ? from : from.toISOString().slice(0, 10);
  const t = typeof to === "string" ? to : to.toISOString().slice(0, 10);
  return t < f ? MEASURE_RANGE_ERROR : null;
}

export function isValidQuoteUrl(url: string): boolean {
  if (url.length > QUOTE_URL_MAX) return false;
  try {
    const u = new URL(url);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

// ---------- Tuổi deal ----------

const DAY_MS = 86_400_000;

/**
 * Tuổi deal (ngày, theo lịch VN): từ ngày tạo tới hôm nay; deal đã Won / Lost dừng ở ngày vào nhóm đó (wonAt / lostAt = lần
 * đầu vào nhóm, mất khi rời nhóm — thiếu thì lấy stageChangedAt). Không âm.
 */
export function dealAgeDays(
  deal: { createdAt: Date | string; status: DealStatus; wonAt?: Date | string | null; lostAt?: Date | string | null; stageChangedAt?: Date | string | null },
  now: Date = new Date(),
): number {
  const toDate = (d: Date | string) => (typeof d === "string" ? new Date(d) : d);
  const closedAt = deal.status === "WON" ? deal.wonAt ?? deal.stageChangedAt : deal.status === "LOST" ? deal.lostAt ?? deal.stageChangedAt : null;
  const end = closedAt ? toDate(closedAt) : now;
  const from = Date.parse(vnYmd(toDate(deal.createdAt)));
  const to = Date.parse(vnYmd(end));
  return Math.max(0, Math.round((to - from) / DAY_MS));
}

// ---------- Bàn giao dự án ----------

/** Tên dự án để kiểm trùng: bỏ khoảng trắng thừa, không phân biệt hoa thường. */
export function normalizeProjectName(name: string): string {
  return name.normalize("NFC").trim().replace(/\s+/g, " ").toLocaleLowerCase("vi");
}

/** Dự án trùng tên (đã chuẩn hoá) trong danh sách — không có → null. */
export function findSameNameProject<T extends { name: string }>(name: string, projects: readonly T[]): T | null {
  const key = normalizeProjectName(name);
  return key ? projects.find((p) => normalizeProjectName(p.name) === key) ?? null : null;
}

/**
 * Tên gợi ý của dự án mới khi bàn giao deal (OGS-131): "[Khách] · [Dịch vụ]". Thiếu dịch vụ → chỉ tên khách; deal chưa gắn khách → tên deal.
 */
export function handoverProjectName(customerName: string | null | undefined, serviceName: string | null | undefined, dealTitle: string): string {
  const customer = customerName?.trim();
  const service = serviceName?.trim();
  if (!customer) return dealTitle.trim();
  return service ? `${customer} · ${service}` : customer;
}

export interface HandoverValues {
  nmvTarget: number | null;
  approvedBudget: number | null;
  currency: string | null;
  measureFrom: string | null;
  measureTo: string | null;
}

export interface HandoverProjectPatch {
  nmvTarget?: number;
  approvedBudget?: number;
  budgetCurrency?: string;
  measureFrom?: string;
  measureTo?: string;
}

/**
 * Trường chép từ deal sang dự án khi bàn giao: chỉ trường deal CÓ giá trị (deal trống thì dự án giữ nguyên — dự án mới để
 * trống). Ngân sách kéo theo tiền tệ của deal.
 */
export function handoverProjectPatch(deal: HandoverValues): HandoverProjectPatch {
  const out: HandoverProjectPatch = {};
  if (deal.nmvTarget != null) out.nmvTarget = deal.nmvTarget;
  if (deal.approvedBudget != null) {
    out.approvedBudget = deal.approvedBudget;
    out.budgetCurrency = deal.currency || "VND";
  }
  if (deal.measureFrom) out.measureFrom = deal.measureFrom;
  if (deal.measureTo) out.measureTo = deal.measureTo;
  return out;
}

// ---------- Deal Thắng tự tạo dự án (OGS-142) ----------

/** Deal vừa vào nhóm Thắng (trước đó Đang mở / Thua) → tự tạo dự án. Thắng → Thắng (đổi giữa các stage Thắng) thì không. */
export function isWonTransition(before: DealStatus, after: DealStatus): boolean {
  return after === "WON" && before !== "WON";
}

/**
 * PIC của dự án tự tạo: người dùng chọn (null = để trống) → mặc định người phụ trách khách nếu còn là thành viên space → trống.
 * `chosen` undefined = không gửi (kéo thẻ / MCP / panel không hỏi PIC).
 */
export function wonProjectOwnerId(
  chosen: string | null | undefined,
  customerOwnerId: string | null | undefined,
  customerOwnerIsMember: boolean,
): string | null {
  if (chosen !== undefined) return chosen;
  return customerOwnerId && customerOwnerIsMember ? customerOwnerId : null;
}

/** Nhãn các trường dự án đang có giá trị sẽ bị số của deal ghi đè — để báo trước trong hộp thoại bàn giao. */
export function handoverOverwrites(
  project: { nmvTarget: number | null; approvedBudget: number | null; measureFrom: string | null; measureTo: string | null },
  deal: HandoverValues,
): string[] {
  const patch = handoverProjectPatch(deal);
  const out: string[] = [];
  if (patch.nmvTarget !== undefined && project.nmvTarget != null) out.push("NMV target");
  if (patch.approvedBudget !== undefined && project.approvedBudget != null) out.push("Ngân sách đã duyệt");
  if ((patch.measureFrom !== undefined && project.measureFrom) || (patch.measureTo !== undefined && project.measureTo)) out.push("Kỳ đo");
  return out;
}
