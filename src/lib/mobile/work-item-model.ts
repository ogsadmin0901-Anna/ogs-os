// Dạng dữ liệu màn chi tiết việc (work item) cho Ogs OS App — THUẦN (không Prisma), test: work-item-model.test.ts.
// Hợp đồng: docs/MOBILE-API.md (app: arena-os-app/src/features/work-item/types.ts phải khớp).

import { MobileApiError } from "@/lib/mobile/api-error";
import type { MobileWorkStage } from "@/lib/mobile/spaces-model";
import type { MobileLegacyStatus, MobileStatusDetail } from "@/lib/mobile/status-model";
import { usesManager } from "@/lib/work-item-manager-model";

/** 3 giá trị cũ (app cũ) — Hủy gửi DONE. Đủ 6 trạng thái ở `statusDetail` (OGS-84, lib/mobile/status-model.ts). */
export type WorkItemStatus = MobileLegacyStatus;

export type MobilePerson = { id: string; name: string; avatarUrl: string | null };

/** Đúng `PanelProgress` của Web. */
export type MobileProgress =
  | { mode: "checklist"; percent: number; done: number; total: number }
  | { mode: "done" | "manual"; percent: number };

export type MobileChecklistItem = {
  id: string;
  key: string | null;
  title: string;
  status: WorkItemStatus;
  statusDetail: MobileStatusDetail;
  percent: number;
  assignee: MobilePerson | null;
  canEdit: boolean;
};


export type MobileWorkItemDetail = {
  id: string;
  key: string | null;
  title: string;
  status: WorkItemStatus;
  /** Đủ 6 trạng thái (Cần làm · Đang làm · Chờ duyệt · Xong · Bị chặn · Hủy). */
  statusDetail: MobileStatusDetail;
  /** Giai đoạn việc agent làm (Chờ duyệt / Chờ phát hành…); null = việc thường (chỉ hiện status). */
  stage: MobileWorkStage | null;
  priority: string;
  type: { name: string; color: string } | null;
  space: { id: string; key: string; name: string; type: string };
  assignee: MobilePerson | null;
  reporter: MobilePerson | null;
  /** Các ngày dạng "YYYY-MM-DD". */
  deadline: string | null;
  startDate: string | null;
  endDate: string | null;
  sprint: { id: string; name: string } | null;
  epic: { id: string; key: string | null; title: string } | null;
  points: number | null;
  estimate: number | null;
  descriptionHtml: string | null;
  progress: MobileProgress;
  checklist: MobileChecklistItem[];
  customFields: { name: string; value: string }[];
  attachments: { name: string; url: string }[];
  missingRequiredFields: string[];
  canEdit: boolean;
  canComment: boolean;
  assigneeOptions: MobilePerson[];
  /** Ô "Người phụ trách" (managerId); null = loại việc không có ô này (Epic / Deal). */
  manager: MobileManager | null;
  /** CRM / deal đã bỏ khỏi OS — luôn null, giữ trường cho khớp hợp đồng API của app. */
  deal: null;
};

/** Ô "Người phụ trách" (managerId — người thật chịu trách nhiệm việc giao agent; US / Task / Bug). */
export type MobileManager = {
  person: MobilePerson | null;
  /** Có quyền sửa việc và (việc ngoài dây chuyền AI hoặc người gọi được đổi người duyệt code). */
  canChange: boolean;
  /** Câu giải thích khi có quyền sửa việc nhưng không được đổi ô này; null khi đổi được / không có quyền sửa việc. */
  lockedReason: string | null;
  /** Người thật trong space (bỏ bot, tài khoản hệ thống) + người đang phụ trách nếu đã rời space. */
  options: MobilePerson[];
};

/** Cùng ý câu OWNERSHIP_LOCKED của Web (lib/agent/code-review.ts), chỉ nói về ô Người phụ trách. */
export const MANAGER_OWNERSHIP_LOCKED =
  "Việc đang chạy qua dây chuyền AI — chỉ người phụ trách / PIC / người tạo việc / admin đổi được người phụ trách";

export type ManagerFacts = {
  typeName: string | null | undefined;
  current: MobilePerson | null;
  canEdit: boolean;
  /** mayChangeApprovalOwnership của Web (ngoài dây chuyền AI → luôn true). */
  ownershipOk: boolean;
  /** Người thật (đã bỏ bot / tài khoản hệ thống). */
  options: readonly MobilePerson[];
};

export function toMobileManager(f: ManagerFacts): MobileManager | null {
  if (!usesManager(f.typeName)) return null;
  const { current } = f;
  const options = current && !f.options.some((p) => p.id === current.id) ? [...f.options, current] : [...f.options];
  return {
    person: current,
    canChange: f.canEdit && f.ownershipOk,
    lockedReason: f.canEdit && !f.ownershipOk ? MANAGER_OWNERSHIP_LOCKED : null,
    options,
  };
}

export type MobileComment = { id: string; author: MobilePerson; html: string; text: string; createdAt: string };

/** Hàng bình luận tối thiểu (khớp select ở route). */
export type CommentRow = {
  id: string;
  content: string;
  createdAt: Date;
  author: { id: string; name: string; avatarUrl: string | null };
};

/**
 * Trường app được sửa (PATCH). `description` app gửi CHỮ THƯỜNG — đổi sang HTML an toàn ở đây (descriptionHtmlFromText).
 * `managerId` = "Người phụ trách" của Web; `ownerId` (chủ deal) Web cũng không cho sửa qua updateWorkItem.
 */
const PATCHABLE_KEYS = [
  "title",
  "description",
  "status",
  "priority",
  "assigneeId",
  "managerId",
  "deadline",
] as const;

function descriptionPatch(value: unknown): string | null {
  if (value === null) return null;
  if (typeof value !== "string") throw new MobileApiError(400, "Mô tả phải là chữ");
  return descriptionHtmlFromText(value) || null;
}

export function pickWorkItemPatch(body: Record<string, unknown>): Record<string, unknown> {
  const allowed = new Set<string>(PATCHABLE_KEYS);
  const patch: Record<string, unknown> = {};
  for (const key of Object.keys(body)) {
    if (!allowed.has(key)) throw new MobileApiError(400, `Trường không được sửa từ app: ${key}`);
    patch[key] = key === "description" ? descriptionPatch(body[key]) : body[key];
  }
  if (Object.keys(patch).length === 0) throw new MobileApiError(400, "Không có gì để cập nhật");
  return patch;
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

/** Văn bản thường → HTML bình luận: escape, một đoạn `<p>`, xuống dòng → `<br>`. Rỗng → "". */
export function commentHtmlFromText(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) return "";
  return `<p>${escapeHtml(trimmed).replace(/\r?\n/g, "<br>")}</p>`;
}

const BULLET_LINE = /^[-•][ \t]+(.*)$/;

/** 1 đoạn (không có dòng trống) → các khối: dòng thường liền nhau → 1 `<p>` (nối `<br>`), dòng gạch đầu dòng liền nhau → 1 `<ul>`. */
function paragraphHtml(lines: readonly string[]): string {
  const out: string[] = [];
  let text: string[] = [];
  let items: string[] = [];
  const flushText = () => {
    if (text.length > 0) out.push(`<p>${text.join("<br>")}</p>`);
    text = [];
  };
  const flushItems = () => {
    if (items.length > 0) out.push(`<ul>${items.map((i) => `<li>${i}</li>`).join("")}</ul>`);
    items = [];
  };
  for (const line of lines) {
    const bullet = BULLET_LINE.exec(line.trimStart());
    if (bullet) {
      // Gạch đầu dòng rỗng ("- ") → bỏ, không cắt đoạn.
      const item = bullet[1].trim();
      if (!item) continue;
      flushText();
      items.push(escapeHtml(item));
    } else {
      flushItems();
      text.push(escapeHtml(line.trim()));
    }
  }
  flushText();
  flushItems();
  return out.join("");
}

/**
 * Mô tả CHỮ THƯỜNG từ app → HTML cho trình soạn của Web: escape mọi thứ; đoạn cách nhau bằng dòng trống → `<p>`; xuống dòng → `<br>`;
 * dòng bắt đầu "- " / "• " → `<ul><li>`. Rỗng → "".
 */
export function descriptionHtmlFromText(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .split(/\n[ \t]*\n/)
    .map((chunk) => chunk.split("\n").filter((line) => line.trim() !== ""))
    .filter((lines) => lines.length > 0)
    .map(paragraphHtml)
    .join("");
}

export function htmlToText(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|li)>/gi, "\n")
    .replace(/<[^<>]*>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Hàng đến theo mới → cũ; trả về cũ → mới. */
export function toMobileComments(rows: readonly CommentRow[]): MobileComment[] {
  return [...rows].reverse().map((r) => ({
    id: r.id,
    author: { id: r.author.id, name: r.author.name, avatarUrl: r.author.avatarUrl },
    html: r.content,
    text: htmlToText(r.content),
    createdAt: r.createdAt.toISOString(),
  }));
}

export function doneBlockedMessage(missing: readonly string[]): string | null {
  return missing.length === 0 ? null : `Cần điền: ${missing.join(", ")}`;
}
