// Luật tab "File dự án" (EXC-2061, THUẦN — có test): kiểm tên + link Google Sheet, chuẩn hoá link để lưu, dựng link nhúng / mở tab mới
// (giữ gid), và luật quyền thêm / đổi tên / xoá. Đọc link dùng chung parseGoogleSheetLink của File plan (plan-link.ts).

import { ActionError } from "@/lib/action-error";
import { parseGoogleSheetLink } from "./plan-link";

export const PROJECT_FILE_NAME_MAX = 120;
/** Trần số file / dự án — chặn ghi vô hạn, dư xa nhu cầu thật. */
export const PROJECT_FILE_MAX = 200;

// Chữ chép đúng mục 7 / 9 của spec.
export const FILE_NAME_REQUIRED = "Nhập tên file";
export const FILE_NAME_TOO_LONG = `Tên file tối đa ${PROJECT_FILE_NAME_MAX} ký tự`;
export const FILE_LINK_INVALID = "Link chưa đúng — hãy dán link Google Sheet (docs.google.com/spreadsheets/…)";
export const FILE_NO_EDIT = "Bạn chưa được cấp quyền sửa dự án này";
export const FILE_NOT_FOUND = "File không còn trong dự án — tải lại trang";
export const FILE_LIMIT = `Dự án đã có ${PROJECT_FILE_MAX} file — xoá bớt file không dùng rồi thêm lại`;

export interface ProjectFileItem {
  id: string;
  name: string;
  /** Link đã chuẩn hoá (normalizeSheetUrl). */
  url: string;
  createdAt: string;
}

export interface ProjectFilesInfo {
  canEdit: boolean;
  files: ProjectFileItem[];
}

/** Lỗi tên file (sau khi cắt khoảng trắng), null nếu hợp lệ. */
export function fileNameError(raw: string): string | null {
  const name = raw.trim();
  if (!name) return FILE_NAME_REQUIRED;
  if (name.length > PROJECT_FILE_NAME_MAX) return FILE_NAME_TOO_LONG;
  return null;
}

/**
 * Link người dán → link lưu: `https://docs.google.com/spreadsheets/d/<id>/edit` (+ `#gid=` nếu có), bản xuất bản lên web →
 * `/d/e/<id>/pubhtml` (+ `?gid=`). Không phải link Google Sheet → null. Lưu link tự dựng (không lưu nguyên chuỗi người dán).
 */
export function normalizeSheetUrl(raw: string): string | null {
  const ref = parseGoogleSheetLink(raw);
  if (!ref) return null;
  if (ref.published) {
    return `https://docs.google.com/spreadsheets/d/e/${ref.id}/pubhtml${ref.gid ? `?gid=${ref.gid}&single=true` : ""}`;
  }
  return `https://docs.google.com/spreadsheets/d/${ref.id}/edit${ref.gid ? `#gid=${ref.gid}` : ""}`;
}

/** Link mở ở tab mới (nút "Mở trong Google Sheets", bấm file trên điện thoại) — giữ gid. Link lạ → null. */
export function sheetOpenUrl(stored: string): string | null {
  return normalizeSheetUrl(stored);
}

/**
 * Link cho khung nhúng: bản sửa → `/edit?gid=…#gid=…` (Google mở đúng sheet con cả khi chỉ đọc query); bản xuất bản →
 * `/pubhtml?widget=true&headers=false` (chỉ xem). Link lạ → null (không nhúng gì).
 */
export function sheetEmbedUrl(stored: string): string | null {
  const ref = parseGoogleSheetLink(stored);
  if (!ref) return null;
  if (ref.published) {
    const params = new URLSearchParams({ widget: "true", headers: "false" });
    if (ref.gid) {
      params.set("gid", ref.gid);
      params.set("single", "true");
    }
    return `https://docs.google.com/spreadsheets/d/e/${ref.id}/pubhtml?${params.toString()}`;
  }
  return `https://docs.google.com/spreadsheets/d/${ref.id}/edit${ref.gid ? `?gid=${ref.gid}#gid=${ref.gid}` : ""}`;
}

export type ProjectFileInputResult = { ok: true; name: string; url: string } | { ok: false; field: "name" | "url"; message: string };

/** Kiểm hộp "Thêm file" (dùng cả ở client lẫn server): tên trước, rồi link. */
export function checkProjectFileInput(input: { name: string; url: string }): ProjectFileInputResult {
  const nameError = fileNameError(input.name);
  if (nameError) return { ok: false, field: "name", message: nameError };
  const url = normalizeSheetUrl(input.url);
  if (!url) return { ok: false, field: "url", message: FILE_LINK_INVALID };
  return { ok: true, name: input.name.trim(), url };
}

/** Thêm / đổi tên / xoá file: chỉ người sửa được dự án (spec mục 8 — cùng luật canEditProjectRow các tab khác). */
export function assertCanManageProjectFiles(canEdit: boolean): void {
  if (!canEdit) throw new ActionError(FILE_NO_EDIT);
}
