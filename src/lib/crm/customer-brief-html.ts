// Brief khách hàng (OGS-134) — xử lý HTML của trình soạn (rich-text-editor / tiptap). THUẦN (dùng cả server lẫn trình duyệt), test:
// customer-brief-html.test.ts. Bộ đọc HTML tự viết, đủ cho HTML tiptap sinh ra (thẻ đóng mở đúng); HTML lạ / thiếu thẻ đóng vẫn không
// ném lỗi, chỉ ra chữ kém đẹp hơn.
//  - htmlToMarkdown: brief → markdown cho agent (bảng → bảng markdown; bảng gộp ô → mỗi hàng 1 dòng).
//  - htmlToParagraphs: chữ thuần theo đoạn (tiêu đề, đoạn, mỗi mục danh sách, mỗi hàng bảng là 1 đoạn) — để so sánh phiên bản.
//  - stripBriefMedia: bỏ ảnh / video (brief tắt tải ảnh). isBriefEmpty / sameBriefContent: luật "trống" và "không đổi".
//  - notesToHtml: chép ô Notes (chữ thuần) vào khung soạn. briefTemplateHtml: 6 tiêu đề của nút "Dùng mẫu".

export type HtmlNode = { type: "text"; text: string } | { type: "el"; tag: string; attrs: Record<string, string>; children: HtmlNode[] };

const VOID_TAGS = new Set(["br", "hr", "img", "input", "col", "wbr", "source", "meta", "link", "area", "base", "embed", "param", "track"]);
const SKIP_TAGS = new Set(["script", "style", "template", "head", "title"]);
const BLOCK_TAGS = new Set([
  "p", "div", "h1", "h2", "h3", "h4", "h5", "h6", "ul", "ol", "li", "blockquote", "pre", "table", "thead", "tbody", "tfoot", "tr",
  "hr", "section", "article", "header", "footer", "figure", "figcaption", "dl", "dt", "dd",
]);
const TOKEN = /<!--[\s\S]*?-->|<\/?([a-zA-Z][a-zA-Z0-9-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>|<|[^<]+/g;
const ATTR = /([^\s"'>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;

const NAMED_ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—", hellip: "…" };

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, code: string) => {
    if (code[0] === "#") {
      const n = code[1] === "x" || code[1] === "X" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : m;
    }
    return NAMED_ENTITIES[code.toLowerCase()] ?? m;
  });
}

function parseAttrs(raw: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of raw.matchAll(ATTR)) {
    const name = m[1].toLowerCase();
    out[name] = decodeEntities(m[2] ?? m[3] ?? m[4] ?? "");
  }
  return out;
}

/** HTML → cây nút. Thẻ đóng không khớp bị bỏ; thẻ chưa đóng tự đóng ở cuối. */
export function parseHtml(html: string): HtmlNode[] {
  const root: HtmlNode = { type: "el", tag: "#root", attrs: {}, children: [] };
  const stack: Extract<HtmlNode, { type: "el" }>[] = [root];
  let skipDepth = 0;
  for (const m of html.matchAll(TOKEN)) {
    const token = m[0];
    const top = stack[stack.length - 1];
    if (token.startsWith("<!--")) continue;
    const tag = m[1]?.toLowerCase();
    if (!tag) {
      if (skipDepth === 0) top.children.push({ type: "text", text: decodeEntities(token) });
      continue;
    }
    if (token.startsWith("</")) {
      const at = stack.map((n) => n.tag).lastIndexOf(tag);
      if (at > 0) {
        if (SKIP_TAGS.has(tag)) skipDepth = Math.max(0, skipDepth - 1);
        stack.length = at;
      }
      continue;
    }
    const el: Extract<HtmlNode, { type: "el" }> = { type: "el", tag, attrs: parseAttrs(m[2] ?? ""), children: [] };
    if (SKIP_TAGS.has(tag)) {
      skipDepth += 1;
      stack.push(el);
      continue;
    }
    if (skipDepth === 0) top.children.push(el);
    if (!VOID_TAGS.has(tag) && !/\/\s*$/.test(m[2] ?? "")) stack.push(el);
  }
  return root.children;
}

const isEl = (n: HtmlNode): n is Extract<HtmlNode, { type: "el" }> => n.type === "el";
const BR = "\u0001";

/** Gộp khoảng trắng như trình duyệt; xuống dòng của <br> giữ lại. */
function collapse(s: string): string {
  return s
    .replace(/[ \t\r\n\f\u00a0]+/g, " ")
    .split(BR)
    .map((line) => line.trim())
    .join("\n")
    .trim();
}

function textContent(n: HtmlNode): string {
  if (!isEl(n)) return n.text;
  if (n.tag === "br") return "\n";
  return n.children.map(textContent).join("");
}

// ---------- Markdown ----------

function inlineMd(n: HtmlNode): string {
  if (!isEl(n)) return n.text;
  const inner = () => n.children.map(inlineMd).join("");
  switch (n.tag) {
    case "br":
      return BR;
    case "img":
    case "video":
    case "input":
    case "label":
      return "";
    case "strong":
    case "b":
      return wrapMark(inner(), "**");
    case "em":
    case "i":
      return wrapMark(inner(), "*");
    case "s":
    case "strike":
    case "del":
      return wrapMark(inner(), "~~");
    case "code":
      return wrapMark(textContent(n), "`");
    case "a": {
      const text = inner();
      const href = n.attrs.href?.trim() ?? "";
      if (!href || /^javascript:/i.test(href)) return text;
      return collapse(text) && collapse(text) !== href ? `[${text.trim()}](${href})` : href;
    }
    default:
      return BLOCK_TAGS.has(n.tag) ? ` ${blocksMd(n.children).join(" ")} ` : inner();
  }
}

/** **x** — khoảng trắng đầu / cuối để ngoài dấu (markdown không nhận "** x**"). */
function wrapMark(text: string, mark: string): string {
  const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(text);
  if (!m || !m[2]) return text;
  return `${m[1]}${mark}${m[2]}${mark}${m[3]}`;
}

function blocksMd(nodes: readonly HtmlNode[]): string[] {
  const out: string[] = [];
  let inline = "";
  const flush = () => {
    const t = collapse(inline);
    if (t) out.push(t);
    inline = "";
  };
  for (const n of nodes) {
    if (isEl(n) && BLOCK_TAGS.has(n.tag)) {
      flush();
      out.push(...blockMd(n));
    } else inline += inlineMd(n);
  }
  flush();
  return out;
}

function blockMd(n: Extract<HtmlNode, { type: "el" }>): string[] {
  const heading = /^h([1-6])$/.exec(n.tag);
  if (heading) {
    const text = collapse(n.children.map(inlineMd).join("")).replace(/\n+/g, " ");
    return text ? [`${"#".repeat(Number(heading[1]))} ${text}`] : [];
  }
  switch (n.tag) {
    case "hr":
      return ["---"];
    case "ul":
    case "ol": {
      const list = listMd(n, 0);
      return list ? [list] : [];
    }
    case "table":
      return tableMd(n);
    case "pre": {
      const code = textContent(n).replace(/\n+$/, "");
      return code.trim() ? ["```\n" + code + "\n```"] : [];
    }
    case "blockquote":
      return blocksMd(n.children).map((b) =>
        b
          .split("\n")
          .map((line) => `> ${line}`)
          .join("\n"),
      );
    default:
      return blocksMd(n.children);
  }
}

function taskPrefix(li: Extract<HtmlNode, { type: "el" }>): string {
  if (li.attrs["data-type"] !== "taskItem" && li.attrs["data-checked"] === undefined) return "";
  return li.attrs["data-checked"] === "true" ? "[x] " : "[ ] ";
}

function listMd(list: Extract<HtmlNode, { type: "el" }>, depth: number): string {
  const indent = "  ".repeat(depth);
  const ordered = list.tag === "ol";
  let index = Number(list.attrs.start) || 1;
  const lines: string[] = [];
  for (const li of list.children) {
    if (!isEl(li)) {
      if (li.text.trim()) lines.push(`${indent}- ${collapse(li.text)}`);
      continue;
    }
    const content: HtmlNode[] = [];
    const nested: Extract<HtmlNode, { type: "el" }>[] = [];
    const collect = (nodes: readonly HtmlNode[]) => {
      for (const c of nodes) {
        if (isEl(c) && (c.tag === "ul" || c.tag === "ol")) nested.push(c);
        else if (isEl(c) && c.tag === "div" && li.attrs["data-type"] === "taskItem") collect(c.children);
        else content.push(c);
      }
    };
    collect(li.tag === "li" ? li.children : [li]);
    const marker = ordered ? `${index}.` : "-";
    index += 1;
    const body = blocksMd(content).join("\n").split("\n");
    lines.push(`${indent}${marker} ${taskPrefix(li)}${body[0] ?? ""}`.trimEnd());
    for (const more of body.slice(1)) lines.push(`${indent}  ${more}`);
    for (const sub of nested) {
      const text = listMd(sub, depth + 1);
      if (text) lines.push(text);
    }
  }
  return lines.join("\n");
}

function tableRows(table: Extract<HtmlNode, { type: "el" }>): Extract<HtmlNode, { type: "el" }>[] {
  const rows: Extract<HtmlNode, { type: "el" }>[] = [];
  const walk = (nodes: readonly HtmlNode[]) => {
    for (const n of nodes) {
      if (!isEl(n)) continue;
      if (n.tag === "tr") rows.push(n);
      else if (n.tag === "thead" || n.tag === "tbody" || n.tag === "tfoot") walk(n.children);
    }
  };
  walk(table.children);
  return rows;
}

const rowCells = (tr: Extract<HtmlNode, { type: "el" }>) => tr.children.filter((c): c is Extract<HtmlNode, { type: "el" }> => isEl(c) && (c.tag === "td" || c.tag === "th"));
const cellMd = (cell: Extract<HtmlNode, { type: "el" }>) => blocksMd(cell.children).join(" ").replace(/\s*\n\s*/g, " ").trim();
const hasNested = (n: HtmlNode, tags: ReadonlySet<string>): boolean => isEl(n) && n.children.some((c) => isEl(c) && (tags.has(c.tag) || hasNested(c, tags)));
const NESTED_BREAKERS = new Set(["table", "ul", "ol", "pre"]);

/** Bảng markdown khi được (không gộp ô, không bảng / danh sách lồng); không thì mỗi hàng 1 dòng "a | b | c". */
function tableMd(table: Extract<HtmlNode, { type: "el" }>): string[] {
  const rows = tableRows(table).map(rowCells).filter((cells) => cells.length > 0);
  if (rows.length === 0) return [];
  const merged = rows.some((cells) => cells.some((c) => Number(c.attrs.colspan ?? 1) > 1 || Number(c.attrs.rowspan ?? 1) > 1));
  const nested = rows.some((cells) => cells.some((c) => hasNested(c, NESTED_BREAKERS)));
  const texts = rows.map((cells) => cells.map(cellMd));
  if (merged || nested) {
    const lines = texts.map((cells) => cells.filter(Boolean).join(" | ")).filter(Boolean);
    return lines.length ? [lines.join("\n")] : [];
  }
  const width = Math.max(...texts.map((r) => r.length));
  const fmt = (cells: string[]) => `| ${Array.from({ length: width }, (_, i) => (cells[i] ?? "").replace(/\|/g, "\\|")).join(" | ")} |`;
  return [[fmt(texts[0]), `| ${Array.from({ length: width }, () => "---").join(" | ")} |`, ...texts.slice(1).map(fmt)].join("\n")];
}

/** Brief (HTML) → markdown cho agent đọc. Ảnh / video bỏ. */
export function htmlToMarkdown(html: string): string {
  return blocksMd(parseHtml(html))
    .join("\n\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

// ---------- Chữ thuần theo đoạn (so sánh phiên bản) ----------

function inlinePlain(n: HtmlNode): string {
  if (!isEl(n)) return n.text;
  if (n.tag === "br") return BR;
  if (n.tag === "img" || n.tag === "video" || n.tag === "input" || n.tag === "label") return "";
  return n.children.map(inlinePlain).join("");
}

function blocksPlain(nodes: readonly HtmlNode[], out: string[]): void {
  let inline = "";
  const flush = () => {
    for (const line of collapse(inline).split("\n")) if (line.trim()) out.push(line.trim());
    inline = "";
  };
  for (const n of nodes) {
    if (!isEl(n) || !BLOCK_TAGS.has(n.tag)) {
      inline += inlinePlain(n);
      continue;
    }
    flush();
    if (n.tag === "tr") {
      const line = rowCells(n)
        .map((c) => {
          const parts: string[] = [];
          blocksPlain(c.children, parts);
          return parts.join(" ");
        })
        .filter(Boolean)
        .join(" | ");
      if (line) out.push(line);
    } else if (n.tag === "pre") {
      for (const line of textContent(n).split("\n")) if (line.trim()) out.push(line.trim());
    } else if (n.tag !== "hr") {
      blocksPlain(n.children, out);
    }
  }
  flush();
}

/** Chữ thuần theo đoạn: mỗi tiêu đề / đoạn / dòng <br> / mục danh sách / hàng bảng là 1 phần tử; dòng trống bỏ. */
export function htmlToParagraphs(html: string): string[] {
  const out: string[] = [];
  blocksPlain(parseHtml(html), out);
  return out;
}

// ---------- Luật nội dung ----------

/** Bỏ ảnh / video (brief tắt tải ảnh — ảnh dán từ nơi khác cũng không lưu). */
export function stripBriefMedia(html: string): string {
  return html
    .replace(/<video\b[\s\S]*?<\/video\s*>/gi, "")
    .replace(/<(img|video|source)\b(?:[^>"']|"[^"]*"|'[^']*')*>/gi, "");
}

/** Trống = không có chữ nào và không có bảng / đường kẻ (vd "<p></p>" của trình soạn rỗng). */
export function isBriefEmpty(html: string | null | undefined): boolean {
  if (!html || !html.trim()) return true;
  if (/<(table|hr)\b/i.test(html)) return false;
  return htmlToParagraphs(html).length === 0;
}

/** Bỏ đoạn rỗng ở cuối (trình soạn hay thêm "<p></p>") để so "không đổi" không bị lệch. Trống → "". */
export function normalizeBriefHtml(html: string): string {
  if (isBriefEmpty(html)) return "";
  let out = html.trim();
  const trailing = /<p(\s[^>]*)?>\s*(&nbsp;|<br\s*\/?>|\s)*<\/p>\s*$/i;
  while (trailing.test(out)) out = out.replace(trailing, "").trim();
  return out;
}

export function sameBriefContent(a: string, b: string): boolean {
  return normalizeBriefHtml(a) === normalizeBriefHtml(b);
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** Ô Notes (chữ thuần) → HTML cho khung soạn: dòng trống tách đoạn, xuống dòng đơn thành <br>. Notes trống → "". */
export function notesToHtml(notes: string | null | undefined): string {
  const text = (notes ?? "").replace(/\r\n?/g, "\n").trim();
  if (!text) return "";
  return text
    .split(/\n\s*\n/)
    .map((para) => `<p>${para.split("\n").map(escapeHtml).join("<br>")}</p>`)
    .join("");
}

/** 6 tiêu đề mẫu (theo ngôn ngữ người dùng), mỗi tiêu đề 1 đoạn trống bên dưới để gõ. */
export function briefTemplateHtml(headings: readonly string[]): string {
  return headings.map((h) => `<h2>${escapeHtml(h)}</h2><p></p>`).join("");
}
