// OGS-302 — tab "Working File" của trang Tài chính (/finance?tab=files) và trang Nhân sự (/hr/files): bảng link file (Drive, Sheet,
// Slides…) cấu trúc như Working link của khách (OGS-271 / OGS-285), KHÔNG gắn khách — thay bằng cột chọn Nhóm để lọc. THUẦN (server +
// client + test) — test: working-file-model.test.ts. Lớp DB: working-file-server.ts. Thao tác ghi: src/actions/working-files.ts (dòng) +
// working-file-columns.ts (cột). Luật ô / cột / lọc dùng lại customer-working-link-model.ts + customer-working-link-column-model.ts.
//  - 2 danh sách riêng (PO chốt Q2): Tài chính (FINANCE) và Nhân sự (HR), mỗi khu 1 bộ cột riêng.
//  - Quyền (PO chốt Q1, Q4 — file lương không lộ). Máy chủ kiểm ở MỌI action đọc và ghi, không chỉ ẩn tab:
//      Thấy tab, xem / thêm / sửa / đóng link, Sửa cột: CEO (vai v63_ceo) hoặc vai gộp Tài chính & Nhân sự (v63_finppl). Mọi vai khác
//      (Admin hệ thống, Kế toán, vai Tài chính riêng, vai Nhân sự riêng, nhân viên, bot) không thấy, kể cả khi có quyền finance / hr.
//      Xoá link: CEO hoặc người đã thêm link (người thêm vẫn phải còn quyền xem).
//  - Source (Internal / External) là cột chọn bình thường (key null — sửa / xoá được), không có luật ẩn dòng (PO chốt Q3).

import type { WorkingLinkColumn } from "@/lib/crm/customer-working-link-column-model";

export const WORKING_FILE_AREAS = ["finance", "hr"] as const;
export type WorkingFileArea = (typeof WORKING_FILE_AREAS)[number];
export const isWorkingFileArea = (v: unknown): v is WorkingFileArea => typeof v === "string" && (WORKING_FILE_AREAS as readonly string[]).includes(v);

/** Khu → giá trị enum OfficeWorkingFileArea trong DB. */
export const WORKING_FILE_AREA_DB = { finance: "FINANCE", hr: "HR" } as const satisfies Record<WorkingFileArea, string>;

/** Trang có tab của từng khu (để làm mới sau khi ghi). */
export const WORKING_FILE_PATH = { finance: "/finance", hr: "/hr/files" } as const satisfies Record<WorkingFileArea, string>;

export const WORKING_FILE_MSG = {
  denied: "Chỉ CEO và vai Tài chính & Nhân sự xem được Working File",
  notFound: "Không tìm thấy file này — tải lại trang",
  deleteDenied: "Chỉ CEO hoặc người thêm xoá được file này",
  // OGS-396 — bản FIN Studio V4 của khu Tài chính.
  columnsCeoOnly: "Chỉ CEO thêm, đổi tên hay xoá cột của Working File Tài chính",
  typeLocked: "Cột Type của Working File Tài chính không xoá được",
  columnPrefInvalid: "Danh sách cột không hợp lệ — tải lại trang",
  // OGS-431 — cột Brand của Working File Tài chính.
  brandLocked: "Cột Brand của Working File Tài chính không xoá được",
  brandInvalid: "Brand này không còn dùng — chọn Brand khác hoặc để trống",
  // OGS-424 — bản People Studio của khu Nhân sự.
  duplicate: "Link này đã có",
  salaryDenied: "Chỉ người có quyền xem lương mới thêm hoặc đổi file sang loại Lương",
  columnsCeoOnlyHr: "Chỉ CEO thêm, đổi tên hay xoá cột của Working File Nhân sự",
  typeLockedHr: "Cột Type của Working File Nhân sự không xoá hay đổi kiểu được",
} as const;

// ---------- Quyền ----------

/** Key role của CEO (V6.3) và vai gộp Tài chính & Nhân sự — ĐÚNG 2 vai này, không gồm vai Tài chính / Nhân sự riêng. */
export const WORKING_FILE_CEO_ROLE = "v63_ceo";
export const WORKING_FILE_FINPPL_ROLE = "v63_finppl";

/** Người gọi (vai đọc lại từ DB mỗi lượt ở máy chủ). */
export interface WorkingFileActor {
  userId: string;
  /** Có vai CEO (v63_ceo). Admin hệ thống không tự tính là CEO. */
  isCeo: boolean;
  /** Có vai gộp Tài chính & Nhân sự (v63_finppl). */
  isFinPpl: boolean;
}

/**
 * Vai của người gọi từ dữ liệu DB: tài khoản hệ thống (bot, User.role SYSTEM) không bao giờ có quyền; còn lại xét key role được gán.
 * Không xét User.role ADMIN, quyền finance.* / hr.* hay vai cũ (Kế toán, HR…).
 */
export function workingFileActorOf(userId: string, userRole: string | null | undefined, roleKeys: readonly string[]): WorkingFileActor {
  const human = !!userRole && userRole !== "SYSTEM";
  return {
    userId,
    isCeo: human && roleKeys.includes(WORKING_FILE_CEO_ROLE),
    isFinPpl: human && roleKeys.includes(WORKING_FILE_FINPPL_ROLE),
  };
}

/** Thấy tab, xem, thêm, sửa, đóng link, Sửa cột (cả 2 khu). */
export const canAccessWorkingFiles = (actor: WorkingFileActor): boolean => actor.isCeo || actor.isFinPpl;

/** Xoá: CEO hoặc người đã thêm link — phải còn quyền xem. */
export function canDeleteWorkingFile(actor: WorkingFileActor, file: { createdById: string | null }): boolean {
  if (!canAccessWorkingFiles(actor)) return false;
  return actor.isCeo || (file.createdById !== null && file.createdById === actor.userId);
}

// ---------- 6 cột mặc định mỗi khu (id cố định, trùng prisma/sql/2026-12-26-ogs302-working-file.sql) ----------

const AREA_PREFIX = { finance: "fin", hr: "hr" } as const satisfies Record<WorkingFileArea, string>;

// i18n-ignore — tên cột / lựa chọn là dữ liệu lưu DB (người dùng đổi được ở Sửa cột), giữ như bảng Working link của khách.
const GROUP_OPTIONS: Readonly<Record<WorkingFileArea, WorkingLinkColumn["options"]>> = {
  finance: [
    { id: "wfo_fin_grp_invoice", name: "Hóa đơn", color: "orange" }, // i18n-ignore
    { id: "wfo_fin_grp_tax", name: "Thuế", color: "red" }, // i18n-ignore
    { id: "wfo_fin_grp_contract", name: "Hợp đồng", color: "blue" }, // i18n-ignore
    { id: "wfo_fin_grp_bank", name: "Ngân hàng", color: "green" }, // i18n-ignore
  ],
  hr: [
    { id: "wfo_hr_grp_payroll", name: "Lương", color: "green" }, // i18n-ignore
    { id: "wfo_hr_grp_labor_contract", name: "Hợp đồng lao động", color: "blue" }, // i18n-ignore
    { id: "wfo_hr_grp_insurance", name: "BHXH", color: "purple" }, // i18n-ignore
  ],
};

/** 6 cột mặc định của 1 khu: Name · URL · Nhóm · Source · Status · Created time. */
export function defaultWorkingFileColumns(area: WorkingFileArea): WorkingLinkColumn[] {
  const p = AREA_PREFIX[area];
  return [
    { id: `wfc_${p}_name`, key: "name", name: "Name", type: "TEXT", position: 0, hidden: false, options: [] },
    { id: `wfc_${p}_url`, key: "url", name: "URL", type: "URL", position: 1, hidden: false, options: [] },
    { id: `wfc_${p}_group`, key: "group", name: "Nhóm", type: "SELECT", position: 2, hidden: false, options: GROUP_OPTIONS[area].map((o) => ({ ...o })) }, // i18n-ignore
    {
      id: `wfc_${p}_source`,
      key: null,
      name: "Source",
      type: "SELECT",
      position: 3,
      hidden: false,
      options: [
        { id: `wfo_${p}_src_internal`, name: "Internal", color: "red" },
        { id: `wfo_${p}_src_external`, name: "External", color: "blue" },
      ],
    },
    {
      id: `wfc_${p}_status`,
      key: "status",
      name: "Status",
      type: "SELECT",
      position: 4,
      hidden: false,
      options: [
        { id: `wfo_${p}_st_active`, name: "Active", color: "green", key: "active" },
        { id: `wfo_${p}_st_closed`, name: "Closed", color: "gray", key: "closed" },
      ],
    },
    { id: `wfc_${p}_created`, key: "created_time", name: "Created time", type: "CREATED_TIME", position: 5, hidden: false, options: [] },
  ];
}
