// Ô "Hướng dẫn chi tiết cho Agent" của việc (owner 2026-11-25): người giao viết luồng / cách làm chi tiết cho việc khó (vd admin → app người dùng
// → bảng điểm: repo nào, sửa ở đâu, dữ liệu đi qua đâu, kiểm thế nào). Khác Mô tả: PO được viết lại Mô tả (spec), ô này giữ NGUYÊN VĂN —
// không bot nào sửa; mọi bot đọc như hướng dẫn phải làm theo. HTML (cùng trình soạn với Mô tả — ảnh / link). Luật thuần ở đây.

import { htmlToPlainText } from "@/lib/calendar-discussion";

/** Số ký tự chữ tối đa (không tính thẻ HTML). */
export const AGENT_GUIDE_TEXT_MAX = 20_000;
/** HTML tối đa (ảnh / link làm HTML dài hơn chữ nhiều). */
export const AGENT_GUIDE_HTML_MAX = 200_000;

/** Nhãn hiển thị + nhãn lịch sử việc. */
export const AGENT_GUIDE_LABEL = "Hướng dẫn chi tiết cho Agent";
/** Tên trường trong lịch sử việc (task_activity.field). */
export const AGENT_GUIDE_ACTIVITY_FIELD = "agentGuide";

export class AgentGuideInputError extends Error {}

/** Có nội dung thật (chữ, hoặc ảnh / video / bảng). THUẦN. */
function hasContent(html: string): boolean {
  return htmlToPlainText(html).length > 0 || /<(img|video|table|hr)\b/i.test(html);
}

/** Kiểm + chuẩn hoá giá trị người gửi: rỗng / chỉ thẻ trống → null; quá dài → AgentGuideInputError. THUẦN. */
export function parseAgentGuide(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string") throw new AgentGuideInputError("Hướng dẫn chi tiết cho Agent không hợp lệ");
  const html = value.trim();
  if (!hasContent(html)) return null;
  if (html.length > AGENT_GUIDE_HTML_MAX) throw new AgentGuideInputError("Hướng dẫn chi tiết cho Agent quá dài (nhiều ảnh / định dạng) — rút gọn bớt");
  const chars = htmlToPlainText(html).length;
  if (chars > AGENT_GUIDE_TEXT_MAX) {
    throw new AgentGuideInputError(`Hướng dẫn chi tiết cho Agent dài ${chars.toLocaleString("vi-VN")} ký tự — tối đa ${AGENT_GUIDE_TEXT_MAX.toLocaleString("vi-VN")}`);
  }
  return html;
}

/** Giá trị ghi vào lịch sử việc: 120 ký tự đầu của chữ (null = đã xoá). THUẦN. */
export function agentGuideActivityValue(html: string | null): string | null {
  if (!html) return null;
  const text = htmlToPlainText(html).replace(/\s+/g, " ").trim();
  if (!text) return "(ảnh / bảng)";
  return text.length > 120 ? `${text.slice(0, 117)}…` : text;
}
