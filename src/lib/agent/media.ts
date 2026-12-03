import { htmlToText } from "./markdown";

// Ảnh / video / tệp người chèn vào mô tả + bình luận (RichTextEditor: <img src>, <video src>, chip tệp <a class="rte-file">) cho bot.
// htmlToText bỏ mọi thẻ nên trước đây bot không biết US có ảnh. Ở đây giữ lại chỗ đặt (dấu [Ảnh 1: url] trong chữ) + danh sách để
// bot tải về xem. THUẦN — có test.

export type MediaKind = "image" | "video" | "file";

export interface MediaRef {
  kind: MediaKind;
  url: string;
  /** Tên tệp (chip tệp) — ảnh / video không có. */
  name: string | null;
}

const decode = (s: string) => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

function attr(tag: string, name: string): string | null {
  const m = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i").exec(tag);
  const v = m ? (m[1] ?? m[2] ?? "").trim() : "";
  return v ? decode(v) : null;
}

const MEDIA_TAG = /<img\b[^>]*>|<video\b[^>]*>[\s\S]*?<\/video>|<video\b[^>]*\/?>|<a\b[^>]*>[\s\S]*?<\/a>/gi;

/** Thẻ HTML → MediaRef (null = không phải ảnh / video / chip tệp, vd link thường). */
function toMedia(tag: string): MediaRef | null {
  const open = /^<[^>]*>/.exec(tag)?.[0] ?? tag;
  if (/^<img\b/i.test(tag)) {
    const url = attr(open, "src");
    return url ? { kind: "image", url, name: null } : null;
  }
  if (/^<video\b/i.test(tag)) {
    const url = attr(open, "src") ?? attr(/<source\b[^>]*>/i.exec(tag)?.[0] ?? "", "src");
    return url ? { kind: "video", url, name: null } : null;
  }
  const cls = attr(open, "class") ?? "";
  const href = attr(open, "href");
  if (!href || !/(^|\s)rte-file(\s|$)/.test(cls)) return null;
  // Chữ chip: "📎 bao-cao.pdf · 1,2 MB" → lấy tên tệp.
  const label = htmlToText(tag.replace(/^<[^>]*>/, "").replace(/<\/a>$/i, ""));
  const name = label.replace(/^📎\s*/u, "").replace(/\s*·[^·]*$/, "").trim() || null;
  return { kind: "file", url: href, name };
}

/** Mọi ảnh / video / chip tệp trong 1 đoạn HTML, theo thứ tự xuất hiện (trùng url → giữ 1). */
export function extractMedia(html: string): MediaRef[] {
  const seen = new Set<string>();
  const out: MediaRef[] = [];
  for (const tag of html.match(MEDIA_TAG) ?? []) {
    const m = toMedia(tag);
    if (m && !seen.has(m.url)) {
      seen.add(m.url);
      out.push(m);
    }
  }
  return out;
}

const KIND_LABEL: Record<MediaKind, string> = { image: "Ảnh", video: "Video", file: "Tệp" };

/**
 * Như htmlToText nhưng giữ chỗ của ảnh / video / tệp: `[Ảnh 2: https://…]`, `[Tệp bao-cao.pdf: https://…]`. Số thứ tự đếm theo
 * `counter` (dùng chung cho cả task → khớp với số trong danh sách media mà API trả kèm). `onNew` được gọi khi gặp url lần đầu.
 */
export function htmlToTextWithMedia(
  html: string,
  counter: { n: number } = { n: 0 },
  urls = new Map<string, number>(),
  onNew?: (media: MediaRef, n: number) => void,
): string {
  const marked = html.replace(MEDIA_TAG, (tag) => {
    const m = toMedia(tag);
    if (!m) return tag;
    let n = urls.get(m.url);
    if (n === undefined) {
      n = ++counter.n;
      urls.set(m.url, n);
      onNew?.(m, n);
    }
    const label = m.kind === "file" && m.name ? `Tệp ${n} "${m.name}"` : `${KIND_LABEL[m.kind]} ${n}`;
    // Thẻ <p> bao ngoài để dấu đứng riêng 1 dòng như trên màn hình; escape để htmlToText không coi là thẻ.
    return `<p>[${label}: ${m.url.replace(/</g, "&lt;").replace(/>/g, "&gt;")}]</p>`;
  });
  return htmlToText(marked);
}

/** Ảnh / tệp nằm trên kho R2 của app (bot tải được, an toàn) — link ngoài thì chỉ báo, không tải. */
export function isHostedMedia(url: string, publicBase: string | undefined): boolean {
  if (!publicBase) return false;
  const base = publicBase.replace(/\/+$/, "") + "/";
  return url.startsWith(base);
}

/** Loại media theo mime của file đính kèm. */
export function mediaKindFromMime(mime: string | null | undefined): MediaKind {
  if (mime?.startsWith("image/")) return "image";
  if (mime?.startsWith("video/")) return "video";
  return "file";
}
