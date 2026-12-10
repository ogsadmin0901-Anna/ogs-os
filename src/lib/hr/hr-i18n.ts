import { catalogNameKey } from "@/lib/hr/hr-model";

// Tên song ngữ của 4 loại nhân sự nạp sẵn (OGS-89). Chữ giao diện của Nhân sự nằm ở messages/*.json (OGS-73 — cây
// `components.hr.*` và `common.hrText`); ngôn ngữ = lựa chọn chung VI | EN của người dùng. Tên phòng, chức danh, cấp bậc giữ
// nguyên ở cả 2 ngôn ngữ (dữ liệu nhập).

export const HR_LOCALES = ["vi", "en"] as const;
export type HrLocale = (typeof HR_LOCALES)[number];

export function toHrLocale(value: unknown): HrLocale {
  return value === "en" ? "en" : "vi";
}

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

/** Tên Loại nhân sự theo ngôn ngữ: 4 tên nạp sẵn có bản dịch, tên khác giữ nguyên. */
export function employeeTypeLabel(name: string, locale: HrLocale): string {
  return EMPLOYEE_TYPE_NAMES[locale][catalogNameKey(name)] ?? name;
}
