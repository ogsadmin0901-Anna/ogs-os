// Lưới kiểu Excel dùng chung — đọc / ghi clipboard (TSV của Excel, Google Sheets). THUẦN — test: sheet-clipboard.test.ts.
// parseClipboardText: Sheet KPI (ô số, đoán dấu tách). parseTsvText / toTsvText: ô chữ (Sheet khách hàng EXC-2027) —
// chỉ tách theo tab, ô có xuống dòng / tab / ngoặc kép nằm trong ngoặc kép như Excel / Google Sheets chép ra.

/** Tách 1 dòng theo `sep`, tôn trọng ô trong ngoặc kép ("a""b" → a"b). */
function splitQuoted(line: string, sep: string): string[] {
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
      out.push(cur);
      cur = "";
    } else cur += ch;
  }
  out.push(cur);
  return out;
}

const PLAIN_NUMBER = /^\s*-?\d+(\.\d+)?\s*$/;

/** Chọn dấu tách cột: tab (Excel / Sheets) · ";" · "," chỉ khi mọi ô là số trơn ("1,2tr" là 1 ô, không phải 2). */
function detectSeparator(lines: readonly string[]): string | null {
  if (lines.some((l) => l.includes("\t"))) return "\t";
  if (lines.some((l) => l.includes(";"))) return ";";
  if (lines.some((l) => l.includes(","))) {
    const cells = lines.flatMap((l) => splitQuoted(l, ","));
    if (cells.length > lines.length && cells.every((c) => c.trim() === "" || PLAIN_NUMBER.test(c))) return ",";
  }
  return null;
}

/** Văn bản clipboard (TSV / CSV) → ma trận chuỗi. Bỏ dòng trống cuối (Excel luôn thêm "\r\n"). Dùng cho ô số (KPI). */
export function parseClipboardText(text: string): string[][] {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  while (lines.length > 0 && lines[lines.length - 1].trim() === "") lines.pop();
  if (lines.length === 0) return [];
  const sep = detectSeparator(lines);
  return lines.map((line) => (sep ? splitQuoted(line, sep) : [line]));
}

/**
 * Ô bắt đầu bằng ngoặc kép: tìm ngoặc đóng ngay trước tab / xuống dòng / hết chuỗi ("" = 1 ngoặc kép).
 * Trả nội dung + vị trí sau ngoặc đóng; không có ngoặc đóng hợp lệ → null (ô đó là chữ thường, vd `"abc`).
 */
function readQuoted(text: string, start: number): { value: string; end: number } | null {
  let value = "";
  for (let i = start + 1; i < text.length; i++) {
    const ch = text[i];
    if (ch !== '"') {
      value += ch;
      continue;
    }
    if (text[i + 1] === '"') {
      value += '"';
      i++;
      continue;
    }
    const next = text[i + 1];
    if (next === undefined || next === "\t" || next === "\n") return { value, end: i + 1 };
    return null;
  }
  return null;
}

/**
 * TSV chép từ Excel / Google Sheets → ma trận chữ (giữ nguyên chữ, không đoán dấu tách khác ngoài tab — chữ có ";" / ","
 * vẫn là 1 ô). Ô trong ngoặc kép được phép chứa xuống dòng / tab. Bỏ dòng trống cuối.
 */
export function parseTsvText(raw: string): string[][] {
  const text = raw.replace(/\r\n?/g, "\n");
  const rows: string[][] = [];
  let row: string[] = [];
  let i = 0;
  for (;;) {
    const quoted = text[i] === '"' ? readQuoted(text, i) : null;
    if (quoted) {
      row.push(quoted.value);
      i = quoted.end;
    } else {
      // Ô thường: đọc tới tab / xuống dòng.
      let j = i;
      while (j < text.length && text[j] !== "\t" && text[j] !== "\n") j++;
      row.push(text.slice(i, j));
      i = j;
    }
    if (i >= text.length) {
      rows.push(row);
      break;
    }
    const sep = text[i];
    i++;
    if (sep === "\n") {
      rows.push(row);
      row = [];
    }
  }
  while (rows.length > 0 && rows[rows.length - 1].every((c) => c.trim() === "")) rows.pop();
  return rows;
}

/** Ma trận chữ → TSV (Excel / Google Sheets dán lại đúng ô): ô có tab / xuống dòng / ngoặc kép bọc ngoặc kép. */
export function toTsvText(matrix: readonly (readonly string[])[]): string {
  const quote = (v: string) => (/[\t\n\r"]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  return matrix.map((row) => row.map(quote).join("\t")).join("\n");
}
