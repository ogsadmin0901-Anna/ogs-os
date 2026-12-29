// Kiểu dữ liệu của hộp "Áp mẫu quy trình" (OGS-67) — server (src/actions/process-templates.ts) ↔ client.

export interface TemplateOption {
  templateId: string;
  /** Phiên bản mới nhất của mẫu — phiên bản sẽ áp. */
  versionId: string;
  version: number;
  name: string;
  description: string | null;
  serviceCategoryId: string | null;
  serviceCategoryName: string | null;
  stepCount: number;
}

export interface TemplateCatalog {
  templates: TemplateOption[];
  /** Giá trị của ô lọc Service Category (ngoài "Tất cả"). */
  serviceCategories: { id: string; name: string }[];
}

export interface TemplateCustomerOption {
  id: string;
  name: string;
  code: string | null;
  /** Space CRM của khách — dựng link hồ sơ khách (gợi ý "Tạo dự án cho khách này", OGS-114). */
  spaceId: string;
}

export interface TemplateProjectOption {
  id: string;
  name: string;
  code: string | null;
  spaceId: string;
  spaceName: string;
  /** Nhãn của PRJ (OGS-218) — W08 lọc dự án theo Nhãn đã chọn (PRJ chưa ghi Nhãn hiện với mọi Nhãn). */
  brandId?: string | null;
}

/** Nhãn của khách — ô "Nhãn hàng" ở W08 (OGS-215). */
export interface TemplateBrandOption {
  id: string;
  name: string;
}

export interface TemplatePreviewStep {
  /** Mã dòng: id bước; bước "mỗi sàn" (mẫu E-com) → "<id bước>@<sàn>". */
  id: string;
  /** Id bước mẫu. */
  stepId?: string;
  stepKey: string;
  title: string;
  groupName: string;
  order: number;
  offsetDays: number;
  picRole: string | null;
  /** Người làm sẽ gán (null = "Chưa giao"). */
  assignee: { id: string; name: string } | null;
  /** Việc đã tạo từ bước này trong dự án (null = chưa có). `inPeriod` = trùng khoá kỳ (OGS-215 — nhãn "Đã có trong kỳ"). */
  existing: { workItemId: string; code: string; inPeriod?: boolean } | null;
  /** ── OGS-215 (mẫu checklist): dòng cha (mục checklist = việc con của dòng cha); null = việc chính. */
  parentId?: string | null;
  platform?: "shopee" | "tiktok" | null;
  /** once | daily | weekly | monthly | campaign | event; null = mẫu cũ (Một lần). */
  cycle?: string | null;
  /** Hạn đã tính theo Ngày bắt đầu (D±n / FRI / M5) — "YYYY-MM-DD". */
  dueDay?: string;
  /** Giờ hạn "HH:mm" (mẫu E-com; mẫu cũ không có giờ). */
  dueTime?: string | null;
}

export interface TemplatePreview {
  template: { id: string; name: string; versionId: string; version: number };
  project: { id: string; name: string; code: string | null; spaceId: string; spaceName: string };
  /**
   * PIC mặc định của các bước "Phụ trách" (giao việc được trong space của dự án): OGS-131 — người phụ trách khách; khách chưa có →
   * người đang áp mẫu; null = để trống (người áp mẫu phải chọn).
   */
  lead: { id: string; name: string } | null;
  /** PIC mặc định lấy từ đâu: "customer" = người phụ trách khách, "applier" = người đang áp mẫu, "none" = để trống. */
  leadSource: "customer" | "applier" | "none";
  /** Người chọn làm PIC được (thành viên còn hoạt động của space dự án; bot AI cuối danh sách). */
  members: { id: string; name: string }[];
  steps: TemplatePreviewStep[];
  existingCount: number;
  /** Ngày bắt đầu đã dùng để tính hạn / khoá kỳ (OGS-215). */
  startDate?: string;
  /** Nhãn đã chọn (khoá chống trùng cần Nhãn). */
  brand?: { id: string; name: string } | null;
  /** Lý do không tạo được (thiếu quyền tạo việc / space không có loại Task); null = tạo được. */
  blocker: string | null;
}

export interface ApplyTemplateResult {
  created: number;
  codes: string[];
  projectId: string;
  spaceId: string;
  /** OGS-369: gửi lại cùng khoá chống trùng (bấm Áp 2 lần / mạng chập chờn) → không tạo thêm; `codes` = việc đầu của lần áp trước. */
  reused?: boolean;
}
