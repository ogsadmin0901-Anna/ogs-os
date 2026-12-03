import { inflateRawSync } from "node:zlib";
import * as XLSX from "xlsx";

// Đọc file plan .xlsx của dự án ra chữ (Markdown) để Agent PO đọc. Thuần: không đụng DB / mạng.

export const PLAN_FILE_MAX_BYTES = 10 * 1024 * 1024;
export const PLAN_TEXT_MAX_ROWS = 2000;
export const PLAN_TEXT_MAX_BYTES = 200 * 1024;
/** Số cột tối đa đọc mỗi sheet (chặn sheet rộng bất thường). */
export const PLAN_TEXT_MAX_COLS = 100;
/** Số sheet tối đa đọc mỗi file. */
export const PLAN_FILE_MAX_SHEETS = 20;
/** Số vùng ô gộp tối đa xử lý mỗi sheet. */
export const PLAN_FILE_MAX_MERGES = 5000;
/** Tổng số ô ô-gộp được xử lý mỗi sheet (chặn nhiều vùng gộp chồng nhau). */
export const PLAN_FILE_MAX_MERGE_CELLS = 250_000;

/** Tổng dung lượng giải nén tối đa của .xlsx (chặn zip bomb) và số mục tối đa trong zip. */
export const PLAN_FILE_MAX_UNZIPPED_BYTES = 100 * 1024 * 1024;
export const PLAN_FILE_MAX_ZIP_ENTRIES = 2000;

export type PlanSheet = { name: string; rows: number; cols: number };

/** Lỗi đọc file — message tiếng Việt, hiện thẳng cho người dùng. */
export class PlanFileError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PlanFileError";
  }
}

const EMPTY_TEXT = "(File không có dữ liệu)";

function cell(v: unknown): string {
  return String(v ?? "")
    .replace(/\|/g, "\\|")
    .replace(/\s*[\r\n]+\s*/g, " ")
    .trim();
}

function rowLine(row: unknown[], cols: number): string {
  const cells = Array.from({ length: cols }, (_, i) => cell(row[i]));
  return `| ${cells.join(" | ")} |`;
}

/** Bảng Markdown của 1 sheet; hàng đầu là tiêu đề. Trả về các dòng (đã cắt theo maxRows). */
function sheetLines(rows: unknown[][], cols: number, maxRows: number): { lines: string[]; cut: number } {
  const shown = rows.slice(0, maxRows);
  const lines = shown.map((r) => rowLine(r, cols));
  if (lines.length > 0) lines.splice(1, 0, `| ${Array(cols).fill("---").join(" | ")} |`);
  return { lines, cut: rows.length - shown.length };
}

/** .xlsx là file zip (PK), .xls cũ là OLE (D0 CF) — SheetJS còn "đọc" cả chữ thường thành CSV nên phải chặn trước. */
function looksLikeExcel(buf: Buffer): boolean {
  const zip = buf[0] === 0x50 && buf[1] === 0x4b;
  const ole = buf[0] === 0xd0 && buf[1] === 0xcf;
  return zip || ole;
}

const ZIP_EOCD_SIG = Buffer.from([0x50, 0x4b, 0x05, 0x06]);
const ZIP_CEN_SIG = 0x02014b50;
const ZIP_LOC_SIG = 0x04034b50;
const ZIP_EOCD_MIN = 22;
const ZIP_CEN_HEADER = 46;
const ZIP_LOC_HEADER = 30;
const ZIP_STORED = 0;
const ZIP_DEFLATE = 8;
const ZIP64_EXTRA = 0x0001;
const ZIP64_MARK = 0xffffffff;
const BAD_ZIP = "Không đọc được file Excel — hãy kiểm tra lại file .xlsx";
const TOO_BIG_UNZIPPED = "File Excel quá lớn khi giải nén — không đọc được";
const ZIP64_UNSUPPORTED = "File Excel dạng zip64 không được hỗ trợ";

/** Tổng số byte nén tối đa đưa vào giải nén (cộng mọi mục) — chặn file nhồi khối deflate rỗng (ra ít, tốn CPU). */
export const PLAN_FILE_MAX_ZIP_INPUT_BYTES = 3 * PLAN_FILE_MAX_BYTES;

/** 1 mục thư mục trung tâm: vị trí local header, số byte nén, dung lượng giải nén khai (32-bit / zip64). */
type ZipEntry = { local: number; compressed: number; declared: number };

/** Dung lượng giải nén lớn nhất mà trường zip64 (0x0001) trong vùng extra khai — SheetJS dùng số này thay số 32-bit. */
function zip64DeclaredSize(buf: Buffer, start: number, len: number): number {
  let max = 0;
  const end = Math.min(start + len, buf.length);
  for (let p = start; p + 4 <= end; p += 4 + buf.readUInt16LE(p + 2)) {
    if (buf.readUInt16LE(p) !== ZIP64_EXTRA) continue;
    // SheetJS đọc 2 số 8 byte (giải nén, nén) ngay sau đầu mục, không nhìn độ dài mục → đọc y như vậy, lấy số lớn nhất.
    for (const at of [p + 4, p + 12]) if (at + 8 <= buf.length) max = Math.max(max, Number(buf.readBigUInt64LE(at)));
  }
  return max;
}

/** Đọc thư mục trung tâm theo đúng đường SheetJS (EOCD cuối cùng trong file, số mục ở +8). Hỏng / zip64 / quá nhiều mục → lỗi. */
function readCentralDirectory(buf: Buffer): { entries: ZipEntry[]; cdOffset: number } {
  const eocd = buf.lastIndexOf(ZIP_EOCD_SIG);
  if (eocd < 0 || eocd + ZIP_EOCD_MIN > buf.length) throw new PlanFileError(BAD_ZIP);
  const count = buf.readUInt16LE(eocd + 8);
  const cdOffset = buf.readUInt32LE(eocd + 16);
  if (count === 0xffff || buf.readUInt16LE(eocd + 10) === 0xffff || cdOffset === ZIP64_MARK) throw new PlanFileError(ZIP64_UNSUPPORTED);
  if (count > PLAN_FILE_MAX_ZIP_ENTRIES) throw new PlanFileError("File Excel có quá nhiều thành phần bên trong");
  const entries: ZipEntry[] = [];
  let pos = cdOffset;
  for (let n = 0; n < count; n++) {
    if (pos + ZIP_CEN_HEADER > buf.length || buf.readUInt32LE(pos) !== ZIP_CEN_SIG) throw new PlanFileError(BAD_ZIP);
    const nameLen = buf.readUInt16LE(pos + 28);
    const extraLen = buf.readUInt16LE(pos + 30);
    const compressed = buf.readUInt32LE(pos + 20);
    const local = buf.readUInt32LE(pos + 42);
    if (compressed === ZIP64_MARK || local === ZIP64_MARK) throw new PlanFileError(ZIP64_UNSUPPORTED);
    const declared = Math.max(buf.readUInt32LE(pos + 24), zip64DeclaredSize(buf, pos + ZIP_CEN_HEADER + nameLen, extraLen));
    entries.push({ local, compressed, declared });
    pos += ZIP_CEN_HEADER + nameLen + extraLen + buf.readUInt16LE(pos + 32);
  }
  return { entries, cdOffset };
}

/**
 * Vùng [local header, hết dữ liệu nén) của từng mục, xếp theo vị trí: không trùng local header, không chồng lên mục sau, không lấn vào
 * thư mục trung tâm (chặn nhiều mục trỏ chung 1 luồng nén → giải nén lặp). Trả về vị trí bắt đầu dữ liệu của từng mục (cùng thứ tự).
 */
function entryRanges(buf: Buffer, entries: readonly ZipEntry[], cdOffset: number): { entry: ZipEntry; dataStart: number; dataEnd: number }[] {
  const sorted = [...entries].sort((a, b) => a.local - b.local);
  return sorted.map((entry, i) => {
    const { local } = entry;
    if (local + ZIP_LOC_HEADER > cdOffset || buf.readUInt32LE(local) !== ZIP_LOC_SIG) throw new PlanFileError(BAD_ZIP);
    const dataStart = local + ZIP_LOC_HEADER + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const dataEnd = dataStart + entry.compressed;
    const limit = i + 1 < sorted.length ? sorted[i + 1].local : cdOffset;
    if (dataEnd > limit) throw new PlanFileError(BAD_ZIP); // trùng / chồng mục sau / lấn thư mục trung tâm
    return { entry, dataStart, dataEnd };
  });
}

/**
 * Dung lượng THẬT khi SheetJS giải nén 1 mục: deflate → giải nén thật bằng zlib, chỉ trong vùng nén của mục (luồng phải kết thúc trong
 * vùng — SheetJS đọc tới khối cuối của chính luồng đó), trần `remaining` byte; stored → số byte có thật. Cộng thêm số khai ở local
 * header / zip64 vì SheetJS cấp sẵn bộ nhớ theo số khai đó. Hỏng / kiểu nén lạ / vượt trần → PlanFileError.
 */
function entryUnzippedBytes(buf: Buffer, range: { entry: ZipEntry; dataStart: number; dataEnd: number }, remaining: number): number {
  const { entry, dataStart, dataEnd } = range;
  const local = entry.local;
  const nameLen = buf.readUInt16LE(local + 26);
  const declared = Math.max(entry.declared, buf.readUInt32LE(local + 22), zip64DeclaredSize(buf, local + ZIP_LOC_HEADER + nameLen, buf.readUInt16LE(local + 28)));
  if (declared > remaining) throw new PlanFileError(TOO_BIG_UNZIPPED);
  const method = buf.readUInt16LE(local + 8);
  if (method === ZIP_STORED) {
    // SheetJS cắt theo số byte nén ở local header — có thể dài hơn vùng của mục; tính phần lớn hơn.
    const stored = Math.min(buf.readUInt32LE(local + 18), buf.length - dataStart);
    return Math.max(declared, entry.compressed, stored);
  }
  if (method !== ZIP_DEFLATE) throw new PlanFileError(BAD_ZIP);
  let real: number;
  try {
    real = inflateRawSync(buf.subarray(dataStart, dataEnd), { maxOutputLength: Math.max(1, remaining) }).length;
  } catch (err) {
    if ((err as { code?: string }).code === "ERR_BUFFER_TOO_LARGE") throw new PlanFileError(TOO_BIG_UNZIPPED);
    throw new PlanFileError(BAD_ZIP);
  }
  return Math.max(declared, real);
}

/**
 * Chặn zip bomb TRƯỚC khi đưa file cho SheetJS: đọc zip theo đúng đường SheetJS (EOCD cuối cùng, số mục ở +8, thư mục trung tâm →
 * local header), bắt các mục nằm riêng, không chồng nhau, rồi GIẢI NÉN THẬT từng mục (không tin số khai trong thư mục). Từ chối
 * (PlanFileError): tổng giải nén > PLAN_FILE_MAX_UNZIPPED_BYTES, tổng byte nén đưa vào giải nén > PLAN_FILE_MAX_ZIP_INPUT_BYTES, quá
 * PLAN_FILE_MAX_ZIP_ENTRIES mục, mục trùng / chồng nhau, mục giải nén hỏng, thư mục hỏng / cắt cụt / zip64. Chỉ áp cho file zip (PK).
 */
export function assertZipWithinLimits(buf: Buffer): void {
  const { entries, cdOffset } = readCentralDirectory(buf);
  let total = 0;
  let input = 0;
  for (const range of entryRanges(buf, entries, cdOffset)) {
    input += range.entry.compressed;
    if (input > PLAN_FILE_MAX_ZIP_INPUT_BYTES) throw new PlanFileError(TOO_BIG_UNZIPPED);
    total += entryUnzippedBytes(buf, range, PLAN_FILE_MAX_UNZIPPED_BYTES - total);
    if (total > PLAN_FILE_MAX_UNZIPPED_BYTES) throw new PlanFileError(TOO_BIG_UNZIPPED);
  }
}

function readBook(buf: Buffer, maxRows: number): XLSX.WorkBook {
  if (!looksLikeExcel(buf)) throw new PlanFileError(BAD_ZIP);
  if (buf[0] === 0x50) assertZipWithinLimits(buf);
  try {
    // sheetRows: sheet khổng lồ không bị đọc hết; !fullref giữ kích thước thật để báo số dòng.
    return XLSX.read(buf, { type: "buffer", cellFormula: false, cellDates: true, sheetRows: maxRows + 1 });
  } catch {
    throw new PlanFileError("Không đọc được file Excel — hãy kiểm tra lại file .xlsx");
  }
}

/** Ô gộp: chỉ giữ giá trị ở ô trên-trái, xoá các ô còn lại → mỗi giá trị ghi đúng 1 lần.
 *  Chỉ xử lý phần nằm trong vùng đã đọc (`area`) và tối đa PLAN_FILE_MAX_MERGES vùng gộp — file lạ khai vùng gộp khổng lồ không treo server. */
function blankMergedCells(ws: XLSX.WorkSheet, area: XLSX.Range): void {
  let budget = PLAN_FILE_MAX_MERGE_CELLS; // tổng số ô xử lý, cộng dồn qua mọi vùng gộp (kể cả vùng chồng nhau)
  for (const m of (ws["!merges"] ?? []).slice(0, PLAN_FILE_MAX_MERGES)) {
    const rEnd = Math.min(m.e.r, area.e.r);
    const cEnd = Math.min(m.e.c, area.e.c);
    if (m.s.r > rEnd || m.s.c > cEnd) continue; // nằm ngoài vùng đã đọc
    for (let r = m.s.r; r <= rEnd; r++) {
      for (let c = m.s.c; c <= cEnd; c++) {
        if (r === m.s.r && c === m.s.c) continue;
        if (--budget < 0) return;
        delete ws[XLSX.utils.encode_cell({ r, c })];
      }
    }
  }
}

/** Đọc 1 sheet ra mảng dòng (đã giới hạn số cột) + kích thước thật (dòng × cột) trước khi cắt. */
function readSheet(ws: XLSX.WorkSheet): { rows: unknown[][]; totalRows: number; totalCols: number; colsCut: boolean; clampedRows: number } {
  const fullRef = ws["!fullref"] ?? ws["!ref"];
  if (!fullRef) return { rows: [], totalRows: 0, totalCols: 0, colsCut: false, clampedRows: 0 };
  const full = XLSX.utils.decode_range(fullRef);
  const totalRows = full.e.r - full.s.r + 1;
  const totalCols = full.e.c - full.s.c + 1;
  const colsCut = totalCols > PLAN_TEXT_MAX_COLS;
  const range = XLSX.utils.decode_range(ws["!ref"] ?? fullRef);
  // Dòng bị bỏ do sheetRows (không tính dòng trống bị blankrows loại).
  const clampedRows = Math.max(0, totalRows - (range.e.r - range.s.r + 1));
  range.e.c = Math.min(range.e.c, range.s.c + PLAN_TEXT_MAX_COLS - 1);
  ws["!ref"] = XLSX.utils.encode_range(range);
  blankMergedCells(ws, range);
  const rows = XLSX.utils.sheet_to_json<unknown[]>(ws, {
    header: 1,
    defval: "",
    raw: false,
    blankrows: false,
    range,
  });
  return { rows, totalRows, totalCols, colsCut, clampedRows };
}

export function xlsxToText(
  buf: Buffer,
  limits: { maxRows?: number; maxBytes?: number } = {},
): { sheets: PlanSheet[]; text: string; truncated: boolean } {
  const maxRows = limits.maxRows ?? PLAN_TEXT_MAX_ROWS;
  const maxBytes = limits.maxBytes ?? PLAN_TEXT_MAX_BYTES;
  const wb = readBook(buf, maxRows);

  const sheets: PlanSheet[] = [];
  const out: string[] = [];
  let truncated = false;
  let bytes = 0;
  /** Thêm 1 dòng nếu còn chỗ; hết chỗ thì trả false (dòng không được ghi). */
  const push = (line: string, reserve = 0): boolean => {
    const size = Buffer.byteLength(line, "utf8") + 1;
    if (bytes + size + reserve > maxBytes) return false;
    bytes += size;
    out.push(line);
    return true;
  };
  const cutNote = `(đã cắt — vượt giới hạn ${Math.round(maxBytes / 1024)} KB chữ)`;
  const noteSize = Buffer.byteLength(cutNote, "utf8") + 1; // chừa chỗ cho ghi chú cắt
  let full = false;

  const names = wb.SheetNames.slice(0, PLAN_FILE_MAX_SHEETS);
  const omittedSheets = wb.SheetNames.slice(PLAN_FILE_MAX_SHEETS);
  for (const name of names) {
    const ws = wb.Sheets[name];
    if (!ws) continue;
    const { rows, totalRows, totalCols, colsCut, clampedRows } = readSheet(ws);
    const cols = rows.reduce((m, r) => Math.max(m, r.length), 0);
    if (rows.length === 0 || cols === 0) continue; // sheet không có dữ liệu: bỏ qua
    sheets.push({ name, rows: totalRows, cols: totalCols });

    const hidden = wb.Workbook?.Sheets?.find((s) => s.name === name)?.Hidden;
    const head = [`## Sheet: ${name}`, ...(hidden ? ["(sheet ẩn)"] : []), ""];
    const { lines, cut } = sheetLines(rows, cols, maxRows);
    const rowCut = cut + clampedRows;
    if (rowCut > 0 || colsCut) {
      truncated = true;
      const parts = [
        rowCut > 0 ? `${rowCut} dòng (mỗi sheet đọc tối đa ${maxRows} dòng)` : "",
        colsCut ? `các cột sau cột ${PLAN_TEXT_MAX_COLS}` : "",
      ].filter(Boolean);
      lines.push(`(đã cắt ${parts.join(", ")})`);
    }

    if (full) {
      // Hết chỗ: vẫn ghi tên sheet để Agent PO biết sheet tồn tại (vài chục byte mỗi sheet, tối đa 20 sheet).
      out.push("", `## Sheet: ${name}`, "(đã cắt)");
      continue;
    }
    if (out.length > 0) push("");
    for (const line of [...head, ...lines]) {
      if (!push(line, noteSize)) {
        truncated = true;
        full = true;
        push(cutNote);
        break;
      }
    }
  }

  if (omittedSheets.length > 0) {
    truncated = true;
    if (out.length > 0) out.push("");
    out.push(`(đã cắt — chỉ đọc ${PLAN_FILE_MAX_SHEETS} sheet đầu; bỏ qua: ${omittedSheets.join(", ")})`);
  }

  return { sheets, text: out.length ? out.join("\n") : EMPTY_TEXT, truncated };
}
