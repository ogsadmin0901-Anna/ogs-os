import { notFound, unstable_rethrow } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { ScreenErrorRefresh, ScreenForbidden } from "@/components/screen-state";
import { AnnexDetail } from "@/components/finance/annex-ui";
import { annexDetailFor } from "@/lib/annexes/annex-server";
import { AnnexError } from "@/lib/annexes/annex-model";
import { isId } from "@/lib/ids";
import { requireAuth } from "@/lib/require-auth";

// Chi tiết phụ lục V6.3 (OGS-177): thông tin + nút theo trạng thái (Trình CEO · Duyệt · Tải file hai bên ký · Cấp PRJ). Máy chủ kiểm quyền
// (Finance, CEO, Quản trị) trước khi đọc; không có quyền → "Không có quyền".

export default async function FinanceAnnexPage({ params }: { params: Promise<{ id: string }> }) {
  const t = await getTranslations("app.dashboard.finance.annexes.id.page");
  const { id } = await params;
  const session = await requireAuth();
  if (!isId(id)) notFound();
  try {
    const view = await annexDetailFor(session, id);
    return <AnnexDetail view={view} />;
  } catch (err) {
    unstable_rethrow(err);
    if (err instanceof AnnexError && err.httpStatus === 403) return <ScreenForbidden title={t("banKhongCoQuyenXem")} />;
    if (err instanceof AnnexError && err.httpStatus === 404) notFound();
    console.error("[finance] chi tiết phụ lục lỗi", err);
    return <ScreenErrorRefresh message={t("coLoiKhiDoc")} />;
  }
}
