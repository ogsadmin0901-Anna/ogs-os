// OGS-247 — tab Tổng quan của màn Khách hàng (Mockup V6.3, Phần 2 + bản sửa): chạy cho 1 khách hoặc "Tất cả khách hàng" trong phạm vi vai.
// THUẦN — test: clients-overview-model.test.ts. Lớp DB: clients-screen-server.ts (loadClientsOverview).
//  - Thẻ số: Giá trị HĐ (= tổng Doanh thu theo HĐ các dự án đang chạy), Đã thu (+ "x% đã thu" = Đã thu ÷ Giá trị HĐ), Còn phải thu, Dự án
//    đang chạy.
//  - OGS-287: "đang chạy" (chỉ tab này) = dự án chưa kết thúc — tính cả dự án chưa có HĐ (Status trống) và Hoàn thành; bỏ Hủy / Đã thanh lý /
//    Đã kết thúc / Tạm dừng (isOverviewRunningProject — Anna chốt 26/12). Thẻ số, bảng Dự án và dòng Tổng cộng dùng chung tập này → số luôn
//    khớp danh sách người xem thấy.
//    Bảng Nhãn hàng vẫn liệt kê mọi dự án của nhãn. RUNNING_CONTRACT_STATUS giữ nguyên cho màn khác (nhãn Đang chạy — clients-info-model).
//  - Doanh thu theo HĐ = tổng giá trị HĐ + phụ lục của dự án, chưa VAT, bỏ HĐ Hủy (contractValueOf — OGS-170). Còn phải thu = Đã xuất hóa đơn
//    (gồm VAT) − Đã thu, cùng công thức công nợ Finance (loadProjectMoney).
//  - OGS-378: mỗi dự án mang thêm tiền đã thu trên hóa đơn Đặt cọc / Thu hộ (TK 3388) (loadProjectMoney — Đã thu của dự án VẪN gồm 2 khoản
//    này). Số tổng có depositReceived / collectionReceived để clientFinance tách ra (cách A); thẻ Đã thu của tab này không đổi.
//  - Đã thu / Còn phải thu chỉ người có quyền money.collected.view (CEO, Finance): không có quyền → BỎ HẲN khoá received / outstanding ở số
//    tổng, từng dự án và dòng gộp (cutCollectedMoney — OGS-170), kể cả dòng Tổng cộng.
//  - Dự án người xem không mở được (Riêng tư / space khác): KHÔNG cộng vào thẻ số / Tổng cộng, không hiện ở bảng Dự án (OGS-287 — Anna chốt:
//    ô số khớp đúng danh sách người đó thấy). Bảng Nhãn hàng chỉ đếm (hiddenProjectCount), không lộ id / mã / tên.

import { contractValueOf, cutCollectedMoney, type ContractFact } from "@/lib/crm/customer-overview-model";
import { daysRunning, PROJECT_ENDED_STATUS, type AcceptanceEntry } from "@/lib/projects/client-project-model";
import { ACCEPTED_CONTRACT_STATUSES, CONTRACT_STATUS_CODE } from "@/lib/finance/finance-catalog";
import type { Ymd } from "@/lib/calendar-time";

/** Status HĐ tính là "đang chạy" (thẻ Dự án đang chạy, trạng thái nhãn Đang chạy — G4). */
export const RUNNING_CONTRACT_STATUS = "Đang thực hiện";

/** Status HĐ KHÔNG tính là đang chạy ở tab Tổng quan (OGS-287): Hủy, Đã thanh lý, Tạm dừng (chữ cũ), Đã kết thúc. */
const OVERVIEW_NOT_RUNNING_CODES: ReadonlySet<string> = new Set(["CANCELLED", "LIQUIDATED", "PAUSED"]);
const OVERVIEW_FINISHED_STATUSES: ReadonlySet<string> = new Set([
  ...ACCEPTED_CONTRACT_STATUSES.filter((s) => OVERVIEW_NOT_RUNNING_CODES.has(CONTRACT_STATUS_CODE[s])),
  PROJECT_ENDED_STATUS,
]);

/**
 * OGS-287 — dự án "đang chạy" ở tab Tổng quan = chưa kết thúc: Status trống (chưa có HĐ) và Hoàn thành cũng tính; Hủy / Đã thanh lý /
 * Tạm dừng / Đã kết thúc thì không.
 */
export function isOverviewRunningProject(contractStatus: string | null | undefined): boolean {
  return !contractStatus || !OVERVIEW_FINISHED_STATUSES.has(contractStatus);
}

export interface OverviewClientRef {
  id: string;
  name: string;
}

export interface ClientsOverviewBrandInput {
  id: string;
  customerId: string;
  name: string;
  industry: string | null;
  channels: readonly string[];
  /** Dự án (trong danh sách dự án đang xem) thuộc nhãn này. */
  projectIds: readonly string[];
}

export interface ClientsOverviewProjectInput {
  id: string;
  spaceId: string;
  code: string | null;
  name: string;
  customerId: string;
  brandName: string | null;
  services: readonly string[];
  startDate: Ymd | null;
  /** Status HĐ của PRJ (SpaceProject.contractStatus); dự án cũ không có → Status của HĐ chính mới nhất. */
  contractStatus: string | null;
  canOpen: boolean;
  contracts: readonly ContractFact[];
  received: number;
  outstanding: number;
  /** OGS-378: phần Đã thu nằm trên hóa đơn Đặt cọc / Thu hộ (TK 3388) — đã gồm trong `received`. Bỏ trống = 0. */
  depositReceived?: number;
  collectionReceived?: number;
  acceptance: readonly AcceptanceEntry[];
}

export interface ClientsOverviewProjectRow {
  id: string;
  spaceId: string;
  code: string | null;
  name: string;
  customerName: string;
  brandName: string | null;
  services: string[];
  startDate: Ymd | null;
  daysRunning: number | null;
  contractValue: number;
  contractStatus: string | null;
  received: number;
  outstanding: number;
  acceptance: AcceptanceEntry[];
}

export interface ClientsOverviewBrandRow {
  id: string;
  customerId: string;
  customerName: string;
  name: string;
  industry: string | null;
  channels: string[];
  projects: { id: string; spaceId: string; code: string | null; name: string }[];
  hiddenProjectCount: number;
}

interface Money {
  contractValue: number;
  received: number;
  outstanding: number;
}

export interface ClientsOverviewFullTotals extends Money {
  runningProjects: number;
  /** Đã thu ÷ Giá trị HĐ (0–…); Giá trị HĐ = 0 → null. */
  receivedRatio: number | null;
  /** OGS-378: phần Đã thu trên hóa đơn Đặt cọc / Thu hộ (TK 3388) của cùng các dự án — đã gồm trong `received`. */
  depositReceived: number;
  collectionReceived: number;
}

type CutKey = "received" | "outstanding" | "receivedRatio" | "depositReceived" | "collectionReceived";
type Cut<T> = Omit<T, CutKey> & Partial<Pick<T, Extract<keyof T, CutKey>>>;

export interface ClientsOverview {
  canSeeMoney: boolean;
  totals: Cut<ClientsOverviewFullTotals>;
  brands: ClientsOverviewBrandRow[];
  projects: Cut<ClientsOverviewProjectRow>[];
}

/** Bỏ Đã thu / Còn phải thu / tỉ lệ đã thu / tiền cọc / thu hộ khi không có quyền (có quyền → giữ nguyên). */
function cutMoney<T extends object>(row: T, canSee: boolean): Cut<T & Money> {
  if (canSee) return row as Cut<T & Money>;
  const copy = cutCollectedMoney(row, false) as Record<string, unknown>;
  delete copy.receivedRatio;
  delete copy.depositReceived;
  delete copy.collectionReceived;
  return copy as Cut<T & Money>;
}

const sum = (rows: readonly Money[]): Money => ({
  contractValue: rows.reduce((s, r) => s + r.contractValue, 0),
  received: rows.reduce((s, r) => s + r.received, 0),
  outstanding: rows.reduce((s, r) => s + r.outstanding, 0),
});

/** Ghép thẻ số + bảng Nhãn hàng + bảng Dự án rồi cắt tiền theo quyền. Dự án xếp theo mã PRJ rồi tên; nhãn theo tên khách rồi tên nhãn. */
export function buildClientsOverview(input: {
  customers: readonly OverviewClientRef[];
  brands: readonly ClientsOverviewBrandInput[];
  projects: readonly ClientsOverviewProjectInput[];
  canSeeMoney: boolean;
  today: Ymd;
}): ClientsOverview {
  const customerName = new Map(input.customers.map((c) => [c.id, c.name]));
  const heldMoney = new Map(input.projects.map((p) => [p.id, { deposit: p.depositReceived ?? 0, collection: p.collectionReceived ?? 0 }]));
  const all = [...input.projects]
    .sort((a, b) => (a.code ?? "\uffff").localeCompare(b.code ?? "\uffff") || a.name.localeCompare(b.name, "vi"))
    .map((p) => ({
      canOpen: p.canOpen,
      row: {
        id: p.id,
        spaceId: p.spaceId,
        code: p.code,
        name: p.name,
        customerName: customerName.get(p.customerId) ?? "",
        brandName: p.brandName,
        services: [...p.services],
        startDate: p.startDate,
        daysRunning: daysRunning(p.startDate, input.today),
        contractValue: contractValueOf(p.contracts),
        contractStatus: p.contractStatus,
        received: p.received,
        outstanding: p.outstanding,
        acceptance: [...p.acceptance],
      } satisfies ClientsOverviewProjectRow,
    }));
  // Nhãn hàng: mọi dự án của nhãn (kể cả đã kết thúc) — như cũ.
  const openById = new Map(all.flatMap((p) => (p.canOpen ? [[p.row.id, p.row] as const] : [])));
  const hiddenIds = new Set(all.flatMap((p) => (p.canOpen ? [] : [p.row.id])));
  // Thẻ số + bảng Dự án + Tổng cộng: chỉ dự án đang chạy mà người xem mở được (OGS-287) → ô số = số dòng bảng.
  const rows = all.flatMap((p) => (p.canOpen && isOverviewRunningProject(p.row.contractStatus) ? [p.row] : []));
  const brands = input.brands
    .filter((b) => customerName.has(b.customerId))
    .map((b) => ({
      id: b.id,
      customerId: b.customerId,
      customerName: customerName.get(b.customerId) ?? "",
      name: b.name,
      industry: b.industry,
      channels: [...b.channels],
      projects: [...new Set(b.projectIds)].flatMap((id) => {
        const p = openById.get(id);
        return p ? [{ id: p.id, spaceId: p.spaceId, code: p.code, name: p.name }] : [];
      }),
      hiddenProjectCount: new Set(b.projectIds.filter((id) => hiddenIds.has(id))).size,
    }))
    .sort((a, b) => a.customerName.localeCompare(b.customerName, "vi") || a.name.localeCompare(b.name, "vi"));
  const money = sum(rows);
  const totals: ClientsOverviewFullTotals = {
    ...money,
    runningProjects: rows.length,
    receivedRatio: money.contractValue > 0 ? money.received / money.contractValue : null,
    depositReceived: rows.reduce((s, r) => s + (heldMoney.get(r.id)?.deposit ?? 0), 0),
    collectionReceived: rows.reduce((s, r) => s + (heldMoney.get(r.id)?.collection ?? 0), 0),
  };
  const see = input.canSeeMoney;
  return {
    canSeeMoney: see,
    totals: cutMoney(totals, see),
    brands,
    projects: rows.map((p) => cutMoney(p, see)),
  };
}

/**
 * OGS-358 — khối "Tài chính khách hàng" của Client 360 và khối "Tổng quan danh mục" tab Danh sách (chỉ CEO / Tài chính — người gọi chỉ gọi khi
 * có quyền tiền). MỘT chỗ duy nhất tính các ô + thanh % để 2 nơi ra cùng số.
 * OGS-378 — cách A (Anna chốt 29/12): Giá trị HĐ giữ nguyên (tổng Doanh thu theo HĐ các dự án đang chạy người xem mở được). Đã thu = tổng đã
 * thu của các dự án đó TRỪ phần đã thu trên hóa đơn Đặt cọc và Thu hộ (TK 3388) — tức chỉ tiền dịch vụ; hóa đơn dịch vụ trả bằng cọc cấn trừ
 * vẫn tính (G5 — không đếm 2 lần vì hóa đơn Đặt cọc đã bị loại). Còn phải thu = Giá trị HĐ − Đã thu. % đã thu = Đã thu ÷ Giá trị HĐ, làm
 * tròn. Tiền cọc / Thu hộ = số đã thu thật trên 2 loại hóa đơn đó (G1), hiện thành 2 dòng riêng.
 * OGS-447 (PO chốt Q1 = A, Q2 = A): Đã thu / Còn phải thu / Tiền cọc / Thu hộ lấy theo MỌI hóa đơn của khách (loadCustomerInvoiceMoney —
 * điều kiện lọc Client của tab Tài chính, kể cả hóa đơn chưa gắn hợp đồng, mỗi hóa đơn 1 lần), không còn qua dự án → hợp đồng. Còn phải thu
 * = tổng còn nợ trên các hóa đơn đó (không còn Giá trị HĐ − Đã thu — khách chưa có hợp đồng sẽ ra số âm). Giá trị HĐ giữ như cũ. Giá trị HĐ
 * = 0 → % = null (giao diện hiện "—").
 * Trang dự án và file Excel khách KHÔNG đi qua hàm này — giữ số cũ (G2).
 */
export interface ClientFinance {
  contractValue: number;
  received: number;
  outstanding: number;
  /** % đã thu (làm tròn); Giá trị HĐ = 0 → null (hiện "—"). */
  percent: number | null;
  depositReceived: number;
  collectionReceived: number;
}

/** Tiền theo hóa đơn của khách (OGS-447 — CustomerInvoiceMoney). `received` gồm cả phần Đặt cọc / Thu hộ; bỏ trống = 0. */
export interface ClientInvoiceTotals {
  received?: number;
  outstanding?: number;
  depositReceived?: number;
  collectionReceived?: number;
}

export function clientFinance(contractValue: number, invoices: ClientInvoiceTotals): ClientFinance {
  const depositReceived = invoices.depositReceived ?? 0;
  const collectionReceived = invoices.collectionReceived ?? 0;
  const received = (invoices.received ?? 0) - depositReceived - collectionReceived;
  return {
    contractValue,
    received,
    outstanding: invoices.outstanding ?? 0,
    percent: contractValue > 0 ? Math.round((received / contractValue) * 100) : null,
    depositReceived,
    collectionReceived,
  };
}

/** OGS-378 — loại hóa đơn (fin_invoice.revenue_type) tách khỏi Đã thu ở clientFinance: Đặt cọc → "deposit", Thu hộ (TK 3388) → "collection". */
export function heldMoneyKind(revenueType: string): "deposit" | "collection" | null {
  return revenueType === "DEPOSIT" ? "deposit" : revenueType === "COLLECTION_3388" ? "collection" : null;
}

/** "38% đã thu": làm tròn tới phần trăm (tối đa 100 hiển thị theo số thật — thu thừa vẫn ghi đúng). */
export function receivedPercent(ratio: number | null | undefined): number | null {
  return ratio == null ? null : Math.round(ratio * 100);
}

/**
 * Biên bản nghiệm thu (Mockup): mỗi mốc 1 tag — "Đã ký T10" (nền xám), "Chờ ký T11" (chấm cam); dự án chưa có mốc nào → "Chưa đến kỳ"
 * (nền rất nhạt).
 */
export type AcceptanceTag = { kind: "signed" | "pending"; month: number; year: number } | { kind: "notYet" };

export function acceptanceTags(entries: readonly AcceptanceEntry[]): AcceptanceTag[] {
  if (entries.length === 0) return [{ kind: "notYet" }];
  return entries.map((e) => ({ kind: e.state, month: e.month, year: e.year }));
}
