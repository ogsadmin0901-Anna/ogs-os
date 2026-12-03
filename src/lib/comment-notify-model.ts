// Thông báo bình luận (src/actions/comments.ts notifyComment). THUẦN — có test (comment-notify-model.test.ts).
//
// Owner 2026-11-20: "thông báo quá nhiều" — đo prod 7 ngày: 773 thông báo "New comment on work item", 752 cái do BOT viết bình luận
// (báo tiến độ, ĐÃ NHẬN, kết quả kiểm…) và 380 cái gửi cho chính bot (không ai đọc). Việc quan trọng của bot đã có thông báo riêng
// (Chờ duyệt code, Cần người, Việc chờ bạn, PO đề xuất) và câu hỏi của bot @nhắc đúng người → giữ thông báo @nhắc, bỏ phần còn lại.
// Tiêu đề phải nói rõ việc nào ("EXC-1466 Hoàn thiện…"), không còn "New comment on work item".

const TITLE_MAX = 255;
const SUBJECT_MAX = 120;

/** Gộp: thông báo bình luận CHƯA ĐỌC của cùng việc trong bấy lâu → cập nhật dòng đó thay vì thêm dòng mới. */
export const COMMENT_MERGE_WINDOW_MS = 12 * 60 * 60_000;

/** Đối tượng được bình luận: "EXC-1466 Hoàn thiện phần tab…" (không có mã thì chỉ tên). */
export function commentSubject(code: string | null, title: string): string {
  const name = title.replace(/\s+/g, " ").trim();
  const short = [...name].length > SUBJECT_MAX ? `${[...name].slice(0, SUBJECT_MAX - 1).join("")}…` : name;
  return code ? `${code} ${short}`.trim() : short || "(không tên)";
}

const cap = (s: string) => ([...s].length > TITLE_MAX ? `${[...s].slice(0, TITLE_MAX - 1).join("")}…` : s);

/** Tiêu đề thông báo người theo dõi — CỐ ĐỊNH theo việc (để gộp nhiều bình luận cùng việc vào 1 dòng). */
export function watcherTitle(kindLabel: string, subject: string): string {
  return cap(`${kindLabel}: ${subject}`);
}

/** Tiêu đề khi được @nhắc. */
export function mentionTitle(authorName: string, subject: string): string {
  return cap(`${authorName} nhắc bạn: ${subject}`);
}

/** Nội dung: "Bình: <đoạn đầu bình luận>". */
export function commentMessage(authorName: string, preview: string): string {
  const text = preview.replace(/\s+/g, " ").trim();
  return text ? `${authorName}: ${text}` : `${authorName} đã bình luận`;
}

/**
 * Ai nhận thông báo người theo dõi: bình luận của BOT → không ai (chỉ còn @nhắc); người nhận là bot → bỏ. Thông báo @nhắc: bỏ người nhận
 * là bot (bot đọc việc qua API, không đọc thông báo).
 */
export function noticeRecipients(input: {
  authorIsBot: boolean;
  watcherIds: readonly string[];
  mentionedIds: readonly string[];
  botIds: ReadonlySet<string>;
}): { watchers: string[]; mentioned: string[] } {
  const human = (id: string) => !input.botIds.has(id);
  return {
    mentioned: input.mentionedIds.filter(human),
    watchers: input.authorIsBot ? [] : input.watcherIds.filter(human),
  };
}
