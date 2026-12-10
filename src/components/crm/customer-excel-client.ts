"use client";

import type { CustomerExcelMeta } from "@/actions/crm-customer-excel";
import { CUSTOMER_COLUMNS, IMPORT_ERROR_HEADER, IMPORT_MAX_BYTES } from "@/lib/crm/customer-excel";
import type { Translate } from "@/i18n/translate";

// Đọc / ghi file .xlsx ở trình duyệt (thư viện xlsx nạp động — không vào bundle trang). Server chỉ nhận bảng chuỗi.

type Cell = string | number;

const pad = (n: number) => String(n).padStart(2, "0");

/** Ô Excel → chuỗi: ngày → yyyy-mm-dd, số → chuỗi số (SĐT mất số 0 đầu được server tự thêm lại). */
function cellText(t: Translate, v: unknown): string {
  if (v == null) return "";
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? "" : `${v.getFullYear()}-${pad(v.getMonth() + 1)}-${pad(v.getDate())}`;
  if (typeof v === "number") return Number.isInteger(v) ? String(v) : String(Number(v.toFixed(6)));
  if (typeof v === "boolean") return v ? t("co") : t("khong");
  return String(v).trim();
}

/** File → bảng chuỗi (sheet đầu tiên; dòng 0 = tiêu đề). Ném Error với câu dễ hiểu khi file sai. */
export async function readCustomerFile(t: Translate, file: File): Promise<string[][]> {
  if (!/\.xlsx$/i.test(file.name) || file.size > IMPORT_MAX_BYTES) throw new Error(t("chiNhanFileXlsxToi"));
  const { read, utils } = await import("xlsx");
  const wb = read(await file.arrayBuffer(), { type: "array", cellDates: true });
  const sheet = wb.Sheets[wb.SheetNames[0]];
  if (!sheet) throw new Error(t("fileKhongCoSheetNao"));
  const raw = utils.sheet_to_json<unknown[]>(sheet, { header: 1, raw: true, defval: "", blankrows: false });
  const width = Math.max(0, ...raw.map((r) => r.length));
  return raw.map((r) => Array.from({ length: width }, (_, i) => cellText(t, r[i])));
}

/** Tải file .xlsx gồm nhiều sheet. */
export async function downloadXlsx(filename: string, sheets: { name: string; rows: Cell[][]; widths?: number[] }[]): Promise<void> {
  const { utils, writeFile } = await import("xlsx");
  const wb = utils.book_new();
  for (const s of sheets) {
    const ws = utils.aoa_to_sheet(s.rows);
    if (s.widths) ws["!cols"] = s.widths.map((wch) => ({ wch }));
    utils.book_append_sheet(wb, ws, s.name.slice(0, 31));
  }
  writeFile(wb, filename);
}

const ymdCompact = () => {
  const d = new Date();
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
};

export function exportFileName(spaceKey: string): string {
  return `khach-hang_${spaceKey || "crm"}_${ymdCompact()}.xlsx`;
}

/** File mẫu: sheet "Khách hàng" (tiêu đề + 1 dòng ví dụ) + sheet "Danh mục" (giá trị hợp lệ). */
export async function downloadCustomerTemplate(t: Translate, meta: CustomerExcelMeta): Promise<void> {
  const cols = CUSTOMER_COLUMNS.filter((c) => c.importable);
  const header = [...cols.map((c) => c.header), ...meta.customFields.map((f) => f.name)];
  const example: Record<string, string> = {
    name: "Nguyễn Văn An", // i18n-ignore — dữ liệu mẫu
    phone: "0912345678",
    email: "an.nguyen@example.com", // i18n-ignore
    company: t("congTyAnhDuong"),
    address: t("k12NguyenTraiNinhKieu"),
    province: t("canTho"),
    source: meta.sources[0] ?? "",
    owner: meta.members[0]?.username ?? "",
    tags: "vip", // i18n-ignore
  };
  const exampleRow = [...cols.map((c) => example[c.key] ?? ""), ...meta.customFields.map(() => "")];
  const guide: Cell[][] = [
    ["Cột", "Cách nhập"],
    ...cols.map((c) => [c.header, c.hint ?? ""]),
    ...meta.customFields.map((f) => [f.name, t("truongTuyChinh", { type: f.type, value: f.required ? t("batBuocVoiKhachMoi") : "", value2: f.options.length ? `: ${f.options.join(", ")}` : "", value3: f.type === "DATE" ? " — dd/mm/yyyy" : "", value4: f.type === "CHECKBOX" ? t("coKhong") : "" })]),
    [],
    ["Bắt buộc", "Khi tạo khách mới chỉ cần Tên khách hàng; Mã KH trống thì tự sinh. SĐT và các cột khác được để trống. SĐT không kiểm định dạng — nhập gì giữ nguyên nấy (tối đa 50 ký tự); cột khác hợp lệ thì thêm, sai / không có trong hệ thống thì bỏ qua (phần xem trước ghi rõ)."],
    ["Mã KH", "Để trống = hệ thống tự sinh mã. Mã đã có trong space = cập nhật khách đó. Mã chưa có = tạo khách mới với đúng mã này."],
    ["Trùng lặp", "Không khớp Mã KH → so SĐT, rồi Email với khách có sẵn."],
  ];
  const lists: Cell[][] = [["Nguồn lead", "", "Username", "Thành viên"]];
  const n = Math.max(meta.sources.length, meta.members.length);
  for (let i = 0; i < n; i++) {
    const m = meta.members[i];
    lists.push([meta.sources[i] ?? "", "", m?.username ?? "", m?.name ?? ""]);
  }
  await downloadXlsx("mau-import-khach-hang.xlsx", [
    { name: "Khách hàng", rows: [header, exampleRow], widths: header.map((h) => Math.max(14, h.length + 4)) },
    { name: "Hướng dẫn", rows: guide, widths: [24, 90] },
    { name: "Danh mục", rows: lists, widths: [24, 2, 12, 36, 18, 2, 16, 24] },
  ]);
}

/** File lỗi = file gốc + cột "Lỗi" cho các dòng không tạo / cập nhật được. */
export async function downloadImportErrors(table: string[][], problems: { rowNumber: number; message: string }[]): Promise<void> {
  const byRow = new Map(problems.map((p) => [p.rowNumber, p.message]));
  const header = [...(table[0] ?? []).filter((h) => h !== IMPORT_ERROR_HEADER), IMPORT_ERROR_HEADER];
  const width = header.length - 1;
  const rows: Cell[][] = [header];
  table.forEach((r, i) => {
    const msg = byRow.get(i + 1);
    if (i === 0 || !msg) return;
    rows.push([...Array.from({ length: width }, (_, k) => r[k] ?? ""), msg]);
  });
  await downloadXlsx(`loi-import-khach-hang_${ymdCompact()}.xlsx`, [{ name: "Lỗi", rows }]);
}
