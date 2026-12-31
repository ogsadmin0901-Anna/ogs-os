import { forbidden, redirect, unstable_rethrow } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { requireAuth } from "@/lib/require-auth";
import { loadCustomerPolicy } from "@/lib/crm/customer-access";
import { loadClientsFormLookups, loadClientsViewer, previewNextCustomerCode } from "@/lib/crm/clients-screen-server";
import { CreateClientForm } from "@/components/clients/create-client-form";
import { ScreenErrorRefresh, ScreenForbidden } from "@/components/screen-state";
import { isCreateStudioOn } from "@/lib/create-studio/create-studio-flag";
import { clientsCreateDrawerHref } from "@/lib/crm/clients-screen-model";
import { canCreateCustomerIn } from "@/lib/crm/clients-space-server";

// Màn "Tạo khách hàng" (W24 — OGS-247, Mockup V6.3 Phần 1): mở từ nút "+ Tạo khách hàng" ở tab Danh sách. CEO và Commercial Manager tạo được;
// vai khác thấy "Vai trò <vai> không tạo được khách." (máy chủ cũng chặn ở createClientFromScreen). Tiêu đề do khung chung in.
// OGS-367: cờ createStudio.client bật (mặc định) → CEO / Manager về tab Danh sách và tự mở drawer Tạo khách hàng (link cũ vẫn dùng được);
// tắt cờ → form cũ 3 thẻ như trước.

type Params = Promise<{ spaceId: string }>;

export default async function CreateClientPage({ params }: { params: Params }) {
  const [{ spaceId }, session, t, tRole] = await Promise.all([
    params,
    requireAuth(),
    getTranslations("components.clients.create"),
    getTranslations("common.v63Nav.role"),
  ]);
  const viewer = await loadClientsViewer(session);
  if (viewer.kind === "none") forbidden();
  // OGS-329: tài khoản nhiều vai hiện mọi vai, cách nhau bằng dấu phẩy.
  const role = viewer.roleKeys.map((k) => tRole(k)).join(", ");
  // OGS-383: chỉ tạo khách ở space Clients, khi có quyền "Tạo khách hàng" ở đó.
  const canCreate = viewer.canCreate && (await canCreateCustomerIn(session, spaceId));

  const header = (
    <>
      <p className="text-[12px] font-medium text-os-muted">{role}</p>
      <p data-page-subtitle className="mb-3 text-[13px] text-os-muted">
        {t("moTa")}
      </p>
    </>
  );

  if (canCreate && isCreateStudioOn("client", process.env)) redirect(clientsCreateDrawerHref(spaceId));

  if (!canCreate) {
    return (
      <div className="min-w-0">
        {header}
        <ScreenForbidden title={t("khongTaoDuoc", { role })} />
      </div>
    );
  }

  try {
    const [lookups, nextCode, policy] = await Promise.all([
      loadClientsFormLookups(session, spaceId),
      previewNextCustomerCode(spaceId),
      loadCustomerPolicy(session, spaceId),
    ]);
    return (
      <div className="min-w-0">
        {header}
        <CreateClientForm
          spaceId={spaceId}
          nextCode={nextCode}
          people={lookups.people}
          industries={lookups.industries}
          canEditBilling={policy?.has("customer.billing.view") ?? false}
        />
      </div>
    );
  } catch (err) {
    unstable_rethrow(err);
    return (
      <div className="min-w-0">
        {header}
        <ScreenErrorRefresh />
      </div>
    );
  }
}
