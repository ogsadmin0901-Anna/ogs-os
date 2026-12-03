// Mô tả của 1 đề xuất ở Discovery (hộp "Đề xuất User Story": chỉ Tên + Mô tả chữ thuần).
// Module THUẦN (client + server). Server dựng HTML mô tả từ chữ thuần (escape hết) — client không gửi HTML.
// HTML khớp RichTextEditor (@tiptap StarterKit: <p>) → panel hiện gọn, sửa tiếp được trong editor.

/** Độ dài tối đa (ký tự) của ô Mô tả. */
export const PROPOSAL_DESCRIPTION_MAX = 5000;

const HTML_ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (ch) => HTML_ESCAPES[ch]);
}

/** HTML mô tả của đề xuất: mỗi dòng không trống (đã trim) thành 1 <p> (escape). Trống → null (không có mô tả). */
export function proposalDescriptionHtml(text: string | null | undefined): string | null {
  const lines = (text ?? "").split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  return lines.length > 0 ? lines.map((line) => `<p>${escapeHtml(line)}</p>`).join("") : null;
}
