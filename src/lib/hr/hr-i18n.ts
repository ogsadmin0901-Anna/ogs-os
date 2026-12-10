import { catalogNameKey } from "@/lib/hr/hr-model";

// Chữ song ngữ VI / EN của phần MỚI ở Nhân sự (OGS-89): ô Loại nhân sự, "Xem tất cả" ở ô Chức danh, tên 4 loại nhân sự nạp sẵn.
// THUẦN — dùng chung server + client; test: hr-i18n.test.ts (khoá vi ↔ en khớp). Phần còn lại của module Nhân sự vẫn viết thẳng
// tiếng Việt — OGS-73 chuyển cả module sang bộ chữ chung (messages/*.json): chép HR_TEXT vào cây `hr`, đổi hrText → useTranslations.
// Ngôn ngữ theo cookie `ogs_locale` (cùng cookie OGS-73 / Company Hub). Tên phòng, chức danh, cấp bậc giữ tiếng Anh ở cả 2 ngôn ngữ.

export const HR_LOCALES = ["vi", "en"] as const;
export type HrLocale = (typeof HR_LOCALES)[number];
export const HR_LOCALE_COOKIE = "ogs_locale";

export function normalizeHrLocale(value: unknown): HrLocale {
  return value === "en" ? "en" : "vi";
}

const vi = {
  employeeType: "Loại nhân sự",
  employeeTypeNone: "— Chưa chọn —",
  employeeTypeCatalogHint: "Hình thức làm việc của nhân sự (khác loại hợp đồng).",
  showAllTitles: "Xem tất cả chức danh",
  showAllTitlesCount: "Xem tất cả chức danh (thêm {count})",
  onlyDepartmentTitles: "Chỉ chức danh của {department}",
  departmentTitlesHint: "Đang hiện chức danh của {department}",
  allTitlesHint: "Đang hiện tất cả chức danh",
  noTitleInDepartment: "Phòng này chưa có chức danh — bấm “Xem tất cả chức danh”",
  titleDepartment: "Phòng ban",
  titleDepartmentNone: "— Chưa gắn phòng —",
  titleDepartmentHint: "Ô Chức danh ở hồ sơ ưu tiên chức danh của phòng đang chọn. Không bắt buộc.",
  titleNoDepartmentGroup: "Chưa gắn phòng",
  jobTitleCatalogHint: "Gắn phòng ban để ô Chức danh ở hồ sơ lọc theo phòng. ",
} as const;

export type HrTextKey = keyof typeof vi;

const en: Record<HrTextKey, string> = {
  employeeType: "Employee type",
  employeeTypeNone: "— Not selected —",
  employeeTypeCatalogHint: "How the person works with the company (not the contract type).",
  showAllTitles: "Show all job titles",
  showAllTitlesCount: "Show all job titles ({count} more)",
  onlyDepartmentTitles: "Only {department} job titles",
  departmentTitlesHint: "Showing {department} job titles",
  allTitlesHint: "Showing all job titles",
  noTitleInDepartment: "This department has no job titles yet — click “Show all job titles”",
  titleDepartment: "Department",
  titleDepartmentNone: "— No department —",
  titleDepartmentHint: "The Job title field on the profile shows titles of the selected department first. Optional.",
  titleNoDepartmentGroup: "No department",
  jobTitleCatalogHint: "Link a department so the profile's Job title field filters by department. ",
};

export const HR_TEXT: Record<HrLocale, Record<HrTextKey, string>> = { vi, en };

/** Tên hiển thị của 4 loại nhân sự nạp sẵn (khoá = catalogNameKey của tên nạp sẵn). Tên HR tự đặt → hiện đúng tên đã lưu. */
export const EMPLOYEE_TYPE_NAMES: Record<HrLocale, Record<string, string>> = {
  vi: {
    "full time": "Toàn thời gian",
    founder: "Nhà sáng lập",
    freelancer: "Cộng tác tự do",
    internship: "Thực tập",
  },
  en: {
    "full time": "Full time",
    founder: "Founder",
    freelancer: "Freelancer",
    internship: "Internship",
  },
};

export type HrT = (key: HrTextKey, vars?: Record<string, string | number>) => string;

export function hrText(locale: HrLocale): HrT {
  const table = HR_TEXT[locale] ?? HR_TEXT.vi;
  return (key, vars) => {
    const raw = table[key] ?? HR_TEXT.vi[key] ?? key;
    if (!vars) return raw;
    return raw.replace(/\{(\w+)\}/g, (m, name: string) => (name in vars ? String(vars[name]) : m));
  };
}

/** Tên Loại nhân sự theo ngôn ngữ: 4 tên nạp sẵn có bản dịch, tên khác giữ nguyên. */
export function employeeTypeLabel(name: string, locale: HrLocale): string {
  return EMPLOYEE_TYPE_NAMES[locale][catalogNameKey(name)] ?? name;
}
