import { listCrmPartners } from "@/actions/crm-partners";
import { CrmPartnerManager } from "@/components/crm/crm-partner-manager";
import { CustomerCatalogMemberOnly, getCustomerCatalogAccess } from "@/components/spaces/customer-catalog-member-only";
import { requireAuth } from "@/lib/require-auth";
import { getTranslations } from "next-intl/server";

// Cài đặt CRM → Đối tác (OGS-59): đối tác giới thiệu khách — tên + quan hệ, không có tài khoản. Sửa cần quản trị space CRM
// ("pipeline.manage", như Nguồn lead / Ngành), thiếu → chỉ xem. Ô "Đối tác giới thiệu" ở hồ sơ khách chọn từ danh sách này.
export default async function PartnersPage({ params }: { params: Promise<{ spaceId: string }> }) {
  const t = await getTranslations("app.dashboard.spaces.spaceId.settings.partners.page");
  const { spaceId } = await params;
  const session = await requireAuth();
  // OGS-238: danh mục khách theo quyền thành viên (như dữ liệu khách) — CEO không là thành viên thấy câu báo, không gọi dữ liệu.
  const access = await getCustomerCatalogAccess(session, spaceId);
  const items = access ? await listCrmPartners(spaceId).catch(() => null) : null;

  return (
    <div className="max-w-4xl space-y-4">
      <div>
        <h1 className="text-[20px] font-bold text-slate-900">{t("doiTac")}</h1>
        <p className="mt-1 text-[13px] text-slate-500">
          {t("doiTacGioiThieuKhach")}
        </p>
      </div>
      {!access ? (
        <CustomerCatalogMemberOnly />
      ) : items === null ? (
        <p className="rounded-lg border border-slate-200 bg-white px-4 py-8 text-center text-[13px] text-slate-500">
          {t("chiSpaceCRMMoiCo")}
        </p>
      ) : (
        <CrmPartnerManager items={items} spaceId={spaceId} canManage={access.permissions.includes("pipeline.manage")} />
      )}
    </div>
  );
}
