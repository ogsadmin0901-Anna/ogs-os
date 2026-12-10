// Chỗ ghi / đọc DB của công cụ import (OGS-70). Khung (engine.ts) và bộ nhập từng nguồn chỉ gọi qua giao diện này:
// - prisma-store.ts: DB thật (PostgreSQL qua Prisma) — dùng cho lệnh npm run import:legacy / import:rollback.
// - memory-store.ts: DB giả trong bộ nhớ — dùng cho test tự động (chạy thử / chạy lại / hoàn tác).

import type { BatchStatus, BatchSummary, EntityType, SourceKey } from "@/lib/import/types";
import type { ContractTypeValue } from "@/lib/import/mapping";

export interface BatchRow {
  id: string;
  code: string;
  sources: string[];
  status: BatchStatus;
  startedAt: Date;
  finishedAt: Date | null;
  rolledBackAt: Date | null;
  createdBy: string;
  summary: BatchSummary | null;
  /** OGS-92: null = lô lệnh OGS-70; "CUSTOMERS_ONLY" = lô màn Nhập khách. */
  kind?: string | null;
  spaceId?: string | null;
}

export interface NewRecord {
  source: SourceKey;
  sheet: string;
  sourceKey: string;
  entityType: EntityType;
  entityId: string;
}

export type StagePhase = "LEAD" | "QUALIFIED" | "WON" | "LOST";

export interface CrmSpaceRef {
  spaceId: string;
  label: string;
  dealTypeId: string;
}

export interface SalesContext {
  stages: { id: string; name: string; phase: StagePhase }[];
  /** Thành viên space CRM (người thật) — ghép cột "Người phụ trách" theo username / email / tên. */
  members: { id: string; username: string; email: string | null; name: string }[];
  /** Mọi khách của space (kể cả khách lô trước đã nhập). */
  customers: { id: string; code: string | null; name: string }[];
  /** Mọi mã deal đang dùng trong space. */
  dealCodes: string[];
}

export interface CustomerInput {
  spaceId: string;
  code: string;
  name: string;
  phone: string | null;
  email: string | null;
  company: string | null;
  address: string | null;
  province: string | null;
  ownerId: string | null;
}

export interface DealInput {
  spaceId: string;
  dealTypeId: string;
  code: string;
  title: string;
  description: string | null;
  customerId: string;
  value: number | null;
  /** "YYYY-MM-DD" */
  leadDate: string;
  stageId: string;
  phase: StagePhase;
  lossReason: string | null;
  ownerId: string | null;
}

export interface HrContext {
  departments: { id: string; name: string }[];
  jobTitles: { id: string; name: string }[];
  /** Mọi hồ sơ nhân viên đang có (mã + email công ty) — chặn trùng. */
  employees: { code: string | null; workEmail: string | null }[];
}

export interface EmployeeInput {
  code: string;
  fullName: string;
  workEmail: string | null;
  departmentId: string;
  jobTitleId: string | null;
  status: "PROBATION" | "ACTIVE" | "RESIGNED";
  startDate: string | null;
}

export interface ContractInput {
  employeeId: string;
  type: ContractTypeValue;
  number: string | null;
  startDate: string;
  endDate: string | null;
  note: string | null;
}

/** Thao tác trong 1 transaction (1 nguồn = 1 transaction: lỗi giữa chừng → huỷ hết phần đã ghi của nguồn). */
export interface ImportTx {
  /** sourceKey → entityId của các dòng đã nhập ở lô CHƯA hoàn tác. */
  activeKeys(source: SourceKey, sheet: string, entityType: EntityType): Promise<Map<string, string>>;
  addRecords(batchId: string, records: readonly NewRecord[]): Promise<void>;
  /** Chụp dấu nội dung (md5) các bản ghi lô vừa tạo — hoàn tác so lại để biết đã bị sửa chưa. Gọi SAU khi ghi xong nguồn. */
  sealRecords(batchId: string, source: SourceKey): Promise<void>;

  salesContext(space: CrmSpaceRef): Promise<SalesContext>;
  createCustomer(input: CustomerInput): Promise<string>;
  createDeal(input: DealInput): Promise<string>;
  /** Bộ đếm mã (crm_code_counter) lên ít nhất `value` — không bao giờ lùi. */
  raiseCounter(spaceId: string, key: "CUS" | "DEAL", value: number): Promise<void>;
  /** Đọc lại giá trị + ngày nhận lead của deal đã ghi (đối soát tổng tiền). */
  dealValues(ids: readonly string[]): Promise<{ leadDate: string | null; value: number | null }[]>;

  hrContext(): Promise<HrContext>;
  createEmployee(input: EmployeeInput): Promise<string>;
  createContract(input: ContractInput): Promise<string>;
}

export interface RollbackBlocker {
  entityType: EntityType;
  entityId: string;
  source: string;
  sheet: string;
  sourceKey: string;
  reason: string;
}

export interface RollbackOutcome {
  /** Có bản ghi chặn → KHÔNG xoá gì. */
  blockers: RollbackBlocker[];
  deleted: Partial<Record<EntityType, number>>;
  /** Bản ghi của lô đã bị ai đó xoá trước — bỏ qua. */
  alreadyGone: number;
}

export interface ImportStore {
  /** Space CRM nhận khách / deal: theo key / id; bỏ trống → space CRM duy nhất. Lỗi → chuỗi lý do. */
  resolveCrmSpace(ref: string | null): Promise<CrmSpaceRef | string>;
  createBatch(input: { sources: readonly SourceKey[]; createdBy: string; now: Date }): Promise<BatchRow>;
  updateBatch(id: string, patch: { status: BatchStatus; finishedAt?: Date | null; rolledBackAt?: Date | null; summary?: BatchSummary }): Promise<void>;
  findBatch(code: string): Promise<BatchRow | null>;
  transaction<T>(fn: (tx: ImportTx) => Promise<T>): Promise<T>;
  /**
   * Hoàn tác cả lô trong 1 transaction: có bản ghi chặn → không xoá gì; không → xoá hết, đánh dấu dòng liên kết hết hiệu lực.
   * `by` = id người bấm Hoàn tác (màn Nhập khách OGS-92); lệnh OGS-70 không truyền.
   */
  rollback(batchId: string, now: Date, by?: string | null): Promise<RollbackOutcome>;
}

/** Thứ tự xoá khi hoàn tác: bản ghi con trước, bản ghi cha sau. */
export const ROLLBACK_ORDER: readonly EntityType[] = [
  "EMPLOYEE_CONTRACT", "DEAL", "PROJECT_CUSTOMER", "PROJECT", "EMPLOYEE", "CUSTOMER_CONTACT", "CUSTOMER",
];

export const ENTITY_LABEL: Record<EntityType, string> = {
  CUSTOMER: "Khách hàng",
  CUSTOMER_CONTACT: "Đầu mối",
  DEAL: "Deal",
  EMPLOYEE: "Nhân sự",
  EMPLOYEE_CONTRACT: "Hợp đồng",
  PROJECT: "Dự án",
  PROJECT_CUSTOMER: "Liên kết khách–dự án",
};
