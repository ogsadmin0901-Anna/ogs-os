import { listCustomerGroups } from "@/actions/crm-customer-groups";
import { CustomerGroupsManager } from "@/components/crm/customer-groups-manager";
import { getSpaceAccess } from "@/lib/authz";
import { requireAuth } from "@/lib/require-auth";

// Cài đặt CRM → Nhóm khách hàng (EXC-2176). Giống trang Nguồn lead: sửa cần "pipeline.manage" (thiếu → chỉ xem).
export default async function CustomerGroupsPage({ params }: { params: Promise<{ spaceId: string }> }) {
  const { spaceId } = await params;
  const session = await requireAuth();
  const [groups, access] = await Promise.all([
    listCustomerGroups(spaceId).catch(() => null),
    getSpaceAccess(session, spaceId).catch(() => null),
  ]);

  return (
    <div className="max-w-4xl space-y-4">
      <div>
        <h1 className="text-[20px] font-bold text-slate-900">Nhóm khách hàng</h1>
        <p className="mt-1 text-[13px] text-slate-500">
          Chia khách theo nhóm để lọc trên kiểu xem Kanban của trang Khách hàng. Mỗi khách thuộc một nhóm, chọn ở panel Kanban, Sheet hoặc trang chi tiết khách.
        </p>
      </div>
      {groups === null ? (
        <p className="rounded-lg border border-slate-200 bg-white px-4 py-8 text-center text-[13px] text-slate-500">
          Chỉ space CRM mới có nhóm khách hàng.
        </p>
      ) : (
        <CustomerGroupsManager groups={groups} spaceId={spaceId} canManage={access?.permissions.includes("pipeline.manage") ?? false} />
      )}
    </div>
  );
}
