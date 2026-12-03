// Dán vào ô soạn (bình luận, mô tả…): bỏ màu chữ / màu nền mang theo từ nguồn khác (chữ xám nhạt khi chép từ chat / trang tối),
// giữ đậm, nghiêng, link, danh sách. Màu chọn bằng thanh công cụ của editor không qua đây. THUẦN — có test.

const COLOR_DECL = /(?:^|;)\s*(?:color|background(?:-color)?)\s*:[^;]*/gi;

function cleanStyle(style: string): string {
  return style
    .replace(COLOR_DECL, "")
    .split(";")
    .map((d) => d.trim())
    .filter(Boolean)
    .map((d) => `${d};`)
    .join(" ");
}

export function stripPastedColors(html: string): string {
  return html
    .replace(/\sstyle\s*=\s*(["'])(.*?)\1/gi, (_m, q: string, style: string) => {
      const kept = cleanStyle(style);
      return kept ? ` style=${q}${kept}${q}` : "";
    })
    .replace(/(<font\b[^>]*?)\s(?:color|bgcolor)\s*=\s*(["']).*?\2/gi, "$1");
}
