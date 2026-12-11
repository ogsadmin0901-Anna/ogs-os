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
}

export interface TemplatePreviewStep {
  id: string;
  stepKey: string;
  title: string;
  groupName: string;
  order: number;
  offsetDays: number;
  picRole: string | null;
  /** Người làm sẽ gán (null = "Chưa giao"). */
  assignee: { id: string; name: string } | null;
  /** Việc đã tạo từ bước này trong dự án (null = chưa có). */
  existing: { workItemId: string; code: string } | null;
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
  /** Nhóm việc (Epic) của dự án (thứ tự sortOrder); `title` = tên nhóm (so với tên mẫu để chọn mặc định). */
  epics: { id: string; label: string; title: string }[];
  /** Tạo được nhóm việc mới theo tên mẫu (space có loại Epic, dự án chưa đủ số nhóm tối đa). */
  canCreateEpic: boolean;
  steps: TemplatePreviewStep[];
  existingCount: number;
  /** Lý do không tạo được (thiếu quyền tạo việc / space không có loại Task); null = tạo được. */
  blocker: string | null;
}

export interface ApplyTemplateResult {
  created: number;
  codes: string[];
  projectId: string;
  spaceId: string;
}
