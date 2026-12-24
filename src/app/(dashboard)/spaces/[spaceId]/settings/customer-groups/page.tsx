import { listCustomerGroups } from "@/actions/crm-customer-groups";
import { CustomerGroupsManager } from "@/components/crm/customer-groups-manager";
import { getSpaceConfigAccess } from "@/lib/authz";
import { requireAuth } from "@/lib/require-auth";
import { getTranslations } from "next-intl/server";

// Cài đặt CRM → Nhóm khách hàng (EXC-2176). Giống trang Nguồn lead: sửa cần "pipeline.manage" (thiếu → chỉ xem).
export default async function CustomerGroupsPage({ params }: { params: Promise<{ spaceId: string }> }) {
  const t = await getTranslations("app.dashboard.spaces.spaceId.settings.customerGroups.page");
  const { spaceId } = await params;
  const session = await requireAuth();
  const [groups, access] = await Promise.all([
    listCustomerGroups(spaceId).catch(() => null),
    getSpaceConfigAccess(session, spaceId).catch(() => null),
  ]);

  return (
    <div className="max-w-4xl space-y-4">
      <div>
        <h1 className="text-[20px] font-bold text-slate-900">{t("nhomKhachHang")}</h1>
        <p className="mt-1 text-[13px] text-slate-500">
          {t("chiaKhachTheoNhomMoi")}
        </p>
      </div>
      {groups === null ? (
        <p className="rounded-lg border border-slate-200 bg-white px-4 py-8 text-center text-[13px] text-slate-500">
          {t("chiSpaceCRMMoiCo")}
        </p>
      ) : (
        <CustomerGroupsManager groups={groups} spaceId={spaceId} canManage={access?.permissions.includes("pipeline.manage") ?? false} />
      )}
    </div>
  );
}
