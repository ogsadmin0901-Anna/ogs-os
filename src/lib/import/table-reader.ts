// Đọc file nguồn của công cụ import (OGS-70): Google Sheet tải về dạng .xlsx (1 file / nguồn, mỗi tab 1 sheet) hoặc .csv
// (Google Sheets đặt tên "<file> - <sheet>.csv", mỗi tab 1 file). Kết quả: bảng chuỗi (dòng 1 = tiêu đề).
// Ô ngày của xlsx → "YYYY-MM-DD"; ô số → số nguyên văn (không định dạng nghìn) — không phụ thuộc múi giờ máy chạy.

import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import * as XLSX from "xlsx";
import type { SourceSpec } from "@/lib/import/mapping";
import { valueKey } from "@/lib/import/import-model";

export type Table = string[][];

/** CSV (RFC 4180: ngoặc kép, "" trong ngoặc, xuống dòng trong ô) → bảng. Bỏ BOM đầu file. */
export function parseCsv(text: string): Table {
  const s = text.replace(/^﻿/, "");
  const rows: Table = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (quoted) {
      if (ch === '"') {
        if (s[i + 1] === '"') { cell += '"'; i++; }
        else quoted = false;
      } else cell += ch;
      continue;
    }
    if (ch === '"') quoted = true;
    else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && s[i + 1] === "\n") i++;
      row.push(cell); rows.push(row); row = []; cell = "";
    } else cell += ch;
  }
  if (cell !== "" || row.length > 0) { row.push(cell); rows.push(row); }
  return rows;
}

const ymd = (y: number, m: number, d: number) => `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;

/** 1 ô xlsx → chuỗi. */
function cellText(cell: XLSX.CellObject | undefined): string {
  if (!cell || cell.v == null) return "";
  if (cell.t === "n") {
    if (cell.z && XLSX.SSF.is_date(String(cell.z))) {
      const p = XLSX.SSF.parse_date_code(Number(cell.v));
      if (p) return ymd(p.y, p.m, p.d);
    }
    return String(cell.v);
  }
  if (cell.t === "d" && cell.v instanceof Date) return cell.v.toISOString().slice(0, 10);
  if (cell.t === "e") return "";
  return String(cell.v);
}

/**
 * File xlsx → { tên sheet: bảng }. `onlySheets`: chỉ đọc các sheet có tên thoả điều kiện (file nhiều sheet lớn — đọc tên trước, rồi chỉ
 * giải nén sheet cần).
 */
export function readXlsx(buf: Buffer, onlySheets?: (name: string) => boolean): Map<string, Table> {
  let sheets: string[] | undefined;
  if (onlySheets) {
    sheets = XLSX.read(buf, { type: "buffer", bookSheets: true }).SheetNames.filter(onlySheets);
    if (sheets.length === 0) return new Map();
  }
  const book = XLSX.read(buf, { type: "buffer", cellDates: false, cellFormula: false, cellNF: true, ...(sheets ? { sheets } : {}) });
  const out = new Map<string, Table>();
  for (const name of book.SheetNames) {
    const ws = book.Sheets[name];
    if (!ws?.["!ref"]) { out.set(name, []); continue; }
    const range = XLSX.utils.decode_range(ws["!ref"]);
    const table: Table = [];
    for (let r = range.s.r; r <= range.e.r; r++) {
      const row: string[] = [];
      for (let c = range.s.c; c <= range.e.c; c++) row.push(cellText(ws[XLSX.utils.encode_cell({ r, c })] as XLSX.CellObject | undefined));
      table.push(row);
    }
    out.set(name, table);
  }
  return out;
}

/** 1 ô sheet giữ kiểu: số Excel (không phải ngày) → number; còn lại → chuỗi như cellText. */
export type TypedCell = string | number;

/**
 * Sheet ĐẦU TIÊN của file xlsx → bảng ô giữ kiểu, luôn tính từ ô A1 (dòng / cột trống phía trước vẫn có chỗ — số dòng khớp Excel).
 * Dùng khi cần phân biệt số Excel với chữ gõ tay (vd file mục tiêu GMV/NMV — OGS-213). Không có sheet → null. File hỏng → ném lỗi.
 * `maxRows` / `maxCols`: cắt bảng (chống file quá lớn).
 */
export function readXlsxFirstSheetCells(buf: Buffer, maxRows = 200, maxCols = 40): TypedCell[][] | null {
  const book = XLSX.read(buf, { type: "buffer", cellDates: false, cellFormula: false, cellNF: true, sheetRows: maxRows });
  const name = book.SheetNames[0];
  if (name === undefined) return null;
  const ws = book.Sheets[name];
  if (!ws?.["!ref"]) return [];
  const range = XLSX.utils.decode_range(ws["!ref"]);
  const table: TypedCell[][] = [];
  for (let r = 0; r <= Math.min(range.e.r, maxRows - 1); r++) {
    const row: TypedCell[] = [];
    for (let c = 0; c <= Math.min(range.e.c, maxCols - 1); c++) {
      const cell = ws[XLSX.utils.encode_cell({ r, c })] as XLSX.CellObject | undefined;
      const isNumber = cell?.t === "n" && cell.v != null && !(cell.z && XLSX.SSF.is_date(String(cell.z)));
      row.push(isNumber ? Number(cell.v) : cellText(cell));
    }
    table.push(row);
  }
  return table;
}

/** Bảng → file xlsx (dùng cho test / chuẩn bị bộ giả). */
export function writeXlsx(sheets: ReadonlyMap<string, Table>): Buffer {
  const book = XLSX.utils.book_new();
  for (const [name, table] of sheets) XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(table), name);
  return XLSX.write(book, { type: "buffer", bookType: "xlsx" }) as Buffer;
}

/** Tìm sheet theo tên (so như tên cột: bỏ dấu, không phân biệt hoa thường). */
export function findSheet(sheets: ReadonlyMap<string, Table>, name: string): Table | undefined {
  const k = valueKey(name);
  for (const [n, t] of sheets) if (valueKey(n) === k) return t;
  return undefined;
}

export interface SourceFiles {
  /** Tên sheet → bảng. */
  sheets: Map<string, Table>;
  /** File đã đọc (để in ra). */
  files: string[];
}

/**
 * Đọc file của 1 nguồn trong thư mục: ưu tiên "<file>.xlsx"; không có thì các "<file> - <sheet>.csv" / "<file>.<sheet>.csv".
 * Không thấy file nào → sheets rỗng (bước kiểm cột báo thiếu).
 */
export function readSourceFiles(dir: string, spec: SourceSpec): SourceFiles {
  const names = readdirSync(dir);
  const base = valueKey(spec.file);
  const xlsx = names.find((n) => n.toLowerCase().endsWith(".xlsx") && valueKey(n.slice(0, -5)) === base);
  if (xlsx) return { sheets: readXlsx(readFileSync(path.join(dir, xlsx))), files: [xlsx] };
  const sheets = new Map<string, Table>();
  const files: string[] = [];
  for (const n of names) {
    if (!n.toLowerCase().endsWith(".csv")) continue;
    const stem = n.slice(0, -4);
    const m = /^(.*?)\s+-\s+(.+)$/.exec(stem) ?? /^([^.]+)\.(.+)$/.exec(stem);
    if (!m || valueKey(m[1]) !== base) continue;
    sheets.set(m[2].trim(), parseCsv(readFileSync(path.join(dir, n), "utf8")));
    files.push(n);
  }
  return { sheets, files };
}
