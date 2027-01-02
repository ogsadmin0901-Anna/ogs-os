// OGS-437 — bảng việc 1 dòng / việc dùng chung (work-v3.tsx · WorkRowsTable): My Work (Công việc V3) + bản điện thoại của tab Công việc ở
// Khách hàng, FIN, People. Chọn được cột Brand (có / không, nội dung ô); mặc định = đúng 7 cột của My Work (OGS-364). Chuỗi class viết
// nguyên văn (Tailwind chỉ sinh class thấy trong mã) — test khoá bộ mặc định của My Work: work-table-model.test.ts.

import type { WorkItemStatus } from "@prisma/client";
import type { MyWorkEntry } from "@/lib/my-work-types";
import { isV3WaitingEntry } from "@/lib/my-work-v3-model";

/** Nội dung ô Brand: "brandCustomer" = "Nhãn · Khách" (My Work — OGS-345) · "brand" = chỉ tên nhãn (Khách hàng / FIN) · null = không có cột (People). */
export type WorkTableBrand = "brandCustomer" | "brand" | null;

export interface WorkTableColumns {
  brand: WorkTableBrand;
}

/** Mặc định = My Work: ô tick · Tên việc · Brand ("Nhãn · Khách") · Status · Ưu tiên · Deadline · Mã task. */
export const WORK_TABLE_DEFAULT_COLUMNS: WorkTableColumns = { brand: "brandCustomer" };

export type WorkTableColumnKey = "keo" | "tick" | "ten" | "brand" | "status" | "uuTien" | "deadline" | "ma";

/** Thứ tự cột của bảng (có cột tay nắm "keo" khi Tự xếp — OGS-334). */
export function workTableColumnKeys(columns: WorkTableColumns, sortable = false): WorkTableColumnKey[] {
  const keys: WorkTableColumnKey[] = sortable ? ["keo"] : [];
  keys.push("tick", "ten");
  if (columns.brand) keys.push("brand");
  keys.push("status", "uuTien", "deadline", "ma");
  return keys;
}

/** Bố cục bảng: lưới cột · bề rộng tối thiểu · lớp đứng yên của ô tick / Tên việc (có / không cột tay nắm). */
export interface WorkTableLayout {
  grid: string;
  min: string;
  tick: string;
  name: string;
  /** Có cột tay nắm (Tự xếp). */
  sortable: boolean;
}

/**
 * 7 cột (OGS-364 — mockup My Task Studio): .compactTable --columns + .tableHead / .compactRow (gap 9px; ≤ 900px 7px). Không Brand: bỏ cột
 * minmax(90px,.8fr) → bề rộng tối thiểu bớt 90px + 1 khoảng cách 9px.
 */
const GRID = {
  withBrand: "grid grid-cols-[30px_minmax(190px,1.8fr)_minmax(90px,.8fr)_105px_83px_77px_108px] items-center gap-[9px] max-[900px]:gap-[7px]",
  noBrand: "grid grid-cols-[30px_minmax(190px,1.8fr)_105px_83px_77px_108px] items-center gap-[9px] max-[900px]:gap-[7px]",
} as const;
/** .compactTable min-width — hẹp hơn thì cuộn ngang trong khung .listScroll (không mất cột). */
const MIN = { withBrand: "min-w-[760px]", noBrand: "min-w-[661px]" } as const;

/**
 * OGS-351: ô tick + cột Tên việc đứng yên khi cuộn ngang. Ô tick phủ cả lề trái của dòng (-ml-[9px] pl-[9px] → 0–39px), ô Tên việc phủ
 * khoảng cách cột (từ 39px). Nền theo dòng (bg-inherit: trắng / hover / đang mở) để chữ cột khác trượt bên dưới không lộ ra.
 */
const STICKY_TICK = "sticky left-0 z-[1] -ml-[9px] self-stretch bg-inherit pl-[9px]";
const STICKY_NAME =
  "sticky left-[39px] z-[1] -ml-[9px] self-stretch bg-inherit pl-[9px] max-[900px]:-ml-[7px] max-[900px]:pl-[7px] shadow-[1px_0_0_0_#edf0ec]";

/**
 * OGS-334 — Tự xếp: thêm cột tay nắm đầu dòng (máy tính 24px; điện thoại 32px → cùng lề trái 9px thành vùng chạm ≥ 41 × 43px). Ô tay nắm
 * phủ lề trái (-ml-[9px] pl-[9px]) và cả lề trên / dưới của dòng; ô tick + Tên việc dời sang phải đúng bằng cột thêm + khoảng cách cột
 * (9px; ≤ 900px 7px) và vẫn đứng yên khi cuộn ngang. Bề rộng tối thiểu = bảng + cột thêm + 9px.
 */
const SORT_LAYOUT = {
  desk: {
    grid: {
      withBrand: "grid grid-cols-[24px_30px_minmax(190px,1.8fr)_minmax(90px,.8fr)_105px_83px_77px_108px] items-center gap-[9px] max-[900px]:gap-[7px]",
      noBrand: "grid grid-cols-[24px_30px_minmax(190px,1.8fr)_105px_83px_77px_108px] items-center gap-[9px] max-[900px]:gap-[7px]",
    },
    min: { withBrand: "min-w-[793px]", noBrand: "min-w-[694px]" },
    tick: "sticky left-[33px] z-[1] -ml-[9px] self-stretch bg-inherit pl-[9px] max-[900px]:-ml-[7px] max-[900px]:pl-[7px]",
    name: "sticky left-[72px] z-[1] -ml-[9px] self-stretch bg-inherit pl-[9px] max-[900px]:left-[70px] max-[900px]:-ml-[7px] max-[900px]:pl-[7px] shadow-[1px_0_0_0_#edf0ec]",
  },
  touch: {
    grid: {
      withBrand: "grid grid-cols-[32px_30px_minmax(190px,1.8fr)_minmax(90px,.8fr)_105px_83px_77px_108px] items-center gap-[9px] max-[900px]:gap-[7px]",
      noBrand: "grid grid-cols-[32px_30px_minmax(190px,1.8fr)_105px_83px_77px_108px] items-center gap-[9px] max-[900px]:gap-[7px]",
    },
    min: { withBrand: "min-w-[801px]", noBrand: "min-w-[702px]" },
    tick: "sticky left-[41px] z-[1] -ml-[9px] self-stretch bg-inherit pl-[9px] max-[900px]:-ml-[7px] max-[900px]:pl-[7px]",
    name: "sticky left-[80px] z-[1] -ml-[9px] self-stretch bg-inherit pl-[9px] max-[900px]:left-[78px] max-[900px]:-ml-[7px] max-[900px]:pl-[7px] shadow-[1px_0_0_0_#edf0ec]",
  },
} as const;

/** Ô tay nắm: phủ lề trái (9px) + lề trên / dưới của dòng (py-[7px]) → cả vùng đầu dòng là chỗ chạm để kéo. */
export const WORK_TABLE_STICKY_HANDLE = "sticky left-0 z-[1] -my-[7px] -ml-[9px] self-stretch bg-inherit pl-[9px]";

export function workTableLayout(columns: WorkTableColumns, sortable: boolean, touch: boolean): WorkTableLayout {
  const cols = columns.brand ? "withBrand" : "noBrand";
  if (!sortable) return { grid: GRID[cols], min: MIN[cols], tick: STICKY_TICK, name: STICKY_NAME, sortable };
  const l = touch ? SORT_LAYOUT.touch : SORT_LAYOUT.desk;
  return { grid: l.grid[cols], min: l.min[cols], tick: l.tick, name: l.name, sortable };
}

/**
 * Trạng thái hiện ở ô Status. My Work (mặc định): đúng trạng thái của việc. Tab Công việc Khách hàng / FIN / People (`waitingAsBlocked`):
 * việc cha có cờ chờ (luật thẻ Đang chờ của V3 — isV3WaitingEntry) hiện "Đang chờ" (BLOCKED) như bảng máy tính, thẻ số và ô lọc của tab.
 */
export function workRowStatus(entry: Pick<MyWorkEntry, "kind" | "status" | "waiting">, waitingAsBlocked: boolean): WorkItemStatus {
  if (waitingAsBlocked && entry.kind === "item" && isV3WaitingEntry(entry)) return "BLOCKED";
  return entry.status;
}

/** Số trên nút "Bộ lọc" (tab Công việc Khách hàng / FIN / People trên điện thoại): số ô lọc đang khác mặc định. */
export function countChangedFilters(pairs: readonly (readonly [current: string, fallback: string])[]): number {
  return pairs.filter(([current, fallback]) => current !== fallback).length;
}
