// Bộ dữ liệu giả cho test công cụ import (OGS-70): OS "có sẵn" (space CRM, stage, thành viên, phòng ban, vài bản ghi để thử
// trùng) + file nguồn giả trong ./fixtures (SALES - Khách hàng.csv, SALES - Deal.csv, HR - Nhân sự.csv) có cài sẵn các ca lỗi:
// mã trùng (trong file / với OS), mã lệch chuẩn, quan hệ thiếu, dòng "Pending/ Cancel", tên cũ của phòng ban / trạng thái.

import path from "node:path";
import { DEAL_PIPELINE_STAGES } from "@/lib/crm/deal-model";
import { IMPORT_SOURCES } from "@/lib/import/mapping";
import { emptyMemoryData, MemoryImportStore, type MemoryData, type MemoryStoreOptions } from "@/lib/import/memory-store";
import { readSourceFiles, type Table } from "@/lib/import/table-reader";
import type { SourceKey } from "@/lib/import/types";

export const FIXTURE_DIR = path.join(__dirname, "fixtures");
export const CRM_SPACE_ID = "space-crm";

/** OS giả trước khi import. */
export function fakeOsData(): MemoryData {
  const d = emptyMemoryData();
  d.spaces.push({ id: CRM_SPACE_ID, key: "CRM", name: "CRM", type: "CRM", dealTypeId: "type-deal" });
  DEAL_PIPELINE_STAGES.forEach((s, i) => d.stages.push({ id: `stage-${i}`, spaceId: CRM_SPACE_ID, name: s.name, phase: s.phase }));
  d.members.push(
    { spaceId: CRM_SPACE_ID, id: "u-lan", username: "lan.nguyen", email: null, name: "Nguyễn Lan" },
    { spaceId: CRM_SPACE_ID, id: "u-minh", username: "minh.tran", email: null, name: "Trần Minh" },
  );
  // Phòng ban có sẵn (spec G3) — tên MỚI; "Phòng R&D" cố ý không có.
  d.departments.push({ id: "dep-bod", name: "BOD" }, { id: "dep-fin", name: "FIN" }, { id: "dep-co", name: "Commercial Operation" }, { id: "dep-mkt", name: "Marketing" });
  d.jobTitles.push({ id: "jt-acc", name: "Kế toán viên" }, { id: "jt-sales", name: "Sales Executive" });
  // Bản ghi có sẵn trong OS (không do import tạo) — để thử "trùng với dữ liệu đã có".
  d.customers.set("cus-old", { id: "cus-old", spaceId: CRM_SPACE_ID, code: "CUS009", name: "Bida Có Sẵn" });
  d.deals.set("deal-old", { id: "deal-old", spaceId: CRM_SPACE_ID, dealCode: "DEAL020", customerId: "cus-old", title: "Deal có sẵn" });
  d.employees.set("emp-old", { id: "emp-old", code: "NV009", fullName: "Nhân viên có sẵn", workEmail: "co.san@ogs.vn" });
  d.counters.set(`${CRM_SPACE_ID}:CUS`, 9);
  d.counters.set(`${CRM_SPACE_ID}:DEAL`, 20);
  return d;
}

export function fakeStore(options?: MemoryStoreOptions): MemoryImportStore {
  return new MemoryImportStore(fakeOsData(), options);
}

/** File nguồn giả (đọc từ ./fixtures). */
export function fixtureFiles(sources: readonly SourceKey[] = ["SALES", "HR"]): Map<SourceKey, Map<string, Table>> {
  return new Map(sources.map((s) => [s, readSourceFiles(FIXTURE_DIR, IMPORT_SOURCES[s]).sheets]));
}
