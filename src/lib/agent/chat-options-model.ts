// Lựa chọn để BẤM trong khung chat: tin của Agent kết thúc bằng các dòng "▸ …" (bộ chạy arena-agent viết khi AI hỏi lại)
// → khung chat hiện mỗi dòng thành 1 nút, bấm = gửi đúng chữ đó làm câu trả lời.
// Không lưu gì thêm vào tin: lựa chọn nằm ngay trong chữ, app chưa có nút vẫn đọc được như danh sách. THUẦN — dùng được ở client, có test.

/** Ký hiệu đầu dòng của 1 lựa chọn (cùng ký hiệu với bộ chạy arena-agent). */
export const OPTION_MARK = "▸";
export const OPTIONS_MAX = 6;

/** Dòng lựa chọn cho câu hỏi do server viết (vd "Đồng ý" / "Huỷ"). */
export const optionLines = (options: readonly string[]) => options.map((o) => `${OPTION_MARK} ${o}`).join("\n");

/**
 * Tách các dòng lựa chọn ở CUỐI tin. Không có (hoặc chỉ 1 dòng — không phải lựa chọn) → options rỗng, text giữ nguyên.
 * Dòng "▸" ở giữa tin không tính: chỉ khối liền nhau ở cuối.
 */
export function splitOptions(content: string): { text: string; options: string[] } {
  const lines = content.trimEnd().split("\n");
  const options: string[] = [];
  let end = lines.length;
  while (end > 0) {
    const line = lines[end - 1]!.trim();
    if (!line.startsWith(OPTION_MARK)) break;
    const option = line.slice(OPTION_MARK.length).trim();
    if (!option) break;
    options.unshift(option);
    end--;
  }
  if (options.length < 2 || options.length > OPTIONS_MAX) return { text: content, options: [] };
  return { text: lines.slice(0, end).join("\n").trimEnd(), options };
}

/** So chữ không kể hoa thường / khoảng trắng thừa / dấu chấm cuối. */
const norm = (t: string) => t.replace(/\s+/g, " ").trim().replace(/[.!?]+$/, "").toLowerCase();

/** Lựa chọn mà câu trả lời đã chọn (vị trí trong `options`). Không khớp lựa chọn nào → null (người tự gõ / không trả lời). THUẦN. */
export function pickedOption(options: readonly string[], answer: string): number | null {
  const a = norm(answer);
  if (!a) return null;
  const i = options.findIndex((o) => norm(o) === a);
  return i === -1 ? null : i;
}
