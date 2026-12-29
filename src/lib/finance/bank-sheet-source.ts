import "server-only";
import { headerKey } from "@/lib/finance/invoice-sheet03-model";
import { readXlsx, type Table } from "@/lib/import/table-reader";

// OGS-395 — NGUỒN file FO cho "Nhập từ Sheet" (tab Giao dịch NH + tab Đối soát). Lần này: file .xlsx người dùng tải từ FO
// "03. OGS_FIN_Operations_Master" rồi chọn (spec mục 12). Sau này đọc thẳng Google Sheets (tài khoản dịch vụ) thì thêm 1 nguồn trả cùng
// dạng FoWorkbook — phần đọc / đối chiếu (bank-fo-sheet-model.ts) không đổi. Server-only, không "use server".

/** Giới hạn file (bodySizeLimit server action = 5 MB). */
export const FO_SOURCE_MAX_BYTES = 4 * 1024 * 1024;

export type FoSourceError = "needFile" | "tooBig" | "notXlsx" | "badFile";

/** Sổ đã đọc: tên sheet → bảng chuỗi; `fingerprint` để so lúc xem trước ↔ lúc lưu (cùng file). */
export interface FoWorkbook {
  name: string;
  /** Nội dung gốc để băm (so file). */
  bytes: Buffer;
  sheets: Map<string, Table>;
}

/** Chỉ đọc sheet 05 / 06 (file FO thật có nhiều sheet lớn) — cùng cách nhận tên như locateFoSheet05 / locateSheet06. */
const isFoBankSheet = (name: string) => /^(05|06)/.test(headerKey(name));

/** Nguồn "file tải lên": ô `file` của FormData, chỉ nhận .xlsx. */
export async function foWorkbookFromUpload(formData: FormData): Promise<{ ok: true; book: FoWorkbook } | { ok: false; error: FoSourceError }> {
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return { ok: false, error: "needFile" };
  if (file.size > FO_SOURCE_MAX_BYTES) return { ok: false, error: "tooBig" };
  if (!/\.xlsx$/i.test(file.name)) return { ok: false, error: "notXlsx" };
  const bytes = Buffer.from(await file.arrayBuffer());
  try {
    return { ok: true, book: { name: file.name.slice(0, 255), bytes, sheets: readXlsx(bytes, isFoBankSheet) } };
  } catch {
    return { ok: false, error: "badFile" };
  }
}
