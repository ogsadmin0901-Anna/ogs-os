import { notFound, unstable_rethrow } from "next/navigation";
import { ScreenErrorRefresh, ScreenForbidden } from "@/components/screen-state";
import { ContractDetailView } from "@/components/finance/finance-detail";
import { ContractSignBlock } from "@/components/finance/annex-ui";
import { contractIssueViewFor } from "@/lib/annexes/annex-server";
import { actionErrorMessage } from "@/lib/action-error";
import { isId } from "@/lib/ids";
import { financeViewerOf } from "@/lib/finance/finance-access";
import { FIN_MSG } from "@/lib/finance/finance-model";
import { loadContractDetail, loadFinanceOptions } from "@/lib/finance/finance-queries";
import { requireAuth } from "@/lib/require-auth";
import { getTranslations } from "next-intl/server";

// Chi tiết hợp đồng / phụ lục (OGS-69): thông tin, ô tự tính chỉ đọc, phụ lục, hóa đơn (gồm của phụ lục), khoản chi.
// Máy chủ kiểm finance.view trước khi đọc; không có quyền → "Không có quyền", không có số nào.

export default async function FinanceContractPage({ params }: { params: Promise<{ id: string }> }) {
  const t = await getTranslations("app.dashboard.finance.contracts.id.page");
  const { id } = await params;
  const session = await requireAuth();
  const viewer = await financeViewerOf(session.user.id);
  if (!viewer.canView) return <ScreenForbidden title={t("banKhongCoQuyenXem")} />;
  if (!isId(id)) notFound();
  try {
    const [detail, options, issue] = await Promise.all([loadContractDetail(id), viewer.canManage ? loadFinanceOptions() : null, contractIssueViewFor(session, id)]);
    // OGS-177: khối File hai bên ký · Cấp PRJ (ẩn với hợp đồng loại Phụ lục cũ).
    return (
      <>
        <ContractDetailView {...detail} options={options} />
        <ContractSignBlock view={issue} />
      </>
    );
  } catch (err) {
    unstable_rethrow(err);
    if (actionErrorMessage(err) === FIN_MSG.notFound) notFound();
    console.error("[finance] chi tiết hợp đồng lỗi", err);
    return <ScreenErrorRefresh message={t("coLoiKhiDocHop")} />;
  }
}
