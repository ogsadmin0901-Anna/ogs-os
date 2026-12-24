// OGS-247 — tab Tổng quan của màn Khách hàng (Mockup V6.3, Phần 2 + bản sửa): chạy cho 1 khách hoặc "Tất cả khách hàng" trong phạm vi vai.
// THUẦN — test: clients-overview-model.test.ts. Lớp DB: clients-screen-server.ts (loadClientsOverview).
//  - Thẻ số: Giá trị HĐ (= tổng Doanh thu theo HĐ các dự án đang xem), Đã thu (+ "x% đã thu" = Đã thu ÷ Giá trị HĐ), Còn phải thu, Dự án
//    đang chạy (Status HĐ = "Đang thực hiện").
//  - Doanh thu theo HĐ = tổng giá trị HĐ + phụ lục của dự án, chưa VAT, bỏ HĐ Hủy (contractValueOf — OGS-170). Còn phải thu = Đã xuất hóa đơn
//    (gồm VAT) − Đã thu, cùng công thức công nợ Finance (loadProjectMoney).
//  - Đã thu / Còn phải thu chỉ người có quyền money.collected.view (CEO, Finance): không có quyền → BỎ HẲN khoá received / outstanding ở số
//    tổng, từng dự án và dòng gộp (cutCollectedMoney — OGS-170), kể cả dòng Tổng cộng.
//  - Dự án người xem không mở được (Riêng tư / space khác): vẫn cộng vào số tổng, gộp thành 1 dòng chỉ có số đếm + tiền (không id / mã / tên).

import { contractValueOf, cutCollectedMoney, type ContractFact } from "@/lib/crm/customer-overview-model";
import { daysRunning, type AcceptanceEntry } from "@/lib/projects/client-project-model";
import type { Ymd } from "@/lib/calendar-time";

/** Status HĐ tính là "đang chạy" (thẻ Dự án đang chạy, trạng thái nhãn Đang chạy — G4). */
export const RUNNING_CONTRACT_STATUS = "Đang thực hiện";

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
}

type Cut<T> = Omit<T, "received" | "outstanding" | "receivedRatio"> & Partial<Pick<T, Extract<keyof T, "received" | "outstanding" | "receivedRatio">>>;

export interface ClientsOverview {
  canSeeMoney: boolean;
  totals: Cut<ClientsOverviewFullTotals>;
  brands: ClientsOverviewBrandRow[];
  projects: Cut<ClientsOverviewProjectRow>[];
  hiddenProjects: (Cut<Money> & { count: number }) | null;
}

/** Bỏ Đã thu / Còn phải thu / tỉ lệ đã thu khi không có quyền (có quyền → giữ nguyên). */
function cutMoney<T extends object>(row: T, canSee: boolean): Cut<T & Money> {
  if (canSee) return row as Cut<T & Money>;
  const copy = cutCollectedMoney(row, false) as Record<string, unknown>;
  delete copy.receivedRatio;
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
  const rows = all.map((p) => p.row);
  const open = all.flatMap((p) => (p.canOpen ? [p.row] : []));
  const hidden = all.flatMap((p) => (p.canOpen ? [] : [p.row]));
  const openById = new Map(open.map((p) => [p.id, p]));
  const hiddenIds = new Set(hidden.map((p) => p.id));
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
    runningProjects: rows.filter((p) => p.contractStatus === RUNNING_CONTRACT_STATUS).length,
    receivedRatio: money.contractValue > 0 ? money.received / money.contractValue : null,
  };
  const see = input.canSeeMoney;
  return {
    canSeeMoney: see,
    totals: cutMoney(totals, see),
    brands,
    projects: open.map((p) => cutMoney(p, see)),
    hiddenProjects: hidden.length > 0 ? { count: hidden.length, ...cutMoney(sum(hidden), see) } : null,
  };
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
