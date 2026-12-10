import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { getSalesSheetBatch } from "@/actions/crm-sales-sheet-import";
import { SalesSheetReconcile } from "@/components/crm/sales-sheet-import";
import { ScreenEmpty, ScreenForbidden } from "@/components/screen-state";
import { actionErrorMessage } from "@/lib/action-error";
import { salesSheetImportHref, type ReferenceBatchView } from "@/lib/import/sales-reference-view";
import { isSystemAdmin } from "@/lib/permissions";
import { requireAuth } from "@/lib/require-auth";

// Bảng đối soát 1 lô nhập từ SALES Sheet (OGS-91) — xem lại + tải Excel. Chỉ Admin hệ thống.
export default async function SalesSheetBatchPage({ params }: { params: Promise<{ spaceId: string; batchCode: string }> }) {
  const [{ spaceId, batchCode }, session] = await Promise.all([params, requireAuth()]);
  if (!isSystemAdmin(session)) {
    return <ScreenForbidden title="Chỉ Admin hệ thống xem được đối soát này" />;
  }
  const code = decodeURIComponent(batchCode);
  let batch: ReferenceBatchView | null;
  try {
    batch = await getSalesSheetBatch(spaceId, code);
  } catch (err) {
    unstable_rethrow(err);
    return <ScreenForbidden title="Không mở được đối soát" message={actionErrorMessage(err, "Không tải được dữ liệu")} />;
  }
  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <div>
        <Link href={salesSheetImportHref(spaceId)} className="text-[12px] font-medium text-blue-700 hover:underline">← Nhập từ SALES Sheet</Link>
        <h1 className="mt-1 text-[18px] font-semibold text-slate-900">Đối soát nhập khách</h1>
      </div>
      {batch ? <SalesSheetReconcile batch={batch} /> : <ScreenEmpty title={`Không có lô ${code}`} hint="Lô không tồn tại hoặc không thuộc space này." />}
    </div>
  );
}
