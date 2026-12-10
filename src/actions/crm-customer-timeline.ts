"use server";

import type { Prisma } from "@prisma/client";
import { changeLogWhere } from "@/lib/crm/customer-change-log-where";
import { db } from "@/lib/db";
import { securityLevelWhere } from "@/lib/permissions";
import { assertSalesId, requireSales } from "@/lib/sales/access";
import { formatVnd } from "@/lib/sales/money";
import { ActionError } from "@/lib/action-error";
import { requireAuth } from "@/lib/require-auth";
import { changeFieldLabel, viaClaudeChangeText, type ChangeNameMaps } from "@/components/sales/customer/customer-change-format";
import {
  activityTypeLabel,
  parseInteractionFilter,
  timelineQueryPlan,
  timelineSource,
  type InteractionFilter,
  type TimelineSource,
} from "@/lib/crm/customer-activity-model";
import { ACTIVITY_EXTRA_SELECT, loadActivityExtras, type ActivityExtras } from "@/lib/crm/customer-activity-server";
import { getTranslations } from "next-intl/server";

// Dòng thời gian hợp nhất của 1 khách (mới nhất trước): deal (tạo / đổi trạng thái…), bình luận deal + khách, hoạt động
// chăm sóc, lịch sử đổi thông tin. Port từ arena src/actions/sales/orders-customer-timeline.ts — đơn hàng / phiếu thu /
// ghi chú thu nợ đã bỏ cùng Bán hàng.
// Mỗi nguồn lấy `limit + 1` dòng mới nhất → gộp, sắp xếp, cắt `limit` (đúng thứ tự, "Xem thêm" = tăng limit).
// Deal (tạo, đổi trường, bình luận deal) theo security level — deal bị ẩn không lộ trên dòng thời gian.
// OGS-65: lọc Tất cả / Họp / Gọi / Email / Ghi chú / Hệ thống (customer-activity-model.ts — chỉ truy vấn nguồn cần), nhãn nguồn
// "Ghi tay" / "Hệ thống"; tương tác kèm người tham gia, cam kết, tài liệu (tài liệu hạn chế ĐÃ CHE ở máy chủ), task follow up.

export type CustomerEventKind =
  | "deal_created"
  | "deal_change"
  | "deal_comment"
  | "comment"
  | "activity"
  | "change";

/** Bộ lọc dòng thời gian (chip trên trang khách) — lọc ở server, chỉ truy vấn nguồn cần thiết. */
export type CustomerTimelineFilter = InteractionFilter;

export interface CustomerEventFollowUp {
  /** "YYYY-MM-DD" */
  at: string;
  note: string | null;
  by: string | null;
  done: boolean;
}

export interface CustomerEvent {
  key: string;
  kind: CustomerEventKind;
  /** Loại con: hoạt động (CALL, MEETING…) / trường deal đổi (status, stageId…) / trường khách đổi. */
  sub?: string | null;
  /** Hoạt động có việc tiếp theo. */
  followUp?: CustomerEventFollowUp | null;
  /** ISO */
  at: string;
  actor: string | null;
  /** Ảnh đại diện của người làm (actor). */
  actorAvatarUrl?: string | null;
  title: string;
  detail: string | null;
  amount: number | null;
  /** Đường dẫn tới deal liên quan. */
  href: string | null;
  /** Mục đã huỷ → gạch ngang (giữ cho UI; CRM lõi không có mục nào huỷ). */
  struck: boolean;
  /** Ghi tay (tương tác, bình luận) / Hệ thống (deal, đổi thông tin). */
  source: TimelineSource;
  /** Tương tác: người tham gia, cam kết, tài liệu (đã che), task follow up. */
  extras?: ActivityExtras | null;
}

const MAX_LIMIT = 300;
const DEAL_TRACKED_FIELDS = ["status", "stageId", "assigneeId", "title", "deadline"];
const STATUS_LABEL: Record<string, string> = { TODO: "Đang mở", IN_PROGRESS: "Đang xử lý", DONE: "Thắng" };
// Nhãn trường dùng chung với tab lịch sử của trang khách (customer-change-format) — tránh 2 bảng nhãn lệch nhau,
// trường mới (Stage, Nhóm khách, Product line…) không bị lộ tên kỹ thuật trên dòng thời gian.
const NO_NAME_MAPS: ChangeNameMaps = { people: new Map(), fields: new Map() };

const ENTITIES: Record<string, string> = { "&nbsp;": " ", "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'" };

/** HTML bình luận → text thuần (giữ xuống dòng giữa các đoạn, giải mã thực thể cơ bản). */
function stripHtml(html: string, max = 280): string {
  const text = html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|li|h[1-6]|blockquote)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&(nbsp|amp|lt|gt|quot|#39);/g, (m) => ENTITIES[m] ?? m)
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

const show = (v: string | null | undefined) => (v && v.trim() ? v : "(trống)");

export async function getCustomerTimeline(
  spaceId: string,
  customerId: string,
  limit = 30,
  filter: CustomerTimelineFilter = "all",
): Promise<{ items: CustomerEvent[]; hasMore: boolean }> {
  const tCustomerChangeFormat = await getTranslations("components.sales.customer.customerChangeFormat");
  const access = await requireSales(spaceId);
  const id = assertSalesId(customerId, "customerId");
  const customer = await db.crmCustomer.findFirst({ where: { id, spaceId: access.spaceId }, select: { id: true } });
  if (!customer) throw new ActionError("Khách hàng không thuộc space này");
  const sid = access.spaceId;
  const take = Math.min(MAX_LIMIT, Math.max(5, Math.floor(Number(limit) || 30))) + 1;
  const base = `/spaces/${sid}`;
  const dealWhere: Prisma.WorkItemWhereInput = {
    AND: [{ spaceId: sid, customerId: id, workItemType: { name: "Deal" } }, securityLevelWhere(access.userId)],
  };
  const plan = timelineQueryPlan(parseInteractionFilter(filter));
  const none = Promise.resolve([] as never[]);
  const dealSel = { id: true, title: true, taskNumber: true, space: { select: { key: true } } } as const;

  const [deals, dealActs, dealComments, custComments, activities, changes] =
    await Promise.all([
      !plan.deals ? none : db.workItem.findMany({
        where: dealWhere,
        select: { ...dealSel, dealValue: true, createdAt: true, reporter: { select: { name: true, avatarUrl: true } } },
        orderBy: { createdAt: "desc" },
        take,
      }),
      !plan.deals ? none : db.taskActivity.findMany({
        where: { workItem: dealWhere, field: { in: DEAL_TRACKED_FIELDS } },
        select: { id: true, field: true, oldValue: true, newValue: true, createdAt: true, user: { select: { name: true, avatarUrl: true } }, workItem: { select: dealSel } },
        orderBy: { createdAt: "desc" },
        take,
      }),
      !plan.dealComments ? none : db.comment.findMany({
        where: { workItem: dealWhere },
        select: { id: true, content: true, createdAt: true, author: { select: { name: true, avatarUrl: true } }, workItem: { select: dealSel } },
        orderBy: { createdAt: "desc" },
        take,
      }),
      !plan.comments ? none : db.comment.findMany({
        where: { customerId: id },
        select: { id: true, content: true, createdAt: true, author: { select: { name: true, avatarUrl: true } } },
        orderBy: { createdAt: "desc" },
        take,
      }),
      !plan.activityTypes ? none : db.customerActivity.findMany({
        where: { customerId: id, ...(plan.activityTypes.length ? { type: { in: plan.activityTypes } } : {}) },
        select: {
          ...ACTIVITY_EXTRA_SELECT,
          id: true,
          type: true,
          title: true,
          note: true,
          occurredAt: true,
          followUpAt: true,
          followUpNote: true,
          followUpDone: true,
          followUpBy: { select: { name: true } },
          createdBy: { select: { name: true, avatarUrl: true } },
        },
        orderBy: { occurredAt: "desc" },
        take,
      }),
      !plan.changes ? none : db.customerChangeLog.findMany({
        // OGS-59: dòng đổi 3 trường hoá đơn chỉ người có "customer.billing.view" thấy.
        where: changeLogWhere(id, access.hasSpace("customer.billing.view")),
        select: { id: true, field: true, oldValue: true, newValue: true, createdAt: true, user: { select: { name: true, avatarUrl: true } } },
        orderBy: { createdAt: "desc" },
        take,
      }),
    ]);

  // Tên hiển thị cho id trong lịch sử (người phụ trách, stage, trường tuỳ chỉnh) — 3 truy vấn gộp.
  const userIds = new Set<string>();
  const stageIds = new Set<string>();
  const fieldIds = new Set<string>();
  for (const a of dealActs) {
    if (a.field === "assigneeId") [a.oldValue, a.newValue].forEach((v) => v && userIds.add(v));
    if (a.field === "stageId") [a.oldValue, a.newValue].forEach((v) => v && stageIds.add(v));
  }
  for (const c of changes) {
    if (c.field === "ownerId") [c.oldValue, c.newValue].forEach((v) => v && userIds.add(v));
    if (c.field.startsWith("cf:")) fieldIds.add(c.field.slice(3));
  }
  const [users, stages, fields] = await Promise.all([
    userIds.size ? db.user.findMany({ where: { id: { in: [...userIds] } }, select: { id: true, name: true } }) : [],
    stageIds.size ? db.crmPipelineStage.findMany({ where: { id: { in: [...stageIds] } }, select: { id: true, name: true } }) : [],
    fieldIds.size ? db.customField.findMany({ where: { id: { in: [...fieldIds] } }, select: { id: true, name: true } }) : [],
  ]);
  const nameOf = new Map<string, string>([...users, ...stages, ...fields].map((x) => [x.id, x.name]));
  const label = (v: string | null) => (v ? (nameOf.get(v) ?? v) : null);

  const dealHref = (dealId: string) => `${base}/work-items/${dealId}`;
  const dealName = (d: { id: string; title: string; taskNumber: number | null; space: { key: string } | null }) =>
    d.taskNumber && d.space ? `${d.space.key}-${d.taskNumber} ${d.title}` : d.title;
  const events: CustomerEvent[] = [];
  const push = (e: Omit<CustomerEvent, "detail" | "amount" | "href" | "struck" | "source"> & Partial<CustomerEvent>) =>
    events.push({ detail: null, amount: null, href: null, struck: false, source: timelineSource(e.kind), ...e });
  const extras = activities.length
    ? await loadActivityExtras({ session: await requireAuth(), userId: access.userId, isSpaceAdmin: access.hasSpace("space.manage") }, activities)
    : new Map<string, ActivityExtras>();

  for (const d of deals) {
    push({ key: `deal-${d.id}`, kind: "deal_created", at: d.createdAt.toISOString(), actor: d.reporter?.name ?? null, actorAvatarUrl: d.reporter?.avatarUrl ?? null, title: `Tạo deal ${dealName(d)}`, detail: d.dealValue ? `Giá trị dự kiến ${formatVnd(d.dealValue)}` : null, href: dealHref(d.id) });
  }
  for (const a of dealActs) {
    const what =
      a.field === "status"
        ? `Trạng thái: ${STATUS_LABEL[a.oldValue ?? ""] ?? show(a.oldValue)} → ${STATUS_LABEL[a.newValue ?? ""] ?? show(a.newValue)}`
        : a.field === "stageId"
          ? `Giai đoạn: ${show(label(a.oldValue))} → ${show(label(a.newValue))}`
          : a.field === "assigneeId"
            ? `Phụ trách: ${show(label(a.oldValue))} → ${show(label(a.newValue))}`
            : a.field === "title"
              ? `Đổi tên: ${show(a.oldValue)} → ${show(a.newValue)}`
              : `Hạn chót: ${show(a.oldValue?.slice(0, 10))} → ${show(a.newValue?.slice(0, 10))}`;
    push({ key: `dact-${a.id}`, kind: "deal_change", sub: a.field, at: a.createdAt.toISOString(), actor: a.user.name, actorAvatarUrl: a.user.avatarUrl, title: `Deal ${dealName(a.workItem)}`, detail: what, href: dealHref(a.workItem.id) });
  }
  for (const c of dealComments) {
    if (!c.workItem) continue;
    push({ key: `dcm-${c.id}`, kind: "deal_comment", at: c.createdAt.toISOString(), actor: c.author.name, actorAvatarUrl: c.author.avatarUrl, title: `Bình luận deal ${dealName(c.workItem)}`, detail: stripHtml(c.content), href: dealHref(c.workItem.id) });
  }
  for (const c of custComments) {
    push({ key: `ccm-${c.id}`, kind: "comment", at: c.createdAt.toISOString(), actor: c.author.name, actorAvatarUrl: c.author.avatarUrl, title: "Bình luận", detail: stripHtml(c.content, 1200) });
  }
  for (const a of activities) {
    push({
      key: `act-${a.id}`,
      kind: "activity",
      sub: a.type,
      at: a.occurredAt.toISOString(),
      actor: a.createdBy.name,
      actorAvatarUrl: a.createdBy.avatarUrl,
      title: `${activityTypeLabel(a.type)}${a.title ? `: ${a.title}` : ""}`,
      detail: a.note,
      followUp: a.followUpAt
        ? { at: a.followUpAt.toISOString().slice(0, 10), note: a.followUpNote, by: a.followUpBy?.name ?? null, done: a.followUpDone }
        : null,
      extras: extras.get(a.id) ?? null,
    });
  }
  for (const c of changes) {
    const fieldName = c.field.startsWith("cf:") ? (nameOf.get(c.field.slice(3)) ?? "Trường tuỳ chỉnh") : changeFieldLabel(tCustomerChangeFormat, c.field, NO_NAME_MAPS);
    const valueOf = (v: string | null) => (c.field === "ownerId" ? label(v) : v);
    const title =
      c.field === "created"
        ? "Tạo khách hàng"
        : (viaClaudeChangeText(tCustomerChangeFormat, c.field, c.newValue) ?? `Đổi ${fieldName}: ${show(valueOf(c.oldValue))} → ${show(valueOf(c.newValue))}`);
    push({ key: `chg-${c.id}`, kind: "change", sub: c.field, at: c.createdAt.toISOString(), actor: c.user.name, actorAvatarUrl: c.user.avatarUrl, title });
  }

  events.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : a.key.localeCompare(b.key)));
  const limitN = take - 1;
  // Trần MAX_LIMIT: không báo "còn nữa" khi đã chạm trần (nạp thêm cũng không ra dòng mới).
  return { items: events.slice(0, limitN), hasMore: events.length > limitN && limitN < MAX_LIMIT };
}
