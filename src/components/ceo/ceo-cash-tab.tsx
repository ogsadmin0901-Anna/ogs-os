import type { AuthSession } from "@/lib/require-auth";
import type { BizLocale } from "@/lib/ceo/goal-business-i18n";
import type { CeoPeriod } from "@/lib/ceo/ceo-period-model";
import { buildOpsSummary, opsRows, type OpsQuery } from "@/lib/ceo/ceo-ops-model";
import { loadOpsFacts } from "@/lib/ceo/ceo-ops-server";
import { loadCashView } from "@/lib/ceo/ceo-cash-server";
import { CeoOpsView } from "@/components/ceo/ceo-ops-view";
import { CeoCashKpis, CeoCashTop } from "@/components/ceo/ceo-cash-view";
import { CeoCashChartsPanel } from "@/components/ceo/ceo-cash-charts-panel";

// Phần số của tab "Dòng tiền & Công nợ" (OGS-340) — server component, tải trong Suspense (khung chờ: CeoCashSkeleton). Thứ tự spec: 5 thẻ
// (trước VAT) → 6 KPI → 4 biểu đồ → Top 5. Trang /ceo đã kiểm cổng CEO + finance.view TRƯỚC khi vẽ component này. Lỗi đọc 5 thẻ → ceo/error.tsx
// (như trước); lỗi 1 nguồn của phần mới → khối đó báo lỗi, khối khác vẫn hiện. Chỉ xem.

export async function CeoCashTab({ session, period, q, today, locale }: { session: AuthSession; period: CeoPeriod; q: OpsQuery; today: string; locale: BizLocale }) {
  const factsP = loadOpsFacts(q);
  const [facts, view] = await Promise.all([factsP, loadCashView(session, period, q, factsP.then((f) => f.budgets))]);
  return (
    <div className="space-y-5">
      <CeoOpsView data={{ q, money: { summary: buildOpsSummary(facts, q, today), list: q.card ? opsRows(q.card, facts, q, today) : null } }} locale={locale} />
      <CeoCashKpis view={view} locale={locale} />
      <CeoCashChartsPanel data={{ monthly: view.cash?.monthly ?? null, aging: view.debt?.aging ?? null, forecast: view.debt?.forecast ?? null, budget: view.budget }} />
      <CeoCashTop view={view} locale={locale} />
    </div>
  );
}
