import { getCustomerCustomFields } from "@/actions/custom-fields";
import { CustomerFieldsManager } from "@/components/spaces/customer-fields-manager";
import { getSpaceAccess } from "@/lib/authz";
import { requireAuth } from "@/lib/require-auth";

export default async function CustomerFieldsPage({ params }: { params: Promise<{ spaceId: string }> }) {
  const { spaceId } = await params;
  const session = await requireAuth();
  const [fields, access] = await Promise.all([
    getCustomerCustomFields(spaceId),
    // Cấu hình trường = "space.manage" (requireSpaceManager ở server) — thiếu quyền → chỉ xem.
    getSpaceAccess(session, spaceId).catch(() => null),
  ]);

  return (
    <div className="max-w-4xl space-y-4">
      <div>
        <h1 className="text-[20px] font-bold text-slate-900">Customer Fields</h1>
        <p className="text-[13px] text-slate-500 mt-1">
          Manage custom fields for customers in this space. Fields will appear in the customer detail panel.
        </p>
      </div>

      <CustomerFieldsManager fields={fields} spaceId={spaceId} canManage={access?.canManage ?? false} />
    </div>
  );
}
