// Ghim tin + giao việc từ tin trong Chat (OGS-225, Anna chốt 23/12). THUẦN — dùng chung server (actions/chat-pins.ts) và trình duyệt.
//   - Ghim: mọi thành viên kênh ghim / bỏ ghim được; tối đa PIN_LIMIT tin mỗi kênh; chỉ tin cấp kênh (trả lời trong luồng không ghim).
//     Tin ghim hiện ở thanh đầu kênh (components/chat/pinned-messages-bar.tsx), mới ghim đứng đầu.
//   - Giao việc: mở form Tạo việc (QuickCreateDialog) điền sẵn tên + mô tả = nội dung tin, kèm link quay về tin (/chat/<kênh>?m=<tin>).

export const PIN_LIMIT = 10;

/** Lý do không ghim được (khoá chữ components.chat.pinBar.errors.*), "already" = đã ghim rồi (không lỗi, giữ nguyên), null = ghim được. */
export type PinDecision = "reply" | "limit" | "already" | null;

export function pinDecision(input: { isReply: boolean; alreadyPinned: boolean; pinnedCount: number }): PinDecision {
  if (input.isReply) return "reply";
  if (input.alreadyPinned) return "already";
  if (input.pinnedCount >= PIN_LIMIT) return "limit";
  return null;
}

export interface PinnedMessageView {
  id: string;
  content: string;
  authorId: string;
  authorName: string | null;
  createdAt: string;
  pinnedAt: string;
  pinnedByName: string | null;
  fileCount: number;
}

/** Mới ghim đứng đầu (cùng lúc → tin mới hơn trước). */
export function sortPins<T extends { pinnedAt: string; createdAt: string }>(pins: readonly T[]): T[] {
  return [...pins].sort((a, b) => b.pinnedAt.localeCompare(a.pinnedAt) || b.createdAt.localeCompare(a.createdAt));
}

/** 1 dòng ngắn của tin (thanh ghim): gộp khoảng trắng / xuống dòng, cắt ở `max` ký tự kèm "…". Rỗng → "" (tin chỉ có tệp). */
export function pinSnippet(content: string, max = 140): string {
  const flat = content.replace(/\s+/g, " ").trim();
  if (flat.length <= max) return flat;
  return `${flat.slice(0, max - 1).trimEnd()}…`;
}

const ID_RE = /^[A-Za-z0-9_-]{1,40}$/;

/** Link mở lại đúng tin trong Chat (mô tả việc giao từ tin, thanh ghim). */
export function chatMessageHref(channelId: string, messageId: string): string {
  return `/chat/${encodeURIComponent(channelId)}?m=${encodeURIComponent(messageId)}`;
}

/** Mã tin cần nhảy tới từ `?m=` (không hợp lệ → null). */
export function jumpTargetOf(param: string | null | undefined): string | null {
  if (!param || !ID_RE.test(param)) return null;
  return param;
}

/** Tối đa bao nhiêu tin nạp thêm khi nhảy tới 1 tin cũ chưa có trên màn (từ tin đó tới tin cũ nhất đang hiện). */
export const JUMP_LOAD_MAX = 300;

const TITLE_MAX = 200;

const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export interface MessageTaskDraft {
  title: string;
  /** HTML cho ô Mô tả (RichTextEditor). */
  description: string;
}

/**
 * Nội dung điền sẵn form Tạo việc từ 1 tin: tên = dòng đầu có chữ của tin (≤ 200 ký tự); mô tả = cả tin (giữ xuống dòng) + dòng nguồn
 * "<source> <a href=link>openLabel</a>". Tin chỉ có tệp → tên rỗng (người dùng tự gõ). Người làm / space để form chọn.
 */
export function messageTaskDraft(input: {
  content: string;
  href: string;
  /** Câu nguồn đã dịch, vd "Từ tin nhắn của An lúc 14:05, 23/12/2026:". */
  source: string;
  openLabel: string;
}): MessageTaskDraft {
  const firstLine = input.content.split("\n").map((l) => l.replace(/\s+/g, " ").trim()).find((l) => l.length > 0) ?? "";
  const title = firstLine.length > TITLE_MAX ? `${firstLine.slice(0, TITLE_MAX - 1).trimEnd()}…` : firstLine;
  const body = input.content.trim()
    ? input.content
        .trim()
        .split(/\n{2,}/)
        .map((para) => `<p>${para.split("\n").map(escapeHtml).join("<br>")}</p>`)
        .join("")
    : "";
  const source = `<p><em>${escapeHtml(input.source)}</em> <a href="${escapeHtml(input.href)}">${escapeHtml(input.openLabel)}</a></p>`;
  return { title, description: body + source };
}
