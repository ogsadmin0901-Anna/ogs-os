// Brief khách hàng (OGS-134) — luật lưu / khôi phục và file brief cho agent. THUẦN, test customer-brief-model.test.ts.
// Server: src/actions/crm-customer-brief.ts (lưu, lịch sử, khôi phục) · src/lib/corp-memory/agent.ts (Bộ nhớ của việc cho agent).

import { htmlToMarkdown, isBriefEmpty, sameBriefContent, stripBriefMedia } from "@/lib/crm/customer-brief-html";

/** Giới hạn HTML 1 bản brief (chặn gửi khối lớn bất thường). */
export const BRIEF_MAX_HTML = 200_000;
/** Agent đọc tối đa chừng này ký tự markdown của 1 brief (spec mục 9). */
export const BRIEF_AGENT_MAX_CHARS = 8_000;
export const BRIEF_AGENT_TRUNCATED = "(đã cắt)";
/** Tối đa số khách gắn việc được đưa brief vào Bộ nhớ của việc. */
export const BRIEF_AGENT_MAX_CUSTOMERS = 5;

/** Kết quả quyết định lưu: bản mới hơn đã có (không ghi đè) / nội dung không đổi (không tạo bản) / lưu thành bản mới. */
export type BriefSaveDecision = "conflict" | "unchanged" | "save";

/**
 * `current` = brief đang lưu (null = chưa có brief), `baseVersionId` = bản người dùng đang sửa (null = đang soạn khi chưa có bản nào).
 * Khác bản mới nhất → "conflict" (kể cả khi chưa có brief mà có người vừa tạo). Nội dung trùng bản hiện tại (bỏ đoạn rỗng cuối) →
 * "unchanged"; chưa có brief mà nội dung trống cũng là "unchanged".
 */
export function decideBriefSave(
  current: { content: string; currentVersionId: string | null } | null,
  baseVersionId: string | null,
  nextContent: string,
): BriefSaveDecision {
  if ((current?.currentVersionId ?? null) !== (baseVersionId || null)) return "conflict";
  if (sameBriefContent(current?.content ?? "", nextContent)) return "unchanged";
  return "save";
}

/** HTML gửi lên → HTML lưu: bỏ ảnh / video, cắt khoảng trắng đầu cuối. Không phải chuỗi / quá dài → null (action báo lỗi). */
export function cleanBriefInput(raw: unknown): string | null {
  if (typeof raw !== "string" || raw.length > BRIEF_MAX_HTML) return null;
  return stripBriefMedia(raw).trim();
}

/** Tên file chỉ đọc trong Bộ nhớ của việc. */
export function briefAgentFileName(customerName: string): string {
  const name = customerName.replace(/[\u0000-\u001f\u007f/\\]+/g, " ").replace(/\s+/g, " ").trim() || "?";
  return `Brief khách hàng – ${name}.md`;
}

/** Brief → markdown cho agent, cắt ở BRIEF_AGENT_MAX_CHARS + dòng "(đã cắt)". Brief trống → null (không thêm file). */
export function briefAgentMarkdown(html: string | null | undefined, max = BRIEF_AGENT_MAX_CHARS): { contentMd: string; truncated: boolean } | null {
  if (isBriefEmpty(html)) return null;
  const md = htmlToMarkdown(stripBriefMedia(html ?? ""));
  if (!md) return null;
  if (md.length <= max) return { contentMd: md, truncated: false };
  return { contentMd: `${md.slice(0, max).trimEnd()}\n\n${BRIEF_AGENT_TRUNCATED}`, truncated: true };
}

/** Gom khách gắn việc (cột customerId của việc, bảng nối việc ↔ khách, dự án ↔ khách) — bỏ trùng, giữ thứ tự, tối đa `max`. */
export function uniqueCustomerIds(ids: readonly (string | null | undefined)[], max = BRIEF_AGENT_MAX_CUSTOMERS): string[] {
  const out: string[] = [];
  for (const id of ids) {
    if (!id || out.includes(id)) continue;
    out.push(id);
    if (out.length >= max) break;
  }
  return out;
}
