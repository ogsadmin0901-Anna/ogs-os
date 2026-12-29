// OGS-299 — số liệu chỉ đọc cho cột thêm của tab Danh sách trên máy tính: Ngành, Số nhãn, Số dự án đang chạy. THUẦN — test:
// clients-list-stats-model.test.ts. Lớp DB: clients-screen-server.ts (loadClientListRows — truy vấn gộp cho cả danh sách, không từng khách).
//  - Ngành = ngành của các nhãn đang dùng (bỏ nhãn lưu trữ), không trùng, xếp theo tên.
//  - Số nhãn = số nhãn đang dùng.
//  - Số dự án đang chạy = dự án gắn khách mà người xem mở được, "đang chạy" cùng luật thẻ số tab Tổng quan (isOverviewRunningProject):
//    Status HĐ của dự án, trống thì lấy Status HĐ chính mới nhất (latestMainContract — như projectContractStatus).
//  - OGS-357: Tên nhãn = tên các nhãn đang dùng, không trùng, xếp theo tên (cột Nhãn + ô Tìm của tab Danh sách V3).

import { isOverviewRunningProject } from "@/lib/crm/clients-overview-model";
import { latestMainContract, type ContractFact } from "@/lib/crm/customer-overview-model";

export interface ClientListStats {
  industries: string[];
  /** OGS-357: tên các nhãn đang dùng. */
  brandNames: string[];
  brandCount: number;
  runningProjectCount: number;
}

export const EMPTY_CLIENT_LIST_STATS: ClientListStats = { industries: [], brandNames: [], brandCount: 0, runningProjectCount: 0 };

const viSort = (values: Iterable<string>) => [...values].sort((a, b) => a.localeCompare(b, "vi"));

export function buildClientListStats(input: {
  /** Nhãn đang dùng của các khách. */
  brands: readonly { customerId: string; industry: string | null; name?: string | null }[];
  /** Dự án gắn khách mà người xem mở được (contractStatus = Status HĐ lưu ở dự án). */
  links: readonly { customerId: string; projectId: string; contractStatus: string | null }[];
  /** HĐ của các dự án chưa có Status HĐ — để lấy Status HĐ chính mới nhất. */
  contracts: readonly (Pick<ContractFact, "id" | "kind" | "status" | "signedDate" | "createdAt"> & { projectId: string })[];
}): Map<string, ClientListStats> {
  const out = new Map<string, { industries: Set<string>; brandNames: Set<string>; brandCount: number; projects: Set<string> }>();
  const of = (id: string) => {
    let s = out.get(id);
    if (!s) out.set(id, (s = { industries: new Set(), brandNames: new Set(), brandCount: 0, projects: new Set() }));
    return s;
  };
  for (const b of input.brands) {
    const s = of(b.customerId);
    s.brandCount += 1;
    const industry = b.industry?.trim();
    if (industry) s.industries.add(industry);
    const brand = b.name?.trim();
    if (brand) s.brandNames.add(brand);
  }
  const contractsOf = new Map<string, (typeof input.contracts)[number][]>();
  for (const c of input.contracts) contractsOf.set(c.projectId, [...(contractsOf.get(c.projectId) ?? []), c]);
  for (const l of input.links) {
    const status = l.contractStatus ?? latestMainContract(contractsOf.get(l.projectId) ?? [])?.status ?? null;
    const s = of(l.customerId);
    if (isOverviewRunningProject(status)) s.projects.add(l.projectId);
  }
  return new Map(
    [...out].map(([id, s]) => [
      id,
      { industries: viSort(s.industries), brandNames: viSort(s.brandNames), brandCount: s.brandCount, runningProjectCount: s.projects.size },
    ]),
  );
}
