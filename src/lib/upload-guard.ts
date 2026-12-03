// Shared guards for file-upload route handlers.

export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024; // 25 MB
/** /api/upload-goal (file goal) — client dùng để chặn sớm khi chèn vào mô tả goal (lib/rich-media). */
export const GOAL_UPLOAD_MAX_BYTES = 20 * 1024 * 1024; // 20 MB

// Content types safe to render inline in the browser. Everything else (HTML, SVG,
// XML, scripts, unknown) is forced to download so it can't execute as a document.
const INLINE_SAFE = new Set<string>([
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
  "image/avif",
  "application/pdf",
]);

/** Strip path separators / control chars / quotes from a client filename for use in an object key. */
export function safeObjectName(name: string): string {
  let cleaned = "";
  for (const ch of name.replace(/[/\\]/g, "_")) {
    // drop ASCII control chars (< 0x20) and the double-quote (header/key safety)
    if (ch.charCodeAt(0) >= 0x20 && ch !== '"') cleaned += ch;
  }
  cleaned = cleaned.trim().slice(-200);
  return cleaned || "file";
}

/** Content-Disposition header value: inline only for known-safe media, else attachment. */
export function contentDisposition(mimeType: string, fileName: string): string {
  if (INLINE_SAFE.has(mimeType)) return "inline";
  return `attachment; filename="${safeObjectName(fileName)}"`;
}
