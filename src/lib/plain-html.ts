// Chuyển text thường (textarea) ↔ HTML đơn giản cho các field mô tả lưu dạng HTML (RichTextEditor).

const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ESCAPES[c]);
}

/** "Dòng 1\nDòng 2\n\nĐoạn 2" → "<p>Dòng 1<br>Dòng 2</p><p>Đoạn 2</p>". Rỗng → "". */
export function plainTextToHtml(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) return "";
  return trimmed
    .split(/\n{2,}/)
    .map((para) => `<p>${escapeHtml(para).replace(/\n/g, "<br>")}</p>`)
    .join("");
}

/**
 * OGS-427 — mô tả bước mẫu → HTML, MỖI DÒNG 1 ĐOẠN (mô tả việc cha của mẫu E-com = các dòng nghiệm thu): "Dòng 1\nDòng 2" →
 * "<p>Dòng 1</p><p>Dòng 2</p>". Bỏ dòng trống, cắt khoảng trắng đầu / cuối dòng. Rỗng → "".
 */
export function linesToParagraphs(text: string | null | undefined): string {
  return (text ?? "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => `<p>${escapeHtml(line)}</p>`)
    .join("");
}
