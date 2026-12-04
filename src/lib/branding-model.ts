// Cài đặt giao diện (OGS-9): tên ứng dụng, logo, màu chủ đạo. THUẦN (không DB / mạng) — dùng chung server + client, test: branding-model.test.ts.
// Màu: <html data-theme="<màu>"> → globals.css đặt --brand-50…950 theo màu đó; thang blue-* + primary / ring / accent trỏ vào --brand-*.

/** Tên mặc định khi cài đặt và cấu hình máy chủ (NEXT_PUBLIC_APP_NAME) đều trống. */
export const DEFAULT_APP_NAME = "OGS OS";
export const APP_NAME_MAX = 40;
/** Logo vuông mặc định (thanh menu, trang cài đặt). */
export const DEFAULT_LOGO_MARK = "/brand/ogs-mark.png";
/** Logo ngang mặc định (trang đăng nhập / cấp quyền). */
export const DEFAULT_LOGO_WIDE = "/brand/ogs-logo.png";

export const LOGO_MAX_BYTES = 1024 * 1024;
export const LOGO_TOO_LARGE = "Logo vượt 1 MB";
export const LOGO_WRONG_TYPE = "Chỉ nhận PNG/SVG";
export const LOGO_UNSAFE_SVG = "File SVG có mã chạy (script) — không nhận";
export const APP_NAME_TOO_LONG = `Tên ứng dụng tối đa ${APP_NAME_MAX} ký tự`;
export const THEME_COLOR_INVALID = "Màu chủ đạo không hợp lệ";
export const APPEARANCE_ADMIN_ONLY = "Chỉ admin hệ thống được sửa cài đặt giao diện";
/** Đuôi → Content-Type được nhận cho logo (route upload kiểm thêm nội dung file). */
export const LOGO_UPLOAD_TYPES: Readonly<Record<string, string>> = { png: "image/png", svg: "image/svg+xml" };

/** 5 màu chủ đạo. Ô màu trên trang cài đặt vẽ bằng chính thang màu (data-theme + bg-blue-600), không ghi mã màu ở đây. */
export const THEME_COLORS = [
  { key: "green", label: "Xanh lá" },
  { key: "blue", label: "Xanh dương" },
  { key: "orange", label: "Cam" },
  { key: "purple", label: "Tím" },
  { key: "red", label: "Đỏ" },
] as const;
export type ThemeColor = (typeof THEME_COLORS)[number]["key"];
export const DEFAULT_THEME_COLOR: ThemeColor = "green";

const THEME_KEYS = new Set<string>(THEME_COLORS.map((c) => c.key));
export const isThemeColor = (v: unknown): v is ThemeColor => typeof v === "string" && THEME_KEYS.has(v);

export interface Branding {
  /** Tên hiển thị đã chốt (cài đặt → cấu hình máy chủ → "OGS OS"). */
  appName: string;
  /** Logo tải lên; null = logo gốc. */
  logoUrl: string | null;
  themeColor: ThemeColor;
}

/** Dòng cài đặt trong DB (hoặc null khi chưa có / đọc lỗi). */
export interface AppSettingRow {
  appName: string | null;
  logoUrl: string | null;
  themeColor: string;
}

/** Tên ứng dụng: tên trong cài đặt → cấu hình máy chủ → "OGS OS". Chuỗi chỉ có khoảng trắng coi như trống. */
export function resolveAppName(settingName: string | null | undefined, envName: string | null | undefined): string {
  return settingName?.trim() || envName?.trim() || DEFAULT_APP_NAME;
}

/** URL logo dùng được trong <img>: https / http, hoặc đường dẫn trong app "/…" (không "//host"). Còn lại → null (logo gốc). */
export function safeLogoUrl(url: string | null | undefined): string | null {
  const v = url?.trim();
  if (!v) return null;
  if (v.startsWith("/") && !v.startsWith("//") && !v.startsWith("/\\")) return v;
  return /^https?:\/\/[^\s"'<>]+$/i.test(v) ? v : null;
}

/** Cài đặt hiệu lực từ dòng DB (null = mặc định). Giá trị hỏng (màu lạ, URL lạ) → mặc định của trường đó, không làm hỏng trang. */
export function resolveBranding(row: AppSettingRow | null, envName: string | null | undefined): Branding {
  return {
    appName: resolveAppName(row?.appName, envName),
    logoUrl: safeLogoUrl(row?.logoUrl),
    themeColor: isThemeColor(row?.themeColor) ? row.themeColor : DEFAULT_THEME_COLOR,
  };
}

/** Chuẩn hoá tên nhập: bỏ khoảng trắng 2 đầu, gộp khoảng trắng; trống → null (dùng tên mặc định). Quá dài → lỗi. */
export function normalizeAppNameInput(raw: unknown): { ok: true; value: string | null } | { ok: false; error: string } {
  if (raw !== null && raw !== undefined && typeof raw !== "string") return { ok: false, error: "Tên ứng dụng không hợp lệ" };
  const value = (raw ?? "").replace(/[\u0000-\u001f\u007f]/g, "").replace(/\s+/g, " ").trim();
  if (!value) return { ok: true, value: null };
  if ([...value].length > APP_NAME_MAX) return { ok: false, error: APP_NAME_TOO_LONG };
  return { ok: true, value };
}

function extensionOf(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
}

/** Kiểm file logo trước khi tải lên (client) — sai loại → "Chỉ nhận PNG/SVG", quá 1 MB → "Logo vượt 1 MB". null = hợp lệ. */
export function logoFileError(file: { name: string; size: number }): string | null {
  if (!LOGO_UPLOAD_TYPES[extensionOf(file.name)]) return LOGO_WRONG_TYPE;
  if (file.size > LOGO_MAX_BYTES) return LOGO_TOO_LARGE;
  if (file.size === 0) return "File logo rỗng";
  return null;
}

/**
 * SVG dùng làm logo: phải là ảnh SVG thật và không có mã chạy (script, on…=, javascript:, foreignObject).
 * Logo hiện bằng <img> (trình duyệt không chạy script trong <img>) và R2 trả kèm Content-Disposition: attachment — đây là lớp chặn thêm.
 */
export function svgLogoError(text: string): string | null {
  if (!/<svg[\s>]/i.test(text)) return LOGO_WRONG_TYPE;
  if (/<script[\s>/]/i.test(text) || /<foreignObject[\s>/]/i.test(text) || /\son[a-z]+\s*=/i.test(text) || /javascript:/i.test(text)) {
    return LOGO_UNSAFE_SVG;
  }
  return null;
}

/** Câu báo lỗi cho người dùng từ phản hồi lỗi của /api/upload-app-logo. */
export function logoUploadErrorMessage(status: number, serverMessage: string | null | undefined): string {
  if (status === 413) return LOGO_TOO_LARGE;
  if (status === 415) return LOGO_WRONG_TYPE;
  return serverMessage?.trim() || "Không tải được logo lên, vui lòng thử lại";
}

/** Thư mục R2 của logo. Key: `app-logo/<ms>.<png|svg>`. */
export const LOGO_FOLDER = "app-logo";

/** Key R2 nếu `url` là logo do /api/upload-app-logo tạo (đúng gốc R2 + thư mục + dạng key), ngược lại null. */
export function ownedLogoKey(url: string | null | undefined, r2PublicUrl: string): string | null {
  if (!url || !r2PublicUrl) return null;
  const base = `${r2PublicUrl}/`;
  if (!url.startsWith(base)) return null;
  const key = url.slice(base.length);
  return new RegExp(`^${LOGO_FOLDER}/\\d+\\.(?:png|svg)$`).test(key) ? key : null;
}
