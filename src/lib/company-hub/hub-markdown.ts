import { safeHref } from "@/lib/company-hub/hub-model";

// Markdown tối giản cho "Nội dung ngắn" của Training (OGS-34). THUẦN — trả cây khối / chữ, màn hình dựng bằng React (không chèn
// HTML thô → không có XSS). Hỗ trợ: # / ## / ### tiêu đề, - * gạch đầu dòng, 1. đánh số, **đậm**, *nghiêng*, `mã`, [chữ](link http(s)).

export type MdInline =
  | { type: "text"; text: string }
  | { type: "strong"; text: string }
  | { type: "em"; text: string }
  | { type: "code"; text: string }
  | { type: "link"; text: string; href: string };

export type MdBlock =
  | { type: "heading"; level: 1 | 2 | 3; inline: MdInline[] }
  | { type: "paragraph"; inline: MdInline[] }
  | { type: "list"; ordered: boolean; items: MdInline[][] };

const INLINE = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)\s]+\)|\*[^*\s][^*]*\*)/g;

export function parseInline(text: string): MdInline[] {
  const out: MdInline[] = [];
  let last = 0;
  for (const m of text.matchAll(INLINE)) {
    const token = m[0];
    const at = m.index ?? 0;
    if (at > last) out.push({ type: "text", text: text.slice(last, at) });
    if (token.startsWith("**")) out.push({ type: "strong", text: token.slice(2, -2) });
    else if (token.startsWith("`")) out.push({ type: "code", text: token.slice(1, -1) });
    else if (token.startsWith("[")) {
      const close = token.indexOf("](");
      const label = token.slice(1, close);
      const href = safeHref(token.slice(close + 2, -1));
      out.push(href ? { type: "link", text: label, href } : { type: "text", text: label });
    } else out.push({ type: "em", text: token.slice(1, -1) });
    last = at + token.length;
  }
  if (last < text.length) out.push({ type: "text", text: text.slice(last) });
  return out;
}

const HEADING = /^(#{1,3})\s+(.*)$/;
const BULLET = /^\s*[-*]\s+(.*)$/;
const NUMBERED = /^\s*\d+[.)]\s+(.*)$/;

export function parseMarkdown(src: string | null | undefined): MdBlock[] {
  const blocks: MdBlock[] = [];
  let para: string[] = [];
  let list: { ordered: boolean; items: MdInline[][] } | null = null;
  const flushPara = () => {
    if (para.length) blocks.push({ type: "paragraph", inline: parseInline(para.join(" ")) });
    para = [];
  };
  const flushList = () => {
    if (list) blocks.push({ type: "list", ...list });
    list = null;
  };
  for (const raw of (src ?? "").replace(/\r\n?/g, "\n").split("\n")) {
    const line = raw.trimEnd();
    if (!line.trim()) {
      flushPara();
      flushList();
      continue;
    }
    const h = HEADING.exec(line);
    if (h) {
      flushPara();
      flushList();
      blocks.push({ type: "heading", level: h[1].length as 1 | 2 | 3, inline: parseInline(h[2]) });
      continue;
    }
    const b = BULLET.exec(line);
    const n = b ? null : NUMBERED.exec(line);
    if (b || n) {
      flushPara();
      const ordered = !!n;
      if (list && list.ordered !== ordered) flushList();
      list ??= { ordered, items: [] };
      list.items.push(parseInline((b ?? n)![1]));
      continue;
    }
    flushList();
    para.push(line.trim());
  }
  flushPara();
  flushList();
  return blocks;
}

// ---------- Markdown cũ → HTML cho trình soạn thảo (OGS-99) ----------
// Bài cũ / bài mẫu viết markdown: mở form Sửa thì chuyển sang HTML (đã escape) để RichTextEditor sửa tiếp; lưu lại thì theo HTML.

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function inlineHtml(parts: MdInline[]): string {
  return parts
    .map((p) => {
      const text = escapeHtml(p.text);
      switch (p.type) {
        case "strong":
          return `<strong>${text}</strong>`;
        case "em":
          return `<em>${text}</em>`;
        case "code":
          return `<code>${text}</code>`;
        case "link":
          return `<a href="${escapeHtml(p.href)}" target="_blank" rel="noopener noreferrer">${text}</a>`;
        default:
          return text;
      }
    })
    .join("");
}

export function markdownToHtml(src: string | null | undefined): string {
  return parseMarkdown(src)
    .map((b) => {
      if (b.type === "heading") return `<h${b.level}>${inlineHtml(b.inline)}</h${b.level}>`;
      if (b.type === "list") {
        const tag = b.ordered ? "ol" : "ul";
        return `<${tag}>${b.items.map((item) => `<li><p>${inlineHtml(item)}</p></li>`).join("")}</${tag}>`;
      }
      return `<p>${inlineHtml(b.inline)}</p>`;
    })
    .join("");
}
