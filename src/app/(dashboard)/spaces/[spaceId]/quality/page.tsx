import { getQualityComparison } from "@/actions/quality";
import { getProducts } from "@/actions/lookups";
import { QualityTable } from "@/components/quality/quality-table";
import { ExportPdfButton } from "@/components/export-pdf-button";

export default async function SpaceQualityPage({
  params,
  searchParams,
}: {
  params: Promise<{ spaceId: string }>;
  searchParams: Promise<{ month?: string; year?: string; product?: string }>;
}) {
  const { spaceId } = await params;
  const { month: monthStr, year: yearStr, product: productId } = await searchParams;

  const now = new Date();
  const month = monthStr ? parseInt(monthStr) : now.getMonth() + 1;
  const year = yearStr ? parseInt(yearStr) : now.getFullYear();

  const [scorecard, products] = await Promise.all([
    getQualityComparison(month, year, productId, spaceId),
    getProducts(),
  ]);

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between">
        <p className="text-[14px] text-slate-500">Staff quality based on bug assignments in this space</p>
        <div className="no-print">
          <ExportPdfButton />
        </div>
      </div>
      <QualityTable scorecard={scorecard} month={month} year={year} currentProductId={productId} products={products} basePath={`/spaces/${spaceId}/quality`} />
    </div>
  );
}
