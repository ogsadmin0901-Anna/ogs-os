import { listServiceCategories } from "@/actions/crm-service-categories";
import { ServiceCategoriesManager } from "@/components/crm/service-categories-manager";
import { getSpaceAccess } from "@/lib/authz";
import { requireAuth } from "@/lib/require-auth";

// Danh mục Service Category của deal (OGS-60). Sửa: "pipeline.manage" (thiếu → chỉ xem).
export default async function ServiceCategoriesPage({ params }: { params: Promise<{ spaceId: string }> }) {
  const { spaceId } = await params;
  const session = await requireAuth();
  const [rows, access] = await Promise.all([
    listServiceCategories(spaceId).catch(() => null),
    getSpaceAccess(session, spaceId).catch(() => null),
  ]);

  return (
    <div className="max-w-4xl space-y-4">
      <div>
        <h1 className="text-[20px] font-bold text-slate-900">Service Category</h1>
        <p className="mt-1 text-[13px] text-slate-500">Nhóm dịch vụ của deal — chọn trong form deal ở hồ sơ khách.</p>
      </div>
      {rows === null ? (
        <p className="rounded-lg border border-slate-200 bg-white px-4 py-8 text-center text-[13px] text-slate-500">
          Chỉ space CRM mới có Service Category.
        </p>
      ) : (
        <ServiceCategoriesManager rows={rows} spaceId={spaceId} canManage={access?.permissions.includes("pipeline.manage") ?? false} />
      )}
    </div>
  );
}
