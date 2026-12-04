import { listCustomerStageDateFields, listCustomerStages } from "@/actions/crm-customer-stages";
import { CustomerStagesManager } from "@/components/crm/customer-stages-manager";
import { getSpaceAccess } from "@/lib/authz";
import { requireAuth } from "@/lib/require-auth";

// Settings > Stage khách hàng (EXC-1953) — các cột của tab Kanban khách hàng. Sửa: "pipeline.manage" (thiếu → chỉ xem).
export default async function CustomerStagesPage({ params }: { params: Promise<{ spaceId: string }> }) {
  const { spaceId } = await params;
  const session = await requireAuth();
  const [stages, dateFields, access] = await Promise.all([
    listCustomerStages({ spaceId }),
    listCustomerStageDateFields({ spaceId }),
    getSpaceAccess(session, spaceId).catch(() => null),
  ]);
  return (
    <div className="max-w-4xl space-y-4">
      <div>
        <h1 className="text-[20px] font-bold text-slate-900">Stage khách hàng</h1>
        <p className="mt-1 text-[13px] text-slate-500">
          Các cột của kiểu xem Kanban trong trang Khách hàng — khách đang ở bước nào khi tiếp cận. Khách mới và khách chưa xếp stage nằm ở stage đầu tiên.
        </p>
      </div>
      <CustomerStagesManager stages={stages} dateFields={dateFields} spaceId={spaceId} canManage={access?.permissions.includes("pipeline.manage") ?? false} />
    </div>
  );
}
