import { forbidden, unstable_rethrow } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { listFinDeleteLog } from "@/actions/finance-delete-log";
import { ScreenErrorRefresh } from "@/components/screen-state";
import { FinDeleteLogView } from "@/components/finance/fin-delete-log";
import { parseFinDeleteLogFilters } from "@/lib/finance/fin-delete-log-model";
import { canViewFinDeleteLog } from "@/lib/finance/fin-delete-log-server";
import { requireAuth } from "@/lib/require-auth";

// OGS-438 — trang con "Nhật ký xoá" của Tài chính (lối vào: nút "Nhật ký xoá" ở đầu trang /finance, chỉ CEO thấy). CHỈ CEO V6.3 người thật:
// người khác (kể cả Admin, Kế toán, Finance) mở thẳng đường dẫn → 403, HTML không có dòng nào; action đọc cũng tự kiểm lại. Chỉ đọc.
// Lọc ?from=&to= (ngày, giờ VN) &kind= (loại chứng từ) &actor= (người xoá) &page= (20 dòng / trang, mới nhất trước).
export const dynamic = "force-dynamic";

export default async function FinanceDeletedLogPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [session, sp] = await Promise.all([requireAuth(), searchParams]);
  if (!(await canViewFinDeleteLog(session))) forbidden();
  const params = Object.fromEntries(Object.entries(sp).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v]));
  const filters = parseFinDeleteLogFilters(params);
  const t = await getTranslations("components.finance.deleteLog");
  try {
    const page = await listFinDeleteLog(filters);
    return <FinDeleteLogView page={page} filters={{ ...filters, page: page.page }} />;
  } catch (err) {
    unstable_rethrow(err);
    console.error("[finance] nhật ký xoá lỗi", err);
    return <ScreenErrorRefresh message={t("loiTai")} />;
  }
}
