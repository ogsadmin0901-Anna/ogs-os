import { forbidden, unstable_rethrow } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { requireAuth } from "@/lib/require-auth";
import { canEditProcessTemplates } from "@/lib/authz";
import { vnToday } from "@/lib/calendar-time";
import { loadClientRows, loadClientsViewer } from "@/lib/crm/clients-screen-server";
import { loadApplySetup } from "@/lib/crm/clients-apply-server";
import { preselectedTemplate } from "@/lib/process-templates/template-nav-model";
import { GROWTH_SOURCE_LABEL, defaultGrowthSource, parseGrowthSourceParam } from "@/lib/crm/growth-source-model";
import { ApplyTemplateForm } from "@/components/clients/apply-template-form";
import { ClientsCard } from "@/components/clients/clients-ui";
import { ScreenErrorRefresh, ScreenForbidden } from "@/components/screen-state";

// Màn "Áp mẫu việc" (W08 — OGS-247, Mockup Phần 5): mở từ nút "Áp mẫu việc" ở tab Vận hành thương mại, cho nguồn đang xem (?source=).
// Mọi vai vào được Client Studio (CEO, Tài chính, Quản lý, Staff — Tài chính được áp mẫu từ Anna 29/12); bot thấy khung cảnh báo, máy chủ chặn
// lại ở applyTemplateFromClients. Nguồn chưa có mẫu → thẻ tên nguồn + câu "Chưa có mẫu việc cho nguồn tăng trưởng này…".
// OGS-433: CEO / Admin (canEditProcessTemplates — kiểm ở máy chủ) thấy nút "Sửa mẫu" với mẫu sửa được; ?mau=<khoá> (quay về từ màn sửa mẫu)
// → chọn sẵn mẫu đó nếu có trong danh sách mẫu của nguồn, lạ → mẫu đầu như cũ.

type Params = Promise<{ spaceId: string }>;
type SearchParams = Promise<{ source?: string | string[]; mau?: string | string[] }>;

export default async function ApplyTemplatePage({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  const [{ spaceId }, sp, session, t, tRole] = await Promise.all([
    params,
    searchParams,
    requireAuth(),
    getTranslations("components.clients.apply"),
    getTranslations("common.v63Nav.role"),
  ]);
  const viewer = await loadClientsViewer(session);
  if (!viewer.canEnter) forbidden();
  const source = defaultGrowthSource(parseGrowthSourceParam(sp.source));
  // OGS-329: tài khoản nhiều vai hiện mọi vai, cách nhau bằng dấu phẩy.
  const role = viewer.roleKeys.map((k) => tRole(k)).join(", ");

  const header = (
    <>
      <p className="text-[12px] font-medium text-os-muted">{role}</p>
      <p data-page-subtitle className="mb-3 text-[13px] text-os-muted">
        {t("moTa")}
      </p>
    </>
  );

  if (!viewer.can.applyTemplate) {
    return (
      <div className="min-w-0">
        {header}
        <ScreenForbidden title={t("khongApDuoc", { role })} />
      </div>
    );
  }

  try {
    const rows = await loadClientRows(session, spaceId);
    const [setup, canEditTemplates] = await Promise.all([loadApplySetup(session, spaceId, rows, source), canEditProcessTemplates(session)]);
    const initialVersionId = preselectedTemplate(setup.templates, sp.mau)?.versionId ?? setup.templates[0]?.versionId ?? "";
    return (
      <div className="min-w-0">
        {header}
        {setup.templates.length === 0 ? (
          <ClientsCard title={GROWTH_SOURCE_LABEL[source]}>
            <p data-screen-state="empty" className="text-[13px] text-os-muted">
              {t("chuaCoMau")}
            </p>
          </ClientsCard>
        ) : (
          <ApplyTemplateForm
            key={initialVersionId}
            spaceId={spaceId}
            source={source}
            setup={setup}
            today={vnToday()}
            initialVersionId={initialVersionId}
            canEditTemplates={canEditTemplates}
          />
        )}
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
