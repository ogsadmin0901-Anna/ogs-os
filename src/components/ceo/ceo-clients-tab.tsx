import type { AuthSession } from "@/lib/require-auth";
import type { BizLocale } from "@/lib/ceo/goal-business-i18n";
import type { CeoPeriod } from "@/lib/ceo/ceo-period-model";
import { loadClientPortfolio } from "@/lib/ceo/ceo-clients-server";
import { canDeleteClients } from "@/lib/crm/client-delete-server";
import { CeoClientsView } from "@/components/ceo/ceo-clients-view";

// Phần số của tab «Danh mục khách hàng» (OGS-341) — server component, tải trong Suspense theo kỳ chung (khung chờ: CeoClientsSkeleton).
// Trang /ceo đã kiểm cổng CEO (canUseCeoRadar) TRƯỚC khi vẽ component này; số tiền chỉ đọc khi có finance.view (`canViewMoney`).
// OGS-444: nút ⋯ Xoá trên dòng khách chỉ dựng khi người xem là CEO V6.3 xoá được khách (canDeleteClients) — máy chủ kiểm lại khi xoá.

export async function CeoClientsTab({
  session,
  period,
  today,
  canViewMoney,
  locale,
  clientsHref,
}: {
  session: AuthSession;
  period: CeoPeriod;
  today: string;
  canViewMoney: boolean;
  locale: BizLocale;
  clientsHref: string;
}) {
  const [data, canDelete] = await Promise.all([loadClientPortfolio(session, period, today, canViewMoney), canDeleteClients(session)]);
  return <CeoClientsView data={data} locale={locale} clientsHref={clientsHref} canDelete={canDelete} />;
}
