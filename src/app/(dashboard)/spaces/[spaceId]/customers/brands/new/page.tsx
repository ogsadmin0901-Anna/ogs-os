import { forbidden, unstable_rethrow } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { requireAuth } from "@/lib/require-auth";
import { loadClientRows, loadClientsFormLookups, loadClientsViewer } from "@/lib/crm/clients-screen-server";
import { parseClientParam } from "@/lib/crm/clients-screen-model";
import { CreateBrandForm } from "@/components/clients/create-brand-form";
import { ClientsBackButton } from "@/components/clients/clients-nav";
import { ScreenErrorRefresh, ScreenForbidden } from "@/components/screen-state";

// Màn "Tạo Nhãn hàng" (W19 — OGS-247, Mockup V6.3 Phần 2): mở từ nút "+ Tạo Nhãn hàng" ở tab Tổng quan (?customer= = khách đang chọn → ô
// Khách hàng cha chỉ đọc). CEO và Commercial Manager; vai khác thấy "Vai trò <vai> không tạo được Nhãn hàng." (máy chủ cũng chặn).

type Params = Promise<{ spaceId: string }>;
type SearchParams = Promise<{ customer?: string | string[] }>;

export default async function CreateBrandPage({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  const [{ spaceId }, sp, session, t, tRole] = await Promise.all([
    params,
    searchParams,
    requireAuth(),
    getTranslations("components.clients.brandCreate"),
    getTranslations("common.v63Nav.role"),
  ]);
  const viewer = await loadClientsViewer(session);
  if (viewer.kind === "none") forbidden();
  const role = tRole(viewer.roleKey);

  const header = (
    <>
      <p className="text-[12px] font-medium text-os-muted">{role}</p>
      <p data-page-subtitle className="mb-3 text-[13px] text-os-muted">
        {t("moTa")}
      </p>
    </>
  );
  const back = (
    <div className="mt-[var(--os-block-gap)]">
      <ClientsBackButton />
    </div>
  );

  if (!viewer.canCreate) {
    return (
      <div className="min-w-0">
        {header}
        <ScreenForbidden title={t("khongTaoDuoc", { role })} />
        {back}
      </div>
    );
  }

  try {
    const [rows, lookups] = await Promise.all([loadClientRows(session, spaceId), loadClientsFormLookups(session, spaceId)]);
    const wanted = parseClientParam(sp.customer);
    const fixed = wanted ? rows.find((r) => r.id === wanted) : null;
    // Khách ngoài phạm vi xem (hoặc không có) = như không tồn tại.
    if (wanted && !fixed) {
      return (
        <div className="min-w-0">
          {header}
          <ScreenForbidden />
          {back}
        </div>
      );
    }
    return (
      <div className="min-w-0">
        {header}
        <CreateBrandForm
          spaceId={spaceId}
          customers={rows.map((r) => ({ id: r.id, name: r.name, code: r.code }))}
          fixedCustomer={fixed ? { id: fixed.id, name: fixed.name, code: fixed.code } : null}
          people={lookups.people}
          industries={lookups.industries}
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
