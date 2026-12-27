import type { CommerceOpsType } from "@/lib/commerce/commerce-catalog";
import type { DetailsByType, FieldErrors } from "@/lib/commerce/commerce-ops-model";

// Dữ liệu màn hình hồ sơ vận hành Commerce (OGS-80) — server (src/actions/commerce-ops.ts) ↔ client. THUẦN (chỉ kiểu).

export interface Option {
  value: string;
  label: string;
}

export interface OpsCustomerRef {
  id: string;
  name: string;
  /** Mã CUS (null với khách cũ chưa có mã). */
  code: string | null;
}

export interface OpsProjectRef {
  id: string;
  name: string;
  /** Mã PRJ. */
  code: string | null;
  spaceId: string;
}

interface OpsRecordBase {
  id: string;
  name: string;
  customer: OpsCustomerRef | null;
  project: OpsProjectRef | null;
  pic: { id: string; name: string } | null;
  /** OGS-292: dự án không gắn với khách của hồ sơ (dữ liệu cũ) → cảnh báo "Dự án không thuộc khách này"; dữ liệu giữ nguyên. */
  projectMismatch: boolean;
  archived: boolean;
  updatedAt: string;
}

export type OpsRecordRow = { [K in CommerceOpsType]: OpsRecordBase & { type: K; details: DetailsByType[K] } }[CommerceOpsType];

export interface OpsFilterOptions {
  customers: Option[];
  projects: Option[];
  pics: Option[];
}

export interface OpsListResult {
  rows: OpsRecordRow[];
  /** Lựa chọn của ô lọc = khách / dự án / PIC có hồ sơ ở tab này. */
  options: OpsFilterOptions;
  /** Số hồ sơ của tab khi bỏ lọc khách / dự án / PIC (phân biệt "Chưa có hồ sơ" với "Không có kết quả"). */
  totalUnfiltered: number;
}

/** Lựa chọn của form: khách / dự án người dùng XEM được, người = nhân viên thật đang hoạt động. */
export interface OpsFormOptions {
  customers: Option[];
  projects: Option[];
  users: Option[];
  /** OGS-292: dự án đã gắn của từng khách (customerId → projectId[]) — ô Dự án của hồ sơ Vận hành thương mại chỉ liệt kê dự án của khách đang chọn. */
  customerProjects: Record<string, string[]>;
}

export type OpsSaveResult = { ok: true; id: string } | { ok: false; fieldErrors: FieldErrors };
