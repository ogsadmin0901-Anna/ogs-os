// Link Google Sheets cho File plan của dự án (THUẦN — có test). Người dán link bảng tính để công khai ("Bất kỳ ai có đường
// liên kết đều xem được") → server tải bản .xlsx về, lưu như file tải lên (bản chụp lúc bấm, không tự cập nhật).

export const PLAN_LINK_MAX_LENGTH = 2000;

const SHEET_ID = /^[A-Za-z0-9_-]{20,120}$/;
const GID = /^\d{1,12}$/;
const FALLBACK_NAME = "google-sheet.xlsx";

export interface GoogleSheetRef {
  /** Mã file (hoặc mã bản xuất bản khi `published`). */
  id: string;
  /** Link "Xuất bản lên web" (/d/e/…) — chỉ xem, không sửa. */
  published: boolean;
  /** Sheet con đang trỏ (`gid` trên query hoặc #gid=), null nếu link không có / không phải số. */
  gid: string | null;
}

/**
 * Đọc link Google Sheets người dán → mã file + gid, null nếu không phải link docs.google.com/spreadsheets/d/… (https, không cổng /
 * tài khoản lạ). Dùng chung cho File plan (googleSheetExportUrl) và tab File dự án (project-file-model.ts — EXC-2061).
 */
export function parseGoogleSheetLink(raw: string): GoogleSheetRef | null {
  const text = raw.trim();
  if (!text || text.length > PLAN_LINK_MAX_LENGTH) return null;
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.hostname !== "docs.google.com" || url.port || url.username || url.password) return null;
  const match = url.pathname.match(/^\/spreadsheets\/d\/(e\/)?([^/]+)(?:\/|$)/);
  if (!match || !SHEET_ID.test(match[2])) return null;
  const hashGid = new URLSearchParams(url.hash.replace(/^#/, "")).get("gid");
  const gid = [hashGid, url.searchParams.get("gid")].find((g): g is string => !!g && GID.test(g)) ?? null;
  return { id: match[2], published: !!match[1], gid };
}

/**
 * Link tải .xlsx của bảng tính Google từ link người dán, null nếu không phải link Google Sheets. Tự dựng URL từ id (không tải
 * thẳng link người dán) nên server chỉ gọi tới docs.google.com. Link "Xuất bản lên web" (/d/e/…) dùng /pub?output=xlsx.
 * Tải cả file (mọi sheet) — `gid` trong link bị bỏ qua.
 */
export function googleSheetExportUrl(raw: string): string | null {
  const ref = parseGoogleSheetLink(raw);
  if (!ref) return null;
  return ref.published
    ? `https://docs.google.com/spreadsheets/d/e/${ref.id}/pub?output=xlsx`
    : `https://docs.google.com/spreadsheets/d/${ref.id}/export?format=xlsx`;
}

/** Tên file từ header Content-Disposition của Google (ưu tiên filename*), luôn đuôi .xlsx. */
export function exportFileName(contentDisposition: string | null): string {
  if (!contentDisposition) return FALLBACK_NAME;
  let name = "";
  const star = contentDisposition.match(/filename\*\s*=\s*UTF-8''([^;]+)/i);
  if (star) {
    try {
      name = decodeURIComponent(star[1].trim());
    } catch {
      name = "";
    }
  }
  if (!name) name = contentDisposition.match(/filename\s*=\s*"([^"]*)"/i)?.[1] ?? contentDisposition.match(/filename\s*=\s*([^;]+)/i)?.[1]?.trim() ?? "";
  name = name.trim();
  if (!name) return FALLBACK_NAME;
  return /\.xlsx$/i.test(name) ? name : `${name.replace(/\.[A-Za-z0-9]{1,5}$/, "")}.xlsx`;
}
