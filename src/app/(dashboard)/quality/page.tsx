import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { can } from "@/lib/rbac/can";
import { getQualityComparison } from "@/actions/quality";
import { getProducts } from "@/actions/lookups";
import { QualityTable } from "@/components/quality/quality-table";
import { ExportPdfButton } from "@/components/export-pdf-button";
import { clampStartYearMonth } from "@/lib/company-start";

export default async function QualityPage({
  searchParams,
}: {
  searchParams: Promise<{ month?: string; year?: string; product?: string }>;
}) {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");
  if (!(await can(session.user.id, "quality.view"))) redirect("/calendar");
  const { month: monthStr, year: yearStr, product: productId } = await searchParams;

  const now = new Date();
  // OGS-286: link cũ trỏ năm trước 2026 → tháng 1/2026 (kỳ đầu tiên hợp lệ).
  const { month, year } = clampStartYearMonth(yearStr ? parseInt(yearStr) : now.getFullYear(), monthStr ? parseInt(monthStr) : now.getMonth() + 1);

  const [scorecard, products] = await Promise.all([
    getQualityComparison(month, year, productId),
    getProducts(),
  ]);

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Quality Scorecard</h1>
        <p className="text-gray-500">
          Staff quality based on bug assignments
        </p>
        </div>
        <div className="no-print">
          <ExportPdfButton />
        </div>
      </div>
      <QualityTable scorecard={scorecard} month={month} year={year} currentProductId={productId} products={products} basePath="/quality" />
    </div>
  );
}
