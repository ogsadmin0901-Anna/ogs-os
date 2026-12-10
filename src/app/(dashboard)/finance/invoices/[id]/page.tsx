import { notFound, unstable_rethrow } from "next/navigation";
import { ScreenErrorRefresh, ScreenForbidden } from "@/components/screen-state";
import { InvoiceDetailView } from "@/components/finance/finance-detail";
import { actionErrorMessage } from "@/lib/action-error";
import { isId } from "@/lib/ids";
import { financeViewerOf } from "@/lib/finance/finance-access";
import { FIN_MSG } from "@/lib/finance/finance-model";
import { loadFinanceOptions, loadInvoiceDetail } from "@/lib/finance/finance-queries";
import { requireAuth } from "@/lib/require-auth";
import { getTranslations } from "next-intl/server";

// Chi tiết hóa đơn (OGS-69 FIN-02): số tự tính, danh sách chặng thu, nút "Thêm chặng", chọn BNK để nối (chặng có đích OGS).
// Máy chủ kiểm finance.view trước khi đọc; không có quyền → "Không có quyền", không có số nào.

export default async function FinanceInvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const t = await getTranslations("app.dashboard.finance.invoices.id.page");
  const { id } = await params;
  const session = await requireAuth();
  const viewer = await financeViewerOf(session.user.id);
  if (!viewer.canView) return <ScreenForbidden title={t("banKhongCoQuyenXem")} />;
  if (!isId(id)) notFound();
  try {
    const [detail, options] = await Promise.all([loadInvoiceDetail(id), viewer.canManage ? loadFinanceOptions() : null]);
    return <InvoiceDetailView {...detail} options={options} />;
  } catch (err) {
    unstable_rethrow(err);
    if (actionErrorMessage(err) === FIN_MSG.notFound) notFound();
    console.error("[finance] chi tiết hóa đơn lỗi", err);
    return <ScreenErrorRefresh message={t("coLoiKhiDocHoa")} />;
  }
}
