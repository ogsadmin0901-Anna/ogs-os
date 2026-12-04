// Mô tả của mục trên bảng Feedback (idea.description) — luật THUẦN, dùng chung client + server (OGS-8):
//  - Mục mới (nút góc màn hình, nút Add, ô sửa trên bảng) lưu HTML của RichTextEditor (có định dạng, ảnh).
//  - Mục cũ / mục do phiên trao đổi đưa vào (lib/discussion/add.ts) là chữ thuần, xuống dòng bằng "\n".
// Hiển thị / chép sang Backlog đều đi qua feedbackDescriptionHtml: chữ thuần → đoạn <p> (giữ xuống dòng, đã escape), HTML giữ nguyên
// (lọc an toàn ở lúc hiển thị — RichTextEditor chỉ giữ thẻ / ảnh R2 hợp lệ). Agent PO đọc chữ thuần qua htmlToText (lib/agent/feedback.ts).

import { hasRichContent } from "@/lib/rich-media";

/** Mô tả dài tối đa (ký tự HTML) — ảnh chỉ là URL R2 nên dư nhiều cho mô tả thật; chặn gửi thẳng chuỗi khổng lồ lên server. */
export const FEEDBACK_DESCRIPTION_MAX = 100_000;
export const FEEDBACK_DESCRIPTION_TOO_LONG = "Mô tả quá dài, vui lòng rút gọn";

/** HTML của trình soạn thảo luôn mở bằng 1 thẻ khối (TipTap) — chữ thuần (kể cả có dấu "<" giữa câu) thì không. */
const RICH_HTML_START = /^\s*<(p|h[1-6]|ul|ol|blockquote|pre|table|img|video|hr|div)(\s[^>]*)?\/?>/i;

export function isRichHtml(text: string): boolean {
  return RICH_HTML_START.test(text);
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** Chữ thuần → HTML: dòng trống tách đoạn, xuống dòng giữ nguyên (<br>), ký tự đặc biệt đã escape. */
export function plainToHtml(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => `<p>${p.split("\n").map(escapeHtml).join("<br>")}</p>`)
    .join("");
}

/** Mô tả đã lưu (HTML mới hoặc chữ thuần cũ) → HTML để hiển thị / sửa / chép sang việc. Trống → "". */
export function feedbackDescriptionHtml(description: string | null | undefined): string {
  const text = description?.trim() ?? "";
  if (!text) return "";
  return isRichHtml(text) ? text : plainToHtml(text);
}

/**
 * Mô tả gửi lên → giá trị lưu: trống / HTML rỗng của trình soạn thảo ("<p></p>") → null; còn lại cắt khoảng trắng hai đầu.
 * Dài quá FEEDBACK_DESCRIPTION_MAX → Error (action đổi sang ActionError).
 */
export function cleanFeedbackDescription(raw: string | null | undefined): string | null {
  const text = raw?.trim() ?? "";
  if (!text) return null;
  if (isRichHtml(text) && !hasRichContent(text)) return null;
  if (text.length > FEEDBACK_DESCRIPTION_MAX) throw new Error(FEEDBACK_DESCRIPTION_TOO_LONG);
  return text;
}
