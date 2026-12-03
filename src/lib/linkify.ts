// Tự nhận URL trong chữ thành link bấm được (owner 2026-10-30: "URL không nhấn được để mở web như các phần mềm khác").
// Chỉ http(s):// và www. — không nhận scheme khác (javascript:, data:…). THUẦN — test: linkify.test.ts.
//  - splitLinks: chữ thuần (chat) → các đoạn chữ / link.
//  - linkifyHtml: HTML mô tả (TipTap) → bọc URL nằm trong chữ (ngoài thẻ <a>) bằng <a href>; HTML sau đó vẫn qua bộ lọc
//    SafeLink của RichTextEditor.

export type LinkPart = { kind: "text"; text: string } | { kind: "link"; text: string; href: string };

const URL_RE = /\b(?:https?:\/\/|www\.)[^\s<>"'`]+/gi;
/** Dấu câu cuối URL thường thuộc câu chứ không thuộc link ("xem https://a.com." / "(https://a.com)"). */
const TRAILING = /[.,;:!?'"”’»…]+$/;

function trimUrl(raw: string): string {
  let url = raw.replace(TRAILING, "");
  // Ngoặc đóng thừa (không có ngoặc mở tương ứng trong URL) → bỏ, lặp tới khi cân.
  for (const [open, close] of [["(", ")"], ["[", "]"], ["{", "}"]] as const) {
    while (url.endsWith(close) && url.split(close).length > url.split(open).length) url = url.slice(0, -1).replace(TRAILING, "");
  }
  return url;
}

export function hrefOf(url: string): string {
  return /^www\./i.test(url) ? `https://${url}` : url;
}

export function splitLinks(text: string): LinkPart[] {
  const parts: LinkPart[] = [];
  let last = 0;
  for (const match of text.matchAll(URL_RE)) {
    const url = trimUrl(match[0]);
    // "www." trần / "https://" trần → không phải link.
    if (!/^(?:https?:\/\/|www\.)[^./]+\.[^.]/i.test(url)) continue;
    const start = match.index;
    if (start > last) parts.push({ kind: "text", text: text.slice(last, start) });
    parts.push({ kind: "link", text: url, href: hrefOf(url) });
    last = start + url.length;
  }
  if (last < text.length) parts.push({ kind: "text", text: text.slice(last) });
  return parts;
}

/** Thực thể HTML ngắt URL (chữ đã escape: "&lt;", "&gt;", "&quot;", "&#39;", "&nbsp;") — tách ra trước khi tìm URL. */
const ENTITY_STOP = /(&(?:lt|gt|quot|#39|#x27|nbsp);)/i;

function linkifyEscapedText(text: string): string {
  return text
    .split(ENTITY_STOP)
    .map((segment, i) =>
      i % 2 === 1
        ? segment
        : splitLinks(segment)
            .map((part) => (part.kind === "text" ? part.text : `<a href="${part.href}">${part.text}</a>`))
            .join(""),
    )
    .join("");
}

/**
 * Bọc URL trong phần CHỮ của HTML (không đụng thẻ, thuộc tính, chữ đã nằm trong <a>) bằng <a href>. HTML vào là của
 * TipTap (getHTML — chữ đã escape), không phải HTML tuỳ ý; kết quả vẫn được TipTap lọc khi parse.
 */
export function linkifyHtml(html: string): string {
  if (!/(?:https?:\/\/|www\.)/i.test(html)) return html;
  let inAnchor = 0;
  return html
    .split(/(<[^>]*>)/)
    .map((chunk) => {
      if (chunk.startsWith("<")) {
        if (/^<a[\s>]/i.test(chunk)) inAnchor += 1;
        else if (/^<\/a\s*>/i.test(chunk)) inAnchor = Math.max(0, inAnchor - 1);
        return chunk;
      }
      return inAnchor > 0 || !chunk ? chunk : linkifyEscapedText(chunk);
    })
    .join("");
}
