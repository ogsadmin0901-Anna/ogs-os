import type { AuthSession } from "@/lib/require-auth";
import type { BizLocale } from "@/lib/ceo/goal-business-i18n";
import type { CeoPeriod } from "@/lib/ceo/ceo-period-model";
import { loadClientPortfolio } from "@/lib/ceo/ceo-clients-server";
import { CeoClientsView } from "@/components/ceo/ceo-clients-view";

// Phần số của tab «Danh mục khách hàng» (OGS-341) — server component, tải trong Suspense theo kỳ chung (khung chờ: CeoClientsSkeleton).
// Trang /ceo đã kiểm cổng CEO (canUseCeoRadar) TRƯỚC khi vẽ component này; số tiền chỉ đọc khi có finance.view (`canViewMoney`).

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
  const data = await loadClientPortfolio(session, period, today, canViewMoney);
  return <CeoClientsView data={data} locale={locale} clientsHref={clientsHref} />;
}
