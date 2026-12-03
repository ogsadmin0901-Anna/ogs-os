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
