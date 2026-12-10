import { escapeHtml } from "@/lib/plain-html";

// "Thêm bằng chứng" của Chi tiết việc trên điện thoại (OGS-64) — THUẦN, có test (work-evidence-model.test.ts).
// Bằng chứng = 1 bình luận trên việc, nội dung mở đầu bằng nhãn "Bằng chứng", rồi ghi chú và / hoặc link (không tải file).
// Có link và là việc (không phải subtask) → link ghi thêm vào ô "Link kết quả" (WorkItem.resultLinks — OGS-35) nếu người dùng
// sửa được việc; không sửa được / ô đã đủ link → link chỉ nằm trong bình luận.

export const EVIDENCE_LABEL = "Bằng chứng";
export const EVIDENCE_NOTE_MAX = 2000;
export const EVIDENCE_LINK_MAX = 1000;

export interface EvidenceInput {
  note?: string | null;
  link?: string | null;
}

export interface EvidenceErrors {
  note?: string;
  link?: string;
  /** Lỗi chung (cả 2 ô trống). */
  form?: string;
}

/** Link hợp lệ: http(s) có tên miền. Thiếu "https://" → tự thêm. null = không hợp lệ. */
export function normalizeEvidenceLink(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || /\s/.test(trimmed)) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const url = new URL(withScheme);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (!url.hostname.includes(".") && url.hostname !== "localhost") return null;
    return url.toString();
  } catch {
    return null;
  }
}

/** Kiểm ô nhập (client hiện ngay, server kiểm lại). Rỗng = hợp lệ. */
export function evidenceErrors(input: EvidenceInput): EvidenceErrors {
  const note = (input.note ?? "").trim();
  const link = (input.link ?? "").trim();
  const errors: EvidenceErrors = {};
  if (!note && !link) errors.form = "Nhập ghi chú hoặc link bằng chứng";
  if (note.length > EVIDENCE_NOTE_MAX) errors.note = `Ghi chú tối đa ${EVIDENCE_NOTE_MAX} ký tự`;
  if (link) {
    if (link.length > EVIDENCE_LINK_MAX) errors.link = `Link tối đa ${EVIDENCE_LINK_MAX} ký tự`;
    else if (!normalizeEvidenceLink(link)) errors.link = "Link không hợp lệ — dán link bắt đầu bằng http:// hoặc https://";
  }
  return errors;
}

export const hasEvidenceErrors = (errors: EvidenceErrors) => Object.keys(errors).length > 0;

/**
 * HTML bình luận: "<p><strong>Bằng chứng</strong></p>" + đoạn ghi chú (xuống dòng giữ nguyên) + link bấm được. Mọi ký tự đặc
 * biệt được escape. Gọi SAU khi evidenceErrors rỗng.
 */
export function evidenceCommentHtml(input: EvidenceInput): string {
  const note = (input.note ?? "").trim();
  const link = input.link?.trim() ? normalizeEvidenceLink(input.link) : null;
  const parts = [`<p><strong>${EVIDENCE_LABEL}</strong></p>`];
  for (const paragraph of note.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean)) {
    parts.push(`<p>${paragraph.split("\n").map(escapeHtml).join("<br>")}</p>`);
  }
  if (link) {
    const safe = escapeHtml(link);
    parts.push(`<p>Link: <a href="${safe}" target="_blank" rel="noopener noreferrer nofollow">${safe}</a></p>`);
  }
  return parts.join("");
}

/**
 * Danh sách "Link kết quả" sau khi thêm link bằng chứng. null = không cần ghi (link không hợp lệ, đã có sẵn, hoặc ô đã đủ `max`).
 */
export function resultLinksWithEvidence(current: readonly string[], rawLink: string | null | undefined, max: number): string[] | null {
  const link = rawLink?.trim() ? normalizeEvidenceLink(rawLink) : null;
  if (!link) return null;
  const links = current.map((l) => l.trim()).filter(Boolean);
  if (links.includes(link) || links.length >= max) return null;
  return [...links, link];
}
