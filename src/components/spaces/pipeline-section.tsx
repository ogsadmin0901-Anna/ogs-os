import { getPipelineStages, getCustomers } from "@/actions/crm";
import { getWorkItems } from "@/actions/work-items";
import { getSpace, getSpaceMembers, getWorkItemTypes } from "@/actions/spaces";
import { withoutSystemUsers } from "@/lib/system-users-server";
import { getEpics } from "@/actions/epics";
import { PipelineBoard } from "@/components/spaces/pipeline-board";
import { getSpaceAccess, isOwnedBy } from "@/lib/authz";
import { requireAuth } from "@/lib/require-auth";
import { db } from "@/lib/db";
import { sortDealStages } from "@/lib/crm/deal-model";

// Bảng thương vụ theo cột giai đoạn + thẻ tóm tắt (Phễu bán hàng) — trang /spaces/<id>/pipeline. Tab "Tình trạng" của màn Khách hàng
// không còn dùng bảng này (OGS-292: bảng khách theo Trạng thái hồ sơ — components/clients/clients-status-tab.tsx). `readOnly` (vai Finance — chỉ xem): không tạo deal, không thêm giai đoạn,
// không kéo thẻ (máy chủ vẫn tự kiểm quyền khi lưu).
export async function PipelineSection({ spaceId, readOnly = false }: { spaceId: string; readOnly?: boolean }) {
  const session = await requireAuth();
  const [stagesRaw, workItems, members, space, epics, workItemTypes, customers, access, leadSources, serviceCategories] = await Promise.all([
    // 7 cột deal cố định theo đặc tả (Pending, Cancel đứng cuối) như kanban Deal trong hồ sơ khách (OGS-84) — DB cũ lưu Pending ở vị trí 3.
    getPipelineStages(spaceId).then((stages) => sortDealStages(stages)),
    getWorkItems({ spaceId, excludeEpics: true }),
    getSpaceMembers(spaceId).then(withoutSystemUsers),
    getSpace(spaceId),
    getEpics({ spaceId }),
    getWorkItemTypes(spaceId),
    getCustomers(spaceId),
    // Cờ UI: thêm stage cần quyền "manage" (OWNER / ADMIN); không đọc được space → coi như không có quyền.
    getSpaceAccess(session, spaceId).catch(() => null),
    // Dữ liệu cho bộ lọc (QMSDEV-67): Nguồn lead của space. Bộ lọc Product line đã bỏ (OGS-130 — gộp vào Dịch vụ).
    db.crmLeadSource.findMany({ where: { spaceId }, orderBy: [{ order: "asc" }, { name: "asc" }], select: { id: true, name: true } }),
    // Lọc theo Service Category (OGS-98): cùng danh mục với form deal (Cài đặt space CRM → Service Category).
    db.crmServiceCategory.findMany({ where: { spaceId }, orderBy: [{ order: "asc" }, { name: "asc" }], select: { id: true, name: true, active: true } }),
  ]);

  // Kéo deal sang stage khác = sửa deal: "Sửa việc của người khác" (issue.edit), hoặc "Sửa việc của mình" (issue.edit_own)
  // với deal mình tạo / được giao / phụ trách — cờ theo TỪNG thẻ (moveWorkItemToStage kiểm lại ở server).
  const canEditAny = access?.permissions.includes("issue.edit") ?? false;
  const canEditOwn = access?.permissions.includes("issue.edit_own") ?? false;
  const canMove = (w: { reporterId: string | null; assigneeId: string | null; ownerId: string | null }) =>
    !readOnly && (canEditAny || (canEditOwn && isOwnedBy(session.user.id, w.reporterId, w.assigneeId, w.ownerId)));

  // Map WorkItem → Deal shape for PipelineBoard, group by stageId
  type WI = typeof workItems[number];
  // OGS-142: PIC mặc định của dự án tự tạo khi kéo deal sang Thắng = người phụ trách khách.
  const customerOwner = new Map((customers as { id: string; owner?: { id: string } | null }[]).map((c) => [c.id, c.owner?.id ?? null]));
  // Thanh số liệu Won / Lost theo PHASE của stage (Settings → Pipeline stages) tính ở client (đổi theo bộ lọc, QMSDEV-67).
  const mappedStages = stagesRaw.map((s) => ({
    id: s.id, name: s.name, color: s.color, order: s.order, phase: s.phase as string,
    deals: (workItems as Array<WI & { ownerId?: string | null; leadById?: string | null; leadSourceId?: string | null; serviceCategoryId?: string | null; dealValue?: number | null; currency?: string | null; probability?: number | null; stageId?: string | null; productId?: string | null; customer?: { id: string; name: string; company: string | null } | null }>)
      .filter((w) => w.stageId === s.id)
      .map((w) => ({
        id: w.id, title: w.title, dealNumber: w.taskNumber, dealCode: (w as { dealCode?: string | null }).dealCode ?? null, value: w.dealValue ?? 0, currency: w.currency ?? "VND",
        category: null, priority: w.priority, probability: w.probability ?? 50,
        status: w.status, dueDate: w.deadline as Date | null, closeDate: null, createdAt: w.createdAt as Date,
        customer: w.customer,
        customerOwnerId: w.customer ? customerOwner.get(w.customer.id) ?? null : null,
        owner: w.assignee,
        _count: { comments: 0 },
        canMove: canMove(w),
        picId: w.ownerId ?? w.assigneeId ?? null,
        leadById: w.leadById ?? null,
        leadSourceId: w.leadSourceId ?? null,
        serviceCategoryId: w.serviceCategoryId ?? null,
      })),
  }));

  return (
    <div className="space-y-4">
      <PipelineBoard
        stages={mappedStages}
        members={members.map((m) => ({ id: m.id, name: m.name, avatarUrl: m.avatarUrl ?? null }))}
        epics={epics.map((e: { id: string; title: string }) => ({ id: e.id, title: e.title }))}
        workItemTypes={workItemTypes}
        stageList={stagesRaw.map((s) => ({ id: s.id, name: s.name, color: s.color }))}
        customers={customers.map((c: { id: string; name: string; company: string | null }) => ({ id: c.id, name: c.name, company: c.company }))}
        customersCount={customers.length}
        leadSources={leadSources}
        serviceCategories={serviceCategories}
        spaceId={spaceId}
        spaceKey={space?.key}
        canManageStages={!readOnly && (access?.permissions.includes("pipeline.manage") ?? false)}
        canCreateDeal={!readOnly && (access?.permissions.includes("issue.create") ?? false)}
      />
    </div>
  );
}
