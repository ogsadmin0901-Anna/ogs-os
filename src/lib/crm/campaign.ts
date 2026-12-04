// Chiến dịch tiếp thị (docs/specs/CRM-campaign.md) — hằng số + logic thuần (thống kê, kiểm kết quả, nội dung ghi timeline).
// Không import server — dùng chung client / server / node:test.

export const CAMPAIGN_STATUSES = [
  { value: "PLANNED", label: "Sắp chạy", tone: "bg-slate-100 text-slate-700" },
  { value: "RUNNING", label: "Đang chạy", tone: "bg-blue-50 text-blue-700" },
  { value: "DONE", label: "Đã kết thúc", tone: "bg-emerald-50 text-emerald-700" },
  { value: "CANCELLED", label: "Đã huỷ", tone: "bg-red-50 text-red-700" },
] as const;
export type CampaignStatus = (typeof CAMPAIGN_STATUSES)[number]["value"];

export const CONTACT_STATUSES = [
  { value: "PENDING", label: "Chưa liên hệ", tone: "bg-slate-100 text-slate-600", dot: "#94a3b8" },
  { value: "CONTACTED", label: "Đã liên hệ", tone: "bg-sky-50 text-sky-700", dot: "#0ea5e9" },
  { value: "UNREACHABLE", label: "Không liên hệ được", tone: "bg-amber-50 text-amber-700", dot: "#f59e0b" },
  { value: "INTERESTED", label: "Có nhu cầu", tone: "bg-emerald-50 text-emerald-700", dot: "#10b981" },
  { value: "NOT_INTERESTED", label: "Không có nhu cầu", tone: "bg-red-50 text-red-700", dot: "#ef4444" },
] as const;
export type ContactStatus = (typeof CONTACT_STATUSES)[number]["value"];

export const DEFAULT_FAIL_REASONS = ["Giá cao", "Đã dùng sản phẩm bên khác", "Chưa có nhu cầu", "Không đủ ngân sách", "Đóng cửa / ngừng kinh doanh", "Khác"] as const;

const find = <T extends { value: string }>(list: readonly T[], v: string | null | undefined): T | undefined => list.find((x) => x.value === v);
export const campaignStatusInfo = (v: string | null | undefined) => find(CAMPAIGN_STATUSES, v) ?? CAMPAIGN_STATUSES[1];
export const contactStatusInfo = (v: string | null | undefined) => find(CONTACT_STATUSES, v) ?? CONTACT_STATUSES[0];
export const isContactStatus = (v: unknown): v is ContactStatus => typeof v === "string" && CONTACT_STATUSES.some((s) => s.value === v);

/**
 * Kiểm kết quả trước khi lưu. "Không có nhu cầu" bắt buộc chọn lý do; lý do chỉ đi với "Không có nhu cầu" (trạng thái khác → bỏ).
 * Trả câu lỗi hoặc null.
 */
export function contactResultError(status: ContactStatus, reasonId: string | null | undefined): string | null {
  if (status === "NOT_INTERESTED" && !reasonId) return "Chọn lý do thất bại cho khách không có nhu cầu";
  return null;
}

export interface ContactLike {
  status: string;
  dealId: string | null;
  reasonId?: string | null;
  reason?: { id: string; name: string } | null;
  assigneeId?: string | null;
}

export interface CampaignStats {
  total: number;
  /** Đã thực hiện = khác "Chưa liên hệ". */
  done: number;
  pending: number;
  byStatus: Record<ContactStatus, number>;
  /** Đã chuyển thành deal (có deal gắn). */
  converted: number;
  /** Tỉ lệ thành công = chuyển deal / đã thực hiện (0–1); chưa thực hiện ai → null. */
  successRate: number | null;
  /** Tiến độ = đã thực hiện / tổng (0–1); chưa có khách → null. */
  progress: number | null;
  /** Lý do thất bại: [tên, số khách] giảm dần. */
  reasons: { name: string; count: number }[];
}

export function campaignStats(contacts: readonly ContactLike[]): CampaignStats {
  const byStatus = Object.fromEntries(CONTACT_STATUSES.map((s) => [s.value, 0])) as Record<ContactStatus, number>;
  const reasons = new Map<string, number>();
  let converted = 0;
  for (const c of contacts) {
    const st = isContactStatus(c.status) ? c.status : "PENDING";
    byStatus[st] += 1;
    if (c.dealId) converted += 1;
    if (st === "NOT_INTERESTED") {
      const name = c.reason?.name ?? "Chưa ghi lý do";
      reasons.set(name, (reasons.get(name) ?? 0) + 1);
    }
  }
  const total = contacts.length;
  const done = total - byStatus.PENDING;
  return {
    total,
    done,
    pending: byStatus.PENDING,
    byStatus,
    converted,
    successRate: done > 0 ? converted / done : null,
    progress: total > 0 ? done / total : null,
    reasons: [...reasons].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "vi")),
  };
}

export const formatPercent = (v: number | null) => (v == null ? "—" : `${Math.round(v * 1000) / 10}%`.replace(".", ","));

/** Tiêu đề + nội dung hoạt động ghi lên thẻ khách khi đổi kết quả. */
export function activityForResult(input: {
  campaignCode: string;
  campaignName: string;
  status: ContactStatus;
  reasonName?: string | null;
  note?: string | null;
  dealLabel?: string | null;
}): { title: string; note: string | null } {
  const label = contactStatusInfo(input.status).label;
  const title = `Chiến dịch ${input.campaignCode}: ${label}`.slice(0, 200);
  const lines = [
    input.campaignName ? `Chiến dịch: ${input.campaignName}` : null,
    input.reasonName ? `Lý do: ${input.reasonName}` : null,
    input.dealLabel ? `Deal: ${input.dealLabel}` : null,
    input.note?.trim() || null,
  ].filter(Boolean);
  return { title, note: lines.length ? lines.join("\n").slice(0, 5000) : null };
}

/** Loại hoạt động ghi timeline theo kết quả (gọi được / không gọi được → CALL, còn lại NOTE). */
export const activityTypeForResult = (status: ContactStatus): "CALL" | "NOTE" =>
  status === "CONTACTED" || status === "UNREACHABLE" || status === "INTERESTED" || status === "NOT_INTERESTED" ? "CALL" : "NOTE";

// ========== Chọn khách thêm vào chiến dịch ==========

export interface PickableCustomer {
  id: string;
  code: string | null;
  name: string;
  phone: string | null;
  province: string | null;
  contactType: string;
  /** Product line khách đã dùng (CrmCustomerProductLine) — bộ lọc "Sản phẩm" (arena lọc theo "sản phẩm đã bán", trường đó đã bỏ). */
  productLineIds: string[];
  ownerId: string | null;
  leadSourceId: string | null;
}

export interface PickerFilters {
  q: string;
  provinces: string[];
  owners: string[];
  sources: string[];
  contactTypes: string[];
  /** id Product line, NONE = khách chưa có Product line nào. */
  products: string[];
}

export const EMPTY_PICKER_FILTERS: PickerFilters = { q: "", provinces: [], owners: [], sources: [], contactTypes: [], products: [] };
export const NONE = "__none";

const fold = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D").toLowerCase().trim();
const hit = (sel: string[], v: string | null | undefined) => sel.length === 0 || sel.includes(v ?? NONE);

export function filterPickable<T extends PickableCustomer>(rows: readonly T[], f: PickerFilters): T[] {
  const q = fold(f.q);
  const digits = f.q.replace(/\D/g, "");
  const provinces = f.provinces.map((p) => (p === NONE ? p : fold(p)));
  return rows.filter((r) => {
    if (q) {
      const hay = fold([r.name, r.code, r.phone, r.province].filter(Boolean).join(" "));
      const phoneHit = digits.length >= 3 && (r.phone ?? "").replace(/\D/g, "").includes(digits);
      if (!hay.includes(q) && !phoneHit) return false;
    }
    if (provinces.length && !provinces.includes(r.province ? fold(r.province) : NONE)) return false;
    if (!hit(f.owners, r.ownerId)) return false;
    if (!hit(f.sources, r.leadSourceId)) return false;
    if (!hit(f.contactTypes, r.contactType)) return false;
    if (f.products.length) {
      const has = (p: string) => (p === NONE ? r.productLineIds.length === 0 : r.productLineIds.includes(p));
      if (!f.products.some(has)) return false;
    }
    return true;
  });
}
