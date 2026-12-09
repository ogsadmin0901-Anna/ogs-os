import type { AdsFacts } from "@/lib/commerce/ads-model";

// Dữ liệu màn hình Commerce (OGS-81) — đã tính sẵn ở server; tiền = number (VND), ngày = "YYYY-MM-DD". THUẦN (chỉ kiểu).

export interface Option {
  value: string;
  label: string;
}

export interface RefName {
  id: string;
  name: string;
}

export interface ProjectRefLink extends RefName {
  code: string | null;
  spaceId: string;
}

export interface CustomerRefLink extends RefName {
  spaceId: string;
}

export interface AdsCampaignRow {
  id: string;
  name: string;
  objective: string;
  customer: CustomerRefLink | null;
  project: ProjectRefLink | null;
  pic: RefName | null;
  changeApprover: RefName | null;
  startDate: string;
  endDate: string;
  brief: string | null;
  skuText: string | null;
  cpaThresholdVnd: number | null;
  roasThreshold: number | null;
  archived: boolean;
  facts: AdsFacts;
}

export interface AdsMetricRow {
  id: string;
  date: string;
  spendVnd: number;
  attributedRevenueVnd: number;
  ordersSuccess: number;
  ordersNetAfterReturn: number | null;
  source: string;
  updatedBy: string | null;
  updatedAt: string;
}

export interface ChangeLogRow {
  id: string;
  createdAt: string;
  userName: string | null;
  action: string;
  entityType: string;
  /** Ngày của số liệu (log ADS_METRIC). */
  metricDate: string | null;
  field: string | null;
  oldValue: string | null;
  newValue: string | null;
}

export interface CommerceFilter {
  /** "YYYY-MM". */
  month: string;
  customerId: string;
  picUserId: string;
  archived: boolean;
}

export interface AdsFilterOptions {
  customers: Option[];
  pics: Option[];
  months: Option[];
}

/** Khách chọn được trong form (khách gắn ≥ 1 dự án người dùng xem được) + dự án của khách đó. */
export interface AdsCustomerOption extends Option {
  projects: Option[];
}

export interface AdsFormOptions {
  customers: AdsCustomerOption[];
  users: Option[];
}
