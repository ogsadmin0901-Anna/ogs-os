// Markdown (spec / bình luận do AI viết) → HTML cho ô mô tả / bình luận của QMS (soạn thảo TipTap). THUẦN — có test.
// Chỉ hỗ trợ phần AI hay dùng: tiêu đề, đoạn, danh sách (có / không thứ tự), bảng, khối code, trích dẫn, đường kẻ, **đậm**,
// *nghiêng*, `code`, link [chữ](https://…) và ảnh ![chú thích](url). Ảnh chỉ hiện khi url nằm trên kho media của OS (mediaBase —
// ảnh bằng chứng bot tải lên); link tên ảnh [x.png](url kho media) cũng hiện thành ảnh, link video [x](url kho media .webm / .mp4 —
// video bằng chứng) thành trình phát <video> (ô soạn thảo chỉ nhận <video src> trên kho media — components/rich-text/media-extensions).
// Mọi ký tự HTML trong nguồn đều bị escape trước → không chèn được thẻ / script; link chỉ http(s).

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

const IMAGE_URL = /\.(png|jpe?g|gif|webp)$/i;
const VIDEO_URL = /\.(webm|mp4)$/i;

/** Ảnh / link trong 1 đoạn đã escape. `mediaBase` = gốc kho media (R2_PUBLIC_URL); không có → mọi ảnh thành link. */
function links(escaped: string, mediaBase: string | undefined): string {
  const hosted = (url: string) => !!mediaBase && url.startsWith(mediaBase.replace(/\/+$/, "") + "/");
  const img = (url: string, alt: string) => `<img src="${url}" alt="${alt}">`;
  const a = (url: string, text: string) => `<a href="${url}" target="_blank" rel="noopener noreferrer">${text}</a>`;
  const video = (url: string) => `<video src="${url}" controls preload="metadata"></video>`;
  return escaped
    .replace(/!\[([^\]]*)\]\((https?:\/\/[^\s)]+)\)/g, (_m, alt: string, url: string) => (hosted(url) ? img(url, alt) : a(url, alt || url)))
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (_m, text: string, url: string) => {
      if (hosted(url) && IMAGE_URL.test(url)) return img(url, text);
      return hosted(url) && VIDEO_URL.test(url) ? video(url) : a(url, text);
    });
}

function inlineHtml(raw: string, mediaBase: string | undefined): string {
  const parts = raw.split(/(`[^`]+`)/g);
  return parts
    .map((part, i) => {
      if (i % 2 === 1) return `<code>${escapeHtml(part.slice(1, -1))}</code>`;
      return links(escapeHtml(part), mediaBase)
        .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
        .replace(/(^|[^*])\*([^*\s][^*]*)\*(?!\*)/g, "$1<em>$2</em>");
    })
    .join("");
}

const isTableRow = (l: string) => /^\s*\|.*\|\s*$/.test(l);
const isTableDivider = (l: string) => /^\s*\|[\s:|-]+\|\s*$/.test(l);
const splitCells = (l: string) => l.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());

export function markdownToHtml(markdown: string, opts: { mediaBase?: string } = {}): string {
  const mediaBase = opts.mediaBase ?? process.env.R2_PUBLIC_URL;
  const inline = (raw: string) => inlineHtml(raw, mediaBase);
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  const out: string[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (line.trim() === "") { i++; continue; }

    const fence = /^```(\w*)\s*$/.exec(line.trim());
    if (fence) {
      const body: string[] = [];
      i++;
      while (i < lines.length && !/^```\s*$/.test(lines[i].trim())) body.push(lines[i++]);
      i++; // dòng đóng ```
      out.push(`<pre><code>${escapeHtml(body.join("\n"))}</code></pre>`);
      continue;
    }

    const heading = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
    if (heading) { out.push(`<h${heading[1].length}>${inline(heading[2])}</h${heading[1].length}>`); i++; continue; }

    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) { out.push("<hr>"); i++; continue; }

    if (isTableRow(line) && i + 1 < lines.length && isTableDivider(lines[i + 1])) {
      const head = splitCells(line);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && isTableRow(lines[i])) rows.push(splitCells(lines[i++]));
      out.push(
        `<table><thead><tr>${head.map((c) => `<th>${inline(c)}</th>`).join("")}</tr></thead><tbody>` +
          rows.map((r) => `<tr>${r.map((c) => `<td>${inline(c)}</td>`).join("")}</tr>`).join("") +
          "</tbody></table>",
      );
      continue;
    }

    if (/^\s*>\s?/.test(line)) {
      const body: string[] = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) body.push(lines[i++].replace(/^\s*>\s?/, ""));
      out.push(`<blockquote><p>${body.map(inline).join("<br>")}</p></blockquote>`);
      continue;
    }

    const bullet = /^\s*[-*+]\s+/;
    const numbered = /^\s*\d+[.)]\s+/;
    if (bullet.test(line) || numbered.test(line)) {
      const ordered = numbered.test(line);
      const marker = ordered ? numbered : bullet;
      const items: string[] = [];
      while (i < lines.length && marker.test(lines[i])) items.push(`<li><p>${inline(lines[i++].replace(marker, ""))}</p></li>`);
      out.push(`<${ordered ? "ol" : "ul"}>${items.join("")}</${ordered ? "ol" : "ul"}>`);
      continue;
    }

    const para: string[] = [];
    while (i < lines.length && lines[i].trim() !== "" && !/^(```|#{1,6}\s|\s*>|\s*[-*+]\s|\s*\d+[.)]\s)/.test(lines[i]) && !isTableRow(lines[i])) {
      para.push(lines[i++]);
    }
    if (para.length === 0) para.push(lines[i++]); // dòng lạ không khớp khuôn nào — tránh lặp vô hạn
    out.push(`<p>${para.map(inline).join("<br>")}</p>`);
  }
  return out.join("");
}

/** HTML → chữ thường để AI đọc (bỏ thẻ, giữ xuống dòng giữa các khối). */
export function htmlToText(html: string): string {
  return html
    .replace(/<\/(p|h[1-6]|li|tr|blockquote|pre)>/gi, "\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/t[dh]>/gi, " | ")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
