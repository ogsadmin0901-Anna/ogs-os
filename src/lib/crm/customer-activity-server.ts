import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { readableWorkItemWhere } from "@/lib/authz";
import type { AuthSession } from "@/lib/require-auth";
import { taskCode } from "@/lib/crm/customer-work-model";
import {
  canSeeRestrictedDocuments,
  maskDocuments,
  parseStoredDocuments,
  parseStoredParticipants,
  participantUserIds,
  type ActivityDocument,
  type ParticipantKind,
} from "@/lib/crm/customer-activity-model";

// Phần đọc thêm của tương tác khách (OGS-65) cho mọi nơi trả tương tác xuống trình duyệt (tab Hoạt động, Dòng thời gian):
// tên người tham gia (tên hiện tại; đã xoá thì tên lúc lưu), tài liệu đã CHE ở máy chủ (người không có quyền chỉ nhận số tài liệu hạn
// chế — không có tên / url), task follow up (xem được / không còn / không có quyền xem). Nạp gộp cho cả trang (không N+1).
// Server-only, KHÔNG "use server".

export interface ActivityParticipantView {
  kind: ParticipantKind;
  /** user / contact: id; text: không có. */
  id?: string;
  name: string;
}

export type ActivityTaskView =
  | {
      state: "ok";
      id: string;
      code: string;
      title: string;
      status: string;
      assignee: string | null;
      /** Trang task ở space gốc. */
      href: string;
    }
  /** Task đã bị xoá. */
  | { state: "gone" }
  /** Task ở space / mức bảo mật người xem không xem được — không lộ tên. */
  | { state: "hidden" };

export interface ActivityExtras {
  participants: ActivityParticipantView[];
  commitment: string | null;
  /** Tài liệu người xem được thấy (đã che tài liệu hạn chế khi không có quyền). */
  documents: ActivityDocument[];
  /** Số tài liệu hạn chế đã che. */
  hiddenDocuments: number;
  task: ActivityTaskView | null;
}

/** Cột cần chọn thêm của CustomerActivity. */
export const ACTIVITY_EXTRA_SELECT = {
  customerId: true,
  createdById: true,
  participants: true,
  commitment: true,
  documents: true,
  workItemId: true,
} as const satisfies Prisma.CustomerActivitySelect;

export interface ActivityExtraRow {
  id: string;
  customerId: string;
  createdById: string;
  participants: Prisma.JsonValue | null;
  commitment: string | null;
  documents: Prisma.JsonValue | null;
  workItemId: string | null;
}

export interface ActivityViewer {
  session: AuthSession;
  userId: string;
  /** Quản trị space CRM ("space.manage" — gồm Owner, ADMIN). */
  isSpaceAdmin: boolean;
}

const CONTACT_GONE = "Đầu mối đã xoá";
const USER_GONE = "Nhân viên đã xoá";

/** id tương tác → phần đọc thêm (đã che theo quyền người xem). */
export async function loadActivityExtras(viewer: ActivityViewer, rows: readonly ActivityExtraRow[]): Promise<Map<string, ActivityExtras>> {
  const out = new Map<string, ActivityExtras>();
  if (rows.length === 0) return out;
  const parsed = rows.map((r) => ({ row: r, participants: parseStoredParticipants(r.participants), documents: parseStoredDocuments(r.documents) }));

  const userIds = new Set<string>();
  const contactIds = new Set<string>();
  for (const p of parsed) {
    for (const x of p.participants) {
      if (x.kind === "user" && x.id) userIds.add(x.id);
      if (x.kind === "contact" && x.id) contactIds.add(x.id);
    }
  }
  const customerIds = [...new Set(rows.map((r) => r.customerId))];
  const taskIds = [...new Set(rows.map((r) => r.workItemId).filter((id): id is string => !!id))];
  const needOwners = parsed.some((p) => p.documents.some((d) => d.restricted));

  const [users, contacts, owners, existing, visible] = await Promise.all([
    userIds.size ? db.user.findMany({ where: { id: { in: [...userIds] } }, select: { id: true, name: true } }) : [],
    contactIds.size
      ? db.crmCustomerContact.findMany({ where: { id: { in: [...contactIds] }, customerId: { in: customerIds } }, select: { id: true, fullName: true } })
      : [],
    needOwners ? db.crmCustomer.findMany({ where: { id: { in: customerIds } }, select: { id: true, ownerId: true } }) : [],
    taskIds.length ? db.workItem.findMany({ where: { id: { in: taskIds } }, select: { id: true } }) : [],
    taskIds.length
      ? db.workItem.findMany({
          where: { AND: [readableWorkItemWhere(viewer.session), { id: { in: taskIds } }] },
          select: { id: true, title: true, status: true, taskNumber: true, spaceId: true, space: { select: { key: true } }, assignee: { select: { name: true } } },
        })
      : [],
  ]);
  const userName = new Map(users.map((u) => [u.id, u.name]));
  const contactName = new Map(contacts.map((c) => [c.id, c.fullName]));
  const ownerOf = new Map(owners.map((c) => [c.id, c.ownerId]));
  const exists = new Set(existing.map((t) => t.id));
  const taskOf = new Map(visible.map((t) => [t.id, t]));

  for (const { row, participants, documents } of parsed) {
    const canSee = canSeeRestrictedDocuments(
      { userId: viewer.userId, isSpaceAdmin: viewer.isSpaceAdmin },
      { createdById: row.createdById, participantUserIds: participantUserIds(participants), customerOwnerId: ownerOf.get(row.customerId) ?? null },
    );
    const masked = maskDocuments(documents, canSee);
    let task: ActivityTaskView | null = null;
    if (row.workItemId) {
      const t = taskOf.get(row.workItemId);
      if (t) {
        task = {
          state: "ok",
          id: t.id,
          code: taskCode(t.space?.key, t.taskNumber),
          title: t.title,
          status: t.status,
          assignee: t.assignee?.name ?? null,
          href: t.spaceId ? `/spaces/${t.spaceId}/work-items/${t.id}` : `/work-items/${t.id}`,
        };
      } else task = exists.has(row.workItemId) ? { state: "hidden" } : { state: "gone" };
    }
    out.set(row.id, {
      participants: participants.map((p) =>
        p.kind === "user"
          ? { kind: p.kind, id: p.id, name: userName.get(p.id ?? "") ?? (p.name || USER_GONE) }
          : p.kind === "contact"
            ? { kind: p.kind, id: p.id, name: contactName.get(p.id ?? "") ?? (p.name || CONTACT_GONE) }
            : { kind: p.kind, name: p.name },
      ),
      commitment: row.commitment,
      documents: masked.items,
      hiddenDocuments: masked.hiddenCount,
      task,
    });
  }
  return out;
}

export const EMPTY_EXTRAS: ActivityExtras = { participants: [], commitment: null, documents: [], hiddenDocuments: 0, task: null };
