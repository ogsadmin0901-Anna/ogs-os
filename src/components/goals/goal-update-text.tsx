import { Fragment } from "react";

// Nội dung update kiểu Jira: giữ xuống dòng (CSS pre-wrap) + biến link http(s) thành <a>.
// KHÔNG dùng innerHTML — mọi đoạn chữ còn lại là text node nên React tự escape.

const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
const pad2 = (n: number) => String(n).padStart(2, "0");

/** "17/10/2026 14:05" giờ Việt Nam (UTC+7, không DST) — tự tính nên server/client ra cùng chuỗi (không lệch hydrate). */
export function fmtDateTimeVN(d: Date | string): string {
  const x = new Date(new Date(d).getTime() + VN_OFFSET_MS);
  return `${pad2(x.getUTCDate())}/${pad2(x.getUTCMonth() + 1)}/${x.getUTCFullYear()} ${pad2(x.getUTCHours())}:${pad2(x.getUTCMinutes())}`;
}

const URL_RE = /https?:\/\/[^\s<>"'`]+/gi;
const TRAILING_PUNCT = ".,;:!?'\"…";
const HAS_HOST = /^https?:\/\/[^/?#]+/i;

function countChar(s: string, ch: string): number {
  return s.split(ch).length - 1;
}

/** Bỏ dấu câu dính cuối link: "xem https://a.com/x." / "(https://a.com)" → không nuốt "." hay ")". */
function trimUrl(raw: string): string {
  let url = raw;
  for (;;) {
    const last = url[url.length - 1];
    const unbalanced =
      (last === ")" && countChar(url, ")") > countChar(url, "(")) ||
      (last === "]" && countChar(url, "]") > countChar(url, "["));
    if (!last || !(TRAILING_PUNCT.includes(last) || unbalanced)) return url;
    url = url.slice(0, -1);
  }
}

export interface TextSegment {
  text: string;
  /** Có → đoạn này là link (luôn bắt đầu bằng http:// hoặc https://). */
  href?: string;
}

/** Tách chữ thường / link http(s). Link thiếu host (VD "https://") giữ nguyên là chữ. */
export function splitLinks(text: string): TextSegment[] {
  const segments: TextSegment[] = [];
  let cursor = 0;
  for (const match of text.matchAll(URL_RE)) {
    const start = match.index ?? 0;
    const url = trimUrl(match[0]);
    if (!HAS_HOST.test(url)) continue;
    if (start > cursor) segments.push({ text: text.slice(cursor, start) });
    segments.push({ text: url, href: url });
    cursor = start + url.length;
  }
  if (cursor < text.length) segments.push({ text: text.slice(cursor) });
  return segments;
}

/** Text thường + link mở tab mới. Đặt trong phần tử có `whitespace-pre-wrap` để giữ xuống dòng. */
export function LinkifiedText({ text }: { text: string }) {
  return (
    <>
      {splitLinks(text).map((seg, i) =>
        seg.href ? (
          <a
            key={i}
            href={seg.href}
            target="_blank"
            rel="noopener noreferrer"
            className="font-medium text-blue-600 underline-offset-2 hover:underline focus-visible:underline"
          >
            {seg.text}
          </a>
        ) : (
          <Fragment key={i}>{seg.text}</Fragment>
        ),
      )}
    </>
  );
}
