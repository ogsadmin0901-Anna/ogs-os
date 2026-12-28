import type { AuthSession } from "@/lib/require-auth";
import type { BizLocale } from "@/lib/ceo/goal-business-i18n";
import type { CeoPeriod } from "@/lib/ceo/ceo-period-model";
import { buildOpsSummary, opsRows, type OpsQuery } from "@/lib/ceo/ceo-ops-model";
import { loadOpsFacts } from "@/lib/ceo/ceo-ops-server";
import { loadCashView } from "@/lib/ceo/ceo-cash-server";
import { CeoOpsView } from "@/components/ceo/ceo-ops-view";
import { CeoOpsFilter } from "@/components/ceo/ceo-ops-filter";
import { CeoApprovalsBox, type CeoApprovalsData } from "@/components/ceo/ceo-approvals-box";
import { CeoCashBanner, CeoCashClients, CeoCashKpis, CeoCashPending, CeoCashTopPay } from "@/components/ceo/ceo-cash-view";
import { AgingCard, BudgetForecastCard, CashflowCard } from "@/components/ceo/ceo-cash-charts-panel";
import { mockCard, mockRow } from "@/components/ceo/ceo-cash-ui";

// Phần số của tab "Dòng tiền & Công nợ" (OGS-340 → OGS-361 dựng lại theo mockup) — server component, tải trong Suspense (khung chờ:
// CeoCashSkeleton). Thứ tự mockup: banner Cash control → 4 thẻ số → [Cashflow theo tháng | AR Aging] → [Ngân sách & dự báo | Chờ xử lý] →
// Công nợ theo khách; rồi phần giữ của OS (Anna chốt 28/12): lọc Trạng thái HĐ → 5 thẻ Hợp đồng & ngân sách (+ danh sách thẻ đang mở) → ô
// Chờ CEO duyệt + Top 5 khoản cần chi. Trang /ceo đã kiểm cổng CEO + finance.view TRƯỚC khi vẽ component này. Lỗi đọc 5 thẻ → ceo/error.tsx
// (như trước); lỗi 1 nguồn của phần mới → khối đó báo lỗi, khối khác vẫn hiện. Chỉ xem.

export async function CeoCashTab({
  session,
  period,
  q,
  today,
  locale,
  approvals,
  approvalsOpen,
}: {
  session: AuthSession;
  period: CeoPeriod;
  q: OpsQuery;
  today: string;
  locale: BizLocale;
  approvals: CeoApprovalsData;
  approvalsOpen: boolean;
}) {
  const factsP = loadOpsFacts(q);
  const [facts, view] = await Promise.all([factsP, loadCashView(session, period, q, factsP.then((f) => f.budgets))]);
  const summary = buildOpsSummary(facts, q, today);
  return (
    <div className="space-y-[14px] text-[#172b25]" data-ceo-cash>
      <CeoCashBanner view={view} locale={locale} />
      <CeoCashKpis view={view} locale={locale} />
      <div className={mockRow}>
        <CashflowCard monthly={view.cash?.monthly ?? null} locale={locale} />
        <AgingCard aging={view.debt?.aging ?? null} asOf={view.debt?.asOf ?? null} locale={locale} />
      </div>
      <div className={mockRow}>
        <BudgetForecastCard budget={summary.budget} spent={summary.spent} forecast={view.debt?.forecast ?? null} locale={locale} />
        <CeoCashPending view={view} locale={locale} />
      </div>
      <CeoCashClients view={view} locale={locale} />
      <div className="space-y-[14px] pt-2" data-ceo-cash-os>
        <CeoOpsFilter ky={q.ky} status={q.status} card={q.card} />
        <CeoOpsView data={{ q, money: { summary, list: q.card ? opsRows(q.card, facts, q, today) : null } }} locale={locale} />
        <div className="grid grid-cols-1 items-start gap-[14px] min-[1101px]:grid-cols-2">
          <CeoApprovalsBox data={approvals} defaultOpen={approvalsOpen} className={`${mockCard} p-0 max-[700px]:p-0`} />
          <CeoCashTopPay view={view} locale={locale} />
        </div>
      </div>
    </div>
  );
}
