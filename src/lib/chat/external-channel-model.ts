// Link kênh ngoài của dự án (OGS-37) — Zalo, Slack, Telegram… THUẦN (không db), dùng chung server (actions/project-chat) + giao diện
// (tab Chat của dự án). Test: external-channel-model.test.ts.
// Chỉ lưu và mở link (tab mới) — không kết nối API, không gửi tin ra ngoài. Chỉ nhận http / https (spec mục 6, 9).

export const EXTERNAL_PLATFORMS = ["zalo", "slack", "telegram", "other"] as const;
export type ExternalPlatform = (typeof EXTERNAL_PLATFORMS)[number];

export const EXTERNAL_LABEL_MAX = 100;
export const EXTERNAL_URL_MAX = 2000;
/** Tối đa link / dự án (chặn gửi quá nhiều). */
export const EXTERNAL_LINKS_MAX = 30;

export const toExternalPlatform = (value: unknown): ExternalPlatform =>
  typeof value === "string" && (EXTERNAL_PLATFORMS as readonly string[]).includes(value) ? (value as ExternalPlatform) : "other";

export type ExternalLinkError = "labelRequired" | "labelTooLong" | "urlRequired" | "urlInvalid" | "urlTooLong";

/** Link hợp lệ (http / https, có tên miền) → link đã chuẩn hoá; còn lại → null. "abc", "javascript:…", "ftp://…" → null. */
export function normalizeExternalUrl(raw: string | null | undefined): string | null {
  const text = (raw ?? "").trim();
  if (!text || /\s/.test(text)) return null;
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  // Phải có tên miền thật ("https://abc" không có dấu chấm → không nhận).
  if (!url.hostname.includes(".") || url.hostname.startsWith(".") || url.hostname.endsWith(".")) return null;
  return url.toString();
}

/** Đoán nền tảng theo tên miền (gợi ý sẵn ở ô Nền tảng). */
export function detectPlatform(raw: string | null | undefined): ExternalPlatform {
  const url = normalizeExternalUrl(raw);
  if (!url) return "other";
  const host = new URL(url).hostname.toLowerCase();
  const is = (domain: string) => host === domain || host.endsWith(`.${domain}`);
  if (is("zalo.me") || is("zalo.vn")) return "zalo";
  if (is("slack.com")) return "slack";
  if (is("t.me") || is("telegram.me") || is("telegram.org")) return "telegram";
  return "other";
}

export interface ExternalLinkInput {
  label: string;
  url: string;
  platform?: string | null;
}

export type ExternalLinkResult =
  | { ok: true; value: { label: string; url: string; platform: ExternalPlatform } }
  | { ok: false; error: ExternalLinkError };

/** Kiểm + chuẩn hoá 1 link nhập. Mã lỗi → khoá chữ chatChannels.errors.<mã>. */
export function validateExternalLink(input: ExternalLinkInput): ExternalLinkResult {
  const label = (input.label ?? "").trim();
  if (!label) return { ok: false, error: "labelRequired" };
  if (label.length > EXTERNAL_LABEL_MAX) return { ok: false, error: "labelTooLong" };
  const rawUrl = (input.url ?? "").trim();
  if (!rawUrl) return { ok: false, error: "urlRequired" };
  if (rawUrl.length > EXTERNAL_URL_MAX) return { ok: false, error: "urlTooLong" };
  const url = normalizeExternalUrl(rawUrl);
  if (!url) return { ok: false, error: "urlInvalid" };
  if (url.length > EXTERNAL_URL_MAX) return { ok: false, error: "urlTooLong" };
  return { ok: true, value: { label, url, platform: toExternalPlatform(input.platform) } };
}

export interface ProjectExternalLink {
  id: string;
  label: string;
  url: string;
  platform: ExternalPlatform;
}
