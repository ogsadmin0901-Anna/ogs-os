import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { listSalesSheetBatches, type ReferenceBatchListItem } from "@/actions/crm-sales-sheet-import";
import { SalesSheetImportScreen } from "@/components/crm/sales-sheet-import";
import { ScreenForbidden } from "@/components/screen-state";
import { actionErrorMessage } from "@/lib/action-error";
import { isSystemAdmin } from "@/lib/permissions";
import { requireAuth } from "@/lib/require-auth";

// Nhập khách từ SALES Sheet (OGS-91): chỉ Admin hệ thống. Trang + mọi action đều kiểm quyền ở máy chủ.
export default async function SalesSheetImportPage({ params }: { params: Promise<{ spaceId: string }> }) {
  const [{ spaceId }, session] = await Promise.all([params, requireAuth()]);
  if (!isSystemAdmin(session)) {
    return <ScreenForbidden title="Chỉ Admin hệ thống dùng được màn này" message="Nhập khách từ SALES Sheet ghi thẳng vào dữ liệu thật nên chỉ Admin hệ thống được làm." />;
  }
  let batches: ReferenceBatchListItem[];
  try {
    batches = await listSalesSheetBatches(spaceId);
  } catch (err) {
    unstable_rethrow(err);
    return <ScreenForbidden title="Không mở được màn nhập" message={actionErrorMessage(err, "Không tải được dữ liệu")} />;
  }
  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <div>
        <Link href={`/spaces/${spaceId}/customers`} className="text-[12px] font-medium text-blue-700 hover:underline">← Khách hàng</Link>
        <h1 className="mt-1 text-[18px] font-semibold text-slate-900">Nhập từ SALES Sheet</h1>
        <p className="text-[12px] text-slate-600">Nhập khách một lần, giữ nguyên Customer_ID (CUS001…) làm Mã KH chính thức. Không nhập dự án / deal.</p>
      </div>
      <SalesSheetImportScreen spaceId={spaceId} batches={batches} />
    </div>
  );
}
