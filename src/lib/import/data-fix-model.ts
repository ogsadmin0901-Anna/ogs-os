// Luật THUẦN của lệnh chuyển dữ liệu cũ sang V6.3 có duyệt (OGS-182): bảng đối chiếu Excel (dựng / đọc lại), kiểm từng dòng, so giá trị
// cũ với DB, chặn chạy, giờ duyệt, nội dung audit_log. Không đụng DB — khung chạy ở data-fix.ts, DB ở data-fix-db.ts.
// Test: data-fix-model.test.ts.

import { dbNameOf, describeDb, PROD_DB_NAME } from "../../../prisma/db-guard";
import { valueKey } from "@/lib/import/import-model";
import { vnDateTime } from "@/lib/import/report";
import { DATA_FIX_CONVERSIONS, fieldOf, previewOnlyConversionOf, type DataFixConversion, type FieldSpec } from "@/lib/import/data-fix-conversions";
import type { Table } from "@/lib/import/table-reader";

/** import_batch.kind của lô chuyển dữ liệu. */
export const DATA_FIX_KIND = "DATA_FIX_V63";
/** import_record.source / entityType của lô chuyển dữ liệu (1 dòng / ô đã đổi). */
export const DATA_FIX_SOURCE = "DATA_FIX";
export const DATA_FIX_ENTITY = "FIELD_UPDATE";
/** audit_log.action. */
export const AUDIT_APPLY = "data_fix.apply";
export const AUDIT_ROLLBACK = "data_fix.rollback";

export const REVIEW_SHEET = "Đối chiếu";
export const GUIDE_SHEET = "Hướng dẫn";
/** Dòng của mục chỉ xem trước (file SQL tự chạy khi phát hành) — lệnh apply không đọc sheet này. */
export const PREVIEW_ONLY_SHEET = "Chỉ xem trước";
export const REVIEW_HEADER = ["Bảng", "ID", "Mã", "Cột", "Giá trị cũ", "Giá trị mới", "Ghi chú"] as const;

/** Tối đa ký tự tên người duyệt / người chạy (import_batch.createdBy VARCHAR(120)). */
export const NAME_MAX = 120;

// ---------- Dòng đề xuất / dòng đã duyệt ----------

/** 1 ô cần chuyển: giá trị null = NULL trong DB = ô trống trong file. */
export interface ProposalRow {
  table: string;
  id: string;
  code: string | null;
  column: string;
  oldValue: string | null;
  newValue: string | null;
  note: string;
}

/** Dòng đọc lại từ file đã duyệt (rowNumber = số dòng trên Excel, tiêu đề = 1). */
export interface ReviewRow extends ProposalRow {
  rowNumber: number;
}

export const cellKey = (r: Pick<ProposalRow, "table" | "column" | "id">) => `${r.table}.${r.column}#${r.id}`;

const cell = (v: string | null) => v ?? "";

/** Câu đề xuất của 1 lần chuyển → dòng của bảng đối chiếu. */
export function proposalRows(conv: DataFixConversion, rows: readonly { id: string; code: string | null; old: string | null; new: string | null; note: string | null }[]): ProposalRow[] {
  return rows.map((r) => ({
    table: conv.field.table,
    id: r.id,
    code: r.code,
    column: conv.field.column,
    oldValue: r.old,
    newValue: r.new,
    note: r.note ?? "",
  }));
}

export interface PreviewMeta {
  /** Giờ xuất file. */
  at: Date;
  /** DB đã đọc (không kèm mật khẩu). */
  db: string;
  /** Lần chuyển đã chạy + số dòng; skipped = lý do bỏ qua (vd cột chưa có — US chưa gộp); beforePush = DB chưa có cột, dùng giá trị db push. */
  conversions: PreviewConversion[];
}

export interface PreviewConversion {
  conv: DataFixConversion;
  rows: number;
  skipped: string | null;
  beforePush?: boolean;
}

/** Cách áp của 1 lần chuyển (cột "Cách áp" ở sheet Hướng dẫn). */
export function applyModeText(conv: DataFixConversion): string {
  return conv.previewOnly
    ? `Chỉ xem trước — file ${conv.sqlFile ?? "SQL"} tự chạy khi phát hành. Anna đồng ý thì phát hành, không đồng ý thì hoãn phát hành`
    : "Lệnh apply sau khi Anna duyệt";
}

/** Ô chữ bắt đầu = + - @ → thêm ' (Excel không hiểu là công thức). Giá trị trong DB không đổi — chỉ ô Ghi chú. */
export function escapeFormula(s: string): string {
  return /^[=+\-@]/.test(s) ? `'${s}` : s;
}

function allowedText(field: FieldSpec): string {
  if (!field.allowed) return "tự do";
  return Object.entries(field.allowed)
    .map(([code, aliases]) => `${code}${aliases.length ? ` (${aliases[0]})` : ""}`)
    .join(" · ");
}

/** Giá trị cũ / mới giữ nguyên (lệnh apply so lại với DB) — chỉ ô Ghi chú thoát công thức. */
const sheetOf = (rows: readonly ProposalRow[]): Table => [
  [...REVIEW_HEADER],
  ...rows.map((r) => [r.table, r.id, r.code ?? "", r.column, cell(r.oldValue), cell(r.newValue), escapeFormula(r.note)]),
];

/**
 * Nội dung file Excel đối chiếu: sheet "Đối chiếu" (mục áp — Anna sửa cột Giá trị mới), sheet "Chỉ xem trước" (mục chỉ xem trước — file
 * SQL tự chạy khi phát hành, chỉ có khi đã chọn mục loại này) + sheet "Hướng dẫn".
 */
export function buildReviewSheets(rows: readonly ProposalRow[], meta: PreviewMeta, previewOnlyRows: readonly ProposalRow[] = []): Map<string, Table> {
  const review = sheetOf(rows);
  const changed = rows.filter((r) => r.oldValue !== r.newValue).length;
  const hasPreviewOnly = meta.conversions.some((c) => c.conv.previewOnly);
  const guide: Table = [
    ["Bảng đối chiếu chuyển dữ liệu cũ sang V6.3 (OGS-182)"],
    ["Xuất lúc", vnDateTime(meta.at.toISOString())],
    ["DB", meta.db],
    ["Tổng số dòng", String(rows.length)],
    ["Dòng đề xuất đổi giá trị", String(changed)],
    ...(hasPreviewOnly ? [[`Dòng file SQL phát hành sẽ tự đổi (sheet "${PREVIEW_ONLY_SHEET}")`, String(previewOnlyRows.length)]] : []),
    [],
    ["Cách duyệt"],
    ["1", `Chỉ sửa cột "Giá trị mới" ở sheet "${REVIEW_SHEET}". Không sửa Bảng, ID, Cột, Giá trị cũ; không thêm dòng mới.`],
    ["2", "Dòng không cần đổi: để Giá trị mới = Giá trị cũ (lệnh bỏ qua). Muốn bỏ hẳn 1 dòng thì xoá cả dòng."],
    ["3", "Ô trống = không có giá trị (chỉ cột cho phép trống)."],
    ["4", "Gửi lại file đã duyệt cho người vận hành. Lệnh áp cần tên người duyệt; giá trị cũ trong file phải còn khớp DB, lệch 1 dòng là dừng cả lô."],
    ...(hasPreviewOnly
      ? [
          [
            "5",
            `Sheet "${PREVIEW_ONLY_SHEET}": các dòng file SQL của bản phát hành sẽ TỰ sửa (giá trị cũ → mới đúng như câu UPDATE của file). Không sửa, không áp bằng lệnh. Anna đồng ý thì phát hành; không đồng ý thì hoãn phát hành. File SQL đã chạy rồi thì sheet này 0 dòng.`,
          ],
        ]
      : []),
    [],
    ["Lần chuyển", "US", "Bảng", "Cột", "Giá trị mới được phép", "Số dòng", "Cách áp", "Ghi chú"],
  ];
  for (const c of meta.conversions) {
    const note = c.skipped ?? (c.beforePush ? "DB chưa có cột (chưa phát hành) — Giá trị cũ là giá trị db push sẽ điền" : "");
    guide.push([c.conv.title, c.conv.ticket, c.conv.field.table, c.conv.field.column, allowedText(c.conv.field), String(c.rows), applyModeText(c.conv), note]);
  }
  const sheets = new Map<string, Table>([[REVIEW_SHEET, review]]);
  if (hasPreviewOnly) sheets.set(PREVIEW_ONLY_SHEET, sheetOf(previewOnlyRows));
  sheets.set(GUIDE_SHEET, guide);
  return sheets;
}

/** Tên file đối chiếu: DOI-CHIEU-V63-20261219-1030.xlsx (giờ VN). */
export function reviewFileName(at: Date): string {
  const d = new Date(at.getTime() + 7 * 3_600_000).toISOString();
  return `DOI-CHIEU-V63-${d.slice(0, 10).replace(/-/g, "")}-${d.slice(11, 16).replace(":", "")}.xlsx`;
}

// ---------- Đọc lại file đã duyệt ----------

/** Giá trị trong file → mã lưu DB (theo danh sách được phép, chấp nhận cả chữ hiển thị). null = không hợp lệ. */
export function normalizeValue(field: FieldSpec, raw: string): { ok: true; value: string | null } | { ok: false } {
  const text = raw.trim();
  if (text === "") return field.nullable ? { ok: true, value: null } : { ok: false };
  if (!field.allowed) return { ok: true, value: text };
  const k = valueKey(text);
  for (const [code, aliases] of Object.entries(field.allowed)) {
    if (code === text || valueKey(code) === k || aliases.some((a) => valueKey(a) === k)) return { ok: true, value: code };
  }
  return { ok: false };
}

export interface ParsedReview {
  rows: ReviewRow[];
  /** Lỗi theo dòng — có lỗi thì dừng cả lô. */
  errors: string[];
}

/** Bảng của sheet "Đối chiếu" → dòng đã duyệt + lỗi (thiếu cột, bảng / cột không được phép sửa, giá trị mới sai, dòng trùng). */
export function parseReviewTable(table: Table | undefined): ParsedReview {
  if (!table || table.length === 0) return { rows: [], errors: [`Không thấy sheet "${REVIEW_SHEET}" (hoặc sheet trống)`] };
  const header = table[0].map((h) => valueKey(h ?? ""));
  const idx = REVIEW_HEADER.map((h) => header.indexOf(valueKey(h)));
  const missing = REVIEW_HEADER.filter((_, i) => idx[i] < 0 && i !== 6);
  if (missing.length) return { rows: [], errors: [`Sheet "${REVIEW_SHEET}" thiếu cột ${missing.map((m) => `"${m}"`).join(", ")}`] };
  const [iTable, iId, iCode, iColumn, iOld, iNew, iNote] = idx;
  const at = (row: string[], i: number) => (i >= 0 ? String(row[i] ?? "") : "");

  const rows: ReviewRow[] = [];
  const errors: string[] = [];
  const seen = new Map<string, number>();
  for (let r = 1; r < table.length; r++) {
    const row = table[r];
    if (row.every((c) => String(c ?? "").trim() === "")) continue;
    const rowNumber = r + 1;
    const t = at(row, iTable).trim();
    const col = at(row, iColumn).trim();
    const id = at(row, iId).trim();
    const field = fieldOf(t, col);
    if (!field) {
      const po = previewOnlyConversionOf(t, col);
      errors.push(
        po
          ? `Dòng ${rowNumber}: "${t}.${col}" là mục chỉ xem trước của ${po.ticket} — file SQL tự chạy khi phát hành, không áp bằng lệnh. Xoá dòng này khỏi sheet "${REVIEW_SHEET}"`
          : `Dòng ${rowNumber}: bảng / cột "${t}.${col}" không nằm trong danh sách được chuyển`,
      );
      continue;
    }
    if (!id) { errors.push(`Dòng ${rowNumber}: thiếu ID`); continue; }
    const oldRaw = at(row, iOld).trim();
    const next = normalizeValue(field, at(row, iNew));
    if (!next.ok) {
      errors.push(`Dòng ${rowNumber} (${at(row, iCode) || id}): Giá trị mới "${at(row, iNew).trim()}" không hợp lệ — chọn ${allowedText(field)}`);
      continue;
    }
    const key = `${t}.${col}#${id}`;
    const dup = seen.get(key);
    if (dup) { errors.push(`Dòng ${rowNumber}: trùng dòng ${dup} (cùng bảng, cột, ID)`); continue; }
    seen.set(key, rowNumber);
    rows.push({
      rowNumber,
      table: t,
      id,
      code: at(row, iCode).trim() || null,
      column: col,
      oldValue: oldRaw === "" ? null : oldRaw,
      newValue: next.value,
      note: at(row, iNote),
    });
  }
  if (rows.length === 0 && errors.length === 0) errors.push(`Sheet "${REVIEW_SHEET}" không có dòng nào`);
  return { rows, errors };
}

// ---------- So với DB ----------

export interface CurrentValue {
  code: string | null;
  value: string | null;
}

export interface Mismatch {
  rowNumber: number;
  table: string;
  id: string;
  code: string | null;
  reason: string;
}

const show = (v: string | null) => (v === null ? "(trống)" : `"${v}"`);

/** Dòng có giá trị cũ không còn khớp DB / không còn trong DB. `current` = đọc (đã khoá) theo cellKey. */
export function findMismatches(rows: readonly ReviewRow[], current: ReadonlyMap<string, CurrentValue>): Mismatch[] {
  const out: Mismatch[] = [];
  for (const r of rows) {
    const c = current.get(cellKey(r));
    const base = { rowNumber: r.rowNumber, table: r.table, id: r.id, code: r.code };
    if (!c) out.push({ ...base, reason: "Không còn trong DB" });
    else if (c.value !== r.oldValue) out.push({ ...base, reason: `Giá trị cũ không khớp: file ${show(r.oldValue)}, DB ${show(c.value)}` });
  }
  return out;
}

/** Ô thật sự đổi (giá trị mới ≠ cũ) — dòng giữ nguyên thì bỏ qua, không ghi. */
export function changedRows<T extends Pick<ProposalRow, "oldValue" | "newValue">>(rows: readonly T[]): T[] {
  return rows.filter((r) => r.oldValue !== r.newValue);
}

/** Gom dòng theo (bảng, cột) — đọc / khoá / ghi mỗi nhóm 1 lượt. */
export function groupByField<T extends Pick<ProposalRow, "table" | "column">>(rows: readonly T[]): Map<FieldSpec, T[]> {
  const out = new Map<FieldSpec, T[]>();
  for (const r of rows) {
    const f = fieldOf(r.table, r.column);
    if (!f) throw new Error(`Cột không được phép chuyển: ${r.table}.${r.column}`);
    out.set(f, [...(out.get(f) ?? []), r]);
  }
  return out;
}

// ---------- Lô + audit ----------

/** 1 ô đã đổi trong lô (lưu ở import_batch.summary.changes — hoàn tác đọc lại). */
export interface DataFixChange {
  table: string;
  column: string;
  id: string;
  code: string | null;
  old: string | null;
  new: string | null;
}

export interface TableCount {
  table: string;
  before: number;
  after: number;
}

/** import_batch.summary của lô chuyển dữ liệu. */
export interface DataFixSummary {
  kind: typeof DATA_FIX_KIND;
  code: string;
  approvedBy: string;
  approvedAt: string;
  runBy: string;
  fileName: string;
  fileSha256: string;
  appliedAt: string;
  changes: DataFixChange[];
  unchanged: number;
  tableCounts: TableCount[];
  rolledBack?: { at: string; approvedBy: string; runBy: string; restored: number; alreadyGone: number };
}

/** Bảng nào có số dòng giảm (lệnh chỉ UPDATE nên phải luôn rỗng — có thì huỷ cả lô). */
export function shrunkTables(counts: readonly TableCount[]): TableCount[] {
  return counts.filter((c) => c.after < c.before);
}

/** Nội dung audit_log.after của lần áp / hoàn tác. */
export function auditPayload(s: Pick<DataFixSummary, "code" | "approvedBy" | "approvedAt" | "runBy" | "fileName" | "fileSha256" | "changes" | "unchanged" | "tableCounts">) {
  const fields = [...new Set(s.changes.map((c) => `${c.table}.${c.column}`))];
  return {
    batchCode: s.code,
    approvedBy: s.approvedBy,
    approvedAt: s.approvedAt,
    runBy: s.runBy,
    rows: s.changes.length,
    unchanged: s.unchanged,
    fields,
    file: s.fileName,
    fileSha256: s.fileSha256,
    tableCounts: s.tableCounts,
  };
}

// ---------- Tham số lệnh ----------

export const DATA_FIX_COMMANDS = ["preview", "apply", "rollback"] as const;
export type DataFixCommand = (typeof DATA_FIX_COMMANDS)[number];

/**
 * Lý do TỪ CHỐI chạy (null = được chạy). Spec mục 9:
 *  - preview chỉ đọc (transaction READ ONLY) → chạy được ở mọi DB.
 *  - apply / rollback ghi DB → BẮT BUỘC --approved-by (tên người duyệt). Có --approved-by thì được chạy cả trên DB production — đây là
 *    chỗ DUY NHẤT nới chốt "chỉ DB giả" của khung import (importRefusal vẫn giữ cho import:legacy / import:rollback).
 */
export function dataFixRefusal(command: string | undefined, opt: Readonly<Record<string, string>>, env: Readonly<Record<string, string | undefined>>): string | null {
  if (!command || !(DATA_FIX_COMMANDS as readonly string[]).includes(command)) return `lệnh phải là ${DATA_FIX_COMMANDS.join(" | ")}`;
  if (!env.DATABASE_URL) return "DATABASE_URL trống";
  if (command === "preview") return null;
  const by = approvedByOf(opt);
  if (by === null) return `thiếu --approved-by "<tên người duyệt>" — lệnh ${command} ghi DB nên phải có người duyệt bảng đối chiếu`;
  if (by.length > NAME_MAX) return `--approved-by dài quá ${NAME_MAX} ký tự`;
  return null;
}

/** Tên người duyệt (đã cắt khoảng trắng); thiếu / rỗng → null. */
export function approvedByOf(opt: Readonly<Record<string, string>>): string | null {
  const v = opt["approved-by"];
  if (v === undefined || v === "true") return null;
  const t = v.replace(/\s+/g, " ").trim();
  return t ? t : null;
}

/**
 * Giờ duyệt: --approved-at "YYYY-MM-DD HH:mm" (giờ VN) hoặc "YYYY-MM-DD" (00:00 VN); bỏ trống = lúc chạy lệnh. Giờ trong tương lai
 * (quá 5 phút) → lỗi.
 */
export function parseApprovedAt(raw: string | undefined, now: Date): { ok: true; at: Date } | { ok: false; error: string } {
  if (raw === undefined || raw === "true" || raw.trim() === "") return { ok: true, at: now };
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?$/.exec(raw.trim());
  if (!m) return { ok: false, error: `--approved-at "${raw}" sai dạng — dùng "YYYY-MM-DD HH:mm" (giờ Việt Nam)` };
  const [, y, mo, d, h = "00", mi = "00"] = m;
  const at = new Date(Date.UTC(+y, +mo - 1, +d, +h - 7, +mi));
  const back = new Date(at.getTime() + 7 * 3_600_000);
  if (back.getUTCFullYear() !== +y || back.getUTCMonth() !== +mo - 1 || back.getUTCDate() !== +d || +h > 23 || +mi > 59) {
    return { ok: false, error: `--approved-at "${raw}" không phải ngày giờ có thật` };
  }
  if (at.getTime() > now.getTime() + 5 * 60_000) return { ok: false, error: "--approved-at ở tương lai" };
  return { ok: true, at };
}

/** --only a,b → lần chuyển (theo mã lần chuyển hoặc mã US, vd "OGS-180" = mọi mục của US đó); trống = tất cả. Mã lạ → lỗi. */
export function selectConversions(raw: string | undefined): { conversions: DataFixConversion[]; error: string | null } {
  if (!raw || raw === "true") return { conversions: [...DATA_FIX_CONVERSIONS], error: null };
  const keys = raw.split(",").map((s) => s.trim()).filter(Boolean);
  const hit = (c: DataFixConversion, k: string) => c.key === k || c.ticket.toUpperCase() === k.toUpperCase();
  const bad = keys.filter((k) => !DATA_FIX_CONVERSIONS.some((c) => hit(c, k)));
  if (bad.length) {
    const tickets = [...new Set(DATA_FIX_CONVERSIONS.map((c) => c.ticket))];
    return { conversions: [], error: `không có lần chuyển ${bad.join(", ")} — chọn trong ${[...tickets, ...DATA_FIX_CONVERSIONS.map((c) => c.key)].join(", ")}` };
  }
  return { conversions: DATA_FIX_CONVERSIONS.filter((c) => keys.some((k) => hit(c, k))), error: null };
}

/** Mô tả DB để in (không mật khẩu) + cảnh báo khi là DB production. */
export function dbBanner(url: string | undefined): string {
  return `${describeDb(url)}${dbNameOf(url) === PROD_DB_NAME ? " — DB PRODUCTION" : ""}`;
}
