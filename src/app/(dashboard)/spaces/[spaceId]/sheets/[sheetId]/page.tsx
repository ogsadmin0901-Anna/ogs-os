import { notFound } from "next/navigation";
import { getSheet, getSheets, getSheetWorkItems, ensureDefaultSheet, ensureSaleFunnelSheet, ensureUserView } from "@/actions/sheets";
import { getCustomers } from "@/actions/crm";
import { getLeadOptions } from "@/actions/crm-leads";
import { DealImportButton } from "@/components/crm/deal-import-button";
import { getSpaceAccess } from "@/lib/authz";
import { getSpace, getSpaceMembers, getWorkItemTypes } from "@/actions/spaces";
import { withoutSystemUsers } from "@/lib/system-users-server";
import { getEpics } from "@/actions/epics";
import { getCustomFields } from "@/actions/custom-fields";
import { requireAuth } from "@/lib/require-auth";
import { db } from "@/lib/db";
import { SheetView } from "@/components/spaces/sheet-view";

const PAGE_SIZE = 100;

export default async function SheetDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ spaceId: string; sheetId: string }>;
  searchParams: Promise<{ page?: string }>;
}) {
  const { spaceId, sheetId } = await params;
  const { page: pageParam } = await searchParams;
  const page = Math.max(1, Number(pageParam) || 1);
  const session = await requireAuth();

  // Kiểm quyền TRƯỚC mọi việc khác (ensureUserView / ensureDefaultSheet có ghi DB): getSheet trả null khi sheet không có
  // hoặc người xem không đọc được space của nó; sheet còn phải thuộc đúng space trên URL.
  const sheet = await getSheet(sheetId);
  if (!sheet || sheet.spaceId !== spaceId) notFound();

  // Space CRM: sheet "Sale Funnel" có sẵn (tạo trước khi liệt kê để hiện trong danh sách sheet).
  await ensureSaleFunnelSheet(spaceId);
  // userView = view riêng của người xem (filter, sort, groupBy, sumUp).
  const [space, allSheets, members, workItemTypes, epics, customFields, userView] = await Promise.all([
    getSpace(spaceId),
    getSheets(spaceId),
    getSpaceMembers(spaceId).then(withoutSystemUsers),
    getWorkItemTypes(spaceId),
    getEpics({ spaceId }),
    getCustomFields(spaceId),
    ensureUserView(sheet.id),
    ensureDefaultSheet(spaceId, session.user.id),
  ]);

  // Use user's filter/sort instead of template's
  const { items, total } = await getSheetWorkItems(spaceId, userView.filter, userView.sortConfig, page, PAGE_SIZE);

  // Space CRM: cột deal sửa được (danh mục chọn) + nút Import deal.
  const isCrm = space?.type === "CRM";
  const [leadOptions, customers, access, products] = isCrm
    ? await Promise.all([
        getLeadOptions(spaceId),
        getCustomers(spaceId),
        getSpaceAccess(session, spaceId).catch(() => null),
        db.product.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
      ])
    : [null, [], null, []];
  const dealOptions = leadOptions
    ? {
        stages: leadOptions.stages,
        customers: customers.map((c: { id: string; name: string }) => ({ id: c.id, name: c.name })),
        products,
        sources: leadOptions.sources.filter((s) => s.active).map((s) => ({ id: s.id, name: s.name })),
        members: members.map((m) => ({ id: m.id, name: m.name, avatarUrl: m.avatarUrl })),
      }
    : null;

  return (
    <SheetView
      sheet={{
        id: sheet.id,
        name: sheet.name,
        jql: sheet.jql,
        columns: sheet.columns,
        hiddenColumns: sheet.hiddenColumns,
        spaceId: sheet.spaceId,
        isDefault: sheet.isDefault,
      }}
      userView={{
        jql: userView.jql,
        filter: userView.filter,
        sortConfig: userView.sortConfig,
        groupBy: userView.groupBy,
        showSumUp: userView.showSumUp,
      }}
      sheets={allSheets.map((s) => ({ id: s.id, name: s.name, isDefault: s.isDefault }))}
      items={items}
      total={total}
      page={page}
      pageSize={PAGE_SIZE}
      members={members}
      workItemTypes={workItemTypes}
      epics={epics}
      customFields={customFields.map((f) => ({
        id: f.id, name: f.name, type: f.type,
        options: f.options ? JSON.parse(f.options) : [],
      }))}
      spaceId={spaceId}
      spaceKey={space?.key ?? ""}
      dealOptions={dealOptions}
      // Import deal: "issue.create" + "customer.create" (commitDealImport kiểm lại; cập nhật deal cũ thêm "issue.edit").
      toolbarExtra={isCrm && access?.canCreate && access.permissions.includes("customer.create") ? <DealImportButton key="deal-import" spaceId={spaceId} /> : undefined}
    />
  );
}
