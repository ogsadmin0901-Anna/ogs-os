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
  /** Người phụ trách dự án còn là thành viên space (PIC "Phụ trách dự án"); null = để trống. */
  lead: { id: string; name: string } | null;
  /** Epic của dự án (thứ tự sortOrder) — Epic đầu là mặc định. */
  epics: { id: string; label: string }[];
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
