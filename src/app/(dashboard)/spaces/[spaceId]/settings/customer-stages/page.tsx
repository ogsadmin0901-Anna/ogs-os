import { listCustomerStageDateFields, listCustomerStages } from "@/actions/crm-customer-stages";
import { CustomerStagesManager } from "@/components/crm/customer-stages-manager";
import { getSpaceConfigAccess } from "@/lib/authz";
import { requireAuth } from "@/lib/require-auth";
import { getTranslations } from "next-intl/server";

// Settings > Stage khách hàng (EXC-1953) — lựa chọn của cột Stage ở Sheet khách hàng (OGS-16: đã bỏ Kanban). Sửa: "pipeline.manage" (thiếu → chỉ xem).
export default async function CustomerStagesPage({ params }: { params: Promise<{ spaceId: string }> }) {
  const t = await getTranslations("app.dashboard.spaces.spaceId.settings.customerStages.page");
  const { spaceId } = await params;
  const session = await requireAuth();
  const [stages, dateFields, access] = await Promise.all([
    listCustomerStages({ spaceId }),
    listCustomerStageDateFields({ spaceId }),
    getSpaceConfigAccess(session, spaceId).catch(() => null),
  ]);
  return (
    <div className="max-w-4xl space-y-4">
      <div>
        <h1 className="text-[20px] font-bold text-slate-900">{t("stageKhachHang")}</h1>
        <p className="mt-1 text-[13px] text-slate-500">
          {t("khachDangOBuocNao")}
        </p>
      </div>
      <CustomerStagesManager stages={stages} dateFields={dateFields} spaceId={spaceId} canManage={access?.permissions.includes("pipeline.manage") ?? false} />
    </div>
  );
}
