import { parseDateOnly } from "@/lib/date-only";
import { ct } from "@/lib/commerce/commerce-i18n";
import { MAX_MONEY, MAX_ORDERS, ymdOf } from "@/lib/commerce/ads-model";

// Đọc file CSV số liệu Ads (OGS-81 mục 6). THUẦN, có test (ads-csv.test.ts).
// - Cột bắt buộc (dòng tiêu đề, không phân biệt hoa thường, thứ tự tuỳ ý): date, spend, revenue, orders, orders_net. Đơn vị VND.
// - Phân cách "," hoặc ";" (Excel tiếng Việt hay lưu ";") — đoán theo dòng tiêu đề. Ô có thể bọc "…".
// - Ngày YYYY-MM-DD hoặc DD/MM/YYYY. Số: nguyên ≥ 0, cho phép dấu phân cách nghìn (12.000.000 / 12,000,000 / 12 000 000).
// - date, spend bắt buộc; revenue, orders để trống = 0; orders_net để trống = chưa nhập.
// - Có dòng sai → trả danh sách lỗi theo SỐ DÒNG trong file (dòng tiêu đề = 1) và KHÔNG trả dòng nào (cả file không nhập).

export const CSV_MAX_ROWS = 1000;
export const CSV_MAX_CHARS = 1_000_000;
export const CSV_COLUMNS = ["date", "spend", "revenue", "orders", "orders_net"] as const;

export interface AdsCsvRow {
  /** Số dòng trong file. */
  line: number;
  date: Date;
  spendVnd: number;
  attributedRevenueVnd: number;
  ordersSuccess: number;
  ordersNetAfterReturn: number | null;
}

export interface AdsCsvError {
  /** 0 = lỗi cả file (không gắn dòng). */
  line: number;
  message: string;
}

export type AdsCsvResult = { ok: true; rows: AdsCsvRow[] } | { ok: false; errors: AdsCsvError[] };

/** Tách 1 dòng CSV theo `sep`, hiểu ô bọc ngoặc kép ("" = 1 dấu "). */
export function splitCsvLine(line: string, sep: string): string[] {
  const out: string[] = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cur += ch;
    } else if (ch === '"' && cur.trim() === "") {
      quoted = true;
      cur = "";
    } else if (ch === sep) {
      out.push(cur.trim());
      cur = "";
    } else cur += ch;
  }
  out.push(cur.trim());
  return out;
}

/** "12.000.000" / "12,000,000" / "12 000 000" / "12000000" → 12000000; số lẻ / chữ / âm → null. */
export function parseCsvInt(raw: string): number | null {
  const v = raw.trim();
  if (/^\d+$/.test(v)) return Number(v);
  if (/^\d{1,3}([.,\s]\d{3})+$/.test(v)) {
    const sepChars = new Set(v.replace(/\d/g, ""));
    if (sepChars.size !== 1) return null;
    return Number(v.replace(/\D/g, ""));
  }
  return null;
}

/** "2026-12-05" hoặc "05/12/2026" (ngày / tháng 1–2 chữ số) → Date UTC-midnight; sai → null. */
export function parseCsvDate(raw: string): Date | null {
  const v = raw.trim();
  const dmy = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(v);
  if (dmy) return parseDateOnly(`${dmy[3]}-${dmy[2].padStart(2, "0")}-${dmy[1].padStart(2, "0")}`);
  return parseDateOnly(v);
}

export function parseAdsCsv(text: string): AdsCsvResult {
  if (text.length > CSV_MAX_CHARS) return { ok: false, errors: [{ line: 0, message: ct("csv.tooBig", { max: CSV_MAX_ROWS }) }] };
  const lines = text.replace(/^﻿/, "").split(/\r\n|\n|\r/);
  const headerIdx = lines.findIndex((l) => l.trim() !== "");
  if (headerIdx < 0) return { ok: false, errors: [{ line: 0, message: ct("csv.empty") }] };
  const headerLine = lines[headerIdx];
  const sep = (headerLine.match(/;/g)?.length ?? 0) > (headerLine.match(/,/g)?.length ?? 0) ? ";" : ",";
  const header = splitCsvLine(headerLine, sep).map((h) => h.toLowerCase());
  const missing = CSV_COLUMNS.filter((c) => !header.includes(c));
  if (missing.length) return { ok: false, errors: [{ line: headerIdx + 1, message: ct("csv.missingColumns", { columns: missing.join(", ") }) }] };
  const col = Object.fromEntries(CSV_COLUMNS.map((c) => [c, header.indexOf(c)])) as Record<(typeof CSV_COLUMNS)[number], number>;

  const rows: AdsCsvRow[] = [];
  const errors: AdsCsvError[] = [];
  const seen = new Map<string, number>();
  let dataLines = 0;
  for (let i = headerIdx + 1; i < lines.length; i++) {
    const raw = lines[i];
    if (raw.trim() === "" || /^[,;\s]*$/.test(raw)) continue;
    dataLines++;
    if (dataLines > CSV_MAX_ROWS) return { ok: false, errors: [{ line: 0, message: ct("csv.tooBig", { max: CSV_MAX_ROWS }) }] };
    const line = i + 1;
    const cells = splitCsvLine(raw, sep);
    if (cells.length <= Math.max(...Object.values(col))) {
      errors.push({ line, message: ct("csv.columnCount") });
      continue;
    }
    const lineErrors: string[] = [];
    const date = parseCsvDate(cells[col.date] ?? "");
    if (!date) lineErrors.push(ct("csv.badDate", { value: cells[col.date] ?? "" }));
    const num = (name: (typeof CSV_COLUMNS)[number], opts: { blank: number | null | "error"; max: number }): number | null => {
      const v = (cells[col[name]] ?? "").trim();
      if (v === "") {
        if (opts.blank === "error") lineErrors.push(ct("csv.badNumber", { column: name, value: v }));
        return opts.blank === "error" ? null : opts.blank;
      }
      const n = parseCsvInt(v);
      if (n === null || n > opts.max) {
        lineErrors.push(ct("csv.badNumber", { column: name, value: v }));
        return null;
      }
      return n;
    };
    const spend = num("spend", { blank: "error", max: MAX_MONEY });
    const revenue = num("revenue", { blank: 0, max: MAX_MONEY });
    const orders = num("orders", { blank: 0, max: MAX_ORDERS });
    const ordersNet = num("orders_net", { blank: null, max: MAX_ORDERS });
    if (orders !== null && ordersNet !== null && ordersNet > orders) lineErrors.push(ct("csv.netAboveOrders"));
    if (date) {
      const key = ymdOf(date);
      const first = seen.get(key);
      if (first !== undefined) lineErrors.push(ct("csv.duplicateDate", { value: key, first }));
      else seen.set(key, line);
    }
    if (lineErrors.length) {
      errors.push({ line, message: lineErrors.join("; ") });
      continue;
    }
    rows.push({ line, date: date!, spendVnd: spend!, attributedRevenueVnd: revenue!, ordersSuccess: orders!, ordersNetAfterReturn: ordersNet });
  }
  if (errors.length) return { ok: false, errors };
  if (rows.length === 0) return { ok: false, errors: [{ line: 0, message: ct("csv.noRows") }] };
  return { ok: true, rows };
}

/** Lỗi CSV → 1 câu báo (tối đa `max` dòng đầu, kèm tổng số dòng lỗi). */
export function csvErrorMessage(errors: readonly AdsCsvError[], max = 5): string {
  const lineErrors = errors.filter((e) => e.line > 0);
  if (lineErrors.length === 0 || errors.some((e) => e.line === 0)) return errors.map((e) => e.message).join("\n");
  const head = ct("csv.rejected", { count: lineErrors.length });
  const detail = lineErrors.slice(0, max).map((e) => ct("csv.lineError", { line: e.line, message: e.message }));
  return [head, ...detail, ...(lineErrors.length > max ? ["…"] : [])].join("\n");
}
